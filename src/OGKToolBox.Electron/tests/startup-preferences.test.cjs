const assert = require('node:assert/strict'), test = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
function load(file, requireModule = require) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, require: requireModule }); return exports;
}
const { readQuickEntryPreference, quickEntryStorageKey } = load('startup-preferences.ts');
for (const value of [null, undefined, 'false', '1', 'TRUE']) test(`quick entry remains manual for ${String(value)}`, () => {
  assert.equal(readQuickEntryPreference({ getItem: key => { assert.equal(key, quickEntryStorageKey); return value; } }), false);
});
test('only an explicit persisted true enables default quick entry', () => {
  assert.equal(readQuickEntryPreference({ getItem: () => 'true' }), true);
});
test('page activity reports loading and clears its flag on unmount', () => {
  const calls = [], effects = [];
  const page = load('page-loading.tsx', name => name === 'react' ? { createContext: () => ({}), useContext: () => ({ report: (...args) => calls.push(args) }), useEffect: effect => effects.push(effect) } : require(name));
  page.usePageLoading('music', true); const cleanup = effects[0]();
  assert.deepEqual(calls, [['music', true]]); cleanup(); assert.deepEqual(calls, [['music', true], ['music', false]]);
});
test('page activity is optional for isolated page renderers', () => {
  const effects = [];
  const page = load('page-loading.tsx', name => name === 'react' ? { createContext: () => ({}), useContext: () => null, useEffect: effect => effects.push(effect) } : require(name));
  page.usePageLoading('music', true); assert.doesNotThrow(() => effects[0]()());
});
