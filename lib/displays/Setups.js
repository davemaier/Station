// Display setups: one remembered layout per set of connected monitors. A monitor is
// known by what it is (make, model, serial), never by the port it is plugged into.
// Pure functions; SetupController composes them with the display transaction.
// Identities and names are EDID or user text: they stay in JSON and argv, never Lua.

var MAX_IDENTITY = 128
var MAX_NAME = 40
var INTERNAL = /^(eDP|LVDS|DSI)-/

var MAX_SETUPS = 32
var MODES = ["extend", "mirror", "single"]
var MODE_TEXT = /^\d+x\d+@\d+(?:\.\d+)?Hz$/

function clean(value, max) {
  var text = value === undefined || value === null ? "" : String(value)
  return text.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max).trim()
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

// A kept layout (validated displays and the accepted options, by port) as a setup
// (by identity). Null when the layout names a port that is not connected.
function fromLayout(draft, options, monitors, now) {
  options = options || {}
  var ids = identities(monitors)
  var byName = {}
  ;(monitors || []).forEach(function(monitor, index) { byName[monitor.name] = { monitor: monitor, identity: ids[index] } })
  var enabledNames = Array.isArray(options.enabled) ? options.enabled : null
  var outputs = {}
  for (var i = 0; i < (draft || []).length; i++) {
    var display = draft[i], hit = byName[display.name]
    if (!hit) return null
    outputs[hit.identity] = {
      model: modelOf(hit.monitor), internal: INTERNAL.test(display.name), mode: String(display.mode),
      x: Math.round(Number(display.x) || 0), y: Math.round(Number(display.y) || 0),
      scale: Number(display.scale) || 1, transform: Number(display.transform) || 0,
      enabled: enabledNames ? enabledNames.indexOf(display.name) !== -1 : display.enabled !== false,
      bitdepth: Number(display.bitdepth) === 10 ? 10 : 8
    }
  }
  if (!Object.keys(outputs).length) return null
  function role(name) {
    return name && byName[name] && outputs[byName[name].identity] ? byName[name].identity : ""
  }
  var mode = MODES.indexOf(options.mode) !== -1 ? options.mode : "extend"
  return { id: "", name: "", monitors: setOf(monitors), usedAt: Number(now) || 0, mode: mode,
    singleTarget: mode === "single" ? role(options.singleTarget) : "",
    mirrorSource: mode === "mirror" ? role(options.mirrorSource) : "", outputs: outputs }
}

function cleanOutput(output) {
  if (!output || typeof output !== "object") return null
  var transform = Number(output.transform), scale = Number(output.scale)
  if (!MODE_TEXT.test(String(output.mode)) || !isFinite(Number(output.x)) || !isFinite(Number(output.y))
      || !(scale >= 0.25 && scale <= 8) || !Number.isInteger(transform) || transform < 0 || transform > 7
      || typeof output.enabled !== "boolean") return null
  return { model: clean(output.model, MAX_IDENTITY), internal: output.internal === true, mode: String(output.mode),
    x: Math.round(Number(output.x)), y: Math.round(Number(output.y)), scale: scale, transform: transform,
    enabled: output.enabled, bitdepth: Number(output.bitdepth) === 10 ? 10 : 8 }
}

// Identities are compared, never rewritten: a cleaned copy would no longer match.
function validIdentity(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value)
}

function cleanSetup(setup) {
  if (!setup || typeof setup !== "object" || Array.isArray(setup)) return null
  if (!Array.isArray(setup.monitors) || !setup.monitors.length || !setup.monitors.every(validIdentity)) return null
  if (MODES.indexOf(setup.mode) === -1) return null
  if (!setup.outputs || typeof setup.outputs !== "object" || Array.isArray(setup.outputs)) return null
  var monitors = setup.monitors.slice().sort()
  var outputs = {}
  Object.keys(setup.outputs).forEach(function(identity) {
    var output = monitors.indexOf(identity) !== -1 ? cleanOutput(setup.outputs[identity]) : null
    if (output) outputs[identity] = output
  })
  if (!Object.keys(outputs).length) return null
  var single = typeof setup.singleTarget === "string" ? setup.singleTarget : ""
  var mirror = typeof setup.mirrorSource === "string" ? setup.mirrorSource : ""
  if ((single && !outputs[single]) || (mirror && !outputs[mirror])) return null
  var usedAt = Number(setup.usedAt)
  return { id: /^[1-9]\d{0,8}$/.test(String(setup.id)) ? String(setup.id) : "", name: clean(setup.name, MAX_NAME),
    monitors: monitors, usedAt: isFinite(usedAt) ? usedAt : 0, mode: setup.mode,
    singleTarget: single, mirrorSource: mirror, outputs: outputs }
}

function maxId(items) {
  return items.reduce(function(max, setup) { return Math.max(max, Number(setup.id) || 0) }, 0)
}

// Drop malformed setups, keep the newest per set, most recently used first, at most
// MAX_SETUPS, and give every setup a unique numeric id.
function normalize(list) {
  var items = (Array.isArray(list) ? list : []).map(cleanSetup).filter(Boolean)
  items.sort(function(a, b) { return b.usedAt - a.usedAt })
  var out = []
  items.forEach(function(setup) {
    if (!out.some(function(kept) { return sameSet(kept.monitors, setup.monitors) })) out.push(setup)
  })
  out = out.slice(0, MAX_SETUPS)
  var seen = {}
  out.forEach(function(setup) {
    if (seen[setup.id]) setup.id = ""
    if (setup.id) seen[setup.id] = true
  })
  var next = maxId(out)
  out.forEach(function(setup) { if (!setup.id) { next += 1; setup.id = String(next) } })
  return out
}

function copyName(items, base) {
  var taken = {}
  items.forEach(function(setup) { taken[setup.name] = true })
  for (var n = 1; ; n++) {
    var suffix = n === 1 ? " copy" : " copy " + n
    var name = clean(base, MAX_NAME - suffix.length) + suffix
    if (!taken[name]) return name
  }
}

// Record a kept setup. The same set replaces its setup and keeps id and name. A new
// set made from a setup applied by hand (sourceId) is named as that setup's copy.
function remember(list, setup, sourceId) {
  var items = normalize(list)
  var next = cleanSetup(Object.assign({}, setup, { id: "", name: "" }))
  if (!next) return items
  var index = -1
  items.forEach(function(item, i) { if (sameSet(item.monitors, next.monitors)) index = i })
  if (index !== -1) {
    next.id = items[index].id
    next.name = items[index].name
    items[index] = next
  } else {
    next.id = String(maxId(items) + 1)
    var source = sourceId ? items.find(function(item) { return item.id === String(sourceId) }) : null
    next.name = source && source.name ? copyName(items, source.name) : ""
    items.push(next)
  }
  return normalize(items)
}

function rename(list, id, name) {
  return normalize(list).map(function(setup) {
    if (setup.id === String(id)) setup.name = clean(name, MAX_NAME)
    return setup
  })
}

function remove(list, id) {
  return normalize(list).filter(function(setup) { return setup.id !== String(id) })
}

function findSet(list, set) {
  return normalize(list).find(function(setup) { return sameSet(setup.monitors, set) }) || null
}

if (typeof module !== "undefined") module.exports = {
  MAX_NAME: MAX_NAME, MAX_SETUPS: MAX_SETUPS, INTERNAL: INTERNAL,
  clean: clean, modelOf: modelOf, identities: identities, setOf: setOf, sameSet: sameSet,
  displayName: displayName, parseMode: parseMode, logicalSize: logicalSize,
  fromLayout: fromLayout, normalize: normalize, remember: remember, rename: rename, remove: remove,
  findSet: findSet
}
