/**
 * Window layout of the A350 theme: one display with pages instead of panels.
 * It uses the same element ids as the standard layout, so app.ts wires both alike.
 */
import { formatMessage, type MessageTree } from '../i18n'
import {
  DEVICE_IDS,
  DEVICE_NAMES,
  EFFECT_KEYS,
  type DeviceId,
  type EffectKey,
  type VibrationProfile,
} from '../preferences/types'
import type { TelemetrySnapshot } from '../telemetry/types'
import { hudHtml } from './hud'
import { engineDial, telemetryPanelHtml } from './telemetry-panel'
import { iconClose, iconMaximize, iconMinimize } from './window-chrome'

export type MonitorPage = 'vibration' | 'effects' | 'flight' | 'setup'
const PAGES: MonitorPage[] = ['vibration', 'effects', 'flight', 'setup']

const GROUPS: Array<{ title: 'groupEngines' | 'groupGround' | 'groupAir'; keys: EffectKey[] }> = [
  { title: 'groupEngines', keys: ['engine', 'afterburner', 'takeoffThrust', 'reverseThrust', 'apu'] },
  {
    title: 'groupGround',
    keys: ['gear', 'touchdown', 'groundRoll', 'surfaceBumps', 'braking', 'skid', 'softGround', 'tailStrike'],
  },
  { title: 'groupAir', keys: ['flaps', 'speedBrake', 'stall', 'gForce', 'transonic', 'highSpeed'] },
]

/** Part of the aircraft drawing that lights up for an effect. */
const ZONES: Partial<Record<EffectKey, string>> = {
  engine: 'engines',
  afterburner: 'engines',
  takeoffThrust: 'engines',
  reverseThrust: 'engines',
  apu: 'apu',
  gear: 'gear',
  touchdown: 'gear',
  groundRoll: 'gear',
  surfaceBumps: 'gear',
  braking: 'gear',
  skid: 'gear',
  softGround: 'gear',
  tailStrike: 'tail',
  flaps: 'flaps',
  speedBrake: 'spoilers',
  stall: 'wing',
  gForce: 'wing',
  transonic: 'wing',
  highSpeed: 'wing',
}

/** Effects below this share of full strength are not worth a message. */
const SHOWN_FROM_PERCENT = 1

function aircraftSvg(m: MessageTree['monitor']): string {
  const half = `
    <path class="body" data-zone="wing" d="M217 150 L300 222 Q352 264 388 306 L381 307 Q346 283 300 264 L262 252 L217 250 Z"/>
    <path class="part" data-zone="flaps" d="M220 254 L262 256 L322 277 L320 284 L261 264 L220 262 Z"/>
    <path class="part" data-zone="spoilers" d="M232 232 L262 236 L296 250 L294 256 L261 244 L232 240 Z"/>
    <path class="body" d="M213 388 L264 416 L264 426 L211 414 Z"/>
    <rect class="part engine" data-zone="engines" x="248" y="162" width="27" height="48" rx="9"/>
    <path class="part wheel" data-zone="gear" d="M219 224 h18 l-9 16 z"/>
  `
  return `
    <svg class="synoptic" viewBox="0 0 400 446" role="img" aria-label="${m.active}">
      <g>${half}</g>
      <g transform="translate(400 0) scale(-1 1)">${half}</g>
      <path class="body" data-zone="wing" d="M200 12 C211 12 217 32 217 60 L217 350 C217 384 207 416 200 424 C193 416 183 384 183 350 L183 60 C183 32 189 12 200 12 Z"/>
      <path class="window" d="M189 40 Q200 31 211 40 L209 47 Q200 41 191 47 Z"/>
      <path class="part wheel" data-zone="gear" d="M191 74 h18 l-9 16 z"/>
      <path class="part" data-zone="tail" d="M193 372 h14 l-3 24 h-8 z"/>
      <path class="part" data-zone="apu" d="M196 404 h8 l-4 16 z"/>
      <g class="values">
        <text class="k" x="120" y="134">N1 %</text><text class="v" id="mon-n1-1" x="120" y="153">--</text>
        <text class="k" x="280" y="134">N1 %</text><text class="v" id="mon-n1-2" x="280" y="153">--</text>
        <text class="k" x="62" y="352">${m.flaps}</text><text class="v" id="mon-flaps" x="62" y="371">--</text>
        <text class="k" x="338" y="352">${m.speedBrake}</text><text class="v" id="mon-spoilers" x="338" y="371">--</text>
      </g>
    </svg>
  `
}

function gripHtml(id: string, label: string): string {
  return `
    <div class="grip">
      <span class="grip-name">${label}</span>
      <div class="grip-dial" id="${id}"></div>
    </div>
  `
}

export type MonitorShellOptions = {
  messages: MessageTree
  page: MonitorPage
  bridgeAvailable: boolean
  autoStart: boolean
  isTauri: boolean
}

export function monitorShellHtml(options: MonitorShellOptions): string {
  const { messages: t, page, bridgeAvailable, autoStart, isTauri } = options
  const m = t.monitor
  const key = bridgeAvailable ? '' : 'disabled'
  return `
    <header class="titlebar" data-tauri-drag-region>
      <nav class="page-keys" role="tablist">
        ${PAGES.map((id) => `<button type="button" class="page-key" role="tab" data-page="${id}" aria-selected="${id === page}">${m[id]}</button>`).join('')}
      </nav>
      <div class="titlebar-drag" data-tauri-drag-region title="${t.app.dragHint}"></div>
      <div class="sim-pill" id="sim-pill" data-state="offline" title="${t.sim.title}">
        <span id="sim-label">${t.sim.disconnected}</span>
      </div>
      <button type="button" class="btn btn-primary" id="btn-engine" ${key} title="${bridgeAvailable ? t.bridge.startTitle : t.bridge.unavailableTitle}">${t.bridge.start}</button>
      <div class="window-controls" role="group" aria-label="Window">
        <button type="button" class="win-btn" id="btn-win-min" title="${t.window.minimize}" aria-label="${t.window.minimize}">${iconMinimize()}</button>
        <button type="button" class="win-btn" id="btn-win-max" title="${t.window.maximize}" aria-label="${t.window.maximize}">${iconMaximize()}</button>
        <button type="button" class="win-btn win-btn-close" id="btn-win-close" title="${t.window.close}" aria-label="${t.window.close}">${iconClose()}</button>
      </div>
    </header>

    <main class="monitor" id="layout" data-page="${page}">
      <div id="panel-splitter" hidden></div>

      <section class="page page-vibration">
        <h2>${m.calculatedVibration}</h2>
        <div class="grips" title="${m.calculatedHint}">
          ${gripHtml('mon-throttle-l', m.throttleLeft)}
          ${gripHtml('mon-throttle-r', m.throttleRight)}
        </div>
        ${aircraftSvg(m)}
        <div class="grips">
          ${gripHtml('mon-joystick', m.joystick)}
          <div class="active-effects">
            <span class="grip-name" title="${m.calculatedHint}">${m.active}</span>
            <ul id="mon-active"><li class="none">${m.none}</li></ul>
          </div>
        </div>
      </section>

      <section class="page page-effects">
        <h2>${m.effects}</h2>
        <div class="effects-head">
          <div class="tabs" role="tablist">
            <button type="button" class="tab" role="tab" data-profile="aircraft" aria-selected="true">${t.config.profileAircraft}</button>
            <button type="button" class="tab" role="tab" data-profile="helicopter" aria-selected="false">${t.config.profileHelicopter}</button>
            <button type="button" class="tab" role="tab" id="tab-aircraft" aria-selected="false" hidden></button>
          </div>
          <span class="brand-sub" id="aircraft-status"></span>
          <button type="button" class="btn" id="btn-aircraft" hidden></button>
        </div>
        <div class="effect-table" id="effect-list"></div>
      </section>

      <section class="page page-flight">
        <h2>${m.flight}</h2>
        <div class="pfd">${hudHtml(t.hud.aria)}</div>
        <div class="flight-tele-scroll">${telemetryPanelHtml(t)}</div>
      </section>

      <section class="page page-setup">
        <h2>${m.setup}</h2>
        <div class="setup-rows">
          <div class="field-row">
            <label for="theme-select">${t.config.theme}</label>
            <select id="theme-select">
              <option value="cockpit">${t.config.themeCockpit}</option>
              <option value="a350">${t.config.themeA350}</option>
              <option value="dark">${t.config.themeDark}</option>
              <option value="light">${t.config.themeLight}</option>
              <option value="system">${t.config.themeSystem}</option>
            </select>
          </div>
          <div class="field-row">
            <label for="locale-select">${t.config.language}</label>
            <select id="locale-select">
              <option value="en">${t.config.languageEn}</option>
              <option value="fr">${t.config.languageFr}</option>
              <option value="de">${t.config.languageDe}</option>
            </select>
          </div>
          <div class="field-row">
            <label for="autostart-toggle">${t.bridge.autoStart}<small>${t.bridge.autoStartTitle}</small></label>
            <label class="switch"><input type="checkbox" id="autostart-toggle" ${autoStart ? 'checked' : ''} ${key} /><span></span></label>
          </div>
          <div class="field-row">
            <span>${t.window.minimizeToTray}</span>
            <button type="button" class="btn" id="btn-win-tray" ${isTauri ? '' : 'disabled'}>${t.window.minimize}</button>
          </div>
          <div class="field-row">
            <span>${t.config.resetHint}</span>
            <button type="button" class="btn" id="btn-reset">${t.config.reset}</button>
          </div>
        </div>
        <div class="intensity-help" role="note">
          <p>${t.config.helpLead}</p>
          <p>${t.config.helpBody}</p>
          <p>${t.config.helpStall}</p>
          <p>${t.config.helpCeiling}</p>
          <p class="intensity-help-scale">${t.config.helpScale}</p>
        </div>
      </section>
    </main>

    <footer class="statusbar">
      <span class="memo"><span class="save-status" id="save-status" data-status="Saved">${t.save.saved}</span><span id="bridge-footer">${t.bridge.idleFooter}</span></span>
      <span class="permanent" id="mon-permanent"></span>
    </footer>
  `
}

export type EffectTableOptions = {
  messages: MessageTree
  profile: Record<DeviceId, VibrationProfile>
  device: (id: DeviceId) => { connected: boolean; testing: boolean; canTest: boolean }
  hint: (key: EffectKey, intensity: number) => string
}

/** All effects on one page: a row per effect, a column per device. */
export function effectTableHtml(options: EffectTableOptions): string {
  const { messages: t, profile, device, hint } = options
  const cell = (id: DeviceId, key: EffectKey): string => {
    const effect = profile[id][key]
    const off = effect.enabled ? '' : 'disabled'
    return `
      <div class="effect-cell" data-device="${id}"><div data-effect="${key}">
        <input class="slider" type="range" min="0" max="100" step="1" data-role="intensity" value="${effect.intensity}"
          style="--level: ${effect.intensity / 100}" ${off} title="${hint(key, effect.intensity)}" aria-label="${t.effects[key]} ${DEVICE_NAMES[id]}" />
        <span class="effect-pct" title="${hint(key, effect.intensity)}">${Math.round(effect.intensity)}%</span>
        <label class="switch" title="${t.config.enableEffect} ${t.effects[key]}">
          <input type="checkbox" data-role="enabled" ${effect.enabled ? 'checked' : ''} /><span></span>
        </label>
      </div></div>
    `
  }
  const row = (key: EffectKey): string => `
    <div class="effect-line"><span class="effect-name">${t.effects[key]}</span>${DEVICE_IDS.map((id) => cell(id, key)).join('')}</div>
  `
  const names: Record<DeviceId, string> = {
    throttle: t.monitor.throttles,
    joystick: t.monitor.joystick,
  }
  const grouped = new Set(GROUPS.flatMap((group) => group.keys))
  const rest = EFFECT_KEYS.filter((key) => key !== 'master' && !grouped.has(key))
  return `
    <div class="effect-line effect-devices">
      <span></span>
      ${DEVICE_IDS.map((id) => {
        const { connected, testing, canTest } = device(id)
        return `
          <div class="device-head" data-device="${id}">
            <strong title="${DEVICE_NAMES[id]}">${names[id]}</strong>
            <span class="device-status" data-connected="${connected}">${connected ? t.config.deviceConnected : t.config.deviceDisconnected}</span>
            <button type="button" class="btn device-test" data-role="test" ${canTest && !testing ? '' : 'disabled'}>${testing ? t.config.testingDevice : t.config.testDevice}</button>
          </div>
        `
      }).join('')}
    </div>
    ${row('master')}
    ${GROUPS.map((group) => `
      <h3>${t.monitor[group.title]}</h3>
      ${group.keys.map(row).join('')}
    `).join('')}
    ${rest.map(row).join('')}
  `
}

function setText(root: ParentNode, id: string, text: string): void {
  const el = root.querySelector(`#${id}`)
  if (el && el.textContent !== text) el.textContent = text
}

/** Update the vibration page and the permanent data at the bottom. */
export function renderMonitor(
  root: ParentNode,
  snap: TelemetrySnapshot | null,
  messages: MessageTree,
): void {
  const list = root.querySelector('#mon-active')
  if (!list) return
  const live = Boolean(snap && snap.connection.simconnect === 'connected' && !snap.stale)
  const haptics = live && snap ? snap.haptics : null

  const dials: Array<[string, number]> = [
    ['mon-throttle-l', haptics?.throttleLeft ?? 0],
    ['mon-throttle-r', haptics?.throttleRight ?? 0],
    ['mon-joystick', haptics?.joystick ?? 0],
  ]
  for (const [id, level] of dials) {
    const el = root.querySelector(`#${id}`)
    if (el) el.innerHTML = engineDial(Math.min(100, Math.max(0, level)))
  }

  const active = (EFFECT_KEYS as EffectKey[])
    .map((key) => ({ key, level: haptics?.effects[key] ?? 0 }))
    .filter((entry) => entry.level >= SHOWN_FROM_PERCENT)
    .sort((a, b) => b.level - a.level)
  list.innerHTML = active.length === 0
    ? `<li class="none">${messages.monitor.none}</li>`
    : active.slice(0, 7)
      .map(({ key, level }) => `<li><span>${messages.effects[key]}</span><b>${Math.round(level)}</b></li>`)
      .join('')

  const zones = new Map<string, number>()
  for (const { key, level } of active) {
    const zone = ZONES[key]
    if (zone) zones.set(zone, Math.max(zones.get(zone) ?? 0, level))
  }
  root.querySelectorAll<SVGElement>('.synoptic [data-zone]').forEach((el) => {
    const level = zones.get(el.dataset.zone ?? '') ?? 0
    el.classList.toggle('is-active', level > 0)
    el.style.setProperty('--glow', (0.35 + Math.min(1, level / 50) * 0.65).toFixed(2))
  })

  const synoptic = root.querySelector<SVGElement>('.synoptic')
  const gear = snap?.aircraftState.gearPosition ?? 0
  if (synoptic) synoptic.dataset.gear = !live || gear < 0.02 ? 'up' : gear > 0.98 ? 'down' : 'moving'

  const percent = (value: number): string => `${Math.round(value * 100)} %`
  setText(root, 'mon-n1-1', live && snap?.engines[0] ? snap.engines[0].n1Percent.toFixed(1) : 'XX')
  setText(root, 'mon-n1-2', live && snap?.engines[1] ? snap.engines[1].n1Percent.toFixed(1) : 'XX')
  setText(root, 'mon-flaps', live && snap ? percent(snap.aircraftState.flapsPosition) : 'XX')
  setText(root, 'mon-spoilers', live && snap ? percent(snap.aircraftState.spoilersPosition) : 'XX')
  root.querySelector('.synoptic')?.setAttribute('data-live', String(live))

  const permanent = root.querySelector('#mon-permanent')
  if (!permanent) return
  const utc = new Date().toISOString().slice(11, 16)
  const flight = snap?.flight
  const cells: Array<[string, string]> = live && flight
    ? [
        ['GS', `${Math.round(flight.groundSpeedKts)} KT`],
        ['G', flight.gForce.toFixed(2)],
        ['WIND', formatMessage('{dir}/{speed}', {
          dir: String(Math.round(flight.windDirectionDeg) % 360).padStart(3, '0'),
          speed: Math.round(flight.windVelocityKts),
        })],
        ['UTC', utc],
      ]
    : [['UTC', utc]]
  permanent.innerHTML = cells.map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('')
}
