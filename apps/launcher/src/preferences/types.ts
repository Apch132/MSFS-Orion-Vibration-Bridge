/** Shared preference types for the desktop launcher (schema v2). */

import type { LocaleCode } from '../i18n'

export type ThemePreference = 'cockpit' | 'a350' | 'dark' | 'light' | 'system'
export const MAX_AIRCRAFT_PROFILES = 200

export type ActiveProfile = 'aircraft' | 'helicopter'
export type DeviceId = 'throttle' | 'joystick'
export type { LocaleCode }

export type EffectSettings = {
  enabled: boolean
  /**
   * Hardware ceiling for this effect, 0..100%.
   * 0 → HID 0, 50 → ~128, 100 → HID 255 (when the dynamic factor is 1).
   * Master multiplies the summed HID contribution last.
   */
  intensity: number
}

export type VibrationProfile = {
  master: EffectSettings
  engine: EffectSettings
  afterburner: EffectSettings
  gear: EffectSettings
  flaps: EffectSettings
  stall: EffectSettings
  gForce: EffectSettings
  speedBrake: EffectSettings
  touchdown: EffectSettings
  groundRoll: EffectSettings
  transonic: EffectSettings
  /** Airframe rumble at high airspeed (propeller aircraft and gliders). */
  highSpeed: EffectSettings
  /** APU rumble while all engines are off. */
  apu: EffectSettings
  /** Short bumps while taxiing, spaced by distance travelled. */
  surfaceBumps: EffectSettings
  /** Wheel braking on the ground. */
  braking: EffectSettings
  /** Wheels sliding over the ground. */
  skid: EffectSettings
  /** Tail touching the ground during rotation or flare. */
  softGround: EffectSettings
  tailStrike: EffectSettings
  reverseThrust: EffectSettings
  takeoffThrust: EffectSettings
}

/** Own sliders of one aircraft type, used whenever that aircraft is loaded. */
export type AircraftProfile = Record<DeviceId, VibrationProfile> & { model: string }

export type HardwareAxisAssignment = {
  deviceId: string
  usagePage: number
  usage: number
  index: number
  invert: boolean
}

export type HardwareAssignment = {
  roll: HardwareAxisAssignment | null
  pitch: HardwareAxisAssignment | null
  yaw: HardwareAxisAssignment | null
  throttle: HardwareAxisAssignment | null
  throttleLeft: HardwareAxisAssignment | null
  throttleRight: HardwareAxisAssignment | null
}

export type LauncherPreferences = {
  schemaVersion: 2
  autoStart: boolean
  hardwareAssignment: HardwareAssignment
  activeProfile: ActiveProfile
  profiles: {
    aircraft: Record<DeviceId, VibrationProfile>
    helicopter: Record<DeviceId, VibrationProfile>
  }
  aircraftProfiles: AircraftProfile[]
  appearance: {
    theme: ThemePreference
    /** UI language. Detected from OS on first launch, then persisted. */
    locale: LocaleCode
    /**
     * UI-only stick display invert.
     * Off (default): push stick → pip up, pull → pip down.
     * On: push → down, pull → up.
     * Does not alter SimConnect data.
     */
    reverseStickY: boolean
    /** Width of the Configuration panel in px (splitter). */
    configPanelWidthPx: number
  }
}

export type EffectKey = keyof VibrationProfile

export const EFFECT_KEYS: EffectKey[] = [
  'master',
  'engine',
  'afterburner',
  'gear',
  'flaps',
  'stall',
  'gForce',
  'speedBrake',
  'touchdown',
  'groundRoll',
  'transonic',
  'highSpeed',
  'apu',
  'surfaceBumps',
  'braking',
  'skid',
  'softGround',
  'tailStrike',
  'reverseThrust',
  'takeoffThrust',
]

export type SaveStatus = 'Saved' | 'Saving…' | 'Error'

export const PREFERENCES_STORE_FILE = 'launcher-preferences.json'
export const PREFERENCES_STORE_KEY = 'preferences'
export const DEVICE_IDS: DeviceId[] = ['throttle', 'joystick']
export const DEVICE_NAMES: Record<DeviceId, string> = {
  throttle: 'Throttle Base II',
  joystick: 'Joystick Base 2',
}
export const CURRENT_SCHEMA_VERSION = 2 as const
