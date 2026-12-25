// Forced max-supply clash: the simulation's worst case for the performance gates of docs/ADVANCED.md 10.3.
//   node scripts/stress.mjs [--map saltire] [--players 8] [--units 100] [--warm 40] [--ticks 200] [--runs 3]
//                           [--roster classic|deep] [--seed 1] [--src DIR] [--no-prof] [--json]
//                           [--patrol | --paths [--moves] | --guard | --escort] [--casters N] [--utility N] [--siege N]
//                           [--pinn N] [--lie N [--lie-control]]
// Every seat (factions cycle forge, thorn, lumen) gets an army of up to --units units (types of its faction taken in
// turn, within the 200 supply limit, besides its start workers) placed 16 tiles from the map centre towards its start,
// attack-moving to the centre. Nobody issues other commands (no computer players). After --warm ticks (the armies
// meet) the next --ticks ticks are measured: CPU time per tick (process.cpuUsage, so other jobs on the host count
// less than in wall time), the worst tick in wall time, and, when the simulation offers the phase hook
// (game.onPhase), the share of each phase of step(): computer players, structures, regeneration, units (orders,
// steering, acquiring, firing), separation, the rest. Counters: units at the start and end of the measured window,
// shots and deaths in it, and per tick: shots, deaths, target searches (acquire) and steering calls (moveTo), the last
// two through game.prof when the simulation offers it. --runs repeats the whole thing (fresh game each time) and prints the median,
// after --warmup runs (default 1) that are left out: the first run of a process is always the slowest (M7 review).
// --roster deep uses every trainable unit type (Deep Tier, setup.tech 'deep'); classic only the Classic roster.
// --src runs another copy of the simulation (a directory holding sim/game.js), for before/after comparisons run in
// turn on the same host (ADVANCED.md 10.3: interleaved runs, CPU time).
// --patrol adds a patrol load (docs/AUTOMATION.md 2.7): every seat also gets groups of 4 units of its first army type
// near its start, patrolling 2-point routes on a ring 10-24 tiles around it until the seat's patrol point budget is
// used up (10 points on an 8-player map of more than 128 squared). Run it with and without --patrol (and more --ticks,
// e.g. 600, so routes run a few laps): the gate is the flow-field `stats` line (builds starved by the per-tick budget
// may rise by at most 10 %) and the CPU time. --paths is the run without patrols: the same groups walk the same two
// points with 16 queued attack-moves (back and forth, fighting on the way) instead, so both runs move the same units
// over the same ground; --paths --moves uses plain moves (no fighting) for that run.
// --guard adds a guard and Engineer load (docs/AUTOMATION.md 2.3, 2.4): the same groups of 4, of which 2 walk back
// and forth between the two points (16 queued moves) and 2 guard them, one each; and 4 workers per seat on a 2-point
// patrol beside the main base, which starts at 60 % health (Forge Engineers repair it, the other workers only walk).
// --escort is its run without automation: the 2 guards get the wards' 16 queued attack-moves, the workers 16 queued
// moves between the same two points. Compare the two like --patrol and --paths.
// --casters N (with --roster deep, Deep Tier M4): every seat also gets N support casters of its faction (inside the
// supply cap, full energy) in its army, and from the first tick every seat sends one cast of its aimed spell every 20
// ticks (all its casters named: the sim picks the nearest ready one) at a point 4 tiles ahead of its casters (towards
// the map centre, turning round by a tile), so Brace, Rotsap and Shatter Tone land in the clash and their statuses, Weld, Refrain and Sapflow all run.
// The per-tick counters add statuses (units under any status) and casts. With --casters the army cycles only the
// Classic types (the weighted roster: the computer's mix, its Deep Tier units at their real counts).
// --utility N (with --roster deep, Deep Tier M5): every seat also gets N of its faction's utility unit (Jackrig,
// Burrback, Carillon) in its army, attack-moving with it; a third of the Jackrigs (rounded down) anchor at once
// (the flak runs, and the anchored ones stand in the crowd). The weighted run of M5: --casters 2 --utility 3.
// --siege N (with --roster deep, Deep Tier M6): every seat also gets N of its faction's siege unit (Breaker, Sower,
// Heliostat) behind its army, attack-moving with it; the Heliostats unfold at once where they stand, so shells, pods,
// brambles and beams all run in the clash. The weighted run of M6: --casters 2 --utility 3 --siege 3.
// --pinn N (with --roster deep, Deep Tier M7): every seat also gets N of its faction's pinnacle (Dockbarge, Rootmaw,
// Gloriole; within the per-player limit: 2, 1 with 5 or more players) in its army, and each pinnacle uses its power
// as soon as it is ready and has a target (checked every 20 ticks: Broadside at the nearest enemy ground unit within
// 9 tiles, Shed Thorns and Flare with an enemy in reach), so Field Dock, Drain, Covering Light, the shells and the
// self-casts all run (the powers fired are printed). The weighted run of M7 (the gate's method, BACKLOG):
// --casters 2 --utility 3 --siege 3 --pinn 2 (8 players: the limit makes it 1).
// --lie N (with --roster deep, milestone H1, docs/AUTOMATION.md 4.4): every seat also gets N units that can lie low
// (its faction's: Riflemen and Grenadiers, Spitters and Burrbacks, Lancers, in turn) in a line 12 tiles from the map
// centre towards its start, on Hold from the first tick (a player's Hold: they hide after 5 s, the clash walks past
// and over them, they fire and hide again), so the 10-tick hiding scan runs for every one of them. The per-tick
// counters add hidden (units lying low) and tracked (units on Hold that can lie low). --lie-control gives the same
// units the same Hold as an automatic order, which never hides: the run to compare with (CPU time, H1's gate).
// --no-prof leaves the phase hook and the counters off (a copy without them measures without them anyway): use it for
// every speed comparison against code older than the hook, or the hook's own cost counts against the new code.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(opt('src', path.join(here, '..', 'src')));
const G = await import(pathToFileURL(path.join(src, 'sim', 'game.js')).href);
const D = await import(pathToFileURL(path.join(src, 'sim', 'data.js')).href);
const AB = await import(pathToFileURL(path.join(src, 'sim', 'abilities.js')).href);
const { createGame, applyCommand, step, TYPES, TILE } = G;
const { FACTION_IDS, MAX_SUPPLY } = D;

const mapId = opt('map', 'saltire');
const nPlayers = Number(opt('players', 8));
const nUnits = Number(opt('units', 100));
const warm = Number(opt('warm', 40));
const ticks = Number(opt('ticks', 200));
const runs = Math.max(1, Number(opt('runs', 3)) | 0);
const roster = opt('roster', 'classic');
const seed = Number(opt('seed', 1));
const profOn = !args.includes('--no-prof') && !!G.PHASE_HOOK;
const PHASES = ['ai', 'structures', 'regen', 'units', 'separation', 'rest'];
const patrol = args.includes('--patrol');
const guard = args.includes('--guard'), escort = args.includes('--escort');
const escorts = guard || escort;
const paths = patrol || escorts || args.includes('--paths');
const moves = args.includes('--moves');
const nCasters = Number(opt('casters', 0));
if (nCasters && roster !== 'deep') throw new Error('--casters needs --roster deep');
const nUtil = Number(opt('utility', 0));
if (nUtil && roster !== 'deep') throw new Error('--utility needs --roster deep');
/** the utility unit of a faction (Deep Tier M5): its Deep Tier unit with a form switch or a utility trait */
const UTIL = { forge: 'f_outrig', thorn: 't_burr', lumen: 'l_carillon' };
const nSiege = Number(opt('siege', 0));
if (nSiege && roster !== 'deep') throw new Error('--siege needs --roster deep');
/** the siege unit of a faction (Deep Tier M6) */
const SIEGE = { forge: 'f_breaker', thorn: 't_sower', lumen: 'l_helio' };
const nPinn = Number(opt('pinn', 0));
if (nPinn && roster !== 'deep') throw new Error('--pinn needs --roster deep');
/** the pinnacle of a faction (Deep Tier M7) and its power */
const PINN = { forge: ['f_dock', 'broadside'], thorn: ['t_rootmaw', 'shed'], lumen: ['l_lode', 'flare'] };
const PINN_AB = new Set(Object.values(PINN).map((p) => p[1]));
const nLie = Number(opt('lie', 0));
if (nLie && roster !== 'deep') throw new Error('--lie needs --roster deep');
const lieControl = args.includes('--lie-control');
/** the units that can lie low of a faction, in turn (H1) */
const LIE_T = { forge: ['f_rifle', 'f_rifle', 'f_gren'], thorn: ['t_spitter', 't_spitter', 't_burr'], lumen: ['l_lancer'] };

/** the army unit types of a faction for the roster, in TYPES order */
function armyTypes(faction) {
  return Object.values(TYPES).filter((T) => T.kind === 'unit' && T.faction === faction && !T.tags.includes('worker') && T.weapon
    && T.trainable !== false && (roster === 'deep' || !T.deep) && !(nCasters && T.deep) && !(nUtil && T.id === UTIL[faction]) && !(nSiege && T.id === SIEGE[faction]) && !(nPinn && T.id === PINN[faction][0])).map((T) => T.id);
}
/** pinnacles per seat: --pinn within the per-player limit (1 with 5 or more players) */
const pinnCount = () => Math.min(nPinn, nPlayers >= 5 ? 1 : 2);
/** the support caster of a faction (Deep Tier M4) and its aimed spell */
const casterOf = (faction) => Object.values(TYPES).find((T) => T.kind === 'unit' && T.faction === faction && T.support);

async function oneRun() {
  const players = Array.from({ length: nPlayers }, (_, i) => ({ name: `P${i}`, faction: FACTION_IDS[i % 3], team: i }));
  const g = createGame({ seed, map: mapId, players, ...(roster === 'deep' ? { tech: 'deep' } : {}) });
  const W = g.map.w, H = g.map.h, cx = Math.floor(W / 2), cy = Math.floor(H / 2);
  for (const pl of g.players) {
    const types = armyTypes(pl.faction);
    const sx = Math.floor(pl.startX / TILE), sy = Math.floor(pl.startY / TILE);
    const d = Math.max(1, Math.hypot(sx - cx, sy - cy));
    const tx = Math.round(cx + ((sx - cx) * 16) / d), ty = Math.round(cy + ((sy - cy) * 16) / d);
    // count per type, taken in turn within the supply limit; one spawn command per type (at most 24 each)
    const want = {};
    let sup = pl.supply, n = 0;
    // --patrol and --paths leave the supply for the patrol groups (5 groups of 4 at most): both runs get the same clash
    const wt = Object.values(TYPES).find((T) => T.kind === 'unit' && T.faction === pl.faction && T.tags.includes('worker'));
    const cap = MAX_SUPPLY - (paths ? 20 * TYPES[types[0]].supply : 0) - (escorts ? 4 * wt.supply : 0) - (nCasters ? nCasters * casterOf(pl.faction).supply : 0)
      - (nUtil ? nUtil * TYPES[UTIL[pl.faction]].supply : 0) - (nSiege ? nSiege * TYPES[SIEGE[pl.faction]].supply : 0)
      - (nPinn ? pinnCount() * TYPES[PINN[pl.faction][0]].supply : 0) - (nLie ? nLie * 2 : 0);
    for (let k = 0; n < nUnits; k++) {
      const t = types[k % types.length];
      if (sup + TYPES[t].supply > cap) { if (types.every((u) => sup + TYPES[u].supply > cap)) break; continue; }
      want[t] = (want[t] || 0) + 1; sup += TYPES[t].supply; n++;
    }
    for (const [t, count] of Object.entries(want)) {
      for (let left = count; left > 0; left -= 24) {
        applyCommand(g, -1, { t: 'spawn', seat: pl.seat, type: t, n: Math.min(24, left), tx, ty, amove: [cx, cy] });
      }
    }
  }
  // --casters: N casters per seat in its army, full energy
  if (nCasters) {
    for (const pl of g.players) {
      const C = casterOf(pl.faction);
      const sx = Math.floor(pl.startX / TILE), sy = Math.floor(pl.startY / TILE);
      const d = Math.max(1, Math.hypot(sx - cx, sy - cy));
      const tx = Math.round(cx + ((sx - cx) * 17) / d), ty = Math.round(cy + ((sy - cy) * 17) / d);
      const before = new Set(g.ents.map((e) => e.id));
      applyCommand(g, -1, { t: 'spawn', seat: pl.seat, type: C.id, n: Math.min(24, nCasters), tx, ty, amove: [cx, cy] });
      for (const e of g.ents) if (!before.has(e.id) && e.owner === pl.seat) e.en = C.energy.max;
    }
  }
  // --utility: N utility units per seat in its army; a third of the Jackrigs anchor where they stand
  if (nUtil) {
    for (const pl of g.players) {
      const t = UTIL[pl.faction];
      const sx = Math.floor(pl.startX / TILE), sy = Math.floor(pl.startY / TILE);
      const d = Math.max(1, Math.hypot(sx - cx, sy - cy));
      const tx = Math.round(cx + ((sx - cx) * 15) / d), ty = Math.round(cy + ((sy - cy) * 15) / d);
      const before = new Set(g.ents.map((e) => e.id));
      applyCommand(g, -1, { t: 'spawn', seat: pl.seat, type: t, n: Math.min(24, nUtil), tx, ty, amove: [cx, cy] });
      const fresh = g.ents.filter((e) => !before.has(e.id) && e.owner === pl.seat);
      const anchor = TYPES[t].mode ? fresh.slice(0, Math.floor(fresh.length / 3)) : [];
      if (anchor.length) applyCommand(g, pl.seat, { t: 'cast', ab: 'mode', ids: anchor.map((e) => e.id), dir: 1 });
    }
  }
  // --siege: N siege units per seat behind its army; the Heliostats unfold where they stand
  if (nSiege) {
    for (const pl of g.players) {
      const t = SIEGE[pl.faction];
      const sx = Math.floor(pl.startX / TILE), sy = Math.floor(pl.startY / TILE);
      const d = Math.max(1, Math.hypot(sx - cx, sy - cy));
      const tx = Math.round(cx + ((sx - cx) * 19) / d), ty = Math.round(cy + ((sy - cy) * 19) / d);
      const before = new Set(g.ents.map((e) => e.id));
      applyCommand(g, -1, { t: 'spawn', seat: pl.seat, type: t, n: Math.min(24, nSiege), tx, ty, amove: [cx, cy] });
      const fresh = g.ents.filter((e) => !before.has(e.id) && e.owner === pl.seat);
      if (TYPES[t].mode && fresh.length) applyCommand(g, pl.seat, { t: 'cast', ab: 'mode', ids: fresh.map((e) => e.id), dir: 1 });
    }
  }
  // --pinn: N pinnacles per seat (within the limit) beside its army
  if (nPinn) {
    for (const pl of g.players) {
      const t = PINN[pl.faction][0];
      const sx = Math.floor(pl.startX / TILE), sy = Math.floor(pl.startY / TILE);
      const d = Math.max(1, Math.hypot(sx - cx, sy - cy));
      const tx = Math.round(cx + ((sx - cx) * 18) / d), ty = Math.round(cy + ((sy - cy) * 18) / d);
      applyCommand(g, -1, { t: 'spawn', seat: pl.seat, type: t, n: pinnCount(), tx, ty, amove: [cx, cy] });
    }
  }
  // --lie: N units per seat on Hold in a line 12 tiles from the centre (H1)
  if (nLie) {
    for (const pl of g.players) {
      const sx = Math.floor(pl.startX / TILE), sy = Math.floor(pl.startY / TILE);
      const d = Math.max(1, Math.hypot(sx - cx, sy - cy));
      const ux = (sx - cx) / d, uy = (sy - cy) / d;
      const ids = [];
      for (let k = 0; k < nLie; k++) {
        const t = LIE_T[pl.faction][k % LIE_T[pl.faction].length];
        const off = (k % 12) - 5.5, row = Math.floor(k / 12);
        const x = Math.round((cx + ux * (12 + row) - uy * off) * TILE), y = Math.round((cy + uy * (12 + row) + ux * off) * TILE);
        const e = G._test.spawnUnit(g, t, pl.seat, x, y);
        ids.push(e.id);
      }
      G._test.recount(g);
      applyCommand(g, pl.seat, { t: 'hold', ids }, lieControl ? 'auto' : 'you');
    }
  }
  // (M7 review) each pinnacle uses its power as soon as it is ready and has something to hit (the first version cast
  // every 60 ticks at a point 5 tiles ahead and with no enemy near, so in 600 ticks Broadside ran 0 times): every 20
  // ticks, Broadside at the nearest enemy ground unit within its range, Shed Thorns and Flare with an enemy in reach
  const pinnTick = (tick) => {
    if (!nPinn || tick % 20 || !g.hash) return;
    for (const pl of g.players) {
      const [t, ab] = PINN[pl.faction];
      const A = D.ABILITIES[ab];
      for (const e of g.ents) {
        if (e.dead || e.owner !== pl.seat || e.t !== t || (e.ready && e.ready[ab] > tick) || e.orders.some((o) => o.k === 'cast')) continue;
        if (A.kind !== 'point') {
          if (AB.aroundVictims(g, e, A).length) applyCommand(g, pl.seat, { t: 'cast', ab, ids: [e.id] });
          continue;
        }
        let best = null, bd = A.range * A.range;
        for (const o of g.ents) {
          if (o.dead || !o.orders || o.owner < 0 || o.owner === pl.seat || TYPES[o.t].air) continue;
          const d = (o.x - e.x) ** 2 + (o.y - e.y) ** 2;
          if (d <= bd) { bd = d; best = o; }
        }
        if (best) applyCommand(g, pl.seat, { t: 'cast', ab, ids: [e.id], x: best.x, y: best.y });
      }
    }
  };
  const castTick = (tick) => {
    pinnTick(tick);
    if (!nCasters || tick % 20) return;
    for (const pl of g.players) {
      const C = casterOf(pl.faction);
      const ab = C.abilities.find((a) => D.ABILITIES[a].kind === 'point');
      const cs = g.ents.filter((e) => !e.dead && e.owner === pl.seat && e.t === C.id);
      if (!cs.length) continue;
      // 4 tiles from the casters' centre towards the map centre, turning round by a tile: inside the spell's range
      const mx = cs.reduce((t, e) => t + e.x, 0) / cs.length / TILE, my = cs.reduce((t, e) => t + e.y, 0) / cs.length / TILE;
      const d = Math.max(1, Math.hypot(cx - mx, cy - my)), k = (tick / 20 + pl.seat * 3) % 8, ang = (k * Math.PI) / 4;
      const px = mx + ((cx - mx) * Math.min(4, d)) / d + Math.cos(ang), py = my + ((cy - my) * Math.min(4, d)) / d + Math.sin(ang);
      applyCommand(g, pl.seat, { t: 'cast', ids: cs.map((e) => e.id), ab, x: Math.round(px * TILE), y: Math.round(py * TILE) });
    }
  };
  let patrollers = 0, routes = 0;
  if (paths) {
    const A = await import(pathToFileURL(path.join(src, 'sim', 'auto.js')).href);
    const budget = A.pointBudget(g);
    for (const pl of g.players) {
      const t = armyTypes(pl.faction)[0];
      const sx = Math.floor(pl.startX / TILE), sy = Math.floor(pl.startY / TILE);
      const nr = Math.floor(budget / 2);
      for (let r = 0; r < nr; r++) {
        // two points on the ring, a quarter turn apart, rotated per route; the group spawns at the first
        const a0 = (r * 2 * Math.PI) / nr, rad = 10 + ((r * 7) % 15);
        const p = (a) => [Math.round(sx + Math.cos(a) * rad), Math.round(sy + Math.sin(a) * rad)].map((v, i) => Math.max(2, Math.min((i ? H : W) - 3, v)));
        const [ax, ay] = p(a0), [bx, by] = p(a0 + Math.PI / 2);
        const before = new Set(g.ents.map((e) => e.id));
        applyCommand(g, -1, { t: 'spawn', seat: pl.seat, type: t, n: 4, tx: ax, ty: ay });
        const ids = g.ents.filter((e) => !before.has(e.id) && e.owner === pl.seat).map((e) => e.id);
        // the route starts at the group's centre (its spawn) and runs to the second point; without --patrol, plain
        // moves back and forth between the same points
        const wx = (x) => x * TILE + TILE / 2;
        const walk = (who, t2) => { for (let k = 0; k < 16; k++) applyCommand(g, pl.seat, { t: t2, ids: who, x: wx(k % 2 ? ax : bx), y: wx(k % 2 ? ay : by), q: k > 0 }); };
        if (escorts) {
          // 2 wards walk; 2 guards follow one each (--guard) or walk the same way (--escort)
          walk(ids.slice(0, 2), 'move');
          if (guard) ids.slice(2).forEach((id, k) => applyCommand(g, pl.seat, { t: 'guard', ids: [id], target: ids[k] }));
          else walk(ids.slice(2), 'attack');
        } else if (patrol) applyCommand(g, pl.seat, { t: 'patrol', ids, x: wx(bx), y: wx(by) });
        else walk(ids, moves ? 'move' : 'attack');
        if (ids.length && g.ents.find((e) => e.id === ids[0]).orders.length) { patrollers += ids.length; routes++; }
      }
      if (escorts) {
        // 4 workers on a 2-point patrol by the main base (60 % health): Forge Engineers repair it
        const hub = g.ents.find((e) => e.owner === pl.seat && TYPES[e.t].tags.includes('hub'));
        if (hub) hub.hp = Math.floor((TYPES[hub.t].hp * 6) / 10);
        pl.ore = 5000;
        const wt = Object.values(TYPES).find((T) => T.kind === 'unit' && T.faction === pl.faction && T.tags.includes('worker'));
        const before = new Set(g.ents.map((e) => e.id));
        applyCommand(g, -1, { t: 'spawn', seat: pl.seat, type: wt.id, n: 4, tx: sx + 3, ty: sy + 3 });
        const ids = g.ents.filter((e) => !before.has(e.id) && e.owner === pl.seat).map((e) => e.id);
        const wx = (x) => x * TILE + TILE / 2;
        const qx = Math.max(2, Math.min(W - 3, sx + (sx < W / 2 ? 8 : -8))), qy = Math.max(2, Math.min(H - 3, sy + (sy < H / 2 ? 8 : -8)));
        if (guard) applyCommand(g, pl.seat, { t: 'patrol', ids, x: wx(qx), y: wx(qy) });
        else for (let k = 0; k < 16; k++) applyCommand(g, pl.seat, { t: 'move', ids, x: wx(k % 2 ? sx + 3 : qx), y: wx(k % 2 ? sy + 3 : qy), q: k > 0 });
        patrollers += ids.length;
      }
    }
  }
  const phase = new Float64Array(PHASES.length);
  let last = 0, cur = -1;
  const hook = profOn ? (name) => {
    const now = performance.now();
    if (cur >= 0) phase[cur] += now - last;
    cur = name === 'end' ? -1 : PHASES.indexOf(name);
    last = now;
  } : null;
  const army = () => g.ents.filter((e) => !e.dead && e.orders && !TYPES[e.t].tags.includes('worker')).length;
  const spawned = army();
  let warmPowers = 0;
  for (let i = 0; i < warm; i++) { castTick(g.tick); step(g); for (const ev of g.events) if (ev.k === 'cast' && PINN_AB.has(ev.ab)) warmPowers++; }
  const units0 = army();
  if (hook) g.onPhase = hook;
  // per-subsystem counters (target searches, steering calls), when the simulation counts them (game.prof)
  const prof = profOn ? { acquire: 0, steer: 0 } : null;
  if (prof) g.prof = prof;
  const pstats = paths ? { hit: 0, build: 0, stale: 0, starved: 0 } : null;
  if (pstats) g.P.stats = pstats;
  let shots = 0, deaths = 0, worst = 0, casts = 0, statuses = 0, hits = 0, zones = 0, hidden = 0, tracked = 0;
  const powersDone = {};
  const c0 = process.cpuUsage();
  let cpuOut = 0; // the counting below (casters only) is left out of the CPU time
  for (let i = 0; i < ticks && !g.over; i++) {
    const k0 = process.cpuUsage();
    castTick(g.tick);
    const k1 = process.cpuUsage(k0);
    cpuOut += k1.user + k1.system; // the load's own target search is not the simulation's
    const a = performance.now();
    step(g);
    const dt = performance.now() - a;
    if (dt > worst) worst = dt;
    for (const ev of g.events) { if (ev.k === 'shot') shots++; else if (ev.k === 'death') deaths++; else if (ev.k === 'cast') { casts++; if (nPinn && PINN_AB.has(ev.ab)) powersDone[ev.ab] = (powersDone[ev.ab] || 0) + 1; } }
    if (nSiege) { hits += g.hits.length; zones += g.zones.length; } // delayed hits in flight and zones alive, per tick (M6)
    if (nLie) {
      const u0 = process.cpuUsage();
      for (const e of g.ents) if (!e.dead && e.stillSince) { tracked++; if (e.veil) hidden++; }
      const u1 = process.cpuUsage(u0);
      cpuOut += u1.user + u1.system;
    }
    if (nCasters) {
      const u0 = process.cpuUsage();
      for (const e of g.ents) if (!e.dead && (e.braceUntil > g.tick || e.rotUntil > g.tick || e.searUntil > g.tick || e.slowUntil > g.tick || e.mendUntil > g.tick)) statuses++;
      const u1 = process.cpuUsage(u0);
      cpuOut += u1.user + u1.system;
    }
  }
  const c1 = process.cpuUsage(c0);
  c1.user -= cpuOut;
  const cpu = (c1.user + c1.system) / 1000 / ticks;
  const tot = phase.reduce((s, v) => s + v, 0);
  const per = (n) => Math.round((n * 10) / ticks) / 10;
  const counters = { shots: per(shots), deaths: per(deaths), ...(prof && prof.acquire + prof.steer > 0 ? { acquire: per(prof.acquire), steer: per(prof.steer) } : {}), ...(nCasters ? { statuses: per(statuses), casts: per(casts) } : {}), ...(nSiege ? { hits: per(hits), zones: per(zones) } : {}), ...(nLie ? { tracked: per(tracked), hidden: per(hidden) } : {}) };
  return { cpu, worst, spawned, units0, units1: army(), shots, deaths, counters, powers: nPinn ? { ...powersDone, 'in the warm-up': warmPowers } : null, pstats, patrollers, routes, phases: hook && tot > 0 ? PHASES.map((p, i) => [p, (phase[i] * 100) / tot]) : null };
}

// (M7 review) the first run of a process is always the slowest (1.5-2 times the others: the JIT warms up), so
// --warmup runs (default 1) are played first and left out; runs print in the order they ran
const warmups = Math.max(0, Number(opt('warmup', 1)) | 0);
for (let r = 0; r < warmups; r++) await oneRun();
const all = [];
for (let r = 0; r < runs; r++) all.push(await oneRun());
const inOrder = all.map((r) => r.cpu);
all.sort((a, b) => a.cpu - b.cpu);
const med = all[Math.floor(all.length / 2)];
if (args.includes('--json')) console.log(JSON.stringify({ map: mapId, players: nPlayers, roster, src, warmups, runs: inOrder, ...med }));
else {
  console.log(`${mapId}, ${nPlayers} players, ${roster} roster, ${runs} runs after ${warmups} warm-up (${src}):`);
  console.log(`  CPU ms per tick: median ${med.cpu.toFixed(3)} (runs in order ${inOrder.map((v) => v.toFixed(3)).join(', ')}); worst tick ${med.worst.toFixed(1)} ms wall`);
  console.log(`  army units: ${med.spawned} placed, ${med.units0} -> ${med.units1}; shots ${med.shots}, deaths ${med.deaths} in ${ticks} ticks`);
  console.log('  per tick: ' + Object.entries(med.counters).map(([k, v]) => `${k} ${v}`).join(', ') + ' (statuses, delayed hits and zones are counted once those systems exist)');
  if (med.patrollers) console.log(`  ${patrol ? 'patrol load' : guard ? 'guard and Engineer load' : escort ? 'the same units on moves and attack-moves (no guards)' : moves ? 'the same groups on plain moves' : 'the same groups on attack-moves'}: ${med.patrollers} units in ${med.routes} groups`);
  if (med.powers) console.log('  pinnacle powers fired: ' + (Object.entries(med.powers).map(([k, v]) => `${k} ${v}`).join(', ') || 'none') + ` in ${ticks} ticks (each at most once per cooldown: 45, 25 and 40 s)`);
  if (med.pstats) console.log('  flow fields: ' + Object.entries(med.pstats).map(([k, v]) => `${k} ${v}`).join(', ') + ` in ${ticks} ticks`);
  if (med.phases) console.log('  phases: ' + med.phases.map(([p, v]) => `${p} ${v.toFixed(1)} %`).join(', '));
  else console.log(`  phases: (${profOn || !G.PHASE_HOOK ? 'this simulation has no phase hook' : 'off: --no-prof'})`);
}
