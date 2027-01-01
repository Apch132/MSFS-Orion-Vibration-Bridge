/**
 * Bridge-side preference defaults and validation (CommonJS).
 * CLI uses these defaults; the launcher sends its own validated prefs via updatePreferences.
 * Not read from the Tauri store by the CLI.
 */

'use strict'

const EFFECT_KEYS = [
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
const DEVICE_IDS = ['throttle', 'joystick']

function effect(intensity = 100, enabled = true) {
  return { enabled, intensity }
}

/**
 * Defaults reconstruct historical feel-unit peaks as HID ceilings.
 * At slider S% with dynamicFactor 1: HID ≈ S/100 × 255.
 * Historical peak P feel-units → HID P×2.55 → default S ≈ P when factor max is 1.
 */
function defaultAircraftProfile() {
  return {
    master: effect(100),
    engine: effect(18),
    afterburner: effect(30),
    gear: effect(50),
    flaps: effect(18),
    stall: effect(70),
    gForce: effect(100),
    speedBrake: effect(100),
    touchdown: effect(100),
    groundRoll: effect(40),
    transonic: effect(55),
    highSpeed: effect(100),
    apu: effect(12, false),
    surfaceBumps: effect(40),
    braking: effect(40),
    skid: effect(80),
    softGround: effect(100),
    tailStrike: effect(80),
    reverseThrust: effect(90),
    takeoffThrust: effect(20),
  }
}

function defaultHelicopterProfile() {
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
    apu: effect(12, false),
    surfaceBumps: effect(40),
    braking: effect(40),
    skid: effect(80),
    softGround: effect(100),
    tailStrike: effect(80),
    reverseThrust: effect(0, false),
    takeoffThrust: effect(0, false),
  }
}

function forEachDevice(profile) {
  return Object.fromEntries(
    DEVICE_IDS.map((id) => [id, structuredClone(profile)]),
  )
}

function getDefaultBridgePreferences() {
  return {
    schemaVersion: 2,
    activeProfile: 'aircraft',
    profiles: {
      aircraft: forEachDevice(defaultAircraftProfile()),
      helicopter: forEachDevice(defaultHelicopterProfile()),
    },
    appearance: {
      theme: 'cockpit',
      locale: 'en',
      reverseStickY: false,
      configPanelWidthPx: 520,
    },
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clampIntensity(value, fallback) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(100, Math.max(0, n))
}

function normalizeEffect(raw, fallback) {
  if (!isPlainObject(raw)) {
    return { enabled: fallback.enabled, intensity: fallback.intensity }
  }
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    intensity: clampIntensity(raw.intensity, fallback.intensity),
  }
}

function normalizeProfile(raw, fallback) {
  const src = isPlainObject(raw) ? raw : {}
  const out = {}
  for (const key of EFFECT_KEYS) {
    out[key] = normalizeEffect(src[key], fallback[key])
  }
  return out
}

function normalizeDeviceProfiles(raw, fallback) {
  const src = isPlainObject(raw) ? raw : {}
  const looksLegacy = EFFECT_KEYS.some((key) => key in src)
  return Object.fromEntries(DEVICE_IDS.map((id) => [
    id,
    normalizeProfile(looksLegacy ? src : src[id], fallback[id]),
  ]))
}

function validateBridgePreferences(raw) {
  const defaults = getDefaultBridgePreferences()
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults
  }
  const obj = raw
  const profilesRaw = isPlainObject(obj.profiles) ? obj.profiles : {}
  const appearanceRaw = isPlainObject(obj.appearance) ? obj.appearance : {}
  const theme = appearanceRaw.theme
  return {
    schemaVersion: 2,
    activeProfile: obj.activeProfile === 'helicopter' ? 'helicopter' : 'aircraft',
    profiles: {
      aircraft: normalizeDeviceProfiles(profilesRaw.aircraft, defaults.profiles.aircraft),
      helicopter: normalizeDeviceProfiles(profilesRaw.helicopter, defaults.profiles.helicopter),
    },
    appearance: {
      theme:
        theme === 'dark' || theme === 'light' || theme === 'system' || theme === 'cockpit'
          ? theme
          : defaults.appearance.theme,
      locale: ['fr', 'de'].includes(appearanceRaw.locale) ? appearanceRaw.locale : 'en',
      reverseStickY: typeof appearanceRaw.reverseStickY === 'boolean'
        ? appearanceRaw.reverseStickY
        : defaults.appearance.reverseStickY,
      configPanelWidthPx: (() => {
        const n = Number(appearanceRaw.configPanelWidthPx)
        if (!Number.isFinite(n)) return defaults.appearance.configPanelWidthPx
        return Math.min(520, Math.max(240, Math.round(n)))
      })(),
    },
  }
}

/** Scale a 0..1 dynamic factor by an effect slider into a HID contribution 0..255.
 *  effectOutput = dynamicFactor * (effectSlider / 100) * 255
 */
function scaleEffect(effectSettings, dynamicFactor) {
  if (!effectSettings || !effectSettings.enabled) return 0
  const intensity = clampIntensity(effectSettings.intensity, 100)
  const f = Number(dynamicFactor)
  if (!Number.isFinite(f) || f <= 0) return 0
  const factor = Math.min(1, Math.max(0, f))
  return factor * (intensity / 100) * 255
}

/** Apply Master last: finalOutput = clamp(sum * (master / 100), 0, 255). */
function applyMaster(effectSettings, hidSum) {
  if (!effectSettings || !effectSettings.enabled) return 0
  const intensity = clampIntensity(effectSettings.intensity, 100)
  const n = Number(hidSum)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(255, Math.max(0, n * (intensity / 100)))
}

function activeProfileSettings(preferences, deviceId = 'throttle') {
  const prefs = validateBridgePreferences(preferences)
  return getDeviceProfile(prefs, deviceId)
}

/**
 * Look up a device column from already-validated preferences (no revalidation).
 * @param {object} validatedPrefs
 * @param {string} [deviceId]
 */
function getDeviceProfile(validatedPrefs, deviceId = 'throttle') {
  const profile = validatedPrefs.profiles[validatedPrefs.activeProfile]
    || validatedPrefs.profiles.aircraft
  return profile[deviceId] || profile.throttle
}

module.exports = {
  EFFECT_KEYS,
  getDefaultBridgePreferences,
  validateBridgePreferences,
  scaleEffect,
  applyMaster,
  activeProfileSettings,
  getDeviceProfile,
}
