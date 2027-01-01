# SDK SimVars matrix — Orion Bridge v1 (Pass 2)

**Documentation consulted:** 2026-12-09  
**Sources (retail unless noted):**

- MSFS 2024 retail SimVars: https://docs.flightsimulator.com/msfs2024/retail/programming-apis/simvars/
- Brake / landing gear / contact points: https://docs.flightsimulator.com/msfs2024/retail/programming-apis/simvars/aircraft-simvars/aircraft-brake-and-landing-gear-variables/
- Aircraft miscellaneous (accel, surface, touchdown, warnings, wear): https://docs.flightsimulator.com/msfs2024/retail/programming-apis/simvars/aircraft-simvars/aircraft-miscellaneous-variables/
- Engine variables: https://docs.flightsimulator.com/msfs2024/retail/programming-apis/simvars/aircraft-simvars/aircraft-engine-variables/
- Helicopter variables: https://docs.flightsimulator.com/msfs2024/retail/programming-apis/simvars/helicopter-variables/
- Units: https://docs.flightsimulator.com/msfs2024/retail/programming-apis/simvars/simulation-variable-units/
- MSFS 2020 historical: https://docs.flightsimulator.com/html/Programming_Tools/SimVars/Simulation_Variables.htm
- node-simconnect **4.2.1** installed: `Protocol.SunRise = 6`, KittyHawk = 5, FSX_SP2 = 4  
  https://github.com/EvenAR/node-simconnect/releases · `node_modules/node-simconnect/dist/enums/Protocol.d.ts`

**Protocol vs SimVars:** `Protocol.SunRise` is the SimConnect **open-handshake** preferred by Orion. A SimVar appearing in the MSFS 2024 docs does **not** imply it requires SunRise. Many variables also exist in MSFS 2020 documentation.

**Validation legend:** `code` = unit/mocked locally · `docs` = name/unit in retail SDK · `flight` = not verified on owner PC (offline this pass).

---

## Protocol (not SimVars)

| Name | Type | Role in Orion | Fallback | Validation |
|------|------|---------------|----------|------------|
| `Protocol.SunRise` (6) | enum | Preferred open() | KittyHawk → FSX_SP2 | code + node-simconnect 4.2.1 types |
| `Protocol.KittyHawk` (5) | enum | MSFS 2020-era open | FSX_SP2 | code |
| `Protocol.FSX_SP2` (4) | enum | Legacy open | fail clean | code |

Negotiated label stored in `state._simProtocol` / `getState().simProtocol` (connection-time log only).

---

## Acquired — core pack (def/req 1)

Core pack unchanged from v0.1 / Pass 1; required for every aircraft. See `lib/bridge/simvars.js` `CORE_FLOAT_VARS`. Units as requested from SimConnect (percent / knots / bool / …). Availability: MSFS 2020 + 2024 docs for the names used. Orion: active since v0.1.

---

## Acquired — optional independent groups (Pass 2)

Groups register/request separately (`OPTIONAL_GROUPS`). One definition exception disables **that group only**. Keys start as `null` (absent ≠ valid zero).

| Group | def/req | SimVar | Unit (SDK) | Index / notes | Useful rate | 2020 | 2024 | Documented novelty? | Orion before → after | Usage | Fallback | Validation |
|-------|---------|--------|------------|---------------|-------------|------|------|---------------------|----------------------|-------|----------|------------|
| surface_global | 10 | `SURFACE TYPE` | Enum 0–24 | N/A | SIM_FRAME | yes | yes | no (legacy) | optional pack → group | ground-roll roughness | speed-only roll | code+docs |
| surface_global | 10 | `SURFACE CONDITION` | Enum 0–3 | N/A | SIM_FRAME | yes* | yes | no | new key | telemetry / future | ignore if invalid | code+docs |
| surface_global | 10 | `SURFACE INFO VALID` | Bool | N/A | SIM_FRAME | yes* | yes | no | new key | gate global surface | skip global if false | code+docs |
| contact_state | 11 | `CONTACT POINT COMPRESSION:0..2` | Position (SDK: “percentage” as Position) | **Anonymous index probe** — do **not** assume nose/L/R | SIM_FRAME | yes (index) | yes (name or index) | indexing by name stronger in 2024 | present → isolated | touchdown reinforce | vert-speed TD | code+docs |
| contact_state | 11 | `CONTACT POINT IS ON GROUND:0..2` | Bool | Anonymous | SIM_FRAME | yes | yes | no | present → isolated | contact aggregate | SIM ON GROUND | code+docs |
| contact_state | 11 | `GEAR IS ON GROUND:0..2` | Bool | **Landing gear indices:** 0 center, 1 left, 2 right | SIM_FRAME | yes | yes | no | new | secondary contact | SIM ON GROUND | code+docs |
| contact_surface | 12 | `CONTACT POINT SURFACE TYPE:0..2` | Enum | Anonymous; **projects to ground even in air** — use only when that point is on ground | SIM_FRAME | limited | yes | 2024 docs emphasize name/index | new | per-contact roughness | global SURFACE TYPE | code+docs |
| contact_surface | 12 | `CONTACT POINT IS SKIDDING:0..2` | Bool | Anonymous | SIM_FRAME | yes | yes | no | new | skid effect | none | code+docs |
| contact_surface | 12 | `CONTACT POINT SKIDDING FACTOR:0..2` | Percent Over 100 (0–1) | Anonymous | SIM_FRAME | yes | yes | no | new | light roll boost if on ground | none | code+docs |
| accel | 13 | `ACCELERATION BODY X/Y/Z` | ft/s² | Body axes | SIM_FRAME | yes | yes | no | present → +rot | rising-edge buffet | G FORCE only | code+docs |
| accel | 13 | `ROTATION ACCELERATION BODY X/Y/Z` | rad/s² | Body axes | SIM_FRAME | yes | yes | no | new | capped rising-edge | none | code+docs |
| engines_opt | 14 | `GENERAL ENG PCT MAX RPM:1..4` | Percent | Engine 1–4 | SIM_FRAME | yes | yes | no | present | jet normalize (0 valid) | absolute RPM curve | code+docs |
| engines_opt | 14 | `GENERAL ENG REVERSE THRUST ENGAGED:1..2` | Bool | Engine index | SIM_FRAME | yes | yes | no | new | ground reverse rumble | none | code+docs |
| helo_opt | 15 | `FREEWHEELING UNIT ENGAGED:1` | Bool | Engine/rotor index; TRUE=torque transmitted | SIM_FRAME | weak/absent in older docs | yes (helo page; SDK notes constraints) | **2024-focused** (documented behaviour notes) | present | soften rotor when freewheeling | rotor % only | code+docs |
| helo_opt | 15 | `ROTOR RPM:1` | RPM | Rotor index | SIM_FRAME | yes | yes | no | new (diag) | telemetry; haptic still uses `ROTOR RPM PCT` core | core % | code+docs |
| helo_opt | 15 | `DISK CONING PCT:1` | Percent Over 100 | Rotor index | SIM_FRAME | yes | yes | no | new | light helo aero cue | none | code+docs |
| touchdown_diag | 16 | `PLANE TOUCHDOWN NORMAL VELOCITY` | ft/s | N/A — **last** touchdown, persists | on transition only | yes | yes | no | new | consume once on ground-contact edge | vert speed | code+docs |
| warnings_opt | 17 | `MASTER WARNING ACTIVE` | Bool | N/A; SDK: read/set, **no sim effect** | event-ish | yes | yes | no | new | telemetry tri-state only | null | code+docs |
| warnings_opt | 17 | `MASTER CAUTION ACTIVE` | Bool | same | event-ish | yes | yes | no | new | telemetry tri-state only | null | code+docs |
| contact_extra | 18 | `CONTACT POINT IS ON GROUND:3..24` | Bool | Anonymous; tail point learned at runtime | SIM_FRAME | yes | yes | no | new | tail strike | none | code+docs |
| weight_opt | 19 | `TOTAL WEIGHT` | Pounds | N/A | SIM_FRAME | yes | yes | no | new | soft-ground rumble | none | code+docs |
| engine_start | 20 | `GENERAL ENG STARTER:1–4` | Bool | 1–4 | SIM_FRAME | yes | yes | no | new | jet engine start cue | none | code+docs |
| thrust_lever | 24 | `L:INI_AUTOTHRUST_TLA:1–2` | Number (degrees) | 1–2 | SIM_FRAME | yes | yes | no | new | take-off thrust hum | none | read live on the iniBuilds A350 |
| reverse_nozzle | 21 | `TURB ENG REVERSE NOZZLE PERCENT:1–4` | Percent | 1–4 | SIM_FRAME | yes | yes | no | new | reverse thrust per engine | engaged flag | code+docs |
| pushback | 22 | `PUSHBACK ATTACHED` | Bool | N/A | SIM_FRAME | yes | yes | no | new | pushback cue | none | code+docs |
| engine_failure | 23 | `ENG FAILED:1–4`, `ENG ON FIRE:1–4` | Bool | 1–4 | SIM_FRAME | yes | yes | no | new | engine failure cue | none | code+docs |
| fire_ini | 25 | `L:INI_FIRE_ENG_1_FIRE`, `L:INI_FIRE_ENG_2_FIRE`, `L:INI_FIRE_APU_FIRE`, `L:INI_FIRE_MLG_BAY` | Number (0/1) | – | SIM_FRAME | yes | yes | no | new | fire cues | `ENG ON FIRE` (engines only) | recorded on the iniBuilds A350, where `ENG ON FIRE` stays 0 |
| speed_limit_ini | 26 | `L:INI_MAX_SPEED` | Number (knots) | – | SIM_FRAME | yes | yes | no | new | overspeed cue | `OVERSPEED WARNING` | iniBuilds A350, where `OVERSPEED WARNING` stays 0 |

\*SURFACE CONDITION / INFO VALID documented in 2024 retail miscellaneous page; treat 2020 parity as historical where present in 2020 HTML docs.

### Unit / conversion notes

| Concept | Conversion in Orion |
|---------|---------------------|
| Position compression | `n≤1.5` → treat as 0..1; else `/100` |
| Percent | 0..100 as delivered |
| Percent over 100 | 0..1 (or `/100` if sim returns 0..100) |
| Bool | `>0.5` → true |
| SURFACE TYPE 0 | Concrete — **valid zero**, not “missing” |
| PCT MAX RPM 0 | Valid idle when key non-null |
| Touchdown normal vel | `|ft/s|/10` → factor 0..1; **once per airborne→ground** |

### Contact index policy

- Probes `:0`, `:1`, `:2` are **anonymous** for `CONTACT POINT_*`.
- `GEAR IS ON GROUND:0/1/2` follows documented Landing Gear Indices (center/left/right).
- Never map CONTACT POINT slots to nose/left/right for all airframes.

---

## Parked (documented, not requested this pass)

| Candidate | Why parked | Source |
|-----------|------------|--------|
| `CONTACT POINT WATER DEPTH` | Float/seaplane niche; no wheel-roll use without craft class gate | 2024 brake/gear page |
| `WEAR AND TEAR OVERSTRESS FACTOR` / `DAMAGE RATE` | Requires component ID/name; not a global airframe force; rate ≠ instantaneous load | 2024 misc + release notes |
| `VORTEX RING STATE PROTECTION ASSISTANCE IMPACT` | Assistance intervention, **not** direct VRS measurement | 2024 helo / SDK notes |
| CommBus / WASM / camera APIs | Out of scope | — |

---

## Effects vs data-only (Pass 2)

| Item | Status |
|------|--------|
| Ground roll from speed + contact/global surface + optional skid | **Haptic** (experimental coeffs) |
| Touchdown: normal velocity → compression delta → vert speed | **Haptic** |
| Body + rotation accel rising-edge | **Haptic** (shared gForce slider, capped) |
| Jet PCT MAX RPM / reverse on ground | **Haptic** |
| Helo freewheel / disk coning | **Haptic** (light) |
| Master warning/caution | **Telemetry only** (null/false/true) |
| Wear/VRS assist/water depth | **Parked** |

---

## Freshness / lifecycle

| Concern | Behaviour |
|---------|-----------|
| Absent optional | `null` keys; group status `disabled`/`pending`/`stale` |
| Valid zero | Kept (surface 0, RPM 0, compression 0, bool false) |
| Stale core | Watchdog on **core only** `SIM_STALE_MS=2000` (monotonic); optional silence `OPTIONAL_STALE_MS=3000` nulls that pack only |
| Exception correlation | `RecvException.sendId` ↔ sendId returned by `addToDataDefinition` / `requestDataOnSimObject` (node-simconnect 4.2.1). `index` is the bad parameter index — **not** a group id. Also: `getLastSentPacketID()`, `clearDataDefinition`, `SimConnectPeriod.NEVER` |
| Aircraft change | Reset optional caches + haptic transitions; wait for new complete core |
| Disconnect / quit / generation bump | Close handle, ignore stale callbacks, reset haptic transitions |

The v1.0.0 launcher was subsequently tested successfully in MSFS 2024 with physical Orion 2 hardware, live HUD and haptics (see [release validation](RELEASE_NOTES_v1.0.0.md)). This matrix records SDK documentation and code-level checks; individual optional SimVars have not all been independently validated in flight.
