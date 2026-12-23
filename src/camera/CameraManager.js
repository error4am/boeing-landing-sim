import * as THREE from 'three';
import { FollowCamera } from './FollowCamera.js';
import { CockpitCamera } from './CockpitCamera.js';

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

/**
 * Coordinates smooth transitions between the third-person FollowCamera
 * and the first-person CockpitCamera while keeping a single active PerspectiveCamera.
 */
export class CameraManager {
  constructor(aspect = 16 / 9, { onCockpitVisibilityChange = null } = {}) {
    this.followCamera = new FollowCamera(aspect);
    this.cockpitCamera = new CockpitCamera();
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.5, 1600000);

    this.mode = 'external'; // 'external' | 'cockpit'
    this.transitionT = 0; // 0 = external, 1 = cockpit
    this.transitionDuration = 0.38;
    this._cockpitInteriorVisible = false;
    this._onCockpitVisibilityChange = onCockpitVisibilityChange;

    this._cockpitPos = new THREE.Vector3();
    this._cockpitQuat = new THREE.Quaternion();
    this._invAircraftQuat = new THREE.Quaternion();
    this._camForwardLocal = new THREE.Vector3();
  }

  toggleMode() {
    this.mode = this.mode === 'external' ? 'cockpit' : 'external';
  }

  getMode() {
    return this.mode;
  }

  isCockpitView() {
    return this.mode === 'cockpit';
  }

  isExternalOrbiting() {
    return !this.isCockpitView() && this.followCamera.isOrbiting();
  }

  addLookDelta(dx, dy) {
    if (!dx && !dy) return;
    if (this.mode === 'cockpit') {
      this.cockpitCamera.addLookDelta(dx, dy);
    } else {
      this.followCamera.addLookDelta(dx, dy);
    }
  }

  adjustDistance(delta) {
    if (!delta) return;
    if (this.mode === 'external') {
      this.followCamera.adjustDistance(delta);
    } else {
      this.cockpitCamera.adjustZoom(delta);
    }
  }

  recenter() {
    this.followCamera.recenter();
    this.cockpitCamera.recenter();
  }

  getDistance() {
    return this.followCamera.getDistance();
  }

  getFov() {
    return this.camera.fov;
  }

  getLookOffsetDeg(physics) {
    this._invAircraftQuat.copy(physics.quaternion).invert();
    this._camForwardLocal
      .set(0, 0, -1)
      .applyQuaternion(this.camera.quaternion)
      .applyQuaternion(this._invAircraftQuat)
      .normalize();

    return {
      pitchOffsetDeg: THREE.MathUtils.radToDeg(
        Math.atan2(this._camForwardLocal.y, -this._camForwardLocal.z)
      ),
      yawOffsetDeg: THREE.MathUtils.radToDeg(
        Math.atan2(this._camForwardLocal.x, -this._camForwardLocal.z)
      )
    };
  }

  getPitchOffsetDeg(physics) {
    return this.getLookOffsetDeg(physics).pitchOffsetDeg;
  }

  _syncInteriorVisibility(t) {
    const shouldShow = t > 0.65;
    if (shouldShow !== this._cockpitInteriorVisible) {
      this._cockpitInteriorVisible = shouldShow;
      if (this._onCockpitVisibilityChange) {
        this._onCockpitVisibilityChange(shouldShow);
      }
    }
  }

  snapTo(physics) {
    this.followCamera.snapTo(physics);
    this.cockpitCamera.snapTo(physics, this._cockpitPos, this._cockpitQuat);

    this.transitionT = this.mode === 'cockpit' ? 1 : 0;
    this._syncInteriorVisibility(this.transitionT);

    if (this.mode === 'cockpit') {
      this.camera.position.copy(this._cockpitPos);
      this.camera.quaternion.copy(this._cockpitQuat);
      this.camera.fov = this.cockpitCamera.fov;
      this.camera.near = this.cockpitCamera.near;
    } else {
      this.camera.position.copy(this.followCamera.camera.position);
      this.camera.quaternion.copy(this.followCamera.camera.quaternion);
      this.camera.fov = this.followCamera.camera.fov;
      this.camera.near = this.followCamera.camera.near;
    }
    this.camera.updateProjectionMatrix();
  }

  update(dt, physics, getGroundHeight) {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const targetT = this.mode === 'cockpit' ? 1 : 0;

    if (this.transitionT !== targetT) {
      const step = safeDt / this.transitionDuration;
      if (this.transitionT < targetT) {
        this.transitionT = Math.min(targetT, this.transitionT + step);
      } else {
        this.transitionT = Math.max(targetT, this.transitionT - step);
      }
    }

    this._syncInteriorVisibility(this.transitionT);

    this.followCamera.update(safeDt, physics, getGroundHeight);
    this.cockpitCamera.computePose(safeDt, physics, this._cockpitPos, this._cockpitQuat);

    const alpha = smoothstep(this.transitionT);

    if (alpha <= 0) {
      this.camera.position.copy(this.followCamera.camera.position);
      this.camera.quaternion.copy(this.followCamera.camera.quaternion);
      this.camera.fov = this.followCamera.camera.fov;
      this.camera.near = this.followCamera.camera.near;
    } else if (alpha >= 1) {
      this.camera.position.copy(this._cockpitPos);
      this.camera.quaternion.copy(this._cockpitQuat);
      this.camera.fov = this.cockpitCamera.fov;
      this.camera.near = this.cockpitCamera.near;
    } else {
      this.camera.position.lerpVectors(
        this.followCamera.camera.position,
        this._cockpitPos,
        alpha
      );
      this.camera.quaternion.slerpQuaternions(
        this.followCamera.camera.quaternion,
        this._cockpitQuat,
        alpha
      );
      this.camera.fov = THREE.MathUtils.lerp(
        this.followCamera.camera.fov,
        this.cockpitCamera.fov,
        alpha
      );
      this.camera.near = THREE.MathUtils.lerp(
        this.followCamera.camera.near,
        this.cockpitCamera.near,
        alpha
      );
    }

    this.camera.updateProjectionMatrix();
  }

  resize(width, height) {
    if (height <= 0) return;
    this.followCamera.resize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
