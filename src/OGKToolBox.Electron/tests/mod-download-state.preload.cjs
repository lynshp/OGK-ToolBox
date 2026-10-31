require('./character-selection.preload.cjs');
// Anonymous renderer-only fixture. No production install IPC or game files.
const startTransition = document.startViewTransition?.bind(document);
if (startTransition) document.startViewTransition = (...args) => {
  const transition = startTransition(...args);
  window.__modTransitionFinished = transition.finished.catch(() => {});
  return transition;
};
const root = 'C:\\anonymous-mod-downloads';
const summary = { gameRoot: root, musicCount: 0, cardCount: 0, characterCount: 0, resourceCount: 0, diagnosticCount: 0, gameVersion: '1.50.0' };
const snapshot = () => ({ summary, music: [], cards: [], characters: [], resources: [], diagnostics: [] });
const ids = ['FrameRate', 'ManualGC', 'SelectBGM', 'Pause'];
const installed = new Set(), jobs = [], listeners = new Set(), cancellations = [];
let reads = 0;
localStorage.setItem('ogk-toolbox.game-root.v1', root);
window.ogk.cachedScan = async () => snapshot();
window.ogk.librarySummary = async () => summary;
window.ogk.librarySection = async () => [];
window.ogk.inspectHddSetup = async () => ({ bepinex: { directoryExists: true, preloaderExists: true } });
window.ogk.inspectConfiguration = async () => {
  reads++;
  return { files: [{ kind: 'BepInEx', exists: true, entries: [] }, { kind: 'Mu3', exists: true, entries: [] }], diagnostics: [], mods: [...installed].map(name => ({
    name, nameText: name, kind: 'BepInEx', kindText: 'BepInEx', version: '2.0', isEnabled: true, statusText: '已启用', fileName: `${name}.dll`,
    configurationEntries: [{ section: 'Video', key: 'Framerate', value: '120', valueKind: 'Integer', description: `${name} setting` }]
  })) };
};
window.ogk.packageManifest = async () => ({ schemaVersion: 1, repository: 'anonymous', release: 'anonymous', optionPackages: [], mods: ids.map(id => ({ id, displayName: id, chineseName: id, version: '2.0', kind: 'BepInEx', size: 100, asset: `${id}.dll` })) });
window.ogk.onPackageProgress = callback => { listeners.add(callback); return () => listeners.delete(callback); };
window.ogk.downloadPackage = request => new Promise((resolve, reject) => jobs.push({ request, resolve, reject }));
window.ogk.cancelPackage = downloadId => cancellations.push(downloadId);
const emit = (job, phase) => listeners.forEach(callback => callback({ ...job.request, phase, percent: 100, received: 100, total: 100, speed: 0, message: phase }));
window.__modStateTest = {
  state: () => ({ reads, jobs: jobs.map(job => job.request), installed: [...installed], cancellations }),
  finish(index, eventOnly = false) { const job = jobs[index]; installed.add(job.request.id); emit(job, 'completed'); if (!eventOnly) job.resolve({}); },
  late(index) { emit(jobs[index], 'installing'); },
  cancel(index) { const job = jobs[index]; emit(job, 'cancelled'); job.reject(new Error('下载已取消。')); },
  resolve(index) { jobs[index].resolve({}); },
  promiseOnly(index) { const job = jobs[index]; installed.add(job.request.id); job.resolve({}); }
};
