// Rift Command simulation: pure and deterministic. Integers only; entities iterated in id order.
// API: createGame(setup), applyCommand(game, seat, cmd), step(game), hashGame(game). See docs/DESIGN.md.
import { TILE, TPS, isqrt, dist2, hmix, makeRng, rint, clamp, scaleTo, sec, tiles } from './math.js';
import { TYPES, FACTIONS, UPGRADES, RESOURCE, MAX_SUPPLY, QUEUE_MAX, SHIELD_DELAY, SHIELD_RATE, START_ORE, START_WORKERS, COLORS, SALVAGE_TIME, SALVAGE_PCT, PULSE, hasTech } from './data.js';
import { getMap } from './maps.js';
import { makePather, seatView, walkTile, walkAt, stepWalkable, setRect, nearestWalkable, getField, fieldDist, steerPoint, lineWalkable, INF } from './path.js';
import { think as aiThink, newAi, AI_PERIOD } from './ai.js';

export const CELL = 4 * TILE; // spatial hash cell (ai.js reads the hash too)
const ACQUIRE_EVERY = 4;
const HALF = TILE / 2;
const ORDER_MAX = 16;
const SHIELD_EVERY = Math.max(1, Math.floor(TPS / SHIELD_RATE)); // ticks per shield point (units; buildings get 2)

// ---------------------------------------------------------------- creation

export function createGame(setup) {
  const map = getMap(setup.map);
  const seats = setup.players.length;
  const kits = scenarioKits(setup, seats); // campaign seat kits (docs/CAMPAIGN.md 5.1); all null without a scenario
  const game = {
    tick: 0,
    seed: setup.seed | 0,
    map,
    rng: makeRng(setup.seed | 0),
    players: setup.players.map((p, i) => ({
      seat: i,
      name: String(p.name || `Player ${i + 1}`).slice(0, 24),
      faction: FACTIONS[p.faction] ? p.faction : 'forge',
      team: Number.isInteger(p.team) ? p.team : i,
      color: p.color || COLORS[i % COLORS.length],
      ai: p.ai ? newAi(p.ai, setup.seed, i, kits[i] ? kits[i].aiTune : null) : null,
      ore: START_ORE, flux: 0, supply: 0, supplyCap: 0,
      up: { w: 0, a: 0 }, busy: {}, have: {}, alive: true, attackedAt: -1000, autoW: 0,
      // Rift Pulse: the reveal shows while tick < pulseUntil; the next cast at pulseReady; pulseHub: the last caster hub
      pulseUntil: 0, pulseReady: 0, pulseHub: 0,
      stats: { unitsBuilt: 0, unitsLost: 0, structuresBuilt: 0, structuresLost: 0, kills: 0, ore: 0, flux: 0 },
    })),
    ents: [],
    byId: new Map(),
    nextId: 1,
    gid: 0,
    events: [],
    over: false,
    winner: -1,
    scenarioSkipped: 0, // scenario entries that could not be applied (tests assert 0 for every campaign kit)
    noPulse: isObj(setup.scenario) && setup.scenario.noPulse === true, // the tutorial turns Rift Pulse off (2.2.2)
    P: makePather(map.w, map.h, map.tiles),
  };
  game.P.lazy = true; // fields survive grid changes that only open tiles (see path.js)
  game.api = makeApi(game);
  // resources
  for (const base of map.bases) {
    for (const o of base.ore) spawnRes(game, 'ore', o.x, o.y, o.amount);
    for (const v of base.vents) spawnRes(game, 'vent', v.x, v.y, v.amount);
  }
  // start bases
  const order = kitStarts(kits, map.starts.length) || startOrder(map.starts.length, seats);
  for (let i = 0; i < seats; i++) {
    const s = map.starts[order[i]];
    const pl = game.players[i];
    const f = FACTIONS[pl.faction];
    const hub = spawnBuilding(game, f.hub, i, s.x - 2, s.y - 2, true);
    hub.free = true; // not paid for: salvage refunds nothing
    pl.startX = hub.x; pl.startY = hub.y;
    // workers in front of the hub (towards the map centre)
    const cx = (map.w * TILE) / 2, cy = (map.h * TILE) / 2;
    // 4.2 tiles keeps the whole 4x2 block of workers outside the 4x4 hub, also on the diagonal
    const [fx, fy] = scaleTo(cx - hub.x, cy - hub.y, tiles(4.2));
    const nWorkers = kits[i] ? kitInt(kits[i].workers, 0, 16, START_WORKERS) : START_WORKERS;
    const gather = !(kits[i] && kits[i].gather === false);
    for (let k = 0; k < nWorkers; k++) {
      const ox = ((k % 4) - 1.5) * 0.7 * TILE, oy = (Math.floor(k / 4) - 0.5) * 0.7 * TILE;
      let wx = hub.x + fx + Math.trunc(ox), wy = hub.y + fy + Math.trunc(oy);
      if (!walkAt(game.P, wx, wy)) {
        const n = nearestWalkable(game.P, Math.floor(wx / TILE), Math.floor(wy / TILE), 8);
        if (n) { wx = n[0] * TILE + HALF; wy = n[1] * TILE + HALF; }
      }
      const w = spawnUnit(game, f.worker, i, wx, wy);
      if (gather) autoGather(game, w);
    }
  }
  for (let i = 0; i < seats; i++) if (kits[i]) applyKit(game, i, kits[i]);
  recount(game);
  return game;
}

// ---------------------------------------------------------------- campaign scenario (docs/CAMPAIGN.md 5.1, 5.2)
// Applied once, here. Plain data only; malformed entries are skipped (counted in game.scenarioSkipped), never thrown.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** a number clamped to [lo, hi] and truncated to an integer; `def` for anything that is not a finite number */
const kitInt = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) ? clamp(Math.trunc(v), lo, hi) || 0 : def); // || 0: no -0
const PRE_MAX = 32, UNITS_MAX = 16, AUTO_MAX = 40;

function scenarioKits(setup, seats) {
  const sc = setup.scenario;
  const list = isObj(sc) && Array.isArray(sc.seats) ? sc.seats : [];
  const kits = [];
  for (let i = 0; i < seats; i++) kits.push(isObj(list[i]) ? list[i] : null);
  return kits;
}

/** start slots from the kits: all present, in range and distinct, or null (then startOrder() applies to every seat) */
function kitStarts(kits, n) {
  if (!kits.length) return null;
  const used = new Set();
  for (const k of kits) {
    if (!k || !Number.isInteger(k.start) || k.start < 0 || k.start >= n || used.has(k.start)) return null;
    used.add(k.start);
  }
  return kits.map((k) => k.start);
}

function applyKit(game, seat, kit) {
  const pl = game.players[seat];
  const fac = pl.faction;
  pl.ore = kitInt(kit.ore, 0, 99999, START_ORE);
  pl.flux = kitInt(kit.flux, 0, 99999, 0);
  pl.autoW = kitInt(kit.autoWorkers, 0, AUTO_MAX, 0); // campaign Easy (CAMPAIGN.md 4.18): automatic workers up to this count
  if (isObj(kit.up)) {
    pl.up.w = kitInt(kit.up.w, 0, 2, 0);
    pl.up.a = kitInt(kit.up.a, 0, 2, 0);
  }
  const hub = game.ents.find((e) => !e.dead && e.owner === seat && TYPES[e.t].tags.includes('hub'));
  if (!hub) return;
  const hx = Math.floor(hub.x / TILE), hy = Math.floor(hub.y / TILE);
  const [frx, fry] = scaleTo((game.map.w * TILE) / 2 - hub.x, (game.map.h * TILE) / 2 - hub.y, tiles(7));
  const fx = Math.floor((hub.x + frx) / TILE), fy = Math.floor((hub.y + fry) / TILE);
  if (Array.isArray(kit.pre)) {
    if (kit.pre.length > PRE_MAX) game.scenarioSkipped += kit.pre.length - PRE_MAX;
    for (const entry of kit.pre.slice(0, PRE_MAX)) if (!preBuild(game, seat, fac, hub, hx, hy, fx, fy, entry)) game.scenarioSkipped++;
  }
  if (Array.isArray(kit.units)) {
    if (kit.units.length > UNITS_MAX) game.scenarioSkipped += kit.units.length - UNITS_MAX;
    let supply = 0;
    for (const e of game.ents) if (!e.dead && e.owner === seat && e.orders) supply += TYPES[e.t].supply;
    let k = 0;
    for (const entry of kit.units.slice(0, UNITS_MAX)) {
      const T = Array.isArray(entry) && typeof entry[0] === 'string' ? TYPES[entry[0]] : null;
      if (!T || T.kind !== 'unit' || T.faction !== fac || typeof entry[1] !== 'number' || !Number.isFinite(entry[1])) { game.scenarioSkipped++; continue; }
      const n = kitInt(entry[1], 1, 32, 1);
      const hold = entry[2] === 'hold';
      for (let j = 0; j < n; j++) {
        if (supply + T.supply > MAX_SUPPLY) { game.scenarioSkipped++; continue; }
        const x = hub.x + frx + ((k % 6) - 3) * 200 + 100, y = hub.y + fry + (Math.floor(k / 6) - 1) * 200;
        const u = placeUnit(game, T.id, seat, x, y);
        if (!u) { game.scenarioSkipped++; continue; }
        k++;
        supply += T.supply;
        if (hold) u.orders.push({ k: 'hold' });
      }
    }
  }
}

/** one `pre` entry: a finished structure, placed by the rules of 5.2. Returns false when skipped. */
function preBuild(game, seat, fac, hub, hx, hy, fx, fy, entry) {
  const explicit = Array.isArray(entry);
  const type = explicit ? entry[0] : entry;
  const T = typeof type === 'string' && Object.prototype.hasOwnProperty.call(TYPES, type) ? TYPES[type] : null;
  if (!T || T.kind !== 'building' || T.faction !== fac || T.tags.includes('hub')) return false; // no second hub in the first release
  let at = null;
  if (explicit) {
    if (canPlace(game, seat, type, entry[1], entry[2])) at = [entry[1], entry[2]];
  } else if (T.tags.includes('extractor')) {
    let best = null, bd = tiles(12) * tiles(12) + 1;
    for (const v of game.ents) {
      if (v.dead || v.t !== 'vent' || v.link || v.amount <= 0) continue;
      const d = dist2(v.x, v.y, hub.x, hub.y);
      if (d < bd) { bd = d; best = v; } // ents are in id order: ties keep the lowest id
    }
    if (best) at = [best.tx, best.ty];
  } else if (T.tags.includes('tower')) {
    at = findPlacement(game, seat, type, fx, fy, 18, 1);
  } else {
    at = findPlacement(game, seat, type, hx, hy, 18, 1);
  }
  if (!at) return false;
  spawnBuilding(game, type, seat, at[0], at[1], true).free = true; // a kit structure: salvage refunds nothing
  return true;
}

/** a unit at sub-tile point (x, y) clamped into the map; a ground unit on a blocked point moves to the nearest walkable tile */
function placeUnit(game, t, owner, x, y) {
  const W = game.map.w * TILE, H = game.map.h * TILE;
  x = clamp(x, TILE + HALF, W - TILE - HALF); y = clamp(y, TILE + HALF, H - TILE - HALF);
  if (!TYPES[t].air && !walkAt(game.P, x, y)) {
    const n = nearestWalkable(game.P, Math.floor(x / TILE), Math.floor(y / TILE), 10);
    if (!n) return null;
    x = n[0] * TILE + HALF; y = n[1] * TILE + HALF;
  }
  return spawnUnit(game, t, owner, x, y);
}

// 8-start maps (sym 8) list starts clockwise, start i + 4 opposite start i, and starts 2i, 2i + 1 are the neighbours
// that share a valley, plateau or sector. Fewer seats spread out: one seat per pair first (2: opposite, 4: one per
// quarter), then whole pairs, so every seat's nearest rival is equally far wherever the map allows it.
const ORDER8 = { 2: [0, 4], 3: [0, 2, 4], 4: [0, 2, 4, 6], 5: [0, 2, 4, 5, 6], 6: [0, 1, 2, 3, 4, 5] };

/** start slot of each seat when no campaign kit picks them (exported for tests) */
export function startOrder(n, seats) {
  if (n === 4 && seats === 2) return [0, 2];
  if (n === 4 && seats === 3) return [0, 1, 2];
  if (n === 8 && ORDER8[seats]) return ORDER8[seats];
  return Array.from({ length: n }, (_, i) => i);
}

function baseEnt(game, t, owner, x, y) {
  const T = TYPES[t];
  const e = {
    id: game.nextId++, t, owner, x, y, px: x, py: y,
    hp: T.hp || 1, sh: T.shields || 0, dead: false,
    // structures/resources
    tx: 0, ty: 0, done: true, prog: 0, queue: null, qprog: 0, rally: null, res: null, amount: 0, occ: 0, link: 0,
    // units
    orders: null, cd: 0, target: 0, carry: 0, carryKind: 0, lastHit: -1000, gid: 0, arrived: false, stuck: 0,
    inside: false, anchorX: x, anchorY: y, lastNode: 0, timer: 0, dropId: 0, contact: false, consumed: false, cancelled: false,
    // salvage: ticks left (0 = not salvaging); free: placed by the game (start hub, campaign kit), so it refunds nothing
    salv: 0, free: false,
  };
  game.ents.push(e);
  game.byId.set(e.id, e);
  return e;
}

function spawnRes(game, t, tx, ty, amount) {
  const [w, h] = TYPES[t].size;
  const e = baseEnt(game, t, -1, tx * TILE + (w * TILE) / 2, ty * TILE + (h * TILE) / 2);
  e.tx = tx; e.ty = ty; e.amount = amount;
  setRect(game.P, tx, ty, w, h, true);
  return e;
}

function spawnBuilding(game, t, owner, tx, ty, done) {
  const T = TYPES[t];
  const [w, h] = T.size;
  const e = baseEnt(game, t, owner, tx * TILE + (w * TILE) / 2, ty * TILE + (h * TILE) / 2);
  e.tx = tx; e.ty = ty;
  e.queue = [];
  e.done = done;
  if (!done) { e.hp = Math.max(1, Math.floor(T.hp / 10)); e.sh = 0; e.prog = 0; }
  if (T.tags.includes('extractor')) {
    const vent = game.ents.find((v) => v.t === 'vent' && !v.dead && v.tx === tx && v.ty === ty);
    if (vent) { e.link = vent.id; vent.link = e.id; }
  } else {
    setRect(game.P, tx, ty, w, h, true, owner);
    stepOutWorkers(game, e);
  }
  if (done) onBuilt(game, e, true);
  else game.players[owner].stats.structuresBuilt++;
  return e;
}

/**
 * The owner's workers standing on a new structure's footprint step out to the nearest tile walkable for everyone, as
 * other units do (updateUnit) when a structure is placed on them; afterwards they may walk back in (seatView).
 */
function stepOutWorkers(game, b) {
  const [w, h] = TYPES[b.t].size;
  for (const e of game.ents) {
    if (e.dead || !e.orders || e.owner !== b.owner || e.inside || !WORKER.has(e.t)) continue;
    const ex = Math.floor(e.x / TILE), ey = Math.floor(e.y / TILE);
    if (ex < b.tx || ey < b.ty || ex >= b.tx + w || ey >= b.ty + h) continue;
    const n = nearestWalkable(game.P, ex, ey, 8);
    if (n) { e.x = n[0] * TILE + HALF; e.y = n[1] * TILE + HALF; }
  }
}

function spawnUnit(game, t, owner, x, y) {
  const e = baseEnt(game, t, owner, x, y);
  e.orders = [];
  return e;
}

// ---------------------------------------------------------------- queries

export const entity = (game, id) => {
  const e = game.byId.get(id);
  return e && !e.dead ? e : null;
};
export const typeOf = (e) => TYPES[e.t];
export const isUnit = (e) => TYPES[e.t].kind === 'unit';
export const isBuilding = (e) => TYPES[e.t].kind === 'building';
export const isResource = (e) => TYPES[e.t].kind === 'resource';
export const enemies = (game, a, b) => a >= 0 && b >= 0 && game.players[a].team !== game.players[b].team;

/** distance from point to entity edge (sub-tiles) */
export function edgeDist(e, x, y) {
  const T = TYPES[e.t];
  if (T.size) {
    const hw = (T.size[0] * TILE) / 2, hh = (T.size[1] * TILE) / 2;
    const dx = Math.max(Math.abs(x - e.x) - hw, 0), dy = Math.max(Math.abs(y - e.y) - hh, 0);
    return isqrt(dx * dx + dy * dy);
  }
  return Math.max(0, isqrt(dist2(x, y, e.x, e.y)) - T.radius);
}

/** gap between the edges of unit a and entity b */
export const gap = (a, b) => Math.max(0, edgeDist(b, a.x, a.y) - (TYPES[a.t].radius || 0));

export function canPlace(game, seat, type, tx, ty) {
  const T = TYPES[type];
  if (!T || T.kind !== 'building') return false;
  if (!Number.isInteger(tx) || !Number.isInteger(ty)) return false;
  const [w, h] = T.size;
  const P = game.P;
  if (tx < 1 || ty < 1 || tx + w > P.w - 1 || ty + h > P.h - 1) return false;
  if (T.tags.includes('extractor')) {
    const v = game.ents.find((v) => v.t === 'vent' && !v.dead && v.tx === tx && v.ty === ty);
    return !!v && !v.link && v.amount > 0;
  }
  for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) if (!walkTile(P, x, y)) return false;
  if (T.tags.includes('hub')) {
    for (const r of game.ents) {
      if (r.dead || TYPES[r.t].kind !== 'resource') continue;
      const [rw, rh] = TYPES[r.t].size;
      if (r.tx + rw > tx - 3 && r.tx < tx + w + 3 && r.ty + rh > ty - 3 && r.ty < ty + h + 3) return false;
    }
  }
  // no enemy units standing in the footprint
  let blocked = false;
  const scan = (e) => {
    if (blocked || e.dead || !e.orders || TYPES[e.t].air || e.owner === seat) return;
    const ex = Math.floor(e.x / TILE), ey = Math.floor(e.y / TILE);
    if (ex >= tx && ex < tx + w && ey >= ty && ey < ty + h) blocked = true;
  };
  if (game.hash) forNear(game, (tx + w / 2) * TILE, (ty + h / 2) * TILE, Math.max(w, h) * TILE, scan);
  else for (const e of game.ents) scan(e);
  return !blocked;
}

export function canTrain(game, seat, b, type) {
  const T = TYPES[type];
  const pl = game.players[seat];
  if (!T || !b || b.owner !== seat || !b.done || !TYPES[b.t].trains.includes(type)) return { ok: false, why: 'Cannot train that here' };
  if (b.salv) return { ok: false, why: `${FACTIONS[pl.faction].salvage} in progress` };
  if (b.queue.length >= QUEUE_MAX) return { ok: false, why: 'Queue is full' };
  if (!hasTech(game, seat, T.req)) return { ok: false, why: `Requires ${T.req.map((r) => TYPES[r].name).join(', ')}` };
  if (pl.ore < T.cost.ore) return { ok: false, why: 'Not enough ore' };
  if (pl.flux < T.cost.flux) return { ok: false, why: 'Not enough flux' };
  if (pl.supply + T.supply > pl.supplyCap) return { ok: false, why: pl.supplyCap >= MAX_SUPPLY ? 'Supply limit reached' : 'Not enough supply: build more' };
  return { ok: true };
}

export function canResearch(game, seat, b, up) {
  const U = UPGRADES[up];
  const pl = game.players[seat];
  if (!U || !b || b.owner !== seat || !b.done || !TYPES[b.t].research) return { ok: false, why: 'Cannot research here' };
  if (b.salv) return { ok: false, why: `${FACTIONS[pl.faction].salvage} in progress` };
  if (b.res) return { ok: false, why: 'Already researching' };
  if (pl.up[U.key] >= U.level) return { ok: false, why: 'Already researched' };
  if (pl.up[U.key] !== U.level - 1) return { ok: false, why: `Requires ${U.key === 'w' ? 'Weapons' : 'Armor'} ${U.level - 1}` };
  if (pl.busy[up]) return { ok: false, why: 'Already researching' };
  if (pl.ore < U.cost.ore) return { ok: false, why: 'Not enough ore' };
  if (pl.flux < U.cost.flux) return { ok: false, why: 'Not enough flux' };
  return { ok: true };
}

/** Find a valid placement for `type` near tile (cx, cy), spiralling out. Deterministic. */
export function findPlacement(game, seat, type, cx, cy, maxR = 14, pad = 1) {
  const T = TYPES[type];
  const [w, h] = T.size;
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx - (w >> 1), ty = cy + dy - (h >> 1);
        if (!canPlace(game, seat, type, tx, ty)) continue;
        if (pad > 0 && !padFree(game, tx - pad, ty - pad, w + 2 * pad, h + 2 * pad)) continue;
        return [tx, ty];
      }
  }
  return null;
}
function padFree(game, tx, ty, w, h) {
  const P = game.P;
  for (let y = ty; y < ty + h; y++)
    for (let x = tx; x < tx + w; x++) {
      if (x < 0 || y < 0 || x >= P.w || y >= P.h) return false;
      if (P.block[y * P.w + x] & 2) return false;
    }
  return true;
}

// ---------------------------------------------------------------- commands

const isId = (v) => Number.isInteger(v) && v > 0;
const ownUnits = (game, seat, ids) => {
  if (!Array.isArray(ids)) return [];
  const out = [];
  for (const id of ids.slice(0, 255)) {
    const e = isId(id) ? entity(game, id) : null;
    if (e && e.owner === seat && e.orders) out.push(e);
  }
  return out;
};
const ownBuildings = (game, seat, ids) => {
  const list = Array.isArray(ids) ? ids : [ids];
  const out = [];
  for (const id of list.slice(0, 255)) {
    const e = isId(id) ? entity(game, id) : null;
    if (e && e.owner === seat && e.queue) out.push(e);
  }
  return out;
};
const pt = (game, v, hiTiles) => (Number.isInteger(v) ? clamp(v, HALF, hiTiles * TILE - HALF) : null);

function giveOrder(e, o, queue) {
  if (!queue) {
    releaseOrders(e);
    e.orders.length = 0;
    e.target = 0;
  }
  if (e.orders.length < ORDER_MAX) e.orders.push(o);
}
function releaseOrders(e) {
  if (e.inside) e.inside = false; // popped out by the extractor logic next tick
}

/** Apply a command from `seat` (-1 = system). Never throws on bad input. */
export function applyCommand(game, seat, cmd) {
  try {
    applyCommandUnsafe(game, seat, cmd);
  } catch {
    // malformed command: ignored (the simulation must stay in lockstep)
  }
}

function applyCommandUnsafe(game, seat, c) {
  if (!c || typeof c !== 'object' || game.over) return;
  if (seat === -1) {
    if (c.t === 'ai' && Number.isInteger(c.seat) && game.players[c.seat] && !game.players[c.seat].ai) {
      game.players[c.seat].ai = newAi(c.level || 'normal', game.seed, c.seat);
      // hold: the seat's owner lost the connection and may come back (rooms.js), so the computer only covers it
      game.events.push({ k: 'aiTakeover', owner: c.seat, hold: c.hold === true });
    } else if (c.t === 'human' && Number.isInteger(c.seat) && game.players[c.seat] && game.players[c.seat].ai) {
      // the owner of a covered seat is back: the computer lets go (its units keep their current orders)
      game.players[c.seat].ai = null;
      game.events.push({ k: 'aiRelease', owner: c.seat });
    } else if (c.t === 'spawn') systemSpawn(game, c);
    else if (c.t === 'grant') systemGrant(game, c);
    return;
  }
  if (!Number.isInteger(seat)) return; // e.g. '0' would find players['0'] but own nothing (owner ids are numbers)
  const pl = game.players[seat];
  if (!pl || !pl.alive) return;
  const q = c.q === true;
  const W = game.map.w, H = game.map.h;
  // a vent covered by an extractor: the click meant the extractor (same footprint)
  if (isId(c.target)) {
    const v = entity(game, c.target);
    const ex = v && v.t === 'vent' && v.link ? entity(game, v.link) : null;
    if (ex && !ex.dead) c = { ...c, target: ex.id };
  }
  switch (c.t) {
    case 'move':
    case 'attack': {
      const us = ownUnits(game, seat, c.ids);
      if (!us.length) return;
      const tgt = isId(c.target) ? entity(game, c.target) : null;
      if (c.t === 'attack' && tgt) {
        if (!enemies(game, seat, tgt.owner)) return; // no attacking own or allied units
        for (const e of us) if (TYPES[e.t].weapon && canHit(e, tgt)) giveOrder(e, { k: 'attack', target: tgt.id }, q);
        return;
      }
      const x = pt(game, c.x, W), y = pt(game, c.y, H);
      if (x === null || y === null) return;
      const gid = ++game.gid;
      const n = us.length;
      for (const e of us) giveOrder(e, { k: c.t === 'move' ? 'move' : 'amove', x, y, gid, n }, q);
      return;
    }
    case 'stop':
    case 'hold':
      for (const e of ownUnits(game, seat, c.ids)) {
        releaseOrders(e);
        e.orders.length = 0;
        e.target = 0;
        if (c.t === 'hold') e.orders.push({ k: 'hold' });
        e.anchorX = e.x; e.anchorY = e.y;
      }
      return;
    case 'smart':
      return smart(game, seat, c, q);
    case 'gather': {
      const tgt = isId(c.target) ? entity(game, c.target) : null;
      for (const e of ownUnits(game, seat, c.ids)) if (isWorker(e) && gatherable(game, seat, tgt)) giveOrder(e, { k: 'gather', target: tgt.id, ph: 0 }, q);
      return;
    }
    case 'return':
      for (const e of ownUnits(game, seat, c.ids)) if (isWorker(e) && e.carry) giveOrder(e, { k: 'return' }, q);
      return;
    case 'repair': {
      const tgt = isId(c.target) ? entity(game, c.target) : null;
      for (const e of ownUnits(game, seat, c.ids)) if (canRepair(game, e, tgt)) giveOrder(e, { k: 'repair', target: tgt.id }, q);
      return;
    }
    case 'build': {
      const T = TYPES[c.type];
      if (!T || T.kind !== 'building' || T.faction !== pl.faction) return;
      if (!Number.isInteger(c.tx) || !Number.isInteger(c.ty)) return;
      const us = ownUnits(game, seat, c.ids).filter((e) => (TYPES[e.t].builds || []).includes(c.type));
      if (!us.length) return;
      if (!hasTech(game, seat, T.req)) return err(game, seat, `Requires ${T.req.map((r) => TYPES[r].name).join(', ')}`);
      if (!canPlace(game, seat, c.type, c.tx, c.ty)) return err(game, seat, 'Cannot build there');
      // one builder: the nearest of the given workers
      const cx = c.tx * TILE + (T.size[0] * TILE) / 2, cy = c.ty * TILE + (T.size[1] * TILE) / 2;
      let best = us[0];
      for (const e of us) if (dist2(e.x, e.y, cx, cy) < dist2(best.x, best.y, cx, cy)) best = e;
      giveOrder(best, { k: 'build', type: c.type, tx: c.tx, ty: c.ty, site: 0 }, q);
      return;
    }
    case 'train': {
      const T = TYPES[c.type];
      if (!T) return;
      const all = ownBuildings(game, seat, c.ids).filter((b) => b.done && TYPES[b.t].trains.includes(c.type));
      const bs = all.filter((b) => !b.salv);
      if (!bs.length) { if (all.length) err(game, seat, canTrain(game, seat, all[0], c.type).why); return; }
      let best = bs[0];
      for (const b of bs) if (b.queue.length < best.queue.length) best = b;
      const ok = canTrain(game, seat, best, c.type);
      if (!ok.ok) return err(game, seat, ok.why);
      pl.ore -= T.cost.ore; pl.flux -= T.cost.flux;
      pl.supply += T.supply;
      if (best.queue.length === 0) best.qprog = 0;
      best.queue.push(c.type);
      return;
    }
    case 'research': {
      const b = ownBuildings(game, seat, c.id)[0];
      const ok = canResearch(game, seat, b, c.up);
      if (!ok.ok) return err(game, seat, ok.why);
      const U = UPGRADES[c.up];
      pl.ore -= U.cost.ore; pl.flux -= U.cost.flux;
      pl.busy[c.up] = true;
      b.res = { up: c.up, prog: 0 };
      return;
    }
    case 'cancel': {
      const b = ownBuildings(game, seat, c.id)[0];
      if (!b) return;
      if (!b.done) {
        const T = TYPES[b.t];
        pl.ore += Math.floor((T.cost.ore * 3) / 4); pl.flux += Math.floor((T.cost.flux * 3) / 4);
        if (FACTIONS[pl.faction].build === 'morph') {
          const wt = FACTIONS[pl.faction].worker;
          if (spawnNear(game, wt, seat, b)) pl.supply += TYPES[wt].supply; // the returned worker takes its supply back
        }
        b.cancelled = true;
        kill(game, b, -1);
        return;
      }
      if (b.res) {
        const U = UPGRADES[b.res.up];
        pl.ore += U.cost.ore; pl.flux += U.cost.flux;
        pl.busy[b.res.up] = false;
        b.res = null;
        return;
      }
      if (b.queue.length) {
        const t = b.queue.pop();
        const T = TYPES[t];
        pl.ore += T.cost.ore; pl.flux += T.cost.flux; pl.supply -= T.supply;
        if (b.queue.length === 0) b.qprog = 0;
      }
      return;
    }
    case 'salvage': {
      // on: true starts, false stops, absent toggles; the client always sends it, so a repeated press online cannot
      // undo itself (two toggles in one turn would stop and restart)
      const b = ownBuildings(game, seat, c.id)[0];
      if (!b || !b.done) return;
      if (c.on !== undefined && c.on !== true && c.on !== false) return;
      if (c.on === (b.salv > 0)) return; // already as asked
      if (b.salv) { // stop
        b.salv = 0;
        game.events.push({ k: 'salvage', id: b.id, t: b.t, owner: seat, x: b.x, y: b.y, on: false });
        return;
      }
      const why = salvageBlock(game, seat, b);
      if (why) return err(game, seat, why);
      refundWork(pl, b);
      b.salv = SALVAGE_TIME;
      game.events.push({ k: 'salvage', id: b.id, t: b.t, owner: seat, x: b.x, y: b.y, on: true });
      return;
    }
    case 'pulse': {
      const b = isId(c.id) ? entity(game, c.id) : null;
      const why = pulseBlock(game, seat, b);
      if (why) return err(game, seat, why);
      pl.ore -= PULSE.ore; pl.flux -= PULSE.flux;
      pl.pulseUntil = game.tick + PULSE.duration;
      pl.pulseReady = game.tick + PULSE.cooldown;
      pl.pulseHub = b.id; // the 'pulse' event comes with this tick's step (step clears the events commands push)
      return;
    }
    case 'rally': {
      const x = pt(game, c.x, W), y = pt(game, c.y, H);
      if (x === null || y === null) return;
      const tgt = isId(c.target) ? entity(game, c.target) : null;
      for (const b of ownBuildings(game, seat, c.ids)) if (TYPES[b.t].trains.length) b.rally = { x, y, target: tgt ? tgt.id : 0 };
      return;
    }
    case 'surrender':
      pl.surrendered = true;
      for (const e of game.ents) if (!e.dead && e.owner === seat) kill(game, e, -1);
      return;
    default:
  }
}

// ---------------------------------------------------------------- Rift Pulse (docs/DESIGN.md 2.2.2)

const secsLeft = (ticks) => Math.max(1, Math.ceil(ticks / TPS));

/** Why `seat` cannot cast a Rift Pulse from structure b now, or '' when it can: an own finished main base (not being
 *  salvaged), the battle allows it (no `scenario.noPulse`), no pulse of the seat active or cooling down, and the ore. */
export function pulseBlock(game, seat, b) {
  const pl = Number.isInteger(seat) && seat >= 0 ? game.players[seat] : null;
  if (!pl || !pl.alive) return 'Cannot pulse';
  if (game.noPulse) return 'Rift Pulse is not available in this battle';
  if (!b || b.dead || b.owner !== seat || !b.queue || !TYPES[b.t].tags.includes('hub')) return 'Only your main base can pulse';
  if (!b.done) return 'Finish the main base first';
  if (b.salv) return `${FACTIONS[pl.faction].salvage} in progress`;
  if (game.tick < pl.pulseUntil) return `Rift Pulse active: ${secsLeft(pl.pulseUntil - game.tick)} s left`;
  if (game.tick < pl.pulseReady) return `Rift Pulse ready in ${secsLeft(pl.pulseReady - game.tick)} s`;
  if (pl.ore < PULSE.ore) return `Not enough ore (${PULSE.ore})`;
  if (pl.flux < PULSE.flux) return `Not enough flux (${PULSE.flux})`;
  return '';
}

/** Ticks the Rift Pulse reveal still shows for `seat`'s team (the longest of its players' pulses), 0 when none. */
export function pulseActiveFor(game, seat) {
  const me = Number.isInteger(seat) && seat >= 0 ? game.players[seat] : null;
  if (!me) return 0;
  let left = 0;
  for (const p of game.players) if (p.team === me.team && p.pulseUntil - game.tick > left) left = p.pulseUntil - game.tick;
  return left;
}

/**
 * The positions a Rift Pulse shows to `seat` (display only): every living unit and structure (under construction
 * too) of a player on another team, while a pulse of the seat's team is active. Written into `out` as a flat list
 * [x0, y0, x1, y1, ...] (sub-tile units, entity order) so the renderer can reuse one array; nothing else about the
 * entities (type, size, owner, kind) leaves here. Returns `out` (empty when no pulse is active).
 */
export function pulseDots(game, seat, out = []) {
  out.length = 0;
  if (!pulseActiveFor(game, seat)) return out;
  for (const e of game.ents) {
    if (e.dead || e.inside || e.owner < 0 || !enemies(game, seat, e.owner)) continue;
    out.push(e.x, e.y);
  }
  return out;
}

// ---------------------------------------------------------------- salvage (docs/DESIGN.md 2.2)

/** Why `seat` cannot start salvaging structure b now, or '' when it can: it must be finished, and another of the
 *  seat's structures (finished or not) that is not being salvaged must remain, so salvage never ends a player. */
export function salvageBlock(game, seat, b) {
  if (!b || b.dead || b.owner !== seat || !b.queue) return 'Cannot salvage that';
  if (!b.done) return 'Finish or cancel the construction first';
  for (const e of game.ents) if (e !== b && !e.dead && e.owner === seat && e.queue && !e.salv) return '';
  return 'Cannot salvage your last structure';
}

/** what salvaging b gives back: half its cost (floor), nothing for a structure the seat did not pay for */
export function salvageRefund(b) {
  const T = TYPES[b.t];
  if (b.free) return { ore: 0, flux: 0, worker: false };
  return { ore: Math.floor((T.cost.ore * SALVAGE_PCT) / 100), flux: Math.floor((T.cost.flux * SALVAGE_PCT) / 100), worker: FACTIONS[T.faction].build === 'morph' };
}

/** full refund of everything queued and the research in progress (what 'cancel' gives, item by item) */
function refundWork(pl, b) {
  if (b.res) {
    const U = UPGRADES[b.res.up];
    pl.ore += U.cost.ore; pl.flux += U.cost.flux;
    pl.busy[b.res.up] = false;
    b.res = null;
  }
  while (b.queue.length) {
    const T = TYPES[b.queue.pop()];
    pl.ore += T.cost.ore; pl.flux += T.cost.flux; pl.supply -= T.supply;
  }
  b.qprog = 0;
}

/** the countdown of a salvaging structure; at 0 it is removed and refunds (never the seat's last structure) */
function updateSalvage(game, b) {
  if (--b.salv > 0) return;
  const pl = game.players[b.owner];
  let other = false;
  for (const e of game.ents) if (e !== b && !e.dead && e.owner === b.owner && e.queue) { other = true; break; }
  if (!other) {
    game.events.push({ k: 'salvage', id: b.id, t: b.t, owner: b.owner, x: b.x, y: b.y, on: false });
    err(game, b.owner, 'Cannot salvage your last structure');
    return;
  }
  const r = salvageRefund(b);
  pl.ore += r.ore; pl.flux += r.flux;
  if (r.worker) {
    // Thornkin: the Grub that grew into the structure comes back, as with a cancelled construction
    const wt = FACTIONS[pl.faction].worker;
    if (spawnNear(game, wt, b.owner, b)) pl.supply += TYPES[wt].supply;
  }
  game.events.push({ k: 'salvaged', id: b.id, t: b.t, owner: b.owner, x: b.x, y: b.y, ore: r.ore, flux: r.flux });
  b.cancelled = true; // removed by its owner: no death, not counted as lost
  kill(game, b, -1);
  // the supply cap drops now, not at the next recount: the player picks this tick, so a stale cap must not let them
  // queue over the real one
  if (TYPES[b.t].provides) {
    let cap = 0;
    for (const e of game.ents) if (!e.dead && e.owner === b.owner && e.done && TYPES[e.t].kind === 'building') cap += TYPES[e.t].provides;
    pl.supplyCap = Math.min(MAX_SUPPLY, cap);
  }
}

// System commands (seat -1 only; docs/CAMPAIGN.md 5.3). The server never relays them from clients.
const SPAWN_MAX = 24, GRANT_MAX = 5000;

function systemSpawn(game, c) {
  const pl = Number.isInteger(c.seat) ? game.players[c.seat] : null;
  if (!pl || !pl.alive) return;
  const T = typeof c.type === 'string' && Object.prototype.hasOwnProperty.call(TYPES, c.type) ? TYPES[c.type] : null;
  if (!T || T.kind !== 'unit' || T.faction !== pl.faction) return;
  if (!Number.isInteger(c.n) || !Number.isInteger(c.tx) || !Number.isInteger(c.ty)) return;
  const n = clamp(c.n, 1, SPAWN_MAX);
  const W = game.map.w, H = game.map.h;
  const tx = clamp(c.tx, 1, W - 2), ty = clamp(c.ty, 1, H - 2);
  let am = null;
  if (Array.isArray(c.amove) && Number.isInteger(c.amove[0]) && Number.isInteger(c.amove[1])) {
    am = { x: clamp(c.amove[0], 0, W - 1) * TILE + HALF, y: clamp(c.amove[1], 0, H - 1) * TILE + HALF, gid: ++game.gid };
  }
  const made = [];
  for (let k = 0; k < n; k++) {
    if (pl.supply + T.supply > MAX_SUPPLY) break;
    const x = tx * TILE + HALF + ((k % 6) - 3) * 200 + 100, y = ty * TILE + HALF + (Math.floor(k / 6) - 1) * 200;
    const u = placeUnit(game, T.id, c.seat, x, y);
    if (!u) break;
    pl.supply += T.supply;
    made.push(u);
  }
  if (am) for (const u of made) u.orders.push({ k: 'amove', x: am.x, y: am.y, gid: am.gid, n: made.length });
}

function systemGrant(game, c) {
  const pl = Number.isInteger(c.seat) ? game.players[c.seat] : null;
  if (!pl) return;
  if (Number.isInteger(c.ore)) pl.ore += clamp(c.ore, 0, GRANT_MAX);
  if (Number.isInteger(c.flux)) pl.flux += clamp(c.flux, 0, GRANT_MAX);
}

function err(game, seat, msg) {
  game.events.push({ k: 'err', owner: seat, msg });
}

const WORKER = new Set(Object.keys(TYPES).filter((t) => TYPES[t].tags.includes('worker')));
const isWorker = (e) => WORKER.has(e.t);
/** the grid a ground unit moves on: a worker's seat view (its own structures are walkable), the pather for the rest */
const nav = (game, e) => (WORKER.has(e.t) && e.owner >= 0 ? seatView(game.P, e.owner) : game.P);

function gatherable(game, seat, t) {
  if (!t) return false;
  if (t.t === 'ore') return t.amount > 0;
  return t.owner === seat && t.done && TYPES[t.t].tags.includes('extractor') && !!t.link;
}

function canRepair(game, e, t) {
  if (!t || t.owner !== e.owner || t === e) return false;
  if (FACTIONS[game.players[e.owner].faction].build !== 'stay' || !isWorker(e)) return false;
  const T = TYPES[t.t];
  if (T.kind === 'building') return t.done && t.hp < T.hp;
  return T.tags.includes('mech') && t.hp < T.hp;
}

function smart(game, seat, c, q) {
  const W = game.map.w, H = game.map.h;
  const x = pt(game, c.x, W), y = pt(game, c.y, H);
  const tgt = isId(c.target) ? entity(game, c.target) : null;
  // structures selected: set rally
  const bs = ownBuildings(game, seat, c.ids);
  if (bs.length && x !== null && y !== null) {
    for (const b of bs) if (TYPES[b.t].trains.length) b.rally = { x, y, target: tgt ? tgt.id : 0 };
  }
  const us = ownUnits(game, seat, c.ids);
  if (!us.length) return;
  const hasPt = x !== null && y !== null;
  const gid = hasPt ? ++game.gid : 0; // only a command that can issue a move uses up a group id
  const n = us.length;
  for (const e of us) {
    const T = TYPES[e.t];
    if (tgt && tgt.owner >= 0 && enemies(game, seat, tgt.owner)) {
      if (T.weapon && canHit(e, tgt)) giveOrder(e, { k: 'attack', target: tgt.id }, q);
      else if (hasPt) giveOrder(e, { k: 'move', x, y, gid, n }, q);
      continue;
    }
    if (tgt && isWorker(e)) {
      if (gatherable(game, seat, tgt)) { giveOrder(e, { k: 'gather', target: tgt.id, ph: 0 }, q); continue; }
      if (tgt.owner === seat && !tgt.done && FACTIONS[game.players[seat].faction].build === 'stay') {
        giveOrder(e, { k: 'build', type: tgt.t, tx: tgt.tx, ty: tgt.ty, site: tgt.id }, q);
        continue;
      }
      if (canRepair(game, e, tgt)) { giveOrder(e, { k: 'repair', target: tgt.id }, q); continue; }
      if (tgt.owner === seat && tgt.done && TYPES[tgt.t].tags.includes('drop') && e.carry) { giveOrder(e, { k: 'return' }, q); continue; }
    }
    if (hasPt) giveOrder(e, { k: 'move', x, y, gid, n }, q);
  }
}

// ---------------------------------------------------------------- combat helpers

function canHit(e, t) {
  const w = TYPES[e.t].weapon;
  if (!w || !t || t.dead || t.owner < 0) return false;
  const air = !!TYPES[t.t].air;
  return air ? w.air : w.ground;
}

function damageFor(game, a, t, base) {
  const T = TYPES[t.t];
  const w = TYPES[a.t].weapon;
  let dmg = base;
  if (w.bonus && w.bonus.armored && T.tags.includes('armored')) dmg += w.bonus.armored;
  if (a.owner >= 0) dmg += w.up * game.players[a.owner].up.w;
  return dmg;
}

function applyDamage(game, a, t, dmg) {
  if (t.dead) return;
  const T = TYPES[t.t];
  let armor = T.armor;
  if (T.kind === 'unit' && t.owner >= 0) armor += game.players[t.owner].up.a;
  if (t.sh > 0) {
    const ab = Math.min(t.sh, dmg);
    t.sh -= ab;
    dmg -= ab;
    if (dmg > 0) t.hp -= Math.max(1, dmg - armor);
  } else {
    t.hp -= Math.max(1, dmg - armor);
  }
  t.lastHit = game.tick;
  const pl = game.players[t.owner];
  if (pl && game.tick - pl.attackedAt > sec(4)) {
    pl.attackedAt = game.tick;
    game.events.push({ k: 'attacked', id: t.id, owner: t.owner, x: t.x, y: t.y });
  }
  if (t.hp <= 0) kill(game, t, a.owner);
}

function fire(game, e, t) {
  const w = TYPES[e.t].weapon;
  e.cd = w.cd;
  const dmg = damageFor(game, e, t, w.dmg);
  game.events.push({ k: 'shot', fx: w.fx, id: e.id, owner: e.owner, x: e.x, y: e.y, tx: t.x, ty: t.y, tid: t.id, air: !!TYPES[t.t].air, splash: w.splash });
  const tx = t.x, ty = t.y, tAir = !!TYPES[t.t].air;
  applyDamage(game, e, t, dmg);
  if (w.splash) {
    const r = w.splash;
    forNear(game, tx, ty, r + tiles(1), (o) => {
      if (o === t || o.dead || o.owner < 0 || !enemies(game, e.owner, o.owner)) return;
      if (!!TYPES[o.t].air !== tAir) return;
      if (edgeDist(o, tx, ty) > r) return;
      applyDamage(game, e, o, Math.floor(damageFor(game, e, o, w.dmg) / 2));
    });
  }
}

function kill(game, e, by) {
  if (e.dead) return;
  e.dead = true;
  e.hp = 0;
  const T = TYPES[e.t];
  if (T.kind === 'resource') {
    setRect(game.P, e.tx, e.ty, T.size[0], T.size[1], false);
    game.events.push({ k: 'depleted', id: e.id, x: e.x, y: e.y });
    return;
  }
  const pl = game.players[e.owner];
  if (by >= 0 && by !== e.owner) game.players[by].stats.kills++;
  if (T.kind === 'building') {
    if (!T.tags.includes('extractor')) setRect(game.P, e.tx, e.ty, T.size[0], T.size[1], false, e.owner);
    else {
      const v = entity(game, e.link);
      if (v) v.link = 0;
    }
    if (e.done) pl.have[e.t] = Math.max(0, (pl.have[e.t] || 1) - 1);
    if (!e.cancelled) pl.stats.structuresLost++;
    // refund queued units' supply (resources are lost)
    if (e.queue) for (const q of e.queue) pl.supply -= TYPES[q].supply;
    if (e.res) pl.busy[e.res.up] = false;
  } else {
    pl.supply -= T.supply;
    if (!e.consumed) pl.stats.unitsLost++;
  }
  if (!e.consumed && !e.cancelled) game.events.push({ k: 'death', id: e.id, t: e.t, owner: e.owner, x: e.x, y: e.y, building: T.kind === 'building' });
}

// ---------------------------------------------------------------- spatial hash

function buildHash(game) {
  const cw = Math.ceil((game.map.w * TILE) / CELL), ch = Math.ceil((game.map.h * TILE) / CELL);
  // cells: every owned entity; sep: scratch cells for separate()
  if (!game.hash || game.hash.cw !== cw) game.hash = { cw, ch, cells: Array.from({ length: cw * ch }, () => []), sep: Array.from({ length: cw * ch }, () => []) };
  const H = game.hash;
  for (const c of H.cells) if (c.length) c.length = 0;
  for (const e of game.ents) {
    if (e.dead || e.owner < 0 || e.inside) continue;
    const cx = clamp(Math.floor(e.x / CELL), 0, cw - 1), cy = clamp(Math.floor(e.y / CELL), 0, ch - 1);
    H.cells[cy * cw + cx].push(e);
  }
}

function forNear(game, x, y, r, fn) {
  const H = game.hash;
  const x0 = clamp(Math.floor((x - r - 2 * TILE) / CELL), 0, H.cw - 1), x1 = clamp(Math.floor((x + r + 2 * TILE) / CELL), 0, H.cw - 1);
  const y0 = clamp(Math.floor((y - r - 2 * TILE) / CELL), 0, H.ch - 1), y1 = clamp(Math.floor((y + r + 2 * TILE) / CELL), 0, H.ch - 1);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) for (const e of H.cells[cy * H.cw + cx]) fn(e);
}

/** best enemy target for e within radius r (edge distance); prefers armed units */
function acquire(game, e, r) {
  let best = null, bs = INF;
  forNear(game, e.x, e.y, r, (o) => {
    if (o.dead || !enemies(game, e.owner, o.owner) || !canHit(e, o)) return;
    const d = gap(e, o);
    if (d > r) return;
    const T = TYPES[o.t];
    let s = d;
    if (!T.weapon || T.tags.includes('worker')) s += tiles(3);
    if (T.kind === 'building' && !T.weapon) s += tiles(6);
    if ((s < bs || (s === bs && o.id < best.id)) && !outOfReach(game, e, o)) { bs = s; best = o; }
  });
  return best;
}

/**
 * true when ground unit e can never get its weapon onto t: t stands where e cannot walk (a worker inside its own
 * structure, docs/DESIGN.md 2.6) deeper than e's range reaches from the nearest tile e can stand on. Such a target is
 * no target for e (acquire skips it, attack-move and idle drop it), so e hits the structure or something else instead.
 */
function outOfReach(game, e, t) {
  const A = TYPES[e.t], T = TYPES[t.t];
  if (A.kind !== 'unit' || A.air || T.kind !== 'unit' || T.air) return false;
  const P = nav(game, e);
  const ttx = Math.floor(t.x / TILE), tty = Math.floor(t.y / TILE);
  if (walkTile(P, ttx, tty) || gap(e, t) <= A.weapon.range) return false;
  const n = nearestWalkable(P, ttx, tty, 8);
  if (!n) return true;
  // e can press up to the edge of tile n (chase steps straight at a target it cannot walk to); keep a small margin
  const cx = clamp(t.x, n[0] * TILE, n[0] * TILE + TILE - 1), cy = clamp(t.y, n[1] * TILE, n[1] * TILE + TILE - 1);
  return isqrt(dist2(t.x, t.y, cx, cy)) - T.radius - A.radius + tiles(0.1) > A.weapon.range;
}

/** the structure of t's owner that t stands inside, if any */
function shelterOf(game, t) {
  const ttx = Math.floor(t.x / TILE), tty = Math.floor(t.y / TILE);
  let best = null;
  forNear(game, t.x, t.y, tiles(3), (b) => {
    if (b.dead || b.owner !== t.owner || !TYPES[b.t].size || TYPES[b.t].kind !== 'building') return;
    const [w, h] = TYPES[b.t].size;
    if (ttx < b.tx || tty < b.ty || ttx >= b.tx + w || tty >= b.ty + h) return;
    if (!best || b.id < best.id) best = b;
  });
  return best;
}

export function makeApi(game) {
  return {
    canPlace: (seat, type, tx, ty) => canPlace(game, seat, type, tx, ty),
    findPlacement: (seat, type, cx, cy, maxR, pad) => findPlacement(game, seat, type, cx, cy, maxR, pad),
    canTrain: (seat, b, type) => canTrain(game, seat, b, type),
    canResearch: (seat, b, up) => canResearch(game, seat, b, up),
    salvageBlock: (seat, b) => salvageBlock(game, seat, b),
    pulseBlock: (seat, b) => pulseBlock(game, seat, b),
    entity: (id) => entity(game, id),
    walkable: (tx, ty) => walkTile(game.P, tx, ty),
  };
}

// ---------------------------------------------------------------- tick

export function step(game) {
  if (game.over) return;
  game.events = [];
  // a Rift Pulse cast by a command before this step: its event rides in this tick's events, which clients collect
  for (const pl of game.players) {
    if (!pl.pulseReady || pl.pulseReady - PULSE.cooldown !== game.tick) continue;
    const hub = game.byId.get(pl.pulseHub);
    game.events.push({ k: 'pulse', owner: pl.seat, x: hub ? hub.x : pl.startX, y: hub ? hub.y : pl.startY });
  }
  game.P.budget = game.P.fieldBudget;
  game.P.now = game.tick;
  buildHash(game);
  // 1. computer players
  for (const pl of game.players) {
    if (!pl.ai || !pl.alive) continue;
    const period = (pl.ai.lv && pl.ai.lv.period) || AI_PERIOD[pl.ai.level] || 10;
    if ((game.tick + pl.seat * 3) % period === 0) {
      aiThink(game, pl.seat, pl.ai, (cmd) => applyCommand(game, pl.seat, cmd));
    }
  }
  // 1b. automatic workers (a campaign seat kit's autoWorkers, CAMPAIGN.md 4.18)
  for (const pl of game.players) if (pl.autoW && pl.alive && (game.tick + pl.seat * 7) % AUTO_EVERY === 0) autoWorkers(game, pl);
  for (const e of game.ents) { e.px = e.x; e.py = e.y; }
  // 2-3. structures
  for (const e of game.ents) if (!e.dead && e.queue) updateBuilding(game, e);
  // regen/shields
  for (const e of game.ents) if (!e.dead && e.owner >= 0) regen(game, e);
  // 4. units
  const n = game.ents.length;
  for (let i = 0; i < n; i++) {
    const e = game.ents[i];
    if (!e.dead && e.orders) updateUnit(game, e);
  }
  // 5. separation
  separate(game);
  // 6. cleanup
  if (game.ents.some((e) => e.dead)) {
    game.ents = game.ents.filter((e) => {
      if (e.dead) game.byId.delete(e.id);
      return !e.dead;
    });
  }
  game.tick++;
  if (game.tick % 20 === 0) { recount(game); checkVictory(game); }
}

const AUTO_EVERY = 10; // ticks between two looks at the main base
const AUTO_ROOM = 3; // supply the automatic workers always leave free for the army (three Riflemen)

/**
 * Automatic workers: the main base (the finished hub nearest the start, not being salvaged) trains one worker at a
 * time while the seat has fewer than pl.autoW workers, trained and queued, the order is legal (ore, supply) and at
 * least AUTO_ROOM supply stays free after it, so the automatic workers never take the supply the player's army needs
 * (they resume when the player builds supply). It goes through applyCommand like any order. New workers mine
 * (rallyUnit).
 */
function autoWorkers(game, pl) {
  const wt = FACTIONS[pl.faction].worker;
  let n = 0, hub = null, bd = INF;
  for (const e of game.ents) {
    if (e.dead || e.owner !== pl.seat) continue;
    if (e.t === wt) { n++; continue; }
    if (!e.queue) continue;
    for (const q of e.queue) if (q === wt) n++;
    if (e.done && !e.salv && TYPES[e.t].tags.includes('hub')) {
      const d = dist2(e.x, e.y, pl.startX, pl.startY);
      if (d < bd) { bd = d; hub = e; }
    }
  }
  if (!hub || n >= pl.autoW || hub.queue.length || pl.supply + TYPES[wt].supply + AUTO_ROOM > pl.supplyCap) return;
  if (!canTrain(game, pl.seat, hub, wt).ok) return;
  applyCommand(game, pl.seat, { t: 'train', ids: [hub.id], type: wt });
}

function recount(game) {
  for (const pl of game.players) { pl.supply = 0; pl.supplyCap = 0; }
  for (const e of game.ents) {
    if (e.dead || e.owner < 0) continue;
    const T = TYPES[e.t];
    const pl = game.players[e.owner];
    if (T.kind === 'unit') pl.supply += T.supply;
    else if (T.kind === 'building') {
      if (e.done) pl.supplyCap += T.provides;
      for (const q of e.queue) pl.supply += TYPES[q].supply;
    }
  }
  for (const pl of game.players) pl.supplyCap = Math.min(MAX_SUPPLY, pl.supplyCap);
}

function checkVictory(game) {
  const hasB = new Array(game.players.length).fill(false);
  for (const e of game.ents) if (!e.dead && e.owner >= 0 && TYPES[e.t].kind === 'building') hasB[e.owner] = true;
  for (const pl of game.players) {
    if (pl.alive && !hasB[pl.seat]) {
      pl.alive = false;
      game.events.push({ k: 'defeat', owner: pl.seat });
      for (const e of game.ents) if (!e.dead && e.owner === pl.seat) kill(game, e, -1);
    }
  }
  const teams = new Set(game.players.filter((p) => p.alive).map((p) => p.team));
  if (teams.size <= 1) {
    game.over = true;
    game.winner = teams.size === 1 ? [...teams][0] : -1;
    game.events.push({ k: 'over', winner: game.winner });
  }
}

function regen(game, e) {
  const T = TYPES[e.t];
  if (T.regen && e.hp < T.hp && (game.tick + e.id) % TPS === 0 && (e.done || T.kind === 'unit')) e.hp = Math.min(T.hp, e.hp + T.regen);
  if (T.shields && e.sh < T.shields && e.done && game.tick - e.lastHit >= SHIELD_DELAY && (game.tick + e.id) % SHIELD_EVERY === 0) {
    e.sh = Math.min(T.shields, e.sh + (T.kind === 'building' ? 2 : 1));
  }
}

function onBuilt(game, b, initial) {
  const pl = game.players[b.owner];
  const T = TYPES[b.t];
  b.done = true;
  b.prog = T.time;
  b.hp = Math.max(b.hp, 1);
  if (T.shields) b.sh = T.shields;
  pl.have[b.t] = (pl.have[b.t] || 0) + 1;
  if (initial) b.hp = T.hp;
  else game.events.push({ k: 'built', id: b.id, t: b.t, owner: b.owner, x: b.x, y: b.y });
  pl.supplyCap = Math.min(MAX_SUPPLY, pl.supplyCap + T.provides);
}

function updateBuilding(game, b) {
  const T = TYPES[b.t];
  const pl = game.players[b.owner];
  if (!b.done) {
    const style = FACTIONS[T.faction].build;
    if (style === 'stay') return; // progressed by the builder
    advanceConstruction(game, b);
    return;
  }
  if (T.weapon) towerFire(game, b);
  if (b.salv) { updateSalvage(game, b); return; } // nothing queued or researched while salvaging
  if (b.res) {
    b.res.prog++;
    if (b.res.prog >= UPGRADES[b.res.up].time) {
      const U = UPGRADES[b.res.up];
      pl.up[U.key] = Math.max(pl.up[U.key], U.level);
      pl.busy[b.res.up] = false;
      game.events.push({ k: 'research', owner: b.owner, up: b.res.up, x: b.x, y: b.y });
      b.res = null;
    }
  }
  if (b.queue.length) {
    const ut = b.queue[0];
    b.qprog++;
    if (b.qprog >= TYPES[ut].time) {
      const u = spawnNear(game, ut, b.owner, b);
      if (u) {
        b.queue.shift();
        b.qprog = 0;
        pl.stats.unitsBuilt++;
        game.events.push({ k: 'trained', id: u.id, t: ut, owner: b.owner, x: u.x, y: u.y });
        rallyUnit(game, b, u);
      } else b.qprog--; // blocked exit: wait
    }
  }
}

function advanceConstruction(game, b) {
  const T = TYPES[b.t];
  const gainNow = Math.floor((T.hp * 9 * (b.prog + 1)) / (10 * T.time)) - Math.floor((T.hp * 9 * b.prog) / (10 * T.time));
  b.prog++;
  b.hp = Math.min(T.hp, b.hp + gainNow);
  if (b.prog >= T.time) onBuilt(game, b, false);
}

function towerFire(game, b) {
  if (b.cd > 0) b.cd--; // same cadence as units: decrement, then fire on the tick it reaches 0
  if (b.cd > 0) return;
  const w = TYPES[b.t].weapon;
  let t = entity(game, b.target);
  if (!t || !enemies(game, b.owner, t.owner) || edgeDist(t, b.x, b.y) - (TYPES[b.t].size[0] * TILE) / 2 > w.range) {
    t = null;
    if ((game.tick + b.id) % ACQUIRE_EVERY === 0) {
      let best = null, bs = INF;
      forNear(game, b.x, b.y, w.range + tiles(2), (o) => {
        if (o.dead || !enemies(game, b.owner, o.owner) || !canHitW(w, o)) return;
        const d = edgeDist(o, b.x, b.y) - (TYPES[b.t].size[0] * TILE) / 2;
        if (d > w.range) return;
        const s = d + (TYPES[o.t].kind === 'building' ? tiles(8) : 0);
        if (s < bs) { bs = s; best = o; }
      });
      t = best;
      b.target = t ? t.id : 0;
    }
  }
  if (t) {
    b.cd = w.cd;
    const fake = b; // structure acts as attacker
    const dmg = damageFor(game, fake, t, w.dmg);
    game.events.push({ k: 'shot', fx: w.fx, id: b.id, owner: b.owner, x: b.x, y: b.y, tx: t.x, ty: t.y, tid: t.id, air: !!TYPES[t.t].air, splash: 0 });
    applyDamage(game, b, t, dmg);
  }
}
const canHitW = (w, o) => (TYPES[o.t].air ? w.air : w.ground);

/** spawn a unit on a free tile around structure b (nearest its rally point) */
function spawnNear(game, t, owner, b) {
  const T = TYPES[b.t];
  const [w, h] = T.size;
  const P = game.P;
  const tx0 = b.tx - 1, ty0 = b.ty - 1, tx1 = b.tx + w, ty1 = b.ty + h;
  const gx = b.rally ? b.rally.x : (game.map.w * TILE) / 2, gy = b.rally ? b.rally.y : (game.map.h * TILE) / 2;
  const air = TYPES[t].air;
  let best = null, bd = INF;
  for (let ring = 0; ring < 3; ring++) {
    for (let y = ty0 - ring; y <= ty1 + ring; y++)
      for (let x = tx0 - ring; x <= tx1 + ring; x++) {
        if (x !== tx0 - ring && x !== tx1 + ring && y !== ty0 - ring && y !== ty1 + ring) continue;
        if (!air && !walkTile(P, x, y)) continue;
        if (air && (x < 1 || y < 1 || x >= P.w - 1 || y >= P.h - 1)) continue;
        const cx = x * TILE + HALF, cy = y * TILE + HALF;
        const d = dist2(cx, cy, gx, gy);
        if (d < bd) { bd = d; best = [cx, cy]; }
      }
    if (best) break;
  }
  if (!best) return null;
  return spawnUnit(game, t, owner, best[0], best[1]);
}

function rallyUnit(game, b, u) {
  const r = b.rally;
  if (isWorker(u)) {
    const tgt = r && r.target ? entity(game, r.target) : null;
    if (tgt && gatherable(game, u.owner, tgt)) { u.orders.push({ k: 'gather', target: tgt.id, ph: 0 }); return; }
    // with automatic workers (autoW) a new worker mines even when the rally point is a spot on the ground
    if (!r || game.players[u.owner].autoW) { autoGather(game, u); if (!r || u.orders.length) return; }
  }
  if (r) {
    const tgt = r.target ? entity(game, r.target) : null;
    const x = tgt ? tgt.x : r.x, y = tgt ? tgt.y : r.y;
    u.orders.push({ k: TYPES[u.t].weapon && !isWorker(u) ? 'amove' : 'move', x, y, gid: ++game.gid, n: 1 });
  }
}

function autoGather(game, w) {
  const node = nearestOre(game, w.x, w.y, tiles(12), 0);
  if (node) w.orders.push({ k: 'gather', target: node.id, ph: 0 });
}

function nearestOre(game, x, y, r, preferFreeFor) {
  let best = null, bd = INF;
  for (const o of game.ents) {
    if (o.dead || o.t !== 'ore' || o.amount <= 0) continue;
    let d = dist2(o.x, o.y, x, y);
    if (d > r * r) continue;
    if (preferFreeFor && o.occ && o.occ !== preferFreeFor && occupied(game, o)) d += tiles(8) * tiles(8);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

function occupied(game, node) {
  const m = entity(game, node.occ);
  if (!m) return false;
  const o = m.orders && m.orders[0];
  return !!o && o.k === 'gather' && o.target === node.id && o.ph === 1;
}

function nearestDrop(game, seat, x, y) {
  let best = null, bd = INF;
  for (const b of game.ents) {
    if (b.dead || b.owner !== seat || !b.done || !b.queue) continue;
    if (!TYPES[b.t].tags.includes('drop')) continue;
    const d = dist2(b.x, b.y, x, y);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

// ---------------------------------------------------------------- units

function updateUnit(game, e) {
  const T = TYPES[e.t];
  if (e.cd > 0) e.cd--;
  if (e.inside) { insideExtractor(game, e); return; }
  // unit standing in a blocked tile (structure placed on it): pop out (a worker inside its own structure is fine)
  if (!T.air) {
    const P = nav(game, e);
    if (!walkAt(P, e.x, e.y)) {
      const n = nearestWalkable(P, Math.floor(e.x / TILE), Math.floor(e.y / TILE), 8);
      if (n) { e.x = n[0] * TILE + HALF; e.y = n[1] * TILE + HALF; }
    }
  }
  const o = e.orders[0];
  if (!o) return idle(game, e);
  switch (o.k) {
    case 'move':
      if (moveTo(game, e, o.x, o.y, o)) nextOrder(e);
      return;
    case 'amove':
      return attackMove(game, e, o);
    case 'attack': {
      const t = entity(game, o.target);
      if (!t || !canHit(e, t)) { nextOrder(e); return; }
      if (outOfReach(game, e, t)) {
        // a worker inside its own structure that e cannot reach: attack the structure instead
        const b = shelterOf(game, t);
        if (b && canHit(e, b)) { o.target = b.id; e.target = b.id; engage(game, e, b); } else nextOrder(e);
        return;
      }
      engage(game, e, t);
      return;
    }
    case 'hold': {
      if (!T.weapon) return;
      let t = entity(game, e.target);
      if (!t || !canHit(e, t) || gap(e, t) > T.weapon.range) {
        t = (game.tick + e.id) % ACQUIRE_EVERY === 0 ? acquire(game, e, T.weapon.range) : null;
        e.target = t ? t.id : 0;
      }
      if (t && e.cd === 0) fire(game, e, t);
      return;
    }
    case 'gather': return gather(game, e, o);
    case 'return': return returnCargo(game, e, o);
    case 'build': return build(game, e, o);
    case 'repair': return repair(game, e, o);
    default: nextOrder(e);
  }
}

function nextOrder(e) {
  e.orders.shift();
  e.target = 0;
  e.arrived = false;
  e.stuck = 0;
  if (!e.orders.length) { e.anchorX = e.x; e.anchorY = e.y; }
}

function idle(game, e) {
  const T = TYPES[e.t];
  if (!T.weapon || isWorker(e)) return;
  let t = entity(game, e.target);
  if (t && (!canHit(e, t) || gap(e, t) > tiles(T.sight + 1) || outOfReach(game, e, t))) t = null;
  if (!t && (game.tick + e.id) % ACQUIRE_EVERY === 0) t = acquire(game, e, tiles(T.sight));
  e.target = t ? t.id : 0;
  if (t) {
    // leash: don't chase farther than sight+3 tiles from where we were standing
    if (isqrt(dist2(e.x, e.y, e.anchorX, e.anchorY)) > tiles(T.sight + 3) && gap(e, t) > T.weapon.range) {
      e.target = 0;
      e.orders.push({ k: 'move', x: e.anchorX, y: e.anchorY, gid: ++game.gid, n: 1 });
      return;
    }
    engage(game, e, t);
  }
}

function attackMove(game, e, o) {
  const T = TYPES[e.t];
  if (!T.weapon) { if (moveTo(game, e, o.x, o.y, o)) nextOrder(e); return; }
  let t = entity(game, e.target);
  if (t && (!canHit(e, t) || gap(e, t) > tiles(T.sight + 2) || outOfReach(game, e, t))) t = null;
  if ((!t || gap(e, t) > T.weapon.range) && (game.tick + e.id) % ACQUIRE_EVERY === 0) {
    const n = acquire(game, e, tiles(T.sight));
    if (n) t = n;
  }
  e.target = t ? t.id : 0;
  if (t) { engage(game, e, t); return; }
  if (moveTo(game, e, o.x, o.y, o)) nextOrder(e);
}

function engage(game, e, t) {
  const w = TYPES[e.t].weapon;
  if (gap(e, t) <= w.range) {
    if (e.cd === 0) fire(game, e, t);
  } else {
    chase(game, e, t);
  }
}

function chase(game, e, t) {
  const T = TYPES[t.t];
  if (T.size) moveToRect(game, e, t.tx, t.ty, T.size[0], T.size[1], TYPES[e.t].weapon.range);
  else moveTo(game, e, t.x, t.y, null, TYPES[e.t].weapon.range + T.radius);
}

// ------------------------------------------------ movement

/** move towards (gx, gy). Returns true on arrival. `o` (a move order) enables group arrival. */
function moveTo(game, e, gx, gy, o, reach = 0) {
  const T = TYPES[e.t];
  const d = isqrt(dist2(e.x, e.y, gx, gy));
  let arriveR = Math.max(T.speed, reach, tiles(0.15));
  if (o && o.n > 1) arriveR = Math.max(arriveR, Math.floor((isqrt(o.n) * TILE * 6) / 10));
  if (d <= arriveR) { e.arrived = true; return true; }
  if (o && o.n > 1 && e.contact && d <= arriveR + tiles(2.5)) { e.arrived = true; return true; }
  e.arrived = false;
  if (T.air) return stepToward(game, e, gx, gy, true);
  let sx = gx, sy = gy;
  const gtx = Math.floor(gx / TILE), gty = Math.floor(gy / TILE);
  const P = nav(game, e);
  if (d > tiles(10) || !lineWalkable(P, e.x, e.y, gx, gy)) {
    const f = getField(P, gtx, gty, gtx + 1, gty + 1);
    const sp = f && steerPoint(P, f, e.x, e.y);
    if (sp) { sx = sp[0]; sy = sp[1]; }
    else if (f && fieldDist(f, Math.floor(e.x / TILE), Math.floor(e.y / TILE)) === 0) {
      // goal tile unreachable: closest point reached. A chase (reach > 0) presses on straight at the target, up to the
      // wall: a worker just inside its own structure is then within a melee weapon's reach.
      if (reach > 0) stepToward(game, e, gx, gy, false);
      e.arrived = true;
      return true;
    }
  }
  stepToward(game, e, sx, sy, false);
  if (e.stuck > TPS * 3) { e.stuck = 0; return true; } // give up
  return false;
}

/** move to within `reach` of a rect of tiles. Returns true when in reach. */
function moveToRect(game, e, tx, ty, w, h, reach) {
  const T = TYPES[e.t];
  const x0 = tx * TILE, y0 = ty * TILE, x1 = (tx + w) * TILE, y1 = (ty + h) * TILE;
  const cx = clamp(e.x, x0, x1), cy = clamp(e.y, y0, y1);
  const d = isqrt(dist2(e.x, e.y, cx, cy)) - T.radius;
  if (d <= reach) return true;
  if (T.air) { stepToward(game, e, cx, cy, true); return false; }
  let sx = cx, sy = cy;
  const P = nav(game, e);
  if (d > tiles(6) || !lineWalkable(P, e.x, e.y, clamp(cx, x0 - HALF, x1 + HALF), clamp(cy, y0 - HALF, y1 + HALF))) {
    const f = getField(P, tx, ty, tx + w, ty + h);
    const sp = f && steerPoint(P, f, e.x, e.y);
    if (sp) { sx = sp[0]; sy = sp[1]; }
  }
  stepToward(game, e, sx, sy, false);
  return false;
}

function stepToward(game, e, sx, sy, air) {
  const T = TYPES[e.t];
  const dx = sx - e.x, dy = sy - e.y;
  const d = isqrt(dx * dx + dy * dy);
  if (d === 0) return false;
  const s = Math.min(T.speed, d);
  const mx = Math.trunc((dx * s) / d), my = Math.trunc((dy * s) / d);
  if (air) {
    e.x = clamp(e.x + mx, HALF, game.map.w * TILE - HALF);
    e.y = clamp(e.y + my, HALF, game.map.h * TILE - HALF);
    return d <= T.speed;
  }
  const P = nav(game, e);
  if (stepWalkable(P, e.x, e.y, e.x + mx, e.y + my)) { e.x += mx; e.y += my; e.stuck = 0; }
  else if (mx !== 0 && walkAt(P, e.x + mx, e.y)) { e.x += mx; e.stuck++; }
  else if (my !== 0 && walkAt(P, e.x, e.y + my)) { e.y += my; e.stuck++; }
  else e.stuck += 2;
  return d <= T.speed;
}

function separate(game) {
  const H = game.hash;
  // rebuild positions are slightly stale (hash built at tick start); fine for soft separation
  for (const e of game.ents) e.contact = false;
  // Only units that can push take part: dead units, units inside an extractor and workers on the job (they pass
  // through everyone) never do, and none of that changes during separation, so filter the cells once (same order).
  const cells = H.sep;
  for (let c = 0; c < cells.length; c++) {
    const out = cells[c];
    out.length = 0;
    for (const e of H.cells[c]) if (!e.dead && e.orders && !e.inside && !gathering(e)) out.push(e);
  }
  for (const a of game.ents) {
    if (a.dead || !a.orders || a.inside || gathering(a)) continue;
    const Ta = TYPES[a.t];
    const ra = Ta.radius;
    const cx = clamp(Math.floor(a.x / CELL), 0, H.cw - 1), cy = clamp(Math.floor(a.y / CELL), 0, H.ch - 1);
    for (let yy = Math.max(0, cy - 1); yy <= Math.min(H.ch - 1, cy + 1); yy++)
      for (let xx = Math.max(0, cx - 1); xx <= Math.min(H.cw - 1, cx + 1); xx++) {
        // cells keep the entity order (ascending ids): start at the first id above a's
        const list = cells[yy * H.cw + xx];
        let lo = 0, hi = list.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].id <= a.id) lo = mid + 1; else hi = mid; }
        for (let k = lo; k < list.length; k++) {
          const b = list[k];
          const Tb = TYPES[b.t];
          if (!!Ta.air !== !!Tb.air) continue;
          const rr = ra + Tb.radius;
          const dx = b.x - a.x, dy = b.y - a.y;
          if (Math.abs(dx) >= rr || Math.abs(dy) >= rr) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr) continue;
          const sameOwner = a.owner === b.owner;
          if (sameOwner && a.orders[0] && b.orders[0] && a.orders[0].gid && a.orders[0].gid === b.orders[0].gid) {
            if (a.arrived) b.contact = true;
            if (b.arrived) a.contact = true;
          } else if (sameOwner) {
            if (a.arrived || !a.orders.length) b.contact = b.contact || (b.orders[0] && b.orders[0].k === 'move' && isqrt(dist2(b.x, b.y, a.x, a.y)) < rr);
          }
          const d = isqrt(d2);
          const overlap = rr - d;
          let nx, ny;
          if (d === 0) { nx = ((a.id * 37 + b.id) % 3) - 1 || 1; ny = ((a.id * 17 + b.id) % 3) - 1; [nx, ny] = scaleTo(nx, ny, 1024); }
          else { nx = Math.trunc((dx * 1024) / d); ny = Math.trunc((dy * 1024) / d); }
          const ma = mobility(a), mb = mobility(b);
          let pa = 50, pb = 50;
          if (ma === 0 && mb === 0) continue;
          if (ma === 0) { pa = 0; pb = 100; } else if (mb === 0) { pa = 100; pb = 0; } else if (sameOwner && ma === 2 && mb === 1) { pa = 15; pb = 85; } else if (sameOwner && mb === 2 && ma === 1) { pa = 85; pb = 15; }
          const push = Math.min(overlap, tiles(0.2));
          const ax = Math.trunc((nx * push * pa) / (1024 * 100)), ay = Math.trunc((ny * push * pa) / (1024 * 100));
          const bx = Math.trunc((nx * push * pb) / (1024 * 100)), by = Math.trunc((ny * push * pb) / (1024 * 100));
          nudge(game, a, -ax, -ay);
          nudge(game, b, bx, by);
        }
      }
  }
}
function nudge(game, e, dx, dy) {
  if (dx === 0 && dy === 0) return;
  if (TYPES[e.t].air) { e.x = clamp(e.x + dx, HALF, game.map.w * TILE - HALF); e.y = clamp(e.y + dy, HALF, game.map.h * TILE - HALF); return; }
  const P = nav(game, e); // non-workers are never pushed into a structure; workers only into their own
  if (stepWalkable(P, e.x, e.y, e.x + dx, e.y + dy)) { e.x += dx; e.y += dy; }
  else if (walkAt(P, e.x + dx, e.y)) e.x += dx;
  else if (walkAt(P, e.x, e.y + dy)) e.y += dy;
}
function mobility(e) {
  const o = e.orders[0];
  if (!o) return 1;
  if (o.k === 'hold') return 0;
  if (o.k === 'build' && o.site) return 0;
  if ((o.k === 'attack' || o.k === 'amove') && e.target && e.cd > 0) return 1; // firing units yield a little
  return 2;
}
const gathering = (e) => {
  const o = e.orders[0];
  return !!o && (o.k === 'gather' || o.k === 'return') && isWorker(e);
};

// ------------------------------------------------ economy

function gather(game, e, o) {
  let t = entity(game, o.target);
  const kind = t && t.t === 'ore' ? 1 : 2;
  if (e.carry && o.ph !== 2) o.ph = 2;
  if (o.ph === 2) {
    if (deliver(game, e)) { o.ph = 0; }
    return;
  }
  if (!t || !gatherable(game, e.owner, t)) {
    // node gone: find another ore node nearby
    const lastX = t ? t.x : e.x, lastY = t ? t.y : e.y;
    const n = kind === 1 || !t ? nearestOre(game, lastX, lastY, tiles(10), e.id) : null;
    if (n) { o.target = n.id; o.ph = 0; return; }
    nextOrder(e);
    return;
  }
  e.lastNode = t.id;
  if (o.ph === 0) {
    const T = TYPES[t.t];
    const ext = t.t !== 'ore';
    if (!moveToRect(game, e, t.tx, t.ty, T.size[0], T.size[1], tiles(0.35))) return;
    if (t.occ && t.occ !== e.id && (ext ? entity(game, t.occ) && entity(game, t.occ).inside : occupied(game, t))) {
      if (!ext) {
        const alt = nearestOre(game, t.x, t.y, tiles(6), e.id);
        if (alt && alt.id !== t.id && !(alt.occ && occupied(game, alt))) { o.target = alt.id; return; }
      }
      return; // wait our turn
    }
    t.occ = e.id;
    o.ph = 1;
    e.timer = ext ? RESOURCE.pumpTicks : RESOURCE.mineTicks;
    if (ext) e.inside = true;
    return;
  }
  if (o.ph === 1) {
    if (--e.timer > 0) return;
    finishMining(game, e, t, o);
  }
}

function finishMining(game, e, t, o) {
  t.occ = 0;
  if (t.t === 'ore') {
    const n = Math.min(RESOURCE.oreCarry, t.amount);
    t.amount -= n;
    e.carry = n; e.carryKind = 1;
    if (t.amount <= 0) kill(game, t, -1);
  } else {
    const v = entity(game, t.link);
    const n = v ? Math.min(RESOURCE.fluxCarry, v.amount) : 0;
    if (v) v.amount -= n;
    e.carry = n; e.carryKind = 2;
    e.inside = false;
    if (n === 0) { nextOrder(e); return; }
  }
  o.ph = 2;
}

function insideExtractor(game, e) {
  const o = e.orders[0];
  const t = o && o.k === 'gather' ? entity(game, o.target) : null;
  if (!t) {
    e.inside = false;
    return;
  }
  if (--e.timer > 0) return;
  finishMining(game, e, t, o);
  // pop out on the side facing the drop-off
  const d = nearestDrop(game, e.owner, e.x, e.y);
  if (d) {
    const T = TYPES[t.t];
    const x0 = t.tx * TILE - HALF, x1 = (t.tx + T.size[0]) * TILE + HALF, y0 = t.ty * TILE - HALF, y1 = (t.ty + T.size[1]) * TILE + HALF;
    const nx = clamp(d.x, x0, x1), ny = clamp(d.y, y0, y1);
    if (walkAt(game.P, nx, ny)) { e.x = nx; e.y = ny; e.px = nx; e.py = ny; }
  }
}

/** walk to the nearest drop-off and unload; true when unloaded */
function deliver(game, e) {
  let d = entity(game, e.dropId);
  if (!d || d.owner !== e.owner || (game.tick + e.id) % 40 === 0) {
    d = nearestDrop(game, e.owner, e.x, e.y);
    e.dropId = d ? d.id : 0;
  }
  if (!d) { nextOrder(e); return false; }
  const T = TYPES[d.t];
  if (!moveToRect(game, e, d.tx, d.ty, T.size[0], T.size[1], tiles(0.35))) return false;
  const pl = game.players[e.owner];
  if (e.carryKind === 1) { pl.ore += e.carry; pl.stats.ore += e.carry; } else { pl.flux += e.carry; pl.stats.flux += e.carry; }
  game.events.push({ k: 'deliver', id: e.id, owner: e.owner, kind: e.carryKind, n: e.carry });
  e.carry = 0; e.carryKind = 0;
  return true;
}

function returnCargo(game, e, o) {
  if (!e.carry) { nextOrder(e); return; }
  if (deliver(game, e)) {
    const last = entity(game, e.lastNode);
    nextOrder(e);
    if (!e.orders.length && last && gatherable(game, e.owner, last)) e.orders.push({ k: 'gather', target: last.id, ph: 0 });
  }
}

// ------------------------------------------------ construction / repair

function build(game, e, o) {
  const T = TYPES[o.type];
  const pl = game.players[e.owner];
  const style = FACTIONS[pl.faction].build;
  let site = o.site ? entity(game, o.site) : null;
  if (o.site && (!site || site.done)) { nextOrder(e); return; }
  if (!moveToRect(game, e, o.tx, o.ty, T.size[0], T.size[1], tiles(0.6))) return;
  if (!site) {
    if (!hasTech(game, e.owner, T.req)) { err(game, e.owner, 'Requirements lost'); nextOrder(e); return; }
    if (pl.ore < T.cost.ore || pl.flux < T.cost.flux) { err(game, e.owner, pl.ore < T.cost.ore ? 'Not enough ore' : 'Not enough flux'); nextOrder(e); return; }
    if (!canPlace(game, e.owner, o.type, o.tx, o.ty)) { err(game, e.owner, 'Cannot build there'); nextOrder(e); return; }
    pl.ore -= T.cost.ore; pl.flux -= T.cost.flux;
    site = spawnBuilding(game, o.type, e.owner, o.tx, o.ty, false);
    game.events.push({ k: 'placed', id: site.id, t: site.t, owner: e.owner, x: site.x, y: site.y });
    if (style === 'morph') {
      e.consumed = true;
      kill(game, e, -1);
      return;
    }
    if (style === 'warp') { nextOrder(e); return; }
    o.site = site.id;
  }
  // 'stay': this worker advances construction
  if (style === 'stay') {
    advanceConstruction(game, site);
    if (site.done) nextOrder(e);
  } else nextOrder(e);
}

function repair(game, e, o) {
  const t = entity(game, o.target);
  if (!t || !canRepair(game, e, t)) { nextOrder(e); return; }
  const T = TYPES[t.t];
  const reached = T.size ? moveToRect(game, e, t.tx, t.ty, T.size[0], T.size[1], tiles(0.6)) : (gap(e, t) <= tiles(0.6) || (moveTo(game, e, t.x, t.y, null, tiles(0.6) + T.radius), false));
  if (!reached) return;
  const pl = game.players[e.owner];
  if (game.tick % 10 === 0) {
    if (pl.ore < 1) { err(game, e.owner, 'Not enough ore'); nextOrder(e); return; }
    pl.ore -= 1;
  }
  const time = T.time || sec(30);
  t.hp = Math.min(T.hp, t.hp + Math.max(1, Math.ceil(T.hp / time)));
  if (t.hp >= T.hp) nextOrder(e);
}

// ---------------------------------------------------------------- hashing

const ORDER_CODE = { move: 1, amove: 2, attack: 3, hold: 4, gather: 5, return: 6, build: 7, repair: 8 };

export function hashGame(game) {
  let h = 2166136261;
  h = hmix(h, game.tick);
  h = hmix(h, game.rng.s);
  for (const p of game.players) {
    h = hmix(h, p.ore); h = hmix(h, p.flux); h = hmix(h, p.supply); h = hmix(h, p.supplyCap);
    h = hmix(h, p.up.w * 4 + p.up.a); h = hmix(h, p.alive ? 1 : 0);
    if (p.ai) h = hmix(h, p.ai.rng.s);
    if (p.pulseReady) { h = hmix(h, 0x9e1500 + p.pulseUntil); h = hmix(h, p.pulseReady); } // only after a Rift Pulse
  }
  for (const e of game.ents) {
    h = hmix(h, e.id); h = hmix(h, e.x); h = hmix(h, e.y); h = hmix(h, e.hp); h = hmix(h, e.sh);
    if (e.orders) { h = hmix(h, e.orders.length); if (e.orders[0]) h = hmix(h, ORDER_CODE[e.orders[0].k] || 0); h = hmix(h, e.carry); }
    if (e.queue) { h = hmix(h, e.queue.length); h = hmix(h, e.qprog); h = hmix(h, e.prog); if (e.salv) h = hmix(h, 0x5a1000 + e.salv); }
    if (e.t === 'ore' || e.t === 'vent') h = hmix(h, e.amount);
  }
  return h >>> 0;
}

export { TYPES, FACTIONS, UPGRADES, TILE, TPS };
/** Internal constructors, exported for unit tests only (they bypass every rule check). */
export const _test = { spawnUnit, spawnBuilding, kill, recount };
