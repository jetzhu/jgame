// The parent's view of one child, beyond the skill map: where they started, progress per unit, what to work on (with
// the matching Khan Academy lesson), mistakes that keep coming back (with the code that showed them), and activity.
import { useEffect, useState } from 'preact/hooks';
import { t, pick, getLocale } from './i18n.js';
import { api } from './session.js';
import { LevelBadge, KhanLink } from './home.jsx';
import { LEVELS } from '../engine/mastery.js';

const rank = (l) => LEVELS.indexOf(l || 'new');
const dateText = (ms) => new Date(ms).toLocaleDateString(getLocale() === 'zh' ? 'zh-CN' : undefined);

export function StartingPoint({ learner, data }) {
  const unitTitle = data.course?.units?.[learner.khan_unit];
  return (
    <section class="card start-point">
      <h3>{t('dash.start')}</h3>
      <p>
        {learner.khan_unit ? t('dash.khanAt', { n: learner.khan_unit, title: unitTitle || '' }) : t('dash.khanNone')}
      </p>
      <p>{learner.placement_at ? t('dash.warmupDone', { date: dateText(learner.placement_at) }) : t('dash.warmupNot', { name: learner.name })}</p>
    </section>
  );
}

/** Skills at Proficient or above, per unit (units with practice only). */
export function UnitProgress({ data, states }) {
  const rows = data.units
    .map((u) => {
      const kps = u.kps.filter((k) => k.challenges.length);
      const solid = kps.filter((k) => rank(states[k.id]?.level) >= rank('proficient')).length;
      const started = kps.filter((k) => rank(states[k.id]?.level) >= rank('familiar')).length;
      return { u, n: kps.length, solid, started };
    })
    .filter((r) => r.n);
  return (
    <section class="card">
      <h3>{t('dash.units')}</h3>
      <ul class="unit-progress">
        {rows.map(({ u, n, solid, started }) => (
          <li>
            <span class="name">{pick(u.title)}</span>
            <span class="meter" role="img" aria-label={t('dash.unitLine', { solid, started, n })}>
              <span style={`width:${Math.round((100 * solid) / n)}%`} />
            </span>
            <span class="muted small">{t('dash.unitLine', { solid, started, n })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Skills practiced but not solid yet, weakest first, each with its Khan Academy lesson (R-KM-9). */
export function WorkOn({ data, states }) {
  const rows = [...data.kps.values()]
    .filter((k) => k.challenges.length && states[k.id]?.attempts > 0 && rank(states[k.id].level) < rank('proficient'))
    .sort((a, b) => states[a.id].p - states[b.id].p)
    .slice(0, 6);
  return (
    <section class="card">
      <h3>{t('dash.workOn')}</h3>
      {rows.length ? (
        <ul class="work-on">
          {rows.map((k) => {
            const s = states[k.id];
            return (
              <li>
                <div>
                  <b>{pick(k.title)}</b> <LevelBadge level={s.level} />{' '}
                  <span class="muted small">{t('dash.sure', { p: Math.round(s.p * 100) })}</span>
                </div>
                <div class="muted small">{pick(k.about)}</div>
                <div class="links">
                  <a href={`#/kp/${k.id}`}>{t('dash.practiceHere')}</a>
                  {k.khan && <KhanLink khan={k.khan} />}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="muted">{t('dash.workOnNone')}</p>
      )}
    </section>
  );
}

/** Mistakes that keep coming back, each with the most recent code or answer that showed it. */
export function Mistakes({ data, states, attempts }) {
  const tags = {};
  for (const s of Object.values(states)) for (const [tag, n] of Object.entries(s.misc || {})) tags[tag] = (tags[tag] || 0) + n;
  const top = Object.entries(tags)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  return (
    <section class="card">
      <h3>{t('family.gaps')}</h3>
      {top.length ? (
        <ul class="gaps">
          {top.map(([tag, n]) => {
            const m = data.misconceptions[tag];
            const example = attempts.find((a) => a.tags.includes(tag) && (a.code || a.choice));
            return (
              <li>
                <b>{t('family.times', { n })}</b> {m ? pick(m.coach) : tag}
                {m?.kps?.length ? <span class="muted"> ({m.kps.map((k) => pick(data.kps.get(k)?.title) || k).join(', ')})</span> : null}
                {example && (
                  <details>
                    <summary>{t('dash.example', { title: pick(data.challenges[example.challenge_id]?.title) || example.challenge_id })}</summary>
                    {example.code ? <pre class="code">{example.code}</pre> : <p class="muted small">{t('family.chose', { choice: example.choice })}</p>}
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="muted">{t('family.noGaps')}</p>
      )}
    </section>
  );
}

// ------------------------------------------------------------------------------------------ activity chart

const DAYS = 14;
const COLORS = { solved: '#338ced', other: '#e76624' }; // validated for the dark card surface (dataviz validator)

/** The last 14 days (local dates), oldest first, filled in from [{day, n, solved}]. */
function lastDays(daily, now = new Date()) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const out = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const row = byDay.get(key);
    out.push({ key, date: d, solved: row?.solved || 0, other: (row?.n || 0) - (row?.solved || 0) });
  }
  return out;
}

/** A bar segment with rounded top corners (the data end) and a square base. */
function topRounded(x, y, w, h, r) {
  r = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function ActivityChart({ daily = [] }) {
  const days = lastDays(daily);
  const total = days.reduce((n, d) => n + d.solved + d.other, 0);
  const max = Math.max(4, ...days.map((d) => d.solved + d.other));
  const W = 420;
  const H = 150;
  const left = 26;
  const top = 8;
  const plotH = 104;
  const slot = (W - left - 4) / DAYS;
  const bw = Math.min(18, slot - 6);
  const y = (v) => top + plotH - (v / max) * plotH;
  const label = (d) => d.date.toLocaleDateString(getLocale() === 'zh' ? 'zh-CN' : undefined, { month: 'numeric', day: 'numeric' });
  const tip = (d) => t('dash.dayTip', { date: label(d), n: d.solved + d.other, solved: d.solved });
  return (
    <section class="card activity">
      <h3>{t('dash.activity')}</h3>
      {total === 0 ? (
        <p class="muted">{t('dash.noActivity')}</p>
      ) : (
        <>
          <div class="legend" aria-hidden="true">
            <span><i style={`background:${COLORS.solved}`} /> {t('dash.solved')}</span>
            <span><i style={`background:${COLORS.other}`} /> {t('dash.notSolved')}</span>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} class="bars" role="img" aria-label={t('dash.activityAria', { n: total })}>
            <line x1={left} x2={W - 4} y1={top + plotH} y2={top + plotH} class="axis" />
            <line x1={left} x2={W - 4} y1={y(max)} y2={y(max)} class="grid" />
            <text x={left - 6} y={y(max) + 4} class="tick" text-anchor="end">{max}</text>
            <text x={left - 6} y={top + plotH + 4} class="tick" text-anchor="end">0</text>
            {days.map((d, i) => {
              const x = left + i * slot + (slot - bw) / 2;
              const hs = (d.solved / max) * plotH;
              const ho = (d.other / max) * plotH;
              const gap = d.solved && d.other ? 2 : 0; // a surface gap between the two segments
              return (
                <g class="day">
                  <title>{tip(d)}</title>
                  {d.solved > 0 && <path d={topRounded(x, top + plotH - hs, bw, hs, d.other ? 0 : 4)} fill={COLORS.solved} />}
                  {d.other > 0 && <path d={topRounded(x, top + plotH - hs - ho, bw, Math.max(0, ho - gap), 4)} fill={COLORS.other} />}
                  <rect x={left + i * slot} y={top} width={slot} height={plotH} class="hit" />
                  {(i === 0 || i === DAYS - 1 || i === Math.floor(DAYS / 2)) && (
                    <text x={x + bw / 2} y={H - 18} class="tick" text-anchor="middle">{label(d)}</text>
                  )}
                </g>
              );
            })}
          </svg>
          <details class="as-table">
            <summary>{t('dash.asTable')}</summary>
            <table>
              <thead>
                <tr>
                  <th>{t('dash.day')}</th>
                  <th>{t('dash.solved')}</th>
                  <th>{t('dash.notSolved')}</th>
                </tr>
              </thead>
              <tbody>
                {days.filter((d) => d.solved + d.other).map((d) => (
                  <tr>
                    <td>{label(d)}</td>
                    <td>{d.solved}</td>
                    <td>{d.other}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------------------------------ the weekly summary

const shiftWeek = (start, days) => {
  const [y, m, d] = start.split('-').map(Number);
  const x = new Date(y, m - 1, d + days);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const dayText = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(getLocale() === 'zh' ? 'zh-CN' : undefined, { month: 'short', day: 'numeric' });
};

/** One number with the change since last week. */
function Tile({ value, label, prev }) {
  const diff = prev == null ? 0 : value - prev;
  return (
    <div class="tile">
      <div class="value">{value}</div>
      <div class="label">{label}</div>
      {prev != null && <div class={`delta muted small ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`}>{diff === 0 ? t('week.same') : t(diff > 0 ? 'week.up' : 'week.down', { n: Math.abs(diff) })}</div>}
    </div>
  );
}

/** This week (or an earlier one) for a parent: the numbers, what moved, mix-ups, what's next, and an optional AI note. */
export function WeekSummary({ learnerId, data }) {
  const [start, setStart] = useState(null); // null: this week
  const [res, setRes] = useState(null);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState(null);
  const locale = getLocale() === 'zh' ? 'zh' : 'en';
  useEffect(() => {
    let live = true;
    setError(null);
    api('GET', `learners/${learnerId}/week?locale=${locale}${start ? `&start=${start}` : ''}`)
      .then((r) => live && setRes(r))
      .catch((e) => live && setError(e.code || 'error'));
    return () => {
      live = false;
    };
  }, [learnerId, start, locale]);
  if (!res) return <section class="card week">{error ? <p class="bad">{t(`err.${error}`)}</p> : <p class="muted">{t('content.loading')}</p>}</section>;
  const s = res.summary;
  const title = (kp) => pick(data.kps.get(kp)?.title) || kp;
  const write = async () => {
    setWriting(true);
    setError(null);
    try {
      const r = await api('POST', `learners/${learnerId}/week`, { start: s.week.start, locale });
      setRes({ ...res, ai: r.ai, ai_left: r.ai_left });
    } catch (e) {
      setError(e.code || 'error');
    } finally {
      setWriting(false);
    }
  };
  return (
    <section class="card week" id="week">
      <div class="week-head">
        <button class="small" aria-label={t('week.prev')} onClick={() => setStart(shiftWeek(s.week.start, -7))}>
          ‹
        </button>
        <h3>
          {s.week.current ? t('week.this') : t('week.of')} <span class="muted">{dayText(s.week.start)} – {dayText(s.week.end)}</span>
        </h3>
        <button class="small" aria-label={t('week.next')} disabled={s.week.current} onClick={() => setStart(shiftWeek(s.week.start, 7))}>
          ›
        </button>
      </div>
      {s.attempts === 0 ? (
        <p class="muted">{t('week.none')}</p>
      ) : (
        <>
          <div class="tiles">
            <Tile value={s.days} label={t('week.days')} prev={s.previous.days} />
            <Tile value={s.minutes} label={t('week.minutes')} prev={s.previous.minutes} />
            <Tile value={s.solved} label={t('week.solved', { n: s.attempts })} prev={s.previous.solved} />
            <Tile value={s.first_try} label={t('week.firstTry')} />
          </div>
          <div class="week-lists">
            {s.level_ups.length > 0 && (
              <div>
                <h4>{t('week.movedUp')}</h4>
                <ul>
                  {s.level_ups.map((m) => (
                    <li>
                      {title(m.kp)} <LevelBadge level={m.from} /> → <LevelBadge level={m.to} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {s.drops.length > 0 && (
              <div>
                <h4>{t('week.slipped')}</h4>
                <ul>
                  {s.drops.map((m) => (
                    <li>
                      {title(m.kp)} <LevelBadge level={m.from} /> → <LevelBadge level={m.to} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {s.mistakes.length > 0 && (
              <div>
                <h4>{t('week.mixups')}</h4>
                <ul>
                  {s.mistakes.map((m) => (
                    <li>
                      {pick(data.misconceptions[m.tag]?.coach) || m.tag} <span class="muted small">×{m.n}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(s.reviews.passed > 0 || s.reviews.missed > 0 || s.coach_questions > 0) && (
              <div>
                <h4>{t('week.also')}</h4>
                <ul>
                  {(s.reviews.passed > 0 || s.reviews.missed > 0) && <li>{t('week.reviews', { passed: s.reviews.passed, missed: s.reviews.missed })}</li>}
                  {s.coach_questions > 0 && <li>{t('week.coach', { n: s.coach_questions })}</li>}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
      {s.week.current && (s.due_reviews.length > 0 || s.focus.length > 0) && (
        <div class="week-next">
          <h4>{t('week.ahead')}</h4>
          <ul>
            {s.due_reviews.length > 0 && <li>{t('week.dueReviews', { n: s.due_reviews.length, skills: s.due_reviews.slice(0, 4).map((r) => title(r.kp)).join(', ') })}</li>}
            {s.focus.map((f) => (
              <li>
                {t('week.focus', { skill: title(f.kp) })} {data.kps.get(f.kp)?.khan && <KhanLink khan={data.kps.get(f.kp).khan} />}
              </li>
            ))}
          </ul>
        </div>
      )}
      {res.ai && (
        <blockquote class="ai-note">
          <p>{res.ai.text}</p>
          <footer class="muted small">{t('week.aiBy', { model: res.ai.model || '' })}</footer>
        </blockquote>
      )}
      {res.ai_available && s.attempts > 0 && (
        <p class="row">
          <button id="week-ai" disabled={writing || res.ai_left <= 0} onClick={write}>
            {writing ? t('week.writing') : res.ai ? t('week.aiAgain') : t('week.aiWrite')}
          </button>
          <span class="muted small">{res.ai_left <= 0 ? t('week.aiNoMore') : t('week.aiNote')}</span>
        </p>
      )}
      {error && <p class="bad">{t(`err.${error}`)}</p>}
    </section>
  );
}
