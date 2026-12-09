/**
 * Vibration intensity computation with runtime preference scaling.
 *
 * Pipeline:
 *   dynamicFactor ∈ [0, 1]  (trigger conditions + curve shape)
 *   effectOutput  = dynamicFactor * (effectSlider / 100) * 255
 *   finalOutput   = clamp(sum(activeEffects) * (master / 100), 0, 255)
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
  normalizeCompression,
  aggregateContactPoints,
  resolveGroundRoughness,
  touchdownFactorFromNormalVelocity,
  HID_MAX,
} = require('../vibration-core')
const { activeProfileSettings, scaleEffect, applyMaster } = require('./preferences')

const ENGINE_TYPE_NAMES = {
  0: 'Piston', 1: 'Jet', 2: 'Glider/Unpowered',
  3: 'Helicopter', 4: 'Rocket', 5: 'Turboprop',
}

function clampFactor(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(1, n)
}

/**
 * Ground-roll factor from speed + reliable contact/surface samples.
 * Never vibrates while airborne. Engines-off taxi remains active.
 */
function computeGroundRollFactor(state) {
  const simOnGround = safeNumber(state.onGround) > 0.5
  const contacts = aggregateContactPoints(state)
  // Prefer SIM ON GROUND; if contact probes contradict (all known off while sim says on),
  // still allow roll when SIM ON GROUND — probes may be incomplete for some airframes.
  const onGround = simOnGround
  if (!onGround) return 0

  // If we know every probed contact is airborne while sim claims ground, keep roll
  // (SIM ON GROUND is authoritative for "no airborne rumble").
  if (contacts.anyOnGround === false && contacts.contactCount === 0) {
    // All known contacts off — treat as unreliable probe set; fall through with global.
  }

  const groundSpeedKnots = safeNumber(state.groundSpeedKnots)
  if (!(groundSpeedKnots > 10)) return 0

  const speedFactor = clampFactor((groundSpeedKnots / 180) ** 2)
  const roughness = resolveGroundRoughness(state, contacts)
  let factor = roughness == null
    ? speedFactor
    : clampFactor(speedFactor * (0.55 + 0.45 * roughness))

  // Documented skidding factor (percent over 100) — light optional boost, capped.
  if (contacts.meanSkid != null && contacts.meanSkid > 0.05) {
    factor = clampFactor(factor * (1 + Math.min(0.35, contacts.meanSkid * 0.5)))
  }
  return factor
}

function consumeTouchdownNormalFactor(state, meta) {
  if (!meta.touchdownNormalPending || meta.touchdownNormalConsumed) return null
  const factor = touchdownFactorFromNormalVelocity(state.touchdownNormalVelocity)
  meta.touchdownNormalPending = false
  meta.touchdownNormalConsumed = true
  return factor
}

/**
 * @param {object} args
 * @param {object} args.state flight sim state
 * @param {object} args.preferences bridge preferences
 * @param {object} args.touchdown touchdown tracker
 * @param {number} args.nowMs
 * @param {object} args.meta
 * @param {(msg: string) => void} [args.log]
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
  } = args

  if (deviceConfig.length > 1) {
    const initialTouchdown = structuredClone(touchdown)
    const result = {}
    deviceConfig.forEach((cfg, index) => {
      Object.assign(result, computeMotorIntensities({
        ...args,
        deviceConfig: [cfg],
        touchdown: index === 0 ? touchdown : structuredClone(initialTouchdown),
      }))
    })
    return result
  }

  const profile = activeProfileSettings(preferences, deviceConfig[0]?.id)
  const onGround = safeNumber(state.onGround) > 0.5
  const groundRollFactor = computeGroundRollFactor(state)
  const groundRollFx = scaleEffect(profile.groundRoll, groundRollFactor)
  const totalEngines = Math.max(1, Math.round(safeNumber(state.numberOfEngines, 1)))
  const combustion = [
    safeNumber(state.engCombustion1) > 0.5,
    safeNumber(state.engCombustion2) > 0.5,
    safeNumber(state.engCombustion3) > 0.5,
    safeNumber(state.engCombustion4) > 0.5,
  ]
  const rpms = [
    safeNumber(state.engineRpm1),
    safeNumber(state.engineRpm2),
    safeNumber(state.engineRpm3),
    safeNumber(state.engineRpm4),
  ]
  const pctMaxRpms = [
    state.engPctMaxRpm1,
    state.engPctMaxRpm2,
    state.engPctMaxRpm3,
    state.engPctMaxRpm4,
  ]
  const enginesRunning = combustion.slice(0, totalEngines).filter(Boolean).length
  const anyEngineOn = enginesRunning > 0

  if (enginesRunning !== meta.lastEnginesRunning) {
    log(`[VIB] Engines running: ${enginesRunning}/${totalEngines}`)
    meta.lastEnginesRunning = enginesRunning
  }

  const motorIntensities = {}
  const normalVelocityFactor = consumeTouchdownNormalFactor(state, meta)

  if (!anyEngineOn) {
    // Keep ground-roll while coasting; do not clear an in-progress touchdown pulse mid-landing.
    const apuFactor = safeNumber(state.apuPctRpm) > 10
      ? clampFactor((safeNumber(state.apuPctRpm) / 100) * 0.12)
      : 0
    const tdCoast = updateTouchdown(touchdown, {
      onGround: state.onGround,
      vertSpeedFpm: state.vertSpeedFpm,
      normalVelocityFactor,
    }, nowMs)
    const coast = applyMaster(
      profile.master,
      apuFactor * HID_MAX + groundRollFx + scaleEffect(profile.touchdown, tdCoast.intensity),
    )
    for (const cfg of deviceConfig) {
      for (const motor of cfg.motors) {
        motorIntensities[motor.label] = coast
      }
    }
    return motorIntensities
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

  let base = 0
  let aeroFx = 0
  const engFx = [0, 0, 0, 0]
  let afterburnerFx = [0, 0, 0, 0]

  const td = updateTouchdown(touchdown, {
    onGround: state.onGround,
    vertSpeedFpm: state.vertSpeedFpm,
    normalVelocityFactor,
  }, nowMs)

  if (td.triggered) {
    log(`[VIB] Touchdown! source=${td.source} sink=${td.sinkFpm.toFixed(0)} fpm → factor=${td.intensity.toFixed(2)}`)
  }
  let touchdownFactor = td.intensity
  // Optional compression spike reinforces the pulse once; never latches permanently.
  // Static parked compression must not keep firing after the transition window.
  const compressionSamples = [
    normalizeCompression(state.contactCompression0),
    normalizeCompression(state.contactCompression1),
    normalizeCompression(state.contactCompression2),
  ].filter((v) => v != null)
  if (compressionSamples.length && onGround) {
    const sum = compressionSamples.reduce((a, b) => a + b, 0)
    if (meta.lastCompressionSum != null && td.triggered) {
      const delta = Math.max(0, sum - meta.lastCompressionSum)
      if (delta > 0.08) {
        touchdownFactor = Math.max(touchdownFactor, clampFactor(delta * 1.6))
      }
    }
    meta.lastCompressionSum = sum
  } else if (!onGround) {
    meta.lastCompressionSum = null
  }
  base += scaleEffect(profile.touchdown, touchdownFactor)

  const gearMoving =
    (safeNumber(state.gearLeftPct) > 3 && safeNumber(state.gearLeftPct) < 97) ||
    (safeNumber(state.gearRightPct) > 3 && safeNumber(state.gearRightPct) < 97) ||
    (safeNumber(state.gearNosePct) > 3 && safeNumber(state.gearNosePct) < 97)
  if (gearMoving) base += scaleEffect(profile.gear, 0.55)

  if (safeNumber(state.stallWarning) >= 0.5) {
    base += scaleEffect(profile.stall, isHelo ? 0.45 : 1)
  }

  // G-force buffet with per-aircraft-type thresholds; Master still applies.
  const gThreshold = isHelo ? 1.8 : (isPiston || isTurboProp) ? 2.5 : 3.0
  const gExcess = Math.max(0, Math.abs(safeNumber(state.gForce, 1)) - gThreshold)
  base += scaleEffect(profile.gForce, clampFactor(gExcess * 0.36))

  // Transient body-acceleration buffet when ACCELERATION BODY * are available.
  // Reject absurd spikes; require a rising edge so steady taxi G does not latch.
  // Filtered separately from G-force / gear shock to limit double-counting.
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
      // Dead-zone 8 ft/s²; scale excess toward 40 ft/s². Cap contribution.
      if (rise > 8 && !td.triggered) {
        base += scaleEffect(profile.gForce, clampFactor((rise - 8) / 40) * 0.85)
      }
    } else {
      meta.lastAccelMag = 0
    }
  } else {
    meta.lastAccelMag = 0
  }

  // Rotation acceleration (rad/s²) — short rising-edge contribution, dead-zone + saturate.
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
        base += scaleEffect(profile.gForce, clampFactor((rise - 1.2) / 8) * 0.4)
      }
    } else {
      meta.lastRotAccelMag = 0
    }
  } else {
    meta.lastRotAccelMag = 0
  }

  if (isHelo) {
    const freewheelDisengaged =
      state.freewheelEngaged1 != null && safeNumber(state.freewheelEngaged1) < 0.5
    // Prefer ROTOR RPM PCT (core); absolute ROTOR RPM is diagnostic/telemetry when present.
    if (safeNumber(state.rotorRpmPct) > 5) {
      const rotorFactor = clampFactor(safeNumber(state.rotorRpmPct) / 100) * 0.35
      // Freewheel: keep rotor rumble (autorotation) but soften engine coupling.
      base += scaleEffect(profile.engine, freewheelDisengaged ? rotorFactor * 0.7 : rotorFactor)
    }
    if (safeNumber(state.rotorRpmPct) > 5 && safeNumber(state.rotorRpmPct) < 90) {
      aeroFx += scaleEffect(
        profile.engine,
        clampFactor(((90 - safeNumber(state.rotorRpmPct)) / 90) * 0.85),
      )
    }
    // Disk coning (percent over 100) — light optional aero cue when elevated, helo only.
    if (state.diskConingPct1 != null && Number.isFinite(Number(state.diskConingPct1))) {
      const coning = Number(state.diskConingPct1)
      const unit = coning <= 1.5 ? coning : coning / 100
      if (unit > 0.15) {
        aeroFx += scaleEffect(profile.engine, clampFactor((unit - 0.15) / 0.5) * 0.25)
      }
    }
    if (!(safeNumber(state.onGround) > 0.5) &&
        safeNumber(state.airspeedKnots) > 8 &&
        safeNumber(state.airspeedKnots) < 35) {
      const etlFactor = 1 - Math.abs(safeNumber(state.airspeedKnots) - 20) / 13
      base += scaleEffect(profile.engine, clampFactor(Math.max(0, etlFactor) * 0.7))
    }
    // Heuristic VRS cue from sink + low airspeed (not VORTEX RING ASSISTANCE — parked).
    if (!(safeNumber(state.onGround) > 0.5) &&
        safeNumber(state.airspeedKnots) < 30 &&
        safeNumber(state.vertSpeedFpm) < -300) {
      const vrsFactor = Math.min(1, (Math.abs(safeNumber(state.vertSpeedFpm)) - 300) / 700)
      aeroFx += scaleEffect(profile.engine, clampFactor(vrsFactor))
    }
  } else if (isUnpowered) {
    // Glider / unpowered: preserve aero cues only — no engine rumble.
    if (safeNumber(state.airspeedKnots) > 80) {
      aeroFx += clampFactor((safeNumber(state.airspeedKnots) - 80) * 0.004) * HID_MAX
    }
  } else if (isPiston || isTurboProp) {
    for (let i = 0; i < totalEngines; i++) {
      engFx[i] += scaleEffect(
        profile.engine,
        pistonTurbopropEngineFx(rpms[i], combustion[i], isTurboProp),
      )
    }
    if (safeNumber(state.gearPct) > 5 && !(safeNumber(state.onGround) > 0.5)) {
      const sf = Math.min(1, safeNumber(state.airspeedKnots) / 120)
      aeroFx += scaleEffect(
        profile.gear,
        clampFactor((safeNumber(state.gearPct) / 100) * sf * 0.65),
      )
    }
    if (safeNumber(state.flapsLeftPct) > 5 && !(safeNumber(state.onGround) > 0.5)) {
      aeroFx += scaleEffect(
        profile.flaps,
        clampFactor(
          (safeNumber(state.flapsLeftPct) / 100) *
            Math.min(1, safeNumber(state.airspeedKnots) / 100) * 0.7,
        ),
      )
    }
    if (safeNumber(state.airspeedKnots) > 150) {
      aeroFx += clampFactor((safeNumber(state.airspeedKnots) - 150) * 0.004) * HID_MAX
    }
    if (safeNumber(state.speedbrakePct) > 5 && !(safeNumber(state.onGround) > 0.5)) {
      base += scaleEffect(
        profile.speedBrake,
        clampFactor(
          (safeNumber(state.speedbrakePct) / 100) *
            Math.min(1, safeNumber(state.airspeedKnots) / 200) * 0.7,
        ),
      )
    }
  } else {
    const afterburnerByEngine = [
      safeNumber(state.afterburnerPct1),
      safeNumber(state.afterburnerPct2),
      0,
      0,
    ]
    for (let i = 0; i < totalEngines; i++) {
      if (!combustion[i]) continue
      // Valid pctMaxRpm of 0 is a real idle reading — jetEngineRpmFx handles it.
      engFx[i] += scaleEffect(
        profile.engine,
        jetEngineRpmFx(rpms[i], true, pctMaxRpms[i]),
      )
      const abPct = afterburnerByEngine[i]
      if (abPct > 5) {
        afterburnerFx[i] += scaleEffect(profile.afterburner, clampFactor(abPct / 100))
      }
    }
    // Reverse thrust engaged — bounded rumble on ground / rollout only.
    const reverseEngaged = [
      state.engReverse1 != null && safeNumber(state.engReverse1) > 0.5,
      state.engReverse2 != null && safeNumber(state.engReverse2) > 0.5,
    ]
    if (onGround && reverseEngaged.some(Boolean)) {
      base += scaleEffect(profile.engine, 0.22)
    }
    if (safeNumber(state.gearPct) > 5 && !(safeNumber(state.onGround) > 0.5)) {
      aeroFx += scaleEffect(
        profile.gear,
        clampFactor(
          (safeNumber(state.gearPct) / 100) *
            Math.min(1, safeNumber(state.airspeedKnots) / 180),
        ),
      )
    }
    if (safeNumber(state.mach) > 0.82) {
      const mach = safeNumber(state.mach)
      const transBuff = Math.exp(-Math.pow((mach - 1.0) / 0.18, 2))
      let trans = Number.isFinite(transBuff) ? transBuff : 0
      if (mach > 1.3) trans = Math.min(1, trans + Math.min(0.25, (mach - 1.3) * 0.35))
      base += scaleEffect(profile.transonic, clampFactor(trans))
    }
    if (safeNumber(state.speedbrakePct) > 5 && !(safeNumber(state.onGround) > 0.5)) {
      base += scaleEffect(
        profile.speedBrake,
        clampFactor(
          (safeNumber(state.speedbrakePct) / 100) *
            Math.min(1, safeNumber(state.airspeedKnots) / 300),
        ),
      )
    }
    if (safeNumber(state.flapsLeftPct) > 5 && !(safeNumber(state.onGround) > 0.5)) {
      aeroFx += scaleEffect(
        profile.flaps,
        clampFactor(
          (safeNumber(state.flapsLeftPct) / 100) *
            Math.min(1, safeNumber(state.airspeedKnots) / 200) * 0.55,
        ),
      )
    }
  }

  base += groundRollFx

  for (const cfg of deviceConfig) {
    for (const motor of cfg.motors) {
      let raw
      if (motor.engineIdx === null) {
        raw = base + aeroFx + Math.max(0, ...engFx) + Math.max(0, ...afterburnerFx)
      } else {
        const eFx = engFxForHandle(motor.engineIdx, engFx, totalEngines)
        const ab = engFxForHandle(motor.engineIdx, afterburnerFx, totalEngines)
        raw = base + eFx + ab
      }
      motorIntensities[motor.label] = applyMaster(
        profile.master,
        Number.isFinite(raw) ? raw : 0,
      )
    }
  }

  return motorIntensities
}

module.exports = {
  computeMotorIntensities,
  computeGroundRollFactor,
  ENGINE_TYPE_NAMES,
}
