# Hardware axis diagnostics

The launcher Controls panel reads physical axes from HID flight controllers. Detection is not limited to WINCTRL devices or to USB IDs `0xBEA8` and `0xBD64`. These values are independent of SimConnect and of the vibration output loop.

Vibration output stays limited to the supported WINCTRL hardware. The haptic engine, the PR #6 effects and the 50 Hz write loop are unchanged.

## Devices

A HID interface is opened for diagnostics when Windows reports one of these collections:

| Usage page | Usage | Meaning |
|------------|-------|---------|
| Generic Desktop `0x01` | `0x04` | Joystick |
| Generic Desktop `0x01` | `0x05` | Game pad |
| Generic Desktop `0x01` | `0x08` | Multi-axis controller |
| Simulation Controls `0x02` | `0x01`, `0x09`, `0x0A`, `0x20`, `0x21`, `0x24` | Flight simulation device, airplane, helicopter, flight control stick, flight stick, flight yoke |

Keyboards, mice and other collections are ignored. Any manufacturer can appear if it exposes one of the collections above. Presence in this list is not a claim that a given product was tested.

## Read path

1. The packaged `bridge-host` sidecar enumerates HID interfaces with `node-hid`.
2. For each flight-controller collection, the HID report descriptor is read with the documented Windows request `IOCTL_HID_GET_REPORT_DESCRIPTOR` (`0x000B0007`, `hidport.h`).
3. A local parser extracts analog axes from the descriptor:
   - Generic Desktop usages `0x30`–`0x38`: X, Y, Z, Rx, Ry, Rz, Slider, Dial, Wheel
   - Simulation Controls usages documented in the USB HID Usage Tables: Aileron `0xB0`, Anti-Torque `0xB2`, Collective `0xB5`, Elevator `0xB8`, Rudder `0xBA`, Throttle `0xBB`
4. Input reports are read on a non-exclusive HID handle. The vibration writer keeps its own WINCTRL handles and packet format.
5. If the descriptor cannot be read, and exactly one Windows joystick matches the same manufacturer and product IDs, the monitor falls back to the documented WinMM functions `joyGetDevCapsW` and `joyGetPosEx`. WinMM exposes at most six axes named X, Y, Z, R, U and V. Those letters are not treated as pitch, roll, throttle or yaw. Microsoft documents R as "rudder or fourth joystick axis".
6. Values older than 500 ms, truncated reports and out-of-range samples are treated as unavailable. The UI shows `—` rather than a centered or idle value.

No calibration data is written. No exclusive HID lock is requested.

## Role assignment

| Role | Automatic assignment | Otherwise |
|------|----------------------|-----------|
| Roll | Exactly one Aileron usage | Manual assignment |
| Pitch | Exactly one Elevator usage | Manual assignment |
| Yaw | Exactly one Rudder usage, or one Anti-Torque usage when no Rudder usage exists | Manual assignment |
| Throttle | Exactly one Throttle usage | Manual assignment |
| Throttle left / right | Not assigned automatically | Manual assignment, including when two Throttle usages are present |

Generic Desktop axes and WinMM axis letters are never auto-mapped to these roles. Two identical throttle usages are not ordered into left and right.

The launcher stores manual assignments in its preferences and sends them to the bridge-host. An assignment can invert the displayed role. Assignments do not change device calibration and do not affect vibration output.

## Hardware and simulator

| Source | Origin | When shown |
|--------|--------|------------|
| Hardware | USB HID reports, or WinMM only as a descriptor fallback | Whenever a flight controller is connected and a fresh sample is available, including while the vibration bridge is stopped and while MSFS is offline |
| Simulator | SimConnect control positions | Only while SimConnect is connected and core telemetry is fresh |

A SimConnect value is never labelled as a physical measurement.

## Frequencies

| Path | Rate |
|------|------|
| Hardware acquisition | about 30 Hz |
| Hardware rediscovery | every 3 s |
| Vibration output | 50 Hz |
| UI telemetry publish | ≤ 15 Hz |
| Controls render | frontend animation frame |

## Failure behaviour

- Missing hardware: Hardware shows unavailable; Simulator is unchanged.
- Missing simulator: Simulator shows unavailable; Hardware continues if reports arrive.
- Descriptor or open failure: the device stays unavailable unless the unique WinMM fallback succeeds; rediscovery retries; error logs are rate-limited.
- Disconnect: handles are closed and values are cleared.
- Unassigned role: the role stays unavailable. Raw axes remain listed.
