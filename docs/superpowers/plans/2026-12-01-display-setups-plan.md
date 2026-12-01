<!-- summary: Implementation plan for display setups: tasks in test-first order, files, tests, commits, switching the installed plugin and the hardware test. -->
# Display setups: implementation plan (2026-12-01)

Design: [display setups](../specs/2026-12-01-display-setups-design.md).

## Ground rules

- Work in `~/coding/station` on `display-setups`. The installed plugin stays untouched
  until [task 11](#task-11-switch-the-installed-plugin-ask-first).
- Test first: write the failing test, watch it fail, implement, watch it pass.
- Before each commit: focused tests, then `python3 test/run.py all`. Stage only the
  task's files, inspect the staged diff, update the documents for that behavior in the
  same commit, run `python3 docs/find.py --index`.
- Baseline: `python3 test/run.py` passes 5 of 5 groups. Record a `test/run.py all`
  baseline before task 1.
- Decided while planning: Station's JS libraries import nothing, so `Setups.js` stands
  alone (its own mode parsing and logical size, with a test that its size matches
  `Model.logicalSize`). `Store.loadConfig` only guarantees shape; `Setups.normalize`
  runs in `SetupController` on read and before each write. `CONFIG_VERSION` stays 11:
  the keys are additive. The fork's version is `4.5.3-setups.1`.

## Task 1: Identity and sets

Files: `lib/displays/Setups.js` (new, shaped like `Model.js` with a `module.exports`
footer), `test/unit/display-setups.test.cjs` (new), `docs/contracts/setups.md` (new:
summary, `code: lib/displays/Setups.js lib/displays/SetupController.qml`, Identity
section), `docs/contracts.md` index.

Tests: description when a serial exists; make and model without one, so `Univ_HDMI_PCM`
on DP-2 and on HDMI-A-1 is one identity; description, then `display` as fallbacks;
control characters removed, 128 cap; `@connector` only for duplicates; `setOf` sorted,
disabled and mirrored monitors included; `sameSet`; `displayName` with `Laptop`.

Commit: `feat(setups): identify monitors and sets by EDID, not port`.

## Task 2: Records

Functions: `fromLayout`, `remember`, `rename`, `remove`, `normalize`.

Tests: ports become identities, roles included; every stored field; `remember` replaces
the same set keeping `id` and `name`; copy names `<source> copy`, `copy 2`; generated
name for an unnamed source; `id` is max plus one; `rename` trims, strips, caps at 40,
empty means generated; `normalize` drops malformed entries, keeps the newest per set,
caps at 32 by `usedAt`. Commit: `feat(setups): remember, copy, rename, normalize`.

## Task 3: Resolution and comparison

Functions: entry builder (the fields `syncDisplayDraft` yields), mode rule, scale rule,
packing, `toLayout(setup, monitors, lanes, offOutput)`, `mapLayout`, `differs`.

Tests: exact round trip; the beamer moved to HDMI-A-1 resolves to the new port; lanes
come from the argument; mode falls back to the same resolution at the nearest refresh,
then the current mode; scale kept only with the resolution; `offOutput` turns the
internal output off and moves Single or Mirror roles to the leftmost enabled output,
or returns nothing when no output remains; overlap packing; `mapLayout` pairing order,
dropped saved outputs, unpaired monitors per mode, bit depth only for identical
identities; `differs` false on an identical runtime, true on a state change, blind to
geometry of disabled outputs and mirror sinks, refresh tolerance 0.5 Hz.
Commit: `feat(setups): resolve setups onto current ports`.

## Task 4: Stored state and settings

Files: `lib/platform/Store.js` (defaults `autoSwitchSetups: true`, `displaySetups: []`,
`lastDecidedSet: null` in state; shape checks), `Service.qml` (`setSetting` accepts a
boolean `autoSwitchSetups`). Tests in `display-setups.test.cjs`: defaults, malformed
values, an old config without the keys, `setSetting`. Commit:
`feat(setups): store setups and the switch toggle`.

## Task 5: DisplayController hooks

Files: `lib/displays/DisplayController.qml`, `test/unit/display-setups-transaction.test.cjs`
(new, on `test/helpers/display-transaction.cjs`), `docs/contracts/displays.md`
(#preview, #keep, #internal-monitor-off-flag; it is 9.4 KB of 12.5).

Changes: ports `previewReady` and `layoutKept` (null by default); `previewSetupLayout`;
`previewReady()` as the last statement of the token callback in `finishPreviewApply`;
`keepSetupPreview()` with write kind `setup`; `finishKeep` sends `setup` failures down
the preview branch and calls `layoutKept` right after capturing the kept displays and
options, before `refresh`.

Tests: `busy` when the draft is not editable; draft restored when no preview starts;
`previewReady` once, after the countdown restart, never on `failPreview`, abort or
token failure; the flag is never cleared for `setup`; a `setup` failure reloads;
`layoutKept` runs while the state is still `applyingLayout`.
Commit: `feat(displays): hooks for staged setup switches`.

## Task 6: SetupController

Files: `lib/displays/SetupController.qml` (new), `test/helpers/runtime-source.cjs`
(`displays/SetupController` in `owners`), the harness adapter, the transaction test.

Interface: properties `monitors`, `lanes`, `setups`, `autoSwitch`, `eligible`,
`offOutput`, `lastDecidedSet`; ports `saveSetups`, `saveLastDecidedSet`,
`previewSetup`, `keepSetup`, `notify`; functions `setupEvaluate`, `setupSettled`,
`setupPreviewReady`, `setupLayoutKept`, `setupIdle`, `setupStart`, `setupApply`,
`setupRename`, `setupDelete`; timer `setupSettle` (1.5 s); status `{ currentId,
message }`.

Tests, one per spec rule: Keep remembers; settle debounce; replug within 1.5 s decides
nothing; no switch while not eligible, then one when eligible; one decision per set;
restart on the same set and start after a found token do not switch; first start
seeds; a staged switch keeps only on `previewReady` and evacuates like a preview; the
panel wanted at `previewReady` keeps the countdown; flag resolution; failure notifies;
Apply plus Keep makes a copy; Revert clears the source.
Commit: `feat(setups): switch and apply setups`.

## Task 7: Service wiring

`Service.qml`: instantiate the controller; `eligible` is the toggle, state `idle`, no
pending migration or phase, no removal grace, panel not wanted; forward the two
DisplayController ports; call `setupEvaluate` on state, panel, grace and monitor
changes; call `setupStart(displayController.previewFound)` in `maybeStart`'s refresh
callback after `applyRuntime`; `notify` runs `["notify-send", "--", "Station", text]`;
public `applySetup`, `renameSetup`, `deleteSetup`, `setupStatus`. Test: a
`monitoradded` with a new set switches after the settle time through `handleEvent`.
Commit: `feat(setups): wire setups into the service`.

## Task 8: Bridge

`ServiceContract.js` (snapshot `setupStatus`; three actions), `BarServiceProxy.qml`,
`test/unit/panel-bridge.test.cjs`, `test/unit/consumer-contract.test.cjs`.
Commit: `feat(panel): expose setups over the bridge`.

## Task 9: Panel

Read first: `design-system`, `design/components`,
`design/layouts#shared-control-panel-rows`. `SettingsTab.qml`: a group with a
`PlainToggleRow` and one row per setup (name or inline field, `current` marker, Apply,
Rename, Delete with in-row confirmation), `nameEditorFocused`, follow-up actions kept
outside delegates. `StationPanel.qml`: `settingsTabPort` gains the actions and
`setupStatus`; `keyCatcher.blocked` binds to `nameEditorFocused`; focus returns after
Enter or Escape. `PanelSession.qml`: opening waits while `previewBusy`. Checks:
`test/lint/compile-qml.py`, theme tokens, `test/qml/panel-session.py` with a deferred
open case, a look with `omarchy agent look plugin` after task 11.
Commit: `feat(panel): display setups in Settings`.

## Task 10: Documents and version

Complete `docs/contracts/setups.md`; rows in `architecture#owners` and
`contracts#system-authority`; a short entry in `docs/decisions.md` (10.9 KB of 12.5);
`CHANGELOG.md` heading `# 4.5.3-setups.1: Display setups`; `manifest.json` version.
Then `python3 docs/find.py --index` and `python3 test/run.py all`.
Commit: `docs(setups): contract, decision and release notes`.

## Task 11: Switch the installed plugin (ask first)

1. Back up `~/.config/hypr/monitors.lua`, `~/.local/state/omarchy/monitors/settings`,
   `~/.config/omarchy/station/config.json` and `~/.local/state/omarchy/station/state.json`
   to `~/coding/station-backups/2026-12-01/`.
2. Move `~/.config/omarchy/plugins/yakumy.station` to `~/coding/station-installed-4.5.3`.
3. Link `~/.config/omarchy/plugins/yakumy.station` to `~/coding/station`, then
   `omarchy restart shell`.
4. Check `omarchy-shell yakumy.station status`, one seeded setup in `config.json`, and
   `lastDecidedSet` in `state.json`.

Rollback: remove the link, move the folder back, restore the backups if needed,
`omarchy restart shell`.

## Task 12: Hardware test with the user (ask first)

The five spec scenarios, plus each notification. Results are tagged `[LIVE]`; a failure
becomes a failing test first, then a fix.

## Maintenance

`omarchy plugin update` cannot update this checkout. For upstream changes: in
`~/coding/station`, `git fetch origin`, `git rebase origin/main`,
`python3 test/run.py all`, `omarchy restart shell`.
