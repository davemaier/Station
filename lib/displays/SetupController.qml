import QtQuick
import "Setups.js" as Setups
import "MonitorsLua.js" as MonitorsLua

// Display setups: one remembered layout per set of connected monitors. When a set is
// connected again, the controller switches to its setup through the normal preview and
// an automatic Keep, and it applies a setup by hand to other monitors. It receives data
// and finite ports from the Service, never the Service. See docs/contracts/setups.md.
Item {
  id: root
  // Data, bound by the Service.
  property var monitors: []
  property var lanes: ({})
  property bool panelWanted: false
  property string internalDisableSource: ""
  property var setupList: []
  property bool setupAutoSwitch: true
  // The toggle is on, the state is idle, no migration or removal grace runs and the
  // panel is not wanted.
  property bool setupEligible: false
  // Ports: saveSetupList(list), saveSetupDecided(set), previewSetup(draft, options),
  // keepSetup(), notifySetup(text), setupCurrentLayout() -> { draft, options }.
  property var saveSetupList: null
  property var saveSetupDecided: null
  property var previewSetup: null
  property var keepSetup: null
  property var notifySetup: null
  property var setupCurrentLayout: null

  property bool setupStarted: false
  // The set the last decision was made for; persisted so a restart decides nothing.
  property var setupLastDecided: null
  property var setupSettlingSet: null
  // An automatic switch in progress, and a setup applied by hand awaiting Keep.
  property string setupSwitchingId: ""
  property string setupSwitchingName: ""
  property string setupSourceId: ""
  property string setupMessage: ""
  readonly property var setupStatus: ({ currentId: setupCurrentId(monitors, setupList), message: setupMessage })

  onSetupEligibleChanged: setupEvaluate()
  onSetupAutoSwitchChanged: setupEvaluate()
  onMonitorsChanged: setupEvaluate()

  Timer { id: setupSettle; interval: 1500; onTriggered: root.setupSettled() }

  function setupCurrentId(connected, list) {
    var setup = Setups.findSet(list, Setups.setOf(connected))
    return setup ? setup.id : ""
  }

  function setupSet() { return Setups.setOf(monitors) }

  function setupOffOutput() { return MonitorsLua.internalDisableOutput(internalDisableSource) }

  function setupNotify(text) { if (notifySetup) notifySetup(text) }

  function setupDecide(set) {
    setupLastDecided = set.slice()
    if (saveSetupDecided) saveSetupDecided(set.slice())
  }

  // Called once the service has started and its first snapshot is in. Without a saved
  // decision (first start) or after crash recovery, the current set counts as decided
  // and nothing switches; a first start also remembers the current layout.
  function setupStart(previewFound, savedDecided) {
    setupLastDecided = Array.isArray(savedDecided) ? savedDecided.slice() : null
    setupStarted = true
    var set = setupSet()
    if (set.length && set.length <= 4 && (!setupLastDecided || previewFound)) {
      var first = !setupLastDecided
      setupDecide(set)
      if (first && !Setups.findSet(setupList, set)) setupRecordCurrent()
    }
    setupEvaluate()
  }

  function setupRecordCurrent() {
    var layout = setupCurrentLayout ? setupCurrentLayout() : null
    var setup = layout ? Setups.fromLayout(layout.draft, layout.options, monitors, Date.now()) : null
    if (setup) saveSetupList(Setups.remember(setupList, setup, ""))
  }

  // A set that differs from the decided one starts the settle timer; a change of set
  // restarts it. Not eligible: wait, this runs again when eligibility changes.
  function setupEvaluate() {
    if (!setupStarted) return
    var set = setupSet()
    if (!setupAutoSwitch || !set.length || Setups.sameSet(set, setupLastDecided)) {
      setupSettle.stop()
      setupSettlingSet = null
      return
    }
    if (!setupEligible) return
    if (setupSettle.running && Setups.sameSet(set, setupSettlingSet)) return
    setupSettlingSet = set
    setupSettle.restart()
  }

  function setupSettled() {
    if (!setupStarted || !setupAutoSwitch || !setupEligible) return
    var set = setupSet()
    if (!Setups.sameSet(set, setupSettlingSet)) { setupEvaluate(); return }
    setupSettlingSet = null
    if (!set.length || Setups.sameSet(set, setupLastDecided)) return
    // Decided once, whatever happens next: an overriding rule cannot cause a loop.
    setupDecide(set)
    var setup = set.length <= 4 ? Setups.findSet(setupList, set) : null
    if (!setup) return
    var layout = Setups.toLayout(setup, monitors, lanes, setupOffOutput())
    if (!layout || !Setups.differs(layout.draft, layout.options, monitors)) return
    var name = Setups.displayName(setup)
    var result = previewSetup(layout.draft, layout.options)
    if (result === "started") {
      setupSwitchingId = setup.id
      setupSwitchingName = name
      setupMessage = ""
      return
    }
    setupMessage = "Could not switch to " + name + "."
    setupNotify("Could not switch to " + name + ". The previous layout is still active.")
  }

  // The preview of an automatic switch has applied. With the panel wanted, the user
  // decides through the countdown; otherwise Keep, after the current handler.
  function setupPreviewReady() {
    if (!setupSwitchingId) return
    if (panelWanted) { setupEndSwitch(); return }
    var id = setupSwitchingId
    Qt.callLater(function() { root.setupKeepSwitch(id) })
  }

  function setupKeepSwitch(id) {
    if (setupSwitchingId !== id) return
    if (panelWanted) { setupEndSwitch(); return }
    if (keepSetup() !== "started") setupFailSwitch()
  }

  function setupEndSwitch() {
    setupSwitchingId = ""
    setupSwitchingName = ""
  }

  function setupFailSwitch() {
    var name = setupSwitchingName
    setupEndSwitch()
    setupMessage = "Could not switch to " + name + "."
    setupNotify("Could not switch to " + name + ". The previous layout is still active.")
  }

  // Every successful Keep, called before the state returns to idle. Records nothing
  // when the monitors changed during the operation or there are more than four.
  function setupLayoutKept(displays, options, kind) {
    var switched = setupSwitchingId !== "", source = setupSourceId
    setupEndSwitch()
    setupSourceId = ""
    var set = setupSet()
    var setup = set.length && set.length <= 4 && (displays || []).length === monitors.length
      ? Setups.fromLayout(displays, options, monitors, Date.now()) : null
    var list = setup ? Setups.remember(setupList, setup, source) : null
    if (list) {
      saveSetupList(list)
      setupDecide(set)
      setupMessage = ""
    }
    var kept = list ? Setups.findSet(list, set) : null
    if (switched) setupNotify("Switched to " + Setups.displayName(kept || setup))
  }

  // The state returned to idle. Without layoutKept first, a switch did not happen and a
  // setup applied by hand was not kept.
  function setupIdle() {
    if (setupSwitchingId) setupFailSwitch()
    setupSourceId = ""
    setupEvaluate()
  }

  function setupRefuse(result, message) {
    setupMessage = message
    return result
  }

  // Apply a setup by hand. The same set resolves exactly; other monitors are paired.
  // Either way the normal preview runs and the user keeps or reverts it.
  function setupApply(id) {
    var setup = Setups.normalize(setupList).find(function(item) { return item.id === String(id) })
    if (!setup) return setupRefuse("invalid", "That setup no longer exists.")
    var layout = Setups.sameSet(setupSet(), setup.monitors) ? Setups.toLayout(setup, monitors, lanes, "")
      : Setups.mapLayout(setup, monitors, lanes)
    if (!layout) return setupRefuse("invalid", "This setup does not fit the connected displays.")
    var result = previewSetup(layout.draft, layout.options)
    if (result !== "started")
      return setupRefuse(result, result === "busy" ? "Displays are busy. Try again in a moment." : "Could not preview this setup.")
    setupSettle.stop()
    setupEndSwitch()
    setupSourceId = setup.id
    setupMessage = ""
    return "started"
  }

  function setupRename(id, name) {
    if (!Setups.normalize(setupList).some(function(item) { return item.id === String(id) })) return "invalid"
    saveSetupList(Setups.rename(setupList, id, name))
    return "ok"
  }

  function setupDelete(id) {
    if (!Setups.normalize(setupList).some(function(item) { return item.id === String(id) })) return "invalid"
    saveSetupList(Setups.remove(setupList, id))
    return "ok"
  }
}
