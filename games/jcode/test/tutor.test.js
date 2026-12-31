// The AI tutor with scripted providers: prompts carry no personal data, replies are checked and logged with their
// cost, a leaking reply is retried once and then replaced by an authored hint, the provider chain, the monthly $ cap
// (cloud only) and the daily limits (much higher for local models, and a parent's lower limit wins).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../src/server/store.js';
import { createTutor, cleanSettings, costOf, DEFAULT_SETTINGS } from '../src/server/ai/tutor.js';
import { loadContent } from '../src/content/load.js';
import { compile } from '../src/content/validate.js';
import { tempDir } from './support/cleanup.mjs';

const raw = loadContent();
const content = compile(raw);
const solutions = Object.fromEntries(raw.challenges.filter((c) => c.solution).map((c) => [c.id, c.solution]));
const CH = 'io-input-02'; // fix the bug: 3 + 4 gives 34
const solutionEn = (typeof solutions[CH] === 'object' ? solutions[CH].en : solutions[CH]).trim();

let dir, store, kid, calls, script, t;
const now = () => t;

/** A provider whose replies come from `script` (functions of the request), recording every call. */
const scripted = (p) => ({
  async complete(req) {
    calls.push({ p, ...req });
    const f = script[p.model] || script.default;
    const text = await f(req, calls.length);
    return { text, model: p.model, usage: { input: 1000, output: 100, cache_read: 0, cache_write: 0 } };
  },
});
const tutorWith = (settings) => {
  store.setSetting('ai', { ...settings, cloud_for: 'all' }); // these tests are about the site's own AI, for everyone
  return createTutor({ store, solutions, now, providerFor: scripted });
};
const ask = (tutor, question = 'I am stuck', extra = {}) =>
  tutor.ask(store.user(kid), { challenge_id: CH, question, code: 'x = input()\nprint(x + 1)\n', tags: ['io.input_is_str'], hints_seen: 1, locale: 'en', ...extra });

const CLOUD = { kind: 'anthropic', model: 'cloud-model', key_env: 'ANTHROPIC_API_KEY', price_in: 4, price_out: 20 };
const LOCAL = { kind: 'openai', model: 'local-model', base_url: 'http://192.168.1.5:11434/v1', local: true };
const GOOD = () => 'What type does `input()` give you? Try printing `type(x)`.';

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
  dir = tempDir('tutor');
  t = new Date(2026, 11, 10, 15, 0).getTime();
  store = new Store(dir, content, { now });
  const fid = store.createFamily('F');
  kid = store.createUser({ family_id: fid, role: 'learner', display_name: 'Secretname', avatar: '🦊' });
  calls = [];
  script = { default: GOOD };
});
afterEach(() => {
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.ANTHROPIC_API_KEY;
});

test('settings: defaults are Claude Opus 5.5, $10 a month, 40 cloud / 4,000 local a day; local models cost $0', () => {
  const s = cleanSettings(DEFAULT_SETTINGS);
  assert.equal(s.primary.model, 'claude-opus-5-5');
  assert.deepEqual([s.monthly_cap_usd, s.daily_cap_cloud, s.daily_cap_local], [10, 40, 4000]);
  const local = cleanSettings({ ...DEFAULT_SETTINGS, primary: { ...LOCAL, price_in: 9, price_out: 9 } }).primary;
  assert.deepEqual([local.price_in, local.price_out], [0, 0]);
  assert.equal(costOf(local, { input: 1e6, output: 1e6, cache_read: 0, cache_write: 0 }), 0);
  assert.equal(costOf(s.primary, { input: 1e6, output: 1e6, cache_read: 0, cache_write: 0 }), 24);
  assert.throws(() => cleanSettings({ primary: { kind: 'anthropic', model: 'm', key_env: 'HOME' } }), /key_env/);
  assert.throws(() => cleanSettings({ primary: { kind: 'openai', model: 'm', base_url: 'file:///etc' } }), /base_url/);
});

test('a good reply is shown, logged with tokens and cost; the prompt has the context but no personal data', async () => {
  const tutor = tutorWith({ ...DEFAULT_SETTINGS, primary: CLOUD });
  const r = await ask(tutor);
  assert.equal(r.source, 'ai');
  assert.equal(r.reply, GOOD());
  assert.equal(r.remaining, 39);
  const req = calls[0];
  const prompt = req.messages.at(-1).content;
  assert.match(prompt, /<kid_code>\nx = input\(\)/);
  assert.match(prompt, /<reference_solution_for_coach_only>/);
  assert.match(prompt, /<likely_misunderstanding>/);
  assert.match(prompt, /<kid_says>\nI am stuck\n<\/kid_says>/);
  assert.doesNotMatch(JSON.stringify(req), /Secretname|🦊/, 'no name or avatar');
  assert.match(req.system, /Reply in English/);
  const log = store.tutorTranscript(kid);
  assert.deepEqual(log.map((m) => [m.role, m.source]), [['coach', 'ai'], ['kid', 'kid']]);
  assert.ok(Math.abs(store.aiCost(0) - (1000 * 4 + 100 * 20) / 1e6) < 1e-12);
});

test('Chinese: the model is told to reply in Chinese, and an English reply fails the check', async () => {
  const tutor = tutorWith({ ...DEFAULT_SETTINGS, primary: CLOUD });
  const r = await ask(tutor, '我卡住了', { locale: 'zh' });
  assert.match(calls[0].system, /简体中文/);
  assert.equal(r.source, 'hint', 'the English reply was refused twice');
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages.at(-1).content, /违反了规则/);
});

test('a leaking reply is retried once with a stricter instruction, then replaced by the next authored hint', async () => {
  const tutor = tutorWith({ ...DEFAULT_SETTINGS, primary: CLOUD });
  script.default = () => `Just write:\n\`\`\`\n${solutionEn}\n\`\`\``;
  const r = await ask(tutor);
  assert.equal(r.source, 'hint');
  assert.equal(r.reason, 'guard');
  assert.equal(r.hint_index, 1, 'the next hint after the one already seen');
  assert.equal(r.reply, content.challenges[CH].hints[1].en);
  assert.equal(calls.length, 2);
  const blocked = store.tutorTranscript(kid).find((m) => m.source === 'blocked');
  assert.ok(blocked && !blocked.content.includes(solutionEn), 'the leaked text is not even stored');
  assert.ok(store.aiCost(0) > 0, 'the calls still cost money');

  // leaks once, then behaves: the second reply is shown
  calls = [];
  script.default = (req, n) => (n === 1 ? `\`\`\`\n${solutionEn}\n\`\`\`` : GOOD());
  assert.equal((await ask(tutor)).source, 'ai');
});

test('provider chain: when the primary fails, the fallback answers; when both fail, an authored hint', async () => {
  const tutor = tutorWith({ ...DEFAULT_SETTINGS, primary: CLOUD, fallback: LOCAL });
  script['cloud-model'] = () => {
    throw Object.assign(new Error('down'), { code: 'unavailable' });
  };
  const r = await ask(tutor);
  assert.equal(r.source, 'ai');
  assert.equal(calls.at(-1).p.model, 'local-model');
  assert.equal(store.tutorTranscript(kid)[0].model, 'local-model');
  script['local-model'] = script['cloud-model'];
  const r2 = await ask(tutor);
  assert.deepEqual([r2.source, r2.reason], ['hint', 'unavailable']);
});

test('monthly $ cap: cloud stops at the cap and the local model takes over; local models never count', async () => {
  const tutor = tutorWith({ ...DEFAULT_SETTINGS, primary: CLOUD, fallback: LOCAL, monthly_cap_usd: 0.01 });
  await ask(tutor); // 0.006
  await ask(tutor); // 0.012: over the cap now
  assert.equal(calls.filter((c) => c.p.model === 'cloud-model').length, 2);
  const r = await ask(tutor);
  assert.equal(r.source, 'ai');
  assert.equal(calls.at(-1).p.model, 'local-model', 'local after the cap');
  assert.equal(tutor.usage().warn, true);

  // without a local fallback: authored hints
  const cloudOnly = tutorWith({ ...DEFAULT_SETTINGS, primary: CLOUD, monthly_cap_usd: 0.01 });
  assert.deepEqual(cloudOnly.kidStatus(store.user(kid)), { available: false, reason: 'budget' });
  assert.equal((await ask(cloudOnly)).reason, 'budget');

  // a new month starts fresh
  t = new Date(2027, 0, 1, 9, 0).getTime();
  assert.equal(cloudOnly.kidStatus(store.user(kid)).available, true);
});

test('daily limits: cloud and local are counted separately, a parent can set a lower one, tomorrow resets', async () => {
  const tutor = tutorWith({ ...DEFAULT_SETTINGS, primary: CLOUD, fallback: LOCAL, daily_cap_cloud: 2, daily_cap_local: 3 });
  for (let i = 0; i < 5; i++) assert.equal((await ask(tutor)).source, 'ai');
  assert.deepEqual(
    calls.map((c) => c.p.model),
    ['cloud-model', 'cloud-model', 'local-model', 'local-model', 'local-model'],
  );
  assert.deepEqual([(await ask(tutor)).source, store.tutorTranscript(kid)[0].source], ['hint', 'hint']);
  assert.equal(tutor.kidStatus(store.user(kid)).reason, 'daily_limit');

  t += 24 * 3600 * 1000;
  store.updateUser(kid, { ai_daily_cap: 1 });
  assert.equal(tutor.kidStatus(store.user(kid)).remaining, 1);
  assert.equal((await ask(tutor)).source, 'ai');
  assert.equal((await ask(tutor)).source, 'hint', "the parent's limit counts across providers");

  store.updateUser(kid, { ai_enabled: 0, ai_daily_cap: null });
  assert.deepEqual(tutor.kidStatus(store.user(kid)), { available: false, reason: 'off_for_kid' });
});

test('earlier questions and replies about the same challenge are sent along', async () => {
  const tutor = tutorWith({ ...DEFAULT_SETTINGS, primary: CLOUD });
  await ask(tutor, 'first question');
  await ask(tutor, 'second question');
  const msgs = calls[1].messages;
  assert.deepEqual(
    msgs.map((m) => m.role),
    ['user', 'assistant', 'user'],
  );
  assert.equal(msgs[0].content, 'first question');
  assert.match(msgs[2].content, /second question/);
});

test('AI off for the site, or a $0 cap: hints only, nothing is called', async () => {
  for (const s of [{ ...DEFAULT_SETTINGS, enabled: false, primary: CLOUD }, { ...DEFAULT_SETTINGS, primary: CLOUD, monthly_cap_usd: 0 }]) {
    const tutor = tutorWith(s);
    assert.equal(tutor.siteStatus().available, false);
    assert.equal((await ask(tutor)).source, 'hint');
  }
  assert.equal(calls.length, 0);
});

test('no API key: the Claude provider is not usable, and the admin view says the key is missing without showing keys', () => {
  delete process.env.ANTHROPIC_API_KEY;
  const tutor = tutorWith(DEFAULT_SETTINGS);
  assert.equal(tutor.siteStatus().available, false);
  process.env.ANTHROPIC_API_KEY = 'sk-secret-value';
  const pub = tutor.publicSettings();
  assert.equal(pub.primary.key_set, true);
  assert.doesNotMatch(JSON.stringify(pub), /sk-secret-value/);
});

test('keys pasted on the admin page: saved in secrets.json (mode 600), not in the database, never sent back, removed when unused', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const tutor = createTutor({ store, solutions, now, providerFor: scripted });
  const key = 'sk-ant-pasted-0123456789-wxyz';
  tutor.save({ ...DEFAULT_SETTINGS, primary: { kind: 'anthropic', model: 'claude-haiku-5-5', key_env: '', api_key: key } });
  const file = path.join(dir, 'secrets.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(fs.readFileSync(file, 'utf8').includes(key));
  const dbText = JSON.stringify(store.setting('ai'));
  assert.doesNotMatch(dbText, /pasted/);
  const pub = tutor.publicSettings();
  assert.deepEqual([pub.primary.key_set, pub.primary.key_source, pub.primary.key_hint], [true, 'saved', '…wxyz']);
  assert.doesNotMatch(JSON.stringify(pub), /pasted/);
  assert.equal(tutor.siteStatus().available, true, 'the saved key makes Claude usable');

  // saving the page again without retyping keeps the key; switching the provider away forgets it
  tutor.save(pub);
  assert.equal(tutor.publicSettings().primary.key_source, 'saved');
  tutor.save({ ...pub, primary: { kind: 'none' } });
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /pasted/);
});

test('a local model as the backup answers while Claude has no key, then becomes the fallback once a key is added', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const tutor = tutorWith({ ...DEFAULT_SETTINGS, fallback: LOCAL });
  assert.deepEqual(tutor.kidStatus(store.user(kid)), { available: true, remaining: 4000, local: true, tier: 'basic', home: null });
  await ask(tutor);
  assert.equal(calls.at(-1).p.model, 'local-model');
  process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
  await ask(tutor);
  assert.equal(calls.at(-1).p.model, 'claude-opus-5-5');
});
