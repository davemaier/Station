const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('../helpers/display-transaction.cjs');

// Display setups through the production Service and display transaction bodies.

test('setSetting turns automatic setup switching off and on, and rejects other values', () => {
  const h = harness(), c = h.c;
  assert.equal(c.setSetting('autoSwitchSetups', false), 'ok');
  assert.equal(c.config.autoSwitchSetups, false);
  assert.equal(c.savedConfig.autoSwitchSetups, false);
  assert.equal(c.setSetting('autoSwitchSetups', 'no'), 'invalid');
  assert.equal(c.config.autoSwitchSetups, false);
  assert.equal(c.setSetting('autoSwitchSetups', true), 'ok');
  assert.equal(c.savedConfig.autoSwitchSetups, true);
});

// DisplayController hooks for staged setup switches.
const copy = value => JSON.parse(JSON.stringify(value));
// The harness monitors A and B side by side; a setup swaps them.
function swappedDraft(c) {
  return copy(c.displayDraft).map(d => Object.assign(d, { x: d.name === 'A' ? 1920 : 0 }));
}
const extendBoth = { mode: 'extend', singleTarget: '', mirrorSource: '', enabled: ['A', 'B'] };

test('previewSetupLayout previews a setup draft from idle and refuses otherwise', () => {
  const h = harness(), c = h.c;
  const before = copy(c.displayDraft);
  c.state = 'previewing';
  assert.equal(c.previewSetupLayout(swappedDraft(c), extendBoth), 'busy');
  assert.deepEqual(copy(c.displayDraft), before);
  c.state = 'idle';
  assert.equal(c.previewSetupLayout(swappedDraft(c), extendBoth), 'started');
  h.drain();
  assert.equal(c.state, 'previewing');
  assert.deepEqual(h.live().map(m => [m.name, m.x]), [['A', 1920], ['B', 0]]);
});

test('previewSetupLayout restores the draft when no preview starts', () => {
  const h = harness(), c = h.c;
  const before = copy(c.displayDraft);
  const overlapping = copy(c.displayDraft).map(d => Object.assign(d, { x: 0 }));
  assert.equal(c.previewSetupLayout(overlapping, extendBoth), 'invalid');
  assert.equal(c.state, 'idle');
  assert.deepEqual(copy(c.displayDraft), before);
  c.layoutError = '';
});

test('previewReady fires once, last, after the countdown restarts', () => {
  const h = harness(), c = h.c;
  const seen = [];
  c.previewReady = () => seen.push({ busy: c.previewBusy, countdown: c.previewCountdown.running,
    seconds: c.previewSeconds, state: c.state });
  assert.equal(c.previewSetupLayout(swappedDraft(c), extendBoth), 'started');
  h.drain();
  assert.deepEqual(seen, [{ busy: false, countdown: true, seconds: 12, state: 'previewing' }]);
});

test('previewReady never fires for a preview that fails', () => {
  const h = harness(), c = h.c;
  let ready = 0;
  c.previewReady = () => { ready++; };
  const enqueue = c.enqueue;
  c.enqueue = (args, done, input) => args[0] === 'touch'
    ? enqueue(['true'], () => done(1, '')) : enqueue(args, done, input);
  assert.equal(c.previewSetupLayout(swappedDraft(c), extendBoth), 'started');
  h.drain('Could not renew preview recovery.');
  assert.equal(ready, 0);
  assert.notEqual(c.state, 'previewing');
});

test('keepSetupPreview keeps with its own kind and reports the kept layout before idle', () => {
  const h = harness(), c = h.c;
  const kept = [];
  c.layoutKept = (displays, options, kind) => kept.push({ names: displays.map(d => [d.name, d.x]),
    enabled: options.enabled, kind, state: c.state });
  c.previewReady = () => { c.keepSetupPreview(); };
  assert.equal(c.previewSetupLayout(swappedDraft(c), extendBoth), 'started');
  h.drain();
  assert.equal(c.state, 'idle');
  assert.deepEqual(copy(kept), [{ names: [['A', 1920], ['B', 0]], enabled: ['A', 'B'], kind: 'setup',
    state: 'applyingLayout' }]);
  assert.equal(c.previewCountdown.running, false);
});

test('a manual Keep reports the kept layout with the preview kind', () => {
  const h = harness(), c = h.c;
  const kinds = [];
  c.layoutKept = (displays, options, kind) => kinds.push(kind);
  c.setDisplayPosition('A', 1920, 0);
  c.setDisplayPosition('B', 0, 0);
  assert.equal(c.previewLayout(), 'started');
  h.drain();
  assert.equal(c.keepPreview(), 'started');
  h.drain();
  assert.deepEqual(kinds, ['preview']);
});

test("an automatic Keep never clears Omarchy's internal-disable flag", () => {
  const h = harness(), c = h.c;
  c.internalDisableSource = 'hl.monitor({ output = "eDP-1", disabled = true })\n';
  c.pendingDisplayConfig = { displays: [{ name: 'eDP-1', mode: '1920x1080@60.00Hz', x: 0, y: 0, scale: 1,
    transform: 0, enabled: true, lane: 1 }] };
  c.keepOptions = { mode: 'extend', singleTarget: '', mirrorSource: '', enabled: ['eDP-1'] };
  c.startKeepFiles('source', 'plain', 'preview');
  assert.equal(c.keepDisableToggle, c.internalDisableSource, 'a manual Keep clears it, as before');
  c.keepOptions = { mode: 'extend', singleTarget: '', mirrorSource: '', enabled: ['eDP-1'] };
  c.startKeepFiles('source', 'plain', 'setup');
  assert.equal(c.keepDisableToggle, '');
});

test('a failed automatic Keep reloads like a failed preview Keep', () => {
  const h = harness(), c = h.c;
  c.previewReady = () => {
    c.maybeStartKeep = () => {
      if (!c.keepFilesPending || !c.candidateReady || !c.plainCandidateReady) return;
      c.keepFilesPending = false;
      c.finishKeep(2, '');
    };
    c.keepSetupPreview();
  };
  assert.equal(c.previewSetupLayout(swappedDraft(c), extendBoth), 'started');
  h.drain('Could not save the monitor layout.');
  assert.ok(h.order.includes('reload'));
  assert.equal(c.state, 'idle');
});
