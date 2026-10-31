const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), [__filename], { env, stdio: 'inherit', windowsHide: true });
  child.on('error', error => { console.error(error); process.exitCode = 1; }); child.on('exit', code => process.exitCode = code ?? 1);
} else {
  const { app, BrowserWindow } = require('electron');
  const output = path.join(process.env.PI_SCRATCH_DIR || require('node:os').tmpdir(), `quick-entry-${Date.now()}`);
  fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile')); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu');
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    const errors = [], checks = []; let win;
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const ev = code => win.webContents.executeJavaScript(code, true);
    const wait = async expression => { const end = Date.now() + 10000; while (Date.now() < end) { if (await ev(`Boolean(${expression})`)) return; await sleep(30); } throw Error(`Timeout: ${expression}\n${await ev('document.body.textContent')}`); };
    const press = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const button = text => ev(`[...document.querySelectorAll('.workspace button')].find(button=>button.textContent.trim()===${JSON.stringify(text)}).click()`);
    const complete = (kind, result = 'success', all = false) => ev(`window.__quickEntryTest.complete(${JSON.stringify(kind)},${JSON.stringify(result)},${all})`);
    const pending = kind => wait(`window.__quickEntryTest.state().pending.some(item=>item.kind===${JSON.stringify(kind)})`);
    const nav = async page => { await ev('window.__musicRangeTransition'); await press(`[data-nav-page="${page}"]`); await wait(`document.querySelector('[data-nav-page="${page}"]').getAttribute('aria-current')==='page'`); await ev('window.__musicRangeTransition'); };
    const skeleton = kind => wait(`document.querySelector('.loading-skeleton-${kind}[aria-busy="true"]')`);
    const navBusy = (page, busy) => wait(`(document.querySelector('[data-nav-page="${page}"]').getAttribute('aria-busy')==='true')===${busy}`);
    const reload = async () => { const loaded = new Promise(resolve => win.webContents.once('did-finish-load', resolve)); win.webContents.reload(); await loaded; };
    const mouseClick = async selector => {
      await ev('window.__musicRangeTransition'); win.webContents.focus();
      const point = await ev(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}),r=b.getBoundingClientRect(),p={x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};if(!b.contains(document.elementFromPoint(p.x,p.y)))throw Error('Not hit-testable: '+${JSON.stringify(selector)});return p;})()`);
      win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point }); win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
    };
    const open = async mode => {
      win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { preload: path.join(__dirname, 'quick-entry.preload.cjs'), additionalArguments: [`--fixture-mode=${mode}`], contextIsolation: false, sandbox: false, offscreen: true, backgroundThrottling: false } });
      win.webContents.on('console-message', detail => { if (detail.level === 'error' && !detail.message.includes('frame-ancestors') && !detail.message.includes('Electron Security Warning')) errors.push(detail.message); });
      win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true }));
      await win.loadFile(path.join(__dirname, '../dist/index.html')); await wait(`document.querySelector('.boot-quick-entry button')`);
    };
    try {
      await open('unvisited-background'); await pending('configuration'); await mouseClick('.boot-quick-entry button'); await wait(`document.querySelector('.app.boot-ready')`);
      for(const page of ['music','cards','characters','player-saves'])await navBusy(page,true);
      await complete('configuration'); await pending('cache'); await complete('cache');
      for(const kind of ['music','cards','characters','diagnostics']){
        await wait(`window.__quickEntryTest.state().pending.some(item=>item.kind==='section'&&item.payload.kind==='${kind}')`);
        assert.equal(await ev(`document.querySelector('[aria-current="page"]').dataset.navPage`),'home');
        if(kind==='music')fs.writeFileSync(path.join(output,'unvisited-loading.png'),(await win.webContents.capturePage()).toPNG());
        await complete('section');
      }
      await pending('saves'); await complete('packages','success',true); await complete('saves','success',true);
      for(const page of ['music','cards','characters','diagnostics','player-saves','option-packages'])await navBusy(page,false);
      assert.equal(await ev(`document.querySelector('[aria-current="page"]').dataset.navPage`),'home');
      assert.deepEqual(await ev(`window.__quickEntryTest.state().calls.filter(item=>item.kind==='section').map(item=>item.payload.kind)`),['music','cards','characters','diagnostics']);
      await ev('window.__quickEntryTest.poll()'); await sleep(40); assert.equal(await ev(`window.__quickEntryTest.state().calls.filter(item=>item.kind==='saves').length`),1);
      await nav('music'); await wait(`document.querySelector('.music-grid-row')`); assert.equal(await ev(`window.__quickEntryTest.state().calls.filter(item=>item.kind==='section').length`),4);
      checks.push('without clicking any navigation item, metadata and saves load in the background and all ready indicators stop; opening a prepared page reuses its data');win.destroy();
      await open('join-initial-save'); await pending('configuration'); await mouseClick('.boot-quick-entry button'); await complete('configuration'); await pending('cache'); await complete('cache');
      for(let index=0;index<4;index++){await pending('section');await complete('section');}
      await pending('saves');await nav('music');await skeleton('music');assert.equal(await ev(`window.__quickEntryTest.state().calls.filter(item=>item.kind==='saves').length`),1);
      await complete('saves','success',true);await wait(`document.querySelector('.music-grid-row')`);await navBusy('music',false);checks.push('entering a page while its initial save is preloading shares the same request');win.destroy();
      await open('unvisited-index-failure');await pending('configuration');await mouseClick('.boot-quick-entry button');await complete('configuration');await pending('cache');await complete('cache','empty');await pending('scan');await complete('scan','error');
      await pending('saves');await complete('saves','error',true);await navBusy('music',false);await navBusy('player-saves',false);assert.equal(await ev(`document.querySelector('[aria-current="page"]').dataset.navPage`),'home');checks.push('index rebuild failure on the home page does not leave unvisited save indicators spinning forever');win.destroy();
      await open('slow'); await pending('configuration');
      assert.deepEqual(await ev('window.__quickEntryTest.state().calls.map(item=>item.kind)'), ['configuration']);
      await sleep(100); assert.ok(await ev(`!!document.querySelector('.app.boot-active .boot-loading-screen .boot-quick-entry button')`)); assert.equal(await ev(`!!document.querySelector('.app.boot-ready')`), false);
      await mouseClick('.boot-quick-entry button'); await wait(`document.querySelector('.app.boot-ready')`);
      assert.equal(await ev(`!!document.querySelector('.boot-quick-entry')`), false); await navBusy('music', true); await navBusy('sega', true);
      await wait(`document.querySelector('.titlebar-version')?.textContent==='v1.1.10'`); assert.ok(await ev(`Number(getComputedStyle(document.querySelector('.titlebar-version')).opacity)<1`));
      checks.push('manual default stays on the loading page until clicked; quick button is removed after entry; titlebar shows the runtime version with low contrast');
      for (const [page, kind] of [['music', 'music'], ['player-saves', 'player'], ['option-packages', 'packages'], ['resources', 'music'], ['sega', 'configuration']]) { await nav(page); await skeleton(kind); }
      assert.deepEqual(await ev('window.__quickEntryTest.state().calls.map(item=>item.kind)'), ['configuration']);
      checks.push('trusted quick entry works before any resource read; unloaded pages show skeletons; configuration has strict startup priority');
      await complete('configuration'); await pending('cache'); await wait(`document.querySelector('.sega-page [role="switch"]:not(:disabled)')`);
      await navBusy('sega', false);
      await mouseClick('.sega-page [role="switch"]'); await wait(`window.__quickEntryTest.state().io4==='0'`);
      await nav('mods'); await wait(`document.querySelector('.workspace [role="switch"]:not(:disabled)')`); await mouseClick('.workspace [role="switch"]'); await wait(`window.__quickEntryTest.state().enabled===false`);
      assert.ok(await ev(`window.__quickEntryTest.state().pending.some(item=>item.kind==='cache')`));
      checks.push('SegaTools save and Mod toggle work while the resource index is still pending');
      await complete('cache'); await sleep(180); assert.equal(await ev(`document.querySelector('[aria-current="page"]').dataset.navPage`), 'mods');
      await nav('resources'); await pending('resources'); await complete('resources'); await wait(`document.querySelector('.resource-pager')`); checks.push('resource browser waits for the initial index before requesting its first page');
      await nav('music'); await pending('section'); await skeleton('music');
      await complete('section', 'error'); await wait(`document.querySelector('.workspace [role="alert"]')`); assert.equal(await ev(`!!document.querySelector('.workspace .loading-skeleton')`), false);
      await button('重试加载'); await pending('section'); await skeleton('music'); await complete('section'); await skeleton('music');
      await pending('saves'); await complete('saves', 'success', true); await wait(`document.querySelector('.music-grid-row')`);
      await navBusy('music', false);
      await ev(`document.querySelector('.virtual-music-list').scrollTop=2000`); await wait(`document.querySelector('.music-grid-row')?.dataset.musicId!=='1'`);
      checks.push('slow score readiness mounts the virtual list with a working scroll subscription');
      checks.push('background index completion preserves navigation; music section failure retries and both catalog and scores leave loading');
      await nav('player-saves'); await wait(`document.querySelector('.player-saves-page')`);
      await ev(`[...document.querySelectorAll('[role="dialog"] button')].find(b=>/知道了|关闭|稍后/.test(b.textContent))?.click()`);
      assert.equal(await ev(`!!document.querySelector('.workspace .loading-skeleton')`), false);
      checks.push('loaded play data is shown without replacing it during background polling');
      await nav('option-packages'); await skeleton('packages'); await navBusy('option-packages', true); await complete('packages', 'error', true); await wait(`document.querySelector('.option-state.error-state')`); await navBusy('option-packages', false);
      await button('重试'); await skeleton('packages'); await navBusy('option-packages', true); await complete('packages', 'success', true); await wait(`document.querySelector('.option-package-list')`); await navBusy('option-packages', false); assert.equal(await ev(`!!document.querySelector('.workspace .loading-skeleton')`), false);
      checks.push('package directory failure exits skeleton and retry can resolve to a genuinely empty directory');
      assert.notEqual(await ev(`document.querySelector('[data-nav-page="player-saves"] path').getAttribute('d')`), await ev(`document.querySelector('[data-nav-page="option-packages"] path').getAttribute('d')`));
      await nav('characters'); await pending('section'); await skeleton('music');
      const animation = await ev(`getComputedStyle(document.querySelector('.skeleton-block'),'::after').animationName`); assert.equal(animation, 'skeleton-sweep');
      assert.equal(await ev(`getComputedStyle(document.querySelector('[data-nav-page="characters"] .nav-loading-spinner')).animationName`), 'nav-loading-spin');
      await sleep(100); fs.writeFileSync(path.join(output, 'light.png'), (await win.webContents.capturePage()).toPNG());
      await ev(`document.querySelector('.app').classList.add('dark')`); fs.writeFileSync(path.join(output, 'dark.png'), (await win.webContents.capturePage()).toPNG());
      win.setContentSize(760, 1000); await wait('innerWidth===760'); await sleep(200);
      assert.ok(await ev(`(()=>{const r=document.querySelector('.skeleton-layout').getBoundingClientRect();return r.x>=0&&r.right<=innerWidth})()`));
      fs.writeFileSync(path.join(output, 'narrow.png'), (await win.webContents.capturePage()).toPNG());
      win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      assert.equal(await ev(`getComputedStyle(document.querySelector('.skeleton-block'),'::after').animationName`), 'none'); assert.equal(await ev(`getComputedStyle(document.querySelector('[data-nav-page="characters"] .nav-loading-spinner')).animationName`), 'none'); win.webContents.debugger.detach();
      checks.push('save disk icon differs from package folder; shimmer animates, fits 760px and honors reduced motion; light/dark screenshots captured');
      win.destroy();
      await open('music-poll'); await pending('configuration'); await mouseClick('.boot-quick-entry button'); await complete('configuration'); await pending('cache'); await complete('cache'); await nav('music'); await pending('section'); await complete('section'); await pending('saves'); await complete('saves', 'error', true); await wait(`document.querySelector('.music-filters>input')`);
      await ev(`(()=>{const input=document.querySelector('.music-filters>input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Charlie');input.dispatchEvent(new Event('input',{bubbles:true}));})()`); await wait(`document.querySelector('.music-grid-row')?.dataset.musicId==='3'`); await ev('window.__quickEntryTest.poll()'); await pending('saves');
      assert.equal(await ev(`document.querySelector('.music-filters>input')?.value`), 'Charlie'); assert.equal(await ev(`!!document.querySelector('.loading-skeleton')`), false); await complete('saves', 'success', true); await wait(`document.querySelector('.music-filters>input')?.value==='Charlie'`); checks.push('a failed initial score read and its next poll preserve music search and selection'); win.destroy();
      await open('save-failure'); await pending('configuration'); await mouseClick('.boot-quick-entry button'); await complete('configuration'); await pending('cache'); await complete('cache'); await nav('player-saves'); await pending('section'); await complete('section'); await skeleton('player'); await pending('saves');
      await complete('saves', 'error', true); await wait(`document.querySelector('.workspace [role="alert"]')?.textContent.includes('存档读取失败')`); await button('重新读取'); await skeleton('player'); await complete('saves', 'success', true); await wait(`document.querySelector('.player-saves-page')`);
      checks.push('initial save read failure leaves the skeleton and retry restores play data'); win.destroy();
      await open('index-failure'); await pending('configuration'); await mouseClick('.boot-quick-entry button'); await nav('sega'); await complete('configuration', 'error'); await wait(`document.querySelector('.workspace [role="alert"]')?.textContent.includes('Anonymous configuration failure')`); await pending('cache');
      await button('重新读取'); await pending('configuration'); await complete('configuration'); await wait(`document.querySelector('.sega-page [role="switch"]')`); await nav('music'); await complete('cache', 'empty'); await pending('scan'); await complete('scan', 'error'); await wait(`document.querySelector('.workspace [role="alert"]')?.textContent.includes('资源加载失败')`);
      await nav('mods'); await wait(`document.querySelector('.workspace [role="switch"]:not(:disabled)')`); await nav('music'); await button('重试加载'); await pending('scan'); await complete('scan'); await pending('section'); await complete('section', 'empty'); await pending('saves'); await complete('saves', 'success', true); await wait(`document.querySelector('.page-title .count')?.textContent.includes('0')`); assert.equal(await ev(`!!document.querySelector('.workspace .loading-skeleton')`), false);
      checks.push('configuration failure does not block index reads; index rebuild failure stays retryable while Mods remain usable; empty music is not stuck loading'); win.destroy();
      await open('normal'); await pending('configuration'); await complete('configuration'); await pending('cache'); await complete('cache'); await wait(`document.querySelector('.app.boot-ready')`); checks.push('normal startup still automatically enters'); win.destroy();
      await open('no-root'); await mouseClick('.boot-quick-entry button'); await wait(`document.querySelector('.app.boot-ready')`); await nav('sega'); assert.ok(await ev(`document.querySelector('.workspace').textContent.includes('请先选择游戏目录')`)); checks.push('quick entry without a saved game directory retains a truthful select-directory state'); win.destroy();
      await open('startup-settings'); await pending('configuration'); await mouseClick('.boot-quick-entry button'); await wait(`document.querySelector('.app.boot-ready')`); await nav('settings'); await button('启动与加载');
      assert.equal(await ev(`document.querySelector('[aria-label="默认快速进入"]').getAttribute('aria-checked')`), 'false'); await mouseClick('[aria-label="默认快速进入"]'); await wait(`localStorage.getItem('ogk-toolbox.quick-entry.v1')==='true'`);
      await reload(); await wait(`document.querySelector('.app.boot-ready')`); await pending('configuration'); assert.equal(await ev(`!!document.querySelector('.boot-quick-entry')`), false); await navBusy('music', true);
      await nav('settings'); await button('启动与加载'); assert.equal(await ev(`document.querySelector('[aria-label="默认快速进入"]').getAttribute('aria-checked')`), 'true'); await mouseClick('[aria-label="默认快速进入"]'); await wait(`localStorage.getItem('ogk-toolbox.quick-entry.v1')==='false'`);
      await reload(); await wait(`document.querySelector('.app.boot-active .boot-quick-entry button')`); await pending('configuration'); checks.push('settings persist default quick entry across reloads, enable automatic early entry, and restore manual startup when disabled'); win.destroy();
      assert.deepEqual(errors, []); const report = { status: 'passed', checks, rendererErrors: errors, limits: 'Production renderer, anonymous memory bridge; no real game or backend writes; screenshots are not user acceptance.' };
      fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ output, ...report }, null, 2)); app.exit(0);
    } catch (error) { console.error(error); console.error(errors); if (win && !win.isDestroyed()) { fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG()); win.destroy(); } app.exit(1); }
  }).catch(error => { console.error(error); app.exit(1); });
}
