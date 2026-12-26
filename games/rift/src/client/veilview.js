// Lie low on the client (docs/AUTOMATION.md 4.4, milestone H1): the texts (card lines, the shimmer's hover and hold text,
// the one-time tip), the saved tip flag, and the reveal-ring watch. Pure (no DOM), so Node tests read the same strings.
// The sim's rule lives in src/sim/veil.js; every client site (render, picking, minimap, range rings, cast aim, sounds,
// alerts and the campaign director) asks seenBy(game, e, seat) from there.
import { TYPES } from '../sim/data.js';
import { TPS } from '../sim/math.js';
import { LIE, VEIL, seenBy, lyingLow, auraOf } from '../sim/veil.js';

export { seenBy, lyingLow, LIE, VEIL };

/** the hover (mouse) and hold (touch) text of an enemy shimmer: a hidden enemy in a tile the seat sees */
export const SHIMMER_TITLE = 'Lying low';
export const SHIMMER_TEXT = 'Lying low. Towers, main buildings, Fitters, Grafters and Cantors reveal it.';
export const SHIMMER_MORE = 'Anything of yours within 3 tiles reveals it too, and it shows itself when it fires.';

/** the reveal rule, worded the same on the card, the tip, the Hold tooltip and How to play (gameplay review H1 6) */
export const REVEAL = 'hidden until it moves, fires, casts or is hit';
const REVEAL_THEY = 'hidden until they move, fire, cast or are hit';

/** the reveal ring's life (ms) */
export const RING_MS = 2000;

/**
 * The status line of an own or allied unit's card while it is tracked (a unit on Hold that can lie low), or ''.
 * game.tick is read for the time left before it hides.
 */
export function veilLine(game, e, seat) {
  if (!e.stillSince || seat < 0 || !game.players[seat] || game.players[seat].team !== game.players[e.owner].team) return '';
  if (lyingLow(e)) return e.owner === seat ? `Lying low: ${REVEAL}` : 'Lying low';
  const left = Math.max(1, Math.ceil((e.stillSince + VEIL.still - game.tick) / TPS));
  return `Lies low in ${left} s if it stays still`;
}

/** the card line of a structure or caster that detects units lying low (Deep Tier games), or '' */
export function detectLine(game, e) {
  if (game.tech !== 'deep' || e.owner < 0) return '';
  const T = TYPES[e.t];
  if (auraOf(e.t)) return ''; // the caster's trait line says it
  if (T.kind === 'building' && e.done && T.tags.includes('tower')) return `Reveals units lying low within ${VEIL.tower} tiles`;
  if (T.kind === 'building' && e.done && T.tags.includes('hub')) return `Reveals units lying low within ${VEIL.hub} tiles`;
  return '';
}

/** the one-time tip, the first time a unit of yours lies low: "Your Riflemen on Hold are lying low: ..." */
export function tipText(t) {
  return `Your ${plural(t)} on Hold are lying low: ${REVEAL_THEY}.`;
}
/** a type's name in the plural ("Riflemen", "Spitters") */
function plural(t) {
  const n = TYPES[t] ? TYPES[t].name : 'unit';
  return /man$/.test(n) ? n.replace(/man$/, 'men') : `${n}s`;
}

/** the Hold tooltip line for the given selection, or '' (Classic, or nothing selected can lie low). It names the
 *  selection's own types that lie low (never another faction's), then the rule: "Riflemen and Fitters lie low after
 *  5 s on Hold (ranged units with a reach of 4 tiles or more and 2 supply or less, not workers): hidden until ..." */
export function holdTip(game, units) {
  if (game.tech !== 'deep') return '';
  const ts = [...new Set(units.filter((e) => LIE.has(e.t)).map((e) => e.t))];
  if (!ts.length) return '';
  const ns = ts.map(plural);
  const list = ns.length === 1 ? ns[0] : `${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`;
  return `${list} lie low after 5 s on Hold (ranged units with a reach of 4 tiles or more and 2 supply or less, not workers): ${REVEAL_THEY}.`;
}

/** the tip flag, saved in rift.veil.v1 ({ tip }) */
export const VEIL_KEY = 'rift.veil.v1';
export function loadVeilPrefs(storage) {
  try { const p = JSON.parse((storage && storage.getItem(VEIL_KEY)) || '{}'); return { tip: p.tip === true }; } catch { return { tip: false }; }
}
export function saveVeilPrefs(storage, p) {
  const v = { tip: p.tip === true };
  try { if (storage) storage.setItem(VEIL_KEY, JSON.stringify(v)); } catch { /* private mode */ }
  return v;
}

/**
 * The reveal watch (the dashed ring for 2 s): call each frame with every enemy unit that is tracked or just came out
 * of hiding; returns the ids that turned from hidden to seen since the last call (and are in a tile the seat sees).
 * state: a Map kept by the caller (id -> hidden last frame).
 */
export function revealed(game, seat, ents, visibleAt, state) {
  const out = [];
  const keep = new Set();
  for (const e of ents) {
    const hid = !seenBy(game, e, seat);
    keep.add(e.id);
    if (state.get(e.id) === true && !hid && visibleAt(e.x, e.y)) out.push(e.id);
    state.set(e.id, hid);
  }
  for (const id of state.keys()) if (!keep.has(id)) state.delete(id);
  return out;
}

/**
 * The events this seat's effects may draw (H1): an automatic heal (Weld, Refrain: they do not reveal) whose healer or
 * target is an enemy hidden from the seat is left out, or its beam would point at the hidden unit. Returns `evs` itself
 * when nothing is dropped (the common case: no allocation).
 */
export function veilEvents(game, seat, evs) {
  const hid = (id) => { const e = id ? game.byId.get(id) : null; return !!e && !!e.veil && !seenBy(game, e, seat); };
  const drop = (ev) => ev.k === 'heal' && (hid(ev.id) || hid(ev.tid));
  return evs.some(drop) ? evs.filter((ev) => !drop(ev)) : evs;
}

/** a unit's shimmer flicker (0..1) at time `now` (ms): a slow pulse offset by id, so a group does not blink at once */
export const shimmerAlpha = (id, now) => 0.26 + 0.1 * Math.sin(now / 420 + id * 1.7);
