/**
 * Shared telemetry types for the launcher frontend.
 * Mirror of lib/bridge/telemetry.js schemaVersion 1.
 */

export type SimConnectUiStatus = 'disconnected' | 'connecting' | 'connected' | 'error'
export type HidUiStatus = 'disconnected' | 'connected' | 'error'

export type TelemetryEngine = {
  index: number
  running: boolean
  rpmPercent: number
  n1Percent: number
  n2Percent: number
  combustion: boolean
}

export type HardwareAxis = {
  usagePage: number
  usage: number
  name: string
  index: number
  raw: number
  logicalMin: number
  logicalMax: number
  valid: boolean
  normalized: number | null
}

export type HardwareRoleKey =
  | 'roll'
  | 'pitch'
  | 'yaw'
  | 'throttle'
  | 'throttleLeft'
  | 'throttleRight'

export type HardwareRoleState = {
  value: number | null
  deviceId: string | null
  usagePage: number | null
  usage: number | null
  index: number | null
  name: string | null
  invert: boolean
  source: 'auto' | 'manual' | 'none'
}

export type HardwareDeviceState = {
  id: string
  name: string
  vendorId: number
  productId: number
  pid: number
  connected: boolean
  available: boolean
  stale: boolean
  source: 'hid' | 'winmm'
  windowsJoystickId: number | null
  axes: HardwareAxis[]
}

export type HardwareSnapshot = {
  source: 'hid'
  available: boolean
  stale: boolean
  updatedAt: number
  devices: HardwareDeviceState[]
  roles: Record<HardwareRoleKey, HardwareRoleState>
  assignmentSource: Record<HardwareRoleKey, HardwareRoleState['source']>
  joystick: {
    connected: boolean
    available: boolean
    x: number | null
    y: number | null
  }
  throttle: {
    connected: boolean
    available: boolean
    x: number | null
    y: number | null
    axes: HardwareAxis[]
  }
}

export const HARDWARE_ROLE_KEYS: HardwareRoleKey[] = [
  'roll',
  'pitch',
  'yaw',
  'throttle',
  'throttleLeft',
  'throttleRight',
]

export function createEmptyHardwareRole(): HardwareRoleState {
  return {
    value: null,
    deviceId: null,
    usagePage: null,
    usage: null,
    index: null,
    name: null,
    invert: false,
    source: 'none',
  }
}

export function createEmptyHardwareRoles(): Record<HardwareRoleKey, HardwareRoleState> {
  return {
    roll: createEmptyHardwareRole(),
    pitch: createEmptyHardwareRole(),
    yaw: createEmptyHardwareRole(),
    throttle: createEmptyHardwareRole(),
    throttleLeft: createEmptyHardwareRole(),
    throttleRight: createEmptyHardwareRole(),
  }
}

export type TelemetrySnapshot = {
  schemaVersion: number
  timestamp: number
  stale?: boolean
  connection: {
    simconnect: SimConnectUiStatus
    hid: HidUiStatus
  }
  aircraft: {
    title: string
    /** Aircraft type, the same for all liveries. Key for own slider sets. */
    model: string
    type: string
    category: string
    isHelicopter: boolean
    engineCount: number
  }
  flight: {
    indicatedAirspeedKts: number
    trueAirspeedKts: number
    groundSpeedKts: number
    altitudeFt: number
    verticalSpeedFpm: number
    headingDeg: number
    pitchDeg: number
    bankDeg: number
    mach: number
    gForce: number
    angleOfAttackDeg: number
    sideslipDeg: number
    windDirectionDeg: number
    windVelocityKts: number
  }
  aircraftState: {
    onGround: boolean
    gearPosition: number
    flapsPosition: number
    spoilersPosition: number
    stallWarning: boolean
    overspeedWarning: boolean
    afterburnerActive: boolean
    /** Optional tri-state from SimConnect; null = unknown/unsupported. */
    masterWarning: boolean | null
    masterCaution: boolean | null
  }
  controls: {
    stickX: number
    stickY: number
    rudder: number
    leftThrottle: number
    rightThrottle: number
    brakesLeft: number
    brakesRight: number
  }
  hardware: HardwareSnapshot
  engines: TelemetryEngine[]
  /** Current strength per grip and per effect, 0..100. */
  haptics: {
    throttleLeft: number
    throttleRight: number
    joystick: number
    effects: Record<string, number>
  }
}

export type FlightEventKind =
  | 'takeoff'
  | 'gear_up'
  | 'flaps_retracted'
  | 'mach_1'
  | 'landing'
  | 'touchdown'

export type FlightEvent = {
  kind: FlightEventKind
  timestamp: number
}

export const FLIGHT_EVENT_LABELS: Record<FlightEventKind, string> = {
  takeoff: 'Takeoff',
  gear_up: 'Gear Up',
  flaps_retracted: 'Flaps Retracted',
  mach_1: 'Mach 1',
  landing: 'Landing',
  touchdown: 'Touchdown',
}

export function createEmptyHardware(): HardwareSnapshot {
  return {
    source: 'hid',
    available: false,
    stale: true,
    updatedAt: 0,
    devices: [],
    roles: createEmptyHardwareRoles(),
    assignmentSource: {
      roll: 'none',
      pitch: 'none',
      yaw: 'none',
      throttle: 'none',
      throttleLeft: 'none',
      throttleRight: 'none',
    },
    joystick: { connected: false, available: false, x: null, y: null },
    throttle: { connected: false, available: false, x: null, y: null, axes: [] },
  }
}

export function createEmptyTelemetry(): TelemetrySnapshot {
  return {
    schemaVersion: 1,
    timestamp: 0,
    stale: false,
    connection: {
      simconnect: 'disconnected',
      hid: 'disconnected',
    },
    aircraft: {
      title: '',
      model: '',
      type: '',
      category: '',
      isHelicopter: false,
      engineCount: 0,
    },
    flight: {
      indicatedAirspeedKts: 0,
      trueAirspeedKts: 0,
      groundSpeedKts: 0,
      altitudeFt: 0,
      verticalSpeedFpm: 0,
      headingDeg: 0,
      pitchDeg: 0,
      bankDeg: 0,
      mach: 0,
      gForce: 1,
      angleOfAttackDeg: 0,
      sideslipDeg: 0,
      windDirectionDeg: 0,
      windVelocityKts: 0,
    },
    aircraftState: {
      onGround: true,
      gearPosition: 0,
      flapsPosition: 0,
      spoilersPosition: 0,
      stallWarning: false,
      overspeedWarning: false,
      afterburnerActive: false,
      masterWarning: null,
      masterCaution: null,
    },
    controls: {
      stickX: 0,
      stickY: 0,
      rudder: 0,
      leftThrottle: 0,
      rightThrottle: 0,
      brakesLeft: 0,
      brakesRight: 0,
    },
    hardware: createEmptyHardware(),
    engines: [],
    haptics: { throttleLeft: 0, throttleRight: 0, joystick: 0, effects: {} },
  }
}

function finite(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function asStatus(value: unknown, allowed: string[], fallback: string): string {
  return typeof value === 'string' && allowed.includes(value) ? value : fallback
}

/** Minimal validation of a host telemetry payload. */
export function asTelemetrySnapshot(value: unknown): TelemetrySnapshot | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const flight = (raw.flight && typeof raw.flight === 'object'
    ? raw.flight
    : {}) as Record<string, unknown>
  const aircraft = (raw.aircraft && typeof raw.aircraft === 'object'
    ? raw.aircraft
    : {}) as Record<string, unknown>
  const aircraftState = (raw.aircraftState && typeof raw.aircraftState === 'object'
    ? raw.aircraftState
    : {}) as Record<string, unknown>
  const controls = (raw.controls && typeof raw.controls === 'object'
    ? raw.controls
    : {}) as Record<string, unknown>
  const connection = (raw.connection && typeof raw.connection === 'object'
    ? raw.connection
    : {}) as Record<string, unknown>

  const empty = createEmptyTelemetry()
  return {
    schemaVersion: finite(raw.schemaVersion, 1),
    timestamp: finite(raw.timestamp, 0),
    stale: Boolean(raw.stale),
    connection: {
      simconnect: asStatus(
        connection.simconnect,
        ['disconnected', 'connecting', 'connected', 'error'],
        'disconnected',
      ) as TelemetrySnapshot['connection']['simconnect'],
      hid: asStatus(
        connection.hid,
        ['disconnected', 'connected', 'error'],
        'disconnected',
      ) as TelemetrySnapshot['connection']['hid'],
    },
    aircraft: {
      title: typeof aircraft.title === 'string' ? aircraft.title : '',
      model: typeof aircraft.model === 'string' ? aircraft.model : '',
      type: typeof aircraft.type === 'string' ? aircraft.type : '',
      category: typeof aircraft.category === 'string' ? aircraft.category : '',
      isHelicopter: Boolean(aircraft.isHelicopter),
      engineCount: Math.max(0, Math.round(finite(aircraft.engineCount, 0))),
    },
    flight: {
      indicatedAirspeedKts: finite(flight.indicatedAirspeedKts, empty.flight.indicatedAirspeedKts),
      trueAirspeedKts: finite(flight.trueAirspeedKts, empty.flight.trueAirspeedKts),
      groundSpeedKts: finite(flight.groundSpeedKts, empty.flight.groundSpeedKts),
      altitudeFt: finite(flight.altitudeFt, empty.flight.altitudeFt),
      verticalSpeedFpm: finite(flight.verticalSpeedFpm, empty.flight.verticalSpeedFpm),
      headingDeg: finite(flight.headingDeg, empty.flight.headingDeg),
      pitchDeg: finite(flight.pitchDeg, empty.flight.pitchDeg),
      bankDeg: finite(flight.bankDeg, empty.flight.bankDeg),
      mach: finite(flight.mach, empty.flight.mach),
      gForce: finite(flight.gForce, empty.flight.gForce),
      angleOfAttackDeg: finite(flight.angleOfAttackDeg, empty.flight.angleOfAttackDeg),
      sideslipDeg: finite(flight.sideslipDeg, empty.flight.sideslipDeg),
      windDirectionDeg: finite(flight.windDirectionDeg, empty.flight.windDirectionDeg),
      windVelocityKts: finite(flight.windVelocityKts, empty.flight.windVelocityKts),
    },
    aircraftState: {
      onGround: Boolean(aircraftState.onGround),
      gearPosition: finite(aircraftState.gearPosition, 0),
      flapsPosition: finite(aircraftState.flapsPosition, 0),
      spoilersPosition: finite(aircraftState.spoilersPosition, 0),
      stallWarning: Boolean(aircraftState.stallWarning),
      overspeedWarning: Boolean(aircraftState.overspeedWarning),
      afterburnerActive: Boolean(aircraftState.afterburnerActive),
      masterWarning: aircraftState.masterWarning == null
        ? null
        : Boolean(aircraftState.masterWarning),
      masterCaution: aircraftState.masterCaution == null
        ? null
        : Boolean(aircraftState.masterCaution),
    },
    controls: {
      stickX: finite(controls.stickX, 0),
      stickY: finite(controls.stickY, 0),
      rudder: finite(controls.rudder, 0),
      leftThrottle: finite(controls.leftThrottle, 0),
      rightThrottle: finite(controls.rightThrottle, 0),
      brakesLeft: finite(controls.brakesLeft, 0),
      brakesRight: finite(controls.brakesRight, 0),
    },
    hardware: asHardwareSnapshot(raw.hardware),
    engines: Array.isArray(raw.engines)
      ? raw.engines.map((eng, idx) => {
          const e = (eng && typeof eng === 'object' ? eng : {}) as Record<string, unknown>
          return {
            index: Math.round(finite(e.index, idx + 1)),
            running: Boolean(e.running),
            rpmPercent: finite(e.rpmPercent, 0),
            n1Percent: finite(e.n1Percent, 0),
            n2Percent: finite(e.n2Percent, 0),
            combustion: Boolean(e.combustion),
          }
        })
      : [],
    haptics: normalizeHaptics(raw.haptics),
  }
}

function nullableNumber(value: unknown): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function asHardwareAxis(value: unknown): HardwareAxis | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.name !== 'string') return null
  return {
    usagePage: Math.round(finite(raw.usagePage, 1)),
    usage: Math.round(finite(raw.usage, 0)),
    name: raw.name,
    index: Math.max(0, Math.round(finite(raw.index, 0))),
    raw: finite(raw.raw, 0),
    logicalMin: finite(raw.logicalMin, 0),
    logicalMax: finite(raw.logicalMax, 0),
    valid: raw.valid !== false,
    normalized: nullableNumber(raw.normalized),
  }
}

function asRoleSource(value: unknown): HardwareRoleState['source'] {
  return value === 'auto' || value === 'manual' || value === 'none' ? value : 'none'
}

function asHardwareRole(value: unknown): HardwareRoleState {
  const empty = createEmptyHardwareRole()
  if (!value || typeof value !== 'object') return empty
  const raw = value as Record<string, unknown>
  return {
    value: nullableNumber(raw.value),
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : null,
    usagePage: raw.usagePage == null ? null : Math.round(finite(raw.usagePage, 0)),
    usage: raw.usage == null ? null : Math.round(finite(raw.usage, 0)),
    index: raw.index == null ? null : Math.max(0, Math.round(finite(raw.index, 0))),
    name: typeof raw.name === 'string' ? raw.name : null,
    invert: Boolean(raw.invert),
    source: asRoleSource(raw.source),
  }
}

function asHardwareDevice(value: unknown): HardwareDeviceState | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || !raw.id) return null
  const productId = Math.round(finite(raw.productId, finite(raw.pid, 0)))
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : raw.id,
    vendorId: Math.round(finite(raw.vendorId, 0)),
    productId,
    pid: productId,
    connected: Boolean(raw.connected),
    available: Boolean(raw.available),
    stale: raw.stale !== false,
    source: raw.source === 'winmm' ? 'winmm' : 'hid',
    windowsJoystickId: raw.windowsJoystickId == null ? null : Math.round(finite(raw.windowsJoystickId, 0)),
    axes: Array.isArray(raw.axes)
      ? raw.axes.map(asHardwareAxis).filter((axis): axis is HardwareAxis => axis != null)
      : [],
  }
}

function asHardwareSnapshot(value: unknown): HardwareSnapshot {
  const empty = createEmptyHardware()
  if (!value || typeof value !== 'object') return empty
  const raw = value as Record<string, unknown>
  const joystick = (raw.joystick && typeof raw.joystick === 'object' ? raw.joystick : {}) as Record<string, unknown>
  const throttle = (raw.throttle && typeof raw.throttle === 'object' ? raw.throttle : {}) as Record<string, unknown>
  const rolesRaw = (raw.roles && typeof raw.roles === 'object' ? raw.roles : {}) as Record<string, unknown>
  const roles = createEmptyHardwareRoles()
  const assignmentSource = { ...empty.assignmentSource }
  for (const role of HARDWARE_ROLE_KEYS) {
    roles[role] = asHardwareRole(rolesRaw[role])
    assignmentSource[role] = roles[role].source
  }
  return {
    source: 'hid',
    available: Boolean(raw.available),
    stale: raw.stale !== false,
    updatedAt: finite(raw.updatedAt, 0),
    devices: Array.isArray(raw.devices)
      ? raw.devices.map(asHardwareDevice).filter((device): device is HardwareDeviceState => device != null)
      : [],
    roles,
    assignmentSource,
    joystick: {
      connected: Boolean(joystick.connected),
      available: Boolean(joystick.available),
      x: nullableNumber(joystick.x),
      y: nullableNumber(joystick.y),
    },
    throttle: {
      connected: Boolean(throttle.connected),
      available: Boolean(throttle.available),
      x: nullableNumber(throttle.x),
      y: nullableNumber(throttle.y),
      axes: Array.isArray(throttle.axes)
        ? throttle.axes.map(asHardwareAxis).filter((axis): axis is HardwareAxis => axis != null)
        : [],
    },
  }
}

function normalizeHaptics(value: unknown): TelemetrySnapshot['haptics'] {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const effects = (raw.effects && typeof raw.effects === 'object' ? raw.effects : {}) as Record<string, unknown>
  return {
    throttleLeft: finite(raw.throttleLeft, 0),
    throttleRight: finite(raw.throttleRight, 0),
    joystick: finite(raw.joystick, 0),
    effects: Object.fromEntries(
      Object.entries(effects).map(([key, level]) => [key, finite(level, 0)]),
    ),
  }
}

export function asFlightEvent(value: unknown): FlightEvent | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const kind = raw.kind
  const allowed: FlightEventKind[] = [
    'takeoff',
    'gear_up',
    'flaps_retracted',
    'mach_1',
    'landing',
    'touchdown',
  ]
  if (typeof kind !== 'string' || !allowed.includes(kind as FlightEventKind)) return null
  return {
    kind: kind as FlightEventKind,
    timestamp: finite(raw.timestamp, Date.now()),
  }
}
