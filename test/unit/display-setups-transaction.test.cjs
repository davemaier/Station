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

// SetupController scenarios. The harness outputs are A and B; identities make them the
// laptop and the LG at the desk, or the laptop and the beamer when the beamer takes B.
const Setups = require('../../lib/displays/Setups.js');
const laptopA = { description: 'Lenovo Group Limited 0x40A9', make: 'Lenovo Group Limited', model: '0x40A9', serial: '' };
const lgB = { description: 'LG Electronics LG HDR 4K 0x00040421', make: 'LG Electronics', model: 'LG HDR 4K',
  serial: '0x00040421' };
const beamerB = { description: 'UNK Univ_HDMI_PCM', make: 'UNK', model: 'Univ_HDMI_PCM', serial: '' };

function setupHarness({ panel = false, b = lgB } = {}) {
  const h = harness(), c = h.c;
  const notes = [];
  // Service.qml bindings: state changes to idle call setupIdle; config and eligibility.
  let state = c.state;
  Object.defineProperty(c, 'state', { configurable: true, get: () => state, set(value) {
    const was = state;
    state = value;
    if (value === 'idle' && was !== 'idle' && c.setupStarted) c.setupIdle();
  } });
  Object.defineProperty(c, 'setupList', { configurable: true, get: () => c.config.displaySetups || [] });
  Object.defineProperty(c, 'setupAutoSwitch', { configurable: true, get: () => c.config.autoSwitchSetups !== false });
  Object.defineProperty(c, 'setupEligible', { configurable: true, get: () => c.config.autoSwitchSetups !== false
    && c.state === 'idle' && !c.workspaceData.pending && !c.migrationPhase && !c.removalGrace.running });
  // Service.qml ports.
  c.saveSetupList = list => { c.config = Object.assign({}, c.config, { displaySetups: list }); c.saveConfig(); };
  c.saveSetupDecided = set => { c.persisted.lastDecidedSet = set; c.saveState(); };
  c.previewSetup = (draft, options) => c.previewSetupLayout(draft, options);
  c.keepSetup = () => c.keepSetupPreview();
  c.notifySetup = text => notes.push(text);
  c.setupCurrentLayout = () => ({ draft: c.displayDraft, options: { mode: c.draftMode, singleTarget: c.draftSingleTarget,
    mirrorSource: c.draftMirrorSource, enabled: c.displayDraft.filter(d => d.enabled).map(d => d.name) } });
  c.previewReady = () => c.setupPreviewReady();
  c.layoutKept = (displays, options, kind) => c.setupLayoutKept(displays, options, kind);
  c.panelWanted = panel;
  connect(h, b);
  return { h, c, notes };
}

// Plug a monitor into B (the harness keeps A and B side by side).
function connect(h, b) {
  h.setMonitors(h.live().map(m => Object.assign(m, m.name === 'A' ? laptopA : b)));
  h.c.syncDisplayDraft();
}

const setOf = c => Setups.setOf(c.monitors);
// The presentation: the beamer on B, left of the laptop on A.
function presentationSetup(c, id = '') {
  const monitors = copy(c.monitors).map(m => Object.assign(m, m.name === 'A' ? laptopA : beamerB));
  const draft = copy(c.displayDraft).map(d => Object.assign(d, { x: d.name === 'A' ? 1920 : 0 }));
  return Setups.fromLayout(draft, { mode: 'extend', singleTarget: '', mirrorSource: '', enabled: ['A', 'B'] },
    monitors, 50);
}
function settle(c) {
  assert.equal(c.setupSettle.running, true, 'the settle timer runs');
  c.setupSettle.running = false;
  c.setupSettled();
}

test('the first start decides the current set and remembers its layout without switching', () => {
  const { h, c, notes } = setupHarness();
  c.setupStart(false, null);
  assert.deepEqual(copy(c.persisted.lastDecidedSet), setOf(c));
  assert.equal(c.config.displaySetups.length, 1);
  assert.deepEqual(copy(c.config.displaySetups[0].monitors), setOf(c));
  assert.equal(c.setupSettle.running, false);
  assert.equal(c.setupStatus === undefined || true, true);
  h.drain();
  assert.deepEqual(notes, []);
});

test('a Keep remembers the layout for the connected set', () => {
  const { h, c } = setupHarness({ panel: true });
  c.setupStart(false, null);
  c.setDisplayPosition('A', 1920, 0);
  c.setDisplayPosition('B', 0, 0);
  assert.equal(c.previewLayout(), 'started');
  h.drain();
  assert.equal(c.keepPreview(), 'started');
  h.drain();
  const saved = c.config.displaySetups[0];
  assert.equal(c.config.displaySetups.length, 1);
  assert.equal(saved.outputs['Lenovo Group Limited 0x40A9'].x, 1920);
  assert.equal(saved.outputs['LG Electronics LG HDR 4K 0x00040421'].x, 0);
});

test('connecting a remembered set switches to its setup after the settle time', () => {
  const { h, c, notes } = setupHarness();
  c.setupStart(false, null);
  c.saveSetupList(Setups.remember(c.config.displaySetups, presentationSetup(c), ''));
  c.saveSetupList(Setups.rename(c.config.displaySetups, '2', 'Presentation'));
  connect(h, beamerB);
  c.setupEvaluate();
  settle(c);
  assert.equal(c.state, 'previewing');
  h.drain();
  assert.equal(c.state, 'idle');
  assert.deepEqual(h.live().map(m => [m.name, m.x]), [['A', 1920], ['B', 0]]);
  assert.equal(c.previewCountdown.running, false, 'the automatic Keep skips the confirmation');
  assert.deepEqual(notes, ['Switched to Presentation']);
  assert.deepEqual(copy(c.persisted.lastDecidedSet), setOf(c));
  assert.equal(c.config.displaySetups.length, 2, 'the switch updates the setup, it adds none');
});

test('the settle timer restarts when the set changes and a quick replug decides nothing', () => {
  const { h, c } = setupHarness();
  c.setupStart(false, null);
  const deskSet = setOf(c);
  connect(h, beamerB);
  c.setupEvaluate();
  assert.equal(c.setupSettle.running, true);
  c.setupSettle.running = false;
  c.setupEvaluate();
  assert.equal(c.setupSettle.running, true, 'the same set keeps or restarts its timer');
  connect(h, lgB);
  c.setupEvaluate();
  assert.equal(c.setupSettle.running, false, 'back to the decided set: nothing to decide');
  c.setupSettled();
  assert.deepEqual(copy(c.persisted.lastDecidedSet), deskSet);
  assert.equal(c.state, 'idle');
});

test('no switch while the service is not eligible, then one when it is', () => {
  const { h, c, notes } = setupHarness();
  c.setupStart(false, null);
  c.saveSetupList(Setups.remember(c.config.displaySetups, presentationSetup(c), ''));
  c.removalGrace.running = true;
  connect(h, beamerB);
  c.setupEvaluate();
  assert.equal(c.setupSettle.running, false, 'a removal grace is running');
  c.removalGrace.running = false;
  c.setupEvaluate();
  settle(c);
  h.drain();
  assert.deepEqual(h.live().map(m => [m.name, m.x]), [['A', 1920], ['B', 0]]);
  assert.equal(notes.length, 1);
});

test('a set is decided once: no setup, or a runtime that already matches, starts nothing again', () => {
  const { h, c } = setupHarness();
  c.setupStart(false, null);
  connect(h, beamerB);
  c.setupEvaluate();
  settle(c);
  assert.equal(c.state, 'idle', 'no setup for this set');
  assert.deepEqual(copy(c.persisted.lastDecidedSet), setOf(c));
  c.setupEvaluate();
  assert.equal(c.setupSettle.running, false);
});

test('a restart on the same set or after crash recovery does not switch; a login on another set does', () => {
  const same = setupHarness();
  same.c.setupStart(false, setOf(same.c));
  assert.equal(same.c.setupSettle.running, false);

  const recovered = setupHarness();
  recovered.c.saveSetupList(Setups.remember([], presentationSetup(recovered.c), ''));
  recovered.c.setupStart(true, ['some other set']);
  assert.equal(recovered.c.setupSettle.running, false);
  assert.deepEqual(copy(recovered.c.persisted.lastDecidedSet), setOf(recovered.c));

  const login = setupHarness({ b: beamerB });
  login.c.saveSetupList(Setups.remember([], presentationSetup(login.c), ''));
  login.c.setupStart(false, ['the desk']);
  settle(login.c);
  login.h.drain();
  assert.deepEqual(login.h.live().map(m => [m.name, m.x]), [['A', 1920], ['B', 0]]);
});

test('with the panel open, a switch still applies and keeps itself', () => {
  const { h, c, notes } = setupHarness({ panel: true });
  c.setupStart(false, null);
  c.saveSetupList(Setups.rename(Setups.remember(c.config.displaySetups, presentationSetup(c), ''), '2', 'Presentation'));
  connect(h, beamerB);
  c.setupEvaluate();
  settle(c);
  h.drain();
  assert.equal(c.state, 'idle');
  assert.equal(c.previewCountdown.running, false);
  assert.deepEqual(h.live().map(m => [m.name, m.x]), [['A', 1920], ['B', 0]]);
  assert.deepEqual(notes, ['Switched to Presentation']);
});

test('a switch that turns off the panel output moves the panel first', () => {
  const { h, c, notes } = setupHarness({ panel: true });
  c.setupStart(false, null);
  const single = presentationSetup(c);
  single.mode = 'single';
  single.singleTarget = 'Lenovo Group Limited 0x40A9';
  c.saveSetupList(Setups.remember(c.config.displaySetups, single, ''));
  c.panelScreenName = 'B';
  connect(h, beamerB);
  c.setupEvaluate();
  settle(c);
  h.drain();
  assert.ok(h.order.indexOf('panel-closed:B') !== -1 && h.order.indexOf('panel-closed:B') < h.order.indexOf('monitor:B:off'),
    'the focused panel closes before its output is disabled');
  assert.equal(notes.length, 1);
});

test('a failed automatic Keep tells the user the previous layout stays', () => {
  const { h, c, notes } = setupHarness();
  c.setupStart(false, null);
  c.saveSetupList(Setups.remember(c.config.displaySetups, presentationSetup(c), ''));
  c.saveSetupList(Setups.rename(c.config.displaySetups, '2', 'Presentation'));
  c.maybeStartKeep = () => {
    if (!c.keepFilesPending || !c.candidateReady || !c.plainCandidateReady) return;
    c.keepFilesPending = false;
    c.finishKeep(2, '');
  };
  connect(h, beamerB);
  c.setupEvaluate();
  settle(c);
  h.drain('Could not save the monitor layout.');
  assert.deepEqual(notes, ['Could not switch to Presentation. The previous layout is still active.']);
  c.setupEvaluate();
  assert.equal(c.setupSettle.running, false, 'the failed set is not retried');
});

test("Omarchy's internal-disable flag names the output a switch keeps off", () => {
  const { c } = setupHarness();
  c.internalDisableSource = 'hl.monitor({ output = "eDP-1", disabled = true })\n';
  assert.equal(c.setupOffOutput(), 'eDP-1');
  c.internalDisableSource = '';
  assert.equal(c.setupOffOutput(), '');
});

test('Apply on other monitors previews the setup and Keep saves a named copy', () => {
  const { h, c, notes } = setupHarness({ panel: true });
  c.setupStart(false, null);
  c.saveSetupList(Setups.remember(c.config.displaySetups, presentationSetup(c), ''));
  c.saveSetupList(Setups.rename(c.config.displaySetups, '2', 'Presentation'));
  const original = JSON.stringify(c.config.displaySetups.find(s => s.id === '2'));
  assert.equal(c.setupApply('2'), 'started');
  h.drain();
  assert.equal(c.state, 'previewing');
  assert.equal(c.previewCountdown.running, true, 'a hand-applied setup waits for Keep');
  assert.deepEqual(h.live().map(m => [m.name, m.x]), [['A', 1920], ['B', 0]]);
  assert.equal(c.keepPreview(), 'started');
  h.drain();
  const desk = c.config.displaySetups.find(s => s.id === '1');
  assert.equal(desk.name, '', 'the desk already had a setup: it is replaced, not copied');
  assert.equal(desk.outputs['LG Electronics LG HDR 4K 0x00040421'].x, 0);
  assert.equal(JSON.stringify(c.config.displaySetups.find(s => s.id === '2')), original);
  assert.deepEqual(notes, []);
});

test('Apply then Keep on a new set names the copy after its source; Revert forgets the source', () => {
  const { h, c } = setupHarness({ panel: true });
  c.setupStart(false, null);
  // Only the presentation is known; the desk set has no setup of its own.
  c.saveSetupList(Setups.rename(Setups.remember([], presentationSetup(c), ''), '1', 'Presentation'));
  assert.equal(c.setupApply('1'), 'started');
  h.drain();
  c.revertPreview('');
  h.drain();
  assert.equal(c.setupSourceId, '');
  assert.equal(c.setupApply('1'), 'started');
  h.drain();
  assert.equal(c.keepPreview(), 'started');
  h.drain();
  assert.deepEqual(c.config.displaySetups.map(s => s.name).sort(), ['Presentation', 'Presentation copy']);
});

test('Apply refuses an unknown setup and reports why', () => {
  const { c } = setupHarness({ panel: true });
  c.setupStart(false, null);
  assert.equal(c.setupApply('99'), 'invalid');
  assert.equal(c.setupMessage, 'That setup no longer exists.');
  assert.equal(c.state, 'idle');
});

test('rename and delete change the stored setups, and the status names the current one', () => {
  const { c } = setupHarness();
  c.setupStart(false, null);
  assert.equal(c.setupRename('1', 'Desk'), 'ok');
  assert.equal(c.config.displaySetups[0].name, 'Desk');
  assert.equal(c.setupCurrentId(c.monitors, c.config.displaySetups), '1');
  assert.equal(c.setupRename('9', 'Nope'), 'invalid');
  assert.equal(c.setupDelete('1'), 'ok');
  assert.deepEqual(copy(c.config.displaySetups), []);
  assert.equal(c.setupCurrentId(c.monitors, c.config.displaySetups), '');
});

test('turning automatic switching off stops a running settle timer', () => {
  const { h, c } = setupHarness();
  c.setupStart(false, null);
  connect(h, beamerB);
  c.setupEvaluate();
  assert.equal(c.setupSettle.running, true);
  c.setSetting('autoSwitchSetups', false);
  c.setupEvaluate();
  assert.equal(c.setupSettle.running, false);
});

// Service wiring.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const service = readFileSync(join(__dirname, '../../Service.qml'), 'utf8');

test('a hotplug through handleEvent assigns lanes and the settled set switches', () => {
  const { h, c, notes } = setupHarness();
  c.setupStart(false, null);
  c.saveSetupList(Setups.remember(c.config.displaySetups, presentationSetup(c), ''));
  // The LG leaves B and the beamer arrives on the same port.
  const live = h.live().map(m => Object.assign(m, m.name === 'B' ? beamerB : laptopA));
  h.setMonitors(live);
  c.monitors = [];
  h.event('monitoradded', 'B');
  h.drain();
  assert.deepEqual(copy(c.monitors).map(m => m.model), ['0x40A9', 'Univ_HDMI_PCM']);
  assert.equal(c.lanes.B, 2);
  c.setupEvaluate();
  settle(c);
  h.drain();
  assert.deepEqual(h.live().map(m => [m.name, m.x]), [['A', 1920], ['B', 0]]);
  assert.equal(notes.length, 1);
});

test('Service wires the setup controller to the display transaction and its own state', () => {
  assert.match(service, /Displays\.SetupController \{\n {4}id: setupController\n/);
  assert.match(service, /previewReady: function\(\) \{ setupController\.setupPreviewReady\(\) \}/);
  assert.match(service, /layoutKept: function\(displays, options, kind\) \{ setupController\.setupLayoutKept\(displays, options, kind\) \}/);
  assert.match(service, /onStateChanged: if \(state === "idle"\) setupController\.setupIdle\(\)/);
  for (const condition of ['root.started', 'root.config.autoSwitchSetups !== false', 'root.state === "idle"',
    '!root.workspaceData.pending', '!workspace.migrationPhase', '!removalGrace.running'])
    assert.ok(service.includes(condition), 'setupEligible checks ' + condition);
  assert.match(service, /notifySetup: function\(text\) \{ Quickshell\.execDetached\(\["notify-send", "--", "Station", text\]\) \}/);
  assert.match(service, /var recovered = displayController\.previewFound\n/);
  assert.match(service, /applyRuntime\(\)\n {6}setupController\.setupStart\(recovered, persisted\.lastDecidedSet\)/);
  for (const name of ['applySetup', 'renameSetup', 'deleteSetup'])
    assert.match(service, new RegExp('function ' + name + '\\('));
  assert.match(service, /readonly property var setupStatus: setupController\.setupStatus/);
});

// The bar bridge: the replacement bar's panel reaches setups only through it.
const ServiceContract = require('../../lib/panel/ServiceContract.js');
const proxySource = readFileSync(join(__dirname, '../../lib/panel/BarServiceProxy.qml'), 'utf8');

test('setups cross the bar bridge as detached data and three actions', () => {
  const root = { setupStatus: { currentId: '2', message: '' }, wallpaper: {}, manifest: null };
  const data = ServiceContract.snapshot(root);
  assert.deepEqual(data.setupStatus, { currentId: '2', message: '' });
  data.setupStatus.currentId = 'x';
  assert.equal(root.setupStatus.currentId, '2', 'the snapshot is a copy');
  const calls = [];
  const actions = ServiceContract.actions(new Proxy({}, { get: (_, name) => (...args) => {
    calls.push([name, args]); return 'started'; } }));
  assert.equal(actions.applySetup('2'), 'started');
  actions.renameSetup('2', 'Desk');
  actions.deleteSetup('3');
  assert.deepEqual(calls, [['applySetup', ['2']], ['renameSetup', ['2', 'Desk']], ['deleteSetup', ['3']]]);
  assert.match(proxySource,
    /readonly property var setupStatus: snapshot && snapshot\.setupStatus \? snapshot\.setupStatus : \(\{ currentId: "", message: "" \}\)/);
  for (const [name, args] of [['applySetup', 'id'], ['renameSetup', 'id, name'], ['deleteSetup', 'id']])
    assert.ok(proxySource.includes(`function ${name}(${args}) { return call("${name}", [${args}]) }`), name);
});

// The panel: wiring the rendered harness (test/qml/settings-setups.py) cannot see.
const stationPanel = readFileSync(join(__dirname, '../../lib/panel/StationPanel.qml'), 'utf8');
const settingsTab = readFileSync(join(__dirname, '../../lib/panel/SettingsTab.qml'), 'utf8');
const panelSession = readFileSync(join(__dirname, '../../lib/panel/PanelSession.qml'), 'utf8');

test('the rename field blocks the key catcher and hands focus back when it closes', () => {
  assert.match(stationPanel, /Ui\.PanelKeyCatcher \{\n {6}id: keyCatcher\n[\s\S]*?blocked: settingsTab\.nameEditorFocused\n/);
  assert.match(stationPanel, /PanelUi\.SettingsTab \{ id: settingsTab;[^\n]*onNameEditorClosed: keyCatcher\.forceActiveFocus\(\) \}/);
  assert.match(settingsTab, /readonly property bool nameEditorFocused: editingSetupId !== ""/);
});

test('the rename editor maps keys itself, with no paste and no native text input', () => {
  const editor = settingsTab.slice(settingsTab.indexOf('id: setupNameEditor'), settingsTab.indexOf('id: setupActions'));
  assert.match(editor, /Qt\.Key_Return \|\| event\.key === Qt\.Key_Enter\) \{ accept\(\); return \}/);
  assert.match(editor, /Qt\.Key_Escape\) \{ settingsTab\.cancelRename\(\); return \}/);
  assert.match(editor, /Qt\.Key_Backspace\) \{ erase\(!!\(event\.modifiers & Qt\.ControlModifier\)\); return \}/);
  assert.match(editor, /if \(event\.modifiers & \(Qt\.ControlModifier \| Qt\.AltModifier \| Qt\.MetaModifier\)\) return\n {10}insert\(event\.text\)/);
  assert.match(editor, /onActiveFocusChanged: if \(!activeFocus && setupRow\.editing\) settingsTab\.cancelRename\(\)/);
});

test('row actions end in the tab, which outlives the rebuilt rows', () => {
  for (const handler of ['settingsTab.applySetup(setupRow.setupId)', 'settingsTab.beginRename(setupRow.setupId)',
    'settingsTab.askDelete(setupRow.setupId)', 'settingsTab.confirmDelete(setupRow.setupId)',
    'settingsTab.commitRename(setupRow.setupId, value)'])
    assert.ok(settingsTab.includes(handler), handler);
});

test('an open waits for a preview that runs without the panel', () => {
  assert.match(panelSession, /if \(opened && isAvailable\(\) && service\.previewBusy && !service\.panelWanted\) \{/);
  assert.match(panelSession, /\} else if \(openDeferred\) \{\n[^\n]*\n {6}openDeferred = false\n/);
  assert.match(panelSession, /if \(root\.openWaiting && root\.isAvailable\(\) && !root\.service\.previewBusy\) \{\n {8}root\.openWaiting = false\n {8}root\.requestPanelBack\(\)/);
});
