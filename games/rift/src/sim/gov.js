// Base Autonomy (docs/AUTOMATION.md 5, phases A2-A4): the level-1 governor "Upkeep", the level-2 governor "Defend",
// the level-3 governor "Full" with its Surplus switch (Keep, Reinforce, Attack waves), the earmark ledgers inside the seat's one bank ("base funds"), adoption and counting workers by activity, resource
// ownership, the supply rule, Add funds, Take spare workers, the seat's seen memory, and the two automation settings
// (`pref`). Pure and deterministic like the rest of src/sim (integers only, id order, no clock or Math.random); part
// of the lockstep files.
//
// A governor is the seat itself issuing ordinary commands through applyCommand with source 'gov' (7.1): every command
// passes the same validation as a player's, and its refusals are never shown (no `err`). Upkeep never uses ai.js;
// Defend reuses its placement and army production through the seams of 7.1 (baseContext, moneyView, and the issue
// wrapper govIssue here), and sees only what the seat's team has seen (seenRefresh: no map-hack). Full (phase A4) adds
// the base's other producers (up to 3), the faction's lab and tech producers counted across the seat (never a
// duplicate), a 40-supply army, a short research list at the seat's idle labs, and what it does with the units above its
// 12-supply home garrison (fullArmy: keep them, send them to your rally, or attack seen enemy main buildings). game.js
// calls in through hooks only: the three commands (autoCmd, fundCmd, prefCmd), the untag rule of the player's own
// commands (untagFor), step phase 1c (runGovernors) and the clamp at the end of the step (clampAll), the credit in
// deliver() (credit), the governor branch of a placement (govPlaceOk, govPlaced), the tag of a trained worker
// (govSpawned), the hub hook in kill() (govLost), the hub completion (govHubDone), the automatic repair paid by a base
// (govRepairOk, govRepairPay), Back to work (backToWork), and for Defend the unit a governed producer trains
// (govUnit) and a cancel there (govCancel). Every hook that runs inside step() is guarded like a think: an exception
// switches that governor off (deterministically) instead of stopping the game, and fails the test under game.rethrow.
// Nothing here runs, and no state exists, in a game where nobody turns Autonomy on or changes a setting ("unused
// means identical", 8.6): every recorded game keeps its hash.
//
// State (8.2), all integers (or short status strings, never hashed):
//   hub b.gov = { lv, ore, flux, sent, sentF, got, spent, gotF, spentF, res, vents, byYou, tq, adopt, wk, wt, nx, st, sa,
//                 sb, sx, at, mt, kp, gs, gt, thr, hit, pq, rng, mem }
//     lv: 1 Upkeep, 2 Defend, 3 Full; ore, flux: the earmark (base funds), clamped to
//     the bank at every read (clampLedgers); sent, sentF: income above the cap that went to the player's free money;
//     got, spent (gotF, spentF): lifetime credits plus funding, and spending, from the earmark, in ore (flux) (the
//     ledger invariants: spent <= got, spentF <= gotF);
//     res, vents: the base's ore node and vent ids (5.1), cached; byYou: the player set this hub's rally by hand
//     (new workers follow it); tq: the hub's queue head is a worker the governor queued; adopt: workers adopted at
//     switch-on, -1 once the activation message was posted; wk, wt: workers counted by activity and the target;
//     nx: the cost (ore) of the next planned item; st, sa, sb: the status line (code and two numbers, govview.js
//     words it; sx: the type the line names, e.g. the unit in training); at: last "under attack" alert; mt: last
//     "mined out" message; kp: the lower funds cap while the base has nothing to buy (100, or what its builds on the
//     way need; 0: the level's cap, capOf)
//     Defend only (0 or null at Upkeep): gs, gt: garrison supply (units and the item in training) and its target (12);
//     thr: the last think saw enemies near the base (it then thinks every 10 ticks); hit: the tick enemies were last
//     seen inside the base area (0: never; the second tower comes after that); pq: the producer whose queue head the
//     governor put there (the unit is tagged when it comes out); rng: its own random stream (seeded from the game seed
//     and the hub id, hashed); mem: { pend, pfail } the computer's pending-build list for its placements (ai.js)
//     Full only (0 or null below it): sp: the Surplus switch (0 Keep, 1 Reinforce, 2 Attack waves; hashed when set);
//     pqs: the producers whose queue head the governor put there (Full trains at up to 3); as: the army's supply (units
//     and items in training, garrison included, at most GOV.army); ss: the surplus's supply (above the garrison);
//     wv: the wave under way { ids, t, tt, x, y, p0 } (its units, the target main building as seen and its type, the power it left
//     with) or null; wc: no wave before this tick (after one ended); rs: the last research the base started (status);
//     rn: units sent to your rally by Reinforce (lifetime, for the card); rt: the tick of the last send
//     fs: the state signature of the last think that found the base complete, fnt its missing tower ('' none; the early
//     return of fullSpend, not hashed: rebuilt identically by every client)
//   unit or structure gov: the hub id of the base that may give it orders (a tag, 5.4); 0 = none
//   build order gov: the hub id that pays for it at placement
//   player govs: the sorted ids of its governed hubs (null: none); prefs: settings bit field (1 Back to work,
//   2 Idle Engineers repair nearby)
//   player stats.auto (the end screen's line, 7.3; created on first use, never hashed): { hubs: [ids ever governed],
//   peak: the highest level set, ticks: ticks with a base on Autonomy, patrol, guard: your patrol and guard orders }
//   player seen: the seat's seen memory while it has a Defend or Full base (null otherwise; never hashed: replaying the log
//   rebuilds it): { at, units: [{ id, t, x, y, owner, p }] armed enemy units its team sees now, mem: { id: { t, at } }
//   armed enemy units seen in the last 2 minutes (the garrison's mix), bld: { id: { id, t, x, y, owner } } enemy
//   structures seen, until seen destroyed }, refreshed every 100 ticks with vision.js's rules. Threats near a base
//   are not read from it: each think checks the enemies near the hub against the team's sight of that tick (seenNow)
//   game.govN: governed hubs in the game (not hashed: derived; the cheap "any governor?" test of the step)
import { TILE, TPS, isqrt, dist2, sec, tiles, scaleTo, makeRng } from './math.js';
import { TYPES, FACTIONS, MAX_SUPPLY, UPGRADES, hasTech, sightOf, upgradeTier, upgradeTypes } from './data.js';
import { baseContext, moneyView, GOV_AI, ambushMark } from './ai.js';
import { hiddenFrom, ambushAt, veilEver } from './veil.js';

// var without an initializer: a page that loads gov.js first (rooms.js, vision.js) loads game.js through ai.js, and
// game.js calls bindGov before this module's body has run (a let would still be in its temporal dead zone)
var K;
/** game.js hands over the internals the governors need (applyCommand, canPlace, forNear...) once at load */
export function bindGov(kit) { K = kit; }

/** levels of Autonomy: 1 Upkeep, 2 Defend, 3 Full (docs/AUTOMATION.md 5.2) */
export const LEVEL_NAMES = ['Off', 'Upkeep', 'Defend', 'Full'];
/** the highest level built so far (phase A4: Full) */
export const BUILT_LEVEL = 3;
/** the Surplus switch of a Full base (5.2): what it does with the units above its home garrison */
export const SURPLUS_NAMES = ['Keep', 'Reinforce', 'Attack waves'];
/** the lobby setting `setup.auto` (7.3) and the highest level each allows; absent: 'full' (skirmish, tests) */
export const AUTO_SETTINGS = ['off', 'basic', 'limited', 'full'];
export const AUTO_MAX = { off: 0, basic: 1, limited: 2, full: 3 };
/** pref keys and their bits (3.1) */
export const PREFS = { work: 1, repair: 2 };

export const GOV = {
  every: 20, // ticks between two thinks of a governor (offset hub id x 3)
  maxUpkeep: 6, // hubs per player with Upkeep (5.1)
  perNode: 2, oreMax: 16, perExt: 3, // the worker target: min(2 x ore nodes, 16) + 3 x running extractors
  extAt: 6, // ore workers per extractor before one is built (1st at 6, 2nd at 12)
  cap: [0, 300, 600, 1000], capF: [0, 0, 300, 600], // earmark caps per level; above them income is the player's
  step: 100, stepF: 50, // Add funds per press
  reserve: 4, // supply the seat always keeps free: max(4, ceil(cap / 10)) (5.3)
  keep: 100, // the most a base keeps while it has nothing to buy (workers full, supply full); the rest is yours (5.3)
  attackEvery: sec(30), // at most one "under attack" alert per base
  backR: tiles(12), // Back to work: only when a drop-off is this close to the finished site (3.1)
  nodeR: tiles(10), // Take spare workers: the ore nodes of a base without Autonomy (as the computer counts them)
  // Defend (5.2)
  maxDefend: 3, // hubs per player on Defend or Full (5.1)
  garrison: 12, // garrison supply at home
  towers: 2, // towers at most: the first once the garrison has towerAt supply, the second once enemies were seen in the base area (hit)
  towerAt: 6, // garrison supply before the first tower
  defAt: 12, // workers by activity before the base spends on its defence (unless enemies are in its area)
  near: 6, // tiles beyond the base area in which a seen enemy is a threat the garrison goes for
  leash: 10, // tiles beyond the base area: a garrison unit farther out walks home even while there is a threat
  engAt: 8, // Forge: ore workers before one Engineer leaves mining to guard the hub and repair
  everyThreat: 10, // ticks between thinks while enemies are near the base
  holdAt: 12, // the garrison falls back to the hub while its power with its towers' is below the seen threat's x 1.2
  sortieAt: 20, // ...and goes out beyond the area only while its units' own power is at least the threat's x 2
  towerPow: 250, // a finished tower's worth in that comparison (as the computer counts a tower, ai.js)
  holdR: 4, // tiles: a garrison unit this close to the hub with nothing to do stays where it is while holding
  seenEvery: 100, // ticks: the whole-map seen memory (the garrison's mix, tower facing) is refreshed this often
  memFor: sec(120), // an enemy unit seen this long ago leaves the garrison's mix
  // Full (5.2, phase A4)
  army: 40, // army supply at most: the 12-supply home garrison and the surplus
  maxProd: 3, // producers at the base (the lab and the tech producers are counted across the seat)
  t3At: sec(600), // (Deep Tier M6) no tier-3 structure before 10:00, Normal's own time
  resArmy: 8, // army supply before it researches
  waveAt: 16, // Attack waves: surplus supply that launches a wave
  waveBack: 3, // a wave turns home once its power falls below a third of what it left with
  waveCool: sec(30), // ...and the next leaves no sooner than this
  waveStall: sec(90), // a wave that came no closer to its target in this long (and is not there yet) turns home
  waveNear: 12, // tiles from its target: a wave this close is there (fighting), not stalled
  sendAt: 2, // Reinforce: surplus supply sent together (one unit of 2 supply or more goes alone)
};
/** the producer a Defend base builds and trains its garrison at (5.2) */
export const PRODUCER = { forge: 'f_barracks', thorn: 't_den', lumen: 'l_sanctum' };

/** the fog formula (vision.js imports it): tile offset (dx, dy) inside a sight circle of radius r tiles */
export const inCircle = (dx, dy, r) => dx * dx + dy * dy <= r * r + r;
/** point (x, y) inside the sight circle (radius r tiles) of entity e: the same tiles the fog shows (5.1) */
export function inSight(e, r, x, y) {
  return inCircle(Math.floor(x / TILE) - Math.floor(e.x / TILE), Math.floor(y / TILE) - Math.floor(e.y / TILE), r);
}

/**
 * The cap of a base's ore funds now (5.3): the level's cap (300 at Upkeep), but only GOV.keep (100, enough to replace a
 * lost worker, or what its builds on the way still need: g.kp, set by think) while the base has nothing to buy
 * (workers full, supply full), and 0 once it is mined out. Above the cap
 * income goes to your free money, so a full base does not hold 300 ore of yours for the rest of the game.
 */
export function capOf(g) {
  if (g.st === 'mined') return 0;
  return g.kp ? Math.min(g.kp, GOV.cap[g.lv]) : GOV.cap[g.lv];
}
/**
 * The cap of a base's flux funds (5.3): 0 at Upkeep, 300 at Defend; while the base has nothing to buy (g.kp set), only
 * the flux of one replacement unit for its garrison (g.kpF: 0 for an all-ore garrison); 0 once it is mined out
 */
export const capFOf = (g) => (g.st === 'mined' ? 0 : g.kp ? Math.min(g.kpF || 0, GOV.capF[g.lv]) : GOV.capF[g.lv]);

/** a hub with Autonomy on (its b.gov is the governor state; other entities carry a hub id as a tag) */
export const isGov = (b) => !!b && !!b.gov && typeof b.gov === 'object';
const isHub = (e) => !!TYPES[e.t].tags && TYPES[e.t].tags.includes('hub') && TYPES[e.t].kind === 'building';
const isWorkerT = (t) => TYPES[t].tags.includes('worker');
const govHub = (game, id) => { const b = id ? K.entity(game, id) : null; return isGov(b) ? b : null; };
const allowed = (game) => (game.noAuto || game.noGov ? 0 : AUTO_MAX[game.auto] ?? 3);
/** a base's area radius: the hub's own sight (11 tiles on every main building) */
const areaR = (b) => TYPES[b.t].sight;

// ---------------------------------------------------------------- names

const DIRS = ['East', 'South-east', 'South', 'South-west', 'West', 'North-west', 'North', 'North-east'];
/**
 * A base's name by its compass direction from the map centre ("East base", "North-west base", "Central base" within
 * an eighth of the map of the centre), numbered when two of the seat's bases share it (lower id first).
 */
export function baseName(game, b) {
  const name = (e) => {
    const cx = (game.map.w * TILE) / 2, cy = (game.map.h * TILE) / 2;
    const dx = e.x - cx, dy = e.y - cy;
    const near = (Math.min(game.map.w, game.map.h) * TILE) / 8;
    if (dx * dx + dy * dy <= near * near) return 'Central';
    const ax = Math.abs(dx), ay = Math.abs(dy);
    let i;
    if (ay * 1000 <= ax * 414) i = dx > 0 ? 0 : 4;
    else if (ax * 1000 <= ay * 414) i = dy > 0 ? 2 : 6;
    else i = dx > 0 ? (dy > 0 ? 1 : 7) : (dy > 0 ? 3 : 5);
    return DIRS[i];
  };
  const n = name(b);
  let k = 0, same = 0;
  for (const e of game.ents) {
    if (e.dead || e.owner !== b.owner || !isHub(e) || name(e) !== n) continue;
    same++;
    if (e.id < b.id) k++;
  }
  return same > 1 ? `${n} base ${k + 1}` : `${n} base`;
}

// ---------------------------------------------------------------- resources of a base (5.1)

/**
 * The ore nodes and vents of hub b: inside its area (a resource counts if its centre is inside) and nearer b than any
 * other main building of any seat (lowest id on a tie). So bases on Heather Folds 18 tiles apart each own only their
 * resources, and a base never takes the nodes of a main base beside it. -> { res: [ids], vents: [ids] } (id order)
 */
export function baseResources(game, b) {
  const hubs = [];
  // finished main buildings only (b itself also as a site): a fresh site never takes a base's nodes
  for (const e of game.ents) if (!e.dead && e.owner >= 0 && isHub(e) && (e.done || e === b)) hubs.push(e);
  const res = [], vents = [];
  const r = areaR(b);
  for (const o of game.ents) {
    if (o.dead || o.owner >= 0 || (o.t !== 'ore' && o.t !== 'vent')) continue;
    if (!inSight(b, r, o.x, o.y)) continue;
    let best = null, bd = 0;
    for (const h of hubs) {
      const d = dist2(h.x, h.y, o.x, o.y);
      if (!best || d < bd || (d === bd && h.id < best.id)) { best = h; bd = d; }
    }
    if (best !== b) continue;
    (o.t === 'ore' ? res : vents).push(o.id);
  }
  return { res, vents };
}

/** recompute the cached resource lists of every governed hub (a hub set, lost or finished somewhere) */
function refreshLists(game) {
  for (const pl of game.players) {
    if (!pl.govs) continue;
    for (const id of [...pl.govs]) {
      const b = K.entity(game, id);
      if (!isGov(b)) continue;
      safe(game, b, () => {
        const L = baseResources(game, b);
        b.gov.res = L.res; b.gov.vents = L.vents;
      });
    }
  }
}

/**
 * A main building of any seat finished (game.js onBuilt) or died (kill()): it changes which base is nearest to some
 * resources, so every governed base recomputes its lists
 */
export function govHubDone(game) { if (game.govN) refreshLists(game); }

// ---------------------------------------------------------------- ledgers (5.3)

/**
 * Clamp the seat's earmarks to its bank: in pl.govs order, funds = min(funds, what is left of the bank). Runs at every
 * read inside the sim (before Add funds, a think, a placement or repair debit, a credit) and at the end of every step,
 * so the sum of the earmarks never exceeds the bank where it is read. The HUD uses ledgerView (no writes).
 */
export function clampLedgers(game, pl) {
  if (!pl.govs) return;
  let ro = Math.max(0, pl.ore), rf = Math.max(0, pl.flux);
  for (const id of pl.govs) {
    const b = K.entity(game, id);
    if (!isGov(b)) continue;
    const g = b.gov;
    if (g.ore > ro) g.ore = ro;
    if (g.flux > rf) g.flux = rf;
    ro -= g.ore; rf -= g.flux;
  }
}
/** every seat's ledgers at the end of a step */
export function clampAll(game) {
  for (const pl of game.players) {
    if (!pl.govs) continue;
    try {
      clampLedgers(game, pl);
    } catch (ex) {
      if (game.rethrow) throw ex;
      for (const id of [...pl.govs]) { const b = K.entity(game, id); if (isGov(b)) failGov(game, b); }
    }
  }
}

/**
 * The ledgers as the HUD reads them (no writes, so a client can never desync): per governed hub its clamped funds,
 * and the totals. -> { ore, flux, hubs: [{ id, ore, flux }] }
 */
export function ledgerView(game, seat) {
  const pl = game.players[seat];
  const out = { ore: 0, flux: 0, hubs: [] };
  if (!pl || !pl.govs) return out;
  let ro = Math.max(0, pl.ore), rf = Math.max(0, pl.flux);
  for (const id of pl.govs) {
    const b = game.byId.get(id);
    if (!b || b.dead || !isGov(b)) continue;
    const o = Math.min(b.gov.ore, ro), f = Math.min(b.gov.flux, rf);
    ro -= o; rf -= f;
    out.ore += o; out.flux += f;
    out.hubs.push({ id, ore: o, flux: f });
  }
  return out;
}

/** the sum of the seat's earmarks (after a clamp; sim only) */
export function earmarks(game, pl) {
  if (!pl.govs) return 0;
  clampLedgers(game, pl);
  let n = 0;
  for (const id of pl.govs) { const b = K.entity(game, id); if (isGov(b)) n += b.gov.ore; }
  return n;
}

/**
 * Ore the seat's own walking builders still need: its build orders given but not placed (5.3). Orders a base gives
 * (o.gov) are paid from that base's funds, so they are not counted. A scan of the seat's units: the HUD calls this
 * one; the sim calls committedNow.
 */
export function committed(game, seat) {
  let n = 0;
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.orders) continue;
    for (const o of e.orders) if (o.k === 'build' && !o.site && !o.gov && TYPES[o.type]) n += TYPES[o.type].cost.ore;
  }
  return n;
}
/**
 * committed() for the sim, computed at most once per seat and tick (BACKLOG: the scan on every call). The cache is
 * derived state, not hashed and not enumerable; only the sim fills it (a HUD read could fill it at another moment on
 * each client, and the sim would then read a different value: a desync), so the HUD calls committed().
 */
export function committedNow(game, seat) {
  let c = game._cm;
  if (!c) {
    c = { t: -1, v: game.players.map(() => -1) };
    Object.defineProperty(game, '_cm', { value: c, writable: true, enumerable: false, configurable: true });
  }
  if (c.t !== game.tick) { c.t = game.tick; c.v.fill(-1); }
  if (c.v[seat] < 0) c.v[seat] = committed(game, seat);
  return c.v[seat];
}

/**
 * What hub b may spend now (5.3): at most its funds, and at most the bank less the player's committed builds and the
 * earmarks of lower-id hubs. A view: the base keeps its funds and waits. -> { ore, flux }
 */
function spendable(game, pl, b, cm) {
  clampLedgers(game, pl);
  let lo = 0, lf = 0;
  for (const id of pl.govs) {
    if (id >= b.id) break;
    const h = K.entity(game, id);
    if (isGov(h)) { lo += h.gov.ore; lf += h.gov.flux; }
  }
  return { ore: Math.max(0, Math.min(b.gov.ore, pl.ore - cm - lo)), flux: Math.max(0, Math.min(b.gov.flux, pl.flux - lf)) };
}

/** ore or flux delivered at drop-off d (deliver()): its base's funds take it up to the cap; the rest goes to your free money (counted as "To your bank") */
export function credit(game, d, kind, n) {
  const g = d.gov;
  if (!g || typeof g !== 'object' || n <= 0) return;
  safe(game, d, () => {
    clampLedgers(game, game.players[d.owner]);
    if (kind === 1) {
      const add = Math.max(0, Math.min(n, capOf(g) - g.ore));
      g.ore += add; g.got += add; g.sent += n - add;
    } else {
      const add = Math.max(0, Math.min(n, capFOf(g) - g.flux));
      g.flux += add; g.gotF += add; g.sentF += n - add;
    }
  });
}
/** take `ore` and `flux` from hub b's funds (a spend the governor made; the clamp before it keeps them within the funds) */
function debit(b, ore, flux = 0) {
  const g = b.gov;
  const o = Math.min(Math.max(0, ore), g.ore), f = Math.min(Math.max(0, flux), g.flux);
  g.ore -= o; g.flux -= f;
  g.spent += o; g.spentF += f;
}

/**
 * Run a governor hook that runs inside step() (credit, placement, a trained unit, hub loss, the resource lists...):
 * an exception switches hub b's governor off with one message, like an exception in its think (5.5), instead of
 * stopping the game for every client; under game.rethrow (tests) it surfaces. -> fn's value, or dflt after an error
 */
function safe(game, b, fn, dflt) {
  try {
    return fn();
  } catch (ex) {
    if (game.rethrow) throw ex;
    if (isGov(b)) failGov(game, b);
    return dflt;
  }
}
/** a governor whose code failed is switched off: released if that works, else just removed (one message either way) */
function failGov(game, b) {
  try {
    govOff(game, b, 2);
  } catch {
    const pl = game.players[b.owner];
    const id = b.id;
    b.gov = 0;
    for (const e of game.ents) if (e.gov === id) e.gov = 0; // no tag outlives its base (the Army key would skip it)
    if (pl.govs && pl.govs.includes(id)) { // govOff may have taken it off the list before it failed
      pl.govs = pl.govs.filter((x) => x !== id);
      if (!pl.govs.length) pl.govs = null;
      game.govN = Math.max(0, (game.govN || 0) - 1);
    }
    game.events.push({ k: 'gov', m: 'error', owner: b.owner, id, x: b.x, y: b.y });
  }
}

// ---------------------------------------------------------------- commands

/** own main buildings named by ids (finished or under construction) */
function ownHubs(game, seat, ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  const out = [];
  for (const id of list.slice(0, 255)) {
    const e = Number.isInteger(id) && id > 0 ? K.entity(game, id) : null;
    if (e && e.owner === seat && e.queue && isHub(e) && !out.includes(e)) out.push(e);
  }
  return out.sort((a, b) => a.id - b.id);
}

/**
 * Why `seat` cannot set level lv on hub b, or '' (the card asks the same question): the battle (noAuto, noGov), the
 * lobby setting, the levels built so far, salvage, the 6-hub limit.
 */
export function autoBlock(game, seat, b, lv) {
  const pl = game.players[seat];
  if (!pl || !b || b.dead || b.owner !== seat || !isHub(b)) return 'Choose your main building';
  if (game.noAuto || game.noGov) return 'Autonomy is not available in this battle';
  if (lv === 0) return '';
  if (allowed(game) === 0) return 'Autonomy is off in this game';
  if (lv > allowed(game)) return `${LEVEL_NAMES[lv]} is not allowed in this game`;
  if (lv > BUILT_LEVEL) return `${LEVEL_NAMES[lv]} comes in a later update`;
  if (b.salv) return `${FACTIONS[pl.faction].salvage} in progress`;
  // each limit counts the bases at the target level only: a hub switched on straight at Defend needs a free Defend
  // place (not an Upkeep one), and lowering a Defend base to Upkeep needs a free Upkeep place
  const at = isGov(b) ? b.gov.lv : 0;
  const count = (f) => { let n = 0; if (pl.govs) for (const id of pl.govs) { const h = K.entity(game, id); if (isGov(h) && f(h.gov.lv)) n++; } return n; };
  if (lv >= 2 && at < 2 && count((l) => l >= 2) >= GOV.maxDefend) return `At most ${GOV.maxDefend} bases on Defend or Full`;
  if (lv === 1 && at !== 1 && count((l) => l === 1) >= GOV.maxUpkeep) return `At most ${GOV.maxUpkeep} bases on Upkeep`;
  return '';
}

/**
 * { t: 'auto', ids, lv } (the target level: 0 Off, 1 Upkeep, 2 Defend, 3 Full), { t: 'auto', ids, take: 1 } (Take
 * spare workers) or { t: 'auto', ids, surplus } (the Surplus switch of Full bases: 0 Keep, 1 Reinforce, 2 Attack
 * waves; 8.1). Each carries the target state, so two presses in one turn never cancel out.
 */
export function autoCmd(game, seat, c) {
  const hubs = ownHubs(game, seat, c.ids);
  if (!hubs.length) return;
  if (game.noAuto || game.noGov) return K.err(game, seat, 'Autonomy is not available in this battle');
  if (c.take === 1 || c.take === true) {
    if (!allowed(game)) return K.err(game, seat, 'Autonomy is off in this game'); // the rule rooms.js checks (7.3)
    return takeCmd(game, seat, hubs[0]);
  }
  if (c.surplus !== undefined) {
    const sp = c.surplus;
    if (!Number.isInteger(sp) || sp < 0 || sp > 2) return;
    // Attack waves only when the lobby allows Full (it always does where a base can be Full; rooms.js checks the same)
    if (allowed(game) < 3) return K.err(game, seat, 'Surplus is for Full bases, which this game does not allow');
    const full = hubs.filter((b) => isGov(b) && b.gov.lv >= 3);
    if (!full.length) return K.err(game, seat, 'Surplus is for bases on Full');
    for (const b of full) {
      const g = b.gov;
      if (g.sp === sp) continue;
      g.sp = sp;
      // a wave under way comes home when the switch leaves Attack waves (its units are surplus at home again)
      if (sp !== 2 && g.wv) safe(game, b, () => waveEnd(game, game.players[seat], b, true));
    }
    return;
  }
  const lv = c.lv;
  if (!Number.isInteger(lv) || lv < 0 || lv > 3) return;
  for (const b of hubs) {
    if (lv === 0) { if (isGov(b)) govOff(game, b, 1); continue; }
    if (isGov(b) && b.gov.lv === lv) { b.gov.byYou = 0; continue; } // set again: the governor manages the rally again
    const why = autoBlock(game, seat, b, lv);
    if (why) { K.err(game, seat, why); return; }
    if (isGov(b)) govLevel(game, b, lv);
    else govOn(game, b, lv);
  }
}

function govOn(game, b, lv) {
  const pl = game.players[b.owner];
  const L = baseResources(game, b);
  b.gov = { lv, ore: 0, flux: 0, sent: 0, sentF: 0, got: 0, spent: 0, gotF: 0, spentF: 0, res: L.res, vents: L.vents, byYou: 0, tq: 0, adopt: 0, wk: 0, wt: 0, nx: 0, st: 'start', sa: 0, sb: 0, sx: '', at: -100000, mt: -100000, kp: 0, kpF: 0,
    gs: 0, gt: 0, thr: 0, hit: 0, pq: 0, rng: null, mem: null, ab: 0, au: 0,
    sp: 0, pqs: null, as: 0, ss: 0, wv: null, wc: 0, rs: '', rn: 0, rt: -100000, fs: '', fnt: '' };
  if (lv >= 2) defendOn(game, b);
  autoStat(pl, b.id, lv);
  pl.govs = pl.govs ? [...pl.govs, b.id].sort((x, y) => x - y) : [b.id];
  game.govN = (game.govN || 0) + 1;
  refreshLists(game);
  // adoption at switch-on (5.3): workers gathering at the base's resources, or idle in its area at this moment
  const own = resOwner(game, pl);
  let n = 0;
  for (const e of game.ents) {
    if (e.dead || e.owner !== b.owner || !e.orders || !isWorkerT(e.t)) continue;
    const o = e.orders[0];
    const at = o ? (o.k === 'gather' ? own.get(o.target) : 0) : (!e.inside && inSight(b, areaR(b), e.x, e.y) ? b.id : 0);
    if (at === b.id) { e.gov = b.id; n++; }
  }
  b.gov.adopt = n;
}

/** Off (or salvage, an error): everything of the base untagged, its pending builds dropped, the funds released */
export function govOff(game, b, why = 1) {
  if (!isGov(b)) return;
  const pl = game.players[b.owner];
  const id = b.id;
  const r = releaseBase(game, b.owner, id, false);
  b.gov = 0;
  pl.govs = pl.govs.filter((x) => x !== id);
  if (!pl.govs.length) pl.govs = null;
  game.govN = Math.max(0, (game.govN || 0) - 1);
  seenDrop(game, pl);
  refreshLists(game);
  if (why === 2) game.events.push({ k: 'gov', m: 'error', owner: b.owner, id, x: b.x, y: b.y });
  else if (r.units) game.events.push({ k: 'gov', m: 'lower', owner: b.owner, id, lv: 0, n: r.units, x: b.x, y: b.y }); // "Autonomy off: 8 units are yours"
}

/**
 * Defend's own state on hub b (raised to Defend or Full, or switched on at either): its random stream and pending
 * builds; and adoption at that moment (adopt).
 */
function defendOn(game, b) {
  const g = b.gov;
  g.gs = 0; g.gt = GOV.garrison; g.thr = 0; g.hit = 0; g.pq = 0;
  g.rng = makeRng((game.seed ^ Math.imul(b.id + 7, 0x2c1b3c6d)) | 0);
  g.mem = { pend: [], pfail: -1000 };
  adopt(game, b);
}

/**
 * Adoption when Defend or Full starts (5.5), as for workers: your structures of the kinds the level builds that stand
 * in the base area and belong to no base (Defend: one producer of the faction's basic type; Full: up to 3 producers of
 * any type; up to two towers; lowest id first), and your idle armed units in the area up to the garrison's 12 supply
 * (Full: its 40-supply army), never a Heliostat (you switch its form). What the base already holds counts first (raised from Defend to Full). So switching it
 * off and on again, or onto a base where you built a Barracks, takes back what is there instead of building and
 * training it twice. Counted for the activation line (ab, au). Labs stay untagged: the base uses any of the seat's.
 */
function adopt(game, b) {
  const g = b.gov;
  const full = g.lv >= 3;
  const pl = game.players[b.owner];
  const pT = PRODUCER[pl.faction], r = areaR(b);
  let prod = 0, towers = 0, sup = 0, ab = 0, au = 0;
  for (const e of game.ents) {
    if (e.dead || e.gov !== b.id) continue;
    if (!e.orders) { if (prodType(e.t)) prod++; else if (towerType(e.t)) towers++; } else if (!isWorkerT(e.t) && TYPES[e.t].weapon) sup += TYPES[e.t].supply;
  }
  const maxP = full ? GOV.maxProd : 1, maxS = full ? GOV.army : GOV.garrison;
  for (const e of game.ents) {
    if (e.dead || e.owner !== b.owner || e.gov || e.inside || !inSight(b, r, e.x, e.y)) continue;
    const T = TYPES[e.t];
    if (!e.orders) {
      if (e.salv || T.kind !== 'building') continue;
      if ((full ? prodType(e.t) : e.t === pT) && prod < maxP) { prod++; e.gov = b.id; ab++; } else if (towerType(e.t) && towers < GOV.towers) { towers++; e.gov = b.id; ab++; }
      continue;
    }
    if (e.orders.length || !T.weapon || isWorkerT(e.t) || sup + T.supply > maxS) continue;
    // a unit whose form you switch by hand (a Heliostat, folded or unfolded) stays yours: the garrison would fold it
    // and never unfold it again (M6 review)
    if (T.mode && !T.mode.auto) continue;
    // a capital (M7) stays yours too: a governor never casts its power and never trains one (decision 13)
    if (T.limit) continue;
    sup += T.supply; e.gov = b.id; au++;
  }
  g.ab = ab; g.au = au;
}
/** a producer other than a main building (Barracks, Foundry, Spawning Den, Sanctum...) */
const prodType = (t) => !!TYPES[t] && TYPES[t].kind === 'building' && TYPES[t].tags.includes('producer') && !TYPES[t].tags.includes('hub')
  && !TYPES[t].trains.every((u) => TYPES[u].limit); // (M7: the Crane Hall trains only the Dockbarge, which Full never trains)
/** a tower (Gun Turret, Thorn Spine, Obelisk) */
const towerType = (t) => !!TYPES[t] && TYPES[t].kind === 'building' && TYPES[t].tags.includes('tower') && !TYPES[t].tags.includes('hub');
/**
 * A structure type Full counts across the whole seat (5.2, "tech and lab structures"): the faction's lab and every
 * producer other than its basic one (Armory, Foundry, Airstrip; Mutation Pool, Bone Pit, Wasp Spire; Archive,
 * Resonator, Skyloom). A base never builds one while the seat has one, finished, under construction or ordered.
 */
export function techType(fac, t) {
  const T = TYPES[t];
  if (!T || T.kind !== 'building' || T.faction !== fac || t === PRODUCER[fac]) return false;
  return t === FACTIONS[fac].lab || !!T.research || prodType(t);
}

/** the end screen's Autonomy line (7.3): a level set on hub id (never hashed; created on first use) */
function autoStat(pl, id, lv) {
  const A = pl.stats.auto || (pl.stats.auto = { hubs: [], peak: 0, ticks: 0, patrol: 0, guard: 0 });
  if (!A.hubs.includes(id)) A.hubs.push(id);
  if (lv > A.peak) A.peak = lv;
}
/** ...and a patrol or guard order of yours (game.js) */
export function autoOrderStat(pl, k) {
  const A = pl.stats.auto || (pl.stats.auto = { hubs: [], peak: 0, ticks: 0, patrol: 0, guard: 0 });
  A[k]++;
}

/**
 * A governed base changes level (5.5). Raised: Defend's state starts (from Upkeep), adoption runs with the new level's
 * limits, and the activation line follows at the next think. Lowered: the units and structures the lower level does not
 * use are untagged and handed to you (Defend keeps one basic producer, two towers and a 12-supply garrison, lowest ids
 * first; Upkeep keeps none of them): units at home idle, units away (a wave) with their orders; pending builds of
 * kinds the lower level does not build are dropped; the funds above the lower caps go to your free money. Workers stay.
 */
function govLevel(game, b, lv) {
  const g = b.gov;
  const pl = game.players[b.owner];
  autoStat(pl, b.id, lv);
  if (lv > g.lv) {
    const was = g.lv;
    g.lv = lv;
    if (was < 2) defendOn(game, b);
    else adopt(game, b); // Defend to Full: more producers and units join
    g.adopt = 0; // the activation line once more (5.7): what the new level will add
    return;
  }
  const id = b.id;
  const pT = PRODUCER[pl.faction];
  /** what level lv builds or keeps (besides workers): extractors and supply always; Defend its producer and towers */
  const keepsType = (t) => !!TYPES[t] && (TYPES[t].tags.includes('extractor') || t === FACTIONS[pl.faction].supply || (lv >= 2 && (t === pT || towerType(t))));
  const homeR = tiles(areaR(b) + GOV.leash);
  let units = 0, prods = 0, towers = 0, sup = 0;
  for (const e of game.ents) {
    if (e.dead || e.owner !== b.owner) continue;
    // research a Full base started at your lab goes on as yours (the button no longer names the base)
    if (lv < 3 && e.res && e.res.gov === id) e.res.gov = 0;
    if (e.orders) {
      // its pending builds of other kinds are dropped (an extractor or supply build of the lower level goes on)
      let first = false;
      for (let i = e.orders.length - 1; i >= 0; i--) {
        const o = e.orders[i];
        if (o.k === 'build' && o.gov === id && !o.site && !keepsType(o.type)) { e.orders.splice(i, 1); if (i === 0) first = true; }
      }
      if (first) { e.target = 0; e.arrived = false; e.stuck = 0; if (!e.orders.length) { e.anchorX = e.x; e.anchorY = e.y; } }
    }
    if (e.gov !== id) continue;
    if (!e.orders) {
      // its structures: Defend keeps one basic producer and two towers; everything else is yours
      if (!keepsType(e.t) || (e.t === pT && prods++ >= 1) || (towerType(e.t) && towers++ >= GOV.towers)) e.gov = 0;
      continue;
    }
    if (isWorkerT(e.t)) {
      // the guard Engineer goes back to work (the base sends idle workers to its ore); Defend keeps it
      if (lv < 2 && e.orders.some((o) => o.k === 'guard')) { e.orders.length = 0; e.target = 0; e.anchorX = e.x; e.anchorY = e.y; }
      continue;
    }
    // Defend keeps a 12-supply garrison of the units at home (lowest ids first)
    const home = dist2(e.x, e.y, b.x, b.y) <= homeR * homeR;
    if (lv >= 2 && home && TYPES[e.t].weapon && sup + TYPES[e.t].supply <= GOV.garrison) { sup += TYPES[e.t].supply; continue; }
    e.gov = 0;
    // handed to you idle (a unit away on a wave keeps its orders; a guard of the hub stops)
    if (home || e.orders.some((o) => o.k === 'guard' && o.target === id)) { e.orders.length = 0; e.target = 0; e.arrived = false; e.anchorX = e.x; e.anchorY = e.y; if (e.castAt) e.castAt = 0; }
    units++;
  }
  g.lv = lv;
  // the item Full queued at the producer Defend keeps stays the garrison's (Defend tracks it as pq): its unit joins the
  // garrison instead of coming out idle and untagged after base funds paid for it
  if (lv >= 2 && g.pqs) {
    const pq = g.pq ? K.entity(game, g.pq) : null;
    if (!pq || pq.gov !== id || !pq.queue.length) {
      g.pq = 0;
      for (const pid of g.pqs) { const p = K.entity(game, pid); if (p && p.gov === id && p.queue.length) { g.pq = pid; break; } }
    }
  }
  // Full's own state goes (lowered to Defend or Upkeep)
  g.sp = 0; g.pqs = null; g.as = 0; g.ss = 0; g.wv = null; g.wc = 0; g.rs = ''; g.fs = ''; g.fnt = '';
  if (lv < 2) { g.gs = 0; g.gt = 0; g.thr = 0; g.hit = 0; g.pq = 0; g.rng = null; g.mem = null; }
  else g.mem.pend = g.mem.pend.filter((p) => keepsType(p.t));
  g.sx = '';
  clampLedgers(game, pl);
  if (g.ore > capOf(g)) g.ore = capOf(g);
  if (g.flux > capFOf(g)) g.flux = capFOf(g);
  seenDrop(game, pl);
  game.events.push({ k: 'gov', m: 'lower', owner: b.owner, id, lv, n: units, x: b.x, y: b.y });
}
/** the seat's seen memory goes once no base of it is on Defend (nothing is left behind by a game that tried it) */
function seenDrop(game, pl) {
  if (!pl.seen) return;
  if (pl.govs) for (const id of pl.govs) { const h = K.entity(game, id); if (isGov(h) && h.gov.lv >= 2) return; }
  pl.seen = null;
}

/** untag what base `id` commands; drop the builds it has not placed; `home`: send its workers to another base */
function releaseBase(game, seat, id, home) {
  let sent = 0, units = 0;
  // switched off: units at home are handed to you idle; a Full base's units away (a wave) keep their orders, as when the
  // level is lowered (govLevel)
  const hb = home ? null : K.entity(game, id);
  const homeR = hb ? tiles(areaR(hb) + GOV.leash) : 0;
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat) continue;
    // research a Full base started at your lab goes on as yours (the button no longer names the base)
    if (e.res && e.res.gov === id) e.res.gov = 0;
    if (e.orders) {
      // its pending builds (not placed yet) are dropped silently: a dead or switched-off base never spends your money
      let first = false;
      for (let i = e.orders.length - 1; i >= 0; i--) {
        const o = e.orders[i];
        if (o.k === 'build' && o.gov === id && !o.site) { e.orders.splice(i, 1); if (i === 0) first = true; }
      }
      if (first) { e.target = 0; e.arrived = false; e.stuck = 0; if (!e.orders.length) { e.anchorX = e.x; e.anchorY = e.y; } }
    }
    if (e.gov !== id) continue;
    e.gov = 0;
    if (!e.orders) continue;
    if (!isWorkerT(e.t)) {
      // a Defend garrison switched off (Off, salvage, an error) is handed to you idle, as when the level is lowered
      // (5.5); its orders were the base's. After a hub loss it keeps them (a guard of the dead hub just stands)
      const away = hb && dist2(e.x, e.y, hb.x, hb.y) > homeR * homeR && !e.orders.some((o) => o.k === 'guard' && o.target === id);
      if (!home && !away && e.orders.length) { e.orders.length = 0; e.target = 0; e.arrived = false; e.anchorX = e.x; e.anchorY = e.y; if (e.castAt) e.castAt = 0; }
      units++;
      continue;
    }
    // the guard Engineer of a Defend base (Forge) goes back to mining like the other workers ("workers keep mining")
    const eng = !e.inside && e.orders.some((o) => o.k === 'guard' && o.target === id);
    if (eng) {
      const node = otherNode(game, seat, e, home ? id : 0, true);
      e.orders.length = 0; e.target = 0; e.arrived = false; e.anchorX = e.x; e.anchorY = e.y;
      if (node) e.orders.push({ k: 'gather', target: node.id, ph: 0 });
      if (home) sent++;
      continue;
    }
    if (home && !e.inside) {
      const o = e.orders[0];
      if (!o || o.k === 'gather' || o.k === 'return') {
        const node = otherNode(game, seat, e, id, true);
        e.orders.length = 0; e.target = 0;
        if (node) e.orders.push({ k: 'gather', target: node.id, ph: 0 });
        sent++;
      }
    }
  }
  return { sent, units };
}

/** { t: 'fund', ids, ore, flux } (8.1): free money into the base funds, split evenly, remainder to the lowest id */
export function fundCmd(game, seat, c) {
  const pl = game.players[seat];
  const hubs = ownHubs(game, seat, c.ids).filter(isGov);
  if (!hubs.length) return;
  const ore = Number.isInteger(c.ore) && c.ore > 0 ? Math.min(c.ore, 100000) : 0;
  const flux = Number.isInteger(c.flux) && c.flux > 0 ? Math.min(c.flux, 100000) : 0;
  if (!ore && !flux) return;
  clampLedgers(game, pl);
  let sumO = 0, sumF = 0;
  for (const id of pl.govs) { const h = K.entity(game, id); if (isGov(h)) { sumO += h.gov.ore; sumF += h.gov.flux; } }
  let freeO = Math.max(0, pl.ore - sumO - committedNow(game, seat)), freeF = Math.max(0, pl.flux - sumF);
  const n = hubs.length;
  let added = 0, room = 0;
  hubs.forEach((b, i) => {
    const g = b.gov;
    const so = Math.floor(ore / n) + (i < ore % n ? 1 : 0), sf = Math.floor(flux / n) + (i < flux % n ? 1 : 0);
    room += capOf(g) - g.ore + (flux ? capFOf(g) - g.flux : 0);
    const ao = Math.max(0, Math.min(so, freeO, capOf(g) - g.ore));
    const af = Math.max(0, Math.min(sf, freeF, capFOf(g) - g.flux));
    g.ore += ao; g.flux += af; g.got += ao; g.gotF += af;
    freeO -= ao; freeF -= af; added += ao + af;
  });
  if (!added) K.err(game, seat, room <= 0 ? 'Base funds are full' : 'No free money to add');
}

/** { t: 'pref', k, on } (3.1): a setting of the seat, as the target state */
export function prefCmd(game, seat, c) {
  if (game.noAuto) return;
  const bit = typeof c.k === 'string' && Object.hasOwn(PREFS, c.k) ? PREFS[c.k] : 0;
  if (!bit || (c.on !== true && c.on !== false)) return;
  const pl = game.players[seat];
  pl.prefs = c.on ? (pl.prefs | bit) : (pl.prefs & ~bit);
}

/**
 * Which of the player's own commands take a unit away from its base (5.4): any command naming tagged units in `ids`
 * untags them, except a gather onto their own base's resources (and Return cargo), which keeps the tag. Called for
 * source 'you' only (game.js), so the computer, a caretaker and the governors never untag.
 */
export function untagFor(game, seat, c) {
  if (!Array.isArray(c.ids) || c.t === 'return' || c.t === 'auto' || c.t === 'fund' || c.t === 'pref') return;
  let own = null;
  for (const id of c.ids.slice(0, 255)) {
    const e = Number.isInteger(id) && id > 0 ? K.entity(game, id) : null;
    if (!e || e.owner !== seat || !e.orders || !e.gov) continue;
    if ((c.t === 'gather' || c.t === 'smart') && Number.isInteger(c.target)) {
      if (!own) own = resOwner(game, game.players[seat]);
      if (own.get(c.target) === e.gov) continue; // back to work at its own base: keeps the tag
    }
    e.gov = 0;
  }
}

/** the player set a rally on a governed hub by hand: new workers follow it (5.4) */
export function rallyByYou(game, seat, c) {
  for (const b of ownHubs(game, seat, c.ids)) if (isGov(b)) b.gov.byYou = 1;
}

// ---------------------------------------------------------------- Take spare workers

/** the base's target and workers by activity, also for a hub without Autonomy (the Take spare workers button) */
function baseNeed(game, seat, b) {
  const L = isGov(b) ? b.gov : baseResources(game, b);
  const nodes = new Set(L.res.filter((id) => { const o = K.entity(game, id); return o && o.amount > 0; }));
  const exts = new Set();
  for (const vid of L.vents) {
    const v = K.entity(game, vid), x = v && v.link ? K.entity(game, v.link) : null;
    if (x && x.owner === seat && x.done && v.amount > 0) exts.add(x.id);
  }
  let have = 0;
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.orders || !isWorkerT(e.t)) continue;
    const o = e.orders[0];
    if (o && o.k === 'gather' && (nodes.has(o.target) || exts.has(o.target))) have++;
  }
  return Math.max(0, Math.min(GOV.perNode * nodes.size, GOV.oreMax) + GOV.perExt * exts.size - have);
}

/**
 * The workers Take spare workers would move to hub b (5.3): at every other finished main base, the ore workers above
 * two per node (the computer's saturation rule), not carrying, at most what b still needs. Pure: the card asks it too.
 * -> [worker ids] in a fixed order (bases by id, workers by id)
 */
export function spareWorkers(game, seat, b) {
  if (!b || b.dead || b.owner !== seat) return [];
  const need = baseNeed(game, seat, b);
  if (!need) return [];
  const hubs = [];
  for (const e of game.ents) if (!e.dead && e.owner === seat && e !== b && e.done && !e.salv && isHub(e)) hubs.push(e);
  if (!hubs.length) return [];
  // each live ore node within 10 tiles goes to its nearest such hub
  const nodeHub = new Map();
  const nodes = new Map(hubs.map((h) => [h.id, 0]));
  for (const o of game.ents) {
    if (o.dead || o.t !== 'ore' || o.amount <= 0) continue;
    let best = null, bd = GOV.nodeR * GOV.nodeR + 1;
    for (const h of hubs) { const d = dist2(h.x, h.y, o.x, o.y); if (d < bd) { bd = d; best = h; } }
    if (best) { nodeHub.set(o.id, best.id); nodes.set(best.id, nodes.get(best.id) + 1); }
  }
  const at = new Map(hubs.map((h) => [h.id, []]));
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.orders || !isWorkerT(e.t)) continue;
    const o = e.orders[0];
    const h = o && o.k === 'gather' ? nodeHub.get(o.target) : undefined;
    if (h !== undefined) at.get(h).push(e);
  }
  const out = [];
  for (const h of hubs) {
    const ws = at.get(h.id);
    let extra = ws.length - GOV.perNode * nodes.get(h.id);
    for (const e of ws) {
      if (extra <= 0 || out.length >= need) break;
      if (e.carry || e.inside) continue;
      out.push(e.id); extra--;
    }
  }
  return out;
}

function takeCmd(game, seat, b) {
  const ids = spareWorkers(game, seat, b);
  if (!ids.length) return K.err(game, seat, 'No spare workers at other bases');
  const L = isGov(b) ? b.gov : baseResources(game, b);
  const count = new Map();
  for (const id of ids) {
    const e = K.entity(game, id);
    const node = leastNode(game, b, L.res, count);
    if (!e || !node) break;
    K.giveOrder(e, { k: 'gather', target: node.id, ph: 0 }, false);
    e.gov = isGov(b) ? b.id : 0; // it belongs to the base it now works at (none without Autonomy)
  }
  game.events.push({ k: 'gov', m: 'take', owner: seat, id: b.id, n: ids.length, x: b.x, y: b.y });
}

/** the live ore node of `res` with the fewest workers counted in `count` (then nearest the hub, then lowest id) */
function leastNode(game, b, res, count) {
  let best = null, ba = 0, bd = 0;
  for (const id of res) {
    const n = K.entity(game, id);
    if (!n || n.amount <= 0) continue;
    const a = count.get(id) || 0, d = dist2(n.x, n.y, b.x, b.y);
    if (!best || a < ba || (a === ba && d < bd)) { best = n; ba = a; bd = d; }
  }
  if (best) count.set(best.id, ba + 1);
  return best;
}

/**
 * The least-worked ore node of the nearest other own finished base (to e) that still has room for a worker (its target
 * by activity, baseNeed: governed or not, so two bases above their targets never trade workers back and forth). null
 * when no base has room; with `any`, then the least-worked node of the nearest other base (a lost base's workers).
 */
function otherNode(game, seat, e, not, any = false) {
  let best = null, bd = 0, fb = null, fd = 0, count = null;
  for (const h of game.ents) {
    if (h.dead || h.owner !== seat || h.id === not || !h.done || h.salv || !isHub(h)) continue;
    const L = isGov(h) ? h.gov : baseResources(game, h);
    const node = leastNode(game, h, L.res, new Map(count || (count = gatherCount(game, seat))));
    if (!node) continue;
    const d = dist2(h.x, h.y, e.x, e.y);
    if (any && (!fb || d < fd)) { fb = node; fd = d; }
    if (!baseNeed(game, seat, h)) continue;
    if (!best || d < bd) { best = node; bd = d; }
  }
  return best || fb;
}

/** workers of the seat per gather target (order head) */
function gatherCount(game, seat) {
  const count = new Map();
  for (const w of game.ents) {
    if (w.dead || w.owner !== seat || !w.orders || !isWorkerT(w.t)) continue;
    const o = w.orders[0];
    if (o && o.k === 'gather') count.set(o.target, (count.get(o.target) || 0) + 1);
  }
  return count;
}

// ---------------------------------------------------------------- hooks

/** resource and extractor id -> governed hub id, for the seat's bases */
function resOwner(game, pl) {
  const m = new Map();
  if (!pl.govs) return m;
  for (const id of pl.govs) {
    const b = K.entity(game, id);
    if (!isGov(b)) continue;
    for (const r of b.gov.res) m.set(r, id);
    for (const v of b.gov.vents) {
      m.set(v, id);
      const vent = K.entity(game, v);
      const x = vent && vent.link ? K.entity(game, vent.link) : null;
      if (x && x.owner === pl.seat) m.set(x.id, id);
    }
  }
  return m;
}

/** a hub with Autonomy dies (kill(), also a completed salvage or a cancelled construction): the base is released */
export function govLost(game, b) {
  if (!isGov(b)) return;
  const pl = game.players[b.owner];
  const id = b.id;
  b.gov = 0;
  pl.govs = pl.govs.filter((x) => x !== id);
  if (!pl.govs.length) pl.govs = null;
  game.govN = Math.max(0, (game.govN || 0) - 1);
  let r = { sent: 0, units: 0 };
  try {
    r = releaseBase(game, b.owner, id, true);
    seenDrop(game, pl);
  } catch (ex) {
    if (game.rethrow) throw ex; // the hub is already off the list: its tags stay behind, harmless (no governor reads them)
  }
  refreshLists(game);
  game.events.push({ k: 'gov', m: 'lost', owner: b.owner, id, n: r.sent, u: r.units, x: b.x, y: b.y });
}

/**
 * A governor's build reaching its site (build() in game.js): false drops it silently (5.3): the base is gone, the
 * requirements are lost, the site is blocked, or the funds (clamped now) or the bank cannot pay.
 */
export function govPlaceOk(game, e, o, T) {
  const b = govHub(game, o.gov);
  const pl = game.players[e.owner];
  if (!b) return false;
  return safe(game, b, () => {
    if (!K.hasTech(game, e.owner, T.req) || !K.canPlace(game, e.owner, o.type, o.tx, o.ty)) return false;
    const sp = spendable(game, pl, b, committedNow(game, e.owner));
    return sp.ore >= T.cost.ore && sp.flux >= T.cost.flux && pl.ore >= T.cost.ore && pl.flux >= T.cost.flux;
  }, false);
}
/** ...and placed: paid from the funds, the structure carries the base's tag */
export function govPlaced(game, o, T, site) {
  const b = govHub(game, o.gov);
  if (!b) return;
  safe(game, b, () => {
    clampLedgers(game, game.players[b.owner]);
    debit(b, T.cost.ore, T.cost.flux);
    site.gov = b.id;
  });
}

/** a worker the governor queued is trained (updateBuilding): it belongs to the base and goes to work there */
export function govSpawned(game, b, u) {
  return safe(game, b, () => {
    const g = b.gov;
    g.tq = 0;
    u.gov = b.id;
    if (g.byYou) return false; // your rally wins (5.4)
    const node = leastNode(game, b, g.res, gatherCount(game, b.owner));
    if (!node) return false;
    u.orders.push({ k: 'gather', target: node.id, ph: 0 });
    return true;
  }, false);
}

/**
 * A unit comes out of a structure with a base tag (updateBuilding): when it is the item the base's governor queued
 * there (g.pq), it joins the garrison and goes on guard at the hub (true); a unit you queued there is yours (false).
 */
export function govUnit(game, p, u) {
  const b = govHub(game, p.gov);
  if (!b || (b.gov.pq !== p.id && !(b.gov.pqs && b.gov.pqs.includes(p.id)))) return false;
  return safe(game, b, () => {
    dropPq(b.gov, p.id);
    u.gov = b.id;
    // while a caretaker plays the seat the unit stays free for it; the garrison controller posts it after the release
    if (!game.players[b.owner].ai) u.orders.push({ k: 'guard', target: b.id, fx: b.x, fy: b.y, s: 0, ct: 0, lt: 0, lu: 0, rp: 0 });
    return true;
  }, false);
}
/** the last item of a structure with a base tag was cancelled (by you): the base no longer waits for its unit */
export function govCancel(game, p) {
  const b = govHub(game, p.gov);
  if (b) dropPq(b.gov, p.id);
}
/** you salvage a structure of a base (5.4): it is yours from now on */
export function govUntag(game, p) {
  const b = govHub(game, p.gov);
  if (b) dropPq(b.gov, p.id);
  p.gov = 0;
}
/** producer id no longer holds an item of the base (Defend's pq, Full's pqs) */
function dropPq(g, id) {
  if (g.pq === id) g.pq = 0;
  if (g.pqs && g.pqs.includes(id)) { g.pqs = g.pqs.filter((x) => x !== id); if (!g.pqs.length) g.pqs = null; }
}

/** an automatic repair by a base's Engineer is paid from its base funds (2.3): may it start or go on? */
export function govRepairOk(game, e) {
  const b = govHub(game, e.gov);
  if (!b) return null; // not a base's Engineer: the player's floor applies
  // your pending builds and the lower-id bases come first, as for training and placement (5.3)
  return safe(game, b, () => spendable(game, game.players[e.owner], b, committedNow(game, e.owner)).ore >= b.gov.nx + 1, false);
}
export function govRepairPay(game, e) {
  const b = govHub(game, e.gov);
  if (b) safe(game, b, () => { clampLedgers(game, game.players[e.owner]); debit(b, 1); });
}

/**
 * Back to work (3.1, setting `work`): a worker with nothing queued after it finished a build (Forge) or started a
 * warp-in (Lumen) goes back to the node it mined before, if that is still there (an extractor only with room in its
 * crew of 3) and an own drop-off is within 12 tiles of the site.
 */
export function backToWork(game, e) {
  if (e.orders.length || game.players[e.owner].ai) return; // a caretaker or computer plays the seat: settings rest (3.1)
  try {
    backToWorkUnsafe(game, e);
  } catch (ex) {
    if (game.rethrow) throw ex; // a setting, not a governor: nothing to switch off
  }
}
function backToWorkUnsafe(game, e) {
  const last = e.lastNode ? K.entity(game, e.lastNode) : null;
  if (!last || !K.gatherable(game, e.owner, last)) return;
  const d = K.nearestDrop(game, e.owner, e.x, e.y);
  if (!d || dist2(d.x, d.y, e.x, e.y) > GOV.backR * GOV.backR) return;
  if (last.t !== 'ore') {
    let crew = 0;
    for (const w of game.ents) if (!w.dead && w.owner === e.owner && w.orders && w.orders[0] && w.orders[0].k === 'gather' && w.orders[0].target === last.id) crew++;
    if (crew >= GOV.perExt) return;
  }
  e.orders.push({ k: 'gather', target: last.id, ph: 0 });
}

// ---------------------------------------------------------------- the governors (step phase 1c)

/**
 * Phase 1c (8.3): for each seat with a due governor, one shared pass over its units (and, with a Defend base due, the
 * seat's whole-map seen memory every 100 ticks), then each due hub in pl.govs order. A governor thinks every 20 ticks
 * (offset hub id x 3); a Defend base with enemies near every 10. While a computer plays the seat (a caretaker), the
 * governors pause and keep their state. Each think is wrapped: an exception turns that governor off with one message
 * (deterministic, so every client does the same on the same tick); tests set game.rethrow to fail instead.
 */
export function runGovernors(game) {
  for (const pl of game.players) {
    if (!pl.govs || !pl.alive) continue;
    if (pl.stats.auto) pl.stats.auto.ticks++; // the end screen's "9 min" (7.3)
    let due = null, def = false;
    for (const id of pl.govs) {
      if ((game.tick + id * 3) % GOV.everyThreat) continue; // due neither at 10 nor at 20 ticks: no lookup
      const h = K.entity(game, id);
      const D = isGov(h) && h.gov.lv >= 2;
      if ((game.tick + id * 3) % (D && h.gov.thr ? GOV.everyThreat : GOV.every) === 0) { (due || (due = [])).push(id); if (D) def = true; }
    }
    if (!due) continue;
    if (pl.ai) {
      for (const id of due) { const b = K.entity(game, id); if (isGov(b)) status(b.gov, 'caretaker'); }
      continue;
    }
    let P;
    try {
      P = seatPass(game, pl);
      if (def && (!pl.seen || game.tick - pl.seen.at >= GOV.seenEvery)) seenRefresh(game, pl);
    } catch (ex) {
      // the shared pass failed: every governor of the seat stops, one message each (deterministic like think)
      if (game.rethrow) throw ex;
      for (const id of [...pl.govs]) { const b = K.entity(game, id); if (isGov(b)) failGov(game, b); }
      continue;
    }
    for (const id of due) {
      const b = K.entity(game, id);
      if (!isGov(b)) continue;
      try {
        think(game, pl, b, P);
        if (isGov(b)) { // nothing to buy (or mined out): the rest is yours (5.3)
          if (b.gov.ore > capOf(b.gov)) b.gov.ore = capOf(b.gov);
          if (b.gov.flux > capFOf(b.gov)) b.gov.flux = capFOf(b.gov);
        }
      } catch (ex) {
        if (game.rethrow) throw ex;
        failGov(game, b); // released if that works, else just removed: one message either way
      }
    }
  }
}

/**
 * The shared per-seat pass (8.3, 8.4): one walk of the seat's units. Buckets workers by the base whose resources they
 * work (and tags those that started working there: they joined), collects idle tagged workers, the player's
 * committed builds, the builds each base has not placed yet, and supply on the way.
 */
function seatPass(game, pl) {
  const seat = pl.seat;
  const own = resOwner(game, pl);
  // have: the seat's structures by type (finished, sites, and build orders not placed yet: Full never builds a second
  // lab or tech producer, 5.2); labs: its finished research structures (Full researches at any idle one)
  const P = { cm: 0, held: new Map(), base: new Map(), supPend: false, extPend: new Set(), have: {}, labs: [] };
  // per base: ore workers, extractor crews, miners, idle workers, builders; and for Defend its tagged structures,
  // armed units, workers and the guard Engineer (8.4: one walk for every base of the seat)
  for (const id of pl.govs) P.base.set(id, { ore: 0, crew: new Map(), miners: [], idle: [], build: 0, bld: [], army: [], workers: [], eng: [] });
  const supT = FACTIONS[pl.faction].supply;
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat) continue;
    if (!e.orders) {
      if (!e.done && e.t === supT) P.supPend = true;
      if (e.gov && P.base.has(e.gov)) P.base.get(e.gov).bld.push(e);
      if (TYPES[e.t].kind === 'building') {
        P.have[e.t] = (P.have[e.t] || 0) + 1;
        if (e.done && !e.salv && TYPES[e.t].research) P.labs.push(e);
      }
      continue;
    }
    if (!isWorkerT(e.t)) { if (e.gov && TYPES[e.t].weapon && P.base.has(e.gov)) P.base.get(e.gov).army.push(e); continue; }
    if (e.gov && P.base.has(e.gov)) {
      const B0 = P.base.get(e.gov);
      B0.workers.push(e);
      const o0 = e.orders[0];
      if (o0 && (o0.k === 'guard' || (o0.k === 'repair' && o0.auto)) && e.orders.some((x) => x.k === 'guard' && x.target === e.gov)) B0.eng.push(e);
    }
    for (const o of e.orders) {
      if (o.k !== 'build' || o.site || !TYPES[o.type]) continue;
      if (o.type === supT) P.supPend = true;
      P.have[o.type] = (P.have[o.type] || 0) + 1;
      if (o.gov) {
        P.held.set(o.gov, (P.held.get(o.gov) || 0) + TYPES[o.type].cost.ore);
        if (TYPES[o.type].tags.includes('extractor')) P.extPend.add(o.tx * 4096 + o.ty);
      } else P.cm += TYPES[o.type].cost.ore;
    }
    const o = e.orders[0];
    if (!o) {
      if (e.gov && !e.inside && P.base.has(e.gov)) P.base.get(e.gov).idle.push(e);
      continue;
    }
    let h = 0;
    if (o.k === 'gather') h = own.get(o.target) || 0;
    else if (o.k === 'return') h = own.get(e.lastNode) || 0;
    else if (o.k === 'build' && o.gov && P.base.has(o.gov)) { P.base.get(o.gov).build++; continue; }
    if (!h) continue;
    const B = P.base.get(h);
    if (e.gov !== h) { e.gov = h; B.workers.push(e); } // it works here: it belongs to this base now (5.3)
    const t = K.entity(game, o.k === 'gather' ? o.target : e.lastNode);
    if (t && t.t === 'ore') { B.ore++; if (o.k === 'gather' && !e.carry && !e.inside) B.miners.push(e); } else if (t) B.crew.set(t.id, (B.crew.get(t.id) || 0) + 1);
  }
  // the sim's committed() of this tick, from the same walk
  const c = game._cm;
  if (c && c.t === game.tick) c.v[seat] = P.cm;
  return P;
}

function status(g, st, sa = 0, sb = 0, sx = '') { g.st = st; g.sa = sa; g.sb = sb; if (g.sx !== sx) g.sx = sx; }

/** apply a governor's command: the seat's own command with source 'gov'; its refusals are never shown (5.7) */
function issue(game, seat, cmd) {
  const k = game.events.length;
  K.applyCommand(game, seat, cmd, 'gov');
  for (let i = game.events.length - 1; i >= k; i--) if (game.events[i].k === 'err') game.events.splice(i, 1);
}

/** armed enemy units in the base area (the hub sees all of it, so this is what the team sees) */
function enemiesAt(game, b) {
  let hit = false;
  const r = areaR(b);
  K.forNear(game, b.x, b.y, tiles(r + 1), (o) => {
    if (hit || o.dead || !o.orders || !K.enemies(game, b.owner, o.owner) || (o.veil && hiddenFrom(o, b.owner))) return;
    const T = TYPES[o.t];
    if (!T.weapon || T.tags.includes('worker')) return;
    if (inSight(b, r, o.x, o.y)) hit = true;
  });
  return hit;
}

/** the nearest worker of the list to (x, y) (lowest id on a tie) */
function nearest(list, x, y) {
  let best = null, bd = 0;
  for (const w of list) { const d = dist2(w.x, w.y, x, y); if (!best || d < bd) { best = w; bd = d; } }
  return best;
}

/** a spot for a supply structure in the base area, on the side of the hub away from its resources (5.2) */
function supplySpot(game, seat, b, type) {
  const T = TYPES[type];
  const [w, h] = T.size;
  const g = b.gov;
  const hx = Math.floor(b.x / TILE), hy = Math.floor(b.y / TILE);
  const res = [];
  for (const id of [...g.res, ...g.vents]) { const o = K.entity(game, id); if (o) res.push(o); }
  let cx = (game.map.w * TILE) / 2, cy = (game.map.h * TILE) / 2;
  if (res.length) { cx = 0; cy = 0; for (const o of res) { cx += o.x; cy += o.y; } cx = Math.trunc(cx / res.length); cy = Math.trunc(cy / res.length); }
  const [dx, dy] = scaleTo(b.x - cx, b.y - cy, tiles(5));
  const sx = Math.floor((b.x + dx) / TILE), sy = Math.floor((b.y + dy) / TILE);
  const r = areaR(b) - 1;
  for (let ring = 0; ring <= 7; ring++) {
    for (let oy = -ring; oy <= ring; oy++)
      for (let ox = -ring; ox <= ring; ox++) {
        if (Math.abs(ox) !== ring && Math.abs(oy) !== ring) continue;
        const tx = sx + ox - (w >> 1), ty = sy + oy - (h >> 1);
        // the whole footprint inside the area
        if (!inCircle(tx - hx, ty - hy, r) || !inCircle(tx + w - 1 - hx, ty - hy, r) || !inCircle(tx - hx, ty + h - 1 - hy, r) || !inCircle(tx + w - 1 - hx, ty + h - 1 - hy, r)) continue;
        // never on an ore line or a vent path: 3 tiles from every resource of the base
        const fx = (tx + w / 2) * TILE, fy = (ty + h / 2) * TILE;
        if (res.some((o) => dist2(o.x, o.y, fx, fy) < tiles(3) * tiles(3))) continue;
        if (!K.canPlace(game, seat, type, tx, ty) || !K.padFree(game, tx - 1, ty - 1, w + 2, h + 2)) continue;
        return [tx, ty];
      }
  }
  return null;
}

/** give worker w a build order paid by base b (the tag goes on after applyCommand returns, 5.4) */
function govBuild(game, pl, b, w, type, tx, ty) {
  issue(game, pl.seat, { t: 'build', ids: [w.id], type, tx, ty });
  const o = w.orders[0];
  if (o && o.k === 'build' && o.type === type && o.tx === tx && o.ty === ty && !o.site) { o.gov = b.id; return true; }
  return false;
}

/** one think of an Upkeep governor (5.2) */
function think(game, pl, b, P) {
  const g = b.gov;
  const seat = pl.seat;
  const F = FACTIONS[pl.faction];
  if (!b.done) { status(g, 'hub'); return; }
  g.kp = 0; // the full level cap unless this think finds nothing to buy
  // dead resources leave the cached lists (resources never move)
  g.res = g.res.filter((id) => { const o = K.entity(game, id); return o && o.amount > 0; });
  g.vents = g.vents.filter((id) => !!K.entity(game, id));
  const B = P.base.get(b.id);
  // extractors on the base's vents: own (running once finished and the vent has flux), or someone else's (skip)
  const exts = [], free = [];
  for (const vid of g.vents) {
    const v = K.entity(game, vid);
    const x = v.link ? K.entity(game, v.link) : null;
    if (x) { if (x.owner === seat) exts.push({ x, v, run: x.done && v.amount > 0 }); continue; }
    if (v.amount > 0 && !P.extPend.has(v.tx * 4096 + v.ty)) free.push(v);
  }
  const pendExt = g.vents.reduce((n, vid) => { const v = K.entity(game, vid); return n + (P.extPend.has(v.tx * 4096 + v.ty) ? 1 : 0); }, 0);
  const running = exts.filter((x) => x.run);
  let crew = 0;
  for (const x of running) crew += B.crew.get(x.x.id) || 0;
  const target = Math.min(GOV.perNode * g.res.length, GOV.oreMax) + GOV.perExt * running.length;
  let total = B.ore + crew + B.build + (g.tq ? 1 : 0);
  g.wk = total; g.wt = target;
  const wT = TYPES[F.worker], eT = TYPES[F.extractor], sT = TYPES[F.supply];
  const morph = F.build === 'morph';

  // the activation message, once (5.7): what it will do next
  const D = g.lv >= 2;
  if (g.adopt >= 0) {
    const planned = Math.min(GOV.perNode * g.res.length, GOV.oreMax) + GOV.perExt * (exts.length + free.length);
    const train = Math.max(0, planned - total) + (morph ? free.length : 0);
    let tp = 0, tt = 0, tg = 0, tl = 0, more = 0;
    if (D) {
      const pT = PRODUCER[pl.faction];
      const nP = B.bld.filter((e) => (g.lv >= 3 ? prodType(e.t) : e.t === pT)).length;
      // Full: up to 3 producers, the faction's lab if the seat has none, a 40-supply army (5.2)
      tp = Math.max(0, (g.lv >= 3 ? GOV.maxProd : 1) - nP);
      // towers: one, or both at once where fullSpend wants both (a close-combat army, or enemies already came)
      const prods = B.bld.filter((e) => prodType(e.t) && e.done);
      const both = g.lv >= 3 && (g.hit || (prods.length ? prods.every((p) => meleeOnly(game, seat, p)) : meleeOnly(game, seat, { t: pT })));
      tt = Math.max(0, (both ? GOV.towers : 1) - B.bld.filter((e) => TYPES[e.t].tags.includes('tower')).length);
      tg = Math.max(0, (g.lv >= 3 ? GOV.army : GOV.garrison) - garrisonSup(game, b, B));
      tl = g.lv >= 3 && !P.have[F.lab] ? 1 : 0;
      more = tp * TYPES[pT].cost.ore + tt * TYPES[F.tower].cost.ore + tg * GOV_UNIT_ORE + tl * TYPES[F.lab].cost.ore;
    }
    const R = Math.max(GOV.reserve, Math.ceil(pl.supplyCap / 10));
    const short = Math.max(0, pl.supply + train + tg + R - pl.supplyCap);
    const sup = pl.supplyCap >= MAX_SUPPLY ? 0 : Math.ceil(short / sT.provides);
    game.events.push({ k: 'gov', m: 'on', owner: seat, id: b.id, x: b.x, y: b.y, n: g.adopt, tw: train, te: free.length, ts: sup,
      ore: train * wT.cost.ore + free.length * eT.cost.ore + sup * (sT.cost.ore + (morph ? wT.cost.ore : 0)) + more,
      ...(D ? { lv: g.lv, tp, tt, tg, ab: g.ab, au: g.au } : {}), ...(tl ? { tl } : {}) });
    g.adopt = -1;
  }

  // 1. idle workers of the base go to work: an extractor short of its crew first, else the least-worked node
  const count = new Map();
  for (const id of g.res) count.set(id, 0);
  for (const w of B.miners) count.set(w.orders[0].target, (count.get(w.orders[0].target) || 0) + 1);
  for (const w of B.idle) {
    let tgt = null;
    for (const x of running) {
      const c = B.crew.get(x.x.id) || 0;
      if (c < GOV.perExt) { tgt = x.x; B.crew.set(x.x.id, c + 1); break; }
    }
    if (!tgt) tgt = leastNode(game, b, g.res, count);
    if (!tgt) continue;
    issue(game, seat, { t: 'gather', ids: [w.id], target: tgt.id });
    if (tgt.t === 'ore') B.miners.push(w);
  }
  // 2. crew: running extractors get 3 workers from the base's ore miners
  for (const x of running) {
    let c = B.crew.get(x.x.id) || 0;
    while (c < GOV.perExt && B.miners.length > 1) {
      const w = nearest(B.miners, x.x.x, x.x.y);
      B.miners.splice(B.miners.indexOf(w), 1);
      issue(game, seat, { t: 'gather', ids: [w.id], target: x.x.id });
      c++;
    }
    B.crew.set(x.x.id, c);
  }
  // 3. depletion: workers above the target go to another base with room; with no ore left, they are handed back
  if (total > target && B.miners.length && (!g.res.length || total > target + 1)) {
    const w = B.miners[B.miners.length - 1];
    const node = otherNode(game, seat, w, b.id);
    if (node) { w.gov = 0; issue(game, seat, { t: 'gather', ids: [w.id], target: node.id }); total--; }
  }
  // Defend (5.2): the threat from what the team has seen, the garrison controller and the base Engineer (Forge); Full:
  // the same controller for the home garrison, and the Surplus switch for the units above it (fullArmy). They run on a
  // mined-out base too: its garrison still defends, a wave under way still ends, Reinforce still sends (A4 review)
  let thr = null;
  if (D) {
    thr = threats(game, pl, b, B);
    g.thr = thr.n ? 1 : 0;
    if (thr.inArea) g.hit = game.tick;
    // ambushed by a unit lying low (H1, docs/AUTOMATION.md 4.5): a support caster first in the base's next production
    // (ai.js trainArmy reads the memory) and the second tower at once (g.hit), paid from base funds
    if (game.tech === 'deep' && veilEver(game)) { // (nothing ever lay low: no check at all)
      const u = ambushAt(game, seat, B.army.concat(B.workers, B.bld, [b]));
      if (u) { g.hit = game.tick; ambushMark(g.mem, game, u); }
    }
    if (g.lv >= 3) fullArmy(game, pl, b, B, thr);
    else garrison(game, pl, b, B, thr);
    if (F.build === 'stay') engineer(game, pl, b, B);
  }
  if (!g.res.length && !running.length) {
    // mined out: every worker of the base is free (one message per minute at most); it spends nothing more
    let n = 0;
    for (const e of game.ents) if (!e.dead && e.owner === seat && e.gov === b.id && e.orders && isWorkerT(e.t)) { e.gov = 0; n++; }
    if (n && game.tick - g.mt >= sec(60)) { g.mt = game.tick; game.events.push({ k: 'gov', m: 'mined', owner: seat, id: b.id, n, x: b.x, y: b.y }); }
    if (g.lv >= 3) { g.as = garrisonSup(game, b, B); g.gs = Math.min(g.as, GOV.garrison); } // the army count stays live
    status(g, 'mined');
    g.nx = 0;
    return;
  }
  // 4. spending: one item per think. Upkeep's training pauses while armed enemies are at the base (workers keep
  // mining); a Defend base's garrison still trains then, nothing else
  const atBase = D ? thr.inArea > 0 : enemiesAt(game, b);
  if (atBase && game.tick - g.at >= GOV.attackEvery) { g.at = game.tick; game.events.push({ k: 'gov', m: 'attack', owner: seat, id: b.id, x: b.x, y: b.y }); }
  if (atBase && !D) { status(g, 'enemies'); return; }
  const sp = spendable(game, pl, b, P.cm);
  const held = P.held.get(b.id) || 0;
  const avail = sp.ore - held;
  /** why it cannot pay `cost` now: its funds, your pending build, or money you spent */
  const wait = (cost) => {
    g.nx = cost;
    if (g.ore - held < cost) { if (!total && !B.idle.length && !g.ore) status(g, 'needs'); else status(g, 'funds', Math.max(0, g.ore - held), cost); }
    else if (P.cm > 0) status(g, 'you', P.cm);
    else status(g, 'spent', Math.max(0, avail), cost);
  };
  let defFull = true, busyT = '', keepF = 0, noTower = '', noSup = '';
  if (D) {
    const r = (g.lv >= 3 ? fullSpend : defendSpend)(game, pl, b, P, B, { total, target, held, wait, atBase, thr });
    defFull = r.full; busyT = r.busy; keepF = r.keepF; noTower = r.noTower; noSup = r.noSup || '';
    if (atBase) { status(g, 'defend', thr.inArea); return; } // the garrison and towers fight; workers wait
    if (r.done) return;
  }
  upkeepSpend();
  // the producer trains the garrison while the economy has nothing else to say; else a tower it has no room for; a
  // Full base's Surplus has the last word (a wave gathering or under way, units sent to your rally)
  const idle = g.st === 'full' || g.st === 'novent' || g.st === 'supfull';
  if (g.lv >= 3 && (idle || g.st === 'army') && surplusStatus(game, pl, b)) return;
  if (busyT && idle) status(g, 'army', 0, 0, busyT);
  else if (noSup && idle) status(g, noSup); // a Full army short of supply with no room (or the cap) for more
  else if (noTower && idle) status(g, 'nospott', 0, 0, noTower);
  /** Upkeep's spending: an extractor, a worker or a supply structure */
  function upkeepSpend() {
    // a. an extractor on a free vent, once there are ore workers to crew it (6 per extractor it would then have)
    const extCount = exts.length + pendExt;
    if (free.length && !pendExt) {
      if (B.ore >= GOV.extAt * (extCount + 1)) {
        const cost = eT.cost.ore + (morph ? wT.cost.ore : 0); // a Grub becomes the Sap Well: its replacement is budgeted
        if (avail < cost) { wait(cost); return; }
        const v = free[0];
        const w = nearest(B.miners, v.x, v.y);
        if (w && govBuild(game, pl, b, w, F.extractor, v.tx, v.ty)) { g.nx = 0; status(g, 'ext'); return; }
      } else if (total >= target) { g.nx = 0; status(g, 'crew', B.ore, GOV.extAt * (extCount + 1)); return; }
    }
    if (total >= target) {
      g.nx = 0; if (defFull) { g.kp = Math.max(GOV.keep, held); g.kpF = keepF; } // nothing to buy: keep 100 (and what its builds on the way need)
      status(g, g.vents.length && !free.length && !exts.length && !pendExt ? 'novent' : 'full');
      return;
    }
    // b. a worker: one at a time, only when the hub's queue is empty (your queue goes first)
    const R = Math.max(GOV.reserve, Math.ceil(pl.supplyCap / 10));
    const fits = pl.supply + wT.supply + R <= pl.supplyCap;
    if (fits) {
      if (b.queue.length || b.salv) { g.nx = 0; status(g, g.tq ? 'train' : 'youtrain'); return; }
      if (avail < wT.cost.ore) { wait(wT.cost.ore); return; }
      const before = pl.ore;
      issue(game, seat, { t: 'train', ids: [b.id], type: F.worker });
      const paid = before - pl.ore;
      if (paid > 0) { debit(b, paid); g.tq = 1; g.nx = 0; status(g, 'train', pl.supplyCap - pl.supply - R); }
      return;
    }
    // c. supply: only when the seat's free supply (less the reserve) cannot fit the next worker and the cap is below 200
    if (pl.supplyCap >= MAX_SUPPLY) { g.nx = 0; if (defFull) { g.kp = Math.max(GOV.keep, held); g.kpF = keepF; } status(g, 'supfull'); return; }
    if (P.supPend) { g.nx = 0; status(g, 'supwait'); return; }
    const supCost = sT.cost.ore + (morph ? wT.cost.ore : 0); // a Grub becomes the Brood Nest: its replacement is budgeted
    if (avail < supCost) { wait(supCost); return; }
    const spot = supplySpot(game, seat, b, F.supply);
    const w = spot ? nearest(B.miners, (spot[0] + 1) * TILE, (spot[1] + 1) * TILE) : null;
    if (w && govBuild(game, pl, b, w, F.supply, spot[0], spot[1])) { g.nx = 0; status(g, 'sup'); return; }
    status(g, 'nospot');
  }
}

// ---------------------------------------------------------------- Defend (5.2, phase A3)

/** ore per supply the activation line counts for the garrison (a Rifleman's 50 per supply; an estimate only) */
const GOV_UNIT_ORE = 50;

/** the supply of hub b's garrison (Full: its army): its tagged armed units plus the items the governor queued at its producers */
function garrisonSup(game, b, B) {
  let n = 0;
  for (const u of B.army) n += TYPES[u.t].supply;
  const g = b.gov;
  const p = g.pq ? K.entity(game, g.pq) : null;
  if (p && p.queue && p.queue.length) n += TYPES[p.queue[0]].supply;
  // Full trains at up to 3 producers (pqs)
  if (g.pqs) for (const id of g.pqs) { const q = K.entity(game, id); if (q && q.queue && q.queue.length) n += TYPES[q.queue[0]].supply; }
  return n;
}

/** the spans of a sight circle of radius r: for each row dy (-r..r) the half width, -1 for none (the fog formula) */
const SPANS = new Map();
function spans(r) {
  let a = SPANS.get(r);
  if (!a) {
    a = new Int16Array(2 * r + 1);
    for (let dy = -r; dy <= r; dy++) { let w = -1; for (let dx = 0; dx <= r; dx++) if (inCircle(dx, dy, r)) w = dx; a[dy + r] = w; }
    SPANS.set(r, a);
  }
  return a;
}

/**
 * The seat's seen memory (7.1: no map-hack). Every entity of the seat's team reveals its sight circle with vision.js's
 * rules (the same fog formula; a structure under construction sees only 4 tiles; research that changes sight
 * counts); then: the armed enemy units on a visible tile (units, now), the armed enemy unit types seen in the last 2
 * minutes (mem, for the garrison's mix), and enemy structures, remembered once seen until their spot is seen empty
 * (bld). The visibility grid is a stamp per refresh in a buffer that is not part of the game state.
 */
export function seenRefresh(game, pl) {
  const W = game.map.w, H = game.map.h;
  let V = game._vis;
  if (!V || V.a.length !== W * H) {
    V = { a: new Int32Array(W * H), n: 0 };
    Object.defineProperty(game, '_vis', { value: V, writable: true, enumerable: false, configurable: true });
  }
  const k = ++V.n, a = V.a;
  const team = pl.team;
  for (const e of game.ents) {
    if (e.dead || e.owner < 0 || game.players[e.owner].team !== team) continue;
    const r = sightOf(e);
    const tx = Math.floor(e.x / TILE), ty = Math.floor(e.y / TILE);
    const sp = spans(r);
    for (let dy = -r; dy <= r; dy++) {
      const y = ty + dy, hw = sp[dy + r];
      if (y < 0 || y >= H || hw < 0) continue;
      const x0 = Math.max(0, tx - hw), x1 = Math.min(W - 1, tx + hw);
      if (x0 <= x1) a.fill(k, y * W + x0, y * W + x1 + 1);
    }
  }
  const vis = (x, y) => {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    return tx >= 0 && ty >= 0 && tx < W && ty < H && a[ty * W + tx] === k;
  };
  const S = pl.seen || (pl.seen = { at: 0, units: [], mem: {}, bld: {} });
  S.at = game.tick;
  S.units = [];
  for (const e of game.ents) {
    if (e.dead || e.owner < 0 || game.players[e.owner].team === team) continue;
    const T = TYPES[e.t];
    if (T.kind === 'building') { if (vis(e.x, e.y)) S.bld[e.id] = { id: e.id, t: e.t, x: e.x, y: e.y, owner: e.owner }; continue; }
    if (!e.orders || e.inside || !T.weapon || T.tags.includes('worker') || !vis(e.x, e.y)) continue;
    if (e.veil && hiddenFrom(e, pl.seat)) continue; // lying low, not detected by the team (H1)
    S.units.push({ id: e.id, t: e.t, x: e.x, y: e.y, owner: e.owner, p: GOV_AI.pow(e) });
    S.mem[e.id] = { t: e.t, at: game.tick };
  }
  for (const id in S.bld) {
    const m = S.bld[id];
    if (!vis(m.x, m.y)) continue;
    const e = K.entity(game, m.id);
    if (!e || e.dead) delete S.bld[id];
  }
  for (const id in S.mem) if (game.tick - S.mem[id].at > GOV.memFor) delete S.mem[id];
}

/** the largest sight of any type (research may add to it): the reach of seenNow's scan */
const SIGHT_MAX = Math.max(...Object.values(TYPES).map((t) => t.sight || 0)) + 4;
/**
 * Whether the team sees unit u now, with vision.js's rules (the fog formula; a structure under construction sees 4
 * tiles; the owner's research counts): some entity of the team within its sight. Reads this tick's spatial hash, so
 * an entity added since it was built (or inside an extractor) does not count: it can only see less, never more.
 */
function seenNow(game, team, u) {
  const tx = Math.floor(u.x / TILE), ty = Math.floor(u.y / TILE);
  let ok = false;
  K.forNear(game, u.x, u.y, tiles(SIGHT_MAX), (e) => {
    if (ok || e.dead || e.owner < 0 || game.players[e.owner].team !== team) return;
    const r = sightOf(e);
    if (inCircle(tx - Math.floor(e.x / TILE), ty - Math.floor(e.y / TILE), r)) ok = true;
  });
  return ok;
}

/** the enemy army mix the seat has seen (supply in total, in the air, armoured, light), for mixWeights */
function seenMix(S) {
  const m = { sup: 0, air: 0, arm: 0, light: 0, swarm: 0 };
  for (const id in S.mem) {
    const T = TYPES[S.mem[id].t];
    m.sup += T.supply;
    if (T.air) m.air += T.supply;
    if (T.tags.includes('armored')) m.arm += T.supply; else m.light += T.supply;
    // light melee ground units (ai.js S.foeSwarm, the Carillon's work)
    if (!T.air && !T.tags.includes('armored') && (T.weapon.range <= TILE || T.close === true)) m.swarm += T.supply;
  }
  return m;
}

/** weapon w can hit a unit of type t (air or ground) */
const hitsT = (w, t) => !(w.nobld && TYPES[t].kind === 'building') && (TYPES[t].air ? w.air : w.ground);

/**
 * The threat at hub b from what the team sees now only (an enemy the team has not seen never counts): seen armed
 * enemy units inside the base area (inArea) and within 6 tiles beyond it (n), with their power (p, all of them); and
 * the nearest of them the base can fight, a garrison unit or a finished tower able to hit it (x, y, id; out: it stands
 * outside the area, where the guards at the post do not reach; hn: how many it can fight). So air that no garrison
 * unit can hit draws no sortie, though it still counts as enemies at the base.
 */
function threats(game, pl, b, B) {
  const out = { n: 0, inArea: 0, x: 0, y: 0, out: false, p: 0, id: 0, hn: 0 };
  let air = false, ground = false;
  for (const u of B.army) { const w = (u.T || TYPES[u.t]).weapon; if (w.air) air = true; if (w.ground) ground = true; }
  for (const t of B.bld) { const w = t.done && TYPES[t.t].tags.includes('tower') && (t.T || TYPES[t.t]).weapon; if (w) { if (w.air) air = true; if (w.ground) ground = true; } }
  const r = areaR(b);
  const team = pl.team;
  // armed enemy units in the area plus 6 tiles (the spatial hash of this tick), each only if the team sees it now
  const near = [];
  K.forNear(game, b.x, b.y, tiles(r + GOV.near), (e) => {
    if (e.dead || e.owner < 0 || !e.orders || game.players[e.owner].team === team) return;
    if (e.veil && hiddenFrom(e, pl.seat)) return; // lying low, not detected by the team (H1)
    const T = TYPES[e.t];
    if (T.weapon && !T.tags.includes('worker') && inSight(b, r + GOV.near, e.x, e.y)) near.push(e);
  });
  near.sort((a, c) => a.id - c.id);
  let bd = -1;
  for (const u of near) {
    if (!seenNow(game, team, u)) continue;
    out.n++;
    out.p += GOV_AI.pow(u);
    const inA = inSight(b, r, u.x, u.y);
    if (inA) out.inArea++;
    if (!(TYPES[u.t].air ? air : ground)) continue; // nothing of the base can hit it
    out.hn++;
    const d = dist2(u.x, u.y, b.x, b.y);
    if (bd < 0 || d < bd || (d === bd && u.id < out.id)) { bd = d; out.x = u.x; out.y = u.y; out.out = !inA; out.id = u.id; }
  }
  return out;
}

/**
 * The garrison controller (5.2; its own, not ai.js army()): garrison units guard the hub (the guard order holds the
 * post, the base area, and fights inside it). A seen threat the base can fight within 6 tiles beyond the area: the
 * units able to hit it that are not fighting attack-move to the nearest one, but only while the garrison's own power
 * is at least twice the seen threat's (a sortie leaves the towers behind); otherwise they stay on guard and the fight
 * is at home. While the garrison's power with its towers' (250 each) is below 1.2 times the seen threat's, it falls
 * back to the hub instead, where the towers reach, and fights what comes. No threat it can fight: every garrison unit
 * not on guard (idle, back from a sortie, or left elsewhere by a caretaker) goes back on guard. A unit more than 10
 * tiles beyond the area walks home in any case.
 */
function garrison(game, pl, b, B, thr) {
  const homeR = tiles(areaR(b) + GOV.leash);
  const tgt = thr.hn ? K.entity(game, thr.id) : null; // the nearest threat the base can fight
  const guard = [], sortie = [], hold = [];
  let held = false, go = false;
  if (thr.n) {
    let army = 0, towers = 0;
    for (const u of B.army) army += GOV_AI.pow(u);
    for (const t of B.bld) if (t.done && TYPES[t.t].tags.includes('tower')) towers += GOV.towerPow;
    // a sortie (outside the area, where the towers do not reach) only while its own units alone are clearly
    // stronger; else the fight is at home, and against a threat stronger than units and towers together, at the hub
    go = thr.out && army * 10 >= thr.p * GOV.sortieAt;
    held = (army + towers) * 10 < thr.p * GOV.holdAt;
  }
  const holdR = tiles(GOV.holdR);
  const stop = [], walk = [];
  for (const u of B.army) {
    if (u.inside) continue;
    const o = u.orders[0];
    // a Jackrig (Deep Tier M5) is no guard: a guard follows its ward and packs, so it would never be anti-air. It
    // stands idle near the hub, where the sim's own automatic switching anchors it when flyers come and packs it for
    // ground units close (BACKLOG, the A4 item); a mobile one that strayed walks back (orders it had stop once)
    if (TYPES[u.t].mode && TYPES[u.t].mode.auto) {
      if (o && o.k === 'mode') continue; // switching forms: left alone (an order would restart it)
      if (o && o.k === 'guard') { stop.push(u.id); continue; }
      if (!o && !u.target && TYPES[u.t].trainable !== false && dist2(u.x, u.y, b.x, b.y) > tiles(GOV.holdR + 3) * tiles(GOV.holdR + 3)) walk.push(u.id);
      continue;
    }
    const guarding = !!o && o.k === 'guard' && o.target === b.id;
    const far = dist2(u.x, u.y, b.x, b.y) > homeR * homeR;
    if (held) {
      // outnumbered: back to the hub (an attack-move: it fights what it meets on the way), then stand there and fight
      // what comes in reach, where the towers help
      const atHub = !!o && o.k === 'amove' && o.x === b.x && o.y === b.y;
      if (!atHub && (o || dist2(u.x, u.y, b.x, b.y) > holdR * holdR)) hold.push(u.id);
      continue;
    }
    if (tgt && !far) {
      if (u.target) continue; // already fighting
      if (thr.out && !go) {
        // not strong enough to go out: back to (or stay at) the post, where the towers help
        if (!guarding) guard.push(u.id);
      } else if (thr.out) {
        // only a unit that can hit it goes out; an idle one already there (2 tiles) is not ordered again
        if (!hitsT((u.T || TYPES[u.t]).weapon, tgt.t)) { if (!guarding) guard.push(u.id); continue; }
        if (!o) { if (dist2(u.x, u.y, thr.x, thr.y) > tiles(2) * tiles(2)) sortie.push(u.id); }
        else if (guarding || (o.k === 'amove' && dist2(o.x, o.y, thr.x, thr.y) > tiles(6) * tiles(6))) sortie.push(u.id);
      } else if (!guarding && (!o || o.k !== 'amove')) guard.push(u.id);
      continue;
    }
    if (!guarding) guard.push(u.id);
  }
  if (stop.length) govIssue(game, pl, b, { t: 'stop', ids: stop });
  if (walk.length) govIssue(game, pl, b, { t: 'attack', ids: walk, x: b.x, y: b.y });
  if (hold.length) govIssue(game, pl, b, { t: 'attack', ids: hold, x: b.x, y: b.y });
  if (sortie.length) govIssue(game, pl, b, { t: 'attack', ids: sortie, x: thr.x, y: thr.y });
  if (guard.length) govIssue(game, pl, b, { t: 'guard', ids: guard, target: b.id });
}

/** Forge: one Engineer of the base guards the hub and repairs it and its structures, from base funds (5.2, 2.3) */
function engineer(game, pl, b, B) {
  if (B.eng.length || B.ore < GOV.engAt) return;
  const free = B.miners.filter((w) => !w.carry && !w.inside);
  const w = nearest(free, b.x, b.y);
  if (!w) return;
  B.miners.splice(B.miners.indexOf(w), 1);
  govIssue(game, pl, b, { t: 'guard', ids: [w.id], target: b.id });
}

/**
 * Seam 3, the issue wrapper (7.1): the seat's own command with source 'gov', for units and structures of base b
 * only. It refuses forbidden commands (a main building, a capital, salvage, Rift Pulse, cancel; research below Full), hides
 * every refusal (no `err`), debits what the command cost from the base funds (the bank before and after), and tags
 * after applyCommand returns (5.4: a tag is never read from a command): a build order carries the hub id, a producer
 * remembers that its queue head is the base's.
 */
function govIssue(game, pl, b, cmd) {
  const t = cmd.t;
  // research only for Full, which researches a short list at the seat's labs (fullResearch)
  if ((t === 'research' && b.gov.lv < 3) || t === 'salvage' || t === 'pulse' || t === 'cancel' || t === 'auto' || t === 'fund' || t === 'pref') return;
  if ((t === 'build' || t === 'train') && (!TYPES[cmd.type] || TYPES[cmd.type].tags.includes('hub') || TYPES[cmd.type].limit)) return;
  if (Array.isArray(cmd.ids)) {
    const ids = cmd.ids.filter((id) => { const e = K.entity(game, id); return !!e && (e === b || e.gov === b.id); });
    if (!ids.length) return;
    cmd = { ...cmd, ids };
  }
  const o0 = pl.ore, f0 = pl.flux;
  let p = null, q0 = 0;
  if (t === 'train') { p = K.entity(game, cmd.ids[0]); q0 = p && p.queue ? p.queue.length : 0; }
  clampLedgers(game, pl);
  issue(game, pl.seat, cmd);
  const dOre = o0 - pl.ore, dFlux = f0 - pl.flux;
  if (dOre > 0 || dFlux > 0) debit(b, dOre, dFlux);
  if (p && p !== b && p.queue && p.queue.length > q0 && q0 === 0) {
    if (b.gov.lv >= 3) { if (!b.gov.pqs) b.gov.pqs = [p.id]; else if (!b.gov.pqs.includes(p.id)) b.gov.pqs = [...b.gov.pqs, p.id].sort((x, y) => x - y); } else b.gov.pq = p.id;
  }
  if (t === 'build') {
    const w = K.entity(game, cmd.ids[0]);
    const o = w && w.orders && w.orders[0];
    if (o && o.k === 'build' && o.type === cmd.type && o.tx === cmd.tx && o.ty === cmd.ty && !o.site) o.gov = b.id;
  }
}

/** the base area as a placement filter: the whole footprint inside the hub's sight circle (5.1); `more` tiles wider */
function areaFilter(b, more = 0) {
  const hx = Math.floor(b.x / TILE), hy = Math.floor(b.y / TILE);
  const r = areaR(b) - 1 + more;
  return (tx, ty, w, h) => inCircle(tx - hx, ty - hy, r) && inCircle(tx + w - 1 - hx, ty - hy, r)
    && inCircle(tx - hx, ty + h - 1 - hy, r) && inCircle(tx + w - 1 - hx, ty + h - 1 - hy, r);
}

/** a tile-long vector from hub b towards the nearest enemy the seat knows of (a remembered structure, else a unit seen now); null: none */
function faceOf(pl, b) {
  const S = pl.seen;
  if (!S) return null;
  let best = null, bd = -1;
  for (const id in S.bld) { const m = S.bld[id]; const d = dist2(m.x, m.y, b.x, b.y); if (bd < 0 || d < bd) { bd = d; best = m; } }
  if (!best) for (const u of S.units) { const d = dist2(u.x, u.y, b.x, b.y); if (bd < 0 || d < bd || (d === bd && u.id < best.id)) { bd = d; best = u; } }
  if (!best) return null;
  const v = scaleTo(best.x - b.x, best.y - b.y, TILE);
  return v[0] || v[1] ? v : null;
}

/**
 * Defend's spending (5.2), before Upkeep's. Its economy comes first until the base has 12 workers (unless enemies are
 * in its area); then, one item per think: its producer (the faction's supply structure first if the seat lacks it),
 * the garrison up to 6 supply, the first tower, the garrison up to 12, the second tower once the base was attacked.
 * Nothing but the garrison while enemies are in the area. Returns { done (this think's spending is used, or saved),
 * full (nothing left to buy: the lower funds cap may apply), busy (the unit the producer trains for the base) }.
 */
function defendSpend(game, pl, b, P, B, E) {
  const g = b.gov;
  const seat = pl.seat;
  const F = FACTIONS[pl.faction];
  const pT = PRODUCER[pl.faction], tT = F.tower;
  const res = { done: false, full: false, busy: '', keepF: 0, noTower: '' };
  const prod = B.bld.find((e) => e.t === pT && e.done && !e.salv) || null;
  if (prod && prod.queue.length && g.pq === prod.id) res.busy = prod.queue[0];
  g.gs = garrisonSup(game, b, B); g.gt = GOV.garrison;
  if (E.total < Math.min(E.target, GOV.defAt) && !E.atBase) return res; // workers first
  // what a full base keeps in flux: one replacement for the dearest unit of its garrison (0 for an all-ore one)
  for (const u of B.army) if (TYPES[u.t].cost.flux > res.keepF) res.keepF = TYPES[u.t].cost.flux;
  // nothing to buy (producer, full garrison, every tower, no build on the way): the same answer as the steps below
  // give, without the computer's context (8.4: most thinks of a standing base end here)
  if (prod && !g.mem.pend.length && GOV.garrison - g.gs < minSupply(game, seat, prod)) {
    let nT = 0;
    for (const e of B.bld) if (TYPES[e.t].tags.includes('tower')) nT++;
    if (nT >= (g.hit || meleeOnly(game, seat, prod) ? GOV.towers : 1)) { res.full = true; return res; }
  }
  // the computer's placement and army production on this base (7.1 seams)
  const cm = P.cm;
  let lo = 0, lf = 0;
  for (const id of pl.govs) { if (id >= b.id) break; const h = K.entity(game, id); if (isGov(h)) { lo += h.gov.ore; lf += h.gov.flux; } }
  const s0 = pl.supply;
  const R = Math.max(GOV.reserve, Math.ceil(pl.supplyCap / 10));
  const allow = Math.max(0, Math.min(GOV.garrison - g.gs, pl.supplyCap - s0 - R));
  const view = moneyView(pl, {
    ore: () => Math.max(0, Math.min(g.ore, pl.ore - cm - lo) - E.held),
    flux: () => Math.max(0, Math.min(g.flux, pl.flux - lf)),
    supplyCap: () => s0 + allow,
  });
  const queued = res.busy ? [res.busy] : [];
  const ores = [], vents = [];
  for (const id of g.res) { const o = K.entity(game, id); if (o) ores.push(o); }
  for (const id of g.vents) { const o = K.entity(game, id); if (o) vents.push(o); }
  const seen = pl.seen ? { units: pl.seen.units, mix: seenMix(pl.seen), bld: Object.values(pl.seen.bld) } : null;
  const ctx = baseContext(game, seat, b, {
    preset: 'gov2', pl: view, issue: (cmd) => govIssue(game, pl, b, cmd), mem: g.mem, rng: g.rng,
    workers: B.workers, army: B.army, bld: B.bld, queued, ore: ores, vents, seen, face: faceOf(pl, b), area: areaFilter(b),
  });
  GOV_AI.pending(ctx);
  const nProd = ctx.S.count[pT] || 0;
  const towers = ctx.S.towers.length + g.mem.pend.filter((x) => TYPES[x.t].tags.includes('tower')).length;
  // the second tower once enemies were seen in the area; at once for a garrison of close-combat units only (Skitters
  // without a Mutation Pool), which needs the towers' reach at home (raid lab)
  const wantT = g.hit || (prod && meleeOnly(game, seat, prod)) ? GOV.towers : 1;
  const build = (type, st) => {
    const T = TYPES[type];
    if (GOV_AI.build(ctx, type, b)) { g.nx = 0; status(g, st, 0, 0, type); res.done = true; return true; }
    if (ctx.saving) { E.wait(T.cost.ore); res.done = true; return true; }
    return false;
  };
  // 1. the producer (the faction's supply structure first, which it needs)
  if (!nProd) {
    if (E.atBase) return res;
    const T = TYPES[pT];
    if (!hasTech(game, seat, T.req)) { res.done = supplyFor(game, pl, b, B, P, E); return res; }
    if (!build(pT, 'prod')) status(g, 'nospotp', 0, 0, pT);
    res.done = g.st === 'nospotp' ? false : res.done;
    return res;
  }
  // the first tower once the garrison has 6 supply; with no room for it in the area (and not saving for it), the
  // garrison goes on to 12 and the card says so
  const tReady = hasTech(game, seat, TYPES[tT].req);
  let tFail = false;
  if (towers < 1 && tReady && g.gs >= GOV.towerAt && !E.atBase) { if (build(tT, 'tower')) return res; tFail = true; }
  // 2. the garrison: to 6 supply, then (after the first tower) to 12; only from an idle producer (your queue first)
  let garFull = !prod || GOV.garrison - g.gs < minSupply(game, seat, prod);
  if (prod && !garFull && (towers >= 1 || g.gs < GOV.towerAt || !tReady || tFail) && !prod.queue.length) {
    const room = GOV.garrison - g.gs, free = pl.supplyCap - s0 - R, ms = minSupply(game, seat, prod);
    if (free < ms) { res.done = supplyFor(game, pl, b, B, P, E); return res; }
    GOV_AI.trainArmy(ctx);
    if (g.pq === prod.id && prod.queue.length) { g.nx = 0; res.busy = prod.queue[0]; status(g, 'army', 0, 0, res.busy); res.done = true; return res; }
    if (ctx.res.ore > 0) { E.wait(ctx.res.ore); res.done = true; return res; }
    // the unit it wants does not fit the seat's free supply (a 2-supply unit with 1 free): supply first
    if (free < room) { res.done = supplyFor(game, pl, b, B, P, E); return res; }
    if (room < 2 && ms < 2) garFull = true; // 11 of 12 and it wants a 2-supply unit: full enough
    else status(g, 'fluxw'); // nothing it can pay in flux now
  }
  // 3. towers: one, and a second once enemies were seen in the base area
  if (!tFail && towers < wantT && tReady && !E.atBase) { if (build(tT, 'tower')) return res; tFail = true; }
  if (tFail) res.noTower = tT;
  // nothing left to buy: the garrison is full and every tower it may build stands (or has no room, or needs research)
  res.full = !!prod && garFull && (towers >= wantT || tFail || !tReady);
  return res;
}

/** every armed unit producer p can train now fights in close combat (range under a tile) */
function meleeOnly(game, seat, p) {
  for (const u of TYPES[p.t].trains) { const w = TYPES[u].weapon; if (w && hasTech(game, seat, TYPES[u].req) && w.range >= TILE) return false; }
  return true;
}

/** the least supply a unit of producer p that the seat can train needs (a large number: none) */
function minSupply(game, seat, p) {
  let m = 1000;
  for (const u of TYPES[p.t].trains) if (hasTech(game, seat, TYPES[u].req) && TYPES[u].supply < m) m = TYPES[u].supply;
  return m;
}

/** Defend needs supply (for its garrison, or the producer's requirement): a supply structure as Upkeep builds one */
function supplyFor(game, pl, b, B, P, E, ctx = null) {
  const g = b.gov;
  const F = FACTIONS[pl.faction];
  const sT = TYPES[F.supply], wT = TYPES[F.worker];
  if (pl.supplyCap >= MAX_SUPPLY) { g.nx = 0; status(g, 'supfull'); return false; }
  if (P.supPend) { g.nx = 0; status(g, 'supwait'); return true; }
  const cost = sT.cost.ore + (F.build === 'morph' ? wT.cost.ore : 0);
  const sp = spendable(game, pl, b, P.cm);
  if (sp.ore - E.held < cost) { E.wait(cost); return true; }
  const spot = supplySpot(game, pl.seat, b, F.supply);
  const w = spot ? nearest(B.miners, (spot[0] + 1) * TILE, (spot[1] + 1) * TILE) : null;
  if (w && govBuild(game, pl, b, w, F.supply, spot[0], spot[1])) { g.nx = 0; P.supPend = true; status(g, 'sup'); return true; }
  // a Full base crowded with its producers and lab: the computer's own placement inside the area (off the ore lines)
  if (!spot && ctx) {
    // ...up to 3 tiles beyond it when the area itself is full (as built: a deviation from 5.2's "inside the area")
    const area = ctx.area;
    ctx.area = areaFilter(b, 3);
    const ok = GOV_AI.build(ctx, F.supply, b);
    ctx.area = area;
    if (ok) { g.nx = 0; P.supPend = true; status(g, 'sup'); return true; }
  }
  status(g, 'nospot');
  return false;
}

// ---------------------------------------------------------------- Full (5.2, phase A4)

/** the tech producer of each faction's opening (ai.js FX.open): Full builds it after the lab if the seat has none */
const TECH_PROD = { forge: 'f_foundry', thorn: 't_pit', lumen: 'l_resonator' };
/** the base's producers (any producer type but the main building), finished and not being salvaged */
const baseProds = (B) => B.bld.filter((e) => prodType(e.t) && e.done && !e.salv);

/**
 * Full's spending (5.2), before Upkeep's: everything a computer player does at one base except a main building or a
 * capital, one step per think. Its economy comes first until the base has 12 workers (unless enemies are in its area);
 * then: its first producer (the faction's supply structure first if the seat lacks it), the army to 6 supply, the first
 * tower, the faction's lab if the seat has none (counted across the seat: never a second), the army up to 40 supply at
 * every idle producer of the base (Normal's mix rules over the enemies its team has seen; casters and utility units where
 * they have work), more producers up to 3 while every one is busy (the lab and tech producers again only if the seat has
 * none), the second tower once enemies came into the area, and research at any idle lab of the seat (fullResearch).
 * Returns what defendSpend returns ({ done, full, busy, keepF, noTower }).
 */
function fullSpend(game, pl, b, P, B, E) {
  const g = b.gov;
  const seat = pl.seat;
  const F = FACTIONS[pl.faction];
  const pT = PRODUCER[pl.faction], tT = F.tower;
  const res = { done: false, full: false, busy: '', keepF: 0, noTower: '' };
  const prods = baseProds(B);
  // a producer that no longer holds the base's item leaves pqs (a unit came out, or you cancelled it)
  if (g.pqs) { g.pqs = g.pqs.filter((id) => { const p = K.entity(game, id); return !!p && p.gov === b.id && p.queue.length > 0; }); if (!g.pqs.length) g.pqs = null; }
  for (const p of prods) if (p.queue.length && g.pqs && g.pqs.includes(p.id)) { res.busy = p.queue[0]; break; }
  const as = garrisonSup(game, b, B);
  g.as = as; g.gs = Math.min(as, GOV.garrison); g.gt = GOV.garrison;
  if (E.total < Math.min(E.target, GOV.defAt) && !E.atBase) return res; // workers first
  for (const u of B.army) if (TYPES[u.t].cost.flux > res.keepF) res.keepF = TYPES[u.t].cost.flux;
  // a complete base whose state has not changed since its last think (the same structures, army supply, labs, research
  // and enemies seen in the area): the same answer, without the computer's context (8.4, as Defend's early return)
  let busyLabs = 0;
  for (const l of P.labs) if (l.res) busyLabs++;
  let upSum = 0;
  for (const k in pl.up) upSum += pl.up[k];
  const sig = `${B.bld.length}:${B.bld.filter((e) => e.done).length}:${as}:${P.labs.length}:${busyLabs}:${upSum}:${g.hit}:${g.mem.pend.length}:${!!P.have[F.lab]}:${hasTech(game, seat, TYPES[F.tower].req)}:${hasTech(game, seat, TYPES[F.lab].req)}${t3Due(game, F) ? ':t3' : ''}`;
  if (g.fs && g.fs === sig && !E.atBase) { res.full = true; res.noTower = g.fnt || ''; return res; }
  g.fs = '';
  // the computer's placement and army production on this base (7.1 seams), the army capped at 40 supply
  const cm = P.cm;
  let lo = 0, lf = 0;
  for (const id of pl.govs) { if (id >= b.id) break; const h = K.entity(game, id); if (isGov(h)) { lo += h.gov.ore; lf += h.gov.flux; } }
  const s0 = pl.supply;
  const R = Math.max(GOV.reserve, Math.ceil(pl.supplyCap / 10));
  const room = GOV.army - as, free = pl.supplyCap - s0 - R;
  const allow = Math.max(0, Math.min(room, free));
  const view = moneyView(pl, {
    ore: () => Math.max(0, Math.min(g.ore, pl.ore - cm - lo) - E.held),
    flux: () => Math.max(0, Math.min(g.flux, pl.flux - lf)),
    supplyCap: () => s0 + allow,
  });
  const queued = [];
  if (g.pqs) for (const id of g.pqs) { const p = K.entity(game, id); if (p && p.queue.length) queued.push(p.queue[0]); }
  const ores = [], vents = [];
  for (const id of g.res) { const o = K.entity(game, id); if (o) ores.push(o); }
  for (const id of g.vents) { const o = K.entity(game, id); if (o) vents.push(o); }
  const seen = pl.seen ? { units: pl.seen.units, mix: seenMix(pl.seen), bld: Object.values(pl.seen.bld), mem: Object.values(pl.seen.mem) } : null;
  const ctx = baseContext(game, seat, b, {
    preset: 'gov3', pl: view, issue: (cmd) => govIssue(game, pl, b, cmd), mem: g.mem, rng: g.rng,
    workers: B.workers, army: B.army, bld: B.bld, queued, ore: ores, vents, seen, face: faceOf(pl, b), area: areaFilter(b),
  });
  GOV_AI.pending(ctx);
  let nProd = 0;
  for (const t in ctx.S.count) if (prodType(t)) nProd += ctx.S.count[t];
  const towers = ctx.S.towers.length + g.mem.pend.filter((x) => towerType(x.t)).length;
  const wantT = g.hit || (prods.length && prods.every((p) => meleeOnly(game, seat, p))) ? GOV.towers : 1;
  const build = (type, st) => {
    const T = TYPES[type];
    if (GOV_AI.build(ctx, type, b)) { g.nx = 0; P.have[type] = (P.have[type] || 0) + 1; status(g, st, 0, 0, type); res.done = true; return true; }
    if (ctx.saving) { E.wait(T.cost.ore); res.done = true; return true; }
    return false;
  };
  // 1. the first producer (the faction's supply structure first, which it needs)
  if (!nProd) {
    if (E.atBase) return res;
    if (!hasTech(game, seat, TYPES[pT].req)) { res.done = supplyFor(game, pl, b, B, P, E, ctx); return res; }
    if (!build(pT, 'prod')) status(g, 'nospotp', 0, 0, pT);
    return res;
  }
  // 2. the first tower once the army has 6 supply
  const tReady = hasTech(game, seat, TYPES[tT].req);
  let tFail = false;
  if (towers < 1 && tReady && as >= GOV.towerAt && !E.atBase) { if (build(tT, 'tower')) return res; tFail = true; }
  // 3. the faction's lab, once, if the seat has none (yours at another base counts)
  const lab = F.lab;
  const labOk = !!P.have[lab] || !hasTech(game, seat, TYPES[lab].req);
  if (!labOk && as >= GOV.towerAt && !E.atBase && build(lab, 'tech')) return res;
  // the computer's opening at one base: after the lab, its tech producer (Foundry, Bone Pit, Resonator) if the seat has
  // none, when the base can pay it without saving (the army trains meanwhile) and the mix wants one of its units (a
  // Resonator only for Striders or Carillons)
  const tp = TECH_PROD[pl.faction];
  let mw = null;
  const wants = (p) => { mw = mw || GOV_AI.mixWeights(ctx); return TYPES[p].trains.some((u) => mw[u] > 0 && GOV_AI.usable(ctx, u)); };
  const tpOk = labOk && !P.have[tp] && hasTech(game, seat, TYPES[tp].req) && (!TYPES[tp].deep || game.tech === 'deep');
  if (tpOk && nProd < GOV.maxProd && !E.atBase && as >= GOV.garrison
    && view.ore >= TYPES[tp].cost.ore + 50 && view.flux >= TYPES[tp].cost.flux && wants(tp) && build(tp, 'tech')) return res;
  // 4. the army, up to 40 supply, at every idle producer of the base (your queue there goes first)
  const ms = prods.reduce((m, p) => Math.min(m, minSupply(game, seat, p)), 1000);
  let armyFull = !prods.length || room < ms;
  let noSup = false; // no room for a supply structure: the steps below still run (research, towers)
  if (!armyFull && prods.some((p) => !p.queue.length)) {
    if (free < ms) { if (supplyFor(game, pl, b, B, P, E, ctx)) { res.done = true; return res; } noSup = true; res.noSup = g.st; }
    const n0 = g.pqs ? g.pqs.length : 0, pq0 = g.pqs ? g.pqs.slice() : [];
    if (!noSup) GOV_AI.trainArmy(ctx);
    if ((g.pqs ? g.pqs.length : 0) > n0) {
      g.nx = 0;
      // the status names the unit just queued (pqs is sorted by id, so not always its last entry)
      const p = K.entity(game, g.pqs.find((id) => !pq0.includes(id)));
      res.busy = p && p.queue.length ? p.queue[0] : res.busy;
      status(g, 'army', 0, 0, res.busy); res.done = true; return res;
    }
    if (!noSup && ctx.res.ore > 0) { E.wait(ctx.res.ore); res.done = true; return res; }
    if (!noSup && free < room) { if (supplyFor(game, pl, b, B, P, E, ctx)) { res.done = true; return res; } noSup = true; res.noSup = g.st; }
    // nothing it wants fits the last few supply (a Walker with 2 left): full enough; else flux holds it back
    if (!noSup) { if (room <= 3) armyFull = true; else status(g, 'fluxw'); }
  }
  // 5. more producers, up to 3, while every producer is busy and the base can pay one without saving for it
  if (!E.atBase && nProd < GOV.maxProd && !armyFull && prods.length === nProd && prods.every((p) => p.queue.length)) {
    // the last producer slot is the tech producer's while the seat has none and the mix wants its units (under
    // repeated raids a third Barracks took it, and the base never trained a Jackrig: A4 review)
    // (as fullProducer, it may come before the lab; until the seat can build it, the slot waits)
    const resv = !P.have[tp] && (!TYPES[tp].deep || game.tech === 'deep') && nProd === GOV.maxProd - 1 && wants(tp);
    const t = resv ? (hasTech(game, seat, TYPES[tp].req) ? tp : null) : fullProducer(game, pl, ctx, P);
    if (t && view.ore >= TYPES[t].cost.ore + 50 && view.flux >= TYPES[t].cost.flux && GOV_AI.build(ctx, t, b)) {
      g.nx = 0; P.have[t] = (P.have[t] || 0) + 1; status(g, techType(pl.faction, t) ? 'tech' : 'prod', 0, 0, t); res.done = true; return res;
    }
  }
  // 5b. (Deep Tier M6) the seat's tier-3 structure, once, if the seat has none: after 10:00 (Normal's time), once the
  // lab and the tech producer stand and the base's army is full or every producer is busy; it opens the siege unit
  // and level III research. A base whose army is full saves for it ahead of research and the second tower (else its
  // research takes every flux it earns and the structure never comes: Thornkin and Lumen bases had none at 16:00); a
  // base still training pays it only without saving
  const t3 = F.t3;
  if (t3 && game.tech === 'deep' && !E.atBase && !P.have[t3] && game.tick >= GOV.t3At && P.have[lab] && P.have[tp] && as >= GOV.garrison
    && (armyFull || (prods.length && prods.every((p) => p.queue.length))) && hasTech(game, seat, TYPES[t3].req) && !(pl.roster && !pl.roster.includes(t3))) {
    const T3 = TYPES[t3];
    if (view.ore >= T3.cost.ore + 50 && view.flux >= T3.cost.flux) {
      const pf = ctx.m.pfail;
      if (build(t3, 'tech')) return res;
      // a base crowded with its producers: up to 3 tiles beyond the area, as for supply (a Lumen base had no spot;
      // the placement's 3 s back-off after the first failure is not applied to this second look)
      ctx.m.pfail = pf;
      const area = ctx.area;
      ctx.area = areaFilter(b, 3);
      const ok = build(t3, 'tech');
      ctx.area = area;
      if (ok) return res;
    }
    else if (armyFull) {
      if (view.ore < T3.cost.ore + 50) E.wait(T3.cost.ore + 50);
      else status(g, 't3w', 0, 0, t3);
      res.done = true; return res;
    }
  }
  // 6. the second tower once enemies were seen in the area (at once for a close-combat army)
  if (!tFail && towers < wantT && tReady && !E.atBase) { if (build(tT, 'tower')) return res; tFail = true; }
  if (tFail) res.noTower = tT;
  // 7. research at any idle lab of the seat (Weapons, Armor, and research for the units this base fields)
  const left = fullResearch(game, pl, b, P, ctx, { ...E, res });
  if (res.done) return res;
  // nothing left to buy: the army is full, the producers and towers stand, and no research is left to do
  res.full = armyFull && nProd >= Math.min(GOV.maxProd, 1) && labOk && (towers >= wantT || tFail || !tReady) && !left;
  if (res.full) { g.fs = sig; g.fnt = res.noTower; } // remembered for the early return above
  return res;
}

/** (Deep Tier M6) the time for a Full base's tier-3 structure has come (step 5b): a complete base looks again */
const t3Due = (game, F) => !!F.t3 && game.tech === 'deep' && game.tick >= GOV.t3At;

/**
 * The producer Full adds (5.2): the one whose units the base's mix wants most per producer it already has (ai.js
 * pickProducer's rule), among the faction's producers the seat can build and the base's tier allows; a tech producer
 * (Foundry, Bone Pit, Resonator...) only while the seat has none. -> type id or null
 */
function fullProducer(game, pl, ctx, P) {
  const seat = pl.seat;
  const w = GOV_AI.mixWeights(ctx);
  let best = null, bs = -1;
  for (const p of Object.keys(TYPES)) {
    const T = TYPES[p];
    if (!prodType(p) || T.faction !== pl.faction || (T.deep && T.deep > ctx.tier) || (T.deep && game.tech !== 'deep')) continue;
    if (!hasTech(game, seat, T.req)) continue;
    if (techType(pl.faction, p) && P.have[p]) continue; // never a second one for the seat
    let sum = 0;
    for (const u of T.trains) if (w[u] > 0 && GOV_AI.usable(ctx, u)) sum += w[u];
    if (!sum) continue;
    const sc = Math.floor((sum * 100) / (1 + (ctx.S.count[p] || 0)));
    if (sc > bs) { bs = sc; best = p; }
  }
  return best;
}

/**
 * Full's research (5.2): Weapons, Armor (levels I-II; III needs the tier-3 structure, which A4 does not build), and the
 * research for unit types the base fields (an effect on its units' types, or on the whole faction), at any idle lab of
 * the seat, paid from base funds, one at a time and only once its army has 8 supply. Skipped while you research the
 * same item (canResearch: already researching). Never saves for it. -> true when some item is still open (the base is
 * not "full").
 */
function fullResearch(game, pl, b, P, ctx, E) {
  const g = b.gov;
  if (g.as < GOV.resArmy) return true;
  const seat = pl.seat;
  const types = new Set(ctx.S.army.map((u) => u.t));
  for (const t of ctx.S.army) if (TYPES[t.t].mode && TYPES[t.t].mode.to) types.add(TYPES[t.t].mode.to);
  const list = [];
  for (const [up, U] of Object.entries(UPGRADES)) {
    if (upgradeTier(U) > ctx.tier) continue;
    if (U.key === 'w' || U.key === 'a') { list.push(up); continue; }
    if (U.faction !== pl.faction || !U.effect) continue;
    if (U.effect.faction === pl.faction || upgradeTypes(U).some((t) => types.has(t))) list.push(up);
  }
  let open = false;
  if (P.labs.some((l) => l.res && l.res.gov === b.id)) return true; // one of its own at a time
  const spendNow = !E.atBase && !g.nx && g.st !== 'army';
  for (const up of list) {
    const U = UPGRADES[up];
    const lvl = pl.up[U.key] || 0;
    if (lvl >= U.level || lvl !== U.level - 1) continue;
    if (pl.busy[up]) { open = true; continue; } // you (or another base) research it now
    for (const lab of P.labs) {
      const ok = K.canResearch(game, seat, lab, up);
      // a lab of the right kind that is busy, or only money is short: the item is still open
      if (!ok.ok && !ok.why.startsWith('Not enough') && ok.why !== 'Already researching') continue;
      open = true;
      if (!ok.ok || !spendNow) continue;
      const sp = spendable(game, pl, b, P.cm);
      if (sp.ore - E.held < U.cost.ore || sp.flux < U.cost.flux) continue;
      govIssue(game, pl, b, { t: 'research', id: lab.id, up });
      if (lab.res && lab.res.up === up) { lab.res.gov = b.id; g.rs = up; g.nx = 0; status(g, 'research', 0, 0, ''); if (E.res) E.res.done = true; return true; }
    }
  }
  return open;
}

/**
 * The Surplus switch of a Full base (5.2): the home garrison (its first 12 supply of units at home, lowest ids first)
 * is held by the garrison controller; the units above it are the surplus. Keep: they join the garrison's post.
 * Reinforce: while the base is not attacked, they are handed to you and sent to your main rally (mainRally), at least
 * 2 supply together; the base then trains their replacements, so it turns its income into units for you. Attack waves:
 * they gather at the hub until they reach 16 supply, then attack the nearest enemy main building the team has seen
 * (never one it has not); the garrison stays home, so the base is never left empty. A Jackrig never leaves on a wave
 * (it anchors at home).
 */
function fullArmy(game, pl, b, B, thr) {
  const g = b.gov;
  const wave = g.wv ? new Set(g.wv.ids) : null;
  const home = [], away = [];
  for (const u of B.army) (wave && wave.has(u.id) ? away : home).push(u);
  let sup = 0;
  const gar = [], sur = [];
  for (const u of home) { const s = TYPES[u.t].supply; if (sup + s <= GOV.garrison) { gar.push(u); sup += s; } else sur.push(u); }
  let ss = 0;
  for (const u of sur) ss += TYPES[u.t].supply;
  g.ss = ss;
  if (g.wv) waveStep(game, pl, b, away);
  if (g.sp === 1 && sur.length && !thr.inArea) {
    // the garrison's controller keeps the Jackrigs too (Reinforce never sends them: the base's anti-air)
    garrison(game, pl, b, { ...B, army: gar.concat(sur.filter((u) => TYPES[u.t].mode && TYPES[u.t].mode.auto)) }, thr);
    reinforce(game, pl, b, sur);
    return;
  }
  garrison(game, pl, b, { ...B, army: home }, thr);
  if (g.sp === 2 && !g.wv && !thr.n && game.tick >= g.wc) {
    const go = sur.filter((u) => !(TYPES[u.t].mode && TYPES[u.t].mode.auto) && !u.target && !u.inside);
    let gs = 0;
    for (const u of go) gs += TYPES[u.t].supply;
    if (gs >= GOV.waveAt) waveLaunch(game, pl, b, go);
  }
}

/** the nearest enemy main building the seat's team has seen (and not seen destroyed) to (x, y), or null */
function waveTarget(pl, x, y) {
  const S = pl.seen;
  if (!S) return null;
  let best = null, bd = -1;
  for (const id in S.bld) {
    const m = S.bld[id];
    if (!TYPES[m.t].tags.includes('hub')) continue;
    const d = dist2(m.x, m.y, x, y);
    if (bd < 0 || d < bd || (d === bd && m.id < best.id)) { bd = d; best = m; }
  }
  return best;
}

/** a wave of the surplus units `go` leaves for the nearest seen enemy main building (none seen: it waits) */
function waveLaunch(game, pl, b, go) {
  const g = b.gov;
  const t = waveTarget(pl, b.x, b.y);
  if (!t) return;
  let p0 = 0;
  for (const u of go) p0 += GOV_AI.pow(u);
  g.wv = { ids: go.map((u) => u.id), t: t.id, tt: t.t, x: t.x, y: t.y, p0, bd: 1000000, bt: game.tick };
  govIssue(game, pl, b, { t: 'attack', ids: g.wv.ids, x: t.x, y: t.y });
  game.events.push({ k: 'gov', m: 'wave', owner: pl.seat, id: b.id, n: go.length, tt: t.t, x: b.x, y: b.y });
}

/**
 * A wave under way: its idle units go on to the target; a target seen destroyed gives way to the next seen enemy main
 * building (none: the wave comes home); below a third of the power it left with, it turns home.
 */
function waveStep(game, pl, b, away) {
  const g = b.gov;
  const W = g.wv;
  W.ids = away.map((u) => u.id);
  if (!away.length) { waveEnd(game, pl, b, false); return; }
  let p = 0, cx = 0, cy = 0;
  for (const u of away) { p += GOV_AI.pow(u); cx += u.x; cy += u.y; }
  if (p * GOV.waveBack < W.p0) { waveEnd(game, pl, b, true); return; }
  const mx = Math.trunc(cx / away.length), my = Math.trunc(cy / away.length);
  if (!pl.seen || !pl.seen.bld[W.t]) {
    const t = waveTarget(pl, mx, my);
    if (!t) { waveEnd(game, pl, b, true); return; }
    W.t = t.id; W.tt = t.t; W.x = t.x; W.y = t.y; W.bd = 1000000; W.bt = game.tick;
    govIssue(game, pl, b, { t: 'attack', ids: W.ids, x: W.x, y: W.y });
    return;
  }
  // progress: a wave that cannot reach its target (or is held off it) for 90 s comes home instead of trying forever
  const d = Math.floor(isqrt(dist2(mx, my, W.x, W.y)) / TILE);
  if (d <= GOV.waveNear || d + 2 <= W.bd) { if (d < W.bd) W.bd = d; W.bt = game.tick; }
  else if (game.tick - W.bt >= GOV.waveStall) { waveEnd(game, pl, b, true); return; }
  const idle = away.filter((u) => !u.orders.length && !u.inside).map((u) => u.id);
  if (idle.length) govIssue(game, pl, b, { t: 'attack', ids: idle, x: W.x, y: W.y });
}
/** the wave ends; `home`: its units walk back to the garrison's post (they are surplus at home again) */
function waveEnd(game, pl, b, home) {
  const g = b.gov;
  if (home && g.wv && g.wv.ids.length) govIssue(game, pl, b, { t: 'guard', ids: g.wv.ids, target: b.id });
  g.wv = null;
  g.wc = game.tick + GOV.waveCool;
}

/**
 * Your main rally (Reinforce, decision of 2026-12-22): the rally point of your first producer (id order) that belongs
 * to no base and has one; else a point 9 tiles in front of your main base (the finished main building nearest your
 * start) towards the map centre, the computer's own rule. -> [x, y]
 */
export function mainRally(game, seat) {
  const pl = game.players[seat];
  let main = null, md = -1;
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.queue) continue;
    const T = TYPES[e.t];
    if (prodType(e.t) && !e.gov && e.rally && e.done) return [e.rally.x, e.rally.y];
    if (T.tags.includes('hub') && e.done) { const d = dist2(e.x, e.y, pl.startX, pl.startY); if (md < 0 || d < md) { md = d; main = e; } }
  }
  if (!main) return null;
  const cx = (game.map.w * TILE) / 2, cy = (game.map.h * TILE) / 2;
  const [fx, fy] = main.x === cx && main.y === cy ? [tiles(9), 0] : scaleTo(cx - main.x, cy - main.y, tiles(9));
  const n = K.nearestWalkable(game.P, Math.floor((main.x + fx) / TILE), Math.floor((main.y + fy) / TILE), 10);
  return n ? [n[0] * TILE + TILE / 2, n[1] * TILE + TILE / 2] : [main.x, main.y + tiles(3)];
}

/** Reinforce: the surplus units not fighting are handed to you and walk (attack-move) to your main rally */
function reinforce(game, pl, b, sur) {
  const g = b.gov;
  // a Jackrig stays: it is the base's anti-air (anchored at home, as on Attack waves)
  const go = sur.filter((u) => !u.target && !u.inside && !(u.orders[0] && u.orders[0].k === 'mode') && !(TYPES[u.t].mode && TYPES[u.t].mode.auto));
  let sup = 0;
  for (const u of go) sup += TYPES[u.t].supply;
  if (!go.length || sup < GOV.sendAt) return;
  const r = mainRally(game, pl.seat);
  if (!r) return;
  const ids = go.map((u) => u.id);
  govIssue(game, pl, b, { t: 'attack', ids, x: r[0], y: r[1] });
  for (const u of go) u.gov = 0; // yours now: the base trains their replacements
  g.rn += go.length; g.rt = game.tick;
  game.events.push({ k: 'gov', m: 'reinf', owner: pl.seat, id: b.id, n: go.length, x: b.x, y: b.y });
}

/** the "Now:" line while a Full base has nothing else to say: its wave, or units just sent to you (true when set) */
function surplusStatus(game, pl, b) {
  const g = b.gov;
  if (g.sp === 2) {
    if (g.wv) { status(g, 'waveon', g.wv.ids.length, 0, g.wv.tt); return true; }
    if (!waveTarget(pl, b.x, b.y)) { status(g, 'nowave', g.ss, GOV.waveAt); return true; }
    status(g, 'wave', g.ss, GOV.waveAt); return true;
  }
  if (g.sp === 1 && game.tick - g.rt < sec(10)) { status(g, 'reinf', g.rn); return true; }
  return false;
}

export { TPS };

/** internals for unit tests only (test/veil.test.js: the hiding checks at each site) */
export const _govTest = { threats, enemiesAt };
