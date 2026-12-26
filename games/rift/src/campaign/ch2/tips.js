// Chapter 2's battle tips (docs/ADVANCED.md 9.3, docs/CHAPTER2.md 6.2-6.4). Pure: no DOM, no clock of its own. The
// shared tip engine of ../tips.js (createTips) with Chapter 2's table (ch2/story.js TIPS2, plus Chapter 1's general
// tips), order and conditions: each shown once per profile, one every TIP_GAP_MS, in the director's tip slot.
//
//   const tips = createTips2({ seen, touch })
//   tips.update({ ...tipContext(ui, ...), ...deepContext(game, seat, met, visible), touch }, nowMs)
//
// Chapter 2 context fields (deepContext; all optional, a missing field never fires its tip):
//   fitter, jackrig, breaker, dock   the commander has a Field Fitter, Jackrig, Breaker or Dockbarge (Patience)
//   marker       an enemy delayed hit (a dashed ring) is on its way where the commander can see it
//   goals        the battle's goal tags (destroy, survive, guard): their tip at the start
//   met          the enemy mechanics met in this battle (director.js `met`, sim/goal.js eventTags): their tip
//   gloriole     an enemy Gloriole is in sight (Covering Light's tip before its first hit)
import { TIPS } from '../story.js';
import { createTips, due as dueC1 } from '../tips.js';
import { TIPS2 } from './story.js';
import { ENEMY_TAGS, GOAL_TAGS } from './map.js';

/** The battle tag of every tip that teaches one (6.3: every tag has its tip). */
export const TAG_TIP = Object.fromEntries([...ENEMY_TAGS, ...GOAL_TAGS, 'casters', 'deploy', 'siege', 'patience'].map((t) => [t, t]));
/** Chapter 1's general tips that Chapter 2 keeps (not the first-battles ones: touch, groups, army, amove). */
export const GENERAL = ['supply', 'idle', 'noflux', 'alert', 'towers', 'repair', 'air', 'double'];
/** Checked in this order: the battle's lesson first (goal, your new unit), then what was met, then the general ones. */
export const TIP_ORDER2 = ['destroy', 'survive', 'guard', 'casters', 'deploy', 'siege', 'patience', 'marker', ...ENEMY_TAGS, ...GENERAL];
/** The table: Chapter 2's tips and Chapter 1's general ones. */
export const TABLE2 = { ...Object.fromEntries(GENERAL.map((id) => [id, TIPS[id]])), ...TIPS2 };

const has = (list, x) => !!list && (list instanceof Set ? list.has(x) : list.includes(x));

/** When each Chapter 2 tip is due (the general ones as in Chapter 1). */
export function due2(id, c, touch) {
  switch (id) {
    case 'casters': return !!c.fitter;
    case 'deploy': return !!c.jackrig;
    case 'siege': return !!c.breaker;
    case 'patience': return !!c.dock;
    case 'marker': return !!c.marker;
    case 'destroy': case 'survive': case 'guard': return has(c.goals, id);
    case 'cover': return has(c.met, 'cover') || !!c.gloriole;
    default:
      if (ENEMY_TAGS.includes(id)) return has(c.met, id);
      return dueC1(id, c, touch);
  }
}

/** createTips with Chapter 2's table, order and conditions (no tutorial-only tips). */
export const createTips2 = ({ seen = [], taught = [], touch = false } = {}) =>
  createTips({ seen, taught, touch, table: TABLE2, order: TIP_ORDER2, due: due2, onlyIfTaught: new Set() });

/**
 * The Chapter 2 fields of the tip context from the battle in progress: own Deep units, enemy markers, the goal tags,
 * the mechanics met. `met` is the Set the client keeps (eventTags over each tick's events); `visible(x, y, e)` the
 * commander's vision (for the Gloriole sighting); `goals` the battle's goal tags (setup.scenario.client.tags).
 */
export function deepContext(game, seat, { met = null, visible = null, goals = [] } = {}) {
  const me = game.players[seat];
  const c = { fitter: false, jackrig: false, breaker: false, dock: false, marker: false, gloriole: false, met: met || new Set(), goals: goals.filter((t) => GOAL_TAGS.includes(t)) };
  for (const e of game.ents) {
    if (e.dead || e.owner < 0) continue;
    if (e.owner === seat) {
      if (e.t === 'f_fitter') c.fitter = true;
      else if (e.t === 'f_outrig') c.jackrig = true;
      else if (e.t === 'f_breaker') c.breaker = true;
      else if (e.t === 'f_dock') c.dock = true;
    } else if (e.t === 'l_lode' && game.players[e.owner] && me && game.players[e.owner].team !== me.team && (!visible || visible(e.x, e.y, e))) c.gloriole = true;
  }
  // a marker the commander can see (its landing point in vision), not one anywhere on the map (C3 review)
  for (const h of game.hits || []) if (h.owner >= 0 && me && game.players[h.owner] && game.players[h.owner].team !== me.team && (!visible || visible(h.x, h.y))) { c.marker = true; break; }
  return c;
}
