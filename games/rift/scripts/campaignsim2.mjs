// Chapter 2 campaign simulator (docs/CHAPTER2.md 8.3, first version for milestone C2). Plays Chapter 2 battles and
// whole campaigns headless with computer stand-ins in the commander's seat, so the campaign can be checked end to end
// without a browser. A separate script from Chapter 1's campaignsim.mjs (untouched): that one imports Chapter 1
// statically and registers its own worker listener, so nothing here imports it inside a worker (bandOf and kitHash
// are imported from it in the main thread only).
//
//   node scripts/campaignsim2.mjs battles [--rows id,id] [--levels easy,standard,hard] [--seeds 1,2] [--jobs 2]
//        [--profile default|patient|siege] [--max 35] [--json out.json]
//      The P0 battle table (ROWS): each row's card (marks, strengths, the new thing) and the stand-in's record.
//   node scripts/campaignsim2.mjs policy <name,name|all> [--canon watch,well,closing] [--seeds 1] [--level standard]
//        [--forced] [--turns 24] [--jobs 2] [--json out.json] [-v]
//      Whole campaigns from canon starts. --forced decides every battle as a win without playing it (fast; the
//      campaign2-reach test uses the same code). Otherwise each battle is played (profile 'better': default, then
//      patient) and Patience's hull is read back from her tag.
//
// The stand-in (8.3 item 2): a Normal Forge computer player with the battle's roster grants (seat 0's kit), casts 1,
// tier 3 (the roster limits it) and Patience pre-placed where the row commits her. Profiles: default, patient (first
// attack two minutes after the enemy's) and siege (holds its first attack for two Breakers, siegeWait 2).
// Full tuning passes are milestone C7. Run it with nice and at most --jobs 2 on the shared host.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { createGame, step } from '../src/sim/game.js';
import { TYPES } from '../src/sim/data.js';
import { taggedHp, goalState, eventTags } from '../src/sim/goal.js';
import { SYSTEM_IDS, LINE, ENEMY_TAGS } from '../src/campaign/ch2/map.js';
import { buildBattle, fixtureState2, clock } from '../src/campaign/ch2/setup.js';
import { canonLegacy, CANON_IDS } from '../src/campaign/ch2/legacy.js';
import {
  newCampaign2, finishProving, provingBattle, reportFor, legalOps, applyFree, launch, applyResult, enemyPhase, buyBlocked,
  compactBlocked, hearingBlocked, strikeOutcome, canPost, reliefOffer, endings, medal, reconBlocked, detachOutcome, detachReach, neighboursOf, RULES,
} from '../src/campaign/ch2/rules.js';

const PATIENT_DELAY = 2400; // 2:00
export const PROFILES = {
  default: {},
  patient: null, // first = the enemy's first attack + 2:00 (per card)
  siege: { siegeWait: 2 },
};
const BATTLE_OPS = ['assault', 'relieve', 'walk', 'defend', 'hold'];

// ---------------------------------------------------------------- one battle

/**
 * One headless Chapter 2 battle with the stand-in in seat 0. `setup` is not modified. Returns
 * { result: 'win' | 'loss' | 'unfinished', ticks, payload } where payload is the battle result of campaign-flow's
 * resultOf (won, ticks, eliminated, withdrawn, keep, tagged, goal, seen), so a campaign applies it unchanged.
 */
export function runBattle2(setup0, card, { profile = 'default', max = 35 } = {}) {
  const setup = structuredClone(setup0);
  setup.players[0].ai = 'normal';
  const tune = { casts: 1, tier: 3, ...(profile === 'patient' ? { first: card.them.first + PATIENT_DELAY } : PROFILES[profile] || {}) };
  setup.scenario.seats[0].aiTune = { ...(setup.scenario.seats[0].aiTune || {}), ...tune };
  const g = createGame(setup);
  const keepSeat = setup.scenario.client.keep;
  const hub = keepSeat != null ? g.ents.find((e) => !e.dead && e.owner === keepSeat && TYPES[e.t].tags.includes('hub')) : null;
  const seen = new Set();
  const end = max * 1200;
  while (!g.over && g.tick < end && g.players[0].alive) { step(g); eventTags(g, g.events, 0, seen); }
  const me = g.players[0];
  const won = !!(g.over && g.winner === me.team && me.alive !== false);
  const payload = {
    won, ticks: g.tick | 0, eliminated: !won && me.alive === false, withdrawn: false,
    keep: won && !!hub && g.ents.some((e) => e.id === hub.id && !e.dead && e.hp > 0),
  };
  if (g.tags) payload.tagged = taggedHp(g);
  if (g.goal) payload.goal = goalState(g);
  payload.seen = [...seen].sort();
  const result = won ? 'win' : g.over || !me.alive ? 'loss' : 'unfinished';
  return { result, ticks: g.tick, payload, skipped: g.scenarioSkipped | 0, battleSeed: setup.seed };
}

/** The band of 9.3 for `wins` of `n` games (as campaignsim.mjs bandOf). */
export function bandOf(wins, n) {
  if (!n) return null;
  const w6 = (wins * 6) / n;
  return w6 >= 4.5 ? 1 : w6 >= 2.5 ? 2 : w6 >= 0.5 ? 3 : 4;
}

// ---------------------------------------------------------------- the P0 battle table

/** One row per P0 battle on its standard-route state (7.2): fixtureState2 options and the operation. */
export const ROWS = [
  { id: 'proving', fx: { turn: 0 }, op: { op: 'proving' } },
  { id: 'cullet', fx: { turn: 1 }, op: { op: 'assault', sys: 'cullet' } },
  { id: 'quill', fx: { turn: 2, hold: ['cullet'] }, op: { op: 'assault', sys: 'quill' } },
  { id: 'beacon', fx: { turn: 2, hold: ['cullet'], legacy: canonLegacy('well'), strand: false }, op: { op: 'assault', sys: 'quill' } },
  { id: 'plumb', fx: { turn: 3, hold: ['cullet'] }, op: { op: 'relieve', sys: 'plumb' } },
  { id: 'hush', fx: { turn: 4, hold: ['cullet', 'plumb'] }, op: { op: 'assault', sys: 'hush' } },
  { id: 'gall', fx: { turn: 5, hold: ['cullet', 'quill', 'plumb'], bought: ['crane'] }, op: { op: 'assault', sys: 'gall' } },
  { id: 'chalk', fx: { turn: 6, hold: ['cullet', 'plumb'], lit: ['gall'], bought: ['jackrigs'] }, op: { op: 'assault', sys: 'chalk' } },
  { id: 'fathom', fx: { turn: 8, seen: ['casters', 'destroy', 'deploy', 'rotted', 'seared', 'siege', 'unfold'], hold: ['cullet', 'plumb', 'spindle'], dark: ['gall', 'chalk'], board: 'mutiny', ladder: true, patience: 100, bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'fathom' }, more: (s) => { s.sys.ladder.owner = 'P'; s.sys.ladder.relay = 'dark'; s.sys.ladder.gar = 1; } },
  { id: 'mirror', fx: { turn: 8, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], patience: 100, bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'mirror', patience: true } },
  { id: 'walk', fx: { turn: 7, hold: ['cullet', 'quill', 'plumb'], lit: ['gall'], bought: ['jackrigs'] }, op: { op: 'walk', sys: 'spindle' }, more: (s) => { s.requests.push({ id: 'hungry_walk', until: 9 }); } },
  { id: 'shardmere', fx: { turn: 9, hold: ['cullet', 'plumb', 'hush'], dark: ['gall', 'chalk'], bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'shardmere' } },
  { id: 'ladder', fx: { turn: 10, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', patience: 100, bought: ['jackrigs', 'crane'], up: { w: 1, a: 0 } }, op: { op: 'assault', sys: 'ladder', patience: true } },
  { id: 'amberdeep', fx: { turn: 11, hold: ['cullet', 'plumb', 'quill', 'spindle'], dark: ['gall', 'chalk', 'fathom'], board: 'mutiny', draw: 1, bought: ['jackrigs', 'crane', 'slips'], up: { w: 1, a: 1 } }, op: { op: 'assault', sys: 'amberdeep' } },
  { id: 'firstlight', fx: { turn: 11, hold: ['cullet', 'plumb', 'hush', 'shardmere'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', draw: 1, hostile: true, bought: ['jackrigs', 'crane', 'slips'], up: { w: 1, a: 1 } }, op: { op: 'assault', sys: 'firstlight' } },
  { id: 'charter', fx: { turn: 12, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'fathom', 'mirror'], board: 'mutiny', draw: 1, patience: 100, bought: ['jackrigs', 'crane', 'slips'], up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'charter', patience: true } },
  { id: 'defend', fx: { turn: 6, hold: ['cullet', 'plumb'], draw: 1, gar: { cullet: 1 }, strikes: [{ src: 'gall', tgt: 'cullet', S: 2 }] }, op: { op: 'defend', sys: 'cullet' } },
  { id: 'hold', fx: { turn: 12, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'], board: 'charter', draw: 3, patience: 100, bought: ['jackrigs', 'crane', 'slips'], up: { w: 1, a: 1 } }, op: { op: 'hold', sys: 'crown', patience: true } },
  { id: 'storm', fx: { turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', draw: 1, bought: ['jackrigs', 'crane', 'slips'], up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'crown' } },
];

/** a row's state and battle */
export function rowBattle(row, { level = 'standard', seed = 1 } = {}) {
  const s = fixtureState2({ ...row.fx, level, seed });
  if (row.more) row.more(s);
  return { state: s, op: row.op, ...buildBattle(s, row.op) };
}

// ---------------------------------------------------------------- policies (8.3 item 6)

/**
 * route: systems to take in order (the first with a legal operation is fought; `wait[id]` holds a system back until
 * that voice has spoken, so taking it moves trust); relay: the relay choice ('light' | 'dark' | 'proof': dark while
 * favour stays 1 for Swear, else light; after the Hearing always dark); ledger: 'hand' | 'keep' | 'auto' (keep while favour is 2 or more); hearing: 'swear' (plead at favour 0) | 'refuse' | 'plead';
 * compacts: voices to sign as soon as allowed; ending: the ending it decides for when offered; finale: when it takes
 * the finale ('ready' when its ending's gate holds, or the route is done, or turn `late`).
 */
// more: systems a policy takes, in order, once its route is done and while its finale is not open yet (Act III waits
// for the end of turn 8, 12.3 #36): a player with turns to wait fights rather than standing by
export const POLICIES2 = {
  charter: { route: ['plumb', 'cullet', 'gall', 'chalk', 'quill', 'hush'], more: ['fathom', 'mirror', 'shardmere'], relay: 'light', hearing: 'swear', ledger: 'hand', compacts: [], ending: 'well', late: 14 },
  measure: { route: ['plumb', 'cullet', 'quill', 'hush', 'spindle', 'gall', 'chalk', 'fathom', 'mirror'], relay: 'dark', hearing: 'refuse', ledger: 'hand', compacts: ['burl', 'orune'], ending: 'measure', late: 16, walk: true, wait: { gall: 'burl', fathom: 'burl', chalk: 'orune', mirror: 'orune', spindle: 'burl' } },
  breaking: { route: ['plumb', 'cullet', 'gall', 'chalk', 'ladder', 'fathom', 'mirror'], relay: 'dark', hearing: 'refuse', ledger: 'keep', compacts: [], ending: 'breaking', late: 16 },
  charter_breaking: { route: ['plumb', 'cullet', 'gall', 'chalk', 'quill', 'hush', 'fathom', 'mirror'], more: ['shardmere'], relay: 'proof', hearing: 'swear', ledger: 'auto', compacts: [], ending: 'breaking', late: 16 },
  conqueror: { route: ['plumb', 'cullet', 'quill', 'gall', 'chalk', 'hush', 'spindle', 'ladder', 'fathom', 'mirror', 'shardmere', 'amberdeep', 'firstlight', 'charter'], relay: 'light', hearing: 'refuse', ledger: 'hand', compacts: [], ending: 'breaking', late: 18 },
  rush: { route: ['cullet', 'gall', 'chalk'], more: ['plumb', 'quill', 'hush', 'fathom', 'mirror', 'shardmere'], relay: 'dark', hearing: 'refuse', ledger: 'hand', compacts: [], ending: 'well', late: 0 },
  drifter: { route: ['plumb', 'cullet', 'gall', 'chalk'], more: ['quill', 'hush', 'shardmere', 'mirror', 'fathom'], relay: 'dark', hearing: 'plead', ledger: 'keep', compacts: [], ending: 'well', late: 12, buy: false },
};
const BUY = ['jackrigs', 'crane', 'weapons', 'armor', 'slips', 'crews', 'barrels', 'fuses', 'anchors', 'burners', 'forward'];

const finaleOp = (ops) => ops.find((o) => o.op === 'hold' || (o.op === 'assault' && o.sys === 'crown'));
function finaleReady(s, pol) {
  if (pol.ending === 'measure') return s.voices.burl.compact && s.voices.orune.compact;
  if (pol.ending === 'breaking') return endings({ ...s, flags: { ...s.flags, finale: 'storm' } }).includes('breaking');
  return true;
}

/** The policy's Hearing button, when the Hearing is due (Swear falls back to Plead, Plead to Swear, both to Refuse). */
export function hearingTurn(s, pol) {
  if (!s.flags.hearingDue) return s;
  let c = pol.hearing;
  if (c === 'swear' && hearingBlocked(s, 'swear')) c = hearingBlocked(s, 'plead') ? 'refuse' : 'plead';
  if (c === 'plead' && hearingBlocked(s, 'plead')) c = hearingBlocked(s, 'swear') ? 'refuse' : 'swear';
  return applyFree(s, { a: 'hearing', choice: c }).state;
}

/**
 * The Detachment's order (5.8, C6): march next to the route's next target (or the Crown once the route is done) so it
 * can join that battle; when it already stands there (or cannot march), take a system the policy does not mean to fight
 * itself (a route system may wait for a voice), as C2's policy did.
 */
function detachTurn(s, pol, tryFree) {
  const d = s.detachment;
  const goal = pol.route.find((id) => s.sys[id].owner !== 'P') || (pol.more || []).find((id) => s.sys[id].owner !== 'P') || 'crown';
  const by = (id) => id === goal || neighboursOf(s, goal).includes(id);
  if (!by(d.at)) {
    const reach = detachReach(s);
    const to = Object.keys(reach).find(by) || Object.keys(reach).sort((a, b) => reach[b] - reach[a])[0];
    if (to && tryFree({ a: 'detach', order: 'move', sys: to })) return;
  }
  if (s.turn < RULES.detachFrom) return;
  for (const id of SYSTEM_IDS) {
    if (s.sys[id].owner === 'P' || LINE.includes(id) || pol.route.includes(id)) continue;
    const out = detachOutcome(s, 'take', id);
    if (!out.blocked && tryFree({ a: 'detach', order: 'take', sys: id })) return;
  }
}

/** The free actions every policy takes before its operation (phase 'orders'). */
export function policyFree(state, pol) {
  let s = state;
  const tryFree = (a) => { try { s = applyFree(s, a).state; return true; } catch { return false; } };
  s = hearingTurn(s, pol);
  // a Compact closes assaults on that people's systems: take the route's open systems of theirs first (the relays to
  // dark), then sign
  const ops0 = legalOps(s);
  const takeFirst = (pw) => pol.route.some((id) => s.sys[id].owner === pw && !(pol.wait && pol.wait[id] && !s.voices[pol.wait[id]].spoke)
    && ops0.some((o) => o.sys === id && o.op === 'assault'));
  for (const who of pol.compacts) if (!compactBlocked(s, who) && !takeFirst(who === 'burl' ? 'T' : 'L')) tryFree({ a: 'compact', who });
  if (pol.buy !== false) for (const it of BUY) if (!buyBlocked(s, it)) { tryFree({ a: 'buy', item: it }); break; }
  if (s.patience.have && s.patience.hull < 50 && s.patience.dock === 0 && s.cores > 3) tryFree({ a: 'refit' });
  const tgt = pol.route.find((id) => s.sys[id].owner !== 'P');
  if (tgt && !reconBlocked(s, tgt)) tryFree({ a: 'recon', sys: tgt });
  if (s.detachment.have) detachTurn(s, pol, tryFree);
  return s;
}

/**
 * The policy's free actions and operation for this turn (phase 'orders'). Returns { state, op, why }; `op` has its
 * toggles set and is legal in the returned state.
 */
export function policyTurn2(state, pol, marksOf = null) {
  let s = policyFree(state, pol);
  const ops = legalOps(s);
  const relief = !!reliefOffer(s);
  const toggles = (o, marks) => ({
    op: o.op, sys: o.sys, relief, patience: !!o.can.patience, join: !!o.can.join,
    host: o.can.burl ? 'burl' : o.can.orune ? 'orune' : null, reserve: s.reserves > 0 && (marks >= 3 || o.op === 'hold' || o.sys === 'crown'),
  });
  const mk = (o) => (marksOf ? marksOf(s, { op: o.op, sys: o.sys }) : 2);
  // strikes that will land: post Reserves, else defend
  for (const k of s.pending.strikes) {
    if (k.done || s.sys[k.tgt].owner !== 'P' || strikeOutcome(s, k) !== 'fall') continue;
    const need = k.S - s.sys[k.tgt].gar;
    if (need > s.reserves) continue;
    for (let i = 0; i < need && canPost(s, k.tgt); i++) s = applyFree(s, { a: 'post', sys: k.tgt }).state;
  }
  const ops2 = legalOps(s);
  const fin = finaleOp(ops2);
  // 'proof': before the Hearing, a relay is taken only while darking it keeps favour 1 for Swear (else it waits for the
  // turn-11 Hearing)
  const waits = (id) => (pol.wait && pol.wait[id] && !s.voices[pol.wait[id]].spoke)
    || (pol.relay === 'proof' && LINE.includes(id) && s.board === 'board' && s.favour < 2);
  const open = (id) => s.sys[id].owner !== 'P' && !waits(id) && ops2.some((o) => o.sys === id && (o.op === 'assault' || o.op === 'relieve' || o.op === 'walk'));
  let target = pol.route.find(open);
  if (!target) target = (pol.more || []).find(open);
  if (fin && (finaleReady(s, pol) && (!target || s.turn >= pol.late))) return { state: s, op: toggles(fin, 4), why: 'finale' };
  const falling = s.pending.strikes.filter((k) => !k.done && s.sys[k.tgt].owner === 'P' && strikeOutcome(s, k) === 'fall');
  if (falling.length) {
    const d = ops2.find((o) => o.op === 'defend' && o.sys === falling[0].tgt);
    if (d) return { state: s, op: toggles(d, mk(d)), why: 'strike' };
  }
  if (target) {
    const cands = ops2.filter((o) => o.sys === target && (o.op === 'assault' || o.op === 'relieve' || o.op === 'walk'));
    const o = (pol.walk && cands.find((c) => c.op === 'walk')) || cands.find((c) => c.op !== 'walk') || cands[0];
    return { state: s, op: toggles(o, mk(o)), why: 'route' };
  }
  if (fin && s.turn >= pol.late) return { state: s, op: toggles(fin, 4), why: 'finale' };
  const fort = ops2.filter((o) => o.op === 'fortify').sort((a, b) => s.sys[a.sys].gar - s.sys[b.sys].gar)[0];
  void ops;
  return { state: s, op: fort ? { op: 'fortify', sys: fort.sys } : { op: 'standby' }, why: 'idle' };
}

/** the choices of a debrief: relay, Ledger, refit (their events go to `events` when given) */
function debrief(s, pol, events = null) {
  const free = (a) => { const r = applyFree(s, a); if (events) events.push(...r.events); return r.state; };
  if (s.flags.relayPending) {
    const c = pol.relay === 'proof' ? (s.board !== 'board' || s.favour >= 2 ? 'dark' : 'light') : pol.relay;
    s = free({ a: 'relay', choice: c });
  }
  if (s.flags.ledgerPending) s = free({ a: 'ledger', choice: pol.ledger === 'auto' ? (s.favour >= 2 ? 'keep' : 'hand') : pol.ledger });
  if (s.flags.refitPending) {
    const pick = ['flak', 'crane', 'magazine'].find((r) => !s.patience.refits.includes(r));
    s = free({ a: 'refitPick', choice: pick });
  }
  return hearingTurn(s, pol);
}

/**
 * Play one whole Chapter 2 campaign. `decide(setup, card, ctx)` returns a battle payload (forced mode passes one that
 * always wins; it gets (setup, card)). onState(state) receives the final state; onTurn(state, report) each turn's
 * report; onStep(kind, state, data) every step for the teaching test: 'orders' (state after the free actions, data
 * { op }), 'battle' (data { card, result, setup }), 'debrief' (data { beats, events }: the result's and the debrief choices'),
 * 'enemy' (data { events }). Returns { policy, canon, seed, finished, turns, ending, log, final }.
 */
export function playCampaign2(name, seed, { canon = 'watch', level = 'standard', turns = 24, decide = null, legacy = null, onState = null, onTurn = null, onStep = null } = {}) {
  const pol = POLICIES2[name];
  if (!pol) throw new Error(`unknown policy ${name}`);
  const L = legacy || canonLegacy(canon, { level, seed });
  let s = newCampaign2(seed, { legacy: L, level });
  const log = [];
  // forced wins: the battle's admitted enemy mechanic counts as met (a played battle marks it from its events)
  const play = decide || ((setup, card) => ({
    won: true, ticks: 6000, seen: card.offered.filter((t) => ENEMY_TAGS.includes(t) && (card.kind === 'hold' || card.kind === 'storm' || t === card.new)),
    ...(card.you.patience !== null ? { tagged: { patience: { n: 1, alive: 1, pct: card.you.patience } } } : {}),
  }));
  const pv = provingBattle(s);
  const pr = play(pv.setup, pv.card, { proving: true });
  s = finishProving(s, { won: !!pr.won }).state;
  let prev = [];
  const firstBuy = []; // the first Workshop purchase (8.3: no first purchase in more than half of the runs)
  while (s.turn <= turns && s.phase !== 'done') {
    const rep = reportFor(s, prev);
    s = { ...rep.state, phase: 'orders' };
    if (onTurn) onTurn(s, rep);
    const was = { done: s.workshop.done.slice(), up: { ...s.up } };
    const t = policyTurn2(s, pol);
    s = t.state;
    if (onStep) onStep('orders', s, { op: t.op });
    if (!firstBuy.length) {
      const item = s.workshop.done.find((id) => !was.done.includes(id)) || (s.up.w > was.up.w ? 'weapons' : s.up.a > was.up.a ? 'armor' : null);
      if (item) firstBuy.push(item);
    }
    const entry = { turn: s.turn, op: t.op.op, sys: t.op.sys || null, why: t.why, beat: rep.beat };
    const L2 = launch(s, t.op);
    s = L2.state;
    if (BATTLE_OPS.includes(t.op.op)) {
      const r = play(L2.setup, L2.card, { turn: s.turn });
      Object.assign(entry, { kind: L2.card.kind, marks: L2.card.threat.marks, you: L2.card.you.strength, them: L2.card.them.strength, new: L2.card.new, won: !!r.won, ticks: r.ticks, patience: t.op.patience ? (r.tagged && r.tagged.patience ? r.tagged.patience.pct : null) : undefined });
      // 6.3: a finale admits every leftover tag; the teaching test fails a route that reaches one with more than one.
      // The finale's own goal kind (survive at The Last Draw, destroy at Storm the Crown) is its lesson, not a leftover
      // (12.3 #37 (a)): `leftover` leaves it out
      if (L2.card.kind === 'hold' || L2.card.kind === 'storm') {
        entry.unseen = L2.card.offered.slice();
        entry.leftover = entry.unseen.filter((t) => t !== (L2.card.kind === 'hold' ? 'survive' : 'destroy'));
      }
      if (onStep) onStep('battle', s, { card: L2.card, result: r, setup: L2.setup });
      const ar = applyResult(s, r);
      const dev = ar.events.slice();
      s = debrief(ar.state, pol, dev);
      entry.beats = ar.beats;
      if (onStep) onStep('debrief', s, { beats: ar.beats, events: dev });
    }
    log.push(entry);
    if (s.phase === 'decision') {
      const ends = endings(s);
      s = applyFree(s, { a: 'decide', ending: ends.includes(pol.ending) ? pol.ending : ends[ends.length - 1] }).state;
      break;
    }
    const e = enemyPhase(s);
    s = e.state;
    prev = e.events;
    if (onStep) onStep('enemy', s, { events: prev });
    for (const ev of prev) if (ev.k === 'strike' && ev.outcome === 'fallen') log.push({ turn: s.turn - 1, lost: ev.tgt, power: ev.power });
  }
  const finished = s.phase === 'done';
  if (onState) onState(s);
  return {
    policy: name, canon: L.ending, seed, finished, turns: finished ? s.record.finalTurn : s.turn - 1, ending: s.flags.ending, log,
    final: {
      battles: s.record.battles, defeats: s.record.defeats, reliefs: s.record.reliefs, board: s.board, proof: s.proof, favour: s.favour,
      cores: s.cores, earned: s.record.earned | 0, draw: s.draw.level, compacts: [s.voices.burl.compact && 'burl', s.voices.orune.compact && 'orune'].filter(Boolean),
      workshop: s.workshop.done.slice(1), up: { ...s.up }, patience: s.patience.have ? s.patience.hull : null, medal: finished ? medal(s).medal : null,
      own: SYSTEM_IDS.filter((id) => s.sys[id].owner === 'P'), firstBuy,
    },
  };
}

/** A battle decider that plays the battle with the stand-in ('better': default, then patient). */
export function playedDecider({ max = 35, profile = 'better' } = {}) {
  return (setup, card) => {
    const tries = profile === 'better' ? ['default', 'patient'] : [profile];
    let r = null;
    for (const p of tries) {
      r = runBattle2(setup, card, { profile: p, max });
      if (r.result === 'win') break;
    }
    return r.payload;
  };
}

// ---------------------------------------------------------------- workers

async function pool(tasks, jobs, data, onResult) {
  const n = Math.max(1, Math.min(jobs, tasks.length));
  if (!tasks.length) return;
  let next = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { ...data, cs2: true } });
    const feed = () => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate().then(resolve); };
    w.on('message', (r) => { onResult(r); feed(); });
    w.on('error', reject);
    feed();
  })));
}

function work(data, t) {
  if (data.kind === 'battle') {
    const row = ROWS.find((r) => r.id === t.id);
    const { setup, card } = rowBattle(row, { level: t.level, seed: t.seed });
    const r = runBattle2(setup, card, { profile: data.profile, max: data.max });
    return { id: t.id, level: t.level, seed: t.seed, result: r.result, ticks: r.ticks, skipped: r.skipped, patience: r.payload.tagged && r.payload.tagged.patience ? r.payload.tagged.patience.pct : null, seen: r.payload.seen };
  }
  const decide = data.forced ? null : playedDecider({ max: data.max });
  return playCampaign2(t.policy, t.seed, { canon: t.canon, level: data.level, turns: data.turns, decide });
}

// ---------------------------------------------------------------- command line

function args(argv) {
  const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; };
  const list = (name, def) => String(opt(name, def)).split(',').filter(Boolean);
  return { opt, list, flag: (n) => argv.includes(`--${n}`), jobs: Math.max(1, Math.min(2, Number(opt('jobs', 1)))) };
}

async function mainBattles(argv) {
  const { opt, list, jobs } = args(argv);
  const rows = list('rows', ROWS.map((r) => r.id).join(','));
  const levels = list('levels', 'standard');
  const seeds = list('seeds', '1,2').map(Number);
  const tasks = [];
  for (const id of rows) for (const level of levels) for (const seed of seeds) tasks.push({ id, level, seed });
  const out = [];
  const t0 = performance.now();
  const data = { kind: 'battle', profile: opt('profile', 'default'), max: Number(opt('max', 35)) };
  if (jobs <= 1) for (const t of tasks) out.push(work(data, t));
  else await pool(tasks, jobs, data, (r) => out.push(r));
  console.log('row          level     marks  you    them   new        wins  band  ticks(avg)  patience  seen');
  const table = [];
  for (const id of rows) for (const level of levels) {
    const rs = out.filter((r) => r.id === id && r.level === level);
    const { card } = rowBattle(ROWS.find((r) => r.id === id), { level, seed: 1 });
    const wins = rs.filter((r) => r.result === 'win').length;
    const band = bandOf(wins, rs.length);
    const avg = rs.length ? Math.round(rs.reduce((n, r) => n + r.ticks, 0) / rs.length) : 0;
    const pat = rs.filter((r) => r.patience !== null).map((r) => r.patience);
    const seen = [...new Set(rs.flatMap((r) => r.seen || []))].sort();
    const unf = rs.filter((r) => r.result === 'unfinished').length;
    table.push({ id, level, marks: card.threat.marks, you: card.you.strength, them: card.them.strength, new: card.new, wins, n: rs.length, unf, band, ticks: avg, patience: pat, seen, skipped: rs.reduce((n, r) => n + r.skipped, 0) });
    console.log(`${id.padEnd(12)} ${level.padEnd(9)} ${String(card.threat.marks).padEnd(6)} ${String(card.you.strength).padEnd(6)} ${String(card.them.strength).padEnd(6)} ${String(card.new || '-').padEnd(10)} ${`${wins}/${rs.length}${unf ? ` (${unf}u)` : ''}`.padEnd(5)} ${String(band).padEnd(5)} ${clock(avg).padEnd(11)} ${(pat.join(',') || '-').padEnd(9)} ${seen.join(',') || '-'}`);
  }
  const within = table.filter((r) => Math.abs(r.band - r.marks) <= 1).length;
  console.log(`\nmarks within one band of the stand-in: ${within} of ${table.length}; scenarioSkipped ${table.reduce((n, r) => n + r.skipped, 0)}; ${Math.round((performance.now() - t0) / 1000)} s`);
  const json = opt('json', null);
  if (json) { writeFileSync(json, JSON.stringify(table, null, 1)); console.log(`saved ${json}`); }
}

function campaignLine(c, verbose) {
  const f = c.final;
  let line = `${c.policy.padEnd(17)} ${c.canon.padEnd(8)} seed ${c.seed}: ${c.finished ? `${c.ending} in ${c.turns}` : `unfinished after ${c.turns}`};`
    + ` ${f.battles} battles, ${f.defeats} lost; road ${f.board}, proof ${f.proof}, draw ${f.draw}, cores ${f.cores} (earned ${f.earned}), compacts ${f.compacts.join('+') || '-'},`
    + ` workshop ${f.workshop.join('+') || '-'} w${f.up.w}a${f.up.a} (first ${f.firstBuy[0] || '-'}), medal ${f.medal || '-'}`;
  const fin = c.log.find((e) => e.unseen);
  if (fin) line += `; unseen at the finale ${fin.unseen.length}${fin.unseen.length ? ` (${fin.unseen.join(',')})` : ''}, leftover ${fin.leftover.length}`;
  if (verbose) for (const e of c.log) line += `\n    T${e.turn} ${e.lost ? `lost ${e.lost} to ${e.power}` : `${e.op} ${e.sys || ''}${e.kind ? ` (${e.kind}, marks ${e.marks}, new ${e.new || '-'}) ${e.won ? 'won' : 'lost'}${e.patience != null ? ` patience ${e.patience}` : ''}` : ''} ${e.why}`}`;
  return line;
}

async function mainPolicy(argv) {
  const { opt, list, flag, jobs } = args(argv);
  const names = argv[1] === 'all' ? Object.keys(POLICIES2) : String(argv[1] || '').split(',');
  if (!names.every((n) => POLICIES2[n])) usage();
  const canons = list('canon', CANON_IDS.join(','));
  const seeds = list('seeds', '1').map(Number);
  const data = { kind: 'policy', forced: flag('forced'), level: opt('level', 'standard'), turns: Number(opt('turns', 24)), max: Number(opt('max', 35)) };
  const tasks = [];
  for (const policy of names) for (const canon of canons) for (const seed of seeds) tasks.push({ policy, canon, seed });
  const out = [];
  const t0 = performance.now();
  const verbose = argv.includes('-v');
  const done = (c) => { out.push(c); console.log(campaignLine(c, verbose)); };
  if (jobs <= 1 || data.forced) for (const t of tasks) done(work(data, t));
  else await pool(tasks, jobs, data, done);
  console.log('');
  for (const name of names) {
    const cs = out.filter((c) => c.policy === name);
    const fin = cs.filter((c) => c.finished);
    const avg = (f, l) => (l.length ? (l.reduce((n, c) => n + f(c), 0) / l.length).toFixed(1) : '-');
    console.log(`${name}: finished ${fin.length} of ${cs.length}; turns avg ${avg((c) => c.turns, fin)}; battles avg ${avg((c) => c.final.battles, cs)}, lost avg ${avg((c) => c.final.defeats, cs)}; cores earned avg ${avg((c) => c.final.earned, cs)}; endings ${fin.map((c) => c.ending).join(',') || '-'}`);
  }
  const first = {};
  for (const c of out) { const k = c.final.firstBuy[0] || '-'; first[k] = (first[k] || 0) + 1; }
  console.log(`first Workshop purchase: ${Object.entries(first).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')} (of ${out.length}; 8.3: none above half)`);
  console.log(`${Math.round((performance.now() - t0) / 1000)} s`);
  const json = opt('json', null);
  if (json) { writeFileSync(json, JSON.stringify(out)); console.log(`saved ${json}`); }
}

function usage() {
  console.log('usage: node scripts/campaignsim2.mjs battles [--rows a,b] [--levels easy,standard,hard] [--seeds 1,2] [--profile default|patient|siege] [--jobs 2]\n'
    + '       node scripts/campaignsim2.mjs policy <name,...|all> [--canon watch,well,closing] [--seeds 1] [--level standard] [--forced] [--jobs 2] [-v]');
  process.exit(1);
}

if (!isMainThread && workerData && workerData.cs2) {
  parentPort.on('message', (t) => parentPort.postMessage(work(workerData, t)));
} else if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  const cmd = { battles: mainBattles, policy: mainPolicy }[argv[0]];
  if (!cmd) usage();
  cmd(argv);
}
