'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  createHardwareMonitor,
  HARDWARE_POLL_MS,
  HARDWARE_UI_PUBLISH_MS,
} = require('../lib/bridge/hardware-monitor')
const { TELEMETRY_PUBLISH_MS, buildTelemetrySnapshot, createEmptyTelemetry } = require('../lib/bridge/telemetry')
const { SEND_INTERVAL_MS } = require('../lib/bridge/create-bridge')

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function createQueuedHid() {
  const queue = []
  const hid = {
    devices() {
      return [{ vendorId: 0x4098, productId: 0xbea8, path: 'joy', product: 'Joystick Base 2' }]
    },
  }
  const axes = [
    { usagePage: 1, usage: 0x30, name: 'X', index: 0, logicalMin: 0, logicalMax: 1000, absolute: true },
    { usagePage: 1, usage: 0x31, name: 'Y', index: 0, logicalMin: 0, logicalMax: 1000, absolute: true },
  ]
  return {
    queue,
    hid,
    queryCollection() {
      return {
        ok: true,
        caps: { usagePage: 1, usage: 4, inputReportByteLength: 2 },
        axes,
      }
    },
    openReader() {
      return {
        axes,
        readTimeout() {
          return queue.length ? queue.shift() : null
        },
        decode(report) {
          return {
            ok: true,
            axes: [
              { usagePage: 1, usage: 0x30, name: 'X', index: 0, raw: report[0], logicalMin: 0, logicalMax: 1000, valid: true },
              { usagePage: 1, usage: 0x31, name: 'Y', index: 0, raw: report[1], logicalMin: 0, logicalMax: 1000, valid: true },
            ],
          }
        },
        close() {},
      }
    },
  }
}

describe('hardware refresh', () => {
  it('keeps hardware UI publication at 30 Hz or faster', () => {
    assert.ok(1000 / HARDWARE_POLL_MS >= 30)
    assert.ok(1000 / HARDWARE_UI_PUBLISH_MS >= 30)
    assert.equal(SEND_INTERVAL_MS, 20)
    assert.ok(TELEMETRY_PUBLISH_MS >= 50)
  })

  it('measures simulated snapshot updates at 30 Hz or faster', async () => {
    const env = createQueuedHid()
    const monitor = createHardwareMonitor({
      hid: env.hid,
      disableWinmm: true,
      pollMs: HARDWARE_POLL_MS,
      queryCollection: env.queryCollection,
      openReader: env.openReader,
    })
    monitor.start()
    let produced = 0
    const producer = setInterval(() => {
      produced = (produced + 1) % 200
      env.queue.push(Buffer.from([produced, produced]))
    }, 8)
    const started = Date.now()
    let lastRaw = null
    let changes = 0
    while (Date.now() - started < 1200) {
      const axis = monitor.getSnapshot().devices[0].axes.find((item) => item.name === 'X')
      if (axis && axis.raw != null && axis.raw !== lastRaw) {
        changes += 1
        lastRaw = axis.raw
      }
      await sleep(4)
    }
    clearInterval(producer)
    monitor.stop()
    const hz = changes / 1.2
    assert.ok(hz >= 30, `snapshot update rate ${hz.toFixed(1)} Hz`)
  })

  it('drains queued HID reports and keeps the latest sample', async () => {
    const env = createQueuedHid()
    const monitor = createHardwareMonitor({
      hid: env.hid,
      disableWinmm: true,
      pollMs: 20,
      queryCollection: env.queryCollection,
      openReader: env.openReader,
    })
    monitor.start()
    for (let raw = 1; raw <= 12; raw++) env.queue.push(Buffer.from([raw, 200 - raw]))
    await sleep(60)
    const snap = monitor.getSnapshot()
    assert.equal(snap.devices.length, 1)
    assert.equal(snap.devices[0].axes.find((axis) => axis.name === 'X').raw, 12)
    assert.equal(snap.devices[0].axes.find((axis) => axis.name === 'Y').raw, 188)
    assert.equal(env.queue.length, 0)
    monitor.stop()
  })

  it('follows rapid successive movements without dropping the newest value', async () => {
    const env = createQueuedHid()
    const monitor = createHardwareMonitor({
      hid: env.hid,
      disableWinmm: true,
      pollMs: 16,
      queryCollection: env.queryCollection,
      openReader: env.openReader,
    })
    monitor.start()
    const seen = []
    for (const raw of [10, 40, 90, 120, 150, 180, 210]) {
      env.queue.push(Buffer.from([raw, raw]))
      await sleep(20)
      const axis = monitor.getSnapshot().devices[0].axes.find((item) => item.name === 'X')
      seen.push(axis.raw)
    }
    assert.deepEqual(seen, [10, 40, 90, 120, 150, 180, 210])
    monitor.stop()
  })

  it('delivers a new HID sample to the snapshot within one acquisition window', async () => {
    const env = createQueuedHid()
    const monitor = createHardwareMonitor({
      hid: env.hid,
      disableWinmm: true,
      pollMs: HARDWARE_POLL_MS,
      queryCollection: env.queryCollection,
      openReader: env.openReader,
    })
    monitor.start()
    env.queue.push(Buffer.from([7, 7]))
    await sleep(HARDWARE_POLL_MS + 20)
    const before = Date.now()
    env.queue.push(Buffer.from([90, 90]))
    let seenAt = null
    while (Date.now() - before < 80) {
      const raw = monitor.getSnapshot().devices[0].axes.find((axis) => axis.name === 'X').raw
      if (raw === 90) {
        seenAt = Date.now()
        break
      }
      await sleep(2)
    }
    monitor.stop()
    assert.ok(seenAt, 'newest sample did not reach the snapshot')
    assert.ok(seenAt - before <= 50, `sample latency ${seenAt - before} ms`)
  })

  it('measures simulated acquisition lag against a 125 Hz report stream', async () => {
    const env = createQueuedHid()
    const monitor = createHardwareMonitor({
      hid: env.hid,
      disableWinmm: true,
      pollMs: HARDWARE_POLL_MS,
      queryCollection: env.queryCollection,
      openReader: env.openReader,
    })
    monitor.start()
    let produced = 0
    const started = Date.now()
    while (Date.now() - started < 400) {
      produced = (produced + 1) % 200
      env.queue.push(Buffer.from([produced, produced]))
      await sleep(8)
    }
    await sleep(HARDWARE_POLL_MS + 5)
    const raw = monitor.getSnapshot().devices[0].axes.find((axis) => axis.name === 'X').raw
    const lagReports = env.queue.length
    assert.ok(lagReports <= 4, `queued reports after drain window: ${lagReports}`)
    assert.equal(typeof raw, 'number')
    monitor.stop()
  })

  it('publishes hardware independently of SimConnect state', () => {
    const empty = createEmptyTelemetry()
    const snap = buildTelemetrySnapshot({}, {
      simConnected: false,
      hidOpenCount: 0,
      hardware: {
        ...empty.hardware,
        available: true,
        stale: false,
        devices: [{
          id: 'joy',
          name: 'stick',
          vendorId: 0x4098,
          productId: 0xbea8,
          connected: true,
          available: true,
          stale: false,
          source: 'hid',
          axes: [{ usagePage: 1, usage: 0x30, name: 'X', index: 0, raw: 10, logicalMin: 0, logicalMax: 100, valid: true, normalized: 0.1 }],
        }],
      },
    })
    assert.equal(snap.connection.simconnect, 'disconnected')
    assert.equal(snap.hardware.devices[0].axes[0].raw, 10)
    assert.equal(snap.controls.stickX, 0)
  })
})
