import * as THREE from 'three';
import { getTerrainHeight } from './World.js';

export const SPOTTER_VANTAGES = [
  { id: '1', label: 'Threshold', x: 0, z: 58, yaw: Math.PI, pitch: 0.14 },
  { id: '2', label: 'Aiming Pt', x: 42, z: -220, yaw: -2.75, pitch: 0.12 },
  { id: '3', label: 'Mid-Rwy', x: -42, z: -760, yaw: 2.95, pitch: 0.08 },
  { id: '4', label: 'Hilltop', x: 240, z: -180, yaw: -2.35, pitch: -0.05 }
];

const EYE_HEIGHT = 1.75;
const WALK_SPEED = 7.5;
const SPRINT_SPEED = 22.0;
const JUMP_VEL = 5.8;
const GRAVITY = 15.0;

/**
 * First-person free-roam ground observer controller for watching the friend's
 * Boeing 737-800 land from anywhere beside/under the runway or rolling hills.
 */
export class SpotterController {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.enabled = false;

    this.position = new THREE.Vector3(42, EYE_HEIGHT, -220);
    this.yaw = -2.75; // facing south toward approaching Boeing
    this.pitch = 0.14;
    this.verticalVel = 0;
    this.onGround = true;
    this.movingSpeed = 0;

    this.targetFov = 62;
    this.currentFov = 62;
    this.autoTrack = false;
    this.onTrackChange = null;

    this.dragging = false;
    this.zoomHeld = false;
    this.lastX = 0;
    this.lastY = 0;

    this._lookVec = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();

    this._bindEvents();
  }

  enable() {
    this.enabled = true;
    this.teleportToVantage(1); // Aiming point beside touchdown zone
    this.setAutoTrack(false); // Free-roam by default; [T] toggles auto-track
  }

  disable() {
    this.enabled = false;
    this.dragging = false;
    this.zoomHeld = false;
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock?.();
    }
  }

  teleportToVantage(index) {
    const v = SPOTTER_VANTAGES[index] || SPOTTER_VANTAGES[1];
    const groundY = getTerrainHeight(v.x, v.z);
    this.position.set(v.x, groundY + EYE_HEIGHT, v.z);
    this.yaw = v.yaw;
    this.pitch = v.pitch;
    this.verticalVel = 0;
    this.onGround = true;
    this.targetFov = 62;
  }

  toggleAutoTrack() {
    this.autoTrack = !this.autoTrack;
    if (this.onTrackChange) this.onTrackChange(this.autoTrack);
    return this.autoTrack;
  }

  setAutoTrack(val) {
    if (this.autoTrack !== val) {
      this.autoTrack = val;
      if (this.onTrackChange) this.onTrackChange(this.autoTrack);
    }
  }

  _bindEvents() {
    this.domElement.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.button === 2) {
        this.zoomHeld = true;
        return;
      }
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });

    this.domElement.addEventListener('contextmenu', (e) => {
      if (this.enabled) e.preventDefault();
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      let dx = 0;
      let dy = 0;
      if (document.pointerLockElement === this.domElement) {
        dx = e.movementX;
        dy = e.movementY;
      } else if (this.dragging) {
        dx = e.clientX - this.lastX;
        dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else {
        return;
      }

      if (Math.abs(dx) + Math.abs(dy) > 0) {
        this.setAutoTrack(false);
        const sens = (this.currentFov / 62) * 0.0048;
        this.yaw -= dx * sens;
        this.pitch = Math.max(-1.25, Math.min(1.42, this.pitch - dy * sens));
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (e.button === 2) this.zoomHeld = false;
      this.dragging = false;
    });

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this.targetFov = Math.max(14, Math.min(72, this.targetFov + e.deltaY * 0.03));
      },
      { passive: false }
    );

    this.domElement.addEventListener('dblclick', () => {
      if (!this.enabled) return;
      if (document.pointerLockElement !== this.domElement) {
        this.domElement.requestPointerLock?.();
      }
    });
  }

  update(dt, keys, planePos) {
    if (!this.enabled) return;

    // Auto-track the approaching Boeing 737 smoothly when enabled
    if (this.autoTrack && planePos) {
      this._lookVec.subVectors(planePos, this.position);
      const horiz = Math.max(0.1, Math.hypot(this._lookVec.x, this._lookVec.z));
      const targetYaw = Math.atan2(-this._lookVec.x, -this._lookVec.z);
      const targetPitch = Math.atan2(this._lookVec.y, horiz);

      // Wrap yaw delta to [-π, +π]
      let dyaw = ((targetYaw - this.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (dyaw < -Math.PI) dyaw += Math.PI * 2;
      const trackRate = 1 - Math.exp(-8.5 * dt);
      this.yaw += dyaw * trackRate;
      this.pitch += (targetPitch - this.pitch) * trackRate;
      this.pitch = Math.max(-1.25, Math.min(1.42, this.pitch));
    }

    // Horizontal free ground movement relative to facing yaw
    const moveFwd =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const moveRight =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight');

    this._fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    let vx = this._fwd.x * moveFwd + this._right.x * moveRight;
    let vz = this._fwd.z * moveFwd + this._right.z * moveRight;
    const len = Math.hypot(vx, vz);
    const speed = sprinting ? SPRINT_SPEED : WALK_SPEED;
    if (len > 0) {
      vx = (vx / len) * speed;
      vz = (vz / len) * speed;
      this.movingSpeed = speed;
    } else {
      this.movingSpeed = 0;
    }

    this.position.x = Math.max(-2400, Math.min(2400, this.position.x + vx * dt));
    this.position.z = Math.max(-4200, Math.min(2800, this.position.z + vz * dt));

    // Jump & terrain height following
    if (this.onGround && keys.has('Space')) {
      this.verticalVel = JUMP_VEL;
      this.onGround = false;
    }
    this.verticalVel -= GRAVITY * dt;
    this.position.y += this.verticalVel * dt;

    const minY = getTerrainHeight(this.position.x, this.position.z) + EYE_HEIGHT;
    if (this.position.y <= minY) {
      this.position.y = minY;
      this.verticalVel = 0;
      this.onGround = true;
    }

    // Telephoto binocular zoom (Z or Right-Click hold snaps smoothly to 22° zoom)
    const desiredFov = this.zoomHeld || keys.has('KeyZ') ? Math.min(this.targetFov, 22) : this.targetFov;
    this.currentFov += (desiredFov - this.currentFov) * Math.min(1, 10 * dt);
    this.camera.fov = this.currentFov;
    this.camera.position.copy(this.position);

    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);
    this.camera.updateProjectionMatrix();
  }

  getPose() {
    return {
      x: Number(this.position.x.toFixed(2)),
      y: Number((this.position.y - EYE_HEIGHT).toFixed(2)),
      z: Number(this.position.z.toFixed(2)),
      yaw: Number(this.yaw.toFixed(3)),
      moving: this.movingSpeed > 0.5
    };
  }
}
