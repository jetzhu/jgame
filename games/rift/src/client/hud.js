// HUD: resource bar, minimap, selection panel, command card, alerts. Plain DOM, rebuilt only when its inputs change.
// Touch additions (docs/TOUCH.md 3.3, 3.4, 4.2-4.4, 5.1): one delegated listener on the card (the press type, the
// hold tooltip, deferred rebuilds, the two-tap guard of costly buttons, a second tap disarming a mode), cost labels
// on the button faces, the info card and hold card (#inspect), the selection-icon hold menu, the standing tap hint,
// the action rail's state and the mode bar. Overlays (a held tooltip, #inspect, the icon menu) close on the next
// touch, which they consume (GameUI.overlayOpen / closeOverlays, 2.3.4).
// Step 7 (5.1-5.5): the phone info strip (#strip) and its sheet, the message lane (#lane, lane.js), messages routed
// by layout (failures to the strip on phones, location alerts tappable on tablets and the Alert dot on phones), and
// the rail's ⋯ popover on short screens.
import { TYPES, UPGRADES, UP_KEYS, ABILITIES, STATUSES, MAX_SUPPLY } from '../sim/data.js';
import { TILE, TPS } from '../sim/math.js';
import { pulseDots, armorOf, rosterBlock } from '../sim/game.js';
import { isSettled } from '../sim/abilities.js';
import { iconURL, actionIconURL } from './render.js';
import { cardSlots, armorName, salvagePlan, salvageWords, traitsOf } from './card.js';
import { input, layoutClass } from './input-mode.js';
import { arbitrate, laneMode } from './lane.js';
import { G } from './gestures.js';
import { GROUP_KEYS, LOW_KEYS, chipPlan } from './groupchips.js';

/** a press that has moved past its slop (a slide, not a hold): `at` is { x, y, slop } from its pointerdown */
const slid = (at, ev) => !!at && Math.hypot(ev.clientX - at.x, ev.clientY - at.y) > at.slop;
import { tapHint, tapLabel, holdActions, castHint } from './picking.js';
import { autoStatus, autoGlyph, autoOrder } from './routes.js';
import { govLines, govHTML, govSig, topTag, cogTip, govState, STATE_COLOR } from './govview.js';
import { seenBy, veilLine, detectLine, SHIMMER_TEXT, SHIMMER_MORE } from './veilview.js';
import { activeShell } from '../campaign/shell.js';

/** a type's description in this game: a pinnacle's limit is 1 in games of 5 or more players (M7 review: the text
 *  said 2 there too). For a seat with a Chapter 2 roster (`players[s].roster`) the "(in Deep Tier also ...)" promise
 *  gives way to what this battle allows: the Deep Tier units the structure trains or unlocks and the research it
 *  holds or unlocks, split by rosterSplit. A tier-3 structure, whose text lists its Deep Tier contents outright,
 *  reads DESC_ROSTER's plain line before the split instead (client-ui review). A seat without a roster (skirmish,
 *  online, Chapter 1) reads the text as written. */
export const descFor = (game, t, seat = -1) => {
  let d = DESC[t] || '';
  if (TYPES[t] && TYPES[t].limit && game && game.players.length >= 5) d = d.replace('(2 at most)', '(1 at most)');
  const { yes, no } = rosterSplit(game, seat, t);
  if (!yes.length && !no.length) return d;
  const plain = Object.hasOwn(DESC_ROSTER, t);
  d = plain ? DESC_ROSTER[t] : d.replace(/ \(in Deep Tier also [^)]*\)/g, '');
  if (yes.length) d += ` In this battle${plain ? '' : ' also'}: ${yes.join(', ')}.`;
  if (no.length) d += ` Not in this battle: ${no.join(', ')}.`;
  return d;
};
/** the Deep Tier units structure `t` trains or unlocks and the research it holds or unlocks, as plural names, split
 *  into those the seat's roster allows and those it locks; both empty without a roster or outside Deep Tier. Research
 *  another structure holds counts only for a tier-3 structure (the Crane Hall unlocks Fast Fuses at the Armory, and
 *  Weapons and Armor III). Research the seat already has counts as allowed (a Chapter 2 Workshop item is research
 *  done at the start, in `res`, never in your roster: client-ui review), and a unit the roster locks but the seat
 *  fields anyway (a teaching battle's loan, a pre-placed pair) is left out of both lists rather than called absent. */
export function rosterSplit(game, seat, t) {
  const yes = [], no = [];
  const T = TYPES[t];
  const pl = game && seat >= 0 ? game.players[seat] : null;
  if (!T || T.kind !== 'building' || !pl || !pl.roster || game.tech !== 'deep') return { yes, no };
  const units = new Set((T.trains || []).filter((u) => TYPES[u].deep));
  for (const [id, U] of Object.entries(TYPES)) if (U.deep && U.kind !== 'building' && U.trainable !== false && U.faction === T.faction && U.req.includes(t)) units.add(id);
  const fields = (id) => (game.ents || []).some((e) => !e.dead && e.owner === seat && (e.t === id || (TYPES[id].mode && TYPES[id].mode.to === e.t)));
  for (const id of units) {
    const name = TYPES[id].limit ? `the ${TYPES[id].name}` : `${TYPES[id].name}s`;
    if (!rosterBlock(game, seat, id)) yes.push(name);
    else if (!fields(id)) no.push(name);
  }
  const tier3 = T.deep && !T.kitOnly;
  for (const U of Object.values(UPGRADES)) {
    const mine = U.deep && (U.faction ? U.faction === T.faction && (U.at === t || (tier3 && U.req.includes(t))) : tier3 && U.tier === 3);
    if (!mine) continue;
    const have = ((pl.up && pl.up[U.key]) || 0) >= U.level;
    (have || !rosterBlock(game, seat, U.id) ? yes : no).push(U.faction ? U.name : armorName(T.faction, U.id));
  }
  return { yes, no };
}
/** a tier-3 structure's line under a Chapter 2 roster: what it is, without the list DESC names (rosterSplit adds what
 *  this battle allows) */
export const DESC_ROSTER = {
  f_crane: 'Deep Tier. Heavy fabrication hall.',
  t_taproot: 'Deep Tier. Old roots grown down to deep flux. Regenerates.',
  l_lens: 'Deep Tier. A ring of lenses round a floating core.',
};
export const DESC = {
  f_worker: 'Gathers ore and flux, builds and repairs structures and machines. Stays on site while building.',
  f_rifle: 'Cheap ranged infantry. Hits ground and air.',
  f_gren: 'Lobs shells that splash nearby ground enemies. Strong against swarms of light units.',
  f_walker: 'Heavy combat walker with a cannon. Bonus damage against armored targets.',
  f_hawk: 'Gunship. Flies over terrain and hits ground and air.',
  t_worker: 'Gathers ore and flux. Becomes the structure it builds. Regenerates.',
  t_skitter: 'Very fast and cheap melee creature. Regenerates.',
  t_spitter: 'Spits acid at ground and air targets. Regenerates.',
  t_ravager: 'Huge armored brute whose claws cleave groups of ground units. Regenerates quickly.',
  t_wasp: 'Fast flyer with a short-range sting against ground and air. Regenerates.',
  l_worker: 'Gathers ore and flux. Starts a structure and leaves it to build itself. Shielded.',
  l_warden: 'Sturdy short-range fighter with strong shields.',
  l_lancer: 'Long-range beam against ground and air. Bonus damage against armored targets.',
  l_strider: 'Walking crystal that fires arcs of energy, splashing groups of ground units.',
  l_glider: 'Powerful crystal flyer with a long-range beam.',
  f_hub: 'Main base. Trains Engineers; workers drop off resources here. +15 supply.',
  t_hub: 'Main base. Spawns Grubs; workers drop off resources here. +15 supply.',
  l_hub: 'Main base. Forms Motes; workers drop off resources here. +15 supply.',
  f_supply: '+10 supply.', t_supply: '+10 supply.', l_supply: '+10 supply.',
  f_extract: 'Build on a flux vent so workers can gather flux.', t_extract: 'Build on a flux vent so workers can gather flux.', l_extract: 'Build on a flux vent so workers can gather flux.',
  f_barracks: 'Trains Riflemen and Grenadiers (in Deep Tier also Fitters, once an Armory stands).', f_armory: 'Researches weapon and armor upgrades (in Deep Tier also Long Barrels, Afterburners, Quick Anchors and Fast Fuses). Unlocks Grenadiers (in Deep Tier also Fitters and Jackrigs).', f_foundry: 'Builds Walkers (in Deep Tier also Jackrigs, once an Armory stands, and Breakers, once a Crane Hall stands).', f_airstrip: 'Builds Hawks.', f_turret: 'Defensive tower that hits ground and air.',
  t_den: 'Spawns Skitters and Spitters (in Deep Tier also Grafters and Burrbacks, once a Mutation Pool stands).', t_pool: 'Evolves weapon and carapace upgrades (in Deep Tier also Wing Membranes and Clinging Burrs). Unlocks Spitters (in Deep Tier also Grafters and Burrbacks).', t_pit: 'Grows Thrashers (in Deep Tier also Sowers and the Rootmaw, once a Taproot stands).', t_spire: 'Grows Wasps.', t_spine: 'Defensive spine that hits ground and air. Regenerates.',
  l_sanctum: 'Forms Wardens and Lancers (in Deep Tier also Cantors, once an Archive stands).', l_archive: 'Researches weapon and shield upgrades (in Deep Tier also Resonant Shields and Deep Chorus). Unlocks Lancers (in Deep Tier also Cantors).', l_resonator: 'Forms Striders (in Deep Tier also Carillons, and Heliostats once a Lens Garden stands).', l_skyloom: 'Forms Gliders (in Deep Tier also the Gloriole, once a Lens Garden stands).', l_obelisk: 'Defensive obelisk that hits ground and air.',
  // Deep Tier (docs/ADVANCED.md 4): the tier-3 structures; the Crane Hall also builds the Forge pinnacle (M7)
  // Chapter 2's objective (kit-only, never built): the Board's lock on the Sink's valve
  x_governor: 'The Board\'s lock on the Sink\'s valve. It cannot be built or salvaged; a battle may ask you to hold it or to break it.',
  f_crane: 'Deep Tier. Heavy fabrication hall: builds Dockbarges; unlocks Breakers, Fast Fuses and Weapons and Armor III at the Armory.',
  t_taproot: 'Deep Tier. Old roots grown down to deep flux: unlocks Sowers, the Rootmaw and Weapons and Carapace III, evolves Bark Hide and Deep Roots. Regenerates.',
  l_lens: 'Deep Tier. A ring of lenses round a floating core: unlocks Heliostats, the Gloriole and Weapons and Shell III, researches Skysail Facets and Swift Unfolding.',
  // Deep Tier support casters (4.1-4.3, milestone M4): the aimed spell only; the card's trait line describes the
  // automatic ability, and a longer text would push the panel past its height at 1024 px (M4 review)
  f_fitter: 'Deep Tier. Field fitter with a welding rig and a crane arm: Brace (Q) halves blast damage in an area.',
  t_grafter: 'Deep Tier. Gardener-beast: Rotsap (Q) softens enemy armor and spoils their repairs. Regenerates.',
  l_cantor: 'Deep Tier. Crystal singer: Shatter Tone (Q) cracks enemies so they cannot heal.',
  // Deep Tier utility units (4.1-4.3, milestone M5)
  f_outrig: 'Deep Tier. Crane tractor with a light gun against ground units. Anchor (D) turns it into a flak battery against flyers.',
  f_outrig_d: 'Deep Tier. Anchored Jackrig: flak that splashes flyers, bonus against armored ones. It cannot shoot ground or move; Pack (D).',
  t_burr: 'Deep Tier. Quick beast that flicks hooked burrs at ground and air units, slowing them. Regenerates.',
  l_carillon: 'Deep Tier. Squat bell walker: every hit rings out round it, striking every enemy ground unit nearby.',
  // Deep Tier siege units (4.1-4.3, milestone M6)
  f_breaker: 'Deep Tier. Slow mortar carriage: shells land where the target stood, wrecking structures from 10 tiles. No anti-air.',
  t_sower: 'Deep Tier. Siege beast: seed pods grow brambles that grind units and stone. No anti-air. Regenerates.',
  l_helio: 'Deep Tier. Crystal walker with only a glint folded. Unfold (D) to beam structures from 11 tiles.',
  l_helio_d: 'Deep Tier. Unfolded Heliostat: a long beam that breaks structures, from 4 to 11 tiles. It cannot move; Fold (D).',
  // Deep Tier pinnacles (4.1-4.3, milestone M7): at most 2 per player (1 with 5 or more players)
  f_dock: 'Deep Tier. Pinnacle (2 at most). Flying repair barge whose cranes mend machines below it; Broadside (E) shells an area. No anti-air.',
  t_rootmaw: 'Deep Tier. Pinnacle (2 at most). Huge root beast whose lash drains health back; Shed Thorns (E) when surrounded. Regenerates.',
  l_lode: 'Deep Tier. Pinnacle (2 at most). Floating crystal star: settled, its shields guard its escort; Flare (E) burns small units near it.',
};
/** the statuses on an entity now with seconds left, for the info card: [[name, seconds]] (docs/ADVANCED.md 3.6).
 *  Mending is left out (3.6 "shown as: none"): it comes from an aura and is renewed every half second, so its
 *  countdown would always read 1 s, and the Grafter's trait line already says what it does */
const CARD_STATUSES = Object.keys(STATUSES).filter((k) => k !== 'mend');
export function statusList(e, game) {
  const out = [];
  for (const k of CARD_STATUSES) {
    const until = e[STATUSES[k].field] || 0;
    if (until > game.tick) out.push([STATUSES[k].name, Math.ceil((until - game.tick) / TPS)]);
  }
  return out;
}
/** the card's armour figure: the type's with the owner's research and Armor level; while Rotted (3.6) the armour a
 *  hit meets now (the sim's armorOf) in bold, with the usual figure beside it: "Armor <b>0</b> (2, Rotted)" */
export function armorHTML(game, e) {
  const T = TYPES[e.t], E = e.T || T;
  const owner = e.owner >= 0 ? game.players[e.owner] : null;
  const armor = E.armor + (T.kind === 'unit' && owner ? owner.up.a : 0);
  const now = e.T ? armorOf(game, e) : armor;
  return now < armor ? `Armor <b>${now}</b> (${armor}, Rotted)` : `Armor <b>${armor}</b>`;
}
/** the M4 part of an entity's signature (energy, ready ticks, wind-up, statuses): '' for everything without them */
export function abilitySig(e, game) {
  if (!e.en && !e.ready && !e.castAt && !e.slowUntil && !e.braceUntil && !e.rotUntil && !e.searUntil && !e.modeUntil && !e.cov && !e.coverUntil && !e.shakeUntil) return '';
  if (e.cov) return `${coverLine(e, game)}:${abilitySig({ ...e, cov: null }, game)}`;
  return `${e.en}:${e.ready ? Object.values(e.ready).map((t) => Math.max(0, Math.ceil((t - game.tick) / TPS))).join(',') : ''}:${e.castAt ? 1 : 0}:${statusList(e, game).map((s) => s.join('')).join(',')}:${e.modeUntil ? Math.ceil((e.modeUntil - game.tick) / TPS) : ''}`;
}
/** Covering Light's state on a Gloriole (M7, ADVANCED.md 4.3; AUTOMATION.md 2.2: a patrolling one never covers), or '' */
export function coverLine(e, game) {
  const T = TYPES[e.t];
  if (!T.abilities || !T.abilities.includes('cover')) return '';
  const o = e.orders && e.orders[0];
  if (o && o.k === 'patrol') return 'Covering Light: off while patrolling (Guard lets it cover)';
  if (!(e.sh > 0)) return 'Covering Light: off, no shields';
  return isSettled(game, e) ? 'Covering Light: on' : 'Covering Light: off while moving';
}
/** a form switch in progress (Deep Tier M5): "Anchoring: 2 s" / "Packing: 1 s", or '' */
export function switchLine(e, game) {
  if (!e.modeUntil || !TYPES[e.t].mode) return '';
  const to = TYPES[TYPES[e.t].mode.to];
  const verb = to.trainable === false ? `${TYPES[e.t].mode.verb.replace(/e$/, '')}ing` : 'Packing';
  return `${verb}: ${Math.max(1, Math.ceil((e.modeUntil - game.tick) / TPS))} s`;
}

/** the research of a seat that changed this type (docs/ADVANCED.md 3.1): names, for the info card */
export function researchedFor(owner, t) {
  const T = TYPES[t];
  if (!owner || !T) return [];
  const out = [];
  for (const U of Object.values(UPGRADES)) {
    const fx = U.effect;
    if (!fx || (owner.up[U.key] || 0) < U.level) continue;
    if ((fx.types && fx.types.includes(t)) || (fx.faction && fx.faction === T.faction && T.kind === 'unit')) out.push(U.name);
  }
  return out;
}
/** a range in tiles: whole, or with one decimal (Long Barrels: 5.5) */
const tilesText = (r) => { const t = Math.round((r * 10) / TILE) / 10; return String(Math.max(1, t)); };

const el = (id) => document.getElementById(id);
const touchType = (t) => !!t && t !== 'mouse';
/** the Clear rail label for each level of GameUI.clear() (3.3) */
const CLEAR_LABEL = { overlay: 'Close', confirm: 'Cancel', place: 'Cancel', mode: 'Cancel', sub: 'Back', queue: 'Queue off', selection: 'Clear' };
const ACT_LABEL = { repair: 'Repair', return: 'Return cargo', select: 'Select', selectType: 'Select type', rally: 'Rally here', gather: 'Gather', move: 'Move here', stopPatrol: 'Stop patrol', autonomy: 'Autonomy' };
/** the selection panel's Patrol and Guard glyphs, drawn (a font may lack the characters): a looped arrow, a shield */
const AG_SVG = {
  patrol: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M9.6 4.2A4 3.4 0 1 0 9.8 7.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M7.4 2.6L10 4.4L7.6 6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  guard: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M6 1.2L10.2 2.6L9.8 6.6Q9 9.6 6 10.9Q3 9.6 2.2 6.6L1.8 2.6Z" fill="currentColor" fill-opacity="0.45" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
};
/** a unit's Patrol or Guard status line (docs/AUTOMATION.md 2.6), seen by its owner and allies only */
const statusFor = (e, game, seat) => {
  if (!e.orders || seat < 0 || e.owner < 0 || !game.players[seat] || game.players[e.owner].team !== game.players[seat].team) return null;
  return autoStatus(game, e);
};

/** ' (+14 vs armored, +60 vs structures)' for a weapon's bonus damage, '' without one */
export function bonusText(B) {
  if (!B) return '';
  const parts = [];
  if (B.armored) parts.push(`+${B.armored} vs armored`);
  if (B.light) parts.push(`+${B.light} vs light`);
  if (B.structure) parts.push(`+${B.structure} vs structures`);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

/**
 * The body of an entity's info: name, owner, bars, armor, weapon, cargo, construction, flux left, description. The
 * selection panel (with its production queue) and the info / hold card share it (4.3).
 */
/** The goal line of an entity on the info card (Chapter 2's shell words), or null (no goal, not a goal entity). */
export function goalRoleOf(game, e, seat, shell = activeShell()) {
  const g = game.goal;
  if (!g || !shell.goalRole) return null;
  const role = g.tids.includes(e.id) ? 'target' : g.gids.includes(e.id) ? 'guard' : null;
  if (!role) return null;
  const me = game.players[seat];
  return shell.goalRole(role, !!me && me.team === g.team);
}
export function entityCardHTML(e, game, seat, { queue = false, portrait = 96 } = {}) {
  const T = TYPES[e.t];
  const owner = e.owner >= 0 ? game.players[e.owner] : null;
  const color = owner ? owner.color : '#cccccc';
  let html = `<div class="single"><img class="portrait" src="${iconURL(e.t, color, portrait)}" alt=""><div class="info">`;
  html += `<div class="name"${DESC[e.t] ? ` title="${esc(descFor(game, e.t, e.owner >= 0 ? e.owner : seat))}"` : ''}>${T.name}${owner ? ` <small style="color:${color}">${esc(owner.name)}</small>` : ''}</div>`;
  // a Chapter 2 goal entity says whether it is the viewer's guard or target (theirs or ours; C0+C1 review)
  const role = goalRoleOf(game, e, seat);
  if (role) html += `<div class="stat goalrole">${esc(role)}</div>`;
  if (T.kind === 'resource') {
    html += `<div class="stat">${e.t === 'ore' ? 'Ore' : 'Flux'} remaining: <b>${e.amount}</b></div>`;
  } else {
    // a governed hub in the selection panel: Armor beside the bars and no description, so its queue stays in view (5.7)
    const tight = queue && e.gov && typeof e.gov === 'object' && e.owner === seat;
    if (tight) html += `<div class="barrow">`;
    html += `<div class="bars"><div class="hpbar"><i style="width:${(100 * e.hp) / T.hp}%"></i><span>${Math.max(0, e.hp)} / ${T.hp}</span></div>`;
    if (T.shields) html += `<div class="shbar"><i style="width:${(100 * e.sh) / T.shields}%"></i><span>${e.sh} / ${T.shields}</span></div>`;
    html += `</div>`;
    const up = owner ? owner.up : { w: 0, a: 0 };
    const E = e.T || T; // the effective type: the owner's research included (docs/ADVANCED.md 3.1)
    html += `<div class="stat">${armorHTML(game, e)}`;
    if (E.weapon) {
      const w = E.weapon;
      html += ` · Damage <b>${w.dmg + w.up * up.w}</b>${bonusText(w.bonus)}${w.splash ? ' splash' : ''} · Range <b>${tilesText(w.range)}</b> · ${w.air && w.ground ? 'ground & air' : w.air ? 'air' : w.nobld ? 'ground units' : 'ground'}`;
    }
    html += `</div>`;
    if (tight) html += `</div>`;
    const ups = researchedFor(owner, e.t);
    if (ups.length) html += `<div class="stat">Improved by <b>${ups.join(', ')}</b></div>`;
    // Deep Tier casters (docs/ADVANCED.md 3.4, 8.1): energy for own units, the automatic abilities as trait lines, and
    // the statuses on anything seen
    if (E.energy && e.owner === seat) html += `<div class="stat energy">Energy <b>${e.en}</b> / ${E.energy.max}${e.castAt ? ' · casting' : ''}</div>`;
    const sw = switchLine(e, game) || coverLine(e, game);
    if (sw) html += `<div class="stat energy">${sw}</div>`;
    const traits = traitsOf(e.t);
    for (const A of traits) html += `<div class="stat trait" title="${esc(A.desc)}"><b>${A.name}</b>: ${esc(A.desc)}</div>`;
    // Lie low (H1): an own unit's hiding line, a tower's or main building's detection line (Deep Tier games)
    const vl = veilLine(game, e, seat) || detectLine(game, e);
    if (vl) html += `<div class="stat veil">${esc(vl)}</div>`;
    const sts = statusList(e, game);
    if (sts.length) html += `<div class="stat status">${sts.map(([n, s]) => `<b>${n}</b> ${s} s`).join(' · ')}</div>`;
    if (e.carry) html += `<div class="stat">Carrying ${e.carry} ${e.carryKind === 1 ? 'ore' : 'flux'}</div>`;
    const auto = statusFor(e, game, seat);
    if (auto) html += `<div class="stat auto" data-auto="${autoGlyph(e)}">${esc(auto)}</div>`;
    // Base Autonomy (docs/AUTOMATION.md 5.7): a governed hub's lines and meter; a unit of a base says whose it is
    if (e.gov && typeof e.gov === 'object') html += govHTML(govLines(game, seat, e), esc);
    else if (e.gov && e.owner === seat) { const c = cogTip(game, e); if (c) html += `<div class="stat cog">${esc(c)}</div>`; }
    if (T.kind === 'building' && !e.done) html += `<div class="stat">Under construction: ${Math.floor((100 * e.prog) / T.time)}%</div>`;
    if (e.salv && owner) html += `<div class="stat salv">${salvageWords(owner.faction).verb}: gone in <b>${Math.ceil(e.salv / TPS)} s</b></div>`;
    if (T.tags.includes('extractor')) {
      const v = game.byId.get(e.link);
      html += `<div class="stat">Flux remaining: <b>${v ? v.amount : 0}</b></div>`;
    }
    if (queue && e.owner === seat && e.queue && (e.queue.length || e.res)) {
      html += `<div class="queue">`;
      if (e.res) {
        const U = UPGRADES[e.res.up];
        html += `<button class="qitem" data-cancel="${e.id}" title="Cancel research"><span class="up">${U.name}</span><i style="width:${(100 * e.res.prog) / U.time}%"></i></button>`;
      }
      e.queue.forEach((q, i) => {
        const f = i === 0 ? (100 * e.qprog) / TYPES[q].time : 0;
        html += `<button class="qitem" data-cancel="${e.id}" title="Cancel (refund)"><img src="${iconURL(q, color, 48)}" alt=""><i style="width:${f}%"></i></button>`;
      });
      html += `</div>`;
    }
    // with trait lines the selection panel leaves the description out (M7 review: a Gloriole's trait and Covering
    // Light lines pushed it half out of the 147 px panel at 1024-1400 px wide); it stays the name's tooltip, and the
    // info / hold card (queue false) keeps it
    if ((T.desc || DESC[e.t]) && !tight && !(queue && traits.length)) html += `<div class="desc${traits.length ? ' one' : ''}">${descFor(game, e.t, e.owner >= 0 ? e.owner : seat)}</div>`;
  }
  html += `</div></div>`;
  return html;
}

export class Hud {
  constructor(ui) {
    this.ui = ui; // the controller (main.js) with game, seat, sel, mode, send(), etc.
    // console accent follows the local player's faction (style.css #hud[data-fac])
    const me = ui.seat >= 0 ? ui.game.players[ui.seat] : null;
    document.getElementById('hud').dataset.fac = me ? me.faction : 'spec';
    this.cardSig = '';
    this.panelSig = '';
    this.msgs = [];
    this.mini = el('minimap');
    this.mctx = this.mini.getContext('2d');
    this.cardEl = el('card');
    this.panelEl = el('panel');
    this.tip = el('tip');
    this.inspectEl = el('inspect');
    this.selMenu = el('selMenu');
    this.buttons = [];
    this.handlers = [];
    this.pressing = null; // the card press in progress: { i, name, id, timer }
    this.cardDirty = false; // a rebuild was deferred while a button is pressed
    this.lastPressType = input.last; // pointerType of the last card press; hotkeys set it from input.last
    this.suppressClick = null; // slot name whose next click does nothing (a hold showed the tooltip)
    this.armed = null; // the two-tap guard: { name, key, until, msg }; key: what it was armed for (Salvage: the ids)
    this.tipHeld = false; // a hold showed the tooltip; after release it stays as an overlay
    this.tipHover = -1; // the card slot under the mouse (its tooltip is shown), -1 for none
    this.tipOverlay = false;
    this.panelPress = false; // a pointer is down on the panel: defer its rebuild so the click lands
    this.panelDirty = false;
    this.inspectKind = null; // 'info' | 'hold' while #inspect shows
    this.bindCard();
    this.bindPanel();
    this.bindTouchBits();
    this.bindStrip();
    this.initGroups();
  }

  on(t, ev, fn, o) { if (!t) return; t.addEventListener(ev, fn, o); this.handlers.push([t, ev, fn, o]); }
  destroy() {
    for (const [t, ev, fn, o] of this.handlers) t.removeEventListener(ev, fn, o);
    this.handlers = [];
    if (this.pressing) clearTimeout(this.pressing.timer);
    clearTimeout(this.tipTimer); clearTimeout(this.inspectTimer); clearTimeout(this.selTimer); clearTimeout(this.stripMsgTimer); clearTimeout(this.chipTimer);
    this.tip.hidden = true;
    this.laneRestore();
    const sm = el('stripMsg'); if (sm) sm.hidden = true;
    const sh = el('sheet'); if (sh) sh.hidden = true;
    const mn = el('stripMain'); if (mn) mn.innerHTML = '';
    el('rail')?.classList.remove('more-open');
    if (this.inspectEl) this.inspectEl.hidden = true;
    if (this.selMenu) this.selMenu.hidden = true;
  }

  // ------------------------------------------------------------------ group chips (docs/CAMPAIGN.md 7.2)
  // Ten chips beside the selection panel, in keyboard order 1-9, 0 (- and = zoom, so they are not groups). Tap an
  // empty chip: save the selection. Tap a filled chip: select the group (twice: centre on it); with Queue on, add the
  // selection to it. Press and hold a filled chip: replace it with the current selection. A landscape phone shows
  // 1-4 and a "more" chip whose strip holds 5-9 and 0; the first filled ones of those also show above it (chipPlan).
  initGroups() {
    const box = el('groups');
    this.groupsEl = box;
    this.groupSig = '';
    this.chips = new Map();
    this.groupsMore = false;
    if (!box) return;
    box.hidden = this.ui.seat < 0;
    box.innerHTML = '';
    box.classList.remove('more-open');
    const hi = document.createElement('div');
    hi.id = 'grpHi';
    const more = document.createElement('button');
    more.className = 'grp grpMore';
    more.id = 'grpMore';
    more.title = 'Groups 5 to 9 and 0';
    more.innerHTML = '<kbd>\u22ef</kbd><span>5\u20130</span>';
    more.addEventListener('pointerdown', (ev) => ev.preventDefault());
    more.addEventListener('pointerup', (ev) => { ev.preventDefault(); if (this.ui.touchInput) this.ui.touchInput(); this.groupsMoreOpen(!this.groupsMore); });
    more.addEventListener('contextmenu', (ev) => ev.preventDefault());
    for (const n of GROUP_KEYS) {
      const b = document.createElement('button');
      b.className = 'grp';
      b.id = `grp${n}`;
      b.dataset.n = n;
      b.title = `Group ${n}: tap to save or select, hold to replace`;
      b.innerHTML = `<kbd>${n}</kbd><span></span>`;
      let timer = 0, held = false, at = null;
      // a tap or hold on a chip in the open "more" strip closes it, like the rail's ⋯ popover
      const fromStrip = () => { if (this.groupsMore && b.parentElement === hi) this.groupsMoreOpen(false); };
      const down = (ev) => {
        ev.preventDefault();
        held = false;
        clearTimeout(timer);
        at = ev.pointerType === 'mouse' ? null : { x: ev.clientX, y: ev.clientY, slop: G.SLOP[ev.pointerType] ?? G.SLOP.touch };
        if (this.ui.touchInput) this.ui.touchInput();
        if (this.ui.group(n).length) {
          b.classList.add('hold');
          timer = setTimeout(() => { held = true; b.classList.remove('hold'); this.ui.groupSet(n); this.message(`Group ${n} replaced`); if (navigator.vibrate) navigator.vibrate(8); fromStrip(); }, G.CHIP_HOLD_MS);
        }
      };
      const up = (ev) => {
        ev.preventDefault();
        clearTimeout(timer);
        b.classList.remove('hold');
        if (held) return;
        if (this.ui.group(n).length) {
          // with Queue on, a tap on a filled chip adds the selection to the group (2.2)
          const own = this.ui.ownSelected();
          if (this.ui.queue && own.length) {
            const before = this.ui.group(n).length;
            this.ui.groupAdd(n);
            this.message(`Group ${n}: +${this.ui.group(n).length - before}`);
          } else this.ui.groupRecall(n);
        } else if (this.ui.ownSelected().length) { this.ui.groupSet(n); this.message(`Group ${n} saved`); }
        fromStrip();
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      // a finger sliding off the chip (touch is captured, so the up still lands here) is neither a tap nor a hold
      b.addEventListener('pointermove', (ev) => {
        if (!at || held || Math.hypot(ev.clientX - at.x, ev.clientY - at.y) <= at.slop) return;
        clearTimeout(timer); held = true; at = null; b.classList.remove('hold');
      });
      b.addEventListener('pointerleave', () => { clearTimeout(timer); b.classList.remove('hold'); });
      b.addEventListener('pointercancel', () => { clearTimeout(timer); held = true; b.classList.remove('hold'); }); // a system interruption: no tap
      b.addEventListener('contextmenu', (ev) => ev.preventDefault());
      (n >= 1 && n <= LOW_KEYS ? box : hi).appendChild(b);
      this.chips.set(n, b);
    }
    box.appendChild(hi);
    box.appendChild(more);
    this.updateGroups(true);
  }

  /** open or close the landscape phone's strip of groups 5-9 and 0: an overlay like the rail's ⋯ popover (2.3.4),
   *  so only one of the two is open at a time */
  groupsMoreOpen(on) {
    this.groupsMore = !!on;
    if (this.groupsMore) { this.closeMore(); this.closeSheet(); }
    if (!this.groupsEl) return;
    this.groupsEl.classList.toggle('more-open', this.groupsMore);
    const m = el('grpMore');
    if (m) m.classList.toggle('on', this.groupsMore);
  }

  updateGroups(force) {
    if (!this.groupsEl || this.ui.seat < 0 || !this.chips) return;
    // the strip exists on a landscape phone only: a layout change (a rotation) closes it
    if (this.groupsMore && input.layout !== 'phoneL') this.groupsMoreOpen(false);
    const Gs = this.ui.groups || {};
    const live = (id) => { const e = this.ui.game.byId.get(id); return e && !e.dead; };
    const counts = GROUP_KEYS.map((n) => { const g = Gs[n]; return g && g.length ? g.filter(live).length : 0; });
    // a landscape phone's room above its chips: two rows of higher groups (three chips beside and above "more") need
    // 308 px plus the bottom inset under a 48 px top bar; a screen under 380 px tall shows one (beside "more")
    if (!this.shortMq && typeof matchMedia === 'function') this.shortMq = matchMedia('(max-height: 379px)');
    const plan = chipPlan(counts, this.shortMq && this.shortMq.matches ? 1 : 3);
    if (!force && plan.sig === this.groupSig) return;
    this.groupSig = plan.sig;
    GROUP_KEYS.forEach((n, i) => {
      const b = this.chips.get(n), c = counts[i];
      b.classList.toggle('filled', c > 0);
      b.classList.toggle('inl', plan.inline.includes(n));
      b.querySelector('span').textContent = c ? String(c) : '+';
    });
    const m = el('grpMore');
    if (m) m.classList.toggle('filled', plan.behind.length > 0);
  }

  // ------------------------------------------------------------------ top bar
  updateTop(game, seat) {
    const pl = game.players[seat >= 0 ? seat : 0];
    if (seat < 0) {
      el('resOre').textContent = '—'; el('resFlux').textContent = '—'; el('resSupply').textContent = '—';
    } else {
      // while bases hold funds, the free money is the main number and the tag says how much is set aside (5.3);
      // without earmarks the bar is exactly as before
      const tag = topTag(game, seat);
      el('resOre').textContent = tag ? tag.freeOre : pl.ore;
      el('resFlux').textContent = tag ? tag.freeFlux : pl.flux;
      const t = el('resBases');
      if (t) {
        const txt = tag ? tag.text : '';
        if (t.textContent !== txt) t.textContent = txt;
        t.hidden = !tag;
        if (tag && t.title !== tag.tip) t.title = tag.tip;
      }
      const sup = el('resSupply');
      sup.textContent = `${pl.supply}/${pl.supplyCap}`;
      sup.parentElement.classList.toggle('blocked', pl.supply >= pl.supplyCap && pl.supplyCap < MAX_SUPPLY);
    }
    this.updateGroups(false);
    const s = Math.floor(game.tick / TPS);
    el('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /** A tap on a top bar item explains it in one sentence (4.4); the clock shows the objective. Touch UI only. */
  explain(what) {
    const { game, seat } = this.ui;
    if (seat < 0) return;
    const pl = game.players[seat];
    const named = (tag) => { const k = Object.keys(TYPES).find((t) => TYPES[t].faction === pl.faction && TYPES[t].kind === 'building' && TYPES[t].tags.includes(tag)); return k ? TYPES[k].name : ''; };
    const supplyName = (() => { const k = Object.keys(TYPES).find((t) => TYPES[t].faction === pl.faction && TYPES[t].provides === 10); return k ? TYPES[k].name : 'supply structure'; })();
    let text = '';
    if (what === 'ore') { const tag = topTag(game, seat); text = tag ? `Ore: ${tag.freeOre} free. ${tag.tip}.` : `Ore: ${pl.ore}. Workers mine it from ore nodes. Almost everything costs ore.`; }
    else if (what === 'flux') text = `Flux: ${pl.flux}. Build a ${named('extractor') || 'pump'} on a vent and send workers into it.`;
    else if (what === 'supply') {
      const blocked = pl.supply >= pl.supplyCap && pl.supplyCap < MAX_SUPPLY;
      text = blocked ? `Supply blocked: build a ${supplyName}.` : `Supply: ${pl.supply} used of ${pl.supplyCap}. Build a ${supplyName} for 10 more.`;
    } else if (what === 'clock') {
      const obj = el('objective');
      // phones and narrow tablets keep the objective behind the clock: it shows in the lane for 4 s (5.1)
      if (obj && !obj.hidden && obj.textContent.trim() && laneMode(layoutClass(), window.innerWidth) === 'one') { this.ui.flashObjective(4000); return; }
      const t = obj && obj.textContent.trim();
      text = `Objective: ${t || 'destroy every enemy structure.'}`;
    }
    if (text) this.message(text, 'info', 4000);
  }

  // ------------------------------------------------------------------ alerts
  /**
   * A message. at: { x, y } world point of a location alert (an attack, a finished structure): on tablets the alert
   * is tappable and centres there; on phones it only lights the rail's Alert dot (the lane holds no alerts, 5.1).
   * Other messages (failures of the player's own action, short notes) go to the info strip on phones (3.2).
   * Without the touch UI everything is as before.
   */
  message(text, kind = 'info', ms = 2600, at = null) {
    const now = performance.now();
    if (this.msgs.some((m) => m.text === text && now - m.t < 1500)) return;
    const lm = input.touchUI ? laneMode(layoutClass(), window.innerWidth) : 'off';
    const phone = input.touchUI && /^phone/.test(layoutClass());
    // the 1.5 s dedupe list keeps the last 20 on every path (a long phone battle must not grow it without end)
    const remember = (m) => { this.msgs.push(m); if (this.msgs.length > 20) this.msgs.splice(0, this.msgs.length - 20); };
    if (lm === 'one' && at) { remember({ text, t: now }); return; } // the Alert dot carries it
    if (phone) { remember({ text, t: now }); this.stripMessage(text, kind, Math.max(ms, 2000)); return; }
    const box = el('alerts');
    const d = document.createElement('div');
    d.className = `alert ${kind}`;
    d.textContent = text;
    if (at && input.touchUI) {
      d.classList.add('loc');
      d.addEventListener('click', () => { this.ui.centerOn(at.x, at.y); d.remove(); });
    }
    box.appendChild(d);
    remember({ text, t: now, d });
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => d.classList.add('fade'), ms);
    setTimeout(() => d.remove(), ms + 800);
  }

  /** Take back a message that no longer holds (a "press again to confirm" after the press): off the alerts and the
   *  phone strip, and out of the dedupe list so the same text can show again at once. */
  retractMessage(text) {
    if (!text) return;
    for (const m of this.msgs) if (m.text === text) { if (m.d) m.d.remove(); m.t = -Infinity; }
    const strip = el('stripMsg');
    const span = strip && strip.querySelector('span');
    if (span && !strip.hidden && span.textContent === text) { strip.hidden = true; clearTimeout(this.stripMsgTimer); }
  }

  /** A line in the phone info strip for ms (dismiss: with a ✕, until tapped or ms). */
  stripMessage(text, kind = 'info', ms = 2000, dismiss = false) {
    const m = el('stripMsg');
    if (!m) return;
    m.className = `${kind}${dismiss ? ' dismiss' : ''}`;
    m.querySelector('span').textContent = text;
    m.hidden = false;
    clearTimeout(this.stripMsgTimer);
    this.stripMsgTimer = setTimeout(() => { m.hidden = true; }, ms);
  }

  // ------------------------------------------------------------------ minimap
  drawMinimap(view) {
    const { game } = this.ui;
    const R = this.ui.renderer;
    const c = this.mini, ctx = this.mctx;
    const m = game.map;
    const W = c.width, H = c.height;
    const k = Math.min(W / m.w, H / m.h);
    const ox = (W - m.w * k) / 2, oy = (H - m.h * k) / 2;
    this.mk = { k, ox, oy };
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    if (R.minimapBase) ctx.drawImage(R.minimapBase, ox, oy, m.w * k, m.h * k);
    const vis = view.vision;
    // entities
    for (const e of game.ents) {
      if (e.dead || e.inside) continue;
      const T = TYPES[e.t];
      let col, s;
      if (T.kind === 'resource') {
        // muted and small: the amber and green player colours must not blend with ore and vents (8-player maps)
        if (!view.showAll && !vis.exploredAt(e.x, e.y)) continue;
        col = e.t === 'ore' ? '#a8763a' : '#4f9c5c';
        s = Math.max(1.5, T.size[0] * k * 0.8);
      } else {
        if (!view.showAll && e.owner !== view.seat && !(view.allies && view.allies.has(e.owner)) && !vis.visibleAt(e.x, e.y)) continue;
        if (e.veil && !view.showAll && !seenBy(game, e, view.seat)) continue; // lying low (H1): not on the minimap
        col = game.players[e.owner].color;
        s = T.size ? Math.max(2, T.size[0] * k) : Math.max(2, k * 0.9);
      }
      ctx.fillStyle = col;
      ctx.fillRect(ox + (e.x / TILE) * k - s / 2, oy + (e.y / TILE) * k - s / 2, s, s);
    }
    // remembered enemy buildings
    if (!view.showAll) {
      for (const g of vis.memory.values()) {
        if (vis.visibleAt(g.x, g.y)) continue;
        const T = TYPES[g.t];
        ctx.fillStyle = game.players[g.owner].color;
        ctx.globalAlpha = 0.6;
        ctx.fillRect(ox + (g.x / TILE) * k - (T.size[0] * k) / 2, oy + (g.y / TILE) * k - (T.size[1] * k) / 2, T.size[0] * k, T.size[1] * k);
        ctx.globalAlpha = 1;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(vis.canvas, ox, oy, m.w * k, m.h * k);
    }
    // Base Autonomy (docs/AUTOMATION.md 5.7): a ring in the state colour on each governed hub of the side and its
    // allies, so a stalled base shows without selecting it (the hubs are few: pl.govs). A ring with a dark centre, not
    // a filled dot: green, amber and red dots read as team colours next to the unit and structure marks (A2 review)
    for (const p of game.players) {
      if (!p.govs || !(view.showAll || p.seat === view.seat || (view.allies && view.allies.has(p.seat)))) continue;
      for (const id of p.govs) {
        const b = game.byId.get(id);
        const st = b && !b.dead ? govState(b) : null;
        if (!st) continue;
        const px = ox + (b.x / TILE) * k, py = oy + (b.y / TILE) * k - Math.max(4, 2.2 * k);
        ctx.fillStyle = '#05080c';
        ctx.beginPath(); ctx.arc(px, py, 4.2, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = STATE_COLOR[st];
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(px, py, 2.7, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // a Chapter 2 battle's goal (goal.js, docs/CHAPTER2.md 7.1), told apart by shape, in white on a dark rim (no team
    // colour is white): a target still standing gets a ring with four crosshair ticks, a guard a diamond. A structure
    // shows seen or not (the briefing names it, and it does not move); a target unit only while the side sees it, so
    // the minimap never tracks it through the fog. No goal, no work
    if (game.goal) {
      for (const [ids, guard] of [[game.goal.tids, false], [game.goal.gids, true]]) {
        for (const id of ids) {
          const e = game.byId.get(id);
          if (!e || e.dead) continue;
          const T = TYPES[e.t];
          // a target unit out of sight: at its last-seen position, dimmed (C4; never tracked through the fog)
          let at = e, dim = false;
          if (T.kind === 'unit' && !view.showAll && e.owner !== view.seat && !(view.allies && view.allies.has(e.owner))) {
            const seen = this.goalSeen || (this.goalSeen = new Map());
            if (vis.visibleAt(e.x, e.y) && !(e.veil && !seenBy(game, e, view.seat))) seen.set(id, { x: e.x, y: e.y });
            else { at = seen.get(id); dim = true; if (!at) continue; }
          }
          const r = Math.max(4, ((T.size ? T.size[0] : 1) * k) / 2 + 2.5);
          const px = ox + (at.x / TILE) * k, py = oy + (at.y / TILE) * k;
          const shape = () => {
            ctx.beginPath();
            if (guard) { const d = r * 1.25; ctx.moveTo(px, py - d); ctx.lineTo(px + d, py); ctx.lineTo(px, py + d); ctx.lineTo(px - d, py); ctx.closePath(); } else {
              ctx.arc(px, py, r, 0, Math.PI * 2);
              const t0 = r - 1.5, t1 = r + 3;
              ctx.moveTo(px, py - t0); ctx.lineTo(px, py - t1); ctx.moveTo(px, py + t0); ctx.lineTo(px, py + t1);
              ctx.moveTo(px - t0, py); ctx.lineTo(px - t1, py); ctx.moveTo(px + t0, py); ctx.lineTo(px + t1, py);
            }
          };
          if (dim) ctx.globalAlpha = 0.5;
          ctx.lineWidth = 3.5; ctx.strokeStyle = '#05080c'; shape(); ctx.stroke();
          ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffffff'; shape(); ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
    }
    // Rift Pulse (docs/DESIGN.md 2.2.2): every enemy position as the same light dot with a dark rim, over the units and
    // the fog, while a pulse of the local side is active; two paths for all dots, so 8-player maps stay cheap
    const now = this.ui.animT ?? performance.now();
    R.pulseStat.mini = view.showAll ? 0 : this.drawPulseDots(ctx, game, view.seat, k, ox, oy, now);
    // pings (stamped and aged on the animation clock, so they freeze during a pause)
    for (const p of this.ui.pings) {
      const t = (now - p.t0) / 2500;
      if (t > 1) continue;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 1 - t;
      ctx.beginPath(); ctx.arc(ox + (p.x / TILE) * k, oy + (p.y / TILE) * k, 4 + 14 * ((t * 3) % 1), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // camera rect
    const cam = this.ui.cam;
    const vw = this.ui.canvas.clientWidth / cam.zoom, vh = this.ui.canvas.clientHeight / cam.zoom;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + cam.x * k + 0.5, oy + cam.y * k + 0.5, vw * k, vh * k);
  }

  /** the Rift Pulse dots on the minimap; returns how many */
  drawPulseDots(ctx, game, seat, k, ox, oy, now) {
    const pts = pulseDots(game, seat, this.pulseBuf || (this.pulseBuf = []));
    if (!pts.length) return 0;
    const p = 0.5 + 0.5 * Math.sin(now / 260);
    const r = 1.3 + 0.5 * p;
    for (const [col, rr, a] of [['#060b12', r + 1, 0.8], ['#eef5ff', r, 0.8 + 0.2 * p]]) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        const x = ox + (pts[i] / TILE) * k, y = oy + (pts[i + 1] / TILE) * k;
        ctx.moveTo(x + rr, y);
        ctx.arc(x, y, rr, 0, Math.PI * 2);
      }
      ctx.globalAlpha = a;
      ctx.fillStyle = col;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    return pts.length / 2;
  }

  /** minimap pixel -> world tile coords */
  miniToTile(px, py) {
    const { k, ox, oy } = this.mk || { k: 1, ox: 0, oy: 0 };
    return [(px - ox) / k, (py - oy) / k];
  }

  // ------------------------------------------------------------------ selection panel
  bindPanel() {
    const P = this.panelEl;
    if (!P) return;
    // after the release, the click still has to land on the same element: keep deferring briefly (the next HUD
    // tick rebuilds once the click is in, or 350 ms later)
    const endPress = () => {
      this.panelPress = false;
      this.panelHoldUntil = performance.now() + 350;
      clearTimeout(this.selTimer);
    };
    this.on(P, 'pointerdown', (ev) => {
      this.panelPress = true;
      this.suppressPanel = null;
      // tablets: hold a selection icon for the menu with Only this type / Remove type (4.4)
      const m = ev.target.closest && ev.target.closest('.mini-unit');
      clearTimeout(this.selTimer);
      this.panelDown = null;
      if (m && touchType(ev.pointerType)) {
        const id = Number(m.dataset.id);
        this.panelDown = { x: ev.clientX, y: ev.clientY, slop: G.SLOP[ev.pointerType] ?? G.SLOP.touch };
        this.selTimer = setTimeout(() => { this.suppressPanel = id; this.openSelMenu(id, m.getBoundingClientRect()); }, G.HOLD_MS);
      }
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) this.on(P, ev, endPress);
    // a slide past the slop is no hold
    this.on(P, 'pointermove', (ev) => { if (slid(this.panelDown, ev)) { this.panelDown = null; clearTimeout(this.selTimer); } });
    this.on(P, 'click', (ev) => {
      this.panelHoldUntil = 0;
      const q = ev.target.closest('[data-cancel]');
      if (q) { this.ui.send({ t: 'cancel', id: Number(q.dataset.cancel) }); return; }
      const b = ev.target.closest('.mini-unit');
      if (!b) return;
      const id = Number(b.dataset.id);
      if (this.suppressPanel === id) { this.suppressPanel = null; return; }
      const { game } = this.ui;
      if (ev.shiftKey) this.ui.setSelection(this.ui.sel.filter((x) => x !== id));
      else if (ev.ctrlKey) { const t = game.byId.get(id).t; this.ui.setSelection(this.ui.sel.filter((x) => game.byId.get(x) && game.byId.get(x).t === t)); }
      else this.ui.setSelection([id]);
    });
  }

  updatePanel(force) {
    const { game, seat } = this.ui;
    const sel = this.ui.selected();
    // research levels of the viewer and of every selected entity's owner (an enemy's "Improved by" line follows its research)
    const owners = new Set(sel.map((e) => e.owner));
    if (seat >= 0) owners.add(seat);
    const ups = [...owners].sort((a, b) => a - b).map((o) => (game.players[o] ? `${o}=` + UP_KEYS.map((k) => game.players[o].up[k] || 0).join(':') : '')).join(';');
    // a unit on Patrol or Guard: its status line (one unit) or its glyph (several), so the panel never goes stale
    const auto = (e) => (!e.orders ? '' : sel.length === 1 ? statusFor(e, game, seat) || '' : autoGlyph(e) || '');
    const sig = sel.map((e) => `${e.id}:${e.t}:${e.hp}:${e.sh}:${e.queue ? e.queue.join(',') + e.qprog : ''}:${e.res ? e.res.prog : ''}:${e.prog}:${e.done}:${e.carry}:${e.amount}:${Math.ceil((e.salv || 0) / TPS)}:${auto(e)}:${govSig(e)}:${abilitySig(e, game)}:${veilLine(game, e, seat)}`).join('|') + ups + (sel.length ? '' : ':' + input.last);
    this.updateTapHint(sel);
    this.refreshInspect();
    this.updateStrip(sel, sig, force);
    this.updateSheet(sel, sig, force);
    if (this.panelDirty) { force = true; }
    if (!force && sig === this.panelSig) return;
    if (this.panelPress || performance.now() < (this.panelHoldUntil || 0)) { this.panelDirty = true; return; }
    this.panelDirty = false;
    this.panelSig = sig;
    this.panelEl.innerHTML = this.panelHTML(sel);
    this.hintEl = null;
    this.updateTapHint(sel);
  }

  /** the empty hint follows the last input (4.4) */
  emptyHint() {
    return this.ui.seat < 0 ? 'Spectating' : input.last === 'mouse' ? 'Select units or structures. Drag a box, or click.' : 'Tap a unit. Hold the ground, then drag, to select several.';
  }
  /** the selection panel's content (also the phone sheet's) */
  panelHTML(sel) {
    const { game, seat } = this.ui;
    if (!sel.length) return `<div class="hint">${this.emptyHint()}</div>`;
    if (sel.length === 1) return entityCardHTML(sel[0], game, seat, { queue: true });
    let html = '<div class="multi">';
    for (const e of sel.slice(0, 40)) {
      const T = TYPES[e.t];
      const color = e.owner >= 0 ? game.players[e.owner].color : '#ccc';
      // a small loop glyph on patrolling units, a shield on guards (docs/AUTOMATION.md 2.6)
      const ag = e.owner === seat ? autoGlyph(e) : null;
      const glyph = ag ? `<em class="ag ${ag}" title="${ag === 'patrol' ? 'On patrol' : 'Guarding'}">${AG_SVG[ag]}</em>` : '';
      html += `<button class="mini-unit" data-id="${e.id}" title="${T.name}${ag ? (ag === 'patrol' ? ' (patrol)' : ' (guard)') : ''}"><img src="${iconURL(e.t, color, 48)}" alt=""><i style="width:${(100 * e.hp) / T.hp}%"></i>${T.shields ? `<b style="width:${(100 * e.sh) / T.shields}%"></b>` : ''}${glyph}</button>`;
    }
    if (sel.length > 40) html += `<span class="more">+${sel.length - 40}</span>`;
    return html + '</div>';
  }

  // ------------------------------------------------------------------ phone info strip and sheet (4.4)
  phoneUI() { return input.touchUI && /^phone/.test(layoutClass()); }
  /** The strip: the hint, one entity (portrait, name, HP, queue) or type chips; the tap hint; ⓘ opens the sheet. */
  updateStrip(sel, sig, force) {
    const S = el('stripMain');
    if (!S) return;
    if (!this.phoneUI()) { if (this.stripSig) { this.stripSig = ''; S.innerHTML = ''; } return; }
    const H = el('stripHint');
    const own = this.ui.ownSelected();
    const hint = input.last !== 'mouse' && own.length && this.ui.seat >= 0 ? tapHint(this.ui.selFlags(), { mode: this.ui.mode ? this.ui.mode.k : null, extractor: this.extractorName() }) : '';
    if (H && H.textContent !== hint) H.textContent = hint;
    const key = sig + ':' + input.last;
    if (this.stripDirty) force = true;
    if (!force && key === this.stripSig) return;
    if (this.stripPress || performance.now() < (this.stripHoldUntil || 0)) { this.stripDirty = true; return; }
    this.stripDirty = false;
    this.stripSig = key;
    const { game, seat } = this.ui;
    if (!sel.length) { S.innerHTML = `<span class="shint">${this.emptyHint()}</span>`; return; }
    if (sel.length === 1) {
      const e = sel[0], T = TYPES[e.t];
      const owner = e.owner >= 0 ? game.players[e.owner] : null;
      const color = owner ? owner.color : '#cccccc';
      let html = `<img class="sp" src="${iconURL(e.t, color, 48)}" alt=""><div class="sn"><b>${T.name}</b>`;
      if (T.kind === 'resource') html += `<span class="stat">${e.amount} left</span></div>`;
      else {
        html += `<div class="hpbar"><i style="width:${(100 * e.hp) / T.hp}%"></i><span></span></div></div>`;
        if (T.kind === 'building' && !e.done) html += `<span class="stat">${Math.floor((100 * e.prog) / T.time)}%</span>`;
        if (e.owner === seat && e.queue && (e.queue.length || e.res)) {
          html += '<div class="squeue">';
          if (e.res) { const U = UPGRADES[e.res.up]; html += `<button class="qitem" data-cancel="${e.id}" title="Cancel research"><span class="up">${U.name}</span><i style="width:${(100 * e.res.prog) / U.time}%"></i></button>`; }
          e.queue.forEach((q, i) => {
            const f = i === 0 ? (100 * e.qprog) / TYPES[q].time : 0;
            html += `<button class="qitem" data-cancel="${e.id}" title="Cancel (refund)"><img src="${iconURL(q, color, 48)}" alt=""><i style="width:${f}%"></i></button>`;
          });
          html += '</div>';
        }
      }
      S.innerHTML = html;
      return;
    }
    // several: one chip per type (icon and count); tap narrows to the type, hold removes it
    const counts = new Map();
    for (const e of sel) counts.set(e.t, (counts.get(e.t) || 0) + 1);
    let html = '<div class="chips">';
    for (const [t, n] of counts) {
      const e = sel.find((x) => x.t === t);
      const color = e.owner >= 0 ? game.players[e.owner].color : '#ccc';
      html += `<button class="tchip" data-t="${t}" title="${TYPES[t].name}: tap for only these, hold to remove"><img src="${iconURL(t, color, 48)}" alt=""><b>${n}</b></button>`;
    }
    S.innerHTML = html + '</div>';
  }
  /** the ⓘ sheet: the full panel content above the strip; an overlay (a touch outside closes it) */
  updateSheet(sel, sig, force) {
    const sh = el('sheet');
    if (!sh || sh.hidden) return;
    if (!this.phoneUI()) { this.closeSheet(); return; }
    if (!force && sig === this.sheetSig) return;
    if (this.sheetPress) return;
    this.sheetSig = sig;
    sh.innerHTML = this.panelHTML(sel);
  }
  openSheet() {
    const sh = el('sheet');
    if (!sh) return;
    this.sheetSig = '';
    sh.hidden = false;
    el('stripInfo')?.classList.add('on');
    if (this.groupsMore) this.groupsMoreOpen(false);
    this.updateSheet(this.ui.selected(), '', true);
  }
  closeSheet() {
    const sh = el('sheet');
    if (sh) sh.hidden = true;
    el('stripInfo')?.classList.remove('on');
  }
  bindStrip() {
    const strip = el('strip');
    if (!strip) return;
    const endPress = () => { this.stripPress = false; this.stripHoldUntil = performance.now() + 350; clearTimeout(this.chipTimer); strip.querySelectorAll('.tchip.hold').forEach((c) => c.classList.remove('hold')); };
    this.on(strip, 'pointerdown', (ev) => {
      this.stripPress = true;
      this.suppressChip = null;
      clearTimeout(this.chipTimer);
      const c = ev.target.closest && ev.target.closest('.tchip');
      this.stripDown = null;
      if (c) {
        c.classList.add('hold');
        this.stripDown = ev.pointerType === 'mouse' ? null : { x: ev.clientX, y: ev.clientY, slop: G.SLOP[ev.pointerType] ?? G.SLOP.touch };
        this.chipTimer = setTimeout(() => {
          c.classList.remove('hold');
          const t = c.dataset.t;
          this.suppressChip = t;
          const { game } = this.ui;
          this.ui.setSelection(this.ui.sel.filter((id) => { const e = game.byId.get(id); return e && e.t !== t; }));
          if (navigator.vibrate) navigator.vibrate(8);
        }, G.HOLD_MS);
      }
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) this.on(strip, ev, endPress);
    // a slide past the slop is no hold (the type stays in the selection)
    this.on(strip, 'pointermove', (ev) => {
      if (!slid(this.stripDown, ev)) return;
      this.stripDown = null;
      clearTimeout(this.chipTimer);
      strip.querySelectorAll('.tchip.hold').forEach((c) => c.classList.remove('hold'));
    });
    this.on(strip, 'click', (ev) => {
      this.stripHoldUntil = 0;
      if (ev.target.closest('#stripInfo')) { if (el('sheet').hidden) this.openSheet(); else this.closeSheet(); return; }
      if (ev.target.closest('#stripMsg button')) { el('stripMsg').hidden = true; if (this.onStripDismiss) { const f = this.onStripDismiss; this.onStripDismiss = null; f(); } return; }
      const q = ev.target.closest('[data-cancel]');
      if (q) { this.ui.send({ t: 'cancel', id: Number(q.dataset.cancel) }); return; }
      const c = ev.target.closest('.tchip');
      if (!c) return;
      const t = c.dataset.t;
      if (this.suppressChip === t) { this.suppressChip = null; return; }
      const { game } = this.ui;
      this.ui.setSelection(this.ui.sel.filter((id) => { const e = game.byId.get(id); return e && e.t === t; }));
    });
    const sh = el('sheet');
    this.on(sh, 'pointerdown', () => { this.sheetPress = true; });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) this.on(sh, ev, () => { this.sheetPress = false; });
    this.on(sh, 'click', (ev) => {
      const q = ev.target.closest('[data-cancel]');
      if (q) { this.ui.send({ t: 'cancel', id: Number(q.dataset.cancel) }); return; }
      const b = ev.target.closest('.mini-unit');
      if (b) { this.closeSheet(); this.ui.setSelection([Number(b.dataset.id)]); }
    });
  }

  // ------------------------------------------------------------------ the message lane (5.1, lane.js)
  /**
   * Arbitrate the lane (HUD rate): the items that want it are moved into #lane, the shown ones are visible and the
   * others hidden (.laneHide). Story lines and tips held there keep their time (GameUI.laneHeld). Without the touch
   * UI every item goes back to its own place.
   */
  updateLane(now) {
    const lane = el('lane');
    if (!lane) return;
    if (!this.laneEls) {
      this.laneEls = [['mode', 'modeBar'], ['tutorial', 'tutPanel'], ['story', 'radio'], ['story', 'radioTicker'], ['story', 'objective'],
        ['tip', 'tipSlot'], ['warn', 'alerts'], ['coach', 'coach']].map(([id, x]) => [id, el(x)]).filter(([, e]) => e);
      this.laneHomes = new Map();
    }
    const layout = input.touchUI ? layoutClass() : 'mouse';
    if (layout === 'mouse') { this.laneRestore(); return; }
    this.laneOn = true;
    const ui = this.ui, W = window.innerWidth;
    const mode = laneMode(layout, W);
    const per = new Map();
    const wants = {};
    for (const [id, e] of this.laneEls) {
      let w = !e.hidden;
      if (w && e.id === 'tutPanel') w = e.classList.contains('alt');
      else if (w && e.id === 'objective') w = mode === 'one' && now < (ui.objFlashUntil || 0) && !!e.textContent.trim();
      else if (w && e.id === 'alerts') w = e.children.length > 0;
      else if (w && e.id === 'radio') w = e.classList.contains('touch');
      per.set(e, w);
      if (w) wants[id] = true;
    }
    if (ui.lastAlert && now - ui.lastAlert.t < 15000) wants.alert = true;
    const r = arbitrate(wants, layout, W);
    if (lane.dataset.mode !== r.mode) lane.dataset.mode = r.mode;
    const ORDER = { mode: 1, story: 2, warn: 3, alert: 3, tutorial: 4, tip: 5, coach: 6 };
    let storyShown = false;
    for (const [id, e] of this.laneEls) {
      // in the tablet stack the tip slot and the objective keep their own places; the tutorial joins only when alt
      const home = (r.mode === 'stack' && (id === 'tip' || e.id === 'objective')) || (e.id === 'tutPanel' && !per.get(e)) || (e.id === 'radio' && !e.classList.contains('touch'));
      if (home) { this.laneHome(e); e.classList.remove('laneHide'); continue; }
      if (e.parentElement !== lane) {
        if (!this.laneHomes.has(e)) this.laneHomes.set(e, [e.parentElement, e.nextElementSibling]);
        lane.appendChild(e);
      }
      e.style.order = ORDER[id];
      let show = per.get(e) && r.show.has(id);
      if (show && id === 'story') { show = !storyShown; storyShown = true; } // one story element: radio, ticker, objective
      e.classList.toggle('laneHide', !show);
    }
    // the lane starts under the top bar (it wraps taller on a narrow phone)
    const tb = el('topbar');
    if (tb) {
      const top = `${Math.round(tb.getBoundingClientRect().bottom + 4)}px`;
      if (lane.style.top !== top) lane.style.top = top;
      // the objective at home (the tablet stack) sits under the touch-sized top bar, which is taller than 44 px
      const obj = el('objective');
      if (obj) { const want = obj.parentElement !== lane ? top : ''; if (obj.style.top !== want) obj.style.top = want; }
    }
    // the tablet stack: the tip at home (#commsStack, bottom left) sat behind the docked tutorial panel; it moves up
    // above the panel while both are there
    const cs = el('commsStack'), tp = el('tutPanel');
    if (cs) {
      let want = '';
      if (tp && !tp.hidden && tp.parentElement !== lane) {
        const pr = tp.getBoundingClientRect(), cr = cs.getBoundingClientRect(), H = window.innerHeight;
        if (pr.height && pr.top > H / 2 && cr.left < pr.right && cr.right > pr.left) want = `${Math.round(H - pr.top + 6)}px`;
      }
      if (cs.style.bottom !== want) cs.style.bottom = want;
    }
    if (ui.laneHeld) ui.laneHeld(r.held.has('story'), r.held.has('tip'), r);
  }
  laneHome(e) {
    const h = this.laneHomes && this.laneHomes.get(e);
    if (!h || e.parentElement !== el('lane')) return;
    const [parent, next] = h;
    if (next && next.parentElement === parent) parent.insertBefore(e, next); else parent.appendChild(e);
    e.style.order = '';
  }
  laneRestore() {
    if (!this.laneOn || !this.laneEls) return;
    this.laneOn = false;
    for (const [, e] of this.laneEls) { this.laneHome(e); e.classList.remove('laneHide'); }
    const lane = el('lane');
    if (lane) { delete lane.dataset.mode; lane.style.top = ''; }
    const obj = el('objective');
    if (obj) obj.style.top = '';
    const cs = el('commsStack');
    if (cs) cs.style.bottom = '';
    if (this.ui.laneHeld) this.ui.laneHeld(false, false, null);
  }

  /** The standing tap hint (4.4): one muted line at the end of the panel, on touch only. */
  updateTapHint(sel) {
    const P = this.panelEl;
    if (!P) return;
    const show = input.touchUI && input.last !== 'mouse' && sel.length > 0 && this.ui.seat >= 0;
    let text = '';
    if (show) {
      const m = this.ui.mode;
      const own = this.ui.ownSelected();
      text = own.length ? tapHint(this.ui.selFlags(), { mode: m ? m.k : null, extractor: this.extractorName() }) : '';
    }
    if (!text) { if (this.hintEl) { this.hintEl.remove(); this.hintEl = null; } return; }
    if (!this.hintEl || !this.hintEl.isConnected) {
      this.hintEl = document.createElement('div');
      this.hintEl.className = 'taphint';
      P.appendChild(this.hintEl);
    }
    if (this.hintEl.textContent !== text) this.hintEl.textContent = text;
  }
  extractorName() {
    const { game, seat } = this.ui;
    if (seat < 0) return '';
    const f = game.players[seat].faction;
    const k = Object.keys(TYPES).find((t) => TYPES[t].faction === f && TYPES[t].tags.includes('extractor'));
    return k ? TYPES[k].name.split(' ').pop() : '';
  }

  openSelMenu(id, r) {
    const M = this.selMenu;
    if (!M) return;
    M.dataset.id = id;
    M.hidden = false;
    const w = M.offsetWidth, h = M.offsetHeight;
    M.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    M.style.top = `${Math.max(8, r.top - h - 8)}px`;
    if (navigator.vibrate) navigator.vibrate(8);
  }

  // ------------------------------------------------------------------ info card and hold card (4.3)
  /** hold an enemy or allied entity: the info card, scrubbed while the finger moves */
  inspect(e, sx, sy) { this.showInspect(e, sx, sy, 'info'); }
  /** hold an own entity or a resource and lift: the same body, the tap line and action buttons */
  holdCard(e, sx, sy) { this.showInspect(e, sx, sy, 'hold'); }
  /** hide the card now (ms 0) or after ms */
  uninspect(ms = 0) {
    clearTimeout(this.inspectTimer);
    if (!this.inspectEl || this.inspectEl.hidden) return;
    if (!ms) { this.hideInspect(); return; }
    this.inspectTimer = setTimeout(() => this.hideInspect(), ms);
    this.inspectReleased = true;
  }
  hideInspect() {
    clearTimeout(this.inspectTimer);
    if (this.inspectEl) this.inspectEl.hidden = true;
    this.inspectKind = null;
    this.inspectId = 0;
    this.inspectReleased = false;
  }
  showInspect(e, sx, sy, kind) {
    const box = this.inspectEl;
    if (!box || !e) return;
    clearTimeout(this.inspectTimer);
    const { game, seat } = this.ui;
    const same = this.inspectKind === kind && this.inspectId === e.id && !box.hidden;
    this.inspectKind = kind;
    this.inspectId = e.id;
    this.inspectReleased = kind === 'hold';
    if (!same) {
      box.dataset.kind = kind;
      let html = `<div class="ibody">${entityCardHTML(e, game, seat, { portrait: 64 })}</div>`;
      if (kind === 'hold') {
        const sel = this.ui.selFlags();
        const tf = this.ui.targetFlags(e, sel);
        const label = tapLabel(sel, tf);
        if (label) html += `<div class="itap">A tap here: <b>${label}</b></div>`;
        const sv = e.owner === seat && e.done && TYPES[e.t].kind === 'building' ? salvagePlan(game, seat, [e]) : null;
        const ao = e.owner === seat ? autoOrder(e) : null;
        const acts = holdActions({ ...sel, carrying: this.ui.ownSelected().some((u) => u.carry) }, { ...tf, gatherable: TYPES[e.t].tags.includes('ore'), repairable: this.ui.canRepairTarget(e), drop: e.owner === seat && e.done && TYPES[e.t].tags.includes('drop'), salvage: sv ? sv.mode : null, patrol: !!ao });
        // an own main building: Autonomy opens its sub-card (docs/AUTOMATION.md 6.2), not in the tutorial or Chapter 1
        if (e.owner === seat && TYPES[e.t].tags.includes('hub') && !game.noAuto && !game.noGov) acts.push('autonomy');
        const W = salvageWords(game.players[seat] ? game.players[seat].faction : 'forge');
        const actLabel = (a) => (a === 'stopPatrol' ? (ao && ao.o.k === 'guard' ? 'Stop guarding' : 'Stop patrol') : a !== 'salvage' ? ACT_LABEL[a] : sv.mode === 'stop' ? `Stop ${W.ing}` : W.verb);
        if (acts.length) html += `<div class="iacts">${acts.map((a) => `<button data-a="${a}"${a === 'salvage' && sv.why ? ' class="locked"' : ''}>${actLabel(a)}</button>`).join('')}</div>`;
        if (sv && sv.mode === 'start') html += `<div class="isalv" hidden></div>`;
      }
      box.innerHTML = html;
      this.inspectSig = '';
      box.hidden = false;
    }
    this.placeInspect(sx, sy);
    if (kind === 'hold') this.inspectTimer = setTimeout(() => this.hideInspect(), 6000);
    if (this.ui.onCardOpened) this.ui.onCardOpened();
  }
  /**
   * The shimmer card (H1): a hidden enemy lying low in a tile you see, under the mouse (hover) or a finger (hold). No
   * entity id is kept (the card names nothing the sim refuses to show), so refreshInspect and the range ring skip it.
   */
  inspectShimmer(sx, sy, touch) {
    const box = this.inspectEl;
    if (!box) return;
    clearTimeout(this.inspectTimer);
    if (this.inspectKind !== 'shimmer' || box.hidden) {
      box.dataset.kind = 'shimmer';
      box.innerHTML = `<div class="ibody"><div class="ishimmer"><div>${esc(SHIMMER_TEXT)}</div><div class="muted">${esc(SHIMMER_MORE)}</div></div></div>`;
      box.hidden = false;
    }
    this.inspectKind = 'shimmer';
    this.inspectId = 0;
    this.inspectReleased = !!touch;
    this.placeInspect(sx, sy);
    if (touch) this.inspectTimer = setTimeout(() => this.hideInspect(), 6000);
  }
  /** the mouse left the shimmer: hide its card (a touch card stays until its timer or a tap) */
  unshimmer() { if (this.inspectKind === 'shimmer' && !this.inspectReleased) this.hideInspect(); }
  /** 64 px above the finger, inside the clear map rect, below the finger when there is no room above */
  placeInspect(sx, sy) {
    const box = this.inspectEl;
    const v = this.ui.viewRect ? this.ui.viewRect() : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    // never taller than the clear map rect: the body scrolls, the buttons stay on screen (CSS .ibody)
    box.style.maxHeight = `${Math.max(120, Math.floor(v.bottom - v.top - 8))}px`;
    const w = box.offsetWidth, h = box.offsetHeight;
    let top = sy - 64 - h;
    if (top < v.top + 4) top = sy + 40;
    top = Math.max(v.top + 4, Math.min(Math.max(v.top + 4, v.bottom - h - 4), top));
    const left = Math.max(v.left + 4, Math.min(v.right - w - 4, sx - w / 2));
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  }
  /** keep the open card's numbers live (HP, construction, cargo, research) */
  refreshInspect() {
    if (!this.inspectEl || this.inspectEl.hidden || !this.inspectId) return;
    const e = this.ui.game.byId.get(this.inspectId);
    if (!e || e.dead) { this.hideInspect(); return; }
    // the type (a form switch) and the owner's research levels too: the card's armour, damage and range read them
    const up = e.owner >= 0 ? this.ui.game.players[e.owner].up : null;
    const sig = `${e.t}:${e.hp}:${e.sh}:${e.prog}:${e.done}:${e.carry}:${e.amount}:${Math.ceil((e.salv || 0) / TPS)}:${up ? UP_KEYS.map((k) => up[k] || 0).join(',') : ''}:${statusFor(e, this.ui.game, this.ui.seat) || ''}:${govSig(e)}:${abilitySig(e, this.ui.game)}:${veilLine(this.ui.game, e, this.ui.seat)}`;
    if (sig === this.inspectSig) return;
    const first = !this.inspectSig;
    this.inspectSig = sig;
    if (first) return;
    const body = this.inspectEl.querySelector('.ibody');
    if (body) body.innerHTML = entityCardHTML(e, this.ui.game, this.ui.seat, { portrait: 64 });
  }

  // ------------------------------------------------------------------ overlays (2.3.4)
  overlayOpen() {
    return this.tipOverlay || (this.inspectEl && !this.inspectEl.hidden && this.inspectReleased) || (this.selMenu && !this.selMenu.hidden)
      || (el('sheet') && !el('sheet').hidden) || !!el('rail')?.classList.contains('more-open') || !!this.groupsMore;
  }
  closeOverlays() {
    this.hideTip();
    this.hideInspect();
    if (this.selMenu) this.selMenu.hidden = true;
    this.closeSheet();
    this.closeMore();
    if (this.groupsMore) this.groupsMoreOpen(false);
  }
  /** an element inside an overlay acts on the overlay instead of closing it (ⓘ and the two ⋯ toggle their own; the
   *  groups strip's chips only while it is open) */
  inOverlay(t) {
    if (!t || !t.closest) return false;
    return !!(t.closest('#inspect, #selMenu, #sheet, #stripInfo, #railMore, #moreBtn, #grpMore') || (this.groupsMore && t.closest('#grpHi')));
  }
  /** the rail's ⋯ popover on short screens (5.4): Idle, Alert and Queue */
  toggleMore() {
    const r = el('rail'); if (!r) return;
    r.classList.toggle('more-open');
    const open = r.classList.contains('more-open');
    el('moreBtn')?.classList.toggle('on', open);
    if (open && this.groupsMore) this.groupsMoreOpen(false);
  }
  closeMore() { el('rail')?.classList.remove('more-open'); el('moreBtn')?.classList.remove('on'); }

  bindTouchBits() {
    // the hold card's buttons and the selection-icon menu
    this.on(this.inspectEl, 'click', (ev) => {
      const b = ev.target.closest('[data-a]');
      if (!b) return;
      const e = this.ui.game.byId.get(this.inspectId);
      // Salvage on the hold card: the same two taps as Cancel on the card (3.4); the first says what you get and lose
      if (b.dataset.a === 'salvage' && e && !e.dead) {
        const sv = salvagePlan(this.ui.game, this.ui.seat, [e]);
        if (!sv) return;
        if (sv.why) { this.message(sv.why, 'warn', 3000); return; }
        const now = performance.now();
        if (sv.mode === 'start' && !(b.classList.contains('arm') && now < (this.salvArmed || 0))) {
          this.salvArmed = now + 3000;
          b.classList.add('arm');
          b.textContent = 'Tap again';
          const line = this.inspectEl.querySelector('.isalv');
          if (line) { line.textContent = `${sv.text}.`; line.hidden = false; }
          clearTimeout(this.inspectTimer);
          this.inspectTimer = setTimeout(() => this.hideInspect(), 6000);
          setTimeout(() => { if (performance.now() >= (this.salvArmed || 0) && b.isConnected) { b.classList.remove('arm'); b.textContent = salvageWords(this.ui.game.players[this.ui.seat].faction).verb; } }, 3050);
          return;
        }
        this.salvArmed = 0;
        this.hideInspect();
        this.ui.salvage(sv);
        if (sv.mode === 'start' && sv.doing) this.message(sv.doing, 'info', 2600);
        return;
      }
      this.hideInspect();
      if (e && !e.dead) this.ui.holdAction(b.dataset.a, e);
    });
    this.on(this.selMenu, 'click', (ev) => {
      const b = ev.target.closest('[data-a]');
      if (!b) return;
      const { game } = this.ui;
      const e = game.byId.get(Number(this.selMenu.dataset.id));
      this.selMenu.hidden = true;
      if (!e) return;
      const same = (x) => { const o = game.byId.get(x); return o && o.t === e.t; };
      this.ui.setSelection(b.dataset.a === 'only' ? this.ui.sel.filter(same) : this.ui.sel.filter((x) => !same(x)));
    });
    // top bar items explain themselves on a tap (touch UI)
    for (const [sel, what] of [['#topbar .res.ore', 'ore'], ['#topbar .res.flux', 'flux'], ['#topbar .res.supply', 'supply'], ['#clock', 'clock']]) {
      this.on(document.querySelector(sel), 'click', () => { if (input.touchUI) this.explain(what); });
    }
  }

  // ------------------------------------------------------------------ action rail and mode bar (3.3, 5.1)
  updateRail(now) {
    const rail = el('rail');
    if (!rail || !input.touchUI) return;
    const ui = this.ui;
    const { game, seat } = ui;
    let idle = 0;
    if (seat >= 0) for (const e of game.ents) if (!e.dead && e.owner === seat && e.orders && !e.orders.length && !e.inside && TYPES[e.t].tags.includes('worker') && !(typeof e.gov === 'number' && e.gov > 0)) idle++; // a base's workers are its own (AUTOMATION.md 5.4)
    const badge = el('idleBtn') && el('idleBtn').querySelector('.badge');
    if (badge) { badge.hidden = !idle; badge.textContent = String(idle); }
    el('idleBtn')?.classList.toggle('dim', !idle);
    const dot = el('alertBtn') && el('alertBtn').querySelector('.dot');
    const hot = !!(ui.lastAlert && ui.lastAlert.t !== undefined && now - ui.lastAlert.t < 15000);
    if (dot) dot.hidden = !hot;
    const mdot = el('moreBtn') && el('moreBtn').querySelector('.dot');
    if (mdot) mdot.hidden = !hot; // the Alert dot shows on ⋯ while Alert is folded away
    const lvl = ui.clearLevel();
    const lbl = el('clearLbl');
    if (lbl) lbl.textContent = CLEAR_LABEL[lvl] || 'Clear';
    el('clearBtn')?.classList.toggle('dim', !lvl);
    el('queueBtn')?.classList.toggle('on', !!ui.queue);
    // Rings: every known tower's range ring and every own patrol route (as Alt); dimmed while off and the menu's
    // Range rings setting leaves the tower rings out (it still shows the routes, so it lights up when on)
    el('ringsBtn')?.classList.toggle('on', !!ui.ringsAll);
    el('ringsBtn')?.classList.toggle('dim', !(ui.rings && ui.rings.alt) && !ui.ringsAll);
    el('boxBtn')?.classList.toggle('on', !!ui.touchBox);
    let army = 0;
    if (seat >= 0) for (const e of game.ents) if (!e.dead && e.owner === seat && e.orders && !TYPES[e.t].tags.includes('worker')) army++;
    el('armyBtn')?.classList.toggle('dim', !army);
  }
  updateModeBar() {
    const bar = el('modeBar');
    if (!bar) return;
    const ui = this.ui;
    const m = ui.mode && ui.mode.k !== 'build' ? ui.mode.k : null;
    // an aimed spell shows the bar on every input (docs/ADVANCED.md 8.2, 8.3): its name, and ✕ to cancel
    const cast = m === 'cast' && ABILITIES[ui.mode.ab];
    if ((!input.touchUI && !cast) || ui.seat < 0 || (!m && !ui.queue)) { bar.hidden = true; return; }
    const text = cast ? castHint(ui.mode, input.touchUI, cast.name) + (ui.queue ? ' · Queue' : '')
      : m ? tapHint({}, { mode: m }) + (ui.queue ? ' · Queue' : '') : 'Queue on: orders line up';
    const t = el('modeText');
    if (t.textContent !== text) t.textContent = text;
    bar.dataset.mode = m || 'queue';
    bar.hidden = false;
  }

  // ------------------------------------------------------------------ command card
  /** The slots with their icons (the slot logic lives in card.js). */
  buildCard() {
    const ui = this.ui;
    const { game, seat } = ui;
    const sel = ui.selected().filter((e) => e.owner === seat);
    const slots = cardSlots(game, seat, sel, ui.sub, ui.place, ui);
    const pl = seat >= 0 ? game.players[seat] : null;
    for (const s of slots) if (s && pl && (s.iconType || s.iconAction)) s.icon = s.iconType ? iconURL(s.iconType, pl.color) : actionIconURL(s.iconAction, pl.color);
    return slots;
  }

  bindCard() {
    const C = this.cardEl;
    const slotEl = (ev) => { const b = ev.target && ev.target.closest && ev.target.closest('.cmd'); return b && C.contains(b) ? b : null; };
    // the mouse tooltip follows the pointer (pointermove of a real mouse only, so a tap's compatibility events
    // never leave it stuck over the map, 4.2)
    this.on(C, 'pointermove', (ev) => {
      if (ev.pointerType === 'mouse') { const b = slotEl(ev); this.tipHover = b ? Number(b.dataset.i) : -1; this.showTip(b, false); return; }
      // a finger that slides off its spot is not holding a button: no tooltip (the click is the browser's to drop)
      const p = this.pressing;
      if (p && p.timer && ev.pointerId === p.id && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > G.SLOP.touch) { clearTimeout(p.timer); p.timer = 0; }
    });
    this.on(C, 'mouseleave', () => { this.tipHover = -1; if (!this.tipOverlay && !this.tipHeld) this.tip.hidden = true; });
    this.on(C, 'pointerdown', (ev) => {
      this.lastPressType = ev.pointerType || 'mouse';
      this.suppressClick = null;
      if (this.ui.touchInput) this.ui.touchInput();
      if (!touchType(ev.pointerType)) return;
      this.hideTip();
      // a second finger on the card (a pinch, a palm): neither finger is a hold or a press
      // (a press older than 5 s lost its pointerup somewhere: start afresh)
      if (this.pressing && performance.now() - this.pressing.t < 5000) { clearTimeout(this.pressing.timer); this.pressing.timer = 0; this.suppressClick = this.pressing.name; return; }
      if (this.pressing) clearTimeout(this.pressing.timer);
      const b = slotEl(ev);
      const s = b && this.slots ? this.slots[Number(b.dataset.i)] : null;
      if (!s) { this.pressing = null; return; }
      const i = Number(b.dataset.i);
      // a hold shows the tooltip and never presses (4.1)
      this.pressing = { i, name: s.name, id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: performance.now(), timer: setTimeout(() => this.holdTip(i), G.HOLD_MS) };
    });
    const end = (ev, cancel) => {
      const p = this.pressing;
      if (!p || ev.pointerId !== p.id) return;
      clearTimeout(p.timer);
      this.pressing = null;
      if (cancel) this.suppressClick = p.name;
      if (this.tipHeld) {
        this.tipHeld = false;
        this.tipOverlay = true; // until the next touch anywhere (consumed) or 2 s
        clearTimeout(this.tipTimer);
        this.tipTimer = setTimeout(() => this.hideTip(), 2000);
      }
      this.cardHoldUntil = performance.now() + 350; // the click still has to land on this button
    };
    this.on(C, 'pointerup', (ev) => end(ev, false));
    this.on(C, 'pointercancel', (ev) => end(ev, true));
    this.on(C, 'click', (ev) => {
      const b = slotEl(ev);
      if (!b || b.classList.contains('empty')) return;
      const i = Number(b.dataset.i);
      const s = this.slots && this.slots[i];
      this.cardHoldUntil = 0;
      if (s && this.suppressClick === s.name) { this.suppressClick = null; return; }
      this.suppressClick = null;
      this.press(i, ev);
    });
    this.on(C, 'contextmenu', (ev) => { if (touchType(this.lastPressType)) ev.preventDefault(); });
  }

  holdTip(i) {
    const p = this.pressing;
    if (!p || p.i !== i) return;
    const b = this.cardEl.querySelector(`.cmd[data-i="${i}"]`);
    if (!b) return;
    this.suppressClick = p.name;
    this.tipHeld = true;
    this.showTip(b, true);
    if (navigator.vibrate) navigator.vibrate(8);
  }
  hideTip() {
    clearTimeout(this.tipTimer);
    this.tip.hidden = true;
    this.tipOverlay = false;
    this.tipHeld = false;
  }

  refreshCard(force) {
    const { game, seat } = this.ui;
    const slots = this.buildCard();
    const pl = seat >= 0 ? game.players[seat] : null;
    const now = performance.now();
    if (this.armed && now >= this.armed.until) this.armed = null;
    // armed for other structures (the selection changed): disarmed, so one press never acts on what was not shown
    if (this.armed && !slots.some((s) => this.isArmed(s, now))) { this.retractMessage(this.armed.msg); this.armed = null; }
    const armed = this.armed ? `${this.armed.name}#${this.armed.key}` : '';
    const place = this.ui.place;
    const sig = slots.map((s) => (s ? `${s.name}:${s.disabled ? 1 : 0}:${s.on ? 1 : 0}:${s.cost && pl ? (pl.ore >= s.cost.ore ? 1 : 0) + (pl.flux >= s.cost.flux ? 2 : 0) : ''}${s.ab ? `:${s.why}:${s.wait}` : ''}` : '-')).join('|')
      + (this.ui.mode ? this.ui.mode.k + (this.ui.mode.type || this.ui.mode.ab || '') : '') + ':' + armed + (place ? `:P${place.ok ? 1 : 0}` : '');
    if (this.cardDirty) force = true;
    // a press in progress (or its click still to come): keep the buttons, rebuild afterwards
    if (this.pressing || now < (this.cardHoldUntil || 0)) { this.slots = this.slots || slots; if (force || sig !== this.cardSig) this.cardDirty = true; return; }
    this.cardDirty = false;
    this.slots = slots;
    if (!force && sig === this.cardSig) return;
    this.cardSig = sig;
    const C = this.cardEl;
    C.innerHTML = '';
    slots.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'cmd';
      b.dataset.i = i;
      if (!s) { b.disabled = true; b.classList.add('empty'); C.appendChild(b); return; }
      const okOre = !s.cost || !pl || pl.ore >= s.cost.ore, okFlux = !s.cost || !pl || pl.flux >= s.cost.flux;
      if (s.disabled) b.classList.add('locked');
      if (!(okOre && okFlux)) b.classList.add('poor');
      if (s.place) { b.classList.add(`place-${s.place}`); if (s.place === 'ok' && place && !place.ok) b.classList.add('bad'); }
      const isArmed = this.isArmed(s, now);
      if (isArmed) b.classList.add('confirm');
      if (this.ui.mode && ((s.type && this.ui.mode.type === s.type) || (!s.type && s.mode === this.ui.mode.k && (!s.ab || s.ab === this.ui.mode.ab)))) b.classList.add('active');
      if (s.on) b.classList.add('active'); // the Autonomy level in force glows (docs/AUTOMATION.md 5.6)
      let html = isArmed ? `<span class="glyph again">${touchType(this.lastPressType) ? 'Tap again' : 'Confirm'}</span>` : s.icon ? `<img src="${s.icon}" alt="">` : `<span class="glyph">${s.label}</span>`;
      html += `<kbd>${s.hotkey === 'Escape' ? 'Esc' : s.hotkey}</kbd>`;
      // the cost on the face, for every input (4.2): ore, and flux beneath it when not zero (CSS hides flux on narrow buttons)
      if (s.cost) html += `<span class="cost"><span class="or${okOre ? '' : ' no'}">${s.cost.ore}</span>${s.cost.flux ? `<span class="fx${okFlux ? '' : ' no'}">${s.cost.flux}</span>` : ''}</span>`;
      // an aimed spell: its energy cost in blue, and a dark sweep with the seconds still to wait (docs/ADVANCED.md 8.1)
      if (s.ab) {
        if (s.waitFrac > 0) html += `<span class="sweep" style="height:${Math.round(s.waitFrac * 100)}%"></span>${s.wait ? `<span class="secs">${s.wait}</span>` : ''}`;
        if (s.energy) html += `<span class="cost"><span class="en">${s.energy}</span></span>`;
      }
      if (s.now) html += `<span class="now" title="Now: ${s.nowName}">${s.now}</span>`; // the Surplus in force
      if (s.disabled && s.why && (s.roster || /^Requires/.test(s.why))) html += `<span class="lock" aria-hidden="true">🔒</span>`;
      b.innerHTML = html;
      C.appendChild(b);
    });
    // a mouse tooltip follows the rebuilt card: the button under a pointer that did not move may now be another one
    if (!this.tip.hidden && !this.tipOverlay && !this.tipHeld && this.tipHover >= 0) this.showTip(C.children[this.tipHover], false);
  }

  press(i, ev) {
    const s = this.slots && this.slots[i];
    if (!s) return false;
    const ui = this.ui;
    if (s.disabled) { this.message(s.why || 'Not available', 'warn', s.why ? 3000 : 2600); return true; }
    const touch = touchType(this.lastPressType);
    // a second tap on the armed mode's button disarms it (touch and pen only: a desktop A, A re-arms, 3.3)
    if (touch && s.mode && ui.mode && ui.mode.k === s.mode) { ui.setMode(null); this.refreshCard(true); return true; }
    // costly buttons take two taps on touch (3.4); a `confirm` button (Salvage) takes two presses on every input
    if ((touch && s.guard) || s.confirm) {
      const now = performance.now();
      if (!this.isArmed(s, now)) {
        const ms = s.confirm ? 3000 : 2000;
        if (this.armed) this.retractMessage(this.armed.msg);
        this.armed = { name: s.name, key: s.armKey || '', until: now + ms, msg: '' };
        if (s.confirmMsg || s.armMsg) {
          const again = touch ? 'Tap again to confirm.' : `Press ${s.hotkey} or click again to confirm.`;
          this.armed.msg = s.armMsg ? s.armMsg(touch) : `${s.confirmMsg}. ${again}`;
          this.message(this.armed.msg, 'warn', ms);
        }
        this.refreshCard(true);
        setTimeout(() => { if (this.armed && performance.now() >= this.armed.until) this.refreshCard(true); }, ms + 50);
        return true;
      }
    }
    // the confirming press: the "press again" line would now stop it, so it gives way to what is happening
    if (this.armed && this.armed.msg) this.retractMessage(this.armed.msg);
    this.armed = null;
    s.act(ev);
    if (s.doneMsg) this.message(s.doneMsg, 'info', 2600);
    this.refreshCard(true);
    return true;
  }

  /** is slot s the armed one (same button, armed for the same thing, not expired)? */
  isArmed(s, now = performance.now()) {
    const a = this.armed;
    return !!(s && a && now < a.until && a.name === s.name && a.key === (s.armKey || ''));
  }

  /** hotkey -> button; returns true if handled */
  hotkey(key, ev) {
    if (!this.slots) return false;
    const k = key.length === 1 ? key.toUpperCase() : key;
    const i = this.slots.findIndex((s) => s && s.hotkey === k);
    if (i < 0) return false;
    this.lastPressType = input.last;
    return this.press(i, ev);
  }

  /** the tooltip of a card button: on mouse hover (follows the pointer), or after a hold on touch (above the button) */
  showTip(b, touch) {
    const s = b && this.slots ? this.slots[Number(b.dataset.i)] : null;
    if (!s) { if (!this.tipOverlay && !this.tipHeld) this.tip.hidden = true; return; }
    const pl = this.ui.seat >= 0 ? this.ui.game.players[this.ui.seat] : null;
    const key = s.hotkey === 'Escape' ? 'Esc' : s.hotkey;
    const showKey = !!key && (!touch || input.keyboard);
    let html = `<b>${s.name}</b>${showKey ? ` <kbd>${key}</kbd>` : ''}`;
    if (s.cost) {
      html += `<div class="cost"><span class="ore ${pl && pl.ore < s.cost.ore ? 'no' : ''}">${s.cost.ore}</span>`;
      if (s.cost.flux) html += `<span class="flux ${pl && pl.flux < s.cost.flux ? 'no' : ''}">${s.cost.flux}</span>`;
      if (s.supply) html += `<span class="sup">${s.supply}</span>`;
      if (s.time) html += `<span class="time">${Math.round(s.time / TPS)}s</span>`;
      html += `</div>`;
    }
    if (s.ab && s.energy) html += `<div class="cost"><span class="en">${s.energy} energy</span></div>`;
    if (s.type && DESC[s.type]) html += `<div>${descFor(this.ui && this.ui.game, s.type, this.ui ? this.ui.seat : -1)}</div>`;
    if (s.tipx) html += `<div>${s.tipx}</div>`;
    if (s.why) html += `<div class="why">${s.why}</div>`;
    if (s.type && s.name.startsWith('Train')) html += `<div class="dim">${touch ? 'With Queue on, a tap queues 5' : 'Shift+click: queue 5'}</div>`;
    if (s.guard && touch) html += `<div class="dim">Tap twice to confirm.</div>`;
    if (s.confirm && !s.disabled) html += `<div class="dim">${touch ? 'Tap twice to confirm.' : `Press twice to confirm (${key} ${key}, or two clicks).`}</div>`;
    this.tip.innerHTML = html;
    this.tip.hidden = false;
    const r = b.getBoundingClientRect();
    if (!touch) {
      this.tip.style.top = '';
      this.tip.style.left = `${Math.max(8, Math.min(window.innerWidth - 268, r.left - 100))}px`;
      this.tip.style.bottom = `${window.innerHeight - r.top + 8}px`;
      return;
    }
    // touch: centred above the button, below it when there is no room
    const w = this.tip.offsetWidth, h = this.tip.offsetHeight;
    let top = r.top - 8 - h;
    if (top < 8) top = r.bottom + 8;
    this.tip.style.bottom = 'auto';
    this.tip.style.top = `${Math.round(top)}px`;
    this.tip.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
  }
}

export { armorName };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
