// Recommender (R-PLAN-1): which challenge next, and why. Pure; the browser runs it for everyone (guest or signed in),
// on the same states the server keeps.
//
// 1. Which skill (KP):
//    break      3 misses in a row → a different open KP, for a win before going back (the 70–85% success rule)
//    gap        a misconception seen at least twice in the last 10 attempts → a KP it points at
//    easier     2 misses in a row on a KP → an easier challenge there, or a prerequisite that is not solid yet
//    continue   keep going on the KP just practiced while it is not Proficient (at most 3 in a row unless it is a gap)
//    review     a KP due for review: a Mastered KP's spaced review, or a Proficient KP's mastery check (3 days
//               later). Reviews are mixed in between new things: one when the last challenge was not a review
//    next       the first KP in course order whose prerequisites are Familiar or better and that is not Proficient
//    more       anything still unsolved, then any due review
// 2. Which challenge in it: predicted success P = p(1−slip) + (1−p)·guess, adjusted for difficulty, closest to the
//    target (0.78; 0.9 after misses, 0.65 after 3 clean successes), avoiding ones seen recently, solved or revealed.
import { PARAMS, LEVELS, WRITE_TYPES, reviewsDue } from './mastery.js';

const rank = (l) => LEVELS.indexOf(l || 'new');
export const TARGET = { normal: 0.78, easier: 0.9, harder: 0.65 };

/** Predicted chance of success on a challenge for a KP state. */
export function predictSuccess(state, ch, P = PARAMS) {
  const p = state?.p ?? P.p_init;
  const guess = P.guess[ch.type] ?? 0.3;
  return p * (1 - P.slip) + (1 - p) * guess - 0.07 * ((ch.difficulty || 2) - 2);
}

/**
 * @param content  compiled content ({units, challenges, misconceptions})
 * @param states   {kp: mastery state}
 * @param c        {challenge_id: {tries, solved, first, hints, revealed}}
 * @param history  recent attempts, oldest first: [{challenge_id, outcome, tags, hints, at}]
 * @param opts     {now, after: the challenge just finished}
 * @returns {id, kp, reason, tag?} or null when everything is done
 */
export function recommend({ content, states = {}, c = {}, history = [], now = Date.now(), after = null, track = 'learn' }, P = PARAMS) {
  const kps = [];
  const kpById = new Map();
  for (const u of content.units) {
    if ((u.track || 'learn') !== track) continue; // the skill path and the Problems page each recommend their own
    for (const k of u.kps) {
      if (!k.challenges.length) continue;
      kps.push(k);
      kpById.set(k.id, k);
    }
  }
  if (!kps.length) return null;
  const level = (kp) => states[kp]?.level || 'new';
  const kpOf = (id) => content.challenges[id]?.kp;
  const prereqsOk = (k) => (k.needs || []).every((n) => !kpById.has(n) || rank(level(n)) >= rank('familiar'));
  const hasOpen = (k) => k.challenges.some((id) => !c[id]?.solved);
  const recent = history.slice(-10);
  const lastKp = after ? kpOf(after) : history.length ? kpOf(history[history.length - 1].challenge_id) : null;

  // ---- which KP
  let pick = null;
  const frontier = kps.filter((k) => prereqsOk(k) && rank(level(k.id)) < rank('proficient') && hasOpen(k));

  // a break: three misses in a row → something else on the frontier, for a win before going back to the hard part
  const last3 = history.slice(-3);
  if (last3.length === 3 && last3.every((a) => a.outcome !== 'solved')) {
    const recentKps = new Set(history.slice(-6).map((a) => kpOf(a.challenge_id)));
    const k = frontier.find((x) => !recentKps.has(x.id));
    if (k) pick = { kp: k, reason: 'break', target: TARGET.easier };
  }

  // gap: a misconception that keeps coming back
  const counts = {};
  for (const a of recent) if (a.outcome !== 'solved') for (const t of a.tags || []) counts[t] = (counts[t] || 0) + 1;
  const gapTags = Object.entries(counts)
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t);
  for (const t of pick ? [] : gapTags) {
    const kp = (content.misconceptions[t]?.kps || []).map((id) => kpById.get(id)).find((k) => k && k.challenges.some((id) => !c[id]?.solved && id !== after));
    if (kp) {
      pick = { kp, reason: 'gap', tag: t, target: TARGET.easier };
      break;
    }
  }

  // easier: two misses in a row on the same KP
  const tail = history.slice(-2);
  if (!pick && tail.length === 2 && tail.every((a) => a.outcome !== 'solved') && kpOf(tail[0].challenge_id) === kpOf(tail[1].challenge_id)) {
    const k = kpById.get(kpOf(tail[1].challenge_id));
    const weakPrereq = (k?.needs || []).map((n) => kpById.get(n)).find((n) => n && rank(level(n.id)) < rank('proficient') && hasOpen(n));
    if (weakPrereq && rank(level(weakPrereq.id)) < rank('familiar')) pick = { kp: weakPrereq, reason: 'easier', target: TARGET.easier };
    else if (k) pick = { kp: k, reason: 'easier', target: TARGET.easier };
  }

  // continue on the same KP (variety: not more than 3 in a row)
  if (!pick && lastKp && kpById.has(lastKp)) {
    const k = kpById.get(lastKp);
    const streak = history.slice(-3).filter((a) => kpOf(a.challenge_id) === lastKp).length;
    if (rank(level(lastKp)) < rank('proficient') && streak < 3 && hasOpen(k)) pick = { kp: k, reason: 'continue' };
  }

  // review: something due, every other challenge (not right after one), so new learning keeps going
  const due = reviewsDue(states, now, P).filter((r) => kpById.has(r.kp));
  const lastAt = history.at(-1)?.at;
  const lastWasReview = lastKp && lastAt != null && states[lastKp]?.review_at === lastAt;
  if (!pick && due.length && !lastWasReview) {
    const r = due.find((x) => x.kp !== lastKp) || due[0];
    pick = { kp: kpById.get(r.kp), reason: r.kind === 'review' ? 'review' : 'mastery_check', review: true };
  }

  // next on the frontier, in course order; KPs the warm-up or Khan already showed as known (Familiar without practice)
  // come after the ones the kid has not met, so a kid who knows the basics is not sent back to them
  if (!pick) {
    const presumed = (x) => states[x.id]?.seeded && !states[x.id]?.attempts && rank(level(x.id)) >= rank('familiar');
    const fresh = frontier.filter((x) => !presumed(x));
    const k = fresh.find((x) => x.id !== lastKp) || fresh[0] || frontier.find((x) => x.id !== lastKp) || frontier[0];
    if (k) pick = { kp: k, reason: 'next' };
  }

  // anything left, then a due review even right after another one
  if (!pick) {
    const k = kps.find((x) => hasOpen(x));
    if (k) pick = { kp: k, reason: 'more' };
  }
  if (!pick && due.length) {
    const r = due.find((x) => x.kp !== lastKp) || due[0];
    pick = { kp: kpById.get(r.kp), reason: r.kind === 'review' ? 'review' : 'mastery_check', review: true };
  }
  if (!pick) return null;

  // ---- which challenge
  const cleanRun = history.slice(-3);
  let target = pick.target ?? TARGET.normal;
  if (!pick.target && cleanRun.length === 3 && cleanRun.every((a) => a.outcome === 'solved' && !(a.hints > 0))) target = TARGET.harder;
  const seen = new Set(history.slice(-4).map((a) => a.challenge_id));
  const state = states[pick.kp.id];
  let best = null;
  for (const id of pick.kp.challenges) {
    const ch = content.challenges[id];
    const st = c[id];
    if (id === after && pick.kp.challenges.length > 1) continue;
    let score = Math.abs(predictSuccess(state, ch, P) - target);
    // a review counts best on a challenge not solved before (then any code challenge: solving again counts half)
    if (pick.review) score += (st?.solved ? 0.6 : 0) + (WRITE_TYPES.includes(ch.type) ? 0 : 0.4);
    else if (st?.solved) score += 2;
    if (st?.revealed) score += 1;
    if (seen.has(id)) score += 0.5;
    if (!best || score < best.score) best = { id, score };
  }
  return best ? { id: best.id, kp: pick.kp.id, reason: pick.reason, ...(pick.tag && { tag: pick.tag }) } : null;
}
