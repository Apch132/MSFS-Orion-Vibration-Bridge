# Orion Bridge v1.0.0 — release notes

**Released:** [GitHub](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/releases/tag/v1.0.0) on December 11, 2026 (22:22:59 UTC); [Flightsim.to](https://flightsim.to/addon/121491/orion-bridge-winwing-orion-2-haptic-feedback) on December 12, 2026. Windows binaries built from commit `65e7a1e502dfa85cf509f71a2760abbd37cec0a0`.

## Release validation — December 11–12, 2026

**Tested and working with Microsoft Flight Simulator 2024 and physical WinWing Orion 2 hardware.** On December 11–12, 2026, the project maintainer successfully installed the Windows Desktop Launcher and verified its HUD and vibration output during a real simulator flight. The packaged bridge-host smoke test confirmed SimConnect SunRise, both supported HID bases and incoming telemetry. The standalone CLI was built and its embedded runtime verified on Windows; the live HUD and vibration checks were performed using the launcher.

| Validation | Result |
|---|---|
| Windows automated tests | **149/149 passed** (7 vibration-core, 103 CLI, 39 launcher) |
| Launcher TypeScript typecheck | Passed |
| npm audits (root and launcher) | 0 vulnerabilities reported at build time |
| Windows x64 CLI SEA, bridge-host and NSIS builds | Passed |
| Embedded Node.js runtime | v22.24.0 verified on CLI, built sidecar and installed sidecar |
| NSIS installation | Passed |
| Packaged bridge-host smoke test | Passed — SunRise, both HID bases, incoming telemetry |
| Live MSFS 2024 flight | HUD and vibration output verified manually with Orion 2 hardware |

The successful live test establishes that the application works with the tested configuration. It does not certify every effect, aircraft, optional SimVar, failure/reconnect scenario, tray behaviour or preference migration. Haptic tuning remains experimental. Binaries are unsigned. Earlier Cargo audit warnings are not claimed resolved. npm audits and VirusTotal results are point-in-time findings, not a guarantee of security.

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

## Published Windows artifacts

- [GitHub](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/releases/tag/v1.0.0): Desktop Launcher NSIS installer, standalone CLI and SHA256SUMS.txt.
- [Flightsim.to](https://flightsim.to/addon/121491/orion-bridge-winwing-orion-2-haptic-feedback): complete Desktop Launcher ZIP with documentation, checksum and MIT license; standalone CLI excluded.

| Distributed file | SHA-256 | VirusTotal result at publication |
|---|---|---|
| `WinWing.Vibration.Bridge_1.0.0_x64-setup.exe` | `d28d7f60d349dc845b32444a9d93f01a75150b8f013e90815e4ea3d61130d8dc` | [0/67](https://www.virustotal.com/gui/file/d28d7f60d349dc845b32444a9d93f01a75150b8f013e90815e4ea3d61130d8dc) |
| `WinwingVibration.exe` | `99af33a045aec43c73ac6c78de03c73268dd23edc5a4cc17e7674fc858f33850` | [1/68](https://www.virustotal.com/gui/file/99af33a045aec43c73ac6c78de03c73268dd23edc5a4cc17e7674fc858f33850) |
| Flightsim.to ZIP | `7dd9e21a2583d79a026bc3e9492acaea20c4164c80b96fd3e1ee3257b5bd7c41` | [0/63](https://www.virustotal.com/gui/file/7dd9e21a2583d79a026bc3e9492acaea20c4164c80b96fd3e1ee3257b5bd7c41) |

The single CLI detection was a Gridinsoft heuristic (`Trojan.Heur!.02056023`), suspected to be a packaging-related false positive but not confirmed by the vendor. GitHub reports matching asset digests; it normalizes spaces in the installer filename to dots. Compare the digest of the downloaded file itself.

The NSIS installer embeds the bridge-host sidecar; it is not distributed separately.

## Prerequisites

- Windows x64 for packaged CLI / launcher / HID and for **final** `--runtime-version` / NSIS checks.
- Node.js **≥ 22.24.0 < 23** to build from source.
- MSFS 2024 for SimConnect; WinWing Orion 2 throttle/joystick for haptics.

## Pass summary

See root [`patchnote.md`](../patchnote.md) for Passes 1–3.1 detail and historical automated counts.

## Limits

The successful live test establishes that the application works with the tested configuration. It does not certify every effect, aircraft, optional SimVar, failure/reconnect scenario, tray behaviour or preference migration. Haptic tuning remains experimental. Binaries are unsigned. Earlier Cargo audit warnings are not claimed resolved. npm audits and VirusTotal results are point-in-time findings, not a guarantee of security.

Prior Linux build limitations are historical, not a failure of the released Windows artifacts.

## Checklist for future releases

1. Build on Windows x64 with the required secure Node.js version; run tests, typecheck and dependency audits.
2. Verify embedded runtime versions on CLI, sidecar and installed NSIS payload. Generate checksums from final binaries.
3. Validate installation, live MSFS telemetry, HUD, supported hardware and shutdown/disconnect behaviour; report any untested scenarios explicitly.
4. Publish the release and keep GitHub and Flightsim.to packages and release notes synchronized. Scan the final distributed files and archive before submission.
