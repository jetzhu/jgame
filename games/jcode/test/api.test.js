// The API over HTTP against a real server.js with a fresh database: setup link → admin, families, kids on a trusted
// device, attempts and progress, isolation, lockouts, CSRF and cookie flags.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { startServer } from './helpers.js';

const dir = path.dirname(path.dirname(new URL(import.meta.url).pathname));
let srv;
before(async () => {
  srv = await startServer();
});
after(() => srv.stop());

/** A browser-like client with a cookie jar. */
function client(extraHeaders = {}) {
  const jar = new Map();
  const c = {
    jar,
    last: null,
    async req(method, p, body, headers = {}) {
      const res = await fetch(srv.base + p, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
          ...extraHeaders,
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      c.last = res;
      for (const sc of res.headers.getSetCookie()) {
        const [kv] = sc.split(';');
        const [k, v] = kv.split('=');
        if (/Max-Age=0/.test(sc)) jar.delete(k);
        else jar.set(k, v);
      }
      const data = await res.json().catch(() => null);
      return { status: res.status, ...data };
    },
    get: (p) => c.req('GET', p),
    post: (p, b = {}, h) => c.req('POST', p, b, h),
    put: (p, b = {}) => c.req('PUT', p, b),
    del: (p) => c.req('DELETE', p),
  };
  return c;
}

const admin = (...args) =>
  execFileSync(process.execPath, ['scripts/admin.mjs', ...args], { cwd: dir, env: { ...process.env, JCODE_DATA: srv.data, JCODE_URL: 'http://x/jcode/' }, encoding: 'utf8' });
const tokenFrom = (out) => out.match(/#\/invite\/([\w-]+)/)[1];

const parent = client();
const kidDevice = client();
let learnerId;

test('setup link creates the admin account and family, once', async () => {
  const token = tokenFrom(admin('setup'));
  assert.equal((await parent.get(`/api/invite/${token}`)).kind, 'admin');
  const bad = await parent.post(`/api/invite/${token}`, { family_name: 'Zhu', username: 'mom', password: 'short' });
  assert.equal(bad.error, 'bad_password');
  const r = await parent.post(`/api/invite/${token}`, { family_name: 'Test family', username: 'Parent1', password: 'correct horse', name: 'Dad' });
  assert.equal(r.status, 200);
  assert.equal(r.user.role, 'admin');
  assert.equal(r.user.username, 'parent1');
  assert.ok(parent.jar.has('jcode_sid'));
  assert.equal((await parent.get('/api/me')).user.family.name, 'Test family');
  const again = await client().post(`/api/invite/${token}`, { family_name: 'X', username: 'other', password: 'correct horse' });
  assert.equal(again.error, 'invite_invalid', 'a link works once');
  assert.match(admin('list'), /Test family: parents parent1, 0 learner/);
});

test('cookies: HttpOnly, SameSite=Strict, Path=/ locally; no password hash anywhere in responses', async () => {
  const c = client();
  await c.post('/api/login', { username: 'parent1', password: 'correct horse' });
  const sc = c.last.headers.getSetCookie()[0];
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /SameSite=Strict/);
  assert.match(sc, /Path=\//);
  assert.doesNotMatch(sc, /Secure/);
  const me = await c.get('/api/me');
  assert.ok(!JSON.stringify(me).includes('scrypt'));
});

test('parents add learners; PINs are checked', async () => {
  assert.equal((await parent.post('/api/learners', { name: 'Leo', avatar: '🦊', pin: '12' })).error, 'bad_pin');
  assert.equal((await parent.post('/api/learners', { name: 'Leo', avatar: 'x', pin: '1234' })).error, 'bad_avatar');
  const r = await parent.post('/api/learners', { name: 'Leo', avatar: '🦊', pin: '2468', grade: 5, locale: 'en' });
  learnerId = r.learner.id;
  assert.equal(r.learner.name, 'Leo');
  const fam = await parent.get('/api/family');
  assert.deepEqual(fam.learners.map((l) => l.name), ['Leo']);
  assert.equal(fam.device_trusted, false);
});

test('kids sign in only on a device a parent trusted, with a PIN, and PIN guessing locks', async () => {
  assert.equal((await kidDevice.post('/api/login/pin', { learner_id: learnerId, pin: '2468' })).error, 'device_not_trusted');
  assert.equal((await kidDevice.get('/api/me')).device, null);
  // a parent signs in on the kid's computer and trusts it, then signs out
  await kidDevice.post('/api/login', { username: 'parent1', password: 'correct horse' });
  assert.equal((await kidDevice.post('/api/device')).device_trusted, true);
  await kidDevice.post('/api/logout');
  const me = await kidDevice.get('/api/me');
  assert.equal(me.user, null);
  assert.deepEqual(me.device.learners, [{ id: learnerId, name: 'Leo', avatar: '🦊' }]);
  for (let i = 0; i < 5; i++) assert.equal((await kidDevice.post('/api/login/pin', { learner_id: learnerId, pin: '0000' })).error, 'wrong_pin');
  const locked = await kidDevice.post('/api/login/pin', { learner_id: learnerId, pin: '2468' });
  assert.equal(locked.error, 'locked');
  assert.ok(locked.retry_after_s > 0);
  // the parent resets the PIN, which also clears the lock
  await parent.put(`/api/learners/${learnerId}`, { pin: '1357' });
  const ok = await kidDevice.post('/api/login/pin', { learner_id: learnerId, pin: '1357' });
  assert.equal(ok.user.role, 'learner');
  assert.equal((await kidDevice.get('/api/family')).error, 'parents_only');
});

test('attempts update progress; the parent sees them with the code', async () => {
  const r1 = await kidDevice.post('/api/attempts', { challenge_id: 'types-quotes-01', outcome: 'wrong', tags: ['types.quoted_number', 'not.a.tag'], hints: 0, choice: 'int' });
  assert.equal(r1.status, 200);
  assert.deepEqual(r1.challenge_status, { tries: 1, solved: false, first: false, hints: 0, revealed: false });
  const r2 = await kidDevice.post('/api/attempts', { challenge_id: 'types-quotes-01', outcome: 'solved', hints: 1, choice: 'str' });
  assert.equal(r2.status, 200);
  await kidDevice.post('/api/attempts', { challenge_id: 'types-quotes-04', outcome: 'solved', code: 'print("Hello", name)', passed: 3, total: 3 });
  const p = await kidDevice.get('/api/progress');
  assert.deepEqual(p.c['types-quotes-01'], { tries: 2, solved: true, first: false, hints: 1, revealed: false });
  assert.equal(p.c['types-quotes-04'].first, true);
  assert.ok(['attempted', 'familiar'].includes(p.states['types.quotes'].level));
  assert.equal(p.states['types.quotes'].misc['types.quoted_number'], 1);
  assert.equal(p.history.length, 3);
  assert.equal((await kidDevice.post('/api/attempts', { challenge_id: 'nope', outcome: 'solved' })).error, 'unknown_challenge');
  const view = await parent.get(`/api/learners/${learnerId}`);
  assert.equal(view.learner.solved, 2);
  assert.equal(view.activity.attempts[0].code, 'print("Hello", name)');
  assert.deepEqual(view.activity.attempts.at(-1).tags, ['types.quoted_number'], 'unknown tags are dropped');
  assert.ok(view.activity.levels.length >= 1);
  // each challenge tried, newest first, and one challenge's tries with what the site told the child
  assert.deepEqual(
    view.challenges.map((c) => [c.challenge_id, c.n, c.last_outcome, !!c.solved_at]),
    [
      ['types-quotes-04', 1, 'solved', true],
      ['types-quotes-01', 2, 'solved', true],
    ],
  );
  const one = await parent.get(`/api/learners/${learnerId}/challenges/types-quotes-01`);
  assert.deepEqual(one.attempts.map((a) => [a.outcome, a.choice, a.tags]), [['wrong', 'int', ['types.quoted_number']], ['solved', 'str', []]], 'oldest first');
  assert.deepEqual(one.status, { tries: 2, solved: true, first: false, hints: 1, revealed: false });
  assert.deepEqual(one.tutor, []);
  assert.equal((await parent.get(`/api/learners/${learnerId}/challenges/..%2F..%2Fetc`)).error, 'not_found');
  assert.equal((await kidDevice.get(`/api/learners/${learnerId}/challenges/types-quotes-01`)).error, 'parents_only');
});

test('progress made before signing in can be imported', async () => {
  const t0 = Date.now() - 86400000;
  const r = await kidDevice.post('/api/import', {
    attempts: [
      { challenge_id: 'var-assign-01', outcome: 'solved', tags: [], hints: 0, at: t0 },
      { challenge_id: 'var-assign-02', outcome: 'wrong', tags: ['var.order'], hints: 0, at: t0 + 1000 },
      { challenge_id: 'bogus', outcome: 'solved', at: t0 },
    ],
  });
  assert.equal(r.imported, 2);
  assert.ok(r.progress.c['var-assign-01'].solved);
  assert.equal(r.progress.history.length, 5);
  assert.equal(r.progress.history[0].challenge_id, 'var-assign-01', 'replayed in time order');
});

test('kids keep their playground programs on their account', async () => {
  assert.deepEqual((await kidDevice.get('/api/programs')).programs, []);
  const made = await kidDevice.post('/api/programs', { name: '  Dice game  ', code: 'import random\n', example: 'dice' });
  assert.equal(made.program.name, 'Dice game');
  assert.equal(made.program.example, 'dice');
  assert.equal((await kidDevice.post('/api/programs', { code: 'x', example: '../etc' })).program.example, null, 'example ids are checked');
  const id = made.program.id;
  const saved = await kidDevice.put(`/api/programs/${id}`, { code: 'print("6")\n' });
  assert.equal(saved.program.code, 'print("6")\n');
  assert.equal(saved.program.name, 'Dice game');
  assert.equal((await kidDevice.put(`/api/programs/${id}`, { name: 'Dice' })).program.code, 'print("6")\n', 'a rename keeps the code');
  assert.equal((await kidDevice.put(`/api/programs/${id}`, { code: 'x'.repeat(50001) })).error, 'program_too_long');
  assert.equal((await kidDevice.put('/api/programs/99999', { code: 'x' })).error, 'unknown_program');
  assert.equal((await parent.get('/api/programs')).error, 'learners_only');
  assert.equal((await kidDevice.get('/api/programs')).programs.length, 2);
  assert.equal((await kidDevice.del(`/api/programs/${id}`)).ok, true);
  assert.equal((await kidDevice.del(`/api/programs/${id}`)).error, 'unknown_program');
  assert.equal((await kidDevice.get('/api/programs')).programs.length, 1);
});

test('families are isolated from each other', async () => {
  const other = client();
  // inviting (like the site settings and reset links) needs "confirm it's you" first
  assert.equal((await parent.post('/api/admin/invites')).error, 'sudo_required');
  assert.equal((await parent.get('/api/me/sudo')).until, 0);
  assert.equal((await parent.post('/api/me/sudo', { password: 'nope' })).error, 'wrong_password');
  assert.ok((await parent.post('/api/me/sudo', { password: 'correct horse' })).until > Date.now());
  const invite = (await parent.post('/api/admin/invites')).token;
  const r = await other.post(`/api/invite/${invite}`, { family_name: 'Other family', username: 'otherparent', password: 'another pass' });
  assert.equal(r.user.role, 'parent');
  assert.equal((await other.get(`/api/learners/${learnerId}`)).error, 'no_such_learner');
  assert.equal((await other.get(`/api/learners/${learnerId}/challenges/types-quotes-01`)).error, 'no_such_learner');
  assert.equal((await other.put(`/api/learners/${learnerId}`, { pin: '9999' })).error, 'no_such_learner');
  assert.deepEqual((await other.get('/api/family')).learners, []);
  assert.equal((await other.post('/api/admin/invites')).error, 'admins_only');
  assert.equal((await parent.get('/api/admin/families')).families.length, 2);
});

test('password guessing locks the account for a while', async () => {
  const c = client({ 'X-Forwarded-For': '203.0.113.9' });
  for (let i = 0; i < 8; i++) assert.equal((await c.post('/api/login', { username: 'otherparent', password: 'nope nope' })).error, 'wrong_login');
  assert.equal((await c.post('/api/login', { username: 'otherparent', password: 'another pass' })).error, 'locked');
  assert.equal((await client().post('/api/login', { username: 'nobody', password: 'whatever1' })).error, 'wrong_login');
});

test('cross-site requests are refused; reset links set a new password and end sessions', async () => {
  const r = await parent.post('/api/learners', { name: 'X', avatar: '🦊', pin: '1234' }, { Origin: 'https://evil.example' });
  assert.equal(r.error, 'bad_origin');
  const token = tokenFrom(admin('reset', 'parent1'));
  assert.equal((await client().get(`/api/invite/${token}`)).username, 'parent1');
  await client().post(`/api/invite/${token}`, { password: 'brand new pass' });
  assert.equal((await parent.get('/api/family')).error, 'signed_out', 'old sessions ended');
  assert.equal((await client().post('/api/login', { username: 'parent1', password: 'brand new pass' })).user.role, 'admin');
});

test('behind Caddy: Secure cookies with the /jcode/ path', async () => {
  const s2 = await startServer({ JCODE_BASE: '/jcode' });
  try {
    const res = await fetch(`${s2.base}/api/logout`, { method: 'POST', headers: { 'X-Forwarded-Proto': 'https' } });
    const sc = res.headers.getSetCookie()[0];
    assert.match(sc, /Path=\/jcode\//);
    assert.match(sc, /Secure/);
  } finally {
    await s2.stop();
  }
});
