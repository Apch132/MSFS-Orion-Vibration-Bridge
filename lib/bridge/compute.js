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
  activeProfileSettings,
  scaleEffect,
  applyMaster,
  getDeviceProfile,
} = require('./preferences')

const ENGINE_TYPE_NAMES = {
  0: 'Piston', 1: 'Jet', 2: 'Glider/Unpowered',
  3: 'Helicopter', 4: 'Rocket', 5: 'Turboprop',
}

const MAX_ENGINE_CHANNELS = 4

/** Ground roll: silent up to the first speed, taxi level from the second one. */
const GROUND_ROLL_MIN_KT = 3
const GROUND_ROLL_TAXI_KT = 10
/** Equals the quadratic curve at 30 kt, so paved output from 30 kt upwards is unchanged. */
const GROUND_ROLL_TAXI_FACTOR = (30 / 180) ** 2

function clampFactor(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(1, n)
}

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

/**
 * Speed part of ground roll (0..1): the quadratic takeoff/landing curve, with a
 * gentle floor at taxi speed. The floor is up to three times higher on rough ground.
 */
function groundRollSpeedFactor(groundSpeedKnots, roughness) {
  if (!(groundSpeedKnots > GROUND_ROLL_MIN_KT)) return 0
  const ramp = clampFactor(
    (groundSpeedKnots - GROUND_ROLL_MIN_KT) / (GROUND_ROLL_TAXI_KT - GROUND_ROLL_MIN_KT),
  )
  const roughGain = 1 + 2 * clampFactor((safeNumber(roughness) - 0.6) / 0.4)
  return Math.max(
    GROUND_ROLL_TAXI_FACTOR * roughGain * ramp,
    clampFactor((groundSpeedKnots / 180) ** 2),
  )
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
  const totalEngines = resolveEngineChannels(state)
  const combustion = [0, 1, 2, 3].map((i) => safeNumber(state[`engCombustion${i + 1}`]) > 0.5)
  const rpms = [0, 1, 2, 3].map((i) => safeNumber(state[`engineRpm${i + 1}`]))
  const pctMaxRpms = [0, 1, 2, 3].map((i) => state[`engPctMaxRpm${i + 1}`])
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
      if (rise > 8 && !td.triggered) {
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
      if (rise > 1.2 && !td.triggered) {
        rotAccelFactor = clampFactor((rise - 1.2) / 8) * 0.4
      }
    } else {
      meta.lastRotAccelMag = 0
    }
  } else {
    meta.lastRotAccelMag = 0
  }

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
    touchdownFactor,
    tdTriggered: td.triggered,
    tdSource: td.source,
    totalEngines,
    combustion,
    rpms,
    pctMaxRpms,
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
  const groundRollFx = scaleEffect(profile.groundRoll, physics.groundRollFactor)

  let base = scaleTd
  let aeroFx = 0
  const engFx = [0, 0, 0, 0]
  const afterburnerFx = [0, 0, 0, 0]
  const totalEngines = physics.totalEngines

  if (physics.gearMoving) base += scaleEffect(profile.gear, 0.55)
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
      ? scaleEffect(profile.apu, physics.apuPctRpm / 100)
      : 0
    // Airborne with all engines out: keep gear, stall and G cues (already in base).
    const coastSum = apuFx + groundRollFx + (physics.onGround ? scaleTd : base)
    return {
      mode: 'coast',
      motorRaw: (motor) => applyMaster(profile.master, coastSum),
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
        clampFactor((physics.gearPct / 100) * sf * 0.65),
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
        jetEngineRpmFx(physics.rpms[i], true, physics.pctMaxRpms[i]),
      )
      const abPct = afterburnerByEngine[i]
      if (abPct > 5) {
        afterburnerFx[i] += scaleEffect(profile.afterburner, clampFactor(abPct / 100))
      }
    }
    const reverseEngaged = [
      physics.engReverse1 != null && safeNumber(physics.engReverse1) > 0.5,
      physics.engReverse2 != null && safeNumber(physics.engReverse2) > 0.5,
    ]
    if (physics.onGround && reverseEngaged.some(Boolean)) {
      base += scaleEffect(profile.engine, 0.22)
    }
    if (physics.gearPct > 5 && !physics.onGround) {
      aeroFx += scaleEffect(
        profile.gear,
        clampFactor(
          (physics.gearPct / 100) *
            Math.min(1, physics.airspeedKnots / 180),
        ),
      )
    }
    base += scaleEffect(profile.transonic, transonicFactor(physics.mach))
    if (physics.speedbrakePct > 5 && !physics.onGround) {
      base += scaleEffect(
        profile.speedBrake,
        clampFactor(
          (physics.speedbrakePct / 100) *
            Math.min(1, physics.airspeedKnots / 300),
        ),
      )
    }
    if (physics.flapsLeftPct > 5 && !physics.onGround) {
      aeroFx += scaleEffect(
        profile.flaps,
        clampFactor(
          (physics.flapsLeftPct / 100) *
            Math.min(1, physics.airspeedKnots / 200) * 0.55,
        ),
      )
    }
  }

  base += groundRollFx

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

  const motorIntensities = {}
  for (const cfg of deviceConfig) {
    const profile = validatedPreferences
      ? getDeviceProfile(validatedPreferences, cfg.id)
      : activeProfileSettings(prefs, cfg.id)
    const routed = routePhysicsToDevice(physics, profile)
    for (const motor of cfg.motors) {
      motorIntensities[motor.label] = routed.motorRaw(motor)
    }
  }
  return motorIntensities
}

module.exports = {
  computeMotorIntensities,
  computePhysicsFactors,
  routePhysicsToDevice,
  computeGroundRollFactor,
  transonicFactor,
  ENGINE_TYPE_NAMES,
  MAX_ENGINE_CHANNELS,
}
