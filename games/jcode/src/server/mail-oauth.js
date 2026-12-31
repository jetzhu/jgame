// "Sign in with Microsoft / Google" for the site's mail account. Many services no longer take a password (even an
// app password) from apps: personal Outlook.com / Hotmail accounts refuse it, and Gmail's SMTP sign-in needs its
// broadest mail permission. So a signed-in account sends through the service's own web API, with permission only to
// send mail:
//   Microsoft: Graph /me/sendMail (Mail.Send), signed in with a code typed at microsoft.com/devicelogin (no redirect
//              address to register, no client secret)
//   Google:    Gmail API users.messages.send (gmail.send), signed in through Google's page, which comes back to
//              <site>/api/mail/oauth/callback
// The admin registers jcode with the service once (the page walks them through it) and pastes its client ID (and for
// Google its client secret). The refresh token and the client secret stay in the secrets file; every address this
// talks to is fixed here, so neither can be sent anywhere else.
import crypto from 'node:crypto';

export const PROVIDERS = ['microsoft', 'google'];
export const TENANTS = ['common', 'consumers', 'organizations'];

const MS_LOGIN = 'https://login.microsoftonline.com';
const MS_SCOPE = 'offline_access openid profile email https://graph.microsoft.com/Mail.Send';
const MS_SEND = 'https://graph.microsoft.com/v1.0/me/sendMail';
const G_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const G_TOKEN = 'https://oauth2.googleapis.com/token';
const G_SCOPE = 'openid email https://www.googleapis.com/auth/gmail.send';
const G_SEND = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

export const CALLBACK_PATH = 'api/mail/oauth/callback';
const FLOW_MS = 15 * 60000;
const TIMEOUT_MS = 20000;

export const oauthError = (code, message = code) => Object.assign(new Error(String(message).slice(0, 300)), { code });
const b64url = (buf) => Buffer.from(buf).toString('base64url');

/** The signed-in address from an id_token we just got from the token endpoint itself (over TLS, so not re-checked). */
export function accountOf(idToken) {
  try {
    const claims = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
    const v = String(claims.email || claims.preferred_username || '').trim();
    return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/.test(v) ? v.slice(0, 254) : '';
  } catch {
    return '';
  }
}

/**
 * @param {{fetch?, now?, mock?}} opts fetch is swapped in tests; mock() true (JCODE_MAIL_MOCK) signs in a pretend
 *   account without contacting anyone, so the page can be tried end to end.
 */
export function createOAuth({ fetch: fetchFn = globalThis.fetch, now = Date.now, mock = () => false } = {}) {
  const flows = new Map(); // id → pending sign-in
  const access = new Map(); // refresh token → {token, until}: access tokens are kept in memory only

  async function call(url, { form, json, headers = {}, method = 'POST', body } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetchFn(url, {
        method,
        headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded', ...headers } : json ? { 'Content-Type': 'application/json', ...headers } : headers,
        body: form ? new URLSearchParams(form).toString() : json ? JSON.stringify(json) : body,
        signal: ctrl.signal,
      });
      const text = await res.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text.slice(0, 300) };
      }
      return { status: res.status, ok: res.ok, data };
    } catch (e) {
      throw oauthError('ECONNECTION', e.name === 'AbortError' ? 'timed out' : e.message);
    } finally {
      clearTimeout(timer);
    }
  }

  const tokenUrl = (provider, tenant) => (provider === 'microsoft' ? `${MS_LOGIN}/${TENANTS.includes(tenant) ? tenant : 'common'}/oauth2/v2.0/token` : G_TOKEN);
  const errText = (d) => [d.error, d.error_description || d.error?.message || d.raw].filter((x) => typeof x === 'string').join(': ');

  function sweep() {
    for (const [id, f] of flows) if (f.expires <= now()) flows.delete(id);
  }

  function newFlow(f) {
    sweep();
    // one sign-in at a time per admin: a new one replaces theirs
    for (const [id, old] of flows) if (old.owner === f.owner) flows.delete(id);
    const id = b64url(crypto.randomBytes(24));
    flows.set(id, { ...f, id, created: now(), expires: now() + FLOW_MS, status: 'pending' });
    return flows.get(id);
  }

  /**
   * Start signing in. Microsoft: returns the code to type at the link. Google: returns the address of Google's page.
   * @param {{provider, clientId, clientSecret?, tenant?, redirect?, owner}} o
   */
  async function start({ provider, clientId, clientSecret = '', tenant = 'common', redirect = '', owner }) {
    if (!PROVIDERS.includes(provider)) throw oauthError('bad_provider');
    if (!/^[A-Za-z0-9._-]{8,200}$/.test(clientId || '')) throw oauthError('bad_client_id');
    if (provider === 'google') {
      if (!clientSecret) throw oauthError('bad_client_secret');
      if (!/^https?:\/\/[^\s"<>]+$/.test(redirect)) throw oauthError('bad_site_url');
      const verifier = b64url(crypto.randomBytes(48));
      const f = newFlow({ provider, owner, clientId, clientSecret, redirect, verifier });
      const url = mock()
        ? `${redirect}?state=${encodeURIComponent(f.id)}&code=mock`
        : `${G_AUTH}?${new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirect,
            response_type: 'code',
            scope: G_SCOPE,
            access_type: 'offline',
            prompt: 'consent',
            state: f.id,
            code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
            code_challenge_method: 'S256',
          })}`;
      return { flow: f.id, url };
    }
    // Microsoft: device code
    let tn = TENANTS.includes(tenant) ? tenant : 'common';
    if (mock()) {
      const f = newFlow({ provider, owner, clientId, tenant: tn, device: 'mock', interval: 1, nextPoll: 0 });
      return { flow: f.id, user_code: 'MOCK1234', verification_uri: 'https://microsoft.com/devicelogin', interval: 1, expires_in: 900, tenant: tn };
    }
    let r = await call(`${MS_LOGIN}/${tn}/oauth2/v2.0/devicecode`, { form: { client_id: clientId, scope: MS_SCOPE } });
    // an app registered for personal accounts only must use /consumers
    if (!r.ok && tn === 'common' && /AADSTS9002331|consumers/i.test(errText(r.data))) {
      tn = 'consumers';
      r = await call(`${MS_LOGIN}/${tn}/oauth2/v2.0/devicecode`, { form: { client_id: clientId, scope: MS_SCOPE } });
    }
    if (!r.ok || !r.data.device_code) throw oauthError(msCode(r.data), errText(r.data) || `HTTP ${r.status}`);
    const interval = Math.min(30, Math.max(1, Number(r.data.interval) || 5));
    const f = newFlow({ provider, owner, clientId, tenant: tn, device: r.data.device_code, interval, nextPoll: now() + interval * 1000 });
    f.expires = Math.min(f.expires, now() + (Number(r.data.expires_in) || 900) * 1000);
    return { flow: f.id, user_code: r.data.user_code, verification_uri: r.data.verification_uri || 'https://microsoft.com/devicelogin', interval, expires_in: Math.round((f.expires - now()) / 1000), tenant: tn };
  }

  /** Known Microsoft sign-in errors → codes the page explains. */
  function msCode(d) {
    const t = errText(d);
    if (/AADSTS7000218|public client|client_assertion|client_secret/i.test(t)) return 'oauth_public_client';
    if (/AADSTS700016|AADSTS90002|not found in the directory|unauthorized_client/i.test(t)) return 'oauth_bad_app';
    if (/AADSTS50020|AADSTS9002331|AADSTS50194|account type|tenant/i.test(t)) return 'oauth_account_type';
    return 'oauth_failed';
  }

  /** The sign-in finished: what to keep. */
  function finish(f, tokens) {
    const account = mock() ? (f.provider === 'google' ? 'jcode.test@gmail.com' : 'jcode.test@outlook.com') : accountOf(tokens.id_token);
    if (!tokens.refresh_token) return fail(f, 'oauth_no_refresh', 'no refresh token');
    if (!account) return fail(f, 'oauth_no_account', 'no email address in the sign-in');
    f.status = 'done';
    f.result = { provider: f.provider, clientId: f.clientId, clientSecret: f.clientSecret || '', tenant: f.tenant || '', refreshToken: tokens.refresh_token, account };
    if (tokens.access_token) access.set(tokens.refresh_token, { token: tokens.access_token, until: now() + (Number(tokens.expires_in) || 3600) * 1000 - 60000 });
    return f;
  }

  function fail(f, code, message = code) {
    f.status = 'failed';
    f.error = { code, message: String(message).slice(0, 300) };
    return f;
  }

  /** Microsoft: ask once whether the code was typed and the sign-in finished (not before the interval Microsoft set). */
  async function poll(id, owner) {
    sweep();
    const f = flows.get(id);
    if (!f || f.owner !== owner) throw oauthError('oauth_expired');
    if (f.status !== 'pending' || f.provider !== 'microsoft') return f;
    if (mock()) return finish(f, { refresh_token: 'mock-refresh', access_token: 'mock-access', expires_in: 3600 });
    if (now() < f.nextPoll) return f;
    f.nextPoll = now() + f.interval * 1000;
    const r = await call(tokenUrl('microsoft', f.tenant), { form: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: f.clientId, device_code: f.device } });
    if (r.ok) return finish(f, r.data);
    const e = r.data.error;
    if (e === 'authorization_pending') return f;
    if (e === 'slow_down') {
      f.interval = Math.min(30, f.interval + 5);
      f.nextPoll = now() + f.interval * 1000;
      return f;
    }
    if (e === 'authorization_declined') return fail(f, 'oauth_declined', errText(r.data));
    if (e === 'expired_token' || e === 'bad_verification_code') return fail(f, 'oauth_expired', errText(r.data));
    return fail(f, msCode(r.data), errText(r.data) || `HTTP ${r.status}`);
  }

  /** Google came back to the callback address. The state is the flow's id: random, single use, 15 minutes. */
  async function callback({ state, code, error }) {
    sweep();
    const f = typeof state === 'string' ? flows.get(state) : null;
    if (!f || f.provider !== 'google' || f.status !== 'pending') throw oauthError('oauth_expired');
    if (error) return fail(f, error === 'access_denied' ? 'oauth_declined' : 'oauth_failed', error);
    if (typeof code !== 'string' || !code) return fail(f, 'oauth_failed', 'no code');
    f.status = 'exchanging'; // a second visit to the same link does nothing
    if (mock()) return finish(f, { refresh_token: 'mock-refresh', access_token: 'mock-access', expires_in: 3600 });
    const r = await call(G_TOKEN, { form: { grant_type: 'authorization_code', code, client_id: f.clientId, client_secret: f.clientSecret, redirect_uri: f.redirect, code_verifier: f.verifier } });
    if (!r.ok) return fail(f, /invalid_client|unauthorized_client/.test(errText(r.data)) ? 'oauth_bad_app' : 'oauth_failed', errText(r.data) || `HTTP ${r.status}`);
    return finish(f, r.data);
  }

  const flow = (id) => flows.get(id) || null;
  const forget = (id) => flows.delete(id);

  /** An access token for a saved sign-in: from memory, or a new one from the refresh token. Returns {token, refreshToken}
   *  (Microsoft may hand out a new refresh token; the caller keeps it). */
  async function accessToken(o, { fresh = false } = {}) {
    const hit = access.get(o.refreshToken);
    if (!fresh && hit && hit.until > now()) return { token: hit.token, refreshToken: o.refreshToken };
    if (mock()) return { token: 'mock-access', refreshToken: o.refreshToken };
    const form = { grant_type: 'refresh_token', client_id: o.clientId, refresh_token: o.refreshToken };
    if (o.provider === 'google') form.client_secret = o.clientSecret;
    else form.scope = MS_SCOPE;
    const r = await call(tokenUrl(o.provider, o.tenant), { form });
    if (!r.ok || !r.data.access_token) {
      const e = errText(r.data);
      throw oauthError(/invalid_grant|interaction_required|consent_required|expired|revoked/i.test(e) ? 'oauth_signin_again' : 'EOAUTH', e || `HTTP ${r.status}`);
    }
    const refreshToken = r.data.refresh_token || o.refreshToken;
    access.delete(o.refreshToken);
    access.set(refreshToken, { token: r.data.access_token, until: now() + (Number(r.data.expires_in) || 3600) * 1000 - 60000 });
    return { token: r.data.access_token, refreshToken };
  }

  /** Send a whole message (raw MIME) through the service's API. Returns the refresh token to keep. */
  async function sendRaw(o, raw) {
    let refreshToken = o.refreshToken;
    try {
      let token;
      ({ token, refreshToken } = await accessToken(o));
      for (let attempt = 0; ; attempt++) {
        const r =
          o.provider === 'microsoft'
            ? await call(MS_SEND, { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' }, body: Buffer.from(raw).toString('base64') })
            : await call(G_SEND, { headers: { Authorization: `Bearer ${token}` }, json: { raw: b64url(raw) } });
        if (r.ok) return { refreshToken };
        if (r.status === 401 && attempt === 0) {
          ({ token, refreshToken } = await accessToken({ ...o, refreshToken }, { fresh: true }));
          continue;
        }
        const e = r.data?.error;
        const msg = typeof e === 'object' ? [e.code, e.message].filter(Boolean).join(': ') : errText(r.data);
        // 403: signed in, but not allowed to send (permission not given, or the mailbox may not send yet)
        const code = r.status === 401 ? 'EOAUTH' : r.status === 403 ? 'oauth_forbidden' : r.status === 429 ? 'ERATE' : 'ESEND';
        throw oauthError(code, `${r.status} ${msg}`.trim());
      }
    } catch (e) {
      throw Object.assign(e, { refreshToken }); // whatever went wrong, the newest refresh token is kept
    }
  }

  return { start, poll, callback, flow, forget, accessToken, sendRaw };
}
