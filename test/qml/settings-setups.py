"""Render the Settings tab's Display setups group with real host tokens and a fake service.

Checks the rows, Apply, inline Rename (the key catcher stays blocked while the field is
open), Delete with its in-row confirmation, the status message and the switch toggle.
No Service, monitor or file is touched.
"""
from pathlib import Path
import os
import subprocess
import sys
import tempfile

repo = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repo / "test/helpers"))
import wayland  # noqa: E402

wayland.require("Settings setups render check")

output = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix="station-settings-setups-render-"))
output.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix="station-settings-setups-probe-") as directory:
    root = Path(directory)
    for name in ("Commons", "Ui"):
        (root / name).symlink_to(Path("/usr/share/omarchy/shell") / name, target_is_directory=True)
    (root / "Station").symlink_to(repo / "lib", target_is_directory=True)
    qml = r'''import QtQuick
import Quickshell
import qs.Commons
import qs.Commons as Commons
import "Station/panel" as PanelUi
ShellRoot {
  QtObject {
    id: fakeService
    property var calls: []
    property var config: ({ hideNative: false, hideDisplay: false, panelPosition: "bar-landscape",
      autoSwitchSetups: true, displaySetups: [
        { id: "1", name: "", monitors: ["BNQ BenQ EL2870U V8J01116SL0", "Lenovo Group Limited 0x40A9"], usedAt: 200,
          mode: "extend", singleTarget: "", mirrorSource: "", outputs: {
            "BNQ BenQ EL2870U V8J01116SL0": { model: "BNQ BenQ EL2870U", internal: false, mode: "3840x2160@60.00Hz",
              x: 0, y: 0, scale: 1.25, transform: 0, enabled: true, bitdepth: 8 },
            "Lenovo Group Limited 0x40A9": { model: "Lenovo Group Limited 0x40A9", internal: true,
              mode: "1920x1080@60.01Hz", x: 3072, y: 0, scale: 1, transform: 0, enabled: true, bitdepth: 8 } } },
        { id: "2", name: "Presentation", monitors: ["Lenovo Group Limited 0x40A9", "UNK Univ_HDMI_PCM"], usedAt: 100,
          mode: "mirror", singleTarget: "", mirrorSource: "Lenovo Group Limited 0x40A9", outputs: {
            "Lenovo Group Limited 0x40A9": { model: "Lenovo Group Limited 0x40A9", internal: true,
              mode: "1920x1080@60.01Hz", x: 0, y: 0, scale: 1, transform: 0, enabled: true, bitdepth: 8 },
            "UNK Univ_HDMI_PCM": { model: "UNK Univ_HDMI_PCM", internal: false, mode: "1920x1080@60.00Hz",
              x: 1920, y: 0, scale: 1, transform: 0, enabled: true, bitdepth: 8 } } }] })
    property var setupStatus: ({ currentId: "1", message: "" })
    property bool workspaceWidgetEnabled: true
    property bool displayWidgetEnabled: true
    function record(row) { calls = calls.concat([row]) }
    function acquireStockLeases() {}
    function setSetting(name, value) { record(["setting", name, value]); return "ok" }
    function applySetup(id) { record(["apply", id]); return "started" }
    function renameSetup(id, name) { record(["rename", id, name]); return "ok" }
    function deleteSetup(id) { record(["delete", id]); return "ok" }
  }
  QtObject {
    id: tokens
    property real regionPadH: Style.space(24)
    property real space1: Style.space(4)
    property real space2: Style.space(8)
    property real space3: Style.space(12)
    property real space6: Style.space(24)
    property color textPrimary: Commons.Color.popups.text
    property color textDim: Qt.darker(Commons.Color.popups.text, 1.4)
  }
  FloatingWindow {
    implicitWidth: Style.space(760)
    implicitHeight: tab.implicitHeight
    color: Commons.Color.popups.background
    visible: true
    Rectangle {
      id: capture
      anchors.fill: parent
      color: Commons.Color.popups.background
      PanelUi.SettingsTab {
        id: tab
        width: parent.width
        tokens: tokens
        service: fakeService
        pluginVersion: "test"
        property int closed: 0
        onNameEditorClosed: closed++
      }
    }
  }
  function findObject(node, name) {
    if (!node) return null
    if (node.objectName === name) return node
    var children = node.children || []
    for (var i = 0; i < children.length; i++) {
      var found = findObject(children[i], name)
      if (found) return found
    }
    return null
  }
  Timer {
    id: checkTimer
    property int phase: 0
    interval: 40; running: true; repeat: true
    function fail(reason) { console.log("SETTINGS_SETUPS_FAILED " + reason); Qt.quit(); stop() }
    function last() { return JSON.stringify(fakeService.calls[fakeService.calls.length - 1] || null) }
    onTriggered: {
      var row1 = findObject(tab, "setupRow-1"), row2 = findObject(tab, "setupRow-2")
      if (phase === 0) {
        if (!row1 || !row2) { fail("missing setup rows"); return }
        if (row1.y >= row2.y) { fail("most recently used setup is not first"); return }
        var name1 = findObject(row1, "setupName"), name2 = findObject(row2, "setupName")
        if (name1.text !== "BNQ BenQ EL2870U + Laptop") { fail("generated name " + name1.text); return }
        if (name2.text !== "Presentation") { fail("user name " + name2.text); return }
        if (!findObject(row1, "setupCurrent").visible || findObject(row2, "setupCurrent").visible) {
          fail("current marker"); return
        }
        findObject(row2, "setupApply").clicked()
        if (last() !== JSON.stringify(["apply", "2"])) { fail("apply " + last()); return }
        findObject(tab, "setupAutoSwitch").clicked()
        if (last() !== JSON.stringify(["setting", "autoSwitchSetups", false])) { fail("toggle " + last()); return }
        findObject(row2, "setupRename").clicked()
        phase++; return
      }
      if (phase === 1) {
        var field = findObject(row2, "setupNameEditor")
        if (!field || !field.visible || tab.editingSetupId !== "2" || !tab.nameEditorFocused) {
          fail("rename field did not open"); return
        }
        if (field.value !== "Presentation" || findObject(row2, "setupName").visible) { fail("rename field content"); return }
        if (findObject(row2, "setupActions").visible) { fail("actions stay visible while renaming"); return }
        field.erase(true)
        if (field.value !== "") { fail("word erase " + field.value); return }
        for (var c of "Beamerx") field.insert(c)
        field.insert("\u0007"); field.insert("\n"); field.insert("ab")
        field.erase(false)
        if (field.value !== "Beamer") { fail("typing " + JSON.stringify(field.value)); return }
        for (var i = 0; i < 50; i++) field.insert("y")
        if (field.value.length !== 40) { fail("name limit " + field.value.length); return }
        field.value = "Beamer"
        capture.grabToImage(function(result) { result.saveToFile("OUTPUT/settings-setups-rename.png") })
        phase++; return
      }
      if (phase === 2) {
        var field = findObject(row2, "setupNameEditor")
        field.accept()
        if (last() !== JSON.stringify(["rename", "2", "Beamer"])) { fail("rename " + last()); return }
        if (tab.editingSetupId !== "" || tab.nameEditorFocused || tab.closed !== 1) { fail("rename did not close"); return }
        findObject(row1, "setupRename").clicked()
        phase++; return
      }
      if (phase === 3) {
        if (tab.editingSetupId !== "1" || findObject(row1, "setupNameEditor").value !== "") {
          fail("a generated name opens empty, with the name as placeholder"); return
        }
        tab.cancelRename()
        if (tab.editingSetupId !== "" || tab.closed !== 2 || fakeService.calls.length !== 3) { fail("cancel"); return }
        findObject(row1, "setupDelete").clicked()
        phase++; return
      }
      if (phase === 4) {
        if (fakeService.calls.length !== 3) { fail("delete without confirmation"); return }
        var confirm = findObject(row1, "setupDeleteConfirm"), cancel = findObject(row1, "setupDeleteCancel")
        if (!confirm || !confirm.visible || !cancel || !cancel.visible) { fail("no delete confirmation"); return }
        if (findObject(row2, "setupDeleteConfirm").visible) { fail("confirmation on the wrong row"); return }
        cancel.clicked()
        if (fakeService.calls.length !== 3 || confirm.visible) { fail("cancel delete"); return }
        findObject(row1, "setupDelete").clicked()
        findObject(row1, "setupDeleteConfirm").clicked()
        if (last() !== JSON.stringify(["delete", "1"])) { fail("delete " + last()); return }
        fakeService.setupStatus = { currentId: "1", message: "This setup does not fit the connected displays." }
        phase++; return
      }
      if (phase === 5) {
        var message = findObject(tab, "setupMessage")
        if (!message || !message.visible || message.text.indexOf("does not fit") === -1) { fail("status message"); return }
        capture.grabToImage(function(result) {
          result.saveToFile("OUTPUT/settings-setups.png")
          console.log("SETTINGS_SETUPS_OK")
          Qt.quit()
        })
        stop()
      }
    }
  }
}
'''.replace("OUTPUT", str(output))
    (root / "shell.qml").write_text(qml)
    try:
        result = subprocess.run(["quickshell", "--no-color", "-p", str(root)],
                                env=dict(os.environ, QT_QPA_PLATFORM="wayland"), text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=40)
    except subprocess.TimeoutExpired as error:
        print(error.stdout.decode() if isinstance(error.stdout, bytes) else error.stdout)
        raise
    print(result.stdout)
    print(output)
    if "SETTINGS_SETUPS_OK" not in result.stdout or any(token in result.stdout for token in
            ("ERROR", "ReferenceError", "TypeError", "Binding loop", "Unable to assign", "grabToImage:",
             "SETTINGS_SETUPS_FAILED")):
        raise SystemExit(1)
