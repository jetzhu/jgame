// Chapter 2 rules engine (docs/CHAPTER2.md 5, 6.4, 9, 11.2). Pure and deterministic: no DOM, no clock, no Math.random.
// Every function takes a campaign state (plain JSON, the save of 11.4) and returns a NEW state; the input is never
// mutated. Battles (kit, card, setup) come from ch2/setup.js buildBattle: this module decides which operations are legal
// and how the state moves between turns. No text lives here: events, beats and status lines are ids with plain-data
// arguments for ch2/story.js. The shape follows Chapter 1's rules.js (turn phases, one operation per turn, relief,
// "the campaign cannot be lost"), forked because every map-bound helper there names Chapter 1's systems (11.1).
//
// Turn flow and the phase each function leaves behind:
//   newCampaign2(seed, { legacy, level })  phase 'proving', turn 0 (ch2/legacy.js startState)
//   provingBattle(state)                   the Proving's { setup, card }
//   finishProving(state, { skipped })      phase 'report', turn 1
//   reportFor(state, events)               phase 'report' (stores state.report; the controller sets 'orders')
//   applyFree(state, action)               free actions in 'report' / 'orders' / 'briefing'; choices in 'debrief'
//   brief(state, op) / cancelBrief(state)  phase 'briefing' / back to 'orders'
//   launch(state, op?)                     battle: phase 'battle'; Fortify / Stand by: phase 'enemy'
//   applyResult(state, result)             phase 'debrief', or 'decision' after a won finale
//   enemyPhase(state)                      phase 'report', turn + 1
//   applyFree(state, { a: 'decide' })      phase 'done'
import {
  SYSTEMS, SYSTEM_IDS, NEIGHBOURS, CAPITALS, LINE, RELAY_FX, SITES, WORKSHOP, WORKSHOP_IDS, DIFFICULTY, LEVELS, DEFAULT_LEVEL, levelOf, lowerLevel, KIT,
  mapOf,
} from './map.js';
import {
  buildBattle, supplied, holds, assailable, inReach, neighboursOf, patienceBlocked, joinReady, joinBlocked, hostReady, battleKind, beaconDue, verdictOf,
  round50, workshopKit, detachKnown, DETACH_FROM,
} from './setup.js';
import { startState } from './legacy.js';
import { mapInfo } from '../../sim/maps.js';

export { supplied, levelOf, neighboursOf, detachKnown };

/** Rule constants (section 5). Plain numbers so tests and the UI read the same values. */
export const RULES = {
  maxFavour: 3, maxReserves: 2, maxCores: 9, maxProof: 5, maxGar: 3, takenGar: 1, keptGar: 2, fortify: 2,
  foughtTicks: 6 * 60 * 20, reliefStreak: 2,
  drawPips: 8, maxDraw: 4,
  thornFrom: 4, latticeEvery: 3, barrageEvery: 2, maxStrike: 3,
  plumbDeadline: 6, act1End: 6, act3From: 8, act2End: 11, patienceBy: 8,
  workshopFrom: 2, requestsFrom: 3, columnFrom: 5, detachFrom: DETACH_FROM, reconFrom: 8, reconReach: 2, detachMove: 2,
  trustMin: -1, trustMax: 2, compactTrust: 2, pactFacetTrust: 1, compactDraw: 3,
  // the proof the Breaking needs on each road (2.5, 12.2 #19). The Charter road's gate is per level (C8, 12.3 #39):
  // proof 4 on Easy, 3 on Standard and Hard, where its own policy (charter_breaking) lost battles and the darks they
  // carried and ended at the Well with proof 3 (8.2: the Breaking reached about as often on each road)
  breaking: { mutiny: 3, charter: { easy: 4, standard: 3, hard: 3 } }, measureDraw: 3,
  patience: { dock: KIT.patienceDock, back: 50, repair: 25, refitAt: [2, 4], refitCost: 1, refitStep: 25, minHull: 50 },
  requests: { max: 2, window: 3 },
  medal: { gold: 13, silver: 16, silverDefeats: 2 },
  camp: { F: 1, cmd: 1, doc: 'garrison' },
  rangeWidth: 500,
  // 6.4's latest turns for the ideas (campaign2-teaching checks them)
  ideaBy: { draw: 6, recon: 10, detach: 10 },
};

/** Report beats in queue order (2.6): at most one per report. */
// `listening` is Penn's listening beat of 5.4 (trust +1 with both voices, once, when both are at 1 or more); 2.6's queue
// names no id for it, so it sits after the voices' own beats.
export const REPORT_BEATS = ['ring', 'mott_call', 'column', 'draw', 'burl', 'patience', 'recon', 'orune', 'ilun_truth', 'listening', 'hearing_preview', 'desperate', 'plumb_fallen'];
/** Debrief beats in the order they play (2.6). */
// `crown` follows Storm the Crown (the Governor falls), `crown_hold` The Last Draw (it held)
export const DEBRIEF_BEATS = ['drinking2', 'strand_found', 'act2', 'logs', 'logs_signed', 'six_mouths', 'hale_review', 'act3', 'three', 'crown', 'crown_hold'];
/** The beat that introduces each header element and each rule a status line may name (6.4). */
export const TEACH = { workshop: 'ring', requests: 'mott_call', strike: 'ring', draw: 'draw', voices: 'burl', recon: 'recon', patience: 'patience' };
/** Chapter 1's ideas a newcomer (no recorded Chapter 1, 3.3) gets one extra sentence for, the first time a report uses
 *  them (ch2/story.js TEACH2). */
export const NEWCOMER_TEACH = ['favour', 'supply', 'garrison', 'strikes', 'reserves'];
/**
 * 6.4: one new strategic idea per turn. The report beats that introduce an idea, and the ideas that are events (they
 * take their turn when they happen; a fixed idea they meet in the same report waits for the next free report). An idea
 * is marked in seen.beats as `idea_<id>` when its card plays. A voice's first request comes with that voice's card (as
 * Mott's call does), so it is not a second idea; requests that open without a beat wait for a report with no other
 * idea. The Detachment's orders wait the same way (from RULES.detachFrom, never later than RULES.ideaBy.detach).
 */
export const IDEA_OF = { ring: 'wheel', mott_call: 'requests', draw: 'draw', burl: 'voices', orune: 'voices', patience: 'patience', recon: 'recon' };
export const EVENT_IDEAS = ['draw', 'patience', 'compacts', 'hearing'];
export const IDEAS = ['wheel', 'workshop', 'requests', 'draw', 'voices', 'detach', 'patience', 'recon', 'compacts', 'hearing'];

const BATTLE_OPS = ['assault', 'relieve', 'walk', 'defend', 'hold'];
const ORDER = Object.fromEntries(SYSTEM_IDS.map((id, i) => [id, i]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const seen = (s, beat) => s.seen.beats.includes(beat);
const see = (s, beat) => { if (!seen(s, beat)) s.seen.beats.push(beat); };
const DL = (s) => DIFFICULTY[levelOf(s)];
/** The proof the Breaking needs on a road ('charter' | 'mutiny'; the road the state is on when omitted). The Charter
 *  road's gate is per level (RULES.breaking, C8), read at the lowest level the campaign has fought on or is set to now
 *  (the level `medal()` reads; C8 review: switching level after the finale never opens the Breaking). */
export function breakingNeed(state, road = state.board === 'charter' ? 'charter' : 'mutiny') {
  const n = RULES.breaking[road];
  return typeof n === 'object' ? n[lowerLevel(state.record && state.record.lowest, levelOf(state))] : n;
}

// ---------------------------------------------------------------- a new campaign

/** Chapter 2 before the Proving, from a Chapter 1 record or a chosen history (ch2/legacy.js). */
export function newCampaign2(seed, { legacy, level = null } = {}) {
  return startState(legacy, seed, level || (legacy && legacy.level) || DEFAULT_LEVEL);
}

/** The Proving (7.2 row 0): the battle at the Landing's vent. */
export function provingBattle(state, name) {
  if (state.phase !== 'proving') throw new Error('provingBattle: not at the Proving');
  return buildBattle(state, { op: 'proving', name });
}

/**
 * The Proving is won, lost or skipped: turn 1 begins. The Fitters are granted either way (7.3); skipping it counts
 * casters as met (a returning player skips what they know; the throttle would otherwise hold back the first pair).
 */
export function finishProving(state, { skipped = false, won = true } = {}) {
  if (state.phase !== 'proving') throw new Error('finishProving: not at the Proving');
  const s = clone(state);
  s.turn = 1;
  s.phase = 'report';
  if (!s.seen.tags.includes('casters')) s.seen.tags.push('casters');
  see(s, 'proving');
  strandArrives(s);
  return { state: s, events: [{ k: 'beat', id: 'proving', skipped: !!skipped, won: !!won }] };
}

function strandArrives(s) {
  const d = s.detachment;
  if (!d.have && d.arrives !== null && s.turn >= d.arrives) { d.have = true; d.joined = s.turn; return true; }
  return false;
}

// ---------------------------------------------------------------- operations (5.1)

/** Is relief on offer: two fought defeats in a row (CAM 4.15). */
export function reliefOffer(state) {
  if ((state.record.streak | 0) < RULES.reliefStreak) return null;
  return { by: state.favour >= 1 && state.board !== 'mutiny' ? 'hale' : 'varga' };
}

const hasCompact = (s) => s.voices.burl.compact || s.voices.orune.compact;

/**
 * Every legal operation this turn, in table order: battles (assault, relieve, the Hungry Walk, defend, The Last Draw),
 * then Fortify, then Stand by. { op, sys, hostile?, favour?, can: { reserve, relief, patience, join, burl, orune } }.
 */
export function legalOps(state) {
  if (state.phase === 'proving' || state.phase === 'decision' || state.phase === 'done') return [];
  if (state.flags.hearingDue) return []; // the Hearing comes first (checkOp refuses every operation until it is answered)
  const sup = supplied(state);
  const relief = !!reliefOffer(state);
  const can = (op, sys) => {
    const o = { op, sys };
    const kind = battleKind(state, o);
    const mapId = mapOf(sys);
    const ctx = { mapId, kind, X: sys };
    return {
      reserve: state.reserves > 0, relief,
      patience: !patienceBlocked(state, o),
      join: joinReady(state, ctx) && kind !== 'proving',
      burl: kind !== 'hold' && kind !== 'storm' && hostReady(state, 'burl', kind) && mapInfo(mapId).players >= 4,
      orune: kind !== 'hold' && kind !== 'storm' && hostReady(state, 'orune', kind) && mapInfo(mapId).players >= 4,
    };
  };
  const ops = [];
  for (const id of SYSTEM_IDS) {
    const o = state.sys[id].owner;
    if (id === CAPITALS.P) continue;
    const near = inReach(state, sup, id);
    if (!near) continue;
    if (assailable(state, id)) {
      const op = { op: 'assault', sys: id, can: can('assault', id) };
      if (o === 'L' && !state.voices.orune.hostile) op.hostile = true;
      ops.push(op);
    } else if (o === 'I') ops.push({ op: 'relieve', sys: id, can: can('relieve', id) });
  }
  if (requestOpen(state, 'hungry_walk') && state.sys.spindle.owner === 'T' && inReach(state, sup, 'spindle')) {
    ops.push({ op: 'walk', sys: 'spindle', favour: state.board === 'board', can: can('walk', 'spindle') });
  }
  const defended = new Set();
  for (const k of state.pending.strikes) {
    if (k.done || defended.has(k.tgt) || state.sys[k.tgt].owner !== 'P') continue;
    defended.add(k.tgt);
    ops.push({ op: 'defend', sys: k.tgt, can: can('defend', k.tgt) });
  }
  if (state.board === 'charter' && state.flags.act >= 3 && LINE.some((id) => holds(state, sup, id))) ops.push({ op: 'hold', sys: 'crown', can: can('hold', 'crown') });
  for (const id of SYSTEM_IDS) if (id !== CAPITALS.P && holds(state, sup, id) && state.sys[id].gar < RULES.maxGar) ops.push({ op: 'fortify', sys: id });
  ops.push({ op: 'standby' });
  return ops;
}

function checkOp(state, op) {
  if (!op || !op.op) throw new Error('no operation');
  if (['proving', 'done', 'decision'].includes(state.phase)) throw new Error(`no operation in phase ${state.phase}`);
  if (state.flags.hearingDue) throw new Error('the Hearing comes first');
  if (state.battle && state.battle.started) throw new Error('one operation per turn');
  const m = legalOps(state).find((o) => o.op === op.op && (o.sys || null) === (op.sys || null));
  if (!m) throw new Error(`illegal operation ${op.op} ${op.sys || ''}`);
  if (BATTLE_OPS.includes(op.op)) {
    if (op.reserve && !m.can.reserve) throw new Error('no Reserve to commit');
    if (op.relief && !m.can.relief) throw new Error('relief is not on offer');
    if (op.patience && !m.can.patience) throw new Error(`Patience cannot fly: ${patienceBlocked(state, op)}`);
    if (op.join && !m.can.join) throw new Error('the Detachment cannot join');
    if (op.host && !m.can[op.host]) throw new Error('that host cannot be called here');
    // 5.8: Join needs an allied start left once the battle's own allies stand, the called host among them (C7: a host
    // that took the last start used to launch with Join on and fight without the Detachment; settleToggles clears it)
    if (op.join && op.host && joinBlocked(state, { kind: battleKind(state, op), mapId: mapOf(op.sys), X: op.sys, op })) throw new Error('no allied start is left for the Detachment');
  }
  return m;
}

/**
 * An operation's toggles made consistent (5.8, C7): a called host that takes the last allied start clears Join (the
 * card's Join toggle then shows 'full'). The client calls it after each toggle, the policies before they launch.
 */
export function settleToggles(state, op) {
  if (!op || !op.join || !op.host || !BATTLE_OPS.includes(op.op)) return op;
  return joinBlocked(state, { kind: battleKind(state, op), mapId: mapOf(op.sys), X: op.sys, op }) ? { ...op, join: false } : op;
}

/** Is this operation legal now (with its toggles)? */
export function isLegal(state, op) {
  try { checkOp(state, op); return true; } catch { return false; }
}

const battleOp = (op) => ({ op: op.op, sys: op.sys, reserve: !!op.reserve, relief: !!op.relief, patience: !!op.patience, join: !!op.join, host: op.host || null });

/** Choose a battle: the briefing is shown, nothing is spent yet. */
export function brief(state, op) {
  if (!BATTLE_OPS.includes(op && op.op)) throw new Error('brief: not a battle');
  checkOp(state, op);
  const s = clone(state);
  s.battle = { ...battleOp(op), started: false };
  s.phase = 'briefing';
  return { state: s, events: [], ...buildBattle(state, battleOp(op)) };
}

/** Back from the briefing to the orders. */
export function cancelBrief(state) {
  if (!state.battle || state.battle.started) throw new Error('cancelBrief: nothing to cancel');
  const s = clone(state);
  s.battle = null;
  s.phase = 'orders';
  return { state: s, events: [] };
}

/**
 * The operation of this turn. For a battle this is Begin: from here the operation, a committed Reserve, the relief,
 * a host and Patience's flight are spent whatever happens; the first assault on a neutral Lattice makes it hostile; the
 * Hungry Walk before the Hearing costs favour. The setup and card are built from the state BEFORE spending.
 */
export function launch(state, op = state.battle) {
  checkOp(state, op);
  const s = clone(state);
  const events = [];
  if (op.op === 'fortify') {
    s.sys[op.sys].gar = Math.min(RULES.maxGar, s.sys[op.sys].gar + RULES.fortify);
    s.battle = { op: 'fortify', sys: op.sys, started: true };
    s.phase = 'enemy';
    events.push({ k: 'fortify', sys: op.sys, gar: s.sys[op.sys].gar });
    fulfil(s, 'survey', events, (r) => LINE.includes(op.sys) && s.sys[op.sys].relay === 'lit');
    return { state: s, events };
  }
  if (op.op === 'standby') {
    s.battle = { op: 'standby', sys: null, started: true };
    s.phase = 'enemy';
    return { state: s, events };
  }
  const b = battleOp(op);
  const built = buildBattle(state, b);
  if (b.reserve) s.reserves -= 1;
  if (b.relief) { s.record.reliefs += 1; s.record.streak = 0; events.push({ k: 'relief' }); }
  if (b.host && built.card.kind !== 'storm' && built.card.kind !== 'hold') s.voices[b.host].hostUsed = true;
  if (b.patience) s.patience.deployed = true;
  s.record.lowest = lowerLevel(s.record.lowest, levelOf(s));
  if (b.op === 'assault' && s.sys[b.sys].owner === 'L' && !s.voices.orune.hostile) {
    s.voices.orune.hostile = true;
    s.voices.orune.since = s.turn;
    events.push({ k: 'hostile', power: 'L' });
  }
  if (b.op === 'assault' && b.sys === CAPITALS.T) s.voices.burl.closed = true;
  if (b.op === 'assault' && b.sys === CAPITALS.L) s.voices.orune.closed = true;
  const favourPaid = b.op === 'walk' && s.board === 'board';
  if (favourPaid) favour(s, -1, 'walk', events);
  if (built.card.faction === 'lumen' || built.card.them.seats.some((x) => x.power === 'L')) s.flags.latticeFought = true;
  // a Detachment raid weakens the next battle there only (5.8): spent at Begin (a restart rebuilds it, currentBattle)
  const raided = !!built.card.them.raid;
  if (raided) delete s.raids[b.sys];
  s.battle = { ...b, started: true, kind: built.card.kind, tags: built.card.tags, ...(favourPaid ? { favourPaid: state.favour > 0 } : {}), ...(raided ? { raided: true } : {}) };
  s.phase = 'battle';
  return { state: s, events, ...built };
}

/** The setup and card of the battle in progress, rebuilt as at launch (a restart). */
export function currentBattle(state) {
  const b = state.battle;
  if (!b || !BATTLE_OPS.includes(b.op)) throw new Error('currentBattle: no battle');
  const view = clone(state);
  if (b.host && b.kind !== 'storm' && b.kind !== 'hold') view.voices[b.host].hostUsed = false;
  if (b.op === 'walk' && b.favourPaid) view.favour += 1;
  if (b.raided) view.raids = { ...view.raids, [b.sys]: { until: view.turn } };
  return buildBattle(view, battleOp(b));
}

/** The battle could not be resumed (new build, hash mismatch): it restarts from its briefing, not a defeat. */
export function restartBattle(state) {
  const s = clone(state);
  s.record.restarts += 1;
  return { state: s, events: [{ k: 'restart' }], ...currentBattle(state) };
}

function favour(s, delta, why, events) {
  const before = s.favour;
  s.favour = clamp(s.favour + delta, 0, RULES.maxFavour);
  events.push({ k: 'favour', delta, why, favour: s.favour, changed: s.favour !== before });
}
function cores(s, delta, why, events) {
  const before = s.cores;
  s.cores = clamp(s.cores + delta, 0, RULES.maxCores);
  if (s.cores > before) s.record.earned = (s.record.earned | 0) + s.cores - before; // the policies' cores earned (8.3)
  events.push({ k: 'cores', delta, why, cores: s.cores, changed: s.cores !== before });
  return s.cores - before;
}
function proof(s, delta, why, events) {
  const before = s.proof;
  s.proof = clamp(s.proof + delta, 0, RULES.maxProof);
  events.push({ k: 'proof', delta, why, proof: s.proof, changed: s.proof !== before });
}
/** trust moves only after that voice has spoken (5.4) */
function trust(s, who, delta, why, events) {
  const v = s.voices[who];
  if (!v.spoke || !delta) return false;
  const before = v.trust;
  v.trust = clamp(v.trust + delta, RULES.trustMin, RULES.trustMax);
  events.push({ k: 'trust', who, delta, why, trust: v.trust, changed: v.trust !== before });
  return true;
}
function addReserves(s, n) {
  const before = s.reserves;
  s.reserves = Math.min(RULES.maxReserves, s.reserves + n);
  return s.reserves - before;
}
/** The Board's dispatch at Acts II and III (5.1): favour - 1 companies, before a Mutiny only. */
function dispatch(s, act, events) {
  if (s.board === 'mutiny') return;
  const n = Math.max(0, s.favour - 1);
  events.push({ k: 'dispatch', act, n, added: addReserves(s, n) });
}

// ---------------------------------------------------------------- the Workshop (5.3)

/** The next level of Weapons or Armor a purchase would give, or 0 at the top. */
const nextUp = (s, key) => (s.up[key] < 3 ? s.up[key] + 1 : 0);
/** The cost of a Workshop item now (Weapons and Armor by their next level). */
export function itemCost(s, id) {
  const W = WORKSHOP[id];
  if (Array.isArray(W.cost)) { const n = nextUp(s, W.up); return n ? W.cost[n - 1] : null; }
  return W.cost;
}
/** Is an item shown yet: its act, turn or Patience, and its prerequisite items (5.3: "An item shows only once its act
 *  and its prerequisite are met"). */
function itemShown(s, id) {
  const W = WORKSHOP[id];
  const f = W.from || {};
  if (f.turn && s.turn < f.turn) return false;
  if (f.act && s.flags.act < f.act) return false;
  if (f.patience && !s.patience.have) return false;
  if ((W.needs || []).some((n) => !s.workshop.done.includes(n))) return false;
  return true;
}
/**
 * Why an item cannot be bought now, or null: 'done', 'hidden' (its act, turn or prerequisite item), 'level3' (III needs the Crane
 * Hall and Act III), 'top', 'cores', 'turn' (one purchase per turn), 'phase', 'early' (the Workshop opens at turn 2).
 */
export function buyBlocked(s, id) {
  const W = WORKSHOP[id];
  if (!W) return 'unknown';
  if (W.granted || (!W.up && s.workshop.done.includes(id))) return 'done';
  if (!itemShown(s, id)) return 'hidden';
  if (W.up) {
    const n = nextUp(s, W.up);
    if (!n) return 'top';
    if (n === 3 && (!s.workshop.done.includes('crane') || s.flags.act < 3)) return 'level3';
  }
  if (s.turn < RULES.workshopFrom) return 'early';
  if (!freeActionPhase(s)) return 'phase';
  if (s.workshop.boughtTurn === s.turn) return 'turn';
  if (s.cores < itemCost(s, id)) return 'cores';
  return null;
}

/**
 * The Workshop sheet (10.4): one row per item shown, with its cost, why it is locked, and "Helps": the legal battles
 * whose verdict improves with it (buildBattle rerun with the item bought, as Chapter 1's Reserve toggle), each with
 * the strength it adds to yours (`gain`) or takes from theirs (`drop`), the largest first.
 */
export function workshopRows(state) {
  const ops = legalOps(state).filter((o) => BATTLE_OPS.includes(o.op));
  return WORKSHOP_IDS.filter((id) => WORKSHOP[id].granted || itemShown(state, id)).map((id) => {
    const blocked = buyBlocked(state, id);
    const row = { id, cost: WORKSHOP[id].granted ? 0 : itemCost(state, id), done: blocked === 'done', blocked, helps: [] };
    if (!row.done && blocked !== 'top' && blocked !== 'hidden') {
      const after = boughtView(state, id);
      for (const o of ops) {
        try {
          const before = verdictOf(state, { op: o.op, sys: o.sys });
          const then = verdictOf(after, { op: o.op, sys: o.sys });
          if (then.marks < before.marks) row.helps.push({ op: o.op, sys: o.sys, from: before.word, to: then.word, gain: round50(then.you - before.you), drop: round50(before.them - then.them) });
        } catch { /* an op the hypothetical state no longer allows */ }
      }
      // the largest change first (C6, BACKLOG C4 note: six items naming the same battle read alike)
      row.helps.sort((a, b) => (b.gain + b.drop) - (a.gain + a.drop));
    }
    return row;
  });
}
/** the state as if `id` were bought (no cost, no turn rule) */
function boughtView(state, id) {
  const s = clone(state);
  const W = WORKSHOP[id];
  if (W.up) s.up[W.up] = Math.min(3, s.up[W.up] + 1);
  else if (!s.workshop.done.includes(id)) s.workshop.done.push(id);
  return s;
}

// ---------------------------------------------------------------- free actions

/**
 * Free actions and choices. Returns { state, events }.
 *   { a: 'buy', item }              a Workshop purchase (one per turn, from turn 2)
 *   { a: 'recon', sys }             Penn's flight (once a turn, from turn 8)
 *   { a: 'detach', order, sys }     the Detachment (5.8, one order a turn): 'move' | 'rest' (from its arrival), 'take' |
 *                                   'raid' (from turn 7)
 *   { a: 'refit' }                  Patience: 1 core for +25 % hull
 *   { a: 'refitPick', choice }      Patience's refit after her 2nd and 4th battle: 'crane' | 'flak' | 'magazine'
 *   { a: 'post', sys }              post a Reserve: +1 Garrison
 *   { a: 'compact', who }           sign the Root ('burl') or Facet ('orune') Compact
 *   { a: 'relay', choice }          'light' | 'dark', in the debrief after a relay is taken
 *   { a: 'darken', sys }            dark a relay you lit (the claw-back)
 *   { a: 'ledger', choice }         'hand' | 'keep', in the debrief after Plumb Station is relieved
 *   { a: 'hearing', choice }        'swear' | 'plead' | 'refuse' (the Act III card)
 *   { a: 'decide', ending }         'well' | 'breaking' | 'measure', after the finale
 *   { a: 'level', level }           the difficulty, between battles
 */
export function applyFree(state, action) {
  const s = clone(state);
  const events = [];
  const a = action && action.a;
  switch (a) {
    case 'buy': {
      const why = buyBlocked(state, action.item);
      if (why) throw new Error(`cannot buy ${action.item}: ${why}`);
      const W = WORKSHOP[action.item];
      const c = itemCost(state, action.item);
      s.cores -= c;
      if (W.up) s.up[W.up] += 1;
      else s.workshop.done.push(action.item);
      s.workshop.boughtTurn = s.turn;
      events.push({ k: 'buy', item: action.item, cost: c, up: W.up ? s.up[W.up] : null });
      break;
    }
    case 'recon': {
      const why = reconBlocked(state, action.sys);
      if (why) throw new Error(`cannot fly recon to ${action.sys}: ${why}`);
      const risk = reconRisk(state, action.sys);
      s.recon = { sys: action.sys, until: s.turn + 1, grounded: risk ? s.turn + 1 : s.recon.grounded, turn: s.turn };
      events.push({ k: 'recon', sys: action.sys, risk });
      break;
    }
    case 'detach': {
      const out = detachOutcome(state, action.order, action.sys);
      if (out.blocked) throw new Error(`the Detachment cannot ${action.order} ${action.sys}: ${out.blocked}`);
      s.detachment.turn = s.turn;
      if (action.order === 'take') {
        const before = s.sys[action.sys].owner;
        s.sys[action.sys] = { ...s.sys[action.sys], owner: 'P', gar: RULES.takenGar };
        events.push({ k: 'take', sys: action.sys, from: before });
        gain(s, action.sys, before, events, { salvage: false });
        s.detachment.at = action.sys; // it holds what it took
        s.detachment.rest = 2;
      } else if (action.order === 'raid') {
        s.raids[action.sys] = { until: s.turn + 3 };
        events.push({ k: 'raid', sys: action.sys, until: s.turn + 3 });
        s.detachment.rest = 2;
      } else if (action.order === 'move') {
        events.push({ k: 'detachMove', sys: action.sys, from: s.detachment.at });
        s.detachment.at = action.sys;
      } else {
        // rest: march there (or stay) and stand down for this turn; Hale's quiet word asks for it next to Brine Ladder
        if (action.sys !== s.detachment.at) events.push({ k: 'detachMove', sys: action.sys, from: s.detachment.at });
        s.detachment.at = action.sys;
        s.detachment.rest = 1;
        events.push({ k: 'rest', sys: action.sys });
        if (NEIGHBOURS.ladder.includes(action.sys)) fulfil(s, 'quiet_word', events);
      }
      break;
    }
    case 'refit': {
      const P = s.patience;
      if (!P.have || P.dock > 0 || P.hull >= 100 || s.cores < RULES.patience.refitCost || !freeActionPhase(state)) throw new Error('cannot refit Patience now');
      s.cores -= RULES.patience.refitCost;
      P.hull = Math.min(100, P.hull + RULES.patience.refitStep);
      events.push({ k: 'refit', hull: P.hull });
      break;
    }
    case 'refitPick': {
      if (!s.flags.refitPending) throw new Error('no refit is due');
      if (!['crane', 'flak', 'magazine'].includes(action.choice) || s.patience.refits.includes(action.choice)) throw new Error(`refit ${action.choice} is not available`);
      s.patience.refits.push(action.choice);
      s.flags.refitPending = false;
      events.push({ k: 'refitPick', choice: action.choice });
      break;
    }
    case 'post': {
      if (!canPost(state, action.sys)) throw new Error(`cannot post a Reserve on ${action.sys}`);
      s.reserves -= 1;
      s.sys[action.sys].gar += 1;
      events.push({ k: 'post', sys: action.sys, gar: s.sys[action.sys].gar });
      break;
    }
    case 'compact': {
      const why = compactBlocked(state, action.who);
      if (why) throw new Error(`cannot sign with ${action.who}: ${why}`);
      signCompact(s, action.who, events);
      break;
    }
    case 'relay': {
      const X = s.flags.relayPending;
      if (!X) throw new Error('no relay choice is due');
      if (action.choice !== 'light' && action.choice !== 'dark') throw new Error(`unknown relay choice ${action.choice}`);
      chooseRelay(s, X, action.choice, events);
      s.flags.relayPending = null;
      break;
    }
    case 'darken': {
      const X = action.sys;
      if (!LINE.includes(X) || s.sys[X].owner !== 'P' || s.sys[X].relay !== 'lit' || !freeActionPhase(state)) throw new Error(`cannot dark ${X}`);
      clawBack(s, X, events);
      fulfil(s, 'dark_one', events);
      break;
    }
    case 'ledger': {
      if (!s.flags.ledgerPending) throw new Error('no Ledger choice is due');
      if (action.choice === 'hand') { s.flags.ledger = 'handed'; favour(s, +1, 'ledger', events); cores(s, 2, 'ledger', events); }
      else if (action.choice === 'keep') { s.flags.ledger = 'kept'; favour(s, -1, 'ledger', events); proof(s, +1, 'ledger', events); }
      else throw new Error(`unknown Ledger choice ${action.choice}`);
      s.flags.ledgerPending = false;
      events.push({ k: 'ledger', choice: s.flags.ledger });
      break;
    }
    case 'hearing': {
      if (!s.flags.hearingDue) throw new Error('no Hearing is due');
      const why = hearingBlocked(state, action.choice);
      if (why) throw new Error(`cannot ${action.choice} at the Hearing: ${why}`);
      hearing(s, action.choice, events);
      break;
    }
    case 'decide': {
      if (s.phase !== 'decision') throw new Error('no decision is due');
      if (!endings(state).includes(action.ending)) throw new Error(`ending ${action.ending} is not available`);
      s.flags.ending = action.ending;
      s.phase = 'done';
      events.push({ k: 'ending', ending: action.ending });
      break;
    }
    case 'level': {
      if (state.phase === 'battle') throw new Error('The difficulty cannot be changed during a battle');
      if (state.phase === 'done') throw new Error('The campaign is over');
      // C8 review: no battle is left once the ending is due, so the level could only move the Breaking's gate
      if (state.phase === 'decision') throw new Error('The difficulty cannot be changed once the ending is due');
      if (!LEVELS.includes(action.level)) throw new Error(`unknown difficulty ${action.level}`);
      s.level = action.level;
      break;
    }
    default: throw new Error(`unknown free action ${a}`);
  }
  return { state: s, events };
}

/** Free actions come before the operation (CAM 4.2): in the report, the orders or the briefing. */
export const freeActionPhase = (state) => state.phase === 'report' || state.phase === 'orders' || state.phase === 'briefing';

/** Can a Reserve be posted on `id` now? */
export function canPost(state, id) {
  if (!state.sys[id] || id === CAPITALS.P || state.reserves <= 0 || !freeActionPhase(state)) return false;
  return holds(state, supplied(state), id) && state.sys[id].gar < RULES.maxGar;
}

// ---------------------------------------------------------------- relays and the Draw (5.2)

/** Relays that pull for the Sink (lit: the Board's and yours lit) and against it (yours dark). */
export function relayCount(state) {
  let lit = 0, dark = 0;
  for (const id of LINE) {
    const r = state.sys[id];
    if (r.owner === 'B') lit++;
    else if (r.owner === 'P' && r.relay === 'lit') lit++;
    else if (r.owner === 'P' && r.relay === 'dark') dark++;
  }
  return { lit, dark };
}
/** The Draw's net pips at the end of a turn: 1 + lit - your dark, never below 0. */
export function drawPace(state) {
  const { lit, dark } = relayCount(state);
  return Math.max(0, 1 + lit - dark);
}
/** The turn on which the Draw reaches each level at this pace (the Endings sheet's projection, 10.1), or null. */
export function drawProjection(state) {
  const pace = drawPace(state);
  const now = state.draw.level * RULES.drawPips + state.draw.pips;
  const out = {};
  for (let L = state.draw.level + 1; L <= RULES.maxDraw; L++) {
    const need = L * RULES.drawPips - now;
    out[L] = pace ? state.turn + Math.ceil(need / pace) - 1 : null;
  }
  return { pace, reach: out };
}

function chooseRelay(s, X, choice, events) {
  const was = s.flags.relayWas && s.flags.relayWas[X];
  const fx = RELAY_FX[X];
  s.sys[X].relay = choice === 'light' ? 'lit' : 'dark';
  if (!seen(s, 'draw')) { see(s, 'draw'); see(s, 'idea_draw'); events.push({ k: 'beat', id: 'draw' }); }
  if (choice === 'light') {
    if (!s.sys[X].litOnce) { s.sys[X].litOnce = true; cores(s, 1, 'light', events); }
    favour(s, +1, 'light', events);
    trust(s, 'orune', -1, 'light', events);
    if (was === 'T') trust(s, 'burl', -1, 'taken', events);
    if (fx.lit.reserve && !s.flags[`res_${X}`]) { s.flags[`res_${X}`] = true; events.push({ k: 'reserve', why: X, added: addReserves(s, fx.lit.reserve) }); }
  } else {
    proof(s, +1, 'dark', events);
    trust(s, 'orune', +1, 'dark', events);
    if (s.voices.orune.warBonus && s.voices.orune.spoke) { s.voices.orune.warBonus = false; trust(s, 'orune', +1, 'ilun', events); }
    favour(s, -1, 'dark', events);
    if (fx.dark.burl) trust(s, 'burl', fx.dark.burl, 'dark', events);
    fulfil(s, 'dark_one', events);
    if (s.legacy.ending === 'watch' && !seen(s, 'hale_review')) s.flags.haleDue = true;
  }
  events.push({ k: 'relay', sys: X, choice });
}

/** Dark a relay you lit (5.2 "Later"): favour -1, the Board claws back its core (at 0 cores, favour -1 more); no
 *  proof and no trust; the dark effect (other than trust) and the -1 pip apply. */
function clawBack(s, X, events) {
  s.sys[X].relay = 'dark';
  favour(s, -1, 'darken', events);
  if (s.cores > 0) cores(s, -1, 'clawback', events);
  else favour(s, -1, 'clawback', events);
  events.push({ k: 'relay', sys: X, choice: 'dark', clawback: true });
}

// ---------------------------------------------------------------- voices and Compacts (5.4)

/** Why a Compact cannot be signed now, or null. */
export function compactBlocked(state, who) {
  const v = state.voices[who];
  if (!v) return 'unknown';
  if (v.compact) return 'signed';
  if (!v.spoke) return 'silent';
  if (v.closed || state.sys[who === 'burl' ? CAPITALS.T : CAPITALS.L].owner !== (who === 'burl' ? 'T' : 'L')) return 'closed';
  if (state.board === 'charter') return 'sworn';
  if (state.draw.level > RULES.compactDraw) return 'draw';
  const need = who === 'orune' && state.legacy.stance === 'pact' ? RULES.pactFacetTrust : RULES.compactTrust;
  if (v.trust < need) return 'trust';
  if (!freeActionPhase(state)) return 'phase';
  return null;
}

function signCompact(s, who, events) {
  const v = s.voices[who];
  v.compact = true;
  favour(s, -1, 'compact', events);
  if (who === 'burl') {
    if (s.sys.cullet.owner === 'P') {
      s.sys.cullet = { ...s.sys.cullet, owner: 'T', gar: 0 };
      events.push({ k: 'ceded', sys: 'cullet' });
    }
    s.pending.strikes = s.pending.strikes.filter((k) => k.power !== 'T');
  } else {
    v.hostile = false;
    for (const id of LINE) if (s.sys[id].owner === 'P' && s.sys[id].relay === 'lit') {
      s.sys[id].relay = 'dark';
      if (s.cores > 0) cores(s, -1, 'facet', events);
      events.push({ k: 'relay', sys: id, choice: 'dark', facet: true });
    }
    s.pending.strikes = s.pending.strikes.filter((k) => k.power !== 'L');
  }
  events.push({ k: 'compact', who });
  if (s.voices.burl.compact && s.voices.orune.compact) s.flags.threeDue = true;
}

// ---------------------------------------------------------------- the Hearing (5.5)

/** Why a Hearing button is disabled, or null: 'compact' (any Compact means Mutiny), 'favour' (Swear needs 1),
 *  'plead' (Plead is for favour 0). */
export function hearingBlocked(state, choice) {
  if (choice === 'refuse') return null;
  if (choice !== 'swear' && choice !== 'plead') return 'unknown';
  if (hasCompact(state)) return 'compact';
  if (choice === 'swear' && state.favour < 1) return 'favour';
  if (choice === 'plead' && state.favour !== 0) return 'plead';
  return null;
}

/**
 * The Hearing as Brask's voice sheet previews it from the Act II card and the Hearing card shows it (5.5): each button
 * with why it is disabled, what Plead costs, and what the Breaking will need on the road it leads to. Numbers only.
 */
export function hearingView(state) {
  return {
    swear: hearingBlocked(state, 'swear'), plead: hearingBlocked(state, 'plead'), refuse: null,
    favour: state.favour, compact: hasCompact(state), proof: state.proof, pleadCost: 2,
    breaking: { charter: breakingNeed(state, 'charter'), mutiny: breakingNeed(state, 'mutiny') },
    militia: !hasCompact(state),
  };
}

function hearing(s, choice, events) {
  s.flags.hearingDue = false;
  s.flags.hearing = choice;
  if (choice === 'swear') { favour(s, +1, 'swear', events); s.board = 'charter'; }
  else if (choice === 'plead') {
    proof(s, -2, 'plead', events);
    if (s.flags.ledger === 'kept') s.flags.ledger = 'handed';
    s.favour = 1;
    events.push({ k: 'favour', delta: 1, why: 'plead', favour: 1, changed: true });
    s.board = 'charter';
  } else {
    s.favour = 0;
    s.board = 'mutiny';
    s.flags.mutinyTurn = s.turn;
  }
  see(s, choice === 'refuse' ? 'mutiny' : choice === 'plead' ? 'plead' : 'sworn');
  events.push({ k: 'hearing', choice, board: s.board }, { k: 'beat', id: choice === 'refuse' ? 'mutiny' : choice === 'plead' ? 'plead' : 'sworn' });
}

// ---------------------------------------------------------------- Recon (5.7) and the Detachment (5.8)

/** Lanes from your supplied systems to each system (0 for those; Infinity if unreachable). */
export function distances(state) {
  const sup = supplied(state);
  const d = Object.fromEntries(SYSTEM_IDS.map((id) => [id, Infinity]));
  const queue = SYSTEM_IDS.filter((id) => holds(state, sup, id));
  for (const id of queue) d[id] = 0;
  while (queue.length) {
    const id = queue.shift();
    for (const n of neighboursOf(state, id)) if (d[n] === Infinity) { d[n] = d[id] + 1; queue.push(n); }
  }
  return d;
}

/** Recon's reach in lanes: 2, 3 with Quillfen held, +1 with Chalk Sound dark. */
export function reconReach(state) {
  const sup = supplied(state);
  return RULES.reconReach + (holds(state, sup, 'quill') ? SITES.radar.recon : 0) + (state.sys.chalk.owner === 'P' && state.sys.chalk.relay === 'dark' ? RELAY_FX.chalk.dark.recon : 0);
}
/** 'flak' (a Lattice Fortress or higher), 'jam' (Board space at Draw 1+, never with Chalk Sound lit), or null. */
export function reconRisk(state, id) {
  const s = state.sys[id];
  if (s.owner === 'L' && s.F >= 3) return 'flak';
  if (s.owner === 'B' && state.draw.level >= 1 && !(state.sys.chalk.owner === 'P' && state.sys.chalk.relay === 'lit')) return 'jam';
  return null;
}
/** Why Penn cannot fly to `id` now, or null. */
export function reconBlocked(state, id) {
  if (!state.sys[id]) return 'unknown';
  if (state.turn < RULES.reconFrom && !seen(state, 'recon')) return 'early';
  if (!freeActionPhase(state)) return 'phase';
  if (state.recon.turn === state.turn) return 'flown';
  if (state.recon.grounded >= state.turn) return 'grounded';
  if (state.sys[id].owner === 'P') return 'yours';
  const d = distances(state)[id];
  if (!(d <= reconReach(state))) return 'reach';
  return null;
}

/**
 * Where the Detachment can march this turn (5.8, C6): your systems in supply within RULES.detachMove lanes of the one
 * it stands at, through your supplied systems only; { id: lanes }, its own system left out. In SYSTEM_IDS order.
 */
export function detachReach(state) {
  const d = state.detachment;
  if (!d || !d.have || !state.sys[d.at]) return {};
  const sup = supplied(state);
  const dist = { [d.at]: 0 };
  const queue = [d.at];
  while (queue.length) {
    const id = queue.shift();
    if (dist[id] >= RULES.detachMove) continue;
    for (const n of neighboursOf(state, id)) if (dist[n] === undefined && holds(state, sup, n)) { dist[n] = dist[id] + 1; queue.push(n); }
  }
  delete dist[d.at];
  return Object.fromEntries(SYSTEM_IDS.filter((id) => dist[id] !== undefined).map((id) => [id, dist[id]]));
}

/** The system an open request asks you to fight for (5.9): the Detachment may not Take or Raid it meanwhile. */
export const REQUEST_FIGHT = { 'plumb': 'plumb', 'hungry_walk': 'spindle' }; // keys quoted: campaign2-story scans this file for "k: '"
/** The open request that asks you to fight for `id`, or null. */
export const requestAt = (state, id) => (state.requests || []).find((r) => REQUEST_FIGHT[r.id] === id) || null;

/**
 * A Detachment order's outcome, printed on the button before it is pressed (5.8): { blocked, band } where band is the
 * threat mark of the target with the militia kit in your seat. Take needs Favourable, Raid Even. Move and Rest go to a
 * system in detachReach (Rest may also stay where it is); they work from the Detachment's arrival, Take and Raid from
 * turn 7 (the teaching order, 6.4). A Take or Raid target lies next to the Detachment's system or next to a system it
 * can march to ('far' otherwise), and is not a system an open request asks you to fight for ('request').
 */
export function detachOutcome(state, order, id) {
  const d = state.detachment;
  const out = { blocked: null, band: null };
  if (!d || !d.have || !detachKnown(state)) { out.blocked = 'none'; return out; }
  if (!freeActionPhase(state)) { out.blocked = 'phase'; return out; }
  if (d.turn === state.turn) { out.blocked = 'ordered'; return out; }
  if ((d.rest | 0) > 0) { out.blocked = 'rest'; return out; }
  if (order === 'move' || order === 'rest') {
    if (!state.sys[id] || !(id in detachReach(state) || (order === 'rest' && id === d.at && holds(state, supplied(state), id)))) out.blocked = 'where';
    return out;
  }
  if (state.turn < RULES.detachFrom || (state.flags && state.flags.detachWait)) { out.blocked = 'early'; return out; }
  const s = state.sys[id];
  if (!s || !assailable(state, id) || !inReach(state, supplied(state), id) || id === 'crown') { out.blocked = 'target'; return out; }
  if (LINE.includes(id) || s.F >= 3 || Object.values(CAPITALS).includes(id)) { out.blocked = 'fort'; return out; }
  if (order !== 'take' && order !== 'raid') { out.blocked = 'order'; return out; }
  const from = [d.at, ...Object.keys(detachReach(state))];
  if (!neighboursOf(state, id).some((n) => from.includes(n))) { out.blocked = 'far'; return out; }
  if (requestAt(state, id)) { out.blocked = 'request'; return out; }
  out.band = verdictOf(state, { op: 'assault', sys: id, detach: true }).marks;
  if (out.band >= 3) out.blocked = 'band';
  else if (order === 'take' && out.band !== 1) out.blocked = 'band';
  else if (order === 'raid' && out.band !== 2) out.blocked = 'band';
  return out;
}

/**
 * The Detachment falls back (5.8, C6) when the system it stands at is no longer yours in supply (a strike took it, a
 * cut, a purge): to the nearest of your supplied systems by lanes from there (ties in SYSTEM_IDS order), else the
 * Landing. Runs in the enemy phase, after the strikes and the clocks.
 */
function detachFallBack(s, ev) {
  const d = s.detachment;
  if (!d.have) return;
  const sup = supplied(s);
  if (holds(s, sup, d.at)) return;
  let to = CAPITALS.P;
  const seen = new Set([d.at]);
  let ring = [d.at];
  while (ring.length) {
    const next = [];
    for (const id of ring) for (const n of neighboursOf(s, id)) if (!seen.has(n)) { seen.add(n); next.push(n); }
    const found = SYSTEM_IDS.filter((id) => next.includes(id) && holds(s, sup, id));
    if (found.length) { to = found[0]; break; }
    ring = next;
  }
  ev.push({ step: 3, k: 'detachBack', sys: to, from: d.at });
  d.at = to;
}

// ---------------------------------------------------------------- requests (5.9)

export const requestOpen = (state, id) => state.requests.some((r) => r.id === id);

/** Open a request if a slot is free (at most two); `until` is the last turn it can be met. */
function openRequest(s, id, until, events) {
  if (requestOpen(s, id) || s.flags.requestsDone.includes(id) || s.requests.length >= RULES.requests.max) return false;
  s.requests.push({ id, until });
  events.push({ k: 'request', id, until });
  return true;
}
/** A request is met: its reward. `test` (optional) must hold. */
function fulfil(s, id, events, test = null) {
  const r = s.requests.find((x) => x.id === id);
  if (!r || (test && !test(r))) return false;
  s.requests = s.requests.filter((x) => x.id !== id);
  s.flags.requestsDone.push(id);
  events.push({ k: 'requestDone', id });
  if (id === 'hungry_walk') trust(s, 'burl', +1, 'request', events);
  if (id === 'dark_one') trust(s, 'orune', +1, 'request', events);
  if (id === 'quiet_word') { s.flags.testimony = true; proof(s, +1, 'testimony', events); }
  if (id === 'survey') { favour(s, +1, 'survey', events); cores(s, 1, 'survey', events); }
  return true;
}
/** Requests past their deadline at the end of the turn: their penalty. */
function expireRequests(s, events) {
  for (const r of s.requests.slice()) {
    if (r.until > s.turn) continue;
    s.requests = s.requests.filter((x) => x !== r);
    s.flags.requestsDone.push(r.id);
    events.push({ step: 3, k: 'requestExpired', id: r.id });
    if (r.id === 'hungry_walk') {
      trust(s, 'burl', -1, 'ignored', events);
      if (s.sys.spindle.owner === 'T') { loseSystem(s, 'spindle', 'B'); events.push({ step: 3, k: 'purged', sys: 'spindle' }); }
    }
    if (r.id === 'dark_one') trust(s, 'orune', -1, 'ignored', events);
    if (r.id === 'survey') favour(s, -1, 'survey', events);
  }
}

// ---------------------------------------------------------------- results

function supplySnap(s) {
  const set = supplied(s);
  set.owners = Object.fromEntries(SYSTEM_IDS.map((id) => [id, s.sys[id].owner]));
  return set;
}
function supplyChanges(s, before, after, step) {
  const ev = [];
  for (const id of SYSTEM_IDS) {
    const o = s.sys[id].owner;
    if (o === 'I') continue;
    if (before.has(id) && !after.has(id)) ev.push({ step, k: 'cut', sys: id, power: o });
    else if (!before.has(id) && after.has(id) && before.owners[id] === o) ev.push({ step, k: 'uncut', sys: id, power: o });
  }
  return ev;
}
function loseSystem(s, id, power) {
  s.sys[id] = { ...s.sys[id], owner: power, F: RULES.camp.F, cmd: RULES.camp.cmd, doc: RULES.camp.doc, gar: 0 };
  if (LINE.includes(id)) s.sys[id].relay = power === 'B' ? 'lit' : null;
}

/** You gain X (a won assault, the Walk, a Take): sites, cores, relays, trust, acts, Patience, Strand. Returns beats. */
function gain(s, X, before, events, { salvage = true } = {}) {
  const beats = [];
  if (!seen(s, 'drinking2')) beats.push('drinking2');
  const F = SYSTEMS[X].F;
  if (salvage && (LINE.includes(X) || s.sys[X].F >= 3 || F >= 3 || Object.values(CAPITALS).includes(X))) cores(s, 1, 'salvage', events);
  if (X === 'cullet' && !s.flags.cullet) { s.flags.cullet = true; cores(s, SITES.amber.cores, 'amber', events); }
  if (X === CAPITALS.T) s.voices.burl.closed = true;
  if (X === CAPITALS.L) { s.voices.orune.closed = true; s.voices.orune.hostile = false; }
  if (X === CAPITALS.B && s.board === 'mutiny' && !s.flags.files) { s.flags.files = true; proof(s, +1, 'files', events); }
  if (LINE.includes(X)) {
    (s.flags.relayWas ||= {})[X] = before;
    s.sys[X].relay = null;
    s.flags.relayPending = X;
    if (!seen(s, 'logs')) { beats.push('logs'); s.flags.logsAt = s.record.battles; }
    if (s.legacy.ending === 'closing' && seen(s, 'logs') && !seen(s, 'six_mouths')) beats.push('six_mouths');
    if (!s.flags.lineFirst) s.flags.lineFirst = s.turn;
  } else {
    if (before === 'T') trust(s, 'burl', -1, 'taken', events);
    if (before === 'L') trust(s, 'orune', -1, 'taken', events);
  }
  if (!s.patience.have && LINE.some((id) => s.sys[id].owner === 'P')) joinPatience(s, events);
  beats.push(...acts(s, events));
  return beats;
}

function joinPatience(s, events) {
  s.patience.have = true;
  s.patience.hull = 100;
  s.patience.joined = s.turn;
  events.push({ k: 'patience', joined: true });
}

/**
 * Act changes (2.4): Act II at the first Line system held (or the end of turn 6); Act III, and with it the Hearing and
 * the finales, at two Line systems held once turn 8 has ended (12.3 #36, option (b): a rush reached two relays by turn
 * 3 and won Storm the Crown on turn 4), or at the end of turn 11.
 */
function acts(s, events, endOfTurn = false) {
  const beats = [];
  const line = LINE.filter((id) => s.sys[id].owner === 'P').length;
  if (s.flags.act < 2 && (line >= 1 || (endOfTurn && s.turn >= RULES.act1End))) {
    s.flags.act = 2; s.flags.act2Turn = s.turn; beats.push('act2'); dispatch(s, 2, events); events.push({ k: 'act', act: 2 });
  }
  const late = s.turn > RULES.act3From || (endOfTurn && s.turn >= RULES.act3From);
  if (s.flags.act < 3 && ((line >= 2 && late) || (endOfTurn && s.turn >= RULES.act2End))) {
    s.flags.act = 3; s.flags.act3Turn = s.turn; beats.push('act3'); dispatch(s, 3, events); events.push({ k: 'act', act: 3 });
    if (!endOfTurn) see(s, 'idea_hearing'); // the act card plays in this debrief (at the end of a turn, in the next report)
    if (s.board === 'board') s.flags.hearingDue = true;
  }
  return beats;
}

/**
 * Apply the result of the battle in progress.
 *   result = { won, ticks, eliminated, withdrawn, keep, tagged?, goal?, seen? } (campaign-flow resultOf; tagged and
 *   goal from goal.js, seen: the enemy mechanics met)
 * Returns { state, events, beats }.
 */
export function applyResult(state, result) {
  const b = state.battle;
  if (!b || !b.started || !BATTLE_OPS.includes(b.op)) throw new Error('applyResult: no battle in progress');
  if (b.result) throw new Error('applyResult: result already applied');
  const s = clone(state);
  const X = b.sys;
  const won = !!result.won;
  const ticks = result.ticks | 0;
  const guardLost = !!(result.goal && result.goal.done === 'lost');
  const fought = !won && (ticks >= RULES.foughtTicks || !!result.eliminated || guardLost);
  const before = supplySnap(s);
  const events = [{ k: 'result', op: b.op, kind: b.kind, sys: X, won, fought, withdrawn: !!result.withdrawn }];
  let beats = [];
  s.record.battles += 1;
  // what the battle taught (6.3): its goal kinds and your new things when fought, the enemy's from its events
  for (const t of [...(won || fought ? b.tags || [] : []), ...((result.seen || []).filter((t) => typeof t === 'string'))]) if (!s.seen.tags.includes(t)) s.seen.tags.push(t);
  // Patience (5.6): her hull in bands, or the dock
  const finale = b.kind === 'hold' || b.kind === 'storm';
  if (b.patience) {
    s.patience.flown = true;
    const p = result.tagged && result.tagged.patience;
    if (finale) s.flags.patienceFinale = !!(p && p.alive === 0); // the epilogue's "lost in the finale" (9.2)
    if (p && p.alive === 0) {
      s.patience.dock = RULES.patience.dock;
      s.patience.hull = 0;
      s.patience.lost += 1;
      s.record.patienceLost += 1;
      events.push({ k: 'patienceLost' });
      if (DL(s).patienceFavour && s.board !== 'mutiny') favour(s, -1, 'patience', events);
    } else {
      if (p) s.patience.hull = Math.max(25, Math.floor((p.pct | 0) / 25) * 25);
      s.patience.battles += 1;
      if (RULES.patience.refitAt.includes(s.patience.battles) && s.patience.refits.length < 3) s.flags.refitPending = true;
      events.push({ k: 'patienceHull', hull: s.patience.hull });
    }
  }
  if (won) {
    s.record.streak = 0;
    if (b.kind === 'assault' || b.kind === 'beacon') {
      const was = s.sys[X].owner;
      s.sys[X] = { ...s.sys[X], owner: 'P', gar: RULES.takenGar };
      events.push({ k: 'gain', sys: X });
      if (b.kind === 'beacon') {
        s.flags.beacon = 'won';
        s.detachment.have = true;
        s.detachment.joined = s.turn;
        s.detachment.at = X; // found at Quillfen, where it was dug in
        beats.push('strand_found');
      }
      beats.push(...gain(s, X, was, events));
    } else if (b.kind === 'relieve') {
      s.sys[X] = { ...s.sys[X], owner: 'P', gar: result.keep ? RULES.keptGar : RULES.takenGar };
      s.flags.plumb = 'saved';
      s.flags.ledgerPending = true;
      fulfil(s, 'plumb', events);
      events.push({ k: 'gain', sys: X, keep: !!result.keep });
      beats.push(...gain(s, X, 'I', events, { salvage: false }));
    } else if (b.kind === 'walk') {
      s.sys.spindle = { ...s.sys.spindle, owner: 'P', gar: RULES.takenGar };
      fulfil(s, 'hungry_walk', events);
      events.push({ k: 'gain', sys: 'spindle', walk: true });
      beats.push(...gain(s, 'spindle', 'B', events, { salvage: false }));
    } else if (b.kind === 'defend') {
      if (s.sys[X].owner === 'P') {
        for (const k of s.pending.strikes) if (k.tgt === X && !k.done) k.done = 'beaten';
        s.pending.skipNext = X;
        events.push({ k: 'held', sys: X, gar: s.sys[X].gar });
      }
    }
    // the Detachment went in with you: it stands at the system it helped take or hold (5.8, C6: "a battle it joined and
    // won leaves it at that system", a defence included)
    if (b.join && s.detachment.have && !finale && ['assault', 'relieve', 'walk', 'defend'].includes(b.kind) && s.sys[X].owner === 'P' && s.detachment.at !== X) {
      events.push({ k: 'detachMove', sys: X, from: s.detachment.at, joined: true });
      s.detachment.at = X;
    }
    if (finale) {
      // the epilogue's "He went down with his rifles" (9.2): the Detachment fought the finale and none of it came back
      const st = result.tagged && result.tagged.strand;
      s.flags.strandFell = !!(b.join && st && st.n > 0 && st.alive === 0);
      if (b.kind === 'storm') { s.sys.crown = { ...s.sys.crown, owner: 'P', gar: 0 }; s.flags.stormed = true; }
      s.flags.finale = b.kind;
      beats.push(b.kind === 'storm' ? 'crown' : 'crown_hold');
      s.phase = 'decision';
      s.record.finalTurn = s.turn;
    }
  } else {
    s.record.defeats += 1;
    if (fought) s.record.streak += 1;
    if (b.kind === 'beacon') {
      s.flags.beaconLosses += 1;
      if (s.flags.beaconLosses >= 2) s.flags.beacon = 'never';
    }
    if (b.kind === 'defend' && s.sys[X].owner === 'P') {
      const k = s.pending.strikes.find((t) => t.tgt === X && !t.done);
      const power = k ? k.power : 'T';
      for (const t of s.pending.strikes) if (t.tgt === X && !t.done) t.done = 'lost';
      loseSystem(s, X, power);
      s.record.struck += 1;
      events.push({ k: 'lost', sys: X, power });
    }
  }
  if (s.flags.threeDue && !seen(s, 'three')) { beats.push('three'); s.flags.threeDue = false; }
  if (s.flags.haleDue && !seen(s, 'hale_review')) { beats.push('hale_review'); s.flags.haleDue = false; }
  // `logs_signed` follows `logs` in the next debrief (2.6, 7.3)
  if (seen(s, 'logs') && !seen(s, 'logs_signed') && s.flags.logsAt != null && s.record.battles > s.flags.logsAt) beats.push('logs_signed');
  const cuts = supplyChanges(s, before, supplySnap(s), 1);
  events.push(...cuts);
  for (const id of beats) see(s, id);
  beats = DEBRIEF_BEATS.filter((id) => beats.includes(id));
  s.battle = { ...b, result: { won, fought, ticks, keep: !!result.keep, cuts } };
  if (s.phase !== 'decision') s.phase = 'debrief';
  return { state: s, events, beats };
}

// ---------------------------------------------------------------- strikes (5.10)

/** The strike strength of each power now (5.10). */
export function strikeStrength(state, power) {
  const draw = state.draw.level;
  if (power === 'T') return Math.min(RULES.maxStrike, 1 + Math.ceil(draw / 2) + (state.legacy.ending === 'well' ? 1 : 0));
  if (power === 'L') return Math.max(1, Math.min(RULES.maxStrike, 1 + Math.floor(draw / 2) + (state.sys.mirror.owner === 'P' && state.sys.mirror.relay === 'dark' ? RELAY_FX.mirror.dark.lattice : 0)));
  return Math.max(1, Math.min(RULES.maxStrike, (draw >= 3 ? 3 : 2) + (state.sys.ladder.owner === 'P' && state.sys.ladder.relay === 'dark' ? RELAY_FX.ladder.dark.barrage : 0)));
}

/** The strike `power` would announce now, or null: your system next to its supplied space with the lowest Garrison. */
export function strikeTarget(state, power) {
  const sup = supplied(state);
  const src = (id) => state.sys[id].owner === power && sup.has(id);
  const taken = new Set(state.pending.strikes.map((k) => k.tgt));
  const cands = SYSTEM_IDS.filter((id) => id !== CAPITALS.P && state.sys[id].owner === 'P' && !taken.has(id) && NEIGHBOURS[id].some(src));
  if (!cands.length) return null;
  cands.sort((a, b) => state.sys[a].gar - state.sys[b].gar || ORDER[a] - ORDER[b]);
  const tgt = cands[0];
  const srcs = NEIGHBOURS[tgt].filter(src).sort((a, b) => state.sys[b].F - state.sys[a].F || ORDER[a] - ORDER[b]);
  return { power, src: srcs[0], tgt, S: strikeStrength(state, power) };
}

/** Which powers are due to announce a strike at the end of this turn (in priority: the Board, the broods, the Lattice). */
export function strikesDue(state) {
  const t = state.turn;
  const due = [];
  const w = state.pending.waiting || [];
  if (state.board === 'mutiny' && state.flags.mutinyTurn !== null) {
    const n = t - state.flags.mutinyTurn;
    if ((n > 0 && n % RULES.barrageEvery === 0) || w.includes('B')) due.push('B');
  }
  if (!state.voices.burl.compact && state.sys[CAPITALS.T].owner === 'T' && ((t >= RULES.thornFrom && t % 2 === 0) || w.includes('T'))) due.push('T');
  const o = state.voices.orune;
  if (o.hostile && !o.compact && state.sys[CAPITALS.L].owner === 'L' && o.since !== null) {
    const n = t - o.since;
    if ((n > 0 && n % RULES.latticeEvery === 0 && t >= RULES.thornFrom) || w.includes('L')) due.push('L');
  }
  return due;
}

/** Will an announced strike hold or fall as things stand? */
export function strikeOutcome(state, k) {
  if (k.done) return k.done;
  return state.sys[k.tgt].owner === 'P' && state.sys[k.tgt].gar >= k.S ? 'hold' : 'fall';
}

// ---------------------------------------------------------------- the enemy phase

/**
 * The enemy phase: 1 the result, 2 strikes land, 3 clocks (the Draw, Plumb Station's deadline, Patience, requests,
 * the acts, Strand), 4 announcements (at most one strike). Then the turn number rises and the phase is 'report'.
 */
export function enemyPhase(state) {
  if (['proving', 'decision', 'done'].includes(state.phase)) throw new Error(`enemyPhase: not in phase ${state.phase}`);
  if (state.flags.relayPending) throw new Error('enemyPhase: the relay choice is due first');
  if (state.flags.ledgerPending) throw new Error('enemyPhase: the Ledger choice is due first');
  if (state.flags.hearingDue) throw new Error('enemyPhase: the Hearing is due first');
  const b = state.battle;
  if (b && BATTLE_OPS.includes(b.op) && b.started && !b.result) throw new Error('enemyPhase: the battle result is not applied');
  const s = clone(state);
  const ev = [];
  let snap = supplySnap(s);

  // 1. the result
  if (b && b.started) {
    if (b.result) {
      ev.push({ step: 1, k: 'result', op: b.op, sys: b.sys, won: b.result.won, fought: b.result.fought });
      for (const c of b.result.cuts || []) ev.push({ ...c, step: 1 });
    } else ev.push({ step: 1, k: 'op', op: b.op, sys: b.sys });
  }
  const standby = !!(b && b.op === 'standby');
  s.battle = null;

  // 2. strikes land, in the order announced
  for (const k of s.pending.strikes) {
    const e = { step: 2, k: 'strike', power: k.power, src: k.src, tgt: k.tgt, S: k.S };
    if (k.done === 'beaten') e.outcome = 'beaten';
    else if (k.done === 'lost') e.outcome = 'lost';
    else if (s.sys[k.tgt].owner !== 'P' || !k.src || s.sys[k.src].owner !== k.power || !snap.has(k.src)) e.outcome = 'cancelled';
    else if (s.sys[k.tgt].gar >= k.S) {
      e.before = s.sys[k.tgt].gar; // the enemy phase replays it exactly (starmap2 displayState2)
      s.sys[k.tgt].gar = Math.max(0, s.sys[k.tgt].gar - (k.power === 'B' ? 2 : 1));
      e.outcome = 'held';
      e.gar = s.sys[k.tgt].gar;
    } else {
      loseSystem(s, k.tgt, k.power);
      s.record.struck += 1;
      e.outcome = 'fallen';
    }
    ev.push(e);
    if (e.outcome === 'fallen') {
      const now = supplySnap(s);
      const changes = supplyChanges(s, snap, now, 2);
      e.cut = changes.filter((c) => c.k === 'cut' && c.power === 'P').map((c) => c.sys);
      ev.push(...changes);
      snap = now;
    }
  }
  s.pending.strikes = [];

  // 3. clocks
  if (s.draw.level < RULES.maxDraw) {
    const pace = drawPace(s);
    s.draw.pips += pace;
    ev.push({ step: 3, k: 'drawPips', pace, pips: s.draw.pips });
    while (s.draw.pips >= RULES.drawPips && s.draw.level < RULES.maxDraw) {
      s.draw.pips -= RULES.drawPips;
      s.draw.level += 1;
      ev.push({ step: 3, k: 'drawLevel', level: s.draw.level });
      if (s.favour >= 1 && s.board !== 'mutiny') cores(s, 1, 'shipment', ev);
      if (s.draw.level >= 3 && !s.voices.orune.compact && !s.voices.orune.hostile && s.sys[CAPITALS.L].owner === 'L') {
        s.voices.orune.hostile = true;
        s.voices.orune.since = s.turn;
        s.flags.desperate = true;
        ev.push({ step: 3, k: 'hostile', power: 'L', why: 'draw' });
      }
    }
    if (s.draw.level >= RULES.maxDraw) s.draw.pips = 0;
  }
  if (s.flags.plumb === 'besieged' && s.sys.plumb.owner === 'I' && s.turn >= RULES.plumbDeadline) {
    loseSystem(s, 'plumb', 'T');
    s.flags.plumb = 'fallen';
    s.flags.ledger = 'lost';
    s.requests = s.requests.filter((r) => r.id !== 'plumb');
    ev.push({ step: 3, k: 'plumbFallen' });
    const now = supplySnap(s);
    ev.push(...supplyChanges(s, snap, now, 3));
    snap = now;
  }
  const P = s.patience;
  if (P.have) {
    if (P.dock > 0) {
      P.dock -= 1;
      if (P.dock === 0) { P.hull = RULES.patience.back; ev.push({ step: 3, k: 'patienceBack', hull: P.hull }); }
    } else if (!P.deployed && P.hull < 100) {
      // +25 % a turn; a Stand-by turn keeps her at the Long Haul mooring, which repairs +25 % more (5.6, 4.3)
      P.hull = DL(s).patienceFull ? 100 : Math.min(100, P.hull + RULES.patience.repair + (standby ? SITES.mooring.patienceRepair : 0));
      ev.push({ step: 3, k: 'patienceRepair', hull: P.hull });
    }
  }
  P.deployed = false;
  detachFallBack(s, ev);
  if (s.detachment.rest > 0) s.detachment.rest -= 1;
  expireRequests(s, ev);
  if (!P.have && s.turn + 1 >= RULES.patienceBy) joinPatience(s, ev);
  const actBeats = acts(s, ev, true);
  if (actBeats.length) s.flags.actBeats = [...(s.flags.actBeats || []), ...actBeats];
  // the Charter depot (5.5): one Reserve, once, while the Board holds Brine Ladder and you are next to it
  if (!s.flags.depot && s.board === 'board' && s.sys.ladder.owner === 'B' && NEIGHBOURS.ladder.some((n) => holds(s, snap, n))) {
    s.flags.depot = true;
    ev.push({ step: 3, k: 'reserve', why: 'depot', added: addReserves(s, 1) });
  }

  // 4. announcements: at most one strike lands per turn; a displaced one waits a turn
  const due = strikesDue(s);
  s.pending.waiting = [];
  if (due.length) {
    if (s.pending.skipNext) {
      ev.push({ step: 4, k: 'skipped', sys: s.pending.skipNext });
      s.pending.skipNext = false;
    } else {
      let announced = false;
      for (const power of due) {
        const k = strikeTarget(s, power);
        if (!k) continue;
        if (!announced) { s.pending.strikes.push(k); ev.push({ step: 4, k: 'announce', ...k, outcome: strikeOutcome(s, k) }); announced = true; }
        else s.pending.waiting.push(power);
      }
    }
  }
  const offer = reliefOffer(s);
  if (offer) ev.push({ step: 4, k: 'relief', by: offer.by });

  s.turn += 1;
  strandArrives(s);
  s.phase = 'report';
  s.report = null;
  return { state: s, events: ev };
}

// ---------------------------------------------------------------- the situation report

function beatDue(s, id) {
  switch (id) {
    case 'ring': return s.turn >= 1;
    case 'mott_call': return s.turn >= RULES.requestsFrom && s.sys.plumb.owner === 'I';
    // after The Beacon, strand_found was his entrance. Strand reports from turn 5 (C7 pacing, 6.4: the Ledger, the
    // Workshop, the first light-or-dark card and Patience take turns 1-4 on a fast route; his orders open on turn 7)
    // A voice's first words go first (they open its request): Strand waits for a report without one
    case 'column': return s.detachment.have && s.flags.beacon !== 'won' && s.turn >= RULES.columnFrom
      && !['burl', 'orune'].some((v) => !seen(s, v) && beatDue(s, v));
    case 'draw': return LINE.some((x) => s.sys[x].owner === 'P' && s.sys[x].relay);
    case 'burl': return s.turn >= 6;
    case 'patience': return s.patience.have;
    case 'recon': return s.turn >= RULES.reconFrom;
    case 'orune': return s.turn >= 8 || !!s.flags.latticeFought;
    case 'ilun_truth': return s.voices.orune.spoke && (s.legacy.stance === 'pact' || s.legacy.stance === 'war');
    case 'listening': return s.voices.burl.spoke && s.voices.orune.spoke && s.voices.burl.trust >= 1 && s.voices.orune.trust >= 1;
    case 'hearing_preview': return s.flags.act >= 2;
    case 'desperate': return !!s.flags.desperate;
    case 'plumb_fallen': return s.flags.plumb === 'fallen';
    default: return false;
  }
}

/** A beat's effect when it plays (the voices speak, requests open). */
function beatEffect(s, id, events) {
  if (id === 'mott_call') openRequest(s, 'plumb', RULES.plumbDeadline, events);
  if (id === 'burl') {
    s.voices.burl.spoke = true;
    if (s.voices.burl.bonus) { trust(s, 'burl', s.voices.burl.bonus, 'closing', events); s.voices.burl.bonus = 0; }
    if (s.sys.spindle.owner === 'T') openRequest(s, 'hungry_walk', s.turn + RULES.requests.window - 1, events);
  }
  if (id === 'orune') {
    s.voices.orune.spoke = true;
    openRequest(s, 'dark_one', s.turn + RULES.requests.window - 1, events);
  }
  if (id === 'listening') { trust(s, 'burl', +1, 'listening', events); trust(s, 'orune', +1, 'listening', events); }
}

/** Requests that open without a beat (5.9): Hale's quiet word and Brask's survey, from Act II. */
function openQuiet(s, events) {
  if (s.flags.act < 2 || s.board !== 'board') return;
  if (s.legacy.ending === 'watch') openRequest(s, 'quiet_word', s.turn + RULES.requests.window - 1, events);
  if (LINE.some((id) => s.sys[id].owner === 'P' && s.sys[id].relay === 'lit')) openRequest(s, 'survey', s.turn + RULES.requests.window - 1, events);
}

/**
 * The situation report for the turn that just began: at most one beat (queue of 2.6), the requests that open, and
 * status lines (ids) from the enemy phase's events. Stored in state.report; a second call in the same turn returns it.
 */
export function reportFor(state, events = []) {
  if (state.report && state.report.turn === state.turn) {
    const r = state.report;
    return { state: clone(state), beat: r.beat, status: clone(r.status), more: clone(r.more), opened: clone(r.opened || []), acts: clone(r.acts || []), teach: clone(r.teach || []), ideas: clone(r.ideas || []), ...(r.also ? { also: clone(r.also) } : {}) };
  }
  const s = clone(state);
  const opened = [];
  // act cards that came at the end of a turn (2.4: Act II at the end of turn 6, Act III at the end of turn 11) play here;
  // an act reached in a battle plays in that debrief
  const acts = (s.flags.actBeats || []).filter((id) => !seen(s, id));
  for (const id of acts) see(s, id);
  s.flags.actBeats = [];
  // 6.4: the event ideas of this report (the first Compact offer, the Hearing's act card, Patience's beat) go first; a
  // beat that would bring a fixed idea waits
  const ideas = [];
  const known = (idea) => seen(s, `idea_${idea}`);
  const teachIdea = (idea) => { if (!known(idea)) { see(s, `idea_${idea}`); ideas.push(idea); } };
  const events0 = [];
  if (!known('compacts') && ['burl', 'orune'].some((w) => !compactBlocked({ ...s, phase: 'orders' }, w))) events0.push('compacts');
  if (!known('hearing') && acts.includes('act3')) events0.push('hearing');
  const joins = !seen(s, 'patience') && beatDue(s, 'patience'); // Patience's beat is an event: it plays first
  const waits = (id) => (events0.length || joins) && IDEA_OF[id] && !EVENT_IDEAS.includes(IDEA_OF[id]) && !known(IDEA_OF[id]);
  const beat = joins ? 'patience' : REPORT_BEATS.find((id) => !seen(s, id) && beatDue(s, id) && !waits(id)) || null;
  if (beat) { see(s, beat); beatEffect(s, beat, opened); if (IDEA_OF[beat]) teachIdea(IDEA_OF[beat]); }
  for (const e of events0) teachIdea(e);
  // a beat displaced by the queue still opens its request and lets its voice speak (one idea a turn, 6.4)
  // `also` names such a beat, so the report still shows the voice's first words after its own beat
  const also = [];
  for (const id of ['burl', 'orune']) if (!s.voices[id].spoke && beatDue(s, id) && s.turn >= (id === 'burl' ? 7 : 9)) { see(s, id); beatEffect(s, id, opened); teachIdea('voices'); also.push(id); }
  if (opened.length) teachIdea('requests'); // a voice's (or Mott's) request comes with its card
  if (s.turn >= RULES.workshopFrom) teachIdea('workshop');
  // requests that open without a beat, and the Detachment's orders, wait for a report with no other idea
  if (known('requests') || !ideas.length) {
    const n = opened.length;
    openQuiet(s, opened);
    if (opened.length > n) teachIdea('requests');
  }
  if (s.detachment.have && s.turn >= RULES.detachFrom && !known('detach')) {
    if (!ideas.length || s.turn >= RULES.ideaBy.detach) { s.flags.detachWait = false; teachIdea('detach'); } else s.flags.detachWait = true;
  }
  const lines = statusLines(s, events);
  const status = lines.slice(0, 2);
  const more = lines.slice(2);
  const teach = newcomerTeach(s, events, lines);
  s.report = { turn: s.turn, beat, status, more, opened, acts, teach, ideas };
  if (also.length) s.report.also = also; // rare (no policy route meets it): present only when a voice was displaced
  return { state: s, beat, status, more, opened, acts, teach, ideas, ...(also.length ? { also: also.slice() } : {}) };
}

/**
 * 3.3: without a recorded Chapter 1 (a chosen history), the first report that uses supply, Garrison, strikes, Reserves
 * or Board favour adds one extra sentence (Chapter 1's TEACH text, shortened; ch2/story.js TEACH2). Marked in
 * seen.beats as `teach_<id>` so each comes once.
 */
function newcomerTeach(s, events, lines) {
  if (s.legacy.source === 'played') return [];
  const uses = {
    favour: s.turn >= 1,
    supply: lines.some((l) => l.id === 'ownCutOff') || events.some((e) => e.k === 'cut' || e.k === 'uncut'),
    garrison: lines.some((l) => l.id === 'strikeAnnounced' || l.id === 'strikeHeld'),
    strikes: lines.some((l) => l.id === 'strikeAnnounced' || l.id === 'strikeFell'),
    reserves: events.some((e) => (e.k === 'reserve' || e.k === 'dispatch') && e.added > 0),
  };
  const out = [];
  for (const id of NEWCOMER_TEACH) if (uses[id] && !seen(s, `teach_${id}`)) { see(s, `teach_${id}`); out.push(id); }
  return out;
}

function statusLines(s, events) {
  const out = [];
  for (const e of events) {
    if (e.k === 'announce') out.push({ id: 'strikeAnnounced', sys: e.tgt, args: { power: e.power, src: e.src, S: e.S, outcome: e.outcome } });
    else if (e.k === 'strike' && e.outcome === 'fallen') out.push({ id: 'strikeFell', sys: e.tgt, args: { power: e.power, cut: e.cut || [] } });
    else if (e.k === 'strike' && e.outcome === 'held') out.push({ id: 'strikeHeld', sys: e.tgt, args: { gar: e.gar } });
    else if (e.k === 'drawLevel') out.push({ id: 'drawLevel', sys: 'crown', args: { level: e.level } });
    else if (e.k === 'plumbFallen') out.push({ id: 'plumbFallen', sys: 'plumb', args: {} });
    else if (e.k === 'requestExpired') out.push({ id: 'requestExpired', sys: null, args: { id: e.id } });
    else if (e.k === 'patienceBack') out.push({ id: 'patienceBack', sys: null, args: { hull: e.hull } });
    else if (e.k === 'cut' && e.power === 'P') out.push({ id: 'ownCutOff', sys: e.sys, args: {} });
    else if (e.k === 'hostile') out.push({ id: 'latticeHostile', sys: CAPITALS.L, args: { why: e.why || 'assault' } });
  }
  if (!out.length && s.turn > 1) out.push({ id: 'quiet', sys: null, args: {} });
  return out;
}

/** The star-map header (10.1): Turn · Favour (a road badge after the Hearing) · Cores · Reserves · Draw. */
export function header(state) {
  const h = { turn: state.turn, act: state.flags.act, reserves: state.reserves };
  if (state.board === 'board') h.favour = state.favour; else h.road = state.board;
  if (state.turn >= RULES.workshopFrom) h.cores = state.cores;
  if (seen(state, 'draw') || state.turn >= 6) h.draw = { level: state.draw.level, pips: state.draw.pips, pace: drawPace(state) };
  return h;
}

/**
 * What the star map shows for each system: { owner, supplied, cut, dist, legal, gar?, strength?, range?, relay?,
 * fields? }. Exact strength next to your supply, for the system Penn flew over, and everywhere while Mott keeps the
 * Ledger at a Plumb Station of yours; a range two lanes away.
 */
export function mapIntel(state) {
  const sup = supplied(state);
  const dist = distances(state);
  const ops = legalOps(state);
  const mast = holds(state, sup, 'plumb') && state.flags.ledger === 'kept';
  const flown = state.recon.sys && state.recon.until >= state.turn ? state.recon.sys : null;
  const out = {};
  for (const id of SYSTEM_IDS) {
    const o = state.sys[id].owner;
    const v = { owner: o, supplied: sup.has(id), cut: o !== 'I' && !sup.has(id), dist: dist[id], legal: ops.filter((p) => p.sys === id).map((p) => p.op) };
    if (LINE.includes(id)) v.relay = o === 'B' ? 'lit' : o === 'P' ? state.sys[id].relay : null;
    if (o === 'P') v.gar = state.sys[id].gar;
    else if (id !== CAPITALS.P && (dist[id] <= 2 || mast || flown === id)) {
      const st = enemyStrength(state, id);
      if (st !== null) {
        if (dist[id] === 1 || mast || flown === id) v.strength = st;
        else { const r = round50(st); const lo = Math.floor(r / RULES.rangeWidth) * RULES.rangeWidth; v.range = [lo, lo + RULES.rangeWidth]; }
        if (flown === id) v.fields = enemyFields(state, id);
      }
    }
    out[id] = v;
  }
  return out;
}

/** the operation the map uses to measure a system's defender, or null (the Board's before a Mutiny is measured as a
 *  Mutiny assault would be) */
function measureOp(state, id) {
  const o = state.sys[id].owner;
  if (o === 'P' || id === CAPITALS.P) return null;
  if (o === 'I') return { state, op: { op: 'relieve', sys: id } };
  if (o === 'B' && state.board !== 'mutiny') return { state: { ...state, board: 'mutiny' }, op: { op: 'assault', sys: id } };
  return { state, op: { op: 'assault', sys: id } };
}
/** The strength the map shows for an enemy (or besieged) system. */
export function enemyStrength(state, id) {
  const m = measureOp(state, id);
  return m ? verdictOf(m.state, m.op).them : null; // card numbers only: no lines or toggles (each toggle is a battle build)
}
function enemyFields(state, id) {
  const m = measureOp(state, id);
  return m ? buildBattle(m.state, m.op).card.fields : null;
}

// ---------------------------------------------------------------- the end (2.5, 9)

/** The endings the decision offers (2.5). */
export function endings(state) {
  const out = ['well'];
  if (state.proof >= breakingNeed(state)) out.push('breaking');
  if (state.voices.burl.compact && state.voices.orune.compact && state.draw.level <= RULES.measureDraw && state.flags.finale === 'storm') out.push('measure');
  return out;
}

/** The Endings sheet (10.1): each ending's gates with the numbers behind them, and the Draw's projection. */
export function endingsSheet(state) {
  const road = state.board === 'board' ? null : state.board;
  const need = breakingNeed(state);
  const proj = drawProjection(state);
  return {
    well: { open: true },
    breaking: { open: state.proof >= need, proof: state.proof, need, needIfSworn: breakingNeed(state, 'charter'), road },
    measure: {
      open: state.voices.burl.compact && state.voices.orune.compact && state.draw.level <= RULES.measureDraw && state.board !== 'charter',
      root: state.voices.burl.compact, facet: state.voices.orune.compact, burlTrust: state.voices.burl.trust, oruneTrust: state.voices.orune.trust,
      draw: state.draw.level, drawOk: state.draw.level <= RULES.measureDraw, storm: state.board !== 'charter', closed: state.draw.level > RULES.measureDraw || state.board === 'charter',
    },
    projection: proj,
  };
}

/** The medal of 9.1: Gold (13 turns or fewer, no defeat, no relief, never on Easy), Silver (16, at most 2 defeats). */
export function medal(state) {
  const r = state.record;
  const turns = r.finalTurn ?? state.turn;
  const level = r.lowest || levelOf(state);
  let m = 'bronze';
  if (turns <= RULES.medal.gold && r.defeats === 0 && r.reliefs === 0 && level !== 'easy') m = 'gold';
  else if (turns <= RULES.medal.silver && r.defeats <= RULES.medal.silverDefeats) m = 'silver';
  return { medal: m, turns, battles: r.battles, defeats: r.defeats, reliefs: r.reliefs, level, hard: level === 'hard' };
}

/** The commendations of 9.1 (no effect on play). */
export function commendations(state) {
  const out = [];
  if (state.patience.have && state.patience.lost === 0) out.push('whistles');
  if (LINE.every((id) => state.sys[id].owner === 'P' && state.sys[id].relay === 'dark')) out.push('lightsOut');
  if (state.flags.ending === 'measure') out.push('threeVoices');
  if (state.flags.beacon === 'won') out.push('strandHome');
  if (state.flags.ledger === 'kept' && state.flags.plumb !== 'fallen' && state.sys.plumb.owner === 'P') out.push('ledgerKept');
  if (state.record.struck === 0) out.push('noStepBack');
  return out;
}

/** Which epilogue panels apply (9.2), as flags for ch2/story.js. */
export function epilogue(state) {
  const ending = state.flags.ending;
  return {
    ending, broken: ending === 'well' && hasCompact(state),
    strand: state.flags.strandFell ? 'fallen' : state.flags.beacon === 'never' ? 'never' : state.detachment.have ? 'home' : 'never',
    patience: !state.patience.have ? 'none' : state.patience.lost === 0 ? 'whistles' : state.flags.patienceFinale ? 'lost' : 'limps',
    ledger: state.flags.ledger === 'kept' ? 'kept' : state.flags.ledger === 'handed' ? 'handed' : 'lost',
    hale: state.legacy.ending, testified: !!state.flags.testimony,
    echo: `${state.legacy.ending}_${ending}`,
  };
}

/** The record Chapter 2 leaves for a later chapter (profile.legacy.c2, 9.3), or null before the end. */
export function legacyOf2(state) {
  if (!state || state.phase !== 'done' || !state.flags.ending) return null;
  return {
    ending: state.flags.ending, road: state.board, compacts: { burl: state.voices.burl.compact, orune: state.voices.orune.compact },
    relays: Object.fromEntries(LINE.map((id) => [id, state.sys[id].owner === 'P' ? state.sys[id].relay : state.sys[id].owner])),
    ledger: state.flags.ledger || 'lost', proof: state.proof, draw: state.draw.level, medal: medal(state).medal, level: levelOf(state),
    seed: state.seed | 0, source: state.legacy.source,
  };
}

/** Is the state a Chapter 2 save (the store's migrate check, 11.4)? */
export const isChapter2 = (s) => !!s && s.chapter === 2 && !!s.sys && SYSTEM_IDS.every((id) => s.sys[id]);

/** The Workshop items in effect (re-exported for the client). */
export { workshopKit, beaconDue };
