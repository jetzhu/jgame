// Signing in to the site's mail account with Microsoft or Google (mail-oauth.js), and sending through their APIs:
// the sign-in steps against a pretend Microsoft and Google, what is kept (tokens in the secrets file only), renewing
// and rotating tokens, and the routes (admin and "confirm it's you" only; Google's callback by its one-use state).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, makeClient, adminCli } from './helpers.js';
import { Store } from '../src/server/store.js';
import { Secrets } from '../src/server/ai/secrets.js';
import { createMailer } from '../src/server/mail.js';
import { createOAuth, accountOf } from '../src/server/mail-oauth.js';
import { tempDir } from './support/cleanup.mjs';

const content = JSON.parse(fs.readFileSync(new URL('../public/content.json', import.meta.url)));
const MS_ID = '11111111-2222-3333-4444-555555555555';
const G_ID = '1234567890-abc.apps.googleusercontent.com';
const idToken = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

/** A pretend Microsoft and Google: answers by URL with what `script` says, and records every request. */
function fakeNet(script) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const body = typeof init.body === 'string' ? init.body : '';
    const form = /x-www-form-urlencoded/.test(init.headers?.['Content-Type'] || '') ? Object.fromEntries(new URLSearchParams(body)) : null;
    const call = { url: String(url), headers: init.headers || {}, body, form };
    calls.push(call);
    const [status, data] = (await script(call, calls)) || [404, { error: 'not_found' }];
    return { status, ok: status >= 200 && status < 300, text: async () => (data === undefined ? '' : JSON.stringify(data)) };
  };
  return { fetch, calls };
}

function setup(script) {
  const dir = tempDir('oauth');
  const clock = { t: Date.UTC(2026, 11, 9, 10) };
  const store = new Store(dir, content, { now: () => clock.t });
  const prev = process.env.JCODE_MAIL_MOCK;
  delete process.env.JCODE_MAIL_MOCK;
  const secrets = new Secrets(dir);
  const net = fakeNet(script);
  const oauth = createOAuth({ fetch: net.fetch, now: () => clock.t });
  const mailer = createMailer({ store, secrets, now: () => clock.t, oauth, transportFor: () => assert.fail('no SMTP when signed in') });
  const done = () => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
    if (prev !== undefined) process.env.JCODE_MAIL_MOCK = prev;
  };
  return { dir, clock, store, secrets, net, oauth, mailer, done };
}

test('the signed-in address comes from the id_token; anything else is refused', () => {
  assert.equal(accountOf(idToken({ email: 'site@example.com' })), 'site@example.com');
  assert.equal(accountOf(idToken({ preferred_username: 'kid.site@outlook.com' })), 'kid.site@outlook.com');
  assert.equal(accountOf(idToken({ preferred_username: 'not an address' })), '');
  assert.equal(accountOf('garbage'), '');
});

test('Microsoft: a code to type, polling no faster than asked, then the sign-in is kept in the secrets file only', async () => {
  let tokenAnswers = 0;
  const env = setup((c) => {
    if (c.url.endsWith('/common/oauth2/v2.0/devicecode')) return [200, { device_code: 'dev-1', user_code: 'ABCD1234', verification_uri: 'https://microsoft.com/devicelogin', interval: 5, expires_in: 900 }];
    if (c.url.endsWith('/common/oauth2/v2.0/token')) {
      tokenAnswers++;
      if (tokenAnswers === 1) return [400, { error: 'authorization_pending' }];
      return [200, { access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600, id_token: idToken({ preferred_username: 'site@outlook.com' }) }];
    }
    if (c.url === 'https://graph.microsoft.com/v1.0/me/sendMail') return [202, undefined];
  });
  try {
    const s = await env.oauth.start({ provider: 'microsoft', clientId: MS_ID, owner: 1 });
    assert.equal(s.user_code, 'ABCD1234');
    const dc = env.net.calls[0].form;
    assert.equal(dc.client_id, MS_ID);
    assert.match(dc.scope, /offline_access/);
    assert.match(dc.scope, /https:\/\/graph\.microsoft\.com\/Mail\.Send/);
    // too early: Microsoft isn't asked
    assert.equal((await env.oauth.poll(s.flow, 1)).status, 'pending');
    assert.equal(env.net.calls.length, 1);
    await assert.rejects(env.oauth.poll(s.flow, 2), { code: 'oauth_expired' }, "someone else's sign-in");
    env.clock.t += 5000;
    assert.equal((await env.oauth.poll(s.flow, 1)).status, 'pending');
    assert.equal(env.net.calls.at(-1).form.device_code, 'dev-1');
    env.clock.t += 5000;
    const f = await env.oauth.poll(s.flow, 1);
    assert.equal(f.status, 'done');
    assert.equal(f.result.account, 'site@outlook.com');
    env.mailer.connect(f.result);
    env.mailer.save({ ...env.mailer.settings(), enabled: true, host: '', from: '' });
    const pub = env.mailer.publicSettings();
    assert.equal(pub.auth, 'microsoft');
    assert.equal(pub.signed_in, true);
    assert.equal(pub.ready, true);
    assert.equal(pub.from_used, 'site@outlook.com');
    assert.ok(!JSON.stringify(pub).includes('rt-1'), 'the page never sees the token');
    assert.ok(!fs.readFileSync(path.join(env.dir, 'jcode.db')).includes('rt-1'), 'not in the database');
    assert.ok(fs.readFileSync(path.join(env.dir, 'secrets.json'), 'utf8').includes('rt-1'), 'in the secrets file');
    // sending: the whole message, base64, to Graph, with the access token
    await env.mailer.send({ to: 'pat@example.com', subject: 'Hello', text: 'Hi there' });
    const sent = env.net.calls.at(-1);
    assert.equal(sent.headers.Authorization, 'Bearer at-1');
    const mime = Buffer.from(sent.body, 'base64').toString('utf8');
    assert.match(mime, /^From: jcode <site@outlook\.com>/m);
    assert.match(mime, /^To: pat@example\.com/m);
    assert.match(mime, /Hi there/);
  } finally {
    env.done();
  }
});

test('Microsoft: an app for personal accounts only is retried at /consumers; known errors come back as codes', async () => {
  const env = setup((c) => {
    if (c.url.endsWith('/common/oauth2/v2.0/devicecode')) return [400, { error: 'invalid_request', error_description: 'AADSTS9002331: Application is configured for use by Microsoft Account users only. Please use the /consumers endpoint.' }];
    if (c.url.endsWith('/consumers/oauth2/v2.0/devicecode')) return [200, { device_code: 'dev-2', user_code: 'Q', interval: 1 }];
    if (c.url.endsWith('/consumers/oauth2/v2.0/token')) return [400, { error: 'invalid_client', error_description: "AADSTS7000218: The request body must contain the following parameter: 'client_assertion' or 'client_secret'." }];
  });
  try {
    const s = await env.oauth.start({ provider: 'microsoft', clientId: MS_ID, owner: 1 });
    assert.equal(s.tenant, 'consumers');
    env.clock.t += 2000;
    const f = await env.oauth.poll(s.flow, 1);
    assert.equal(f.status, 'failed');
    assert.equal(f.error.code, 'oauth_public_client', 'public client flows are off in the app registration');
    await assert.rejects(env.oauth.start({ provider: 'microsoft', clientId: 'x', owner: 1 }), { code: 'bad_client_id' });
    await assert.rejects(env.oauth.start({ provider: 'yahoo', clientId: MS_ID, owner: 1 }), { code: 'bad_provider' });
  } finally {
    env.done();
  }
});

test('Microsoft: slow_down waits longer; declined and expired end the sign-in', async () => {
  const answers = [[400, { error: 'slow_down' }], [400, { error: 'authorization_declined' }]];
  const env = setup((c) => {
    if (/devicecode$/.test(c.url)) return [200, { device_code: 'd', user_code: 'U', interval: 2 }];
    if (/token$/.test(c.url)) return answers.shift();
  });
  try {
    const s = await env.oauth.start({ provider: 'microsoft', clientId: MS_ID, owner: 1 });
    env.clock.t += 2000;
    await env.oauth.poll(s.flow, 1);
    const n = env.net.calls.length;
    env.clock.t += 2000;
    await env.oauth.poll(s.flow, 1);
    assert.equal(env.net.calls.length, n, 'waits the longer interval after slow_down');
    env.clock.t += 5000;
    assert.equal((await env.oauth.poll(s.flow, 1)).error.code, 'oauth_declined');
    const s2 = await env.oauth.start({ provider: 'microsoft', clientId: MS_ID, owner: 1 });
    env.clock.t += 16 * 60000;
    await assert.rejects(env.oauth.poll(s2.flow, 1), { code: 'oauth_expired' });
  } finally {
    env.done();
  }
});

test("Google: Google's page with PKCE, a one-use state, then the code is exchanged with the verifier", async () => {
  const env = setup((c) => {
    if (c.url === 'https://oauth2.googleapis.com/token' && c.form.grant_type === 'authorization_code')
      return [200, { access_token: 'g-at', refresh_token: 'g-rt', expires_in: 3600, id_token: idToken({ email: 'site@gmail.com' }) }];
    if (c.url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') return [200, { id: 'm1' }];
  });
  try {
    const redirect = 'https://site.example/jcode/api/mail/oauth/callback';
    await assert.rejects(env.oauth.start({ provider: 'google', clientId: G_ID, redirect, owner: 1 }), { code: 'bad_client_secret' });
    const s = await env.oauth.start({ provider: 'google', clientId: G_ID, clientSecret: 'g-secret', redirect, owner: 1 });
    const u = new URL(s.url);
    assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    const q = Object.fromEntries(u.searchParams);
    assert.equal(q.redirect_uri, redirect);
    assert.equal(q.state, s.flow);
    assert.equal(q.access_type, 'offline');
    assert.equal(q.code_challenge_method, 'S256');
    assert.match(q.scope, /auth\/gmail\.send/);
    assert.doesNotMatch(q.scope, /mail\.google\.com/, 'only permission to send');
    await assert.rejects(env.oauth.callback({ state: 'wrong', code: 'c' }), { code: 'oauth_expired' });
    const f = await env.oauth.callback({ state: s.flow, code: 'the-code' });
    assert.equal(f.status, 'done');
    const ex = env.net.calls.at(-1).form;
    assert.equal(ex.code, 'the-code');
    assert.equal(ex.client_secret, 'g-secret');
    assert.equal(crypto.createHash('sha256').update(ex.code_verifier).digest('base64url'), q.code_challenge);
    await assert.rejects(env.oauth.callback({ state: s.flow, code: 'again' }), { code: 'oauth_expired' }, 'one use');
    env.mailer.connect(f.result);
    env.mailer.save({ ...env.mailer.settings(), enabled: true });
    assert.equal(env.mailer.publicSettings().g_secret_hint, '…cret');
    await env.mailer.send({ to: 'pat@example.com', subject: 'S', text: 'T' });
    const sent = env.net.calls.at(-1);
    assert.equal(sent.headers.Authorization, 'Bearer g-at');
    assert.match(Buffer.from(JSON.parse(sent.body).raw, 'base64url').toString('utf8'), /^From: jcode <site@gmail\.com>/m);
    // a cancelled sign-in
    const s2 = await env.oauth.start({ provider: 'google', clientId: G_ID, clientSecret: 'g-secret', redirect, owner: 1 });
    assert.equal((await env.oauth.callback({ state: s2.flow, error: 'access_denied' })).error.code, 'oauth_declined');
  } finally {
    env.done();
  }
});

test('sending renews an expired access token once, keeps a rotated refresh token, and says when to sign in again', async () => {
  let refreshes = 0;
  let revoked = false;
  const env = setup((c) => {
    if (/token$/.test(c.url) && c.form.grant_type === 'refresh_token') {
      refreshes++;
      if (revoked) return [400, { error: 'invalid_grant', error_description: 'AADSTS70008: The refresh token has expired' }];
      return [200, { access_token: `at-r${refreshes}`, refresh_token: `rt-r${refreshes}`, expires_in: 3600 }];
    }
    if (/sendMail$/.test(c.url)) return [202, undefined];
  });
  try {
    env.mailer.connect({ provider: 'microsoft', clientId: MS_ID, tenant: 'common', refreshToken: 'rt-0', account: 'site@outlook.com' });
    env.mailer.save({ ...env.mailer.settings(), enabled: true });
    // no access token yet: one is fetched with the refresh token, and Microsoft's new refresh token is kept
    await env.mailer.send({ to: 'a@example.com', subject: 's', text: 't' });
    assert.equal(refreshes, 1);
    const ref1 = env.mailer.settings().oauth_token_ref;
    assert.equal(env.secrets.get(ref1), 'rt-r1');
    assert.ok(!fs.readFileSync(path.join(env.dir, 'secrets.json'), 'utf8').includes('"rt-0"'), 'the old one is forgotten');
    // the next email reuses the access token in memory
    await env.mailer.send({ to: 'a@example.com', subject: 's', text: 't' });
    assert.equal(refreshes, 1);
    // the sign-in was taken back: a clear code for the page and the recent-emails list
    revoked = true;
    env.clock.t += 2 * 3600000;
    await assert.rejects(env.mailer.send({ to: 'a@example.com', subject: 's', text: 't' }), { code: 'oauth_signin_again' });
  } finally {
    env.done();
  }
});

test('a 401 from the API renews the access token and tries once more', async () => {
  let sends = 0;
  const env = setup((c) => {
    if (/token$/.test(c.url)) return [200, { access_token: 'fresh', expires_in: 3600 }];
    if (/messages\/send$/.test(c.url)) {
      sends++;
      return c.headers.Authorization === 'Bearer fresh' && sends > 1 ? [200, {}] : [401, { error: { code: 401, message: 'Invalid Credentials' } }];
    }
  });
  try {
    env.mailer.connect({ provider: 'google', clientId: G_ID, clientSecret: 'g-secret', refreshToken: 'g-rt', account: 'site@gmail.com' });
    env.mailer.save({ ...env.mailer.settings(), enabled: true });
    await env.mailer.send({ to: 'a@example.com', subject: 's', text: 't' });
    assert.equal(sends, 2);
    const refresh = env.net.calls.filter((c) => c.form?.grant_type === 'refresh_token');
    assert.equal(refresh.length, 2, 'once for the first token, once after the 401');
    assert.equal(refresh[0].form.client_secret, 'g-secret');
  } finally {
    env.done();
  }
});

test('saving the page keeps the sign-in; signing out forgets the token but keeps the app details', async () => {
  const env = setup(() => undefined);
  try {
    env.mailer.connect({ provider: 'google', clientId: G_ID, clientSecret: 'g-secret', refreshToken: 'g-rt', account: 'site@gmail.com' });
    env.mailer.save({ enabled: true, host: 'smtp.example.com', from_name: 'Our jcode', auth: 'password', oauth_token_ref: '', oauth_account: 'evil@example.com' });
    let s = env.mailer.settings();
    assert.equal(s.auth, 'google', 'the page cannot change the sign-in by saving');
    assert.equal(s.oauth_account, 'site@gmail.com');
    assert.equal(s.from_name, 'Our jcode');
    env.mailer.disconnect();
    s = env.mailer.settings();
    assert.equal(s.auth, 'password');
    assert.equal(s.oauth_account, '');
    assert.equal(s.g_client_id, G_ID);
    assert.equal(env.mailer.googleSecret(), 'g-secret');
    assert.ok(!fs.readFileSync(path.join(env.dir, 'secrets.json'), 'utf8').includes('g-rt'), 'token forgotten');
  } finally {
    env.done();
  }
});

test('password settings: From is filled in from the user name; problems on the page come back as codes', async () => {
  const env = setup(() => undefined);
  try {
    const s = env.mailer.save({ enabled: true, host: 'smtp.example.com', user: 'site@example.com', password: 'pw-123456', from: '' });
    assert.equal(s.from, 'site@example.com');
    assert.deepEqual(await env.mailer.test({ host: 'smtp.example.com', user: 'nobody', from: '' }, 'a@example.com'), { ok: false, code: 'bad_from', message: '' });
    assert.equal((await env.mailer.test({ host: '', user: 'site@example.com' }, 'a@example.com')).code, 'bad_host');
    assert.equal((await env.mailer.test({}, 'nope')).code, 'bad_email');
  } finally {
    env.done();
  }
});

test('two emails at once after the token expired: both go out, and the newest refresh token is the one kept', async () => {
  let n = 0;
  const env = setup(async (c) => {
    if (/token$/.test(c.url)) {
      n++;
      const rt = c.form.refresh_token;
      if (!rt) return [400, { error: 'invalid_request', error_description: "AADSTS900144: must contain 'refresh_token'" }];
      return [200, { access_token: `at-${n}`, refresh_token: `rt-${n}`, expires_in: 3600 }];
    }
    if (/sendMail$/.test(c.url)) {
      await new Promise((r) => setTimeout(r, 30));
      return [202, undefined];
    }
  });
  try {
    env.mailer.connect({ provider: 'microsoft', clientId: MS_ID, tenant: 'common', refreshToken: 'rt-0', account: 'site@outlook.com' });
    env.mailer.save({ ...env.mailer.settings(), enabled: true });
    await env.mailer.send({ to: 'a@example.com', subject: 's', text: 't' });
    env.clock.t += 2 * 3600000; // the access token has expired
    const first = env.mailer.send({ to: 'a@example.com', subject: 's', text: 't' });
    await new Promise((r) => setTimeout(r, 10));
    await Promise.all([first, env.mailer.send({ to: 'b@example.com', subject: 's', text: 't' })]);
    assert.ok(env.net.calls.filter((c) => c.form?.grant_type === 'refresh_token').every((c) => c.form.refresh_token), 'never an empty refresh token');
    assert.match(env.secrets.get(env.mailer.settings().oauth_token_ref), /^rt-\d$/);
  } finally {
    env.done();
  }
});

test('a renewed refresh token is kept even when the send then fails; 403 says "not allowed to send"', async () => {
  let refreshes = 0;
  const env = setup((c) => {
    if (/token$/.test(c.url)) {
      refreshes++;
      return refreshes === 1 ? [200, { access_token: 'stale', refresh_token: 'rt-new', expires_in: 3600 }] : [500, { error: 'server_error' }];
    }
    if (/sendMail$/.test(c.url)) return c.headers.Authorization === 'Bearer stale' && refreshes === 1 ? [401, { error: { code: 'InvalidAuthenticationToken' } }] : [403, { error: { code: 'ErrorAccessDenied', message: 'Access is denied.' } }];
  });
  try {
    env.mailer.connect({ provider: 'microsoft', clientId: MS_ID, tenant: 'common', refreshToken: 'rt-old', account: 'site@outlook.com' });
    env.mailer.save({ ...env.mailer.settings(), enabled: true });
    await assert.rejects(env.mailer.send({ to: 'a@example.com', subject: 's', text: 't' }), { code: 'EOAUTH' });
    assert.equal(env.secrets.get(env.mailer.settings().oauth_token_ref), 'rt-new');
  } finally {
    env.done();
  }
  const env2 = setup((c) => {
    if (/token$/.test(c.url)) return [200, { access_token: 'ok', expires_in: 3600 }];
    if (/sendMail$/.test(c.url)) return [403, { error: { code: 'ErrorAccessDenied', message: 'Access is denied.' } }];
  });
  try {
    env2.mailer.connect({ provider: 'microsoft', clientId: MS_ID, tenant: 'common', refreshToken: 'rt', account: 'site@outlook.com' });
    env2.mailer.save({ ...env2.mailer.settings(), enabled: true });
    await assert.rejects(env2.mailer.send({ to: 'a@example.com', subject: 's', text: 't' }), (e) => e.code === 'oauth_forbidden' && /ErrorAccessDenied/.test(e.message));
  } finally {
    env2.done();
  }
});

test("the sign-in keeps its own app and tenant: a client ID saved later doesn't change where it renews", async () => {
  const env = setup((c) => {
    if (/token$/.test(c.url)) return [200, { access_token: 'ok', expires_in: 3600 }];
    if (/sendMail$/.test(c.url)) return [202, undefined];
  });
  try {
    env.mailer.connect({ provider: 'microsoft', clientId: MS_ID, tenant: 'consumers', refreshToken: 'rt', account: 'site@outlook.com' });
    env.mailer.save({ ...env.mailer.settings(), enabled: true, ms_client_id: '99999999-9999-9999-9999-999999999999', ms_tenant: 'organizations' });
    await env.mailer.send({ to: 'a@example.com', subject: 's', text: 't' });
    const refresh = env.net.calls.find((c) => c.form?.grant_type === 'refresh_token');
    assert.match(refresh.url, /\/consumers\//);
    assert.equal(refresh.form.client_id, MS_ID);
  } finally {
    env.done();
  }
});

test('a sign-in whose token is missing (a restored server) is shown as such and can be signed out', async () => {
  const env = setup(() => undefined);
  try {
    env.mailer.connect({ provider: 'microsoft', clientId: MS_ID, tenant: 'common', refreshToken: 'rt', account: 'site@outlook.com' });
    env.secrets.keepOnly([], 'o'); // the secrets file didn't come back
    const pub = env.mailer.publicSettings();
    assert.equal(pub.auth, 'microsoft');
    assert.equal(pub.signed_in, false);
    assert.equal(pub.ready, false);
    env.mailer.disconnect();
    assert.equal(env.mailer.settings().auth, 'password');
  } finally {
    env.done();
  }
});

// ------------------------------------------------------------------------------------------ over HTTP (pretend sign-in)

let srv, admin, other;
before(async () => {
  srv = await startServer({ JCODE_MAIL_MOCK: '1' });
  admin = makeClient(srv.base);
  other = makeClient(srv.base);
  const token = adminCli(srv.data, 'setup').match(/#\/invite\/([\w-]+)/)[1];
  await admin.post(`/api/invite/${token}`, { family_name: 'F', username: 'admin1', password: 'correct horse' });
});
after(() => srv.stop());

test('HTTP: signing in needs the admin and "confirm it\'s you"; Microsoft then Google; the token never reaches the page', async () => {
  assert.equal((await admin.post('/api/admin/mail/oauth/start', { provider: 'microsoft', client_id: MS_ID })).error, 'sudo_required');
  assert.equal((await other.post('/api/admin/mail/oauth/start', { provider: 'microsoft', client_id: MS_ID })).status, 401);
  await admin.post('/api/me/sudo', { password: 'correct horse' });
  const s = await admin.post('/api/admin/mail/oauth/start', { provider: 'microsoft', client_id: MS_ID });
  assert.equal(s.user_code, 'MOCK1234');
  assert.equal((await admin.post('/api/admin/mail/oauth/poll', { flow: 'not-a-flow' })).code, 'oauth_expired');
  // polling needs the admin but not a fresh "confirm it's you" (it can run out while signing in at Microsoft)
  const admin2 = makeClient(srv.base);
  await admin2.post('/api/login', { username: 'admin1', password: 'correct horse' });
  assert.equal((await other.post('/api/admin/mail/oauth/poll', { flow: s.flow })).status, 401);
  const p = await admin2.post('/api/admin/mail/oauth/poll', { flow: s.flow });
  assert.equal(p.status, 'done');
  assert.equal(p.account, 'jcode.test@outlook.com');
  const page = await admin.get('/api/admin/mail');
  assert.equal(page.settings.signed_in, true);
  assert.equal(page.settings.auth, 'microsoft');
  assert.equal(page.settings.ms_client_id, MS_ID);
  assert.match(page.callback_url, /\/api\/mail\/oauth\/callback$/);
  assert.ok(!JSON.stringify(page).includes('mock-refresh'));
  await admin.put('/api/admin/mail', { ...page.settings, enabled: true });
  const t = await admin.post('/api/admin/mail/test', { to: 'admin@example.com' });
  assert.equal(t.ok, true);
  const out = fs.readdirSync(path.join(srv.data, 'outbox')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(srv.data, 'outbox', f), 'utf8')));
  assert.equal(out.at(-1).via, 'microsoft');
  assert.equal(out.at(-1).from.address, 'jcode.test@outlook.com');

  // Google: the page goes to Google, which comes back to the callback (no cookie needed there)
  const g = await admin.post('/api/admin/mail/oauth/start', { provider: 'google', client_id: G_ID, client_secret: 'g-secret-123' });
  const back = await fetch(g.url.replace(/^https?:\/\/[^/]+/, srv.base), { redirect: 'manual' });
  assert.equal(back.status, 303);
  assert.match(back.headers.get('location'), /#\/admin\/mail\?signin=ok$/);
  assert.equal(back.headers.get('referrer-policy'), 'no-referrer');
  const again = await fetch(g.url.replace(/^https?:\/\/[^/]+/, srv.base), { redirect: 'manual' });
  assert.match(again.headers.get('location'), /signin=oauth_expired$/, 'the link works once');
  const page2 = await admin.get('/api/admin/mail');
  assert.equal(page2.settings.auth, 'google');
  assert.equal(page2.settings.oauth_account, 'jcode.test@gmail.com');
  assert.equal(page2.settings.g_secret_hint, '…-123');
  assert.ok(!JSON.stringify(page2).includes('g-secret-123'));
  assert.ok(!fs.readFileSync(path.join(srv.data, 'jcode.db')).includes('g-secret-123'), 'not in the database');

  // signing out
  const d = await admin.post('/api/admin/mail/oauth/disconnect', {});
  assert.equal(d.settings.signed_in, false);
  assert.equal(d.settings.auth, 'password');
  assert.ok(!fs.readFileSync(path.join(srv.data, 'secrets.json'), 'utf8').includes('mock-refresh'));
  assert.equal((await admin.post('/api/admin/mail/test', { to: 'admin@example.com' })).code, 'bad_from', 'a clear problem, not a server error');
});
