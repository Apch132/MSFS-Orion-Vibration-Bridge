# Orion Bridge patch notes

## v1.2.1 — source revision, not a published release

This section records the v1.2.1 development work. It does not replace the historical v1.0.0 validation below.

- Physical hardware axis diagnostics for HID flight controllers, with manual role assignment when automatic identification is not reliable.
- Controls panel split into Hardware and Simulator sources. Vibration output stays limited to supported WINCTRL hardware.
- Pull-request Windows qualification and a manually triggered publication workflow.
- Live Orion 2 mapping and SimAppPro coexistence remain unverified in the development environment. See [docs/HARDWARE_VALIDATION.md](docs/HARDWARE_VALIDATION.md).

## v1.2.0 — T3flon contribution, tag only

[PR #6](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/6) added iniBuilds A350 fire and overspeed cues and reduced paved-taxi vibration. Tag `v1.2.0` identifies commit `17123ccc28ad33849d73faa5bbb14fc78c61025a`. No v1.2.0 binary was published.

## v1.0.0 — Development history and final validation

**Released and tested in flight.** [GitHub v1.0.0](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/releases/tag/v1.0.0) · [Flightsim.to](https://flightsim.to/addon/121491/orion-bridge-winwing-orion-2-haptic-feedback)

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

The following sections preserve the historical development record and Linux-agent results, not the current release status. Windows compilation and the live flight test were completed subsequently on December 11–12, 2026. For the authoritative final validation and artifact checksums, see [release notes](docs/RELEASE_NOTES_v1.0.0.md).

## Scope of this document

| Item | Value |
|------|-------|
| Branch | `develop/v1.0.0` |
| Historical base | `fc4e0ef` (`origin/main` at last check — POC / SEA security land) |
| Product version on branch | `1.0.0` (historical development source; v1.0.0 has since been released) |
| Repository | [Apch132/MSFS-Orion-Vibration-Bridge](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge) |

This patch note summarizes **everything that differs** between the public `main` tip at `fc4e0ef` (v0.1.0-era packaging) and this development branch. It is meant for users and contributors of the public repository.

Related in-repo docs (kept; not replaced by this file):

- [`docs/RELEASE_NOTES_v1.0.0.md`](docs/RELEASE_NOTES_v1.0.0.md)
- [`docs/SDK_SIMVARS_MATRIX.md`](docs/SDK_SIMVARS_MATRIX.md)
- [`docs/TELEMETRY.md`](docs/TELEMETRY.md)
- [`docs/INTENSITY.md`](docs/INTENSITY.md)
- [`docs/FILE_MAP.md`](docs/FILE_MAP.md)

**MFDconnect** was not modified in this branch.

---

## Credits and community contribution

[Pull request #2](https://github.com/Apch132/MSFS-Orion-Vibration-Bridge/pull/2) (launcher controls and configurable haptics) is **credited** to **bwood18** / **SkyRoboticsLLC**. It was brought onto this branch by cherry-pick:

| Item | Detail |
|------|--------|
| Original commit | `783ec1696a0a2ed97cb850e5610a8f3fd9f96295` |
| Cherry-pick on this branch | `9b1eb25` (`feat: add launcher controls and configurable haptics`) |
| Git author preserved | SkyRoboticsLLC \<sky.robotics@yahoo.com\> |
| Trailer | `(cherry picked from commit 783ec16…)` |

PR **#2** was the contribution vehicle; its work is already present on this branch via cherry-pick `9b1eb25` (Git author **SkyRoboticsLLC**; PR credited to **bwood18** / **SkyRoboticsLLC**). This history must not be re-applied. Crediting the authors here does **not** claim that GitHub already lists them in the contributors graph without verification.

---

## Commit map (`fc4e0ef` → branch tip)

| Commit | Workstream |
|--------|------------|
| `9b1eb25` | Community PR #2 reprise (cherry-pick `-x`, original author kept) |
| `640b719` | Security / Node 22.24.0 floor / SEA gates / dependency hygiene / CSP |
| `52bd52e` | SimConnect SunRise path, optional SimVars, physics-oriented haptics |
| `7dcdbf2` | HUD bank sign aligned with MFDconnect conventions |
| `88ab3e8` | App version 1.0.0 manifests and release-gate documentation |
| `724aa32` | Optional SimVar groups isolated; acquisition / lifecycle hardening |
| `a7b6f93` | Contact surfaces, touchdown, accelerations, engines / rotor cues |
| `c0f2aba` | SDK SimVars matrix, optional warnings telemetry, Pass 2 tests/docs |

A later documentation-only commit may add this `patchnote.md` on top of the eight commits above.

---

## Community contribution / Launcher (`9b1eb25`)

Brought in from PR #2 and retained on this branch:

- **Per-device haptic ceilings** for joystick and throttle (independent intensity columns).
- **Preference schema v2** with migration of legacy shared intensities onto both devices (`schemaVersion` is independent of product version `1.0.0`).
- **G-force** and **speed brake** effect settings per device; speed-brake / aero-brake routing to both device paths as implemented.
- **AutoStart** starts the **bridge** when the launcher starts — **not** Windows logon AutoStart.
- **Minimize to tray**, restore, and quit / Exit behaviour as implemented in the Tauri launcher (tray quit is expected to shut the bridge down; owner validation still pending on Windows).
- Sidecar **console window suppressed** in the packaged host path; **per-device HID test** action; connection status UI.
- **FR / EN** launcher strings updated for the new controls.
- Stall haptics driven from SimConnect **`STALL WARNING`** (boolean warning flag), scaled by the Stall effect slider.

---

## Security and packaging (`640b719` and follow-ons)

### Node.js and SEA gates

- Engines floor raised from **`>=22.23.4 <23`** to **`>=22.24.0 <23`**.
- Shared helpers under `scripts/lib/secure-node.js` plus assert / verify / ensure / build-bridge-host gates for the **build host** and for **packaged SEA** `--runtime-version` checks (CLI and Tauri sidecar).
- Stock Node pulled by `@yao-pkg/pkg --sea` is expected to be **22.24.0** once the packager fetch cache provides it; The subsequently released Windows CLI and sidecar runtime checks confirmed Node.js v22.24.0.

### JavaScript dependency moves (lockfile-resolved)

| Package | Base (`fc4e0ef`) | This branch (locked) |
|---------|------------------|----------------------|
| `node-simconnect` | ^4.0.0 | **4.2.1** |
| `@yao-pkg/pkg` | ^6.21.0 | **6.26.3** |
| `vite` (launcher) | ^8.1.5 | **8.4.2** |
| `node-hid` | ^3.1.0 | **3.3.0** (lock) |
| npm `overrides.tar` | — | **8.1.6** |
| npm `overrides.undici` | — | **7.30.5** |

`tar` / `undici` overrides address known advisory pressure in the packaging graph; The subsequent Windows SEA build and runtime checks passed with the release dependencies.

Latest recorded `npm audit` (root) and `npm --prefix apps/launcher audit` runs reported **0 vulnerabilities**. That is a point-in-time audit result, **not** a claim that the software is free of all security issues.

### Tauri / Cargo

- **Tauri crate held at 2.11.5** (MSRV / toolchain constraint; avoid pulling newer Tauri that needs a newer Rust).
- Lockfile updates applied selectively for advisories around **cookie**, **serde_json**, **url**, and **tokio** (examples currently locked: cookie `0.18.3`, serde_json `1.0.157`, url `2.5.9`, tokio `1.54.1`).
- Last `cargo audit` pass still reported **warnings / residual noise** (including chrono, glib/GTK stack items, unic-\*, and yanked `pin-project-lite` notes). Those were **not** declared fully resolved.
- On Linux CI-like agents, `cargo check` can fail for missing **`gdk-3.0` / GTK** — an environment limit, not a green Windows native build.

### CSP

Production CSP in `apps/launcher/src-tauri/tauri.conf.json` restricts assets to local / IPC origins. `style-src` allows `'unsafe-inline'` for existing inline UI styles. There is **no `unsafe-eval`** and no broad remote script origins in that CSP string. **Windows IPC behaviour and CSP enforcement remain owner validation.**

---

## SimConnect and telemetry (`52bd52e`, `724aa32`, `a7b6f93`, `c0f2aba`)

### Protocol negotiation

Open order is **`Protocol.SunRise` → `KittyHawk` → `FSX_SP2`** (`node-simconnect` 4.2.1). The negotiated label is exposed on bridge state (`simProtocol`) and logged at connect time — **not** every frame.

**Important:** preferring SunRise is an **open-handshake** choice. A SimVar documented in the MSFS 2024 SDK is **not** automatically a SunRise-only feature. Many variables also appear in MSFS 2020 documentation. See [`docs/SDK_SIMVARS_MATRIX.md`](docs/SDK_SIMVARS_MATRIX.md).

### Optional definition groups

Optional floats are split into **independent definition/request groups (ids 10–17)**. A definition/exception can disable **one group** without tearing down core telemetry or sibling packs. Missing optional samples stay **`null`** (absent ≠ invented zero). Valid zeros (e.g. surface type concrete `0`, idle RPM `0`, compression `0`) remain meaningful when the key is present.

Lifecycle behaviour in code includes reconnect scheduling, clean handle close, aircraft-change resets, and a **~2 s stale-telemetry watchdog** that zeroes motors and clears haptic transition caches when samples stop while “connected”.

### Additional data acquired (optional)

Documented and requested where implemented (names/units/sources in the matrix):

- Global surface type / condition / info-valid
- Contact compression & on-ground probes **indices 0–2 (anonymous — do not assume nose/left/right on every airframe)**
- `GEAR IS ON GROUND:0/1/2` using documented **center / left / right** gear indices (distinct from anonymous contact slots)
- Contact surface type / skidding / skid factor (surface type samples used for roll only when that contact is on ground — SDK projects surface even in air)
- Body linear acceleration and body rotation acceleration
- `GENERAL ENG PCT MAX RPM` (normalized jet path; **0 is valid** when present)
- Reverse thrust engaged (ground rumble path)
- Helo freewheel / rotor RPM / disk coning
- `PLANE TOUCHDOWN NORMAL VELOCITY` (**last** touchdown value — consumed **once** on airborne→ground)
- `MASTER WARNING ACTIVE` / `MASTER CAUTION ACTIVE` as **telemetry-only** tri-state (`null` / inactive / active)

Core pack (definition id 1) and string pack (id 2) remain required for UI / HUD / baseline vibration.

UI telemetry publish stays rate-limited (≤ ~15 Hz) and decoupled from the **50 Hz** HID loop.

---

## Haptic engine (`52bd52e`, `a7b6f93`)

- **Ground roll** while `SIM ON GROUND` and ground speed &gt; 10 kt: roughness from on-ground contact surfaces → global surface (when info valid) → speed-only neutral. **Engines-off taxi roll remains active.** No ground-roll vibration while airborne.
- **Touchdown pulse:** prefer once-consumed normal velocity → optional compression delta on the trigger edge → vertical-speed fallback. Static parked compression must not keep firing.
- **Transient buffet** from filtered rising-edge body (and rotation) acceleration, with dead-zones / caps; shared with the G-force slider path and limited to reduce double-counting with G and gear shock.
- **Engines:** prefer PCT MAX RPM for jets when present; keep historical absolute-RPM curves otherwise; reverse rumble on ground when engaged; rotor freewheel softens coupling; light disk-coning cue for helicopters.
- **Per-device levels and Master** still apply last; HID bytes stay **0–255** (never 256).
- On telemetry loss / disconnect / aircraft change: motors neutralized and transition filters reset.

**Coefficients remain experimental.** Successful live operation does not establish certified flight realism or exhaustive validation of each individual effect.

Details: [`docs/INTENSITY.md`](docs/INTENSITY.md).

---

## HUD and documentation (`7dcdbf2`, `88ab3e8`, `c0f2aba`)

- HUD bank display uses **`+rawBank`** to match MFDconnect conventions; pitch keeps **`−rawPitch`**; aircraft symbol remains fixed. **Subsequently verified in a live simulator session on December 11–12, 2026.**
- Application manifests set to **1.0.0**; matrix and telemetry/intensity/file-map/release-prep docs added or updated as linked above.

---

## Deferred features (not delivered as haptics)

Parked on purpose (documented in the SDK matrix):

| Candidate | Reason |
|-----------|--------|
| `CONTACT POINT WATER DEPTH` | Niche / craft-class gated; not requested blindly |
| `WEAR AND TEAR OVERSTRESS FACTOR` / `DAMAGE RATE` | Need component IDs; rate ≠ instantaneous airframe force |
| `VORTEX RING STATE PROTECTION ASSISTANCE IMPACT` | Assistance intervention, **not** a direct VRS measurement |

Master warning / caution remain **telemetry fields only** — no continuous haptic driven by a held alert, and no HUD redesign for them.

CommBus / WASM modules / camera APIs remain out of scope for this branch.

---

## Validation status / known limitations

### Automated checks last recorded on the development agent

| Check | Result |
|-------|--------|
| `npm test` (CLI suite) | **87** passed |
| `npm test` (launcher suite) | **39** passed |
| `npm run typecheck:launcher` | OK |
| `npm --prefix apps/launcher run build` | OK |
| `npm audit` / launcher audit | **0** vulnerabilities reported |

### Not proven / blocked on the Linux agent

| Item | Status |
|------|--------|
| `cargo check` (full Tauri) | Blocked without GTK / `gdk-3.0` |
| `cargo audit` | Warnings / residual items remain |
| Windows PE sidecar produce via `pkg --sea` | Can download stock Node **22.24.0**, but `--runtime-version` verify failed with **`EACCES`** (cannot execute PE on Linux) — **not** a successful SEA gate |
| Live MSFS SunRise session | Not run |
| Optional SimVar behaviour in sim | Not run |
| HUD in flight | Not run |
| WinWing Orion 2 HID feel | Not run |
| Preference migration on a real Windows profile store | Not run |
| CSP / IPC on Windows | Not run |
| NSIS installer payload runtime check | Not run |

### Historical pre-release checklist (before the Windows validation session)

1. **Required:** Windows x64 + Node **≥ 22.24.0 &lt; 23**: `npm ci`, tests, rebuild SEA, verify `--runtime-version` on **CLI**, **sidecar**, and **installed NSIS** binaries; publish `SHA256SUMS.txt` for the two public EXEs only after those files exist.
2. **Strongly recommended before claiming in-flight quality:** flight-test SunRise, optional groups, haptics, HUD; tray Exit / AutoStart behaviour. If a Release ships before step 2, the notes must state live validation as **pending** (planned window 12–13 December 2026).
3. Tag/Release creation remains an **owner** decision after binary verification — source on `main` alone is not a Release.

---

## Historical integration status

The development branch initially contained source only. The main integration was subsequently built and tested on Windows, and v1.0.0 was tagged and released from commit `65e7a1e502dfa85cf509f71a2760abbd37cec0a0`. PR #2 was incorporated via cherry-pick, not a second merge.

## Pass 3 — reliability and regression fixes

Reliability pass after an independent audit of `b35ae14`, published on `develop/v1.0.0` (see commits after `b35ae14`). Development preview — not a release.

At this historical development pass, the agent did not have access to Windows or physical flight simulation hardware. The subsequent Windows builds, installation and live MSFS/HID checks are recorded in the final validation summary above.

### Fixes (no new features)

| Area | Change |
|------|--------|
| Core watchdog | Haptic authorization uses **core-only** freshness (`_lastCoreDataAt`, monotonic clock). Optional packs cannot keep motors alive. Incomplete/invalid core frames do not refresh the watchdog. |
| Safe emission | Central `hapticAllowed()`; preference updates while stale cannot revive motors; UI `stale` flag published explicitly. |
| Exception correlation | Uses **packet `sendId`** returned by `node-simconnect` 4.2.1 `addToDataDefinition` / `requestDataOnSimObject`, mapped per session. Does **not** treat `RecvException.index` or numeric equality with defId as a group id. Uncorrelated exceptions leave groups intact. |
| Dual-device physics | Physics/filters/touchdown advance **once per HID tick**; per-device routing is pure. Same pulse reaches joystick and throttle according to their ceilings. |
| Touchdown timing | Air→ground transition object + short association window for `PLANE TOUCHDOWN NORMAL VELOCITY`; identical pre-transition cache is not treated as proof of the current landing. First already-on-ground sample does not fake a touchdown. |
| Autorotation / glider | Combustion-off no longer skips rotor (or unpowered aero) when rotor/data still justify cues. Engines-off taxi + APU preserved. |
| Session lifecycle | Generation id invalidates late open/close; listeners installed before definitions; optional cancel via `SimConnectPeriod.NEVER` + `clearDataDefinition` when available. |
| HID test | Abort on bridge stop; always attempt zero in `finally`; manual test while already stopped remains allowed. |
| Haptic cadence | SimConnect callbacks mutate state only; compute runs ≤1× per 20 ms HID tick (terminal counter for tests). |
| Node gate | `parseNodeVersion` accepts only a whole stable `v?X.Y.Z` (rejects prerelease / junk / multi-line). |

### Automated results (this pass, development agent)

| Check | Result |
|-------|--------|
| `npm test` CLI | **97** passed (at Pass 3 land) |
| `npm test` launcher | **39** passed |
| `npm run typecheck:launcher` | OK |
| `npm --prefix apps/launcher run build` | OK |
| `npm audit` / launcher audit | **0** vulnerabilities reported |
| `cargo audit` | warnings only (unic-\*, glib unsound, pin-project-lite yanked, …) |
| `cargo check` | blocked (edition2024 / registry toolchain — environment limit) |

At this pass these checks had not yet been run; the subsequent final Windows and simulator results are recorded above.

---

## Pass 3.1 — corrective mini-fix

Small follow-up after review of Pass 3 (no new features).

| Fix | Behaviour |
|-----|-----------|
| Delayed normal velocity | A credible `PLANE TOUCHDOWN NORMAL VELOCITY` arriving within 250 ms **refines** the existing pulse amplitude via `refineTouchdownPulse` (same `startTime` / `activeUntil`, decay re-evaluated). No second pulse. Identical pre-transition cache is ignored until the window closes. |
| Session reset | `resetTouchdownSession()` clears ground edge, airborne VS, and pulse on core loss / aircraft / disconnect. First recovered on-ground frame is a baseline, not a synthetic landing. |
| Preferences | `updatePreferences` stores validated prefs and emits state; physics runs on the next HID tick only. Master-off may zero motors immediately without a physics recompute. |

### Automated results (Pass 3.1, development agent)

| Check | Result |
|-------|--------|
| `npm test` CLI | **103** passed |
| `npm test` launcher | **39** passed |
| `typecheck` / launcher `build` | OK |
| `npm audit` ×2 | 0 vulnerabilities reported |

These were source-only checks. Subsequent Windows packaging and MSFS/HID validation are recorded above.

---

## Final integration run (source)

Host: Linux Cloud Agent · Node **v22.24.0** · base commit before docs: `18251f2`.

| Check | Result |
|-------|--------|
| `npm ci` / `npm --prefix apps/launcher ci` | OK (lockfiles preserved) |
| `npm test` CLI | **103** passed (includes Pass 3 + 3.1 suites) |
| `npm test` launcher | **39** passed |
| `npm run typecheck:launcher` | OK |
| `npm --prefix apps/launcher run build` | OK (Vite frontend) |
| `npm audit` / launcher audit | **0** vulnerabilities |
| `git diff --check` | OK after docs whitespace cleanup |
| `cargo` / `cargo audit` / `cargo check` | **Not available** on this host (no Rust toolchain installed) — residual Cargo warnings from earlier Pass 2 docs still apply; **not** a Windows native success |
| Windows SEA / NSIS / EXE | **BUILD WINDOWS BLOQUÉ** — Linux host only; no Windows x64 environment for Cursor |

Windows PE execution, NSIS installation and live MSFS/HID checks were subsequently completed. See the final release validation at the top of this document.
