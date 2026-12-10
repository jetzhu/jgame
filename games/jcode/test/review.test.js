// Spaced reviews: a Mastered skill comes back after 7, 21, 60, 120 days; passing moves to the next gap, missing it drops
// the skill to Proficient (which needs a new mastery check). The recommender mixes due reviews in between new things.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../src/content/load.js';
import { compile } from '../src/content/validate.js';
import { replay, reviewsDue, reviewDue, PARAMS } from '../src/engine/mastery.js';
import { recommend } from '../src/engine/recommend.js';

const content = compile(loadContent());
const DAY = 86400000;
const T0 = Date.UTC(2026, 11, 1);
const KP = 'var.reassign'; // two code challenges
const ids = content.units.flatMap((u) => u.kps).find((k) => k.id === KP).challenges;
const code = ids.filter((id) => ['fix_bug', 'write_function', 'write_program'].includes(content.challenges[id].type));

/** Attempts at given times: [challenge_id, outcome, at]. */
const run = (list) => replay(list.map(([id, outcome, at]) => ({ challenge_id: id, outcome, tags: [], hints: 0, at })), content);
/** Every challenge of the KP solved on day 0, then a code challenge solved again on day 4: Mastered. */
const mastered = () => [...ids.map((id, i) => [id, 'solved', T0 + i * 60000]), [code[0], 'solved', T0 + 4 * DAY]];

test('mastering a skill schedules its first review a week later', () => {
  const r = run(mastered());
  const s = r.states[KP];
  assert.equal(s.level, 'mastered');
  assert.equal(s.review_due, T0 + 4 * DAY + 7 * DAY);
  assert.equal(reviewDue(s), s.review_due);
  assert.deepEqual(reviewsDue(r.states, T0 + 10 * DAY), [], 'not due before the week is up');
  assert.deepEqual(reviewsDue(r.states, T0 + 12 * DAY).map((x) => [x.kp, x.kind]), [[KP, 'review']]);
});

test('a proficient skill is due for its mastery check 3 days later', () => {
  const r = run(ids.map((id, i) => [id, 'solved', T0 + i * 60000]));
  assert.equal(r.states[KP].level, 'proficient');
  assert.deepEqual(reviewsDue(r.states, T0 + 2 * DAY), []);
  assert.deepEqual(reviewsDue(r.states, T0 + 3 * DAY + DAY / 2).map((x) => x.kind), ['mastery_check']);
});

test('passing a review moves the next one further out (7 → 21 → 60 days) and is logged', () => {
  const t1 = T0 + 12 * DAY;
  const r1 = run([...mastered(), [code[1], 'solved', t1]]);
  assert.equal(r1.states[KP].level, 'mastered');
  assert.equal(r1.states[KP].review_due, t1 + 21 * DAY);
  const ev = r1.events.at(-1);
  assert.deepEqual([ev.kp, ev.from, ev.to, ev.rule], [KP, 'mastered', 'mastered', 'review_passed']);
  const t2 = t1 + 22 * DAY;
  const r2 = run([...mastered(), [code[1], 'solved', t1], [code[0], 'solved', t2]]);
  assert.equal(r2.states[KP].review_due, t2 + 60 * DAY);
});

test('practice before the review is due does not count as the review', () => {
  const r = run([...mastered(), [code[1], 'solved', T0 + 6 * DAY]]);
  assert.equal(r.states[KP].review_due, T0 + 11 * DAY, 'unchanged');
  assert.ok(!r.events.some((e) => e.rule === 'review_passed'));
});

test('one wrong try is allowed; two wrong tries miss the review and drop the skill to Proficient', () => {
  const t1 = T0 + 12 * DAY;
  const once = run([...mastered(), [code[1], 'wrong', t1], [code[1], 'solved', t1 + 60000]]);
  assert.equal(once.states[KP].level, 'mastered');
  assert.equal(once.states[KP].review_due, t1 + 60000 + 21 * DAY);
  const twice = run([...mastered(), [code[1], 'wrong', t1], [code[1], 'wrong', t1 + 60000]]);
  const s = twice.states[KP];
  assert.equal(s.level, 'proficient');
  assert.equal(s.review_due, null);
  assert.equal(twice.events.at(-1).rule, 'review_missed');
  assert.deepEqual(reviewsDue(twice.states, t1 + 4 * DAY).map((x) => x.kind), ['mastery_check'], 'a new mastery check comes due');
});

test('revealing the answer during a review misses it', () => {
  const t1 = T0 + 12 * DAY;
  const r = run([...mastered(), [code[1], 'revealed', t1]]);
  assert.equal(r.states[KP].level, 'proficient');
});

test('the recommender mixes a due review in, but not twice in a row', () => {
  const r = run(mastered());
  const now = T0 + 12 * DAY;
  const history = mastered().map(([challenge_id, outcome, at]) => ({ challenge_id, outcome, tags: [], hints: 0, at }));
  // the last attempt was on the mastered KP itself (a review-type KP): something new comes first
  const first = recommend({ content, states: r.states, c: r.c, history, now });
  assert.notEqual(first.kp, KP);
  // reviews come when the kid switches topic: after up to 3 in a row on the new skill, the review is next
  const others = content.units.flatMap((u) => u.kps).find((k) => k.id === first.kp).challenges.slice(0, 3);
  const h2 = [...history, ...others.map((challenge_id, i) => ({ challenge_id, outcome: 'solved', tags: [], hints: 0, at: now + i * 60000 }))];
  const r2 = replay(h2, content);
  const second = recommend({ content, states: r2.states, c: r2.c, history: h2, now: now + 5 * 60000 });
  assert.equal(second.kp, KP);
  assert.equal(second.reason, 'review');
  assert.ok(PARAMS.reviewIntervals.length === 4);
});
