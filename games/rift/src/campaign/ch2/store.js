// Chapter 2's save rules (docs/CHAPTER2.md 11.4): its own campaign and battle keys, passed to the shared
// createStore(io, chapter) of ../store.js, so both chapters can be in progress at once and resetting one never touches
// the other. Pure: no DOM, no clock.
import { createStore, VERSION, KEYS2 } from '../store.js';
import { SYSTEM_IDS, LEVELS } from './map.js';
import { startState, legacyOf, canonLegacy, SUGGESTED, invalidLegacy } from './legacy.js';
import { legacyOf2 } from './rules.js';

export { KEYS2 }; // defined in ../store.js, so the title screen can peek without this chunk
export const CAMPAIGN2_VERSION = 1;
export { VERSION };

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isInt = (n) => Number.isInteger(n);

/**
 * A stored Chapter 2 campaign, or null if it cannot be used: version 1, chapter 2, the 16 Chapter 2 systems, integer
 * counters and a valid legacy. Missing optional fields are filled from a fresh campaign of the same legacy and seed.
 */
export function migrate2(raw) {
  if (!isObj(raw) || raw.v !== CAMPAIGN2_VERSION || raw.chapter !== 2) return null;
  if (!isObj(raw.sys) || !SYSTEM_IDS.every((id) => isObj(raw.sys[id]) && typeof raw.sys[id].owner === 'string')) return null;
  if (Object.keys(raw.sys).length !== SYSTEM_IDS.length) return null;
  if (!isInt(raw.turn) || !isInt(raw.seed) || typeof raw.phase !== 'string') return null;
  if (!isObj(raw.legacy) || invalidLegacy(raw.legacy)) return null;
  const base = startState(raw.legacy, raw.seed, LEVELS.includes(raw.level) ? raw.level : raw.legacy.level);
  const s = { ...base, ...raw };
  for (const k of ['draw', 'workshop', 'voices', 'patience', 'detachment', 'recon', 'pending', 'flags', 'record', 'seen', 'up']) {
    s[k] = { ...base[k], ...(isObj(raw[k]) ? raw[k] : {}) };
  }
  for (const who of ['burl', 'orune']) s.voices[who] = { ...base.voices[who], ...(isObj(s.voices[who]) ? s.voices[who] : {}) };
  for (const id of SYSTEM_IDS) s.sys[id] = { ...base.sys[id], ...raw.sys[id] };
  if (!Array.isArray(s.pending.strikes)) s.pending.strikes = [];
  if (!Array.isArray(s.pending.waiting)) s.pending.waiting = [];
  if (!Array.isArray(s.requests)) s.requests = [];
  if (!Array.isArray(s.workshop.done)) s.workshop.done = base.workshop.done.slice();
  if (!Array.isArray(s.patience.refits)) s.patience.refits = [];
  if (!Array.isArray(s.seen.beats)) s.seen.beats = base.seen.beats.slice();
  if (!Array.isArray(s.seen.tags)) s.seen.tags = [];
  for (const k of ['cores', 'proof', 'favour', 'reserves']) if (!isInt(s[k])) return null;
  if (!isInt(s.draw.level) || !isInt(s.draw.pips)) return null;
  if (!LEVELS.includes(s.level)) s.level = base.level;
  if (!['board', 'charter', 'mutiny'].includes(s.board)) return null;
  return s;
}

/** A new Chapter 2 campaign for the store's loadOrNew: the suggested canon start (the picker passes its own legacy). */
export function newCampaign2Default(seed) {
  return startState(canonLegacy(SUGGESTED), seed | 0, canonLegacy(SUGGESTED).level);
}

export const CHAPTER2 = { id: 2, keys: KEYS2, version: CAMPAIGN2_VERSION, migrate: migrate2, newCampaign: newCampaign2Default };

/** createStore with Chapter 2's keys. */
export const createStore2 = (io) => createStore(io, CHAPTER2);

/** Chapter 1's record from the shared profile, or null (the picker's "Your Chapter 1" row). */
export function chapterOneRecord(store) {
  const p = store.loadProfile();
  return p.legacy && p.legacy.c1 ? legacyOf(p.legacy.c1) : null;
}

/** Write Chapter 2's record (profile.legacy.c2) from a finished campaign; only when it differs. Returns true when it wrote. */
export function recordLegacy2(store, state) {
  const L = legacyOf2(state);
  if (!L) return false;
  const prof = store.loadProfile();
  const old = prof.legacy && prof.legacy.c2;
  if (old && JSON.stringify(old) === JSON.stringify(L)) return false;
  return store.saveProfile({ ...prof, legacy: { c1: (prof.legacy && prof.legacy.c1) || null, c2: L } });
}
