import type { SmoothFlight } from '../telemetry/interpolate'
import type { MessageTree } from '../i18n'
import type { ThemePreference } from '../preferences/types'

export function hudHtml(ariaLabel: string): string {
  return `
    <div class="hud-shell" id="hud-shell" data-active="false">
      <canvas id="hud-canvas" width="320" height="320" aria-label="${ariaLabel}"></canvas>
    </div>
  `
}

export type HudRefs = {
  shell: HTMLElement
  canvas: HTMLCanvasElement
}

export function bindHud(root: ParentNode): HudRefs {
  return {
    shell: root.querySelector('#hud-shell') as HTMLElement,
    canvas: root.querySelector('#hud-canvas') as HTMLCanvasElement,
  }
}

function finite(n: number, fallback = 0): number {
  return Number.isFinite(n) ? n : fallback
}

/**
 * Pilot-view attitude projection from raw SimConnect signs (MFDconnect 016 / HudAttitudeConventions).
 * MSFS raw: pitch > 0 = nose DOWN; bank > 0 = left wing DOWN.
 * Canvas: +Y downward; positive rotate() is clockwise.
 */
export function horizonOffsetY(rawPitchDegrees: number, pixelsPerDegree: number): number {
  return -finite(rawPitchDegrees) * pixelsPerDegree
}

/** Attitude-layer rotation in degrees (clockwise positive). Uses +rawBank. */
export function attitudeRotateDegrees(rawBankDegrees: number): number {
  return finite(rawBankDegrees)
}

/** Pitch-ladder mark Y relative to the horizon (pilot degrees, up positive). */
export function pitchLadderMarkOffsetY(pilotMarkDegrees: number, pixelsPerDegree: number): number {
  return -finite(pilotMarkDegrees) * pixelsPerDegree
}

/**
 * Real flight-path / velocity vector from SimConnect incidence (α / β).
 * No invented offsets when data is unavailable.
 */
function flightPathOffset(flight: SmoothFlight): { x: number; y: number } | null {
  const aoa = finite(flight.angleOfAttackDeg)
  const beta = finite(flight.sideslipDeg)
  const ias = finite(flight.indicatedAirspeedKts)
  if (ias < 30 && Math.abs(aoa) < 0.05 && Math.abs(beta) < 0.05) return null
  const px = 2.0
  // Keep historical incidence mapping (verified against MFDconnect FPM relative to fixed aircraft).
  return { x: beta * px, y: -aoa * px }
}

/**
 * Wind FROM direction (meteorological): 0° = wind coming from north, 90° = from east.
 * Arrow tip points toward where the wind blows TO (FROM + 180°), so the shaft
 * shows the flow. Documented in UI help (`flight.windConvention`).
 */
export function windArrowAngleDeg(windFromDeg: number): number {
  const from = ((finite(windFromDeg) % 360) + 360) % 360
  return (from + 180) % 360
}

export function windArrowLengthPx(speedKts: number, maxPx = 28): number {
  const s = Math.max(0, finite(speedKts))
  if (s <= 0) return 0
  return Math.min(maxPx, 8 + (s / 40) * (maxPx - 8))
}

type HudPalette = {
  /** Symbols and values. */
  main: string
  dim: string
  background: string
  tape: string
  tapeBox: string
  sky: string
  ground: string
  horizon: string
  ladder: string
  /** Fixed aircraft symbol, bank pointer and heading mark. */
  aircraft: string
  /** Scales and letters that do not change by themselves. */
  scale: string
  flightPath: string
}

const GREEN_HUD: HudPalette = {
  main: '#3ec478',
  dim: 'rgba(62, 196, 120, 0.35)',
  background: 'rgba(6, 14, 10, 0.92)',
  tape: 'rgba(6, 14, 10, 0.55)',
  tapeBox: 'rgba(6, 14, 10, 0.92)',
  sky: 'rgba(10, 22, 16, 0.55)',
  ground: 'rgba(28, 70, 48, 0.35)',
  horizon: '#3ec478',
  ladder: 'rgba(62, 196, 120, 0.35)',
  aircraft: '#3ec478',
  scale: '#3ec478',
  flightPath: '#3ec478',
}

/** Colours of an Airbus primary flight display. */
const A350_HUD: HudPalette = {
  main: '#34e06f',
  dim: 'rgba(234, 240, 245, 0.55)',
  background: '#000',
  tape: '#2a333d',
  tapeBox: '#000',
  sky: '#1c76bd',
  ground: '#74451f',
  horizon: '#f4f7fa',
  ladder: '#f4f7fa',
  aircraft: '#ffe02e',
  scale: '#f4f7fa',
  flightPath: '#34e06f',
}

function hudPalette(theme: ThemePreference, stale: boolean): HudPalette {
  const base = theme === 'a350' ? A350_HUD : GREEN_HUD
  if (!stale) return base
  const main = theme === 'a350' ? 'rgba(160, 175, 190, 0.5)' : 'rgba(90, 140, 100, 0.45)'
  const dim = theme === 'a350' ? 'rgba(160, 175, 190, 0.3)' : 'rgba(90, 140, 100, 0.25)'
  return {
    ...base,
    main,
    dim,
    horizon: main,
    ladder: dim,
    aircraft: main,
    scale: main,
    flightPath: main,
    ...(theme === 'a350' ? { sky: '#16303f', ground: '#33261a' } : {}),
  }
}

function drawCompassTape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  top: number,
  width: number,
  heading: number,
  palette: HudPalette,
): void {
  const { main: color, dim, scale } = palette
  const tapeH = 20
  const half = Math.min(100, width * 0.4)
  ctx.save()
  ctx.beginPath()
  ctx.rect(cx - half, top, half * 2, tapeH)
  ctx.clip()

  ctx.fillStyle = palette.tape
  ctx.fillRect(cx - half, top, half * 2, tapeH)

  const pxPerDeg = 2.0
  const hdg = ((heading % 360) + 360) % 360
  ctx.strokeStyle = dim
  ctx.fillStyle = scale
  ctx.font = '9px "IBM Plex Mono", monospace'
  ctx.textAlign = 'center'
  ctx.lineWidth = 1

  const cardinals: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }

  // Start on a multiple of 5, otherwise the long marks and the labels are never hit.
  for (let d = Math.ceil((hdg - 50) / 5) * 5; d <= Math.ceil(hdg + 50); d += 5) {
    const norm = ((d % 360) + 360) % 360
    const x = cx + (d - hdg) * pxPerDeg
    const major = norm % 10 === 0
    ctx.beginPath()
    ctx.moveTo(x, top + tapeH)
    ctx.lineTo(x, top + tapeH - (major ? 9 : 4))
    ctx.stroke()
    if (norm % 30 === 0) {
      const label = cardinals[Math.round(norm) % 360]
        ?? String(Math.round(norm) % 360).padStart(3, '0')
      ctx.fillText(label, x, top + 10)
    }
  }
  ctx.restore()

  const boxW = 40
  const boxH = 18
  ctx.fillStyle = palette.tapeBox
  ctx.strokeStyle = scale
  ctx.lineWidth = 1.25
  ctx.fillRect(cx - boxW / 2, top - 1, boxW, boxH)
  ctx.strokeRect(cx - boxW / 2, top - 1, boxW, boxH)
  ctx.fillStyle = color
  ctx.font = '600 11px "IBM Plex Mono", monospace'
  ctx.textAlign = 'center'
  ctx.fillText(String(Math.round(hdg) % 360).padStart(3, '0'), cx, top + 12)

  ctx.beginPath()
  ctx.moveTo(cx, top + tapeH)
  ctx.lineTo(cx - 3.5, top + tapeH + 4)
  ctx.lineTo(cx + 3.5, top + tapeH + 4)
  ctx.closePath()
  ctx.fillStyle = palette.aircraft
  ctx.fill()
}

function drawTapeValue(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  value: string,
  color: string,
  align: 'left' | 'right',
): void {
  ctx.font = '8px "IBM Plex Mono", monospace'
  ctx.fillStyle = color
  ctx.globalAlpha = 0.7
  ctx.textAlign = align
  ctx.fillText(label, x, y)
  ctx.globalAlpha = 1
  ctx.font = '600 12px "IBM Plex Mono", monospace'
  ctx.fillText(value, x, y + 13)
}

/** Vertical speed or altitude scale of the A350 display with the current value in the middle. */
function drawScrollTape(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  value: number,
  scale: { step: number; labelEvery: number; pxPerStep: number; label: (v: number) => string },
  side: 'left' | 'right',
  palette: HudPalette,
): void {
  const mid = box.y + box.h / 2
  ctx.save()
  ctx.beginPath()
  ctx.rect(box.x, box.y, box.w, box.h)
  ctx.clip()
  ctx.fillStyle = palette.tape
  ctx.fillRect(box.x, box.y, box.w, box.h)
  ctx.strokeStyle = palette.scale
  ctx.fillStyle = palette.scale
  ctx.lineWidth = 1
  ctx.font = '10px "IBM Plex Mono", monospace'
  ctx.textAlign = side === 'left' ? 'right' : 'left'
  const inner = side === 'left' ? box.x + box.w : box.x
  const inward = side === 'left' ? -1 : 1
  const range = Math.ceil(box.h / 2 / scale.pxPerStep)
  const first = Math.round(value / scale.step) - range
  for (let n = first; n <= first + range * 2; n++) {
    const mark = n * scale.step
    if (side === 'left' && mark < 0) continue
    const y = mid - ((mark - value) / scale.step) * scale.pxPerStep
    ctx.beginPath()
    ctx.moveTo(inner, y)
    ctx.lineTo(inner + inward * 5, y)
    ctx.stroke()
    if (n % scale.labelEvery === 0) ctx.fillText(scale.label(mark), inner + inward * 8, y + 3.5)
  }
  ctx.restore()
  ctx.strokeStyle = palette.scale
  ctx.beginPath()
  ctx.moveTo(inner, box.y)
  ctx.lineTo(inner, box.y + box.h)
  ctx.stroke()
}

/** Everything around the attitude on the A350 display, in a 320 x 320 grid. */
function drawPfdSurround(
  ctx: CanvasRenderingContext2D,
  flight: SmoothFlight,
  palette: HudPalette,
): void {
  const mid = PFD.cy
  const top = mid - PFD.tapeHeight / 2
  const speed = Math.max(0, finite(flight.indicatedAirspeedKts))
  const altitude = finite(flight.altitudeFt)
  const vs = finite(flight.verticalSpeedFpm)

  // Row at the top, split like the mode line of the real display.
  ctx.strokeStyle = palette.dim
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const x of [107, 213]) {
    ctx.moveTo(x, 4)
    ctx.lineTo(x, 26)
  }
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = '600 11px "IBM Plex Mono", monospace'
  const cells: Array<[number, string, string]> = [
    [53, 'GS', `${Math.round(finite(flight.groundSpeedKts))}`],
    [266, 'G', finite(flight.gForce, 1).toFixed(2)],
  ]
  for (const [x, label, value] of cells) {
    ctx.fillStyle = palette.scale
    ctx.textAlign = 'right'
    ctx.fillText(label, x - 3, 19)
    ctx.fillStyle = palette.main
    ctx.textAlign = 'left'
    ctx.fillText(value, x + 4, 19)
  }

  drawScrollTape(ctx, { x: 8, y: top, w: 46, h: PFD.tapeHeight }, speed, {
    step: 10, labelEvery: 2, pxPerStep: 21, label: (v) => String(v).padStart(3, '0'),
  }, 'left', palette)
  ctx.strokeStyle = palette.aircraft
  ctx.fillStyle = palette.aircraft
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(4, mid)
  ctx.lineTo(18, mid)
  ctx.moveTo(48, mid)
  ctx.lineTo(56, mid)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(54, mid)
  ctx.lineTo(63, mid - 5)
  ctx.lineTo(63, mid + 5)
  ctx.closePath()
  ctx.fill()

  drawScrollTape(ctx, { x: 262, y: top, w: 32, h: PFD.tapeHeight }, altitude, {
    step: 100, labelEvery: 5, pxPerStep: 15, label: (v) => String(Math.round(v / 100)).padStart(3, '0'),
  }, 'right', palette)
  ctx.fillStyle = palette.tapeBox
  ctx.strokeStyle = palette.aircraft
  ctx.lineWidth = 1.5
  ctx.fillRect(254, mid - 10, 45, 20)
  ctx.strokeRect(254, mid - 10, 45, 20)
  ctx.fillStyle = palette.main
  ctx.font = '600 13px "IBM Plex Mono", monospace'
  ctx.textAlign = 'right'
  ctx.fillText(String(Math.round(altitude / 10) * 10), 297, mid + 4.5)

  // Vertical speed needle: full deflection at 3000 ft/min.
  ctx.fillStyle = palette.tape
  ctx.beginPath()
  ctx.moveTo(301, top + 20)
  ctx.lineTo(310, top + 20)
  ctx.lineTo(317, top + 60)
  ctx.lineTo(317, top + PFD.tapeHeight - 60)
  ctx.lineTo(310, top + PFD.tapeHeight - 20)
  ctx.lineTo(301, top + PFD.tapeHeight - 20)
  ctx.closePath()
  ctx.fill()
  const reach = PFD.tapeHeight / 2 - 26
  const tip = mid - Math.max(-1, Math.min(1, vs / 3000)) * reach
  ctx.strokeStyle = palette.main
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(317, mid + (tip - mid) * 0.35)
  ctx.lineTo(302, tip)
  ctx.stroke()

  ctx.font = '600 12px "IBM Plex Mono", monospace'
  ctx.fillStyle = palette.main
  ctx.textAlign = 'left'
  ctx.fillText(finite(flight.mach).toFixed(2).replace(/^0/, ''), 20, top + PFD.tapeHeight + 22)
  ctx.textAlign = 'right'
  ctx.fillText(`${vs >= 0 ? '+' : ''}${Math.round(vs / 50) * 50}`, 314, top + PFD.tapeHeight + 22)
}

const PFD = { cy: 146, tapeHeight: 212, headingTop: 268 }

/**
 * Compact square jet-inspired HUD. All values from SimConnect SmoothFlight only.
 */
export function drawHud(
  refs: HudRefs,
  flight: SmoothFlight,
  active: boolean,
  stale: boolean,
  _messages?: MessageTree,
  theme: ThemePreference = 'cockpit',
): void {
  refs.shell.dataset.active = active ? 'true' : 'false'
  refs.shell.dataset.stale = stale ? 'true' : 'false'

  const canvas = refs.canvas
  const parent = canvas.parentElement
  const largest = theme === 'a350' ? 560 : 320
  const box = Math.max(200, Math.min(largest, parent?.clientWidth || 280, parent?.clientHeight || 280))
  const pfd = theme === 'a350'
  // The A350 display is laid out on a fixed 320 grid and scaled as a whole.
  const cssW = pfd ? 320 : box
  const cssH = cssW
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.round(box * dpr)
  canvas.height = Math.round(box * dpr)
  canvas.style.width = `${box}px`
  canvas.style.height = `${box}px`

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const zoom = (dpr * box) / cssW
  ctx.setTransform(zoom, 0, 0, zoom, 0, 0)
  ctx.clearRect(0, 0, cssW, cssH)

  const cx = cssW / 2
  const cy = pfd ? PFD.cy : cssH / 2 + 8
  const palette = hudPalette(theme, stale)
  const { main: phosphor, dim } = palette

  ctx.fillStyle = palette.background
  ctx.fillRect(0, 0, cssW, cssH)

  if (!active && pfd) {
    // Without data the real display shows red flags in place of each value.
    ctx.fillStyle = '#ff3b30'
    ctx.textAlign = 'center'
    ctx.font = '600 18px "IBM Plex Mono", monospace'
    ctx.fillText('ATT', cx, cy + 6)
    ctx.font = '600 14px "IBM Plex Mono", monospace'
    ctx.fillText('SPD', 31, cy + 5)
    ctx.fillText('ALT', 278, cy + 5)
    ctx.fillText('HDG', cx, PFD.headingTop + 14)
    return
  }

  if (!active) {
    ctx.strokeStyle = dim
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx - 14, cy)
    ctx.lineTo(cx + 14, cy)
    ctx.moveTo(cx, cy - 14)
    ctx.lineTo(cx, cy + 14)
    ctx.stroke()
    return
  }

  const pitch = Math.max(-90, Math.min(90, finite(flight.pitchDeg)))
  const bank = Math.max(-180, Math.min(180, finite(flight.bankDeg)))
  const pitchPx = 3.2
  const horizonY = horizonOffsetY(pitch, pitchPx)
  const attitudeRotDeg = attitudeRotateDegrees(bank)
  const heading = finite(flight.headingDeg)

  drawCompassTape(ctx, cx, pfd ? PFD.headingTop : 6, cssW, heading, palette)

  ctx.save()
  ctx.beginPath()
  // The A350 display keeps black columns for speed and altitude beside the attitude.
  if (pfd) ctx.roundRect(cx - 91, cy - PFD.tapeHeight / 2, 182, PFD.tapeHeight, 18)
  else ctx.rect(8, 30, cssW - 16, cssH - 38)
  ctx.clip()

  ctx.translate(cx, cy)
  ctx.rotate((attitudeRotDeg * Math.PI) / 180)

  ctx.fillStyle = palette.ground
  ctx.fillRect(-cssW, horizonY, cssW * 2, cssH * 2)
  ctx.fillStyle = palette.sky
  ctx.fillRect(-cssW, -cssH * 2, cssW * 2, cssH * 2 + horizonY)

  ctx.strokeStyle = palette.horizon
  ctx.lineWidth = 1.25
  ctx.beginPath()
  ctx.moveTo(-cssW, horizonY)
  ctx.lineTo(cssW, horizonY)
  ctx.stroke()

  ctx.font = '9px "IBM Plex Mono", monospace'
  ctx.fillStyle = palette.scale
  ctx.textAlign = 'center'
  for (let p = -40; p <= 40; p += 10) {
    if (p === 0) continue
    const y = horizonY + pitchLadderMarkOffsetY(p, pitchPx)
    if (Math.abs(y) > cssH * 0.36) continue
    const half = p % 20 === 0 ? 26 : 16
    ctx.strokeStyle = palette.ladder
    ctx.beginPath()
    ctx.moveTo(-half, y)
    ctx.lineTo(half, y)
    ctx.stroke()
    ctx.fillText(String(p), half + 10, y + 3)
    ctx.fillText(String(p), -half - 10, y + 3)
  }
  ctx.restore()

  // Roll scale + reference triangle (same +rawBank sign as the attitude layer)
  ctx.strokeStyle = palette.scale
  ctx.lineWidth = 1
  const bankR = Math.min(cssW, cssH) * 0.32
  ctx.beginPath()
  ctx.arc(cx, cy, bankR, (-60 * Math.PI) / 180 - Math.PI / 2, (60 * Math.PI) / 180 - Math.PI / 2)
  ctx.stroke()
  for (const mark of [-60, -30, -20, -10, 0, 10, 20, 30, 60]) {
    const a = (mark * Math.PI) / 180 - Math.PI / 2
    const inner = mark === 0 ? bankR - 8 : bankR - 4
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
    ctx.lineTo(cx + Math.cos(a) * bankR, cy + Math.sin(a) * bankR)
    ctx.stroke()
  }
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((attitudeRotDeg * Math.PI) / 180)
  ctx.beginPath()
  ctx.moveTo(0, -bankR + 1)
  ctx.lineTo(-4, -bankR + 9)
  ctx.lineTo(4, -bankR + 9)
  ctx.closePath()
  ctx.fillStyle = palette.aircraft
  ctx.fill()
  ctx.restore()

  // Aircraft reference
  ctx.strokeStyle = palette.aircraft
  ctx.lineWidth = pfd ? 3 : 1.5
  ctx.beginPath()
  ctx.moveTo(cx - 22, cy)
  ctx.lineTo(cx - 6, cy)
  ctx.moveTo(cx + 6, cy)
  ctx.lineTo(cx + 22, cy)
  ctx.moveTo(cx, cy)
  ctx.lineTo(cx, cy + 7)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, 2.2, 0, Math.PI * 2)
  ctx.lineWidth = 1.5
  ctx.stroke()

  const fpm = flightPathOffset(flight)
  if (fpm) {
    const fpx = cx + fpm.x
    const fpy = cy + fpm.y
    ctx.strokeStyle = palette.flightPath
    ctx.beginPath()
    ctx.arc(fpx, fpy, 5.5, 0, Math.PI * 2)
    ctx.moveTo(fpx - 11, fpy)
    ctx.lineTo(fpx - 5.5, fpy)
    ctx.moveTo(fpx + 5.5, fpy)
    ctx.lineTo(fpx + 11, fpy)
    ctx.moveTo(fpx, fpy - 11)
    ctx.lineTo(fpx, fpy - 5.5)
    ctx.stroke()
  }

  if (pfd) {
    drawPfdSurround(ctx, flight, palette)
  } else {
    // Left tape: IAS / GS
    drawTapeValue(ctx, 14, 48, 'IAS', `${Math.round(finite(flight.indicatedAirspeedKts))}`, phosphor, 'left')
    drawTapeValue(ctx, 14, 78, 'GS', `${Math.round(finite(flight.groundSpeedKts))}`, phosphor, 'left')

    // Right tape: ALT / M / G / VS
    drawTapeValue(ctx, cssW - 14, 48, 'ALT', `${Math.round(finite(flight.altitudeFt))}`, phosphor, 'right')
    drawTapeValue(ctx, cssW - 14, 78, 'M', finite(flight.mach).toFixed(2), phosphor, 'right')
    drawTapeValue(ctx, cssW - 14, 108, 'G', finite(flight.gForce, 1).toFixed(1), phosphor, 'right')
    const vs = finite(flight.verticalSpeedFpm)
    drawTapeValue(ctx, cssW - 14, 138, 'VS', `${vs >= 0 ? '+' : ''}${Math.round(vs)}`, phosphor, 'right')
  }

  // Wind: FROM convention — arrow points TO (from+180)
  const windSpd = finite(flight.windVelocityKts)
  if (windSpd > 0.5) {
    const windDir = finite(flight.windDirectionDeg)
    const angle = (windArrowAngleDeg(windDir) * Math.PI) / 180
    const len = windArrowLengthPx(windSpd, pfd ? 18 : undefined)
    const wx = pfd ? cx - 32 : 28
    const wy = pfd ? 15 : cssH - 28
    ctx.save()
    ctx.translate(wx, wy)
    ctx.rotate(angle)
    ctx.strokeStyle = phosphor
    ctx.fillStyle = phosphor
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(0, len * 0.35)
    ctx.lineTo(0, -len * 0.55)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, -len * 0.55)
    ctx.lineTo(-4, -len * 0.55 + 8)
    ctx.lineTo(4, -len * 0.55 + 8)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    ctx.font = '9px "IBM Plex Mono", monospace'
    ctx.textAlign = 'left'
    ctx.fillStyle = phosphor
    const fromLabel = String(Math.round(windDir) % 360).padStart(3, '0')
    ctx.fillText(`${fromLabel}°/${Math.round(windSpd)}`, wx + 14, wy + 3)
  }
}
