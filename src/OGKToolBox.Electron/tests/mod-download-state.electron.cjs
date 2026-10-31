const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), [__filename], { env, stdio: 'inherit', windowsHide: true });
  child.on('error', error => { console.error(error); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 1; });
} else {
  const { app, BrowserWindow } = require('electron');
  const output = path.join(process.env.PI_SCRATCH_DIR || require('node:os').tmpdir(), `ogk-mod-state-${Date.now()}`);
  fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile'));
  app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu');
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { preload: path.join(__dirname, 'mod-download-state.preload.cjs'), contextIsolation: false, sandbox: false, offscreen: true, backgroundThrottling: false } });
    const errors = [], checks = [];
    win.webContents.on('console-message', detail => { if (detail.level === 'error' && !detail.message.includes('frame-ancestors')) errors.push(detail.message); });
    win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_event, done) => done({ cancel: true }));
    const ev = code => win.webContents.executeJavaScript(code, true);
    const wait = async condition => { const deadline = Date.now() + 12000; while (Date.now() < deadline) { if (await ev(`Boolean(${condition})`)) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw new Error(`Timeout: ${condition}; ${await ev('document.body.textContent')}`); };
    const press = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const mouseClick = async selector => {
      await ev('window.__modTransitionFinished');
      win.webContents.focus();
      await ev(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`);
      await new Promise(resolve => setTimeout(resolve, 120));
      const point = await ev(`(()=>{const element=document.querySelector(${JSON.stringify(selector)});const r=element.getBoundingClientRect();const point={x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};const hit=document.elementFromPoint(point.x,point.y);if(hit?.closest('button')!==element)throw new Error('Button hit blocked: '+JSON.stringify({point,hit:hit?.tagName,hitClass:hit?.className}));return point;})()`);
      win.webContents.sendInputEvent({type:'mouseMove',...point});
      win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});
      win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
    };
    const navigate = async page => { await press(`[data-nav-page="${page}"]`); await wait(page === 'mods' ? `document.querySelector('.mods')` : `!document.querySelector('.mods')`); };
    const row = name => `Array.from(document.querySelectorAll('.mods .row')).find(row=>row.querySelector('.mod-row-copy>b')?.textContent===${JSON.stringify(name)})`;
    const select = name => ev(`${row(name)}.click()`);
    const installed = name => wait(`${row(name)}?.textContent.includes('已启用')&&!${row(name)}?.querySelector('.option-row-download')`);
    try {
      await win.loadFile(path.resolve(__dirname, '../dist/index.html'));
      await wait(`document.querySelector('.app.boot-ready')`); await navigate('mods');
      await wait(`${row('FrameRate')}`); await select('FrameRate'); await press('[aria-label="下载 FrameRate"]');
      await wait(`${row('FrameRate')}?.querySelector('.option-row-download')`);
      await ev('window.__modStateTest.finish(0,true)'); await installed('FrameRate');
      await wait(`document.querySelector('.mod-inspector .mod-config input')?.value==='120'`);
      assert.equal(await ev(`document.querySelector('.mod-inspector h2').textContent`), 'FrameRate');
      const reads = await ev('window.__modStateTest.state().reads');
      await ev('window.__modStateTest.late(0);window.__modStateTest.resolve(0)');
      await new Promise(resolve => setTimeout(resolve, 200));
      assert.equal(await ev('window.__modStateTest.state().reads'), reads);
      assert.equal(await ev('document.querySelectorAll(".option-row-download").length'), 0);
      checks.push('event completion immediately clears progress and loads selected settings; late progress and invoke do not regress or duplicate refresh');

      await press('[aria-label="下载 ManualGC"]'); await navigate('music');
      const awayReads = await ev('window.__modStateTest.state().reads');
      await ev('window.__modStateTest.finish(1)'); await wait(`window.__modStateTest.state().reads>${awayReads}`);
      await navigate('mods'); await installed('ManualGC'); await select('ManualGC');
      await wait(`document.querySelector('.mod-inspector .mod-config input')?.value==='120'`);
      checks.push('completion off-page refreshes global configuration and returning exposes settings without manual refresh');

      await press('[aria-label="下载 SelectBGM"]'); await select('SelectBGM');
      await ev('window.__modStateTest.promiseOnly(2)'); await installed('SelectBGM');
      await wait(`document.querySelector('.mod-inspector .mod-config input')?.value==='120'`);
      checks.push('successful invoke without completion event still refreshes settings');

      await press('[aria-label="下载 Pause"]');
      await wait('window.__modStateTest.state().jobs.length===4');
      await mouseClick('[aria-label="取消下载 Pause"]');
      await wait('document.querySelector(\'[aria-label="取消下载 Pause"]\')?.disabled');
      assert.match(await ev('document.querySelector(\'[aria-label="取消下载 Pause"]\').textContent'), /正在取消/);
      assert.equal(await ev('window.__modStateTest.state().cancellations.length'), 1);
      await ev('window.__modStateTest.late(3)');
      await mouseClick('[aria-label="取消下载 Pause"]');
      assert.equal(await ev('window.__modStateTest.state().cancellations.length'), 1);
      await ev('window.__modStateTest.cancel(3)');
      await wait('document.querySelector(\'[aria-label="下载 Pause"]\')&&!document.querySelector(".option-row-download")');
      checks.push('trusted mouse click requests cancellation once, shows disabled cancelling state, ignores late progress and restores retry after confirmation');
      assert.deepEqual(errors, []);
      const report = { status: 'passed', checks, rendererErrors: errors, fixture: await ev('window.__modStateTest.state()'), limits: 'Anonymous memory bridge; network blocked; no real installation' };
      fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ output, ...report }, null, 2));
      win.destroy(); app.exit(0);
    } catch (error) { console.error(error); console.error(errors); win.destroy(); app.exit(1); }
  }).catch(error => { console.error(error); app.exit(1); });
}
