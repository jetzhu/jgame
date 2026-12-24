// Touch picking and the tap rules (docs/TOUCH.md 2.4, 3.1, 4.4). Pure functions on plain flags, so the behaviour is
// tested in Node (test/picking.test.js) and the standing hint cannot drift from what a tap does. The mouse never
// uses these: left click selects, right click orders, and GameUI.pick keeps today's radius for it.

/** Hit sizes on touch and pen (2.1): unit radius factor and minimum in CSS px; extra margin around structures. */
export const HIT = { touch: { k: 1.6, min: 22 }, pen: { k: 1.2, min: 10 }, pad: 6 };

/**
 * What a tap on `target` does with the current selection (3.1): 'select' | 'order' | 'none'.
 * sel (own entities only): { units, workers, combat, structures, producers, any }
 *   units: own units selected; workers / combat: workers / non-worker units among them; structures: own structures
 *   selected; producers: some of them train units (rally); any: anything is selected (own or not).
 * target: null (empty ground) or { kind: 'unit'|'building'|'resource', rel: 'own'|'ally'|'enemy'|'neutral',
 *   unfinished, crewRoom (own finished extractor workers can crew), stayBuild (selected workers can help build it),
 *   canHit (some selected non-worker unit can hit it) }
 * 'select' with a null target means: clear the selection.
 */
export function tapIntent(sel, target) {
  const units = !!sel.units;
  const structs = !units && !!sel.structures;
  if (!target) {
    if (units) return 'order'; // smart move
    if (structs && sel.producers) return 'order'; // rally
    return sel.any ? 'select' : 'none'; // nothing that can take an order: the tap deselects
  }
  switch (target.rel) {
    case 'own':
      // a tap on anything own selects it, apart from the two orders that have no card button (3.1)
      if (units && target.kind === 'building') {
        if (target.unfinished) return sel.workers && target.stayBuild ? 'order' : 'select';
        if (target.crewRoom && sel.workers) return 'order';
      }
      return 'select';
    case 'ally':
      return 'select';
    case 'enemy':
      // workers alone never attack by tap: canHit counts non-worker units only
      return units && sel.combat && target.canHit ? 'order' : 'select';
    default: // neutral: ore nodes and vents
      if (units) return 'order'; // workers gather, others move there
      if (structs && sel.producers) return 'order'; // rally on it
      return 'select';
  }
}

const KIND_RANK = { unit: 0, building: 1, resource: 2 };

function selectRank(c) {
  if (c.rel === 'own') return c.kind === 'unit' ? 0 : 1;
  if (c.rel === 'ally') return 2;
  if (c.rel === 'enemy') return c.kind === 'unit' ? 3 : 4;
  return 5;
}
function orderRank(c) {
  if (c.rel === 'enemy' && c.kind === 'unit' && c.intent === 'order') return 0;
  if (c.rel === 'enemy' && c.kind === 'building') return 1;
  if (c.intent === 'order') return 2;
  return 3;
}

/**
 * The entity a touch picks (2.4). cands: [{ id, kind, rel, exact, d, r, intent, visible? }] where d is the screen
 * distance from the touch point to the entity's centre, r its drawn radius (px), exact whether the point lies in the
 * drawn shape, intent the tapIntent for it. ctx: { ordering } (own units are selected). Returns a candidate or null.
 */
export function rankPick(cands, ctx = {}) {
  let list = cands.filter((c) => c.visible !== false);
  // with own units selected, a select needs an exact hit: a tap beside the army moves it
  if (ctx.ordering) list = list.filter((c) => c.exact || c.intent !== 'select');
  if (!list.length) return null;
  const near = (c) => c.d / Math.max(1, c.r);
  const exact = list.filter((c) => c.exact);
  if (exact.length) {
    exact.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.d - b.d);
    return exact[0];
  }
  const rank = ctx.ordering ? orderRank : selectRank;
  list.sort((a, b) => rank(a) - rank(b) || near(a) - near(b));
  return list[0];
}

/**
 * The standing hint for the current selection (4.4), from the same rules as tapIntent.
 * sel as for tapIntent; ctx: { mode ('move'|'attack'|'gather'|'repair'|'build'|null), extractor (its name) }.
 */
export function tapHint(sel, ctx = {}) {
  if (ctx.mode) return MODE_HINT[ctx.mode] || 'Tap the map to give the order';
  if (sel.units) {
    const parts = ['Tap map: Move'];
    if (sel.combat) parts.push('Tap enemy: Attack');
    if (sel.workers) parts.push('Ore: Gather', `${ctx.extractor || 'Pump'}: Crew`);
    return parts.join(' · ');
  }
  if (sel.structures) return sel.producers ? 'Tap map: Rally' : 'Tap a unit or building to select it';
  return 'Tap a unit. Hold the ground, then drag, to select several.';
}

const MODE_HINT = {
  move: 'Move: tap the ground or the minimap',
  attack: 'Attack: tap a target, the ground or the minimap',
  gather: 'Gather: tap ore or a pump',
  repair: 'Repair: tap a damaged building or machine',
  patrol: 'Patrol: tap points · first tap on a friendly guards it',
  build: 'Build: drag the ghost or tap the ground, then ✓',
  cast: 'Cast: tap a point, then tap inside the ring',
};

/**
 * The mode bar's line while an aimed spell is armed (docs/ADVANCED.md 8.2, 8.3). mode: { k: 'cast', ab, pt }, name:
 * the ability's name. A mouse clicks a point; on touch the first tap places the ring (pt) and the second, inside it,
 * casts.
 */
export function castHint(mode, touch, name) {
  if (!touch) return `${name}: click a point`;
  return mode.pt ? `${name}: tap inside the ring to cast` : `${name}: tap a point`;
}

/**
 * The word for what a tap on `target` does (the hold card's "A tap here: ..." line, 4.3), from tapIntent.
 * Same sel / target flags as tapIntent.
 */
export function tapLabel(sel, target) {
  const intent = tapIntent(sel, target);
  if (intent !== 'order') return intent === 'select' && target ? 'Select' : '';
  if (!target) return sel.units ? 'Move' : 'Rally';
  if (target.rel === 'enemy') return 'Attack';
  if (target.rel === 'own') return target.unfinished ? 'Help build' : 'Crew';
  if (sel.units) return sel.workers ? 'Gather' : 'Move';
  return 'Rally';
}

/**
 * What a point of Patrol mode does (docs/AUTOMATION.md 2.1, 2.4, 6; TOUCH.md 3.3), on mouse and touch alike:
 * 'guard' for the first point on a friendly without Queue (one button serves both orders), 'new' for any other first
 * point (it always starts a new route, also with Queue on), 'add' for a following point (always ground, even on a
 * friendly), 'full' once the route has `max` points.
 *   pts: points of the route being drawn (0 before the first); queue: Shift held or the touch Queue on;
 *   friend: the point is on an own or allied unit or structure other than the only selected unit (false for a
 *   minimap point, which is always ground)
 */
export function patrolPoint(pts, queue, friend, max = 8) {
  if (!pts) return !queue && friend ? 'guard' : 'new';
  return pts >= max ? 'full' : 'add';
}

/**
 * The hold card's action buttons (4.3): the orders a plain tap does not give, from the current selection.
 * sel: tapIntent's flags plus carrying (a selected worker carries cargo). target: tapIntent's flags plus
 * repairable (selected workers can repair it: damaged, own, a stay-builder faction) and drop (a finished own
 * drop-off structure) and salvage (an own finished structure: 'start' or 'stop', its Salvage button) and patrol (an
 * own unit on Patrol or Guard: its Stop patrol button, docs/AUTOMATION.md 6.2). Returns ids in display order:
 * 'repair' | 'return' | 'select' | 'selectType' | 'rally' | 'gather' | 'move' | 'salvage' | 'stopPatrol'. Enemy and
 * allied entities get none (the info card has no buttons).
 */
export function holdActions(sel, target) {
  if (!target) return [];
  const out = [];
  if (target.rel === 'own') {
    const building = target.kind === 'building';
    const salvage = building && target.salvage ? ['salvage'] : !building && target.patrol ? ['stopPatrol'] : [];
    if (sel.workers) {
      if (target.repairable) out.push('repair');
      if (building && target.drop && sel.carrying) out.push('return');
      out.push('select');
      return out.concat(salvage);
    }
    out.push('select');
    if (!building) out.push('selectType');
    return out.concat(salvage);
  }
  if (target.rel === 'neutral') {
    if (sel.units) {
      if (sel.workers && target.gatherable !== false) out.push('gather');
      out.push('move', 'select');
      return out;
    }
    if (sel.structures && sel.producers) return ['rally'];
    return ['select'];
  }
  return out;
}

/**
 * Confirm orders (TOUCH.md 3.5, an opt-in setting): the first order tap only marks the spot; a second tap within
 * CONFIRM.px of the marker (in screen px, measured where the marker is now) and CONFIRM.ms commits it. A tap
 * elsewhere, or a late one, moves the marker. pending: { sx, sy, t } or null. Returns 'commit' | 'mark'.
 */
export const CONFIRM = { px: 40, ms: 2500 };
export function confirmStep(pending, sx, sy, t, cfg = CONFIRM) {
  if (!pending) return 'mark';
  if (t - pending.t > cfg.ms) return 'mark';
  return Math.hypot(sx - pending.sx, sy - pending.sy) <= cfg.px ? 'commit' : 'mark';
}
