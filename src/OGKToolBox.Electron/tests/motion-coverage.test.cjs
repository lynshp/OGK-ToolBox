const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { loadRenderer } = require('./fixtures/controller-renderer-loader.cjs');
const { createSnapshot } = require('./fixtures/controller-sync-bridge.cjs');
const source = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');

// Existing CSS tokens/API remain the motion system; no runtime animation dependency is needed.
test('shared surfaces reuse the current motion tokens and exclude mapping from double entry', () => {
  const css = source('page-transition.css');
  assert.match(css, /--page-motion-duration:\s*220ms/);
  assert.match(css, /--page-motion-exit:\s*150ms/);
  assert.match(css, /--page-motion-ease:\s*cubic-bezier\(\.22,\s*1,\s*\.36,\s*1\)/);
  assert.match(css, /\.confirm-dialog:not\(\.firmware-mapping-panel\)/);
  for (const selector of ['.hdd-wizard', '.image-viewer', '.card-details-dialog[open]', '.player-save-editor', '.player-score-image-preview', '.player-editor-save-menu']) assert.ok(css.includes(selector));
  assert.match(css, /animation: surface-fade-in var\(--motion-fast, 160ms\) var\(--page-motion-ease\)/);
  const fade = css.match(/@keyframes surface-fade-in\s*\{[\s\S]*?\n\}/)?.[0];
  assert.ok(fade); assert.doesNotMatch(fade, /transform|width|height/);
});

test('mapping and shared entry/step motion explicitly stop for reduced-motion preference', () => {
  const css = source('controller-page.css');
  assert.match(css, /\.firmware-mapping-panel:popover-open[^}]*animation:\s*surface-fade-in/);
  assert.match(css, /\.mapping-current-instruction[^}]*animation:\s*workspace-page-in/);
  const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /\.firmware-mapping-panel \.mapping-step-overview li > span[^}]*transition: none/);
  assert.match(reduced, /\.firmware-mapping-panel:popover-open/);
  assert.match(reduced, /animation: none/); assert.match(reduced, /transition: none/);
  const shared = source('page-transition.css');
  const sharedReduced = shared.slice(shared.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(sharedReduced, /\.hdd-step-content/); assert.match(sharedReduced, /animation: none/);
});

test('mapping only rekeys its text layer on semantic step/state changes, keeping capture/focus stable', () => {
  const hooks = { ...React, useRef: initial => ({ current: initial }), useEffect() {}, useLayoutEffect() {} };
  const ui = loadRenderer('controller-mapping-ui.tsx', {}, { react: hooks });
  const snapshot = createSnapshot();
  Object.assign(snapshot.keyMapping, { phase: 'Editing', sessionId: 'motion-test', capturePhase: 'Controller', revision: 0 });
  const render = () => {
    const panel = ui.FirmwareMappingPanel({ snapshot, mapping: { pending: false, restoring: false, busy: true, error: '', perform() {} }, onClose() {} });
    const guide = React.Children.toArray(panel.props.children).find(node => node.props?.className === 'firmware-mapping-guide');
    const text = React.Children.toArray(guide.props.children).find(node => node.props?.className === 'mapping-current-instruction');
    return { panel, guide, text };
  };
  const initial = render(); snapshot.sequence++; snapshot.input.leftA = true;
  const poll = render(); assert.equal(initial.text.key, poll.text.key);
  snapshot.keyMapping.revision = 1;
  const confirmed = render(); assert.notEqual(initial.text.key, confirmed.text.key, 'same step number, new semantic state');
  assert.equal(initial.guide.type, confirmed.guide.type); assert.equal(initial.guide.key, confirmed.guide.key);
  assert.equal(initial.panel.key, confirmed.panel.key);
  assert.doesNotMatch(source('controller-mapping-ui.tsx'), /onAnimationEnd|animationend|setTimeout/);
});

test('HDD step entry is keyed only to the chosen step, not loading or poll updates', () => {
  assert.match(source('hdd-setup-wizard.tsx'), /<div key=\{step\} className="hdd-step-content">/);
  assert.match(source('page-transition.css'), /\.hdd-step-content[^}]*animation: workspace-page-in/);
});
