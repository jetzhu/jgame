// Pure parts of the campaign controller (docs/CAMPAIGN.md 4.2, 4.15, 5.4-5.6, 6.1, 8.4, 8.6): no DOM, so the Node
// tests drive a whole campaign through them (test/campaign-flow.test.js). campaign.js wires them to the screens.
//
// The controller keeps a few fields of its own in the campaign save, under state.ctl (plain JSON, ignored by
// rules.js, which copies unknown fields through):
//   ctl.lost      systems the enemy took from you (a later assault on one is a retake, 6.1 / 6.16)
//   ctl.debrief   the debrief of the last battle as shown (debriefView), so Continue can draw it again
//   ctl.step      how far the player got through the debrief's pages (act cards, relay)
//   ctl.restart   the battle restarted from its briefing and not played since (counted once in record.restarts)
//   ctl.explained the turn whose new header elements were explained (the star map's popover shows once per turn)
import {
  launch, applyResult, enemyPhase, reportFor, legalOps, finishTutorial, restartBattle, currentBattle, endings, medal, isEnemy,
} from '../campaign/rules.js';
import { SYSTEMS, CAPITALS } from '../campaign/map.js';
import {
  briefingFor, debriefFor, scriptFor, beatLines, fill, reportLine, RESULTS, BEATS, ACT_CARDS, DECISION, ENDINGS,
  epiloguePanels, EPILOGUE, LEVEL_TEXT,
} from '../campaign/story.js';
import { goalState, taggedHp } from '../sim/goal.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const BATTLE_OPS = ['assault', 'relieve', 'defend'];
export const isBattle = (op) => !!op && BATTLE_OPS.includes(op.op);
const ROMAN = ['', 'I', 'II', 'III'];

// Labels of the briefing kicker that story.js has no entry for (move to story.UI with the rest of the text).
export const LABELS = {
  act: 'Act', turn: 'Turn', assault: 'Assault on {sys}', relieve: 'Relief of {sys}', defend: 'Defence of {sys}',
};

/** ctl with its defaults */
export function ctlOf(state) {
  const c = (state && state.ctl) || {};
  return { ...c, lost: Array.isArray(c.lost) ? c.lost : [], debrief: c.debrief || null, step: c.step | 0 };
}
function withCtl(state, patch) {
  return { ...state, ctl: { ...ctlOf(state), ...patch } };
}

const seenBeat = (state, id) => !!(state.seen && Array.isArray(state.seen.beats) && state.seen.beats.includes(id));

/** The story key of a battle: system id, or 'defend' for a defence. */
export const storyKey = (op) => (op.op === 'defend' ? 'defend' : op.sys);

/** Context for story.js (CTX at the top of story.js) of a battle, from the state and the card built for it. */
export function storyCtx(state, op, card) {
  const ally = card.allies && card.allies[0];
  const strike = (state.pending.strikes || []).find((k) => k.tgt === op.sys && !k.done);
  return {
    faction: card.faction === 'lumen' ? 'lumen' : 'thorn',
    militia: !!ally && ally.kind === 'militia',
    host: !!ally && ally.kind === 'host',
    home: !!card.them.home,
    brood: !!card.them.brood,
    relayShut: state.relay === 'shut',
    relayRestored: state.relay === 'restored',
    noRootfall: state.flags.rootfall === null && state.sys.rootfall.owner !== 'P',
    rootfallHeld: state.sys.rootfall.owner === 'P',
    wrenCalled: seenBeat(state, 'wren_call'),
    accordMet: seenBeat(state, 'contact'),
    wrenFallen: state.flags.wren === 'fallen',
    retake: op.op === 'assault' && ctlOf(state).lost.includes(op.sys),
    reliefAccepted: !!op.relief,
    favour: state.favour,
    cut: !!card.them.cut,
    strikeSource: !!card.them.home,
    support: card.you.support,
    reserve: !!op.reserve,
    defend: op.op === 'defend',
    sys: op.sys,
    S: strike ? strike.S : card.them.strikeS,
    gar: state.sys[op.sys] ? state.sys[op.sys].gar | 0 : 0,
  };
}

/**
 * The game setup to play: the setup rules.launch / restartBattle returned, with the battle's radio script merged in
 * (story.scriptFor before the generated first-attack warning, 5.5) and the player's name on seat 0. A new object.
 */
export function battleSetup(state, op, built, name = 'Commander') {
  const setup = clone(built.setup);
  const client = setup.scenario.client;
  client.script = [...scriptFor(storyKey(op), storyCtx(state, op, built.card)), ...(client.script || [])];
  if (name) setup.players[0].name = name;
  return setup;
}

/** The briefing screen (8.4): kicker, title, speaker lines, objectives. */
export function briefingView(state, op, card) {
  const ctx = storyCtx(state, op, card);
  const b = briefingFor(storyKey(op), ctx);
  const kicker = `${LABELS.act} ${ROMAN[state.flags.act] || state.flags.act} · ${LABELS.turn} ${state.turn} · ${fill(LABELS[op.op] || '{sys}', { sys: op.sys })}`;
  return { kicker, title: b.title, lines: b.lines, objectives: b.objectives, map: SYSTEMS[op.sys].map };
}

/**
 * The result of a finished battle for rules.applyResult (5.4): { won, ticks, eliminated, withdrawn, keep }.
 *   game: the finished (or abandoned) game; seat: the commander's seat; keepId: the entity id of the hub that seat
 *   client.keep started with (or null); forced: { won } from a debug hook (no game end needed).
 * A Chapter 2 battle's payload (docs/CHAPTER2.md 11.3 E3) adds, only when the game has them (never in Chapter 1):
 *   tagged  per kit tag { n, alive, pct } (goal.js taggedHp; Patience's hull is read back from it)
 *   goal    the goal as it ended (goal.js goalState)
 *   seen    the enemy mechanics met (goal.js eventTags), sorted, when the battle shell passes the set it gathered
 */
export function resultOf(game, seat, { withdrawn = false, keepId = null, forced = null, seen = null } = {}) {
  const me = game.players[seat];
  const won = forced ? !!forced.won : !!(game.over && me && game.winner === me.team && me.alive !== false);
  const hub = keepId != null ? game.byId && game.byId.get(keepId) : null;
  const out = {
    won,
    ticks: game.tick | 0,
    eliminated: !won && !withdrawn && !!me && me.alive === false,
    withdrawn: !!withdrawn && !won,
    keep: won && !!hub && !hub.dead,
  };
  if (game.tags) out.tagged = taggedHp(game);
  if (game.goal) out.goal = goalState(game);
  if (seen) out.seen = [...seen].sort();
  return out;
}

/** Enemy systems (and Wren Hold's relief) that are legal targets now (the "in reach" line compares two of these). */
const targets = (state) => legalOps(state).filter((o) => o.op === 'relieve' || (o.op === 'assault' && isEnemy(state, o.sys))).map((o) => o.sys);

/**
 * Apply a battle result and build the debrief (8.6). Returns { state, view }: the state is saved before the debrief
 * is drawn (4.16). view = { won, title, lines, objectives, results, beats: [{ id, lines, card?, dispatch? }],
 *   recap, choice: 'relay' | 'decision' | null }.
 *   extra: { recap: [[speaker, text]], seed (battle seed, picks the generic bank), stats (the results table's HTML,
 *   kept so a reload on the debrief still shows it) }
 */
export function afterBattle(state, result, extra = {}) {
  const b = state.battle;
  const built = currentBattle(state);
  const ctx = storyCtx(state, b, built.card);
  const before = new Set(targets(state));
  const r = applyResult(state, result);
  let s = r.state;
  const won = !!result.won;
  const key = storyKey(b);
  const brief = briefingFor(key, ctx);
  const dctx = { ...ctx, keepLost: b.op === 'relieve' && won && !result.keep };
  const lines = debriefFor(key, won, dctx, (extra.seed ?? built.setup.seed) >>> 0);
  const objectives = brief.objectives.map((text, i) => ({ text, done: i === 0 ? won : won && !!result.keep }));
  const results = [];
  const wrenFallen = state.flags.wren === 'fallen';
  for (const e of r.events) {
    if (e.k === 'gain') {
      results.push(RESULTS.gained({ sys: e.sys, wrenFallen: e.sys === 'wren' && wrenFallen }));
      if (b.op === 'relieve') results.push(RESULTS.keep({ kept: !!e.keep }));
    } else if (e.k === 'held') results.push(RESULTS.held({ sys: e.sys }));
    else if (e.k === 'lost') results.push(RESULTS.lost({ sys: e.sys }));
    else if (e.k === 'reserve' && e.why === 'depot' && e.added > 0) results.push(RESULTS.depot());
  }
  if (!won && b.op !== 'defend') results.push(RESULTS.failed({ sys: b.sys }));
  const cut = r.events.filter((e) => e.k === 'cut' && e.power !== 'P').map((e) => e.sys);
  if (cut.length) results.push(RESULTS.cutOff({ ids: cut }));
  if (won && b.op !== 'defend' && s.phase !== 'decision') { // nothing is in reach once the Throat is taken
    const reach = targets(s).filter((id) => !before.has(id) && id !== b.sys);
    if (reach.length) results.push(RESULTS.inReach({ ids: reach }));
  }
  if (b.reserve) results.push(RESULTS.reserveSpent());
  if (b.host) results.push(RESULTS.hostSpent());
  // the debrief beats in order (the launch's own beat, war, played on the radio "at the action": campaign.js)
  const dispatches = r.events.filter((e) => e.k === 'dispatch');
  const beatIds = r.beats;
  const beats = [];
  for (const id of beatIds) {
    const B = BEATS[id] || {};
    const vars = beatVars(s);
    const out = { id, lines: beatLines(id).map(([sp, t]) => [sp, fill(t, vars)]) };
    if (typeof B.card === 'number' && ACT_CARDS[B.card]) out.card = { ...ACT_CARDS[B.card] };
    if (B.dispatch) {
      const act = id === 'act3' ? 3 : 2;
      const d = dispatches.find((e) => e.act === act);
      if (d) out.dispatch = reportLine('dispatch', d);
      else if (id === 'act3' && s.flags.dispatchPending) out.dispatchLater = true; // after the relay choice (4.12)
    }
    beats.push(out);
  }
  let lost = ctlOf(s).lost;
  if (b.op === 'defend' && r.events.some((e) => e.k === 'lost')) lost = [...new Set([...lost, b.sys])];
  const title = b.op === 'defend' ? brief.title : SYSTEMS[b.sys].name;
  const view = {
    won, title, lines, objectives, results, beats, recap: extra.recap || [], stats: extra.stats || '',
    choice: s.flags.relayPending ? 'relay' : s.phase === 'decision' ? 'decision' : null,
    sys: b.sys, op: b.op,
  };
  s = withCtl(s, { lost, debrief: view, step: 0 });
  return { state: s, view, events: r.events };
}

/** The relay choice (2.6) as applied: { state, reply: [[speaker, text]], dispatch: [speaker, text] | null }. */
export { relayChoice } from '../campaign/story.js';

/**
 * The enemy phase and the next situation report (4.2, 4.11, 8.3), in one step so the save always holds a report:
 * rules.enemyPhase, then rules.reportFor (kept in state.report for Continue). The phase stays 'report' until the
 * report's Orders button (toOrders): the star map opens its report panel only in phase 'report'.
 * Systems lost to strikes are remembered for the retake line. Returns { state, events, report }.
 */
export function nextTurn(state) {
  const e = enemyPhase(state);
  let lost = ctlOf(e.state).lost;
  for (const ev of e.events) if (ev.k === 'strike' && ev.outcome === 'fallen') lost = [...new Set([...lost, ev.tgt])];
  const r = reportFor(withCtl(e.state, { lost, debrief: null, step: 0 }), e.events);
  const s = r.state;
  return { state: s, events: e.events, report: { turn: s.turn, beat: r.beat, status: r.status, more: r.more } };
}

/**
 * The report of the current turn, made once (rules.reportFor keeps it in state.report). On turn 1 the tutorial's
 * `kettle` beat stands in for the report beat (2.5: shown when the star map first opens), as the beat event
 * { k: 'beat', id: 'kettle', skipped } so story.beatLines picks the variant with the Kettle Yard clues after a
 * skipped tutorial. Returns { state, report }; report.lines / statusLines are the rendered beat and status lines.
 */
export function currentReport(state, events = []) {
  const r = reportFor(state, events);
  let s = r.state;
  let rep = { ...(s.report || { turn: s.turn, beat: r.beat, status: r.status, more: r.more }) };
  if (!rep.beat && s.turn === 1) {
    rep = { ...rep, beat: { k: 'beat', id: 'kettle', skipped: !!(s.ctl && s.ctl.tutorialSkipped) } };
    s = { ...s, report: rep };
  }
  const vars = beatVars(s);
  rep.lines = (rep.beat ? beatLines(rep.beat) : []).map(([sp, t]) => [sp, fill(t, vars)]);
  rep.statusLines = (rep.status || []).map((l) => reportLine(l.id, l.args));
  return { state: s, report: rep };
}

/** The report's Orders button (8.3): the panel collapses and the orders begin (rules: the controller sets it). */
export function toOrders(state) {
  return state.phase === 'report' ? { ...state, phase: 'orders' } : state;
}

/** Placeholders of beat lines ({S}, {source}, {target}: strike1 names the first announced strike). */
export function beatVars(state) {
  const k = (state.pending && state.pending.strikes || [])[0];
  return k ? { S: k.S, source: k.src, target: k.tgt, sys: k.tgt } : {};
}

/** The tutorial ended (won or skipped): turn 1 and its report. Returns { state, report }. */
export function afterTutorial(state, { skipped = false } = {}) {
  const f = finishTutorial(state, { skipped });
  return currentReport(withCtl(f.state, { tutorialSkipped: !!skipped }));
}

/** Launch a battle (Begin): { state, setup (to play), built (setup and card as rules returned them), events }. */
export function begin(state, op, name) {
  const r = launch(state, op);
  if (!isBattle(op)) return { state: r.state, events: r.events, setup: null, built: null };
  const setup = battleSetup(state, op, r, name);
  return { state: r.state, events: r.events, setup, built: { setup: r.setup, card: r.card } };
}

/**
 * A battle that cannot be resumed restarts from its briefing (4.15, 5.6): counted in record.restarts, once. ctl.restart
 * marks the battle as restarted until it is played again (playing), so a reload on that briefing does not count twice.
 */
export function restart(state, name) {
  const b = state.battle;
  const mark = `${state.turn}:${b.op}:${b.sys}`;
  if (ctlOf(state).restart === mark) {
    const r = currentBattle(state);
    return { state, setup: battleSetup(state, b, r, name), card: r.card };
  }
  const r = restartBattle(state);
  return { state: withCtl(r.state, { restart: mark }), setup: battleSetup(state, b, r, name), card: r.card };
}

/** The battle is being played (its entry is saved from now on): a later restart counts again. */
export function playing(state) {
  return ctlOf(state).restart ? withCtl(state, { restart: null }) : state;
}

/** Does a stored battle entry belong to this campaign's battle in progress? */
export function battleMatches(entry, state) {
  return !!entry && entry.kind === 'campaign' && !!state && !!state.battle && state.phase === 'battle'
    && entry.cid === state.seed && entry.turn === state.turn && entry.sys === state.battle.sys && entry.op === state.battle.op;
}

/** The decision screen (2.6): every ending, with the ones not earned shown with what they need. */
export function decisionView(state) {
  const open = endings(state);
  return {
    title: DECISION.title, prompt: DECISION.prompt,
    choices: Object.entries(DECISION.choices).map(([id, c]) => ({ id, label: c.label, text: c.text, open: open.includes(id), needs: c.needs })),
  };
}

/** The epilogue (2.7): panels, the Hale line, the closing card and the record with the medal. */
export function epilogueView(state) {
  const ending = state.flags.ending || 'well';
  const E = ENDINGS[ending];
  const panels = epiloguePanels({ ending, wren: state.flags.wren, stance: state.accord.stance, relay: state.relay, rootfall: state.flags.rootfall !== null, chime: state.sys.chime.owner === 'P' });
  const m = medal(state);
  const R = EPILOGUE.record;
  const rows = [[R.turns, m.turns], [R.battles, m.battles], [R.defeats, m.defeats], [R.reliefs, m.reliefs], [R.restarts, m.restarts], [R.favour, m.favour]];
  rows.push([LEVEL_TEXT.lowest, LEVEL_TEXT[m.level].name]);
  return {
    ending, title: E.title, text: E.text, panels, hale: E.hale, closing: E.closing, record: { title: R.title, rows },
    medal: { id: m.medal, ...EPILOGUE.medals[m.medal], hard: m.hard ? LEVEL_TEXT.hardMark : null },
  };
}

/** The Anchor id, for the menu (never struck, always there). */
export const ANCHOR = CAPITALS.P;
