// The Family page's "AI tutor" card: whose AI answers this family's Coach questions. The site's free Basic tutor by
// default; the family's own AI key (Claude, OpenAI, OpenRouter or another OpenAI-compatible service), kept on the
// server and never shown again; or an AI running on the family's own computer, which the kid's browser talks to.
// Any parent of the family sees the same card; changing it asks "confirm it's you" first.
import { useEffect, useState } from 'preact/hooks';
import { t, has } from './i18n.js';
import { api } from './session.js';
import { SudoGate } from './sudo.jsx';
import { homeChat, homeUrlProblem } from './home-ai.js';

const money = (v) => `$${(v ?? 0).toFixed(2)}`;
const errText = (e) => (has(`err.${e?.code}`) ? t(`err.${e.code}`, { s: e?.body?.retry_after_s ?? '' }) : t('err.failed'));
const CLAUDE_MODELS = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'];
// services a family is likely to have a key for (OpenAI-compatible)
const SERVICES = {
  openai: { base_url: 'https://api.openai.com/v1', model: '' },
  openrouter: { base_url: 'https://openrouter.ai/api/v1', model: '' },
  other: { base_url: '', model: '' },
};
const serviceOf = (own) => (own.kind === 'anthropic' ? 'anthropic' : Object.keys(SERVICES).find((k) => SERVICES[k].base_url && SERVICES[k].base_url === own.base_url) || (own.kind === 'mock' ? 'mock' : 'other'));

export function FamilyAiCard() {
  const [view, setView] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(false);
  const load = () =>
    api('GET', 'family/ai')
      .then(setView)
      .catch((e) => setError(e));
  useEffect(() => {
    load();
  }, []);
  if (error) return error.code === 'tutor_unavailable' ? null : <p class="bad">{errText(error)}</p>;
  if (!view) return null;
  const u = view.usage;
  const plan = view.plan;
  return (
    <section class="card" id="family-ai">
      <h3>🤖 {t('fai.title')}</h3>
      <p class="muted">{t('fai.intro')}</p>
      <p id="family-ai-now">
        <b>{t('fai.now')}</b>{' '}
        {view.mode === 'own' && view.own.kind !== 'none'
          ? t('fai.nowOwn', { model: view.own.model, hint: view.own.key_hint || '—' })
          : view.mode === 'home'
            ? t('fai.nowHome', { model: view.home.model, url: view.home.base_url })
            : plan
              ? t('fai.nowPlan')
              : t('fai.nowBasic')}
      </p>
      {view.mode === 'own' && view.own_cap_usd != null && <p class="muted">{t('fai.ownSpent', { spent: money(view.own_spent_usd), cap: money(view.own_cap_usd) })}</p>}
      {view.mode === 'own' && view.own_cap_usd == null && <p class="muted">{t('fai.ownSpentNoCap', { spent: money(view.own_spent_usd) })}</p>}
      {plan && <p id="family-ai-plan">⭐ {plan.monthly === -1 ? t('fai.planUnlimited') : t('fai.planLeft', { used: plan.used, n: plan.monthly })}</p>}
      {view.mode === 'basic' && !plan && <p class="notice">{t('fai.basicNote')}</p>}
      {view.mode !== 'basic' && <p class="muted small">{t('fai.fallbackNote')}</p>}
      <p class="muted small">{t('fai.usage', { own: u.own + u.home, plan: u.plan, basic: u.basic })}</p>
      {u.busy > 0 && <p class="muted small">{t('fai.busy', { n: u.busy })}</p>}
      {!editing ? (
        <button type="button" id="family-ai-change" onClick={() => setEditing(true)}>
          {t('fai.change')}
        </button>
      ) : (
        <SudoGate>
          <FamilyAiForm
            view={view}
            onDone={(v) => {
              if (v) setView(v);
              setEditing(false);
            }}
          />
        </SudoGate>
      )}
    </section>
  );
}

function FamilyAiForm({ view, onDone }) {
  const [mode, setMode] = useState(view.mode);
  const [own, setOwn] = useState(view.own.kind === 'none' ? { kind: 'anthropic', model: view.default_model, base_url: '' } : view.own);
  const [service, setService] = useState(view.own.kind === 'none' ? 'anthropic' : serviceOf(view.own));
  const [key, setKey] = useState('');
  const [cap, setCap] = useState(view.own_cap_usd ?? '');
  const [home, setHome] = useState(view.home);
  const [msg, setMsg] = useState(null);
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const chooseService = (s) => {
    setService(s);
    setTest(null);
    if (s === 'anthropic') setOwn({ ...own, kind: 'anthropic', model: CLAUDE_MODELS.includes(own.model) ? own.model : view.default_model, base_url: '' });
    else setOwn({ ...own, kind: 'openai', base_url: SERVICES[s].base_url, model: own.kind === 'openai' ? own.model : '' });
  };
  const provider = () => ({ ...own, api_key: key || undefined });
  const save = async (e) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const body = { mode, own: mode === 'own' || own.key_set || key ? provider() : { kind: 'none' }, own_cap_usd: cap === '' ? null : Number(cap), home };
      onDone(await api('PUT', 'family/ai', body));
    } catch (err) {
      setMsg({ field: err.body?.field, code: err.code });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="form wide" id="family-ai-form" onSubmit={save}>
      <div class="method-row" role="radiogroup">
        {['basic', 'own', 'home'].map((m) => (
          <label class={`method-opt ${mode === m ? 'on' : ''}`}>
            <input type="radio" name="fai-mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
            <b>{t(`fai.mode.${m}`)}</b>
            <small class="muted">{t(`fai.mode.${m}.who`)}</small>
          </label>
        ))}
      </div>

      {mode === 'basic' && <p class="muted">{t('fai.basicExplain')}</p>}

      {mode === 'own' && (
        <fieldset class="signin-panel">
          <label>
            {t('fai.service')}
            <select id="fai-service" value={service} onChange={(e) => chooseService(e.currentTarget.value)}>
              <option value="anthropic">Claude (Anthropic)</option>
              <option value="openai">OpenAI</option>
              <option value="openrouter">OpenRouter</option>
              <option value="other">{t('fai.serviceOther')}</option>
              {service === 'mock' && <option value="mock">mock</option>}
            </select>
          </label>
          {service === 'other' && (
            <label>
              {t('ai.baseUrl')}
              <input value={own.base_url} placeholder="https://api.example.com/v1" onInput={(e) => setOwn({ ...own, base_url: e.currentTarget.value.trim() })} />
              <small class="muted">{t('fai.baseUrlHint')}</small>
            </label>
          )}
          <label>
            {t('ai.model')}
            <input id="fai-model" list={service === 'anthropic' ? 'fai-claude-models' : undefined} value={own.model} placeholder={service === 'anthropic' ? view.default_model : 'gpt-…'} onInput={(e) => setOwn({ ...own, model: e.currentTarget.value.trim() })} />
            {service === 'anthropic' && (
              <datalist id="fai-claude-models">
                {CLAUDE_MODELS.map((m) => (
                  <option value={m} />
                ))}
              </datalist>
            )}
            <small class="muted">{service === 'anthropic' ? t('fai.modelHintClaude') : t('fai.modelHintOther')}</small>
          </label>
          <label>
            {t('ai.apiKey')}
            <input id="fai-key" type="password" autocomplete="off" value={key} placeholder={own.key_set ? t('ai.apiKeyKeep') : t('ai.apiKeyPaste')} onInput={(e) => setKey(e.currentTarget.value)} />
            {!key && own.key_set ? <small class="ok">✓ {t('ai.keySaved', { hint: own.key_hint })}</small> : null}
          </label>
          {own.key_set && !key && (
            <button type="button" class="small ghost" onClick={() => setOwn({ ...own, key_ref: '', key_set: false, key_hint: '' })}>
              {t('ai.removeKey')}
            </button>
          )}
          <label>
            {t('fai.cap')}
            <input type="number" min="0" step="1" value={cap} placeholder={t('ai.noCap')} onInput={(e) => setCap(e.currentTarget.value)} />
            <small class="muted">{service === 'anthropic' ? t('fai.capHint') : t('fai.capHintOther')}</small>
          </label>
          <p class="row">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setTest({ testing: true });
                try {
                  setTest(await api('POST', 'family/ai/test', { provider: provider() }));
                } catch (err) {
                  setTest({ ok: false, error: err.body?.field ? `${err.code}: ${err.body.field}` : err.code });
                }
              }}
            >
              {test?.testing ? t('ai.testing') : t('ai.test')}
            </button>
            {test && !test.testing && (
              <span class={test.ok ? 'ok' : 'bad'} id="fai-test">
                {test.ok ? t('ai.testOk', { model: test.model, ms: test.latency_ms }) : t('ai.testFail', { error: test.error })}
              </span>
            )}
          </p>
          <details>
            <summary>{t('fai.keyHowTitle')}</summary>
            <ul class="steps">
              {[1, 2, 3, 4].map((n) => (
                <li>{t(`fai.keyHow${n}`)}</li>
              ))}
            </ul>
          </details>
        </fieldset>
      )}

      {mode === 'home' && <HomeSetup home={home} setHome={setHome} />}

      <div class="row">
        <button class="primary" disabled={busy}>
          {t('family.save')}
        </button>
        <button type="button" class="ghost" onClick={() => onDone(null)}>
          {t('family.cancel')}
        </button>
        {msg && <span class="bad">{msg.field ? t('fai.badField', { field: msg.field }) : errText({ code: msg.code })}</span>}
      </div>
    </form>
  );
}

const homeHost = (u) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

function HomeSetup({ home, setHome }) {
  const [test, setTest] = useState(null);
  return (
    <fieldset class="signin-panel">
      <p class="muted">{t('fai.homeExplain')}</p>
      <label>
        {t('ai.baseUrl')}
        <input id="fai-home-url" value={home.base_url} placeholder="http://localhost:11434/v1" onInput={(e) => setHome({ ...home, base_url: e.currentTarget.value.trim() })} />
      </label>
      {homeUrlProblem(home.base_url) === 'mixed' && (
        <p class="notice warn" id="fai-home-mixed">
          {t('fai.homeErr.mixed', { host: new URL(home.base_url).host })}
        </p>
      )}
      <label>
        {t('ai.model')}
        <input id="fai-home-model" value={home.model} placeholder="qwen3:8b" onInput={(e) => setHome({ ...home, model: e.currentTarget.value.trim() })} />
      </label>
      <p class="row">
        <button
          type="button"
          onClick={async () => {
            if (homeUrlProblem(home.base_url) === 'mixed') return setTest({ ok: false, error: 'mixed' });
            setTest({ testing: true });
            const t0 = Date.now();
            try {
              const r = await homeChat(home.base_url, home.model, { system: 'You are a connection test.', messages: [{ role: 'user', content: 'Reply with the single word OK.' }] }, 30000);
              setTest({ ok: true, model: r.model, ms: Date.now() - t0 });
            } catch (e) {
              setTest({ ok: false, error: e.code || 'unreachable' });
            }
          }}
        >
          {test?.testing ? t('ai.testing') : t('fai.homeTest')}
        </button>
        {test && !test.testing && <span class={test.ok ? 'ok' : 'bad'}>{test.ok ? t('ai.testOk', { model: test.model, ms: test.ms }) : t(`fai.homeErr.${test.error}`, { host: homeHost(home.base_url) })}</span>}
      </p>
      <details open>
        <summary>{t('fai.homeHowTitle')}</summary>
        <ol class="steps">
          {[1, 2, 3, 4].map((n) => (
            <li>{t(`fai.homeHow${n}`, { origin: location.origin })}</li>
          ))}
        </ol>
        <p class="muted small">{t('fai.homeLimits')}</p>
      </details>
    </fieldset>
  );
}
