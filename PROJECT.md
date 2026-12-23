# TEMPASS — Flight Simulator

**Current Version:** `v0.7.0` — Global 3D Satellite Earth & Streaming Esri World Imagery  
**Tech Stack:** Three.js · JavaScript (ES Modules) · Web Audio API · Vite

Tempass is a modular 3D flight simulator built with authentic F-16C flight dynamics, interactive cockpit avionics, true 3D collimated HUD optics, multi-airbase bidirectional ILS/TACAN navigation, real-world curved-Earth satellite imagery, and an interactive orbital 3D Globe view.

---

## Architecture

Each subsystem lives in an isolated module under `src/`:

| Module | File | Responsibility |
| --- | --- | --- |
| **Aircraft** | [F16Aircraft.js](src/aircraft/F16Aircraft.js) | High-detail 1:1 F-16C Fighting Falcon mesh with panel-seam airframe texture, ogive radome + pitot probe, chin intake + compressor fan, LERX, beveled wings + nav/strobe lights + wingtip vapor, 16-petal turkey-feather nozzle + dual-stage afterburner, retractable gear with chrome oleos, strut compression & bay doors, nose landing spotlight, and split aft airbrakes. |
| **Cockpit** | [F16Cockpit.js](src/cockpit/F16Cockpit.js) | Sculpted F-16C cockpit interior: contoured glare shield + green HUD lens, AoA indexer + clickable Master Caution/Gear/Brake eyebrow pods, 3D HUD combiner, canopy mirrors & latches, reclined ACES II ejection seat, angled backlit consoles, detailed HOTAS throttle & sidestick, clickable 3D switches/levers/knobs (including `NAV/TACAN` and `WIND PRESET`), and `DAY` / `NVG` / `LOW` lighting. |
| **3D HUD Combiner** | [HudCombiner3D.js](src/cockpit/HudCombiner3D.js) | True 3D collimated `512×512` `CanvasTexture` HUD projected directly onto the cockpit combiner glass (`0.26×0.25 m`): pitch ladder, waterline, FPM, ILS steering crosshairs, IAS, baro ALT, HDG, AoA/G/Mach, and NAV ID + DME. |
| **Cockpit Interaction** | [CockpitInteraction.js](src/cockpit/CockpitInteraction.js) | `THREE.Raycaster` hover tooltip and click dispatcher mapping 3D cockpit controls and `1024×512` panel UV zones to simulation actions. |
| **Avionics & Navigation** | [CockpitInstruments.js](src/avionics/CockpitInstruments.js), [NavSystem.js](src/avionics/NavSystem.js) | Interactive Block 50 `1024×512` panel (Left MFD `FLT`/`SYS`, G-meter peak reset, DED strip, ADI with ILS needles, HSI with cyan TACAN bearing pointer & CDI, Altimeter `AGL`/`MSL`, Engine N2/AB Gate, VSI) and three-airbase TACAN DME/Bearing + Runway 36 ILS Localizer/Glideslope computer (`KTMP`, `KRDG`, & `KFLC`). |
| **Checklists & ATC** | [AtcChecklistSystem.js](src/avionics/AtcChecklistSystem.js) | Live telemetry-verified Pre-Flight / Takeoff / Approach-Landing checklists (`K`), multi-airbase ATC Tower radio (`T`) with clickable `NAV [N]` button, live wind/DME/PAPI/ILS status, takeoff/radar-altimeter callouts, GPWS warnings, multi-leg flag resets, and detailed touchdown grading (`BUTTER`/`GOOD`/`FIRM`/`HARD`/`GEAR UP`/`OFF-RWY` with FPM, KTS, and centerline offset). |
| **Audio** | [FlightAudio.js](src/audio/FlightAudio.js) | Procedural Web Audio synthesizer: turbine N2 whine, jet exhaust & afterburner rumble, wind/drag rush, runway roll rumble, AoA/stall warning horn, switch clicks, hydraulic gear/airbrake actuators, touchdown tire chirp, and ATC radio / GPWS chimes. |
| **Flight Physics** | [FlightPhysics.js](src/physics/FlightPhysics.js) | 6-DoF F-16C flight dynamics: FLCS 1G auto-trim (down to `58 m/s` approach speed), manual pitch trim (`ArrowUp`/`ArrowDown`), AoA limiter, automatic Leading-Edge Flaps (LEF), landing trailing-edge flaperons (`tefDeg` tied to gear), anti-bounce touchdown & aerobraking pitch hold, wind presets (`CALM`/`BREEZE`/`CROSSWIND`/`GUSTY`) with altitude shear & turbulence, IAS/TAS/GS separation, internal fuel burn & mass reduction, progressive wheel brakes (`Space`), gear oleo compression, rich touchdown grading, and barometric QNH altitude. |
| **Flight Controls** | [FlightControls.js](src/controls/FlightControls.js) | Keyboard, pointer-drag look, raycast click/hover pointer, and scroll wheel manager. |
| **Camera** | [FollowCamera.js](src/camera/FollowCamera.js), [CockpitCamera.js](src/camera/CockpitCamera.js), [CameraManager.js](src/camera/CameraManager.js) | Coordinates 360° orbiting third-person chase camera (`11 m`–`58 m`) and pilot eye-level cockpit camera (`36 km` far plane) with mouse free head-look, FOV zoom (`46°–86°`), smooth `0.38 s` transitions, and G-load head inertia. |
| **Satellite Globe** | [SatelliteGlobe.js](src/environment/SatelliteGlobe.js), [GlobeView.js](src/environment/GlobeView.js) | Real-world Web Mercator tile streaming from Esri World Imagery across 4 concentric LOD rings projected onto a curved 3D Earth (`R = 6,371 km`) with aerial horizon scattering, plus an interactive orbital 3D Earth Globe view (`O`) with Fresnel atmosphere, 2,000 stars, live aircraft/airbase pins, click-to-pin teleport, and 7 global quick-jump presets. |
| **Environment & Airbases** | [Environment.js](src/environment/Environment.js), [Airport.js](src/environment/Airport.js) | Real satellite terrain rooted at **KTMP Mojave (`34.9054°N, 117.8837°W`)** with flat sea/basin datum (`0 m`), `1,600 km` logarithmic-depth horizon, altitude-darkening sky shader, and three airbases (**Tempass `KTMP`**, **Ridgeway `KRDG`**, **Falcon `KFLC`**) with rotating green/white aerodrome beacons, RWY 36/18 PAPI lights, centerline lead-ins, hangars, fuel farms, and wind-reactive windsocks. |
| **HUD** | [FlightHUD.js](src/hud/FlightHUD.js) | Peripheral telemetry HUD (`AIRSPEED`, `ALTITUDE`, `HDG` tape with amber TACAN bearing bug, `NAV / ILS` panel with DME/bearing/LOC/GS, `AOA`/`G`, `THR/RPM/AB/GEAR/BRK`), external 2D SVG pitch ladder & gear-down ILS crosshairs (auto-hidden in cockpit mode in favor of `HudCombiner3D`), and `BRIGHT`/`DIM`/`OFF` cycling. |
| **Entry Point** | [main.js](src/main.js) | Initializes `WebGLRenderer` with responsive `ResizeObserver`, wires all subsystems, unlocks Web Audio, and runs the simulation loop. |

---

## Controls

| Input | Action |
| --- | --- |
| `W` / `S` | Pitch Down / Pitch Up |
| `A` / `D` | Roll Left / Roll Right |
| `Q` / `E` | Yaw Left / Yaw Right (nosewheel steering on ground) |
| `Shift` / `Ctrl` | Increase / Decrease Throttle |
| `ArrowUp` / `ArrowDown` | Manual Pitch Trim Nose Up / Nose Down |
| `Space` | Wheel Brakes (hold on ground) |
| `C` | Toggle Cockpit / External Camera |
| `Mouse Drag` (Left/Right) | Free-Look in Cockpit / 360° Orbit in External View |
| `Left Click` (in Cockpit) | Interact with Instruments, MFDs, Switches, Gear, Brakes, Nav, Wind & Throttle |
| `V` or `Double-Click` | Recenter Camera Gaze / Follow View |
| `Mouse Wheel` or `[` / `]` | Adjust External Follow Distance (`11 m`–`58 m`) or Cockpit FOV (`46°–86°`) |
| `N` or `NAV [N]` | Cycle Active NAV / TACAN / ILS Airbase (`KTMP` → `KRDG` → `KFLC`) |
| `O` or `3D GLOBE [O]` | Toggle Interactive 3D Spherical Satellite Earth Globe & Teleport |
| `U` | Cycle Wind Preset (`CALM` / `BREEZE` / `CROSSWIND` / `GUSTY`) |
| `G` | Toggle Landing Gear (airborne retraction) |
| `B` | Toggle Split Aft Airbrakes |
| `P` | Toggle Parking Brake |
| `L` | Cycle Cockpit Lighting (`DAY` / `NVG` / `LOW`) |
| `M` | Toggle Audio Mute |
| `K` | Collapse / Expand Flight Checklist |
| `T` or `REQ ATC` | Request Takeoff / Landing Clearance from Active Tower |
| `R` | Reset Aircraft to Tempass Runway `36` |

---

## Completed Features

### `v0.1.0` – `v0.4.0`
- Sculpted F-16C exterior model, interactive Block 50 cockpit & avionics, raycast click/hover interaction, procedural Web Audio soundscape, Tempass Airbase infrastructure, PAPI/ALS lighting, live checklists, and ATC radio callouts.

### `v0.5.0` — FLCS, Wind & Landing Physics, 3D Collimated HUD & ILS/TACAN Navigation
- **F-16 FLCS & Realistic Flight Dynamics:** 1G auto-trim holding flight path on stick release, manual pitch trim, smooth AoA limiter, automatic Leading-Edge Flaps (`LEF`), wind/crosswind presets with altitude shear and airborne turbulence, true IAS/TAS/Groundspeed separation, internal fuel burn (`7000 lbs` reducing aircraft mass), progressive `Space` wheel brakes, oleo gear compression, and touchdown sink-rate grading (`BUTTER`/`GOOD`/`FIRM`/`HARD`).
- **True 3D Collimated HUD Combiner:** `HudCombiner3D` renders calibrated pitch ladder, waterline, FPM, ILS crosshairs, and edge telemetry directly on the 3D cockpit glass so it remains locked inside the combiner at any head-look angle.
- **Two-Airbase ILS & TACAN Navigation:** Added **Falcon Field (`KFLC`)** ~`11.8 NM` NNE (`026°`) of **Tempass Airbase (`KTMP`)**, with live TACAN DME/Bearing arrows on the HSI, Runway `36` ILS Localizer & Glideslope needles on the ADI and 3D HUD, and wind-reactive airport windsocks.

### `v0.6.0` — Multi-Airport Cross-Country & Realistic Landing System
- **Ridgeway Field (`KRDG`):** Added mid-range destination airbase at `(2800, -10800)` (~`5.9 NM` NNE of `KTMP`, Tower `120.25`, ILS `111.10`, TACAN `55X`), tuned fog (`0.000038`) for clear visual acquisition on climbout, rotating green/white aerodrome beacons on all towers, and RWY `36` centerline lead-in lights.
- **Approach, Flare & Rollout Physics:** Added gear-tied trailing-edge flaperons (`tefDeg`, extra lift & drag), extended FLCS 1G auto-trim down to `58 m/s`, anti-bounce touchdown latching, aerobraking pitch hold, `LANDING ROLL` status, and rich touchdown grading (`BUTTER`/`GOOD`/`FIRM`/`HARD`/`GEAR UP`/`OFF-RWY` with FPM, KTS, and centerline offset).
- **External Nav Cues & Multi-Leg ATC:** Added amber TACAN bearing bug on the HUD heading tape, compact `NAV / ILS` panel with DME/bearing/LOC/GS readouts, external gear-down ILS crosshairs, clickable `NAV [N]` button on the ATC card, any-runway touchdown detection, and multi-leg callout resets for continuous flights between `KTMP`, `KRDG`, and `KFLC`.

### `v0.7.0` — Global 3D Satellite Earth & Streaming Imagery
- **Curved-Earth Satellite Streaming (`SatelliteGlobe.js`):** Replaced synthetic green hills with real **Esri World Imagery** satellite tiles across 4 dynamic altitude-stepped LOD rings (`z = 4–14`), GPU Earth curvature drop (`R = 6,371 km`), logarithmic depth buffer (`1,600 km` far plane), aerial perspective scatter, and altitude-darkening sky.
- **Interactive 3D Orbital Earth View (`GlobeView.js`):** Toggle with `O` or **`3D GLOBE [O]`** to spin a real satellite-textured 3D planet Earth (`z = 2` then `z = 3` progressive stream), complete with Fresnel atmospheric blue glow, 2,000 stars, pulsing green aircraft marker, amber airbase pins, click-to-drop pin raycasting, **`FLY TO PIN`**, and 7 global quick-jump presets (`KTMP Mojave`, `San Francisco`, `Grand Canyon`, `New York`, `Dubai`, `Alps / Mont Blanc`, `Tokyo Bay`).
- **Live Geodesy:** Added live `LAT / LON` coordinates in the HUD and cockpit Left MFD `SYS` page (`POS` row).

---

## Known Issues

- **Straight-Ahead Throttle Click Overlap:** From the un-panned straight-ahead cockpit view, the left-console HOTAS throttle grip sits close to the bottom-left `THR / RPM` HUD box; panning slightly down-left makes clicking the throttle detent easiest.
- **Simplified Ground Contact:** Ground collision evaluates center-of-mass clearance height (`effectiveGearHeight`) rather than multi-point wingtip/belly structural crash modeling, and at `100%` full afterburner the wheel brakes (`PBK SET`) allow slow forward creep (dry-runup holding applies up to `80%` MIL power).
- **Three.js Vendor Chunk Size:** Split into a dedicated `three` manual chunk (`515.11 kB` minified, slightly above Vite's default `500 kB` chunk warning threshold).

---

## Pending Work & Roadmap

- **v0.7.0 — Time-of-Day, Clouds & Cold-and-Dark Ramp Start:** Dawn/Day/Dusk/Night sky cycle making night airfield lights and NVG cockpit lighting operational, cloud decks/visibility presets (VFR → IMC), and optional cold-and-dark parking apron start & taxi departure.
