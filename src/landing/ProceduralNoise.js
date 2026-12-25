/**
 * Fast, zero-dependency seeded 2D Perlin/Gradient noise library for
 * organic terrain landforms, ridged valley crests, domain-warped meadows,
 * weathered asphalt, and non-repeating 1D wind/turbulence gusts.
 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fade(t) {
  // C2 quintic Hermite curve: zero 1st & 2nd derivative at grid boundaries
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// 8 unit-ish 2D gradient directions for isotropic gradient noise
const GRADS = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1]
];

export function createNoise(seed = 4821) {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  function gradDot(hash, x, y) {
    const g = GRADS[hash & 7];
    return g[0] * x + g[1] * y;
  }

  /**
   * Smooth C2 2D Perlin/Gradient noise returning approximately [-1, 1].
   */
  function noise2D(x, y) {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);

    const u = fade(xf);
    const v = fade(yf);

    const aa = perm[perm[xi] + yi];
    const ab = perm[perm[xi] + yi + 1];
    const ba = perm[perm[xi + 1] + yi];
    const bb = perm[perm[xi + 1] + yi + 1];

    const x1 = lerp(gradDot(aa, xf, yf), gradDot(ba, xf - 1, yf), u);
    const x2 = lerp(gradDot(ab, xf, yf - 1), gradDot(bb, xf - 1, yf - 1), u);
    return lerp(x1, x2, v);
  }

  /**
   * Multi-octave Fractal Brownian Motion normalized to roughly [-1, 1].
   */
  function fbm2D(x, y, { octaves = 4, lacunarity = 2.04, gain = 0.5 } = {}) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise2D(x * freq, y * freq);
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? sum / norm : 0;
  }

  /**
   * Ridged multifractal noise returning [0, 1] with sharp natural crests & valleys.
   */
  function ridged2D(x, y, { octaves = 4, lacunarity = 2.08, gain = 0.5 } = {}) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let weight = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      let n = 1 - Math.abs(noise2D(x * freq, y * freq));
      n = n * n * weight;
      weight = Math.max(0.15, Math.min(1.0, n * 1.65));
      sum += n * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? sum / norm : 0;
  }

  /**
   * Domain-warped FBM for flowing, organic, non-periodic rolling landforms.
   */
  function warpedFbm2D(x, y, { octaves = 4, warpScale = 0.72, warpAmp = 0.58 } = {}) {
    const wx = fbm2D(x * warpScale + 5.2, y * warpScale + 1.3, { octaves: 2 });
    const wy = fbm2D(x * warpScale + 1.7, y * warpScale + 9.2, { octaves: 2 });
    return fbm2D(x + wx * warpAmp, y + wy * warpAmp, { octaves });
  }

  /**
   * Smooth non-repeating 1D FBM for organic wind gusts and approach turbulence.
   */
  function fbm1D(t, octaves = 3) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise2D(t * freq, 3.71 + i * 11.3);
      norm += amp;
      freq *= 2.07;
      amp *= 0.5;
    }
    return norm > 0 ? sum / norm : 0;
  }

  return { seed, noise2D, fbm2D, ridged2D, warpedFbm2D, fbm1D };
}
