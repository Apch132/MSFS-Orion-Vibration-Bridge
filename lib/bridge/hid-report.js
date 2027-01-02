/**
 * HID report-descriptor parser and input-report decoder.
 *
 * Axis offsets, sizes and logical ranges come only from the device descriptor.
 * This module does not hard-code WINCTRL report layouts.
 */

'use strict'

const HID_USAGE_PAGE_GENERIC_DESKTOP = 0x01
const HID_USAGE_PAGE_BUTTON = 0x09

const GENERIC_DESKTOP_AXES = Object.freeze({
  0x30: 'X',
  0x31: 'Y',
  0x32: 'Z',
  0x33: 'Rx',
  0x34: 'Ry',
  0x35: 'Rz',
  0x36: 'Slider',
  0x37: 'Dial',
  0x38: 'Wheel',
})

/** USB HID Usage Tables, Simulation Controls page (0x02). */
const HID_USAGE_PAGE_SIMULATION = 0x02
const SIMULATION_AXES = Object.freeze({
  0xb0: 'Aileron',
  0xb2: 'AntiTorque',
  0xb5: 'Collective',
  0xb8: 'Elevator',
  0xba: 'Rudder',
  0xbb: 'Throttle',
})

function axisName(usagePage, usage) {
  if (usagePage === HID_USAGE_PAGE_GENERIC_DESKTOP) return GENERIC_DESKTOP_AXES[usage] || null
  if (usagePage === HID_USAGE_PAGE_SIMULATION) return SIMULATION_AXES[usage] || null
  return null
}

function toByteArray(input) {
  if (!input) return []
  if (Buffer.isBuffer(input)) return Array.from(input)
  if (Array.isArray(input)) return input.map((v) => Number(v) & 0xff)
  if (input instanceof Uint8Array) return Array.from(input)
  return []
}

function itemSize(prefix) {
  const sizeCode = prefix & 0x03
  return sizeCode === 3 ? 4 : sizeCode
}

function readItemValue(bytes, offset, size, signed) {
  if (size <= 0) return 0
  let value = 0
  for (let i = 0; i < size; i++) {
    value |= (bytes[offset + i] || 0) << (8 * i)
  }
  if (!signed) return value >>> 0
  const bits = size * 8
  const signBit = 1 << (bits - 1)
  if (value & signBit) return value - (1 << bits)
  return value
}

/**
 * Parse a HID report descriptor into input fields.
 * @param {Buffer|number[]|Uint8Array} descriptor
 */
function parseHidReportDescriptor(descriptor) {
  const bytes = toByteArray(descriptor)
  const fields = []
  const reportIds = new Set()
  let usagePage = 0
  let logicalMin = 0
  let logicalMax = 0
  let reportSize = 0
  let reportCount = 0
  let reportId = 0
  const localUsages = []
  let usageMin = null
  let usageMax = null
  const bitOffsetByReport = new Map()

  function currentBitOffset() {
    return bitOffsetByReport.get(reportId) || 0
  }

  function advance(bits) {
    bitOffsetByReport.set(reportId, currentBitOffset() + bits)
  }

  function usagesForCount(count) {
    if (localUsages.length >= count) return localUsages.slice(0, count)
    if (usageMin != null && usageMax != null && usageMax >= usageMin) {
      const list = []
      for (let u = usageMin; u <= usageMax && list.length < count; u++) list.push(u)
      while (list.length < count) list.push(list[list.length - 1] || usageMin)
      return list
    }
    if (localUsages.length === 1) return Array.from({ length: count }, () => localUsages[0])
    return Array.from({ length: count }, (_, i) => localUsages[i] ?? null)
  }

  for (let i = 0; i < bytes.length; ) {
    const prefix = bytes[i]
    if (prefix === 0xfe) {
      const longSize = bytes[i + 1] || 0
      i += 3 + longSize
      continue
    }
    const size = itemSize(prefix)
    const type = (prefix >> 2) & 0x03
    const tag = (prefix >> 4) & 0x0f
    const valueOffset = i + 1
    if (valueOffset + size > bytes.length) break
    const unsigned = readItemValue(bytes, valueOffset, size, false)
    const signed = readItemValue(bytes, valueOffset, size, true)
    i += 1 + size

    if (type === 1) {
      // Global
      if (tag === 0x0) usagePage = unsigned
      else if (tag === 0x1) logicalMin = signed
      else if (tag === 0x2) logicalMax = logicalMin < 0 ? signed : unsigned
      else if (tag === 0x7) reportSize = unsigned
      else if (tag === 0x8) {
        reportId = unsigned
        reportIds.add(reportId)
      } else if (tag === 0x9) reportCount = unsigned
    } else if (type === 2) {
      // Local
      if (tag === 0x0) localUsages.push(unsigned)
      else if (tag === 0x1) usageMin = unsigned
      else if (tag === 0x2) usageMax = unsigned
    } else if (type === 0) {
      // Main
      if (tag === 0x8) {
        const usages = usagesForCount(reportCount)
        for (let n = 0; n < reportCount; n++) {
          fields.push({
            reportId,
            usagePage,
            usage: usages[n],
            bitOffset: currentBitOffset(),
            bitSize: reportSize,
            logicalMin,
            logicalMax,
            isConstant: Boolean(unsigned & 0x01),
          })
          advance(reportSize)
        }
      } else if (tag === 0x9 || tag === 0xb) {
        advance(reportSize * reportCount)
      }
      localUsages.length = 0
      usageMin = null
      usageMax = null
    }
  }

  return {
    fields,
    usesReportIds: reportIds.size > 0,
    reportIds: [...reportIds],
  }
}

function readBits(bytes, bitOffset, bitSize) {
  let value = 0
  for (let i = 0; i < bitSize; i++) {
    const bitIndex = bitOffset + i
    const byte = bytes[bitIndex >> 3]
    if (byte == null) return null
    if (byte & (1 << (bitIndex & 7))) value |= 1 << i
  }
  return value
}

function signExtend(value, bitSize, logicalMin) {
  if (logicalMin >= 0) return value
  const signBit = 1 << (bitSize - 1)
  if (value & signBit) return value - (1 << bitSize)
  return value
}

/**
 * Decode analog Generic Desktop axes from one input report.
 * @param {ReturnType<typeof parseHidReportDescriptor>} parsed
 * @param {Buffer|number[]|Uint8Array} report
 */
function decodeHidInputReport(parsed, report) {
  const bytes = toByteArray(report)
  if (!parsed || !bytes.length) {
    return { ok: false, reason: 'empty', axes: [] }
  }
  let reportId = 0
  let payload = bytes
  if (parsed.usesReportIds) {
    reportId = bytes[0]
    payload = bytes.slice(1)
  }
  const axes = []
  const seen = new Map()
  for (const field of parsed.fields) {
    if (field.reportId !== reportId) continue
    if (field.isConstant) continue
    const name = axisName(field.usagePage, field.usage)
    if (!name) continue
    const key = `${field.usagePage}:${field.usage}`
    const index = seen.get(key) || 0
    seen.set(key, index + 1)
    const rawBits = readBits(payload, field.bitOffset, field.bitSize)
    if (rawBits == null) {
      return { ok: false, reason: 'truncated', axes: [] }
    }
    const raw = signExtend(rawBits, field.bitSize, field.logicalMin)
    if (!Number.isFinite(raw)) {
      return { ok: false, reason: 'invalid', axes: [] }
    }
    if (raw < field.logicalMin || raw > field.logicalMax) {
      axes.push({
        usagePage: field.usagePage,
        usage: field.usage,
        name,
        index,
        raw,
        logicalMin: field.logicalMin,
        logicalMax: field.logicalMax,
        valid: false,
      })
      continue
    }
    axes.push({
      usagePage: field.usagePage,
      usage: field.usage,
      name,
      index,
      raw,
      logicalMin: field.logicalMin,
      logicalMax: field.logicalMax,
      valid: true,
    })
  }
  return { ok: true, reportId, axes }
}

function clamp(value, min, max) {
  if (value < min) return min
  if (value > max) return max
  return value
}

/**
 * Normalize a raw axis using the descriptor logical range.
 * Joystick X/Y are bipolar around the midpoint. Other axes stay unipolar 0..1
 * unless the logical minimum is already negative.
 */
function normalizeHardwareAxis(axis, options = {}) {
  if (!axis || axis.valid === false) return null
  const min = Number(axis.logicalMin)
  const max = Number(axis.logicalMax)
  const raw = Number(axis.raw)
  if (![min, max, raw].every(Number.isFinite) || max === min) return null
  const bipolar = Boolean(options.bipolar) || min < 0
  if (bipolar) {
    const mid = (min + max) / 2
    const half = (max - min) / 2
    return clamp((raw - mid) / half, -1, 1)
  }
  return clamp((raw - min) / (max - min), 0, 1)
}

module.exports = {
  HID_USAGE_PAGE_GENERIC_DESKTOP,
  HID_USAGE_PAGE_BUTTON,
  HID_USAGE_PAGE_SIMULATION,
  GENERIC_DESKTOP_AXES,
  SIMULATION_AXES,
  axisName,
  parseHidReportDescriptor,
  decodeHidInputReport,
  normalizeHardwareAxis,
}
