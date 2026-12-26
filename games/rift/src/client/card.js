// The command card's slots (docs/TOUCH.md 4.2, 5.4, 8.2): which button sits in which of the 15 slots for a
// selection. Pure apart from the `act` closures, which call the controller (GameUI) only when a button is pressed,
// so Node tests can list the slots of every faction and selection without a DOM (test/card-slots.test.js).
// Hud.buildCard adds the icons (iconType -> iconURL).
//
//   cardSlots(game, seat, sel, sub, place, ui) -> [15] of null | slot
//   sel: the own selected entities; sub: 'build' while the build submenu is open, 'adv' on its Advanced page (Deep
//   Tier, docs/ADVANCED.md 4.0); place: the touch placement
//   (GameUI.place, { by: 'touch' }) or null; ui: the controller (acts only).
//   slot: { label | iconType, hotkey, name, type?, mode?, cost?, supply?, time?, disabled?, why?, tipx?, guard?,
//           act(ev) }
//   mode: the armed mode the button arms ('move'|'attack'|'gather'|'repair'|'patrol'|'cast'); a non-mouse press while
//   that mode is armed disarms it (3.3). guard: a costly button that takes two taps on touch (3.4).
//   Ability buttons (docs/ADVANCED.md 8.1, Deep Tier): ab (the ability id), energy (its cost, shown in blue where flux
//   sits), wait (seconds until the readiest caster can cast: energy still to come or a cooldown) and waitFrac (0..1,
//   the dark sweep).
import { TYPES, FACTIONS, UPGRADES, UP_KEYS, ABILITIES, MAX_SUPPLY, SALVAGE_TIME, PULSE, hasTech, reqName, upgradeAt } from '../sim/data.js';
import { castBlock, aroundVictims } from '../sim/abilities.js';
import { TPS, TILE } from '../sim/math.js';
import { salvageRefund, pulseBlock, researchBlock, rosterBlock, NOT_ROSTER } from '../sim/game.js';
import { isGov, autoBlock, ledgerView, committed, spareWorkers, capOf, capFOf, GOV, LEVEL_NAMES, SURPLUS_NAMES, BUILT_LEVEL, AUTO_MAX, PRODUCER } from '../sim/gov.js';
import { govResearchWhy } from './govview.js';
import { holdTip } from './veilview.js';

export const SLOTS = 15;
/** the Salvage button's slot on a structure's card (Cancel keeps 14) and its key (free on every card) */
export const SALVAGE_SLOT = 13, SALVAGE_KEY = 'X';
/** the Patrol button's slot on every unit card and its key (docs/ADVANCED.md 8.1, AUTOMATION.md 6): its first point on
 *  a friendly unit or structure makes it Guard, so one button serves both */
export const PATROL_SLOT = 8, PATROL_KEY = 'P';
export const PATROL_TIP = 'Walk a route of up to 8 points, fight what comes near and return to it. A first point on a friendly unit or structure guards it instead.';
/** the Patrol tooltip's last sentence per faction: only Forge Engineers repair (docs/AUTOMATION.md 2.3) */
export const patrolTip = (faction) => PATROL_TIP + (faction === 'forge' ? ' Forge Engineers repair your machines and structures on the way.' : ' Workers only walk the route.');
/** the Autonomy button's slot on a main building's card and its key (docs/AUTOMATION.md 5.6); its sub-card is 'auto' */
export const AUTO_SLOT = 11, AUTO_KEY = 'U';
export const AUTO_TIP = 'Let this base look after itself, with its own funds: Upkeep keeps up to 22 workers mining, trains workers when short and builds its extractors.';
/** the Rift Pulse button's slot on a main base's card and its key (P is free on every hub card and globally) */
export const PULSE_SLOT = 12, PULSE_KEY = 'P';
const PULSE_S = Math.round(PULSE.duration / TPS);
export const PULSE_TIP = `For ${PULSE_S} s, every enemy unit and structure shows as a dot on your minimap and as a marker on ground you cannot see. Shows where, not what.`;

/** the faction's salvage verb in its forms: Dismantle / dismantling / dismantled */
export function salvageWords(faction) {
  const v = (FACTIONS[faction] || FACTIONS.forge).salvage;
  const low = v.toLowerCase();
  return { verb: v, ing: low.replace(/e$/, '') + 'ing', past: low + (low.endsWith('e') ? 'd' : 'ed') };
}

/**
 * What the Salvage button does for a selection (docs/DESIGN.md 2.2): start on every selected finished structure that
 * may go, keeping at least one of the seat's structures that is not being salvaged (main bases are kept first), or
 * stop when every selected finished structure is already being salvaged.
 *   -> null (no own structure selected) | { mode: 'start' | 'stop', ids, why?, ore, flux, workers, capFrom, capTo,
 *      hubs (names of main bases that would go), text (what you get and what you lose, one line) }
 */
export function salvagePlan(game, seat, sel) {
  const pl = seat >= 0 ? game.players[seat] : null;
  if (!pl) return null;
  // never the Sink Governor (Chapter 2's kit-only objective) or a structure a Chapter 2 goal guards or targets: the sim
  // refuses them, so no button offers them
  const mine = sel.filter((e) => e && !e.dead && e.owner === seat && e.queue && !TYPES[e.t].kitOnly && e.tag !== 'guard' && e.tag !== 'target');
  if (!mine.length) return null;
  const W = salvageWords(pl.faction);
  const done = mine.filter((b) => b.done);
  const base = { mode: 'start', ids: [], ore: 0, flux: 0, workers: 0, capFrom: pl.supplyCap, capTo: pl.supplyCap, hubs: [], text: '' };
  if (!done.length) return { ...base, why: 'Finish or cancel the construction first' };
  if (done.every((b) => b.salv)) return { ...base, mode: 'stop', ids: done.map((b) => b.id), text: `Stop ${W.ing}` };
  let left = 0;
  for (const e of game.ents) if (!e.dead && e.owner === seat && e.queue && !e.salv) left++;
  const hub = (b) => (TYPES[b.t].tags.includes('hub') ? 1 : 0);
  const cand = done.filter((b) => !b.salv).sort((a, b) => hub(a) - hub(b) || a.id - b.id);
  const go = [];
  for (const b of cand) { if (left <= 1) break; go.push(b); left--; }
  if (!go.length) return { ...base, why: 'Cannot salvage your last structure' };
  const plan = { ...base, ids: go.map((b) => b.id) };
  const gone = new Set(plan.ids);
  let cap = 0;
  for (const e of game.ents) if (!e.dead && e.owner === seat && e.queue && e.done && !e.salv && !gone.has(e.id)) cap += TYPES[e.t].provides;
  plan.capTo = Math.min(MAX_SUPPLY, cap);
  for (const b of go) {
    const r = salvageRefund(b);
    plan.ore += r.ore; plan.flux += r.flux; plan.workers += r.worker ? 1 : 0;
    if (hub(b)) plan.hubs.push(TYPES[b.t].name);
  }
  const what = go.length === 1 ? TYPES[go[0].t].name : `${go.length} structures`;
  const gain = [plan.ore ? `+${plan.ore} ore` : '', plan.flux ? `+${plan.flux} flux` : '',
    plan.workers ? `${plan.workers > 1 ? `${plan.workers} ` : ''}${TYPES[FACTIONS[pl.faction].worker].name}${plan.workers > 1 ? 's' : ''} back` : ''].filter(Boolean);
  const parts = [`${W.verb} ${what} in ${Math.round(SALVAGE_TIME / TPS)} s: ${gain.length ? gain.join(', ') : 'no refund (it came free)'}`];
  if (plan.capTo < plan.capFrom) parts.push(`Supply cap ${plan.capFrom} -> ${plan.capTo}`);
  if (plan.hubs.length) {
    const keep = game.ents.some((e) => !e.dead && e.owner === seat && TYPES[e.t].tags.includes('hub') && !gone.has(e.id) && !e.salv);
    parts.push(`You lose ${keep ? 'a' : 'your last'} main base (resource drop-off, ${TYPES[FACTIONS[pl.faction].worker].name}s)`);
  }
  // a base on Autonomy switches it off first (docs/AUTOMATION.md 5.5): the confirmation says so
  if (go.some(isGov)) parts.push('Autonomy switches off first');
  if (cand.length > go.length) parts.push(`${cand.length - go.length} kept: you must keep one structure`);
  plan.text = parts.join('. ');
  // what the confirming press says (it replaces the "press again" line, which would now stop it)
  plan.doing = `${W.ing[0].toUpperCase()}${W.ing.slice(1)} ${what}: ${Math.round(SALVAGE_TIME / TPS)} s`;
  return plan;
}
/** The touch placement's two slots (2.5): the last row's last two, the same place on every layout. */
export const PLACE_OK = 13, PLACE_CANCEL = 14;

const ROMAN = ['', 'I', 'II', 'III'];
/** the name of research `up` for a faction: Armor is Carapace (Thornkin) or Shell (Lumen); others keep their name */
export function armorName(faction, up) {
  const U = UPGRADES[up];
  if (U.key !== 'a') return U.name;
  return (faction === 'thorn' ? 'Carapace ' : faction === 'lumen' ? 'Shell ' : 'Armor ') + (ROMAN[U.level] || U.level);
}

/** a type (unit or structure) the seat may use in this game: Deep Tier types only in a Deep Tier game */
export const inGame = (game, t) => !TYPES[t].deep || game.tech === 'deep';

/**
 * The research a structure of type t offers the seat, in card slots 0..n (docs/ADVANCED.md 3.2, 6): one slot per
 * research key done there (keys in UP_KEYS order: Weapons, Armor, then the faction's own), holding the key's next
 * level, or null once the key is complete. A key keeps its slot, so a finished Weapons leaves slot 0 empty and Armor
 * stays on 1. Deep Tier research shows only in a Deep Tier game.
 */
export function researchSlots(game, seat, t) {
  const pl = game.players[seat];
  const out = [];
  for (const k of UP_KEYS) {
    const all = Object.values(UPGRADES).filter((U) => U.key === k && upgradeAt(U, pl.faction) === t && (!U.faction || U.faction === pl.faction) && (!U.deep || game.tech === 'deep'));
    if (!all.length) continue;
    const lvl = pl.up[k] || 0;
    const next = all.find((U) => U.level === lvl + 1);
    out.push(next ? next.id : null);
  }
  return out;
}

/** why research `up` is locked for the seat beyond money and a busy structure ('' when open): the sim's own rules
 *  (researchBlock: tech setting, previous level, tier 3, requirements), so the card and the sim never disagree */
function researchLock(game, seat, U) {
  const why = researchBlock(game, seat, U.id);
  return why === 'Already researched' ? '' : why;
}

/**
 * The structure icon of a research button that changes one unit type (docs/ADVANCED.md 6): the unit it improves.
 * Resonant Shields (every Lumen unit) shows the Warden, the Lumen unit with the most shield. Weapons and Armor keep
 * their glyphs.
 */
export const RESEARCH_ICON = { f_barrels: 'f_rifle', f_burner: 'f_hawk', t_wings: 't_wasp', t_bark: 't_ravager', l_resonant: 'l_warden', l_skysail: 'l_glider', l_chorus: 'l_cantor', f_anchor: 'f_outrig_d', t_cling: 't_burr', f_fuses: 'f_breaker', t_roots: 't_sower', l_unfold: 'l_helio_d' };

/**
 * The aimed-spell buttons of a unit selection (docs/ADVANCED.md 8.1): every 'point' ability any selected unit has,
 * each in its fixed slot and key (Q in slot 5), so a mixed selection shows the union and nothing collides. Enabled
 * while one of its casters can cast now (castBlock, the sim's own reasons); else the reason of the caster closest to
 * casting, with the seconds it still needs (energy still to come at 1 per `every` ticks, or a cooldown).
 */
export function abilitySlots(game, seat, units, slots, ui) {
  const abs = [];
  for (const e of units) for (const ab of TYPES[e.t].abilities) if (castable(ABILITIES[ab]) && !abs.includes(ab)) abs.push(ab);
  for (const ab of abs) {
    const A = ABILITIES[ab];
    const casters = units.filter((e) => TYPES[e.t].abilities.includes(ab)).sort((a, b) => a.id - b.id);
    let ready = null, why = '', wait = 0, waitFrac = 0, wt = Infinity;
    for (const e of casters) {
      const r = castBlock(game, seat, e, ab, e.x, e.y);
      if (!r) { ready = e; break; }
      // ticks until e can cast: the cooldown, and the energy still missing
      const cd = e.ready && e.ready[ab] > game.tick ? e.ready[ab] - game.tick : 0;
      const en = e.T && e.T.energy && A.energy > e.en ? (A.energy - e.en) * e.T.energy.every : 0;
      const t = Math.max(cd, en);
      if (t < wt) { wt = t; why = r; waitFrac = A.energy && en >= cd ? Math.min(1, (A.energy - e.en) / A.energy) : A.cd ? Math.min(1, cd / A.cd) : 1; }
    }
    if (!ready && wt < Infinity && wt > 0) wait = Math.ceil(wt / TPS);
    if (A.kind === 'self') {
      // a power around the caster (Deep Tier M7: Shed Thorns, Flare): one press, no aim; every ready caster casts it
      const ids = casters.map((e) => e.id);
      slots[A.slot] = { iconAction: `ab:${ab}`, label: '✶', hotkey: A.key, name: A.name, ab, energy: 0, self: true,
        disabled: !ready, why: ready ? '' : why, wait: ready ? 0 : wait, waitFrac: ready ? 0 : waitFrac,
        tipx: `${A.desc}${casters.length > 1 ? ' Every selected one that is ready casts it.' : ''} Shift queues it.`,
        act: (ev) => {
          const q = !!((ev && ev.shiftKey) || (ui && ui.queue));
          // (M7 review) a press now with no enemy in any ready caster's reach is refused here, not sent: the sim
          // would cast it at nothing and spend the 25-40 s cooldown. An enemy that close is always in sight. A
          // queued press is sent (it casts wherever the caster then is).
          if (!q && game.hash && !casters.some((e) => !castBlock(game, seat, e, ab, e.x, e.y) && aroundVictims(game, e, A).length)) { if (ui.refuse) ui.refuse('No enemy in reach'); return; }
          ui.send({ t: 'cast', ab, ids, ...(q ? { q: true } : {}) });
        } };
      continue;
    }
    const many = casters.length > 1 ? ' Each press casts with the nearest ready caster; Shift queues it.' : '';
    slots[A.slot] = { iconAction: `ab:${ab}`, label: '✶', hotkey: A.key, name: A.name, mode: 'cast', ab, energy: A.energy || 0,
      disabled: !ready, why: ready ? '' : why, wait: ready ? 0 : wait, waitFrac: ready ? 0 : waitFrac,
      tipx: `${A.desc} Range ${Math.round(A.range / 256)} tiles.${many}`, act: () => ui.setMode({ k: 'cast', ab }) };
  }
}
/** an ability with a card button: an aimed spell or power ('point'), or a power around the caster ('self' other than
 *  the form switch, which has its own slot: modeSlot) */
const castable = (A) => A.kind === 'point' || (A.kind === 'self' && A.effect.k !== 'mode');

/** the automatic and passive abilities of a unit type (trait lines on the entity card, no button: 8.1) */
export const traitsOf = (t) => (TYPES[t].abilities || []).filter((ab) => TRAIT_KINDS.has(ABILITIES[ab].kind)).map((ab) => ABILITIES[ab]);
const TRAIT_KINDS = new Set(['auto', 'aura', 'passive']);

/** the form-switch card slot and key (docs/ADVANCED.md 4.4, 8.1; milestone M5): slot 4, D */
export const MODE_SLOT = 4, MODE_KEY = 'D';
/**
 * The form switch of a unit selection (3.10): one button in slot 4 for every selected unit with the `mode` ability.
 * It deploys while any of them is in its mobile form ("Anchor" for the Jackrig: the type's mode.verb), else it
 * packs ("Pack"). Shift (or Queue on touch) queues it behind the current orders. The deployed form's ring shows while
 * the button is hovered or held, or D is held (play.js deployPeek).
 */
/** what the switch does, said plainly for the tooltip and the touch hold card (M5 review: the bare "takes its other
 *  form" never said that the anchored Jackrig hits only flyers) */
const MODE_TIP = {
  f_outrig: (secs) => `Anchor: plants its legs in ${secs} s and becomes a flak battery that hits only flyers, up to ${TYPES.f_outrig_d.weapon.range / TILE} tiles. Anchored, it cannot move or shoot ground units.`,
  l_helio: (secs) => `Unfold: stands still and opens its mirrors in ${secs} s. Unfolded, it beams one target from ${TYPES.l_helio_d.weapon.min / TILE} to ${TYPES.l_helio_d.weapon.range / TILE} tiles, hardest against structures. It cannot move; a move order folds it first.`,
  any: (secs, T) => `${T.mode.verb}: the unit stops and takes its other form in ${secs} s, unable to move or fire meanwhile.`,
};
export function modeSlot(game, seat, units, slots, ui) {
  const us = units.filter((e) => TYPES[e.t].mode && TYPES[e.t].abilities.includes('mode'));
  if (!us.length) return;
  const mobile = us.filter((e) => TYPES[e.t].trainable !== false);
  const deploy = mobile.length > 0;
  const T0 = TYPES[(deploy ? mobile[0] : us[0]).t];
  const verb = T0.mode.verb; // the deployed type's verb when none is mobile: "Pack", "Fold"
  const ids = us.map((e) => e.id);
  const switching = us.filter((e) => e.modeUntil).length;
  // the switch time with the owner's research (Quick Anchors): the first unit's effective type
  const E = (deploy ? mobile[0] : us[0]).T || T0;
  const secs = Math.round((E.mode.time * 10) / TPS) / 10;
  const tip = deploy
    ? (MODE_TIP[T0.id] || MODE_TIP.any)(secs, T0)
    : `${verb}: back to the mobile form in ${secs} s. A move or attack order ${verb === 'Fold' ? 'folds' : 'packs'} it by itself.`;
  slots[MODE_SLOT] = { iconAction: `mode:${T0.mode.to}`, label: '⇅', hotkey: MODE_KEY, name: verb, deploy: true,
    tipx: `${tip}${switching ? ` ${switching === 1 ? 'One unit is' : `${switching} units are`} switching now.` : ''} Shift queues it.`,
    act: (ev) => ui.send({ t: 'cast', ab: 'mode', ids, dir: deploy ? 1 : -1, ...((ev && ev.shiftKey) || (ui && ui.queue) ? { q: true } : {}) }) };
}

/** The Advanced page key and its button's slot on the first build page (docs/ADVANCED.md 4.0, TOUCH.md 4.2). */
export const ADV_KEY = 'V';
/** a structure of the Advanced build page: the tier-3 structure and the air producer (it trains flyers) */
const advanced = (bt) => !!TYPES[bt].deep || (TYPES[bt].trains || []).some((u) => TYPES[u] && TYPES[u].air);

/**
 * The build pages of a worker type (docs/ADVANCED.md 4.0): Classic keeps one page, today's list in its slots. In
 * Deep Tier the list would pass the 9-button limit (TOUCH.md 4.2, 5.4), so the air producer and the tier-3
 * structure move to a second page, and the first page's Advanced button takes the air producer's slot: every other
 * structure keeps the slot it has in Classic.
 *   -> { main: [slot] of type id | 'adv' | null, adv: [type ids] }
 */
export function buildPages(game, wt) {
  const list = (TYPES[wt].builds || []).filter((bt) => inGame(game, bt));
  if (game.tech !== 'deep') return { main: list, adv: [] };
  const main = [], adv = [];
  for (const bt of list) {
    if (!advanced(bt)) { main.push(bt); continue; }
    if (!adv.length) main.push('adv');
    adv.push(bt);
  }
  return { main, adv };
}

/** A roster-locked slot's line (C4): the unit named, so a tap on a phone says what is missing ("Jackrig: not
 *  available in this battle"); the lock glyph shows on its face (hud.js). `shop` (C6, the battle's `opts.shop` from
 *  Chapter 2): the types and research the Workshop can still grant, which add where to get them. */
export const ROSTER_SHOP = ' (buy it in the Workshop)';
export const rosterWhy = (T, shop = null, id = null) => `${T.name}: ${NOT_ROSTER.charAt(0).toLowerCase()}${NOT_ROSTER.slice(1)}${shop && shop.includes(id) ? ROSTER_SHOP : ''}`;
const shopOf = (ui) => (ui && ui.opts && ui.opts.shop) || null;

export function cardSlots(game, seat, sel, sub, place, ui = null) {
  const slots = new Array(SLOTS).fill(null);
  const pl = seat >= 0 ? game.players[seat] : null;
  if (!pl || !sel.length) return slots;
  const units = sel.filter((e) => e.orders);
  const builds = sel.filter((e) => e.queue);
  if (place && place.by === 'touch') {
    const T = TYPES[place.type];
    slots[PLACE_OK] = { label: '✓', hotkey: '', name: `Place ${T ? T.name : ''}`.trim(), place: 'ok', tipx: 'Build it where the ghost stands.', act: () => ui.placeConfirm() };
    slots[PLACE_CANCEL] = { label: '✕', hotkey: 'Escape', name: 'Cancel placement', place: 'cancel', act: () => ui.placeCancel() };
    return slots;
  }
  if (sub === 'auto' && !units.length && builds.length && builds.every((b) => TYPES[b.t].tags.includes('hub'))) return autoSlots(game, seat, builds, ui, slots);
  if ((sub === 'build' || sub === 'adv') && units.some((e) => TYPES[e.t].builds)) {
    const w = units.find((e) => TYPES[e.t].builds);
    const pages = buildPages(game, w.t);
    const page = sub === 'adv' && pages.adv.length ? pages.adv : pages.main;
    page.forEach((bt, i) => {
      if (bt === 'adv') {
        const names = pages.adv.map((t) => TYPES[t].name).join(' and ');
        slots[i] = { label: '▸', iconAction: `adv:${pages.adv[pages.adv.length - 1]}`, hotkey: ADV_KEY, name: 'Advanced', tipx: `More structures: ${names}.`, act: () => { ui.sub = 'adv'; ui.setMode(null); } };
        return;
      }
      const T = TYPES[bt];
      const tech = hasTech(game, seat, T.req);
      // a Chapter 2 seat's roster (E1): a Deep Tier structure off it keeps its slot, locked with the reason
      const off = T.deep ? rosterBlock(game, seat, bt) : '';
      slots[i] = { iconType: bt, hotkey: T.hotkey, name: `Build ${T.name}`, type: bt, cost: T.cost, time: T.time, disabled: !tech || !!off, roster: !!off,
        why: off ? rosterWhy(T, shopOf(ui), bt) : tech ? '' : `Requires ${T.req.map(reqName).join(', ')}`, act: () => ui.chooseBuild(bt) };
    });
    // Back: from the Advanced page to the first page, from the first page out of the menu
    slots[14] = page === pages.adv ? { label: '↩', hotkey: 'Escape', name: 'Back', tipx: 'Back to the first build page.', act: () => { ui.sub = 'build'; ui.setMode(null); } }
      : { label: '↩', hotkey: 'Escape', name: 'Back', act: () => { ui.sub = null; ui.setMode(null); } };
    return slots;
  }
  if (units.length) {
    slots[0] = { label: '➜', hotkey: 'M', name: 'Move', mode: 'move', tipx: 'Move without stopping to fight.', act: () => ui.setMode({ k: 'move' }) };
    slots[1] = { label: '■', hotkey: 'S', name: 'Stop', act: () => ui.send({ t: 'stop', ids: units.map((e) => e.id) }) };
    // Deep Tier (H1): a selection with a unit that can lie low gets the Lie low line in the tooltip
    const lie = holdTip(game, units);
    slots[2] = { label: '✋', hotkey: 'H', name: 'Hold position', tipx: `Fire at enemies in range without moving.${lie ? ` ${lie}` : ''}`, act: () => ui.send({ t: 'hold', ids: units.map((e) => e.id) }) };
    slots[3] = { label: '⚔', hotkey: 'A', name: 'Attack', mode: 'attack', tipx: 'Attack a target, or attack-move: fight anything on the way.', act: () => ui.setMode({ k: 'attack' }) };
    // Patrol and Guard (docs/AUTOMATION.md 2, 6): every unit card; not in the tutorial (noAuto)
    if (!game.noAuto) slots[PATROL_SLOT] = { iconAction: 'patrol', label: '⟲', hotkey: PATROL_KEY, name: 'Patrol', mode: 'patrol', tipx: patrolTip(game.players[seat] ? game.players[seat].faction : ''), act: () => ui.setMode({ k: 'patrol', pts: 0 }) };
    const workers = units.filter((e) => TYPES[e.t].builds);
    // aimed spells (Deep Tier): workers win, so a selection with any worker shows no ability slots (8.1)
    if (!workers.length && game.tech === 'deep') { abilitySlots(game, seat, units, slots, ui); modeSlot(game, seat, units, slots, ui); }
    if (workers.length && workers.length === units.length) {
      slots[5] = { label: '⛏', hotkey: 'G', name: 'Gather', mode: 'gather', tipx: 'Gather from an ore node or your extractor.', act: () => ui.setMode({ k: 'gather' }) };
      slots[6] = { label: '⇩', hotkey: 'C', name: 'Return cargo', act: () => ui.send({ t: 'return', ids: workers.map((e) => e.id) }) };
      if (FACTIONS[pl.faction].build === 'stay') slots[7] = { label: '🔧', hotkey: 'R', name: 'Repair', mode: 'repair', tipx: 'Repair a structure or machine (costs a little ore).', act: () => ui.setMode({ k: 'repair' }) };
      slots[10] = { label: '⚒', hotkey: 'B', name: 'Build', tipx: 'Choose a structure to build.', act: () => { ui.sub = 'build'; ui.refreshCard(); } };
    }
    return slots;
  }
  // structures: all of the first selected type
  const t0 = builds[0].t;
  const same = builds.filter((b) => b.t === t0);
  const T0 = TYPES[t0];
  const sv = salvagePlan(game, seat, builds);
  if (sv) slots[SALVAGE_SLOT] = salvageSlot(pl.faction, sv, ui);
  // Autonomy (docs/AUTOMATION.md 5.6): on every own main building, also one still being built; not in the tutorial or
  // Chapter 1 battles
  if (T0.tags.includes('hub') && !game.noAuto && !game.noGov) slots[AUTO_SLOT] = autoSlot(game, seat, same, ui);
  if (!same[0].done) {
    slots[14] = { label: '✖', hotkey: 'Escape', name: 'Cancel construction', guard: true, tipx: 'Refunds 75% of the cost.', act: () => ui.send({ t: 'cancel', id: same[0].id }) };
    return slots;
  }
  const busy = same.every((b) => b.salv) ? `${salvageWords(pl.faction).verb} in progress` : '';
  if (T0.tags.includes('hub') && !game.noPulse) slots[PULSE_SLOT] = pulseSlot(game, seat, same, ui);
  T0.trains.filter((ut) => inGame(game, ut)).forEach((ut, i) => {
    const T = TYPES[ut];
    const tech = hasTech(game, seat, T.req);
    const off = T.deep ? rosterBlock(game, seat, ut) : ''; // a Chapter 2 seat's roster (E1): the slot stays, locked
    slots[i] = { iconType: ut, hotkey: T.hotkey, name: `Train ${T.name}`, type: ut, cost: T.cost, supply: T.supply, time: T.time, disabled: !tech || !!busy || !!off, roster: !!off,
      why: off ? rosterWhy(T, shopOf(ui), ut) : busy || (tech ? '' : `Requires ${T.req.map(reqName).join(', ')}`),
      // Shift+click, or a tap with Queue on, queues five (3.3)
      act: (ev) => { const n = (ev && ev.shiftKey) || (ui && ui.queue) ? 5 : 1; for (let k = 0; k < n; k++) ui.send({ t: 'train', ids: same.map((b) => b.id), type: ut }); } };
  });
  if (T0.research) {
    researchSlots(game, seat, t0).forEach((up, i) => {
      if (!up) return;
      const U = UPGRADES[up];
      const res = pl.busy[up];
      const lock = researchLock(game, seat, U);
      // a Chapter 2 seat's roster (E1): research off it keeps its slot, locked with the glyph and named (C4 review)
      const off = lock === NOT_ROSTER;
      const icon = RESEARCH_ICON[up];
      slots[i] = { label: U.key === 'w' ? '⚔' + U.level : U.key === 'a' ? '⛨' + U.level : '✦', ...(icon ? { iconAction: `up:${icon}` } : {}), hotkey: U.hotkey, name: `Research ${armorName(pl.faction, up)}`, cost: U.cost, time: U.time,
        disabled: res || !!busy || !!lock, roster: off,
        why: res ? govResearchWhy(game, seat, up) || 'Researching…' : off ? rosterWhy({ name: armorName(pl.faction, up) }, shopOf(ui), up) : busy || lock,
        tipx: U.key === 'w' ? 'Increases the damage of all your units.' : U.key === 'a' ? 'Increases the armor of all your units by 1.' : U.desc || '',
        act: () => ui.send({ t: 'research', id: (same.find((b) => !b.res && !b.salv) || same[0]).id, up }) };
    });
  }
  if (same.some((b) => b.queue.length || b.res)) slots[14] = { label: '✖', hotkey: 'Escape', name: 'Cancel last', guard: true, tipx: 'Cancel the last queued item (full refund).', act: () => ui.send({ t: 'cancel', id: (same.find((b) => b.queue.length || b.res) || same[0]).id }) };
  return slots;
}

/** the Autonomy button (slot 11): the current level as pips, opens the sub-card */
function autoSlot(game, seat, hubs, ui) {
  const lv = hubs.reduce((m, b) => Math.max(m, isGov(b) ? b.gov.lv : 0), 0);
  const off = (AUTO_MAX[game.auto] ?? 3) === 0;
  const n = hubs.filter(isGov).length; // several main buildings selected, only some on Autonomy: say how many
  const some = n && n < hubs.length ? ` (${n} of ${hubs.length})` : '';
  return { iconAction: `auto:${lv}`, label: '⚙', hotkey: AUTO_KEY, name: lv ? `Autonomy: ${LEVEL_NAMES[lv]}${some}` : 'Autonomy', on: lv > 0,
    disabled: off, why: off ? 'The host turned Autonomy off for this game' : '', tipx: AUTO_TIP,
    act: () => { ui.sub = 'auto'; ui.setMode(null); } };
}

/**
 * The Autonomy sub-card (docs/AUTOMATION.md 5.6): Off (O), Upkeep (U), Defend (D), Full (F, two presses), Add funds
 * (G), Take spare workers (T), Surplus (E), Back (Esc). Commands carry the target state, so two presses in one turn
 * never cancel out; a selection of several main buildings sets them all. 8 buttons, under the phone limit of 9.
 */
function autoSlots(game, seat, hubs, ui, slots) {
  const ids = hubs.map((b) => b.id);
  const gov = hubs.filter(isGov);
  const lv = gov.length === hubs.length ? Math.min(...gov.map((b) => b.gov.lv)) : 0;
  const why1 = hubs.map((b) => autoBlock(game, seat, b, 1)).find((w) => w) || '';
  // leaving Full while a base has an army takes two presses, as entering it does (the army is handed to you idle and
  // its pending builds are dropped; A4 review): armed per target level
  const army = gov.some((b) => b.gov.lv >= 3 && b.gov.as > 0);
  const leave = (to, msg) => (army ? { confirm: true, armKey: `leave${to}:${ids.join(',')}`, confirmMsg: msg } : {});
  slots[0] = { iconAction: 'auto:0', label: '○', hotkey: 'O', name: 'Autonomy off', on: !gov.length, tipx: 'The base stops looking after itself. Its workers keep mining and its funds go back to your free money; a Defend base hands you its garrison (idle), producer and towers.',
    ...leave(0, 'Autonomy off: the base hands you its army and stops building'),
    act: () => ui.send({ t: 'auto', ids, lv: 0 }) };
  slots[1] = { iconAction: 'auto:1', label: '●', hotkey: 'U', name: 'Upkeep', on: lv === 1, disabled: !!why1 && lv !== 1, why: lv === 1 ? '' : why1,
    ...(lv !== 1 ? leave(1, 'Upkeep: the base hands you its army and stops building anything but workers') : {}),
    tipx: `Keeps up to ${GOV.oreMax + 2 * GOV.perExt} workers mining ore and flux, trains workers when short (your queue goes first) and builds an extractor on each free vent once there are workers to crew it. Spends only what the base collects (up to ${GOV.cap[1]} ore) and what you add.`,
    act: () => ui.send({ t: 'auto', ids, lv: 1 }) };
  const why2 = (AUTO_MAX[game.auto] ?? 3) < 2 ? 'Defend is not allowed in this game' : BUILT_LEVEL < 2 ? 'Defend comes in a later update'
    : hubs.map((b) => autoBlock(game, seat, b, 2)).find((w) => w) || '';
  const fac = game.players[seat].faction;
  slots[2] = { iconAction: 'auto:2', label: '●●', hotkey: 'D', name: 'Defend', on: lv === 2, disabled: !!why2 && lv !== 2, why: lv === 2 ? '' : why2,
    ...(lv !== 2 ? leave(2, `Defend: the base keeps a ${GOV.garrison}-supply garrison and hands you the rest of its army`) : {}),
    tipx: `Everything Upkeep does, and also builds a ${TYPES[PRODUCER[fac]].name}, up to ${GOV.towers} ${TYPES[FACTIONS[fac].tower].name}s (the second once enemies have come into the base area) and keeps a garrison of ${GOV.garrison} supply that guards the base and stays near it. It only reacts to enemies your team can see, and takes a few minutes to stand up. When you switch it on, your own ${TYPES[PRODUCER[fac]].name}, towers and idle units in the base area join it. Funds up to ${GOV.cap[2]} ore and ${GOV.capF[2]} flux.`,
    act: () => ui.send({ t: 'auto', ids, lv: 2 }) };
  // Full (5.2): two presses on every input, like Salvage (it spends a lot of your income on its own)
  const why3 = (AUTO_MAX[game.auto] ?? 3) < 3 ? 'Full is not allowed in this game' : BUILT_LEVEL < 3 ? 'Full comes in a later update'
    : hubs.map((b) => autoBlock(game, seat, b, 3)).find((w) => w) || '';
  slots[3] = { iconAction: 'auto:3', label: '●●●', hotkey: 'F', name: 'Full', on: lv === 3, disabled: !!why3 && lv !== 3, why: lv === 3 ? '' : why3,
    confirm: lv !== 3, armKey: `full:${ids.join(',')}`, confirmMsg: 'This base will build, research and fight with its own funds',
    tipx: `Everything Defend does, and also runs the base like a computer player would, except a main building or capital units: up to ${GOV.maxProd} producers, your ${TYPES[FACTIONS[fac].lab].name} if you have none (it uses yours and never builds a second), Weapons, Armor and research for the units it trains, and an army of up to ${GOV.army} supply (${GOV.garrison} stay home).${game.tech === 'deep' && FACTIONS[fac].t3 ? ` After 10:00 it also builds your ${TYPES[FACTIONS[fac].t3].name} if you have none (from its funds), then researches Weapons and Armor III.` : ''} Surplus decides what the rest do. Funds up to ${GOV.cap[3]} ore and ${GOV.capF[3]} flux.`,
    act: () => ui.send({ t: 'auto', ids, lv: 3 }) };
  // Surplus (5.2): each press sets the next state; the face shows the state it will set
  const full3 = gov.filter((b) => b.gov.lv >= 3);
  if ((AUTO_MAX[game.auto] ?? 3) >= 3 && BUILT_LEVEL >= 3) {
    const cur = full3.length ? Math.min(...full3.map((b) => b.gov.sp || 0)) : 0;
    const next = (cur + 1) % SURPLUS_NAMES.length;
    const whyS = full3.length ? '' : 'Surplus is for bases on Full';
    // the face is the state a press sets; a small mark in the corner shows the state in force (A4 review)
    slots[7] = { iconAction: `surplus:${next}`, label: ['▣', '➜', '⚔'][next], hotkey: 'E', name: `Surplus: ${SURPLUS_NAMES[next]}`, disabled: !!whyS, why: whyS,
      now: full3.length ? ['▣', '➜', '⚔'][cur] : '', nowName: SURPLUS_NAMES[cur],
      tipx: `Now: ${SURPLUS_NAMES[cur]}. What a Full base does with its army above the ${GOV.garrison}-supply home garrison. Keep: it stays home. Reinforce: it walks to your main rally point and becomes yours. Attack waves: at ${GOV.waveAt} supply it attacks the nearest enemy main building your team has seen; the garrison stays home.`,
      act: () => ui.send({ t: 'auto', ids: full3.map((b) => b.id), surplus: next }) };
  }
  // Add funds: free money (the bank less every base's funds and your pending builds) into the funds, up to the cap
  const pl = game.players[seat];
  const LV = ledgerView(game, seat);
  const free = Math.max(0, pl.ore - LV.ore - committed(game, seat));
  const full = gov.length && gov.every((b) => b.gov.ore >= capOf(b.gov) && b.gov.flux >= capFOf(b.gov));
  const flux = gov.some((b) => capFOf(b.gov) > 0); // Defend takes flux too (5.3)
  // a Defend base also takes flux: free flux alone is enough to add (the sim moves what it can, 5.3)
  const freeF = flux ? Math.max(0, pl.flux - LV.flux) : 0;
  const canAdd = (free > 0 && gov.some((b) => b.gov.ore < capOf(b.gov))) || (freeF > 0 && gov.some((b) => b.gov.flux < capFOf(b.gov)));
  const whyF = !gov.length ? 'Turn Autonomy on first' : full ? 'Base funds are full' : !canAdd ? 'No free money: your bases and pending builds hold it all' : '';
  slots[5] = { iconAction: 'fund', label: '+', hotkey: 'G', name: `Add funds +${GOV.step} ore${flux ? ` / +${GOV.stepF} flux` : ''}`, disabled: !!whyF, why: whyF,
    tipx: `Moves ${GOV.step} of your free ore${flux ? ` and ${GOV.stepF} flux` : ''} into the base funds (up to ${GOV.cap[1]} ore at Upkeep, ${GOV.cap[2]} ore and ${GOV.capF[2]} flux at Defend, ${GOV.cap[3]} and ${GOV.capF[3]} at Full; ${GOV.keep} ore while it has nothing to buy). It stays in your bank: you can still spend it by hand.`,
    act: () => ui.send({ t: 'fund', ids, ore: GOV.step, flux: GOV.stepF }) };
  const spare = spareWorkers(game, seat, hubs[0]).length;
  const whyT = spare ? '' : 'No spare workers at other bases';
  slots[6] = { iconAction: 'take', label: '⇄', hotkey: 'T', name: spare ? `Take ${spare} spare worker${spare === 1 ? '' : 's'}` : 'Take spare workers', disabled: !spare, why: whyT,
    tipx: `Moves your workers above two per ore node at your other bases to ${hubs.length > 1 ? 'the first selected main building' : 'this one'}.`, act: () => ui.send({ t: 'auto', ids: [hubs[0].id], take: 1 }) };
  slots[14] = { label: '↩', hotkey: 'Escape', name: 'Back', act: () => { ui.sub = null; ui.setMode(null); } };
  return slots;
}

/**
 * The Rift Pulse button (slot 12, docs/DESIGN.md 2.2.2) on a finished main base: two presses on every input, like
 * Salvage. Locked, with the reason, while the seat's pulse is active or cooling down or the ore is short.
 */
function pulseSlot(game, seat, hubs, ui) {
  const hub = hubs.find((b) => !pulseBlock(game, seat, b)) || hubs.find((b) => !b.salv) || hubs[0];
  const why = pulseBlock(game, seat, hub);
  return { iconAction: 'pulse', label: '◎', hotkey: PULSE_KEY, name: 'Rift Pulse', cost: { ore: PULSE.ore, flux: PULSE.flux }, confirm: true,
    disabled: !!why, why, tipx: PULSE_TIP, armKey: `pulse:${hub.id}`, // armed for this hub: another selection asks again
    armMsg: (touch) => `${touch ? 'Tap' : `Press ${PULSE_KEY}`} again to pulse for ${PULSE.ore} ore`,
    act: () => ui.pulse(hub) };
}

/** the Salvage button (slot 13): two presses on every input (confirm), or Stop in one */
function salvageSlot(faction, sv, ui) {
  const W = salvageWords(faction);
  if (sv.mode === 'stop') {
    return { label: '⟲', hotkey: SALVAGE_KEY, name: `Stop ${W.ing}`, salvage: 'stop', tipx: 'The structure stays, as it is.', act: () => ui.salvage(sv) };
  }
  return { label: '♻', hotkey: SALVAGE_KEY, name: W.verb, salvage: 'start', confirm: true, disabled: !!sv.why, why: sv.why || '',
    tipx: sv.why ? `Salvage: the structure is taken away after ${Math.round(SALVAGE_TIME / TPS)} s and refunds half its cost.` : `${sv.text}.`,
    confirmMsg: sv.text, doneMsg: sv.doing, armKey: sv.ids.join(','), act: () => ui.salvage(sv) };
}
