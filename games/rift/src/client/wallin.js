// Wall-in checks (client only, never in the simulation): floods over the pathing grid of the simulation (game.P).
// Pure apart from reading the grid, so Node tests run it on real maps (test/wallin.test.js).
//
// Reachability is a 4-neighbour flood over walkable tiles. Ground units move between 8 neighbours without cutting
// corners (path.js), so a diagonal step needs both orthogonal tiles free and the two connectivities agree.
// Both checks flood the pather's grid, where every structure blocks: they speak for the army. Workers walk through
// their own structures (path.js seatView) and always get out, so neither check counts them.
//
//   const W = createWallCheck()
//   W.blocksExit(game, seat, type, tx, ty) -> boolean
//     Would a structure of `type` at (tx, ty) cut the seat's main base off from the rest of the map? The main base is
//     the seat's hub nearest its start; the flood starts from the walkable tiles around that hub. The rest of the map
//     is every other start location and the map centre (each as the walkable tile nearest to it). It cuts the base
//     off when the flood reaches at least one of them without the structure and none with it. A base that is
//     already walled in, or a structure that only closes one of several ways out, gives false.
//     The flood without the structure is cached per grid version (P.ver), so moving the ghost costs one flood.
//   W.walledIn(game, seat, ids, x, y) -> boolean
//     Are some of the units `ids` (the seat's own non-worker ground units) unable to reach the point (x, y) only
//     because the seat's own structures block every way out? Two floods from the target: on the grid as it is, and
//     with the seat's own structures removed.
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { nearestWalkable } from '../sim/path.js';

/** flood from `seeds` (tile indices) over tiles where blk[i] === 0 and not inside rect; marks reached tiles with `stamp` */
function flood(w, h, blk, seeds, mark, stamp, queue, rect) {
  let head = 0, tail = 0;
  const inRect = (x, y) => !!rect && x >= rect[0] && y >= rect[1] && x < rect[0] + rect[2] && y < rect[1] + rect[3];
  for (const i of seeds) {
    if (blk[i] !== 0 || mark[i] === stamp || inRect(i % w, (i / w) | 0)) continue;
    mark[i] = stamp;
    queue[tail++] = i;
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w, y = (i - x) / w;
    if (x > 0) push(i - 1, x - 1, y);
    if (x < w - 1) push(i + 1, x + 1, y);
    if (y > 0) push(i - w, x, y - 1);
    if (y < h - 1) push(i + w, x, y + 1);
  }
  return tail;
  function push(j, x, y) {
    if (blk[j] !== 0 || mark[j] === stamp) return;
    if (rect && x >= rect[0] && y >= rect[1] && x < rect[0] + rect[2] && y < rect[1] + rect[3]) return;
    mark[j] = stamp;
    queue[tail++] = j;
  }
}

export function createWallCheck() {
  let mark = null, queue = null, stamp = 0, size = 0;
  let base = null; // { key, seeds, targets }: what the flood without the ghost found
  const buffers = (n) => {
    if (n !== size) { size = n; mark = new Uint32Array(n); queue = new Int32Array(n); stamp = 0; }
    if (++stamp >= 0xffffffff) { mark.fill(0); stamp = 1; }
    return stamp;
  };

  function mainHub(game, seat) {
    const pl = game.players[seat];
    let best = null, bd = Infinity;
    for (const e of game.ents) {
      if (e.dead || e.owner !== seat || !TYPES[e.t].tags.includes('hub')) continue;
      const d = (e.x - pl.startX) ** 2 + (e.y - pl.startY) ** 2;
      if (d < bd || (d === bd && e.id < best.id)) { bd = d; best = e; }
    }
    return best;
  }

  function prepare(game, seat) {
    const P = game.P;
    const hub = mainHub(game, seat);
    if (!hub) return null;
    const key = `${P.ver}:${seat}:${hub.id}:${P.w}`;
    if (base && base.key === key) return base;
    const s = buffers(P.w * P.h);
    const [hw, hh] = TYPES[hub.t].size;
    const seeds = [];
    for (let y = hub.ty - 1; y <= hub.ty + hh; y++)
      for (let x = hub.tx - 1; x <= hub.tx + hw; x++) {
        if (x !== hub.tx - 1 && x !== hub.tx + hw && y !== hub.ty - 1 && y !== hub.ty + hh) continue;
        if (x < 0 || y < 0 || x >= P.w || y >= P.h || P.block[y * P.w + x]) continue;
        seeds.push(y * P.w + x);
      }
    if (!seeds.length) { base = { key, seeds, targets: [] }; return base; }
    flood(P.w, P.h, P.block, seeds, mark, s, queue, null);
    // the rest of the map: other starts and the centre, those the base reaches today
    const pl = game.players[seat];
    const pts = game.map.starts.map((p) => [p.x, p.y]).filter(([x, y]) => (x * TILE - pl.startX) ** 2 + (y * TILE - pl.startY) ** 2 > (6 * TILE) ** 2);
    pts.push([game.map.w >> 1, game.map.h >> 1]);
    const targets = [];
    for (const [x, y] of pts) {
      const n = nearestWalkable(P, x, y, 8);
      if (n && mark[n[1] * P.w + n[0]] === s) targets.push(n[1] * P.w + n[0]);
    }
    base = { key, seeds, targets };
    return base;
  }

  return {
    blocksExit(game, seat, type, tx, ty) {
      const T = TYPES[type];
      if (!T || !T.size || T.tags.includes('extractor') || seat < 0) return false; // extractors sit on vents (already blocked)
      const b = prepare(game, seat);
      if (!b || !b.targets.length) return false;
      const P = game.P;
      const rect = [tx, ty, T.size[0], T.size[1]];
      const seeds = b.seeds, targets = b.targets;
      const s = buffers(P.w * P.h);
      flood(P.w, P.h, P.block, seeds, mark, s, queue, rect);
      return !targets.some((i) => mark[i] === s);
    },

    walledIn(game, seat, ids, x, y) {
      const P = game.P;
      const us = [];
      for (const id of ids || []) {
        const e = game.byId.get(id);
        if (!e || e.dead || e.owner !== seat || !e.orders || TYPES[e.t].air || TYPES[e.t].tags.includes('worker')) continue;
        const ux = Math.floor(e.x / TILE), uy = Math.floor(e.y / TILE);
        if (ux < 0 || uy < 0 || ux >= P.w || uy >= P.h || P.block[uy * P.w + ux]) continue;
        us.push(uy * P.w + ux);
      }
      if (!us.length) return false;
      const t = nearestWalkable(P, Math.floor(x / TILE), Math.floor(y / TILE), 3);
      if (!t) return false;
      const ti = t[1] * P.w + t[0];
      let s = buffers(P.w * P.h);
      flood(P.w, P.h, P.block, [ti], mark, s, queue, null);
      const stuck = us.filter((i) => mark[i] !== s);
      if (!stuck.length) return false;
      // the same flood with the seat's own structures gone (extractors stand on vents, which block anyway)
      const open = P.block.slice();
      for (const e of game.ents) {
        if (e.dead || e.owner !== seat || !e.queue || TYPES[e.t].tags.includes('extractor')) continue;
        const [w, h] = TYPES[e.t].size;
        for (let yy = e.ty; yy < e.ty + h; yy++) for (let xx = e.tx; xx < e.tx + w; xx++) open[yy * P.w + xx] &= ~2;
      }
      // structures never overlap terrain or resources, so clearing bit 1 there is exactly "this structure gone"
      s = buffers(P.w * P.h);
      flood(P.w, P.h, open, [ti], mark, s, queue, null);
      return stuck.some((i) => mark[i] === s);
    },
  };
}
