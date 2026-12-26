// Chapter 2's side of the Chapter 1 record (docs/CHAPTER2.md 2.2, 3.2, 11.2). Pure: no DOM, no clock, no randomness.
// Chapter 1 writes profile.legacy.c1 (rules.legacyOf, store.recordLegacy); this module reads it through independent
// knobs, so every one of Chapter 1's end states gives a defined start, and builds Chapter 2's first state from it.
// No text lives here: consequenceLine returns ids with plain arguments, rendered by ch2/story.js.
import { legacyOf as legacyOfC1 } from '../rules.js';
import { validLegacy1 } from '../store.js';
import { battleSeed } from '../setup.js';
import { SYSTEMS, SYSTEM_IDS, LINE, LEVELS, DEFAULT_LEVEL } from './map.js';

/** The legacy knobs and their values (2.2), in table order. */
export const KNOBS = {
  ending: ['well', 'watch', 'closing'],
  stance: ['pact', 'neutral', 'war'],
  chime: [false, true],
  relay: ['shut', 'restored', 'never'],
  wren: ['saved', 'besieged', 'fallen'],
  favour: [0, 1, 2, 3],
  reserves: [0, 1, 2],
  tech: [{ w: 0, a: 0 }, { w: 1, a: 0 }, { w: 0, a: 1 }, { w: 1, a: 1 }],
  medal: ['gold', 'silver', 'bronze'],
};

/** Legacy Draw pips (5.2): The Well +4, Relay Six restored +2, at most +4 in total. */
export const LEGACY_PIPS = { well: 4, restored: 2, cap: 4 };

/**
 * Why a combination of knobs cannot happen, or null (2.2, 3.2 "Choose every detail"): The Watch implies the relay was
 * shut, The Closing implies the Pact, Chime Deep can only be taken in a war.
 */
export function invalidLegacy(L) {
  if (!validLegacy1(L)) return 'shape';
  if (L.ending === 'watch' && L.relay !== 'shut') return 'watch_relay';
  if (L.ending === 'closing' && L.stance !== 'pact') return 'closing_pact';
  if (L.chime && L.stance !== 'war') return 'chime_war';
  return null;
}

/**
 * The record Chapter 2 starts from: Chapter 1's finished state (its own legacyOf) or a stored record. A stored record
 * is used as it is when valid; anything else gives null (then the canon picker opens, 3.1).
 */
export function legacyOf(c1) {
  if (!c1) return null;
  if (c1.phase !== undefined) return legacyOfC1(c1);
  return invalidLegacy(c1) ? null : { ...c1, tech: { ...c1.tech } };
}

/**
 * The three canon histories of 3.2 for a player without a recorded Chapter 1 (source 'chosen': it plays the same, but
 * does not count toward the Long Haul ribbon). The Watch is the suggested one.
 */
export const CANON_IDS = ['watch', 'well', 'closing'];
export const CANON = {
  watch: { ending: 'watch', stance: 'neutral', chime: false, relay: 'shut', wren: 'saved', favour: 1, reserves: 1, tech: { w: 0, a: 0 }, medal: 'silver' },
  well: { ending: 'well', stance: 'war', chime: true, relay: 'restored', wren: 'fallen', favour: 3, reserves: 2, tech: { w: 1, a: 1 }, medal: 'silver' },
  closing: { ending: 'closing', stance: 'pact', chime: false, relay: 'shut', wren: 'saved', favour: 1, reserves: 1, tech: { w: 0, a: 0 }, medal: 'silver' },
};
export const SUGGESTED = 'watch';

/** A canon history as a full record (level and seed added; source 'chosen'). */
export function canonLegacy(id, { level = DEFAULT_LEVEL, seed = 0 } = {}) {
  const c = CANON[id];
  if (!c) throw new Error(`unknown canon history ${id}`);
  return { ...c, tech: { ...c.tech }, level: LEVELS.includes(level) ? level : DEFAULT_LEVEL, seed: seed | 0, source: 'chosen' };
}

/** Every combination of the knobs that can happen (the ~30 end states of 2.2 times the minor knobs), for tests. */
export function allLegacies({ minor = false } = {}) {
  const out = [];
  for (const ending of KNOBS.ending) for (const stance of KNOBS.stance) for (const chime of KNOBS.chime) for (const relay of KNOBS.relay) for (const wren of KNOBS.wren) {
    const favours = minor ? KNOBS.favour : [1];
    for (const favour of favours) {
      const L = { ending, stance, chime, relay, wren, favour, reserves: 1, tech: { w: 0, a: 0 }, medal: 'silver', level: 'standard', seed: 7, source: 'played' };
      if (!invalidLegacy(L)) out.push(L);
    }
  }
  return out;
}

/**
 * The consequence line of a history (3.2), rebuilt from its knobs, as ids for ch2/story.js CONSEQUENCE: one per knob
 * that closes, opens or hardens a road. Every start has at least one (the first is the headline).
 */
export function consequenceLine(L) {
  const out = [];
  const pips = legacyPips(L);
  if (L.ending === 'watch') out.push({ id: 'open' });
  // the Well and a restored relay give one capped total: one line for both (C4 review: two lines read as 8 pips)
  const both = L.ending === 'well' && L.relay === 'restored';
  if (L.ending === 'well') out.push({ id: both ? 'drinking_restored' : 'drinking', pips });
  if (L.stance === 'war') out.push({ id: 'war', chime: !!L.chime });
  if (L.ending === 'closing') out.push({ id: 'closing' });
  else if (L.stance === 'pact') out.push({ id: 'pact' });
  if (L.ending === 'watch') out.push({ id: 'hale' });
  if (L.relay === 'restored' && !both) out.push({ id: 'restored', pips });
  if (L.relay === 'shut') out.push({ id: 'proof' });
  if (L.wren === 'fallen') out.push({ id: 'beacon' });
  else if (L.wren === 'besieged') out.push({ id: 'strand_late' });
  if (L.ending === 'well' && L.stance === 'war') out.push({ id: 'measure_hard' });
  if (!out.length) out.push({ id: 'open' });
  return out;
}

/** The legacy Draw pips of a history (5.2), capped. */
export function legacyPips(L) {
  return Math.min(LEGACY_PIPS.cap, (L.ending === 'well' ? LEGACY_PIPS.well : 0) + (L.relay === 'restored' ? LEGACY_PIPS.restored : 0));
}

/** Chapter 2's campaign seed from Chapter 1's (2.2: a hash of the Chapter 1 seed and 2). */
export const chapterSeed = (c1seed) => battleSeed(c1seed | 0, 2, 'deepdraw');

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Chapter 2's first state (save format of 11.4) from a history, before the Proving (phase 'proving', turn 0).
 * `seed`: the campaign seed (chapterSeed of a recorded legacy, or the client's draw for a chosen history); `level`:
 * the difficulty, preselected from the legacy. Every knob of 2.2 lands here or is read later from state.legacy.
 */
export function startState(legacy, seed, level) {
  const L = legacyOf(legacy);
  if (!L) throw new Error('startState: not a valid Chapter 1 record');
  const lvl = LEVELS.includes(level) ? level : LEVELS.includes(L.level) ? L.level : DEFAULT_LEVEL;
  const sys = {};
  for (const id of SYSTEM_IDS) {
    const d = SYSTEMS[id];
    sys[id] = { owner: d.owner, F: d.F, cmd: d.cmd, doc: d.doc, gar: 0 };
    if (LINE.includes(id)) sys[id].relay = d.owner === 'B' ? 'lit' : null;
  }
  const pips = legacyPips(L);
  let favour = clamp(L.favour | 0, 1, 3);
  if (L.ending === 'well') favour = Math.min(3, favour + 1);
  const war = L.stance === 'war';
  const strand = L.wren === 'saved' ? 1 : L.wren === 'besieged' ? 3 : null; // the turn Strand arrives (fallen: The Beacon)
  return {
    v: 1, chapter: 2, seed: seed | 0, level: lvl, phase: 'proving', turn: 0,
    legacy: { ...L, tech: { ...L.tech } },
    sys,
    draw: { level: Math.floor(pips / 8), pips: pips % 8 },
    cores: 2 + (L.medal === 'gold' ? 1 : 0),
    proof: L.relay === 'shut' ? 1 : 0,
    workshop: { done: ['fitters'], boughtTurn: null },
    up: { w: clamp(L.tech.w | 0, 0, 2), a: clamp(L.tech.a | 0, 0, 2) },
    favour, reserves: (L.reserves | 0) > 0 ? 2 : 1, board: 'board',
    voices: {
      burl: { spoke: false, trust: 0, compact: false, hostUsed: false, closed: false, bonus: L.ending === 'closing' ? 1 : 0 },
      orune: { spoke: false, trust: war ? -1 : 0, compact: false, hostUsed: false, closed: false, hostile: war, since: war ? 1 : null, warBonus: war },
    },
    patience: { have: false, hull: 100, dock: 0, battles: 0, flown: false, refits: [], lost: 0, joined: null, deployed: false },
    detachment: { have: false, at: 'landing', rest: 0, arrives: strand, used: false },
    recon: { sys: null, until: -1, grounded: -1, turn: -1 },
    requests: [],
    pending: { strikes: [], skipNext: false, waiting: [] },
    raids: {},
    battle: null,
    flags: {
      act: 1, ledger: null, hearing: null, ending: null, beacon: L.wren === 'fallen' ? 'lost' : null, beaconLosses: 0, testimony: false,
      plumb: 'besieged', files: false, depot: false, relayPending: null, ledgerPending: false, refitPending: false, hearingDue: false,
      mutinyTurn: null, act2Turn: null, act3Turn: null, desperate: false, offered: [], requestsDone: [], lineFirst: null, cullet: false,
    },
    record: { battles: 0, defeats: 0, streak: 0, reliefs: 0, restarts: 0, lowest: null, finalTurn: null, patienceLost: 0, struck: 0 },
    seen: { beats: ['undertow'], tags: [] },
    report: null,
  };
}
