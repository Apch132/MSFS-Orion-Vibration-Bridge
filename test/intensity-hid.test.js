'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  scaleEffect,
  applyMaster,
  getDefaultBridgePreferences,
  aircraftModelName,
  validateBridgePreferences,
} = require('../lib/bridge/preferences')
const { intensityToHidByte, HID_MAX } = require('../lib/vibration-core')
const { computeEffectLevels, computeMotorIntensities, transonicFactor } = require('../lib/bridge/compute')
const { createTouchdownTracker } = require('../lib/vibration-core')
const { DEVICE_CONFIG } = require('../lib/bridge/create-bridge')

function groundRollOutput(groundSpeedKnots, onGround, enginesRunning = true) {
  const prefs = getDefaultBridgePreferences()
  prefs.profiles.aircraft.throttle.groundRoll.intensity = 100
  const out = computeMotorIntensities({
    state: {
      numberOfEngines: 1,
      engCombustion1: enginesRunning ? 1 : 0,
      engineRpm1: 0,
      engineType: 1,
      onGround: onGround ? 1 : 0,
      groundSpeedKnots,
      stallWarning: 0,
      gearLeftPct: 0,
      gearRightPct: 0,
      gearNosePct: 0,
      gearPct: 0,
      gForce: 1,
      mach: 0.4,
      airspeedKnots: 0,
      flapsLeftPct: 0,
      speedbrakePct: 0,
      afterburnerPct1: 0,
      afterburnerPct2: 0,
      vertSpeedFpm: 0,
      apuPctRpm: 0,
    },
    preferences: prefs,
    touchdown: createTouchdownTracker(),
    nowMs: 1000,
    meta: { lastEngineType: -1, lastEnginesRunning: -1 },
    deviceConfig: [DEVICE_CONFIG[0]],
  })
  return out['F15EX L']
}

function gForceOutput(gForce, { enabled = true, intensity = 100 } = {}) {
  const prefs = getDefaultBridgePreferences()
  prefs.profiles.aircraft.throttle.gForce = { enabled, intensity }
  prefs.profiles.aircraft.throttle.engine.enabled = false
  const out = computeMotorIntensities({
    state: {
      numberOfEngines: 1,
      engCombustion1: 1,
      engineRpm1: 0,
      engineType: 1,
      onGround: 0,
      stallWarning: 0,
      gearLeftPct: 0,
      gearRightPct: 0,
      gearNosePct: 0,
      gearPct: 0,
      gForce,
      mach: 0.4,
      airspeedKnots: 0,
      flapsLeftPct: 0,
      speedbrakePct: 0,
      afterburnerPct1: 0,
      afterburnerPct2: 0,
      vertSpeedFpm: 0,
      apuPctRpm: 0,
    },
    preferences: prefs,
    touchdown: createTouchdownTracker(),
    nowMs: 1000,
    meta: { lastEngineType: -1, lastEnginesRunning: -1 },
    deviceConfig: [DEVICE_CONFIG[0]],
  })
  return out['F15EX L']
}

function stallOutput(stallWarning) {
  const prefs = getDefaultBridgePreferences()
  prefs.profiles.aircraft.throttle.stall.intensity = 100
  prefs.profiles.aircraft.throttle.engine.enabled = false
  const out = computeMotorIntensities({
    state: {
      numberOfEngines: 1,
      engCombustion1: 1,
      engineRpm1: 0,
      engineType: 1,
      onGround: 0,
      stallWarning,
      gearLeftPct: 0,
      gearRightPct: 0,
      gearNosePct: 0,
      gearPct: 0,
      gForce: 1,
      mach: 0.4,
      airspeedKnots: 0,
      flapsLeftPct: 0,
      speedbrakePct: 0,
      afterburnerPct1: 0,
      afterburnerPct2: 0,
      vertSpeedFpm: 0,
      apuPctRpm: 0,
    },
    preferences: prefs,
    touchdown: createTouchdownTracker(),
    nowMs: 1000,
    meta: { lastEngineType: -1, lastEnginesRunning: -1 },
    deviceConfig: [DEVICE_CONFIG[0]],
  })
  return out['F15EX L']
}

function controlEffectOutput({
  aileronInput = 0,
  elevatorInput = 0,
  speedbrakePct = 0,
  airspeedKnots = 300,
  effect = 'speedBrake',
  enabled = true,
  intensity = 100,
} = {}) {
  const prefs = getDefaultBridgePreferences()
  for (const device of ['throttle', 'joystick']) {
    prefs.profiles.aircraft[device][effect] = { enabled, intensity }
    prefs.profiles.aircraft[device].engine.enabled = false
  }
  const out = computeMotorIntensities({
    state: {
      numberOfEngines: 1,
      engCombustion1: 1,
      engineRpm1: 0,
      engineType: 1,
      onGround: 0,
      stallWarning: 0,
      gearLeftPct: 0,
      gearRightPct: 0,
      gearNosePct: 0,
      gearPct: 0,
      gForce: 1,
      mach: 0.4,
      airspeedKnots,
      aileronInput,
      elevatorInput,
      flapsLeftPct: 0,
      speedbrakePct,
      afterburnerPct1: 0,
      afterburnerPct2: 0,
      vertSpeedFpm: 0,
      apuPctRpm: 0,
    },
    preferences: prefs,
    touchdown: createTouchdownTracker(),
    nowMs: 1000,
    meta: { lastEngineType: -1, lastEnginesRunning: -1 },
    deviceConfig: DEVICE_CONFIG,
  })
  return out
}

describe('HID intensity semantics', () => {
  it('maps slider 0 / 50 / 100% through a full dynamic factor', () => {
    const effect = { enabled: true, intensity: 0 }
    assert.equal(scaleEffect(effect, 1), 0)

    effect.intensity = 50
    assert.equal(scaleEffect(effect, 1), 127.5)

    effect.intensity = 100
    assert.equal(scaleEffect(effect, 1), 255)
  })

  it('disabled effect contributes zero regardless of slider', () => {
    assert.equal(scaleEffect({ enabled: false, intensity: 100 }, 1), 0)
  })

  it('keeps a gentle ground roll level at taxi speed', () => {
    const taxi = 255 * 0.0034
    assert.equal(groundRollOutput(3, true), 0)
    assert.ok(Math.abs(groundRollOutput(10, true) - taxi) < 0.01)
    assert.ok(Math.abs(groundRollOutput(30, true) - taxi) < 0.01)
    assert.equal(groundRollOutput(20, false), 0)
  })

  it('scales ground roll quadratically from 60 kt while on the ground', () => {
    assert.ok(groundRollOutput(45, true) < 255 / 16)
    assert.ok(Math.abs(groundRollOutput(60, true) - 255 / 9) < 0.01)
    assert.ok(Math.abs(groundRollOutput(90, true) - 63.75) < 0.01)
    assert.equal(groundRollOutput(180, true), 255)
    assert.equal(groundRollOutput(300, true), 255)
    assert.equal(groundRollOutput(90, false), 0)
  })

  it('produces ground-roll haptics with engines off', () => {
    assert.ok(Math.abs(groundRollOutput(90, true, false) - 63.75) < 0.01)
  })

  it('scales and disables G-force buffet through its dedicated effect setting', () => {
    assert.equal(gForceOutput(3), 0)
    assert.equal(gForceOutput(4), 91.8)
    assert.equal(gForceOutput(4, { intensity: 50 }), 45.9)
    assert.equal(gForceOutput(4, { enabled: false }), 0)
  })

  it('activates Stall haptics when the MSFS warning flag is active', () => {
    assert.equal(stallOutput(0), 0)
    assert.equal(stallOutput(0.49), 0)
    assert.equal(stallOutput(0.5), 255)
  })

  it('does not add haptics based on stick deflection', () => {
    const roll = controlEffectOutput({ aileronInput: 1 })
    const pitch = controlEffectOutput({ elevatorInput: -1 })
    assert.equal(roll['F16 JGRIP'], 0)
    assert.equal(pitch['F16 JGRIP'], 0)
  })

  it('scales speed-brake haptics through the per-device effect setting', () => {
    assert.equal(controlEffectOutput({ speedbrakePct: 0 })['F15EX L'], 0)
    const full = controlEffectOutput({ speedbrakePct: 100 })
    // Slow waves lower the shake by up to 40 %.
    assert.ok(full['F16 JGRIP'] <= 63.75 && full['F16 JGRIP'] >= 63.75 * 0.6)
    assert.ok(Math.abs(full['F15EX L'] - full['F16 JGRIP'] * 0.75) < 1e-9)
    const half = controlEffectOutput({
      speedbrakePct: 100,
      intensity: 50,
    })
    assert.ok(Math.abs(half['F15EX L'] - full['F15EX L'] / 2) < 1e-9)
    assert.ok(Math.abs(half['F16 JGRIP'] - full['F16 JGRIP'] / 2) < 1e-9)
    assert.equal(controlEffectOutput({
      speedbrakePct: 100,
      enabled: false,
    })['F15EX L'], 0)
  })

  it('applies Master last and clamps to 255', () => {
    const master = { enabled: true, intensity: 100 }
    assert.equal(applyMaster(master, 200), 200)
    assert.equal(applyMaster({ enabled: true, intensity: 50 }, 200), 100)
    assert.equal(applyMaster({ enabled: true, intensity: 100 }, 400), 255)
    assert.equal(applyMaster({ enabled: false, intensity: 100 }, 200), 0)
  })

  it('never emits HID 256', () => {
    assert.equal(intensityToHidByte(255.9), 255)
    assert.equal(intensityToHidByte(256), 255)
    assert.equal(HID_MAX, 255)
  })

  it('stall at 100% with master 100% can reach full HID', () => {
    const prefs = getDefaultBridgePreferences()
    prefs.profiles.aircraft.joystick.stall.intensity = 100
    const touchdown = createTouchdownTracker()
    const meta = { lastEngineType: -1, lastEnginesRunning: -1 }
    const out = computeMotorIntensities({
      state: {
        numberOfEngines: 1,
        engCombustion1: 1,
        engineRpm1: 1000,
        engineType: 1,
        onGround: 0,
        stallWarning: 1,
        gearLeftPct: 0,
        gearRightPct: 0,
        gearNosePct: 0,
        gearPct: 0,
        gForce: 1,
        mach: 0.4,
        airspeedKnots: 200,
        flapsLeftPct: 0,
        speedbrakePct: 0,
        afterburnerPct1: 0,
        afterburnerPct2: 0,
        vertSpeedFpm: 0,
        apuPctRpm: 0,
      },
      preferences: prefs,
      touchdown,
      nowMs: 1000,
      meta,
      deviceConfig: DEVICE_CONFIG,
    })
    assert.ok(out['F16 JGRIP'] >= 250, `expected near-full HID, got ${out['F16 JGRIP']}`)
    assert.ok(out['F16 JGRIP'] <= 255)
  })

  it('default aircraft ceilings reconstruct historical feel peaks', () => {
    const prefs = getDefaultBridgePreferences()
    const a = prefs.profiles.aircraft.throttle
    assert.equal(a.engine.intensity, 18)
    assert.equal(a.afterburner.intensity, 30)
    assert.equal(a.gear.intensity, 50)
    assert.equal(a.flaps.intensity, 18)
    assert.equal(a.stall.intensity, 70)
    assert.equal(a.gForce.intensity, 100)
    assert.equal(a.speedBrake.intensity, 100)
    assert.equal(a.transonic.intensity, 55)
    assert.equal(a.touchdown.intensity, 100)
    assert.equal(a.groundRoll.intensity, 40)
    assert.equal(a.master.intensity, 100)

    const h = prefs.profiles.helicopter.throttle
    assert.equal(h.engine.intensity, 40)
    assert.equal(h.gear.intensity, 45)
    assert.equal(h.stall.intensity, 56)
    assert.equal(h.gForce.intensity, 100)
    assert.equal(h.speedBrake.intensity, 100)
    assert.equal(h.afterburner.enabled, false)
    assert.equal(h.flaps.enabled, false)
    assert.equal(h.transonic.enabled, false)
  })

  it('stall default ceiling (~70%) yields historical ~178 HID', () => {
    const prefs = getDefaultBridgePreferences()
    const touchdown = createTouchdownTracker()
    const meta = { lastEngineType: -1, lastEnginesRunning: -1 }
    const out = computeMotorIntensities({
      state: {
        numberOfEngines: 1,
        engCombustion1: 1,
        engineRpm1: 1000,
        engineType: 1,
        onGround: 0,
        stallWarning: 1,
        gearLeftPct: 0,
        gearRightPct: 0,
        gearNosePct: 0,
        gearPct: 0,
        gForce: 1,
        mach: 0.4,
        airspeedKnots: 200,
        flapsLeftPct: 0,
        speedbrakePct: 0,
        afterburnerPct1: 0,
        afterburnerPct2: 0,
        vertSpeedFpm: 0,
        apuPctRpm: 0,
      },
      preferences: prefs,
      touchdown,
      nowMs: 1000,
      meta,
      deviceConfig: DEVICE_CONFIG,
    })
    // 70 feel-units × 2.55 ≈ 178.5 HID
    assert.ok(out['F16 JGRIP'] >= 170 && out['F16 JGRIP'] <= 185, `got ${out['F16 JGRIP']}`)
  })

  it('master 50% halves the summed HID contribution', () => {
    const prefs = getDefaultBridgePreferences()
    prefs.profiles.aircraft.throttle.master.intensity = 50
    const touchdown = createTouchdownTracker()
    const meta = { lastEngineType: -1, lastEnginesRunning: -1 }
    const state = {
      numberOfEngines: 1,
      engCombustion1: 1,
      engineRpm1: 10000,
      engineType: 1,
      onGround: 1,
      stallWarning: 0,
      gearLeftPct: 0,
      gearRightPct: 0,
      gearNosePct: 0,
      gearPct: 0,
      gForce: 1,
      mach: 0.4,
      airspeedKnots: 200,
      flapsLeftPct: 0,
      speedbrakePct: 0,
      afterburnerPct1: 0,
      afterburnerPct2: 0,
      vertSpeedFpm: 0,
      apuPctRpm: 0,
    }
    const full = computeMotorIntensities({
      state,
      preferences: getDefaultBridgePreferences(),
      touchdown: createTouchdownTracker(),
      nowMs: 1000,
      meta: { lastEngineType: -1, lastEnginesRunning: -1 },
      deviceConfig: DEVICE_CONFIG,
    })
    const half = computeMotorIntensities({
      state,
      preferences: prefs,
      touchdown,
      nowMs: 1000,
      meta,
      deviceConfig: DEVICE_CONFIG,
    })
    assert.ok(full['F15EX L'] > 0)
    assert.ok(Math.abs(half['F15EX L'] - full['F15EX L'] * 0.5) < 0.6)
  })

  it('applies independent effect settings to each device', () => {
    const prefs = getDefaultBridgePreferences()
    prefs.profiles.aircraft.throttle.engine.enabled = false
    prefs.profiles.aircraft.joystick.engine.intensity = 100
    const out = computeMotorIntensities({
      state: {
        numberOfEngines: 1,
        engCombustion1: 1,
        engineRpm1: 10000,
        engineType: 1,
        onGround: 1,
        stallWarning: 0,
        gearLeftPct: 0,
        gearRightPct: 0,
        gearNosePct: 0,
        gearPct: 0,
        gForce: 1,
        mach: 0.4,
        airspeedKnots: 100,
        flapsLeftPct: 0,
        speedbrakePct: 0,
        afterburnerPct1: 0,
        afterburnerPct2: 0,
        vertSpeedFpm: 0,
        apuPctRpm: 0,
      },
      preferences: prefs,
      touchdown: createTouchdownTracker(),
      nowMs: 1000,
      meta: { lastEngineType: -1, lastEnginesRunning: -1 },
      deviceConfig: DEVICE_CONFIG,
    })
    assert.equal(out['F15EX L'], 0)
    assert.ok(out['F16 JGRIP'] > 0)
    assert.ok(out['F16 JGRIP'] >= 255)
  })
})

describe('separately adjustable background rumble', () => {
  function run(state, mutate = () => {}, prefs = getDefaultBridgePreferences()) {
    for (const device of ['throttle', 'joystick']) mutate(prefs.profiles.aircraft[device])
    return computeMotorIntensities({
      state: { numberOfEngines: 1, engineType: 1, gForce: 1, onGround: 0, ...state },
      preferences: prefs,
      touchdown: createTouchdownTracker(),
      nowMs: 1000,
      meta: { lastEngineType: -1, lastEnginesRunning: -1 },
      deviceConfig: DEVICE_CONFIG,
    })
  }

  it('keeps the APU rumble off until it is switched on', () => {
    const apu = { onGround: 1, apuPctRpm: 100 }
    assert.equal(run(apu)['F16 JGRIP'], 0)
    assert.ok(Math.abs(run(apu, (p) => { p.apu.enabled = true })['F16 JGRIP'] - 30.6) < 0.01)
  })

  it('keeps the previous propeller high-speed default and makes it adjustable', () => {
    const cruise = { engineType: 5, engCombustion1: 1, airspeedKnots: 300 }
    assert.ok(Math.abs(run(cruise)['F16 JGRIP'] - 153) < 0.01)
    assert.ok(Math.abs(run(cruise, (p) => { p.highSpeed.intensity = 50 })['F16 JGRIP'] - 76.5) < 0.01)
    assert.equal(run(cruise, (p) => { p.highSpeed.enabled = false })['F16 JGRIP'], 0)
  })

  it('fills the new effects in for saved settings that lack them', () => {
    const saved = getDefaultBridgePreferences()
    delete saved.profiles.aircraft.throttle.apu
    delete saved.profiles.aircraft.throttle.highSpeed
    const { throttle } = validateBridgePreferences(saved).profiles.aircraft
    assert.deepEqual(throttle.apu, { enabled: false, intensity: 12 })
    assert.deepEqual(throttle.highSpeed, { enabled: true, intensity: 100 })
  })

  it('uses the own sliders of the loaded aircraft and the general ones for all others', () => {
    const cruise = { engineType: 5, engCombustion1: 1, airspeedKnots: 300 }
    const stick = (names, general = 'aircraft') => {
      const prefs = getDefaultBridgePreferences()
      const { throttle, joystick } = structuredClone(prefs.profiles.aircraft)
      joystick.highSpeed.intensity = 50
      prefs.aircraftProfiles = [{ model: 'A359', throttle, joystick }]
      prefs.activeProfile = general
      return run({ ...cruise, ...names }, undefined, prefs)['F16 JGRIP']
    }
    const a350 = { atcModel: 'ATCCOM.AC_MODEL A359.0.text', title: 'A350-900 Lufthansa' }
    assert.ok(Math.abs(stick(a350) - 76.5) < 0.01)
    assert.ok(Math.abs(stick({ ...a350, title: 'A350-900 Finnair' }, 'helicopter') - 76.5) < 0.01)
    assert.ok(Math.abs(stick({ atcModel: 'B738', title: 'Boeing' }) - 153) < 0.01)
    assert.ok(Math.abs(stick({}) - 153) < 0.01)
  })

  it('reports the strength of every effect on its own for the display', () => {
    const meta = { lastEngineType: -1, lastEnginesRunning: -1 }
    const prefs = getDefaultBridgePreferences()
    const out = computeMotorIntensities({
      state: {
        numberOfEngines: 1, gForce: 1, onGround: 0, engineType: 5, engCombustion1: 1, airspeedKnots: 300, stallWarning: 1,
      },
      preferences: prefs,
      touchdown: createTouchdownTracker(),
      nowMs: 1000,
      meta,
      deviceConfig: DEVICE_CONFIG,
    })
    const levels = computeEffectLevels(meta.lastPhysics, prefs, '', DEVICE_CONFIG)
    assert.ok(Math.abs(levels.highSpeed - 60) < 0.01)
    assert.ok(Math.abs(levels.stall - 70) < 0.01)
    assert.equal(levels.gear, undefined)
    assert.equal(out['F16 JGRIP'], 255)

    prefs.profiles.aircraft.throttle.stall.enabled = false
    prefs.profiles.aircraft.joystick.stall.enabled = false
    assert.equal(computeEffectLevels(meta.lastPhysics, prefs, '', DEVICE_CONFIG).stall, undefined)
  })

  it('names the aircraft type without text-key wrapping and falls back to the title', () => {
    assert.equal(aircraftModelName({ atcModel: 'ATCCOM.AC_MODEL A359.0.text' }), 'A359')
    assert.equal(aircraftModelName({ atcModel: 'TT:ATCCOM.AC_MODEL_B38M.0.text' }), 'B38M')
    assert.equal(aircraftModelName({ atcModel: 'A20N', title: 'x' }), 'A20N')
    assert.equal(aircraftModelName({ atcModel: '', title: 'My Plane\0' }), 'My Plane')
    assert.equal(aircraftModelName({}), '')
  })

  it('drops broken and duplicate aircraft entries and keeps old settings valid', () => {
    const set = getDefaultBridgePreferences().profiles.aircraft
    const { aircraftProfiles } = validateBridgePreferences({
      aircraftProfiles: [null, { model: ' ' }, { model: 'A359', ...set }, { model: 'a359' }, { model: 'B738' }],
    })
    assert.deepEqual(aircraftProfiles, [{ model: 'A359', ...set }, { model: 'B738', ...set }])
    assert.deepEqual(validateBridgePreferences({ schemaVersion: 2 }).aircraftProfiles, [])
  })

  it('has no transonic buffet at airliner cruise and fades it in above Mach 0.90', () => {
    assert.equal(transonicFactor(0.85), 0)
    assert.equal(transonicFactor(0.9), 0)
    assert.ok(transonicFactor(0.92) > 0 && transonicFactor(0.92) < transonicFactor(0.95))
    assert.equal(transonicFactor(1), 1)
  })

  it('keeps the stall cue airborne with all engines out', () => {
    const stalled = { engCombustion1: 0, stallWarning: 1 }
    assert.ok(Math.abs(run(stalled)['F16 JGRIP'] - 178.5) < 0.01)
    assert.equal(run({ ...stalled, onGround: 1 })['F16 JGRIP'], 0)
  })
})
