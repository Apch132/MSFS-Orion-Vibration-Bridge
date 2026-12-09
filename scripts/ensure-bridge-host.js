/**
 * Ensure the Tauri sidecar binary exists and embeds a secure Node runtime.
 * Rebuild when missing, forced, or when the packaged runtime check fails.
 * Used by tauri beforeDevCommand / beforeBuildCommand.
 */

'use strict'

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
require('./lib/secure-node').assertSecureProcessNode()

const TARGET_TRIPLE = 'x86_64-pc-windows-msvc'
const TAURI_NAMED = path.join(
  ROOT,
  'apps',
  'launcher',
  'src-tauri',
  'binaries',
  `bridge-host-${TARGET_TRIPLE}.exe`,
)

const force = process.argv.includes('--force')

function exitFromSpawn(result, label) {
  if (result.error) {
    console.error(`[ensure-bridge-host] ${label} failed to launch: ${result.error.message}`)
    process.exit(1)
  }
  if (result.status === null) {
    const signal = result.signal ? ` (signal ${result.signal})` : ''
    console.error(`[ensure-bridge-host] ${label} did not exit cleanly${signal}`)
    process.exit(1)
  }
  process.exit(result.status)
}

function verifyExistingSidecar() {
  const check = spawnSync(
    process.execPath,
    [path.join(__dirname, 'verify-packaged-runtime.js'), TAURI_NAMED],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true },
  )
  if (check.error || check.status === null || check.status !== 0) {
    const detail = check.error?.message
      || (check.stderr || '').trim()
      || (check.stdout || '').trim()
      || `exit ${check.status}`
    console.warn(`[ensure-bridge-host] existing sidecar failed runtime check: ${detail}`)
    return false
  }
  if (check.stdout) process.stdout.write(check.stdout)
  if (check.stderr) process.stderr.write(check.stderr)
  return true
}

function rebuildSidecar() {
  console.log('[ensure-bridge-host] building bridge-host sidecar...')
  const result = spawnSync(process.execPath, [path.join(__dirname, 'build-bridge-host.js')], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  exitFromSpawn(result, 'build-bridge-host')
}

if (!force && fs.existsSync(TAURI_NAMED)) {
  if (verifyExistingSidecar()) {
    console.log(`[ensure-bridge-host] sidecar present and verified: ${TAURI_NAMED}`)
    process.exit(0)
  }
  console.warn('[ensure-bridge-host] rebuilding sidecar after failed verification')
}

rebuildSidecar()
