/**
 * Non-exclusive hardware axis monitor for supported WINCTRL devices.
 * Independent of SimConnect and of the 50 Hz vibration write loop.
 */

'use strict'

const {
  parseHidReportDescriptor,
  decodeHidInputReport,
  normalizeHardwareAxis,
} = require('./hid-report')

const WINWING_VID = 0x4098
const HARDWARE_STALE_MS = 500
const HARDWARE_POLL_MS = 33
const HARDWARE_REDISCOVER_MS = 3000
const HARDWARE_ERROR_COOLDOWN_MS = 5000

const HARDWARE_DEVICES = Object.freeze([
  { id: 'throttle', pid: 0xbd64, name: 'Throttle Base II' },
  { id: 'joystick', pid: 0xbea8, name: 'Joystick Base 2' },
])

function emptyDeviceState(cfg) {
  return {
    id: cfg.id,
    name: cfg.name,
    pid: cfg.pid,
    connected: false,
    available: false,
    stale: true,
    axes: [],
  }
}

function createEmptyHardwareSnapshot() {
  return {
    source: 'hid',
    available: false,
    stale: true,
    updatedAt: 0,
    devices: HARDWARE_DEVICES.map(emptyDeviceState),
    joystick: { connected: false, available: false, x: null, y: null },
    throttle: { connected: false, available: false, x: null, y: null, axes: [] },
  }
}

function axisByName(axes, name) {
  return (axes || []).find((axis) => axis.name === name && axis.valid !== false) || null
}

function createHardwareMonitor(options = {}) {
  const now = options.now || (() => Date.now())
  const log = typeof options.logger === 'function' ? options.logger : () => {}
  const hid = options.hid
  const readDescriptor = options.readDescriptor
  const pollMs = options.pollMs || HARDWARE_POLL_MS
  const rediscoverMs = options.rediscoverMs || HARDWARE_REDISCOVER_MS
  const staleMs = options.staleMs || HARDWARE_STALE_MS

  const sessions = new Map()
  const errorLogAt = {}
  let pollTimer = null
  let rediscoverTimer = null
  let started = false
  let lastSnapshot = createEmptyHardwareSnapshot()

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

  function defaultReadDescriptor(info) {
    if (info && info.reportDescriptor) return info.reportDescriptor
    if (typeof readDescriptor === 'function') return readDescriptor(info)
    if (process.platform !== 'win32' || !info || !info.path) return null
    const { createWindowsDescriptorReader } = require('./hid-windows')
    return createWindowsDescriptorReader().readReportDescriptor(info.path)
  }

  function pickInterface(list, pid) {
    const matches = list.filter((item) => item.vendorId === WINWING_VID && item.productId === pid)
    return matches.find((item) => item.usagePage === 0x01 && (item.usage === 0x04 || item.usage === 0x05))
      || matches[0]
      || null
  }

  function closeSession(pid, reason) {
    const session = sessions.get(pid)
    if (!session) return
    try { session.device.removeAllListeners?.('error') } catch (_) {}
    try { session.device.removeAllListeners?.('data') } catch (_) {}
    try { session.device.close() } catch (_) {}
    sessions.delete(pid)
    if (reason) logError(`drop-${pid}`, `Closed PID 0x${pid.toString(16).toUpperCase()}: ${reason}`)
  }

  function applyReport(session, report) {
    const decoded = decodeHidInputReport(session.parsed, report)
    if (!decoded.ok) {
      session.invalidCount += 1
      return
    }
    session.lastReportAt = now()
    session.axes = decoded.axes.map((axis) => {
      const bipolar = session.cfg.id === 'joystick' && (axis.name === 'X' || axis.name === 'Y')
      return {
        ...axis,
        normalized: axis.valid ? normalizeHardwareAxis(axis, { bipolar }) : null,
      }
    })
  }

  function openDevice(cfg) {
    if (sessions.has(cfg.pid)) return true
    let HID
    try {
      HID = loadHid()
    } catch (err) {
      logError('load', `HID module unavailable: ${err.message}`)
      return false
    }
    let descriptorInfo
    try {
      descriptorInfo = pickInterface(HID.devices() || [], cfg.pid)
    } catch (err) {
      logError('enum', `HID enumeration failed: ${err.message}`)
      return false
    }
    if (!descriptorInfo || !descriptorInfo.path) return false
    try {
      const rawDescriptor = defaultReadDescriptor(descriptorInfo)
      if (!rawDescriptor) {
        logError(`desc-${cfg.pid}`, `${cfg.name}: report descriptor unavailable`)
        return false
      }
      const parsed = parseHidReportDescriptor(rawDescriptor)
      if (!parsed.fields.some((field) => field.usagePage === 0x01 && field.usage >= 0x30 && field.usage <= 0x38)) {
        logError(`axes-${cfg.pid}`, `${cfg.name}: descriptor has no Generic Desktop axes`)
        return false
      }
      const device = new HID.HID(descriptorInfo.path, { nonExclusive: true })
      const session = {
        cfg,
        device,
        parsed,
        path: descriptorInfo.path,
        axes: [],
        lastReportAt: 0,
        invalidCount: 0,
      }
      if (typeof device.on === 'function') {
        device.on('error', (err) => {
          logError(`err-${cfg.pid}`, `${cfg.name}: ${err && err.message ? err.message : 'error'}`)
          closeSession(cfg.pid, 'device error')
        })
        device.on('data', (data) => applyReport(session, data))
      }
      if (typeof device.setNonBlocking === 'function') {
        try { device.setNonBlocking(true) } catch (_) {}
      }
      sessions.set(cfg.pid, session)
      log('info', `[HID-IN] Opened ${cfg.name} for axis diagnostics`)
      return true
    } catch (err) {
      logError(`open-${cfg.pid}`, `Could not open ${cfg.name} for input: ${err.message}`)
      return false
    }
  }

  function pollReads() {
    for (const session of sessions.values()) {
      if (typeof session.device.readTimeout !== 'function') continue
      try {
        const data = session.device.readTimeout(0)
        if (data && data.length) applyReport(session, data)
      } catch (err) {
        logError(`read-${session.cfg.pid}`, `${session.cfg.name} read failed: ${err.message}`)
        closeSession(session.cfg.pid, 'read failed')
      }
    }
  }

  function rediscover() {
    let present = new Set()
    try {
      const HID = loadHid()
      const list = HID.devices() || []
      present = new Set(
        HARDWARE_DEVICES
          .filter((cfg) => pickInterface(list, cfg.pid))
          .map((cfg) => cfg.pid),
      )
    } catch (err) {
      logError('enum', `HID enumeration failed: ${err.message}`)
    }
    for (const pid of [...sessions.keys()]) {
      if (!present.has(pid)) closeSession(pid, 'disconnected')
    }
    for (const cfg of HARDWARE_DEVICES) {
      if (!sessions.has(cfg.pid)) openDevice(cfg)
    }
    lastSnapshot = buildSnapshot()
  }

  function buildSnapshot() {
    const t = now()
    const devices = HARDWARE_DEVICES.map((cfg) => {
      const session = sessions.get(cfg.pid)
      if (!session) return emptyDeviceState(cfg)
      const stale = !session.lastReportAt || (t - session.lastReportAt) > staleMs
      return {
        id: cfg.id,
        name: cfg.name,
        pid: cfg.pid,
        connected: true,
        available: !stale && session.axes.some((axis) => axis.normalized != null),
        stale,
        axes: stale ? [] : session.axes,
      }
    })
    const joystickDevice = devices.find((item) => item.id === 'joystick')
    const throttleDevice = devices.find((item) => item.id === 'throttle')
    const joyX = axisByName(joystickDevice?.axes, 'X')
    const joyY = axisByName(joystickDevice?.axes, 'Y')
    const thrX = axisByName(throttleDevice?.axes, 'X')
    const thrY = axisByName(throttleDevice?.axes, 'Y')
    const snapshot = {
      source: 'hid',
      available: devices.some((item) => item.available),
      stale: devices.every((item) => item.stale),
      updatedAt: t,
      devices,
      joystick: {
        connected: Boolean(joystickDevice?.connected),
        available: Boolean(joyX && joyY && joyX.normalized != null && joyY.normalized != null && !joystickDevice.stale),
        x: joystickDevice?.stale ? null : (joyX?.normalized ?? null),
        y: joystickDevice?.stale ? null : (joyY?.normalized ?? null),
      },
      throttle: {
        connected: Boolean(throttleDevice?.connected),
        available: Boolean(throttleDevice?.available),
        // HID X/Y are the documented Generic Desktop axes. Left/right lever assignment
        // is not claimed until it is confirmed on physical hardware.
        x: throttleDevice?.stale ? null : (thrX?.normalized ?? null),
        y: throttleDevice?.stale ? null : (thrY?.normalized ?? null),
        axes: throttleDevice?.stale ? [] : (throttleDevice?.axes || []),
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
    for (const pid of [...sessions.keys()]) closeSession(pid)
    lastSnapshot = createEmptyHardwareSnapshot()
  }

  function getSnapshot() {
    return buildSnapshot()
  }

  /** Test helper: inject a decoded report for an already opened mock device. */
  function ingestReport(pid, report) {
    const session = sessions.get(pid)
    if (!session) return false
    applyReport(session, report)
    lastSnapshot = buildSnapshot()
    return true
  }

  return {
    start,
    stop,
    getSnapshot,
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
  createEmptyHardwareSnapshot,
  createHardwareMonitor,
}
