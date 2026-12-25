import * as THREE from 'three';
import { GEAR_GEOMETRY } from './BoeingAircraft.js';
import { RUNWAY, getTerrainHeight } from './World.js';
import { createNoise } from './ProceduralNoise.js';

const windNoise = createNoise(737);

const MPS_TO_KTS = 1.94384449;
const M_TO_FT = 3.2808399;
const MPS_TO_FPM = 196.850394;
const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

export const FLAP_DETENTS = [0, 15, 30, 40];
const CL_FLAP = [0.0, 0.36, 0.72, 0.88];
const CD_FLAP = [0.0, 0.02, 0.062, 0.095];

export const WIND_PRESETS = [
  { name: 'CALM', speedKts: 0, fromDeg: 270, gustKts: 0, turb: 0 },
  { name: 'LIGHT', speedKts: 5, fromDeg: 285, gustKts: 1.5, turb: 0.14 },
  { name: 'X-WIND', speedKts: 14, fromDeg: 265, gustKts: 4.5, turb: 0.35 }
];

// All presets sit on the exact 3.0° glideslope to aiming point z = -300 (y = dist * tan(3°))
export const APPROACH_PRESETS = [
  { id: 'flare', label: 'Flare', sub: '0.4 NM', z: 520, y: 43.0 },
  { id: 'short', label: 'Short', sub: '1.0 NM', z: 1850, y: 112.7 },
  { id: 'long', label: 'Long', sub: '2.0 NM', z: 3400, y: 193.9 }
];

/**
 * 6-DoF Boeing 737-800 flight dynamics & 3-point spring-damper landing gear solver.
 *
 * Upgraded with:
 * - Hands-off trimmed 3.0° approach equilibrium (~142 KT, ~-745 FPM)
 * - Adjustable pitch trim ([ / ])
 * - Wind presets with altitude shear & subtle organic turbulence (U)
 * - Live G-load, dynamic wing flex spring, camera shake impulse, & roll rumble
 * - Independent main & nose gear touchdown callbacks
 */
export class BoeingPhysics {
  constructor() {
    this.mass = 62000;
    this.gravity = 9.81;
    this.rho = 1.225;
    this.wingArea = 124.6;
    this.wingSpan = 35.8;
    this.aspectRatio = (this.wingSpan * this.wingSpan) / this.wingArea;
    this.maxThrust = 240000;
    this.maxReverseThrust = 76800;

    this.inertia = new THREE.Vector3(2.2e6, 3.8e6, 1.4e6);

    // State vectors
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.angularVelocity = new THREE.Vector3();

    // Controls & systems
    this.throttle = 0.245;
    this.engineThrottle = 0.245;
    this.engineN1 = 46;
    this.reverseActive = false;
    this.reverseRatio = 0;

    this.flapIndex = 2;
    this.flapAngleDeg = 30;
    this.gearDown = true;
    this.gearExtension = 1.0;

    this.spoilersArmed = true;
    this.spoilersDeployed = 0.0;
    this.brakesInput = 0.0;

    this.pitchTrim = 0.0; // offset around calibrated 3.0° approach trim
    this.windIndex = 1; // LIGHT default
    this.approachPresetId = 'short';
    this.simTime = 0;
    this.windVec = new THREE.Vector3();

    this.pitchInput = 0;
    this.rollInput = 0;
    this.yawInput = 0;
    this.noseSteerRad = 0;

    // Contact states
    this.noseCompression = 0;
    this.leftMainCompression = 0;
    this.rightMainCompression = 0;
    this.noseOnGround = false;
    this.leftMainOnGround = false;
    this.rightMainOnGround = false;
    this.onGround = false;
    this.onRunway = false;

    // Realism feel telemetry
    this.gLoad = 1.0;
    this.wingFlex = 0.032; // radians upward dihedral bend
    this.wingFlexVel = 0.0;
    this.cameraShake = 0.0;
    this.rollRumble = 0.0;
    this.lastAirForceY = this.mass * this.gravity;

    // Flight telemetry
    this.airspeedMps = 73;
    this.groundSpeedMps = 73;
    this.altitudeAglM = 112.7;
    this.verticalSpeedMps = -3.82;
    this.aoaDeg = 5.5;
    this.pitchDeg = 2.5;
    this.rollDeg = 0;
    this.headingDeg = 360;
    this.stallWarning = false;
    this.sinkRateWarning = false;

    // Touchdown & rollout grading
    this.hasTouchedDown = false;
    this.noseHasTouched = false;
    this.bounceCount = 0;
    this.airborneAfterTouchSec = 0;
    this.isWetRunway = false;
    this.goAroundActive = false;
    this.touchdownRecord = null;
    this.rolloutComplete = false;
    this.crashed = false;
    this.crashReason = '';
    this.stoppedTimer = 0;

    // Event callbacks
    this.onTouchdown = null;
    this.onNoseTouchdown = null;
    this.onTireSmoke = null;

    // Scratch vectors
    this._localAirVel = new THREE.Vector3();
    this._airVel = new THREE.Vector3();
    this._invQuat = new THREE.Quaternion();
    this._worldForce = new THREE.Vector3();
    this._localTorque = new THREE.Vector3();
    this._tmpVec = new THREE.Vector3();
    this._tmpVec2 = new THREE.Vector3();
    this._tmpVec3 = new THREE.Vector3();
    this._worldRight = new THREE.Vector3();
    this._worldUp = new THREE.Vector3();
    this._worldFwd = new THREE.Vector3();
    this._deltaQuat = new THREE.Quaternion();

    this.resetToApproach();
  }

  get windPreset() {
    return WIND_PRESETS[this.windIndex];
  }

  cycleWind() {
    this.windIndex = (this.windIndex + 1) % WIND_PRESETS.length;
    return this.windPreset;
  }

  setWindIndex(idx) {
    this.windIndex = Math.max(0, Math.min(WIND_PRESETS.length - 1, idx));
    return this.windPreset;
  }

  setApproachPreset(id) {
    if (APPROACH_PRESETS.some((p) => p.id === id)) {
      this.approachPresetId = id;
    }
    return this.approachPreset;
  }

  get approachPreset() {
    return APPROACH_PRESETS.find((p) => p.id === this.approachPresetId) || APPROACH_PRESETS[1];
  }

  setWetRunway(wet) {
    this.isWetRunway = Boolean(wet);
  }

  adjustTrim(delta) {
    this.pitchTrim = Math.max(-1.0, Math.min(1.0, this.pitchTrim + delta));
    return this.pitchTrim;
  }

  resetToApproach() {
    const preset = this.approachPreset;
    // Exact 3.0° glideslope to aiming point at z = -300
    this.position.set(0, preset.y, preset.z);
    this.velocity.set(0, -3.82, -72.9);

    const euler = new THREE.Euler(2.5 * DEG, 0, 0, 'YXZ');
    this.quaternion.setFromEuler(euler);
    this.angularVelocity.set(0, 0, 0);

    // Calibrated hands-off equilibrium throttle & trim for Flaps 30 / Gear DN / 142 KT
    this.throttle = 0.245;
    this.engineThrottle = 0.245;
    this.engineN1 = 46;
    this.reverseActive = false;
    this.reverseRatio = 0;

    this.flapIndex = 2;
    this.flapAngleDeg = 30;
    this.gearDown = true;
    this.gearExtension = 1.0;
    this.spoilersArmed = true;
    this.spoilersDeployed = 0.0;
    this.brakesInput = 0.0;
    this.pitchTrim = 0.0;

    this.pitchInput = 0;
    this.rollInput = 0;
    this.yawInput = 0;
    this.noseSteerRad = 0;

    this.noseCompression = 0;
    this.leftMainCompression = 0;
    this.rightMainCompression = 0;
    this.noseOnGround = false;
    this.leftMainOnGround = false;
    this.rightMainOnGround = false;
    this.onGround = false;
    this.onRunway = false;

    this.gLoad = 1.0;
    this.wingFlex = 0.032;
    this.wingFlexVel = 0;
    this.cameraShake = 0;
    this.rollRumble = 0;
    this.lastAirForceY = this.mass * this.gravity;

    this.hasTouchedDown = false;
    this.noseHasTouched = false;
    this.bounceCount = 0;
    this.airborneAfterTouchSec = 0;
    this.goAroundActive = false;
    this.touchdownRecord = null;
    this.rolloutComplete = false;
    this.crashed = false;
    this.crashReason = '';
    this.stoppedTimer = 0;

    this._updateTelemetry();
  }

  cycleFlaps() {
    this.flapIndex = (this.flapIndex + 1) % FLAP_DETENTS.length;
    return FLAP_DETENTS[this.flapIndex];
  }

  toggleGear() {
    if (this.onGround) return this.gearDown;
    this.gearDown = !this.gearDown;
    return this.gearDown;
  }

  toggleReverse() {
    if (this.onGround) {
      this.reverseActive = !this.reverseActive;
      if (this.reverseActive && this.throttle > 0.25) {
        this.throttle = 0.0;
      }
    } else {
      this.reverseActive = false;
    }
    return this.reverseActive;
  }

  _updateWindVector() {
    const p = this.windPreset;
    if (p.speedKts <= 0) {
      this.windVec.set(0, 0, 0);
      return;
    }
    const agl = Math.max(0, this.altitudeAglM);
    // Realistic surface friction shear tapering below 120 m AGL
    const shear = 0.45 + 0.55 * Math.min(1, agl / 120);
    // Organic non-repeating 1D FBM wind gusts
    const gust = p.gustKts * windNoise.fbm1D(this.simTime * 0.24, 3) * 1.45;
    const speedMps = ((p.speedKts + gust) / MPS_TO_KTS) * shear;
    // Slight organic heading wander on gusty crosswinds
    const dirWanderDeg = windNoise.fbm1D(this.simTime * 0.11 + 19.4, 2) * (p.turb * 28);
    const toRad = ((p.fromDeg + dirWanderDeg + 180) * Math.PI) / 180;
    const vx = Math.sin(toRad) * speedMps;
    const vz = -Math.cos(toRad) * speedMps;
    // Smooth non-periodic vertical thermal eddies when airborne
    const vy = !this.onGround
      ? windNoise.fbm1D(this.simTime * 0.32 + 41.2, 3) * p.turb * 1.45
      : 0;
    this.windVec.set(vx, vy, vz);
  }

  step(dtRaw, controls) {
    const dt = Math.min(Math.max(dtRaw, 0.001), 0.05);
    this.simTime += dt;
    this._updateWindVector();

    const resp = 1 - Math.exp(-9.0 * dt);
    this.pitchInput += (controls.pitch - this.pitchInput) * resp;
    this.rollInput += (controls.roll - this.rollInput) * resp;
    this.yawInput += (controls.yaw - this.yawInput) * resp;

    if (controls.trimDelta !== 0) {
      this.adjustTrim(controls.trimDelta * 0.48 * dt);
    }

    if (controls.throttleDelta !== 0 && !this.crashed) {
      this.throttle = Math.max(0, Math.min(1, this.throttle + controls.throttleDelta * 0.42 * dt));
      if (this.throttle > 0.15 && this.reverseActive) {
        this.reverseActive = false;
      }
    }

    this.brakesInput = this.onGround ? (controls.brakes ? 1.0 : 0.0) : 0.0;
    if (this.onGround && controls.brakes && this.throttle < 0.18 && this.groundSpeedMps > 20 && !this.crashed) {
      this.reverseActive = true;
    }
    if (!this.onGround) {
      this.reverseActive = false;
    }

    const targetFlap = FLAP_DETENTS[this.flapIndex];
    const flapStep = 7.5 * dt;
    if (Math.abs(targetFlap - this.flapAngleDeg) <= flapStep) this.flapAngleDeg = targetFlap;
    else this.flapAngleDeg += Math.sign(targetFlap - this.flapAngleDeg) * flapStep;

    const targetGear = this.gearDown ? 1 : 0;
    const gearStep = 0.22 * dt;
    if (Math.abs(targetGear - this.gearExtension) <= gearStep) this.gearExtension = targetGear;
    else this.gearExtension += Math.sign(targetGear - this.gearExtension) * gearStep;

    const targetSpoiler = this.onGround && this.spoilersArmed && this.throttle < 0.35 && this.hasTouchedDown ? 1 : 0;
    const spoilerRate = targetSpoiler > this.spoilersDeployed ? 5.8 : 1.8;
    this.spoilersDeployed += (targetSpoiler - this.spoilersDeployed) * Math.min(1, spoilerRate * dt);

    const targetEng = this.crashed ? 0 : this.reverseActive ? 0.68 : this.throttle;
    this.engineThrottle += (targetEng - this.engineThrottle) * Math.min(1, 0.85 * dt);
    this.engineN1 = 22 + this.engineThrottle * 76;

    const targetRev = this.reverseActive && !this.crashed ? 1 : 0;
    this.reverseRatio += (targetRev - this.reverseRatio) * Math.min(1, 2.8 * dt);

    const subSteps = 6;
    const subDt = dt / subSteps;
    for (let i = 0; i < subSteps; i++) {
      this._subStep(subDt);
    }

    // Spring-damper wing flex driven by aerodynamic lift load
    this.gLoad = Math.max(-0.5, Math.min(2.8, this.lastAirForceY / (this.mass * this.gravity)));
    const targetFlex = this.onGround
      ? -0.014 + this.spoilersDeployed * -0.008
      : Math.max(-0.02, Math.min(0.095, this.gLoad * 0.032));
    const flexAccel = (targetFlex - this.wingFlex) * 58 - this.wingFlexVel * 5.2;
    this.wingFlexVel += flexAccel * dt;
    this.wingFlex += this.wingFlexVel * dt;

    // Decay impact camera shake & compute continuous ground/reverse rumble
    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.9);
    if (this.onGround && this.groundSpeedMps > 2) {
      const spdNorm = Math.min(1, this.groundSpeedMps / 75);
      const surfaceMult = this.onRunway ? 0.14 : 0.72;
      this.rollRumble = spdNorm * surfaceMult + this.reverseRatio * 0.22 * spdNorm;
    } else {
      this.rollRumble = 0;
    }

    this._updateTelemetry();

    // Track bounce count & Go-Around (TOGA) climbout detection
    if (this.hasTouchedDown && !this.crashed && !this.rolloutComplete) {
      if (!this.onGround && this.altitudeAglM > 0.45) {
        this.airborneAfterTouchSec += dt;
      } else if (this.onGround && this.airborneAfterTouchSec > 0.22) {
        this.bounceCount++;
        this.airborneAfterTouchSec = 0;
        if (this.touchdownRecord) {
          this.touchdownRecord.bounceCount = this.bounceCount;
        }
      } else if (this.onGround) {
        this.airborneAfterTouchSec = 0;
      }

      if (this.onGround && this.groundSpeedMps < 0.8 && this.throttle < 0.1) {
        this.stoppedTimer += dt;
        if (this.stoppedTimer > 0.65) {
          this.rolloutComplete = true;
          if (this.touchdownRecord) {
            this.touchdownRecord.rolloutDistM = Math.max(
              0,
              Math.round(this.touchdownRecord.touchdownZ - this.position.z)
            );
            this.touchdownRecord.stopX = Number(this.position.x.toFixed(1));
            this.touchdownRecord.stopZ = Number(this.position.z.toFixed(1));
          }
        }
      } else {
        this.stoppedTimer = 0;
      }
    }

    // TOGA Go-Around detection: high thrust + positive climb below 450 FT AGL
    if (
      !this.onGround &&
      !this.crashed &&
      this.throttle >= 0.88 &&
      this.verticalSpeedMps * MPS_TO_FPM > 350 &&
      this.altitudeAglM * M_TO_FT < 450
    ) {
      this.goAroundActive = true;
      if (this.hasTouchedDown && this.altitudeAglM > 18) {
        this.hasTouchedDown = false;
        this.noseHasTouched = false;
        this.bounceCount = 0;
        this.airborneAfterTouchSec = 0;
      }
    } else if (this.throttle < 0.72 || this.onGround || this.altitudeAglM * M_TO_FT > 520) {
      this.goAroundActive = false;
    }
  }

  _getFlapCoeffs() {
    const deg = this.flapAngleDeg;
    if (deg <= 15) {
      const t = deg / 15;
      return {
        cl: CL_FLAP[0] + (CL_FLAP[1] - CL_FLAP[0]) * t,
        cd: CD_FLAP[0] + (CD_FLAP[1] - CD_FLAP[0]) * t
      };
    }
    if (deg <= 30) {
      const t = (deg - 15) / 15;
      return {
        cl: CL_FLAP[1] + (CL_FLAP[2] - CL_FLAP[1]) * t,
        cd: CD_FLAP[1] + (CD_FLAP[2] - CD_FLAP[1]) * t
      };
    }
    const t = Math.min(1, (deg - 30) / 10);
    return {
      cl: CL_FLAP[2] + (CL_FLAP[3] - CL_FLAP[2]) * t,
      cd: CD_FLAP[2] + (CD_FLAP[3] - CD_FLAP[2]) * t
    };
  }

  _subStep(dt) {
    this._invQuat.copy(this.quaternion).invert();
    // Air-relative velocity includes live wind & gentle turbulence
    this._airVel.copy(this.velocity).sub(this.windVec);
    this._localAirVel.copy(this._airVel).applyQuaternion(this._invQuat);

    this._worldRight.set(1, 0, 0).applyQuaternion(this.quaternion);
    this._worldUp.set(0, 1, 0).applyQuaternion(this.quaternion);
    this._worldFwd.set(0, 0, -1).applyQuaternion(this.quaternion);

    const forwardAir = -this._localAirVel.z;
    const airSpeedSq = this._airVel.lengthSq();
    const airSpeed = Math.sqrt(airSpeedSq);
    const groundY = getTerrainHeight(this.position.x, this.position.z);
    const heightAgl = Math.max(0, this.position.y - 3.35 - groundY);

    const F = this._worldForce.set(0, -this.mass * this.gravity, 0);
    const T = this._localTorque.set(0, 0, 0);

    const q = 0.5 * this.rho * airSpeedSq;
    const aoaRad = airSpeed > 6 ? Math.atan2(-this._localAirVel.y, Math.max(4, forwardAir)) : 0;
    const betaRad = airSpeed > 6 ? Math.atan2(this._localAirVel.x, Math.max(4, forwardAir)) : 0;

    const { cl: clFlap, cd: cdFlap } = this._getFlapCoeffs();
    const stallAoA = 15 * DEG;
    let clWing = 0.25 + 5.4 * aoaRad;
    let stallDrop = 0;
    if (aoaRad > stallAoA) {
      const excess = aoaRad - stallAoA;
      stallDrop = Math.min(1, excess / (10 * DEG));
      clWing *= 1 - stallDrop * 0.52;
    } else if (aoaRad < -12 * DEG) {
      clWing *= 0.65;
    }

    const geRatio = Math.max(0, 1 - heightAgl / this.wingSpan);
    const geLiftMult = 1 + geRatio * 0.1;
    const geDragMult = 1 - geRatio * 0.35;

    let clTotal = (clWing + clFlap) * geLiftMult;
    clTotal *= 1 - this.spoilersDeployed * 0.36;

    const cdInduced = ((clTotal * clTotal) / (Math.PI * this.aspectRatio * 0.82)) * geDragMult;
    const cdGear = this.gearExtension * 0.026;
    const cdSpoiler = this.spoilersDeployed * 0.095;
    const cdTotal = 0.024 + cdFlap + cdGear + cdSpoiler + cdInduced + stallDrop * 0.22;

    let airForceY = 0;
    if (airSpeed > 2) {
      const dragMag = q * this.wingArea * cdTotal;
      F.addScaledVector(this._airVel, -dragMag / airSpeed);

      const liftDir = this._tmpVec.copy(this._worldUp);
      const vNorm = this._tmpVec2.copy(this._airVel).divideScalar(airSpeed);
      const dot = liftDir.dot(vNorm);
      liftDir.addScaledVector(vNorm, -dot);
      const liftLen = liftDir.length();
      if (liftLen > 0.001) {
        liftDir.divideScalar(liftLen);
        const liftMag = q * this.wingArea * clTotal;
        F.addScaledVector(liftDir, liftMag);
        airForceY = liftDir.y * liftMag;
      }

      const sideMag = -q * this.wingArea * 0.55 * betaRad;
      F.addScaledVector(this._worldRight, sideMag);
    }
    this.lastAirForceY = airForceY;

    // Engine thrust (forward or reverse)
    if (!this.crashed) {
      if (this.reverseRatio > 0.05) {
        F.addScaledVector(this._worldFwd, -this.maxReverseThrust * this.reverseRatio);
      } else {
        F.addScaledVector(this._worldFwd, this.maxThrust * this.engineThrottle);
      }
    }

    // Weighty Boeing flight control & true trimmed 3.0° approach stability
    const airAuth = Math.min(1.0, Math.max(0.08, q / 2400));
    if (!this.onGround) {
      // Equilibrium trim reference around +5.5° AoA so hands-off holds ~142 KT / -745 FPM
      const targetAoARad = (5.5 + this.pitchTrim * 5.0) * DEG;
      const aoaErr = aoaRad - targetAoARad;
      const pitchControl = this.pitchInput * 1.15e6 * airAuth;
      const pitchStab = -aoaErr * 0.36e6 * airAuth;
      const stallNoseDown = -stallDrop * 1.45e6;
      const pitchDamp = -this.angularVelocity.x * 6.0e6 * (0.4 + 0.6 * airAuth);
      const gentleTurb =
        this.windPreset.turb *
        windNoise.fbm1D(this.simTime * 0.45 + 7.3, 3) *
        0.075e6 *
        airAuth;
      T.x += pitchControl + pitchStab + stallNoseDown + pitchDamp + gentleTurb;

      const rollControl = -this.rollInput * 1.35e6 * airAuth;
      const rollStab = -this._worldRight.y * 0.48e6 * airAuth;
      const rollDamp = -this.angularVelocity.z * 4.8e6 * (0.35 + 0.65 * airAuth);
      const rollTurb =
        this.windPreset.turb *
        windNoise.fbm1D(this.simTime * 0.52 + 29.7, 3) *
        0.09e6 *
        airAuth;
      T.z += rollControl + rollStab + rollDamp + rollTurb;

      const yawControl = -this.yawInput * 0.95e6 * airAuth;
      const yawWeathercock = betaRad * 2.8e6 * airAuth;
      const yawDamp = -this.angularVelocity.y * 6.6e6 * (0.4 + 0.6 * airAuth);
      T.y += yawControl + yawWeathercock + yawDamp;
    } else {
      T.x += this.pitchInput * 1.25e6 * airAuth - this.angularVelocity.x * 7.2e6;
      T.z += -this.angularVelocity.z * 6.0e6;
      T.y += -this.angularVelocity.y * 8.5e6;
    }

    // ── 3-Point Spring-Damper Landing Gear ──
    const gearReady = this.gearExtension > 0.7;
    const contactDefs = gearReady
      ? [
          { id: 'nose', local: GEAR_GEOMETRY.nose, k: 480000, c: 170000 },
          { id: 'left', local: GEAR_GEOMETRY.leftMain, k: 1100000, c: 340000 },
          { id: 'right', local: GEAR_GEOMETRY.rightMain, k: 1100000, c: 340000 }
        ]
      : [
          { id: 'nose', local: GEAR_GEOMETRY.bellyFront, k: 1400000, c: 420000 },
          { id: 'left', local: GEAR_GEOMETRY.bellyMid, k: 1600000, c: 480000 },
          { id: 'right', local: GEAR_GEOMETRY.bellyTail, k: 1200000, c: 380000 }
        ];

    this.noseCompression = 0;
    this.leftMainCompression = 0;
    this.rightMainCompression = 0;
    const prevNoseG = this.noseOnGround;
    const prevLeftG = this.leftMainOnGround;
    const prevRightG = this.rightMainOnGround;
    this.noseOnGround = false;
    this.leftMainOnGround = false;
    this.rightMainOnGround = false;

    let anyContact = false;
    const isOnRunway =
      Math.abs(this.position.x) <= RUNWAY.halfWidth + 2.0 &&
      this.position.z <= RUNWAY.startZ + 20 &&
      this.position.z >= RUNWAY.endZ - 20;
    this.onRunway = isOnRunway;

    const targetSteer = -this.yawInput * 0.42 - this.rollInput * 0.14;
    this.noseSteerRad += (targetSteer - this.noseSteerRad) * Math.min(1, 8.0 * dt);

    const rollFriction = !gearReady ? 0.55 : isOnRunway ? (this.isWetRunway ? 0.026 : 0.022) : 0.18;
    const brakeMu = isOnRunway ? (this.isWetRunway ? 0.25 : 0.42) : 0.24;

    for (const def of contactDefs) {
      const rWorld = this._tmpVec.copy(def.local).applyQuaternion(this.quaternion);
      const wpX = this.position.x + rWorld.x;
      const wpY = this.position.y + rWorld.y;
      const wpZ = this.position.z + rWorld.z;
      // Spatial procedural bump undulation when rolling off-runway on meadow grass
      const grassBump = isOnRunway ? 0 : windNoise.noise2D(wpX * 0.35, wpZ * 0.35) * 0.085;
      const surfY = getTerrainHeight(wpX, wpZ) + grassBump;

      const pen = surfY - wpY;
      if (pen <= 0) continue;

      anyContact = true;
      const compVisual = Math.min(0.72, pen);

      const wWorld = this._tmpVec2.copy(this.angularVelocity).applyQuaternion(this.quaternion);
      const vPt = this._tmpVec3.crossVectors(wWorld, rWorld).add(this.velocity);

      let fn = def.k * pen - def.c * vPt.y;
      if (pen > 0.55) {
        fn += (pen - 0.55) * 4.5e6;
      }
      fn = Math.max(0, fn);

      const fwdX = this._worldFwd.x;
      const fwdZ = this._worldFwd.z;
      const fwdLen = Math.hypot(fwdX, fwdZ) || 1;
      const fxDir = fwdX / fwdLen;
      const fzDir = fwdZ / fwdLen;
      const rxDir = -fzDir;
      const rzDir = fxDir;

      const vFwd = vPt.x * fxDir + vPt.z * fzDir;
      const vLat = vPt.x * rxDir + vPt.z * rzDir;
      const horizSpeed = Math.hypot(vPt.x, vPt.z);

      let fLong = 0;
      const totalMu = rollFriction + this.brakesInput * (def.id === 'nose' ? brakeMu * 0.25 : brakeMu);
      if (Math.abs(vFwd) > 0.05) {
        const sign = Math.sign(vFwd);
        fLong = -sign * Math.min(fn * totalMu, Math.abs(vFwd) * this.mass * 2.5);
      }

      let fLat = 0;
      const steerFactor = def.id === 'nose' && gearReady ? this.noseSteerRad : 0;
      const vLatDesired = vFwd * Math.sin(steerFactor);
      const latErr = vLat - vLatDesired;
      if (horizSpeed > 0.05) {
        const maxLatF = fn * (isOnRunway ? (this.isWetRunway ? 0.52 : 0.72) : 0.42);
        fLat = -Math.max(-maxLatF, Math.min(maxLatF, latErr * 42000));
      }

      const wfx = fLong * fxDir + fLat * rxDir;
      const wfy = fn;
      const wfz = fLong * fzDir + fLat * rzDir;

      F.x += wfx;
      F.y += wfy;
      F.z += wfz;

      const tx = rWorld.y * wfz - rWorld.z * wfy;
      const ty = rWorld.z * wfx - rWorld.x * wfz;
      const tz = rWorld.x * wfy - rWorld.y * wfx;
      T.add(this._tmpVec2.set(tx, ty, tz).applyQuaternion(this._invQuat));

      if (def.id === 'nose') {
        this.noseOnGround = true;
        this.noseCompression = gearReady ? compVisual : 0;
        if (!prevNoseG && this.hasTouchedDown && !this.noseHasTouched && horizSpeed > 12) {
          this.noseHasTouched = true;
          this.cameraShake = Math.max(this.cameraShake, 0.28);
          if (this.onNoseTouchdown) this.onNoseTouchdown(Math.abs(vPt.y * MPS_TO_FPM));
        }
      } else if (def.id === 'left') {
        this.leftMainOnGround = true;
        this.leftMainCompression = gearReady ? compVisual : 0;
      } else if (def.id === 'right') {
        this.rightMainOnGround = true;
        this.rightMainCompression = gearReady ? compVisual : 0;
      }

      const wasDown = def.id === 'nose' ? prevNoseG : def.id === 'left' ? prevLeftG : prevRightG;
      if (!wasDown && horizSpeed > 20 && this.onTireSmoke) {
        this.onTireSmoke(new THREE.Vector3(wpX, surfY, wpZ), gearReady ? 6 : 9);
      }
    }

    if (anyContact && !this.hasTouchedDown) {
      // Dynamic downward wing-flex bounce + camera impact shake scaled by sink rate
      const sinkImpact = Math.min(1.0, Math.abs(this.velocity.y) / 4.5);
      this.wingFlexVel -= 0.45 + sinkImpact * 0.65;
      this.cameraShake = Math.max(this.cameraShake, 0.25 + sinkImpact * 0.75);
      this._recordTouchdown(gearReady, isOnRunway);
    }

    this.onGround = anyContact;

    this.velocity.addScaledVector(F, dt / this.mass);
    this.position.addScaledVector(this.velocity, dt);

    const floorY = getTerrainHeight(this.position.x, this.position.z) + (gearReady ? 2.15 : 1.35);
    if (this.position.y < floorY) {
      this.position.y = floorY;
      if (this.velocity.y < 0) this.velocity.y = 0;
    }

    if (this.onGround && this.throttle < 0.08 && !this.reverseActive) {
      const hs = Math.hypot(this.velocity.x, this.velocity.z);
      if (hs < 0.35) {
        this.velocity.x = 0;
        this.velocity.z = 0;
      }
    }

    this.angularVelocity.x += (T.x / this.inertia.x) * dt;
    this.angularVelocity.y += (T.y / this.inertia.y) * dt;
    this.angularVelocity.z += (T.z / this.inertia.z) * dt;

    const maxW = 1.6;
    this.angularVelocity.x = Math.max(-maxW, Math.min(maxW, this.angularVelocity.x));
    this.angularVelocity.y = Math.max(-maxW, Math.min(maxW, this.angularVelocity.y));
    this.angularVelocity.z = Math.max(-maxW, Math.min(maxW, this.angularVelocity.z));

    const wLen = this.angularVelocity.length();
    if (wLen > 1e-6) {
      this._deltaQuat.setFromAxisAngle(
        this._tmpVec.copy(this.angularVelocity).divideScalar(wLen),
        wLen * dt
      );
      this.quaternion.multiply(this._deltaQuat).normalize();
    }
  }

  _recordTouchdown(gearDown, onRunway) {
    this.hasTouchedDown = true;

    const sinkFpm = Math.max(0, Math.round(-this.velocity.y * MPS_TO_FPM));
    const speedKts = Math.round(Math.hypot(this.velocity.x, this.velocity.z) * MPS_TO_KTS);
    const centerlineOffsetM = Number(this.position.x.toFixed(1));
    const thresholdDistM = Math.round(RUNWAY.startZ - this.position.z);

    this._worldFwd.set(0, 0, -1).applyQuaternion(this.quaternion);
    this._worldRight.set(1, 0, 0).applyQuaternion(this.quaternion);
    const pitchDeg = Math.asin(Math.max(-1, Math.min(1, this._worldFwd.y))) * RAD;
    const bankDeg = Math.asin(Math.max(-1, Math.min(1, this._worldRight.y))) * RAD;

    let grade = 'SMOOTH';
    let gradeKey = 'smooth';
    let subtitle = 'Safe arrival on Runway 36.';

    if (!gearDown) {
      grade = 'CRASH';
      gradeKey = 'crash';
      this.crashed = true;
      this.crashReason = 'Gear-up belly landing.';
      subtitle = this.crashReason;
    } else if (Math.abs(bankDeg) > 18) {
      grade = 'CRASH';
      gradeKey = 'crash';
      this.crashed = true;
      this.crashReason = `Excessive bank (${Math.abs(bankDeg).toFixed(0)}°) at touchdown.`;
      subtitle = this.crashReason;
    } else if (sinkFpm >= 750) {
      grade = 'CRASH';
      gradeKey = 'crash';
      this.crashed = true;
      this.crashReason = `Structural overload at ${sinkFpm} FPM.`;
      subtitle = this.crashReason;
    } else if (!onRunway) {
      grade = 'OFF RUNWAY';
      gradeKey = 'offrunway';
      subtitle = 'Touched down off the paved runway surface.';
    } else if (sinkFpm < 100) {
      grade = 'BUTTER';
      gradeKey = 'butter';
      subtitle = 'Greased the mains! Textbook Boeing flare.';
    } else if (sinkFpm < 220) {
      grade = 'SMOOTH';
      gradeKey = 'smooth';
      subtitle = 'Clean, comfortable passenger arrival.';
    } else if (sinkFpm < 380) {
      grade = 'FIRM';
      gradeKey = 'firm';
      subtitle = 'Positive firm touchdown — right on the mains.';
    } else {
      grade = 'HARD';
      gradeKey = 'hard';
      subtitle = 'Hard landing — maintenance inspection required.';
    }

    const aimErrorM = thresholdDistM - 300;
    let tdzLabel = 'IN ZONE';
    if (thresholdDistM < 0) tdzLabel = 'SHORT';
    else if (thresholdDistM < 150) tdzLabel = 'EARLY';
    else if (thresholdDistM <= 520) tdzLabel = 'IN ZONE';
    else if (thresholdDistM <= 850) tdzLabel = 'LONG';
    else tdzLabel = 'VERY LONG';

    let score = 0;
    if (!this.crashed) {
      const sinkPts = Math.max(0, Math.min(40, 40 - Math.max(0, sinkFpm - 60) * 0.08));
      const clPts = Math.max(0, Math.min(25, 25 - Math.abs(centerlineOffsetM) * 1.4));
      const tdzPts = Math.max(0, Math.min(20, 20 - Math.max(0, Math.abs(aimErrorM) - 80) * 0.04));
      const flareOk = pitchDeg >= 2 && pitchDeg <= 7.5;
      const pitchPts = flareOk ? 15 : Math.max(0, 15 - Math.min(Math.abs(pitchDeg - 2), Math.abs(pitchDeg - 7.5)) * 3.0);
      const rwyPenalty = onRunway ? 0 : 35;
      score = Math.round(Math.max(0, Math.min(100, sinkPts + clPts + tdzPts + pitchPts - rwyPenalty)));
    }

    this.touchdownRecord = {
      grade,
      gradeKey,
      subtitle,
      sinkFpm,
      speedKts,
      centerlineOffsetM,
      thresholdDistM,
      aimErrorM,
      tdzLabel,
      bounceCount: this.bounceCount,
      score,
      pitchDeg: Number(pitchDeg.toFixed(1)),
      bankDeg: Number(bankDeg.toFixed(1)),
      gearDown,
      onRunway,
      touchdownX: Number(this.position.x.toFixed(1)),
      touchdownZ: this.position.z,
      stopX: Number(this.position.x.toFixed(1)),
      stopZ: this.position.z,
      rolloutDistM: 0
    };

    if (this.onTouchdown) {
      this.onTouchdown(this.touchdownRecord);
    }
  }

  _updateTelemetry() {
    this._invQuat.copy(this.quaternion).invert();
    this._airVel.copy(this.velocity).sub(this.windVec);
    this._localAirVel.copy(this._airVel).applyQuaternion(this._invQuat);
    this._worldFwd.set(0, 0, -1).applyQuaternion(this.quaternion);
    this._worldRight.set(1, 0, 0).applyQuaternion(this.quaternion);

    this.airspeedMps = this._airVel.length();
    this.groundSpeedMps = Math.hypot(this.velocity.x, this.velocity.z);
    const groundY = getTerrainHeight(this.position.x, this.position.z);
    this.altitudeAglM = Math.max(0, this.position.y - 3.35 - groundY);
    this.verticalSpeedMps = this.velocity.y;

    this.aoaDeg =
      this.airspeedMps > 6
        ? Math.atan2(-this._localAirVel.y, Math.max(4, -this._localAirVel.z)) * RAD
        : 0;
    this.pitchDeg = Math.asin(Math.max(-1, Math.min(1, this._worldFwd.y))) * RAD;
    this.rollDeg = Math.asin(Math.max(-1, Math.min(1, this._worldRight.y))) * RAD;

    let hdg = (Math.atan2(this._worldFwd.x, -this._worldFwd.z) * RAD + 360) % 360;
    if (hdg === 0) hdg = 360;
    this.headingDeg = hdg;

    this.stallWarning = !this.onGround && (this.aoaDeg > 13.5 || (this.airspeedMps < 57 && this.altitudeAglM > 8));
    this.sinkRateWarning = !this.onGround && this.altitudeAglM < 90 && this.verticalSpeedMps * MPS_TO_FPM < -900;
  }

  getHudSnapshot() {
    return {
      iasKts: Math.round(this.airspeedMps * MPS_TO_KTS),
      gsKts: Math.round(this.groundSpeedMps * MPS_TO_KTS),
      altAglFt: Math.round(this.altitudeAglM * M_TO_FT),
      vsFpm: Math.round(this.verticalSpeedMps * MPS_TO_FPM),
      hdgDeg: Math.round(this.headingDeg),
      thrPct: Math.round(this.throttle * 100),
      engineN1: Math.round(this.engineN1),
      flapsDeg: FLAP_DETENTS[this.flapIndex],
      gearDown: this.gearDown,
      gearExtension: this.gearExtension,
      spoilersDeployed: this.spoilersDeployed > 0.3,
      spoilersArmed: this.spoilersArmed,
      brakesOn: this.brakesInput > 0.1,
      reverseActive: this.reverseActive,
      windName: this.windPreset.name,
      windKts: this.windPreset.speedKts,
      trimPct: Math.round(this.pitchTrim * 100),
      gLoad: Number(this.gLoad.toFixed(2)),
      onGround: this.onGround,
      onRunway: this.onRunway,
      stallWarning: this.stallWarning,
      sinkRateWarning: this.sinkRateWarning,
      gearWarning: !this.onGround && !this.gearDown && this.altitudeAglM < 120,
      goAroundActive: this.goAroundActive,
      isWetRunway: this.isWetRunway,
      hasTouchedDown: this.hasTouchedDown,
      touchdownRecord: this.touchdownRecord,
      rolloutComplete: this.rolloutComplete,
      crashed: this.crashed,
      pitchDeg: this.pitchDeg,
      rollDeg: this.rollDeg,
      distToThresholdM: Math.round(this.position.z - RUNWAY.startZ)
    };
  }
}
