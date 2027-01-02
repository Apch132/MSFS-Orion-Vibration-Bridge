'use strict'

/**
 * SimConnect variable catalog for Orion Bridge.
 *
 * Core definitions must stay complete for every supported aircraft.
 * Optional data is split into independent definition/request groups so one
 * unsupported name cannot poison unrelated optional packs.
 *
 * Names/units follow MSFS 2024 retail SDK docs (consulted 2026-12-09).
 * Protocol.SunRise is an open-handshake capability of node-simconnect; it is
 * NOT required merely because a SimVar appears in the 2024 documentation.
 */

/** Required float pack (definition id 1). [name, unit, stateKey] */
const CORE_FLOAT_VARS = Object.freeze([
  ['GEAR TOTAL PCT EXTENDED', 'percent', 'gearPct'],
  ['AIRSPEED TRUE', 'knots', 'airspeedKnots'],
  ['AIRSPEED MACH', 'mach', 'mach'],
  ['G FORCE', 'GForce', 'gForce'],
  ['INCIDENCE ALPHA', 'degrees', 'aoa'],
  ['VERTICAL SPEED', 'feet per minute', 'vertSpeedFpm'],
  ['SIM ON GROUND', 'bool', 'onGround'],
  ['GEAR LEFT POSITION', 'percent', 'gearLeftPct'],
  ['GEAR RIGHT POSITION', 'percent', 'gearRightPct'],
  ['GEAR CENTER POSITION', 'percent', 'gearNosePct'],
  ['GENERAL ENG RPM:1', 'rpm', 'engineRpm1'],
  ['GENERAL ENG RPM:2', 'rpm', 'engineRpm2'],
  ['GENERAL ENG RPM:3', 'rpm', 'engineRpm3'],
  ['GENERAL ENG RPM:4', 'rpm', 'engineRpm4'],
  ['STALL WARNING', 'bool', 'stallWarning'],
  ['TURB ENG AFTERBURNER PCT ACTIVE:1', 'percent', 'afterburnerPct1'],
  ['TURB ENG AFTERBURNER PCT ACTIVE:2', 'percent', 'afterburnerPct2'],
  ['SPOILERS HANDLE POSITION', 'percent', 'speedbrakePct'],
  ['ENGINE TYPE', 'number', 'engineType'],
  ['ROTOR RPM PCT:1', 'percent', 'rotorRpmPct'],
  ['TRAILING EDGE FLAPS LEFT PERCENT', 'percent', 'flapsLeftPct'],
  ['NUMBER OF ENGINES', 'number', 'numberOfEngines'],
  ['GENERAL ENG COMBUSTION:1', 'bool', 'engCombustion1'],
  ['GENERAL ENG COMBUSTION:2', 'bool', 'engCombustion2'],
  ['GENERAL ENG COMBUSTION:3', 'bool', 'engCombustion3'],
  ['GENERAL ENG COMBUSTION:4', 'bool', 'engCombustion4'],
  ['APU PCT RPM', 'percent', 'apuPctRpm'],
  ['AIRSPEED INDICATED', 'knots', 'indicatedAirspeedKnots'],
  ['GROUND VELOCITY', 'knots', 'groundSpeedKnots'],
  ['PLANE ALTITUDE', 'feet', 'altitudeFt'],
  ['PLANE HEADING DEGREES MAGNETIC', 'degrees', 'headingDeg'],
  ['PLANE PITCH DEGREES', 'degrees', 'pitchDeg'],
  ['PLANE BANK DEGREES', 'degrees', 'bankDeg'],
  ['INCIDENCE BETA', 'degrees', 'sideslipDeg'],
  ['OVERSPEED WARNING', 'bool', 'overspeedWarning'],
  ['AMBIENT WIND DIRECTION', 'degrees', 'windDirectionDeg'],
  ['AMBIENT WIND VELOCITY', 'knots', 'windVelocityKnots'],
  ['AILERON POSITION', 'position', 'aileronInput'],
  ['ELEVATOR POSITION', 'position', 'elevatorInput'],
  ['RUDDER POSITION', 'position', 'rudderInput'],
  ['GENERAL ENG THROTTLE LEVER POSITION:1', 'position', 'throttle1'],
  ['GENERAL ENG THROTTLE LEVER POSITION:2', 'position', 'throttle2'],
  ['BRAKE LEFT POSITION', 'position', 'brakeLeft'],
  ['BRAKE RIGHT POSITION', 'position', 'brakeRight'],
  ['TURB ENG N1:1', 'percent', 'engN1_1'],
  ['TURB ENG N1:2', 'percent', 'engN1_2'],
  ['TURB ENG N1:3', 'percent', 'engN1_3'],
  ['TURB ENG N1:4', 'percent', 'engN1_4'],
  ['TURB ENG N2:1', 'percent', 'engN2_1'],
  ['TURB ENG N2:2', 'percent', 'engN2_2'],
  ['TURB ENG N2:3', 'percent', 'engN2_3'],
  ['TURB ENG N2:4', 'percent', 'engN2_4'],
])

/**
 * Independent optional packs.
 * Contact-point slots 0–2 are anonymous index probes (SDK allows name or index).
 * Do NOT assume 0/1/2 = nose/left/right for CONTACT POINT_* on every aircraft.
 * GEAR IS ON GROUND uses documented Landing Gear Indices: 0 center, 1 left, 2 right.
 */
const OPTIONAL_GROUPS = Object.freeze([
  {
    id: 'surface_global',
    defId: 10,
    reqId: 10,
    vars: Object.freeze([
      ['SURFACE TYPE', 'enum', 'surfaceType'],
      ['SURFACE CONDITION', 'enum', 'surfaceCondition'],
      ['SURFACE INFO VALID', 'bool', 'surfaceInfoValid'],
    ]),
  },
  {
    id: 'contact_state',
    defId: 11,
    reqId: 11,
    vars: Object.freeze([
      ['CONTACT POINT COMPRESSION:0', 'position', 'contactCompression0'],
      ['CONTACT POINT COMPRESSION:1', 'position', 'contactCompression1'],
      ['CONTACT POINT COMPRESSION:2', 'position', 'contactCompression2'],
      ['CONTACT POINT IS ON GROUND:0', 'bool', 'contactOnGround0'],
      ['CONTACT POINT IS ON GROUND:1', 'bool', 'contactOnGround1'],
      ['CONTACT POINT IS ON GROUND:2', 'bool', 'contactOnGround2'],
      ['GEAR IS ON GROUND:0', 'bool', 'gearOnGround0'],
      ['GEAR IS ON GROUND:1', 'bool', 'gearOnGround1'],
      ['GEAR IS ON GROUND:2', 'bool', 'gearOnGround2'],
    ]),
  },
  {
    id: 'contact_surface',
    defId: 12,
    reqId: 12,
    vars: Object.freeze([
      ['CONTACT POINT SURFACE TYPE:0', 'enum', 'contactSurfaceType0'],
      ['CONTACT POINT SURFACE TYPE:1', 'enum', 'contactSurfaceType1'],
      ['CONTACT POINT SURFACE TYPE:2', 'enum', 'contactSurfaceType2'],
      ['CONTACT POINT IS SKIDDING:0', 'bool', 'contactIsSkidding0'],
      ['CONTACT POINT IS SKIDDING:1', 'bool', 'contactIsSkidding1'],
      ['CONTACT POINT IS SKIDDING:2', 'bool', 'contactIsSkidding2'],
      ['CONTACT POINT SKIDDING FACTOR:0', 'percent over 100', 'contactSkidFactor0'],
      ['CONTACT POINT SKIDDING FACTOR:1', 'percent over 100', 'contactSkidFactor1'],
      ['CONTACT POINT SKIDDING FACTOR:2', 'percent over 100', 'contactSkidFactor2'],
    ]),
  },
  {
    id: 'accel',
    defId: 13,
    reqId: 13,
    vars: Object.freeze([
      ['ACCELERATION BODY X', 'feet per second squared', 'accelBodyX'],
      ['ACCELERATION BODY Y', 'feet per second squared', 'accelBodyY'],
      ['ACCELERATION BODY Z', 'feet per second squared', 'accelBodyZ'],
      ['ROTATION ACCELERATION BODY X', 'radians per second squared', 'rotAccelBodyX'],
      ['ROTATION ACCELERATION BODY Y', 'radians per second squared', 'rotAccelBodyY'],
      ['ROTATION ACCELERATION BODY Z', 'radians per second squared', 'rotAccelBodyZ'],
    ]),
  },
  {
    id: 'engines_opt',
    defId: 14,
    reqId: 14,
    vars: Object.freeze([
      ['GENERAL ENG PCT MAX RPM:1', 'percent', 'engPctMaxRpm1'],
      ['GENERAL ENG PCT MAX RPM:2', 'percent', 'engPctMaxRpm2'],
      ['GENERAL ENG PCT MAX RPM:3', 'percent', 'engPctMaxRpm3'],
      ['GENERAL ENG PCT MAX RPM:4', 'percent', 'engPctMaxRpm4'],
      ['GENERAL ENG REVERSE THRUST ENGAGED:1', 'bool', 'engReverse1'],
      ['GENERAL ENG REVERSE THRUST ENGAGED:2', 'bool', 'engReverse2'],
    ]),
  },
  {
    id: 'helo_opt',
    defId: 15,
    reqId: 15,
    vars: Object.freeze([
      ['FREEWHEELING UNIT ENGAGED:1', 'bool', 'freewheelEngaged1'],
      ['ROTOR RPM:1', 'rpm', 'rotorRpm1'],
      ['DISK CONING PCT:1', 'percent over 100', 'diskConingPct1'],
    ]),
  },
  {
    id: 'touchdown_diag',
    defId: 16,
    reqId: 16,
    vars: Object.freeze([
      // LAST touchdown value (persists). Consume only on a ground-contact transition.
      ['PLANE TOUCHDOWN NORMAL VELOCITY', 'feet per second', 'touchdownNormalVelocity'],
    ]),
  },
  {
    id: 'warnings_opt',
    defId: 17,
    reqId: 17,
    vars: Object.freeze([
      // Telemetry-only; SDK notes set has no simulation effect. Read may still work.
      ['MASTER WARNING ACTIVE', 'bool', 'masterWarningActive'],
      ['MASTER CAUTION ACTIVE', 'bool', 'masterCautionActive'],
    ]),
  },
  {
    // Contact points beyond 0–2: more wheels, but also tail, wing tip and belly scrape points.
    id: 'contact_extra',
    defId: 18,
    reqId: 18,
    vars: Object.freeze(Array.from({ length: 22 }, (_, i) => (
      Object.freeze([`CONTACT POINT IS ON GROUND:${i + 3}`, 'bool', `contactOnGround${i + 3}`])
    ))),
  },
  {
    id: 'weight_opt',
    defId: 19,
    reqId: 19,
    vars: Object.freeze([
      ['TOTAL WEIGHT', 'pounds', 'totalWeightLb'],
    ]),
  },
  {
    id: 'engine_start',
    defId: 20,
    reqId: 20,
    vars: Object.freeze([1, 2, 3, 4].map((n) => (
      Object.freeze([`GENERAL ENG STARTER:${n}`, 'bool', `engStarter${n}`])
    ))),
  },
  {
    // Some airliners never set GENERAL ENG REVERSE THRUST ENGAGED; the nozzle does move.
    id: 'reverse_nozzle',
    defId: 21,
    reqId: 21,
    vars: Object.freeze([1, 2, 3, 4].map((n) => (
      Object.freeze([`TURB ENG REVERSE NOZZLE PERCENT:${n}`, 'percent', `engReverseNozzle${n}`])
    ))),
  },
  {
    id: 'pushback',
    defId: 22,
    reqId: 22,
    vars: Object.freeze([
      ['PUSHBACK ATTACHED', 'bool', 'pushbackAttached'],
    ]),
  },
  {
    id: 'engine_failure',
    defId: 23,
    reqId: 23,
    vars: Object.freeze([1, 2, 3, 4].flatMap((n) => [
      Object.freeze([`ENG FAILED:${n}`, 'bool', `engFailed${n}`]),
      Object.freeze([`ENG ON FIRE:${n}`, 'bool', `engOnFire${n}`]),
    ])),
  },
  {
    // Detent angle of the iniBuilds Airbus levers: 0 idle, 25 CLB, 35 FLX/MCT, 45 TOGA.
    // GENERAL ENG THROTTLE LEVER POSITION follows N1 there. Other aircraft report 0.
    id: 'thrust_lever',
    defId: 24,
    reqId: 24,
    vars: Object.freeze([1, 2].map((n) => (
      Object.freeze([`L:INI_AUTOTHRUST_TLA:${n}`, 'number', `thrustLeverAngle${n}`])
    ))),
  },
  {
    // The iniBuilds A350 reports fires only here; ENG ON FIRE stays 0.
    id: 'fire_ini',
    defId: 25,
    reqId: 25,
    vars: Object.freeze([
      Object.freeze(['L:INI_FIRE_ENG_1_FIRE', 'number', 'engOnFireIni1']),
      Object.freeze(['L:INI_FIRE_ENG_2_FIRE', 'number', 'engOnFireIni2']),
      Object.freeze(['L:INI_FIRE_APU_FIRE', 'number', 'apuOnFireIni']),
      Object.freeze(['L:INI_FIRE_MLG_BAY', 'number', 'gearBayOnFireIni']),
    ]),
  },
  {
    // The iniBuilds A350 never sets OVERSPEED WARNING; this is its limit for the
    // current flaps and gear in knots indicated.
    id: 'speed_limit_ini',
    defId: 26,
    reqId: 26,
    vars: Object.freeze([
      Object.freeze(['L:INI_MAX_SPEED', 'number', 'speedLimitKnots']),
    ]),
  },
])

/** Flattened optional vars (for resets / tests). */
const OPTIONAL_FLOAT_VARS = Object.freeze(
  OPTIONAL_GROUPS.flatMap((group) => group.vars),
)

/** String pack (definition id 2). */
const STRING_VARS = Object.freeze([
  ['TITLE', null, 'title', 'STRING256'],
  ['CATEGORY', null, 'category', 'STRING256'],
  ['ATC TYPE', null, 'atcType', 'STRING32'],
  ['ATC MODEL', null, 'atcModel', 'STRING256'],
])

const DEF_ID_CORE = 1
const REQ_ID_CORE = 1
const DEF_ID_STRING = 2
const REQ_ID_STRING = 2

/** @deprecated single optional pack id — use OPTIONAL_GROUPS */
const DEF_ID_OPTIONAL = 3
/** @deprecated */
const REQ_ID_OPTIONAL = 3

function protocolCandidates(Protocol) {
  const out = []
  if (Protocol && Protocol.SunRise != null) {
    out.push({ label: 'SunRise', value: Protocol.SunRise })
  }
  if (Protocol && Protocol.KittyHawk != null) {
    out.push({ label: 'KittyHawk', value: Protocol.KittyHawk })
  }
  if (Protocol && Protocol.FSX_SP2 != null) {
    out.push({ label: 'FSX_SP2', value: Protocol.FSX_SP2 })
  }
  return out
}

/**
 * Open SimConnect trying newer protocols first.
 * Only advances to the next candidate when open() rejects; does not treat a
 * successful older-protocol session as a programming error.
 */
async function openSimConnectPreferred(sc, appName, log = () => {}) {
  const candidates = protocolCandidates(sc.Protocol)
  if (!candidates.length) {
    throw new Error('node-simconnect Protocol enum is missing FSX_SP2/SunRise')
  }
  let lastError = null
  for (const candidate of candidates) {
    try {
      const result = await sc.open(appName, candidate.value)
      log('info', `[SIM] Using protocol ${candidate.label}`)
      return { ...result, protocolLabel: candidate.label, protocolValue: candidate.value }
    } catch (err) {
      lastError = err
      // Best-effort: if a partial handle leaked on rejection, close it.
      try {
        if (err && err.handle && typeof err.handle.close === 'function') err.handle.close()
      } catch (_) { /* ignore */ }
      log(
        'warn',
        `[SIM] Protocol ${candidate.label} failed: ${err && err.message ? err.message : err}`,
      )
    }
  }
  throw lastError || new Error('Unable to open SimConnect')
}

function createOptionalGroupStatus() {
  const status = {}
  for (const group of OPTIONAL_GROUPS) {
    status[group.id] = 'pending'
  }
  return status
}

function createInitialFlightState() {
  const state = {
    gearPct: 0, airspeedKnots: 0, mach: 0, gForce: 1.0, aoa: 0,
    vertSpeedFpm: 0, onGround: 1,
    gearLeftPct: 0, gearRightPct: 0, gearNosePct: 0,
    engineRpm1: 0, engineRpm2: 0, engineRpm3: 0, engineRpm4: 0,
    stallWarning: 0,
    afterburnerPct1: 0, afterburnerPct2: 0,
    speedbrakePct: 0,
    engineType: 1,
    rotorRpmPct: 0,
    flapsLeftPct: 0,
    numberOfEngines: 1,
    engCombustion1: 0, engCombustion2: 0, engCombustion3: 0, engCombustion4: 0,
    apuPctRpm: 0,
    indicatedAirspeedKnots: 0,
    groundSpeedKnots: 0,
    altitudeFt: 0,
    headingDeg: 0,
    pitchDeg: 0,
    bankDeg: 0,
    sideslipDeg: 0,
    overspeedWarning: 0,
    windDirectionDeg: 0,
    windVelocityKnots: 0,
    aileronInput: 0,
    elevatorInput: 0,
    rudderInput: 0,
    throttle1: 0,
    throttle2: 0,
    brakeLeft: 0,
    brakeRight: 0,
    engN1_1: 0, engN1_2: 0, engN1_3: 0, engN1_4: 0,
    engN2_1: 0, engN2_2: 0, engN2_3: 0, engN2_4: 0,
    title: '',
    category: '',
    atcType: '',
    atcModel: '',
    // Optional keys start unavailable (null ≠ valid zero).
    surfaceType: null,
    surfaceCondition: null,
    surfaceInfoValid: null,
    contactCompression0: null,
    contactCompression1: null,
    contactCompression2: null,
    contactOnGround0: null,
    contactOnGround1: null,
    contactOnGround2: null,
    gearOnGround0: null,
    gearOnGround1: null,
    gearOnGround2: null,
    contactSurfaceType0: null,
    contactSurfaceType1: null,
    contactSurfaceType2: null,
    contactIsSkidding0: null,
    contactIsSkidding1: null,
    contactIsSkidding2: null,
    contactSkidFactor0: null,
    contactSkidFactor1: null,
    contactSkidFactor2: null,
    accelBodyX: null,
    accelBodyY: null,
    accelBodyZ: null,
    rotAccelBodyX: null,
    rotAccelBodyY: null,
    rotAccelBodyZ: null,
    engPctMaxRpm1: null,
    engPctMaxRpm2: null,
    engPctMaxRpm3: null,
    engPctMaxRpm4: null,
    engReverse1: null,
    engReverse2: null,
    freewheelEngaged1: null,
    rotorRpm1: null,
    diskConingPct1: null,
    touchdownNormalVelocity: null,
    masterWarningActive: null,
    masterCautionActive: null,
    totalWeightLb: null,
    engStarter1: null,
    engStarter2: null,
    engStarter3: null,
    engStarter4: null,
    engReverseNozzle1: null,
    engReverseNozzle2: null,
    engReverseNozzle3: null,
    engReverseNozzle4: null,
    pushbackAttached: null,
    engFailed1: null,
    engFailed2: null,
    engFailed3: null,
    engFailed4: null,
    engOnFire1: null,
    engOnFire2: null,
    engOnFire3: null,
    engOnFire4: null,
    engOnFireIni1: null,
    engOnFireIni2: null,
    apuOnFireIni: null,
    gearBayOnFireIni: null,
    speedLimitKnots: null,
    thrustLeverAngle1: null,
    thrustLeverAngle2: null,
    ...Object.fromEntries(
      Array.from({ length: 22 }, (_, i) => [`contactOnGround${i + 3}`, null]),
    ),
    _optionalGroups: createOptionalGroupStatus(),
    _optionalSimVarsActive: false,
    _lastSimDataAt: 0,
    _lastCoreDataAt: 0,
    _simProtocol: null,
  }
  return state
}

function resetOptionalFlightState(state) {
  for (const [, , key] of OPTIONAL_FLOAT_VARS) {
    state[key] = null
  }
  state._optionalGroups = createOptionalGroupStatus()
  state._optionalSimVarsActive = false
}

function resetOptionalGroup(state, group) {
  for (const [, , key] of group.vars) {
    state[key] = null
  }
  if (!state._optionalGroups) state._optionalGroups = createOptionalGroupStatus()
  state._optionalGroups[group.id] = 'disabled'
  state._optionalSimVarsActive = Object.values(state._optionalGroups).some((s) => s === 'active')
}

function findOptionalGroupByDefOrReq(id) {
  return OPTIONAL_GROUPS.find((g) => g.defId === id || g.reqId === id) || null
}

module.exports = {
  CORE_FLOAT_VARS,
  OPTIONAL_GROUPS,
  OPTIONAL_FLOAT_VARS,
  STRING_VARS,
  DEF_ID_CORE,
  REQ_ID_CORE,
  DEF_ID_STRING,
  REQ_ID_STRING,
  DEF_ID_OPTIONAL,
  REQ_ID_OPTIONAL,
  protocolCandidates,
  openSimConnectPreferred,
  createInitialFlightState,
  createOptionalGroupStatus,
  resetOptionalFlightState,
  resetOptionalGroup,
  findOptionalGroupByDefOrReq,
}
