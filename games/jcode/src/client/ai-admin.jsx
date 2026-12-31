// Site admin: which AI answers Coach questions (primary and fallback), budgets, a connection test, and usage.
// API keys are never typed here: they live in the server's environment file, and this page only shows whether the
// named variable is set.
import { useEffect, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { api, useSession } from './session.js';
import { SudoGate } from './sudo.jsx';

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

function ProviderEditor({ label, value, onChange, prices, mock, onTest }) {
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
              {test.ok ? t('ai.testOk', { model: test.model, ms: test.latency_ms }) : t('ai.testFail', { error: test.error })}
              {test.detail ? <small class="muted"> {test.detail}</small> : null}
            </span>
          )}
        </p>
      )}
    </fieldset>
  );
}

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
        setForm(d.settings);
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
  const cap = form.monthly_cap_usd;
  return (
    <>
      <p class="crumbs">
        <a href="#/admin">{t('nav.siteAdmin')}</a> › {t('ai.title')}
      </p>
      <h2 class="page-title">{t('ai.title')}</h2>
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
      </section>

      <form
        class="form wide"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg(null);
          try {
            const d = await api('PUT', 'admin/ai', form);
            setData(d);
            setForm(d.settings);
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
        <ProviderEditor label={t('ai.primary')} value={form.primary} onChange={(p) => setForm({ ...form, primary: p })} prices={data.settings.prices} mock={data.settings.mock_available} onTest={(p) => api('POST', 'admin/ai/test', { provider: p })} />
        <ProviderEditor label={t('ai.fallback')} value={form.fallback} onChange={(p) => setForm({ ...form, fallback: p })} prices={data.settings.prices} mock={data.settings.mock_available} onTest={(p) => api('POST', 'admin/ai/test', { provider: p })} />
        <p class="muted">{t('ai.fallbackHint')}</p>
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
