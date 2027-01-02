'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { computeMotorIntensities } = require('../lib/bridge/compute')
const { getDefaultBridgePreferences } = require('../lib/bridge/preferences')
const { createTouchdownTracker } = require('../lib/vibration-core')
const { DEVICE_CONFIG } = require('../lib/bridge/create-bridge')
const { OPTIONAL_FLOAT_VARS, createInitialFlightState } = require('../lib/bridge/simvars')

const LEFT = 'F15EX L'
const RIGHT = 'F15EX R'
const STICK = 'F16 JGRIP'
const G = 32.174

/** 50 Hz rig with two jets; changes may be functions of the elapsed time in ms. */
function createRig(initial = {}, sliders = {}) {
  const preferences = getDefaultBridgePreferences()
  for (const device of Object.values(preferences.profiles.aircraft)) {
    device.apu.enabled = true
    for (const [effect, intensity] of Object.entries(sliders)) device[effect].intensity = intensity
  }
  const touchdown = createTouchdownTracker()
  const meta = { lastEngineType: -1, lastEnginesRunning: -1 }
  const state = {
    onGround: 1, engineType: 1, numberOfEngines: 2, gForce: 1, surfaceType: 4, surfaceInfoValid: 1,
    engCombustion1: 1, engCombustion2: 1, engN1_1: 20, engN1_2: 20, engN2_1: 60, engN2_2: 60,
    engPctMaxRpm1: 20, engPctMaxRpm2: 20, groundSpeedKnots: 0, pitchDeg: 0,
    ...initial,
  }
  let nowMs = 1000
  return (ms, changes = {}) => {
    const all = []
    for (let t = 20; t <= ms; t += 20) {
      nowMs += 20
      for (const [key, value] of Object.entries(changes)) {
        state[key] = typeof value === 'function' ? value(t) : value
      }
      all.push(computeMotorIntensities({
        state, preferences, touchdown, nowMs, meta, deviceConfig: DEVICE_CONFIG,
      }))
    }
    return all
  }
}

const peak = (samples, motor) => Math.max(...samples.map((s) => s[motor]))
const shake = (g) => (t) => g * G * Math.sin(t / 25)

describe('take-off thrust', () => {
  const flying = { onGround: 0, groundSpeedKnots: 160, airspeedKnots: 160, engN1_1: 88, engN1_2: 88 }
  const all = (s) => Object.values(s)

  it('hums at 10 % in FLX and 20 % in TOGA on all grips, and ends in the climb detent', () => {
    const run = createRig({ ...flying, thrustLeverAngle1: 25, thrustLeverAngle2: 25 })
    run(10000)
    const at = (angle) => run(3000, { thrustLeverAngle1: angle, thrustLeverAngle2: angle })
    const near = (s, want) => all(s).every((v) => Math.abs(v - want) < 1)
    const flex = at(35)
    assert.ok(near(flex.at(-1), 25.5), JSON.stringify(flex.at(-1)))
    assert.ok(flex.every((s, i) => i === 0 || Math.abs(s[LEFT] - flex[i - 1][LEFT]) < 2)) // no steps
    assert.ok(near(at(45).at(-1), 51))
    assert.ok(near(at(25).at(-1), 0))
  })

  it('follows the lever of each running engine', () => {
    const run = createRig({ ...flying, thrustLeverAngle1: 45, thrustLeverAngle2: 0 })
    const s = run(10000).at(-1)
    assert.ok(s[LEFT] > 50 && s[RIGHT] < 1)
    assert.ok(run(20000, { engCombustion1: 0 }).at(-1)[LEFT] < 1)
  })

  it('has its own slider', () => {
    const toga = { ...flying, thrustLeverAngle1: 45, thrustLeverAngle2: 45 }
    const level = (sliders) => createRig(toga, sliders)(10000).at(-1)[LEFT]
    assert.ok(level({ takeoffThrust: 0 }) < 1)
    assert.ok(Math.abs(level({ afterburner: 0 }) - level({})) < 0.01)
  })

  it('does not add to the engine rumble on the runway', () => {
    const roll = { ...flying, onGround: 1, engPctMaxRpm1: 88, engPctMaxRpm2: 88 }
    const plain = createRig(roll)(5000).at(-1)
    const flex = createRig({ ...roll, thrustLeverAngle1: 35, thrustLeverAngle2: 35 })(5000).at(-1)
    assert.ok(flex[LEFT] - plain[LEFT] < 20, `${plain[LEFT]} ${flex[LEFT]}`)
  })
})

describe('reverse thrust', () => {
  const landing = { groundSpeedKnots: 90, engN1_1: 45, engN1_2: 45, engPctMaxRpm1: 45, engPctMaxRpm2: 45 }

  it('grows with the reverser of its own engine without the engaged flag', () => {
    const run = createRig({ ...landing, engReverseNozzle1: 0, engReverseNozzle2: 0, engReverse1: 0 })
    const before = run(500)
    const open = run(2000, { engReverseNozzle2: (t) => Math.min(98, t / 15) })
    assert.ok(peak(open, RIGHT) > peak(before, RIGHT) + 20)
    assert.ok(Math.abs(peak(open, LEFT) - peak(before, LEFT)) < 1)
    assert.ok(open.every((s, i) => i === 0 || Math.abs(s[RIGHT] - open[i - 1][RIGHT]) < 15)) // no steps
    const steady = run(5000).map((s) => s[RIGHT])
    const [low, high] = [Math.min(...steady), Math.max(...steady)]
    assert.ok(low < high * 0.8 && low > high * 0.5, `waves ${low}..${high}`)
  })

  it('uses the reverse thrust slider when only the engaged flag is reported', () => {
    const engaged = (flag, sliders) => createRig({ ...landing, engReverse1: flag }, sliders)(1000).at(-1)[LEFT]
    const added = (sliders) => engaged(1, sliders) - engaged(0, sliders)
    assert.ok(added({}) > 20)
    assert.ok(Math.abs(added({ reverseThrust: 45 }) - added({}) / 2) < 0.5)
    assert.ok(Math.abs(added({ engine: 0 }) - added({})) < 0.01)
    assert.equal(added({ reverseThrust: 0 }), 0)
  })

  it('eases off with the ground speed', () => {
    const run = createRig({ ...landing, engReverseNozzle1: 98, engReverseNozzle2: 98 })
    assert.ok(peak(run(200, { groundSpeedKnots: 25 }), LEFT) < peak(createRig({ ...landing, engReverseNozzle1: 98, engReverseNozzle2: 98 })(200), LEFT) * 0.6)
  })
})

describe('touchdown wheel by wheel', () => {
  const air = {
    onGround: 0, groundSpeedKnots: 130, vertSpeedFpm: -390, pitchDeg: -4,
    gearOnGround0: 0, gearOnGround1: 0, gearOnGround2: 0,
    contactOnGround0: 0, contactOnGround1: 0, contactOnGround2: 0,
  }

  const gear = (value) => ({ gearOnGround0: value, gearOnGround1: value, gearOnGround2: value })

  it('keeps the common pulse when the wheel flags stay down in the air', () => {
    const run = createRig({ ...air, ...gear(1) })
    run(1000)
    const hit = run(200, { onGround: 1 })
    for (const motor of [LEFT, RIGHT, STICK]) assert.ok(peak(hit, motor) > 120, `${motor} ${peak(hit, motor)}`)
  })

  it('keeps the common pulse and the full roll when the wheel flags stay up after landing', () => {
    const run = createRig({ ...air, ...gear(1), onGround: 1 })
    run(1000)
    run(5000, { ...gear(0), onGround: 0 })
    const landed = run(3000, { onGround: 1 })
    assert.ok(peak(landed, LEFT) > 120)
    const plain = createRig({ ...air, ...gear(1), onGround: 1 })(3000)
    assert.ok(Math.abs(landed.at(-1)[LEFT] - plain.at(-1)[LEFT]) < 1)
  })

  it('does not take a short hop of the wheels for a touchdown', () => {
    const run = createRig({ ...air, ...gear(1), onGround: 1 })
    const before = peak(run(3000), LEFT)
    run(300, { ...gear(0), onGround: 0 })
    assert.ok(peak(run(500, { ...gear(1), onGround: 1 }), LEFT) < before + 20)
  })

  it('hits the left, the right and then the nose', () => {
    const run = createRig(air)
    run(1000)
    const left = run(100, { onGround: 1, gearOnGround1: 1, contactOnGround1: 1, contactIsSkidding1: 1, contactSkidFactor1: 0.9 })
    assert.ok(peak(left, LEFT) > 120, `left ${peak(left, LEFT)}`)
    assert.ok(peak(left, RIGHT) < 40, `right ${peak(left, RIGHT)}`)
    assert.ok(peak(left, STICK) < 80, `stick ${peak(left, STICK)}`)
    assert.ok(peak(run(100, { gearOnGround2: 1, contactOnGround2: 1 }), RIGHT) > 120)
    run(1500, { contactIsSkidding1: 0 })
    const quiet = run(1500, { pitchDeg: (t) => -4 + t / 500 })
    const nose = run(500, { gearOnGround0: 1, contactOnGround0: 1 })
    assert.ok(peak(nose, STICK) > peak(quiet, STICK) + 80, `nose ${peak(nose, STICK)}`)
    assert.ok(peak(nose, LEFT) < peak(nose, STICK) / 2)
  })

  it('keeps the common pulse without wheel data and ignores a short hop', () => {
    const common = createRig({ onGround: 0, groundSpeedKnots: 130, vertSpeedFpm: -390 })
    common(500)
    const hit = common(100, { onGround: 1 })
    assert.equal(peak(hit, LEFT), peak(hit, STICK))
    assert.ok(peak(hit, LEFT) > 120)

    const run = createRig({ groundSpeedKnots: 20, gearOnGround0: 1, gearOnGround1: 1, gearOnGround2: 1 })
    run(500)
    run(200, { gearOnGround0: 0 })
    assert.ok(peak(run(500, { gearOnGround0: 1 }), STICK) < 50)
  })
})

describe('real bumps', () => {
  it('follow the runway and leave the joystick when the nose lifts', () => {
    const wheels = { gearOnGround0: 1, gearOnGround1: 1, gearOnGround2: 1 }
    const start = { groundSpeedKnots: 130, ...wheels }
    const smoothRunway = createRig({ ...start, accelBodyY: 0 })(2000)
    const run = createRig(start)
    run(1000, { accelBodyY: shake(0.08) })
    const rough = run(1000, { accelBodyY: shake(0.08) })
    assert.ok(peak(rough, STICK) > peak(smoothRunway, STICK) + 10, `${peak(rough, STICK)} ${peak(smoothRunway, STICK)}`)
    const rotated = run(1000, { gearOnGround0: 0, accelBodyY: shake(0.08) }).slice(25)
    assert.ok(peak(rotated, STICK) < peak(rough, STICK) * 0.6, `${peak(rotated, STICK)}`)
    assert.ok(peak(rotated, LEFT) > peak(rough, LEFT) * 0.9, `${peak(rotated, LEFT)} ${peak(rough, LEFT)}`)
  })

  it('turns a pothole on pavement into one full hit, not the touchdown or normal bumps', () => {
    const run = createRig({ groundSpeedKnots: 15, accelBodyY: 0 })
    run(3000)
    const hole = run(1000, { accelBodyY: (t) => (t <= 60 ? 0.6 * G : 0) }).map((m) => m[STICK])
    assert.ok(Math.max(...hole) > 240, `${Math.max(...hole)}`)
    assert.ok(hole.filter((v) => v > 90).length <= 6)
    assert.ok(peak(run(2000, { accelBodyY: shake(0.12) }), STICK) < 60)
  })

  it('shake grass harder, and only on the side of the wheels that left the pavement', () => {
    const at = (accelBodyY, types = [1, 1, 1]) => createRig({
      groundSpeedKnots: 15, totalWeightLb: 500000,
      ...Object.fromEntries(types.flatMap((type, i) => [
        [`gearOnGround${i}`, 1], [`contactOnGround${i}`, 1], [`contactSurfaceType${i}`, type],
      ])),
    })(2000, { accelBodyY })
    const smoothGrass = at(0).slice(50)
    const roughGrass = at(shake(0.7)).slice(50)
    assert.ok(peak(roughGrass, LEFT) > peak(smoothGrass, LEFT) * 1.2)
    assert.ok(peak(smoothGrass, STICK) > 205 && peak(smoothGrass, STICK) < 230)
    assert.ok(peak(roughGrass, STICK) > 250)
    const rightOnly = at(0, [4, 4, 1])
    assert.ok(peak(rightOnly, RIGHT) > peak(rightOnly, LEFT) * 3)
  })
})

describe('pushback', () => {
  it('jolts when the tug starts and stops, and ignores its acceleration spikes', () => {
    const run = createRig({ pushbackAttached: 1, accelBodyX: 0, accelBodyY: 0, accelBodyZ: 0 })
    run(500)
    const pull = run(1000, { groundSpeedKnots: (t) => t / 500 })
    assert.ok(peak(pull, STICK) > 6 && peak(pull, STICK) < 14, `pull ${peak(pull, STICK)}`)
    assert.ok(peak(run(2000).slice(50), STICK) < 0.5)
    const stop = run(1000, { groundSpeedKnots: 0, accelBodyZ: (t) => (t < 100 ? 30 : 0) })
    assert.ok(peak(stop, STICK) > 20 && peak(stop, STICK) < 35, `stop ${peak(stop, STICK)}`)
  })
})

describe('gear and flaps', () => {
  const flight = { onGround: 0, groundSpeedKnots: 180, airspeedKnots: 180 }

  it('knocks once per leg when the gear locks', () => {
    const run = createRig({ ...flight, gearNosePct: 50, gearLeftPct: 50, gearRightPct: 50 })
    const hum = peak(run(500), LEFT)
    const left = run(400, { gearLeftPct: 100 })
    assert.ok(peak(left, LEFT) > peak(left, RIGHT) + 25)
    assert.ok(peak(left, LEFT) > 3 * hum)
    const nose = run(400, { gearNosePct: 100, gearRightPct: 98 })
    assert.ok(peak(nose, STICK) > 45)
    assert.ok(peak(run(500), STICK) < 10)
  })

  it('spreads the knocks when all legs lock at once', () => {
    const run = createRig({ ...flight, gearNosePct: 50, gearLeftPct: 50, gearRightPct: 50 })
    run(500)
    const locked = run(1000, { gearNosePct: 100, gearLeftPct: 100, gearRightPct: 100 })
    const peakAt = (motor) => locked.findIndex((v) => v[motor] === peak(locked, motor)) * 20
    assert.ok(peakAt(RIGHT) - peakAt(LEFT) >= 200)
    assert.ok(peakAt(STICK) - peakAt(RIGHT) >= 200)
  })

  it('jolts at the start and the end of the flap travel, not when a flight loads', () => {
    const run = createRig({ onGround: 1, flapsLeftPct: 0 })
    assert.equal(peak(run(500), LEFT), 0)
    const moving = run(3000, { flapsLeftPct: (t) => t / 150 })
    assert.ok(peak(moving.slice(0, 40), LEFT) > 3)
    assert.ok(peak(moving, LEFT) < 8)
    assert.ok(peak(run(600), LEFT) > 20)
    assert.equal(peak(run(600, { flapsLeftPct: 100 }).slice(20), LEFT), 0)
  })

  it('shakes lightly with the speed brakes out and knocks once when they reach a position', () => {
    const run = createRig({ ...flight, speedbrakePct: 0 })
    assert.equal(peak(run(500), LEFT), 0)
    const moving = run(6000, { speedbrakePct: (t) => t / 240 }) // as slow as on the A350
    assert.ok(peak(moving, STICK) > 5 && peak(moving, STICK) < 15, `${peak(moving, STICK)}`)
    assert.ok(Math.abs(peak(moving, LEFT) / peak(moving, STICK) - 0.75) < 0.05)
    const locked = run(1000, { speedbrakePct: 25 })
    for (const motor of [LEFT, RIGHT, STICK]) assert.ok(peak(locked, motor) > 240)
    assert.ok(peak(run(3000), STICK) < 15)
    run(6000, { speedbrakePct: (t) => 25 - t / 240 })
    assert.ok(peak(run(1000, { speedbrakePct: 0 }), LEFT) > 240)
  })

  it('does not knock for small lever corrections or spoilers on the ground', () => {
    const air = createRig({ ...flight, speedbrakePct: 25 })
    air(500)
    air(1000, { speedbrakePct: (t) => 25 + t / 250 })
    assert.ok(peak(air(1000, { speedbrakePct: 29 }), LEFT) < 15)
    const landed = createRig({ ...flight, speedbrakePct: 0, onGround: 1 })
    const rolling = peak(landed(4000), LEFT)
    landed(800, { speedbrakePct: (t) => t / 8 })
    assert.ok(peak(landed(1000, { speedbrakePct: 100 }), LEFT) <= rolling)
  })

  it('ignores a flap position that trembles at rest', () => {
    const run = createRig({ onGround: 1, flapsLeftPct: 43 })
    assert.equal(peak(run(5000, { flapsLeftPct: (t) => 43 + 0.2 * Math.sin(t / 9) }), LEFT), 0)
  })
})

describe('engine shutdown and failure', () => {
  it('runs down softly on the grip of the engine that was shut down', () => {
    const run = createRig()
    run(500)
    const down = run(10000, { engCombustion2: 0, engN2_2: (t) => 60 - t / 180 })
    assert.ok(peak(down, RIGHT) > 5 && peak(down, RIGHT) < 20, `${peak(down, RIGHT)}`)
    assert.equal(peak(down, LEFT), 0)
    assert.ok(down.at(-1)[RIGHT] < 1)
  })

  it('lets the last engine run down before the APU rumble returns', () => {
    const run = createRig({ engCombustion1: 0, apuPctRpm: 100 })
    run(500)
    const down = run(6000, { engCombustion2: 0, engN2_2: (t) => 60 - t / 110 })
    assert.ok(peak(down.slice(60), LEFT) < 2, `${peak(down.slice(60), LEFT)}`)
    assert.ok(peak(run(6000, { engN2_2: 0 }), LEFT) > 25)
  })

  it('hits at once on the grip of a failed engine and fades slowly', () => {
    const run = createRig({ onGround: 0, engFailed1: 0, engFailed2: 0, engN1_1: 80, engN1_2: 80 })
    const before = peak(run(500), LEFT)
    const shake = run(12000, { engFailed1: 1 })
    assert.ok(peak(shake.slice(0, 25), LEFT) > before + 45)
    assert.ok(peak(shake, LEFT) < before + 80)
    assert.ok(peak(shake.slice(225, 275), LEFT) > before + 10)
    assert.ok(peak(shake, RIGHT) < before + 1)
    assert.ok(peak(shake.slice(-50), LEFT) < before + 1)
  })

  it('lets the shake of a burning engine creep in and out', () => {
    const run = createRig({ onGround: 0, engOnFire2: 0, engN1_1: 80, engN1_2: 80 })
    const before = peak(run(500), RIGHT)
    const shake = run(68000, { engOnFire2: 1 })
    const between = (from, to) => peak(shake.slice(from * 50, to * 50), RIGHT) - before
    assert.ok(between(0, 1.2) > 3 && between(0, 1.2) < 7, `tremble ${between(0, 1.2)}`)
    assert.ok(between(1.5, 4.9) < 0.5)
    for (const at of [5, 7.5]) assert.ok(between(at, at + 0.4) > 25 && between(at, at + 0.4) < 45)
    for (const at of [20.2, 27.8, 34.5]) assert.ok(between(at, at + 0.4) > 110)
    assert.ok(between(30, 31) > 100 && between(33.6, 34.4) < 45) // comes and goes
    assert.ok(between(40, 42) > 45 && between(40, 42) < 75)
    assert.ok(peak(shake.slice(-50), RIGHT) < before + 1)
    assert.ok(peak(shake, LEFT) < before + 1)
  })
})

describe('fires on the iniBuilds A350', () => {
  // As recorded: ENG ON FIRE stays 0, the fire button stops the engine, then the fire goes out.
  const parked = { engOnFire1: 0, engOnFire2: 0, engOnFireIni1: 0, engOnFireIni2: 0 }

  it('shakes the grip of the burning engine like ENG ON FIRE does', () => {
    const own = createRig(parked)
    const standard = createRig(parked)
    own(500)
    standard(500)
    assert.deepEqual(own(45000, { engOnFireIni2: 1 }), standard(45000, { engOnFire2: 1 }))
  })

  it('fades once the fire button has stopped the engine, and stays silent afterwards', () => {
    const run = createRig(parked)
    const before = peak(run(500), RIGHT)
    assert.ok(peak(run(31000, { engOnFireIni2: 1 }), RIGHT) > before + 90)
    run(8000, { engCombustion2: 0, engN1_2: 2, engN2_2: 2 })
    assert.ok(peak(run(30000), RIGHT) < before + 1)
    assert.ok(peak(run(2000, { engOnFireIni2: 0 }), RIGHT) < before + 1)
  })

  it('takes a fire that is on in the first value to arrive as already burning', () => {
    const run = createRig({ engOnFire1: 0, engOnFire2: 0, engOnFireIni1: null, engOnFireIni2: null })
    const before = peak(run(2000), RIGHT)
    assert.ok(peak(run(31000, { engOnFireIni2: 1 }), RIGHT) < before + 1)
    run(2000, { engOnFireIni2: 0 })
    assert.ok(peak(run(31000, { engOnFireIni2: 1 }), RIGHT) > before + 90)
  })

  it('is one thud on all grips in the wheel well, and a light one in the APU', () => {
    for (const [sensor, from, to] of [['gearBayOnFireIni', 90, 130], ['apuOnFireIni', 25, 45]]) {
      const run = createRig({ [sensor]: 0 })
      const before = run(1000)
      const thud = run(1000, { [sensor]: 1 })
      const after = run(10000)
      for (const motor of [STICK, LEFT, RIGHT]) {
        const level = peak(thud, motor) - peak(before, motor)
        assert.ok(level > from && level < to, `${sensor} ${motor} ${level}`)
        assert.ok(peak(after, motor) <= peak(before, motor) + 1, `${sensor} ${motor} stays`)
      }
    }
  })

  it('stays silent if the fire was already burning when first seen', () => {
    const calm = createRig()(2000)
    const burning = createRig({ gearBayOnFireIni: 1, apuOnFireIni: 1 })(2000)
    for (const motor of [STICK, LEFT, RIGHT]) assert.ok(peak(burning, motor) <= peak(calm, motor))
  })
})

describe('overspeed', () => {
  const cruise = { onGround: 0, groundSpeedKnots: 480, airspeedKnots: 480, engN1_1: 85, engN1_2: 85 }

  it('builds up softly, strongest on the joystick, and fades when the speed is back', () => {
    const run = createRig(cruise)
    const calm = peak(run(2000), STICK)
    const shaking = run(12000, { overspeedWarning: 1 })
    const between = (from, to) => peak(shaking.slice(from * 50, to * 50), STICK) - calm
    assert.ok(between(0, 0.2) < 5, `start ${between(0, 0.2)}`)
    assert.ok(between(1, 3) > 25 && between(1, 3) < 60, `early ${between(1, 3)}`)
    assert.ok(between(9, 12) > 65 && between(9, 12) < 95, `late ${between(9, 12)}`)
    assert.ok(peak(shaking, LEFT) < peak(shaking, STICK))
    run(3000, { overspeedWarning: 0 })
    assert.ok(peak(run(2000), STICK) <= calm + 1)
  })

  it('ignores a flicker of the warning and stays silent on the ground', () => {
    const run = createRig(cruise)
    const calm = peak(run(2000), STICK)
    const flicker = [...run(200, { overspeedWarning: 1 }), ...run(3000, { overspeedWarning: 0 })]
    assert.ok(peak(flicker, STICK) <= calm + 5)
    const parked = createRig({ overspeedWarning: 1, speedLimitKnots: 200, indicatedAirspeedKnots: 210 })(3000)
    assert.ok(peak(parked, STICK) <= peak(createRig()(3000), STICK))
  })
})

describe('speed limit of the iniBuilds A350', () => {
  const at = (speed, limit) => {
    const run = createRig({
      onGround: 0, groundSpeedKnots: 300, airspeedKnots: 300,
      indicatedAirspeedKnots: speed, speedLimitKnots: limit,
    })
    return [run, peak(run(6000), STICK)]
  }

  it('shakes above the limit, also when flaps or gear lower it', () => {
    const [, below] = at(343, 340)
    const [run, above] = at(346, 340)
    assert.ok(above > below + 30, `${above} over ${below}`)
    run(3000, { indicatedAirspeedKnots: 339 })
    assert.ok(peak(run(2000), STICK) <= below + 1)
    assert.ok(peak(run(6000, { indicatedAirspeedKnots: 230, speedLimitKnots: 200 }), STICK) > below + 30)
  })

  it('does not remember an overspeed from the take-off roll', () => {
    const climbAfter = (rollSpeed) => {
      const run = createRig({ groundSpeedKnots: 170, airspeedKnots: 170, speedLimitKnots: 200 })
      run(1000, { indicatedAirspeedKnots: rollSpeed })
      // 2 kt over is within the margin, so nothing may start in the air either.
      return run(9000, { onGround: 0, indicatedAirspeedKnots: 202 })
    }
    assert.deepEqual(climbAfter(206), climbAfter(190))
  })

  it('ignores a limit that is missing or not set yet', () => {
    const [, known] = at(250, 340)
    for (const limit of [null, 0]) assert.ok(at(250, limit)[1] <= known)
  })
})

describe('rough air', () => {
  it('is felt in level flight only', () => {
    const flight = { onGround: 0, groundSpeedKnots: 150, airspeedKnots: 150 }
    const calm = createRig({ ...flight, accelBodyY: 0 })(5000)
    const run = createRig(flight)
    assert.ok(peak(run(5000, { accelBodyY: shake(0.12) }), STICK) > peak(calm, STICK) + 10)
    assert.ok(peak(run(1000, { gForce: 2, accelBodyY: shake(0.12) }), STICK) <= peak(calm, STICK) + 1)
  })
})

describe('optional SimVars', () => {
  it('all start as unavailable', () => {
    const state = createInitialFlightState()
    for (const [, , key] of OPTIONAL_FLOAT_VARS) assert.equal(state[key], null, key)
  })
})
