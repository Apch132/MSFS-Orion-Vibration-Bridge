# File map (why each touched path exists)

One line per notable path for the v1.0.0 preparation work.

| Path | Role |
|------|------|
| `lib/bridge/simvars.js` | Core + independent optional SimVar groups, SunRise open helper, null-safe state |
| `lib/bridge/create-bridge.js` | Shared SimConnect + HID orchestrator; per-group optional defs; protocol/watchdog |
| `lib/bridge/compute.js` | Preference-scaled haptic intensity math (0..255 HID); ground/TD/accel |
| `lib/bridge/event-cues.js` | Cues per wheel, engine and gear leg: reverse, touchdown, runway bumps, pushback, locks, shutdown, failure, rough air |
| `lib/bridge/loading-guard.js` | Silence while a flight is loading and the simulator reports made-up values |
| `lib/bridge/cue-shapes.js` | Curve helpers shared by the time-based cues |
| `lib/bridge/preferences.js` | Bridge preference validation / profile selection |
| `lib/bridge/telemetry.js` | UI telemetry snapshot + ≤15 Hz publisher; optional warn tri-state |
| `lib/bridge/host.js` | Stdio JSON sidecar entry (`--runtime-version`); starts the hardware axis monitor |
| `lib/bridge/hid-report.js` | HID report-descriptor parser and axis decoder |
| `lib/bridge/hid-user.js` | User-mode HidD/HidP collection reader |
| `lib/bridge/hid-windows.js` | Legacy descriptor IOCTL helper, unused by production acquisition |
| `lib/bridge/hardware-monitor.js` | Non-exclusive physical-axis monitor for HID flight controllers |
| `lib/bridge/hardware-diagnose.js` | One-shot maintainer report for HID acquisition |
| `test/hardware-refresh.test.js` | Simulated HID refresh, drain, lag and SimConnect-independence tests |
| `lib/bridge/hardware-roles.js` | Automatic and manual flight-role assignment |
| `lib/bridge/winmm-joystick.js` | Documented WinMM joystick fallback |
| `lib/vibration-core.js` | Pure HID/helpers (packets, contact aggregate, touchdown, roughness, RPM) |
| `docs/SDK_SIMVARS_MATRIX.md` | Documented SimVar inventory, units, novelty, parked candidates |
| `scripts/lib/secure-node.js` | Shared Node 22.24.0+ security floor |
| `scripts/assert-secure-node.js` | Build-host gate using the shared floor |
| `scripts/verify-packaged-runtime.js` | Packaged SEA `--runtime-version` verifier |
| `scripts/ensure-bridge-host.js` | Ensure/rebuild Tauri sidecar with runtime check |
| `scripts/build-bridge-host.js` | pkg SEA build + copy into Tauri binaries |
| `apps/launcher/src/ui/hud.ts` | Canvas HUD; MFDconnect attitude conventions |
| `apps/launcher/src/ui/monitor.ts` | Window layout of the A350 theme (pages: vibration, effects, flight, setup) |
| `apps/launcher/src/theme-a350.css` | Styles of the A350 theme |
| `apps/launcher/src-tauri/tauri.conf.json` | Tauri app id, CSP, sidecar wiring |
| `apps/launcher/src-tauri/capabilities/default.json` | Least-privilege IPC/window permissions |
| `docs/TELEMETRY.md` | SimVar / protocol / cadence documentation |
| `docs/HARDWARE_AXES.md` | Physical USB axis diagnostics |
| `docs/HARDWARE_VALIDATION.md` | Remaining live hardware protocol |
| `docs/CI_AND_RELEASE.md` | Qualification and publication workflows |
| `docs/RELEASE_NOTES_v1.0.0.md` | Published release notes, final validation, checksums and credits |
| `test/secure-node.test.js` | Unit tests for Node security floor / verifier |
| `test/simvars.test.js` | Protocol preference + optional haptic helpers |
| `test/pass3-reliability.test.js` | Pass 3 regression: watchdog, sendId correlation, dual-device physics, cadence |
| `test/pass3.1-corrective.test.js` | Pass 3.1: late NV refine, session reset, prefs next-tick |
| `apps/launcher/test/i18n-stick-hud.test.ts` | i18n, stick, wind, HUD attitude sign tests |
