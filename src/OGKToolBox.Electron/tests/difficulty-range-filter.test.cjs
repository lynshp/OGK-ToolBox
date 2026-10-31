const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/difficulty-range-filter.tsx'), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function load() {
  const exports = {}, listeners = new Map(), cleanups = [], host = { current: null };
  vm.runInNewContext(code, { exports, document: { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) }, require(name) {
    if (name === 'react') return { useRef: () => host, useEffect: effect => cleanups.push(effect()) };
    if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
    throw new Error(name);
  } });
  return { ...exports, listeners, host, unmount: () => cleanups.forEach(fn => fn?.()) };
}
function all(node, predicate, result = []) { if (!node || typeof node !== 'object') return result; if (Array.isArray(node)) { node.forEach(child => all(child, predicate, result)); return result; } if (predicate(node)) result.push(node); all(node.props?.children, predicate, result); return result; }
const text = node => node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(text).join('') : text(node.props?.children);
function component(overrides = {}) {
  const h = load(), changes = [], opened = []; let cleared = 0;
  const props = { open: true, bounds: { min: 1, max: 15.4 }, minValue: null, maxValue: null, onChange: (a, b) => changes.push([a, b]), onOpenChange: id => opened.push(id), onClear: () => cleared++, ...overrides };
  const tree = h.DifficultyRangeFilter(props);
  return { ...h, tree, changes, opened, get cleared() { return cleared; } };
}
const music = (...levels) => ({ charts: levels.map(levelConstant => ({ levelConstant })) });

test('range bounds span all finite chart constants on tenth increments', () => {
  assert.deepEqual({ ...load().difficultyBounds([music('4.25', 13.71), music(15.42, 'invalid', Infinity)]) }, { min: 4.2, max: 15.5 });
});
test('empty or invalid charts use the original default bounds and single levels remain movable', () => {
  const h = load(); assert.deepEqual({ ...h.difficultyBounds([{}, music('invalid', undefined)]) }, { min: 0, max: 20 });
  assert.deepEqual({ ...h.difficultyBounds([music(13.7)]) }, { min: 13.7, max: 13.8 });
});
test('inactive filter retains all music including missing chart metadata', () => {
  const h = load(); assert.equal(h.matchesDifficultyRange({}, null, null), true); assert.equal(h.matchesDifficultyRange(music('invalid'), null, 15), true);
});
test('any difficulty can match and both range boundaries are inclusive', () => {
  const h = load(); assert.equal(h.matchesDifficultyRange(music(13, 15.4), 13, 14), true);
  assert.equal(h.matchesDifficultyRange(music(14), 13, 14), true); assert.equal(h.matchesDifficultyRange(music(12.9, 14.1), 13, 14), false);
  assert.equal(h.matchesDifficultyRange({}, 13, 14), false); assert.equal(h.matchesDifficultyRange(music('invalid'), 13, 14), false);
});
test('range popup uses both original native sliders, current bounds and clear state', () => {
  const h = component(), inputs = all(h.tree, node => node.type === 'input'); assert.equal(inputs.length, 2);
  assert.deepEqual(inputs.map(node => node.props['aria-label']), ['最低定数', '最高定数']); assert.equal(inputs[0].props.step, '0.1');
  assert.equal(inputs[0].props.value, 1); assert.equal(inputs[1].props.value, 15.4);
  assert.equal(all(h.tree, node => node.type === 'button' && text(node) === '清除')[0].props.disabled, true); h.unmount();
});
test('slider endpoints cannot cross, and clear delegates back to the music filter state', () => {
  const h = component({ minValue: 13, maxValue: 14 }), inputs = all(h.tree, node => node.type === 'input');
  inputs[0].props.onChange({ target: { value: '15' } }); inputs[1].props.onChange({ target: { value: '12' } });
  assert.deepEqual(h.changes, [[14, 14], [13, 13]]);
  const clear = all(h.tree, node => node.type === 'button' && text(node) === '清除')[0]; assert.equal(clear.props.disabled, false); clear.props.onClick(); assert.equal(h.cleared, 1); h.unmount();
});
test('trigger responds on mouse-down without double toggle and supports keyboard activation', () => {
  const h = component({ open: false }), trigger = all(h.tree, node => node.type === 'button')[0];
  trigger.props.onMouseDown({ preventDefault() {}, stopPropagation() {} }); trigger.props.onClick({ detail: 1 }); assert.deepEqual(h.opened, ['difficulty']);
  trigger.props.onClick({ detail: 0 }); assert.deepEqual(h.opened, ['difficulty', 'difficulty']);
  assert.equal(all(h.tree, node => node.type === 'input').length, 0); h.unmount();
});
test('outside click and Escape close the popup and cleanup removes document handlers', () => {
  const h = component(), inside = {}; h.host.current = { contains: node => node === inside };
  h.listeners.get('mousedown')({ target: inside }); assert.deepEqual(h.opened, []);
  h.listeners.get('mousedown')({ target: {} }); h.listeners.get('keydown')({ key: 'Escape' }); assert.deepEqual(h.opened, [null, null]);
  h.unmount(); assert.equal(h.listeners.size, 0);
});

test('float32 catalog tails match the two-decimal constant shown by the music inspector', () => {
  const h = load(), value = Math.fround(13.7);
  assert.equal(h.matchesDifficultyRange(music(value), 13.7, 13.7), true);
  assert.deepEqual({ ...h.difficultyBounds([music(value)]) }, { min: 13.7, max: 13.8 });
});
