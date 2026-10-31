const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
if (!process.versions.electron) {
  const base = process.env.PI_SCRATCH_DIR || require('node:os').tmpdir();
  const profile = fs.mkdtempSync(path.join(base, 'ogk-config-ui-'));
  const env = { ...process.env, OGK_CONFIG_TEST_PROFILE: profile, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), [__filename], { env, stdio: 'inherit', windowsHide: true });
  child.on('exit', code => {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
  child.on('error', error => { console.error(error); process.exitCode = 1; });
} else {
  const { app, BrowserWindow } = require('electron');
  if (!process.env.OGK_CONFIG_TEST_PROFILE) throw new Error('Run via Node');
  app.setPath('userData', process.env.OGK_CONFIG_TEST_PROFILE);
  app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu');
  const timeout = setTimeout(() => { console.error('Configuration UI test timed out'); app.exit(1); }, 45000);
  (async () => {
    await app.whenReady();
    const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: {
      preload: path.join(__dirname, 'configuration-read-ui.preload.cjs'), contextIsolation: false,
      sandbox: false, offscreen: true, backgroundThrottling: false
    } });
    const errors = [];
    win.webContents.on('console-message', detail => {
      if (detail.level === 'error' && !detail.message.includes('frame-ancestors')) errors.push(detail.message);
    });
    win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true }));
    const ev = text => win.webContents.executeJavaScript(text, true);
    const pause = () => new Promise(resolve => setTimeout(resolve, 100));
    async function wait(text) {
      for (let i = 0; i < 180; i++) { if (await ev(text)) return; await new Promise(resolve => setTimeout(resolve, 25)); }
      throw new Error(`UI failed: ${text}; ${await ev('document.body.textContent')}`);
    }
    const click = (selector, text) => ev(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b||b.disabled)throw new Error('Unavailable '+${JSON.stringify(text)});b.click()})()`);
    const nav = async page => { await ev(`document.querySelector('[data-nav-page="${page}"]').click()`); await wait(`!!document.querySelector('.${page === 'sega' ? 'sega' : 'home'}-page')`); };
    const refresh = async mode => { await ev(`window.__configurationTest.mode(${JSON.stringify(mode)});window.dispatchEvent(new Event('ogk:configuration-changed'))`); await pause(); };
    const noEditor = async () => assert.equal(await ev("document.querySelectorAll('.sega-page input,.sega-page [role=switch],.sega-page .machine-section').length"), 0);
    const failedWizard = async () => {
      await wait("document.querySelector('.hdd-step-content')?.textContent.includes('初始检查失败')");
      assert.doesNotMatch(await ev("document.querySelector('.hdd-step-content').textContent"), /缺少 0|安装 Segatools|下一步/);
      assert.match(await ev("document.querySelector('.hdd-step-content').textContent"), /暂不执行安装/);
      assert.deepEqual(await ev("[...document.querySelectorAll('.hdd-step-content button')].map(b=>b.textContent)"), ['取消', '重试检查']);
    };
    await win.loadFile(path.resolve(__dirname, '../dist/index.html'));
    await wait("!!document.querySelector('.app.boot-ready')");
    await wait("document.querySelector('.status-grid')?.textContent.includes('读取失败')");
    assert.match(await ev("document.querySelector('.status-grid').textContent"), /配置检查服务不可用/);
    await pause(); assert.equal((await ev('window.__configurationTest.counts()')).configuration, 1, 'no automatic retry loop');
    await nav('sega'); await noEditor();
    assert.match(await ev("document.querySelector('.sega-page').textContent"), /配置检查服务不可用/);
    assert.doesNotMatch(await ev("document.querySelector('.sega-page').textContent"), /未找到 segatools.ini/);
    await ev("window.__configurationTest.mode('readError')");
    await ev("document.querySelector('.sega-page .empty button').focus()");
    assert.equal(await ev('document.activeElement.textContent'), '重新读取');
    await ev('document.activeElement.click()');
    await wait("document.querySelector('.sega-page [role=alert]')?.textContent.includes('访问被拒绝')");
    assert.equal((await ev('window.__configurationTest.counts()')).configuration, 2, 'one request per retry');
    await noEditor(); await nav('home');
    assert.match(await ev("document.querySelector('.status-grid').textContent"), /读取失败.*segatools.ini/);
    await click('.hdd-setup-launch', '一键配置 HDD安装工具并完成基础运行配置');
    await failedWizard(); await click('.hdd-step-content button', '取消');
    await wait("!document.querySelector('.hdd-wizard')");
    // Rejected configuration and rejected HDD inspection each stay in the initial gate.
    await ev("window.__configurationTest.mode('reject')");
    await ev("document.querySelector('.hdd-setup-launch').click()"); await failedWizard();
    const beforeRetry = await ev('window.__configurationTest.counts()');
    await ev("window.__configurationTest.mode('ready');window.__configurationTest.hddFailure(true)");
    await click('.hdd-step-content button', '重试检查'); await failedWizard();
    const afterRetry = await ev('window.__configurationTest.counts()');
    assert.equal(afterRetry.configuration, beforeRetry.configuration + 1);
    assert.equal(afterRetry.hdd, beforeRetry.hdd + 1);
    await ev('window.__configurationTest.hddFailure(false)');
    await click('.hdd-step-content button', '重试检查');
    await wait("document.querySelector('.hdd-step-content')?.textContent.includes('Segatools 已安装')");
    await click('.hdd-step-content button', '下一步');
    await wait("document.querySelector('.hdd-step-content')?.textContent.includes('ICF1 和 ICF2 已安装')");
    await ev("document.querySelector('.hdd-wizard header button').click()");
    // Genuine absence is not a read error, and retry has a distinct pending state.
    await nav('sega'); await refresh('missing');
    await wait("document.querySelector('.sega-page')?.textContent.includes('未找到 segatools.ini')"); await noEditor();
    await ev("window.__configurationTest.mode('defer')"); await click('.sega-page button', '重新读取');
    await wait("!!document.querySelector('.loading-skeleton-configuration[aria-busy=true]')"); await noEditor();
    assert.equal(await ev("document.querySelectorAll('.loading-skeleton button,.loading-skeleton input').length"), 0);
    // A successful response from the obsolete root cannot replace the new directory's result.
    await ev("window.__configurationTest.mode('ready');window.__configurationTest.chooseRoot('C:\\\\config-fixture-b');window.dispatchEvent(new Event('ogk:choose-game-directory'))");
    await wait("localStorage.getItem('ogk-toolbox.game-root.v1')==='C:\\\\config-fixture-b'");
    await wait("document.querySelector('.status-grid')?.textContent.includes('通过')");
    await ev('window.__configurationTest.settleOld(false)'); await pause();
    assert.doesNotMatch(await ev("document.querySelector('.status-grid').textContent"), /读取失败/);
    // An obsolete rejection is ignored too.
    await refresh('defer'); await wait('window.__configurationTest.pending().length>0');
    await ev("window.__configurationTest.mode('ready');window.__configurationTest.chooseRoot('C:\\\\config-fixture-c');window.dispatchEvent(new Event('ogk:choose-game-directory'))");
    await wait("localStorage.getItem('ogk-toolbox.game-root.v1')==='C:\\\\config-fixture-c'");
    await wait("document.querySelector('.status-grid')?.textContent.includes('通过')");
    await ev('window.__configurationTest.settleOld(true)'); await pause();
    assert.doesNotMatch(await ev("document.querySelector('.home-page').textContent"), /过期目录读取失败|读取失败/);
    await nav('sega'); await wait("!!document.querySelector('.sega-page input[aria-label=\"AMFS 数据目录\"]')");
    // A failure clears on a subsequent directory change, without affecting general library messages.
    await refresh('reject'); await noEditor();
    await ev("window.__configurationTest.mode('ready');window.__configurationTest.chooseRoot('C:\\\\config-fixture-d');window.dispatchEvent(new Event('ogk:choose-game-directory'))");
    await wait("localStorage.getItem('ogk-toolbox.game-root.v1')==='C:\\\\config-fixture-d'");
    await wait("document.querySelector('.status-grid')?.textContent.includes('通过')");
    const counts = await ev('window.__configurationTest.counts()');
    assert.equal(counts.writes, 0); assert.equal(counts.installs, 0); assert.deepEqual(errors, []);
    console.log('PASS: production Home/Sega request/read/missing/loading states, retry/focus, wizard failure gates/recovery, stale cross-root success/rejection and failure reset; zero writes/installs/network.');
    clearTimeout(timeout); win.destroy(); app.exit(0);
  })().catch(error => { console.error(error); clearTimeout(timeout); app.exit(1); });
}
