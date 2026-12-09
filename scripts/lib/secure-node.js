'use strict'

/**
 * Shared Node.js 22.x security floor for Orion Bridge.
 * Used by the build host gate and by packaged SEA runtime verification so the
 * two cannot drift apart.
 *
 * Floor: Node.js 22.24.0+ (December 2026 security release), major 22 only.
 * Bulletin: https://nodejs.org/en/blog/vulnerability/december-2026-security-releases
 */

const MIN_MAJOR = 22
const MIN_MINOR = 24
const MIN_PATCH = 0
const MAX_MAJOR = 22

const MIN_VERSION_LABEL = `${MIN_MAJOR}.${MIN_MINOR}.${MIN_PATCH}`

/**
 * @typedef {{ major: number, minor: number, patch: number, raw: string }} ParsedNodeVersion
 */

/**
 * Parse a Node version string (`v22.24.0`, `22.24.0`, etc.).
 * @param {unknown} version
 * @returns {ParsedNodeVersion | null}
 */
function parseNodeVersion(version) {
  if (typeof version !== 'string') return null
  // Entire stable X.Y.Z only (optional leading v). Reject prerelease / junk / multi-line.
  const trimmed = version.trim()
  if (trimmed.includes('\n') || trimmed.includes('\r')) return null
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(trimmed)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    raw: trimmed,
  }
}

/**
 * @param {ParsedNodeVersion} parsed
 * @returns {boolean}
 */
function isSecureNodeVersion(parsed) {
  if (!parsed) return false
  if (parsed.major !== MIN_MAJOR || parsed.major > MAX_MAJOR) return false
  if (parsed.minor < MIN_MINOR) return false
  if (parsed.minor === MIN_MINOR && parsed.patch < MIN_PATCH) return false
  return true
}

/**
 * @param {unknown} version
 * @returns {{ ok: true, parsed: ParsedNodeVersion } | { ok: false, reason: string, parsed: ParsedNodeVersion | null }}
 */
function evaluateNodeVersion(version) {
  const parsed = parseNodeVersion(version)
  if (!parsed) {
    return {
      ok: false,
      reason: `invalid Node.js version string: ${String(version)}`,
      parsed: null,
    }
  }
  if (parsed.major !== MIN_MAJOR) {
    return {
      ok: false,
      reason: `unsupported Node.js major ${parsed.major} (require ${MIN_MAJOR}.x >= ${MIN_VERSION_LABEL})`,
      parsed,
    }
  }
  if (!isSecureNodeVersion(parsed)) {
    return {
      ok: false,
      reason: `Node.js ${parsed.raw} is below the security floor ${MIN_VERSION_LABEL} (Node 22 series)`,
      parsed,
    }
  }
  return { ok: true, parsed }
}

/**
 * Assert the current process runtime meets the security floor.
 * @param {{ version?: string, exit?: (code: number) => void, error?: (msg: string) => void }} [opts]
 */
function assertSecureProcessNode(opts = {}) {
  const version = opts.version || process.versions.node
  const writeError = opts.error || ((msg) => console.error(msg))
  const exit = opts.exit || ((code) => process.exit(code))
  const result = evaluateNodeVersion(version.startsWith('v') ? version : `v${version}`)
  if (!result.ok) {
    writeError(`[security] Node.js ${MIN_VERSION_LABEL} or newer in the Node ${MIN_MAJOR} series is required; found ${version}`)
    writeError(`[security] ${result.reason}`)
    exit(1)
  }
}

module.exports = {
  MIN_MAJOR,
  MIN_MINOR,
  MIN_PATCH,
  MAX_MAJOR,
  MIN_VERSION_LABEL,
  parseNodeVersion,
  isSecureNodeVersion,
  evaluateNodeVersion,
  assertSecureProcessNode,
}
