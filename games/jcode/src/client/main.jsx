// jcode client entry: header (Python status, language), hash routes, and the browser capability check.
// Routes: #/ home · #/play playground · #/try/<id> demo challenge.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { LOCALES, initialLocale, setLocale, getLocale, t } from './i18n.js';
import { Home, Playground, Challenge, PyStatus } from './views.jsx';
import './py.js'; // starts loading Python right away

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

const route = () => (location.hash.replace(/^#\/?/, '') || '').split('/');

function App() {
  const [, setTick] = useState(0);
  const [path, setPath] = useState(route());
  useEffect(() => {
    const onHash = () => {
      setPath(route());
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  const changeLocale = (l) => {
    setLocale(l);
    setTick((n) => n + 1);
  };

  let page;
  if (path[0] === 'play') page = <Playground />;
  else if (path[0] === 'try' && path[1]) page = <Challenge id={path[1]} key={path[1]} />;
  else page = <Home checks={<SystemCheck />} />;

  return (
    <>
      <header class="top">
        <a class="logo" href="#/">
          <h1>
            j<span>code</span>
          </h1>
        </a>
        <div class="top-right">
          <PyStatus />
          <LangSwitch onChange={changeLocale} />
        </div>
      </header>
      <main>{page}</main>
      <footer>
        <a href="/">{t('footer.back')}</a> · <a href="THIRD-PARTY-LICENSES.txt">{t('footer.licenses')}</a>
      </footer>
    </>
  );
}

setLocale(initialLocale());
render(<App />, document.getElementById('app'));
