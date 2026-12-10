// Progress kept in this browser until accounts arrive (M3), which will import it and replace the simple levels
// below with the mastery model. Pure helpers are exported for tests.
import { useEffect, useState } from 'preact/hooks';

const KEY = 'jcode.progress.v1';
const MAX_LOG = 300;
const subs = new Set();

export const emptyProgress = () => ({ c: {}, tags: {}, log: [] });

function read(storage) {
  try {
    return { ...emptyProgress(), ...JSON.parse(storage.getItem(KEY) || 'null') };
  } catch {
    return emptyProgress();
  }
}

let store = typeof localStorage === 'undefined' ? null : localStorage;
let state = store ? read(store) : emptyProgress();

/** For tests: use another storage object. */
export function _useStorage(s) {
  store = s;
  state = read(s);
}

function save(next) {
  state = next;
  try {
    store?.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: progress stays for this visit only */
  }
  subs.forEach((f) => f(next));
}

/**
 * Record one attempt. outcome: 'solved' | 'wrong' | 'revealed'. tags: misconceptions detected (wrong only).
 * A challenge counts as "first try" if it was solved on the first attempt without hints.
 */
export function record(id, outcome, { tags = [], hints = 0 } = {}) {
  const prev = state.c[id] || { tries: 0, solved: false, first: false, hints: 0, revealed: false };
  const c = { ...prev, tries: prev.tries + 1, hints: Math.max(prev.hints, hints) };
  if (outcome === 'solved' && !prev.solved) {
    c.solved = true;
    c.first = prev.tries === 0 && hints === 0 && !prev.revealed;
  }
  if (outcome === 'revealed') c.revealed = true;
  const tagCounts = { ...state.tags };
  for (const t of tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
  const log = [...state.log, { id, o: outcome, tags, h: hints, at: Date.now() }].slice(-MAX_LOG);
  save({ ...state, c: { ...state.c, [id]: c }, tags: tagCounts, log });
}

export function getProgress() {
  return state;
}

export function useProgress() {
  const [p, setP] = useState(state);
  useEffect(() => {
    subs.add(setP);
    setP(state);
    return () => subs.delete(setP);
  }, []);
  return p;
}

/**
 * Simple Khan-style level for a KP from its challenges (M3 replaces this with the mastery model):
 *   new: nothing tried · attempted: tried, none solved · familiar: some solved ·
 *   proficient: all solved · mastered: all solved and at least 2/3 of them on the first try.
 */
export function kpLevel(challengeIds, progress) {
  const cs = challengeIds.map((id) => progress.c[id]).filter(Boolean);
  const solved = cs.filter((c) => c.solved).length;
  const first = cs.filter((c) => c.first).length;
  if (!cs.length) return 'new';
  if (!solved) return 'attempted';
  if (solved < challengeIds.length) return 'familiar';
  return first >= Math.ceil((challengeIds.length * 2) / 3) ? 'mastered' : 'proficient';
}

/** The next challenge to do: the first unsolved one after `afterId` in course order, else the first unsolved overall. */
export function nextChallenge(order, progress, afterId) {
  const unsolved = (id) => !progress.c[id]?.solved;
  const start = afterId ? order.indexOf(afterId) + 1 : 0;
  return order.slice(start).find(unsolved) ?? order.slice(0, start).find(unsolved) ?? null;
}
