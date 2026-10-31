const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loadRenderer } = require('./fixtures/controller-renderer-loader.cjs');
const { createSnapshot } = require('./fixtures/controller-sync-bridge.cjs');
const mapping = loadRenderer('controller-mapping.ts');
const panelHooks = { ...React, useEffect() {}, useLayoutEffect() {}, useRef: initial => ({ current: initial }), useState: initial => [initial, () => {}] };
function events() {
  const listeners = new Map();
  return { listeners, addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    fire(name, extra = {}) { const event = { isTrusted: true, target: { closest: () => null }, repeat: false, preventDefault() { this.blocked = true; }, stopImmediatePropagation() {}, ...extra }; for (const fn of [...(listeners.get(name) ?? [])]) fn(event); return event; } };
}
function harness(initial = createSnapshot(), bridgeChanges = {}) {
  let snapshot = initial, cursor = 0, connected = true;
  const slots = [], pendingEffects = [], calls = [], timers = new Map();
  const target = events(), doc = { ...events(), hidden: false, hasFocus: () => true };
  const fire = target.fire.bind(target);
  target.fire = (name, extra = {}) => fire(name, { target: { closest: selector => selector === '.firmware-mapping-panel' ? {} : null }, ...extra });
  const bridge = {};
  for (const name of ['Start', 'Target', 'Finish', 'Cancel', 'Renew']) bridge[`controllerMapping${name}`] = async (...args) => {
    calls.push([name, ...args]); return { status: 'Accepted', snapshot, message: '' };
  };
  Object.assign(bridge, bridgeChanges);
  Object.assign(target, { ogk: bridge, setInterval(fn, ms) { assert.equal(ms, 400); const id = Symbol(); timers.set(id, fn); return id; }, clearInterval(id) { timers.delete(id); } });
  const hooks = { ...React,
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useRef(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useEffect(fn, deps) { const i = cursor++; const old = slots[i]; if (!old || deps.some((d, n) => !Object.is(d, old.deps[n]))) { pendingEffects.push(() => { old?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); } }
  };
  const ui = loadRenderer('controller-mapping-ui.tsx', { window: target, document: doc }, { react: hooks });
  const draw = () => { cursor = 0; const value = ui.useFirmwareMapping(snapshot, task => task(), connected); while (pendingEffects.length) pendingEffects.shift()(); return value; };
  return { draw, target, doc, calls, timers, set(value) { snapshot = value; }, disconnect() { connected = false; },
    cleanup() { for (const slot of slots) slot?.cleanup?.(); }, ui };
}
const active = (phase = 'Editing', id = 'session-1', capturePhase = 'Controller') => {
  const value = createSnapshot(); Object.assign(value.keyMapping, { phase, sessionId: id, capturePhase, revision: 1 }); value.canWrite = false; return value;
};
const tick = () => new Promise(setImmediate);

test('physical HID codes cover alphabet, digits, F1–F24, keypad and both modifier sides including RightShift E5', () => {
  for (let i = 0; i < 26; i++) assert.equal(mapping.keyboardHidUsage(`Key${String.fromCharCode(65 + i)}`), 4 + i);
  for (let i = 0; i < 10; i++) assert.equal(mapping.keyboardHidUsage(`Digit${i}`), i === 0 ? 0x27 : 0x1d + i);
  for (let i = 1; i <= 24; i++) assert.equal(mapping.keyboardHidUsage(`F${i}`), i <= 12 ? 0x39 + i : 0x68 + i - 13);
  for (const [code, usage] of Object.entries({ ControlLeft: 0xe0, ShiftLeft: 0xe1, AltLeft: 0xe2, MetaLeft: 0xe3, ControlRight: 0xe4, ShiftRight: 0xe5, AltRight: 0xe6, MetaRight: 0xe7, Numpad0: 0x62, Numpad9: 0x61, NumpadEnter: 0x58, IntlBackslash: 0x64, ArrowUp: 0x52 })) assert.equal(mapping.keyboardHidUsage(code), usage, code);
  for (const code of ['Unidentified', 'AudioVolumeUp', 'F25', 'a', 'Process', 'IntlYen']) assert.equal(mapping.keyboardHidUsage(code), null);
});
test('five mouse buttons use HID F0/F1/F2/F3/F4, never wheel or extra buttons', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(mapping.mouseHidUsage), [0xf0, 0xf2, 0xf1, 0xf3, 0xf4]);
  assert.equal(mapping.mouseHidUsage(5), null); assert.equal(mapping.mouseHidUsage(-1), null);
});
test('capture ignores repeats, preheld releases, injected events and operation controls; releases follow usage identity', () => {
  const target = events(), sent = [];
  const cleanup = mapping.bindMappingTargets(target, (...args) => sent.push(args));
  target.fire('keyup', { code: 'ShiftRight' });
  target.fire('keydown', { code: 'KeyA', repeat: true });
  target.fire('keydown', { code: 'KeyB', isTrusted: false });
  target.fire('mousedown', { button: 0, target: { closest: () => ({}) } });
  assert.equal(sent.length, 0);
  assert.equal(target.fire('keydown', { code: 'ShiftRight', key: 'Shift' }).blocked, true);
  target.fire('keydown', { code: 'ShiftRight', repeat: true });
  target.fire('keyup', { code: 'ShiftRight', target: { closest: () => ({}) } });
  for (let button = 0; button < 5; button++) { target.fire('mousedown', { button }); target.fire('mouseup', { button }); }
  assert.deepEqual(sent.slice(0, 2), [[0xe5, true], [0xe5, false]]);
  assert.equal(sent.length, 12); assert.equal(target.fire('contextmenu').blocked, true);
  cleanup(); assert.ok([...target.listeners.values()].every(set => set.size === 0));
  target.fire('keydown', { code: 'KeyC' }); assert.equal(sent.length, 12);
});
test('Tab can return to operations while waiting for a controller; remains assignable in target phase', () => {
  const target = events(), sent = []; let navigate = true;
  mapping.bindMappingTargets(target, (...args) => sent.push(args), () => navigate);
  assert.equal(target.fire('keydown', { code: 'Tab' }).blocked, undefined);
  navigate = false; target.fire('keydown', { code: 'Tab' }); target.fire('keyup', { code: 'Tab' });
  assert.deepEqual(sent, [[0x2b, true], [0x2b, false]]);
});
test('mapping labels use full actual/draft map, keep Native and missing old fields unchanged and preserve slot 10', () => {
  const value = createSnapshot(); value.keyMapping.values[0] = 0xe5;
  assert.equal(mapping.mappingButtonLabel(value, 'L_A', 'A'), 'R SHIFT');
  value.keyMapping.phase = 'Editing'; value.keyMapping.draft[0] = 0xf4;
  assert.equal(mapping.mappingButtonLabel(value, 'L_A', 'A'), 'FORWARD');
  assert.equal(value.keyMapping.draft[10], 0x28);
  value.deviceConfig.isKmMode = false; assert.equal(mapping.mappingButtonLabel(value, 'L_A', 'A'), 'A');
  delete value.keyMapping; assert.equal(mapping.mappingButtonLabel(value, 'L_Side', 'SIDE'), 'SIDE');
});
test('reader state never comes from card presence', () => {
  for (const present of [false, true]) for (const [readerState, text] of ['离线', '初始化中', '就绪', '通信异常'].entries()) assert.match(mapping.readerStatusLabel({ present, readerStatusValid: true, readerState, readerError: 7 }), new RegExp(text));
  assert.match(mapping.readerStatusLabel({ present: true }), /未知/);
});
test('old providers / Native / invalid mapping have no supported mapping controls and cause no writes', async () => {
  for (const mutate of [v => { delete v.keyMapping; delete v.capabilities.keyMapping; }, v => { v.deviceConfig.isKmMode = false; }, v => { v.keyMapping.valid = false; }]) {
    const value = createSnapshot(); mutate(value); const h = harness(value); const flow = h.draw();
    await flow.perform('start'); await flow.perform('defaults'); assert.equal(h.calls.length, 0); assert.equal(h.timers.size, 0); h.cleanup();
  }
});
test('heartbeat renews matching session every 400 ms and is cleaned up when idle / unmounted', async () => {
  const h = harness(active('Starting')); h.draw(); assert.equal(h.timers.size, 1);
  for (const fn of h.timers.values()) fn(); await tick(); assert.deepEqual(h.calls, [['Renew', 'session-1']]);
  h.set(createSnapshot()); h.draw(); assert.equal(h.timers.size, 0); h.cleanup(); assert.equal(h.calls.filter(c => c[0] === 'Cancel').length, 0);
});
for (const phase of ['Starting', 'Editing', 'Saving', 'Ending']) test(`blur / hidden / unmount lifecycle for ${phase} cancels only editable session`, async () => {
  const h = harness(active(phase)); h.draw(); h.target.fire('blur'); h.doc.hidden = true; h.doc.fire('visibilitychange'); h.cleanup(); await tick();
  const cancel = h.calls.filter(c => c[0] === 'Cancel');
  assert.deepEqual(cancel, ['Starting', 'Editing'].includes(phase) ? [['Cancel', 'session-1']] : []);
  assert.equal(h.timers.size, 0); assert.ok([...h.target.listeners.values()].every(set => set.size === 0));
});
test('capture exists only during Editing; raw input snapshots never send mapping-target commands', async () => {
  const h = harness(active('Starting')); h.draw(); assert.equal(h.target.listeners.get('keydown')?.size ?? 0, 0);
  h.set(active()); h.draw(); assert.equal(h.target.listeners.get('keydown').size, 1);
  const next = active(); next.input.leftA = true; h.set(next); h.draw(); assert.equal(h.calls.length, 0);
  h.target.fire('keydown', { code: 'ShiftRight' }); h.target.fire('keyup', { code: 'ShiftRight' }); await tick();
  assert.deepEqual(h.calls.filter(c => c[0] === 'Target'), [['Target', 'session-1', 0xe5, true], ['Target', 'session-1', 0xe5, false]]);
  h.set(active('Saving')); h.draw(); assert.equal(h.target.listeners.get('keydown').size, 0); h.cleanup();
});
test('restore-defaults never installs target hooks or requires Finish', async () => {
  const h = harness(); await h.draw().perform('defaults'); h.set(active('Starting')); h.draw(); h.set(active('Editing')); h.draw();
  assert.equal(h.target.listeners.get('keydown')?.size ?? 0, 0); assert.deepEqual(h.calls, [['Start', true]]); h.cleanup();
});
test('finish submission removes capture immediately and does not cancel if blur precedes Saving snapshot', async () => {
  let resolve; const h = harness(active(), { controllerMappingFinish: () => new Promise(r => { resolve = r; }) });
  const promise = h.draw().perform('finish'); h.target.fire('blur'); assert.equal(h.target.listeners.get('keydown').size, 0);
  assert.equal(h.calls.filter(c => c[0] === 'Cancel').length, 0); resolve({ status: 'Accepted', snapshot: active('Saving') }); await promise; h.cleanup();
});
test('disconnect disables capture and cancels editable captured session without renewing a stale session', async () => {
  const h = harness(active()); h.draw(); h.disconnect(); h.draw(); await tick();
  assert.deepEqual(h.calls, [['Cancel', 'session-1']]); assert.equal(h.timers.size, 0); h.cleanup();
});
test('rejected target cancels the exact session and exposes the error', async () => {
  const h = harness(active(), { controllerMappingTarget: async () => ({ status: 'Rejected', message: '会话已过期', snapshot: active() }) });
  h.draw(); h.target.fire('keydown', { code: 'KeyA' }); await tick();
  assert.match(h.draw().error, /会话已过期/); assert.deepEqual(h.calls, [['Cancel', 'session-1']]); h.cleanup();
});
test('pending start result is cancelled after unmount using its returned sessionId', async () => {
  let resolve; const h = harness(createSnapshot(), { controllerMappingStart: () => new Promise(r => { resolve = r; }) });
  const promise = h.draw().perform('start'); h.cleanup(); resolve({ status: 'Accepted', snapshot: active('Starting', 'late-session') }); await promise;
  assert.deepEqual(h.calls, [['Cancel', 'late-session']]);
});
test('lighting helpers retain cabReactive and compare it; black preset and unsupported reactive state are rendered', () => {
  const page = loadRenderer('controller-page.tsx', {}, { react: { ...React, useState: init => [typeof init === 'function' ? init() : init, () => {}], useRef: init => ({ current: init }), useEffect() {} } });
  const value = createSnapshot(); const request = page.lightingFromDeviceConfig(value); assert.equal(request.cabReactive, true);
  assert.equal(page.sameLighting(request, { ...request, cabReactive: false }), false);
  value.deviceConfig.isKmMode = false; value.capabilities.reactiveLighting = false;
  const html = renderToStaticMarkup(page.ControllerAccordionsV2({ snapshot: value, command: async task => task() }));
  assert.match(html, /黑色背景/); assert.match(html, /击打响应/); assert.match(html, /固件不支持/);
  const info = renderToStaticMarkup(page.InformationPanel({ snapshot: value, command: async task => task() }));
  assert.match(info, /读卡器/); assert.match(info, /就绪/); assert.match(info, /无卡/); assert.match(info, /已连接/);
});

test('target commands are serialized so a quick release cannot overtake a press', async () => {
  const sent = []; let releaseDown;
  const h = harness(active(), { controllerMappingTarget: (id, usage, pressed) => {
    sent.push([id, usage, pressed]);
    return pressed ? new Promise(resolve => { releaseDown = resolve; }) : Promise.resolve({ status: 'Accepted', snapshot: active() });
  } });
  h.draw(); h.target.fire('keydown', { code: 'KeyA' }); h.target.fire('keyup', { code: 'KeyA' }); await tick();
  assert.deepEqual(sent, [['session-1', 4, true]]);
  releaseDown({ status: 'Accepted', snapshot: active() }); await tick();
  assert.deepEqual(sent, [['session-1', 4, true], ['session-1', 4, false]]); h.cleanup();
});
test('a late renewal rejection for an old session cannot cancel the new session', async () => {
  let fail; const h = harness(active(), { controllerMappingRenew: () => new Promise((_r, reject) => { fail = reject; }) });
  h.draw(); [...h.timers.values()][0](); h.set(active('Editing', 'session-2')); h.draw(); fail(new Error('old transport')); await tick();
  assert.equal(h.calls.length, 0); assert.equal(h.draw().error, ''); h.cleanup();
});
test('renewal failure stops editable capture but Saving is never rolled back or renewed again', async () => {
  for (const phase of ['Editing', 'Saving']) {
    let count = 0; const h = harness(active(phase), { controllerMappingRenew: async () => { count++; return { status: 'Rejected', message: '租约已结束', snapshot: active(phase) }; } });
    h.draw(); [...h.timers.values()][0](); await tick(); [...h.timers.values()][0](); await tick();
    assert.equal(count, 1); assert.match(h.draw().error, /租约已结束/);
    assert.equal(h.calls.filter(c => c[0] === 'Cancel').length, phase === 'Editing' ? 1 : 0); h.cleanup();
  }
});
test('pending controls, backend phase instructions, timeout and confirmed cancellation never claim an unverified save', () => {
  const ui = loadRenderer('controller-mapping-ui.tsx', {}, { react: panelHooks });
  const flow = { pending: false, restoring: false, busy: true, error: '', perform() { throw new Error('render must be passive'); } };
  for (const [phase, text] of Object.entries({ Starting: '设备确认后自动继续', Editing: '这一组已设置', Saving: '不能回滚', Ending: '正在恢复输入' })) {
    const html = renderToStaticMarkup(ui.FirmwareMappingPanel({ snapshot: active(phase), mapping: flow }));
    assert.match(html, new RegExp(text)); assert.doesNotMatch(html, /映射回读已确认|Flash 已落盘/);
    if (phase === 'Saving' || phase === 'Ending') assert.doesNotMatch(html, /<button/);
  }
  const cancelled = createSnapshot(); cancelled.operation = { name: 'mapping-start', status: 'Verified', message: '已取消，未写入本轮修改。' };
  const cancelHtml = renderToStaticMarkup(ui.FirmwareMappingPanel({ snapshot: cancelled, mapping: { ...flow, busy: false } }));
  assert.match(cancelHtml, /已取消/); assert.doesNotMatch(cancelHtml, /映射回读已确认|Flash/);
  cancelled.keyMapping.error = '回读超时，结果未确认。';
  const errorHtml = renderToStaticMarkup(ui.FirmwareMappingPanel({ snapshot: cancelled, mapping: flow }));
  assert.match(errorHtml, /role="alert"/); assert.match(errorHtml, /结果未确认/); assert.doesNotMatch(errorHtml, /Flash/);
});

test('idle mapping is one KM-only trigger, never an inline panel or default-reset row', () => {
  const ui = loadRenderer('controller-mapping-ui.tsx', {}, { react: { ...React,
    useState: () => [false, () => {}], useRef: () => ({ current: null }) } });
  const flow = { pending: false, restoring: false, busy: false, error: '', perform() { throw new Error('render must be passive'); } };
  const value = createSnapshot();
  const html = renderToStaticMarkup(ui.FirmwareMappingControl({ snapshot: value, mapping: flow }));
  assert.equal((html.match(/<button/g) || []).length, 1);
  assert.match(html, /aria-haspopup="dialog"/); assert.match(html, /按键映射/);
  assert.doesNotMatch(html, /<dialog|恢复默认|映射目标捕获区域/);
  value.deviceConfig.isKmMode = false;
  assert.equal(renderToStaticMarkup(ui.FirmwareMappingControl({ snapshot: value, mapping: flow })), '');
  value.deviceConfig.isKmMode = true; value.capabilities.keyMapping = false;
  assert.equal(renderToStaticMarkup(ui.FirmwareMappingControl({ snapshot: value, mapping: flow })), '');
});

test('non-modal capture ignores outside presses but still releases targets held inside', async () => {
  const h = harness(active()); h.draw();
  const outside = { closest: () => null };
  const key = h.target.fire('keydown', { code: 'KeyB', target: outside });
  const mouse = h.target.fire('mousedown', { button: 0, target: outside });
  assert.equal(key.blocked, undefined); assert.equal(mouse.blocked, undefined);
  assert.equal(h.target.fire('contextmenu', { target: outside }).blocked, undefined);
  await tick(); assert.equal(h.calls.length, 0);
  h.target.fire('keydown', { code: 'KeyA' });
  h.target.fire('keyup', { code: 'KeyA', target: outside }); await tick();
  assert.deepEqual(h.calls, [['Target', 'session-1', 4, true], ['Target', 'session-1', 4, false]]);
  h.cleanup();
});

test('guidance is explicitly non-modal with no full-screen dialog semantics', () => {
  const ui = loadRenderer('controller-mapping-ui.tsx', {}, { react: panelHooks });
  const html = renderToStaticMarkup(ui.FirmwareMappingPanel({ snapshot: active(), mapping: { pending: false, restoring: false, busy: true, error: '', perform() {} }, onClose() {} }));
  assert.match(html, /popover="manual"/); assert.match(html, /aria-modal="false"/);
  assert.doesNotMatch(html, /<dialog|confirm-backdrop/);
});

test('guide follows release → physical → target → release-confirm without exposing future instructions', () => {
  const { mappingGuideState } = loadRenderer('controller-mapping-guide.tsx');
  const ui = loadRenderer('controller-mapping-ui.tsx', {}, { react: panelHooks });
  const flow = { pending: false, restoring: false, busy: true, error: '', perform() {} };
  const stages = [
    ['WaitingForRelease', 0, 0, '松开所有按键', 'release', false],
    ['Controller', 0, 1, '按下一个手台按键', 'controller', false],
    ['Target', 0, 2, '按下目标键', 'target', false],
    ['WaitingForRelease', 1, 3, '松开刚才的按键', 'release', false],
    ['Controller', 1, 1, '这一组已设置', 'confirm', true]
  ];
  for (const [capture, revision, step, title, graphic, ready] of stages) {
    const snapshot = active('Editing', 'steps', capture); snapshot.keyMapping.revision = revision;
    snapshot.keyMapping.slot = capture === 'Target' || (capture === 'WaitingForRelease' && revision > 0) ? 0 : -1;
    const state = mappingGuideState(snapshot, false, false);
    assert.equal(state.step, step); assert.equal(state.title, title); assert.equal(state.graphic, graphic); assert.equal(state.ready, ready);
    const html = renderToStaticMarkup(ui.FirmwareMappingPanel({ snapshot, mapping: flow, onClose() {} }));
    assert.match(html, new RegExp(`<h3>${title}</h3>`));
    assert.equal((html.match(/aria-current="step"/g) || []).length, 1);
    assert.equal((html.match(/class="mapping-current-instruction"/g) || []).length, 1);
    assert.doesNotMatch(html, /mapping-illustration/);
    if (!ready) assert.doesNotMatch(html, />完成映射<|>继续映射</);
    for (const other of stages.map(row => row[3]).filter(text => text !== title)) assert.doesNotMatch(html, new RegExp(`<h3>${other}</h3>`));
  }
  const ready = active();
  ready.keyMapping.capturePhase = 'Target'; ready.keyMapping.slot = 3;
  assert.equal(mappingGuideState(ready, false).step, 2, 'the next physical press directly selects the next target');
});

test('Finish cannot skip an unfinished physical/target/release step', async () => {
  for (const [capture, revision] of [['WaitingForRelease', 0], ['Controller', 0], ['Target', 0], ['WaitingForRelease', 1]]) {
    const snapshot = active('Editing', 'unfinished', capture); snapshot.keyMapping.revision = revision;
    const h = harness(snapshot); await h.draw().perform('finish');
    assert.equal(h.calls.length, 0); h.cleanup();
  }
  const h = harness(active()); await h.draw().perform('finish');
  assert.deepEqual(h.calls, [['Finish', 'session-1']]); h.cleanup();
});

test('mapping guide body is text-only and retains the physical and target labels', () => {
  const ui = loadRenderer('controller-mapping-ui.tsx', {}, { react: panelHooks });
  const snapshot = active('Editing', 'text-only', 'WaitingForRelease');
  snapshot.keyMapping.slot = 3; snapshot.keyMapping.draft[3] = 0xe5;
  const html = renderToStaticMarkup(ui.FirmwareMappingPanel({ snapshot, mapping: { pending: false, restoring: false, busy: true, error: '', perform() {} }, onClose() {} }));
  const body = html.match(/<section[^>]*class="firmware-mapping-guide"[\s\S]*?<\/section>/)?.[0];
  assert.ok(body); assert.doesNotMatch(body, /<svg|<img|<canvas|mapping-illustration/);
  assert.match(body, /松开刚才的按键/); assert.match(body, /左 SIDE/); assert.match(body, /R SHIFT/);
});

test('a new mapping failure cannot reuse an earlier verified success message', () => {
  const { mappingGuideState } = loadRenderer('controller-mapping-guide.tsx');
  const snapshot = createSnapshot(); snapshot.operation = { name: 'mapping-finish', status: 'Verified' };
  assert.equal(mappingGuideState(snapshot, false, false).graphic, 'success');
  const failed = mappingGuideState(snapshot, false, false, true);
  assert.equal(failed.graphic, 'error'); assert.equal(failed.title, '映射未完成');
  assert.doesNotMatch(failed.detail, /Flash|已确认/);
});

test('mapping hides Continue, Editing badge and Flash delay text, and uses the requested instruction', () => {
  const ui = loadRenderer('controller-mapping-ui.tsx', {}, { react: panelHooks });
  const flow = { pending: false, restoring: false, busy: true, error: '', perform() {} };
  const html = renderToStaticMarkup(ui.FirmwareMappingPanel({ snapshot: active(), mapping: flow, onClose() {} }));
  assert.match(html, /按下手台按键继续映射，或直接保存结束。/);
  assert.doesNotMatch(html, />继续映射<|学习中|Flash|3 秒/);
  const success = createSnapshot(); success.operation = { name: 'mapping-finish', status: 'Verified' };
  const result = renderToStaticMarkup(ui.FirmwareMappingPanel({ snapshot: success, mapping: { ...flow, busy: false }, onClose() {} }));
  assert.match(result, /映射已确认/); assert.doesNotMatch(result, /Flash|3 秒|<p><\/p>/);
});

test('Finish closes the guide immediately without waiting for the submission promise', () => {
  const ui = loadRenderer('controller-mapping-ui.tsx', {}, { react: panelHooks });
  const events = [];
  const tree = ui.FirmwareMappingPanel({ snapshot: active(), mapping: { pending: false, restoring: false, busy: true, error: '', perform(action) { events.push(action); return new Promise(() => {}); } }, onClose() { events.push('close'); } });
  const find = node => {
    for (const child of React.Children.toArray(node)) {
      if (child?.type === 'button' && child.props.children === '完成映射') return child;
      const match = child?.props && find(child.props.children); if (match) return match;
    }
  };
  const finish = find(tree); assert.ok(finish); finish.props.onClick();
  assert.deepEqual(events, ['finish', 'close']);
});
