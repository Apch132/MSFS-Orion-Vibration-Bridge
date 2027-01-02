# Hardware axis diagnostics

The launcher Controls panel reads physical USB axes from supported WINCTRL devices. These values are independent of SimConnect and of the vibration output loop.

## Devices

| Device | USB ID | Role in this diagnostic |
|--------|--------|-------------------------|
| WINCTRL Orion 2 Joystick Base 2 | VID `0x4098` PID `0xBEA8` | Physical stick axes |
| WINCTRL Orion 2 Throttle Base II | VID `0x4098` PID `0xBD64` | Physical throttle axes |

Other PIDs are ignored.

## Read path

1. The packaged `bridge-host` sidecar enumerates HID interfaces with `node-hid`.
2. For each supported PID it prefers a Generic Desktop joystick or gamepad collection (`usagePage` 1, `usage` 4 or 5). If none is advertised, the first matching interface is used.
3. The HID report descriptor is read with the documented Windows request `IOCTL_HID_GET_REPORT_DESCRIPTOR` (`0x000B0007`, `hidport.h`).
4. A local parser extracts Generic Desktop axis usages `0x30`–`0x38` (X, Y, Z, Rx, Ry, Rz, Slider, Dial, Wheel), including report ID, bit offset, bit size and logical range.
5. Input reports are read on a second, non-exclusive HID handle. The existing vibration writer keeps its own handle and packet format.
6. Axis values are normalized from the descriptor logical range. Joystick X/Y are shown as bipolar values around the logical midpoint. Other axes are shown as `0..1`.
7. Values older than 500 ms, truncated reports and out-of-range samples are treated as unavailable. The UI shows `—` rather than a centered or idle value.

No calibration data is written to the device. No exclusive HID lock is requested.

## Hardware and simulator

| Source | Origin | When shown |
|--------|--------|------------|
| Hardware | USB HID reports | Whenever a supported device is connected and a fresh decoded report is available, including while the vibration bridge is stopped and while MSFS is offline |
| Simulator | SimConnect `AILERON POSITION`, `ELEVATOR POSITION`, throttle levers, rudder and brakes | Only while SimConnect is connected and core telemetry is fresh |

A SimConnect value is never labelled as a physical measurement.

## Frequencies

| Path | Rate |
|------|------|
| Hardware acquisition | about 30 Hz |
| Hardware rediscovery | every 3 s |
| Vibration output | 50 Hz |
| UI telemetry publish | ≤ 15 Hz |
| Controls render | frontend animation frame |

## Mapping limits

Axis identity comes from the live HID usage, not from a hardcoded report layout.

Public Linux reports for the joystick base show stick motion on `ABS_X` / `ABS_Y`. That supports displaying joystick HID X/Y as the stick. A public dump of the joystick report descriptor itself was not available for this work, so the runtime still parses the descriptor from the connected device.

Public reports for the throttle base show several analog axes. They do **not** prove which HID usage is the left lever and which is the right lever. The launcher therefore labels throttle axes by HID usage (`HID X`, `HID Y`, and any other decoded analog axes). Left/right assignment remains a live-hardware check.

## Failure behaviour

- Missing hardware: Hardware shows unavailable; Simulator is unchanged.
- Missing simulator: Simulator shows unavailable; Hardware continues if USB reports arrive.
- Descriptor or open failure: the device stays unavailable; the monitor retries on the rediscovery interval; error logs are rate-limited.
- Disconnect: handles are closed and values are cleared.
