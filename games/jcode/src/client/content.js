// Challenge content (public/content.json, compiled from content/*.yaml by build.mjs; no solutions in it).
import { useEffect, useState } from 'preact/hooks';

let data = null;
let loading = null;
const subs = new Set();

export function loadContentData(url = __CONTENT_URL__) {
  loading ??= fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`content: HTTP ${r.status}`);
      return r.json();
    })
    .then((d) => {
      data = index(d);
      subs.forEach((f) => f(data));
      return data;
    })
    .catch((e) => {
      loading = null; // allow a retry
      throw e;
    });
  return loading;
}

/** Add lookups: kp id → kp (with .unit), challenge id → kp, and the whole course in order. */
export function index(d) {
  const kps = new Map();
  const kpOf = new Map();
  const order = [];
  for (const u of d.units) {
    for (const k of u.kps) {
      kps.set(k.id, { ...k, unit: u });
      for (const c of k.challenges) {
        kpOf.set(c, k.id);
        order.push(c);
      }
    }
  }
  return { ...d, kps, kpOf, order };
}

/** null while loading; {error} if it failed. */
export function useContent() {
  const [d, setD] = useState(data);
  const [error, setError] = useState(null);
  useEffect(() => {
    subs.add(setD);
    if (data) setD(data); // loaded between the first render and now
    else loadContentData().catch(setError);
    return () => subs.delete(setD);
  }, []);
  return error ? { error } : d;
}
