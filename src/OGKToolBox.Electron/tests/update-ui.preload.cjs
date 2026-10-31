require('./character-selection.preload.cjs');
let status = {
  packaged: true, currentVersion: '1.1.8', state: 'error', hasToken: false, source: 'auto',
  channels: { fastgithub: { state: 'failed', error: '本地代理启动失败' }, github: { state: 'reachable', latencyMs: 168 } },
  error: 'FastGithub · 校验安装包失败：sha512 checksum mismatch。可切换通道后重新检查。',
  diagnostics: ['2026-09-18T00:00:00Z FastGithub · 本地代理启动失败', '2026-09-18T00:00:01Z 原生 GitHub：更新源可达（168 ms）']
};
const listeners = new Set();
let installs = 0;
const calls = [];
window.ogk.getUpdateStatus = async () => status;
window.ogk.onUpdateStatus = callback => { listeners.add(callback); return () => listeners.delete(callback); };
window.ogk.checkForUpdate = async source => { calls.push(source); return status; };
window.__updateTest = {
  calls: () => calls,
  installs: () => installs,
  publish: patch => { status = { ...status, ...patch }; for (const listener of listeners) listener(status); }
};
window.ogk.installUpdate = async () => { installs++; window.__updateTest.publish({ state: 'installing' }); };

window.ogk.setGithubSources = async (source, downloadSource) => { window.__updateTest.publish({ source, downloadSource }); return status; };

window.ogk.inspectHddSetup = async () => ({ bepinex: { directoryExists: true, preloaderExists: true } });
window.ogk.optionPackages = async () => ({ directoryPath: "fixture", exists: true, packages: [], totalFiles: 0, totalSize: 0 });
