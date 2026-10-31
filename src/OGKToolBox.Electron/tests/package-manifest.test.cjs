const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Run the actual manifest builder, merger, release fetch and per-task wait together.
const source = fs.readFileSync(path.join(__dirname, '../electron/main.ts'), 'utf8');
const ast = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true);
const names = ['integer', 'text', 'packageVersion', 'releaseSha256', 'githubReleaseSnapshot',
  'mergeModReleaseAssets', 'packageManifestPayload', 'buildPackageManifest', 'packageManifest', 'waitForPackageManifest'];
const declarations = names.map(name => {
  const node = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(node, `production declaration ${name}`);
  return node.getText(ast);
});
const inFlight = ast.statements.find(node => ts.isVariableStatement(node) &&
  node.declarationList.declarations.some(declaration => declaration.name.getText(ast) === 'packageManifestInFlight'));
assert.ok(inFlight, 'production in-flight state');
const code = ts.transpileModule([inFlight.getText(ast), ...declarations].join('\n'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText;
const flush = () => new Promise(setImmediate);
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const manifest = { schemaVersion: 1, repository: 'fixture/repository', release: 'manifest-tag',
  optionPackages: [{ id: 'A001', asset: 'option.zip', size: 123 }],
  mods: [{ id: 'mod', asset: 'mod.mm.dll', size: 1 }] };
const release = { published_at: '2026-01-01T00:00:00Z',
  assets: [{ name: 'mod.mm.dll', size: 456, digest: `sha256:${'a'.repeat(64)}` }] };
const response = payload => ({ ok: true, json: async () => payload });
function fixture(options = {}) {
  const calls = [], timers = new Map();
  let nextTimer = 0, manifestCalls = 0;
  const context = {
    AbortController, Error, Date,
    packageManifestUrl: 'https://fixture.invalid/manifest.json', packageRelease: 'option-tag',
    modReleaseTags: ['mod-one', 'mod-two'],
    setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id),
    githubSources: { fetch: async (url, init) => {
      calls.push({ url, signal: init.signal });
      if (url.endsWith('/manifest.json')) {
        manifestCalls++;
        return options.manifest ? options.manifest(manifestCalls, init.signal) : response(manifest);
      }
      return options.release ? options.release(init.signal) : response(release);
    } }
  };
  vm.createContext(context); vm.runInContext(code, context);
  return { calls, timers, run: () => context.packageManifest(),
    wait: controller => context.waitForPackageManifest(controller) };
}

test('actual manifest calls coalesce through Release merging, then refresh after success', async () => {
  const gate = deferred();
  const f = fixture({ release: () => gate.promise });
  const first = f.run(), second = f.run();
  assert.equal(first, second);
  await flush();
  assert.equal(f.calls.length, 3); assert.equal(f.timers.size, 1);
  gate.resolve(response(release));
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one, two); assert.equal(one.mods[0].size, 456);
  assert.equal(one.mods[0].sha256, 'a'.repeat(64)); assert.equal(f.timers.size, 0);
  const third = f.run(); assert.notEqual(third, first); await third;
  assert.equal(f.calls.length, 6); assert.equal(f.timers.size, 0);
});

test('fetch and payload failures release in-flight state and permit a fresh retry', async () => {
  for (const invalidPayload of [false, true]) {
    const gate = deferred();
    const f = fixture({ manifest: count => count === 1 ? gate.promise : response(manifest) });
    const first = f.run(), second = f.run();
    assert.equal(first, second);
    const checked = assert.rejects(first, /fixture failure|缺少必要信息/);
    if (invalidPayload) gate.resolve(response({})); else gate.reject(new Error('fixture failure'));
    await checked; assert.equal(f.timers.size, 0);
    const result = await f.run(); assert.equal(result.mods[0].size, 456);
    assert.equal(f.calls.filter(call => call.url.endsWith('/manifest.json')).length, 2);
    assert.equal(f.timers.size, 0);
  }
});

test('45-second deadline remains active through Release fetch and rejects even an uncooperative fetch', async () => {
  for (const cooperative of [false, true]) {
    const gate = deferred();
    const f = fixture({ release: signal => {
      if (cooperative) signal.addEventListener('abort', () => gate.reject(new Error('aborted')), { once: true });
      return gate.promise;
    } });
    const first = f.run(), second = f.run();
    const checked = assert.rejects(first, /超时/);
    assert.equal(first, second); await flush();
    assert.equal(f.calls.length, 3); assert.equal(f.timers.size, 1);
    const signal = f.calls[0].signal;
    assert.ok(f.calls.every(call => call.signal === signal));
    assert.equal(signal.aborted, false);
    const timer = [...f.timers.values()][0]; assert.equal(timer.ms, 45000); timer.fn();
    await checked; assert.equal(signal.aborted, true); assert.equal(f.timers.size, 0);
    // A timed-out build is not cached. Late work must not clear a newer build.
    const retry = f.run(); await flush();
    assert.equal(f.calls.length, 6);
    if (cooperative) await retry;
    else { gate.resolve(response(release)); await retry; }
    assert.equal(f.timers.size, 0);
  }
});

test('45-second deadline also covers a stalled manifest JSON body', async () => {
  const gate = deferred();
  const f = fixture({ manifest: () => ({ ok: true, json: () => gate.promise }) });
  const checked = assert.rejects(f.run(), /超时/); await flush();
  assert.equal(f.calls.length, 1); assert.equal(f.timers.size, 1);
  [...f.timers.values()][0].fn(); await checked;
  assert.equal(f.calls[0].signal.aborted, true); assert.equal(f.timers.size, 0);
});

test('cancelling one actual manifest waiter settles immediately without aborting the shared build', async () => {
  const gate = deferred();
  const f = fixture({ release: () => gate.promise });
  const first = new AbortController(), second = new AbortController();
  const job = f.wait(first), survivor = f.wait(second);
  await flush(); assert.equal(f.calls.length, 3);
  const checked = assert.rejects(job, /已取消/); first.abort();
  assert.equal(await Promise.race([checked.then(() => true), flush().then(() => false)]), true);
  assert.ok(f.calls.every(call => !call.signal.aborted)); assert.equal(f.timers.size, 1);
  gate.resolve(response(release));
  assert.equal((await survivor).mods[0].size, 456); assert.equal(f.calls.length, 3);
  assert.equal(f.timers.size, 0);
});
