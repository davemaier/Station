<!-- summary: Display setups: monitor identity and sets, one remembered layout per set, automatic switching, applying a setup to other monitors. -->
<!-- code: lib/displays/Setups.js lib/displays/SetupController.qml -->
# Display setups

A setup is one remembered layout for one set of connected monitors. This fork of
Station switches to it when that set is connected again, and can apply it by hand to
other monitors. Design: [display setups](../superpowers/specs/2026-12-01-display-setups-design.md).

## Identity and set

`Setups.identities` names a monitor by what it is, never by its port:

- the description (make, model, serial) when the serial is not empty;
- otherwise make and model, so a beamer without a serial is the same monitor on DP-1,
  DP-2 or HDMI-A-1;
- otherwise the description, otherwise `display`.

Control characters are removed and the result is capped at 128 characters. When two
connected monitors share an identity, both get `@<connector>` appended; that is the
only case a port enters an identity.

The **set** (`Setups.setOf`) is the sorted identity list of every connected monitor,
disabled and mirrored ones included. `Model.connectedIdentity` is separate and
unchanged, so lanes, Color Match and wallpaper keep their saved keys.

EDID text is untrusted: identities and names stay in JSON and argv and never enter Lua
or a shell string.

## Setup records

A setup holds `id`, `name`, `monitors` (the set), `usedAt`, `mode` (`extend`, `mirror`
or `single`), `singleTarget` and `mirrorSource` (identities) and `outputs`, keyed by
identity: `model`, `internal`, `mode` (an exact `WxH@RHz` string), `x`, `y`, `scale`,
`transform`, `enabled`, `bitdepth`. `Setups.fromLayout` builds one from a kept layout
by port; a layout naming a port that is not connected is not a setup.

`Setups.normalize` drops malformed setups and outputs, keeps the newest setup per set,
sorts by `usedAt` (most recent first), keeps at most 32 and gives every setup a unique
numeric `id`. An empty `name` means generated (`Setups.displayName`): models left to
right joined with ` + `, the internal panel as `Laptop`. A user name is trimmed,
stripped of control characters and capped at 40 characters.

## Remembering

`Setups.remember(list, setup, sourceId)` records a kept setup:

- A setup for the same set exists: its layout is replaced; `id` and `name` stay.
- None exists and `sourceId` names a setup with a user name: the new setup is named
  `<name> copy`, then `copy 2`, `copy 3`. The source never changes.
- Otherwise the new setup gets the next `id` and a generated name.

## Resolving a setup

Both resolvers return `{ draft, options }` in the shape of Station's display draft, or
null. Every entry needs a lane from 1 to 4. A saved mode is used when the monitor still
offers it, else the same resolution at the nearest refresh, else the mode that runs
now; the saved scale stays only with its resolution. Bit depth carries over only to the
identical monitor. An Extend layout that would overlap is packed left to right,
top-aligned, in whole logical pixels. A layout without an enabled output is null.

- `Setups.toLayout(setup, monitors, lanes, offOutput)` needs exactly the setup's set.
  Each output goes to the port its monitor uses now. `offOutput`, the output named by
  Omarchy's internal-disable flag, is resolved off; a Single target or Mirror source on
  it moves to the leftmost enabled output.
- `Setups.mapLayout(setup, monitors, lanes)` applies a setup to other monitors. It pairs
  saved outputs with connected monitors by identical identity, then internal panel with
  internal panel, then the same `model`, then the rest by saved position (x, then y)
  against lane order. Unpaired saved outputs are dropped. An unpaired monitor keeps its
  current mode and goes right of the layout, top-aligned; it is enabled in Extend and
  Mirror and off in Single. A role without a partner falls to the internal panel, else
  the leftmost enabled output.

`Setups.differs(draft, options, monitors)` tells whether the runtime differs from a
layout. It compares every output's enabled state and mirror source, and mode (refresh
within 0.5 Hz), position, scale and rotation only for enabled outputs that are not
mirror sinks: Hyprland reports no geometry of their own for those.

## Stored keys

`config.json` holds `displaySetups` (the list) and `autoSwitchSetups` (default `true`,
changed with `setSetting("autoSwitchSetups", <boolean>)`; any other value is
`invalid`). `state.json` holds `lastDecidedSet`, a list of identities or null.
`Store.loadConfig` and `Store.loadState` only guarantee these shapes;
`SetupController` normalizes the setups when it reads them and before each write. The
keys are additive, so `CONFIG_VERSION` stays 11 and an older Station keeps them.

## Automatic switching

`SetupController` decides by set, not by event: Station ignores monitor events while
it previews or applies, and its own transactions cause events.

1. While the service is eligible (toggle on, state `idle`, no migration or removal
   grace, panel not wanted) and the current set differs from `lastDecidedSet`, a
   1.5-second settle timer runs; a change of set restarts it.
2. When it fires and the set still differs, the set becomes `lastDecidedSet`. Without a
   setup for it, or with more than four monitors, nothing happens. Otherwise
   `toLayout` resolves it with Omarchy's flagged output off; when `differs` is false,
   nothing happens. A set is decided once, so an overriding rule cannot cause a loop.
3. The switch runs the normal preview. At `previewReady`, with the panel not wanted,
   `keepSetupPreview` runs through `Qt.callLater`, without the 12-second confirmation;
   the watchdog covers it until Keep. With the panel wanted, the switch ends silently
   and the countdown runs as usual.
4. `layoutKept` notifies `Switched to <name>`. A return to `idle` without it notifies
   `Could not switch to <name>. The previous layout is still active.`

Notifications run `notify-send -- Station <text>` as argv. At start, after
`maybeStart`: without a saved `lastDecidedSet`, or after crash recovery found a preview
token, the current set counts as decided and nothing switches; a first start also
records the current layout. A restart on the same set changes nothing; a login on
another set switches.

## Keep and Apply

Every successful Keep records the kept layout for the current set (`layoutKept`),
unless the monitors changed during the operation or there are more than four.

`setupApply(id)` resolves the setup with `toLayout` for the same set (Omarchy's flag
is not applied: the user decides) or `mapLayout` for other monitors, and opens the
normal preview with its countdown. The setup stays the pending source until Keep
records a copy (see [Remembering](#remembering)); any return to `idle` without a Keep
clears it. `setupRename` and `setupDelete` change the stored list; deleting the current
setup changes no layout. `setupStatus` is `{ currentId, message }`.

## Panel members

The panel reaches setups through `setupStatus` and the actions `applySetup(id)`,
`renameSetup(id, name)` and `deleteSetup(id)`, the same on the direct service and on
the bar bridge (`ServiceContract.js`, `BarServiceProxy.qml`). The setups themselves and
`autoSwitchSetups` arrive with `config`; the toggle is changed with `setSetting`.

## Interface

Settings holds the group: a dim `Display setups` caption, the toggle **Switch display
setups automatically**, then one hairline row per setup, most recently used first. A
row shows the name (`current` beside the connected set's setup) and three icon
actions (`Ui.PanelActionButton`): Apply, Rename and Delete. Delete asks in the row
(`Delete?`, confirm, cancel); nothing is filled, so Keep stays the only filled action.
A refusal shows `setupStatus.message` in `Color.urgent`; an empty list shows a hint.

Rename opens a field drawn like `Ui.TextField`, but it is no text input: keys arrive as
events (printable characters up to 40, Backspace, Ctrl+Backspace for a word, Enter,
Escape), with no paste, because Qt's text inputs read the clipboard even while hidden
([finding](../platform-findings.md#known-traps-consolidated)). While it is open,
`nameEditorFocused` blocks the panel's key catcher; closing it returns focus there.
Every row action ends in a `SettingsTab` function, because the rows are rebuilt when
the list changes.

`PanelSession` defers an open while a preview runs without the panel, as an automatic
switch does: it records the intent and hides the surface, without a dismissal, and
`requestPanelBack` brings the panel back once `previewBusy` ends. The Displays tab does
not change.
