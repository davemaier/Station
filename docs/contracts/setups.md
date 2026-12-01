<!-- summary: Display setups: monitor identity and sets, one remembered layout per set, automatic switching, applying a setup to other monitors. -->
<!-- code: lib/displays/Setups.js -->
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
