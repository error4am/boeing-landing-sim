const HANDLED_CODES = new Set([
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'KeyQ',
  'KeyE',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'BracketLeft',
  'BracketRight',
  'KeyR',
  'KeyC',
  'KeyG',
  'KeyB',
  'KeyV',
  'KeyP',
  'KeyL',
  'KeyM',
  'KeyK',
  'KeyT',
  'KeyN',
  'KeyU',
  'KeyO',
  'Space',
  'ArrowUp',
  'ArrowDown'
]);

function expSmooth(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/**
 * Keyboard, pointer-drag look, click/hover raycast pointer, and wheel manager.
 */
export class FlightControls {
  constructor(targetElement = window) {
    this.targetElement = targetElement;
    this.keys = new Set();

    this.pitch = 0;
    this.roll = 0;
    this.yaw = 0;
    this.throttle = 0;

    this._wheelDelta = 0;
    this._cameraDistanceDelta = 0;
    this._resetRequested = false;
    this._cameraToggleRequested = false;
    this._gearToggleRequested = false;
    this._airbrakeToggleRequested = false;
    this._recenterRequested = false;
    this._parkingBrakeToggleRequested = false;
    this._lightToggleRequested = false;
    this._muteToggleRequested = false;
    this._checklistToggleRequested = false;
    this._atcRequestRequested = false;
    this._navToggleRequested = false;
    this._windCycleRequested = false;
    this._globeToggleRequested = false;
    this._inputPaused = false;
    this._pitchTrimDelta = 0;

    this._isDragging = false;
    this._dragMoved = false;
    this._activePointerId = null;
    this._downX = 0;
    this._downY = 0;
    this._lastX = 0;
    this._lastY = 0;
    this._pendingLookX = 0;
    this._pendingLookY = 0;
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;

    this._pointerNDCX = 0;
    this._pointerNDCY = 0;
    this._pointerClientX = 0;
    this._pointerClientY = 0;
    this._pointerInside = false;
    this._pendingClick = null;

    this._onKeyDown = (e) => {
      if (HANDLED_CODES.has(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        if (e.code === 'KeyR') this._resetRequested = true;
        if (e.code === 'KeyC') this._cameraToggleRequested = true;
        if (e.code === 'KeyG') this._gearToggleRequested = true;
        if (e.code === 'KeyB') this._airbrakeToggleRequested = true;
        if (e.code === 'KeyV') this._recenterRequested = true;
        if (e.code === 'KeyP') this._parkingBrakeToggleRequested = true;
        if (e.code === 'KeyL') this._lightToggleRequested = true;
        if (e.code === 'KeyM') this._muteToggleRequested = true;
        if (e.code === 'KeyK') this._checklistToggleRequested = true;
        if (e.code === 'KeyT') this._atcRequestRequested = true;
        if (e.code === 'KeyN') this._navToggleRequested = true;
        if (e.code === 'KeyU') this._windCycleRequested = true;
        if (e.code === 'KeyO') this._globeToggleRequested = true;
      }
      if (!this._inputPaused) {
        this.keys.add(e.code);
      }
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._clearDrag = () => {
      this._isDragging = false;
      this._dragMoved = false;
      this._activePointerId = null;
      this.targetElement.classList?.remove('is-dragging');
    };

    this._onBlur = () => {
      this.keys.clear();
      this._pointerInside = false;
      this._clearDrag();
    };

    this._onWheel = (e) => {
      if (this._inputPaused) return;
      e.preventDefault();
      this._wheelDelta += Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * 0.03, 5.0);
    };

    this._updatePointerCoords = (e) => {
      const rect = this.targetElement.getBoundingClientRect?.();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      this._pointerClientX = e.clientX;
      this._pointerClientY = e.clientY;
      this._pointerNDCX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this._pointerNDCY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._pointerInside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
    };

    this._onPointerDown = (e) => {
      if (this._inputPaused) return;
      this._updatePointerCoords(e);
      if (e.button !== 0 && e.button !== 2) return;
      this._isDragging = true;
      this._dragMoved = false;
      this._activePointerId = e.pointerId;
      this._downX = e.clientX;
      this._downY = e.clientY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      this.targetElement.setPointerCapture?.(e.pointerId);
    };

    this._onPointerMove = (e) => {
      this._updatePointerCoords(e);
      if (!this._isDragging) return;
      if (this._activePointerId !== null && e.pointerId !== this._activePointerId) return;

      const totalDist = Math.hypot(e.clientX - this._downX, e.clientY - this._downY);
      if (!this._dragMoved && totalDist >= 3.5) {
        this._dragMoved = true;
        this.targetElement.classList?.add('is-dragging');
      }

      if (this._dragMoved) {
        this._pendingLookX += e.clientX - this._lastX;
        this._pendingLookY += e.clientY - this._lastY;
      }
      this._lastX = e.clientX;
      this._lastY = e.clientY;
    };

    this._onPointerUp = (e) => {
      this._updatePointerCoords(e);
      if (this._activePointerId !== null && e.pointerId !== this._activePointerId) return;

      if (this._isDragging && e.button === 0) {
        const totalDist = Math.hypot(e.clientX - this._downX, e.clientY - this._downY);
        if (totalDist < 6) {
          this._pendingClick = {
            ndcX: this._pointerNDCX,
            ndcY: this._pointerNDCY,
            clientX: e.clientX,
            clientY: e.clientY
          };
        }
      }

      if (this.targetElement.hasPointerCapture?.(e.pointerId)) {
        this.targetElement.releasePointerCapture(e.pointerId);
      }
      this._clearDrag();
    };

    this._onPointerLeave = () => {
      if (!this._isDragging) {
        this._pointerInside = false;
      }
    };

    this._onDblClick = () => {
      if (this._inputPaused) return;
      this._recenterRequested = true;
    };

    this._onContextMenu = (e) => {
      e.preventDefault();
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('wheel', this._onWheel, { passive: false });
    this.targetElement.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    this.targetElement.addEventListener('pointerleave', this._onPointerLeave);
    this.targetElement.addEventListener('dblclick', this._onDblClick);
    this.targetElement.addEventListener('contextmenu', this._onContextMenu);
  }

  _isPressed(...codes) {
    for (let i = 0; i < codes.length; i++) {
      if (this.keys.has(codes[i])) return true;
    }
    return false;
  }

  update(dt) {
    const safeDt = Math.min(dt, 0.05);

    const rawPitch = (this._isPressed('KeyS') ? 1 : 0) - (this._isPressed('KeyW') ? 1 : 0);
    const rawRoll = (this._isPressed('KeyA') ? 1 : 0) - (this._isPressed('KeyD') ? 1 : 0);
    const rawYaw = (this._isPressed('KeyQ') ? 1 : 0) - (this._isPressed('KeyE') ? 1 : 0);

    this.pitch = expSmooth(this.pitch, rawPitch, rawPitch !== 0 ? 6.5 : 8.5, safeDt);
    this.roll = expSmooth(this.roll, rawRoll, rawRoll !== 0 ? 7.0 : 9.0, safeDt);
    this.yaw = expSmooth(this.yaw, rawYaw, rawYaw !== 0 ? 6.5 : 8.5, safeDt);

    if (Math.abs(this.pitch) < 0.002 && rawPitch === 0) this.pitch = 0;
    if (Math.abs(this.roll) < 0.002 && rawRoll === 0) this.roll = 0;
    if (Math.abs(this.yaw) < 0.002 && rawYaw === 0) this.yaw = 0;

    const throttleDir =
      (this._isPressed('ShiftLeft', 'ShiftRight') ? 1 : 0) -
      (this._isPressed('ControlLeft', 'ControlRight') ? 1 : 0);

    if (throttleDir !== 0) {
      this.throttle = Math.max(0, Math.min(1, this.throttle + throttleDir * 0.45 * safeDt));
    }

    const camKeyDir =
      (this._isPressed('BracketRight') ? 1 : 0) - (this._isPressed('BracketLeft') ? 1 : 0);

    this._cameraDistanceDelta = this._wheelDelta + camKeyDir * 18 * safeDt;
    this._wheelDelta = 0;

    this._lookDeltaX = this._pendingLookX;
    this._lookDeltaY = this._pendingLookY;
    this._pendingLookX = 0;
    this._pendingLookY = 0;

    const trimDir = (this._isPressed('ArrowUp') ? 1 : 0) - (this._isPressed('ArrowDown') ? 1 : 0);
    this._pitchTrimDelta = trimDir * 0.22 * safeDt;
  }

  consumeReset() {
    const requested = this._resetRequested;
    this._resetRequested = false;
    return requested;
  }

  consumeCameraToggle() {
    const requested = this._cameraToggleRequested;
    this._cameraToggleRequested = false;
    return requested;
  }

  consumeGearToggle() {
    const requested = this._gearToggleRequested;
    this._gearToggleRequested = false;
    return requested;
  }

  consumeAirbrakeToggle() {
    const requested = this._airbrakeToggleRequested;
    this._airbrakeToggleRequested = false;
    return requested;
  }

  consumeRecenterCamera() {
    const requested = this._recenterRequested;
    this._recenterRequested = false;
    return requested;
  }

  consumeParkingBrakeToggle() {
    const requested = this._parkingBrakeToggleRequested;
    this._parkingBrakeToggleRequested = false;
    return requested;
  }

  consumeLightToggle() {
    const requested = this._lightToggleRequested;
    this._lightToggleRequested = false;
    return requested;
  }

  consumeMuteToggle() {
    const requested = this._muteToggleRequested;
    this._muteToggleRequested = false;
    return requested;
  }

  consumeChecklistToggle() {
    const requested = this._checklistToggleRequested;
    this._checklistToggleRequested = false;
    return requested;
  }

  consumeAtcRequest() {
    const requested = this._atcRequestRequested;
    this._atcRequestRequested = false;
    return requested;
  }

  consumeNavToggle() {
    const requested = this._navToggleRequested;
    this._navToggleRequested = false;
    return requested;
  }

  consumeWindCycle() {
    const requested = this._windCycleRequested;
    this._windCycleRequested = false;
    return requested;
  }

  consumeGlobeToggle() {
    const requested = this._globeToggleRequested;
    this._globeToggleRequested = false;
    return requested;
  }

  setInputPaused(paused) {
    this._inputPaused = Boolean(paused);
    if (this._inputPaused) {
      this.keys.clear();
      this._clearDrag();
      this._pendingClick = null;
      this._pendingLookX = 0;
      this._pendingLookY = 0;
      this._wheelDelta = 0;
    }
  }

  consumeClick() {
    const click = this._pendingClick;
    this._pendingClick = null;
    return click;
  }

  getPointerInfo() {
    return {
      ndcX: this._pointerNDCX,
      ndcY: this._pointerNDCY,
      clientX: this._pointerClientX,
      clientY: this._pointerClientY,
      inside: this._pointerInside,
      isDragging: this._dragMoved
    };
  }

  setThrottle(value) {
    this.throttle = Math.max(0, Math.min(1, value));
  }

  getState() {
    return {
      pitch: this.pitch,
      roll: this.roll,
      yaw: this.yaw,
      throttle: this.throttle,
      cameraDistanceDelta: this._cameraDistanceDelta,
      lookDeltaX: this._lookDeltaX,
      lookDeltaY: this._lookDeltaY,
      wheelBrake: this._isPressed('Space'),
      pitchTrimDelta: this._pitchTrimDelta
    };
  }

  reset() {
    this.pitch = 0;
    this.roll = 0;
    this.yaw = 0;
    this.throttle = 0;
    this._wheelDelta = 0;
    this._cameraDistanceDelta = 0;
    this._pendingLookX = 0;
    this._pendingLookY = 0;
    this._lookDeltaX = 0;
    this._lookDeltaY = 0;
    this._pitchTrimDelta = 0;
    this._pendingClick = null;
    this._resetRequested = false;
    this._cameraToggleRequested = false;
    this._gearToggleRequested = false;
    this._airbrakeToggleRequested = false;
    this._recenterRequested = false;
    this._parkingBrakeToggleRequested = false;
    this._lightToggleRequested = false;
    this._muteToggleRequested = false;
    this._checklistToggleRequested = false;
    this._atcRequestRequested = false;
    this._navToggleRequested = false;
    this._windCycleRequested = false;
    this._navToggleRequested = false;
    this._windCycleRequested = false;
    this._globeToggleRequested = false;
    this._inputPaused = false;
    this._pitchTrimDelta = 0;
    this._clearDrag();
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('wheel', this._onWheel);
    this.targetElement.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this.targetElement.removeEventListener('pointerleave', this._onPointerLeave);
    this.targetElement.removeEventListener('dblclick', this._onDblClick);
    this.targetElement.removeEventListener('contextmenu', this._onContextMenu);
  }
}
