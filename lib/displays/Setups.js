// Display setups: one remembered layout per set of connected monitors. A monitor is
// known by what it is (make, model, serial), never by the port it is plugged into.
// Pure functions; SetupController composes them with the display transaction.
// Identities and names are EDID or user text: they stay in JSON and argv, never Lua.

var MAX_IDENTITY = 128
var MAX_NAME = 40
var INTERNAL = /^(eDP|LVDS|DSI)-/

function clean(value, max) {
  var text = value === undefined || value === null ? "" : String(value)
  return text.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max)
}

function modelOf(monitor) {
  var parts = [clean(monitor && monitor.make, MAX_IDENTITY), clean(monitor && monitor.model, MAX_IDENTITY)]
  return clean(parts.filter(Boolean).join(" "), MAX_IDENTITY)
}

function baseIdentity(monitor) {
  var description = clean(monitor && monitor.description, MAX_IDENTITY)
  var serial = clean(monitor && monitor.serial, MAX_IDENTITY)
  var model = modelOf(monitor)
  if (serial) return description || clean([model, serial].filter(Boolean).join(" "), MAX_IDENTITY)
  return model || description || "display"
}

// Two identical monitors without a serial can only be told apart by port.
function identities(monitors) {
  var base = (monitors || []).map(baseIdentity)
  var counts = {}
  base.forEach(function(value) { counts[value] = (counts[value] || 0) + 1 })
  return base.map(function(value, index) {
    return counts[value] > 1 ? value + "@" + String(monitors[index].name || "") : value
  })
}

// Every connected monitor counts, disabled and mirrored ones included.
function setOf(monitors) {
  return identities(monitors).slice().sort()
}

function sameSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function displayName(setup) {
  if (setup && setup.name) return setup.name
  var outputs = setup && setup.outputs ? setup.outputs : {}
  return Object.keys(outputs).map(function(identity) {
    return { identity: identity, output: outputs[identity] }
  }).sort(function(a, b) {
    return (Number(a.output.x) || 0) - (Number(b.output.x) || 0) || (Number(a.output.y) || 0) - (Number(b.output.y) || 0)
  }).map(function(item) {
    return item.output.internal ? "Laptop" : item.output.model || item.identity
  }).join(" + ")
}

function parseMode(mode) {
  var match = String(mode || "").match(/^(\d+)x(\d+)@(\d+(?:\.\d+)?)Hz$/)
  return match ? { width: Number(match[1]), height: Number(match[2]), refresh: Number(match[3]) } : null
}

// The same rule as Model.logicalSize: Hyprland's logical size, swapped when rotated.
function logicalSize(display) {
  var scale = Number(display.scale) || 1
  var mode = parseMode(display.mode)
  var width = (mode ? mode.width : Number(display.width)) / scale
  var height = (mode ? mode.height : Number(display.height)) / scale
  if ([1, 3, 5, 7].indexOf(Number(display.transform)) !== -1) {
    var swap = width; width = height; height = swap
  }
  return { width: width, height: height }
}

if (typeof module !== "undefined") module.exports = {
  MAX_NAME: MAX_NAME, INTERNAL: INTERNAL,
  clean: clean, modelOf: modelOf, identities: identities, setOf: setOf, sameSet: sameSet,
  displayName: displayName, parseMode: parseMode, logicalSize: logicalSize
}
