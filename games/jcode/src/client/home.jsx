// Home (continue button + skill map) and a skill (KP) page listing its challenges.
import { t, pick } from './i18n.js';
import { useContent } from './content.js';
import { useProgress, kpLevel, nextChallenge } from './progress.js';

const LEVELS = ['new', 'attempted', 'familiar', 'proficient', 'mastered'];

function LevelBadge({ level }) {
  return <span class={`level ${level}`}>{t(`level.${level}`)}</span>;
}

/** One dot per challenge: solved, tried, or not yet. */
function Dots({ ids, data, progress }) {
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

function Legend() {
  return (
    <p class="legend muted">
      {LEVELS.map((l) => (
        <LevelBadge level={l} />
      ))}
    </p>
  );
}

export function Home({ checks }) {
  const data = useContent();
  const progress = useProgress();
  return (
    <>
      <p class="lead">{t('app.tagline')}</p>
      {!data ? (
        <p class="muted">{t('content.loading')}</p>
      ) : data.error ? (
        <p class="bad">{t('content.error')}</p>
      ) : (
        <>
          <Continue data={data} progress={progress} />
          <SkillMap data={data} progress={progress} />
        </>
      )}
      <section class="card">
        <h2>{t('play.title')}</h2>
        <p>{t('home.try.play')}</p>
        <a class="button" href="#/play">
          {t('home.openPlayground')} →
        </a>
      </section>
      <details class="card">
        <summary>{t('check.title')}</summary>
        {checks}
      </details>
    </>
  );
}

function Continue({ data, progress }) {
  const started = Object.keys(progress.c).length > 0;
  const next = nextChallenge(data.order, progress);
  const solved = data.order.filter((id) => progress.c[id]?.solved).length;
  if (!next) {
    return (
      <section class="card continue">
        <h2>{t('home.allDone')}</h2>
      </section>
    );
  }
  const ch = data.challenges[next];
  const kp = data.kps.get(ch.kp);
  return (
    <section class="card continue">
      <div>
        <h2>{started ? t('home.continue') : t('home.start')}</h2>
        <p>
          <b>{pick(ch.title)}</b> · {pick(kp.title)}
        </p>
        {started && <p class="muted">{t('home.solvedCount', { solved, total: data.order.length })}</p>}
      </div>
      <a class="button primary big" href={`#/c/${next}`} id="continue">
        {started ? t('home.continueBtn') : t('home.startBtn')} →
      </a>
    </section>
  );
}

function SkillMap({ data, progress }) {
  const practiced = data.units.filter((u) => u.kps.some((k) => k.challenges.length));
  const later = data.units.filter((u) => !u.kps.some((k) => k.challenges.length));
  return (
    <section class="skillmap">
      <h2>{t('map.title')}</h2>
      <Legend />
      {practiced.map((u) => (
        <div class="unit card">
          <h3>{pick(u.title)}</h3>
          {u.about && <p class="muted">{pick(u.about)}</p>}
          {u.khan && <p class="khan">{t('map.khan', { where: pick(u.khan) })}</p>}
          <ul class="kps">
            {u.kps.map((k) =>
              k.challenges.length ? (
                <li class="kp">
                  <a href={`#/kp/${k.id}`} class="kp-title">
                    {pick(k.title)}
                  </a>
                  <LevelBadge level={kpLevel(k.challenges, progress)} />
                  <Dots ids={k.challenges} data={data} progress={progress} />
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

export function KpPage({ id }) {
  const data = useContent();
  const progress = useProgress();
  if (!data) return <p class="muted">{t('content.loading')}</p>;
  if (data.error) return <p class="bad">{t('content.error')}</p>;
  const kp = data.kps.get(id);
  if (!kp) return <p>{t('nav.notFound')}</p>;
  const needs = kp.needs.map((n) => data.kps.get(n)).filter(Boolean);
  return (
    <>
      <p class="crumbs">
        <a href="#/">{t('nav.home')}</a> › {pick(kp.unit.title)}
      </p>
      <div class="ch-head">
        <h2 class="page-title">{pick(kp.title)}</h2>
        <LevelBadge level={kpLevel(kp.challenges, progress)} />
      </div>
      {kp.about && <p class="story">{pick(kp.about)}</p>}
      {kp.khan && <p class="khan">{t('map.khan', { where: pick(kp.khan) })}</p>}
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
