/**
 * Pure helpers for WINCTRL MSFS2024 Vibration Bridge.
 * Kept free of HID / SimConnect so unit tests can run without hardware.
 *
 * Intensity model:
 *   UI slider 0..100% = hardware ceiling on the HID motor byte (0..255).
 *   0% → 0, 50% → ~128, 100% → 255. Never emit 256.
 */

'use strict'

const HID_MAX = 255

/** @param {*} value @param {number} [fallback=0] */
function safeNumber(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * Clamp a value onto the HID motor byte range [0, 255].
 * Accepts either an already-scaled HID contribution or a legacy 0..100 value
 * only when explicitly requested — call sites now pass HID 0..255.
 * @param {*} raw
 * @returns {number} integer 0..255
 */
function intensityToHidByte(raw) {
  const n = Math.round(safeNumber(raw, 0))
  if (n <= 0) return 0
  if (n >= HID_MAX) return HID_MAX
  return n
}

/**
 * Like intensityToHidByte, but levels below 1 become a 1 on only some of the ticks,
 * e.g. 0.25 sends 1, 0, 0, 0. This is the only way to go below the weakest HID step.
 * @param {*} raw
 * @param {{ carry?: number }} memory per-motor state, updated in place
 * @returns {number} integer 0..255
 */
function intensityToHidByteFine(raw, memory) {
  const n = safeNumber(raw, 0)
  if (n <= 0 || n >= 1) {
    memory.carry = 0
    return intensityToHidByte(n)
  }
  memory.carry = safeNumber(memory.carry, 0) + n
  // Small tolerance so that e.g. ten steps of 0.1 are not lost to rounding.
  if (memory.carry < 1 - 1e-9) return 0
  memory.carry -= 1
  return 1
}

/**
 * Build the 14-byte WINCTRL vibration HID report.
 * @param {number[]} subId 4-byte sub-device id
 * @param {number} motorIdx
 * @param {number} value 0–255
 * @returns {number[]}
 */
function buildVibPacket(subId, motorIdx, value) {
  const v = intensityToHidByte(value)
  const m = Math.max(0, Math.min(255, Math.round(safeNumber(motorIdx, 0))))
  return [
    0x02,
    safeNumber(subId[0], 0) & 0xff,
    safeNumber(subId[1], 0) & 0xff,
    safeNumber(subId[2], 0) & 0xff,
    safeNumber(subId[3], 0) & 0xff,
    0x03,
    0x49,
    m,
    v,
    0, 0, 0, 0, 0,
  ]
}

/**
 * Route per-engine effects onto a throttle handle.
 *   1 engine  → both handles feel engine 0
 *   2 engines → handle 0 = engine 0, handle 1 = engine 1
 *   3+        → even indices left wing, odd indices right wing (max)
 * @param {number} handleIdx
 * @param {number[]} engFx
 * @param {number} totalEngines
 * @returns {number}
 */
function engFxForHandle(handleIdx, engFx, totalEngines) {
  const n = Math.max(1, Math.round(safeNumber(totalEngines, 1)))
  const fx = [0, 1, 2, 3].map(i => safeNumber(engFx && engFx[i], 0))
  const h = handleIdx === 1 ? 1 : 0
  if (n === 1) return fx[0]
  if (n === 2) return fx[h]
  let best = fx[h]
  for (let i = h + 2; i < n; i += 2) {
    if (fx[i] > best) best = fx[i]
  }
  return best
}

/**
 * Per-engine RPM contribution for piston / turboprop — dynamic factor 0..1.
 * @param {number} rpm
 * @param {boolean} combustion
 * @param {boolean} isTurboProp
 * @returns {number}
 */
function pistonTurbopropEngineFx(rpm, combustion, isTurboProp) {
  if (!combustion) return 0
  const r = safeNumber(rpm, 0)
  if (r <= 200) return 0
  const maxRpm = isTurboProp ? 1800 : 2700
  const rpmRatio = Math.min(1, r / maxRpm)
  // Peak of the historical curve was ~18 feel-units; keep the shape, normalize to 0..1.
  const shaped = Math.min(18, Math.abs(rpmRatio - 0.65) * 14 + 2)
  return Math.min(1, shaped / 18)
}

/**
 * Per-engine RPM rumble for jets (afterburner applied separately) — factor 0..1.
 * Prefer GENERAL ENG PCT MAX RPM when available (0..100); otherwise absolute RPM.
 * @param {number} rpm
 * @param {boolean} combustion
 * @param {number|null|undefined} [pctMaxRpm]
 * @returns {number}
 */
function jetEngineRpmFx(rpm, combustion, pctMaxRpm) {
  if (!combustion) return 0
  if (pctMaxRpm != null && Number.isFinite(Number(pctMaxRpm))) {
    return Math.min(1, Math.max(0, safeNumber(pctMaxRpm, 0) / 100))
  }
  return Math.min(1, safeNumber(rpm, 0) / 10000)
}

/**
 * Optional surface-type roughness multiplier for ground roll (MSFS SURFACE TYPE enum).
 * Returns null when the surface sample is unavailable so callers keep the speed-only path.
 * @param {number|null|undefined} surfaceType
 * @returns {number|null}
 */
function surfaceRoughnessFactor(surfaceType) {
  if (surfaceType == null) return null
  const t = Math.round(safeNumber(surfaceType, NaN))
  if (!Number.isFinite(t)) return null
  // Bounded multipliers — never invent exotic surfaces beyond the documented enum.
  const table = {
    0: 0.35, // Concrete
    1: 0.85, // Grass
    2: 0.15, // Water
    3: 1.0, // Grass_bumpy
    4: 0.4, // Asphalt
    5: 0.7, // Short_grass
    6: 0.95, // Long_grass
    7: 0.55, // Hard_turf
    8: 0.8, // Snow
    9: 0.25, // Ice
    10: 0.65, // Urban
    11: 0.9, // Forest
    12: 0.85, // Dirt
    13: 0.75, // Coral
    14: 0.9, // Gravel
    15: 0.5, // Oil_treated
    16: 0.7, // Steel_mats
    17: 0.45, // Bituminus
    18: 0.7, // Brick
    19: 0.55, // Macadam
    20: 0.75, // Planks
    21: 0.95, // Sand
    22: 0.85, // Shale
    23: 0.4, // Tarmac
    24: 0.6, // Wright flyer track
  }
  return table[t] != null ? table[t] : 0.55
}

/**
 * Normalize contact-point compression samples (SDK position 0..1, or percent 0..100).
 * @param {number|null|undefined} value
 * @returns {number|null}
 */
function normalizeCompression(value) {
  if (value == null) return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  if (n < 0) return 0
  if (n <= 1.5) return Math.min(1, n)
  return Math.min(1, n / 100)
}

/**
 * Aggregate anonymous contact-point probes (indices 0–2).
 * Does NOT map slots to nose/left/right — geometry is aircraft-specific.
 * @param {object} state
 * @returns {{
 *   anyOnGround: boolean|null,
 *   contactCount: number,
 *   meanRoughness: number|null,
 *   meanSkid: number|null,
 *   compressionSum: number|null,
 * }}
 */
function aggregateContactPoints(state) {
  const onGroundFlags = [
    state.contactOnGround0,
    state.contactOnGround1,
    state.contactOnGround2,
  ]
  const gearFlags = [
    state.gearOnGround0,
    state.gearOnGround1,
    state.gearOnGround2,
  ]
  const surfaces = [
    state.contactSurfaceType0,
    state.contactSurfaceType1,
    state.contactSurfaceType2,
  ]
  const skids = [
    state.contactSkidFactor0,
    state.contactSkidFactor1,
    state.contactSkidFactor2,
  ]
  const compressions = [
    normalizeCompression(state.contactCompression0),
    normalizeCompression(state.contactCompression1),
    normalizeCompression(state.contactCompression2),
  ]

  let contactCount = 0
  let anyKnown = false
  for (let i = 0; i < 3; i++) {
    const c = onGroundFlags[i]
    const g = gearFlags[i]
    if (c != null && Number.isFinite(Number(c))) {
      anyKnown = true
      if (Number(c) > 0.5) contactCount += 1
    } else if (g != null && Number.isFinite(Number(g))) {
      anyKnown = true
      if (Number(g) > 0.5) contactCount += 1
    }
  }

  const roughnessSamples = []
  for (let i = 0; i < 3; i++) {
    const on = onGroundFlags[i]
    if (on == null || !(Number(on) > 0.5)) continue
    const r = surfaceRoughnessFactor(surfaces[i])
    if (r != null) roughnessSamples.push(r)
  }

  const skidSamples = []
  for (let i = 0; i < 3; i++) {
    const on = onGroundFlags[i]
    if (on == null || !(Number(on) > 0.5)) continue
    const s = skids[i]
    if (s == null || !Number.isFinite(Number(s))) continue
    // percent over 100 → 0..1
    const n = Number(s)
    skidSamples.push(Math.min(1, Math.max(0, n <= 1.5 ? n : n / 100)))
  }

  const compressionKnown = compressions.filter((v) => v != null)
  return {
    anyOnGround: anyKnown ? contactCount > 0 : null,
    contactCount: anyKnown ? contactCount : 0,
    meanRoughness: roughnessSamples.length
      ? roughnessSamples.reduce((a, b) => a + b, 0) / roughnessSamples.length
      : null,
    meanSkid: skidSamples.length
      ? skidSamples.reduce((a, b) => a + b, 0) / skidSamples.length
      : null,
    compressionSum: compressionKnown.length
      ? compressionKnown.reduce((a, b) => a + b, 0)
      : null,
  }
}

/**
 * Resolve ground-roll roughness: per-contact surfaces → global SURFACE TYPE → null (neutral).
 * @param {object} state
 * @param {ReturnType<typeof aggregateContactPoints>} [contacts]
 * @returns {number|null}
 */
function resolveGroundRoughness(state, contacts) {
  const agg = contacts || aggregateContactPoints(state)
  if (agg.meanRoughness != null) return agg.meanRoughness
  // Global SURFACE TYPE only when surface info is valid or validity unknown.
  if (state.surfaceInfoValid != null && !(Number(state.surfaceInfoValid) > 0.5)) {
    return null
  }
  return surfaceRoughnessFactor(state.surfaceType)
}

/**
 * Convert last-touchdown normal velocity (ft/s) into a 0..1 intensity factor.
 * SDK persists the LAST touchdown value — callers must consume once per transition.
 * @param {number|null|undefined} normalVelocityFps
 * @returns {number|null}
 */
function touchdownFactorFromNormalVelocity(normalVelocityFps) {
  if (normalVelocityFps == null) return null
  const n = Number(normalVelocityFps)
  if (!Number.isFinite(n)) return null
  // ~10 ft/s ≈ 600 fpm equivalent scale used historically for vertical-speed fallback.
  return Math.min(1, Math.abs(n) / 10)
}

/** Touchdown pulse tuned to former ~25-frame / 0.88 decay at ~50 Hz (~500 ms). */
const TOUCHDOWN_DURATION_MS = 500
const TOUCHDOWN_DECAY_STEPS = 25
const TOUCHDOWN_DECAY_FACTOR = 0.88

function createTouchdownTracker() {
  return {
    // Start unknown so the first already-on-ground sample does not fake a touchdown.
    prevOnGround: null,
    lastAirborneVertSpeedFpm: 0,
    startTime: 0,
    activeUntil: 0,
    startIntensity: 0,
  }
}

/**
 * Time-based touchdown pulse.
 * Prefers fresh normal-velocity when provided; otherwise last airborne vertical speed.
 * Returns intensity as a dynamic factor in 0..1.
 * @param {object} tracker
 * @param {{
 *   onGround: *,
 *   vertSpeedFpm: *,
 *   normalVelocityFactor?: number|null,
 * }} sample
 * @param {number} nowMs
 * @returns {{ intensity: number, triggered: boolean, sinkFpm: number, source: string }}
 */
function updateTouchdown(tracker, sample, nowMs) {
  const onGround = safeNumber(sample.onGround, 0) > 0.5
  const vertSpeedFpm = safeNumber(sample.vertSpeedFpm, tracker.lastAirborneVertSpeedFpm)

  if (!onGround) {
    tracker.lastAirborneVertSpeedFpm = vertSpeedFpm
  }

  // First sample ever: adopt state without synthesizing a landing pulse.
  if (tracker.prevOnGround == null) {
    tracker.prevOnGround = onGround
    return {
      intensity: 0,
      triggered: false,
      sinkFpm: tracker.lastAirborneVertSpeedFpm,
      source: 'init',
    }
  }

  const justTouched = !tracker.prevOnGround && onGround
  tracker.prevOnGround = onGround

  if (justTouched && nowMs >= tracker.activeUntil) {
    const sinkFpm = tracker.lastAirborneVertSpeedFpm
    let startIntensity
    let source = 'vertSpeed'
    if (
      sample.normalVelocityFactor != null
      && Number.isFinite(Number(sample.normalVelocityFactor))
    ) {
      startIntensity = Math.min(1, Math.max(0, Number(sample.normalVelocityFactor)))
      source = 'normalVelocity'
    } else {
      const sinkRate = Math.abs(safeNumber(sinkFpm, 0))
      startIntensity = Math.min(1, sinkRate / 600)
    }
    tracker.startIntensity = startIntensity
    tracker.startTime = nowMs
    tracker.activeUntil = nowMs + TOUCHDOWN_DURATION_MS
    return {
      intensity: tracker.startIntensity,
      triggered: true,
      sinkFpm,
      source,
    }
  }

  if (nowMs < tracker.activeUntil) {
    const progress = Math.min(1, (nowMs - tracker.startTime) / TOUCHDOWN_DURATION_MS)
    const intensity =
      tracker.startIntensity *
      Math.pow(TOUCHDOWN_DECAY_FACTOR, progress * TOUCHDOWN_DECAY_STEPS)
    return {
      intensity: Number.isFinite(intensity) ? intensity : 0,
      triggered: false,
      sinkFpm: tracker.lastAirborneVertSpeedFpm,
      source: 'decay',
    }
  }

  return {
    intensity: 0,
    triggered: false,
    sinkFpm: tracker.lastAirborneVertSpeedFpm,
    source: 'idle',
  }
}

/**
 * Clear only the active pulse envelope (keeps ground / airborne baseline).
 * Prefer resetTouchdownSession when core freshness or aircraft/session changes.
 */
function resetTouchdown(tracker) {
  tracker.startTime = 0
  tracker.activeUntil = 0
  tracker.startIntensity = 0
}

/**
 * Full session reset: no remembered ground edge, no airborne VS, no pulse.
 * First valid core sample after this establishes a baseline without a fake landing.
 */
function resetTouchdownSession(tracker) {
  tracker.prevOnGround = null
  tracker.lastAirborneVertSpeedFpm = 0
  tracker.startTime = 0
  tracker.activeUntil = 0
  tracker.startIntensity = 0
}

/**
 * Refine an in-flight pulse amplitude without starting a second touchdown.
 * Keeps startTime / activeUntil; intensity is re-evaluated at elapsed decay.
 * @param {object} tracker
 * @param {number} newStartIntensity 0..1
 * @param {string} source
 * @param {number} nowMs
 * @returns {{ intensity: number, triggered: boolean, sinkFpm: number, source: string }}
 */
function refineTouchdownPulse(tracker, newStartIntensity, source, nowMs) {
  const next = Math.min(1, Math.max(0, Number(newStartIntensity)))
  if (!Number.isFinite(next)) {
    return {
      intensity: 0,
      triggered: false,
      sinkFpm: tracker.lastAirborneVertSpeedFpm,
      source: 'idle',
    }
  }
  if (!(nowMs < tracker.activeUntil) || !(tracker.startTime > 0)) {
    return {
      intensity: 0,
      triggered: false,
      sinkFpm: tracker.lastAirborneVertSpeedFpm,
      source: 'idle',
    }
  }
  tracker.startIntensity = next
  const progress = Math.min(1, (nowMs - tracker.startTime) / TOUCHDOWN_DURATION_MS)
  const intensity =
    tracker.startIntensity *
    Math.pow(TOUCHDOWN_DECAY_FACTOR, progress * TOUCHDOWN_DECAY_STEPS)
  return {
    intensity: Number.isFinite(intensity) ? intensity : 0,
    triggered: false,
    sinkFpm: tracker.lastAirborneVertSpeedFpm,
    source: source || 'normalVelocity',
  }
}

module.exports = {
  HID_MAX,
  safeNumber,
  buildVibPacket,
  intensityToHidByte,
  intensityToHidByteFine,
  engFxForHandle,
  pistonTurbopropEngineFx,
  jetEngineRpmFx,
  surfaceRoughnessFactor,
  normalizeCompression,
  aggregateContactPoints,
  resolveGroundRoughness,
  touchdownFactorFromNormalVelocity,
  createTouchdownTracker,
  updateTouchdown,
  resetTouchdown,
  resetTouchdownSession,
  refineTouchdownPulse,
  TOUCHDOWN_DURATION_MS,
  TOUCHDOWN_DECAY_STEPS,
  TOUCHDOWN_DECAY_FACTOR,
}
