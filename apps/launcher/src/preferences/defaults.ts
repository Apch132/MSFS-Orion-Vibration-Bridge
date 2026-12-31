import { detectSystemLocale } from '../i18n'
import type { DeviceId, EffectSettings, LauncherPreferences, VibrationProfile } from './types'
import { CURRENT_SCHEMA_VERSION, DEVICE_IDS } from './types'

function effect(intensity = 100, enabled = true): EffectSettings {
  return { enabled, intensity }
}

/**
 * Defaults match historical feel-unit peaks as HID ceilings (see docs/INTENSITY.md).
 * 100% = full HID 255 when dynamicFactor is 1 — not “legacy feel”.
 */
function defaultAircraftProfile(): VibrationProfile {
  return {
    master: effect(100),
    engine: effect(18),
    afterburner: effect(30),
    gear: effect(35),
    flaps: effect(18),
    stall: effect(70),
    gForce: effect(100),
    speedBrake: effect(100),
    touchdown: effect(100),
    groundRoll: effect(40),
    transonic: effect(55),
    highSpeed: effect(100),
    apu: effect(12),
    surfaceBumps: effect(40),
    braking: effect(40),
    skid: effect(80),
    softGround: effect(80),
    tailStrike: effect(80),
  }
}

function defaultHelicopterProfile(): VibrationProfile {
  return {
    master: effect(100),
    engine: effect(40),
    afterburner: effect(0, false),
    gear: effect(45),
    flaps: effect(0, false),
    stall: effect(56),
    gForce: effect(100),
    speedBrake: effect(100),
    touchdown: effect(100),
    groundRoll: effect(40),
    transonic: effect(0, false),
    highSpeed: effect(100),
    apu: effect(12),
    surfaceBumps: effect(40),
    braking: effect(40),
    skid: effect(80),
    softGround: effect(80),
    tailStrike: effect(80),
  }
}

function forEachDevice(profile: VibrationProfile): Record<DeviceId, VibrationProfile> {
  return Object.fromEntries(
    DEVICE_IDS.map((id) => [id, structuredClone(profile)]),
  ) as Record<DeviceId, VibrationProfile>
}

/** Single source of truth for launcher preference defaults (not used by CLI). */
export function getDefaultPreferences(): LauncherPreferences {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    autoStart: false,
    activeProfile: 'aircraft',
    profiles: {
      aircraft: forEachDevice(defaultAircraftProfile()),
      helicopter: forEachDevice(defaultHelicopterProfile()),
    },
    appearance: {
      theme: 'cockpit',
      locale: detectSystemLocale(),
      reverseStickY: false,
      configPanelWidthPx: 520,
    },
  }
}
