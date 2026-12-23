import * as THREE from 'three';

/**
 * Single runway geometry constants (Runway 36 facing -Z).
 */
export const RUNWAY = {
  length: 3000,
  width: 45,
  shoulderWidth: 53,
  startZ: 0, // RWY 36 threshold
  endZ: -3000, // RWY 18 threshold
  centerZ: -1500,
  aimingZ: -300,
  halfWidth: 22.5,
  halfShoulder: 26.5
};

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic hash-based value noise for non-repeating terrain/pasture generation.
 */
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function vnoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x, y, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * vnoise(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

/**
 * Deterministic green terrain elevation function.
 * Strictly flat (0.0 m) inside the runway and approach/departure corridor so the
 * runway never clips and landing gear physics always sit cleanly on y = 0.
 * Smoothly blends into lush rolling valley hills (120–240 m in the far distance).
 */
export function getTerrainHeight(x, z) {
  const dx = Math.max(0, Math.abs(x) - 190);
  let dz = 0;
  if (z > 2600) dz = z - 2600;
  else if (z < -3800) dz = -3800 - z;

  const dist = Math.hypot(dx, dz);
  if (dist <= 0) return 0;

  const nearBlend = smoothstep(0, 1200, dist);
  const farBlend = smoothstep(1000, 4800, dist);

  const rolling =
    Math.sin(x * 0.00085 + 0.35) * Math.cos(z * 0.0008 - 0.15) * 48 +
    Math.sin((x + z * 0.55) * 0.00175) * 26 +
    Math.cos((x * 0.68 - z) * 0.00055 + 1.1) * 42 +
    Math.sin(x * 0.0034 - z * 0.0029) * 10.5;

  const ridges = Math.max(0, Math.sin(x * 0.00042 - 0.8) * Math.cos(z * 0.00039 + 0.5) + 0.45) * 135 * farBlend;
  const valleyRise = nearBlend * 22 + farBlend * 38;

  return Math.max(0, (rolling * 0.65 + valleyRise) * nearBlend + ridges);
}

/**
 * Soft radial additive light halo texture for runway, threshold, PAPI & ALSF-2 lights.
 */
function createGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.18, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.48, 'rgba(255, 255, 255, 0.18)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft cloud puff sprite texture with warm sunlit top and cool blue-grey base.
 */
function createCloudTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const puffs = [
    { x: 128, y: 128, r: 78, a: 0.58 },
    { x: 84, y: 136, r: 58, a: 0.45 },
    { x: 174, y: 136, r: 58, a: 0.45 },
    { x: 108, y: 98, r: 54, a: 0.48 },
    { x: 150, y: 102, r: 52, a: 0.44 }
  ];
  for (const p of puffs) {
    const grad = ctx.createRadialGradient(p.x, p.y - p.r * 0.25, p.r * 0.1, p.x, p.y, p.r);
    grad.addColorStop(0.0, `rgba(255, 252, 245, ${p.a})`);
    grad.addColorStop(0.55, `rgba(232, 238, 246, ${p.a * 0.58})`);
    grad.addColorStop(1.0, 'rgba(205, 218, 235, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Non-repeating 2048×2048 macro countryside pasture/meadow canvas texture
 * mapped once across the entire 16 km × 16 km terrain to eliminate carpet tiling.
 */
function createMacroCountrysideTexture() {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Base warm lush meadow green
  ctx.fillStyle = '#537f3e';
  ctx.fillRect(0, 0, size, size);

  // Subtle multi-tone agricultural pasture patchwork (pure green/olive/sage countryside)
  const palette = [
    '#4d7a38', '#588540', '#608c46', '#466f34',
    '#668a48', '#3f6931', '#5a7e3d', '#6e944e'
  ];

  let seed = 9187;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Large organic fields rotated gently for authentic aerial countryside look
  for (let i = 0; i < 420; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const fw = 36 + rand() * 115;
    const fh = 28 + rand() * 95;
    const angle = (rand() - 0.5) * 0.48 + (rand() > 0.5 ? 0 : 0.18);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
    ctx.globalAlpha = 0.34 + rand() * 0.28;
    ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
    // Faint dark hedgerow border
    if (rand() > 0.42) {
      ctx.strokeStyle = 'rgba(34, 58, 26, 0.28)';
      ctx.lineWidth = 1.5 + rand() * 2.0;
      ctx.strokeRect(-fw / 2, -fh / 2, fw, fh);
    }
    ctx.restore();
  }

  // Organic large-scale hue blotches (moisture & sun variation)
  for (let i = 0; i < 220; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 45 + rand() * 170;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    if (rand() > 0.48) {
      g.addColorStop(0, 'rgba(126, 152, 72, 0.16)');
      g.addColorStop(1, 'rgba(126, 152, 72, 0)');
    } else {
      g.addColorStop(0, 'rgba(36, 68, 30, 0.22)');
      g.addColorStop(1, 'rgba(36, 68, 30, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle mowed lighter-green airfield safety corridor around the single runway
  // World spans x ∈ [-8000, +8000], z ∈ [-8000, +8000]
  const wxToPx = (wx) => ((wx + 8000) / 16000) * size;
  const wzToPx = (wz) => ((wz + 8000) / 16000) * size;
  const corrX0 = wxToPx(-155);
  const corrX1 = wxToPx(155);
  const corrZ0 = wzToPx(-3160);
  const corrZ1 = wzToPx(220);

  const corrGrad = ctx.createLinearGradient(corrX0, 0, corrX1, 0);
  corrGrad.addColorStop(0, 'rgba(104, 138, 66, 0.0)');
  corrGrad.addColorStop(0.18, 'rgba(104, 138, 66, 0.55)');
  corrGrad.addColorStop(0.5, 'rgba(112, 146, 72, 0.65)');
  corrGrad.addColorStop(0.82, 'rgba(104, 138, 66, 0.55)');
  corrGrad.addColorStop(1, 'rgba(104, 138, 66, 0.0)');
  ctx.fillStyle = corrGrad;
  ctx.fillRect(corrX0, corrZ0, corrX1 - corrX0, corrZ1 - corrZ0);

  // Crisp alternating mower lanes closely hugging the runway
  const laneCount = 14;
  const innerX0 = wxToPx(-90);
  const innerW = wxToPx(90) - innerX0;
  for (let i = 0; i < laneCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130, 162, 82, 0.16)' : 'rgba(66, 102, 46, 0.14)';
    ctx.fillRect(innerX0 + (i / laneCount) * innerW, wzToPx(-3080), innerW / laneCount, wzToPx(110) - wzToPx(-3080));
  }

  // Fine noise overlay so even close inspection has no flat plastic paint
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const n = (fbm(x * 0.045, y * 0.045, 2) - 0.5) * 20;
      const idx = (y * size + x) * 4;
      for (const oy of [0, 1]) {
        for (const ox of [0, 1]) {
          const i2 = idx + (oy * size + ox) * 4;
          d[i2] = Math.max(0, Math.min(255, d[i2] + n * 0.85));
          d[i2 + 1] = Math.max(0, Math.min(255, d[i2 + 1] + n));
          d[i2 + 2] = Math.max(0, Math.min(255, d[i2 + 2] + n * 0.65));
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Paired asphalt diffuse, bump & roughness maps so golden afternoon sunlight
 * glints realistically off worn rubber tracks and weathered pavement.
 */
function createAsphaltMaps() {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  diffCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  diffCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const dCtx = diffCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  dCtx.fillStyle = '#32363d';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  const dImg = dCtx.getImageData(0, 0, size, size);
  const bImg = bCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  const dd = dImg.data;
  const bd = bImg.data;
  const rd = rImg.data;

  let seed = 4242;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < dd.length; i += 4) {
    const agg = (rand() - 0.5) * 34;
    const coarse = (rand() - 0.5) * 14;
    const v = agg + coarse;
    dd[i] = Math.max(0, Math.min(255, dd[i] + v));
    dd[i + 1] = Math.max(0, Math.min(255, dd[i + 1] + v));
    dd[i + 2] = Math.max(0, Math.min(255, dd[i + 2] + v * 1.04));

    const bv = Math.max(0, Math.min(255, 128 + agg * 2.2));
    bd[i] = bd[i + 1] = bd[i + 2] = bv;

    const rv = Math.max(130, Math.min(248, 212 - coarse * 2.0));
    rd[i] = rd[i + 1] = rd[i + 2] = rv;
  }
  dCtx.putImageData(dImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle paving lane seams & tar crack lines
  for (let x = 0; x < size; x += 64) {
    dCtx.fillStyle = x % 128 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    dCtx.fillRect(x, 0, 32, size);
    dCtx.fillStyle = 'rgba(18,20,24,0.35)';
    dCtx.fillRect(x, 0, 2, size);
    rCtx.fillStyle = 'rgba(120,120,120,0.32)';
    rCtx.fillRect(x, 0, 3, size);
  }
  // Subtle horizontal concrete/asphalt expansion joints
  for (let y = 0; y < size; y += 128) {
    dCtx.fillStyle = 'rgba(14,16,20,0.28)';
    dCtx.fillRect(0, y, size, 2);
    bCtx.fillStyle = 'rgba(40,40,40,0.5)';
    bCtx.fillRect(0, y, size, 3);
  }

  const wrap = (canvas, isColor) => {
    const tex = new THREE.CanvasTexture(canvas);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 130);
    tex.anisotropy = 8;
    return tex;
  };

  return {
    map: wrap(diffCanvas, true),
    bumpMap: wrap(bumpCanvas, false),
    roughnessMap: wrap(roughCanvas, false)
  };
}

function createRunwayNumberTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  ctx.fillStyle = '#eceff3';
  ctx.font = 'bold 310px "Arial Narrow", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.translate(256, 260);
  ctx.scale(0.86, 1.32);
  ctx.fillText(text, 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createTireMarkTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 512);

  for (let i = 0; i < 240; i++) {
    const u = Math.sin(i * 45.164) * 0.5 + 0.5;
    const spread = (u - 0.5) * 145;
    const x = 128 + spread;
    const w = 2.5 + (i % 7);
    const y0 = ((i * 19) % 100) * 0.9;
    const len = 180 + ((i * 73) % 260);
    const centerBias = 1 - Math.min(1, Math.abs(spread) / 76);
    const alpha = 0.03 + centerBias * centerBias * 0.14;
    const grad = ctx.createLinearGradient(x, y0, x, y0 + len);
    grad.addColorStop(0, 'rgba(8,9,11,0)');
    grad.addColorStop(0.22, `rgba(8,9,11,${alpha.toFixed(3)})`);
    grad.addColorStop(0.75, `rgba(8,9,11,${(alpha * 0.85).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(8,9,11,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - w / 2, y0, w, len);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 22;
  ctx.lineCap = 'butt';

  for (let y = 80; y < 560; y += 140) {
    ctx.beginPath();
    ctx.moveTo(24, y + 120);
    ctx.lineTo(256, y - 55);
    ctx.lineTo(488, y + 120);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Photorealistic golden-afternoon sky, PMREM IBL reflections, drifting 3D cumulus
 * clouds, non-tiling green countryside terrain, and single detailed asphalt runway
 * with ALSF-2 approach lights & PAPI. Strictly no buildings, hangars, or towers.
 */
export class LandingWorld {
  constructor(scene) {
    this.scene = scene;
    this.papiLights = [];
    this.papiAnglesDeg = [3.5, 3.17, 2.83, 2.5];
    // Golden late-afternoon sun (~24° elevation, warm cross-light across Boeing & runway)
    this.sunDir = new THREE.Vector3(0.66, 0.41, 0.63).normalize();
    this.sunOffset = this.sunDir.clone().multiplyScalar(280);

    this.glowTex = createGlowTexture();
    this.cloudGroups = [];
    this.rabbitSprites = [];
    this.rabbitTimer = 0;

    this._buildSky();
    this._buildLighting();
    this._buildClouds();
    this._buildTerrain();
    this._buildRunway();
    this._buildRunwayLights();
    this._buildApproachLights();
    this._buildPapi();
  }

  /**
   * Builds a procedural PMREM sky/sun/meadow environment map so clearcoat paint,
   * chrome engine intake lips, leading edges, and cockpit glass reflect the real sky.
   */
  buildEnvironmentMap(renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const envSkyGeo = new THREE.SphereGeometry(50, 32, 18);
    const envSkyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        sunDir: { value: this.sunDir }
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 sunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 zenith = vec3(0.16, 0.38, 0.72);
          vec3 horizon = vec3(0.95, 0.90, 0.82);
          vec3 ground = vec3(0.24, 0.34, 0.18);
          vec3 col = h >= 0.0
            ? mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.58))
            : mix(horizon * 0.65, ground, pow(clamp(-h, 0.0, 1.0), 0.45));
          float sunDot = max(dot(d, sunDir), 0.0);
          col += vec3(3.2, 2.5, 1.7) * pow(sunDot, 120.0);
          col += vec3(0.9, 0.65, 0.4) * pow(sunDot, 10.0) * 0.45;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    envScene.add(new THREE.Mesh(envSkyGeo, envSkyMat));

    const envRT = pmrem.fromScene(envScene, 0.02);
    this.scene.environment = envRT.texture;
    envSkyGeo.dispose();
    envSkyMat.dispose();
    pmrem.dispose();
  }

  _buildSky() {
    this.scene.fog = new THREE.FogExp2(0xd8e2ea, 0.000115);

    const skyGeo = new THREE.SphereGeometry(11500, 48, 28);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1f5ca8) },
        midColor: { value: new THREE.Color(0x69a4dc) },
        horizonColor: { value: new THREE.Color(0xe6dfd3) },
        sunColor: { value: new THREE.Color(0xfff0d1) },
        sunDir: { value: this.sunDir }
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
          col = mix(col, topColor, smoothstep(0.20, 0.85, h));

          // Warm Mie scattering band toward afternoon sun
          float sunDot = max(dot(dir, sunDir), 0.0);
          float horizonBand = pow(1.0 - h, 4.0);
          col += vec3(0.95, 0.72, 0.45) * horizonBand * (0.14 + pow(sunDot, 3.0) * 0.34);
          col += sunColor * pow(sunDot, 16.0) * 0.22;
          col += vec3(1.0, 0.96, 0.88) * pow(sunDot, 320.0) * 1.4;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(sky);
  }

  _buildLighting() {
    const hemi = new THREE.HemisphereLight(0xc2dcfa, 0x4f6d3b, 0.82);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe9c7, 2.55);
    sun.position.copy(this.sunOffset);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 40;
    sun.shadow.camera.far = 750;
    sun.shadow.camera.left = -62;
    sun.shadow.camera.right = 62;
    sun.shadow.camera.top = 62;
    sun.shadow.camera.bottom = -62;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    const skyFill = new THREE.DirectionalLight(0xaad0f5, 0.52);
    skyFill.position.set(-160, 110, -130);
    this.scene.add(skyFill);
  }

  _buildClouds() {
    const cloudTex = createCloudTexture();
    let seed = 7711;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const count = 42;
    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      const x = (rand() - 0.5) * 11500;
      const y = 980 + rand() * 820;
      const z = (rand() - 0.5) * 11500 - 1000;
      group.position.set(x, y, z);

      const puffCount = 3 + Math.floor(rand() * 4);
      for (let p = 0; p < puffCount; p++) {
        const mat = new THREE.SpriteMaterial({
          map: cloudTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.72 + rand() * 0.18,
          depthWrite: false
        });
        const sp = new THREE.Sprite(mat);
        const w = 380 + rand() * 440;
        const h = w * (0.34 + rand() * 0.14);
        sp.scale.set(w, h, 1);
        sp.position.set(
          (rand() - 0.5) * 420,
          (rand() - 0.5) * 90,
          (rand() - 0.5) * 260
        );
        group.add(sp);
      }

      this.scene.add(group);
      this.cloudGroups.push({ group, speed: 6 + rand() * 8 });
    }
  }

  _buildTerrain() {
    const size = 16000;
    const segs = 220;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const lowCol = new THREE.Color(0x9bb087);
    const midCol = new THREE.Color(0x8fa87b);
    const highCol = new THREE.Color(0x6d8464);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      if (y < 32) {
        c.lerpColors(lowCol, midCol, y / 32);
      } else {
        c.lerpColors(midCol, highCol, Math.min(1, (y - 32) / 140));
      }
      // Subtle brighten right around the mowed airfield strip
      if (Math.abs(x) < 130 && z < 160 && z > -3120) {
        c.multiplyScalar(1.06);
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const macroTex = createMacroCountrysideTexture();
    const mat = new THREE.MeshStandardMaterial({
      map: macroTex,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0
    });

    // Inject world-space multi-scale micro-grass detail shader to remove all flatness
    // close to the ground while staying seamless with zero tiling from high altitude.
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTerrainWorld;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrainWorld;
           float tHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
           }
           float tNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
               mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           float distCam = length(vTerrainWorld.xz - cameraPosition.xz);
           float nBroad = tNoise(vTerrainWorld.xz * 0.012);
           float nMed = tNoise(vTerrainWorld.xz * 0.095);
           float nFine = tNoise(vTerrainWorld.xz * 0.65);
           float nearMask = 1.0 - smoothstep(180.0, 1600.0, distCam);
           float detail = (nBroad - 0.5) * 0.16 + (nMed - 0.5) * 0.18 * (0.35 + 0.65 * nearMask) + (nFine - 0.5) * 0.14 * nearMask;
           diffuseColor.rgb *= (1.0 + detail);
           // Slight warm sunlit highlight variation across meadows
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 1.03, 0.88), smoothstep(0.58, 0.92, nBroad) * 0.25);`
        );
    };

    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);
  }

  _buildRunway() {
    const { length, width, shoulderWidth, centerZ } = RUNWAY;

    // Graded turf/gravel perimeter transition around shoulder
    const gravelGeo = new THREE.PlaneGeometry(shoulderWidth + 14, length + 210);
    gravelGeo.rotateX(-Math.PI / 2);
    const gravelMat = new THREE.MeshStandardMaterial({
      color: 0x5c5b50,
      roughness: 0.98,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    const gravel = new THREE.Mesh(gravelGeo, gravelMat);
    gravel.position.set(0, 0.01, centerZ);
    gravel.receiveShadow = true;
    this.scene.add(gravel);

    // Paved asphalt shoulder / blast pad perimeter
    const shoulderGeo = new THREE.PlaneGeometry(shoulderWidth, length + 140);
    shoulderGeo.rotateX(-Math.PI / 2);
    const shoulderMat = new THREE.MeshStandardMaterial({
      color: 0x3b3f47,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
    shoulder.position.set(0, 0.016, centerZ);
    shoulder.receiveShadow = true;
    this.scene.add(shoulder);

    // Main weathered asphalt runway surface with bump + roughness maps
    const asphaltMaps = createAsphaltMaps();
    const rwyGeo = new THREE.PlaneGeometry(width, length);
    rwyGeo.rotateX(-Math.PI / 2);
    const rwyMat = new THREE.MeshStandardMaterial({
      map: asphaltMaps.map,
      bumpMap: asphaltMaps.bumpMap,
      bumpScale: 0.06,
      roughnessMap: asphaltMaps.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
    const runway = new THREE.Mesh(rwyGeo, rwyMat);
    runway.position.set(0, 0.026, centerZ);
    runway.receiveShadow = true;
    this.scene.add(runway);

    // Lighter concrete touchdown threshold aprons at both ends
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x62676f,
      roughness: 0.86,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4
    });
    for (const tz of [-16, -2984]) {
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(width - 1, 32).rotateX(-Math.PI / 2), concreteMat);
      apron.position.set(0, 0.029, tz);
      apron.receiveShadow = true;
      this.scene.add(apron);
    }

    // Yellow overrun blastpad chevrons at both ends
    const chevTex = createChevronTexture();
    const chevMat = new THREE.MeshStandardMaterial({
      map: chevTex,
      transparent: true,
      roughness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5
    });
    const chev36 = new THREE.Mesh(new THREE.PlaneGeometry(width - 6, 56).rotateX(-Math.PI / 2), chevMat);
    chev36.position.set(0, 0.031, RUNWAY.startZ + 32);
    chev36.receiveShadow = true;
    this.scene.add(chev36);

    const chev18 = new THREE.Mesh(new THREE.PlaneGeometry(width - 6, 56).rotateX(-Math.PI / 2), chevMat);
    chev18.rotation.y = Math.PI;
    chev18.position.set(0, 0.031, RUNWAY.endZ - 32);
    chev18.receiveShadow = true;
    this.scene.add(chev18);

    // Shared crisp white paint material
    const paintMat = new THREE.MeshStandardMaterial({
      color: 0xf1f3f6,
      roughness: 0.74,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6
    });

    const addMark = (w, l, x, z, y = 0.034) => {
      const geo = new THREE.PlaneGeometry(w, l);
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, paintMat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.scene.add(m);
    };

    // Side edge lines
    addMark(0.95, length - 4, -RUNWAY.halfWidth + 1.0, centerZ);
    addMark(0.95, length - 4, RUNWAY.halfWidth - 1.0, centerZ);

    // Threshold end bars
    addMark(width - 2.0, 2.2, 0, RUNWAY.startZ - 2.1);
    addMark(width - 2.0, 2.2, 0, RUNWAY.endZ + 2.1);

    // 12-bar ICAO piano keys at both thresholds
    const keys12 = [-18.5, -15.3, -12.1, -8.9, -5.7, -2.5, 2.5, 5.7, 8.9, 12.1, 15.3, 18.5];
    for (const kx of keys12) {
      addMark(1.75, 30, kx, RUNWAY.startZ - 22);
      addMark(1.75, 30, kx, RUNWAY.endZ + 22);
    }

    // Runway numbers "36" and "18"
    const num36 = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 22).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: createRunwayNumberTexture('36'),
        transparent: true,
        roughness: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -7,
        polygonOffsetUnits: -7
      })
    );
    num36.position.set(0, 0.038, RUNWAY.startZ - 58);
    num36.receiveShadow = true;
    this.scene.add(num36);

    const num18 = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 22).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: createRunwayNumberTexture('18'),
        transparent: true,
        roughness: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -7,
        polygonOffsetUnits: -7
      })
    );
    num18.rotation.y = Math.PI;
    num18.position.set(0, 0.038, RUNWAY.endZ + 58);
    num18.receiveShadow = true;
    this.scene.add(num18);

    // Dashed centerline (30m dash / 20m gap)
    for (let z = -95; z >= -2905; z -= 50) {
      addMark(0.95, 30, 0, z);
    }

    // Aiming point bars (300m from each threshold)
    for (const aimZ of [-300, -2700]) {
      addMark(7.2, 45, -10.2, aimZ);
      addMark(7.2, 45, 10.2, aimZ);
    }

    // Touchdown zone bars (150, 450, 600, 750, 900 m)
    const tdzDists = [150, 450, 600, 750, 900];
    for (const d of tdzDists) {
      const numBars = d <= 150 ? 3 : d <= 600 ? 2 : 1;
      for (const side of [-1, 1]) {
        for (let b = 0; b < numBars; b++) {
          const x = side * (7.2 + b * 3.1);
          addMark(1.75, 22.5, x, RUNWAY.startZ - d);
          addMark(1.75, 22.5, x, RUNWAY.endZ + d);
        }
      }
    }

    // Multi-layered dark tire rubber skid marks in touchdown zones
    const tireTex = createTireMarkTexture();
    const tireMat = new THREE.MeshBasicMaterial({
      map: tireTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -8
    });
    const tire36 = new THREE.Mesh(new THREE.PlaneGeometry(22, 620).rotateX(-Math.PI / 2), tireMat);
    tire36.position.set(0, 0.036, -480);
    this.scene.add(tire36);

    const tire18 = new THREE.Mesh(new THREE.PlaneGeometry(22, 620).rotateX(-Math.PI / 2), tireMat);
    tire18.rotation.y = Math.PI;
    tire18.position.set(0, 0.036, -2520);
    this.scene.add(tire18);
  }

  _addGlowSprite(x, y, z, color, scale) {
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
    this.scene.add(sp);
    return sp;
  }

  _buildRunwayLights() {
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xfff8df });
    const greenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const redMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });

    const bulbGeo = new THREE.SphereGeometry(0.24, 8, 6);
    const postGeo = new THREE.CylinderGeometry(0.05, 0.07, 0.42, 6);

    const edgeCount = Math.floor(RUNWAY.length / 60) + 1;
    const whiteInst = new THREE.InstancedMesh(bulbGeo, whiteMat, edgeCount * 2);
    const postInst = new THREE.InstancedMesh(postGeo, postMat, edgeCount * 2);
    const dummy = new THREE.Object3D();

    let idx = 0;
    for (let z = RUNWAY.startZ; z >= RUNWAY.endZ; z -= 60) {
      for (const side of [-1, 1]) {
        const lx = side * (RUNWAY.halfShoulder - 0.5);
        const isCautionZone = z < -2400;
        dummy.position.set(lx, 0.21, z);
        dummy.updateMatrix();
        postInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(lx, 0.46, z);
        dummy.updateMatrix();
        whiteInst.setMatrixAt(idx, dummy.matrix);
        idx++;

        // Soft glowing light halo
        this._addGlowSprite(lx, 0.5, z, isCautionZone ? 0xffc857 : 0xfff3c9, 3.2);
      }
    }
    this.scene.add(postInst);
    this.scene.add(whiteInst);

    // Threshold green lights (RWY 36) and red end lights (RWY 18)
    for (let x = -22; x <= 22; x += 4.4) {
      const g = new THREE.Mesh(bulbGeo, greenMat);
      g.position.set(x, 0.34, RUNWAY.startZ + 0.6);
      this.scene.add(g);
      this._addGlowSprite(x, 0.38, RUNWAY.startZ + 0.6, 0x34d399, 4.2);

      const r = new THREE.Mesh(bulbGeo, redMat);
      r.position.set(x, 0.34, RUNWAY.endZ - 0.6);
      this.scene.add(r);
      this._addGlowSprite(x, 0.38, RUNWAY.endZ - 0.6, 0xff4444, 4.2);
    }
  }

  /**
   * ALSF-2 / MALSR Approach Lighting System extending 720m south of Runway 36
   * with crossbars, red side-row bars, and an animated sequenced "rabbit" strobe.
   */
  _buildApproachLights() {
    const stanchionMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78 });
    const barGeo = new THREE.BoxGeometry(4.4, 0.14, 0.18);

    // White centerline 5-light bars every 30m from z = +30 to +720
    for (let z = 30; z <= 720; z += 30) {
      const bar = new THREE.Mesh(barGeo, stanchionMat);
      bar.position.set(0, 0.65, z);
      this.scene.add(bar);

      for (const lx of [-1.8, 0, 1.8]) {
        this._addGlowSprite(lx, 0.78, z, 0xfff7e0, 4.0);
      }

      // Red side-row terminating bars close to threshold (z = 30..270)
      if (z <= 270) {
        for (const side of [-1, 1]) {
          this._addGlowSprite(side * 12.2, 0.72, z, 0xff3b3b, 3.8);
          this._addGlowSprite(side * 14.0, 0.72, z, 0xff3b3b, 3.8);
        }
      }

      // Sequenced flashing "rabbit" strobe lights (from z = 720 marching inward to z = 60)
      if (z >= 60 && z % 60 === 0) {
        const sp = this._addGlowSprite(0, 0.92, z, 0xffffff, 11.5);
        sp.material.opacity = 0;
        this.rabbitSprites.push({ sprite: sp, z });
      }
    }

    // Wide 300m decision crossbar (z = +300)
    for (let x = -18; x <= 18; x += 3.0) {
      if (Math.abs(x) < 3) continue;
      this._addGlowSprite(x, 0.78, 300, 0xfff7e0, 4.2);
    }

    // Sort rabbit strobes outer (720) -> inner (60)
    this.rabbitSprites.sort((a, b) => b.z - a.z);
  }

  _buildPapi() {
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 });
    const housingGeo = new THREE.BoxGeometry(1.75, 0.7, 1.05);
    const lensGeo = new THREE.CircleGeometry(0.42, 16);

    for (let i = 0; i < 4; i++) {
      const x = -32 - i * 4.5;
      const z = RUNWAY.aimingZ;

      const box = new THREE.Mesh(housingGeo, housingMat);
      box.position.set(x, 0.58, z);
      this.scene.add(box);

      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const lens = new THREE.Mesh(lensGeo, mat);
      lens.position.set(x, 0.6, z + 0.55);
      this.scene.add(lens);

      const halo = this._addGlowSprite(x, 0.6, z + 0.75, 0xffffff, 7.5);
      this.papiLights.push({ mesh: lens, mat, halo, isWhite: true });
    }
  }

  update(dt, aircraftPos) {
    // Keep crisp sun shadow frustum centered around the Boeing
    this.sun.position.set(
      aircraftPos.x + this.sunOffset.x,
      Math.max(40, aircraftPos.y) + this.sunOffset.y,
      aircraftPos.z + this.sunOffset.z
    );
    this.sun.target.position.set(aircraftPos.x, 0, aircraftPos.z);
    this.sun.target.updateMatrixWorld();

    // Gentle cloud drift
    for (const c of this.cloudGroups) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > 6200) c.group.position.x = -6200;
    }

    // Sequenced ALSF-2 "rabbit" strobe marching toward RWY 36 threshold every 0.5s
    if (this.rabbitSprites.length > 0) {
      this.rabbitTimer = (this.rabbitTimer + dt) % 0.65;
      const headIdx = (this.rabbitTimer / 0.65) * (this.rabbitSprites.length + 2);
      for (let i = 0; i < this.rabbitSprites.length; i++) {
        const d = headIdx - i;
        const glow = d >= 0 && d < 1.35 ? Math.max(0, 1 - d / 1.35) : 0;
        this.rabbitSprites[i].sprite.material.opacity = glow * glow;
      }
    }
  }

  updatePapi(aircraftPos) {
    const dz = aircraftPos.z - RUNWAY.aimingZ;
    const dx = aircraftPos.x;
    const dist = Math.max(10, Math.hypot(dx, dz));
    const angleDeg = dz > 5 ? (Math.atan2(aircraftPos.y, dist) * 180) / Math.PI : 3.0;

    const status = [];
    for (let i = 0; i < 4; i++) {
      const isWhite = angleDeg >= this.papiAnglesDeg[i];
      const light = this.papiLights[i];
      if (light.isWhite !== isWhite) {
        light.isWhite = isWhite;
        light.mat.color.setHex(isWhite ? 0xffffff : 0xff2b2b);
        light.halo.material.color.setHex(isWhite ? 0xfff8e6 : 0xff3333);
      }
      status.push(isWhite);
    }
    return { status, angleDeg };
  }
}
