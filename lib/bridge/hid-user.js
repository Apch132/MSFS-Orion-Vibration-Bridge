/**
 * User-mode HID collection reader.
 *
 * Microsoft documents this path for applications:
 * CreateFile, HidD_GetPreparsedData, HidP_GetCaps, HidP_GetValueCaps,
 * ReadFile, HidP_GetUsageValue / HidP_GetScaledUsageValue.
 *
 * IOCTL_HID_GET_REPORT_DESCRIPTOR is a HID class IOCTL for drivers, not the
 * application API used here.
 */

'use strict'

const { axisName, normalizeHardwareAxis } = require('./hid-report')

const GENERIC_READ = 0x80000000
const FILE_SHARE_READ = 0x00000001
const FILE_SHARE_WRITE = 0x00000002
const OPEN_EXISTING = 3
const FILE_ATTRIBUTE_NORMAL = 0x80
const FILE_FLAG_OVERLAPPED = 0x40000000
const INVALID_HANDLE_VALUE = -1
const HIDP_STATUS_SUCCESS = 0x00110000
const HIDP_INPUT = 0
const WAIT_OBJECT_0 = 0
const WAIT_TIMEOUT = 258

function ntstatusHex(status) {
  return `0x${(Number(status) >>> 0).toString(16).toUpperCase().padStart(8, '0')}`
}

function signExtend(value, bitSize, logicalMin) {
  const raw = Number(value) >>> 0
  if (!(logicalMin < 0) || !bitSize || bitSize >= 32) return logicalMin < 0 ? raw | 0 : raw
  const signBit = 1 << (bitSize - 1)
  const masked = raw & ((1 << bitSize) - 1)
  if (masked & signBit) return masked - (1 << bitSize)
  return masked
}

function createHidUserApi() {
  if (process.platform !== 'win32') {
    return {
      available: false,
      queryCollection() {
        return { ok: false, error: 'HID user-mode APIs are available on Windows only' }
      },
      openReader() {
        throw new Error('HID user-mode APIs are available on Windows only')
      },
    }
  }

  const koffi = require('koffi')
  const kernel32 = koffi.load('kernel32.dll')
  const hid = koffi.load('hid.dll')

  const HIDP_CAPS = koffi.struct('HIDP_CAPS_USER', {
    Usage: 'uint16',
    UsagePage: 'uint16',
    InputReportByteLength: 'uint16',
    OutputReportByteLength: 'uint16',
    FeatureReportByteLength: 'uint16',
    Reserved: koffi.array('uint16', 17),
    NumberLinkCollectionNodes: 'uint16',
    NumberInputButtonCaps: 'uint16',
    NumberInputValueCaps: 'uint16',
    NumberInputDataIndices: 'uint16',
    NumberOutputButtonCaps: 'uint16',
    NumberOutputValueCaps: 'uint16',
    NumberOutputDataIndices: 'uint16',
    NumberFeatureButtonCaps: 'uint16',
    NumberFeatureValueCaps: 'uint16',
    NumberFeatureDataIndices: 'uint16',
  })

  const HIDP_VALUE_CAPS = koffi.struct('HIDP_VALUE_CAPS_USER', {
    UsagePage: 'uint16',
    ReportID: 'uint8',
    IsAlias: 'uint8',
    BitField: 'uint16',
    LinkCollection: 'uint16',
    LinkUsage: 'uint16',
    LinkUsagePage: 'uint16',
    IsRange: 'uint8',
    IsStringRange: 'uint8',
    IsDesignatorRange: 'uint8',
    IsAbsolute: 'uint8',
    HasNull: 'uint8',
    Reserved: 'uint8',
    BitSize: 'uint16',
    ReportCount: 'uint16',
    Reserved2: koffi.array('uint16', 5),
    UnitsExp: 'uint32',
    Units: 'uint32',
    LogicalMin: 'int32',
    LogicalMax: 'int32',
    PhysicalMin: 'int32',
    PhysicalMax: 'int32',
    UsageMin: 'uint16',
    UsageMax: 'uint16',
    StringMin: 'uint16',
    StringMax: 'uint16',
    DesignatorMin: 'uint16',
    DesignatorMax: 'uint16',
    DataIndexMin: 'uint16',
    DataIndexMax: 'uint16',
  })

  const OVERLAPPED = koffi.struct('HID_OVERLAPPED', {
    Internal: 'uintptr',
    InternalHigh: 'uintptr',
    Offset: 'uint32',
    OffsetHigh: 'uint32',
    hEvent: 'intptr',
  })

  const CreateFileW = kernel32.func('CreateFileW', 'intptr', [
    'str16', 'uint32', 'uint32', 'void *', 'uint32', 'uint32', 'intptr',
  ])
  const CloseHandle = kernel32.func('CloseHandle', 'bool', ['intptr'])
  const GetLastError = kernel32.func('GetLastError', 'uint32', [])
  const ReadFile = kernel32.func('ReadFile', 'bool', [
    'intptr', 'void *', 'uint32', koffi.out(koffi.pointer('uint32')), koffi.inout(koffi.pointer(OVERLAPPED)),
  ])
  const CreateEventW = kernel32.func('CreateEventW', 'intptr', ['void *', 'bool', 'bool', 'void *'])
  const WaitForSingleObject = kernel32.func('WaitForSingleObject', 'uint32', ['intptr', 'uint32'])
  const CancelIo = kernel32.func('CancelIo', 'bool', ['intptr'])
  const GetOverlappedResult = kernel32.func('GetOverlappedResult', 'bool', [
    'intptr', koffi.pointer(OVERLAPPED), koffi.out(koffi.pointer('uint32')), 'bool',
  ])
  const ResetEvent = kernel32.func('ResetEvent', 'bool', ['intptr'])

  const HidD_GetPreparsedData = hid.func('HidD_GetPreparsedData', 'uint8', ['intptr', koffi.out(koffi.pointer('intptr'))])
  const HidD_FreePreparsedData = hid.func('HidD_FreePreparsedData', 'uint8', ['intptr'])
  const HidP_GetCaps = hid.func('HidP_GetCaps', 'int32', ['intptr', koffi.out(koffi.pointer(HIDP_CAPS))])
  const HidP_GetValueCaps = hid.func('HidP_GetValueCaps', 'int32', [
    'int32', koffi.out(koffi.pointer(HIDP_VALUE_CAPS)), koffi.inout(koffi.pointer('uint16')), 'intptr',
  ])
  const HidP_GetUsageValue = hid.func('HidP_GetUsageValue', 'int32', [
    'int32', 'uint16', 'uint16', 'uint16', koffi.out(koffi.pointer('uint32')), 'intptr', 'void *', 'uint32',
  ])
  const HidP_GetScaledUsageValue = hid.func('HidP_GetScaledUsageValue', 'int32', [
    'int32', 'uint16', 'uint16', 'uint16', koffi.out(koffi.pointer('int32')), 'intptr', 'void *', 'uint32',
  ])

  function openHandle(devicePath, overlapped) {
    const flags = FILE_ATTRIBUTE_NORMAL | (overlapped ? FILE_FLAG_OVERLAPPED : 0)
    let handle = CreateFileW(
      devicePath,
      GENERIC_READ,
      FILE_SHARE_READ | FILE_SHARE_WRITE,
      null,
      OPEN_EXISTING,
      flags,
      0,
    )
    let access = 'read'
    if (!handle || handle === INVALID_HANDLE_VALUE) {
      const readError = GetLastError()
      handle = CreateFileW(
        devicePath,
        0,
        FILE_SHARE_READ | FILE_SHARE_WRITE,
        null,
        OPEN_EXISTING,
        flags,
        0,
      )
      access = 'query'
      if (!handle || handle === INVALID_HANDLE_VALUE) {
        return {
          ok: false,
          error: `CreateFile failed: read Win32 ${readError}, query Win32 ${GetLastError()}`,
          win32: GetLastError(),
        }
      }
    }
    return { ok: true, handle, access }
  }

  function expandCaps(valueCaps) {
    const axes = []
    const seen = new Map()
    for (const cap of valueCaps) {
      const usages = []
      if (cap.IsRange) {
        const min = cap.UsageMin
        const max = cap.UsageMax
        if (max >= min) {
          for (let usage = min; usage <= max; usage++) usages.push(usage)
        }
      } else {
        usages.push(cap.UsageMin)
      }
      for (const usage of usages) {
        const name = axisName(cap.UsagePage, usage)
        if (!name) continue
        const key = `${cap.UsagePage}:${usage}`
        const index = seen.get(key) || 0
        seen.set(key, index + 1)
        axes.push({
          usagePage: cap.UsagePage,
          usage,
          name,
          index,
          reportId: cap.ReportID,
          bitSize: cap.BitSize,
          logicalMin: cap.LogicalMin,
          logicalMax: cap.LogicalMax,
          physicalMin: cap.PhysicalMin,
          physicalMax: cap.PhysicalMax,
          linkCollection: cap.LinkCollection,
          absolute: Boolean(cap.IsAbsolute),
        })
      }
    }
    return axes
  }

  function readCaps(handle) {
    const preparsedOut = [0]
    const got = HidD_GetPreparsedData(handle, preparsedOut)
    if (!got || !preparsedOut[0]) {
      return { ok: false, error: `HidD_GetPreparsedData failed: Win32 ${GetLastError()}` }
    }
    const preparsed = preparsedOut[0]
    try {
      const caps = {}
      const capsStatus = HidP_GetCaps(preparsed, caps)
      if (capsStatus !== HIDP_STATUS_SUCCESS) {
        return { ok: false, error: `HidP_GetCaps failed: ${ntstatusHex(capsStatus)}`, preparsed }
      }
      const count = [caps.NumberInputValueCaps || 0]
      let valueCaps = []
      if (count[0] > 0) {
        const buffer = Array.from({ length: count[0] }, () => ({}))
        const status = HidP_GetValueCaps(HIDP_INPUT, buffer, count, preparsed)
        if (status !== HIDP_STATUS_SUCCESS) {
          return { ok: false, error: `HidP_GetValueCaps failed: ${ntstatusHex(status)}`, preparsed, caps }
        }
        valueCaps = buffer.slice(0, count[0])
      }
      return {
        ok: true,
        preparsed,
        caps: {
          usage: caps.Usage,
          usagePage: caps.UsagePage,
          inputReportByteLength: caps.InputReportByteLength,
          numberInputValueCaps: caps.NumberInputValueCaps,
          numberInputButtonCaps: caps.NumberInputButtonCaps,
        },
        valueCaps: valueCaps.map((cap) => ({
          usagePage: cap.UsagePage,
          reportId: cap.ReportID,
          isRange: Boolean(cap.IsRange),
          usageMin: cap.UsageMin,
          usageMax: cap.IsRange ? cap.UsageMax : cap.UsageMin,
          bitSize: cap.BitSize,
          reportCount: cap.ReportCount,
          logicalMin: cap.LogicalMin,
          logicalMax: cap.LogicalMax,
          physicalMin: cap.PhysicalMin,
          physicalMax: cap.PhysicalMax,
          linkCollection: cap.LinkCollection,
          isAbsolute: Boolean(cap.IsAbsolute),
        })),
        axes: expandCaps(valueCaps),
      }
    } catch (err) {
      HidD_FreePreparsedData(preparsed)
      throw err
    }
  }

  function queryCollection(devicePath) {
    if (!devicePath) return { ok: false, error: 'missing HID path' }
    const opened = openHandle(devicePath, false)
    if (!opened.ok) return opened
    try {
      const caps = readCaps(opened.handle)
      if (caps.preparsed) HidD_FreePreparsedData(caps.preparsed)
      if (!caps.ok) return { ok: false, error: caps.error, access: opened.access }
      return {
        ok: true,
        access: opened.access,
        caps: caps.caps,
        valueCaps: caps.valueCaps,
        axes: caps.axes,
      }
    } finally {
      CloseHandle(opened.handle)
    }
  }

  function decodeReport(preparsed, axisCaps, report, inputReportByteLength) {
    const source = Buffer.isBuffer(report) ? report : Buffer.from(report || [])
    const length = Math.max(source.length, Number(inputReportByteLength) || source.length)
    const bytes = Buffer.alloc(length)
    source.copy(bytes)
    const axes = []
    for (const axis of axisCaps) {
      const collections = axis.linkCollection ? [axis.linkCollection, 0] : [0]
      let status = -1
      const valueOut = [0]
      for (const collection of collections) {
        status = HidP_GetUsageValue(
          HIDP_INPUT,
          axis.usagePage,
          collection,
          axis.usage,
          valueOut,
          preparsed,
          bytes,
          bytes.length,
        )
        if (status === HIDP_STATUS_SUCCESS) {
          axis.linkCollection = collection
          break
        }
      }
      if (status !== HIDP_STATUS_SUCCESS) {
        axes.push({
          ...axis,
          raw: null,
          scaled: null,
          valid: false,
          normalized: null,
          decodeError: ntstatusHex(status),
        })
        continue
      }
      const raw = signExtend(valueOut[0], axis.bitSize, axis.logicalMin)
      let scaled = null
      const scaledOut = [0]
      const scaledStatus = HidP_GetScaledUsageValue(
        HIDP_INPUT,
        axis.usagePage,
        axis.linkCollection || 0,
        axis.usage,
        scaledOut,
        preparsed,
        bytes,
        bytes.length,
      )
      if (scaledStatus === HIDP_STATUS_SUCCESS) scaled = scaledOut[0]
      const valid = raw >= axis.logicalMin && raw <= axis.logicalMax
      const decoded = {
        usagePage: axis.usagePage,
        usage: axis.usage,
        name: axis.name,
        index: axis.index,
        raw,
        scaled,
        logicalMin: axis.logicalMin,
        logicalMax: axis.logicalMax,
        valid,
      }
      decoded.normalized = valid ? normalizeHardwareAxis(decoded, { bipolar: axis.logicalMin < 0 }) : null
      axes.push(decoded)
    }
    return { ok: true, axes }
  }

  function openReader(devicePath) {
    const opened = openHandle(devicePath, true)
    if (!opened.ok) throw new Error(opened.error)
    if (opened.access !== 'read') {
      CloseHandle(opened.handle)
      throw new Error('HID collection opened for query only; input reports need read access')
    }
    const caps = readCaps(opened.handle)
    if (!caps.ok) {
      CloseHandle(opened.handle)
      throw new Error(caps.error)
    }
    const event = CreateEventW(null, true, false, null)
    let pending = false
    let closed = false
    const reportLength = Math.max(1, caps.caps.inputReportByteLength || 64)

    function readTimeout(timeoutMs) {
      if (closed) return null
      const buffer = Buffer.alloc(reportLength)
      const overlapped = {
        Internal: 0,
        InternalHigh: 0,
        Offset: 0,
        OffsetHigh: 0,
        hEvent: event,
      }
      if (!pending) {
        ResetEvent(event)
        const started = ReadFile(opened.handle, buffer, buffer.length, null, overlapped)
        if (!started) {
          const err = GetLastError()
          if (err !== 997) {
            throw new Error(`ReadFile failed: Win32 ${err}`)
          }
          pending = true
        } else {
          const read = [0]
          GetOverlappedResult(opened.handle, overlapped, read, false)
          return buffer.subarray(0, read[0] || buffer.length)
        }
      }
      const wait = WaitForSingleObject(event, Math.max(0, timeoutMs || 0))
      if (wait === WAIT_TIMEOUT) return null
      if (wait !== WAIT_OBJECT_0) throw new Error(`HID read wait failed: ${wait}`)
      const read = [0]
      const ok = GetOverlappedResult(opened.handle, overlapped, read, false)
      pending = false
      if (!ok) throw new Error(`GetOverlappedResult failed: Win32 ${GetLastError()}`)
      return buffer.subarray(0, read[0] || 0)
    }

    function close() {
      if (closed) return
      closed = true
      try { CancelIo(opened.handle) } catch (_) {}
      try { HidD_FreePreparsedData(caps.preparsed) } catch (_) {}
      CloseHandle(opened.handle)
      if (event) CloseHandle(event)
    }

    return {
      caps: caps.caps,
      axes: caps.axes,
      valueCaps: caps.valueCaps,
      readTimeout,
      decode(report) {
        return decodeReport(caps.preparsed, caps.axes, report, caps.caps.inputReportByteLength)
      },
      close,
    }
  }

  return {
    available: true,
    capsSize: koffi.sizeof(HIDP_CAPS),
    valueCapsSize: koffi.sizeof(HIDP_VALUE_CAPS),
    queryCollection,
    openReader,
  }
}

let sharedApi = null

function getHidUserApi() {
  if (!sharedApi) sharedApi = createHidUserApi()
  return sharedApi
}

module.exports = {
  HIDP_STATUS_SUCCESS,
  createHidUserApi,
  getHidUserApi,
  signExtend,
}
