'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { createBridge } = require('../lib/bridge/create-bridge')
const { SETTLE_MS } = require('../lib/bridge/loading-guard')

const PARKED = {
  onGround: 1, groundSpeedKnots: 0, airspeedKnots: 0, vertSpeedFpm: 0, gForce: 1,
  engineType: 1, numberOfEngines: 2, engCombustion1: 0, engCombustion2: 0,
  engN2_1: 0, engN2_2: 0, engStarter1: 0, engStarter2: 0,
}

/** Runs a bridge without hardware; `run` returns the strongest grip value of that time. */
async function createRun(t) {
  let clock = 1000
  const bridge = createBridge({
    hid: { devices: () => [], HID: class {} },
    simconnect: { Protocol: { SunRise: 6 }, open: async () => { throw new Error('offline') } },
    autoConnectSim: false,
    now: () => clock,
    wallNow: () => clock,
  })
  await bridge.start()
  t.after(() => bridge.stop())
  const run = (ms, sample) => {
    let peak = 0
    for (let passed = 0; passed < ms; passed += 20) {
      clock += 20
      bridge.ingestSimSample(typeof sample === 'function' ? sample(passed) : sample)
      peak = Math.max(peak, ...Object.values(bridge.getMotorIntensities()))
    }
    return peak
  }
  // The simulator sends nothing for a while.
  run.gap = (ms) => {
    clock += ms
    bridge._internals.sendVibration()
  }
  return run
}

describe('loading screen', () => {
  it('stays silent through the values recorded while an A350 flight loaded', async (t) => {
    const run = await createRun(t)
    const lit = { engCombustion1: 1, engCombustion2: 1 }
    const phases = [
      [5000, { ...PARKED, ...lit, onGround: 0, groundSpeedKnots: 542, engN2_1: 41, engN2_2: 41 }],
      [2000, { ...PARKED, ...lit, vertSpeedFpm: -300, engN2_1: 56, engN2_2: 56 }],
      [9000, { ...PARKED, ...lit, gForce: 0, engN2_1: 56, engN2_2: 56 }],
      [20000, (ms) => ({
        ...PARKED, gForce: 0, engN2_1: 56 - ms / 410, engN2_2: 56 - ms / 410,
      })],
      [15000, { ...PARKED, engStarter1: 1, engN2_1: 28.5, engN2_2: 3 }],
      [10000, { ...PARKED, ...lit, engN2_1: 56, engN2_2: 56 }],
    ]
    for (const [i, [ms, sample]] of phases.entries()) {
      assert.ok(run(ms, sample) < 1, `phase ${i}`)
    }
  })

  it('stays silent when the values jump during a gap without data', async (t) => {
    const run = await createRun(t)
    const lit = { engCombustion1: 1, engCombustion2: 1, engN2_1: 56, engN2_2: 56 }
    assert.ok(run(5000, { ...PARKED, ...lit }) < 1)
    run.gap(28000)
    assert.ok(run(5000, PARKED) < 1)
  })

  it('lets a real engine start through once the flight has settled', async (t) => {
    const run = await createRun(t)
    run(1000, { ...PARKED, gForce: 0 })
    run(SETTLE_MS + 1000, PARKED)
    const peak = run(30000, (ms) => ({
      ...PARKED, engStarter1: 1, engN2_1: ms / 1000, engCombustion1: ms > 22000 ? 1 : 0,
    }))
    assert.ok(peak > 20, `peak ${peak}`)
  })

  it('does not mute a touchdown with hard braking', async (t) => {
    const run = await createRun(t)
    const flying = { ...PARKED, engCombustion1: 1, engCombustion2: 1, engN2_1: 60, engN2_2: 60 }
    run(2000, { ...flying, onGround: 0, groundSpeedKnots: 140, airspeedKnots: 140, vertSpeedFpm: -500 })
    const peak = run(1000, (ms) => ({ ...flying, groundSpeedKnots: 140 - ms / 100, airspeedKnots: 140 }))
    assert.ok(peak > 60, `peak ${peak}`)
  })
})
