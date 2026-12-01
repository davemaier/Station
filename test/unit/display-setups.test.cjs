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
