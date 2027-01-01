// Whose AI answers a family's Coach questions: the family's own key first (their money and their monthly limit, not
// the site's), the site's paid AI only for families with a Site plan (or everyone, if the admin chose so), then the
// Basic tutor behind a fair queue; the family's home AI through the kid's browser (no reference solution sent there);
// families' providers can't point at private addresses; saved keys are encrypted at rest when there is a key file.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../src/server/store.js';
import { createTutor, cleanFamily, FairGate, DEFAULT_SETTINGS } from '../src/server/ai/tutor.js';
import { assertPublic, publicHostProblem } from '../src/server/ai/providers.js';
import { Secrets, makeKeyFile } from '../src/server/ai/secrets.js';
import { homeUrlProblem } from '../src/client/home-ai.js';
import { loadContent } from '../src/content/load.js';
import { compile } from '../src/content/validate.js';
import { tempDir } from './support/cleanup.mjs';
import { startServer, makeClient, adminCli } from './helpers.js';

const raw = loadContent();
const content = compile(raw);
const solutions = Object.fromEntries(raw.challenges.filter((c) => c.solution).map((c) => [c.id, c.solution]));
const CH = 'io-input-02';
const solutionEn = (typeof solutions[CH] === 'object' ? solutions[CH].en : solutions[CH]).trim();

let dir, store, fid, kid, calls, t, secrets;
const now = () => t;
const GOOD = 'What type does `input()` give you? Try printing `type(x)`.';
const scripted = (p) => ({
  async complete(req) {
    calls.push({ p, ...req });
    if (p.slow) await new Promise((r) => setTimeout(r, p.slow));
    return { text: GOOD, model: p.model, usage: { input: 1000, output: 100, cache_read: 0, cache_write: 0 } };
  },
});
const CLOUD = { kind: 'anthropic', model: 'claude-opus-5-5', key_env: 'ANTHROPIC_API_KEY', price_in: 4, price_out: 20 };
const LOCAL = { kind: 'openai', model: 'local-model', base_url: 'http://192.168.1.5:11434/v1', local: true };
const tutorWith = (settings) => {
  store.setSetting('ai', { ...DEFAULT_SETTINGS, ...settings });
  return createTutor({ store, solutions, now, providerFor: scripted, secrets });
};
const ask = (tutor, extra = {}) =>
  tutor.ask(store.user(kid), { challenge_id: CH, question: 'I am stuck', code: 'x = input()\nprint(x + 1)\n', tags: [], hints_seen: 1, locale: 'en', ...extra });

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
  dir = tempDir('family-ai');
  t = new Date(2026, 11, 10, 15, 0).getTime();
  store = new Store(dir, content, { now });
  secrets = new Secrets(null);
  fid = store.createFamily('F');
  kid = store.createUser({ family_id: fid, role: 'learner', display_name: 'Secretname', avatar: '🦊' });
  calls = [];
});
afterEach(() => {
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.ANTHROPIC_API_KEY;
});

test('Site plan: without one a family gets the Basic tutor; with one, the paid AI until the allowance is used; -1 has no limit', async () => {
  const tutor = tutorWith({ primary: CLOUD, fallback: LOCAL });
  assert.equal(tutor.kidStatus(store.user(kid)).tier, 'basic');
  assert.equal((await ask(tutor)).tier, 'basic');
  tutor.setPlan(fid, 2);
  assert.equal(tutor.kidStatus(store.user(kid)).tier, 'plan');
  assert.equal((await ask(tutor)).tier, 'plan');
  assert.equal((await ask(tutor)).tier, 'plan');
  assert.equal((await ask(tutor)).tier, 'basic', 'the allowance is used up');
  assert.equal(tutor.familyView(fid).plan.used, 2);
  tutor.setPlan(fid, -1);
  assert.equal((await ask(tutor)).tier, 'plan');
  assert.throws(() => tutor.setPlan(fid, -5), /bad_plan/);
  // "every family" uses the paid AI with no plan
  tutor.setPlan(fid, null);
  const all = tutorWith({ primary: CLOUD, fallback: LOCAL, cloud_for: 'all' });
  assert.equal((await ask(all)).tier, 'plan');
  // ...except a family whose plan is set to 0
  all.setPlan(fid, 0);
  assert.equal((await ask(all)).tier, 'basic');
  // a site with only a paid AI: a family without a plan is told Coach is resting, not that a daily limit is reached
  all.setPlan(fid, null);
  assert.equal(tutorWith({ primary: CLOUD }).kidStatus(store.user(kid)).reason, 'budget');
});

test("the family's own key answers first: their cost, not the site's; their monthly limit; then the site's AI", async () => {
  const tutor = tutorWith({ primary: CLOUD, fallback: LOCAL });
  const view = tutor.saveFamily(fid, { mode: 'own', own: { kind: 'anthropic', model: 'claude-sonnet-5-5', api_key: 'sk-ant-family-0123456789-WXYZ' }, own_cap_usd: 0.05 });
  assert.equal(view.mode, 'own');
  assert.equal(view.own.key_hint, '…WXYZ');
  assert.doesNotMatch(JSON.stringify(view), /family-0123456789/);
  assert.equal(view.own.price_in, 2, 'Claude prices filled in from the model');
  const r = await ask(tutor);
  assert.equal(r.tier, 'own');
  assert.equal(calls.at(-1).p.model, 'claude-sonnet-5-5');
  assert.equal(store.aiCost(0), 0, "the site's spending doesn't include the family's own key");
  assert.ok(store.familyOwnCost(fid, 0) > 0);
  // 1000 in + 100 out on Sonnet = $0.003 a question: past $0.05 the family's key stops
  for (let i = 0; i < 20; i++) await ask(tutor);
  assert.ok(store.familyOwnCost(fid, 0) >= 0.05);
  assert.equal((await ask(tutor)).tier, 'basic', 'over their own limit: the Basic tutor answers');
  // keeping the key when saving again, and removing it
  assert.equal(tutor.saveFamily(fid, { mode: 'own', own: { kind: 'anthropic', model: 'claude-haiku-5-5' }, own_cap_usd: null }).own.key_set, true);
  assert.equal(tutor.saveFamily(fid, { mode: 'basic', own: { kind: 'anthropic', model: 'claude-haiku-5-5', key_ref: '' } }).own.key_set, false);
  assert.deepEqual(
    Object.keys(secrets.map).filter((k) => k.startsWith('f_')),
    [],
    'a removed key is forgotten',
  );
});

test("a family's own provider: a cloud service only (https, public address), never an environment variable", async () => {
  const blocked = ['http://api.example.com/v1', 'https://10.0.0.7:8001/v1', 'https://localhost:3102', 'https://192.168.0.9/v1', 'https://router.lan/v1', 'https://[::1]/v1'];
  // IPv6 forms that carry a private IPv4 address, and old or local IPv6 ranges
  blocked.push('https://[::7f00:1]/', 'https://[::ffff:0:7f00:1]/', 'https://[2002:7f00:1::]/', 'https://[fec0::1]/', 'https://[2001:0:4136:e378::1]/', 'https://[fd00::5]/');
  for (const base_url of blocked)
    assert.throws(() => cleanFamily({ mode: 'own', own: { kind: 'openai', model: 'm', base_url } }), /bad_provider: base_url_/, base_url);
  const ok = cleanFamily({ mode: 'own', own: { kind: 'openai', model: 'm', base_url: 'https://openrouter.ai/api/v1', key_env: 'ANTHROPIC_API_KEY', local: true } });
  assert.equal(ok.own.key_env, '');
  assert.equal(ok.own.local, false, 'never counted as a free local model');
  assert.throws(() => cleanFamily({ mode: 'own', own: { kind: 'mock', model: 'm' } }), /bad_provider/);
  assert.throws(() => cleanFamily({ mode: 'home', home: { base_url: 'http://localhost:11434/v1', model: '' } }), /home_model/);
  assert.equal(publicHostProblem('https://api.openai.com/v1'), null);
  // a key typed with a refused address isn't kept
  const tutor = tutorWith({});
  assert.throws(() => tutor.saveFamily(fid, { mode: 'own', own: { kind: 'openai', model: 'm', base_url: 'https://10.0.0.7/v1', api_key: 'sk-should-not-be-kept' } }), /bad_provider/);
  assert.ok(!Object.values(secrets.map).includes('sk-should-not-be-kept'));
  // checked again when called, by where the name resolves then
  await assert.rejects(
    assertPublic('https://sneaky.example.com/v1', async () => [{ address: '10.0.0.7', family: 4 }]),
    /private/,
  );
  await assert.rejects(
    assertPublic('https://sneaky.example.com/v1', async () => [{ address: '::ffff:127.0.0.1', family: 6 }]),
    /private/,
  );
  await assertPublic('https://api.example.com/v1', async () => [{ address: '93.184.216.34', family: 4 }]);
});

test('the Basic tutor queue: a few at a time, the family that used it least goes first, a long wait gets the hint', async () => {
  const gate = new FairGate({ limit: () => 2 });
  const a = await gate.acquire();
  const b = await gate.acquire();
  assert.deepEqual(gate.status, { running: 2, waiting: 0, concurrency: 2 });
  const order = [];
  const heavy = gate.acquire({ used: 50, maxWaitMs: 1000 }).then((s) => (order.push('heavy'), s));
  const light = gate.acquire({ used: 1, maxWaitMs: 1000 }).then((s) => (order.push('light'), s));
  await assert.rejects(gate.acquire({ used: 0, maxWaitMs: 0 }), /busy/);
  a.release();
  a.release(); // twice is harmless
  (await light).release();
  b.release();
  (await heavy).release();
  assert.deepEqual(order, ['light', 'heavy']);
  assert.equal(gate.status.running, 0);
  const x = await gate.acquire();
  const y = await gate.acquire();
  await assert.rejects(gate.acquire({ maxWaitMs: 30 }), /busy/);
  x.release();
  y.release();
  assert.deepEqual(gate.status, { running: 0, waiting: 0, concurrency: 2 });
  // in the tutor: with no room and no waiting allowed, the kid gets the written hint at once
  const tutor = tutorWith({ primary: { ...LOCAL, slow: 200 }, basic_concurrency: 1, basic_max_wait_s: 0 });
  const first = ask(tutor);
  const second = await ask(tutor, { question: 'me too' });
  assert.deepEqual([second.source, second.reason], ['hint', 'busy']);
  assert.equal((await first).source, 'ai');
  assert.equal(store.familyBusyCount(fid, 0), 1);
  assert.equal(tutor.usage().families[0].busy, 1);
});

test("home AI: the browser gets the request without the reference solution; the reply is checked and logged as the family's", async () => {
  const tutor = tutorWith({ primary: LOCAL });
  tutor.saveFamily(fid, { mode: 'home', home: { base_url: 'http://localhost:11434/v1', model: 'qwen3:8b' } });
  const st = tutor.kidStatus(store.user(kid));
  assert.deepEqual(st.home, { base_url: 'http://localhost:11434/v1', model: 'qwen3:8b' });
  const q = { challenge_id: CH, question: 'help', code: 'x = input()', tags: [], hints_seen: 0, locale: 'en' };
  const req = tutor.prepareHome(store.user(kid), q);
  assert.equal(req.model, 'qwen3:8b');
  const sent = JSON.stringify(req);
  assert.doesNotMatch(sent, /reference_solution/);
  assert.ok(!sent.includes(solutionEn.split('\n').find((l) => l.trim().length > 12).trim()), 'no solution line');
  assert.doesNotMatch(sent, /Secretname/);
  // a good reply
  const r = tutor.finishHome(store.user(kid), req.token, { text: GOOD, model: 'qwen3:8b', latency_ms: 900 });
  assert.deepEqual([r.source, r.tier], ['ai', 'home']);
  assert.equal(tutor.finishHome(store.user(kid), req.token, { text: GOOD }), null, 'a request is answered once');
  const thread = store.tutorThread(kid, CH, 0, 10);
  assert.deepEqual(
    thread.map((m) => [m.role, m.tier]),
    [
      ['kid', null],
      ['coach', 'home'],
    ],
  );
  assert.deepEqual(store.tutorCount(kid, 0), { cloud: 0, local: 0, own: 0, home: 1 });
  // a leaking reply: one stricter retry, then a hint
  const req2 = tutor.prepareHome(store.user(kid), { ...q, question: 'again' });
  const leak = `Here:\n\`\`\`python\n${solutionEn}\n\`\`\``;
  const retry = tutor.finishHome(store.user(kid), req2.token, { text: leak });
  assert.ok(retry.retry.messages.at(-1).content.includes('solution_leak'));
  const hinted = tutor.finishHome(store.user(kid), req2.token, { text: leak });
  assert.deepEqual([hinted.source, hinted.reason], ['hint', 'guard']);
  // someone else's token
  const other = store.createUser({ family_id: fid, role: 'learner', display_name: 'Two', avatar: '🐼' });
  const req3 = tutor.prepareHome(store.user(kid), q);
  assert.equal(tutor.finishHome(store.user(other), req3.token, { text: GOOD }), null);
  // a family without a home AI gets nothing to send
  tutor.saveFamily(fid, { mode: 'basic' });
  assert.equal(tutor.prepareHome(store.user(kid), q), null);
});

test('secrets: encrypted at rest with a key file; a plain file is encrypted on start; no key, never overwritten', () => {
  const d = tempDir('secrets');
  const keyFile = path.join(d, 'keys', 'secret.key');
  const plain = new Secrets(d, { keyFile: null, fallbackKeyFile: null });
  const ref = plain.add('sk-ant-very-secret-value-1234', 'f');
  assert.match(fs.readFileSync(path.join(d, 'secrets.json'), 'utf8'), /very-secret/);
  assert.equal(makeKeyFile(keyFile), true);
  assert.equal(makeKeyFile(keyFile), false, 'never replaced');
  assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600);
  const enc = new Secrets(d, { keyFile });
  assert.equal(enc.encrypted, true);
  const text = fs.readFileSync(path.join(d, 'secrets.json'), 'utf8');
  assert.doesNotMatch(text, /very-secret/);
  assert.equal(JSON.parse(text).v, 2);
  assert.equal(new Secrets(d, { keyFile }).get(ref), 'sk-ant-very-secret-value-1234');
  assert.equal(new Secrets(d, { keyFile: null, fallbackKeyFile: keyFile }).get(ref), 'sk-ant-very-secret-value-1234', 'the admin tool finds the key');
  const locked = new Secrets(d, { keyFile: null, fallbackKeyFile: null });
  assert.equal(locked.locked, true);
  assert.throws(() => locked.add('x'), /secrets_locked/);
  assert.equal(new Secrets(d, { keyFile }).get(ref), 'sk-ant-very-secret-value-1234', 'still readable');
  // the wrong key (a new key file): nothing opens, and nothing is overwritten
  const otherKey = path.join(d, 'keys', 'other.key');
  makeKeyFile(otherKey);
  const wrong = new Secrets(d, { keyFile: otherKey });
  assert.equal(wrong.locked, true);
  assert.throws(() => wrong.add('x'), /secrets_locked/);
  assert.equal(new Secrets(d, { keyFile }).get(ref), 'sk-ant-very-secret-value-1234', 'the right key still opens it');
  // a damaged file is never replaced by one without the saved secrets
  const d2 = tempDir('secrets');
  fs.writeFileSync(path.join(d2, 'secrets.json'), '{ not json');
  assert.throws(() => new Secrets(d2, { keyFile: null, fallbackKeyFile: null }).add('x'), /secrets_locked/);
  assert.equal(fs.readFileSync(path.join(d2, 'secrets.json'), 'utf8'), '{ not json');
  // the admin tool only reads: a plain file stays as it is
  const p3 = new Secrets(d2 + '-plain', { keyFile: null, fallbackKeyFile: null });
  fs.mkdirSync(d2 + '-plain', { recursive: true });
  const r3 = p3.add('plain-value-5678', 'k');
  assert.equal(new Secrets(d2 + '-plain', { keyFile, migrate: false }).get(r3), 'plain-value-5678');
  assert.match(fs.readFileSync(path.join(d2 + '-plain', 'secrets.json'), 'utf8'), /plain-value/, 'not rewritten');
  for (const x of [d, d2, d2 + '-plain']) fs.rmSync(x, { recursive: true, force: true });
});

test('over HTTP: any parent of the family sets it after "confirm it\'s you"; the key never comes back; the admin gives plans', async () => {
  const srv = await startServer({ JCODE_AI_MOCK: '1' });
  try {
    const admin = makeClient(srv.base);
    const tok = adminCli(srv.data, 'setup').match(/#\/invite\/([\w-]+)/)[1];
    await admin.post(`/api/invite/${tok}`, { family_name: 'A', username: 'admin1', password: 'correct horse' });
    const mom = makeClient(srv.base);
    const inv = adminCli(srv.data, 'invite').match(/#\/invite\/([\w-]+)/)[1];
    await mom.post(`/api/invite/${inv}`, { family_name: 'B', username: 'mom1', password: 'battery staple' });
    const view = await mom.get('/api/family/ai');
    assert.equal(view.mode, 'basic');
    const own = { kind: 'mock', model: 'mock-1', api_key: 'sk-family-secret-000-ABCD' };
    assert.equal((await mom.put('/api/family/ai', { mode: 'own', own })).error, 'sudo_required');
    await mom.post('/api/me/sudo', { password: 'battery staple' });
    assert.equal((await mom.put('/api/family/ai', { mode: 'own', own: { kind: 'openai', model: 'm', base_url: 'https://10.0.0.1/v1' } })).error, 'bad_provider');
    const saved = await mom.put('/api/family/ai', { mode: 'own', own });
    assert.equal(saved.own.key_hint, '…ABCD');
    assert.doesNotMatch(JSON.stringify(await mom.get('/api/family/ai')), /family-secret/);
    assert.equal((await mom.post('/api/family/ai/test', { provider: own })).ok, true);
    assert.equal((await mom.put('/api/admin/families/1/plan', { plan_monthly: 10 })).error, 'admins_only');
    // the admin's view: each family's source and use; giving a plan
    await admin.post('/api/me/sudo', { password: 'correct horse' });
    const fams = (await admin.get('/api/admin/ai')).usage.families;
    assert.deepEqual(
      fams.map((f) => [f.name, f.mode]),
      [
        ['A', 'basic'],
        ['B', 'own'],
      ],
    );
    const r = await admin.put(`/api/admin/families/${fams[0].family_id}/plan`, { plan_monthly: 300 });
    assert.equal(r.usage.families[0].plan_monthly, 300);
    assert.equal((await admin.put(`/api/admin/families/${fams[0].family_id}/plan`, { plan_monthly: 'lots' })).error, 'bad_plan');
    assert.doesNotMatch(fs.readFileSync(path.join(srv.data, 'jcode.db')).toString('latin1'), /family-secret/);
  } finally {
    srv.stop();
  }
});

test('home AI address: from an https page, http works only for this computer (the browser blocks the rest)', () => {
  assert.equal(homeUrlProblem('http://localhost:1234/v1', 'https:'), null);
  assert.equal(homeUrlProblem('http://127.0.0.1:11434/v1', 'https:'), null);
  assert.equal(homeUrlProblem('http://[::1]:11434/v1', 'https:'), null);
  assert.equal(homeUrlProblem('http://10.0.0.7:8001/v1', 'https:'), 'mixed');
  assert.equal(homeUrlProblem('http://pc.lan:1234/v1', 'https:'), 'mixed');
  assert.equal(homeUrlProblem('https://pc.example.com/v1', 'https:'), null);
  assert.equal(homeUrlProblem('http://10.0.0.7:8001/v1', 'http:'), null, 'a plain-http page (local testing) may');
  assert.equal(homeUrlProblem('ftp://x/v1', 'https:'), 'invalid');
  assert.equal(homeUrlProblem('', 'https:'), 'invalid');
});
