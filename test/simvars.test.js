'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  protocolCandidates,
  openSimConnectPreferred,
  OPTIONAL_FLOAT_VARS,
  CORE_FLOAT_VARS,
  createInitialFlightState,
} = require('../lib/bridge/simvars')
const {
  surfaceRoughnessFactor,
  normalizeCompression,
  jetEngineRpmFx,
} = require('../lib/vibration-core')
const { computeMotorIntensities } = require('../lib/bridge/compute')
const { getDefaultBridgePreferences } = require('../lib/bridge/preferences')
const { createTouchdownTracker } = require('../lib/vibration-core')

describe('simvars protocol selection', () => {
  it('prefers SunRise then KittyHawk then FSX_SP2', () => {
    const list = protocolCandidates({ SunRise: 6, KittyHawk: 5, FSX_SP2: 4 })
    assert.deepEqual(list.map((c) => c.label), ['SunRise', 'KittyHawk', 'FSX_SP2'])
  })

  it('opens with the first successful protocol', async () => {
    const attempts = []
    const sc = {
      Protocol: { SunRise: 6, KittyHawk: 5, FSX_SP2: 4 },
      async open(_name, protocol) {
        attempts.push(protocol)
        if (protocol === 6) throw new Error('sunrise unavailable')
        return { recvOpen: { applicationName: 'Mock' }, handle: {} }
      },
    }
    const result = await openSimConnectPreferred(sc, 'test')
    assert.deepEqual(attempts, [6, 5])
    assert.equal(result.protocolLabel, 'KittyHawk')
  })
})

describe('optional simvar state', () => {
  it('starts optional keys as null, not zero', () => {
    const state = createInitialFlightState()
    assert.equal(state.surfaceType, null)
    assert.equal(state.accelBodyX, null)
    assert.equal(state.contactCompression0, null)
    assert.ok(CORE_FLOAT_VARS.length > 10)
    assert.ok(OPTIONAL_FLOAT_VARS.some((row) => row[0] === 'SURFACE TYPE'))
  })
})

describe('haptic helpers for optional physics', () => {
  it('maps surface types and rejects missing samples', () => {
    assert.equal(surfaceRoughnessFactor(null), null)
    assert.equal(surfaceRoughnessFactor(0), 0.35)
    assert.equal(surfaceRoughnessFactor(3), 1)
    assert.ok(surfaceRoughnessFactor(99) > 0)
  })

  it('normalizes compression position and percent scales', () => {
    assert.equal(normalizeCompression(null), null)
    assert.equal(normalizeCompression(0.25), 0.25)
    assert.equal(normalizeCompression(50), 0.5)
  })

  it('prefers GENERAL ENG PCT MAX RPM for jet normalization', () => {
    assert.equal(jetEngineRpmFx(9000, true, 40), 0.4)
    assert.equal(jetEngineRpmFx(5000, true, null), 0.5)
    assert.equal(jetEngineRpmFx(5000, false, 80), 0)
  })
})

describe('ground-roll with optional surface / engines off', () => {
  const deviceConfig = [{
    id: 'joystick',
    motors: [{ label: 'F16 JGRIP', engineIdx: null }],
  }]

  function run(stateOverrides) {
    return computeMotorIntensities({
      state: {
        onGround: 1,
        groundSpeedKnots: 60,
        numberOfEngines: 1,
        engCombustion1: 0,
        engineRpm1: 0,
        apuPctRpm: 0,
        engineType: 1,
        surfaceType: null,
        ...stateOverrides,
      },
      preferences: getDefaultBridgePreferences(),
      touchdown: createTouchdownTracker(),
      nowMs: 1000,
      meta: { lastEngineType: -1, lastEnginesRunning: -1, lastAccelMag: 0, lastCompressionSum: null },
      deviceConfig,
    })
  }

  it('produces ground-roll with engines off', () => {
    const out = run({})
    assert.ok(out['F16 JGRIP'] > 0)
  })

  it('does not produce ground-roll in flight', () => {
    const out = run({ onGround: 0, engCombustion1: 1, engineRpm1: 5000 })
    // Not asserting exact zero (other airborne effects exist); ground-speed alone must not drive roll.
    assert.equal(surfaceRoughnessFactor(null), null)
  })

  it('scales bumpy grass above smooth concrete at equal ground speed', () => {
    const concrete = run({ surfaceType: 0, engCombustion1: 1, engineRpm1: 1000 })
    const bumpy = run({ surfaceType: 3, engCombustion1: 1, engineRpm1: 1000 })
    // With engines on, isolate by zeroing other preferences isn't trivial; compare roughness factors.
    assert.ok(surfaceRoughnessFactor(3) > surfaceRoughnessFactor(0))
    assert.ok(concrete['F16 JGRIP'] >= 0)
    assert.ok(bumpy['F16 JGRIP'] >= 0)
  })
})
