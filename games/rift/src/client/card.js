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
//   mode: the armed mode the button arms ('move'|'attack'|'gather'|'repair'); a non-mouse press while that mode is
//   armed disarms it (3.3). guard: a costly button that takes two taps on touch (3.4).
import { TYPES, FACTIONS, UPGRADES, UP_KEYS, MAX_SUPPLY, SALVAGE_TIME, PULSE, hasTech, reqName, upgradeAt } from '../sim/data.js';
import { TPS } from '../sim/math.js';
import { salvageRefund, pulseBlock, researchBlock } from '../sim/game.js';

export const SLOTS = 15;
/** the Salvage button's slot on a structure's card (Cancel keeps 14) and its key (free on every card) */
export const SALVAGE_SLOT = 13, SALVAGE_KEY = 'X';
/** the Patrol button's slot on every unit card and its key (docs/ADVANCED.md 8.1, AUTOMATION.md 6): its first point on
 *  a friendly unit or structure makes it Guard, so one button serves both */
export const PATROL_SLOT = 8, PATROL_KEY = 'P';
export const PATROL_TIP = 'Walk a route of up to 8 points, fight what comes near and return to it. A first point on a friendly unit or structure guards it instead.';
/** the Patrol tooltip's last sentence per faction: only Forge Engineers repair (docs/AUTOMATION.md 2.3) */
export const patrolTip = (faction) => PATROL_TIP + (faction === 'forge' ? ' Forge Engineers repair your machines and structures on the way.' : ' Workers only walk the route.');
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
  const mine = sel.filter((e) => e && !e.dead && e.owner === seat && e.queue);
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
export const RESEARCH_ICON = { f_barrels: 'f_rifle', f_burner: 'f_hawk', t_wings: 't_wasp', t_bark: 't_ravager', l_resonant: 'l_warden', l_skysail: 'l_glider' };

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
      slots[i] = { iconType: bt, hotkey: T.hotkey, name: `Build ${T.name}`, type: bt, cost: T.cost, time: T.time, disabled: !tech,
        why: tech ? '' : `Requires ${T.req.map(reqName).join(', ')}`, act: () => ui.chooseBuild(bt) };
    });
    // Back: from the Advanced page to the first page, from the first page out of the menu
    slots[14] = page === pages.adv ? { label: '↩', hotkey: 'Escape', name: 'Back', tipx: 'Back to the first build page.', act: () => { ui.sub = 'build'; ui.setMode(null); } }
      : { label: '↩', hotkey: 'Escape', name: 'Back', act: () => { ui.sub = null; ui.setMode(null); } };
    return slots;
  }
  if (units.length) {
    slots[0] = { label: '➜', hotkey: 'M', name: 'Move', mode: 'move', tipx: 'Move without stopping to fight.', act: () => ui.setMode({ k: 'move' }) };
    slots[1] = { label: '■', hotkey: 'S', name: 'Stop', act: () => ui.send({ t: 'stop', ids: units.map((e) => e.id) }) };
    slots[2] = { label: '✋', hotkey: 'H', name: 'Hold position', tipx: 'Fire at enemies in range without moving.', act: () => ui.send({ t: 'hold', ids: units.map((e) => e.id) }) };
    slots[3] = { label: '⚔', hotkey: 'A', name: 'Attack', mode: 'attack', tipx: 'Attack a target, or attack-move: fight anything on the way.', act: () => ui.setMode({ k: 'attack' }) };
    // Patrol and Guard (docs/AUTOMATION.md 2, 6): every unit card; not in the tutorial (noAuto)
    if (!game.noAuto) slots[PATROL_SLOT] = { iconAction: 'patrol', label: '⟲', hotkey: PATROL_KEY, name: 'Patrol', mode: 'patrol', tipx: patrolTip(game.players[seat] ? game.players[seat].faction : ''), act: () => ui.setMode({ k: 'patrol', pts: 0 }) };
    const workers = units.filter((e) => TYPES[e.t].builds);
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
  if (!same[0].done) {
    slots[14] = { label: '✖', hotkey: 'Escape', name: 'Cancel construction', guard: true, tipx: 'Refunds 75% of the cost.', act: () => ui.send({ t: 'cancel', id: same[0].id }) };
    return slots;
  }
  const busy = same.every((b) => b.salv) ? `${salvageWords(pl.faction).verb} in progress` : '';
  if (T0.tags.includes('hub') && !game.noPulse) slots[PULSE_SLOT] = pulseSlot(game, seat, same, ui);
  T0.trains.filter((ut) => inGame(game, ut)).forEach((ut, i) => {
    const T = TYPES[ut];
    const tech = hasTech(game, seat, T.req);
    slots[i] = { iconType: ut, hotkey: T.hotkey, name: `Train ${T.name}`, type: ut, cost: T.cost, supply: T.supply, time: T.time, disabled: !tech || !!busy,
      why: busy || (tech ? '' : `Requires ${T.req.map(reqName).join(', ')}`),
      // Shift+click, or a tap with Queue on, queues five (3.3)
      act: (ev) => { const n = (ev && ev.shiftKey) || (ui && ui.queue) ? 5 : 1; for (let k = 0; k < n; k++) ui.send({ t: 'train', ids: same.map((b) => b.id), type: ut }); } };
  });
  if (T0.research) {
    researchSlots(game, seat, t0).forEach((up, i) => {
      if (!up) return;
      const U = UPGRADES[up];
      const res = pl.busy[up];
      const lock = researchLock(game, seat, U);
      const icon = RESEARCH_ICON[up];
      slots[i] = { label: U.key === 'w' ? '⚔' + U.level : U.key === 'a' ? '⛨' + U.level : '✦', ...(icon ? { iconAction: `up:${icon}` } : {}), hotkey: U.hotkey, name: `Research ${armorName(pl.faction, up)}`, cost: U.cost, time: U.time,
        disabled: res || !!busy || !!lock, why: res ? 'Researching…' : busy || lock,
        tipx: U.key === 'w' ? 'Increases the damage of all your units.' : U.key === 'a' ? 'Increases the armor of all your units by 1.' : U.desc || '',
        act: () => ui.send({ t: 'research', id: (same.find((b) => !b.res && !b.salv) || same[0]).id, up }) };
    });
  }
  if (same.some((b) => b.queue.length || b.res)) slots[14] = { label: '✖', hotkey: 'Escape', name: 'Cancel last', guard: true, tipx: 'Cancel the last queued item (full refund).', act: () => ui.send({ t: 'cancel', id: (same.find((b) => b.queue.length || b.res) || same[0]).id }) };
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
