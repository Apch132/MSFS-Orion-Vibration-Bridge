'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  parseHidReportDescriptor,
  decodeHidInputReport,
  normalizeHardwareAxis,
} = require('../lib/bridge/hid-report')
const {
  createHardwareMonitor,
  createEmptyHardwareSnapshot,
  HARDWARE_STALE_MS,
  isFlightControllerInterface,
} = require('../lib/bridge/hardware-monitor')
const { resolveHardwareRoles, suggestAutomaticRoles } = require('../lib/bridge/hardware-roles')
const { buildTelemetrySnapshot, telemetryChangedSignificantly, createEmptyTelemetry } = require('../lib/bridge/telemetry')

/** Synthetic Generic Desktop joystick: report ID 1, X/Y 16-bit 0..65535. */
const JOYSTICK_DESCRIPTOR = Buffer.from([
  0x05, 0x01, 0x09, 0x04, 0xa1, 0x01,
  0x85, 0x01,
  0x09, 0x30, 0x09, 0x31,
  0x15, 0x00, 0x27, 0xff, 0xff, 0x00, 0x00,
  0x75, 0x10, 0x95, 0x02, 0x81, 0x02,
  0xc0,
])

/** Synthetic throttle: report ID 1, X/Y 12-bit 0..4095, Slider 16-bit 0..65535. */
const THROTTLE_DESCRIPTOR = Buffer.from([
  0x05, 0x01, 0x09, 0x04, 0xa1, 0x01,
  0x85, 0x01,
  0x09, 0x30, 0x09, 0x31,
  0x15, 0x00, 0x26, 0xff, 0x0f,
  0x75, 0x0c, 0x95, 0x02, 0x81, 0x02,
  0x09, 0x36,
  0x15, 0x00, 0x27, 0xff, 0xff, 0x00, 0x00,
  0x75, 0x10, 0x95, 0x01, 0x81, 0x02,
  0xc0,
])

function joystickReport(x, y) {
  const buf = Buffer.alloc(5)
  buf[0] = 1
  buf.writeUInt16LE(x, 1)
  buf.writeUInt16LE(y, 3)
  return buf
}

function throttleReport(x, y, slider) {
  const buf = Buffer.alloc(6)
  buf[0] = 1
  const packed = (x & 0x0fff) | ((y & 0x0fff) << 12)
  buf[1] = packed & 0xff
  buf[2] = (packed >> 8) & 0xff
  buf[3] = (packed >> 16) & 0xff
  buf.writeUInt16LE(slider, 4)
  return buf
}

class MockHidDevice {
  constructor(path, options) {
    this.path = path
    this.options = options || {}
    this.closed = false
    this.listeners = { error: [], data: [] }
    this.next = null
  }

  on(event, fn) {
    this.listeners[event] = this.listeners[event] || []
    this.listeners[event].push(fn)
  }

  removeAllListeners() {
    this.listeners = { error: [], data: [] }
  }

  setNonBlocking() {}

  readTimeout() {
    const data = this.next
    this.next = null
    return data
  }

  close() {
    this.closed = true
  }
}

function createMockHid(devices) {
  const opened = []
  function HID(path, options) {
    const device = new MockHidDevice(path, options)
    opened.push(device)
    return device
  }
  return {
    opened,
    devices() { return devices.slice() },
    HID,
  }
}

describe('HID descriptor parser', () => {
  it('extracts X/Y fields from a synthetic joystick descriptor', () => {
    const parsed = parseHidReportDescriptor(JOYSTICK_DESCRIPTOR)
    const axes = parsed.fields.filter((field) => field.usage === 0x30 || field.usage === 0x31)
    assert.equal(parsed.usesReportIds, true)
    assert.equal(axes.length, 2)
    assert.equal(axes[0].bitSize, 16)
    assert.equal(axes[0].logicalMax, 65535)
    assert.equal(axes[1].bitOffset, 16)
  })

  it('decodes a joystick report and rejects truncated data', () => {
    const parsed = parseHidReportDescriptor(JOYSTICK_DESCRIPTOR)
    const decoded = decodeHidInputReport(parsed, joystickReport(0, 65535))
    assert.equal(decoded.ok, true)
    assert.equal(decoded.axes[0].raw, 0)
    assert.equal(decoded.axes[1].raw, 65535)
    const truncated = decodeHidInputReport(parsed, Buffer.from([1, 0, 0]))
    assert.equal(truncated.ok, false)
    assert.equal(truncated.reason, 'truncated')
  })

  it('decodes packed 12-bit throttle axes from the descriptor layout', () => {
    const parsed = parseHidReportDescriptor(THROTTLE_DESCRIPTOR)
    const decoded = decodeHidInputReport(parsed, throttleReport(0, 4095, 32768))
    assert.equal(decoded.ok, true)
    assert.equal(decoded.axes.find((axis) => axis.name === 'X').raw, 0)
    assert.equal(decoded.axes.find((axis) => axis.name === 'Y').raw, 4095)
    assert.equal(decoded.axes.find((axis) => axis.name === 'Slider').raw, 32768)
  })

  it('normalizes joystick axes around the midpoint and throttle axes as 0..1', () => {
    assert.equal(normalizeHardwareAxis({ raw: 0, logicalMin: 0, logicalMax: 65535, valid: true }, { bipolar: true }), -1)
    assert.equal(normalizeHardwareAxis({ raw: 32767.5, logicalMin: 0, logicalMax: 65535, valid: true }, { bipolar: true }), 0)
    assert.equal(normalizeHardwareAxis({ raw: 65535, logicalMin: 0, logicalMax: 65535, valid: true }, { bipolar: true }), 1)
    assert.equal(normalizeHardwareAxis({ raw: 0, logicalMin: 0, logicalMax: 4095, valid: true }), 0)
    assert.equal(normalizeHardwareAxis({ raw: 4095, logicalMin: 0, logicalMax: 4095, valid: true }), 1)
    assert.equal(normalizeHardwareAxis({ raw: 10, logicalMin: 0, logicalMax: 0, valid: true }), null)
    assert.equal(normalizeHardwareAxis({ raw: 10, logicalMin: 0, logicalMax: 100, valid: false }), null)
  })

  it('marks out-of-range values invalid instead of inventing a center', () => {
    const descriptor = Buffer.from([
      0x05, 0x01, 0x09, 0x04, 0xa1, 0x01,
      0x85, 0x01,
      0x09, 0x30,
      0x15, 0x00, 0x25, 0x64,
      0x75, 0x10, 0x95, 0x01, 0x81, 0x02,
      0xc0,
    ])
    const parsed = parseHidReportDescriptor(descriptor)
    const report = Buffer.alloc(3)
    report[0] = 1
    report.writeUInt16LE(200, 1)
    const decoded = decodeHidInputReport(parsed, report)
    const x = decoded.axes.find((axis) => axis.name === 'X')
    assert.equal(x.valid, false)
    assert.equal(normalizeHardwareAxis(x), null)
  })
})

const SIM_DESCRIPTOR = Buffer.from([
  0x05, 0x02, 0x09, 0x01, 0xa1, 0x01,
  0x85, 0x01,
  0x09, 0xb0, 0x09, 0xb8, 0x09, 0xba, 0x09, 0xbb,
  0x15, 0x00, 0x27, 0xff, 0xff, 0x00, 0x00,
  0x75, 0x10, 0x95, 0x04, 0x81, 0x02,
  0xc0,
])

function simReport(aileron, elevator, rudder, throttle) {
  const buf = Buffer.alloc(9)
  buf[0] = 1
  buf.writeUInt16LE(aileron, 1)
  buf.writeUInt16LE(elevator, 3)
  buf.writeUInt16LE(rudder, 5)
  buf.writeUInt16LE(throttle, 7)
  return buf
}

describe('hardware monitor', () => {
  it('classifies HID flight controllers without a vendor filter', () => {
    assert.equal(isFlightControllerInterface({ path: 'a', usagePage: 1, usage: 4 }), true)
    assert.equal(isFlightControllerInterface({ path: 'b', usagePage: 1, usage: 5 }), true)
    assert.equal(isFlightControllerInterface({ path: 'c', usagePage: 2, usage: 0x24 }), true)
    assert.equal(isFlightControllerInterface({ path: 'd', usagePage: 1, usage: 6 }), false)
    assert.equal(isFlightControllerInterface({ path: 'e', usagePage: 1, usage: 2 }), false)
  })

  it('stays unavailable when no flight controller is present', () => {
    const hid = createMockHid([
      { vendorId: 0x1234, productId: 0x0001, path: 'kbd', usagePage: 1, usage: 6 },
    ])
    const monitor = createHardwareMonitor({
      hid,
      disableWinmm: true,
      readDescriptor() { throw new Error('should not read') },
    })
    const snap = monitor.start()
    assert.equal(snap.available, false)
    assert.equal(snap.devices.length, 0)
    assert.equal(snap.roles.roll.value, null)
    assert.equal(snap.joystick.x, null)
    assert.equal(snap.throttle.x, null)
    monitor.stop()
  })

  it('reads generic and WINCTRL controllers without exclusive access', () => {
    const devices = [
      { vendorId: 0x4098, productId: 0xbea8, path: 'joy', usagePage: 1, usage: 4, product: 'Joystick Base 2' },
      { vendorId: 0x044f, productId: 0xb10a, path: 'other', usagePage: 1, usage: 4, product: 'Other stick' },
    ]
    const hid = createMockHid(devices)
    const monitor = createHardwareMonitor({
      hid,
      disableWinmm: true,
      readDescriptor() { return JOYSTICK_DESCRIPTOR },
    })
    monitor.start()
    assert.equal(hid.opened.length, 2)
    assert.equal(hid.opened.every((device) => device.options.nonExclusive === true), true)
    monitor.ingestReport('joy', joystickReport(65535, 0))
    monitor.ingestReport('other', joystickReport(0, 65535))
    const snap = monitor.getSnapshot()
    assert.equal(snap.devices.length, 2)
    assert.equal(snap.devices.every((device) => device.available), true)
    const other = snap.devices.find((device) => device.productId === 0xb10a)
    assert.equal(other.axes.find((axis) => axis.name === 'X').normalized, 0)
    assert.equal(snap.roles.roll.value, null)
    assert.equal(snap.roles.pitch.value, null)
    monitor.stop()
    assert.equal(hid.opened.every((device) => device.closed), true)
  })

  it('assigns roll, pitch, yaw and a single throttle from Simulation Controls usages', () => {
    const hid = createMockHid([
      { vendorId: 0x1111, productId: 0x2222, path: 'sim', usagePage: 2, usage: 1, product: 'Sim yoke' },
    ])
    const monitor = createHardwareMonitor({
      hid,
      disableWinmm: true,
      readDescriptor() { return SIM_DESCRIPTOR },
    })
    monitor.start()
    monitor.ingestReport('sim', simReport(65535, 0, 32768, 65535))
    const snap = monitor.getSnapshot()
    assert.equal(snap.roles.roll.source, 'auto')
    assert.equal(snap.roles.roll.value, 1)
    assert.equal(snap.roles.pitch.value, -1)
    assert.equal(snap.roles.yaw.value, (32768 - 32767.5) / 32767.5)
    assert.equal(snap.roles.throttle.value, 1)
    assert.equal(snap.roles.throttleLeft.value, null)
    monitor.stop()
  })

  it('does not guess left and right throttles from two Throttle usages', () => {
    const devices = [{
      id: 'thr',
      stale: false,
      axes: [
        { usagePage: 2, usage: 0xbb, index: 0, name: 'Throttle', valid: true, normalized: 0.2, raw: 20, logicalMin: 0, logicalMax: 100 },
        { usagePage: 2, usage: 0xbb, index: 1, name: 'Throttle', valid: true, normalized: 0.8, raw: 80, logicalMin: 0, logicalMax: 100 },
      ],
    }]
    const suggestion = suggestAutomaticRoles(devices)
    assert.equal(suggestion.throttle, null)
    assert.equal(suggestion.throttleLeft, null)
    const resolved = resolveHardwareRoles(devices, {
      throttleLeft: { deviceId: 'thr', usagePage: 2, usage: 0xbb, index: 0, invert: false },
      throttleRight: { deviceId: 'thr', usagePage: 2, usage: 0xbb, index: 1, invert: true },
    })
    assert.equal(resolved.roles.throttleLeft.value, 0.2)
    assert.ok(Math.abs(resolved.roles.throttleRight.value - 0.2) < 1e-9)
    assert.equal(resolved.roles.throttleLeft.source, 'manual')
  })

  it('applies a manual assignment to Generic Desktop axes', () => {
    const hid = createMockHid([
      { vendorId: 0x044f, productId: 0xb108, path: 'stick', usagePage: 1, usage: 4, product: 'Generic stick' },
    ])
    const monitor = createHardwareMonitor({
      hid,
      disableWinmm: true,
      readDescriptor() { return JOYSTICK_DESCRIPTOR },
    })
    monitor.start()
    const id = monitor.getSnapshot().devices[0].id
    monitor.setAssignment({
      roll: { deviceId: id, usagePage: 1, usage: 0x30, index: 0 },
      pitch: { deviceId: id, usagePage: 1, usage: 0x31, index: 0, invert: true },
    })
    monitor.ingestReport('stick', joystickReport(65535, 0))
    const snap = monitor.getSnapshot()
    assert.equal(snap.roles.roll.source, 'manual')
    assert.equal(snap.roles.roll.value, 1)
    assert.equal(snap.roles.pitch.value, 1)
    monitor.stop()
  })

  it('clears values after disconnect and stale timeout', () => {
    const devices = [
      { vendorId: 0x4098, productId: 0xbea8, path: 'joy', usagePage: 1, usage: 4, product: 'Joystick Base 2' },
    ]
    const hid = createMockHid(devices)
    let now = 5000
    const monitor = createHardwareMonitor({
      hid,
      disableWinmm: true,
      now: () => now,
      readDescriptor() { return JOYSTICK_DESCRIPTOR },
      staleMs: HARDWARE_STALE_MS,
    })
    monitor.start()
    monitor.ingestReport('joy', joystickReport(32768, 32768))
    assert.equal(monitor.getSnapshot().available, true)
    now += HARDWARE_STALE_MS + 1
    const stale = monitor.getSnapshot()
    assert.equal(stale.available, false)
    assert.equal(stale.devices[0].axes.every((axis) => axis.normalized == null), true)
    assert.equal(stale.roles.roll.value, null)
    hid.devices = () => []
    monitor.rediscover()
    assert.equal(monitor.getSnapshot().devices.length, 0)
    hid.devices = () => devices
    monitor.rediscover()
    monitor.ingestReport('joy', joystickReport(0, 65535))
    assert.equal(monitor.getSnapshot().available, true)
    monitor.stop()
  })

  it('does not block when a descriptor cannot be read', () => {
    const hid = createMockHid([
      { vendorId: 0x4098, productId: 0xbea8, path: 'joy', usagePage: 1, usage: 4 },
    ])
    const logs = []
    const monitor = createHardwareMonitor({
      hid,
      disableWinmm: true,
      logger(level, message) { logs.push(message) },
      readDescriptor() { throw new Error('busy') },
    })
    const snap = monitor.start()
    assert.equal(snap.devices.length, 0)
    assert.equal(snap.joystick.x, null)
    monitor.rediscover()
    monitor.rediscover()
    assert.ok(logs.length <= 2)
    monitor.stop()
  })

  it('uses Windows joystick axes only when the HID descriptor cannot be read', () => {
    const hid = createMockHid([
      { vendorId: 0x046d, productId: 0xc215, path: 'missing', usagePage: 1, usage: 4, product: 'Fallback stick' },
    ])
    const monitor = createHardwareMonitor({
      hid,
      readDescriptor() { throw new Error('busy') },
      winmm: {
        listJoysticks() {
          return [{
            id: 0,
            vendorId: 0x046d,
            productId: 0xc215,
            name: 'Fallback stick',
            axes: [{
              name: 'X',
              raw: 100,
              logicalMin: 0,
              logicalMax: 200,
              valid: true,
            }],
          }]
        },
      },
    })
    const snap = monitor.start()
    assert.equal(snap.devices.length, 1)
    assert.equal(snap.devices[0].source, 'winmm')
    assert.equal(snap.devices[0].axes[0].name, 'X')
    assert.equal(snap.roles.roll.value, null)
    monitor.stop()
  })

  it('opens a collection from HidP capabilities even when node-hid usage is missing', () => {
    const hid = createMockHid([
      { vendorId: 0x4098, productId: 0xbea8, path: 'joy', product: 'Joystick Base 2' },
      { vendorId: 0x1234, productId: 0x0001, path: 'kbd', usagePage: 1, usage: 6, product: 'Keyboard' },
    ])
    const reports = { joy: null }
    const monitor = createHardwareMonitor({
      hid,
      disableWinmm: true,
      queryCollection(info) {
        if (info.path === 'kbd') {
          return {
            ok: true,
            caps: { usagePage: 1, usage: 6, inputReportByteLength: 8 },
            axes: [],
          }
        }
        return {
          ok: true,
          access: 'read',
          caps: { usagePage: 1, usage: 4, inputReportByteLength: 5 },
          axes: [
            { usagePage: 1, usage: 0x30, name: 'X', index: 0, logicalMin: 0, logicalMax: 65535, absolute: true },
            { usagePage: 1, usage: 0x31, name: 'Y', index: 0, logicalMin: 0, logicalMax: 65535, absolute: true },
          ],
        }
      },
      openReader(path) {
        return {
          axes: [
            { usagePage: 1, usage: 0x30, name: 'X', index: 0, logicalMin: 0, logicalMax: 65535, absolute: true },
            { usagePage: 1, usage: 0x31, name: 'Y', index: 0, logicalMin: 0, logicalMax: 65535, absolute: true },
          ],
          readTimeout() {
            const data = reports[path]
            reports[path] = null
            return data
          },
          decode() {
            return {
              ok: true,
              axes: [
                { usagePage: 1, usage: 0x30, name: 'X', index: 0, raw: 65535, logicalMin: 0, logicalMax: 65535, valid: true },
                { usagePage: 1, usage: 0x31, name: 'Y', index: 0, raw: 0, logicalMin: 0, logicalMax: 65535, valid: true },
              ],
            }
          },
          close() {},
        }
      },
    })
    monitor.start()
    const audit = monitor.getAudit()
    assert.equal(audit.interfaces.find((item) => item.path === 'kbd').retained, false)
    assert.equal(audit.interfaces.find((item) => item.path === 'joy').retained, true)
    reports.joy = Buffer.from([1, 0, 0, 0, 0])
    monitor._sessions.get(monitor.getSnapshot().devices[0].id)
    const session = [...monitor._sessions.values()][0]
    session.reader.readTimeout = () => Buffer.from([1])
    monitor.ingestReport('joy', Buffer.from([1]))
    const snap = monitor.getSnapshot()
    assert.equal(snap.devices.length, 1)
    assert.equal(snap.devices[0].available, true)
    assert.equal(snap.devices[0].axes.find((axis) => axis.name === 'X').normalized, 1)
    monitor.stop()
  })
})

describe('hardware and simulator telemetry independence', () => {
  it('keeps simulator controls separate from hardware axes', () => {
    const hardware = createEmptyHardwareSnapshot()
    hardware.available = true
    hardware.stale = false
    hardware.roles.roll.value = 0.5
    hardware.joystick = { connected: true, available: true, x: 0.5, y: -0.25 }
    const snap = buildTelemetrySnapshot({
      aileronInput: -1,
      elevatorInput: 1,
      throttle1: 0.2,
      throttle2: 0.8,
    }, {
      simConnected: true,
      hidOpenCount: 1,
      hardware,
    })
    assert.equal(snap.controls.stickX, -1)
    assert.equal(snap.hardware.joystick.x, 0.5)
    assert.notEqual(snap.controls.stickX, snap.hardware.joystick.x)
  })

  it('does not treat missing hardware as a centered stick', () => {
    const empty = createEmptyTelemetry()
    assert.equal(empty.hardware.joystick.x, null)
    assert.equal(empty.hardware.throttle.x, null)
    const next = createEmptyTelemetry()
    assert.equal(telemetryChangedSignificantly(empty, next), false)
    next.hardware = {
      ...next.hardware,
      available: true,
      stale: false,
      joystick: { connected: true, available: true, x: 0, y: 0 },
    }
    assert.equal(telemetryChangedSignificantly(empty, next), true)
  })
})
