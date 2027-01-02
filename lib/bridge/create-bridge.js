/**
 * Shared bridge runtime — unique orchestrator for SimConnect, HID, loops, reconnect.
 * Used by the CLI and by the launcher host process.
 *
 * Pass 3 reliability:
 * - Core-only haptic freshness (optional packs never refresh the watchdog)
 * - Exception correlation via packet sendId returned by node-simconnect 4.2.1
 * - Single haptic physics tick at HID cadence; SimConnect callbacks only mutate state
 * - Session generation guards against stale async open/close races
 */

'use strict'

const {
  safeNumber,
  buildVibPacket,
  intensityToHidByte,
  intensityToHidByteFine,
  createTouchdownTracker,
  resetTouchdownSession,
  normalizeCompression,
} = require('../vibration-core')
const {
  aircraftModelName,
  getDefaultBridgePreferences,
  getDeviceProfile,
  validateBridgePreferences,
} = require('./preferences')
const { computeEffectLevels, computeMotorIntensities } = require('./compute')
const { createLoadingGuard, isLoading } = require('./loading-guard')
const {
  buildTelemetrySnapshot,
  createFlightEventDetector,
  createTelemetryPublisher,
} = require('./telemetry')
const { createEmptyHardwareSnapshot } = require('./hardware-monitor')
const {
  CORE_FLOAT_VARS,
  OPTIONAL_GROUPS,
  OPTIONAL_FLOAT_VARS,
  STRING_VARS,
  DEF_ID_CORE,
  REQ_ID_CORE,
  DEF_ID_STRING,
  REQ_ID_STRING,
  openSimConnectPreferred,
  createInitialFlightState,
  resetOptionalFlightState,
  resetOptionalGroup,
  findOptionalGroupByDefOrReq,
} = require('./simvars')

const APP_VERSION = '1.2.1'
const WINWING_VID = 0x4098
const HID_ERROR_COOLDOWN_MS = 5000
const HID_REDISCOVER_MS = 3000
const SIM_RECONNECT_MS = 5000
const SEND_INTERVAL_MS = 20
/** Zero motors if core SimConnect samples stop (monotonic clock). */
const SIM_STALE_MS = 2000
/** Optional group silence → expire values to null without disabling the pack. */
const OPTIONAL_STALE_MS = 3000
/** Window to associate PLANE TOUCHDOWN NORMAL VELOCITY with air→ground. */
const TOUCHDOWN_ASSOCIATION_MS = 250
/** Bound packetId → operation map size per session. */
const PACKET_MAP_LIMIT = 256

const DEVICE_CONFIG = [
  {
    id: 'throttle',
    pid: 0xBD64,
    name: 'Throttle Base II',
    motors: [
      { subId: [0x01, 0xBF, 0x00, 0x00], motorIdx: 0, label: 'F15EX L', engineIdx: 0 },
      { subId: [0x02, 0xBF, 0x00, 0x00], motorIdx: 0, label: 'F15EX R', engineIdx: 1 },
    ],
  },
  {
    id: 'joystick',
    pid: 0xBEA8,
    name: 'Joystick Base 2',
    motors: [
      { subId: [0x07, 0xBE, 0x00, 0x00], motorIdx: 0, label: 'F16 JGRIP', engineIdx: null },
    ],
  },
]

/** @deprecated use CORE_FLOAT_VARS — kept as alias for older tests/docs */
const SIM_VARS = CORE_FLOAT_VARS
/** @deprecated use STRING_VARS */
const SIM_STRING_VARS = STRING_VARS

/**
 * @param {object} [options]
 * @param {object} [options.preferences]
 * @param {object} [options.hid] injectable HID module { devices(), HID }
 * @param {object} [options.simconnect] injectable { open, Protocol, SimConnectDataType, SimConnectPeriod, SimConnectConstants }
 * @param {() => number} [options.now] monotonic clock for watchdog / haptic timing
 * @param {() => number} [options.wallNow] wall clock for UI timestamps only
 * @param {boolean} [options.autoConnectSim=true]
 * @param {(level: string, message: string) => void} [options.logger]
 * @param {() => object} [options.getHardwareSnapshot] optional physical-axis snapshot provider
 */
function createBridge(options = {}) {
  const listeners = new Map()
  let preferences = validateBridgePreferences(
    options.preferences || getDefaultBridgePreferences(),
  )

  let status = 'stopped' // 'stopped' | 'starting' | 'running' | 'stopping'
  let simConnected = false
  let simConnecting = false
  let simApplicationName = null
  let simError = false
  /** Increments on every connect attempt / stop — stale callbacks must ignore old gens. */
  let sessionGeneration = 0

  const openDevices = {}
  const motorIntensities = {}
  const fineLevelMemory = {}
  const hidErrorLogAt = {}
  const touchdown = createTouchdownTracker()
  const meta = {
    lastEngineType: -1,
    lastEnginesRunning: -1,
    lastAircraftTitle: '',
    lastAccelMag: 0,
    lastRotAccelMag: 0,
    lastCompressionSum: null,
    touchdownTransition: null,
    touchdownAssociationMs: TOUCHDOWN_ASSOCIATION_MS,
    // Timers and learned contact points for bumps, braking and tail strike.
    ground: {},
  }
  const loadingGuard = createLoadingGuard()
  const state = createInitialFlightState()
  // Explicit absence — never treat 0 as "never received".
  state._lastCoreDataAt = null
  state._lastSimDataAt = null
  state._coreFresh = false
  state._hapticAllowed = false

  const flightEvents = createFlightEventDetector()
  const telemetryPublisher = createTelemetryPublisher()
  let lastUiTelemetry = null
  /** @type {Map<number, object>} defId → optional group */
  const activeOptionalGroups = new Map()
  /** @type {Map<number, number>} defId → last mono sample time */
  const optionalLastAt = new Map()
  /** @type {Map<number, object>} packet sendId → operation descriptor */
  const packetOps = new Map()

  let sendInterval = null
  let rediscoverInterval = null
  let reconnectTimer = null
  let activeSimHandle = null
  let connectingSim = false
  let stopWaiters = []
  let hapticComputeCount = 0
  let testAbort = null

  const now = options.now || (() => performance.now())
  const wallNow = options.wallNow || (() => Date.now())
  const autoConnectSim = options.autoConnectSim !== false

  function log(level, message) {
    if (typeof options.logger === 'function') {
      options.logger(level, message)
      return
    }
    if (level === 'error') console.error(message)
    else if (level === 'warn') console.warn(message)
    else console.log(message)
  }

  function on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set())
    listeners.get(event).add(handler)
    return () => listeners.get(event)?.delete(handler)
  }

  function emit(event, payload) {
    const set = listeners.get(event)
    if (!set) return
    for (const handler of set) {
      try { handler(payload) } catch (err) {
        log('error', `[bridge] listener error on ${event}: ${err && err.message ? err.message : err}`)
      }
    }
  }

  function simconnectStatus() {
    if (simError) return 'error'
    if (simConnected) return 'connected'
    if (simConnecting || connectingSim) return 'connecting'
    return 'disconnected'
  }

  function hidStatus() {
    return Object.keys(openDevices).length > 0 ? 'connected' : 'disconnected'
  }

  function coreIsFresh(mono = now()) {
    if (state._lastCoreDataAt == null) return false
    return (mono - state._lastCoreDataAt) <= SIM_STALE_MS
  }

  function hapticAllowed(mono = now()) {
    // Require a fresh complete core in the current run. Transport may flap during
    // reconnect while core age is still valid; ingestSimSample (tests) can supply core
    // without a live SimConnect handle.
    return status === 'running'
      && state._coreFresh
      && coreIsFresh(mono)
  }

  function getState() {
    return {
      status,
      running: status === 'running' || status === 'starting',
      simConnected,
      simApplicationName,
      simProtocol: state._simProtocol || null,
      optionalGroups: structuredClone(state._optionalGroups || {}),
      coreFresh: Boolean(state._coreFresh && coreIsFresh()),
      hapticAllowed: hapticAllowed(),
      sessionGeneration,
      hidOpenCount: Object.keys(openDevices).length,
      devices: DEVICE_CONFIG.map((cfg) => ({
        id: cfg.id,
        name: cfg.name,
        connected: Boolean(openDevices[cfg.pid]),
      })),
      preferences: structuredClone(preferences),
      version: APP_VERSION,
    }
  }

  function emitState() {
    emit('state', getState())
  }

  function telemetryStaleFlag() {
    if (!simConnected) return true
    if (state._lastCoreDataAt == null) return true
    return !coreIsFresh()
  }

  /** Computed haptic commands for the launcher, not measured motor activity or confirmed HID delivery. */
  function hapticsForUi() {
    const percent = (label) => (safeNumber(motorIntensities[label]) / 255) * 100
    const haptics = {
      throttleLeft: percent('F15EX L'),
      throttleRight: percent('F15EX R'),
      joystick: percent('F16 JGRIP'),
      effects: {},
    }
    const silent = !(haptics.throttleLeft || haptics.throttleRight || haptics.joystick)
    if (!silent && meta.lastPhysics) {
      haptics.effects = computeEffectLevels(
        meta.lastPhysics, preferences, aircraftModelName(state), DEVICE_CONFIG,
      )
    }
    return haptics
  }

  function currentHardwareSnapshot() {
    if (typeof options.getHardwareSnapshot !== 'function') {
      return createEmptyHardwareSnapshot()
    }
    try {
      return options.getHardwareSnapshot() || createEmptyHardwareSnapshot()
    } catch (_) {
      return createEmptyHardwareSnapshot()
    }
  }

  function telemetryConnectionMeta() {
    return {
      simconnect: simconnectStatus(),
      hid: hidStatus(),
      hidOpenCount: Object.keys(openDevices).length,
      simConnected,
      stale: telemetryStaleFlag(),
      haptics: hapticsForUi(),
      hardware: currentHardwareSnapshot(),
    }
  }

  function publishUiTelemetry(force = false, immediate = false) {
    const snapshot = buildTelemetrySnapshot(state, telemetryConnectionMeta(), wallNow())

    // Do not invent flight events from invalid / never-received core.
    const events = state._coreFresh && coreIsFresh()
      ? flightEvents.observe(snapshot, wallNow())
      : []
    for (const ev of events) {
      emit('flightEvent', ev)
    }

    if (force) {
      telemetryPublisher.reset()
    }
    const published = force ? snapshot : telemetryPublisher.maybePublish(snapshot, immediate)
    if (published) {
      lastUiTelemetry = published
      emit('telemetry', published)
    }
    return published
  }

  function getTelemetry() {
    const snapshot = lastUiTelemetry
      ? lastUiTelemetry
      : buildTelemetrySnapshot(state, telemetryConnectionMeta(), wallNow())
    return { ...snapshot, hardware: currentHardwareSnapshot() }
  }

  function zeroAllMotors() {
    for (const cfg of DEVICE_CONFIG) {
      for (const motor of cfg.motors) motorIntensities[motor.label] = 0
    }
  }

  function logHidError(key, message) {
    const t = Date.now()
    if ((hidErrorLogAt[key] || 0) + HID_ERROR_COOLDOWN_MS > t) return
    hidErrorLogAt[key] = t
    log('error', `[HID] ${message}`)
  }

  function loadHid() {
    if (options.hid) return options.hid
    // eslint-disable-next-line import/no-extraneous-dependencies
    return require('node-hid')
  }

  function loadSimConnect() {
    if (options.simconnect) return options.simconnect
    return require('node-simconnect')
  }

  function dropDevice(pid, reason) {
    const dev = openDevices[pid]
    if (!dev) return
    try { dev.removeAllListeners?.('error') } catch (_) {}
    try { dev.close() } catch (_) {}
    delete openDevices[pid]
    logHidError(`drop-${pid}`, `Closed PID 0x${Number(pid).toString(16).toUpperCase()}: ${reason}`)
    emitState()
  }

  function tryOpenDevice(cfg) {
    if (openDevices[cfg.pid] || status === 'stopped' || status === 'stopping') {
      return Boolean(openDevices[cfg.pid])
    }
    const HID = loadHid()
    const all = HID.devices()
    const d = all.find(x => x.vendorId === WINWING_VID && x.productId === cfg.pid)
    if (!d) return false
    try {
      const dev = new HID.HID(d.path)
      if (typeof dev.on === 'function') {
        dev.on('error', (err) => {
          logHidError(`err-${cfg.pid}`, `${cfg.name}: ${err && err.message ? err.message : 'error'}`)
          dropDevice(cfg.pid, 'device error')
        })
      }
      openDevices[cfg.pid] = dev
      log('info', `[HID] Opened: ${cfg.name}  [${cfg.motors.map(m => m.label).join(', ')}]`)
      emitState()
      return true
    } catch (e) {
      logHidError(`open-${cfg.pid}`, `Could not open ${cfg.name}: ${e.message}`)
      return false
    }
  }

  function openOrRefreshHidDevices() {
    let opened = 0
    for (const cfg of DEVICE_CONFIG) {
      if (openDevices[cfg.pid] || tryOpenDevice(cfg)) opened++
    }
    return opened
  }

  function closeHidDevices() {
    for (const pid of Object.keys(openDevices)) {
      const n = Number(pid)
      const dev = openDevices[n]
      try {
        if (dev) {
          dev.removeAllListeners?.('error')
          dev.close()
        }
      } catch (_) {}
      delete openDevices[n]
    }
  }

  function resetHapticTransitionState() {
    meta.lastAccelMag = 0
    meta.lastRotAccelMag = 0
    meta.lastCompressionSum = null
    meta.touchdownTransition = null
    // Timers of the cues must not play on after a gap or a loading screen.
    meta.ground = {}
    // Full session reset: next core frame is a baseline, not a synthetic landing.
    resetTouchdownSession(touchdown)
  }

  function markCoreLost(reason) {
    state._coreFresh = false
    state._hapticAllowed = false
    zeroAllMotors()
    resetHapticTransitionState()
    if (reason) log('warn', `[SIM] ${reason}`)
  }

  function rememberPacket(sendId, op) {
    if (!Number.isFinite(sendId)) return
    packetOps.set(sendId, op)
    if (packetOps.size > PACKET_MAP_LIMIT) {
      const first = packetOps.keys().next().value
      packetOps.delete(first)
    }
  }

  function cancelOptionalSubscription(handle, group, sc) {
    if (!handle || !group || !sc) return
    try {
      if (typeof handle.requestDataOnSimObject === 'function') {
        const sendId = handle.requestDataOnSimObject(
          group.reqId, group.defId,
          sc.SimConnectConstants.OBJECT_ID_USER,
          sc.SimConnectPeriod.NEVER,
          0, 0, 0, 0,
        )
        rememberPacket(sendId, {
          kind: 'cancel',
          scope: 'optional',
          groupId: group.id,
          defId: group.defId,
          reqId: group.reqId,
        })
      }
    } catch (_) { /* ignore */ }
    try {
      if (typeof handle.clearDataDefinition === 'function') {
        const sendId = handle.clearDataDefinition(group.defId)
        rememberPacket(sendId, {
          kind: 'clearDef',
          scope: 'optional',
          groupId: group.id,
          defId: group.defId,
        })
      }
    } catch (_) { /* ignore */ }
  }

  function disableOptionalGroup(group, reason, handle, sc) {
    if (!group) return
    activeOptionalGroups.delete(group.defId)
    optionalLastAt.delete(group.defId)
    resetOptionalGroup(state, group)
    if (handle && sc) cancelOptionalSubscription(handle, group, sc)
    log('warn', `[SIM] Optional group "${group.id}" disabled: ${reason}`)
  }

  function expireSilentOptionalGroups(mono) {
    for (const group of [...activeOptionalGroups.values()]) {
      const last = optionalLastAt.get(group.defId)
      if (last == null) continue
      if (mono - last <= OPTIONAL_STALE_MS) continue
      // Expire values to null; keep group registered (pending/stale), core untouched.
      for (const [, , key] of group.vars) state[key] = null
      if (state._optionalGroups) state._optionalGroups[group.id] = 'stale'
      optionalLastAt.set(group.defId, mono) // avoid log spam every tick
      log('warn', `[SIM] Optional group "${group.id}" expired (no samples ${OPTIONAL_STALE_MS}ms)`)
    }
  }

  function applyIntensities() {
    const mono = now()
    if (!hapticAllowed(mono)) {
      zeroAllMotors()
      state._hapticAllowed = false
      return
    }
    if (isLoading(loadingGuard, state, mono)) {
      zeroAllMotors()
      resetHapticTransitionState()
      state._hapticAllowed = false
      return
    }
    state._hapticAllowed = true
    hapticComputeCount += 1
    const next = computeMotorIntensities({
      state,
      preferences,
      validatedPreferences: preferences,
      touchdown,
      nowMs: mono,
      meta,
      deviceConfig: DEVICE_CONFIG,
      log: (msg) => log('info', msg),
    })
    for (const [label, value] of Object.entries(next)) {
      motorIntensities[label] = value
    }
  }

  function enforceTelemetryWatchdog() {
    if (status !== 'running') return
    if (state._lastCoreDataAt == null) {
      // No complete core frame yet — keep motors zero (optional traffic cannot authorize).
      zeroAllMotors()
      state._hapticAllowed = false
      return
    }
    if (coreIsFresh()) return
    markCoreLost('Telemetry stalled — motors zeroed (core watchdog)')
    state._lastCoreDataAt = null
    publishUiTelemetry(true)
  }

  function sendVibration() {
    const mono = now()
    enforceTelemetryWatchdog()
    expireSilentOptionalGroups(mono)
    // Single haptic compute per HID tick (not per SimConnect packet).
    if (status === 'running' || status === 'starting') {
      applyIntensities()
    }
    const HID = loadHid()
    void HID
    for (const cfg of DEVICE_CONFIG) {
      if (testingDevices.has(cfg.pid)) continue
      const dev = openDevices[cfg.pid]
      if (!dev) continue
      for (const motor of cfg.motors) {
        const memory = fineLevelMemory[motor.label] || (fineLevelMemory[motor.label] = {})
        const value = intensityToHidByteFine(motorIntensities[motor.label], memory)
        try {
          dev.write(buildVibPacket(motor.subId, motor.motorIdx, value))
        } catch (e) {
          logHidError(`write-${cfg.pid}`, `${cfg.name} write failed: ${e.message}`)
          dropDevice(cfg.pid, 'write failed')
          break
        }
      }
    }
  }

  const testingDevices = new Set()

  async function testDevice(deviceId) {
    const cfg = DEVICE_CONFIG.find((item) => item.id === deviceId)
    if (!cfg) throw new Error(`Unknown WINCTRL device: ${deviceId}`)
    if (testingDevices.has(cfg.pid)) throw new Error(`${cfg.name} is already being tested`)

    let dev = openDevices[cfg.pid]
    const temporary = !dev
    if (!dev) {
      const HID = loadHid()
      const descriptor = HID.devices().find(
        (item) => item.vendorId === WINWING_VID && item.productId === cfg.pid,
      )
      if (!descriptor) throw new Error(`${cfg.name} is not connected`)
      dev = new HID.HID(descriptor.path)
    }

    const localAbort = { aborted: false }
    testAbort = localAbort
    testingDevices.add(cfg.pid)
    try {
      const testUntil = Date.now() + 300
      do {
        // Abort only while the bridge is stopping or an explicit stop abort was signaled.
        // Manual HID test while the bridge is already stopped remains allowed.
        if (localAbort.aborted || status === 'stopping') break
        for (const motor of cfg.motors) {
          dev.write(buildVibPacket(motor.subId, motor.motorIdx, 180))
        }
        await new Promise((resolve) => setTimeout(resolve, SEND_INTERVAL_MS))
      } while (Date.now() < testUntil && !localAbort.aborted)
    } catch (error) {
      if (!temporary) dropDevice(cfg.pid, 'device test failed')
      throw new Error(`Could not test ${cfg.name}: ${error.message}`)
    } finally {
      testingDevices.delete(cfg.pid)
      if (testAbort === localAbort) testAbort = null
      // Always attempt zero, even after write failures / abort.
      try {
        for (const motor of cfg.motors) {
          dev.write(buildVibPacket(motor.subId, motor.motorIdx, 0))
        }
      } catch (_) { /* ignore */ }
      if (temporary) {
        try { dev.close() } catch (_) {}
      } else if (openDevices[cfg.pid] === dev && status === 'running') {
        try { sendDeviceVibration(cfg, dev) } catch (_) {}
      }
    }
    return { id: cfg.id, name: cfg.name }
  }

  function sendDeviceVibration(cfg, dev) {
    for (const motor of cfg.motors) {
      const value = intensityToHidByte(motorIntensities[motor.label])
      dev.write(buildVibPacket(motor.subId, motor.motorIdx, value))
    }
  }

  function clearSimHandle() {
    packetOps.clear()
    optionalLastAt.clear()
    if (!activeSimHandle) {
      if (simConnected || simConnecting) {
        simConnected = false
        simConnecting = false
        simApplicationName = null
        activeOptionalGroups.clear()
        state._lastSimDataAt = null
        state._lastCoreDataAt = null
        state._simProtocol = null
        state._coreFresh = false
        resetOptionalFlightState(state)
        resetHapticTransitionState()
        zeroAllMotors()
        emitState()
        publishUiTelemetry(true)
      }
      return
    }
    try { activeSimHandle.removeAllListeners?.() } catch (_) {}
    try {
      if (typeof activeSimHandle.close === 'function') activeSimHandle.close()
    } catch (_) {}
    activeSimHandle = null
    simConnected = false
    simConnecting = false
    simApplicationName = null
    activeOptionalGroups.clear()
    state._lastSimDataAt = null
    state._lastCoreDataAt = null
    state._simProtocol = null
    state._coreFresh = false
    resetOptionalFlightState(state)
    resetHapticTransitionState()
    zeroAllMotors()
    emitState()
    publishUiTelemetry(true)
  }

  function cancelReconnect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function scheduleReconnect(reason) {
    if (status !== 'running' && status !== 'starting') return
    zeroAllMotors()
    if (reconnectTimer) return
    if (reason) log('info', `[SIM] ${reason} — retrying in ${SIM_RECONNECT_MS / 1000}s`)
    const gen = sessionGeneration
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (gen !== sessionGeneration) return
      connectMSFS()
    }, SIM_RECONNECT_MS)
  }

  function readStringField(data, dataTypeName) {
    if (!data) return ''
    try {
      if (dataTypeName === 'STRING32' && typeof data.readString32 === 'function') {
        return String(data.readString32() || '').replace(/\0/g, '').trim()
      }
      if (typeof data.readString256 === 'function') {
        return String(data.readString256() || '').replace(/\0/g, '').trim()
      }
      if (typeof data.readString === 'function') {
        return String(data.readString(dataTypeName === 'STRING32' ? 32 : 256) || '')
          .replace(/\0/g, '')
          .trim()
      }
    } catch (_) {
      return ''
    }
    return ''
  }

  function noteAircraftChange(title) {
    const nextTitle = String(title || '')
    if (nextTitle === meta.lastAircraftTitle) return
    meta.lastAircraftTitle = nextTitle
    meta.ground = {}
    meta.lastEngineType = -1
    meta.lastEnginesRunning = -1
    meta.lastAccelMag = 0
    meta.lastRotAccelMag = 0
    meta.lastCompressionSum = null
    meta.touchdownTransition = null
    resetTouchdownSession(touchdown)
    resetOptionalFlightState(state)
    for (const group of OPTIONAL_GROUPS) {
      if (activeOptionalGroups.has(group.defId)) {
        state._optionalGroups[group.id] = 'pending'
      }
    }
    optionalLastAt.clear()
    markCoreLost(null)
    // Keep connection; wait for a fresh complete core of the new aircraft.
    state._lastCoreDataAt = null
    state._coreFresh = false
  }

  function readFloatFrame(data, expectedCount) {
    const values = []
    try {
      for (let i = 0; i < expectedCount; i++) {
        const v = data.readFloat64()
        if (!Number.isFinite(v)) return null
        values.push(v)
      }
    } catch (_) {
      return null
    }
    return values
  }

  function beginTouchdownTransition(mono) {
    const compressionSamples = [
      normalizeCompression(state.contactCompression0),
      normalizeCompression(state.contactCompression1),
      normalizeCompression(state.contactCompression2),
    ].filter((v) => v != null)
    meta.touchdownTransition = {
      atMono: mono,
      preTransitionNormalVelocity: state.touchdownNormalVelocity,
      compressionBaseline: compressionSamples.length
        ? compressionSamples.reduce((a, b) => a + b, 0)
        : null,
      normalApplied: false,
      compressionApplied: false,
      pulseStarted: false,
    }
  }

  function connectMSFS() {
    if ((status !== 'running' && status !== 'starting') || connectingSim) return
    if (!autoConnectSim) return
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }

    const generation = ++sessionGeneration
    connectingSim = true
    simConnecting = true
    simError = false
    activeOptionalGroups.clear()
    packetOps.clear()
    optionalLastAt.clear()
    resetOptionalFlightState(state)
    clearSimHandle()
    simConnecting = true
    emitState()
    publishUiTelemetry(true)
    log('info', '[SIM] Connecting to MSFS2024...')

    const sc = loadSimConnect()
    openSimConnectPreferred(sc, 'WINCTRL Vibration Bridge', log)
      .then(({ recvOpen, handle, protocolLabel }) => {
        if (generation !== sessionGeneration || (status !== 'running' && status !== 'starting')) {
          connectingSim = false
          try { handle.close() } catch (_) {}
          return
        }
        connectingSim = false
        activeSimHandle = handle
        simConnected = true
        simConnecting = false
        simError = false
        simApplicationName = recvOpen?.applicationName || 'MSFS'
        state._simProtocol = protocolLabel || null
        // Do NOT stamp core freshness until a complete core frame arrives.
        state._lastSimDataAt = null
        state._lastCoreDataAt = null
        state._coreFresh = false
        log('info', `[SIM] Connected: ${simApplicationName} (protocol ${protocolLabel || 'unknown'})`)
        emitState()
        publishUiTelemetry(true)

        // Listeners first so async definition exceptions can be correlated.
        handle.on('exception', (e) => {
          if (generation !== sessionGeneration || activeSimHandle !== handle) return
          const payload = e && typeof e === 'object' ? e : { exception: e }
          log('error', `[SIM] Exception: ${JSON.stringify(payload)}`)
          const sendId = Number(payload.sendId)
          const op = Number.isFinite(sendId) ? packetOps.get(sendId) : null
          if (!op) {
            log('warn', '[SIM] Uncorrelated SimConnect exception (no packet map entry) — leaving groups intact')
            return
          }
          // payload.index is the faulty parameter index inside the packet — never a group id.
          if (op.scope === 'optional' && op.groupId) {
            const group = OPTIONAL_GROUPS.find((g) => g.id === op.groupId)
            if (group && activeOptionalGroups.has(group.defId)) {
              disableOptionalGroup(
                group,
                payload.exceptionName || payload.exception || 'exception',
                handle,
                sc,
              )
            }
            return
          }
          if (op.scope === 'core' || op.scope === 'string') {
            simError = true
            markCoreLost('Core/string SimConnect exception — haptics inhibited')
            try { handle.close() } catch (_) {}
            clearSimHandle()
            scheduleReconnect('core definition error')
          }
        })

        handle.on('simObjectData', (recv) => {
          if (generation !== sessionGeneration || activeSimHandle !== handle) return
          if (status !== 'running') return
          if (recv.requestID === REQ_ID_CORE) {
            const values = readFloatFrame(recv.data, CORE_FLOAT_VARS.length)
            if (!values) {
              log('warn', '[SIM] Incomplete/invalid core frame ignored')
              return
            }
            const previousStallWarning = safeNumber(state.stallWarning) > 0.5
            const previousOnGround = state._coreFresh
              ? safeNumber(state.onGround) > 0.5
              : null
            for (let i = 0; i < CORE_FLOAT_VARS.length; i++) {
              state[CORE_FLOAT_VARS[i][2]] = values[i]
            }
            const mono = now()
            state._lastSimDataAt = mono
            state._lastCoreDataAt = mono
            state._coreFresh = true

            const onGround = safeNumber(state.onGround) > 0.5
            if (previousOnGround === false && onGround) {
              beginTouchdownTransition(mono)
            } else if (!onGround) {
              meta.touchdownTransition = null
            }

            const stallWarningChanged =
              previousStallWarning !== (safeNumber(state.stallWarning) > 0.5)
            // Haptic recompute deferred to HID tick.
            publishUiTelemetry(false, stallWarningChanged)
            return
          }
          if (recv.requestID === REQ_ID_STRING) {
            for (const [, , key, dataTypeName] of STRING_VARS) {
              state[key] = readStringField(recv.data, dataTypeName)
            }
            noteAircraftChange(state.title)
            publishUiTelemetry(false)
            return
          }
          const group = findOptionalGroupByDefOrReq(recv.requestID)
          if (!group || !activeOptionalGroups.has(group.defId)) return
          const values = readFloatFrame(recv.data, group.vars.length)
          if (!values) {
            log('warn', `[SIM] Incomplete optional frame for "${group.id}" ignored`)
            return
          }
          for (let i = 0; i < group.vars.length; i++) {
            state[group.vars[i][2]] = values[i]
          }
          const mono = now()
          optionalLastAt.set(group.defId, mono)
          if (state._optionalGroups[group.id] !== 'active') {
            state._optionalGroups[group.id] = 'active'
          }
          // Optional packets must NOT refresh core watchdog freshness.
          publishUiTelemetry(false)
        })

        handle.on('quit', () => {
          if (generation !== sessionGeneration) return
          log('info', '[SIM] MSFS quit — vibration stopped')
          clearSimHandle()
          scheduleReconnect('simulator quit')
        })

        handle.on('close', () => {
          if (generation !== sessionGeneration) return
          clearSimHandle()
          scheduleReconnect('connection closed')
        })

        // Definitions / requests after listeners. Capture returned sendIds for correlation.
        try {
          for (const [varName, unit] of CORE_FLOAT_VARS) {
            const sendId = handle.addToDataDefinition(
              DEF_ID_CORE, varName, unit,
              sc.SimConnectDataType.FLOAT64, 0.0,
              sc.SimConnectConstants.UNUSED,
            )
            rememberPacket(sendId, {
              kind: 'addToDataDefinition',
              scope: 'core',
              defId: DEF_ID_CORE,
              varName,
            })
          }

          for (const [varName, unit, , dataTypeName] of STRING_VARS) {
            const dtype = sc.SimConnectDataType[dataTypeName] ?? sc.SimConnectDataType.STRING256
            const sendId = handle.addToDataDefinition(
              DEF_ID_STRING, varName, unit,
              dtype, 0.0,
              sc.SimConnectConstants.UNUSED,
            )
            rememberPacket(sendId, {
              kind: 'addToDataDefinition',
              scope: 'string',
              defId: DEF_ID_STRING,
              varName,
            })
          }

          for (const group of OPTIONAL_GROUPS) {
            try {
              for (const [varName, unit] of group.vars) {
                const sendId = handle.addToDataDefinition(
                  group.defId, varName, unit,
                  sc.SimConnectDataType.FLOAT64, 0.0,
                  sc.SimConnectConstants.UNUSED,
                )
                rememberPacket(sendId, {
                  kind: 'addToDataDefinition',
                  scope: 'optional',
                  groupId: group.id,
                  defId: group.defId,
                  reqId: group.reqId,
                  varName,
                })
              }
              activeOptionalGroups.set(group.defId, group)
              state._optionalGroups[group.id] = 'pending'
              state._optionalSimVarsActive = true
            } catch (err) {
              resetOptionalGroup(state, group)
              log(
                'warn',
                `[SIM] Optional group "${group.id}" definition failed: ${err && err.message ? err.message : err}`,
              )
            }
          }

          const coreReq = handle.requestDataOnSimObject(
            REQ_ID_CORE, DEF_ID_CORE,
            sc.SimConnectConstants.OBJECT_ID_USER,
            sc.SimConnectPeriod.SIM_FRAME,
            0, 0, 0, 0,
          )
          rememberPacket(coreReq, {
            kind: 'requestDataOnSimObject',
            scope: 'core',
            defId: DEF_ID_CORE,
            reqId: REQ_ID_CORE,
          })

          const stringReq = handle.requestDataOnSimObject(
            REQ_ID_STRING, DEF_ID_STRING,
            sc.SimConnectConstants.OBJECT_ID_USER,
            sc.SimConnectPeriod.SIM_FRAME,
            0, 0, 0, 0,
          )
          rememberPacket(stringReq, {
            kind: 'requestDataOnSimObject',
            scope: 'string',
            defId: DEF_ID_STRING,
            reqId: REQ_ID_STRING,
          })

          for (const group of activeOptionalGroups.values()) {
            try {
              const reqSend = handle.requestDataOnSimObject(
                group.reqId, group.defId,
                sc.SimConnectConstants.OBJECT_ID_USER,
                sc.SimConnectPeriod.SIM_FRAME,
                0, 0, 0, 0,
              )
              rememberPacket(reqSend, {
                kind: 'requestDataOnSimObject',
                scope: 'optional',
                groupId: group.id,
                defId: group.defId,
                reqId: group.reqId,
              })
            } catch (err) {
              disableOptionalGroup(
                group,
                err && err.message ? err.message : 'request failed',
                handle,
                sc,
              )
            }
          }
        } catch (err) {
          log('error', `[SIM] Setup failed: ${err && err.message ? err.message : err}`)
          simError = true
          try { handle.close() } catch (_) {}
          clearSimHandle()
          scheduleReconnect('setup failure')
        }
      })
      .catch((err) => {
        if (generation !== sessionGeneration) return
        connectingSim = false
        simConnecting = false
        simConnected = false
        activeOptionalGroups.clear()
        if (status !== 'running' && status !== 'starting') return
        log('warn', `[SIM] Not connected: ${err.message}`)
        emitState()
        publishUiTelemetry(true)
        scheduleReconnect('waiting for MSFS2024')
      })
  }

  function finishStop() {
    status = 'stopped'
    emitState()
    const waiters = stopWaiters
    stopWaiters = []
    for (const resolve of waiters) resolve(getState())
  }

  async function start() {
    if (status === 'running' || status === 'starting') {
      return getState()
    }
    if (status === 'stopping') {
      await new Promise((resolve) => { stopWaiters.push(resolve) })
    }

    status = 'starting'
    simError = false
    hapticComputeCount = 0
    flightEvents.reset()
    telemetryPublisher.reset()
    lastUiTelemetry = null
    emitState()
    publishUiTelemetry(true)

    const opened = openOrRefreshHidDevices()
    if (opened === 0) {
      log('warn', '[HID] No compatible WINCTRL device found yet.')
      log('warn', '[HID] Waiting for hardware (will keep looking)...')
    }

    sendInterval = setInterval(() => {
      if (status === 'running' || status === 'starting') sendVibration()
    }, SEND_INTERVAL_MS)

    rediscoverInterval = setInterval(() => {
      if (status === 'running') openOrRefreshHidDevices()
    }, HID_REDISCOVER_MS)

    status = 'running'
    emitState()
    connectMSFS()
    return getState()
  }

  async function stop() {
    if (status === 'stopped') {
      return getState()
    }
    if (status === 'stopping') {
      return new Promise((resolve) => { stopWaiters.push(resolve) })
    }

    status = 'stopping'
    sessionGeneration += 1 // invalidate in-flight opens / callbacks immediately
    if (testAbort) testAbort.aborted = true
    emitState()

    cancelReconnect()
    if (sendInterval) { clearInterval(sendInterval); sendInterval = null }
    if (rediscoverInterval) { clearInterval(rediscoverInterval); rediscoverInterval = null }

    zeroAllMotors()
    try { sendVibration() } catch (_) {}

    await new Promise((resolve) => setTimeout(resolve, 300))

    closeHidDevices()
    clearSimHandle()
    connectingSim = false
    simConnecting = false
    flightEvents.reset()
    telemetryPublisher.reset()
    finishStop()
    publishUiTelemetry(true)
    return getState()
  }

  function updatePreferences(next) {
    preferences = validateBridgePreferences(next)
    // Do not advance physics / filters here — next HID tick applies the new ceilings.
    // Immediate master-off may neutralize output without a physics recompute.
    if (status === 'running') {
      const model = aircraftModelName(state)
      const masters = ['throttle', 'joystick']
        .map((id) => getDeviceProfile(preferences, id, model)?.master)
      const allMasterOff = masters.every((m) => m && (!m.enabled || m.intensity <= 0))
      if (allMasterOff || !hapticAllowed()) {
        zeroAllMotors()
      }
    }
    emit('preferences', structuredClone(preferences))
    emitState()
    return preferences
  }

  function isRunning() {
    return status === 'running' || status === 'starting'
  }

  /**
   * Test helper: inject flight-state as a complete core sample (marks core fresh).
   * Prefer pushCoreFrame / pushOptionalFrame for packet-path coverage.
   */
  function ingestSimSample(sample) {
    if (!isRunning()) return
    for (const [key, value] of Object.entries(sample || {})) {
      if (!(key in state)) continue
      if (typeof state[key] === 'string') {
        state[key] = value == null ? '' : String(value)
      } else if (value === null) {
        state[key] = null
      } else {
        const n = Number(value)
        state[key] = Number.isFinite(n) ? n : state[key]
      }
    }
    const mono = now()
    const previousOnGround = state._coreFresh ? safeNumber(state.onGround) > 0.5 : null
    state._lastSimDataAt = mono
    state._lastCoreDataAt = mono
    state._coreFresh = true
    if (previousOnGround === false && safeNumber(state.onGround) > 0.5) {
      beginTouchdownTransition(mono)
    } else if (!(safeNumber(state.onGround) > 0.5)) {
      meta.touchdownTransition = null
    }
    noteAircraftChange(state.title)
    applyIntensities()
    publishUiTelemetry(false)
  }

  function getMotorIntensities() {
    return { ...motorIntensities }
  }

  /** Test / diagnostics: number of haptic computes since start. */
  function getHapticComputeCount() {
    return hapticComputeCount
  }

  return {
    start,
    stop,
    updatePreferences,
    isRunning,
    getState,
    getTelemetry,
    testDevice,
    on,
    ingestSimSample,
    getMotorIntensities,
    getHapticComputeCount,
    DEVICE_CONFIG,
    APP_VERSION,
    // exposed for reliability tests
    _internals: {
      SIM_STALE_MS,
      OPTIONAL_STALE_MS,
      TOUCHDOWN_ASSOCIATION_MS,
      hapticAllowed,
      coreIsFresh,
      markCoreLost,
      applyIntensities,
      sendVibration,
      packetOps,
      activeOptionalGroups,
      meta,
      state,
      touchdown,
      get sessionGeneration() { return sessionGeneration },
    },
  }
}

module.exports = {
  createBridge,
  getDefaultBridgePreferences,
  validateBridgePreferences,
  DEVICE_CONFIG,
  APP_VERSION,
  SIM_VARS,
  SIM_STRING_VARS,
  CORE_FLOAT_VARS,
  OPTIONAL_FLOAT_VARS,
  STRING_VARS,
  SIM_STALE_MS,
  OPTIONAL_STALE_MS,
  TOUCHDOWN_ASSOCIATION_MS,
  SEND_INTERVAL_MS,
}
