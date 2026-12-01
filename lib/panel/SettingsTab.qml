import QtQuick
import qs.Ui as Ui
import "." as PanelUi
import qs.Commons
import qs.Commons as Commons
import "../displays/Setups.js" as Setups

Column {
  id: settingsTab
  required property var tokens
  required property string pluginVersion
  required property var service
  property bool narrow: false
  readonly property real inset: tokens.regionPadH
  spacing: 0
  onVisibleChanged: if (visible && tokens && service)
    service.acquireStockLeases()

  // Display setups: one remembered layout per set of monitors (docs/contracts/setups.md).
  // Rows are rebuilt whenever the list changes, so every follow-up action lives here.
  property string editingSetupId: ""
  property string confirmingDeleteId: ""
  // Blocks the panel's key catcher, so the rename field receives every key.
  readonly property bool nameEditorFocused: editingSetupId !== ""
  signal nameEditorClosed()
  readonly property var setupRows: service && service.config ? Setups.normalize(service.config.displaySetups) : []
  readonly property var setupStatus: service && service.setupStatus ? service.setupStatus : ({ currentId: "", message: "" })

  function applySetup(id) {
    confirmingDeleteId = ""
    if (service) service.applySetup(id)
  }
  function beginRename(id) {
    confirmingDeleteId = ""
    editingSetupId = id
  }
  function commitRename(id, name) {
    editingSetupId = ""
    if (service) service.renameSetup(id, name)
    nameEditorClosed()
  }
  function cancelRename() {
    if (!editingSetupId) return
    editingSetupId = ""
    nameEditorClosed()
  }
  function askDelete(id) {
    cancelRename()
    confirmingDeleteId = id
  }
  function confirmDelete(id) {
    confirmingDeleteId = ""
    if (service) service.deleteSetup(id)
  }

  component PlainToggleRow: Item {
    property string label: ""
    property bool checked: false
    signal clicked()

    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    height: Style.space(48)
    activeFocusOnTab: true
    Keys.onReturnPressed: clicked()
    Keys.onEnterPressed: clicked()
    Keys.onSpacePressed: clicked()

    Text {
      anchors.left: parent.left
      anchors.leftMargin: settingsTab.tokens.space3
      anchors.verticalCenter: parent.verticalCenter
      width: parent.width - settingsTab.tokens.space6 - toggleSwitch.width
      text: parent.label
      elide: Text.ElideRight
      color: settingsTab.tokens.textPrimary
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }
    PanelUi.ToggleSwitch {
      id: toggleSwitch
      anchors.right: parent.right
      anchors.rightMargin: settingsTab.tokens.space3
      anchors.verticalCenter: parent.verticalCenter
      checked: parent.checked
      interactive: false
      sizeFactor: settingsTab.narrow ? 0.7 : 1
    }
    MouseArea {
      anchors.fill: parent
      cursorShape: Qt.PointingHandCursor
      onClicked: parent.clicked()
    }
  }

  Item { width: 1; height: settingsTab.inset }

  PlainToggleRow {
    objectName: "omarchyIndicatorToggle"
    label: "Show Omarchy default workspace indicator"
    checked: !!settingsTab.service && !settingsTab.service.config.hideNative
      && settingsTab.service.workspaceWidgetEnabled !== false
    onClicked: if (settingsTab.service)
      settingsTab.service.setSetting("hideNative", checked)
  }
  Item { width: 1; height: settingsTab.tokens.space2 }
  Ui.PanelSeparator {
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    foreground: Commons.Color.popups.text
  }

  PlainToggleRow {
    label: "Show Omarchy Display Icon"
    checked: !!settingsTab.service && !settingsTab.service.config.hideDisplay
      && settingsTab.service.displayWidgetEnabled !== false
    onClicked: if (settingsTab.service)
      settingsTab.service.setSetting("hideDisplay", checked)
  }
  Item { width: 1; height: settingsTab.tokens.space2 }
  Ui.PanelSeparator {
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    foreground: Commons.Color.popups.text
  }

  Item {
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    height: Style.space(32)
    Text {
      anchors.left: parent.left
      anchors.leftMargin: settingsTab.tokens.space3
      anchors.bottom: parent.bottom
      text: "Display setups"
      color: settingsTab.tokens.textDim
      font.family: Style.font.family
      font.pixelSize: Style.font.bodySmall
    }
  }
  PlainToggleRow {
    objectName: "setupAutoSwitch"
    label: "Switch display setups automatically"
    checked: !!settingsTab.service && settingsTab.service.config.autoSwitchSetups !== false
    onClicked: if (settingsTab.service)
      settingsTab.service.setSetting("autoSwitchSetups", !checked)
  }
  Repeater {
    model: settingsTab.setupRows
    delegate: Item {
      id: setupRow
      required property var modelData
      readonly property string setupId: modelData.id
      readonly property bool editing: settingsTab.editingSetupId === setupId
      readonly property bool confirming: settingsTab.confirmingDeleteId === setupId
      objectName: "setupRow-" + setupId
      width: settingsTab.width - settingsTab.inset * 2
      x: settingsTab.inset
      height: Style.space(48)

      Text {
        id: setupName
        objectName: "setupName"
        visible: !setupRow.editing
        anchors.left: parent.left
        anchors.leftMargin: settingsTab.tokens.space3
        anchors.verticalCenter: parent.verticalCenter
        width: Math.min(implicitWidth, parent.width - settingsTab.tokens.space6 - setupActions.width
          - (setupCurrent.visible ? setupCurrent.implicitWidth + settingsTab.tokens.space2 : 0))
        text: Setups.displayName(setupRow.modelData)
        elide: Text.ElideRight
        color: settingsTab.tokens.textPrimary
        font.family: Style.font.family
        font.pixelSize: Style.font.body
      }
      Text {
        id: setupCurrent
        objectName: "setupCurrent"
        visible: !setupRow.editing && settingsTab.setupStatus.currentId === setupRow.setupId
        anchors.left: setupName.right
        anchors.leftMargin: settingsTab.tokens.space2
        anchors.verticalCenter: parent.verticalCenter
        text: "current"
        color: settingsTab.tokens.textDim
        font.family: Style.font.family
        font.pixelSize: Style.font.bodySmall
      }
      // The name is typed into this, never into a native text input: Qt's text inputs
      // read clipboard payloads even while hidden (docs/platform-findings.md). Keys
      // arrive as events; there is no paste.
      Ui.BorderSurface {
        id: setupNameEditor
        objectName: "setupNameEditor"
        property string value: ""
        readonly property string placeholder: Setups.displayName(Object.assign({}, setupRow.modelData, { name: "" }))
        visible: setupRow.editing
        anchors.left: parent.left
        anchors.leftMargin: settingsTab.tokens.space3
        anchors.right: parent.right
        anchors.rightMargin: settingsTab.tokens.space3
        anchors.verticalCenter: parent.verticalCenter
        height: Style.spacing.controlHeight
        radius: Style.cornerRadius
        color: Style.controlFill(activeFocus, false, settingsTab.tokens.textPrimary, Commons.Color.accent)
        borderSpec: Border.controlSpec(activeFocus ? "focus" : "normal", settingsTab.tokens.textPrimary, Commons.Color.accent)
        activeFocusOnTab: true
        function openEditor() {
          value = setupRow.modelData.name || ""
          forceActiveFocus()
        }
        function insert(text) {
          if (/^[^\u0000-\u001f\u007f]$/.test(text) && value.length < Setups.MAX_NAME) value += text
        }
        function erase(word) { value = word ? value.replace(/\S*\s*$/, "") : value.slice(0, -1) }
        function accept() { settingsTab.commitRename(setupRow.setupId, value) }
        onVisibleChanged: if (visible) openEditor()
        Component.onCompleted: if (visible) openEditor()
        onActiveFocusChanged: if (!activeFocus && setupRow.editing) settingsTab.cancelRename()
        Keys.onPressed: function(event) {
          if (event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab) return
          event.accepted = true
          if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) { accept(); return }
          if (event.key === Qt.Key_Escape) { settingsTab.cancelRename(); return }
          if (event.key === Qt.Key_Backspace) { erase(!!(event.modifiers & Qt.ControlModifier)); return }
          if (event.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier)) return
          insert(event.text)
        }
        Text {
          id: setupNameText
          anchors.left: parent.left
          anchors.leftMargin: Style.spacing.controlPaddingX
          anchors.verticalCenter: parent.verticalCenter
          width: Math.min(implicitWidth, parent.width - Style.spacing.controlPaddingX * 2)
          text: setupNameEditor.value || setupNameEditor.placeholder
          elide: Text.ElideLeft
          color: setupNameEditor.value ? settingsTab.tokens.textPrimary : settingsTab.tokens.textDim
          font.family: Style.font.family
          font.pixelSize: Style.font.body
        }
        Rectangle {
          visible: setupNameEditor.activeFocus
          x: setupNameText.x + (setupNameEditor.value ? setupNameText.width : 0)
          anchors.verticalCenter: parent.verticalCenter
          width: Style.spacing.hairline
          height: setupNameText.font.pixelSize
          color: Commons.Color.accent
        }
      }
      Row {
        id: setupActions
        objectName: "setupActions"
        visible: !setupRow.editing
        anchors.right: parent.right
        anchors.rightMargin: settingsTab.tokens.space3
        anchors.verticalCenter: parent.verticalCenter
        spacing: settingsTab.tokens.space1
        Text {
          visible: setupRow.confirming
          anchors.verticalCenter: parent.verticalCenter
          text: "Delete?"
          color: Commons.Color.urgent
          font.family: Style.font.family
          font.pixelSize: Style.font.bodySmall
        }
        Ui.PanelActionButton {
          objectName: "setupApply"
          visible: !setupRow.confirming
          iconText: "\uf04b"
          tooltipText: "Apply this setup"
          foreground: settingsTab.tokens.textDim
          hoverColor: settingsTab.tokens.textPrimary
          onClicked: settingsTab.applySetup(setupRow.setupId)
        }
        Ui.PanelActionButton {
          objectName: "setupRename"
          visible: !setupRow.confirming
          iconText: "\uf044"
          tooltipText: "Rename"
          foreground: settingsTab.tokens.textDim
          hoverColor: settingsTab.tokens.textPrimary
          onClicked: settingsTab.beginRename(setupRow.setupId)
        }
        Ui.PanelActionButton {
          objectName: "setupDelete"
          visible: !setupRow.confirming
          iconText: "\uf1f8"
          tooltipText: "Delete"
          foreground: settingsTab.tokens.textDim
          hoverColor: Commons.Color.urgent
          onClicked: settingsTab.askDelete(setupRow.setupId)
        }
        Ui.PanelActionButton {
          objectName: "setupDeleteConfirm"
          visible: setupRow.confirming
          iconText: "\uf00c"
          tooltipText: "Delete this setup"
          foreground: Commons.Color.urgent
          hoverColor: Commons.Color.urgent
          onClicked: settingsTab.confirmDelete(setupRow.setupId)
        }
        Ui.PanelActionButton {
          objectName: "setupDeleteCancel"
          visible: setupRow.confirming
          iconText: "\uf00d"
          tooltipText: "Cancel"
          foreground: settingsTab.tokens.textDim
          hoverColor: settingsTab.tokens.textPrimary
          onClicked: settingsTab.confirmingDeleteId = ""
        }
      }
    }
  }
  Item {
    visible: settingsTab.setupRows.length === 0
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    height: visible ? Style.space(32) : 0
    Text {
      anchors.left: parent.left
      anchors.leftMargin: settingsTab.tokens.space3
      anchors.right: parent.right
      anchors.rightMargin: settingsTab.tokens.space3
      anchors.verticalCenter: parent.verticalCenter
      text: "Arrange your displays and press Keep to remember a setup."
      elide: Text.ElideRight
      color: settingsTab.tokens.textDim
      font.family: Style.font.family
      font.pixelSize: Style.font.bodySmall
    }
  }
  Item {
    visible: settingsTab.setupStatus.message !== ""
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    height: visible ? Style.space(32) : 0
    Text {
      objectName: "setupMessage"
      anchors.left: parent.left
      anchors.leftMargin: settingsTab.tokens.space3
      anchors.right: parent.right
      anchors.rightMargin: settingsTab.tokens.space3
      anchors.verticalCenter: parent.verticalCenter
      text: settingsTab.setupStatus.message
      elide: Text.ElideRight
      color: Commons.Color.urgent
      font.family: Style.font.family
      font.pixelSize: Style.font.bodySmall
    }
  }
  Item { width: 1; height: settingsTab.tokens.space2 }
  Ui.PanelSeparator {
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    foreground: Commons.Color.popups.text
  }

  Item {
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    height: Style.space(48)
    Text {
      anchors.left: parent.left
      anchors.leftMargin: settingsTab.tokens.space3
      anchors.verticalCenter: parent.verticalCenter
      width: parent.width - settingsTab.tokens.space6 - panelPositionValue.width
      text: "Panel opening position"
      elide: Text.ElideRight
      color: settingsTab.tokens.textPrimary
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }
    // The current style name sets the width, so it is never elided, while
    // Bar portrait keeps the base width and the row label stays whole.
    TextMetrics {
      id: currentPosition
      text: panelPositionValue.currentLabel()
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }
    Ui.Dropdown {
      id: panelPositionValue
      anchors.right: parent.right
      anchors.rightMargin: settingsTab.tokens.space3
      anchors.verticalCenter: parent.verticalCenter
      width: Math.max(Style.space(130) * 0.99, Math.ceil(currentPosition.advanceWidth)
        + Style.spacing.controlPaddingX + Style.spacing.md + Style.spacing.controlGap + Style.space(20))
      showLabel: false
      value: settingsTab.service ? settingsTab.service.config.panelPosition : "bar-landscape"
      options: [
        { value: "bar-landscape", label: "Bar landscape" },
        { value: "bar-portrait", label: "Bar portrait" },
        { value: "center-landscape", label: "Center landscape" }
      ]
      foreground: settingsTab.tokens.textPrimary
      onChanged: function(value) {
        if (settingsTab.service) settingsTab.service.setSetting("panelPosition", value)
      }
    }
  }
  Item { width: 1; height: settingsTab.tokens.space2 }
  Ui.PanelSeparator {
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    foreground: Commons.Color.popups.text
  }

  Item {
    width: settingsTab.width - settingsTab.inset * 2
    x: settingsTab.inset
    height: Style.space(48)
    Text {
      anchors.left: parent.left
      anchors.leftMargin: settingsTab.tokens.space3
      anchors.verticalCenter: parent.verticalCenter
      text: "Installed version"
      color: settingsTab.tokens.textPrimary
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }
    Item {
      anchors.right: parent.right
      anchors.rightMargin: settingsTab.tokens.space3
      anchors.verticalCenter: parent.verticalCenter
      width: githubLink.implicitWidth + settingsTab.tokens.space1 + versionLabel.implicitWidth
      height: Math.max(githubLink.implicitHeight, versionLabel.implicitHeight)
      Ui.PanelActionButton {
        id: githubLink
        anchors.left: parent.left
        anchors.verticalCenter: parent.verticalCenter
        iconText: "\uf09b"
        fontSize: Style.font.iconLarge
        tooltipText: "Open Station on GitHub"
        foreground: settingsTab.tokens.textDim
        hoverColor: settingsTab.tokens.textPrimary
        focusable: true
        onClicked: Qt.openUrlExternally("https://github.com/Yakumy/Station")
      }
      Text {
        id: versionLabel
        anchors.left: githubLink.right
        anchors.leftMargin: settingsTab.tokens.space1
        anchors.verticalCenter: parent.verticalCenter
        text: settingsTab.pluginVersion ? "v" + settingsTab.pluginVersion : "unknown"
        color: settingsTab.tokens.textDim
        font.family: Style.font.family
        font.pixelSize: Style.font.bodySmall
      }
    }
  }

  Item { width: 1; height: settingsTab.inset }
}
