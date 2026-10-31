/* Production-page synthetic renderer regression + optional persistent manual demo.
   From Electron project: node_modules/.bin/electron tests/controller-sync-electron.cjs [--demo]
   PI_SCRATCH_DIR must name an isolated temporary/evidence root. No real application main/preload is loaded. */
const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const manual = process.argv.includes('--demo');
const root = process.env.PI_SCRATCH_DIR;
if (!root) throw new Error('PI_SCRATCH_DIR is required; never use the normal app profile.');
const evidence = path.join(root, 'controller-sync-renderer'); fs.mkdirSync(evidence, { recursive: true });
const profile = fs.mkdtempSync(path.join(root, manual ? 'controller-demo-profile-' : 'controller-test-profile-'));
app.setPath('userData', profile); app.setName('OGKToolBox Synthetic Controller Demo'); app.getVersion = () => '1.1.10';
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
let win, checks = 0; const errors = [], blockedNetwork = [];
process.on('uncaughtException', error => { fs.writeFileSync(path.join(evidence, 'launcher-error.txt'), error.stack || String(error)); console.error(error); app.exit(1); });
process.on('unhandledRejection', error => { fs.writeFileSync(path.join(evidence, 'launcher-error.txt'), error?.stack || String(error)); console.error(error); app.exit(1); });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const js = code => win.webContents.executeJavaScript(code, true);
const check = (value, message) => { assert.ok(value, message); checks++; };
async function until(code, label = code, timeout = 7000) {
  const end = Date.now() + timeout; while (Date.now() < end) { if (await js(`Boolean(${code})`)) return; await sleep(40); } throw new Error(`Timed out: ${label}`);
}
async function click(text, scope = '.app') {
  return js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope)} + ' button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) throw new Error('Missing/disabled button: ' + ${JSON.stringify(text)}); b.click(); return true; })()`);
}
async function key(code, key, virtualKey, modifiers = 0, location = 0, type = 'rawKeyDown', repeat = false) {
  await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey, modifiers, location, autoRepeat: repeat }); await sleep(30);
}
async function screenshot(name, selector) {
  if (selector) await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);
  await sleep(180); fs.writeFileSync(path.join(evidence, `${name}.png`), (await win.webContents.capturePage()).toPNG());
}
async function sharedSurfaceMotion(reduced) {
  const data = await js(`(() => {
    const host=document.querySelector('.app'),results=[];
    for(const name of ['confirm-dialog','hdd-wizard','image-viewer','card-details-dialog','player-save-editor','player-score-image-preview','player-editor-save-menu']) {
      const node=document.createElement(name==='card-details-dialog'?'dialog':'section');node.className=name;
      node.style.cssText='position:fixed;left:-10000px;top:0;width:100px;height:100px;';
      if(name==='card-details-dialog')node.setAttribute('open','');host.append(node);
      const style=getComputedStyle(node);results.push({name,animation:style.animationName,duration:style.animationDuration,ease:style.animationTimingFunction});node.remove();
    }
    const menu=document.createElement('div');menu.className='filter-popover';host.append(menu);results.push({name:'existing-menu',animation:getComputedStyle(menu).animationName});menu.remove();
    return results;
  })()`);
  check(data.slice(0,-1).every(item=>item.animation===(reduced?'none':'surface-fade-in')), `${reduced?'reduced':'normal'}: confirmation/HDD/image/card/editor/score-preview entry coverage`);
  check(data.at(-1).animation===(reduced?'none':'menu-reveal'), 'existing menu keeps its own motion, without duplicate surface animation');
  fs.writeFileSync(path.join(evidence, `shared-motion-${reduced?'reduced':'normal'}.json`),JSON.stringify(data,null,2));
}
async function geometry(label) {
  const data = await js(`(() => {
    const selectors = ['.controller-monitor-surface','.signal-canvas','.monitor-inspector','.firmware-mapping-panel','.lighting-accordion','.cab-lighting-editor','.cab-preset-list','.cab-lighting-toggles','.cab-mapping-toggle','.controller-card-row'];
    const boxes = selectors.flatMap(selector => [...document.querySelectorAll(selector)].map(e => { const r=e.getBoundingClientRect();return {selector,x:r.x,y:r.y,width:r.width,height:r.height,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight}; }));
    const overlaps=[];for(const selector of ['.cab-lighting-editor','.firmware-mapping-panel']){const parent=document.querySelector(selector);if(!parent)continue;const children=selector.includes('cab')?[...parent.children]:[...parent.children];for(let a=0;a<children.length;a++)for(let b=a+1;b<children.length;b++){const x=children[a].getBoundingClientRect(),y=children[b].getBoundingClientRect();if(Math.min(x.right,y.right)-Math.max(x.left,y.left)>2&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>2)overlaps.push([selector,a,b]);}}
    return {viewport:[innerWidth,innerHeight],boxes,overlaps,workspaceOverflow:document.querySelector('.workspace').scrollWidth-document.querySelector('.workspace').clientWidth};
  })()`);
  fs.writeFileSync(path.join(evidence, `${label}-geometry.json`), JSON.stringify(data, null, 2));
  check(data.workspaceOverflow <= 2, `${label}: no horizontal workspace overflow (${data.workspaceOverflow})`);
  check(data.overlaps.length === 0, `${label}: no lighting/mapping child overlap ${JSON.stringify(data.overlaps)}`);
  check(data.boxes.every(b => b.scrollWidth <= b.clientWidth + 2 || b.selector === '.controller-card-row'), `${label}: no internal horizontal layout overflow`);
  if (label !== 'narrow') {
    check(await js(`(() => {const w=document.querySelector('.workspace'),r=w.getBoundingClientRect(),panels=[...document.querySelectorAll('.controller-monitor-surface,.controller-accordions')];return w.scrollHeight<=w.clientHeight+2&&panels.every(e=>{const b=e.getBoundingClientRect();return b.top>=r.top-2&&b.bottom<=r.bottom+2;});})()`), `${label}: entire workstation fits default-height viewport without vertical scrolling`);
  }
  check(await js(`(() => {const [a,b]=document.querySelectorAll('.cab-lighting-toggles button');if(!a||!b)return false;const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return Math.abs(x.y-y.y)<1&&Math.abs(x.width-y.width)<1&&Math.abs(x.height-y.height)<1;})()`), `${label}: game lighting and reactive controls share one equal-width row`);
  check(await js(`(() => {const b=document.querySelector('.firmware-mapping-trigger'),s=document.querySelector('.signal-canvas');if(!b||!s)return false;const x=b.getBoundingClientRect(),y=s.getBoundingClientRect();return b.closest('.signal-canvas')===s&&x.left>=y.left&&x.right<=y.right&&x.bottom<=y.bottom&&y.bottom-x.bottom<24&&y.right-x.right<24;})()`), `${label}: mapping trigger is inside monitor lower-right corner`);
  check(await js(`[...document.querySelectorAll('.cab-preset-list button')].every(b=>parseFloat(getComputedStyle(b).fontSize)>=14)`), `${label}: preset labels are enlarged to 14px`);
  if (label !== 'narrow') check(await js(`[...document.querySelectorAll('.cab-preset-list button span')].every(e=>e.scrollWidth<=e.clientWidth+1)`), `${label}: enlarged preset text is not clipped`);
  return data;
}
async function testFlow() {
  await until(`document.querySelector('.app.boot-ready')`);
  await sharedSurfaceMotion(false);
  await click('控制器', 'nav');
  await until(`document.querySelector('.firmware-mapping-trigger') && !document.querySelector('.controller-transition-shell.is-loading')`);
  check(await js(`!document.querySelector('.firmware-mapping-panel') && ![...document.querySelectorAll('.controller-page button')].some(b=>b.textContent==='恢复默认')`), 'idle KM exposes only one trigger, not an inline guide or reset row');
  await js(`window.__controllerDemo.patch({deviceConfig:{isKmMode:false},inputModes:{current:'native'}})`); await sleep(80);
  check(await js(`!document.querySelector('.firmware-mapping-trigger') && !document.querySelector('.firmware-mapping-panel')`), 'Native mode never shows firmware mapping entry');
  await js(`window.__controllerDemo.patch({deviceConfig:{isKmMode:true},inputModes:{current:'km'}})`); await until(`document.querySelector('.firmware-mapping-trigger') && !document.querySelector('.controller-transition-shell.is-loading')`);
  await sleep(350);
  check((await js(`window.__controllerDemo.writes`)).length === 0, 'mounting production page sends zero writes');
  check(await js(`document.querySelector('.information-content').textContent.includes('就绪') && document.querySelector('.information-content').textContent.includes('无卡')`), 'reader ready is independent of no card');
  win.setContentSize(1440, 900); await sleep(200);
  await click('框体灯'); await geometry('light-default'); await screenshot('light-connected');
  const workstationHeight = await js(`document.querySelector('.controller-transition-content').getBoundingClientRect().height`);
  await click('按键映射');
  await until(`document.querySelector('.firmware-mapping-panel')?.matches(':popover-open')`);
  check(await js(`getComputedStyle(document.querySelector('.firmware-mapping-panel')).animationName==='surface-fade-in' && getComputedStyle(document.querySelector('.mapping-current-instruction')).animationName==='workspace-page-in'`), 'popover and text use the shared motion family');
  await js(`window.__guideMotion={panel:document.querySelector('.firmware-mapping-panel'),guide:document.querySelector('.firmware-mapping-guide'),starts:0};window.__guideMotion.panel.addEventListener('animationstart',event=>{if(event.target===window.__guideMotion.panel)window.__guideMotion.starts++;})`);
  check(await js(`!document.querySelector('dialog:modal') && document.querySelector('.firmware-mapping-panel').getAttribute('aria-modal')==='false' && getComputedStyle(document.querySelector('.firmware-mapping-panel'),'::backdrop').pointerEvents==='none'`), 'guidance is a local popover with no screen-blocking backdrop');
  check(await js(`Math.abs(document.querySelector('.controller-transition-content').getBoundingClientRect().height-${workstationHeight})<1`), 'mapping popover adds zero workstation height');
  check(await js(`(() => {const r=document.querySelector('.firmware-mapping-panel').getBoundingClientRect();return r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth;})()`), 'mapping guide fits viewport');
  await until(`window.__controllerDemo.snapshot().keyMapping.phase === 'Starting'`);
  await key('KeyZ', 'z', 90); await key('KeyZ', 'z', 90, 0, 0, 'keyUp');
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-target').length===0`), 'Starting installs no target capture');
  await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Editing'`);
  await js(`window.__controllerDemo.stage('Editing','WaitingForRelease')`);
  check(await js(`document.querySelector('.firmware-mapping-guide').dataset.guideStep==='1' && document.querySelector('.mapping-current-instruction h3').textContent==='松开所有按键' && document.querySelectorAll('.mapping-step-overview li').length===4`), 'step overview starts with release and keeps all four step labels visible');
  await screenshot('guide-1-release', '.firmware-mapping-panel');
  await js(`window.__controllerDemo.stage('Editing','Controller')`);
  check(await js(`document.querySelector('.firmware-mapping-guide').dataset.guideStep==='2' && document.querySelector('.mapping-step-overview [aria-current="step"]').textContent.includes('选择实体键') && ![...document.querySelectorAll('.firmware-mapping-panel button')].some(b=>b.textContent==='完成映射')`), 'only the current physical-key instruction is actionable before choosing a target');
  await screenshot('guide-2-controller', '.firmware-mapping-panel');
  check(await js(`document.querySelectorAll('.controller-key:not(:disabled)').length===0 && document.querySelector('.controller-accordions').inert`), 'editing disables virtual input and unrelated configuration');
  await js(`window.__guideMotion.text=document.querySelector('.mapping-current-instruction');for(let i=0;i<4;i++)window.__controllerDemo.patch({input:{lever:i}})`); await sleep(40);
  check(await js(`window.__guideMotion.panel===document.querySelector('.firmware-mapping-panel') && window.__guideMotion.guide===document.querySelector('.firmware-mapping-guide') && window.__guideMotion.text===document.querySelector('.mapping-current-instruction')`), 'poll updates keep the popover, capture area and current text layer mounted');
  const outsideCount = await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-target').length`);
  await js(`document.querySelector('.monitor-topbar').setAttribute('tabindex','-1');document.querySelector('.monitor-topbar').focus()`);
  await key('KeyB','b',66); await key('KeyB','b',66,0,0,'keyUp');
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-target').length===${outsideCount}`), 'outside page keyboard input is not learned');
  check(await js(`(() => {const r=document.querySelector('.monitor-topbar').getBoundingClientRect();return !!document.elementFromPoint(r.left+10,r.top+10)?.closest('.monitor-topbar');})()`), 'outside monitor is not covered by an overlay');
  await js(`window.__controllerDemo.patch({input:{leftA:true}})`); await sleep(80);
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-target').length===0`), 'physical snapshot edges never infer firmware capture');
  await js(`window.__controllerDemo.physical(0);document.querySelector('.firmware-mapping-guide').focus()`);
  check(await js(`document.querySelector('.firmware-mapping-guide').dataset.guideStep==='3' && !document.querySelector('.firmware-mapping-guide svg, .firmware-mapping-guide img, .firmware-mapping-guide canvas') && document.querySelectorAll('.mapping-current-instruction').length===1 && document.querySelector('.mapping-selection-label').textContent.includes('左 A')`), 'physical selection advances to one text-only target instruction');
  check(await js(`window.__guideMotion.guide===document.querySelector('.firmware-mapping-guide') && window.__guideMotion.text!==document.querySelector('.mapping-current-instruction') && document.activeElement===window.__guideMotion.guide && window.__guideMotion.starts<=1`), 'semantic step transition animates only text, keeps focus and never replays popover entry');
  await screenshot('guide-3-target', '.firmware-mapping-panel');
  await key('ShiftRight', 'Shift', 161, 8, 2); await key('ShiftRight', 'Shift', 161, 8, 2, 'rawKeyDown', true);
  check(await js(`window.__controllerDemo.snapshot().keyMapping.draft[0]===0xe5`), 'trusted Electron RightShift maps E5');
  check(await js(`document.querySelector('[data-physical-key="L_A"]').textContent==='R SHIFT' && document.querySelector('.firmware-mapping-guide').textContent.includes('松开')`), 'draft label and release guide update from backend');
  check(await js(`document.querySelector('.firmware-mapping-guide').dataset.guideStep==='4' && document.querySelector('.mapping-current-instruction h3').textContent==='松开刚才的按键' && ![...document.querySelectorAll('.firmware-mapping-panel button')].some(b=>b.textContent==='完成映射')`), 'target press advances to release-confirm but cannot finish before release');
  await screenshot('guide-4-release', '.firmware-mapping-panel');
  await key('ShiftRight', 'Shift', 161, 0, 2, 'keyUp');
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-target' && x.args[1]===0xe5).length===2`), 'repeat ignored, exact down/up pair retained');
  await until(`document.querySelector('.firmware-mapping-guide').dataset.guideState==='confirm'`);
  check(await js(`document.querySelector('.firmware-mapping-guide').dataset.guideStep==='2' && document.querySelector('.mapping-step-overview [aria-current="step"]').textContent.includes('选择实体键') && document.querySelectorAll('.mapping-step-overview .is-complete').length===1 && ![...document.querySelectorAll('.firmware-mapping-panel button')].some(b=>b.textContent==='继续映射') && [...document.querySelectorAll('.firmware-mapping-panel button')].some(b=>b.textContent==='完成映射') && document.querySelector('.mapping-current-instruction p').textContent==='按下手台按键继续映射，或直接保存结束。' && !document.querySelector('.firmware-mapping-panel').textContent.includes('学习中')`), 'completed pair returns overview to step two with exact instruction and no Continue or Editing badge');
  await screenshot('guide-pair-complete', '.firmware-mapping-panel');
  await js(`window.__controllerDemo.physical(3)`);
  check(await js(`document.querySelector('.firmware-mapping-guide').dataset.guideStep==='3' && document.querySelector('.mapping-selection-label').textContent.includes('左 SIDE')`), 'next physical press directly continues without a button');
  // Move into view, then a trusted mouse event. Avoid the Finish/Cancel toolbar.
  await js(`document.querySelector('.firmware-mapping-guide').scrollIntoView({block:'center'})`); await sleep(60);
  const pos = await js(`(() => {const r=document.querySelector('.firmware-mapping-guide').getBoundingClientRect();return {x:r.x+20,y:r.y+10};})()`);
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...pos, button: 'right', buttons: 2, clickCount: 1 });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', ...pos, button: 'right', buttons: 0, clickCount: 1 }); await sleep(80);
  check(await js(`window.__controllerDemo.snapshot().keyMapping.draft[3]===0xf1`), 'trusted mouse right maps F1');
  check(await js(`window.__controllerDemo.writes.every(x=>x.name.startsWith('mapping-'))`), 'learning sends zero virtual/configuration/rescan/bootloader writes');
  await sleep(450); check(await js(`window.__controllerDemo.renewals.includes(window.__controllerDemo.snapshot().keyMapping.sessionId)`), 'active session heartbeat carries matching session id');
  await screenshot('mapping-editing', '.firmware-mapping-panel');
  await click('完成映射');
  check(await js(`!document.querySelector('.firmware-mapping-panel')`), 'Finish dismisses the guide immediately');
  await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Saving'`);
  await js(`window.dispatchEvent(new Event('blur'))`); await sleep(50);
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-cancel').length===0`), 'Saving blur never requests rollback');
  await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Idle'`); await js(`window.dispatchEvent(new Event('focus'))`);
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-finish').length===1 && window.__controllerDemo.snapshot().keyMapping.values[10]===0x28`), 'finish once, preserved eleventh slot');
  const renewalCount = await js(`window.__controllerDemo.renewals.length`); await sleep(450);
  check(await js(`window.__controllerDemo.renewals.length===${renewalCount}`), 'idle clears heartbeat');
  check(await js(`!document.querySelector('.firmware-mapping-panel') && window.__controllerDemo.snapshot().operation.status==='Verified'`), 'closed guide does not interrupt background readback and resume');
  const targetCount = await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-target').length`);
  await click('按键映射'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Editing'`);
  await click('取消'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Idle'`);
  await click('恢复默认'); await key('KeyX', 'x', 88); await key('KeyX', 'x', 88, 0, 0, 'keyUp');
  await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Idle'`);
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-target').length===${targetCount} && window.__controllerDemo.writes.filter(x=>x.name==='mapping-finish').length===1 && window.__controllerDemo.snapshot().keyMapping.values[0]===4`), 'restore defaults auto-finishes without targets or second Finish');
  const cancelsBeforeBlur = await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-cancel').length`);
  await click('重新映射'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Editing'`); await js(`window.dispatchEvent(new Event('blur'))`);
  await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Idle'`); await js(`window.dispatchEvent(new Event('focus'))`);
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='mapping-cancel').length===${cancelsBeforeBlur + 1}`), 'Editing blur cancels only captured app session');
  await click('重新映射'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Editing'`);
  await js(`document.querySelector('.firmware-mapping-guide').focus()`); await key('Tab', 'Tab', 9); await key('Tab', 'Tab', 9, 0, 0, 'keyUp');
  // Shift+Tab goes from the guide to Cancel; keyboard focus remains visible using existing accent.
  await key('Tab', 'Tab', 9, 8); await key('Tab', 'Tab', 9, 0, 0, 'keyUp');
  await js(`document.querySelector('.firmware-mapping-actions button:last-child').focus()`);
  await key('Tab', 'Tab', 9); await key('Tab', 'Tab', 9, 0, 0, 'keyUp');
  await key('Tab', 'Tab', 9, 8); await key('Tab', 'Tab', 9, 0, 0, 'keyUp');
  check(await js(`document.activeElement.closest('[data-mapping-controls]') && document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle!=='none'`), 'keyboard controls have visible focus and are not captured');
  await click('取消'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Idle'`);
  await click('关闭', '.firmware-mapping-panel');
  check(await js(`!document.querySelector('.firmware-mapping-panel') && document.activeElement.matches('.firmware-mapping-trigger')`), 'closing completed modal restores trigger focus');
  await click('按键映射'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Editing'`);
  await click('取消');
  await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Idle'`); await click('关闭', '.firmware-mapping-panel');
  check(await js(`!document.querySelector('.firmware-mapping-panel:popover-open')`), 'local popover cancels editable session before dismissal');
  await click('框体灯'); await click('黑色背景');
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='lighting').at(-1).args[0].cabPreset===3 && window.__controllerDemo.writes.filter(x=>x.name==='lighting').at(-1).args[0].cabReactive===true`), 'black preset preserves reactive mode');
  await js(`document.querySelector('input[aria-label="灯光亮度"]').focus()`);
  await key('ArrowLeft', 'ArrowLeft', 37); await key('ArrowLeft', 'ArrowLeft', 37, 0, 0, 'keyUp'); await sleep(80);
  check(await js(`window.__controllerDemo.writes.some(x=>x.name==='brightness') && window.__controllerDemo.snapshot().deviceConfig.cabReactive===true`), 'brightness edit retains reactive setting');
  await click('地键灯光'); await js(`document.querySelector('input[aria-label="地键灯光 R"]').focus()`);
  await key('ArrowLeft', 'ArrowLeft', 37); await key('ArrowLeft', 'ArrowLeft', 37, 0, 0, 'keyUp'); await sleep(60);
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='lighting').at(-1).args[0].groundR===254 && window.__controllerDemo.writes.filter(x=>x.name==='lighting').at(-1).args[0].cabReactive===true`), 'RGB edit retains reactive setting');
  await click('框体灯'); await js(`document.querySelector('.cab-mapping-toggle').click()`); await sleep(60);
  check(await js(`window.__controllerDemo.writes.filter(x=>x.name==='lighting').at(-1).args[0].cabReactive===true`), 'game mapping edit retains reactive setting');
  await js(`(() => {const b=[...document.querySelectorAll('.cab-mapping-toggle')].find(b=>b.textContent.includes('击打响应'));b.click();})()`);
  check(await js(`window.__controllerDemo.snapshot().deviceConfig.cabReactive===false`), 'reactive toggle sends actual update');
  await js(`window.__controllerDemo.patch({capabilities:{reactiveLighting:false}})`); await sleep(60);
  check(await js(`[...document.querySelectorAll('.cab-mapping-toggle')].find(b=>b.textContent.includes('击打响应')).disabled`), 'capability gate cannot be overridden by general writable state');
  await js(`document.querySelector('.app').classList.add('dark')`); await geometry('dark-default'); await screenshot('dark-connected');
  for (const [width,height] of [[1280,800],[1080,720]]) {
    win.setContentSize(width,height); await sleep(180); await geometry(`default-${width}x${height}`);
    await click('按键映射'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Editing'`);
    const popupBox = await js(`(() => {const p=document.querySelector('.firmware-mapping-panel:popover-open'),b=document.querySelector('.firmware-mapping-trigger');return {popup:p.getBoundingClientRect().toJSON(),anchor:b.getBoundingClientRect().toJSON(),style:p.getAttribute('style'),viewport:[innerWidth,innerHeight]};})()`);
    fs.writeFileSync(path.join(evidence, `popover-${width}x${height}.json`), JSON.stringify(popupBox,null,2));
    check(await js(`(() => {const r=document.querySelector('.firmware-mapping-panel:popover-open').getBoundingClientRect();return r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth;})()`), `${width}x${height}: guidance stays inside compact window`);
    await click('取消'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Idle'`); await click('关闭', '.firmware-mapping-panel');
  }
  for (const [readerState, text] of ['离线','初始化中','就绪','通信异常'].entries()) {
    await js(`window.__controllerDemo.patch({card:{readerStatusValid:true,readerState:${readerState},readerError:7,present:true,identifier:'DEMO-LONG-IDENTIFIER-NOT-A-REAL-CARD-'.repeat(4)}})`); await sleep(30);
    check(await js(`document.querySelector('.information-content').textContent.includes(${JSON.stringify(text)}) && document.querySelector('.controller-card-identifier').title.includes('DEMO-LONG')`), `reader state ${readerState} and truncated identifier tooltip`);
  }
  await js(`window.__controllerDemo.patch({power:{valid:true,cableConnected:false},card:{readerStatusValid:false,present:false}})`); await sleep(50);
  check(await js(`document.querySelector('.information-content').textContent.includes('未知（固件未提供）') && document.querySelector('.information-content').textContent.includes('未连接')`), 'reader unknown / cable disconnected');
  win.setContentSize(760, 1000); await sleep(220); await geometry('narrow'); await screenshot('narrow-connected');
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await sleep(120);
  fs.writeFileSync(path.join(evidence, 'reduced-motion.json'), JSON.stringify(await js(`({matches:matchMedia('(prefers-reduced-motion: reduce)').matches,duration:getComputedStyle(document.querySelector('.cab-mapping-toggle i'),'::after').transitionDuration})`), null, 2));
  check(await js(`matchMedia('(prefers-reduced-motion: reduce)').matches && parseFloat(getComputedStyle(document.querySelector('.cab-mapping-toggle i'),'::after').transitionDuration)<=0.00001`), 'reduced-motion media disables stateful toggle motion (shared system uses 0.01ms)');
  await sharedSurfaceMotion(true);
  await click('按键映射'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Editing'`);
  fs.writeFileSync(path.join(evidence,'reduced-guide-motion.json'),JSON.stringify(await js(`({panel:getComputedStyle(document.querySelector('.firmware-mapping-panel')).animationName,text:getComputedStyle(document.querySelector('.mapping-current-instruction')).animationName,marker:getComputedStyle(document.querySelector('.mapping-step-overview li > span')).transitionProperty})`),null,2));
  check(await js(`getComputedStyle(document.querySelector('.firmware-mapping-panel')).animationName==='none' && getComputedStyle(document.querySelector('.mapping-current-instruction')).animationName==='none' && getComputedStyle(document.querySelector('.mapping-step-overview li > span')).transitionProperty==='none'`), 'reduced motion disables popover, step text and step marker motion');
  await click('取消'); await until(`window.__controllerDemo.snapshot().keyMapping.phase==='Idle'`); await click('关闭','.firmware-mapping-panel');
  win.setContentSize(1440, 900); await sleep(150);
  // An older provider omits every new field. Initial rendering remains passive, including SimGEKI and IO4.
  for (const kind of ['Pico','SimGEKI','IO4Compatible']) {
    await js(`window.__controllerDemo.legacy(${JSON.stringify(kind)})`); await sleep(180);
    check(await js(`!document.querySelector('.firmware-mapping-trigger') && !document.querySelector('.firmware-mapping-panel') && window.__controllerDemo.writes.length===0`), `${kind} older snapshot: no mapping controls / no unsupported writes`);
  }
  // Keyboard-only Segatools monitor retains original A/S/D etc and must not call firmware APIs.
  await js(`window.__controllerDemo.reset();window.__controllerDemo.setKeyboard(true);window.__controllerDemo.patch({source:{connectionId:'offline-demo'},identity:{kind:'Unknown'},state:'Searching',capabilities:{inputMonitor:false,keyMapping:false},keyMapping:null});window.__controllerDemo.writes.length=0`);
  await until(`document.querySelector('.controller-page.is-keyboard-input')`);
  await key('KeyA', 'a', 65);
  check(await js(`document.querySelector('[data-physical-key="L_A"]').classList.contains('is-held')`), 'keyboard-only monitor still responds to Segatools A key');
  await key('KeyA', 'a', 65, 0, 0, 'keyUp');
  check(await js(`!document.querySelector('.firmware-mapping-panel') && window.__controllerDemo.writes.length===0`), 'keyboard-only has zero firmware writes');
  check(errors.length === 0, `zero renderer exceptions: ${errors.join('; ')}`);
}
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => { const remote = !details.url.startsWith('file:') && !details.url.startsWith('data:') && !details.url.startsWith('devtools:'); if (remote) blockedNetwork.push(details.url); callback({ cancel: remote }); });
  win = new BrowserWindow({ width: 1440, height: 900, frame: false, show: manual, title: '控制器 · 合成演示数据（非硬件）', webPreferences: { preload: path.join(__dirname, 'fixtures/controller-sync-preload.cjs'), contextIsolation: false, nodeIntegration: false, sandbox: false, backgroundThrottling: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('console-message', event => { if (event.level === 'error' && !event.message.includes('frame-ancestors') && !event.message.includes('Electron Security Warning')) errors.push(event.message); });
  win.webContents.on('render-process-gone', (_e, details) => errors.push(JSON.stringify(details)));
  ipcMain.on('demo-close', () => win.close());
  try {
    await win.loadFile(path.join(__dirname, '../dist/index.html'));
    win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (manual) { await until(`document.querySelector('.app.boot-ready')`); await click('控制器', 'nav'); return; }
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await testFlow();
    fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify({ passed: true, checks, errors, blockedNetwork, profile, productionPage: path.join(__dirname, '../dist/index.html') }, null, 2));
    console.log(`PASS ${checks} production Electron synthetic renderer assertions. Evidence: ${evidence}`); app.exit(0);
  } catch (error) {
    if (win && !win.isDestroyed()) { fs.writeFileSync(path.join(evidence, 'failure.png'), (await win.webContents.capturePage()).toPNG()); fs.writeFileSync(path.join(evidence, 'failure-dom.txt'), await js(`document.body.innerText`)); }
    fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify({ passed: false, checks, error: error.stack, errors, blockedNetwork, profile }, null, 2));
    console.error(error); app.exit(1);
  }
});
app.on('window-all-closed', () => app.quit());
