// Campaign persistence (docs/CAMPAIGN.md 4.16, 5.6, 7.6) through an injected { get, set, remove } store, so tests run
// without localStorage. Three keys for Chapter 1:
//   rift.campaign.v1         the campaign (rules.js state), written after every state change
//   rift.campaign.battle.v1  the battle in progress: { setup, seat, log, ticks, hash, build, ... } (5.6)
//   rift.profile.v1          what belongs to the player, not to one campaign: seen tips, tutorial done, comms setting,
//                            the difficulty last picked for a new campaign (level), the record of how each chapter
//                            ended (legacy.c1, legacy.c2) and the chapter played last (lastChapter; docs/CHAPTER2.md
//                            3.1, 11.4)
// Each chapter has its own campaign and battle keys (createStore(io, chapter), docs/CHAPTER2.md 11.2): both chapters
// can be in progress at once, and resetting one never touches the other's keys. The profile is shared.
// Nothing here throws on bad data: a missing, corrupt or unknown-version entry loads as null (the profile as its
// defaults), and the caller starts a new campaign. A refused write (quota) returns false.
import { SYSTEM_IDS, LEVELS, lowerLevel } from './map.js';
import { newCampaign, legacyOf } from './rules.js';

// The key names keep their first version so a save from an older build is found; the version inside is what counts.
export const KEYS = { campaign: 'rift.campaign.v1', battle: 'rift.campaign.battle.v1', profile: 'rift.profile.v1' };
/** Chapter 2's keys (docs/CHAPTER2.md 11.4), named here too so the title screen can see a Chapter 2 save without
 *  loading Chapter 2's part of the client (ch2/store.js re-exports them). */
export const KEYS2 = { campaign: 'rift.campaign2.v1', battle: 'rift.campaign2.battle.v1' };
/** Each chapter's campaign and battle keys. */
export const CHAPTER_KEYS = { 1: { campaign: KEYS.campaign, battle: KEYS.battle }, 2: KEYS2 };
/** Version of the campaign entry. 2: difficulty levels (4.18) in place of the Assist setting. */
export const CAMPAIGN_VERSION = 2;
/** Version of the battle and profile entries (unchanged since the first release). */
export const VERSION = 1;

/** A browser adapter: createStore(browserStorage(localStorage)). */
export function browserStorage(ls) {
  return { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v), remove: (k) => ls.removeItem(k) };
}

/** An in-memory adapter for tests and headless runs. `fail(key)` may return true to simulate a refused write. */
export function memoryStorage(init = {}, fail = null) {
  const m = new Map(Object.entries(init));
  return {
    get: (k) => (m.has(k) ? m.get(k) : null),
    set: (k, v) => { if (fail && fail(k, v)) throw new Error('QuotaExceededError'); m.set(k, String(v)); },
    remove: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
}

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isInt = (n) => Number.isInteger(n);

export const PROFILE_DEFAULTS = { v: 1, tips: [], tutorialDone: false, comms: 'all' };
const COMMS = ['all', 'story', 'off'];
/** the chapters a profile's lastChapter may name */
export const CHAPTERS = [1, 2];

/**
 * Bring a stored campaign to the current version, or null if it cannot be used. Missing optional fields (added by
 * rules.js after a save was written) are filled from a fresh campaign. Structural checks only (every system, integer
 * counters): a broken save starts over instead of crashing.
 * Version 1 -> 2 (4.18): the Assist setting becomes a level. Assist on is Easy. Assist off is Hard, the campaign the
 * save was being played on (the player can lower it in the menu). record.assisted becomes record.lowest: 'easy' if
 * Assist was ever on, else 'hard' once a battle was fought.
 */
export function migrate(raw) {
  if (!isObj(raw) || (raw.v !== 1 && raw.v !== CAMPAIGN_VERSION)) return null;
  if (raw.v === 1) raw = fromV1(raw);
  if (!isObj(raw.sys) || !SYSTEM_IDS.every((id) => isObj(raw.sys[id]) && typeof raw.sys[id].owner === 'string')) return null;
  if (!isInt(raw.turn) || !isInt(raw.seed) || typeof raw.phase !== 'string') return null;
  const base = newCampaign(raw.seed);
  const s = { ...base, ...raw };
  for (const k of ['bloom', 'accord', 'tech', 'pending', 'flags', 'record', 'seen']) s[k] = { ...base[k], ...(isObj(raw[k]) ? raw[k] : {}) };
  if (!Array.isArray(s.pending.strikes)) s.pending.strikes = [];
  if (!Array.isArray(s.seen.beats)) s.seen.beats = base.seen.beats.slice();
  for (const id of SYSTEM_IDS) s.sys[id] = { ...base.sys[id], ...raw.sys[id] };
  if (!isInt(s.reserves) || !isInt(s.favour) || !isInt(s.bloom.level) || !isInt(s.bloom.pips)) return null;
  if (!LEVELS.includes(s.level)) s.level = base.level;
  if (s.record.lowest !== null && !LEVELS.includes(s.record.lowest)) s.record.lowest = null;
  return s;
}

/** a version 1 campaign as version 2 (see migrate) */
function fromV1(raw) {
  const { assist, ...rest } = raw;
  const rec = isObj(raw.record) ? { ...raw.record } : {};
  const assisted = !!rec.assisted;
  delete rec.assisted;
  const level = assist ? 'easy' : 'hard';
  const fought = isInt(rec.battles) && rec.battles > 0;
  rec.lowest = assisted ? lowerLevel('easy', fought ? 'hard' : null) : fought ? 'hard' : null;
  return { ...rest, v: CAMPAIGN_VERSION, level, record: rec };
}

function parse(text) {
  if (typeof text !== 'string' || !text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

/**
 * The record Chapter 1 leaves for Chapter 2 (docs/CHAPTER2.md 2.2, 11.4), as rules.legacyOf makes it, or false when
 * `L` is not one: every knob present with a known value. A record that fails this is dropped on load.
 */
export function validLegacy1(L) {
  if (!isObj(L)) return false;
  const one = (v, list) => list.includes(v);
  const lvl = (v, hi) => isInt(v) && v >= 0 && v <= hi;
  return one(L.ending, ['well', 'watch', 'closing']) && one(L.stance, ['pact', 'neutral', 'war']) && typeof L.chime === 'boolean'
    && one(L.relay, ['shut', 'restored', 'never']) && one(L.wren, ['saved', 'besieged', 'fallen']) && lvl(L.favour, 9) && lvl(L.reserves, 99)
    && isObj(L.tech) && lvl(L.tech.w, 2) && lvl(L.tech.a, 2) && one(L.medal, ['gold', 'silver', 'bronze']) && LEVELS.includes(L.level)
    && isInt(L.seed) && one(L.source, ['played', 'chosen']);
}

/**
 * Chapter 1's keys and save rules: the default of createStore. A chapter is { id, keys: { campaign, battle },
 * version, migrate(raw) -> state | null, newCampaign(seed) }; Chapter 2 passes its own (docs/CHAPTER2.md 11.4).
 */
export const CHAPTER1 = { id: 1, keys: { campaign: KEYS.campaign, battle: KEYS.battle }, version: CAMPAIGN_VERSION, migrate, newCampaign };

/**
 * createStore({ get, set, remove }, chapter = CHAPTER1) ->
 *   load()               the campaign or null (none, corrupt, unknown version)
 *   loadOrNew(seed)      the campaign, or newCampaign(seed) when there is none usable (fresh: true)
 *   save(state)          true, or false when the write was refused
 *   reset()              removes this chapter's campaign and battle in progress (the profile and the other chapter stay)
 *   loadBattle() / saveBattle(entry) / clearBattle()   the battle in progress (5.6); a refused write removes it
 *   loadProfile() / saveProfile(profile)               the profile, always a valid object
 */
export function createStore(io, chapter = CHAPTER1) {
  const ch = chapter;
  const read = (k) => { try { return io.get(k); } catch { return null; } };
  const write = (k, v) => { try { io.set(k, JSON.stringify(v)); return true; } catch { return false; } };
  const drop = (k) => { try { io.remove(k); } catch { /* nothing to do */ } };

  const load = () => ch.migrate(parse(read(ch.keys.campaign)));
  return {
    chapter: ch.id,
    load,
    loadOrNew(seed) {
      const s = load();
      return s ? { state: s, fresh: false } : { state: ch.newCampaign(seed), fresh: true };
    },
    save: (state) => write(ch.keys.campaign, { ...state, v: ch.version }),
    reset() { drop(ch.keys.campaign); drop(ch.keys.battle); },

    loadBattle() {
      const b = parse(read(ch.keys.battle));
      if (!isObj(b) || b.v !== VERSION || !isObj(b.setup) || !Array.isArray(b.log) || !isInt(b.ticks)) return null;
      return b;
    },
    saveBattle(entry) {
      if (write(ch.keys.battle, { v: VERSION, ...entry })) return true;
      drop(ch.keys.battle); // 5.6: a refused write falls back to a restart
      return false;
    },
    clearBattle: () => drop(ch.keys.battle),

    loadProfile() {
      const p = parse(read(KEYS.profile));
      const out = { ...PROFILE_DEFAULTS, tips: [] };
      if (!isObj(p) || p.v !== VERSION) return out;
      if (Array.isArray(p.tips)) out.tips = p.tips.filter((t) => typeof t === 'string');
      out.tutorialDone = !!p.tutorialDone;
      if (COMMS.includes(p.comms)) out.comms = p.comms;
      for (const [k, v] of Object.entries(p)) if (!(k in out)) out[k] = v; // keep fields other modules add
      // the first release's Assist preference (4.18): on becomes the Easy level preselected for a new campaign; the
      // old key is dropped, so the next save no longer carries it
      if (!LEVELS.includes(out.level) && p.assist === true) out.level = 'easy';
      delete out.assist;
      // Chapter 2 (docs/CHAPTER2.md 11.4): the chapter records and the chapter played last, only when present and
      // valid (a profile from before Chapter 2 loads exactly as it did)
      if ('legacy' in out) {
        const L = isObj(out.legacy) ? out.legacy : {};
        out.legacy = { c1: validLegacy1(L.c1) ? L.c1 : null, c2: isObj(L.c2) ? L.c2 : null };
      }
      if ('lastChapter' in out && !CHAPTERS.includes(out.lastChapter)) delete out.lastChapter;
      return out;
    },
    saveProfile: (profile) => write(KEYS.profile, { ...PROFILE_DEFAULTS, ...profile, v: VERSION }),
  };
}

/**
 * Write Chapter 1's record (docs/CHAPTER2.md 2.2, 11.2) into the profile from a finished campaign (phase 'done'):
 * at the decision, before a finished save is reset, and once when a finished save is loaded (the backfill for runs
 * finished before Chapter 2 existed). Writes only when the record differs from the stored one, so calling it again
 * is free. Returns true when it wrote.
 */
export function recordLegacy(store, state) {
  const L = legacyOf(state);
  if (!L) return false;
  const prof = store.loadProfile();
  const old = prof.legacy && prof.legacy.c1;
  if (old && JSON.stringify(old) === JSON.stringify(L)) return false;
  return store.saveProfile({ ...prof, legacy: { c1: L, c2: (prof.legacy && prof.legacy.c2) || null } });
}

/** Mark `chapter` as the one played last (Continue on the title screen picks it, docs/CHAPTER2.md 3.1). Writes only
 *  when it changes. */
export function touchChapter(store, chapter) {
  if (!CHAPTERS.includes(chapter)) return false;
  const prof = store.loadProfile();
  if (prof.lastChapter === chapter) return false;
  return store.saveProfile({ ...prof, lastChapter: chapter });
}

/**
 * What the title screen and the chapter select show of a chapter's save without loading that chapter's rules (C4):
 * { chapter, turn, phase, act, ending } from the raw entry, or null when there is none that looks usable (the
 * chapter's own load() decides for real when it is opened). Never throws.
 */
export function peekCampaign(io, chapter) {
  const keys = CHAPTER_KEYS[chapter];
  if (!keys) return null;
  let raw = null;
  try { raw = parse(io.get(keys.campaign)); } catch { return null; }
  if (!isObj(raw) || !isInt(raw.turn) || typeof raw.phase !== 'string') return null;
  if (chapter === 2 ? raw.v !== 1 || raw.chapter !== 2 : (raw.v !== 1 && raw.v !== CAMPAIGN_VERSION) || raw.chapter === 2) return null;
  const flags = isObj(raw.flags) ? raw.flags : {};
  return { chapter, turn: raw.turn, phase: raw.phase, act: isInt(flags.act) ? flags.act : 1, ending: typeof flags.ending === 'string' ? flags.ending : null };
}

/**
 * Continue across chapters (docs/CHAPTER2.md 3.1): the chapter played last (profile.lastChapter) when it has a save,
 * else the other chapter with a save, else null. A chapter that is not open (Chapter 2 before its release,
 * src/client/release.js) never continues. Returns { chapter, keys } (keys: that chapter's campaign and battle keys,
 * so the battle in progress is read from the right one) or null.
 *   has: { 1: bool, 2: bool } (a save exists); open: { 2: bool }
 */
export function continueChapter({ lastChapter = null, has = {}, open = {} } = {}) {
  const ok = (c) => !!has[c] && (c === 1 || !!open[c]);
  const pick = ok(lastChapter) ? lastChapter : ok(1) ? 1 : ok(2) ? 2 : null;
  return pick ? { chapter: pick, keys: CHAPTER_KEYS[pick] } : null;
}
