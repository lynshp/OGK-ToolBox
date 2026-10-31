const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const rootA = 'C:\\anonymous-a', rootB = 'C:\\anonymous-b';
const remote = { id: 'FrameRate', kind: 'BepInEx', version: '2.0', size: 100, asset: 'FrameRate.dll' };
const entry = { section: 'Video', key: 'Framerate', value: '120', valueKind: 'Integer' };
const configuration = (installed = false) => ({ files: [{ kind: 'BepInEx', exists: true }, { kind: 'Mu3', exists: true, entries: [entry] }], mods: installed ? [{ name: 'FrameRate', kind: 'BepInEx', version: '2.0', isEnabled: true, statusText: '已启用', configurationEntries: [entry] }] : [] });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
function harness(overrides = {}) {
  const hooks = [], jobs = [], reads = [], listeners = new Set(), started = [], cancellations = [];
  let cursor = 0, dirty = true, tree, effects = [], mounted = true, lateWrites = 0;
  let props = { portrait: false, config: configuration(), root: rootA, initialManifest: { mods: [remote], optionPackages: [] }, activeDownloads: [], onDownloadStarted: value => started.push(value), onChanged: async () => {
    const root = props.root, call = deferred(); reads.push(call);
    const config = await call.promise;
    if (mounted && props.root === root) { props = { ...props, config }; dirty = true; }
  }, ...overrides };
  const react = {
    useState(initial) { const index = cursor++; if (!hooks[index]) hooks[index] = { value: typeof initial === 'function' ? initial() : initial }; return [hooks[index].value, update => {
      if (!mounted) { lateWrites++; return; }
      const next = typeof update === 'function' ? update(hooks[index].value) : update;
      if (!Object.is(next, hooks[index].value)) { hooks[index].value = next; dirty = true; }
    }]; },
    useRef(initial) { return hooks[cursor++] ??= { current: initial }; },
    useEffect(effect, deps) { const index = cursor++, previous = hooks[index]; if (previous && sameDeps(previous.deps, deps)) return; hooks[index] = { deps, cleanup: previous?.cleanup }; effects.push(() => { hooks[index].cleanup?.(); hooks[index].cleanup = effect(); }); }
  };
  const bridge = {
    inspectHddSetup: async () => ({ bepinex: { directoryExists: true, preloaderExists: true } }),
    onPackageProgress: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    cancelPackage: id => cancellations.push(id),
    downloadPackage: request => { const job = { request, ...deferred() }; jobs.push(job); return job.promise; }
  };
  const modules = new Map();
  function load(name) {
    if (modules.has(name)) return modules.get(name);
    const exports = {};
    const source = fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    vm.runInNewContext(code, { exports, Error, console, window: { ogk: bridge }, require(id) {
      if (id === 'react') return { ...react, default: react };
      if (id === 'react/jsx-runtime') return { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }), Fragment: 'fragment' };
      if (id === './use-mod-downloads') return load('use-mod-downloads.ts');
      if (id === './page-loading') return { usePageLoading() {} };
      if (id.startsWith('./')) return {};
      return require(id);
    } });
    modules.set(name, exports); return exports;
  }
  const page = load('configuration-pages.tsx').Mods;
  function render() { let count = 0; while (dirty && mounted) { assert.ok(count++ < 30); dirty = false; cursor = 0; tree = page(props); const pending = effects; effects = []; pending.forEach(run => run()); } return tree; }
  render();
  return { jobs, reads, started, cancellations, get tree() { return render(); }, get lateWrites() { return lateWrites; },
    emit(progress) { [...listeners].forEach(fn => fn(progress)); render(); },
    setProps(next) { props = { ...props, ...next }; dirty = true; render(); },
    async flush() { await new Promise(setImmediate); render(); await new Promise(setImmediate); render(); },
    unmount() { hooks.forEach(hook => hook.cleanup?.()); mounted = false; }
  };
}
function all(node, predicate, result = []) { if (!node || typeof node !== 'object') return result; if (Array.isArray(node)) { node.forEach(child => all(child, predicate, result)); return result; } if (predicate(node)) result.push(node); all(node.props?.children, predicate, result); return result; }
const find = (h, predicate) => all(h.tree, predicate)[0];
const progressBar = h => find(h, node => node.props?.className?.includes('option-row-download'));
const downloadButton = h => find(h, node => node.type === 'button' && node.props['aria-label']?.startsWith('下载 '));
function click(node) { assert.ok(node); node.props.onClick({ preventDefault() {}, stopPropagation() {} }); }
const progress = (job, phase) => ({ ...job.request, kind: 'mod', phase, received: 100, total: 100, percent: 100, speed: 0 });
async function start(h) { await h.flush(); click(downloadButton(h)); h.tree; return h.jobs.at(-1); }

test('completed event clears progress and refreshes actual Mod settings before invoke resolves', async () => {
  const h = harness(), job = await start(h);
  h.emit(progress(job, 'completed'));
  assert.equal(progressBar(h), undefined);
  assert.equal(h.reads.length, 1);
  h.reads[0].resolve(configuration(true)); await h.flush();
  assert.equal(all(h.tree, node => node.type?.name === 'ConfigEntry').length, 1);
  assert.equal(downloadButton(h), undefined);
  job.resolve({}); await h.flush();
  assert.equal(h.reads.length, 1, 'invoke and event completion are coalesced');
  h.unmount();
});

test('invoke completion refreshes settings even without a terminal progress event', async () => {
  const h = harness(), job = await start(h);
  job.resolve({}); await h.flush();
  assert.equal(h.reads.length, 1);
  h.reads[0].resolve(configuration(true)); await h.flush();
  assert.equal(progressBar(h), undefined);
  assert.equal(all(h.tree, node => node.type?.name === 'ConfigEntry').length, 1);
  h.unmount();
});

test('stale parent snapshots and late progress cannot resurrect a completed progress bar', async () => {
  const h = harness(), job = await start(h), old = progress(job, 'installing');
  h.setProps({ activeDownloads: [old] }); h.emit(progress(job, 'completed'));
  h.setProps({ activeDownloads: [{ ...old }] }); h.emit(old);
  assert.equal(progressBar(h), undefined);
  assert.equal(h.reads.length, 1);
  h.unmount();
});

test('unknown tasks and old-root completion cannot affect the current Mod page', async () => {
  const h = harness(), job = await start(h);
  h.emit({ ...progress(job, 'installing'), downloadId: 'unknown' });
  h.setProps({ root: rootB, config: configuration(), activeDownloads: [] }); await h.flush();
  h.emit(progress(job, 'completed')); job.resolve({}); await h.flush();
  assert.equal(progressBar(h), undefined); assert.equal(h.reads.length, 0);
  h.unmount();
});

test('old attempt cancellation and failure cannot clear a retry; duplicate starts are blocked', async () => {
  const h = harness(), old = await start(h);
  h.emit({ ...progress(old, 'error'), message: 'network failed' });
  const retry = downloadButton(h); click(retry); click(retry); h.tree;
  assert.equal(h.jobs.length, 2);
  h.emit(progress(old, 'cancelled')); old.reject(new Error('old failure')); await h.flush();
  assert.ok(progressBar(h));
  const job = h.jobs[1]; h.emit(progress(job, 'completed'));
  assert.equal(progressBar(h), undefined); assert.equal(h.reads.length, 1);
  h.unmount();
});

test('a mounted page adopts an in-flight task and refreshes it on completion', async () => {
  const job = { request: { id: remote.id, downloadId: 'in-flight', kind: 'mod' } };
  const h = harness({ activeDownloads: [progress(job, 'downloading')] }); await h.flush();
  assert.ok(progressBar(h)); h.emit(progress(job, 'completed'));
  assert.equal(progressBar(h), undefined); assert.equal(h.reads.length, 1);
  h.unmount();
});

test('unmounted download completions do not write state or call stale refresh callbacks', async () => {
  const h = harness(), job = await start(h); h.unmount();
  job.resolve({}); await h.flush();
  assert.equal(h.lateWrites, 0); assert.equal(h.reads.length, 0);
});

for (const phase of ['downloading', 'verifying', 'extracting', 'installing']) {
  test(`Mod cancel responds immediately during ${phase} and waits for the actual terminal result`, async () => {
    const h = harness(), job = await start(h);
    h.emit(progress(job, phase));
    const cancel = find(h, node => node.type === 'button' && node.props['aria-label']?.startsWith('取消下载 '));
    click(cancel); click(cancel);
    const waiting = find(h, node => node.type === 'button' && node.props['aria-label']?.startsWith('取消下载 '));
    assert.equal(waiting.props.disabled, true);
    assert.match(JSON.stringify(progressBar(h).props.children), /正在取消/);
    assert.deepEqual(h.cancellations, [job.request.downloadId]);
    h.emit(progress(job, 'downloading'));
    h.setProps({ activeDownloads: [progress(job, 'installing')] });
    assert.equal(find(h, node => node.type === 'button' && node.props['aria-label']?.startsWith('取消下载 ')).props.disabled, true);
    assert.equal(h.reads.length, 0);
    job.reject(new Error('下载已取消。')); await h.flush();
    assert.equal(progressBar(h), undefined);
    h.setProps({ activeDownloads: [progress(job, 'downloading')] });
    assert.equal(progressBar(h), undefined);
    assert.ok(downloadButton(h)); assert.equal(h.reads.length, 0);
    h.unmount();
  });
}

test('Mod cancellation request does not override an already committed installation', async () => {
  const h = harness(), job = await start(h);
  click(find(h, node => node.type === 'button' && node.props['aria-label']?.startsWith('取消下载 ')));
  h.emit(progress(job, 'completed')); job.resolve({}); await h.flush();
  assert.equal(progressBar(h), undefined); assert.equal(h.reads.length, 1);
  h.reads[0].resolve(configuration(true)); await h.flush();
  assert.equal(all(h.tree, node => node.type?.name === 'ConfigEntry').length, 1);
  h.unmount();
});
