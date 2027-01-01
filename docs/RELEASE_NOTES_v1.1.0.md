# WINCTRL MSFS Vibration Bridge v1.1.0

## What's new

- Expanded ground roll, taxi, braking, skidding, touchdown and engine haptics, including wheel-by-wheel touchdown with a common fallback.
- Reverse thrust scaling and independent FLX/TOGA take-off thrust intensity.
- Additional engine, gear, flap, pushback and event cues, with loading guards and optional SimVar fallbacks.
- Optional A350-inspired launcher theme and calculated haptic monitor.
- Per-aircraft slider profiles (up to 200), German localization and heading-tape improvements.
- Existing CLI and original launcher theme remain available.

Special thanks to [@T3flon](https://github.com/T3flon) for [PR #4](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/4) and [PR #5](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/5).

## Downloads

- Windows x64 NSIS Desktop Launcher setup (includes the bridge-host sidecar).
- Standalone Windows x64 `WinwingVibration.exe`.
- `SHA256SUMS.txt` for both executable assets.

Close the running bridge and launcher before installing. Back up existing preferences if upgrading. The installer may offer uninstall or install-over choices; a dedicated seamless upgrade path has not yet been qualified.

## Validation

The v1.1.0-rc.1 passed 233 automated tests and the Windows x64 qualification workflow, including TypeScript checks, CLI and launcher packaging, silent NSIS installation and embedded Node runtime verification. The stable release workflow repeats these gates for the final binaries before publishing.

The maintainer tested the RC installer and launcher interface; full live regression coverage across all aircraft and haptic effects is not claimed. See the [v1.0.0 hardware baseline](RELEASE_NOTES_v1.0.0.md). The release binaries are unsigned; no new antivirus scan results are claimed.

## Known limitations

- The Controls panel shows simulator-reported positions. These may remain neutral despite physical stick/pedal movement on some aircraft. Independent hardware axis diagnostics are planned for v1.1.1.
- The A350 monitor displays calculated haptic commands, not measured physical motor activity.
- Effects depend on available SimConnect data. Support is limited to the hardware listed in the README.
- Dedicated installer upgrade and preference migration qualification remain deferred.

Unofficial community software. Not affiliated with WINCTRL or Microsoft.
