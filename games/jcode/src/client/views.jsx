// The playground, and the pieces it shares with challenges: the run bar, running a program, saved code, Python status.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, pick, getLocale } from './i18n.js';
import { runner, useConsole, usePyStatus, TIME_LIMIT_S } from './py.js';
import { CodeEditor } from './editor.jsx';
import { Split, LayoutTools, useLayout } from './split.jsx';
import { Console, ErrorPanel } from './console.jsx';
import { outputSize, formatChars } from './outsize.js';
import { useSession, isLearner } from './session.js';
import { useContent } from './content.js';
import { usePrograms, startCode, MAX_PROGRAMS } from './programs.js';
import { EXAMPLES, exampleCode } from './examples.js';
import { tagsForError, tagsForFindings } from '../content/classify.js';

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
  const size = outputSize();
  const res = await runner.run(code, { showTypes, files, maxOutput: size.chars });
  con.resetPrompt();
  con.settleSkips();
  if (res.error) setError(res.error);
  if (res.reason === 'timeout') con.note(t('run.timeout', { seconds: TIME_LIMIT_S }), 'warn');
  else if (res.reason === 'stopped') con.note(t('run.stopped'), 'warn');
  else if (res.ok) con.note(t('run.finished'), 'ok');
  // more room only helps a program that ends: not an endless loop that hit the time limit, or one that was stopped
  const ended = !res.reason;
  if (res.truncated) con.note(t('run.truncated', { size: formatChars(size.chars) }), 'warn', ended ? { more: size.id } : undefined);
  return res;
}

export function RunBar({ busy, onRun, extra, showTypes, setShowTypes, runLabel = null, runTitle = 'Ctrl+Enter' }) {
  const py = usePyStatus();
  const notReady = py.status === 'loading' || py.status === 'error' || py.status === 'restarting';
  return (
    <div class="runbar">
      <button class="primary" disabled={busy || notReady} onClick={onRun} title={runTitle}>
        ▶ {runLabel || t('btn.run')}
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

/** The playground: a kid's saved programs ("My programs"), examples to start from, and a plain-language note on errors. */
export function Playground() {
  const session = useSession();
  if (!session.loaded) return <p class="muted">{t('content.loading')}</p>;
  const who = isLearner(session) ? String(session.user.id) : 'guest';
  return <PlaygroundFor who={who} key={who} />;
}

function PlaygroundFor({ who }) {
  const progs = usePrograms(who);
  const layout = useLayout('play'); // here, not in ProgramWork: switching programs keeps the focus view
  if (progs.error) return <p class="bad">{t('prog.loadError')}</p>;
  if (!progs.ready) return <p class="muted">{t('content.loading')}</p>;
  return (
    <div class="play-page">
      <h2 class="page-title focus-hide">{t('play.title')}</h2>
      <p class="muted focus-hide">{t('play.intro')}</p>
      <ProgramBar progs={progs} />
      {progs.current ? <ProgramWork progs={progs} p={progs.current} layout={layout} key={progs.current.id} /> : <p class="muted">{t('prog.none')}</p>}
    </div>
  );
}

function SaveState({ status }) {
  if (status === 'local') return <span class="save-state muted" title={t('prog.localTip')}>💾 {t('prog.local')}</span>;
  if (status === 'saving') return <span class="save-state muted">… {t('prog.saving')}</span>;
  if (status === 'unsaved') return <span class="save-state warn">⚠ {t('prog.unsaved')}</span>;
  return <span class="save-state ok">✓ {t('prog.saved')}</span>;
}

/** Pick a program; new, from an example, rename, delete (after a second tap). */
function ProgramBar({ progs }) {
  const [mode, setMode] = useState(null); // null | 'rename' | 'delete'
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState(false);
  const cur = progs.current;
  const act = (fn) => async (...a) => {
    setBusy(true);
    setFail(false);
    try {
      await fn(...a);
    } catch {
      setFail(true);
    } finally {
      setBusy(false);
    }
  };
  const fromExample = act(async (id) => {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (ex) await progs.create({ name: pick(ex.title), code: exampleCode(id, getLocale()), example: id });
  });
  const remove = act(async () => {
    const rest = await progs.remove(cur.id);
    setMode(null);
    if (!rest.length) await progs.create({ name: t('prog.newName'), code: '' });
  });
  const rename = act(async (e) => {
    e?.preventDefault();
    await progs.rename(cur.id, name);
    setMode(null);
  });

  return (
    <div class="program-bar">
      <div class="program-row">
        <label class="program-pick">
          <span class="sr-only">{t('prog.label')}</span>
          <select value={cur?.id ?? ''} disabled={busy} onChange={(e) => (setMode(null), progs.select(Number(e.currentTarget.value)))} aria-label={t('prog.label')}>
            {progs.list.map((p) => (
              <option value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        {cur && (
          <>
            <button type="button" class="ghost" disabled={busy} onClick={() => (setName(cur.name), setMode(mode === 'rename' ? null : 'rename'))}>✎ {t('prog.rename')}</button>
            <button type="button" class="ghost" disabled={busy} onClick={() => setMode(mode === 'delete' ? null : 'delete')}>🗑 {t('prog.delete')}</button>
          </>
        )}
        <span class="spacer" />
        <button type="button" disabled={busy || progs.full} onClick={act(() => progs.create({ name: t('prog.newName'), code: '' }))}>＋ {t('prog.new')}</button>
        <select class="examples" value="" disabled={busy || progs.full} aria-label={t('prog.examplesLabel')} onChange={(e) => { const v = e.currentTarget.value; e.currentTarget.value = ''; if (v) fromExample(v); }}>
          <option value="">💡 {t('prog.examples')}</option>
          {EXAMPLES.map((ex) => (
            <option value={ex.id}>{pick(ex.title)}</option>
          ))}
        </select>
      </div>
      <SaveState status={progs.status} />
      {mode === 'rename' && cur && (
        <form class="program-row" onSubmit={rename}>
          <input type="text" value={name} maxLength={40} autocomplete="off" aria-label={t('prog.newNameLabel')} onInput={(e) => setName(e.currentTarget.value)} ref={(el) => el && !el.dataset.f && ((el.dataset.f = '1'), el.focus(), el.select())} />
          <button type="submit" class="primary" disabled={busy || !name.trim()}>{t('prog.save')}</button>
          <button type="button" class="ghost" onClick={() => setMode(null)}>{t('prog.cancel')}</button>
        </form>
      )}
      {mode === 'delete' && cur && (
        <div class="program-row confirm" role="alert">
          <span>{t('prog.deleteAsk', { name: cur.name })}</span>
          <button type="button" class="danger" disabled={busy} onClick={remove}>{t('prog.deleteYes')}</button>
          <button type="button" class="ghost" onClick={() => setMode(null)}>{t('prog.keep')}</button>
        </div>
      )}
      {progs.full && <p class="muted small-note">{t('prog.full', { max: MAX_PROGRAMS })}</p>}
      {fail && <p class="bad small-note">{t('prog.actionFailed')}</p>}
    </div>
  );
}

/** One program: the editor and run bar, with the output beside them on a wide screen. */
function ProgramWork({ progs, p, layout }) {
  const data = useContent();
  const [code, setCodeState] = useState(p.code);
  const [error, setError] = useState(null);
  const [help, setHelp] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showTypes, setShowTypes] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const editorApi = useRef(null);
  const con = useConsole();
  const start = startCode(p);
  const setCode = (c) => {
    setCodeState(c);
    progs.setCode(p.id, c);
  };
  useEffect(() => () => runner.stop(), []); // opening another program stops this one

  // What the error usually means: from the error itself, and from the code's shape (a while loop that never ends)
  const explain = async (res) => {
    if (!res.error && res.reason !== 'timeout') return setHelp(null);
    const tags = tagsForError(res.error);
    if (res.reason === 'timeout') {
      // Say it right away: Python may be restarting after the time limit, and asking it about the code would wait for that.
      if (/\bwhile\b/.test(code)) tags.push('loop.infinite_while');
      const lines = tags.map((tag) => data?.misconceptions?.[tag]?.coach).filter(Boolean).slice(0, 2);
      return setHelp(lines.length ? lines : [t('errhelp.timeout')]);
    }
    const findings = await runner.check(code).catch(() => []);
    for (const tag of tagsForFindings(Array.isArray(findings) ? findings : [])) if (!tags.includes(tag)) tags.push(tag);
    const lines = tags.map((tag) => data?.misconceptions?.[tag]?.coach).filter(Boolean).slice(0, 2);
    setHelp(lines);
  };

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setHelp(null);
    try {
      const res = await runProgram(code, con, setError, showTypes);
      await explain(res);
    } finally {
      setBusy(false);
    }
  };
  const startOver = () => {
    setCode(start);
    setResetKey((k) => k + 1);
    setError(null);
    setHelp(null);
    con.clear();
    con.note(t('edit.resetNote'));
  };

  return (
    <Split layout={layout} fill cls="workspace" firstCls="work-code" secondCls="work-out" first={
      <>
        <CodeEditor value={code} onChange={setCode} onRun={run} errorLine={error?.line} label={p.name} resetKey={resetKey} apiRef={editorApi} tools={<LayoutTools layout={layout} />} />
        <RunBar busy={busy} onRun={run} showTypes={showTypes} setShowTypes={setShowTypes} extra={
          <button disabled={busy || code === start} onClick={startOver} title={p.example ? t('prog.startOverExample') : t('prog.startOverEmpty')}>
            ↺ {t('btn.reset')}
          </button>
        } />
      </>
    } second={
      <>
        <Console con={con} busy={busy} tools />
        <ErrorPanel error={error} onLine={(n) => editorApi.current?.goToLine(n)} help={help ?? (error ? [] : null)} />
        {!error && help?.length > 0 && (
          <aside class="coach" aria-live="polite">
            <div class="coach-head">🧭 {t('error.helpTitle')}</div>
            {help.map((l) => <p>{typeof l === 'string' ? l : pick(l)}</p>)}
          </aside>
        )}
      </>
    } />
  );
}
