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

// The same rule as Model.currentMode: the offered mode closest to what runs now.
function currentMode(monitor) {
  var best = "", distance = Infinity
  ;(monitor.availableModes || []).forEach(function(value) {
    var mode = parseMode(value)
    if (!mode || mode.width !== Number(monitor.width) || mode.height !== Number(monitor.height)) return
    var gap = Math.abs(mode.refresh - Number(monitor.refreshRate))
    if (gap < distance) { distance = gap; best = String(value) }
  })
  return best || String((monitor.availableModes || [])[0] || "")
}

// The same rule as Model.bitDepth.
function bitDepthOf(monitor) {
  return /2101010$/.test(String(monitor && monitor.currentFormat || "")) ? 10 : 8
}

// The saved mode when offered, else the same resolution at the nearest refresh, else
// the mode that runs now. The draft must hold an exact element of availableModes.
function modeFor(monitor, saved) {
  var modes = (monitor.availableModes || []).map(String)
  if (modes.indexOf(String(saved)) !== -1) return String(saved)
  var want = parseMode(saved), best = "", distance = Infinity
  if (want) modes.forEach(function(value) {
    var mode = parseMode(value)
    if (!mode || mode.width !== want.width || mode.height !== want.height) return
    var gap = Math.abs(mode.refresh - want.refresh)
    if (gap < distance) { distance = gap; best = value }
  })
  return best || currentMode(monitor)
}

function sameResolution(a, b) {
  var first = parseMode(a), second = parseMode(b)
  return !!first && !!second && first.width === second.width && first.height === second.height
}

function validLane(lanes, name) {
  var lane = Number(lanes && lanes[name])
  return Number.isInteger(lane) && lane >= 1 && lane <= 4 ? lane : 0
}

// One draft entry, with the fields DisplayController.syncDisplayDraft yields.
function entry(monitor, lane, values) {
  return { name: monitor.name, description: monitor.description || monitor.model || "",
    width: Number(monitor.width), height: Number(monitor.height), refreshRate: Number(monitor.refreshRate),
    availableModes: monitor.availableModes || [], mode: values.mode, x: values.x, y: values.y,
    scale: values.scale, transform: values.transform, bitdepth: values.bitdepth,
    enabled: values.enabled, lane: lane }
}

// A saved output on a connected monitor. The scale stays only with its resolution.
function resolved(monitor, lane, saved, identical, enabled) {
  var mode = modeFor(monitor, saved.mode)
  return entry(monitor, lane, { mode: mode, x: saved.x, y: saved.y,
    scale: sameResolution(mode, saved.mode) ? saved.scale : Number(monitor.scale) || 1,
    transform: saved.transform, bitdepth: identical ? saved.bitdepth : bitDepthOf(monitor), enabled: enabled })
}

function byPosition(a, b) { return a.x - b.x || a.y - b.y }

function rectangle(display) {
  var size = logicalSize(display)
  return { x: display.x, y: display.y, width: size.width, height: size.height }
}

function overlaps(displays) {
  var rects = displays.map(rectangle)
  for (var i = 0; i < rects.length; i++) for (var j = i + 1; j < rects.length; j++) {
    var a = rects[i], b = rects[j]
    if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) return true
  }
  return false
}

// Station refuses an overlapping Extend layout. Pack the enabled outputs side by side,
// in their left-to-right order, top-aligned at the layout's origin.
function pack(draft, mode) {
  if (mode !== "extend") return
  var active = draft.filter(function(display) { return display.enabled }).sort(byPosition)
  if (!overlaps(active)) return
  var x = Math.min.apply(null, active.map(function(display) { return display.x }))
  var y = Math.min.apply(null, active.map(function(display) { return display.y }))
  active.forEach(function(display) {
    display.x = x
    display.y = y
    x += Math.round(logicalSize(display).width)
  })
}

// Roles must point at an enabled output. A missing one falls to the internal panel when
// preferInternal, else to the leftmost enabled output. No enabled output, no layout.
function finish(draft, mode, singleTarget, mirrorSource, preferInternal) {
  var active = draft.filter(function(display) { return display.enabled })
  if (!active.length) return null
  var internal = preferInternal ? active.find(function(display) { return INTERNAL.test(display.name) }) : null
  var fallback = (internal || active.slice().sort(byPosition)[0]).name
  function usable(name) { return !!name && active.some(function(display) { return display.name === name }) }
  pack(draft, mode)
  return { draft: draft, options: { mode: mode,
    singleTarget: mode === "single" ? (usable(singleTarget) ? singleTarget : fallback) : "",
    mirrorSource: mode === "mirror" ? (usable(mirrorSource) ? mirrorSource : fallback) : "",
    enabled: active.map(function(display) { return display.name }) } }
}

function nameOf(monitors, ids, identity) {
  var index = identity ? ids.indexOf(identity) : -1
  return index === -1 ? "" : monitors[index].name
}

// The setup of exactly this set, on the ports its monitors use now. offOutput is the
// output Omarchy's internal-disable flag turns off: Omarchy's choice wins.
function toLayout(setup, monitors, lanes, offOutput) {
  if (!setup || !setup.outputs || !sameSet(setOf(monitors), setup.monitors)) return null
  var ids = identities(monitors)
  var draft = []
  for (var i = 0; i < monitors.length; i++) {
    var saved = setup.outputs[ids[i]], lane = validLane(lanes, monitors[i].name)
    if (!saved || !lane) return null
    draft.push(resolved(monitors[i], lane, saved, true, saved.enabled && monitors[i].name !== offOutput))
  }
  return finish(draft, setup.mode, nameOf(monitors, ids, setup.singleTarget),
    nameOf(monitors, ids, setup.mirrorSource), false)
}

// A setup on other monitors: pair saved outputs with connected ones by identity, then
// internal panel, then model, then the rest by saved position against lane order.
function mapLayout(setup, monitors, lanes) {
  if (!setup || !setup.outputs) return null
  var managed = (monitors || []).filter(function(monitor) { return validLane(lanes, monitor.name) })
  if (!managed.length) return null
  var ids = identities(monitors)
  var idOf = {}
  ;(monitors || []).forEach(function(monitor, index) { idOf[monitor.name] = ids[index] })
  var keys = Object.keys(setup.outputs), pairs = {}, taken = {}
  function pair(test) {
    managed.forEach(function(monitor) {
      if (pairs[monitor.name]) return
      var key = keys.find(function(candidate) { return !taken[candidate] && test(setup.outputs[candidate], candidate, monitor) })
      if (key) { pairs[monitor.name] = key; taken[key] = true }
    })
  }
  pair(function(saved, key, monitor) { return key === idOf[monitor.name] })
  pair(function(saved, key, monitor) { return saved.internal && INTERNAL.test(monitor.name) })
  pair(function(saved, key, monitor) { return !!saved.model && saved.model === modelOf(monitor) })
  var restKeys = keys.filter(function(key) { return !taken[key] }).sort(function(a, b) {
    return byPosition(setup.outputs[a], setup.outputs[b])
  })
  managed.filter(function(monitor) { return !pairs[monitor.name] }).sort(function(a, b) {
    return validLane(lanes, a.name) - validLane(lanes, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  }).forEach(function(monitor, index) {
    if (index < restKeys.length) pairs[monitor.name] = restKeys[index]
  })
  var draft = managed.map(function(monitor) {
    var key = pairs[monitor.name]
    return key ? resolved(monitor, validLane(lanes, monitor.name), setup.outputs[key], key === idOf[monitor.name],
      setup.outputs[key].enabled) : null
  })
  var placed = draft.filter(function(display) { return display && display.enabled })
  var right = placed.length ? Math.max.apply(null, placed.map(function(display) {
    return display.x + Math.round(logicalSize(display).width) })) : 0
  var top = placed.length ? Math.min.apply(null, placed.map(function(display) { return display.y })) : 0
  draft = draft.map(function(display, index) {
    if (display) return display
    var monitor = managed[index], mode = currentMode(monitor)
    var extra = entry(monitor, validLane(lanes, monitor.name), { mode: mode, x: right, y: top,
      scale: Number(monitor.scale) || 1, transform: Number(monitor.transform) || 0, bitdepth: bitDepthOf(monitor),
      enabled: setup.mode !== "single" })
    if (extra.enabled) right += Math.round(logicalSize(extra).width)
    return extra
  })
  function role(identity) {
    var name = Object.keys(pairs).find(function(candidate) { return pairs[candidate] === identity })
    return identity && name ? name : ""
  }
  return finish(draft, setup.mode, role(setup.singleTarget), role(setup.mirrorSource), true)
}

// The state each output gets, by the rule MonitorsLua.runtimeModeStates applies.
function modeStates(draft, options) {
  var names = draft.map(function(display) { return display.name })
  var laneOf = {}
  draft.forEach(function(display) { laneOf[display.name] = Number(display.lane) || 0 })
  var enabled = Array.isArray(options.enabled) ? options.enabled.filter(function(name) { return names.indexOf(name) !== -1 }) : names
  if (!enabled.length) enabled = names
  var byLane = enabled.slice().sort(function(a, b) { return laneOf[a] - laneOf[b] })
  var mode = options.mode || "extend"
  var target = mode === "single" && enabled.indexOf(options.singleTarget) !== -1 ? options.singleTarget : byLane[0]
  var source = mode === "mirror" ? (enabled.indexOf(options.mirrorSource) !== -1 ? options.mirrorSource : byLane[0]) : ""
  return names.map(function(name) {
    var on = mode === "single" ? name === target : enabled.indexOf(name) !== -1
    return { name: name, disabled: !on, mirror: mode === "mirror" && on && name !== source ? source : "" }
  })
}

// Whether the runtime differs from a layout. Hyprland reports no geometry of their own
// for disabled outputs and mirror sinks, so only their state is compared.
function differs(draft, options, monitors) {
  var byId = {}
  ;(monitors || []).forEach(function(monitor) { byId[String(monitor.id)] = monitor })
  return modeStates(draft, options || {}).some(function(state) {
    var monitor = (monitors || []).find(function(candidate) { return candidate.name === state.name })
    if (!monitor) return true
    var mirror = monitor.mirrorOf
    if (mirror === undefined || mirror === null || mirror === "" || mirror === "none" || String(mirror) === "-1") mirror = ""
    else mirror = byId[String(mirror)] ? byId[String(mirror)].name : String(mirror)
    if ((monitor.disabled === true) !== state.disabled || mirror !== state.mirror) return true
    if (state.disabled || state.mirror) return false
    var display = draft.find(function(candidate) { return candidate.name === state.name })
    var mode = parseMode(display.mode)
    return !mode || Number(monitor.width) !== mode.width || Number(monitor.height) !== mode.height
      || Math.abs(Number(monitor.refreshRate) - mode.refresh) > 0.5
      || Number(monitor.x) !== Number(display.x) || Number(monitor.y) !== Number(display.y)
      || Math.abs(Number(monitor.scale) - Number(display.scale)) > 0.001
      || (Number(monitor.transform) || 0) !== (Number(display.transform) || 0)
  })
}

function findSet(list, set) {
  return normalize(list).find(function(setup) { return sameSet(setup.monitors, set) }) || null
}

if (typeof module !== "undefined") module.exports = {
  MAX_NAME: MAX_NAME, MAX_SETUPS: MAX_SETUPS, INTERNAL: INTERNAL,
  clean: clean, modelOf: modelOf, identities: identities, setOf: setOf, sameSet: sameSet,
  displayName: displayName, parseMode: parseMode, logicalSize: logicalSize,
  fromLayout: fromLayout, normalize: normalize, remember: remember, rename: rename, remove: remove,
  findSet: findSet, toLayout: toLayout, mapLayout: mapLayout, differs: differs
}
