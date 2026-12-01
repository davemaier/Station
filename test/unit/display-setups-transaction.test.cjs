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
