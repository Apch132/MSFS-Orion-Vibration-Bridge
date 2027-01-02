'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { APP_VERSION } = require('../lib/bridge/create-bridge')

const ROOT = path.join(__dirname, '..')
const TARGET = '1.2.1'

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
}

describe('active version references', () => {
  it('keeps manifests, launcher config and APP_VERSION on 1.2.1', () => {
    assert.equal(readJson('package.json').version, TARGET)
    assert.equal(readJson('package-lock.json').version, TARGET)
    assert.equal(readJson('package-lock.json').packages[''].version, TARGET)
    assert.equal(readJson('apps/launcher/package.json').version, TARGET)
    assert.equal(readJson('apps/launcher/package-lock.json').version, TARGET)
    assert.equal(readJson('apps/launcher/src-tauri/tauri.conf.json').version, TARGET)
    const cargo = fs.readFileSync(path.join(ROOT, 'apps/launcher/src-tauri/Cargo.toml'), 'utf8')
    assert.match(cargo, /^version = "1\.2\.1"\r?$/m)
    const lock = fs.readFileSync(path.join(ROOT, 'apps/launcher/src-tauri/Cargo.lock'), 'utf8')
    assert.match(lock, /name = "winwing-vibration-launcher"\r?\nversion = "1.2.1"/)
    assert.equal(APP_VERSION, TARGET)
  })

  it('does not rewrite historical 1.0.0 or 1.1.0 release notes', () => {
    const notes10 = fs.readFileSync(path.join(ROOT, 'docs/RELEASE_NOTES_v1.0.0.md'), 'utf8')
    const notes11 = fs.readFileSync(path.join(ROOT, 'docs/RELEASE_NOTES_v1.1.0.md'), 'utf8')
    assert.match(notes10, /v1\.0\.0/)
    assert.match(notes11, /v1\.1\.0/)
    assert.doesNotMatch(notes10, /v1\.2\.1/)
  })
})
