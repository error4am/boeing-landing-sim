import * as THREE from 'three';

export const CAMERA_MODES = ['CHASE', 'WING', 'RUNWAY', 'NOSE'];

/**
 * 4-mode cinematic camera rig with smooth inertia, touchdown impact shake,
 * rollout & grass rumble micro-shake, and reverse-thrust buffet.
 */
export class CameraRig {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.modeIndex = 0;

    this.orbitYaw = 0.0;
    this.orbitPitch = 0.16;
    this.distance = 46;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.time = 0;

    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._smoothPos = new THREE.Vector3(0, 123, 1898);
    this._smoothLook = new THREE.Vector3(0, 112.7, 1850);
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._initialized = false;

    this._bindEvents();
  }

  get modeName() {
    return CAMERA_MODES[this.modeIndex];
  }

  cycleMode() {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    this._initialized = false;
    return this.modeName;
  }

  setModeByName(name) {
    const idx = CAMERA_MODES.indexOf(name);
    if (idx !== -1) {
      this.modeIndex = idx;
      this._initialized = false;
    }
    return this.modeName;
  }

  /**
   * Smooth cinematic showcase orbit around the Boeing 737-800 while on the Main Menu.
   * Offsets the look target slightly left so the left-docked menu panel leaves the
   * entire sculpted aircraft clearly framed on the right side of the viewport!
   */
  updateMenuOrbit(aircraftPos, dt) {
    this.time += dt;
    const angle = 2.45 + this.time * 0.14; // starts showing sleek front-3/4 cockpit & wing
    const dist = 36;
    const elev = 4.6 + Math.sin(this.time * 0.28) * 2.2;

    const camX = aircraftPos.x + Math.sin(angle) * dist;
    const camZ = aircraftPos.z + Math.cos(angle) * dist;
    const camY = aircraftPos.y + elev;

    this.camera.fov = 44;
    this.camera.position.set(camX, camY, camZ);

    // Subtle right-side framing offset so aircraft never hides behind the left menu card
    const sideX = Math.cos(angle) * 6.5;
    const sideZ = -Math.sin(angle) * 6.5;
    this._desiredLook.set(aircraftPos.x - sideX, aircraftPos.y + 0.6, aircraftPos.z - sideZ);
    this.camera.lookAt(this._desiredLook);
    this.camera.updateProjectionMatrix();
  }

  resetOrbit() {
    this.orbitYaw = 0.0;
    this.orbitPitch = 0.16;
    this.distance = 46;
    this._initialized = false;
  }

  _bindEvents() {
    this.domElement.addEventListener('pointerdown', (e) => {
      if (this.modeName !== 'CHASE') return;
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.dragging || this.modeName !== 'CHASE') return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.orbitYaw -= dx * 0.0065;
      this.orbitPitch = Math.max(0.03, Math.min(1.15, this.orbitPitch + dy * 0.0055));
    });

    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.modeName !== 'CHASE') return;
        e.preventDefault();
        this.distance = Math.max(26, Math.min(95, this.distance + e.deltaY * 0.04));
      },
      { passive: false }
    );

    this.domElement.addEventListener('dblclick', () => {
      this.resetOrbit();
    });
  }

  update(state, dt) {
    this.time += dt;
    const pos = state.position;
    const q = state.quaternion;
    this._fwd.set(0, 0, -1).applyQuaternion(q);
    this._right.set(1, 0, 0).applyQuaternion(q);
    this._up.set(0, 1, 0).applyQuaternion(q);

    const shakeAmp = (state.cameraShake || 0) * 0.65 + (state.rollRumble || 0) * 0.22;
    const sx = (Math.sin(this.time * 43.1) * 0.6 + Math.cos(this.time * 67.3) * 0.4) * shakeAmp;
    const sy = (Math.cos(this.time * 51.7) * 0.6 + Math.sin(this.time * 79.1) * 0.4) * shakeAmp;

    const mode = this.modeName;
    if (mode === 'CHASE') {
      const heading = Math.atan2(this._fwd.x, -this._fwd.z);
      const totalYaw = heading + this.orbitYaw;
      const horiz = Math.cos(this.orbitPitch) * this.distance;
      const vert = Math.sin(this.orbitPitch) * this.distance;

      this._desiredPos.set(
        pos.x - Math.sin(totalYaw) * horiz,
        Math.max(2.2, pos.y + vert + 2.8),
        pos.z + Math.cos(totalYaw) * horiz
      );
      this._desiredLook.set(pos.x + this._fwd.x * 10, pos.y + 1.4, pos.z + this._fwd.z * 10);

      const alpha = this._initialized ? 1 - Math.exp(-7.2 * dt) : 1;
      this._smoothPos.lerp(this._desiredPos, alpha);
      this._smoothLook.lerp(this._desiredLook, alpha);
      this.camera.fov = 54;
      this.camera.position.copy(this._smoothPos);
      this.camera.position.x += sx;
      this.camera.position.y += sy;
      this.camera.lookAt(this._smoothLook);
    } else if (mode === 'WING') {
      // Classic passenger cabin window view over wing, engine, flap fairings & winglet
      this._desiredPos
        .copy(pos)
        .addScaledVector(this._right, 1.92)
        .addScaledVector(this._up, 0.72)
        .addScaledVector(this._fwd, 4.8);
      this._desiredLook
        .copy(pos)
        .addScaledVector(this._right, 14.5)
        .addScaledVector(this._up, -0.55)
        .addScaledVector(this._fwd, -8.5);
      this.camera.fov = 60;
      this.camera.position.copy(this._desiredPos);
      this.camera.position.y += sy * 0.45;
      this.camera.lookAt(this._desiredLook);
    } else if (mode === 'RUNWAY') {
      this.camera.position.set(62, 6.2, -320);
      const dist = this.camera.position.distanceTo(pos);
      this.camera.fov = Math.max(22, Math.min(54, 48 - Math.max(0, dist - 260) * 0.015));
      this.camera.lookAt(pos);
    } else {
      // Forward cockpit / nose perspective looking down the glideslope
      this._desiredPos
        .copy(pos)
        .addScaledVector(this._up, 1.28)
        .addScaledVector(this._fwd, 15.8);
      this._desiredLook
        .copy(this._desiredPos)
        .addScaledVector(this._fwd, 90)
        .addScaledVector(this._up, -2.4);
      this.camera.fov = 62;
      this.camera.position.copy(this._desiredPos);
      this.camera.position.y += sy * 0.55;
      this.camera.lookAt(this._desiredLook);
    }

    this.camera.updateProjectionMatrix();
    this._initialized = true;
  }
}
