'use strict'

/**
 * SimConnect variable catalog for Orion Bridge.
 *
 * Core definitions must stay complete for every supported aircraft: a single
 * unsupported name would otherwise poison the whole float pack.
 * Optional definitions are requested separately and may be disabled at runtime
 * when SimConnect reports a definition/exception error.
 *
 * Names and units follow the MSFS 2024 SDK SimVar documentation.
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
 * Optional float pack (definition id 3).
 * Values stay `null` until a successful sample arrives. A definition exception
 * disables the whole optional request so core telemetry remains usable.
 */
const OPTIONAL_FLOAT_VARS = Object.freeze([
  // Surface under the aircraft (enum 0..24). Fallback: ignore, use ground speed only.
  ['SURFACE TYPE', 'enum', 'surfaceType'],
  // Contact-point compression / ground flags (indices 0 nose / 1 left / 2 right).
  // Unit "position" is 0..1 per MSFS 2024 SDK; unavailable aircraft → null.
  ['CONTACT POINT COMPRESSION:0', 'position', 'contactCompression0'],
  ['CONTACT POINT COMPRESSION:1', 'position', 'contactCompression1'],
  ['CONTACT POINT COMPRESSION:2', 'position', 'contactCompression2'],
  ['CONTACT POINT IS ON GROUND:0', 'bool', 'contactOnGround0'],
  ['CONTACT POINT IS ON GROUND:1', 'bool', 'contactOnGround1'],
  ['CONTACT POINT IS ON GROUND:2', 'bool', 'contactOnGround2'],
  // Body-axis linear acceleration (ft/s²).
  ['ACCELERATION BODY X', 'feet per second squared', 'accelBodyX'],
  ['ACCELERATION BODY Y', 'feet per second squared', 'accelBodyY'],
  ['ACCELERATION BODY Z', 'feet per second squared', 'accelBodyZ'],
  // Normalized engine RPM when the aircraft exposes rated output-shaft speed.
  ['GENERAL ENG PCT MAX RPM:1', 'percent', 'engPctMaxRpm1'],
  ['GENERAL ENG PCT MAX RPM:2', 'percent', 'engPctMaxRpm2'],
  ['GENERAL ENG PCT MAX RPM:3', 'percent', 'engPctMaxRpm3'],
  ['GENERAL ENG PCT MAX RPM:4', 'percent', 'engPctMaxRpm4'],
  // Helicopter freewheel / clutch engagement (1 = transmitting torque).
  ['FREEWHEELING UNIT ENGAGED:1', 'bool', 'freewheelEngaged1'],
  ['ROTOR RPM:1', 'rpm', 'rotorRpm1'],
])

/** String pack (definition id 2). */
const STRING_VARS = Object.freeze([
  ['TITLE', null, 'title', 'STRING256'],
  ['CATEGORY', null, 'category', 'STRING256'],
  ['ATC TYPE', null, 'atcType', 'STRING32'],
])

const DEF_ID_CORE = 1
const REQ_ID_CORE = 1
const DEF_ID_STRING = 2
const REQ_ID_STRING = 2
const DEF_ID_OPTIONAL = 3
const REQ_ID_OPTIONAL = 3

/**
 * Prefer MSFS 2024 SunRise, then KittyHawk, then FSX_SP2.
 * @param {object} Protocol enum from node-simconnect
 * @returns {{ label: string, value: number }[]}
 */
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
 * @param {{ open: Function, Protocol: object }} sc
 * @param {string} appName
 * @param {(level: string, msg: string) => void} [log]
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
      log(
        'warn',
        `[SIM] Protocol ${candidate.label} failed: ${err && err.message ? err.message : err}`,
      )
    }
  }
  throw lastError || new Error('Unable to open SimConnect')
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
    // Optional keys start unavailable (null ≠ valid zero).
    surfaceType: null,
    contactCompression0: null,
    contactCompression1: null,
    contactCompression2: null,
    contactOnGround0: null,
    contactOnGround1: null,
    contactOnGround2: null,
    accelBodyX: null,
    accelBodyY: null,
    accelBodyZ: null,
    engPctMaxRpm1: null,
    engPctMaxRpm2: null,
    engPctMaxRpm3: null,
    engPctMaxRpm4: null,
    freewheelEngaged1: null,
    rotorRpm1: null,
    _optionalSimVarsActive: false,
    _lastSimDataAt: 0,
    _simProtocol: null,
  }
  return state
}

function resetOptionalFlightState(state) {
  for (const [, , key] of OPTIONAL_FLOAT_VARS) {
    state[key] = null
  }
  state._optionalSimVarsActive = false
}

module.exports = {
  CORE_FLOAT_VARS,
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
  resetOptionalFlightState,
}
