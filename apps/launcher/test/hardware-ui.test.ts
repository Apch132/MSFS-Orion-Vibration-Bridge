import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { asTelemetrySnapshot, createEmptyHardware, createEmptyTelemetry } from '../src/telemetry/types'
import { getMessages } from '../src/i18n'
import { validateAndMigratePreferences } from '../src/preferences/validate'

describe('hardware telemetry mapping', () => {
  it('keeps missing hardware axes null instead of a fake center', () => {
    const snap = asTelemetrySnapshot({ schemaVersion: 1, controls: { stickX: 0.4 } })
    assert.ok(snap)
    assert.equal(snap!.hardware.joystick.x, null)
    assert.equal(snap!.hardware.throttle.y, null)
    assert.equal(snap!.controls.stickX, 0.4)
  })

  it('does not copy simulator controls into the hardware snapshot', () => {
    const snap = asTelemetrySnapshot({
      controls: { stickX: 1, stickY: -1, leftThrottle: 0.9, rightThrottle: 0.1 },
      hardware: {
        available: true,
        stale: false,
        joystick: { connected: true, available: true, x: -0.2, y: 0.3 },
        throttle: { connected: true, available: true, x: 0.4, y: 0.6, axes: [] },
      },
    })
    assert.equal(snap!.controls.stickX, 1)
    assert.equal(snap!.hardware.joystick.x, -0.2)
    assert.equal(snap!.hardware.throttle.x, 0.4)
  })

  it('empty telemetry exposes unavailable hardware', () => {
    const empty = createEmptyTelemetry()
    assert.equal(empty.hardware.available, false)
    assert.equal(createEmptyHardware().joystick.available, false)
  })

  it('translates hardware and simulator labels in every locale', () => {
    for (const locale of ['en', 'fr', 'de'] as const) {
      const messages = getMessages(locale)
      assert.ok(messages.flight.hardware)
      assert.ok(messages.flight.simulator)
      assert.ok(messages.flight.hardwareUnavailable)
      assert.ok(messages.flight.simulatorUnavailable)
      assert.ok(messages.flight.hardwareMappingNote)
      assert.ok(messages.flight.hardwareRoll)
      assert.ok(messages.flight.hardwarePitch)
      assert.ok(messages.flight.hardwareYaw)
      assert.ok(messages.flight.hardwareAssignNone)
      assert.ok(messages.flight.hardwareConfig)
      assert.ok(messages.flight.hardwareDetect)
      assert.ok(messages.flight.axesConnected)
      assert.ok(messages.hid.connected.includes('Haptic') || messages.hid.connected.includes('Haptique') || messages.hid.connected.includes('Haptik'))
    }
  })

  it('keeps unassigned flight roles null', () => {
    const snap = asTelemetrySnapshot({
      hardware: {
        available: true,
        stale: false,
        devices: [{
          id: '044F:B10A:slot0:1:4:na',
          name: 'Other stick',
          vendorId: 0x044f,
          productId: 0xb10a,
          connected: true,
          available: true,
          stale: false,
          source: 'hid',
          axes: [{ usagePage: 1, usage: 0x30, name: 'X', index: 0, raw: 10, logicalMin: 0, logicalMax: 100, valid: true, normalized: 0.1 }],
        }],
      },
    })
    assert.equal(snap!.hardware.devices.length, 1)
    assert.equal(snap!.hardware.roles.roll.value, null)
    assert.equal(snap!.hardware.joystick.x, null)
  })

  it('keeps a saved hardware assignment after preference reload', () => {
    const saved = validateAndMigratePreferences({
      hardwareAssignment: {
        roll: { deviceId: '4098:BEA8:slot0:1:4:na', usagePage: 1, usage: 0x30, index: 0, invert: false },
        pitch: { deviceId: '4098:BEA8:slot0:1:4:na', usagePage: 1, usage: 0x31, index: 0, invert: true },
        yaw: { deviceId: '4098:BEF0:slot0:1:4:na', usagePage: 1, usage: 0x35, index: 0, invert: false },
        throttleLeft: { deviceId: '4098:BD64:slot0:1:4:na', usagePage: 1, usage: 0x30, index: 0, invert: false },
        throttleRight: { deviceId: '4098:BD64:slot0:1:4:na', usagePage: 1, usage: 0x31, index: 0, invert: false },
      },
    })
    const reloaded = validateAndMigratePreferences(JSON.parse(JSON.stringify(saved)))
    assert.equal(reloaded.hardwareAssignment.roll?.usage, 0x30)
    assert.equal(reloaded.hardwareAssignment.pitch?.invert, true)
    assert.equal(reloaded.hardwareAssignment.yaw?.usage, 0x35)
    assert.equal(reloaded.hardwareAssignment.throttleRight?.usage, 0x31)
  })
})
