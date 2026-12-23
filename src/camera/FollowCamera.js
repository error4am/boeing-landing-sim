import * as THREE from 'three';

/**
 * Smooth third-person chase camera with 360-deg mouse orbit, adjustable distance,
 * and terrain clearance.
 */
export class FollowCamera {
  constructor(aspect = 16 / 9) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.5, 1600000);

    this.minDistance = 11;
    this.maxDistance = 58;
    this.targetDistance = 22;
    this.currentDistance = 22;

    this.targetOrbitYaw = 0;
    this.targetOrbitPitch = 0;
    this.orbitYaw = 0;
    this.orbitPitch = 0;

    this._lookTarget = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._offset = new THREE.Vector3();
    this._ahead = new THREE.Vector3();
    this._aircraftUp = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
    this._desiredUp = new THREE.Vector3(0, 1, 0);
    this._currentUp = new THREE.Vector3(0, 1, 0);
  }

  adjustDistance(delta) {
    if (!delta) return;
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance + delta,
      this.minDistance,
      this.maxDistance
    );
  }

  addLookDelta(dx, dy) {
    if (!dx && !dy) return;
    this.targetOrbitYaw -= dx * 0.0055;
    this.targetOrbitPitch = THREE.MathUtils.clamp(
      this.targetOrbitPitch + dy * 0.0045,
      -0.45,
      1.25
    );
  }

  recenter() {
    this.targetOrbitYaw = 0;
    this.targetOrbitPitch = 0;
  }

  isOrbiting() {
    return Math.abs(this.orbitYaw) > 0.14 || Math.abs(this.orbitPitch) > 0.2;
  }

  getDistance() {
    return this.currentDistance;
  }

  snapTo(physics) {
    this.currentDistance = this.targetDistance;
    this.orbitYaw = this.targetOrbitYaw;
    this.orbitPitch = this.targetOrbitPitch;

    this._offset
      .set(0, this.currentDistance * 0.24, this.currentDistance)
      .applyQuaternion(physics.quaternion);
    this.camera.position.copy(physics.position).add(this._offset);

    this._ahead.set(0, 0, -10).applyQuaternion(physics.quaternion);
    this._lookTarget.copy(physics.position).add(this._ahead);

    this._currentUp.set(0, 1, 0);
    this.camera.up.copy(this._currentUp);
    this.camera.lookAt(this._lookTarget);
  }

  update(dt, physics, getGroundHeight) {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

    this.currentDistance +=
      (this.targetDistance - this.currentDistance) * (1 - Math.exp(-safeDt * 8));

    const orbitSmooth = 1 - Math.exp(-safeDt * 12);
    this.orbitYaw += (this.targetOrbitYaw - this.orbitYaw) * orbitSmooth;
    this.orbitPitch += (this.targetOrbitPitch - this.orbitPitch) * orbitSmooth;

    // Subtle speed-based pullback at high speed
    const speedPullback = THREE.MathUtils.clamp(physics.airspeedMps / 350, 0, 1) * 4.0;
    const dist = this.currentDistance + speedPullback;

    const baseElev = Math.atan2(0.24, 1.0);
    const elev = THREE.MathUtils.clamp(baseElev + this.orbitPitch, -0.42, 1.38);
    const cosElev = Math.cos(elev);

    this._offset
      .set(
        dist * cosElev * Math.sin(this.orbitYaw),
        dist * Math.sin(elev),
        dist * cosElev * Math.cos(this.orbitYaw)
      )
      .applyQuaternion(physics.quaternion);
    this._desiredPos.copy(physics.position).add(this._offset);

    if (getGroundHeight) {
      const groundY = getGroundHeight(this._desiredPos.x, this._desiredPos.z);
      if (this._desiredPos.y < groundY + 1.5) {
        this._desiredPos.y = groundY + 1.5;
      }
    }

    this.camera.position.lerp(this._desiredPos, 1 - Math.exp(-safeDt * 8.5));

    // Shift focus from ahead-of-nose to aircraft center when orbiting around
    const orbitBlend = THREE.MathUtils.clamp(
      Math.hypot(this.orbitYaw, this.orbitPitch) / 0.35,
      0,
      1
    );
    this._ahead.set(0, 0, -10 * (1 - orbitBlend)).applyQuaternion(physics.quaternion);
    this._desiredLook.copy(physics.position).add(this._ahead);
    this._lookTarget.lerp(this._desiredLook, 1 - Math.exp(-safeDt * 12));

    // Blend aircraft local up and world up smoothly to avoid gimbal flips during rolls/loops
    this._aircraftUp.set(0, 1, 0).applyQuaternion(physics.quaternion).normalize();
    const uprightDot = this._aircraftUp.dot(this._worldUp);
    const worldWeight = uprightDot > 0.25 ? 0.35 : 0.05;
    this._desiredUp
      .copy(this._aircraftUp)
      .multiplyScalar(1 - worldWeight)
      .addScaledVector(this._worldUp, worldWeight)
      .normalize();

    this._currentUp.lerp(this._desiredUp, 1 - Math.exp(-safeDt * 4.5)).normalize();
    this.camera.up.copy(this._currentUp);
    this.camera.lookAt(this._lookTarget);
  }

  resize(width, height) {
    if (height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
