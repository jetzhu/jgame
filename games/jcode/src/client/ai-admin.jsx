// Site admin: the site's own AI for Coach (primary and fallback: a paid cloud AI and/or a free local one), who may use
// the paid one (families with a Site plan, or everyone), the Basic tutor's fair queue, budgets, a connection test,
// and each family's use. Families can also use their own key or home AI (Family page). A pasted key is kept on the
// server; this page only learns whether one is saved and its last 4 characters.
import { useEffect, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { api, useSession } from './session.js';
import { SudoGate } from './sudo.jsx';
import { SSH_DEFAULT, setupScript, splitTarget } from '../shared/ssh.js';

/** An error code in words, when the page has words for it. */
const errWord = (code) => {
  const k = `ai.err.${code}`;
  const v = t(k);
  return v === k ? code : v;
};

const money = (v) => `$${(v ?? 0).toFixed(!v || v >= 1 ? 2 : 4)}`;
const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
// OpenAI-compatible services (the model names and prices are theirs to look up).
const BASE_URLS = [
  ['https://api.openai.com/v1', 'OpenAI'],
  ['https://openrouter.ai/api/v1', 'OpenRouter'],
  ['https://api.deepseek.com/v1', 'DeepSeek'],
  ['https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'Qwen (Alibaba Cloud)'],
  ['http://localhost:11434/v1', 'Ollama'],
  ['http://localhost:8000/v1', 'vLLM'],
];

/** Where the key comes from, in words. */
function KeyStatus({ p }) {
  if (p.key_source === 'saved') return <small class="ok">✓ {t('ai.keySaved', { hint: p.key_hint })}</small>;
  if (p.key_source === 'env') return <small class="ok">✓ {t('ai.keyFromEnv', { name: p.key_env, hint: p.key_hint })}</small>;
  return <small class="muted">{p.kind === 'anthropic' ? `✗ ${t('ai.keyMissing')}` : t('ai.keyNone')}</small>;
}

function ProviderEditor({ label, value, onChange, prices, mock, onTest, slot, ssh }) {
  const p = value;
  const set = (patch) => onChange({ ...p, ...patch });
  const [test, setTest] = useState(null);
  const [testing, setTesting] = useState(false);
  const setModel = (model) => {
    const pr = prices[model];
    set(pr ? { model, price_in: pr[0], price_out: pr[1], price_cache_read: pr[2], price_cache_write: pr[3] } : { model });
  };
  const kind = (k) => {
    if (k === 'anthropic') onChange({ kind: k, model: 'claude-opus-5-5', base_url: '', key_env: 'ANTHROPIC_API_KEY', local: false, price_in: 4, price_out: 20, price_cache_read: 0.2, price_cache_write: 5 });
    else if (k === 'openai') onChange({ kind: k, model: '', base_url: 'http://localhost:11434/v1', key_env: '', local: true, price_in: 0, price_out: 0, price_cache_read: 0, price_cache_write: 0 });
    else if (k === 'mock') onChange({ kind: k, model: 'mock-1', base_url: '', key_env: '', local: false, price_in: 4, price_out: 20, price_cache_read: 0, price_cache_write: 0 });
    else onChange({ kind: 'none' });
    setTest(null);
  };
  const num = (k) => (
    <label class="small-field">
      {t(`ai.${k}`)}
      <input type="number" min="0" step="0.01" value={p[k]} onInput={(e) => set({ [k]: Number(e.currentTarget.value) })} />
    </label>
  );
  return (
    <fieldset class="provider card">
      <legend>{label}</legend>
      <label>
        {t('ai.kind')}
        <select value={p.kind} onChange={(e) => kind(e.currentTarget.value)}>
          <option value="anthropic">{t('ai.kind.anthropic')}</option>
          <option value="openai">{t('ai.kind.openai')}</option>
          {mock && <option value="mock">{t('ai.kind.mock')}</option>}
          <option value="none">{t('ai.kind.none')}</option>
        </select>
      </label>
      {p.kind === 'anthropic' && (
        <label>
          {t('ai.model')}
          <input list="claude-models" value={p.model} onInput={(e) => setModel(e.currentTarget.value.trim())} />
          <datalist id="claude-models">
            {CLAUDE_MODELS.map((m) => (
              <option value={m} />
            ))}
          </datalist>
          <small class="muted">{t('ai.modelHint')}</small>
        </label>
      )}
      {p.kind === 'openai' && (
        <>
          {ssh.available && (
            <fieldset class="via">
              <legend class="small">{t('ai.via')}</legend>
              <label class="toggle">
                <input type="radio" name={`via-${slot}`} checked={p.via !== 'ssh'} onChange={() => set({ via: 'url' })} />
                {t('ai.via.url')}
              </label>
              <label class="toggle">
                <input type="radio" name={`via-${slot}`} value="ssh" checked={p.via === 'ssh'} onChange={() => set({ via: 'ssh', local: true, ssh: p.ssh || sshFromUrl(p.base_url, slot) })} />
                {t('ai.via.ssh')}
              </label>
            </fieldset>
          )}
          {p.via === 'ssh' && ssh.available ? (
            <SshFields slot={slot} p={p} set={set} ssh={ssh} />
          ) : (
          <label>
            {t('ai.baseUrl')}
            <input list="base-urls" value={p.base_url} placeholder="http://192.168.1.20:11434/v1" onInput={(e) => set({ base_url: e.currentTarget.value.trim(), local: /^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(e.currentTarget.value.trim()) })} />
            <datalist id="base-urls">
              {BASE_URLS.map(([u, name]) => (
                <option value={u}>{name}</option>
              ))}
            </datalist>
            <small class="muted">{t('ai.baseUrlHint')}</small>
          </label>
          )}
          <label>
            {t('ai.model')}
            <input value={p.model} placeholder="qwen3:8b" onInput={(e) => set({ model: e.currentTarget.value.trim() })} />
          </label>
          <label class="toggle">
            <input type="checkbox" checked={p.local} onChange={(e) => set({ local: e.currentTarget.checked })} />
            {t('ai.local')}
          </label>
        </>
      )}
      {(p.kind === 'anthropic' || p.kind === 'openai') && (
        <div class="key-box">
          <label>
            {t('ai.apiKey')}
            <input
              type="password"
              autocomplete="off"
              value={p.api_key || ''}
              placeholder={p.key_source === 'saved' ? t('ai.apiKeyKeep') : t('ai.apiKeyPaste')}
              onInput={(e) => set({ api_key: e.currentTarget.value })}
            />
            {p.api_key ? <small class="muted">{t('ai.apiKeyOnSave')}</small> : <KeyStatus p={p} />}
          </label>
          {p.key_source === 'saved' && !p.api_key && (
            <button type="button" class="small ghost" onClick={() => set({ key_ref: '', key_source: null, key_set: false })}>
              {t('ai.removeKey')}
            </button>
          )}
          <details class="advanced">
            <summary>{t('ai.keyEnvTitle')}</summary>
            <label>
              {t('ai.keyEnv')}
              <input value={p.key_env} placeholder={p.kind === 'openai' ? 'JCODE_OPENAI_KEY' : 'ANTHROPIC_API_KEY'} onInput={(e) => set({ key_env: e.currentTarget.value.trim() })} />
              <small class="muted">{t('ai.keyEnvHint')}</small>
            </label>
          </details>
        </div>
      )}
      {p.kind !== 'none' && !p.local && <div class="prices">{['price_in', 'price_out', 'price_cache_read', 'price_cache_write'].map(num)}</div>}
      {p.kind !== 'none' && (
        <p class="row">
          <button
            type="button"
            disabled={testing}
            onClick={async () => {
              setTesting(true);
              try {
                setTest(await onTest(p));
              } catch (e) {
                setTest({ ok: false, error: e.code });
              } finally {
                setTesting(false);
              }
            }}
          >
            {testing ? t('ai.testing') : t('ai.test')}
          </button>
          {test && (
            <span class={test.ok ? 'ok' : 'bad'}>
              {test.ok ? t('ai.testOk', { model: test.model, ms: test.latency_ms }) : t('ai.testFail', { error: errWord(test.error) })}
              {test.detail ? <small class="muted"> {test.detail}</small> : null}
            </span>
          )}
        </p>
      )}
    </fieldset>
  );
}

/** SSH settings to start from: the host and port of the address that was typed, the AI on that machine's localhost. */
function sshFromUrl(url, slot) {
  const local_port = slot === 'fallback' ? SSH_DEFAULT.local_port + 1 : SSH_DEFAULT.local_port;
  try {
    const u = new URL(url);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return { ...SSH_DEFAULT, local_port, host: local ? '' : u.hostname.replace(/^\[|\]$/g, ''), target: `127.0.0.1:${u.port || (u.protocol === 'https:' ? 443 : 80)}`, path: u.pathname.replace(/\/+$/, '') || '/v1' };
  } catch {
    return { ...SSH_DEFAULT, local_port };
  }
}

/**
 * Through SSH: the machine and account jcode signs in to, where the AI listens there, and the steps to set it up:
 * jcode's key, the script to run on that machine, and trusting the machine's identity. The tunnel starts on Save.
 */
function SshFields({ slot, p, set, ssh }) {
  const c = { ...SSH_DEFAULT, ...(p.ssh || {}) };
  const setSsh = (patch) => set({ ssh: { ...c, ...patch } });
  const [scan, setScan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [copied, setCopied] = useState(false);
  const targetOk = !!splitTarget(c.target);
  let script = null;
  try {
    script = ssh.key && targetOk ? setupScript({ publicKey: ssh.key, target: c.target, path: c.path, user: c.user }) : null;
  } catch {
    script = null;
  }
  const call = async (fn) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e.code === 'bad_provider' ? t('ai.badField', { field: e.body?.field || '?' }) : `${errWord(e.code)}${e.body?.detail ? `: ${e.body.detail}` : ''}`);
    } finally {
      setBusy(false);
    }
  };
  const same = p.tunnel && p.saved_ssh && JSON.stringify(p.saved_ssh) === JSON.stringify(c);
  const field = (k, label, extra = {}) => (
    <label class="small-field">
      {label}
      <input
        id={`ssh-${k}-${slot}`}
        value={c[k]}
        placeholder={extra.placeholder || ''}
        inputMode={extra.num ? 'numeric' : undefined}
        onInput={(e) => setSsh({ [k]: extra.num ? Number(e.currentTarget.value) || e.currentTarget.value : e.currentTarget.value.trim() })}
      />
      {extra.hint && <small class="muted">{extra.hint}</small>}
    </label>
  );
  return (
    <div class="ssh-box">
      <p class="muted small">{t('ai.ssh.intro')}</p>
      <div class="ssh-grid">
        {field('host', t('ai.ssh.host'), { placeholder: '10.0.0.7' })}
        {field('port', t('ai.ssh.port'), { num: true, small: true })}
        {field('user', t('ai.ssh.user'), { placeholder: 'llm' })}
      </div>
      <div class="ssh-grid">
        {field('target', t('ai.ssh.target'), { hint: t('ai.ssh.targetHint') })}
        {field('path', t('ai.ssh.path'), { small: true })}
        {field('local_port', t('ai.ssh.localPort'), { num: true, small: true })}
      </div>
      <ol class="steps ssh-steps">
        <li>
          {t('ai.ssh.step1')}{' '}
          {ssh.key ? (
            <code class="ssh-key">{ssh.key}</code>
          ) : (
            <button type="button" class="small" id={`ssh-makekey-${slot}`} disabled={busy} onClick={() => call(async () => ssh.setKey((await api('POST', 'admin/ai/ssh/key')).public_key))}>
              {t('ai.ssh.makeKey')}
            </button>
          )}
        </li>
        <li>
          {t('ai.ssh.step2', { user: c.user || '…' })}
          {script ? (
            <>
              <pre class="code ssh-script" id={`ssh-script-${slot}`}>{script}</pre>
              <p class="row">
                <button
                  type="button"
                  class="small"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(script);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? `✓ ${t('ai.ssh.copied')}` : t('ai.ssh.copy')}
                </button>
                <a class="button small ghost" download="jcode-ssh-setup.sh" href={`data:text/x-sh;charset=utf-8,${encodeURIComponent(script)}`}>
                  {t('ai.ssh.download')}
                </a>
              </p>
              <small class="muted">{t('ai.ssh.runIt')}</small>
            </>
          ) : (
            <small class="muted"> {t('ai.ssh.needKey')}</small>
          )}
        </li>
        <li>
          {t('ai.ssh.step3')}{' '}
          {p.host_trusted && !scan && same ? <span class="ok">✓ {t('ai.ssh.trusted')}</span> : null}{' '}
          <button type="button" class="small" id={`ssh-scan-${slot}`} disabled={busy || !c.host} onClick={() => call(async () => setScan({ ...(await api('POST', 'admin/ai/ssh/scan', { host: c.host, port: c.port })), host: c.host, port: c.port }))}>
            {t('ai.ssh.scan')}
          </button>
          {scan && (
            <div class="ssh-scan">
              <ul>
                {scan.keys.map((k) => (
                  <li>
                    <code>{k.fingerprint}</code> <span class="muted small">{k.type}</span>
                  </li>
                ))}
              </ul>
              {scan.trusted && scan.done ? (
                <span class="ok">✓ {t('ai.ssh.trusted')}</span>
              ) : (
                <>
                  <small class="muted">{t('ai.ssh.compare')}</small>{' '}
                  <button
                    type="button"
                    class="small"
                    id={`ssh-trust-${slot}`}
                    disabled={busy}
                    onClick={() =>
                      call(async () => {
                        const k = scan.keys.find((x) => x.type === 'ssh-ed25519') || scan.keys[0];
                        await api('POST', 'admin/ai/ssh/trust', { host: scan.host, port: scan.port, fingerprint: k.fingerprint });
                        setScan({ ...scan, trusted: true, done: true });
                      })
                    }
                  >
                    {t('ai.ssh.trust')}
                  </button>
                </>
              )}
            </div>
          )}
        </li>
        <li>{t('ai.ssh.step4')}</li>
      </ol>
      {err && <p class="bad small">{err}</p>}
      {same && <TunnelStatus slot={slot} initial={p.tunnel} />}
    </div>
  );
}

/** The saved tunnel's state, checked again every few seconds until it is up. */
function TunnelStatus({ slot, initial }) {
  const [st, setSt] = useState(initial);
  useEffect(() => {
    if (st?.state === 'up') return;
    let n = 0;
    const id = setInterval(async () => {
      if (++n > 20) return clearInterval(id);
      try {
        const r = await api('GET', 'admin/ai');
        const next = r.settings[slot]?.tunnel;
        setSt(next);
        if (next?.state === 'up') clearInterval(id);
      } catch {
        /* next time */
      }
    }, 3000);
    return () => clearInterval(id);
  }, [slot, st?.state]);
  if (!st) return null;
  return (
    <p class={`tunnel-state ${st.state}`} id={`tunnel-${slot}`}>
      {st.state === 'up' ? '🔒 ' : st.state === 'connecting' ? '⏳ ' : '✗ '}
      {t(`ai.ssh.state.${st.state}`)}
      {st.error ? <small class="muted"> {errWord(st.error)}</small> : null}
    </p>
  );
}

/** The page's copy of the settings, with the saved SSH settings kept aside (the tunnel state shown belongs to those). */
const withSaved = (st) => ({ ...st, primary: { ...st.primary, saved_ssh: st.primary.ssh }, fallback: { ...st.fallback, saved_ssh: st.fallback.ssh } });

/** Site settings: only for the admin, and only after "confirm it's you". */
export function AiAdminPage() {
  const s = useSession();
  if (!s.loaded) return <p class="muted">{t('content.loading')}</p>;
  if (s.user?.role !== 'admin') return <p class="notice warn">{t('err.admins_only')}</p>;
  return (
    <SudoGate>
      <AiAdminSettings />
    </SudoGate>
  );
}

function AiAdminSettings() {
  const s = useSession();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  const load = () =>
    api('GET', 'admin/ai')
      .then((d) => {
        setData(d);
        setForm(withSaved(d.settings));
      })
      .catch(setError);
  useEffect(() => {
    if (s.user?.role === 'admin') load();
  }, [s.user?.id]);
  if (!s.loaded) return <p class="muted">{t('content.loading')}</p>;
  if (s.user?.role !== 'admin') return <p class="notice warn">{t('err.admins_only')}</p>;
  if (error) return <p class="notice warn">{t('err.failed')}</p>;
  if (!data || !form) return <p class="muted">{t('content.loading')}</p>;
  const u = data.usage;
  const ssh = { available: !!data.settings.ssh_available, key: data.settings.ssh_key, setKey: (k) => setData({ ...data, settings: { ...data.settings, ssh_key: k } }) };
  const cap = form.monthly_cap_usd;
  return (
    <>
      <p class="crumbs">
        <a href="#/admin">{t('nav.siteAdmin')}</a> › {t('ai.title')}
      </p>
      <h2 class="page-title">{t('ai.title')}</h2>
      <p class="muted">{t('ai.tiersIntro')}</p>
      <section class={`card meter ${u.warn ? 'warn' : ''}`}>
        <p>
          <b>{u.available ? `✓ ${t('ai.on')}` : `✗ ${t('ai.offNow')}`}</b>
        </p>
        <p>{u.cap_usd == null ? t('ai.spentNoCap', { spent: money(u.spent_usd) }) : t('ai.spent', { spent: money(u.spent_usd), cap: money(u.cap_usd) })}</p>
        {u.cap_usd ? (
          <span class="bar">
            <span style={{ width: `${Math.min(100, (100 * u.spent_usd) / u.cap_usd)}%` }} />
          </span>
        ) : null}
        {u.warn && <p class="notice warn">{t('ai.warn80')}</p>}
        {u.basic && (
          <p class="muted small" id="ai-gate">
            {t('ai.gateNow', { running: u.gate.running, waiting: u.gate.waiting, n: u.gate.concurrency })}
          </p>
        )}
      </section>

      <form
        class="form wide"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg(null);
          try {
            const d = await api('PUT', 'admin/ai', form);
            setData(d);
            setForm(withSaved(d.settings));
            setMsg({ ok: true });
          } catch (err) {
            setMsg({ ok: false, field: err.body?.field });
          }
        }}
      >
        <label class="toggle">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.currentTarget.checked })} />
          {t('ai.enabled')}
        </label>
        <ProviderEditor slot="primary" ssh={ssh} label={t('ai.primary')} value={form.primary} onChange={(p) => setForm({ ...form, primary: p })} prices={data.settings.prices} mock={data.settings.mock_available} onTest={(p) => api('POST', 'admin/ai/test', { provider: p })} />
        <ProviderEditor slot="fallback" ssh={ssh} label={t('ai.fallback')} value={form.fallback} onChange={(p) => setForm({ ...form, fallback: p })} prices={data.settings.prices} mock={data.settings.mock_available} onTest={(p) => api('POST', 'admin/ai/test', { provider: p })} />
        <p class="muted">{t('ai.fallbackHint')}</p>
        <fieldset class="card">
          <legend>{t('ai.cloudFor')}</legend>
          {['plan', 'all'].map((v) => (
            <label class="toggle">
              <input type="radio" name="cloud_for" value={v} checked={form.cloud_for === v} onChange={() => setForm({ ...form, cloud_for: v })} />
              {t(`ai.cloudFor.${v}`)}
            </label>
          ))}
          <small class="muted">{t('ai.cloudForHint')}</small>
        </fieldset>
        <fieldset class="card">
          <legend>{t('ai.basicTitle')}</legend>
          <p class="muted small">{t('ai.basicIntro')}</p>
          <label>
            {t('ai.basicConcurrency')}
            <input type="number" min="1" max="32" step="1" value={form.basic_concurrency} onInput={(e) => setForm({ ...form, basic_concurrency: Number(e.currentTarget.value) })} />
          </label>
          <label>
            {t('ai.basicWait')}
            <input type="number" min="0" max="120" step="1" value={form.basic_max_wait_s} onInput={(e) => setForm({ ...form, basic_max_wait_s: Number(e.currentTarget.value) })} />
            <small class="muted">{t('ai.basicWaitHint')}</small>
          </label>
        </fieldset>
        <fieldset class="card">
          <legend>{t('ai.limits')}</legend>
          <label>
            {t('ai.monthlyCap')}
            <input
              type="number"
              min="0"
              step="1"
              value={cap ?? ''}
              placeholder={t('ai.noCap')}
              onInput={(e) => setForm({ ...form, monthly_cap_usd: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })}
            />
            <small class="muted">{t('ai.monthlyCapHint')}</small>
          </label>
          <label>
            {t('ai.dailyCloud')}
            <input type="number" min="0" step="1" value={form.daily_cap_cloud} onInput={(e) => setForm({ ...form, daily_cap_cloud: Number(e.currentTarget.value) })} />
          </label>
          <label>
            {t('ai.dailyLocal')}
            <input type="number" min="0" step="1" value={form.daily_cap_local} onInput={(e) => setForm({ ...form, daily_cap_local: Number(e.currentTarget.value) })} />
          </label>
          <small class="muted">{t('ai.dailyHint')}</small>
        </fieldset>
        <div class="row">
          <button class="primary">{t('family.save')}</button>
          {msg && <span class={msg.ok ? 'ok' : 'bad'}>{msg.ok ? t('ai.saved') : t('ai.badField', { field: msg.field || '?' })}</span>}
        </div>
      </form>

      <FamiliesAi families={u.families} onUsage={(usage) => setData({ ...data, usage })} />

      <section class="card">
        <h3>{t('ai.usage')}</h3>
        {u.by_model.length ? (
          <table class="usage">
            <thead>
              <tr>
                <th>{t('ai.model')}</th>
                <th>{t('ai.calls')}</th>
                <th>{t('ai.tokens')}</th>
                <th>{t('ai.cost')}</th>
                <th>{t('ai.latency')}</th>
              </tr>
            </thead>
            <tbody>
              {u.by_model.map((m) => (
                <tr>
                  <td>
                    {m.model} {m.local ? <span class="pill">{t('ai.localTag')}</span> : null}
                  </td>
                  <td>{m.calls}</td>
                  <td>
                    {m.input_tokens.toLocaleString()} / {m.output_tokens.toLocaleString()}
                  </td>
                  <td>{money(m.cost_usd)}</td>
                  <td>{m.avg_latency_ms != null ? `${(m.avg_latency_ms / 1000).toFixed(1)} s` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p class="muted">{t('family.nothingYet')}</p>
        )}
        {u.recent.length > 0 && (
          <details>
            <summary>{t('ai.recent')}</summary>
            <ul class="recent-calls">
              {u.recent.map((r) => (
                <li>
                  <span class="muted">{new Date(r.created_at).toLocaleString()}</span> {r.learner} · {r.source}
                  {r.tier ? ` · ${t(`ai.tier.${r.tier}`)}` : ''}
                  {r.model ? ` · ${r.model}` : ''} · {money(r.cost_usd)}
                  {r.guard ? <span class="muted"> · {JSON.stringify(r.guard)}</span> : null}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </>
  );
}

/** Each family: whose AI it uses, its Site plan (questions a month on the site's paid AI), and this month's use. */
function FamiliesAi({ families, onUsage }) {
  return (
    <section class="card" id="ai-families">
      <h3>{t('ai.familiesTitle')}</h3>
      <p class="muted small">{t('ai.familiesIntro')}</p>
      <table class="usage">
        <thead>
          <tr>
            <th>{t('ai.familyCol')}</th>
            <th>{t('ai.usesCol')}</th>
            <th>{t('ai.planCol')}</th>
            <th>{t('ai.monthCol')}</th>
            <th>{t('ai.cost')}</th>
          </tr>
        </thead>
        <tbody>
          {families.map((f) => (
            <FamilyRow f={f} onUsage={onUsage} key={f.family_id} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function FamilyRow({ f, onUsage }) {
  const [plan, setPlan] = useState(f.plan_monthly == null ? '' : String(f.plan_monthly));
  const [msg, setMsg] = useState(null);
  const unlimited = plan === '-1';
  const save = async () => {
    setMsg(null);
    try {
      const r = await api('PUT', `admin/families/${f.family_id}/plan`, { plan_monthly: plan === '' ? null : Number(plan) });
      onUsage(r.usage);
      setMsg('ok');
    } catch {
      setMsg('bad');
    }
  };
  return (
    <tr data-family={f.name}>
      <td>{f.name}</td>
      <td>{t(`fai.mode.${f.mode}`)}</td>
      <td>
        <span class="plan-edit">
          <input type="number" min="0" step="10" class="plan-n" value={unlimited ? '' : plan} disabled={unlimited} placeholder={t('ai.planNone')} onInput={(e) => setPlan(e.currentTarget.value)} />
          <label class="toggle small">
            <input type="checkbox" checked={unlimited} onChange={(e) => setPlan(e.currentTarget.checked ? '-1' : '')} />
            {t('ai.planUnlimited')}
          </label>
          <button type="button" class="small" onClick={save}>
            {t('family.save')}
          </button>
          {msg === 'ok' && <span class="ok">✓</span>}
          {msg === 'bad' && <span class="bad">✗</span>}
        </span>
        {f.plan_monthly > 0 && <small class="muted"> {t('ai.planUsed', { used: f.plan_used, n: f.plan_monthly })}</small>}
      </td>
      <td class="small">
        {t('ai.monthCounts', { own: f.own + f.home, plan: f.plan + f.site_cloud, basic: f.basic })}
        {f.busy > 0 && <span class="muted"> · {t('ai.busyCount', { n: f.busy })}</span>}
        {f.avg_wait_ms ? <span class="muted"> · {t('ai.avgWait', { s: (f.avg_wait_ms / 1000).toFixed(1) })}</span> : null}
      </td>
      <td>{money(f.site_cost_usd)}</td>
    </tr>
  );
}
