// Computer players: a layered script-plus-rules AI (see docs/DESIGN.md §2.7). It runs inside the simulation on every
// client, so it must be deterministic: integers only, randomness from ai.rng, entities read in array order, and its
// only state is ai.mem (plain objects/arrays of integers, strings and booleans). It acts only through issue(cmd), the
// same validated commands a human sends. It reads the whole game state (full map knowledge).
import { TYPES, FACTIONS, UPGRADES, MAX_SUPPLY, hasTech } from './data.js';
import { TILE, isqrt, dist2, rint, sec, scaleTo, makeRng, clamp } from './math.js';
import { nearestWalkable, walkAt } from './path.js';
// game.js imports this module; these bindings are only used inside functions (ESM cycle is safe).
import { canPlace, findPlacement, entity } from './game.js';

// Ticks between two think() calls, by level (a seat's ai.lv.period, which a campaign may tune, wins).
export const AI_PERIOD = { easy: 30, normal: 10, hard: 10 };

const T2 = (n) => n * TILE * n * TILE; // squared tile distance in sub-tile units

// ---------------------------------------------------------------- tuning

const LV = {
  easy: {
    perBase: 11, maxWorkers: 13, perExt: 2, maxExt: 1, extAt: sec(300), maxProd: 2, prodPerHub: 2, qdepth: 1,
    first: sec(480), need: 900, ratio: 0, stage: false, group: 99, expandAt: -1, maxHubs: 1, retreat: false, focus: false,
    towers: 1, towerAt: sec(420), resAt: sec(600), res: ['w1'], resArmy: 0, margin: 2, perProd: 1, bank: 400,
    rebuildHub: true, workerDefense: false, recallPct: 60, adapt: 1, period: AI_PERIOD.easy, prodUp: 100, workUp: 100,
  },
  normal: {
    perBase: 16, maxWorkers: 52, perExt: 3, maxExt: 6, extAt: 0, maxProd: 7, prodPerHub: 3, qdepth: 2,
    first: sec(300), need: 1300, ratio: 13, stage: true, group: 4, expandAt: sec(330), maxHubs: 3, retreat: true, focus: false,
    towers: 9, towerAt: sec(240), resAt: 0, res: ['w1', 'a1', 'w2', 'a2'], resArmy: 16, margin: 3, perProd: 2, bank: 260,
    rebuildHub: true, workerDefense: true, recallPct: 35, adapt: 1, period: AI_PERIOD.normal, prodUp: 100, workUp: 100,
  },
  hard: {
    perBase: 17, maxWorkers: 64, perExt: 3, maxExt: 8, extAt: 0, maxProd: 10, prodPerHub: 4, qdepth: 2,
    first: sec(300), need: 1300, ratio: 13, stage: true, group: 4, expandAt: sec(300), maxHubs: 4, retreat: true, focus: true,
    towers: 9, towerAt: sec(240), resAt: 0, res: ['w1', 'a1', 'w2', 'a2'], resArmy: 16, margin: 3, perProd: 2, bank: 220,
    rebuildHub: true, workerDefense: true, recallPct: 35, adapt: 2, period: AI_PERIOD.hard, prodUp: 100, workUp: 100,
  },
};

// Keys a campaign scenario may override per computer seat (docs/CAMPAIGN.md 5.2). Values must be integers or booleans
// (matching the type of the level's own value); anything else is ignored. The last three are the campaign's
// difficulty levers (CAMPAIGN.md 4.18), and at their defaults they change nothing:
//   period   ticks between two decisions (default AI_PERIOD of the level: 30 easy, 10 normal and hard)
//   prodUp   production uptime in percent: below 100 an army structure that runs empty waits, on average, long enough
//            to be busy only prodUp % of the time (as a person who forgets to queue), and queues one unit at a time
//   workUp   the same for workers at the hubs
export const AI_TUNE_KEYS = ['first', 'need', 'ratio', 'stage', 'group', 'maxWorkers', 'maxProd', 'maxHubs', 'expandAt', 'towers', 'towerAt', 'bank', 'retreat', 'period', 'prodUp', 'workUp'];
const TUNE_MIN = -1, TUNE_MAX = 1000000;
const TUNE_RANGE = { period: [1, 1200], prodUp: [1, 100], workUp: [1, 100] }; // keys with their own range

/**
 * A computer player's state. ai.lv is the level's tuning merged once with the whitelisted `tune` overrides; think()
 * reads only ai.lv. ai.rng and ai.mem are the rest of its lockstep state.
 */
export function newAi(level, seed, seat, tune) {
  const name = Object.prototype.hasOwnProperty.call(LV, level) ? level : 'normal';
  const base = LV[name];
  const lv = { ...base, res: base.res.slice() };
  if (tune && typeof tune === 'object' && !Array.isArray(tune)) {
    for (const k of AI_TUNE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(tune, k)) continue;
      const v = tune[k];
      if (typeof base[k] === 'boolean') { if (typeof v === 'boolean') lv[k] = v; }
      else if (Number.isSafeInteger(v)) lv[k] = clamp(v, ...(TUNE_RANGE[k] || [TUNE_MIN, TUNE_MAX]));
    }
  }
  return { level: name, rng: makeRng(((seed | 0) ^ Math.imul(seat + 1, 0x9e3779b1)) | 0), mem: {}, lv };
}

// Per faction: opening (structures in order), army mix (weights), extra weight per 25 % enemy air / armoured share.
const FX = {
  forge: {
    open: ['f_supply', 'f_barracks', 'f_extract', 'f_barracks', 'f_armory', 'f_supply', 'f_foundry', 'f_extract'],
    openEasy: ['f_supply', 'f_barracks', 'f_extract', 'f_armory', 'f_foundry'],
    mix: { f_rifle: 40, f_gren: 25, f_walker: 25, f_hawk: 10 },
    aa: { f_rifle: 20, f_hawk: 15, f_gren: -10, f_walker: -10 },
    arm: { f_walker: 20, f_rifle: -10 },
    light: { f_gren: 15 },
  },
  thorn: {
    open: ['t_supply', 't_den', 't_extract', 't_den', 't_pool', 't_supply', 't_pit', 't_extract'],
    openEasy: ['t_supply', 't_den', 't_extract', 't_pool', 't_pit'],
    mix: { t_skitter: 30, t_spitter: 35, t_ravager: 25, t_wasp: 10 },
    aa: { t_spitter: 25, t_wasp: 15, t_skitter: -15, t_ravager: -10 },
    arm: { t_ravager: 10, t_skitter: -10 },
    light: { t_ravager: 10 },
  },
  lumen: {
    open: ['l_supply', 'l_sanctum', 'l_extract', 'l_sanctum', 'l_archive', 'l_supply', 'l_extract', 'l_resonator'],
    openEasy: ['l_supply', 'l_sanctum', 'l_extract', 'l_archive', 'l_resonator'],
    mix: { l_warden: 35, l_lancer: 35, l_strider: 20, l_glider: 10 },
    aa: { l_lancer: 25, l_glider: 10, l_warden: -15, l_strider: -10 },
    arm: { l_lancer: 20, l_warden: -10 },
    light: { l_strider: 15, l_warden: 10, l_lancer: -10 },
  },
};

// per-type flags, computed once
const F = {};
for (const [id, T] of Object.entries(TYPES)) {
  const tg = T.tags || [];
  F[id] = {
    worker: tg.includes('worker'), hub: tg.includes('hub'), prod: tg.includes('producer') && !tg.includes('hub'),
    ext: tg.includes('extractor'), tower: tg.includes('tower'), lab: !!T.research, air: !!T.air,
    armored: tg.includes('armored'), value: T.cost ? T.cost.ore + T.cost.flux : 0,
    maxhp: (T.hp || 0) + (T.shields || 0),
  };
}

const pow = (e) => {
  const f = F[e.t];
  return f.maxhp ? Math.floor((f.value * (e.hp + e.sh)) / f.maxhp) : 0;
};
const canHitT = (w, t) => (F[t.t].air ? w.air : w.ground);

// ---------------------------------------------------------------- entry point

export function think(game, seat, ai, issue) {
  const pl = game.players[seat];
  const lv = ai.lv || LV[ai.level] || LV.normal;
  const fx = FX[pl.faction];
  const m = ai.mem;
  if (!m.init) {
    m.init = true;
    m.mode = 'home'; // home | attack | defend
    m.pend = []; // build orders not yet started: {w, t, x, y, at}
    m.need = lv.need; // army power needed to attack
    m.cool = 0; // no attack before this tick
    m.atk = 0; // army power when the attack started
    m.tid = 0; m.tx = 0; m.ty = 0; // attack target
    m.dx = 0; m.dy = 0; m.dt = 0; // defend point, last defend order tick
    m.home = 0; m.rx = 0; m.ry = 0; // home hub and rally point
    m.ff = 0; m.reb = 0; m.waves = 0; m.hm = 0; m.pfail = -1000;
    m.st = 0; m.sx = 0; m.sy = 0; m.st0 = 0; // staging point before an attack
  }
  const S = scan(game, seat);
  if (!S.mine.length) return;
  const ctx = { game, seat, ai, issue, pl, lv, fx, m, S, res: { ore: 0, flux: 0 } };
  idleGc(ctx);
  pending(ctx);
  homeAndRally(ctx);
  workers(ctx);
  trainWorkers(ctx);
  structures(ctx);
  research(ctx);
  trainArmy(ctx);
  army(ctx);
}

// ---------------------------------------------------------------- state summary

function scan(game, seat) {
  const S = {
    workers: [], army: [], mine: [], hubs: [], hubsAll: [], prods: [], exts: [], labs: [], sites: [], towers: [],
    count: {}, qWorkers: 0, sup: {}, armySup: 0, power: 0,
    foes: [], foeBld: [], otherBld: [], foePow: new Array(game.players.length).fill(0), foeAir: 0, foeArm: 0, foeLight: 0, foeSup: 0,
    ore: [], vents: [],
  };
  const myTeam = game.players[seat].team;
  for (const e of game.ents) {
    if (e.dead) continue;
    const T = TYPES[e.t];
    const f = F[e.t];
    if (e.owner < 0) {
      if (e.t === 'ore') { if (e.amount > 0) S.ore.push(e); } else if (e.t === 'vent') S.vents.push(e);
      continue;
    }
    if (e.owner === seat) {
      if (T.kind === 'unit') {
        if (f.worker) S.workers.push(e);
        else if (T.weapon) {
          S.army.push(e);
          S.sup[e.t] = (S.sup[e.t] || 0) + T.supply;
          S.armySup += T.supply;
          S.power += pow(e);
        }
      } else {
        S.mine.push(e);
        S.count[e.t] = (S.count[e.t] || 0) + 1;
        if (f.hub) S.hubsAll.push(e);
        if (f.tower) S.towers.push(e);
        if (!e.done) S.sites.push(e);
        else {
          if (f.hub) S.hubs.push(e);
          if (f.prod) S.prods.push(e);
          if (f.ext) S.exts.push(e);
          if (f.lab) S.labs.push(e);
        }
        for (const q of e.queue) {
          if (F[q].worker) S.qWorkers++;
          else { S.sup[q] = (S.sup[q] || 0) + TYPES[q].supply; S.armySup += TYPES[q].supply; }
        }
      }
    } else if (game.players[e.owner].team !== myTeam) {
      if (T.kind === 'unit') {
        if (T.weapon && !f.worker) {
          S.foes.push(e);
          S.foePow[e.owner] += pow(e);
          S.foeSup += T.supply;
          if (f.air) S.foeAir += T.supply;
          if (f.armored) S.foeArm += T.supply;
          else S.foeLight += T.supply;
        }
      } else { S.foeBld.push(e); S.otherBld.push(e); }
    } else if (T.kind === 'building') S.otherBld.push(e);
  }
  return S;
}

// ---------------------------------------------------------------- pending build orders

function pending(ctx) {
  const { game, m, S, res } = ctx;
  const keep = [];
  for (const p of m.pend) {
    const w = entity(game, p.w);
    if (!w || !w.orders) continue;
    let o = null;
    for (const x of w.orders) if (x.k === 'build' && x.type === p.t && x.tx === p.x && x.ty === p.y) { o = x; break; }
    if (!o || o.site) continue; // started (or dropped)
    if (game.tick - p.at > sec(50)) { ctx.issue({ t: 'stop', ids: [w.id] }); continue; }
    keep.push(p);
    const T = TYPES[p.t];
    res.ore += T.cost.ore; res.flux += T.cost.flux;
    S.count[p.t] = (S.count[p.t] || 0) + 1;
  }
  m.pend = keep;
}

const isPendingWorker = (m, id) => m.pend.some((p) => p.w === id);

// ---------------------------------------------------------------- home base and rally point

function homeAndRally(ctx) {
  const { game, pl, m, S } = ctx;
  let home = null, bd = -1;
  for (const h of S.hubs.length ? S.hubs : S.mine) {
    const d = dist2(h.x, h.y, pl.startX, pl.startY);
    if (!home || d < bd) { home = h; bd = d; }
  }
  ctx.home = home;
  if (home.id === m.home && m.rx && walkAt(game.P, m.rx, m.ry)) return;
  m.home = home.id;
  const [fx, fy] = front(game, home, 9);
  const P = game.P;
  const n = nearestWalkable(P, Math.floor((home.x + fx) / TILE), Math.floor((home.y + fy) / TILE), 10);
  if (n) { m.rx = n[0] * TILE + TILE / 2; m.ry = n[1] * TILE + TILE / 2; } else { m.rx = home.x; m.ry = home.y + 3 * TILE; }
}

/** vector of `len` tiles from building b towards the map centre (sub-tiles) */
function front(game, b, len) {
  const cx = (game.map.w * TILE) / 2, cy = (game.map.h * TILE) / 2;
  if (b.x === cx && b.y === cy) return [len * TILE, 0];
  return scaleTo(cx - b.x, cy - b.y, len * TILE);
}

// ---------------------------------------------------------------- workers

function workers(ctx) {
  const { game, seat, lv, m, S, issue } = ctx;
  // ore nodes per done hub
  const R2 = T2(10);
  const assigned = {}; // target id -> workers gathering it
  for (const w of S.workers) {
    const o = w.orders[0];
    if (o && o.k === 'gather') assigned[o.target] = (assigned[o.target] || 0) + 1;
  }
  const hubInfo = S.hubs.map((h) => ({ h, nodes: [], work: 0, cap: 0 }));
  for (const n of S.ore) {
    let best = null, bd = R2 + 1;
    for (const hi of hubInfo) {
      const d = dist2(n.x, n.y, hi.h.x, hi.h.y);
      if (d < bd) { bd = d; best = hi; }
    }
    if (best) { best.nodes.push(n); best.work += assigned[n.id] || 0; }
  }
  for (const hi of hubInfo) hi.cap = Math.min(lv.perBase, hi.nodes.length * 2);
  ctx.hubInfo = hubInfo;
  // active extractors (vent not empty)
  const active = [];
  for (const x of S.exts) {
    const v = entity(game, x.link);
    if (v && v.amount > 0) active.push(x);
  }
  ctx.activeExts = active;

  const pickNode = (hi) => {
    let best = null, ba = 0, bd = 0;
    for (const n of hi.nodes) {
      const a = assigned[n.id] || 0, d = dist2(n.x, n.y, hi.h.x, hi.h.y);
      if (!best || a < ba || (a === ba && d < bd)) { best = n; ba = a; bd = d; }
    }
    return best;
  };
  const sendTo = (w, node) => {
    issue({ t: 'gather', ids: [w.id], target: node.id });
    assigned[node.id] = (assigned[node.id] || 0) + 1;
  };

  // workers pulled into a fight don't chase far from home
  for (const w of S.workers) {
    const o = w.orders[0];
    if (!o || o.k !== 'attack') continue;
    let near = false;
    for (const hi of hubInfo) if (dist2(w.x, w.y, hi.h.x, hi.h.y) <= T2(12)) { near = true; break; }
    if (!near) { issue({ t: 'stop', ids: [w.id] }); }
  }

  // idle workers -> ore
  for (const w of S.workers) {
    if (w.orders.length || w.inside || isPendingWorker(m, w.id)) continue;
    let best = null, bd = 0;
    for (const hi of hubInfo) {
      if (!hi.nodes.length) continue;
      const spare = hi.work < hi.cap;
      const d = dist2(w.x, w.y, hi.h.x, hi.h.y) + (spare ? 0 : T2(200));
      if (!best || d < bd) { best = hi; bd = d; }
    }
    if (best) { const n = pickNode(best); sendTo(w, n); best.work++; continue; }
    // no ore at any hub: nearest node anywhere within 40 tiles
    let node = null;
    for (const n of S.ore) {
      const d = dist2(n.x, n.y, w.x, w.y);
      if (d <= T2(40) && (!node || d < bd)) { node = n; bd = d; }
    }
    if (node) sendTo(w, node);
  }

  // extractors
  // fewer workers on flux while it piles up unspent
  const perExt = ctx.pl.flux > 700 ? 1 : ctx.pl.flux > 400 ? Math.min(2, lv.perExt) : lv.perExt;
  for (const x of S.exts) {
    let extra = (assigned[x.id] || 0) - (active.includes(x) ? perExt : 0);
    if (extra <= 0) continue;
    for (const w of S.workers) {
      if (extra <= 0) break;
      const o = w.orders[0];
      if (!o || o.k !== 'gather' || o.target !== x.id || w.inside || w.carry) continue;
      let best = null, bd = 0;
      for (const hi of hubInfo) {
        const d = dist2(w.x, w.y, hi.h.x, hi.h.y);
        if (hi.nodes.length && (!best || d < bd)) { best = hi; bd = d; }
      }
      if (!best) break;
      sendTo(w, pickNode(best)); best.work++; extra--;
      assigned[x.id]--;
    }
  }
  if (S.workers.length >= 9) {
    for (const x of active) {
      const have = assigned[x.id] || 0;
      if (have >= perExt) continue;
      const w = nearestOreWorker(ctx, x.x, x.y, T2(25));
      if (w) { issue({ t: 'gather', ids: [w.id], target: x.id }); assigned[x.id] = have + 1; }
    }
  }

  // rebalance between hubs (every 2 s)
  if (hubInfo.length > 1 && game.tick - m.reb >= sec(2)) {
    m.reb = game.tick;
    for (const from of hubInfo) {
      if (from.work <= from.cap + 1) continue;
      for (const to of hubInfo) {
        if (to === from || to.work + 2 > to.cap || !to.nodes.length) continue;
        let moved = 0;
        for (const w of S.workers) {
          if (moved >= 2) break;
          const o = w.orders[0];
          if (!o || o.k !== 'gather' || w.carry || isPendingWorker(m, w.id)) continue;
          if (!from.nodes.some((n) => n.id === o.target)) continue;
          sendTo(w, pickNode(to));
          moved++; from.work--; to.work++;
        }
        break;
      }
    }
  }

  // Forge: resume construction sites whose builder is gone
  if (FACTIONS[ctx.pl.faction].build === 'stay') {
    for (const s of S.sites) {
      let ok = false;
      for (const w of S.workers) {
        for (const o of w.orders) if (o.k === 'build' && (o.site === s.id || (!o.site && o.tx === s.tx && o.ty === s.ty))) { ok = true; break; }
        if (ok) break;
      }
      if (ok) continue;
      const w = nearestOreWorker(ctx, s.x, s.y, T2(60));
      if (w) issue({ t: 'smart', ids: [w.id], x: s.x, y: s.y, target: s.id });
    }
  }
  void seat;
}

/** nearest worker that is mining ore (or idle), not carrying a build order */
function nearestOreWorker(ctx, x, y, maxD2) {
  const { game, m, S } = ctx;
  let best = null, bd = maxD2 + 1, bScore = 0;
  for (const w of S.workers) {
    if (w.inside || isPendingWorker(m, w.id)) continue;
    const o = w.orders[0];
    if (o) {
      if (o.k !== 'gather') continue;
      const t = entity(game, o.target);
      if (!t || t.t !== 'ore') continue;
    }
    const d = dist2(w.x, w.y, x, y);
    const s = d + (w.carry ? T2(3) : 0);
    if (d <= maxD2 && (!best || s < bScore)) { best = w; bd = d; bScore = s; }
  }
  void bd;
  return best;
}

// ---------------------------------------------------------------- uptime (tune keys prodUp, workUp)

const AVG_TIME = {};
/** mean training time (ticks) of what structure type t trains */
function avgTime(t) {
  if (AVG_TIME[t] === undefined) {
    const tr = TYPES[t].trains || [];
    AVG_TIME[t] = tr.length ? Math.floor(tr.reduce((s, u) => s + TYPES[u].time, 0) / tr.length) : 0;
  }
  return AVG_TIME[t];
}

/**
 * Below 100 % uptime a producer that is seen empty waits 0..2W ticks (uniform, from ai.rng) before it may be given
 * work again, W = T * (100 - up) / up with T its mean training time: one unit at a time, it is then busy about up %
 * of the time. m.idle = { [id]: tick from which it may be filled }; an entry goes when the producer is busy or gone.
 * Never called at 100 % (the default), so the default draws nothing from ai.rng.
 */
function idleScan(ctx, list, up) {
  const { m, game, ai } = ctx;
  if (!m.idle) m.idle = {};
  for (const p of list) {
    if (p.queue.length) { delete m.idle[p.id]; continue; }
    if (m.idle[p.id] === undefined) {
      const W = Math.floor((avgTime(p.t) * (100 - up)) / up);
      m.idle[p.id] = game.tick + rint(ai.rng, 2 * W + 1);
    }
  }
}
/** a producer still waiting out its idle time (uptime below 100 %) */
const resting = (ctx, p) => !!ctx.m.idle && ctx.m.idle[p.id] !== undefined && ctx.game.tick < ctx.m.idle[p.id];
const filled = (ctx, p) => { if (ctx.m.idle) delete ctx.m.idle[p.id]; };

/** drop idle entries of producers that are gone (only kept while an uptime key is below 100) */
function idleGc(ctx) {
  const { m, S } = ctx;
  if (!m.idle) return;
  const live = {};
  for (const p of S.prods) if (m.idle[p.id] !== undefined) live[p.id] = m.idle[p.id];
  for (const h of S.hubs) if (m.idle[h.id] !== undefined) live[h.id] = m.idle[h.id];
  m.idle = live;
}

function trainWorkers(ctx) {
  const { game, lv, S, issue, pl } = ctx;
  if (!S.hubs.length) return;
  const slow = lv.workUp < 100;
  if (slow) idleScan(ctx, S.hubs, lv.workUp);
  let target = 0;
  for (const hi of ctx.hubInfo) target += hi.cap;
  target += lv.perExt * ctx.activeExts.length;
  for (const h of S.hubsAll) if (!h.done) target += 4; // pre-build for a new base
  target = Math.min(target, lv.maxWorkers);
  let have = S.workers.length + S.qWorkers;
  const wt = FACTIONS[pl.faction].worker;
  const depth = lv.qdepth >= 2 && !slow ? 2 : 1;
  for (const h of S.hubs) {
    if (have >= target) break;
    if (h.queue.length >= depth || (slow && resting(ctx, h))) continue;
    if (pl.ore - ctx.res.ore < TYPES[wt].cost.ore) break;
    const before = h.queue.length;
    issue({ t: 'train', ids: [h.id], type: wt });
    if (h.queue.length > before) { have++; if (slow) filled(ctx, h); }
  }
  void game;
}

// ---------------------------------------------------------------- structures

function structures(ctx) {
  const { game, lv, fx, S, pl } = ctx;
  const f = FACTIONS[pl.faction];
  const tick = game.tick;
  ctx.saving = false;

  // rebuild a hub when none is left
  if (!S.hubsAll.length) {
    if (lv.rebuildHub && S.workers.length) wantHub(ctx);
    return;
  }

  // supply ahead of need
  let inProg = 0;
  for (const s of S.sites) inProg += TYPES[s.t].provides || 0;
  for (const p of ctx.m.pend) inProg += TYPES[p.t].provides || 0;
  const margin = lv.margin + lv.perProd * S.prods.length + S.hubs.length;
  if (pl.supplyCap + inProg < MAX_SUPPLY && pl.supplyCap + inProg - pl.supply < margin) {
    const pendSup = ctx.m.pend.filter((p) => p.t === f.supply).length;
    if (pendSup < (lv.perProd >= 3 && S.prods.length >= 4 ? 2 : 1)) build(ctx, f.supply);
  }

  // opening build order: the first item not yet satisfied
  const open = ctx.ai.level === 'easy' ? fx.openEasy : fx.open;
  const seen = {};
  let openDone = true;
  for (const t of open) {
    seen[t] = (seen[t] || 0) + 1;
    if ((S.count[t] || 0) < seen[t]) {
      openDone = false;
      if (TYPES[t].tags.includes('extractor') && S.workers.length < 10) break;
      if (tick < lv.extAt && F[t].ext) break;
      build(ctx, t);
      break;
    }
  }
  if (!openDone) return;

  const nExt = S.count[f.extractor] || 0;
  // extractors
  if (tick >= lv.extAt && pl.flux < 350 && nExt < Math.min(lv.maxExt, 2 * S.hubs.length) && S.workers.length >= 8 + 4 * nExt) build(ctx, f.extractor);

  // a tower per base
  if (tick >= lv.towerAt && hasTech(game, ctx.seat, TYPES[f.tower].req)) {
    let n = 0;
    for (const h of S.hubs) {
      if (n >= lv.towers) break;
      n++;
      let has = false;
      for (const t of S.towers) if (dist2(t.x, t.y, h.x, h.y) <= T2(14)) { has = true; break; }
      for (const p of ctx.m.pend) if (p.t === f.tower && dist2(p.x * TILE, p.y * TILE, h.x, h.y) <= T2(15)) has = true;
      if (!has) { build(ctx, f.tower, h); break; }
    }
  }

  // expansion
  if (lv.expandAt >= 0 && S.hubsAll.length < lv.maxHubs && S.hubsAll.length === S.hubs.length && !ctx.m.pend.some((p) => F[p.t].hub)) {
    let cap = 0, work = 0;
    for (const hi of ctx.hubInfo) { cap += hi.cap; work += hi.work; }
    const mined = cap < lv.perBase * S.hubs.length - 4; // bases running dry
    let foe = 0;
    for (const v of S.foePow) if (v > foe) foe = v;
    const time = tick >= lv.expandAt * S.hubs.length && S.armySup >= 8 * S.hubs.length && S.power * 10 >= foe * 8;
    if ((mined || time) && ctx.m.mode !== 'defend') wantHub(ctx);
    void work;
  }

  // more production when the bank is floating
  const maxProd = Math.min(lv.maxProd, lv.prodPerHub * Math.max(1, S.hubs.length));
  let nProd = 0;
  for (const t in S.count) if (F[t].prod) nProd += S.count[t];
  const busy = S.prods.every((p) => p.queue.length > 0);
  const spare = pl.ore - ctx.res.ore;
  if (busy && nProd < maxProd && (spare >= lv.bank || (spare >= 150 && pl.flux >= 350)) && !S.sites.some((s) => F[s.t].prod) && !ctx.m.pend.some((p) => F[p.t].prod)) {
    const t = pickProducer(ctx);
    if (t) build(ctx, t);
  }
}

/** producer type with the most wanted units per existing structure */
function pickProducer(ctx) {
  const { game, seat, S } = ctx;
  const w = mixWeights(ctx);
  let best = null, bs = -1;
  for (const u in w) {
    if (w[u] <= 0) continue;
    for (const p of producers(u)) {
      if (!hasTech(game, seat, TYPES[p].req)) continue;
      let sum = 0, fluxy = false;
      for (const v of TYPES[p].trains) if (w[v] > 0) { sum += w[v]; if (TYPES[v].cost.flux >= 75) fluxy = true; }
      if (fluxy && ctx.pl.flux >= 350) sum *= 2; // banked flux: more structures for flux-heavy units
      const s = Math.floor((sum * 100) / (1 + (S.count[p] || 0)));
      if (s > bs) { bs = s; best = p; }
    }
  }
  return best;
}

const PRODUCERS = {};
function producers(u) {
  if (!PRODUCERS[u]) PRODUCERS[u] = Object.keys(TYPES).filter((k) => TYPES[k].trains && TYPES[k].trains.includes(u));
  return PRODUCERS[u];
}

function wantHub(ctx) {
  const { game, seat, S, pl, m } = ctx;
  const f = FACTIONS[pl.faction];
  let best = null, bd = 0;
  for (const b of game.map.bases) {
    const bx = b.x * TILE, by = b.y * TILE;
    let taken = false;
    for (const e of S.mine) if (dist2(e.x, e.y, bx, by) <= T2(7)) { taken = true; break; }
    if (!taken) for (const e of S.otherBld) if (dist2(e.x, e.y, bx, by) <= T2(F[e.t].hub ? 7 : 4) || (enemyBld(game, seat, e) && dist2(e.x, e.y, bx, by) <= T2(14))) { taken = true; break; }
    if (taken) continue;
    let ore = 0;
    for (const n of S.ore) if (dist2(n.x, n.y, bx, by) <= T2(9)) ore++;
    if (ore < 3) continue;
    const d = dist2(bx, by, pl.startX, pl.startY);
    if (!best || d < bd) { best = b; bd = d; }
  }
  if (!best) return;
  let spot = canPlace(game, seat, f.hub, best.x - 2, best.y - 2) ? [best.x - 2, best.y - 2] : findPlacement(game, seat, f.hub, best.x, best.y, 3, 0);
  if (!spot) return;
  build(ctx, f.hub, null, spot);
  void m;
}

const enemyBld = (game, seat, e) => game.players[e.owner].team !== game.players[seat].team;

/** try to start building `type`; reserves its cost when it can't be afforded yet */
function build(ctx, type, near = null, spot = null) {
  const { game, seat, pl, S, m, issue, res, ai } = ctx;
  const T = TYPES[type];
  if (!hasTech(game, seat, T.req)) return false;
  const afford = pl.ore - res.ore >= T.cost.ore && pl.flux - res.flux >= T.cost.flux;
  if (!afford) {
    // save for it, unless flux is the problem (keep spending ore meanwhile)
    if (pl.flux - res.flux >= T.cost.flux) res.ore += T.cost.ore;
    ctx.saving = true;
    return false;
  }
  if (!spot) {
    if (!F[type].ext && game.tick - m.pfail < sec(3)) return false;
    spot = placeFor(ctx, type, near);
    if (!spot) { if (!F[type].ext) m.pfail = game.tick; return false; }
  }
  const cx = spot[0] * TILE + (T.size[0] * TILE) / 2, cy = spot[1] * TILE + (T.size[1] * TILE) / 2;
  const w = nearestOreWorker(ctx, cx, cy, T2(200));
  if (!w) return false;
  issue({ t: 'build', ids: [w.id], type, tx: spot[0], ty: spot[1] });
  const o = w.orders[0];
  if (!o || o.k !== 'build') return false;
  m.pend.push({ w: w.id, t: type, x: spot[0], y: spot[1], at: game.tick });
  res.ore += T.cost.ore; res.flux += T.cost.flux;
  S.count[type] = (S.count[type] || 0) + 1;
  void ai;
  return true;
}

function placeFor(ctx, type, near) {
  const { game, seat, S, m, ai } = ctx;
  const F0 = F[type];
  if (F0.ext) {
    let best = null, bd = 0;
    for (const v of S.vents) {
      if (v.link || v.amount <= 0) continue;
      if (m.pend.some((p) => p.x === v.tx && p.y === v.ty)) continue;
      for (const h of S.hubs) {
        const d = dist2(v.x, v.y, h.x, h.y);
        if (d <= T2(12) && (!best || d < bd)) { best = v; bd = d; }
      }
    }
    return best && canPlace(game, seat, type, best.tx, best.ty) ? [best.tx, best.ty] : null;
  }
  const hub = near || ctx.home;
  const [fx, fy] = front(game, hub, 1);
  let a, b;
  if (F0.tower) { a = 4; b = 3 * (rint(ai.rng, 3) - 1); }
  else {
    // directions relative to the front: front, front-left, front-right, left, right (never the mineral line behind)
    const dirs = [[6, 0], [5, 4], [5, -4], [1, 6], [1, -6]];
    [a, b] = dirs[rint(ai.rng, 5)];
  }
  const cx = Math.floor((hub.x + fx * a - fy * b) / TILE), cy = Math.floor((hub.y + fy * a + fx * b) / TILE);
  let spot = findSpot(ctx, type, cx, cy, F0.tower ? 5 : 8);
  if (!spot && !F0.tower) spot = findSpot(ctx, type, Math.floor(hub.x / TILE), Math.floor(hub.y / TILE), 15);
  if (!spot && !F0.tower) {
    for (const h of S.hubs) {
      if (h === hub) continue;
      spot = findSpot(ctx, type, Math.floor(h.x / TILE), Math.floor(h.y / TILE), 13);
      if (spot) break;
    }
  }
  return spot;
}

/** spiral search for a free spot with a one-tile gap to other structures, off the mining paths */
function findSpot(ctx, type, cx, cy, maxR) {
  const { game, seat, m } = ctx;
  const [w, h] = TYPES[type].size;
  const P = game.P;
  for (let r = 0; r <= maxR; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx - (w >> 1), ty = cy + dy - (h >> 1);
        if (!padFree(P, tx - 1, ty - 1, w + 2, h + 2)) continue;
        if (!canPlace(game, seat, type, tx, ty)) continue;
        if (overlapsPending(m, type, [tx, ty])) continue;
        if (blocksOre(ctx, [tx, ty], [w, h])) continue;
        return [tx, ty];
      }
  return null;
}

function padFree(P, tx, ty, w, h) {
  if (tx < 0 || ty < 0 || tx + w > P.w || ty + h > P.h) return false;
  for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) if (P.block[y * P.w + x] & 2) return false;
  return true;
}

function overlapsPending(m, type, [tx, ty]) {
  const [w, h] = TYPES[type].size;
  for (const p of m.pend) {
    const [pw, ph] = TYPES[p.t].size;
    if (tx - 1 < p.x + pw && tx + w + 1 > p.x && ty - 1 < p.y + ph && ty + h + 1 > p.y) return true;
  }
  return false;
}

/** true when the rect lies between a hub and one of its ore nodes or vents */
function blocksOre(ctx, [tx, ty], [w, h]) {
  const cx = tx * TILE + (w * TILE) / 2, cy = ty * TILE + (h * TILE) / 2;
  for (const hub of ctx.S.hubsAll) {
    if (dist2(cx, cy, hub.x, hub.y) > T2(9)) continue;
    for (const n of ctx.S.ore) {
      if (dist2(n.x, n.y, hub.x, hub.y) > T2(9)) continue;
      // point-to-segment test (hub -> node), with a 1.5 tile margin
      if (segNear(cx, cy, hub.x, hub.y, n.x, n.y, Math.floor((Math.max(w, h) * TILE) / 2) + TILE + TILE / 2)) return true;
    }
    for (const v of ctx.S.vents) {
      if (dist2(v.x, v.y, hub.x, hub.y) > T2(10)) continue;
      if (segNear(cx, cy, hub.x, hub.y, v.x, v.y, Math.floor((Math.max(w, h) * TILE) / 2) + TILE)) return true;
    }
  }
  return false;
}

function segNear(px, py, ax, ay, bx, by, r) {
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  if (L === 0) return dist2(px, py, ax, ay) <= r * r;
  let num = (px - ax) * dx + (py - ay) * dy;
  if (num < 0) num = 0;
  if (num > L) num = L;
  const qx = ax + Math.trunc((dx * num) / L), qy = ay + Math.trunc((dy * num) / L);
  return dist2(px, py, qx, qy) <= r * r;
}

// ---------------------------------------------------------------- research

function research(ctx) {
  const { game, seat, lv, S, pl, issue, res } = ctx;
  if (game.tick < lv.resAt || S.armySup < lv.resArmy) return;
  for (const lab of S.labs) {
    if (lab.res) continue;
    for (const up of lv.res) {
      const U = UPGRADES[up];
      if (pl.up[U.key] >= U.level || pl.up[U.key] !== U.level - 1 || pl.busy[up]) continue;
      if (pl.ore - res.ore < U.cost.ore || pl.flux - res.flux < U.cost.flux) break;
      issue({ t: 'research', id: lab.id, up });
      break;
    }
  }
  void seat;
}

// ---------------------------------------------------------------- army production

function mixWeights(ctx) {
  const { fx, S } = ctx;
  const w = {};
  for (const u in fx.mix) w[u] = fx.mix[u];
  if (S.foeSup > 0) {
    const air = Math.floor((S.foeAir * 100) / S.foeSup), arm = Math.floor((S.foeArm * 100) / S.foeSup);
    const light = 100 - arm;
    const k = ctx.lv.adapt; // how strongly the mix follows the enemy's
    for (const u in fx.aa) w[u] += Math.floor((fx.aa[u] * air * k) / 25);
    for (const u in fx.arm) w[u] += Math.floor((fx.arm[u] * Math.max(0, arm - 30) * k) / 25);
    for (const u in fx.light) w[u] += Math.floor((fx.light[u] * Math.max(0, light - 50) * k) / 25);
  }
  // spend floating flux on flux-heavy units
  if (ctx.pl.flux >= 400) for (const u in w) if (TYPES[u].cost.flux >= 75) w[u] += 15;
  for (const u in w) if (w[u] < 0) w[u] = 0;
  return w;
}

function trainArmy(ctx) {
  const { game, seat, lv, S, pl, issue, res } = ctx;
  if (!S.prods.length) return;
  const w = mixWeights(ctx);
  const slow = lv.prodUp < 100;
  if (slow) idleScan(ctx, S.prods, lv.prodUp);
  // one free slot per producer; deeper queues only while the bank is large (and never below full uptime)
  for (let round = 0; round < (slow ? 1 : lv.qdepth); round++) {
    if (round > 0 && pl.ore - res.ore < 250) break;
    const cands = [];
    for (const p of S.prods) {
      if (p.queue.length > round || (slow && resting(ctx, p))) continue;
      for (const u of TYPES[p.t].trains) if (w[u] > 0 && hasTech(game, seat, TYPES[u].req)) cands.push([p, u]);
    }
    // greedy by deficit: the most wanted unit first; save for it when ore is short
    while (cands.length) {
      let bi = 0, bs = 0;
      for (let i = 0; i < cands.length; i++) {
        const u = cands[i][1];
        const s = w[u] * (S.armySup + 10) - 100 * (S.sup[u] || 0);
        if (i === 0 || s > bs) { bi = i; bs = s; }
      }
      const [p, u] = cands[bi];
      const T = TYPES[u];
      if (pl.supply + T.supply > pl.supplyCap) return;
      const ore = pl.ore - res.ore, flux = pl.flux - res.flux;
      if (ore >= T.cost.ore && flux >= T.cost.flux) {
        const before = p.queue.length;
        issue({ t: 'train', ids: [p.id], type: u });
        if (p.queue.length > before) { S.sup[u] = (S.sup[u] || 0) + T.supply; S.armySup += T.supply; if (slow) filled(ctx, p); }
        for (let i = cands.length - 1; i >= 0; i--) if (cands[i][0] === p) cands.splice(i, 1);
      } else if (ore >= T.cost.ore) {
        // flux is the bottleneck: try other units
        for (let i = cands.length - 1; i >= 0; i--) if (cands[i][1] === u) cands.splice(i, 1);
      } else {
        res.ore += T.cost.ore;
        res.flux += Math.min(T.cost.flux, Math.max(0, flux));
        for (let i = cands.length - 1; i >= 0; i--) if (cands[i][0] === p) cands.splice(i, 1);
      }
    }
  }
}

// ---------------------------------------------------------------- army control

function army(ctx) {
  const { game, seat, lv, m, S, issue } = ctx;
  const tick = game.tick;

  // rally point for production structures
  const ral = [];
  for (const p of S.prods) if (!p.rally || p.rally.x !== m.rx || p.rally.y !== m.ry) ral.push(p.id);
  if (ral.length) issue({ t: 'rally', ids: ral, x: m.rx, y: m.ry });

  // threats: armed enemy units near my structures
  let threat = 0, tx = 0, ty = 0, td = -1;
  if (S.foes.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of S.mine) { if (b.x < x0) x0 = b.x; if (b.y < y0) y0 = b.y; if (b.x > x1) x1 = b.x; if (b.y > y1) y1 = b.y; }
    const R = 11 * TILE;
    for (const e of S.foes) {
      if (e.x < x0 - R || e.x > x1 + R || e.y < y0 - R || e.y > y1 + R) continue;
      let dmin = -1;
      for (const b of S.mine) {
        const d = dist2(e.x, e.y, b.x, b.y);
        if (dmin < 0 || d < dmin) dmin = d;
      }
      if (dmin > R * R) continue;
      threat += pow(e);
      if (td < 0 || dmin < td) { td = dmin; tx = e.x; ty = e.y; }
    }
  }
  ctx.threat = threat;

  if (lv.workerDefense && threat > 0) workerDefense(ctx, tx, ty);

  // mode transitions
  if (threat > 0) {
    if (m.mode !== 'attack') { m.mode = 'defend'; m.dx = tx; m.dy = ty; }
    else if (threat * 100 >= lv.recallPct * Math.max(1, S.power)) { m.mode = 'defend'; m.dx = tx; m.dy = ty; m.dt = 0; }
  } else if (m.mode === 'defend') {
    m.mode = 'home';
    sendHome(ctx, true);
  }
  if (m.mode === 'defend') { m.dx = tx; m.dy = ty; }

  if (m.mode === 'home') {
    if (readyToAttack(ctx)) startAttack(ctx);
    else if (tick - m.hm >= sec(2)) { m.hm = tick; sendHome(ctx, false); }
  }
  if (m.mode === 'attack') attack(ctx);
  else if (m.mode === 'defend') defend(ctx);
}

function sendHome(ctx, all) {
  const { m, S, issue } = ctx;
  const ids = [];
  for (const u of S.army) {
    if (!all && u.orders.length) continue;
    if (dist2(u.x, u.y, m.rx, m.ry) > T2(7)) ids.push(u.id);
  }
  if (ids.length) issue({ t: 'attack', ids, x: m.rx, y: m.ry });
}

function readyToAttack(ctx) {
  const { game, lv, m, S, pl } = ctx;
  const tick = game.tick;
  if (tick < lv.first || tick < m.cool || !S.army.length) return false;
  if (pl.supply >= 150 || S.power >= 3 * m.need) return true;
  if (S.power < m.need) return false;
  if (!lv.ratio || tick >= sec(900)) return true;
  // compare with the nearest enemy's army
  const tgt = pickTarget(ctx, m.rx, m.ry);
  if (!tgt) return false;
  // their army plus the towers around the target
  let foe = S.foePow[tgt.owner];
  for (const b of S.foeBld) if (F[b.t].tower && b.done && b.owner === tgt.owner && dist2(b.x, b.y, tgt.x, tgt.y) <= T2(14)) foe += 250;
  return S.power * 10 >= foe * lv.ratio;
}

function pickTarget(ctx, x, y) {
  const { S } = ctx;
  let best = null, bd = 0;
  for (const b of S.foeBld) {
    const d = dist2(b.x, b.y, x, y) + (F[b.t].tower ? T2(4) : 0);
    if (!best || d < bd) { best = b; bd = d; }
  }
  return best;
}

function startAttack(ctx) {
  const { m, S } = ctx;
  const t = pickTarget(ctx, m.rx, m.ry);
  if (!t) return;
  m.mode = 'attack';
  m.atk = S.power;
  m.waves++;
  m.st = 0;
  const { game, lv } = ctx;
  const d = isqrt(dist2(t.x, t.y, m.rx, m.ry));
  if (lv.stage && d > 24 * TILE) {
    // gather at a staging point short of the target first, so the army arrives together
    const sx = t.x + Math.trunc(((m.rx - t.x) * 14 * TILE) / d), sy = t.y + Math.trunc(((m.ry - t.y) * 14 * TILE) / d);
    const n = nearestWalkable(game.P, Math.floor(sx / TILE), Math.floor(sy / TILE), 8);
    if (n) {
      m.st = 1; m.sx = n[0] * TILE + TILE / 2; m.sy = n[1] * TILE + TILE / 2; m.st0 = game.tick;
      m.tid = t.id; m.tx = t.x; m.ty = t.y;
      ctx.issue({ t: 'attack', ids: S.army.map((u) => u.id), x: m.sx, y: m.sy });
      return;
    }
  }
  setTarget(ctx, t, true);
}

function setTarget(ctx, t, all) {
  const { m, S, issue } = ctx;
  m.tid = t.id; m.tx = t.x; m.ty = t.y; m.st = 0;
  const ids = [];
  for (const u of S.army) if (all || !u.orders.length) ids.push(u.id);
  if (ids.length) issue({ t: 'attack', ids, x: t.x, y: t.y });
}

function attack(ctx) {
  const { game, lv, m, S, issue } = ctx;
  // wave: units away from home or already marching
  const away = [];
  let wx = 0, wy = 0, wp = 0;
  for (const u of S.army) {
    const o = u.orders[0];
    if (dist2(u.x, u.y, m.rx, m.ry) > T2(12) || (o && (o.k === 'amove' || o.k === 'attack') && o.x !== m.rx)) {
      away.push(u); wx += u.x; wy += u.y; wp += pow(u);
    }
  }
  if (!away.length) {
    if (lv.group >= 99 || !S.army.length) { m.mode = 'home'; m.cool = game.tick + sec(20); return; }
  }
  let t = entity(game, m.tid);
  if (!t) {
    const cx = away.length ? Math.floor(wx / away.length) : m.rx, cy = away.length ? Math.floor(wy / away.length) : m.ry;
    t = pickTarget(ctx, cx, cy);
    if (!t) { m.mode = 'home'; return; }
    setTarget(ctx, t, true);
  }
  if (m.st === 1) {
    // staging: wait until most of the army is there (or 25 s)
    let near = 0;
    for (const u of S.army) if (dist2(u.x, u.y, m.sx, m.sy) <= T2(7)) near++;
    if (near * 10 >= S.army.length * 7 || game.tick - m.st0 > sec(25)) { m.st = 0; setTarget(ctx, t, true); }
    else {
      const idle = S.army.filter((u) => !u.orders.length && dist2(u.x, u.y, m.sx, m.sy) > T2(7)).map((u) => u.id);
      if (idle.length) issue({ t: 'attack', ids: idle, x: m.sx, y: m.sy });
      return;
    }
  }
  // retreat when losing badly
  if (lv.retreat && away.length) {
    const cx = Math.floor(wx / away.length), cy = Math.floor(wy / away.length);
    let local = 0;
    for (const e of S.foes) if (dist2(e.x, e.y, cx, cy) <= T2(11)) local += pow(e);
    for (const b of S.foeBld) if (F[b.t].tower && b.done && dist2(b.x, b.y, cx, cy) <= T2(10)) local += 250;
    if (wp * 2 < m.atk && wp * 10 < local * 7) {
      const ids = away.map((u) => u.id);
      issue({ t: 'move', ids, x: m.rx, y: m.ry });
      m.mode = 'home';
      m.cool = game.tick + sec(30);
      m.need = Math.min(m.need + Math.floor(m.need / 4), lv.need * 3);
      return;
    }
    if (lv.focus) focusFire(ctx, away, cx, cy);
  }
  // reinforcements and idle units
  const idleHome = [], idleAway = [];
  for (const u of S.army) {
    if (u.orders.length) continue;
    if (dist2(u.x, u.y, m.rx, m.ry) <= T2(12)) idleHome.push(u.id); else idleAway.push(u.id);
  }
  if (idleAway.length) issue({ t: 'attack', ids: idleAway, x: t.x, y: t.y });
  if (idleHome.length >= lv.group) issue({ t: 'attack', ids: idleHome, x: t.x, y: t.y });
}

function defend(ctx) {
  const { game, lv, m, S, issue } = ctx;
  const ids = [];
  const fresh = game.tick - m.dt >= sec(2);
  for (const u of S.army) {
    const o = u.orders[0];
    if (!o) { ids.push(u.id); continue; }
    if (!fresh) continue;
    if (o.k === 'move' || (o.k === 'amove' && dist2(o.x, o.y, m.dx, m.dy) > T2(8))) ids.push(u.id);
  }
  if (ids.length) { issue({ t: 'attack', ids, x: m.dx, y: m.dy }); if (fresh) m.dt = game.tick; }
  if (lv.focus) focusFire(ctx, S.army, m.dx, m.dy);
}

/** Hard: concentrate fire on the weakest enemy unit near the fight */
function focusFire(ctx, units, cx, cy) {
  const { game, m, S, issue } = ctx;
  const cur = entity(game, m.ff);
  if (cur && cur.orders && dist2(cur.x, cur.y, cx, cy) <= T2(12)) return;
  let best = null, bh = 0;
  for (const e of S.foes) {
    if (dist2(e.x, e.y, cx, cy) > T2(8)) continue;
    const h = e.hp + e.sh;
    if (!best || h < bh) { best = e; bh = h; }
  }
  m.ff = 0;
  if (!best) return;
  const ids = [];
  for (const u of units) {
    const w = TYPES[u.t].weapon;
    if (!canHitT(w, best)) continue;
    const r = w.range + TILE + TYPES[u.t].radius + (TYPES[best.t].radius || 0);
    if (dist2(u.x, u.y, best.x, best.y) <= r * r) ids.push(u.id);
  }
  if (ids.length >= 2) { issue({ t: 'attack', ids, target: best.id }); m.ff = best.id; }
}

/** with no army at home, nearby workers fight off a small raid */
function workerDefense(ctx, tx, ty) {
  const { m, S, issue } = ctx;
  if (ctx.threat > 260) return;
  for (const u of S.army) if (dist2(u.x, u.y, tx, ty) <= T2(14)) return;
  let tgt = null, bd = 0;
  for (const e of S.foes) {
    if (F[e.t].air) continue;
    const d = dist2(e.x, e.y, tx, ty);
    if (d <= T2(4) && (!tgt || d < bd)) { tgt = e; bd = d; }
  }
  if (!tgt) return;
  const ids = [];
  for (const w of S.workers) {
    if (ids.length >= 5 || w.inside || isPendingWorker(m, w.id)) continue;
    const o = w.orders[0];
    if (o && o.k === 'attack') continue;
    if (dist2(w.x, w.y, tgt.x, tgt.y) <= T2(6)) ids.push(w.id);
  }
  if (ids.length) issue({ t: 'attack', ids, target: tgt.id });
}

