const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { EventEmitter } = require('node:events');

const source = fs.readFileSync(path.join(__dirname, '../electron/main.ts'), 'utf8');
const ast = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true);
function load(names, context, cancelIPC = false) {
  const nodes = names.map(name => {
    const node = ast.statements.find(node => node.name?.text === name);
    assert.ok(node, `production declaration ${name}`); return node.getText(ast);
  });
  if (cancelIPC) nodes.push(ast.statements.find(node => node.getText(ast).startsWith('ipcMain.on("packages:cancel"')).getText(ast));
  vm.createContext(context);
  vm.runInContext(ts.transpileModule(nodes.join('\n'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS
  } }).outputText, context);
  return context;
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = () => new Promise(setImmediate);
const entry = { id: 'A001', size: 12, asset: 'fixture.zip' };
const manifest = { optionPackages: [entry], mods: [{ ...entry, id: 'mod', asset: 'fixture.dll' }] };
const request = { downloadId: 'same-task', kind: 'option', id: 'A001', root: 'fixture-root' };
function fixture(options = {}) {
  const shared = deferred(), progress = [], downloads = [], installs = [], cleanup = [], controllers = new Map();
  let manifestCalls = 0, cancel;
  const context = load(['packageDownloadKey', 'waitForPackageManifest', 'downloadAndInstallPackage'], {
    AbortController, Error, path, randomUUID: () => 'fixture-id',
    app: { getPath: () => 'fixture-temp' },
    ipcMain: { on: (_, fn) => { cancel = fn; } },
    packageDownloadControllers: controllers,
    packageManifest: () => { manifestCalls++; return shared.promise; },
    fs: { mkdir: options.mkdir || (async () => {}) },
    emitPackageProgress: (sender, value) => progress.push({ sender: sender.id, ...value }),
    downloadPackageAsset: async (...args) => { downloads.push(args); await options.download?.(...args); },
    installDownloadedPackage: async (...args) => { installs.push(args); return { kind: args[1].kind, id: args[1].id, path: 'installed' }; },
    removePackagePathBestEffort: async target => { cleanup.push(target); }
  }, true);
  return { shared, progress, downloads, installs, cleanup, controllers, get manifestCalls() { return manifestCalls; },
    run: (sender = 1, req = request) => context.downloadAndInstallPackage({ id: sender }, req),
    cancel: (sender = 1, id = request.downloadId) => cancel({ sender: { id: sender } }, id) };
}
async function promptlyRejected(promise, pattern) {
  const checked = assert.rejects(promise, pattern);
  assert.equal(await Promise.race([checked.then(() => true), flush().then(() => false)]), true,
    'cancellation must settle without the pending operation completing');
}

test('preparation registers synchronously and cancellation settles before a hung manifest', async () => {
  const f = fixture(); const job = f.run();
  assert.equal(f.controllers.size, 1); assert.equal(f.manifestCalls, 1);
  f.cancel(); await promptlyRejected(job, /下载已取消/);
  assert.equal(f.controllers.size, 0); assert.equal(f.downloads.length, 0); assert.equal(f.installs.length, 0);
  assert.equal(f.cleanup.length, 0); assert.equal(f.progress.length, 1);
  assert.equal(f.progress[0].phase, 'cancelled'); assert.equal(f.progress[0].total, 0);
});

test('late shared manifest completion cannot download, install or emit a second terminal event', async () => {
  for (const fail of [false, true]) {
    const f = fixture(); const job = f.run(); f.cancel(); await promptlyRejected(job, /已取消/);
    if (fail) f.shared.reject(new Error('late manifest error')); else f.shared.resolve(manifest);
    await flush();
    assert.equal(f.downloads.length, 0); assert.equal(f.installs.length, 0); assert.equal(f.progress.length, 1);
  }
});

test('cancelling one sender does not cancel another task waiting on the shared manifest', async () => {
  const f = fixture(); const first = f.run(1), second = f.run(2);
  f.cancel(1); await promptlyRejected(first, /已取消/);
  assert.equal(f.controllers.size, 1);
  f.shared.resolve(manifest); assert.equal((await second).path, 'installed');
  assert.equal(f.downloads.length, 1); assert.equal(f.installs.length, 1);
  assert.equal(f.downloads[0][0].id, 2); assert.equal(f.controllers.size, 0);
});

test('duplicate preparation is rejected without replacing or deleting the active controller', async () => {
  const f = fixture(); const first = f.run(); const active = [...f.controllers.values()][0];
  await assert.rejects(f.run(), /已经在进行/);
  assert.equal(f.manifestCalls, 1); assert.equal([...f.controllers.values()][0], active);
  f.cancel(2); assert.equal(active.signal.aborted, false);
  f.cancel(); await promptlyRejected(first, /已取消/);
  const retry = f.run(); f.shared.resolve(manifest); await retry;
  assert.equal(f.downloads.length, 1); assert.equal(f.controllers.size, 0);
});

test('manifest errors and unknown assets emit error terminal events and release registration', async () => {
  for (const missing of [false, true]) {
    const f = fixture(); const job = f.run();
    const checked = assert.rejects(job, /manifest failed|没有找到/);
    if (missing) f.shared.resolve({ optionPackages: [], mods: [] }); else f.shared.reject(new Error('manifest failed'));
    await checked; assert.equal(f.progress[0].phase, 'error'); assert.equal(f.controllers.size, 0);
    assert.equal(f.cleanup.length, 0); assert.equal(f.downloads.length, 0);
  }
});

test('cancel during temp mkdir or at transfer completion prevents the next stage', async () => {
  for (const stage of ['mkdir', 'download']) {
    const gate = deferred();
    const f = fixture(stage === 'mkdir' ? { mkdir: () => gate.promise } : { download: () => gate.promise });
    const job = f.run(); const checked = assert.rejects(job, /已取消/);
    f.shared.resolve(manifest); await flush(); f.cancel(); gate.resolve(); await checked;
    assert.equal(f.installs.length, 0); assert.equal(f.downloads.length, stage === 'mkdir' ? 0 : 1);
    assert.equal(f.progress.at(-1).phase, 'cancelled'); assert.equal(f.cleanup.length, 1);
  }
});

function replacementFixture(kind) {
  const files = new Set(['target', 'source']), renames = [], gate = deferred(), controller = new AbortController();
  const context = load(['PackageFilesystemOperationInterrupted', 'packageFilesystemOperation', 'packagePathExists',
    'pathExists', kind === 'file' ? 'replaceFile' : 'replaceDirectory'], {
    Error, AbortController, setTimeout, clearTimeout,
    packageFilesystemOperationTimeoutMs: 60000, randomUUID: () => 'backup',
    removePackagePathBestEffort: async target => { files.delete(target); },
    fs: {
      stat: async target => { if (!files.has(target)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        return { isDirectory: () => kind !== 'file' }; },
      rename: async (from, to) => {
        renames.push([from, to]);
        if (from === 'target') await gate.promise;
        files.delete(from); files.add(to);
      },
      rm: async target => { files.delete(target); }
    }
  });
  return { files, renames, gate, controller, run: () => context[kind === 'file' ? 'replaceFile' : 'replaceDirectory']('source', 'target', controller) };
}

test('cancellation while moving an old file/directory restores it after the pending rename settles', async () => {
  for (const kind of ['file', 'directory']) {
    const f = replacementFixture(kind); const job = f.run(); await flush(); f.controller.abort();
    await promptlyRejected(job, /已取消/);
    f.gate.resolve(); await flush(); await flush();
    assert.equal(f.files.has('target'), true); assert.equal(f.files.has('target.ogk-backup-backup'), false);
  }
});

test('existing Mod files are backed up before replacement, not mistaken for absent directories', async () => {
  const f = replacementFixture('file'); const job = f.run(); await flush();
  assert.deepEqual(f.renames, [['target', 'target.ogk-backup-backup']]);
  assert.equal(f.files.has('source'), true);
  f.gate.resolve(); await job;
  assert.equal(f.files.has('target'), true); assert.equal(f.files.has('target.ogk-backup-backup'), false);
});

test('extraction cancellation kills PowerShell and does not wait for script cleanup', async () => {
  const controller = new AbortController(), child = new EventEmitter(); child.stderr = new EventEmitter();
  let kills = 0, removals = 0;
  child.kill = () => { kills++; };
  const context = load(['expandZip'], { Error, path, setTimeout, clearTimeout,
    app: { getPath: () => 'fixture-temp' }, randomUUID: () => 'fixture-id', packageExtractionTimeoutMs: 60000,
    fs: { writeFile: async () => {} }, spawn: () => child,
    removePackagePathBestEffort: () => { removals++; return new Promise(() => {}); }
  });
  const job = context.expandZip('asset.zip', 'destination', controller); await flush(); controller.abort();
  await promptlyRejected(job, /已取消/); assert.equal(kills, 1); assert.equal(removals, 1);
  child.emit('close', 0); // late process exit must not turn cancellation into success
});

test('cancel at the manifest resolution boundary still prevents download', async () => {
  const f = fixture(); const job = f.run();
  f.shared.resolve(manifest); f.cancel(); await promptlyRejected(job, /已取消/);
  assert.equal(f.downloads.length, 0); assert.equal(f.installs.length, 0);
  assert.equal(f.progress.at(-1).phase, 'cancelled');
});

test('invalid requests never reserve a task or start manifest preparation', async () => {
  const f = fixture();
  for (const req of [{ ...request, downloadId: 'bad/task' }, { ...request, kind: 'invalid' }]) {
    await assert.rejects(f.run(1, req), /无效/);
  }
  assert.equal(f.manifestCalls, 0); assert.equal(f.controllers.size, 0);
});
