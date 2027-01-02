# Changelog

## 1.2.1 — January 2027

- Physical USB axis diagnostics for Joystick Base 2 and Throttle Base II, decoded from each device HID report descriptor.
- Controls panel split into Hardware and Simulator sources; unavailable data is not shown as a fake neutral value.
- Hardware diagnostics run in the bridge-host independently of SimConnect and of the Start/Stop vibration loop.
- Pull-request Windows qualification, pinned GitHub Actions, and a manually triggered publication workflow.
- No live Orion 2 validation is claimed for this source revision. See `docs/HARDWARE_VALIDATION.md`.

## 1.2.0 — January 2027

- Tag only, no binary release. Merge of [PR #6](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/6) by [T3flon](https://github.com/T3flon).
- iniBuilds A350 engine, APU and main-gear bay fire cues; overspeed vibration; reduced paved-taxi vibration.
- See [v1.2.0 notes](docs/RELEASE_NOTES_v1.2.0.md).

## 1.1.0 — January 2027

- Ground and taxi haptics, per-wheel touchdown with fallback, engine cues, reverse thrust and independent FLX/TOGA slider.
- Refined event detection, loading guard and optional SimVars; German translations.
- Per-aircraft profiles and optional A350 monitor theme; calculated haptic telemetry and heading tape fix.
- Explicit calculated-monitor labeling, profile limit enforcement, and FLX/TOGA monitor grouping.
- Contributions by [T3flon](https://github.com/T3flon) ([#4](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/4), [#5](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/5)).

The RC passed 233 automated tests and Windows packaging/installed-runtime checks; the final build repeats these gates before publication. Full live effect regression coverage is not claimed. Physical-control diagnostics and a dedicated in-place installer upgrade path remain deferred.

## 1.0.0

See [release notes](docs/RELEASE_NOTES_v1.0.0.md) and [development history](patchnote.md).
