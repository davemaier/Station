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
