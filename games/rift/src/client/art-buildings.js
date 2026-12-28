// Structure models (original designs) in the oblique building kit, plus their cached sprites, construction looks
// (Forge scaffolding, Thornkin cocoon, Lumen warp-in), damage, and the few live overlays (dish, lights, floating
// crystals). Coordinates: tiles, origin at the footprint centre, y down (south).
import { TYPES } from '../sim/data.js';
import { TAU, ZB, Kit, cache, budget, clock, canvas, silhouette, glowSprite, blobShadow, rgbOf, css, tint, mixc, teamTone, accents, hash, pPoly, pBlob, pEll, pRect, regular, sym } from './art-kit.js';
import { BKit, K, sEll, lens } from './art-bkit.js';

// ---- palettes
const STEEL = '#6f7882', STEEL_L = '#838c96', GUN = '#454c55', DARK = '#23282e', OLIVE = '#636f42', CONCRETE = '#7a7d78';
const GLASS = '#8fe6ff', HOT = '#ff8a2a';
const BONE = '#dccfa8', BONE_D = '#b3a47a', FLESH = '#5b6e31', FLESH_D = '#3a4720', MAT = '#3d4423', AMBER = '#ffad2e';
const BARK = '#5e4329', BARK_D = '#3b2a17', BARK_L = '#8a6a45'; // the Taproot's old roots
const PEARL = '#bfc7d2', PEARL_L = '#d3d9e1', GOLD = '#c9a65a', VIOLET = '#9d84f5';
const FLUX = '#7dff8e';

/** big team-coloured surfaces (roofs, domes): the team colour a little toward steel, so it reads as paint */
const paint = (T) => mixc(T, STEEL, 0.18);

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
      b.box(x, -0.3, 1.26, 1.86, 0.62, OLIVE, { bev: 0.07, roof: paint(T) });
      b.box(x + 0.1, -0.2, 1.06, 0.34, 0.04, tint(T, 0.3), { z0: 0.62, bev: 0.02 });
      b.box(x + 0.1, 0.24, 1.06, 0.12, 0.03, b.hazardCol, { z0: 0.62, bev: 0.0, ol: 0 });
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
    for (let i = 0; i < 2; i++) b.flat([-0.3, 1.45 + i * 0.16, 0, 1.33 + i * 0.16, 0.3, 1.45 + i * 0.16, 0.3, 1.52 + i * 0.16, 0, 1.4 + i * 0.16, -0.3, 1.52 + i * 0.16], 0.08, T);
    banner(b, -1.6, -1.5, 1.05, 0.55, T);
  },
  f_supply(b, W, H, T) {
    forgePad(b, W, H);
    b.cyl(0, -0.05, 0.74, 0.3, STEEL, {});
    b.cyl(0, -0.05, 0.74, 0.13, T, { z0: 0.3, cast: false, rim: false });
    b.cyl(0, -0.05, 0.74, 0.17, STEEL, { z0: 0.43, cast: false });
    b.dome(0, -0.05, 0.6, 0.3, paint(T), { z0: 0.6, gloss: 0.3 });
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
    b.box(-0.22, 0.1, 0.44, 0.2, 0.12, b.hazardCol, { z0: 1.05, bev: 0.02 });
  },
  f_barracks(b, W, H, T) {
    forgePad(b, W, H);
    // long hall with ribbed roof
    b.box(-1.36, -1.25, 2.72, 1.95, 0.78, OLIVE, { bev: 0.1, roof: paint(T) });
    for (let i = 0; i < 9; i++) b.rectOn(-1.18 + i * 0.29, -1.12, 0.05, 1.7, 0.78, 'rgba(0,0,0,0.28)');
    b.box(-1.2, -0.45, 2.4, 0.4, 0.04, OLIVE, { z0: 0.78, bev: 0.02 });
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
      b.rectOn(x, -0.8, 0.32, 1.18, 0.62, paint(T));
      b.rectOn(x + 0.32, -0.8, 0.14, 1.18, 0.62, '#3f6f84');
      b.rectOn(x + 0.32, -0.8, 0.04, 1.18, 0.62, 'rgba(200,250,255,0.6)');
    }
    b.hazardWall(-1.4, 2.2, 0.47, 0.0, 0.1, 0.07);
    b.onWall(-1.3, 2.0, 0.47, 0.22, 0.4, T, {});
    // test bay: shell rack and crane
    b.box(0.88, -0.75, 0.5, 1.2, 0.12, GUN, { bev: 0.03 });
    for (let i = 0; i < 4; i++) b.cyl(1.13, -0.6 + i * 0.28, 0.1, 0.32, '#b8862e', { z0: 0.12, roof: '#d9b25a' });
    b.pipe(0.8, -0.85, 0.62, 0.8, -0.85, 1.25, 0.06, b.hazardCol);
    b.pipe(0.8, -0.85, 1.25, 1.3, -0.2, 1.25, 0.05, b.hazardCol);
    b.pipe(1.3, -0.2, 1.25, 1.3, -0.2, 0.7, 0.015, DARK);
  },
  f_foundry(b, W, H, T) {
    forgePad(b, W, H);
    b.box(0.62, -1.38, 0.74, 2.5, 0.45, STEEL, { bev: 0.05 });
    for (let i = 0; i < 6; i++) b.rectOn(0.72, -1.25 + i * 0.4, 0.54, 0.22, 0.45, '#2c3136', { inset: true });
    b.box(-1.4, -1.3, 2.0, 2.15, 0.88, GUN, { bev: 0.09 });
    b.box(-1.28, -1.18, 0.86, 1.86, 0.05, paint(T), { z0: 0.88, bev: 0.03 });
    b.box(-0.34, -1.18, 0.86, 1.86, 0.05, paint(T), { z0: 0.88, bev: 0.03 });
    b.rivets([-1.3, -1.2, 0.5, -1.2, -1.3, 0.7, 0.5, 0.7], 0.88);
    // furnace mouth
    b.onWall(-1.0, 1.2, 0.85, 0.05, 0.5, '#2a1208');
    b.onWall(-0.92, 1.04, 0.85, 0.05, 0.38, HOT, { ol: 0 });
    b.glow(-0.4, 0.85, 0.2, 0.8, HOT, 0.5);
    b.hazardWall(-1.1, 0.1, 0.85, 0, 0.55, 0.05); b.hazardWall(0.2, 0.1, 0.85, 0, 0.55, 0.05);
    // smokestacks
    for (const y of [-1.0, -0.25]) {
      b.cyl(-0.85 + (y + 1) * 0.9, y, 0.2, 1.65, STEEL, { roof: '#2a2d30' });
      b.cyl(-0.85 + (y + 1) * 0.9, y, 0.21, 0.16, T, { z0: 1.15, cast: false, rim: false });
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
      ctx.lineWidth = 0.14; ctx.strokeStyle = css(T, 0.95);
      ctx.beginPath(); ctx.ellipse(0.25, cy, 0.66, 0.66, 0, 0, TAU); ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
      const y = 0.65 - i * 0.32;
      b.flat([0.25, y - 0.18, 0.55, y, 0.55, y + 0.1, 0.25, y - 0.08, -0.05, y + 0.1, -0.05, y], 0.1, T);
    }
    // control tower
    b.box(-1.4, -1.35, 0.72, 0.72, 1.05, STEEL, { bev: 0.05 });
    b.box(-1.46, -1.42, 0.84, 0.84, 0.28, '#3e7a92', { z0: 1.05, bev: 0.04, roof: paint(T) });
    b.onWall(-1.46, 0.84, -0.58, 1.08, 1.3, GLASS, { glass: true });
    b.pipe(-1.1, -1.1, 1.33, -1.1, -1.1, 1.8, 0.035, '#9aa3ad');
    b.glow(-1.1, -1.1, 1.8, 0.1, '#ff5040', 0.9, true);
    b.box(-1.36, -0.5, 0.45, 0.24, 0.05, T, { z0: 0 , bev: 0 });
    b.box(-0.55, -1.38, 0.32, 2.7, 0.03, paint(T), { z0: 0.1, bev: 0 });
    // fuel tanks
    b.cyl(1.05, -1.05, 0.28, 0.45, STEEL_L, {});
    b.cyl(1.05, -1.05, 0.29, 0.14, T, { z0: 0.22, cast: false, rim: false });
  },
  f_turret(b, W, H, T) {
    forgePad(b, W, H);
    b.prism(regular(0, 0.05, 0.78, 8, Math.PI / 8), 0.42, STEEL, { bev: 0.07 });
    b.prism(regular(0, 0.05, 0.62, 8, Math.PI / 8), 0.06, T, { z0: 0.42, bev: 0.03 });
    b.rivets(regular(0, 0.05, 0.7, 8, 0), 0.42, 0.03);
    b.hazardWall(-0.3, 0.6, 0.83, 0.04, 0.16, 0.06);
  },
  x_governor(b, W, H, T) {
    // The Sink Governor (Chapter 2's objective, kit-only): the Board's lock on the Sink's valve. A great valve drum on
    // an octagonal plinth, the Sink's trunk main running through it east to west, four hazard-striped lock clamps
    // biting the drum, a valve wheel on top and, from its centre, the lock column and the relay mast with a violet
    // beacon (the signature at far zoom: a round drum with a ring and a tall mast).
    forgePad(b, W, H);
    // the trunk main, under the plinth, with flanged collars at the pad edges
    b.box(-1.98, 0.28, 3.96, 0.5, 0.3, GUN, { bev: 0.06, roof: STEEL });
    for (const x of [-1.86, -1.5, 1.32, 1.68]) b.box(x, 0.22, 0.16, 0.62, 0.38, STEEL_L, { bev: 0.03 });
    b.rivets([-1.78, 0.53, -1.42, 0.53, 1.4, 0.53, 1.76, 0.53], 0.38, 0.03);
    // octagonal plinth
    b.prism(regular(0, 0.05, 1.42, 8, Math.PI / 8), 0.24, CONCRETE, { bev: 0.06 });
    b.rivets(regular(0, 0.05, 1.3, 8, 0), 0.24, 0.035);
    // four lock clamps (back pair first, so the drum covers them; the front pair after it)
    const clamp = (x, y) => { b.box(x - 0.2, y - 0.2, 0.4, 0.4, 0.78, b.hazardCol, { z0: 0.24, bev: 0.04, roof: tint(b.hazardCol, 0.2) }); b.box(x - 0.12, y - 0.12, 0.24, 0.24, 0.1, GUN, { z0: 1.02, bev: 0.02 }); };
    clamp(-1.02, -0.45); clamp(1.02, -0.45);
    // the valve drum with a team band and a darker cap
    b.cyl(0, 0.05, 0.98, 0.72, STEEL, { z0: 0.24 });
    b.cyl(0, 0.05, 0.995, 0.12, T, { z0: 0.5, cast: false, rim: false });
    b.cyl(0, 0.05, 0.9, 0.08, GUN, { z0: 0.96 });
    clamp(-1.02, 0.55); clamp(1.02, 0.55);
    // the valve wheel: a rim on spokes over the cap
    b.cyl(0, 0.05, 0.74, 0.06, DARK, { z0: 1.04, cast: false });
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 4; b.pipe(-Math.cos(a) * 0.68, 0.05 - Math.sin(a) * 0.68, 1.12, Math.cos(a) * 0.68, 0.05 + Math.sin(a) * 0.68, 1.12, 0.05, STEEL_L); }
    b.cyl(0, 0.05, 0.78, 0.04, b.hazardCol, { z0: 1.1, cast: false, rim: false });
    b.cyl(0, 0.05, 0.62, 0.05, '#2b3036', { z0: 1.1, cast: false, rim: false });
    // the lock column and the relay mast
    b.cyl(0, 0.05, 0.26, 0.5, STEEL_L, { z0: 1.1 });
    b.cyl(0, 0.05, 0.28, 0.08, T, { z0: 1.4, cast: false, rim: false });
    b.pipe(0, 0.05, 1.6, 0, 0.05, 2.7, 0.06, '#9aa3ad');
    b.pipe(-0.22, 0.05, 2.25, 0.22, 0.05, 2.25, 0.03, '#9aa3ad');
    b.glow(0, 0.05, 2.7, 0.16, VIOLET, 0.9, true);
    // flux sight-glasses where the trunk main leaves the pad (C5 review against the crown map: the Sink's flux, as in
    // its flux mouths, shows at both ends of the lock at any zoom; green since C8, like every flux in the game)
    for (const x of [-1.86, 1.68]) b.glow(x + 0.08, 0.53, 0.4, 0.18, FLUX, 0.9, true); // 0.18: the 0.11 glass was a 2-3 px dot (C6 review)
    banner(b, -1.55, -1.55, 0.08, 0.7, T);
  },
  f_crane(b, W, H, T) {
    // Crane Hall (Deep Tier): a heavy fabrication hall. A roofed shop on the west, an open assembly bay on the east
    // with a hazard-striped cradle, and over the bay a tall travelling gantry crane (the signature: two yellow
    // trestles and a girder with a team-coloured trolley and a hook). Unlike the Foundry (stacks) or the Barracks (a
    // hall and a tower), it reads as a crane frame at any zoom.
    forgePad(b, W, H);
    // gantry rails along the north and south edges of the pad
    for (const y of [-1.38, 1.18]) b.box(-1.42, y, 2.84, 0.1, 0.06, GUN, { bev: 0.02 });
    // the shop: tall olive hall, team roof with skylight ribs, windows on its south wall
    b.box(-1.4, -1.32, 1.3, 2.2, 0.92, OLIVE, { bev: 0.08, roof: paint(T) });
    for (let i = 0; i < 4; i++) b.rectOn(-1.3 + i * 0.3, -1.2, 0.06, 1.96, 0.92, 'rgba(0,0,0,0.28)');
    b.box(-1.3, -0.4, 1.1, 0.24, 0.04, tint(T, 0.3), { z0: 0.92, bev: 0.02 });
    windows(b, -1.32, -0.18, 0.88, 0.5, 0.7, 3);
    b.onWall(-1.12, 0.6, 0.88, 0, 0.36, '#1a1e22');
    b.hazardWall(-1.22, 0.8, 0.88, 0.36, 0.44, 0.06);
    // the open bay: back and side walls, a dark well with a cradle in it
    b.box(-0.08, -1.32, 1.48, 0.18, 0.55, STEEL, { bev: 0.03 });
    b.box(1.22, -1.14, 0.18, 1.86, 0.55, STEEL, { bev: 0.03 });
    b.flat([-0.08, -1.14, 1.22, -1.14, 1.22, 0.72, -0.08, 0.72], 0.08, '#1c1f22');
    b.hazard(0.02, 0.52, 1.1, 0.12, 0.08, 0.08);
    for (const x of [0.18, 0.9]) b.box(x, -0.85, 0.14, 1.2, 0.18, b.hazardCol, { z0: 0.08, bev: 0.02 });
    b.box(0.12, -0.3, 0.98, 0.14, 0.1, GUN, { z0: 0.08, bev: 0.02 });
    b.rivets([1.31, -1.05, 1.31, 0.62, 0.0, -1.23, 1.3, -1.23], 0.55);
    b.box(-0.08, 0.72, 1.48, 0.16, 0.3, STEEL, { bev: 0.03 });
    b.hazardWall(-0.08, 1.48, 0.88, 0.0, 0.3, 0.07);
    // the gantry: two trestles (legs on the rails) and the girder across the bay, back trestle first
    const gx = 0.45, gw = 0.62, top = 1.7;
    for (const y of [-1.33, 1.23]) {
      b.pipe(gx, y, 0.06, gx + gw / 2, y, top, 0.1, b.hazardCol);
      b.pipe(gx + gw, y, 0.06, gx + gw / 2, y, top, 0.1, b.hazardCol);
      b.pipe(gx + 0.1, y, 0.62, gx + gw - 0.1, y, 0.62, 0.05, b.hazardCol);
      if (y < 0) {
        // the girder (drawn after the back trestle, before the front one), the trolley and the hook
        b.box(gx + gw / 2 - 0.09, -1.36, 0.18, 2.62, 0.14, b.hazardCol, { z0: top - 0.07, bev: 0.02, roof: tint(b.hazardCol, 0.2) });
        b.box(gx + gw / 2 - 0.16, -0.5, 0.32, 0.36, 0.18, T, { z0: top + 0.07, bev: 0.03 });
        b.pipe(gx + gw / 2, -0.32, top - 0.05, gx + gw / 2, -0.32, 0.62, 0.025, DARK);
        b.box(gx + gw / 2 - 0.09, -0.4, 0.18, 0.16, 0.12, GUN, { z0: 0.5, bev: 0.02 });
      }
    }
    b.glow(gx + gw / 2, 1.23, top + 0.05, 0.12, '#ff5040', 0.9, true);
    banner(b, -1.3, -1.25, 0.92, 0.5, T);
  },
};

// ================================================================== Thornkin
function creep(b, W, H, seed) {
  // living mat spreading a little past the footprint, lobed at the edge
  const pts = b.blob(0, 0.03, W * 0.5 + 0.1, H * 0.5 + 0.1, 0, MAT, seed, { n: 22, jit: 0.1 });
  b.mound(pts, 0.05, MAT, { lo: 0.45, hi: 0.12, gloss: 0, top: 0.9 });
  if (!b.drawing) return;
  const { ctx } = b;
  // veins radiating through the mat (one path): dark grooves with a pale sinew line, forking toward the edge
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const path = new Path2D();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + hash(seed, i) * 0.4;
    const c = Math.cos(a), s = Math.sin(a);
    const k = 0.95 / Math.hypot(c / (W / 2 + 0.1), s / (H / 2 + 0.1)); // distance to the (elliptical) mat edge
    // a smooth curved vein from under the body to the mat edge, with one fork
    const bend = (hash(seed, i, 1) - 0.5) * 0.5;
    const x0 = c * k * 0.4, y0 = s * k * 0.4, x1 = c * k, y1 = s * k;
    const mx = (x0 + x1) / 2 - s * bend, my = (y0 + y1) / 2 + c * bend;
    path.moveTo(x0, b.Y(y0, 0.05)); path.quadraticCurveTo(mx, b.Y(my, 0.05), x1, b.Y(y1, 0.05));
    const fa = a + (hash(seed, i, 9) < 0.5 ? 0.7 : -0.7), fl = k * 0.22;
    path.moveTo(mx, b.Y(my, 0.05)); path.quadraticCurveTo(mx + Math.cos(a) * fl * 0.6, b.Y(my + Math.sin(a) * fl * 0.6, 0.05), mx + Math.cos(fa) * fl, b.Y(my + Math.sin(fa) * fl, 0.05));
  }
  ctx.lineWidth = 0.065; ctx.strokeStyle = 'rgba(18,24,6,0.5)'; ctx.stroke(path);
  ctx.lineWidth = 0.02; ctx.strokeStyle = css(SINEW_L, 0.22); ctx.stroke(path);
  // moss patches and glowing nodules
  for (let i = 0; i < 10; i++) {
    const x = (hash(seed, i, 5) - 0.5) * W * 0.85, y = (hash(seed, i, 6) - 0.5) * H * 0.85;
    b.flat(b.blob(x, y, 0.08 + hash(seed, i, 7) * 0.08, 0.06, 0, 0, i, { n: 6, jit: 0.3 }), 0.05, i % 3 ? '#4c5a26' : '#2a3216', { a: 0.8 });
  }
  for (let i = 0; i < 6; i++) {
    const a = hash(seed, i, 13) * TAU, c = Math.cos(a), s = Math.sin(a);
    const k = 1 / Math.max(Math.abs(c) / (W / 2), Math.abs(s) / (H / 2)) * (0.75 + hash(seed, i, 14) * 0.15);
    const nx = c * k, ny = b.Y(s * k, 0.05);
    ctx.fillStyle = css(b.amber || AMBER, 0.18); ctx.beginPath(); ctx.arc(nx, ny, 0.08, 0, TAU); ctx.fill();
    ctx.fillStyle = css('#ffd58a', 0.9); ctx.beginPath(); ctx.arc(nx, ny, 0.022, 0, TAU); ctx.fill();
  }
}
/** filled root/tendril tapering from width w at (x0,y0) to a point at (x1,y1), bent sideways by `bend` */
function tendril(ctx, x0, y0, x1, y1, bend, w, col, a = 1, hi) {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
  const mx = (x0 + x1) / 2 + nx * bend * l, my = (y0 + y1) / 2 + ny * bend * l;
  const P = (t) => { const u = 1 - t; return [u * u * x0 + 2 * u * t * mx + t * t * x1, u * u * y0 + 2 * u * t * my + t * t * y1]; };
  const L = [], R = [], N = 8;
  for (let i = 0; i <= N; i++) {
    const t = i / N, [px, py] = P(t), [qx, qy] = P(Math.min(1, t + 0.01));
    const ex = qx - px, ey = qy - py, el = Math.hypot(ex, ey) || 1, hw = (w / 2) * (1 - t) ** 0.8;
    L.push(px - (ey / el) * hw, py + (ex / el) * hw); R.push(px + (ey / el) * hw, py - (ex / el) * hw);
  }
  const p = new Path2D();
  p.moveTo(L[0], L[1]);
  for (let i = 2; i < L.length; i += 2) p.lineTo(L[i], L[i + 1]);
  for (let i = R.length - 2; i >= 0; i -= 2) p.lineTo(R[i], R[i + 1]);
  p.closePath();
  ctx.fillStyle = css(col, a); ctx.fill(p);
  if (hi) {
    ctx.beginPath(); ctx.moveTo(x0 - w * 0.15, y0 - w * 0.2); ctx.quadraticCurveTo(mx - w * 0.15, my - w * 0.2, (x1 + mx) / 2, (y1 + my) / 2);
    ctx.lineCap = 'round'; ctx.lineWidth = w * 0.25; ctx.strokeStyle = css(hi, 0.45); ctx.stroke();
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
    ctx.lineWidth = 0.06; ctx.strokeStyle = 'rgba(22,28,8,0.45)'; ctx.stroke();
    ctx.lineWidth = 0.016; ctx.strokeStyle = css(mixc(T, b.amber || AMBER, 0.3), 0.5); ctx.stroke();
  }
  ctx.restore();
}
/** colour of a sac membrane: the team colour, a little toward old leather */
function membrane(T) {
  const c = rgbOf(T), l = (c[0] + c[1] + c[2]) / 3;
  return tint(mixc(mixc(c, [l, l, l], 0.1), '#5a4630', 0.18), -0.08);
}
/** team-coloured chitin for carapace plates (the units wear the same) */
const chitin = (T, i = 0) => tint(mixc(T, '#8c7e5a', 0.22), i % 2 ? -0.12 : 0);
/** a ring of pointed team chitin scales round (cx, cy) at angles `as` (radians, sorted back to front here), lying from
 * radius r0 out to r1 (y squashed by k), half width w, raised h above z0 */
function scales(b, cx, cy, as, r0, r1, k, w, z0, h, T) {
  for (const a of [...as].sort((p, q) => Math.sin(p) - Math.sin(q))) {
    const c = Math.cos(a), sn = Math.sin(a) * k;
    b.mound(lens(cx + c * r0, cy + sn * r0, cx + c * r1, cy + sn * r1, w, 6, -0.35), h, chitin(T, sn > 0 ? 1 : 0), { z0, top: 0.5, hi: 0.32, lo: 0.6 });
  }
}
/**
 * organic sac: an uneven, veined, matte membrane half sunk into flesh, lit from inside (amber mixed with the team
 * colour), with a flesh lip and tendrils gripping its base. o: {lip (colour), h (height factor), seed, glow}
 */
function sac(b, x, y, z, r, T, o = {}) {
  const hgt = r * 0.8 * (o.h ?? 1);
  if (b.pass !== 'draw') { b.dome(x, y, r, hgt, FLESH, { z0: z, ...o }); return; }
  const { ctx } = b;
  const seed = o.seed ?? ((x * 73 + y * 131 + z * 17) * 10) | 0;
  const amber = b.amber || AMBER, mem = membrane(T), core = mixc(T, amber, 0.2);
  const y0 = b.Y(y, z), rise = hgt * K * b.hs, ry = r * 0.78, top = Math.sqrt(ry * ry + rise * rise);
  const fine = r / b.px > 9; // skip the small details when the sac is only a few pixels wide
  if (fine) b.glow(x, y, z + hgt * 0.4, r * 1.7, core, (o.glow ?? 1) * 0.16);
  // socket: a dark wet ring the sac sits in
  ctx.fillStyle = 'rgba(14,16,6,0.75)';
  ctx.beginPath(); ctx.ellipse(x + r * 0.04, y0 + r * 0.04, r * 1.1, ry * 1.12, 0, 0, TAU); ctx.fill();
  // uneven outline: lobed, flattened where it meets the flesh
  const n = 14, pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, k = 1 + (hash(seed, i, 1) - 0.5) * 0.24, sa = Math.sin(a);
    pts.push(x + Math.cos(a) * r * k, y0 + sa * (sa > 0 ? ry * 0.92 : top) * k);
  }
  const body = pBlob(pts);
  const cx = x + r * 0.08, cyy = y0 - rise * 0.32;
  const g = ctx.createRadialGradient(cx, cyy, 0, cx, cyy - r * 0.05, r * 1.1);
  g.addColorStop(0, css(tint(core, 0.45)));
  g.addColorStop(0.22, css(core));
  g.addColorStop(0.5, css(mixc(core, mem, 0.7)));
  g.addColorStop(0.8, css(tint(mem, -0.3)));
  g.addColorStop(1, css(tint(mem, -0.7)));
  ctx.fillStyle = g; ctx.fill(body);
  ctx.save(); ctx.clip(body);
  // shade the lower right where the membrane turns away from the light
  ctx.fillStyle = 'rgba(10,8,4,0.3)';
  ctx.beginPath(); ctx.ellipse(x + r * 0.75, y0 + ry * 0.2, r * 0.7, top * 0.9, -0.5, 0, TAU); ctx.fill();
  // veins: dark branching grooves, all in one path
  ctx.lineCap = 'round';
  const veins = new Path2D();
  for (let i = 0; i < (fine ? 4 : 2); i++) {
    // veins wander up from the base, fork once and fade out on the dome
    const a0 = Math.PI * (0.1 + 0.8 * (i / 3)) + (hash(seed, i, 2) - 0.5) * 0.5;
    const px = x + Math.cos(a0) * r, py = y0 + Math.sin(a0) * ry;
    const ta = a0 + Math.PI + (hash(seed, i, 3) - 0.5) * 1.2, tr = r * (0.25 + hash(seed, i, 4) * 0.35);
    const tx = x + Math.cos(ta) * tr, ty = y0 - rise * 0.45 + Math.sin(ta) * tr * 0.7;
    const mx = (px + tx) / 2 + (hash(seed, i, 5) - 0.5) * r * 0.6, my = (py + ty) / 2 + (hash(seed, i, 6) - 0.5) * r * 0.3;
    veins.moveTo(px, py); veins.quadraticCurveTo(mx, my, tx, ty);
    veins.moveTo((px + mx) / 2, (py + my) / 2);
    veins.quadraticCurveTo(mx + (hash(seed, i, 7) - 0.5) * r * 0.5, my, mx + (hash(seed, i, 8) - 0.5) * r * 0.8, my - r * 0.3);
  }
  ctx.lineWidth = Math.max(b.px, r * 0.055); ctx.strokeStyle = css(tint(mem, -0.75), 0.5); ctx.stroke(veins);
  // matte skin: soft mottling and a small wet highlight
  for (let i = 0; i < (fine ? 4 : 0); i++) {
    const a = hash(seed, i, 7) * TAU, d = Math.sqrt(hash(seed, i, 8)) * r * 0.75;
    ctx.fillStyle = css(tint(mem, -0.5), 0.18);
    ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * d, y0 - rise * 0.4 + Math.sin(a) * d * 0.7, r * 0.12, r * 0.08, a, 0, TAU); ctx.fill();
  }
  const hx = x - r * 0.38, hy = y0 - rise * 0.55 - ry * 0.3;
  const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 0.32);
  hg.addColorStop(0, 'rgba(255,250,235,0.26)'); hg.addColorStop(1, 'rgba(255,250,235,0)');
  ctx.fillStyle = hg; ctx.fillRect(hx - r * 0.4, hy - r * 0.4, r * 0.8, r * 0.8);
  ctx.restore();
  ctx.lineWidth = b.px; ctx.strokeStyle = 'rgba(12,10,4,0.6)'; ctx.stroke(body);
  // flesh lip over the front of the base, and tendrils gripping the sac
  const lip = o.lip || FLESH;
  ctx.lineCap = 'round';
  const l0 = 0.08 + hash(seed, 3, 12) * 0.15, l1 = 0.92 - hash(seed, 4, 12) * 0.15;
  ctx.beginPath(); ctx.ellipse(x, y0 + r * 0.04, r * 1.0, ry * 0.95, 0, Math.PI * l0, Math.PI * l1);
  ctx.lineWidth = r * 0.24; ctx.strokeStyle = css(tint(lip, -0.4)); ctx.stroke();
  ctx.lineWidth = r * 0.15; ctx.strokeStyle = css(lip); ctx.stroke();
  ctx.lineWidth = r * 0.05; ctx.strokeStyle = css(tint(lip, 0.3), 0.5);
  ctx.beginPath(); ctx.ellipse(x, y0 - r * 0.02, r * 0.98, ry * 0.9, 0, Math.PI * (l0 + 0.1), Math.PI * (l1 - 0.1)); ctx.stroke();
  for (let i = 0; i < (fine ? 2 : 0); i++) {
    const a = Math.PI * (0.3 + 0.4 * i) + (hash(seed, i, 9) - 0.5) * 0.3;
    const bx = x + Math.cos(a) * r * 0.95, by = y0 + Math.sin(a) * ry * 0.85;
    const ex = x + Math.cos(a) * r * 0.6, ey = y0 - rise * (0.1 + hash(seed, i, 11) * 0.25);
    tendril(ctx, bx, by, ex, ey, (hash(seed, i, 10) - 0.5) * 0.6, r * 0.2, tint(lip, -0.1), 1);
  }
}
function boneSpike(b, x, y, z0, r, h, o = {}) {
  b.spire(x, y, r, h, BONE, { n: 5, z0, rot: hash(x * 13, y * 7) * 3, ax: o.ax || 0, ay: o.ay || 0, hi: 0.5, lo: 0.45 });
}
/**
 * segmented chitin carapace: overlapping flattened shell bands laid back to front (each one hides the lower edge of
 * the band behind it), with a team-tinted seam glow and a pale crest on every band
 */
function carapace(b, cx, y0, y1, rx, h, n, z0, T, seed) {
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0.5, y = y0 + (y1 - y0) * t;
    const m = Math.sin(Math.PI * (0.18 + 0.64 * t)); // widest and tallest in the middle
    const r = rx * (0.72 + 0.28 * m), hh = h * (0.7 + 0.3 * m);
    const step = Math.abs(y1 - y0) / Math.max(1, n - 1);
    const col = chitin(T, i);
    b.dome(cx + (hash(seed, i) - 0.5) * 0.06, y, r * (0.96 + hash(seed, i, 1) * 0.08), hh, col, { z0, sq: Math.max(0.3, (step * 1.6) / r), hi: 0.24, lo: 0.62, ol: 1.2 });
    if (b.drawing) {
      // the seam between this band and the next: a thin warm glow
      const { ctx } = b;
      const ey = b.Y(y, z0), ry = Math.max(0.3, (step * 1.6) / r) * r;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.ellipse(cx, ey, r * 0.94, ry * 0.94, 0, Math.PI * 0.12, Math.PI * 0.88);
      const amber = b.amber || AMBER;
      ctx.lineWidth = 0.05; ctx.strokeStyle = css(amber, 0.5); ctx.stroke();
      ctx.lineWidth = 0.018; ctx.strokeStyle = css(tint(amber, 0.5), 0.8); ctx.stroke();
      // a pale crest line and growth grooves on top of the band
      const top = ey - hh * K * b.hs;
      ctx.beginPath(); ctx.ellipse(cx - r * 0.05, top + ry * 0.35, r * 0.6, ry * 0.35, 0, Math.PI * 1.1, Math.PI * 1.9);
      ctx.lineWidth = 0.03; ctx.strokeStyle = 'rgba(250,240,210,0.35)'; ctx.stroke();
      ctx.lineWidth = b.px * 1.2; ctx.strokeStyle = 'rgba(60,50,30,0.4)';
      for (const k of [-0.45, 0, 0.45]) { ctx.beginPath(); ctx.moveTo(cx + k * r, top + ry * 0.3); ctx.lineTo(cx + k * r * 1.15, ey + ry * 0.7); ctx.stroke(); }
    }
  }
}

const THORN = {
  t_hub(b, W, H, T) {
    // a beating heart in a cage of ribs: a low round mound, team-chitin ribs rising from its rim and curling in over
    // two stacked heart chambers (open at the front). Unlike the Spawning Den (a long carapace back with a maw),
    // it is tall, round and open, and reads as a crown at any zoom.
    creep(b, W, H, 11);
    const body = b.blob(0, 0.12, 1.75, 1.62, 0, FLESH, 5, { n: 16, jit: 0.07 });
    b.mound(body, 0.38, FLESH, { gloss: 0.25, top: 0.8 });
    fleshDetail(b, 0, 0.12, 1.65, 1.5, 0.38, 5, T);
    // bone spurs on the outer rim
    for (const [x, y, h] of [[-1.55, -0.6, 0.6], [1.6, -0.5, 0.55], [-1.5, 0.95, 0.45], [1.5, 1.0, 0.5]]) boneSpike(b, x, y, 0.08, 0.1, h, { ax: x * 0.12, ay: -0.08 });
    // the ribs: six over the back half, back ones first; the front stays open, so the heart shows
    const rib = (a) => {
      const c = Math.cos(a), sn = Math.sin(a) * 0.92, y0 = 0.15;
      b.pipe(c * 1.45, y0 + sn * 1.45, 0.25, c * 1.12, y0 + sn * 1.12, 1.5, 0.3, chitin(T, 0));
      b.pipe(c * 1.12, y0 + sn * 1.12, 1.5, c * 0.7, y0 + sn * 0.7, 2.05, 0.22, chitin(T, 1));
      b.pipe(c * 0.7, y0 + sn * 0.7, 2.05, c * 0.42, y0 + sn * 0.42, 1.9, 0.11, BONE);
    };
    const ribs = [];
    for (let i = 0; i < 6; i++) ribs.push(-Math.PI * (0.06 + 0.88 * (i / 5)));
    ribs.sort((p, q) => Math.sin(p) - Math.sin(q));
    // a collar of team chitin plates over the back of the mound, where the ribs take root
    for (const a of ribs) b.dome(Math.cos(a) * 1.3, 0.15 + Math.sin(a) * 0.92 * 1.3, 0.42, 0.3, chitin(T), { z0: 0.18, sq: 0.7, hi: 0.3, lo: 0.6 });
    for (const a of ribs) rib(a);
    // the heart: a big chamber in a dark socket and a smaller one on top, both team sacs with amber cores
    b.flat(b.blob(0, 0.35, 1.0, 0.78, 0, 0, 6, { n: 12, jit: 0.1 }), 0.38, '#1e2410');
    sac(b, 0.1, -0.1, 1.0, 0.46, T, { h: 1, seed: 10, cast: false });
    sac(b, 0, 0.38, 0.3, 0.86, T, { h: 1.2, seed: 9 });
    // brood sacs on the front rim, and two bone tusks guarding the heart
    sac(b, -1.25, 0.95, 0.2, 0.3, T, { seed: 13 });
    sac(b, 1.28, 0.98, 0.2, 0.28, T, { seed: 14 });
    boneSpike(b, -1.05, 1.25, 0.25, 0.13, 0.75, { ax: 0.25, ay: -0.1 });
    boneSpike(b, 1.08, 1.28, 0.25, 0.13, 0.7, { ax: -0.25, ay: -0.1 });
  },
  t_supply(b, W, H, T) {
    creep(b, W, H, 21);
    b.mound(b.blob(0, 0.08, 0.82, 0.76, 0, FLESH_D, 4, { n: 10 }), 0.18, FLESH_D, {});
    // team chitin scales between the spikes
    scales(b, 0, 0.08, [0.5, 1.5, 2.6, 3.7, 4.7, 5.8].map((i) => i + 0.02), 0.3, 0.72, 0.92, 0.13, 0.12, 0.1, T);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; boneSpike(b, Math.cos(a) * 0.72, Math.sin(a) * 0.66 + 0.08, 0.05, 0.08, 0.4, { ax: -Math.cos(a) * 0.15, ay: -Math.sin(a) * 0.15 }); }
    sac(b, -0.28, -0.12, 0.14, 0.33, T, { lip: FLESH_D, seed: 1 });
    sac(b, 0.3, -0.05, 0.14, 0.3, T, { lip: FLESH_D, seed: 2 });
    sac(b, 0.0, 0.32, 0.14, 0.32, T, { lip: FLESH_D, seed: 3 });
  },
  t_extract(b, W, H, T) {
    creep(b, W, H, 31);
    const body = b.blob(0, 0.05, 0.9, 0.85, 0, FLESH, 7, { n: 12, jit: 0.08 });
    b.mound(body, 0.42, FLESH, { gloss: 0.3, top: 0.7 });
    fleshDetail(b, 0, 0.05, 0.85, 0.8, 0.42, 7, T);
    // the funnel mouth over the vent, glowing with sap
    b.flat(b.blob(0, 0.08, 0.36, 0.32, 0, 0, 8, { n: 10, jit: 0.08 }), 0.42, '#1b2410');
    b.glow(0, 0.08, 0.44, 0.42, FLUX, 0.75, true);
    // team chitin plates collaring the back of the funnel
    for (const a of [-2.5, -1.57, -0.64]) b.dome(Math.cos(a) * 0.6, Math.sin(a) * 0.52 + 0.05, 0.26, 0.16, chitin(T), { z0: 0.3, sq: 0.7, hi: 0.3, lo: 0.6 });
    // and scales down its flanks, leaving the front of the mouth open
    scales(b, 0, 0.05, [-3.05, -0.09, 2.6, 0.54], 0.42, 0.84, 0.88, 0.11, 0.3, 0.1, T);
    // curved bone fangs ringing the funnel, back ones first
    const fangs = [];
    for (let i = 0; i < 6; i++) fangs.push((i / 6) * TAU + 0.3);
    fangs.sort((p, q) => Math.sin(p) - Math.sin(q));
    for (const a of fangs) boneSpike(b, Math.cos(a) * 0.55, Math.sin(a) * 0.5 + 0.06, 0.32, 0.08, 0.42, { ax: -Math.cos(a) * 0.22, ay: -Math.sin(a) * 0.2 });
    sac(b, -0.6, -0.45, 0.2, 0.24, T, { seed: 3 });
    sac(b, 0.6, -0.48, 0.2, 0.24, T);
    sac(b, 0.72, 0.38, 0.12, 0.18, T, { seed: 5 });
  },
  t_den(b, W, H, T) {
    creep(b, W, H, 41);
    const body = b.blob(0, -0.05, 1.32, 1.2, 0, FLESH, 9, { n: 12, jit: 0.1 });
    b.mound(body, 0.72, FLESH, { gloss: 0.25 });
    fleshDetail(b, 0, -0.05, 1.25, 1.1, 0.72, 9, T);
    // dorsal carapace
    carapace(b, 0, -0.85, 0.05, 0.95, 0.5, 4, 0.3, T, 9);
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
    // a pair of mandibles reaching forward over the maw (the den is a crouching beetle; the Hive Heart a caged heart)
    boneSpike(b, -0.62, 0.78, 0.3, 0.11, 0.42, { ax: 0.3, ay: 0.32 });
    boneSpike(b, 0.62, 0.78, 0.3, 0.11, 0.42, { ax: -0.3, ay: 0.32 });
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
      const fl = mixc(T, '#9be04a', 0.25);
      g.addColorStop(0, css(tint(fl, 0.55))); g.addColorStop(0.4, css(fl)); g.addColorStop(1, css(tint(fl, -0.55)));
      ctx.fillStyle = g; ctx.fill(pBlob(q));
    }
    b.glow(0, 0.06, 0.25, 0.9, tint(T, 0.4), 0.35);
    for (const [x, y] of [[-1.15, -0.45], [1.15, -0.4], [-1.1, 0.55], [1.12, 0.5]]) boneSpike(b, x, y, 0.15, 0.09, 0.5, { ax: -x * 0.15 });
    sac(b, -0.45, -0.72, 0.18, 0.2, T, { lip: BONE_D, seed: 4 });
    sac(b, 0.5, -0.74, 0.18, 0.22, T, { lip: BONE_D, seed: 5 });
    sac(b, 0.0, 0.78, 0.15, 0.2, T, { lip: BONE_D, seed: 6 });
  },
  t_pit(b, W, H, T) {
    creep(b, W, H, 61);
    b.mound(b.blob(0, 0.02, 1.35, 1.25, 0, FLESH_D, 17, { n: 12 }), 0.2, FLESH_D, { top: 0.9 });
    b.flat(b.blob(0, 0.08, 0.95, 0.85, 0, 0, 18, { n: 12, jit: 0.08 }), 0.2, '#120c07');
    b.flat(b.blob(0, 0.12, 0.65, 0.55, 0, 0, 19, { n: 12, jit: 0.08 }), 0.2, '#060403');
    // team chitin: a long lip over the back and front of the pit, and a scale under every rib's root
    b.mound(lens(-0.7, -0.97, 0.7, -0.97, 0.16, 8), 0.1, chitin(T), { z0: 0.18, top: 0.5, hi: 0.32, lo: 0.6 });
    b.mound(lens(-0.6, 1.03, 0.6, 1.03, 0.14, 8), 0.08, chitin(T, 1), { z0: 0.18, top: 0.5, hi: 0.32, lo: 0.6 });
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      const y = -0.75 + i * 0.5;
      b.mound(lens(s * 0.88, y, s * 1.38, y, 0.15, 6, -0.35), 0.1, chitin(T, 1), { z0: 0.16, top: 0.5, hi: 0.32, lo: 0.6 });
    }
    // huge ribs arching over the pit
    for (let i = 0; i < 4; i++) {
      const y = -0.75 + i * 0.5;
      for (const s of [-1, 1]) {
        const x0 = s * 1.1;
        b.pipe(x0, y, 0.15, s * 0.65, y, 0.95, 0.17, chitin(T));
        b.pipe(s * 0.65, y, 0.95, s * 0.12, y, 1.05, 0.11, BONE);
        sac(b, x0, y, 0.12, 0.13, T, { lip: FLESH_D, glow: 0.6 });
      }
    }
    b.glow(0, 0.1, 0.1, 0.6, T, 0.3);
    boneSpike(b, -1.2, 1.0, 0.1, 0.1, 0.5); boneSpike(b, 1.2, 1.0, 0.1, 0.1, 0.45);
  },
  t_spire(b, W, H, T) {
    creep(b, W, H, 71);
    b.mound(b.blob(0, 0.2, 1.2, 1.05, 0, FLESH, 20, { n: 12 }), 0.4, FLESH, { gloss: 0.2 });
    fleshDetail(b, 0, 0.2, 1.15, 1.0, 0.4, 20, T);
    // a collar of team chitin scales round the foot of the tower
    scales(b, 0.03, 0.2, [-1.57, -2.35, -0.79, -3.1, -0.04, 2.4, 0.74, 1.57], 0.55, 1.1, 0.86, 0.2, 0.36, 0.1, T);
    // a leaning paper-wasp tower: stacked rounded bands narrowing upward, comb cells, a bone tip
    const bands = 6;
    for (let i = 0; i < bands; i++) {
      const t = i / bands, r = 0.82 * (1 - t * 0.72), x = 0.03 + t * t * 0.22, y = 0.18 - t * 0.28;
      const z0 = 0.3 + t * 2.05;
      b.dome(x, y, r, 0.5, i % 2 ? chitin(T) : BONE_D, { z0, hi: 0.35, lo: 0.6, sq: 0.85, ol: 1 });
      if (b.drawing) {
        // comb cells on the lit front of each band
        for (let j = 0; j < 4; j++) {
          const a = Math.PI * (0.25 + j * 0.17) + i * 0.4;
          const cx = x + Math.cos(a) * r * 0.62, cy = y + Math.sin(a) * r * 0.85 * 0.62;
          b.flat(regular(cx, cy, 0.035 + r * 0.04, 6, 0.3), z0 + 0.18, '#1a1408');
        }
      }
    }
    boneSpike(b, 0.25, -0.12, 2.3, 0.14, 0.6, { ax: 0.05, ay: -0.05 });
    sac(b, 0.12, 0.18, 1.2, 0.17, T, { cast: false, seed: 8, lip: BONE_D });
    sac(b, -0.72, 0.62, 0.3, 0.24, T, { seed: 11 });
    sac(b, 0.75, 0.66, 0.3, 0.22, T, { seed: 12 });
    b.glow(0.27, -0.14, 2.85, 0.14, b.amber, 0.9, true);
  },
  t_spine(b, W, H, T) {
    creep(b, W, H, 81);
    b.mound(b.blob(0, 0.1, 0.78, 0.7, 0, FLESH, 22, { n: 10 }), 0.42, FLESH, { gloss: 0.3 });
    fleshDetail(b, 0, 0.1, 0.75, 0.68, 0.42, 22, T);
    carapace(b, 0, -0.42, -0.12, 0.62, 0.3, 2, 0.3, T, 22);
    sac(b, 0, 0.12, 0.32, 0.38, T, { h: 0.8, seed: 7 });
    for (const [x, y, h, ax, ay] of [[-0.35, -0.2, 1.3, -0.2, -0.15], [0.35, -0.22, 1.2, 0.18, -0.2], [0, -0.42, 1.55, 0, -0.25], [-0.45, 0.25, 0.9, -0.25, 0.05], [0.48, 0.28, 0.95, 0.25, 0.05]])
      boneSpike(b, x, y, 0.3, 0.12, h, { ax, ay });
    b.glow(0, 0.12, 0.75, 0.22, b.amber, 0.85, true);
  },
  t_taproot(b, W, H, T) {
    // Taproot (Deep Tier): an old stump grown down to deep flux. Nine uneven bark roots flare out of a broad twisted
    // trunk and curl into the ground past the footprint (a wide, low shape, unlike the Hive Heart's tall rib cage),
    // team-coloured sap wells in the cut top, and an amber heart-bulb glows in a hollow at the front of the trunk.
    creep(b, W, H, 91);
    b.mound(b.blob(0, 0.08, 1.4, 1.25, 0, FLESH_D, 24, { n: 14, jit: 0.1 }), 0.22, FLESH_D, { top: 0.9 });
    // nine roots of uneven size at uneven angles (fixed, so every Taproot looks the same): [angle, reach, thickness]
    const roots = [[0.2, 1.48, 1], [0.95, 1.3, 0.8], [1.6, 1.42, 0.95], [2.3, 1.36, 0.85], [2.95, 1.5, 1], [3.6, 1.25, 0.75],
      [4.2, 1.44, 0.9], [4.85, 1.32, 0.8], [5.55, 1.46, 0.95]];
    roots.sort((p, q) => Math.sin(p[0]) - Math.sin(q[0]));
    const root = ([a, L, k], i) => {
      // a surface root: it leaves the trunk at its widest, falls away along the mound and thins as it curls sideways
      // into the ground past the footprint, with a thin rootlet splitting off; it never rises above the trunk's foot,
      // so the whole reads as the flare of an old stump, not as legs
      const sw = i % 2 ? 0.28 : -0.28, y0 = 0.05;
      const at = (r, z, w, da = 0) => { const q = a + sw * (r - 0.4) * (r - 0.4) + da; return [Math.cos(q) * r, y0 + Math.sin(q) * 0.9 * r, z, w]; };
      b.taper([at(L * 0.7, 0.22, 0.1 * k), at(L * 0.86, 0.1, 0.07 * k, -sw * 0.8), at(L * 0.95, 0.0, 0.05, -sw * 1.3)], BARK_D);
      b.taper([at(0.42, 0.62, 0.42 * k), at(0.66, 0.48, 0.34 * k), at(L * 0.66, 0.32, 0.25 * k), at(L * 0.84, 0.16, 0.17 * k), at(L, 0.0, 0.1 * k)], BARK);
      b.taper([at(0.5, 0.62, 0.09 * k), at(L * 0.62, 0.38, 0.06 * k)], BARK_L); // a pale ridge on top
    };
    const back = roots.filter((r) => Math.sin(r[0]) < 0.2), front = roots.filter((r) => Math.sin(r[0]) >= 0.2);
    back.forEach((r) => root(r, roots.indexOf(r)));
    // the trunk: a broad, twisted stump of bark, cut off flat, with team-coloured sap welling in the cut
    b.cyl(0, -0.05, 0.56, 1.15, BARK, { roof: BARK_L });
    for (let i = 0; i < 4; i++) b.pipe(-0.45 + i * 0.3, 0.38, 0.05, -0.32 + i * 0.22, 0.28, 1.1, 0.08, BARK_D);
    b.flat(b.blob(0, -0.05, 0.4, 0.32, 0, 0, 29, { n: 12, jit: 0.1 }), 1.15, tint(chitin(T), -0.2)); // the sap pool
    b.flat(b.blob(-0.05, -0.1, 0.24, 0.18, 0, 0, 30, { n: 10, jit: 0.12 }), 1.16, chitin(T));
    boneSpike(b, 0.12, -0.12, 1.25, 0.07, 0.4, { ax: 0.05, ay: -0.05 });
    front.forEach((r) => root(r, roots.indexOf(r)));
    // the hollow at the front of the crown and its amber heart-bulb, in front of the roots so it always shows
    b.flat(b.blob(0, 0.62, 0.46, 0.28, 0, 0, 25, { n: 10, jit: 0.08 }), 0.55, '#120c06');
    b.glow(0, 0.62, 0.75, 0.8, b.amber, 0.55);
    sac(b, 0, 0.62, 0.55, 0.36, AMBER, { h: 1.15, seed: 26, glow: 1 });
    b.glow(0, 0.6, 0.95, 0.22, '#fff2c0', 0.8, true);
    // feeder sacs where the front roots meet the ground
    sac(b, -1.2, 0.85, 0.05, 0.2, T, { lip: FLESH_D, seed: 27 });
    sac(b, 1.22, 0.8, 0.05, 0.18, T, { lip: FLESH_D, seed: 28 });
  },
};

// ================================================================== Lumen Accord
// Design language: rounded, layered pearl shells over a deep slate hull, with dark inlaid panels, thin gold trim,
// team-coloured light channels and violet halos around floating crystals. Each structure has its own silhouette.
const HULL = '#2c3349', HULL_D = '#1d2234', HULL_L = '#3e4764', DECK = '#434c66', PEARL_W = '#7f8a9c';
/** Lumen decks and inlays: dark slate glass lit through in the team colour */
const deckTone = (T) => mixc(DECK, T, 0.55), inlay = (T) => tint(mixc(HULL_L, T, 0.5), -0.1);
/** foundation shared by most Lumen structures: slate hull, pearl rim, recessed dark deck with team light arcs */
function lbase(b, W, H, T, e = 3, o = {}) {
  const rx = W / 2 - 0.05, ry = H / 2 - 0.05, n = 44;
  b.shell(sEll(0, 0, rx, ry, e, n), 0.08, HULL, { wall: '#262c40', roof: HULL_L, lip: 0.02 });
  b.shell(sEll(0, 0, rx - 0.07, ry - 0.07, e, n), 0.07, PEARL, { z0: 0.08, wall: PEARL_W, lip: 0.03 });
  const deck = sEll(0, 0, rx - 0.21, ry - 0.21, e, n);
  const dp = b.flat(deck, 0.15, deckTone(T), { inset: true });
  if (!b.drawing) return;
  const { ctx } = b;
  const dg = ctx.createRadialGradient(-rx * 0.4, b.Y(-ry * 0.4, 0.15), 0, 0, b.Y(0, 0.15), Math.max(rx, ry) * 1.2);
  dg.addColorStop(0, 'rgba(190,205,235,0.22)'); dg.addColorStop(1, 'rgba(10,12,30,0.3)');
  ctx.fillStyle = dg; ctx.fill(dp);
  // panel seams across the deck
  ctx.lineWidth = b.px * 1.4; ctx.strokeStyle = 'rgba(18,22,38,0.45)';
  const ns = o.seams ?? 8;
  for (let i = 0; i < ns; i++) {
    const a = (i / ns) * TAU + (o.seamRot ?? Math.PI / ns);
    const c = Math.cos(a), s = Math.sin(a);
    ctx.beginPath(); ctx.moveTo(c * rx * 0.35, b.Y(s * ry * 0.35, 0.15)); ctx.lineTo(c * (rx - 0.24), b.Y(s * (ry - 0.24), 0.15)); ctx.stroke();
  }
  // on big decks, two rings of panel seams with gold studs where the seams cross, so the deck is not one flat field
  if (rx > 1.2) {
    for (const f of [0.56, 0.8]) {
      ctx.beginPath(); ctx.ellipse(0, b.Y(0, 0.15), rx * f, ry * f, 0, 0, TAU);
      ctx.lineWidth = b.px * 1.4; ctx.strokeStyle = 'rgba(18,22,38,0.4)'; ctx.stroke();
      ctx.lineWidth = b.px * 0.8; ctx.strokeStyle = 'rgba(230,240,255,0.12)';
      ctx.beginPath(); ctx.ellipse(0, b.Y(0, 0.15) + b.px, rx * f, ry * f, 0, 0, TAU); ctx.stroke();
      for (let i = 0; i < ns; i++) {
        const a = (i / ns) * TAU + (o.seamRot ?? Math.PI / ns);
        const sx = Math.cos(a) * rx * f, sy = b.Y(Math.sin(a) * ry * f, 0.15);
        ctx.fillStyle = css(GOLD, 0.85); ctx.beginPath(); ctx.arc(sx, sy, 0.035, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,250,220,0.6)'; ctx.beginPath(); ctx.arc(sx - 0.01, sy - 0.01, 0.014, 0, TAU); ctx.fill();
      }
    }
  }
  b.trim(b.path(sEll(0, 0, rx - 0.18, ry - 0.18, e, n), 0.15, true), b.px * 1.3, GOLD);
  // team light arcs in the deck
  const arcs = o.arcs ?? 4, span = o.span ?? 0.55, ring = sEll(0, 0, rx - 0.34, ry - 0.34, e, 64);
  for (let k = 0; k < arcs; k++) {
    const c0 = Math.round(((k + 0.5) / arcs + (o.arcRot ?? 0)) * 64), half = Math.round((span * 32) / arcs);
    const pts = [];
    for (let i = -half; i <= half; i++) { const j = (((c0 + i) % 64) + 64) % 64; pts.push(ring[2 * j], ring[2 * j + 1]); }
    b.energy(b.path(pts, 0.15), 0.045, T);
  }
  // team light slits on the front of the rim
  for (const x of o.lights ?? [-rx * 0.5, 0, rx * 0.5]) {
    const yS = ry * Math.pow(Math.max(0, 1 - Math.abs(x / rx) ** e), 1 / e) - 0.07;
    b.onWall(x - 0.07, 0.14, yS, 0.095, 0.125, tint(T, 0.35), { ol: 0 });
  }
}
/** violet (or given colour) halo ring hovering at height z */
function halo(b, x, y, z, rx, ry, col = b.violet || VIOLET, a = 0.8) {
  if (!b.drawing) return;
  const p = new Path2D();
  p.ellipse(x, b.Y(y, z), rx, ry, 0, 0, TAU);
  b.energy(p, 0.035, col, a);
}
/** curved pearl blade (lens) with a dark inlaid panel, gold edge and a team light channel */
function blade(b, x0, y0, x1, y1, w, h, z0, T, o = {}) {
  b.shell(lens(x0, y0, x1, y1, w, 10, o.bias ?? 0), h, PEARL, { z0, wall: PEARL_W, lip: 0.03 });
  const z = z0 + h, dx = x1 - x0, dy = y1 - y0;
  const ip = lens(x0 + dx * 0.16, y0 + dy * 0.16, x1 - dx * 0.12, y1 - dy * 0.12, w * 0.36, 10, o.bias ?? 0);
  b.flat(ip, z, inlay(T), { inset: true });
  b.trim(b.path(ip, z, true), b.px * 1.1, GOLD);
  b.energy(b.path([x0 + dx * 0.25, y0 + dy * 0.25, x1 - dx * 0.2, y1 - dy * 0.2], z), 0.03, T);
}
function pylon(b, x, y, h, T) {
  // slender curved pearl fin standing tangent to the platform, tapering in steps as it rises and leaning a little
  // inwards (one straight extrusion read as a grey box at far zoom), gold cap, team crystal tip
  const a = Math.atan2(y, x);
  const c = Math.cos(a), s = Math.sin(a);
  const P = (u, v) => [x - s * u + c * v, y + c * u + s * v];
  const N = 4;
  let lean = 0, f = 1;
  for (let k = 0; k < N; k++) {
    f = 1 - k * 0.21; lean = -k * 0.045;
    const L = 0.22 * f, pts = [];
    for (let i = 0; i <= 6; i++) { const u = -L + (i / 6) * 2 * L, q = 1 - (u / L) ** 2; pts.push(...P(u, lean + 0.03 + 0.07 * q * f)); }
    for (let i = 5; i >= 1; i--) { const u = -L + (i / 6) * 2 * L, q = 1 - (u / L) ** 2; pts.push(...P(u, lean + 0.03 - 0.05 * q * f)); }
    b.shell(pts, h / N, PEARL, { z0: 0.15 + (k * h) / N, wall: PEARL_W, lip: 0.02 });
  }
  b.line([...P(-0.1 * f, lean + 0.03), ...P(0.1 * f, lean + 0.03)], 0.15 + h, 0.03, GOLD);
  const [tx, ty] = P(0, lean + 0.03);
  b.crystal(tx, ty, 0.07, 0.32, T, { z0: 0.2 + h, glowA: 0.45, glowR: 2.6 });
}
const LUMEN = {
  l_hub: {
    draw(b, W, H, T) {
      lbase(b, W, H, T, 3.4, { arcs: 4, arcRot: 0, span: 0.4 });
      // four petal wings on the diagonals, each ending in a fin with a crystal
      for (const a of [-0.75 * Math.PI, -0.25 * Math.PI, 0.25 * Math.PI, 0.75 * Math.PI]) {
        const c = Math.cos(a), s = Math.sin(a);
        b.shell(sEll(c * 1.22, s * 1.22, 0.64, 0.34, 2.4, 36, a), 0.28, PEARL, { z0: 0.15, wall: PEARL_W, lip: 0.04 });
        b.flat(sEll(c * 1.26, s * 1.26, 0.44, 0.15, 2.4, 28, a), 0.43, inlay(T), { inset: true });
        b.energy(b.path([c * 0.98, s * 0.98, c * 1.56, s * 1.56], 0.43), 0.035, T);
        b.trim(b.path(sEll(c * 1.22, s * 1.22, 0.55, 0.26, 2.4, 36, a), 0.43, true), b.px * 1.2, GOLD);
      }
      for (const a of [-0.75 * Math.PI, -0.25 * Math.PI]) pylon(b, Math.cos(a) * 1.78, Math.sin(a) * 1.78, 0.9, T);
      // central rotunda: pearl drum, gold trim, dark well, inner dais
      b.shell(sEll(0, 0, 1.02, 0.98, 2, 48), 0.3, PEARL, { z0: 0.15, wall: PEARL_W, lip: 0.04 });
      b.trim(b.path(sEll(0, 0, 0.93, 0.89, 2, 48), 0.45, true), 0.025, GOLD);
      b.flat(sEll(0, 0, 0.8, 0.76, 2, 40), 0.45, deckTone(T), { inset: true });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.26, c = Math.cos(a), s = Math.sin(a);
        b.energy(b.path([c * 0.56, s * 0.53, c * 0.74, s * 0.7], 0.45), 0.035, T);
      }
      b.shell(sEll(0, 0, 0.46, 0.44, 2, 32), 0.08, HULL_L, { z0: 0.45, lip: 0.025 });
      b.glow(0, 0, 0.55, 0.62, T, 0.4);
      b.glow(0, 0, 0.55, 0.3, b.teal, 0.55, true);
      for (const a of [0.75 * Math.PI, 0.25 * Math.PI]) pylon(b, Math.cos(a) * 1.78, Math.sin(a) * 1.78, 0.9, T);
      halo(b, 0, 0, 1.05, 0.62, 0.42, b.violet, 0.75);
    },
    float(b, T) { b.crystal(0, 0, 0.33, 2.1, T, { z0: 0.75, glowR: 2.4, glowA: 0.45, waist: 0.3 }); },
    fbox: [-0.9, -2.0, 0.9, 0.5],
  },
  l_supply: {
    draw(b, W, H, T) {
      lbase(b, W, H, T, 2.2, { arcs: 3, arcRot: 1 / 6, span: 0.5, seams: 6, lights: [0] });
      b.flat(sEll(0, 0, 0.3, 0.3, 2, 24), 0.15, '#132a30');
      b.glow(0, 0, 0.16, 0.38, b.teal, 0.55, true);
      // three upswept petals cupping the floating prism
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU - Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
        blade(b, c * 0.26, s * 0.26, c * 0.82, s * 0.82, 0.17, 0.38 + (s > 0 ? 0 : 0.06), 0.15, T, { bias: 0.3 });
      }
      halo(b, 0, 0, 0.62, 0.34, 0.24, b.violet, 0.7);
    },
    float(b, T) { b.crystal(0, 0, 0.19, 1.0, T, { z0: 0.5, glowA: 0.45 }); },
    fbox: [-0.6, -1.3, 0.6, 0.4],
  },
  l_extract: {
    draw(b, W, H, T) {
      b.shell(sEll(0, 0, 0.97, 0.97, 2, 44), 0.08, HULL, { wall: '#262c40', roof: HULL_L, lip: 0.02 });
      b.shell(sEll(0, 0, 0.9, 0.9, 2, 44), 0.08, PEARL, { z0: 0.08, wall: PEARL_W });
      b.trim(b.path(sEll(0, 0, 0.74, 0.74, 2, 40), 0.16, true), b.px * 1.3, GOLD);
      b.flat(sEll(0, 0, 0.62, 0.62, 2, 36), 0.16, deckTone(T), { inset: true });
      b.glow(0, 0, 0.16, 0.6, FLUX, 0.65, true);
      b.glow(0, 0, 0.6, 0.45, b.teal, 0.3);
      // three condenser clamps leaning over the vent
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + Math.PI / 6, c = Math.cos(a), s = Math.sin(a);
        blade(b, c * 0.42, s * 0.42, c * 0.96, s * 0.96, 0.2, 0.3, 0.12, T, { bias: 0.4 });
      }
      halo(b, 0, 0, 0.7, 0.42, 0.3, b.violet, 0.55);
    },
    float(b, T) { b.crystal(-0.25, -0.05, 0.12, 0.48, T, { z0: 0.78, glowA: 0.35 }); b.crystal(0.25, 0.05, 0.12, 0.48, T, { z0: 0.88, glowA: 0.35 }); },
    fbox: [-0.6, -1.1, 0.6, 0.4],
  },
  l_sanctum: {
    draw(b, W, H, T) {
      lbase(b, W, H, T, 3, { arcs: 2, arcRot: 0.25, span: 0.5, lights: [-0.9, 0.9] });
      // a split pearl shell over a dark inner dome, with a light seam down the middle
      const cy = -0.22, R = 1.08, Hd = 0.82;
      b.dome(0, cy, R, Hd, inlay(T), { z0: 0.15, hi: 0.3, lo: 0.55 });
      if (b.drawing) {
        const { ctx } = b;
        const y0 = b.Y(cy, 0.15), rise = Hd * K;
        const domeP = new Path2D();
        domeP.ellipse(0, y0, R * 1.01, R * 1.01, 0, 0, Math.PI);
        domeP.ellipse(0, y0, R * 1.01, Math.sqrt(R * R * 1.02 + rise * rise * 1.04), 0, Math.PI, TAU);
        domeP.closePath();
        for (const sd of [-1, 1]) {
          ctx.save();
          ctx.clip(domeP);
          const clip = new Path2D();
          const gx = sd * 0.1;
          clip.moveTo(gx, -3); clip.quadraticCurveTo(gx + sd * 0.32, y0 - Hd * K, gx, 2); clip.lineTo(sd * 3, 2); clip.lineTo(sd * 3, -3); clip.closePath();
          ctx.clip(clip);
          const edge = new Path2D(); edge.moveTo(gx, -3); edge.quadraticCurveTo(gx + sd * 0.32, y0 - Hd * K, gx, 2);
          b.dome(0, cy, R * 1.01, Hd * 1.02, '#aab3c0', { z0: 0.15, hi: 0.22, lo: 0.65 });
          ctx.save(); ctx.translate(sd * 0.012, 0); ctx.lineWidth = 0.05; ctx.strokeStyle = css(sd < 0 ? PEARL_L : PEARL_W, 0.9); ctx.stroke(edge); ctx.restore();
          // gold edge along the seam
          ctx.lineWidth = 0.025; ctx.strokeStyle = css(GOLD);
          ctx.save(); ctx.translate(sd * 0.04, 0); ctx.stroke(edge); ctx.restore();
          ctx.restore();
        }
        // a recessed dark band around the front of the dome, with team lights
        const lat = (f) => [R * Math.sqrt(1 - f * f), y0 - rise * f];
        const [r1, c1] = lat(0.14), [r2, c2] = lat(0.42);
        const band = new Path2D();
        band.ellipse(0, c1, r1, r1, 0, 0.08, Math.PI - 0.08);
        band.ellipse(0, c2, r2, r2, 0, Math.PI - 0.12, 0.12, true);
        band.closePath();
        ctx.fillStyle = css(inlay(T)); ctx.fill(band);
        ctx.lineWidth = b.px * 1.5; ctx.strokeStyle = css(GOLD, 0.9); ctx.stroke(band);
        for (let i = 0; i < 7; i++) {
          if (i === 3) continue;
          const a = Math.PI * (0.18 + (i / 6) * 0.64), rr = (r1 + r2) / 2, cc = (c1 + c2) / 2;
          const lx = Math.cos(a) * rr, ly = cc + Math.sin(a) * rr;
          ctx.fillStyle = css(T); ctx.fillRect(lx - 0.035, ly - 0.03, 0.07, 0.06);
          ctx.fillStyle = css(tint(T, 0.6)); ctx.fillRect(lx - 0.015, ly - 0.015, 0.03, 0.03);
        }
        // seam light
        const seam = new Path2D();
        seam.moveTo(0, y0 + R * 0.95); seam.lineTo(0, y0 - Math.sqrt(R * R + rise * rise) + 0.05);
        b.energy(seam, 0.06, T, 0.9);
      }
      // warp gate arch at the front
      if (b.drawing) {
        const { ctx } = b;
        const gx = 0, gy = b.Y(1.05, 0.15), r = 0.48;
        const arch = new Path2D();
        arch.ellipse(gx, gy - r * 0.55, r, r * 0.95, 0, Math.PI, TAU);
        arch.lineTo(gx + r * 0.72, gy);
        arch.ellipse(gx, gy - r * 0.55, r * 0.72, r * 0.68, 0, TAU, Math.PI, true);
        arch.lineTo(gx - r, gy - r * 0.55);
        const g = ctx.createRadialGradient(gx, gy - r * 0.45, 0, gx, gy - r * 0.45, r * 0.75);
        g.addColorStop(0, css(tint(T, 0.6), 0.95)); g.addColorStop(0.55, css(T, 0.8)); g.addColorStop(1, css(tint(T, -0.5), 0.9));
        ctx.fillStyle = css(HULL_D);
        ctx.beginPath(); ctx.ellipse(gx, gy - r * 0.55, r * 0.72, r * 0.68, 0, Math.PI, TAU); ctx.lineTo(gx + r * 0.72, gy); ctx.lineTo(gx - r * 0.72, gy); ctx.fill();
        ctx.fillStyle = g; ctx.fill();
        const ag = ctx.createLinearGradient(gx - r, 0, gx + r, 0);
        ag.addColorStop(0, '#d4dae2'); ag.addColorStop(0.45, PEARL); ag.addColorStop(1, '#6d7889');
        ctx.fillStyle = ag; ctx.fill(arch);
        ctx.lineWidth = b.px; ctx.strokeStyle = 'rgba(10,14,20,0.6)'; ctx.stroke(arch);
        ctx.lineWidth = 0.025; ctx.strokeStyle = css(GOLD);
        ctx.beginPath(); ctx.ellipse(gx, gy - r * 0.55, r * 0.86, r * 0.82, 0, Math.PI * 1.04, Math.PI * 1.96); ctx.stroke();
      }
      b.crystal(0, cy, 0.09, 0.32, T, { z0: 0.15 + Hd + 0.05, glowA: 0.5 });
      halo(b, 0, cy, 0.15 + Hd + 0.12, 0.3, 0.2, b.violet, 0.8);
    },
  },
  l_archive: {
    draw(b, W, H, T) {
      lbase(b, W, H, T, 3.2, { arcs: 2, arcRot: 0, span: 0.35, lights: [-1, -0.35, 0.35, 1] });
      // long capsule hall with a recessed dark glass roof holding the data lights
      b.shell(sEll(0, -0.1, 1.24, 0.5, 2.8, 48), 0.3, PEARL, { z0: 0.15, wall: PEARL_W, lip: 0.04 });
      const rec = sEll(0, -0.1, 0.98, 0.27, 2.8, 40);
      b.trim(b.path(sEll(0, -0.1, 1.06, 0.34, 2.8, 40), 0.45, true), 0.022, GOLD);
      b.flat(rec, 0.45, deckTone(T), { inset: true });
      for (let i = 0; i < 5; i++) b.energy(b.path([-0.72 + i * 0.36, -0.22, -0.72 + i * 0.36, 0.02], 0.45), 0.04, i % 2 ? b.teal : T, 0.9);
      // end towers
      for (const s of [-1, 1]) {
        b.shell(sEll(s * 1.08, -0.1, 0.27, 0.27, 2, 28), 0.42, PEARL, { z0: 0.15, wall: PEARL_W, lip: 0.03 });
        b.flat(sEll(s * 1.08, -0.1, 0.15, 0.15, 2, 20), 0.57, deckTone(T), { inset: true });
        b.glow(s * 1.08, -0.1, 0.57, 0.18, T, 0.8, true);
      }
    },
    float(b, T) {
      for (let i = 0; i < 3; i++) b.crystal(-0.62 + i * 0.62, -0.1, 0.11, 0.6, T, { z0: 0.72 + (i === 1 ? 0.12 : 0), glowA: 0.4, n: 4 });
      halo(b, 0, -0.1, 0.98, 0.3, 0.2, b.violet, 0.6);
    },
    fbox: [-1.3, -1.35, 1.3, 0.3],
  },
  l_resonator: {
    draw(b, W, H, T) {
      lbase(b, W, H, T, 2.3, { arcs: 2, arcRot: 0, span: 0.35, lights: [0] });
      for (const s of [-1, 1]) {
        const pts = [];
        for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI; pts.push(s * (0.5 + Math.cos(a) * 0.55), Math.sin(a) * 0.95); }
        for (let i = 8; i >= 0; i--) { const a = -Math.PI / 2 + (i / 8) * Math.PI; pts.push(s * (0.5 + Math.cos(a) * 0.32), Math.sin(a) * 0.76); }
        b.prism(pts, 1.2, PEARL, { z0: 0.15, bev: 0.04, roof: PEARL_L, wall: PEARL_W });
        // dark inlay and team channel along the crest
        const mid = [];
        for (let i = 1; i < 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI; mid.push(s * (0.5 + Math.cos(a) * 0.435), Math.sin(a) * 0.855); }
        const p = b.path(mid, 1.35);
        if (b.drawing) { b.ctx.lineWidth = 0.13; b.ctx.lineCap = 'round'; b.ctx.strokeStyle = css(inlay(T)); b.ctx.stroke(p); }
        b.energy(p, 0.035, T);
        b.trim(b.path(pts.slice(0, 18), 1.35), b.px * 1.2, GOLD);
        b.crystal(s * 0.5, -0.86, 0.06, 0.24, T, { z0: 1.36, glowA: 0.45 });
      }
      b.shell(sEll(0, 0, 0.32, 0.32, 2, 28), 0.18, inlay(T), { z0: 0.15 });
      b.glow(0, 0, 0.33, 0.45, b.teal, 0.5, true);
      halo(b, 0, 0, 0.5, 0.42, 0.3, b.violet, 0.7);
      halo(b, 0, 0, 1.25, 0.3, 0.2, b.violet, 0.6);
    },
    float(b, T) { b.crystal(0, 0, 0.17, 1.05, T, { z0: 0.55, glowA: 0.45 }); },
    fbox: [-0.7, -1.4, 0.7, 0.4],
  },
  l_skyloom: {
    draw(b, W, H, T) {
      lbase(b, W, H, T, 2.4, { arcs: 3, arcRot: 0, span: 0.3, seams: 6, lights: [-0.7, 0.7] });
      const legs = [];
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU - Math.PI / 2;
        legs.push([Math.cos(a), Math.sin(a)]);
      }
      // landing pads at the feet of the arms
      for (const [c, s] of legs) {
        b.shell(sEll(c * 1.0, s * 1.0, 0.24, 0.24, 2, 24), 0.05, inlay(T), { z0: 0.15, lip: 0.015 });
        halo(b, c * 1.0, s * 1.0, 0.21, 0.17, 0.17, T, 0.9);
      }
      const back = legs.filter(([, s]) => s < 0), front = legs.filter(([, s]) => s >= 0);
      const arm = ([c, s]) => {
        b.pipe(c * 1.0, s * 1.0, 0.2, c * 0.88, s * 0.88, 0.95, 0.15, PEARL);
        b.pipe(c * 0.88, s * 0.88, 0.95, c * 0.3, s * 0.3, 1.1, 0.11, PEARL);
        b.line([c * 0.93, s * 0.93, c * 0.88, s * 0.88], 0.6, 0.06, GOLD);
      };
      back.forEach(arm);
      // the spindle: pearl drum with dark bands and gold rings
      b.cyl(0, 0, 0.3, 0.95, PEARL, { z0: 0.15, wall: '#a8b1be', roof: PEARL_L });
      b.cyl(0, 0, 0.31, 0.2, inlay(T), { z0: 0.4, cast: false, rim: false });
      b.cyl(0, 0, 0.31, 0.05, GOLD, { z0: 0.78, cast: false, rim: false });
      b.flat(sEll(0, 0, 0.18, 0.18, 2, 20), 1.1, HULL_D, { inset: true });
      front.forEach(arm);
      b.glow(0, 0, 1.12, 0.32, b.teal, 0.6, true);
      halo(b, 0, 0, 1.25, 0.46, 0.32, b.violet, 0.75);
    },
  },
  l_obelisk: {
    draw(b, W, H, T) {
      lbase(b, W, H, T, 1.7, { arcs: 4, arcRot: 0.125, span: 0.35, seams: 4, seamRot: 0, lights: [0] });
      b.shell(sEll(0, 0.05, 0.42, 0.42, 1.6, 24, 0), 0.22, PEARL, { z0: 0.15, wall: PEARL_W });
      b.trim(b.path(sEll(0, 0.05, 0.34, 0.34, 1.6, 24, 0), 0.37, true), 0.02, GOLD);
      b.spire(0, 0.05, 0.28, 1.85, PEARL, { n: 4, z0: 0.37, rot: 0, hi: 0.3, lo: 0.55 });
      b.spire(0, 0.05, 0.16, 1.65, inlay(T), { n: 4, z0: 0.37, rot: 0, hi: 0.25, lo: 0.4, noShadow: true });
      b.glow(0, 0.05, 1.0, 0.24, T, 0.45);
      halo(b, 0, 0.05, 2.0, 0.26, 0.17, b.violet, 0.7);
    },
    float(b, T) { b.crystal(0, 0.05, 0.16, 0.55, T, { z0: 2.25, glowA: 0.55, glowR: 2.6 }); },
    fbox: [-0.6, -2.05, 0.6, -0.8],
  },
  l_lens: {
    // Lens Garden (Deep Tier): a ring of six tall lenses on pearl stems, grown around a clear core that floats above a
    // dark well. Each lens is a glassy disc in a gold-and-pearl rim, turned to face the core, and thin light threads
    // run from every lens into it. A crown of tall discs reads at far zoom, unlike the Resonator's two arches.
    draw(b, W, H, T) {
      lbase(b, W, H, T, 2.2, { arcs: 6, arcRot: 1 / 12, span: 0.3, seams: 6, lights: [-0.8, 0, 0.8] });
      b.shell(sEll(0, 0, 0.42, 0.42, 2, 32), 0.12, PEARL, { z0: 0.15, wall: PEARL_W, lip: 0.03 });
      b.flat(sEll(0, 0, 0.3, 0.3, 2, 24), 0.27, '#101826', { inset: true });
      b.glow(0, 0, 0.27, 0.5, b.teal, 0.55, true);
      const ring = [];
      for (let i = 0; i < 6; i++) ring.push((i / 6) * TAU + Math.PI / 6);
      ring.sort((p, q) => Math.sin(p) - Math.sin(q));
      const R = 1.0, zc = 1.05;
      for (const a of ring) {
        const c = Math.cos(a), sn = Math.sin(a), x = c * R, y = sn * R * 0.92;
        b.pipe(x, y, 0.15, x, y, zc - 0.32, 0.08, PEARL);
        b.line([x - 0.06, y, x + 0.06, y], 0.5, 0.03, GOLD);
        lensDisc(b, x, y, zc, 0.42, Math.max(0.09, 0.34 * Math.abs(sn)), T);
        b.energy(b.path([x * 0.85, y * 0.85, 0, 0], zc + 0.05), 0.03, mixc(T, '#bff4ff', 0.5), 0.9);
      }
      halo(b, 0, 0, 0.55, 0.5, 0.34, b.violet, 0.65);
    },
    float(b, T) { b.crystal(0, 0, 0.3, 1.45, mixc(T, '#eef8ff', 0.5), { z0: 0.5, glowA: 0.7, glowR: 3, n: 6 }); },
    fbox: [-0.8, -1.9, 0.8, 0.4],
  },
};

/**
 * a standing lens: a glass disc (rx wide, ry tall on screen) centred at height z over ground point (x, y), in a pearl
 * rim with gold trim and a team-tinted glint. Shadow: a thin ellipse on the ground.
 */
function lensDisc(b, x, y, z, ry, rx, T) {
  if (b.pass === 'shadow') {
    b.ctx.fillStyle = '#000';
    b.ctx.beginPath(); b.ctx.ellipse(x + 0.62 * z, y + 0.42 * z, rx * 0.9, rx * 0.5 + 0.04, 0, 0, TAU); b.ctx.fill();
    return;
  }
  if (!b.drawing) return;
  const { ctx } = b;
  const cy = b.Y(y, z);
  const disc = new Path2D(); disc.ellipse(x, cy, rx, ry, 0, 0, TAU);
  ctx.fillStyle = css(PEARL_W); ctx.fill(disc);
  const inner = new Path2D(); inner.ellipse(x, cy, rx * 0.78, ry * 0.86, 0, 0, TAU);
  const g = ctx.createLinearGradient(x - rx, cy - ry, x + rx, cy + ry);
  g.addColorStop(0, css('#f2fdff', 0.98));
  g.addColorStop(0.4, css(mixc(T, '#5fd6ff', 0.75), 0.9));
  g.addColorStop(1, css(mixc(T, '#123a66', 0.6), 0.95));
  ctx.fillStyle = g; ctx.fill(inner);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(x - rx * 0.3, cy - ry * 0.4, rx * 0.22, ry * 0.25, 0, 0, TAU); ctx.fill();
  ctx.lineWidth = b.px * 1.6; ctx.strokeStyle = css(GOLD); ctx.stroke(inner);
  ctx.lineWidth = b.px; ctx.strokeStyle = 'rgba(8,10,18,0.6)'; ctx.stroke(disc);
}

/** accent colours a structure model reads from its kit (b.amber, b.teal, b.violet, b.hazardCol) */
function accentKit(team) {
  const A = accents(team);
  return { amber: A.amber, teal: A.teal, violet: A.violet, hazardCol: A.hazard };
}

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
    Object.assign(b, accentKit(team));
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
    bc.fillStyle = css(mixc(accents(team).teal, team, 0.75), 0.55 * (1 - p));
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
  m.float(Object.assign(new BKit(g, zb, 'draw', 1), accentKit(teamTone(color))), teamTone(color));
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
    const f = floatSprite(T, color, zb), fs = z / zb; // the float sprite is always drawn for zb (the body may be a fallback zoom)
    const bob = Math.sin(now / 650 + seed) * z * 0.06;
    ctx.drawImage(f.c, x - f.ax * fs, y - f.ay * fs + bob, f.c.width * fs, f.c.height * fs);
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
  } else if (id === 'x_governor') {
    // the Sink Governor: the drum's flux core breathing under the wheel, and the relay beacon blinking
    const gs = glowSprite(VIOLET);
    const r = z * 0.7;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = pa * (0.18 + 0.12 * Math.sin(now / 700 + seed));
    ctx.drawImage(gs, x - r, y + (0.05 - 1.1 * K) * z - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = pa;
    blink(ctx, x, y + (0.05 - 2.7 * K) * z, z, now, seed, VIOLET);
  } else if (id === 'f_supply' || id === 'f_airstrip' || id === 'f_extract') {
    // nothing extra
  } else if (T.faction === 'thorn') {
    // pulsing glow of the heart / sacs
    const gs = glowSprite(color);
    const r = z * Math.min(T.size[0], T.size[1]) * 0.32;
    const hy = id === 't_spire' ? -1.6 : id === 't_hub' ? -0.45 : id === 't_taproot' ? 0.2 : -0.35;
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

/** debug (art.js teamCoverage): a fresh render of a structure look, not cached, with its floating parts */
export function renderBuildingLook(T, color, zb, state) {
  const v = render(T, color, zb, state, 3);
  const c = canvas(v.c.width, v.c.height), g = c.getContext('2d');
  g.drawImage(v.c, 0, 0);
  if (MODELS[T.id].float && state === 'n') { const f = floatSprite(T, color, zb); g.drawImage(f.c, v.ax - f.ax, v.ay - f.ay); }
  return c;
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
