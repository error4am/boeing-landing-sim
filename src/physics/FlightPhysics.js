import * as THREE from 'three';
import { AIRBASES } from '../avionics/NavSystem.js';

const MPS_TO_KNOTS = 1.94384449;
const KNOTS_TO_MPS = 1 / MPS_TO_KNOTS;
const METERS_TO_FEET = 3.2808399;
const MPS_TO_FPM = 196.850394;
const KG_TO_LBS = 2.2046226;

const ALPHA_WARN_DEG = 14;
const ALPHA_STALL_DEG = 19;
const STALL_WARN_SPEED_MPS = 64;
const STALL_SPEED_MPS = 54;

export const WIND_PRESETS = [
  { name: 'CALM', speedKts: 0, fromDeg: 360, gustKts: 0 },
  { name: 'BREEZE', speedKts: 8, fromDeg: 300, gustKts: 1.5 },
  { name: 'CROSSWIND', speedKts: 16, fromDeg: 270, gustKts: 3.5 },
  { name: 'GUSTY', speedKts: 22, fromDeg: 250, gustKts: 6.0 }
];

/**
 * Pure Three.js 6-DoF aerodynamic & FLCS rigid-body simulation for the F-16C.
 *
 * Frame conventions:
 * - Local Forward = (0, 0, -1) -> World Heading 000 deg
 * - Local Right   = (1, 0,  0) -> World Heading 090 deg
 * - Local Up      = (0, 1,  0) -> Altitude +Y
 */
export class FlightPhysics {
  constructor({ gearHeight = 1.65, getGroundHeight = () => 0 } = {}) {
    this.gearHeight = gearHeight;
    this.getGroundHeight = getGroundHeight;

    // F-16C mass & aerodynamic constants
    this.emptyMass = 8825; // kg
    this.maxFuelKg = 3175; // kg (~7000 lbs internal)
    this.fuelKg = this.maxFuelKg;
    this.mass = this.emptyMass + this.fuelKg;
    this.gravity = 9.81; // m/s^2
    this.wingArea = 27.87; // m^2
    this.maxThrust = 129000; // N (afterburner)
    this.seaLevelDensity = 1.225; // kg/m^3

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.angularVelocity = new THREE.Vector3(); // local (pitch X, yaw Y, roll Z)

    this.targetThrottle = 0;
    this.engineThrottle = 0;
    this.engineRunning = true;
    this.engineCoreState = 1;
    this.abAllowed = true;
    this.parkingBrake = false;
    this.wheelBrakes = false;
    this.engineRpmPercent = 62;
    this.afterburnerRatio = 0;
    this.thrustKn = 0;

    this.gearTarget = 1;
    this.gearDeploy = 1;
    this.gearCompression = 0.45;
    this.airbrakeTarget = 0;
    this.airbrakeDeploy = 0;

    this.pitchTrim = 0;
    this.lefDeg = 0;
    this.tefDeg = 20;
    this.qnhInHg = 29.92;
    this.windIndex = 1; // BREEZE default
    this._simTime = 0;

    this.onGround = true;
    this.hasBeenAirborne = false;
    this.justTouchedDown = false;
    this.lastTouchdownFpm = 0;
    this.lastTouchdownGrade = 'NONE';
    this.lastTouchdownAirport = 'NONE';
    this.lastTouchdownKts = 0;
    this.lastTouchdownOffCenterM = 0;
    this.isStalling = false;
    this.stallWarning = false;
    this.stallIntensity = 0;
    this.aoaDeg = 0;
    this.airspeedMps = 0;
    this.tasMps = 0;
    this.mach = 0;
    this.altitudeAGL = 0;
    this.altitudeMSL = 0;
    this.gForce = 1.0;
    this.maxG = 1.0;
    this.minG = 1.0;
    this.fpvPitchDeg = 0;
    this.fpvYawDeg = 0;

    // Scratch objects to avoid per-frame allocations
    this._invQuat = new THREE.Quaternion();
    this._deltaQuat = new THREE.Quaternion();
    this._deltaEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._vLocal = new THREE.Vector3();
    this._windVec = new THREE.Vector3();
    this._airVelocity = new THREE.Vector3();
    this._localForward = new THREE.Vector3();
    this._localRight = new THREE.Vector3();
    this._localUp = new THREE.Vector3();
    this._velDir = new THREE.Vector3();
    this._liftDir = new THREE.Vector3();
    this._force = new THREE.Vector3();
    this._nonGravForce = new THREE.Vector3();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');

    this.reset();
  }

  reset() {
    const groundY = this.getGroundHeight(0, 0);
    this.position.set(0, groundY + this.gearHeight, 0);
    this.velocity.set(0, 0, 0);
    this.quaternion.identity();
    this.angularVelocity.set(0, 0, 0);

    this.fuelKg = this.maxFuelKg;
    this.mass = this.emptyMass + this.fuelKg;

    this.targetThrottle = 0;
    this.engineThrottle = 0;
    this.engineRunning = true;
    this.engineCoreState = 1;
    this.abAllowed = true;
    this.parkingBrake = false;
    this.wheelBrakes = false;
    this.engineRpmPercent = 62;
    this.afterburnerRatio = 0;
    this.thrustKn = 0;

    this.gearTarget = 1;
    this.gearDeploy = 1;
    this.gearCompression = 0.45;
    this.airbrakeTarget = 0;
    this.airbrakeDeploy = 0;

    this.pitchTrim = 0;
    this.lefDeg = 0;
    this.tefDeg = 20;
    this._simTime = 0;

    this.onGround = true;
    this.hasBeenAirborne = false;
    this.justTouchedDown = false;
    this.lastTouchdownFpm = 0;
    this.lastTouchdownGrade = 'NONE';
    this.lastTouchdownAirport = 'NONE';
    this.lastTouchdownKts = 0;
    this.lastTouchdownOffCenterM = 0;
    this.isStalling = false;
    this.stallWarning = false;
    this.stallIntensity = 0;
    this.aoaDeg = 0;
    this.airspeedMps = 0;
    this.tasMps = 0;
    this.mach = 0;
    this.altitudeAGL = 0;
    this.altitudeMSL = 0;
    this.gForce = 1.0;
    this.maxG = 1.0;
    this.minG = 1.0;
    this.fpvPitchDeg = 0;
    this.fpvYawDeg = 0;
  }

  teleportAirborne(altMeters = 1400, speedMps = 145) {
    this.position.set(0, altMeters + 0.95, 0);
    this.velocity.set(0, 0, -speedMps);
    this.quaternion.identity();
    this.angularVelocity.set(0, 0, 0);

    this.fuelKg = this.maxFuelKg;
    this.mass = this.emptyMass + this.fuelKg;

    this.targetThrottle = 0.72;
    this.engineThrottle = 0.72;
    this.engineRunning = true;
    this.engineCoreState = 1;
    this.abAllowed = true;
    this.parkingBrake = false;
    this.wheelBrakes = false;
    this.engineRpmPercent = 96;
    this.afterburnerRatio = 0;

    this.gearTarget = 0;
    this.gearDeploy = 0;
    this.gearCompression = 0;
    this.airbrakeTarget = 0;
    this.airbrakeDeploy = 0;

    this.pitchTrim = 0;
    this.lefDeg = 0;
    this.tefDeg = 0;

    this.onGround = false;
    this.hasBeenAirborne = true;
    this.justTouchedDown = false;
    this.isStalling = false;
    this.stallWarning = false;
    this.stallIntensity = 0;
    this.aoaDeg = 0;
    this.airspeedMps = speedMps;
    this.tasMps = speedMps;
    this.altitudeAGL = altMeters;
    this.altitudeMSL = altMeters;
    this.gForce = 1.0;
    this.fpvPitchDeg = 0;
    this.fpvYawDeg = 0;
  }

  toggleGear() {
    if (this.onGround && this.gearTarget === 1) {
      return false;
    }
    this.gearTarget = this.gearTarget > 0.5 ? 0 : 1;
    return true;
  }

  toggleAirbrake() {
    this.airbrakeTarget = this.airbrakeTarget > 0.5 ? 0 : 1;
    return true;
  }

  toggleEngine() {
    if (!this.engineRunning && this.fuelKg <= 0) {
      return false;
    }
    this.engineRunning = !this.engineRunning;
    return this.engineRunning;
  }

  toggleAfterburnerGate() {
    this.abAllowed = !this.abAllowed;
    return this.abAllowed;
  }

  toggleParkingBrake() {
    this.parkingBrake = !this.parkingBrake;
    return this.parkingBrake;
  }

  cycleWindPreset() {
    this.windIndex = (this.windIndex + 1) % WIND_PRESETS.length;
    return this.getWindInfo();
  }

  getWindInfo() {
    const preset = WIND_PRESETS[this.windIndex];
    const fromRad = THREE.MathUtils.degToRad(preset.fromDeg);
    // Wind blowing FROM fromDeg moves air toward opposite direction:
    // North (000) -> moves toward +Z (South); East (090) -> moves toward -X (West)
    const speedMps = preset.speedKts * KNOTS_TO_MPS;
    const vx = -Math.sin(fromRad) * speedMps;
    const vz = Math.cos(fromRad) * speedMps;
    return {
      ...preset,
      windVecX: vx,
      windVecZ: vz
    };
  }

  adjustPitchTrim(delta) {
    if (!delta) return;
    this.pitchTrim = THREE.MathUtils.clamp(this.pitchTrim + delta, -0.25, 0.25);
  }

  adjustQnh(delta) {
    if (!delta) return;
    this.qnhInHg = THREE.MathUtils.clamp(this.qnhInHg + delta, 28.5, 31.0);
  }

  resetPeakG() {
    this.maxG = this.gForce;
    this.minG = this.gForce;
  }

  consumeTouchdown() {
    const td = this.justTouchedDown;
    this.justTouchedDown = false;
    return td;
  }

  _getRunwayAt(x, z) {
    for (let i = 0; i < AIRBASES.length; i++) {
      const ab = AIRBASES[i];
      const lx = x - ab.originX;
      const lz = z - ab.originZ;
      if (Math.abs(lx) <= 24 && lz <= 105 && lz >= -2305) {
        return ab;
      }
    }
    return null;
  }

  _isOnAnyRunway(x, z) {
    return Boolean(this._getRunwayAt(x, z));
  }

  _moveToward(current, target, rate, dt) {
    if (current < target) return Math.min(target, current + rate * dt);
    if (current > target) return Math.max(target, current - rate * dt);
    return current;
  }

  update(dt, controls) {
    const clampedDt = Math.min(Math.max(dt, 0), 0.05);
    if (clampedDt === 0) return;

    const wasOnGround = this.onGround;
    const preVy = this.velocity.y;
    const preGroundY = this.getGroundHeight(this.position.x, this.position.z);
    const subSteps = 2;
    const subDt = clampedDt / subSteps;

    this.targetThrottle = THREE.MathUtils.clamp(controls.throttle ?? 0, 0, 1);
    this.wheelBrakes = Boolean(controls.wheelBrake);
    if (controls.pitchTrimDelta) {
      this.adjustPitchTrim(controls.pitchTrimDelta);
    }

    for (let s = 0; s < subSteps; s++) {
      this._step(subDt, controls);
    }

    if (!wasOnGround && this.onGround) {
      const postGroundY = this.getGroundHeight(this.position.x, this.position.z);
      const groundSlopeVy = (postGroundY - preGroundY) / clampedDt;
      const closureMps = Math.max(0, groundSlopeVy - preVy);
      if (this.hasBeenAirborne || closureMps > 0.2) {
        const fpm = Math.abs(closureMps * MPS_TO_FPM);
        const landedAb = this._getRunwayAt(this.position.x, this.position.z);
        this.lastTouchdownFpm = Math.round(fpm);
        this.lastTouchdownKts = Math.round(this.airspeedMps * MPS_TO_KNOTS);
        this.lastTouchdownAirport = landedAb ? landedAb.id : 'OFF-FIELD';
        this.lastTouchdownOffCenterM = landedAb ? this.position.x - landedAb.originX : 0;

        if (this.gearDeploy < 0.6) {
          this.lastTouchdownGrade = 'GEAR UP';
        } else if (!landedAb) {
          this.lastTouchdownGrade = 'OFF-RWY';
        } else {
          this.lastTouchdownGrade =
            fpm < 180 ? 'BUTTER' : fpm < 380 ? 'GOOD' : fpm < 600 ? 'FIRM' : 'HARD';
        }

        this.gearCompression = THREE.MathUtils.clamp(0.45 + closureMps * 0.12, 0.45, 1.0);
        if (closureMps > 0.35) {
          this.justTouchedDown = true;
        }
      }
    }
  }

  _step(dt, controls) {
    this._simTime += dt;

    // Gear (~2.4 s transit) & Airbrake (~1.2 s transit) actuation
    this.gearDeploy = this._moveToward(this.gearDeploy, this.gearTarget, 0.42, dt);
    this.airbrakeDeploy = this._moveToward(this.airbrakeDeploy, this.airbrakeTarget, 0.85, dt);

    // Fuel exhaustion check
    if (this.fuelKg <= 0) {
      this.fuelKg = 0;
      this.engineRunning = false;
    }

    // Engine core startup / shutdown spool
    this.engineCoreState = this._moveToward(
      this.engineCoreState,
      this.engineRunning ? 1 : 0,
      this.engineRunning ? 0.45 : 0.38,
      dt
    );

    const commandedThrottle = !this.engineRunning
      ? 0
      : this.abAllowed
        ? this.targetThrottle
        : Math.min(this.targetThrottle, 0.8);

    const inAB = this.engineThrottle > 0.8 || commandedThrottle > 0.8;
    const spoolRate =
      commandedThrottle > this.engineThrottle
        ? inAB
          ? 2.4
          : 1.15
        : inAB
          ? 2.4
          : 1.6;
    this.engineThrottle +=
      (commandedThrottle - this.engineThrottle) * (1 - Math.exp(-dt * spoolRate));

    // Dry military power (0..0.80) and afterburner (0.80..1.0)
    let normalizedThrust;
    if (this.engineThrottle <= 0.8) {
      const dryFrac = this.engineThrottle / 0.8;
      this.engineRpmPercent = this.engineCoreState * (62 + dryFrac * 38);
      this.afterburnerRatio = 0;
      normalizedThrust = 0.04 + dryFrac * 0.56;
    } else {
      const abFrac = (this.engineThrottle - 0.8) / 0.2;
      this.engineRpmPercent = this.engineCoreState * (100 + abFrac * 5);
      this.afterburnerRatio = this.engineCoreState > 0.95 ? abFrac : 0;
      normalizedThrust = 0.6 + abFrac * 0.4;
    }

    if (this.engineCoreState < 1) {
      const coreFactor = Math.max(0, (this.engineCoreState - 0.75) / 0.25);
      normalizedThrust *= coreFactor;
    }

    // Fuel consumption (0.18 kg/s idle -> 1.15 kg/s MIL -> 4.8 kg/s full AB)
    if (this.engineRunning && this.engineCoreState > 0.2) {
      const dryBurn = 0.18 + Math.min(this.engineThrottle / 0.8, 1) * 0.97;
      const abBurn = this.afterburnerRatio * 3.65;
      this.fuelKg = Math.max(0, this.fuelKg - (dryBurn + abBurn) * dt);
    }
    this.mass = this.emptyMass + this.fuelKg;

    const groundY = this.getGroundHeight(this.position.x, this.position.z);
    const effectiveGearHeight = THREE.MathUtils.lerp(0.95, this.gearHeight, this.gearDeploy);
    const altMSL = Math.max(0, this.position.y - effectiveGearHeight);
    this.altitudeMSL = altMSL;
    this.altitudeAGL = Math.max(0, this.position.y - effectiveGearHeight - groundY);

    // Atmospheric density & speed of sound falloff
    const rho = this.seaLevelDensity * Math.exp(-altMSL / 8500);
    const densityRatio = rho / this.seaLevelDensity;
    const speedOfSound = Math.max(295, 340.3 - 0.004 * altMSL);

    // Wind vector (altitude shear + subtle airborne turbulence)
    const windPreset = WIND_PRESETS[this.windIndex];
    const fromRad = THREE.MathUtils.degToRad(windPreset.fromDeg);
    const altShear = 1 + THREE.MathUtils.clamp(this.altitudeAGL / 3000, 0, 0.35);
    const gustWave =
      !this.onGround && windPreset.gustKts > 0
        ? Math.sin(this._simTime * 1.1) * 0.6 + Math.cos(this._simTime * 2.7) * 0.4
        : 0;
    const windMps = Math.max(
      0,
      (windPreset.speedKts * altShear + gustWave * windPreset.gustKts) * KNOTS_TO_MPS
    );
    const turbY =
      !this.onGround && windPreset.gustKts > 0
        ? Math.sin(this._simTime * 2.1) * windPreset.gustKts * KNOTS_TO_MPS * 0.28
        : 0;
    this._windVec.set(-Math.sin(fromRad) * windMps, turbY, Math.cos(fromRad) * windMps);

    // Air-relative velocity = ground velocity - wind velocity
    this._airVelocity.copy(this.velocity).sub(this._windVec);

    // Aircraft basis vectors in world space
    this._localForward.set(0, 0, -1).applyQuaternion(this.quaternion).normalize();
    this._localRight.set(1, 0, 0).applyQuaternion(this.quaternion).normalize();
    this._localUp.set(0, 1, 0).applyQuaternion(this.quaternion).normalize();

    // Transform air-relative velocity into aircraft local coordinates
    this._invQuat.copy(this.quaternion).invert();
    this._vLocal.copy(this._airVelocity).applyQuaternion(this._invQuat);

    const vForward = -this._vLocal.z;
    const vUp = this._vLocal.y;
    const vRight = this._vLocal.x;

    const tas = this._airVelocity.length();
    this.tasMps = tas;
    // Indicated Airspeed (equivalent airspeed) scales with sqrt(densityRatio)
    this.airspeedMps = tas * Math.sqrt(densityRatio);
    this.mach = tas / speedOfSound;
    const q = 0.5 * rho * tas * tas;

    // Angle of Attack (rad), Sideslip (rad), and Flight Path angles (deg)
    const alpha = tas > 5 ? Math.atan2(-vUp, Math.max(vForward, 1.0)) : 0;
    const beta = tas > 5 ? Math.atan2(vRight, Math.max(Math.abs(vForward), 1.0)) : 0;
    const alphaDeg = THREE.MathUtils.radToDeg(alpha);
    this.aoaDeg = alphaDeg;

    if (!this.onGround && tas > 5) {
      this.fpvPitchDeg = THREE.MathUtils.radToDeg(Math.atan2(vUp, Math.max(vForward, 1.0)));
      this.fpvYawDeg = THREE.MathUtils.radToDeg(Math.atan2(vRight, Math.max(vForward, 1.0)));
    } else {
      this.fpvPitchDeg = 0;
      this.fpvYawDeg = 0;
    }

    // Automatic Leading-Edge Flaps (scheduled by AoA and Mach)
    const targetLef = !this.onGround
      ? THREE.MathUtils.clamp(alphaDeg * 1.15 - this.mach * 8, 0, 25)
      : 0;
    this.lefDeg += (targetLef - this.lefDeg) * (1 - Math.exp(-dt * 6));
    // Landing trailing-edge flaperons tied to gear deployment (0..20 deg)
    this.tefDeg = this.gearDeploy * 20;

    const absAlphaDeg = Math.abs(alphaDeg);

    // Stall evaluation (using EAS / IAS equivalent speed)
    if (!this.onGround) {
      const highAlphaStall = absAlphaDeg > ALPHA_STALL_DEG;
      const lowSpeedStall = this.airspeedMps < STALL_SPEED_MPS;
      this.isStalling = highAlphaStall || lowSpeedStall;

      const highAlphaWarn = absAlphaDeg > ALPHA_WARN_DEG;
      const lowSpeedWarn = this.airspeedMps < STALL_WARN_SPEED_MPS;
      this.stallWarning = !this.isStalling && (highAlphaWarn || lowSpeedWarn);

      let targetIntensity = 0;
      if (highAlphaStall) {
        targetIntensity = THREE.MathUtils.clamp((absAlphaDeg - ALPHA_STALL_DEG) / 14, 0.25, 1.0);
      } else if (lowSpeedStall) {
        targetIntensity = THREE.MathUtils.clamp((STALL_SPEED_MPS - this.airspeedMps) / 22, 0.25, 1.0);
      }
      this.stallIntensity += (targetIntensity - this.stallIntensity) * (1 - Math.exp(-dt * 5.5));
    } else {
      this.isStalling = false;
      this.stallWarning = false;
      this.stallIntensity = 0;
    }

    // Lift coefficient (CL) with LEF maneuver boost & smooth pre/post-stall curve
    const signAlpha = alpha >= 0 ? 1 : -1;
    let cl;
    if (absAlphaDeg <= 16) {
      cl = 0.14 + 4.55 * alpha;
    } else if (absAlphaDeg <= ALPHA_STALL_DEG) {
      const rollOff = (absAlphaDeg - 16) / (ALPHA_STALL_DEG - 16);
      const linearCl = 0.14 + 4.55 * alpha;
      const peakCl = signAlpha * (0.14 + 4.55 * THREE.MathUtils.degToRad(17.5));
      cl = THREE.MathUtils.lerp(linearCl, peakCl, rollOff * 0.65);
    } else {
      const stallFactor = THREE.MathUtils.clamp((absAlphaDeg - ALPHA_STALL_DEG) / 12, 0, 1);
      const peakCl = 0.14 + 4.55 * THREE.MathUtils.degToRad(17.5);
      const postStallCl = 0.44 * Math.sin(2 * Math.abs(alpha));
      cl = signAlpha * THREE.MathUtils.lerp(peakCl * 0.85, postStallCl, stallFactor);
    }
    cl *= 1 + 0.08 * (this.lefDeg / 25);
    // Landing trailing-edge flaperon lift increment (attenuated post-stall)
    const flapStallAtten = 1 - 0.65 * this.stallIntensity;
    cl += 0.24 * this.gearDeploy * flapStallAtten;

    // Ground effect below 12 m AGL
    const groundEffect = !this.onGround && this.altitudeAGL < 12 ? 1 - this.altitudeAGL / 12 : 0;
    cl *= 1 + 0.1 * groundEffect;

    // Drag coefficient
    const cd0 = 0.0185;
    const cdGear = 0.042 * this.gearDeploy;
    const cdFlap = 0.014 * this.gearDeploy;
    const cdAirbrake = 0.095 * this.airbrakeDeploy;
    const cdi = ((cl * cl) / (Math.PI * 3.2 * 0.8)) * (1 - 0.18 * groundEffect);
    const stallDrag = this.stallIntensity * 0.55;
    const transonicExcess = Math.max(0, this.mach - 0.85) / 0.45;
    const waveDrag = 0.048 * transonicExcess * transonicExcess;
    const cd = cd0 + cdGear + cdFlap + cdAirbrake + cdi + stallDrag + waveDrag;

    // Non-gravitational forces
    this._nonGravForce.set(0, 0, 0);

    const thrustMag = this.maxThrust * normalizedThrust * Math.pow(densityRatio, 0.72);
    this.thrustKn = thrustMag / 1000;
    this._nonGravForce.addScaledVector(this._localForward, thrustMag);

    if (tas > 0.2) {
      this._velDir.copy(this._airVelocity).divideScalar(tas);

      this._liftDir.crossVectors(this._localRight, this._velDir);
      if (this._liftDir.lengthSq() > 1e-6) {
        this._liftDir.normalize();
      } else {
        this._liftDir.copy(this._localUp);
      }

      const liftMag = q * this.wingArea * cl;
      const dragMag = q * this.wingArea * cd;
      const sideMag = -q * this.wingArea * 0.75 * beta;

      this._nonGravForce.addScaledVector(this._liftDir, liftMag);
      this._nonGravForce.addScaledVector(this._velDir, -dragMag);
      this._nonGravForce.addScaledVector(this._localRight, sideMag);
    }

    this._force.set(0, -this.mass * this.gravity, 0).add(this._nonGravForce);

    // Ground contact & liftoff check
    const pitchInput = THREE.MathUtils.clamp(controls.pitch ?? 0, -1, 1);
    const minCenterY = groundY + effectiveGearHeight;
    const touchingGround =
      this.position.y <= minCenterY + 0.02 && (this.velocity.y <= 0.1 || this.onGround);

    if (touchingGround) {
      if (
        this._force.y > 0 &&
        this.airspeedMps > 55 &&
        vForward > 50 &&
        this.gearDeploy > 0.5 &&
        (this.engineThrottle > 0.45 || pitchInput > 0.25)
      ) {
        this.onGround = false;
      } else {
        this.onGround = true;
      }
    } else {
      this.onGround = false;
    }

    if (!this.onGround && this.altitudeAGL > 15) {
      this.hasBeenAirborne = true;
    } else if (this.onGround && this.velocity.length() * MPS_TO_KNOTS < 4) {
      this.hasBeenAirborne = false;
    }

    if (this.onGround) {
      this.position.y = minCenterY;
      if (this.velocity.y < 0) this.velocity.y = 0;
      if (this._force.y < 0) {
        this._nonGravForce.y += -this._force.y;
        this._force.y = 0;
      }

      // Smooth oleo suspension compression when bearing weight on runway
      const targetComp = THREE.MathUtils.clamp(0.45 * (1 - q / 14000), 0.1, 0.9);
      this.gearCompression += (targetComp - this.gearCompression) * (1 - Math.exp(-dt * 8));

      // Ground rolling resistance, wheel brakes (Space), parking brake (P), or belly scrape
      const onRunway = this._isOnAnyRunway(this.position.x, this.position.z);
      const rollingCoeff = this.gearDeploy < 0.6 ? 0.45 : onRunway ? 0.015 : 0.085;
      const brakeCoeff = this.parkingBrake
        ? 0.95
        : this.wheelBrakes
          ? 0.72
          : this.targetThrottle < 0.02
            ? 0.28
            : 0;
      const normalForce = this.mass * this.gravity;
      const groundDragMag = normalForce * (rollingCoeff + brakeCoeff);

      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (horizSpeed > 0.05) {
        const dx = (this.velocity.x / horizSpeed) * groundDragMag;
        const dz = (this.velocity.z / horizSpeed) * groundDragMag;
        this._force.x -= dx;
        this._force.z -= dz;
        this._nonGravForce.x -= dx;
        this._nonGravForce.z -= dz;
      } else if (thrustMag < groundDragMag) {
        this.velocity.x = 0;
        this.velocity.z = 0;
        this._force.x = 0;
        this._force.z = 0;
      }

      const yawInput = THREE.MathUtils.clamp(controls.yaw ?? 0, -1, 1);

      this._euler.setFromQuaternion(this.quaternion, 'YXZ');

      const groundForwardSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const steerRamp = THREE.MathUtils.clamp(groundForwardSpeed / 10, 0, 1);
      const highSpdScale = THREE.MathUtils.lerp(
        0.55,
        0.16,
        THREE.MathUtils.clamp((groundForwardSpeed - 20) / 45, 0, 1)
      );
      const yawRate = yawInput * highSpdScale * steerRamp;
      this._euler.y += yawRate * dt;

      const rotateAuth = THREE.MathUtils.clamp((vForward - 40) / 28, 0, 1);
      const targetPitch =
        !this.wheelBrakes && !this.parkingBrake && pitchInput > 0
          ? pitchInput * THREE.MathUtils.degToRad(12) * rotateAuth
          : 0;
      this._euler.x += (targetPitch - this._euler.x) * (1 - Math.exp(-dt * 4.0));
      this._euler.x = THREE.MathUtils.clamp(this._euler.x, 0, THREE.MathUtils.degToRad(12.5));
      this._euler.z += (0 - this._euler.z) * (1 - Math.exp(-dt * 10));

      this.quaternion.setFromEuler(this._euler);
      this.angularVelocity.set(0, 0, 0);

      // Lateral tire grip prevents sideways skidding on runway
      this._invQuat.copy(this.quaternion).invert();
      this._vLocal.copy(this.velocity).applyQuaternion(this._invQuat);
      this._vLocal.x *= Math.exp(-dt * 8.0);
      this.velocity.copy(this._vLocal).applyQuaternion(this.quaternion);
    } else {
      this.gearCompression += (0 - this.gearCompression) * (1 - Math.exp(-dt * 6));

      // Airspeed-dependent control authority
      const lowSpeedAuth = THREE.MathUtils.clamp(q / 12000, 0.1, 1.0);
      const highSpeedStiff = 1.0 - 0.32 * THREE.MathUtils.clamp((q - 24000) / 48000, 0, 1);
      const controlAuth = lowSpeedAuth * highSpeedStiff * (1 - 0.55 * this.stallIntensity);

      const rollInput = THREE.MathUtils.clamp(controls.roll ?? 0, -1, 1);
      const yawInput = THREE.MathUtils.clamp(controls.yaw ?? 0, -1, 1);

      // FLCS G-load & AoA limiter
      let gPitchLimit = 1.0;
      if (pitchInput > 0 && this.gForce > 6.5) {
        gPitchLimit = THREE.MathUtils.clamp(1 - (this.gForce - 6.5) / 2.5, 0.2, 1.0);
      } else if (pitchInput < 0 && this.gForce < -2.0) {
        gPitchLimit = THREE.MathUtils.clamp(1 - (-2.0 - this.gForce) / 1.5, 0.2, 1.0);
      }

      let flcsAoaLimit = 1.0;
      if (pitchInput > 0 && alphaDeg > 21) {
        flcsAoaLimit = THREE.MathUtils.clamp(1 - (alphaDeg - 21) / 4, 0.15, 1.0);
      }

      const pitchStallLimit = pitchInput > 0 ? 1 - 0.85 * this.stallIntensity : 1;
      const aeroStab = THREE.MathUtils.clamp(q / 5500, 0, 1);

      // F-16 FLCS 1G auto-trim when stick pitch is neutral (and manual trim offset)
      let flcsTrimRate = this.pitchTrim * 0.45 * aeroStab;
      if (Math.abs(pitchInput) < 0.02 && !this.isStalling && this.airspeedMps > 58) {
        const target1G = THREE.MathUtils.clamp(this._localUp.y, -0.5, 1.0);
        flcsTrimRate += THREE.MathUtils.clamp((target1G - this.gForce) * 0.16, -0.14, 0.14) * aeroStab;
      }

      const targetPitchRate =
        pitchInput * 0.58 * controlAuth * pitchStallLimit * gPitchLimit * flcsAoaLimit +
        flcsTrimRate;
      const targetRollRate = rollInput * 1.95 * controlAuth;
      const targetYawRate = yawInput * 0.42 * controlAuth;

      this.angularVelocity.x += (targetPitchRate - this.angularVelocity.x) * (1 - Math.exp(-dt * 3.6));
      this.angularVelocity.z += (targetRollRate - this.angularVelocity.z) * (1 - Math.exp(-dt * 5.2));
      this.angularVelocity.y += (targetYawRate - this.angularVelocity.y) * (1 - Math.exp(-dt * 3.4));

      // Natural aerodynamic weathervane stability
      const pitchStabWeight = Math.abs(pitchInput) < 0.02 ? 0.55 : 1.05;
      this.angularVelocity.x -= alpha * pitchStabWeight * aeroStab * dt;
      this.angularVelocity.y -= (beta * 1.65 + rollInput * 0.08) * aeroStab * dt;
      this.angularVelocity.z -= beta * 0.35 * aeroStab * dt;

      if (this.stallIntensity > 0.01) {
        this.angularVelocity.x -= this.stallIntensity * 1.35 * dt;
        const buffet = Math.sin(this.position.z * 0.17 + this.position.x * 0.13) * 0.45;
        this.angularVelocity.z += this.stallIntensity * buffet * dt;
      }

      this._deltaEuler.set(
        this.angularVelocity.x * dt,
        this.angularVelocity.y * dt,
        this.angularVelocity.z * dt,
        'YXZ'
      );
      this._deltaQuat.setFromEuler(this._deltaEuler);
      this.quaternion.multiply(this._deltaQuat).normalize();
    }

    // Update G-force along aircraft local +Y
    const rawG = this._nonGravForce.dot(this._localUp) / (this.mass * this.gravity);
    this.gForce += (rawG - this.gForce) * (1 - Math.exp(-dt * 12));
    if (this.gForce > this.maxG) this.maxG = this.gForce;
    if (this.gForce < this.minG) this.minG = this.gForce;

    // Integrate linear acceleration and position
    this.velocity.addScaledVector(this._force, dt / this.mass);
    this.position.addScaledVector(this.velocity, dt);

    // Final ground floor guard
    const postGroundY = this.getGroundHeight(this.position.x, this.position.z);
    if (this.position.y < postGroundY + effectiveGearHeight) {
      this.position.y = postGroundY + effectiveGearHeight;
      if (this.velocity.y < 0) {
        this.velocity.y = 0;
      }
      this.onGround = true;
    }
  }

  getTelemetry() {
    this._localForward.set(0, 0, -1).applyQuaternion(this.quaternion).normalize();
    const headingDeg =
      ((Math.atan2(this._localForward.x, -this._localForward.z) * 180) / Math.PI + 360) % 360;

    this._euler.setFromQuaternion(this.quaternion, 'YXZ');
    const pitchDeg = THREE.MathUtils.radToDeg(this._euler.x);
    const rollDeg = THREE.MathUtils.radToDeg(this._euler.z);

    const iasKnots = this.airspeedMps * MPS_TO_KNOTS;
    const tasKnots = this.tasMps * MPS_TO_KNOTS;
    const groundSpeedKnots = this.velocity.length() * MPS_TO_KNOTS;
    const altitudeFeet = Math.max(0, this.altitudeAGL * METERS_TO_FEET);
    const altitudeMSLFeet = Math.max(0, this.altitudeMSL * METERS_TO_FEET);
    const baroAltitudeFeet = Math.max(
      0,
      altitudeMSLFeet + (this.qnhInHg - 29.92) * 1000
    );
    const verticalSpeedFpm = this.velocity.y * MPS_TO_FPM;
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const groundTrackDeg =
      horizSpeed > 3
        ? ((Math.atan2(this.velocity.x, -this.velocity.z) * 180) / Math.PI + 360) % 360
        : headingDeg;

    const windInfo = this.getWindInfo();

    let status = 'LEVEL FLIGHT';
    let statusLevel = 'normal';

    if (this.onGround) {
      if (groundSpeedKnots > 5) {
        status = this.hasBeenAirborne && this.targetThrottle < 0.45 ? 'LANDING ROLL' : 'TAKEOFF ROLL';
      } else {
        status = 'ON GROUND';
      }
    } else if (this.isStalling) {
      status = 'STALL';
      statusLevel = 'danger';
    } else if (this.stallWarning) {
      status = 'STALL WARNING';
      statusLevel = 'warning';
    } else if (verticalSpeedFpm > 280) {
      status = 'CLIMBING';
    } else if (verticalSpeedFpm < -280) {
      status = 'DESCENDING';
    }

    return {
      airspeedKnots: iasKnots,
      iasKnots,
      tasKnots,
      groundSpeedKnots,
      airspeedMps: this.airspeedMps,
      mach: this.mach,
      altitudeFeet,
      altitudeMSLFeet,
      baroAltitudeFeet,
      qnhInHg: this.qnhInHg,
      altitudeMeters: this.altitudeAGL,
      headingDeg,
      groundTrackDeg,
      throttlePercent: Math.round(this.targetThrottle * 100),
      engineThrottlePercent: Math.round(this.engineThrottle * 100),
      engineRunning: this.engineRunning,
      abAllowed: this.abAllowed,
      parkingBrake: this.parkingBrake,
      wheelBrakes: this.wheelBrakes,
      engineRpmPercent: this.engineRpmPercent,
      afterburnerRatio: this.afterburnerRatio,
      thrustKn: this.thrustKn,
      fuelKg: this.fuelKg,
      fuelLbs: this.fuelKg * KG_TO_LBS,
      fuelPercent: (this.fuelKg / this.maxFuelKg) * 100,
      lefDeg: this.lefDeg,
      tefDeg: this.tefDeg,
      pitchTrim: this.pitchTrim,
      gearCompression: this.gearCompression,
      hasBeenAirborne: this.hasBeenAirborne,
      verticalSpeedFpm,
      aoaDeg: this.aoaDeg,
      pitchDeg,
      rollDeg,
      gForce: this.gForce,
      maxG: this.maxG,
      minG: this.minG,
      gearDeploy: this.gearDeploy,
      gearTarget: this.gearTarget,
      airbrakeDeploy: this.airbrakeDeploy,
      airbrakeTarget: this.airbrakeTarget,
      fpvPitchDeg: this.fpvPitchDeg,
      fpvYawDeg: this.fpvYawDeg,
      windSpeedKts: windInfo.speedKts,
      windFromDeg: windInfo.fromDeg,
      windName: windInfo.name,
      windVecX: windInfo.windVecX,
      windVecZ: windInfo.windVecZ,
      lastTouchdownFpm: this.lastTouchdownFpm,
      lastTouchdownGrade: this.lastTouchdownGrade,
      lastTouchdownAirport: this.lastTouchdownAirport,
      lastTouchdownKts: this.lastTouchdownKts,
      lastTouchdownOffCenterM: this.lastTouchdownOffCenterM,
      status,
      statusLevel,
      onGround: this.onGround,
      isStalling: this.isStalling,
      stallWarning: this.stallWarning
    };
  }
}
