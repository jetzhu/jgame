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

export const SECURITY = ['starttls', 'tls', 'none'];
export const DEFAULT_MAIL = { enabled: false, host: '', port: 587, security: 'starttls', user: '', password_ref: '', from: '', from_name: 'jcode', send_hour: 8, site_url: '' };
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
  return {
    enabled: r.enabled === true,
    host: str(r.host, 200).replace(/[^a-zA-Z0-9.\-:[\]]/g, ''),
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_MAIL.port,
    security: SECURITY.includes(r.security) ? r.security : DEFAULT_MAIL.security,
    user: str(r.user, 200),
    password_ref: /^m_[a-f0-9]{16}$/.test(r.password_ref || '') ? r.password_ref : '',
    from: validEmail(str(r.from, 254)) ? str(r.from, 254) : '',
    from_name: str(r.from_name, 60).replace(/["<>\r\n]/g, '') || DEFAULT_MAIL.from_name,
    send_hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : DEFAULT_MAIL.send_hour,
    site_url: /^https?:\/\/[^\s"<>]+$/.test(site) ? site.replace(/\/?$/, '/') : '',
  };
}

/**
 * @param {{store, secrets, now?, transportFor?}} opts transportFor(config) makes a nodemailer transport (tests swap it)
 */
export function createMailer({ store, secrets, now = Date.now, transportFor = (cfg) => nodemailer.createTransport(cfg) }) {
  const outbox = []; // mock mode: what would have been sent
  const outDir = store.dir ? path.join(store.dir, 'outbox') : null;

  const settings = () => cleanMail(store.setting('mail', null) || DEFAULT_MAIL);
  const passwordOf = (s, typed = '') => typed || secrets.get(s.password_ref) || process.env[PASSWORD_ENV] || '';
  const passwordSource = (s) => (secrets.get(s.password_ref) ? 'saved' : process.env[PASSWORD_ENV] ? 'env' : '');
  /** Can it send? Mock mode only needs the switch on and a From address. */
  const ready = (s = settings()) => s.enabled && !!s.from && (mockMail() || (!!s.host && (!s.user || !!passwordOf(s))));

  function transport(s, typed = '', typedOnly = false) {
    if (mockMail()) {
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

  /** Send one email. msg: {to, subject, text, html, headers?}. Throws an Error with .code on failure. */
  async function send(msg, s = settings(), { force = false, typed = '', typedOnly = false } = {}) {
    if (!force && !ready(s)) throw Object.assign(new Error('mail_off'), { code: 'mail_off' });
    try {
      return await transport(s, typed, typedOnly).sendMail({
        from: { name: s.from_name, address: s.from },
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        headers: msg.headers,
      });
    } catch (e) {
      // nodemailer codes: EAUTH, ECONNECTION, ETIMEDOUT, EENVELOPE, EMESSAGE, ESOCKET, EDNS, ...
      throw Object.assign(new Error(String(e.response || e.message || e).slice(0, 300)), { code: e.code || 'ESEND' });
    }
  }

  return {
    settings,
    ready,
    send,
    outbox,
    /** For the admin page: never the password, only whether one is set and its last 4 characters. */
    publicSettings(s = settings()) {
      const pw = passwordOf(s);
      return { ...s, password_ref: undefined, password_set: !!pw, password_source: passwordSource(s), password_hint: hint(pw), password_env: PASSWORD_ENV, ready: ready(s), mock: mockMail() };
    },
    /** Save the admin page's settings. A typed password goes to the secrets file; remove_password forgets it. */
    save(raw, { siteUrl = '' } = {}) {
      const old = settings();
      const typed = str(raw.password, 500);
      let ref = old.password_ref;
      if (raw.remove_password === true) ref = '';
      if (typed) ref = secrets.add(typed, 'm');
      const s = cleanMail({ ...raw, password_ref: ref, site_url: str(raw.site_url, 300) || old.site_url || siteUrl });
      store.setSetting('mail', s);
      secrets.keepOnly([s.password_ref], 'm');
      return s;
    },
    /** Send a test email with the settings on the page (saved or not; a typed password is used once, not kept). */
    async test(raw, to) {
      const old = settings();
      // the saved password only goes to the saved server and account; a different one needs the password typed again
      const draft = cleanMail({ ...old, ...raw });
      const sameServer = draft.host === old.host && draft.port === old.port && draft.security === old.security && draft.user === old.user;
      const s = cleanMail({ ...old, ...raw, enabled: true, password_ref: raw.remove_password === true || !sameServer ? '' : old.password_ref });
      const typedOnly = !sameServer; // not the saved password, nor the JCODE_SMTP_PASSWORD variable
      if (!validEmail(to)) throw Object.assign(new Error('bad_email'), { code: 'bad_email' });
      if (!s.from) throw Object.assign(new Error('bad_from'), { code: 'bad_from' });
      if (!mockMail() && !s.host) throw Object.assign(new Error('bad_host'), { code: 'bad_host' });
      const typed = str(raw.password, 500);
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
