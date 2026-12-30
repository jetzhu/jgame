// Problems: LeetCode-style practice that mixes the skills a learner has. The list (#/problems) has a summary, search,
// filters (difficulty, status, topic, ready to try) and a "pick one for me" button; a problem (#/p/<id>) puts the
// statement, examples, hints, Coach and the approach on the left and the code on the right (stacked on narrow screens).
import { useEffect, useMemo, useState } from 'preact/hooks';
import { t, pick, getLocale } from './i18n.js';
import { useContent } from './content.js';
import { useProgress, levelOf } from './progress.js';
import { LEVELS } from '../engine/mastery.js';
import { localizeTests } from '../content/answers.js';
import { CodeChallenge, LevelChanges, Prose } from './challenge.jsx';
import { nextFor, LevelBadge, Meter } from './home.jsx';

/** Easy (1-2), Medium (3) or Hard (4-5). */
export const difficultyOf = (d) => (d <= 2 ? 'easy' : d === 3 ? 'medium' : 'hard');
const DIFFS = ['easy', 'medium', 'hard'];

function Difficulty({ d }) {
  const k = difficultyOf(d);
  return <span class={`diff ${k}`}>{t(`diff.${k}`)}</span>;
}

/** solved | tried | todo */
const statusOf = (progress, id) => (progress.c[id]?.solved ? 'solved' : progress.c[id] ? 'tried' : 'todo');

function StatusMark({ status }) {
  const mark = { solved: '✓', tried: '•', todo: '' }[status];
  return (
    <span class={`pstatus ${status}`} title={t(`prob.status.${status}`)} aria-label={t(`prob.status.${status}`)}>
      {mark}
    </span>
  );
}

/** Skills the problem uses that the learner hasn't reached Familiar in yet (skill-map skills with practice only). */
export function skillsToLearn(data, progress, ch) {
  const kp = data.kps.get(ch.kp);
  const ids = [...new Set([...(kp?.needs || []), ...(ch.also || [])])];
  return ids
    .map((id) => data.kps.get(id))
    .filter((k) => k && k.unit.track !== 'problems' && k.challenges.length && LEVELS.indexOf(levelOf(progress, k.id)) < LEVELS.indexOf('familiar'));
}

// ------------------------------------------------------------------------------------------ the list

const FILTERS_KEY = 'jcode.problems.filters';
const NO_FILTERS = { q: '', diff: 'all', status: 'all', topic: 'all', ready: false };
function loadFilters() {
  try {
    return { ...NO_FILTERS, ...JSON.parse(sessionStorage.getItem(FILTERS_KEY) || '{}') };
  } catch {
    return { ...NO_FILTERS };
  }
}

export function ProblemsPage() {
  const data = useContent();
  const progress = useProgress();
  const [f, setF] = useState(loadFilters);
  const set = (patch) =>
    setF((old) => {
      const next = { ...old, ...patch };
      try {
        sessionStorage.setItem(FILTERS_KEY, JSON.stringify(next));
      } catch {
        /* private mode */
      }
      return next;
    });
  if (!data) return <p class="muted">{t('content.loading')}</p>;
  if (data.error) return <p class="bad">{t('content.error')}</p>;

  const unit = data.units.find((u) => u.track === 'problems');
  const topics = (unit?.kps || []).filter((k) => k.challenges.length);
  const rows = data.problems.map((id, n) => {
    const ch = data.challenges[id];
    return { id, n: n + 1, ch, kp: data.kps.get(ch.kp), status: statusOf(progress, id), diff: difficultyOf(ch.difficulty), learn: skillsToLearn(data, progress, ch) };
  });
  const q = f.q.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (f.diff === 'all' || r.diff === f.diff) &&
      (f.status === 'all' || r.status === f.status) &&
      (f.topic === 'all' || r.ch.kp === f.topic) &&
      (!f.ready || !r.learn.length) &&
      (!q || [pick(r.ch.title), r.ch.title.en, pick(r.kp.title)].some((s) => s.toLowerCase().includes(q))),
  );
  const filtered = JSON.stringify({ ...f }) !== JSON.stringify(NO_FILTERS);
  const rec = nextFor(data, progress, null, 'problems');
  const solved = rows.filter((r) => r.status === 'solved').length;

  return (
    <div class="problems">
      <div class="problems-head">
        <div>
          <h2 class="page-title">{t('nav.problems')}</h2>
          {unit?.about && <p class="muted">{pick(unit.about)}</p>}
        </div>
        {rec && (
          <a class="button primary" href={`#/p/${rec.id}`} id="pick-problem">
            🎲 {t('prob.pick')}
          </a>
        )}
      </div>

      <section class="prob-stats" aria-label={t('prob.progress')}>
        <div class="stat total">
          <b>
            {solved}
            <span class="muted"> / {rows.length}</span>
          </b>
          <span>{t('prob.solved')}</span>
          <Meter pct={rows.length ? (100 * solved) / rows.length : 0} />
        </div>
        {DIFFS.map((d) => {
          const of = rows.filter((r) => r.diff === d);
          const done = of.filter((r) => r.status === 'solved').length;
          return (
            <button type="button" class={`stat ${d} ${f.diff === d ? 'on' : ''}`} aria-pressed={f.diff === d} onClick={() => set({ diff: f.diff === d ? 'all' : d })}>
              <b>
                {done}
                <span class="muted"> / {of.length}</span>
              </b>
              <span class={`diff ${d}`}>{t(`diff.${d}`)}</span>
            </button>
          );
        })}
      </section>

      <div class="topic-chips" role="group" aria-label={t('prob.topics')}>
        <button type="button" class={`chip ${f.topic === 'all' ? 'on' : ''}`} aria-pressed={f.topic === 'all'} onClick={() => set({ topic: 'all' })}>
          {t('prob.allTopics')} <span class="n">{rows.length}</span>
        </button>
        {topics.map((k) => (
          <button type="button" class={`chip ${f.topic === k.id ? 'on' : ''}`} aria-pressed={f.topic === k.id} onClick={() => set({ topic: f.topic === k.id ? 'all' : k.id })} data-topic={k.id}>
            {pick(k.title)} <span class="n">{k.challenges.length}</span>
          </button>
        ))}
      </div>

      <div class="prob-tools">
        <input type="search" class="prob-search" placeholder={t('prob.search')} aria-label={t('prob.search')} value={f.q} onInput={(e) => set({ q: e.currentTarget.value })} />
        <select aria-label={t('prob.statusLabel')} value={f.status} onChange={(e) => set({ status: e.currentTarget.value })}>
          <option value="all">{t('prob.status.all')}</option>
          {['todo', 'tried', 'solved'].map((s) => (
            <option value={s}>{t(`prob.status.${s}`)}</option>
          ))}
        </select>
        <label class="toggle">
          <input type="checkbox" checked={f.ready} onChange={(e) => set({ ready: e.currentTarget.checked })} />
          {t('prob.readyOnly')}
        </label>
        {filtered && (
          <button type="button" class="ghost small" onClick={() => set(NO_FILTERS)}>
            ✕ {t('prob.clear')}
          </button>
        )}
      </div>

      {shown.length ? (
        <ol class="problem-list" aria-label={t('prob.list', { n: shown.length })}>
          {shown.map((r) => (
            <li data-status={r.status} data-id={r.id}>
              <a href={`#/p/${r.id}`}>
                <StatusMark status={r.status} />
                <span class="pn">{r.n}.</span>
                <span class="pt">{pick(r.ch.title)}</span>
                <span class="ptopic">{pick(r.kp.title)}</span>
                <span class="plearn" title={r.learn.length ? t('prob.learnFirst', { skills: r.learn.map((k) => pick(k.title)).join(', ') }) : t('prob.ready')}>
                  {r.learn.length ? `📘 ${r.learn.length}` : ''}
                  <span class="sr-only">{r.learn.length ? t('prob.newSkills', { n: r.learn.length }) : t('prob.ready')}</span>
                </span>
                <Difficulty d={r.ch.difficulty} />
              </a>
            </li>
          ))}
        </ol>
      ) : (
        <p class="muted empty">{t('prob.none')}</p>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ one problem

/** A JSON test value written the way Python prints it ('text', True, None, [1, 2]). */
export function pyRepr(v) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v.includes("'") && !v.includes('"') ? `"${v}"` : `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(', ')}]`;
  return `{${Object.entries(v)
    .map(([k, x]) => `${pyRepr(k)}: ${pyRepr(x)}`)
    .join(', ')}}`;
}

const callText = (x) => `${x.fn}(${x.args_py != null ? x.args_py.trim().replace(/^\[|\]$/g, '') : (x.args || []).map(pyRepr).join(', ')})`;
const linesText = (s) => (s ? s.replace(/\n$/, '') : '');

function Example({ test, n }) {
  const call = test.kind === 'call';
  return (
    <div class="example">
      <h4>{t('prob.example', { n })}</h4>
      <dl class="io">
        {call ? (
          <>
            <dt>{t('prob.call')}</dt>
            <dd>
              <code>{callText(test)}</code>
            </dd>
          </>
        ) : (
          test.stdin && (
            <>
              <dt>{t('prob.typed')}</dt>
              <dd>
                <pre>{linesText(test.stdin)}</pre>
              </dd>
            </>
          )
        )}
        <dt>{t(test.check ? 'test.rule' : call ? 'prob.returns' : 'prob.prints')}</dt>
        <dd>{test.check ? pick(test.check_text) : call ? <code>{test.expect_py ?? pyRepr(test.expect)}</code> : <pre>{linesText(test.expect_stdout)}</pre>}</dd>
      </dl>
    </div>
  );
}

const TABS = ['description', 'hints', 'coach', 'approach'];

function ProblemSide({ ch, data, progress, parts }) {
  const [tab, setTab] = useState('description');
  useEffect(() => {
    if (parts.solved) setTab('approach'); // solved: show how to think about it
  }, [parts.solved]);
  const locale = getLocale();
  const examples = useMemo(() => localizeTests(ch.tests, locale).filter((x) => x.visible), [ch.id, locale]);
  const kp = data.kps.get(ch.kp);
  const uses = [...new Set(ch.also || [])].map((id) => data.kps.get(id)).filter((k) => k && k.challenges.length);
  const learn = skillsToLearn(data, progress, ch);
  return (
    <>
      <div class="ptabs" role="tablist" aria-label={pick(ch.title)}>
        {TABS.map((k) => (
          <button type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="ptab-panel" class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {t(`prob.tab.${k}`)}
            {k === 'hints' && parts.hintsUsed > 0 && <span class="n">{Math.min(parts.hintsUsed, ch.hints.length)}</span>}
            {k === 'approach' && !parts.solved && <span aria-hidden="true"> 🔒</span>}
          </button>
        ))}
      </div>
      <div class="ptab-panel" id="ptab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'description' && (
          <>
            <h2 class="page-title">{pick(ch.title)}</h2>
            <p class="pmeta">
              <Difficulty d={ch.difficulty} /> <span class="pill">{pick(kp.title)}</span> <span class="pill type">{t(`type.${ch.type}`)}</span>
            </p>
            <p class="story">
              <Prose text={pick(ch.story)} />
            </p>
            {examples.map((x, i) => (
              <Example test={x} n={i + 1} />
            ))}
            <p class="muted hidden-note">{t('prob.hiddenNote', { n: ch.tests.length - examples.length })}</p>
            {uses.length > 0 && (
              <div class="uses">
                <h4>{t('prob.uses')}</h4>
                <ul>
                  {uses.map((k) => (
                    <li>
                      <a href={`#/kp/${k.id}`}>{pick(k.title)}</a> <LevelBadge level={levelOf(progress, k.id)} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {learn.length > 0 && <p class="notice warn">📘 {t('prob.learnFirst', { skills: learn.map((k) => pick(k.title)).join(', ') })}</p>}
          </>
        )}
        {tab === 'hints' && parts.hints}
        {tab === 'coach' && parts.chat}
        {tab === 'approach' &&
          (parts.solved ? (
            <section class="approach">
              <h3>💡 {t('prob.approachTitle')}</h3>
              <p>
                <Prose text={pick(ch.explain)} />
              </p>
            </section>
          ) : (
            <p class="muted">🔒 {t('prob.approachLocked')}</p>
          ))}
      </div>
    </>
  );
}

export function ProblemPage({ id }) {
  const data = useContent();
  const progress = useProgress();
  if (!data) return <p class="muted">{t('content.loading')}</p>;
  if (data.error) return <p class="bad">{t('content.error')}</p>;
  const ch = data.challenges[id];
  const i = data.problems.indexOf(id);
  if (!ch || i < 0) {
    return (
      <p>
        {t('nav.notFound')} <a href="#/problems">{t('nav.problems')}</a>
      </p>
    );
  }
  const prev = data.problems[i - 1];
  const next = data.problems[i + 1];
  const solvedPanel = ({ total, events }) => {
    const rec = nextFor(data, progress, id, 'problems');
    return (
      <section class="solved" aria-live="polite">
        <h3>🎉 {t('prob.accepted')}</h3>
        <p>{t('test.allPassed', { total })}</p>
        <LevelChanges events={events} data={data} />
        <p class="muted">{t('prob.seeApproach')}</p>
        <div class="row">
          {rec && (
            <a class="button primary" href={`#/p/${rec.id}`} id="next">
              {t('prob.next')} →
            </a>
          )}
          <a class="button" href="#/problems">
            {t('prob.backToList')}
          </a>
        </div>
      </section>
    );
  };
  return (
    <article class="problem-page challenge" data-id={ch.id} data-type={ch.type}>
      <div class="problem-bar">
        <a href="#/problems" class="to-list">
          ☰ {t('nav.problems')}
        </a>
        <span class="pos">{t('prob.position', { n: i + 1, total: data.problems.length })}</span>
        <span class="arrows">
          {prev ? (
            <a class="button small" href={`#/p/${prev}`} aria-label={t('prob.prev')} title={pick(data.challenges[prev].title)}>
              ‹
            </a>
          ) : (
            <span class="button small disabled" aria-hidden="true">‹</span>
          )}
          {next ? (
            <a class="button small" href={`#/p/${next}`} aria-label={t('prob.nextInList')} title={pick(data.challenges[next].title)}>
              ›
            </a>
          ) : (
            <span class="button small disabled" aria-hidden="true">›</span>
          )}
        </span>
      </div>
      <CodeChallenge key={ch.id} ch={ch} data={data} layout="problem" describe={(parts) => <ProblemSide ch={ch} data={data} progress={progress} parts={parts} />} solvedPanel={solvedPanel} />
    </article>
  );
}
