# File map (why each touched path exists)

One line per notable path for the v1.0.0 preparation work.

| Path | Role |
|------|------|
| `lib/bridge/simvars.js` | Catalog of core/optional SimVars, SunRise protocol open helper, initial flight state |
| `lib/bridge/create-bridge.js` | Shared SimConnect + HID orchestrator (CLI and sidecar) |
| `lib/bridge/compute.js` | Preference-scaled haptic intensity math (0..255 HID) |
| `lib/bridge/preferences.js` | Bridge preference validation / profile selection |
| `lib/bridge/telemetry.js` | UI telemetry snapshot + ≤15 Hz publisher |
| `lib/bridge/host.js` | Stdio JSON sidecar entry (`--runtime-version`) |
| `lib/vibration-core.js` | Pure HID/helpers (packets, touchdown, roughness, RPM) |
| `scripts/lib/secure-node.js` | Shared Node 22.24.0+ security floor |
| `scripts/assert-secure-node.js` | Build-host gate using the shared floor |
| `scripts/verify-packaged-runtime.js` | Packaged SEA `--runtime-version` verifier |
| `scripts/ensure-bridge-host.js` | Ensure/rebuild Tauri sidecar with runtime check |
| `scripts/build-bridge-host.js` | pkg SEA build + copy into Tauri binaries |
| `apps/launcher/src/ui/hud.ts` | Canvas HUD; MFDconnect attitude conventions |
| `apps/launcher/src-tauri/tauri.conf.json` | Tauri app id, CSP, sidecar wiring |
| `apps/launcher/src-tauri/capabilities/default.json` | Least-privilege IPC/window permissions |
| `docs/TELEMETRY.md` | SimVar / protocol / cadence documentation |
| `docs/RELEASE_NOTES_v1.0.0.md` | Pre-publication notes, credits, gates |
| `test/secure-node.test.js` | Unit tests for Node security floor / verifier |
| `test/simvars.test.js` | Protocol preference + optional haptic helpers |
| `apps/launcher/test/i18n-stick-hud.test.ts` | i18n, stick, wind, HUD attitude sign tests |
