// The warm-up quests (placement check): a few quick questions, chosen adaptively by src/engine/placement.js, that
// find where a kid should start. Answers are saved as attempts on the way; the findings become a seed at the end.
import { useState } from 'preact/hooks';
import { t, pick } from './i18n.js';
import { useContent } from './content.js';
import { getProgress, record, savePlacement } from './progress.js';
import { ChallengeBody, Prose } from './challenge.jsx';
import { planPlacement } from '../engine/placement.js';

export function Warmup() {
  const data = useContent();
  const [phase, setPhase] = useState('intro'); // intro | quest | saving | done
  const [answers, setAnswers] = useState([]);
  const [current, setCurrent] = useState(null); // {kp, challenge_id, unit}
  const [answered, setAnswered] = useState(null); // null, or true/false for the current question
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  if (!data) return <p class="muted">{t('content.loading')}</p>;
  if (data.error) return <p class="bad">{t('content.error')}</p>;

  const finish = async (all) => {
    const plan = planPlacement(data, all, getProgress().c, { stop: true });
    setPhase('saving');
    try {
      await savePlacement(plan.seeds);
      setResult(plan);
      setPhase('done');
    } catch {
      setError('save');
      setPhase('quest');
    }
  };
  const advance = (all) => {
    setAnswers(all);
    setAnswered(null);
    const plan = planPlacement(data, all, getProgress().c);
    if (plan.next) {
      setCurrent(plan.next);
      setPhase('quest');
    } else finish(all);
  };
  const next = () => advance([...answers, { ...current, correct: answered }]);
  const notLearned = async () => {
    try {
      await record(current.challenge_id, 'wrong', { source: 'placement', hints: 0 });
    } catch {
      /* a failed save still moves on: the warm-up result is saved at the end */
    }
    advance([...answers, { ...current, correct: false }]);
  };

  if (phase === 'intro') {
    return (
      <article class="warmup card">
        <h2 class="page-title">🧭 {t('warmup.title')}</h2>
        <p>{t('warmup.intro')}</p>
        <ul class="warmup-points">
          <li>{t('warmup.point1')}</li>
          <li>{t('warmup.point2')}</li>
          <li>{t('warmup.point3')}</li>
        </ul>
        <div class="row">
          <button class="primary" id="warmup-start" onClick={() => advance([])}>
            {t('warmup.start')} →
          </button>
          <a class="button" href="#/">
            {t('warmup.later')}
          </a>
        </div>
      </article>
    );
  }

  if (phase === 'done' || phase === 'saving') return <WarmupDone data={data} result={result} saving={phase === 'saving'} />;

  const ch = data.challenges[current.challenge_id];
  const plan = planPlacement(data, answers, getProgress().c);
  const n = answers.length + 1;
  const unit = data.units.find((u) => u.id === current.unit);
  return (
    <article class="warmup quest challenge" data-type={ch.type} data-id={ch.id}>
      <div class="warmup-head">
        <span class="pill">{t('warmup.quest', { n, total: Math.max(n, plan.estimate) })}</span>
        <span class="muted">{pick(unit?.title)}</span>
        <button class="ghost small" id="warmup-finish" onClick={() => finish(answered === null ? answers : [...answers, { ...current, correct: answered }])}>
          {t('warmup.finishNow')}
        </button>
      </div>
      <div class="meter" aria-hidden="true">
        <span style={`width:${Math.round((100 * (n - 1)) / Math.max(n, plan.estimate))}%`} />
      </div>
      <h2 class="page-title">{pick(ch.title)}</h2>
      <p class="story">
        <Prose text={pick(ch.story)} />
      </p>
      <ChallengeBody key={ch.id} ch={ch} data={data} placement={{ onDone: (ok) => setAnswered(ok) }} />
      {error && <p class="notice warn">{t('save.failed')}</p>}
      <div class="warmup-foot" aria-live="polite">
        {answered === null ? (
          <button class="ghost" id="warmup-skip" onClick={notLearned}>
            {t('warmup.notLearned')}
          </button>
        ) : (
          <>
            <p class={answered ? 'good' : 'muted'}>{answered ? `✓ ${t('warmup.right')}` : t('warmup.wrong')}</p>
            <button class="primary" id="warmup-next" onClick={next}>
              {t('warmup.next')} →
            </button>
          </>
        )}
      </div>
    </article>
  );
}

function WarmupDone({ data, result, saving }) {
  if (saving || !result) return <p class="muted">{t('warmup.saving')}</p>;
  const kpTitle = (id) => pick(data.kps.get(id)?.title) || id;
  const missed = [...new Set([...result.notYet])].filter((id) => data.kps.get(id)?.challenges.length).slice(0, 8);
  return (
    <article class="warmup card" id="warmup-done">
      <h2 class="page-title">🎉 {t('warmup.doneTitle')}</h2>
      <p>{t('warmup.doneBody', { known: result.known.length })}</p>
      <ul class="warmup-units">
        {result.units.map((u) => (
          <li class={`unit-${u.status}`}>
            <span class="mark">{{ known: '✓', partial: '◐', unknown: '○', skipped: '–' }[u.status]}</span>
            <b>{pick(u.title)}</b> <span class="muted">{t(`warmup.status.${u.status}`)}</span>
          </li>
        ))}
      </ul>
      {missed.length > 0 && (
        <>
          <p>{t('warmup.practiceThese')}</p>
          <ul class="tags">
            {missed.map((id) => (
              <li>
                <a href={`#/kp/${id}`}>{kpTitle(id)}</a>
              </li>
            ))}
          </ul>
        </>
      )}
      <a class="button primary" href="#/" id="warmup-go">
        {t('warmup.go')} →
      </a>
    </article>
  );
}

/** On the home page: offer the warm-up to a kid who has not done it and has barely started. */
export function WarmupOffer({ progress }) {
  const tries = Object.values(progress.c).reduce((n, s) => n + (s.tries || 0), 0);
  if (progress.placement_at || tries >= 15) return null;
  return (
    <section class="card warmup-offer">
      <div>
        <h2>🧭 {t('warmup.offerTitle')}</h2>
        <p>{t('warmup.offerBody')}</p>
      </div>
      <a class="button primary" href="#/warmup" id="warmup-offer">
        {t('warmup.offerBtn')} →
      </a>
    </section>
  );
}
