// Campaign rules engine (docs/CAMPAIGN.md sections 3 and 4). Pure and deterministic: no DOM, no clock, no Math.random.
// Every function takes a campaign state (plain JSON, the save of 4.16) and returns a NEW state; the input is never
// mutated. The battle itself (kit, card, game setup) comes from buildBattle in setup.js: this module only decides
// which operations are legal and how the state moves between turns. No text lives here: events, beats and status
// lines are ids with plain-data arguments, rendered by story.js / the UI.
//
// Turn flow (4.2) and the phase each function leaves behind:
//   newCampaign(seed)                  phase 'tutorial', turn 0
//   finishTutorial(state, { skipped }) phase 'report',   turn 1           (debrief beat 'kettle')
//   reportFor(state, events)           phase 'report'   (stores state.report; the controller sets phase 'orders')
//   applyFree(state, action)           free actions in 'report' / 'orders' / 'briefing'; relay choice in 'debrief';
//                                      the decision in 'decision'
//   brief(state, op)                   phase 'briefing' (battle chosen, nothing spent; cancelBrief goes back)
//   launch(state, op?)                 battle: phase 'battle' (spent: Reserve, host, relief, favour, war);
//                                      Fortify / Stand by: phase 'enemy'
//   applyResult(state, result)         phase 'debrief', or 'decision' when Deepbriar is taken
//   enemyPhase(state)                  phase 'report', turn + 1  (the fixed order of 4.11)
//   applyFree(state, { a: 'decide' })  phase 'done'
// Every transition returns { state, events }. launch / currentBattle also return { setup, card } from buildBattle.
//
// Fields added to the save of 4.16 (all plain JSON, all optional on load; store.js fills defaults):
//   battle          also holds Fortify / Stand by ({ op, sys, started: true }) so "one operation per turn" is one check;
//                   battle.result = { won, fought, ticks, keep, cuts } once applyResult has run
//   pending.skipNext  false, or the id of the system whose defence broke the strike force (truthy = skip)
//   flags.relayPending  the relay choice is due (Rootfall debrief); flags.dispatchPending: the Act III dispatch waits
//                   for it (4.12: the favour change comes first); flags.rootfall: turn Rootfall was first taken;
//                   flags.contactTurn: turn of the `contact` beat; flags.cutTeach: 'none' | 'due' | 'done'
//   level           the difficulty (4.18): 'easy' | 'standard' | 'hard', chosen with the campaign, changed between
//                   battles; record.lowest: the lowest level a battle was launched on (null before the first);
//                   record.finalTurn
//   report          the last situation report ({ turn, beat, status, more }) so Continue can show it again
import { SYSTEMS, SYSTEM_IDS, NEIGHBOURS, CAPITALS, ACT3_SYSTEMS, HOST, ENEMY, LEVELS, DEFAULT_LEVEL, levelOf, lowerLevel } from './map.js';
import { buildBattle, supplied, suppliedIn, round50 } from './setup.js';

export { supplied, levelOf };

/** Rule constants (section 4). Plain numbers so tests and the UI read the same values. */
export const RULES = {
  startReserves: 1, maxReserves: 2,
  startFavour: 2, maxFavour: 3,
  maxGar: 3, takenGar: 1, keptYardGar: 2, fortify: 2,
  foughtTicks: 6 * 60 * 20, // a defeat is fought after 6:00 of game time (4.15)
  reliefStreak: 2, // fought defeats in a row before relief is offered
  bloomPips: 4, maxBloom: 3, maxStrike: 3,
  firstStrikeTurn: 2, // strikes are announced at the end of every even turn from turn 2 (4.9)
  wrenDeadline: 6, // Wren Hold falls at the end of turn 6 (4.10)
  gatherMax: ENEMY.gathering.max,
  accordStrikes: true, // Should list (4.13): a strength-2 Accord strike every third turn of the war
  accordStrikeEvery: 3, accordStrikeS: 2,
  camp: { F: 1, cmd: 1, doc: 'garrison' }, // a system the enemy takes from you, and Wren Hold when it falls (4.9, 4.10)
  rangeWidth: 500, // strength two lanes away is shown as a range this wide (3.4)
};

/** Rings of 2.5. Act II starts when you first hold a middle system, Act III at an approach (ACT3_SYSTEMS, 4.13). */
export const RINGS = {
  west: ['tallow', 'cinder', 'pale'],
  middle: ['wren', 'sunder', 'brink', 'narrows', 'glass'],
  approach: ACT3_SYSTEMS.slice(),
};

/** Report beats in queue order (2.5): at most one per report. */
export const REPORT_BEATS = ['wren_call', 'strike1', 'contact', 'bloom1', 'offer', 'wren_fallen'];
/** Debrief beats in the order they play when several are due. */
export const DEBRIEF_BEATS = ['wren_saved', 'drinking', 'act2', 'relay', 'act3', 'throat'];
/** The beat that introduces each header element and each rule a status line may name (4.2, 8.2). */
export const TEACH = { reserves: 'wren_call', favour: 'wren_call', garrison: 'strike1', strike: 'strike1', bloom: 'bloom1', accord: 'offer', gather: 'act3' };

/** Status line ids of 6.17, most important first, and the rule each one names (TEACH key, or null). */
export const STATUS = [
  ['cutTeach', null], ['strikeFell', 'strike'], ['strikeAnnounced', 'strike'], ['ownCutOff', null], ['wrenLastTurn', 'reserves'],
  ['bloomLevel', 'bloom'], ['strikeHeld', 'strike'], ['strikeCancelled', 'strike'], ['strikeSkipped', 'strike'], ['cutOff', null],
  ['gathering', 'gather'], ['relief', 'reserves'], ['bloomSoon', 'bloom'], ['bloomStopped', 'bloom'], ['bloomSlowed', 'bloom'],
  ['quiet', null],
];
const STATUS_RANK = Object.fromEntries(STATUS.map(([id], i) => [id, i]));
const STATUS_RULE = Object.fromEntries(STATUS);
export const MAX_STATUS = 2;

const BATTLE_OPS = ['assault', 'relieve', 'defend'];
const ORDER = Object.fromEntries(SYSTEM_IDS.map((id, i) => [id, i]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const seen = (s, beat) => s.seen.beats.includes(beat);
const see = (s, beat) => { if (!seen(s, beat)) s.seen.beats.push(beat); };
const yoursIn = (s, sup, id) => s.sys[id].owner === 'P' && sup.has(id);

/** An enemy system (section 4): Thornkin, or Accord while the stance is War. */
export function isEnemy(state, id) {
  const o = state.sys[id].owner;
  return o === 'T' || (o === 'L' && state.accord.stance === 'war');
}

// ---------------------------------------------------------------- a new campaign

/**
 * The campaign of 4.16 before the tutorial. `seed` is drawn once by the client (Math.random), then never again.
 * `level`: the difficulty picked on the new campaign card (4.18).
 */
export function newCampaign(seed, { level = DEFAULT_LEVEL } = {}) {
  const sys = {};
  for (const id of SYSTEM_IDS) {
    const d = SYSTEMS[id];
    sys[id] = { owner: d.owner, F: d.F, cmd: d.cmd, doc: d.doc, gar: 0 };
  }
  return {
    v: 2, seed: seed | 0, level: LEVELS.includes(level) ? level : DEFAULT_LEVEL,
    phase: 'tutorial', turn: 0, sys,
    bloom: { level: 0, pips: 0 },
    reserves: RULES.startReserves, favour: RULES.startFavour,
    accord: { stance: 'neutral', since: 0, hostUsed: false, offer: 'none' },
    relay: null, tech: { w: 0, a: 0 }, gather: null,
    pending: { strikes: [], skipNext: false },
    battle: null,
    flags: { act: 1, wren: 'besieged', wrenFavour: false, depot: false, ending: null, relayPending: false, dispatchPending: false, rootfall: null, contactTurn: null, cutTeach: 'none' },
    record: { battles: 0, defeats: 0, streak: 0, reliefs: 0, restarts: 0, lowest: null, finalTurn: null },
    seen: { beats: ['premise'] },
    report: null,
  };
}

/** The tutorial is won or skipped: turn 1 begins. Its debrief carries the `kettle` beat. */
export function finishTutorial(state, { skipped = false } = {}) {
  if (state.phase !== 'tutorial') throw new Error('finishTutorial: not in the tutorial');
  const s = clone(state);
  s.turn = 1;
  s.phase = 'report';
  see(s, 'kettle');
  return { state: s, events: [{ k: 'beat', id: 'kettle', skipped: !!skipped }] };
}

// ---------------------------------------------------------------- operations (4.2)

/** Is relief on offer (4.15): two fought defeats in a row. `by`: who offers it. */
export function reliefOffer(state) {
  if ((state.record.streak | 0) < RULES.reliefStreak) return null;
  return { by: state.favour >= 1 ? 'hale' : 'varga' };
}

/**
 * Every legal operation this turn, in table order: battles (assault, relieve, defend), then Fortify, then Stand by.
 *   { op, sys, war?, favour?, can: { reserve, host, relief } }
 * war: launching it starts the war with the Accord (asks for confirmation); favour: the first relief costs 1 favour.
 * can: which toggles the card may offer for this battle.
 */
export function legalOps(state) {
  const sup = supplied(state);
  const stance = state.accord.stance;
  const relief = !!reliefOffer(state);
  const can = (op, sys) => ({
    reserve: state.reserves > 0,
    host: op === 'assault' && stance === 'pact' && !state.accord.hostUsed && HOST.at.includes(sys),
    relief,
  });
  const ops = [];
  for (const id of SYSTEM_IDS) {
    const o = state.sys[id].owner;
    const near = NEIGHBOURS[id].some((n) => yoursIn(state, sup, n));
    if (o === 'T' || (o === 'L' && stance !== 'pact')) {
      const corridor = stance === 'pact' && o === 'T' && NEIGHBOURS[id].some((n) => state.sys[n].owner === 'L');
      if (near || corridor) {
        const op = { op: 'assault', sys: id, can: can('assault', id) };
        if (o === 'L' && stance === 'neutral') op.war = true;
        ops.push(op);
      }
    } else if (o === 'I' && near) {
      ops.push({ op: 'relieve', sys: id, favour: !state.flags.wrenFavour, can: can('relieve', id) });
    }
  }
  const defended = new Set();
  for (const k of state.pending.strikes) {
    if (k.done || defended.has(k.tgt) || state.sys[k.tgt].owner !== 'P') continue;
    defended.add(k.tgt);
    ops.push({ op: 'defend', sys: k.tgt, can: can('defend', k.tgt) });
  }
  for (const id of SYSTEM_IDS) {
    if (id !== CAPITALS.P && yoursIn(state, sup, id) && state.sys[id].gar < RULES.maxGar) ops.push({ op: 'fortify', sys: id });
  }
  ops.push({ op: 'standby' });
  return ops;
}

/** Throws unless `op` (with its toggles) is legal now. Returns the matching entry of legalOps. */
function checkOp(state, op) {
  if (!op || !op.op) throw new Error('no operation');
  if (state.phase === 'tutorial' || state.phase === 'done' || state.phase === 'decision') throw new Error(`no operation in phase ${state.phase}`);
  if (state.battle && state.battle.started) throw new Error('one operation per turn');
  const m = legalOps(state).find((o) => o.op === op.op && (o.sys || null) === (op.sys || null));
  if (!m) throw new Error(`illegal operation ${op.op} ${op.sys || ''}`);
  if (BATTLE_OPS.includes(op.op)) {
    if (op.reserve && !m.can.reserve) throw new Error('no Reserve to commit');
    if (op.host && !m.can.host) throw new Error('the host cannot be called here');
    if (op.relief && !m.can.relief) throw new Error('relief is not on offer');
  }
  return m;
}

/** Is this operation legal now (with its toggles)? */
export function isLegal(state, op) {
  try { checkOp(state, op); return true; } catch { return false; }
}

const battleOp = (op) => ({ op: op.op, sys: op.sys, reserve: !!op.reserve, host: !!op.host, relief: !!op.relief });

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
 * The operation of this turn. For a battle this is Begin (4.16 `battle.started`): from here the operation, a
 * committed Reserve, the host and the relief are spent whatever happens, the first relief of Wren Hold costs favour
 * and the first assault on a Neutral Accord starts the war. The game setup and the card are built from the state
 * BEFORE spending (the host is still available in it); store `setup` with the battle (5.6).
 * Fortify and Stand by apply at once and leave phase 'enemy'.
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
  if (b.host) s.accord.hostUsed = true;
  if (b.relief) { s.record.reliefs += 1; s.record.streak = 0; events.push({ k: 'relief' }); }
  s.record.lowest = lowerLevel(s.record.lowest, levelOf(s));
  if (b.op === 'relieve' && !s.flags.wrenFavour) {
    s.flags.wrenFavour = true;
    favour(s, -1, 'wren', events);
  }
  if (b.op === 'assault' && s.sys[b.sys].owner === 'L' && s.accord.stance === 'neutral') {
    s.accord.stance = 'war';
    s.accord.since = s.turn;
    s.accord.offer = 'closed';
    favour(s, +1, 'war', events);
    see(s, 'war');
    events.push({ k: 'beat', id: 'war' });
  }
  s.battle = { ...b, started: true };
  s.phase = 'battle';
  return { state: s, events, ...built };
}

/** The setup and card of the battle in progress, rebuilt as at launch (a restart, 4.15 / 5.6). */
export function currentBattle(state) {
  const b = state.battle;
  if (!b || !BATTLE_OPS.includes(b.op)) throw new Error('currentBattle: no battle');
  const view = clone(state);
  if (b.host) view.accord.hostUsed = false;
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

function addReserves(s, n) {
  const before = s.reserves;
  s.reserves = Math.min(RULES.maxReserves, s.reserves + n);
  return s.reserves - before;
}

/** The Board's dispatch when Act II or Act III begins (4.12): favour - 1 companies, up to the cap. */
function dispatch(s, act, events) {
  const n = Math.max(0, s.favour - 1);
  events.push({ k: 'dispatch', act, n, added: addReserves(s, n) });
}

// ---------------------------------------------------------------- free actions (4.2)

/**
 * Free actions and choices. Returns { state, events }.
 *   { a: 'post', sys }            post a Reserve: +1 Garrison on a system of yours in supply (not Anchor, max 3)
 *   { a: 'sign' }                 sign the Pact (4.13): Tallow Drift is ceded, favour -1
 *   { a: 'relay', choice }        'shut' | 'restored', in the Rootfall debrief (2.6, 4.12)
 *   { a: 'decide', ending }       'well' | 'watch' | 'closing' (endings(state)), after the finale
 *   { a: 'level', level }         the difficulty (4.18), between battles (throws in phase 'battle' and 'done')
 * 'post' and 'sign' are legal only before the operation (freeActionPhase: 'report', 'orders', 'briefing').
 * Committing a Reserve, calling the host and accepting relief are toggles on the operation (launch).
 */
export function applyFree(state, action) {
  const s = clone(state);
  const events = [];
  const a = action && action.a;
  if (a === 'post') {
    if (!canPost(state, action.sys)) throw new Error(`cannot post a Reserve on ${action.sys}`);
    s.reserves -= 1;
    s.sys[action.sys].gar += 1;
    events.push({ k: 'post', sys: action.sys, gar: s.sys[action.sys].gar });
  } else if (a === 'sign') {
    const why = pactBlocked(state);
    if (why) throw new Error(`cannot sign the Pact: ${why}`);
    s.accord.stance = 'pact';
    s.accord.since = s.turn;
    s.sys.tallow = { owner: 'L', F: SYSTEMS.tallow.F, cmd: SYSTEMS.tallow.cmd, doc: 'enclave', gar: 0 };
    favour(s, -1, 'pact', events);
    see(s, 'pact');
    events.push({ k: 'beat', id: 'pact' }, { k: 'ceded', sys: 'tallow' });
  } else if (a === 'relay') {
    if (!s.flags.relayPending) throw new Error('no relay choice is due');
    if (action.choice !== 'shut' && action.choice !== 'restored') throw new Error(`unknown relay choice ${action.choice}`);
    s.relay = action.choice;
    s.flags.relayPending = false;
    if (action.choice === 'shut') favour(s, -1, 'relay', events);
    else {
      favour(s, +1, 'relay', events);
      events.push({ k: 'reserve', why: 'relay', added: addReserves(s, 1) });
    }
    if (s.flags.dispatchPending) { s.flags.dispatchPending = false; dispatch(s, 3, events); }
  } else if (a === 'decide') {
    if (s.phase !== 'decision') throw new Error('no decision is due');
    if (!endings(state).includes(action.ending)) throw new Error(`ending ${action.ending} is not available`);
    s.flags.ending = action.ending;
    s.phase = 'done';
    events.push({ k: 'ending', ending: action.ending });
  } else if (a === 'level') {
    // between battles only: switched mid-battle it would change the setup a restart rebuilds (currentBattle)
    if (state.phase === 'battle') throw new Error('The difficulty cannot be changed during a battle');
    if (state.phase === 'done') throw new Error('The campaign is over');
    if (!LEVELS.includes(action.level)) throw new Error(`unknown difficulty ${action.level}`);
    s.level = action.level;
  } else {
    throw new Error(`unknown free action ${a}`);
  }
  return { state: s, events };
}

/**
 * Free actions come before the operation (4.2): in the report, the orders or the briefing (nothing is spent yet).
 * Never after Begin: a Reserve posted once a battle's result is known would hedge a lost pre-emptive assault for
 * free, and a change during the battle would alter the setup a restart rebuilds (currentBattle, 4.15 / 5.6).
 */
export const freeActionPhase = (state) => state.phase === 'report' || state.phase === 'orders' || state.phase === 'briefing';

/** Can a Reserve be posted on `id` now (4.2)? */
export function canPost(state, id) {
  if (!state.sys[id] || id === CAPITALS.P || state.reserves <= 0) return false;
  if (!freeActionPhase(state)) return false;
  return yoursIn(state, supplied(state), id) && state.sys[id].gar < RULES.maxGar;
}

/** Why the Pact cannot be signed now, or null when it can (4.13). */
export function pactBlocked(state) {
  if (state.accord.stance !== 'neutral') return 'stance';
  if (state.accord.offer !== 'open') return 'offer';
  if (state.flags.act >= 3) return 'closed';
  if (!yoursIn(state, supplied(state), 'tallow')) return 'tallow';
  if (!freeActionPhase(state)) return 'phase';
  return null;
}

// ---------------------------------------------------------------- results (4.15)

/** Systems newly cut off (or reconnected) between two supply sets, in table order. */
function supplyChanges(s, before, after, step) {
  const ev = [];
  for (const id of SYSTEM_IDS) {
    const o = s.sys[id].owner;
    if (o === 'I') continue;
    if (before.has(id) && !after.has(id)) ev.push({ step, k: 'cut', sys: id, power: o });
    else if (!before.has(id) && after.has(id) && before.owners[id] === o) ev.push({ step, k: 'uncut', sys: id, power: o });
  }
  if (ev.some((e) => e.k === 'cut') && s.flags.cutTeach === 'none') s.flags.cutTeach = 'due';
  return ev;
}
/** supplied(state) plus the owners at that moment, so a capture is not reported as a reconnection */
function supplySnap(s) {
  const set = supplied(s);
  set.owners = Object.fromEntries(SYSTEM_IDS.map((id) => [id, s.sys[id].owner]));
  return set;
}

function loseSystem(s, id, power) {
  s.sys[id] = { owner: power, F: RULES.camp.F, cmd: RULES.camp.cmd, doc: RULES.camp.doc, gar: 0 };
}

/** You gain X (an assault or relief won): sites, the depot, technology, the relay, the acts (2.5, 4.12, 4.15). */
function gain(s, X, events) {
  const beats = [];
  if (!seen(s, 'drinking')) beats.push('drinking');
  if (X === 'narrows' && !s.flags.depot) {
    s.flags.depot = true;
    events.push({ k: 'reserve', why: 'depot', added: addReserves(s, 1) });
  }
  if (X === 'glass' && s.tech.w < 1) { s.tech.w = 1; events.push({ k: 'tech', up: 'w' }); }
  if (X === 'chime' && s.tech.a < 1) { s.tech.a = 1; events.push({ k: 'tech', up: 'a' }); }
  if (X === 'rootfall') {
    if (s.relay === null && !s.flags.relayPending) { s.flags.relayPending = true; beats.push('relay'); }
    if (s.gather === null) { s.gather = 0; s.flags.rootfall = s.turn; }
  }
  if (s.flags.act < 2 && RINGS.middle.some((id) => s.sys[id].owner === 'P')) {
    s.flags.act = 2;
    beats.push('act2');
    dispatch(s, 2, events);
  }
  if (s.flags.act < 3 && RINGS.approach.some((id) => s.sys[id].owner === 'P')) {
    if (s.flags.act < 2) { s.flags.act = 2; beats.push('act2'); dispatch(s, 2, events); }
    s.flags.act = 3;
    if (s.accord.offer !== 'closed') s.accord.offer = 'closed';
    beats.push('act3');
    if (s.flags.relayPending) s.flags.dispatchPending = true;
    else dispatch(s, 3, events);
  }
  return beats;
}

/**
 * Apply the result of the battle in progress (onEnd, before the debrief is drawn).
 *   result = { won, ticks, eliminated, withdrawn, keep }
 *   eliminated: the battle ended with your last structure destroyed; keep: the relief's bonus (Strand's Command
 *   Yard survived). A defeat is fought after 6:00 or by elimination; a Withdraw before 6:00 is a defeat that counts
 *   for nothing else.
 * Returns { state, events, beats }: beats are the debrief beats due, in DEBRIEF_BEATS order.
 */
export function applyResult(state, result) {
  const b = state.battle;
  if (!b || !b.started || !BATTLE_OPS.includes(b.op)) throw new Error('applyResult: no battle in progress');
  if (b.result) throw new Error('applyResult: result already applied');
  const s = clone(state);
  const X = b.sys;
  const won = !!result.won;
  const ticks = result.ticks | 0;
  const fought = !won && (ticks >= RULES.foughtTicks || !!result.eliminated);
  const before = supplySnap(s);
  const events = [{ k: 'result', op: b.op, sys: X, won, fought, withdrawn: !!result.withdrawn }];
  let beats = [];
  s.record.battles += 1;
  if (won) {
    s.record.streak = 0;
    if (b.op === 'assault') {
      s.sys[X] = { ...s.sys[X], owner: 'P', gar: RULES.takenGar };
      events.push({ k: 'gain', sys: X });
      beats = gain(s, X, events);
    } else if (b.op === 'relieve') {
      s.sys[X] = { ...s.sys[X], owner: 'P', gar: result.keep ? RULES.keptYardGar : RULES.takenGar };
      s.flags.wren = 'saved';
      events.push({ k: 'gain', sys: X, keep: !!result.keep });
      beats = ['wren_saved', ...gain(s, X, events)];
    } else if (s.sys[X].owner === 'P') { // a defence only holds (and breaks the strike force) for a system still yours
      for (const k of s.pending.strikes) if (k.tgt === X && !k.done) k.done = 'beaten';
      s.pending.skipNext = X;
      events.push({ k: 'held', sys: X, gar: s.sys[X].gar });
    }
    if (X === CAPITALS.T) {
      beats.push('throat');
      s.phase = 'decision';
      s.record.finalTurn = s.turn;
    }
  } else {
    s.record.defeats += 1;
    if (fought) s.record.streak += 1;
    if (b.op === 'defend' && s.sys[X].owner === 'P') { // a system no longer yours (ceded by the Pact) is not lost again
      const k = s.pending.strikes.find((t) => t.tgt === X && !t.done);
      const power = k ? k.power : 'T';
      for (const t of s.pending.strikes) if (t.tgt === X && !t.done) t.done = 'lost';
      loseSystem(s, X, power);
      events.push({ k: 'lost', sys: X, power });
    }
  }
  const cuts = supplyChanges(s, before, supplySnap(s), 1);
  events.push(...cuts);
  for (const id of beats) see(s, id);
  beats = DEBRIEF_BEATS.filter((id) => beats.includes(id));
  s.battle = { ...b, result: { won, fought, ticks, keep: !!result.keep, cuts } };
  if (s.phase !== 'decision') s.phase = 'debrief';
  return { state: s, events, beats };
}

// ---------------------------------------------------------------- strikes (4.9, 4.13)

/** The strength the map shows for an enemy (or besieged) system: the defender's kit as buildBattle computes it. */
export function enemyStrength(state, id) {
  const o = state.sys[id].owner;
  if (o === 'P' || id === CAPITALS.P) return null;
  return buildBattle(state, { op: o === 'I' ? 'relieve' : 'assault', sys: id }).card.them.strength;
}

/** Will an announced strike hold or fall as things stand (updates when a Reserve is posted)? */
export function strikeOutcome(state, k) {
  if (k.done) return k.done;
  return state.sys[k.tgt].owner === 'P' && state.sys[k.tgt].gar >= k.S ? 'hold' : 'fall';
}

/** The Thornkin strike of 4.9 for this state, or null (Anchor is never struck). */
export function thornStrikeTarget(state) {
  const sup = supplied(state);
  const tSup = (id) => state.sys[id].owner === 'T' && sup.has(id);
  const cutT = SYSTEM_IDS.filter((id) => state.sys[id].owner === 'T' && !sup.has(id));
  const cands = SYSTEM_IDS.filter((id) => id !== CAPITALS.P && state.sys[id].owner === 'P' && NEIGHBOURS[id].some(tSup));
  if (!cands.length) return null;
  const restores = (id) => {
    if (!cutT.length) return 0;
    const after = clone(state.sys);
    after[id] = { ...after[id], owner: 'T' };
    const sa = suppliedIn(after, state.accord.stance);
    return cutT.filter((c) => sa.has(c)).length;
  };
  const keyed = cands.map((id) => ({ id, r: restores(id), g: state.sys[id].gar }));
  keyed.sort((a, b) => b.r - a.r || a.g - b.g || ORDER[a.id] - ORDER[b.id]);
  const tgt = keyed[0].id;
  const srcs = NEIGHBOURS[tgt].filter(tSup).map((id) => ({ id, st: enemyStrength(state, id) }));
  srcs.sort((a, b) => b.st - a.st || ORDER[a.id] - ORDER[b.id]);
  return { power: 'T', src: srcs[0].id, tgt, S: Math.min(RULES.maxStrike, 1 + state.bloom.level) };
}

/** The Accord strike of 4.13 (Should list) for this state, or null. */
export function accordStrikeTarget(state) {
  const sup = supplied(state);
  const lSup = (id) => state.sys[id].owner === 'L' && sup.has(id);
  const taken = new Set(state.pending.strikes.map((k) => k.tgt));
  const cands = SYSTEM_IDS.filter((id) => id !== CAPITALS.P && state.sys[id].owner === 'P' && !taken.has(id) && NEIGHBOURS[id].some(lSup));
  if (!cands.length) return null;
  cands.sort((a, b) => state.sys[a].gar - state.sys[b].gar || ORDER[a] - ORDER[b]);
  const tgt = cands[0];
  return { power: 'L', src: NEIGHBOURS[tgt].find(lSup), tgt, S: RULES.accordStrikeS };
}

// ---------------------------------------------------------------- the enemy phase (4.11)

/** Does the Bloom clock gain a pip at the end of `turn` (4.10)? */
export function bloomRuns(state, turn = state.turn) {
  if (state.sys.rootfall.owner !== 'P') return true;
  if (state.relay === 'shut') return false;
  if (state.relay === 'restored') return turn % 2 === 0;
  return true;
}

/**
 * The enemy phase, in the fixed order of 4.11. Every event carries `step` (1 result, 2 strikes, 3 clocks,
 * 4 announcements). Then the turn number rises and the phase is 'report'.
 * Events: result, op (Fortify / Stand by), cut / uncut, strike (outcome cancelled | beaten | held | fallen | lost),
 * bloomPip, bloomLevel, bloomHeld, wrenLastTurn, wrenFallen, gather, announce, skipped, relief.
 */
export function enemyPhase(state) {
  if (state.phase === 'tutorial' || state.phase === 'decision' || state.phase === 'done') throw new Error(`enemyPhase: not in phase ${state.phase}`);
  if (state.flags.relayPending) throw new Error('enemyPhase: the relay choice is due first');
  const b = state.battle;
  if (b && BATTLE_OPS.includes(b.op) && b.started && !b.result) throw new Error('enemyPhase: the battle result is not applied');
  const s = clone(state);
  const ev = [];
  let snap = supplySnap(s);

  // 1. the result (already applied by applyResult, which also recomputed supply)
  if (b && b.started) {
    if (b.result) {
      ev.push({ step: 1, k: 'result', op: b.op, sys: b.sys, won: b.result.won, fought: b.result.fought });
      for (const c of b.result.cuts || []) ev.push({ ...c, step: 1 });
    } else ev.push({ step: 1, k: 'op', op: b.op, sys: b.sys });
  }
  const rootfallTaken = !!(b && b.result && b.result.won && b.op === 'assault' && b.sys === 'rootfall');
  s.battle = null;

  // 2. strikes land, in the order they were announced
  for (const k of s.pending.strikes) {
    const e = { step: 2, k: 'strike', power: k.power, src: k.src, tgt: k.tgt, S: k.S };
    if (k.done === 'beaten') e.outcome = 'beaten';
    else if (k.done === 'lost') e.outcome = 'lost';
    else if (s.sys[k.tgt].owner !== 'P' || !k.src || s.sys[k.src].owner !== k.power || !snap.has(k.src)) e.outcome = 'cancelled';
    else if (s.sys[k.tgt].gar >= k.S) {
      s.sys[k.tgt].gar -= 1;
      e.outcome = 'held';
      e.gar = s.sys[k.tgt].gar;
    } else {
      loseSystem(s, k.tgt, k.power);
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

  // 3. clocks: the Bloom, Wren Hold's deadline, the Gathering
  if (s.bloom.level < RULES.maxBloom) {
    if (bloomRuns(s)) {
      s.bloom.pips += 1;
      if (s.bloom.pips >= RULES.bloomPips) {
        s.bloom.level += 1;
        s.bloom.pips = 0;
        ev.push({ step: 3, k: 'bloomLevel', level: s.bloom.level });
      } else {
        ev.push({ step: 3, k: 'bloomPip', pips: s.bloom.pips, soon: s.bloom.pips === RULES.bloomPips - 1 && bloomRuns(s, s.turn + 1) });
      }
    } else if (rootfallTaken) ev.push({ step: 3, k: 'bloomHeld', mode: s.relay });
  }
  if (s.flags.wren === 'besieged' && s.sys.wren.owner === 'I') {
    if (s.turn >= RULES.wrenDeadline) {
      loseSystem(s, 'wren', 'T');
      s.flags.wren = 'fallen';
      ev.push({ step: 3, k: 'wrenFallen' });
      const now = supplySnap(s);
      ev.push(...supplyChanges(s, snap, now, 3));
      snap = now;
    } else if (s.turn === RULES.wrenDeadline - 1) ev.push({ step: 3, k: 'wrenLastTurn' });
  }
  if (s.gather !== null && s.flags.rootfall !== null && s.turn > s.flags.rootfall && s.gather < RULES.gatherMax && s.sys[CAPITALS.T].owner === 'T') {
    s.gather += 1;
    ev.push({ step: 3, k: 'gather', n: s.gather });
  }

  // 4. announcements
  if (s.turn >= RULES.firstStrikeTurn && s.turn % 2 === 0) {
    if (s.pending.skipNext) {
      ev.push({ step: 4, k: 'skipped', sys: s.pending.skipNext });
      s.pending.skipNext = false;
    } else {
      const k = thornStrikeTarget(s);
      if (k) { s.pending.strikes.push(k); ev.push({ step: 4, k: 'announce', ...k, outcome: strikeOutcome(s, k) }); }
    }
  }
  const war = s.turn - s.accord.since;
  if (RULES.accordStrikes && s.accord.stance === 'war' && war > 0 && war % RULES.accordStrikeEvery === 0) {
    const k = accordStrikeTarget(s);
    if (k) { s.pending.strikes.push(k); ev.push({ step: 4, k: 'announce', ...k, outcome: strikeOutcome(s, k) }); }
  }
  const offer = reliefOffer(s);
  if (offer) ev.push({ step: 4, k: 'relief', by: offer.by });

  s.turn += 1;
  s.phase = 'report';
  s.report = null;
  return { state: s, events: ev };
}

// ---------------------------------------------------------------- the situation report (2.5, 4.2, 6.17, 8.3)

function beatDue(s, id) {
  switch (id) {
    case 'wren_call': return s.turn >= 2 && s.flags.wren === 'besieged';
    case 'strike1': return s.pending.strikes.length > 0;
    case 'contact': return s.turn >= 4 && s.accord.stance === 'neutral';
    case 'bloom1': return s.bloom.level >= 1;
    case 'offer': return s.flags.contactTurn !== null && s.turn > s.flags.contactTurn && s.accord.stance === 'neutral' && s.flags.act < 3 && s.accord.offer === 'none';
    case 'wren_fallen': return s.flags.wren === 'fallen';
    default: return false;
  }
}

const sysArgs = (id) => (id ? { sys: id, name: SYSTEMS[id].name } : {});

/** status lines (6.17) for a list of enemy-phase events, unsorted and unfiltered */
function statusLines(s, events) {
  const out = [];
  const add = (id, sys, args = {}) => out.push({ id, sys: sys || null, args });
  for (const e of events) {
    switch (e.k) {
      case 'announce':
        add('strikeAnnounced', e.tgt, { power: e.power, src: e.src, srcName: SYSTEMS[e.src].name, tgt: e.tgt, tgtName: SYSTEMS[e.tgt].name, S: e.S, outcome: e.outcome });
        break;
      case 'strike':
        if (e.outcome === 'held') add('strikeHeld', e.tgt, { tgt: e.tgt, tgtName: SYSTEMS[e.tgt].name, gar: e.gar });
        else if (e.outcome === 'fallen') {
          add('strikeFell', e.tgt, { tgt: e.tgt, tgtName: SYSTEMS[e.tgt].name, power: e.power, site: SYSTEMS[e.tgt].site, cut: e.cut || [], cutNames: (e.cut || []).map((c) => SYSTEMS[c].name) });
        } else if (e.outcome === 'cancelled') add('strikeCancelled', e.tgt, { tgt: e.tgt, tgtName: SYSTEMS[e.tgt].name, src: e.src, srcName: e.src ? SYSTEMS[e.src].name : null });
        break;
      case 'skipped': add('strikeSkipped', e.sys, sysArgs(e.sys)); break;
      case 'cut': { // one line per side: "Tallow Drift, Pale Ford are cut off"
        const id = e.power === 'P' ? 'ownCutOff' : 'cutOff';
        const line = out.find((l) => l.id === id);
        if (line) {
          line.args.systems.push(e.sys);
          line.args.names.push(SYSTEMS[e.sys].name);
          line.args.name = line.args.names.join(', ');
        } else add(id, e.sys, { ...sysArgs(e.sys), power: e.power, systems: [e.sys], names: [SYSTEMS[e.sys].name] });
        break;
      }
      case 'bloomLevel': add('bloomLevel', null, { level: e.level }); break;
      case 'bloomPip': if (e.soon) add('bloomSoon', null, { pips: e.pips }); break;
      case 'bloomHeld': add(e.mode === 'restored' ? 'bloomSlowed' : 'bloomStopped', 'rootfall', {}); break;
      case 'gather': add('gathering', CAPITALS.T, { n: e.n, max: RULES.gatherMax }); break;
      case 'wrenLastTurn': add('wrenLastTurn', 'wren', sysArgs('wren')); break;
      case 'relief': add('relief', null, { by: e.by }); break;
      default: break;
    }
  }
  return out;
}

/** Has the rule `rule` (a TEACH key) been introduced in state s? */
export function taught(s, rule) {
  if (!rule) return true;
  if (rule === 'accord' && s.accord.stance !== 'neutral') return true;
  return seen(s, TEACH[rule]);
}

/**
 * The situation report for the turn that just began (8.3): at most one beat (queue of 2.5) and at most two status
 * lines (6.17), most important first; the rest is in `more` (arrows and badges on the map, the footer cycles them).
 * A status line that names a rule not introduced yet is left out (teaching order, 4.2). Marks the beat seen and
 * applies its effect (`offer` opens the Pact offer). Returns { state, beat, status, more }; the report is also
 * stored in state.report, and a second call in the same turn returns it unchanged (Continue shows the same report).
 *   status entry: { id, sys, args }  (ids of STATUS; args are plain data: system ids and names, numbers)
 */
export function reportFor(state, events = []) {
  if (state.report && state.report.turn === state.turn) { // already made this turn (Continue): the same report
    const r = state.report;
    return { state: clone(state), beat: r.beat, status: clone(r.status), more: clone(r.more) };
  }
  const s = clone(state);
  const beat = REPORT_BEATS.find((id) => !seen(s, id) && beatDue(s, id)) || null;
  if (beat) {
    see(s, beat);
    if (beat === 'contact') s.flags.contactTurn = s.turn;
    if (beat === 'offer') s.accord.offer = 'open';
  }
  let lines = statusLines(s, events).filter((l) => taught(s, STATUS_RULE[l.id]));
  if (s.flags.cutTeach === 'due' && !beat) {
    const cut = lines.find((l) => l.id === 'cutOff' || l.id === 'ownCutOff');
    if (cut) cut.args.first = true;
    else lines.push({ id: 'cutTeach', sys: null, args: {} });
    s.flags.cutTeach = 'done';
  }
  lines.sort((a, b) => STATUS_RANK[a.id] - STATUS_RANK[b.id]);
  if (!lines.length && !beat && s.turn > 1) lines = [{ id: 'quiet', sys: null, args: {} }];
  const status = lines.slice(0, MAX_STATUS);
  const more = lines.slice(MAX_STATUS);
  s.report = { turn: s.turn, beat, status, more };
  return { state: s, beat, status, more };
}

/**
 * The star-map header (8.2): each element only once the beat that introduces it has been seen.
 * { turn, act, reserves?, favour?, garrison?, bloom?: { level, pips, mode }, accord?, gather? }
 */
export function header(state) {
  const h = { turn: state.turn, act: state.flags.act };
  if (taught(state, 'reserves')) { h.reserves = state.reserves; h.favour = state.favour; }
  if (taught(state, 'garrison')) h.garrison = true;
  if (taught(state, 'bloom')) {
    const mode = state.sys.rootfall.owner !== 'P' ? 'running' : state.relay === 'shut' ? 'stopped' : state.relay === 'restored' ? 'slowed' : 'running';
    h.bloom = { level: state.bloom.level, pips: state.bloom.pips, mode };
  }
  if (taught(state, 'accord')) h.accord = state.accord.stance;
  if (state.gather !== null) h.gather = state.gather;
  return h;
}

// ---------------------------------------------------------------- the map's intel (3.4)

/** Lanes from your supplied systems to each system (0 for those systems; Infinity if unreachable). */
export function distances(state) {
  const sup = supplied(state);
  const d = Object.fromEntries(SYSTEM_IDS.map((id) => [id, Infinity]));
  const queue = SYSTEM_IDS.filter((id) => yoursIn(state, sup, id));
  for (const id of queue) d[id] = 0;
  while (queue.length) {
    const id = queue.shift();
    for (const n of NEIGHBOURS[id]) if (d[n] === Infinity) { d[n] = d[id] + 1; queue.push(n); }
  }
  return d;
}

/**
 * What the star map shows for each system (3.4, 8.2), from the rules. Per system id:
 *   { owner, supplied, cut, dist, gar?, strength?, range?, legal: [op ids] }
 * strength: exact (unrounded) next to your supplied systems; range [lo, hi] two lanes away; nothing farther.
 * Threat marks come from buildBattle(state, op).card for each legal battle.
 */
export function mapIntel(state) {
  const sup = supplied(state);
  const dist = distances(state);
  const ops = legalOps(state);
  const out = {};
  for (const id of SYSTEM_IDS) {
    const o = state.sys[id].owner;
    const v = { owner: o, supplied: sup.has(id), cut: o !== 'I' && !sup.has(id), dist: dist[id], legal: ops.filter((p) => p.sys === id).map((p) => p.op) };
    if (o === 'P') v.gar = state.sys[id].gar;
    else if (id !== CAPITALS.P && dist[id] <= 2) {
      const st = enemyStrength(state, id);
      if (dist[id] === 1) v.strength = st;
      else { const r = round50(st); const lo = Math.floor(r / RULES.rangeWidth) * RULES.rangeWidth; v.range = [lo, lo + RULES.rangeWidth]; }
    }
    out[id] = v;
  }
  return out;
}

// ---------------------------------------------------------------- the end (2.6, 2.7, 4.17)

/** The endings the decision offers (2.6): The Well always; The Watch if the relay was shut; The Closing under the Pact. */
export function endings(state) {
  const out = ['well'];
  if (state.relay === 'shut') out.push('watch');
  if (state.accord.stance === 'pact') out.push('closing');
  return out;
}

/**
 * The medal of 2.7 with the record: Gold (9 turns or fewer, no defeat, no relief, never on Easy), Silver, Bronze.
 * `level` is the lowest difficulty a battle was launched on (4.18); `hard`: every battle was on Hard (its own mark).
 */
export function medal(state) {
  const r = state.record;
  const turns = r.finalTurn ?? state.turn;
  const level = r.lowest || levelOf(state);
  let m = 'bronze';
  if (turns <= 9 && r.defeats === 0 && r.reliefs === 0 && level !== 'easy') m = 'gold';
  else if (turns <= 12 && r.defeats <= 2) m = 'silver';
  return { medal: m, turns, battles: r.battles, defeats: r.defeats, reliefs: r.reliefs, restarts: r.restarts, favour: state.favour, level, hard: level === 'hard' };
}

/**
 * The record a finished campaign leaves for Chapter 2 (docs/CHAPTER2.md 2.2, 11.4): one independent knob per rule
 * Chapter 2 reads. Null unless the campaign is over (phase 'done', an ending chosen). store.recordLegacy writes it
 * into the profile (profile.legacy.c1). Pure; reads nothing else.
 *   ending 'well' | 'watch' | 'closing'; stance 'pact' | 'neutral' | 'war'; chime: Chime Deep taken (War only);
 *   relay 'shut' | 'restored' | 'never'; wren 'saved' | 'besieged' (never relieved) | 'fallen'; favour 0-3;
 *   reserves left; tech { w, a } (captured, 0-2); medal; level (the campaign's difficulty); seed; source 'played'
 */
export function legacyOf(state) {
  if (!state || state.phase !== 'done' || !state.flags || !state.flags.ending) return null;
  const stance = state.accord.stance;
  return {
    ending: state.flags.ending,
    stance,
    chime: stance === 'war' && !!state.sys.chime && state.sys.chime.owner === 'P',
    relay: state.relay === 'shut' || state.relay === 'restored' ? state.relay : 'never',
    wren: state.flags.wren === 'saved' || state.flags.wren === 'fallen' ? state.flags.wren : 'besieged',
    favour: clamp(state.favour | 0, 0, 3),
    reserves: Math.max(0, state.reserves | 0),
    tech: { w: clamp((state.tech && state.tech.w) | 0, 0, 2), a: clamp((state.tech && state.tech.a) | 0, 0, 2) },
    medal: medal(state).medal,
    level: levelOf(state),
    seed: state.seed | 0,
    source: 'played',
  };
}

/**
 * Which epilogue panels apply (2.7):
 *   panel3: 'saved' | 'fallen' | 'never' (never relieved and never fell)
 *   panel4: 'pact_closing' | 'pact_other' | 'war' | 'neutral'
 *   extra:  'restored' (The Well, relay restored) | 'norootfall' (The Well, Rootfall never taken) | null
 *   hale:   'well' | 'review'
 */
export function epilogue(state) {
  const ending = state.flags.ending;
  const st = state.accord.stance;
  const panel3 = state.flags.wren === 'saved' ? 'saved' : state.flags.wren === 'fallen' ? 'fallen' : 'never';
  const panel4 = st === 'pact' ? (ending === 'closing' ? 'pact_closing' : 'pact_other') : st;
  let extra = null;
  if (ending === 'well' && state.relay === 'restored') extra = 'restored';
  else if (ending === 'well' && state.flags.rootfall === null) extra = 'norootfall';
  return { ending, panel3, panel4, extra, hale: ending === 'well' ? 'well' : 'review' };
}
