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

const joystickOnly = (rig) => (ms, changes) => (
  rig.runMotors(ms, changes).map((motors) => motors['F16 JGRIP'])
)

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
    assert.ok(peak > 28 && peak < 34, `peak ${peak}`)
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
    rig.run = joystickOnly(rig)
    return rig
  }

  it('is half as strong on the throttle grips', () => {
    const samples = brakingRig(20).runMotors(1000, { brakeLeft: 1 })
    const peak = (label) => Math.max(...samples.map((m) => m[label]))
    assert.ok(peak('F15EX L') > 9 && peak('F15EX L') < 12, `throttle ${peak('F15EX L')}`)
    assert.equal(peak('F15EX R'), peak('F15EX L'))
    assert.ok(peak('F16 JGRIP') > 19)
  })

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

  /** Brakes from 20 kt at a steady rate, then stands for a second. */
  function brakeToStop(ktPerSecond, pedal = 1) {
    const rig = brakingRig(20)
    rig.run(1000)
    const rolling = []
    for (let kt = 20; kt > 1; kt -= ktPerSecond / 50) {
      rolling.push(...rig.run(20, { groundSpeedKnots: kt, brakeLeft: pedal, brakeRight: pedal }))
    }
    return { rolling, stopped: rig.run(1000, { groundSpeedKnots: 0 }) }
  }

  it('fades to silence while the aircraft brakes gently to a stop', () => {
    const { rolling, stopped } = brakeToStop(1.5)
    assert.ok(Math.max(...rolling) > 16)
    assert.ok(rolling.every((v, i) => i === 0 || Math.abs(v - rolling[i - 1]) < 3))
    assert.equal(Math.max(...stopped), 0)
  })

  it('springs back once with a short jolt after a hard stop', () => {
    const { rolling, stopped } = brakeToStop(9)
    assert.ok(rolling.at(-1) < 5)
    assert.ok(Math.max(...stopped) > 35 && Math.max(...stopped) < 45, `jolt ${Math.max(...stopped)}`)
    assert.equal(countPulses(stopped, 2), 1)
    assert.equal(Math.max(...stopped.slice(30)), 0)
    assert.ok(Math.max(...brakeToStop(4).stopped) < Math.max(...stopped) * 0.7)
  })

  it('does not jolt without brakes or after a reposition', () => {
    assert.equal(Math.max(...brakeToStop(9, 0).stopped), 0)
    const rig = brakingRig(100)
    rig.run(1000)
    assert.equal(Math.max(...rig.run(1000, { groundSpeedKnots: 0, brakeLeft: 1 })), 0)
  })

  it('does not add a bump on top of the brake swell', () => {
    const samples = joystickOnly(createRig({ groundSpeedKnots: 20 }))(6000, { brakeLeft: 1 })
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
    assert.ok(Math.min(...stick) > 205 && Math.max(...stick) < 230)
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
    const before = rig.runMotors(200)
    const samples = rig.runMotors(1000, changes)
    return {
      joystick: peak(samples, 'F16 JGRIP') - peak(before, 'F16 JGRIP'),
      throttle: peak(samples, 'F15EX L') - peak(before, 'F15EX L'),
    }
  }

  it('is felt on all grips when the main wheels slide under braking', () => {
    const braking = { brakeLeft: 1, brakeRight: 1 }
    const slight = extra({ contactIsSkidding0: 1, contactSkidFactor0: 0.1 }, braking)
    const full = extra({ contactIsSkidding0: 1, contactSkidFactor0: 1 }, braking)
    assert.ok(slight.joystick > 10 && slight.joystick < 30, `slight ${slight.joystick}`)
    assert.ok(full.joystick > 45 && full.joystick < 60, `full ${full.joystick}`)
    assert.ok(Math.abs(full.throttle - full.joystick) < 0.001)
  })

  it('is felt mostly on the joystick when the nose wheel slides', () => {
    const slide = extra({ contactIsSkidding0: 1, contactSkidFactor0: 1 })
    assert.ok(slide.joystick > 175 && slide.joystick < 210, `joystick ${slide.joystick}`)
    // Only the ground roll, which gets a little rougher with the skid factor.
    assert.ok(slide.throttle < 3, `throttle ${slide.throttle}`)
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
      assert.ok(joystick > 195 && joystick < 210, `joystick ${joystick}`)
      assert.ok(throttle < 1, `throttle ${throttle}`)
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

  it('is unchanged without N1 data', () => {
    assert.ok(at({}) > 10)
  })

  it('fades out after lift-off', () => {
    const thrust = { engPctMaxRpm1: 90, engPctMaxRpm2: 90, engN1_1: 90, engN1_2: 90 }
    const rig = createRig({ ...jets, ...thrust })
    const [takeoff] = rig.run(20)
    const climb = rig.run(8000, { onGround: 0 })
    assert.ok(climb[25] > takeoff * 0.9)
    assert.ok(climb.at(-1) === 0)
    assert.equal(at({ ...thrust, onGround: 0 }), 0)
  })
})

describe('nose wheel slide without a skid factor (A350)', () => {
  /** A turn with the flag flickering and the factor at zero, as recorded in the sim. */
  function slide(kt, rate, changes = {}) {
    const rig = createRig({
      groundSpeedKnots: kt, headingDeg: 0, contactOnGround0: 1, contactSurfaceType0: ASPHALT,
    })
    rig.runMotors(1000)
    const samples = []
    for (let t = 0; t < 4000; t += 20) {
      samples.push(...rig.runMotors(20, {
        headingDeg: (rate * t) / 1000,
        contactIsSkidding0: t % 200 < 100 ? 1 : 0,
        contactSkidFactor0: 0,
        ...changes,
      }))
    }
    // Skip the start, and the 100 ms stutter by taking the strongest of each period.
    const strong = (label) => {
      const values = samples.slice(50).map((m) => m[label])
      return values.map((_, i) => Math.max(...values.slice(i, i + 5))).slice(0, -5)
    }
    return { joystick: strong('F16 JGRIP'), throttle: strong('F15EX L') }
  }

  it('is strong on the joystick, comes and goes, and is not drowned by bumps on the throttle', () => {
    const { joystick, throttle } = slide(23, 9) // 0.19 g
    assert.ok(Math.min(...joystick) > 105 && Math.max(...joystick) > 150 && Math.max(...joystick) < 180,
      `${Math.min(...joystick)}..${Math.max(...joystick)}`)
    assert.ok(Math.max(...throttle) < 1, `throttle ${Math.max(...throttle)}`)
    assert.ok(Math.max(...slide(32, 10).joystick) > 180)
    const thrust = { engCombustion1: 1, engCombustion2: 1, engPctMaxRpm1: 45, engPctMaxRpm2: 45, engN1_1: 45, engN1_2: 45 }
    assert.ok(Math.max(...slide(23, 9, thrust).throttle) < 1)
  })

  it('is also felt when the brakes are on in the turn, but not without the flag', () => {
    assert.ok(Math.min(...slide(23, 9, { brakeLeft: 1 }).joystick) > 110)
    assert.ok(Math.max(...slide(23, 5, { contactIsSkidding0: 0 }).joystick) < 50)
  })
})

describe('jet engine start', () => {
  const off = { engN2_1: 0, engN2_2: 0, engStarter1: 0, engStarter2: 0 }

  /** Starts engine 2 like the recorded A350: 41 s of starter, light-off after 23 s. */
  function start(changes = {}) {
    const rig = createRig({ ...off, ...changes })
    const samples = []
    for (let s = 0; s < 70; s += 0.1) {
      samples.push(...rig.runMotors(100, {
        engN2_2: Math.min(57, s * 1.2),
        engStarter2: s < 41 ? 1 : 0,
        engCombustion2: s >= 23 ? 1 : 0,
        ...changes,
      }))
    }
    return (label) => samples.map((m) => m[label])
  }

  it('grows from nothing, jolts once at light-off, then calms down on the matching grip', () => {
    const right = start()('F15EX R')
    const at = (s) => right[s * 50]
    assert.ok(at(3) > 0 && at(3) < 0.5 && at(10) < 3, `${at(3)} ${at(10)}`)
    const cranking = right.slice(0, 23 * 50)
    assert.ok(cranking.every((v, i) => i === 0 || (v >= cranking[i - 1] && v - cranking[i - 1] < 0.5)))
    const jolt = Math.max(...right)
    assert.ok(jolt > 35 && jolt < 46, `jolt ${jolt}`)
    assert.ok(cranking.at(-1) > 8 && cranking.at(-1) < jolt / 2, `before ${cranking.at(-1)}`)
    assert.equal(countPulses(right, 20), 1)
    const calming = right.slice(24 * 50)
    assert.ok(calming.every((v, i) => i === 0 || v <= calming[i - 1]))
    assert.ok(at(35) < at(25) * 0.6)
    assert.equal(at(50), 0)
    assert.equal(Math.max(...start()('F15EX L')), 0)
    assert.ok(Math.max(...start()('F16 JGRIP')) < jolt * 0.6)
  })

  it('is not covered by the APU, which returns when the start is aborted', () => {
    const rig = createRig({ ...off, apuPctRpm: 100 })
    for (const device of Object.values(rig.preferences.profiles.aircraft)) device.apu.enabled = true
    const right = (ms, changes) => rig.runMotors(ms, changes).at(-1)['F15EX R']
    const apu = right(1000)
    assert.ok(apu > 25)
    assert.ok(right(2000, { engStarter2: 1, engN2_2: 10 }) < 6)
    assert.equal(right(4000, { engStarter2: 0, engN2_2: 0 }), apu)
  })

  it('stays silent without a reported starter, with a stuck one, or for a piston engine', () => {
    assert.equal(Math.max(...start({ engStarter2: null })('F15EX R')), 0)
    assert.equal(Math.max(...start({ engN2_2: 80 })('F15EX R')), 0)
    const piston = (n) => start({ engineType: 0, engStarter2: n })('F15EX R')
    assert.deepEqual(piston(1), piston(0))
  })
})
