// Mastery model: one state per (learner, knowledge point), updated from attempts. Pure: the server uses it for signed-in
// learners, the browser for guests, and both replay the same attempts to the same result.
//
// p_known is a BKT-style probability with evidence weights (how much an observation should count):
//   correct:   posterior = p(1−slip) / (p(1−slip) + (1−p)·guess)
//   incorrect: posterior = p·slip / (p·slip + (1−p)(1−guess))
//   p ← p + w·(posterior − p), then learning: p ← p + (1−p)·learn·w
// Levels follow the requirements (R-KM-3), and every level change carries a reason record (NFR-8).

// Bump when the model or its parameters change: the server then replays every learner's attempts.
export const ENGINE_VERSION = 1;

export const PARAMS = {
  p_init: 0.2,
  slip: 0.1,
  learn: 0.15,
  guess: { predict: 0.35, type_detective: 0.35, fix_bug: 0.2, write_function: 0.15, write_program: 0.15 },
  // a harder kind of challenge is stronger evidence (R-KM-4)
  typeWeight: { predict: 0.7, type_detective: 0.7, fix_bug: 0.9, write_function: 1, write_program: 1 },
  hintWeight: [1, 0.7, 0.45, 0.3], // by hints used (3 or more: the last value)
  alsoWeight: 0.5, // other KPs the challenge touches, and KPs a detected misconception points at
  familiar: { p: 0.6, recentShare: 0.7, recentMin: 3 },
  proficient: { p: 0.85, successes: 3 },
  reviewDays: 3, // a success at least this long after reaching Proficient makes it Mastered
  hold: { familiar: 0.45, proficient: 0.7, mastered: 0.7 }, // drop a level only below these (hysteresis)
  recentN: 5,
};

export const LEVELS = ['new', 'attempted', 'familiar', 'proficient', 'mastered'];
export const WRITE_TYPES = ['fix_bug', 'write_function', 'write_program'];
const DAY = 86400000;
const rank = (l) => LEVELS.indexOf(l);
const round = (x) => Math.round(x * 100) / 100;

export function newState(P = PARAMS) {
  return { p: P.p_init, level: 'new', attempts: 0, successes: 0, write_success: false, proficient_at: null, reviewed: false, recent: [], misc: {}, last: null };
}

/** One weighted BKT observation. */
export function observe(p, correct, weight, guess, P = PARAMS) {
  if (weight <= 0) return p;
  const post = correct ? (p * (1 - P.slip)) / (p * (1 - P.slip) + (1 - p) * guess) : (p * P.slip) / (p * P.slip + (1 - p) * (1 - guess));
  let next = p + weight * (post - p);
  next += (1 - next) * P.learn * weight;
  return Math.min(0.99, Math.max(0.01, next));
}

/**
 * How much an attempt counts (0..1).
 * - hints lower it; a revealed answer makes a later success count for nothing;
 * - retries on the same challenge: after a wrong pick, a read-type success is mostly elimination (0.2), and repeated
 *   wrong submissions of the same code count little (0.25 each) so that iterating on a bug is not punished; fixing
 *   your own bug still counts well (0.6);
 * - solving a challenge again counts half, unless it is the review that can make the KP Mastered.
 */
export function attemptWeight(a, P = PARAMS) {
  const type = P.typeWeight[a.type] ?? 0.6;
  const hints = P.hintWeight[Math.min(a.hints || 0, P.hintWeight.length - 1)];
  const read = !WRITE_TYPES.includes(a.type);
  if (a.outcome === 'revealed') return 0.3 * type;
  let retry = 1;
  if (a.solved_before) retry = 0.5;
  else if (a.revealed_before && a.outcome === 'solved') retry = 0;
  else if (a.prior_tries > 0) retry = a.outcome === 'solved' ? (read ? 0.2 : 0.6) : read ? 0.3 : 0.25;
  return type * hints * retry;
}

/** The level the evidence supports (without hysteresis), and why. */
function earnedLevel(s, kpInfo, P) {
  const needWrite = kpInfo?.hasWrite !== false;
  if (!s.attempts) return { level: 'new', rule: 'none' };
  const proficient = s.p >= P.proficient.p && s.successes >= P.proficient.successes && (s.write_success || !needWrite);
  if (proficient && s.reviewed) return { level: 'mastered', rule: 'review' };
  if (proficient) return { level: 'proficient', rule: 'proficient' };
  const share = s.recent.length >= P.familiar.recentMin ? s.recent.filter(Boolean).length / s.recent.length : 0;
  if (s.p >= P.familiar.p) return { level: 'familiar', rule: 'p' };
  if (share >= P.familiar.recentShare) return { level: 'familiar', rule: 'recent' };
  return { level: 'attempted', rule: 'attempted' };
}

/** Apply evidence to one KP state; returns the new state (the input is not changed). */
export function updateKp(state, { correct, weight, guess, primary, write, at, tags = [] }, kpInfo, P = PARAMS) {
  const s = { ...state, recent: [...state.recent], misc: { ...state.misc } };
  s.p = observe(s.p, correct, weight, guess, P);
  s.last = at;
  if (primary) {
    s.attempts += 1;
    if (weight > 0) s.recent = [...s.recent, correct ? 1 : 0].slice(-P.recentN);
    if (correct && weight >= 0.4) {
      s.successes += 1;
      if (write) s.write_success = true;
      if (s.proficient_at && at - s.proficient_at >= P.reviewDays * DAY) s.reviewed = true;
    }
  }
  for (const t of tags) s.misc[t] = (s.misc[t] || 0) + 1;

  // level: rise to what is earned; fall at most one level, and only below the hold threshold
  const earned = earnedLevel(s, kpInfo, P);
  let level = s.level;
  let rule = earned.rule;
  if (rank(earned.level) > rank(level)) level = earned.level;
  else if (rank(earned.level) < rank(level) && level !== 'attempted' && s.p < (P.hold[level] ?? 0)) {
    level = LEVELS[rank(level) - 1];
    rule = 'drop';
  }
  if (level === 'new' && s.attempts) level = 'attempted';
  if (rank(level) >= rank('proficient') && !s.proficient_at) s.proficient_at = at;
  if (rank(level) < rank('proficient')) {
    s.proficient_at = null;
    s.reviewed = false;
  }
  const changed = level !== state.level ? { from: state.level, to: level, rule } : null;
  s.level = level;
  return { state: s, changed };
}

/**
 * Apply one attempt to the learner's KP states.
 * attempt: {challenge_id, kp, also[], type, outcome: solved|wrong|revealed, tags[], hints, prior_tries, solved_before,
 *           revealed_before, at (ms)}
 * ctx: {misconceptions: {tag: {kps}}, kps: {kp: {hasWrite}}} (kps: every KP in the curriculum)
 * Returns {states: {kp: state} (only the ones that changed), events: [{kp, from, to, rule, p, successes, write_success, challenge_id}]}
 */
export function applyAttempt(states, attempt, ctx, P = PARAMS) {
  const out = {};
  const events = [];
  const get = (kp) => out[kp] || states[kp] || newState(P);
  const known = (kp) => !ctx.kps || kp in ctx.kps;
  const w = attemptWeight(attempt, P);
  const guess = P.guess[attempt.type] ?? 0.3;
  const write = WRITE_TYPES.includes(attempt.type);
  const correct = attempt.outcome === 'solved';
  const at = attempt.at ?? Date.now();
  const tags = correct ? [] : (attempt.tags || []).slice(0, 3);

  const apply = (kp, obs) => {
    if (!known(kp)) return;
    const { state, changed } = updateKp(get(kp), { ...obs, at }, ctx.kps?.[kp], P);
    out[kp] = state;
    if (changed) {
      events.push({ kp, ...changed, p: round(state.p), successes: state.successes, write_success: state.write_success, challenge_id: attempt.challenge_id, at });
    }
  };

  // the challenge's own KP; the misconception tags are recorded on it too
  apply(attempt.kp, { correct, weight: w, guess, primary: true, write, tags });
  if (correct) {
    for (const kp of attempt.also || []) if (kp !== attempt.kp) apply(kp, { correct: true, weight: w * P.alsoWeight, guess, primary: false });
  } else {
    // a detected misconception is evidence against the KPs it points at, even in another unit:
    // this is how a functions challenge can reveal a types gap
    const hit = new Set();
    for (const t of tags) for (const kp of ctx.misconceptions?.[t]?.kps || []) if (kp !== attempt.kp) hit.add(kp);
    for (const kp of hit) apply(kp, { correct: false, weight: Math.max(w, 0.3) * P.alsoWeight, guess, primary: false });
  }
  return { states: out, events };
}

/** Context for applyAttempt from compiled content (public/content.json). */
export function engineContext(content) {
  const kps = {};
  for (const u of content.units) {
    for (const k of u.kps) {
      const types = k.challenges.map((id) => content.challenges[id]?.type);
      kps[k.id] = { hasWrite: types.length ? types.some((t) => WRITE_TYPES.includes(t)) : true, hasContent: types.length > 0 };
    }
  }
  return { kps, misconceptions: content.misconceptions };
}

/**
 * Replay attempts (oldest first) from nothing: states per KP plus per-challenge status.
 * attempts: [{challenge_id, outcome, tags, hints, at}] (kp/type/also are looked up in content).
 */
export function replay(attempts, content, P = PARAMS) {
  const ctx = engineContext(content);
  const states = {};
  const c = {};
  const events = [];
  for (const a of attempts) {
    const ch = content.challenges[a.challenge_id];
    if (!ch) continue;
    const full = enrich(a, ch, c[a.challenge_id]);
    const r = applyAttempt(states, full, ctx, P);
    Object.assign(states, r.states);
    events.push(...r.events);
    c[a.challenge_id] = challengeStatus(c[a.challenge_id], full);
  }
  return { states, c, events };
}

/** Fill in what the engine needs from the challenge and its status so far. */
export function enrich(a, ch, status) {
  return {
    ...a,
    kp: ch.kp,
    also: ch.also || [],
    type: ch.type,
    prior_tries: status?.tries || 0,
    solved_before: !!status?.solved,
    revealed_before: !!status?.revealed,
  };
}

/** Per-challenge status after an attempt: {tries, solved, first, hints, revealed}. "first" = first try, no hints. */
export function challengeStatus(prev, a) {
  const s = prev ? { ...prev } : { tries: 0, solved: false, first: false, hints: 0, revealed: false };
  if (a.outcome === 'solved' && !s.solved) {
    s.solved = true;
    s.first = s.tries === 0 && !(a.hints > 0) && !s.revealed;
  }
  if (a.outcome === 'revealed') s.revealed = true;
  s.tries += 1;
  s.hints = Math.max(s.hints, a.hints || 0);
  return s;
}

/** Course mastery % (R-KM-5): KPs at Proficient or above ÷ KPs (with practice). */
export function masteryPercent(kpIds, states) {
  if (!kpIds.length) return 0;
  const n = kpIds.filter((k) => rank(states[k]?.level || 'new') >= rank('proficient')).length;
  return Math.round((100 * n) / kpIds.length);
}
