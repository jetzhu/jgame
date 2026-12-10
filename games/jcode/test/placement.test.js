// The warm-up planner and seeds, on a small made-up course (independent of the real content).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPlacement, ALWAYS, MAX_QUESTIONS } from '../src/engine/placement.js';
import { replay, applySeed, engineContext, seedValues, SEED_P, newState } from '../src/engine/mastery.js';
import { recommend } from '../src/engine/recommend.js';

// u1: a → b → c; u2: the four type skills + t.compare; u3: d → e → f; u4: g → h (h also needs c); u5: i, j
const KP = (id, needs = [], unit = 1) => ({ id, needs, khan: { unit }, challenges: [`${id}-1`, `${id}-2`, `${id}-3`] });
const units = [
  { id: 'u1', title: {}, kps: [KP('a'), KP('b', ['a']), KP('c', ['b'])] },
  { id: 'u2', title: {}, kps: [KP('types.quotes', ['a']), KP('types.plus_depends', ['types.quotes']), KP('io.input', ['types.quotes']), KP('types.convert', ['io.input']), KP('t.compare', ['types.convert'])] },
  { id: 'u3', title: {}, kps: [KP('d', ['a'], 2), KP('e', ['d'], 2), KP('f', ['e'], 2)] },
  { id: 'u4', title: {}, kps: [KP('g', ['f'], 3), KP('h', ['g', 'c'], 3)] },
  { id: 'u5', title: {}, kps: [KP('i', ['h'], 4), KP('j', ['i'], 4)] },
];
const challenges = {};
for (const u of units) for (const k of u.kps) k.challenges.forEach((id, n) => (challenges[id] = { id, kp: k.id, type: n === 2 ? 'write_program' : 'predict', difficulty: n + 1 }));
const content = { units, challenges, misconceptions: {} };

/** Run the warm-up with a kid who knows exactly the skills in `knows`. */
function simulate(knows, { stopAfter = Infinity } = {}) {
  const answers = [];
  for (let i = 0; i < 40; i++) {
    const p = planPlacement(content, answers, {}, { stop: answers.length >= stopAfter });
    if (!p.next) return { ...p, answers };
    answers.push({ kp: p.next.kp, challenge_id: p.next.challenge_id, correct: knows.has(p.next.kp) });
  }
  throw new Error('the warm-up did not end');
}

test('a kid who knows everything answers one question per unit (plus the type skills) and everything starts Familiar', () => {
  const all = new Set(units.flatMap((u) => u.kps.map((k) => k.id)));
  const r = simulate(all);
  const asked = r.answers.map((a) => a.kp);
  assert.deepEqual(asked, ['c', ...ALWAYS, 't.compare', 'f', 'h', 'j']);
  assert.ok(r.units.every((u) => u.status === 'known'));
  for (const kp of all) assert.ok(r.seeds[kp] >= SEED_P.inferred, kp);
  assert.equal(r.answers[0].challenge_id, 'c-2', 'a quick read-type question of middling difficulty first');
});

test('a kid who knows the basics but mixes up types: the type skills are found, later units are still checked', () => {
  const knows = new Set(['a', 'b', 'c', 'types.quotes', 'd', 'e', 'f', 'g', 'h']);
  const r = simulate(knows);
  assert.ok(r.answers.some((a) => a.kp === 'io.input' && !a.correct));
  assert.ok(r.answers.some((a) => a.kp === 'h' && a.correct), 'a types gap does not stop the warm-up');
  assert.equal(r.seeds['types.convert'], undefined, 'missed directly: the attempt itself is the evidence');
  assert.equal(r.seeds['t.compare'] ?? 0.2, 0.2, 'builds on a missed skill: not yet');
  assert.ok(r.seeds.g >= SEED_P.inferred);
  assert.ok(r.notYet.includes('t.compare'));
  assert.ok(r.answers.length <= MAX_QUESTIONS);
});

test('a beginner: it stops after two units with nothing right, and the rest is marked not yet', () => {
  const r = simulate(new Set());
  assert.ok(r.answers.length <= 8, `asked ${r.answers.length}`);
  assert.deepEqual(r.units.map((u) => u.status), ['unknown', 'unknown']);
  assert.equal(r.seeds.j, 0.2);
  assert.equal(r.seeds.a, undefined, 'a was answered (wrong): the attempt counts, no seed');
});

test('binary search inside a unit finds where the known part ends', () => {
  const r = simulate(new Set(['a', 'b']));
  const u1 = r.answers.filter((a) => ['a', 'b', 'c'].includes(a.kp));
  assert.deepEqual(u1.map((a) => [a.kp, a.correct]), [['c', false], ['b', true]]);
  assert.ok(r.seeds.a >= SEED_P.inferred);
});

test('finishing early keeps what was found and leaves later units alone', () => {
  const r = simulate(new Set(['a', 'b', 'c']), { stopAfter: 2 });
  assert.equal(r.next, null);
  assert.equal(r.answers.length, 2);
  assert.ok(r.seeds.c >= SEED_P.known);
  assert.equal(r.seeds.f, undefined, 'never asked about u3');
});

test('seeds: Khan presumes earlier units Familiar but never touches practiced skills; the warm-up lowers only unpracticed ones', () => {
  const ctx = engineContext(content);
  assert.deepEqual(Object.keys(seedValues({ source: 'khan', unit: 3 }, ctx)).sort(), ['a', 'b', 'c', 'd', 'e', 'f', 'io.input', 't.compare', 'types.convert', 'types.plus_depends', 'types.quotes']);
  const t0 = 1e12;
  // the kid struggled with io.input before the parent set the Khan unit
  const attempts = [
    { challenge_id: 'io.input-1', outcome: 'wrong', tags: [], hints: 0, at: t0 },
    { challenge_id: 'io.input-2', outcome: 'wrong', tags: [], hints: 0, at: t0 + 1 },
  ];
  const r = replay(attempts, content, undefined, [{ source: 'khan', unit: 3, at: t0 + 5 }]);
  assert.equal(r.states['io.input'].level, 'attempted', 'real practice wins over the Khan presumption');
  assert.equal(r.states.a.level, 'familiar');
  assert.equal(r.states.a.seeded, 'khan');
  assert.ok(r.events.some((e) => e.kp === 'a' && e.rule === 'khan' && e.to === 'familiar'));

  // a later Khan change replaces the earlier one
  const r2 = replay([], content, undefined, [{ source: 'khan', unit: 4, at: 1 }, { source: 'khan', unit: 2, at: 2 }]);
  assert.equal(r2.states.g, undefined);
  assert.equal(r2.states.d, undefined, 'unit 2 means Khan unit 1 is done, not 2');

  // the warm-up can lower an unpracticed presumption, but not a practiced skill
  const states = { a: { ...newState(), p: 0.6, level: 'familiar', seeded: 'khan' }, b: { ...newState(), p: 0.8, level: 'proficient', attempts: 4, successes: 4 } };
  const s = applySeed(states, { source: 'placement', kps: { a: 0.2, b: 0.2, c: 0.75 }, at: 5 }, ctx);
  assert.equal(s.states.a.level, 'new');
  assert.equal(s.states.b, undefined);
  assert.equal(s.states.c.level, 'familiar');
});

test('the recommender starts after what the warm-up showed as known', () => {
  const r = replay([], content, undefined, [{ source: 'placement', kps: { a: 0.75, b: 0.75, c: 0.75 }, at: 1 }]);
  const rec = recommend({ content, states: r.states, c: r.c, history: [] });
  assert.ok(!['a', 'b', 'c'].includes(rec.kp), `recommended ${rec.kp}`);
  assert.equal(rec.kp, 'types.quotes');
});
