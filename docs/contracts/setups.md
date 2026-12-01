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
