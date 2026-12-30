// Learn: the skill map one unit at a time. A list of units on the left (a row of chips on narrow screens), the chosen
// unit's skills on the right. #/learn opens the unit the learner is working in; #/learn/<unit id> opens that one.
import { t, pick } from './i18n.js';
import { useContent } from './content.js';
import { useProgress } from './progress.js';
import { useSession } from './session.js';
import { masteryPercent, LEVELS, reviewsDue } from '../engine/mastery.js';
import { UnitCard, LevelBadge, Meter, learnUnits, practicedKps, currentUnit, nextFor, reasonText } from './home.jsx';
import { WarmupOffer } from './placement.jsx';

export function LearnPage({ unit: unitId }) {
  const data = useContent();
  const progress = useProgress();
  const session = useSession();
  if (!data) return <p class="muted">{t('content.loading')}</p>;
  if (data.error) return <p class="bad">{t('content.error')}</p>;

  const units = learnUnits(data).filter((u) => u.kps.some((k) => k.challenges.length));
  const later = learnUnits(data).filter((u) => !u.kps.some((k) => k.challenges.length));
  const here = currentUnit(data, progress);
  const unit = units.find((u) => u.id === unitId) || here || units[0];
  if (!unit) return <p class="muted">{t('map.soon')}</p>;
  const i = units.indexOf(unit);
  const due = new Set(reviewsDue(progress.states).map((r) => r.kp));
  const all = units.flatMap(practicedKps);
  const rec = nextFor(data, progress);
  const recHere = rec && data.kps.get(rec.kp)?.unit.id === unit.id ? rec : null;

  return (
    <div class="learn">
      <aside class="unit-nav" aria-label={t('learn.units')}>
        <div class="unit-nav-head">
          <h2>{t('map.title')}</h2>
          <span class="mastery">{t('map.mastery', { pct: masteryPercent(all, progress.states) })}</span>
        </div>
        <ol class="unit-list">
          {units.map((u, n) => {
            const pct = masteryPercent(practicedKps(u), progress.states);
            return (
              <li>
                <a href={`#/learn/${u.id}`} class={u.id === unit.id ? 'active' : ''} aria-current={u.id === unit.id ? 'page' : undefined} data-unit={u.id}>
                  <span class="un">{n + 1}</span>
                  <span class="ut">
                    {pick(u.title)}
                    {here?.id === u.id && <span class="here">{t('learn.here')}</span>}
                  </span>
                  <span class="up">
                    {pct}% <Meter pct={pct} />
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
        {later.length > 0 && (
          <p class="muted later-note">
            {t('map.later')}: {later.map((u) => pick(u.title)).join(' · ')}
          </p>
        )}
      </aside>

      <section class="unit-main">
        {(!session.user || session.user.role === 'learner') && <WarmupOffer progress={progress} />}
        <p class="legend muted">
          {LEVELS.map((l) => (
            <LevelBadge level={l} />
          ))}
        </p>
        {recHere && (
          <p class="unit-next">
            <a class="button primary" href={`#/c/${recHere.id}`}>
              {t('home.continueBtn')} →
            </a>{' '}
            <b>{pick(data.challenges[recHere.id].title)}</b> · <span class="why">{reasonText(recHere, data)}</span>
          </p>
        )}
        <UnitCard u={unit} data={data} progress={progress} due={due} />
        <nav class="unit-pager">
          {i > 0 ? <a href={`#/learn/${units[i - 1].id}`}>← {pick(units[i - 1].title)}</a> : <span />}
          {i < units.length - 1 ? <a href={`#/learn/${units[i + 1].id}`}>{pick(units[i + 1].title)} →</a> : <span />}
        </nav>
      </section>
    </div>
  );
}
