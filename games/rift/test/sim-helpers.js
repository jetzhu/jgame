// Shared helpers for the simulation unit tests (not a test file itself).
import { createGame, step, _test, TYPES } from '../src/sim/game.js';
import { walkTile } from '../src/sim/path.js';
import { TILE } from '../src/sim/math.js';

export const HALFT = TILE / 2;

/** New game. factions: one per seat; teams default to the seat index. */
export function newGame({ map = 'duel', factions = ['forge', 'forge'], teams = null, seed = 1, ai = null } = {}) {
  return createGame({
    seed,
    map,
    players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: teams ? teams[i] : i, ai: ai ? ai[i] : null })),
  });
}

export function run(game, n, until = null) {
  for (let i = 0; i < n; i++) {
    step(game);
    if (until && until(game)) return i + 1;
  }
  return n;
}

/** Spawn a unit at tile (tx, ty) (+ sub-tile offset). Bypasses every rule check. */
export function unit(game, type, owner, tx, ty, ox = 0, oy = 0) {
  const e = _test.spawnUnit(game, type, owner, tx * TILE + HALFT + ox, ty * TILE + HALFT + oy);
  _test.recount(game);
  return e;
}

export function building(game, type, owner, tx, ty, done = true) {
  const e = _test.spawnBuilding(game, type, owner, tx, ty, done);
  _test.recount(game);
  return e;
}

export const ofType = (game, t, owner) => game.ents.filter((e) => !e.dead && e.t === t && (owner === undefined || e.owner === owner));
export const units = (game, owner) => game.ents.filter((e) => !e.dead && e.owner === owner && e.orders);
export const hub = (game, seat) => game.ents.find((e) => !e.dead && e.owner === seat && TYPES[e.t].tags.includes('hub'));

/** Kill every unit of a seat (keeps structures), so they don't interfere with a test. */
export function clearUnits(game, seat) {
  for (const e of game.ents) if (!e.dead && e.owner === seat && e.orders) _test.kill(game, e, -1);
  game.ents = game.ents.filter((e) => !e.dead);
  for (const [id, e] of game.byId) if (e.dead) game.byId.delete(id);
  _test.recount(game);
}

/**
 * Top-left tile of an open w x h block of walkable tiles at least `far` tiles from every player start and resource.
 */
export function arena(game, w = 14, h = 14, far = 20) {
  const P = game.P, map = game.map;
  const res = game.ents.filter((e) => e.owner < 0);
  for (let ty = 2; ty + h < map.h - 2; ty++)
    for (let tx = 2; tx + w < map.w - 2; tx++) {
      const cx = tx + w / 2, cy = ty + h / 2;
      if (map.starts.some((s) => Math.abs(s.x - cx) < far + w / 2 && Math.abs(s.y - cy) < far + h / 2)) continue;
      if (res.some((r) => Math.abs(r.tx - cx) < w / 2 + 4 && Math.abs(r.ty - cy) < h / 2 + 4)) continue;
      let ok = true;
      for (let y = ty - 1; y <= ty + h && ok; y++) for (let x = tx - 1; x <= tx + w && ok; x++) if (!walkTile(P, x, y)) ok = false;
      if (ok) return { tx, ty };
    }
  throw new Error('no arena');
}

/** Events of kind k seen while stepping n ticks. */
export function collect(game, n, k) {
  const out = [];
  for (let i = 0; i < n; i++) {
    step(game);
    for (const ev of game.events) if (ev.k === k) out.push({ ...ev, tick: game.tick });
  }
  return out;
}

/** Deep snapshot of the mutable state (for "command did not change anything" checks). */
export function snapshot(game) {
  const seen = new WeakSet();
  const walk = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (ArrayBuffer.isView(v)) return Array.from(v);
    if (seen.has(v)) return '[cycle]';
    seen.add(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v instanceof Map) return [...v.keys()];
    const o = {};
    for (const k of Object.keys(v)) o[k] = walk(v[k]);
    return o;
  };
  return JSON.stringify({ tick: game.tick, rng: game.rng, players: walk(game.players), ents: walk(game.ents), nextId: game.nextId, gid: game.gid, over: game.over, winner: game.winner, ver: game.P.ver });
}
