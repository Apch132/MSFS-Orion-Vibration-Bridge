import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { asTelemetrySnapshot, createEmptyHardware, createEmptyTelemetry } from '../src/telemetry/types'
import { getMessages } from '../src/i18n'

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
    }
  })
})
