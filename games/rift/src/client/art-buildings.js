// Structure models (original designs) in the oblique building kit, plus their cached sprites, construction looks
// (Forge scaffolding, Thornkin cocoon, Lumen warp-in), damage, and the few live overlays (dish, lights, floating
// crystals). Coordinates: tiles, origin at the footprint centre, y down (south).
import { TYPES } from '../sim/data.js';
import { TAU, ZB, Kit, cache, budget, clock, canvas, silhouette, glowSprite, blobShadow, rgbOf, css, tint, mixc, teamTone, hash, pPoly, pBlob, pEll, pRect, regular, sym } from './art-kit.js';
import { BKit, K } from './art-bkit.js';

// ---- palettes
const STEEL = '#6f7882', STEEL_L = '#838c96', GUN = '#454c55', DARK = '#23282e', OLIVE = '#636f42', CONCRETE = '#7a7d78';
const HAZARD = '#f2a51f', GLASS = '#8fe6ff', HOT = '#ff8a2a';
const BONE = '#dccfa8', BONE_D = '#b3a47a', FLESH = '#5b6e31', FLESH_D = '#3a4720', MAT = '#3d4423', AMBER = '#ffad2e';
const PEARL = '#e6ebf0', SILVER = '#aab6c3', TEAL = '#5ff2e2', VIOLET = '#a88cff';
const FLUX = '#7dff8e';

// margins around the footprint in the sprite (tiles): tall parts rise above, shadows fall right/down
const M = { l: 0.45, r: 1.3, t: 1.9, b: 0.45 };

// ================================================================== Forge Union
function forgePad(b, W, H) {
  const w2 = W / 2, h2 = H / 2;
  b.box(-w2 + 0.03, -h2 + 0.03, W - 0.06, H - 0.06, 0.08, CONCRETE, { bev: 0.05 });
  for (let i = 1; i < W; i++) b.line([-w2 + i, -h2 + 0.1, -w2 + i, h2 - 0.1], 0.08, b.px * 1.2, '#4c4f4c', 0.6);
  for (let i = 1; i < H; i++) b.line([-w2 + 0.1, -h2 + i, w2 - 0.1, -h2 + i], 0.08, b.px * 1.2, '#4c4f4c', 0.6);
  b.hazard(-w2 + 0.1, h2 - 0.24, W - 0.2, 0.13, 0.08, 0.09);
  b.rivets([-w2 + 0.14, -h2 + 0.14, w2 - 0.14, -h2 + 0.14], 0.08, 0.035);
}
function banner(b, x, y, z0, h, T) {
  b.pipe(x, y, z0, x, y, z0 + h, 0.05, '#9aa3ad');
  if (!b.drawing) return;
  const { ctx } = b;
  const top = b.Y(y, z0 + h), w = 0.32, d = 0.26;
  const p = pPoly([x, top + 0.02, x + w, top + 0.06, x + w * 0.85, top + d * 0.55, x + w, top + d, x, top + d]);
  ctx.fillStyle = css(T); ctx.fill(p);
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(x, top + 0.02, w * 0.9, 0.04);
  ctx.lineWidth = b.px; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke(p);
}
function windows(b, x0, x1, yS, za, zb, n) {
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) b.onWall(x0 + i * w + w * 0.18, w * 0.64, yS, za, zb, GLASS, { glass: true });
}

const FORGE = {
  f_hub(b, W, H, T) {
    forgePad(b, W, H);
    // back hall (tall), with roof gear
    b.box(-1.78, -1.72, 3.56, 1.5, 1.05, STEEL, { bev: 0.09, roof: STEEL_L });
    windows(b, -1.6, 1.6, -0.22, 0.62, 0.82, 8);
    b.box(-1.55, -1.6, 1.25, 0.55, 0.06, T, { z0: 1.05, bev: 0.03 });
    b.box(0.3, -1.6, 1.25, 0.55, 0.06, T, { z0: 1.05, bev: 0.03 });
    for (let i = 0; i < 6; i++) b.rectOn(-1.45 + i * 0.22, -0.92, 0.1, 0.5, 1.05, DARK, { inset: true });
    b.cyl(1.2, -0.7, 0.24, 0.22, STEEL, { z0: 1.05 });
    b.pipe(-0.05, -1.3, 1.05, -0.05, -1.3, 1.85, 0.05, '#9aa3ad');
    b.glow(-0.05, -1.3, 1.85, 0.16, '#ff5040', 0.9, true);
    b.rivets([-1.65, -1.65, 1.65, -1.65, -1.65, -0.35, 1.65, -0.35], 1.05);
    // wings
    for (const x of [-1.86, 0.6]) {
      b.box(x, -0.3, 1.26, 1.86, 0.62, OLIVE, { bev: 0.07 });
      b.box(x + 0.1, -0.2, 1.06, 0.34, 0.04, T, { z0: 0.62, bev: 0.02 });
      b.box(x + 0.1, 0.24, 1.06, 0.12, 0.03, HAZARD, { z0: 0.62, bev: 0.0, ol: 0 });
      windows(b, x + 0.1, x + 1.16, 1.56, 0.32, 0.46, 3);
      b.hazardWall(x, 1.26, 1.56, 0, 0.12, 0.07);
      b.rivets([x + 0.12, 1.4, x + 1.14, 1.4], 0.62);
    }
    // central vehicle bay and door
    b.box(-0.6, -0.3, 1.2, 1.55, 0.5, GUN, { bev: 0.04 });
    b.onWall(-0.48, 0.96, 1.25, 0, 0.42, '#1a1e22');
    for (let i = 1; i < 5; i++) b.onWall(-0.48, 0.96, 1.25, i * 0.08, i * 0.08 + 0.015, '#3a4048', { ol: 0 });
    b.hazardWall(-0.6, 0.12, 1.25, 0, 0.5, 0.06); b.hazardWall(0.48, 0.12, 1.25, 0, 0.5, 0.06);
    // apron chevrons
    for (let i = 0; i < 2; i++) b.flat([-0.3, 1.45 + i * 0.16, 0, 1.33 + i * 0.16, 0.3, 1.45 + i * 0.16, 0.3, 1.52 + i * 0.16, 0, 1.4 + i * 0.16, -0.3, 1.52 + i * 0.16], 0.08, HAZARD);
    banner(b, -1.6, -1.5, 1.05, 0.55, T);
  },
  f_supply(b, W, H, T) {
    forgePad(b, W, H);
    b.cyl(0, -0.05, 0.74, 0.3, STEEL, {});
    b.cyl(0, -0.05, 0.74, 0.13, T, { z0: 0.3, cast: false, rim: false });
    b.cyl(0, -0.05, 0.74, 0.17, STEEL, { z0: 0.43, cast: false });
    b.dome(0, -0.05, 0.6, 0.3, STEEL_L, { z0: 0.6, gloss: 0.25 });
    if (b.drawing) {
      for (const a of [0.55, 1.15, 1.75, 2.35]) {
        const x = Math.cos(a) * 0.74, y = Math.sin(a) * 0.74 - 0.05;
        b.glow(x * 0.98, y, 0.2, 0.07, GLASS, 1, true);
      }
    }
    b.rectOn(-0.18, -0.4, 0.36, 0.26, 0.86, GUN, { inset: true });
    b.cyl(0.42, -0.42, 0.1, 0.25, GUN, { z0: 0.65 });
    b.pipe(-0.4, -0.35, 0.7, -0.4, -0.35, 1.25, 0.035, '#9aa3ad');
    b.glow(-0.4, -0.35, 1.25, 0.1, '#ff5040', 0.9, true);
  },
  f_extract(b, W, H, T) {
    // ring pad around the vent
    b.prism(regular(0, 0, 0.98, 8, Math.PI / 8), 0.1, CONCRETE, { bev: 0.05 });
    b.hazard(-0.7, 0.66, 1.4, 0.1, 0.1, 0.08);
    // pump housing with team roof, flux tanks
    b.box(-0.9, -0.85, 0.8, 0.7, 0.55, OLIVE, { bev: 0.06, roof: T });
    b.rectOn(-0.8, -0.75, 0.6, 0.12, 0.55, DARK, { inset: true });
    for (const [x, y] of [[0.45, -0.55], [0.72, -0.15]]) {
      b.cyl(x, y, 0.22, 0.62, '#4f8f62', { roof: STEEL_L });
      b.glow(x, y, 0.35, 0.22, FLUX, 0.55);
      b.cyl(x, y, 0.23, 0.08, T, { z0: 0.4, cast: false, rim: false });
    }
    // wellhead over the vent with an A-frame derrick
    b.cyl(0, 0.2, 0.36, 0.28, STEEL, {});
    b.glow(0, 0.2, 0.28, 0.3, FLUX, 0.8, true);
    b.cyl(0, 0.2, 0.16, 0.2, GUN, { z0: 0.28 });
    b.pipe(-0.55, 0.55, 0.1, 0, 0.2, 1.1, 0.07, STEEL);
    b.pipe(0.55, 0.55, 0.1, 0, 0.2, 1.1, 0.07, STEEL);
    b.pipe(-0.3, -0.2, 0.3, 0, 0.2, 0.3, 0.08, GUN);
    b.box(-0.22, 0.1, 0.44, 0.2, 0.12, HAZARD, { z0: 1.05, bev: 0.02 });
  },
  f_barracks(b, W, H, T) {
    forgePad(b, W, H);
    // long hall with ribbed roof
    b.box(-1.36, -1.25, 2.72, 1.95, 0.78, OLIVE, { bev: 0.1 });
    for (let i = 0; i < 9; i++) b.rectOn(-1.18 + i * 0.29, -1.12, 0.05, 1.7, 0.78, 'rgba(0,0,0,0.28)');
    b.box(-1.2, -0.45, 2.4, 0.4, 0.04, T, { z0: 0.78, bev: 0.02 });
    windows(b, -1.25, 1.25, 0.7, 0.42, 0.58, 6);
    // entrance block with door
    b.box(-0.55, 0.5, 1.1, 0.75, 0.55, STEEL, { bev: 0.05 });
    b.onWall(-0.36, 0.72, 1.25, 0, 0.42, '#191c20');
    b.hazardWall(-0.55, 1.1, 1.25, 0.44, 0.55, 0.07);
    b.box(-0.45, 0.6, 0.9, 0.3, 0.03, T, { z0: 0.55, bev: 0 });
    // corner tower with banner
    b.box(0.72, -1.38, 0.6, 0.6, 1.25, STEEL, { bev: 0.05 });
    b.onWall(0.78, 0.48, -0.78, 0.95, 1.1, GLASS, { glass: true });
    banner(b, 1.18, -1.28, 1.25, 0.45, T);
    b.cyl(-1.0, -0.9, 0.16, 0.14, GUN, { z0: 0.78 });
  },
  f_armory(b, W, H, T) {
    forgePad(b, W, H);
    b.box(-1.4, -0.88, 2.2, 1.35, 0.62, STEEL, { bev: 0.06 });
    // sawtooth roof: lit slopes and glazing
    for (let i = 0; i < 4; i++) {
      const x = -1.3 + i * 0.5;
      b.rectOn(x, -0.8, 0.32, 1.18, 0.62, STEEL_L);
      b.rectOn(x + 0.32, -0.8, 0.14, 1.18, 0.62, '#3f6f84');
      b.rectOn(x + 0.32, -0.8, 0.04, 1.18, 0.62, 'rgba(200,250,255,0.6)');
    }
    b.hazardWall(-1.4, 2.2, 0.47, 0.0, 0.1, 0.07);
    b.onWall(-1.3, 2.0, 0.47, 0.22, 0.4, T, {});
    // test bay: shell rack and crane
    b.box(0.88, -0.75, 0.5, 1.2, 0.12, GUN, { bev: 0.03 });
    for (let i = 0; i < 4; i++) b.cyl(1.13, -0.6 + i * 0.28, 0.1, 0.32, '#b8862e', { z0: 0.12, roof: '#d9b25a' });
    b.pipe(0.8, -0.85, 0.62, 0.8, -0.85, 1.25, 0.06, HAZARD);
    b.pipe(0.8, -0.85, 1.25, 1.3, -0.2, 1.25, 0.05, HAZARD);
    b.pipe(1.3, -0.2, 1.25, 1.3, -0.2, 0.7, 0.015, DARK);
  },
  f_foundry(b, W, H, T) {
    forgePad(b, W, H);
    b.box(0.62, -1.38, 0.74, 2.5, 0.45, STEEL, { bev: 0.05 });
    for (let i = 0; i < 6; i++) b.rectOn(0.72, -1.25 + i * 0.4, 0.54, 0.22, 0.45, '#2c3136', { inset: true });
    b.box(-1.4, -1.3, 2.0, 2.15, 0.88, GUN, { bev: 0.09 });
    b.box(-1.25, -1.15, 0.8, 0.8, 0.05, T, { z0: 0.88, bev: 0.03 });
    b.box(-0.35, -1.15, 0.8, 0.8, 0.05, T, { z0: 0.88, bev: 0.03 });
    b.rivets([-1.3, -1.2, 0.5, -1.2, -1.3, 0.7, 0.5, 0.7], 0.88);
    // furnace mouth
    b.onWall(-1.0, 1.2, 0.85, 0.05, 0.5, '#2a1208');
    b.onWall(-0.92, 1.04, 0.85, 0.05, 0.38, HOT, { ol: 0 });
    b.glow(-0.4, 0.85, 0.2, 0.8, HOT, 0.5);
    b.hazardWall(-1.1, 0.1, 0.85, 0, 0.55, 0.05); b.hazardWall(0.2, 0.1, 0.85, 0, 0.55, 0.05);
    // smokestacks
    for (const y of [-1.0, -0.25]) {
      b.cyl(-0.85 + (y + 1) * 0.9, y, 0.2, 1.65, STEEL, { roof: '#2a2d30' });
      b.cyl(-0.85 + (y + 1) * 0.9, y, 0.21, 0.1, HAZARD, { z0: 1.2, cast: false, rim: false });
    }
  },
  f_airstrip(b, W, H, T) {
    b.box(-1.47, -1.47, 2.94, 2.94, 0.1, '#55595c', { bev: 0.05 });
    b.hazard(-1.38, -1.38, 2.76, 0.1, 0.1, 0.09);
    // landing ring and team chevrons
    if (b.drawing) {
      const { ctx } = b;
      const cy = b.Y(0.2, 0.1);
      ctx.lineWidth = 0.08; ctx.strokeStyle = css('#d8dcd8', 0.85);
      ctx.beginPath(); ctx.ellipse(0.25, cy, 0.85, 0.85, 0, 0, TAU); ctx.stroke();
      ctx.lineWidth = 0.05; ctx.strokeStyle = css(T, 0.95);
      ctx.beginPath(); ctx.ellipse(0.25, cy, 0.68, 0.68, 0, 0, TAU); ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
      const y = 0.65 - i * 0.32;
      b.flat([0.25, y - 0.18, 0.55, y, 0.55, y + 0.1, 0.25, y - 0.08, -0.05, y + 0.1, -0.05, y], 0.1, T);
    }
    // control tower
    b.box(-1.4, -1.35, 0.72, 0.72, 1.05, STEEL, { bev: 0.05 });
    b.box(-1.46, -1.42, 0.84, 0.84, 0.28, '#3e7a92', { z0: 1.05, bev: 0.04, roof: GUN });
    b.onWall(-1.46, 0.84, -0.58, 1.08, 1.3, GLASS, { glass: true });
    b.pipe(-1.1, -1.1, 1.33, -1.1, -1.1, 1.8, 0.035, '#9aa3ad');
    b.glow(-1.1, -1.1, 1.8, 0.1, '#ff5040', 0.9, true);
    b.box(-1.36, -0.5, 0.45, 0.24, 0.05, T, { z0: 0 , bev: 0 });
    // fuel tanks
    b.cyl(1.05, -1.05, 0.28, 0.45, STEEL_L, {});
    b.cyl(1.05, -1.05, 0.29, 0.08, T, { z0: 0.25, cast: false, rim: false });
  },
  f_turret(b, W, H, T) {
    forgePad(b, W, H);
    b.prism(regular(0, 0.05, 0.78, 8, Math.PI / 8), 0.42, STEEL, { bev: 0.07 });
    b.prism(regular(0, 0.05, 0.62, 8, Math.PI / 8), 0.06, T, { z0: 0.42, bev: 0.03 });
    b.rivets(regular(0, 0.05, 0.7, 8, 0), 0.42, 0.03);
    b.hazardWall(-0.3, 0.6, 0.83, 0.04, 0.16, 0.06);
  },
};

// ================================================================== Thornkin
function creep(b, W, H, seed) {
  const pts = b.blob(0, 0.03, W * 0.5, H * 0.5, 0, MAT, seed, { n: 16, jit: 0.07 });
  b.mound(pts, 0.06, MAT, { lo: 0.4, hi: 0.15, gloss: 0 });
  if (!b.drawing) return;
  // thick roots creeping toward the corners, and a few moss patches
  const { ctx } = b;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + hash(seed, i) * 0.4 + 0.2;
    const c = Math.cos(a), s = Math.sin(a);
    const k = 1 / Math.max(Math.abs(c) / (W / 2), Math.abs(s) / (H / 2)); // distance to the footprint edge
    const r0 = k * 0.45, r1 = k * (0.8 + hash(seed, i, 2) * 0.12);
    const x0 = c * r0, y0 = s * r0, x1 = c * r1, y1 = s * r1;
    const mx = (x0 + x1) / 2 - s * 0.15, my = (y0 + y1) / 2 + c * 0.15;
    for (const [w, col] of [[0.14, '#1f2610'], [0.1, FLESH_D], [0.035, SINEW_L]]) {
      ctx.lineWidth = w; ctx.strokeStyle = css(col, w < 0.05 ? 0.6 : 1);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(mx, my, x1, y1); ctx.stroke();
    }
  }
  for (let i = 0; i < 10; i++) {
    const x = (hash(seed, i, 5) - 0.5) * W * 0.8, y = (hash(seed, i, 6) - 0.5) * H * 0.8;
    b.flat(b.blob(x, y, 0.08 + hash(seed, i, 7) * 0.08, 0.06, 0, 0, i, { n: 6, jit: 0.3 }), 0.06, i % 3 ? '#4c5a26' : '#2a3216', { a: 0.8 });
  }
}
const SINEW_L = '#8fa04a';
/** flesh texture: pores and veins over a mound (drawn after it, clipped to what is there) */
function fleshDetail(b, cx, cy, rx, ry, z, seed, T) {
  if (!b.drawing) return;
  const { ctx } = b;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 14; i++) {
    const a = hash(seed, i, 1) * TAU, r = Math.sqrt(hash(seed, i, 2));
    const x = cx + Math.cos(a) * rx * r * 0.9, y = b.Y(cy + Math.sin(a) * ry * r * 0.9, z * (1 - r * r * 0.8));
    const s = 0.03 + hash(seed, i, 3) * 0.04;
    ctx.fillStyle = 'rgba(20,26,8,0.55)';
    ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.7, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(220,240,160,0.25)';
    ctx.beginPath(); ctx.ellipse(x - s * 0.4, y - s * 0.4, s * 0.4, s * 0.3, 0, 0, TAU); ctx.fill();
  }
  // veins: dark grooves with a faint team-coloured glow line
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + hash(seed, i, 9);
    const pts = [];
    for (let j = 0; j <= 4; j++) {
      const r = 0.25 + j * 0.17;
      const aa = a + Math.sin(j * 1.7 + i) * 0.25;
      pts.push(cx + Math.cos(aa) * rx * r, b.Y(cy + Math.sin(aa) * ry * r, z * (1 - r * r * 0.85)));
    }
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    for (let j = 2; j < pts.length; j += 2) ctx.lineTo(pts[j], pts[j + 1]);
    ctx.lineWidth = 0.05; ctx.strokeStyle = 'rgba(25,30,10,0.5)'; ctx.stroke();
    ctx.lineWidth = 0.018; ctx.strokeStyle = css(T, 0.55); ctx.stroke();
  }
  ctx.restore();
}
function sac(b, x, y, z, r, T, o = {}) {
  b.glow(x, y, z + r * 0.4, r * 2.0, T, 0.3);
  b.dome(x, y, r * 1.12, r * 0.9, '#3c4a20', { z0: z, hi: 0.2, lo: 0.5, ol: 0.6, ...o });
  b.dome(x, y - r * 0.05, r, r * 1.0, T, { z0: z, hi: 0.45, lo: 0.55, gloss: 0.45, cast: false, ol: 0 });
  if (b.drawing) {
    const { ctx } = b;
    const cy = b.Y(y, z + r * 0.45);
    ctx.lineWidth = Math.max(b.px, r * 0.07);
    ctx.strokeStyle = css(tint(T, -0.55), 0.6);
    for (const k of [-0.5, 0.1, 0.6]) { ctx.beginPath(); ctx.moveTo(x + k * r, cy + r * 0.6); ctx.quadraticCurveTo(x + k * r * 0.6, cy - r * 0.1, x + k * 0.2 * r, cy - r * 0.55); ctx.stroke(); }
  }
  b.glow(x - r * 0.1, y, z + r * 0.6, r * 0.55, mixc(T, AMBER, 0.45), 0.7, true);
}
function boneSpike(b, x, y, z0, r, h, o = {}) {
  b.spire(x, y, r, h, BONE, { n: 5, z0, rot: hash(x * 13, y * 7) * 3, ax: o.ax || 0, ay: o.ay || 0, hi: 0.5, lo: 0.45 });
}
function plate(b, cx, cy, ang, len, wid, z, T, mark = true) {
  // curved bone plate lying on a mound, team-coloured marking along it
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u, v) => [cx + c * u - s * v, cy + s * u + c * v];
  const pts = [...P(len, 0), ...P(len * 0.6, -wid), ...P(-len * 0.4, -wid * 0.8), ...P(-len * 0.55, 0), ...P(-len * 0.4, wid * 0.8), ...P(len * 0.6, wid)];
  b.prism(pts, 0.06, BONE, { z0: z, bev: 0.05 });
  if (mark) b.flat([...P(len * 0.7, 0), ...P(len * 0.35, -wid * 0.45), ...P(-len * 0.25, -wid * 0.3), ...P(-len * 0.25, wid * 0.3), ...P(len * 0.35, wid * 0.45)], z + 0.06, T);
}

const THORN = {
  t_hub(b, W, H, T) {
    creep(b, W, H, 11);
    const body = b.blob(0, 0.1, 1.72, 1.6, 0, FLESH, 5, { n: 14, jit: 0.08 });
    b.mound(body, 0.75, FLESH, { gloss: 0.25 });
    fleshDetail(b, 0, 0.1, 1.6, 1.5, 0.75, 5, T);
    // ring of bone plates arching over the mound
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      plate(b, Math.cos(a) * 1.05, Math.sin(a) * 0.98 + 0.1, a, 0.55, 0.3, 0.42 + (Math.sin(a) < 0 ? 0.12 : 0), T);
    }
    // maw openings
    b.flat(b.blob(-0.7, 1.2, 0.28, 0.14, 0, 0, 2, { n: 8, jit: 0.1 }), 0.28, '#140f08');
    b.flat(b.blob(0.75, 1.15, 0.24, 0.12, 0, 0, 3, { n: 8, jit: 0.1 }), 0.28, '#140f08');
    // bone spires on the rim
    for (const [x, y, h] of [[-1.35, -0.9, 1.1], [1.4, -0.75, 0.95], [-1.5, 0.55, 0.7], [1.45, 0.75, 0.75], [0.1, -1.5, 1.2]]) boneSpike(b, x, y, 0.1, 0.13, h, { ax: x * 0.1, ay: -0.1 });
    // the heart: a big glowing team sac with an amber core
    sac(b, 0, 0.0, 0.7, 0.58, T);
    b.glow(0, 0.0, 1.1, 0.35, AMBER, 0.7, true);
  },
  t_supply(b, W, H, T) {
    creep(b, W, H, 21);
    b.mound(b.blob(0, 0.08, 0.82, 0.76, 0, FLESH_D, 4, { n: 10 }), 0.18, FLESH_D, {});
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; boneSpike(b, Math.cos(a) * 0.72, Math.sin(a) * 0.66 + 0.08, 0.05, 0.08, 0.4, { ax: -Math.cos(a) * 0.15, ay: -Math.sin(a) * 0.15 }); }
    sac(b, -0.28, -0.12, 0.16, 0.33, T);
    sac(b, 0.3, -0.05, 0.16, 0.3, T);
    sac(b, 0.0, 0.32, 0.16, 0.32, T);
  },
  t_extract(b, W, H, T) {
    creep(b, W, H, 31);
    const body = b.blob(0, 0.05, 0.9, 0.85, 0, FLESH, 7, { n: 12, jit: 0.08 });
    b.mound(body, 0.42, FLESH, { gloss: 0.3, top: 0.7 });
    fleshDetail(b, 0, 0.05, 0.85, 0.8, 0.42, 7, T);
    // the funnel mouth over the vent, glowing with sap
    b.flat(b.blob(0, 0.08, 0.36, 0.32, 0, 0, 8, { n: 10, jit: 0.08 }), 0.42, '#1b2410');
    b.glow(0, 0.08, 0.44, 0.42, FLUX, 0.75, true);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.4; plate(b, Math.cos(a) * 0.62, Math.sin(a) * 0.58 + 0.05, a, 0.28, 0.16, 0.3, T, i % 2 === 0); }
    sac(b, 0.58, -0.5, 0.2, 0.22, T);
  },
  t_den(b, W, H, T) {
    creep(b, W, H, 41);
    const body = b.blob(0, -0.05, 1.32, 1.2, 0, FLESH, 9, { n: 12, jit: 0.1 });
    b.mound(body, 0.72, FLESH, { gloss: 0.25 });
    fleshDetail(b, 0, -0.05, 1.25, 1.1, 0.72, 9, T);
    // dorsal plates
    for (let i = 0; i < 3; i++) plate(b, -0.55 + i * 0.55, -0.55, -Math.PI / 2, 0.55, 0.28, 0.62, T);
    // great maw at the front ringed with teeth
    const mx = 0, my = 0.75;
    b.flat(b.blob(mx, my, 0.55, 0.3, 0, 0, 12, { n: 10, jit: 0.06 }), 0.32, '#3a1c12');
    b.flat(b.blob(mx, my + 0.03, 0.42, 0.2, 0, 0, 13, { n: 10, jit: 0.06 }), 0.32, '#0e0805');
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (i / 6) * Math.PI;
      boneSpike(b, mx + Math.cos(a) * 0.5, my + Math.sin(a) * 0.26, 0.3, 0.06, 0.22, { ax: -Math.cos(a) * 0.08, ay: 0.05 });
    }
    sac(b, -0.9, 0.1, 0.35, 0.26, T);
    sac(b, 0.92, 0.05, 0.35, 0.24, T);
  },
  t_pool(b, W, H, T) {
    creep(b, W, H, 51);
    const rim = b.blob(0, 0.02, 1.38, 0.88, 0, BONE_D, 14, { n: 14, jit: 0.06 });
    b.mound(rim, 0.22, BONE_D, { top: 0.9, gloss: 0.2 });
    b.flat(b.blob(0, 0.04, 1.12, 0.66, 0, 0, 15, { n: 14, jit: 0.06 }), 0.22, '#2c3a12');
    const pool = b.blob(0, 0.06, 1.0, 0.56, 0, 0, 16, { n: 14, jit: 0.06 });
    if (b.drawing) {
      const { ctx } = b;
      const q = []; for (let i = 0; i < pool.length; i += 2) q.push(pool[i], b.Y(pool[i + 1], 0.2));
      const g = ctx.createRadialGradient(-0.2, b.Y(-0.1, 0.2), 0.05, 0, b.Y(0.06, 0.2), 1.0);
      g.addColorStop(0, '#f4ff9a'); g.addColorStop(0.4, '#9be04a'); g.addColorStop(1, '#3f6a1c');
      ctx.fillStyle = g; ctx.fill(pBlob(q));
    }
    b.glow(0, 0.06, 0.25, 0.9, '#b8ff5a', 0.35);
    for (const [x, y] of [[-1.15, -0.45], [1.15, -0.4], [-1.1, 0.55], [1.12, 0.5]]) boneSpike(b, x, y, 0.15, 0.09, 0.5, { ax: -x * 0.15 });
    sac(b, -0.45, -0.72, 0.18, 0.2, T);
    sac(b, 0.5, -0.74, 0.18, 0.22, T);
    sac(b, 0.0, 0.78, 0.15, 0.2, T);
  },
  t_pit(b, W, H, T) {
    creep(b, W, H, 61);
    b.mound(b.blob(0, 0.02, 1.35, 1.25, 0, FLESH_D, 17, { n: 12 }), 0.2, FLESH_D, { top: 0.9 });
    b.flat(b.blob(0, 0.08, 0.95, 0.85, 0, 0, 18, { n: 12, jit: 0.08 }), 0.2, '#120c07');
    b.flat(b.blob(0, 0.12, 0.65, 0.55, 0, 0, 19, { n: 12, jit: 0.08 }), 0.2, '#060403');
    // huge ribs arching over the pit
    for (let i = 0; i < 4; i++) {
      const y = -0.75 + i * 0.5;
      for (const s of [-1, 1]) {
        const x0 = s * 1.1;
        b.pipe(x0, y, 0.15, s * 0.65, y, 0.95, 0.15, BONE);
        b.pipe(s * 0.65, y, 0.95, s * 0.12, y, 1.05, 0.11, BONE);
        b.rectOn(x0 - 0.12, y - 0.1, 0.24, 0.2, 0.15, T);
      }
    }
    b.glow(0, 0.1, 0.1, 0.6, AMBER, 0.25);
    boneSpike(b, -1.2, 1.0, 0.1, 0.1, 0.5); boneSpike(b, 1.2, 1.0, 0.1, 0.1, 0.45);
  },
  t_spire(b, W, H, T) {
    creep(b, W, H, 71);
    b.mound(b.blob(0, 0.2, 1.2, 1.05, 0, FLESH, 20, { n: 12 }), 0.4, FLESH, { gloss: 0.2 });
    fleshDetail(b, 0, 0.2, 1.15, 1.0, 0.4, 20, T);
    // twisted spire with comb cells
    b.spire(0, 0.15, 0.78, 2.6, BONE_D, { n: 7, z0: 0.3, ax: 0.15, ay: -0.2, rot: 0.3 });
    if (b.drawing) {
      for (let i = 0; i < 9; i++) {
        const t = 0.15 + (i / 9) * 0.65, a = i * 2.1;
        const r = 0.78 * (1 - t) * 0.75;
        const x = Math.cos(a) * r + 0.15 * t, y = Math.sin(a) * r * 0.4 + 0.15 + 0.3 - 0.2 * t;
        if (Math.sin(a) < -0.2) continue;
        b.flat(b.blob(x, y, 0.07 * (1 - t) + 0.04, 0.05, 0, 0, i, { n: 6, jit: 0.1 }), 0.3 + t * 2.6, '#1a1408');
      }
    }
    sac(b, 0.15, -0.1, 1.55, 0.2, T, { cast: false });
    sac(b, -0.72, 0.62, 0.3, 0.24, T);
    sac(b, 0.75, 0.66, 0.3, 0.22, T);
    b.glow(0.17, -0.05, 2.9, 0.14, AMBER, 0.9, true);
  },
  t_spine(b, W, H, T) {
    creep(b, W, H, 81);
    b.mound(b.blob(0, 0.1, 0.78, 0.7, 0, FLESH, 22, { n: 10 }), 0.42, FLESH, { gloss: 0.3 });
    fleshDetail(b, 0, 0.1, 0.75, 0.68, 0.42, 22, T);
    b.dome(0, 0.12, 0.38, 0.3, T, { z0: 0.3, hi: 0.6, gloss: 0.6 });
    for (const [x, y, h, ax, ay] of [[-0.35, -0.2, 1.3, -0.2, -0.15], [0.35, -0.22, 1.2, 0.18, -0.2], [0, -0.42, 1.55, 0, -0.25], [-0.45, 0.25, 0.9, -0.25, 0.05], [0.48, 0.28, 0.95, 0.25, 0.05]])
      boneSpike(b, x, y, 0.3, 0.12, h, { ax, ay });
    b.glow(0, 0.12, 0.75, 0.22, AMBER, 0.85, true);
  },
};

// ================================================================== Lumen Accord
function octo(W, H, inset = 0.04, cut = 0.32) {
  const w2 = W / 2 - inset, h2 = H / 2 - inset, c = Math.min(cut, w2, h2);
  return [-w2 + c, -h2, w2 - c, -h2, w2, -h2 + c, w2, h2 - c, w2 - c, h2, -w2 + c, h2, -w2, h2 - c, -w2, -h2 + c];
}
function platform(b, W, H, T, h = 0.14) {
  const m = Math.min(W, H);
  b.prism(octo(W, H, 0.04, m * 0.22), h * 0.6, '#76869a', { bev: 0.04, roof: '#a4b1c0', wall: '#66768a' });
  b.prism(octo(W, H, 0.16, m * 0.19), h * 0.4, '#cfd8e2', { z0: h * 0.6, bev: 0.05, roof: '#cdd6e0', wall: '#94a2b2' });
  if (!b.drawing) return;
  const { ctx } = b;
  const ring = (ins, cut, col, w, a = 1) => {
    const q = octo(W, H, ins, cut);
    const p = []; for (let i = 0; i < q.length; i += 2) p.push(q[i], b.Y(q[i + 1], h));
    ctx.lineWidth = w; ctx.strokeStyle = css(col, a); ctx.stroke(pPoly(p));
    return q;
  };
  // seams
  const q = octo(W, H, 0.16, m * 0.19);
  ctx.lineWidth = b.px * 1.2; ctx.strokeStyle = 'rgba(80,96,112,0.5)';
  for (let i = 0; i < q.length; i += 2) {
    ctx.beginPath(); ctx.moveTo(q[i] * 0.55, b.Y(q[i + 1] * 0.55, h)); ctx.lineTo(q[i] * 0.97, b.Y(q[i + 1] * 0.97, h)); ctx.stroke();
  }
  // radial shading of the deck and team light slits along the front walls
  const rg = ctx.createRadialGradient(-W * 0.15, b.Y(-H * 0.15, h), m * 0.1, 0, b.Y(0, h), m * 0.75);
  rg.addColorStop(0, 'rgba(255,255,255,0.25)');
  rg.addColorStop(1, 'rgba(70,90,120,0.22)');
  const deck = octo(W, H, 0.16, m * 0.19), dq = [];
  for (let i = 0; i < deck.length; i += 2) dq.push(deck[i], b.Y(deck[i + 1], h));
  ctx.fillStyle = rg; ctx.fill(pPoly(dq));
  // team-coloured energy inlay with a white-hot core
  ring(0.3, m * 0.16, T, 0.22, 0.25);
  ring(0.3, m * 0.16, T, 0.1, 0.95);
  ring(0.3, m * 0.16, tint(T, 0.7), 0.025, 0.9);
  b.glow(0, 0, h, m * 0.55, VIOLET, 0.16);
}
function pylon(b, x, y, h, T) {
  // slender curved pearl fin, standing tangent to the platform, with a team crystal tip
  const a = Math.atan2(y, x);
  const c = Math.cos(a), s = Math.sin(a);
  const P = (u, v) => [x - s * u + c * v, y + c * u + s * v];
  const pts = [];
  for (let i = 0; i <= 6; i++) { const u = -0.24 + (i / 6) * 0.48, q = 1 - (u / 0.24) ** 2; pts.push(...P(u, 0.03 + 0.07 * q)); }
  for (let i = 5; i >= 1; i--) { const u = -0.24 + (i / 6) * 0.48, q = 1 - (u / 0.24) ** 2; pts.push(...P(u, 0.03 - 0.06 * q)); }
  b.prism(pts, h, PEARL, { z0: 0.14, bev: 0.025, roof: '#f6f8fb', wall: '#b4bfcc' });
  b.crystal(x, y, 0.07, 0.34, T, { z0: 0.16 + h, glowA: 0.55, glowR: 3 });
}
const LUMEN = {
  l_hub: {
    draw(b, W, H, T) {
      platform(b, W, H, T, 0.14);
      b.prism(octo(2.6, 2.6, 0, 0.6), 0.22, SILVER, { z0: 0.14, bev: 0.06, roof: '#d4dce5', wall: '#8995a3' });
      b.prism(octo(1.6, 1.6, 0, 0.4), 0.16, PEARL, { z0: 0.36, bev: 0.05 });
      b.glow(0, 0, 0.52, 0.9, T, 0.45);
      b.glow(0, 0, 0.52, 0.45, TEAL, 0.6, true);
      for (const [x, y] of [[-1.18, -1.18], [1.18, -1.18], [-1.18, 1.18], [1.18, 1.18]]) pylon(b, x, y, 1.1, T);
      for (const [x, y] of [[0, -1.6], [1.6, 0], [0, 1.6], [-1.6, 0]]) b.crystal(x, y, 0.13, 0.42, T, { z0: 0.18, glowA: 0.3 });
    },
    float(b, T) { b.crystal(0, 0, 0.36, 2.2, T, { z0: 0.7, glowR: 2.6, glowA: 0.6, waist: 0.3 }); },
    fbox: [-0.9, -2.0, 0.9, 0.5],
  },
  l_supply: {
    draw(b, W, H, T) {
      platform(b, W, H, T, 0.12);
      b.prism(regular(0, 0, 0.4, 6, 0), 0.2, SILVER, { z0: 0.12, bev: 0.04, roof: '#d4dce5' });
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU - Math.PI / 2; pylon(b, Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0.45, T); }
    },
    float(b, T) { b.crystal(0, 0, 0.2, 1.1, T, { z0: 0.45, glowA: 0.5 }); },
    fbox: [-0.6, -1.3, 0.6, 0.4],
  },
  l_extract: {
    draw(b, W, H, T) {
      b.prism(regular(0, 0, 0.96, 8, Math.PI / 8), 0.14, PEARL, { bev: 0.06, wall: '#9aa6b4' });
      b.flat(regular(0, 0, 0.52, 8, Math.PI / 8), 0.14, '#1d3a3a');
      b.glow(0, 0, 0.14, 0.62, FLUX, 0.7, true);
      b.glow(0, 0, 0.6, 0.5, TEAL, 0.35);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + Math.PI / 6; pylon(b, Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0.7, T); }
    },
    float(b, T) { b.crystal(-0.25, -0.05, 0.13, 0.5, T, { z0: 0.75, glowA: 0.35 }); b.crystal(0.25, 0.05, 0.13, 0.5, T, { z0: 0.85, glowA: 0.35 }); },
    fbox: [-0.6, -1.1, 0.6, 0.4],
  },
  l_sanctum: {
    draw(b, W, H, T) {
      platform(b, W, H, T, 0.14);
      b.dome(0, -0.25, 1.0, 0.75, PEARL, { z0: 0.14, gloss: 0.35, lo: 0.4 });
      if (b.drawing) {
        // ribs over the dome
        const { ctx } = b;
        const y0 = b.Y(-0.25, 0.14), rise = 0.75 * K;
        for (const k of [0.38, 0.75]) {
          for (const [dx, col, w] of [[0.012, 'rgba(60,70,90,0.45)', 0.05], [-0.012, 'rgba(255,255,255,0.8)', 0.025]]) {
            ctx.lineWidth = w; ctx.strokeStyle = col;
            ctx.beginPath(); ctx.ellipse(dx, y0, k, Math.sqrt(1 + rise * rise), 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
          }
        }
        ctx.lineWidth = 0.06; ctx.strokeStyle = css(T, 0.8);
        ctx.beginPath(); ctx.ellipse(0, y0, 0.98, 0.98, 0, Math.PI * 0.05, Math.PI * 0.95); ctx.stroke();
      }
      // team crystal inlays on the dome
      for (const [x, y] of [[-0.62, -0.15], [0.62, -0.15], [0, -0.85]]) b.crystal(x, y, 0.1, 0.4, T, { z0: 0.55, glowA: 0.4 });
      // warp gate arch at the front
      if (b.drawing) {
        const { ctx } = b;
        const gx = 0, gy = b.Y(0.95, 0.14), r = 0.5;
        const arch = new Path2D();
        arch.ellipse(gx, gy - r * 0.55, r, r * 0.95, 0, Math.PI, TAU);
        arch.lineTo(gx + r * 0.72, gy);
        arch.ellipse(gx, gy - r * 0.55, r * 0.72, r * 0.68, 0, TAU, Math.PI, true);
        arch.lineTo(gx - r, gy - r * 0.55);
        const g = ctx.createRadialGradient(gx, gy - r * 0.5, 0, gx, gy - r * 0.5, r * 0.75);
        g.addColorStop(0, css(tint(T, 0.7), 0.95)); g.addColorStop(0.6, css(T, 0.75)); g.addColorStop(1, css(TEAL, 0.4));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(gx, gy - r * 0.55, r * 0.72, r * 0.68, 0, Math.PI, TAU); ctx.lineTo(gx + r * 0.72, gy); ctx.lineTo(gx - r * 0.72, gy); ctx.fill();
        const ag = ctx.createLinearGradient(gx - r, 0, gx + r, 0);
        ag.addColorStop(0, '#ffffff'); ag.addColorStop(0.5, PEARL); ag.addColorStop(1, '#8e9aa8');
        ctx.fillStyle = ag; ctx.fill(arch);
        ctx.lineWidth = b.px; ctx.strokeStyle = 'rgba(10,14,20,0.55)'; ctx.stroke(arch);
      }
    },
  },
  l_archive: {
    draw(b, W, H, T) {
      platform(b, W, H, T, 0.12);
      b.prism(octo(2.3, 0.9, 0, 0.3), 0.32, PEARL, { z0: 0.12, bev: 0.1, roof: '#eef2f6', wall: '#a6b2bf' });
      for (let i = 0; i < 3; i++) b.rectOn(-0.85 + i * 0.6, -0.12, 0.5, 0.18, 0.44, '#264648', { inset: true });
      for (let i = 0; i < 3; i++) b.glow(-0.6 + i * 0.6, -0.03, 0.44, 0.3, TEAL, 0.5);
    },
    float(b, T) { for (let i = 0; i < 3; i++) b.crystal(-0.85 + i * 0.85, -0.05, 0.13, 0.75, T, { z0: 0.65 + (i === 1 ? 0.15 : 0), glowA: 0.4, n: 4 }); },
    fbox: [-1.3, -1.35, 1.3, 0.3],
  },
  l_resonator: {
    draw(b, W, H, T) {
      platform(b, W, H, T, 0.14);
      for (const s of [-1, 1]) {
        const pts = [];
        for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * Math.PI; pts.push(s * (0.55 + Math.cos(a) * 0.55), Math.sin(a) * 0.95); }
        for (let i = 6; i >= 0; i--) { const a = -Math.PI / 2 + (i / 6) * Math.PI; pts.push(s * (0.55 + Math.cos(a) * 0.32), Math.sin(a) * 0.78); }
        b.prism(pts, 1.25, PEARL, { z0: 0.14, bev: 0.05, roof: '#f2f5f8', wall: '#aab5c2' });
        b.prism([s * 0.95, -0.15, s * 1.05, 0, s * 0.95, 0.15, s * 0.88, 0], 0.06, T, { z0: 1.39, bev: 0, ol: 0 });
      }
      b.cyl(0, 0, 0.3, 0.2, SILVER, { z0: 0.14 });
      b.glow(0, 0, 0.34, 0.5, TEAL, 0.5, true);
    },
    float(b, T) { b.crystal(0, 0, 0.18, 1.1, T, { z0: 0.55, glowA: 0.5 }); },
    fbox: [-0.7, -1.4, 0.7, 0.4],
  },
  l_skyloom: {
    draw(b, W, H, T) {
      platform(b, W, H, T, 0.14);
      b.cyl(0, 0, 0.28, 0.9, PEARL, { z0: 0.14, roof: '#f4f7fa' });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU - Math.PI / 2;
        const c = Math.cos(a), s = Math.sin(a);
        b.pipe(c * 1.15, s * 1.15, 0.14, c * 0.95, s * 0.95, 0.9, 0.14, PEARL);
        b.pipe(c * 0.95, s * 0.95, 0.9, c * 0.3, s * 0.3, 1.05, 0.1, SILVER);
        b.crystal(c * 1.15, s * 1.15, 0.1, 0.35, T, { z0: 0.16, glowA: 0.35 });
      }
      b.glow(0, 0, 1.05, 0.35, TEAL, 0.7, true);
    },
  },
  l_obelisk: {
    draw(b, W, H, T) {
      platform(b, W, H, T, 0.12);
      b.prism(regular(0, 0.05, 0.42, 4, Math.PI / 4), 0.25, SILVER, { z0: 0.12, bev: 0.05 });
      b.spire(0, 0.05, 0.3, 1.9, PEARL, { n: 4, z0: 0.37, rot: Math.PI / 4, hi: 0.35, lo: 0.4 });
      b.glow(0, 0.05, 1.0, 0.25, T, 0.4);
    },
    float(b, T) { b.crystal(0, 0.05, 0.18, 0.6, T, { z0: 2.2, glowA: 0.6, glowR: 3 }); },
    fbox: [-0.6, -2.05, 0.6, -0.8],
  },
};

const MODELS = {};
for (const [id, fn] of Object.entries(FORGE)) MODELS[id] = { draw: fn };
for (const [id, fn] of Object.entries(THORN)) MODELS[id] = { draw: fn, breathe: true };
for (const [id, m] of Object.entries(LUMEN)) MODELS[id] = m;

// ================================================================== sprites
const STEPS = 10;

function render(T, color, zb, state, seed) {
  const [W, H] = T.size;
  const m = MODELS[T.id];
  const team = teamTone(color);
  const cw = Math.ceil((W + M.l + M.r) * zb), ch = Math.ceil((H + M.t + M.b) * zb);
  const ox = (W / 2 + M.l) * zb, oy = (H / 2 + M.t) * zb;
  const out = canvas(cw, ch);
  const g = out.getContext('2d');
  const building = state[0] === 'c';
  const p = building ? (+state.slice(1) + 0.5) / STEPS : 1;
  const fac = T.faction;
  const hs = building && fac === 'forge' ? Math.max(0.06, p) : 1;
  const run = (ctx, pass, h = hs) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(zb, zb);
    const b = new BKit(ctx, zb, pass, h);
    b.wire = css(tint(team, 0.5));
    m.draw(b, W, H, team, seed);
    if (m.float && (pass !== 'draw' || building)) m.float(b, team); // floating parts: shadows always, bodies live
    ctx.restore();
    return b;
  };
  // ground shadow
  const sh = canvas(cw, ch);
  run(sh.getContext('2d'), 'shadow');
  g.globalAlpha = 0.36;
  g.drawImage(sh, 0, 0);
  g.globalAlpha = 1;
  if (!building) {
    run(g, 'draw');
    grime(g, cw, ch, fac);
    if (state === 'd') damage(g, ox, oy, zb, W, H, seed);
  } else if (fac === 'forge') {
    run(g, 'draw');
    // unfinished: bare primer plating, darker, with girders across
    g.save();
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = `rgba(40,44,48,${0.5 * (1 - p) + 0.1})`;
    g.fillRect(0, 0, cw, ch);
    g.restore();
    scaffold(g, ox, oy, zb, W, H, p);
  } else if (fac === 'thorn') {
    const body = canvas(cw, ch);
    run(body.getContext('2d'), 'draw', Math.max(0.15, p));
    g.globalAlpha = 0.35 + 0.65 * p;
    g.drawImage(body, 0, 0);
    g.globalAlpha = 1;
    cocoon(g, ox, oy, zb, W, H, p, team);
  } else {
    const body = canvas(cw, ch);
    run(body.getContext('2d'), 'draw');
    // hologram: the finished form fading in, tinted, plus a glowing wireframe
    const bc = body.getContext('2d');
    bc.globalCompositeOperation = 'source-atop';
    bc.fillStyle = css(mixc(TEAL, team, 0.4), 0.55 * (1 - p));
    bc.fillRect(0, 0, cw, ch);
    g.globalAlpha = 0.25 + 0.6 * p;
    g.drawImage(body, 0, 0);
    g.globalAlpha = 1;
    g.save(); g.globalCompositeOperation = 'lighter';
    run(g, 'wire', 1);
    g.restore();
  }
  const v = cache.put(`b|${T.id}|${color}|${zb}|${state}`, out, ox, oy);
  v.zb = zb;
  return v;
}

// fine material noise over a finished structure (weathered metal, wet flesh, polished shell)
let noisePat = null;
function grime(g, cw, ch, fac) {
  if (!noisePat) {
    noisePat = canvas(128, 128);
    const n = noisePat.getContext('2d');
    for (let i = 0; i < 1800; i++) {
      const x = hash(i, 1) * 128, y = hash(i, 2) * 128, s = 0.6 + hash(i, 3) * 1.6;
      n.fillStyle = hash(i, 4) < 0.6 ? `rgba(0,0,0,${0.12 + hash(i, 5) * 0.2})` : `rgba(255,255,255,${0.06 + hash(i, 5) * 0.12})`;
      n.fillRect(x, y, s, s);
    }
    for (let i = 0; i < 30; i++) {
      const x = hash(i, 7) * 128, y = hash(i, 8) * 128, r = 4 + hash(i, 9) * 10;
      const gr = n.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(30,24,16,0.18)'); gr.addColorStop(1, 'rgba(30,24,16,0)');
      n.fillStyle = gr; n.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  g.save();
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = fac === 'forge' ? 0.6 : fac === 'thorn' ? 0.55 : 0.25;
  g.fillStyle = g.createPattern(noisePat, 'repeat');
  g.fillRect(0, 0, cw, ch);
  g.restore();
}

// soft teal-to-violet iridescence over pearl shells
function sheen(g, cw, ch) {
  const t = canvas(cw, ch);
  const tg = t.getContext('2d');
  tg.drawImage(g.canvas, 0, 0);
  tg.globalCompositeOperation = 'source-in';
  const gr = tg.createLinearGradient(0, 0, cw, ch);
  gr.addColorStop(0, 'rgba(110,255,235,0.9)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.15)');
  gr.addColorStop(1, 'rgba(160,110,255,0.95)');
  tg.fillStyle = gr;
  tg.fillRect(0, 0, cw, ch);
  g.save();
  g.globalCompositeOperation = 'soft-light';
  g.drawImage(t, 0, 0);
  g.restore();
}

function floatSprite(T, color, zb) {
  const key = `bf|${T.id}|${color}|${zb}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = MODELS[T.id];
  const [x0, y0, x1, y1] = m.fbox;
  const c = canvas((x1 - x0) * zb, (y1 - y0) * zb);
  const g = c.getContext('2d');
  g.translate(-x0 * zb, -y0 * zb);
  g.scale(zb, zb);
  m.float(new BKit(g, zb, 'draw', 1), teamTone(color));
  return cache.put(key, c, -x0 * zb, -y0 * zb);
}

function scaffold(g, ox, oy, zb, W, H, p) {
  g.save();
  g.translate(ox, oy);
  g.scale(zb, zb);
  const top = 0.25 + 1.0 * Math.min(1, p + 0.25);
  const w2 = W / 2 - 0.08, h2 = H / 2 - 0.08;
  const lw = 0.045;
  const poles = [];
  for (let i = 0; i <= W; i++) poles.push([-w2 + (2 * w2 * i) / W, -h2], [-w2 + (2 * w2 * i) / W, h2]);
  for (let i = 1; i < H; i++) poles.push([-w2, -h2 + (2 * h2 * i) / H], [w2, -h2 + (2 * h2 * i) / H]);
  g.lineCap = 'round';
  const Y = (y, z) => y - z * K;
  const line = (x1, y1, x2, y2, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  // back (north) frame first, then front
  for (const back of [true, false]) {
    const yy = back ? -h2 : h2;
    for (let z = 0.35; z <= top; z += 0.35) {
      line(-w2, Y(yy, z), w2, Y(yy, z), 'rgba(20,20,20,0.6)', lw * 1.6);
      line(-w2, Y(yy, z), w2, Y(yy, z), '#e0a030', lw);
    }
    for (const [x, y] of poles) {
      if ((y === yy) || (!back && Math.abs(y) < h2 && x > 0) || (back && Math.abs(y) < h2 && x < 0)) {
        line(x, Y(y, 0), x, Y(y, top), 'rgba(20,20,20,0.6)', lw * 1.6);
        line(x, Y(y, 0), x, Y(y, top), '#c9cdd2', lw);
      }
    }
    if (!back) for (const x of [-w2, w2]) for (let z = 0.35; z <= top; z += 0.35) { line(x, Y(-h2, z), x, Y(h2, z), 'rgba(20,20,20,0.6)', lw * 1.6); line(x, Y(-h2, z), x, Y(h2, z), '#e0a030', lw); }
  }
  // a crane jib over the site
  const cx = w2 - 0.1, cy = -h2 + 0.1;
  line(cx, Y(cy, 0), cx, Y(cy, top + 0.5), '#e0a030', lw * 1.4);
  line(cx + 0.2, Y(cy, top + 0.5), -w2 * 0.6, Y(cy, top + 0.5), '#e0a030', lw * 1.2);
  line(-w2 * 0.3, Y(cy, top + 0.5), -w2 * 0.3, Y(cy, top - 0.1), 'rgba(30,30,30,0.9)', lw * 0.4);
  g.restore();
}

function cocoon(g, ox, oy, zb, W, H, p, team) {
  g.save();
  g.translate(ox, oy);
  g.scale(zb, zb);
  const b = new BKit(g, zb, 'draw', 1);
  const k = 0.55 + 0.45 * p;
  const pts = b.blob(0, 0.05, (W / 2 - 0.1) * k, (H / 2 - 0.1) * k, 0, 0, 7, { n: 12, jit: 0.08 });
  g.globalAlpha = 0.9 - 0.45 * p;
  b.mound(pts, (0.5 + Math.min(W, H) * 0.25) * k, '#8a8a5a', { gloss: 0.45, hi: 0.4, lo: 0.5 });
  g.globalAlpha = 1;
  // veins in team colour
  g.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.3;
    const rx = (W / 2 - 0.15) * k, ry = (H / 2 - 0.15) * k;
    g.strokeStyle = css(team, 0.85);
    g.lineWidth = 0.05;
    g.beginPath();
    g.moveTo(Math.cos(a) * rx, Math.sin(a) * ry + 0.05);
    g.quadraticCurveTo(Math.cos(a + 0.4) * rx * 0.5, Math.sin(a + 0.4) * ry * 0.5 - 0.3 * k, 0, -0.35 * k);
    g.stroke();
  }
  b.glow(0, 0, 0.5 * k, 0.6 * k, team, 0.45);
  g.restore();
}

function damage(g, ox, oy, zb, W, H, seed) {
  g.save();
  g.translate(ox, oy);
  g.scale(zb, zb);
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 3 + W; i++) {
    const x = (hash(seed, i, 1) - 0.5) * W * 0.8, y = (hash(seed, i, 2) - 0.5) * H * 0.8 - 0.4, r = 0.25 + hash(seed, i, 3) * 0.3;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(10,8,6,0.75)');
    gr.addColorStop(0.6, 'rgba(20,16,12,0.4)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // cracks
  g.strokeStyle = 'rgba(0,0,0,0.65)';
  g.lineWidth = 0.03;
  for (let i = 0; i < 3; i++) {
    let x = (hash(seed, i, 7) - 0.5) * W * 0.7, y = (hash(seed, i, 8) - 0.5) * H * 0.7 - 0.3;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 4; j++) { x += (hash(seed, i * 9 + j, 9) - 0.5) * 0.4; y += (hash(seed, i * 9 + j, 10) - 0.3) * 0.3; g.lineTo(x, y); }
    g.stroke();
  }
  g.restore();
}

function buildingLook(T, color, zb, state, seed) {
  const key = `b|${T.id}|${color}|${zb}|${state}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (budget.spent > budget.limit) {
    // over this frame's budget: any other zoom of the same look, scaled (re-rendered on a later frame)
    for (const b of ZB) {
      const v = cache.get(`b|${T.id}|${color}|${b}|${state}`);
      if (v) return v;
    }
  }
  const t0 = clock();
  const v = render(T, color, zb, state, seed);
  budget.spent += clock() - t0;
  return v;
}

// ---- turret head (rotates; drawn top-down like a unit)
function turretHead(color, dir, zb) {
  const key = `th|${color}|${dir}|${zb}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const r = zb * 0.5;
  const half = Math.ceil(r * 2.1);
  const c = canvas(half * 2, half * 2);
  const g = c.getContext('2d');
  const ang = (dir / 32) * TAU;
  g.translate(half, half); g.rotate(ang); g.scale(r, r);
  const k = new Kit(g, ang, 1 / r);
  const T = teamTone(color);
  k.tube([0.2, -0.22, 1.55, -0.22], 0.17, DARK, { cap: 'butt' });
  k.tube([0.2, 0.22, 1.55, 0.22], 0.17, DARK, { cap: 'butt' });
  for (const s of [-1, 1]) k.solid(pRect(1.38, s * 0.22 - 0.13, 0.22, 0.26, 0.04), GUN, { R: 0.2, x: 1.49, y: s * 0.22, bev: 0.04 });
  k.solid(pPoly(sym([0.75, -0.3, 0.45, -0.68, -0.55, -0.7, -0.85, -0.4])), STEEL, { R: 0.9, lift: 0.12, gloss: 0.3 });
  k.solid(pPoly(sym([0.4, -0.25, 0.25, -0.5, -0.5, -0.52, -0.62, -0.28])), T, { R: 0.6, bev: 0.06, gloss: 0.25 });
  k.glass(pPoly(sym([0.68, -0.12, 0.5, -0.2, 0.42, -0.08])), 0.55, 0, 0.2);
  k.rivet(-0.7, -0.5); k.rivet(-0.7, 0.5);
  return cache.put(key, c, half, half);
}

// ================================================================== drawing
/** structure centred at screen (x, y); ang (optional) aims a turret */
export function drawBuildingSprite(ctx, e, x, y, z, color, T, now, zb, ang) {
  const m = MODELS[T.id];
  const seed = (e.id || 1) * 7 + 3;
  const real = e.id !== undefined;
  let state = 'n';
  if (!e.done) state = 'c' + Math.min(STEPS - 1, Math.floor((e.prog / T.time) * STEPS));
  else if (real && e.hp < T.hp / 2) state = 'd';
  const v = buildingLook(T, color, zb, state, real ? seed : 3);
  const s = z / v.zb;
  const pulse = m.breathe && e.done ? 1 + Math.sin(now / 520 + seed) * 0.012 : 1;
  const w = v.c.width * s * pulse, h = v.c.height * s * pulse;
  const fy = y + (T.size[1] / 2) * z; // breathe around the front edge so the footprint stays put
  ctx.drawImage(v.c, x - v.ax * s * pulse, fy - (v.ay * s + (T.size[1] / 2) * z) * pulse, w, h);
  if (!e.done) {
    if (T.faction === 'lumen') shimmer(ctx, x, y, z, T, now, e);
    return;
  }
  // live parts
  if (m.float) {
    const f = floatSprite(T, color, zb);
    const bob = Math.sin(now / 650 + seed) * z * 0.06;
    ctx.drawImage(f.c, x - f.ax * s, y - f.ay * s + bob, f.c.width * s, f.c.height * s);
  }
  live(ctx, e, T, x, y, z, color, now, zb, ang, seed);
}

function shimmer(ctx, x, y, z, T, now, e) {
  const [W, H] = T.size;
  const t = (now / 1400 + (e.id || 0) * 0.37) % 1;
  const y0 = y - H * z * 0.5 - z * 0.9, y1 = y + H * z * 0.5;
  const yy = y0 + (y1 - y0) * t;
  const prev = ctx.globalCompositeOperation, pa = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = pa * 0.35;
  ctx.fillStyle = '#7ff6ff';
  ctx.fillRect(x - W * z * 0.45, yy, W * z * 0.9, Math.max(1, z * 0.06));
  ctx.globalAlpha = pa * 0.12;
  ctx.fillRect(x - W * z * 0.45, yy - z * 0.2, W * z * 0.9, z * 0.2);
  ctx.globalCompositeOperation = prev;
  ctx.globalAlpha = pa;
}

function live(ctx, e, T, x, y, z, color, now, zb, ang, seed) {
  const id = T.id;
  const s = z / zb;
  const pa = ctx.globalAlpha;
  if (id === 'f_turret') {
    const a = ang ?? (e.id !== undefined ? Math.sin(now / 2400 + seed) * 1.6 + seed : -Math.PI / 2);
    const dir = ((Math.round((a / TAU) * 32) % 32) + 32) % 32;
    const v = turretHead(color, dir, zb);
    ctx.drawImage(v.c, x - v.ax * s, y + 0.05 * z - 0.48 * K * z - v.ay * s, v.c.width * s, v.c.height * s);
  } else if (id === 'f_hub') {
    // rotating radar dish on the roof
    const cx = x + 1.2 * z, cy = y + (-0.7 - 1.27 * K) * z;
    const a = now / 900 + seed;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.75);
    ctx.rotate(a);
    ctx.fillStyle = '#c3cad2';
    ctx.strokeStyle = 'rgba(10,12,14,0.7)';
    ctx.lineWidth = Math.max(1, z * 0.025);
    ctx.beginPath(); ctx.ellipse(0, 0, z * 0.36, z * 0.14, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7d868f';
    ctx.beginPath(); ctx.ellipse(0, z * 0.03, z * 0.3, z * 0.07, 0, 0, Math.PI); ctx.fill();
    ctx.restore();
    blink(ctx, x - 0.05 * z, y + (-1.3 - 1.85 * K) * z, z, now, seed, '#ff5040');
  } else if (id === 'f_foundry') {
    const gs = glowSprite(HOT);
    const r = z * 0.75;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = pa * (0.25 + 0.2 * Math.sin(now / 230 + seed) + 0.1 * Math.sin(now / 97));
    ctx.drawImage(gs, x - 0.4 * z - r, y + (0.85 - 0.25 * K) * z - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = pa;
  } else if (id === 'f_airstrip') {
    const n = 8;
    const k = Math.floor(now / 140) % n;
    for (let i = 0; i < n; i++) {
      const on = i === k || i === (k + 4) % n;
      const px = x + (-1.3 + (i % 4) * 0.86) * z, py = y + (i < 4 ? 1.36 : -1.36 - 0.1 * K) * z - 0.1 * K * z;
      ctx.fillStyle = on ? '#fff3b0' : 'rgba(120,90,30,0.8)';
      const r = Math.max(1, z * (on ? 0.06 : 0.035));
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    }
  } else if (id === 'f_supply' || id === 'f_airstrip' || id === 'f_extract') {
    // nothing extra
  } else if (T.faction === 'thorn') {
    // pulsing glow of the heart / sacs
    const gs = glowSprite(color);
    const r = z * Math.min(T.size[0], T.size[1]) * 0.32;
    const hy = id === 't_spire' ? -2.2 : id === 't_hub' ? -0.75 : -0.35;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = pa * (0.12 + 0.1 * Math.sin(now / 520 + seed));
    ctx.drawImage(gs, x - r, y + hy * z - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = pa;
  } else if (id === 'l_skyloom') {
    // crystals orbiting the spindle
    const v = floatSpriteSmall(color, zb);
    for (let i = 0; i < 3; i++) {
      const a = now / 1600 + (i / 3) * TAU + seed;
      const px = x + Math.cos(a) * z * 0.75, py = y + Math.sin(a) * z * 0.5 - 1.25 * K * z;
      ctx.drawImage(v.c, px - v.ax * s, py - v.ay * s, v.c.width * s, v.c.height * s);
    }
  } else if (id === 'l_resonator') {
    const t = (now / 1100 + seed) % 1;
    ctx.strokeStyle = css(tint(color, 0.5), 0.7 * (1 - t));
    ctx.lineWidth = Math.max(1, z * 0.05);
    ctx.beginPath(); ctx.ellipse(x, y - 0.9 * K * z, z * (0.25 + t * 0.4), z * (0.12 + t * 0.2), 0, 0, TAU); ctx.stroke();
  }
}

function floatSpriteSmall(color, zb) {
  const key = `bfs|${color}|${zb}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = canvas(zb * 0.8, zb * 1.0);
  const g = c.getContext('2d');
  g.translate(zb * 0.4, zb * 0.75);
  g.scale(zb, zb);
  new BKit(g, zb, 'draw', 1).crystal(0, 0, 0.12, 0.45, teamTone(color), { z0: 0, glowA: 0.45, glowR: 2.4 });
  return cache.put(key, c, zb * 0.4, zb * 0.75);
}

function blink(ctx, x, y, z, now, seed, col) {
  const on = (now / 900 + seed * 0.1) % 1 < 0.5;
  if (!on) return;
  const gs = glowSprite(col, 32);
  const r = z * 0.16;
  const op = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(gs, x - r, y - r, r * 2, r * 2);
  ctx.globalCompositeOperation = op;
}

/** icon of a structure: the finished model drawn into a square canvas */
export function drawBuildingIcon(ctx, T, color, size) {
  const [W, H] = T.size;
  const zb = (size * 0.86) / Math.max(W + 0.4, H + 1.1);
  const v = render(T, color, zb, 'n', 3);
  const cx = size / 2, cy = size / 2 + zb * 0.35;
  ctx.drawImage(v.c, cx - v.ax, cy - v.ay);
  const m = MODELS[T.id];
  if (m.float) {
    const f = floatSprite(T, color, zb);
    ctx.drawImage(f.c, cx - f.ax, cy - f.ay);
  }
  if (T.id === 'f_turret') {
    const h = turretHead(color, 28, zb);
    ctx.drawImage(h.c, cx - h.ax, cy + 0.05 * zb - 0.48 * K * zb - h.ay);
  }
}
