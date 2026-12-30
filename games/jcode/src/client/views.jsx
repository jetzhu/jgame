// The playground, and the pieces it shares with challenges: the run bar, running a program, saved code, Python status.
import { useState } from 'preact/hooks';
import { t } from './i18n.js';
import { runner, useConsole, usePyStatus, TIME_LIMIT_S } from './py.js';
import { CodeEditor } from './editor.jsx';
import { Console, ErrorPanel } from './console.jsx';

const PLAYGROUND_START = 'name = input("What is your name? ")\nprint("Hi", name)\n\nage = input("How old are you? ")\nprint(age, type(age))\n';

// ------------------------------------------------------------------------------------------ shared pieces

export function usePersistentCode(key, initial) {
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
export async function runProgram(code, con, setError, showTypes, files = null) {
  con.clear();
  setError(null);
  const res = await runner.run(code, { showTypes, files });
  con.resetPrompt();
  if (res.error) setError(res.error);
  if (res.reason === 'timeout') con.note(t('run.timeout', { seconds: TIME_LIMIT_S }), 'warn');
  else if (res.reason === 'stopped') con.note(t('run.stopped'), 'warn');
  else if (res.ok) con.note(t('run.finished'), 'ok');
  if (res.truncated) con.note(t('run.truncated'), 'warn');
  return res;
}

export function RunBar({ busy, onRun, extra, showTypes, setShowTypes }) {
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

// ------------------------------------------------------------------------------------------ playground

export function Playground() {
  const [code, setCode] = usePersistentCode('playground', PLAYGROUND_START);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showTypes, setShowTypes] = useState(false);
  const [resetKey, setResetKey] = useState(0);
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
      <CodeEditor value={code} onChange={setCode} onRun={run} errorLine={error?.line} label={t('play.title')} resetKey={resetKey} />
      <RunBar busy={busy} onRun={run} showTypes={showTypes} setShowTypes={setShowTypes} extra={
        <button disabled={busy || code === PLAYGROUND_START} onClick={() => { setCode(PLAYGROUND_START); setResetKey((k) => k + 1); setError(null); con.clear(); con.note(t('edit.resetNote')); }}>
          ↺ {t('btn.reset')}
        </button>
      } />
      <Console con={con} />
      <ErrorPanel error={error} />
    </>
  );
}
