const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), [__filename, ...process.argv.slice(2)], { env, stdio: 'inherit', windowsHide: true });
  child.on('error', error => { console.error(error); process.exitCode = 1; }); child.on('exit', code => { process.exitCode = code ?? 1; });
} else {
  const { app, BrowserWindow } = require('electron');
  const label = process.argv.find(value => value.startsWith('--label='))?.slice(8) || 'current';
  const output = path.join(process.env.PI_SCRATCH_DIR || require('node:os').tmpdir(), `ogk-interaction-${label}-${Date.now()}`);
  fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile'));
  app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu');
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { preload: path.join(__dirname, 'interaction-performance.preload.cjs'), contextIsolation: false, sandbox: false, offscreen: true, backgroundThrottling: false } });
    const errors = [];
    win.webContents.on('console-message', detail => { if (detail.level === 'error' && !detail.message.includes('frame-ancestors')) errors.push(detail.message); });
    win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true }));
    const ev = code => win.webContents.executeJavaScript(code, true);
    const wait = async condition => { const until = Date.now() + 12000; while (Date.now() < until) { if (await ev(`Boolean(${condition})`)) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw new Error(`Timeout: ${condition}`); };
    const summarize = data => { const sorted = [...data.frames].sort((a, b) => a - b); return { styleReads: data.styleReads, longTasks: data.longTasks, maxFrameMs: Math.max(0, ...sorted), p95FrameMs: sorted[Math.floor(sorted.length * .95)] || 0, frames: sorted.length }; };
    try {
      await win.loadFile(path.resolve(__dirname, '../dist/index.html')); await wait('document.querySelector(".app.boot-ready")');
      if (process.argv.includes('--no-snapshots')) await ev('document.startViewTransition=undefined');
      await ev('window.__interactionProbe.start();document.querySelector(\'[data-nav-page="mods"]\').click()');
      await wait('document.querySelectorAll(".mods .row").length===64'); await ev('window.__modTransitionFinished');
      await new Promise(resolve => setTimeout(resolve, 200));
      const navigation = summarize(await ev('window.__interactionProbe.stop()'));
      await ev(`window.__interactionProbe.start();for(const id of ['FrameRate','ManualGC','SelectBGM','Pause',...Array.from({length:6},(_,i)=>'Fixture'+i)])document.querySelector('[aria-label="下载 '+id+'"]').click()`);
      await wait('window.__modStateTest.state().jobs.length===10');
      await ev('window.__stressTimer=setInterval(()=>{for(let i=0;i<10;i++)window.__modStateTest.late(i)},200)');
      await new Promise(resolve => setTimeout(resolve, 600));
      const cancel = await ev(`new Promise(resolve=>{const start=performance.now();document.querySelector('[aria-label="取消下载 Pause"]').click();requestAnimationFrame(()=>requestAnimationFrame(()=>resolve({feedbackMs:performance.now()-start,disabled:document.querySelector('[aria-label="取消下载 Pause"]')?.disabled,requests:window.__modStateTest.state().cancellations.length})))})`);
      assert.equal(cancel.disabled, true); assert.equal(cancel.requests, 1);
      await ev('window.__modStateTest.cancel(3)'); await new Promise(resolve => setTimeout(resolve, 1200));
      const progress = summarize(await ev('clearInterval(window.__stressTimer);window.__interactionProbe.stop()'));
      assert.equal(await ev('document.querySelector(\'[aria-label="下载 Pause"]\')?.disabled===false'), true);
      const baseFont = await ev('parseFloat(getComputedStyle(document.querySelector(".mods .mod-row-copy>b")).fontSize)');
      await ev('document.querySelector(\'[data-nav-page="settings"]\').click()'); await wait('document.querySelector(\'[aria-label="文字大小"]\')');
      await ev('[...document.querySelectorAll(\'[aria-label="文字大小"] button\')].find(button=>button.textContent==="125%").click()');
      await ev('document.querySelector(\'[data-nav-page="mods"]\').click()'); await wait('document.querySelectorAll(".mods .row").length===64');
      await wait('document.querySelector(".mods .mod-row-copy>b")?.dataset.ogkTextFactor==="1.25"');
      const enlargedFont = await ev('parseFloat(getComputedStyle(document.querySelector(".mods .mod-row-copy>b")).fontSize)');
      assert.ok(Math.abs(enlargedFont-baseFont*1.25)<.1);
      await ev('document.querySelector(\'[aria-label="下载 Pause"]\').click()');
      await wait('document.querySelector(\'[aria-label="取消下载 Pause"]\')?.dataset.ogkTextFactor==="1.25"');
      await ev('window.__modStateTest.cancel(10)');
      await ev('document.querySelector(\'[data-nav-page="settings"]\').click()'); await wait('document.querySelector(\'[aria-label="文字大小"]\')');
      await ev('[...document.querySelectorAll(\'[aria-label="文字大小"] button\')].find(button=>button.textContent==="默认").click()');
      await ev('document.querySelector(\'[data-nav-page="mods"]\').click()'); await wait('document.querySelectorAll(".mods .row").length===64');
      const restoredFont = await ev('parseFloat(getComputedStyle(document.querySelector(".mods .mod-row-copy>b")).fontSize)');
      assert.ok(Math.abs(restoredFont-baseFont)<.1);
      assert.deepEqual(errors, []);
      const report = { label, status: 'passed', navigation, progress, cancel, typography: { baseFont, enlargedFont, restoredFont }, rendererErrors: errors, environment: 'production bundle; 64 anonymous mods; 10 progress jobs; offscreen software renderer; no network or game writes' };
      fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ output, ...report }, null, 2));
      win.destroy(); app.exit(0);
    } catch (error) { console.error(error); console.error(errors); win.destroy(); app.exit(1); }
  }).catch(error => { console.error(error); app.exit(1); });
}
