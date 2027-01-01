/** Small curve helpers shared by the time-based haptic cues. */

'use strict'

const { safeNumber } = require('../vibration-core')

function clampFactor(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(1, n)
}

/** Turns a linear 0..1 ramp into a soft S-curve. */
function smooth(x) {
  return (1 - Math.cos(Math.PI * x)) / 2
}

/** Smooth 0 → 1 → 0 curve, like a gear strut compressing and springing back. */
function swell(nowMs, startedAt, riseMs, fallMs) {
  if (startedAt == null) return 0
  const t = nowMs - startedAt
  if (t < 0 || t >= riseMs + fallMs) return 0
  return smooth(t < riseMs ? t / riseMs : 1 - (t - riseMs) / fallMs)
}

/** Moves a 0..1 level towards 0 or 1 in a fixed time. */
function slew(level, up, dtMs, riseMs, fallMs) {
  return clampFactor(safeNumber(level) + (up ? dtMs / riseMs : -dtMs / fallMs))
}

/** Slow, irregular waves between 1 - depth and 1, so that a long shake never feels like a motor. */
function waves(nowMs, depth, offsetMs = 0) {
  const t = nowMs + offsetMs
  const wave = 0.6 * Math.sin(t / 410) + 0.4 * Math.sin(t / 157 + 1)
  return 1 - depth * (1 - wave) / 2
}

module.exports = { clampFactor, smooth, swell, slew, waves }
