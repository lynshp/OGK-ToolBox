// Synthetic bridge only; no filesystem, hardware, backend or network operations.
require('./character-selection.preload.cjs');
let root = 'C:\\config-fixture-a', nextRoot = root, mode = 'reject', hddFailure = false;
const counts = { configuration: 0, hdd: 0, writes: 0, installs: 0 };
const pending = [];
const readError = '无法读取 segatools.ini（C:\\config-fixture\\segatools.ini）：访问被拒绝，请检查文件权限后重试。';
const summary = gameRoot => ({ gameRoot, musicCount: 0, cardCount: 0, characterCount: 0,
  resourceCount: 1, diagnosticCount: 0, gameVersion: '1.50.0', lastScanAt: '2026-01-01T00:00:00Z' });
const scan = gameRoot => ({ summary: summary(gameRoot), music: [], cards: [], characters: [], resources: [], diagnostics: [] });
const config = state => ({ files: [{ kind: 'SegaTools', exists: state !== 'missing',
  readError: state === 'readError' ? readError : null, contentHash: state === 'readError' ? '' : 'fixture-hash',
  entries: state === 'readError' || state === 'missing' ? [] : [
    ...['amfs', 'option', 'appdata'].map(key => ({ section: 'vfs', key, value: key,
      isKnown: true, isPresent: true, locator: `vfs:${key}`, lineNumber: 1 })),
    { section: 'dns', key: 'default', value: 'play.mumur.net' },
    { section: 'keychip', key: 'id', value: 'SYNTHETIC' }
  ] }], mods: [], diagnostics: state === 'readError' ? [{ severity: 'Error', code: 'CONFIG_READ_FAILED', message: readError }] : [] });
localStorage.setItem('ogk-toolbox.game-root.v1', root);
window.ogk.cachedScan = async () => scan(root);
window.ogk.scan = async gameRoot => { root = gameRoot; return scan(root); };
window.ogk.librarySummary = async gameRoot => summary(gameRoot);
window.ogk.chooseGameDirectory = async () => nextRoot;
window.ogk.inspectConfiguration = async gameRoot => {
  counts.configuration++;
  if (mode === 'reject') throw new Error('配置检查服务不可用，请重试。');
  if (mode === 'defer') return new Promise((resolve, reject) => pending.push({ root: gameRoot, resolve, reject }));
  return config(mode);
};
window.ogk.inspectHddSetup = async () => {
  counts.hdd++;
  if (hddFailure) throw new Error('HDD 检查服务不可用，请重试。');
  return { segatools: { installed: true, hasIni: true, missing: [] },
    icf: { installed: true, missing: [] }, bepinex: { directoryExists: true, preloaderExists: true } };
};
window.ogk.machineProfiles = async () => ({ machines: [], activeMachineId: null });
window.ogk.backupSegatools = async () => [];
window.ogk.segatoolsBackups = async () => [];
window.ogk.previewConfiguration = async () => { counts.writes++; throw new Error('Unexpected preview'); };
window.ogk.saveConfiguration = async () => { counts.writes++; throw new Error('Unexpected save'); };
for (const name of ['installHddSegatools', 'installHddIcf', 'installHddBepinex', 'installControllerIo']) {
  window.ogk[name] = async () => { counts.installs++; throw new Error(`Unexpected install: ${name}`); };
}
window.__configurationTest = {
  mode(value) { mode = value; }, hddFailure(value) { hddFailure = value; },
  chooseRoot(value) { nextRoot = value; }, counts: () => ({ ...counts }),
  pending: () => pending.map(item => item.root),
  settleOld(reject) { for (const request of pending.splice(0)) {
    if (reject) request.reject(new Error('过期目录读取失败，不应显示。'));
    else request.resolve(config('readError'));
  } }
};
