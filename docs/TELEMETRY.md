# Telemetry model

Versioned SimConnect snapshot published by the shared bridge host to the Tauri launcher.

## Architecture

```text
MSFS SimConnect
  → createBridge()  (SIM_FRAME acquisition + 50 Hz HID)
       → normalize + rate-limit (≤15 Hz)
       → host.js stdout  { type: "telemetry" | "event" }
            → bridge_host.rs  (cache + Tauri emit)
                 → bridge-client.ts
                      → Flight panel (sticky HUD + scrollable detail)
```

The vibration motor loop stays at 50 Hz and is not paced by UI telemetry.

## Stick axes

Simulator stick axes come from SimConnect. They are not physical USB measurements.

| SimVar | Unit | Range | UI |
|--------|------|-------|-----|
| AILERON POSITION | position | −1…+1 | simulator stick X |
| ELEVATOR POSITION | position | −1…+1 | simulator stick Y |

Physical axes are published separately in `hardware`. See [HARDWARE_AXES.md](HARDWARE_AXES.md).

**Elevator convention (default UI):** push (negative) → pip **up**; pull (positive) → pip **down**.  
Optional preference `appearance.reverseStickY` inverts **display only**. Pip uses `left`/`top` % of the stick box.

## Wind (HUD)

`AMBIENT WIND DIRECTION` / `AMBIENT WIND VELOCITY`. Meteorological **FROM** convention: label = direction wind comes from; arrow tip points **to** (FROM+180°).

## Frequency

| Path | Rate |
|------|------|
| SimConnect acquisition | `SIM_FRAME` |
| Simulator UI telemetry publish | ≤ 15 Hz, skip if unchanged |
| Hardware UI publication | at least 30 Hz when a physical axis changes |
| HUD / simulator control render | ~60 FPS frontend interpolation |
| Hardware control render | latest published sample, no smoothing |
| Lifecycle `state` events | immediate |

## Schema (`schemaVersion: 1`)

See `lib/bridge/telemetry.js` (`buildTelemetrySnapshot`) and `apps/launcher/src/telemetry/types.ts`.

Numeric fields are finite and bounded. Missing flight values use documented defaults (e.g. `gForce: 1`, empty aircraft title `""`).

`controls` remains the simulator snapshot. `hardware` carries physical axes from detected HID flight controllers, plus resolved `roles` for roll, pitch, yaw and throttle. Missing or unassigned values are `null`, not `0`. The launcher hides simulator controls when SimConnect is disconnected or telemetry is stale. Manual role assignment is sent with host command `setHardwareAssignment`.

## SimConnect protocol

The bridge prefers `Protocol.SunRise` (MSFS 2024 open handshake), then `KittyHawk`, then `FSX_SP2`. Negotiated label: `getState().simProtocol` / `state._simProtocol` (connection log; not per-frame). A SimVar in the 2024 docs does **not** imply SunRise is required. See `docs/SDK_SIMVARS_MATRIX.md`.

## SimVars

### Core float definition (id 1)

Required pack. A failure here blocks SimConnect telemetry.

| SimVar | Unit | State key | UI use |
|--------|------|-----------|--------|
| GEAR TOTAL PCT EXTENDED | percent | gearPct | gear + vibration |
| AIRSPEED TRUE | knots | airspeedKnots | TAS + vibration |
| AIRSPEED INDICATED | knots | indicatedAirspeedKnots | IAS / HUD |
| AIRSPEED MACH | mach | mach | Mach / events |
| GROUND VELOCITY | knots | groundSpeedKnots | ground speed / roll |
| PLANE ALTITUDE | feet | altitudeFt | altitude / HUD |
| VERTICAL SPEED | feet per minute | vertSpeedFpm | VS / touchdown |
| PLANE HEADING DEGREES MAGNETIC | degrees | headingDeg | heading / HUD |
| PLANE PITCH DEGREES | degrees | pitchDeg | HUD |
| PLANE BANK DEGREES | degrees | bankDeg | HUD |
| G FORCE | GForce | gForce | G / HUD / vibration |
| INCIDENCE ALPHA | degrees | aoa | FPM |
| INCIDENCE BETA | degrees | sideslipDeg | FPV |
| AMBIENT WIND DIRECTION | degrees | windDirectionDeg | HUD wind |
| AMBIENT WIND VELOCITY | knots | windVelocityKnots | HUD wind |
| SIM ON GROUND | bool | onGround | phase / events / roll |
| GEAR LEFT/RIGHT/CENTER POSITION | percent | gear*Pct | vibration |
| TRAILING EDGE FLAPS LEFT PERCENT | percent | flapsLeftPct | flaps |
| SPOILERS HANDLE POSITION | percent | speedbrakePct | spoilers |
| STALL WARNING | bool | stallWarning | state |
| OVERSPEED WARNING | bool | overspeedWarning | state |
| AILERON POSITION | position | aileronInput | stick X |
| ELEVATOR POSITION | position | elevatorInput | stick Y |
| RUDDER POSITION | position | rudderInput | rudder |
| GENERAL ENG THROTTLE LEVER POSITION:1/2 | position | throttle1/2 | throttles |
| BRAKE LEFT/RIGHT POSITION | position | brakeLeft/Right | brakes |
| GENERAL ENG RPM:1–4 | rpm | engineRpm* | engines / vibration |
| TURB ENG N1:1–4 | percent | engN1_* | engines |
| TURB ENG N2:1–4 | percent | engN2_* | engines |
| GENERAL ENG COMBUSTION:1–4 | bool | engCombustion* | engines |
| TURB ENG AFTERBURNER PCT ACTIVE:1–2 | percent | afterburnerPct* | AB |
| ENGINE TYPE | number | engineType | type / helo |
| NUMBER OF ENGINES | number | numberOfEngines | count |
| ROTOR RPM PCT:1 | percent | rotorRpmPct | vibration |
| APU PCT RPM | percent | apuPctRpm | vibration |

### String definition (id 2)

| SimVar | Type | State key |
|--------|------|-----------|
| TITLE | STRING256 | title |
| CATEGORY | STRING256 | category |
| ATC TYPE | STRING32 | atcType |
| ATC MODEL | STRING256 | atcModel |

### Optional groups (def/req 10–19)

Independent definition/request packs. Values stay `null` until a valid sample arrives (`null` ≠ valid `0`). A SimConnect exception disables **only the mapped group** when `sendId`/`index` matches; core telemetry stays up. Status: `getState().optionalGroups`.

| Group | SimVars (summary) | Fallback when unavailable |
|-------|-------------------|---------------------------|
| surface_global (10) | SURFACE TYPE / CONDITION / INFO VALID | speed-only ground roll |
| contact_state (11) | CONTACT POINT COMPRESSION / IS ON GROUND :0–2; GEAR IS ON GROUND :0–2 | SIM ON GROUND; vert-speed touchdown |
| contact_surface (12) | CONTACT POINT SURFACE TYPE / IS SKIDDING / SKIDDING FACTOR :0–2 | global SURFACE TYPE |
| accel (13) | ACCELERATION + ROTATION ACCELERATION BODY X/Y/Z | G FORCE path only |
| engines_opt (14) | GENERAL ENG PCT MAX RPM :1–4; REVERSE THRUST ENGAGED :1–2 | absolute RPM curves; no reverse rumble |
| helo_opt (15) | FREEWHEELING UNIT ENGAGED; ROTOR RPM; DISK CONING PCT | rotor % core; ignore freewheel/coning |
| touchdown_diag (16) | PLANE TOUCHDOWN NORMAL VELOCITY (last TD; consume once) | airborne vertical speed |
| warnings_opt (17) | MASTER WARNING/CAUTION ACTIVE | telemetry `null` (unknown) |
| contact_extra (18) | CONTACT POINT IS ON GROUND :3–24 | no tail strike cue |
| weight_opt (19) | TOTAL WEIGHT | no extra soft-ground rumble |
| engine_start (20) | GENERAL ENG STARTER :1–4 | no engine start cue |
| thrust_lever (24) | L:INI_AUTOTHRUST_TLA :1–2 (iniBuilds Airbus) | no take-off thrust hum |
| reverse_nozzle (21) | TURB ENG REVERSE NOZZLE PERCENT :1–4 | constant reverse rumble if the engaged flag is set |
| pushback (22) | PUSHBACK ATTACHED | no pushback cue |
| engine_failure (23) | ENG FAILED / ENG ON FIRE :1–4 | no engine failure cue |
| fire_ini (25) | L:INI_FIRE_ENG_1_FIRE / _2_FIRE, L:INI_FIRE_APU_FIRE, L:INI_FIRE_MLG_BAY (iniBuilds A350) | ENG ON FIRE only; no APU or wheel well fire cue |
| speed_limit_ini (26) | L:INI_MAX_SPEED (iniBuilds A350) | OVERSPEED WARNING only |

Contact indices `:0–2` for `CONTACT POINT_*` are **anonymous probes** (not assumed nose/left/right). `GEAR IS ON GROUND:0/1/2` uses documented center/left/right gear indices. Soft ground is told apart by side only while the contact points match these gear flags.

Optional UI fields (no HUD redesign): `aircraftState.masterWarning` / `masterCaution` ∈ `{ null, false, true }`.

Helicopter detection: `CATEGORY` matches `/heli/i` **or** `ENGINE TYPE === 3`.

Afterburner: approximate via `TURB ENG AFTERBURNER PCT ACTIVE` when the aircraft exposes it.

### Freshness (Pass 3)

| Signal | Clock | Timeout | Effect |
|--------|-------|---------|--------|
| Core floats | monotonic (`options.now`) | **2 s** (`SIM_STALE_MS`) | Motors zeroed; `stale: true` on UI snapshot; haptic forbidden until a new **complete** core frame |
| Optional groups | monotonic | **3 s** (`OPTIONAL_STALE_MS`) | Group values → `null`, status `stale`; **does not** invalidate a healthy core |
| Transport connected | — | — | Alone never authorizes vibration |
| Implausible core (loading flight) | monotonic | until **3 s** after the last implausible value | Motors zeroed, cue timers reset. Implausible: parked with 0 g, ground speed jump over 30 kt, or N2 jump over 15 % while parked |

Group status: `pending` (defined, awaiting first valid frame) → `active` → `disabled` (exception/sync fail) / `stale` (silence).  
SimConnect exceptions correlate via **packet sendId** returned by node-simconnect 4.2.1 (not `index` / defId coincidence).

UI snapshot `stale` is set when core is missing or older than 2 s — do not treat that snapshot as live.

Parked (not requested): CONTACT POINT WATER DEPTH, WEAR AND TEAR OVERSTRESS_*, VORTEX RING STATE PROTECTION ASSISTANCE IMPACT — see matrix.

## Flight events

Emitted only on transitions (bridge-side), with ~2.5 s per-kind cooldown:

| Kind | Transition |
|------|------------|
| `takeoff` | ground → airborne with speed ≥ 25 kts |
| `touchdown` | airborne → ground |
| `gear_up` | gear extended → retracted while airborne |
| `landing` | gear retracted → extended while airborne |
| `flaps_retracted` | flaps > 10% → < 5% |
| `mach_1` | Mach crosses 1.0 upward |

Aircraft title/category/engine-count changes reset transition memory (no polluted timeline).

## Protocol

```json
{ "protocolVersion": 1, "type": "telemetry", "payload": { /* snapshot */ } }
{ "protocolVersion": 1, "type": "event", "payload": { "kind": "takeoff", "timestamp": 0 } }
```

Command `getTelemetry` returns the latest snapshot.

## HUD notes

- Horizon from pitch + bank.
- Pitch ladder display bounded about ±40°.
- Heading interpolated with wrap-around (no 359→0 jump).
- Flight path marker uses AoA + sideslip when meaningful; otherwise boresight (no invented wind).

## Without MSFS / HID

- Launcher remains usable; SimConnect shows Disconnected / Connecting.
- Missing WINCTRL HID does not block telemetry.
- Sidecar crash marks the last snapshot `stale` and SimConnect `error`.

## A350 haptic monitor

Haptic values represent computed commands and isolated effect levels, not measured motor activity or confirmed device delivery. They can be displayed without attached HID hardware. The connection indicators remain the source of device connection status.
