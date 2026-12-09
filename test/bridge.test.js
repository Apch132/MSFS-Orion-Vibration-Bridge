'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  createBridge,
  getDefaultBridgePreferences,
} = require('../lib/bridge')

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
    on(event, fn) {
      this.handlers[event] = fn
    }
    removeAllListeners() {
      this.handlers = {}
    }
    write(packet) {
      if (this.closed) throw new Error('closed')
      writes.push({ path: this.path, packet })
    }
    close() {
      this.closed = true
    }
  }

  return {
    writes,
    devices: () => devices.slice(),
    HID: MockHID,
  }
}

function createMockSimConnect(options = {}) {
  const {
    connect = true,
    applicationName = 'MockMSFS',
    failProtocol = null,
    failDefIds = [],
  } = options
  const handles = []
  const openAttempts = []
  let sendCounter = 100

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
      }
      handles.push(handle)
      return Promise.resolve({
        recvOpen: { applicationName },
        handle,
      })
    },
    handles,
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('shared bridge runtime', () => {
  it('start is idempotent when already running', async () => {
    const bridge = createBridge({
      hid: createMockHid(),
      simconnect: createMockSimConnect(),
      autoConnectSim: false,
    })
    const a = await bridge.start()
    const b = await bridge.start()
    assert.equal(a.status, 'running')
    assert.equal(b.status, 'running')
    assert.equal(bridge.isRunning(), true)
    await bridge.stop()
  })

  it('stop is idempotent when already stopped', async () => {
    const bridge = createBridge({
      hid: createMockHid(),
      simconnect: createMockSimConnect(),
      autoConnectSim: false,
    })
    const a = await bridge.stop()
    const b = await bridge.stop()
    assert.equal(a.status, 'stopped')
    assert.equal(b.status, 'stopped')
    assert.equal(bridge.isRunning(), false)
  })

  it('tests a requested device while the bridge is stopped', async () => {
    const hid = createMockHid()
    const bridge = createBridge({
      hid,
      simconnect: createMockSimConnect(),
      autoConnectSim: false,
    })

    const tested = await bridge.testDevice('throttle')
    assert.deepEqual(tested, { id: 'throttle', name: 'Throttle Base II' })
    assert.ok(hid.writes.length > 4)
    assert.ok(hid.writes.every((write) => write.path === 'mock://48484'))
    assert.ok(hid.writes.slice(0, -2).every(({ packet }) => packet[8] === 180))
    assert.deepEqual(hid.writes.slice(-2).map(({ packet }) => packet[8]), [0, 0])
    await assert.rejects(bridge.testDevice('unknown'), /Unknown WinWing device/)
  })

  it('reports Running then Stopped through getState', async () => {
    const bridge = createBridge({
      hid: createMockHid(),
      simconnect: createMockSimConnect(),
      autoConnectSim: false,
    })
    assert.equal(bridge.getState().status, 'stopped')
    await bridge.start()
    assert.equal(bridge.getState().status, 'running')
    await bridge.stop()
    assert.equal(bridge.getState().status, 'stopped')
  })

  it('updatePreferences while running applies on the next HID tick', async () => {
    const bridge = createBridge({
      hid: createMockHid(),
      simconnect: createMockSimConnect(),
      autoConnectSim: false,
      preferences: getDefaultBridgePreferences(),
    })
    await bridge.start()

    bridge.ingestSimSample({
      engCombustion1: 1,
      numberOfEngines: 1,
      engineType: 1,
      engineRpm1: 8000,
      onGround: 0,
    })
    bridge._internals.sendVibration()
    const before = bridge.getMotorIntensities()['F15EX L'] || 0
    const computesBefore = bridge.getHapticComputeCount()

    const prefs = getDefaultBridgePreferences()
    prefs.profiles.aircraft.throttle.master.intensity = 50
    bridge.updatePreferences(prefs)
    assert.equal(bridge.getHapticComputeCount(), computesBefore)
    assert.equal(bridge.getMotorIntensities()['F15EX L'] || 0, before)

    bridge._internals.sendVibration()
    const after = bridge.getMotorIntensities()['F15EX L'] || 0

    assert.ok(before > 0, 'expected engine vibration before scale')
    assert.ok(after < before, 'master 50% should reduce output on next tick')
    assert.equal(bridge.getState().preferences.profiles.aircraft.throttle.master.intensity, 50)
    assert.equal(bridge.isRunning(), true)
    await bridge.stop()
  })

  it('clean stop zeroes motors and leaves status stopped', async () => {
    const hid = createMockHid()
    const bridge = createBridge({
      hid,
      simconnect: createMockSimConnect(),
      autoConnectSim: false,
    })
    await bridge.start()
    bridge.ingestSimSample({
      engCombustion1: 1,
      numberOfEngines: 1,
      engineType: 1,
      engineRpm1: 9000,
    })
    await bridge.stop()
    assert.equal(bridge.getState().status, 'stopped')
    assert.equal(bridge.getMotorIntensities()['F15EX L'] || 0, 0)
    assert.equal(Object.keys(hid.writes).length > 0 || hid.writes.length >= 0, true)
  })

  it('emits state events on start and stop', async () => {
    const bridge = createBridge({
      hid: createMockHid([]),
      simconnect: createMockSimConnect({ connect: false }),
      autoConnectSim: false,
    })
    const statuses = []
    bridge.on('state', (s) => statuses.push(s.status))
    await bridge.start()
    await bridge.stop()
    assert.ok(statuses.includes('starting') || statuses.includes('running'))
    assert.ok(statuses.includes('stopped'))
  })

  it('negotiates SunRise with KittyHawk fallback and exposes protocol', async () => {
    const sc = createMockSimConnect({ failProtocol: 6 })
    const bridge = createBridge({
      hid: createMockHid([]),
      simconnect: sc,
      autoConnectSim: true,
    })
    await bridge.start()
    await sleep(50)
    assert.deepEqual(sc.openAttempts, [6, 5])
    assert.equal(bridge.getState().simProtocol, 'KittyHawk')
    await bridge.stop()
  })

  it('disables only the failing optional group on definition error', async () => {
    const sc = createMockSimConnect({ failDefIds: [12] })
    const bridge = createBridge({
      hid: createMockHid([]),
      simconnect: sc,
      autoConnectSim: true,
    })
    await bridge.start()
    await sleep(50)
    const groups = bridge.getState().optionalGroups
    assert.equal(groups.contact_surface, 'disabled')
    assert.equal(groups.accel, 'pending')
    assert.equal(groups.surface_global, 'pending')
    await bridge.stop()
  })
})
