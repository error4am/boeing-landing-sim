import * as THREE from 'three';
import { PILOT_EYE_OFFSET } from '../cockpit/F16Cockpit.js';

export const COCKPIT_CAMERA_PITCH_DEG = -8.5;

/**
 * First-person pilot eye-level camera pose generator with free mouse head-look,
 * FOV zoom, and subtle G-load head inertia.
 */
export class CockpitCamera {
  constructor() {
    this.defaultFov = 74;
    this.targetFov = 74;
    this.fov = 74;
    this.near = 0.05;

    this.targetHeadYaw = 0;
    this.targetHeadPitch = 0;
    this.headYaw = 0;
    this.headPitch = 0;

    this._basePitchRad = THREE.MathUtils.degToRad(COCKPIT_CAMERA_PITCH_DEG);
    this._headEuler = new THREE.Euler(this._basePitchRad, 0, 0, 'YXZ');
    this._headQuat = new THREE.Quaternion();
    this._localEye = new THREE.Vector3();
    this._headVerticalOffset = 0;
  }

  addLookDelta(dx, dy) {
    if (!dx && !dy) return;
    this.targetHeadYaw = THREE.MathUtils.clamp(
      this.targetHeadYaw - dx * 0.0045,
      -2.18,
      2.18
    );
    this.targetHeadPitch = THREE.MathUtils.clamp(
      this.targetHeadPitch - dy * 0.0045,
      -0.78,
      1.15
    );
  }

  adjustZoom(delta) {
    if (!delta) return;
    this.targetFov = THREE.MathUtils.clamp(this.targetFov + delta * 1.4, 46, 86);
  }

  recenter() {
    this.targetHeadYaw = 0;
    this.targetHeadPitch = 0;
    this.targetFov = this.defaultFov;
  }

  snapTo(physics, outPos, outQuat) {
    this._headVerticalOffset = 0;
    this.headYaw = this.targetHeadYaw;
    this.headPitch = this.targetHeadPitch;
    this.fov = this.targetFov;

    this._localEye.copy(PILOT_EYE_OFFSET).applyQuaternion(physics.quaternion);
    outPos.copy(physics.position).add(this._localEye);

    this._headEuler.set(this._basePitchRad + this.headPitch, this.headYaw, 0, 'YXZ');
    this._headQuat.setFromEuler(this._headEuler);
    outQuat.copy(physics.quaternion).multiply(this._headQuat);
  }

  computePose(dt, physics, outPos, outQuat) {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const targetHeadDy = THREE.MathUtils.clamp(-(physics.gForce - 1.0) * 0.0055, -0.025, 0.015);
    this._headVerticalOffset +=
      (targetHeadDy - this._headVerticalOffset) * (1 - Math.exp(-safeDt * 8));

    const lookSmooth = 1 - Math.exp(-safeDt * 12);
    this.headYaw += (this.targetHeadYaw - this.headYaw) * lookSmooth;
    this.headPitch += (this.targetHeadPitch - this.headPitch) * lookSmooth;
    this.fov += (this.targetFov - this.fov) * lookSmooth;

    this._localEye
      .set(
        PILOT_EYE_OFFSET.x,
        PILOT_EYE_OFFSET.y + this._headVerticalOffset,
        PILOT_EYE_OFFSET.z
      )
      .applyQuaternion(physics.quaternion);

    outPos.copy(physics.position).add(this._localEye);

    this._headEuler.set(this._basePitchRad + this.headPitch, this.headYaw, 0, 'YXZ');
    this._headQuat.setFromEuler(this._headEuler);
    outQuat.copy(physics.quaternion).multiply(this._headQuat);
  }
}
