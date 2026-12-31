// Outgoing email through the site's own mail account (SMTP, via nodemailer): address confirmations, test emails
// and parents' weekly summaries (weekly-mail.js). Nothing is sent until the site admin fills in the email settings.
//
// The password is pasted on the admin page and kept in the secrets file (id m_…), or comes from JCODE_SMTP_PASSWORD;
// it never reaches the browser, the database or the backups. JCODE_MAIL_MOCK=1 (tests, e2e) sends nothing: emails go
// to memory and, with a data directory, to $JCODE_DATA/outbox/*.json.
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { hint } from './ai/secrets.js';
import { createOAuth, PROVIDERS, TENANTS } from './mail-oauth.js';

export const SECURITY = ['starttls', 'tls', 'none'];
export const AUTHS = ['password', ...PROVIDERS];
export const DEFAULT_MAIL = {
  enabled: false,
  auth: 'password', // or 'microsoft' / 'google': signed in, sending through the service's API (mail-oauth.js)
  host: '',
  port: 587,
  security: 'starttls',
  user: '',
  password_ref: '',
  from: '',
  from_name: 'jcode',
  send_hour: 8,
  site_url: '',
  ms_client_id: '',
  ms_tenant: 'common',
  g_client_id: '',
  g_secret_ref: '',
  oauth_token_ref: '',
  oauth_account: '',
  oauth_client_id: '', // the app and tenant the sign-in belongs to: set by connect() only
  oauth_tenant: '',
};
export const PASSWORD_ENV = 'JCODE_SMTP_PASSWORD';
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

export const validEmail = (v) => typeof v === 'string' && v.length <= 254 && EMAIL.test(v);
export const mockMail = () => process.env.JCODE_MAIL_MOCK === '1';

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Settings from the admin page (or the database), checked and filled in. */
export function cleanMail(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const port = Number(r.port);
  const hour = Number(r.send_hour);
  const site = str(r.site_url, 300);
  const ref = (v) => (/^o_[a-f0-9]{16}$/.test(v || '') ? v : '');
  const clientId = (v) => (/^[A-Za-z0-9._-]{8,200}$/.test(str(v, 200)) ? str(v, 200) : '');
  const account = validEmail(str(r.oauth_account, 254)) ? str(r.oauth_account, 254) : '';
  const token = ref(r.oauth_token_ref);
  const auth = PROVIDERS.includes(r.auth) && token && account ? r.auth : 'password';
  return {
    enabled: r.enabled === true,
    auth,
    host: str(r.host, 200).replace(/[^a-zA-Z0-9.\-:[\]]/g, ''),
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_MAIL.port,
    security: SECURITY.includes(r.security) ? r.security : DEFAULT_MAIL.security,
    user: str(r.user, 200),
    password_ref: /^m_[a-f0-9]{16}$/.test(r.password_ref || '') ? r.password_ref : '',
    from: validEmail(str(r.from, 254)) ? str(r.from, 254) : '',
    from_name: str(r.from_name, 60).replace(/["<>\r\n]/g, '') || DEFAULT_MAIL.from_name,
    send_hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : DEFAULT_MAIL.send_hour,
    site_url: /^https?:\/\/[^\s"<>]+$/.test(site) ? site.replace(/\/?$/, '/') : '',
    ms_client_id: clientId(r.ms_client_id),
    ms_tenant: TENANTS.includes(r.ms_tenant) ? r.ms_tenant : 'common',
    g_client_id: clientId(r.g_client_id),
    g_secret_ref: ref(r.g_secret_ref),
    oauth_token_ref: auth === 'password' ? '' : token,
    oauth_account: auth === 'password' ? '' : account,
    oauth_client_id: auth === 'password' ? '' : clientId(r.oauth_client_id),
    oauth_tenant: auth === 'microsoft' && TENANTS.includes(r.oauth_tenant) ? r.oauth_tenant : '',
  };
}

const fail = (code) => {
  throw Object.assign(new Error(code), { code });
};
/** The From address when the page left it empty: the user name, if that is an address (most services require it). */
const withFrom = (s) => (s.from || !validEmail(s.user) ? s : { ...s, from: s.user });

/**
 * @param {{store, secrets, now?, transportFor?, oauth?}} opts transportFor(config) makes a nodemailer transport and
 *   oauth is the sign-in helper (tests swap both)
 */
export function createMailer({ store, secrets, now = Date.now, transportFor = (cfg) => nodemailer.createTransport(cfg), oauth = createOAuth({ now, mock: mockMail }) }) {
  const outbox = []; // mock mode: what would have been sent
  const outDir = store.dir ? path.join(store.dir, 'outbox') : null;
  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' }); // builds the message, sends nothing

  const settings = () => cleanMail(store.setting('mail', null) || DEFAULT_MAIL);
  const passwordOf = (s, typed = '') => typed || secrets.get(s.password_ref) || process.env[PASSWORD_ENV] || '';
  const passwordSource = (s) => (secrets.get(s.password_ref) ? 'saved' : process.env[PASSWORD_ENV] ? 'env' : '');
  const signedIn = (s) => s.auth !== 'password' && !!secrets.get(s.oauth_token_ref) && !!s.oauth_account;
  /** The address mail goes out from: a signed-in account can only send as itself. */
  const fromOf = (s) => (s.auth !== 'password' ? s.oauth_account : s.from);
  /** Can it send? Mock mode only needs the switch on and a From address. */
  const ready = (s = settings()) => s.enabled && !!fromOf(s) && (mockMail() || (s.auth !== 'password' ? signedIn(s) : !!s.host && (!s.user || !!passwordOf(s))));

  function mockTransport() {
    return {
      async sendMail(m) {
        const msg = { ...m, at: now() };
        outbox.push(msg);
        if (outDir) {
          fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
          fs.writeFileSync(path.join(outDir, `${msg.at}-${outbox.length}.json`), JSON.stringify(msg, null, 1));
        }
        return { messageId: `<mock-${outbox.length}@jcode>` };
      },
    };
  }

  function transport(s, typed = '', typedOnly = false) {
    if (mockMail()) return mockTransport();
    const pass = typedOnly ? typed : passwordOf(s, typed);
    return transportFor({
      host: s.host,
      port: s.port,
      secure: s.security === 'tls',
      requireTLS: s.security === 'starttls',
      ignoreTLS: s.security === 'none',
      auth: s.user ? { user: s.user, pass } : undefined,
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 30000,
    });
  }

  /** The saved sign-in, read at once (before any wait), so a token renewed meanwhile by another email is no problem. */
  const signIn = (s) => ({
    provider: s.auth,
    clientId: s.oauth_client_id || (s.auth === 'google' ? s.g_client_id : s.ms_client_id),
    clientSecret: secrets.get(s.g_secret_ref),
    tenant: s.oauth_tenant || s.ms_tenant,
    refreshToken: secrets.get(s.oauth_token_ref),
  });

  /** Microsoft may hand out a new refresh token with each access token: keep the newest. */
  function keepRefresh(s, refreshToken) {
    const cur = settings();
    if (!refreshToken || refreshToken === secrets.get(cur.oauth_token_ref)) return;
    if (cur.auth !== s.auth || cur.oauth_account !== s.oauth_account || cur.oauth_client_id !== s.oauth_client_id) return; // signed in again (or out) meanwhile
    const ref = secrets.add(refreshToken, 'o');
    store.setSetting('mail', { ...cur, oauth_token_ref: ref });
    secrets.keepOnly([ref, cur.g_secret_ref], 'o');
  }

  /** Send one email. msg: {to, subject, text, html, headers?}. Throws an Error with .code on failure. */
  async function send(msg, s = settings(), { force = false, typed = '', typedOnly = false } = {}) {
    if (!force && !ready(s)) throw Object.assign(new Error('mail_off'), { code: 'mail_off' });
    const mail = { from: { name: s.from_name, address: fromOf(s) }, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html, headers: msg.headers };
    try {
      if (mockMail()) return await mockTransport().sendMail(s.auth !== 'password' ? { ...mail, via: s.auth } : mail);
      if (s.auth !== 'password') {
        if (!signedIn(s)) fail('oauth_signin_again');
        const o = signIn(s);
        const built = await composer.sendMail(mail);
        try {
          const r = await oauth.sendRaw(o, built.message);
          keepRefresh(s, r.refreshToken);
        } catch (e) {
          keepRefresh(s, e.refreshToken);
          throw e;
        }
        return { messageId: built.messageId };
      }
      return await transport(s, typed, typedOnly).sendMail(mail);
    } catch (e) {
      // nodemailer codes: EAUTH, ECONNECTION, ETIMEDOUT, EENVELOPE, EMESSAGE, ESOCKET, EDNS, ...; sign-in: oauth_*, EOAUTH
      throw Object.assign(new Error(String(e.response || e.message || e).slice(0, 300)), { code: e.code || 'ESEND' });
    }
  }

  /** A finished sign-in (mail-oauth.js finish()): send from that account from now on. */
  function connect(r) {
    const old = settings();
    const tokenRef = secrets.add(r.refreshToken, 'o');
    const secretRef = r.provider === 'google' ? (r.clientSecret && r.clientSecret !== secrets.get(old.g_secret_ref) ? secrets.add(r.clientSecret, 'o') : old.g_secret_ref) : old.g_secret_ref;
    const s = cleanMail({
      ...old,
      auth: r.provider,
      oauth_token_ref: tokenRef,
      oauth_account: r.account,
      oauth_client_id: r.clientId,
      oauth_tenant: r.provider === 'microsoft' ? r.tenant || 'common' : '',
      ms_client_id: r.provider === 'microsoft' ? r.clientId : old.ms_client_id,
      ms_tenant: r.provider === 'microsoft' ? r.tenant || 'common' : old.ms_tenant,
      g_client_id: r.provider === 'google' ? r.clientId : old.g_client_id,
      g_secret_ref: secretRef,
    });
    store.setSetting('mail', s);
    secrets.keepOnly([s.oauth_token_ref, s.g_secret_ref], 'o');
    return s;
  }

  return {
    settings,
    ready,
    send,
    outbox,
    oauth,
    connect,
    /** Sign out: forget the token (the app's client ID and secret stay, so signing in again is one click). */
    disconnect() {
      const s = cleanMail({ ...settings(), auth: 'password', oauth_token_ref: '', oauth_account: '', oauth_client_id: '', oauth_tenant: '' });
      store.setSetting('mail', s);
      secrets.keepOnly([s.g_secret_ref], 'o');
      return s;
    },
    /** The saved Google client secret, to start a sign-in without typing it again. */
    googleSecret: (s = settings()) => secrets.get(s.g_secret_ref),
    /** For the admin page: never a password, token or secret; only whether one is set and its last 4 characters. */
    publicSettings(s = settings()) {
      const pw = passwordOf(s);
      const gs = secrets.get(s.g_secret_ref);
      return {
        ...s,
        password_ref: undefined,
        g_secret_ref: undefined,
        oauth_token_ref: undefined,
        password_set: !!pw,
        password_source: passwordSource(s),
        password_hint: hint(pw),
        password_env: PASSWORD_ENV,
        g_secret_set: !!gs,
        g_secret_hint: hint(gs),
        signed_in: signedIn(s),
        from_used: fromOf(s),
        ready: ready(s),
        mock: mockMail(),
      };
    },
    /** Save the admin page's settings. A typed password goes to the secrets file; remove_password forgets it. The
     *  sign-in is only changed by connect() and disconnect(); an app's client ID typed here is kept for next time. */
    save(raw, { siteUrl = '' } = {}) {
      const old = settings();
      const typed = str(raw.password, 500);
      let ref = old.password_ref;
      if (raw.remove_password === true) ref = '';
      if (typed) ref = secrets.add(typed, 'm');
      const s = withFrom(
        cleanMail({
          ...raw,
          password_ref: ref,
          site_url: str(raw.site_url, 300) || old.site_url || siteUrl,
          auth: old.auth,
          oauth_token_ref: old.oauth_token_ref,
          oauth_account: old.oauth_account,
          oauth_client_id: old.oauth_client_id,
          oauth_tenant: old.oauth_tenant,
          ms_client_id: raw.ms_client_id ?? old.ms_client_id,
          ms_tenant: raw.ms_tenant ?? old.ms_tenant,
          g_client_id: raw.g_client_id ?? old.g_client_id,
          g_secret_ref: old.g_secret_ref,
        }),
      );
      store.setSetting('mail', s);
      secrets.keepOnly([s.password_ref], 'm');
      return s;
    },
    /** Send a test email with the settings on the page (saved or not; a typed password is used once, not kept). A
     *  signed-in account is tested as saved. Problems with the page's settings come back as {ok: false, code}. */
    async test(raw, to) {
      const old = settings();
      let s;
      let typed = '';
      let typedOnly = false;
      if (old.auth !== 'password') {
        s = cleanMail({ ...old, enabled: true, from_name: raw.from_name ?? old.from_name });
      } else {
        // the saved password only goes to the saved server and account; a different one needs the password typed again
        const draft = cleanMail({ ...old, ...raw, auth: 'password' });
        const sameServer = draft.host === old.host && draft.port === old.port && draft.security === old.security && draft.user === old.user;
        s = withFrom(cleanMail({ ...old, ...raw, auth: 'password', enabled: true, password_ref: raw.remove_password === true || !sameServer ? '' : old.password_ref }));
        typedOnly = !sameServer; // not the saved password, nor the JCODE_SMTP_PASSWORD variable
        typed = str(raw.password, 500);
      }
      const problem = !validEmail(to) ? 'bad_email' : !fromOf(s) ? 'bad_from' : !mockMail() && s.auth === 'password' && !s.host ? 'bad_host' : '';
      if (problem) return { ok: false, code: problem, message: '' };
      const t0 = now();
      try {
        await send(
          {
            to,
            subject: 'jcode: test email / 测试邮件',
            text: 'This is a test email from jcode. Email works!\n\n这是一封来自 jcode 的测试邮件。邮件设置成功！\n',
          },
          s,
          { force: true, typed, typedOnly },
        );
        store.addMailLog({ kind: 'test', to_addr: to, status: 'sent' });
        return { ok: true, ms: now() - t0 };
      } catch (e) {
        store.addMailLog({ kind: 'test', to_addr: to, status: 'failed', error: `${e.code}: ${e.message}` });
        return { ok: false, code: e.code || 'ESEND', message: e.message };
      }
    },
  };
}
