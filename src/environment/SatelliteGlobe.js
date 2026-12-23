import * as THREE from 'three';

export const EARTH_RADIUS = 6371000;
const METERS_PER_DEG_LAT = 111320;
const MAX_MERCATOR_LAT = 85.05112878;

export const HOME_ORIGIN = {
  lat: 34.9054,
  lon: -117.8837,
  name: 'KTMP Mojave'
};

const RING_CONFIGS = [
  { maxAltFt: 2500, zooms: [14, 12, 9, 6], radii: [2, 2, 2, 2] },
  { maxAltFt: 15000, zooms: [13, 11, 8, 5], radii: [2, 2, 2, 2] },
  { maxAltFt: Infinity, zooms: [12, 10, 7, 4], radii: [2, 2, 2, 2] }
];

const LAYER_BIASES = [0.0, 2.0, 18.0, 95.0];
const LAYER_ORDERS = [4, 3, 2, 1];

export function clampLat(lat) {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function wrapLon(lon) {
  let w = ((lon + 180) % 360 + 360) % 360 - 180;
  if (w === -180 && lon > 0) w = 180;
  return w;
}

/**
 * Converts local meters (+X East, -Z North) relative to origin into geodetic lat/lon.
 */
export function localToLatLon(x, z, origin = HOME_ORIGIN) {
  const cosLat = Math.max(0.08, Math.cos((origin.lat * Math.PI) / 180));
  const lat = clampLat(origin.lat + -z / METERS_PER_DEG_LAT);
  const lon = wrapLon(origin.lon + x / (METERS_PER_DEG_LAT * cosLat));
  return { lat, lon };
}

/**
 * Converts geodetic lat/lon into local meters (+X East, -Z North) relative to origin.
 */
export function latLonToLocal(lat, lon, origin = HOME_ORIGIN) {
  const cosLat = Math.max(0.08, Math.cos((origin.lat * Math.PI) / 180));
  let dLon = lon - origin.lon;
  if (dLon > 180) dLon -= 360;
  if (dLon < -180) dLon += 360;
  const x = dLon * METERS_PER_DEG_LAT * cosLat;
  const z = -(lat - origin.lat) * METERS_PER_DEG_LAT;
  return { x, z };
}

/**
 * Standard Web Mercator XYZ tile coordinate for a given lat/lon and zoom level.
 */
export function latLonToTile(lat, lon, z) {
  const clampedLat = clampLat(lat);
  const n = 2 ** z;
  const x = Math.floor(((wrapLon(lon) + 180) / 360) * n);
  const latRad = (clampedLat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    x: ((x % n) + n) % n,
    y: Math.max(0, Math.min(n - 1, y))
  };
}

/**
 * Geographic bounds (north, south, west, east in degrees) of a Web Mercator tile.
 */
export function tileToBounds(tx, ty, z) {
  const n = 2 ** z;
  const west = (tx / n) * 360 - 180;
  const east = ((tx + 1) / n) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 1)) / n))) * 180) / Math.PI;
  return { north, south, west, east };
}

/**
 * Esri World Imagery XYZ tile URL (note Esri uses /{z}/{y}/{x}).
 */
export function esriTileUrl(z, x, y) {
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
}

export function formatLatLon(lat, lon) {
  const latH = lat >= 0 ? 'N' : 'S';
  const lonH = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${latH} ${Math.abs(lon).toFixed(2)}°${lonH}`;
}

function createFallbackTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#5c5a4e';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(130, 124, 102, 0.25)';
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      if (((x + y) / 8) % 2 === 0) ctx.fillRect(x, y, 8, 8);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const VERTEX_SHADER = `
  #include <common>
  #include <logdepthbuf_pars_vertex>

  uniform vec2 uRefXZ;
  uniform float uEarthRadius;
  uniform float uLayerBias;

  varying vec2 vUv;
  varying float vDist;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vec2 d = worldPos.xz - uRefXZ;
    float distSq = dot(d, d);
    vDist = sqrt(distSq);
    worldPos.y -= distSq / (2.0 * uEarthRadius) + uLayerBias;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
    #include <logdepthbuf_vertex>
  }
`;

const FRAGMENT_SHADER = `
  #include <common>
  #include <logdepthbuf_pars_fragment>

  uniform sampler2D uMap;
  uniform vec3 uHorizonColor;
  uniform float uCamAlt;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vDist;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    // Subtle sun-warmed ground balance
    vec3 col = tex.rgb * vec3(1.02, 1.01, 0.98);

    // Distance aerial perspective scatter scaled gently by camera altitude
    float startDist = mix(45000.0, 140000.0, clamp(uCamAlt / 12000.0, 0.0, 1.0));
    float endDist = mix(240000.0, 520000.0, clamp(uCamAlt / 12000.0, 0.0, 1.0));
    float haze = smoothstep(startDist, endDist, vDist);
    haze = pow(haze, 1.15) * 0.94;
    col = mix(col, uHorizonColor, haze);

    gl_FragColor = vec4(col, uOpacity);
    #include <logdepthbuf_fragment>
  }
`;

/**
 * Multi-LOD curved-Earth streaming satellite tile system powered by Esri World Imagery.
 */
export class SatelliteTileSystem {
  constructor(parentGroup, origin = HOME_ORIGIN) {
    this.group = new THREE.Group();
    this.group.name = 'SatelliteGlobeTiles';
    parentGroup.add(this.group);

    this.origin = { ...origin };
    this._originKey = `${this.origin.lat.toFixed(4)}_${this.origin.lon.toFixed(4)}`;

    this._tileGeo = new THREE.PlaneGeometry(1, 1, 8, 8);
    this._tileGeo.rotateX(-Math.PI / 2);

    this._fallbackTex = createFallbackTexture();
    this._sharedUniforms = {
      uRefXZ: { value: new THREE.Vector2(0, 0) },
      uEarthRadius: { value: EARTH_RADIUS },
      uHorizonColor: { value: new THREE.Color(0xb8d4e8) },
      uCamAlt: { value: 10 }
    };

    this._tiles = new Map(); // key -> { mesh, mat, texture, lastUsed, ringIdx, loaded, key }
    this._loadQueue = [];
    this._activeLoads = 0;
    this._maxConcurrent = 8;
    this._maxTiles = 220;
    this._frameCounter = 0;
    this._lastUpdateKey = '';
  }

  setOrigin(lat, lon, name = 'Custom Location') {
    const newOrigin = { lat: clampLat(lat), lon: wrapLon(lon), name };
    const newKey = `${newOrigin.lat.toFixed(4)}_${newOrigin.lon.toFixed(4)}`;
    if (newKey === this._originKey) {
      this.origin = newOrigin;
      return;
    }

    // Clear queued loads and old tiles from previous origin
    this._loadQueue.length = 0;
    for (const entry of this._tiles.values()) {
      this.group.remove(entry.mesh);
      entry.mat.dispose();
      if (entry.texture && entry.texture !== this._fallbackTex) {
        entry.texture.dispose();
      }
    }
    this._tiles.clear();

    this.origin = newOrigin;
    this._originKey = newKey;
    this._lastUpdateKey = '';
  }

  _createTileEntry(key, z, tx, ty, ringIdx) {
    const bounds = tileToBounds(tx, ty, z);
    const nw = latLonToLocal(bounds.north, bounds.west, this.origin);
    const se = latLonToLocal(bounds.south, bounds.east, this.origin);

    const width = Math.max(1, Math.abs(se.x - nw.x));
    const depth = Math.max(1, Math.abs(se.z - nw.z));
    const cx = (nw.x + se.x) * 0.5;
    const cz = (nw.z + se.z) * 0.5;

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this._fallbackTex },
        uRefXZ: this._sharedUniforms.uRefXZ,
        uEarthRadius: this._sharedUniforms.uEarthRadius,
        uHorizonColor: this._sharedUniforms.uHorizonColor,
        uCamAlt: this._sharedUniforms.uCamAlt,
        uLayerBias: { value: LAYER_BIASES[ringIdx] ?? 0 },
        uOpacity: { value: 1.0 }
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      depthWrite: true,
      depthTest: true
    });

    const mesh = new THREE.Mesh(this._tileGeo, mat);
    mesh.position.set(cx, 0, cz);
    mesh.scale.set(width * 1.003, 1, depth * 1.003);
    mesh.renderOrder = LAYER_ORDERS[ringIdx] ?? 1;
    mesh.frustumCulled = false;
    this.group.add(mesh);

    const entry = {
      key,
      z,
      tx,
      ty,
      ringIdx,
      mesh,
      mat,
      texture: null,
      loaded: false,
      loading: false,
      lastUsed: this._frameCounter,
      originKey: this._originKey
    };

    this._tiles.set(key, entry);
    this._enqueueLoad(entry);
    return entry;
  }

  _enqueueLoad(entry) {
    if (entry.loading || entry.loaded) return;
    entry.loading = true;
    this._loadQueue.push(entry);
    this._pumpQueue();
  }

  _pumpQueue() {
    while (this._activeLoads < this._maxConcurrent && this._loadQueue.length > 0) {
      // Prioritize finest-detail ring tiles first (lowest ringIdx)
      let bestIdx = 0;
      for (let i = 1; i < this._loadQueue.length; i++) {
        if (this._loadQueue[i].ringIdx < this._loadQueue[bestIdx].ringIdx) {
          bestIdx = i;
        }
      }
      const entry = this._loadQueue.splice(bestIdx, 1)[0];
      if (!this._tiles.has(entry.key) || entry.originKey !== this._originKey) {
        entry.loading = false;
        continue;
      }

      this._activeLoads++;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';

      const finish = () => {
        this._activeLoads--;
        entry.loading = false;
        this._pumpQueue();
      };

      img.onload = () => {
        if (!this._tiles.has(entry.key) || entry.originKey !== this._originKey) {
          finish();
          return;
        }
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 4;
        tex.needsUpdate = true;

        entry.texture = tex;
        entry.mat.uniforms.uMap.value = tex;
        entry.loaded = true;
        entry.mesh.visible = true;
        finish();
      };

      img.onerror = () => {
        finish();
      };

      img.src = esriTileUrl(entry.z, entry.tx, entry.ty);
    }
  }

  _evictOldTiles() {
    if (this._tiles.size <= this._maxTiles) return;
    const entries = Array.from(this._tiles.values()).sort((a, b) => a.lastUsed - b.lastUsed);
    const toRemove = entries.length - this._maxTiles;
    for (let i = 0; i < toRemove; i++) {
      const entry = entries[i];
      if (entry.lastUsed === this._frameCounter) continue;
      this.group.remove(entry.mesh);
      entry.mat.dispose();
      if (entry.texture && entry.texture !== this._fallbackTex) {
        entry.texture.dispose();
      }
      this._tiles.delete(entry.key);
    }
  }

  update(cameraPosition, aircraftPosition) {
    const refPos = aircraftPosition || cameraPosition;
    if (!refPos) return;

    this._frameCounter++;
    this._sharedUniforms.uRefXZ.value.set(cameraPosition.x, cameraPosition.z);
    this._sharedUniforms.uCamAlt.value = Math.max(0, cameraPosition.y);

    const altFt = Math.max(0, refPos.y * 3.28084);
    const config =
      altFt < RING_CONFIGS[0].maxAltFt
        ? RING_CONFIGS[0]
        : altFt < RING_CONFIGS[1].maxAltFt
          ? RING_CONFIGS[1]
          : RING_CONFIGS[2];

    const geo = localToLatLon(refPos.x, refPos.z, this.origin);
    const centerTiles = config.zooms.map((z) => latLonToTile(geo.lat, geo.lon, z));
    const updateKey =
      `${this._originKey}|${config.zooms.join(',')}|` +
      centerTiles.map((c) => `${c.x}_${c.y}`).join('|');

    if (updateKey === this._lastUpdateKey) return;
    this._lastUpdateKey = updateKey;

    const needed = new Set();

    for (let r = 0; r < config.zooms.length; r++) {
      const z = config.zooms[r];
      const rad = config.radii[r];
      const n = 2 ** z;
      const center = centerTiles[r];

      for (let dy = -rad; dy <= rad; dy++) {
        const ty = center.y + dy;
        if (ty < 0 || ty >= n) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const tx = (((center.x + dx) % n) + n) % n;
          const key = `${this._originKey}:${z}/${tx}/${ty}`;
          needed.add(key);

          let entry = this._tiles.get(key);
          if (!entry) {
            entry = this._createTileEntry(key, z, tx, ty, r);
          } else {
            entry.ringIdx = r;
            entry.mat.uniforms.uLayerBias.value = LAYER_BIASES[r] ?? 0;
            entry.mesh.renderOrder = LAYER_ORDERS[r] ?? 1;
          }
          entry.lastUsed = this._frameCounter;
          // Show loaded tiles immediately; hide unloaded high-detail tiles so coarser rings show through cleanly
          entry.mesh.visible = entry.loaded || r === config.zooms.length - 1;
        }
      }
    }

    // Hide cached tiles that aren't part of the current active ring set
    for (const entry of this._tiles.values()) {
      if (!needed.has(entry.key)) {
        entry.mesh.visible = false;
      }
    }

    this._evictOldTiles();
  }

  dispose() {
    this._loadQueue.length = 0;
    for (const entry of this._tiles.values()) {
      this.group.remove(entry.mesh);
      entry.mat.dispose();
      if (entry.texture && entry.texture !== this._fallbackTex) {
        entry.texture.dispose();
      }
    }
    this._tiles.clear();
    this._tileGeo.dispose();
    if (this._fallbackTex) this._fallbackTex.dispose();
  }
}
