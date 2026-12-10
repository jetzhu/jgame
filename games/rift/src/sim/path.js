// Flow fields over the tile grid: Dijkstra integration fields (Dial's bucket queue, costs 10/14, no corner cutting),
// shared by every unit with the same goal and cached until the walkability grid changes.
import { TILE } from './math.js';

export const INF = 0x3fffffff;
const CACHE_MAX = 48;
const NB = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [-1, 1, 14], [1, -1, 14], [-1, -1, 14]];

/** Pathing state attached to a game: grid of blocked flags + a field cache. */
export function makePather(w, h, terrain) {
  const block = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) block[i] = terrain[i] ? 1 : 0; // bit0 terrain, bit1 structure/resource
  // ver: bumped on every change; bver: bumped only when a tile becomes blocked. With `lazy` set (games), a field
  // survives changes that only open tiles: it stays correct, it just doesn't know the new shortcut yet.
  return { w, h, block, ver: 0, bver: 0, lazy: false, cache: new Map(), budget: 0, terrain };
}

export const walkTile = (P, tx, ty) => tx >= 0 && ty >= 0 && tx < P.w && ty < P.h && P.block[ty * P.w + tx] === 0;
export const walkAt = (P, x, y) => walkTile(P, Math.floor(x / TILE), Math.floor(y / TILE));

export function setRect(P, tx, ty, w, h, on) {
  for (let y = ty; y < ty + h; y++)
    for (let x = tx; x < tx + w; x++) {
      const i = y * P.w + x;
      if (on && P.block[i] === 0) P.bver++;
      P.block[i] = on ? P.block[i] | 2 : P.block[i] & ~2;
    }
  P.ver++;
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
  const key = `${x0},${y0},${x1},${y1}`;
  let f = P.cache.get(key);
  if (f && (f.ver === P.ver || (P.lazy && f.bver === P.bver))) {
    P.cache.delete(key);
    P.cache.set(key, f);
    return f;
  }
  if (P.budget <= 0) return f || null; // stale field is better than none
  P.budget--;
  f = buildField(P, x0, y0, x1, y1);
  f.ver = P.ver;
  f.bver = P.bver;
  P.cache.delete(key);
  P.cache.set(key, f);
  if (P.cache.size > CACHE_MAX) P.cache.delete(P.cache.keys().next().value);
  return f;
}

function buildField(P, x0, y0, x1, y1) {
  const { w, h, block } = P;
  const n = w * h;
  const dist = new Int32Array(n).fill(INF);
  // Dial's buckets as linked stacks in preallocated typed arrays (each cell is settled once and pushes at most 8)
  if (!P.qCell || P.qCell.length < 9 * n + 16) { P.qCell = new Int32Array(9 * n + 16); P.qNext = new Int32Array(9 * n + 16); }
  const qCell = P.qCell, qNext = P.qNext;
  const head = new Int32Array(15).fill(-1);
  let top = 0, pending = 0;
  const push = (i, d) => {
    const b = d % 15;
    qCell[top] = i; qNext[top] = head[b]; head[b] = top;
    top++; pending++;
  };
  const seed = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (block[i] !== 0 || dist[i] === 0) return;
    dist[i] = 0;
    push(i, 0);
  };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) seed(x, y);
  if (pending === 0) {
    for (let x = x0 - 1; x <= x1; x++) { seed(x, y0 - 1); seed(x, y1); }
    for (let y = y0; y < y1; y++) { seed(x0 - 1, y); seed(x1, y); }
  }
  if (pending === 0) {
    const nw = nearestWalkable(P, Math.floor((x0 + x1) / 2), Math.floor((y0 + y1) / 2), 24);
    if (nw) seed(nw[0], nw[1]);
  }
  let cur = 0;
  while (pending > 0) {
    const b = cur % 15;
    const q = head[b];
    if (q < 0) { cur++; continue; }
    head[b] = qNext[q];
    pending--;
    const i = qCell[q];
    if (dist[i] !== cur) continue; // stale entry
    const x = i % w, y = (i - x) / w;
    const L = x > 0 && block[i - 1] === 0, R = x < w - 1 && block[i + 1] === 0;
    const U = y > 0 && block[i - w] === 0, D = y < h - 1 && block[i + w] === 0;
    const c10 = cur + 10, c14 = cur + 14;
    if (R && c10 < dist[i + 1]) { dist[i + 1] = c10; push(i + 1, c10); }
    if (L && c10 < dist[i - 1]) { dist[i - 1] = c10; push(i - 1, c10); }
    if (D && c10 < dist[i + w]) { dist[i + w] = c10; push(i + w, c10); }
    if (U && c10 < dist[i - w]) { dist[i - w] = c10; push(i - w, c10); }
    // diagonals: no corner cutting (both orthogonal neighbours must be open)
    if (R && D) { const j = i + w + 1; if (block[j] === 0 && c14 < dist[j]) { dist[j] = c14; push(j, c14); } }
    if (L && D) { const j = i + w - 1; if (block[j] === 0 && c14 < dist[j]) { dist[j] = c14; push(j, c14); } }
    if (R && U) { const j = i - w + 1; if (block[j] === 0 && c14 < dist[j]) { dist[j] = c14; push(j, c14); } }
    if (L && U) { const j = i - w - 1; if (block[j] === 0 && c14 < dist[j]) { dist[j] = c14; push(j, c14); } }
  }
  return { dist, x0, y0, x1, y1, ver: 0 };
}

/** next tile to step to from (tx, ty) along the field (lowest neighbour), or null at a minimum */
export function nextTile(P, f, tx, ty) {
  const { w, h, block } = P;
  const here = f.dist[ty * w + tx];
  let best = -1, bd = here;
  for (let k = 0; k < 8; k++) {
    const nx = tx + NB[k][0], ny = ty + NB[k][1];
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    if (k >= 4 && (block[ty * w + nx] !== 0 || block[ny * w + tx] !== 0)) continue;
    const d = f.dist[ny * w + nx];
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
  if (f.dist[ty * P.w + tx] >= INF) return null;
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
