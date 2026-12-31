'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  protocolCandidates,
  openSimConnectPreferred,
  OPTIONAL_FLOAT_VARS,
  OPTIONAL_GROUPS,
  CORE_FLOAT_VARS,
  createInitialFlightState,
  resetOptionalFlightState,
  resetOptionalGroup,
  findOptionalGroupByDefOrReq,
} = require('../lib/bridge/simvars')
const {
  surfaceRoughnessFactor,
  normalizeCompression,
  jetEngineRpmFx,
  aggregateContactPoints,
  resolveGroundRoughness,
  touchdownFactorFromNormalVelocity,
  updateTouchdown,
  createTouchdownTracker,
  intensityToHidByte,
} = require('../lib/vibration-core')
const {
  computeMotorIntensities,
  computeGroundRollFactor,
} = require('../lib/bridge/compute')
const { getDefaultBridgePreferences } = require('../lib/bridge/preferences')
const { buildTelemetrySnapshot } = require('../lib/bridge/telemetry')

describe('simvars protocol selection', () => {
  it('prefers SunRise then KittyHawk then FSX_SP2', () => {
    const list = protocolCandidates({ SunRise: 6, KittyHawk: 5, FSX_SP2: 4 })
    assert.deepEqual(list.map((c) => c.label), ['SunRise', 'KittyHawk', 'FSX_SP2'])
  })

  it('opens with the first successful protocol', async () => {
    const attempts = []
    const sc = {
      Protocol: { SunRise: 6, KittyHawk: 5, FSX_SP2: 4 },
      async open(_name, protocol) {
        attempts.push(protocol)
        if (protocol === 6) throw new Error('sunrise unavailable')
        return { recvOpen: { applicationName: 'Mock' }, handle: {} }
      },
    }
    const result = await openSimConnectPreferred(sc, 'test')
    assert.deepEqual(attempts, [6, 5])
    assert.equal(result.protocolLabel, 'KittyHawk')
  })

  it('fails cleanly when every protocol rejects', async () => {
    const sc = {
      Protocol: { SunRise: 6, KittyHawk: 5, FSX_SP2: 4 },
      async open() {
        throw new Error('offline')
      },
    }
    await assert.rejects(() => openSimConnectPreferred(sc, 'test'), /offline/)
  })
})

describe('optional simvar groups', () => {
  it('starts optional keys as null, not zero', () => {
    const state = createInitialFlightState()
    assert.equal(state.surfaceType, null)
    assert.equal(state.accelBodyX, null)
    assert.equal(state.contactCompression0, null)
    assert.equal(state.masterWarningActive, null)
    assert.equal(state.touchdownNormalVelocity, null)
    assert.ok(CORE_FLOAT_VARS.length > 10)
    assert.ok(OPTIONAL_GROUPS.length >= 8)
    assert.ok(OPTIONAL_FLOAT_VARS.some((row) => row[0] === 'SURFACE TYPE'))
    assert.ok(OPTIONAL_FLOAT_VARS.some((row) => row[0] === 'ROTATION ACCELERATION BODY X'))
  })

  it('isolates reset of a single optional group', () => {
    const state = createInitialFlightState()
    state.surfaceType = 0
    state.accelBodyX = 1
    state._optionalGroups.surface_global = 'active'
    state._optionalGroups.accel = 'active'
    state._optionalSimVarsActive = true
    const surface = OPTIONAL_GROUPS.find((g) => g.id === 'surface_global')
    resetOptionalGroup(state, surface)
    assert.equal(state.surfaceType, null)
    assert.equal(state.accelBodyX, 1)
    assert.equal(state._optionalGroups.surface_global, 'disabled')
    assert.equal(state._optionalGroups.accel, 'active')
    assert.equal(state._optionalSimVarsActive, true)
  })

  it('maps defId and reqId to groups', () => {
    assert.equal(findOptionalGroupByDefOrReq(13)?.id, 'accel')
    assert.equal(findOptionalGroupByDefOrReq(16)?.id, 'touchdown_diag')
    assert.equal(findOptionalGroupByDefOrReq(999), null)
  })

  it('resetOptionalFlightState clears all optional keys', () => {
    const state = createInitialFlightState()
    state.surfaceType = 4
    state.engPctMaxRpm1 = 0
    resetOptionalFlightState(state)
    assert.equal(state.surfaceType, null)
    assert.equal(state.engPctMaxRpm1, null)
  })
})

describe('haptic helpers for optional physics', () => {
  it('maps surface types and rejects missing samples', () => {
    assert.equal(surfaceRoughnessFactor(null), null)
    assert.equal(surfaceRoughnessFactor(0), 0.35)
    assert.equal(surfaceRoughnessFactor(3), 1)
    assert.ok(surfaceRoughnessFactor(99) > 0)
  })

  it('normalizes compression position and percent scales', () => {
    assert.equal(normalizeCompression(null), null)
    assert.equal(normalizeCompression(0), 0)
    assert.equal(normalizeCompression(0.25), 0.25)
    assert.equal(normalizeCompression(50), 0.5)
  })

  it('prefers GENERAL ENG PCT MAX RPM for jet normalization; zero is valid', () => {
    assert.equal(jetEngineRpmFx(9000, true, 40), 0.4)
    assert.equal(jetEngineRpmFx(9000, true, 0), 0)
    assert.equal(jetEngineRpmFx(5000, true, null), 0.5)
    assert.equal(jetEngineRpmFx(5000, false, 80), 0)
  })

  it('aggregates anonymous contact probes without assuming geometry', () => {
    const agg = aggregateContactPoints({
      contactOnGround0: 1,
      contactOnGround1: 0,
      contactOnGround2: null,
      contactSurfaceType0: 3,
      contactSurfaceType1: 0,
      contactSkidFactor0: 0.2,
      contactCompression0: 0.1,
      contactCompression1: 0,
    })
    assert.equal(agg.anyOnGround, true)
    assert.equal(agg.contactCount, 1)
    assert.equal(agg.meanRoughness, 1)
    assert.ok(agg.meanSkid > 0)
    assert.ok(agg.compressionSum != null)
  })

  it('resolves roughness contact → global → null', () => {
    assert.equal(
      resolveGroundRoughness({
        contactOnGround0: 1,
        contactSurfaceType0: 0,
        surfaceType: 3,
      }),
      0.35,
    )
    assert.equal(
      resolveGroundRoughness({
        surfaceType: 0,
        surfaceInfoValid: 1,
      }),
      0.35,
    )
    assert.equal(
      resolveGroundRoughness({
        surfaceType: 0,
        surfaceInfoValid: 0,
      }),
      null,
    )
  })

  it('converts touchdown normal velocity once-scale', () => {
    assert.equal(touchdownFactorFromNormalVelocity(null), null)
    assert.equal(touchdownFactorFromNormalVelocity(5), 0.5)
    assert.equal(touchdownFactorFromNormalVelocity(20), 1)
  })

  it('prefers normal-velocity factor on touchdown transition', () => {
    const tracker = createTouchdownTracker()
    tracker.prevOnGround = false
    tracker.lastAirborneVertSpeedFpm = -100
    const td = updateTouchdown(tracker, {
      onGround: 1,
      vertSpeedFpm: -100,
      normalVelocityFactor: 0.8,
    }, 1000)
    assert.equal(td.triggered, true)
    assert.equal(td.source, 'normalVelocity')
    assert.equal(td.intensity, 0.8)
  })
})

describe('ground-roll / touchdown / accel compute', () => {
  const deviceConfig = [{
    id: 'joystick',
    motors: [{ label: 'F16 JGRIP', engineIdx: null }],
  }]

  function baseMeta() {
    return {
      lastEngineType: -1,
      lastEnginesRunning: -1,
      lastAccelMag: 0,
      lastRotAccelMag: 0,
      lastCompressionSum: null,
      touchdownTransition: null,
      touchdownAssociationMs: 250,
    }
  }

  function run(stateOverrides, metaOverrides = {}, nowMs = 1000) {
    return computeMotorIntensities({
      state: {
        onGround: 1,
        groundSpeedKnots: 60,
        numberOfEngines: 1,
        engCombustion1: 0,
        engineRpm1: 0,
        apuPctRpm: 0,
        engineType: 1,
        surfaceType: null,
        vertSpeedFpm: 0,
        ...stateOverrides,
      },
      preferences: getDefaultBridgePreferences(),
      touchdown: createTouchdownTracker(),
      nowMs,
      meta: { ...baseMeta(), ...metaOverrides },
      deviceConfig,
    })
  }

  it('produces ground-roll with engines off', () => {
    const out = run({})
    assert.ok(out['F16 JGRIP'] > 0)
  })

  it('does not produce ground-roll in flight', () => {
    assert.equal(computeGroundRollFactor({
      onGround: 0,
      groundSpeedKnots: 120,
      surfaceType: 3,
    }), 0)
  })

  it('scales bumpy grass above smooth concrete at equal ground speed', () => {
    const concrete = computeGroundRollFactor({
      onGround: 1,
      groundSpeedKnots: 80,
      surfaceType: 0,
      surfaceInfoValid: 1,
    })
    const bumpy = computeGroundRollFactor({
      onGround: 1,
      groundSpeedKnots: 80,
      surfaceType: 3,
      surfaceInfoValid: 1,
    })
    assert.ok(bumpy > concrete)
  })

  it('makes rough ground clearly stronger than pavement at taxi speed', () => {
    const at = (surfaceType) => computeGroundRollFactor({
      onGround: 1, groundSpeedKnots: 15, surfaceType, surfaceInfoValid: 1,
    })
    assert.ok(at(1) > at(4) * 2) // grass vs asphalt
    assert.ok(at(3) > at(1)) // bumpy grass vs grass
  })

  it('uses per-contact surface when that contact is on ground', () => {
    const factor = computeGroundRollFactor({
      onGround: 1,
      groundSpeedKnots: 80,
      surfaceType: 0,
      contactOnGround0: 1,
      contactSurfaceType0: 3,
    })
    const globalBumpy = computeGroundRollFactor({
      onGround: 1,
      groundSpeedKnots: 80,
      surfaceType: 3,
      surfaceInfoValid: 1,
    })
    assert.ok(Math.abs(factor - globalBumpy) < 1e-9)
  })

  it('is silent while standing or creeping', () => {
    assert.equal(computeGroundRollFactor({
      onGround: 1,
      groundSpeedKnots: 3,
      surfaceType: 3,
    }), 0)
  })

  it('saturates HID bytes 0–255 with master at 0', () => {
    const prefs = getDefaultBridgePreferences()
    prefs.profiles.aircraft.joystick.master.intensity = 0
    const out = computeMotorIntensities({
      state: {
        onGround: 1,
        groundSpeedKnots: 100,
        numberOfEngines: 1,
        engCombustion1: 1,
        engineRpm1: 8000,
        engineType: 1,
        engPctMaxRpm1: 90,
        gForce: 5,
        stallWarning: 1,
      },
      preferences: prefs,
      touchdown: createTouchdownTracker(),
      nowMs: 1000,
      meta: baseMeta(),
      deviceConfig,
    })
    assert.equal(out['F16 JGRIP'], 0)
    assert.equal(intensityToHidByte(out['F16 JGRIP']), 0)
  })

  it('does not treat null accel as zero buffet', () => {
    const meta = baseMeta()
    const out = run({
      engCombustion1: 1,
      engineRpm1: 1000,
      engPctMaxRpm1: 10,
      accelBodyX: null,
      accelBodyY: null,
      accelBodyZ: null,
      gForce: 1,
      stallWarning: 0,
      groundSpeedKnots: 0,
    }, meta)
    assert.equal(meta.lastAccelMag, 0)
    assert.ok(out['F16 JGRIP'] >= 0)
  })

  it('multi-engine jet uses pct max rpm independently', () => {
    const out = computeMotorIntensities({
      state: {
        onGround: 0,
        groundSpeedKnots: 0,
        numberOfEngines: 2,
        engCombustion1: 1,
        engCombustion2: 1,
        engineRpm1: 9000,
        engineRpm2: 9000,
        engPctMaxRpm1: 20,
        engPctMaxRpm2: 80,
        engineType: 1,
        gForce: 1,
      },
      preferences: getDefaultBridgePreferences(),
      touchdown: createTouchdownTracker(),
      nowMs: 1000,
      meta: baseMeta(),
      deviceConfig: [{
        id: 'throttle',
        motors: [
          { label: 'L', engineIdx: 0 },
          { label: 'R', engineIdx: 1 },
        ],
      }],
    })
    assert.ok(out.R > out.L)
  })

  it('helicopter freewheel softens engine coupling path', () => {
    const engaged = run({
      engCombustion1: 1,
      engineType: 3,
      rotorRpmPct: 100,
      freewheelEngaged1: 1,
      groundSpeedKnots: 0,
      onGround: 0,
    })
    const free = run({
      engCombustion1: 1,
      engineType: 3,
      rotorRpmPct: 100,
      freewheelEngaged1: 0,
      groundSpeedKnots: 0,
      onGround: 0,
    })
    assert.ok(engaged['F16 JGRIP'] >= free['F16 JGRIP'])
  })

  it('unpowered glider skips engine rumble', () => {
    const out = run({
      engCombustion1: 1,
      engineType: 2,
      engineRpm1: 0,
      groundSpeedKnots: 0,
      onGround: 0,
      airspeedKnots: 40,
    })
    assert.equal(out['F16 JGRIP'], 0)
  })

  it('associates touchdown normal velocity only when it differs from pre-transition cache', () => {
    const tracker = createTouchdownTracker()
    tracker.prevOnGround = false
    tracker.lastAirborneVertSpeedFpm = -50
    const meta = {
      ...baseMeta(),
      touchdownTransition: {
        atMono: 5000,
        preTransitionNormalVelocity: 1,
        compressionBaseline: 0,
        normalApplied: false,
        compressionApplied: false,
      },
    }
    const out = computeMotorIntensities({
      state: {
        onGround: 1,
        groundSpeedKnots: 0,
        numberOfEngines: 1,
        engCombustion1: 1,
        engineRpm1: 1000,
        engPctMaxRpm1: 10,
        engineType: 1,
        touchdownNormalVelocity: 8,
        vertSpeedFpm: -50,
        gForce: 1,
      },
      preferences: getDefaultBridgePreferences(),
      validatedPreferences: getDefaultBridgePreferences(),
      touchdown: tracker,
      nowMs: 5000,
      meta,
      deviceConfig,
    })
    assert.equal(meta.touchdownTransition.normalApplied, true)
    assert.ok(out['F16 JGRIP'] > 0)
  })
})

describe('telemetry optional warnings', () => {
  it('exposes master warning/caution as null/false/true', () => {
    assert.equal(buildTelemetrySnapshot({}).aircraftState.masterWarning, null)
    assert.equal(
      buildTelemetrySnapshot({ masterWarningActive: 0 }).aircraftState.masterWarning,
      false,
    )
    assert.equal(
      buildTelemetrySnapshot({ masterCautionActive: 1 }).aircraftState.masterCaution,
      true,
    )
  })
})
