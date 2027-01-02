/**
 * Non-exclusive hardware axis monitor for HID flight controllers.
 * Independent of manufacturer, SimConnect and the 50 Hz vibration write loop.
 * Vibration output remains limited to the WINCTRL devices opened by the bridge.
 *
 * Production Windows acquisition uses the documented user-mode HID APIs:
 * HidD_GetPreparsedData, HidP_GetCaps, HidP_GetValueCaps, HidP_GetUsageValue
 * and HidP_GetScaledUsageValue. Report-descriptor parsing remains available
 * for mocked tests.
 */

'use strict'

const {
  parseHidReportDescriptor,
  decodeHidInputReport,
  normalizeHardwareAxis,
  axisName,
} = require('./hid-report')
const {
  emptyAssignment,
  normalizeAssignment,
  resolveHardwareRoles,
} = require('./hardware-roles')

const WINWING_VID = 0x4098
const HARDWARE_STALE_MS = 500
// A 33 ms request measured about 22 Hz on Windows. 16 ms stays at or above 30 Hz.
const HARDWARE_POLL_MS = 16
const HARDWARE_UI_PUBLISH_MS = 16
const HARDWARE_DRAIN_LIMIT = 128
const HARDWARE_REDISCOVER_MS = 3000
const HARDWARE_ERROR_COOLDOWN_MS = 5000
const HARDWARE_MAX_DEVICES = 24

const GENERIC_CONTROLLER_USAGES = new Set([0x04, 0x05, 0x08])
const SIMULATION_FLIGHT_USAGES = new Set([0x01, 0x09, 0x0a, 0x20, 0x21, 0x24])

/** Kept for documentation of the vibration devices. Diagnostics are not limited to these PIDs. */
const HARDWARE_DEVICES = Object.freeze([
  { id: 'throttle', pid: 0xbd64, name: 'Throttle Base II' },
  { id: 'joystick', pid: 0xbea8, name: 'Joystick Base 2' },
])

function hexId(value) {
  return (Number(value) || 0).toString(16).toUpperCase().padStart(4, '0')
}

function isKnownFlightUsage(usagePage, usage) {
  if (usagePage === 0x01 && GENERIC_CONTROLLER_USAGES.has(usage)) return true
  if (usagePage === 0x02 && SIMULATION_FLIGHT_USAGES.has(usage)) return true
  return false
}

function isFlightControllerInterface(info) {
  if (!info || !info.path) return false
  return isKnownFlightUsage(Number(info.usagePage) || 0, Number(info.usage) || 0)
}

function deviceIdentity(info, ordinal) {
  const serial = typeof info.serialNumber === 'string' ? info.serialNumber.trim() : ''
  return [
    hexId(info.vendorId),
    hexId(info.productId),
    serial || `slot${ordinal}`,
    Number(info.usagePage) || 0,
    Number(info.usage) || 0,
    info.interface == null ? 'na' : String(info.interface),
  ].join(':')
}

function deviceLabel(info) {
  const product = typeof info.product === 'string' ? info.product.trim() : ''
  if (product) return product
  return `HID ${hexId(info.vendorId)}:${hexId(info.productId)}`
}

function createEmptyRoles() {
  const roles = {}
  for (const role of ['roll', 'pitch', 'yaw', 'throttle', 'throttleLeft', 'throttleRight']) {
    roles[role] = {
      value: null,
      deviceId: null,
      usagePage: null,
      usage: null,
      index: null,
      name: null,
      invert: false,
      source: 'none',
    }
  }
  return roles
}

function createEmptyHardwareSnapshot() {
  return {
    source: 'hid',
    available: false,
    stale: true,
    updatedAt: 0,
    devices: [],
    roles: createEmptyRoles(),
    assignmentSource: {
      roll: 'none',
      pitch: 'none',
      yaw: 'none',
      throttle: 'none',
      throttleLeft: 'none',
      throttleRight: 'none',
    },
    fallback: { active: false, reason: null },
    transmission: { sidecar: true, devices: 0, available: false },
    joystick: { connected: false, available: false, x: null, y: null },
    throttle: { connected: false, available: false, x: null, y: null, axes: [] },
  }
}

function descriptorHasAxes(parsed) {
  return (parsed.fields || []).some((field) => !field.isConstant && axisName(field.usagePage, field.usage))
}

function normalizeDecodedAxes(axes) {
  return (axes || []).map((axis) => ({
    ...axis,
    usagePage: axis.usagePage == null ? 0x01 : axis.usagePage,
    index: axis.index || 0,
    normalized: axis.valid ? normalizeHardwareAxis(axis, { bipolar: axis.logicalMin < 0 }) : null,
  }))
}

function capabilityAxes(axes) {
  const seen = new Map()
  return (axes || [])
    .filter((axis) => axis && axis.absolute !== false && axisName(axis.usagePage, axis.usage))
    .map((axis) => {
      const key = `${axis.usagePage}:${axis.usage}`
      const index = axis.index == null ? (seen.get(key) || 0) : axis.index
      seen.set(key, index + 1)
      return {
        usagePage: axis.usagePage,
        usage: axis.usage,
        name: axis.name || axisName(axis.usagePage, axis.usage),
        index,
        raw: null,
        scaled: null,
        logicalMin: axis.logicalMin,
        logicalMax: axis.logicalMax,
        valid: false,
        normalized: null,
      }
    })
}

function mergeAxisValues(capabilities, decoded) {
  const values = new Map((decoded || []).map((axis) => [`${axis.usagePage}:${axis.usage}:${axis.index || 0}`, axis]))
  return (capabilities || []).map((axis) => {
    const live = values.get(`${axis.usagePage}:${axis.usage}:${axis.index || 0}`)
    if (!live) return { ...axis, raw: null, scaled: null, valid: false, normalized: null }
    return normalizeDecodedAxes([live])[0]
  })
}

function rejectReason(info, query) {
  if (!info || !info.path) return 'missing HID path'
  if (query && query.ok === false) return query.error || 'HidD/HidP query failed'
  const usagePage = query && query.caps ? query.caps.usagePage : info.usagePage
  const usage = query && query.caps ? query.caps.usage : info.usage
  const axes = query && query.ok ? capabilityAxes(query.axes) : []
  if (axes.length) return null
  if (isKnownFlightUsage(Number(usagePage) || 0, Number(usage) || 0)) {
    return 'flight collection has no readable analog axes'
  }
  if (usagePage == null && usage == null) return 'HID usage unavailable and no analog axes reported'
  return `rejected usage page 0x${hexId(usagePage)} usage 0x${hexId(usage)}`
}

function createHardwareMonitor(options = {}) {
  const now = options.now || (() => Date.now())
  const log = typeof options.logger === 'function' ? options.logger : () => {}
  const hid = options.hid
  const readDescriptor = options.readDescriptor
  const winmm = options.winmm
  const pollMs = options.pollMs || HARDWARE_POLL_MS
  const rediscoverMs = options.rediscoverMs || HARDWARE_REDISCOVER_MS
  const staleMs = options.staleMs || HARDWARE_STALE_MS
  const descriptorMode = typeof readDescriptor === 'function' || options.useDescriptor === true

  const sessions = new Map()
  const errorLogAt = {}
  let assignment = emptyAssignment()
  let pollTimer = null
  let rediscoverTimer = null
  let started = false
  let lastSnapshot = createEmptyHardwareSnapshot()
  let lastWinmm = []
  let lastAudit = []
  let lastFallback = { active: false, reason: null }

  function logError(key, message) {
    const t = now()
    if ((errorLogAt[key] || 0) + HARDWARE_ERROR_COOLDOWN_MS > t) return
    errorLogAt[key] = t
    log('error', `[HID-IN] ${message}`)
  }

  function loadHid() {
    if (hid) return hid
    return require('node-hid')
  }

  function loadUserHid() {
    if (options.userHid) return options.userHid
    if (descriptorMode) return null
    if (process.platform !== 'win32') return null
    try {
      const { getHidUserApi } = require('./hid-user')
      return getHidUserApi()
    } catch (err) {
      logError('hid-user', `User-mode HID APIs unavailable: ${err.message}`)
      return null
    }
  }

  function loadWinmm() {
    if (winmm) return winmm
    if (options.disableWinmm) return null
    if (process.platform !== 'win32') return null
    try {
      const { createWinmmJoystickReader } = require('./winmm-joystick')
      return createWinmmJoystickReader()
    } catch (err) {
      logError('winmm', `Windows joystick API unavailable: ${err.message}`)
      return null
    }
  }

  function defaultReadDescriptor(info) {
    if (info && info.reportDescriptor) return info.reportDescriptor
    if (typeof readDescriptor === 'function') return readDescriptor(info)
    return null
  }

  function queryPath(info) {
    if (typeof options.queryCollection === 'function') return options.queryCollection(info)
    const api = loadUserHid()
    if (!api || typeof api.queryCollection !== 'function') {
      return { ok: false, error: 'HidD/HidP query unavailable' }
    }
    try {
      return api.queryCollection(info.path)
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  function closeSession(id, reason) {
    const session = sessions.get(id)
    if (!session) return
    if (session.reader) {
      try { session.reader.close() } catch (_) {}
    }
    if (session.device) {
      try { session.device.removeAllListeners?.('error') } catch (_) {}
      try { session.device.removeAllListeners?.('data') } catch (_) {}
      try { session.device.close() } catch (_) {}
    }
    sessions.delete(id)
    if (reason) logError(`drop-${id}`, `Closed ${session.name}: ${reason}`)
  }

  function applyReport(session, report) {
    let decoded
    if (session.reader && typeof session.reader.decode === 'function') {
      decoded = session.reader.decode(report)
    } else {
      decoded = decodeHidInputReport(session.parsed, report)
    }
    if (!decoded || !decoded.ok) {
      session.invalidCount += 1
      session.lastDecodeError = decoded && decoded.reason ? decoded.reason : 'decode failed'
      return
    }
    session.lastReportAt = now()
    session.lastDecodeError = null
    session.axes = session.capabilities
      ? mergeAxisValues(session.capabilities, decoded.axes)
      : normalizeDecodedAxes(decoded.axes)
  }

  function listEnumerated(list) {
    const ordinals = new Map()
    return (list || []).slice(0, 64).map((info) => {
      const group = `${info.vendorId}:${info.productId}:${info.serialNumber || ''}:${info.usagePage}:${info.usage}`
      const ordinal = ordinals.get(group) || 0
      ordinals.set(group, ordinal + 1)
      return { info, id: deviceIdentity(info, ordinal) }
    })
  }

  function auditInterface(candidate) {
    const info = candidate.info
    const record = {
      id: candidate.id,
      name: deviceLabel(info),
      vendorId: info.vendorId,
      productId: info.productId,
      path: info.path || null,
      usagePage: info.usagePage == null ? null : info.usagePage,
      usage: info.usage == null ? null : info.usage,
      retained: false,
      reason: null,
      error: null,
      access: null,
      caps: null,
      axes: [],
    }
    if (!info.path) {
      record.reason = 'missing HID path'
      return record
    }
    if (descriptorMode) {
      if (!isFlightControllerInterface(info)) {
        record.reason = rejectReason(info, null)
        return record
      }
      record.retained = true
      record.reason = 'descriptor test path'
      return record
    }
    const query = queryPath(info)
    record.access = query.access || null
    record.caps = query.caps || null
    record.axes = query.ok ? capabilityAxes(query.axes) : []
    if (query.caps) {
      record.usagePage = query.caps.usagePage
      record.usage = query.caps.usage
    }
    if (!query.ok) {
      record.error = query.error
      record.reason = query.error || 'HidD/HidP query failed'
      return record
    }
    const reason = rejectReason(info, query)
    if (reason) {
      record.reason = reason
      return record
    }
    record.retained = true
    record.reason = isKnownFlightUsage(record.usagePage, record.usage)
      ? 'flight-controller collection with analog axes'
      : 'collection exposes absolute analog axes'
    record._query = query
    return record
  }

  function openHidDevice(candidate, audit) {
    if (sessions.has(candidate.id)) return true
    const info = candidate.info
    try {
      if (!descriptorMode) {
        const api = loadUserHid()
        const opener = options.openReader || (api && api.openReader && api.openReader.bind(api))
        if (!opener) throw new Error('HID reader unavailable')
        const reader = opener(info.path)
        const capabilities = capabilityAxes(reader.axes || (audit && audit.axes) || [])
        if (!capabilities.length) {
          reader.close()
          logError(`axes-${candidate.id}`, `${deviceLabel(info)}: HID capabilities have no readable axes`)
          return false
        }
        const session = {
          id: candidate.id,
          kind: 'hid',
          name: deviceLabel(info),
          vendorId: info.vendorId,
          productId: info.productId,
          path: info.path,
          reader,
          device: null,
          capabilities,
          axes: capabilities,
          lastReportAt: 0,
          invalidCount: 0,
          lastDecodeError: null,
        }
        sessions.set(candidate.id, session)
        log('info', `[HID-IN] Opened ${session.name} for axis diagnostics`)
        return true
      }

      let HID
      try {
        HID = loadHid()
      } catch (err) {
        logError('load', `HID module unavailable: ${err.message}`)
        return false
      }
      const rawDescriptor = defaultReadDescriptor(info)
      if (!rawDescriptor) {
        logError(`desc-${candidate.id}`, `${deviceLabel(info)}: report descriptor unavailable`)
        return false
      }
      const parsed = parseHidReportDescriptor(rawDescriptor)
      if (!descriptorHasAxes(parsed)) {
        logError(`axes-${candidate.id}`, `${deviceLabel(info)}: descriptor has no readable axes`)
        return false
      }
      const device = new HID.HID(info.path, { nonExclusive: true })
      const capabilities = capabilityAxes(parsed.fields
        .filter((field) => !field.isConstant)
        .map((field) => ({
          usagePage: field.usagePage,
          usage: field.usage,
          name: axisName(field.usagePage, field.usage),
          logicalMin: field.logicalMin,
          logicalMax: field.logicalMax,
          absolute: true,
        })))
      const session = {
        id: candidate.id,
        kind: 'hid',
        name: deviceLabel(info),
        vendorId: info.vendorId,
        productId: info.productId,
        path: info.path,
        device,
        parsed,
        capabilities,
        axes: capabilities,
        lastReportAt: 0,
        invalidCount: 0,
        lastDecodeError: null,
      }
      if (typeof device.on === 'function') {
        device.on('error', (err) => {
          logError(`err-${candidate.id}`, `${session.name}: ${err && err.message ? err.message : 'error'}`)
          closeSession(candidate.id, 'device error')
        })
        device.on('data', (data) => applyReport(session, data))
      }
      if (typeof device.setNonBlocking === 'function') {
        try { device.setNonBlocking(true) } catch (_) {}
      }
      sessions.set(candidate.id, session)
      log('info', `[HID-IN] Opened ${session.name} for axis diagnostics`)
      return true
    } catch (err) {
      logError(`open-${candidate.id}`, `Could not open ${deviceLabel(info)} for input: ${err.message}`)
      if (audit) audit.error = err.message
      return false
    }
  }

  function refreshWinmm() {
    const reader = loadWinmm()
    if (!reader || typeof reader.listJoysticks !== 'function') {
      lastWinmm = []
      return
    }
    try {
      lastWinmm = reader.listJoysticks() || []
    } catch (err) {
      lastWinmm = []
      logError('winmm-read', `Windows joystick read failed: ${err.message}`)
    }
  }

  function uniqueWinmmMatch(vendorId, productId) {
    const matches = lastWinmm.filter((item) => item.vendorId === vendorId && item.productId === productId)
    return matches.length === 1 ? matches[0] : null
  }

  function winmmAxes(joy) {
    return normalizeDecodedAxes((joy.axes || []).map((axis, index) => ({
      ...axis,
      usagePage: axis.usagePage || 0,
      usage: axis.usage || (index + 1),
      index: 0,
    })))
  }

  function openWinmmFallbacks(openedVendorProducts) {
    let used = false
    for (const joy of lastWinmm) {
      const key = `${joy.vendorId}:${joy.productId}`
      if (openedVendorProducts.has(key)) continue
      const same = lastWinmm.filter((item) => item.vendorId === joy.vendorId && item.productId === joy.productId)
      if (same.length !== 1) continue
      const id = `winmm:${hexId(joy.vendorId)}:${hexId(joy.productId)}:${joy.id}`
      const existing = sessions.get(id)
      const axes = winmmAxes(joy)
      const session = existing || {
        id,
        kind: 'winmm',
        name: joy.name,
        vendorId: joy.vendorId,
        productId: joy.productId,
        windowsJoystickId: joy.id,
        device: null,
        capabilities: axes,
        axes: [],
        lastReportAt: 0,
        invalidCount: 0,
      }
      session.axes = axes
      session.capabilities = axes
      session.lastReportAt = now()
      session.windowsJoystickId = joy.id
      sessions.set(id, session)
      used = true
    }
    lastFallback = used
      ? { active: true, reason: 'HID open failed or no HID axes; unique WinMM manufacturer/product match' }
      : { active: false, reason: lastWinmm.length ? 'WinMM devices present but unused because HID acquisition succeeded or the match was not unique' : 'WinMM reported no joysticks' }
  }

  function pollReads() {
    refreshWinmm()
    for (const session of sessions.values()) {
      if (session.kind === 'winmm') {
        const joy = lastWinmm.find((item) => item.id === session.windowsJoystickId)
        if (!joy) {
          closeSession(session.id, 'disconnected')
          continue
        }
        session.axes = winmmAxes(joy)
        session.lastReportAt = now()
        continue
      }
      try {
        const reader = session.reader && typeof session.reader.readTimeout === 'function'
          ? session.reader
          : session.device
        if (!reader || typeof reader.readTimeout !== 'function') continue
        let latest = null
        for (let i = 0; i < HARDWARE_DRAIN_LIMIT; i++) {
          const data = reader.readTimeout(0)
          if (!data || !data.length) break
          latest = data
        }
        if (latest) applyReport(session, latest)
      } catch (err) {
        logError(`read-${session.id}`, `${session.name} read failed: ${err.message}`)
        closeSession(session.id, 'read failed')
      }
    }
  }

  function rediscover() {
    refreshWinmm()
    let enumerated = []
    try {
      const HID = loadHid()
      enumerated = listEnumerated(HID.devices() || [])
    } catch (err) {
      logError('enum', `HID enumeration failed: ${err.message}`)
    }
    lastAudit = enumerated.map(auditInterface)
    const candidates = lastAudit.filter((item) => item.retained).slice(0, HARDWARE_MAX_DEVICES)
    const present = new Set(candidates.map((item) => item.id))
    for (const id of [...sessions.keys()]) {
      const session = sessions.get(id)
      if (session && session.kind === 'hid' && !present.has(id)) closeSession(id, 'disconnected')
    }
    const openedVendorProducts = new Set()
    for (const audit of candidates) {
      const candidate = enumerated.find((item) => item.id === audit.id)
      if (!candidate) continue
      if (!sessions.has(candidate.id)) {
        const opened = openHidDevice(candidate, audit)
        if (!opened) {
          audit.retained = false
          audit.reason = audit.error || audit.reason || 'open failed'
        }
      }
      if (sessions.has(candidate.id)) {
        openedVendorProducts.add(`${candidate.info.vendorId}:${candidate.info.productId}`)
      }
    }
    for (const id of [...sessions.keys()]) {
      const session = sessions.get(id)
      if (session && session.kind === 'winmm') {
        const key = `${session.vendorId}:${session.productId}`
        if (openedVendorProducts.has(key) || !lastWinmm.some((item) => item.id === session.windowsJoystickId)) {
          sessions.delete(id)
        }
      }
    }
    openWinmmFallbacks(openedVendorProducts)
    lastSnapshot = buildSnapshot()
  }

  function publishedAxes(session, stale) {
    const source = stale ? (session.capabilities || session.axes || []) : (session.axes || [])
    if (!stale) return source
    return source.map((axis) => ({
      ...axis,
      raw: null,
      scaled: null,
      valid: false,
      normalized: null,
    }))
  }

  function buildSnapshot() {
    const t = now()
    const devices = [...sessions.values()].map((session) => {
      const stale = !session.lastReportAt || (t - session.lastReportAt) > staleMs
      const match = session.kind === 'hid'
        ? uniqueWinmmMatch(session.vendorId, session.productId)
        : null
      const axes = publishedAxes(session, stale)
      return {
        id: session.id,
        name: session.name,
        vendorId: session.vendorId,
        productId: session.productId,
        pid: session.productId,
        connected: true,
        available: !stale && session.axes.some((axis) => axis.normalized != null),
        stale,
        source: session.kind,
        windowsJoystickId: session.kind === 'winmm'
          ? session.windowsJoystickId
          : (match ? match.id : null),
        axes,
      }
    })
    const resolved = resolveHardwareRoles(devices, assignment)
    const roll = resolved.roles.roll.value
    const pitch = resolved.roles.pitch.value
    const throttle = resolved.roles.throttle.value
    const throttleLeft = resolved.roles.throttleLeft.value
    const throttleRight = resolved.roles.throttleRight.value
    const snapshot = {
      source: 'hid',
      available: devices.some((item) => item.available),
      stale: devices.length === 0 || devices.every((item) => item.stale),
      updatedAt: t,
      devices,
      roles: resolved.roles,
      assignmentSource: resolved.assignmentSource,
      fallback: lastFallback,
      transmission: {
        sidecar: true,
        devices: devices.length,
        available: devices.some((item) => item.available),
      },
      joystick: {
        connected: devices.length > 0,
        available: roll != null && pitch != null,
        x: roll,
        y: pitch,
      },
      throttle: {
        connected: devices.length > 0,
        available: throttle != null || throttleLeft != null || throttleRight != null,
        x: throttleLeft != null ? throttleLeft : throttle,
        y: throttleRight,
        axes: [],
      },
    }
    lastSnapshot = snapshot
    return snapshot
  }

  function start() {
    if (started) return lastSnapshot
    started = true
    rediscover()
    pollTimer = setInterval(() => {
      pollReads()
      lastSnapshot = buildSnapshot()
    }, pollMs)
    rediscoverTimer = setInterval(rediscover, rediscoverMs)
    if (typeof pollTimer.unref === 'function') pollTimer.unref()
    if (typeof rediscoverTimer.unref === 'function') rediscoverTimer.unref()
    return lastSnapshot
  }

  function stop() {
    started = false
    if (pollTimer) clearInterval(pollTimer)
    if (rediscoverTimer) clearInterval(rediscoverTimer)
    pollTimer = null
    rediscoverTimer = null
    for (const id of [...sessions.keys()]) closeSession(id)
    lastSnapshot = createEmptyHardwareSnapshot()
  }

  function getSnapshot() {
    return buildSnapshot()
  }

  function getAudit() {
    return {
      interfaces: lastAudit.map((item) => {
        const copy = { ...item }
        delete copy._query
        return copy
      }),
      fallback: lastFallback,
      winmm: lastWinmm.map((item) => ({
        id: item.id,
        name: item.name,
        vendorId: item.vendorId,
        productId: item.productId,
        axes: (item.axes || []).map((axis) => ({
          name: axis.name,
          raw: axis.raw,
          logicalMin: axis.logicalMin,
          logicalMax: axis.logicalMax,
          valid: axis.valid,
        })),
      })),
    }
  }

  function setAssignment(next) {
    assignment = normalizeAssignment(next)
    lastSnapshot = buildSnapshot()
    return assignment
  }

  /** Test helper: inject a decoded report for an already opened mock device. */
  function ingestReport(id, report) {
    const session = sessions.get(id) || [...sessions.values()].find((item) => item.path === id || item.productId === id)
    if (!session || session.kind !== 'hid') return false
    applyReport(session, report)
    lastSnapshot = buildSnapshot()
    return true
  }

  return {
    start,
    stop,
    getSnapshot,
    getAudit,
    setAssignment,
    ingestReport,
    rediscover,
    _sessions: sessions,
  }
}

module.exports = {
  WINWING_VID,
  HARDWARE_DEVICES,
  HARDWARE_STALE_MS,
  HARDWARE_POLL_MS,
  HARDWARE_UI_PUBLISH_MS,
  HARDWARE_DRAIN_LIMIT,
  isFlightControllerInterface,
  isKnownFlightUsage,
  deviceIdentity,
  createEmptyHardwareSnapshot,
  createHardwareMonitor,
  rejectReason,
}
