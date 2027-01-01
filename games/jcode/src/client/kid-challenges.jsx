// For parents, on a child's page: how many challenges the child has completed (skill challenges and Problems), by
// unit, and each challenge tried with what the site told them: every try's result and mix-ups, their code, the
// explanation shown after solving, and the Coach conversation about it.
import { useState } from 'preact/hooks';
import { t, pick } from './i18n.js';
import { api } from './session.js';
import { RichText } from './coach.jsx';
import { stateOf, countsOf } from './challenge-counts.js';

const PAGE = 25;

const ICON = { solved: '✓', trying: '…', shown: '👀' };
const stars = (d) => '★'.repeat(Math.max(1, Math.min(4, d || 1)));

export function ChallengesCard({ learner, data, progress, challenges = [] }) {
  const c = progress.c || {};
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const skills = countsOf(data.order, c);
  const problems = countsOf(data.problems, c);
  const units = data.units
    .map((u) => {
      const ids = u.kps.flatMap((k) => k.challenges);
      return { u, ...countsOf(ids, c) };
    })
    .filter((r) => r.total && (r.solved || r.trying || r.shown));
  const rows = challenges.filter((r) => data.challenges[r.challenge_id]).map((r) => ({ ...r, state: stateOf(c[r.challenge_id]) || 'trying', s: c[r.challenge_id] || {} }));
  const visible = rows.filter((r) => filter === 'all' || r.state === filter);
  const count = (f) => (f === 'all' ? rows.length : rows.filter((r) => r.state === f).length);

  return (
    <section class="card" id="challenges">
      <h3>🧩 {t('kc.title')}</h3>
      <div class="tiles">
        <div class="tile">
          <div class="value">{skills.solved + problems.solved}</div>
          <div class="label">{t('kc.solved')}</div>
          <div class="muted small">{t('kc.solvedSplit', { skills: skills.solved, skillsTotal: skills.total, problems: problems.solved, problemsTotal: problems.total })}</div>
        </div>
        <div class="tile">
          <div class="value">{skills.first + problems.first}</div>
          <div class="label">{t('kc.firstTry')}</div>
        </div>
        <div class="tile">
          <div class="value">{skills.trying + problems.trying}</div>
          <div class="label">{t('kc.trying')}</div>
        </div>
        <div class="tile">
          <div class="value">{skills.shown + problems.shown}</div>
          <div class="label">{t('kc.shown')}</div>
        </div>
      </div>
      {units.length > 0 && (
        <ul class="unit-progress kc-units">
          {units.map(({ u, total, solved, trying, shown: sh }) => (
            <li>
              <span class="name">{pick(u.title)}</span>
              <span class="meter" role="img" aria-label={t('kc.unitLine', { solved, total })}>
                <span style={`width:${Math.round((100 * solved) / total)}%`} />
              </span>
              <span class="muted small">
                {t('kc.unitLine', { solved, total })}
                {trying ? ` · ${t('kc.unitTrying', { n: trying })}` : ''}
                {sh ? ` · ${t('kc.unitShown', { n: sh })}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {rows.length ? (
        <>
          <p class="kc-filters" role="group" aria-label={t('kc.filter')}>
            {['all', 'solved', 'trying', 'shown'].map((f) => (
              <button type="button" class={`chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => (setFilter(f), setShown(PAGE))}>
                {t(`kc.f.${f}`)} <span class="muted">{count(f)}</span>
              </button>
            ))}
          </p>
          <ul class="kc-list">
            {visible.slice(0, shown).map((r) => (
              <ChallengeRow key={r.challenge_id} learnerId={learner.id} data={data} r={r} />
            ))}
          </ul>
          {visible.length > shown && (
            <button type="button" class="ghost small" onClick={() => setShown(shown + PAGE)}>
              {t('kc.more', { n: visible.length - shown })}
            </button>
          )}
        </>
      ) : (
        <p class="muted">{t('family.nothingYet')}</p>
      )}
    </section>
  );
}

/** One challenge: a summary line; opened, every try and the Coach conversation (loaded then). */
function ChallengeRow({ learnerId, data, r }) {
  const ch = data.challenges[r.challenge_id];
  const unit = data.kps.get(data.kpOf.get(r.challenge_id))?.unit;
  const [detail, setDetail] = useState(null);
  const load = async (e) => {
    if (!e.currentTarget.open || detail) return;
    setDetail({ loading: true });
    try {
      setDetail(await api('GET', `learners/${learnerId}/challenges/${encodeURIComponent(r.challenge_id)}`));
    } catch {
      setDetail({ error: true });
    }
  };
  return (
    <li class={`kc-row kc-${r.state}`} data-challenge={r.challenge_id}>
      <details onToggle={load}>
        <summary>
          <span class="mark" title={t(`kc.f.${r.state}`)}>
            {ICON[r.state]}
          </span>{' '}
          <b>{pick(ch.title)}</b> <span class="muted small">
            {unit ? pick(unit.title) : ''} · {stars(ch.difficulty)} · {t(`type.${ch.type}`)}
          </span>
          <span class="kc-meta muted small">
            {(r.s.tries || r.n) === 1 ? t('kc.try1') : t('kc.tries', { n: r.s.tries || r.n })}
            {r.s.solved && r.s.first ? <span class="pill ok-pill">{t('kc.firstTryTag')}</span> : null}
            {r.s.hints ? <span class="pill">{t('family.hints', { n: r.s.hints })}</span> : null}
            {r.warmup ? <span class="pill">{t('family.warmup')}</span> : null} · {new Date(r.last_at).toLocaleDateString()}
          </span>
        </summary>
        {detail?.loading && <p class="muted small">{t('content.loading')}</p>}
        {detail?.error && <p class="bad small">{t('err.failed')}</p>}
        {detail?.attempts && <ChallengeDetail data={data} ch={ch} d={detail} />}
      </details>
    </li>
  );
}

function ChallengeDetail({ data, ch, d }) {
  const explain = pick(ch.explain);
  return (
    <div class="kc-detail">
      <p class="small">
        <a href={`#/c/${d.challenge_id}`}>{t('kc.open')}</a>
      </p>
      <h4>{t('kc.triesTitle')}</h4>
      <ol class="kc-tries">
        {d.attempts.map((a) => (
          <li class={`att-${a.outcome}`}>
            <span class="mark">{a.outcome === 'solved' ? '✓' : a.outcome === 'revealed' ? '👀' : '✗'}</span> <b>{t(`kc.outcome.${a.outcome}`)}</b>{' '}
            <span class="muted small">{new Date(a.created_at).toLocaleString()}</span>
            {a.total ? <span class="muted small"> · {t('family.passed', { passed: a.passed ?? 0, total: a.total })}</span> : null}
            {a.hints ? <span class="pill">{t('family.hints', { n: a.hints })}</span> : null}
            {a.source === 'placement' ? <span class="pill">{t('family.warmup')}</span> : null}
            {a.error_type ? (
              <div class="small">
                {t('kc.error')} <code>{a.error_type}</code>
              </div>
            ) : null}
            {a.tags.length > 0 && (
              <ul class="kc-feedback small">
                {a.tags.map((tag) => {
                  const m = data.misconceptions[tag];
                  return (
                    <li>
                      💡 {m?.coach ? pick(m.coach) : tag}
                    </li>
                  );
                })}
              </ul>
            )}
            {a.choice && <div class="muted small">{t('family.chose', { choice: a.choice })}</div>}
            {a.code && (
              <details>
                <summary class="small">{t('family.code')}</summary>
                <pre class="code">{a.code}</pre>
              </details>
            )}
          </li>
        ))}
      </ol>
      {explain && d.status?.solved ? (
        <>
          <h4>{t('kc.explainTitle')}</h4>
          <div class="small">
            <RichText text={explain} />
          </div>
        </>
      ) : null}
      {d.tutor.length > 0 && (
        <>
          <h4>🤖 {t('kc.coachTitle')}</h4>
          <ol class="thread">
            {d.tutor.map((m) => (
              <li class={`msg ${m.role} ${m.source}`}>
                {m.role === 'coach' && m.source !== 'ai' && <span class="pill">{t(`family.src.${m.source}`)}</span>}
                {m.source === 'blocked' ? <i class="muted">{t('coach.withheld')}</i> : <RichText text={m.content} />}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
