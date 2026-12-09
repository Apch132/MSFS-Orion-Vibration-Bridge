# Orion Bridge v1.0.0 — release notes (preparation)

**Status:** v1.0.0 **application source** prepared on `develop/v1.0.0` and eligible for `main` after automated source checks.
**Latest public GitHub Release** remains **[v0.1.0](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/releases/tag/v0.1.0)** until the owner tags/publishes v1.0.0 **with verified Windows binaries**.

## Validation status

Validation status: Automated source checks have passed on the Linux development environment (103 CLI tests, 39 launcher tests, typecheck, frontend build, npm audits clean). Live validation with Microsoft Flight Simulator 2024 and supported WinWing Orion 2 hardware remains pending and is planned for December 12–13, 2026. Haptic tuning and simulator compatibility have not yet been confirmed in flight for v1.0.0. Windows builds and embedded runtime checks were **not** completed on this agent (no Windows x64 host). Both release executables will be unsigned when built; Windows may display security or reputation warnings.

## Credits

- **bwood18** (PR author) / **SkyRoboticsLLC** (Git author on cherry-pick `9b1eb25`) — launcher controls, per-device haptics, AutoStart, tray, ground-roll / stall / G-force / speed-brake settings, preference schema v2. Reprise of PR [#2](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/2) via cherry-pick of `783ec1696a0a2ed97cb850e5610a8f3fd9f96295` (Git author preserved). Do not re-merge PR #2 separately.
- Existing project credits (Orion 2 reverse-engineering notes, Ursa Minor FFB insight acknowledgement) remain as in the README.

## Highlights

- Security floor **Node.js 22.24.0+** (December 2026 security release) for build host and packaged SEA verification (`>=22.24.0 <23`).
- Tauri production CSP (local assets + IPC only; `style-src` allows `'unsafe-inline'` for existing inline UI styles).
- Dependency hygiene: `@yao-pkg/pkg` 6.26.3, `node-simconnect` 4.2.1, Vite 8.4.x; npm audits reported clean at last development runs; selective Cargo lock updates (cookie, serde_json, url, tokio) with residual cargo-audit warnings documented in `patchnote.md`.
- SimConnect prefers **`Protocol.SunRise`**, with KittyHawk / FSX_SP2 fallback (`getState().simProtocol`).
- Optional SimVars in **independent groups**; core-only watchdog; sendId exception correlation; single haptic physics tick.
- Haptics: contact/global surface ground roll, touchdown (VS → optional late normal-velocity refine → compression), filtered accel/rotation, jet reverse, freewheel/coning, autorotation without combustion.
- Telemetry-only optional `masterWarning` / `masterCaution`. Wear/VRS-assist/water-depth **parked**.
- HUD bank sign corrected to MFDconnect conventions (`+rawBank`); pitch offsets unchanged (`−rawPitch`). **MFDconnect itself was not modified.**

## Preference migration

- Schema **v2** per-device joystick/throttle columns (from PR #2). Legacy shared intensities are copied to both devices. Preference `schemaVersion` is independent of product version `1.0.0`.

## Planned public Windows artifacts (when the owner publishes)

| Download | Role |
|----------|------|
| `WinwingVibration.exe` | Standalone Classic CLI (SEA) |
| NSIS Desktop Launcher installer | Embeds `bridge-host` sidecar |

Both remain **unsigned** for this release cycle (same as v0.1.0). Authenticode is deferred. Generate `SHA256SUMS.txt` only from final files after Windows verification. Do not distribute the sidecar as a separate public download.

## Prerequisites

- Windows x64 for packaged CLI / launcher / HID and for **final** `--runtime-version` / NSIS checks.
- Node.js **≥ 22.24.0 < 23** to build from source.
- MSFS 2024 for SimConnect; WinWing Orion 2 throttle/joystick for haptics.

## Pass summary

See root [`patchnote.md`](../patchnote.md) for Passes 1–3.1 detail and historical automated counts.

## Limits

- Linux agents cannot complete SEA `--runtime-version` on Windows PE (`EACCES`) or full Tauri/`cargo check` without GTK/edition2024 tooling — environment limits, not a substitute for Windows verification.
- Experimental haptic coefficients are not flight-validated realism.
- Live MSFS optional-SimVar behaviour, HUD in flight, tray/AutoStart, and HID feel remain owner validation (planned window 12–13 December 2026).

## Checklist before **publishing** a v1.0.0 GitHub Release

1. On Windows x64 with Node 22.24.0+: `npm ci`, `npm test`, rebuild SEA, verify `--runtime-version` on CLI + sidecar + NSIS-installed payload.
2. Produce both public EXEs from the exact `main` commit; write `SHA256SUMS.txt`.
3. If live MSFS/HID tests are still pending, keep the Validation status wording above and do not claim in-flight confirmation.
4. Tag/Release only after the owner accepts the binaries and notes — source merge to `main` alone does not publish downloads.
