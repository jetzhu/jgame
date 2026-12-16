// Campaign persistence (docs/CAMPAIGN.md 4.16, 5.6, 7.6) through an injected { get, set, remove } store, so tests run
// without localStorage. Three keys:
//   rift.campaign.v1         the campaign (rules.js state), written after every state change
//   rift.campaign.battle.v1  the battle in progress: { setup, seat, log, ticks, hash, build, ... } (5.6)
//   rift.profile.v1          what belongs to the player, not to one campaign: seen tips, tutorial done, comms setting,
//                            the difficulty last picked for a new campaign (level)
// Nothing here throws on bad data: a missing, corrupt or unknown-version entry loads as null (the profile as its
// defaults), and the caller starts a new campaign. A refused write (quota) returns false.
import { SYSTEM_IDS, LEVELS, lowerLevel } from './map.js';
import { newCampaign } from './rules.js';

// The key names keep their first version so a save from an older build is found; the version inside is what counts.
export const KEYS = { campaign: 'rift.campaign.v1', battle: 'rift.campaign.battle.v1', profile: 'rift.profile.v1' };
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
 * createStore({ get, set, remove }) ->
 *   load()               the campaign or null (none, corrupt, unknown version)
 *   loadOrNew(seed)      the campaign, or newCampaign(seed) when there is none usable (fresh: true)
 *   save(state)          true, or false when the write was refused
 *   reset()              removes the campaign and the battle in progress (the profile stays)
 *   loadBattle() / saveBattle(entry) / clearBattle()   the battle in progress (5.6); a refused write removes it
 *   loadProfile() / saveProfile(profile)               the profile, always a valid object
 */
export function createStore(io) {
  const read = (k) => { try { return io.get(k); } catch { return null; } };
  const write = (k, v) => { try { io.set(k, JSON.stringify(v)); return true; } catch { return false; } };
  const drop = (k) => { try { io.remove(k); } catch { /* nothing to do */ } };

  const load = () => migrate(parse(read(KEYS.campaign)));
  return {
    load,
    loadOrNew(seed) {
      const s = load();
      return s ? { state: s, fresh: false } : { state: newCampaign(seed), fresh: true };
    },
    save: (state) => write(KEYS.campaign, { ...state, v: CAMPAIGN_VERSION }),
    reset() { drop(KEYS.campaign); drop(KEYS.battle); },

    loadBattle() {
      const b = parse(read(KEYS.battle));
      if (!isObj(b) || b.v !== VERSION || !isObj(b.setup) || !Array.isArray(b.log) || !isInt(b.ticks)) return null;
      return b;
    },
    saveBattle(entry) {
      if (write(KEYS.battle, { v: VERSION, ...entry })) return true;
      drop(KEYS.battle); // 5.6: a refused write falls back to a restart
      return false;
    },
    clearBattle: () => drop(KEYS.battle),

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
      return out;
    },
    saveProfile: (profile) => write(KEYS.profile, { ...PROFILE_DEFAULTS, ...profile, v: VERSION }),
  };
}
