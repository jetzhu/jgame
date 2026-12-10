// The parent's weekly summary of one child: what happened Monday–Sunday (server local time), compared with the week
// before, plus what is due now. Pure SQL + the engine; the optional AI paragraph is written in ai/tutor.js (summarize).
import { LEVELS, reviewsDue } from '../engine/mastery.js';

const DAY = 86400000;
export const SUMMARIES_PER_WEEK = 6; // AI paragraphs per child and week, all languages (writing again costs again)
const rank = (l) => LEVELS.indexOf(l || 'new');
const SESSION_GAP = 20 * 60000; // attempts further apart than this are separate sittings
const FIRST_MINUTES = 15 * 60000; // the time on the first challenge of a sitting counts up to this

/** Local date 'YYYY-MM-DD' of a time. */
export const localDay = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The week (Monday 00:00 to the next Monday, local time) that contains `ms`, or that starts on `start` ('YYYY-MM-DD'). */
export function weekOf(ms, start = null) {
  let d;
  if (start) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
    if (!m) return null;
    d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (localDay(d.getTime()) !== start) return null; // 2026-02-31 and the like
  } else d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // back to Monday
  const from = d.getTime();
  const next = new Date(d);
  next.setDate(next.getDate() + 7);
  const last = new Date(next);
  last.setDate(last.getDate() - 1);
  return { start: localDay(from), end: localDay(last.getTime()), from, to: next.getTime() };
}

/** About how many minutes of practice: sittings from the first attempt to the last, plus the time on the first one. */
export function practiceMinutes(attempts) {
  const times = attempts.map((a) => ({ at: a.created_at, d: Math.min(a.duration_ms ?? 2 * 60000, FIRST_MINUTES) })).sort((a, b) => a.at - b.at);
  let total = 0;
  let start = null;
  let prev = null;
  for (const t of times) {
    if (prev == null || t.at - prev > SESSION_GAP) {
      if (start != null) total += prev - start;
      start = t.at;
      total += t.d;
    }
    prev = t.at;
  }
  if (start != null) total += prev - start;
  return Math.round(total / 60000);
}

function counts(store, learnerId, from, to) {
  const attempts = store.q('SELECT challenge_id, outcome, tags, hints, duration_ms, created_at FROM attempts WHERE learner_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at').all(learnerId, from, to);
  const firstTry = store
    .q(
      `SELECT COUNT(*) AS n FROM attempts a WHERE a.learner_id = ? AND a.created_at >= ? AND a.created_at < ? AND a.outcome = 'solved' AND a.hints = 0
       AND NOT EXISTS (SELECT 1 FROM attempts b WHERE b.learner_id = a.learner_id AND b.challenge_id = a.challenge_id AND b.created_at < a.created_at)`,
    )
    .get(learnerId, from, to).n;
  const solvedNew = store
    .q(
      `SELECT COUNT(DISTINCT a.challenge_id) AS n FROM attempts a WHERE a.learner_id = ? AND a.created_at >= ? AND a.created_at < ? AND a.outcome = 'solved'
       AND NOT EXISTS (SELECT 1 FROM attempts b WHERE b.learner_id = a.learner_id AND b.challenge_id = a.challenge_id AND b.outcome = 'solved' AND b.created_at < ?)`,
    )
    .get(learnerId, from, to, from).n;
  return {
    attempts,
    n: attempts.length,
    solved: attempts.filter((a) => a.outcome === 'solved').length,
    first_try: Number(firstTry),
    new_solved: Number(solvedNew),
    days: new Set(attempts.map((a) => localDay(a.created_at))).size,
    minutes: practiceMinutes(attempts),
  };
}

/**
 * The summary for one week. `week` from weekOf(). Returns plain data (ids, not titles: the page shows them in its
 * language): {week, days, minutes, attempts, solved, first_try, new_solved, level_ups, drops, reviews, mistakes,
 * coach_questions, previous, due_reviews, focus}.
 */
export function weeklySummary(store, learnerId, week) {
  const cur = counts(store, learnerId, week.from, week.to);
  const prevWeek = { from: week.from - 7 * DAY, to: week.from };
  const prev = counts(store, learnerId, prevWeek.from, prevWeek.to);
  const events = store
    .q('SELECT kp_id, from_level, to_level, reason, created_at FROM level_events WHERE learner_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at, id')
    .all(learnerId, week.from, week.to)
    .map((e) => ({ ...e, rule: JSON.parse(e.reason || '{}').rule }));
  // practice only: starting points (Khan unit, warm-up) are not progress made this week
  const practice = events.filter((e) => e.rule !== 'khan' && e.rule !== 'placement');
  // each KP once: where it started this week and where it ended
  const byKp = new Map();
  for (const e of practice) {
    const k = byKp.get(e.kp_id) || { kp: e.kp_id, from: e.from_level, to: e.to_level };
    k.to = e.to_level;
    byKp.set(e.kp_id, k);
  }
  const moved = [...byKp.values()];
  const tags = {};
  for (const a of cur.attempts) if (a.outcome !== 'solved') for (const t of JSON.parse(a.tags || '[]')) tags[t] = (tags[t] || 0) + 1;
  const states = store.kpStates(learnerId);
  const now = store.now();
  const focus = Object.entries(states)
    .filter(([kp, s]) => s.attempts > 0 && rank(s.level) < rank('proficient') && store.ctx.kps[kp]?.hasContent)
    .sort((a, b) => a[1].p - b[1].p)
    .slice(0, 3)
    .map(([kp, s]) => ({ kp, level: s.level, p: Math.round(s.p * 100) / 100 }));
  const coach = store.q("SELECT COUNT(*) AS n FROM tutor_messages WHERE learner_id = ? AND role = 'kid' AND created_at >= ? AND created_at < ?").get(learnerId, week.from, week.to).n;
  return {
    week: { start: week.start, end: week.end, current: now >= week.from && now < week.to, future: now < week.from },
    days: cur.days,
    minutes: cur.minutes,
    attempts: cur.n,
    solved: cur.solved,
    first_try: cur.first_try,
    new_solved: cur.new_solved,
    level_ups: moved.filter((m) => rank(m.to) > rank(m.from)),
    drops: moved.filter((m) => rank(m.to) < rank(m.from)),
    reviews: { passed: practice.filter((e) => e.rule === 'review_passed').length, missed: practice.filter((e) => e.rule === 'review_missed').length },
    mistakes: Object.entries(tags)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([tag, n]) => ({ tag, n })),
    coach_questions: Number(coach),
    previous: { days: prev.days, minutes: prev.minutes, attempts: prev.n, solved: prev.solved },
    due_reviews: reviewsDue(states, now).filter((r) => store.ctx.kps[r.kp]?.hasContent).map((r) => ({ kp: r.kp, kind: r.kind })),
    focus,
  };
}
