/**
 * Windows HID helpers used to read a device report descriptor.
 * IOCTL_HID_GET_REPORT_DESCRIPTOR = CTL_CODE(0x000b, 0x001, METHOD_NEITHER, FILE_ANY_ACCESS)
 * Documented by Microsoft hidport.h as 0x000B0007.
 */

'use strict'

const IOCTL_HID_GET_REPORT_DESCRIPTOR = 0x000b0007
const GENERIC_READ = 0x80000000
const FILE_SHARE_READ = 0x00000001
const FILE_SHARE_WRITE = 0x00000002
const OPEN_EXISTING = 3
const FILE_ATTRIBUTE_NORMAL = 0x80
const INVALID_HANDLE_VALUE = -1
const DESCRIPTOR_BUFFER_SIZE = 4096

function loadKoffi() {
  return require('koffi')
}

function createWindowsDescriptorReader() {
  if (process.platform !== 'win32') {
    return {
      readReportDescriptor() {
        throw new Error('HID report descriptors can be read from Windows HID paths only')
      },
    }
  }

  const koffi = loadKoffi()
  const kernel32 = koffi.load('kernel32.dll')
  const CreateFileW = kernel32.func('CreateFileW', 'intptr', [
    'str16',
    'uint32',
    'uint32',
    'void *',
    'uint32',
    'uint32',
    'intptr',
  ])
  const DeviceIoControl = kernel32.func('DeviceIoControl', 'bool', [
    'intptr',
    'uint32',
    'void *',
    'uint32',
    'void *',
    'uint32',
    koffi.inout(koffi.pointer('uint32')),
    'void *',
  ])
  const CloseHandle = kernel32.func('CloseHandle', 'bool', ['intptr'])

  function readReportDescriptor(devicePath) {
    if (!devicePath) throw new Error('missing HID path')
    const handle = CreateFileW(
      devicePath,
      GENERIC_READ,
      FILE_SHARE_READ | FILE_SHARE_WRITE,
      null,
      OPEN_EXISTING,
      FILE_ATTRIBUTE_NORMAL,
      0,
    )
    if (!handle || handle === INVALID_HANDLE_VALUE) {
      throw new Error(`Could not open HID path for descriptor: ${devicePath}`)
    }
    try {
      const buffer = Buffer.alloc(DESCRIPTOR_BUFFER_SIZE)
      const returned = [0]
      const ok = DeviceIoControl(
        handle,
        IOCTL_HID_GET_REPORT_DESCRIPTOR,
        null,
        0,
        buffer,
        buffer.length,
        returned,
        null,
      )
      if (!ok || !returned[0]) {
        throw new Error('IOCTL_HID_GET_REPORT_DESCRIPTOR failed')
      }
      return buffer.subarray(0, returned[0])
    } finally {
      CloseHandle(handle)
    }
  }

  return { readReportDescriptor, IOCTL_HID_GET_REPORT_DESCRIPTOR }
}

module.exports = {
  IOCTL_HID_GET_REPORT_DESCRIPTOR,
  createWindowsDescriptorReader,
}
