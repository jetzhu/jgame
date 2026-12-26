// Original maps, generated from small descriptions with exact symmetry: sym 2 (180-degree turn), sym 4 (90-degree
// turns) or sym 8 (90-degree turns, each with and without a mirror across the diagonal x = y).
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

/**
 * Resources of a base centred on (cx, cy) whose back points to `dir` (0 = up, clockwise in steps of 45 degrees).
 * With `mirror` the layout is the mirror image, across the diagonal x = y through the centre, of the plain layout
 * for dir (14 - dir) % 8 (the diagonal mirror of `dir`): what a reflected copy of a base gets in a sym 8 map.
 * Squares are square-symmetric about the centre, so the 3-tile gap to the hub square holds in both cases.
 */
export function baseLayout(cx, cy, dir, mirror = false) {
  const d = mirror ? (14 - dir) % 8 : dir;
  const diag = d % 2 === 1;
  const L = diag ? LAYOUT_DIAG : LAYOUT_UP;
  const k = diag ? ((d - 7 + 8) % 8) / 2 : d / 2;
  const at = (ox, oy, s) => {
    const [x, y] = rotRect(ox, oy, s, s, k);
    return mirror ? [cx + y, cy + x] : [cx + x, cy + y]; // a square rect at offset (x, y) mirrors to (y, x)
  };
  const ore = L.ore.map(([ox, oy], i) => {
    const [x, y] = at(ox, oy, 1);
    return { x, y, amount: L.rich.includes(i) ? RESOURCE.oreRich : RESOURCE.oreAmount };
  });
  const vents = L.vents.map(([ox, oy]) => {
    const [x, y] = at(ox, oy, 2);
    return { x, y, amount: RESOURCE.ventAmount };
  });
  return { ore, vents };
}

// ---------------------------------------------------------------- descriptions
// Features and bases are given for the first player's region; symmetry copies them (see buildMap).
// c: circle [x, y, r, terrain]; s: capsule [x0, y0, x1, y1, r, terrain]
// bases: { cx, cy, dir, main } with dir the way the base's back points (0 up, 2 right, 4 down, 6 left, odd = diagonal)
const DEFS = {
  duel: {
    name: 'Ember Basin', w: 64, h: 64, sym: 2, players: 2, theme: 'duel',
    blurb: 'A small two-player map for quick games. One expansion each and a lava lake in the middle.',
    feats: [
      { s: [1, 19, 12, 19, 1.6, ROCK] }, { s: [19, 1, 19, 12, 1.6, ROCK] },
      { c: [32, 32, 4.5, WATER] },
      { c: [24, 45, 3, ROCK] }, { c: [21, 54, 2, ROCK] }, { c: [36, 22, 2.2, ROCK] },
    ],
    bases: [{ cx: 9, cy: 9, dir: 7, main: true }, { cx: 9, cy: 32, dir: 6 }],
  },
  crossing: {
    name: 'Ashen Crossing', w: 96, h: 96, sym: 2, players: 2, theme: 'crossing',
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
    name: 'Four Winds', w: 128, h: 128, sym: 4, players: 4, theme: 'winds',
    blurb: 'Four players in the corners, for free-for-all or 2v2. Each side has a natural and a forward third base. A rock ring guards the centre.',
    feats: [
      { s: [1, 23, 17, 23, 1.6, ROCK] }, { s: [23, 1, 23, 17, 1.6, ROCK] },
      { s: [51, 57, 57, 51, 2.2, ROCK] },
      { c: [64, 64, 4, WATER] },
      { c: [42, 18, 3, ROCK] }, { c: [28, 62, 3.5, WATER] }, { c: [50, 36, 2, ROCK] },
    ],
    bases: [{ cx: 12, cy: 12, dir: 7, main: true }, { cx: 12, cy: 37, dir: 6 }, { cx: 38, cy: 40, dir: 7 }],
  },
  // 8-player maps (sym 8): seats 2i and 2i + 1 are neighbours that suit one team (see startOrder in game.js).
  meres: {
    name: 'Lantern Meres', w: 144, h: 144, sym: 8, players: 8, theme: 'winds',
    blurb: 'Eight home islands in a lake country. Each main has a neck to its natural; neighbours share an island base and a far corner isle, and every causeway meets on the central plaza.',
    feats: [
      { c: [72, 72, 110, WATER] }, { c: [46, 14, 12, GROUND] }, { c: [61, 39, 10, GROUND] },
      { s: [50, 25, 56, 32, 4.2, GROUND] }, { c: [36, 36, 9, GROUND] }, { s: [42, 36, 52, 38, 3.3, GROUND] },
      { c: [13, 13, 9, GROUND] }, { s: [19, 19, 30, 30, 2.4, GROUND] }, { c: [72, 72, 15, GROUND] },
      { s: [64, 45, 68, 61, 3.6, GROUND] }, { c: [72, 72, 3.5, ROCK] }, { s: [0, 0, 72, 0, 1, ROCK] },
    ],
    bases: [{ cx: 14, cy: 48, dir: 6, main: true }, { cx: 58, cy: 36, dir: 0 }, { cx: 36, cy: 36, dir: 7 }, { cx: 13, cy: 13, dir: 7 }],
  },
  sluice: {
    name: 'The Sluiceworks', w: 144, h: 144, sym: 8, players: 8, theme: 'crossing',
    blurb: 'Eight raised yards around a moated island. Each ramp guards a main and a pocket natural; canals cut the map into four corners with one bridge each, and four more bridges lead to the island bases.',
    feats: [
      { c: [72, 72, 27, WATER] }, { c: [72, 72, 21, GROUND] }, { s: [50, 50, 60, 60, 3.5, GROUND] },
      { s: [1, 72, 26, 72, 3, WATER] }, { s: [40, 72, 46, 72, 3, WATER] }, { s: [1, 1, 26, 26, 2, ROCK] },
      { c: [38, 38, 3, ROCK] }, { s: [24, 26, 24, 49, 1.8, ROCK] }, { s: [24, 60, 24, 62, 1.8, ROCK] },
      { s: [1, 64.5, 23, 64.5, 4, ROCK] },
    ],
    bases: [{ cx: 12, cy: 50, dir: 6, main: true }, { cx: 12, cy: 27, dir: 6 }, { cx: 40, cy: 58, dir: 4 }, { cx: 58, cy: 72, dir: 6 }],
  },
  saltire: {
    name: 'Cinder Saltire', w: 160, h: 160, sym: 8, players: 8, theme: 'duel',
    blurb: 'Four pairs of team-mates, each pair sharing a plateau on one edge: made for teams of two or 4v4. A cross of lava runs from the corners to a molten lake; each front has one wide ford with a base in it.',
    feats: [
      { s: [46, 1, 46, 17, 1.6, ROCK] }, { s: [55, 28, 62, 30, 1.6, ROCK] }, { s: [62, 30, 80, 30, 1.6, ROCK] },
      { s: [1, 1, 51, 51, 3, WATER] }, { s: [70, 70, 80, 80, 3, WATER] }, { c: [80, 80, 9, WATER] },
      { s: [38, 37, 45, 37, 1.8, ROCK] }, { c: [80, 52, 2.5, ROCK] },
    ],
    bases: [{ cx: 64, cy: 12, dir: 0, main: true }, { cx: 66, cy: 42, dir: 6 }, { cx: 35, cy: 12, dir: 0 }, { cx: 62, cy: 62, dir: 7 }],
  },
  // Molten seams (4 tiles wide) on the lines 34, 66, 94 and 126 cut the field into a 5 x 5 grid of plates. The main
  // plate bridges to the corner plate, the edge plate (both shared with a neighbour) and the inner diagonal plate;
  // the edge plate leads on to the inner axis plate and the open centre. No natural is private. Small outcrops on the
  // seam banks break up the straight edges.
  floes: {
    name: 'Basalt Floes', w: 160, h: 160, sym: 8, players: 8, theme: 'duel',
    blurb: 'A cooled lava field split by molten seams into 25 plates, made for free-for-all. No natural is private: each main bridges to plates shared with its neighbours; inner plates lead to the open centre.',
    feats: [
      { s: [0, 34, 34, 34, 2, WATER] }, { s: [0, 66, 66, 66, 2, WATER] }, { s: [34, 34, 34, 80, 2, WATER] }, { s: [66, 66, 66, 80, 2, WATER] },
      { s: [22, 30, 22, 38, 4, GROUND] }, { s: [20, 62, 20, 70, 4, GROUND] }, { s: [30, 80, 38, 80, 4, GROUND] },
      { s: [50, 62, 50, 70, 3.5, GROUND] }, { s: [62, 80, 70, 80, 4, GROUND] }, { s: [30, 56, 38, 56, 3, GROUND] },
      { c: [80, 80, 5, WATER] },
      { c: [34, 34, 3.5, ROCK] }, { c: [34, 66, 3, ROCK] }, { c: [66, 66, 3.5, ROCK] },
      { c: [27, 42, 2, ROCK] }, { c: [27, 72, 1.8, ROCK] }, { c: [25, 8, 2, ROCK] }, { c: [58, 70, 1.8, ROCK] }, { c: [42, 40, 2, ROCK] },
      { c: [8, 31.5, 1.6, ROCK] }, { c: [37.5, 45, 1.5, ROCK] }, { c: [40, 63.5, 1.6, ROCK] }, { c: [11, 68.5, 1.5, ROCK] },
    ],
    bases: [{ cx: 15, cy: 52, dir: 6, main: true }, { cx: 15, cy: 15, dir: 7 }, { cx: 14, cy: 80, dir: 6 }, { cx: 49, cy: 49, dir: 7 }, { cx: 50, cy: 80, dir: 6 }],
  },
  // Pairs (seats 2i, 2i + 1) at the mouth of a corner fold: a natural each behind, a shared forward base on the
  // diagonal in front. Rock ridges from each edge midline part the folds, leaving a narrow path along the edge.
  folds: {
    name: 'Heather Folds', w: 136, h: 136, sym: 8, players: 8, theme: 'winds',
    blurb: 'Four pairs of team-mates in corner folds: made for teams of two, 4v4 or a free-for-all of up to four. A natural each, a shared base in front, and rock ridges with narrow lanes between the folds.',
    feats: [
      { s: [12, 68, 34, 68, 7, ROCK] }, { c: [0, 0, 10, ROCK] }, { s: [8, 8, 19, 19, 2, ROCK] },
      { c: [68, 68, 9, WATER] }, { s: [52, 62, 56, 57, 1.8, ROCK] }, { c: [60, 36, 2.5, ROCK] }, { c: [36, 58, 2.2, ROCK] },
    ],
    bases: [{ cx: 22, cy: 44, dir: 7, main: true }, { cx: 10, cy: 23, dir: 6 }, { cx: 50, cy: 50, dir: 7 }, { cx: 50, cy: 68, dir: 6 }],
  },
  // A stone ring (radius 44.5 to 49.5) walls eight valleys off the basin. Each valley has one gate to the basin and
  // a narrow pass to the corner pocket it shares with one neighbour; walls on the axes and diagonals part the valleys.
  wardstone: {
    name: 'Wardstone Ring', w: 160, h: 160, sym: 8, players: 8, theme: 'crossing',
    blurb: 'Eight walled valleys around a ring of standing stone. Each valley has one gate to the open basin, which holds eight more bases, and a narrow pass to a corner pocket shared with one neighbour.',
    feats: [
      { c: [80, 80, 49.5, ROCK] }, { c: [80, 80, 44.5, GROUND] },
      { s: [1, 80, 32, 80, 2.2, ROCK] }, { s: [26, 26, 47, 47, 2.2, ROCK] }, { s: [1, 27, 14, 27, 2, ROCK] },
      { s: [41, 64, 30, 59.5, 3, GROUND] },
      { c: [80, 80, 5, WATER] }, { c: [61, 70, 2.2, ROCK] }, { c: [29, 50, 2.5, ROCK] },
    ],
    bases: [{ cx: 15, cy: 61, dir: 6, main: true }, { cx: 17, cy: 39, dir: 6 }, { cx: 13, cy: 13, dir: 7 }, { cx: 47, cy: 80, dir: 6 }, { cx: 57, cy: 57, dir: 7 }],
  },
  // Campaign battlefields (docs/CAMPAIGN.md 3.5); also offered in skirmish and online play.
  kettle: {
    name: 'Kettle Yard', w: 64, h: 64, sym: 2, players: 2, theme: 'crossing',
    blurb: 'A small two-player yard split by a coolant canal with one wide bridge. One expansion each.',
    feats: [
      { s: [1, 19, 11, 19, 1.6, ROCK] }, { s: [19, 1, 19, 11, 1.6, ROCK] },
      { s: [2, 62, 27, 37, 2.5, WATER] },
      { c: [24, 24, 2.2, ROCK] }, { c: [40, 14, 2.5, ROCK] }, { c: [30, 50, 2, ROCK] },
    ],
    bases: [{ cx: 10, cy: 10, dir: 7, main: true }, { cx: 10, cy: 32, dir: 6 }],
  },
  drift: {
    name: 'Tallow Drift', w: 64, h: 64, sym: 2, players: 2, theme: 'winds',
    blurb: 'A small, open two-player map. Mains face each other across a plain with two ponds; the expansions sit on the flanks.',
    feats: [
      { c: [30, 16, 4, WATER] }, { c: [24, 37, 2.5, ROCK] }, { c: [6, 44, 3, ROCK] },
    ],
    bases: [{ cx: 10, cy: 22, dir: 6, main: true }, { cx: 20, cy: 52, dir: 4 }],
  },
  ford: {
    name: 'Pale Ford', w: 64, h: 64, sym: 2, players: 2, theme: 'crossing',
    blurb: 'A small two-player map. A river runs between the bases and can be crossed at two fords, one near each expansion.',
    feats: [
      { s: [1, 19, 11, 19, 1.6, ROCK] }, { s: [19, 1, 19, 11, 1.6, ROCK] },
      { s: [24, 40, 40, 24, 2.2, WATER] }, { s: [2, 62, 11, 53, 2.2, WATER] },
      { c: [27, 21, 2.2, ROCK] }, { c: [44, 8, 2.5, ROCK] },
    ],
    bases: [{ cx: 10, cy: 10, dir: 7, main: true }, { cx: 10, cy: 32, dir: 6 }],
  },
  rim: {
    name: 'Crater Rim', w: 96, h: 96, sym: 4, players: 4, theme: 'duel',
    blurb: 'Four starts around a lava crater. Ground armies must go around it; an expansion lies on the way to each neighbour.',
    feats: [
      { s: [1, 21, 15, 21, 1.6, ROCK] }, { s: [21, 1, 21, 15, 1.6, ROCK] },
      { c: [48, 48, 11, WATER] },
      { c: [31, 31, 3, ROCK] }, { c: [48, 24, 2.5, ROCK] }, { c: [36, 8, 2.2, ROCK] },
    ],
    bases: [{ cx: 12, cy: 12, dir: 7, main: true }, { cx: 12, cy: 37, dir: 6 }],
  },
  yard: {
    name: 'Muster Yard', w: 96, h: 96, sym: 4, players: 4, theme: 'crossing',
    blurb: 'Four starts in the corners of a works yard. Canals close the edges, so every road leads through the central plaza.',
    feats: [
      { s: [1, 21, 15, 21, 1.6, ROCK] }, { s: [21, 1, 21, 15, 1.6, ROCK] },
      { s: [48, 1, 48, 24, 2, WATER] },
      { c: [35, 35, 3.5, ROCK] }, { c: [48, 48, 3, ROCK] }, { c: [48, 34, 2, ROCK] },
    ],
    bases: [{ cx: 12, cy: 12, dir: 7, main: true }, { cx: 12, cy: 37, dir: 6 }],
  },
  verge: {
    name: 'Glass Verge', w: 96, h: 96, sym: 2, players: 2, theme: 'winds',
    blurb: 'Two players. Open grassland around three shallow lakes, with wide flanks that are hard to wall. Mains, naturals and a forward third base.',
    feats: [
      { s: [1, 23, 15, 23, 1.6, ROCK] }, { s: [23, 1, 23, 15, 1.6, ROCK] },
      { c: [48, 48, 6, WATER] }, { c: [28, 64, 5, WATER] },
      { c: [34, 34, 2.5, ROCK] }, { c: [56, 28, 2.5, ROCK] }, { c: [44, 70, 2.2, ROCK] }, { c: [70, 10, 2.5, ROCK] },
    ],
    bases: [{ cx: 11, cy: 11, dir: 7, main: true }, { cx: 11, cy: 38, dir: 6 }, { cx: 40, cy: 12, dir: 0 }],
  },
  throat: {
    name: 'The Throat', w: 128, h: 128, sym: 4, players: 4, theme: 'duel',
    blurb: 'Four starts around the Rift crater. Each side has a natural and a forward third base. A broken rock rim rings the lava.',
    feats: [
      { s: [1, 23, 17, 23, 1.6, ROCK] }, { s: [23, 1, 23, 17, 1.6, ROCK] },
      { c: [64, 64, 11, WATER] }, { s: [47, 59, 59, 47, 2.2, ROCK] },
      { c: [42, 18, 3, ROCK] }, { c: [28, 62, 3.5, WATER] }, { c: [50, 36, 2, ROCK] },
    ],
    bases: [{ cx: 12, cy: 12, dir: 7, main: true }, { cx: 12, cy: 37, dir: 6 }, { cx: 38, cy: 40, dir: 7 }],
  },
  // Campaign-only maps (`campaign: true`): built and loaded like every map, never offered in skirmish or online play
  // (MAP_IDS and MAP_INFO leave them out; mapInfo covers them).
  // The Blind Crown (Chapter 2's finale, docs/CHAPTER2.md 4.3 and 7.2): four corner starts around the Sink. A ring of
  // black rock (radius 18.5 to 23) walls the Sink's plaza, with one gate on each axis between two neighbours and a
  // spire on each diagonal pointing at a main's ramp (the crown's points); four flux mouths drink round the plaza's
  // middle, where the Sink Governor stands. Each main has a walled corner and two edge bases, one along each edge; a
  // flux seam on each edge's middle parts the neighbours' edge bases.
  crown: {
    name: 'The Blind Crown', w: 128, h: 128, sym: 4, players: 4, theme: 'crown', campaign: true,
    blurb: 'Four starts around the Sink. A ring of black rock walls its plaza, with a gate between each pair of neighbours; each main has two edge bases.',
    feats: [
      { s: [1, 24, 17, 24, 1.6, ROCK] }, { s: [24, 1, 24, 17, 1.6, ROCK] },
      { c: [64, 64, 23, ROCK] }, { c: [64, 64, 18.5, GROUND] },
      { s: [64, 36, 64, 50, 3, GROUND] },
      { s: [47, 47, 39, 39, 2.2, ROCK] },
      { s: [64, 3, 64, 16, 2.4, WATER] },
      { c: [55, 55, 2.6, WATER] },
      { c: [30, 52, 3, WATER] }, { c: [46, 28, 2, ROCK] }, { c: [28, 46, 2, ROCK] },
    ],
    bases: [{ cx: 13, cy: 13, dir: 7, main: true }, { cx: 40, cy: 12, dir: 0 }, { cx: 12, cy: 40, dir: 6 }],
  },
};

/** The terrain looks the renderer knows; every map description names one in `theme`. */
export const THEME_IDS = ['duel', 'crossing', 'winds', 'crown'];

/** The maps offered in skirmish and online play (campaign-only maps left out); MAP_INFO describes them. */
export const MAP_IDS = Object.keys(DEFS).filter((id) => !DEFS[id].campaign);
/** Campaign-only maps (Chapter 2's `crown`): never in a menu or an online room. */
export const CAMPAIGN_MAP_IDS = Object.keys(DEFS).filter((id) => DEFS[id].campaign);
const infoOf = (id) => ({ id, name: DEFS[id].name, w: DEFS[id].w, h: DEFS[id].h, players: DEFS[id].players, theme: DEFS[id].theme, blurb: DEFS[id].blurb });
export const MAP_INFO = Object.fromEntries(MAP_IDS.map((id) => [id, infoOf(id)]));
const CAMPAIGN_INFO = Object.fromEntries(CAMPAIGN_MAP_IDS.map((id) => [id, { ...infoOf(id), campaign: true }]));
/** The description of any map in DEFS, campaign-only ones included (undefined for an unknown id). */
export const mapInfo = (id) => (Object.hasOwn(MAP_INFO, id) ? MAP_INFO[id] : Object.hasOwn(CAMPAIGN_INFO, id) ? CAMPAIGN_INFO[id] : undefined);

// ---------------------------------------------------------------- symmetry
// A copy is a symmetry element { k, m }: mirror across the diagonal x = y when m is 1, then turn k times by 90 degrees
// clockwise about the map centre. sym 2 uses the identity and the half turn (k = 2), sym 4 the four turns, sym 8 all
// eight elements of the square's symmetry group.

/** symmetry element g applied to a grid-corner point (x, y) */
function xfPoint(def, g, x, y) {
  const { w, h, sym } = def;
  if (sym === 2) return g.k === 0 ? [x, y] : [w - x, h - y];
  let px = g.m ? y : x, py = g.m ? x : y;
  for (let k = 0; k < g.k; k++) { const nx = w - py, ny = px; px = nx; py = ny; }
  return [px, py];
}

/** direction of a base's back after element g: a turn adds 2 per 90 degrees, the diagonal mirror maps d to 14 - d */
const xfDir = (g, d) => ((g.m ? 14 - d : d) + 2 * g.k) % 8;

/**
 * The copies of a description, in seat order. sym 8: the eight images of player 0's main base, sorted clockwise
 * around the map centre starting from the main itself, so start i + 4 is the half-turn image of start i and the even
 * starts (like the odd ones) are one set of 90-degree turns. Exact: cross and dot products of (half-)integers.
 */
function elements(def) {
  if (def.sym === 2) return [{ k: 0, m: 0 }, { k: 2, m: 0 }];
  if (def.sym === 4) return [0, 1, 2, 3].map((k) => ({ k, m: 0 }));
  const main = def.bases.find((b) => b.main);
  const pts = [];
  for (let m = 0; m < 2; m++)
    for (let k = 0; k < 4; k++) {
      const [x, y] = xfPoint(def, { k, m }, main.cx, main.cy);
      pts.push({ g: { k, m }, vx: x - def.w / 2, vy: y - def.h / 2 });
    }
  for (let i = 0; i < 8; i++)
    for (let j = i + 1; j < 8; j++)
      if (pts[i].vx === pts[j].vx && pts[i].vy === pts[j].vy)
        throw new Error(`sym 8: the main base (${main.cx}, ${main.cy}) lies on a mirror line (x = y, x + y = w, x = w/2 or y = h/2); move it off`);
  const r = pts[0];
  // 0: the main's own direction, 1: clockwise of it (screen y points down), 2: opposite, 3: anticlockwise
  const half = (p) => {
    const c = r.vx * p.vy - r.vy * p.vx;
    return c === 0 ? (r.vx * p.vx + r.vy * p.vy > 0 ? 0 : 2) : c > 0 ? 1 : 3;
  };
  pts.sort((a, b) => half(a) - half(b) || a.vy * b.vx - a.vx * b.vy);
  return pts.map((p) => p.g);
}

function checkDef(id, def) {
  const bad = (msg) => { throw new Error(`map ${id}: ${msg}`); };
  if (!def || typeof def !== 'object') bad('no description');
  const { w, h, sym } = def;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 16 || h < 16) bad('w and h must be integers of at least 16');
  if (sym !== 2 && sym !== 4 && sym !== 8) bad('sym must be 2, 4 or 8');
  if (sym !== 2 && w !== h) bad(`sym ${sym} needs a square map (w === h)`);
  if (!Array.isArray(def.feats) || !Array.isArray(def.bases)) bad('feats and bases must be arrays');
  for (const f of def.feats) {
    const a = f && (f.c || f.s), n = f && f.c ? 4 : 6;
    if (!Array.isArray(a) || a.length !== n || !a.every((v) => typeof v === 'number' && Number.isFinite(v))) bad(`bad feature ${JSON.stringify(f)}`);
    if (a[n - 1] !== GROUND && a[n - 1] !== ROCK && a[n - 1] !== WATER) bad(`bad terrain in ${JSON.stringify(f)}`);
  }
  for (const b of def.bases)
    if (!b || !Number.isInteger(b.cx) || !Number.isInteger(b.cy) || !Number.isInteger(b.dir) || b.dir < 0 || b.dir > 7) bad(`bad base ${JSON.stringify(b)}`);
  if (def.bases.filter((b) => b.main).length !== 1) bad('exactly one base must be the main');
}

const layoutKey = (b) => [...b.ore.map((o) => `o${o.x},${o.y},${o.amount}`), ...b.vents.map((v) => `v${v.x},${v.y},${v.amount}`)].sort().join(' ');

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

/**
 * Build a map from a description (not cached; getMap caches the maps in DEFS). Every feature and base is copied once
 * per symmetry element. A base whose copies land on one spot (it sits on a mirror line, e.g. x === y in sym 8) is
 * placed once, and only if those copies agree on the resources (it must face along the line). The main base must
 * give one start per player. Throws on a malformed description.
 */
export function buildMap(id, def) {
  checkDef(id, def);
  const { w, h } = def;
  const G = elements(def);
  const tiles = new Uint8Array(w * h);
  // border
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x === 0 || y === 0 || x === w - 1 || y === h - 1) tiles[y * w + x] = ROCK;
  for (const f of def.feats) {
    for (const g of G) {
      if (f.c) {
        const [x, y] = xfPoint(def, g, f.c[0], f.c[1]);
        const r2 = f.c[2] * f.c[2];
        paint(tiles, w, h, (px, py) => (px - x) * (px - x) + (py - y) * (py - y) <= r2, f.c[3]);
      } else {
        const [x0, y0] = xfPoint(def, g, f.s[0], f.s[1]);
        const [x1, y1] = xfPoint(def, g, f.s[2], f.s[3]);
        const r2 = f.s[4] * f.s[4];
        paint(tiles, w, h, (px, py) => segDist2(px, py, x0, y0, x1, y1) <= r2, f.s[5]);
      }
    }
  }
  // bases: clear a disc of ground, then lay out resources
  const bases = [];
  const starts = [];
  const placed = def.bases.map(() => new Map()); // per description base: spot -> resource key
  for (let i = 0; i < G.length; i++) {
    const g = G[i];
    def.bases.forEach((bd, j) => {
      const [cx, cy] = xfPoint(def, g, bd.cx, bd.cy);
      const dir = xfDir(g, bd.dir);
      const lay = baseLayout(cx, cy, dir, g.m === 1);
      const spot = `${cx},${cy}`;
      if (placed[j].has(spot)) {
        if (placed[j].get(spot) !== layoutKey(lay)) throw new Error(`map ${id}: base (${bd.cx}, ${bd.cy}) lies on a mirror line but its copies there disagree on resources; turn it to face along the line`);
        return;
      }
      placed[j].set(spot, layoutKey(lay));
      paint(tiles, w, h, (px, py) => (px - cx) * (px - cx) + (py - cy) * (py - cy) <= 64 && px > 1 && py > 1 && px < w - 1 && py < h - 1, GROUND);
      const base = { x: cx, y: cy, dir, main: !!bd.main, owner: bd.main ? i : -1, ore: lay.ore, vents: lay.vents };
      bases.push(base);
      if (bd.main) starts.push({ x: cx, y: cy });
    });
  }
  if (starts.length !== def.players) throw new Error(`map ${id}: ${starts.length} starts but players is ${def.players}`);
  return { id, name: def.name, theme: def.theme, w, h, players: def.players, sym: def.sym, tiles, bases, starts };
}

const cache = new Map();
const extra = new Map();

/**
 * Make a description outside DEFS loadable by getMap (and so by createGame), for tests and map design tools. It is
 * never listed in MAP_IDS or MAP_INFO, so the menus and online rooms never offer it.
 */
export function registerMap(id, def) {
  if (Object.hasOwn(DEFS, id)) throw new Error(`map ${id} already exists`);
  buildMap(id, def); // fail early on a bad description
  extra.set(id, def);
  cache.delete(id);
}

/** Build (and cache) a map. The returned object is shared and must not be mutated. */
export function getMap(id) {
  if (cache.has(id)) return cache.get(id);
  const def = Object.hasOwn(DEFS, id) ? DEFS[id] : extra.get(id);
  if (!def) throw new Error(`unknown map ${id}`);
  const map = buildMap(id, def);
  cache.set(id, map);
  return map;
}
