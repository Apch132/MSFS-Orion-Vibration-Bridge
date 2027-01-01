/**
 * Keeps the grips silent while a flight is loading. The simulator then reports made-up
 * values: a parked aircraft without gravity, 542 kt in the air and 0 kt on the ground one
 * sample later, engines that jump from off to idle. The cues would take them for a
 * touchdown, a shutdown or an engine start.
 */

'use strict'

const { safeNumber } = require('../vibration-core')

/** Silence after the last implausible sample. */
const SETTLE_MS = 3000
/** No aircraft gains or loses this much from one haptic tick to the next. */
const SPEED_JUMP_KT = 30
/** Engines of a parked aircraft spool up within many seconds, not at once. */
const N2_JUMP = 15
const STANDSTILL_KT = 1

function createLoadingGuard() {
  return { last: null, holdUntil: null }
}

/** Returns true while the values look like a loading flight. Call once per haptic tick. */
function isLoading(guard, state, nowMs) {
  const speed = safeNumber(state.groundSpeedKnots)
  const parked = safeNumber(state.onGround) > 0.5 && Math.abs(speed) < STANDSTILL_KT
  const n2 = [1, 2, 3, 4].map((n) => state[`engN2_${n}`])
  const last = guard.last
  guard.last = { speed, n2 }

  const weightless = parked && Math.abs(safeNumber(state.gForce, 1)) < 0.01
  const speedJump = last != null && Math.abs(speed - last.speed) > SPEED_JUMP_KT
  const engineJump = last != null && parked && n2.some((value, i) => (
    value != null && last.n2[i] != null
      && Math.abs(safeNumber(value) - safeNumber(last.n2[i])) > N2_JUMP
  ))
  if (weightless || speedJump || engineJump) guard.holdUntil = nowMs + SETTLE_MS
  if (guard.holdUntil == null || nowMs >= guard.holdUntil) {
    guard.holdUntil = null
    return false
  }
  return true
}

module.exports = { createLoadingGuard, isLoading, SETTLE_MS }
