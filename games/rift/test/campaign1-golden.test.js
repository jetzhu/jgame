// Chapter 1 golden test (docs/CHAPTER2.md 11.5, written first in step C0): Chapter 2 is built beside Chapter 1, which
// must not change at all. Chapter 1's five scripted policies (scripts/campaignsim.mjs POLICIES) are played over two
// seeds each with FORCED battle results (no simulated battle: far too slow for CI), through the same pure helpers the
// browser controller uses (src/client/campaign-flow.js), and every step is compared with the committed fixture
// test/fixtures/campaign1-golden.json: the reports, target cards, game setups, debriefs, enemy-phase events, the save
// text as store.js writes it, the decision and epilogue, and the pure star-map helpers (header, mapIntel, laneStyles,
// displayState). Each value is kept as a digest of its JSON text, so a change of a key order counts too.
//
// After an intended Chapter 1 change (there should be none while Chapter 2 is built), rewrite the fixture with
//   GOLDEN_WRITE=1 node --test test/campaign1-golden.test.js
// and GOLDEN_DUMP=<dir> writes every compared value in full, to diff two trees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

// starmap.js imports client modules that touch `document` when used; a minimal stand-in is enough (starmap.test.js)
const noop = new Proxy(function () {}, { get: () => noop, apply: () => noop, set: () => true });
globalThis.document ??= {
  getElementById: () => ({ dataset: {}, classList: { toggle() {}, add() {}, remove() {} } }),
  createElement: () => ({ width: 0, height: 0, getContext: () => noop, toDataURL: () => 'data:,' }),
};
const SM = await import('../src/client/starmap.js');
const R = await import('../src/campaign/rules.js');
const F = await import('../src/client/campaign-flow.js');
const { createStore, memoryStorage, KEYS } = await import('../src/campaign/store.js');
const { POLICIES, policyTurn } = await import('../scripts/campaignsim.mjs');

const FIXTURE = new URL('./fixtures/campaign1-golden.json', import.meta.url);
const SEEDS = [1, 2];
const LEVELS = ['easy', 'standard', 'hard'];
const BATTLE_OPS = ['assault', 'relieve', 'defend'];

const digest = (v) => createHash('sha1').update(JSON.stringify(v === undefined ? null : v)).digest('hex').slice(0, 16);

/**
 * The forced result of the n-th battle of a run (n from 0): seed 1 wins every battle; seed 2 loses every third one
 * (a fought defeat, eliminated) and keeps the relieved hub only on even battles, so defeats, retakes and the keep
 * rule are covered too.
 */
function forced(seed, n) {
  if (seed === 2 && n % 3 === 2) return { won: false, ticks: 7000 + n * 20, eliminated: true, keep: false };
  return { won: true, ticks: 9000 + n * 40, eliminated: false, keep: seed === 1 || n % 2 === 0 };
}

/** One whole campaign: [[step label, digest]] (and the values themselves when `dump`). */
function play(policy, seed, dump) {
  const pol = POLICIES[policy];
  const level = LEVELS[(Object.keys(POLICIES).indexOf(policy) + seed) % LEVELS.length];
  const io = memoryStorage();
  const store = createStore(io);
  const out = [];
  const full = dump ? {} : null;
  const rec = (label, v) => { out.push([label, digest(v)]); if (full) full[label] = v; };
  // the save text exactly as store.js writes it
  const save = (label, s) => { store.save(s); rec(`${label}.save`, io.get(KEYS.campaign)); };

  let s = R.newCampaign(seed, { level });
  save('new', s);
  const t1 = F.afterTutorial(s, { skipped: seed === 2 });
  s = t1.state;
  rec('t1.report', t1.report);
  save('t1', s);
  let prev = [];
  let n = 0;
  for (let guard = 0; guard < 40 && s.turn <= 30; guard++) {
    const T = `T${s.turn}`;
    const rep = F.currentReport(s, prev);
    rec(`${T}.report`, rep.report);
    s = F.toOrders(rep.state);
    rec(`${T}.header`, R.header(s));
    rec(`${T}.intel`, R.mapIntel(s));
    rec(`${T}.lanes`, SM.laneStyles(s));
    rec(`${T}.display`, [0, 1, 2, Infinity].map((p) => SM.displayState(s, prev, p)));
    rec(`${T}.steps`, SM.enemySteps(s, prev));
    rec(`${T}.advisor`, SM.advisorLines(s, rep.report));
    rec(`${T}.legal`, R.legalOps(s));
    save(`${T}.orders`, s);
    const t = policyTurn(s, pol);
    s = t.state;
    rec(`${T}.op`, t.op);
    if (BATTLE_OPS.includes(t.op.op)) {
      const b = R.brief(s, t.op);
      s = b.state;
      rec(`${T}.card`, b.card);
      rec(`${T}.briefing`, F.briefingView(s, s.battle, b.card));
      save(`${T}.briefing`, s);
      const r = F.begin(s, s.battle, 'Golden');
      s = r.state;
      rec(`${T}.setup`, r.setup);
      rec(`${T}.built`, r.built);
      rec(`${T}.launch`, r.events);
      save(`${T}.battle`, s);
      const res = forced(seed, n++);
      const a = F.afterBattle(s, res, { seed: r.setup.seed, recap: [['penn', 'Golden.']] });
      s = a.state;
      rec(`${T}.debrief`, a.view);
      rec(`${T}.result`, a.events);
      save(`${T}.debrief`, s);
      if (s.flags.relayPending) {
        const c = R.applyFree(s, { a: 'relay', choice: pol.relay });
        s = c.state;
        rec(`${T}.relay`, c.events);
      }
    } else {
      const r = F.begin(s, t.op);
      s = r.state;
      rec(`${T}.free`, r.events);
    }
    if (s.phase === 'decision') {
      rec('decision', F.decisionView(s));
      const ends = R.endings(s);
      const d = R.applyFree(s, { a: 'decide', ending: ends.includes('closing') ? 'closing' : ends.includes('watch') ? 'watch' : 'well' });
      s = d.state;
      rec('decide', d.events);
      rec('epilogue', F.epilogueView(s));
      rec('medal', R.medal(s));
      save('done', s);
      break;
    }
    const nt = F.nextTurn(s);
    s = nt.state;
    prev = nt.events;
    rec(`${T}.enemy`, nt.events);
    rec(`${T}.next`, nt.report);
    save(`${T}.next`, s);
  }
  rec('final', s);
  return { steps: out, full, finished: s.phase === 'done', turn: s.turn, ending: s.flags.ending, level };
}

function runAll(dump) {
  const runs = {};
  for (const p of Object.keys(POLICIES)) for (const seed of SEEDS) runs[`${p}/${seed}`] = play(p, seed, dump);
  return runs;
}

if (process.env.GOLDEN_WRITE) {
  const runs = runAll(false);
  const fx = {};
  for (const [k, r] of Object.entries(runs)) fx[k] = { level: r.level, finished: r.finished, turn: r.turn, ending: r.ending, steps: r.steps };
  writeFileSync(FIXTURE, `${JSON.stringify(fx, null, 0).replace(/\],\[/g, '],\n[')}\n`);
}

test('Chapter 1 is unchanged: five policies x two seeds with forced results match the committed fixture', () => {
  const fx = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  const dir = process.env.GOLDEN_DUMP;
  const runs = runAll(!!dir);
  assert.deepEqual(Object.keys(runs).sort(), Object.keys(fx).sort(), 'the same runs');
  for (const [k, r] of Object.entries(runs)) {
    if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(`${dir}/${k.replace('/', '-')}.json`, JSON.stringify(r.full, null, 1)); }
    const want = fx[k];
    assert.equal(r.level, want.level, `${k} level`);
    for (let i = 0; i < Math.max(r.steps.length, want.steps.length); i++) {
      const got = r.steps[i], exp = want.steps[i];
      assert.deepEqual(got, exp, `${k}: step ${i} differs (got ${got && got[0]}, fixture ${exp && exp[0]})`);
    }
    assert.equal(r.finished, want.finished, `${k} finished`);
    assert.equal(r.ending, want.ending, `${k} ending`);
  }
  // the fixture covers the decision of every policy that reaches it with forced wins, and some defeats
  assert.ok(Object.values(fx).filter((r) => r.finished).length >= 5, 'most runs reach the decision');
});
