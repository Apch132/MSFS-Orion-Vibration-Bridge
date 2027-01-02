/**
 * One-shot hardware acquisition report for the maintainer.
 * Axis values are sampled once. Production logs do not record continuous axis motion.
 */

'use strict'

const { createHardwareMonitor } = require('./hardware-monitor')
const { getHidUserApi } = require('./hid-user')

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function loadEnumerated() {
  try {
    const HID = require('node-hid')
    return { ok: true, devices: HID.devices() || [] }
  } catch (err) {
    return { ok: false, error: err.message, devices: [] }
  }
}

async function runHardwareDiagnose(options = {}) {
  const sampleMs = options.sampleMs == null ? 800 : options.sampleMs
  const enumerated = loadEnumerated()
  let hidUser = { available: false, error: null }
  try {
    const api = getHidUserApi()
    hidUser = {
      available: Boolean(api.available),
      capsSize: api.capsSize || null,
      valueCapsSize: api.valueCapsSize || null,
      error: null,
    }
  } catch (err) {
    hidUser = { available: false, error: err.message }
  }

  const monitor = createHardwareMonitor({
    logger() {},
    disableWinmm: options.disableWinmm,
    winmm: options.winmm,
    hid: options.hid,
    userHid: options.userHid,
    queryCollection: options.queryCollection,
    openReader: options.openReader,
    readDescriptor: options.readDescriptor,
  })
  monitor.start()
  await sleep(sampleMs)
  const snapshot = monitor.getSnapshot()
  const audit = monitor.getAudit()
  monitor.stop()

  return {
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    note: 'One-shot diagnostic. This is not a live hardware validation.',
    hidUser,
    enumeration: {
      ok: enumerated.ok,
      error: enumerated.error || null,
      count: enumerated.devices.length,
      devices: enumerated.devices.map((device) => ({
        vendorId: device.vendorId,
        productId: device.productId,
        product: device.product || null,
        manufacturer: device.manufacturer || null,
        serialNumber: device.serialNumber || null,
        path: device.path || null,
        usagePage: device.usagePage == null ? null : device.usagePage,
        usage: device.usage == null ? null : device.usage,
        interface: device.interface == null ? null : device.interface,
      })),
    },
    interfaces: audit.interfaces,
    retained: audit.interfaces.filter((item) => item.retained),
    rejected: audit.interfaces.filter((item) => !item.retained),
    fallback: audit.fallback,
    winmm: audit.winmm,
    snapshot: {
      available: snapshot.available,
      stale: snapshot.stale,
      transmission: snapshot.transmission,
      devices: snapshot.devices,
      roles: snapshot.roles,
    },
  }
}

if (require.main === module) {
  runHardwareDiagnose().then((report) => {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  }).catch((err) => {
    process.stderr.write(`${err && err.stack ? err.stack : String(err)}\n`)
    process.exit(1)
  })
}

module.exports = {
  runHardwareDiagnose,
}
