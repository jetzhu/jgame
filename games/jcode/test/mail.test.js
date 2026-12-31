// The weekly summary by email: mail settings (the password stays on the server), confirming a parent's address,
// the Monday sender (once per parent and week, only weeks after opting in, retries with a pause, an optional AI
// note), the email itself (escaped, in the parent's language), and the "stop these emails" link.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, makeClient, adminCli } from './helpers.js';
import { Store } from '../src/server/store.js';
import { Secrets } from '../src/server/ai/secrets.js';
import { createMailer, cleanMail, validEmail } from '../src/server/mail.js';
import { createWeeklyMail, renderWeekly, lastWeek, sendTime } from '../src/server/weekly-mail.js';
import { weekOf } from '../src/server/weekly.js';
import { tempDir } from './support/cleanup.mjs';
import { RateLimit } from '../src/server/auth.js';

const content = JSON.parse(fs.readFileSync(new URL('../public/content.json', import.meta.url)));
const HOUR = 3600000;
const DAY = 24 * HOUR;
const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime(); // local time

// ------------------------------------------------------------------------------------------ units

test('mail settings are checked; email addresses too', () => {
  const s = cleanMail({ enabled: true, host: 'smtp.x.com; rm', port: 99999, security: 'weird', from: 'not an email', send_hour: 30, site_url: 'https://a.b/jcode' });
  assert.equal(s.host, 'smtp.x.comrm');
  assert.equal(s.port, 587);
  assert.equal(s.security, 'starttls');
  assert.equal(s.from, '');
  assert.equal(s.send_hour, 8);
  assert.equal(s.site_url, 'https://a.b/jcode/');
  assert.equal(cleanMail({ site_url: 'javascript:alert(1)' }).site_url, '');
  assert.ok(validEmail('a.b+c@example.co.uk'));
  for (const bad of ['', 'a@b', 'a b@c.com', 'a@b.com>', '<a@b.com>', 'a@b.com,c@d.com']) assert.ok(!validEmail(bad), bad);
});

test('a limit can be checked without using it up', () => {
  let t = 0;
  const l = new RateLimit({ max: 2, windowMs: 1000, now: () => t });
  for (let i = 0; i < 5; i++) assert.equal(l.has('a'), true);
  assert.equal(l.take('a'), true);
  assert.equal(l.take('a'), true);
  assert.equal(l.has('a'), false);
  t = 1001;
  assert.equal(l.has('a'), true, 'a new window');
});

test('the mail password and the AI keys share the secrets file without wiping each other', () => {
  const dir = tempDir('sec');
  try {
    const sec = new Secrets(dir);
    const ai = sec.add('sk-ai-key-1234');
    const mail = sec.add('mail-pass-5678', 'm');
    sec.keepOnly([ai]); // the AI page saving
    assert.equal(sec.get(mail), 'mail-pass-5678');
    sec.keepOnly([], 'm'); // the mail page removing its password
    assert.equal(sec.get(ai), 'sk-ai-key-1234');
    assert.equal(sec.get(mail), '');
    assert.equal((fs.statSync(path.join(dir, 'secrets.json')).mode & 0o777).toString(8), '600');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the email: one section per child, escaped, in the parent language, with the Khan link and stop link', () => {
  const week = weekOf(at(2026, 12, 9));
  const summary = {
    week: { start: week.start, end: week.end },
    days: 3,
    minutes: 40,
    attempts: 9,
    solved: 7,
    first_try: 4,
    level_ups: [{ kp: 'types.quotes', from: 'familiar', to: 'proficient' }],
    drops: [],
    mistakes: [{ tag: 'types.quoted_number', n: 2 }],
    reviews: { passed: 1, missed: 0 },
    coach_questions: 2,
    previous: { days: 1, minutes: 40, solved: 9 },
    due_reviews: [],
    focus: [{ kp: 'var.assign', level: 'familiar' }],
  };
  const kid = { learner: { id: 5, display_name: '<b>Zed</b>', avatar: '🐼' }, summary, ai: 'Great & steady week.', url: 'https://x/jcode/#/family/5' };
  const empty = { learner: { id: 6, display_name: 'Amy', avatar: '🦊' }, summary: { ...summary, attempts: 0, focus: [] }, ai: null, url: '' };
  const m = renderWeekly({ parent: { display_name: 'Pat' }, kids: [kid, empty], week, locale: 'en', content, links: { off: 'https://x/jcode/#/email/off/tok' } });
  assert.match(m.subject, /<b>Zed<\/b>, Amy \(Dec 7 – Dec 13\)/, 'the subject is plain text');
  assert.ok(m.html.includes('&lt;b&gt;Zed&lt;/b&gt;') && !m.html.includes('<b>Zed</b>'), 'names are escaped in HTML');
  assert.ok(m.html.includes('Great &amp; steady week.'));
  assert.match(m.text, /- 3 days practiced \(↑ 2 from last week\)/);
  assert.match(m.text, /- 40 minutes, about \(same as last week\)/);
  assert.match(m.text, /Familiar → Proficient/);
  assert.match(m.text, /No practice this week\./, 'a child who did not practice still gets a line');
  assert.ok(m.html.includes('khanacademy.org'), 'Work on … links to the Khan lesson');
  assert.ok(m.text.includes('Stop these emails: https://x/jcode/#/email/off/tok'));
  const zh = renderWeekly({ parent: { display_name: 'Pat' }, kids: [kid], week, locale: 'zh', content, links: {} });
  assert.match(zh.subject, /每周小结.*12月7日 – 12月13日/);
  assert.match(zh.text, /把值存进变量/, 'skill titles in Chinese');
  // the Basic tutor was often busy for this family: a suggestion to add their own AI key, with a link to the Family page
  const busy = renderWeekly({ parent: { display_name: 'Pat' }, kids: [kid], week, locale: 'en', content, links: { family: 'https://x/jcode/#/family' }, nudge: { busy: 4 } });
  assert.match(busy.text, /busy 4 times[\s\S]*own AI key[\s\S]*https:\/\/x\/jcode\/#\/family/);
  assert.match(busy.html, /href="https:\/\/x\/jcode\/#\/family"/);
  assert.doesNotMatch(m.text, /Basic tutor/, 'no suggestion without a reason');
});

// the Monday sender, with a clock we control
function family(store, { email = 'pat@example.com', verified = 1, weekly = 1, since, ai = 1, locale = 'en' } = {}) {
  const fid = store.createFamily('F');
  const pid = store.createUser({ family_id: fid, role: 'parent', username: `p${fid}`, display_name: 'Pat', locale });
  store.updateUser(pid, { email, email_verified: verified, weekly_email: weekly, weekly_since: since, weekly_ai: ai, email_off: `off${fid}` });
  const kid = store.createUser({ family_id: fid, role: 'learner', display_name: `Kid${fid}`, avatar: '🐼' });
  return { pid, kid };
}

function setup({ mock = true, transportFor, tutor = null } = {}) {
  const dir = tempDir('mail');
  const clock = { t: at(2026, 12, 9, 10) }; // Wednesday
  const store = new Store(dir, content, { now: () => clock.t });
  const prev = process.env.JCODE_MAIL_MOCK;
  if (mock) process.env.JCODE_MAIL_MOCK = '1';
  else delete process.env.JCODE_MAIL_MOCK;
  const secrets = new Secrets(dir);
  const mailer = createMailer({ store, secrets, now: () => clock.t, transportFor });
  mailer.save({ enabled: true, host: 'smtp.example.com', user: 'site@example.com', password: 'pw-123456', from: 'site@example.com', send_hour: 8, site_url: 'https://x/jcode/' });
  const quiet = { log() {}, warn() {} };
  const weekly = createWeeklyMail({ store, mailer, tutor, now: () => clock.t, log: quiet });
  const done = () => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
    if (prev === undefined) delete process.env.JCODE_MAIL_MOCK;
    else process.env.JCODE_MAIL_MOCK = prev;
  };
  return { store, mailer, weekly, clock, done };
}

test('Monday: each opted-in parent gets last week once; not before the hour, not for weeks before opting in', async () => {
  const { store, mailer, weekly, clock, done } = setup();
  try {
    const a = family(store, { since: at(2026, 12, 1) });
    family(store, { since: at(2026, 12, 14, 7) }); // turned on after the week ended
    family(store, { since: at(2026, 12, 1), verified: 0 }); // never confirmed
    family(store, { since: at(2026, 12, 1), weekly: 0 }); // turned off
    store.recordAttempt(a.kid, { challenge_id: 'types-quotes-01', outcome: 'solved' });
    clock.t = at(2026, 12, 14, 7, 59);
    assert.deepEqual(await weekly.tick(), { skipped: 'not_yet', week: '2026-12-07' });
    clock.t = at(2026, 12, 14, 8, 5);
    assert.deepEqual(await weekly.tick(), { week: '2026-12-07', sent: 1, failed: 0 });
    assert.equal(mailer.outbox.length, 1);
    const m = mailer.outbox[0];
    assert.equal(m.to, 'pat@example.com');
    assert.match(m.subject, /Kid1/);
    assert.match(m.text, /1 solved \(of 1 tries\)/);
    assert.ok(m.text.includes('https://x/jcode/#/email/off/off1'));
    assert.ok(m.headers['List-Unsubscribe'].includes('#/email/off/off1'));
    clock.t += 3 * HOUR;
    assert.deepEqual(await weekly.tick(), { week: '2026-12-07', sent: 0, failed: 0 }, 'not twice');
    // a server that was down on Monday catches up later that week, but never sends older weeks
    clock.t = at(2026, 12, 23, 12);
    assert.deepEqual(await weekly.tick(), { week: '2026-12-14', sent: 2, failed: 0 }, 'both opted-in parents, for the week of the 14th');
    assert.equal(lastWeek(at(2026, 12, 23)).start, '2026-12-14');
    assert.equal(sendTime(weekOf(at(2026, 12, 9)), 8), at(2026, 12, 14, 8));
  } finally {
    done();
  }
});

test('a failed send is retried an hour later, at most 3 times; nothing is sent while email is switched off', async () => {
  let calls = 0;
  const transportFor = (cfg) => {
    assert.deepEqual(cfg.auth, { user: 'site@example.com', pass: 'pw-123456' });
    assert.equal(cfg.requireTLS, true);
    return {
      async sendMail() {
        calls++;
        throw Object.assign(new Error('535 bad login'), { code: 'EAUTH' });
      },
    };
  };
  const { store, mailer, weekly, clock, done } = setup({ mock: false, transportFor });
  try {
    family(store, { since: at(2026, 12, 1) });
    clock.t = at(2026, 12, 14, 9);
    assert.equal((await weekly.tick()).failed, 1);
    clock.t += 30 * 60000;
    assert.equal((await weekly.tick()).failed, 0, 'waits an hour');
    clock.t += 31 * 60000;
    assert.equal((await weekly.tick()).failed, 1);
    clock.t += 2 * HOUR;
    assert.equal((await weekly.tick()).failed, 1);
    clock.t += 2 * HOUR;
    assert.equal((await weekly.tick()).failed, 0, 'gives up after 3');
    assert.equal(calls, 3);
    const log = store.recentMail(5);
    assert.equal(log[0].status, 'failed');
    assert.match(log[0].error, /EAUTH/);
    mailer.save({ ...mailer.settings(), enabled: false });
    assert.deepEqual(await weekly.tick(), { skipped: 'off' });
  } finally {
    done();
  }
});

test('the AI note: written for kids who practiced when the parent wants it; never blocks the email', async () => {
  const asked = [];
  const tutor = {
    summaryAvailable: () => true,
    async summarize(learner, summary, locale) {
      asked.push(learner.id);
      if (learner.display_name === 'Kid2') throw Object.assign(new Error('x'), { code: 'unavailable' });
      return { text: `AI note (${locale})` };
    },
  };
  const { store, mailer, weekly, clock, done } = setup({ tutor });
  try {
    const a = family(store, { since: at(2026, 12, 1), locale: 'zh' });
    const b = family(store, { since: at(2026, 12, 1), email: 'b@example.com' });
    const c = family(store, { since: at(2026, 12, 1), email: 'c@example.com', ai: 0 });
    for (const f of [a, b, c]) store.recordAttempt(f.kid, { challenge_id: 'types-quotes-01', outcome: 'solved' });
    clock.t = at(2026, 12, 14, 9);
    assert.equal((await weekly.tick()).sent, 3, 'an AI failure still sends the email');
    assert.deepEqual(asked, [a.kid, b.kid], 'not for the parent who turned the AI note off');
    const byTo = Object.fromEntries(mailer.outbox.map((m) => [m.to, m]));
    assert.match(byTo['pat@example.com'].text, /AI note \(zh\)/);
    assert.match(byTo['pat@example.com'].subject, /每周小结/);
    assert.ok(!/AI note/.test(byTo['b@example.com'].text));
    assert.ok(!/AI note/.test(byTo['c@example.com'].text));
  } finally {
    done();
  }
});

test('a real SMTP conversation (nodemailer to a tiny local server): headers, both parts, UTF-8', async () => {
  const net = await import('node:net');
  const got = { lines: [], data: '' };
  const server = net.createServer((sock) => {
    let inData = false;
    let buf = '';
    sock.write('220 test ESMTP\r\n');
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            sock.write('250 queued\r\n');
          } else got.data += `${line}\n`;
          continue;
        }
        got.lines.push(line);
        if (/^EHLO/i.test(line)) sock.write('250-test\r\n250 8BITMIME\r\n');
        else if (/^DATA/i.test(line)) {
          inData = true;
          sock.write('354 go\r\n');
        } else if (/^QUIT/i.test(line)) sock.end('221 bye\r\n');
        else sock.write('250 ok\r\n');
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { store, mailer, done } = setup({ mock: false });
  try {
    mailer.save({ enabled: true, host: '127.0.0.1', port: server.address().port, security: 'none', user: '', from: 'site@example.com', from_name: 'jcode' });
    assert.equal(mailer.ready(), true, 'no user: no password needed (a local relay)');
    await mailer.send({ to: 'pat@example.com', subject: 'jcode 每周小结', text: 'hello 你好', html: '<p>hello 你好</p>', headers: { 'List-Unsubscribe': '<https://x/off>' } });
    assert.ok(got.lines.some((l) => /^MAIL FROM:<site@example.com>/i.test(l)));
    assert.ok(got.lines.some((l) => /^RCPT TO:<pat@example.com>/i.test(l)));
    assert.match(got.data, /^From: jcode <site@example.com>$/m);
    assert.match(got.data, /^Subject: =\?UTF-8\?/m, 'a non-ASCII subject is encoded');
    assert.match(got.data, /^List-Unsubscribe: <https:\/\/x\/off>$/m);
    assert.match(got.data, /multipart\/alternative/);
    assert.match(got.data, /text\/html/);
  } finally {
    done();
    server.close();
  }
});

// ------------------------------------------------------------------------------------------ over HTTP

let srv, admin, parent2, kidId;
const outbox = () => (fs.existsSync(path.join(srv.data, 'outbox')) ? fs.readdirSync(path.join(srv.data, 'outbox')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(srv.data, 'outbox', f), 'utf8'))) : []);

before(async () => {
  srv = await startServer({ JCODE_MAIL_MOCK: '1', JCODE_FORGOT_JITTER_MS: '0' });
  admin = makeClient(srv.base);
  parent2 = makeClient(srv.base);
  const token = adminCli(srv.data, 'setup').match(/#\/invite\/([\w-]+)/)[1];
  await admin.post(`/api/invite/${token}`, { family_name: 'F', username: 'admin1', password: 'correct horse' });
  await admin.post('/api/me/sudo', { password: 'correct horse' }); // "confirm it's you" for the site settings
  kidId = (await admin.post('/api/learners', { name: '<i>Zed</i>', avatar: '🐼', pin: '2468' })).learner.id;
  const inv = (await admin.post('/api/admin/invites', {})).token;
  await parent2.post(`/api/invite/${inv}`, { family_name: 'G', username: 'other1', password: 'correct horse' });
});
after(() => srv.stop());

test('HTTP: nothing until the admin sets up email; the password never comes back', async () => {
  const me = await admin.get('/api/me/email');
  assert.equal(me.mail_ready, false);
  assert.equal((await admin.put('/api/me/email', { email: 'pat@example.com' })).error, 'mail_off');
  assert.equal((await parent2.get('/api/admin/mail')).status, 403, 'site admin only');
  const r = await admin.put('/api/admin/mail', { enabled: true, host: 'smtp.example.com', port: 465, security: 'tls', user: 'site@example.com', password: 'secret-pass-1234', from: 'site@example.com' });
  assert.equal(r.settings.ready, true);
  assert.equal(r.settings.password_hint, '…1234');
  assert.ok(!JSON.stringify(r).includes('secret-pass'), 'no password in the reply');
  assert.ok(!JSON.stringify(await admin.get('/api/admin/mail')).includes('secret-pass'));
  assert.match(r.settings.site_url, /^http:\/\/127\.0\.0\.1:\d+\/$/, 'links point where the admin reached the site');
  assert.ok(!fs.readFileSync(path.join(srv.data, 'jcode.db')).includes('secret-pass'), 'not in the database (or its backups)');
  // keeps the saved password when the field is left empty
  const again = await admin.put('/api/admin/mail', { ...r.settings, password: '' });
  assert.equal(again.settings.password_hint, '…1234');
  const t = await admin.post('/api/admin/mail/test', { ...r.settings, to: 'admin@example.com' });
  assert.equal(t.ok, true);
  assert.equal(outbox().at(-1).to, 'admin@example.com');
});

test('HTTP: a new address must be confirmed before anything else is sent to it', async () => {
  assert.equal((await admin.put('/api/me/email', { email: 'nope' })).error, 'bad_email');
  // a confirmed address can reset the password, so setting one needs the password, not just a signed-in browser
  assert.equal((await admin.put('/api/me/email', { email: 'pat@example.com', weekly: true })).error, 'wrong_password');
  assert.equal((await admin.put('/api/me/email', { email: 'pat@example.com', weekly: true, password: 'wrong horse' })).error, 'wrong_password');
  assert.equal((await admin.get('/api/me/email')).email, '', 'nothing changed');
  const r = await admin.put('/api/me/email', { email: 'pat@example.com', weekly: true, ai: true, locale: 'en', password: 'correct horse' });
  assert.equal(r.confirm_sent, true);
  assert.equal(r.verified, false);
  assert.equal(r.weekly, true);
  const mail = outbox().at(-1);
  assert.equal(mail.to, 'pat@example.com');
  assert.match(mail.subject, /confirm/);
  const token = mail.text.match(/#\/email\/confirm\/([\w-]+)/)[1];
  assert.equal((await admin.post('/api/me/email/send', {})).error, 'email_unconfirmed');
  const c = await makeClient(srv.base).post('/api/email/confirm', { token }); // works without signing in
  assert.equal(c.email, 'pat@example.com');
  assert.equal((await admin.post('/api/email/confirm', { token })).error, 'bad_token', 'one use');
  assert.equal((await admin.get('/api/me/email')).verified, true);
  // a different address starts over
  await admin.put('/api/me/email', { email: 'pat2@example.com', weekly: true, password: 'correct horse' });
  assert.equal((await admin.get('/api/me/email')).verified, false);
  await new Promise((r) => setTimeout(r, 200));
  const notice = outbox().find((m) => m.to === 'pat@example.com' && /change to your account/.test(m.subject));
  assert.ok(notice && notice.text.includes('pat2@example.com'), 'the old confirmed address is told');
  // changing only the other settings needs no password
  assert.equal((await admin.put('/api/me/email', { email: 'pat2@example.com', weekly: true, locale: 'zh' })).locale, 'zh');
  await admin.put('/api/me/email', { email: 'pat2@example.com', weekly: true, locale: 'en' });
  const t2 = outbox().findLast((m) => /#\/email\/confirm\//.test(m.text)).text.match(/#\/email\/confirm\/([\w-]+)/)[1];
  await admin.post('/api/email/confirm', { token: t2 });
});

test('HTTP: "email it now" sends last week, escaped; the stop link turns the weekly email off', async () => {
  const r = await admin.post('/api/me/email/send', {});
  assert.equal(r.sent, true, JSON.stringify(r));
  assert.equal(r.to, 'pat2@example.com');
  const mail = outbox().at(-1);
  assert.ok(mail.html.includes('&lt;i&gt;Zed&lt;/i&gt;'));
  assert.ok(mail.text.includes(`#/family/${kidId}`));
  assert.equal((await admin.get('/api/me/email')).last, null, 'sent by hand: the Monday email still goes out');
  assert.equal((await parent2.post('/api/me/email/send', {})).error, 'email_unconfirmed');
  const off = mail.text.match(/#\/email\/off\/([\w-]+)/)[1];
  assert.equal((await makeClient(srv.base).post('/api/email/off', { token: off })).off, true);
  assert.equal((await admin.get('/api/me/email')).weekly, false);
  assert.equal((await admin.post('/api/email/off', { token: 'nope' })).error, 'bad_token');
  // clearing the address clears it all
  const cleared = await admin.put('/api/me/email', { email: '' });
  assert.deepEqual([cleared.email, cleared.verified, cleared.weekly], ['', false, false]);
});

// ------------------------------------------------------------------------------------------ forgot password

/** POST /api/password/forgot from a given client address (the server trusts X-Forwarded-For only from localhost). */
const forgot = async (login, { from = '10.0.0.1', headers = {} } = {}) => {
  const res = await fetch(`${srv.base}/api/password/forgot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': from, ...headers },
    body: JSON.stringify({ login }),
  });
  return { status: res.status, ...(await res.json()) };
};
/** The reset emails sent so far (sending happens after the answer, so wait for the count to settle). */
const resetMails = async (want = null) => {
  const list = () => outbox().filter((m) => /new password|新密码/.test(m.subject));
  for (let i = 0; i < 40 && want !== null && list().length < want; i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 100));
  return list();
};
const resetToken = (mail) => mail.text.match(/#\/invite\/([\w-]+)/)[1];

test('HTTP: forgot password — the same answer for every account; a link only to a confirmed address', async () => {
  // the admin confirms an address again (the last test cleared it)
  await admin.put('/api/me/email', { email: 'Pat@Example.com', locale: 'en', password: 'correct horse' });
  await makeClient(srv.base).post('/api/email/confirm', { token: outbox().findLast((m) => /#\/email\/confirm\//.test(m.text)).text.match(/#\/email\/confirm\/([\w-]+)/)[1] });
  assert.equal((await admin.get('/api/me/email')).verified, true);
  assert.equal((await forgot('')).error, 'login_required');
  const before = (await resetMails()).length;
  for (const who of ['nobody', 'other1', 'nobody@example.com', 'not an email@']) {
    const r = await forgot(who, { from: '10.0.0.2' });
    assert.deepEqual([r.status, r.mail_ready], [200, true], `${who}: the same answer`);
  }
  assert.equal((await resetMails()).length, before, 'no account, or no confirmed address: nothing is sent');
  // by username, and by the address in any case; links go to the saved site address, never to a forged Host
  // (fetch can't send a Host header, so this one goes through node:http, which can)
  const http = await import('node:http');
  const u = new URL(srv.base);
  const forged = await new Promise((resolve, reject) => {
    const rq = http.request({ host: u.hostname, port: u.port, path: '/api/password/forgot', method: 'POST', headers: { Host: 'evil.example', 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-For': '10.0.0.3', 'Content-Type': 'application/json' } }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d)).on('end', () => resolve({ status: res.statusCode, ...JSON.parse(body) }));
    });
    rq.on('error', reject);
    rq.end(JSON.stringify({ login: 'ADMIN1' }));
  });
  assert.deepEqual([forged.status, forged.mail_ready], [200, true]);
  const [mail] = (await resetMails(before + 1)).slice(before);
  const site = (await admin.get('/api/admin/mail')).settings.site_url;
  assert.equal(mail.to, 'Pat@Example.com');
  assert.ok(mail.text.includes(`${site}#/invite/`), mail.text);
  assert.ok(!mail.text.includes('evil.example') && !mail.html.includes('evil.example'));
  assert.ok(mail.text.includes('admin1') && mail.text.includes('1 hour'), mail.text);
  // while that link is open, asking again (by name or address, by anyone) sends nothing: the link in the inbox works
  assert.equal((await forgot('pat@example.COM', { from: '10.0.0.3' })).mail_ready, true);
  assert.equal((await forgot('admin1', { from: '10.0.0.4' })).mail_ready, true);
  assert.equal((await resetMails()).length, before + 1, 'one open reset link at a time');
  // the link works for 1 hour; unknown accounts leave only expired stand-ins, cleared as they go
  const db = new (await import('node:sqlite')).DatabaseSync(path.join(srv.data, 'jcode.db'), { readOnly: true });
  const real = db.prepare("SELECT expires_at - created_at AS ttl FROM invites WHERE kind = 'reset' AND user_id IS NOT NULL ORDER BY rowid DESC LIMIT 1").get();
  const standIns = db.prepare("SELECT COUNT(*) AS n FROM invites WHERE kind = 'reset' AND user_id IS NULL AND expires_at > ?").get(Date.now());
  db.close();
  assert.equal(Number(real.ttl), 3600000);
  assert.equal(Number(standIns.n), 0, 'stand-ins can never be used');
  // an admin-made link too; using the emailed one sets the password, signs out everywhere, ends the other link
  const adminId = (await admin.get('/api/admin/families')).accounts.find((a) => a.username === 'admin1').id;
  const other = (await admin.post(`/api/admin/users/${adminId}/reset`)).token;
  const first = resetToken(mail);
  assert.equal((await makeClient(srv.base).get(`/api/invite/${first}`)).username, 'admin1');
  const fresh = makeClient(srv.base);
  assert.equal((await fresh.post(`/api/invite/${first}`, { password: 'new horse battery' })).user.username, 'admin1');
  assert.equal((await admin.get('/api/family')).status, 401, 'old sessions end');
  assert.equal((await makeClient(srv.base).post(`/api/invite/${other}`, { password: 'another horse 1' })).error, 'invite_invalid');
  assert.equal((await admin.post('/api/login', { username: 'admin1', password: 'correct horse' })).error, 'wrong_login');
  assert.equal((await admin.post('/api/login', { username: 'admin1', password: 'new horse battery' })).user.username, 'admin1');
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(outbox().some((m) => m.to === 'Pat@Example.com' && /password of your jcode account admin1 was just changed/.test(m.text)), 'the confirmed address is told');
  // the link was used, so a new request (by address, any case) sends a new one
  assert.equal((await forgot('PAT@example.com', { from: '10.0.0.5' })).mail_ready, true);
  assert.equal((await resetMails(before + 2)).length, before + 2);
});

test('HTTP: forgot password is limited per address asking; asking again while a link is open sends nothing', async () => {
  const before = (await resetMails()).length;
  for (let i = 0; i < 5; i++) assert.equal((await forgot('admin1', { from: `10.0.1.${i}` })).mail_ready, true);
  assert.equal((await resetMails()).length, before, "the last test's link is still open");
  for (let i = 0; i < 5; i++) await forgot('nobody', { from: '10.0.2.1' });
  const slow = await forgot('nobody', { from: '10.0.2.1' });
  assert.deepEqual([slow.status, slow.error], [429, 'forgot_slow_down'], 'at most 5 requests per 15 minutes from one address');
});

test('HTTP: the admin can make a reset link for any parent account, not for kids; others cannot', async () => {
  const fams = await admin.get('/api/admin/families');
  const other = fams.accounts.find((a) => a.username === 'other1');
  assert.deepEqual(Object.keys(other).sort(), ['disabled', 'email', 'family_id', 'id', 'name', 'role', 'username']);
  assert.equal(fams.accounts.find((a) => a.username === 'admin1').email, true, 'whether an address is confirmed, not the address');
  assert.ok(!JSON.stringify(fams).includes('pat@example') && !JSON.stringify(fams).includes('pw_hash'));
  assert.equal((await parent2.post(`/api/admin/users/${other.id}/reset`)).status, 403);
  assert.equal((await makeClient(srv.base).post(`/api/admin/users/${other.id}/reset`)).status, 401);
  // the admin signed in again after the reset: "confirm it's you" first, so a signed-in browser alone can't hand out
  // (or take over) accounts, or change where the site's email goes
  assert.equal((await admin.post(`/api/admin/users/${other.id}/reset`)).error, 'sudo_required');
  assert.equal((await admin.put('/api/admin/mail', { ...(await admin.get('/api/admin/mail')).settings, port: 2525 })).error, 'sudo_required');
  assert.equal((await admin.post('/api/admin/mail/test', { to: 'x@example.com' })).error, 'sudo_required');
  assert.equal((await admin.post('/api/me/sudo', { password: 'nope' })).error, 'wrong_password');
  assert.ok((await admin.post('/api/me/sudo', { password: 'new horse battery' })).until > Date.now());
  assert.equal((await admin.post(`/api/admin/users/${kidId}/reset`)).error, 'no_such_user', 'kids use a PIN');
  assert.equal((await admin.post('/api/admin/users/999999/reset')).error, 'no_such_user');
  const r = await admin.post(`/api/admin/users/${other.id}/reset`);
  assert.equal(r.username, 'other1');
  const use = makeClient(srv.base);
  assert.equal((await use.post(`/api/invite/${r.token}`, { password: 'other horse 22' })).user.username, 'other1');
  assert.equal((await parent2.get('/api/family')).status, 401, 'their old sessions end');
  assert.equal((await use.post(`/api/invite/${r.token}`, { password: 'other horse 33' })).error, 'invite_invalid', 'one use');
});

test("HTTP: password re-checks have their own lockout: strangers' wrong sign-ins can't block a signed-in parent", async () => {
  // 8 wrong sign-ins by a stranger lock sign-in, but not the signed-in admin's "confirm it's you" or email change
  for (let i = 0; i < 8; i++) await makeClient(srv.base).post('/api/login', { username: 'admin1', password: 'nope' });
  assert.equal((await makeClient(srv.base).post('/api/login', { username: 'admin1', password: 'new horse battery' })).error, 'locked');
  assert.ok((await admin.post('/api/me/sudo', { password: 'new horse battery' })).until > Date.now());
  assert.equal((await admin.put('/api/me/email', { email: 'pat3@example.com', password: 'new horse battery' })).email, 'pat3@example.com');
  // 7 wrong re-checks, then the right one clears the count
  for (let i = 0; i < 7; i++) assert.equal((await admin.post('/api/me/sudo', { password: 'nope' })).error, 'wrong_password');
  assert.ok((await admin.post('/api/me/sudo', { password: 'new horse battery' })).until > Date.now());
  assert.equal((await admin.post('/api/me/sudo', { password: 'nope' })).error, 'wrong_password', 'not locked after one more');
  for (let i = 0; i < 8; i++) await admin.post('/api/me/sudo', { password: 'nope' });
  const locked = await admin.post('/api/me/sudo', { password: 'new horse battery' });
  assert.deepEqual([locked.status, locked.error], [429, 'password_locked']);
});

test('the test email only uses the saved mail password with the saved server and account', async () => {
  const sent = [];
  const fake = createMailer({
    store: { addMailLog() {}, setting: (k) => (k === 'mail' ? { enabled: true, host: 'smtp.real.example', port: 465, security: 'tls', user: 'site@real.example', password_ref: 'm_0123456789abcdef', from: 'site@real.example', site_url: 'https://x/' } : null), setSetting() {}, dir: null },
    secrets: { get: (ref) => (ref === 'm_0123456789abcdef' ? 'SAVED-SECRET' : ''), add() {}, keepOnly() {} },
    transportFor: (cfg) => ({ sendMail: async () => (sent.push(cfg), { messageId: 'x' }) }),
  });
  const prev = process.env.JCODE_MAIL_MOCK;
  const prevPw = process.env.JCODE_SMTP_PASSWORD;
  delete process.env.JCODE_MAIL_MOCK;
  try {
    await fake.test({}, 'a@example.com');
    await fake.test({ host: 'smtp.evil.example' }, 'a@example.com').catch(() => {});
    await fake.test({ port: 2525 }, 'a@example.com').catch(() => {});
    await fake.test({ user: 'someone@else.example' }, 'a@example.com').catch(() => {});
    process.env.JCODE_SMTP_PASSWORD = 'ENV-SECRET'; // the password can also come from the environment
    await fake.test({ host: 'smtp.evil.example' }, 'a@example.com').catch(() => {});
  } finally {
    if (prev !== undefined) process.env.JCODE_MAIL_MOCK = prev;
    if (prevPw === undefined) delete process.env.JCODE_SMTP_PASSWORD;
    else process.env.JCODE_SMTP_PASSWORD = prevPw;
  }
  assert.equal(sent[0].auth?.pass, 'SAVED-SECRET', 'the saved server gets the saved password');
  assert.equal(sent.length, 5);
  for (const cfg of sent.slice(1)) assert.ok(![ 'SAVED-SECRET', 'ENV-SECRET' ].includes(cfg.auth?.pass), `${cfg.host}:${cfg.port}`);
});
