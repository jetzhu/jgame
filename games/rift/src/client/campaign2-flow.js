// Pure parts of Chapter 2's controller (docs/CHAPTER2.md 10, 11.2, C4): forks of campaign-flow.js's storyCtx and
// afterBattle, and the views the star map's sheets and the choice cards draw. No DOM, so the Node tests drive them
// (test/campaign2-flow.test.js, test/starmap2.test.js); campaign2.js wires them to the screens.
//
// The controller keeps a few fields of its own in the Chapter 2 save, under state.ctl (plain JSON, copied through by
// ch2/rules.js like every unknown field):
//   ctl.debrief   the debrief of the last battle as shown (debriefView2), so Continue can draw it again
//   ctl.step      how far the player got through the debrief's pages (act cards)
//   ctl.restart   the battle restarted from its briefing and not played since (counted once in record.restarts)
//   ctl.acts      the turn whose report act cards and Compact offers were shown (once per turn, also after a reload)
//   ctl.explained the turn whose new header chips were explained
import * as R from '../campaign/ch2/rules.js';
import { SYSTEMS, SYSTEM_IDS, LINE, RELAY_BADGE, WORKSHOP, KIT, CAPITALS, mapOf, THREAT, LEVELS } from '../campaign/ch2/map.js';
import * as T from '../campaign/ch2/story.js';
import { TYPES } from '../sim/data.js';
import { buildBattle, joinBlocked, battleKind, round50 } from '../campaign/ch2/setup.js';
import { resultOf } from './campaign-flow.js';
import { modParts } from './starmap.js';

export { resultOf };
const clone = (o) => JSON.parse(JSON.stringify(o));
export const BATTLE_OPS2 = ['assault', 'relieve', 'walk', 'defend', 'hold'];
export const isBattle2 = (op) => !!op && BATTLE_OPS2.includes(op.op);
const ROMAN = ['', 'I', 'II', 'III'];
export const roman = (n) => ROMAN[n] || String(n);

/** The speakers of Chapter 2's screens: the chapter's table with Hale's full title by legacy (2.2) as his name. */
export function screenSpeakers2(legacy) {
  const sp = T.speakersFor(legacy);
  return { ...sp, hale: { ...sp.hale, name: sp.hale.full || sp.hale.name } };
}

/** ctl with its defaults */
export function ctlOf2(state) {
  const c = (state && state.ctl) || {};
  return { ...c, debrief: c.debrief || null, step: c.step | 0 };
}
export function withCtl2(state, patch) { return { ...state, ctl: { ...ctlOf2(state), ...patch } }; }

// ---------------------------------------------------------------- battles

/** The story context of a battle (ch2/story.js ctxOf2 plus the battle's own fields). */
export function storyCtx2(state, op = null) {
  return T.ctxOf2(state, { reserve: !!(op && op.reserve) });
}

/** The game setup to play: rules' setup with the battle's radio script (scriptFor2) and the player's name on seat 0. */
export function battleSetup2(state, op, built, name = 'Commander') {
  const setup = clone(built.setup);
  setup.scenario.client.script = T.scriptFor2(built.card, storyCtx2(state, op));
  if (name) setup.players[0].name = name;
  return setup;
}

/** "m:ss" of a tick count */
export const clock2 = (ticks) => { const s = Math.floor(Math.max(0, ticks | 0) / 20); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const plural = (name, n) => (n === 1 ? name : `${name}s`);

/** The "Fields:" chips (5.7) as words: "2 Grafters", "Burrbacks from 6:00". */
export function fieldsText(card) {
  return (card.fields || []).map((f) => {
    const name = TYPES[f.type] ? TYPES[f.type].name : f.type;
    return f.pre ? T.fill(T.CARD_UI2.fieldPre, { n: f.n, name: plural(name, f.n) }) : T.fill(T.CARD_UI2.fieldFrom, { name: plural(name, 2), at: clock2(f.from) });
  });
}

/** Has Penn flown over this system for this turn's intel (the card then shows its Fields chips)? */
export const flownOver = (state, sys) => !!state.recon && state.recon.sys === sys && state.recon.until >= state.turn;

/** The briefing's kicker: "Act I · Turn 3 · Assault on Gall Barrow". */
export function kicker2(state, card) {
  const op = T.fill(T.BRIEF_UI2.op[card.kind] || T.BRIEF_UI2.op[card.op] || '{sys}', { sys: card.sys });
  return T.fill(T.BRIEF_UI2.kicker, { act: roman(state.flags.act), turn: state.turn, op });
}

/**
 * The briefing screen (10.3): kicker, title, the authored lines and one situational line, then the objectives: the
 * goal line, the "New:" line with its tip preview, and the "Fields:" chips only when the card did not show them
 * (no Recon flight over the system this turn).
 */
export function briefingView2(state, op, card) {
  const b = T.briefingFor2(card, storyCtx2(state, op));
  const objectives = [b.goal];
  if (b.newLine) objectives.push(b.tip ? `${b.newLine} ${b.tip}` : b.newLine);
  const fields = fieldsText(card);
  if (fields.length && !flownOver(state, card.sys)) objectives.push(`${T.CARD_UI2.fields} ${fields.join(', ')}.`);
  return { kicker: kicker2(state, card), title: b.title, lines: b.lines, objectives, goal: b.goal, map: mapOf(card.sys) };
}

/** Launch a battle (Begin): { state, setup (to play), card, events }; Fortify and Stand by return setup null. */
export function begin2(state, op, name) {
  const r = R.launch(state, op);
  if (!isBattle2(op)) return { state: r.state, events: r.events, setup: null, card: null };
  return { state: r.state, events: r.events, setup: battleSetup2(state, op, r, name), card: r.card };
}

/** A battle that cannot be resumed restarts from its briefing, counted once (ctl.restart until it is played). */
export function restart2(state, name) {
  const b = state.battle;
  const mark = `${state.turn}:${b.op}:${b.sys}`;
  if (ctlOf2(state).restart === mark) {
    const r = R.currentBattle(state);
    return { state, setup: battleSetup2(state, b, r, name), card: r.card };
  }
  const r = R.restartBattle(state);
  return { state: withCtl2(r.state, { restart: mark }), setup: battleSetup2(state, b, r, name), card: r.card };
}
/** The battle is being played (its entry is saved from now on): a later restart counts again. */
export const playing2 = (state) => (ctlOf2(state).restart ? withCtl2(state, { restart: null }) : state);

/** Does a stored battle entry belong to this campaign's battle in progress? */
export function battleMatches2(entry, state) {
  return !!entry && entry.kind === 'campaign2' && !!state && !!state.battle && state.phase === 'battle'
    && entry.cid === state.seed && entry.turn === state.turn && entry.sys === state.battle.sys && entry.op === state.battle.op;
}
/** Does a stored battle entry hold this campaign's Proving in progress? */
export const provingMatches = (entry, state) => !!entry && entry.kind === 'proving' && !!state && state.phase === 'proving' && entry.cid === state.seed;

/** The Proving's battle (7.2 row 0), its radio and briefing: { setup, card, brief }. */
export function provingSetup(state, name) {
  const { setup, card } = R.provingBattle(state, name);
  const ctx = T.ctxOf2(state);
  setup.scenario.client.script = T.scriptFor2(card, ctx);
  if (name) setup.players[0].name = name;
  return { setup, card, brief: T.briefingFor2(card, ctx) };
}

/** The Proving is over (won or skipped): turn 1, the Proving's beat as a card, and the first report. */
export function afterProving(state, { skipped = false, won = true } = {}) {
  const f = R.finishProving(state, { skipped, won });
  const beat = f.events.find((e) => e.k === 'beat');
  const r = currentReport2(f.state);
  return { state: r.state, report: r.report, beat: beat ? T.beatLines2(beat, T.ctxOf2(f.state)) : [] };
}

// ---------------------------------------------------------------- the debrief (10.3)

/** The light-or-dark, Ledger, refit or Hearing choice that is due now, in the order the debrief asks them, or null. */
export function pendingChoice(state) {
  const f = state.flags || {};
  if (f.relayPending) return 'relay';
  if (f.ledgerPending) return 'ledger';
  if (f.refitPending) return 'refit';
  if (f.hearingDue) return 'hearing';
  return null;
}

/**
 * Apply a battle result and build the debrief (10.3). Returns { state, view, events }: the state (with the view in
 * ctl.debrief) is saved before the debrief is drawn. view = { won, title, lines, objectives, results, beats: [{ id,
 * lines, card? }], recap, stats }. The hull line ("Patience came home at 50 %") is a result line.
 *   result: resultOf(game, seat, { ..., seen }) (tagged hp, goal state, mechanics met)
 *   extra: { recap, seed (picks the generic bank line), stats (the results table's HTML) }
 */
export function afterBattle2(state, result, extra = {}) {
  const b = state.battle;
  const built = R.currentBattle(state);
  const card = built.card;
  const ctx = storyCtx2(state, b);
  const r = R.applyResult(state, result);
  const s = r.state;
  const won = !!result.won;
  const brief = T.briefingFor2(card, ctx);
  const lines = T.debriefFor2(card, won, T.ctxOf2(s), (extra.seed ?? built.setup.seed) >>> 0);
  const results = [];
  for (const e of r.events) {
    if (T.NO_RESULT2.includes(e.k)) continue;
    const t = T.resultLine2(e);
    if (t && !results.includes(t)) results.push(t);
  }
  const beats = r.beats.map((id) => {
    const B = T.BEATS2[id] || {};
    const out = { id, lines: T.beatLines2(id, T.ctxOf2(s)) };
    if (B.card) out.card = { title: B.card, text: B.text || '' };
    return out;
  });
  const view = {
    won, title: brief.title || SYSTEMS[b.sys].name, lines, objectives: [{ text: brief.goal, done: won }],
    results, beats, recap: extra.recap || [], stats: extra.stats || '', sys: b.sys, op: b.op, kind: card.kind,
  };
  return { state: withCtl2(s, { debrief: view, step: 0 }), view, events: r.events };
}

/** The debrief's pages after its own screen: the act cards among its beats (the other beats show on the debrief). */
export const debriefPages2 = (view) => (view.beats || []).filter((x) => x.card);
export const inlineBeats2 = (view) => (view.beats || []).filter((x) => !x.card).flatMap((x) => x.lines);

// ---------------------------------------------------------------- the report and the enemy phase

/**
 * The situation report as the star map shows it (10.1), from rules.reportFor's ids: the beat's lines (and a displaced
 * voice's), the act cards that came at the end of the turn, a newcomer's extra sentences, the requests that opened,
 * and the status lines (two in the panel, the rest in the log).
 */
export function reportView2(state, rep) {
  const ctx = T.ctxOf2(state);
  const beat = rep.beat ? T.beatLines2(rep.beat, ctx) : [];
  const also = (rep.also || []).flatMap((id) => T.beatLines2(id, ctx));
  const teach = (rep.teach || []).flatMap((id) => (T.TEACH2[id] || []).map((l) => [...l]));
  const acts = (rep.acts || []).map((id) => { const B = T.BEATS2[id] || {}; return { id, title: B.card || '', text: B.text || '', lines: T.beatLines2(id, ctx) }; });
  const asked = new Set(beat.concat(also).map((l) => l[1]));
  const requests = (rep.opened || []).filter((e) => e.k === 'request').map((e) => ({
    id: e.id, title: T.REQUEST_TITLES[e.id] || e.id, until: e.until,
    lines: (T.REQUESTS[e.id] || []).filter((l) => !asked.has(l[1])).map((l) => [...l]),
  }));
  const line = (l) => ({ text: T.statusLine(l), sys: l.sys || null });
  return {
    turn: rep.turn ?? state.turn, act: state.flags.act, beat: rep.beat || null, lines: [...beat, ...also, ...teach], acts, requests,
    status: (rep.status || []).map(line), more: (rep.more || []).map(line), ideas: rep.ideas || [],
  };
}

/** The report of the current turn (made once: rules keep it in state.report): { state, report }. */
export function currentReport2(state, events = []) {
  const r = R.reportFor(state, events);
  return { state: r.state, report: reportView2(r.state, r) };
}

/** The report's Orders button: phase 'orders'. */
export const toOrders2 = (state) => (state.phase === 'report' ? { ...state, phase: 'orders' } : state);

/** The enemy phase and the next report in one step, so the save always holds a report: { state, events, report }. */
export function nextTurn2(state) {
  const e = R.enemyPhase(state);
  const s0 = withCtl2(e.state, { debrief: null, step: 0 });
  const r = currentReport2(s0, e.events);
  return { state: r.state, events: e.events, report: r.report };
}

/** The Compact offers a report brings (6.4: the first offer is the turn's idea): the voices that can sign now. */
export function compactOffers(state, report) {
  if (!report || !(report.ideas || []).includes('compacts')) return [];
  return ['burl', 'orune'].filter((w) => !R.compactBlocked({ ...state, phase: 'orders' }, w));
}

// ---------------------------------------------------------------- choice cards (5.2-5.6, 5.12)

/** The light-or-dark card for the relay just taken: { sys, title, prompt, light, dark } (ch2/story.js relayCard2). */
export function relayView2(state) {
  const X = state.flags.relayPending;
  return X ? { sys: X, badge: RELAY_BADGE[X], ...T.relayCard2(X, T.ctxOf2(state)) } : null;
}
/** The Ledger card. */
export const ledgerView2 = () => ({ title: T.LEDGER2.title, lines: T.LEDGER2.lines.map((l) => [...l]), hand: T.LEDGER2.hand, keep: T.LEDGER2.keep });
/** Patience's refit choice: the refits she does not have yet. */
export function refitView2(state) {
  const R2 = T.REFIT2;
  return { title: R2.title, prompt: R2.prompt, choices: ['crane', 'flak', 'magazine'].filter((c) => !state.patience.refits.includes(c)).map((id) => ({ id, label: R2[id].label, text: R2[id].text })) };
}
/** A Compact's offer card (5.4). */
export function compactView2(state, who) {
  const C = T.COMPACT2[who];
  const why = R.compactBlocked(state, who);
  return { who, title: C.title, lines: C.offer.map((l) => [...l]), gain: C.gain.slice(), pay: C.pay.slice(), closes: C.closes, sign: C.sign, later: C.later, blocked: why ? T.reasonLine2('compact', why) : null, reply: C.reply };
}

/** Patience's risk on her toggle (C8): the level and the measured loss chance ("medium, lost 5 in 10"). */
function patienceRisk(risk) {
  const C = T.CARD_UI2;
  if (!risk) return T.fill('{level}', { level: 'low' });
  return T.fill(risk.lost ? C.patienceRisk : C.patienceRare, { level: risk.level, lost: risk.lost });
}

/**
 * The Hearing card (10.3, 5.5): three buttons. A disabled one carries its reason under it ("You hold a Compact:
 * refusing is the only answer left."), an enabled one what it costs later ("The Breaking will need proof 4.").
 */
export function hearingView2(state) {
  const H = T.HEARING;
  const v = R.hearingView(state);
  const vars = { charter: v.breaking.charter, mutiny: v.breaking.mutiny, pleadCost: v.pleadCost };
  const buttons = ['swear', 'plead', 'refuse'].map((id) => {
    const why = v[id];
    let cost = T.fill(H.cost[id], vars);
    if (id === 'refuse' && v.militia) cost += ` ${H.cost.militia}`;
    return { id, label: H[id], disabled: why ? T.reasonLine2('hearing', why) : null, cost: why ? null : cost };
  });
  return { title: H.title, lines: H.lines.map((l) => [...l]), buttons };
}

/** The decision after the finale (2.5): each ending, open or with what it needs. */
export function decisionView2(state) {
  const open = R.endings(state);
  const sheet = R.endingsSheet(state);
  const lines = T.DECISION2.lines.map((l) => [...l]);
  if (state.flags.finale === 'hold' && open.includes('breaking')) lines.push(...T.DECISION2.charterBreaking.map((l) => [...l]));
  return {
    title: T.DECISION2.title, lines,
    choices: ['well', 'breaking', 'measure'].map((id) => ({ id, label: T.ENDINGS2[id].title, text: T.ENDINGS2[id].decide, open: open.includes(id), needs: T.fill(T.ENDINGS2[id].needs, { need: sheet.breaking.need }) })),
  };
}

/** The epilogue (9.2): panels, the ending's closing card, the medal, the record, commendations, the Chapter 3 hook. */
export function epilogueView2(state) {
  const ep = R.epilogue(state);
  const ending = ep.ending || 'well';
  const m = R.medal(state);
  const U = T.EPILOGUE_UI2;
  const rows = [[U.turns, m.turns], [U.battles, m.battles], [U.defeats, m.defeats], [U.reliefs, m.reliefs], [U.restarts, state.record.restarts | 0], [U.lowest, T.LEVEL_TEXT2[m.level] ? T.LEVEL_TEXT2[m.level].name : m.level]];
  return {
    ending, title: T.ENDINGS2[ending].title, closing: T.ENDINGS2[ending].line, panels: T.epiloguePanels2(ep),
    medal: { id: m.medal, ...T.MEDALS2[m.medal], hard: m.hard ? U.hardMark : null }, record: { title: U.record, rows },
    commendations: R.commendations(state).map((id) => T.COMMENDATIONS2[id]).filter(Boolean),
    hook: { title: T.HOOK2.title, lines: T.hookCard(ending) },
  };
}

// ---------------------------------------------------------------- the star map's views (10.1, 10.2)

/** The header chips (10.1): Turn · Favour (a road badge after the Hearing) · Cores · Reserves · Draw; at most five. */
export function chipsView2(state) {
  const h = R.header(state);
  const H = T.HEADER2;
  const out = [{ k: 'turn', text: T.fill(T.MAP_UI2.turnAct, { turn: h.turn, act: roman(h.act) }), short: String(h.turn), icon: '◷' }];
  if (h.road) out.push({ k: 'road', text: H.road[h.road], short: H.roadShort[h.road], icon: h.road === 'charter' ? '⚖' : '⚑', road: h.road });
  else out.push({ k: 'favour', text: T.fill(H.favour, { favour: h.favour }), short: String(h.favour), icon: '♦', pips: [h.favour, R.RULES.maxFavour] });
  if (h.cores !== undefined) out.push({ k: 'cores', text: T.fill(H.cores, { cores: h.cores }), short: String(h.cores), icon: '⬢' });
  out.push({ k: 'reserves', text: T.fill(H.reserves, { reserves: h.reserves }), short: String(h.reserves), icon: '▲', pips: [h.reserves, R.RULES.maxReserves] });
  if (h.draw) out.push({ k: 'draw', text: `${T.fill(H.draw, { level: h.draw.level })} ${T.fill(H.pace, { pace: h.draw.pace })}`, short: String(h.draw.level), icon: '◉', draw: h.draw });
  return out;
}

const VOICE_RING = { brask: '#d4b25a', burl: '#d9862b', orune: '#3fc9b8', hostile: '#e0503f' };
/** The trust a voice's Compact needs (5.4): 2, or 1 for the Facet Compact after Chapter 1's Pact. */
export const trustNeed = (state, who) => (who === 'orune' && state.legacy.stance === 'pact' ? R.RULES.pactFacetTrust : R.RULES.compactTrust);

/** The Voices row (10.1): Brask, Burl and Orune with their stance ring and trust pips (once they have spoken). */
export function voicesView2(state) {
  const V = T.VOICES2;
  const out = [{ who: 'brask', ring: state.board === 'mutiny' ? VOICE_RING.hostile : VOICE_RING.brask, stance: V.brask.stance[state.board], spoke: true, trust: null, hostile: state.board === 'mutiny' }];
  for (const who of ['burl', 'orune']) {
    const v = state.voices[who];
    const hostile = who === 'burl' ? !v.compact : !!v.hostile && !v.compact;
    const st = v.compact ? V[who].stance.compact : who === 'burl' ? V.burl.stance.hostile : v.hostile ? V.orune.stance.hostile : V.orune.stance.neutral;
    out.push({ who, ring: hostile ? VOICE_RING.hostile : VOICE_RING[who], stance: st, spoke: !!v.spoke, trust: v.spoke ? v.trust : null, need: trustNeed(state, who), compact: !!v.compact, hostile, closed: !!v.closed });
  }
  return out;
}

/** Which voice asks for each request (5.9). */
export const REQUEST_VOICE = { plumb: 'mott', hungry_walk: 'burl', dark_one: 'orune', quiet_word: 'hale', survey: 'brask' };
/** The systems a request's pin marks on the map (5.9). */
export function requestPins(state) {
  const pins = {};
  for (const r of state.requests || []) {
    const ids = r.id === 'plumb' ? ['plumb'] : r.id === 'hungry_walk' ? ['spindle'] : r.id === 'quiet_word' ? ['ladder']
      : r.id === 'dark_one' || r.id === 'survey' ? LINE.filter((id) => state.sys[id].owner === 'P' && state.sys[id].relay === 'lit') : [];
    for (const id of ids) (pins[id] = pins[id] || []).push(r.id);
  }
  return pins;
}

/** A voice's sheet (10.1): stance, trust, the open request, what a Compact would cost, and from Act II Brask's Hearing preview. */
export function voiceSheet2(state, who) {
  const V = T.VOICES2;
  const row = voicesView2(state).find((x) => x.who === who);
  const out = { who, title: V[who].title, quote: [...V[who].quote], stance: row.stance, trust: null, request: null, compact: null, preview: null };
  if (who !== 'brask') out.trust = row.spoke ? T.fill(V.trust, { trust: row.trust, need: row.need }) : V[who].silent;
  const req = (state.requests || []).find((r) => REQUEST_VOICE[r.id] === who);
  if (req) out.request = { id: req.id, text: T.fill(V.request, { ask: T.REQUEST_TITLES[req.id] }), until: req.until };
  if (who !== 'brask' && row.spoke && !state.voices[who].compact) {
    const why = R.compactBlocked(state, who);
    out.compact = { cost: T.fill(V.compact, { cost: T.COMPACT2[who].pay.join(' ') }), sign: T.COMPACT2[who].sign, blocked: why ? T.reasonLine2('compact', why) : null };
  }
  if (who === 'brask' && state.flags.act >= 2 && state.board === 'board') out.preview = { title: V.preview, lines: T.beatLines2('hearing_preview', T.ctxOf2(state)), hearing: hearingView2(state) };
  return out;
}

/** The Endings sheet (10.1): one row per ending with the numbers behind its gates, and the Draw's projection. */
export function endingsView2(state) {
  const sheet = R.endingsSheet(state);
  const L = T.endingsLines2(sheet, { facetNeed: trustNeed(state, 'orune'), burlNeed: trustNeed(state, 'burl') });
  return {
    title: T.ENDINGS_SHEET2.title,
    rows: [
      { id: 'well', name: T.ENDINGS2.well.title, text: L.well, open: true },
      { id: 'breaking', name: T.ENDINGS2.breaking.title, text: L.breaking, open: sheet.breaking.open },
      { id: 'measure', name: T.ENDINGS2.measure.title, text: L.measure, open: sheet.measure.open, closed: sheet.measure.closed },
    ],
    projection: L.projection,
  };
}

const levelName = (W, s, id) => {
  if (!W.up) return '';
  const n = Math.min(3, (s.up[W.up] | 0) + 1);
  return ` ${roman(n)}`;
};
/**
 * The Workshop sheet (10.4): "Cores 4 · one purchase this turn", one card per visible item (name, cost, Helps, and
 * on a tap Gives and Teaches; a locked item what it needs), the bought ones folded into one Done row.
 *   rows: rules.workshopRows(state) (the caller memoises it per state)
 */
export function workshopView2(state, rows) {
  const U = T.WORKSHOP_UI2;
  const items = [], done = [];
  for (const r of rows) {
    const W = WORKSHOP[r.id];
    const text = T.WORKSHOP_TEXT2[r.id] || { name: r.id, line: '' };
    if (r.done || r.blocked === 'top') { done.push(`${text.name}${W.up ? ` ${roman(state.up[W.up] | 0)}` : ''}`); continue; }
    // the largest change first, with its size, so items that help the same battle read apart (C6, BACKLOG C4 note)
    const helps = r.helps.slice(0, 2).map((h) => `${SYSTEMS[h.sys].name} (${T.fill(T.CARD_UI2.changes, { from: h.from, to: h.to })}${h.gain + h.drop > 0 ? `, +${h.gain + h.drop}` : ''})`);
    if (r.helps.length > 2) helps.push(T.fill(U.helpsMore, { n: r.helps.length - 2 }));
    const unit = (W.roster || []).map((t) => TYPES[t]).find((x) => x && x.kind === 'unit');
    const confirm = unit ? T.fill(U.confirmUnit, { n: KIT.pair, name: plural(unit.name, KIT.pair) }) : U.confirm;
    items.push({
      id: r.id, name: `${text.name}${levelName(W, state, r.id)}`, cost: r.cost, blocked: r.blocked,
      reason: r.blocked ? (r.blocked === 'level3' || r.blocked === 'hidden' ? T.reasonLine2('buy', r.blocked) : T.reasonLine2('buy', r.blocked, { turn: R.RULES.workshopFrom })) : null,
      helps: helps.length ? T.fill(U.helps, { list: helps.join(', ') }) : null,
      gives: text.line, teaches: W.tag && T.TAG_TIPS[W.tag] ? T.TAG_TIPS[W.tag] : null, confirm,
    });
  }
  return {
    title: U.title, top: T.fill(U.top, { cores: state.cores }), bought: state.workshop.boughtTurn === state.turn ? U.bought : null,
    items, done: done.length ? `${U.done}: ${done.join(', ')}` : null,
  };
}

/**
 * The Orders sheet (10.2): the free actions with a one-line effect each, and the choices under them (Recon targets,
 * the Detachment's orders, Reserve posts, Compacts, lit relays); a row that cannot be used says why.
 * Each row: { id, label, effect, blocked, items: [{ act, label, note, blocked }] } (act: the free action to send).
 */
export function ordersView2(state, dview = null) {
  const O = T.ORDERS2;
  const rows = [];
  const free = R.freeActionPhase(state);
  const sysName = (id) => SYSTEMS[id].name;
  if (state.turn >= R.RULES.workshopFrom) rows.push({ id: 'workshop', label: O.workshop.label, effect: O.workshop.effect, blocked: null, items: [], open: 'workshop' });
  if (state.turn >= R.RULES.reconFrom || state.seen.beats.includes('recon')) {
    const items = [];
    let why = null;
    for (const id of SYSTEM_IDS) {
      const b = R.reconBlocked(state, id);
      if (b === 'yours' || b === 'reach' || b === 'unknown') continue;
      if (b) { why = why || b; continue; }
      const risk = R.reconRisk(state, id);
      items.push({ act: { a: 'recon', sys: id }, label: sysName(id), note: risk ? T.reasonLine2('recon', risk) : null, blocked: null });
    }
    rows.push({ id: 'recon', label: O.recon.label, effect: O.recon.effect, blocked: items.length ? null : why ? T.reasonLine2('recon', why, { turn: R.RULES.reconFrom }) : O.noTarget, items });
  }
  if (detachmentKnown(state)) {
    const D = dview || detachView2(state);
    rows.push({ id: 'detach', label: O.detach.label, effect: O.detach.effect, status: D.status, blocked: D.items.length ? null : D.blocked || O.noTarget, items: D.items, note: D.early || null });
  }
  if (state.patience.have) {
    const P = state.patience;
    const why = P.dock > 0 ? T.reasonLine2('patience', 'dock') : P.hull >= 100 ? O.refitFull : state.cores < R.RULES.patience.refitCost ? T.reasonLine2('buy', 'cores') : !free ? T.reasonLine2('buy', 'phase') : null;
    rows.push({ id: 'refit', label: O.refit.label, effect: `${O.refit.effect} (${P.hull} %)`, blocked: why, items: why ? [] : [{ act: { a: 'refit' }, label: O.refit.label, note: null, blocked: null }] });
  }
  if (state.reserves > 0) {
    const items = SYSTEM_IDS.filter((id) => R.canPost(state, id)).map((id) => ({ act: { a: 'post', sys: id }, label: sysName(id), note: T.fill(T.MAP_UI2.garrison, { gar: state.sys[id].gar + 1 }), blocked: null }));
    rows.push({ id: 'post', label: O.post.label, effect: O.post.effect, blocked: items.length ? null : O.noTarget, items });
  }
  const spoke = ['burl', 'orune'].filter((w) => state.voices[w].spoke && !state.voices[w].compact);
  if (spoke.length) {
    const items = spoke.map((w) => { const why = R.compactBlocked(state, w); return { act: { a: 'compact', who: w }, label: T.COMPACT2[w].title, note: T.fill(O.trustLine, { who: T.SPEAKERS2[w].name, trust: state.voices[w].trust, need: trustNeed(state, w) }), blocked: why ? T.reasonLine2('compact', why) : null, confirm: w }; });
    rows.push({ id: 'compact', label: O.compact.label, effect: O.compact.effect, blocked: null, items });
  }
  const lit = LINE.filter((id) => state.sys[id].owner === 'P' && state.sys[id].relay === 'lit');
  if (lit.length) rows.push({ id: 'darken', label: O.darken.label, effect: O.darken.effect, blocked: free ? null : T.reasonLine2('buy', 'phase'), items: free ? lit.map((id) => ({ act: { a: 'darken', sys: id }, label: `${sysName(id)} (${RELAY_BADGE[id]})`, note: null, blocked: null, confirm: 'darken' })) : [] });
  return { title: O.title, hint: O.hint, rows, requests: requestsView2(state) };
}

/**
 * The open requests as cards (5.9, C6): who asks and their line, the ask, the deadline ("until turn N", "last turn"
 * on its last turn), the reward and the penalty, and the systems its "Go to" button and map pin point at (the first
 * is the Go to target; none for a request with nothing on the map yet).
 */
export function requestsView2(state) {
  const O = T.ORDERS2, pins = requestPins(state);
  return (state.requests || []).map((r) => {
    const terms = T.REQUEST_TERMS[r.id] || {};
    const sys = SYSTEM_IDS.filter((id) => (pins[id] || []).includes(r.id));
    return {
      id: r.id, who: REQUEST_VOICE[r.id], title: T.REQUEST_TITLES[r.id] || r.id, line: (T.REQUESTS[r.id] || [])[0] || null,
      until: r.until <= state.turn ? O.lastTurn : T.fill(O.until, { turn: r.until }), last: r.until <= state.turn,
      ask: terms.ask || null, reward: terms.reward || null, penalty: terms.penalty || null, sys, go: sys[0] || null,
    };
  });
}

/**
 * Strand's Detachment for the Orders sheet and the system cards (5.8, C6): where it stands and its state, then every
 * order it can take this turn, grouped Take, Raid, March, Rest, each with its result printed (the band; for a march
 * the battles it could join from there); a Hard or Desperate target is listed disabled with its reason (5.8).
 * `blocked` says why there is none; `early` when Take and Raid open (before turn 7). Made once per state (createViews2).
 *   { at, status, blocked, early, items: [{ act, group, sys, label, note, blocked }] }
 */
export function detachView2(state) {
  const O = T.ORDERS2, d = state.detachment;
  const at = d.at;
  const sys = { sys: SYSTEMS[at].name };
  const status = T.fill(d.rest >= 2 ? O.detachRestNext : d.rest === 1 ? O.detachResting : d.turn === state.turn ? O.detachOrdered : O.detachAt, sys);
  const out = { at, status, blocked: null, items: [] };
  const first = R.detachOutcome(state, 'rest', at);
  if (first.blocked && first.blocked !== 'where') { out.blocked = T.reasonLine2('detach', first.blocked); return out; }
  // the battles of this turn the Detachment could join from a system (a target there or next door), by the rule the
  // card's Join toggle uses (joinBlocked: 4 or more starts and an allied start left; The Last Draw has none, C6 review)
  const battles = R.legalOps(state).filter((o) => BATTLE_OPS2.includes(o.op));
  const near = (id) => {
    const there = { ...state, detachment: { ...d, at: id } };
    return [...new Set(battles.filter((o) => !joinBlocked(there, { kind: battleKind(state, o), mapId: mapOf(o.sys), X: o.sys })).map((o) => o.sys))];
  };
  const takes = [], raids = [];
  let why = null;
  for (const id of SYSTEM_IDS) {
    if (state.sys[id].owner === 'P') continue;
    for (const order of ['take', 'raid']) {
      const o = R.detachOutcome(state, order, id);
      // a Hard or Desperate target is shown disabled with its reason (5.8), once, under Raid (the smaller order)
      if (o.blocked === 'band' && order === 'raid' && o.band >= 3) {
        const word = THREAT.words[o.band - 1] || '';
        raids.push({ act: { a: 'detach', order, sys: id }, group: order, sys: id, label: T.fill(O[order], { sys: SYSTEMS[id].name }), note: null, blocked: T.fill(O.tooStrong, { band: word }) });
        continue;
      }
      if (o.blocked === 'target' || o.blocked === 'fort' || o.blocked === 'band' || o.blocked === 'far') continue;
      // a system an open request asks you to fight for: shown disabled with who asked, once, under Take (C6 review)
      if (o.blocked === 'request') {
        if (order === 'take') takes.push({ act: { a: 'detach', order, sys: id }, group: order, sys: id, label: T.fill(O[order], { sys: SYSTEMS[id].name }), note: null, blocked: T.reasonLine2('detach', 'request', { who: T.SPEAKERS2[REQUEST_VOICE[R.requestAt(state, id).id]].name }) });
        continue;
      }
      if (o.blocked) { why = why || o.blocked; continue; }
      // a Take of a Thornkin or Lumen system costs that voice's trust (rules.gain): printed before it is pressed
      const was = state.sys[id].owner;
      const cost = order === 'take' && (was === 'T' || was === 'L') && state.voices[was === 'T' ? 'burl' : 'orune'].spoke
        ? ` · ${T.fill(T.CARD_TEXT.trust, { who: T.SPEAKERS2[was === 'T' ? 'burl' : 'orune'].name })}` : '';
      const note = `${THREAT.words[o.band - 1] || ''}: ${order === 'take' ? O.takeNote : O.raidNote}${cost}`;
      (order === 'take' ? takes : raids).push({ act: { a: 'detach', order, sys: id }, group: order, sys: id, label: T.fill(O[order], { sys: SYSTEMS[id].name }), note, blocked: null });
    }
  }
  const reach = R.detachReach(state);
  const moves = [];
  for (const id of Object.keys(reach)) {
    const j = near(id).map((x) => SYSTEMS[x].name);
    const lanes = reach[id] === 1 ? O.lane : T.fill(O.lanes, { n: reach[id] });
    moves.push({ act: { a: 'detach', order: 'move', sys: id }, group: 'move', sys: id, label: T.fill(O.move, { sys: SYSTEMS[id].name }), note: j.length ? `${lanes} · ${T.fill(O.canJoin, { list: j.join(', ') })}` : lanes, blocked: null });
  }
  // Rest here, plus a Rest elsewhere only where it meets Hale's quiet word (a rest anywhere else is a March and a Rest
  // here next turn; listing every march target twice made 13-15 buttons at 360 px, C6 review)
  const rests = [];
  const quietOpen = (state.requests || []).some((r) => r.id === 'quiet_word');
  for (const id of [at, ...Object.keys(reach)]) {
    const quiet = quietOpen && R.neighboursOf(state, 'ladder').includes(id);
    if (id !== at && !quiet) continue;
    if (R.detachOutcome(state, 'rest', id).blocked) continue;
    rests.push({ act: { a: 'detach', order: 'rest', sys: id }, group: 'rest', sys: id, label: id === at ? O.restHere : T.fill(O.rest, { sys: SYSTEMS[id].name }), note: quiet ? O.quietNote : null, blocked: null });
  }
  out.items = [...takes, ...raids, ...moves, ...rests];
  // before turn 7 (6.4) the row says when Take and Raid open
  // (or, from turn 7, next turn when this report already taught another idea: flags.detachWait)
  if (!takes.length && !raids.length && why === 'early') out.early = state.turn < R.RULES.detachFrom ? T.fill(O.detachEarly, { turn: R.RULES.detachFrom }) : O.detachNext;
  if (!out.items.length) out.blocked = why ? T.reasonLine2('detach', why) : null;
  return out;
}

/** The Detachment's orders that act on one system (its card's buttons, C6): [] when none. */
export const detachActs2 = (dview, id) => (dview ? dview.items.filter((it) => it.sys === id) : []);

/**
 * The target card (4.14, 10.2) as data: title and sub line, the verdict, the card lines, Chapter 2's rows in the order
 * of 10.2 (Patience's toggle with hull and risk, the Detachment's Join, research lines, the Fields chips or "Not
 * flown"), and the toggles with the band each would give.
 *   op: the operation with its toggles; card: buildBattle(state, op).card
 */
export function cardView2(state, op, card) {
  const C = T.CARD_UI2;
  const lines = card.lines;
  // every enemy seat's people (C7 review: The Last Draw named only the broods)
  const FAC = { thorn: 'Thornkin', lumen: 'Lumen Accord', forge: 'Charter Guard' };
  const fac = [...new Set((card.them.seats || [{ faction: card.faction }]).map((x) => FAC[x.faction]).filter(Boolean))].join(' and ');
  const tg = card.toggles || {};
  const band = (v) => (v && v.word ? v.word : null);
  const toggles = [];
  if (tg.reserve) toggles.push({ k: 'reserve', label: C.reserve, on: !!op.reserve, blocked: null, then: band(tg.reserve) });
  if (op.op !== 'defend' && R.reliefOffer(state)) toggles.push({ k: 'relief', label: C.relief, on: !!op.relief, blocked: null, then: null });
  // a host that would take the last allied start while Join is on says the Detachment then stays home (C7 review; the
  // card clears Join when it is turned on, rules.js settleToggles)
  const hostNote = (who) => (op.join && op.host !== who && joinBlocked(state, { kind: card.kind, mapId: mapOf(card.sys), X: card.sys, op: { ...op, host: who } }) === 'full' ? C.hostNoJoin : null);
  for (const who of ['burl', 'orune']) if (tg[who]) toggles.push({ k: who, label: C.host[who], on: op.host === who, blocked: null, then: band(tg[who]), note: hostNote(who) });
  const rows = [];
  if (tg.patience) {
    const p = tg.patience;
    rows.push({ k: 'patience', label: C.patience, on: !!op.patience, blocked: p.blocked ? T.reasonLine2('patience', p.blocked) : null, then: band(p),
      note: T.fill(C.patienceHull, { hull: p.hull, risk: patienceRisk(card.risk) }) });
  }
  if (tg.join && detachmentKnown(state)) rows.push({ k: 'join', label: C.join, on: !!op.join, blocked: tg.join.blocked ? T.reasonLine2('join', tg.join.blocked) : null, then: band(tg.join), note: null });
  const research = [...(card.you.res || []).map((id) => id), ...(card.you.roster || []).filter((t) => TYPES[t] && TYPES[t].kind === 'unit' && t !== 'f_fitter')]
    .map((id) => { const n = TYPES[id] ? plural(TYPES[id].name, 2) : researchName(id); return T.fill(C.researched, { name: n }); });
  const fields = flownOver(state, card.sys) ? fieldsText(card) : null;
  return {
    sys: card.sys, name: card.name, kind: card.kind, sub: [fac, card.fort === 'siege' ? C.siegeCamp : card.fort === 'camp' ? C.strikeCamp : card.fort, card.command].filter(Boolean).join(' · '),
    verdict: { word: card.verdict.word, marks: card.verdict.marks, you: card.verdict.you, them: card.verdict.them, first: T.fill(C.first, { at: card.verdict.first }) },
    reward: T.cardLine(lines.reward), pros: lines.pros.map(T.cardLine), cons: lines.cons.map(T.cardLine), lose: T.cardLine(lines.lose),
    rows, research, fields: fields ? (fields.length ? `${C.fields} ${fields.join(', ')}` : null) : state.turn < R.RULES.reconFrom && !state.seen.beats.includes('recon') ? T.fill(C.notFlownEarly, { turn: R.RULES.reconFrom }) : C.notFlown, toggles,
    hostile: !!card.lines.allCons.find((l) => l.id === 'hostile'),
    commit: card.kind === 'defend' ? C.briefDefend : card.kind === 'hold' ? C.briefHold : C.brief,
  };
}
const RESEARCH_NAMES = { f_barrels: 'Long Barrels', f_anchor: 'Deep Anchors', f_fuses: 'Short Fuses', f_burner: 'Afterburners' };
const researchName = (id) => { for (const [k, W] of Object.entries(WORKSHOP)) if (W.res === id) return T.WORKSHOP_TEXT2[k].name; return RESEARCH_NAMES[id] || id; };

/** The info card of a system with no legal battle (10.1): owner, intel, relay lamp, site, and the Recon button's reason. */
/** Whether the player has met Strand's Detachment: the rule of ch2/setup.js detachKnown (its token, Join toggle and
 *  orders wait for the report beat that introduces it; C4 review, a rule since C7). */
export const detachmentKnown = (state) => R.detachKnown(state);

/** Patience's and the Detachment's lines for a system's card (where they stand), [] when neither is there. */
export function tokenLines2(state, id) {
  const M = T.MAP_UI2, out = [];
  const p = state.patience;
  if (p.have && id === CAPITALS.P) out.push(p.dock > 0 ? T.fill(M.patienceDockHere, { turns: p.dock }) : T.fill(M.patienceHere, { hull: p.hull }));
  const d = state.detachment;
  if (detachmentKnown(state) && d.at === id) out.push(d.rest >= 2 ? M.detachmentRestNext : d.rest === 1 ? M.detachmentRest : M.detachmentHere);
  return out;
}

export function infoView2(state, id, intel) {
  const M = T.MAP_UI2;
  const v = intel[id];
  const S = SYSTEMS[id];
  const lines = [M.owners[v.owner] || v.owner];
  if (v.owner === 'P') { if (id !== CAPITALS.P) lines.push(T.fill(M.garrison, { gar: v.gar | 0 })); if (v.cut) lines.push(M.cut); }
  else if (v.strength !== undefined) lines.push(T.fill(M.strength, { n: v.strength }));
  else if (v.range) lines.push(T.fill(M.range, { lo: v.range[0], hi: v.range[1] }));
  else if (id !== CAPITALS.P && id !== 'crown') lines.push(M.unknown);
  if (LINE.includes(id)) lines.push(v.owner === 'B' ? M.relay.board : v.relay === 'lit' ? M.relay.lit : v.relay === 'dark' ? M.relay.dark : M.relay.none);
  lines.push(...tokenLines2(state, id));
  const site = T.SITE_TEXT2[S.site] ? T.fill('{site}', { site: S.site }) : '';
  const recon = v.owner !== 'P' && id !== CAPITALS.P ? R.reconBlocked(state, id) : 'yours';
  const fields = v.fields ? fieldsText({ fields: v.fields }) : null;
  return {
    id, name: S.name, badge: RELAY_BADGE[id] || null, lines, site,
    recon: recon === 'yours' ? null : { blocked: recon ? T.reasonLine2('recon', recon, { turn: R.RULES.reconFrom }) : null, risk: recon ? null : R.reconRisk(state, id) ? T.reasonLine2('recon', R.reconRisk(state, id)) : null },
    fields: fields ? `${T.CARD_UI2.fields} ${fields.join(', ') || '-'}` : null,
    fortify: v.owner === 'P' && v.legal.includes('fortify'), post: v.owner === 'P' && R.canPost(state, id),
    darken: v.owner === 'P' && v.relay === 'lit' && R.freeActionPhase(state),
  };
}

/** Penn's radio line after a Recon flight. */
export const reconLine = (e) => T.reconLine2(e);

/** The level names and help for Chapter 2's difficulty rows. */
export const LEVELS2 = LEVELS.map((id) => ({ id, ...T.LEVEL_TEXT2[id] }));

/**
 * Per-state views for the star map (BACKLOG: computed once per state change, never per frame or hover). The cache
 * is keyed on the state object, which the controller replaces on every change; each view is made on first use.
 *   fns: the view functions (the defaults; tests pass counting ones)
 */
export function createViews2(fns = {}) {
  const F = { intel: R.mapIntel, legal: R.legalOps, workshop: R.workshopRows, cards: cardsOf2, detach: (s) => (detachmentKnown(s) ? detachView2(s) : null), ...fns };
  let key = null, memo = {};
  return {
    of(state) {
      if (state !== key) { key = state; memo = {}; }
      const get = (k) => (k in memo ? memo[k] : (memo[k] = F[k](state)));
      return { get intel() { return get('intel'); }, get legal() { return get('legal'); }, get workshop() { return get('workshop'); }, get cards() { return get('cards'); }, get detach() { return get('detach'); } };
    },
  };
}

/**
 * The types and research the Workshop can still grant (C6, BACKLOG C4 note): a battle's roster lock on one of them
 * adds "(buy it in the Workshop)" (card.js rosterWhy, through the battle's `opts.shop`).
 */
export function shopTypes2(state) {
  const out = [];
  for (const [id, W] of Object.entries(WORKSHOP)) {
    if ((state.workshop.done || []).includes(id)) continue;
    for (const t of W.roster || []) if (!out.includes(t)) out.push(t);
    if (W.res && !out.includes(W.res)) out.push(W.res);
  }
  return out;
}

/**
 * The target card's Why? list (C6; Chapter 1's whyHTML pattern): your kit itemised by modifier with its strength, each
 * allied seat under it (the verdict counts them), then theirs (every enemy seat). Rows: { label, parts }.
 *   card: buildBattle(...).card
 */
export function whyView2(card) {
  const W = T.WHY2;
  const nThem = (card.them.seats || [card.them]).length;
  const parts = (m) => (m.src === 'research' ? T.fill(W.researchKeys, { n: m.keys, strength: m.strength }) : modParts(m) || '-');
  const rows = (pred) => card.why.filter((m) => pred(m.seat)).map((m) => ({ label: W.src[m.src] || m.src, parts: parts(m) }));
  return {
    // rounded to 50 like the card's verdict header (C6 review: "Them 4500" over a Why total of 4475)
    you: { title: W.you, rows: rows((x) => x === 0), strength: round50(card.you.strength) },
    allies: card.allies.map((a, i) => ({ title: T.allyName(a.kind, a.from), rows: rows((x) => x === 1 + nThem + i), strength: round50(a.strength) })),
    them: { title: W.them, rows: rows((x) => x >= 1 && x <= nThem), strength: round50(card.them.strength) },
  };
}

/** The plain cards of every legal battle this turn, by system: { m: the legal op, card }. */
export function cardsOf2(state) {
  const out = {};
  for (const o of R.legalOps(state)) {
    if (!BATTLE_OPS2.includes(o.op) || out[o.sys]) continue;
    try { out[o.sys] = { m: o, card: buildBattle(state, { op: o.op, sys: o.sys }).card }; } catch { /* not buildable now */ }
  }
  return out;
}
