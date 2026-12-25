import * as THREE from 'three';
import { createNoise } from './ProceduralNoise.js';

/**
 * Converts a grayscale height canvas into a true tangent-space RGB normal map
 * using a 3x3 Sobel filter. Normal maps stay in Linear (NoColorSpace) encoding.
 */
export function heightCanvasToNormalTexture(
  canvas,
  { strength = 2.0, repeat = [1, 1], wrap = true } = {}
) {
  const w = canvas.width;
  const h = canvas.height;
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x, y) => {
    const sx = wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const sy = wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return src[(sy * w + sx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = dy * strength; // OpenGL +Y tangent up
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(outImg, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 8;
  return tex;
}

function finalizeTexture(canvas, { isColor = false, repeat = [1, 1], wrap = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Tileable directional turf / blade / soil normal + roughness maps for the green terrain.
 * Dewy grass blades sit around 0.72–0.85 roughness; soil/thatch sits matte at 0.94–1.0.
 */
export function createGrassDetailMaps(size = 512) {
  const hCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  hCanvas.width = rCanvas.width = size;
  hCanvas.height = rCanvas.height = size;
  const hCtx = hCanvas.getContext('2d');
  const rCtx = rCanvas.getContext('2d');

  const hImg = hCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const hd = hImg.data;
  const rd = rImg.data;

  const noise = createNoise(31337);
  const tau = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Seamless toroidal sampling approximations via sin/cos projection for crisp tiling
      const cx = Math.cos(u * tau);
      const sx = Math.sin(u * tau);
      const cy = Math.cos(v * tau);
      const sy = Math.sin(v * tau);

      const turf =
        noise.fbm2D(cx * 2.4 + 4.1, cy * 2.4 + 1.7, { octaves: 3 }) * 0.45 +
        noise.fbm2D(sx * 3.8 + 8.3, sy * 3.8 + 5.2, { octaves: 3 }) * 0.35 +
        noise.noise2D(u * 26.0, v * 26.0) * 0.2;

      const tuft = Math.sin((u * 18 + turf * 1.4) * tau) * Math.cos((v * 18 - turf * 1.2) * tau) * 0.14;
      const hVal = Math.max(0, Math.min(255, Math.round(128 + (turf + tuft) * 115)));

      // Blades (high) are slightly smoother/dewier (~0.76), soil hollows (low) are matte (~0.98)
      const rNorm = 0.98 - (hVal / 255) * 0.22;
      const rVal = Math.max(178, Math.min(255, Math.round(rNorm * 255)));

      const i = (y * size + x) * 4;
      hd[i] = hd[i + 1] = hd[i + 2] = hVal;
      hd[i + 3] = 255;
      rd[i] = rd[i + 1] = rd[i + 2] = rVal;
      rd[i + 3] = 255;
    }
  }
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Fine blade micro-strokes on both height and roughness for close-up ground detail
  let s = 8821;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  hCtx.lineWidth = 1.2;
  rCtx.lineWidth = 1.2;
  for (let k = 0; k < 2200; k++) {
    const bx = rand() * size;
    const by = rand() * size;
    const len = 3 + rand() * 7;
    const ang = (rand() - 0.5) * 1.6 - Math.PI * 0.5;
    const ex = bx + Math.cos(ang) * len;
    const ey = by + Math.sin(ang) * len;
    hCtx.strokeStyle = rand() > 0.35 ? 'rgba(218,218,218,0.28)' : 'rgba(65,65,65,0.24)';
    hCtx.beginPath();
    hCtx.moveTo(bx, by);
    hCtx.lineTo(ex, ey);
    hCtx.stroke();

    rCtx.strokeStyle = rand() > 0.4 ? 'rgba(182,182,182,0.28)' : 'rgba(248,248,248,0.22)';
    rCtx.beginPath();
    rCtx.moveTo(bx, by);
    rCtx.lineTo(ex, ey);
    rCtx.stroke();
  }

  return {
    normalMap: heightCanvasToNormalTexture(hCanvas, { strength: 2.35, wrap: true }),
    roughnessMap: finalizeTexture(rCanvas, { isColor: false, wrap: true })
  };
}

/**
 * Paired diffuse, Sobel tangent-space normal & calibrated roughness maps for
 * weathered runway asphalt (aggregate 0.86–0.96, worn wheel tracks & tar seams 0.48–0.68).
 */
export function createAsphaltPbrMaps(size = 512, repeat = [3, 130]) {
  const dCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  dCanvas.width = hCanvas.width = rCanvas.width = size;
  dCanvas.height = hCanvas.height = rCanvas.height = size;

  const dCtx = dCanvas.getContext('2d');
  const hCtx = hCanvas.getContext('2d');
  const rCtx = rCanvas.getContext('2d');

  const dImg = dCtx.createImageData(size, size);
  const hImg = hCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const dd = dImg.data;
  const hd = hImg.data;
  const rd = rImg.data;

  const asphaltNoise = createNoise(4242);
  let seed = 4242;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const agg = (rand() - 0.5) * 38;
      const pebble = asphaltNoise.noise2D((x / size) * 48, (y / size) * 48) * 18;
      const stain = asphaltNoise.fbm2D((x / size) * 6.0, (y / size) * 6.0, { octaves: 3 }) * 24;

      const base = 52 + agg * 0.65 + stain * 0.85;
      dd[i] = Math.max(20, Math.min(110, base));
      dd[i + 1] = Math.max(22, Math.min(112, base + 2));
      dd[i + 2] = Math.max(26, Math.min(118, base + 6));
      dd[i + 3] = 255;

      const hv = Math.max(0, Math.min(255, 128 + agg * 1.9 + pebble * 1.6 + stain * 0.5));
      hd[i] = hd[i + 1] = hd[i + 2] = hv;
      hd[i + 3] = 255;

      // Coarse aggregate is matte (~0.92), smooth stained patches drop to ~0.72
      const rv = Math.max(155, Math.min(248, 228 - stain * 2.1 + agg * 0.45));
      rd[i] = rd[i + 1] = rd[i + 2] = rv;
      rd[i + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Longitudinal paving lane seams & smoother glossy tar sealants
  for (let x = 0; x < size; x += 64) {
    dCtx.fillStyle = x % 128 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    dCtx.fillRect(x, 0, 32, size);
    dCtx.fillStyle = 'rgba(14,16,20,0.52)';
    dCtx.fillRect(x, 0, 2, size);

    hCtx.fillStyle = 'rgba(42,42,42,0.8)';
    hCtx.fillRect(x, 0, 3, size);

    // Glossy tar seam catches afternoon sun at grazing angles!
    rCtx.fillStyle = 'rgba(122,122,122,0.85)';
    rCtx.fillRect(x, 0, 3, size);
  }

  // Subtle worn wheel polish along paving strips
  for (const wx of [192, 320]) {
    const wg = rCtx.createLinearGradient(wx - 42, 0, wx + 42, 0);
    wg.addColorStop(0, 'rgba(145,145,145,0)');
    wg.addColorStop(0.5, 'rgba(135,135,135,0.45)');
    wg.addColorStop(1, 'rgba(145,145,145,0)');
    rCtx.fillStyle = wg;
    rCtx.fillRect(wx - 42, 0, 84, size);
  }

  // Horizontal expansion joints
  for (let y = 0; y < size; y += 128) {
    dCtx.fillStyle = 'rgba(12,14,18,0.4)';
    dCtx.fillRect(0, y, size, 2);
    hCtx.fillStyle = 'rgba(28,28,28,0.9)';
    hCtx.fillRect(0, y, size, 3);
    rCtx.fillStyle = 'rgba(130,130,130,0.65)';
    rCtx.fillRect(0, y, size, 3);
  }

  return {
    map: finalizeTexture(dCanvas, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hCanvas, { strength: 2.8, repeat }),
    roughnessMap: finalizeTexture(rCanvas, { isColor: false, repeat })
  };
}

/**
 * Paired concrete slab diffuse, grooved normal & roughness maps for
 * Runway 36 / 18 threshold aprons and shoulders.
 */
export function createConcretePbrMaps(size = 256, repeat = [6, 4]) {
  const dCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  dCanvas.width = hCanvas.width = rCanvas.width = size;
  dCanvas.height = hCanvas.height = rCanvas.height = size;

  const dCtx = dCanvas.getContext('2d');
  const hCtx = hCanvas.getContext('2d');
  const rCtx = rCanvas.getContext('2d');

  const dImg = dCtx.createImageData(size, size);
  const hImg = hCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const noise = createNoise(6109);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const f = noise.fbm2D((x / size) * 8, (y / size) * 8, { octaves: 3 });
      const micro = noise.noise2D((x / size) * 32, (y / size) * 32);
      const d = Math.max(70, Math.min(138, 102 + f * 18 + micro * 8));
      dImg.data[i] = d;
      dImg.data[i + 1] = d + 2;
      dImg.data[i + 2] = d + 5;
      dImg.data[i + 3] = 255;

      const h = Math.max(0, Math.min(255, 134 + f * 22 + micro * 28));
      hImg.data[i] = hImg.data[i + 1] = hImg.data[i + 2] = h;
      hImg.data[i + 3] = 255;

      const r = Math.max(175, Math.min(248, 218 - f * 24));
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = r;
      rImg.data[i + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Crisp concrete slab expansion grid & anti-skid brush grooves
  for (let k = 0; k < size; k += 64) {
    dCtx.fillStyle = 'rgba(30,34,40,0.45)';
    dCtx.fillRect(k, 0, 2, size);
    dCtx.fillRect(0, k, size, 2);

    hCtx.fillStyle = 'rgba(36,36,36,0.9)';
    hCtx.fillRect(k, 0, 2, size);
    hCtx.fillRect(0, k, size, 2);

    rCtx.fillStyle = 'rgba(158,158,158,0.75)';
    rCtx.fillRect(k, 0, 2, size);
    rCtx.fillRect(0, k, size, 2);
  }

  return {
    map: finalizeTexture(dCanvas, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hCanvas, { strength: 2.2, repeat }),
    roughnessMap: finalizeTexture(rCanvas, { isColor: false, repeat })
  };
}

/**
 * Aerospace riveted sheet-metal panel normal + brushed roughness maps
 * for Boeing 737-800 wings, stabilizers, tailfin, and engine nacelles.
 */
export function createAirframePanelMaps(size = 512, repeat = [2, 2]) {
  const hCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  hCanvas.width = rCanvas.width = size;
  hCanvas.height = rCanvas.height = size;
  const hCtx = hCanvas.getContext('2d');
  const rCtx = rCanvas.getContext('2d');

  hCtx.fillStyle = '#888888';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#5c5c5c'; // ~0.36 satin aerospace paint
  rCtx.fillRect(0, 0, size, size);

  const noise = createNoise(7378);
  const rImg = rCtx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const n = noise.fbm2D((x / size) * 10, (y / size) * 10, { octaves: 3 });
      // Subtle panel-to-panel paint oxidation & oil-can sheen variation
      const rv = Math.max(54, Math.min(126, 86 + n * 24));
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rv;
    }
  }
  rCtx.putImageData(rImg, 0, 0);

  // Subtle recessed panel seams + twin rivet rows
  const step = 128;
  for (let p = 0; p < size; p += step) {
    hCtx.fillStyle = '#505050';
    hCtx.fillRect(p, 0, 2, size);
    hCtx.fillRect(0, p, size, 2);

    rCtx.fillStyle = 'rgba(155,155,155,0.68)';
    rCtx.fillRect(p, 0, 2, size);
    rCtx.fillRect(0, p, size, 2);

    // Subtle rivet dimples flanking panel seams
    hCtx.fillStyle = 'rgba(65,65,65,0.55)';
    for (let d = 8; d < size; d += 12) {
      hCtx.fillRect(p + 5, d, 2, 2);
      hCtx.fillRect(p - 6, d, 2, 2);
      hCtx.fillRect(d, p + 5, 2, 2);
      hCtx.fillRect(d, p - 6, 2, 2);
    }
  }

  // Slight tonal lift per individual skin panel
  hCtx.fillStyle = 'rgba(205,205,205,0.08)';
  hCtx.fillRect(4, 4, step - 8, step - 8);
  hCtx.fillRect(step * 2 + 4, step + 4, step - 8, step - 8);

  return {
    normalMap: heightCanvasToNormalTexture(hCanvas, { strength: 1.4, repeat }),
    roughnessMap: finalizeTexture(rCanvas, { isColor: false, repeat })
  };
}

/**
 * Circumferential ribbed aviation tire tread normal + matte rubber roughness maps.
 */
export function createTireTreadMaps(size = 256) {
  const hCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  hCanvas.width = rCanvas.width = size;
  hCanvas.height = rCanvas.height = size;
  const hCtx = hCanvas.getContext('2d');
  const rCtx = rCanvas.getContext('2d');

  hCtx.fillStyle = '#d0d0d0';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#eaeaea'; // ~0.92 matte rubber
  rCtx.fillRect(0, 0, size, size);

  // 5 circumferential aviation hydroplaning tread grooves
  for (const gx of [42, 84, 128, 172, 214]) {
    hCtx.fillStyle = '#202020';
    hCtx.fillRect(gx - 6, 0, 12, size);
    rCtx.fillStyle = '#ffffff';
    rCtx.fillRect(gx - 6, 0, 12, size);
  }

  // Subtle rubber grain
  const hImg = hCtx.getImageData(0, 0, size, size);
  let seed = 9921;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < hImg.data.length; i += 4) {
    const n = (rand() - 0.5) * 18;
    hImg.data[i] = hImg.data[i + 1] = hImg.data[i + 2] = Math.max(0, Math.min(255, hImg.data[i] + n));
  }
  hCtx.putImageData(hImg, 0, 0);

  return {
    normalMap: heightCanvasToNormalTexture(hCanvas, { strength: 2.6, repeat: [1, 1] }),
    roughnessMap: finalizeTexture(rCanvas, { isColor: false, repeat: [1, 1] })
  };
}
