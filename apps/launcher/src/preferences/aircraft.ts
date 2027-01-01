import { MAX_AIRCRAFT_PROFILES } from './types'
import type {
  AircraftProfile,
  DeviceId,
  EffectKey,
  EffectSettings,
  LauncherPreferences,
  VibrationProfile,
} from './types'

/** Same rule as the bridge: aircraft names are compared without regard to case. */
export function sameModel(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

export function findAircraftProfile(
  prefs: LauncherPreferences,
  model: string,
): AircraftProfile | undefined {
  if (!model) return undefined
  return prefs.aircraftProfiles.find((entry) => sameModel(entry.model, model))
}

/** Give an aircraft its own sliders, starting from the selected general profile. */
export function addAircraftProfile(
  prefs: LauncherPreferences,
  model: string,
): LauncherPreferences {
  if (!model || prefs.aircraftProfiles.length >= MAX_AIRCRAFT_PROFILES || findAircraftProfile(prefs, model)) return prefs
  const base = structuredClone(prefs.profiles[prefs.activeProfile])
  return { ...prefs, aircraftProfiles: [...prefs.aircraftProfiles, { model, ...base }] }
}

export function removeAircraftProfile(
  prefs: LauncherPreferences,
  model: string,
): LauncherPreferences {
  return {
    ...prefs,
    aircraftProfiles: prefs.aircraftProfiles.filter((entry) => !sameModel(entry.model, model)),
  }
}

/** Change one effect, either of an aircraft's own sliders or of the general profile. */
export function changeEffect(
  prefs: LauncherPreferences,
  ownModel: string | null,
  deviceId: DeviceId,
  key: EffectKey,
  patch: Partial<EffectSettings>,
): LauncherPreferences {
  const changed = <T extends Record<DeviceId, VibrationProfile>>(set: T): T => ({
    ...set,
    [deviceId]: { ...set[deviceId], [key]: { ...set[deviceId][key], ...patch } },
  })
  if (ownModel && findAircraftProfile(prefs, ownModel)) {
    return {
      ...prefs,
      aircraftProfiles: prefs.aircraftProfiles.map((entry) => (
        sameModel(entry.model, ownModel) ? changed(entry) : entry
      )),
    }
  }
  const active = prefs.activeProfile
  return { ...prefs, profiles: { ...prefs.profiles, [active]: changed(prefs.profiles[active]) } }
}
