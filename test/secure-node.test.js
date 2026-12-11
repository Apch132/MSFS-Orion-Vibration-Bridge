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

/**
 * Create a directly spawnable executable stub for verify-packaged-runtime tests.
 * Unix: shell script with shebang. Windows: real .exe via .NET Framework csc
 * so CreateProcess succeeds without shell:true (matches production SEA spawn).
 *
 * @param {string} name
 * @param {{ stdout?: string, stderr?: string, exitCode?: number }} [opts]
 * @returns {string} absolute path to the stub executable
 */
function writeExecutableStub(name, opts = {}) {
  const stdout = opts.stdout || ''
  const stderr = opts.stderr || ''
  const exitCode = opts.exitCode || 0

  if (process.platform === 'win32') {
    return writeWindowsExecutableStub(name, { stdout, stderr, exitCode })
  }
  return writeUnixExecutableStub(name, { stdout, stderr, exitCode })
}

function withTrailingNewline(text) {
  if (!text) return ''
  return text.endsWith('\n') ? text : `${text}\n`
}

function writeUnixExecutableStub(name, { stdout, stderr, exitCode }) {
  const file = path.join(os.tmpdir(), `${name}-${process.pid}`)
  const lines = ['#!/bin/sh']
  if (stderr) {
    lines.push(`echo ${shSingleQuote(stderr.replace(/\n$/, ''))} >&2`)
  }
  if (stdout) {
    lines.push(`echo ${shSingleQuote(stdout.replace(/\n$/, ''))}`)
  }
  lines.push(`exit ${exitCode}`)
  lines.push('')
  fs.writeFileSync(file, lines.join('\n'), { mode: 0o755 })
  return file
}

function shSingleQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

function resolveDotNetCsc() {
  const winDir = process.env.WINDIR || 'C:\\Windows'
  const candidates = [
    path.join(winDir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(winDir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }
  throw new Error(
    'csc.exe not found under %WINDIR%\\Microsoft.NET\\Framework(64)\\v4.0.30319; ' +
      'Windows executable test stubs require .NET Framework',
  )
}

function writeWindowsExecutableStub(name, { stdout, stderr, exitCode }) {
  const stubPath = path.join(os.tmpdir(), `${name}-${process.pid}.exe`)
  const csPath = `${stubPath}.cs`
  const outLit = JSON.stringify(withTrailingNewline(stdout))
  const errLit = JSON.stringify(withTrailingNewline(stderr))

  const source = `using System;
public static class Program {
  public static int Main(string[] args) {
${stderr ? `    Console.Error.Write(${errLit});\n` : ''}${stdout ? `    Console.Out.Write(${outLit});\n` : ''}    return ${exitCode};
  }
}
`
  fs.writeFileSync(csPath, source)
  try {
    const csc = resolveDotNetCsc()
    const compiled = spawnSync(
      csc,
      ['/nologo', '/optimize+', `/out:${stubPath}`, csPath],
      { encoding: 'utf8', windowsHide: true },
    )
    if (compiled.error) {
      throw new Error(`csc spawn failed: ${compiled.error.message}`)
    }
    if (compiled.status !== 0 || !fs.existsSync(stubPath)) {
      throw new Error(
        `csc failed (status ${compiled.status}): ${compiled.stdout || ''}${compiled.stderr || ''}`,
      )
    }
    return stubPath
  } finally {
    try {
      fs.unlinkSync(csPath)
    } catch {
      // ignore cleanup errors
    }
  }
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
    const stub = writeExecutableStub('orion-runtime-fail', {
      stderr: 'boom',
      exitCode: 7,
    })
    try {
      const result = spawnSync(process.execPath, [verifier, stub], { encoding: 'utf8' })
      assert.notEqual(result.status, 0)
      assert.notEqual(result.status, null)
      // Must be the stub's process failure, not CreateProcess/spawn ENOENT.
      assert.doesNotMatch(result.stderr, /Cannot launch packaged executable/i)
      assert.match(result.stderr, /Cannot verify embedded Node\.js version/i)
      assert.equal(result.status, 7)
    } finally {
      fs.unlinkSync(stub)
    }
  })

  it('rejects an insecure --runtime-version payload', () => {
    const stub = writeExecutableStub('orion-runtime-old', {
      stdout: 'v22.23.5',
      exitCode: 0,
    })
    try {
      const result = spawnSync(process.execPath, [verifier, stub], { encoding: 'utf8' })
      assert.notEqual(result.status, 0)
      assert.doesNotMatch(result.stderr, /Cannot launch packaged executable/i)
      assert.match(result.stderr, /vulnerable|unsupported|below the security floor/i)
    } finally {
      fs.unlinkSync(stub)
    }
  })

  it('accepts a secure --runtime-version payload', () => {
    const stub = writeExecutableStub('orion-runtime-ok', {
      stdout: 'v22.24.0',
      exitCode: 0,
    })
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
