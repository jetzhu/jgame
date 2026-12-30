// Home (today: greeting, warm-up, "up next", reviews, a tile per section), the skill map pieces the Learn page and
// the parent pages share, and a skill (KP) page listing its challenges.
import { useState } from 'preact/hooks';
import { t, pick } from './i18n.js';
import { useContent } from './content.js';
import { useProgress, levelOf, localAttempts, importLocal, clearLocal } from './progress.js';
import { useSession } from './session.js';
import { recommend } from '../engine/recommend.js';
import { masteryPercent, LEVELS, reviewsDue, WRITE_TYPES } from '../engine/mastery.js';
import { WarmupOffer } from './placement.jsx';

export function LevelBadge({ level }) {
  return <span class={`level ${level}`}>{t(`level.${level}`)}</span>;
}

/** "Khan Academy: Unit 4 › Function design patterns" as a link (opens Khan in a new tab). */
export function KhanLink({ khan }) {
  if (!khan) return null;
  const where = khan.title ? t('khan.page', { unit: khan.unit, title: khan.title }) : t('khan.unit', { unit: khan.unit, title: khan.unit_title });
  return (
    <a class="khan" href={khan.url} target="_blank" rel="noopener noreferrer">
      {t('khan.label')} {where} ↗
    </a>
  );
}

/** The next challenge and why, from the shared recommender. track: 'learn' (the skill path) or 'problems'. */
export function nextFor(data, progress, after = null, track = 'learn') {
  return recommend({ content: data, states: progress.states, c: progress.c, history: progress.history, after, track });
}

/** Units on the skill map: the learn track, with practice. */
export const learnUnits = (data) => data.units.filter((u) => u.track !== 'problems');

/** The unit the learner is working in: the next recommended challenge's, else the first not yet mastered. */
export function currentUnit(data, progress) {
  const rec = nextFor(data, progress);
  if (rec) return data.kps.get(rec.kp)?.unit;
  return learnUnits(data).find((u) => u.kps.some((k) => k.challenges.length)) || null;
}

/** Why this challenge is next, in words. */
export function reasonText(rec, data) {
  if (!rec) return '';
  const kp = data.kps.get(rec.kp);
  return t(`why.${rec.reason}`, { skill: pick(kp?.title) });
}

/** One dot per challenge: solved first try, solved, tried, or not yet. */
export function Dots({ ids, data, progress }) {
  return (
    <span class="dots">
      {ids.map((id) => {
        const p = progress.c[id];
        const cls = p?.solved ? (p.first ? 'first' : 'solved') : p ? 'tried' : '';
        return <a class={`dot ${cls}`} href={`#/c/${id}`} title={pick(data.challenges[id].title)} aria-label={pick(data.challenges[id].title)} />;
      })}
    </span>
  );
}

export const practicedKps = (u) => u.kps.filter((k) => k.challenges.length).map((k) => k.id);

export function Home({ checks }) {
  const data = useContent();
  const progress = useProgress();
  const session = useSession();
  const kidOrGuest = !session.user || session.user.role === 'learner';
  return (
    <>
      {session.user?.role === 'learner' ? (
        <p class="lead hello">{t('home.hello', { name: session.user.name, avatar: session.user.avatar || '' })}</p>
      ) : (
        <p class="lead">{t('app.tagline')}</p>
      )}
      {session.user && session.user.role !== 'learner' && (
        <section class="card">
          <h2>{t('home.parentTitle')}</h2>
          <p>{t('home.parentBody')}</p>
          <a class="button primary" href="#/family">
            {t('nav.family')} →
          </a>
        </section>
      )}
      {session.user?.role === 'learner' && <ImportOffer name={session.user.name} />}
      {!data ? (
        <p class="muted">{t('content.loading')}</p>
      ) : data.error ? (
        <p class="bad">{t('content.error')}</p>
      ) : (
        <>
          {kidOrGuest && <WarmupOffer progress={progress} />}
          <Continue data={data} progress={progress} />
          {kidOrGuest && <Reviews data={data} progress={progress} />}
          <SectionTiles data={data} progress={progress} />
          {!session.user && !session.offline && session.loaded && <p class="muted guest-note">{t('home.guestNote')}</p>}
        </>
      )}
      <details class="card syscheck">
        <summary>{t('check.title')}</summary>
        {checks}
      </details>
    </>
  );
}

/** One tile per section, each with where the learner is in it. */
function SectionTiles({ data, progress }) {
  const units = learnUnits(data).filter((u) => u.kps.some((k) => k.challenges.length));
  const all = units.flatMap(practicedKps);
  const unit = currentUnit(data, progress);
  const unitPct = unit ? masteryPercent(practicedKps(unit), progress.states) : 0;
  const solvedProblems = data.problems.filter((id) => progress.c[id]?.solved).length;
  const rec = data.problems.length ? nextFor(data, progress, null, 'problems') : null;
  const prob = rec && data.challenges[rec.id];
  return (
    <section class="section-tiles" aria-label={t('nav.sections')}>
      <a class="section-tile" href={unit ? `#/learn/${unit.id}` : '#/learn'} data-section="learn">
        <span class="st-icon" aria-hidden="true">🗺️</span>
        <b>{t('nav.learn')}</b>
        <span class="st-line">{t('tile.learn', { pct: masteryPercent(all, progress.states) })}</span>
        {unit && (
          <span class="st-sub">
            {pick(unit.title)} <Meter pct={unitPct} />
          </span>
        )}
      </a>
      <a class="section-tile" href="#/problems" data-section="problems">
        <span class="st-icon" aria-hidden="true">🧩</span>
        <b>{t('nav.problems')}</b>
        <span class="st-line">{t('tile.problems', { solved: solvedProblems, total: data.problems.length })}</span>
        {prob && (
          <span class="st-sub">
            {t('tile.tryProblem')} <i>{pick(prob.title)}</i>
          </span>
        )}
      </a>
      <a class="section-tile" href="#/play" data-section="play">
        <span class="st-icon" aria-hidden="true">🧪</span>
        <b>{t('nav.play')}</b>
        <span class="st-line">{t('tile.play')}</span>
      </a>
    </section>
  );
}

/** A thin progress bar (decorative: the number is always written next to it). */
export function Meter({ pct }) {
  return (
    <span class="meter" aria-hidden="true">
      <span style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

/** A kid just signed in on a browser that has guest progress: add it to their account? */
function ImportOffer({ name }) {
  const [n, setN] = useState(() => localAttempts().length);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  if (done !== null) return <p class="notice ok">{t('import.done', { n: done })}</p>;
  if (!n) return null;
  return (
    <section class="card notice">
      <p>{t('import.ask', { n, name })}</p>
      <div class="row">
        <button
          class="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setDone(await importLocal());
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('import.yes')}
        </button>
        <button
          disabled={busy}
          onClick={() => {
            clearLocal();
            setN(0);
          }}
        >
          {t('import.no')}
        </button>
      </div>
    </section>
  );
}

function Continue({ data, progress }) {
  const started = Object.keys(progress.c).length > 0;
  const rec = nextFor(data, progress);
  const solved = data.order.filter((id) => progress.c[id]?.solved).length;
  if (!rec) {
    return (
      <section class="card continue">
        <h2>{t('home.allDone')}</h2>
      </section>
    );
  }
  const ch = data.challenges[rec.id];
  return (
    <section class="card continue">
      <div>
        <h2>{started ? t('home.continue') : t('home.start')}</h2>
        <p>
          <b>{pick(ch.title)}</b> · <span class="why">{reasonText(rec, data)}</span>
        </p>
        {started && <p class="muted">{t('home.solvedCount', { solved, total: data.order.length })}</p>}
      </div>
      <a class="button primary big" href={`#/c/${rec.id}`} id="continue">
        {started ? t('home.continueBtn') : t('home.startBtn')} →
      </a>
    </section>
  );
}

/** The challenge for reviewing a KP: one not solved yet (code first), else a code challenge solved before. */
export function reviewChallenge(data, progress, kp) {
  const ids = data.kps.get(kp)?.challenges || [];
  const score = (id) => (progress.c[id]?.solved ? 2 : 0) + (WRITE_TYPES.includes(data.challenges[id].type) ? 0 : 1) + (progress.c[id]?.revealed ? 0.5 : 0);
  return [...ids].sort((a, b) => score(a) - score(b))[0];
}

/** Skills that are due: a Mastered skill's spaced review, or a Proficient skill's mastery check. */
function Reviews({ data, progress }) {
  const due = reviewsDue(progress.states).filter((r) => data.kps.get(r.kp)?.challenges.length);
  if (!due.length) return null;
  return (
    <section class="card reviews" id="reviews">
      <h2>🔁 {t('review.title', { n: due.length })}</h2>
      <p class="muted">{t('review.body')}</p>
      <ul>
        {due.slice(0, 6).map((r) => (
          <li>
            <span>
              <b>{pick(data.kps.get(r.kp).title)}</b> <span class="muted">{t(`review.kind.${r.kind}`)}</span>
            </span>
            <a class="button" href={`#/c/${reviewChallenge(data, progress, r.kp)}`}>
              {t('review.go')} →
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One unit's skills with levels. `readOnly` (a parent viewing a child) links nowhere. */
export function UnitCard({ u, data, progress, readOnly = false, due = new Set() }) {
  return (
    <div class="unit card" data-unit={u.id}>
      <h3>
        {pick(u.title)} <span class="mastery">{t('map.mastery', { pct: masteryPercent(practicedKps(u), progress.states) })}</span>
      </h3>
      {u.about && <p class="muted">{pick(u.about)}</p>}
      <KhanLink khan={u.khan} />
      <ul class="kps">
        {u.kps.map((k) =>
          k.challenges.length ? (
            <li class="kp" data-kp={k.id}>
              {readOnly ? <span class="kp-title">{pick(k.title)}</span> : <a href={`#/kp/${k.id}`} class="kp-title">{pick(k.title)}</a>}
              <LevelBadge level={levelOf(progress, k.id)} />
              {due.has(k.id) && <span class="due-mark" title={t('review.dueMark')}>🔁</span>}
              {readOnly ? <Bar p={progress.states[k.id]?.p} /> : <Dots ids={k.challenges} data={data} progress={progress} />}
            </li>
          ) : (
            <li class="kp soon">
              <span class="kp-title">{pick(k.title)}</span>
              <span class="muted">{t('map.soon')}</span>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

/** The whole map of units and skills with levels (parents see this on a child's page). */
export function SkillMap({ data, progress, readOnly = false, title = null }) {
  const practiced = learnUnits(data).filter((u) => u.kps.some((k) => k.challenges.length));
  const later = learnUnits(data).filter((u) => !u.kps.some((k) => k.challenges.length));
  const all = practiced.flatMap(practicedKps);
  const due = new Set(reviewsDue(progress.states).map((r) => r.kp));
  return (
    <section class="skillmap">
      <h2>
        {title || t('map.title')} <span class="mastery">{t('map.mastery', { pct: masteryPercent(all, progress.states) })}</span>
      </h2>
      <p class="legend muted">
        {LEVELS.map((l) => (
          <LevelBadge level={l} />
        ))}
      </p>
      {practiced.map((u) => (
        <UnitCard u={u} data={data} progress={progress} readOnly={readOnly} due={due} />
      ))}
      {later.length > 0 && (
        <div class="unit card later">
          <h3>{t('map.later')}</h3>
          <p class="muted">{later.map((u) => pick(u.title)).join(' · ')}</p>
        </div>
      )}
    </section>
  );
}

/** How sure the model is that the skill is known (for parents). */
function Bar({ p }) {
  if (p == null) return <span class="bar empty" />;
  return (
    <span class="bar" title={t('family.pKnown', { pct: Math.round(p * 100) })}>
      <span style={{ width: `${Math.round(p * 100)}%` }} />
    </span>
  );
}

export function KpPage({ id }) {
  const data = useContent();
  const progress = useProgress();
  if (!data) return <p class="muted">{t('content.loading')}</p>;
  if (data.error) return <p class="bad">{t('content.error')}</p>;
  const kp = data.kps.get(id);
  if (!kp) return <p>{t('nav.notFound')}</p>;
  const needs = kp.needs.map((n) => data.kps.get(n)).filter(Boolean);
  const misc = Object.entries(progress.states[id]?.misc || {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <p class="crumbs">
        <a href="#/learn">{t('nav.learn')}</a> › <a href={`#/learn/${kp.unit.id}`}>{pick(kp.unit.title)}</a>
      </p>
      <div class="ch-head">
        <h2 class="page-title">{pick(kp.title)}</h2>
        <LevelBadge level={levelOf(progress, id)} />
      </div>
      {kp.about && <p class="story">{pick(kp.about)}</p>}
      <KhanLink khan={kp.khan} />
      {needs.length > 0 && (
        <p class="muted">
          {t('kp.needs')}{' '}
          {needs.map((n, i) => (
            <>
              {i > 0 && ', '}
              {n.challenges.length ? <a href={`#/kp/${n.id}`}>{pick(n.title)}</a> : pick(n.title)}
            </>
          ))}
        </p>
      )}
      {misc.length > 0 && (
        <aside class="coach">
          <div class="coach-head">🧭 {t('kp.watchOut')}</div>
          {misc.slice(0, 2).map(([tag]) => data.misconceptions[tag] && <p>{pick(data.misconceptions[tag].coach)}</p>)}
        </aside>
      )}
      {kp.challenges.length === 0 ? (
        <p>{t('map.soon')}</p>
      ) : (
        <ol class="ch-list">
          {kp.challenges.map((cid) => {
            const c = data.challenges[cid];
            const p = progress.c[cid];
            return (
              <li class={p?.solved ? 'solved' : p ? 'tried' : ''}>
                <a href={`#/c/${cid}`}>
                  <span class="mark">{p?.solved ? '✓' : p ? '•' : '○'}</span>
                  <b>{pick(c.title)}</b>
                  <span class="pill type">{t(`type.${c.type}`)}</span>
                  <span class="stars">{'★'.repeat(c.difficulty)}</span>
                </a>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
