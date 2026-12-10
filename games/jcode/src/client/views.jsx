// Screens for the M1 preview: home, playground, and a demo challenge with tests.
import { useState } from 'preact/hooks';
import { t, pick } from './i18n.js';
import { runner, useConsole, usePyStatus, TIME_LIMIT_S } from './py.js';
import { CodeEditor } from './editor.jsx';
import { Console, ErrorPanel } from './console.jsx';
import { DEMO_CHALLENGES, findDemo } from './demo-challenges.js';

const PLAYGROUND_START = 'name = input("What is your name? ")\nprint("Hi", name)\n\nage = input("How old are you? ")\nprint(age, type(age))\n';

// ------------------------------------------------------------------------------------------ shared pieces

function usePersistentCode(key, initial) {
  const storageKey = `jcode.code.${key}`;
  const [code, setCode] = useState(() => localStorage.getItem(storageKey) ?? initial);
  const update = (c) => {
    setCode(c);
    if (c === initial) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, c);
  };
  return [code, update];
}

/** Run a whole program in the console; returns the result. */
async function runProgram(code, con, setError, showTypes) {
  con.clear();
  setError(null);
  const res = await runner.run(code, { showTypes });
  con.resetPrompt();
  if (res.error) setError(res.error);
  if (res.reason === 'timeout') con.note(t('run.timeout', { seconds: TIME_LIMIT_S }), 'warn');
  else if (res.reason === 'stopped') con.note(t('run.stopped'), 'warn');
  else if (res.ok) con.note(t('run.finished'), 'ok');
  if (res.truncated) con.note(t('run.truncated'), 'warn');
  return res;
}

function RunBar({ busy, onRun, extra, showTypes, setShowTypes }) {
  const py = usePyStatus();
  const notReady = py.status === 'loading' || py.status === 'error' || py.status === 'restarting';
  return (
    <div class="runbar">
      <button class="primary" disabled={busy || notReady} onClick={onRun} title="Ctrl+Enter">
        ▶ {t('btn.run')}
      </button>
      {extra}
      <button class="danger" disabled={!busy} onClick={() => runner.stop()}>
        ■ {t('btn.stop')}
      </button>
      {setShowTypes && (
        <label class="toggle">
          <input type="checkbox" checked={showTypes} onChange={(e) => setShowTypes(e.currentTarget.checked)} />
          {t('btn.showTypes')}
        </label>
      )}
    </div>
  );
}

export function PyStatus() {
  const py = usePyStatus();
  const text = {
    loading: t('py.loading'),
    ready: t('py.ready', { version: py.python || '3' }),
    running: t('py.running'),
    restarting: t('py.restarting'),
    error: t('py.error'),
  }[py.status];
  return (
    <span class={`py-status ${py.status}`} title={py.message || ''}>
      <span class="dot" aria-hidden="true" />
      {text}
    </span>
  );
}

// ------------------------------------------------------------------------------------------ home

export function Home({ checks }) {
  return (
    <>
      <p class="lead">{t('app.tagline')}</p>
      <section class="card">
        <h2>{t('home.try.title')}</h2>
        <p>{t('home.try.body')}</p>
        <div class="tiles">
          <a class="tile" href="#/play">
            <b>{t('play.title')}</b>
            <span>{t('home.try.play')}</span>
          </a>
          {DEMO_CHALLENGES.map((c) => (
            <a class="tile" href={`#/try/${c.id}`}>
              <b>{pick(c.title)}</b>
              <span>{t(`type.${c.type}`)}</span>
            </a>
          ))}
        </div>
      </section>
      <section class="card">
        <h2>{t('home.soon.title')}</h2>
        <p>{t('home.soon.body')}</p>
        <ol>
          <li>{t('home.steps.1')}</li>
          <li>{t('home.steps.2')}</li>
          <li>{t('home.steps.3')}</li>
        </ol>
      </section>
      {checks}
    </>
  );
}

// ------------------------------------------------------------------------------------------ playground

export function Playground() {
  const [code, setCode] = usePersistentCode('playground', PLAYGROUND_START);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showTypes, setShowTypes] = useState(false);
  const con = useConsole();

  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await runProgram(code, con, setError, showTypes);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 class="page-title">{t('play.title')}</h2>
      <p class="muted">{t('play.intro')}</p>
      <CodeEditor value={code} onChange={setCode} onRun={run} errorLine={error?.line} label={t('play.title')} />
      <RunBar busy={busy} onRun={run} showTypes={showTypes} setShowTypes={setShowTypes} extra={
        <button disabled={busy} onClick={() => { setCode(PLAYGROUND_START); setError(null); con.clear(); }}>
          ↺ {t('btn.reset')}
        </button>
      } />
      <Console con={con} />
      <ErrorPanel error={error} />
    </>
  );
}

// ------------------------------------------------------------------------------------------ challenge

/** "3\n4\n" → "3 ⏎ 4": what the learner would type, line by line. */
const showLines = (s) => (s ? s.replace(/\n$/, '').split('\n').join('  ⏎  ') : '—');

function TestRow({ r, test, n }) {
  const status = r.passed ? 'pass' : r.not_run ? 'skip' : 'fail';
  const mark = { pass: '✓', fail: '✗', skip: '–' }[status];
  const label = test.visible ? t('test.visible', { n }) : t('test.hidden', { n });
  let detail = null;
  if (r.timeout) detail = <div class="why">{t('test.timeout', { seconds: TIME_LIMIT_S })}</div>;
  else if (r.not_run) detail = <div class="why">{t('test.notRun')}</div>;
  else if (!r.passed && test.visible) {
    detail = (
      <dl class="io">
        <dt>{t('test.input')}</dt>
        <dd><code>{r.kind === 'call' ? r.input : showLines(r.input)}</code></dd>
        <dt>{t('test.expected')}</dt>
        <dd>{r.kind === 'call' ? <code>{r.expected}</code> : <pre>{r.expected}</pre>}</dd>
        <dt>{t('test.got')}</dt>
        <dd>
          {r.error ? <code>{`${r.error.type}: ${r.error.message}`}</code> : r.kind === 'call' ? <code>{r.actual}</code> : <pre>{r.actual || ' '}</pre>}
        </dd>
        {r.kind === 'call' && r.stdout ? (
          <>
            <dt>{t('test.printed')}</dt>
            <dd><code>{r.stdout}</code></dd>
          </>
        ) : null}
      </dl>
    );
  } else if (!r.passed && r.error) detail = <div class="why">{`${r.error.type}: ${r.error.message}`}</div>;
  return (
    <li class={`test ${status}`}>
      <div class="test-head">
        <span class="mark" aria-hidden="true">{mark}</span>
        <span>{label}</span>
        {r.format_only ? <span class="pill warn">{t('test.formatOnly')}</span> : null}
      </div>
      {detail}
    </li>
  );
}

function Results({ res, tests }) {
  if (!res) return null;
  const all = res.total > 0 && res.passed === res.total;
  return (
    <section class={`results ${all ? 'all' : ''}`} aria-live="polite">
      <h3>{all ? t('test.allPassed') : t('test.summary', { passed: res.passed, total: res.total || tests.length })}</h3>
      {res.compile_error ? null : (
        <ol class="tests">
          {res.results.map((r) => (
            <TestRow r={r} test={tests[r.i]} n={r.i + 1} />
          ))}
        </ol>
      )}
    </section>
  );
}

export function Challenge({ id }) {
  const ch = findDemo(id);
  const [code, setCode] = usePersistentCode(id, ch?.starter ?? '');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showTypes, setShowTypes] = useState(false);
  const [results, setResults] = useState(null);
  const con = useConsole();
  const py = usePyStatus();
  if (!ch) return <p>{t('nav.notFound')}</p>;

  const guard = (fn) => async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const run = guard(async () => {
    setResults(null);
    await runProgram(code, con, setError, showTypes);
  });
  const check = guard(async () => {
    con.clear();
    setError(null);
    const res = await runner.test(code, ch.tests);
    setResults(res);
    const firstError = res.compile_error || res.results.find((r) => r.error && r.error.line)?.error;
    if (firstError) setError(firstError);
  });

  return (
    <>
      <p class="crumbs"><a href="#/">{t('nav.home')}</a> › {t(`type.${ch.type}`)}</p>
      <h2 class="page-title">{pick(ch.title)}</h2>
      <p class="story">{pick(ch.story)}</p>
      <p class="muted tip">💡 {pick(ch.tip)}</p>
      <CodeEditor value={code} onChange={setCode} onRun={run} errorLine={error?.line} label={pick(ch.title)} />
      <RunBar busy={busy} onRun={run} showTypes={showTypes} setShowTypes={setShowTypes} extra={
        <>
          <button class="check" disabled={busy || py.status !== 'ready'} onClick={check}>✓ {t('btn.check')}</button>
          <button disabled={busy} onClick={() => { setCode(ch.starter); setError(null); setResults(null); con.clear(); }}>
            ↺ {t('btn.reset')}
          </button>
        </>
      } />
      <Results res={results} tests={ch.tests} />
      {!results && <Console con={con} />}
      <ErrorPanel error={error} />
    </>
  );
}
