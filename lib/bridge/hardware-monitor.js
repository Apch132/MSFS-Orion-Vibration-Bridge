/**
 * Non-exclusive hardware axis monitor for HID flight controllers.
 * Independent of manufacturer, SimConnect and the 50 Hz vibration write loop.
 * Vibration output remains limited to the WINCTRL devices opened by the bridge.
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
const HARDWARE_POLL_MS = 33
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

function isFlightControllerInterface(info) {
  if (!info || !info.path) return false
  if (info.usagePage === 0x01 && GENERIC_CONTROLLER_USAGES.has(info.usage)) return true
  if (info.usagePage === 0x02 && SIMULATION_FLIGHT_USAGES.has(info.usage)) return true
  return false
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

function createHardwareMonitor(options = {}) {
  const now = options.now || (() => Date.now())
  const log = typeof options.logger === 'function' ? options.logger : () => {}
  const hid = options.hid
  const readDescriptor = options.readDescriptor
  const winmm = options.winmm
  const pollMs = options.pollMs || HARDWARE_POLL_MS
  const rediscoverMs = options.rediscoverMs || HARDWARE_REDISCOVER_MS
  const staleMs = options.staleMs || HARDWARE_STALE_MS

  const sessions = new Map()
  const errorLogAt = {}
  let assignment = emptyAssignment()
  let pollTimer = null
  let rediscoverTimer = null
  let started = false
  let lastSnapshot = createEmptyHardwareSnapshot()
  let lastWinmm = []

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
    if (process.platform !== 'win32' || !info || !info.path) return null
    const { createWindowsDescriptorReader } = require('./hid-windows')
    return createWindowsDescriptorReader().readReportDescriptor(info.path)
  }

  function closeSession(id, reason) {
    const session = sessions.get(id)
    if (!session) return
    if (session.device) {
      try { session.device.removeAllListeners?.('error') } catch (_) {}
      try { session.device.removeAllListeners?.('data') } catch (_) {}
      try { session.device.close() } catch (_) {}
    }
    sessions.delete(id)
    if (reason) logError(`drop-${id}`, `Closed ${session.name}: ${reason}`)
  }

  function applyReport(session, report) {
    const decoded = decodeHidInputReport(session.parsed, report)
    if (!decoded.ok) {
      session.invalidCount += 1
      return
    }
    session.lastReportAt = now()
    session.axes = normalizeDecodedAxes(decoded.axes)
  }

  function listCandidates(list) {
    const candidates = (list || []).filter(isFlightControllerInterface)
    const ordinals = new Map()
    return candidates.slice(0, HARDWARE_MAX_DEVICES).map((info) => {
      const group = `${info.vendorId}:${info.productId}:${info.serialNumber || ''}:${info.usagePage}:${info.usage}`
      const ordinal = ordinals.get(group) || 0
      ordinals.set(group, ordinal + 1)
      return { info, id: deviceIdentity(info, ordinal) }
    })
  }

  function openHidDevice(candidate) {
    if (sessions.has(candidate.id)) return true
    let HID
    try {
      HID = loadHid()
    } catch (err) {
      logError('load', `HID module unavailable: ${err.message}`)
      return false
    }
    const info = candidate.info
    try {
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
      const session = {
        id: candidate.id,
        kind: 'hid',
        name: deviceLabel(info),
        vendorId: info.vendorId,
        productId: info.productId,
        path: info.path,
        device,
        parsed,
        axes: [],
        lastReportAt: 0,
        invalidCount: 0,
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

  function openWinmmFallbacks(openedVendorProducts) {
    for (const joy of lastWinmm) {
      const key = `${joy.vendorId}:${joy.productId}`
      if (openedVendorProducts.has(key)) continue
      const same = lastWinmm.filter((item) => item.vendorId === joy.vendorId && item.productId === joy.productId)
      if (same.length !== 1) continue
      const id = `winmm:${hexId(joy.vendorId)}:${hexId(joy.productId)}:${joy.id}`
      const existing = sessions.get(id)
      const session = existing || {
        id,
        kind: 'winmm',
        name: joy.name,
        vendorId: joy.vendorId,
        productId: joy.productId,
        windowsJoystickId: joy.id,
        device: null,
        axes: [],
        lastReportAt: 0,
        invalidCount: 0,
      }
      session.axes = normalizeDecodedAxes(joy.axes)
      session.lastReportAt = now()
      session.windowsJoystickId = joy.id
      sessions.set(id, session)
    }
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
        session.axes = normalizeDecodedAxes(joy.axes)
        session.lastReportAt = now()
        continue
      }
      if (!session.device || typeof session.device.readTimeout !== 'function') continue
      try {
        const data = session.device.readTimeout(0)
        if (data && data.length) applyReport(session, data)
      } catch (err) {
        logError(`read-${session.id}`, `${session.name} read failed: ${err.message}`)
        closeSession(session.id, 'read failed')
      }
    }
  }

  function rediscover() {
    refreshWinmm()
    let candidates = []
    try {
      const HID = loadHid()
      candidates = listCandidates(HID.devices() || [])
    } catch (err) {
      logError('enum', `HID enumeration failed: ${err.message}`)
    }
    const present = new Set(candidates.map((item) => item.id))
    for (const id of [...sessions.keys()]) {
      const session = sessions.get(id)
      if (session && session.kind === 'hid' && !present.has(id)) closeSession(id, 'disconnected')
    }
    const openedVendorProducts = new Set()
    for (const candidate of candidates) {
      if (!sessions.has(candidate.id)) openHidDevice(candidate)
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

  function buildSnapshot() {
    const t = now()
    const devices = [...sessions.values()].map((session) => {
      const stale = !session.lastReportAt || (t - session.lastReportAt) > staleMs
      const match = session.kind === 'hid'
        ? uniqueWinmmMatch(session.vendorId, session.productId)
        : null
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
        axes: stale ? [] : session.axes,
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
  isFlightControllerInterface,
  deviceIdentity,
  createEmptyHardwareSnapshot,
  createHardwareMonitor,
}
