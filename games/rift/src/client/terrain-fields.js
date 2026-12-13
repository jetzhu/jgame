// Terrain distance fields: per map, signed distances (in tiles) to the edges of rock and of water/lava, sampled on a
// grid of G points per tile, plus a per-point cliff height. The terrain shader reads them with bilinear lookups, so
// outlines are smooth and natural instead of following tile squares. Built once per map and cached.

export const G = 4; // grid samples per tile
export const PAD = 2; // tiles of padding around the map (outside the map counts as rock)

const cache = new WeakMap();

/** fields for game.map: { gw, gh, rock, rockS, water }, each Float32Array(gw*gh*4) [sdf, d/dx, d/dy, height (rock)].
 * rock: exact (stays inside rock tiles); rockS: its smooth version (for rims and normals) */
export function mapFields(m) {
  let f = cache.get(m);
  if (!f) { f = build(m); cache.set(m, f); }
  return f;
}

const INF = 1e20;

// exact 1D squared distance transform (Felzenszwalb & Huttenlocher)
function edt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      const p = v[k];
      s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
      if (s <= z[k]) { k--; continue; }
      break;
    }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const p = v[k];
    d[q] = (q - p) * (q - p) + f[p];
  }
}

/** squared distance (in samples) from every sample to the nearest sample where mask is 1 */
function edt(mask, w, h) {
  const out = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = mask[i] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = out[y * w + x];
    edt1(f, h, d, v, z);
    for (let y = 0; y < h; y++) out[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = out[y * w + x];
    edt1(f, w, d, v, z);
    for (let x = 0; x < w; x++) out[y * w + x] = d[x];
  }
  return out;
}

// separable box blur with running sums, edges clamped
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = src[o] * (r + 1);
    for (let i = 1; i <= r; i++) s += src[o + Math.min(w - 1, i)];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s * k;
      s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = tmp[x] * (r + 1);
    for (let i = 1; i <= r; i++) s += tmp[Math.min(h - 1, i) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s * k;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** signed distance field (tiles, + inside) for tiles of the given kind; convex corners rounded */
function sdfFor(m, kind, gw, gh, r, round) {
  const inside = new Uint8Array(gw * gh), outside = new Uint8Array(gw * gh);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const tx = Math.floor(i / G) - PAD, ty = Math.floor(j / G) - PAD;
      const t = tx < 0 || ty < 0 || tx >= m.w || ty >= m.h ? 1 : m.tiles[ty * m.w + tx];
      if (t === kind) inside[j * gw + i] = 1; else outside[j * gw + i] = 1;
    }
  const dOut = edt(outside, gw, gh), dIn = edt(inside, gw, gh);
  const sdf = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) sdf[i] = inside[i] ? (Math.sqrt(dOut[i]) - 0.5) / G : -(Math.sqrt(dIn[i]) - 0.5) / G;
  // rounding: a blurred field rounds every corner; pulled in by ROUND and capped by the exact field, so outlines
  // never move outwards (rock and water stay inside their own tiles)
  const bl = boxBlur(boxBlur(sdf, gw, gh, r), gw, gh, r);
  for (let i = 0; i < gw * gh; i++) { bl[i] -= round; sdf[i] = Math.min(sdf[i], bl[i]); }
  return { sdf, smooth: bl };
}

function pack(sdf, gw, gh, extra) {
  const out = new Float32Array(gw * gh * 4);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i;
      const l = sdf[j * gw + Math.max(0, i - 1)], r = sdf[j * gw + Math.min(gw - 1, i + 1)];
      const u = sdf[Math.max(0, j - 1) * gw + i], d = sdf[Math.min(gh - 1, j + 1) * gw + i];
      out[k * 4] = sdf[k];
      out[k * 4 + 1] = (r - l) * G * 0.5;
      out[k * 4 + 2] = (d - u) * G * 0.5;
      out[k * 4 + 3] = extra ? extra[k] : 0;
    }
  return out;
}

/** cliff height (tiles) per rock tile, by size of its connected rock mass: boulders low, plateaus high */
function heights(m, gw, gh) {
  const W = m.w + 2 * PAD, H = m.h + 2 * PAD;
  const rockAt = (x, y) => x < PAD || y < PAD || x >= m.w + PAD || y >= m.h + PAD || m.tiles[(y - PAD) * m.w + (x - PAD)] === 1;
  const comp = new Int32Array(W * H).fill(-1), sizes = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (comp[y * W + x] >= 0 || !rockAt(x, y)) continue;
      const id = sizes.length, stack = [y * W + x];
      comp[y * W + x] = id;
      let n = 0;
      while (stack.length) {
        const k = stack.pop(), kx = k % W, ky = (k - kx) / W;
        n++;
        for (let d = 0; d < 4; d++) {
          const nx = kx + (d === 0 ? 1 : d === 1 ? -1 : 0), ny = ky + (d === 2 ? 1 : d === 3 ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || comp[ny * W + nx] >= 0 || !rockAt(nx, ny)) continue;
          comp[ny * W + nx] = id;
          stack.push(ny * W + nx);
        }
      }
      sizes.push(n);
    }
  const hOf = (n) => (n < 24 ? 0.55 : n < 64 ? 0.9 : 1.15);
  const tileH = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let c = comp[y * W + x];
      // non-rock tiles take the height of an adjacent rock mass so bilinear lookups at the edge stay consistent
      for (let r = 1; c < 0 && r <= 2; r++)
        for (let dy = -r; dy <= r && c < 0; dy++)
          for (let dx = -r; dx <= r && c < 0; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < W && ny < H) c = comp[ny * W + nx];
          }
      tileH[y * W + x] = c < 0 ? 0.85 : hOf(sizes[c]);
    }
  const out = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) out[j * gw + i] = tileH[Math.floor(j / G) * W + Math.floor(i / G)];
  return boxBlur(out, gw, gh, 2);
}

function build(m) {
  const gw = (m.w + 2 * PAD) * G, gh = (m.h + 2 * PAD) * G;
  const r = sdfFor(m, 1, gw, gh, 3, 0.14), hs = heights(m, gw, gh);
  const rock = pack(r.sdf, gw, gh, hs);
  // the smooth field (never limited to the tile outline) gives cliff rims and normals without tile stair-steps
  const rockS = pack(r.smooth, gw, gh, hs);
  const hasWater = m.tiles.some((t) => t === 2);
  const water = hasWater ? pack(sdfFor(m, 2, gw, gh, 5, 0.2).sdf, gw, gh, null) : null;
  return { gw, gh, rock, rockS, water };
}

/** last field sample: [sdf, d/dx, d/dy, extra] */
export const F = new Float64Array(4);

/** bilinear sample of a packed field at tile coords (x, y); returns sdf, fills F */
export function field(fl, gw, gh, x, y) {
  let gx = (x + PAD) * G - 0.5, gy = (y + PAD) * G - 0.5;
  if (gx < 0) gx = 0; else if (gx > gw - 1.001) gx = gw - 1.001;
  if (gy < 0) gy = 0; else if (gy > gh - 1.001) gy = gh - 1.001;
  const xi = gx | 0, yi = gy | 0, fx = gx - xi, fy = gy - yi;
  const a = (yi * gw + xi) * 4, b = a + 4, c = a + gw * 4, d = c + 4;
  const w11 = fx * fy, w10 = fx - w11, w01 = fy - w11, w00 = 1 - fx - fy + w11;
  F[0] = fl[a] * w00 + fl[b] * w10 + fl[c] * w01 + fl[d] * w11;
  F[1] = fl[a + 1] * w00 + fl[b + 1] * w10 + fl[c + 1] * w01 + fl[d + 1] * w11;
  F[2] = fl[a + 2] * w00 + fl[b + 2] * w10 + fl[c + 2] * w01 + fl[d + 2] * w11;
  F[3] = fl[a + 3] * w00 + fl[b + 3] * w10 + fl[c + 3] * w01 + fl[d + 3] * w11;
  return F[0];
}

/** sdf only */
export function field0(fl, gw, gh, x, y) {
  let gx = (x + PAD) * G - 0.5, gy = (y + PAD) * G - 0.5;
  if (gx < 0) gx = 0; else if (gx > gw - 1.001) gx = gw - 1.001;
  if (gy < 0) gy = 0; else if (gy > gh - 1.001) gy = gh - 1.001;
  const xi = gx | 0, yi = gy | 0, fx = gx - xi, fy = gy - yi;
  const a = (yi * gw + xi) * 4, b = a + 4, c = a + gw * 4, d = c + 4;
  return fl[a] + (fl[b] - fl[a]) * fx + (fl[c] - fl[a]) * fy + (fl[a] - fl[b] - fl[c] + fl[d]) * fx * fy;
}
