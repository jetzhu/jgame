// Terrain noise textures: small periodic tables built once, sampled with bilinear lookups (much cheaper per pixel
// than evaluating noise octaves). Client-only art; floats are fine here.

/** deterministic hash of integer coords to [0, 1) (re-exported by terrain.js) */
export function hash2(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const N = 256, MASK = N - 1;

/** periodic value-noise fBm, 3 channels per texel: height 0..1, d/dx, d/dy (per texel) */
export const FBM = new Float32Array(N * N * 3);
/** periodic cellular noise, 3 channels: F1, F2-F1 (in cell units), cell id 0..1. CELL: 8-texel cells, CELL2: 32 */
export const CELL = new Float32Array(N * N * 3);
export const CELL2 = new Float32Array(N * N * 3);

function buildFbm() {
  const h = new Float32Array(N * N);
  const octaves = [[4, 0.5], [8, 0.28], [16, 0.14], [32, 0.07], [64, 0.035]];
  for (const [C, amp] of octaves) {
    const step = N / C;
    for (let y = 0; y < N; y++) {
      const gy = y / step, yi = Math.floor(gy), fy = gy - yi, v = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < N; x++) {
        const gx = x / step, xi = Math.floor(gx), fx = gx - xi, u = fx * fx * (3 - 2 * fx);
        const x0 = xi % C, x1 = (xi + 1) % C, y0 = yi % C, y1 = (yi + 1) % C;
        const a = hash2(x0, y0, C), b = hash2(x1, y0, C), c = hash2(x0, y1, C), d = hash2(x1, y1, C);
        h[y * N + x] += amp * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
      }
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < N * N; i++) { lo = Math.min(lo, h[i]); hi = Math.max(hi, h[i]); }
  for (let i = 0; i < N * N; i++) h[i] = (h[i] - lo) / (hi - lo);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 3;
      FBM[i] = h[y * N + x];
      FBM[i + 1] = (h[y * N + ((x + 1) & MASK)] - h[y * N + ((x - 1) & MASK)]) * 0.5;
      FBM[i + 2] = (h[((y + 1) & MASK) * N + x] - h[((y - 1) & MASK) * N + x]) * 0.5;
    }
}

function buildCell(T, C, seed) {
  const S = N / C;
  const px = new Float32Array(C * C), py = new Float32Array(C * C);
  for (let j = 0; j < C; j++)
    for (let i = 0; i < C; i++) {
      px[j * C + i] = (i + 0.15 + 0.7 * hash2(i, j, seed)) * S;
      py[j * C + i] = (j + 0.15 + 0.7 * hash2(i, j, seed + 1)) * S;
    }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const ci = Math.floor(x / S), cj = Math.floor(y / S);
      let f1 = 1e9, f2 = 1e9, id = 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ii = ci + di, jj = cj + dj;
          const k = ((jj + C) % C) * C + ((ii + C) % C);
          const fx = px[k] + (ii - ((ii + C) % C)) * S - x - 0.5, fy = py[k] + (jj - ((jj + C) % C)) * S - y - 0.5;
          const d = Math.sqrt(fx * fx + fy * fy);
          if (d < f1) { f2 = f1; f1 = d; id = hash2((ii + C) % C, (jj + C) % C, seed + 2); } else if (d < f2) f2 = d;
        }
      const i = (y * N + x) * 3;
      T[i] = f1 / S; T[i + 1] = (f2 - f1) / S; T[i + 2] = id;
    }
}

buildFbm();
buildCell(CELL, 32, 71);
buildCell(CELL2, 8, 91);

/** last sample of samp3 (3 channels) */
export const R = new Float64Array(3);

/** bilinear sample of a 3-channel table at texel coords (x, y), wrapping; returns channel 0, fills R */
export function samp3(T, x, y) {
  const xf = Math.floor(x), yf = Math.floor(y);
  const fx = x - xf, fy = y - yf;
  const x0 = xf & MASK, y0 = yf & MASK, x1 = (x0 + 1) & MASK, y1 = (y0 + 1) & MASK;
  const a = (y0 * N + x0) * 3, b = (y0 * N + x1) * 3, c = (y1 * N + x0) * 3, d = (y1 * N + x1) * 3;
  const w11 = fx * fy, w10 = fx - w11, w01 = fy - w11, w00 = 1 - fx - fy + w11;
  R[0] = T[a] * w00 + T[b] * w10 + T[c] * w01 + T[d] * w11;
  R[1] = T[a + 1] * w00 + T[b + 1] * w10 + T[c + 1] * w01 + T[d + 1] * w11;
  R[2] = T[a + 2] * w00 + T[b + 2] * w10 + T[c + 2] * w01 + T[d + 2] * w11;
  return R[0];
}

/** bilinear sample of channel 0 only */
export function samp1(T, x, y) {
  const xf = Math.floor(x), yf = Math.floor(y);
  const fx = x - xf, fy = y - yf;
  const x0 = xf & MASK, y0 = yf & MASK, x1 = (x0 + 1) & MASK, y1 = (y0 + 1) & MASK;
  const a = T[(y0 * N + x0) * 3], b = T[(y0 * N + x1) * 3], c = T[(y1 * N + x0) * 3], d = T[(y1 * N + x1) * 3];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** cellular lookup: fills R with F1, F2-F1 (bilinear) and the nearest cell id (nearest texel) */
export function cell(x, y, T = CELL) {
  samp3(T, x, y);
  R[2] = T[(((Math.round(y) & MASK) * N + (Math.round(x) & MASK)) * 3) + 2];
  return R[0];
}
