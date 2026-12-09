# WinWing MSFS Vibration Bridge

Unofficial Windows utility for driving vibration motors on supported WinWing Orion 2 controllers in Microsoft Flight Simulator using SimConnect telemetry.

## Compatibility

This project targets Microsoft Flight Simulator 2024. The v0.1.0 release was tested with the hardware listed below; live simulator and hardware validation of the v1.0.0 development branch is still pending.

It relies on real-time telemetry provided through SimConnect.

Compatibility with other simulators, including previous Microsoft Flight Simulator versions, has not been tested and therefore cannot be guaranteed.

> ## Aircraft Compatibility
>
> The bridge is **aircraft-agnostic**.
>
> It uses standard Microsoft Flight Simulator SimConnect variables rather than aircraft-specific integrations. This allows the bridge to work across aircraft that expose the required SimConnect data. Effect availability and behaviour depend on the aircraft and its implementation of those variables.
>
> Whether you fly default aircraft or third-party add-ons, the bridge automatically adapts its effects based on the aircraft type (jet, piston, turboprop, or helicopter) and the available flight data.
>
> No aircraft-specific profiles or plugins are required.

Both interfaces share the exact same vibration core.
Choose the interface that best fits your workflow: the Desktop Launcher for configuration and live telemetry, or the lightweight Classic CLI for VR, diagnostics and scripting.

## Interfaces

### Desktop Launcher

The recommended interface for most users, with:

- live SimConnect telemetry;
- fighter-inspired HUD;
- Aircraft and Helicopter vibration profiles;
- optional AutoStart to start the vibration bridge when the launcher opens;
- a system-tray button and tray icon for hiding/restoring the launcher while keeping the bridge running;
- local preferences;
- standalone Windows runtime with no Node.js required.

<p align="center">
  <img src="docs/images/launcher-in-flight.png" alt="WinWing MSFS Vibration Bridge desktop launcher in flight" width="1200">
</p>

### Classic CLI

The original lightweight console interface remains available for:

- minimal resource usage;
- VR sessions;
- diagnostics;
- scripting and direct console feedback.

<p align="center">
  <img src="docs/images/cli-in-flight.png" alt="WinWing MSFS Vibration Bridge classic CLI running with MSFS 2024" width="1200">
</p>

## CLI vs Desktop Launcher

| | CLI | Desktop launcher |
|--|-----|------------------|
| Role | Run the vibration bridge | Configure profiles / themes; Start/Stop shared bridge |
| Feel curves | Built-in defaults from the shared core | Editable Aircraft / Helicopter profiles (local only) |
| Preferences file | None | OS app data via Tauri Store (`launcher-preferences.json`) |
| SimConnect / HID | Active via shared `createBridge()` | Same runtime via packaged `bridge-host` sidecar (UI never talks to HID/SimConnect) |
| Runtime dependency | Node.js (source) or packaged CLI exe | None (sidecar embedded in the installer) |
| Best for | VR, minimal footprint, diagnostics | Desktop tuning with live HUD and telemetry |

Launcher preferences are stored by Tauri Store at `%APPDATA%\community.winwing.msfs2024-vibration-bridge\launcher-preferences.json`. Open `%APPDATA%\community.winwing.msfs2024-vibration-bridge` in File Explorer to find the file. The JSON contains a top-level `preferences` entry. Older or partially missing settings are normalized and filled from defaults when loaded; malformed or unreadable files fall back to defaults. Preferences are **never** read by the CLI and are not stored in the git repository.

## Project status

| Track | What it is |
|-------|------------|
| **Latest public GitHub Release** | **[v0.1.0](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/releases/tag/v0.1.0)** — until a v1.0.0 Release/tag is published, this remains the only public download set |
| **`main` source** | May contain **v1.0.0 application source** after integration from `develop/v1.0.0`. Source on `main` is **not** a binary release and does not ship public v1 EXEs by itself |
| **`develop/v1.0.0`** | Development line used to prepare v1.0.0 — see [`patchnote.md`](patchnote.md) |

Prep notes: [`docs/RELEASE_NOTES_v1.0.0.md`](docs/RELEASE_NOTES_v1.0.0.md)

I currently do not have access to my Windows PC or flight simulation hardware. Automated checks have passed on the development environment. Live validation with Microsoft Flight Simulator 2024 and supported WinWing Orion 2 hardware remains pending and is planned for December 12–13, 2026. Haptic tuning and simulator compatibility have not yet been confirmed in flight for v1.0.0. The Windows builds and embedded runtime checks are reported separately. Both release executables are unsigned; Windows may display security or reputation warnings.

The latest reported development checks passed: **103 CLI tests and 39 launcher tests (142 total)**, launcher TypeScript typecheck and frontend build, with zero vulnerabilities reported by both npm audits. These results do not establish native Windows packaging success or flight-tested haptic behaviour.

Live MSFS 2024 / Orion 2 validation is planned for **12–13 December 2026** (schedule only — not a guarantee of results). Integrating v1.0.0 **source** into `main` may precede those flights. A **public** v1.0.0 Release may also precede live flights **only if** Windows builds, embedded SEA `--runtime-version` verification, and NSIS installation checks succeed and the notes disclose live validation as pending. Do not distribute v1 EXEs without those packaging gates. Authenticode signing remains deferred (same unsigned approach as v0.1.0).

When a later v1.0.0 GitHub Release is published, the planned public Windows artifacts remain:

- Standalone CLI: `WinwingVibration.exe`
- NSIS Desktop Launcher installer (embeds the `bridge-host` sidecar)

Windows may show SmartScreen or similar warnings for unsigned community software. This repository does not advise bypassing Windows security protections. `SHA256SUMS.txt` should be generated only from the final distributed files; no hashes are invented here.

*The v1.0.0 line does not yet have published release binaries.*

- **March 23, 2026** — Initial private CLI prototype.
- **July 17, 2026** — Development resumed for a public release, introducing the Desktop Launcher and numerous improvements.
- **December 2026** — `v1.0.0` development on `develop/v1.0.0` (PR #2 reprise, Node 22.24.0 floor, SunRise SimConnect, HUD bank fix, Pass 3 / 3.1 reliability).
- Desktop Launcher and Classic CLI share the same vibration engine.
- **Not affiliated with, endorsed by, or supported by WinWing or Microsoft**
- Hardware support is limited to the listed devices and grips; live validation of v1.0.0 remains pending.
- Community contributions credited in release notes (notably **[@bwood18](https://github.com/bwood18)** / **[@SkyRoboticsLLC](https://github.com/SkyRoboticsLLC)** via [PR #2](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/2))

## Supported hardware (tested with v0.1.0)

| Item | Notes |
|------|--------|
| WinWing Orion 2 Throttle Base II | USB PID `0xBD64` |
| F-15EX throttle grips (left + right) | Vibration motors on each grip |
| WinWing Orion 2 Joystick Base 2 | USB PID `0xBEA8` |
| F-16 joystick grip | Vibration motor |
| Microsoft Flight Simulator 2024 | Windows |

Other WinWing PIDs, grips, or bases are **not** claimed to work.

## Install from a release

Visit the [Releases page](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/releases) and choose the standalone `WinwingVibration.exe` or the NSIS Desktop Launcher installer. Connect supported hardware and start MSFS 2024. Check the release notes for version-specific validation status.

Windows Defender / SmartScreen may warn about an **unsigned community binary**. That is expected until a signed release exists. Prefer building from source if you want to verify the code yourself. Until a v1.0.0 GitHub Release exists, public downloads remain the v0.1.0 set.

## Usage

**Desktop launcher:** install the NSIS build (or run `npm run dev:launcher`), start MSFS 2024, then use **Start** in the title bar.

**Classic CLI:**

1. Connect the Throttle Base II and/or Joystick Base 2 with the tested grips.
2. Launch MSFS 2024 and load a flight.
3. Start the bridge (`npm start` or `WinwingVibration.exe`).
4. Keep the console window open while flying.
5. Press `Ctrl+C` for a clean shutdown (motors are zeroed before exit).

If hardware is plugged in later, the bridge periodically re-scans and opens newly available devices.

## How it works

1. SimConnect streams core aircraft variables and independent optional groups. The bridge prefers SunRise, then KittyHawk and FSX_SP2 as connection fallbacks.
2. Incoming packets update the telemetry state; a ~50 Hz HID loop advances shared haptic physics once per tick, independent of simulator frame rate.
3. Each device's preferences independently scale the shared effects before short HID output reports are sent.
4. A core-only telemetry watchdog inhibits flight-driven vibrations when complete core data is missing or stale (approximately 2 seconds). Optional traffic cannot keep the watchdog fresh.

**SimAppPro is not required** while this bridge is running. Close or avoid exclusive locks from other tools if a device fails to open.

This program does not send flight data over the Internet. It only uses local SimConnect and local HID I/O (plus normal Node.js package installs when building from source).

## Current effects

Effects are a **haptic interpretation** of available SimVars, not certified flight fidelity.

The launcher has a separate column for each supported base. Configure each effect independently per device; the same effect can be enabled on one base, both bases, or neither. Settings remain independent across Aircraft and Helicopter profiles. Existing saved settings are migrated to both devices unchanged.

Each device column shows its detected name and connection state. Its **Test** button sends a brief pulse directly to that base, including while the bridge is stopped.

**Intensity sliders (launcher)** map to the real HID motor byte for that device:

| Slider | HID byte |
|--------|----------|
| 0% | 0 |
| 50% | ≈128 |
| 100% | 255 |

Each effect keeps its trigger conditions and 0..1 dynamic curve. The slider is that effect’s hardware ceiling. **Master** multiplies the summed contribution last, then the value is clamped to `0..255` (never 256).

```text
effectOutput = dynamicFactor × (effectSlider / 100) × 255
finalOutput  = clamp(sum(activeEffects) × (master / 100), 0, 255)
```

Effects include:

- Engine RPM per engine (piston / turboprop / jet)
- Afterburner per engine (where SimVars are present)
- Touchdown pulse (normal touchdown velocity when associated with the current landing, otherwise vertical-speed fallback; optional compression reinforcement and time-based decay)
- Ground roll rumble above 10 kt on the ground, including with engines off; speed-based intensity with optional contact surface and skidding data
- Landing gear transit and gear drag
- Stall buffet
- G-force and transient acceleration buffet with an independent per-device intensity slider
- Transonic / supersonic buffet
- Speed brake routed to both throttle and joystick motors, with an independent per-device intensity slider
- Flap buffet
- Helicopter rotor rumble (including autorotation), freewheel, ETL and heuristic VRS cues
- Light APU vibration when engines are off

The Stall effect activates while the MSFS `STALL WARNING` boolean signal is active. The UI displays this warning as **On** or **Off**; the effect’s enable toggle and intensity slider control its haptic output.

Optional SimVars may be unavailable on some aircraft. Independent optional groups allow supported data to continue flowing and effects to use documented fallbacks where available. See [SDK SimVar matrix](docs/SDK_SIMVARS_MATRIX.md) and [haptic intensity notes](docs/INTENSITY.md).

## Install from source

**Requirements**

- Windows
- [Node.js](https://nodejs.org/) **22.24.0 or newer within Node 22** (`>=22.24.0 <23`; December 2026 security floor; build uses enhanced SEA with `@yao-pkg/pkg`)
- MSFS 2024 installed (for SimConnect)
- Compatible WinWing hardware connected

```bash
npm ci
npm start
```

Build the CLI executable:

```bash
npm run build
# or explicitly:
npm run build:cli
```

Output: `dist/WinwingVibration.exe` (not committed to git). Builds use enhanced SEA with official Node 22. The build **fails closed** if the packaged executable does not report Node **22.24.0** or newer on the Node 22 line (`>=22.24.0 <23`). Existing EXEs and installers are **not** patched by updating GitHub; rebuild and redistribute them on Windows. Because the build verifies the output by running it, run Windows-targeted builds on Windows.

Build the launcher bridge-host sidecar (autonomous; no system Node.js at runtime):

```bash
npm run build:bridge-host
```

Output (not committed):

- `dist/sidecars/bridge-host-x86_64-pc-windows-msvc.exe`
- `apps/launcher/src-tauri/binaries/bridge-host-x86_64-pc-windows-msvc.exe`

Build the desktop launcher (NSIS, embeds the sidecar; requires a compatible Rust toolchain):

```bash
npm --prefix apps/launcher ci
npm run build:launcher
```

Run unit tests (CLI core + host protocol + launcher preferences; no simulator / no hardware required):

```bash
npm test
```

## Launcher development

Requirements beyond the CLI: Rust toolchain, Windows WebView2 (usually preinstalled). The bridge host sidecar is built with `@yao-pkg/pkg` before Tauri starts.

```bash
npm --prefix apps/launcher ci
npm run build:bridge-host
npm run dev:launcher
```

`tauri dev` / `tauri build` also call `scripts/ensure-bridge-host.js` automatically so the sidecar exists under `apps/launcher/src-tauri/binaries/`.

Build the launcher NSIS installer (embeds the sidecar):

```bash
npm run build:launcher
```

Typecheck:

```bash
npm run typecheck:launcher
```

**Launcher highlights:** FR/EN i18n; Flight panel with sticky HUD and scrollable telemetry; resizable config/flight splitter; panel rail collapse; stick reverse option — see [docs/TELEMETRY.md](docs/TELEMETRY.md) and [docs/INTENSITY.md](docs/INTENSITY.md).

## Telemetry architecture

```text
MSFS → createBridge() → host stdout (≤15 Hz) → Tauri → launcher UI / HUD
                 ↘ ~50 Hz shared physics → per-device HID output
```

- Without MSFS: launcher stays usable; SimConnect shows Disconnected / Connecting; HUD stays neutral.
- Without WinWing HID: telemetry and HUD still work; HID status is independent.
- Sidecar crash: last values marked stale; Start again after the host respawns.

Smoke-test the **packaged** sidecar (not `node lib/bridge/host.js`):

```bash
npm run build:bridge-host
npm run smoke:bridge-host
```

Requires MSFS 2024 in a flight for a full SimConnect pass (exit code `4` if the sim is offline).

## Planned features

The system tray provides **Open** and **Quit** actions. The title-bar tray button hides the launcher without stopping the bridge; left-clicking the tray icon or choosing **Open** restores it. AutoStart also hides the launcher after starting the bridge.

Planned tray improvements:

- Configurable launcher close behavior (exit or minimize to tray).
- Start / Stop bridge actions in the tray menu.

## Known limitations

- Windows only
- Only the listed USB PIDs / grip combinations are supported
- Desktop launcher is autonomous (bundled `bridge-host` sidecar); CLI from source still needs Node.js
- UI telemetry is capped at ~15 Hz; HUD interpolates locally (not a certified instrument)
- Control positions use SimConnect surface/lever positions (not raw USB HID axes)
- Release binaries are unsigned
- Effect quality depends on SimVars each aircraft publishes
- Third-party aircraft may omit or mishandle some variables
- Packaged sidecar uses EvenAR `node-simconnect` (pure JS over the SimConnect service); no `SimConnect.dll` is shipped

Experimental HID research scripts are not part of the public runtime and are not required to run the bridge.

## Safety and disclaimer

- Unofficial community software
- Not affiliated with, approved by, or supported by WinWing or Microsoft
- Use at your own risk; provided **without warranty** of any kind
- Stop the software immediately if vibration behaviour is unexpected or excessive
- **Never** use this software as a source of real-world flight information

## Credits

During the reverse engineering of WinWing Orion 2 vibration support, one issue remained unsolved: although valid HID vibration commands were being sent, the motors would not stay active reliably.

After many unsuccessful experiments, I studied the [Ursa Minor FFB](https://github.com/rtroncoso/ursa-minor-ffb) project by [rtroncoso](https://github.com/rtroncoso). While no code from that project was reused, it helped me understand the communication behavior required by WinWing devices, which ultimately led to the solution.

Once that missing piece was understood, the Orion 2 implementation worked as expected.

The original Orion 2 support, vibration engine, SimConnect integration and Desktop Launcher were developed independently of Ursa Minor FFB. The v1.0.0 branch incorporates the launcher and configurable haptic improvements from [PR #2](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/2), credited to **[@bwood18](https://github.com/bwood18)** and **[@SkyRoboticsLLC](https://github.com/SkyRoboticsLLC)**; the original Git author is preserved.

## Contributing

Bug reports and compatibility notes are welcome. Please include:

- Exact hardware (base + grip) and USB PID if known
- Aircraft title
- MSFS 2024 version / build if available
- Steps to reproduce
- Relevant console logs **without** personal paths or account data

Pull requests that change feel curves should explain the motivation; please keep the supported hardware scope clear.

## License

[MIT](./LICENSE) — Copyright (c) 2026 Apch132


## Node.js security and Windows release checklist

Both the CLI and the Tauri launcher sidecar are packaged with `@yao-pkg/pkg --sea` (stock Node from nodejs.org). The source build requires **Node 22.24.0+** (major 22 only; December 2026 security release). Each generated Windows `.exe` supports `--runtime-version`; the build checks that the **embedded** runtime meets the same floor and fails if verification is not possible (including launch errors such as `EACCES` on non-Windows hosts). `ensure-bridge-host` re-verifies an existing sidecar and rebuilds when the check fails.

**Before distributing Windows binaries:** use stable Node.js `>=22.24.0 <23` and a compatible Rust toolchain on Windows x64; install dependencies with `npm ci` and `npm --prefix apps/launcher ci`; run `npm test`, `npm run typecheck:launcher`, `npm run build:cli`, `npm run build:bridge-host`, and `npm run build:launcher`. Verify the embedded runtime with `--runtime-version` on the final CLI, built sidecar and sidecar extracted by installing the final NSIS package. Check installation, launcher startup and shutdown, and generate SHA-256 checksums for both distributed EXEs. Do not distribute binaries if these packaging/runtime checks fail.

**Live validation:** run `npm run smoke:bridge-host` during a real MSFS 2024 flight and verify the HUD, haptic effects, disconnect/stop behaviour and supported WinWing hardware. If v1.0.0 is distributed before these tests, the release notes must explicitly identify them as pending. Do not claim successful live validation prematurely.

Merely updating Node on end-user machines does not change runtimes embedded in existing executables.
