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
- Levels below 1 are sent as a 1 on only some ticks (0.25 → one tick in four), which is the only way to go below the weakest HID step.

## Default profiles (historical reconstruction)

Defaults are **not** all 100%. They map former feel-unit peaks so the stock Aircraft / Helicopter profiles feel like the pre-launcher bridge when Master is 100%.

| Effect | Historical constant (feel peak) | Dynamic range (factor) | Aircraft % | Helicopter % | Justification |
|--------|----------------------------------|-------------------------|------------|--------------|---------------|
| Master | pass-through | — | 100 | 100 | Final multiplier; leave open |
| Engine | piston ≤18 / jet ≤8 / helo VRS ≤40 | 0..1 after normalize | 18 | 40 | Piston peak 18; helo VRS peak 40; jets fade out within 6 s after lift-off |
| Afterburner | `(AB%/100)×30` | 0..1 | 30 | 0 (off) | Peak 30 feel-units |
| Gear | move 25 / jet drag ≤35 | move 0.002; no jet drag | 50 | 45 | Hum only just noticeable; the lock knocks carry the effect |
| Flaps | jet ≤15 / piston ≤22 | piston 0..0.7; no jet drag | 18 | 0 (off) | Blend of jet/piston peaks |
| Stall | jet 70 / helo 25 | jet 1.0 / helo 0.45 | 70 | 56 | 70 feel; helo 25/0.45 |
| Touchdown | `min(100, sink/6)` → factor `sink/600` | 0..1 | 100 | 100 | Hard landing can use full ceiling |
| Ground roll | `max(taxi level, (GS/180)² × fade-in from 30 to 60 kt)`; taxi level 0.0034 on pavement, up to +0.08 on rough ground, ramps in from 3 to 10 kt; × contact/global roughness (+ optional skid ≤1.35×) | 0..1 while on ground, GS>3 kt | 40 | 40 | Barely noticeable on pavement, about 6 of 255 on grass; unchanged from 60 kt; engines-off taxi kept; no roll in flight |
| Transonic | gaussian ≤55 (+supersonic), fades in from Mach 0.90 to 0.95 | 0..1 | 55 | 0 (off) | Peak ~55 feel-units; silent at airliner cruise |
| High speed | `(TAS − 150) × 0.004` prop / `(TAS − 80) × 0.004` glider | 0..1 | 100 | 100 | Same output as before, now adjustable |
| APU | `APU % / 100`, engines off | 0..1 | 12 (off) | 12 (off) | Same output as before when switched on |
| Surface bumps | Smooth 300 ms swell: 0.3 every 30 m on pavement, 0.07 at irregular 5–13 m elsewhere; 3–50 kt, fades out from 40 kt | 0..0.3 | 40 | 40 | About 30 of 255 on top of the roll on pavement, 7 elsewhere. Imitates light fittings and joints; SimConnect does not report their positions |
| Braking | `max(0.15 × pedal, √pedal × swell)`, × speed gain 0.2 (≤30 kt) → 0.3 (≥100 kt) | 0..0.3 | 40 | 40 | Half on the throttle grips. One swell to about 20 of 255 on the joystick at taxi speed: 300 ms up, 1 s hold, 700 ms down, earlier if the brakes are released; fades out from 5 to 1 kt. Coming to a halt under braking adds one 500 ms jolt, 0 at 0.1 g up to 0.4 (about 41 of 255) from 0.4 g |
| Skidding | Under braking 0.075 → 0.25 with the skid factor on all motors; otherwise 0.075 → 1 on the joystick only; 10 Hz stutter between full and half | 0..1 | 80 | 80 | Up to about 50 of 255 under braking and 204 on the joystick for the nose wheel. Wheels on the ground that report `IS SKIDDING`; if the skid factor stays 0 (A350), the side load sets the nose wheel strength, 0.55 at 0.07 g to 1 at 0.27 g, and surface bumps and engine rumble are held back. Without that flag a turn above 0.15 g (full at 0.35 g, fades out from 50 to 60 kt); silent below 3 kt |
| Engine start (jets) | `0.35 × min(1, N2/30)^2.5` while the starter turns the engine, one 500 ms jolt of 0.65 at light-off, then down to 0 at 55 % N2 | 0..1 | 18 | 40 | Uses the engine slider; on the matching throttle grip, half on the joystick. Rumble up to about 16 of 255, jolt up to about 45; replaces the APU rumble meanwhile; silent if `GENERAL ENG STARTER` is not reported |
| Soft ground | weight factor × ramp from 1 to 5 kt; the throttle grips swap between 1 and 0.2 every 400 ms, the joystick stays at 1; then the gain below | 0..1 | 100 | 100 | For an airliner on grass about 85 % on the joystick and 80 % on the grips; nothing for light aircraft or on firm ground |
| Tail strike | 1 while a learned tail contact point touches, then 400 ms decay | 0..1 | 80 | 80 | Needs pitch ≥5° and GS ≥40 kt |
| Reverse thrust | nozzle position × N1 share × speed share, see below | 0..1 | 90 | 0 (off) | About 230 of 255 on the throttle grips at full reverse; a steady 0.22 on all motors if only the engaged flag is reported |
| Take-off thrust | lever detent, see below | 0..1 | 20 | 0 (off) | iniBuilds Airbus only: 0.5 in FLX/MCT, 1 in TOGA |

Jet engine rumble is reduced on the ground at low thrust: silent up to 30 % N1, full from 60 % N1. When N1 is not reported it is unchanged. After lift-off it fades out within 6 s, so that single events stand out.

### Cues per wheel, engine and gear leg

These use the sliders above. The left and right throttle grips stand for the left and right main wheel or engine, the joystick for the nose wheel. Thresholds come from one recorded A350 flight; engine failure and rough air have not been confirmed in the simulator.

| Cue | Slider | Factor |
|-----|--------|--------|
| Reverse thrust | Reverse thrust | nozzle position × (0.3 → 1 from 20 to 45 % N1) × (0.4 → 1 from 30 to 80 kt); replaces the steady jet rumble of that engine; 40 % on the joystick |
| Touchdown per wheel | Touchdown | main wheels: 0.4 + touchdown factor on their own grip, 25 % on the joystick; nose wheel: 0.6 + pitch rate / 4 °/s on the joystick, 20 % on the grips; 500 ms each. Without `GEAR IS ON GROUND`, or when none of these flags changes with the landing, the common pulse stays |
| Take-off thrust (iniBuilds Airbus) | Take-off thrust | 0.5 in the FLX/MCT detent, 1 in TOGA, so 10 % and 20 % of full strength by default; eases in and out within about 1 s; the joystick follows the higher engine. Not added to the engine rumble, the stronger one counts |
| Runway bumps | Surface bumps | 0 → 0.5 from 0.015 to 0.12 g of quick vertical acceleration, from 40 kt up |
| Pothole | G-force | the same 100 ms hit, 0.4 → 1 from 0.25 to 0.5 g, on pavement from 5 kt up |
| Lifted wheel | Ground roll | roll and runway bumps drop to 30 % on the grip whose wheel is in the air |
| Soft ground bumps | Soft ground | joystick × 0.85, throttle grips × 0.65 (0.8 without acceleration data); a bump of 0.25 g or more is a 100 ms hit up to 1, then an 80 ms dip, at most four a second; stays on the side of the wheels that left the pavement |
| Pushback | Braking | soft 1 s swell of 0.1 when the tug starts, 650 ms jolt of 0.25 when it stops, hum of 0.0025 in between; half on the throttle grips |
| Gear lock | Gear | 300 ms knock per leg, 1.0 down and 0.9 up; 40 % on the other grips. Legs that lock together knock 250 ms apart: left, right, nose |
| Speed brakes | Speed brakes | jets in flight: shake of 0.25 × lever × airspeed/300 kt, three quarters of it on the throttle grips; 300 ms knock of 1 on all grips when the lever stops after at least 8 % of travel |
| Flap travel | Flaps | 0.12 at the start, 0.006 while moving, 0.8 at the end; half on the joystick. Moving means at least 1 % net travel in 500 ms |
| Engine shutdown (jets, on the ground) | Engine | `0.35 × (N2 / N2 at cut-off)^1.5` on the matching grip, half on the joystick; the APU rumble pauses meanwhile and returns over 5 s |
| Engine failure or fire | G-force | uneven shake on the matching grip; a failure hits at once with 0.28 and fades over 10 s, a fire starts with a 1 s tremble of 0.02, 4 s of silence and two knocks of 0.15 with a tremble after each, then comes and goes from 10 to 42 s, stronger each time and once up to 0.5, with three knocks of 0.5 in the quiet moments, and fades from 0.28 over 25 s. Fades within 5 s once N1 drops below 5 % or the fire is out; 35 % on the joystick |
| APU or wheel well fire (iniBuilds A350) | G-force | one dull thud of about 0.9 s on all grips as the fire breaks out, 0.15 for the APU and 0.5 for the wheel well |
| Overspeed | G-force | uneven shake in flight while `OVERSPEED WARNING` is on, or more than 4 kt above the limit the iniBuilds A350 reports; 0.18 after 1.5 s, building up to 0.35 within 10 s, in waves; throttle grips × 0.6; fades within 2.5 s |
| Rough air | G-force | 0 → 0.17 from 0.02 to 0.32 g of quick vertical acceleration, fading out from 0.3 g of manoeuvre load; 60 % on the throttle grips |

Long shakes (reverse thrust, speed brakes, engine failure, sliding nose wheel) come and go in slow, irregular waves: they drop by up to 40 % (30 % for the nose wheel) and never exceed the factors above.

Below 5 kt on the ground, jumps of the body acceleration are ignored, because the tug and the parking brake cause them.

### Pass 2 experimental cues (same sliders; individual effects not exhaustively flight-tested)

| Cue | Source | Notes |
|-----|--------|-------|
| Ground roll surface | Contact surface when that point is on ground → else SURFACE TYPE if INFO VALID → else speed-only | SURFACE TYPE `0` (concrete) is valid |
| Touchdown | `PLANE TOUCHDOWN NORMAL VELOCITY` once per airborne→ground, else vert speed; compression delta only on trigger edge | Persisted last-TD value never reused indefinitely |
| Body accel buffet | Rising edge of ‖ACCELERATION BODY‖; dead-zone 8 ft/s²; shares **G-force** slider; skipped on TD frame | Steady taxi G does not latch |
| Rotation accel | Rising edge of ‖ROTATION ACCELERATION BODY‖; dead-zone ~1.2 rad/s²; capped 0.4× G slider | Separate filter from linear accel |
| Soft ground | `TOTAL WEIGHT` with grass, snow, dirt, gravel or sand | Log scale from 10,000 to 300,000 lb; no cue when the weight is unknown |
| Tail strike | `CONTACT POINT IS ON GROUND:3–24` | Points that stay clear while the aircraft sits level are learned as non-wheels; no cue until then. Depends on the aircraft defining a tail scrape point |
| Turning too fast | Ground speed × heading change per 200 ms | Estimate of the side load, for aircraft that report no skid. SimConnect does not tell which contact point is the nose wheel, so a slide without braking counts as the nose wheel |
| Braking | `BRAKE LEFT/RIGHT POSITION` | Autobrake is felt only if the aircraft moves these variables |
| Jet reverse | `GENERAL ENG REVERSE THRUST ENGAGED` on ground | Bounded rumble on the reverse thrust slider; only used while no nozzle position is reported |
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
