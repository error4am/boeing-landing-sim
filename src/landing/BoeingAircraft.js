import * as THREE from 'three';
import {
  heightCanvasToNormalTexture,
  createAirframePanelMaps,
  createTireTreadMaps
} from './PbrMaps.js';

/**
 * Exact tricycle landing gear contact points in aircraft local frame
 * (Forward = -Z, Right = +X, Up = +Y).
 * When gear is extended and uncompressed, wheel bottom kisses y = -3.35 m.
 */
export const GEAR_GEOMETRY = {
  nose: new THREE.Vector3(0, -3.35, -14.2),
  leftMain: new THREE.Vector3(-3.1, -3.35, 1.2),
  rightMain: new THREE.Vector3(3.1, -3.35, 1.2),
  bellyFront: new THREE.Vector3(0, -1.88, -11.0),
  bellyMid: new THREE.Vector3(0, -1.88, 1.2),
  bellyTail: new THREE.Vector3(0, -1.45, 13.5),
  noseWheelRadius: 0.36,
  mainWheelRadius: 0.56
};

// Exact lofted fuselage cross-section stations: [z, rx, ry, yOffset]
const FUSELAGE_STATIONS = [
  [-18.2, 0.04, 0.04, -0.26],
  [-18.0, 0.32, 0.30, -0.24],
  [-17.6, 0.68, 0.62, -0.20],
  [-16.9, 1.06, 0.96, -0.15],
  [-16.0, 1.38, 1.26, -0.09],
  [-15.1, 1.62, 1.56, -0.03], // cockpit windshield brow transition
  [-14.2, 1.78, 1.84, 0.0],
  [-12.8, 1.88, 2.00, 0.0],
  [-8.0, 1.88, 2.01, 0.0],
  [0.0, 1.88, 2.01, 0.0],
  [8.2, 1.88, 2.01, 0.0],
  [10.8, 1.84, 1.94, 0.05],
  [13.2, 1.62, 1.68, 0.18],
  [15.4, 1.26, 1.34, 0.38],
  [17.4, 0.78, 0.88, 0.60],
  [18.8, 0.40, 0.46, 0.74],
  [19.5, 0.22, 0.24, 0.80]
];

function sampleFuselagePoint(z, theta, outset = 0.04) {
  let i = 0;
  while (i < FUSELAGE_STATIONS.length - 2 && z > FUSELAGE_STATIONS[i + 1][0]) i++;
  const a = FUSELAGE_STATIONS[i];
  const b = FUSELAGE_STATIONS[i + 1];
  const t = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0])));
  const rx = a[1] + (b[1] - a[1]) * t;
  const ry = a[2] + (b[2] - a[2]) * t;
  const yOff = a[3] + (b[3] - a[3]) * t;

  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const px = sinT * rx;
  const py = cosT * ry + yOff;
  const nx = sinT / Math.max(0.1, rx);
  const ny = cosT / Math.max(0.1, ry);
  const nLen = Math.hypot(nx, ny) || 1;
  return new THREE.Vector3(px + (nx / nLen) * outset, py + (ny / nLen) * outset, z);
}

/**
 * Builds a single continuous sculpted Boeing 737-800 lofted fuselage from
 * radome tip (z = -18.2) to APU exhaust (z = +19.5) with explicit clean UVs
 * (u = length 0..1, v = circumference 0..1 with v = 0.25/0.75 on left/right sides).
 */
function createLoftedFuselageGeometry() {
  const stations = FUSELAGE_STATIONS;

  const radialSegs = 40;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s < stations.length; s++) {
    const [z, rx, ry, yOff] = stations[s];
    const u = (z - -18.2) / (19.5 - -18.2);
    for (let r = 0; r <= radialSegs; r++) {
      const v = r / radialSegs;
      // theta = 0 is top (+Y), π/2 is right (+X), π is bottom (-Y), 3π/2 is left (-X)
      const theta = v * Math.PI * 2;
      let px = Math.sin(theta) * rx;
      let py = Math.cos(theta) * ry + yOff;
      // Slight flat underside belly typical of Boeing 737 cabin cross-section
      if (Math.cos(theta) < -0.55 && z > -13 && z < 9) {
        py = yOff - ry * 0.96 - (Math.cos(theta) + 0.55) * 0.06;
      }
      positions.push(px, py, z);
      uvs.push(u, 1 - v); // flip V so canvas top = fuselage top
    }
  }

  const stride = radialSegs + 1;
  for (let s = 0; s < stations.length - 1; s++) {
    for (let r = 0; r < radialSegs; r++) {
      const a = s * stride + r;
      const b = (s + 1) * stride + r;
      const c = (s + 1) * stride + (r + 1);
      const d = s * stride + (r + 1);
      // Outward winding around +Z axis: (b-a) x (c-a) = (+Z) x (-Y) = (+X) at right side
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a closed NACA-like cambered airfoil ring (normalized chord x ∈ [0..1]
 * from leading edge to trailing edge, y = camber/thickness).
 */
function sampleAirfoil(pts = 20, thickness = 0.12, camber = 0.025) {
  const ring = [];
  // Upper surface: trailing edge (1) -> leading edge (0)
  for (let i = 0; i < pts; i++) {
    const beta = (i / (pts - 1)) * Math.PI;
    const x = 0.5 * (1 + Math.cos(beta)); // 1 -> 0
    const yt =
      5 * thickness *
      (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1015 * x * x * x * x);
    const yc = camber * (4 * x * (1 - x));
    ring.push([x, yc + yt]);
  }
  // Lower surface: leading edge (0) -> trailing edge (1)
  for (let i = 1; i < pts; i++) {
    const beta = (i / (pts - 1)) * Math.PI;
    const x = 0.5 * (1 - Math.cos(beta)); // 0 -> 1
    const yt =
      5 * thickness *
      (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1015 * x * x * x * x);
    const yc = camber * (4 * x * (1 - x));
    ring.push([x, yc - yt]);
  }
  return ring;
}

/**
 * Lofts a tapered swept airfoil surface between root and tip stations.
 * stations: array of { x, y, zLE, chord, thickness, camber, twistRad }
 * If verticalFin = true, coordinates map airfoil thickness along X and span along Y.
 */
function createLoftedAirfoilGeometry(stations, { verticalFin = false, mirror = false } = {}) {
  const ringPts = sampleAirfoil(16, 1.0, 0.0); // unit thickness & zero base camber
  const ringLen = ringPts.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s < stations.length; s++) {
    const st = stations[s];
    const tSpan = s / Math.max(1, stations.length - 1);
    const twist = st.twistRad || 0;
    const cosT = Math.cos(twist);
    const sinT = Math.sin(twist);

    for (let r = 0; r < ringLen; r++) {
      const [xc, ytUnit] = ringPts[r];
      const camber = st.camber || 0;
      const yc = camber * (4 * xc * (1 - xc));
      const localZ = xc * st.chord;
      const localY = (yc + ytUnit * st.thickness) * st.chord;

      // Apply twist around quarter-chord
      const dz = localZ - st.chord * 0.25;
      const rz = dz * cosT - localY * sinT + st.chord * 0.25;
      const ry = dz * sinT + localY * cosT;

      if (verticalFin) {
        positions.push(ry, st.y, st.zLE + rz);
      } else {
        positions.push(st.x, st.y + ry, st.zLE + rz);
      }
      uvs.push(xc, tSpan);
    }
  }

  for (let s = 0; s < stations.length - 1; s++) {
    for (let r = 0; r < ringLen; r++) {
      const rNext = (r + 1) % ringLen;
      const a = s * ringLen + r;
      const b = (s + 1) * ringLen + r;
      const c = (s + 1) * ringLen + rNext;
      const d = s * ringLen + rNext;
      if (mirror) {
        indices.push(a, c, b);
        indices.push(a, d, c);
      } else {
        // Outward winding on +X wing: (+X) x (-Z) = (+Y) on upper surface
        indices.push(a, b, c);
        indices.push(a, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-res 2048×1024 Boeing 737-800 fuselage livery + bump + roughness maps.
 * v = 0 (top), v = 0.25 (right side), v = 0.5 (belly), v = 0.75 (left side).
 */
function createFuselageMaps() {
  const w = 2048;
  const h = 1024;
  const dCanvas = document.createElement('canvas');
  const bCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const eCanvas = document.createElement('canvas');
  dCanvas.width = bCanvas.width = rCanvas.width = eCanvas.width = w;
  dCanvas.height = bCanvas.height = rCanvas.height = eCanvas.height = h;

  const ctx = dCanvas.getContext('2d');
  const bCtx = bCanvas.getContext('2d');
  const rCtx = rCanvas.getContext('2d');
  const eCtx = eCanvas.getContext('2d');
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Calibrated roughness values (used with roughness: 1.0 on MeshPhysicalMaterial):
  // Clearcoat white ~0.20, metallic belly ~0.38, window glass ~0.06, panel seams ~0.58
  ctx.fillStyle = '#f4f7fb';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#333333';
  rCtx.fillRect(0, 0, w, h);

  // Realistic cool metallic grey lower belly centered at y = 0.5 * h
  const bellyGrad = ctx.createLinearGradient(0, h * 0.36, 0, h * 0.64);
  bellyGrad.addColorStop(0.0, '#d5dde7');
  bellyGrad.addColorStop(0.5, '#b8c4d3');
  bellyGrad.addColorStop(1.0, '#d5dde7');
  ctx.fillStyle = bellyGrad;
  ctx.fillRect(0, h * 0.36, w, h * 0.28);
  rCtx.fillStyle = '#626262';
  rCtx.fillRect(0, h * 0.36, w, h * 0.28);

  // Recessed panel seams, rivet dots & seam roughness lines
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.18)';
  ctx.lineWidth = 2;
  bCtx.strokeStyle = '#3c3c3c';
  bCtx.lineWidth = 2.5;
  rCtx.strokeStyle = '#949494';
  rCtx.lineWidth = 2.5;
  for (let x = 140; x < w - 120; x += 96) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(x, 0);
    bCtx.lineTo(x, h);
    bCtx.stroke();
    rCtx.beginPath();
    rCtx.moveTo(x, 0);
    rCtx.lineTo(x, h);
    rCtx.stroke();

    // Subtle rivet rows flanking vertical fuselage frames
    bCtx.fillStyle = '#484848';
    for (let ry = 16; ry < h; ry += 24) {
      bCtx.fillRect(x + 5, ry, 2, 2);
      bCtx.fillRect(x - 7, ry, 2, 2);
    }
  }

  // Draw crisp symmetrical details on BOTH left (y≈0.75*h) and right (y≈0.25*h) sides
  for (const side of [1, -1]) {
    const centerY = side > 0 ? h * 0.25 : h * 0.75;
    const towardBelly = side > 0 ? 1 : -1;

    // Classic Boeing navy + sky-blue cheatline sweeping down gently at nose & rising at tail
    const stripeY = centerY + towardBelly * 42;
    ctx.fillStyle = '#0c438a';
    ctx.fillRect(195, stripeY - 12, 1620, 22);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(195, stripeY + 12, 1620, 7);

    // Subtle dark-grey belly boundary line
    ctx.fillStyle = 'rgba(12, 67, 138, 0.22)';
    ctx.fillRect(210, stripeY + 22, 1580, 4);

    // Passenger windows (36 oval dark glass panes with thin chrome frames)
    for (let i = 0; i < 36; i++) {
      if (i === 14 || i === 15) continue; // overwing exit spacing
      const wx = 390 + i * 37.5;
      const wy = centerY - towardBelly * 14;
      ctx.fillStyle = '#9aa5b4';
      ctx.beginPath();
      ctx.roundRect(wx - 2, wy - 13, 18, 26, 7);
      ctx.fill();
      ctx.fillStyle = '#132132';
      ctx.beginPath();
      ctx.roundRect(wx, wy - 11, 14, 22, 6);
      ctx.fill();
      bCtx.fillStyle = '#282828';
      bCtx.beginPath();
      bCtx.roundRect(wx, wy - 11, 14, 22, 6);
      bCtx.fill();
      rCtx.fillStyle = '#101010';
      rCtx.beginPath();
      rCtx.roundRect(wx, wy - 11, 14, 22, 6);
      rCtx.fill();
      // Warm amber cabin window glow for Night mode
      eCtx.fillStyle = (i * 7) % 11 === 0 ? '#554422' : '#ffdf9e';
      eCtx.beginPath();
      eCtx.roundRect(wx + 1, wy - 10, 12, 20, 5);
      eCtx.fill();
    }

    // Forward & aft passenger entry doors with recessed normal seams
    for (const dx of [318, 1745]) {
      const dy = centerY - towardBelly * 42;
      const topY = Math.min(dy, dy + towardBelly * 92);
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(dx, topY, 34, 92, 6);
      ctx.stroke();
      bCtx.strokeStyle = '#2a2a2a';
      bCtx.lineWidth = 4;
      bCtx.beginPath();
      bCtx.roundRect(dx, topY, 34, 92, 6);
      bCtx.stroke();
      rCtx.strokeStyle = '#999999';
      rCtx.lineWidth = 3;
      rCtx.beginPath();
      rCtx.roundRect(dx, topY, 34, 92, 6);
      rCtx.stroke();
      ctx.fillStyle = '#172335';
      ctx.fillRect(dx + 12, centerY - towardBelly * 16, 10, 15);
      eCtx.fillStyle = '#ffd58a';
      eCtx.fillRect(dx + 12, centerY - towardBelly * 16, 10, 15);
    }

    // Overwing emergency exit outlines
    for (const ex of [915, 954]) {
      const ey = centerY - towardBelly * 32;
      const topY = Math.min(ey, ey + towardBelly * 62);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(ex, topY, 28, 62);
      bCtx.strokeStyle = '#323232';
      bCtx.lineWidth = 3;
      bCtx.strokeRect(ex, topY, 28, 62);
    }

    // Forward & aft cargo bay doors on lower belly side
    for (const cx of [525, 1345]) {
      const cy = centerY + towardBelly * 82;
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.5)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(cx, cy - 18, 72, 36);
      bCtx.strokeStyle = '#323232';
      bCtx.lineWidth = 3;
      bCtx.strokeRect(cx, cy - 18, 72, 36);
    }

    // Crisp TEMPASS livery title (oriented upright left-to-right on BOTH sides)
    ctx.save();
    ctx.translate(590, centerY - towardBelly * 58);
    ctx.scale(side > 0 ? -1 : 1, side > 0 ? 1 : -1);
    ctx.fillStyle = '#0b3d80';
    ctx.font = 'bold 38px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TEMPASS', 0, 0);
    ctx.restore();
  }

  // Radome nose tip anti-glare grey cap
  ctx.fillStyle = '#e5ebf2';
  ctx.fillRect(0, 0, 68, h);

  const wrap = (canvas, isColor) => {
    const tex = new THREE.CanvasTexture(canvas);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  };
  return {
    map: wrap(dCanvas, true),
    normalMap: heightCanvasToNormalTexture(bCanvas, { strength: 2.2, wrap: false }),
    roughnessMap: wrap(rCanvas, false),
    emissiveMap: wrap(eCanvas, true)
  };
}

function createSmokeTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(248, 250, 252, 0.78)');
  g.addColorStop(0.45, 'rgba(226, 232, 240, 0.36)');
  g.addColorStop(1, 'rgba(226, 232, 240, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function createLightGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function createSpinnerTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1d222b';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 22;
  ctx.beginPath();
  for (let a = 0; a < Math.PI * 3.5; a += 0.1) {
    const r = a * 12;
    const x = size / 2 + Math.cos(a) * r;
    const y = size / 2 + Math.sin(a) * r;
    if (a === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Photorealistic sculpted Boeing 737-800 with continuous lofted fuselage,
 * NACA airfoil wings & empennage, corrected swept vertical stabilizer,
 * flush spoilers, flap track canoe fairings, dynamic wing flex, PBR clearcoat
 * paint & PMREM reflections, CFM56-7B engines, detailed tricycle gear, lights,
 * and touchdown tire smoke.
 */
export class BoeingAircraft {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.glowTex = createLightGlowTexture();

    const panelMaps = createAirframePanelMaps(512, [2, 2]);
    const tireMaps = createTireTreadMaps(256);

    this.materials = {
      white: new THREE.MeshPhysicalMaterial({
        color: 0xf4f7fb,
        normalMap: panelMaps.normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughnessMap: panelMaps.roughnessMap,
        roughness: 0.72,
        metalness: 0.08,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14
      }),
      boeingBlue: new THREE.MeshPhysicalMaterial({
        color: 0x0c438a,
        normalMap: panelMaps.normalMap,
        normalScale: new THREE.Vector2(0.48, 0.48),
        roughnessMap: panelMaps.roughnessMap,
        roughness: 0.68,
        metalness: 0.18,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12
      }),
      skyStripe: new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        roughness: 0.25,
        metalness: 0.1,
        clearcoat: 0.8
      }),
      wingGrey: new THREE.MeshPhysicalMaterial({
        color: 0xd0d7e0,
        normalMap: panelMaps.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: panelMaps.roughnessMap,
        roughness: 1.0,
        metalness: 0.22,
        clearcoat: 0.4,
        clearcoatRoughness: 0.28
      }),
      spoilerGrey: new THREE.MeshStandardMaterial({
        color: 0xc5cdd7,
        normalMap: panelMaps.normalMap,
        normalScale: new THREE.Vector2(0.6, 0.6),
        roughnessMap: panelMaps.roughnessMap,
        roughness: 1.0,
        metalness: 0.24
      }),
      wellDark: new THREE.MeshStandardMaterial({
        color: 0x20262e,
        roughness: 0.85,
        metalness: 0.3
      }),
      polishedAlu: new THREE.MeshStandardMaterial({
        color: 0xe6ecf3,
        roughness: 0.14,
        metalness: 0.94
      }),
      darkMetal: new THREE.MeshStandardMaterial({
        color: 0x2a313b,
        roughness: 0.42,
        metalness: 0.78
      }),
      chrome: new THREE.MeshStandardMaterial({
        color: 0xedf2f7,
        roughness: 0.1,
        metalness: 0.96
      }),
      tire: new THREE.MeshStandardMaterial({
        color: 0x17191d,
        normalMap: tireMaps.normalMap,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughnessMap: tireMaps.roughnessMap,
        roughness: 1.0,
        metalness: 0.04
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x0c1927,
        roughness: 0.06,
        metalness: 0.3,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        reflectivity: 1.0
      })
    };

    this.fanRotors = [];
    this.reverserSleeves = [];
    this.flaps = [];
    this.spoilers = [];
    this.ailerons = [];
    this.elevators = [];
    this.wingFlexGroups = [];
    this.tireMeshes = [];
    this.strobeSprites = [];
    this.beaconSprites = [];
    this.landingBeams = [];
    this.landingSpot = null;
    this.fuselageMat = null;
    this.envMode = 'golden';
    this.lightTimer = 0;
    this.fanAngle = 0;
    this.wheelAngle = 0;
    this._tmpVec = new THREE.Vector3();

    this._buildFuselage();
    this._buildWingsAndEngines();
    this._buildTail();
    this._buildLandingGear();
    this._buildSmokePool();

    this.root.traverse((obj) => {
      if (obj.isMesh && !obj.userData.noShadow) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  _addHalo(parent, x, y, z, color, scale) {
    const mat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.setScalar(scale);
    sp.userData.noShadow = true;
    parent.add(sp);
    return sp;
  }

  _buildFuselage() {
    const maps = createFuselageMaps();
    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: maps.map,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: maps.roughnessMap,
      roughness: 1.0,
      metalness: 0.12,
      clearcoat: 0.82,
      clearcoatRoughness: 0.14,
      emissive: new THREE.Color(0xffdfa0),
      emissiveMap: maps.emissiveMap,
      emissiveIntensity: 0.0
    });
    this.fuselageMat = bodyMat;

    const fuseGeo = createLoftedFuselageGeometry();
    const fuselage = new THREE.Mesh(fuseGeo, bodyMat);
    this.root.add(fuselage);

    // Iconic 6-pane Boeing 737 wraparound cockpit windshield computed directly on
    // the exact lofted nose ellipse surface so every pane hugs the fuselage cleanly.
    const paneDefs = [
      { z: -15.42, theta: 0.24, w: 0.66, h: 0.46, pitchBias: -0.34 },
      { z: -15.42, theta: -0.24, w: 0.66, h: 0.46, pitchBias: -0.34 },
      { z: -14.96, theta: 0.66, w: 0.60, h: 0.42, pitchBias: -0.22 },
      { z: -14.96, theta: -0.66, w: 0.60, h: 0.42, pitchBias: -0.22 },
      { z: -14.34, theta: 0.98, w: 0.56, h: 0.40, pitchBias: -0.10 },
      { z: -14.34, theta: -0.98, w: 0.56, h: 0.40, pitchBias: -0.10 }
    ];
    for (const p of paneDefs) {
      const pos = sampleFuselagePoint(p.z, p.theta, 0.045);
      const center = new THREE.Vector3(0, 0.25, p.z + 1.4);
      const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, 0.08), this.materials.glass);
      m.position.copy(pos);
      m.lookAt(pos.clone().add(pos.clone().sub(center).normalize()));
      m.rotateX(p.pitchBias * 0.22);
      m.userData.noShadow = true;
      this.root.add(m);
    }

    // APU exhaust nozzle at tailcone tip
    const apu = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.26, 0.58, 16).rotateX(Math.PI / 2),
      this.materials.darkMetal
    );
    apu.position.set(0, 0.80, 19.55);
    this.root.add(apu);

    // Sculpted wing-to-body belly fairing
    const fairingGeo = new THREE.BoxGeometry(4.35, 1.38, 11.2, 4, 2, 6);
    const fPos = fairingGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const fz = fPos.getZ(i) / 5.6;
      const taper = 1 - fz * fz * 0.22;
      fPos.setX(i, fPos.getX(i) * taper);
      fPos.setY(i, fPos.getY(i) * (1 - fz * fz * 0.26));
    }
    fairingGeo.computeVertexNormals();
    const fairing = new THREE.Mesh(fairingGeo, this.materials.wingGrey);
    fairing.position.set(0, -1.32, 0.5);
    this.root.add(fairing);

    // VHF dorsal & ventral blade antennas + pitot tubes
    for (const ant of [
      { y: 2.15, z: -6.2, h: 0.45 },
      { y: 2.12, z: 3.4, h: 0.36 },
      { y: -2.06, z: -7.5, h: 0.3 }
    ]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, ant.h, 0.28), this.materials.white);
      blade.position.set(0, ant.y, ant.z);
      blade.rotation.x = ant.y > 0 ? 0.3 : -0.3;
      blade.userData.noShadow = true;
      this.root.add(blade);
    }

    // Flashing red anti-collision beacons (top + belly)
    this.beaconSprites.push(this._addHalo(this.root, 0, 2.22, -2.5, 0xff2222, 3.0));
    this.beaconSprites.push(this._addHalo(this.root, 0, -2.18, 0.5, 0xff2222, 2.6));

    // Wing-root landing light halos + soft gradient volumetric-style landing beams for Night/Rain
    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xfff4d4) },
        uStrength: { value: 0.22 }
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uStrength;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          // vUv.y = 1 near lamp apex, 0 at far open cone end -> smooth fadeout with NO hard cap!
          float distFade = pow(clamp(vUv.y, 0.0, 1.0), 2.1);
          float edgeFade = pow(abs(dot(vNormalV, vViewDir)), 1.35);
          float alpha = distFade * edgeFade * uStrength;
          gl_FragColor = vec4(uColor, alpha);
        }
      `
    });
    const addBeam = (x, y, z, len, radius) => {
      const geo = new THREE.ConeGeometry(radius, len, 18, 1, true);
      geo.translate(0, -len / 2, 0);
      geo.rotateX(Math.PI / 2 - 0.1);
      const beam = new THREE.Mesh(geo, beamMat);
      beam.position.set(x, y, z);
      beam.visible = false;
      beam.userData.noShadow = true;
      this.root.add(beam);
      this.landingBeams.push(beam);
    };
    for (const side of [-1, 1]) {
      this._addHalo(this.root, side * 2.25, -1.05, -4.4, 0xfff8e2, 2.8);
      addBeam(side * 2.25, -1.05, -4.4, 48, 5.4);
    }
    addBeam(0, -2.15, -14.4, 58, 6.2);

    // Real runway-illuminating landing spotlight attached to the nose
    const spot = new THREE.SpotLight(0xfff4d6, 0, 260, 0.44, 0.55, 1.35);
    spot.position.set(0, -1.8, -14.8);
    spot.target.position.set(0, -8.0, -78.0);
    this.root.add(spot);
    this.root.add(spot.target);
    this.landingSpot = spot;
  }

  setEnvironmentMode(envId) {
    this.envMode = envId;
    const isNight = envId === 'night';
    const isRain = envId === 'rain';
    if (this.fuselageMat) {
      this.fuselageMat.emissiveIntensity = isNight ? 1.55 : isRain ? 0.35 : 0.0;
    }
    const beamsOn = isNight || isRain;
    for (const b of this.landingBeams) {
      b.visible = beamsOn;
    }
    if (this.landingSpot) {
      this.landingSpot.intensity = isNight ? 42 : isRain ? 18 : 0;
    }
  }

  _buildWingsAndEngines() {
    for (const side of [-1, 1]) {
      // Dynamic flex group bends upward smoothly under flight G-load & dips on touchdown
      const flexGroup = new THREE.Group();
      flexGroup.position.set(side * 1.75, -0.84, -1.8);
      // 5° upward base dihedral
      const baseDihedral = side * 0.087;
      flexGroup.rotation.z = baseDihedral;
      this.wingFlexGroups.push({ group: flexGroup, side, baseDihedral });

      // Lofted tapered NACA-style cambered airfoil wing (thick at root, thin & sleek at tip!)
      const stations = [
        { x: 0.0, y: 0.0, zLE: -3.2, chord: 7.1, thickness: 0.145, camber: 0.022, twistRad: 0.03 },
        { x: side * 3.8, y: 0.02, zLE: -1.35, chord: 5.3, thickness: 0.125, camber: 0.02, twistRad: 0.015 },
        { x: side * 8.5, y: 0.04, zLE: 1.0, chord: 3.7, thickness: 0.105, camber: 0.016, twistRad: -0.01 },
        { x: side * 13.0, y: 0.06, zLE: 3.25, chord: 2.45, thickness: 0.095, camber: 0.012, twistRad: -0.025 },
        { x: side * 15.9, y: 0.08, zLE: 4.7, chord: 1.72, thickness: 0.088, camber: 0.008, twistRad: -0.035 }
      ];
      const wingGeo = createLoftedAirfoilGeometry(stations, { mirror: side < 0 });
      const wing = new THREE.Mesh(wingGeo, this.materials.wingGrey);
      flexGroup.add(wing);

      // Polished aluminum leading-edge slat trim strip
      const leLen = Math.hypot(15.9, 7.9);
      const slatGeo = new THREE.CylinderGeometry(0.11, 0.06, leLen, 10);
      slatGeo.rotateZ(Math.PI / 2);
      const slat = new THREE.Mesh(slatGeo, this.materials.polishedAlu);
      slat.position.set(side * 7.95, 0.11, 0.78);
      slat.rotation.y = side * -0.46;
      flexGroup.add(slat);

      // 3 sculpted teardrop flap-track canoe fairings under each wing
      for (const canoe of [
        { x: side * 3.5, z: 3.55, len: 3.2, r: 0.22 },
        { x: side * 7.2, z: 4.55, len: 2.7, r: 0.19 },
        { x: side * 10.6, z: 5.5, len: 2.2, r: 0.16 }
      ]) {
        const cGeo = new THREE.CylinderGeometry(canoe.r * 0.45, canoe.r * 0.95, canoe.len, 12);
        cGeo.rotateX(Math.PI / 2);
        const mesh = new THREE.Mesh(cGeo, this.materials.wingGrey);
        mesh.position.set(canoe.x, -0.32, canoe.z);
        mesh.rotation.y = side * 0.05;
        flexGroup.add(mesh);
      }

      // Curved blended Boeing blue winglet
      const wingletGeo = createLoftedAirfoilGeometry(
        [
          { x: side * 15.82, y: 0.08, zLE: 4.72, chord: 1.65, thickness: 0.075, camber: 0 },
          { x: side * 16.05, y: 0.75, zLE: 5.18, chord: 1.25, thickness: 0.068, camber: 0 },
          { x: side * 16.32, y: 1.7, zLE: 5.82, chord: 0.85, thickness: 0.06, camber: 0 },
          { x: side * 16.48, y: 2.55, zLE: 6.28, chord: 0.52, thickness: 0.05, camber: 0 }
        ],
        { mirror: side < 0 }
      );
      const winglet = new THREE.Mesh(wingletGeo, this.materials.boeingBlue);
      flexGroup.add(winglet);

      // Wingtip nav lights (red/green) + bright strobe halos
      const navColor = side > 0 ? 0x22c55e : 0xef4444;
      const navLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 8, 6),
        new THREE.MeshBasicMaterial({ color: navColor })
      );
      navLight.position.set(side * 16.05, 0.25, 4.95);
      navLight.userData.noShadow = true;
      flexGroup.add(navLight);
      this._addHalo(flexGroup, side * 16.05, 0.25, 4.95, navColor, 2.2);

      this.strobeSprites.push(this._addHalo(flexGroup, side * 16.12, 0.3, 6.25, 0xffffff, 4.5));

      // Animated inboard & outboard Fowler trailing-edge flaps
      for (const fDef of [
        { x: side * 3.6, y: 0.0, z: 3.3, w: 4.6, d: 1.45, ry: side * -0.14 },
        { x: side * 8.3, y: 0.02, z: 4.45, w: 4.3, d: 1.22, ry: side * -0.22 }
      ]) {
        const pivot = new THREE.Group();
        pivot.position.set(fDef.x, fDef.y, fDef.z);
        pivot.rotation.y = fDef.ry;
        const flapMesh = new THREE.Mesh(
          new THREE.BoxGeometry(fDef.w, 0.14, fDef.d),
          this.materials.white
        );
        flapMesh.position.set(0, -0.02, fDef.d * 0.45);
        pivot.add(flapMesh);
        flexGroup.add(pivot);
        this.flaps.push({ pivot, baseZ: fDef.z });
      }

      // Flush top-wing spoilers (same grey as wing so they blend cleanly when retracted,
      // exposing dark hydraulic wells when popped upward on touchdown!)
      for (let s = 0; s < 3; s++) {
        const sx = side * (3.2 + s * 2.5);
        const sz = 2.0 + s * 0.65;

        const well = new THREE.Mesh(
          new THREE.BoxGeometry(2.15, 0.025, 0.84),
          this.materials.wellDark
        );
        well.position.set(sx, 0.21 + (2 - s) * 0.025, sz + 0.36);
        well.rotation.y = side * -0.22;
        well.userData.noShadow = true;
        flexGroup.add(well);

        const sPivot = new THREE.Group();
        sPivot.position.set(sx, 0.235 + (2 - s) * 0.025, sz - 0.04);
        sPivot.rotation.y = side * -0.22;
        const sMesh = new THREE.Mesh(
          new THREE.BoxGeometry(2.12, 0.035, 0.82),
          this.materials.spoilerGrey
        );
        sMesh.position.set(0, 0.0, 0.42);
        sPivot.add(sMesh);
        flexGroup.add(sPivot);
        this.spoilers.push(sPivot);
      }

      // Flush outboard aileron
      const aPivot = new THREE.Group();
      aPivot.position.set(side * 12.9, 0.09, 5.45);
      aPivot.rotation.y = side * -0.26;
      const aMesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 0.12, 0.86),
        this.materials.wingGrey
      );
      aMesh.position.set(0, 0, 0.4);
      aPivot.add(aMesh);
      flexGroup.add(aPivot);
      this.ailerons.push({ pivot: aPivot, side });

      // Underwing CFM56-7B turbofan mounted inside wing flex group so it moves with wing flex
      this._buildEngineOnWing(flexGroup, side);

      this.root.add(flexGroup);
    }
  }

  _buildEngineOnWing(flexGroup, side) {
    const eng = new THREE.Group();
    eng.position.set(side * 3.35, -1.08, -0.85);
    eng.rotation.z = -side * 0.087; // keep engine upright vertically

    // Swept aerodynamic pylon tucked cleanly beneath the airfoil wing
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.92, 3.2), this.materials.wingGrey);
    pylon.position.set(0, 0.54, 0.92);
    eng.add(pylon);

    // Sculpted fan cowl (slightly flattened bottom like CFM56-7B)
    const cowlGeo = new THREE.CylinderGeometry(1.13, 1.04, 3.85, 32, 1, true);
    cowlGeo.rotateX(Math.PI / 2);
    cowlGeo.scale(1.0, 0.94, 1.0);
    const cowl = new THREE.Mesh(cowlGeo, this.materials.white);
    eng.add(cowl);

    // Boeing blue nose cowl band
    const bandGeo = new THREE.CylinderGeometry(1.135, 1.135, 0.92, 32, 1, true);
    bandGeo.rotateX(Math.PI / 2);
    bandGeo.scale(1.0, 0.94, 1.0);
    const band = new THREE.Mesh(bandGeo, this.materials.boeingBlue);
    band.position.z = -1.25;
    eng.add(band);

    // Polished chrome intake lip catching real PMREM sky reflections
    const lipGeo = new THREE.TorusGeometry(1.055, 0.135, 16, 36);
    lipGeo.scale(1.0, 0.94, 1.18);
    const lip = new THREE.Mesh(lipGeo, this.materials.chrome);
    lip.position.z = -1.92;
    eng.add(lip);

    // Dark intake barrel
    const innerGeo = new THREE.CylinderGeometry(0.99, 0.96, 1.45, 28, 1, true);
    innerGeo.rotateX(Math.PI / 2);
    const innerMat = new THREE.MeshStandardMaterial({
      color: 0x161b22,
      roughness: 0.65,
      side: THREE.BackSide
    });
    const inner = new THREE.Mesh(innerGeo, innerMat);
    inner.position.z = -1.28;
    inner.userData.noShadow = true;
    eng.add(inner);

    // 22-blade titanium CFM56 fan (instanced: 44 draw calls -> 2) + spiral painted spinner
    const fanGroup = new THREE.Group();
    fanGroup.position.z = -1.46;
    const spinner = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 0.72, 20).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: createSpinnerTexture(), roughness: 0.4, metalness: 0.3 })
    );
    spinner.position.z = -0.22;
    spinner.userData.noShadow = true;
    fanGroup.add(spinner);

    const bladeGeo = new THREE.BoxGeometry(0.14, 0.94, 0.035);
    const bladeInst = new THREE.InstancedMesh(bladeGeo, this.materials.darkMetal, 22);
    const dummy = new THREE.Object3D();
    for (let b = 0; b < 22; b++) {
      const angle = (b / 22) * Math.PI * 2;
      dummy.position.set(Math.sin(angle) * 0.48, Math.cos(angle) * 0.48, 0);
      dummy.rotation.set(0, 0.44, -angle);
      dummy.updateMatrix();
      bladeInst.setMatrixAt(b, dummy.matrix);
    }
    bladeInst.userData.noShadow = true;
    fanGroup.add(bladeInst);
    eng.add(fanGroup);
    this.fanRotors.push(fanGroup);

    // Sliding thrust reverser sleeve
    const revGeo = new THREE.CylinderGeometry(1.07, 0.98, 1.28, 32, 1, true);
    revGeo.rotateX(Math.PI / 2);
    const revSleeve = new THREE.Mesh(revGeo, this.materials.wingGrey);
    revSleeve.position.z = 1.42;
    eng.add(revSleeve);
    this.reverserSleeves.push(revSleeve);

    // Cascade vanes exposed inside when reverser opens
    const cascadeGeo = new THREE.CylinderGeometry(0.95, 0.88, 0.94, 24, 1, true);
    cascadeGeo.rotateX(Math.PI / 2);
    const cascade = new THREE.Mesh(cascadeGeo, this.materials.wellDark);
    cascade.position.z = 1.56;
    eng.add(cascade);

    // Exhaust core nozzle cone
    const exhCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.62, 1.72, 22).rotateX(Math.PI / 2),
      this.materials.darkMetal
    );
    exhCone.position.z = 2.48;
    exhCone.userData.noShadow = true;
    eng.add(exhCone);

    flexGroup.add(eng);
  }

  /**
   * Fixed swept vertical stabilizer with lofted symmetric airfoil cross-section,
   * rising cleanly from dorsal fillet (z = 10.6..18.8, y = 1.2..9.0), NEVER
   * protruding below or behind the tailcone!
   */
  _buildTail() {
    // Swept vertical stabilizer (leading edge slopes cleanly back & up from z=10.6 to z=16.5)
    const finStations = [
      { y: 1.05, zLE: 10.6, chord: 7.4, thickness: 0.085, camber: 0 }, // dorsal base fillet
      { y: 2.35, zLE: 12.2, chord: 5.9, thickness: 0.082, camber: 0 },
      { y: 5.2, zLE: 14.3, chord: 4.1, thickness: 0.078, camber: 0 },
      { y: 8.65, zLE: 16.5, chord: 2.35, thickness: 0.07, camber: 0 }
    ];
    const finGeo = createLoftedAirfoilGeometry(finStations, { verticalFin: true, mirror: true });
    const fin = new THREE.Mesh(finGeo, this.materials.boeingBlue);
    this.root.add(fin);

    // Sleek Boeing sky-blue & white tail accent stripe matching leading sweep
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 4.9), this.materials.skyStripe);
    stripe.position.set(0, 4.4, 15.85);
    stripe.rotation.x = -0.62;
    this.root.add(stripe);

    // Animated flush rudder aligned neatly along trailing edge (z ≈ 18.0 -> 18.85)
    this.rudderPivot = new THREE.Group();
    this.rudderPivot.position.set(0, 4.95, 18.05);
    const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.2, 6.2, 1.05), this.materials.boeingBlue);
    rudder.position.set(0, 0.15, 0.42);
    rudder.rotation.x = -0.11;
    this.rudderPivot.add(rudder);
    this.root.add(this.rudderPivot);

    // Lofted tapered horizontal stabilizers + flush animated elevators
    for (const side of [-1, 1]) {
      const hStations = [
        { x: side * 0.45, y: 0.92, zLE: 13.8, chord: 4.1, thickness: 0.09, camber: -0.008 },
        { x: side * 3.8, y: 1.24, zLE: 15.5, chord: 2.9, thickness: 0.08, camber: -0.006 },
        { x: side * 7.15, y: 1.56, zLE: 17.2, chord: 1.75, thickness: 0.07, camber: -0.004 }
      ];
      const hGeo = createLoftedAirfoilGeometry(hStations, { mirror: side < 0 });
      const hStab = new THREE.Mesh(hGeo, this.materials.wingGrey);
      this.root.add(hStab);

      const ePivot = new THREE.Group();
      ePivot.position.set(side * 3.8, 1.25, 17.7);
      ePivot.rotation.z = side * 0.095;
      ePivot.rotation.y = side * -0.44;
      const elev = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.11, 0.72), this.materials.wingGrey);
      elev.position.set(0, 0, 0.34);
      ePivot.add(elev);
      this.root.add(ePivot);
      this.elevators.push(ePivot);
    }
  }

  _buildWheelPair(radius, width, spacing) {
    const pair = new THREE.Group();
    const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width + 0.03, 16);
    hubGeo.rotateZ(Math.PI / 2);

    for (const s of [-1, 1]) {
      const wheel = new THREE.Group();
      wheel.position.x = s * spacing;
      wheel.add(new THREE.Mesh(tireGeo, this.materials.tire));
      const hub = new THREE.Mesh(hubGeo, this.materials.chrome);
      hub.userData.noShadow = true;
      wheel.add(hub);
      pair.add(wheel);
      this.tireMeshes.push(wheel);
    }
    return pair;
  }

  _buildLandingGear() {
    // Nose gear (hinge y = -1.35 -> wheel bottom y = -3.35)
    this.noseGearPivot = new THREE.Group();
    this.noseGearPivot.position.set(GEAR_GEOMETRY.nose.x, -1.35, GEAR_GEOMETRY.nose.z);
    const noseUpper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.13, 1.25, 14),
      this.materials.white
    );
    noseUpper.position.y = -0.58;
    this.noseGearPivot.add(noseUpper);

    // Torque-link scissor arms
    const nScissor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.24), this.materials.darkMetal);
    nScissor.position.set(0, -1.18, 0.18);
    nScissor.rotation.x = 0.5;
    nScissor.userData.noShadow = true;
    this.noseGearPivot.add(nScissor);

    this.noseLowerGroup = new THREE.Group();
    const nosePiston = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 0.95, 14),
      this.materials.chrome
    );
    nosePiston.position.y = -1.25;
    this.noseLowerGroup.add(nosePiston);

    const noseWheels = this._buildWheelPair(GEAR_GEOMETRY.noseWheelRadius, 0.24, 0.28);
    noseWheels.position.y = -2.0 + GEAR_GEOMETRY.noseWheelRadius;
    this.noseLowerGroup.add(noseWheels);
    this.noseGearPivot.add(this.noseLowerGroup);

    // Nose taxi light + glow halo
    this._addHalo(this.noseGearPivot, 0, -0.78, -0.22, 0xfff8dc, 2.4);

    this.root.add(this.noseGearPivot);

    // Main landing gears (hinge y = -0.95 -> wheel bottom y = -3.35)
    this.mainGears = [];
    for (const side of [-1, 1]) {
      const pos = side < 0 ? GEAR_GEOMETRY.leftMain : GEAR_GEOMETRY.rightMain;
      const pivot = new THREE.Group();
      pivot.position.set(pos.x, -0.95, pos.z);

      const upperStrut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.16, 1.35, 14),
        this.materials.white
      );
      upperStrut.position.y = -0.62;
      pivot.add(upperStrut);

      const sideBrace = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.085, 2.38, 10),
        this.materials.wingGrey
      );
      sideBrace.position.set(-side * 0.92, -0.46, 0);
      sideBrace.rotation.z = side * 0.96;
      pivot.add(sideBrace);

      const scissor = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.55, 0.3), this.materials.darkMetal);
      scissor.position.set(0, -1.28, -0.22);
      scissor.rotation.x = -0.5;
      scissor.userData.noShadow = true;
      pivot.add(scissor);

      const lowerGroup = new THREE.Group();
      const piston = new THREE.Mesh(
        new THREE.CylinderGeometry(0.125, 0.125, 1.05, 14),
        this.materials.chrome
      );
      piston.position.y = -1.45;
      lowerGroup.add(piston);

      const mainWheels = this._buildWheelPair(GEAR_GEOMETRY.mainWheelRadius, 0.36, 0.42);
      mainWheels.position.y = -2.4 + GEAR_GEOMETRY.mainWheelRadius;
      lowerGroup.add(mainWheels);

      pivot.add(lowerGroup);
      this.root.add(pivot);
      this.mainGears.push({ side, pivot, lowerGroup });
    }
  }

  _buildSmokePool() {
    this.smokeTex = createSmokeTexture();
    this.smokeParticles = [];
    const maxCount = 60;
    for (let i = 0; i < maxCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.userData.noShadow = true;
      this.scene.add(sprite);
      this.smokeParticles.push({
        sprite,
        mat,
        active: false,
        age: 0,
        life: 1.6,
        vel: new THREE.Vector3(),
        startScale: 1.5,
        endScale: 9.5
      });
    }
    this.smokeCursor = 0;
  }

  spawnTireSmoke(worldPos, count = 5) {
    for (let i = 0; i < count; i++) {
      const p = this.smokeParticles[this.smokeCursor];
      this.smokeCursor = (this.smokeCursor + 1) % this.smokeParticles.length;
      p.active = true;
      p.age = 0;
      p.life = 1.3 + Math.random() * 1.1;
      p.startScale = 1.6 + Math.random() * 0.8;
      p.endScale = 8.0 + Math.random() * 5.0;
      p.sprite.position.set(
        worldPos.x + (Math.random() - 0.5) * 1.5,
        worldPos.y + 0.35 + Math.random() * 0.3,
        worldPos.z + (Math.random() - 0.5) * 1.5
      );
      p.vel.set(
        (Math.random() - 0.5) * 4.5,
        1.1 + Math.random() * 1.6,
        (Math.random() - 0.5) * 3.2
      );
      p.sprite.scale.setScalar(p.startScale);
      p.sprite.visible = true;
      p.mat.opacity = 0.68;
    }
  }

  updateSmoke(dt) {
    for (const p of this.smokeParticles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - dt * 1.15);
      const scale = p.startScale + (p.endScale - p.startScale) * Math.sqrt(t);
      p.sprite.scale.setScalar(scale);
      p.mat.opacity = (1 - t) * (1 - t) * 0.62;
    }
  }

  clearSmoke() {
    for (const p of this.smokeParticles) {
      p.active = false;
      p.sprite.visible = false;
    }
  }

  syncFromPhysics(state, dt) {
    this.root.position.copy(state.position);
    this.root.quaternion.copy(state.quaternion);

    // Dynamic wing flex (bows up smoothly in flight/flare, flexes down on touchdown!)
    for (const wf of this.wingFlexGroups) {
      wf.group.rotation.z = wf.baseDihedral + wf.side * state.wingFlex;
    }

    // Spinning CFM56-7B fans
    this.fanAngle += (state.engineN1 / 100) * 52 * dt;
    for (const fan of this.fanRotors) {
      fan.rotation.z = this.fanAngle;
    }

    // Sliding thrust reverser sleeves
    for (const sleeve of this.reverserSleeves) {
      sleeve.position.z = 1.42 + state.reverseRatio * 0.64;
    }

    // Subtle ground spray/dust kickup under reverse thrust OR wet runway tire water spray
    if (state.onGround && state.groundSpeedMps > 16) {
      if (state.reverseRatio > 0.45 && Math.random() < 0.38) {
        const dustPos = this._tmpVec.set(0, -2.5, -2.0).applyQuaternion(state.quaternion).add(state.position);
        dustPos.y = Math.max(0.2, dustPos.y);
        this.spawnTireSmoke(dustPos, 1);
      }
      if (this.envMode === 'rain' && Math.random() < 0.65) {
        for (const side of [-3.1, 3.1]) {
          const sprayPos = this._tmpVec.set(side, -3.1, 2.6).applyQuaternion(state.quaternion).add(state.position);
          sprayPos.y = Math.max(0.25, sprayPos.y);
          this.spawnTireSmoke(sprayPos, 1);
        }
      }
    }

    // Fowler trailing-edge flaps
    const flapRad = (state.flapAngleDeg * Math.PI) / 180;
    for (const f of this.flaps) {
      f.pivot.rotation.x = -flapRad * 0.92;
      f.pivot.position.z = f.baseZ + (state.flapAngleDeg / 40) * 0.62;
    }

    // Flush top-wing spoilers pop up cleanly on touchdown
    for (const sp of this.spoilers) {
      sp.rotation.x = state.spoilersDeployed * 0.88;
    }

    // Control surfaces
    for (const a of this.ailerons) {
      a.pivot.rotation.x = state.rollInput * a.side * 0.34;
    }
    for (const e of this.elevators) {
      e.rotation.x = -state.pitchInput * 0.38;
    }
    this.rudderPivot.rotation.y = state.yawInput * 0.34;

    // Retractable landing gear
    const retractAngle = (1 - state.gearExtension) * (Math.PI * 0.52);
    this.noseGearPivot.rotation.x = retractAngle;
    this.noseGearPivot.visible = state.gearExtension > 0.04;
    this.noseGearPivot.rotation.y = state.noseSteerRad * state.gearExtension;
    this.noseLowerGroup.position.y = state.noseCompression;

    for (const g of this.mainGears) {
      g.pivot.rotation.z = -g.side * retractAngle;
      g.pivot.visible = state.gearExtension > 0.04;
      const comp = g.side < 0 ? state.leftMainCompression : state.rightMainCompression;
      g.lowerGroup.position.y = comp;
    }

    if (state.onGround && state.gearExtension > 0.7) {
      this.wheelAngle -= (state.groundSpeedMps / GEAR_GEOMETRY.mainWheelRadius) * dt;
      for (const w of this.tireMeshes) {
        w.rotation.x = this.wheelAngle;
      }
    }

    // Realistic double-flash wingtip strobes & slow red anti-collision beacons
    this.lightTimer = (this.lightTimer + dt) % 1.2;
    const strobeOn =
      (this.lightTimer > 0.0 && this.lightTimer < 0.045) ||
      (this.lightTimer > 0.14 && this.lightTimer < 0.185);
    for (const s of this.strobeSprites) {
      s.material.opacity = strobeOn ? 1.0 : 0.0;
    }
    const beaconOn = this.lightTimer > 0.55 && this.lightTimer < 0.7;
    for (const b of this.beaconSprites) {
      b.material.opacity = beaconOn ? 0.95 : 0.05;
    }

    this.updateSmoke(dt);
  }
}
