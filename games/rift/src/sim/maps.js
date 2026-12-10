// Original maps, generated from small descriptions with exact rotational symmetry.
// Only + - * / and comparisons are used here (exact in IEEE-754), so every engine builds identical maps.
import { RESOURCE } from './data.js';

export const GROUND = 0, ROCK = 1, WATER = 2;

// Resource layouts around a base centre C (the hub is the 4x4 square C-2..C+1). Offsets are tile top-lefts.
// Table for a base whose back (away from the map) points up (dir 0) and up-left (dir 7).
// Every resource keeps a gap of at least 3 tiles (in x or y) from the hub square, so canPlace accepts a hub at C-2.
const LAYOUT_UP = {
  ore: [[-4, -6], [-3, -6], [-2, -6], [-1, -6], [0, -6], [1, -6], [2, -6], [3, -6]],
  rich: [2, 5],
  vents: [[-7, -2], [5, -2]],
};
const LAYOUT_DIAG = {
  ore: [[-6, 0], [-6, -1], [-6, -2], [-6, -4], [-4, -6], [-2, -6], [-1, -6], [0, -6]],
  rich: [3, 4],
  vents: [[3, -7], [-7, 3]],
};

// rotate a w x h tile rect with top-left offset (ox, oy) about C by 90 degrees clockwise k times
function rotRect(ox, oy, w, h, k) {
  for (let i = 0; i < k; i++) {
    const nx = -oy - h, ny = ox;
    ox = nx; oy = ny;
    const t = w; w = h; h = t;
  }
  return [ox, oy];
}

export function baseLayout(cx, cy, dir) {
  const diag = dir % 2 === 1;
  const L = diag ? LAYOUT_DIAG : LAYOUT_UP;
  const k = diag ? ((dir - 7 + 8) % 8) / 2 : dir / 2;
  const ore = L.ore.map(([ox, oy], i) => {
    const [x, y] = rotRect(ox, oy, 1, 1, k);
    return { x: cx + x, y: cy + y, amount: L.rich.includes(i) ? RESOURCE.oreRich : RESOURCE.oreAmount };
  });
  const vents = L.vents.map(([ox, oy]) => {
    const [x, y] = rotRect(ox, oy, 2, 2, k);
    return { x: cx + x, y: cy + y, amount: RESOURCE.ventAmount };
  });
  return { ore, vents };
}

// ---------------------------------------------------------------- descriptions
// Features are given for the first player's region; symmetry copies them.
// c: circle [x, y, r, terrain]; s: capsule [x0, y0, x1, y1, r, terrain]
const DEFS = {
  duel: {
    name: 'Ember Basin', w: 64, h: 64, sym: 2, players: 2,
    blurb: 'A small two-player map for quick games. One expansion each and a lava lake in the middle.',
    feats: [
      { s: [1, 19, 12, 19, 1.6, ROCK] }, { s: [19, 1, 19, 12, 1.6, ROCK] },
      { c: [32, 32, 4.5, WATER] },
      { c: [24, 45, 3, ROCK] }, { c: [21, 54, 2, ROCK] }, { c: [36, 22, 2.2, ROCK] },
    ],
    bases: [{ cx: 9, cy: 9, dir: 7, main: true }, { cx: 9, cy: 32, dir: 6 }],
  },
  crossing: {
    name: 'Ashen Crossing', w: 96, h: 96, sym: 2, players: 2,
    blurb: 'Two players. A river splits the map with two crossings. Mains, naturals and an exposed third base.',
    feats: [
      { s: [1, 21, 15, 21, 1.6, ROCK] }, { s: [21, 1, 21, 15, 1.6, ROCK] },
      { s: [4, 92, 38, 58, 3, WATER] },
      { c: [48, 48, 4, ROCK] },
      { c: [30, 30, 2.5, ROCK] }, { c: [24, 62, 3, ROCK] }, { c: [62, 22, 2.5, ROCK] }, { c: [44, 30, 2, ROCK] },
    ],
    bases: [{ cx: 10, cy: 10, dir: 7, main: true }, { cx: 10, cy: 35, dir: 6 }, { cx: 37, cy: 10, dir: 0 }],
  },
  winds: {
    name: 'Four Winds', w: 128, h: 128, sym: 4, players: 4,
    blurb: 'Four players in the corners, for free-for-all or 2v2. Each side has a natural and a forward third base. A rock ring guards the centre.',
    feats: [
      { s: [1, 23, 17, 23, 1.6, ROCK] }, { s: [23, 1, 23, 17, 1.6, ROCK] },
      { s: [51, 57, 57, 51, 2.2, ROCK] },
      { c: [64, 64, 4, WATER] },
      { c: [42, 18, 3, ROCK] }, { c: [28, 62, 3.5, WATER] }, { c: [50, 36, 2, ROCK] },
    ],
    bases: [{ cx: 12, cy: 12, dir: 7, main: true }, { cx: 12, cy: 37, dir: 6 }, { cx: 38, cy: 40, dir: 7 }],
  },
};

export const MAP_IDS = Object.keys(DEFS);
export const MAP_INFO = Object.fromEntries(MAP_IDS.map((id) => [id, { id, name: DEFS[id].name, w: DEFS[id].w, h: DEFS[id].h, players: DEFS[id].players, blurb: DEFS[id].blurb }]));

// symmetry transforms of a grid-corner point (x, y) for copy i
function xfPoint(def, i, x, y) {
  const { w, h, sym } = def;
  if (sym === 2) return i === 0 ? [x, y] : [w - x, h - y];
  let px = x, py = y;
  for (let k = 0; k < i; k++) { const nx = w - py, ny = px; px = nx; py = ny; }
  return [px, py];
}
const copies = (def) => def.sym;
const dirStep = (def) => (def.sym === 2 ? 4 : 2);

function paint(tiles, w, h, test, terrain) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (test(x + 0.5, y + 0.5)) tiles[y * w + x] = terrain;
}

function segDist2(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0;
  const L = dx * dx + dy * dy;
  let t = L === 0 ? 0 : ((px - x0) * dx + (py - y0) * dy) / L;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = x0 + t * dx - px, qy = y0 + t * dy - py;
  return qx * qx + qy * qy;
}

const cache = new Map();

/** Build (and cache) a map. The returned object is shared and must not be mutated. */
export function getMap(id) {
  if (cache.has(id)) return cache.get(id);
  const def = DEFS[id];
  if (!def) throw new Error(`unknown map ${id}`);
  const { w, h } = def;
  const tiles = new Uint8Array(w * h);
  // border
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x === 0 || y === 0 || x === w - 1 || y === h - 1) tiles[y * w + x] = ROCK;
  for (const f of def.feats) {
    for (let i = 0; i < copies(def); i++) {
      if (f.c) {
        const [x, y] = xfPoint(def, i, f.c[0], f.c[1]);
        const r2 = f.c[2] * f.c[2];
        paint(tiles, w, h, (px, py) => (px - x) * (px - x) + (py - y) * (py - y) <= r2, f.c[3]);
      } else {
        const [x0, y0] = xfPoint(def, i, f.s[0], f.s[1]);
        const [x1, y1] = xfPoint(def, i, f.s[2], f.s[3]);
        const r2 = f.s[4] * f.s[4];
        paint(tiles, w, h, (px, py) => segDist2(px, py, x0, y0, x1, y1) <= r2, f.s[5]);
      }
    }
  }
  // bases: clear a disc of ground, then lay out resources
  const bases = [];
  const starts = [];
  for (let i = 0; i < copies(def); i++) {
    for (const bd of def.bases) {
      const [cx, cy] = xfPoint(def, i, bd.cx, bd.cy);
      const dir = (bd.dir + dirStep(def) * i) % 8;
      paint(tiles, w, h, (px, py) => (px - cx) * (px - cx) + (py - cy) * (py - cy) <= 64 && px > 1 && py > 1 && px < w - 1 && py < h - 1, GROUND);
      const lay = baseLayout(cx, cy, dir);
      const base = { x: cx, y: cy, dir, main: !!bd.main, owner: bd.main ? i : -1, ore: lay.ore, vents: lay.vents };
      bases.push(base);
      if (bd.main) starts.push({ x: cx, y: cy });
    }
  }
  const map = { id, name: def.name, w, h, players: def.players, tiles, bases, starts };
  cache.set(id, map);
  return map;
}
