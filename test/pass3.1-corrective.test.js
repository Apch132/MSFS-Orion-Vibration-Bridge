'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  createTouchdownTracker,
  updateTouchdown,
  resetTouchdown,
  resetTouchdownSession,
  refineTouchdownPulse,
  TOUCHDOWN_DURATION_MS,
  TOUCHDOWN_DECAY_FACTOR,
  TOUCHDOWN_DECAY_STEPS,
} = require('../lib/vibration-core')
const {
  computeMotorIntensities,
  computePhysicsFactors,
} = require('../lib/bridge/compute')
const {
  createBridge,
  getDefaultBridgePreferences,
  DEVICE_CONFIG,
  SIM_STALE_MS,
} = require('../lib/bridge/create-bridge')
const { createInitialFlightState } = require('../lib/bridge/simvars')

function baseMeta(extra = {}) {
  return {
    lastEngineType: -1,
    lastEnginesRunning: -1,
    lastAccelMag: 0,
    lastRotAccelMag: 0,
    lastCompressionSum: null,
    touchdownTransition: null,
    touchdownAssociationMs: 250,
    ...extra,
  }
}

function quietPrefs() {
  const prefs = getDefaultBridgePreferences()
  for (const col of ['throttle', 'joystick']) {
    for (const key of Object.keys(prefs.profiles.aircraft[col])) {
      if (key === 'master') {
        prefs.profiles.aircraft[col].master = { enabled: true, intensity: 100 }
        continue
      }
      if (key === 'touchdown') {
        prefs.profiles.aircraft[col].touchdown = { enabled: true, intensity: 100 }
        continue
      }
      prefs.profiles.aircraft[col][key] = { enabled: false, intensity: 0 }
    }
  }
  return prefs
}

describe('Pass 3.1: delayed normal-velocity refines existing pulse', () => {
  it('late credible NV within 250ms updates amplitude without second pulse or new startTime', () => {
    const prefs = quietPrefs()
    const td = createTouchdownTracker()
    td.prevOnGround = false
    td.lastAirborneVertSpeedFpm = -600
    const meta = baseMeta({
      touchdownTransition: {
        atMono: 1000,
        preTransitionNormalVelocity: 1,
        compressionBaseline: 0,
        normalApplied: false,
        compressionApplied: false,
        pulseStarted: false,
      },
    })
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
      touchdownNormalVelocity: 1, // still old cache on first tick
    }

    const tick0 = computeMotorIntensities({
      state,
      preferences: prefs,
      validatedPreferences: prefs,
      touchdown: td,
      nowMs: 1000,
      meta,
      deviceConfig: DEVICE_CONFIG,
    })
    assert.equal(td.startTime, 1000)
    const end0 = td.activeUntil
    assert.equal(end0, 1000 + TOUCHDOWN_DURATION_MS)
    assert.ok(tick0['F16 JGRIP'] > 0)
    assert.ok(tick0['F15EX L'] > 0)
    assert.equal(tick0['F16 JGRIP'], tick0['F15EX L'])
    const intensity0 = tick0['F16 JGRIP']

    // Genuinely changed normal velocity arrives before next tick association.
    state.touchdownNormalVelocity = 8 // factor 0.8
    const tick1 = computeMotorIntensities({
      state,
      preferences: prefs,
      validatedPreferences: prefs,
      touchdown: td,
      nowMs: 1020,
      meta,
      deviceConfig: DEVICE_CONFIG,
    })

    assert.equal(td.startTime, 1000, 'startTime must not reset')
    assert.equal(td.activeUntil, end0, 'pulse lifetime must not extend')
    assert.equal(meta.touchdownTransition.normalApplied, true)
    assert.equal(td.startIntensity, 0.8)
    // Decayed intensity from refined amplitude at elapsed 20ms.
    const progress = 20 / TOUCHDOWN_DURATION_MS
    const expectedFactor = 0.8 * Math.pow(TOUCHDOWN_DECAY_FACTOR, progress * TOUCHDOWN_DECAY_STEPS)
    const expectedHid = expectedFactor * 255
    assert.ok(Math.abs(tick1['F16 JGRIP'] - expectedHid) < 0.6)
    assert.equal(tick1['F16 JGRIP'], tick1['F15EX L'])
    // Not a second full-amplitude pulse.
    assert.ok(tick1['F16 JGRIP'] < intensity0 + 1)
  })

  it('unchanged cached normal velocity does not refine; window close rejects it', () => {
    const prefs = quietPrefs()
    const td = createTouchdownTracker()
    td.prevOnGround = false
    td.lastAirborneVertSpeedFpm = -600
    const meta = baseMeta({
      touchdownTransition: {
        atMono: 2000,
        preTransitionNormalVelocity: 5,
        compressionBaseline: 0,
        normalApplied: false,
        compressionApplied: false,
        pulseStarted: false,
      },
    })
    const state = {
      ...createInitialFlightState(),
      onGround: 1,
      numberOfEngines: 1,
      engCombustion1: 1,
      engineRpm1: 1000,
      engPctMaxRpm1: 10,
      engineType: 1,
      gForce: 1,
      touchdownNormalVelocity: 5,
    }
    computeMotorIntensities({
      state, preferences: prefs, validatedPreferences: prefs,
      touchdown: td, nowMs: 2000, meta, deviceConfig: [DEVICE_CONFIG[1]],
    })
    assert.equal(td.startIntensity, 1) // VS path |−600|/600
    state.touchdownNormalVelocity = 5 // identical cache again
    computeMotorIntensities({
      state, preferences: prefs, validatedPreferences: prefs,
      touchdown: td, nowMs: 2020, meta, deviceConfig: [DEVICE_CONFIG[1]],
    })
    assert.equal(td.startIntensity, 1, 'must not refine from identical cache')
    assert.equal(meta.touchdownTransition.normalApplied, false, 'still waiting inside window')
    computeMotorIntensities({
      state, preferences: prefs, validatedPreferences: prefs,
      touchdown: td, nowMs: 2260, meta, deviceConfig: [DEVICE_CONFIG[1]],
    })
    assert.equal(td.startIntensity, 1)
    assert.equal(meta.touchdownTransition.normalApplied, true)
    assert.equal(meta.touchdownTransition.normalRejected, 'window_closed')
  })
})

describe('Pass 3.1: full touchdown session reset', () => {
  it('resetTouchdownSession clears ground memory; resetTouchdown pulse-only leaves baseline', () => {
    const td = createTouchdownTracker()
    td.prevOnGround = false
    td.lastAirborneVertSpeedFpm = -400
    updateTouchdown(td, { onGround: 1, vertSpeedFpm: 0 }, 1000)
    assert.equal(td.prevOnGround, true)
    assert.ok(td.activeUntil > 0)

    resetTouchdown(td) // pulse-only
    assert.equal(td.activeUntil, 0)
    assert.equal(td.prevOnGround, true, 'pulse-only must keep ground baseline')
    assert.equal(td.lastAirborneVertSpeedFpm, -400)

    resetTouchdownSession(td)
    assert.equal(td.prevOnGround, null)
    assert.equal(td.lastAirborneVertSpeedFpm, 0)
    assert.equal(td.startIntensity, 0)
  })

  it('after core loss, first recovered on-ground frame does not synthesize a touchdown', () => {
    const clock = { t: 50000, now() { return this.t }, advance(ms) { this.t += ms } }
    const bridge = createBridge({
      hid: {
        devices: () => [],
        HID: class { constructor() {} on() {} write() {} close() {} removeAllListeners() {} },
      },
      simconnect: { Protocol: { SunRise: 6 }, open: async () => { throw new Error('offline') } },
      autoConnectSim: false,
      now: () => clock.now(),
      wallNow: () => clock.now(),
      preferences: quietPrefs(),
    })
    return bridge.start().then(async () => {
      // Establish airborne core.
      bridge.ingestSimSample({
        onGround: 0,
        vertSpeedFpm: -500,
        engCombustion1: 1,
        engineRpm1: 1000,
        engPctMaxRpm1: 10,
        engineType: 1,
        numberOfEngines: 1,
        gForce: 1,
      })
      bridge._internals.sendVibration()
      assert.equal(bridge._internals.meta.touchdownTransition, null)

      // Stale core → full reset path.
      clock.advance(SIM_STALE_MS + 10)
      bridge._internals.sendVibration()
      assert.equal(bridge.getState().hapticAllowed, false)
      assert.equal(bridge._internals.state._coreFresh, false)
      // Tracker must not remember airborne→ so first ground is baseline.
      assert.equal(bridge._internals.touchdown?.prevOnGround ?? null, null)

      // Recovered first frame already on ground — no synthetic landing.
      bridge.ingestSimSample({
        onGround: 1,
        vertSpeedFpm: 0,
        engCombustion1: 1,
        engineRpm1: 1000,
        engPctMaxRpm1: 10,
        engineType: 1,
        numberOfEngines: 1,
        gForce: 1,
        groundSpeedKnots: 0,
      })
      bridge._internals.sendVibration()
      const motors = bridge.getMotorIntensities()
      assert.equal(motors['F16 JGRIP'] || 0, 0)
      assert.equal(motors['F15EX L'] || 0, 0)

      // Subsequent genuine airborne→ground still works.
      bridge.ingestSimSample({
        onGround: 0, vertSpeedFpm: -600, engCombustion1: 1, engineRpm1: 1000,
        engPctMaxRpm1: 10, engineType: 1, numberOfEngines: 1, gForce: 1,
      })
      bridge._internals.sendVibration()
      bridge.ingestSimSample({
        onGround: 1, vertSpeedFpm: 0, engCombustion1: 1, engineRpm1: 1000,
        engPctMaxRpm1: 10, engineType: 1, numberOfEngines: 1, gForce: 1,
        groundSpeedKnots: 0,
      })
      bridge._internals.sendVibration()
      assert.ok((bridge.getMotorIntensities()['F16 JGRIP'] || 0) > 0)
      await bridge.stop()
    })
  })
})

describe('Pass 3.1: preferences do not advance physics', () => {
  it('many preference updates between ticks add zero physics computes', async () => {
    const clock = { t: 80000, now() { return this.t }, advance(ms) { this.t += ms } }
    const bridge = createBridge({
      hid: {
        devices: () => [{ vendorId: 0x4098, productId: 0xBD64, path: 'm' }],
        HID: class {
          constructor() { this.writes = [] }
          on() {}
          write(p) { this.writes.push(p) }
          close() {}
          removeAllListeners() {}
        },
      },
      simconnect: { Protocol: { SunRise: 6 }, open: async () => { throw new Error('offline') } },
      autoConnectSim: false,
      now: () => clock.now(),
      wallNow: () => clock.now(),
      preferences: getDefaultBridgePreferences(),
    })
    await bridge.start()
    bridge.ingestSimSample({
      onGround: 0,
      engCombustion1: 1,
      engineRpm1: 8000,
      engPctMaxRpm1: 80,
      engineType: 1,
      numberOfEngines: 1,
      gForce: 1,
    })
    // One production tick to establish output.
    const beforeTick = bridge.getHapticComputeCount()
    bridge._internals.sendVibration()
    assert.equal(bridge.getHapticComputeCount(), beforeTick + 1)
    const afterFirst = bridge.getMotorIntensities()['F15EX L'] || 0
    assert.ok(afterFirst > 0)

    const mid = bridge.getHapticComputeCount()
    for (let i = 0; i < 25; i++) {
      const prefs = getDefaultBridgePreferences()
      prefs.profiles.aircraft.throttle.engine.intensity = 40 + (i % 10)
      bridge.updatePreferences(prefs)
    }
    assert.equal(
      bridge.getHapticComputeCount(),
      mid,
      'preference updates must not call physics/applyIntensities',
    )
    // Motors unchanged until next HID tick.
    assert.equal(bridge.getMotorIntensities()['F15EX L'] || 0, afterFirst)

    const prefs = getDefaultBridgePreferences()
    prefs.profiles.aircraft.throttle.master.intensity = 50
    bridge.updatePreferences(prefs)
    bridge._internals.sendVibration()
    const after = bridge.getMotorIntensities()['F15EX L'] || 0
    assert.ok(after < afterFirst)
    assert.equal(bridge.getHapticComputeCount(), mid + 1)
    await bridge.stop()
  })
})

describe('Pass 3.1: refineTouchdownPulse helper', () => {
  it('keeps lifetime and re-evaluates decay from new amplitude', () => {
    const td = createTouchdownTracker()
    td.prevOnGround = false
    td.lastAirborneVertSpeedFpm = -600
    const start = updateTouchdown(td, { onGround: 1, vertSpeedFpm: 0 }, 1000)
    assert.equal(start.triggered, true)
    assert.equal(td.startIntensity, 1)
    const refined = refineTouchdownPulse(td, 0.5, 'normalVelocity', 1100)
    assert.equal(td.startTime, 1000)
    assert.equal(td.activeUntil, 1000 + TOUCHDOWN_DURATION_MS)
    assert.equal(td.startIntensity, 0.5)
    assert.equal(refined.source, 'normalVelocity')
    const progress = 100 / TOUCHDOWN_DURATION_MS
    const expected = 0.5 * Math.pow(TOUCHDOWN_DECAY_FACTOR, progress * TOUCHDOWN_DECAY_STEPS)
    assert.ok(Math.abs(refined.intensity - expected) < 1e-9)
  })
})
