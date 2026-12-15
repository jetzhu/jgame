// Coach marks for players who skip the tutorial (docs/TOUCH.md 4.5): three one-time bubbles that teach the touch
// gestures in the first touch skirmishes. Pure apart from the storage helpers (an injected localStorage-like object),
// so the pacing is tested in Node (test/coach.test.js).
//
//   const coach = createCoach({ seen: prefs.coach, campaign });
//   coach.update(now)  -> the mark to show ({ id, text }) or null; call it every so often with the battle clock
//   coach.done(id)     the player did it (shown or not): it never shows again; true when this was news
//   coach.dismiss()    the ✕ on the bubble: the current mark counts as seen
//   coach.seen()       the ids to store (rift.touch.v1 coach)
// Rules: marks come in order, one at a time, never in the first 10 s of a battle, at most one every 20 s, never in a
// campaign battle (the tutorial and the touch tip cover the same ground), and a seen mark never returns.

export const COACH_MARKS = [
  { id: 1, text: 'Hold the ground until the ring fills, then drag: select several.' },
  { id: 2, text: 'Hold any unit or building: details.' },
  { id: 3, text: 'Tap with two fingers: clear the selection.' },
];
export const COACH_FIRST_MS = 10000;
export const COACH_GAP_MS = 20000;
const IDS = new Set(COACH_MARKS.map((m) => m.id));

export function createCoach({ seen = [], campaign = false } = {}) {
  const S = new Set((Array.isArray(seen) ? seen : []).filter((n) => IDS.has(n)));
  let start = null;
  let lastShown = -Infinity;
  let cur = null;
  return {
    update(now) {
      if (campaign) return null;
      if (start === null) start = now;
      if (cur) return cur;
      if (now - start < COACH_FIRST_MS || now - lastShown < COACH_GAP_MS) return null;
      const next = COACH_MARKS.find((m) => !S.has(m.id));
      if (!next) return null;
      cur = next;
      lastShown = now;
      return cur;
    },
    done(id) {
      if (!IDS.has(id)) return false;
      const fresh = !S.has(id);
      S.add(id);
      if (cur && cur.id === id) cur = null;
      return fresh;
    },
    dismiss() {
      if (!cur) return false;
      S.add(cur.id);
      cur = null;
      return true;
    },
    current() { return cur; },
    seen() { return [...S].sort((a, b) => a - b); },
    finished() { return S.size >= IDS.size; },
  };
}

/** Touch preferences (rift.touch.v1): { coach: [ids] }. Never throws (private mode, a full quota). */
export const TOUCH_KEY = 'rift.touch.v1';
export function loadTouchPrefs(storage) {
  try {
    const v = JSON.parse((storage && storage.getItem(TOUCH_KEY)) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}
export function saveTouchPrefs(storage, prefs) {
  try { if (storage) storage.setItem(TOUCH_KEY, JSON.stringify(prefs)); } catch { /* not stored */ }
}
