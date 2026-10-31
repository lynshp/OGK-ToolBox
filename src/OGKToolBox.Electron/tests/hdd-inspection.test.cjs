const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const source = fs.readFileSync(path.join(__dirname, '../src/hdd-setup-wizard.tsx'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX
} }).outputText;
function harness() {
  const values = [], exports = {}, requests = [], cleanups = [];
  let cursor = 0, effect, previousDependencies;
  vm.runInNewContext(code, { exports, Error, document: { body: {} }, window: { ogk: {
    inspectHddSetup: root => new Promise((resolve, reject) => requests.push({ kind: 'hdd', root, resolve, reject })),
    inspectConfiguration: root => new Promise((resolve, reject) => requests.push({ kind: 'config', root, resolve, reject }))
  } }, require(name) {
    if (name.endsWith('.css')) return {};
    if (name === 'react-dom') return { createPortal: value => value };
    if (name === 'react') return {
      useMemo: fn => fn(), useState(initial) {
        const index = cursor++;
        if (!(index in values)) values[index] = initial;
        return [values[index], next => { values[index] = typeof next === 'function' ? next(values[index]) : next; }];
      },
      useEffect(fn, dependencies) {
        if (!previousDependencies || dependencies.some((value, index) => value !== previousDependencies[index])) {
          effect = fn; previousDependencies = dependencies;
        }
      }
    };
    return require(name);
  } });
  return { values, requests,
    render(root = 'C:\\fixture') {
      cursor = 0;
      return exports.HddSetupWizard({ root, snapshot: { state: 'Searching', identity: { kind: 'Unknown' } },
        moduleStatus: { state: 'ready' }, onClose() {}, async onChanged() {} });
    },
    flushEffect() {
      if (!effect) return;
      cleanups.pop()?.(); const fn = effect; effect = undefined; cleanups.push(fn());
    }
  };
}
function find(node, text) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.map(child => find(child, text)).find(Boolean);
  if (node.type === 'button' && node.props.children === text) return node;
  return find(node.props?.children, text);
}
const settle = () => new Promise(setImmediate);
const inspection = { segatools: { installed: true, hasIni: true, missing: [] } };
const configuration = { files: [{ kind: 'SegaTools', exists: true, entries: [
  { section: 'dns', key: 'default', value: 'play.mumur.net' }, { section: 'keychip', key: 'id', value: 'SYNTHETIC' }
] }] };
for (const failure of ['hdd', 'config', 'readError']) {
  test(`initial ${failure} failure blocks installation and next; retry inspects both and initializes server/keychip`, async () => {
    const h = harness(); h.render(); h.flushEffect();
    for (const request of h.requests) {
      if (request.kind === failure) request.reject(new Error('检查服务不可用，请重试。'));
      else request.resolve(request.kind === 'hdd' ? inspection : failure === 'readError'
        ? { files: [{ kind: 'SegaTools', exists: true, readError: '无法读取 segatools.ini：访问被拒绝，请检查权限。', entries: [] }] } : configuration);
    }
    await settle();
    const tree = h.render(), html = renderToStaticMarkup(tree);
    assert.match(html, /初始检查失败/);
    assert.doesNotMatch(html, /缺少 0|安装 Segatools|下一步/);
    assert.ok(find(tree, '取消'));
    find(tree, '重试检查').props.onClick(); h.render(); h.flushEffect();
    assert.equal(h.values[3], '');
    assert.equal(h.values[13], '');
    assert.match(renderToStaticMarkup(h.render()), /正在检查游戏目录/);
    assert.equal(h.requests.length, 4);
    h.requests[2].resolve(inspection); h.requests[3].resolve(configuration); await settle();
    assert.match(renderToStaticMarkup(h.render()), /Segatools 已安装/);
    assert.equal(h.values[5], 'play.mumur.net');
    assert.equal(h.values[7], 'SYNTHETIC');
    assert.equal(h.values[8], 'SYNTHETIC');
    assert.equal(h.values[13], '');
  });
}
test('obsolete initial requests cannot overwrite a different root', async () => {
  const h = harness(); h.render('C:\\old'); h.flushEffect();
  h.render('C:\\new'); h.flushEffect();
  h.requests[2].resolve(inspection); h.requests[3].resolve(configuration); await settle();
  h.requests[0].reject(new Error('stale failure')); h.requests[1].resolve({}); await settle();
  assert.match(renderToStaticMarkup(h.render('C:\\new')), /Segatools 已安装/);
  assert.equal(h.values[13], '');
});
