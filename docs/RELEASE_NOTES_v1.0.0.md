# Orion Bridge v1.0.0 — release notes (preparation)

**Status:** prepared on branch `develop/v1.0.0`. **Not published.** Windows SEA packaging, live MSFS 2024, and HID hardware validation remain owner gates before any GitHub release/tag.

## Credits

- **bwood18** / **SkyRoboticsLLC** — launcher controls, per-device haptics, AutoStart, tray, ground-roll / stall / G-force / speed-brake settings, preference schema v2. Reprise of PR [#2](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/2) via cherry-pick of `783ec1696a0a2ed97cb850e5610a8f3fd9f96295` (Git author preserved).

## Highlights

- Security floor **Node.js 22.24.0+** (December 2026 security release) for build host and packaged SEA verification.
- Tauri production CSP (local assets + IPC only; `style-src` allows `'unsafe-inline'` for existing inline UI styles).
- Dependency hygiene: `@yao-pkg/pkg` 6.26.3, `node-simconnect` 4.2.1, Vite 8.4.x, npm audit clean; Cargo advisories for cookie/serde_json/url/tokio patched in lockfile.
- SimConnect prefers **`Protocol.SunRise`**, with KittyHawk / FSX_SP2 fallback.
- Optional SimVars (surface, contact compression, body accel, PCT MAX RPM, freewheel) isolated so definition failures cannot poison core telemetry.
- Haptics: surface-aware ground roll (engines-off taxi kept), compression-assisted touchdown, transient accel buffet, freewheel-aware rotor path, stale-telemetry motor watchdog.
- HUD bank sign corrected to MFDconnect conventions (`+rawBank`); pitch offsets unchanged (`−rawPitch`).

## Preference migration

- Schema **v2** per-device joystick/throttle columns (from PR #2). Legacy shared intensities are copied to both devices. Preference `schemaVersion` is independent of product version `1.0.0`.

## Prerequisites

- Windows x64 for packaged CLI / launcher / HID.
- Node.js **≥ 22.24.0 < 23** to build from source.
- MSFS 2024 for SimConnect; WinWing Orion 2 throttle/joystick for haptics.

## Limits / not yet proven on this branch

- On Linux, `npm run build:bridge-host` can produce the Windows PE (`pkg --sea` pulls stock Node **22.24.0** from nodejs.org), but `--runtime-version` verification fails with `EACCES` (cannot exec PE). **Windows must confirm** embedded `v22.24.0` on CLI, sidecar, and NSIS payload.
- Full Tauri/`cargo check` on this Linux agent lacks GTK/`gdk-3.0` (documented environment limit).
- Live MSFS optional-SimVar behaviour, HUD in flight, tray/AutoStart, and HID feel remain **owner validation**.
- Experimental: body-acceleration buffet and compression-reinforced touchdown need in-flight calibration; do not treat as measured realism yet.

## Checklist before publishing (owner)

1. On Windows x64 with Node 22.24.0+: `npm ci`, `npm test`, rebuild SEA once pkg-fetch offers 22.24.0, verify `--runtime-version` on CLI + sidecar + NSIS payload.
2. Flight test SunRise + optional SimVars + haptics + HUD pitch/bank both directions.
3. Confirm tray quit / Exit shuts down the bridge; AutoStart starts the bridge only (not Windows logon).
4. Tag/release decision remains with the repository owner — this document does not authorize publication.
