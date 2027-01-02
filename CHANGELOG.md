# Changelog

## 1.2.1 — January 2027

- Physical axis diagnostics for HID flight controllers of any manufacturer, not only WINCTRL PIDs `0xBEA8` and `0xBD64`.
- Roll, pitch, yaw and throttle are assigned automatically only from unique HID Simulation Controls usages. Other axes require a manual assignment in the launcher.
- Physical axes are read with user-mode `HidD_GetPreparsedData`, `HidP_GetCaps`, `HidP_GetValueCaps`, `HidP_GetUsageValue` and `HidP_GetScaledUsageValue`.
- WinMM `joyGetDevCapsW` / `joyGetPosEx` are used only when HID acquisition cannot open a controller and the Windows joystick match is unique.
- Controls panel shows Hardware and Simulator side by side with the same stick, throttle and rudder graphics. Assignment lists stay in a gear panel.
- Flight status distinguishes Haptic, Axes and SimConnect.
- `bridge-host --hardware-diagnose` writes a one-shot acquisition report.
- Hardware acquisition keeps the newest queued HID report, and the launcher receives hardware updates at 30 Hz or faster without smoothing the displayed axes.
- Hardware documentation distinguishes detected devices, enumerated axes, proposed mappings and mappings verified on real hardware.
- Hardware diagnostics run in the bridge-host independently of SimConnect and of the Start/Stop vibration loop.
- Vibration output remains limited to the supported WINCTRL devices.
- Pull-request Windows qualification, pinned GitHub Actions, and a manually triggered publication workflow.
- No live flight-controller validation is claimed for this source revision. See `docs/HARDWARE_VALIDATION.md`.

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
