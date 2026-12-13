// Teaching order (docs/CAMPAIGN.md 4.2, 2.5, 8.2, 8.3; test listed in 10.2): the rule engine plays the balanced route
// turn by turn and checks every situation report: at most one beat, at most two status lines, and no header element
// or rule named before the turn that introduces it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newCampaign, finishTutorial, legalOps, applyFree, launch, applyResult, enemyPhase, reportFor, strikeOutcome, canPost,
  header, taught, pactBlocked, STATUS, TEACH, REPORT_BEATS, MAX_STATUS,
} from '../src/campaign/rules.js';

const BATTLES = ['assault', 'relieve', 'defend'];
const RULE_OF = Object.fromEntries(STATUS);

function autoPost(s) {
  for (const k of s.pending.strikes) {
    const need = k.S - s.sys[k.tgt].gar;
    if (strikeOutcome(s, k) !== 'fall' || s.sys[k.tgt].owner !== 'P' || need > s.reserves) continue;
    for (let i = 0; i < need && canPost(s, k.tgt); i++) s = applyFree(s, { a: 'post', sys: k.tgt }).state;
  }
  return s;
}

/**
 * Play a line and record every report, header and debrief. `line` entries: a system id, or { op, sign, relay, result }.
 * `choose(s, legal, rnd)` replaces the line for random play.
 */
function play(line, { seed = 1, choose = null, turns = line.length } = {}) {
  const t0 = finishTutorial(newCampaign(seed));
  let s = t0.state;
  let prev = [];
  const log = [{ turn: 0, debrief: t0.events.map((e) => e.id) }];
  let a = seed >>> 0;
  const rnd = () => { a = (Math.imul(a ^ (a >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; return a / 4294967296; };
  for (let i = 0; i < turns && s.phase !== 'decision'; i++) {
    const rep = reportFor(s, prev);
    const entry = { turn: rep.state.turn, beat: rep.beat, status: rep.status, more: rep.more, header: header(rep.state), state: rep.state };
    log.push(entry);
    s = { ...rep.state, phase: 'orders' };
    let t;
    if (choose) {
      if (rnd() < 0.3 && !pactBlocked(s)) s = applyFree(s, { a: 'sign' }).state;
      s = autoPost(s);
      t = choose(s, legalOps(s), rnd);
    } else {
      t = typeof line[i] === 'string' ? { op: line[i] } : line[i];
      if (t.sign && !pactBlocked(s)) s = applyFree(s, { a: 'sign' }).state;
      s = autoPost(s);
    }
    const o = typeof t.op === 'object' ? t.op : t.op === 'standby' ? { op: 'standby' }
      : legalOps(s).find((l) => l.sys === t.op && (l.op === 'assault' || l.op === 'relieve'));
    assert.ok(o, `turn ${s.turn}: ${t.op} is legal`);
    s = launch(s, o).state;
    if (BATTLES.includes(o.op)) {
      const r = applyResult(s, t.result || { won: true, ticks: 9000, keep: true });
      s = r.state;
      entry.debrief = r.beats;
      if (s.flags.relayPending) s = applyFree(s, { a: 'relay', choice: t.relay || 'restored' }).state;
      if (s.phase === 'decision') break;
    }
    const e = enemyPhase(s);
    s = e.state;
    prev = e.events;
  }
  return { state: s, log };
}

/** the invariants every report must keep */
function checkReports(log, label) {
  let cutTaught = 0;
  for (const r of log) {
    if (r.turn === 0) continue;
    assert.ok(!r.beat || REPORT_BEATS.includes(r.beat), `${label} turn ${r.turn}: a report beat`);
    assert.ok(r.status.length <= MAX_STATUS, `${label} turn ${r.turn}: at most two status lines`);
    for (const l of [...r.status, ...r.more]) {
      assert.ok(taught(r.state, RULE_OF[l.id]), `${label} turn ${r.turn}: ${l.id} names ${RULE_OF[l.id]} before it is introduced`);
    }
    const h = r.header;
    if ('reserves' in h || 'favour' in h) assert.ok(r.state.seen.beats.includes(TEACH.reserves), `${label} turn ${r.turn}: Reserve pips early`);
    if ('garrison' in h) assert.ok(r.state.seen.beats.includes(TEACH.garrison), `${label} turn ${r.turn}: Garrison pips early`);
    if ('bloom' in h) assert.ok(r.state.seen.beats.includes(TEACH.bloom), `${label} turn ${r.turn}: Bloom track early`);
    if ('accord' in h) assert.ok(r.state.seen.beats.includes(TEACH.accord) || r.state.accord.stance !== 'neutral', `${label} turn ${r.turn}: stance early`);
    const teach = [...r.status, ...r.more].filter((l) => l.id === 'cutTeach' || l.args.first);
    if (teach.length) {
      cutTaught += teach.length;
      assert.equal(r.beat, null, `${label} turn ${r.turn}: the cut-off sentence waits for a turn without a beat`);
    }
  }
  assert.ok(cutTaught <= 1, `${label}: the cut-off sentence is said once`);
}

const BALANCED = ['tallow', 'cinder', 'wren', 'brink', 'sunder', 'rootfall', 'gate', 'deepbriar'];

test('the balanced route introduces one new thing per turn (4.2)', () => {
  const { state, log } = play(BALANCED);
  assert.equal(state.phase, 'decision');
  checkReports(log, 'balanced');
  const beats = log.slice(1).map((r) => [r.turn, r.beat]);
  assert.deepEqual(beats, [[1, null], [2, 'wren_call'], [3, 'strike1'], [4, 'contact'], [5, 'bloom1'], [6, 'offer'], [7, null], [8, null]]);
  // the header grows with the beats, never ahead of them
  const at = (turn) => log.find((r) => r.turn === turn).header;
  assert.deepEqual(Object.keys(at(1)).sort(), ['act', 'turn']);
  assert.deepEqual(Object.keys(at(2)).sort(), ['act', 'favour', 'reserves', 'turn']);
  assert.deepEqual(Object.keys(at(3)).sort(), ['act', 'favour', 'garrison', 'reserves', 'turn']);
  assert.deepEqual(Object.keys(at(4)).sort(), ['act', 'favour', 'garrison', 'reserves', 'turn']);
  assert.deepEqual(Object.keys(at(5)).sort(), ['act', 'bloom', 'favour', 'garrison', 'reserves', 'turn']);
  assert.deepEqual(Object.keys(at(6)).sort(), ['accord', 'act', 'bloom', 'favour', 'garrison', 'reserves', 'turn']);
  assert.ok('gather' in at(7), 'the Gathering count once it has begun');
  // the strike of turn 3 is the first one, and strike1 carries it; the Bloom's first level is a beat, not a line
  const t3 = log.find((r) => r.turn === 3);
  assert.equal(t3.status[0].id, 'strikeAnnounced');
  assert.equal(t3.status[0].args.S, 1);
  const t5 = log.find((r) => r.turn === 5);
  assert.ok([...t5.status, ...t5.more].some((l) => l.id === 'strikeAnnounced' && l.args.S === 2), 'the second strike (strength 2) is a status line');
  // the Pact offer opens with its beat
  assert.equal(log.find((r) => r.turn === 6).state.accord.offer, 'open');
  assert.equal(log.find((r) => r.turn === 5).state.accord.offer, 'none');
  // debrief beats: kettle, drinking at the first gain, Act II at Wren Hold, the relay before Act III, the Throat
  const debriefs = log.filter((r) => r.debrief && r.debrief.length).map((r) => [r.turn, r.debrief]);
  assert.deepEqual(debriefs, [[0, ['kettle']], [1, ['drinking']], [3, ['wren_saved', 'act2']], [6, ['relay', 'act3']], [8, ['throat']]]);
  // every beat is shown once
  const all = state.seen.beats;
  assert.equal(new Set(all).size, all.length);
});

test('no report carries more than one beat or two status lines, nor names a rule early, on any line', () => {
  const lines = {
    north: ['cinder', 'brink', 'rootfall', 'deepbriar'],
    centre: ['pale', 'narrows', 'gate', 'deepbriar'],
    pact: ['tallow', 'cinder', 'brink', 'wren', 'sunder', { op: 'rootfall', sign: true, relay: 'shut' }, 'deepbriar'],
    conqueror: ['tallow', 'cinder', 'pale', 'wren', 'sunder', 'brink', 'narrows', 'glass', 'rootfall', 'gate', 'chime', 'shoal', 'deepbriar'],
    'early war': ['tallow', 'glass', 'cinder', 'pale', 'narrows', 'gate', 'brink', 'rootfall', 'deepbriar'],
    'slow start': ['standby', 'standby', 'standby', 'standby', 'standby', 'standby', 'standby', 'tallow', 'cinder', 'pale'],
  };
  for (const [name, line] of Object.entries(lines)) checkReports(play(line).log, name);
  // random play, defeats included
  for (let seed = 1; seed <= 25; seed++) {
    const { log } = play([], {
      seed, turns: 25,
      choose: (s, legal, rnd) => {
        const o = legal[Math.floor(rnd() * legal.length)];
        return { op: o.op === 'fortify' || o.op === 'defend' || o.op === 'standby' ? o : o.sys, relay: rnd() < 0.5 ? 'shut' : 'restored', result: rnd() < 0.6 ? undefined : { won: false, ticks: rnd() < 0.5 ? 9000 : 1000 } };
      },
    });
    checkReports(log, `random ${seed}`);
  }
});

test('beats wait in queue order and are each shown once', () => {
  // a slow start: nothing gained until turn 8, so Wren Hold falls; the beats still come one per report, in order
  const { log } = play(['standby', 'standby', 'standby', 'standby', 'standby', 'standby', 'standby', 'tallow', 'cinder', 'pale']);
  const shown = log.filter((r) => r.beat).map((r) => r.beat);
  assert.deepEqual(shown, ['wren_call', 'contact', 'bloom1', 'offer', 'wren_fallen', 'strike1'], 'no strike before you hold a system: strike1 waits');
  assert.equal(log.find((r) => r.beat === 'wren_fallen').turn, 7, 'Wren Hold falls at the end of turn 6');
  assert.equal(log.find((r) => r.beat === 'strike1').turn, 9, 'the first strike is announced at the end of turn 8');
  for (const r of log.slice(1)) if (r.turn < 9) assert.ok(![...r.status, ...r.more].some((l) => l.id.startsWith('strike')));
  // The Bloom line is never shown before its beat, even though the Bloom rose at the end of turn 4
  for (const r of log.slice(1)) if (r.turn < 5) assert.ok(![...r.status, ...r.more].some((l) => l.id.startsWith('bloom')));
});
