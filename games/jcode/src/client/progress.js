// Progress, in one shape for every screen: {mode, c, states, history, placement_at}
//   c        {challenge_id: {tries, solved, first, hints, revealed}}
//   states   {kp: mastery state} (src/engine/mastery.js)
//   history  recent attempts, oldest first: [{challenge_id, outcome, tags, hints, at}]
//
// Signed-in learners: the server keeps it (POST api/attempts, GET api/progress).
// Guests: attempts are logged in this browser and replayed through the same engine. When a kid signs in on a
// browser with a guest log, they are offered to import it into their account.
import { useEffect, useState } from 'preact/hooks';
import { replay, applyAttempt, enrich, engineContext, challengeStatus } from '../engine/mastery.js';
import { api } from './session.js';

const KEY = 'jcode.progress.v1';
const MAX_LOG = 500;
const subs = new Set();

let store = typeof localStorage === 'undefined' ? null : localStorage;
let local = readLocal();
let content = null;
let server = null; // {c, states, history} while a learner is signed in
let view = emptyView('guest');

function emptyView(mode) {
  return { mode, c: {}, states: {}, history: [], placement_at: null };
}

function readLocal() {
  try {
    const d = JSON.parse(store?.getItem(KEY) || 'null');
    return { log: Array.isArray(d?.log) ? d.log : [] };
  } catch {
    return { log: [] };
  }
}

function saveLocal() {
  try {
    store?.setItem(KEY, JSON.stringify({ log: local.log }));
  } catch {
    /* storage full or blocked: progress stays for this visit only */
  }
}

const asAttempt = (e) => ({ challenge_id: e.id, outcome: e.o, tags: e.tags || [], hints: e.h || 0, at: e.at });
// the log holds attempts and, for a guest's warm-up, seeds ({s: 'placement', kps, at})
const isSeed = (e) => !!e.s;
const asSeed = (e) => ({ source: e.s, kps: e.kps || {}, at: e.at });

function recompute() {
  if (server) view = { mode: 'learner', placement_at: null, ...server };
  else if (content) {
    const attempts = local.log.filter((e) => !isSeed(e)).map(asAttempt);
    const seeds = local.log.filter(isSeed).map(asSeed);
    const r = replay(attempts, content, undefined, seeds);
    view = { mode: 'guest', c: r.c, states: r.states, history: attempts.slice(-20), placement_at: seeds.at(-1)?.at ?? null };
  } else view = emptyView('guest');
  subs.forEach((f) => f(view));
}

/** For tests: use another storage object. */
export function _useStorage(s) {
  store = s;
  local = readLocal();
  recompute();
}

export function setContent(d) {
  content = d;
  recompute();
}

export const getProgress = () => view;

export function useProgress() {
  const [p, setP] = useState(view);
  useEffect(() => {
    subs.add(setP);
    setP(view);
    return () => subs.delete(setP);
  }, []);
  return p;
}

/** Switch to a signed-in learner's server progress (or back to guest with null). */
export async function switchToServer(on) {
  server = on ? await api('GET', 'progress') : null;
  recompute();
}

/**
 * Record one attempt. outcome: 'solved' | 'wrong' | 'revealed'.
 * details: {tags, hints, choice, code, passed, total, error_type, duration_ms}
 * Returns {events}: level changes caused by this attempt.
 */
export async function record(id, outcome, details = {}) {
  const { tags = [], hints = 0 } = details;
  if (server) {
    const r = await api('POST', 'attempts', { challenge_id: id, outcome, ...details, tags, hints });
    server = {
      c: { ...server.c, [id]: r.challenge_status },
      states: { ...server.states, ...r.states },
      history: [...server.history, { challenge_id: id, outcome, tags, hints, at: Date.now() }].slice(-20),
    };
    recompute();
    return { events: r.events };
  }
  const entry = { id, o: outcome, tags, h: hints, at: Date.now() };
  local.log = [...local.log, entry].slice(-MAX_LOG);
  saveLocal();
  let events = [];
  if (content?.challenges[id]) {
    // the same engine step the server runs, for the level-change message
    const a = enrich(asAttempt(entry), content.challenges[id], view.c[id]);
    events = applyAttempt(view.states, a, engineContext(content)).events;
  }
  recompute();
  return { events };
}

/** Save the warm-up's findings ({kp: p}): to the server for a signed-in kid, in this browser for a guest. */
export async function savePlacement(kps) {
  if (server) {
    const r = await api('POST', 'placement', { kps });
    server = r.progress;
    recompute();
    return;
  }
  local.log = [...local.log, { s: 'placement', kps, at: Date.now() }].slice(-MAX_LOG);
  saveLocal();
  recompute();
}

/** Guest attempts waiting in this browser (offered for import after a kid signs in). */
export function localAttempts() {
  local = readLocal(); // another tab may have added some
  return local.log.filter((e) => !isSeed(e)).map(asAttempt);
}

export async function importLocal() {
  const r = await api('POST', 'import', { attempts: localAttempts() });
  clearLocal();
  server = r.progress;
  recompute();
  return r.imported;
}

export function clearLocal() {
  local = { log: [] };
  try {
    store?.removeItem(KEY);
  } catch {
    /* ignore */
  }
  recompute();
}

export const levelOf = (progress, kp) => progress.states[kp]?.level || 'new';

// re-exported for the per-challenge status shape
export { challengeStatus };
