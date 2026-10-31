const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const read = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
function load(name, globals = {}) {
  const exports = {};
  const source = read(name).replaceAll('import.meta.url', '"file:///chart-effect-textures.ts"');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
    { exports, require: () => pixels, Uint8ClampedArray, Float32Array, Map, URL, DOMException, setTimeout, ...globals });
  return exports;
}
const pixels = load('chart-effect-texture-pixels.ts');
// Frozen reference from chart-player.tsx effectTexture (before integration).
function original(input, name, color) {
  const data = new Uint8ClampedArray(input), values = new Float32Array(data.length / 4);
  let min = 1, max = 0;
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    const value = Math.max(data[i], data[i+1], data[i+2]) / 255 * (data[i+3] / 255);
    values[j] = value; min = Math.min(min, value); max = Math.max(max, value);
  }
  const hex = color.startsWith('#') ? color.slice(1) : 'ffffff';
  const red = parseInt(hex.slice(0,2),16)||255, green = parseInt(hex.slice(2,4),16)||255, blue = parseInt(hex.slice(4,6),16)||255;
  const floor = name === 'FX_hy_01_190' ? .32 : min, range = Math.max(.001,max-floor);
  for (let i = 0,j = 0; i < data.length; i += 4,j++) {
    const alpha = Math.pow(Math.max(0,(values[j]-floor)/range),1.18);
    data[i]=red; data[i+1]=green; data[i+2]=blue; data[i+3]=Math.round(alpha*255);
  }
  return data;
}

test('pixel output is byte-exact against the frozen old effectTexture, including zero and invalid channels', () => {
  let state = 42;
  const random = new Uint8ClampedArray(40004);
  for (let i = 0; i < random.length; i++) random[i] = (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 24;
  const inputs = [random, new Uint8ClampedArray(32), new Uint8ClampedArray(32).fill(255), new Uint8ClampedArray([128,128,128,255,128,128,128,255]), new Uint8ClampedArray([0,255,0,0,255,0,0,255,1,2,3,1])];
  for (const input of inputs) for (const name of ['FX_hy_00_119','FX_hy_01_190']) for (const color of ['#ffffff','#000000','#00ff00','#9a82ff','#ffd94f','#zz0034','red','#1']) {
    const actual = new Uint8ClampedArray(input);
    for (const _ of pixels.tintChartEffectPixels(actual, name, color, 127)) {}
    assert.deepEqual(actual, original(input, name, color), `${name} ${color}`);
  }
});

test('fixed variant set matches every reachable stamp color without shader variants or asset cross-products', () => {
  const expected = {
    FX_hy_00_119: ['#ffffff','#9a82ff','#ff83da','#9ff4ff'], FX_hy_00_202: ['#ffffff','#d8fbff','#eaffff'],
    FX_hy_01_101: ['#ffffff','#79efff','#d8fbff'], FX_hy_00_246: ['#ffffff','#79efff'], FX_hy_00_243: ['#ffffff','#79efff'],
    FX_hy_00_144: ['#ffffff','#79efff'], FX_hy_00_102: ['#ffffff','#b9f8ff'], FX_hy_00_114: ['#ffd94f'],
    FX_hy_00_917: ['#fff4a6'], FX_hy_01_103: ['#fff4a6'], FX_hy_13_401: ['#ffd94f'],
  };
  assert.equal(JSON.stringify(Object.fromEntries(pixels.chartEffectTextureVariants)), JSON.stringify(expected));
  assert.equal(pixels.chartEffectTextureVariants.flatMap(([name, colors]) => colors.map(color => name+color)).length, 22);
});

function bitmap() { return { closed: false, close() { this.closed = true; } }; }
function mockWorker(outputs) {
  return class {
    static instances = [];
    constructor() { this.constructor.instances.push(this); queueMicrotask(() => this.onmessage?.({ data: { ready: true } })); }
    postMessage({ name, colors, image }, transfer) {
      assert.equal(transfer[0], image);
      image.close();
      queueMicrotask(() => {
        for (const color of colors) { const image = bitmap(); outputs.push(image); this.onmessage({ data: { key: name+color, image } }); }
        this.onmessage({ data: { done: true } });
      });
    }
    terminate() { this.terminated = true; }
  };
}

test('worker preparation transfers once per used image, caches exact keys, terminates, and caller disposes', async () => {
  const outputs = [], Worker = mockWorker(outputs); let creates = 0;
  const api = load('chart-effect-textures.ts', { Worker, createImageBitmap: async () => { creates++; return bitmap(); } });
  const controller = new AbortController();
  const cache = await api.prepareChartEffectTextures({ FX_hy_00_119: {}, FX_hy_00_103: {}, irrelevant: {} }, controller.signal);
  assert.equal(creates, 1); assert.equal(cache.size, 4); assert.ok(cache.has('FX_hy_00_119#9a82ff'));
  assert.ok(Worker.instances[0].terminated); controller.abort(); assert.ok(outputs.every(image => !image.closed));
  api.disposeChartEffectTextures(cache); assert.equal(cache.size, 0); assert.ok(outputs.every(image => image.closed));
});

test('abort rejects immediately during createImageBitmap, then closes its late result', async () => {
  const Worker = mockWorker([]); let complete;
  const api = load('chart-effect-textures.ts', { Worker, createImageBitmap: () => new Promise(resolve => complete = resolve) });
  const controller = new AbortController(), pending = api.prepareChartEffectTextures({ FX_hy_00_119: {} }, controller.signal);
  await new Promise(resolve => setImmediate(resolve)); controller.abort();
  await assert.rejects(pending, { name: 'AbortError' }); assert.ok(Worker.instances[0].terminated);
  const image = bitmap(); complete(image); await new Promise(resolve => setImmediate(resolve)); assert.ok(image.closed);
});

test('pre-aborted preparation does not create workers', async () => {
  const api = load('chart-effect-textures.ts', { Worker: class { constructor() { assert.fail('worker created'); } } });
  const controller = new AbortController(); controller.abort(); await assert.rejects(api.prepareChartEffectTextures({}, controller.signal), { name: 'AbortError' });
});

test('worker-unavailable fallback yields during both pixel passes and responds to abort', async () => {
  let yields = 0, reads = 0;
  const controller = new AbortController();
  const api = load('chart-effect-textures.ts', {
    Worker: class { constructor() { throw new Error('unavailable'); } },
    document: { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData() { reads++; return { data: new Uint8ClampedArray(200000) }; }, putImageData() { assert.fail('aborted before output'); } }) }) },
    setTimeout(callback) { yields++; if (yields === 4) controller.abort(); return setTimeout(callback, 0); },
  });
  await assert.rejects(api.prepareChartEffectTextures({ FX_hy_00_119: { naturalWidth: 50000, naturalHeight: 1 } }, controller.signal), { name: 'AbortError' });
  assert.equal(reads, 1); assert.equal(yields, 4);
});

test('abort closes cached and late worker results while waiting for completion', async () => {
  const controller = new AbortController(), first = bitmap(), late = bitmap();
  class Worker {
    constructor() { queueMicrotask(() => this.onmessage({ data: { ready: true } })); }
    postMessage() {
      queueMicrotask(() => {
        this.onmessage({ data: { key: 'first', image: first } });
        controller.abort();
        this.onmessage({ data: { key: 'late', image: late } });
      });
    }
    terminate() {}
  }
  const api = load('chart-effect-textures.ts', { Worker, createImageBitmap: async () => bitmap() });
  await assert.rejects(api.prepareChartEffectTextures({ FX_hy_00_119: {} }, controller.signal), { name: 'AbortError' });
  assert.ok(first.closed); assert.ok(late.closed);
});

test('fallback completes all colors before resolving and yields across both passes', async () => {
  const input = new Uint8ClampedArray([0,0,0,0,130,200,255,255]);
  const outputs = []; let yields = 0;
  const api = load('chart-effect-textures.ts', {
    Worker: class { constructor() { throw new Error('unavailable'); } },
    document: { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(input) }), putImageData(pixels) { outputs.push(pixels.data); } }) }) },
    setTimeout(callback) { yields++; return setTimeout(callback, 0); },
  });
  const cache = await api.prepareChartEffectTextures({ FX_hy_00_119: { naturalWidth: 2, naturalHeight: 1 } }, new AbortController().signal);
  assert.equal(cache.size, 4); assert.equal(yields, 12);
  pixels.chartEffectTextureVariants[0][1].forEach((color, i) => assert.deepEqual(outputs[i], original(input, 'FX_hy_00_119', color)));
  api.disposeChartEffectTextures(cache); assert.equal(cache.size, 0);
});
