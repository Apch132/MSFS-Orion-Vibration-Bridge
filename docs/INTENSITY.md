# Vibration intensity model

UI intensity sliders are **hardware ceilings** on the WINCTRL HID motor byte (`0..255`, 256 levels, never emit `256`).

They do **not** make an effect more frequent. The bridge engine still decides *when* and *how strongly* (as a 0..1 dynamic factor) an effect fires from SimConnect conditions.

## Mapping

| Slider | Meaning |
|--------|---------|
| 0% | HID `0` |
| 50% | HID ≈ `128` |
| 100% | HID `255` when the effect’s dynamic factor is `1` |

## Formula

```text
computeMotorIntensities()  →  dynamicFactor ∈ [0, 1]  (historical curve shape)
effectOutput = dynamicFactor × (effectSlider / 100) × 255
finalOutput  = clamp(sum(activeEffects) × (master / 100), 0, 255)
```

- Effect slider — ceiling for that effect only.
- **Master** — global multiplier applied last.
- Output stored/sent as HID bytes (no second `0..100 → 0..255` conversion).

## Default profiles (historical reconstruction)

Defaults are **not** all 100%. They map former feel-unit peaks so the stock Aircraft / Helicopter profiles feel like the pre-launcher bridge when Master is 100%.

| Effect | Historical constant (feel peak) | Dynamic range (factor) | Aircraft % | Helicopter % | Justification |
|--------|----------------------------------|-------------------------|------------|--------------|---------------|
| Master | pass-through | — | 100 | 100 | Final multiplier; leave open |
| Engine | piston ≤18 / jet ≤8 / helo VRS ≤40 | 0..1 after normalize | 18 | 40 | Piston peak 18; helo VRS peak 40 |
| Afterburner | `(AB%/100)×30` | 0..1 | 30 | 0 (off) | Peak 30 feel-units |
| Gear | move 25 / jet drag ≤35 | move 0.55; drag 0..1 | 35 | 45 | Jet drag 35; helo move ≈25/0.55 |
| Flaps | jet ≤15 / piston ≤22 | 0..1 | 18 | 0 (off) | Blend of jet/piston peaks |
| Stall | jet 70 / helo 25 | jet 1.0 / helo 0.45 | 70 | 56 | 70 feel; helo 25/0.45 |
| Touchdown | `min(100, sink/6)` → factor `sink/600` | 0..1 | 100 | 100 | Hard landing can use full ceiling |
| Ground roll | `max((GS/180)², taxi floor)`, floor ramps 0 → 1/36 from 3 to 10 kt (up to 3× on rough surfaces), × contact/global roughness (+ optional skid ≤1.35×) | 0..1 while on ground, GS>3 kt | 40 | 40 | About 2 of 255 when taxiing on pavement; engines-off taxi kept; no roll in flight |
| Transonic | gaussian ≤55 (+supersonic), fades in from Mach 0.90 to 0.95 | 0..1 | 55 | 0 (off) | Peak ~55 feel-units; silent at airliner cruise |
| High speed | `(TAS − 150) × 0.004` prop / `(TAS − 80) × 0.004` glider | 0..1 | 100 | 100 | Same output as before, now adjustable |
| APU | `APU % / 100`, engines off | 0..1 | 12 | 12 | Same output as before, now adjustable |

### Pass 2 experimental cues (same sliders; individual effects not exhaustively flight-tested)

| Cue | Source | Notes |
|-----|--------|-------|
| Ground roll surface | Contact surface when that point is on ground → else SURFACE TYPE if INFO VALID → else speed-only | SURFACE TYPE `0` (concrete) is valid |
| Touchdown | `PLANE TOUCHDOWN NORMAL VELOCITY` once per airborne→ground, else vert speed; compression delta only on trigger edge | Persisted last-TD value never reused indefinitely |
| Body accel buffet | Rising edge of ‖ACCELERATION BODY‖; dead-zone 8 ft/s²; shares **G-force** slider; skipped on TD frame | Steady taxi G does not latch |
| Rotation accel | Rising edge of ‖ROTATION ACCELERATION BODY‖; dead-zone ~1.2 rad/s²; capped 0.4× G slider | Separate filter from linear accel |
| Jet reverse | `GENERAL ENG REVERSE THRUST ENGAGED` on ground | Bounded engine-slider rumble |
| Helo freewheel / coning | FREEWHEELING softens rotor; DISK CONING light aero | VRS assist SimVar **not** used |
| Master warn/caution | Telemetry only | No continuous haptic from held alerts |

Coefficients are experimental. Do not claim in-flight realism.

### Pass 3 compute model

1. **Once per HID tick (~50 Hz):** `computePhysicsFactors()` advances shared filters, touchdown transition, accel/rotation.
2. **Per device (pure):** `routePhysicsToDevice()` applies that device’s profile ceilings / Master.
3. Combustion-off **does not** skip helicopter rotor cues while `ROTOR RPM PCT` shows rotation (autorotation), nor unpowered aero when `ENGINE TYPE` is glider.
4. No haptic output unless core telemetry is fresh (see [`docs/TELEMETRY.md`](TELEMETRY.md)).
5. Preference slider updates take effect on the **next HID tick** (~20 ms); they do not recompute physics by themselves.
6. A late touchdown normal-velocity sample may refine the current pulse amplitude inside the association window without restarting the pulse clock.

Reset Defaults in the launcher restores these values.

## Pipeline

```text
Launcher sliders → preferences JSON → bridge-host → computeMotorIntensities → intensityToHidByte (clamp) → HID packet
```

CLI uses the same `createBridge()` / `computeMotorIntensities()` path with bridge preference defaults.
