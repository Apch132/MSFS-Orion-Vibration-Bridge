'use strict'

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const {
  MIN_VERSION_LABEL,
  evaluateNodeVersion,
} = require('./lib/secure-node')

const file = process.argv[2]
if (!file || !fs.existsSync(file)) {
  console.error('[security] Built executable not found: ' + file)
  process.exit(1)
}

const result = spawnSync(file, ['--runtime-version'], {
  encoding: 'utf8',
  timeout: 15000,
  windowsHide: true,
})

if (result.error) {
  console.error('[security] Cannot launch packaged executable:', result.error.message)
  process.exit(1)
}

if (result.status === null) {
  const signal = result.signal ? ` (signal ${result.signal})` : ''
  console.error(`[security] Packaged executable did not exit cleanly${signal}`)
  process.exit(1)
}

if (result.status !== 0) {
  console.error(
    '[security] Cannot verify embedded Node.js version:',
    (result.stderr || '').trim() || `exit ${result.status}`,
  )
  process.exit(result.status || 1)
}

const version = (result.stdout || '').trim()
const evaluation = evaluateNodeVersion(version)
if (!evaluation.ok) {
  console.error(
    '[security] Executable contains vulnerable or unsupported Node.js: ' + version,
  )
  console.error(`[security] ${evaluation.reason}`)
  console.error(
    `[security] Packaged SEA must embed Node.js ${MIN_VERSION_LABEL}+ (same floor as the build host).`,
  )
  process.exit(1)
}

console.log('[security] Verified embedded Node.js ' + version + ' in ' + file)
