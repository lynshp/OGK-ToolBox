const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const load = require('./helpers/load-controller-module.cjs');
const { ControllerHub } = load('electron/controller-hub.ts');
const { ControllerModuleManager } = load('electron/controller-module-manager.ts', {
  electron: { app: { isPackaged: false, getVersion: () => require('../package.json').version } }
});

test('mapping commands cross the real authenticated provider process and SSE bridge', { timeout: 15000 }, async t => {
  const temporary = await fs.mkdtemp(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(), 'mapping-provider-'));
  const sdk = path.resolve(__dirname, '../../../sdk/controller-provider/server.cjs');
  const example = path.resolve(__dirname, '../../../examples/controller-provider/provider.cjs');
  const entry = path.join(temporary, 'provider.cjs');
  await fs.writeFile(entry, `
const { startProvider } = require(${JSON.stringify(sdk)});
const base = require(${JSON.stringify(example)}).adapter;
const values = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 40];
let mapping = { valid: true, values, draft: [...values], phase: 'Idle', capturePhase: 'Inactive', slot: -1, revision: 0, sessionId: '', error: null };
startProvider({ ...base,
  snapshot: () => { const s = base.snapshot(); return { ...s, state: 'Ready', canWrite: mapping.phase === 'Idle', capabilities: { ...s.capabilities, keyMapping: true }, deviceConfig: { ...s.deviceConfig, isKmMode: true }, keyMapping: mapping }; },
  command: async (name, body) => {
    if (name === 'mapping-start') mapping = { ...mapping, phase: 'Editing', sessionId: 'process-session', capturePhase: 'Target', slot: 0 };
    else if (body.sessionId !== mapping.sessionId) return { status: 'Rejected', message: 'stale' };
    else if (name === 'mapping-target' && body.pressed) mapping = { ...mapping, draft: [body.usage, ...mapping.draft.slice(1)], revision: mapping.revision + 1 };
    else if (name === 'mapping-finish' || name === 'mapping-cancel') mapping = { ...mapping, values: name === 'mapping-finish' ? [...mapping.draft] : mapping.values, phase: 'Idle', sessionId: '', capturePhase: 'Inactive', slot: -1 };
    return { status: name === 'mapping-finish' ? 'Verified' : 'Accepted', message: 'synthetic transport only' };
  },
  releaseAll: () => { mapping = { ...mapping, phase: 'Idle', sessionId: '' }; }
}).catch(error => { console.error(error); process.exitCode = 1; });
`);
  const manager = new ControllerModuleManager({ resolveTarget: async () => ({ directory: temporary,
    executable: process.execPath, prefixArgs: [entry], node: false }) });
  const hub = new ControllerHub([manager]);
  t.after(async () => { await hub.stop(); await fs.rm(temporary, { recursive: true, force: true }); });
  await hub.start();
  const deadline = Date.now() + 5000;
  while (hub.getStatus().state !== 'ready' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(hub.getStatus().state, 'ready');
  const started = await hub.mappingStart();
  assert.equal(started.status, 'Accepted');
  const id = started.snapshot.keyMapping.sessionId;
  assert.equal(id, 'process-session');
  assert.equal((await hub.mappingRenew(id)).status, 'Accepted');
  assert.equal((await hub.mappingTarget(id, 0xe5, true)).status, 'Accepted');
  assert.equal((await hub.mappingTarget(id, 0xe5, false)).snapshot.keyMapping.draft[0], 0xe5);
  assert.equal((await hub.mappingTarget('stale', 4, true)).status, 'Rejected');
  const finished = await hub.mappingFinish(id);
  assert.equal(finished.status, 'Verified');
  assert.equal(finished.snapshot.keyMapping.phase, 'Idle');
  assert.equal(finished.snapshot.keyMapping.values[0], 0xe5);
  assert.equal((await hub.mappingRenew(id)).status, 'Rejected');
});
