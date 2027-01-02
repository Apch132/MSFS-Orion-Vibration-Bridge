/**
 * Documented Windows multimedia joystick reader (winmm).
 *
 * joyGetNumDevs, joyGetDevCapsW and joyGetPosEx are documented in joystickapi.h.
 * Windows axis letters X/Y/Z/R/U/V are not treated as pitch, roll, throttle or yaw.
 * JOYCAPS calls the fourth axis "rudder", but the same field is only "another axis".
 */

'use strict'

const JOYERR_NOERROR = 0
const JOYSTICK_ID_MAX = 16
const JOY_RETURNX = 0x00000001
const JOY_RETURNY = 0x00000002
const JOY_RETURNZ = 0x00000004
const JOY_RETURNR = 0x00000008
const JOY_RETURNU = 0x00000010
const JOY_RETURNV = 0x00000020
const JOY_RETURNALL = 0x000000ff
const JOYCAPS_HASZ = 0x0001
const JOYCAPS_HASR = 0x0002
const JOYCAPS_HASU = 0x0004
const JOYCAPS_HASV = 0x0008
const JOYINFOEX_SIZE = 52

const WINMM_AXES = Object.freeze([
  { name: 'X', flag: JOY_RETURNX, caps: null, min: 'wXmin', max: 'wXmax', pos: 'dwXpos' },
  { name: 'Y', flag: JOY_RETURNY, caps: null, min: 'wYmin', max: 'wYmax', pos: 'dwYpos' },
  { name: 'Z', flag: JOY_RETURNZ, caps: JOYCAPS_HASZ, min: 'wZmin', max: 'wZmax', pos: 'dwZpos' },
  { name: 'R', flag: JOY_RETURNR, caps: JOYCAPS_HASR, min: 'wRmin', max: 'wRmax', pos: 'dwRpos' },
  { name: 'U', flag: JOY_RETURNU, caps: JOYCAPS_HASU, min: 'wUmin', max: 'wUmax', pos: 'dwUpos' },
  { name: 'V', flag: JOY_RETURNV, caps: JOYCAPS_HASV, min: 'wVmin', max: 'wVmax', pos: 'dwVpos' },
])

function loadWinmm() {
  const koffi = require('koffi')
  const winmm = koffi.load('winmm.dll')
  const JOYCAPSW = koffi.struct('JOYCAPSW', {
    wMid: 'uint16',
    wPid: 'uint16',
    szPname: koffi.array('char16', 32),
    wXmin: 'uint32',
    wXmax: 'uint32',
    wYmin: 'uint32',
    wYmax: 'uint32',
    wZmin: 'uint32',
    wZmax: 'uint32',
    wNumButtons: 'uint32',
    wPeriodMin: 'uint32',
    wPeriodMax: 'uint32',
    wRmin: 'uint32',
    wRmax: 'uint32',
    wUmin: 'uint32',
    wUmax: 'uint32',
    wVmin: 'uint32',
    wVmax: 'uint32',
    wCaps: 'uint32',
    wMaxAxes: 'uint32',
    wNumAxes: 'uint32',
    wMaxButtons: 'uint32',
    szRegKey: koffi.array('char16', 32),
    szOEMVxD: koffi.array('char16', 260),
  })
  const JOYINFOEX = koffi.struct('JOYINFOEX', {
    dwSize: 'uint32',
    dwFlags: 'uint32',
    dwXpos: 'uint32',
    dwYpos: 'uint32',
    dwZpos: 'uint32',
    dwRpos: 'uint32',
    dwUpos: 'uint32',
    dwVpos: 'uint32',
    dwButtons: 'uint32',
    dwButtonNumber: 'uint32',
    dwPOV: 'uint32',
    dwReserved1: 'uint32',
    dwReserved2: 'uint32',
  })
  return {
    joyGetNumDevs: winmm.func('joyGetNumDevs', 'uint32', []),
    joyGetDevCapsW: winmm.func('joyGetDevCapsW', 'uint32', ['uint32', koffi.out(koffi.pointer(JOYCAPSW)), 'uint32']),
    joyGetPosEx: winmm.func('joyGetPosEx', 'uint32', ['uint32', koffi.inout(koffi.pointer(JOYINFOEX))]),
    capsSize: koffi.sizeof(JOYCAPSW),
    infoSize: koffi.sizeof(JOYINFOEX),
  }
}

function wideString(value) {
  if (typeof value === 'string') return value.replace(/\0.*$/, '').trim()
  if (!value) return ''
  const chars = []
  for (const code of value) {
    if (!code) break
    chars.push(String.fromCharCode(code))
  }
  return chars.join('').trim()
}

function createWinmmJoystickReader(options = {}) {
  const api = options.api || null
  let native = api

  function ensure() {
    if (native) return native
    if (process.platform !== 'win32') return null
    native = loadWinmm()
    return native
  }

  function listJoysticks() {
    const dll = ensure()
    if (!dll) return []
    const supported = Math.min(JOYSTICK_ID_MAX, Number(dll.joyGetNumDevs()) || 0)
    const found = []
    for (let id = 0; id < supported; id++) {
      const caps = {}
      const capsResult = dll.joyGetDevCapsW(id, caps, dll.capsSize || 0)
      if (capsResult !== JOYERR_NOERROR) continue
      const info = { dwSize: dll.infoSize || JOYINFOEX_SIZE, dwFlags: JOY_RETURNALL }
      const posResult = dll.joyGetPosEx(id, info)
      if (posResult !== JOYERR_NOERROR) continue
      const axes = []
      for (const spec of WINMM_AXES) {
        if (spec.caps != null && !(caps.wCaps & spec.caps)) continue
        const logicalMin = Number(caps[spec.min])
        const logicalMax = Number(caps[spec.max])
        const raw = Number(info[spec.pos])
        const valid = Number.isFinite(raw) && Number.isFinite(logicalMin) && Number.isFinite(logicalMax)
          && logicalMax !== logicalMin
          && raw >= Math.min(logicalMin, logicalMax)
          && raw <= Math.max(logicalMin, logicalMax)
        axes.push({
          usagePage: 0,
          usage: axes.length + 1,
          name: spec.name,
          index: 0,
          raw: Number.isFinite(raw) ? raw : 0,
          logicalMin,
          logicalMax,
          valid,
          source: 'winmm',
        })
      }
      found.push({
        id,
        vendorId: Number(caps.wMid) || 0,
        productId: Number(caps.wPid) || 0,
        name: wideString(caps.szPname) || `Windows joystick ${id + 1}`,
        axes,
      })
    }
    return found
  }

  return { listJoysticks }
}

module.exports = {
  JOYERR_NOERROR,
  JOY_RETURNALL,
  JOYCAPS_HASZ,
  JOYCAPS_HASR,
  JOYCAPS_HASU,
  JOYCAPS_HASV,
  createWinmmJoystickReader,
}
