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
} = require('../lib/bridge/hardware-monitor')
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

describe('hardware monitor', () => {
  it('stays unavailable when no supported device is present', () => {
    const hid = createMockHid([])
    const monitor = createHardwareMonitor({
      hid,
      readDescriptor() { throw new Error('should not read') },
    })
    const snap = monitor.start()
    assert.equal(snap.available, false)
    assert.equal(snap.joystick.x, null)
    assert.equal(snap.throttle.x, null)
    monitor.stop()
  })

  it('reads both devices from descriptors without exclusive access', () => {
    const devices = [
      { vendorId: 0x4098, productId: 0xbea8, path: 'joy', usagePage: 1, usage: 4 },
      { vendorId: 0x4098, productId: 0xbd64, path: 'thr', usagePage: 1, usage: 4 },
    ]
    const hid = createMockHid(devices)
    let now = 1000
    const monitor = createHardwareMonitor({
      hid,
      now: () => now,
      readDescriptor(info) {
        return info.path === 'joy' ? JOYSTICK_DESCRIPTOR : THROTTLE_DESCRIPTOR
      },
    })
    monitor.start()
    assert.equal(hid.opened.length, 2)
    assert.equal(hid.opened.every((device) => device.options.nonExclusive === true), true)
    hid.opened.find((device) => device.path === 'joy').next = joystickReport(65535, 0)
    hid.opened.find((device) => device.path === 'thr').next = throttleReport(4095, 0, 0)
    monitor._sessions.get(0xbea8).device.next = joystickReport(65535, 0)
    monitor._sessions.get(0xbd64).device.next = throttleReport(4095, 0, 0)
    monitor.ingestReport(0xbea8, joystickReport(65535, 0))
    monitor.ingestReport(0xbd64, throttleReport(4095, 0, 0))
    const snap = monitor.getSnapshot()
    assert.equal(snap.joystick.available, true)
    assert.equal(snap.joystick.x, 1)
    assert.equal(snap.joystick.y, -1)
    assert.equal(snap.throttle.x, 1)
    assert.equal(snap.throttle.y, 0)
    assert.ok(snap.throttle.axes.some((axis) => axis.name === 'Slider'))
    monitor.stop()
    assert.equal(hid.opened.every((device) => device.closed), true)
  })

  it('clears values after disconnect and stale timeout', () => {
    const devices = [
      { vendorId: 0x4098, productId: 0xbea8, path: 'joy', usagePage: 1, usage: 4 },
    ]
    const hid = createMockHid(devices)
    let now = 5000
    const monitor = createHardwareMonitor({
      hid,
      now: () => now,
      readDescriptor() { return JOYSTICK_DESCRIPTOR },
      staleMs: HARDWARE_STALE_MS,
    })
    monitor.start()
    monitor.ingestReport(0xbea8, joystickReport(32768, 32768))
    assert.equal(monitor.getSnapshot().joystick.available, true)
    now += HARDWARE_STALE_MS + 1
    const stale = monitor.getSnapshot()
    assert.equal(stale.joystick.available, false)
    assert.equal(stale.joystick.x, null)
    hid.devices = () => []
    monitor.rediscover()
    assert.equal(monitor.getSnapshot().joystick.connected, false)
    hid.devices = () => devices
    monitor.rediscover()
    monitor.ingestReport(0xbea8, joystickReport(0, 65535))
    assert.equal(monitor.getSnapshot().joystick.available, true)
    monitor.stop()
  })

  it('does not block when a descriptor cannot be read', () => {
    const hid = createMockHid([
      { vendorId: 0x4098, productId: 0xbea8, path: 'joy', usagePage: 1, usage: 4 },
    ])
    const logs = []
    const monitor = createHardwareMonitor({
      hid,
      logger(level, message) { logs.push(message) },
      readDescriptor() { throw new Error('busy') },
    })
    const snap = monitor.start()
    assert.equal(snap.joystick.connected, false)
    assert.equal(snap.joystick.x, null)
    monitor.rediscover()
    monitor.rediscover()
    assert.ok(logs.length <= 2)
    monitor.stop()
  })
})

describe('hardware and simulator telemetry independence', () => {
  it('keeps simulator controls separate from hardware axes', () => {
    const hardware = createEmptyHardwareSnapshot()
    hardware.available = true
    hardware.stale = false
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
