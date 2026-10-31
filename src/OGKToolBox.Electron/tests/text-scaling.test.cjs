const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/text-scaling.ts'), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
function fixture() {
  const events = [], frames = new Map(), observers = [];
  let id = 0;
  class Element {
    constructor(size = 10, line = '15px') { this.dataset = {}; this.children = []; this.parentElement = null; this.size = size; this.line = line; this.style = new Proxy({ fontSize: '', lineHeight: '' }, { set(target, key, value) { events.push('write'); target[key] = value; return true; } }); }
    append(element) { element.parentElement = this; this.children.push(element); return element; }
    contains(element) { return element === this || this.children.some(child => child.contains(element)); }
    matches() { return true; }
    closest() { return this.dataset.ogkTextFactor ? this : this.parentElement?.closest(); }
    querySelectorAll(selector) { return this.children.flatMap(child => [...(selector === '[data-ogk-text-base]' && child.dataset.ogkTextBase === undefined ? [] : [child]), ...child.querySelectorAll(selector)]); }
  }
  const exports = {};
  vm.runInNewContext(code, { exports, HTMLElement: Element,
    getComputedStyle(element) { events.push('read'); return { fontSize: `${element.size}px`, lineHeight: element.line }; },
    requestAnimationFrame(fn) { const key = ++id; frames.set(key, fn); return key; }, cancelAnimationFrame(key) { frames.delete(key); },
    MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} disconnect() { this.disconnected = true; } }
  });
  return { root: new Element(), Element, events, frames, observers, run: exports.observeTextScaling,
    add(element) { observers.at(-1).fn([{ addedNodes: [element] }]); },
    flush() { for (const [key, fn] of [...frames]) { frames.delete(key); fn(); } } };
}

test('default text scale does no layout reads, inline style writes or mutation watching', () => {
  const h = fixture(); for (let i = 0; i < 500; i++) h.root.append(new h.Element());
  h.run(h.root, 1); assert.deepEqual(h.events, []); assert.equal(h.observers.length, 0);
});

test('initial text scaling batches all layout reads before style writes and reads each element once', () => {
  const h = fixture(), a = h.root.append(new h.Element()), b = a.append(new h.Element(12, '18px'));
  h.run(h.root, 1.5);
  assert.deepEqual(h.events, ['read', 'read', 'write', 'write', 'write', 'write']);
  assert.equal(a.style.fontSize, '15px'); assert.equal(b.style.fontSize, '18px'); assert.equal(b.style.lineHeight, '27px');
});

test('mutations scale only newly added nodes, deduplicate them and ignore detached nodes', () => {
  const h = fixture(), old = h.root.append(new h.Element()); h.run(h.root, 1.5); h.events.length = 0;
  const added = h.root.append(new h.Element(12)); h.add(added); h.add(added); h.add(old);
  assert.equal(h.frames.size, 1); h.flush();
  assert.deepEqual(h.events, ['read', 'write', 'write']); assert.equal(added.style.fontSize, '18px');
  h.events.length = 0; h.add(new h.Element()); h.flush(); assert.deepEqual(h.events, []);
});

test('scale changes reuse original baselines and restoring default restores original inline styles', () => {
  const h = fixture(), item = h.root.append(new h.Element()); item.style.fontSize = '10px';
  let stop = h.run(h.root, 1.5); stop(); h.events.length = 0;
  stop = h.run(h.root, 2); assert.equal(item.style.fontSize, '20px'); assert.ok(!h.events.includes('read')); stop();
  h.run(h.root, 1); assert.equal(item.style.fontSize, '10px'); assert.equal(item.style.lineHeight, ''); assert.equal(item.dataset.ogkTextBase, undefined);
});

test('cleanup cancels pending mutation work and disconnects the observer', () => {
  const h = fixture(); const stop = h.run(h.root, 1.5); h.add(h.root.append(new h.Element()));
  stop(); assert.equal(h.frames.size, 0); assert.equal(h.observers[0].disconnected, true);
});
