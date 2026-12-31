'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { computeMotorIntensities } = require('../lib/bridge/compute')
const { getDefaultBridgePreferences } = require('../lib/bridge/preferences')
const { createTouchdownTracker } = require('../lib/vibration-core')
const { DEVICE_CONFIG } = require('../lib/bridge/create-bridge')

const ASPHALT = 4
const GRASS = 1
const WATER = 2

/** Drives the compute path at 50 Hz with default preferences and two jets. */
function createRig(initial = {}) {
  const preferences = getDefaultBridgePreferences()
  const touchdown = createTouchdownTracker()
  const meta = { lastEngineType: -1, lastEnginesRunning: -1 }
  const state = {
    onGround: 1,
    engineType: 1,
    numberOfEngines: 2,
    engCombustion1: 0,
    engCombustion2: 0,
    gForce: 1,
    surfaceType: ASPHALT,
    surfaceInfoValid: 1,
    ...initial,
  }
  let nowMs = 1000
  return {
    preferences,
    runMotors(ms, changes = {}) {
      Object.assign(state, changes)
      const all = []
      for (let t = 0; t < ms; t += 20) {
        nowMs += 20
        const motors = computeMotorIntensities({
          state, preferences, touchdown, nowMs, meta, deviceConfig: DEVICE_CONFIG,
        })
        all.push(motors)
      }
      return all
    },
    /** Same, for cues that are equal on every motor. */
    run(ms, changes) {
      return this.runMotors(ms, changes).map((motors) => {
        assert.equal(motors['F15EX L'], motors['F16 JGRIP'])
        assert.equal(motors['F15EX R'], motors['F16 JGRIP'])
        return motors['F16 JGRIP']
      })
    },
  }
}

/** Number of separate stretches above the threshold. */
function countPulses(samples, threshold) {
  return samples.filter((v, i) => v > threshold && !(samples[i - 1] > threshold)).length
}

describe('surface bumps', () => {
  it('adds short bumps to a gentle roll on pavement', () => {
    const samples = createRig({ groundSpeedKnots: 20 }).run(15000)
    const quiet = Math.min(...samples)
    const peak = Math.max(...samples)
    assert.ok(quiet > 0.2 && quiet < 0.3, `quiet ${quiet}`)
    assert.ok(peak > 42 && peak < 48, `peak ${peak}`)
    // 20 kt for 15 s is 154 m, so one bump every 30 m.
    assert.equal(countPulses(samples, 5), 5)
    assert.ok(samples.filter((v) => v > 5).length / samples.length < 0.2)
    // Smooth curve: no sudden steps between two 20 ms ticks.
    assert.ok(samples.every((v, i) => i === 0 || Math.abs(v - samples[i - 1]) < 15))
  })

  it('bumps more often on rough ground and never on water', () => {
    const count = (surfaceType) => {
      const samples = createRig({ groundSpeedKnots: 15, surfaceType }).run(15000)
      return countPulses(samples, Math.min(...samples) + 3)
    }
    assert.ok(count(GRASS) > count(ASPHALT))
    assert.equal(count(WATER), 0)
  })

  it('is stronger on grass than on pavement at any weight', () => {
    const quiet = (state) => Math.min(...createRig({ groundSpeedKnots: 15, ...state }).run(5000))
    const grass = quiet({ surfaceType: GRASS, totalWeightLb: 2500 })
    assert.ok(grass > 4 && grass < 8, `grass ${grass}`)
    assert.equal(quiet({ surfaceType: GRASS }), grass)
    assert.equal(quiet({ totalWeightLb: 500000 }), quiet({ totalWeightLb: 2500 }))
  })

  it('is silent when standing, at high speed and when switched off', () => {
    assert.equal(Math.max(...createRig({ groundSpeedKnots: 0 }).run(5000)), 0)
    const fast = createRig({ groundSpeedKnots: 60 }).run(5000)
    assert.equal(Math.max(...fast), Math.min(...fast))
    const rig = createRig({ groundSpeedKnots: 20 })
    rig.preferences.profiles.aircraft.throttle.surfaceBumps.enabled = false
    rig.preferences.profiles.aircraft.joystick.surfaceBumps.enabled = false
    assert.ok(Math.max(...rig.run(5000)) < 0.3)
  })
})

describe('braking', () => {
  function brakingRig(groundSpeedKnots) {
    const rig = createRig({ groundSpeedKnots })
    for (const id of ['throttle', 'joystick']) {
      rig.preferences.profiles.aircraft[id].surfaceBumps.enabled = false
    }
    return rig
  }

  it('swells for about two seconds when the brakes bite and springs back while they are held', () => {
    const rig = brakingRig(20)
    const before = rig.run(1000).at(-1)
    const braking = rig.run(4000, { brakeLeft: 1, brakeRight: 1 })
    const surge = Math.max(...braking)
    assert.ok(surge > before + 16 && surge < before + 21, `surge ${surge}`)
    const strongMs = braking.filter((v) => v > before + 5).length * 20
    assert.ok(strongMs > 1500 && strongMs < 2000, `strong for ${strongMs} ms`)
    assert.ok(braking.at(-1) > before + 2 && braking.at(-1) < before + 4)
    assert.ok(braking[2] < surge / 2) // rises smoothly
    assert.equal(countPulses(braking, before + 10), 1)
    assert.equal(rig.run(100, { brakeLeft: 0, brakeRight: 0 }).at(-1), before)
  })

  it('springs back early when the brakes are released early', () => {
    const rig = brakingRig(20)
    const before = rig.run(1000).at(-1)
    rig.run(500, { brakeLeft: 1 })
    const released = rig.run(1000, { brakeLeft: 0 })
    assert.ok(released[0] > before + 15)
    assert.ok(released.every((v, i) => i === 0 || v <= released[i - 1]))
    assert.equal(released.at(-1), before)
  })

  it('fades to silence while the aircraft brakes to a stop', () => {
    const rig = brakingRig(20)
    rig.run(1000)
    const samples = []
    for (let kt = 20; kt >= 0; kt -= 0.2) {
      samples.push(...rig.run(20, { groundSpeedKnots: kt, brakeLeft: 1, brakeRight: 1 }))
    }
    assert.ok(Math.max(...samples) > 16)
    assert.ok(samples.every((v, i) => i === 0 || Math.abs(v - samples[i - 1]) < 3))
    assert.equal(rig.run(20, { groundSpeedKnots: 0 }).at(-1), 0)
  })

  it('does not add a bump on top of the brake swell', () => {
    const samples = createRig({ groundSpeedKnots: 20 }).run(6000, { brakeLeft: 1 })
    assert.ok(Math.max(...samples) < 48)
  })

  it('is stronger at landing speed and silent with the parking brake set', () => {
    const extra = (kt) => {
      const rig = brakingRig(kt)
      return -rig.run(1000).at(-1) + Math.max(...rig.run(500, { brakeLeft: 1 }))
    }
    assert.ok(extra(100) > extra(20) * 1.3)
    assert.equal(Math.max(...brakingRig(0).run(1000, { brakeLeft: 1, brakeRight: 1 })), 0)
  })
})

describe('soft ground', () => {
  const a350 = { groundSpeedKnots: 15, surfaceType: GRASS, totalWeightLb: 500000 }

  it('shakes a heavy aircraft hard, swapping between the throttle grips', () => {
    const samples = createRig(a350).runMotors(4000)
    const left = samples.map((m) => m['F15EX L'])
    const right = samples.map((m) => m['F15EX R'])
    assert.ok(left[0] > 200) // starts at once
    for (const side of [left, right]) {
      assert.ok(Math.max(...side) > 200 && Math.max(...side) < 225)
      assert.ok(Math.min(...side) < 60)
      assert.equal(countPulses(side, 150), side === left ? 6 : 5)
    }
    assert.ok(samples.every((m, i) => Math.max(left[i], right[i]) > 120))
    const stick = samples.map((m) => m['F16 JGRIP'])
    assert.ok(Math.min(...stick) > 100 && Math.max(...stick) < 120)
  })

  it('grows with weight and needs soft ground, wheels down and some speed', () => {
    const peak = (changes) => Math.max(
      ...createRig({ ...a350, ...changes }).runMotors(2000).map((m) => m['F15EX L']),
    )
    assert.ok(peak({ totalWeightLb: 60000 }) < peak({}) * 0.7)
    assert.ok(peak({ totalWeightLb: 2500 }) < 20)
    assert.ok(peak({ totalWeightLb: undefined }) < 20)
    assert.ok(peak({ surfaceType: ASPHALT }) < 50)
    assert.equal(peak({ groundSpeedKnots: 0 }), 0)
    assert.equal(peak({ onGround: 0 }), 0)
    // Contact points win over the surface below the aircraft reference point.
    assert.ok(peak({ surfaceType: ASPHALT, contactOnGround0: 1, contactSurfaceType0: GRASS }) > 200)
  })
})

describe('skidding', () => {
  const wheel = { contactOnGround0: 1, contactSurfaceType0: ASPHALT, groundSpeedKnots: 60 }
  const peak = (samples, label) => Math.max(...samples.map((m) => m[label]))
  const extra = (changes, start = {}) => {
    const rig = createRig({ ...wheel, ...start })
    rig.runMotors(3000) // let the brake swell pass
    const before = peak(rig.runMotors(200), 'F16 JGRIP')
    const samples = rig.runMotors(1000, changes)
    return {
      joystick: peak(samples, 'F16 JGRIP') - before,
      throttle: peak(samples, 'F15EX L') - before,
    }
  }

  it('is felt on all grips when the main wheels slide under braking', () => {
    const braking = { brakeLeft: 1, brakeRight: 1 }
    const slight = extra({ contactIsSkidding0: 1, contactSkidFactor0: 0.1 }, braking)
    const full = extra({ contactIsSkidding0: 1, contactSkidFactor0: 1 }, braking)
    assert.ok(slight.joystick > 10 && slight.joystick < 30, `slight ${slight.joystick}`)
    assert.ok(full.joystick > 45 && full.joystick < 60, `full ${full.joystick}`)
    assert.equal(full.throttle, full.joystick)
  })

  it('is felt mostly on the joystick when the nose wheel slides', () => {
    const slide = extra({ contactIsSkidding0: 1, contactSkidFactor0: 1 })
    assert.ok(slide.joystick > 175 && slide.joystick < 195, `joystick ${slide.joystick}`)
    assert.ok(slide.throttle > 5 && slide.throttle < 20, `throttle ${slide.throttle}`)
  })

  it('needs a skidding wheel on the ground and some speed', () => {
    assert.equal(extra({ contactIsSkidding0: 0 }).joystick, 0)
    assert.equal(
      extra({ contactIsSkidding1: 1, contactSkidFactor1: 1, contactOnGround1: 0 }).joystick, 0,
    )
    const parked = createRig({ ...wheel, groundSpeedKnots: 0, contactIsSkidding0: 1, contactSkidFactor0: 1 })
    assert.equal(peak(parked.runMotors(1000), 'F16 JGRIP'), 0)
  })
})

describe('turning too fast', () => {
  /** Turns at a steady rate and returns the peak per motor. */
  function turn(groundSpeedKnots, degPerSecond, from = 350) {
    const rig = createRig({ groundSpeedKnots, headingDeg: from })
    for (const id of ['throttle', 'joystick']) {
      rig.preferences.profiles.aircraft[id].surfaceBumps.enabled = false
    }
    rig.runMotors(1000)
    const samples = []
    for (let t = 0; t < 3000; t += 20) {
      const headingDeg = (from + (degPerSecond * t) / 1000 + 360) % 360
      samples.push(...rig.runMotors(20, { headingDeg }))
    }
    const peak = (label) => Math.max(...samples.map((m) => m[label]))
    return { joystick: peak('F16 JGRIP'), throttle: peak('F15EX L') }
  }

  it('shakes the joystick in a fast turn, in both directions and through north', () => {
    for (const rate of [18, -18]) {
      const { joystick, throttle } = turn(25, rate, rate > 0 ? 350 : 10)
      assert.ok(joystick > 175 && joystick < 190, `joystick ${joystick}`)
      assert.ok(throttle > 8 && throttle < 13, `throttle ${throttle}`)
    }
  })

  it('stays quiet in normal turns, at landing speed and after a reposition', () => {
    assert.ok(turn(10, 10).joystick < 1) // tight turn at the recommended speed
    assert.ok(turn(45, 2.5).joystick < 15) // high-speed exit
    assert.equal(turn(130, 5).joystick, turn(130, 0).joystick) // straightening at touchdown
    const rig = createRig({ groundSpeedKnots: 5, headingDeg: 0 })
    rig.runMotors(1000)
    const after = rig.runMotors(1000, { headingDeg: 170 })
    assert.ok(Math.max(...after.map((m) => m['F16 JGRIP'])) < 1)
  })
})

describe('tail strike', () => {
  // Point 3 is another wheel, point 7 the tail.
  const points = { contactOnGround3: 1, contactOnGround7: 0 }

  it('shakes hard when a point that is normally clear touches during rotation', () => {
    const rig = createRig({ groundSpeedKnots: 130, pitchDeg: 0, ...points })
    const roll = Math.max(...rig.run(1000))
    const rotation = Math.max(...rig.run(1000, { pitchDeg: -9 }))
    assert.equal(rotation, roll)
    const strike = Math.max(...rig.run(300, { pitchDeg: -12, contactOnGround7: 1 }))
    assert.ok(strike > 200, `strike ${strike}`)
    assert.equal(rig.run(1000, { contactOnGround7: 0 }).at(-1), roll)
  })

  it('ignores wheels, slow speed and aircraft without extra contact points', () => {
    const max = (initial, later) => {
      const rig = createRig({ groundSpeedKnots: 130, pitchDeg: 0, ...initial })
      const before = Math.max(...rig.run(1000))
      return Math.max(...rig.run(500, { pitchDeg: -9, ...later })) - before
    }
    assert.equal(max(points, { contactOnGround3: 1 }), 0)
    assert.equal(max({}, {}), 0)
    assert.ok(max({ ...points, groundSpeedKnots: 20 }, { contactOnGround7: 1 }) < 50)
  })

  it('does not guess when the aircraft was never seen level on the ground', () => {
    const rig = createRig({
      onGround: 0, groundSpeedKnots: 130, pitchDeg: -6, contactOnGround3: 0, contactOnGround7: 0,
    })
    rig.run(1000)
    const landing = rig.run(500, { onGround: 1, contactOnGround3: 1, contactOnGround7: 1 })
    assert.ok(Math.max(...landing) < 100)
  })
})

describe('jet idle on the ground', () => {
  const jets = {
    engCombustion1: 1, engCombustion2: 1, engPctMaxRpm1: 25, engPctMaxRpm2: 25, groundSpeedKnots: 0,
  }
  const at = (changes) => createRig({ ...jets, ...changes }).run(20)[0]

  it('is silent at idle and unchanged at takeoff thrust', () => {
    assert.equal(at({ engN1_1: 22, engN1_2: 22 }), 0)
    const takeoff = { engPctMaxRpm1: 90, engPctMaxRpm2: 90 }
    assert.equal(at({ ...takeoff, engN1_1: 90, engN1_2: 90 }), at(takeoff))
  })

  it('is unchanged in flight or without N1 data', () => {
    const plain = at({})
    assert.ok(plain > 10)
    assert.equal(at({ onGround: 0, engN1_1: 22, engN1_2: 22 }), plain)
  })
})
