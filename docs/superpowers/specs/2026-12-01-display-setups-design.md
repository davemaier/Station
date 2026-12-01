<!-- summary: Design for display setups: remember a layout per set of connected monitors, switch automatically, apply one by hand elsewhere and keep a copy. -->
# Display setups (design, 2026-12-01)

## Problem

Station saves one layout, with rules that name ports. A beamer on the LG's port (DP-2)
leaves its settings there, so the LG comes back wrong. Omarchy's per-monitor file keeps
one position per monitor, which a presentation arrangement overwrites too. Positions
only make sense for a whole set of monitors: remember one layout per set.

## Goals

- Remember a layout per set of connected monitors, matched by what the monitors are,
  not by port. A beamer on DP-1, DP-2 or HDMI-A-1 is the same monitor.
- Switch to it automatically when the set changes.
- Apply any setup by hand to a different set (another room). Keep then saves a copy
  for that set; the original never changes.
- List, rename, delete and apply setups in the Settings tab. Turn switching off.

Non-goals: several setups per set, bars, workspaces, Color Match or wallpaper per
setup, sets of more than four monitors (Station's limit).

## Identity and set

`setupIdentity(monitor)`: the description (make, model, serial) when the serial is not
empty; otherwise make and model; otherwise the description; otherwise `display`. Never
the port. Control characters are removed; capped at 128 characters. When two connected
monitors share an identity, both get `@<connector>`. The laptop panel and the beamer
(`Univ_HDMI_PCM`, empty serial) are port-free. The **set** is the sorted identity list
of every connected monitor, disabled and mirrored ones included.
`Model.connectedIdentity` is unchanged, so lanes, Color Match and wallpaper keep their
keys.

## Stored data

`config.json` gains `autoSwitchSetups` (default `true`, set through `setSetting`) and
`displaySetups`. `Store.loadConfig` runs `Setups.normalize`: drop malformed entries,
keep the newest per set, cap at 32. Older Station versions keep unknown keys.

```json
{ "id": "3", "name": "", "monitors": ["BNQ BenQ EL2870U V8J01116SL0", "..."],
  "usedAt": 1796137485000, "mode": "extend", "singleTarget": "", "mirrorSource": "",
  "outputs": { "BNQ BenQ EL2870U V8J01116SL0": { "model": "BNQ BenQ EL2870U",
    "internal": false, "mode": "3840x2160@60.00Hz", "x": 2398, "y": 1080,
    "scale": 1.25, "transform": 0, "enabled": true, "bitdepth": 8 } } }
```

`id` is the largest numeric id plus one, as a string. `singleTarget` and `mirrorSource`
hold identities. An empty `name` means generated: models joined with ` + `, the internal
panel as `Laptop`. A user name is trimmed, stripped of control characters, capped at 40.
`state.json` gains `lastDecidedSet`. Identities and names never enter Lua or a shell
string; notifications use argv `["notify-send", "--", "Station", text]`.

## Units

- **`lib/displays/Setups.js`**, pure and Node-testable: `identities`, `setOf`,
  `sameSet`, `fromLayout(draft, options, monitors, now)`, `toLayout(setup, monitors,
  lanes, offOutput)`, `mapLayout(setup, monitors, lanes)`, `differs(draft, options,
  monitors)`,
  `remember(list, setup, sourceId)`, `rename`, `remove`, `displayName`, `normalize`.
  `toLayout` and `mapLayout` share one entry builder that yields the fields
  `syncDisplayDraft` yields (`availableModes`, `description`, size, `lane`, ...) and
  one mode rule: the saved mode when offered, else the same resolution at the nearest
  refresh, else the current mode. The saved scale is kept only when the resolution is
  kept; otherwise the current scale. Both end with one packing step: if the result
  overlaps, outputs are packed left to right in x order, top-aligned.
- **`lib/displays/SetupController.qml`**: settle timer, last decided set, pending
  source, switch in progress. Gets data and finite ports, never the Service. Its
  functions carry a `setup` prefix, because `test/helpers/runtime-source.cjs` flattens
  owners into one context.
- **`DisplayController.qml`**: `previewSetupLayout(draft, options)` returns `busy`
  unless `draftEditable`, sets `displayDraft`, `draftMode`, `draftSingleTarget` and
  `draftMirrorSource`, calls `previewLayout`, and restores with `syncDisplayDraft` when
  that does not return `started`. A new port `previewReady()` is called only from the
  token-renewal success callback in `finishPreviewApply`, where `previewBusy` and
  `migrationPending` are false. It is that callback's last statement, after
  `previewCountdown.restart()`. `keepSetupPreview()` is `keepPreview` with write kind
  `setup`, which never clears Omarchy's internal-disable flag; resolving the flagged
  output off keeps `stagePreviewApply` from parking it (see
  [Automatic switching](#automatic-switching)). `finishKeep` treats its failure like a
  preview failure. `finishKeep` calls the port `layoutKept(displays, options)`
  synchronously in its success branch, before `refresh`.
- **Service**: instantiates the controller and forwards state, `panelWanted`, removal
  grace and monitor snapshots; `setSetting` accepts `autoSwitchSetups`.
- **Bridge**: `ServiceContract.js`, `BarServiceProxy.qml`, bridge tests: actions
  `applySetup(id)`, `renameSetup(id, name)`, `deleteSetup(id)`; snapshot `setupStatus`
  (`currentId`, `message`).
- **`StationPanel.qml`**: `settingsTabPort` gains those actions and `setupStatus`;
  `keyCatcher.blocked` binds to the Settings tab's `nameEditorFocused`, which mirrors
  the rename field's `activeFocus`. Enter and Escape return focus to `keyCatcher`.
- **`SettingsTab.qml`**: see [Interface](#interface).

## Remembering

`layoutKept` records the kept layout for the current set with `remember`, using the
monitor snapshot at that moment. It records nothing when the set changed since the
operation began or has more than four monitors.

- A setup for this set exists: replace its layout, keep `id` and `name`.
- None exists and a source is pending: add `<source> copy` (`copy 2`, ...) when the
  source has a user name, else a generated name.
- Otherwise add one with a generated name.

`usedAt` is set on every record. A failed Keep records nothing.

## Automatic switching

Decisions follow the set, not events: Station ignores monitor events while previewing
or applying, and its own transactions cause events.

1. Whenever the service is eligible (toggle on, state `idle`, no migration or removal
   grace, panel not wanted) and the current set differs from `lastDecidedSet`, a 1.5 s
   settle timer starts; a change of set restarts it.
2. When it fires, the service is still eligible and the set still differs from
   `lastDecidedSet` (an unplug and replug within 1.5 s decides nothing): store the set
   as `lastDecidedSet`. With more than four monitors or no setup for it, stop. Resolve
   it with `toLayout`. Omarchy's internal-disable flag wins: when a recognized flag is
   present, the flagged output is resolved off and roles on it fall back to the
   leftmost enabled output; if none remains, stop. If `differs` is false, stop.
3. Apply through the preview path: `previewSetupLayout`, then, when `previewReady`
   arrives during this switch and the panel is not wanted, `keepSetupPreview` through
   `Qt.callLater`. This keeps survivor enabling and focus, window migration,
   evacuation, expected events and the watchdog, which covers the switch until Keep.
   The 12-second confirmation is skipped. With the panel wanted at `previewReady`, the
   switch ends silently and the countdown that just started runs as usual.
   `PanelSession.qml` defers opening the panel while `previewBusy` is true, as
   `tryRestorePanel` does; a manual preview starts with the panel open, so it is
   unaffected.
4. Success (`layoutKept`): notify `Switched to <name>`. A return to `idle` without it:
   notify `Could not switch to <name>. The previous layout is still active.`

`differs` compares enabled state and mirror source for every output, and mode, position,
scale and rotation only for enabled outputs that are not mirror sinks, because the
compositor does not report their own geometry. A set is decided once, so personal rules
or the internal-disable flag that override part of a setup cannot cause a loop.

At start, after `maybeStart`: with no `lastDecidedSet`, store the current set as
decided and record the current layout when no setup exists for it. When start found a
preview token (crash recovery, whose reload cannot be awaited), store the current set
as decided and do not switch. A shell restart on the same set changes nothing; a login
on another set switches.

## Applying by hand

`applySetup(id)` requires `idle` and an editable draft, and works on every row. Same
set: `toLayout`. Other set: `mapLayout` pairs saved outputs with connected monitors:

1. identical identity;
2. internal with internal (`eDP`, `LVDS`, `DSI`);
3. same `model`;
4. the rest: saved outputs by x then y, connected monitors by lane then connector.

A paired monitor takes the saved position, rotation and enabled flag, mode and scale by
the shared rule. Bit depth carries over only for identical identities. A missing mirror
source or single target falls to the internal monitor, else the leftmost enabled one.
Unpaired saved outputs are dropped. Unpaired connected monitors keep their current mode;
they are enabled in Extend, mirror the source in Mirror, and are disabled in Single.
Enabled ones go right of the layout, top-aligned, then snapped. The shared packing step
follows.

The result opens the normal preview with the 12-second Keep/Revert countdown, and stays
editable. The source stays pending until `layoutKept` consumes it; any return to `idle`
without it (Revert, timeout, cancellation) clears it.

## Interface

Settings tab, group **Display setups**, in the existing compact hairline rows:

- Toggle **Switch display setups automatically**, default on.
- One row per setup, most recently used first: name, a `current` marker, **Apply**,
  **Rename** (inline field: Enter saves, Escape cancels; the key catcher is blocked
  while it has focus), **Delete** with an in-row confirmation.

The Displays tab does not change: its drawer collapses in portrait and its message slot
holds the countdown.

## Errors and edge cases

- Generic EDIDs shared by different rooms count as one monitor; the mode rule keeps the
  result valid.
- Deleting the current setup changes nothing now; the next Keep records it again.
- Turning the toggle off stops the settle timer.
- A port answering anything but `started` leaves the layout untouched and sets
  `setupStatus.message`.

## Testing

- `test/unit/display-setups.test.cjs` for `Setups.js`: identities (beamer on DP-2 and
  HDMI-A-1, two identical serial-less monitors), sets, round trips, `differs` with
  disabled and mirrored outputs, remember and copy naming, mapping order, mode and
  scale rule, overlap packing, role fallback, normalize.
- Through `test/helpers/display-transaction.cjs` (with `SetupController` added to
  `runtime-source.cjs`): Keep remembers; settle debounce; no switch while the panel is
  wanted or a preview runs; a set is decided once; replug within the settle time
  decides nothing; restart on the same set or after a found token does not switch; a
  staged switch evacuates and migrates like a preview and keeps only on `previewReady`;
  a failed preview is never kept; a present flag resolves its output off and is never
  parked or cleared; the panel wanted at `previewReady` gets the countdown; a panel
  opened mid-apply waits for `previewBusy`; failure notifies;
  hand apply then Keep makes a copy; Revert clears the source.
- Bridge, Store and panel tests updated; QML compile lint; `python3 test/run.py all`
  before each runtime commit.
- Hardware, with the user and after backups: desk remembered; beamer on DP-2 then back;
  beamer on HDMI-A-1; BenQ unplugged as another room, Apply, change, Keep, copy made.
  Results are tagged by evidence level.

## Documentation

New `docs/contracts/setups.md`; entries in `docs/contracts.md` and
`architecture#owners`; `contracts/displays#preview` and `#keep` note the staged switch
and `layoutKept`; `contracts/displays#internal-monitor-off-flag` notes the `setup`
kind; a decision in `docs/decisions.md` that this fork replays remembered layouts on
purpose, through the preview path, and that an automatic switch skips the 12-second
confirmation while the watchdog covers it until Keep; a row in the system authority
table; a CHANGELOG entry. Then `python3 docs/find.py --index`.
