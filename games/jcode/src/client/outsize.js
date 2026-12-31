// How much output one run keeps (the learner's choice, remembered in this browser). Past it, the harness keeps the
// start and the end and says how much it skipped in between (_HeadTail in harness.py). Bigger sizes keep more, but a
// console holding millions of characters can make a tablet's page slow, so the largest is capped.
import { useEffect, useState } from 'preact/hooks';

export const OUTPUT_SIZES = [
  { id: 'normal', chars: 100_000 },
  { id: 'more', chars: 500_000 },
  { id: 'most', chars: 2_000_000 },
];
const KEY = 'jcode.outputSize';
const subs = new Set();
let chosen = null; // this page's choice, which also covers a browser that blocks storage

const byId = (id) => OUTPUT_SIZES.find((s) => s.id === id);

/** The current size: {id, chars}. */
export function outputSize() {
  if (chosen) return byId(chosen);
  try {
    return byId(localStorage.getItem(KEY)) || OUTPUT_SIZES[0];
  } catch {
    return OUTPUT_SIZES[0];
  }
}

/** The next size up, or null at the largest. */
export function nextOutputSize(id) {
  const i = OUTPUT_SIZES.findIndex((s) => s.id === id);
  return i >= 0 && i < OUTPUT_SIZES.length - 1 ? OUTPUT_SIZES[i + 1] : null;
}

export function setOutputSize(id) {
  if (!byId(id)) return;
  chosen = id;
  try {
    if (id === OUTPUT_SIZES[0].id) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, id);
  } catch {
    /* not remembered after a reload, but used on this page */
  }
  subs.forEach((f) => f(byId(id)));
}

// A size picked in another tab shows here too (and is what the next run here uses).
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== KEY) return;
  chosen = null;
  const size = outputSize();
  subs.forEach((f) => f(size));
});

export function useOutputSize() {
  const [size, setSize] = useState(outputSize);
  useEffect(() => {
    subs.add(setSize);
    setSize(outputSize());
    return () => subs.delete(setSize);
  }, []);
  return size;
}

/** 100000 -> "100,000" */
export const formatChars = (n) => n.toLocaleString();
