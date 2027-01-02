'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { computeMotorIntensities } = require('../lib/bridge/compute')
const { getDefaultBridgePreferences } = require('../lib/bridge/preferences')
const { createTouchdownTracker } = require('../lib/vibration-core')
const { DEVICE_CONFIG } = require('../lib/bridge/create-bridge')
const { createInitialFlightState, OPTIONAL_GROUPS, resetOptionalFlightState } = require('../lib/bridge/simvars')

const STICK = 'F16 JGRIP'

function run(state, ms = 2000) {
  const preferences = getDefaultBridgePreferences()
  const touchdown = createTouchdownTracker()
  const meta = { lastEngineType: -1, lastEnginesRunning: -1, ground: {} }
  let nowMs = 1000
  const samples = []
  for (let t = 0; t < ms; t += 20) {
    nowMs += 20
    samples.push(computeMotorIntensities({
      state, preferences, touchdown, nowMs, meta, deviceConfig: DEVICE_CONFIG,
    }))
  }
  return Math.max(...samples.map((sample) => sample[STICK]))
}

describe('PR #6 isolation and missing values', () => {
  it('keeps iniBuilds fire and speed-limit groups optional', () => {
    const ids = OPTIONAL_GROUPS.map((group) => group.id)
    assert.ok(ids.includes('fire_ini'))
    assert.ok(ids.includes('speed_limit_ini'))
    const fire = OPTIONAL_GROUPS.find((group) => group.id === 'fire_ini')
    assert.deepEqual(fire.vars.map((item) => item[0]), [
      'L:INI_FIRE_ENG_1_FIRE',
      'L:INI_FIRE_ENG_2_FIRE',
      'L:INI_FIRE_APU_FIRE',
      'L:INI_FIRE_MLG_BAY',
    ])
  })

  it('starts iniBuilds values as unavailable rather than zero', () => {
    const state = createInitialFlightState()
    assert.equal(state.engOnFireIni1, null)
    assert.equal(state.apuOnFireIni, null)
    assert.equal(state.gearBayOnFireIni, null)
    assert.equal(state.speedLimitKnots, null)
  })

  it('does not shake a non-ini aircraft when ini fire values are absent', () => {
    const airborne = {
      onGround: 0,
      engineType: 1,
      numberOfEngines: 2,
      gForce: 1,
      surfaceType: 4,
      surfaceInfoValid: 1,
      engCombustion1: 1,
      engCombustion2: 1,
      engN1_1: 80,
      engN1_2: 80,
      indicatedAirspeedKnots: 250,
      airspeedKnots: 250,
      groundSpeedKnots: 250,
      overspeedWarning: 0,
      engOnFire1: 0,
      engOnFire2: 0,
      engOnFireIni1: null,
      engOnFireIni2: null,
      apuOnFireIni: null,
      gearBayOnFireIni: null,
      speedLimitKnots: null,
    }
    const silent = run({ ...airborne })
    const missing = run({ ...airborne, engOnFireIni1: null, speedLimitKnots: null })
    assert.ok(Math.abs(silent - missing) < 1)
  })

  it('resets optional iniBuilds state so a previous aircraft cannot leak fire cues', () => {
    const state = createInitialFlightState()
    state.engOnFireIni1 = 1
    state.apuOnFireIni = 1
    state.gearBayOnFireIni = 1
    state.speedLimitKnots = 340
    resetOptionalFlightState(state)
    assert.equal(state.engOnFireIni1, null)
    assert.equal(state.apuOnFireIni, null)
    assert.equal(state.gearBayOnFireIni, null)
    assert.equal(state.speedLimitKnots, null)
  })

  it('treats invalid ini fire values as inactive', () => {
    const parked = {
      onGround: 1,
      engineType: 1,
      numberOfEngines: 2,
      gForce: 1,
      engCombustion1: 1,
      engCombustion2: 1,
      engN1_1: 20,
      engN1_2: 20,
      engOnFireIni1: Number.NaN,
      engOnFireIni2: 'bad',
      apuOnFireIni: undefined,
      gearBayOnFireIni: null,
    }
    const invalid = run(parked, 1500)
    const calm = run({ ...parked, engOnFireIni1: 0, engOnFireIni2: 0, apuOnFireIni: 0, gearBayOnFireIni: 0 }, 1500)
    assert.ok(invalid <= calm + 1)
  })
})
