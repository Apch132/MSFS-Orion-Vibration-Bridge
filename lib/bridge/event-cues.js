/**
 * Cues that follow single wheels, engines or gear legs, modelled on a recorded A350 flight.
 *
 * Each cue is { effect, joystick, left, right } or { effect, joystick, engines }, with
 * factors 0..1 that are scaled by the named effect slider. Aircraft that do not report
 * the SimVars behind a cue simply do not get it.
 */

'use strict'

const { safeNumber } = require('../vibration-core')
const { clampFactor, smooth, swell, slew, waves } = require('./cue-shapes')

const FTPS2_PER_G = 32.174

/** Shorter hops of a wheel are bumps, not a touchdown. */
const WHEEL_AIRBORNE_MS = 500
const WHEEL_GAIN_MS = 200
/** A wheel reported down this long before the aircraft as a whole still belongs to the landing. */
const WHEEL_LEAD_MS = 1000
/** What is left of the roll on a grip whose own wheel is in the air. */
const WHEEL_UP_GAIN = 0.3
const TOUCH_RISE_MS = 40
const TOUCH_FALL_MS = 460
/** Full strength at an ordinary landing of about 360 ft/min; a very soft one is still felt. */
const TOUCH_BASE = 0.4
const TOUCH_JOYSTICK_SHARE = 0.25
const NOSE_TOUCH_BASE = 0.6
const NOSE_TOUCH_FULL_DEG_S = 4
const NOSE_TOUCH_THROTTLE_SHARE = 0.2
const PITCH_FILTER_MS = 300

/** Lever angles between the detents CLB 25, FLX/MCT 35 and TOGA 45. */
const FLEX_FROM_DEG = 33.5
const TOGA_FROM_DEG = 43
/** With the take-off thrust slider at 20 %: 10 % and 20 % of full strength. */
const FLEX_FACTOR = 0.5
const TOGA_FACTOR = 1
const THRUST_RAMP_MS = 1500

/** Real bumps: what is left of the vertical acceleration after a slow filter. */
const BUMP_FILTER_MS = 250
const BUMP_RELEASE_MS = 150
const RUNWAY_FROM_KT = 40
const RUNWAY_FULL_KT = 50
const RUNWAY_FROM_G = 0.015
const RUNWAY_FULL_G = 0.12
const RUNWAY_FACTOR = 0.5
/** Soft ground: a steady level, and all the way up on every real bump. */
const SOFT_JOYSTICK_GAIN = 0.85
const SOFT_THROTTLE_GAIN = 0.65
/** Throttle grips of aircraft that report no acceleration, so without real bumps. */
const SOFT_THROTTLE_STEADY_GAIN = 0.8
/** Right after a hit the level drops for a moment, so that the next one stands out. */
const SOFT_DIP_GAIN = 0.55

/** Single hits, on soft ground or from a pothole: well above the bumps of a normal runway. */
const HIT_FROM_G = 0.25
const HIT_FULL_G = 0.5
const HIT_MS = 100
const HIT_DIP_MS = 80
const HIT_INTERVAL_MS = 250
const POTHOLE_MIN_KT = 5
const POTHOLE_AFTER_LANDING_MS = 1500

const AIR_FROM_G = 0.02
const AIR_FULL_G = 0.32
const AIR_FACTOR = 0.17
const AIR_THROTTLE_SHARE = 0.6
const AIR_AFTER_LIFTOFF_MS = 2000

/** How far long shakes drop in their quieter moments; the peaks stay as tuned. */
const WAVE_DEPTH = 0.4
/** Keeps the waves of two engines apart. */
const WAVE_ENGINE_OFFSET_MS = 1700

const REVERSE_IDLE_N1 = 20
const REVERSE_FULL_N1 = 45
const REVERSE_IDLE_SHARE = 0.3
const REVERSE_SLOW_KT = 30
const REVERSE_FAST_KT = 80
const REVERSE_SLOW_SHARE = 0.4
const REVERSE_JOYSTICK_SHARE = 0.4

const TOW_MOVING_KT = 0.3
const TOW_STOPPED_KT = 0.15
const TOW_START_FACTOR = 0.1
const TOW_STOP_FACTOR = 0.25
/** As faint as taxiing on asphalt: a quarter of the weakest HID step. */
const TOW_HUM_FACTOR = 0.0025
const TOW_THROTTLE_SHARE = 0.5
const TOW_START_RISE_MS = 300
const TOW_START_FALL_MS = 700
const TOW_STOP_RISE_MS = 150
const TOW_STOP_FALL_MS = 500

/** The knocks carry the effect; travel and drag only hum faintly (GEAR_HUM_GAIN). */
const GEAR_DOWN_LOCK_FACTOR = 1
const GEAR_UP_LOCK_FACTOR = 0.9
const GEAR_OTHER_SHARE = 0.4
/** The A350 reports all legs locked at once; spread them so each knock is felt. */
const GEAR_LOCK_GAP_MS = 250
const LOCK_RISE_MS = 40
const LOCK_FALL_MS = 260

const FLAPS_WINDOW_MS = 500
const FLAPS_START_PCT = 1
const FLAPS_STOP_PCT = 0.7
const FLAPS_HUM_MS = 200
/** A bigger step in one tick is a loaded flight, not a moving flap. */
const FLAPS_MAX_STEP_PCT = 10
const FLAPS_START_FACTOR = 0.12
const FLAPS_STOP_FACTOR = 0.8
const FLAPS_HUM_FACTOR = 0.006
const FLAPS_JOYSTICK_SHARE = 0.5

const SPEED_BRAKE_SHAKE_FACTOR = 0.25
const SPEED_BRAKE_THROTTLE_SHARE = 0.75
const SPEED_BRAKE_LOCK_FACTOR = 1
/** The A350 moves the lever by only 3 to 4 % per second, and it is perfectly still at rest. */
const SPEED_BRAKE_WINDOW_MS = 250
const SPEED_BRAKE_START_PCT = 0.3
const SPEED_BRAKE_STOP_PCT = 0.1
/** Smaller corrections of the lever do not count as reaching a new position. */
const SPEED_BRAKE_MIN_TRAVEL_PCT = 8

const SHUTDOWN_FROM_N2 = 20
const SHUTDOWN_FACTOR = 0.35
const SHUTDOWN_RISE_MS = 800
const SHUTDOWN_STOPPED_N2 = 3
const APU_RETURN_MS = 5000
const ENGINE_JOYSTICK_SHARE = 0.5

const FAILURE_FACTOR = 0.28
/**
 * A fire announces itself: a brief tremble, silence, two light knocks with a tremble after
 * each, then a shake that comes and goes, stronger each time. [ms since the start, factor]
 */
const FIRE_CURVE = [
  [0, 0], [200, 0.02], [1000, 0.02], [1200, 0], [5300, 0],
  [5500, 0.02], [7000, 0.02], [7200, 0], [7800, 0],
  [8000, 0.02], [9500, 0.02], [13000, 0.1], [14500, 0], [15500, 0],
  [17500, 0.15], [19000, 0.05], [19700, 0], [20800, 0],
  [22500, 0.2], [24000, 0.1], [26000, 0.3], [27300, 0], [28500, 0],
  [30000, 0.5], [31000, 0.5], [32500, 0.2], [34000, 0.1], [35200, 0.1],
  [37000, 0.35], [38500, 0.2], [40000, FAILURE_FACTOR], [42000, FAILURE_FACTOR],
]
const FIRE_PEAK_END_MS = FIRE_CURVE.at(-1)[0]
const FIRE_FALL_MS = 25000
/** [ms since the start, factor]; the later ones fall into the quiet moments. */
const FIRE_KNOCKS = [[5000, 0.15], [7500, 0.15], [20200, 0.5], [27800, 0.5], [34500, 0.5]]
/** A failure hits at once and fades slowly; a fire comes in waves. Shapes return 0..1 factors. */
const FAILURE_SHAPES = [
  { sensors: ['engFailed'], key: 'failure', shape: failureSwell },
  { sensors: ['engOnFire', 'engOnFireIni'], key: 'fire', shape: fireSwell },
]
const FAILURE_STOPPED_N1 = 5
/** Fade when it ends early, because the engine stops or the fire is out. */
const FAILURE_END_MS = 5000
const FAILURE_JOYSTICK_SHARE = 0.35

/** Overspeed: the airframe starts to shake softly and builds up while the warning stays on. */
const OVERSPEED_START_FACTOR = 0.18
const OVERSPEED_FULL_FACTOR = 0.35
const OVERSPEED_RISE_MS = 1500
const OVERSPEED_BUILD_MS = 10000
const OVERSPEED_FALL_MS = 2500
const OVERSPEED_THROTTLE_SHARE = 0.6
/** Airbus warns 4 kt above the limit. Much lower limits are not set yet. */
const OVERSPEED_MARGIN_KT = 4
const SPEED_LIMIT_MIN_KT = 100

/** Fires away from the engines: one dull thud as they break out. The APU sits far back in the tail. */
const AIRFRAME_FIRES = [
  { sensor: 'apuOnFireIni', factor: 0.15 },
  { sensor: 'gearBayOnFireIni', factor: 0.5 },
]
const FIRE_THUD_RISE_MS = 120
const FIRE_THUD_FALL_MS = 800

const isOn = (value) => safeNumber(value) > 0.5
const anyOn = (state, sensors, n) => sensors.some((sensor) => isOn(state[`${sensor}${n}`]))

/** Uneven beat of two unrelated rhythms, so that it does not feel like a motor. */
const unevenBeat = (nowMs) => 0.65 + 0.25 * Math.sin(nowMs / 27) + 0.1 * Math.sin(nowMs / 71)

/** Failure shake: hits at full strength, then fades in waves. */
function failureSwell(nowMs, startedAt) {
  const depth = WAVE_DEPTH * clampFactor((nowMs - safeNumber(startedAt)) / 2000)
  return FAILURE_FACTOR * swell(nowMs, startedAt, 150, 10000) * waves(nowMs, depth)
}

/** Fire shake: follows FIRE_CURVE, then fades softly. */
function fireSwell(nowMs, startedAt) {
  const age = startedAt == null ? Infinity : nowMs - startedAt
  const next = FIRE_CURVE.findIndex(([at]) => age < at)
  if (next < 1) return FAILURE_FACTOR * swell(nowMs, startedAt, FIRE_PEAK_END_MS, FIRE_FALL_MS)
  const [fromMs, from] = FIRE_CURVE[next - 1]
  const [toMs, to] = FIRE_CURVE[next]
  return from + (to - from) * ((age - fromMs) / (toMs - fromMs))
}

/** Follows the three landing gear legs: 0 centre, 1 left, 2 right (GEAR IS ON GROUND). */
function updateWheels(ground, { nowMs, dtMs, state, isHelo }) {
  const wheels = ground.wheels || (ground.wheels = [{}, {}, {}])
  let known = !isHelo
  wheels.forEach((wheel, i) => {
    const raw = state[`gearOnGround${i}`]
    if (raw == null) {
      known = false
      return
    }
    const down = isOn(raw)
    if (wheel.down == null) {
      wheel.gain = down ? 1 : 0
      wheel.leftAt = nowMs
    } else if (down && !wheel.down) {
      wheel.downAt = nowMs
      if (nowMs - wheel.leftAt >= WHEEL_AIRBORNE_MS) wheel.hitAt = nowMs
    } else if (!down && wheel.down) {
      wheel.leftAt = nowMs
    }
    wheel.down = down
    wheel.gain = slew(wheel.gain, down, dtMs, WHEEL_GAIN_MS, WHEEL_GAIN_MS)
    // Some aircraft may never set these flags; they keep the common touchdown pulse.
    if (down) ground.wheelsSeen = true
  })
  return known && Boolean(ground.wheelsSeen)
}

/**
 * True if a wheel came down with the last touchdown of the whole aircraft. Flags that stay
 * up or down through a landing say nothing about it; the common pulse is used then.
 */
function wheelsFollowTouchdown(ground, touchdown) {
  return ground.wheels.some((wheel) => wheel.downAt >= touchdown.startTime - WHEEL_LEAD_MS)
}

/** One pulse per wheel: main gear on its throttle grip, nose wheel on the joystick. */
function touchdownCue(ground, { nowMs, dtMs, state, touchdown }) {
  const [nose, left, right] = ground.wheels
  const pitch = safeNumber(state.pitchDeg)
  if (ground.slowPitch == null) ground.slowPitch = pitch
  ground.slowPitch += (pitch - ground.slowPitch) * Math.min(1, dtMs / PITCH_FILTER_MS)
  if (!nose.down) {
    ground.nosePitchRate = Math.abs(pitch - ground.slowPitch) / (PITCH_FILTER_MS / 1000)
  }
  const pulse = (wheel) => swell(nowMs, wheel.hitAt, TOUCH_RISE_MS, TOUCH_FALL_MS)
  const strength = (wheel) => clampFactor(TOUCH_BASE + (
    touchdown.startTime >= wheel.leftAt
      ? touchdown.startIntensity
      : clampFactor(Math.abs(safeNumber(touchdown.lastAirborneVertSpeedFpm)) / 600)
  ))
  const l = pulse(left) * strength(left)
  const r = pulse(right) * strength(right)
  const n = pulse(nose)
    * clampFactor(NOSE_TOUCH_BASE + safeNumber(ground.nosePitchRate) / NOSE_TOUCH_FULL_DEG_S)
  return {
    effect: 'touchdown',
    joystick: Math.max(n, Math.max(l, r) * TOUCH_JOYSTICK_SHARE),
    left: Math.max(l, n * NOSE_TOUCH_THROTTLE_SHARE),
    right: Math.max(r, n * NOSE_TOUCH_THROTTLE_SHARE),
  }
}

/** Strength of real vertical bumps in g, or null when the aircraft reports no acceleration. */
function updateRealBumps(ground, { dtMs, state }) {
  if (state.accelBodyY == null || !Number.isFinite(Number(state.accelBodyY))) {
    ground.slowAccelG = null
    ground.bumpG = 0
    return null
  }
  const g = Number(state.accelBodyY) / FTPS2_PER_G
  if (ground.slowAccelG == null) ground.slowAccelG = g
  ground.slowAccelG += (g - ground.slowAccelG) * Math.min(1, dtMs / BUMP_FILTER_MS)
  ground.bumpG = Math.max(
    Math.abs(g - ground.slowAccelG),
    safeNumber(ground.bumpG) * Math.max(0, 1 - dtMs / BUMP_RELEASE_MS),
  )
  return ground.bumpG
}

/** Turns strong bumps into separate hits: { level 0..1 while it lasts, dip right after it }. */
function updateHits(ground, { nowMs }, bumpG) {
  const g = safeNumber(bumpG)
  const strength = g >= HIT_FROM_G
    ? 0.4 + 0.6 * clampFactor((g - HIT_FROM_G) / (HIT_FULL_G - HIT_FROM_G))
    : 0
  if (strength > 0 && (ground.knockAt == null || nowMs - ground.knockAt >= HIT_INTERVAL_MS)) {
    ground.knockAt = nowMs
    ground.knock = 0
  }
  const age = ground.knockAt == null ? Infinity : nowMs - ground.knockAt
  if (age < HIT_MS) ground.knock = Math.max(safeNumber(ground.knock), strength)
  return { level: age < HIT_MS ? ground.knock : 0, dip: age >= HIT_MS && age < HIT_MS + HIT_DIP_MS }
}

/** How much of the soft ground shake a grip gets, with hits on top of its steady share. */
function softShare(steady, hits) {
  if (hits.dip) return steady * SOFT_DIP_GAIN
  return steady + (1 - steady) * hits.level
}

/** Reverse thrust per engine, from the reverser position, N1 and ground speed. */
function reverseFactors({ nowMs, state, onGround, groundSpeedKnots, isJet }) {
  return [1, 2, 3, 4].map((n) => {
    if (!onGround || !isJet || !isOn(state[`engCombustion${n}`])) return 0
    const open = clampFactor(safeNumber(state[`engReverseNozzle${n}`]) / 100)
    const power = clampFactor(
      (safeNumber(state[`engN1_${n}`]) - REVERSE_IDLE_N1) / (REVERSE_FULL_N1 - REVERSE_IDLE_N1),
    )
    const speed = clampFactor(
      (groundSpeedKnots - REVERSE_SLOW_KT) / (REVERSE_FAST_KT - REVERSE_SLOW_KT),
    )
    return open
      * (REVERSE_IDLE_SHARE + (1 - REVERSE_IDLE_SHARE) * power)
      * (REVERSE_SLOW_SHARE + (1 - REVERSE_SLOW_SHARE) * speed)
      * waves(nowMs, WAVE_DEPTH, n * WAVE_ENGINE_OFFSET_MS)
  })
}

/** The tug takes up the slack, pushes with a faint hum and stops with a small jolt. */
function pushbackCue(ground, { nowMs, state, onGround, groundSpeedKnots }) {
  const attached = onGround && isOn(state.pushbackAttached)
  if (!attached) {
    ground.towMoving = null
  } else if (ground.towMoving == null) {
    ground.towMoving = groundSpeedKnots > TOW_MOVING_KT
  } else if (!ground.towMoving && groundSpeedKnots > TOW_MOVING_KT) {
    ground.towMoving = true
    ground.towStartAt = nowMs
  } else if (ground.towMoving && groundSpeedKnots < TOW_STOPPED_KT) {
    ground.towMoving = false
    ground.towStopAt = nowMs
  }
  const joystick = Math.max(
    TOW_START_FACTOR * swell(nowMs, ground.towStartAt, TOW_START_RISE_MS, TOW_START_FALL_MS),
    TOW_STOP_FACTOR * swell(nowMs, ground.towStopAt, TOW_STOP_RISE_MS, TOW_STOP_FALL_MS),
    attached ? TOW_HUM_FACTOR * clampFactor(groundSpeedKnots / 2) : 0,
  )
  const throttle = joystick * TOW_THROTTLE_SHARE
  return { effect: 'braking', joystick, left: throttle, right: throttle }
}

/** One knock per gear leg as it locks up or down. */
function gearLockCue(ground, { nowMs, state }) {
  const legs = ground.gearLegs || (ground.gearLegs = [{}, {}, {}])
  const [left, right, nose] = ['gearLeftPct', 'gearRightPct', 'gearNosePct'].map((key, i) => {
    const leg = legs[i]
    const pct = safeNumber(state[key])
    if (pct > 3 && pct < 97) {
      leg.moving = true
    } else if (leg.moving && (pct >= 99 || pct <= 1)) {
      leg.moving = false
      leg.lockedAt = Math.max(nowMs, safeNumber(ground.gearLockAt) + GEAR_LOCK_GAP_MS)
      ground.gearLockAt = leg.lockedAt
      leg.factor = pct >= 99 ? GEAR_DOWN_LOCK_FACTOR : GEAR_UP_LOCK_FACTOR
    }
    return safeNumber(leg.factor) * swell(nowMs, leg.lockedAt, LOCK_RISE_MS, LOCK_FALL_MS)
  })
  const other = Math.max(nose, left, right) * GEAR_OTHER_SHARE
  return {
    effect: 'gear',
    joystick: Math.max(nose, other),
    left: Math.max(left, other),
    right: Math.max(right, other),
  }
}

/** Flaps: a light jolt when they start to move, a clearer one when they reach the detent. */
function flapsCue(ground, { nowMs, dtMs, state }) {
  const pct = safeNumber(state.flapsLeftPct)
  let samples = ground.flapsSamples || []
  const last = samples.at(-1)
  if (last && Math.abs(pct - last.pct) > FLAPS_MAX_STEP_PCT) {
    samples = []
    ground.flapsMoving = false
  }
  // Net travel over a window: some aircraft report a value that trembles at rest.
  samples = samples.filter((sample) => nowMs - sample.at <= FLAPS_WINDOW_MS)
  samples.push({ at: nowMs, pct })
  ground.flapsSamples = samples
  const travel = Math.abs(pct - samples[0].pct)
  if (!ground.flapsMoving && travel >= FLAPS_START_PCT) {
    ground.flapsMoving = true
    ground.flapsStartAt = nowMs
  } else if (ground.flapsMoving && travel < FLAPS_STOP_PCT) {
    ground.flapsMoving = false
    ground.flapsStopAt = nowMs
  }
  ground.flapsHum = slew(ground.flapsHum, ground.flapsMoving, dtMs, FLAPS_HUM_MS, FLAPS_HUM_MS)
  const throttle = Math.max(
    FLAPS_START_FACTOR * swell(nowMs, ground.flapsStartAt, LOCK_RISE_MS, LOCK_FALL_MS),
    FLAPS_STOP_FACTOR * swell(nowMs, ground.flapsStopAt, LOCK_RISE_MS, LOCK_FALL_MS),
    FLAPS_HUM_FACTOR * smooth(ground.flapsHum),
  )
  return {
    effect: 'flaps', joystick: throttle * FLAPS_JOYSTICK_SHARE, left: throttle, right: throttle,
  }
}

/** Speed brakes in flight: a light shake while they are out, a full knock when they reach a position. */
function speedBrakeCue(ground, { nowMs, state, onGround, isJet }) {
  const effect = 'speedBrake'
  if (onGround || !isJet) {
    ground.speedBrake = null
    return { effect, joystick: 0, left: 0, right: 0 }
  }
  const pct = safeNumber(state.speedbrakePct)
  const brake = ground.speedBrake || (ground.speedBrake = { samples: [], restPct: pct })
  brake.samples = brake.samples.filter((sample) => nowMs - sample.at <= SPEED_BRAKE_WINDOW_MS)
  brake.samples.push({ at: nowMs, pct })
  const travel = Math.abs(pct - brake.samples[0].pct)
  if (!brake.moving && travel >= SPEED_BRAKE_START_PCT) {
    brake.moving = true
  } else if (brake.moving && travel < SPEED_BRAKE_STOP_PCT) {
    brake.moving = false
    if (Math.abs(pct - brake.restPct) >= SPEED_BRAKE_MIN_TRAVEL_PCT) brake.lockedAt = nowMs
    brake.restPct = pct
  }
  const shake = pct > 5
    ? SPEED_BRAKE_SHAKE_FACTOR * clampFactor(pct / 100)
      * clampFactor(safeNumber(state.airspeedKnots) / 300)
      * waves(nowMs, WAVE_DEPTH)
    : 0
  const knock = SPEED_BRAKE_LOCK_FACTOR * swell(nowMs, brake.lockedAt, LOCK_RISE_MS, LOCK_FALL_MS)
  const throttle = Math.max(shake * SPEED_BRAKE_THROTTLE_SHARE, knock)
  return { effect, joystick: Math.max(shake, knock), left: throttle, right: throttle }
}

/** Engine run-down after a shutdown on the ground, and shaking after a failure or fire. */
function engineCues(ground, { nowMs, dtMs, state, onGround, isJet }) {
  const engines = ground.engines || (ground.engines = [{}, {}, {}, {}])
  const shutdown = []
  const failure = []
  let runningDown = false
  engines.forEach((engine, i) => {
    const n = i + 1
    const lit = isOn(state[`engCombustion${n}`])
    const n2 = safeNumber(state[`engN2_${n}`])
    const failed = FAILURE_SHAPES.some(({ sensors }) => anyOn(state, sensors, n))

    if (lit || failed || !onGround || !isJet) engine.runDownN2 = null
    else if (engine.lit && n2 > SHUTDOWN_FROM_N2) engine.runDownN2 = n2
    engine.lit = lit
    const running = engine.runDownN2 != null
    if (running) engine.runDown = clampFactor(n2 / engine.runDownN2) ** 1.5
    if (running && n2 > SHUTDOWN_STOPPED_N2) runningDown = true
    engine.runDownLevel = slew(engine.runDownLevel, running, dtMs, SHUTDOWN_RISE_MS, SHUTDOWN_RISE_MS)
    shutdown.push(SHUTDOWN_FACTOR * smooth(engine.runDownLevel) * safeNumber(engine.runDown))

    const shakes = FAILURE_SHAPES.map(({ sensors, key, shape }) => {
      if (!anyOn(state, sensors, n)) engine[key] = null
      // Already on in the first value of its SimVar, which may come late: the shake is over.
      else if (engine[key] == null) {
        const isNew = sensors.some((sensor) => isOn(state[`${sensor}${n}`]) && engine.seenOff?.[sensor])
        engine[key] = isNew ? nowMs : -Infinity
      }
      return shape(nowMs, engine[key])
    })
    engine.seenOff = Object.fromEntries(FAILURE_SHAPES.flatMap(({ sensors }) => sensors).map(
      (sensor) => [sensor, state[`${sensor}${n}`] != null && !isOn(state[`${sensor}${n}`])],
    ))
    const turning = safeNumber(state[`engN1_${n}`]) > FAILURE_STOPPED_N1
    engine.failLevel = slew(engine.failLevel, failed && turning, dtMs, 100, FAILURE_END_MS)
    if (failed) engine.failStrength = Math.max(...shakes)
    const beat = unevenBeat(nowMs)
    const knock = engine.fire == null || !turning ? 0 : Math.max(...FIRE_KNOCKS.map(
      ([delay, factor]) => factor * swell(nowMs, engine.fire + delay, LOCK_RISE_MS, LOCK_FALL_MS),
    ))
    failure.push(Math.max(
      engine.failLevel * safeNumber(engine.failStrength) * beat,
      knock,
    ))
  })
  ground.apuDuck = slew(ground.apuDuck, runningDown, dtMs, SHUTDOWN_RISE_MS, APU_RETURN_MS)
  return [
    { effect: 'engine', engines: shutdown, joystick: Math.max(...shutdown) * ENGINE_JOYSTICK_SHARE },
    { effect: 'gForce', engines: failure, joystick: Math.max(...failure) * FAILURE_JOYSTICK_SHARE },
  ]
}

/** Airframe shake while the aircraft flies faster than allowed. */
function overspeedCue(ground, { nowMs, dtMs, state, onGround, isHelo }) {
  const limit = safeNumber(state.speedLimitKnots)
  const excess = limit >= SPEED_LIMIT_MIN_KT
    ? safeNumber(state.indicatedAirspeedKnots) - limit
    : -Infinity
  // Once over in flight, it lasts until the speed is back below the limit itself.
  ground.overLimit = !onGround && excess > (ground.overLimit ? 0 : OVERSPEED_MARGIN_KT)
  const tooFast = !onGround && !isHelo && (isOn(state.overspeedWarning) || ground.overLimit)
  ground.overspeed = slew(ground.overspeed, tooFast, dtMs, OVERSPEED_RISE_MS, OVERSPEED_FALL_MS)
  ground.overspeedBuild = slew(
    ground.overspeedBuild, tooFast, dtMs, OVERSPEED_BUILD_MS, OVERSPEED_FALL_MS,
  )
  const factor = OVERSPEED_START_FACTOR
    + (OVERSPEED_FULL_FACTOR - OVERSPEED_START_FACTOR) * smooth(ground.overspeedBuild)
  const joystick = factor * smooth(ground.overspeed) * waves(nowMs, WAVE_DEPTH) * unevenBeat(nowMs)
  const throttle = joystick * OVERSPEED_THROTTLE_SHARE
  return { effect: 'gForce', joystick, left: throttle, right: throttle }
}

/** A fire in the APU or the wheel well, felt once on all grips. */
function airframeFireCue(ground, { nowMs, state }) {
  const fires = ground.airframeFires || (ground.airframeFires = AIRFRAME_FIRES.map(() => ({})))
  const level = Math.max(...AIRFRAME_FIRES.map(({ sensor, factor }, i) => {
    const fire = fires[i]
    const burning = state[sensor] == null ? null : isOn(state[sensor])
    // Already burning when first seen: that moment has passed.
    if (burning && fire.burning === false) fire.startedAt = nowMs
    fire.burning = burning
    return factor * swell(nowMs, fire.startedAt, FIRE_THUD_RISE_MS, FIRE_THUD_FALL_MS)
  }))
  return { effect: 'gForce', joystick: level, left: level, right: level }
}

/** Light steady hum per engine while its lever is in the FLX/MCT or TOGA detent. */
function takeoffThrust(ground, { dtMs, state, isJet }) {
  const levels = ground.takeoffThrust || (ground.takeoffThrust = [0, 0, 0, 0])
  levels.forEach((level, i) => {
    const angle = safeNumber(state[`thrustLeverAngle${i + 1}`])
    const target = !isJet || angle < FLEX_FROM_DEG ? 0
      : angle < TOGA_FROM_DEG ? FLEX_FACTOR : TOGA_FACTOR
    const step = (TOGA_FACTOR * dtMs) / THRUST_RAMP_MS
    levels[i] = level < target ? Math.min(target, level + step) : Math.max(target, level - step)
  })
  return [...levels]
}

/** Rough air, from quick changes of the vertical acceleration while the load stays near 1 g. */
function roughAirCue(ground, { nowMs, state, onGround, isHelo }, bumpG) {
  if (onGround || isHelo) {
    ground.airborneSince = null
    return { effect: 'gForce', joystick: 0, left: 0, right: 0 }
  }
  if (ground.airborneSince == null) ground.airborneSince = nowMs
  const settled = nowMs - ground.airborneSince >= AIR_AFTER_LIFTOFF_MS
  // Steep manoeuvres are the pilot's doing.
  const calm = clampFactor(1 - (Math.abs(safeNumber(state.gForce, 1) - 1) - 0.3) / 0.4)
  const joystick = settled
    ? AIR_FACTOR * calm * clampFactor((safeNumber(bumpG) - AIR_FROM_G) / (AIR_FULL_G - AIR_FROM_G))
    : 0
  const throttle = joystick * AIR_THROTTLE_SHARE
  return { effect: 'gForce', joystick, left: throttle, right: throttle }
}

/**
 * Advances all cues of this file once per haptic tick.
 * wheelTouchdown tells that the common touchdown pulse is replaced by one per wheel.
 */
function updateEventCues(ground, args) {
  const { nowMs, onGround, groundSpeedKnots, paved } = args
  const wheelsKnown = updateWheels(ground, args)
  const touch = touchdownCue(ground, args)
  const bumpG = updateRealBumps(ground, args)
  // All wheels up while the aircraft is on the ground: the flags are wrong, keep the full roll.
  const wheelsLifted = wheelsKnown && !(onGround && ground.wheels.every((wheel) => !wheel.down))
  const [nose, left, right] = ground.wheels.map((wheel) => (
    wheelsLifted ? WHEEL_UP_GAIN + (1 - WHEEL_UP_GAIN) * wheel.gain : 1
  ))
  const wheelGain = { joystick: nose, left, right }

  const runway = onGround
    ? RUNWAY_FACTOR
      * clampFactor((groundSpeedKnots - RUNWAY_FROM_KT) / (RUNWAY_FULL_KT - RUNWAY_FROM_KT))
      * clampFactor((safeNumber(bumpG) - RUNWAY_FROM_G) / (RUNWAY_FULL_G - RUNWAY_FROM_G))
    : 0
  const reverse = reverseFactors(args)
  const hits = updateHits(ground, args, bumpG)
  if (!onGround) ground.landedAt = null
  else if (ground.landedAt == null) ground.landedAt = nowMs
  // The touchdown itself has its own cue.
  const pothole = onGround && paved && groundSpeedKnots >= POTHOLE_MIN_KT
    && nowMs - ground.landedAt >= POTHOLE_AFTER_LANDING_MS
    && ground.wheels.every((wheel) => wheel.hitAt == null || nowMs - wheel.hitAt >= POTHOLE_AFTER_LANDING_MS)
    ? hits.level
    : 0

  const cues = [
    { effect: 'surfaceBumps', joystick: runway * nose, left: runway * left, right: runway * right },
    { effect: 'reverseThrust', engines: reverse, joystick: Math.max(...reverse) * REVERSE_JOYSTICK_SHARE },
    { effect: 'gForce', joystick: pothole * nose, left: pothole * left, right: pothole * right },
    pushbackCue(ground, args),
    gearLockCue(ground, args),
    flapsCue(ground, args),
    speedBrakeCue(ground, args),
    ...engineCues(ground, args),
    airframeFireCue(ground, args),
    overspeedCue(ground, args),
    roughAirCue(ground, args, bumpG),
  ]
  if (wheelsKnown) cues.push(touch)
  return {
    cues,
    wheelGain,
    wheelTouchdown: wheelsKnown && wheelsFollowTouchdown(ground, args.touchdown),
    takeoffThrust: takeoffThrust(ground, args),
    // The APU rumble would drown an engine running down.
    apuGain: 1 - smooth(ground.apuDuck),
    softGain: {
      joystick: softShare(SOFT_JOYSTICK_GAIN, hits),
      throttle: softShare(bumpG == null ? SOFT_THROTTLE_STEADY_GAIN : SOFT_THROTTLE_GAIN, hits),
    },
    reverseOpen: [1, 2, 3, 4].map((n) => (
      reverse[n - 1] > 0 ? clampFactor(safeNumber(args.state[`engReverseNozzle${n}`]) / 100) : 0
    )),
  }
}

module.exports = { updateEventCues }
