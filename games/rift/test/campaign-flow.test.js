// The campaign controller's pure flow (src/client/campaign-flow.js; docs/CAMPAIGN.md 4.2, 4.15, 5.4-5.6, 6.1, 8.6):
// whole campaigns are driven through the same helpers the browser controller uses, and every screen's text is checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newCampaign, legalOps, applyFree, brief, currentBattle } from '../src/campaign/rules.js';
import { SYSTEM_IDS } from '../src/campaign/map.js';
import { SPEAKERS } from '../src/campaign/story.js';
import { createGame } from '../src/sim/game.js';
import {
  afterTutorial, briefingView, begin, afterBattle, nextTurn, currentReport, resultOf, battleMatches, restart,
  decisionView, epilogueView, ctlOf, storyCtx, battleSetup, toOrders, playing,
} from '../src/client/campaign-flow.js';

const WIN = { won: true, ticks: 9000, keep: true };
const clean = (t) => typeof t === 'string' && !/undefined|NaN|\{\w+\}/.test(t);
function checkLines(lines, what) {
  for (const l of lines) {
    assert.ok(Array.isArray(l) && SPEAKERS[l[0]], `${what}: unknown speaker in ${JSON.stringify(l)}`);
    assert.ok(clean(l[1]), `${what}: bad text ${JSON.stringify(l[1])}`);
  }
}
function checkView(v, what) {
  checkLines(v.lines, `${what} lines`);
  for (const r of v.results) assert.ok(clean(r), `${what}: result ${r}`);
  for (const b of v.beats) {
    checkLines(b.lines, `${what} beat ${b.id}`);
    if (b.dispatch) checkLines([b.dispatch], `${what} dispatch`);
  }
}
const turn1 = (skipped = true) => afterTutorial(newCampaign(42), { skipped });

test('the tutorial leads into turn 1: the kettle beat (with the clues when skipped) and phase orders', () => {
  const sk = turn1(true);
  assert.equal(sk.state.turn, 1);
  assert.equal(sk.state.phase, 'report', 'the report panel opens; Orders moves on');
  assert.equal(toOrders(sk.state).phase, 'orders');
  assert.deepEqual(sk.report.beat, { k: 'beat', id: 'kettle', skipped: true });
  assert.ok(sk.report.lines.some(([, t]) => /pump galleries/.test(t)), 'skipped: the Kettle Yard clues');
  checkLines(sk.report.lines, 'kettle');
  const won = turn1(false);
  assert.equal(won.report.lines.length, 1, 'won: the map line only (the tutorial debrief had the clues)');
  // Continue on turn 1 shows the same report again
  const again = currentReport(sk.state);
  assert.deepEqual(again.report.lines, sk.report.lines);
});

test('briefing, launch and the battle setup: the story script is merged before the first-attack warning', () => {
  let s = turn1().state;
  const op = legalOps(s).find((o) => o.op === 'assault' && o.sys === 'tallow');
  const b = brief(s, { op: 'assault', sys: 'tallow' });
  s = b.state;
  const v = briefingView(s, s.battle, b.card);
  assert.match(v.kicker, /^Act I · Turn 1 · Assault on Tallow Drift$/);
  checkLines(v.lines, 'briefing');
  assert.ok(v.objectives.length >= 1);
  const r = begin(s, s.battle, 'Tester');
  assert.equal(r.state.phase, 'battle');
  const script = r.setup.scenario.client.script;
  const ids = script.map((e) => e.id);
  assert.ok(ids.includes('first'), 'the generated first-attack warning');
  assert.ok(ids.includes('sight'), 'the standard script');
  assert.equal(ids.indexOf('first'), ids.length - 1);
  assert.equal(new Set(ids).size, ids.length, 'unique ids');
  assert.equal(r.setup.players[0].name, 'Tester');
  assert.ok(op.can.reserve);
  // the merged setup still builds a game
  const g = createGame(r.setup);
  assert.equal(g.players.length, r.setup.players.length);
  // a restart (5.6) rebuilds the same setup and counts it
  const re = restart(r.state, 'Tester');
  assert.deepEqual(re.setup, r.setup);
  assert.equal(re.state.record.restarts, 1);
  // a reload on the restarted briefing does not count it again; playing it clears the mark
  const again = restart(re.state, 'Tester');
  assert.deepEqual(again.setup, r.setup);
  assert.equal(again.state.record.restarts, 1);
  const played = playing(again.state);
  assert.equal(ctlOf(played).restart, null);
  assert.equal(restart(played, 'Tester').state.record.restarts, 2);
});

test('a won battle: result lines, the drinking beat, then the enemy phase and the turn-2 report (wren_call)', () => {
  let s = turn1().state;
  s = brief(s, { op: 'assault', sys: 'tallow' }).state;
  s = begin(s, s.battle).state;
  const a = afterBattle(s, WIN, { recap: [['penn', 'Eyes on!']], stats: '<table class="stats"></table>' });
  s = a.state;
  assert.equal(s.phase, 'debrief');
  assert.equal(ctlOf(s).debrief.stats, '<table class="stats"></table>', 'the statistics survive a reload on the debrief');
  checkView(a.view, 'tallow');
  assert.ok(a.view.won);
  assert.ok(a.view.results.some((t) => /^Tallow Drift is yours/.test(t)), a.view.results.join(' | '));
  assert.deepEqual(a.view.beats.map((b) => b.id), ['drinking']);
  assert.deepEqual(ctlOf(s).debrief, a.view, 'saved for Continue');
  const n = nextTurn(s);
  assert.equal(n.state.turn, 2);
  assert.equal(n.state.phase, 'report');
  assert.equal(n.report.beat, 'wren_call');
  assert.equal(ctlOf(n.state).debrief, null);
  const rep = currentReport(n.state, n.events);
  checkLines(rep.report.lines, 'wren_call');
  checkLines(rep.report.statusLines, 'status');
});

test('a lost assault and a withdrawal: the failed line; an early Withdraw is not a fought defeat', () => {
  let s = turn1().state;
  s = brief(s, { op: 'assault', sys: 'cinder' }).state;
  s = begin(s, s.battle).state;
  const a = afterBattle(s, { won: false, ticks: 600, withdrawn: true });
  checkView(a.view, 'cinder loss');
  assert.equal(a.view.won, false);
  assert.ok(a.view.results.some((t) => /as strong as before/.test(t)));
  assert.equal(a.state.record.defeats, 1);
  assert.equal(a.state.record.streak, 0, 'not fought');
});

test('resultOf reads the finished game (5.4)', () => {
  const players = [{ team: 0, alive: true }, { team: 1, alive: false }];
  const byId = new Map([[7, { dead: false }]]);
  assert.deepEqual(resultOf({ over: true, winner: 0, tick: 9000, players, byId }, 0, { keepId: 7 }),
    { won: true, ticks: 9000, eliminated: false, withdrawn: false, keep: true });
  const lost = [{ team: 0, alive: false }, { team: 1, alive: true }];
  assert.equal(resultOf({ over: true, winner: 1, tick: 100, players: lost, byId }, 0).eliminated, true);
  assert.equal(resultOf({ over: true, winner: 1, tick: 100, players: lost, byId }, 0, { withdrawn: true }).eliminated, false);
  assert.equal(resultOf({ over: false, winner: -1, tick: 50, players, byId }, 0, { forced: { won: true } }).won, true);
});

test('a battle entry is resumed only for the battle in progress of this campaign', () => {
  let s = turn1().state;
  s = brief(s, { op: 'assault', sys: 'tallow' }).state;
  s = begin(s, s.battle).state;
  const e = { kind: 'campaign', cid: s.seed, turn: s.turn, sys: 'tallow', op: 'assault' };
  assert.ok(battleMatches(e, s));
  assert.ok(!battleMatches({ ...e, turn: 2 }, s));
  assert.ok(!battleMatches({ ...e, kind: 'tutorial' }, s));
  assert.ok(!battleMatches(e, { ...s, phase: 'debrief' }));
});

/** Play a campaign with every battle won: the first legal battle in `prefer` order, else Stand by. */
function playThrough({ prefer, relay = 'shut', sign = false }) {
  let s = turn1().state;
  const seen = new Set();
  for (let guard = 0; guard < 40 && s.phase !== 'decision'; guard++) {
    const rep = currentReport(s);
    s = toOrders(rep.state);
    checkLines(rep.report.lines, `turn ${s.turn} beat`);
    checkLines(rep.report.statusLines, `turn ${s.turn} status`);
    if (sign && s.accord.offer === 'open' && s.accord.stance === 'neutral') {
      try { s = applyFree(s, { a: 'sign' }).state; } catch { /* not this turn */ }
    }
    const ops = legalOps(s);
    const pick = prefer.map((id) => ops.find((o) => o.sys === id && (o.op === 'assault' || o.op === 'relieve'))).find(Boolean)
      || ops.find((o) => o.op === 'defend');
    if (!pick) {
      s = begin(s, { op: 'standby' }).state;
      s = nextTurn(s).state;
      continue;
    }
    const op = { op: pick.op, sys: pick.sys, reserve: pick.can.reserve && ['rootfall', 'gate', 'deepbriar'].includes(pick.sys), host: pick.can.host };
    s = brief(s, op).state;
    const card = currentBattle({ ...s, battle: { ...s.battle, started: true } }).card;
    checkLines(briefingView(s, s.battle, card).lines, `briefing ${pick.sys}`);
    battleSetup(s, s.battle, currentBattle({ ...s, battle: { ...s.battle, started: true } }));
    storyCtx(s, s.battle, card);
    s = begin(s, s.battle).state;
    const a = afterBattle(s, WIN);
    checkView(a.view, `${pick.op} ${pick.sys}`);
    for (const b of a.view.beats) seen.add(b.id);
    s = a.state;
    if (s.flags.relayPending) {
      assert.equal(a.view.choice, 'relay');
      s = applyFree(s, { a: 'relay', choice: relay }).state;
    }
    if (s.phase === 'decision') break;
    s = nextTurn(s).state;
  }
  return { s, seen };
}

test('a whole campaign to the decision and the epilogue (balanced north, relay shut)', () => {
  const { s, seen } = playThrough({ prefer: ['tallow', 'cinder', 'wren', 'brink', 'sunder', 'rootfall', 'gate', 'deepbriar', 'pale', 'narrows'] });
  assert.equal(s.phase, 'decision');
  for (const id of ['drinking', 'act2', 'relay', 'act3', 'throat']) assert.ok(seen.has(id), `beat ${id}`);
  const d = decisionView(s);
  assert.deepEqual(d.choices.filter((c) => c.open).map((c) => c.id), ['well', 'watch']);
  const done = applyFree(s, { a: 'decide', ending: 'watch' }).state;
  const e = epilogueView(done);
  assert.equal(e.ending, 'watch');
  assert.ok(e.panels.length >= 4);
  checkLines(e.panels, 'epilogue');
  checkLines([e.hale], 'hale');
  assert.ok(['gold', 'silver', 'bronze'].includes(e.medal.id));
  for (const [k, v] of e.record.rows) assert.ok(clean(String(k)) && clean(String(v)));
});

test('a Pact campaign (relay restored): The Closing is offered, and every screen renders', () => {
  const { s } = playThrough({ prefer: ['tallow', 'cinder', 'brink', 'wren', 'sunder', 'narrows', 'gate', 'rootfall', 'deepbriar', 'pale'], relay: 'restored', sign: true });
  assert.equal(s.phase, 'decision');
  const open = decisionView(s).choices.filter((c) => c.open).map((c) => c.id);
  assert.ok(open.includes('well'));
  if (s.accord.stance === 'pact') assert.ok(open.includes('closing'));
  for (const ending of open) checkLines(epilogueView(applyFree(s, { a: 'decide', ending }).state).panels, ending);
  assert.ok(SYSTEM_IDS.includes('deepbriar'));
});
