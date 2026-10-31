require('./music-difficulty-range.preload.cjs');
const original = { cachedScan: window.ogk.cachedScan, librarySection: window.ogk.librarySection, playerSaves: window.ogk.playerSaves };
const mode = process.argv.find(arg => arg.startsWith('--fixture-mode='))?.split('=')[1] || 'slow';
if (mode === 'no-root') localStorage.removeItem('ogk-toolbox.game-root.v1');
localStorage.setItem('ogk-player-data-notice-dismissed:v1', 'true');
const calls = [], pending = [], writes = [];
const pollers = [], nativeSetInterval = window.setInterval.bind(window);
window.setInterval = (callback, delay, ...args) => { if (delay === 5000) pollers.push(callback); return nativeSetInterval(callback, delay, ...args); };
let configurationReady = false, enabled = true, io4 = '1', sequence = 0;
const config = () => ({ hookVersion: 'fixture', diagnostics: [], files: [
  { kind: 'SegaTools', exists: true, canEdit: true, isEditable: true, contentHash: `fixture-${io4}`, entries: [{ section: 'io4', key: 'enable', value: io4, valueKind: 'Boolean', isKnown: true, isEditable: true, isPresent: true, lineNumber: 2 }] },
  { kind: 'BepInEx', exists: true, entries: [] }, { kind: 'Mu3', exists: true, entries: [] }
], mods: [{ id: 'Pause', name: 'Pause', nameText: '游戏暂停', kind: 'BepInEx', version: '1.0', isEnabled: enabled, statusText: enabled ? '已启用' : '已停用', fileName: 'Pause.dll', configurationEntries: [] }] });
function defer(kind, payload) {
  calls.push({ kind, payload });
  return new Promise((resolve, reject) => pending.push({ id: ++sequence, kind, payload, resolve, reject, settled: false }));
}
window.ogk.inspectConfiguration = root => configurationReady ? (calls.push({ kind: 'configuration-ready', payload: root }), Promise.resolve(config())) : defer('configuration', root);
window.ogk.cachedScan = root => defer('cache', root);
window.ogk.scan = root => defer('scan', root);
window.ogk.librarySection = (root, kind, requestId) => defer('section', { root, kind, requestId });
window.ogk.cancelLibrarySection = requestId => calls.push({ kind: 'cancel-section', payload: requestId });
window.ogk.playerSaves = root => defer('saves', root);
window.ogk.optionPackages = root => defer('packages', root);
window.ogk.resourcePage = root => defer('resources', root);
window.ogk.inspectHddSetup = async () => ({ bepinex: { directoryExists: true, preloaderExists: true } });
window.ogk.backupSegatools = async () => [];
window.ogk.cancelPlayerRefresh = () => {};
window.ogk.segatoolsBackups = async () => [];
window.ogk.playerProfiles = async () => ({ cards: [], players: [], machines: [] });
window.ogk.gameRunningProcesses = async () => [];
window.ogk.previewConfiguration = async request => ({ canSave: true, validationErrors: [], ...request });
window.ogk.saveConfiguration = async request => { writes.push({ kind: 'sega', edits: request.edits }); io4 = request.edits[0].newValue; };
window.ogk.toggleMod = async request => { writes.push({ kind: 'mod', name: request.mod.name }); enabled = !enabled; };
window.__quickEntryTest = {
  poll() { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); pollers.forEach(callback => callback()); },
  state: () => ({ calls, writes, enabled, io4, pending: pending.filter(item => !item.settled).map(({ id, kind, payload }) => ({ id, kind, payload })) }),
  async complete(kind, result = 'success', all = false) {
    const matches = pending.filter(item => item.kind === kind && !item.settled), chosen = all ? matches : matches.slice(-1);
    if (!chosen.length) throw Error('No pending ' + kind);
    for (const job of chosen) {
      job.settled = true;
      if (result === 'error') { job.reject(new Error('Anonymous ' + kind + ' failure')); continue; }
      if (kind === 'configuration') { configurationReady = true; job.resolve(config()); }
      else if (kind === 'cache' || kind === 'scan') job.resolve(result === 'empty' && kind === 'cache' ? null : await original.cachedScan());
      else if (kind === 'section') job.resolve(result === 'empty' ? [] : await original.librarySection(job.payload.root, job.payload.kind));
      else if (kind === 'saves') job.resolve(await original.playerSaves());
      else if (kind === 'packages') job.resolve({ exists: true, directoryPath: 'anonymous/option', directoryPaths: ['anonymous/option'], packages: [], totalFiles: 0, totalSize: 0 });
      else if (kind === 'resources') job.resolve({ items: [], total: 0, offset: 0, limit: 100 });
    }
  }
};
