'use strict'

const { describe, it, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const {
  createBridge,
  getDefaultBridgePreferences,
  DEVICE_CONFIG,
  SIM_STALE_MS,
  OPTIONAL_STALE_MS,
  SEND_INTERVAL_MS,
} = require('../lib/bridge/create-bridge')
const {
  CORE_FLOAT_VARS,
  OPTIONAL_GROUPS,
  createInitialFlightState,
} = require('../lib/bridge/simvars')
const { computeMotorIntensities, computePhysicsFactors } = require('../lib/bridge/compute')
const { createTouchdownTracker } = require('../lib/vibration-core')
const {
  parseNodeVersion,
  evaluateNodeVersion,
} = require('../scripts/lib/secure-node')

function createClock(start = 1000) {
  let t = start
  return {
    now: () => t,
    advance: (ms) => { t += ms; return t },
    set: (v) => { t = v },
  }
}

function createMockHid(openPids = [0xBD64, 0xBEA8]) {
  const writes = []
  const devices = openPids.map((productId) => ({
    vendorId: 0x4098,
    productId,
    path: `mock://${productId}`,
  }))
  class MockHID {
    constructor(path) {
      this.path = path
      this.closed = false
      this.handlers = {}
    }
    on(event, fn) { this.handlers[event] = fn }
    removeAllListeners() { this.handlers = {} }
    write(packet) {
      if (this.closed) throw new Error('closed')
      writes.push({ path: this.path, packet: packet.slice(), at: Date.now() })
    }
    close() { this.closed = true }
  }
  return {
    writes,
    devices: () => devices.slice(),
    HID: MockHID,
    lastMotorByte: (path) => {
      const rows = writes.filter((w) => w.path === path)
      return rows.length ? rows[rows.length - 1].packet[8] : null
    },
  }
}

function createFloatBuffer(values) {
  let i = 0
  return {
    readFloat64() {
      if (i >= values.length) throw new Error('underrun')
      return values[i++]
    },
  }
}

function coreValuesFromState(partial) {
  const base = createInitialFlightState()
  Object.assign(base, partial)
  return CORE_FLOAT_VARS.map(([, , key]) => {
    const v = base[key]
    return Number.isFinite(Number(v)) ? Number(v) : 0
  })
}

function createMockSimConnect(options = {}) {
  const {
    connect = true,
    applicationName = 'MockMSFS',
    failProtocol = null,
    failDefIds = [],
    deferredException = null,
  } = options
  const handles = []
  const openAttempts = []
  let sendCounter = 1000

  return {
    Protocol: { FSX_SP2: 4, KittyHawk: 5, SunRise: 6 },
    SimConnectDataType: { FLOAT64: 1, STRING256: 9, STRING32: 6 },
    SimConnectPeriod: { NEVER: 0, SIM_FRAME: 3 },
    SimConnectConstants: { UNUSED: 0, OBJECT_ID_USER: 0 },
    openAttempts,
    open(_name, protocol) {
      openAttempts.push(protocol)
      if (!connect) return Promise.reject(new Error('simulator offline'))
      if (failProtocol != null && protocol === failProtocol) {
        return Promise.reject(new Error(`protocol ${protocol} refused`))
      }
      const handlers = {}
      const handle = {
        addToDataDefinition(defId) {
          if (failDefIds.includes(defId)) {
            throw new Error(`bad definition ${defId}`)
          }
          return ++sendCounter
        },
        requestDataOnSimObject() {
          return ++sendCounter
        },
        clearDataDefinition() {
          return ++sendCounter
        },
        on(event, fn) { handlers[event] = fn },
        removeAllListeners() {
          for (const key of Object.keys(handlers)) delete handlers[key]
        },
        close() {},
        _emit(event, payload) {
          if (handlers[event]) handlers[event](payload)
        },
        _handlers: handlers,
      }
      handles.push(handle)
      const result = Promise.resolve({
        recvOpen: { applicationName },
        handle,
      })
      if (deferredException) {
        queueMicrotask(() => {
          // Fire after listeners installed in then() — next tick after open resolve.
        })
      }
      return result
    },
    handles,
    nextSendId: () => sendCounter,
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('Pass 3 P1: core watchdog & safe emission', () => {
  it('does not emit non-zero HID without a fresh core frame', async () => {
    const clock = createClock(5000)
    const hid = createMockHid()
    const sc = createMockSimConnect()
    const bridge = createBridge({
      hid,
      simconnect: sc,
      autoConnectSim: true,
      now: clock.now,
      wallNow: clock.now,
    })
    await bridge.start()
    await sleep(20)
    // Connected, optional could arrive — still no core.
    const handle = sc.handles[0]
    const accel = OPTIONAL_GROUPS.find((g) => g.id === 'accel')
    handle._emit('simObjectData', {
      requestID: accel.reqId,
      data: createFloatBuffer([1, 2, 3, 0, 0, 0]),
    })
    clock.advance(50)
    bridge._internals.sendVibration()
    assert.equal(hid.lastMotorByte('mock://48484'), 0)
    assert.equal(bridge.getState().hapticAllowed, false)
    assert.equal(bridge.getTelemetry().stale, true)
    await bridge.stop()
  })

  it('optional traffic does not keep core watchdog fresh', async () => {
    const clock = createClock(10000)
    const hid = createMockHid()
    const sc = createMockSimConnect()
    const bridge = createBridge({
      hid,
      simconnect: sc,
      autoConnectSim: true,
      now: clock.now,
      wallNow: clock.now,
      preferences: getDefaultBridgePreferences(),
    })
    await bridge.start()
    await sleep(20)
    const handle = sc.handles[0]
    handle._emit('simObjectData', {
      requestID: 1,
      data: createFloatBuffer(coreValuesFromState({
        engCombustion1: 1,
        engineRpm1: 8000,
        engineType: 1,
        numberOfEngines: 1,
        onGround: 0,
        gForce: 1,
      })),
    })
    clock.advance(30)
    bridge._internals.sendVibration()
    assert.ok(hid.lastMotorByte('mock://48484') > 0)

    // Silence core, keep feeding optional accel for > SIM_STALE_MS
    const accel = OPTIONAL_GROUPS.find((g) => g.id === 'accel')
    for (let i = 0; i < 5; i++) {
      clock.advance(500)
      handle._emit('simObjectData', {
        requestID: accel.reqId,
        data: createFloatBuffer([10, 10, 10, 0, 0, 0]),
      })
      bridge._internals.sendVibration()
    }
    clock.advance(SIM_STALE_MS)
    bridge._internals.sendVibration()
    assert.equal(hid.lastMotorByte('mock://48484'), 0)
    assert.equal(bridge.getState().hapticAllowed, false)

    // Preference change while stale must not revive motors.
    const prefs = getDefaultBridgePreferences()
    prefs.profiles.aircraft.throttle.engine.intensity = 100
    bridge.updatePreferences(prefs)
    bridge._internals.sendVibration()
    assert.equal(hid.lastMotorByte('mock://48484'), 0)
    await bridge.stop()
  })

  it('incomplete core frame does not refresh watchdog', async () => {
    const clock = createClock(20000)
    const hid = createMockHid()
    const sc = createMockSimConnect()
    const bridge = createBridge({
      hid,
      simconnect: sc,
      autoConnectSim: true,
      now: clock.now,
      wallNow: clock.now,
    })
    await bridge.start()
    await sleep(20)
    sc.handles[0]._emit('simObjectData', {
      requestID: 1,
      data: createFloatBuffer([1, 2, 3]), // far too short
    })
    clock.advance(10)
    bridge._internals.sendVibration()
    assert.equal(bridge.getState().coreFresh, false)
    assert.equal(hid.lastMotorByte('mock://48484'), 0)
    await bridge.stop()
  })
})

describe('Pass 3 P1: exception packet-id correlation', () => {
  it('disables only the group whose sendId was mapped, not by index/defId coincidence', async () => {
    const clock = createClock(30000)
    const sc = createMockSimConnect()
    const bridge = createBridge({
      hid: createMockHid([]),
      simconnect: sc,
      autoConnectSim: true,
      now: clock.now,
      wallNow: clock.now,
    })
    await bridge.start()
    await sleep(20)
    const handle = sc.handles[0]
    // Find a packet op for contact_surface addToDataDefinition
    let targetSendId = null
    for (const [id, op] of bridge._internals.packetOps.entries()) {
      if (op.groupId === 'contact_surface' && op.kind === 'addToDataDefinition') {
        targetSendId = id
        break
      }
    }
    assert.ok(targetSendId != null)
    // index deliberately equals another group's defId (e.g. 13 accel) — must NOT map by index.
    handle._emit('exception', {
      exception: 1,
      sendId: targetSendId,
      index: 13,
      exceptionName: 'ERROR',
    })
    const groups = bridge.getState().optionalGroups
    assert.equal(groups.contact_surface, 'disabled')
    assert.notEqual(groups.accel, 'disabled')
    await bridge.stop()
  })

  it('unknown sendId does not disable arbitrary groups', async () => {
    const sc = createMockSimConnect()
    const bridge = createBridge({
      hid: createMockHid([]),
      simconnect: sc,
      autoConnectSim: true,
    })
    await bridge.start()
    await sleep(20)
    sc.handles[0]._emit('exception', {
      exception: 1,
      sendId: 999999,
      index: 12,
      exceptionName: 'ERROR',
    })
    const groups = bridge.getState().optionalGroups
    assert.equal(groups.contact_surface, 'pending')
    assert.equal(groups.accel, 'pending')
    await bridge.stop()
  })
})

describe('Pass 3 P1: single physics tick for dual devices', () => {
  it('same event reaches both devices; device order does not change shared pulse', () => {
    const prefs = getDefaultBridgePreferences()
    prefs.profiles.aircraft.joystick.touchdown.intensity = 100
    prefs.profiles.aircraft.throttle.touchdown.intensity = 100
    prefs.profiles.aircraft.joystick.engine.enabled = false
    prefs.profiles.aircraft.throttle.engine.enabled = false
    prefs.profiles.aircraft.joystick.gForce.enabled = false
    prefs.profiles.aircraft.throttle.gForce.enabled = false
    prefs.profiles.aircraft.joystick.groundRoll.enabled = false
    prefs.profiles.aircraft.throttle.groundRoll.enabled = false

    const state = {
      ...createInitialFlightState(),
      onGround: 1,
      vertSpeedFpm: 0,
      numberOfEngines: 1,
      engCombustion1: 1,
      engineRpm1: 1000,
      engPctMaxRpm1: 10,
      engineType: 1,
      gForce: 1,
      touchdownNormalVelocity: 8,
    }
    const metaA = {
      lastEngineType: -1,
      lastEnginesRunning: -1,
      lastAccelMag: 0,
      lastRotAccelMag: 0,
      lastCompressionSum: null,
      touchdownTransition: {
        atMono: 1000,
        preTransitionNormalVelocity: 1,
        compressionBaseline: 0,
        normalApplied: false,
        compressionApplied: false,
      },
      touchdownAssociationMs: 250,
    }
    const tdA = createTouchdownTracker()
    tdA.prevOnGround = false
    tdA.lastAirborneVertSpeedFpm = -100

    const forward = computeMotorIntensities({
      state: { ...state },
      preferences: prefs,
      validatedPreferences: prefs,
      touchdown: tdA,
      nowMs: 1000,
      meta: metaA,
      deviceConfig: DEVICE_CONFIG,
    })

    const metaB = {
      lastEngineType: -1,
      lastEnginesRunning: -1,
      lastAccelMag: 0,
      lastRotAccelMag: 0,
      lastCompressionSum: null,
      touchdownTransition: {
        atMono: 1000,
        preTransitionNormalVelocity: 1,
        compressionBaseline: 0,
        normalApplied: false,
        compressionApplied: false,
      },
      touchdownAssociationMs: 250,
    }
    const tdB = createTouchdownTracker()
    tdB.prevOnGround = false
    tdB.lastAirborneVertSpeedFpm = -100
    const reversed = computeMotorIntensities({
      state: { ...state },
      preferences: prefs,
      validatedPreferences: prefs,
      touchdown: tdB,
      nowMs: 1000,
      meta: metaB,
      deviceConfig: [...DEVICE_CONFIG].reverse(),
    })

    assert.equal(forward['F15EX L'], reversed['F15EX L'])
    assert.equal(forward['F15EX R'], reversed['F15EX R'])
    assert.equal(forward['F16 JGRIP'], reversed['F16 JGRIP'])
    assert.ok(forward['F16 JGRIP'] > 0)
    assert.equal(forward['F16 JGRIP'], forward['F15EX L'])
  })
})

describe('Pass 3 P2: autorotation without combustion', () => {
  it('keeps rotor rumble when combustion is off but rotor spins', () => {
    const prefs = getDefaultBridgePreferences()
    const out = computeMotorIntensities({
      state: {
        ...createInitialFlightState(),
        onGround: 0,
        engCombustion1: 0,
        engineType: 3,
        rotorRpmPct: 100,
        freewheelEngaged1: 0,
        numberOfEngines: 1,
        gForce: 1,
      },
      preferences: prefs,
      validatedPreferences: prefs,
      touchdown: createTouchdownTracker(),
      nowMs: 1000,
      meta: {
        lastEngineType: -1,
        lastEnginesRunning: -1,
        lastAccelMag: 0,
        lastRotAccelMag: 0,
        lastCompressionSum: null,
        touchdownTransition: null,
      },
      deviceConfig: [DEVICE_CONFIG[1]],
    })
    assert.ok(out['F16 JGRIP'] > 0)
  })
})

describe('Pass 3 P2: haptic compute cadence', () => {
  it('computes at most once per HID tick despite many packets', async () => {
    const clock = createClock(40000)
    const sc = createMockSimConnect()
    const bridge = createBridge({
      hid: createMockHid(),
      simconnect: sc,
      autoConnectSim: true,
      now: clock.now,
      wallNow: clock.now,
    })
    await bridge.start()
    await sleep(20)
    const handle = sc.handles[0]
    handle._emit('simObjectData', {
      requestID: 1,
      data: createFloatBuffer(coreValuesFromState({
        engCombustion1: 1,
        engineRpm1: 5000,
        engineType: 1,
        numberOfEngines: 1,
      })),
    })
    const before = bridge.getHapticComputeCount()
    for (const group of OPTIONAL_GROUPS) {
      handle._emit('simObjectData', {
        requestID: group.reqId,
        data: createFloatBuffer(group.vars.map(() => 0)),
      })
    }
    // Packets alone must not compute.
    assert.equal(bridge.getHapticComputeCount(), before)
    bridge._internals.sendVibration()
    assert.equal(bridge.getHapticComputeCount(), before + 1)
    await bridge.stop()
  })
})

describe('Pass 3 P3: strict Node version parsing', () => {
  it('rejects prerelease, junk suffixes, and multi-line strings', () => {
    assert.equal(parseNodeVersion('v22.24.0-rc.1'), null)
    assert.equal(parseNodeVersion('v22.24.0 something'), null)
    assert.equal(parseNodeVersion('v22.24.0\nv22.24.1'), null)
    assert.equal(evaluateNodeVersion('22.24.0-nightly').ok, false)
    assert.equal(evaluateNodeVersion('  v22.24.0  ').ok, true)
  })
})

describe('Pass 3 P2: session generation races', () => {
  it('ignores a late open after stop invalidated the generation', async () => {
    let resolveOpen
    const delayed = {
      Protocol: { FSX_SP2: 4, KittyHawk: 5, SunRise: 6 },
      SimConnectDataType: { FLOAT64: 1, STRING256: 9, STRING32: 6 },
      SimConnectPeriod: { NEVER: 0, SIM_FRAME: 3 },
      SimConnectConstants: { UNUSED: 0, OBJECT_ID_USER: 0 },
      open() {
        return new Promise((resolve) => {
          resolveOpen = resolve
        })
      },
    }
    const closed = []
    const bridge = createBridge({
      hid: createMockHid([]),
      simconnect: delayed,
      autoConnectSim: true,
    })
    await bridge.start()
    await bridge.stop()
    const handle = {
      addToDataDefinition: () => 1,
      requestDataOnSimObject: () => 2,
      clearDataDefinition: () => 3,
      on() {},
      removeAllListeners() {},
      close() { closed.push(1) },
    }
    resolveOpen({ recvOpen: { applicationName: 'Late' }, handle })
    await sleep(20)
    assert.equal(bridge.getState().simConnected, false)
    assert.ok(closed.length >= 1)
  })
})
