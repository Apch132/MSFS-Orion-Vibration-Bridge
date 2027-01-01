import { normalizeLocale } from '../i18n'
import { getDefaultPreferences } from './defaults'
import { sameModel } from './aircraft'
import {
  CURRENT_SCHEMA_VERSION,
  type AircraftProfile,
  type DeviceId,
  EFFECT_KEYS,
  type ActiveProfile,
  type EffectSettings,
  type LauncherPreferences,
  type ThemePreference,
  type VibrationProfile,
} from './types'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clampIntensity(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(100, Math.max(0, n))
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value
  return fallback
}

function normalizeEffect(raw: unknown, fallback: EffectSettings): EffectSettings {
  if (!isPlainObject(raw)) {
    return { enabled: fallback.enabled, intensity: fallback.intensity }
  }
  return {
    enabled: asBoolean(raw.enabled, fallback.enabled),
    intensity: clampIntensity(raw.intensity, fallback.intensity),
  }
}

function normalizeProfile(raw: unknown, fallback: VibrationProfile): VibrationProfile {
  const src = isPlainObject(raw) ? raw : {}
  const out = {} as VibrationProfile
  for (const key of EFFECT_KEYS) {
    out[key] = normalizeEffect(src[key], fallback[key])
  }
  return out
}

function normalizeDeviceProfiles(
  raw: unknown,
  fallback: Record<DeviceId, VibrationProfile>,
): Record<DeviceId, VibrationProfile> {
  const src = isPlainObject(raw) ? raw : {}
  const looksLegacy = EFFECT_KEYS.some((key) => key in src)
  return {
    throttle: normalizeProfile(
      looksLegacy ? src : src.throttle,
      fallback.throttle,
    ),
    joystick: normalizeProfile(
      looksLegacy ? src : src.joystick,
      fallback.joystick,
    ),
  }
}

/** Same limits as the bridge (lib/bridge/preferences.js). */
const MAX_MODEL_LENGTH = 128
const MAX_AIRCRAFT_PROFILES = 200

/** Broken and duplicate entries are dropped. */
function normalizeAircraftProfiles(
  raw: unknown,
  fallback: Record<DeviceId, VibrationProfile>,
): AircraftProfile[] {
  const out: AircraftProfile[] = []
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (out.length >= MAX_AIRCRAFT_PROFILES) break
    if (!isPlainObject(entry) || typeof entry.model !== 'string') continue
    const model = entry.model.trim().slice(0, MAX_MODEL_LENGTH)
    if (!model || out.some((known) => sameModel(known.model, model))) continue
    out.push({ model, ...normalizeDeviceProfiles(entry, fallback) })
  }
  return out
}

function normalizeTheme(value: unknown, fallback: ThemePreference): ThemePreference {
  if (
    value === 'cockpit' || value === 'a350' || value === 'dark'
    || value === 'light' || value === 'system'
  ) {
    return value
  }
  return fallback
}

function normalizeActiveProfile(value: unknown, fallback: ActiveProfile): ActiveProfile {
  if (value === 'aircraft' || value === 'helicopter') return value
  return fallback
}

function clampConfigWidth(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(520, Math.max(240, Math.round(n)))
}

/**
 * Validate, clamp, fill missing fields, and migrate legacy shared profiles to per-device schema v2.
 * Unknown keys on the root object are ignored. Never throws.
 */
export function validateAndMigratePreferences(raw: unknown): LauncherPreferences {
  const defaults = getDefaultPreferences()

  if (raw == null || typeof raw !== 'object') {
    return defaults
  }

  // Tolerate non-object JSON roots (string, array, number)
  if (Array.isArray(raw) || typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return defaults
  }

  const obj = raw as Record<string, unknown>
  const versionRaw = obj.schemaVersion
  const version = typeof versionRaw === 'number' && Number.isFinite(versionRaw)
    ? Math.trunc(versionRaw)
    : 0

  // Legacy flat profiles are copied to both devices by normalizeDeviceProfiles.
  // Every known/unknown version is normalized into the current schema.
  void version

  const profilesRaw = isPlainObject(obj.profiles) ? obj.profiles : {}
  const appearanceRaw = isPlainObject(obj.appearance) ? obj.appearance : {}
  const hasSavedLocale = Object.prototype.hasOwnProperty.call(appearanceRaw, 'locale')

  const migrated: LauncherPreferences = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    autoStart: asBoolean(obj.autoStart, defaults.autoStart),
    activeProfile: normalizeActiveProfile(obj.activeProfile, defaults.activeProfile),
    profiles: {
      aircraft: normalizeDeviceProfiles(profilesRaw.aircraft, defaults.profiles.aircraft),
      helicopter: normalizeDeviceProfiles(profilesRaw.helicopter, defaults.profiles.helicopter),
    },
    aircraftProfiles: normalizeAircraftProfiles(obj.aircraftProfiles, defaults.profiles.aircraft),
    appearance: {
      theme: normalizeTheme(appearanceRaw.theme, defaults.appearance.theme),
      // First launch (no locale key): keep OS-detected default. Else persist / normalize.
      locale: hasSavedLocale
        ? normalizeLocale(appearanceRaw.locale, defaults.appearance.locale)
        : defaults.appearance.locale,
      reverseStickY: asBoolean(appearanceRaw.reverseStickY, defaults.appearance.reverseStickY),
      configPanelWidthPx: clampConfigWidth(
        appearanceRaw.configPanelWidthPx,
        defaults.appearance.configPanelWidthPx,
      ),
    },
  }

  return migrated
}

export function clonePreferences(prefs: LauncherPreferences): LauncherPreferences {
  return structuredClone(prefs)
}
