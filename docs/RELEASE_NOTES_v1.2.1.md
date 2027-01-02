# WINCTRL MSFS Vibration Bridge v1.2.1

## What's new

- Physical USB axis diagnostics for the supported Orion 2 joystick and throttle bases.
- Controls panel split into **Hardware** and **Simulator** sources.
- Hardware diagnostics continue while the vibration bridge is stopped and while MSFS is offline.
- Unavailable or stale axes are shown as unavailable instead of a fake neutral position.
- Windows qualification now runs on pull requests targeting `main`, including forks.
- GitHub Actions updated to Node 24 action runtimes, with third-party actions pinned by commit SHA.
- Reusable, manually triggered publication workflow. No release is published from a pull request or from a tag push.

## v1.2.0 context

[v1.2.0](RELEASE_NOTES_v1.2.0.md) is the tag for T3flon's PR #6. It added iniBuilds A350 fire and overspeed cues and reduced paved-taxi vibration. It was not distributed as a binary.

## Validation

Automated tests cover HID descriptor parsing, axis normalization, disconnect/reconnect, stale data, Hardware/Simulator independence, PR #6 isolation and version consistency.

This development environment had no WINCTRL hardware and no MSFS 2024 session. Live axis mapping, SimAppPro coexistence and in-sim comparison remain for the maintainer. See [HARDWARE_VALIDATION.md](HARDWARE_VALIDATION.md).

No new antivirus scan is claimed. Earlier heuristic detections on v1.1.0 binaries are not reclassified here.

## Known limitations

- Throttle left/right lever assignment is not claimed until it is observed on physical hardware. The launcher labels those axes by HID usage.
- Joystick decoding depends on the report descriptor read from the connected device.
- Release binaries remain unsigned.
- v1.2.1 is not published by this pull request.

Unofficial community software. Not affiliated with WINCTRL or Microsoft.
