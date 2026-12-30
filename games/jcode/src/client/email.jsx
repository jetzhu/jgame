// The weekly summary by email: the parent's card on the Family page, the pages the email links open (confirm the
// address, stop the emails), and the site admin's email settings (the mail account jcode sends from). The mail
// password is typed here once and kept on the server; this page only ever learns its last 4 characters.
import { useEffect, useState } from 'preact/hooks';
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

// Common services: [name, host, port, security]. Each asks for an app password when 2-step sign-in is on.
const PRESETS = [
  ['Gmail', 'smtp.gmail.com', 465, 'tls'],
  ['Outlook / Hotmail', 'smtp-mail.outlook.com', 587, 'starttls'],
  ['iCloud Mail', 'smtp.mail.me.com', 587, 'starttls'],
  ['Yahoo Mail', 'smtp.mail.yahoo.com', 465, 'tls'],
  ['QQ 邮箱', 'smtp.qq.com', 465, 'tls'],
  ['163 网易邮箱', 'smtp.163.com', 465, 'tls'],
];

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
  const take = (d) => {
    setData(d);
    setForm({ ...d.settings, password: '', remove_password: false, site_url: d.settings.site_url || d.site_url_guess });
  };
  useEffect(() => {
    if (s.user?.role === 'admin')
      api('GET', 'admin/mail')
        .then(take)
        .catch(setError);
  }, [s.user?.id]);
  if (!s.loaded) return <p class="muted">{t('content.loading')}</p>;
  if (s.user?.role !== 'admin') return <p class="notice warn">{t('err.admins_only')}</p>;
  if (error) return <p class="notice warn">{errText(error)}</p>;
  if (!data || !form) return <p class="muted">{t('content.loading')}</p>;
  const st = data.settings;
  const set = (patch) => setForm({ ...form, ...patch });
  const preset = PRESETS.find((p) => p[1] === form.host);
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
        <a href="#/family">{t('nav.family')}</a> › {t('mailadmin.title')}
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
        <fieldset class="card">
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
            <input id="mail-from" type="email" value={form.from} placeholder={form.user.includes('@') ? form.user : 'jcode@example.com'} onInput={(e) => set({ from: e.currentTarget.value.trim() })} />
            <small class="muted">{t('mailadmin.fromHint')}</small>
          </label>
          <label>
            {t('mailadmin.fromName')}
            <input value={form.from_name} maxLength={60} onInput={(e) => set({ from_name: e.currentTarget.value })} />
          </label>
        </fieldset>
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
            <input id="mail-test-to" type="email" value={to} placeholder={form.from} onInput={(e) => setTo(e.currentTarget.value.trim())} />
          </label>
          <div class="row">
            <button
              type="button"
              id="mail-test"
              disabled={test === 'busy'}
              onClick={async () => {
                setTest('busy');
                try {
                  setTest(await api('POST', 'admin/mail/test', { ...body(), to: to || form.from }));
                } catch (e) {
                  setTest({ ok: false, code: e.code || 'error', message: '' });
                }
              }}
            >
              {test === 'busy' ? t('mailadmin.testing') : t('mailadmin.test')}
            </button>
            {test && test !== 'busy' && (
              <span class={test.ok ? 'ok' : 'bad'} id="mail-test-result">
                {test.ok ? t('mailadmin.testOk', { s: (test.ms / 1000).toFixed(1) }) : t('mailadmin.testFail', { code: test.code, message: test.message || '' })}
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
