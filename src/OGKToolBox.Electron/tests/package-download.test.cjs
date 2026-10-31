const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createHash } = require('node:crypto');

// Execute the production function without starting Electron or touching a game.
const source = fs.readFileSync(path.join(__dirname, '../electron/main.ts'), 'utf8');
const ast = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true);
const node = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'downloadPackageAsset');
const code = ts.transpileModule(node.getText(ast), { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS
} }).outputText;
const bytes = Buffer.from('complete package fixture');
const digest = value => createHash('sha256').update(value).digest('hex');
const pending = () => new Promise(() => {});
const flush = () => new Promise(setImmediate);

function fixture(options = {}) {
  const controller = new AbortController(), timers = new Map(), progress = [], written = [];
  const copyLengths = [], hashLengths = [], writeLengths = [];
  let timerId = 0, index = 0, closed = 0, cancelled = 0, released = 0, fetchSignal;
  const chunks = options.chunks || [bytes];
  const reader = {
    read: async () => {
      if (index < chunks.length) return { value: chunks[index++], done: false };
      if (options.readError) throw new Error('response reset');
      return options.stall ? pending() : { done: true };
    },
    cancel: () => { cancelled++; return options.cancelStalls ? pending() : Promise.resolve(); },
    releaseLock: () => { released++; }
  };
  const response = {
    status: options.status || 200,
    headers: new Headers(options.headers || {}),
    body: { getReader: () => reader }
  };
  const context = {
    AbortController, Date, Error, setImmediate,
    Buffer: { from: value => { copyLengths.push(value.length); return Buffer.from(value); } },
    createHash: algorithm => {
      const hash = createHash(algorithm);
      return { update: value => { hashLengths.push(value.length); hash.update(value); }, digest: encoding => hash.digest(encoding) };
    },
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id),
    githubSources: { fetch: async (_, init) => { fetchSignal = init.signal; return options.fetchStalls ? pending() : response; } },
    packageAssetUrl: () => 'https://fixture.invalid/asset',
    emitPackageProgress: (_, value) => progress.push(value),
    fs: { open: async () => {
      if (options.openError) throw new Error('open failed');
      return {
        write: async (value, offset, length) => {
          writeLengths.push(length);
          if (options.abortBetweenSlices && written.length === 0) setImmediate(() => controller.abort());
          if (options.writeError) throw new Error('disk full');
          const count = options.zeroWrite ? 0 : Math.min(length, options.partialWrite || length);
          written.push(Buffer.from(value.subarray(offset, offset + count)));
          if (options.abortOnWrite) controller.abort();
          return { bytesWritten: count };
        },
        close: async () => { closed++; if (options.abortOnClose) controller.abort(); }
      };
    } }
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  const run = () => context.downloadPackageAsset({}, { downloadId: 'fixture', kind: options.kind || 'option', id: 'A001' }, {}, {
    asset: 'fixture.zip', size: options.size ?? bytes.length, sha256: options.sha256 || digest(bytes)
  }, controller, 'unused-fixture-path');
  return { run, controller, timers, progress, written, copyLengths, hashLengths, writeLengths, get closed() { return closed; },
    get cancelled() { return cancelled; }, get released() { return released; }, get signal() { return fetchSignal; } };
}

test('Option and Mod write every byte even when FileHandle.write is partial', async () => {
  for (const kind of ['option', 'mod']) {
    const f = fixture({ kind, partialWrite: 3 }); await f.run();
    assert.deepEqual(Buffer.concat(f.written), bytes);
    assert.equal(f.closed, 1); assert.equal(f.cancelled, 1); assert.equal(f.released, 1);
    assert.equal(f.signal.aborted, true); assert.equal(f.timers.size, 0);
    assert.equal(f.progress.at(-1).phase, 'verifying');
  }
});

test('exact Content-Length completes without EOF or awaiting a stuck cancel', async () => {
  const f = fixture({ headers: { 'content-length': String(bytes.length) }, stall: true, cancelStalls: true });
  await f.run(); assert.equal(f.closed, 1); assert.equal(f.cancelled, 1);
});

test('manifest size is a progress estimate, never an early EOF boundary', async () => {
  const f = fixture({ size: 2, chunks: [bytes.subarray(0, 2), bytes.subarray(2)] });
  await f.run(); assert.deepEqual(Buffer.concat(f.written), bytes);
});

test('encoded Content-Length cannot truncate the decoded body', async () => {
  const f = fixture({ headers: { 'content-length': '2', 'content-encoding': 'gzip' },
    chunks: [bytes.subarray(0, 2), bytes.subarray(2)] });
  await f.run(); assert.deepEqual(Buffer.concat(f.written), bytes);
});

test('premature EOF and oversized transport responses fail before verification', async () => {
  for (const length of [bytes.length + 1, bytes.length - 1]) {
    const f = fixture({ headers: { 'content-length': String(length) } });
    await assert.rejects(f.run(), /提前结束|超过 Content-Length/);
    assert.equal(f.closed, 1); assert.equal(f.signal.aborted, true);
    assert.ok(f.progress.every(value => value.phase !== 'verifying'));
  }
});

test('connection and mid-stream idle stalls expire deterministically and clean up', async () => {
  for (const fetchStalls of [true, false]) {
    const f = fixture({ fetchStalls, stall: true });
    const result = assert.rejects(f.run(), /60 秒无响应/);
    await flush();
    assert.equal(f.timers.size, 1);
    const timer = [...f.timers.values()][0]; assert.equal(timer.ms, 60000); timer.fn();
    await result;
    assert.equal(f.signal.aborted, true); assert.equal(f.timers.size, 0);
    assert.equal(f.closed, fetchStalls ? 0 : 1);
  }
});

test('cancellation interrupts an uncooperative fetch or pending body read', async () => {
  for (const fetchStalls of [true, false]) {
    const f = fixture({ fetchStalls, stall: true, cancelStalls: true });
    const result = assert.rejects(f.run(), /已取消/);
    await flush(); f.controller.abort(); await result;
    assert.equal(f.signal.aborted, true); assert.equal(f.timers.size, 0);
    assert.equal(f.closed, fetchStalls ? 0 : 1);
  }
});

test('response reset, disk errors, zero writes and open failures abort the owned stream', async () => {
  for (const option of ['readError', 'writeError', 'zeroWrite', 'openError']) {
    const f = fixture({ [option]: true });
    await assert.rejects(f.run(), /response reset|disk full|没有写入数据|open failed/);
    assert.equal(f.signal.aborted, true); assert.equal(f.cancelled, 1);
    assert.equal(f.closed, option === 'openError' ? 0 : 1); assert.equal(f.timers.size, 0);
  }
});

test('cancellation during the last write must not proceed to verification', async () => {
  const f = fixture({ abortOnWrite: true, headers: { 'content-length': String(bytes.length) } });
  await assert.rejects(f.run(), /已取消/);
  assert.equal(f.closed, 1); assert.ok(f.progress.every(value => value.phase !== 'verifying'));
});

test('HTML, partial HTTP responses and checksum mismatches cannot install', async () => {
  for (const options of [{ headers: { 'content-type': 'text/html' } }, { status: 206 }, { sha256: '0'.repeat(64) }]) {
    const f = fixture(options); await assert.rejects(f.run(), /网页|206|SHA-256/);
    assert.equal(f.signal.aborted, true); assert.equal(f.cancelled, 1);
  }
});

test('already cancelled requests never start the network', async () => {
  const f = fixture(); f.controller.abort(); await assert.rejects(f.run(), /已取消/);
  assert.equal(f.signal, undefined); assert.equal(f.timers.size, 0);
});

test('cancellation during file close must not emit verification progress', async () => {
  const f = fixture({ abortOnClose: true });
  await assert.rejects(f.run(), /已取消/);
  assert.equal(f.closed, 1); assert.ok(f.progress.every(value => value.phase !== 'verifying'));
});

test('a 16 MiB chunk is copied, fully written and hashed in at most 1 MiB slices', async () => {
  const large = Buffer.alloc(16 * 1024 * 1024, 0xa5);
  const f = fixture({ chunks: [large], size: large.length, sha256: digest(large), partialWrite: 300001,
    headers: { 'content-length': String(large.length) } });
  await f.run();
  assert.deepEqual(Buffer.concat(f.written), large);
  assert.equal(f.copyLengths.length, 16); assert.equal(f.hashLengths.length, 16);
  for (const lengths of [f.copyLengths, f.hashLengths, f.writeLengths]) {
    assert.ok(lengths.every(length => length > 0 && length <= 1024 * 1024));
  }
  const last = f.progress.at(-1);
  assert.equal(last.phase, 'verifying'); assert.equal(last.received, large.length); assert.equal(last.total, large.length);
});

test('an event-loop cancellation between huge-chunk slices prevents further copying and verification', async () => {
  const large = Buffer.alloc(16 * 1024 * 1024, 0x5a);
  const f = fixture({ chunks: [large], size: large.length, sha256: digest(large), abortBetweenSlices: true });
  await assert.rejects(f.run(), /已取消/);
  assert.deepEqual(f.copyLengths, [1024 * 1024]);
  assert.deepEqual(f.hashLengths, [1024 * 1024]);
  assert.equal(Buffer.concat(f.written).length, 1024 * 1024);
  assert.equal(f.closed, 1); assert.equal(f.cancelled, 1); assert.equal(f.signal.aborted, true);
  assert.equal(f.timers.size, 0); assert.ok(f.progress.every(value => value.phase !== 'verifying'));
});
