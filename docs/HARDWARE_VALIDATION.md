# Manual hardware validation protocol

Automated tests use mocked HID capabilities, mocked WinMM devices and synthetic reports. They are not a substitute for a live check.

This environment did not have flight-controller hardware or MSFS 2024. The steps below are the remaining maintainer validation.

## Preconditions

- Windows PC with at least one HID flight controller. Include a non-WINCTRL stick, throttle or rudder if one is available.
- Optional: WINCTRL Orion 2 Joystick Base 2 and Throttle Base II, to confirm diagnostics still work beside vibration output.
- Orion Bridge v1.2.1 launcher built from this branch, or a later qualified installer.
- Optional: SimAppPro closed for the first pass, then opened for the coexistence pass.
- Optional: MSFS 2024 for the simulator comparison.

Record the date, Windows version, each device name, USB VID/PID, and whether SimAppPro was running.

If Controls still shows axes unavailable, run the diagnostic command in [HARDWARE_AXES.md](HARDWARE_AXES.md) and keep the JSON report.

## 1. Hardware without the simulator

1. Leave MSFS closed.
2. Open the launcher and do **not** start the vibration bridge.
3. Confirm the three status chips separately: Haptic, Axes, SimConnect.
4. Confirm the Hardware section lists each connected flight controller, including a non-WINCTRL device if one is attached.
5. Confirm keyboards and mice are not listed as flight controllers.
6. Move each physical axis. The stick, throttle and rudder indicators must follow the assigned axes without a visible lag, stepped freeze or smoothed delay. Rapid back-and-forth movements must stay in order. Unavailable axes must stay unavailable, never a fake center.
7. If the device does not publish Simulation Controls usages, Roll, Pitch, Yaw and Throttle must stay unassigned until mapped.
8. Open the gear panel. Assign roll, pitch, yaw and throttle, or throttle left and right. Movement detection may be used by clicking Detect and moving one axis.
9. Invert one assigned axis and confirm only the displayed role reverses.
10. Unplug one device. Its Hardware values must clear. Plug it back in and confirm recovery within a few seconds. Re-check the manual assignment after reconnect.

## 2. Hardware and simulator together

1. Start MSFS 2024 and load a flight.
2. Confirm Simulator stick, levers and rudder follow the simulated controls.
3. Confirm Hardware continues to follow the physical controls.
4. If an aircraft leaves simulator controls at neutral while the hardware moves, Hardware must still move.
5. Start and stop the vibration bridge. Hardware diagnostics must continue. On WINCTRL hardware, vibration output must still work. A non-WINCTRL device must not receive vibration commands.

## 3. SimAppPro and shared access

1. Open SimAppPro, or the vendor tool for the attached device, with the same controllers connected.
2. Confirm Orion Bridge still reads axes.
3. On WINCTRL hardware, confirm a device test pulse can still be sent.
4. Confirm neither application requires exclusive access that blocks the other.

## 4. Mapping record

Fill this table from the live session. Do not assume a mapping that was not observed.

| Device | VID:PID | Physical control | HID or WinMM axis that moved | Assigned role | Notes |
|--------|---------|------------------|------------------------------|---------------|-------|
| | | Roll | | | |
| | | Pitch | | | |
| | | Yaw / rudder | | | |
| | | Throttle or left lever | | | |
| | | Right lever | | | |
| | | Other analog axes | | | |

## 5. Pass criteria

- Axes become live with the simulator closed and the vibration bridge stopped.
- Hardware values follow the physical controls at a visually continuous rate.
- Rapid successive movements are shown in order, without the display remaining on an older sample.
- Devices from another manufacturer can be listed and assigned.
- Simulator values follow SimConnect only.
- Missing, unassigned or stale data is shown as unavailable.
- WINCTRL vibration commands still work.
- No calibration is changed.

Until this protocol is completed, v1.2.1 hardware diagnostics are implemented and covered by automated mocks only.
