// Terrain: map themes, chunk images (cached by the renderer), minimap base, animated overlays.
// Client-only art: floats and Math.random are fine here (nothing feeds back into the simulation).
import { TILE } from '../sim/math.js';
export const CHUNK = 32; // tiles per terrain chunk
export const TS = 24; // terrain cache px per tile
export const THEMES = {
  duel: { ground: [92, 62, 48], ground2: [120, 78, 56], rock: [58, 44, 40], rockTop: [104, 84, 74], water: [255, 112, 32], water2: [255, 196, 64], lava: true },
  crossing: { ground: [74, 76, 72], ground2: [96, 98, 90], rock: [44, 46, 48], rockTop: [118, 120, 118], water: [32, 92, 120], water2: [70, 150, 170] },
  winds: { ground: [104, 98, 64], ground2: [128, 120, 78], rock: [70, 64, 50], rockTop: [150, 140, 108], water: [28, 84, 132], water2: [64, 140, 190] },
};

// deterministic per-tile noise (client only; floats are fine here)
export function hash2(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const rgb = (c, k = 1) => `rgb(${Math.max(0, Math.min(255, c[0] * k)) | 0},${Math.max(0, Math.min(255, c[1] * k)) | 0},${Math.max(0, Math.min(255, c[2] * k)) | 0})`;
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function shade(hex, k) {
  return rgb(hexToRgb(hex), k);
}

/** one CHUNK x CHUNK tile image (CHUNK*TS px square) */
export function buildChunk(game, th, cx, cy) {
  const m = game.map;
  const terrainAt = (x, y) => (x < 0 || y < 0 || x >= m.w || y >= m.h ? 1 : m.tiles[y * m.w + x]);
  const c = document.createElement('canvas');
  c.width = CHUNK * TS; c.height = CHUNK * TS;
  const g = c.getContext('2d');
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  // ground with noise
  const img = g.createImageData(c.width, c.height);
  const d = img.data;
  for (let py = 0; py < c.height; py++) {
    for (let px = 0; px < c.width; px++) {
      const wx = x0 + px / TS, wy = y0 + py / TS;
      const n = vnoise(wx * 0.35, wy * 0.35, 1) * 0.6 + vnoise(wx * 1.3, wy * 1.3, 2) * 0.3 + vnoise(wx * 5, wy * 5, 3) * 0.1;
      const col = mix(th.ground, th.ground2, n);
      const speck = hash2(Math.floor(wx * 8), Math.floor(wy * 8), 9) > 0.985 ? 0.75 : 1;
      const i = (py * c.width + px) * 4;
      d[i] = col[0] * speck; d[i + 1] = col[1] * speck; d[i + 2] = col[2] * speck; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // small craters / pebbles for texture
  for (let ty = 0; ty < CHUNK; ty++)
    for (let tx = 0; tx < CHUNK; tx++) {
      const wx = x0 + tx, wy = y0 + ty;
      if (terrainAt(wx, wy) !== 0) continue;
      const r = hash2(wx, wy, 5);
      if (r > 0.93) {
        g.fillStyle = rgb(th.ground, 0.78);
        g.beginPath();
        g.ellipse((tx + hash2(wx, wy, 6)) * TS, (ty + hash2(wx, wy, 7)) * TS, TS * 0.25, TS * 0.16, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = rgb(th.ground2, 1.1);
        g.fillRect((tx + hash2(wx, wy, 6)) * TS - 2, (ty + hash2(wx, wy, 7)) * TS - TS * 0.17, 4, 2);
      }
    }
  // water / lava
  for (let pass = 0; pass < 2; pass++)
    for (let ty = -1; ty <= CHUNK; ty++)
      for (let tx = -1; tx <= CHUNK; tx++) {
        const wx = x0 + tx, wy = y0 + ty;
        if (terrainAt(wx, wy) !== 2) continue;
        const px = tx * TS + TS / 2, py = ty * TS + TS / 2;
        g.fillStyle = pass === 0 ? rgb(th.water, th.lava ? 0.55 : 0.6) : rgb(th.water);
        g.beginPath();
        g.arc(px, py, TS * (pass === 0 ? 0.95 : 0.72), 0, Math.PI * 2);
        g.fill();
      }
  for (let ty = 0; ty < CHUNK; ty++)
    for (let tx = 0; tx < CHUNK; tx++) {
      const wx = x0 + tx, wy = y0 + ty;
      if (terrainAt(wx, wy) !== 2) continue;
      if (hash2(wx, wy, 11) > 0.7) {
        g.fillStyle = rgb(th.water2, 1);
        g.globalAlpha = 0.5;
        g.fillRect(tx * TS + hash2(wx, wy, 12) * TS * 0.6, ty * TS + hash2(wx, wy, 13) * TS, TS * 0.4, 2);
        g.globalAlpha = 1;
      }
    }
  // rocks: union of jittered discs; shadow, body, highlight
  const rocks = [];
  for (let ty = -2; ty < CHUNK + 2; ty++)
    for (let tx = -2; tx < CHUNK + 2; tx++) {
      const wx = x0 + tx, wy = y0 + ty;
      if (terrainAt(wx, wy) !== 1 || wx < 0 || wy < 0 || wx >= m.w || wy >= m.h) continue;
      rocks.push([tx * TS + TS / 2 + (hash2(wx, wy, 21) - 0.5) * TS * 0.3, ty * TS + TS / 2 + (hash2(wx, wy, 22) - 0.5) * TS * 0.3, TS * (0.68 + hash2(wx, wy, 23) * 0.18), wx, wy]);
    }
  const layer = (dx, dy, rk, color) => {
    g.fillStyle = color;
    g.beginPath();
    for (const [x, y, r] of rocks) { g.moveTo(x + dx + r * rk, y + dy); g.arc(x + dx, y + dy, r * rk, 0, Math.PI * 2); }
    g.fill();
  };
  layer(4, 7, 1.02, 'rgba(0,0,0,0.35)');
  layer(0, 3, 1, rgb(th.rock, 0.8));
  layer(0, 0, 0.92, rgb(th.rock));
  layer(-1, -2, 0.7, rgb(mix(th.rock, th.rockTop, 0.55)));
  for (const [x, y, r, wx, wy] of rocks) {
    if (hash2(wx, wy, 24) > 0.6) {
      g.fillStyle = rgb(th.rockTop, 1);
      g.beginPath();
      g.ellipse(x - r * 0.2, y - r * 0.35, r * 0.28, r * 0.16, -0.4, 0, Math.PI * 2);
      g.fill();
    }
  }
  // map edge darkening
  return c;
}

/** 1 px per tile minimap background */
export function buildMinimapBase(game, th) {
  const m = game.map;
  const c = document.createElement('canvas');
  c.width = m.w; c.height = m.h;
  const g = c.getContext('2d');
  const img = g.createImageData(m.w, m.h);
  for (let i = 0; i < m.w * m.h; i++) {
    const t = m.tiles[i];
    const col = t === 1 ? mix(th.rock, th.rockTop, 0.4) : t === 2 ? th.water : mix(th.ground, th.ground2, 0.5);
    img.data[i * 4] = col[0]; img.data[i * 4 + 1] = col[1]; img.data[i * 4 + 2] = col[2]; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** animated layer drawn over the chunks every frame (screen space; z = px per tile) */
export function drawTerrainAnim(ctx, game, th, cx, cy, z, W, H, now) {
  const m = game.map;
  const tilesW = W / z, tilesH = H / z;
  if (th.lava) {
    ctx.globalAlpha = 0.12 + 0.08 * Math.sin(now / 600);
    ctx.fillStyle = '#ffcc55';
    for (let ty = Math.max(0, Math.floor(cy)); ty < Math.min(m.h, cy + tilesH + 1); ty++)
      for (let tx = Math.max(0, Math.floor(cx)); tx < Math.min(m.w, cx + tilesW + 1); tx++)
        if (m.tiles[ty * m.w + tx] === 2) ctx.fillRect((tx - cx) * z, (ty - cy) * z, z + 1, z + 1);
    ctx.globalAlpha = 1;
  }
}
