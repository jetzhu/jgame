// The parent's weekly summary: the numbers for a week (Monday–Sunday, server time), the optional AI paragraph (mock
// provider, budget-counted, cached per week and language, never given the child's name), and who may see it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, makeClient, adminCli } from './helpers.js';
import { weekOf, practiceMinutes, localDay } from '../src/server/weekly.js';

let srv, parent, kid, other, learnerId;
const MOCK = { kind: 'mock', model: 'mock-1', key_env: '', local: false, price_in: 4, price_out: 20 };

before(async () => {
  srv = await startServer({ JCODE_AI_MOCK: '1' });
  parent = makeClient(srv.base);
  kid = makeClient(srv.base);
  other = makeClient(srv.base);
  const token = adminCli(srv.data, 'setup').match(/#\/invite\/([\w-]+)/)[1];
  await parent.post(`/api/invite/${token}`, { family_name: 'F', username: 'admin1', password: 'correct horse' });
  await parent.post('/api/me/sudo', { password: 'correct horse' }); // "confirm it's you" for the site settings
  learnerId = (await parent.post('/api/learners', { name: 'Zed', avatar: '🐼', pin: '2468' })).learner.id;
  await kid.post('/api/login', { username: 'admin1', password: 'correct horse' });
  await kid.post('/api/device');
  await kid.post('/api/logout');
  await kid.post('/api/login/pin', { learner_id: learnerId, pin: '2468' });
  const inv = (await parent.post('/api/admin/invites', {})).token;
  await other.post(`/api/invite/${inv}`, { family_name: 'G', username: 'other1', password: 'correct horse' });
});
after(() => srv.stop());

test('weeks run Monday to Sunday in local time; a bad date is refused', () => {
  const wed = new Date(2026, 11, 9, 15, 0).getTime(); // a Wednesday
  const w = weekOf(wed);
  assert.deepEqual([w.start, w.end], ['2026-12-07', '2026-12-13']);
  assert.equal(weekOf(0, '2026-12-13').start, '2026-12-07', 'any day picks its week');
  assert.equal(weekOf(0, '2026-02-31'), null);
  assert.equal(weekOf(0, 'monday'), null);
  assert.equal(localDay(w.from), '2026-12-07');
});

test('practice minutes: sittings from first to last attempt, plus the time on the first one', () => {
  const t = Date.UTC(2026, 11, 7, 10);
  const m = 60000;
  assert.equal(practiceMinutes([]), 0);
  assert.equal(practiceMinutes([{ created_at: t, duration_ms: 3 * m }]), 3);
  // one sitting of 10 minutes (+3 for the first challenge), then a second sitting an hour later (+2 default)
  assert.equal(practiceMinutes([{ created_at: t, duration_ms: 3 * m }, { created_at: t + 10 * m }, { created_at: t + 70 * m }]), 15);
});

test('the summary counts this week: tries, solves, first tries, level changes, mistakes, Coach questions', async () => {
  await kid.post('/api/attempts', { challenge_id: 'types-quotes-01', outcome: 'wrong', tags: ['types.quoted_number'], choice: 'int' });
  await kid.post('/api/attempts', { challenge_id: 'types-quotes-01', outcome: 'solved', hints: 1, choice: 'str' });
  await kid.post('/api/attempts', { challenge_id: 'types-quotes-02', outcome: 'solved' });
  await kid.post('/api/attempts', { challenge_id: 'types-quotes-04', outcome: 'solved', code: 'print("Hello", name)', passed: 3, total: 3 });
  const r = await parent.get(`/api/learners/${learnerId}/week`);
  const s = r.summary;
  assert.equal(s.week.current, true);
  assert.deepEqual([s.attempts, s.solved, s.first_try, s.new_solved, s.days], [4, 3, 2, 3, 1]);
  assert.ok(s.level_ups.some((m) => m.kp === 'types.quotes'), JSON.stringify(s.level_ups));
  assert.deepEqual(s.mistakes, [{ tag: 'types.quoted_number', n: 1 }]);
  assert.deepEqual(s.previous, { days: 0, minutes: 0, attempts: 0, solved: 0 });
  assert.equal(r.ai, null);
  assert.equal(r.ai_available, false, 'no AI configured yet in this test');
  // last week is empty, and next week can't be summarized
  const last = (await parent.get(`/api/learners/${learnerId}/week?start=${weekOf(Date.now() - 7 * 86400000).start}`)).summary;
  assert.equal(last.attempts, 0);
  assert.equal((await parent.get(`/api/learners/${learnerId}/week?start=nope`)).error, 'bad_week');
});

test('the AI paragraph: written on request, cached per week and language, counted in the budget, name never sent', async () => {
  await parent.put('/api/admin/ai', { ...(await parent.get('/api/admin/ai')).settings, primary: MOCK, cloud_for: 'all' });
  const before = (await parent.get('/api/admin/ai')).usage.spent_usd;
  const w = await parent.post(`/api/learners/${learnerId}/week`, { locale: 'en' });
  assert.match(w.ai.text, /Your child/);
  assert.equal(w.ai.model, 'mock-1');
  assert.equal(w.ai_left, 5);
  const again = await parent.get(`/api/learners/${learnerId}/week?locale=en`);
  assert.equal(again.ai.text, w.ai.text, 'kept for the week');
  assert.equal((await parent.get(`/api/learners/${learnerId}/week?locale=zh`)).ai, null, 'one per language');
  const zh = await parent.post(`/api/learners/${learnerId}/week`, { locale: 'zh' });
  assert.match(zh.ai.text, /孩子/);
  assert.ok((await parent.get('/api/admin/ai')).usage.spent_usd > before);
  // the child's name is not in the prompt: the summary table only stores the reply, so check what the mock was given
  // indirectly: the facts come from weeklySummary, which has no names (ids and counts only)
  const facts = JSON.stringify((await parent.get(`/api/learners/${learnerId}/week`)).summary);
  assert.doesNotMatch(facts, /Zed/);
});

test('only the child\'s own family sees the summary; kids can\'t; there is a cap per week', async () => {
  assert.equal((await other.get(`/api/learners/${learnerId}/week`)).status, 404);
  assert.equal((await kid.get(`/api/learners/${learnerId}/week`)).error, 'parents_only');
  assert.equal((await kid.post(`/api/learners/${learnerId}/week`, {})).error, 'parents_only');
  let last;
  for (let i = 0; i < 8; i++) last = await parent.post(`/api/learners/${learnerId}/week`, { locale: 'en' });
  assert.ok(['summary_limit', 'slow_down'].includes(last.error), JSON.stringify(last));
});
