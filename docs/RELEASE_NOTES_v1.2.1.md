# WINCTRL MSFS Vibration Bridge v1.2.1

## What's new

- Physical axis diagnostics for HID flight controllers, independent of manufacturer.
- Automatic role assignment only when a unique Simulation Controls usage identifies roll, pitch, yaw or a single throttle. Manual assignment covers every other case, including dual throttles.
- Controls panel shows **Hardware** and **Simulator** side by side, using the same stick, throttle and rudder graphics. Axis assignment is opened from a gear icon.
- Status chips distinguish Haptic, Axes and SimConnect.
- Physical axes are acquired with documented user-mode HID APIs. A one-shot `--hardware-diagnose` command is available if a live check fails.
- Hardware visualization follows the newest HID sample at 30 Hz or faster. Proposed axis mappings are documented separately from verified mappings.
- Vibration output remains limited to supported WINCTRL hardware.
- Hardware diagnostics continue while the vibration bridge is stopped and while MSFS is offline.
- Unavailable or stale axes are shown as unavailable instead of a fake neutral position.
- Windows qualification now runs on pull requests targeting `main`, including forks.
- GitHub Actions updated to Node 24 action runtimes, with third-party actions pinned by commit SHA.
- Reusable, manually triggered publication workflow. No release is published from a pull request or from a tag push.

## v1.2.0 context

[v1.2.0](RELEASE_NOTES_v1.2.0.md) is the tag for T3flon's PR #6. It added iniBuilds A350 fire and overspeed cues and reduced paved-taxi vibration. It was not distributed as a binary.

## Validation

Automated tests cover HID capability classification, generic controller detection, Simulation Controls role assignment, manual assignment, WinMM fallback, disconnect/reconnect, stale data, Hardware/Simulator independence, queued-report refresh, assignment persistence, PR #6 isolation and version consistency.

This development environment had no flight-controller hardware and no MSFS 2024 session. Live axis mapping, multi-brand assignment, SimAppPro coexistence and in-sim comparison remain for the maintainer. See [HARDWARE_VALIDATION.md](HARDWARE_VALIDATION.md).

No new antivirus scan is claimed. Earlier heuristic detections on v1.1.0 binaries are not reclassified here.

## Known limitations

- Generic Desktop axes are not assumed to be roll, pitch, throttle or yaw.
- Two throttle usages are not ordered into left and right automatically.
- WinMM fallback axes are Windows axis letters, not flight roles.
- Decoding depends on HID capabilities reported by Windows for the connected collection, or on a unique WinMM match when HID acquisition cannot open that controller.
- Release binaries remain unsigned.
- v1.2.1 is not published by this pull request.

Unofficial community software. Not affiliated with WINCTRL or Microsoft.
