// Flow fields over the tile grid: Dijkstra integration fields (Dial's bucket queue, costs 10/14, no corner cutting),
// shared by every unit with the same goal, computed lazily and cached until the walkability grid changes.
//
// Two kinds of grid: the pather itself (every structure blocks: all units but workers use it) and one lazily made
// seat view per player (seatView), where that player's own structures are walkable: the grid its workers use. A view
// has the same shape as the pather (w, h, block, ver, bver, open), so every function here takes either; views share
// the pather's field cache (keys prefixed by seat), per-tick build budget and settings.
import { TILE } from './math.js';

export const INF = 0x3fffffff;
// Maps larger than 128x128 (the 8-player maps) get a bigger field cache, a grace period for fields made stale by a
// newly blocked tile, and fewer field builds per tick (each costs more). Gated on size, so every smaller map keeps
// its exact behaviour (replays, the scenario hashes and the campaign numbers depend on it).
const BIG = 128 * 128;
const NB = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [-1, 1, 14], [1, -1, 14], [-1, -1, 14]];

/** Pathing state attached to a game: grid of blocked flags + a field cache. */
export function makePather(w, h, terrain) {
  const block = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) block[i] = terrain[i] ? 1 : 0; // bit0 terrain, bit1 structure/resource
  // ver: bumped on every change; bver: bumped only when a tile becomes blocked. With `lazy` set (games), a field
  // survives changes that only open tiles: it stays correct, it just doesn't know the new shortcut yet.
  // cacheMax: fields kept; grace: ticks a field outlives a newly blocked tile (now = the game tick, set by step());
  // fieldBudget: builds allowed per tick (step() refills `budget`). Set `stats` to an object { hit, build, stale,
  // starved } of zeros to count getField outcomes (performance work; off in games).
  // own: the owner seat of the structure on each tile (-1: none, or a resource); views: seat views made so far.
  const big = w * h > BIG;
  return {
    w, h, block, ver: 0, bver: 0, lazy: false, cache: new Map(), budget: 0, terrain, open: new Set(), // open: unfinished fields on `block`
    cacheMax: big ? 160 : 48, grace: big ? 40 : 0, now: 0, fieldBudget: big ? Math.max(4, Math.floor((10 * BIG) / (w * h))) : 10,
    own: new Int8Array(w * h).fill(-1), views: [], kp: '', root: null,
  };
}

/** tile i of seat's view: the pather's value with the seat's own structure cleared (structures never sit on terrain) */
const viewTile = (P, seat, i) => (P.own[i] === seat ? P.block[i] & ~2 : P.block[i]);

/**
 * The grid of `seat`'s workers: the seat's own structures are walkable, everything else blocks as in P. Made on first
 * use and kept in step by setRect. Its fields go into P's cache under the key prefix `<seat>:`.
 */
export function seatView(P, seat) {
  let V = P.views[seat];
  if (V) return V;
  const n = P.w * P.h, block = new Uint8Array(n);
  for (let i = 0; i < n; i++) block[i] = viewTile(P, seat, i);
  V = { w: P.w, h: P.h, block, ver: 0, bver: 0, open: new Set(), terrain: P.terrain, own: P.own, seat, kp: `${seat}:`, root: P };
  P.views[seat] = V;
  return V;
}

export const walkTile = (P, tx, ty) => tx >= 0 && ty >= 0 && tx < P.w && ty < P.h && P.block[ty * P.w + tx] === 0;
export const walkAt = (P, x, y) => walkTile(P, Math.floor(x / TILE), Math.floor(y / TILE));

/** unfinished fields keep the grid they started on (see Field): give them a copy before the grid changes */
function detachOpen(G) {
  if (!G.open.size) return;
  const old = G.block.slice();
  for (const f of G.open) f.blk = old;
  G.open.clear();
}

/**
 * Stamp (on) or clear a structure or resource footprint. `owner`: the structure's seat (-1, the default, for
 * resources and anything that blocks every seat). Seat views follow: the owner's view does not change at all.
 */
export function setRect(P, tx, ty, w, h, on, owner = -1) {
  detachOpen(P);
  for (let y = ty; y < ty + h; y++)
    for (let x = tx; x < tx + w; x++) {
      const i = y * P.w + x;
      if (on && P.block[i] === 0) P.bver++;
      P.block[i] = on ? P.block[i] | 2 : P.block[i] & ~2;
      P.own[i] = on ? owner : -1;
    }
  P.ver++;
  for (const V of P.views) {
    if (!V) continue;
    let changed = false;
    for (let y = ty; y < ty + h; y++)
      for (let x = tx; x < tx + w; x++) {
        const i = y * P.w + x, v = viewTile(P, V.seat, i);
        if (V.block[i] === v) continue;
        if (!changed) { changed = true; detachOpen(V); }
        if (V.block[i] === 0) V.bver++;
        V.block[i] = v;
      }
    if (changed) V.ver++;
  }
}

/** nearest walkable tile to (tx, ty) by a square spiral; returns [tx, ty] or null */
export function nearestWalkable(P, tx, ty, maxR = 12) {
  if (walkTile(P, tx, ty)) return [tx, ty];
  for (let r = 1; r <= maxR; r++) {
    let best = null, bd = INF;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        if (!walkTile(P, tx + dx, ty + dy)) continue;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = [tx + dx, ty + dy]; }
      }
    if (best) return best;
  }
  return null;
}

/**
 * Field towards a goal rect (tiles, inclusive-exclusive x0..x1, y0..y1). If the rect has walkable cells they are the
 * seeds; otherwise the walkable cells around it are. Returns null when the per-tick budget is spent.
 */
export function getField(P, x0, y0, x1, y1) {
  const R = P.root || P; // cache, budget and settings live on the pather (a seat view shares them)
  const key = `${P.kp}${x0},${y0},${x1},${y1}`;
  let f = R.cache.get(key);
  if (f && (f.ver === P.ver || (R.lazy && (f.bver === P.bver || R.now - f.at < R.grace)))) {
    R.cache.delete(key);
    R.cache.set(key, f);
    if (R.stats) R.stats.hit++;
    return f;
  }
  if (R.budget <= 0) { if (R.stats) R.stats[f ? 'stale' : 'starved']++; return f || null; } // stale field is better than none
  R.budget--;
  if (R.stats) R.stats.build++;
  f = buildField(P, x0, y0, x1, y1);
  f.ver = P.ver;
  f.bver = P.bver;
  f.at = R.now;
  R.cache.delete(key);
  R.cache.set(key, f);
  if (R.cache.size > R.cacheMax) R.cache.delete(R.cache.keys().next().value);
  return f;
}

// A field is computed lazily: Dijkstra runs only until the tile a unit asks about is final, and resumes when a unit
// farther away asks. Dial's order settles tiles by distance, so every value read is the exact value of the complete
// field (results don't depend on how far a field got). A started field keeps the grid it began on: setRect gives
// unfinished fields a copy of the old grid before changing it, as if they had been completed at once.
class Field {
  constructor(P, x0, y0, x1, y1) {
    const n = P.w * P.h;
    this.x0 = x0; this.y0 = y0; this.x1 = x1; this.y1 = y1; this.ver = 0;
    this.d = new Int32Array(n).fill(INF);
    this.w = P.w; this.blk = P.block;
    // 15 bucket stacks: costs are 10 and 14, so every pending distance lies within cur..cur + 14
    this.bk = Array.from({ length: 15 }, () => []);
    this.cur = 0; this.b = 0; this.pending = 0; this.done = false; this.P = P;
  }
  /** the complete distance array (finishes the field) */
  get dist() {
    if (!this.done) advance(this, -1);
    return this.d;
  }
}

function buildField(P, x0, y0, x1, y1) {
  const { w, h, block } = P;
  const f = new Field(P, x0, y0, x1, y1);
  const dist = f.d, b0 = f.bk[0];
  const seed = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (block[i] !== 0 || dist[i] === 0) return;
    dist[i] = 0;
    b0.push(i); f.pending++;
  };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) seed(x, y);
  if (f.pending === 0) {
    for (let x = x0 - 1; x <= x1; x++) { seed(x, y0 - 1); seed(x, y1); }
    for (let y = y0; y < y1; y++) { seed(x0 - 1, y); seed(x1, y); }
  }
  if (f.pending === 0) {
    const nw = nearestWalkable(P, Math.floor((x0 + x1) / 2), Math.floor((y0 + y1) / 2), 24);
    if (nw) seed(nw[0], nw[1]);
  }
  if (f.pending === 0) finish(f);
  else P.open.add(f);
  return f;
}

function finish(f) {
  f.done = true; f.bk = null; f.blk = null;
  f.P.open.delete(f);
  f.P = null;
}

/**
 * Run the field's Dijkstra until tile index `target` is final (-1: to the end). At the start of bucket `cur` every
 * tile with a tentative distance up to cur + 9 is final (an improvement would need a tile at most 10 lower, which is
 * already done), and so is every tile with a smaller final distance: all a unit at `target` reads.
 */
function advance(f, target) {
  const dist = f.d, block = f.blk, bk = f.bk, w = f.w;
  const n = dist.length;
  let cur = f.cur, b = f.b, pending = f.pending;
  while (pending > 0) {
    if (target >= 0 && dist[target] <= cur + 9) break;
    const st = bk[b];
    if (st.length > 0) {
      const s10 = bk[b < 5 ? b + 10 : b - 5], s14 = bk[b === 0 ? 14 : b - 1];
      const c10 = cur + 10, c14 = cur + 14;
      while (st.length > 0) {
        const i = st.pop();
        pending--;
        if (dist[i] !== cur) continue; // stale entry
        const x = i % w;
        const L = x > 0 && block[i - 1] === 0, R = x < w - 1 && block[i + 1] === 0;
        const U = i >= w && block[i - w] === 0, D = i < n - w && block[i + w] === 0;
        let j;
        if (R && c10 < dist[j = i + 1]) { dist[j] = c10; s10.push(j); pending++; }
        if (L && c10 < dist[j = i - 1]) { dist[j] = c10; s10.push(j); pending++; }
        if (D && c10 < dist[j = i + w]) { dist[j] = c10; s10.push(j); pending++; }
        if (U && c10 < dist[j = i - w]) { dist[j] = c10; s10.push(j); pending++; }
        // diagonals: no corner cutting (both orthogonal neighbours must be open)
        if (R && D && block[j = i + w + 1] === 0 && c14 < dist[j]) { dist[j] = c14; s14.push(j); pending++; }
        if (L && D && block[j = i + w - 1] === 0 && c14 < dist[j]) { dist[j] = c14; s14.push(j); pending++; }
        if (R && U && block[j = i - w + 1] === 0 && c14 < dist[j]) { dist[j] = c14; s14.push(j); pending++; }
        if (L && U && block[j = i - w - 1] === 0 && c14 < dist[j]) { dist[j] = c14; s14.push(j); pending++; }
      }
    }
    cur++; b = b === 14 ? 0 : b + 1;
  }
  f.cur = cur; f.b = b; f.pending = pending;
  if (pending === 0) finish(f);
}

/** exact field distance at tile (tx, ty), computing the field only as far as needed (INF: unreachable) */
export function fieldDist(f, tx, ty) {
  const i = ty * f.w + tx;
  if (!f.done && !(f.d[i] <= f.cur + 9)) advance(f, i);
  return f.d[i];
}

/** next tile to step to from (tx, ty) along the field (lowest neighbour), or null at a minimum */
export function nextTile(P, f, tx, ty) {
  const { w, h, block } = P;
  const here = fieldDist(f, tx, ty); // its neighbours with smaller distances are final too
  const dist = f.d;
  let best = -1, bd = here;
  for (let k = 0; k < 8; k++) {
    const nx = tx + NB[k][0], ny = ty + NB[k][1];
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    if (k >= 4 && (block[ty * w + nx] !== 0 || block[ny * w + tx] !== 0)) continue;
    const d = dist[ny * w + nx];
    if (d < bd) { bd = d; best = ny * w + nx; }
  }
  return best < 0 ? null : [best % w, Math.floor(best / w)];
}

/**
 * True when a short step from (ax, ay) to (bx, by) (less than a tile per axis) ends on a walkable tile without
 * cutting a corner: a diagonal tile change needs both orthogonal neighbours walkable, as in the flow fields.
 */
export function stepWalkable(P, ax, ay, bx, by) {
  const tx = Math.floor(bx / TILE), ty = Math.floor(by / TILE);
  if (!walkTile(P, tx, ty)) return false;
  const px = Math.floor(ax / TILE), py = Math.floor(ay / TILE);
  if (tx !== px && ty !== py) return walkTile(P, tx, py) && walkTile(P, px, ty);
  return true;
}

/**
 * true when the straight segment between two points crosses only walkable tiles (sampled every 1/4 tile, and no
 * corner cutting between samples, so a line never slips diagonally past a blocked tile)
 */
export function lineWalkable(P, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const n = Math.max(1, Math.floor(Math.max(Math.abs(dx), Math.abs(dy)) / (TILE / 4)));
  let px = ax, py = ay;
  for (let i = 1; i <= n; i++) {
    const x = ax + Math.trunc((dx * i) / n), y = ay + Math.trunc((dy * i) / n);
    if (!stepWalkable(P, px, py, x, y)) return false;
    px = x; py = y;
  }
  return true;
}

/**
 * Steering point for a ground unit at (x, y) following field f: walk up to `look` steps down the field and return
 * the centre of the farthest tile reachable in a straight line. Returns null if the unit's tile is unreachable.
 */
export function steerPoint(P, f, x, y, look = 4) {
  let tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  if (fieldDist(f, tx, ty) >= INF) return null;
  let px = -1, py = -1;
  for (let s = 0; s < look; s++) {
    const n = nextTile(P, f, tx, ty);
    if (!n) break;
    tx = n[0]; ty = n[1];
    const cx = tx * TILE + TILE / 2, cy = ty * TILE + TILE / 2;
    if (s === 0 || lineWalkable(P, x, y, cx, cy)) { px = cx; py = cy; } else break;
  }
  return px < 0 ? null : [px, py];
}
