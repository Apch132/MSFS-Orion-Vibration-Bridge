# Manual hardware validation protocol

Automated tests use mocked HID descriptors and reports. They are not a substitute for a live Orion 2 check.

This environment did not have WINCTRL hardware or MSFS 2024. The steps below are the remaining maintainer validation.

## Preconditions

- Windows PC with the Orion 2 Joystick Base 2 and/or Throttle Base II connected.
- Orion Bridge v1.2.1 launcher built from this branch, or a later qualified installer.
- Optional: SimAppPro closed for the first pass, then opened for the coexistence pass.
- Optional: MSFS 2024 for the simulator comparison.

Record the date, Windows version, device firmware if known, and whether SimAppPro was running.

## 1. Hardware without the simulator

1. Leave MSFS closed.
2. Open the launcher and do **not** start the vibration bridge.
3. Confirm the Hardware section reports each connected base.
4. Move the joystick fully left, right, forward and back. The Hardware stick pip must follow. Unavailable axes must show `—`, never a fake center.
5. Move each throttle lever through its travel. Record which displayed HID axis changes.
6. Unplug one base. Its Hardware values must clear. Plug it back in and confirm recovery within a few seconds.

## 2. Hardware and simulator together

1. Start MSFS 2024 and load a flight.
2. Confirm Simulator stick and levers follow the simulated surfaces.
3. Confirm Hardware continues to follow the physical controls.
4. If an aircraft leaves simulator controls at neutral while the hardware moves, Hardware must still move.
5. Start and stop the vibration bridge. Hardware diagnostics must continue. Vibration output must still work.

## 3. SimAppPro coexistence

1. Open SimAppPro with the same devices connected.
2. Confirm Orion Bridge still reads axes and can still send a device test pulse.
3. Confirm neither application requires exclusive access that blocks the other.

## 4. Mapping record

Fill this table from the live session. Do not assume a mapping that was not observed.

| Device | Physical control | HID usage that moved | Notes |
|--------|------------------|----------------------|-------|
| Joystick Base 2 | Stick X | | |
| Joystick Base 2 | Stick Y | | |
| Joystick Base 2 | Other analog axes | | |
| Throttle Base II | Left lever | | |
| Throttle Base II | Right lever | | |
| Throttle Base II | Other analog axes | | |

## 5. Pass criteria

- Hardware values follow the physical controls with the simulator closed.
- Simulator values follow SimConnect only.
- Missing or stale data is shown as unavailable.
- Vibration commands still work.
- No calibration is changed.

Until this protocol is completed, v1.2.1 hardware diagnostics are implemented and covered by automated mocks only.
