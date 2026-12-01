const test = require('node:test');
const assert = require('node:assert/strict');
const Setups = require('../../lib/displays/Setups.js');
const Model = require('../../lib/displays/Model.js');
const { monitor, laptop, benq, lg, beamer } = require('../helpers/setup-monitors.cjs');

test('identity is the description when the monitor reports a serial', () => {
  assert.deepEqual(Setups.identities([benq(), lg()]),
    ['BNQ BenQ EL2870U V8J01116SL0', 'LG Electronics LG HDR 4K 0x00040421']);
});

test('a monitor without a serial is identified by make and model, never by port', () => {
  const onDisplayPort = Setups.identities([beamer('DP-2')]);
  const onHdmi = Setups.identities([beamer('HDMI-A-1')]);
  assert.deepEqual(onDisplayPort, ['UNK Univ_HDMI_PCM']);
  assert.deepEqual(onHdmi, onDisplayPort);
  assert.deepEqual(Setups.identities([laptop()]), ['Lenovo Group Limited 0x40A9']);
});

test('identity falls back to the description, then to a fixed word', () => {
  assert.deepEqual(Setups.identities([monitor('DP-1', { description: 'Mystery Panel' })]), ['Mystery Panel']);
  assert.deepEqual(Setups.identities([monitor('DP-1')]), ['display']);
});

test('identity drops control characters and is capped', () => {
  const noisy = monitor('DP-1', { make: 'Evil\u0000', model: 'Model\nX\u001b', serial: '' });
  assert.deepEqual(Setups.identities([noisy]), ['Evil ModelX']);
  const long = monitor('DP-1', { make: 'M'.repeat(300), model: 'X' });
  assert.equal(Setups.identities([long])[0].length, 128);
});

test('only identical connected monitors get their port appended', () => {
  assert.deepEqual(Setups.identities([beamer('DP-1'), beamer('HDMI-A-1'), laptop()]),
    ['UNK Univ_HDMI_PCM@DP-1', 'UNK Univ_HDMI_PCM@HDMI-A-1', 'Lenovo Group Limited 0x40A9']);
});

test('a set is the sorted identity list of every connected monitor', () => {
  const desk = [lg('DP-2', { disabled: true }), laptop(), benq('HDMI-A-1', { mirrorOf: '0' })];
  assert.deepEqual(Setups.setOf(desk), ['BNQ BenQ EL2870U V8J01116SL0', 'LG Electronics LG HDR 4K 0x00040421',
    'Lenovo Group Limited 0x40A9']);
  assert.ok(Setups.sameSet(Setups.setOf(desk), Setups.setOf([laptop(), lg('DP-1'), benq('DP-3')])));
  assert.ok(!Setups.sameSet(Setups.setOf(desk), Setups.setOf([laptop(), benq(), beamer('DP-2')])));
  assert.ok(!Setups.sameSet(['a'], ['a', 'b']));
});

test('a generated name lists models left to right and calls the internal panel Laptop', () => {
  const setup = { name: '', monitors: [], outputs: {
    'BNQ BenQ EL2870U V8J01116SL0': { model: 'BNQ BenQ EL2870U', internal: false, x: 0, y: 0 },
    'Lenovo Group Limited 0x40A9': { model: 'Lenovo Group Limited 0x40A9', internal: true, x: 5000, y: 0 },
    'UNK Univ_HDMI_PCM': { model: 'UNK Univ_HDMI_PCM', internal: false, x: 3000, y: 0 },
  } };
  assert.equal(Setups.displayName(setup), 'BNQ BenQ EL2870U + UNK Univ_HDMI_PCM + Laptop');
  assert.equal(Setups.displayName(Object.assign({}, setup, { name: 'Presentation' })), 'Presentation');
});

test('logical size matches the rule Station uses for its layout canvas', () => {
  for (const transform of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const display = { mode: '3840x2160@60.00Hz', scale: 1.25, transform, width: 3840, height: 2160 };
    assert.deepEqual(Setups.logicalSize(display), Model.logicalSize(display));
  }
});

// A kept layout, as finishKeep has it: validated displays and the accepted options.
const deskMonitors = () => [laptop({ x: 8542, y: 2080 }), benq('HDMI-A-1', { x: 2398, y: 1080 }),
  lg('DP-2', { x: 5470, y: 1080 })];
const deskDraft = () => [
  { name: 'eDP-1', mode: '1920x1080@60.01Hz', x: 8542, y: 2080, scale: 1, transform: 0, enabled: true, lane: 1 },
  { name: 'HDMI-A-1', mode: '3840x2160@60.00Hz', x: 2398, y: 1080, scale: 1.25, transform: 0, enabled: true, lane: 3 },
  { name: 'DP-2', mode: '3840x2160@60.00Hz', x: 5470, y: 1080, scale: 1.25, transform: 0, enabled: true, lane: 2,
    bitdepth: 10 },
];
const extend = names => ({ mode: 'extend', singleTarget: '', mirrorSource: '', enabled: names });
const desk = (now = 100) => Setups.fromLayout(deskDraft(), extend(['eDP-1', 'HDMI-A-1', 'DP-2']), deskMonitors(), now);

test('a kept layout becomes a setup keyed by identities, not ports', () => {
  const setup = desk();
  assert.deepEqual(setup.monitors, Setups.setOf(deskMonitors()));
  assert.equal(setup.id, '');
  assert.equal(setup.name, '');
  assert.equal(setup.usedAt, 100);
  assert.equal(setup.mode, 'extend');
  assert.deepEqual(setup.outputs['LG Electronics LG HDR 4K 0x00040421'], { model: 'LG Electronics LG HDR 4K',
    internal: false, mode: '3840x2160@60.00Hz', x: 5470, y: 1080, scale: 1.25, transform: 0, enabled: true,
    bitdepth: 10 });
  assert.equal(setup.outputs['Lenovo Group Limited 0x40A9'].internal, true);
  assert.equal(setup.outputs['BNQ BenQ EL2870U V8J01116SL0'].bitdepth, 8);
});

test('roles and the enabled list are stored by identity', () => {
  const monitors = [laptop(), beamer('HDMI-A-1')];
  const draft = [
    { name: 'eDP-1', mode: '1920x1080@60.01Hz', x: 0, y: 0, scale: 1, transform: 0, enabled: true, lane: 1 },
    { name: 'HDMI-A-1', mode: '1920x1080@60.00Hz', x: 1920, y: 0, scale: 1, transform: 0, enabled: true, lane: 2 },
  ];
  const mirror = Setups.fromLayout(draft, { mode: 'mirror', mirrorSource: 'eDP-1', singleTarget: '',
    enabled: ['eDP-1', 'HDMI-A-1'] }, monitors, 1);
  assert.equal(mirror.mirrorSource, 'Lenovo Group Limited 0x40A9');
  assert.equal(mirror.singleTarget, '');
  const single = Setups.fromLayout(draft, { mode: 'single', singleTarget: 'HDMI-A-1', mirrorSource: '',
    enabled: ['HDMI-A-1'] }, monitors, 1);
  assert.equal(single.singleTarget, 'UNK Univ_HDMI_PCM');
  assert.equal(single.outputs['Lenovo Group Limited 0x40A9'].enabled, false);
});

test('a layout naming a port that is not connected is not a setup', () => {
  assert.equal(Setups.fromLayout(deskDraft(), extend([]), [laptop()], 1), null);
});

test('remember replaces the setup of the same set and keeps its id and name', () => {
  let list = Setups.remember([], desk(100), '');
  assert.equal(list.length, 1);
  assert.equal(list[0].id, '1');
  list = Setups.rename(list, '1', 'Desk');
  const moved = desk(200);
  moved.outputs['Lenovo Group Limited 0x40A9'].x = 0;
  list = Setups.remember(list, moved, '');
  assert.equal(list.length, 1);
  assert.equal(list[0].id, '1');
  assert.equal(list[0].name, 'Desk');
  assert.equal(list[0].usedAt, 200);
  assert.equal(list[0].outputs['Lenovo Group Limited 0x40A9'].x, 0);
});

const roomB = (now = 300) => Setups.fromLayout(
  [{ name: 'eDP-1', mode: '1920x1080@60.01Hz', x: 0, y: 0, scale: 1, transform: 0, enabled: true, lane: 1 },
    { name: 'HDMI-A-1', mode: '1920x1080@60.00Hz', x: 1920, y: 0, scale: 1, transform: 0, enabled: true, lane: 2 }],
  extend(['eDP-1', 'HDMI-A-1']),
  [laptop(), monitor('HDMI-A-1', { description: 'EPS Epson EB 123', make: 'EPS', model: 'Epson EB', serial: '123' })],
  now);

test('a new set gets the next id and a generated name', () => {
  let list = Setups.remember([], desk(100), '');
  list = Setups.remember(list, roomB(), '');
  assert.deepEqual(list.map(s => [s.id, s.name]), [['2', ''], ['1', '']]);
});

test('a setup applied elsewhere is kept as a named copy, the original untouched', () => {
  let list = Setups.rename(Setups.remember([], desk(100), ''), '1', 'Presentation');
  const original = JSON.stringify(list[0]);
  list = Setups.remember(list, roomB(300), '1');
  assert.equal(list.find(s => s.id === '2').name, 'Presentation copy');
  assert.equal(JSON.stringify(list.find(s => s.id === '1')), original);
  const third = Setups.fromLayout([{ name: 'eDP-1', mode: '1920x1080@60.01Hz', x: 0, y: 0, scale: 1, transform: 0,
    enabled: true, lane: 1 }], extend(['eDP-1']), [laptop()], 400);
  list = Setups.remember(list, third, '1');
  assert.equal(list.find(s => s.id === '3').name, 'Presentation copy 2');
});

test('a copy of an unnamed setup gets a generated name, and a known set keeps its own name', () => {
  let list = Setups.remember([], desk(100), '');
  list = Setups.remember(list, roomB(300), '1');
  assert.equal(list.find(s => s.id === '2').name, '');
  list = Setups.rename(list, '2', 'Room B');
  list = Setups.rename(list, '1', 'Presentation');
  list = Setups.remember(list, roomB(500), '1');
  assert.equal(list.find(s => s.id === '2').name, 'Room B');
  assert.equal(list.length, 2);
});

test('a copy name stays within the name limit', () => {
  let list = Setups.rename(Setups.remember([], desk(100), ''), '1', 'N'.repeat(40));
  list = Setups.remember(list, roomB(300), '1');
  const name = list.find(s => s.id === '2').name;
  assert.ok(name.length <= Setups.MAX_NAME);
  assert.ok(name.endsWith(' copy'));
});

test('rename cleans the name and an empty name means generated', () => {
  let list = Setups.remember([], desk(100), '');
  list = Setups.rename(list, '1', '  Desk\u0007 at home  ');
  assert.equal(list[0].name, 'Desk at home');
  list = Setups.rename(list, '1', 'x'.repeat(80));
  assert.equal(list[0].name.length, 40);
  list = Setups.rename(list, '1', '   ');
  assert.equal(list[0].name, '');
  assert.deepEqual(Setups.rename(list, '9', 'Nope'), list);
});

test('remove deletes one setup by id', () => {
  let list = Setups.remember(Setups.remember([], desk(100), ''), roomB(), '');
  list = Setups.remove(list, '1');
  assert.deepEqual(list.map(s => s.id), ['2']);
});

test('normalize drops malformed setups, keeps the newest per set and caps the list', () => {
  const good = Setups.remember([], desk(100), '')[0];
  const broken = [null, 7, {}, Object.assign({}, good, { monitors: 'x' }),
    Object.assign({}, good, { mode: 'sideways' }),
    Object.assign({}, good, { outputs: { a: { mode: 'huge' } } }),
    Object.assign({}, good, { singleTarget: 'not in the set' })];
  assert.deepEqual(Setups.normalize(broken), []);
  const older = Object.assign({}, good, { id: '4', usedAt: 50, name: 'Old' });
  const newer = Object.assign({}, good, { id: '5', usedAt: 150, name: 'New' });
  assert.deepEqual(Setups.normalize([older, newer]).map(s => s.name), ['New']);
  const many = [];
  for (let i = 0; i < 40; i++) many.push(Object.assign({}, good, { id: String(i + 1), usedAt: i,
    monitors: ['M' + i], outputs: { ['M' + i]: good.outputs['Lenovo Group Limited 0x40A9'] },
    singleTarget: '', mirrorSource: '' }));
  const capped = Setups.normalize(many);
  assert.equal(capped.length, 32);
  assert.equal(capped[0].usedAt, 39);
  const unnumbered = Setups.normalize([Object.assign({}, good, { id: 'x' })]);
  assert.equal(unnumbered[0].id, '1');
});

// Resolution onto the current ports.
const deskLanes = { 'eDP-1': 1, 'DP-2': 2, 'HDMI-A-1': 3 };
const pick = (draft, name) => draft.find(d => d.name === name);

test('a setup resolves onto the current ports with the fields of the Station draft', () => {
  const layout = Setups.toLayout(desk(), deskMonitors(), deskLanes, '');
  assert.deepEqual(layout.options, { mode: 'extend', singleTarget: '', mirrorSource: '',
    enabled: ['eDP-1', 'HDMI-A-1', 'DP-2'] });
  const lgEntry = pick(layout.draft, 'DP-2');
  assert.deepEqual(Object.keys(lgEntry).sort(), ['availableModes', 'bitdepth', 'description', 'enabled', 'height',
    'lane', 'mode', 'name', 'refreshRate', 'scale', 'transform', 'width', 'x', 'y']);
  assert.equal(lgEntry.mode, '3840x2160@60.00Hz');
  assert.equal(lgEntry.x, 5470);
  assert.equal(lgEntry.scale, 1.25);
  assert.equal(lgEntry.bitdepth, 10);
  assert.equal(lgEntry.lane, 2);
  assert.equal(pick(layout.draft, 'eDP-1').mode, '1920x1080@60.01Hz');
});

test('a setup follows its monitors to other ports', () => {
  const presentationMonitors = [laptop(), benq('HDMI-A-1'), beamer('DP-2')];
  const presentation = Setups.fromLayout([
    { name: 'eDP-1', mode: '1920x1080@60.01Hz', x: 3050, y: 864, scale: 1, transform: 0, enabled: true, lane: 1 },
    { name: 'HDMI-A-1', mode: '3840x2160@60.00Hz', x: 4992, y: 0, scale: 1.25, transform: 0, enabled: true, lane: 3 },
    { name: 'DP-2', mode: '1920x1080@60.00Hz', x: 3072, y: -216, scale: 1, transform: 0, enabled: true, lane: 2 },
  ], extend(['eDP-1', 'HDMI-A-1', 'DP-2']), presentationMonitors, 1);
  // The beamer now hangs on HDMI-A-1 and the BenQ on DP-2.
  const swapped = [laptop(), beamer('HDMI-A-1'), benq('DP-2')];
  const layout = Setups.toLayout(presentation, swapped, { 'eDP-1': 1, 'HDMI-A-1': 2, 'DP-2': 3 }, '');
  assert.deepEqual([pick(layout.draft, 'HDMI-A-1').x, pick(layout.draft, 'HDMI-A-1').y], [3072, -216]);
  assert.equal(pick(layout.draft, 'HDMI-A-1').mode, '1920x1080@60.00Hz');
  assert.deepEqual([pick(layout.draft, 'DP-2').x, pick(layout.draft, 'DP-2').scale], [4992, 1.25]);
  assert.equal(pick(layout.draft, 'HDMI-A-1').lane, 2);
});

test('a setup does not resolve onto another set or an unmanaged monitor', () => {
  assert.equal(Setups.toLayout(desk(), [laptop(), benq()], deskLanes, ''), null);
  assert.equal(Setups.toLayout(desk(), deskMonitors(), { 'eDP-1': 1, 'DP-2': 2 }, ''), null);
  assert.equal(Setups.toLayout(null, deskMonitors(), deskLanes, ''), null);
});

test('a missing mode falls back to the same resolution, then to the current mode', () => {
  const setup = desk();
  setup.outputs['BNQ BenQ EL2870U V8J01116SL0'].mode = '3840x2160@59.94Hz';
  setup.outputs['LG Electronics LG HDR 4K 0x00040421'].mode = '2560x1440@60.00Hz';
  setup.outputs['LG Electronics LG HDR 4K 0x00040421'].scale = 1.6;
  const monitors = [laptop({ x: 8542, y: 2080 }), benq('HDMI-A-1', { x: 2398, y: 1080 }),
    lg('DP-2', { x: 5470, y: 1080, scale: 1.5 })];
  const layout = Setups.toLayout(setup, monitors, deskLanes, '');
  assert.equal(pick(layout.draft, 'HDMI-A-1').mode, '3840x2160@60.00Hz');
  assert.equal(pick(layout.draft, 'HDMI-A-1').scale, 1.25, 'the resolution is kept, so the scale is too');
  assert.equal(pick(layout.draft, 'DP-2').mode, '3840x2160@60.00Hz');
  assert.equal(pick(layout.draft, 'DP-2').scale, 1.5, 'another resolution takes the current scale');
});

test("Omarchy's internal-disable flag turns the flagged output off and moves its roles", () => {
  const extendLayout = Setups.toLayout(desk(), deskMonitors(), deskLanes, 'eDP-1');
  assert.equal(pick(extendLayout.draft, 'eDP-1').enabled, false);
  assert.deepEqual(extendLayout.options.enabled, ['HDMI-A-1', 'DP-2']);
  const mirror = Object.assign(desk(), { mode: 'mirror', mirrorSource: 'Lenovo Group Limited 0x40A9' });
  assert.equal(Setups.toLayout(mirror, deskMonitors(), deskLanes, 'eDP-1').options.mirrorSource, 'HDMI-A-1',
    'the leftmost enabled output takes the role');
  const single = Object.assign(desk(), { mode: 'single', singleTarget: 'Lenovo Group Limited 0x40A9' });
  assert.equal(Setups.toLayout(single, deskMonitors(), deskLanes, 'eDP-1').options.singleTarget, 'HDMI-A-1');
  const alone = Setups.fromLayout([{ name: 'eDP-1', mode: '1920x1080@60.01Hz', x: 0, y: 0, scale: 1, transform: 0,
    enabled: true, lane: 1 }], extend(['eDP-1']), [laptop()], 1);
  assert.equal(Setups.toLayout(alone, [laptop()], { 'eDP-1': 1 }, 'eDP-1'), null, 'never zero outputs');
});

test('an Extend layout that would overlap is packed left to right', () => {
  const setup = desk();
  // The LG falls back to a 4K mode at its current scale 1, wider than the saved 1080p.
  setup.outputs['LG Electronics LG HDR 4K 0x00040421'] = Object.assign({},
    setup.outputs['LG Electronics LG HDR 4K 0x00040421'], { mode: '1920x1080@75.00Hz', x: 5470, y: 1080, scale: 1 });
  const monitors = [laptop({ x: 8542, y: 2080 }), benq('HDMI-A-1'),
    lg('DP-2', { availableModes: ['3840x2160@60.00Hz'], scale: 1 })];
  setup.outputs['Lenovo Group Limited 0x40A9'].x = 7000;
  const layout = Setups.toLayout(setup, monitors, deskLanes, '');
  const rects = layout.draft.map(d => Object.assign({ x: d.x, y: d.y }, Model.logicalSize(d)));
  assert.equal(Model.layoutOverlaps(layout.draft).length, 0);
  assert.deepEqual(layout.draft.slice().sort((a, b) => a.x - b.x).map(d => d.name), ['HDMI-A-1', 'DP-2', 'eDP-1']);
  assert.ok(rects.every(r => Number.isInteger(r.x) && Number.isInteger(r.y)));
});

// Applying a setup to other monitors.
const epson = (name = 'HDMI-A-1') => monitor(name, { description: 'EPS Epson EB 123', make: 'EPS', model: 'Epson EB',
  serial: '123', availableModes: ['1920x1200@60.00Hz', '1920x1080@60.00Hz'] });
const presentation = () => Setups.fromLayout([
  { name: 'eDP-1', mode: '1920x1080@60.01Hz', x: 3050, y: 864, scale: 1, transform: 0, enabled: true, lane: 1 },
  { name: 'HDMI-A-1', mode: '3840x2160@60.00Hz', x: 4992, y: 0, scale: 1.25, transform: 0, enabled: true, lane: 3 },
  { name: 'DP-2', mode: '1920x1080@60.00Hz', x: 3072, y: -216, scale: 1, transform: 0, enabled: true, lane: 2,
    bitdepth: 10 },
], extend(['eDP-1', 'HDMI-A-1', 'DP-2']), [laptop(), benq('HDMI-A-1'), beamer('DP-2')], 1);

test('mapLayout pairs the same monitor first, then the internal panel, then the same model', () => {
  const layout = Setups.mapLayout(presentation(), [laptop(), beamer('HDMI-A-1')], { 'eDP-1': 1, 'HDMI-A-1': 2 });
  assert.deepEqual([pick(layout.draft, 'eDP-1').x, pick(layout.draft, 'eDP-1').y], [3050, 864]);
  assert.deepEqual([pick(layout.draft, 'HDMI-A-1').x, pick(layout.draft, 'HDMI-A-1').y], [3072, -216]);
  assert.equal(pick(layout.draft, 'HDMI-A-1').bitdepth, 10, 'the identical monitor keeps its bit depth');
  const otherLaptop = monitor('eDP-1', { description: 'BOE 0x0BCA', make: 'BOE', model: '0x0BCA' });
  const sameModel = beamer('DP-1', { serial: 'S1', description: 'UNK Univ_HDMI_PCM S1' });
  assert.notEqual(Setups.identities([sameModel])[0], 'UNK Univ_HDMI_PCM');
  const viaModel = Setups.mapLayout(presentation(), [otherLaptop, sameModel], { 'eDP-1': 1, 'DP-1': 2 });
  assert.deepEqual([pick(viaModel.draft, 'eDP-1').x, pick(viaModel.draft, 'DP-1').x], [3050, 3072]);
});

test('mapLayout pairs the rest by saved position and lane, and drops saved outputs without a partner', () => {
  const layout = Setups.mapLayout(presentation(), [laptop(), epson('HDMI-A-1')], { 'eDP-1': 1, 'HDMI-A-1': 2 });
  assert.equal(layout.draft.length, 2);
  const beamerSpot = pick(layout.draft, 'HDMI-A-1');
  assert.deepEqual([beamerSpot.x, beamerSpot.y, beamerSpot.mode], [3072, -216, '1920x1080@60.00Hz'],
    'the leftmost saved output (the beamer) goes to the first remaining monitor');
  assert.equal(beamerSpot.bitdepth, 8, 'bit depth carries over only for the identical monitor');
  assert.deepEqual(layout.options.enabled, ['eDP-1', 'HDMI-A-1']);
});

test('mapLayout places monitors without a partner right of the layout', () => {
  const twoSaved = Setups.fromLayout([
    { name: 'eDP-1', mode: '1920x1080@60.01Hz', x: 0, y: 0, scale: 1, transform: 0, enabled: true, lane: 1 },
    { name: 'DP-2', mode: '1920x1080@60.00Hz', x: 1920, y: 0, scale: 1, transform: 0, enabled: true, lane: 2 },
  ], extend(['eDP-1', 'DP-2']), [laptop(), beamer('DP-2')], 1);
  const monitors = [laptop(), beamer('DP-2'), epson('HDMI-A-1')];
  const layout = Setups.mapLayout(twoSaved, monitors, { 'eDP-1': 1, 'DP-2': 2, 'HDMI-A-1': 3 });
  const extra = pick(layout.draft, 'HDMI-A-1');
  assert.deepEqual([extra.x, extra.y, extra.enabled, extra.mode], [3840, 0, true, '1920x1080@60.00Hz']);
  const single = Setups.mapLayout(Object.assign({}, twoSaved, { mode: 'single', singleTarget: 'UNK Univ_HDMI_PCM' }),
    monitors, { 'eDP-1': 1, 'DP-2': 2, 'HDMI-A-1': 3 });
  assert.equal(pick(single.draft, 'HDMI-A-1').enabled, false);
  assert.equal(single.options.singleTarget, 'DP-2');
});

test('mapLayout gives a role without a partner to the internal panel', () => {
  const mirrored = Object.assign(presentation(), { mode: 'mirror', mirrorSource: 'BNQ BenQ EL2870U V8J01116SL0' });
  const layout = Setups.mapLayout(mirrored, [beamer('HDMI-A-1'), laptop()], { 'eDP-1': 1, 'HDMI-A-1': 2 });
  assert.equal(layout.options.mirrorSource, 'eDP-1');
});

// Is the runtime already in this layout?
const runtimeOf = (layout, monitors) => monitors.map((m, id) => {
  const d = pick(layout.draft, m.name);
  const mode = Setups.parseMode(d.mode);
  return Object.assign({}, m, { id, x: d.x, y: d.y, scale: d.scale, transform: d.transform, width: mode.width,
    height: mode.height, refreshRate: mode.refresh, disabled: !d.enabled, mirrorOf: 'none' });
});

test('differs is false when the runtime already matches the layout', () => {
  const layout = Setups.toLayout(desk(), deskMonitors(), deskLanes, '');
  const runtime = runtimeOf(layout, deskMonitors());
  runtime[0].refreshRate = 60.0099;
  assert.equal(Setups.differs(layout.draft, layout.options, runtime), false);
});

test('differs sees state, mirror and geometry changes of active outputs', () => {
  const layout = Setups.toLayout(desk(), deskMonitors(), deskLanes, '');
  const moved = runtimeOf(layout, deskMonitors());
  moved[1].x += 10;
  assert.equal(Setups.differs(layout.draft, layout.options, moved), true);
  const off = runtimeOf(layout, deskMonitors());
  off[0].disabled = true;
  assert.equal(Setups.differs(layout.draft, layout.options, off), true);
  const scaled = runtimeOf(layout, deskMonitors());
  scaled[2].scale = 1.5;
  assert.equal(Setups.differs(layout.draft, layout.options, scaled), true);
  const mirroring = runtimeOf(layout, deskMonitors());
  mirroring[2].mirrorOf = '0';
  assert.equal(Setups.differs(layout.draft, layout.options, mirroring), true);
});

test('differs ignores the geometry Hyprland reports for disabled outputs and mirror sinks', () => {
  const flagged = Setups.toLayout(desk(), deskMonitors(), deskLanes, 'eDP-1');
  const runtime = runtimeOf(flagged, deskMonitors());
  runtime[0].x = 0; runtime[0].scale = 2;
  assert.equal(Setups.differs(flagged.draft, flagged.options, runtime), false);
  const mirror = Setups.toLayout(Object.assign(desk(), { mode: 'mirror', mirrorSource: 'Lenovo Group Limited 0x40A9' }),
    deskMonitors(), deskLanes, '');
  const mirrored = runtimeOf(mirror, deskMonitors()).map(m => m.name === 'eDP-1' ? m
    : Object.assign(m, { mirrorOf: '0', x: 8542, y: 2080, scale: 1 }));
  assert.equal(Setups.differs(mirror.draft, mirror.options, mirrored), false);
});

// Stored setups and the switch toggle.
const Store = require('../../lib/platform/Store.js');

test('config defaults switch setups on and hold no setups', () => {
  const defaults = Store.configDefaults();
  assert.equal(defaults.autoSwitchSetups, true);
  assert.deepEqual(defaults.displaySetups, []);
  assert.equal(Store.CONFIG_VERSION, 11, 'the keys are additive: no migration');
});

test('loadConfig guarantees the shape of the setup keys and keeps their content', () => {
  const loaded = Store.loadConfig({ autoSwitchSetups: false, displaySetups: [{ id: '1' }] });
  assert.equal(loaded.autoSwitchSetups, false);
  assert.deepEqual(loaded.displaySetups, [{ id: '1' }], 'SetupController normalizes the content');
  const broken = Store.loadConfig({ autoSwitchSetups: 'yes', displaySetups: {} });
  assert.equal(broken.autoSwitchSetups, true);
  assert.deepEqual(broken.displaySetups, []);
  const older = Store.loadConfig({ version: 11, mode: 'extend', lanes: { a: 1 } });
  assert.equal(older.autoSwitchSetups, true);
  assert.deepEqual(older.displaySetups, []);
  assert.deepEqual(older.lanes, { a: 1 });
});

test('state remembers the last decided set as a list of identities', () => {
  assert.equal(Store.stateDefaults().lastDecidedSet, null);
  assert.deepEqual(Store.loadState({ lastDecidedSet: ['a', 'b'] }).lastDecidedSet, ['a', 'b']);
  assert.equal(Store.loadState({ lastDecidedSet: 'a' }).lastDecidedSet, null);
  assert.equal(Store.loadState({ lastDecidedSet: ['a', 1] }).lastDecidedSet, null);
  assert.equal(Store.loadState({}).lastDecidedSet, null);
});
