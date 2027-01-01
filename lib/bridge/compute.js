/**
 * Vibration intensity computation with runtime preference scaling.
 *
 * Pipeline:
 *   1) computePhysicsFactors() once per tick (shared events/filters)
 *   2) routePhysicsToDevice() pure per joystick/throttle profile
 *   finalOutput = clamp(sum(activeEffects) * (master / 100), 0, 255)
 *
 * Motor intensities returned here are HID bytes 0..255 (never 256).
 * Coefficients below are experimental tuning — not flight-validated realism.
 */

'use strict'

const {
  safeNumber,
  engFxForHandle,
  pistonTurbopropEngineFx,
  jetEngineRpmFx,
  updateTouchdown,
  refineTouchdownPulse,
  normalizeCompression,
  aggregateContactPoints,
  resolveGroundRoughness,
  touchdownFactorFromNormalVelocity,
} = require('../vibration-core')
const {
  EFFECT_KEYS,
  activeProfileSettings,
  aircraftModelName,
  scaleEffect,
  applyMaster,
  getDeviceProfile,
} = require('./preferences')
const { clampFactor, smooth, swell, slew, waves } = require('./cue-shapes')
const { updateEventCues } = require('./event-cues')

const ENGINE_TYPE_NAMES = {
  0: 'Piston', 1: 'Jet', 2: 'Glider/Unpowered',
  3: 'Helicopter', 4: 'Rocket', 5: 'Turboprop',
}

const MAX_ENGINE_CHANNELS = 4

/** Ground roll: silent up to the first speed, taxi level from the second one. */
const GROUND_ROLL_MIN_KT = 3
const GROUND_ROLL_TAXI_KT = 10
/** Barely noticeable on pavement: 1/4 of the weakest HID step on asphalt by default. */
const GROUND_ROLL_TAXI_PAVED = 0.0034
/** Added on the roughest ground, for all aircraft. */
const GROUND_ROLL_TAXI_ROUGH = 0.08
/** The quadratic takeoff and landing curve fades in between these speeds. */
const GROUND_ROLL_FAST_FROM_KT = 30
const GROUND_ROLL_FAST_FULL_KT = 60
const HEAVY_FROM_LB = 10000
const HEAVY_FULL_LB = 300000
/** Grass, snow, forest, dirt, gravel, sand, shale (MSFS SURFACE TYPE enum). */
const SOFT_SURFACES = new Set([1, 3, 5, 6, 8, 11, 12, 14, 21, 22, 24])

/** Surface bumps: evenly spaced on pavement (light fittings, joints), irregular elsewhere. */
const BUMP_MIN_KT = 3
const BUMP_FADE_START_KT = 40
const BUMP_MAX_KT = 50
const BUMP_SPACING_PAVED_M = 30
const BUMP_SPACINGS_ROUGH_M = [7, 11, 5, 9, 13, 6]
const BUMP_RISE_MS = 100
const BUMP_FALL_MS = 200
const BUMP_MIN_INTERVAL_MS = 400
const BUMP_FACTOR_PAVED = 0.44
const BUMP_FACTOR_ROUGH = 0.07
/** Roughness above this is not pavement (see surfaceRoughnessFactor). */
const PAVED_MAX_ROUGHNESS = 0.55
const SURFACE_WATER = 2

/** Wheel braking: the gear compresses while the brakes bite, then springs back; about 2 s. */
const BRAKE_RISE_MS = 300
const BRAKE_HOLD_MS = 1000
const BRAKE_FALL_MS = 700
/** Braking cues fade out between these speeds as the aircraft comes to a stop. */
const BRAKE_FADE_KT = 5
const BRAKE_STOP_KT = 1
const BRAKE_HOLD_SHARE = 0.15
/** The nose gear does the diving, so the throttle grips get less. */
const BRAKE_THROTTLE_SHARE = 0.5
const BRAKE_ON_PEDAL = 0.1
const BRAKE_RELEASED_PEDAL = 0.05

/** Nose springing back when the aircraft brakes to a halt, scaled by the deceleration. */
const REBOUND_FROM_G = 0.1
const REBOUND_FULL_G = 0.4
const REBOUND_FACTOR = 0.4
const REBOUND_RISE_MS = 100
const REBOUND_FALL_MS = 400
const DECEL_FILTER_MS = 300

/** Heavy aircraft sink into soft ground: the shake swaps between the throttle grips. */
const SOFT_GROUND_MIN_KT = 1
const SOFT_GROUND_FULL_KT = 5
const SOFT_GROUND_CYCLE_MS = 800
const SOFT_GROUND_WEAK_SHARE = 0.2

/** Skidding wheels: a rough stutter, stronger the more the tyres slide. */
const SKID_MIN_KT = 3
const SKID_MIN_FACTOR = 0.075
const SKID_MAX_FACTOR = 0.25
const SKID_STUTTER_MS = 100

/** Nose wheel sliding in a turn: felt on the joystick only. */
const NOSE_SKID_MAX_FACTOR = 1
/** The grip of a sliding wheel comes and goes. */
const NOSE_SKID_WAVE_DEPTH = 0.3
/** Reported slides in a turn: the sim often gives no skid factor, so side load sets the strength. */
const NOSE_SKID_FROM_G = 0.07
const NOSE_SKID_FULL_G = 0.27
const NOSE_SKID_MIN_LEVEL = 0.55
/** The reported flag flickers: bridge short gaps, then fade. */
const NOSE_SKID_HOLD_MS = 200
const NOSE_SKID_RISE_MS = 100
const NOSE_SKID_FALL_MS = 300
/** A wheel that has just touched down slides until it spins up; that is no taxi slide. */
const SPIN_UP_MS = 1000
const SPIN_UP_AIRBORNE_MS = 500
/** Turning too fast, estimated as speed x turn rate, for aircraft that report no skid. */
const CORNER_FROM_G = 0.15
const CORNER_FULL_G = 0.35
const CORNER_SAMPLE_MS = 200
const CORNER_MAX_TURN_DEG_S = 60
/** Above taxi speed a heading change is mostly yaw, e.g. straightening out at touchdown. */
const CORNER_FADE_KT = 50
const CORNER_MAX_KT = 60
const GRAVITY_MPS2 = 9.81

/**
 * Jet engine start: a rumble that grows from nothing with N2 while the starter turns the
 * engine, one jolt at light-off, then it calms down until the engine runs up to idle.
 */
const START_FULL_N2 = 30
const START_CALM_N2 = 55
const START_MAX_N2 = 70
/** A start is only followed if it is seen from the beginning. */
const START_SEEN_MAX_N2 = 5
const START_RUMBLE_FACTOR = 0.35
/** Bends the curve so that the first seconds are barely noticeable. */
const START_CURVE = 2.5
const START_JOLT_FACTOR = 0.65
const START_JOLT_RISE_MS = 60
const START_JOLT_FALL_MS = 440
const START_RISE_MS = 500
const START_FALL_MS = 2500
/** Some aircraft leave the starter flag on. */
const START_MAX_MS = 120000
const START_JOYSTICK_SHARE = 0.5

/** Gear travel and drag are only just noticeable, so the knock of each leg stands out. */
const GEAR_HUM_GAIN = 0.004

/** Jets have no steady rumble in flight: it would bury every other cue. */
const FLIGHT_FADE_MS = 6000
const FLIGHT_RETURN_MS = 1500

/** Tail strike: contact points 0-2 are read as gear, so only later ones can be the tail. */
const TAIL_FIRST_POINT = 3
const TAIL_LAST_POINT = 24
const TAIL_LEVEL_PITCH_DEG = 2.5
const TAIL_MIN_PITCH_DEG = 5
const TAIL_MIN_KT = 40
const TAIL_DECAY_MS = 400

/** Slower than this, a jump in the body acceleration comes from the tug or the parking brake. */
const STANDING_KT = 5

const KNOTS_TO_MPS = 0.514444
const MAX_TICK_MS = 200

/**
 * Transonic buffet factor. Fades in between Mach 0.90 and 0.95, so airliners
 * cruising around Mach 0.85 do not rumble continuously.
 */
function transonicFactor(mach) {
  const onset = clampFactor((mach - 0.9) / 0.05)
  if (onset <= 0) return 0
  let factor = Math.exp(-(((mach - 1.0) / 0.18) ** 2))
  if (mach > 1.3) factor = Math.min(1, factor + Math.min(0.25, (mach - 1.3) * 0.35))
  return clampFactor(onset * factor)
}

/** Which wheels stand on soft ground, or null when the contact points cannot be told apart. */
function softWheels(state) {
  const soft = []
  for (let i = 0; i < 3; i++) {
    const down = state[`contactOnGround${i}`]
    const gear = state[`gearOnGround${i}`]
    const type = state[`contactSurfaceType${i}`]
    // Contact point numbers are up to the aircraft; only trust them while they match the gear.
    if (down == null || gear == null || type == null || (down > 0.5) !== (gear > 0.5)) return null
    soft.push(down > 0.5 && SOFT_SURFACES.has(Math.round(Number(type))))
  }
  return soft
}

/** 0..1: how much the aircraft sinks in. 0 on firm ground or when the weight is unknown. */
function softGroundSink(state) {
  const weight = safeNumber(state.totalWeightLb)
  if (!(weight > HEAVY_FROM_LB)) return 0
  let known = false
  let soft = false
  for (let i = 0; i < 3; i++) {
    if (!(safeNumber(state[`contactOnGround${i}`]) > 0.5)) continue
    const type = state[`contactSurfaceType${i}`]
    if (type == null) continue
    known = true
    if (SOFT_SURFACES.has(Math.round(Number(type)))) soft = true
  }
  if (!known) {
    const valid = state.surfaceInfoValid == null || Number(state.surfaceInfoValid) > 0.5
    soft = valid && state.surfaceType != null && SOFT_SURFACES.has(Math.round(Number(state.surfaceType)))
  }
  if (!soft) return 0
  return clampFactor(Math.log(weight / HEAVY_FROM_LB) / Math.log(HEAVY_FULL_LB / HEAVY_FROM_LB))
}

/**
 * Speed part of ground roll (0..1): the quadratic takeoff/landing curve, with a
 * very light level at taxi speed that is higher on rough ground.
 */
function groundRollSpeedFactor(groundSpeedKnots, roughness) {
  if (!(groundSpeedKnots > GROUND_ROLL_MIN_KT)) return 0
  const ramp = clampFactor(
    (groundSpeedKnots - GROUND_ROLL_MIN_KT) / (GROUND_ROLL_TAXI_KT - GROUND_ROLL_MIN_KT),
  )
  const rough = clampFactor((safeNumber(roughness) - 0.6) / 0.4)
  const taxi = GROUND_ROLL_TAXI_PAVED + GROUND_ROLL_TAXI_ROUGH * rough
  const fast = clampFactor(
    (groundSpeedKnots - GROUND_ROLL_FAST_FROM_KT)
      / (GROUND_ROLL_FAST_FULL_KT - GROUND_ROLL_FAST_FROM_KT),
  )
  return Math.max(taxi * ramp, fast * clampFactor((groundSpeedKnots / 180) ** 2))
}

/**
 * Ground-roll factor from speed + reliable contact/surface samples.
 * Never vibrates while airborne. Engines-off taxi remains active.
 */
function computeGroundRollFactor(state) {
  const onGround = safeNumber(state.onGround) > 0.5
  if (!onGround) return 0

  const contacts = aggregateContactPoints(state)
  const groundSpeedKnots = safeNumber(state.groundSpeedKnots)
  const roughness = resolveGroundRoughness(state, contacts)
  const speedFactor = groundRollSpeedFactor(groundSpeedKnots, roughness)
  if (speedFactor <= 0) return 0

  let factor = roughness == null
    ? speedFactor
    : clampFactor(speedFactor * (0.55 + 0.45 * roughness))

  if (contacts.meanSkid != null && contacts.meanSkid > 0.05) {
    factor = clampFactor(factor * (1 + Math.min(0.35, contacts.meanSkid * 0.5)))
  }
  return factor
}

/** Short bumps while taxiing, spaced by distance travelled. Returns 0..1. */
function updateSurfaceBumps(ground, { nowMs, dtMs, onGround, groundSpeedKnots, roughness, surfaceType }) {
  if (
    !onGround
    || groundSpeedKnots <= BUMP_MIN_KT
    || groundSpeedKnots >= BUMP_MAX_KT
    || surfaceType === SURFACE_WATER
  ) {
    ground.bumpDistanceM = 0
    return 0
  }
  const paved = roughness == null || roughness <= PAVED_MAX_ROUGHNESS
  const index = ground.bumpIndex || 0
  const spacing = paved
    ? BUMP_SPACING_PAVED_M
    : BUMP_SPACINGS_ROUGH_M[index % BUMP_SPACINGS_ROUGH_M.length]
  ground.bumpDistanceM = (ground.bumpDistanceM || 0)
    + groundSpeedKnots * KNOTS_TO_MPS * (dtMs / 1000)
  const sinceLast = ground.bumpAt == null ? Infinity : nowMs - ground.bumpAt
  if (ground.bumpDistanceM >= spacing && sinceLast >= BUMP_MIN_INTERVAL_MS) {
    ground.bumpDistanceM = 0
    ground.bumpIndex = index + 1
    ground.bumpAt = nowMs
  }
  // Fades out towards both ends, so that a bump is never cut off while stopping.
  const fade = Math.min(
    clampFactor((groundSpeedKnots - BUMP_MIN_KT) / 3),
    clampFactor((BUMP_MAX_KT - groundSpeedKnots) / (BUMP_MAX_KT - BUMP_FADE_START_KT)),
  )
  return (paved ? BUMP_FACTOR_PAVED : BUMP_FACTOR_ROUGH)
    * fade * swell(nowMs, ground.bumpAt, BUMP_RISE_MS, BUMP_FALL_MS)
}

/** One long swell per brake application, then a light rumble; fades out as the aircraft stops. */
function updateBraking(ground, { nowMs, dtMs, onGround, groundSpeedKnots, state }) {
  const pedal = clampFactor(Math.max(safeNumber(state.brakeLeft), safeNumber(state.brakeRight)))
  if (pedal < BRAKE_RELEASED_PEDAL) ground.brakeApplied = false
  if (!onGround || groundSpeedKnots <= BRAKE_STOP_KT) {
    ground.brakeLevel = 0
    return 0
  }
  if (pedal >= BRAKE_ON_PEDAL && !ground.brakeApplied) {
    ground.brakeApplied = true
    ground.brakeAt = nowMs
    if (!(ground.brakeLevel > 0)) ground.brakePeak = 0
  }
  const biting = Boolean(ground.brakeApplied) && nowMs - ground.brakeAt < BRAKE_RISE_MS + BRAKE_HOLD_MS
  if (biting) ground.brakePeak = Math.max(safeNumber(ground.brakePeak), pedal)
  ground.brakeLevel = slew(ground.brakeLevel, biting, dtMs, BRAKE_RISE_MS, BRAKE_FALL_MS)
  // Square root: normal taxi braking uses only part of the pedal travel.
  const surge = Math.sqrt(safeNumber(ground.brakePeak)) * smooth(ground.brakeLevel)
  const speedGain = 0.2 + 0.1 * clampFactor((groundSpeedKnots - 30) / 70)
  const stopping = clampFactor((groundSpeedKnots - BRAKE_STOP_KT) / (BRAKE_FADE_KT - BRAKE_STOP_KT))
  return clampFactor(Math.max(pedal * BRAKE_HOLD_SHARE, surge) * speedGain * stopping)
}

/** Short jolt when the aircraft comes to a halt under braking. Returns 0..1. */
function updateStopRebound(ground, { nowMs, dtMs, onGround, groundSpeedKnots, state }) {
  if (!onGround || ground.slowSpeed == null) {
    ground.slowSpeed = groundSpeedKnots
    ground.wasRolling = onGround && groundSpeedKnots > BRAKE_STOP_KT
    ground.reboundAt = null
    return 0
  }
  // On a steady slowdown the filtered speed trails by deceleration x filter time.
  ground.slowSpeed += (groundSpeedKnots - ground.slowSpeed) * Math.min(1, dtMs / DECEL_FILTER_MS)
  const rolling = groundSpeedKnots > BRAKE_STOP_KT
  if (rolling) {
    const lagMps = (ground.slowSpeed - groundSpeedKnots) * KNOTS_TO_MPS
    ground.decelG = lagMps / (DECEL_FILTER_MS / 1000) / GRAVITY_MPS2
    ground.reboundAt = null
  } else if (ground.wasRolling) {
    // Uses the last value while rolling, so that a reposition does not count as braking.
    const pedal = Math.max(safeNumber(state.brakeLeft), safeNumber(state.brakeRight))
    if (pedal >= BRAKE_ON_PEDAL && ground.decelG > REBOUND_FROM_G) {
      ground.reboundAt = nowMs
      ground.reboundPeak = clampFactor(
        (ground.decelG - REBOUND_FROM_G) / (REBOUND_FULL_G - REBOUND_FROM_G),
      )
    }
  }
  ground.wasRolling = rolling
  return REBOUND_FACTOR * safeNumber(ground.reboundPeak)
    * swell(nowMs, ground.reboundAt, REBOUND_RISE_MS, REBOUND_FALL_MS)
}

/** Per-engine start cue (0..1). Silent when the aircraft does not report its starters. */
function updateEngineStart(ground, { nowMs, dtMs, state }) {
  const engines = ground.engineStart || (ground.engineStart = [{}, {}, {}, {}])
  const isJet = Math.round(safeNumber(state.engineType, 1)) === 1
  return engines.map((engine, i) => {
    const n2 = safeNumber(state[`engN2_${i + 1}`])
    const lit = safeNumber(state[`engCombustion${i + 1}`]) > 0.5
    const starter = isJet && safeNumber(state[`engStarter${i + 1}`]) > 0.5
    if (!starter) {
      engine.since = null
    } else if (engine.since === undefined && n2 > START_SEEN_MAX_N2) {
      // Already turning when first seen: a loaded flight, not a start to follow.
      engine.since = -Infinity
    } else if (engine.since == null) {
      engine.since = nowMs
      engine.lightOffN2 = null
    }
    const cranking = starter && n2 > 1 && n2 < START_MAX_N2 && nowMs - engine.since < START_MAX_MS
    engine.level = slew(engine.level, cranking, dtMs, START_RISE_MS, START_FALL_MS)
    if (cranking && lit && engine.lightOffN2 == null) {
      engine.lightOffN2 = Math.min(n2, START_CALM_N2 - 1)
      if (engine.lit === false) engine.lightOffAt = nowMs
    }
    engine.lit = lit
    if (cranking) {
      const from = engine.lightOffN2
      engine.strength = clampFactor((from ?? n2) / START_FULL_N2) ** START_CURVE
        * (from == null ? 1 : clampFactor((START_CALM_N2 - n2) / (START_CALM_N2 - from)))
    }
    // An aborted or completed start fades out from the last strength.
    return START_RUMBLE_FACTOR * smooth(engine.level) * safeNumber(engine.strength)
      + START_JOLT_FACTOR
        * swell(nowMs, engine.lightOffAt, START_JOLT_RISE_MS, START_JOLT_FALL_MS)
  })
}

/**
 * Heavy aircraft on soft ground: a strong shake that wanders between the left and
 * right throttle grip. Other motors shake steadily. Returns 0..1 per side.
 */
function updateSoftGround(ground, { nowMs, onGround, groundSpeedKnots, sink, state }) {
  const level = onGround
    ? sink * clampFactor((groundSpeedKnots - SOFT_GROUND_MIN_KT) / (SOFT_GROUND_FULL_KT - SOFT_GROUND_MIN_KT))
    : 0
  if (level <= 0) {
    ground.softSince = null
    return { left: 0, right: 0, center: 0 }
  }
  if (ground.softSince == null) ground.softSince = nowMs
  const angle = (2 * Math.PI * (nowMs - ground.softSince)) / SOFT_GROUND_CYCLE_MS
  // Clipped cosine: each side stays at full strength for a moment before it swaps.
  const share = clampFactor(0.5 + Math.cos(angle))
  const side = (x) => level * (SOFT_GROUND_WEAK_SHARE + (1 - SOFT_GROUND_WEAK_SHARE) * x)
  const [nose, left, right] = softWheels(state) || [true, true, true]
  // With only some wheels off the pavement, the shake stays on their side.
  if (left !== right) return { left: side(left ? 1 : 0), right: side(right ? 1 : 0), center: side(nose ? 1 : 0) }
  if (!left) return { left: side(0), right: side(0), center: side(1) }
  return { left: side(share), right: side(1 - share), center: level }
}

/** 0..1: how far a taxi turn exceeds what the nose wheel can hold. */
function updateCornering(ground, { nowMs, dtMs, onGround, groundSpeedKnots, state }) {
  const heading = Number(state.headingDeg)
  const last = ground.headingSample
  if (!onGround || state.headingDeg == null || !Number.isFinite(heading)) {
    ground.headingSample = null
    ground.cornerTarget = 0
    ground.cornerG = 0
  } else if (!last || nowMs - last.at >= CORNER_SAMPLE_MS) {
    ground.headingSample = { heading, at: nowMs }
    ground.cornerTarget = 0
    ground.cornerG = 0
    if (last) {
      const turned = Math.abs(((heading - last.heading + 540) % 360) - 180)
      const degPerSecond = turned / ((nowMs - last.at) / 1000)
      // Faster than any real turn: the aircraft was repositioned.
      if (degPerSecond <= CORNER_MAX_TURN_DEG_S) {
        const g = (groundSpeedKnots * KNOTS_TO_MPS * degPerSecond * Math.PI) / 180 / GRAVITY_MPS2
        ground.cornerG = g
        ground.cornerTarget = clampFactor((g - CORNER_FROM_G) / (CORNER_FULL_G - CORNER_FROM_G))
          * clampFactor((CORNER_MAX_KT - groundSpeedKnots) / (CORNER_MAX_KT - CORNER_FADE_KT))
      }
    }
  }
  const level = safeNumber(ground.cornerLevel)
  const step = dtMs / CORNER_SAMPLE_MS
  ground.cornerLevel = level + Math.max(-step, Math.min(step, safeNumber(ground.cornerTarget) - level))
  return ground.cornerLevel
}

/** Per contact point: true for a moment after it touched down. */
function updateSpinUp(ground, { nowMs, state }) {
  const points = ground.contacts || (ground.contacts = [{}, {}, {}])
  return points.map((point, i) => {
    const raw = state[`contactOnGround${i}`]
    if (raw == null) {
      point.down = null
      return false
    }
    const down = Number(raw) > 0.5
    if (point.down === true && !down) point.leftAt = nowMs
    else if (point.down == null) point.leftAt = down ? null : nowMs
    else if (!point.down && down && nowMs - point.leftAt >= SPIN_UP_AIRBORNE_MS) point.hitAt = nowMs
    point.down = down
    return point.hitAt != null && nowMs - point.hitAt < SPIN_UP_MS
  })
}

/**
 * Skid factors (0..1) per motor group. SimConnect does not tell which contact point is
 * the nose wheel, but only the main wheels have brakes: a slide without braking, or in a
 * turn, is taken as the nose wheel losing grip, a slide under braking as the main wheels.
 */
function updateSkid(ground, args) {
  const { nowMs, dtMs, onGround, groundSpeedKnots, state } = args
  const spinningUp = updateSpinUp(ground, args)
  const corner = updateCornering(ground, args)
  if (!onGround || groundSpeedKnots <= SKID_MIN_KT) {
    ground.noseSkidLevel = 0
    ground.noseSkidAt = null
    return { joystick: 0, throttle: 0, nose: 0 }
  }
  let slide = null
  for (let i = 0; i < 3; i++) {
    if (!(safeNumber(state[`contactOnGround${i}`]) > 0.5) || spinningUp[i]) continue
    if (!(safeNumber(state[`contactIsSkidding${i}`]) > 0.5)) continue
    slide = Math.max(slide || 0, clampFactor(state[`contactSkidFactor${i}`]))
  }
  let main = 0
  if (slide != null) {
    const braking = Math.max(safeNumber(state.brakeLeft), safeNumber(state.brakeRight)) >= BRAKE_ON_PEDAL
    const sideG = safeNumber(ground.cornerG)
    if (braking) main = SKID_MIN_FACTOR + (SKID_MAX_FACTOR - SKID_MIN_FACTOR) * slide
    // At takeoff and landing speed a slide without a skid factor is no taxi turn.
    const taxiing = clampFactor((CORNER_MAX_KT - groundSpeedKnots) / (CORNER_MAX_KT - CORNER_FADE_KT))
    if (!braking || (sideG >= NOSE_SKID_FROM_G && taxiing > 0)) {
      const load = clampFactor((sideG - NOSE_SKID_FROM_G) / (NOSE_SKID_FULL_G - NOSE_SKID_FROM_G))
      const reported = NOSE_SKID_MIN_LEVEL + (1 - NOSE_SKID_MIN_LEVEL) * load
      ground.noseSkidAt = nowMs
      ground.noseSkidTarget = Math.max(
        reported * taxiing,
        SKID_MIN_FACTOR + (1 - SKID_MIN_FACTOR) * (braking ? 0 : slide),
      )
    }
  }
  const sliding = ground.noseSkidAt != null && nowMs - ground.noseSkidAt <= NOSE_SKID_HOLD_MS
  const target = sliding ? ground.noseSkidTarget : 0
  const level = safeNumber(ground.noseSkidLevel)
  ground.noseSkidLevel = level + Math.max(
    -dtMs / NOSE_SKID_FALL_MS, Math.min(dtMs / NOSE_SKID_RISE_MS, target - level),
  )
  const nose = Math.max(corner, ground.noseSkidLevel) * NOSE_SKID_MAX_FACTOR
  const stutter = nowMs % SKID_STUTTER_MS < SKID_STUTTER_MS / 2 ? 1 : 0.5
  return {
    joystick: Math.max(main, nose * waves(nowMs, NOSE_SKID_WAVE_DEPTH)) * stutter,
    throttle: main * stutter,
    nose,
  }
}

/**
 * Tail strike factor (0..1). SimConnect does not tell which contact point is the tail,
 * so points that stay clear of the ground while the aircraft sits level are learned
 * first. One of them touching at speed with a high pitch angle is a strike.
 */
function updateTailStrike(ground, { nowMs, onGround, groundSpeedKnots, state }) {
  // Magnitude only: a fixed-wing aircraft on its wheels cannot pitch far nose-down.
  const pitch = Math.abs(safeNumber(state.pitchDeg))
  const clearPoints = ground.clearPoints || (ground.clearPoints = new Set())
  const wheelPoints = ground.wheelPoints || (ground.wheelPoints = new Set())
  let touching = false
  for (let i = TAIL_FIRST_POINT; i <= TAIL_LAST_POINT; i++) {
    const raw = state[`contactOnGround${i}`]
    if (raw == null || !Number.isFinite(Number(raw))) continue
    const down = Number(raw) > 0.5
    if (onGround && pitch < TAIL_LEVEL_PITCH_DEG) {
      if (down) {
        wheelPoints.add(i)
        clearPoints.delete(i)
      } else if (!wheelPoints.has(i)) {
        clearPoints.add(i)
      }
    } else if (down && clearPoints.has(i)) {
      touching = true
    }
  }
  if (touching && pitch >= TAIL_MIN_PITCH_DEG && groundSpeedKnots >= TAIL_MIN_KT) {
    ground.tailStrikeAt = nowMs
  }
  if (ground.tailStrikeAt == null) return 0
  return clampFactor(1 - (nowMs - ground.tailStrikeAt) / TAIL_DECAY_MS)
}

/** Fades the jet rumble out after lift-off and back in after touchdown. */
function updateFlightRumble(ground, { onGround, dtMs }) {
  if (ground.flightLevel == null) ground.flightLevel = onGround ? 0 : 1
  ground.flightLevel = slew(ground.flightLevel, !onGround, dtMs, FLIGHT_FADE_MS, FLIGHT_RETURN_MS)
  return 1 - smooth(ground.flightLevel)
}

/** Advance the time-based ground effects exactly once per haptic tick. */
function updateGroundEffects(state, meta, nowMs) {
  const ground = meta.ground || (meta.ground = {})
  const elapsed = ground.lastTickAt == null ? 0 : nowMs - ground.lastTickAt
  const dtMs = Math.min(MAX_TICK_MS, Math.max(0, elapsed))
  ground.lastTickAt = nowMs
  ground.dtMs = dtMs
  const onGround = safeNumber(state.onGround) > 0.5
  const groundSpeedKnots = safeNumber(state.groundSpeedKnots)
  const args = {
    nowMs,
    dtMs,
    state,
    onGround,
    groundSpeedKnots,
    roughness: resolveGroundRoughness(state),
    surfaceType: state.surfaceType,
    sink: softGroundSink(state),
  }
  const skid = updateSkid(ground, args)
  // A sliding nose wheel must not be drowned by bumps or engine rumble on the throttle.
  const noseSkidDuck = 1 - clampFactor(skid.nose / (NOSE_SKID_MIN_LEVEL * NOSE_SKID_MAX_FACTOR))
  const engineStart = updateEngineStart(ground, args)
  return {
    paved: args.roughness == null || args.roughness <= PAVED_MAX_ROUGHNESS,
    bumpFactor: updateSurfaceBumps(ground, args) * noseSkidDuck,
    noseSkidDuck,
    flightRumble: updateFlightRumble(ground, args),
    brakeFactor: Math.max(updateBraking(ground, args), updateStopRebound(ground, args)),
    softGround: updateSoftGround(ground, args),
    skid,
    engineStart,
    // The start cue takes over from the steady APU rumble.
    startLevel: Math.max(...ground.engineStart.map((engine) => smooth(engine.level))),
    tailStrikeFactor: updateTailStrike(ground, args),
  }
}

/**
 * Jet rumble while on the ground: silent up to 30 % N1 (idle), full from 60 % N1.
 * Full when the aircraft does not report N1; updateFlightRumble covers the flight.
 */
function groundIdleGain(onGround, n1) {
  if (!onGround || !(safeNumber(n1) > 0)) return 1
  return clampFactor((n1 - 30) / 30)
}

function resolveEngineChannels(state) {
  const reported = Math.round(safeNumber(state.numberOfEngines, 1))
  return Math.max(1, Math.min(MAX_ENGINE_CHANNELS, Number.isFinite(reported) ? reported : 1))
}

/**
 * Advance shared physics / filters exactly once per haptic tick.
 * @returns {object} physics factors shared by all devices
 */
function computePhysicsFactors({
  state,
  touchdown,
  nowMs,
  meta,
  log = () => {},
}) {
  const onGround = safeNumber(state.onGround) > 0.5
  const groundRollFactor = computeGroundRollFactor(state)
  const groundEffects = updateGroundEffects(state, meta, nowMs)
  const totalEngines = resolveEngineChannels(state)
  const combustion = [0, 1, 2, 3].map((i) => safeNumber(state[`engCombustion${i + 1}`]) > 0.5)
  const rpms = [0, 1, 2, 3].map((i) => safeNumber(state[`engineRpm${i + 1}`]))
  const pctMaxRpms = [0, 1, 2, 3].map((i) => state[`engPctMaxRpm${i + 1}`])
  const n1s = [1, 2, 3, 4].map((i) => state[`engN1_${i}`])
  const enginesRunning = combustion.slice(0, totalEngines).filter(Boolean).length
  const anyEngineOn = enginesRunning > 0

  if (enginesRunning !== meta.lastEnginesRunning) {
    log(`[VIB] Engines running: ${enginesRunning}/${totalEngines}`)
    meta.lastEnginesRunning = enginesRunning
  }

  const engineTypeInt = Math.round(safeNumber(state.engineType, 1))
  const isHelo = engineTypeInt === 3
  const isPiston = engineTypeInt === 0
  const isTurboProp = engineTypeInt === 5
  const isUnpowered = engineTypeInt === 2

  if (engineTypeInt !== meta.lastEngineType) {
    log(`[VIB] Aircraft type: ${ENGINE_TYPE_NAMES[engineTypeInt] || `Unknown(${engineTypeInt})`}`)
    meta.lastEngineType = engineTypeInt
  }

  // Associate touchdown normal velocity only inside the transition window.
  // A late credible sample may refine the *existing* pulse amplitude without a
  // second trigger or lifetime extension (see refineTouchdownPulse).
  let normalVelocityFactor = null
  let lateRefineFactor = null
  if (meta.touchdownTransition && !meta.touchdownTransition.normalApplied) {
    const tr = meta.touchdownTransition
    const age = nowMs - tr.atMono
    const windowMs = meta.touchdownAssociationMs || 250
    if (age >= 0 && age <= windowMs) {
      const current = state.touchdownNormalVelocity
      const previous = tr.preTransitionNormalVelocity
      const arrivedFresh =
        current != null
        && Number.isFinite(Number(current))
        && (
          previous == null
          || !Number.isFinite(Number(previous))
          || Number(current) !== Number(previous)
        )
      if (arrivedFresh) {
        const factor = touchdownFactorFromNormalVelocity(current)
        if (factor != null) {
          // After the VS pulse has started, refine in place; otherwise use on trigger.
          if (tr.pulseStarted || (touchdown.activeUntil > 0 && nowMs < touchdown.activeUntil)) {
            lateRefineFactor = factor
          } else {
            normalVelocityFactor = factor
          }
        }
      }
      // Identical to the pre-transition cache is not proof of this landing — keep waiting
      // until a changed sample arrives or the association window closes.
    } else if (age > windowMs) {
      tr.normalApplied = true
      tr.normalRejected = 'window_closed'
    }
  }

  let td = updateTouchdown(touchdown, {
    onGround: state.onGround,
    vertSpeedFpm: state.vertSpeedFpm,
    normalVelocityFactor,
  }, nowMs)

  if (td.triggered) {
    log(`[VIB] Touchdown! source=${td.source} sink=${td.sinkFpm.toFixed(0)} fpm → factor=${td.intensity.toFixed(2)}`)
    if (meta.touchdownTransition) {
      meta.touchdownTransition.pulseStarted = true
      if (normalVelocityFactor != null) {
        meta.touchdownTransition.normalApplied = true
      }
    }
  }

  if (
    lateRefineFactor != null
    && meta.touchdownTransition
    && !meta.touchdownTransition.normalApplied
    && nowMs < touchdown.activeUntil
  ) {
    td = refineTouchdownPulse(touchdown, lateRefineFactor, 'normalVelocity', nowMs)
    meta.touchdownTransition.normalApplied = true
    meta.touchdownTransition.pulseStarted = true
    log(`[VIB] Touchdown refined from normal velocity → factor=${lateRefineFactor.toFixed(2)}`)
  }

  let touchdownFactor = td.intensity

  // Compression reinforce: use baseline captured around contact, not "previous ground sum".
  const compressionSamples = [
    normalizeCompression(state.contactCompression0),
    normalizeCompression(state.contactCompression1),
    normalizeCompression(state.contactCompression2),
  ].filter((v) => v != null)
  const compressionSum = compressionSamples.length
    ? compressionSamples.reduce((a, b) => a + b, 0)
    : null

  if (onGround && compressionSum != null) {
    const baseline = meta.touchdownTransition?.compressionBaseline
    const pulseLive = nowMs < touchdown.activeUntil
    if (
      pulseLive
      && baseline != null
      && Number.isFinite(baseline)
    ) {
      const delta = Math.max(0, compressionSum - baseline)
      if (delta > 0.08) {
        touchdownFactor = Math.max(touchdownFactor, clampFactor(delta * 1.6))
        if (meta.touchdownTransition) meta.touchdownTransition.compressionApplied = true
      }
    } else if (pulseLive && baseline == null && td.triggered) {
      // First ground sample at contact: establish baseline; next samples can reinforce.
      if (meta.touchdownTransition) {
        meta.touchdownTransition.compressionBaseline = compressionSum
      }
    }
    meta.lastCompressionSum = compressionSum
  } else if (!onGround) {
    meta.lastCompressionSum = null
    if (meta.touchdownTransition && !onGround) {
      // Keep transition object until window ends; cleared by bridge on airborne.
    }
  }

  // Acceleration filters advance once per tick (time-based call), not per SimVar group.
  const standing = onGround && !isHelo && safeNumber(state.groundSpeedKnots) < STANDING_KT
  let accelFactor = 0
  if (
    state.accelBodyX != null && state.accelBodyY != null && state.accelBodyZ != null
    && Number.isFinite(state.accelBodyX)
    && Number.isFinite(state.accelBodyY)
    && Number.isFinite(state.accelBodyZ)
  ) {
    const mag = Math.hypot(
      safeNumber(state.accelBodyX),
      safeNumber(state.accelBodyY),
      safeNumber(state.accelBodyZ),
    )
    if (mag < 200) {
      const prev = safeNumber(meta.lastAccelMag, 0)
      const rise = Math.max(0, mag - prev)
      meta.lastAccelMag = mag * 0.65 + prev * 0.35
      if (rise > 8 && !td.triggered && !standing) {
        accelFactor = clampFactor((rise - 8) / 40) * 0.85
      }
    } else {
      meta.lastAccelMag = 0
    }
  } else {
    meta.lastAccelMag = 0
  }

  let rotAccelFactor = 0
  if (
    state.rotAccelBodyX != null && state.rotAccelBodyY != null && state.rotAccelBodyZ != null
    && Number.isFinite(state.rotAccelBodyX)
    && Number.isFinite(state.rotAccelBodyY)
    && Number.isFinite(state.rotAccelBodyZ)
  ) {
    const mag = Math.hypot(
      safeNumber(state.rotAccelBodyX),
      safeNumber(state.rotAccelBodyY),
      safeNumber(state.rotAccelBodyZ),
    )
    if (mag < 40) {
      const prev = safeNumber(meta.lastRotAccelMag, 0)
      const rise = Math.max(0, mag - prev)
      meta.lastRotAccelMag = mag * 0.7 + prev * 0.3
      if (rise > 1.2 && !td.triggered && !standing) {
        rotAccelFactor = clampFactor((rise - 1.2) / 8) * 0.4
      }
    } else {
      meta.lastRotAccelMag = 0
    }
  } else {
    meta.lastRotAccelMag = 0
  }

  const ground = meta.ground
  const events = updateEventCues(ground, {
    nowMs,
    dtMs: ground.dtMs,
    state,
    touchdown,
    onGround,
    groundSpeedKnots: safeNumber(state.groundSpeedKnots),
    isHelo,
    isJet: engineTypeInt === 1,
    paved: groundEffects.paved,
  })
  if (events.wheelTouchdown) touchdownFactor = 0

  const rotorPct = safeNumber(state.rotorRpmPct)
  const rotorSpinning = isHelo && rotorPct > 5
  const freewheelEngaged =
    state.freewheelEngaged1 == null
      ? null
      : safeNumber(state.freewheelEngaged1) > 0.5

  // Coast / power-off path still carries APU + ground + touchdown, but helo autorotation
  // and unpowered aero must not be skipped merely because combustion is false.
  const needsFlightPhysics =
    anyEngineOn
    || rotorSpinning
    || isUnpowered
    || groundRollFactor > 0
    || touchdownFactor > 0
    || safeNumber(state.apuPctRpm) > 10
    || safeNumber(state.stallWarning) >= 0.5
    || Math.abs(safeNumber(state.gForce, 1)) > 1.05

  const physics = {
    nowMs,
    onGround,
    groundRollFactor,
    ...groundEffects,
    ...events,
    touchdownFactor,
    tdTriggered: td.triggered,
    tdSource: td.source,
    totalEngines,
    combustion,
    rpms,
    pctMaxRpms,
    n1s,
    anyEngineOn,
    enginesRunning,
    engineTypeInt,
    isHelo,
    isPiston,
    isTurboProp,
    isUnpowered,
    rotorPct,
    rotorSpinning,
    freewheelEngaged,
    accelFactor,
    rotAccelFactor,
    needsFlightPhysics,
    gearMoving:
      (safeNumber(state.gearLeftPct) > 3 && safeNumber(state.gearLeftPct) < 97)
      || (safeNumber(state.gearRightPct) > 3 && safeNumber(state.gearRightPct) < 97)
      || (safeNumber(state.gearNosePct) > 3 && safeNumber(state.gearNosePct) < 97),
    stallWarning: safeNumber(state.stallWarning) >= 0.5,
    gForce: safeNumber(state.gForce, 1),
    gearPct: safeNumber(state.gearPct),
    flapsLeftPct: safeNumber(state.flapsLeftPct),
    speedbrakePct: safeNumber(state.speedbrakePct),
    airspeedKnots: safeNumber(state.airspeedKnots),
    mach: safeNumber(state.mach),
    vertSpeedFpm: safeNumber(state.vertSpeedFpm),
    apuPctRpm: safeNumber(state.apuPctRpm),
    afterburnerPct1: safeNumber(state.afterburnerPct1),
    afterburnerPct2: safeNumber(state.afterburnerPct2),
    engReverse1: state.engReverse1,
    engReverse2: state.engReverse2,
    diskConingPct1: state.diskConingPct1,
  }
  return physics
}

/**
 * Map shared physics through one device profile into HID contributions (pre-master summands).
 * Pure aside from reading physics — does not mutate meta/touchdown.
 */
function routePhysicsToDevice(physics, profile) {
  const scaleTd = scaleEffect(profile.touchdown, physics.touchdownFactor)
  const groundFx = scaleEffect(profile.tailStrike, physics.tailStrikeFactor)

  // Ground cues that differ between the joystick and the two throttle grips.
  const groundFxForMotor = (motor) => {
    const { softGround, softGain, skid, engineStart, wheelGain } = physics
    const place = motor.engineIdx === null ? 'joystick' : motor.engineIdx === 0 ? 'left' : 'right'
    let common = scaleEffect(profile.groundRoll, physics.groundRollFactor * wheelGain[place])
    for (const cue of physics.cues) {
      common += scaleEffect(
        profile[cue.effect],
        cue.engines && motor.engineIdx !== null
          ? engFxForHandle(motor.engineIdx, cue.engines, physics.totalEngines)
          : cue[place],
      )
    }
    // A bump during braking must not add up to a much stronger hit.
    const bumpOrBrake = Math.max(
      scaleEffect(profile.surfaceBumps, physics.bumpFactor),
      scaleEffect(
        profile.braking,
        physics.brakeFactor * (motor.engineIdx === null ? 1 : BRAKE_THROTTLE_SHARE),
      ),
    )
    // Wheels also slide on grass; both together would only hit the ceiling.
    const softOrSkid = (soft, slide) => Math.max(
      scaleEffect(profile.softGround, soft), scaleEffect(profile.skid, slide),
    )
    if (motor.engineIdx === null) {
      return common + bumpOrBrake + softOrSkid(softGround.center * softGain.joystick, skid.joystick)
        + scaleEffect(profile.engine, Math.max(...engineStart) * START_JOYSTICK_SHARE)
    }
    return common + bumpOrBrake + softOrSkid(softGround[place] * softGain.throttle, skid.throttle)
      + scaleEffect(profile.engine, engFxForHandle(motor.engineIdx, engineStart, physics.totalEngines))
  }

  let base = scaleTd
  let aeroFx = 0
  const engFx = [0, 0, 0, 0]
  const afterburnerFx = [0, 0, 0, 0]
  const totalEngines = physics.totalEngines

  if (physics.gearMoving) base += scaleEffect(profile.gear, 0.55 * GEAR_HUM_GAIN)
  if (physics.stallWarning) {
    base += scaleEffect(profile.stall, physics.isHelo ? 0.45 : 1)
  }

  const gThreshold = physics.isHelo ? 1.8 : (physics.isPiston || physics.isTurboProp) ? 2.5 : 3.0
  const gExcess = Math.max(0, Math.abs(physics.gForce) - gThreshold)
  base += scaleEffect(profile.gForce, clampFactor(gExcess * 0.36))
  base += scaleEffect(profile.gForce, physics.accelFactor)
  base += scaleEffect(profile.gForce, physics.rotAccelFactor)

  const coastOnly =
    !physics.anyEngineOn
    && !physics.rotorSpinning
    && !physics.isUnpowered

  if (coastOnly) {
    const apuFx = physics.apuPctRpm > 10
      ? scaleEffect(profile.apu, (physics.apuPctRpm / 100) * (1 - physics.startLevel) * physics.apuGain)
      : 0
    // Airborne with all engines out: keep gear, stall and G cues (already in base).
    const coastSum = apuFx + groundFx + (physics.onGround ? scaleTd : base)
    return {
      mode: 'coast',
      motorRaw: (motor) => applyMaster(profile.master, coastSum + groundFxForMotor(motor)),
      diagnostics: { base: coastSum, aeroFx: 0, engFx, afterburnerFx },
    }
  }

  if (physics.isHelo) {
    if (physics.rotorSpinning) {
      const rotorFactor = clampFactor(physics.rotorPct / 100) * 0.35
      const freewheelDisengaged = physics.freewheelEngaged === false
      base += scaleEffect(
        profile.engine,
        freewheelDisengaged ? rotorFactor * 0.7 : rotorFactor,
      )
    }
    if (physics.rotorPct > 5 && physics.rotorPct < 90) {
      aeroFx += scaleEffect(
        profile.engine,
        clampFactor(((90 - physics.rotorPct) / 90) * 0.85),
      )
    }
    if (physics.diskConingPct1 != null && Number.isFinite(Number(physics.diskConingPct1))) {
      const coning = Number(physics.diskConingPct1)
      const unit = coning <= 1.5 ? coning : coning / 100
      if (unit > 0.15) {
        aeroFx += scaleEffect(profile.engine, clampFactor((unit - 0.15) / 0.5) * 0.25)
      }
    }
    if (!physics.onGround && physics.airspeedKnots > 8 && physics.airspeedKnots < 35) {
      const etlFactor = 1 - Math.abs(physics.airspeedKnots - 20) / 13
      base += scaleEffect(profile.engine, clampFactor(Math.max(0, etlFactor) * 0.7))
    }
    if (!physics.onGround && physics.airspeedKnots < 30 && physics.vertSpeedFpm < -300) {
      const vrsFactor = Math.min(1, (Math.abs(physics.vertSpeedFpm) - 300) / 700)
      aeroFx += scaleEffect(profile.engine, clampFactor(vrsFactor))
    }
  } else if (physics.isUnpowered) {
    if (physics.airspeedKnots > 80) {
      aeroFx += scaleEffect(profile.highSpeed, (physics.airspeedKnots - 80) * 0.004)
    }
  } else if (physics.isPiston || physics.isTurboProp) {
    for (let i = 0; i < totalEngines; i++) {
      engFx[i] += scaleEffect(
        profile.engine,
        pistonTurbopropEngineFx(physics.rpms[i], physics.combustion[i], physics.isTurboProp),
      )
    }
    if (physics.gearPct > 5 && !physics.onGround) {
      const sf = Math.min(1, physics.airspeedKnots / 120)
      aeroFx += scaleEffect(
        profile.gear,
        clampFactor((physics.gearPct / 100) * sf * 0.65 * GEAR_HUM_GAIN),
      )
    }
    if (physics.flapsLeftPct > 5 && !physics.onGround) {
      aeroFx += scaleEffect(
        profile.flaps,
        clampFactor(
          (physics.flapsLeftPct / 100) *
            Math.min(1, physics.airspeedKnots / 100) * 0.7,
        ),
      )
    }
    if (physics.airspeedKnots > 150) {
      aeroFx += scaleEffect(profile.highSpeed, (physics.airspeedKnots - 150) * 0.004)
    }
    if (physics.speedbrakePct > 5 && !physics.onGround) {
      base += scaleEffect(
        profile.speedBrake,
        clampFactor(
          (physics.speedbrakePct / 100) *
            Math.min(1, physics.airspeedKnots / 200) * 0.7,
        ),
      )
    }
  } else if (physics.anyEngineOn || physics.enginesRunning > 0) {
    const afterburnerByEngine = [
      physics.afterburnerPct1,
      physics.afterburnerPct2,
      0,
      0,
    ]
    for (let i = 0; i < totalEngines; i++) {
      if (!physics.combustion[i]) continue
      engFx[i] += scaleEffect(
        profile.engine,
        jetEngineRpmFx(physics.rpms[i], true, physics.pctMaxRpms[i])
          * groundIdleGain(physics.onGround, physics.n1s[i]) * physics.noseSkidDuck * physics.flightRumble
          // The reverse thrust cue takes over from the steady rumble.
          * (1 - physics.reverseOpen[i]),
      )
      engFx[i] = Math.max(engFx[i], scaleEffect(profile.takeoffThrust, physics.takeoffThrust[i]))
      const abPct = afterburnerByEngine[i]
      if (abPct > 5) {
        afterburnerFx[i] += scaleEffect(profile.afterburner, clampFactor(abPct / 100))
      }
    }
    const reverseEngaged = [
      physics.engReverse1 != null && safeNumber(physics.engReverse1) > 0.5,
      physics.engReverse2 != null && safeNumber(physics.engReverse2) > 0.5,
    ]
    if (physics.onGround && reverseEngaged.some(Boolean) && !physics.reverseOpen.some(Boolean)) {
      base += scaleEffect(profile.reverseThrust, 0.22)
    }
    base += scaleEffect(profile.transonic, transonicFactor(physics.mach))
  }

  base += groundFx

  return {
    mode: 'flight',
    motorRaw: (motor) => {
      let raw
      if (motor.engineIdx === null) {
        raw = base + aeroFx + Math.max(0, ...engFx) + Math.max(0, ...afterburnerFx)
      } else {
        const eFx = engFxForHandle(motor.engineIdx, engFx, totalEngines)
        const ab = engFxForHandle(motor.engineIdx, afterburnerFx, totalEngines)
        raw = base + eFx + ab
      }
      raw += groundFxForMotor(motor)
      return applyMaster(profile.master, Number.isFinite(raw) ? raw : 0)
    },
    diagnostics: { base, aeroFx, engFx, afterburnerFx },
  }
}

/**
 * @param {object} args
 */
function computeMotorIntensities(args) {
  const {
    state,
    preferences,
    touchdown,
    nowMs,
    meta,
    deviceConfig,
    log = () => {},
    // Optional: pre-validated preferences to avoid revalidation per device/tick.
    validatedPreferences = null,
  } = args

  const prefs = validatedPreferences || preferences
  const physics = computePhysicsFactors({
    state,
    touchdown,
    nowMs,
    meta,
    log,
  })

  meta.lastPhysics = physics
  const motorIntensities = {}
  const model = aircraftModelName(state)
  for (const cfg of deviceConfig) {
    const profile = validatedPreferences
      ? getDeviceProfile(validatedPreferences, cfg.id, model)
      : activeProfileSettings(prefs, cfg.id, model)
    const routed = routePhysicsToDevice(physics, profile)
    for (const motor of cfg.motors) {
      motorIntensities[motor.label] = routed.motorRaw(motor)
    }
  }
  return motorIntensities
}

/**
 * Strength of every effect on its own, for display only (0..100, strongest grip).
 * Runs the normal routing once per effect with all others switched off.
 */
function computeEffectLevels(physics, validatedPreferences, model, deviceConfig) {
  const levels = {}
  const off = { enabled: false, intensity: 0 }
  for (const cfg of deviceConfig) {
    const profile = getDeviceProfile(validatedPreferences, cfg.id, model)
    const silent = Object.fromEntries(EFFECT_KEYS.map((key) => [key, off]))
    silent.master = profile.master
    for (const key of EFFECT_KEYS) {
      if (key === 'master' || !profile[key].enabled) continue
      const routed = routePhysicsToDevice(physics, { ...silent, [key]: profile[key] })
      for (const motor of cfg.motors) {
        const level = Math.min(100, (routed.motorRaw(motor) / 255) * 100)
        if (level > (levels[key] || 0)) levels[key] = level
      }
    }
  }
  return levels
}

module.exports = {
  computeEffectLevels,
  computeMotorIntensities,
  computePhysicsFactors,
  routePhysicsToDevice,
  computeGroundRollFactor,
  transonicFactor,
  ENGINE_TYPE_NAMES,
  MAX_ENGINE_CHANNELS,
}
