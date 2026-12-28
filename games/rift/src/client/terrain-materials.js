// Terrain materials: per theme, small seamless textures baked once (P x P tiles at the chunk resolution), the way a
// 3D engine paints terrain with tiling materials. Chunks blend the ground materials per pixel (height-based, so
// grass tufts and slabs poke through crisply) and add lighting, cliffs and shores on top (terrain.js).
// Every lookup in the bake is periodic over P tiles: noise tables are sampled at multiples of 16 texels per tile, sines
// use whole cycles per period, scattered stones and tufts stay inside their own cell. Chunks hide the period (hashed
// offsets per cell, see terrain.js), and the parts that must never repeat are laid out in world space here: concrete
// slab layouts (slab()) and decals (decalsFor(), applyDecal()).
import { hash2, FBM, CELL, CELL2, R, samp1, samp3, cell } from './terrain-noise.js';

export const P = 16; // tiles per texture period

const smooth = (a, b, x) => {
  let t = (x - a) / (b - a);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const TAU = Math.PI * 2;

const C = new Float64Array(3);
const set = (c, k) => { C[0] = c[0] * k; C[1] = c[1] * k; C[2] = c[2] * k; };
const lerpTo = (c, t) => { C[0] += (c[0] - C[0]) * t; C[1] += (c[1] - C[1]) * t; C[2] += (c[2] - C[2]) * t; };
const mul = (k) => { C[0] *= k; C[1] *= k; C[2] *= k; };

// scattered round stones, cs (integer) cells per tile. 1: on a stone (PB[0] = light), 2: in its shadow (PB[1])
export const PB = new Float64Array(3);
export function pebbles(wx, wy, cs, prob, seed) {
  const gx = wx * cs, gy = wy * cs, ci = Math.floor(gx), cj = Math.floor(gy);
  if (hash2(ci, cj, seed) > prob) return 0;
  const r = 0.13 + 0.17 * hash2(ci, cj, seed + 1);
  const m = r + 0.1, span = 1 - 2 * m;
  const dx = gx - (ci + m + span * hash2(ci, cj, seed + 2)), dy = (gy - (cj + m + span * hash2(ci, cj, seed + 3))) * 1.2;
  const d2 = (dx * dx + dy * dy) / (r * r);
  PB[2] = hash2(ci, cj, seed + 4);
  if (d2 < 1) {
    PB[0] = 1 - ((dx + dy) / r) * 0.3 - d2 * 0.2;
    return 1;
  }
  const sx = dx - r * 0.35, sy = dy - r * 0.45, s2 = (sx * sx + sy * sy) / (r * r * 1.15);
  if (s2 < 1) { PB[1] = 1 - s2; return 2; }
  return 0;
}

// dry grass tuft (2 cells per tile); returns blade cover 0..1, PB[1] = shadow
function tuft(wx, wy, prob) {
  const gx = wx * 2, gy = wy * 2, ci = Math.floor(gx), cj = Math.floor(gy);
  PB[1] = 0;
  if (hash2(ci, cj, 41) > prob) return 0;
  const r = 0.2 + 0.14 * hash2(ci, cj, 42), m = r * 1.3;
  const dx = gx - (ci + m + (1 - 2 * m) * hash2(ci, cj, 43)), dy = gy - (cj + m + (1 - 2 * m) * hash2(ci, cj, 44));
  const d = Math.sqrt(dx * dx + dy * dy) / r;
  const sx = dx - r * 0.3, sy = dy - r * 0.35, sd = Math.sqrt(sx * sx + sy * sy) / r;
  if (sd < 1) PB[1] = (1 - sd) * 0.9;
  if (d >= 1) return 0;
  const a = Math.atan2(dy, dx);
  const blades = 0.5 + 0.5 * Math.cos(a * 9 + hash2(ci, cj, 45) * 40 + d * 3);
  return clamp01((1 - d) * 1.8) * (0.3 + 0.7 * blades);
}

// fine relief light from the finest noise (bumps lit from the top-left)
function grit(wx, wy, o, amt) {
  samp3(FBM, wx * 32 + o, wy * 32 + o * 0.7);
  return 1 + (R[1] + R[2]) * amt;
}

// meandering cracks: thin ridges of the noise (0 = none, 1 = in a crack); k a multiple of 16
function crack(wx, wy, k, o, w) {
  const n = samp1(FBM, wx * k + o, wy * k + o * 1.3);
  const r = Math.abs(2 * n - 1);
  return r < w ? 1 - r / w : 0;
}

// tone variation inside a material, weak at the texture period (chunks vary it in world space instead, and cells of
// differently offset texture then meet without a visible step)
const mottle = (m, wx, wy) => 0.5 + (samp1(FBM, wx * 32 + 7 + m * 40, wy * 32 + 61) - 0.5) * 0.8;

// ------------------------------------------------------------------ ground materials (return height 0..1)
// index 0 base, 1 alt, 2 alt2, 3 alt3 (THEMES[..].g)
function winds(m, g, wx, wy) {
  const M2 = mottle(m, wx, wy);
  if (m === 0) { // sand with grit and stones
    set(g.base, 0.93 + 0.14 * M2);
    mul(grit(wx, wy, 3, 7));
    const sp = hash2(Math.floor(wx * 20), Math.floor(wy * 20), 61);
    if (sp > 0.95) mul(sp > 0.985 ? 1.18 : 0.84);
    const p = pebbles(wx, wy, 3, 0.2, 51);
    if (p === 1) { set(g.alt3, PB[0] * (0.82 + 0.3 * PB[2])); return 0.85; }
    if (p === 2) mul(1 - 0.32 * PB[1]);
    return 0.3 + 0.4 * M2;
  }
  if (m === 1) { // dry grass: fibres and tufts
    set(g.alt, 0.9 + 0.2 * M2);
    // short dry grass: mottled straw and darker stems at two scales
    const f1 = samp1(FBM, wx * 48 + 30, wy * 48 + 9), f2 = samp1(FBM, wx * 96 + 3, wy * 96 + 50);
    const straw = smooth(0.45, 0.75, f1 * 0.6 + f2 * 0.4);
    lerpTo(g.base, straw * 0.35);
    mul((0.9 + 0.22 * f2) * grit(wx, wy, 11, 5));
    const tc = tuft(wx, wy, 0.32);
    if (PB[1] > 0) mul(1 - PB[1] * 0.35);
    if (tc > 0) { const k = 0.8 + 0.4 * tc; lerpTo([168 * k, 148 * k, 92 * k], tc * 0.8); }
    return 0.4 + 0.25 * straw + 0.4 * tc;
  }
  if (m === 2) { // red dirt, dried into small plates
    set(g.alt2, 0.92 + 0.16 * M2);
    mul(grit(wx, wy, 23, 5));
    const cw = Math.max(crack(wx, wy, 16, 3, 0.05), crack(wx, wy, 32, 71, 0.04) * 0.7) * smooth(0.3, 0.55, M2);
    mul(1 - 0.3 * cw);
    return 0.55 - 0.4 * cw + 0.1 * M2;
  }
  // pale wind-rippled sand
  const warp = samp1(FBM, wx * 16 + 70, wy * 16 + 11);
  const rip = Math.sin(TAU * (wx * 30 + wy * 34) / P + warp * 9); // near-diagonal: chunks may mirror it on the diagonal
  set(g.alt3, (0.95 + 0.1 * M2) * (1 + 0.055 * rip));
  mul(grit(wx, wy, 31, 3));
  return 0.45 + 0.12 * rip + 0.1 * M2;
}

function duel(m, g, wx, wy) {
  const M2 = mottle(m, wx, wy);
  if (m === 0) { // basalt grit
    set(g.base, 0.9 + 0.2 * M2);
    mul(grit(wx, wy, 3, 9));
    const sp = hash2(Math.floor(wx * 22), Math.floor(wy * 22), 61);
    if (sp > 0.93) mul(sp > 0.975 ? 1.35 : 0.75);
    const p = pebbles(wx, wy, 3, 0.14, 52);
    if (p === 1) { set(g.alt3, PB[0] * (0.7 + 0.35 * PB[2])); return 0.85; }
    if (p === 2) mul(1 - 0.38 * PB[1]);
    return 0.35 + 0.3 * M2;
  }
  if (m === 1) { // ash drifts: soft, fills the low spots
    const warp = samp1(FBM, wx * 16 + 61, wy * 16 + 5);
    const rip = Math.sin(TAU * (wx * 30 + wy * 38) / P + warp * 10);
    set(g.alt, (0.93 + 0.14 * M2) * (1 + 0.035 * rip));
    mul(grit(wx, wy, 13, 4));
    const p = pebbles(wx, wy, 4, 0.12, 56); // scattered cinders
    if (p === 1) { set(g.base, PB[0] * (0.6 + 0.3 * PB[2])); return 0.7; }
    if (p === 2) mul(1 - 0.2 * PB[1]);
    return 0.5 + 0.2 * M2;
  }
  if (m === 2) { // ropy cooled lava crust with cracks
    const warp = samp1(FBM, wx * 16 + 21, wy * 16 + 2);
    const rope = Math.sin(TAU * (wx * 12 + wy * 20) / P + warp * 14);
    set(g.alt2, (0.92 + 0.16 * M2) * (1 + 0.12 * rope));
    mul(grit(wx, wy, 7, 5));
    const cw = crack(wx, wy, 16, 11, 0.06) * smooth(0.35, 0.6, M2);
    mul(1 - 0.45 * cw);
    return 0.55 + 0.12 * rope - 0.5 * cw;
  }
  // scoria: rough red-black rubble
  set(g.alt3, 0.85 + 0.3 * M2);
  mul(grit(wx, wy, 17, 10));
  const p = pebbles(wx, wy, 4, 0.22, 54);
  if (p === 1) { set(g.alt2, PB[0] * (0.7 + 0.4 * PB[2])); return 0.8; }
  if (p === 2) mul(1 - 0.4 * PB[1]);
  return 0.4 + 0.2 * M2;
}

function crossing(m, g, wx, wy) {
  const M2 = mottle(m, wx, wy);
  if (m === 0) { // ash and grit
    set(g.base, 0.93 + 0.14 * M2);
    mul(grit(wx, wy, 3, 6));
    const p = pebbles(wx, wy, 3, 0.14, 53);
    if (p === 1) { set(g.base, PB[0] * (1 + 0.25 * PB[2])); return 0.85; }
    if (p === 2) mul(1 - 0.3 * PB[1]);
    return 0.35 + 0.3 * M2;
  }
  if (m === 1) { // dark churned soil
    set(g.alt, 0.9 + 0.2 * M2);
    mul(grit(wx, wy, 9, 8));
    const p = pebbles(wx, wy, 4, 0.3, 55);
    if (p === 1) { set(g.alt, PB[0] * 0.85); return 0.7; }
    if (p === 2) mul(1 - 0.3 * PB[1]);
    return 0.4 + 0.2 * M2;
  }
  if (m === 2) { // concrete surface only (slab layout, holes and stains are laid out in world space: slab())
    set(g.alt2, 0.95 + 0.1 * M2);
    const dust = smooth(0.42, 0.72, samp1(FBM, wx * 32 + 17, wy * 32 + 91));
    lerpTo(g.base, dust * 0.5);
    mul(grit(wx, wy, 19, 3));
    const cr = crack(wx, wy, 32, 9, 0.035) * smooth(0.4, 0.6, M2);
    mul(1 - 0.25 * cr);
    return 0.78 - 0.3 * dust - 0.3 * cr;
  }
  // rust-stained ground with scattered scrap plates
  set(g.alt3, 0.9 + 0.2 * M2);
  mul(grit(wx, wy, 29, 6));
  const ci = Math.floor(wx), cj = Math.floor(wy);
  if (hash2(ci, cj, 65) < 0.3) {
    const ang = hash2(ci, cj, 66) * 3.14, ca = Math.cos(ang), sa = Math.sin(ang);
    const dx = wx - ci - 0.5, dy = wy - cj - 0.5;
    const lw = 0.14 + 0.14 * hash2(ci, cj, 67), lh = 0.05 + 0.06 * hash2(ci, cj, 68);
    const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
    const su = (dx - 0.04) * ca + (dy - 0.05) * sa, sv = -(dx - 0.04) * sa + (dy - 0.05) * ca;
    if (Math.abs(u) < lw && Math.abs(v) < lh) {
      const rust = hash2(ci, cj, 69);
      const edge = Math.abs(v) > lh * 0.6 ? (v < 0 ? 1.25 : 0.72) : 1;
      set([112 + (100 - 112) * rust, 114 + (76 - 114) * rust, 118 + (58 - 118) * rust], edge);
      return 0.9;
    }
    if (Math.abs(su) < lw && Math.abs(sv) < lh) mul(0.62);
  }
  return 0.45 + 0.2 * M2;
}

const GROUND = [duel, crossing, winds];

// ------------------------------------------------------------------ plateau tops
function top(th, wx, wy) {
  const M2 = samp1(FBM, wx * 16 + 50, wy * 16 + 20);
  const kind = th.kind;
  if (kind === 2) { // sandstone: cross-bedding, a few long cracks
    set(th.top, 1);
    lerpTo(th.top2, smooth(0.35, 0.7, M2));
    // eroded layers: contour lines of the relief, lit on the upper side
    const hgt = M2 * 6 + samp1(FBM, wx * 32 + 3, wy * 32 + 61) * 0.6;
    const f = hgt - Math.floor(hgt);
    if (f < 0.1) mul(0.8 + 2 * f);
    else if (f < 0.2) mul(1.06);
    mul(grit(wx, wy, 41, 8));
  } else if (kind === 0) { // basalt: tops of hexagonal columns
    cell(wx * 32 + 2, wy * 32 + 7, CELL2);
    const id = R[2], seam = 1 - smooth(0.02, 0.06, R[1] + (M2 - 0.5) * 0.06);
    set(th.top, 0.92 + 0.16 * M2);
    lerpTo(th.top2, id * 0.6);
    const fis = crack(wx, wy, 16, 37, 0.05);
    mul((1 - 0.16 * seam) * (1 - 0.4 * fis) * (1.04 - 0.08 * R[0]) * grit(wx, wy, 43, 10));
    if (th.seamGold) lerpTo(th.seamGold, seam * 0.5); // the Crown: gold between the columns
  } else { // grey rock with lichen and cracks
    set(th.top, 1);
    lerpTo(th.top2, smooth(0.5, 0.75, M2) * 0.8);
    mul(grit(wx, wy, 47, 9));
    mul(1 - 0.35 * Math.max(crack(wx, wy, 16, 23, 0.05), crack(wx, wy, 32, 5, 0.04) * 0.6));
  }
}

// ------------------------------------------------------------------ liquids: 4 data channels, not colours
function liquid(th, wx, wy, out, o) {
  if (th.lava) {
    cell(wx * 32 + 3, wy * 32 + 8, CELL2); // 1-tile crust plates
    const Dn = samp1(FBM, wx * 32 + 1, wy * 32 + 2);
    const f1 = R[0], seam = R[1] + (Dn - 0.5) * 0.05;
    cell(wx * 16 + 9, wy * 16 + 1); // fine cracks
    const fine = R[1] + (Dn - 0.5) * 0.04;
    out[o] = 255 * (1 - smooth(0, 0.22, seam));
    out[o + 1] = 255 * (1 - smooth(0, 0.08, fine));
    out[o + 2] = 255 * clamp01(f1);
    out[o + 3] = 255 * samp1(FBM, wx * 16 + 7, wy * 16 + 1);
  } else {
    samp3(FBM, wx * 32 + wy * 16, wy * 32 + 50);
    out[o] = 128 + clamp01(0.5 + (R[1] + R[2]) * 9) * 127 - 64; // ripple light
    out[o + 1] = 255 * samp1(FBM, wx * 32 + 33, wy * 32 + 61); // foam breakup
    out[o + 2] = 255 * samp1(FBM, wx * 16 + 9, wy * 16 + 3); // floor
    out[o + 3] = 255;
  }
}

// ------------------------------------------------------------------ bake
const cache = new Map();

/** baked textures for a theme at ts px per tile: { tp, g: 4 x RGBA(height) per texel, top: RGBA, liq: RGBA } (g and
 * top: tp x tp texels, then the same mirrored on the diagonal) */
export function materials(th, ts) {
  const key = th.name + ':' + ts; // per theme: two themes may share a kind (the Crown's black glass on duel's basalt)
  let mt = cache.get(key);
  if (mt) return mt;
  const tp = P * ts, n = tp * tp;
  // The four ground materials are interleaved (16 bytes per texel: a pixel's blend reads one cache line), and the
  // ground and top textures carry a copy mirrored on the diagonal in their second half (chunks use it to break up
  // repetition; reading a mirrored copy keeps lookups sequential, which matters for the CPU cache).
  const G = new Uint8ClampedArray(n * 32), topT = new Uint8ClampedArray(n * 8), liq = new Uint8ClampedArray(n * 4);
  const fn = GROUND[th.kind];
  for (let y = 0; y < tp; y++) {
    const wy = (y + 0.5) / ts;
    for (let x = 0; x < tp; x++) {
      const wx = (x + 0.5) / ts, o = (y * tp + x) * 4, om = (x * tp + y) * 4 + n * 4;
      for (let m = 0; m < 4; m++) {
        const h = fn(m, th.g, wx, wy);
        const a = o * 4 + m * 4, b = om * 4 + m * 4;
        G[a] = G[b] = C[0]; G[a + 1] = G[b + 1] = C[1]; G[a + 2] = G[b + 2] = C[2]; G[a + 3] = G[b + 3] = h * 255;
      }
      top(th, wx, wy);
      topT[o] = topT[om] = C[0]; topT[o + 1] = topT[om + 1] = C[1]; topT[o + 2] = topT[om + 2] = C[2]; topT[o + 3] = topT[om + 3] = 255;
      liquid(th, wx, wy, liq, o);
    }
  }
  mt = { tp, g: G, top: topT, liq };
  cache.set(key, mt);
  return mt;
}

// ------------------------------------------------------------------ concrete pads (world space)
// The baked concrete texture is only the surface. The layout is a pure function of world position, so it never
// repeats: the ground is cut into poured sections (blocks of 10 to 22 tiles with jittered edges, separated by wider
// expansion joints). Sections come in rows, but each section has its own top edge (up to DY tiles above or below the
// row line), so the joints between two rows step at every section instead of running straight across the map: a
// section's bottom edge follows the tops of the sections below it (a stepped edge, see block()). Each block has its
// own orientation, slab module (3 to 6 tiles), slab length (square, 1.5x, 2x), stagger, age and tone. No slab is left
// as a sliver (under SLIV tiles) along a joint: one at a row's start or far side joins its neighbour, and where a step
// of the bottom edge sits just below a slab edge, the slab above runs on over the strip (slabParams). Slabs get their
// own tone and weathering gradient, and by hash meandering cracks, an oil or rust stain, a broken-out corner, or go
// missing altogether (gravel, rubble and rebar show in the hole). Larger broken areas follow a low-frequency noise.
// Light from the top-left: slab edges are lit on their top/left side, holes are shaded there. Block and slab
// parameters are cached: consecutive pixels mostly fall in the same slab.
export const SLC = new Float64Array(4); // slab() output: r, g, b, height 0..1
const BS = 16;
const MODS = [3, 4, 5, 6], LENS = [1, 1, 1.5, 2];
const OIL = [34, 34, 38], RUST = [112, 78, 56], REBAR = [104, 72, 56];
const jitY = (J) => (hash2(J, 7, 601) - 0.5) * 6;
const jitX = (I, J) => (hash2(I, J, 603) - 0.5) * 6;
const DY = 2.6, BIG = 1e9; // a section's top: up to DY tiles off its row line
const topOf = (I, J, yJ) => yJ + (hash2(I, J, 604) - 0.5) * 2 * DY;
const seamAt = (i, seed, L) => i * L + (hash2(i, seed, 617) - 0.5) * 0.36 * L;

// current block: world rect, params. The block owns x in [bx0, bx1), y from by0 down to the stepped bottom edge;
// (vx0..vy1) is the rect in which that holds without a new lookup. by1 is the nominal bottom (the next row line).
// Inside the stepped band the rect is one column of the row below: its top is the bottom edge here (eBot), and its
// neighbours' tops (eTopL, eTopR) say whether the step at eL / eR is an edge at a given height.
let bx0 = 0, bx1 = -1, by0 = 0, by1 = -1, bI = 0, bJ = 0, bOr = false, bLA = 0, bLB = 0, bNR = 1, bRH = 1, bL = 1;
let vx0 = 0, vx1 = -1, vy0 = 0, vy1 = -1, eBot = BIG, eL = -BIG, eR = BIG, eTopL = BIG, eTopR = BIG;
let bStag = 0, bAge = 0, bTone = 0, bGen = 0;
// the row below's sections under the block (block-local x range KL0..KL1, top KE: the stepped bottom edge there).
// Unlike eBot this is known for every pixel of the block, so slab decisions made from it never change at the band.
const KL0 = new Float64Array(6), KL1 = new Float64Array(6), KE = new Float64Array(6);
let nK = 0;
const SLIV = 0.5; // a strip of slab thinner than this along the bottom edge joins the slab above it
// current slab: block-local rect (a along rows, b across), params
let sGen = -1, sa0 = 0, sa1 = -1, sb0 = 0, sb1 = -1, sJa0 = false, sJa1 = false, sJb0 = false, sJb1 = false, sIa = 1, sIb = 1;
let sHole = 0, sCorner = 0, sRc = 0, sK = 1, sGrad = 0, sWarm = 0, sStain = 0, sCa = 0, sCb = 0, sRad = 0, sCrack = false, sSeedC = 0;

// row J's line and the column of row J at wx (sets CI, CX0, CX1)
const rowY = (J) => J * BS + jitY(J);
let CI = 0, CX0 = 0, CX1 = 0;
function column(J, wx) {
  const oJ = hash2(J, 3, 602) * BS, xs = wx - oJ;
  let I = Math.floor(xs / BS), x0 = I * BS + jitX(I, J);
  if (xs < x0) { I--; x0 = I * BS + jitX(I, J); }
  let x1 = (I + 1) * BS + jitX(I + 1, J);
  if (xs >= x1) { I++; x0 = x1; x1 = (I + 1) * BS + jitX(I + 1, J); }
  CI = I; CX0 = x0 + oJ; CX1 = x1 + oJ;
}

function block(wx, wy) {
  let J = Math.floor(wy / BS), y0 = rowY(J);
  if (wy < y0) { J--; y0 = rowY(J); }
  let y1 = rowY(J + 1);
  if (wy >= y1) { J++; y0 = y1; y1 = rowY(J + 1); }
  // stepped row edges: near the next row line the section below may reach up to here; near this row's line this
  // section may start lower, leaving the spot to the section above
  let top;
  if (wy >= y1 - DY) {
    column(J + 1, wx);
    if (wy >= topOf(CI, J + 1, y1)) { J++; y0 = y1; y1 = rowY(J + 1); }
  }
  column(J, wx);
  top = topOf(CI, J, y0);
  if (wy < top) { J--; y1 = y0; y0 = rowY(J); column(J, wx); top = topOf(CI, J, y0); }
  const I = CI, x0 = CX0, x1 = CX1;
  bx0 = x0; bx1 = x1; by0 = top; by1 = y1; bI = I; bJ = J;
  nK = 0;
  for (let x = x0; x < x1 && nK < 6; ) {
    column(J + 1, x);
    KL0[nK] = CX0 - x0; KL1[nK] = CX1 - x0; KE[nK] = topOf(CI, J + 1, y1) - top; nK++;
    x = CX1 + 1e-3;
  }
  if (wy < y1 - DY - 0.5) {
    vx0 = x0; vx1 = x1; vy0 = top; vy1 = y1 - DY - 0.5;
    eBot = BIG; eL = -BIG; eR = BIG;
  } else {
    // in the stepped band: one column of the row below
    column(J + 1, wx);
    const k = CI, c0 = CX0, c1 = CX1;
    eBot = topOf(k, J + 1, y1);
    vx0 = c0 > x0 ? c0 : x0; vx1 = c1 < x1 ? c1 : x1; vy0 = y1 - DY - 0.5; vy1 = eBot;
    if (vy0 < top) vy0 = top;
    eL = c0 > x0 ? c0 : -BIG; eR = c1 < x1 ? c1 : BIG;
    eTopL = topOf(k - 1, J + 1, y1); eTopR = topOf(k + 1, J + 1, y1);
  }
  bOr = hash2(I, J, 611) < 0.5;
  const mod = MODS[(hash2(I, J, 612) * 4) | 0], lf = LENS[(hash2(I, J, 613) * 4) | 0];
  bAge = hash2(I, J, 614); bStag = hash2(I, J, 615); bTone = hash2(I, J, 619);
  bLA = bOr ? by1 - by0 : bx1 - bx0; bLB = bOr ? bx1 - bx0 : by1 - by0;
  bNR = Math.max(1, Math.round(bLB / mod)); bRH = bLB / bNR; bL = Math.min(bRH * lf, 8);
  bGen++;
}

// row r's slab at la (seams along a, some slabs cut in two along a): sets PI, PA0, PA1, PJA0, PJA1, PSUB, PHS, PSEED
let PI = 0, PA0 = 0, PA1 = 0, PJA0 = false, PJA1 = false, PSUB = 0, PHS = 0, PSEED = 0;
function piece(r, la) {
  const L = bL;
  const off = (bStag < 0.45 ? 0.5 * (r & 1) : bStag < 0.65 ? 0 : hash2(r, bI * 31 + bJ, 616)) * L;
  const seed = (bI * 7919 + bJ * 104729 + r * 31) | 0;
  const p = la + off;
  let i = Math.floor(p / L), s0 = seamAt(i, seed, L);
  if (p < s0) { i--; s0 = seamAt(i, seed, L); }
  let s1 = seamAt(i + 1, seed, L);
  if (p >= s1) { i++; s0 = s1; s1 = seamAt(i + 1, seed, L); }
  let a0 = s0 - off, a1 = s1 - off;
  let ja0 = a0 <= 0, ja1 = a1 >= bLA; // block edges: expansion joints
  if (ja0) a0 = 0;
  if (ja1) a1 = bLA;
  // a sliver at the block's start (and across rows at its far side; down rows the far end runs on) joins its neighbour
  if (ja0 && !ja1 && a1 < SLIV) { i++; a1 = seamAt(i + 1, seed, L) - off; ja1 = a1 >= bLA; if (ja1) a1 = bLA; }
  else if (!ja0 && a0 < SLIV) { a0 = 0; ja0 = true; }
  if (!bOr) {
    if (ja1 && !ja0 && bLA - a0 < SLIV) { i--; a0 = seamAt(i, seed, L) - off; ja0 = a0 <= 0; if (ja0) a0 = 0; }
    else if (!ja1 && bLA - a1 < SLIV) { a1 = bLA; ja1 = true; }
  }
  let sub = 0;
  const hs = hash2(i, seed, 618);
  if (hs < 0.14 && a1 - a0 > 2.4) {
    const mid = (a0 + a1) * 0.5;
    if (la < mid) { a1 = mid; ja1 = false; } else { a0 = mid; ja0 = false; sub = 1; }
  }
  PI = i; PA0 = a0; PA1 = a1; PJA0 = ja0; PJA1 = ja1; PSUB = sub; PHS = hs; PSEED = seed;
}

// does the bottom edge (a section of the row below) leave a strip thinner than SLIV under a slab edge at s (block-local
// y), anywhere in the block-local x range lo..hi?
function sliverAt(lo, hi, s) {
  for (let k = 0; k < nK; k++) {
    if (KL1[k] <= lo || KL0[k] >= hi) continue;
    const d = KE[k] - s;
    if (d > 0 && d < SLIV) return true;
  }
  return false;
}

// The slab at block-local (la, lb). The block's bottom edge is stepped: the slab on it runs on until that edge (slab()
// measures the distance to it). Where the edge sits just below a slab edge, the thin strip under it would read as a
// sliver, so the slab above runs on instead (decided per slab from the block's KE, the same for every pixel).
function slabParams(la, lb) {
  let r = Math.floor(lb / bRH);
  if (r >= bNR) r = bNR - 1; else if (r < 0) r = 0;
  const last = bNR - 1, lastS = last * bRH;
  let runOn = false, laC = la, clip = false;
  if (bOr) {
    // rows run down the block: below the nominal bottom the last slab of the row runs on, or an earlier one
    if (laC >= bLA) laC = bLA - 1e-6;
    piece(r, bLA - 1e-6);
    let s = PA0, moved = false;
    for (let n = 0; n < 6 && s > 0 && sliverAt(r * bRH, r * bRH + bRH, s); n++) { piece(r, s - 1e-4); s = PA0; moved = true; }
    if (laC >= s) { runOn = true; if (moved) laC = s + 1e-4; }
  } else if (last > 0 && r >= last - 1) {
    // rows run across: the last row runs on; where its strip is too thin the slab of the row above runs on over it
    piece(last - 1, la);
    if (sliverAt(PA0, PA1, lastS)) { r = last - 1; runOn = true; } else if (r === last) { runOn = true; clip = true; }
  } else if (r === last) runOn = true;
  piece(r, laC);
  let i = PI, a0 = PA0, a1 = PA1, ja0 = PJA0, ja1 = PJA1, sub = PSUB;
  const hs = PHS, seed = PSEED;
  let b0 = r * bRH, b1 = b0 + bRH, jb0 = r === 0, jb1 = r === last;
  // some slabs are cut in two across (not the last row's where that would leave a sliver under the cut)
  if (sub === 0 && hs > 0.88 && bRH > 2.4) {
    const mid = b0 + bRH * 0.5;
    if (!(!bOr && r === last && runOn && sliverAt(a0, a1, mid))) {
      if (lb < mid) { b1 = mid; jb1 = false; if (!bOr) runOn = false; } else { b0 = mid; jb0 = false; sub = 2; }
    }
  }
  if (clip && sliverAt(0, bLA, lastS)) {
    // a slab of the row above that runs on over this row cuts this slab off
    const c0 = a0, c1 = a1;
    piece(last - 1, la);
    for (let u = PA0, n = 0; u > c0 && n < 6; n++) {
      piece(last - 1, u - 1e-4);
      if (sliverAt(PA0, PA1, lastS)) { a0 = u; ja0 = false; break; }
      u = PA0;
    }
    piece(last - 1, la);
    for (let u = PA1, n = 0; u < c1 && n < 6; n++) {
      piece(last - 1, u + 1e-4);
      if (sliverAt(PA0, PA1, lastS)) { a1 = u; ja1 = false; break; }
      u = PA1;
    }
  }
  const id = (i * 3 + sub) | 0;
  sIa = 1 / (a1 - a0); sIb = 1 / (b1 - b0);
  if (runOn) {
    if (bOr) { a1 = BIG; ja1 = false; } else { b1 = BIG; jb1 = false; }
  }
  sa0 = a0; sa1 = a1; sb0 = b0; sb1 = b1; sJa0 = ja0; sJa1 = ja1; sJb0 = jb0; sJb1 = jb1; sGen = bGen;
  // missing slab or broken corner
  const hm = hash2(id, seed, 621);
  sHole = hm < 0.025 + 0.05 * bAge ? 1 : 0;
  sCorner = hm > 0.86 - 0.1 * bAge ? 1 + ((hash2(id, seed, 622) * 4) | 0) : 0;
  sRc = 0.5 + 1.1 * hash2(id, seed, 623);
  // tone: block and slab, a gentle gradient across the slab, a slight warm/cool cast
  sK = (0.93 + 0.12 * bTone) * (0.93 + 0.11 * hash2(id, seed, 624));
  sGrad = (hash2(id, seed, 625) - 0.5) * 0.14;
  sWarm = (hash2(id, seed, 626) - 0.5) * 0.07;
  // stain: oil (dark) or rust
  const hst = hash2(id, seed, 627);
  sStain = hst < 0.09 ? 1 : hst < 0.13 ? 2 : 0;
  sCa = a0 + (a1 - a0) * (0.15 + 0.7 * hash2(id, seed, 628)); sCb = b0 + (b1 - b0) * (0.15 + 0.7 * hash2(id, seed, 629));
  sRad = 0.5 + 0.9 * hash2(id, seed, 632);
  // cracked slab (cracks follow a meandering noise ridge)
  sCrack = hash2(id, seed, 630) < 0.18 + 0.4 * bAge;
  sSeedC = hash2(id, seed, 633) * 120;
}

/** for tests: the slab slab() last drew, in block-local units (a along its rows, b across, `down` when the rows run
 * down the block; a far end of 1e9 runs on to the stepped bottom edge) and the strip of it above that edge (`strip`,
 * -1 unless it runs on there) */
export function slabInfo() {
  const runs = (bOr ? sa1 : sb1) === BIG;
  return { a0: sa0, a1: sa1, b0: sb0, b1: sb1, ja0: sJa0, ja1: sJa1, down: bOr, strip: eBot !== BIG && runs ? eBot - by0 - (bOr ? sa0 : sb0) : -1 };
}

/** concrete at world (wx, wy): G the baked ground materials (interleaved, see materials()), ti the texel; fills SLC */
export function slab(wx, wy, G, ti) {
  if (!(wx >= vx0 && wx < vx1 && wy >= vy0 && wy < vy1)) block(wx, wy);
  const la = bOr ? wy - by0 : wx - bx0, lb = bOr ? wx - bx0 : wy - by0;
  if (sGen !== bGen || la < sa0 || la >= sa1 || lb < sb0 || lb >= sb1) slabParams(la, lb);
  const da0 = la - sa0, da1 = sa1 - la, db0 = lb - sb0, db1 = sb1 - lb;
  let e = da0, lit = 1, joint = sJa0;
  if (db0 < e) { e = db0; joint = sJb0; }
  if (da1 < e) { e = da1; lit = 0; joint = sJa1; }
  if (db1 < e) { e = db1; lit = 0; joint = sJb1; }
  if (eBot !== BIG) {
    // the stepped bottom edge: the top of the section below, and the steps where a neighbour of it reaches higher
    let d = eBot - wy;
    if (d < e) { e = d; lit = 0; joint = true; }
    d = wx - eL; if (d < e && wy >= eTopL) { e = d; lit = 1; joint = true; }
    d = eR - wx; if (d < e && wy >= eTopR) { e = d; lit = 0; joint = true; }
  }
  const chip = samp1(FBM, wx * 7.3 + 11, wy * 7.3 + 5);

  // holes: missing slabs, broken corners, broken areas
  let hole = sHole;
  if (!hole && sCorner) {
    const cu = sCorner & 1 ? da0 : da1, cv = sCorner & 2 ? db0 : db1, rc = sRc * (0.7 + 0.6 * chip);
    if (cu * cu + cv * cv < rc * rc) hole = 2;
  }
  const hn = samp1(FBM, wx * 4.7 + 141, wy * 4.7 + 37) + (chip - 0.5) * 0.12;
  const thr = 0.76 - 0.05 * bAge;
  if (!hole && hn > thr) hole = 3;
  if (hole) {
    // gravel and ash in the hole, rubble, a few rebars; shaded under the top/left walls
    const sh = hole === 1 ? (da0 < db0 ? da0 : db0) : hole === 3 ? (hn - thr) * 12 : 0.5;
    SLC[0] = G[ti] * 0.8; SLC[1] = G[ti + 1] * 0.8; SLC[2] = G[ti + 2] * 0.8;
    let k = 0.62 + 0.38 * smooth(0, 0.3, sh);
    if (hole === 3 && hn - thr < 0.012) { samp3(FBM, wx * 4.7 + 141, wy * 4.7 + 37); k *= R[1] * -0.8 + R[2] * -0.6 > 0 ? 1.25 : 0.6; } // broken lip
    const pb = pebbles(wx, wy, 5, 0.3, 631);
    if (pb === 1) { const t = PB[0] * (0.75 + 0.3 * PB[2]); SLC[0] = G[ti + 8] * t; SLC[1] = G[ti + 9] * t; SLC[2] = G[ti + 10] * t; }
    else if (pb === 2) k *= 1 - 0.35 * PB[1];
    else if (hole === 1) {
      const ra = la * 1.25 + 0.4 - Math.floor(la * 1.25 + 0.4);
      if (ra < 0.04 && samp1(FBM, wx * 4.7 + 61, wy * 4.7 + 13) > 0.58) { // bent, broken bars
        SLC[0] = REBAR[0]; SLC[1] = REBAR[1]; SLC[2] = REBAR[2];
        k = ra < 0.02 ? 1.15 : 0.7;
      }
    }
    SLC[0] *= k; SLC[1] *= k; SLC[2] *= k; SLC[3] = 0.05;
    return;
  }
  // slab surface
  let k = sK * (1 + sGrad * (sGrad > 0 ? da0 * sIa - 0.5 : db0 * sIb - 0.5));
  let cr = G[ti + 8] * (1 + sWarm), cg = G[ti + 9], cb = G[ti + 10] * (1 - sWarm);
  const dust = bAge * 0.4 * smooth(0.3, 0.7, hn); // dustier towards the broken areas
  cr += (G[ti] - cr) * dust; cg += (G[ti + 1] - cg) * dust; cb += (G[ti + 2] - cb) * dust;
  let h = G[ti + 11] * (1 / 255);
  if (sStain) {
    const dd = Math.sqrt((la - sCa) * (la - sCa) + (lb - sCb) * (lb - sCb)) / sRad;
    if (dd < 1.6) {
      const d2 = dd + (samp1(FBM, wx * 4.1 + 33, wy * 4.1 + 9) - 0.5) * 1.3 + (chip - 0.5) * 0.3;
      if (d2 < 1) {
        const t = smooth(1, 0.3, d2), c = sStain === 1 ? OIL : RUST, s = (sStain === 1 ? 0.42 : 0.26) * t;
        cr += (c[0] - cr) * s; cg += (c[1] - cg) * s; cb += (c[2] - cb) * s;
      }
    }
  }
  if (sCrack && e > 0.05) {
    // angular cracks: some edges of a cellular pattern (offset per slab), broken up by noise
    cell(wx * 19 + sSeedC, wy * 19 + sSeedC * 0.7, CELL2);
    const f = R[1], wv = 0.026 * clamp01((samp1(FBM, wx * 9.1 + sSeedC, wy * 9.1 + 7) - 0.5) * 6);
    if (f < wv) { k *= 0.6 + 0.3 * f / wv; h -= 0.2; } else if (f < wv * 1.8) k *= 1.05;
  }
  // seams: dark groove, wider and dirtier at expansion joints; the bevel is lit on the top/left side
  const jw = (joint ? 0.07 : 0.034) * (0.6 + 0.8 * chip);
  if (e < jw) {
    k *= joint ? 0.52 : 0.62;
    if (joint) { cr += (G[ti] - cr) * 0.5; cg += (G[ti + 1] - cg) * 0.5; cb += (G[ti + 2] - cb) * 0.5; }
    h = 0.25;
  } else if (e < jw + 0.07) k *= lit ? 1.07 : 0.9;
  SLC[0] = cr * k; SLC[1] = cg * k; SLC[2] = cb * k; SLC[3] = h;
}

// ------------------------------------------------------------------ decals (world space, placed by hash)
// Stains, craters, tyre tracks, rubble and stone clusters, at most one candidate per DC x DC cell, at a hashed position,
// rejected near rock and water. Records (stride DS): type, x, y, r, ux, uy, len, seed, cr, cg, cb, strength.
// Types: 0 soft patch / stain, 1 crater, 2 tyre track, 3 rubble / stones. Colours tint multiplicatively (the ground's
// grain shows through), except the stones' own colour. len: a stain's or crater's elongation along (ux, uy),
// a track's curvature.
export const DS = 12;
const DC = 6;
const dcache = new WeakMap();
const DECALS = [
  // duel (volcanic): craters, soot, pale ash, cinders
  [[1, 0.13, 0.5, 1.3, [0.42, 0.38, 0.38], 0.8], [0, 0.16, 0.8, 2.2, [0.5, 0.46, 0.46], 0.75], [0, 0.1, 1.2, 2.6, [1.3, 1.28, 1.26], 0.7], [3, 0.1, 0.6, 1.2, [36, 32, 32], 1]],
  // crossing (industrial): oil stains, craters, tyre tracks, rubble
  [[0, 0.14, 0.5, 2, [0.42, 0.42, 0.47], 0.8], [1, 0.08, 0.5, 1.2, [0.48, 0.46, 0.44], 0.8], [2, 0.12, 3, 7, [0.6, 0.6, 0.58], 0.8], [3, 0.1, 0.6, 1.3, [128, 126, 120], 1]],
  // winds (savanna): pale sand, darker damp earth, stone clusters
  [[0, 0.1, 1.2, 2.8, [1.2, 1.18, 1.1], 0.75], [0, 0.09, 0.9, 2.2, [0.74, 0.68, 0.62], 0.7], [3, 0.1, 0.6, 1.3, [176, 150, 112], 1]],
];

/** decal records for a map (cached); ok(x, y, r) says whether a decal of radius r may sit at (x, y) */
export function decalsFor(m, kind, ok) {
  let d = dcache.get(m);
  if (d) return d;
  const list = [], types = DECALS[kind];
  for (let cj = 0; cj < Math.ceil(m.h / DC); cj++)
    for (let ci = 0; ci < Math.ceil(m.w / DC); ci++) {
      let u = hash2(ci, cj, 801);
      let t = null;
      for (const ty of types) { if (u < ty[1]) { t = ty; break; } u -= ty[1]; }
      if (!t) continue;
      const s = hash2(ci, cj, 802);
      const r = t[2] + (t[3] - t[2]) * hash2(ci, cj, 803);
      const x = (ci + 0.15 + 0.7 * hash2(ci, cj, 804)) * DC, y = (cj + 0.15 + 0.7 * hash2(ci, cj, 805)) * DC;
      // tracks mostly follow the axes, like vehicles on roads and pads
      const ang = t[0] === 2 ? (Math.floor(hash2(ci, cj, 806) * 4) * Math.PI) / 2 + (hash2(ci, cj, 807) - 0.5) * 0.6 : hash2(ci, cj, 806) * 6.283;
      const ux = Math.cos(ang), uy = Math.sin(ang);
      const reach = t[0] === 2 ? 0.8 : t[0] === 1 ? r * 2.1 : r;
      if (x < 2 + reach || y < 2 + reach || x > m.w - 2 - reach || y > m.h - 2 - reach) continue;
      if (t[0] === 2) { if (!ok(x, y, 0.8) || !ok(x + ux * r, y + uy * r, 0.8) || !ok(x - ux * r, y - uy * r, 0.8)) continue; }
      else if (!ok(x, y, reach)) continue;
      const cv = t[0] === 3 ? 0.9 + 0.2 * hash2(ci, cj, 808) : 1;
      list.push(t[0], x, y, r, ux, uy, t[0] === 2 ? (hash2(ci, cj, 809) - 0.5) * 0.06 : t[0] === 0 ? 1 + 1.4 * hash2(ci, cj, 809) : t[0] === 1 ? 1 + 0.55 * hash2(ci, cj, 809) : 0, s, t[4][0] * cv, t[4][1] * cv, t[4][2] * cv, t[5] * (t[0] === 3 ? 1 : 0.5 + 0.6 * hash2(ci, cj, 810)));
    }
  d = Float64Array.from(list);
  dcache.set(m, d);
  return d;
}

/** does decal at record offset o touch the tile centred at (cx, cy)? (conservative) */
export function decalTouches(D, o, cx, cy) {
  const dx = cx - D[o + 1], dy = cy - D[o + 2], r = D[o + 3];
  if (D[o] === 2) {
    const s = dx * D[o + 4] + dy * D[o + 5], q = -dx * D[o + 5] + dy * D[o + 4];
    return Math.abs(s) < r + 0.8 && Math.abs(q - D[o + 6] * s * s) < 1.5;
  }
  const reach = (D[o] === 1 ? r * 2.6 : D[o] === 0 ? r * 1.4 * Math.sqrt(D[o + 6]) : r * 1.25) + 0.75;
  return dx * dx + dy * dy < reach * reach;
}

/** applies a stain, crater, track or rubble decal at record offset o to colour C (in place) at world (wx, wy) */
export function applyDecal(D, o, wx, wy, C) {
  const type = D[o], dx = wx - D[o + 1], dy = wy - D[o + 2], r = D[o + 3], sd = D[o + 7] * 200;
  const cr = D[o + 8], cg = D[o + 9], cb = D[o + 10], st = D[o + 11];
  if (type === 0) {
    // soft stain or patch: an elongated, noisy outline with a fairly crisp edge (a short ramp, then a gentle
    // deepening inwards); stains that darken leave a faint darker tide line at the rim
    const s = dx * D[o + 4] + dy * D[o + 5], q = -dx * D[o + 5] + dy * D[o + 4], el = D[o + 6];
    const d2 = ((s * s) / el + q * q * el) / (r * r);
    if (d2 > 3.4) return;
    // (the noise table's coarsest octave spans 64 texels: 44 / r texels per tile puts its lumps at the stain's size)
    const k = 44 / r;
    const d = Math.sqrt(d2) + (samp1(FBM, wx * k + sd, wy * k + sd * 0.7) - 0.5) * 1.1
      + (samp1(FBM, wx * 9.7 + sd, wy * 9.7 + 3) - 0.5) * 0.3 + (samp1(FBM, wx * 23 + sd, wy * 23 + 41) - 0.5) * 0.12;
    if (d >= 1) return;
    let t = smooth(1, 0.84, d) * (0.62 + 0.38 * smooth(0.92, 0.3, d)) * st;
    if (cr + cg + cb < 3 && d > 0.86) t *= 1.25;
    C[0] *= 1 + (cr - 1) * t; C[1] *= 1 + (cg - 1) * t; C[2] *= 1 + (cb - 1) * t;
  } else if (type === 1) {
    // bowl lit on its far (bottom-right) inner wall, raised rim lit on the top-left, scorched ejecta around. Not a
    // circle: stretched along (ux, uy) by len and lumpy (a low-frequency wobble of the radius)
    const s = dx * D[o + 4] + dy * D[o + 5], q = -dx * D[o + 5] + dy * D[o + 4], el = D[o + 6];
    const de = Math.sqrt((s * s) / el + q * q * el);
    if (de > r * 2.1) return;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const lump = (samp1(FBM, wx * (40 / r) + sd, wy * (40 / r) + 17) - 0.5) * 0.6;
    const n = samp1(FBM, wx * 6.3 + sd, wy * 6.3 + sd * 0.3) - 0.5 + (samp1(FBM, wx * 17.1 + sd, wy * 17.1) - 0.5) * 0.4;
    const d = de / r + lump + n * 0.4;
    if (d > 1.8) return;
    const lx = dist > 1e-6 ? (dx * -0.8 + dy * -0.6) / dist : 0; // > 0: this side faces the light
    let k = 1;
    if (d < 0.85) {
      const s = d / 0.85;
      k = (0.62 + 0.25 * s) * (1 - 0.45 * lx * s);
      const t = st * (1 - s * 0.6);
      C[0] *= 1 + (cr - 1) * t; C[1] *= 1 + (cg - 1) * t; C[2] *= 1 + (cb - 1) * t;
    } else if (d < 1.15) {
      const s = 1 - Math.abs(d - 1) / 0.15;
      k = 1 + 0.28 * lx * s + 0.05 * s;
    } else {
      const t = smooth(1.8, 1.1, d) * st * 0.5 * (0.6 + 0.8 * (samp1(FBM, wx * 13 + sd, wy * 13) - 0.3));
      if (t > 0) { C[0] *= 1 + (cr - 1) * t; C[1] *= 1 + (cg - 1) * t; C[2] *= 1 + (cb - 1) * t; }
      const p = pebbles(wx, wy, 6, 0.3 * smooth(1.8, 1.1, d), 641);
      if (p === 1) k = PB[0] * (0.7 + 0.3 * PB[2]);
      else if (p === 2) k = 1 - 0.3 * PB[1];
    }
    C[0] *= k; C[1] *= k; C[2] *= k;
  } else if (type === 2) {
    // tyre tracks: two treaded bands along a gently curved line, fading at the ends
    const s = dx * D[o + 4] + dy * D[o + 5], q = -dx * D[o + 5] + dy * D[o + 4] - D[o + 6] * s * s;
    const as = Math.abs(s), aq = Math.abs(q);
    if (as > r || aq < 0.3 || aq > 0.58) return;
    const fade = smooth(r, r - 1.6, as) * (0.55 + 0.45 * samp1(FBM, wx * 3.7 + sd, wy * 3.7 + 9));
    const edge = aq < 0.33 || aq > 0.55 ? 0.6 : 1;
    const tread = Math.sin(s * 25.1) > 0.2 ? 1 : 0.55;
    const t = st * fade * edge * tread;
    C[0] *= 1 + (cr - 1) * t; C[1] *= 1 + (cg - 1) * t; C[2] *= 1 + (cb - 1) * t;
  } else {
    // rubble or stones scattered around the centre
    const f = 1 - Math.sqrt(dx * dx + dy * dy) / (r * 1.25);
    if (f <= 0) return;
    const p = pebbles(wx, wy, 5, Math.min(0.75, f * 1.2), 651 + (sd | 0) % 7);
    if (p === 1) { const k = PB[0] * (0.8 + 0.35 * PB[2]); C[0] = cr * k; C[1] = cg * k; C[2] = cb * k; }
    else if (p === 2) { const k = 1 - 0.4 * PB[1]; C[0] *= k; C[1] *= k; C[2] *= k; }
  }
}
