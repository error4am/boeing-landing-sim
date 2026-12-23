import * as THREE from 'three';

/**
 * Handles 3D raycast hover tooltips and mouse click interactions
 * for all cockpit instruments, switches, levers, and knobs.
 */
export class CockpitInteraction {
  constructor(container, canvas, cockpit, onAction) {
    this.canvas = canvas;
    this.cockpit = cockpit;
    this.onAction = onAction;

    this._raycaster = new THREE.Raycaster();
    this._pointer = new THREE.Vector2();
    this._hovered = null;

    this.tooltip = document.createElement('div');
    this.tooltip.className = 'cockpit-tooltip';
    this.tooltip.hidden = true;
    container.appendChild(this.tooltip);

    this._titleEl = document.createElement('div');
    this._titleEl.className = 'cockpit-tooltip-title';
    this._hintEl = document.createElement('div');
    this._hintEl.className = 'cockpit-tooltip-hint';
    this.tooltip.append(this._titleEl, this._hintEl);
  }

  _resolveHit(ndcX, ndcY, camera) {
    this._pointer.set(ndcX, ndcY);
    this._raycaster.setFromCamera(this._pointer, camera);

    const targets = this.cockpit.getInteractiveObjects();
    const hits = this._raycaster.intersectObjects(targets, true);
    if (!hits.length) return null;

    const hit = hits[0];
    const meta = hit.object?.userData?.interactive;
    if (!meta) return null;

    if (meta.isPanelCanvas && hit.uv) {
      const px = hit.uv.x * 1024;
      const py = (1 - hit.uv.y) * 512;
      return this.cockpit.instruments.hitTest(px, py);
    }

    return meta;
  }

  _clearHover() {
    this._hovered = null;
    this.tooltip.hidden = true;
    this.canvas.classList.remove('is-interactive-hover');
  }

  update(isCockpit, camera, pointerInfo, pendingClick) {
    if (!isCockpit || pointerInfo.isDragging) {
      this._clearHover();
      return;
    }

    // Handle click even if pointer didn't move prior
    if (pendingClick) {
      const clickedTarget = this._resolveHit(pendingClick.ndcX, pendingClick.ndcY, camera);
      if (clickedTarget && this.onAction) {
        this.onAction(clickedTarget.id);
      }
    }

    if (!pointerInfo.inside) {
      this._clearHover();
      return;
    }

    const hitMeta = this._resolveHit(pointerInfo.ndcX, pointerInfo.ndcY, camera);
    if (!hitMeta) {
      this._clearHover();
      return;
    }

    this._hovered = hitMeta;
    this.canvas.classList.add('is-interactive-hover');
    this._titleEl.textContent = hitMeta.label;
    this._hintEl.textContent = hitMeta.hint || 'Click to interact';
    this.tooltip.hidden = false;

    const x = Math.min(window.innerWidth - 220, pointerInfo.clientX + 16);
    const y = Math.max(16, pointerInfo.clientY - 46);
    this.tooltip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  dispose() {
    this._clearHover();
    this.tooltip.remove();
  }
}
