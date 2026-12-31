// One challenge: read types (predict, type detective) answered by choosing; code types (fix bug, write a function,
// write a program) answered in the editor, and puzzles (parsons, fill) built from pieces, both checked by tests. All
// get step-by-step hints, coaching from the misconception catalogue when something goes wrong, and a "next" button
// when solved. In the warm-up (placement), a challenge takes one answer and shows no hints, Coach or next button.
import { useMemo, useRef, useState } from 'preact/hooks';
import { t, pick, getLocale } from './i18n.js';
import { runner, useConsole, usePyStatus, TIME_LIMIT_S } from './py.js';
import { CodeEditor } from './editor.jsx';
import { Console, ErrorPanel } from './console.jsx';
import { RunBar, runProgram, usePersistentCode } from './views.jsx';
import { useContent } from './content.js';
import { record, useProgress } from './progress.js';
import { nextFor, reasonText } from './home.jsx';
import { LEVELS } from '../engine/mastery.js';
import { forLocale, matchingChoices, shuffledOrder, localizeTests } from '../content/answers.js';
import { classify } from '../content/classify.js';
import { CoachChat, summarizeResults } from './coach.jsx';
import { usePuzzle, HelperFiles } from './puzzles.jsx';
import { Split, LayoutTools, useLayout } from './split.jsx';

const READ_TYPES = ['predict', 'type_detective'];

/** Text where `backticks` mark code (a name or a call in a problem statement). */
export function Prose({ text }) {
  return String(text ?? '')
    .split(/`([^`]+)`/)
    .map((part, i) => (i % 2 ? <code>{part}</code> : part));
}

// ------------------------------------------------------------------------------------------ shared pieces

function Stars({ n }) {
  return (
    <span class="stars" title={t('ch.difficulty', { n })} aria-label={t('ch.difficulty', { n })}>
      {'★'.repeat(n)}
      <span class="dim">{'★'.repeat(5 - n)}</span>
    </span>
  );
}

/** Coaching lines for misconception tags (the best two). */
export function Coach({ tags, misconceptions }) {
  const lines = (tags || []).map((tag) => misconceptions[tag]).filter(Boolean).slice(0, 2);
  if (!lines.length) return null;
  return (
    <aside class="coach" aria-live="polite">
      <div class="coach-head">🧭 {t('coach.title')}</div>
      {lines.map((m) => (
        <p>{pick(m.coach)}</p>
      ))}
    </aside>
  );
}

function Hints({ hints, used, onUse }) {
  if (!hints?.length) return null;
  const left = hints.length - used;
  return (
    <section class="hints">
      {hints.slice(0, used).map((h, i) => (
        <p class="hint">
          <b>{t('hint.n', { n: i + 1 })}</b> {pick(h)}
        </p>
      ))}
      {left > 0 && (
        <button class="ghost" onClick={onUse}>
          💡 {used ? t('hint.another', { left }) : t('hint.get')}
        </button>
      )}
    </section>
  );
}

/**
 * Saving attempts (to the server for a signed-in kid, in the browser for a guest) and the level changes they cause.
 * Returns [save(outcome, details), events, saveError].
 */
function useRecorder(ch, placement) {
  const [events, setEvents] = useState([]);
  const [saveError, setSaveError] = useState(null);
  const started = useRef(Date.now());
  const save = async (outcome, details) => {
    try {
      const r = await record(ch.id, outcome, { ...details, duration_ms: Date.now() - started.current, ...(placement && { source: 'placement' }) });
      setEvents((r.events || []).filter(shown));
      setSaveError(null);
    } catch (e) {
      setSaveError(e.code === 'signed_out' ? 'signedOut' : 'failed');
    }
  };
  return [save, events, saveError];
}

/** Level changes worth telling the kid about: reaching Familiar or above, and drops. */
const shown = (e) => LEVELS.indexOf(e.to) >= LEVELS.indexOf('familiar') || LEVELS.indexOf(e.to) < LEVELS.indexOf(e.from);

export function LevelChanges({ events, data }) {
  if (!events?.length) return null;
  return (
    <ul class="level-changes" aria-live="polite">
      {events.map((e) => {
        const up = LEVELS.indexOf(e.to) > LEVELS.indexOf(e.from);
        const kp = data.kps.get(e.kp);
        return (
          <li class={up ? 'up' : 'down'}>
            <span class="arrow">{up ? '⬆' : '↺'}</span>
            <b>{pick(kp?.title) || e.kp}</b>
            <span class={`level ${e.to}`}>{t(`level.${e.to}`)}</span>
            <span class="muted">{t(up ? `levelUp.${e.to}` : 'levelUp.drop', { n: e.successes })}</span>
          </li>
        );
      })}
    </ul>
  );
}

function SaveWarning({ error }) {
  if (!error) return null;
  return <p class="notice warn">{t(`save.${error}`)}</p>;
}

function Solved({ ch, explain, data, events, children }) {
  const progress = useProgress();
  const rec = nextFor(data, progress, ch.id);
  const kp = data.kps.get(ch.kp);
  return (
    <section class="solved" aria-live="polite">
      <h3>{t('ch.solved')}</h3>
      {children}
      {explain && (
        <p class="explain">
          <Prose text={pick(explain)} />
        </p>
      )}
      <LevelChanges events={events} data={data} />
      {rec && <p class="why next-why">{t('ch.nextIs', { why: reasonText(rec, data) })}</p>}
      <div class="row">
        {rec ? (
          <a class="button primary" href={`#/c/${rec.id}`} id="next">
            {t('ch.next')} →
          </a>
        ) : (
          <span>{t('ch.allDone')}</span>
        )}
        <a class="button" href={`#/kp/${kp.id}`}>
          {t('ch.backToSkill', { skill: pick(kp.title) })}
        </a>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------ read challenges

function choiceLabel(ch, c) {
  if (ch.ask === 'error' && c === 'none') return <span>{t('read.noError')}</span>;
  if (ch.type === 'predict') return <pre>{c === '' ? ' ' : c}</pre>;
  return <code>{c}</code>;
}

function ReadChallenge({ ch, data, placement }) {
  const locale = getLocale();
  const py = usePyStatus();
  const code = forLocale(ch.code, locale);
  const files = forLocale(ch.files, locale);
  const shown = code.replace(/\n+$/, ''); // no empty last line in the read-only view
  const choices = forLocale(ch.choices, locale).map(String);
  const enChoices = forLocale(ch.choices, 'en').map(String);
  const order = useMemo(() => shuffledOrder(choices.length, ch.id), [ch.id, choices.length]);
  const [picked, setPicked] = useState([]); // indexes tried, in order
  const [answer, setAnswer] = useState(null); // {right: index, res}
  const [done, setDone] = useState(null); // 'solved' | 'revealed'
  const [tags, setTags] = useState([]);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [coachUsed, setCoachUsed] = useState(0); // Coach replies count like hints for mastery
  const [busy, setBusy] = useState(false);
  const [save, events, saveError] = useRecorder(ch, placement);
  const pyReady = py.status === 'ready';
  const locked = placement && picked.length > 0; // the warm-up takes the first answer

  const truth = async () => {
    if (answer) return answer;
    const res = await runner.inspect(code, ch.type === 'type_detective' && ch.ask !== 'error' ? ch.probe : null, files);
    const a = { right: matchingChoices(ch, choices, res)[0], res };
    setAnswer(a);
    return a;
  };

  const choose = async (i) => {
    if (busy || done || locked || picked.includes(i)) return;
    setBusy(true);
    try {
      const a = await truth();
      setPicked((p) => [...p, i]);
      if (i === a.right) {
        if (!placement) setDone('solved');
        setTags([]);
        await save('solved', { hints: hintsUsed + coachUsed, choice: enChoices[i] });
      } else {
        const wrongTags = ch.choice_tags?.[enChoices[i]] || [];
        setTags(wrongTags);
        await save('wrong', { tags: wrongTags, hints: hintsUsed + coachUsed, choice: enChoices[i] });
      }
      placement?.onDone(i === a.right);
    } finally {
      setBusy(false);
    }
  };

  const reveal = async () => {
    await truth();
    setDone('revealed');
    await save('revealed', { hints: hintsUsed + coachUsed });
  };

  const res = answer?.res;
  if (placement) {
    return (
      <>
        <HelperFiles files={files} />
        <CodeEditor value={shown} readOnly label={pick(ch.title)} />
        <p class="ask">{t(ch.type === 'predict' ? 'read.askPredict' : `read.ask.${ch.ask}`, { probe: ch.probe })}</p>
        <div class={`choices ${ch.type}`} role="group" aria-label={t('read.choices')}>
          {order.map((i) => {
            const state = locked ? (i === answer?.right ? 'right' : picked.includes(i) ? 'wrong' : '') : '';
            return (
              <button class={`choice ${state}`} disabled={!pyReady || busy || locked} onClick={() => choose(i)}>
                {choiceLabel(ch, choices[i])}
                {state === 'wrong' && <span class="mark">✗</span>}
                {state === 'right' && <span class="mark">✓</span>}
              </button>
            );
          })}
        </div>
        {!pyReady && <p class="muted">{t('read.waitPython')}</p>}
        <SaveWarning error={saveError} />
      </>
    );
  }
  return (
    <>
      <HelperFiles files={files} />
      <CodeEditor value={shown} readOnly label={pick(ch.title)} />
      <p class="ask">{t(ch.type === 'predict' ? 'read.askPredict' : `read.ask.${ch.ask}`, { probe: ch.probe })}</p>
      <div class={`choices ${ch.type}`} role="group" aria-label={t('read.choices')}>
        {order.map((i) => {
          const state = done && i === answer?.right ? 'right' : picked.includes(i) ? (i === answer?.right ? 'right' : 'wrong') : '';
          return (
            <button class={`choice ${state}`} disabled={!pyReady || busy || !!done || picked.includes(i)} onClick={() => choose(i)}>
              {choiceLabel(ch, choices[i])}
              {state === 'wrong' && <span class="mark">✗</span>}
              {state === 'right' && <span class="mark">✓</span>}
            </button>
          );
        })}
      </div>
      {!pyReady && <p class="muted">{t('read.waitPython')}</p>}
      {!done && picked.length > 0 && <p class="tryagain">{t('read.tryAgain')}</p>}
      {!done && <Coach tags={tags} misconceptions={data.misconceptions} />}
      {!done && <LevelChanges events={events} data={data} />}
      <SaveWarning error={saveError} />
      {!done && <Hints hints={ch.hints} used={hintsUsed} onUse={() => setHintsUsed((n) => n + 1)} />}
      {!done && (
        <CoachChat
          ch={ch}
          context={() => ({ choice: picked.length ? enChoices[picked.at(-1)] : null, tags, hints_seen: Math.min(hintsUsed, ch.hints.length) })}
          onReply={() => setCoachUsed((n) => n + 1)}
        />
      )}
      {!done && picked.length > 0 && (
        <button class="ghost" onClick={reveal}>
          👀 {t('read.showMe')}
        </button>
      )}
      {done && (
        <Solved ch={ch} explain={ch.explain} data={data} events={events}>
          {done === 'revealed' && <p class="muted">{t('read.revealed')}</p>}
          {res && ch.type === 'predict' && (
            <div class="really">
              <b>{t('read.reallyPrints')}</b>
              <pre>{res.stdout || ' '}</pre>
            </div>
          )}
          {res && ch.type === 'type_detective' && ch.ask !== 'error' && (
            <p class="really">
              {t('read.reallyIs', { probe: ch.probe })} <code>{res.value_repr}</code> <span class="pill">{res.type_name}</span>
            </p>
          )}
          {res && ch.ask === 'error' && (
            <p class="really">{res.error ? <code>{`${res.error.type}: ${res.error.message}`}</code> : t('read.ranFine')}</p>
          )}
        </Solved>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------------ code challenges

/** "3\n4\n" → "3 ⏎ 4": what the learner would type, line by line. */
const showLines = (s) => (s ? s.replace(/\n$/, '').split('\n').join('  ⏎  ') : '—');

function TestRow({ r, test, n, examples = false }) {
  const status = r.passed ? 'pass' : r.not_run ? 'skip' : 'fail';
  const mark = { pass: '✓', fail: '✗', skip: '–' }[status];
  const label = examples ? t('prob.example', { n }) : test.visible ? t('test.visible', { n }) : t('test.hidden', { n });
  let detail = null;
  if (r.timeout) detail = <div class="why">{t('test.timeout', { seconds: TIME_LIMIT_S })}</div>;
  else if (r.not_run) detail = <div class="why">{t('test.notRun')}</div>;
  else if (r.error?.type === 'MissingFunction') detail = <div class="why">{t('test.noFunction', { name: test.fn })}</div>;
  else if (!r.passed && test.visible) {
    detail = (
      <dl class="io">
        <dt>{t(r.kind === 'call' ? 'test.call' : 'test.input')}</dt>
        <dd><code>{r.kind === 'call' ? r.input : showLines(r.input)}</code></dd>
        <dt>{t(test.check ? 'test.rule' : 'test.expected')}</dt>
        <dd>{test.check ? <span>{r.expected}</span> : r.kind === 'call' ? <TypedValue v={r.expected} type={r.expected_type} /> : <pre>{r.expected}</pre>}</dd>
        <dt>{t('test.got')}</dt>
        <dd>
          {r.error ? (
            <code>{`${r.error.type}: ${r.error.message}`}</code>
          ) : r.kind === 'call' ? (
            <TypedValue v={r.actual} type={r.actual_type} />
          ) : (
            <pre>{r.actual || ' '}</pre>
          )}
        </dd>
        {r.kind === 'call' && r.stdout ? (
          <>
            <dt>{t('test.printed')}</dt>
            <dd><pre>{r.stdout}</pre></dd>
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

/** A returned value with its type, so 10 and '10' look different. */
const TypedValue = ({ v, type }) => (
  <>
    <code>{v}</code>
    {type && <span class="pill">{type}</span>}
  </>
);

function Results({ res, tests }) {
  if (!res) return null;
  const all = res.total > 0 && res.passed === res.total;
  if (all) return null; // the Solved panel says it
  return (
    <section class="results" aria-live="polite">
      <h3>{res.compile_error ? t('test.compileError') : t('test.summary', { passed: res.passed, total: res.total || tests.length })}</h3>
      {res.compile_error ? null : (
        <ol class="tests">
          {res.results.map((r) => (
            <TestRow r={r} test={tests[r.i]} n={r.i + 1} examples={res.examplesOnly} />
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * A code challenge or puzzle. layout 'stack' (challenges, warm-up) or 'problem' (the Problems page: the statement on
 * the left via describe(parts), the code on the right; Run tries the examples only and is not an attempt, Submit runs
 * every test). solvedPanel({total, events}) replaces the result once a problem is solved.
 */
export function CodeChallenge({ ch, data, placement, layout = 'stack', describe = null, solvedPanel = null }) {
  const isProblem = layout === 'problem';
  const locale = getLocale();
  const starter = forLocale(ch.starter, locale) ?? '';
  const files = forLocale(ch.files, locale);
  const tests = useMemo(() => localizeTests(ch.tests, locale), [ch.id, locale]);
  const [typed, setCode] = usePersistentCode(ch.id, starter);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showTypes, setShowTypes] = useState(false);
  const [results, setResults] = useState(null);
  const [resultTests, setResultTests] = useState(null); // the tests `results` is about (the examples, or all)
  const [tags, setTags] = useState([]);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [coachUsed, setCoachUsed] = useState(0); // Coach replies count like hints for mastery
  const [solved, setSolved] = useState(false);
  const [save, events, saveError] = useRecorder(ch, placement);
  const [checked, setChecked] = useState(false); // the warm-up takes the first check
  const [resetKey, setResetKey] = useState(0);
  const con = useConsole();
  const py = usePyStatus();
  const runRef = useRef(null);
  const editorApi = useRef(null);
  const panes = useLayout(isProblem ? 'problem' : 'challenge');
  const goToLine = (n) => editorApi.current?.goToLine(n);
  const puzzle = usePuzzle(ch, locale, { onRun: () => runRef.current?.() });
  const code = puzzle ? puzzle.code : typed;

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
    await runProgram(code, con, setError, showTypes, files);
  });
  // Problems: try the examples (the visible tests) without it counting as an attempt.
  const examples = useMemo(() => tests.filter((x) => x.visible), [tests]);
  const runExamples = guard(async () => {
    con.clear();
    setError(null);
    setTags([]);
    const res = await runner.test(code, examples, { files });
    setResultTests(examples);
    setResults({ ...res, examplesOnly: true });
    const firstError = res.compile_error || res.results.find((r) => r.error && r.error.line)?.error;
    if (firstError) setError(firstError);
    if (res.reason || (!res.compile_error && res.total > 0 && res.passed === res.total)) return;
    // Coach the likely mistake straight away (nothing is recorded: trying the examples is not an attempt).
    const findings = res.compile_error ? [] : await runner.check(code).catch(() => []);
    setTags(classify(res, Array.isArray(findings) ? findings : [], { type: ch.type }));
  });
  runRef.current = isProblem ? runExamples : run;
  const check = guard(async () => {
    if (placement && checked) return;
    con.clear();
    setError(null);
    const res = await runner.test(code, tests, { files });
    setResultTests(tests);
    setResults(res);
    const firstError = res.compile_error || res.results.find((r) => r.error && r.error.line)?.error;
    if (firstError) setError(firstError);
    if (res.reason) return; // stopped by the learner: not an attempt
    setChecked(true);
    const ok = !res.compile_error && res.total > 0 && res.passed === res.total;
    if (ok) {
      setTags([]);
      setSolved(true);
      await save('solved', { hints: hintsUsed + coachUsed, code, passed: res.passed, total: res.total });
    } else {
      const findings = res.compile_error ? [] : await runner.check(code).catch(() => []);
      const found = classify(res, Array.isArray(findings) ? findings : [], { type: ch.type });
      setTags(found);
      await save('wrong', { tags: found, hints: hintsUsed + coachUsed, code, passed: res.passed ?? 0, total: res.total ?? ch.tests.length, error_type: firstError?.type });
    }
    placement?.onDone(ok);
  });
  const reset = () => {
    if (puzzle) puzzle.reset();
    else {
      setCode(starter);
      setResetKey((k) => k + 1);
    }
    setError(null);
    setResults(null);
    setTags([]);
    con.clear();
    if (puzzle ? puzzle.changed : code !== starter) con.note(t(puzzle ? 'edit.resetNotePuzzle' : 'edit.resetNote'));
  };
  const locked = placement && checked;

  if (isProblem) {
    const done = solved && results?.passed === results?.total && !results?.examplesOnly;
    const examplesPass = results?.examplesOnly && !results.compile_error && results.total > 0 && results.passed === results.total;
    const parts = {
      solved: done,
      hints: <Hints hints={ch.hints} used={hintsUsed} onUse={() => setHintsUsed((n) => n + 1)} />,
      chat: (
        <CoachChat
          ch={ch}
          context={() => ({
            code,
            result: results ? summarizeResults(results, resultTests || tests) : error ? { error } : null,
            tags,
            hints_seen: Math.min(hintsUsed, ch.hints.length),
          })}
          onReply={() => setCoachUsed((n) => n + 1)}
        />
      ),
      hintsUsed,
    };
    return (
      <Split layout={panes} cls="problem-split" firstCls="problem-left" secondCls="problem-right" first={describe?.(parts)} second={
        <>
          <HelperFiles files={files} />
          <CodeEditor value={code} onChange={setCode} onRun={runExamples} errorLine={error?.line} label={pick(ch.title)} resetKey={resetKey} apiRef={editorApi} tools={<LayoutTools layout={panes} />} />
          <RunBar busy={busy} onRun={runExamples} runLabel={t('prob.runExamples')} runTitle={t('prob.runExamplesTip')} extra={
            <>
              <button class="check" disabled={busy || py.status !== 'ready'} onClick={check} title={t('prob.submitTip')}>✓ {t('prob.submit')}</button>
              <button disabled={busy} onClick={reset}>
                ↺ {t('btn.reset')}
              </button>
            </>
          } />
          <div class="problem-out">
            {done ? (
              solvedPanel?.({ total: results.total, events })
            ) : (
              <>
                {examplesPass ? <p class="good examples-pass">✓ {t('prob.examplesPass', { n: results.total })}</p> : <Results res={results} tests={resultTests || tests} />}
                <Coach tags={tags} misconceptions={data.misconceptions} />
                <LevelChanges events={events} data={data} />
              </>
            )}
            <SaveWarning error={saveError} />
            {!results && <Console con={con} busy={busy} tools />}
            <ErrorPanel error={error} onLine={goToLine} />
          </div>
        </>
      } />
    );
  }

  // Code challenges put the code and what happened side by side on a wide screen (puzzles need the width).
  const codePart = (
    <>
      <HelperFiles files={files} />
      {puzzle ? (
        <div class={`puzzle ${locked ? 'locked' : ''}`} inert={locked}>{puzzle.view}</div>
      ) : (
        <CodeEditor value={code} onChange={setCode} onRun={run} errorLine={error?.line} label={pick(ch.title)} readOnly={locked} resetKey={resetKey} apiRef={editorApi} tools={<LayoutTools layout={panes} />} />
      )}
      <RunBar busy={busy} onRun={run} showTypes={showTypes} setShowTypes={setShowTypes} extra={
        <>
          <button class="check" disabled={busy || locked || py.status !== 'ready'} onClick={check}>✓ {t('btn.check')}</button>
          {!locked && (
            <button disabled={busy} onClick={reset}>
              ↺ {t('btn.reset')}
            </button>
          )}
        </>
      } />
    </>
  );
  const outPart = (
    <>
      {placement ? (
        <>
          {solved ? <p class="good">✓ {t('test.allPassed', { total: results?.total })}</p> : <Results res={results} tests={tests} />}
          <SaveWarning error={saveError} />
          {!results && <Console con={con} busy={busy} tools />}
          <ErrorPanel error={error} onLine={puzzle ? null : goToLine} />
        </>
      ) : solved && results?.passed === results?.total ? (
        <Solved ch={ch} explain={ch.explain} data={data} events={events}>
          <p>{t('test.allPassed', { total: results.total })}</p>
        </Solved>
      ) : (
        <>
          <Results res={results} tests={tests} />
          <Coach tags={tags} misconceptions={data.misconceptions} />
          <LevelChanges events={events} data={data} />
          <Hints hints={ch.hints} used={hintsUsed} onUse={() => setHintsUsed((n) => n + 1)} />
          <CoachChat
            ch={ch}
            context={() => ({
              code,
              result: results ? summarizeResults(results, tests) : error ? { error } : null,
              tags,
              hints_seen: Math.min(hintsUsed, ch.hints.length),
            })}
            onReply={() => setCoachUsed((n) => n + 1)}
          />
        </>
      )}
      {!placement && (
        <>
          <SaveWarning error={saveError} />
          {!results && <Console con={con} busy={busy} tools />}
          <ErrorPanel error={error} onLine={puzzle ? null : goToLine} />
        </>
      )}
    </>
  );
  if (puzzle) {
    return (
      <div>
        <div class="work-code">{codePart}</div>
        <div class="work-out">{outPart}</div>
      </div>
    );
  }
  return <Split layout={panes} cls="workspace" firstCls="work-code" secondCls="work-out" first={codePart} second={outPart} />;
}

/** The challenge itself, for the challenge page and the warm-up. placement: {onDone(correct)} in the warm-up. */
export function ChallengeBody({ ch, data, placement }) {
  return READ_TYPES.includes(ch.type) ? <ReadChallenge ch={ch} data={data} placement={placement} /> : <CodeChallenge ch={ch} data={data} placement={placement} />;
}

// ------------------------------------------------------------------------------------------ the page

export function Challenge({ id }) {
  const data = useContent();
  if (!data) return <p class="muted">{t('content.loading')}</p>;
  if (data.error) return <p class="bad">{t('content.error')}</p>;
  const ch = data.challenges[id];
  if (!ch) {
    return (
      <p>
        {t('nav.notFound')} <a href="#/">{t('nav.home')}</a>
      </p>
    );
  }
  const kp = data.kps.get(ch.kp);
  return (
    <article class="challenge" data-type={ch.type} data-id={ch.id}>
      <p class="crumbs">
        <a href="#/learn">{t('nav.learn')}</a> › <a href={`#/learn/${kp.unit.id}`}>{pick(kp.unit.title)}</a> › <a href={`#/kp/${kp.id}`}>{pick(kp.title)}</a>
      </p>
      <div class="ch-head">
        <h2 class="page-title">{pick(ch.title)}</h2>
        <span class="pill type">{t(`type.${ch.type}`)}</span>
        <Stars n={ch.difficulty} />
      </div>
      <p class="story">
        <Prose text={pick(ch.story)} />
      </p>
      <ChallengeBody key={ch.id} ch={ch} data={data} />
    </article>
  );
}
