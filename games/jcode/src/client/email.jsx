// The weekly summary by email: the parent's card on the Family page, the pages the email links open (confirm the
// address, stop the emails), and the site admin's email settings (the mail account jcode sends from). The mail
// password is typed here once and kept on the server; this page only ever learns its last 4 characters.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, has } from './i18n.js';
import { api, useSession } from './session.js';
import { SudoGate } from './sudo.jsx';

const errText = (e) => (has(`err.${e?.code}`) ? t(`err.${e.code}`, { s: e?.body?.retry_after_s ?? '' }) : t('err.failed'));
const dayText = (d) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** Family page: the parent's own address and weekly email switches. */
export function EmailCard() {
  const [v, setV] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    api('GET', 'me/email')
      .then((d) => {
        setV(d);
        setForm({ email: d.email, weekly: d.weekly, ai: d.ai, locale: d.locale, password: '' });
      })
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);
  if (!v || !form) return null;
  const run = async (fn) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ bad: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const d = await api('PUT', 'me/email', form);
      setV(d);
      setForm({ email: d.email, weekly: d.weekly, ai: d.ai, locale: d.locale, password: '' });
      if (d.confirm_error) setMsg({ bad: t(`err.${d.confirm_error}`) });
      else setMsg({ ok: d.confirm_sent ? t('email.confirmSent', { email: d.email }) : t('email.saved') });
    });
  };
  const dirty = form.email !== v.email || form.weekly !== v.weekly || form.ai !== v.ai || form.locale !== v.locale;
  return (
    <section class="card email-card" id="email">
      <h3>✉️ {t('email.title')}</h3>
      <p class="muted">{t('email.body')}</p>
      {!v.mail_ready && !v.email ? (
        <p class="notice">{t('email.notReady')}</p>
      ) : (
        <form class="form" onSubmit={save}>
          <label>
            {t('email.address')}
            <input type="email" id="email-address" autocomplete="email" value={form.email} maxLength={254} onInput={(e) => setForm({ ...form, email: e.currentTarget.value })} />
            {v.email && form.email === v.email && (v.verified ? <small class="ok">{t('email.confirmed')}</small> : <small class="muted">{t('email.pending', { email: v.email })}</small>)}
          </label>
          {form.email && form.email.toLowerCase() !== (v.email || '').toLowerCase() && (
            <label>
              {t('email.password')}
              <input type="password" id="email-password" autocomplete="current-password" required value={form.password} onInput={(e) => setForm({ ...form, password: e.currentTarget.value })} />
              <small class="muted">{t('email.passwordHint')}</small>
            </label>
          )}
          <label class="toggle">
            <input type="checkbox" id="email-weekly" checked={form.weekly} onChange={(e) => setForm({ ...form, weekly: e.currentTarget.checked })} />
            {t('email.weekly')}
          </label>
          <label class="toggle">
            <input type="checkbox" id="email-ai" checked={form.ai} onChange={(e) => setForm({ ...form, ai: e.currentTarget.checked })} />
            {t('email.ai')}
          </label>
          <label>
            {t('email.language')}
            <select value={form.locale} onChange={(e) => setForm({ ...form, locale: e.currentTarget.value })}>
              <option value="en">English</option>
              <option value="zh">简体中文</option>
            </select>
          </label>
          {v.send_hour != null && <small class="muted">{t('email.when', { hour: v.send_hour })}</small>}
          <div class="row">
            <button class="primary" id="email-save" disabled={busy || !dirty}>
              {t('email.save')}
            </button>
            {v.email && !v.verified && form.email === v.email && (
              <button type="button" class="small" disabled={busy} onClick={() => run(async () => setMsg({ ok: t('email.confirmSent', { email: (await api('POST', 'me/email/resend')).email }) }))}>
                {t('email.resend')}
              </button>
            )}
            {v.verified && v.mail_ready && (
              <button
                type="button"
                id="email-send-now"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const r = await api('POST', 'me/email/send', {});
                    setMsg({ ok: t('email.sentNow', { email: r.to }) });
                  })
                }
              >
                {t('email.sendNow')}
              </button>
            )}
          </div>
          {v.last && <small class="muted">{t('email.lastSent', { week: dayText(v.last.week_start), status: t(`email.status.${v.last.status}`) })}</small>}
          {msg && <p class={msg.ok ? 'ok' : 'bad'}>{msg.ok || msg.bad}</p>}
        </form>
      )}
    </section>
  );
}

/** #/email/confirm/<token>: the link in the confirmation email. */
export function EmailConfirmPage({ token }) {
  const [state, setState] = useState({ busy: true });
  useEffect(() => {
    api('POST', 'email/confirm', { token })
      .then((r) => setState({ ok: r }))
      .catch((e) => setState({ error: e }));
  }, [token]);
  return (
    <section class="card narrow" id="email-confirm">
      <h2>{t('email.confirmTitle')}</h2>
      {state.busy && <p class="muted">{t('email.confirming')}</p>}
      {state.ok && (
        <>
          <p class="ok">{t('email.confirmOk', { email: state.ok.email })}</p>
          <p>{state.ok.weekly ? t('email.confirmOkWeekly') : t('email.confirmOkTurnOn')}</p>
        </>
      )}
      {state.error && <p class="bad">{errText(state.error)}</p>}
      <p>
        <a href="#/family">{t('email.toFamily')}</a>
      </p>
    </section>
  );
}

/** #/email/off/<token>: "Stop these emails" from the bottom of a weekly email. */
export function EmailOffPage({ token }) {
  const [state, setState] = useState({});
  return (
    <section class="card narrow" id="email-off">
      <h2>{t('email.offTitle')}</h2>
      {state.done ? (
        <p class="ok">{t('email.offDone')}</p>
      ) : (
        <>
          <p>{t('email.offAsk')}</p>
          <button
            class="primary"
            disabled={state.busy}
            onClick={() => {
              setState({ busy: true });
              api('POST', 'email/off', { token })
                .then(() => setState({ done: true }))
                .catch((e) => setState({ error: e }));
            }}
          >
            {t('email.offButton')}
          </button>
        </>
      )}
      {state.error && <p class="bad">{errText(state.error)}</p>}
      <p>
        <a href="#/family">{t('email.toFamily')}</a>
      </p>
    </section>
  );
}

/** Outlook and Hotmail refuse passwords from apps: say so, and point at "Sign in with Microsoft". */
const outlookHint = (test, form, signedIn) => (!signedIn && test.code === 'EAUTH' && /outlook|office365|hotmail|live\.com/i.test(form.host) ? 'EAUTH_outlook' : !signedIn && test.code === 'EAUTH' && /gmail/i.test(form.host) ? 'EAUTH_gmail' : test.code);

// Common services: [name, host, port, security]. Each asks for an app password when 2-step sign-in is on.
const PRESETS = [
  ['Gmail', 'smtp.gmail.com', 465, 'tls'],
  ['Outlook / Hotmail', 'smtp-mail.outlook.com', 587, 'starttls'],
  ['iCloud Mail', 'smtp.mail.me.com', 587, 'starttls'],
  ['Yahoo Mail', 'smtp.mail.yahoo.com', 465, 'tls'],
  ['QQ 邮箱', 'smtp.qq.com', 465, 'tls'],
  ['163 网易邮箱', 'smtp.163.com', 465, 'tls'],
];

/** A problem with a test email or a sign-in, in words; the service's own message after it, small. */
function MailError({ code, message }) {
  const known = has(`mailadmin.err.${code}`);
  return (
    <span class="bad" id="mail-error">
      ✗ {known ? t(`mailadmin.err.${code}`) : t('mailadmin.testFail', { code, message: '' })}
      {message ? <small class="muted"> ({message})</small> : null}
    </span>
  );
}

export function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      class="small ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* no clipboard: the text is on screen to select */
        }
      }}
    >
      {done ? t('mailadmin.copied') : t('mailadmin.copy')}
    </button>
  );
}

const PROVIDER_NAME = { microsoft: 'Microsoft', google: 'Google' };

/** Microsoft: register jcode once, then sign in by typing a code at microsoft.com/devicelogin. */
function MicrosoftSignIn({ st, onDone }) {
  const [clientId, setClientId] = useState(st.ms_client_id || '');
  const [flow, setFlow] = useState(null); // {flow, user_code, verification_uri, interval}
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef(0);
  const active = useRef(null); // the flow this panel is waiting for; null once cancelled or left
  const stop = () => {
    active.current = null;
    clearTimeout(timer.current);
  };
  useEffect(() => stop, []);
  const poll = (f) => {
    timer.current = setTimeout(async () => {
      if (active.current !== f.flow) return;
      try {
        const r = await api('POST', 'admin/mail/oauth/poll', { flow: f.flow });
        if (active.current !== f.flow) return; // cancelled while asking
        if (r.status === 'done') {
          active.current = null;
          setFlow(null);
          onDone(r);
        } else if (r.status === 'failed') {
          active.current = null;
          setFlow(null);
          setErr({ code: r.code, message: r.message });
        } else poll(f);
      } catch (e) {
        if (active.current !== f.flow) return;
        active.current = null;
        setFlow(null);
        setErr({ code: e.code || 'oauth_failed', message: '' });
      }
    }, Math.max(1, f.interval) * 1000);
  };
  const start = async () => {
    setErr(null);
    setBusy(true);
    stop();
    try {
      const f = await api('POST', 'admin/mail/oauth/start', { provider: 'microsoft', client_id: clientId.trim() });
      active.current = f.flow;
      setFlow(f);
      poll(f);
    } catch (e) {
      setErr({ code: e.code || 'oauth_failed', message: e.body?.message || '' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="signin-panel" id="ms-panel">
      <details open={!st.ms_client_id}>
        <summary>{t('mailadmin.ms.setupTitle')}</summary>
        <ol class="steps">
          {[1, 2, 3, 4].map((n) => (
            <li>{t(`mailadmin.ms.step${n}`)}</li>
          ))}
        </ol>
        <p class="muted small">{t('mailadmin.ms.note')}</p>
        <p>
          <a href="#/help/mail-microsoft">{t('mailadmin.ms.guideLink')}</a>
        </p>
      </details>
      <label>
        {t('mailadmin.ms.clientId')}
        <input id="ms-client-id" value={clientId} autocomplete="off" spellcheck={false} placeholder="00000000-0000-0000-0000-000000000000" onInput={(e) => setClientId(e.currentTarget.value.trim())} />
      </label>
      {flow ? (
        <div class="device-code" id="ms-code">
          <p>{t('mailadmin.ms.codeIntro')}</p>
          <p class="code-row">
            <code class="big-code">{flow.user_code}</code> <CopyButton text={flow.user_code} />
          </p>
          <p>
            <a class="button primary" href={flow.verification_uri} target="_blank" rel="noopener noreferrer">
              {t('mailadmin.ms.open', { url: flow.verification_uri.replace(/^https?:\/\//, '') })}
            </a>
          </p>
          <p class="muted">⏳ {t('mailadmin.ms.waiting')}</p>
          <button
            type="button"
            class="small ghost"
            onClick={() => {
              stop();
              setFlow(null);
            }}
          >
            {t('mailadmin.cancel')}
          </button>
        </div>
      ) : (
        <p>
          <button type="button" class="primary" id="ms-signin" disabled={busy || !clientId} onClick={start}>
            {st.auth === 'microsoft' ? t('mailadmin.signInAgain') : t('mailadmin.ms.signIn')}
          </button>
        </p>
      )}
      {err && <MailError {...err} />}
    </div>
  );
}

/** Google: register jcode once (with this site's return address), then sign in on Google's page. */
function GoogleSignIn({ st, callbackUrl }) {
  const [clientId, setClientId] = useState(st.g_client_id || '');
  const [secret, setSecret] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const host = (() => {
    try {
      return new URL(callbackUrl).host;
    } catch {
      return '';
    }
  })();
  const start = async () => {
    setErr(null);
    setBusy(true);
    try {
      const r = await api('POST', 'admin/mail/oauth/start', { provider: 'google', client_id: clientId.trim(), client_secret: secret.trim() });
      location.href = r.url; // Google's page; it comes back to this page when done
    } catch (e) {
      setErr({ code: e.code || 'oauth_failed', message: e.body?.message || '' });
      setBusy(false);
    }
  };
  return (
    <div class="signin-panel" id="google-panel">
      <details open={!st.g_client_id}>
        <summary>{t('mailadmin.g.setupTitle')}</summary>
        <ol class="steps">
          {[1, 2, 3, 4, 5].map((n) => (
            <li>{t(`mailadmin.g.step${n}`, { host })}</li>
          ))}
        </ol>
        <p class="code-row">
          <code id="g-callback">{callbackUrl}</code> <CopyButton text={callbackUrl} />
        </p>
        <p class="muted small">{t('mailadmin.g.note')}</p>
      </details>
      <label>
        {t('mailadmin.g.clientId')}
        <input id="g-client-id" value={clientId} autocomplete="off" spellcheck={false} placeholder="….apps.googleusercontent.com" onInput={(e) => setClientId(e.currentTarget.value.trim())} />
      </label>
      <label>
        {t('mailadmin.g.secret')}
        <input id="g-secret" type="password" autocomplete="new-password" value={secret} placeholder={st.g_secret_set ? t('mailadmin.passwordKeep') : ''} onInput={(e) => setSecret(e.currentTarget.value)} />
        {st.g_secret_set && <small class="ok">✓ {t('mailadmin.passwordSaved', { hint: st.g_secret_hint })}</small>}
      </label>
      <p>
        <button type="button" class="primary" id="g-signin" disabled={busy || !clientId || (!secret && !st.g_secret_set)} onClick={start}>
          {st.auth === 'google' ? t('mailadmin.signInAgain') : t('mailadmin.g.signIn')}
        </button>
      </p>
      {err && <MailError {...err} />}
    </div>
  );
}

/** How jcode signs in to the mail account: Microsoft, Google, or a password (any other service). */
function SignInChoice({ data, method, setMethod, onChange }) {
  const st = data.settings;
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // back from Google's page: #/admin/mail?signin=ok (or a problem's code)
    const m = location.hash.match(/[?&]signin=([a-z_A-Z]+)/);
    if (!m) return;
    history.replaceState(null, '', '#/admin/mail');
    setMsg(m[1] === 'ok' ? { ok: t('mailadmin.signedInNow', { name: 'Google' }) } : { err: { code: m[1], message: '' } });
  }, []);
  const done = (r) => {
    setMsg({ ok: t('mailadmin.signedInNow', { name: PROVIDER_NAME[r.settings.auth] || '' }) });
    onChange();
  };
  return (
    <fieldset class="card" id="mail-signin">
      <legend>{t('mailadmin.how')}</legend>
      {st.auth !== 'password' && (
        <p class={st.signed_in ? 'ok' : 'bad'} id="mail-signed-in">
          {st.signed_in ? `✓ ${t('mailadmin.signedIn', { name: PROVIDER_NAME[st.auth], account: st.oauth_account })}` : `✗ ${t('mailadmin.signInLost', { name: PROVIDER_NAME[st.auth], account: st.oauth_account })}`}{' '}
          <button
            type="button"
            class="small ghost"
            id="mail-signout"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api('POST', 'admin/mail/oauth/disconnect', {});
                setMsg({ ok: t('mailadmin.signedOut') });
                setMethod('password');
                onChange();
              } catch (e) {
                setMsg({ err: { code: e.code || 'failed', message: '' } });
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('mailadmin.signOut')}
          </button>
        </p>
      )}
      <div class="method-row" role="radiogroup">
        {['microsoft', 'google', 'password'].map((k) => (
          <label class={`method-opt${method === k ? ' on' : ''}`}>
            <input type="radio" name="mail-method" value={k} checked={method === k} onChange={() => setMethod(k)} />
            <b>{t(`mailadmin.method.${k}`)}</b>
            <small class="muted">{t(`mailadmin.method.${k}.who`)}</small>
          </label>
        ))}
      </div>
      {method === 'microsoft' && <MicrosoftSignIn st={st} onDone={done} />}
      {method === 'google' && <GoogleSignIn st={st} callbackUrl={data.callback_url} />}
      {method === 'password' && st.auth !== 'password' && <p class="notice">{t('mailadmin.passwordWhileSignedIn', { name: PROVIDER_NAME[st.auth] })}</p>}
      {msg && (msg.ok ? <p class="ok" id="mail-signin-msg">✓ {msg.ok}</p> : <MailError {...msg.err} />)}
    </fieldset>
  );
}

/** #/admin/mail: the site's mail account (site admin only). */
/** Site settings: only for the admin, and only after "confirm it's you". */
export function MailAdminPage() {
  const s = useSession();
  if (!s.loaded) return <p class="muted">{t('content.loading')}</p>;
  if (s.user?.role !== 'admin') return <p class="notice warn">{t('err.admins_only')}</p>;
  return (
    <SudoGate>
      <MailAdminSettings />
    </SudoGate>
  );
}

function MailAdminSettings() {
  const s = useSession();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null);
  const [test, setTest] = useState(null);
  const [to, setTo] = useState('');
  const [error, setError] = useState(null);
  const [method, setMethod] = useState(null);
  const take = (d, keepForm = false) => {
    setData(d);
    if (!keepForm) setForm({ ...d.settings, password: '', remove_password: false, site_url: d.settings.site_url || d.site_url_guess });
    setMethod((m) => (d.settings.auth !== 'password' ? d.settings.auth : m || 'password'));
  };
  const load = () =>
    api('GET', 'admin/mail')
      .then(take)
      .catch(setError);
  const reloadKeepingEdits = () =>
    api('GET', 'admin/mail')
      .then((d) => take(d, true))
      .catch(setError);
  useEffect(() => {
    if (s.user?.role === 'admin') load();
  }, [s.user?.id]);
  if (!s.loaded) return <p class="muted">{t('content.loading')}</p>;
  if (s.user?.role !== 'admin') return <p class="notice warn">{t('err.admins_only')}</p>;
  if (error) return <p class="notice warn">{errText(error)}</p>;
  if (!data || !form) return <p class="muted">{t('content.loading')}</p>;
  const st = data.settings;
  const set = (patch) => setForm({ ...form, ...patch });
  const preset = PRESETS.find((p) => p[1] === form.host);
  const signedIn = st.auth !== 'password'; // sending through Microsoft's or Google's API: no server, password or From to fill in
  const smtp = method === 'password' && !signedIn;
  const body = () => ({
    enabled: form.enabled,
    host: form.host,
    port: Number(form.port),
    security: form.security,
    user: form.user,
    password: form.password,
    remove_password: form.remove_password,
    from: form.from,
    from_name: form.from_name,
    send_hour: Number(form.send_hour),
    site_url: form.site_url,
  });
  return (
    <>
      <p class="crumbs">
        <a href="#/admin">{t('nav.siteAdmin')}</a> › {t('mailadmin.title')}
      </p>
      <h2 class="page-title">{t('mailadmin.title')}</h2>
      <section class="card">
        <p class="muted">{t('mailadmin.body')}</p>
        <p>
          <b id="mail-ready">{st.ready ? t('mailadmin.ready') : t('mailadmin.notReady')}</b>
        </p>
        {st.mock && <p class="notice">{t('mailadmin.mock')}</p>}
      </section>
      <form
        class="form wide"
        id="mail-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg(null);
          try {
            take(await api('PUT', 'admin/mail', body()));
            setMsg({ ok: t('mailadmin.saved') });
          } catch (err) {
            setMsg({ bad: errText(err) });
          }
        }}
      >
        <label class="toggle">
          <input type="checkbox" id="mail-enabled" checked={form.enabled} onChange={(e) => set({ enabled: e.currentTarget.checked })} />
          {t('mailadmin.enabled')}
        </label>
        <SignInChoice data={data} method={method} setMethod={setMethod} onChange={reloadKeepingEdits} />
        {signedIn && (
          <fieldset class="card">
            <p>
              {t('mailadmin.from')}: <b id="mail-from-used">{st.from_used}</b>
            </p>
            <label>
              {t('mailadmin.fromName')}
              <input value={form.from_name} maxLength={60} onInput={(e) => set({ from_name: e.currentTarget.value })} />
            </label>
          </fieldset>
        )}
        {smtp && (
        <fieldset class="card" id="mail-smtp">
          <label>
            {t('mailadmin.preset')}
            <select
              value={preset ? preset[1] : ''}
              onChange={(e) => {
                const p = PRESETS.find((x) => x[1] === e.currentTarget.value);
                if (p) set({ host: p[1], port: p[2], security: p[3] });
              }}
            >
              <option value="">{t('mailadmin.preset.other')}</option>
              {PRESETS.map((p) => (
                <option value={p[1]}>{p[0]}</option>
              ))}
            </select>
          </label>
          <label>
            {t('mailadmin.host')}
            <input id="mail-host" value={form.host} placeholder="smtp.example.com" onInput={(e) => set({ host: e.currentTarget.value.trim() })} />
          </label>
          <div class="row">
            <label class="small-field">
              {t('mailadmin.port')}
              <input type="number" min="1" max="65535" value={form.port} onInput={(e) => set({ port: e.currentTarget.value })} />
            </label>
            <label>
              {t('mailadmin.security')}
              <select value={form.security} onChange={(e) => set({ security: e.currentTarget.value })}>
                {['starttls', 'tls', 'none'].map((k) => (
                  <option value={k}>{t(`mailadmin.security.${k}`)}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            {t('mailadmin.user')}
            <input id="mail-user" value={form.user} autocomplete="off" onInput={(e) => set({ user: e.currentTarget.value.trim() })} />
          </label>
          <label>
            {t('mailadmin.password')}
            <input id="mail-password" type="password" autocomplete="new-password" value={form.password} placeholder={st.password_set ? t('mailadmin.passwordKeep') : ''} onInput={(e) => set({ password: e.currentTarget.value })} />
            <small class={st.password_set ? 'ok' : 'muted'}>
              {st.password_source === 'saved'
                ? `✓ ${t('mailadmin.passwordSaved', { hint: st.password_hint })}`
                : st.password_source === 'env'
                  ? `✓ ${t('mailadmin.passwordEnv', { name: st.password_env, hint: st.password_hint })}`
                  : t('mailadmin.passwordNone')}
            </small>
          </label>
          {st.password_source === 'saved' && (
            <label class="toggle">
              <input type="checkbox" checked={form.remove_password} onChange={(e) => set({ remove_password: e.currentTarget.checked })} />
              {t('mailadmin.removePassword')}
            </label>
          )}
          <label>
            {t('mailadmin.from')}
            <input id="mail-from" type="email" value={form.from} placeholder={form.user.includes('@') ? form.user : 'jcode@example.com'} onInput={(e) => set({ from: e.currentTarget.value.trim() })} onFocus={() => !form.from && form.user.includes('@') && set({ from: form.user })} />
            <small class="muted">{t('mailadmin.fromHint')}</small>
          </label>
          <label>
            {t('mailadmin.fromName')}
            <input value={form.from_name} maxLength={60} onInput={(e) => set({ from_name: e.currentTarget.value })} />
          </label>
          {preset && /outlook|gmail/.test(preset[1]) && <p class="notice small">{t(/outlook/.test(preset[1]) ? 'mailadmin.useMicrosoft' : 'mailadmin.useGoogle')}</p>}
        </fieldset>
        )}
        <fieldset class="card">
          <label>
            {t('mailadmin.sendHour')}
            <input type="number" min="0" max="23" value={form.send_hour} onInput={(e) => set({ send_hour: e.currentTarget.value })} />
          </label>
          <label>
            {t('mailadmin.siteUrl')}
            <input value={form.site_url} onInput={(e) => set({ site_url: e.currentTarget.value.trim() })} />
          </label>
        </fieldset>
        <div class="row">
          <button class="primary" id="mail-save">
            {t('family.save')}
          </button>
          {msg && <span class={msg.ok ? 'ok' : 'bad'}>{msg.ok || msg.bad}</span>}
        </div>
        <fieldset class="card">
          <label>
            {t('mailadmin.testTo')}
            <input id="mail-test-to" type="email" value={to} placeholder={signedIn ? st.from_used : form.from || form.user} onInput={(e) => setTo(e.currentTarget.value.trim())} />
          </label>
          <div class="row">
            <button
              type="button"
              id="mail-test"
              disabled={test === 'busy'}
              onClick={async () => {
                setTest('busy');
                try {
                  setTest(await api('POST', 'admin/mail/test', { ...body(), to: to || (signedIn ? st.from_used : form.from || form.user) }));
                } catch (e) {
                  setTest({ ok: false, code: e.code || 'error', message: '' });
                }
              }}
            >
              {test === 'busy' ? t('mailadmin.testing') : t('mailadmin.test')}
            </button>
            {test && test !== 'busy' && (
              <span id="mail-test-result">
                {test.ok ? <span class="ok">{t('mailadmin.testOk', { s: (test.ms / 1000).toFixed(1) })}</span> : <MailError code={outlookHint(test, form, signedIn)} message={test.message} />}
              </span>
            )}
          </div>
        </fieldset>
      </form>
      {data.recent.length > 0 && (
        <section class="card">
          <h3>{t('mailadmin.recent')}</h3>
          <ul class="recent-calls">
            {data.recent.map((r) => (
              <li>
                <span class="muted">{new Date(r.created_at).toLocaleString()}</span> {has(`mailadmin.kind.${r.kind}`) ? t(`mailadmin.kind.${r.kind}`) : r.kind}
                {r.week_start ? ` · ${r.week_start}` : ''}
                {r.username ? ` · ${r.username}` : ''} · <span class={r.status === 'sent' ? 'ok' : 'bad'}>{r.status}</span>
                {r.error ? <span class="muted small"> · {r.error}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
