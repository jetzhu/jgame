// Coach over HTTP with the mock provider (JCODE_AI_MOCK=1): the admin configures it (keys never come back), a kid asks,
// leaks become hints, a parent can switch Coach off and reads every conversation, and kids can't touch the settings.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, makeClient, adminCli } from './helpers.js';

let srv, parent, kid, learnerId;
const MOCK = { kind: 'mock', model: 'mock-1', key_env: '', local: false, price_in: 4, price_out: 20 };
const ask = (body) => kid.post('/api/tutor', { challenge_id: 'io-input-02', code: 'a = input()\nb = input()\nprint(a + b)\n', hints_seen: 0, locale: 'en', ...body });

before(async () => {
  srv = await startServer({ JCODE_AI_MOCK: '1', ANTHROPIC_API_KEY: 'sk-ant-test-secret-value' });
  parent = makeClient(srv.base);
  kid = makeClient(srv.base);
  const token = adminCli(srv.data, 'setup').match(/#\/invite\/([\w-]+)/)[1];
  await parent.post(`/api/invite/${token}`, { family_name: 'F', username: 'admin1', password: 'correct horse' });
  await parent.post('/api/me/sudo', { password: 'correct horse' }); // "confirm it's you" for the site settings
  learnerId = (await parent.post('/api/learners', { name: 'Kid', avatar: '🐼', pin: '2468' })).learner.id;
  await kid.post('/api/login', { username: 'admin1', password: 'correct horse' });
  await kid.post('/api/device');
  await kid.post('/api/logout');
  assert.equal((await kid.post('/api/login/pin', { learner_id: learnerId, pin: '2468' })).user.role, 'learner');
});
after(() => srv.stop());

test('admin settings: Claude by default, the key is reported as set but never sent', async () => {
  const r = await parent.get('/api/admin/ai');
  assert.equal(r.settings.primary.kind, 'anthropic');
  assert.equal(r.settings.primary.model, 'claude-opus-5-5');
  assert.equal(r.settings.primary.key_set, true);
  assert.equal(r.settings.monthly_cap_usd, 10);
  assert.doesNotMatch(JSON.stringify(r), /sk-ant-test-secret-value/);
  assert.equal(r.usage.spent_usd, 0);
  assert.equal((await kid.get('/api/admin/ai')).error, 'parents_only');
  assert.equal((await parent.put('/api/admin/ai', { primary: { kind: 'openai', model: 'm', base_url: 'nope' } })).error, 'bad_provider');
  const saved = await parent.put('/api/admin/ai', { ...r.settings, primary: MOCK, cloud_for: 'all' });
  assert.equal(saved.settings.primary.kind, 'mock');
  const tested = await parent.post('/api/admin/ai/test', { provider: MOCK });
  assert.equal(tested.ok, true);
});

test('a kid asks Coach and gets a short question back; it is logged with its cost', async () => {
  const st = await kid.get('/api/tutor/io-input-02');
  assert.deepEqual(st.status, { available: true, remaining: 40, local: false, tier: 'plan', home: null });
  const r = await ask({ question: 'why 34?' });
  assert.equal(r.source, 'ai');
  assert.match(r.reply, /input\(\)/);
  assert.equal(r.remaining, 39);
  const thread = (await kid.get('/api/tutor/io-input-02')).thread;
  assert.deepEqual(thread.map((m) => m.role), ['kid', 'coach']);
  const usage = (await parent.get('/api/admin/ai')).usage;
  assert.ok(usage.spent_usd > 0);
  assert.equal(usage.by_model[0].model, 'mock-1');
});

test('a reply that shows the solution is never shown: the kid gets an authored hint', async () => {
  const r = await ask({ question: 'just leak it' });
  assert.deepEqual([r.source, r.reason], ['hint', 'guard']);
  assert.match(r.reply, /34/);
  assert.doesNotMatch(r.reply, /int\(input/);
  assert.equal((await ask({ question: 'leak once please' })).source, 'ai', 'the stricter retry fixed it');
});

test('Chinese', async () => {
  const r = await ask({ question: '为什么是 34？', locale: 'zh' });
  assert.equal(r.source, 'ai');
  assert.match(r.reply, /类型/);
});

test('the parent reads every conversation, and can switch Coach off or lower the daily limit', async () => {
  const view = await parent.get(`/api/learners/${learnerId}`);
  const kinds = view.tutor.map((m) => m.source);
  assert.ok(kinds.includes('ai') && kinds.includes('hint') && kinds.includes('blocked') && kinds.includes('kid'), kinds.join());
  assert.equal(view.learner.ai_enabled, true);
  // 3 replies were shown today (the withheld one doesn't count against the kid)
  await parent.put(`/api/learners/${learnerId}`, { ai_daily_cap: 3 });
  assert.deepEqual((await kid.get('/api/tutor/io-input-02')).status, { available: false, reason: 'daily_limit' });
  assert.equal((await ask({ question: 'more?' })).reason, 'daily_limit');
  await parent.put(`/api/learners/${learnerId}`, { ai_enabled: false, ai_daily_cap: null });
  assert.deepEqual((await kid.get('/api/tutor/io-input-02')).status, { available: false, reason: 'off_for_kid' });
  const off = await ask({ question: 'hello?' });
  assert.deepEqual([off.source, off.reason], ['hint', 'off_for_kid']);
});

test('input checks: unknown challenge, empty question, parents cannot ask', async () => {
  assert.equal((await ask({ challenge_id: 'nope', question: 'x' })).error, 'unknown_challenge');
  assert.equal((await ask({ question: '   ' })).error, 'question_required');
  assert.equal((await parent.post('/api/tutor', { challenge_id: 'io-input-02', question: 'x' })).error, 'learners_only');
});

test('admin page: a pasted API key is saved on the server, shown only as its last 4 characters, and can be removed', async () => {
  const cur = (await parent.get('/api/admin/ai')).settings;
  const key = 'sk-or-pasted-0123456789-QRST';
  const fallback = { kind: 'openai', model: 'some/model', base_url: 'https://openrouter.ai/api/v1', key_env: '', local: false, price_in: 1, price_out: 2, api_key: key };
  const r = await parent.put('/api/admin/ai', { ...cur, fallback });
  assert.equal(r.status, 200);
  assert.deepEqual([r.settings.fallback.key_source, r.settings.fallback.key_hint], ['saved', '…QRST']);
  assert.doesNotMatch(JSON.stringify(r), /pasted/);
  assert.doesNotMatch(JSON.stringify(await parent.get('/api/admin/ai')), /pasted/);
  const removed = await parent.put('/api/admin/ai', { ...r.settings, fallback: { ...r.settings.fallback, key_ref: '' } });
  assert.equal(removed.settings.fallback.key_source, null);
});
