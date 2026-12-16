// Campaign rules engine (docs/CAMPAIGN.md section 4; tests listed in 10.2): supply, strikes, the clocks, the Board,
// the Accord, relief, and scripted policies that win every battle in the turn counts of 4.2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEMS, SYSTEM_IDS, NEIGHBOURS } from '../src/campaign/map.js';
import { buildBattle, round50 } from '../src/campaign/setup.js';
import {
  RULES, newCampaign, finishTutorial, supplied, legalOps, isLegal, applyFree, brief, cancelBrief, launch, currentBattle,
  applyResult, enemyPhase, reportFor, enemyStrength, strikeOutcome, thornStrikeTarget, accordStrikeTarget, reliefOffer,
  endings, medal, epilogue, mapIntel, header, canPost, pactBlocked,
} from '../src/campaign/rules.js';

const BATTLES = ['assault', 'relieve', 'defend'];
const WIN = { won: true, ticks: 9000, keep: true };
const LOSS = { won: false, ticks: 9000 };

/** turn 1, straight after the tutorial */
const start = (seed = 1) => finishTutorial(newCampaign(seed)).state;

/** a turn-1 campaign with systems moved by hand (tests only): hold / lost (Thornkin Camps) */
function stateWith({ hold = [], lost = [], turn = 1, ...rest } = {}) {
  const s = start();
  for (const id of lost) s.sys[id] = { owner: 'T', F: 1, cmd: 1, doc: 'garrison', gar: 0 };
  for (const id of hold) s.sys[id] = { ...s.sys[id], owner: 'P', gar: 1 };
  if (hold.includes('wren')) s.flags.wren = 'saved';
  s.turn = turn;
  s.phase = 'orders';
  return Object.assign(s, rest);
}

/** the legal battle at `sys` this turn */
function opAt(s, sys, kind) {
  const o = legalOps(s).find((l) => l.sys === sys && (kind ? l.op === kind : l.op === 'assault' || l.op === 'relieve'));
  assert.ok(o, `turn ${s.turn}: no legal ${kind || 'battle'} at ${sys}; legal: ${legalOps(s).map((l) => `${l.op}:${l.sys || ''}`).join(' ')}`);
  return o;
}

/** post Reserves on announced strikes that would fall, when that is enough to make them hold */
function autoPost(s) {
  for (const k of s.pending.strikes) {
    const need = k.S - s.sys[k.tgt].gar;
    if (strikeOutcome(s, k) !== 'fall' || s.sys[k.tgt].owner !== 'P' || need > s.reserves) continue;
    for (let i = 0; i < need && canPost(s, k.tgt); i++) s = applyFree(s, { a: 'post', sys: k.tgt }).state;
  }
  return s;
}

/**
 * One whole turn: report, free actions, the operation, the result, the relay choice, the enemy phase.
 *   t: { op: sys id | 'standby' | { op, sys }, result, sign, post: [ids], auto (autoPost, default true), relay, host, reserve, relief }
 */
function playTurn(s, prev, t) {
  const rep = reportFor(s, prev);
  s = { ...rep.state, phase: 'orders' };
  if (t.sign) s = applyFree(s, { a: 'sign' }).state;
  for (const id of t.post || []) s = applyFree(s, { a: 'post', sys: id }).state;
  if (t.auto !== false) s = autoPost(s);
  const o = t.op === 'standby' ? { op: 'standby' } : typeof t.op === 'object' ? t.op : opAt(s, t.op);
  const l = launch(s, { ...o, host: !!t.host, reserve: !!t.reserve, relief: !!t.relief });
  s = l.state;
  let res = null;
  if (BATTLES.includes(o.op)) {
    res = applyResult(s, t.result || WIN);
    s = res.state;
    if (s.flags.relayPending) s = applyFree(s, { a: 'relay', choice: t.relay || 'restored' }).state;
    if (s.phase === 'decision') return { state: s, events: [], report: rep, res, launch: l };
  }
  const e = enemyPhase(s);
  return { state: e.state, events: e.events, report: rep, res, launch: l };
}

/** play a scripted line; returns the final state and every turn */
function playLine(line, seed = 1) {
  let s = start(seed);
  let prev = [];
  const turns = [];
  for (const t of line) {
    assert.notEqual(s.phase, 'decision', 'the line goes on after the finale');
    const r = playTurn(s, prev, typeof t === 'string' ? { op: t } : t);
    turns.push(r);
    s = r.state;
    prev = r.events;
  }
  return { state: s, turns };
}

/** a small deterministic generator for the random-policy tests */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** a random campaign: random operations, toggles, free actions and results; calls check(before, after, events) */
function randomCampaign(seed, turns, check) {
  const r = rng(seed);
  let s = start(seed);
  let prev = [];
  for (let i = 0; i < turns && s.phase !== 'decision'; i++) {
    s = { ...reportFor(s, prev).state, phase: 'orders' };
    if (!pactBlocked(s) && r() < 0.3) s = applyFree(s, { a: 'sign' }).state;
    const posts = SYSTEM_IDS.filter((id) => canPost(s, id));
    if (posts.length && r() < 0.3) s = applyFree(s, { a: 'post', sys: posts[Math.floor(r() * posts.length)] }).state;
    const ops = legalOps(s);
    check.ops && check.ops(s, ops);
    const o = ops[Math.floor(r() * ops.length)];
    const op = { ...o, reserve: o.can && o.can.reserve && r() < 0.3, host: o.can && o.can.host && r() < 0.5, relief: o.can && o.can.relief && r() < 0.5 };
    s = launch(s, op).state;
    if (BATTLES.includes(o.op)) {
      const x = r();
      const result = x < 0.55 ? { won: true, ticks: 8000, keep: r() < 0.5 } : x < 0.8 ? { won: false, ticks: 9000 } : x < 0.9 ? { won: false, ticks: 2000, withdrawn: true } : { won: false, ticks: 3000, eliminated: true };
      s = applyResult(s, result).state;
      if (s.flags.relayPending) s = applyFree(s, { a: 'relay', choice: r() < 0.5 ? 'shut' : 'restored' }).state;
      if (s.phase === 'decision') break;
    }
    const before = s;
    const e = enemyPhase(s);
    check.phase && check.phase(before, e.state, e.events);
    s = JSON.parse(JSON.stringify(e.state)); // the save round trip: plain JSON
    prev = e.events;
  }
  return s;
}

// ---------------------------------------------------------------- the new campaign and supply (3.2-3.4, 4.3)

test('a new campaign: the table of 3.2, Reserves 1, favour 2, Bloom 0; turn 1 after the tutorial', () => {
  const c = newCampaign(42);
  assert.equal(c.phase, 'tutorial');
  assert.equal(c.turn, 0);
  for (const id of SYSTEM_IDS) assert.equal(c.sys[id].owner, SYSTEMS[id].owner, id);
  assert.equal(c.reserves, 1);
  assert.equal(c.favour, 2);
  assert.deepEqual(c.bloom, { level: 0, pips: 0 });
  assert.equal(c.accord.stance, 'neutral');
  assert.deepEqual(JSON.parse(JSON.stringify(c)), c, 'plain JSON');
  const { state, events } = finishTutorial(c, { skipped: true });
  assert.equal(state.turn, 1);
  assert.equal(state.phase, 'report');
  assert.deepEqual(events, [{ k: 'beat', id: 'kettle', skipped: true }]);
  assert.equal(c.turn, 0, 'the input is not mutated');
  const turn1 = legalOps(state).filter((o) => o.op === 'assault').map((o) => o.sys);
  assert.deepEqual(turn1, ['tallow', 'cinder', 'pale'], 'three western targets on turn 1');
});

test('starting strengths equal the table of 3.3 (Hard); Standard and Easy show less (4.18)', () => {
  const s = { ...start(), level: 'hard' };
  for (const id of SYSTEM_IDS) {
    if (id === 'anchor') { assert.equal(enemyStrength(s, id), null); continue; }
    assert.equal(round50(enemyStrength(s, id)), SYSTEMS[id].startStrength, id);
  }
  assert.equal(start().level, 'standard', 'a new campaign is on Standard');
  for (const id of SYSTEM_IDS.slice(1)) {
    const st = enemyStrength(start(), id), ez = enemyStrength({ ...start(), level: 'easy' }, id);
    assert.ok(ez < st && st < enemyStrength(s, id), `${id}: Easy < Standard < Hard`);
  }
});

test('supply: the search and every cut case of 3.4', () => {
  const sup = (o) => supplied(stateWith(o));
  // against the enemy
  assert.ok(sup({}).has('tallow'));
  assert.ok(!sup({ hold: ['pale'] }).has('tallow'), 'holding Pale Ford cuts Tallow Drift off');
  const r = sup({ hold: ['cinder', 'brink', 'rootfall'] });
  assert.ok(!r.has('sunder'), 'Rootfall cuts off the bypassed Sunder Rock');
  const r2 = sup({ hold: ['cinder', 'wren', 'sunder', 'rootfall'] });
  assert.ok(!r2.has('brink'), 'Rootfall cuts off the bypassed Brink');
  const rg = sup({ hold: ['cinder', 'brink', 'rootfall', 'gate'] });
  for (const id of ['narrows', 'pale', 'tallow']) assert.ok(!rg.has(id), `Rootfall and Marrow Gate cut off ${id}`);
  const war = stateWith({ hold: ['tallow', 'glass', 'chime'] });
  war.accord.stance = 'war';
  const c = supplied(war);
  assert.ok(!c.has('shoal'), 'Chime Deep cuts off Lantern Shoal');
  assert.ok(c.has('glass'), 'Glass Verge is yours and supplied through Tallow Drift');
  const g = stateWith({ hold: ['tallow', 'chime'] });
  g.accord.stance = 'war';
  assert.ok(!supplied(g).has('glass'), 'Chime Deep cuts off Glass Verge');
  // Rootfall, Marrow Gate and Deepbriar can never be cut off while the Thornkin hold them
  for (let mask = 0; mask < 1 << 9; mask++) {
    const hold = ['tallow', 'cinder', 'pale', 'wren', 'sunder', 'brink', 'narrows', 'rootfall', 'gate'].filter((_, i) => mask & (1 << i));
    const sp = sup({ hold });
    for (const id of ['rootfall', 'gate', 'deepbriar']) if (!hold.includes(id)) assert.ok(sp.has(id), `${id} supplied with ${hold}`);
  }
  // against you
  const north = stateWith({ hold: ['brink', 'rootfall'], lost: ['cinder'] });
  assert.ok(!supplied(north).has('brink') && !supplied(north).has('rootfall'), 'losing Cinder Step strands Brink and Rootfall');
  const centre = stateWith({ hold: ['narrows', 'gate'], lost: ['pale'] });
  assert.ok(!supplied(centre).has('narrows') && !supplied(centre).has('gate'), 'losing Pale Ford strands The Narrows and Marrow Gate');
  // Wren Hold while independent: neither supplied nor cut off, and it blocks every search
  const w = sup({ hold: ['cinder', 'sunder'] });
  assert.ok(!w.has('wren'));
  assert.ok(!w.has('sunder'), 'Sunder Rock is not supplied through an independent Wren Hold');
  assert.equal(mapIntel(stateWith({})).wren.cut, false);
  // under the Pact your search passes through Accord systems, which do not become yours
  const p = stateWith({ hold: ['narrows'] });
  p.accord.stance = 'pact';
  p.sys.tallow.owner = 'L';
  assert.ok(supplied(p).has('narrows'), 'The Narrows supplied through Tallow Drift and Glass Verge');
  assert.equal(p.sys.glass.owner, 'L');
});

test('legal operations: assault, relieve, defend, fortify, stand by (4.2)', () => {
  const s = stateWith({ hold: ['cinder', 'tallow'], turn: 3 });
  s.pending.strikes = [{ power: 'T', src: 'pale', tgt: 'tallow', S: 1 }];
  const ops = legalOps(s);
  const ids = ops.map((o) => `${o.op}:${o.sys || ''}`);
  assert.deepEqual(ids, ['assault:pale', 'relieve:wren', 'assault:brink', 'assault:glass', 'defend:tallow', 'fortify:tallow', 'fortify:cinder', 'standby:']);
  assert.equal(ops.find((o) => o.sys === 'glass').war, true, 'assaulting a Neutral Accord starts the war');
  assert.equal(ops.find((o) => o.op === 'relieve').favour, true);
  assert.ok(!ops.some((o) => o.sys === 'anchor'), 'Anchor is neither fortified nor attacked');
  // cut-off systems of yours: no fortify, no support
  const cut = stateWith({ hold: ['brink'], lost: [] });
  assert.ok(!legalOps(cut).some((o) => o.op === 'fortify'), 'a cut-off system cannot be fortified');
  assert.ok(!legalOps(cut).some((o) => o.sys === 'rootfall'), 'a cut-off system launches no assault');
  // Fortify: +2, at most 3
  let f = launch(stateWith({ hold: ['cinder'] }), { op: 'fortify', sys: 'cinder' }).state;
  assert.equal(f.sys.cinder.gar, 3);
  assert.equal(f.phase, 'enemy');
  assert.throws(() => launch(f, { op: 'standby' }), /one operation per turn/);
  f = enemyPhase(f).state;
  assert.ok(!legalOps(f).some((o) => o.op === 'fortify' && o.sys === 'cinder'), 'Garrison 3 cannot be fortified');
  assert.ok(!isLegal(f, { op: 'assault', sys: 'narrows' }));
  assert.ok(!isLegal(f, { op: 'assault', sys: 'pale', reserve: true, relief: true }), 'relief only when offered');
});

test('a legal battle always exists, and Anchor is never struck (random campaigns)', () => {
  let phases = 0;
  for (let seed = 1; seed <= 40; seed++) {
    randomCampaign(seed, 30, {
      ops: (s, ops) => assert.ok(ops.some((o) => o.op === 'assault' || o.op === 'relieve'), `seed ${seed} turn ${s.turn}: a battle to fight`),
      phase: (before, after, events) => {
        phases++;
        assert.ok(!after.pending.strikes.some((k) => k.tgt === 'anchor'), 'Anchor is never a strike target');
        assert.equal(after.sys.anchor.owner, 'P');
        for (const id of SYSTEM_IDS) assert.ok(after.sys[id].gar >= 0 && after.sys[id].gar <= 3, 'Garrison 0..3');
        assert.ok(after.reserves >= 0 && after.reserves <= 2, 'Reserves 0..2');
        assert.ok(after.favour >= 0 && after.favour <= 3, 'favour 0..3');
        assert.ok(after.bloom.level >= before.bloom.level && after.bloom.level <= 3, 'the Bloom never falls');
        if (before.gather !== null) assert.ok(after.gather >= before.gather && after.gather <= 3, 'the Gathering never falls, at most 3');
        assert.ok(after.pending.strikes.filter((k) => k.power === 'T').length <= 1, 'at most one Thornkin strike pending');
        for (const k of after.pending.strikes) assert.ok(k.S >= 1 && k.S <= 3);
        // nothing changes owner by itself: only a strike that falls, or Wren Hold at its deadline
        const sup = supplied(before);
        for (const id of SYSTEM_IDS) {
          if (before.sys[id].owner === after.sys[id].owner) continue;
          const fell = events.some((e) => e.k === 'strike' && e.outcome === 'fallen' && e.tgt === id);
          assert.ok(fell || (id === 'wren' && events.some((e) => e.k === 'wrenFallen')), `${id} changed owner by itself`);
          assert.ok(before.sys[id].owner === 'P' || id === 'wren', 'only your systems are taken in the enemy phase');
          if (before.sys[id].owner !== 'P') assert.ok(!sup.has(id));
        }
        const steps = events.map((e) => e.step);
        assert.deepEqual(steps, [...steps].sort((a, b) => a - b), 'the order of 4.11');
      },
    });
  }
  assert.ok(phases > 500);
});

// ---------------------------------------------------------------- strikes (4.9)

test('strikes: announced on even turns from turn 2, Anchor never, nothing in reach means no strike', () => {
  let s = { ...start(), phase: 'enemy', battle: { op: 'standby', sys: null, started: true } };
  s = enemyPhase(s).state; // end of turn 1: no announcement
  assert.equal(s.pending.strikes.length, 0);
  s = enemyPhase({ ...s, phase: 'enemy' }).state; // end of turn 2: only Anchor is yours
  assert.equal(s.pending.strikes.length, 0, 'Anchor is never struck');
  const t = stateWith({ hold: ['cinder'], turn: 2 });
  const e = enemyPhase(t);
  assert.deepEqual(e.state.pending.strikes, [{ power: 'T', src: 'brink', tgt: 'cinder', S: 1 }], 'source: the strongest supplied neighbour');
  assert.deepEqual(e.events.filter((x) => x.k === 'announce').map((x) => x.outcome), ['hold']);
});

test('strike target: relief strike first, then the lowest Garrison, then table order; source by strength', () => {
  // equal: table order
  let s = stateWith({ hold: ['cinder', 'tallow'], turn: 2 });
  assert.equal(thornStrikeTarget(s).tgt, 'tallow');
  // lowest Garrison first
  s.sys.tallow.gar = 2;
  assert.equal(thornStrikeTarget(s).tgt, 'cinder');
  // a system whose fall would put cut-off Thornkin systems back in supply comes first
  s = stateWith({ hold: ['cinder', 'brink', 'rootfall'], turn: 2 });
  s.sys.cinder.gar = 0;
  s.sys.rootfall.gar = 3;
  assert.ok(!supplied(s).has('sunder'));
  const k = thornStrikeTarget(s);
  assert.equal(k.tgt, 'rootfall', 'Rootfall corks Sunder Rock: the relief strike aims at it');
  assert.equal(k.src, 'deepbriar', 'the strongest supplied neighbour (Deepbriar over Marrow Gate)');
  // strength 1 + Bloom, at most 3
  s.bloom.level = 3;
  assert.equal(thornStrikeTarget(s).S, 3);
});

test('strike resolution: held (Garrison -1), fallen (an Organised Camp), cancelled', () => {
  const base = stateWith({ hold: ['cinder', 'tallow'], turn: 3 });
  base.phase = 'enemy';
  base.battle = { op: 'standby', sys: null, started: true };
  // held
  let s = JSON.parse(JSON.stringify(base));
  s.pending.strikes = [{ power: 'T', src: 'pale', tgt: 'tallow', S: 1 }];
  let e = enemyPhase(s);
  assert.equal(e.state.sys.tallow.gar, 0);
  assert.equal(e.events.find((x) => x.k === 'strike').outcome, 'held');
  // fallen: a Camp under an Organised commander of the striker, Garrison doctrine
  s = JSON.parse(JSON.stringify(base));
  s.pending.strikes = [{ power: 'T', src: 'pale', tgt: 'tallow', S: 2 }];
  e = enemyPhase(s);
  assert.deepEqual(e.state.sys.tallow, { owner: 'T', F: 1, cmd: 1, doc: 'garrison', gar: 0 });
  assert.equal(e.events.find((x) => x.k === 'strike').outcome, 'fallen');
  // the site comes back with the system: the lost system is an ordinary assault again
  assert.ok(legalOps(e.state).some((o) => o.op === 'assault' && o.sys === 'tallow'));
  // an Accord strike takes a system as an Accord Camp
  s = JSON.parse(JSON.stringify(base));
  s.accord.stance = 'war';
  s.pending.strikes = [{ power: 'L', src: 'glass', tgt: 'tallow', S: 2 }];
  assert.equal(enemyPhase(s).state.sys.tallow.owner, 'L');
  // cancelled: the source is no longer the striker's, or it is cut off
  s = JSON.parse(JSON.stringify(base));
  s.sys.pale.owner = 'P';
  s.pending.strikes = [{ power: 'T', src: 'pale', tgt: 'tallow', S: 3 }];
  e = enemyPhase(s);
  assert.equal(e.events.find((x) => x.k === 'strike').outcome, 'cancelled');
  assert.equal(e.state.sys.tallow.owner, 'P');
  s = stateWith({ hold: ['pale', 'cinder'], turn: 3 });
  Object.assign(s, { phase: 'enemy', battle: { op: 'standby', sys: null, started: true } });
  s.pending.strikes = [{ power: 'T', src: 'tallow', tgt: 'pale', S: 3 }];
  assert.ok(!supplied(s).has('tallow'));
  assert.equal(enemyPhase(s).events.find((x) => x.k === 'strike').outcome, 'cancelled', 'a cut-off source launches nothing');
});

test('posting a Reserve updates the outcome; Garrison 3 always holds', () => {
  let s = stateWith({ hold: ['cinder'], turn: 3, reserves: 2 });
  const k = { power: 'T', src: 'brink', tgt: 'cinder', S: 2 };
  s.pending.strikes = [k];
  assert.equal(strikeOutcome(s, k), 'fall');
  s = applyFree(s, { a: 'post', sys: 'cinder' }).state;
  assert.equal(strikeOutcome(s, k), 'hold');
  assert.equal(s.reserves, 1);
  s = applyFree(s, { a: 'post', sys: 'cinder' }).state;
  assert.equal(s.sys.cinder.gar, 3);
  assert.throws(() => applyFree({ ...s, reserves: 1 }, { a: 'post', sys: 'cinder' }), /cannot post/, 'at most 3');
  assert.throws(() => applyFree(s, { a: 'post', sys: 'anchor' }), /cannot post/, 'never on Anchor');
});

test('free actions come before the operation: no Reserve posted, Pact signed or Assist switched after Begin (4.2)', () => {
  // a strike on Cinder Reach would fall; the player pre-empts it by assaulting its source and loses
  let s = stateWith({ hold: ['tallow', 'cinder'], turn: 5, reserves: 1 });
  const k = { power: 'T', src: 'brink', tgt: 'cinder', S: 2 };
  s.pending.strikes = [k];
  assert.equal(strikeOutcome(s, k), 'fall');
  for (const phase of ['report', 'orders', 'briefing']) assert.ok(canPost({ ...s, phase }, 'cinder'), phase);
  const launched = launch(s, { op: 'assault', sys: 'brink' });
  assert.equal(canPost(launched.state, 'cinder'), false, 'not during the battle');
  assert.throws(() => applyFree(launched.state, { a: 'post', sys: 'cinder' }), /cannot post/);
  const lost = applyResult(launched.state, LOSS).state;
  assert.equal(lost.phase, 'debrief');
  assert.equal(canPost(lost, 'cinder'), false, 'a lost pre-emptive assault is not hedged after the fact');
  assert.throws(() => applyFree(lost, { a: 'post', sys: 'cinder' }), /cannot post/);
  assert.equal(enemyPhase(lost).events.find((x) => x.k === 'strike').outcome, 'fallen');
  // after a Fortify or Stand by (phase 'enemy') neither
  assert.equal(canPost(launch(s, { op: 'standby' }).state, 'cinder'), false);
  // the Pact: offered and otherwise signable, but not once the operation has begun
  const offer = { ...s, accord: { ...s.accord, stance: 'neutral', offer: 'open' } };
  assert.equal(pactBlocked(offer), null);
  assert.equal(pactBlocked({ ...offer, phase: 'battle' }), 'phase');
  assert.equal(pactBlocked({ ...offer, phase: 'debrief' }), 'phase');
});

test('the Pact cannot cede Tallow Drift in the middle of its defence (4.13: Tallow is the price, not a Thornkin camp)', () => {
  let s = stateWith({ hold: ['tallow', 'cinder'], turn: 7 });
  s.accord.offer = 'open';
  s.pending.strikes = [{ power: 'T', src: 'pale', tgt: 'tallow', S: 2 }];
  assert.equal(pactBlocked(s), null, 'signable in the orders');
  const def = launch(s, opAt(s, 'tallow', 'defend')).state;
  assert.equal(def.phase, 'battle');
  assert.equal(pactBlocked(def), 'phase');
  assert.throws(() => applyFree(def, { a: 'sign' }), /cannot sign the Pact: phase/);
  const lost = applyResult(def, LOSS);
  assert.equal(lost.state.sys.tallow.owner, 'T', 'a lost defence still loses the system');
  assert.equal(pactBlocked(lost.state), 'tallow');
  assert.throws(() => applyFree(lost.state, { a: 'sign' }), /cannot sign/);
  // belt and braces: a defence whose system is no longer yours (a hand-edited or old save) changes no owner
  const ceded = JSON.parse(JSON.stringify(def));
  ceded.accord.stance = 'pact';
  ceded.sys.tallow = { owner: 'L', F: SYSTEMS.tallow.F, cmd: SYSTEMS.tallow.cmd, doc: 'enclave', gar: 0 };
  const l = applyResult(ceded, LOSS);
  assert.equal(l.state.sys.tallow.owner, 'L');
  assert.ok(!l.events.some((e) => e.k === 'lost'));
  const w = applyResult(ceded, WIN);
  assert.equal(w.state.sys.tallow.owner, 'L');
  assert.ok(!w.events.some((e) => e.k === 'held'));
  assert.equal(w.state.pending.skipNext, false, 'no skipped strike for holding a system that is not yours');
});

test('a restarted battle rebuilds the setup it launched with: nothing can change it mid-battle (4.15 / 5.6)', () => {
  let s = stateWith({ hold: ['tallow', 'cinder'], turn: 5, reserves: 2 });
  s.pending.strikes = [{ power: 'T', src: 'brink', tgt: 'tallow', S: 2 }];
  const L = launch(s, opAt(s, 'tallow', 'defend'));
  assert.equal(L.state.phase, 'battle');
  assert.throws(() => applyFree(L.state, { a: 'post', sys: 'tallow' }), /cannot post/);
  assert.throws(() => applyFree(L.state, { a: 'level', level: 'easy' }), /during a battle/);
  assert.deepEqual(currentBattle(L.state).setup, L.setup);
  // the difficulty is a between-battles setting: in the orders it is taken at launch, and the record keeps the lowest
  assert.equal(L.state.record.lowest, s.level);
  const easy = applyFree(s, { a: 'level', level: 'easy' }).state;
  const A = launch(easy, opAt(easy, 'tallow', 'defend'));
  assert.equal(A.state.record.lowest, 'easy');
  assert.equal(A.setup.scenario.seats[0].ore, L.setup.scenario.seats[0].ore + 200);
  const back = applyFree(applyResult(A.state, WIN).state, { a: 'level', level: 'hard' }).state;
  assert.equal(back.level, 'hard', 'changed in the debrief');
  assert.equal(back.record.lowest, 'easy', 'the record keeps the lowest level used');
  assert.throws(() => applyFree(s, { a: 'level', level: 'nightmare' }), /unknown difficulty/);
});

test('a defence won in person keeps the Garrison and skips the next announcement; a lost one gives the system up', () => {
  let s = stateWith({ hold: ['cinder', 'tallow'], turn: 3 });
  s.pending.strikes = [{ power: 'T', src: 'pale', tgt: 'tallow', S: 2 }];
  s.sys.tallow.gar = 0;
  const won = applyResult(launch(s, opAt(s, 'tallow', 'defend')).state, WIN).state;
  assert.equal(won.pending.skipNext, 'tallow');
  let e = enemyPhase(won);
  assert.equal(e.events.find((x) => x.k === 'strike').outcome, 'beaten');
  assert.equal(e.state.sys.tallow.owner, 'P');
  assert.equal(e.state.sys.tallow.gar, 0, 'keeps its Garrison');
  s = e.state;
  e = enemyPhase({ ...s, phase: 'enemy', battle: { op: 'standby', sys: null, started: true } }); // end of turn 4
  assert.deepEqual(e.events.filter((x) => x.step === 4 && x.k !== 'relief').map((x) => x.k), ['skipped']);
  assert.equal(e.state.pending.strikes.length, 0);
  assert.equal(e.state.pending.skipNext, false);
  s = e.state;
  e = enemyPhase({ ...s, phase: 'enemy', battle: { op: 'standby', sys: null, started: true } }); // turn 5: odd
  e = enemyPhase({ ...e.state, phase: 'enemy', battle: { op: 'standby', sys: null, started: true } }); // turn 6
  assert.equal(e.state.pending.strikes.length, 1, 'the next strike four turns after the defended one');
  // lost
  s = stateWith({ hold: ['cinder', 'tallow'], turn: 3 });
  s.pending.strikes = [{ power: 'T', src: 'pale', tgt: 'tallow', S: 2 }];
  const lost = applyResult(launch(s, opAt(s, 'tallow', 'defend')).state, LOSS).state;
  assert.deepEqual(lost.sys.tallow, { owner: 'T', F: 1, cmd: 1, doc: 'garrison', gar: 0 });
  assert.equal(enemyPhase(lost).events.find((x) => x.k === 'strike').outcome, 'lost');
});

test('Accord strikes (Should list): every third turn of the war, lowest Garrison next to a supplied Accord system', () => {
  const s = stateWith({ hold: ['tallow', 'pale', 'narrows'], turn: 5 });
  s.accord = { ...s.accord, stance: 'war', since: 2, offer: 'closed' };
  s.sys.tallow.gar = 2;
  s.sys.pale.gar = 0;
  assert.deepEqual(accordStrikeTarget(s), { power: 'L', src: 'glass', tgt: 'narrows', S: 2 }, 'Pale Ford does not touch the Accord');
  s.phase = 'enemy';
  s.battle = { op: 'standby', sys: null, started: true };
  const e = enemyPhase(s);
  assert.ok(e.events.some((x) => x.k === 'announce' && x.power === 'L' && x.tgt === 'narrows'));
  // a system that already has a strike pending is skipped
  const t = { ...JSON.parse(JSON.stringify(s)), pending: { strikes: [{ power: 'T', src: 'gate', tgt: 'narrows', S: 1 }], skipNext: false } };
  assert.equal(accordStrikeTarget(t).tgt, 'tallow');
  // not at Neutral
  const n = JSON.parse(JSON.stringify(s));
  n.accord.stance = 'neutral';
  assert.ok(!enemyPhase(n).events.some((x) => x.k === 'announce' && x.power === 'L'));
});

// ---------------------------------------------------------------- the enemy phase (4.11)

test('the enemy phase follows the order of 4.11 and is deterministic', () => {
  // turn 4: a battle won, a strike landing, the Bloom filling, the Gathering, and an announcement, all at once
  const s = stateWith({ hold: ['cinder', 'brink', 'tallow'], turn: 4 });
  s.bloom = { level: 0, pips: 3 };
  s.pending.strikes = [{ power: 'T', src: 'pale', tgt: 'tallow', S: 2 }];
  s.sys.tallow.gar = 0;
  s.gather = 0;
  s.flags.rootfall = 2; // (a fixture: the Gathering already running)
  s.sys.rootfall.owner = 'T';
  const fought = applyResult(launch(s, opAt(s, 'wren', 'relieve')).state, WIN).state;
  const a = enemyPhase(fought);
  const b = enemyPhase(JSON.parse(JSON.stringify(fought)));
  assert.deepEqual(a, b, 'deterministic');
  const kinds = a.events.map((e) => `${e.step}:${e.k}`);
  assert.deepEqual(kinds.filter((k) => !k.endsWith(':cut') && !k.endsWith(':uncut')),
    ['1:result', '2:strike', '3:bloomLevel', '3:gather', '4:announce']);
  assert.equal(a.events.find((e) => e.k === 'strike').outcome, 'fallen');
  // clocks come before announcements: a strike announced at the end of turn 4 has the strength of Bloom 1
  assert.equal(a.state.bloom.level, 1);
  assert.equal(a.events.find((e) => e.k === 'announce').S, 2);
  assert.equal(a.state.turn, 5);
  assert.equal(a.state.phase, 'report');
  assert.equal(a.state.battle, null);
  // the phase refuses to run before the result is applied, or before the relay choice
  const l = launch(s, opAt(s, 'wren', 'relieve')).state;
  assert.throws(() => enemyPhase(l), /result/);
});

test('the Bloom gains a pip every turn: after a win, a defeat, a Withdraw, a Fortify and a Stand by', () => {
  let s = stateWith({ hold: ['cinder'] });
  const kinds = [
    (x) => applyResult(launch(x, opAt(x, 'tallow')).state, WIN).state,
    (x) => applyResult(launch(x, opAt(x, 'pale')).state, LOSS).state,
    (x) => applyResult(launch(x, opAt(x, 'pale')).state, { won: false, ticks: 600, withdrawn: true }).state,
    (x) => launch(x, { op: 'fortify', sys: 'cinder' }).state,
    (x) => launch(x, { op: 'standby' }).state,
    (x) => launch(x, { op: 'standby' }).state,
    (x) => launch(x, { op: 'standby' }).state,
    (x) => launch(x, { op: 'standby' }).state,
  ];
  const seen = [];
  for (const k of kinds) {
    s = enemyPhase(k({ ...s, phase: 'orders', pending: { strikes: [], skipNext: false } })).state;
    seen.push(`${s.bloom.level}.${s.bloom.pips}`);
  }
  assert.deepEqual(seen, ['0.1', '0.2', '0.3', '1.0', '1.1', '1.2', '1.3', '2.0']);
  // levels on the full clock: 1 from turn 5, 2 from turn 9, 3 from turn 13, and never above 3
  let t = start();
  const level = {};
  for (let turn = 1; turn <= 20; turn++) {
    level[t.turn] = t.bloom.level;
    t = enemyPhase({ ...t, phase: 'enemy', battle: { op: 'standby', sys: null, started: true }, pending: { strikes: [], skipNext: false } }).state;
  }
  assert.deepEqual([level[4], level[5], level[8], level[9], level[12], level[13], level[20]], [0, 1, 1, 2, 2, 3, 3]);
});

test('the Bloom at Rootfall: stopped when the relay is shut, half rate when restored, full rate again if lost', () => {
  const s = stateWith({ hold: ['cinder', 'brink'], turn: 3 });
  const won = applyResult(launch(s, opAt(s, 'rootfall')).state, WIN);
  assert.ok(won.beats.includes('relay') && won.beats.indexOf('relay') < won.beats.indexOf('act3'), 'relay before act3');
  assert.throws(() => enemyPhase(won.state), /relay/);
  const run = (choice, turns) => {
    let x = applyFree(won.state, { a: 'relay', choice }).state;
    const pips = [];
    for (let i = 0; i < turns; i++) {
      const e = enemyPhase({ ...x, phase: 'enemy', battle: x.battle && x.battle.result ? x.battle : { op: 'standby', sys: null, started: true }, pending: { strikes: [], skipNext: false } });
      x = e.state;
      pips.push(x.bloom.pips);
    }
    return { x, pips };
  };
  assert.deepEqual(run('shut', 4).pips, [0, 0, 0, 0], 'shut: stopped');
  assert.deepEqual(run('restored', 4).pips, [0, 1, 1, 2], 'restored: a pip only at the end of even turns (3 odd, 4, 5, 6)');
  const lostRoot = applyFree(won.state, { a: 'relay', choice: 'shut' }).state;
  let x = enemyPhase(lostRoot).state;
  x.sys.rootfall = { owner: 'T', F: 1, cmd: 1, doc: 'garrison', gar: 0 };
  x = enemyPhase({ ...x, phase: 'enemy', battle: { op: 'standby', sys: null, started: true }, pending: { strikes: [], skipNext: false } }).state;
  assert.equal(x.bloom.pips, 1, 'full rate again once Rootfall is lost');
});

test('the Gathering starts the turn after Rootfall is first taken and stops at 3', () => {
  const s = stateWith({ hold: ['cinder', 'brink'], turn: 3 });
  let x = applyResult(launch(s, opAt(s, 'rootfall')).state, WIN).state;
  assert.equal(x.gather, 0);
  x = applyFree(x, { a: 'relay', choice: 'shut' }).state;
  x = enemyPhase(x).state; // end of turn 3, the capture turn: no growth
  assert.equal(x.gather, 0);
  const counts = [];
  for (let i = 0; i < 5; i++) {
    x = enemyPhase({ ...x, phase: 'enemy', battle: { op: 'standby', sys: null, started: true }, pending: { strikes: [], skipNext: false } }).state;
    counts.push(x.gather);
  }
  assert.deepEqual(counts, [1, 2, 3, 3, 3]);
  const card = buildBattle({ ...x, level: 'hard' }, { op: 'assault', sys: 'deepbriar' }).card;
  assert.equal(card.them.gather, 3);
  // Standard counts one turn's ore at Deepbriar, Easy nothing (4.18); the count itself is the same
  assert.equal(buildBattle({ ...x, level: 'standard' }, { op: 'assault', sys: 'deepbriar' }).card.them.gather, 1);
  assert.equal(buildBattle({ ...x, level: 'easy' }, { op: 'assault', sys: 'deepbriar' }).card.them.gather, 0);
  // retaking Rootfall does not restart it
  x.sys.rootfall.owner = 'T';
  const again = applyResult(launch({ ...x, phase: 'orders' }, opAt(x, 'rootfall')).state, WIN).state;
  assert.equal(again.gather, 3);
  assert.equal(again.flags.relayPending, false, 'the relay choice is made once');
});

test("Wren Hold's deadline: it falls at the end of turn 6 unless relieved", () => {
  let s = start();
  const events = [];
  for (let t = 1; t <= 6; t++) {
    const e = enemyPhase({ ...s, phase: 'enemy', battle: { op: 'standby', sys: null, started: true } });
    s = e.state;
    events.push(e.events.filter((x) => x.k === 'wrenFallen' || x.k === 'wrenLastTurn').map((x) => `${t}:${x.k}`));
  }
  assert.deepEqual(events.flat(), ['5:wrenLastTurn', '6:wrenFallen']);
  assert.deepEqual(s.sys.wren, { owner: 'T', F: 1, cmd: 1, doc: 'garrison', gar: 0 });
  assert.equal(s.flags.wren, 'fallen');
  // taken back later it gives no militia: the Holdout is gone for good
  const x = stateWith({ hold: ['cinder', 'wren'], turn: 8 });
  x.flags.wren = 'fallen';
  assert.equal(buildBattle(x, { op: 'assault', sys: 'brink' }).card.allies.length, 0);
  x.flags.wren = 'saved';
  assert.equal(buildBattle(x, { op: 'assault', sys: 'brink' }).card.allies.length, 1);
  // relieved: joins at Garrison 2 with Strand's Command Yard, 1 without; the first launch costs 1 favour
  const r = stateWith({ hold: ['cinder'], turn: 3 });
  const l = launch(r, opAt(r, 'wren', 'relieve'));
  assert.equal(l.state.favour, 1);
  assert.ok(l.events.some((e) => e.k === 'favour' && e.why === 'wren'));
  const lost = applyResult(l.state, LOSS).state;
  assert.equal(lost.sys.wren.owner, 'I', 'a lost relief: still besieged');
  const again = launch({ ...enemyPhase(lost).state, phase: 'orders' }, { op: 'relieve', sys: 'wren' }).state;
  assert.equal(again.favour, 1, 'the favour is paid once');
  const kept = applyResult(again, { won: true, ticks: 8000, keep: true });
  assert.equal(kept.state.sys.wren.gar, 2);
  assert.equal(kept.state.flags.wren, 'saved');
  assert.ok(kept.beats.includes('wren_saved'));
  assert.equal(applyResult(again, { won: true, ticks: 8000, keep: false }).state.sys.wren.gar, 1);
  // relieved on time it never falls
  let v = kept.state;
  for (let t = v.turn; t <= 8; t++) v = enemyPhase({ ...v, phase: 'enemy', battle: v.battle && v.battle.result ? v.battle : { op: 'standby', sys: null, started: true }, pending: { strikes: [], skipNext: false } }).state;
  assert.equal(v.sys.wren.owner, 'P');
});

// ---------------------------------------------------------------- the Accord (4.13) and the Board (4.12)

test('the Accord: Neutral blocks the lanes; the first assault means War, favour +1, and no Pact afterwards', () => {
  assert.ok(!supplied(stateWith({ hold: ['tallow', 'narrows'] })).has('narrows'), 'no supply through a Neutral Accord');
  const s = stateWith({ hold: ['tallow'], turn: 2 });
  const l = launch(s, opAt(s, 'glass'));
  assert.equal(l.state.accord.stance, 'war');
  assert.equal(l.state.accord.since, 2);
  assert.equal(l.state.accord.offer, 'closed');
  assert.equal(l.state.favour, 3);
  assert.ok(l.events.some((e) => e.k === 'beat' && e.id === 'war'));
  assert.deepEqual(currentBattle(l.state).setup, l.setup, 'a restart rebuilds the same battle after the war began');
  // war is permanent, even after a defeat; Accord systems are enemy systems now
  const lost = enemyPhase(applyResult(l.state, LOSS).state).state;
  assert.equal(lost.accord.stance, 'war');
  assert.ok(!legalOps(lost).find((o) => o.sys === 'glass').war);
  assert.equal(pactBlocked(lost), 'stance');
  // technology is kept for good
  const won = applyResult(l.state, WIN).state;
  assert.equal(won.tech.w, 1);
  won.sys.glass = { owner: 'L', F: 1, cmd: 1, doc: 'garrison', gar: 0 };
  assert.equal(won.tech.w, 1);
});

test('the Pact: offered after contact, needs Tallow Drift, cedes it, opens the corridor, closes at Act III', () => {
  let s = stateWith({ hold: ['tallow', 'cinder'], turn: 6 });
  assert.equal(pactBlocked(s), 'offer', 'no offer yet');
  s.accord.offer = 'open';
  const noTallow = stateWith({ hold: ['cinder'], turn: 6 });
  noTallow.accord.offer = 'open';
  assert.equal(pactBlocked(noTallow), 'tallow', 'Ilun wants the flux fields: take them first');
  const p = applyFree(s, { a: 'sign' });
  s = p.state;
  assert.equal(s.accord.stance, 'pact');
  assert.equal(s.sys.tallow.owner, 'L', 'Tallow Drift is ceded');
  assert.equal(s.favour, 1);
  assert.ok(p.events.some((e) => e.k === 'beat' && e.id === 'pact'));
  // the corridor: Thornkin systems next to Accord space become legal; Accord systems cannot be assaulted
  const targets = legalOps(s).filter((o) => o.op === 'assault').map((o) => o.sys);
  for (const id of ['pale', 'narrows', 'gate', 'deepbriar']) assert.ok(targets.includes(id), `${id} through the corridor`);
  for (const id of ['glass', 'chime', 'shoal']) assert.ok(!targets.includes(id), `${id} cannot be assaulted under the Pact`);
  assert.equal(buildBattle(s, { op: 'assault', sys: 'narrows' }).card.you.corridor, true);
  // the host: at Marrow Gate or Deepbriar, once per campaign, spent at launch
  const gate = legalOps(s).find((o) => o.sys === 'gate');
  assert.equal(gate.can.host, true);
  assert.equal(legalOps(s).find((o) => o.sys === 'narrows').can.host, false);
  const l = launch(s, { ...gate, host: true });
  assert.equal(l.state.accord.hostUsed, true);
  assert.equal(l.card.allies[0].kind, 'host', 'the setup is built before the host is spent');
  assert.equal(currentBattle(l.state).card.allies[0].kind, 'host', 'and rebuilt the same way');
  assert.deepEqual(currentBattle(l.state).setup, l.setup);
  const after = enemyPhase(applyResult(l.state, LOSS).state).state;
  assert.equal(legalOps(after).find((o) => o.sys === 'gate').can.host, false, 'once per campaign, spent win or lose');
  // the offer closes for good when Act III begins
  const c = stateWith({ hold: ['tallow', 'cinder', 'brink'], turn: 6 });
  c.accord.offer = 'open';
  const act3 = applyResult(launch(c, opAt(c, 'rootfall')).state, WIN).state;
  assert.equal(act3.flags.act, 3);
  assert.equal(act3.accord.offer, 'closed');
  assert.equal(pactBlocked(act3), 'offer');
});

test('Board favour and both dispatches (4.12)', () => {
  // obey: Brink first (Act II at favour 2: one company), War (+1), restore the relay (+1 and a Reserve), Act III at 3
  let s = stateWith({ hold: ['cinder', 'tallow'], turn: 3, reserves: 0 });
  let r = applyResult(launch(s, opAt(s, 'brink')).state, WIN);
  assert.ok(r.beats.includes('act2'));
  assert.deepEqual(r.events.find((e) => e.k === 'dispatch'), { k: 'dispatch', act: 2, n: 1, added: 1 });
  assert.equal(r.state.reserves, 1);
  s = { ...enemyPhase(r.state).state, phase: 'orders' };
  s = launch(s, opAt(s, 'glass')).state; // War: favour 3
  assert.equal(s.favour, 3);
  s = { ...enemyPhase(applyResult(s, LOSS).state).state, phase: 'orders' };
  r = applyResult(launch(s, opAt(s, 'rootfall')).state, WIN);
  assert.ok(!r.events.some((e) => e.k === 'dispatch'), 'the Act III dispatch waits for the relay choice');
  assert.equal(r.state.flags.dispatchPending, true);
  const restored = applyFree({ ...r.state, reserves: 0 }, { a: 'relay', choice: 'restored' });
  assert.deepEqual(restored.events.map((e) => e.k), ['favour', 'reserve', 'dispatch']);
  assert.equal(restored.state.favour, 3, 'favour is at most 3');
  assert.equal(restored.state.reserves, 2, 'the relay Reserve, then the dispatch, up to the cap of 2');
  assert.equal(restored.events.find((e) => e.k === 'dispatch').n, 2);
  // defy: relieve Wren Hold first (Act II at favour 1: nothing), shut the relay (Act III at favour 0)
  s = stateWith({ hold: ['cinder'], turn: 2 });
  s = launch(s, opAt(s, 'wren', 'relieve')).state;
  r = applyResult(s, WIN);
  assert.deepEqual(r.events.find((e) => e.k === 'dispatch'), { k: 'dispatch', act: 2, n: 0, added: 0 });
  assert.equal(r.state.flags.act, 2);
  s = { ...enemyPhase(r.state).state, phase: 'orders' };
  r = applyResult(launch(s, opAt(s, 'brink')).state, WIN);
  assert.ok(!r.events.some((e) => e.k === 'dispatch'), 'Act II is dispatched once');
  s = { ...enemyPhase(r.state).state, phase: 'orders' };
  r = applyResult(launch(s, opAt(s, 'rootfall')).state, WIN);
  const shut = applyFree(r.state, { a: 'relay', choice: 'shut' });
  assert.equal(shut.state.favour, 0);
  assert.deepEqual(shut.events.find((e) => e.k === 'dispatch'), { k: 'dispatch', act: 3, n: 0, added: 0 });
  assert.equal(shut.state.relay, 'shut');
  assert.throws(() => applyFree(shut.state, { a: 'relay', choice: 'restored' }), /no relay choice/);
  // the depot: one Reserve, once
  const d = stateWith({ hold: ['pale'], turn: 2, reserves: 0 });
  const dep = applyResult(launch(d, opAt(d, 'narrows')).state, WIN);
  assert.ok(dep.events.some((e) => e.k === 'reserve' && e.why === 'depot' && e.added === 1));
  assert.equal(dep.state.flags.depot, true);
});

test('defeats and relief: two fought defeats in a row; a Withdraw before 6:00 does not count', () => {
  let s = stateWith({ hold: [], turn: 1 });
  const fight = (x, result, op = {}) => {
    const y = applyResult(launch({ ...x, phase: 'orders' }, { ...opAt(x, 'pale'), ...op }).state, result).state;
    return enemyPhase(y).state;
  };
  s = fight(s, { won: false, ticks: 2000, withdrawn: true });
  assert.equal(s.record.streak, 0, 'an early Withdraw is not a fought defeat');
  assert.equal(s.record.defeats, 1, 'but it is a defeat');
  s = fight(s, { won: false, ticks: 7200 });
  s = fight(s, { won: false, ticks: 3000, withdrawn: true });
  assert.equal(s.record.streak, 1);
  assert.equal(reliefOffer(s), null);
  s = fight(s, { won: false, ticks: 1000, eliminated: true });
  assert.equal(s.record.streak, 2, 'elimination is a fought defeat at any time');
  assert.deepEqual(reliefOffer(s), { by: 'hale' });
  assert.equal(legalOps(s).find((o) => o.sys === 'pale').can.relief, true);
  const l = launch({ ...s, phase: 'orders' }, { ...opAt(s, 'pale'), relief: true });
  assert.equal(l.card.you.ore, 700, 'the Reserve kit without spending a Reserve');
  assert.equal(l.card.them.cmd, 0, "the enemy's Command one step down");
  assert.equal(l.state.reserves, s.reserves);
  assert.equal(l.state.record.reliefs, 1);
  assert.equal(l.state.record.streak, 0);
  // at favour 0 Varga offers it; a defeat gives nothing else
  assert.deepEqual(reliefOffer({ ...s, favour: 0 }), { by: 'varga' });
  assert.equal(s.sys.pale.owner, 'T');
  assert.deepEqual(s.sys.pale, start().sys.pale, 'the target keeps no damage');
});

test('briefing: nothing is spent until launch; a Reserve committed is spent win or lose', () => {
  const s = stateWith({ hold: ['tallow'], turn: 2 });
  const b = brief(s, { ...opAt(s, 'cinder'), reserve: true });
  assert.equal(b.state.phase, 'briefing');
  assert.equal(b.state.reserves, 1);
  assert.ok(b.setup && b.card);
  assert.equal(cancelBrief(b.state).state.battle, null);
  const l = launch(b.state);
  assert.equal(l.state.reserves, 0);
  assert.equal(l.state.battle.started, true);
  assert.deepEqual(l.setup, b.setup, 'the briefing and the battle are the same build');
  assert.equal(applyResult(l.state, LOSS).state.reserves, 0);
});

// ---------------------------------------------------------------- the end (2.6, 2.7, 4.17)

test('the finale: decision, endings, medal and epilogue', () => {
  const line = ['tallow', 'cinder', 'wren', 'brink', 'sunder', { op: 'rootfall', relay: 'shut' }, 'gate', 'deepbriar'];
  const { state, turns } = playLine(line);
  assert.equal(state.phase, 'decision');
  assert.ok(turns.at(-1).res.beats.includes('throat'));
  assert.deepEqual(endings(state), ['well', 'watch']);
  assert.throws(() => applyFree(state, { a: 'decide', ending: 'closing' }), /not available/);
  assert.throws(() => enemyPhase(state), /decision/);
  const done = applyFree(state, { a: 'decide', ending: 'watch' }).state;
  assert.equal(done.phase, 'done');
  assert.equal(done.flags.ending, 'watch');
  assert.deepEqual(medal(done), { medal: 'gold', turns: 8, battles: 8, defeats: 0, reliefs: 0, restarts: 0, favour: done.favour, level: done.level, hard: done.level === 'hard' });
  assert.deepEqual(epilogue(done), { ending: 'watch', panel3: 'saved', panel4: 'neutral', extra: null, hale: 'review' });
  // 4.18: Gold on Standard or Hard only; the lowest level used counts; Hard all the way has its own mark
  const rec = (lowest) => ({ ...done, record: { ...done.record, lowest } });
  assert.deepEqual([medal(rec('standard')).medal, medal(rec('standard')).hard], ['gold', false]);
  assert.deepEqual([medal(rec('hard')).medal, medal(rec('hard')).hard, medal(rec('hard')).level], ['gold', true, 'hard']);
  assert.equal(medal(rec('easy')).medal, 'silver', 'a battle on Easy rules out Gold');
  assert.equal(medal({ ...rec('hard'), record: { ...done.record, lowest: 'hard', finalTurn: 13 } }).medal, 'bronze');
  assert.equal(medal({ ...rec('hard'), record: { ...done.record, lowest: 'hard', finalTurn: 13 } }).hard, true, 'the Hard mark is not the medal');
  assert.equal(medal({ ...done, record: { ...done.record, finalTurn: 13 } }).medal, 'bronze');
});

// ---------------------------------------------------------------- scripted policies (4.2)

test('scripted policies that win every battle finish in the turn counts of 4.2', () => {
  // Free actions only: a Reserve is posted wherever it makes an announced strike hold (autoPost). No Fortify, no Defend.
  const lines = {
    'north rush': { line: ['cinder', 'brink', 'rootfall', 'deepbriar'], turns: 4 },
    'centre rush': { line: ['pale', 'narrows', 'gate', 'deepbriar'], turns: 4 },
    'balanced north': { line: ['tallow', 'cinder', 'wren', 'brink', 'sunder', 'rootfall', 'gate', 'deepbriar'], turns: 8 },
    // 4.2 lists Tallow Drift, Cinder Step, Wren Hold, Brink, Sunder Rock: in that order the strike of turn 4 takes
    // Tallow Drift before the Pact can be signed on turn 6 (see the next test). Brink before Wren Hold brings the
    // Act II company that holds it.
    'Pact north': { line: ['tallow', 'cinder', 'brink', 'wren', 'sunder', { op: 'rootfall', sign: true, relay: 'shut' }, { op: 'deepbriar', host: true }], turns: 7 },
    conqueror: { line: ['tallow', 'cinder', 'pale', 'wren', 'sunder', 'brink', 'narrows', 'glass', 'rootfall', 'gate', 'chime', 'shoal', 'deepbriar'], turns: 13 },
  };
  for (const [name, { line, turns }] of Object.entries(lines)) {
    for (const seed of [1, 99, -5]) {
      const { state } = playLine(line, seed);
      assert.equal(state.phase, 'decision', `${name}: the finale is won`);
      assert.equal(state.record.finalTurn, turns, `${name}: ${turns} turns`);
      assert.equal(state.record.battles, turns, `${name}: ${turns + 1} battles with the tutorial`);
    }
  }
  const pact = playLine(lines['Pact north'].line).state;
  assert.equal(pact.accord.stance, 'pact');
  assert.deepEqual(endings(pact), ['well', 'watch', 'closing']);
  const conq = playLine(lines.conqueror.line).state;
  assert.equal(SYSTEM_IDS.filter((id) => conq.sys[id].owner === 'P').length, 14, 'every system is yours');
  assert.deepEqual(conq.tech, { w: 1, a: 1 });
});

test('the Pact north in the order of 4.2 loses Tallow Drift on turn 5 unless a turn goes to it', () => {
  const order = ['tallow', 'cinder', 'wren', 'brink', 'sunder'];
  const { state } = playLine(order);
  assert.equal(state.sys.tallow.owner, 'T', 'the strike of turn 4 (strength 2) takes Tallow Drift');
  assert.equal(pactBlocked({ ...state, accord: { ...state.accord, offer: 'open' } }), 'tallow');
  // defending it in person costs the turn of Sunder Rock: the line is then 7 turns without Sunder Rock
  const line = ['tallow', 'cinder', 'wren', 'brink', { op: { op: 'defend', sys: 'tallow' } }, { op: 'rootfall', sign: true }, { op: 'deepbriar', host: true }];
  const d = playLine(line).state;
  assert.equal(d.phase, 'decision');
  assert.equal(d.record.finalTurn, 7);
  assert.equal(d.accord.stance, 'pact');
});

test('random campaigns are deterministic and stay plain JSON', () => {
  for (const seed of [3, 17, -40]) {
    const a = randomCampaign(seed, 25, {});
    const b = randomCampaign(seed, 25, {});
    assert.deepEqual(a, b);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  }
});

test('the map intel of 3.4: exact strength next to you, a range two lanes away, nothing farther', () => {
  const s = { ...start(), level: 'hard' };
  const m = mapIntel(s);
  assert.equal(m.tallow.dist, 1);
  assert.equal(m.tallow.strength, enemyStrength(s, 'tallow'));
  assert.equal(m.narrows.dist, 2);
  assert.deepEqual(m.narrows.range, [2500, 3000]);
  assert.equal(mapIntel(start()).narrows.range[0] < 2500, true, 'Standard: the same map, weaker');
  assert.equal(m.deepbriar.strength, undefined);
  assert.equal(m.deepbriar.range, undefined);
  assert.deepEqual(m.anchor.legal, []);
  assert.deepEqual(m.pale.legal, ['assault']);
  for (const id of NEIGHBOURS.anchor) assert.equal(m[id].dist, 1);
  assert.deepEqual(header(s), { turn: 1, act: 1 });
});

test('the situation report is made once per turn: a second call returns the same report', () => {
  let s = start();
  s = enemyPhase({ ...s, phase: 'enemy', battle: { op: 'standby', sys: null, started: true } }).state;
  const a = reportFor(s, []);
  assert.equal(a.beat, 'wren_call');
  const b = reportFor(a.state, []);
  assert.equal(b.beat, 'wren_call');
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(a.state.report, { turn: 2, beat: 'wren_call', status: [], more: [] });
});
