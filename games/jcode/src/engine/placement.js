// The warm-up (placement check, R-KM-7): a short, adaptive set of quick questions that finds where a kid should
// start, so a kid who already knows some Python does not begin at zero. Pure: replays the answers so far and says
// what to ask next, or that it is done and what it found.
//
// - Units in course order. In each unit, ask about its last skill first: right → the whole unit (and everything it
//   builds on) is presumed known after one question. Wrong → binary-search down the unit's skills for where the
//   known part ends (at most 3 questions per unit).
// - The type skills (5 vs "5", input() gives text, + joins or adds, converting) are always asked, each on its own:
//   they underlie everything else.
// - It stops after two units in a row where nothing was right, or after MAX_QUESTIONS.
// - Findings become a seed (see applySeed): known skills start at Familiar; skills that build on a missed one are
//   marked not-yet (which only lowers skills the kid has not practiced).
import { SEED_P, PARAMS } from './mastery.js';

export const MAX_QUESTIONS = 16;
export const PER_UNIT = 3;
export const ALWAYS = ['types.quotes', 'types.plus_depends', 'io.input', 'types.convert'];
// quick kinds first: the warm-up should feel like a quiz, not homework
const TYPE_ORDER = ['type_detective', 'predict', 'fill', 'parsons', 'fix_bug', 'write_program', 'write_function'];

/** Practiced units and skills in course order, with each skill's prerequisites (practiced ones only). */
function courseOf(content) {
  const units = [];
  const needs = new Map();
  for (const u of content.units) {
    if ((u.track || 'learn') !== 'learn') continue; // the warm-up places skills, not problems
    const kps = u.kps.filter((k) => k.challenges.length).map((k) => k.id);
    if (kps.length) units.push({ id: u.id, title: u.title, kps });
    for (const k of u.kps) if (k.challenges.length) needs.set(k.id, k.needs || []);
  }
  for (const [kp, list] of needs) needs.set(kp, list.filter((n) => needs.has(n)));
  return { units, needs };
}

/** kp and everything it builds on (transitively). */
function closure(kp, needs, seen = new Set()) {
  if (seen.has(kp)) return seen;
  seen.add(kp);
  for (const n of needs.get(kp) || []) closure(n, needs, seen);
  return seen;
}

/** kp and everything that builds on it (transitively). */
function dependents(kp, needs) {
  const out = new Set([kp]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [k, list] of needs) if (!out.has(k) && list.some((n) => out.has(n))) (out.add(k), (grew = true));
  }
  return out;
}

/** The question for a skill: a quick kind, easy-to-middling, one the kid has not solved yet. */
export function pickChallenge(content, kp, c = {}, used = new Set()) {
  const unit = content.units.flatMap((u) => u.kps).find((k) => k.id === kp);
  const ids = (unit?.challenges || []).filter((id) => !used.has(id));
  const score = (id) => {
    const ch = content.challenges[id];
    const t = TYPE_ORDER.indexOf(ch.type);
    return (c[id]?.solved ? 100 : 0) + (t < 0 ? 10 : t) * 2 + Math.abs((ch.difficulty || 2) - 2) * 3;
  };
  return ids.sort((a, b) => score(a) - score(b) || a.localeCompare(b))[0] || null;
}

/**
 * What the answers so far say, and what to ask next.
 * @param content  compiled content
 * @param answers  [{kp, challenge_id, correct}] in order
 * @param c        per-challenge status (to avoid challenges the kid already solved)
 * @param opts     {stop: true when the kid chose to finish now}
 * @returns {next: {kp, challenge_id, unit} | null, asked, estimate, units: [{id, status}], seeds: {kp: p}, known, notYet}
 */
export function planPlacement(content, answers = [], c = {}, { stop = false } = {}) {
  const { units, needs } = courseOf(content);
  const result = new Map(answers.map((a) => [a.kp, !!a.correct]));
  const used = new Set(answers.map((a) => a.challenge_id));
  const unitStatus = [];
  let next = null;
  let misses = 0; // units in a row with nothing right
  let asked = answers.length;

  for (const u of units) {
    if (misses >= 2) break;
    // the questions for this unit, given the answers so far (pure: recomputed each time)
    const always = u.kps.filter((k) => ALWAYS.includes(k));
    const rest = u.kps.filter((k) => !ALWAYS.includes(k));
    const probes = [];
    let pending = null;
    for (const kp of always) {
      probes.push(kp);
      if (!result.has(kp)) {
        pending = kp;
        break;
      }
    }
    if (!pending && rest.length) {
      // binary search over the rest (course order ≈ prerequisite order): the last skill first
      let lo = 0;
      let hi = rest.length - 1;
      let n = 0;
      const limit = always.length ? 1 : PER_UNIT; // the always-asked skills already cover most of their unit
      while (lo <= hi && n < limit) {
        const mid = n === 0 ? hi : Math.ceil((lo + hi) / 2); // just below a miss first: most kids know most of it
        const kp = rest[mid];
        probes.push(kp);
        n++;
        if (!result.has(kp)) {
          pending = kp;
          break;
        }
        if (result.get(kp)) lo = mid + 1;
        else hi = mid - 1;
      }
    }
    if (pending) {
      if (!stop && asked < MAX_QUESTIONS) {
        const challenge_id = pickChallenge(content, pending, c, used);
        if (challenge_id) next = { kp: pending, challenge_id, unit: u.id };
      }
      // a unit with an unanswered question is not finished: it counts only for what was answered
      const answered = probes.filter((k) => result.has(k));
      if (answered.length) unitStatus.push({ id: u.id, title: u.title, status: 'partial', open: true });
      break;
    }
    const answered = probes.filter((k) => result.has(k));
    const right = answered.filter((k) => result.get(k)).length;
    const status = !answered.length ? 'skipped' : right === answered.length ? 'known' : right === 0 ? 'unknown' : 'partial';
    unitStatus.push({ id: u.id, title: u.title, status });
    misses = status === 'unknown' ? misses + 1 : 0;
  }

  // findings → seed values. Direct answers first, then what they imply.
  const evaluated = new Set(unitStatus.map((s) => s.id));
  const inEvaluated = new Set(units.filter((u) => evaluated.has(u.id)).flatMap((u) => u.kps));
  const finished = !next;
  // after two units with nothing right, the units beyond them are not yet learned either
  if (finished && misses >= 2) for (const u of units) if (!evaluated.has(u.id)) u.kps.forEach((k) => inEvaluated.add(k));
  const known = new Set();
  const notYet = new Set();
  for (const [kp, ok] of result) {
    if (ok) closure(kp, needs).forEach((k) => known.add(k));
    else dependents(kp, needs).forEach((k) => notYet.add(k));
  }
  const seeds = {};
  for (const kp of inEvaluated) {
    if (result.has(kp)) {
      if (result.get(kp)) seeds[kp] = SEED_P.known;
    } else if (known.has(kp)) seeds[kp] = SEED_P.inferred;
    else if (notYet.has(kp) || (finished && misses >= 2)) seeds[kp] = PARAMS.p_init;
  }
  // skills implied known from a later unit (e.g. a functions answer shows variables are fine) count too
  for (const kp of known) if (!(kp in seeds) && !result.has(kp)) seeds[kp] = SEED_P.inferred;

  const left = next ? Math.max(1, units.length - unitStatus.length) * 2 : 0;
  return {
    next,
    asked,
    estimate: Math.min(MAX_QUESTIONS, asked + left),
    units: unitStatus,
    seeds,
    known: [...known].filter((k) => inEvaluated.has(k) || result.has(k)),
    notYet: [...notYet].filter((k) => !known.has(k) && (inEvaluated.has(k) || result.has(k))),
  };
}
