// Helpers of scripts/campaignsim.mjs (docs/CAMPAIGN.md 9.1): the band of a measurement, the measured rows of section 6
// and 9.3, the targets of 9.2 and the scripted policies. No battle is simulated here (campaignsim is not part of CI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandOf, ROWS, TARGETS, POLICIES, routeOp, policyTurn, kitHash, STANDS, LEVEL_ROWS, LEVEL_TARGETS, LEVEL_DOC } from '../scripts/campaignsim.mjs';
import { AI_TUNE_KEYS } from '../src/sim/ai.js';
import { buildBattle, fixtureState } from '../src/campaign/setup.js';
import { newCampaign, finishTutorial, reportFor, isLegal, launch, applyResult, enemyPhase, applyFree } from '../src/campaign/rules.js';
import { SYSTEMS } from '../src/campaign/map.js';

test('bandOf: 5-6 of 6 Favourable, 3-4 Even, 1-2 Hard, 0 Desperate, scaled for other counts', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((w) => bandOf(w, 6)), [4, 3, 3, 2, 2, 1, 1]);
  assert.deepEqual([0, 1, 3, 4, 5, 6, 8].map((w) => bandOf(w, 8)), [4, 3, 3, 2, 2, 1, 1]);
  assert.equal(bandOf(0, 0), null);
});

test('every measured row builds its battle, ids are unique and every target names known rows', () => {
  const ids = new Set();
  for (const r of ROWS) {
    assert.ok(!ids.has(r.id), `duplicate row ${r.id}`);
    ids.add(r.id);
    const { card, setup } = buildBattle(fixtureState({ ...r.opts, seed: 3 }), r.op);
    assert.equal(card.sys, r.op.sys, r.id);
    assert.ok(card.threat.marks >= 1 && card.threat.marks <= 4, r.id);
    assert.ok(setup.players.length >= 2, r.id);
  }
  for (const t of TARGETS) for (const id of t.rows) assert.ok(ids.has(id), `${t.what}: row ${id}`);
});

test('rows and targets follow 9.3: retaking is measured at Bloom 1, the finale at the cap has a floor', () => {
  const row = (id) => ROWS.find((r) => r.id === id);
  // 4.9: a system cannot fall before the end of turn 5, so Bloom 1 is the retake that happens
  for (const id of ['6.16j', '6.16k', '6.16l', '6.16m', '6.16n']) {
    assert.deepEqual([row(id).op.sys, row(id).opts.bloom, row(id).opts.lost], ['cinder', 1, ['cinder']], id);
  }
  assert.equal(buildBattle(fixtureState({ ...row('6.16j').opts, seed: 1 }), row('6.16j').op).card.threat.marks, 4);
  const target = (id) => TARGETS.filter((t) => t.rows.length === 1 && t.rows[0] === id);
  for (const id of ['9.3e', '9.3f']) {
    const [t, ...rest] = target(id);
    assert.equal(rest.length, 0, id);
    assert.match(t.what, /at least 3 of 6/);
    assert.deepEqual([2.9, 3, 6].map((w) => t.ok(() => w)), [false, true, true], id);
  }
  const [alone] = target('6.16j');
  assert.deepEqual([[0, 4], [1, 4], [2, 4], [0, 3]].map(([w, m]) => alone.ok(() => w, () => m)), [true, true, false, false]);
  // every row says how many seeds its documented result has
  for (const r of ROWS) assert.ok([8, 16, 32].includes(r.doc.n) && r.doc.d <= r.doc.n && r.doc.p <= r.doc.n, r.id);
});

test('kitHash: the cache key of odds follows the kits of a battle and not its seed', () => {
  const N = ['cinder', 'tallow', 'brink', 'sunder', 'rootfall'];
  const kit = (opts, op, seed = 1) => kitHash(buildBattle(fixtureState({ ...opts, seed }), op).setup);
  const gate = { op: 'assault', sys: 'gate' };
  const one = kit({ hold: N, bloom: 1 }, gate);
  assert.match(one, /^[0-9a-f]{8}$/);
  assert.equal(kit({ hold: N, bloom: 1 }, gate, 99), one);
  const others = [
    kit({ hold: N, bloom: 2 }, gate), // the enemy's bank
    kit({ hold: N, bloom: 1 }, { ...gate, reserve: true }), // your units
    kit({ hold: [...N, 'pale', 'narrows'], bloom: 1 }, gate), // a second side
    kit({ hold: N, bloom: 1 }, { op: 'assault', sys: 'deepbriar' }), // another battle
  ];
  assert.equal(new Set([one, ...others]).size, others.length + 1);
});

test('levels (9.5): the casual stand-in is the full one slowed down, and every level row and target is real', () => {
  assert.deepEqual(STANDS.full, {});
  for (const k of Object.keys(STANDS.casual)) assert.ok(AI_TUNE_KEYS.includes(k), k);
  assert.ok(STANDS.casual.period > 10 && STANDS.casual.prodUp < 100 && STANDS.casual.workUp < 100 && STANDS.casual.retreat === false);
  const ids = new Set(ROWS.map((r) => r.id));
  for (const id of LEVEL_ROWS) assert.ok(ids.has(id), id);
  for (const lv of ['easy', 'standard']) {
    for (const t of LEVEL_TARGETS[lv]) for (const id of t.rows) assert.ok(LEVEL_ROWS.includes(id), `${lv}: ${id}`);
    assert.equal(new Set(LEVEL_TARGETS[lv].flatMap((t) => t.rows)).size, LEVEL_ROWS.length, `${lv}: a target for every row`);
  }
  // the level is part of a battle's kits, so a cached game of one level is never read for another
  const r = ROWS.find((x) => x.id === '6.15d');
  const h = ['easy', 'standard', 'hard'].map((level) => kitHash(buildBattle(fixtureState({ ...r.opts, level }), r.op).setup));
  assert.equal(new Set(h).size, 3);
});

test('policies: routes are real systems and the first turn takes the first route target', () => {
  const s = { ...reportFor(finishTutorial(newCampaign(5)).state, []).state, phase: 'orders' };
  for (const [name, pol] of Object.entries(POLICIES)) {
    for (const id of pol.route) assert.ok(SYSTEMS[id], `${name}: ${id}`);
    assert.equal(pol.route[pol.route.length - 1], 'deepbriar', name);
    const t = policyTurn(s, pol);
    assert.equal(t.op.sys, pol.route[0], name);
    assert.ok(isLegal(t.state, t.op), name);
  }
});

test('policy pact signs once the offer is open from its turn, and routes skip the ceded system', () => {
  let s = finishTutorial(newCampaign(7)).state;
  let prev = [];
  const pol = POLICIES.pact;
  const win = (st, op) => applyResult(launch(st, op).state, { won: true, ticks: 9000, keep: true }).state;
  let signed = null;
  for (let i = 0; i < 7; i++) {
    s = { ...reportFor(s, prev).state, phase: 'orders' };
    const t = policyTurn(s, pol);
    if (t.state.accord.stance === 'pact' && signed === null) signed = t.state.turn;
    s = ['assault', 'relieve', 'defend'].includes(t.op.op) ? win(t.state, t.op) : launch(t.state, t.op).state;
    if (s.flags.relayPending) s = applyFree(s, { a: 'relay', choice: pol.relay }).state;
    const e = enemyPhase(s);
    s = e.state;
    prev = e.events;
  }
  assert.ok(signed >= pol.signTurn, `signed on turn ${signed}`);
  assert.equal(s.sys.tallow.owner, 'L');
  const o = routeOp({ ...s, phase: 'orders' }, pol);
  assert.ok(!o || o.sys !== 'tallow');
});

test('levels (9.5): the recorded casual stand-in results cover every level row and meet the targets of 9.2', () => {
  // the figures of CAMPAIGN.md 9.5 (measured with odds --levels --level L --stand casual): change them only with a run
  for (const lv of ['easy', 'standard']) {
    const doc = LEVEL_DOC[lv];
    assert.deepEqual(Object.keys(doc).sort(), [...LEVEL_ROWS].sort(), lv);
    const best = (id) => (Math.max(doc[id].d, doc[id].p) * 6) / (doc[id].n || 8);
    for (const t of LEVEL_TARGETS[lv]) assert.ok(t.ok(best), `${lv}: ${t.what} (${t.rows.join(', ')})`);
  }
  // pinned rows: the finale is won about 5 of 6 on Easy and is a real fight on Standard (better profile, of 16)
  assert.deepEqual(LEVEL_DOC.easy['9.3d'], { d: 13, p: 15, n: 16 }); // measured again on 2026-12-22 (Easy: 7:00, two army structures)
  assert.deepEqual(LEVEL_DOC.standard['6.15d'], { d: 9, p: 8, n: 16 });
  assert.deepEqual(LEVEL_DOC.standard['9.3d'], { d: 6, p: 6, n: 16 });
});
