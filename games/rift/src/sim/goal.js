// Campaign battle hooks for Chapter 2 (docs/CHAPTER2.md 7.1, 11.3 E3, E5, E8; step C1): tags, battle goals and scripted
// system commands. Everything here is read from `setup.scenario` once in createGame and is absent (null) in every
// other game, so Classic games, skirmishes, online games and Chapter 1 battles never reach it (rooms.js builds online
// setups itself and drops system commands from clients).
//
//   tags     a string on an entity (e.tag, '' = none), given by a kit entry's options ({ tag } on a unit entry or a
//            pre-build, E3) or by a goal's seat-hub reference ({ seat, hub: true }: kits cannot place or tag a hub).
//            'target' and 'guard' are the goal's (a target on an enemy entity, a guard on a friendly one: the wrong
//            side is skipped and counted); any other tag names units for scripted commands.
//   goal     scenario.goal = { k: 'wipe' | 'destroy' | 'survive', sec?, seat?, targets?: [ref], guards?: [ref] }:
//              wipe     the enemy has no structures (the default rule of every game)
//              destroy  every enemy entity tagged 'target' is dead
//              survive  the timer reaches `sec` seconds
//            and with any friendly entity tagged 'guard' (an ally's too), losing one loses the battle. `seat` (default
//            0) names the side the goal is for. Checked every 20 ticks with the victory check, in id order; a met goal
//            sets game.over and game.winner itself (so campaignsim's win test works unchanged).
//   script   scenario.cmds = [[tick, cmd, every?]]: system commands (seat -1) the sim applies itself at `tick` and,
//            with `every` (ticks, at least 20), again every `every` ticks: { t: 'cast', tag, ab } (each living unit with
//            the tag and the ability casts it at the nearest enemy unit in its range that the ability affects, ties by
//            id, when it can; enemy-facing abilities only) and { t: 'mode', tag, mode: 'deploy' | 'pack' } (the form
//            switch). Easy's pre-placed casters and the Heliostat's unfold use them (6.5, 7.2). They never travel as
//            commands, so a resumed battle replays them. A cast fires only on its ticks and only if it can then (energy,
//            cooldown, an enemy in range): "whenever it can" is a short `every` (20-40 ticks), since a cast that cannot
//            be paid is simply not made. The computer leaves a unit whose tag a script command names to the script
//            (game.held; it neither counts nor orders it); other tagged units are ordinary units to it.
// Pure and deterministic like the rest of the sim: integers only, entities in id order, targets by a total order.
import { TYPES, ABILITIES } from './data.js';
import { TPS, dist2 } from './math.js';
import { hiddenFrom } from './veil.js';
import { castBlock, pendingCast, isForm, affects } from './abilities.js';

let K = null;
/** game.js internals (entity, enemies, forNear, orderMax), handed over once */
export function bindGoal(k) { K = k; }

export const GOAL_KINDS = ['wipe', 'destroy', 'survive'];
/** the abilities a script may cast: aimed spells and powers that strike the enemy (not Brace, not the form switch) */
const SCRIPT_WHO = ['enemy', 'enemyUnits', 'enemyGround', 'enemyGroundAll'];
export const scriptCastOk = (ab) => typeof ab === 'string' && Object.hasOwn(ABILITIES, ab) && SCRIPT_WHO.includes(ABILITIES[ab].who)
  && (ABILITIES[ab].kind === 'point' || (ABILITIES[ab].kind === 'self' && ABILITIES[ab].effect.k !== 'mode'));
/** a tag: lower-case letters, digits and '_', starting with a letter, at most 24 characters */
export const tagOk = (t) => typeof t === 'string' && /^[a-z][a-z0-9_]{0,23}$/.test(t);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const SCRIPT_MAX = 64, SURVIVE_MAX = 7200, EVERY_MIN = 20;

/**
 * game.tags, game.goal and game.script from the scenario, after the seat kits are applied (createGame). Malformed
 * parts are skipped and counted in game.scenarioSkipped, never thrown.
 */
export function setupGoal(game, sc) {
  if (!isObj(sc)) return;
  const g = isObj(sc.goal) ? sc.goal : null;
  let seat = 0;
  if (g) {
    seat = Number.isInteger(g.seat) && game.players[g.seat] ? g.seat : 0;
    // seat-hub references: the seat's start hub (its first hub, the one createGame placed) takes the goal's tag
    for (const [list, tag] of [[g.targets, 'target'], [g.guards, 'guard']]) {
      if (list === undefined) continue;
      if (!Array.isArray(list)) { game.scenarioSkipped++; continue; }
      for (const r of list) {
        const hub = isObj(r) && r.hub === true && Number.isInteger(r.seat) && game.players[r.seat]
          ? game.ents.find((e) => !e.dead && e.owner === r.seat && TYPES[e.t].tags.includes('hub')) : null;
        // a target must be the goal side's enemy, a guard its own or an ally's: the wrong side is skipped untagged
        if (!hub || hub.tag || K.enemies(game, seat, hub.owner) !== (tag === 'target')) { game.scenarioSkipped++; continue; }
        hub.tag = tag;
      }
    }
  }
  // every tag in the game, with the ids that carried it at the start and their full health and shields then (the
  // result payload's tagged hp: an entity that died and was swept from game.byId still counts in the total)
  let tags = null, tagMax = null;
  for (const e of game.ents) {
    if (!e.tag || e.dead) continue;
    ((tags ||= {})[e.tag] ||= []).push(e.id);
    ((tagMax ||= {})[e.tag] ||= []).push(fullOf(e));
  }
  game.tags = tags;
  game.tagMax = tagMax;
  if (g) {
    const ok = GOAL_KINDS.includes(g.k);
    const at = g.k === 'survive' ? (Number.isInteger(g.sec) && g.sec >= 1 && g.sec <= SURVIVE_MAX ? g.sec * TPS : 0) : 0;
    const tids = [], gids = [];
    for (const e of game.ents) {
      if (e.dead || e.owner < 0 || (e.tag !== 'target' && e.tag !== 'guard')) continue;
      const foe = K.enemies(game, seat, e.owner);
      if (e.tag === 'target' && foe) tids.push(e.id);
      else if (e.tag === 'guard' && !foe) gids.push(e.id);
      else game.scenarioSkipped++; // a target on the goal side's own entity, or a guard on an enemy's
    }
    if (!ok || (g.k === 'survive' && !at) || (g.k === 'destroy' && !tids.length)) game.scenarioSkipped++;
    else game.goal = { k: g.k, seat, team: game.players[seat].team, at, tids, gids };
  }
  game.script = scriptOf(game, sc.cmds);
  // the tags the script names: the computer leaves those units to it (derived from the setup, never hashed)
  let held = null;
  if (game.script) for (const [, c] of game.script) (held ||= new Set()).add(c.tag);
  Object.defineProperty(game, 'held', { value: held, writable: true, enumerable: false, configurable: true });
}

/** full health and shields of entity e (its current type) */
const fullOf = (e) => (TYPES[e.t].hp || 0) + (TYPES[e.t].shields || 0);

/** the scenario's scripted system commands, validated: [[tick, cmd, every]] or null */
function scriptOf(game, list) {
  if (list === undefined) return null;
  if (!Array.isArray(list)) { game.scenarioSkipped++; return null; }
  if (list.length > SCRIPT_MAX) game.scenarioSkipped += list.length - SCRIPT_MAX;
  const out = [];
  for (const it of list.slice(0, SCRIPT_MAX)) {
    const c = Array.isArray(it) && isObj(it[1]) ? it[1] : null;
    const every = Array.isArray(it) && it[2] !== undefined ? it[2] : 0;
    const okT = Array.isArray(it) && Number.isInteger(it[0]) && it[0] >= 0 && Number.isInteger(every) && (every === 0 || every >= EVERY_MIN);
    const okC = c && tagOk(c.tag) && ((c.t === 'cast' && scriptCastOk(c.ab)) || (c.t === 'mode' && (c.mode === 'deploy' || c.mode === 'pack')));
    if (!okT || !okC) { game.scenarioSkipped++; continue; }
    out.push([it[0], c.t === 'cast' ? { t: 'cast', tag: c.tag, ab: c.ab } : { t: 'mode', tag: c.tag, mode: c.mode }, every]);
  }
  return out.length ? out : null;
}

/** the scripted commands due this tick, applied through `apply` (applyCommand as seat -1), in list order */
export function runScript(game, apply) {
  const t = game.tick;
  for (const [t0, c, every] of game.script) if (t === t0 || (every && t > t0 && (t - t0) % every === 0)) apply(c);
}

/**
 * A scripted cast { t: 'cast', tag, ab } (seat -1): every living unit with the tag and the ability, in id order, that
 * can cast it now (castBlock: Deep Tier, energy, cooldown) and is not casting it already: an aimed spell at the
 * nearest enemy unit within its range that the spell affects (A.who: ground only for Broadside; centre distance, ties
 * lowest id; units lying low that its team does not detect are passed over), a power around the caster when an enemy
 * unit it affects is in its reach (no Shed Thorns for a passing flyer). The cast goes in front of the unit's orders,
 * which it takes up again afterwards (a held caster holds again). Nothing in range: nothing happens. Only the
 * enemy-facing abilities (scriptCastOk).
 */
export function systemCast(game, c) {
  if (!tagOk(c.tag) || !scriptCastOk(c.ab)) return;
  const A = ABILITIES[c.ab];
  for (const e of game.ents) {
    if (e.dead || e.tag !== c.tag || !e.orders || e.owner < 0 || e.modeUntil || !TYPES[e.t].abilities.includes(c.ab)) continue;
    if (pendingCast(e, c.ab) || e.orders.length >= K.orderMax) continue;
    const t = nearestFoe(game, e, A.kind === 'point' ? A.range : A.radius + (TYPES[e.t].radius || 0), A);
    if (!t) continue;
    if (A.kind === 'point') {
      if (castBlock(game, e.owner, e, c.ab, t.x, t.y)) continue;
      e.orders.unshift({ k: 'cast', ab: c.ab, x: t.x, y: t.y });
    } else {
      if (castBlock(game, e.owner, e, c.ab)) continue;
      e.orders.unshift({ k: 'cast', ab: c.ab, x: 0, y: 0 });
    }
  }
}

/** the nearest enemy unit of e within centre distance r that ability A affects (ties lowest id), or null */
function nearestFoe(game, e, r, A) {
  let best = null, bd = r * r;
  K.forNear(game, e.x, e.y, r, (o) => {
    if (o.dead || !o.orders || o.inside || o.owner < 0 || !K.enemies(game, e.owner, o.owner) || !affects(game, e.owner, A, o)) return;
    if (o.veil && hiddenFrom(o, e.owner)) return;
    const d = dist2(e.x, e.y, o.x, o.y);
    if (d < bd || (d === bd && (!best || o.id < best.id))) { bd = d; best = o; }
  });
  return best;
}

/**
 * A scripted form switch { t: 'mode', tag, mode } (seat -1): every living unit with the tag that has a second form
 * and is not in the asked one or switching: the switch goes in front of its orders (a held unit holds again in its
 * new form).
 */
export function systemMode(game, c) {
  if (!tagOk(c.tag) || (c.mode !== 'deploy' && c.mode !== 'pack')) return;
  const dir = c.mode === 'deploy' ? 1 : -1;
  for (const e of game.ents) {
    if (e.dead || e.tag !== c.tag || !e.orders || e.owner < 0 || e.modeUntil) continue;
    const T = TYPES[e.t];
    if (!T.mode || !T.abilities.includes('mode') || isForm(e.t) === (dir === 1)) continue;
    if (e.orders.some((o) => o.k === 'mode') || e.orders.length >= K.orderMax) continue;
    e.orders.unshift({ k: 'mode', dir, w: 0 });
  }
}

/** the team that wins when the goal's side loses: the first living player of another team (seat order), else -1 */
function foeTeam(game, team) {
  for (const p of game.players) if (p.alive && p.team !== team) return p.team;
  for (const p of game.players) if (p.team !== team) return p.team;
  return -1;
}

function end(game, winner, why) {
  game.over = true;
  game.winner = winner;
  game.events.push({ k: 'over', winner, goal: why });
}

/**
 * The goal check (every 20 ticks, after the eliminations of the victory check): a guard lost loses the battle first;
 * then, while the goal's side still has a living player, every target dead (destroy) or the timer reached (survive)
 * wins it. `wipe` adds nothing to the default rule.
 */
export function checkGoal(game) {
  const g = game.goal;
  for (const id of g.gids) if (!K.entity(game, id)) { end(game, foeTeam(game, g.team), 'guard'); return; }
  if (!game.players.some((p) => p.alive && p.team === g.team)) return;
  if (g.k === 'destroy') { for (const id of g.tids) if (K.entity(game, id)) return; end(game, g.team, 'destroy'); }
  else if (g.k === 'survive' && game.tick >= g.at) end(game, g.team, 'survive');
}

/**
 * The goal as the HUD and the result payload read it (no write), or null: { k, team, at (the survive tick), left
 * (ticks to it), targets, targetsLeft, guards, guardsLeft, done ('' | 'won' | 'lost') }.
 */
export function goalState(game) {
  const g = game.goal;
  if (!g) return null;
  const alive = (ids) => { let n = 0; for (const id of ids) if (K.entity(game, id)) n++; return n; };
  return {
    k: g.k, team: g.team, at: g.at, left: g.at ? Math.max(0, g.at - game.tick) : 0,
    targets: g.tids.length, targetsLeft: alive(g.tids), guards: g.gids.length, guardsLeft: alive(g.gids),
    done: game.over ? (game.winner === g.team ? 'won' : 'lost') : '',
  };
}

/**
 * The health of each tag's entities for the result payload (E3; Patience's hull is read back from it): per tag
 * { n: carried it at the start, alive, pct: integer percent of their summed health and shields, the dead counting
 * 0 at the full health and shields they had at the start }. {} without tags. Shields count (a kit's `hp` option
 * sets health only and shields start full, so a Lumen unit set to 50 reads back higher than 50).
 */
export function taggedHp(game) {
  const out = {};
  for (const [tag, ids] of Object.entries(game.tags || {})) {
    let hp = 0, max = 0, alive = 0;
    for (let i = 0; i < ids.length; i++) {
      const e = game.byId.get(ids[i]);
      if (e && !e.dead) { alive++; hp += e.hp + e.sh; max += fullOf(e); } else max += game.tagMax[tag][i];
    }
    out[tag] = { n: ids.length, alive, pct: max ? Math.min(100, Math.floor((hp * 100) / max)) : 0 };
  }
  return out;
}

/**
 * The enemy mechanics a seat has met, from one tick's events (docs/CHAPTER2.md 6.3: `seen` is marked from real events,
 * so a Grafter that never cast teaches nothing). Adds the tags to `into` (a Set) and returns it:
 *   rotted (a Rotsap cast), seared (Shatter Tone or Flare), unfold (a Heliostat starting to unfold), burrs, bells,
 *   shells (a Breaker shell), brambles (a Sower pod), drain (a Rootmaw's bite), cover (Covering Light took a hit)
 * Only events of players on another team than `seat`'s count.
 */
export function eventTags(game, events, seat, into = new Set()) {
  for (const ev of events) {
    if (!Number.isInteger(ev.owner) || ev.owner < 0 || !K.enemies(game, seat, ev.owner)) continue;
    let tag = '';
    if (ev.k === 'cast') tag = CAST_TAG[ev.ab] || '';
    else if (ev.k === 'shot') tag = SHOT_TAG[ev.fx] || '';
    else if (ev.k === 'mode' && !ev.done && ev.t === 'l_helio') tag = 'unfold';
    else if (ev.k === 'cover') tag = 'cover';
    if (tag) into.add(tag);
  }
  return into;
}
const CAST_TAG = { rotsap: 'rotted', shatter: 'seared', flare: 'seared' };
const SHOT_TAG = { burr: 'burrs', chime: 'bells', lob: 'shells', pod: 'brambles', tendril: 'drain' };
