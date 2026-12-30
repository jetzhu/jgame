// "My programs": the playground's saved programs. A signed-in kid's are kept on their account (api/programs), so
// they follow them to another computer; anyone else's are kept in this browser. Code is saved a moment after the
// kid stops typing, and straight away when the page is hidden or another program is opened.
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from './session.js';
import { exampleCode } from './examples.js';
import { t, getLocale } from './i18n.js';

export const MAX_PROGRAMS = 50;
const SAVE_DELAY_MS = 1200;
const LOCAL_KEY = 'jcode.programs';
const LEGACY_KEY = 'jcode.code.playground'; // the single playground program kept before "My programs"
const currentKey = (who) => `jcode.program.current.${who}`;

const read = (k, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage blocked: kept for this visit */
  }
};

/** Where programs are kept: the kid's account, or this browser. Both answer with whole program records. */
function serverBackend() {
  return {
    list: () => api('GET', 'programs').then((r) => r.programs),
    create: (p) => api('POST', 'programs', p).then((r) => r.program),
    update: (id, patch) => api('PUT', `programs/${id}`, patch).then((r) => r.program),
    remove: (id) => api('DELETE', `programs/${id}`),
    // a save that must still arrive after the page is closed
    beacon: (id, code) =>
      fetch(`api/programs/${id}`, { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }).catch(() => {}),
  };
}

function localBackend() {
  const all = () => read(LOCAL_KEY, []);
  const put = (list) => write(LOCAL_KEY, list);
  return {
    list: async () => all().sort((a, b) => b.updated_at - a.updated_at),
    async create(p) {
      const list = all();
      const rec = { id: Math.max(0, ...list.map((x) => x.id)) + 1, name: p.name, code: p.code ?? '', example: p.example ?? null, updated_at: Date.now() };
      put([...list, rec]);
      return rec;
    },
    async update(id, patch) {
      let out = null;
      put(all().map((x) => (x.id === id ? (out = { ...x, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v != null)), updated_at: Date.now() }) : x)));
      return out;
    },
    async remove(id) {
      put(all().filter((x) => x.id !== id));
    },
    beacon(id, code) {
      this.update(id, { code });
    },
  };
}

/** The code a program goes back to on Start over: its example's, or empty. */
export const startCode = (p) => (p?.example ? (exampleCode(p.example, getLocale()) ?? '') : '');

/** A name not used yet: "Dice roller", then "Dice roller 2", … */
export function freshName(base, list) {
  const taken = new Set(list.map((p) => p.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/**
 * @param who  'guest', or the signed-in kid's id (their programs are on the server)
 * @returns {ready, list, current, status, select, create, rename, remove, setCode, flush}
 *   status: 'saved' | 'saving' | 'unsaved' (a save failed; it is retried) | 'local'
 */
export function usePrograms(who) {
  const store = useRef(who === 'guest' ? localBackend() : serverBackend()).current;
  const [list, setList] = useState(null);
  const [currentId, setCurrentId] = useState(null);
  const [status, setStatus] = useState(who === 'guest' ? 'local' : 'saved');
  const [error, setError] = useState(null);
  const pending = useRef(null); // {id, code} waiting to be saved
  const timer = useRef(null);
  const retry = useRef(null);

  const saveNow = async () => {
    clearTimeout(timer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    if (who !== 'guest') setStatus('saving');
    try {
      await store.update(p.id, { code: p.code });
      if (who !== 'guest') setStatus(pending.current ? 'saving' : 'saved');
    } catch (e) {
      if (e?.code === 'unknown_program') return; // deleted meanwhile (another tab)
      if (!pending.current) pending.current = p;
      setStatus('unsaved');
      clearTimeout(retry.current);
      retry.current = setTimeout(saveNow, 10000);
    }
  };

  useEffect(() => {
    let live = true;
    (async () => {
      let got;
      try {
        got = await store.list();
      } catch (e) {
        if (live) setError(e);
        return;
      }
      if (!got.length) {
        // first visit: one program, with the playground code this browser had before "My programs" if any
        const legacy = localStorage.getItem(LEGACY_KEY);
        got = [await store.create({ name: t('prog.first'), code: legacy ?? exampleCode('hello', getLocale()), example: 'hello' }).catch(() => null)].filter(Boolean);
        if (got.length && legacy != null) localStorage.removeItem(LEGACY_KEY);
      }
      if (!live) return;
      const saved = read(currentKey(who), null);
      setList(got);
      setCurrentId(got.some((p) => p.id === saved) ? saved : (got[0]?.id ?? null));
    })();
    const hide = () => {
      if (document.visibilityState !== 'hidden' || !pending.current) return;
      const p = pending.current;
      pending.current = null;
      clearTimeout(timer.current);
      store.beacon(p.id, p.code);
    };
    addEventListener('visibilitychange', hide);
    addEventListener('pagehide', hide);
    return () => {
      live = false;
      removeEventListener('visibilitychange', hide);
      removeEventListener('pagehide', hide);
      clearTimeout(retry.current);
      saveNow(); // leaving the playground: save what is waiting
    };
  }, []);

  const patchLocal = (id, patch) => setList((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const select = async (id) => {
    await saveNow();
    setCurrentId(id);
    write(currentKey(who), id);
  };

  return {
    ready: list !== null,
    error,
    list: list || [],
    current: list?.find((p) => p.id === currentId) || null,
    status,
    full: (list?.length ?? 0) >= MAX_PROGRAMS,
    select,
    setCode(id, code) {
      patchLocal(id, { code });
      pending.current = { id, code };
      if (who !== 'guest' && status !== 'unsaved') setStatus('saving');
      clearTimeout(timer.current);
      timer.current = setTimeout(saveNow, who === 'guest' ? 300 : SAVE_DELAY_MS);
    },
    async create({ name, code = '', example = null }) {
      await saveNow();
      const p = await store.create({ name: freshName(name, list), code, example });
      setList((l) => [p, ...l]);
      setCurrentId(p.id);
      write(currentKey(who), p.id);
      return p;
    },
    async rename(id, name) {
      const clean = name.trim().slice(0, 40);
      if (!clean) return;
      const p = await store.update(id, { name: clean });
      patchLocal(id, { name: p?.name ?? clean });
    },
    async remove(id) {
      if (pending.current?.id === id) pending.current = null;
      await store.remove(id);
      const rest = list.filter((p) => p.id !== id);
      setList(rest);
      if (currentId === id) {
        const next = rest[0]?.id ?? null;
        setCurrentId(next);
        write(currentKey(who), next);
      }
      return rest;
    },
    flush: saveNow,
  };
}
