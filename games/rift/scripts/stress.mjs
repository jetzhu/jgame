// Forced max-supply clash: the simulation's worst case for the performance gates of docs/ADVANCED.md 10.3.
//   node scripts/stress.mjs [--map saltire] [--players 8] [--units 100] [--warm 40] [--ticks 200] [--runs 3]
//                           [--roster classic|deep] [--seed 1] [--src DIR] [--no-prof] [--json]
// Every seat (factions cycle forge, thorn, lumen) gets an army of up to --units units (types of its faction taken in
// turn, within the 200 supply limit, besides its start workers) placed 16 tiles from the map centre towards its start,
// attack-moving to the centre. Nobody issues other commands (no computer players). After --warm ticks (the armies
// meet) the next --ticks ticks are measured: CPU time per tick (process.cpuUsage, so other jobs on the host count
// less than in wall time), the worst tick in wall time, and, when the simulation offers the phase hook
// (game.onPhase), the share of each phase of step(): computer players, structures, regeneration, units (orders,
// steering, acquiring, firing), separation, the rest. Counters: units at the start and end of the measured window,
// shots and deaths in it, and per tick: shots, deaths, target searches (acquire) and steering calls (moveTo), the last
// two through game.prof when the simulation offers it. --runs repeats the whole thing (fresh game each time) and prints the median.
// --roster deep uses every trainable unit type (Deep Tier, setup.tech 'deep'); classic only the Classic roster.
// --src runs another copy of the simulation (a directory holding sim/game.js), for before/after comparisons run in
// turn on the same host (ADVANCED.md 10.3: interleaved runs, CPU time).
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

/** the army unit types of a faction for the roster, in TYPES order */
function armyTypes(faction) {
  return Object.values(TYPES).filter((T) => T.kind === 'unit' && T.faction === faction && !T.tags.includes('worker') && T.weapon
    && T.trainable !== false && (roster === 'deep' || !T.deep)).map((T) => T.id);
}

function oneRun() {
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
    for (let k = 0; n < nUnits; k++) {
      const t = types[k % types.length];
      if (sup + TYPES[t].supply > MAX_SUPPLY) { if (types.every((u) => sup + TYPES[u].supply > MAX_SUPPLY)) break; continue; }
      want[t] = (want[t] || 0) + 1; sup += TYPES[t].supply; n++;
    }
    for (const [t, count] of Object.entries(want)) {
      for (let left = count; left > 0; left -= 24) {
        applyCommand(g, -1, { t: 'spawn', seat: pl.seat, type: t, n: Math.min(24, left), tx, ty, amove: [cx, cy] });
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
  for (let i = 0; i < warm; i++) step(g);
  const units0 = army();
  if (hook) g.onPhase = hook;
  // per-subsystem counters (target searches, steering calls), when the simulation counts them (game.prof)
  const prof = profOn ? { acquire: 0, steer: 0 } : null;
  if (prof) g.prof = prof;
  let shots = 0, deaths = 0, worst = 0;
  const c0 = process.cpuUsage();
  for (let i = 0; i < ticks && !g.over; i++) {
    const a = performance.now();
    step(g);
    const dt = performance.now() - a;
    if (dt > worst) worst = dt;
    for (const ev of g.events) { if (ev.k === 'shot') shots++; else if (ev.k === 'death') deaths++; }
  }
  const c1 = process.cpuUsage(c0);
  const cpu = (c1.user + c1.system) / 1000 / ticks;
  const tot = phase.reduce((s, v) => s + v, 0);
  const per = (n) => Math.round((n * 10) / ticks) / 10;
  const counters = { shots: per(shots), deaths: per(deaths), ...(prof && prof.acquire + prof.steer > 0 ? { acquire: per(prof.acquire), steer: per(prof.steer) } : {}) };
  return { cpu, worst, spawned, units0, units1: army(), shots, deaths, counters, phases: hook && tot > 0 ? PHASES.map((p, i) => [p, (phase[i] * 100) / tot]) : null };
}

const all = [];
for (let r = 0; r < runs; r++) all.push(oneRun());
all.sort((a, b) => a.cpu - b.cpu);
const med = all[Math.floor(all.length / 2)];
if (args.includes('--json')) console.log(JSON.stringify({ map: mapId, players: nPlayers, roster, src, runs: all.map((r) => r.cpu), ...med }));
else {
  console.log(`${mapId}, ${nPlayers} players, ${roster} roster, ${runs} runs (${src}):`);
  console.log(`  CPU ms per tick: median ${med.cpu.toFixed(3)} (runs ${all.map((r) => r.cpu.toFixed(3)).join(', ')}); worst tick ${med.worst.toFixed(1)} ms wall`);
  console.log(`  army units: ${med.spawned} placed, ${med.units0} -> ${med.units1}; shots ${med.shots}, deaths ${med.deaths} in ${ticks} ticks`);
  console.log('  per tick: ' + Object.entries(med.counters).map(([k, v]) => `${k} ${v}`).join(', ') + ' (statuses, delayed hits and zones are counted once those systems exist)');
  if (med.phases) console.log('  phases: ' + med.phases.map(([p, v]) => `${p} ${v.toFixed(1)} %`).join(', '));
  else console.log(`  phases: (${profOn || !G.PHASE_HOOK ? 'this simulation has no phase hook' : 'off: --no-prof'})`);
}
