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
4. Drain queued input reports on each acquisition tick and decode the newest report with `HidP_GetUsageValue`. `HidP_GetScaledUsageValue` is recorded when the device publishes a scaled value. Older queued reports are discarded so the display follows the current physical position.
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

The Hardware / Simulator panel is a diagnostic comparison. It helps locate the origin of an abnormal control behaviour. It does not issue an automatic verdict. A difference between the two sides can come from:

- a possible hardware or sensor fault
- jitter or drift
- a calibration problem
- a wrong assignment in MSFS
- a sensitivity curve or dead zone
- an aircraft-specific response
- a difference between the physical command and the value reported by SimConnect

Hardware values are shown without display smoothing, so jitter, drift and sensor anomalies remain visible.

## Physical axis configuration

Orion Bridge does not hard-code manufacturer mappings in the acquisition engine. Generic Desktop usage names such as X or Y are axis identities, not confirmed flight roles.

Four states must stay distinct:

| State | Meaning |
|-------|---------|
| Detected hardware | Windows reported the device and the monitor retained a readable collection |
| Enumerated axes | HidP reported absolute analog usages on that collection |
| Verified mapping | A live session confirmed which physical control moves which enumerated axis |
| Proposed mapping | A likely correspondence that has not been confirmed on real hardware |

### Proposed WINCTRL Orion 2 configuration

The following table is **indicative only**. It was proposed from the maintainer's connected hardware list. It is not a verified mapping. Do not treat an HID usage name as proof of roll, pitch, yaw or throttle.

| Function | Hardware | Proposed HID axis | Status |
|----------|----------|-------------------|--------|
| Detected | WINCTRL Orion Joystick Base Metal 2 + JGRIP-F16 (`4098:BEA8`) | — | Detected by the maintainer |
| Detected | WINCTRL CarrierAce MFD C (`4098:BEE0`) | — | Detected by the maintainer |
| Detected | WINCTRL Orion Throttle Base II + F15EX HANDLE L + F15EX HANDLE R (`4098:BD64`) | — | Detected by the maintainer |
| Detected | WINCTRL Orion Combat Rudder Pedals Metal (`4098:BEF0`) | — | Detected by the maintainer |
| Roll | WINCTRL Orion 2 + F-16 | X | Proposed, not confirmed |
| Pitch | WINCTRL Orion 2 + F-16 | Y | Proposed, not confirmed |
| Yaw | WINCTRL Orion Combat Rudder Pedals Metal | Rz | Proposed, not confirmed |
| Left throttle | WINCTRL Orion 2 + F-15EX | X | Proposed, not confirmed |
| Right throttle | WINCTRL Orion 2 + F-15EX | Y | Proposed, not confirmed |

The maintainer reported that 18 HID axes were available in the assignment lists and that assignment and physical reading worked with MSFS closed. That confirms detection and enumeration on that PC. It does not confirm the proposed role table.

Community results can be added later, one verified row at a time. A new row stays **proposed** until a live session records the device, the axis that moved, and the assigned role.

### Manual assignment

1. Open the Controls gear panel.
2. For each role, choose the device and HID axis from the list.
3. Leave a role unassigned if the correspondence is unknown. The indicator stays unavailable.

### Movement detection

Click **Detect movement** for a role, then move only the intended physical control. The launcher assigns the axis whose live value changes the most. Confirm the result before flying.

### Axis inversion

Use **Invert** on a role when the displayed direction is opposite to the physical movement. Inversion changes only the displayed role. It does not write a device calibration.

### Single and dual throttle

- One throttle lever: assign **Throttle**.
- Two levers: assign **Throttle left** and **Throttle right** separately. Two HID axes are never ordered automatically.

### Identify axes in Windows

1. Press Win+R, type `joy.cpl`, and open the game-controller panel.
2. Select the device and open its properties or test page.
3. Move one physical control at a time and note which Windows axis moves.
4. Match that movement to the HID axis shown in the Orion Bridge gear panel.
5. Record the result in the mapping table as verified only after this observation.

Windows axis letters and HID usage names can differ. Confirm both sides before saving an assignment.

### Export a diagnostic

If detection, assignment or refresh fails, export a one-shot report:

```powershell
& "$env:LOCALAPPDATA\WinWing Vibration Bridge\bridge-host-x86_64-pc-windows-msvc.exe" --hardware-diagnose > hardware-diagnose.json
```

Keep the JSON with the Windows version, device list and whether MSFS or SimAppPro was running.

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
| Hardware acquisition | at least 30 Hz, newest queued report kept |
| Hardware UI publication | at least 30 Hz when a hardware value changes |
| Hardware rediscovery | every 3 s |
| Vibration output | 50 Hz |
| Simulator UI telemetry publish | ≤ 15 Hz |
| Controls render | frontend animation frame, no hardware smoothing |

## Failure behaviour

- Missing hardware: Axes and Hardware show unavailable; Simulator is unchanged.
- Missing simulator: Simulator shows unavailable; Hardware continues if reports arrive.
- HID query or open failure: the interface is recorded with the exact error; rediscovery retries; error logs are rate-limited; WinMM is used only for a unique manufacturer/product match.
- Disconnect: handles are closed and live values are cleared.
- Unassigned role: the role stays unavailable. Axis identities remain listed in the gear panel.
