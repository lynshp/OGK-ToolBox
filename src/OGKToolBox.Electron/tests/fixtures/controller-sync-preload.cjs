const { ipcRenderer } = require('electron');
const { createDemoBridge } = require('./controller-sync-bridge.cjs');
const snapshotListeners = new Set(), statusListeners = new Set();
const demo = createDemoBridge(value => snapshotListeners.forEach(fn => fn(value)), value => statusListeners.forEach(fn => fn(value)));
const bridge = {
  ...demo.bridge,
  onControllerSnapshot(fn) { snapshotListeners.add(fn); return () => snapshotListeners.delete(fn); },
  onControllerStatus(fn) { statusListeners.add(fn); return () => statusListeners.delete(fn); },
  onScanProgress: () => () => {}, onPackageProgress: () => () => {}, onWindowStateChange: () => () => {}, onUpdateStatus: () => () => {},
  minimizeWindow: async () => {}, closeWindow: async () => ipcRenderer.send('demo-close'), toggleWindowMaximize: async () => false
};
window.ogk = new Proxy(bridge, { get(target, key) {
  if (key in target) return target[key];
  // Unknown calls fail closed and are visible to regression assertions, never forwarded to a real bridge.
  return async (...args) => { demo.writes.push({ name: `UNEXPECTED:${String(key)}`, args }); throw new Error(`演示模式未实现 ${String(key)}`); };
} });
window.__controllerDemo = demo;
window.localStorage.setItem('ogk-toolbox.game-root.v1', 'SYNTHETIC-DEMO');
window.addEventListener('DOMContentLoaded', () => {
  const banner = document.createElement('div');
  banner.id = 'synthetic-demo-banner';
  banner.style.cssText = 'position:fixed;z-index:999;top:0;left:50%;transform:translateX(-50%);padding:4px 12px;background:#fff0e9;color:#8a4a23;border:1px solid #d94c1b;border-radius:0 0 7px 7px;font:600 12px/18px Segoe UI,sans-serif;';
  banner.textContent = '演示数据 · 无真实设备 / 无网络 / 不写游戏文件'; document.body.append(banner);
  // Demo-only physical selector: it is deliberately outside the product renderer and excluded from target learning.
  const tools = document.createElement('details'); tools.id = 'synthetic-demo-tools'; tools.dataset.mappingControls = '';
  tools.style.cssText = 'position:fixed;z-index:998;bottom:8px;right:8px;max-width:380px;padding:8px;border:1px solid #d94c1b;border-radius:8px;background:#fff;color:#263244;font:12px/20px Segoe UI,sans-serif;';
  const summary = document.createElement('summary'); summary.textContent = '演示：模拟实体手台按键'; tools.append(summary);
  ['L_A', 'L_B', 'L_C', 'L_Side', 'L_Menu', 'R_A', 'R_B', 'R_C', 'R_Side', 'R_Menu'].forEach((key, slot) => {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = key;
    button.style.cssText = 'margin:4px;padding:4px 8px;border:1px solid #c9d1dc;border-radius:7px;background:#f7fafd;color:#263244;';
    button.onclick = () => { demo.physical(slot); document.querySelector('.firmware-mapping-guide')?.focus(); }; tools.append(button);
  });
  const hint = document.createElement('p'); hint.textContent = '先点击“按键映射”，再在这里选实体键，随后按键盘 / 鼠标目标。全部为模拟事件，不验证硬件。'; tools.append(hint); document.body.append(tools);
  const positionTools = () => {
    const modal = document.querySelector('.firmware-mapping-panel');
    const parent = modal || document.body;
    if (tools.parentElement !== parent) parent.append(tools);
    tools.style.position = modal ? 'relative' : 'fixed';
    tools.style.bottom = modal ? 'auto' : '8px'; tools.style.right = modal ? 'auto' : '8px';
  };
  const observer = new MutationObserver(positionTools);
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('pagehide', () => observer.disconnect(), { once: true });
});
window.addEventListener('pagehide', () => demo.close());
