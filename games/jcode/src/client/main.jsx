// jcode client entry. Skeleton (M0): landing page, language switch, and a check that this browser can run Pyodide.
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { LOCALES, initialLocale, setLocale, getLocale, t } from './i18n.js';

function capabilities() {
  return [
    { key: 'check.isolated', ok: globalThis.crossOriginIsolated === true },
    { key: 'check.sab', ok: typeof SharedArrayBuffer === 'function' },
    { key: 'check.worker', ok: typeof Worker === 'function' },
    { key: 'check.wasm', ok: typeof WebAssembly === 'object' },
  ];
}

function LangSwitch({ onChange }) {
  return (
    <label class="lang">
      <span class="sr-only">{t('lang.label')}</span>
      <select value={getLocale()} onChange={(e) => onChange(e.currentTarget.value)} aria-label={t('lang.label')}>
        {Object.entries(LOCALES).map(([code, l]) => (
          <option value={code}>{l.name}</option>
        ))}
      </select>
    </label>
  );
}

function SystemCheck() {
  const caps = capabilities();
  const allOk = caps.every((c) => c.ok);
  return (
    <section class="card" id="system-check" data-ok={String(allOk)}>
      <h2>{t('check.title')}</h2>
      <p class="muted">{t('check.intro')}</p>
      <ul class="checks">
        {caps.map((c) => (
          <li class={c.ok ? 'ok' : 'bad'}>
            <span class="mark" aria-hidden="true">{c.ok ? '✓' : '✗'}</span>
            <span>{t(c.key)}</span>
            <span class="state">{t(c.ok ? 'check.ok' : 'check.missing')}</span>
          </li>
        ))}
      </ul>
      <p class={allOk ? 'verdict ok' : 'verdict bad'}>{t(allOk ? 'check.allOk' : 'check.someMissing')}</p>
    </section>
  );
}

function App() {
  const [, setTick] = useState(0);
  const changeLocale = (l) => {
    setLocale(l);
    setTick((n) => n + 1);
  };
  return (
    <>
      <header class="top">
        <h1>
          j<span>code</span>
        </h1>
        <LangSwitch onChange={changeLocale} />
      </header>
      <main>
        <p class="lead">{t('app.tagline')}</p>
        <section class="card">
          <h2>{t('home.soon.title')}</h2>
          <p>{t('home.soon.body')}</p>
          <h3>{t('home.steps.title')}</h3>
          <ol>
            <li>{t('home.steps.1')}</li>
            <li>{t('home.steps.2')}</li>
            <li>{t('home.steps.3')}</li>
          </ol>
        </section>
        <SystemCheck />
      </main>
      <footer>
        <a href="/">{t('footer.back')}</a>
      </footer>
    </>
  );
}

setLocale(initialLocale());
render(<App />, document.getElementById('app'));
