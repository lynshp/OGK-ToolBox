const assert = require('node:assert/strict'), test = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
function load(file) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, require: name => name.endsWith('.css') ? {} : require(name) });
  return exports;
}
const { LoadingSkeleton } = load('loading-skeleton.tsx'), { BootLoadingScreen } = load('boot-loading-screen.tsx');
for (const kind of ['music', 'packages', 'player', 'configuration']) test(`${kind} loading exposes one status and no fake interactive content`, () => {
  const html = renderToStaticMarkup(LoadingSkeleton({ kind, label: '正在加载…' }));
  assert.match(html, /aria-busy="true"/); assert.match(html, /role="status"/); assert.match(html, /aria-hidden="true"/);
  assert.doesNotMatch(html, /<button|<input|暂无内容|共 0/); assert.equal((html.match(/role="status"/g) || []).length, 1);
});
function find(node, predicate) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean);
  return predicate(node) ? node : find(node.props?.children, predicate);
}
for (const state of [{ needsDirectory: false }, { needsDirectory: true }, { needsDirectory: true, error: 'anonymous failure', label: '索引加载失败' }]) test(`quick entry stays available in ${JSON.stringify(state)}`, () => {
  let entries = 0, retries = 0;
  const tree = BootLoadingScreen({ progress: 10, label: '正在加载', details: null, ...state, onQuickEnter: () => entries++, onRetry: () => retries++ });
  const button = find(tree, node => node.type === 'button' && node.props.children === '快速进入');
  assert.ok(button); assert.notEqual(button.props.disabled, true); button.props.onClick(); assert.equal(entries, 1); assert.equal(retries, 0);
});
