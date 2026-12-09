/**
 * Shared bridge runtime — unique orchestrator for SimConnect, HID, loops, reconnect.
 * Used by the CLI and by the launcher host process.
 */

'use strict'

const {
  safeNumber,
  buildVibPacket,
  intensityToHidByte,
  createTouchdownTracker,
  resetTouchdown,
} = require('../vibration-core')
const {
  getDefaultBridgePreferences,
  validateBridgePreferences,
} = require('./preferences')
const { computeMotorIntensities } = require('./compute')
const {
  buildTelemetrySnapshot,
  createFlightEventDetector,
  createTelemetryPublisher,
} = require('./telemetry')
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

const APP_VERSION = '1.0.0'
const WINWING_VID = 0x4098
const HID_ERROR_COOLDOWN_MS = 5000
const HID_REDISCOVER_MS = 3000
const SIM_RECONNECT_MS = 5000
const SEND_INTERVAL_MS = 20
/** Zero motors if SimConnect stops delivering samples while "connected". */
const SIM_STALE_MS = 2000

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
 * @param {() => number} [options.now]
 * @param {boolean} [options.autoConnectSim=true]
 * @param {(level: string, message: string) => void} [options.logger]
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

  const openDevices = {}
  const motorIntensities = {}
  const hidErrorLogAt = {}
  const touchdown = createTouchdownTracker()
  const meta = {
    lastEngineType: -1,
    lastEnginesRunning: -1,
    lastAircraftTitle: '',
    lastAccelMag: 0,
    lastRotAccelMag: 0,
    lastCompressionSum: null,
    touchdownNormalConsumed: false,
    touchdownNormalPending: false,
  }
  const state = createInitialFlightState()
  const flightEvents = createFlightEventDetector()
  const telemetryPublisher = createTelemetryPublisher()
  let lastUiTelemetry = null
  /** @type {Map<number, object>} defId → optional group */
  const activeOptionalGroups = new Map()

  let sendInterval = null
  let rediscoverInterval = null
  let reconnectTimer = null
  let activeSimHandle = null
  let connectingSim = false
  let stopWaiters = []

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

  function getState() {
    return {
      status,
      running: status === 'running' || status === 'starting',
      simConnected,
      simApplicationName,
      simProtocol: state._simProtocol || null,
      optionalGroups: structuredClone(state._optionalGroups || {}),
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

  function publishUiTelemetry(force = false, immediate = false) {
    const snapshot = buildTelemetrySnapshot(state, {
      simconnect: simconnectStatus(),
      hid: hidStatus(),
      hidOpenCount: Object.keys(openDevices).length,
      simConnected,
    }, wallNow())

    const events = flightEvents.observe(snapshot, wallNow())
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
    if (lastUiTelemetry) return lastUiTelemetry
    return buildTelemetrySnapshot(state, {
      simconnect: simconnectStatus(),
      hid: hidStatus(),
      hidOpenCount: Object.keys(openDevices).length,
      simConnected,
    }, wallNow())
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
    meta.touchdownNormalConsumed = false
    meta.touchdownNormalPending = false
    resetTouchdown(touchdown)
  }

  function enforceTelemetryWatchdog() {
    if (!simConnected || status !== 'running') return
    const last = safeNumber(state._lastSimDataAt, 0)
    if (!last) return
    if (wallNow() - last <= SIM_STALE_MS) return
    zeroAllMotors()
    resetHapticTransitionState()
    log('warn', '[SIM] Telemetry stalled — motors zeroed (watchdog)')
    state._lastSimDataAt = 0
    publishUiTelemetry(true)
  }

  function sendVibration() {
    enforceTelemetryWatchdog()
    const HID = loadHid()
    void HID
    for (const cfg of DEVICE_CONFIG) {
      if (testingDevices.has(cfg.pid)) continue
      const dev = openDevices[cfg.pid]
      if (!dev) continue
      for (const motor of cfg.motors) {
        const value = intensityToHidByte(motorIntensities[motor.label])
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
    if (!cfg) throw new Error(`Unknown WinWing device: ${deviceId}`)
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

    testingDevices.add(cfg.pid)
    try {
      const testUntil = Date.now() + 300
      do {
        for (const motor of cfg.motors) {
          dev.write(buildVibPacket(motor.subId, motor.motorIdx, 180))
        }
        await new Promise((resolve) => setTimeout(resolve, SEND_INTERVAL_MS))
      } while (Date.now() < testUntil)
      for (const motor of cfg.motors) {
        dev.write(buildVibPacket(motor.subId, motor.motorIdx, 0))
      }
    } catch (error) {
      if (!temporary) dropDevice(cfg.pid, 'device test failed')
      throw new Error(`Could not test ${cfg.name}: ${error.message}`)
    } finally {
      testingDevices.delete(cfg.pid)
      if (temporary) dev.close()
      else if (openDevices[cfg.pid] === dev) sendDeviceVibration(cfg, dev)
    }
    return { id: cfg.id, name: cfg.name }
  }

  function sendDeviceVibration(cfg, dev) {
    for (const motor of cfg.motors) {
      const value = intensityToHidByte(motorIntensities[motor.label])
      dev.write(buildVibPacket(motor.subId, motor.motorIdx, value))
    }
  }

  function applyIntensities() {
    const next = computeMotorIntensities({
      state,
      preferences,
      touchdown,
      nowMs: now(),
      meta,
      deviceConfig: DEVICE_CONFIG,
      log: (msg) => log('info', msg),
    })
    for (const [label, value] of Object.entries(next)) {
      motorIntensities[label] = value
    }
  }

  function clearSimHandle() {
    if (!activeSimHandle) {
      if (simConnected || simConnecting) {
        simConnected = false
        simConnecting = false
        simApplicationName = null
        activeOptionalGroups.clear()
        state._lastSimDataAt = 0
        state._lastCoreDataAt = 0
        state._simProtocol = null
        resetOptionalFlightState(state)
        resetHapticTransitionState()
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
    state._lastSimDataAt = 0
    state._lastCoreDataAt = 0
    state._simProtocol = null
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
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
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
    meta.lastEngineType = -1
    meta.lastEnginesRunning = -1
    meta.lastAccelMag = 0
    meta.lastRotAccelMag = 0
    meta.lastCompressionSum = null
    meta.touchdownNormalConsumed = false
    resetTouchdown(touchdown)
    touchdown.prevOnGround = safeNumber(state.onGround) > 0.5
  }

  function disableOptionalGroup(group, reason) {
    if (!group) return
    activeOptionalGroups.delete(group.defId)
    resetOptionalGroup(state, group)
    log('warn', `[SIM] Optional group "${group.id}" disabled: ${reason}`)
  }

  function disableAllOptionalGroups(reason) {
    for (const group of [...activeOptionalGroups.values()]) {
      disableOptionalGroup(group, reason)
    }
    activeOptionalGroups.clear()
    resetOptionalFlightState(state)
  }

  function connectMSFS() {
    if ((status !== 'running' && status !== 'starting') || connectingSim) return
    if (!autoConnectSim) return
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }

    connectingSim = true
    simConnecting = true
    simError = false
    activeOptionalGroups.clear()
    resetOptionalFlightState(state)
    clearSimHandle()
    simConnecting = true
    emitState()
    publishUiTelemetry(true)
    log('info', '[SIM] Connecting to MSFS2024...')

    const sc = loadSimConnect()
    openSimConnectPreferred(sc, 'WinWing Vibration Bridge', log)
      .then(({ recvOpen, handle, protocolLabel }) => {
        connectingSim = false
        if (status !== 'running' && status !== 'starting') {
          try { handle.close() } catch (_) {}
          return
        }
        activeSimHandle = handle
        simConnected = true
        simConnecting = false
        simError = false
        simApplicationName = recvOpen?.applicationName || 'MSFS'
        state._simProtocol = protocolLabel || null
        state._lastSimDataAt = wallNow()
        state._lastCoreDataAt = wallNow()
        log('info', `[SIM] Connected: ${simApplicationName} (protocol ${protocolLabel || 'unknown'})`)
        emitState()
        publishUiTelemetry(true)

        for (const [varName, unit] of CORE_FLOAT_VARS) {
          handle.addToDataDefinition(
            DEF_ID_CORE, varName, unit,
            sc.SimConnectDataType.FLOAT64, 0.0,
            sc.SimConnectConstants.UNUSED,
          )
        }

        for (const [varName, unit, , dataTypeName] of STRING_VARS) {
          const dtype = sc.SimConnectDataType[dataTypeName] ?? sc.SimConnectDataType.STRING256
          handle.addToDataDefinition(
            DEF_ID_STRING, varName, unit,
            dtype, 0.0,
            sc.SimConnectConstants.UNUSED,
          )
        }

        for (const group of OPTIONAL_GROUPS) {
          try {
            for (const [varName, unit] of group.vars) {
              handle.addToDataDefinition(
                group.defId, varName, unit,
                sc.SimConnectDataType.FLOAT64, 0.0,
                sc.SimConnectConstants.UNUSED,
              )
            }
            activeOptionalGroups.set(group.defId, group)
            state._optionalGroups[group.id] = 'active'
            state._optionalSimVarsActive = true
          } catch (err) {
            resetOptionalGroup(state, group)
            log(
              'warn',
              `[SIM] Optional group "${group.id}" definition failed: ${err && err.message ? err.message : err}`,
            )
          }
        }

        handle.requestDataOnSimObject(
          REQ_ID_CORE, DEF_ID_CORE,
          sc.SimConnectConstants.OBJECT_ID_USER,
          sc.SimConnectPeriod.SIM_FRAME,
          0, 0, 0, 0,
        )

        handle.requestDataOnSimObject(
          REQ_ID_STRING, DEF_ID_STRING,
          sc.SimConnectConstants.OBJECT_ID_USER,
          sc.SimConnectPeriod.SIM_FRAME,
          0, 0, 0, 0,
        )

        for (const group of activeOptionalGroups.values()) {
          handle.requestDataOnSimObject(
            group.reqId, group.defId,
            sc.SimConnectConstants.OBJECT_ID_USER,
            sc.SimConnectPeriod.SIM_FRAME,
            0, 0, 0, 0,
          )
        }

        handle.on('simObjectData', (recv) => {
          if (status !== 'running') return
          if (recv.requestID === REQ_ID_CORE) {
            const previousStallWarning = safeNumber(state.stallWarning) > 0.5
            const previousOnGround = safeNumber(state.onGround) > 0.5
            for (const [, , key] of CORE_FLOAT_VARS) {
              state[key] = safeNumber(recv.data.readFloat64())
            }
            const nowWall = wallNow()
            state._lastSimDataAt = nowWall
            state._lastCoreDataAt = nowWall
            if (!(safeNumber(state.onGround) > 0.5)) {
              meta.touchdownNormalConsumed = false
            } else if (!previousOnGround) {
              // First contact this cycle — allow one consumption of last-touchdown normal velocity.
              meta.touchdownNormalPending = true
            }
            const stallWarningChanged =
              previousStallWarning !== (safeNumber(state.stallWarning) > 0.5)
            applyIntensities()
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
          for (const [, , key] of group.vars) {
            const value = recv.data.readFloat64()
            state[key] = Number.isFinite(value) ? value : null
          }
          state._lastSimDataAt = wallNow()
          applyIntensities()
          publishUiTelemetry(false)
        })

        handle.on('exception', (e) => {
          const payload = e && typeof e === 'object' ? e : { exception: e }
          log('error', `[SIM] Exception: ${JSON.stringify(payload)}`)
          // Map definition exceptions to the optional group when possible.
          const sendId = Number(payload.sendId)
          const index = Number(payload.index)
          let group = null
          if (Number.isFinite(sendId)) {
            group = findOptionalGroupByDefOrReq(sendId)
          }
          if (!group && Number.isFinite(index)) {
            group = findOptionalGroupByDefOrReq(index)
          }
          if (group && activeOptionalGroups.has(group.defId)) {
            disableOptionalGroup(
              group,
              payload.exceptionName || payload.exception || 'exception',
            )
            return
          }
          // Unknown mapping: do not tear down core; leave optional groups intact.
        })

        handle.on('quit', () => {
          log('info', '[SIM] MSFS quit — vibration stopped')
          clearSimHandle()
          scheduleReconnect('simulator quit')
        })

        handle.on('close', () => {
          clearSimHandle()
          scheduleReconnect('connection closed')
        })
      })
      .catch((err) => {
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
    flightEvents.reset()
    telemetryPublisher.reset()
    lastUiTelemetry = null
    emitState()
    publishUiTelemetry(true)

    const opened = openOrRefreshHidDevices()
    if (opened === 0) {
      log('warn', '[HID] No compatible WinWing device found yet.')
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
    if (status === 'running') {
      applyIntensities()
    }
    emit('preferences', structuredClone(preferences))
    emitState()
    return preferences
  }

  function isRunning() {
    return status === 'running' || status === 'starting'
  }

  /** Test helper: inject a flight-state sample and recompute (no SimConnect). */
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
    state._lastSimDataAt = wallNow()
    noteAircraftChange(state.title)
    applyIntensities()
    publishUiTelemetry(false)
  }

  /** Test helper */
  function getMotorIntensities() {
    return { ...motorIntensities }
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
    // internals exposed for tests / host diagnostics
    ingestSimSample,
    getMotorIntensities,
    DEVICE_CONFIG,
    APP_VERSION,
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
}
