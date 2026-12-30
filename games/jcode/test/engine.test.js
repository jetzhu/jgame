// The learning engine: mastery updates, levels and reasons, and the recommender, with simulated learners on the
// real content.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../src/content/load.js';
import { compile } from '../src/content/validate.js';
import { applyAttempt, attemptWeight, replay, newState, engineContext, enrich, challengeStatus, masteryPercent, PARAMS } from '../src/engine/mastery.js';
import { recommend, predictSuccess } from '../src/engine/recommend.js';

const content = compile(loadContent());
const ctx = engineContext(content);
const DAY = 86400000;
const T0 = Date.UTC(2026, 11, 1);
const ids = (kp) => content.units.flatMap((u) => u.kps).find((k) => k.id === kp).challenges;
const byType = (kp, types) => ids(kp).filter((id) => types.includes(content.challenges[id].type));

/** Play attempts [challenge_id, outcome, extra] through replay. */
const play = (list) => replay(list.map(([id, outcome, extra = {}], i) => ({ challenge_id: id, outcome, tags: [], hints: 0, at: T0 + i * 60000, ...extra })), content);

test('two clean first-try successes make a KP Familiar, and the reasons say why', () => {
  const [w] = byType('types.quotes', ['fix_bug']);
  const [rd] = byType('types.quotes', ['type_detective']);
  const one = play([[w, 'solved']]);
  assert.equal(one.states['types.quotes'].level, 'attempted', 'one item is not enough evidence');
  const r = play([[rd, 'solved'], [w, 'solved']]);
  assert.equal(r.states['types.quotes'].level, 'familiar');
  assert.deepEqual(r.events.map((e) => [e.kp, e.from, e.to, e.rule]), [['types.quotes', 'new', 'attempted', 'attempted'], ['types.quotes', 'attempted', 'familiar', 'p']]);
  assert.ok(r.c[w].first);
});

test('Proficient needs p ≥ 0.85, 3 independent successes and a code success', () => {
  const all = ids('types.quotes');
  const reads = byType('types.quotes', ['predict', 'type_detective']);
  const readOnly = play(reads.map((id) => [id, 'solved']));
  assert.notEqual(readOnly.states['types.quotes'].level, 'proficient', 'read-only successes are not enough');
  const r = play(all.map((id) => [id, 'solved']));
  assert.equal(r.states['types.quotes'].level, 'proficient');
  assert.ok(r.states['types.quotes'].write_success);
  assert.equal(r.events.at(-1).to, 'proficient');
});

test('evidence weights: hints, retries, reveals', () => {
  const base = { type: 'write_function', outcome: 'solved', hints: 0, prior_tries: 0 };
  assert.equal(attemptWeight(base), 1);
  assert.ok(attemptWeight({ ...base, hints: 2 }) < 0.5);
  assert.equal(attemptWeight({ ...base, revealed_before: true, prior_tries: 2 }), 0);
  assert.equal(attemptWeight({ ...base, type: 'predict', prior_tries: 1 }), 0.7 * 0.2, 'a read success after a wrong pick is mostly elimination');
  assert.ok(attemptWeight({ ...base, prior_tries: 1 }) > 0.5, 'fixing your own bug still counts');
  assert.equal(attemptWeight({ ...base, outcome: 'wrong', prior_tries: 3 }), 0.25, 'iterating on a bug is not punished much');
});

test('a functions mistake can reveal a types gap (cross-unit evidence)', () => {
  const s0 = { 'io.input': { ...newState(), p: 0.7, level: 'familiar', attempts: 3 } };
  const fn = byType('func.return_types', ['write_function'])[0];
  const a = enrich({ challenge_id: fn, outcome: 'wrong', tags: ['func.return_str_not_number', 'io.input_is_str'], hints: 0, at: T0 }, content.challenges[fn]);
  const r = applyAttempt(s0, a, ctx);
  assert.ok(r.states['io.input'].p < 0.7, 'io.input lost confidence');
  assert.equal(r.states['io.input'].misc['io.input_is_str'], undefined, 'tags are counted on the challenge KP only');
  assert.equal(r.states['func.return_types'].misc['io.input_is_str'], 1);
  assert.ok(r.states['types.convert'], 'types.convert (from both tags) got evidence too');
});

test('Mastered: a success at least 3 days after reaching Proficient', () => {
  const all = ids('types.quotes');
  const code = byType('types.quotes', ['fix_bug'])[0];
  const att = all.map((id, i) => ({ challenge_id: id, outcome: 'solved', tags: [], hints: 0, at: T0 + i * 1000 }));
  const early = replay([...att, { challenge_id: code, outcome: 'solved', hints: 0, tags: [], at: T0 + DAY }], content);
  assert.equal(early.states['types.quotes'].level, 'proficient', 'too soon for a review');
  const later = replay([...att, { challenge_id: code, outcome: 'solved', hints: 0, tags: [], at: T0 + 4 * DAY }], content);
  assert.equal(later.states['types.quotes'].level, 'mastered');
  assert.equal(later.events.at(-1).rule, 'review');
});

test('levels drop at most one step per attempt, and only below the hold threshold', () => {
  const s = { kp: { ...newState(), p: 0.9, level: 'proficient', attempts: 5, successes: 4, write_success: true, proficient_at: T0 } };
  const a = { challenge_id: 'x', kp: 'kp', type: 'write_function', outcome: 'wrong', tags: [], hints: 0, prior_tries: 0, at: T0 + 1 };
  const c2 = { kps: { kp: { hasWrite: true } }, misconceptions: {} };
  let r = applyAttempt(s, a, c2);
  let st = r.states.kp;
  assert.ok(['proficient', 'familiar'].includes(st.level));
  for (let i = 0; i < 6; i++) {
    const before = st.level;
    r = applyAttempt({ kp: st }, { ...a, at: T0 + 10 + i }, c2);
    st = r.states.kp;
    const step = ['new', 'attempted', 'familiar', 'proficient', 'mastered'];
    assert.ok(step.indexOf(before) - step.indexOf(st.level) <= 1, `${before} → ${st.level}`);
  }
  assert.equal(st.level, 'attempted');
  assert.equal(r.states.kp.proficient_at, null);
});

test('replay keeps per-challenge status; course mastery %', () => {
  const [a, b] = ids('var.assign');
  const r = play([[a, 'wrong', { tags: ['var.order'] }], [a, 'solved'], [b, 'solved', { hints: 1 }]]);
  assert.deepEqual(r.c[a], { tries: 2, solved: true, first: false, hints: 0, revealed: false });
  assert.equal(r.c[b].first, false, 'hints mean no first-try credit');
  assert.equal(challengeStatus(undefined, { outcome: 'revealed' }).revealed, true);
  assert.equal(masteryPercent(['a', 'b'], { a: { level: 'proficient' }, b: { level: 'familiar' } }), 50);
});

test('recommender: a new learner starts at the beginning of the course with an easy one', () => {
  const r = recommend({ content });
  const first = content.units.flatMap((u) => u.kps).find((k) => k.challenges.length && !k.needs.some((n) => content.units.some((u) => u.kps.some((x) => x.id === n && x.challenges.length))));
  assert.equal(r.kp, first.id);
  assert.equal(r.reason, 'next');
  assert.ok(content.challenges[r.id].difficulty <= 2);
  assert.ok(predictSuccess(undefined, content.challenges[r.id]) > 0.3);
});

test('recommender: a recurring misconception becomes a gap to work on', () => {
  const fn = ids('func.return');
  const history = [
    { challenge_id: fn[0], outcome: 'wrong', tags: ['io.input_is_str'] },
    { challenge_id: fn[1], outcome: 'solved', tags: [] },
    { challenge_id: fn[2], outcome: 'wrong', tags: ['io.input_is_str'] },
  ];
  const r = recommend({ content, history });
  assert.equal(r.reason, 'gap');
  assert.equal(r.tag, 'io.input_is_str');
  assert.ok(['io.input', 'types.convert'].includes(r.kp));
});

test('recommender: two misses in a row step down; the just-finished challenge is not repeated', () => {
  const t = ids('types.plus_depends');
  const r = recommend({ content, history: [{ challenge_id: t[2], outcome: 'wrong', tags: [] }, { challenge_id: t[3], outcome: 'wrong', tags: [] }], after: t[3] });
  assert.equal(r.reason, 'easier');
  assert.notEqual(r.id, t[3]);
});

/** Simulated learner: knows(kp) decides; a wrong answer carries the tags a real mistake would. */
function simulate(knows, steps) {
  const attempts = [];
  const recs = [];
  let state = { states: {}, c: {} };
  for (let i = 0; i < steps; i++) {
    const rec = recommend({ content, states: state.states, c: state.c, history: attempts.slice(-20), now: T0 + i * 60000, after: attempts.at(-1)?.challenge_id });
    if (!rec) break;
    recs.push(rec);
    const ch = content.challenges[rec.id];
    const ok = knows(ch.kp);
    const tags = ok ? [] : [...new Set((ch.tests || []).flatMap((t) => t.tags_on_fail || []).concat(Object.values(ch.choice_tags || {}).flat()))].slice(0, 2);
    attempts.push({ challenge_id: rec.id, outcome: ok ? 'solved' : 'wrong', tags, hints: 0, at: T0 + i * 60000 });
    state = replay(attempts, content);
  }
  return { ...state, attempts, recs };
}

test('simulated perfect learner: everything Proficient, then nothing left to recommend', () => {
  const total = Object.keys(content.challenges).length;
  const r = simulate(() => true, total + 5);
  const practiced = content.units.filter((u) => u.track !== 'problems').flatMap((u) => u.kps).filter((k) => k.challenges.length);
  const notProficient = practiced.filter((k) => !['proficient', 'mastered'].includes(r.states[k.id]?.level)).map((k) => k.id);
  assert.deepEqual(notProficient, []);
  assert.ok(r.attempts.length <= total, `${r.attempts.length} attempts for ${total} challenges`);
});

test('the skill path and the Problems page each recommend from their own track', () => {
  const problemKps = new Set(content.units.filter((u) => u.track === 'problems').flatMap((u) => u.kps.map((k) => k.id)));
  assert.ok(problemKps.size >= 10, 'there are problem topics');
  const r = simulate(() => true, 60);
  assert.ok(r.recs.length && r.recs.every((x) => !problemKps.has(x.kp)), 'the skill path never offers a problem');
  const p = recommend({ content, states: {}, c: {}, history: [], track: 'problems' });
  assert.ok(p && problemKps.has(p.kp), `the Problems page offers a problem (${p?.kp})`);
});

test('simulated learner who knows everything but types: the types gap shows up and gets the attention', () => {
  const isTypes = (kp) => /^(types\.|io\.input)/.test(kp);
  const r = simulate((kp) => !isTypes(kp), 120);
  const levels = Object.fromEntries(Object.entries(r.states).map(([k, s]) => [k, s.level]));
  for (const k of ['types.quotes', 'types.convert', 'io.input']) assert.ok(['attempted', 'new'].includes(levels[k] ?? 'new'), `${k}: ${levels[k]}`);
  // (var.* KPs are rightly pulled down too: type mistakes like types.name_vs_text implicate var.assign)
  const firstKp = content.units.flatMap((u) => u.kps).find((k) => k.challenges.length).id;
  for (const k of ['var.naming', firstKp]) assert.ok(['proficient', 'mastered'].includes(levels[k]), `${k}: ${levels[k]}`);
  // func.params needs types.quotes: it stays locked (not recommended) while that prerequisite is weak
  assert.ok(!r.recs.some((x) => x.kp === 'func.params'), 'func.params was recommended before its prerequisite');
  assert.ok(r.recs.some((x) => x.reason === 'break'), 'after repeated misses there was a break');
  const later = r.recs.slice(40);
  const onTypes = later.filter((x) => isTypes(x.kp)).length;
  assert.ok(onTypes / later.length > 0.4, `only ${onTypes}/${later.length} later recommendations on types`);
  assert.ok(r.recs.some((x) => x.reason === 'gap'), 'gaps were detected');
});
