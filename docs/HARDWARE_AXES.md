# Hardware axis diagnostics

The launcher Controls panel reads physical axes from HID flight controllers. Detection is not limited to WINCTRL devices or to USB IDs `0xBEA8` and `0xBD64`. These values are independent of SimConnect and of the vibration output loop.

Vibration output stays limited to the supported WINCTRL hardware. The haptic engine, the PR #6 effects and the 50 Hz write loop are unchanged.

## Devices

The packaged `bridge-host` enumerates HID interfaces with `node-hid`, then opens each collection with the documented user-mode HID APIs. A collection is retained when `HidP_GetCaps` / `HidP_GetValueCaps` report at least one absolute analog axis from:

- Generic Desktop usages `0x30`–`0x38`: X, Y, Z, Rx, Ry, Rz, Slider, Dial, Wheel
- Simulation Controls usages: Aileron `0xB0`, Anti-Torque `0xB2`, Collective `0xB5`, Elevator `0xB8`, Rudder `0xBA`, Throttle `0xBB`

Known flight collections remain:

| Usage page | Usage | Meaning |
|------------|-------|---------|
| Generic Desktop `0x01` | `0x04` | Joystick |
| Generic Desktop `0x01` | `0x05` | Game pad |
| Generic Desktop `0x01` | `0x08` | Multi-axis controller |
| Simulation Controls `0x02` | `0x01`, `0x09`, `0x0A`, `0x20`, `0x21`, `0x24` | Flight simulation device, airplane, helicopter, flight control stick, flight stick, flight yoke |

A collection whose Windows usage is missing is still retained when it exposes those absolute analog axes. Keyboards, mice and collections without readable analog axes are rejected. Any manufacturer can appear. Presence in this list is not a claim that a given product was tested.

## Read path

1. Enumerate HID interfaces.
2. Open each path with shared `CreateFile` access. No exclusive lock is requested.
3. Read capabilities with `HidD_GetPreparsedData`, `HidP_GetCaps` and `HidP_GetValueCaps`.
4. Read input reports and decode each analog usage with `HidP_GetUsageValue`. `HidP_GetScaledUsageValue` is recorded when the device publishes a scaled value.
5. If HID acquisition cannot open a controller, and exactly one Windows joystick matches the same manufacturer and product IDs, the monitor falls back to `joyGetDevCapsW` and `joyGetPosEx`. WinMM exposes at most six axes named X, Y, Z, R, U and V. Those letters are not treated as pitch, roll, throttle or yaw.
6. Values older than 500 ms, failed decodes and out-of-range samples are treated as unavailable. Axis identities stay listed so a manual assignment can still be chosen. The UI shows unavailable indicators rather than a centered or idle value.

`IOCTL_HID_GET_REPORT_DESCRIPTOR` is a HID class request intended for drivers. The production launcher path does not use it. DirectInput is not stacked on top of the HID reader.

No calibration data is written.

## Role assignment

| Role | Automatic assignment | Otherwise |
|------|----------------------|-----------|
| Roll | Exactly one Aileron usage | Manual assignment or movement detection |
| Pitch | Exactly one Elevator usage | Manual assignment or movement detection |
| Yaw | Exactly one Rudder usage, or one Anti-Torque usage when no Rudder usage exists | Manual assignment or movement detection |
| Throttle | Exactly one Throttle usage | Manual assignment or movement detection |
| Throttle left / right | Not assigned automatically | Manual assignment or movement detection, including when two Throttle usages are present |

Generic Desktop axes and WinMM axis letters are never auto-mapped to these roles. Two identical throttle usages are not ordered into left and right.

The assignment lists and invert options live in the Controls gear panel. They are not shown permanently. The launcher stores manual assignments in its preferences and sends them to the bridge-host. An assignment can invert the displayed role. Assignments do not change device calibration and do not affect vibration output.

## Connection states

The Flight panel shows three independent states:

| State | Meaning |
|-------|---------|
| Haptic | WINCTRL vibration-device communication |
| Axes | Physical flight-controller acquisition |
| SimConnect | MSFS communication |

Haptic connected does not mean that physical axes are available.

## Hardware and simulator

| Source | Origin | When shown |
|--------|--------|------------|
| Hardware | User-mode HID reports, or WinMM only as a HID fallback | Whenever a flight controller is connected and a fresh sample is available, including while the vibration bridge is stopped and while MSFS is offline |
| Simulator | SimConnect control positions | Only while SimConnect is connected and core telemetry is fresh |

Hardware and Simulator use the same stick, throttle and rudder graphics, side by side when the panel is wide enough. A SimConnect value is never labelled as a physical measurement.

## Diagnostic command

If a live check fails, run one of:

```powershell
npm run hardware:diagnose
```

or, after installing the launcher:

```powershell
& "$env:LOCALAPPDATA\WinWing Vibration Bridge\bridge-host-x86_64-pc-windows-msvc.exe" --hardware-diagnose > hardware-diagnose.json
```

The report lists enumerated devices, retained and rejected interfaces, rejection reasons, Windows and HID errors, analog capabilities, one sample of raw and normalized values, WinMM fallback state, and whether the sidecar snapshot contains devices. Production logs do not record continuous axis motion.

## Frequencies

| Path | Rate |
|------|------|
| Hardware acquisition | about 30 Hz |
| Hardware rediscovery | every 3 s |
| Vibration output | 50 Hz |
| UI telemetry publish | ≤ 15 Hz |
| Controls render | frontend animation frame |

## Failure behaviour

- Missing hardware: Axes and Hardware show unavailable; Simulator is unchanged.
- Missing simulator: Simulator shows unavailable; Hardware continues if reports arrive.
- HID query or open failure: the interface is recorded with the exact error; rediscovery retries; error logs are rate-limited; WinMM is used only for a unique manufacturer/product match.
- Disconnect: handles are closed and live values are cleared.
- Unassigned role: the role stays unavailable. Axis identities remain listed in the gear panel.
