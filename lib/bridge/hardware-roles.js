/**
 * Flight-role assignment for physical axes.
 *
 * Automatic roles are used only when a HID Simulation Controls usage identifies
 * the axis and that usage occurs once. Generic Desktop axes and Windows joystick
 * letters stay unassigned until the user maps them.
 */

'use strict'

const { normalizeHardwareAxis } = require('./hid-report')

const ROLE_KEYS = Object.freeze([
  'roll',
  'pitch',
  'yaw',
  'throttle',
  'throttleLeft',
  'throttleRight',
])

const BIPOLAR_ROLES = new Set(['roll', 'pitch', 'yaw'])

function emptyAssignment() {
  const assignment = {}
  for (const role of ROLE_KEYS) assignment[role] = null
  return assignment
}

function normalizeAxisRef(raw) {
  if (!raw || typeof raw !== 'object') return null
  const deviceId = typeof raw.deviceId === 'string' ? raw.deviceId.trim() : ''
  const usagePage = Number(raw.usagePage)
  const usage = Number(raw.usage)
  const index = Number(raw.index)
  if (!deviceId || !Number.isInteger(usagePage) || !Number.isInteger(usage)) return null
  return {
    deviceId,
    usagePage,
    usage,
    index: Number.isInteger(index) && index >= 0 ? index : 0,
    invert: Boolean(raw.invert),
  }
}

function normalizeAssignment(raw) {
  const assignment = emptyAssignment()
  if (!raw || typeof raw !== 'object') return assignment
  for (const role of ROLE_KEYS) assignment[role] = normalizeAxisRef(raw[role])
  return assignment
}

function axisRefKey(ref) {
  if (!ref) return ''
  return `${ref.deviceId}|${ref.usagePage}|${ref.usage}|${ref.index || 0}`
}

function flattenAxes(devices) {
  const axes = []
  for (const device of devices || []) {
    if (!device || device.stale) continue
    for (const axis of device.axes || []) {
      axes.push({ device, axis })
    }
  }
  return axes
}

function findAxis(devices, ref) {
  if (!ref) return null
  const device = (devices || []).find((item) => item.id === ref.deviceId)
  if (!device || device.stale) return null
  const axis = (device.axes || []).find((item) => (
    item.usagePage === ref.usagePage
    && item.usage === ref.usage
    && (item.index || 0) === (ref.index || 0)
    && item.valid !== false
    && item.normalized != null
  ))
  if (!axis) return null
  return { device, axis }
}

function roleValue(axis, role, invert) {
  if (!axis || axis.valid === false) return null
  let value
  if (BIPOLAR_ROLES.has(role)) {
    value = normalizeHardwareAxis(axis, { bipolar: true })
  } else {
    const bipolar = normalizeHardwareAxis(axis, { bipolar: axis.logicalMin < 0 })
    if (bipolar == null) return null
    value = axis.logicalMin < 0 ? (bipolar + 1) / 2 : normalizeHardwareAxis(axis, { bipolar: false })
  }
  if (value == null) return null
  if (!invert) return value
  if (BIPOLAR_ROLES.has(role)) return -value
  return 1 - value
}

function uniqueUsage(devices, usagePage, usage) {
  const matches = flattenAxes(devices).filter(({ axis }) => (
    axis.usagePage === usagePage && axis.usage === usage && axis.valid !== false
  ))
  return matches.length === 1 ? matches[0] : null
}

function suggestAutomaticRoles(devices) {
  const suggestion = emptyAssignment()
  const aileron = uniqueUsage(devices, 0x02, 0xb0)
  const elevator = uniqueUsage(devices, 0x02, 0xb8)
  const rudder = uniqueUsage(devices, 0x02, 0xba)
  const antiTorque = uniqueUsage(devices, 0x02, 0xb2)
  const throttles = flattenAxes(devices).filter(({ axis }) => (
    axis.usagePage === 0x02 && axis.usage === 0xbb && axis.valid !== false
  ))

  if (aileron) {
    suggestion.roll = {
      deviceId: aileron.device.id,
      usagePage: 0x02,
      usage: 0xb0,
      index: aileron.axis.index || 0,
      invert: false,
    }
  }
  if (elevator) {
    suggestion.pitch = {
      deviceId: elevator.device.id,
      usagePage: 0x02,
      usage: 0xb8,
      index: elevator.axis.index || 0,
      invert: false,
    }
  }
  if (rudder) {
    suggestion.yaw = {
      deviceId: rudder.device.id,
      usagePage: 0x02,
      usage: 0xba,
      index: rudder.axis.index || 0,
      invert: false,
    }
  } else if (antiTorque) {
    suggestion.yaw = {
      deviceId: antiTorque.device.id,
      usagePage: 0x02,
      usage: 0xb2,
      index: antiTorque.axis.index || 0,
      invert: false,
    }
  }
  if (throttles.length === 1) {
    suggestion.throttle = {
      deviceId: throttles[0].device.id,
      usagePage: 0x02,
      usage: 0xbb,
      index: throttles[0].axis.index || 0,
      invert: false,
    }
  }
  return suggestion
}

function resolveRole(devices, role, manual, automatic) {
  const chosen = manual || automatic || null
  const source = manual ? 'manual' : automatic ? 'auto' : 'none'
  const found = findAxis(devices, chosen)
  return {
    value: found ? roleValue(found.axis, role, chosen.invert) : null,
    deviceId: chosen ? chosen.deviceId : null,
    usagePage: chosen ? chosen.usagePage : null,
    usage: chosen ? chosen.usage : null,
    index: chosen ? chosen.index : null,
    name: found ? found.axis.name : null,
    invert: Boolean(chosen && chosen.invert),
    source,
  }
}

function resolveHardwareRoles(devices, assignment) {
  const manual = normalizeAssignment(assignment)
  const automatic = suggestAutomaticRoles(devices)
  const roles = {}
  const assignmentSource = {}
  for (const role of ROLE_KEYS) {
    roles[role] = resolveRole(devices, role, manual[role], manual[role] ? null : automatic[role])
    assignmentSource[role] = roles[role].source
  }
  return { roles, assignmentSource, automatic }
}

module.exports = {
  ROLE_KEYS,
  emptyAssignment,
  normalizeAssignment,
  axisRefKey,
  suggestAutomaticRoles,
  resolveHardwareRoles,
  roleValue,
}
