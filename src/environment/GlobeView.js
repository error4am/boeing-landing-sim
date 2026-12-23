import * as THREE from 'three';
import {
  HOME_ORIGIN,
  esriTileUrl,
  formatLatLon,
  localToLatLon,
  tileToBounds
} from './SatelliteGlobe.js';
import { AIRBASES } from '../avionics/NavSystem.js';

export const GLOBE_RADIUS = 100;

export const GLOBE_PRESETS = [
  { name: 'KTMP Mojave', lat: HOME_ORIGIN.lat, lon: HOME_ORIGIN.lon, isHome: true },
  { name: 'San Francisco', lat: 37.8199, lon: -122.4783, isHome: false },
  { name: 'Grand Canyon', lat: 36.1069, lon: -112.1129, isHome: false },
  { name: 'New York', lat: 40.7128, lon: -74.006, isHome: false },
  { name: 'Dubai', lat: 25.1972, lon: 55.2744, isHome: false },
  { name: 'Alps / Mont Blanc', lat: 45.8326, lon: 6.8652, isHome: false },
  { name: 'Tokyo Bay', lat: 35.6528, lon: 139.7455, isHome: false }
];

/**
 * Matches Three.js SphereGeometry equirectangular UV mapping exactly.
 */
export function latLonToVec3(latDeg, lonDeg, radius = GLOBE_RADIUS) {
  const latRad = (latDeg * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return new THREE.Vector3(
    radius * cosLat * Math.cos(lonRad),
    radius * Math.sin(latRad),
    -radius * cosLat * Math.sin(lonRad)
  );
}

/**
 * Inverse of latLonToVec3.
 */
export function vec3ToLatLon(vec) {
  const n = vec.clone().normalize();
  const lat = (Math.asin(Math.max(-1, Math.min(1, n.y))) * 180) / Math.PI;
  const lon = (Math.atan2(-n.z, n.x) * 180) / Math.PI;
  return { lat, lon };
}

/**
 * Interactive 3D orbital Satellite Earth view with progressive Esri World Imagery
 * streaming (z=2 then z=3), glowing Fresnel atmosphere, stars, live aircraft &
 * airbase pins, click-to-pin raycasting, and quick-jump presets.
 */
export class GlobeView {
  constructor(container, canvasElement, { aspect = 16 / 9, onClose = null, onFlyTo = null } = {}) {
    this.container = container;
    this.canvasElement = canvasElement;
    this.onClose = onClose;
    this.onFlyTo = onFlyTo;
    this.active = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030710);

    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, 2000);
    this.lonDeg = HOME_ORIGIN.lon;
    this.latDeg = HOME_ORIGIN.lat;
    this.targetLonDeg = HOME_ORIGIN.lon;
    this.targetLatDeg = HOME_ORIGIN.lat;
    this.distance = 235;
    this.targetDistance = 235;

    this.selectedPin = { lat: HOME_ORIGIN.lat, lon: HOME_ORIGIN.lon, name: HOME_ORIGIN.name, isHome: true };
    this._currentGeo = { lat: HOME_ORIGIN.lat, lon: HOME_ORIGIN.lon };
    this._elapsed = 0;

    this._dragging = false;
    this._downX = 0;
    this._downY = 0;
    this._lastX = 0;
    this._lastY = 0;
    this._raycaster = new THREE.Raycaster();
    this._pointerNdc = new THREE.Vector2();

    this._buildLighting();
    this._buildStarfield();
    this._buildEarth();
    this._buildAtmosphere();
    this._buildMarkers();
    this._buildOverlay();
    this._bindEvents();
    this._updateCamera(true);
    this._startImageryStream();
  }

  _buildLighting() {
    const ambient = new THREE.AmbientLight(0xdceaff, 0.85);
    this.scene.add(ambient);

    this._sunLight = new THREE.DirectionalLight(0xfff6e8, 1.35);
    this._sunLight.position.set(220, 120, 260);
    this.scene.add(this._sunLight);
  }

  _buildStarfield() {
    const count = 2000;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 680 + Math.random() * 520;
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xe6f0ff,
      size: 1.6,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85
    });
    this._stars = new THREE.Points(geo, mat);
    this.scene.add(this._stars);
  }

  _buildEarth() {
    this._canvas = document.createElement('canvas');
    this._canvas.width = 2048;
    this._canvas.height = 1024;
    this._ctx = this._canvas.getContext('2d');

    // Deep ocean base + subtle lat/lon graticule + polar caps while Esri tiles stream in
    const ctx = this._ctx;
    const w = this._canvas.width;
    const h = this._canvas.height;
    ctx.fillStyle = '#0c2440';
    ctx.fillRect(0, 0, w, h);

    // Subtle polar ice bands above 85.05 deg (outside Web Mercator bounds)
    const poleY = ((90 - 85.0511) / 180) * h;
    ctx.fillStyle = '#334d66';
    ctx.fillRect(0, 0, w, poleY + 2);
    ctx.fillStyle = '#d7e2ec';
    ctx.fillRect(0, h - poleY - 2, w, poleY + 4);

    ctx.strokeStyle = 'rgba(130, 185, 225, 0.14)';
    ctx.lineWidth = 1;
    for (let lon = -180; lon <= 180; lon += 30) {
      const x = ((lon + 180) / 360) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const y = ((90 - lat) / 180) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    this._earthTex = new THREE.CanvasTexture(this._canvas);
    this._earthTex.colorSpace = THREE.SRGBColorSpace;
    this._earthTex.anisotropy = 4;

    const geo = new THREE.SphereGeometry(GLOBE_RADIUS, 96, 64);
    const mat = new THREE.MeshStandardMaterial({
      map: this._earthTex,
      roughness: 0.88,
      metalness: 0.04
    });
    this._earthMesh = new THREE.Mesh(geo, mat);
    this.scene.add(this._earthMesh);
  }

  _buildAtmosphere() {
    const geo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.032, 64, 48);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float fresnel = pow(clamp(0.72 - dot(normalize(vNormal), normalize(vViewPos)), 0.0, 1.0), 2.8);
          vec3 col = vec3(0.28, 0.62, 1.0) * fresnel * 1.4;
          gl_FragColor = vec4(col, fresnel * 0.9);
        }
      `
    });
    this._atmoMesh = new THREE.Mesh(geo, mat);
    this.scene.add(this._atmoMesh);
  }

  _buildMarkers() {
    const makePin = (colorHex, size) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(size, 14, 14),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      this.scene.add(mesh);
      return mesh;
    };

    // Amber airbase pins (KTMP, KRDG, KFLC)
    this._airbasePins = AIRBASES.map((ab) => {
      const geo = localToLatLon(ab.originX, ab.originZ, HOME_ORIGIN);
      const pin = makePin(0xffb84d, 0.85);
      pin.position.copy(latLonToVec3(geo.lat, geo.lon, GLOBE_RADIUS + 0.9));
      return pin;
    });

    // Live pulsing green aircraft marker
    this._aircraftPin = makePin(0x6aff9e, 1.2);
    this._aircraftRing = new THREE.Mesh(
      new THREE.RingGeometry(1.6, 2.35, 24),
      new THREE.MeshBasicMaterial({ color: 0x6aff9e, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
    );
    this.scene.add(this._aircraftRing);

    // Selected target pin (red/gold)
    this._selectedPinMesh = makePin(0xff4c4c, 1.25);
    this._syncSelectedPin();
  }

  _syncSelectedPin() {
    const pos = latLonToVec3(this.selectedPin.lat, this.selectedPin.lon, GLOBE_RADIUS + 1.2);
    this._selectedPinMesh.position.copy(pos);
    if (this._els?.pinCoords) {
      this._els.pinCoords.textContent = `${this.selectedPin.name ? `${this.selectedPin.name} · ` : ''}${formatLatLon(this.selectedPin.lat, this.selectedPin.lon)}`;
    }
  }

  _buildOverlay() {
    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'globe-overlay';
    this.overlayEl.hidden = true;

    const presetsHtml = GLOBE_PRESETS.map(
      (p, idx) => `<button type="button" class="globe-preset-btn" data-preset="${idx}">${p.name}</button>`
    ).join('');

    this.overlayEl.innerHTML = `
      <div class="hud-panel globe-header">
        <div>
          <div class="hud-label">GLOBAL SATELLITE EARTH · ESRI WORLD IMAGERY</div>
          <div class="globe-sub" data-globe="acft-coords">AIRCRAFT: ${formatLatLon(HOME_ORIGIN.lat, HOME_ORIGIN.lon)}</div>
        </div>
        <button type="button" class="globe-close-btn" data-globe="close">RETURN TO FLIGHT [O]</button>
      </div>

      <div class="hud-panel globe-footer">
        <div class="globe-presets">${presetsHtml}</div>
        <div class="globe-actions">
          <div class="globe-pin-readout">
            <span class="hud-label">SELECTED PIN:</span>
            <span class="globe-pin-text" data-globe="pin-coords">${HOME_ORIGIN.name} · ${formatLatLon(HOME_ORIGIN.lat, HOME_ORIGIN.lon)}</span>
          </div>
          <button type="button" class="globe-fly-btn" data-globe="fly">FLY TO PIN</button>
        </div>
        <div class="globe-hint">Drag to spin Earth · Scroll to zoom · Click anywhere on the globe to drop a pin</div>
      </div>
    `;

    this.container.appendChild(this.overlayEl);

    this._els = {
      acftCoords: this.overlayEl.querySelector('[data-globe="acft-coords"]'),
      pinCoords: this.overlayEl.querySelector('[data-globe="pin-coords"]'),
      closeBtn: this.overlayEl.querySelector('[data-globe="close"]'),
      flyBtn: this.overlayEl.querySelector('[data-globe="fly"]')
    };

    const stop = (e) => e.stopPropagation();
    this.overlayEl.addEventListener('pointerdown', stop);
    this.overlayEl.addEventListener('wheel', stop);

    this._els.closeBtn.addEventListener('click', () => {
      if (this.onClose) this.onClose();
    });

    this._els.flyBtn.addEventListener('click', () => {
      if (this.onFlyTo) this.onFlyTo({ ...this.selectedPin });
    });

    this.overlayEl.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = GLOBE_PRESETS[Number(btn.dataset.preset)];
        if (!preset) return;
        this.selectedPin = { ...preset };
        this.targetLatDeg = preset.lat;
        this.targetLonDeg = preset.lon;
        this._syncSelectedPin();
        if (this.onFlyTo) this.onFlyTo({ ...preset });
      });
    });
  }

  _bindEvents() {
    this._onPointerDown = (e) => {
      if (!this.active) return;
      this._dragging = true;
      this._downX = e.clientX;
      this._downY = e.clientY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
    };

    this._onPointerMove = (e) => {
      if (!this.active || !this._dragging) return;
      const dx = e.clientX - this._lastX;
      const dy = e.clientY - this._lastY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      const sens = 0.22 * ((this.distance - 105) / 140);
      this.targetLonDeg -= dx * Math.max(0.08, sens);
      this.targetLatDeg = Math.max(-82, Math.min(82, this.targetLatDeg + dy * Math.max(0.08, sens)));
    };

    this._onPointerUp = (e) => {
      if (!this.active || !this._dragging) return;
      this._dragging = false;
      const moved = Math.hypot(e.clientX - this._downX, e.clientY - this._downY);
      if (moved < 5) {
        this._pickGlobe(e.clientX, e.clientY);
      }
    };

    this._onWheel = (e) => {
      if (!this.active) return;
      e.preventDefault();
      this.targetDistance = Math.max(128, Math.min(360, this.targetDistance + Math.sign(e.deltaY) * 18));
    };

    this.canvasElement.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    this.canvasElement.addEventListener('wheel', this._onWheel, { passive: false });
  }

  _pickGlobe(clientX, clientY) {
    const rect = this.canvasElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this._pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this._raycaster.setFromCamera(this._pointerNdc, this.camera);
    const hits = this._raycaster.intersectObject(this._earthMesh, false);
    if (hits.length > 0) {
      const geo = vec3ToLatLon(hits[0].point);
      this.selectedPin = { lat: geo.lat, lon: geo.lon, name: 'Custom Pin', isHome: false };
      this._syncSelectedPin();
    }
  }

  async _loadZoomLevel(z, concurrency = 8) {
    const n = 2 ** z;
    const tasks = [];
    for (let ty = 0; ty < n; ty++) {
      for (let tx = 0; tx < n; tx++) {
        tasks.push({ z, tx, ty });
      }
    }

    const w = this._canvas.width;
    const h = this._canvas.height;
    let idx = 0;
    let dirtyCount = 0;

    const worker = async () => {
      while (idx < tasks.length) {
        const t = tasks[idx++];
        await new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.decoding = 'async';
          img.onload = () => {
            const b = tileToBounds(t.tx, t.ty, t.z);
            const x0 = ((b.west + 180) / 360) * w;
            const x1 = ((b.east + 180) / 360) * w;
            const y0 = ((90 - b.north) / 180) * h;
            const y1 = ((90 - b.south) / 180) * h;
            this._ctx.drawImage(img, x0, y0, x1 - x0 + 0.6, y1 - y0 + 0.6);
            dirtyCount++;
            if (dirtyCount % 6 === 0 || idx >= tasks.length) {
              this._earthTex.needsUpdate = true;
            }
            resolve();
          };
          img.onerror = () => resolve();
          img.src = esriTileUrl(t.z, t.tx, t.ty);
        });
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    this._earthTex.needsUpdate = true;
  }

  async _startImageryStream() {
    if (typeof Image === 'undefined') return;
    // Fast global overview first (16 tiles), then sharper worldwide pass (64 tiles)
    await this._loadZoomLevel(2, 8);
    await this._loadZoomLevel(3, 8);
  }

  setActive(active, currentGeo = null) {
    this.active = Boolean(active);
    this.overlayEl.hidden = !this.active;
    if (currentGeo) {
      this._currentGeo = currentGeo;
      if (this.active) {
        this.targetLatDeg = Math.max(-80, Math.min(80, currentGeo.lat));
        this.targetLonDeg = currentGeo.lon;
        this.selectedPin = {
          lat: currentGeo.lat,
          lon: currentGeo.lon,
          name: currentGeo.regionName || 'Current Pos',
          isHome: Boolean(currentGeo.isHome)
        };
        this._syncSelectedPin();
        this._updateCamera(true);
      }
    }
  }

  _updateCamera(snap = false) {
    if (snap) {
      this.lonDeg = this.targetLonDeg;
      this.latDeg = this.targetLatDeg;
      this.distance = this.targetDistance;
    } else {
      let dLon = this.targetLonDeg - this.lonDeg;
      while (dLon > 180) dLon -= 360;
      while (dLon < -180) dLon += 360;
      this.lonDeg += dLon * 0.14;
      this.latDeg += (this.targetLatDeg - this.latDeg) * 0.14;
      this.distance += (this.targetDistance - this.distance) * 0.14;
    }

    const pos = latLonToVec3(this.latDeg, this.lonDeg, this.distance);
    this.camera.position.copy(pos);
    this.camera.lookAt(0, 0, 0);

    // Keep sunlight angled slightly beside the viewer so continents are always clearly lit
    const dir = pos.clone().normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    this._sunLight.position
      .copy(dir)
      .multiplyScalar(220)
      .addScaledVector(right, 110)
      .add(new THREE.Vector3(0, 65, 0));
  }

  update(dt, currentGeo) {
    if (!this.active) return;
    this._elapsed += dt;
    if (currentGeo) {
      this._currentGeo = currentGeo;
      this._els.acftCoords.textContent = `AIRCRAFT: ${formatLatLon(currentGeo.lat, currentGeo.lon)}`;
    }

    const acPos = latLonToVec3(this._currentGeo.lat, this._currentGeo.lon, GLOBE_RADIUS + 1.15);
    this._aircraftPin.position.copy(acPos);
    this._aircraftRing.position.copy(acPos);
    this._aircraftRing.lookAt(acPos.clone().multiplyScalar(2));
    const pulse = 0.85 + 0.35 * Math.sin(this._elapsed * 4.5);
    this._aircraftRing.scale.setScalar(pulse);

    this._updateCamera(false);
  }

  render(renderer) {
    renderer.render(this.scene, this.camera);
  }

  resize(width, height) {
    if (height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.canvasElement.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.canvasElement.removeEventListener('wheel', this._onWheel);
    this._earthTex.dispose();
    this.overlayEl.remove();
  }
}
