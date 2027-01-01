// JSON API: sign-in (parents by password, kids by avatar + PIN on a trusted device), families and learners,
// attempts and progress. Cookie sessions; CSRF-safe through SameSite=Strict cookies plus an Origin check.
//
// Roles: admin (a parent who can also invite other families), parent, learner. A parent sees only their own family.
import { hashSecret, verifySecret, newToken, tokenHash, validPassword, validPin, validUsername, parseCookies, cookie, Lockout, RateLimit } from './auth.js';
import { masteryPercent } from '../engine/mastery.js';
import { weekOf, weeklySummary, SUMMARIES_PER_WEEK } from './weekly.js';
import { validEmail } from './mail.js';
import { CALLBACK_PATH } from './mail-oauth.js';
import { renderConfirm, renderReset, renderNotice, lastWeek } from './weekly-mail.js';

export const AVATARS = ['🦊', '🐼', '🐯', '🐸', '🐙', '🦄', '🐲', '🐧', '🐢', '🦁', '🐨', '🐳', '🦉', '🐝', '🚀', '🤖'];
export const LOCALES = ['en', 'zh'];
const HOUR = 3600000;
const DAY = 24 * HOUR;
// reset: a link the admin hands over; resetEmail: a link a parent asked for, sent by email (shorter)
export const TTL = { parent: 7 * DAY, learner: 60 * DAY, device: 365 * DAY, invite: 3 * DAY, setup: DAY, reset: DAY, resetEmail: 3600000 };
const SID = 'jcode_sid';
const DEV = 'jcode_dev';
const MAX_BODY = 256 * 1024;

class HttpError extends Error {
  constructor(status, code, extra = {}) {
    super(code);
    Object.assign(this, { status, code, extra });
  }
}
const fail = (status, code, extra) => {
  throw new HttpError(status, code, extra);
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'too_large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch {
        reject(new HttpError(400, 'bad_json'));
      }
    });
    req.on('error', reject);
  });
}

const str = (v, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const PROGRAMS_MAX = 50; // saved programs a kid can keep
const PROGRAM_NAME_MAX = 40;
const PROGRAM_CODE_MAX = 50000; // characters
const programCode = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') fail(400, 'bad_code');
  if (v.length > PROGRAM_CODE_MAX) fail(413, 'program_too_long');
  return v;
};
const int = (v, lo, hi, dflt = null) => (Number.isInteger(v) && v >= lo && v <= hi ? v : dflt);

// "forgot password" work happens at a random moment this long after the reply (tests can shorten it)
const FORGOT_JITTER_MS = Number(process.env.JCODE_FORGOT_JITTER_MS ?? 3000);

export function createApi({ store, tutor = null, mailer = null, weeklyMail = null, base = '', now = Date.now, log = console }) {
  const cookiePath = `${base.replace(/\/$/, '')}/`;
  const pinLock = new Lockout({ max: 5, windowMs: 10 * 60000, lockMs: 10 * 60000, now });
  const pwLock = new Lockout({ max: 8, windowMs: 15 * 60000, lockMs: 15 * 60000, now });
  const ipLimit = new RateLimit({ max: 30, windowMs: 10 * 60000, now });
  const attemptLimit = new RateLimit({ max: 120, windowMs: 60000, now });
  const tutorLimit = new RateLimit({ max: 10, windowMs: 60000, now }); // per kid: questions a minute (daily caps are separate)
  const tutorBusy = new Set(); // kids with a question being answered: one at a time each
  const familyAiTestLimit = new RateLimit({ max: 10, windowMs: 10 * 60000, now }); // per parent: AI connection tests
  const sshLimit = new RateLimit({ max: 20, windowMs: 10 * 60000, now }); // per admin: SSH host key checks
  const programLimit = new RateLimit({ max: 60, windowMs: 60000, now }); // per kid: saves a minute (the page saves as they pause)
  const summaryLimit = new RateLimit({ max: 3, windowMs: 60000, now }); // per parent: AI summaries a minute
  const weekParam = (req) => {
    const start = new URL(req.url, 'http://x').searchParams.get('start');
    return weekOf(now(), start || null) || fail(400, 'bad_week');
  };
  const localeOf = (v) => (v === 'zh' ? 'zh' : 'en');
  const confirmLimit = new RateLimit({ max: 3, windowMs: 10 * 60000, now }); // per parent: confirmation emails
  const sendNowLimit = new RateLimit({ max: 3, windowMs: 10 * 60000, now }); // per parent: "email it to me now"
  const testMailLimit = new RateLimit({ max: 5, windowMs: 60000, now }); // per admin: test emails
  const oauthLimit = new RateLimit({ max: 10, windowMs: 10 * 60000, now }); // per admin: starting a mail sign-in
  /** A sign-in's state for the page; a finished one is saved (once) and forgotten. */
  const oauthOutcome = (m, f) => {
    if (f.status === 'done') {
      m.connect(f.result);
      m.oauth.forget(f.id);
      return { status: 'done', account: f.result.account, settings: m.publicSettings() };
    }
    if (f.status === 'failed') {
      m.oauth.forget(f.id);
      return { status: 'failed', code: f.error.code, message: f.error.message };
    }
    return { status: 'pending' };
  };
  const tokenLimit = new RateLimit({ max: 20, windowMs: 10 * 60000, now }); // per IP: confirm / stop links
  const EMAIL_TOKEN_TTL = 3 * DAY;
  const forgotIpLimit = new RateLimit({ max: 5, windowMs: 15 * 60000, now }); // per IP: "forgot password" requests
  // Reset emails: one open link per account at a time (asking again while it is still good sends nothing, so nobody
  // can flood a parent's inbox or use up their resets: the link in their inbox keeps working), and 30 an hour for the
  // whole site, so the site's mail account (the weekly summaries use it too) can't be used up.
  const forgotSiteLimit = new RateLimit({ max: 30, windowMs: 60 * 60000, now });
  const reauthLock = new Lockout({ max: 8, windowMs: 15 * 60000, lockMs: 15 * 60000, now }); // per signed-in parent

  const ip = (req) => {
    const remote = req.socket.remoteAddress || '';
    const fwd = req.headers['x-forwarded-for'];
    return (/^(::ffff:)?127\.|^::1$/.test(remote) && fwd ? String(fwd).split(',')[0].trim() : remote) || 'unknown';
  };
  const secure = (req) => req.headers['x-forwarded-proto'] === 'https';
  const setCookie = (req, res, name, value, maxAgeMs) => {
    const prev = res.getHeader('Set-Cookie') || [];
    res.setHeader('Set-Cookie', [...prev, cookie(name, value, { maxAgeMs, path: cookiePath, secure: secure(req) })]);
  };

  function who(req) {
    const c = parseCookies(req.headers.cookie);
    const user = c[SID] ? store.sessionUser(tokenHash(c[SID])) : null;
    const deviceFamily = c[DEV] ? store.deviceFamily(tokenHash(c[DEV])) : null;
    return { user, deviceFamily, cookies: c };
  }

  function startSession(req, res, user) {
    const old = parseCookies(req.headers.cookie)[SID];
    if (old) store.dropSession(tokenHash(old));
    const t = newToken();
    const ttl = user.role === 'learner' ? TTL.learner : TTL.parent;
    store.addSession(tokenHash(t), user.id, ttl);
    setCookie(req, res, SID, t, ttl);
  }

  const publicUser = (u) =>
    u && {
      id: u.id,
      role: u.role,
      name: u.display_name,
      avatar: u.avatar,
      locale: u.locale,
      username: u.username ?? undefined,
      family: u.family_id ? { id: u.family_id, name: store.family(u.family_id)?.name } : null,
    };

  const requireParent = (u) => {
    if (!u) fail(401, 'signed_out');
    if (u.role === 'learner') fail(403, 'parents_only');
    return u;
  };
  const requireLearner = (u) => {
    if (!u) fail(401, 'signed_out');
    if (u.role !== 'learner') fail(403, 'learners_only');
    return u;
  };
  const requireAdmin = (u) => {
    requireParent(u);
    if (u.role !== 'admin') fail(403, 'admins_only');
    return u;
  };
  const requireTutor = () => tutor || fail(503, 'tutor_unavailable');
  const requireMailer = () => mailer || fail(503, 'mail_unavailable');
  /** A kid's Coach question from the page, checked and size-limited. */
  const tutorQuestion = (l, b) => {
    const c = store.content.challenges[b.challenge_id];
    if (!c) fail(400, 'unknown_challenge');
    const question = str(b.question, 300);
    if (!question) fail(400, 'question_required');
    return {
      challenge_id: c.id,
      question,
      code: typeof b.code === 'string' ? b.code.slice(0, 8000) : '',
      choice: typeof b.choice === 'string' ? b.choice.slice(0, 200) : null,
      result: b.result && typeof b.result === 'object' ? cleanResult(b.result) : null,
      tags: Array.isArray(b.tags) ? b.tags.filter((x) => typeof x === 'string' && store.content.misconceptions[x]).slice(0, 5) : [],
      hints_seen: int(b.hints_seen, 0, 10, 0),
      locale: LOCALES.includes(b.locale) ? b.locale : l.locale || 'en',
    };
  };
  // the site's address for links in emails: as set on the admin page, else as this request reached us
  const siteUrl = (req) =>
    mailer?.settings().site_url || `${secure(req) ? 'https' : 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}${base.replace(/\/$/, '')}/`;

  function emailView(u) {
    const last = store.lastMail(u.id, 'weekly');
    return {
      email: u.email || '',
      verified: !!u.email_verified,
      weekly: !!u.weekly_email,
      ai: !!u.weekly_ai,
      locale: localeOf(u.locale),
      mail_ready: !!mailer && mailer.ready(),
      send_hour: mailer ? mailer.settings().send_hour : null,
      last: last && { week_start: last.week_start, status: last.status, at: last.created_at },
      last_week: lastWeek(now()).start,
    };
  }

  // Reset emails link only to the address saved on the admin page, never to the Host of the request that asked:
  // anyone can ask, so a forged Host must not be able to point the link at another site.
  const resetReady = () => !!mailer && mailer.ready() && !!mailer.settings().site_url;

  /** Send an email and log it; never throws (it runs after the reply, where an error must not stop the server). */
  async function mailAndLog(u, kind, to, msg) {
    try {
      await mailer.send({ to, ...msg });
      store.addMailLog({ user_id: u.id, kind, to_addr: to, status: 'sent' });
    } catch (e) {
      try {
        store.addMailLog({ user_id: u.id, kind, to_addr: to, status: 'failed', error: `${e.code}: ${e.message}` });
      } catch {}
      log.warn?.(`[jcode] ${kind} email to user ${u.id} failed: ${e.code || e.message}`);
    }
  }

  /** May this account get a reset email now? */
  const mayReset = (u) => {
    if (store.openEmailResets(u.id, TTL.resetEmail) > 0) return false;
    if (!forgotSiteLimit.has('reset')) {
      log.warn?.('[jcode] reset emails: the site-wide limit (30 an hour) was reached');
      return false;
    }
    return true;
  };
  const STAND_IN = { id: 0, username: 'x', display_name: 'x', locale: 'en', email: 'x@example.com' };

  /**
   * "Forgot password": find the account and send the link after the reply has gone, at a random moment in the next
   * 3 seconds, doing the same database write and email rendering whether or not there is an account to send to, so
   * neither the reply nor the server's load tells anyone whether the account exists.
   */
  function forgotLater(login) {
    setTimeout(async () => {
      try {
        const found = login.includes('@')
          ? validEmail(login)
            ? store.parentsByEmail(login)
            : []
          : [store.userByName(login.toLowerCase())].filter((u) => u && u.role !== 'learner' && !u.disabled && u.email_verified && u.email);
        const send = found.filter(mayReset);
        if (!send.length) {
          store.addEmailReset(tokenHash(newToken()), null, 0);
          renderReset({ parent: STAND_IN, locale: 'en', link: `${mailer.settings().site_url}#/invite/${newToken()}` });
          return;
        }
        for (const u of send) {
          forgotSiteLimit.take('reset');
          const t = newToken();
          store.addEmailReset(tokenHash(t), u.id, TTL.resetEmail);
          await mailAndLog(u, 'reset', u.email, renderReset({ parent: u, locale: u.locale, link: `${mailer.settings().site_url}#/invite/${t}` }));
        }
      } catch (e) {
        log.warn?.(`[jcode] forgot password failed: ${e.message}`);
      }
    }, Math.floor(Math.random() * FORGOT_JITTER_MS));
  }

  /** Tell a parent's confirmed address that something changed on the account (sent after the reply; never throws). */
  function notify(u, to, key, vars = {}) {
    if (!to || !mailer) return;
    setImmediate(async () => {
      try {
        if (mailer.ready()) await mailAndLog(u, 'notice', to, renderNotice({ parent: u, locale: u.locale, key, vars }));
      } catch (e) {
        log.warn?.(`[jcode] notice email to user ${u.id} failed: ${e.message}`);
      }
    });
  }

  // "Confirm it's you": the site settings (mail, AI), invites and reset links can hand out accounts or secrets, so they
  // need the admin's password again, after which this browser session may change them for 10 minutes (like GitHub's
  // sudo mode). Kept in memory: a restart just asks again.
  const SUDO_MS = 10 * 60000;
  const sudo = new Map(); // session token hash → until
  const sessionHash = (req) => {
    const c = parseCookies(req.headers.cookie)[SID];
    return c ? tokenHash(c) : null;
  };
  const sudoUntil = (req) => {
    const h = sessionHash(req);
    const until = h ? sudo.get(h) || 0 : 0;
    return until > now() ? until : 0;
  };
  const requireSudo = (req) => {
    if (!sudoUntil(req)) fail(403, 'sudo_required');
  };

  /**
   * The signed-in parent's own password again, for changes that could hand over an account. Its own lockout, per
   * account: wrong sign-ins by strangers can't block a parent who is already signed in.
   */
  function requirePassword(u, password) {
    const key = `u:${u.id}`;
    const left = reauthLock.locked(key);
    if (left) fail(429, 'password_locked', { retry_after_s: Math.ceil(left / 1000) });
    if (!verifySecret(String(password ?? ''), u.pw_hash)) {
      reauthLock.fail(key);
      fail(403, 'wrong_password');
    }
    reauthLock.ok(key);
  }

  /** A new confirmation link for the parent's (new) address; returns an error code or null. */
  async function sendConfirm(req, u) {
    if (!mailer || !mailer.ready()) return 'mail_off';
    if (!confirmLimit.take(`confirm:${u.id}`)) return 'slow_down';
    const tk = newToken();
    store.updateUser(u.id, { email_token: tokenHash(tk), email_token_expires: now() + EMAIL_TOKEN_TTL });
    const fresh = store.user(u.id);
    try {
      await mailer.send({ to: fresh.email, ...renderConfirm({ parent: fresh, locale: fresh.locale, link: `${siteUrl(req)}#/email/confirm/${tk}` }) });
      store.addMailLog({ user_id: u.id, kind: 'confirm', to_addr: fresh.email, status: 'sent' });
      return null;
    } catch (e) {
      store.addMailLog({ user_id: u.id, kind: 'confirm', to_addr: fresh.email, status: 'failed', error: `${e.code}: ${e.message}` });
      return 'mail_failed';
    }
  }
  const ownLearner = (u, id) => {
    const l = store.user(id);
    if (!l || l.role !== 'learner' || l.family_id !== u.family_id) fail(404, 'no_such_learner');
    return l;
  };

  function learnerSummary(l) {
    const p = store.progress(l.id);
    const practiced = store.content.units.flatMap((u) => u.kps).filter((k) => k.challenges.length).map((k) => k.id);
    const levels = {};
    for (const k of practiced) {
      const lv = p.states[k]?.level || 'new';
      levels[lv] = (levels[lv] || 0) + 1;
    }
    return {
      id: l.id,
      name: l.display_name,
      avatar: l.avatar,
      grade: l.grade,
      locale: l.locale,
      solved: Object.values(p.c).filter((s) => s.solved).length,
      attempts: p.history.length ? store.activity(l.id, 0).total.n : 0,
      last: p.history.at(-1)?.at ?? null,
      mastery: masteryPercent(practiced, p.states),
      levels,
      ai_enabled: !!l.ai_enabled,
      ai_daily_cap: l.ai_daily_cap,
      khan_unit: l.khan_unit ?? null,
      placement_at: p.placement_at,
    };
  }

  function learnerFields(body, { creating }) {
    const f = {};
    if (creating || 'name' in body) {
      f.display_name = str(body.name, 30);
      if (!f.display_name) fail(400, 'name_required');
    }
    if (creating || 'avatar' in body) {
      if (!AVATARS.includes(body.avatar)) fail(400, 'bad_avatar');
      f.avatar = body.avatar;
    }
    if (creating || 'pin' in body) {
      if (!validPin(body.pin)) fail(400, 'bad_pin');
      f.pin_hash = hashSecret(body.pin);
    }
    if ('grade' in body) f.grade = int(body.grade, 1, 12);
    if ('locale' in body) f.locale = LOCALES.includes(body.locale) ? body.locale : null;
    if ('ai_enabled' in body) f.ai_enabled = body.ai_enabled ? 1 : 0;
    if ('ai_daily_cap' in body) f.ai_daily_cap = body.ai_daily_cap === null || body.ai_daily_cap === '' ? null : int(body.ai_daily_cap, 0, 100000, null);
    // where the kid is in Khan Academy's course (unit 1-7), or null: not using it
    if ('khan_unit' in body) {
      f.khan_unit = body.khan_unit === null || body.khan_unit === '' ? null : int(body.khan_unit, 1, 7, null);
      if (f.khan_unit === null && body.khan_unit !== null && body.khan_unit !== '') fail(400, 'bad_khan_unit');
    }
    return f;
  }

  /** A new Khan unit becomes a seed (only the latest counts); clearing it is a seed for unit 0 (nothing presumed). */
  function khanChanged(l, f) {
    if (!('khan_unit' in f) || (f.khan_unit ?? null) === (l.khan_unit ?? null)) return;
    store.addSeed(l.id, 'khan', { unit: f.khan_unit ?? 0 });
  }

  function cleanAttempt(b) {
    const ch = store.content.challenges[b.challenge_id];
    if (!ch) fail(400, 'unknown_challenge');
    if (!['solved', 'wrong', 'revealed'].includes(b.outcome)) fail(400, 'bad_outcome');
    const tags = Array.isArray(b.tags) ? b.tags.filter((t) => typeof t === 'string' && store.content.misconceptions[t]).slice(0, 5) : [];
    return {
      challenge_id: b.challenge_id,
      outcome: b.outcome,
      tags,
      hints: int(b.hints, 0, 10, 0),
      passed: int(b.passed, 0, 1000),
      total: int(b.total, 0, 1000),
      error_type: str(b.error_type, 60) || null,
      choice: typeof b.choice === 'string' ? b.choice.slice(0, 500) : null,
      code: typeof b.code === 'string' ? b.code.slice(0, 20000) : null,
      duration_ms: int(b.duration_ms, 0, 864e5),
      source: b.source === 'placement' ? 'placement' : 'live',
    };
  }

  /** The bits of a test run the tutor needs, size-limited. */
  function cleanResult(r) {
    const err = (e) => (e && typeof e === 'object' ? { type: str(e.type, 60), message: str(e.message, 300), line: int(e.line, 0, 100000) } : null);
    const f = r.first_fail && typeof r.first_fail === 'object' ? r.first_fail : null;
    return {
      passed: int(r.passed, 0, 1000),
      total: int(r.total, 0, 1000),
      compile_error: err(r.compile_error),
      error: err(r.error),
      stdout: typeof r.stdout === 'string' ? r.stdout.slice(0, 1000) : '',
      first_fail: f ? { kind: f.kind === 'call' ? 'call' : 'stdio', input: str(f.input, 300), expected: str(f.expected, 400), got: str(f.got, 400) } : null,
    };
  }

  // ------------------------------------------------------------------------------------------ routes

  const routes = {
    'GET /api/me': (req) => {
      const { user, deviceFamily } = who(req);
      const device = deviceFamily
        ? { family: store.family(deviceFamily)?.name, learners: store.learners(deviceFamily).map((l) => ({ id: l.id, name: l.display_name, avatar: l.avatar })) }
        : null;
      return { user: publicUser(user), device };
    },

    'POST /api/login': async (req, res) => {
      const b = await readJson(req);
      const username = str(b.username, 64).toLowerCase();
      if (!ipLimit.take(`ip:${ip(req)}`)) fail(429, 'slow_down');
      const left = pwLock.locked(username);
      if (left) fail(429, 'locked', { retry_after_s: Math.ceil(left / 1000) });
      const u = username ? store.userByName(username) : null;
      if (!verifySecret(String(b.password ?? ''), u?.pw_hash) || !u || u.role === 'learner') {
        pwLock.fail(username);
        fail(401, 'wrong_login');
      }
      pwLock.ok(username);
      startSession(req, res, u);
      return { user: publicUser(u) };
    },

    'POST /api/login/pin': async (req, res) => {
      const b = await readJson(req);
      const { deviceFamily } = who(req);
      if (!deviceFamily) fail(403, 'device_not_trusted');
      if (!ipLimit.take(`ip:${ip(req)}`)) fail(429, 'slow_down');
      const l = store.user(int(b.learner_id, 1, 1e12, 0));
      if (!l || l.role !== 'learner' || l.family_id !== deviceFamily) fail(404, 'no_such_learner');
      const key = `pin:${l.id}`;
      const left = pinLock.locked(key);
      if (left) fail(429, 'locked', { retry_after_s: Math.ceil(left / 1000) });
      if (!verifySecret(String(b.pin ?? ''), l.pin_hash)) {
        pinLock.fail(key);
        fail(401, 'wrong_pin');
      }
      pinLock.ok(key);
      startSession(req, res, l);
      return { user: publicUser(l) };
    },

    'POST /api/logout': (req, res) => {
      const t = parseCookies(req.headers.cookie)[SID];
      if (t) {
        store.dropSession(tokenHash(t));
        sudo.delete(tokenHash(t));
      }
      setCookie(req, res, SID, '', 0);
      return { ok: true };
    },

    // "Forgot password?" on the sign-in page: {login: username or email}. The answer is the same whether or not the
    // account exists or has a confirmed address, and comes before the email is sent (no timing hint either).
    'POST /api/password/forgot': async (req) => {
      const b = await readJson(req);
      const login = str(b.login, 254).trim();
      if (!login) fail(400, 'login_required');
      if (!resetReady()) return { mail_ready: false };
      if (!forgotIpLimit.take(`forgot:${ip(req)}`)) fail(429, 'forgot_slow_down');
      forgotLater(login);
      return { mail_ready: true };
    },

    'GET /api/invite/:token': (req, res, [token]) => {
      const inv = store.invite(tokenHash(token));
      if (!inv) fail(404, 'invite_invalid');
      return { kind: inv.kind, username: inv.kind === 'reset' ? store.user(inv.user_id)?.username : undefined };
    },

    'POST /api/invite/:token': async (req, res, [token]) => {
      const b = await readJson(req);
      const hash = tokenHash(token);
      const inv = store.invite(hash);
      if (!inv) fail(404, 'invite_invalid');
      if (!validPassword(b.password)) fail(400, 'bad_password');
      let user;
      if (inv.kind === 'reset') {
        user = store.user(inv.user_id);
        if (!user) fail(404, 'invite_invalid');
        if (!store.useInvite(hash)) fail(404, 'invite_invalid');
        store.updateUser(user.id, { pw_hash: hashSecret(b.password) });
        store.dropSessionsOf(user.id);
        store.dropResetsOf(user.id);
        if (user.username) pwLock.ok(user.username);
        if (user.email_verified) notify(user, user.email, 'mail.noticePassword');
      } else {
        const username = str(b.username, 64);
        const family = str(b.family_name, 40);
        const name = str(b.name, 30) || username;
        if (!validUsername(username)) fail(400, 'bad_username');
        if (!family) fail(400, 'family_required');
        if (store.userByName(username)) fail(409, 'username_taken');
        user = store.tx(() => {
          if (store.q('UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').run(now(), hash).changes !== 1) fail(404, 'invite_invalid');
          const fid = store.createFamily(family);
          const id = store.createUser({ family_id: fid, role: inv.kind === 'admin' ? 'admin' : 'parent', username: username.toLowerCase(), display_name: name, pw_hash: hashSecret(b.password) });
          return store.user(id);
        });
      }
      startSession(req, res, user);
      return { user: publicUser(user) };
    },

    // ---- parents
    'GET /api/family': (req) => {
      const u = requireParent(who(req).user);
      const { deviceFamily } = who(req);
      return {
        family: store.family(u.family_id),
        learners: store.learners(u.family_id).map((l) => learnerSummary(l)),
        device_trusted: deviceFamily === u.family_id,
        avatars: AVATARS,
      };
    },

    'POST /api/learners': async (req) => {
      const u = requireParent(who(req).user);
      const f = learnerFields(await readJson(req), { creating: true });
      if (store.learners(u.family_id).length >= 12) fail(400, 'too_many_learners');
      const id = store.createUser({ ...f, family_id: u.family_id, role: 'learner' });
      if (f.khan_unit) {
        store.updateUser(id, { khan_unit: f.khan_unit });
        store.addSeed(id, 'khan', { unit: f.khan_unit });
      }
      return { learner: learnerSummary(store.user(id)) };
    },

    'PUT /api/learners/:id': async (req, res, [id]) => {
      const u = requireParent(who(req).user);
      const l = ownLearner(u, Number(id));
      const b = await readJson(req);
      const f = learnerFields(b, { creating: false });
      store.updateUser(l.id, f);
      khanChanged(l, f);
      if (f.pin_hash) {
        store.dropSessionsOf(l.id);
        pinLock.ok(`pin:${l.id}`);
      }
      return { learner: learnerSummary(store.user(l.id)) };
    },

    'GET /api/learners/:id': (req, res, [id]) => {
      const u = requireParent(who(req).user);
      const l = ownLearner(u, Number(id));
      return { learner: learnerSummary(l), progress: store.progress(l.id), activity: store.activity(l.id), tutor: store.tutorTranscript(l.id), challenges: store.challengeActivity(l.id) };
    },

    // one challenge for a parent: every try (result, mix-ups, code) and the Coach conversation about it
    'GET /api/learners/:id/challenges/:cid': (req, res, [id, cid]) => {
      const u = requireParent(who(req).user);
      const l = ownLearner(u, Number(id));
      const c = decodeURIComponent(cid);
      if (!/^[a-z0-9-]{1,80}$/.test(c)) fail(404, 'not_found');
      return { challenge_id: c, attempts: store.challengeAttempts(l.id, c), tutor: store.tutorTranscript(l.id, 200, c), status: store.challengeStatuses(l.id, c)[c] || null };
    },

    // ---- the weekly summary: GET ?start=YYYY-MM-DD (a Monday; any day picks its week; default this week)&locale=en|zh
    'GET /api/learners/:id/week': (req, res, [id]) => {
      const u = requireParent(who(req).user);
      const l = ownLearner(u, Number(id));
      const week = weekParam(req);
      const locale = localeOf(new URL(req.url, 'http://x').searchParams.get('locale'));
      const ai = store.summary(l.id, week.start, locale);
      return {
        summary: weeklySummary(store, l.id, week),
        ai: ai && ai.text ? { text: ai.text, model: ai.model, local: !!ai.local, created_at: ai.created_at } : null,
        ai_available: !!tutor && tutor.summaryAvailable(l),
        ai_left: Math.max(0, SUMMARIES_PER_WEEK - store.summaryCount(l.id, week.start)),
      };
    },

    // ---- write (or rewrite) the AI paragraph for a week: {start, locale}
    'POST /api/learners/:id/week': async (req, res, [id]) => {
      const u = requireParent(who(req).user);
      const l = ownLearner(u, Number(id));
      const b = await readJson(req);
      const week = weekOf(now(), typeof b.start === 'string' ? b.start : null) || fail(400, 'bad_week');
      const locale = localeOf(b.locale);
      const t = requireTutor();
      if (!summaryLimit.take(`summary:${u.id}`)) fail(429, 'slow_down');
      if (store.summaryCount(l.id, week.start) >= SUMMARIES_PER_WEEK) fail(429, 'summary_limit');
      const summary = weeklySummary(store, l.id, week);
      if (summary.week.future) fail(400, 'bad_week');
      try {
        const r = await t.summarize(l, summary, locale);
        return { ai: { text: r.text, model: r.model, local: !!r.local, created_at: now() }, ai_left: Math.max(0, SUMMARIES_PER_WEEK - store.summaryCount(l.id, week.start)) };
      } catch (e) {
        if (e instanceof HttpError) throw e;
        fail(503, `ai_${e.code || 'unavailable'}`);
      }
    },

    // ---- "confirm it's you" (see requireSudo)
    'GET /api/me/sudo': (req) => {
      requireParent(who(req).user);
      return { until: sudoUntil(req) };
    },

    'POST /api/me/sudo': async (req) => {
      const u = requireParent(who(req).user);
      const b = await readJson(req);
      requirePassword(u, b.password);
      for (const [h, until] of sudo) if (until <= now()) sudo.delete(h);
      sudo.set(sessionHash(req), now() + SUDO_MS);
      return { until: sudoUntil(req) };
    },

    // ---- the parent's own email, for the weekly summary
    'GET /api/me/email': (req) => emailView(requireParent(who(req).user)),

    // {email, weekly, ai, locale}: a new address is not used until its owner opens the link sent to it
    'PUT /api/me/email': async (req) => {
      const u = requireParent(who(req).user);
      const b = await readJson(req);
      const email = str(b.email, 254);
      if (email && !validEmail(email)) fail(400, 'bad_email');
      const f = { weekly_ai: b.ai === false ? 0 : 1, locale: localeOf(b.locale), weekly_email: b.weekly === true ? 1 : 0 };
      if (f.weekly_email && !u.weekly_email) f.weekly_since = now();
      const changed = email.toLowerCase() !== (u.email || '').toLowerCase();
      if (changed && !email) Object.assign(f, { email: null, email_verified: 0, email_token: null, email_token_expires: null, weekly_email: 0 });
      else if (changed) {
        if (!mailer || !mailer.ready()) fail(503, 'mail_off');
        // a confirmed address can reset the password, so setting one needs the password (not just a signed-in browser)
        requirePassword(u, b.password);
        Object.assign(f, { email, email_verified: 0, email_token: null, email_off: u.email_off || newToken() });
      }
      store.updateUser(u.id, f);
      if (changed && u.email_verified) notify(u, u.email, email ? 'mail.noticeEmail' : 'mail.noticeEmailRemoved', { email });
      const confirm_error = changed && email ? await sendConfirm(req, store.user(u.id)) : null;
      return { ...emailView(store.user(u.id)), confirm_sent: changed && !!email && !confirm_error, confirm_error };
    },

    'POST /api/me/email/resend': async (req) => {
      const u = requireParent(who(req).user);
      if (!u.email || u.email_verified) fail(400, 'nothing_to_confirm');
      const err = await sendConfirm(req, u);
      if (err) fail(err === 'slow_down' ? 429 : 503, err);
      return { ...emailView(store.user(u.id)), confirm_sent: true };
    },

    // the link in the confirmation email (works without signing in: the token is the proof)
    'POST /api/email/confirm': async (req) => {
      if (!tokenLimit.take(`tok:${ip(req)}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      const u = store.userByEmailToken(tokenHash(str(b.token, 100)));
      if (!u) fail(400, 'bad_token');
      store.updateUser(u.id, { email_verified: 1, email_token: null, email_token_expires: null });
      return { email: u.email, weekly: !!u.weekly_email };
    },

    // the "stop these emails" link at the bottom of every weekly email
    'POST /api/email/off': async (req) => {
      if (!tokenLimit.take(`tok:${ip(req)}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      const u = store.userByEmailOff(str(b.token, 100));
      if (!u) fail(400, 'bad_token');
      store.updateUser(u.id, { weekly_email: 0 });
      return { off: true };
    },

    // email a week's summary to yourself right now: {start?} (default: the week that just ended)
    'POST /api/me/email/send': async (req) => {
      const u = requireParent(who(req).user);
      const m = requireMailer();
      if (!u.email || !u.email_verified) fail(400, 'email_unconfirmed');
      if (!m.ready()) fail(503, 'mail_off');
      const b = await readJson(req);
      const week = typeof b.start === 'string' ? weekOf(now(), b.start) || fail(400, 'bad_week') : lastWeek(now());
      if (week.from > now()) fail(400, 'bad_week');
      if (!sendNowLimit.take(`send:${u.id}`)) fail(429, 'slow_down');
      const r = await weeklyMail.sendWeek(u, week, { siteUrl: siteUrl(req), kind: 'weekly_now' });
      if (!r.ok) fail(r.code === 'no_kids' ? 400 : 502, r.code === 'no_kids' ? 'no_kids' : 'mail_failed');
      return { sent: true, week: week.start, to: u.email };
    },

    'POST /api/device': (req, res) => {
      const u = requireParent(who(req).user);
      const old = parseCookies(req.headers.cookie)[DEV];
      if (old) store.dropDevice(tokenHash(old));
      const t = newToken();
      store.addDevice(tokenHash(t), u.family_id, u.id, TTL.device);
      setCookie(req, res, DEV, t, TTL.device);
      return { device_trusted: true };
    },

    'DELETE /api/device': (req, res) => {
      const t = parseCookies(req.headers.cookie)[DEV];
      if (t) store.dropDevice(tokenHash(t));
      setCookie(req, res, DEV, '', 0);
      return { device_trusted: false };
    },

    // ---- admin
    'POST /api/admin/invites': (req) => {
      const u = requireParent(who(req).user);
      if (u.role !== 'admin') fail(403, 'admins_only');
      requireSudo(req);
      const t = newToken();
      store.addInvite(tokenHash(t), 'parent', { createdBy: u.id, ttlMs: TTL.invite });
      return { token: t, expires_at: now() + TTL.invite };
    },

    'GET /api/admin/families': (req) => {
      requireAdmin(who(req).user);
      const accounts = store.parentAccounts().map((a) => ({ id: a.id, family_id: a.family_id, role: a.role, username: a.username, name: a.display_name, email: !!a.email_verified, disabled: !!a.disabled }));
      return { families: store.families(), accounts };
    },

    // a one-use link (24 hours) to choose a new password, for the admin to hand to a parent who forgot theirs
    // after "confirm it's you", so a signed-in browser alone can't hand out (or take over) accounts
    'POST /api/admin/users/:id/reset': (req, res, [id]) => {
      const me = requireAdmin(who(req).user);
      requireSudo(req);
      const u = store.user(int(Number(id), 1, 1e12, 0));
      if (!u || u.role === 'learner') fail(404, 'no_such_user');
      const t = newToken();
      store.addInvite(tokenHash(t), 'reset', { userId: u.id, createdBy: me.id, ttlMs: TTL.reset });
      return { token: t, username: u.username, expires_at: now() + TTL.reset };
    },

    // ---- AI tutor settings (site admin): provider, model, budgets. API keys are read from the server's environment
    // and never pass through here; the page only learns whether the named variable is set.
    'GET /api/admin/ai': (req) => {
      requireAdmin(who(req).user);
      const t = requireTutor();
      return { settings: t.publicSettings(), usage: t.usage() };
    },

    'PUT /api/admin/ai': async (req) => {
      requireAdmin(who(req).user);
      requireSudo(req);
      const t = requireTutor();
      try {
        t.save(await readJson(req));
      } catch (e) {
        if (String(e.message).startsWith('bad_provider')) fail(400, 'bad_provider', { field: e.message.split(': ')[1] });
        throw e;
      }
      return { settings: t.publicSettings(), usage: t.usage() };
    },

    // a family's monthly allowance on the site's paid AI ("Site plan"): {plan_monthly: null | n | -1 (no limit)}
    'PUT /api/admin/families/:id/plan': async (req, res, [id]) => {
      requireAdmin(who(req).user);
      requireSudo(req);
      const t = requireTutor();
      if (!store.family(Number(id))) fail(404, 'not_found');
      const b = await readJson(req);
      try {
        t.setPlan(Number(id), b.plan_monthly);
      } catch (e) {
        if (e.code === 'bad_plan') fail(400, 'bad_plan');
        throw e;
      }
      return { usage: t.usage() };
    },

    // ---- the SSH connection to the machine with the site's local AI (when a provider is set to "through SSH")
    'POST /api/admin/ai/ssh/key': async (req) => {
      requireAdmin(who(req).user);
      requireSudo(req);
      const t = requireTutor();
      if (!t.tunnels) fail(503, 'no_ssh');
      try {
        return { public_key: await t.tunnels.makeKey() };
      } catch (e) {
        fail(500, 'ssh_keygen_failed', { detail: String(e.stderr || e.message).slice(0, 200) });
      }
    },

    'POST /api/admin/ai/ssh/scan': async (req) => {
      requireAdmin(who(req).user);
      requireSudo(req);
      const t = requireTutor();
      if (!t.tunnels) fail(503, 'no_ssh');
      if (!sshLimit.take(`s:${who(req).user.id}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      try {
        const keys = await t.tunnels.scanHost(b.host, b.port);
        return { keys: keys.map(({ type, fingerprint }) => ({ type, fingerprint })), trusted: t.tunnels.trusted(b.host, Number(b.port) || 22) };
      } catch (e) {
        if (String(e.message).startsWith('bad_provider')) fail(400, 'bad_provider', { field: e.message.split(': ')[1] });
        fail(502, e.code || 'scan_failed', { detail: e.detail || '' });
      }
    },

    'POST /api/admin/ai/ssh/trust': async (req) => {
      requireAdmin(who(req).user);
      requireSudo(req);
      const t = requireTutor();
      if (!t.tunnels) fail(503, 'no_ssh');
      if (!sshLimit.take(`s:${who(req).user.id}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      try {
        await t.tunnels.trustHost(b.host, Number(b.port) || 22, String(b.fingerprint || ''));
        return { ok: true };
      } catch (e) {
        if (String(e.message).startsWith('bad_provider')) fail(400, 'bad_provider', { field: e.message.split(': ')[1] });
        fail(e.code === 'fingerprint_changed' ? 409 : 502, e.code || 'scan_failed', { detail: e.detail || '' });
      }
    },

    'POST /api/admin/ai/test': async (req) => {
      requireAdmin(who(req).user);
      requireSudo(req);
      const t = requireTutor();
      const b = await readJson(req);
      try {
        return await t.test(b.provider);
      } catch (e) {
        if (String(e.message).startsWith('bad_provider')) fail(400, 'bad_provider', { field: e.message.split(': ')[1] });
        throw e;
      }
    },

    // ---- email settings (site admin): the mail account the site sends from. The password is never sent back.
    'GET /api/admin/mail': (req) => {
      requireAdmin(who(req).user);
      const m = requireMailer();
      return { settings: m.publicSettings(), recent: store.recentMail(15), site_url_guess: siteUrl(req), callback_url: `${siteUrl(req)}${CALLBACK_PATH}` };
    },

    'PUT /api/admin/mail': async (req) => {
      requireAdmin(who(req).user);
      requireSudo(req);
      const m = requireMailer();
      const b = await readJson(req);
      const guess = `${secure(req) ? 'https' : 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}${base.replace(/\/$/, '')}/`;
      m.save(b, { siteUrl: guess });
      return { settings: m.publicSettings(), recent: store.recentMail(15), site_url_guess: guess, callback_url: `${siteUrl(req)}${CALLBACK_PATH}` };
    },

    // {settings…, password?, to}: try the settings on the page (saved or not) by sending a test email
    'POST /api/admin/mail/test': async (req) => {
      const u = requireAdmin(who(req).user);
      requireSudo(req);
      const m = requireMailer();
      if (!testMailLimit.take(`mailtest:${u.id}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      return m.test(b, str(b.to, 254) || u.email || '');
    },

    // ---- signing in to the mail account with Microsoft or Google (mail-oauth.js). Start and poll need the admin and
    // "confirm it's you"; Google comes back to the callback without our cookie (it is SameSite=Strict), and the
    // sign-in's random, single-use state stands in for it there.
    'POST /api/admin/mail/oauth/start': async (req) => {
      const u = requireAdmin(who(req).user);
      requireSudo(req);
      const m = requireMailer();
      if (!oauthLimit.take(`oauth:${u.id}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      const provider = b.provider === 'google' ? 'google' : b.provider === 'microsoft' ? 'microsoft' : fail(400, 'bad_provider');
      const st = m.settings();
      const clientId = str(b.client_id, 200) || (provider === 'google' ? st.g_client_id : st.ms_client_id);
      try {
        return await m.oauth.start({
          provider,
          clientId,
          clientSecret: provider === 'google' ? str(b.client_secret, 500) || m.googleSecret() : '',
          tenant: str(b.tenant, 20) || st.ms_tenant,
          redirect: `${siteUrl(req)}${CALLBACK_PATH}`,
          owner: u.id,
        });
      } catch (e) {
        if (e.code && /^(bad_|oauth_|ECONNECTION)/.test(e.code)) fail(400, e.code, { message: e.message });
        throw e;
      }
    },

    // no "confirm it's you" here: it may run out while the admin is signing in at Microsoft, and the flow is already
    // the admin's own (started with it), known only to the page that started it
    'POST /api/admin/mail/oauth/poll': async (req) => {
      const u = requireAdmin(who(req).user);
      const m = requireMailer();
      const b = await readJson(req);
      let f;
      try {
        f = await m.oauth.poll(str(b.flow, 100), u.id);
      } catch (e) {
        if (e.code === 'oauth_expired') return { status: 'failed', code: 'oauth_expired' };
        if (e.code === 'ECONNECTION') return { status: 'pending' }; // try again at the next poll
        throw e;
      }
      return oauthOutcome(m, f);
    },

    'POST /api/admin/mail/oauth/disconnect': async (req) => {
      requireAdmin(who(req).user);
      requireSudo(req);
      const m = requireMailer();
      m.disconnect();
      return { settings: m.publicSettings() };
    },

    'GET /api/mail/oauth/callback': async (req, res) => {
      const m = requireMailer();
      const q = new URL(req.url, 'http://x').searchParams;
      let code = 'ok';
      try {
        const f = await m.oauth.callback({ state: q.get('state'), code: q.get('code'), error: q.get('error') });
        const out = oauthOutcome(m, f);
        if (out.status !== 'done') code = out.code || 'oauth_failed';
      } catch (e) {
        code = e.code === 'oauth_expired' ? 'oauth_expired' : 'oauth_failed';
        if (e.code !== 'oauth_expired') console.error('mail sign-in failed', e.message);
      }
      res.writeHead(303, { Location: `${siteUrl(req)}#/admin/mail?signin=${encodeURIComponent(code)}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      res.end();
    },

    // ---- Coach (kids)
    'GET /api/tutor/:challenge': (req, res, [cid]) => {
      const l = requireLearner(who(req).user);
      if (!store.content.challenges[cid]) fail(404, 'unknown_challenge');
      if (!tutor) return { status: { available: false, reason: 'off' }, thread: [] };
      return { status: tutor.kidStatus(l), thread: store.tutorThread(l.id, cid, now() - DAY, 30) };
    },

    'POST /api/tutor': async (req) => {
      const l = requireLearner(who(req).user);
      const t = requireTutor();
      if (tutorBusy.has(l.id) || !tutorLimit.take(`tutor:${l.id}`)) fail(429, 'slow_down');
      const q = tutorQuestion(l, await readJson(req));
      tutorBusy.add(l.id);
      try {
        return await t.ask(l, q);
      } finally {
        tutorBusy.delete(l.id);
      }
    },

    // ---- Coach on the family's home AI: the request for the kid's browser to send it, then the reply to check
    'POST /api/tutor/home': async (req) => {
      const l = requireLearner(who(req).user);
      const t = requireTutor();
      if (!tutorLimit.take(`tutor:${l.id}`)) fail(429, 'slow_down');
      const r = t.prepareHome(l, tutorQuestion(l, await readJson(req)));
      return r || fail(409, 'no_home');
    },

    'POST /api/tutor/home/reply': async (req) => {
      const l = requireLearner(who(req).user);
      const t = requireTutor();
      const b = await readJson(req);
      const r = t.finishHome(l, typeof b.token === 'string' ? b.token : '', b);
      return r || fail(409, 'expired');
    },

    // ---- where a family's Coach answers come from (any parent of the family; saving and testing a key after
    // "confirm it's you"). Keys are kept on the server: the page only learns whether one is saved and its last 4.
    'GET /api/family/ai': (req) => {
      const u = requireParent(who(req).user);
      return requireTutor().familyView(u.family_id);
    },

    'PUT /api/family/ai': async (req) => {
      const u = requireParent(who(req).user);
      requireSudo(req);
      const t = requireTutor();
      try {
        return t.saveFamily(u.family_id, await readJson(req));
      } catch (e) {
        if (String(e.message).startsWith('bad_provider')) fail(400, 'bad_provider', { field: e.message.split(': ')[1] });
        throw e;
      }
    },

    'POST /api/family/ai/test': async (req) => {
      const u = requireParent(who(req).user);
      requireSudo(req);
      const t = requireTutor();
      if (!familyAiTestLimit.take(`fait:${u.id}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      try {
        return await t.testFamily(u.family_id, b.provider);
      } catch (e) {
        if (String(e.message).startsWith('bad_provider')) fail(400, 'bad_provider', { field: e.message.split(': ')[1] });
        throw e;
      }
    },

    // ---- learners
    'GET /api/progress': (req) => {
      const l = requireLearner(who(req).user);
      return store.progress(l.id);
    },

    'POST /api/attempts': async (req) => {
      const l = requireLearner(who(req).user);
      if (!attemptLimit.take(`a:${l.id}`)) fail(429, 'slow_down');
      const r = store.recordAttempt(l.id, cleanAttempt(await readJson(req)));
      return { attempt_id: r.attempt_id, events: r.events, challenge_status: r.status, states: r.states };
    },

    // the warm-up's findings: {kps: {kp: p}} (its answers were saved as attempts on the way)
    'POST /api/placement': async (req) => {
      const l = requireLearner(who(req).user);
      if (!attemptLimit.take(`a:${l.id}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      const kps = {};
      const known = new Set(store.content.units.flatMap((u) => u.kps.map((k) => k.id)));
      for (const [kp, p] of Object.entries(b.kps && typeof b.kps === 'object' ? b.kps : {}).slice(0, 200)) {
        if (known.has(kp) && typeof p === 'number' && p >= 0.01 && p <= 0.99) kps[kp] = Math.round(p * 100) / 100;
      }
      store.addSeed(l.id, 'placement', { kps });
      return { progress: store.progress(l.id) };
    },

    // ---- the playground's saved programs (kids)
    'GET /api/programs': (req) => {
      const l = requireLearner(who(req).user);
      return { programs: store.programs(l.id), max: PROGRAMS_MAX };
    },

    'POST /api/programs': async (req) => {
      const l = requireLearner(who(req).user);
      if (!programLimit.take(`p:${l.id}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      if (store.programCount(l.id) >= PROGRAMS_MAX) fail(409, 'too_many_programs');
      const code = programCode(b.code) ?? '';
      const example = typeof b.example === 'string' && /^[a-z0-9-]{1,40}$/.test(b.example) ? b.example : null;
      return { program: store.addProgram(l.id, { name: str(b.name, PROGRAM_NAME_MAX) || 'Program', code, example }) };
    },

    'PUT /api/programs/:id': async (req, res, [id]) => {
      const l = requireLearner(who(req).user);
      if (!programLimit.take(`p:${l.id}`)) fail(429, 'slow_down');
      const b = await readJson(req);
      const p = store.updateProgram(l.id, Number(id), { name: str(b.name, PROGRAM_NAME_MAX) || null, code: programCode(b.code) });
      return { program: p || fail(404, 'unknown_program') };
    },

    'DELETE /api/programs/:id': (req, res, [id]) => {
      const l = requireLearner(who(req).user);
      if (!store.deleteProgram(l.id, Number(id))) fail(404, 'unknown_program');
      return { ok: true };
    },

    'POST /api/import': async (req) => {
      const l = requireLearner(who(req).user);
      const b = await readJson(req);
      const list = (Array.isArray(b.attempts) ? b.attempts : []).slice(0, 500).flatMap((a) => {
        if (!a || !store.content.challenges[a.challenge_id] || !['solved', 'wrong', 'revealed'].includes(a.outcome)) return [];
        const at = int(a.at, 1.5e12, now(), null);
        if (!at) return [];
        const tags = Array.isArray(a.tags) ? a.tags.filter((t) => store.content.misconceptions[t]).slice(0, 5) : [];
        return [{ challenge_id: a.challenge_id, outcome: a.outcome, tags, hints: int(a.hints, 0, 10, 0), at }];
      });
      const n = store.importAttempts(l.id, list);
      return { imported: n, progress: store.progress(l.id) };
    },
  };

  // compile "METHOD /path/:param" into matchers
  const table = Object.entries(routes).map(([key, fn]) => {
    const [method, pattern] = key.split(' ');
    const re = new RegExp(`^${pattern.replace(/:[a-z]+/g, '([^/]+)')}$`);
    return { method, re, fn };
  });

  /** Handle /api/* (except /api/health). Returns false if no route matched. */
  return async function handle(req, res, urlPath, sendJson) {
    const matches = table.filter((r) => r.re.test(urlPath));
    if (!matches.length) return false;
    const route = matches.find((r) => r.method === req.method);
    if (!route) {
      sendJson(res, 405, { error: 'method_not_allowed' });
      return true;
    }
    try {
      if (req.method !== 'GET') {
        // CSRF: cookies are SameSite=Strict; also refuse cross-site requests by Origin
        const origin = req.headers.origin;
        const host = req.headers['x-forwarded-host'] || req.headers.host;
        if (origin && (() => { try { return new URL(origin).host !== host; } catch { return true; } })()) fail(403, 'bad_origin');
      }
      const args = urlPath.match(route.re).slice(1).map(decodeURIComponent);
      const out = await route.fn(req, res, args);
      if (!res.headersSent) sendJson(res, 200, out); // a route may answer by itself (a redirect)
    } catch (e) {
      if (e instanceof HttpError) sendJson(res, e.status, { error: e.code, ...e.extra });
      else {
        console.error('api error', req.method, urlPath, e);
        sendJson(res, 500, { error: 'server_error' });
      }
    }
    return true;
  };
}
