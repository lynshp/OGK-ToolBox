const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const source = fs.readFileSync(path.join(__dirname, '../src/configuration-pages.tsx'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX
} }).outputText;
const config = file => ({ files: [file], diagnostics: [], mods: [] });
const entry = { section: 'vfs', key: 'amfs', value: 'amfs', isKnown: true };
function render(configuration, configurationError = '') {
  const exports = {};
  vm.runInNewContext(code, { exports, window: {}, require(name) {
    if (name === 'react') return { ...require('react'), useEffect() {}, useRef: value => ({ current: value }),
      useState: value => [value, () => {}] };
    if (name === './segatools-machine-panel') return {
      useSegatoolsProfiles: () => ({}), SegatoolsMachinePanel: () => null
    };
    if (name.startsWith('./')) return {};
    return require(name);
  } });
  const tree = exports.Sega({ config: configuration, configurationError, root: 'C:\\fixture', async onChanged() {} });
  return renderToStaticMarkup(tree);
}
for (const [name, value, error, expected, retry] of [
  ['loading', null, '', /正在读取配置/, false],
  ['request failure', null, '配置服务不可用，请重试。', /配置服务不可用/, true],
  ['read failure', config({ kind: 'SegaTools', exists: true, readError: '无法读取 segatools.ini：访问被拒绝，请检查权限。', entries: [entry] }), '', /访问被拒绝/, true],
  ['missing', config({ kind: 'SegaTools', exists: false, entries: [entry] }), '', /未找到 segatools.ini/, true],
  ['absent response file', config({ kind: 'Mu3', exists: true }), '', /未返回 Segatools 配置/, true]
]) {
  test(`Segatools ${name} renders its own state without editable controls`, () => {
    const html = render(value, error);
    assert.match(html, expected);
    assert.doesNotMatch(html, /<input|role="switch"|恢复自动备份/);
    assert.equal(html.includes('重新读取'), retry);
    if (name === 'read failure' || name === 'request failure') assert.doesNotMatch(html, /未找到 segatools.ini/);
  });
}
test('readable Segatools retains the normal editor and backup controls', () => {
  const html = render(config({ kind: 'SegaTools', exists: true, readError: null, entries: [entry] }));
  assert.match(html, /AMFS 数据目录/);
  assert.match(html, /恢复自动备份/);
  assert.match(html, /<input/);
});
