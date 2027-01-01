import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MAX_AIRCRAFT_PROFILES } from '../src/preferences/types'
import {
  addAircraftProfile,
  changeEffect,
  findAircraftProfile,
  removeAircraftProfile,
  PreferencesController,
  MemoryPreferencesStorage,
  getDefaultPreferences,
  validateAndMigratePreferences,
} from '../src/preferences/index'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('launcher preferences', () => {
  it('loads defaults when no file exists', async () => {
    const storage = new MemoryPreferencesStorage(null)
    const controller = new PreferencesController(storage, { debounceMs: 20 })
    const prefs = await controller.loadPreferences()
    assert.deepEqual(prefs, getDefaultPreferences())
    assert.equal(prefs.appearance.theme, 'cockpit')
    assert.equal(prefs.autoStart, false)
  })

  it('ignores the removed stall warning threshold in stored preferences', () => {
    const prefs = getDefaultPreferences()
    const legacy = {
      ...prefs,
      profiles: {
        ...prefs.profiles,
        aircraft: {
          ...prefs.profiles.aircraft,
          throttle: {
            ...prefs.profiles.aircraft.throttle,
            stallWarningThreshold: 25,
          },
        },
      },
    }
    const validated = validateAndMigratePreferences(legacy)
    assert.equal('stallWarningThreshold' in validated.profiles.aircraft.throttle, false)
  })

  it('clamps intensities to 0..100', () => {
    const raw = getDefaultPreferences()
    raw.profiles.aircraft.throttle.engine.intensity = 50
    const ok = validateAndMigratePreferences(raw)
    assert.equal(ok.profiles.aircraft.throttle.engine.intensity, 50)

    raw.profiles.aircraft.throttle.engine.intensity = -12
    assert.equal(validateAndMigratePreferences(raw).profiles.aircraft.throttle.engine.intensity, 0)

    raw.profiles.aircraft.throttle.engine.intensity = 140
    assert.equal(validateAndMigratePreferences(raw).profiles.aircraft.throttle.engine.intensity, 100)
  })

  it('recovers from corrupt payloads', () => {
    assert.deepEqual(validateAndMigratePreferences(null), getDefaultPreferences())
    assert.deepEqual(validateAndMigratePreferences('not-json-object'), getDefaultPreferences())
    assert.deepEqual(validateAndMigratePreferences([1, 2, 3]), getDefaultPreferences())
    assert.deepEqual(validateAndMigratePreferences(42), getDefaultPreferences())
  })

  it('fills missing fields from defaults', () => {
    const partial = {
      activeProfile: 'helicopter',
      profiles: {
        aircraft: {
          master: { enabled: true, intensity: 40 },
        },
      },
    }
    const prefs = validateAndMigratePreferences(partial)
    assert.equal(prefs.schemaVersion, 2)
    assert.equal(prefs.activeProfile, 'helicopter')
    assert.equal(prefs.profiles.aircraft.throttle.master.intensity, 40)
    assert.equal(prefs.profiles.aircraft.throttle.engine.intensity, 18)
    assert.equal(prefs.profiles.aircraft.throttle.gForce.intensity, 100)
    assert.equal(prefs.profiles.helicopter.throttle.master.enabled, true)
    assert.equal(prefs.appearance.theme, 'cockpit')
    assert.equal(prefs.autoStart, false)
  })

  it('persists and validates the AutoStart preference', () => {
    assert.equal(validateAndMigratePreferences({ autoStart: true }).autoStart, true)
    assert.equal(validateAndMigratePreferences({ autoStart: 'true' }).autoStart, false)
  })

  it('migrates objects without schemaVersion into per-device schema v2', () => {
    const legacy = {
      activeProfile: 'aircraft',
      profiles: {
        aircraft: {
          throttle: getDefaultPreferences().profiles.aircraft.throttle,
          joystick: getDefaultPreferences().profiles.aircraft.joystick,
        },
        helicopter: {
          throttle: getDefaultPreferences().profiles.helicopter.throttle,
          joystick: getDefaultPreferences().profiles.helicopter.joystick,
        },
      },
      appearance: { theme: 'dark' },
    }
    const prefs = validateAndMigratePreferences(legacy)
    assert.equal(prefs.schemaVersion, 2)
    assert.equal(prefs.appearance.theme, 'dark')
  })

  it('copies legacy shared effect settings to both device columns', () => {
    const prefs = validateAndMigratePreferences({
      schemaVersion: 1,
      profiles: {
        aircraft: {
          engine: { enabled: false, intensity: 23 },
        },
        helicopter: {
          engine: { enabled: true, intensity: 64 },
        },
      },
      appearance: { configPanelWidthPx: 360 },
    })
    for (const device of ['throttle', 'joystick'] as const) {
      assert.deepEqual(prefs.profiles.aircraft[device].engine, { enabled: false, intensity: 23 })
      assert.deepEqual(prefs.profiles.helicopter[device].engine, { enabled: true, intensity: 64 })
    }
    assert.equal(prefs.appearance.configPanelWidthPx, 360)
  })

  it('keeps aircraft and helicopter profiles independent', async () => {
    const storage = new MemoryPreferencesStorage(null)
    const controller = new PreferencesController(storage, { debounceMs: 15 })
    await controller.loadPreferences()

    controller.updatePreferences((current) => ({
      ...current,
      activeProfile: 'aircraft',
      profiles: {
        ...current.profiles,
        aircraft: {
          ...current.profiles.aircraft,
          throttle: {
            ...current.profiles.aircraft.throttle,
            engine: { enabled: true, intensity: 33 },
          },
        },
      },
    }))

    controller.updatePreferences((current) => ({
      ...current,
      activeProfile: 'helicopter',
      profiles: {
        ...current.profiles,
        helicopter: {
          ...current.profiles.helicopter,
          throttle: {
            ...current.profiles.helicopter.throttle,
            engine: { enabled: true, intensity: 77 },
          },
        },
      },
    }))

    await controller.flushPendingSave()
    const prefs = controller.getPreferences()
    assert.equal(prefs.profiles.aircraft.throttle.engine.intensity, 33)
    assert.equal(prefs.profiles.helicopter.throttle.engine.intensity, 77)
  })

  it('keeps each device profile independent within an aircraft profile', () => {
    const prefs = getDefaultPreferences()
    prefs.profiles.aircraft.throttle.engine.intensity = 21
    prefs.profiles.aircraft.joystick.engine.intensity = 72

    const migrated = validateAndMigratePreferences(prefs)
    assert.equal(migrated.profiles.aircraft.throttle.engine.intensity, 21)
    assert.equal(migrated.profiles.aircraft.joystick.engine.intensity, 72)
  })

  it('resets completely to defaults', async () => {
    const storage = new MemoryPreferencesStorage(null)
    const controller = new PreferencesController(storage, { debounceMs: 10 })
    await controller.loadPreferences()
    controller.updatePreferences((current) => ({
      ...current,
      appearance: { ...current.appearance, theme: 'light' },
      profiles: {
        ...current.profiles,
        aircraft: {
          ...current.profiles.aircraft,
          throttle: {
            ...current.profiles.aircraft.throttle,
            master: { enabled: false, intensity: 10 },
          },
        },
      },
    }))
    await controller.resetPreferences()
    assert.deepEqual(controller.getPreferences(), getDefaultPreferences())
  })

  it('debounces rapid changes into one coherent final save', async () => {
    const storage = new MemoryPreferencesStorage(null)
    const controller = new PreferencesController(storage, { debounceMs: 40 })
    await controller.loadPreferences()

    for (let i = 1; i <= 8; i++) {
      controller.updatePreferences((current) => ({
        ...current,
        profiles: {
          ...current.profiles,
          aircraft: {
            ...current.profiles.aircraft,
            throttle: {
              ...current.profiles.aircraft.throttle,
              master: { enabled: true, intensity: i * 10 },
            },
          },
        },
      }))
    }

    await sleep(20)
    assert.equal(controller.getSaveCount(), 0)
    await sleep(50)
    await controller.flushPendingSave()

    assert.ok(controller.getSaveCount() >= 1)
    assert.equal(controller.getPreferences().profiles.aircraft.throttle.master.intensity, 80)
    const stored = storage.snapshot() as { profiles: { aircraft: { throttle: { master: { intensity: number } } } } }
    assert.equal(stored.profiles.aircraft.throttle.master.intensity, 80)
  })

  it('ignores unknown keys without crashing', () => {
    const prefs = validateAndMigratePreferences({
      schemaVersion: 1,
      extraFutureField: { nested: true },
      appearance: { theme: 'system', unused: 1 },
      profiles: {
        aircraft: {
          throttle: {
            master: { enabled: true, intensity: 55, mystery: true },
            engine: { enabled: true, intensity: 20 },
          },
        },
      },
    })
    assert.equal(prefs.appearance.theme, 'system')
    assert.equal(prefs.profiles.aircraft.throttle.master.intensity, 55)
    assert.equal(prefs.profiles.aircraft.throttle.flaps.intensity, 18)
  })

  it('clamps config panel width to 240..520', () => {
    const tooNarrow = validateAndMigratePreferences({
      schemaVersion: 1,
      appearance: { configPanelWidthPx: 100 },
    })
    assert.equal(tooNarrow.appearance.configPanelWidthPx, 240)

    const tooWide = validateAndMigratePreferences({
      schemaVersion: 1,
      appearance: { configPanelWidthPx: 900 },
    })
    assert.equal(tooWide.appearance.configPanelWidthPx, 520)

    const ok = validateAndMigratePreferences({
      schemaVersion: 1,
      appearance: { configPanelWidthPx: 400 },
    })
    assert.equal(ok.appearance.configPanelWidthPx, 400)

    const missing = validateAndMigratePreferences({ schemaVersion: 1 })
    assert.equal(missing.appearance.configPanelWidthPx, 520)
  })

  it('gives one aircraft its own sliders without touching the general ones', () => {
    const start = changeEffect(getDefaultPreferences(), null, 'joystick', 'engine', { intensity: 33 })
    let prefs = addAircraftProfile(start, 'A359')
    assert.equal(findAircraftProfile(prefs, 'a359')?.joystick.engine.intensity, 33)
    assert.equal(addAircraftProfile(prefs, 'A359'), prefs)

    prefs = changeEffect(prefs, 'A359', 'joystick', 'engine', { intensity: 70 })
    assert.equal(findAircraftProfile(prefs, 'A359')?.joystick.engine.intensity, 70)
    assert.equal(findAircraftProfile(prefs, 'A359')?.throttle.engine.intensity, start.profiles.aircraft.throttle.engine.intensity)
    assert.equal(prefs.profiles.aircraft.joystick.engine.intensity, 33)
    assert.equal(findAircraftProfile(prefs, 'B738'), undefined)
    assert.equal(findAircraftProfile(prefs, ''), undefined)

    assert.deepEqual(validateAndMigratePreferences(structuredClone(prefs)), prefs)
    assert.deepEqual(removeAircraftProfile(prefs, 'A359').aircraftProfiles, [])
  })

  it('prevents exceeding the aircraft profile limit and permits creation after deletion', () => {
    let prefs = getDefaultPreferences()
    for (let i = 0; i < MAX_AIRCRAFT_PROFILES; i++) prefs = addAircraftProfile(prefs, `TEST-${i}`)
    assert.equal(prefs.aircraftProfiles.length, MAX_AIRCRAFT_PROFILES)
    assert.equal(addAircraftProfile(prefs, 'EXTRA'), prefs)
    assert.deepEqual(validateAndMigratePreferences(prefs), prefs)
    prefs = removeAircraftProfile(prefs, 'TEST-0')
    prefs = addAircraftProfile(prefs, 'EXTRA')
    assert.equal(prefs.aircraftProfiles.length, MAX_AIRCRAFT_PROFILES)
    assert.ok(findAircraftProfile(prefs, 'EXTRA'))
  })

  it('starts without own aircraft sliders for settings saved before they existed', () => {
    const { aircraftProfiles: _unused, ...old } = getDefaultPreferences()
    assert.deepEqual(validateAndMigratePreferences(old).aircraftProfiles, [])
  })

  it('keeps the A350 theme', () => {
    const prefs = getDefaultPreferences()
    prefs.appearance.theme = 'a350'
    assert.equal(validateAndMigratePreferences(prefs).appearance.theme, 'a350')
  })
})
