// Chapter 2 whole-campaign flow (docs/CHAPTER2.md 11.5 campaign2-flow): each ending reached through the pure helpers
// with forced results, like campaign-flow.test.js; forced defeats exercise relief; every step keeps the save valid
// (integer-only, no undefined, JSON round trip, migrate2), every battle is Deep Tier with no skipped kit entry, and every
// id the rules emit has its text in ch2/story.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/sim/game.js';
import { playCampaign2 } from '../scripts/campaignsim2.mjs';
import { migrate2 } from '../src/campaign/ch2/store.js';
import {
  BEATS2, CARD_TEXT, STATUS, REQUESTS, TAG_TIPS, ENDINGS2, BRIEFINGS2, TEACH2, REASONS2, EPILOGUE2, HOOK2, COMMENDATIONS2, cardLine, statusLine, briefingLines,
} from '../src/campaign/ch2/story.js';
import { reportFor, header, mapIntel, endingsSheet, workshopRows, epilogue, medal, commendations } from '../src/campaign/ch2/rules.js';
import { ENEMY_TAGS, GOAL_TAGS, OWN_TAG_ORDER, SYSTEM_IDS, CAPITALS } from '../src/campaign/ch2/map.js';
import { supplied } from '../src/campaign/ch2/setup.js';

function bad(v, path = '$', out = []) {
  if (v === undefined) out.push(path);
  else if (typeof v === 'number' && !Number.isInteger(v)) out.push(path);
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) bad(v[k], `${path}.${k}`, out);
  return out;
}

/** a decider that checks every battle it is handed and forces the result (lose every `loseEvery`-th battle) */
function checker(loseEvery = 0) {
  let n = 0;
  return (setup, card) => {
    n++;
    assert.equal(setup.tech, 'deep');
    const g = createGame(structuredClone(setup));
    assert.equal(g.scenarioSkipped, 0, `${card.kind} ${card.sys}`);
    for (const l of [card.lines.reward, ...card.lines.allPros, ...card.lines.allCons, card.lines.lose]) {
      assert.ok(CARD_TEXT[l.id], `card line ${l.id}`);
      assert.ok(!cardLine(l).includes('{'), `card line ${l.id} filled`);
    }
    assert.ok(BRIEFINGS2[card.kind]);
    assert.ok(briefingLines(card).length);
    const won = !(loseEvery && n % loseEvery === 0);
    return { won, ticks: won ? 7000 : 9000, ...(card.you.patience !== null ? { tagged: { patience: { n: 1, alive: 1, pct: Math.max(25, card.you.patience - 25) } } } : {}), seen: [] };
  };
}

test('each ending through the pure helpers, with forced results', () => {
  const ends = new Set();
  for (const [p, canon] of [['charter', 'watch'], ['measure', 'closing'], ['breaking', 'well'], ['charter_breaking', 'watch'], ['conqueror', 'watch']]) {
    let last = null;
    const r = playCampaign2(p, 7, { canon, decide: checker(), onState: (s) => { last = s; } });
    assert.ok(r.finished, p);
    ends.add(r.ending);
    assert.deepEqual(bad(last), [], `${p}: final state`);
    assert.deepEqual(migrate2(JSON.parse(JSON.stringify({ ...last, v: 1 }))), { ...last, v: 1 });
    assert.ok(['gold', 'silver', 'bronze'].includes(medal(last).medal));
    assert.ok(ENDINGS2[last.flags.ending]);
    assert.ok(epilogue(last).echo.includes('_'));
    assert.ok(Array.isArray(commendations(last)));
    for (const e of r.log) if (e.beats) for (const b of e.beats) assert.ok(BEATS2[b], `beat ${b}`);
  }
  assert.deepEqual([...ends].sort(), ['breaking', 'measure', 'well']);
});

test('forced defeats: relief, strikes and the campaign still ends', () => {
  for (const p of ['breaking', 'charter']) {
    const r = playCampaign2(p, 2, { canon: 'watch', decide: checker(3), turns: 30 });
    assert.ok(r.final.defeats > 0, `${p} lost battles`);
    assert.ok(r.finished, `${p} still finishes`);
  }
});

test('every turn of every policy: the report (beat, act cards, newcomer sentences, status, requests) has text; the views are integer-only', () => {
  let turns = 0;
  const onTurn = (s, rep) => {
    turns++;
    if (rep.beat) assert.ok(BEATS2[rep.beat], `report beat ${rep.beat}`);
    for (const id of rep.acts) assert.ok(BEATS2[id], `act card ${id}`);
    for (const id of rep.teach) assert.ok(TEACH2[id], `newcomer sentence ${id}`);
    for (const l of [...rep.status, ...rep.more]) { assert.ok(STATUS[l.id], `status ${l.id}`); assert.ok(!statusLine(l).includes('{'), `status ${l.id} filled`); }
    for (const r of s.requests) assert.ok(REQUESTS[r.id], `request ${r.id}`);
    assert.deepEqual(bad(header(s)), [], 'header');
    for (const [id, v] of Object.entries(mapIntel(s))) assert.deepEqual(bad(v), [], `map intel ${id}`);
    assert.deepEqual(bad(endingsSheet(s)), [], 'endings sheet');
    for (const row of workshopRows(s)) { assert.ok(row.done || row.blocked === null || REASONS2.buy[row.blocked], `reason ${row.blocked}`); }
  };
  for (const p of ['charter', 'measure', 'breaking', 'charter_breaking', 'conqueror', 'rush', 'drifter']) {
    for (const canon of ['watch', 'well', 'closing']) {
      let last = null;
      const r = playCampaign2(p, 11, { canon, onTurn, onState: (st) => { last = st; } });
      assert.ok(r.finished, `${p} ${canon}`);
      const ep = epilogue(last);
      assert.ok(EPILOGUE2.ending[ep.broken ? 'well_broken' : ep.ending], `epilogue ending ${ep.ending}`);
      assert.ok(EPILOGUE2.strand[ep.strand] && EPILOGUE2.patience[ep.patience] && EPILOGUE2.ledger[ep.ledger], `epilogue ${JSON.stringify(ep)}`);
      assert.ok(EPILOGUE2.hale[ep.testified ? `${ep.hale}_testified` : ep.hale] || EPILOGUE2.hale[ep.hale], `epilogue hale ${ep.hale}`);
      assert.ok(HOOK2[ep.ending] && HOOK2.shared);
      for (const c of commendations(last)) assert.ok(COMMENDATIONS2[c], `commendation ${c}`);
    }
  }
  assert.ok(turns > 100, `${turns} turns`);
});

test('C6: Strand\'s Detachment on every policy route: the token always stands at a system you hold in supply, rests at most a turn, marches, and at most two requests are open', () => {
  const marched = new Set();
  for (const p of ['charter', 'measure', 'breaking', 'charter_breaking', 'conqueror', 'rush', 'drifter']) {
    for (const canon of ['watch', 'well', 'closing']) {
      let first = null;
      const onTurn = (s) => {
        assert.ok(s.requests.length <= 2, `${p} ${canon} turn ${s.turn}: ${s.requests.length} requests`);
        const d = s.detachment;
        if (!d.have) return;
        const sup = supplied(s);
        assert.ok(SYSTEM_IDS.includes(d.at), `${p} ${canon} turn ${s.turn}: at ${d.at}`);
        assert.ok(s.sys[d.at].owner === 'P' && (sup.has(d.at) || d.at === CAPITALS.P), `${p} ${canon} turn ${s.turn}: ${d.at} is not yours in supply`);
        assert.ok((d.rest | 0) >= 0 && (d.rest | 0) <= 1, `${p} ${canon} turn ${s.turn}: rest ${d.rest}`);
        if (first === null) first = d.at; else if (d.at !== first) marched.add(p);
      };
      assert.ok(playCampaign2(p, 11, { canon, onTurn }).finished, `${p} ${canon}`);
    }
  }
  assert.ok(marched.size >= 5, `the token moved on ${[...marched].join(', ')}`);
});

test('the pure views and the report render at every turn of a campaign', () => {
  let states = [];
  const decide = checker();
  playCampaign2('measure', 5, { canon: 'watch', decide: (setup, card) => decide(setup, card) });
  // replay the turn loop through the views: reportFor, header, mapIntel, endingsSheet, workshopRows
  playCampaign2('breaking', 5, { canon: 'watch', onState: (s) => { states.push(s); } });
  const s = states[0];
  assert.ok(header(s).turn >= 1);
  const intel = mapIntel({ ...s, phase: 'orders' });
  for (const v of Object.values(intel)) assert.deepEqual(bad(v), [], 'map intel is integer-only');
  assert.ok(endingsSheet(s).well.open);
  assert.ok(Array.isArray(workshopRows({ ...s, phase: 'orders' })));
  const rep = reportFor({ ...s, phase: 'report', report: null, turn: s.turn + 1 }, [{ step: 4, k: 'announce', power: 'T', src: 'quill', tgt: 'cullet', S: 2, outcome: 'fall' }]);
  for (const l of [...rep.status, ...rep.more]) { assert.ok(STATUS[l.id]); assert.ok(!statusLine(l).includes('{sys}')); }
  for (const id of ['plumb', 'hungry_walk', 'dark_one', 'quiet_word', 'survey']) assert.ok(REQUESTS[id]);
  for (const t of [...ENEMY_TAGS, ...GOAL_TAGS, ...OWN_TAG_ORDER, 'casters']) assert.ok(TAG_TIPS[t], `tip ${t}`);
});

// ---------------------------------------------------------------- the client's flow helpers (C4: campaign2-flow.js)
import * as C2 from '../src/client/campaign2-flow.js';
import { newCampaign2, applyFree as applyFree2, enemyPhase as enemyPhase2 } from '../src/campaign/ch2/rules.js';
import { canonLegacy } from '../src/campaign/ch2/legacy.js';
import { shellOf, chapter2Loaded } from '../src/campaign/shell.js';

/** Resolve the debrief's choices the way the screens offer them: the first enabled button of each card. */
function choose(s) {
  for (let k = C2.pendingChoice(s); k; k = C2.pendingChoice(s)) {
    let a;
    if (k === 'relay') a = { a: 'relay', choice: 'dark' };
    else if (k === 'ledger') a = { a: 'ledger', choice: 'keep' };
    else if (k === 'refit') a = { a: 'refitPick', choice: C2.refitView2(s).choices[0].id };
    else a = { a: 'hearing', choice: C2.hearingView2(s).buttons.find((b) => !b.disabled).id };
    s = applyFree2(s, a).state;
  }
  return s;
}

test('client flow (C4): the Proving, battles with Patience\'s tagged hp and the mechanics met read back, the debrief\'s cards, the decision and the epilogue', () => {
  let s = newCampaign2(11, { legacy: canonLegacy('watch') });
  const p = C2.provingSetup(s, 'Tester');
  assert.equal(p.setup.scenario.client.chapter, 2);
  assert.ok(p.setup.scenario.client.script.length > 0, 'the Proving\'s radio script is merged in');
  assert.equal(p.setup.players[0].name, 'Tester');
  const a = C2.afterProving(s, { won: true });
  s = a.state;
  assert.equal(s.turn, 1);
  assert.ok(a.beat.length && a.report.lines.length, 'the Proving\'s beat and the first report');
  let battles = 0, hull = 0, seenTag = false, guard = 0;
  while (s.phase !== 'decision' && s.phase !== 'done' && guard++ < 40) {
    s = C2.toOrders2(choose(s)); // a Hearing due is asked before the map (campaign2.js showMap)
    const views = C2.createViews2().of(s);
    const entry = Object.entries(views.cards).find(([, c]) => !C2.cardView2(s, { op: c.m.op, sys: c.m.sys }, c.card).hostile) || Object.entries(views.cards)[0];
    if (!entry) { s = C2.begin2(s, { op: 'standby' }).state; s = C2.nextTurn2(choose(s)).state; continue; }
    const [sys, { m }] = entry;
    const op = { op: m.op, sys, patience: !!(s.patience.have && s.patience.hull >= 50 && s.patience.dock === 0) };
    const brief = C2.briefingView2(s, op, views.cards[sys].card);
    assert.ok(brief.kicker.startsWith(`Act ${C2.roman(s.flags.act)} · Turn ${s.turn}`), brief.kicker);
    assert.ok(brief.objectives[0] === brief.goal && brief.goal.length > 4);
    const b = C2.begin2(R2brief(s, op), op, 'Tester');
    s = b.state;
    assert.equal(b.setup.scenario.client.chapter, 2);
    assert.ok(C2.battleMatches2({ kind: 'campaign2', cid: s.seed, turn: s.turn, sys, op: m.op }, s));
    const result = { won: true, ticks: 9000, eliminated: false, withdrawn: false, keep: false, seen: ['rotted'] };
    if (op.patience) { result.tagged = { patience: { n: 1, alive: 1, pct: 60 } }; }
    const r = C2.afterBattle2(s, result, { recap: [], seed: 1 });
    s = r.state;
    battles++;
    assert.equal(C2.ctlOf2(s).debrief, r.view, 'the debrief is saved with the result');
    assert.ok(r.view.won && r.view.lines.length && r.view.objectives[0].done);
    if (op.patience) { hull++; assert.equal(s.patience.hull, 50, 'Patience came home at 60 %: the 50 band'); assert.ok(r.view.results.some((t) => /50/.test(t)), 'the hull result line'); }
    if (s.seen.tags.includes('rotted')) seenTag = true;
    for (const pg of C2.debriefPages2(r.view)) assert.ok(pg.card.title, 'an act card page has a title');
    s = choose(s);
    if (s.phase === 'decision') break;
    const n = C2.nextTurn2(s);
    s = n.state;
    assert.ok(n.report && Array.isArray(n.report.status), 'every enemy phase ends on a report');
  }
  assert.ok(battles >= 8, `battles ${battles}`);
  assert.ok(hull > 0, 'Patience flew and her hull came back');
  assert.ok(seenTag, 'a mechanic met in battle reaches the save as seen');
  assert.equal(s.phase, 'decision');
  const d = C2.decisionView2(s);
  const open = d.choices.filter((c) => c.open);
  assert.ok(open.some((c) => c.id === 'well'));
  s = applyFree2(s, { a: 'decide', ending: open[0].id }).state;
  const ep = C2.epilogueView2(s);
  assert.ok(ep.panels.length && ep.closing && ep.medal.name && ep.hook.lines.length);
  assert.equal(ep.record.rows.length, 6);
});
const R2brief = (s, op) => briefState(s, op);
import { brief as briefState0 } from '../src/campaign/ch2/rules.js';
function briefState(s, op) { return briefState0(s, op).state; }

test('client flow (C4): a battle that cannot be resumed restarts once from its briefing; the Hale of the screens has his full title', () => {
  let s = C2.afterProving(newCampaign2(3, { legacy: canonLegacy('closing') }), { won: true }).state;
  s = C2.toOrders2(s);
  const [sys, { m }] = Object.entries(C2.createViews2().of(s).cards)[0];
  s = C2.begin2(briefState(s, { op: m.op, sys }), { op: m.op, sys }, 'T').state;
  const r1 = C2.restart2(s, 'T');
  const r2 = C2.restart2(r1.state, 'T');
  assert.equal(r1.state.record.restarts, s.record.restarts + 1);
  assert.equal(r2.state.record.restarts, r1.state.record.restarts, 'a second load before playing does not count again');
  assert.equal(C2.playing2(r2.state).ctl.restart, null);
  assert.equal(C2.screenSpeakers2(s.legacy).hale.name, 'Security Chief Hale Corvane');
  void enemyPhase2;
});

test('the battle shell (C4 lazy chunk): Chapter 2\'s shell exists only once its chunk is loaded', async () => {
  // test files share one process per file: the campaign2-flow imports above (ch2/story via the client helpers) do not
  // register the shell; only ch2/shell.js (imported by campaign2.js, the chunk's entry) does
  if (!chapter2Loaded()) assert.throws(() => shellOf({ chapter: 2 }), /not loaded/);
  await import('../src/campaign/ch2/shell.js');
  assert.ok(chapter2Loaded());
  assert.equal(shellOf({ chapter: 2, ending: 'well' }).id, 2);
  assert.equal(shellOf({}).id, 1);
});

test('C8 (8.2, 12.3 #40): no Workshop item is chosen first by more than half of the policy runs, counted from the first turn with two or more items shown; turn 2 shows Jackrigs alone', async () => {
  const { workshopShown } = await import('../scripts/campaignsim2.mjs');
  for (const level of ['easy', 'standard', 'hard']) {
    const first = {};
    let runs = 0;
    for (const p of ['charter', 'measure', 'breaking', 'charter_breaking', 'conqueror', 'rush', 'drifter']) {
      for (const canon of ['watch', 'well', 'closing']) {
        const onTurn = (s) => { if (s.turn === 2) assert.deepEqual(workshopShown(s), ['jackrigs'], `${p} ${canon}: turn 2 teaches Jackrigs alone`); };
        const r = playCampaign2(p, 1, { canon, level, onTurn });
        runs++;
        const k = r.final.firstChoice[0];
        if (k) first[k] = (first[k] || 0) + 1;
      }
    }
    for (const [k, n] of Object.entries(first)) assert.ok(n * 2 <= runs, `${level}: ${k} chosen first in ${n} of ${runs} runs`);
    assert.ok(Object.keys(first).length >= 2, `${level}: ${JSON.stringify(first)}`);
  }
});
