import * as THREE from 'three';
import { Airport } from './Airport.js';
import { AIRBASES } from '../avionics/NavSystem.js';
import {
  HOME_ORIGIN,
  SatelliteTileSystem,
  localToLatLon
} from './SatelliteGlobe.js';

export { HOME_ORIGIN };

export const RUNWAY_LENGTH = 2400;
export const RUNWAY_WIDTH = 45;
export const RUNWAY_Z_START = 100;
export const RUNWAY_Z_END = -2300;

/**
 * Deterministic ground datum height (0 m) so streamed satellite imagery,
 * oceans, cities, and all runways sit flush without synthetic hill clipping.
 */
export function getGroundHeight() {
  return 0;
}

function createRunwayTexture(maxAnisotropy) {
  const width = 512;
  const height = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Asphalt base
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, 0, width, height);

  // Subtle longitudinal surface variation for speed perception
  for (let i = 0; i < 6500; i++) {
    const px = Math.random() * width;
    const py = Math.random() * height;
    const v = 40 + Math.floor(Math.random() * 20);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(px, py, 2, 6);
  }

  // Side edge stripes
  ctx.fillStyle = '#e8edf2';
  ctx.fillRect(18, 12, 8, height - 24);
  ctx.fillRect(width - 26, 12, 8, height - 24);

  // Dashed centerline
  const dashLen = 64;
  const gapLen = 48;
  for (let y = 175; y < height - 175; y += dashLen + gapLen) {
    ctx.fillRect(width / 2 - 5, y, 10, dashLen);
  }

  // Threshold piano keys (both ends)
  const drawThreshold = (yStart) => {
    const barCount = 8;
    const totalW = width - 84;
    const step = totalW / barCount;
    for (let i = 0; i < barCount; i++) {
      ctx.fillRect(42 + i * step + 5, yStart, step - 10, 62);
    }
  };
  drawThreshold(24);
  drawThreshold(height - 86);

  // Aiming point bars
  ctx.fillRect(width * 0.27, 230, 34, 96);
  ctx.fillRect(width * 0.73 - 34, 230, 34, 96);
  ctx.fillRect(width * 0.27, height - 326, 34, 96);
  ctx.fillRect(width * 0.73 - 34, height - 326, 34, 96);

  // Runway numbers: "18" at far end (-Z, top of canvas), "36" at takeoff end (+Z, bottom)
  ctx.fillStyle = '#e8edf2';
  ctx.font = 'bold 56px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillText('36', width / 2, height - 135);

  ctx.save();
  ctx.translate(width / 2, 135);
  ctx.rotate(Math.PI);
  ctx.fillText('18', 0, 0);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy || 4);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Manages the sky dome, lighting, terrain mesh, functional runway, and horizon fog.
 */
export class Environment {
  constructor(scene, renderer) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.origin = { ...HOME_ORIGIN };
    this.isHomeOrigin = true;

    this._createSky();
    this._createLighting();

    this.satelliteGlobe = new SatelliteTileSystem(this.group, HOME_ORIGIN);

    this.airbasesGroup = new THREE.Group();
    this.airbasesGroup.name = 'AirbasesGroup';
    this.group.add(this.airbasesGroup);

    const runwayTex = this._createRunway(renderer.capabilities.getMaxAnisotropy());
    this.airports = [];
    this.airportById = new Map();
    for (let i = 0; i < AIRBASES.length; i++) {
      const ab = AIRBASES[i];
      const isHome = ab.id === 'KTMP';
      const airport = new Airport(this.airbasesGroup, {
        originX: ab.originX,
        originZ: ab.originZ,
        name: ab.name.replace(/\s+/g, ''),
        runwayTexture: isHome ? null : runwayTex,
        includeRunwayMesh: !isHome
      });
      this.airports.push(airport);
      this.airportById.set(ab.id, airport);
    }
    this.airport = this.airportById.get('KTMP') || this.airports[0];
    this.secondaryAirport = this.airportById.get('KFLC') || this.airports[this.airports.length - 1];
  }

  _createSky() {
    const skyGeo = new THREE.SphereGeometry(28000, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x1f5596) },
        uMidColor: { value: new THREE.Color(0x639fd6) },
        uHorizonColor: { value: new THREE.Color(0xb8d4e8) },
        uGroundColor: { value: new THREE.Color(0x4b5c6a) },
        uAltFactor: { value: 0.0 }
      },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }
      `,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform float uAltFactor;
        varying vec3 vLocalPos;
        void main() {
          float h = normalize(vLocalPos).y;
          vec3 col;
          if (h >= 0.0) {
            float t1 = smoothstep(0.0, 0.22, h);
            float t2 = smoothstep(0.22, 0.85, h);
            col = mix(uHorizonColor, uMidColor, t1);
            col = mix(col, uTopColor, t2);
            // Subtle high-altitude sky darkening
            col = mix(col, col * vec3(0.24, 0.34, 0.56), uAltFactor * smoothstep(0.02, 0.65, h));
          } else {
            col = mix(uHorizonColor, uGroundColor, smoothstep(0.0, -0.18, h));
          }
          gl_FragColor = vec4(col, 1.0);
          #include <logdepthbuf_fragment>
        }
      `
    });

    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.renderOrder = -1;
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);
  }

  _createLighting() {
    const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x4d5c3b, 0.85);
    this.group.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 1.45);
    this.sunLight.position.set(160, 240, 120);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 650;
    const d = 55;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;

    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
    this._sunOffset = new THREE.Vector3(160, 240, 120);
  }

  _createRunway(maxAnisotropy) {
    const centerZ = (RUNWAY_Z_START + RUNWAY_Z_END) * 0.5;

    // Graded gravel shoulder under the runway
    const shoulderGeo = new THREE.PlaneGeometry(RUNWAY_WIDTH + 18, RUNWAY_LENGTH + 90);
    shoulderGeo.rotateX(-Math.PI / 2);
    const shoulderMat = new THREE.MeshLambertMaterial({
      color: 0x52574c,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
    shoulder.position.set(0, 0.04, centerZ);
    shoulder.receiveShadow = true;
    this.airbasesGroup.add(shoulder);

    // Asphalt runway surface
    const runwayGeo = new THREE.PlaneGeometry(RUNWAY_WIDTH, RUNWAY_LENGTH);
    runwayGeo.rotateX(-Math.PI / 2);
    const runwayTex = createRunwayTexture(maxAnisotropy);
    const runwayMat = new THREE.MeshLambertMaterial({
      map: runwayTex,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const runway = new THREE.Mesh(runwayGeo, runwayMat);
    runway.position.set(0, 0.06, centerZ);
    runway.receiveShadow = true;
    this.airbasesGroup.add(runway);
    return runwayTex;
  }

  setOrigin(lat, lon, isHome = false, name = null) {
    this.isHomeOrigin = Boolean(isHome);
    const resolvedName = name || (isHome ? HOME_ORIGIN.name : 'Satellite Region');
    this.origin = { lat, lon, name: resolvedName };
    this.airbasesGroup.visible = this.isHomeOrigin;
    this.satelliteGlobe.setOrigin(lat, lon, resolvedName);
  }

  getGeoCoords(position) {
    const pos = position || { x: 0, z: 0 };
    const geo = localToLatLon(pos.x, pos.z, this.origin);
    return {
      lat: geo.lat,
      lon: geo.lon,
      isHome: this.isHomeOrigin,
      regionName: this.origin.name
    };
  }

  getPapiStatus(aircraftPosition, activeStation = null) {
    if (!this.isHomeOrigin) {
      return { whites: 2, reds: 2, hint: 'N/A', angleDeg: 0, runway: '36' };
    }
    const target = this.airportById.get(activeStation?.id) || this.airport;
    return target.getPapiStatus(aircraftPosition);
  }

  /**
   * Keeps the sky dome centered around the camera, updates streamed curved-Earth
   * satellite tiles, tracks sun shadows on the aircraft, and updates airbase lights.
   */
  update(cameraPosition, aircraftPosition, dt = 0.016, windInfo = null) {
    this.skyDome.position.set(cameraPosition.x, 0, cameraPosition.z);
    if (this.skyDome.material?.uniforms?.uAltFactor) {
      this.skyDome.material.uniforms.uAltFactor.value = THREE.MathUtils.clamp(
        cameraPosition.y / 18000,
        0,
        1
      );
    }

    if (aircraftPosition) {
      this.sunLight.target.position.copy(aircraftPosition);
      this.sunLight.target.updateMatrixWorld();
      this.sunLight.position.copy(aircraftPosition).add(this._sunOffset);
    }

    this.satelliteGlobe.update(cameraPosition, aircraftPosition);

    if (this.airbasesGroup.visible) {
      for (let i = 0; i < this.airports.length; i++) {
        this.airports[i].update(dt, aircraftPosition, windInfo);
      }
    }
  }
}
