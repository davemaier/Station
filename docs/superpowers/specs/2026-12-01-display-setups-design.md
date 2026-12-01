<!-- summary: Design for display setups: remember a layout per set of connected monitors, switch automatically, apply one by hand elsewhere and keep a copy. -->
# Display setups (design, 2026-12-01)

## Problem

Station saves one layout, and its rules in `monitors.lua` name ports
(`MonitorsLua.js` writes `output = display.name`; `DisplayController.syncDisplayDraft`
reads saved geometry by port). A beamer that takes the LG's port (DP-2) leaves its
mode, scale and position on DP-2, so the LG comes back wrong. Keep also saves every
shown monitor's position into Omarchy's per-monitor file, one position per monitor, so
a presentation arrangement replaces the desk arrangement there too. Positions only make
sense for a whole set of monitors, so the fix is one remembered layout per set.

## Goals

- Remember a layout per set of connected monitors, matched by what the monitors are,
  not by port. A beamer on DP-1, DP-2 or HDMI-A-1 is the same monitor.
- Switch to the remembered layout automatically when the set changes.
- Apply any remembered setup by hand to a different set (another room). Keep then saves
  a copy for that set; the original never changes.
- Name, list and delete setups in the Settings tab. Turn automatic switching off.

Non-goals: several setups for the same set, bars, workspaces, Color Match or
wallpaper per setup, sets of more than four monitors (Station's limit).

## Identity and set

`setupIdentity(monitor)`: the description (make, model, serial) when the serial is not
empty; otherwise make and model; otherwise the description; otherwise `display`. Never
the port. Control characters are removed and the result is capped at 128 characters.
When two connected monitors produce the same identity, both get `@<connector>` appended.
The laptop panel and the beamer (`Univ_HDMI_PCM`, empty serial) are therefore
port-free.

The **set** is the sorted list of identities of every connected monitor, disabled and
mirrored ones included. Two sets are equal when the lists are equal.

`Model.connectedIdentity` stays as it is. Lanes, Color Match and wallpaper keep their
saved keys and need no migration.

## Stored data

`config.json` gains two keys. `Store.loadConfig` validates them and drops malformed
entries; older Station versions keep unknown keys, so going back loses nothing.

```json
"autoSwitchSetups": true,
"displaySetups": [{
  "id": "3", "name": "", "monitors": ["BNQ BenQ EL2870U V8J01116SL0", "..."],
  "usedAt": 1796137485000, "mode": "extend", "singleTarget": "", "mirrorSource": "",
  "outputs": { "BNQ BenQ EL2870U V8J01116SL0": { "model": "BNQ BenQ EL2870U",
    "internal": false, "mode": "3840x2160@60.00Hz", "x": 2398, "y": 1080,
    "scale": 1.25, "transform": 0, "enabled": true, "bitdepth": 8 } }
}]
```

`singleTarget` and `mirrorSource` hold identities. `name` empty means a generated name:
monitor models joined with ` + `, the internal panel shown as `Laptop`. A user name is
trimmed, stripped of control characters and capped at 40 characters. Identities and
names never enter Lua or a shell string; notifications pass them as argv.

## Units

- **`lib/displays/Setups.js`**, pure functions, Node-testable:
  `identities(monitors)`, `setOf(monitors)`, `sameSet(a, b)`,
  `fromLayout(draft, options, monitors, now)` (ports to identities),
  `toLayout(setup, monitors)` (exact set: identities to current ports, returns
  `{ draft, options }`), `mapLayout(setup, monitors, lanes)` (different set, see
  [Applying by hand](#applying-by-hand)), `remember(list, setup, source)`,
  `rename(list, id, name)`, `remove(list, id)`, `displayName(setup)`, `normalize(list)`.
- **`lib/displays/SetupController.qml`**: settle timer, the automatic switch decision,
  the attempted-set memory and the pending hand-applied source. Receives data
  (monitors, setups, flags, eligibility) and finite ports from the service, never the
  Service object.
- **`DisplayController.qml`** gains `applySetupLayout(draft, options)` (the direct file
  transaction of `applyDisplaySetting`, whole draft, write kind `setup`),
  `previewSetupLayout(draft, options)` (replace draft and mode, then `previewLayout`),
  and two ports called from `finishKeep`: `layoutKept(displays, options, kind)` on
  success and `layoutKeepFailed(kind)` on failure.
- **Service wiring**: instantiate the controller, forward unexpected
  `monitoradded`/`monitorremoved`, state, `panelWanted` and removal-grace changes.
- **Bridge**: `ServiceContract.js`, `BarServiceProxy.qml` and the bridge tests gain
  `applySetup(id)`, `renameSetup(id, name)`, `deleteSetup(id)`,
  `setAutoSwitchSetups(on)`, and a snapshot field `setupStatus` (`currentId`,
  `pendingSourceId`, `message`). `config` already crosses the bridge.
- **`SettingsTab.qml`** and **`DisplaysTab.qml`**: see [Interface](#interface).

## Remembering

Every successful Keep (`layoutKept`, any kind) records the kept layout for the current
set with `remember`:

- A setup for this set exists: replace its layout, keep its `id` and `name`.
- None exists and a hand-applied source is pending: add a copy named `<source> copy`
  (then `copy 2`, `copy 3`) when the source has a user name, else a generated name.
- Otherwise add a new setup with a generated name.

`usedAt` is set on every record. A failed Keep records nothing. On the first start
with no `displaySetups` key, once the service is idle with a valid draft, the current
layout is recorded once.

## Automatic switching

1. Triggers restart a 1.5 s settle timer: an unexpected monitor event, service start,
   and turning the toggle on. State returning to idle, the panel closing and removal
   grace ending re-run the decision if it is waiting.
2. Eligible only when the toggle is on, the state is `idle`, no workspace migration
   or removal grace is running, and the panel is not wanted. Otherwise wait.
3. Build the set. Skip if it has more than four monitors, has no setup, or equals the
   attempted set. Resolve it with `toLayout`. If
   `MonitorsLua.changedOutputs(draft, options, monitors, true)` is empty, mark it
   attempted and stop.
4. Mark the set attempted, then `applySetupLayout`. The existing transaction writes the
   block, compares sources, backs up, persists Omarchy's per-monitor choices, waits for
   the watched reload, checks `configerrors` and rolls back on failure.
5. Success: `remember` updates `usedAt`; notify `Switched to <name>`. Failure: notify
   `Could not switch to <name>. The previous layout is still active.`

The attempted set resets only on the next unexpected monitor event. One attempt per
topology change prevents loops when personal rules or Omarchy's internal-monitor flag
override part of a setup. Station's own reload during the switch is already absorbed by
the `applyingLayout` state.

## Applying by hand

`applySetup(id)` requires `idle` and an editable draft. Same set: `toLayout`. Other
set: `mapLayout` pairs saved outputs with connected monitors in this order:

1. identical identity;
2. internal with internal (`eDP`, `LVDS`, `DSI` connectors);
3. same `model`;
4. the rest: saved outputs by x then y, connected monitors by lane then connector.

A paired monitor takes the saved position, scale, rotation and enabled flag. Its mode is
the saved mode when offered, else the same resolution at the nearest refresh, else its
current mode. Bit depth carries over only for identical identities. A missing mirror
source or single target falls to the internal monitor, else the leftmost enabled one.
Saved outputs without a partner are dropped. Connected monitors without a partner keep
their current mode and are placed right of the layout, top-aligned, then snapped. If
the result overlaps, outputs are packed left to right in x order, top-aligned.

The result opens the normal preview with the 12-second Keep/Revert countdown, and stays
editable. The source is pending until Keep (copy, see [Remembering](#remembering)),
Revert, timeout or cancellation.

## Interface

Settings tab, group **Display setups**, in the existing compact hairline rows:

- Toggle **Switch display setups automatically**, default on.
- One row per setup, most recently used first: name, a `current` marker, **Apply** on
  every row except the current one, **Rename** (inline field: Enter saves, Escape
  cancels and does not close the panel), **Delete** with an in-row confirmation.

Displays tab: the action drawer caption shows `Setup: <name>`, or for an unknown set
`New setup: press Keep to remember it, or apply a saved one in Settings.` The fixed
frame layout does not change.

## Errors and edge cases

- Generic EDIDs shared by different rooms count as one monitor; the mode fallback keeps
  the result valid.
- Deleting the current setup changes nothing now; the next Keep records it again.
- Turning the toggle off stops a running settle timer.
- A hotplug during a hand-applied preview cancels it as today and clears the source.
- An unexpected answer from any port leaves the layout untouched and is reported in
  `setupStatus.message`.

## Testing

- `test/unit/display-setups.test.cjs` for `Setups.js`: identities (beamer on DP-2 and
  HDMI-A-1, two identical serial-less monitors), sets, round trips, remember and copy
  naming, mapping order, mode fallback, overlap packing, role fallback, normalize.
- Controller behavior through `test/helpers/display-transaction.cjs`: Keep remembers,
  settle debounce, no switch while the panel is wanted or a preview runs, one attempt
  per topology change, failure notification, hand apply then Keep makes a copy.
- Bridge and Store tests updated; QML compile lint; `python3 test/run.py all` before
  each runtime commit.
- Hardware, with the user and after backups: desk remembered; beamer on DP-2 then back;
  beamer on HDMI-A-1; BenQ unplugged as another room, Apply, change, Keep, copy made.
  Results are tagged by evidence level.

## Documentation

New `docs/contracts/setups.md`, an entry in `docs/contracts.md`, a decision in
`docs/decisions.md` recording that this fork replays remembered layouts on purpose, a
row in the system authority table, and a CHANGELOG entry. Regenerate with
`python3 docs/find.py --index`.
