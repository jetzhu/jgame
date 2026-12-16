// Headless AI-vs-AI matches for balance work.
//   node scripts/aimatch.mjs [--map duel] [--p forge:normal,thorn:normal] [--seeds 1-4] [--max 25] [--all normal]
//   --p     comma list of faction:level per seat; level 'idle' = a player that never issues commands
//   --all L every faction pairing (9) at level L (on a 2-player map); --first F limits it to F in seat 0
//   --teams comma list of team ids per seat (default: free-for-all)
//   --set   comma list of data overrides for experiments, e.g. l_warden.hp=100,t_spitter.weapon.dmg=11
//   -v      print per-player stats (final army, losses, structures, income, upgrades) for every game
//   --trace / --trace2  print each player's economy, structures and army every game minute / 20 s
import { createGame, step } from '../src/sim/game.js';
import { FACTION_IDS, TYPES } from '../src/sim/data.js';
import { getMap } from '../src/sim/maps.js';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const verbose = args.includes('-v');
const trace = args.includes('--trace2') ? 2 : args.includes('--trace') ? 1 : 0;
const map = opt('map', 'duel');
const maxMin = Number(opt('max', 25));
const seeds = (() => {
  const s = opt('seeds', '1-4');
  if (s.includes('-')) { const [a, b] = s.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); }
  return s.split(',').map(Number);
})();
const teams = opt('teams', null)?.split(',').map(Number);
for (const kv of (opt('set', '') || '').split(',').filter(Boolean)) {
  const [k, v] = kv.split('=');
  const path = k.split('.');
  let o = TYPES;
  while (path.length > 1) o = o[path.shift()];
  o[path[0]] = Number(v);
}

let matchups;
if (opt('all', null)) {
  const lvl = opt('all', 'normal');
  matchups = [];
  const first = opt('first', null); // only matchups whose first seat is this faction (to split work across processes)
  for (const a of FACTION_IDS) for (const b of FACTION_IDS) if (!first || a === first) matchups.push([`${a}:${lvl}`, `${b}:${lvl}`]);
} else {
  const n = getMap(map).players;
  const def = Array.from({ length: n }, (_, i) => `${FACTION_IDS[i % 3]}:normal`).join(','); // every seat of the map
  matchups = [opt('p', def).split(',')];
}

/** run one game; returns a summary */
export function runMatch(seed, mapId, seatsSpec, maxTicks, teamIds) {
  const players = seatsSpec.map((s, i) => {
    const [faction, level] = s.split(':');
    return { name: s, faction, ai: level === 'idle' ? null : level || 'normal', team: teamIds ? teamIds[i] : i };
  });
  const g = createGame({ seed, map: mapId, players });
  const t0 = performance.now();
  let minMs = 0, worstMin = 0, worstTick = 0;
  while (!g.over && g.tick < maxTicks) {
    const ts = performance.now();
    step(g);
    const dt = performance.now() - ts;
    minMs += dt;
    if (dt > worstTick) worstTick = dt;
    if (g.tick % 1200 === 0) { worstMin = Math.max(worstMin, minMs / 1200); minMs = 0; }
    if (trace && g.tick % (trace === 2 ? 400 : 1200) === 0) {
      for (const p of g.players) {
        let wk = 0, arm = 0, b = 0;
        const bt = {}, ut = {};
        for (const e of g.ents) {
          if (e.owner !== p.seat) continue;
          if (e.orders) { if (e.t.endsWith('_worker')) wk++; else { arm++; ut[e.t] = (ut[e.t] || 0) + 1; } } else { b++; bt[e.t] = (bt[e.t] || 0) + 1; }
        }
        const m = p.ai ? p.ai.mem : {};
        console.log(`  ${fmt(g.tick)} ${p.name.padEnd(13)} ore=${p.ore} flux=${p.flux} sup=${p.supply}/${p.supplyCap} wk=${wk} army=${arm} mode=${m.mode} need=${m.need} waves=${m.waves} up=w${p.up.w}a${p.up.a} ${Object.entries(bt).map(([k, v]) => k.slice(2) + v).join(' ')} | ${Object.entries(ut).map(([k, v]) => k.slice(2) + v).join(' ')}`);
      }
    }
  }
  const ms = performance.now() - t0;
  const army = g.players.map((p) => {
    let units = 0, sup = 0, workers = 0;
    for (const e of g.ents) {
      if (e.owner !== p.seat || !e.orders) continue;
      if (TYPES[e.t].tags.includes('worker')) workers++;
      else { units++; sup += TYPES[e.t].supply; }
    }
    return { units, sup, workers };
  });
  if (g.tick % 1200) worstMin = Math.max(worstMin, minMs / (g.tick % 1200));
  return { g, ms, winner: g.over ? g.winner : -2, ticks: g.tick, army, worstMin, worstTick };
}

const fmt = (t) => `${Math.floor(t / 1200)}:${String(Math.floor((t % 1200) / 20)).padStart(2, '0')}`;

if (process.argv[1] && process.argv[1].endsWith('aimatch.mjs')) {
  const tally = [];
  let totalMs = 0, totalTicks = 0;
  for (const mu of matchups) {
    const wins = new Array(mu.length).fill(0);
    let draws = 0, len = 0;
    for (const seed of seeds) {
      const r = runMatch(seed, map, mu, maxMin * 1200, teams);
      totalMs += r.ms; totalTicks += r.ticks; len += r.ticks;
      const wseats = r.winner >= 0 ? r.g.players.filter((p) => p.team === r.winner).map((p) => p.seat) : [];
      for (const s of wseats) wins[s]++;
      if (!wseats.length) draws++;
      const who = wseats.length ? wseats.map((s) => mu[s]).join('+') : r.winner === -2 ? 'timeout' : 'draw';
      console.log(`${mu.join(' vs ')} seed ${seed}: ${who} at ${fmt(r.ticks)} (${Math.round(r.ms)} ms; ms per tick: average ${(r.ms / r.ticks).toFixed(2)}, worst minute ${r.worstMin.toFixed(2)}, worst tick ${r.worstTick.toFixed(0)})`);
      if (verbose) {
        for (const p of r.g.players) {
          const s = p.stats;
          console.log(`   ${p.name.padEnd(14)} alive=${p.alive ? 1 : 0} sup=${p.supply}/${p.supplyCap} built=${s.unitsBuilt} lost=${s.unitsLost} bld=${s.structuresBuilt} bldLost=${s.structuresLost} kills=${s.kills} ore=${s.ore} flux=${s.flux} up=w${p.up.w}a${p.up.a} army=${r.army[p.seat].units} (${r.army[p.seat].sup} supply) workers=${r.army[p.seat].workers}`);
        }
      }
    }
    tally.push(`${mu.join(' vs ').padEnd(34)} ${wins.join('-')}${draws ? ` (${draws} none)` : ''}  avg ${fmt(Math.round(len / seeds.length))}`);
  }
  console.log('\n' + tally.join('\n'));
  console.log(`\n${Math.round(totalMs)} ms total, ${Math.round((totalTicks / Math.max(1, totalMs)) * 1000 / 20)}x real time`);
}
