import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  detectSystemLocale,
  formatMessage,
  getMessages,
  normalizeLocale,
} from '../src/i18n'
import {
  applyStickPipPosition,
  normalizeStickAxis,
  stickDisplayY,
  STICK_TRAVEL,
} from '../src/ui/stick'
import {
  attitudeRotateDegrees,
  horizonOffsetY,
  pitchLadderMarkOffsetY,
  windArrowAngleDeg,
  windArrowLengthPx,
} from '../src/ui/hud'
import {
  getDefaultPreferences,
  validateAndMigratePreferences,
  MemoryPreferencesStorage,
  PreferencesController,
} from '../src/preferences'

describe('i18n', () => {
  it('detects French from OS language tags', () => {
    assert.equal(detectSystemLocale('fr'), 'fr')
    assert.equal(detectSystemLocale('fr-FR'), 'fr')
    assert.equal(detectSystemLocale('fr-CA'), 'fr')
  })

  it('detects German from OS language tags', () => {
    assert.equal(detectSystemLocale('de'), 'de')
    assert.equal(detectSystemLocale('de-DE'), 'de')
    assert.equal(detectSystemLocale('de-AT'), 'de')
    assert.equal(normalizeLocale('de-CH'), 'de')
    assert.equal(getMessages('de').bridge.start, 'Starten')
  })

  it('falls back to English', () => {
    assert.equal(detectSystemLocale('en'), 'en')
    assert.equal(detectSystemLocale('es-ES'), 'en')
    assert.equal(detectSystemLocale(''), 'en')
    assert.equal(normalizeLocale('nope', 'en'), 'en')
  })

  it('returns catalogs with shared keys', () => {
    const en = getMessages('en')
    const fr = getMessages('fr')
    assert.equal(en.bridge.start, 'Start')
    assert.equal(fr.bridge.start, 'Démarrer')
    assert.ok(fr.config.helpLead.includes('curseurs'))
    assert.equal(formatMessage(en.config.ceilingHint, { n: 128 }), 'Ceiling ≈ 128 HID')
    assert.ok(en.panels.resize.length > 0)
    assert.ok(fr.panels.resizeHint.includes('double-clic'))
  })

  it('persists locale preference', async () => {
    const storage = new MemoryPreferencesStorage(null)
    const controller = new PreferencesController(storage, { debounceMs: 10 })
    await controller.loadPreferences()
    controller.updatePreferences((c) => ({
      ...c,
      appearance: { ...c.appearance, locale: 'fr' },
    }))
    await controller.flushPendingSave()
    const stored = storage.snapshot() as { appearance: { locale: string } }
    assert.equal(stored.appearance.locale, 'fr')
  })

  it('fills missing locale from defaults without wiping reverseStickY', () => {
    const prefs = validateAndMigratePreferences({
      appearance: { theme: 'dark', reverseStickY: true },
    })
    assert.equal(prefs.appearance.theme, 'dark')
    assert.equal(prefs.appearance.reverseStickY, true)
    assert.ok(['en', 'fr', 'de'].includes(prefs.appearance.locale))
  })
})

describe('stick axis', () => {
  it('centers and clamps signed POSITION', () => {
    assert.equal(normalizeStickAxis(0), 0)
    assert.equal(normalizeStickAxis(1), 1)
    assert.equal(normalizeStickAxis(-1), -1)
    assert.equal(normalizeStickAxis(2), 1)
    assert.equal(normalizeStickAxis(undefined), 0)
  })

  it('maps percent-style 0..100 with 50 center when clearly percent', () => {
    assert.equal(normalizeStickAxis(50), 0)
    assert.equal(normalizeStickAxis(100), 1)
    assert.equal(normalizeStickAxis(0), 0)
    assert.equal(normalizeStickAxis(75), 0.5)
    assert.equal(normalizeStickAxis(2), 1) // POSITION overshoot, not percent
  })

  it('default display: push up / pull down', () => {
    // MSFS: push = negative elevator
    assert.ok(stickDisplayY(-1, false) < 0) // up in top%
    assert.ok(stickDisplayY(1, false) > 0) // down
  })

  it('reverse flips vertical only', () => {
    assert.equal(stickDisplayY(-1, true), 1)
    assert.equal(stickDisplayY(1, true), -1)
    assert.equal(stickDisplayY(0, true), 0)
  })

  it('positions pip with left/top relative to stick box', () => {
    const pip = {
      style: { left: '', top: '', transform: '' },
    } as unknown as HTMLElement
    applyStickPipPosition(pip, { stickX: 1, stickY: -1 }, { reverseStickY: false })
    assert.equal(pip.style.left, `${50 + STICK_TRAVEL * 50}%`)
    assert.equal(pip.style.top, `${50 - STICK_TRAVEL * 50}%`)
    assert.equal(pip.style.transform, 'translate(-50%, -50%)')
  })
})

describe('HUD wind', () => {
  it('arrow angle uses FROM convention (points TO = from+180)', () => {
    assert.equal(windArrowAngleDeg(0), 180)
    assert.equal(windArrowAngleDeg(90), 270)
    assert.equal(windArrowAngleDeg(180), 0)
  })

  it('arrow length scales with speed and hides at 0', () => {
    assert.equal(windArrowLengthPx(0), 0)
    assert.ok(windArrowLengthPx(10) > 0)
    assert.ok(windArrowLengthPx(40) >= windArrowLengthPx(10))
  })

  it('defaults include reverseStickY false', () => {
    assert.equal(getDefaultPreferences().appearance.reverseStickY, false)
  })
})

describe('HUD attitude conventions (MFDconnect)', () => {
  const px = 3.2

  it('nose up (raw pitch < 0) moves the horizon down (+Y)', () => {
    assert.ok(horizonOffsetY(-10, px) > 0)
    assert.equal(horizonOffsetY(-10, px), 10 * px)
  })

  it('nose down (raw pitch > 0) moves the horizon up (−Y)', () => {
    assert.ok(horizonOffsetY(10, px) < 0)
    assert.equal(horizonOffsetY(10, px), -10 * px)
  })

  it('level attitude keeps a zero horizon offset', () => {
    assert.equal(Math.abs(horizonOffsetY(0, px)), 0)
  })

  it('uses +rawBank so right roll (raw < 0) tilts the horizon left', () => {
    assert.equal(attitudeRotateDegrees(-30), -30)
    assert.equal(attitudeRotateDegrees(30), 30)
    assert.equal(attitudeRotateDegrees(0), 0)
  })

  it('places climb ladder marks above the horizon (−Y relative)', () => {
    assert.ok(pitchLadderMarkOffsetY(10, px) < 0)
    assert.equal(pitchLadderMarkOffsetY(10, px), -10 * px)
    assert.equal(pitchLadderMarkOffsetY(-10, px), 10 * px)
  })
})
