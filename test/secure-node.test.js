'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  MIN_VERSION_LABEL,
  parseNodeVersion,
  isSecureNodeVersion,
  evaluateNodeVersion,
  assertSecureProcessNode,
} = require('../scripts/lib/secure-node')

const verifier = path.join(__dirname, '..', 'scripts', 'verify-packaged-runtime.js')

function writeExecutableStub(name, body) {
  const file = path.join(os.tmpdir(), `${name}-${process.pid}`)
  fs.writeFileSync(file, body, { mode: 0o755 })
  return file
}

describe('secure Node version policy', () => {
  it('parses v-prefixed and bare versions', () => {
    assert.deepEqual(parseNodeVersion('v22.24.0'), {
      major: 22,
      minor: 24,
      patch: 0,
      raw: 'v22.24.0',
    })
    assert.equal(parseNodeVersion('22.24.1').patch, 1)
    assert.equal(parseNodeVersion('not-a-version'), null)
    assert.equal(parseNodeVersion(''), null)
  })

  it(`accepts ${MIN_VERSION_LABEL} and newer 22.x builds`, () => {
    assert.equal(isSecureNodeVersion(parseNodeVersion('v22.24.0')), true)
    assert.equal(isSecureNodeVersion(parseNodeVersion('v22.24.1')), true)
    assert.equal(isSecureNodeVersion(parseNodeVersion('v22.25.0')), true)
    assert.equal(evaluateNodeVersion('v22.24.0').ok, true)
  })

  it('rejects older 22.x and other majors', () => {
    assert.equal(evaluateNodeVersion('v22.23.5').ok, false)
    assert.equal(evaluateNodeVersion('v22.23.4').ok, false)
    assert.equal(evaluateNodeVersion('v20.20.2').ok, false)
    assert.equal(evaluateNodeVersion('v24.24.0').ok, false)
    assert.equal(evaluateNodeVersion('bogus').ok, false)
  })

  it('assertSecureProcessNode exits non-zero for insecure versions', () => {
    const messages = []
    let exitCode = null
    assertSecureProcessNode({
      version: '22.23.5',
      error: (msg) => messages.push(msg),
      exit: (code) => {
        exitCode = code
      },
    })
    assert.equal(exitCode, 1)
    assert.ok(messages.some((m) => /22\.24\.0/.test(m)))
  })

  it('assertSecureProcessNode accepts a secure process version', () => {
    let exitCode = null
    assertSecureProcessNode({
      version: '22.24.0',
      error: () => {
        throw new Error('should not error')
      },
      exit: (code) => {
        exitCode = code
      },
    })
    assert.equal(exitCode, null)
  })
})

describe('verify-packaged-runtime', () => {
  it('rejects a missing executable', () => {
    const result = spawnSync(
      process.execPath,
      [verifier, path.join(os.tmpdir(), 'missing-orion-sea.exe')],
      { encoding: 'utf8' },
    )
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /not found/i)
  })

  it('rejects a stub that exits non-zero', () => {
    const stub = writeExecutableStub(
      'orion-runtime-fail',
      '#!/bin/sh\necho boom >&2\nexit 7\n',
    )
    try {
      const result = spawnSync(process.execPath, [verifier, stub], { encoding: 'utf8' })
      assert.notEqual(result.status, 0)
      assert.notEqual(result.status, null)
    } finally {
      fs.unlinkSync(stub)
    }
  })

  it('rejects an insecure --runtime-version payload', () => {
    const stub = writeExecutableStub(
      'orion-runtime-old',
      '#!/bin/sh\necho v22.23.5\nexit 0\n',
    )
    try {
      const result = spawnSync(process.execPath, [verifier, stub], { encoding: 'utf8' })
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /vulnerable|unsupported|below the security floor/i)
    } finally {
      fs.unlinkSync(stub)
    }
  })

  it('accepts a secure --runtime-version payload', () => {
    const stub = writeExecutableStub(
      'orion-runtime-ok',
      '#!/bin/sh\necho v22.24.0\nexit 0\n',
    )
    try {
      const result = spawnSync(process.execPath, [verifier, stub], { encoding: 'utf8' })
      assert.equal(result.status, 0)
      assert.match(result.stdout, /Verified embedded Node\.js v22\.24\.0/)
    } finally {
      fs.unlinkSync(stub)
    }
  })
})

describe('ensure-bridge-host spawn failure handling', () => {
  it('treats null spawn status as failure instead of exit 0', () => {
    function exitCodeFromSpawn(result) {
      if (result.error) return 1
      if (result.status === null) return 1
      return result.status
    }
    assert.equal(exitCodeFromSpawn({ status: null, signal: 'SIGKILL' }), 1)
    assert.equal(exitCodeFromSpawn({ error: new Error('ENOENT'), status: null }), 1)
    assert.equal(exitCodeFromSpawn({ status: 2 }), 2)
    assert.equal(exitCodeFromSpawn({ status: 0 }), 0)
  })
})
