// Headless AI-vs-AI matches for balance work.
//   node scripts/aimatch.mjs [--map duel] [--p forge:normal,thorn:normal] [--seeds 1-4] [--max 25] [--all normal]
//   --p     comma list of faction:level per seat; level 'idle' = a player that never issues commands
//   --all L every faction pairing (9) at level L (on a 2-player map); --first F limits it to F in seat 0
//   --vs V  with --all: seat 1 plays level V, and every pairing is also played with the seats swapped (18 matchups);
//           the summary then tallies L against V overall and per faction pairing (L's faction first)
//   --jobs N  play games on N worker threads (default 1; results print as games finish)
//   --maps M  with --all: play every matchup on each map of a comma list, or 'two' for every 2-player map; adds a
//           table per map and faction pairing (both seat orders together) as used in docs/BALANCE.md
//   --mixed with --all: leave out the mirror matchups (forge vs forge, ...)
//   --teams comma list of team ids per seat (default: free-for-all)
//   --set   comma list of data overrides for experiments, e.g. l_warden.hp=100,t_spitter.weapon.dmg=11 (unit and
//           structure types); a key may also start with ABILITIES., UPGRADES. or ZONES. for those tables in data.js
//           (values in simulation units: ticks, sub-tiles)
//   --tech T  the tech setting of every game: classic (default) or deep (docs/ADVANCED.md 3.12)
//   --hash  print, per game, the final hashGame(), the winner and the tick count instead of the timings, sorted, and no
//           timing summary: two runs on the same code print the same text (the no-behaviour-change check)
//   -v      print per-player stats (final army, losses, structures, income, upgrades) for every game; with --tech deep
//           also when each player finished its tier-3 structure and each research, its aimed casts (per spell), the
//           casts its casters could afford (1 + floor(energy earned / 75) per caster) and its units by type at
//           minutes 8, 12 and 16
//   With --tech deep (and no --hash) a caster table follows (docs/ADVANCED.md 11.3 row M4): per level, the share of
//   games reaching 10 minutes in which the seat trained a caster, Hard's casts against what its casters could
//   afford, and per spell the games in which Normal cast it at least once where its caster lived 2 minutes
//   With --tech deep (and no --hash) a tier-3 adoption table follows (docs/ADVANCED.md 11.2): per map size, the share
//   of Normal and Hard computer seats in games longer than 12 and 14 minutes that finished their tier-3 structure,
//   and Weapons III or Armor III
//   With --tech deep (and no --hash) a utility table follows (docs/ADVANCED.md 11.3 row M5): per level and faction
//   pairing, the seat-games reaching 10 minutes in which the seat trained its utility unit, the utility units' share
//   of its army value (minute samples from 6:00) and the Jackrig's anchorings
//   With --tech deep (and no --hash) a siege table follows (docs/ADVANCED.md 11.3 row M6): per level and faction
//   pairing, the seat-games reaching 12 minutes in which the seat trained its siege unit, the siege units' share of
//   its army value (both Heliostat forms), shells and pods landed and the Heliostats' unfoldings; then the siege-use
//   gate of M7 (seat-games over 14 minutes in which the seat has seen 2 or more enemy towers: trained a siege unit,
//   and of those, it fired: shells or pods, or Heliostat beams) and a pinnacle table (M7: trained in seat-games
//   reaching 14 minutes, the pinnacles' share of army value at game end, powers cast, Shed Thorns' own casts, and the
//   games in which only one side trained a pinnacle with that side's wins)
//   --trace / --trace2  print each player's economy, structures and army every game minute / 20 s
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createGame, step } from '../src/sim/game.js';
import * as DATA from '../src/sim/data.js';
import { hashGame } from '../src/sim/game.js';
import { getMap, MAP_IDS, MAP_INFO, mapInfo } from '../src/sim/maps.js';

const args = isMainThread ? process.argv.slice(2) : workerData.args;
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const { FACTION_IDS, TYPES } = DATA;
/** the utility units (Deep Tier M5, docs/ADVANCED.md 4.1-4.3), for the utility table */
const UTIL = new Set(['f_outrig', 't_burr', 'l_carillon']);
/** the siege units (Deep Tier M6, 4.1-4.3), both Heliostat forms, for the siege table */
const SIEGE_T = new Set(['f_breaker', 't_sower', 'l_helio', 'l_helio_d']);
/** the pinnacles (Deep Tier M7, 3.11): unit types with a per-player limit */
const PINN = new Set(Object.values(TYPES).filter((T) => T.kind === 'unit' && T.limit).map((T) => T.id));
const verbose = args.includes('-v');
const hashMode = args.includes('--hash');
const tech = opt('tech', null);
if (tech !== null && !DATA.TECHS.includes(tech)) throw new Error(`--tech ${tech}: expected one of ${DATA.TECHS.join(', ')}`);
const trace = args.includes('--trace2') ? 2 : args.includes('--trace') ? 1 : 0;
const map = opt('map', 'duel');
const maxMin = Number(opt('max', 25));
const seeds = (() => {
  const s = opt('seeds', '1-4');
  if (s.includes('-')) { const [a, b] = s.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); }
  return s.split(',').map(Number);
})();
const teams = opt('teams', null)?.split(',').map(Number);
// tables a --set key may name by prefix (the rest of the key is a path inside it); anything else is a TYPES path
const SET_TABLES = ['ABILITIES', 'UPGRADES', 'ZONES'];
for (const kv of (opt('set', '') || '').split(',').filter(Boolean)) {
  const [k, v] = kv.split('=');
  const path = k.split('.');
  let o = TYPES;
  if (SET_TABLES.includes(path[0])) {
    o = DATA[path.shift()];
    if (!o) throw new Error(`--set ${k}: data.js has no table ${k.split('.')[0]} yet`);
  }
  while (path.length > 1) {
    const p = path.shift();
    o = Object.hasOwn(o, p) ? o[p] : null;
    if (!o || typeof o !== 'object') throw new Error(`--set ${k}: no such entry`);
  }
  // only an existing number may be changed, and only to an integer (the simulation is integer-only)
  if (!Object.hasOwn(o, path[0]) || typeof o[path[0]] !== 'number') throw new Error(`--set ${k}: no such number`);
  if (!/^-?\d+$/.test(v ?? '')) throw new Error(`--set ${kv}: the value must be an integer (simulation units)`);
  o[path[0]] = Number(v);
}

let matchups;
if (opt('all', null)) {
  const lvl = opt('all', 'normal');
  matchups = [];
  const first = opt('first', null); // only matchups whose first seat is this faction (to split work across processes)
  const vs = opt('vs', null);
  for (const a of FACTION_IDS) for (const b of FACTION_IDS) {
    if (first && a !== first) continue;
    if (a === b && args.includes('--mixed')) continue;
    matchups.push([`${a}:${lvl}`, `${b}:${vs || lvl}`]);
    if (vs) matchups.push([`${b}:${vs}`, `${a}:${lvl}`]);
  }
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
  const g = createGame({ seed, map: mapId, players, ...(tech ? { tech } : {}) });
  const t0 = performance.now();
  let minMs = 0, worstMin = 0, worstTick = 0;
  // Deep Tier: when each seat finished its tier-3 structure and each research (ticks); casts per spell; casters
  // (id -> { owner, start energy, first and last tick seen, energy last seen, casts }); units by type at 8, 12, 16 min
  // utility units (M5): trained, value sampled each minute from 6:00 (util and whole army), anchorings
  const deep = g.players.map(() => ({ t3: 0, res: {}, casts: {}, units: {}, util: { trained: 0, val: 0, army: 0, anchors: 0, siege: 0, sval: 0, lands: 0, unfolds: 0, fired: 0, tws: new Set(), pinn: 0, pval: 0, endArmy: 0, auto: 0 } }));
  const casters = new Map();
  while (!g.over && g.tick < maxTicks) {
    const ts = performance.now();
    step(g);
    if (tech === 'deep') {
      for (const ev of g.events) {
        if (ev.k === 'built' && ev.t === DATA.FACTIONS[g.players[ev.owner].faction].t3 && !deep[ev.owner].t3) deep[ev.owner].t3 = g.tick;
        else if (ev.k === 'research') deep[ev.owner].res[ev.up] ||= g.tick;
        else if (ev.k === 'trained' && UTIL.has(ev.t)) deep[ev.owner].util.trained++;
        else if (ev.k === 'trained' && SIEGE_T.has(ev.t)) deep[ev.owner].util.siege++;
        else if (ev.k === 'trained' && PINN.has(ev.t)) deep[ev.owner].util.pinn++;
        else if (ev.k === 'shot' && ev.owner >= 0 && (ev.fx === 'lob' || ev.fx === 'pod' || ev.fx === 'helio')) deep[ev.owner].util.fired++;
        else if (ev.k === 'land' && ev.owner >= 0) deep[ev.owner].util.lands++;
        else if (ev.k === 'mode' && ev.done && ev.t === 'l_helio_d') deep[ev.owner].util.unfolds++;
        else if (ev.k === 'mode' && ev.done && TYPES[ev.t].trainable === false) deep[ev.owner].util.anchors++;
        else if (ev.k === 'cast') {
          if (ev.auto) { deep[ev.owner].util.auto++; continue; } // Shed Thorns by itself: not a computer's cast
          const D = deep[ev.owner].casts;
          D[ev.ab] = (D[ev.ab] || 0) + 1;
          const c = casters.get(ev.id);
          if (c) c.casts++;
        }
      }
      if (g.tick % 20 === 0) {
        for (const e of g.ents) {
          if (e.dead || !TYPES[e.t].energy) continue;
          let c = casters.get(e.id);
          if (!c) { c = { owner: e.owner, t: e.t, start: e.en, born: g.tick, last: g.tick, en: e.en, casts: 0 }; casters.set(e.id, c); }
          c.last = g.tick; c.en = e.en;
        }
      }
      if (g.tick % 1200 === 0 && g.tick >= 6 * 1200) {
        for (const e of g.ents) {
          if (e.dead || e.owner < 0 || !e.orders || TYPES[e.t].tags.includes('worker')) continue;
          const v = TYPES[e.t].cost.ore + TYPES[e.t].cost.flux, U = deep[e.owner].util;
          U.army += v;
          if (SIEGE_T.has(e.t)) U.sval += v;
          else if (UTIL.has(e.t) || TYPES[e.t].trainable === false) U.val += v;
        }
      }
      if (g.tick % 1200 === 0) for (const p of g.players) if (p.ai && p.ai.mem && p.ai.mem.tws) for (const id of p.ai.mem.tws) deep[p.seat].util.tws.add(id);
      if (g.tick % 1200 === 0 && [8, 12, 16].includes(g.tick / 1200)) {
        for (const p of g.players) {
          const by = {};
          for (const e of g.ents) if (!e.dead && e.owner === p.seat && e.orders && !TYPES[e.t].tags.includes('worker')) by[e.t] = (by[e.t] || 0) + 1;
          deep[p.seat].units[g.tick / 1200] = by;
        }
      }
    }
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
  if (tech === 'deep') {
    // pinnacles at game end (M7): their value against the seat's whole army value; seen towers as a count
    for (const e of g.ents) {
      if (e.dead || e.owner < 0 || !e.orders || TYPES[e.t].tags.includes('worker')) continue;
      const v = TYPES[e.t].cost.ore + TYPES[e.t].cost.flux, U = deep[e.owner].util;
      U.endArmy += v;
      if (PINN.has(e.t)) U.pval += v;
    }
    for (const d of deep) d.util.tws = d.util.tws.size;
  }
  // per seat: casters trained, casts its casters could afford, the spells cast, and per spell whether a caster of it
  // lived 2 minutes
  for (const d of deep) { d.trained = 0; d.afford = 0; d.lived = {}; }
  for (const c of casters.values()) {
    const d = deep[c.owner];
    d.trained++;
    const earned = c.en - c.start + 75 * c.casts;
    d.afford += 1 + Math.floor(Math.max(0, earned) / 75);
    if (c.last - c.born >= 2 * 1200) for (const ab of TYPES[c.t].abilities) if (DATA.ABILITIES[ab].kind === 'point') d.lived[ab] = true;
  }
  return { g, ms, winner: g.over ? g.winner : -2, ticks: g.tick, army, worstMin, worstTick, deep };
}

const fmt = (t) => `${Math.floor(t / 1200)}:${String(Math.floor((t % 1200) / 20)).padStart(2, '0')}`;

const mapsOpt = opt('maps', null);
const maps = !mapsOpt ? [map] : mapsOpt === 'two' ? MAP_IDS.filter((id) => MAP_INFO[id].players === 2) : mapsOpt.split(',');

/** one game as plain data (also what a worker thread sends back) */
function playOne(mi, seed, mp = map) {
  const mu = matchups[mi];
  const r = runMatch(seed, mp, mu, maxMin * 1200, teams);
  const wseats = r.winner >= 0 ? r.g.players.filter((p) => p.team === r.winner).map((p) => p.seat) : [];
  const who = wseats.length ? wseats.map((s) => mu[s]).join('+') : r.winner === -2 ? 'timeout' : 'draw';
  const head = `${maps.length > 1 ? mp + ' ' : ''}${mu.join(' vs ')} seed ${seed}: `;
  const lines = [hashMode
    ? `${head}hash ${hashGame(r.g).toString(16).padStart(8, '0')} winner ${who} ticks ${r.ticks}`
    : `${head}${who} at ${fmt(r.ticks)} (${Math.round(r.ms)} ms; ms per tick: average ${(r.ms / r.ticks).toFixed(2)}, worst minute ${r.worstMin.toFixed(2)}, worst tick ${r.worstTick.toFixed(0)})`];
  if (verbose) {
    for (const p of r.g.players) {
      const s = p.stats;
      lines.push(`   ${p.name.padEnd(14)} alive=${p.alive ? 1 : 0} sup=${p.supply}/${p.supplyCap} built=${s.unitsBuilt} lost=${s.unitsLost} bld=${s.structuresBuilt} bldLost=${s.structuresLost} kills=${s.kills} ore=${s.ore} flux=${s.flux} up=w${p.up.w}a${p.up.a} army=${r.army[p.seat].units} (${r.army[p.seat].sup} supply) workers=${r.army[p.seat].workers}`);
      if (tech === 'deep') {
        const d = r.deep[p.seat];
        lines.push(`   ${''.padEnd(14)} tier3=${d.t3 ? fmt(d.t3) : '-'} research ${Object.entries(d.res).map(([k, t]) => `${k}@${fmt(t)}`).join(' ') || '-'}`);
        const nc = Object.values(d.casts).reduce((a, b) => a + b, 0);
        lines.push(`   ${''.padEnd(14)} casters=${d.trained} casts=${nc}${nc ? ` (${Object.entries(d.casts).map(([k, n]) => `${k} ${n}`).join(', ')})` : ''} affordable=${d.afford}`);
        for (const [min, by] of Object.entries(d.units)) lines.push(`   ${''.padEnd(14)} ${min} min: ${Object.entries(by).map(([k, n]) => `${k.slice(2)} ${n}`).join(' ')}`);
      }
    }
  }
  // tier-3 adoption (Deep Tier): per computer seat of Normal or Hard
  const adopt = tech === 'deep' ? r.g.players.filter((p) => p.ai && p.ai.level !== 'easy').map((p) => {
    const d = r.deep[p.seat];
    const foe = r.g.players.find((q) => q.team !== p.team);
    return { level: p.ai.level, t3: d.t3 > 0, w3a3: !!(d.res.w3 || d.res.a3), trained: d.trained, afford: d.afford, casts: d.casts, lived: d.lived,
      fac: p.faction, foe: foe ? foe.faction : '', util: d.util, seat: p.seat };
  }) : [];
  return { mi, seed, mp, wseats, lines, ms: r.ms, ticks: r.ticks, worstMin: r.worstMin, adopt };
}

if (!isMainThread) {
  parentPort.on('message', (t) => parentPort.postMessage(playOne(t.mi, t.seed, t.mp)));
} else if (process.argv[1] && process.argv[1].endsWith('aimatch.mjs')) {
  const jobs = Math.max(1, Number(opt('jobs', 1)) | 0);
  const tasks = [];
  for (const mp of maps) for (let mi = 0; mi < matchups.length; mi++) for (const seed of seeds) tasks.push({ mi, seed, mp });
  const results = [];
  // --hash: the lines are printed sorted once every game is done (worker threads finish in any order)
  const show = (r) => { results.push(r); if (!hashMode) for (const l of r.lines) console.log(l); };
  if (jobs === 1 || tasks.length <= 1) for (const t of tasks) show(playOne(t.mi, t.seed, t.mp));
  else {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(jobs, tasks.length) }, () => new Promise((resolve, reject) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { args } });
      const feed = () => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate().then(resolve); };
      w.on('message', (r) => { show(r); feed(); });
      w.on('error', reject);
      feed();
    })));
  }
  if (hashMode) for (const l of results.flatMap((r) => r.lines).sort()) console.log(l);
  const tally = [];
  let totalMs = 0, totalTicks = 0, worst = 0;
  for (let mi = 0; mi < matchups.length; mi++) {
    const mu = matchups[mi];
    const wins = new Array(mu.length).fill(0);
    let draws = 0, len = 0, n = 0;
    for (const r of results) {
      if (r.mi !== mi) continue;
      n++; totalMs += r.ms; totalTicks += r.ticks; len += r.ticks; worst = Math.max(worst, r.worstMin);
      for (const s of r.wseats) wins[s]++;
      if (!r.wseats.length) draws++;
    }
    tally.push(`${mu.join(' vs ').padEnd(34)} ${wins.join('-')}${draws ? ` (${draws} none)` : ''}  avg ${fmt(Math.round(len / Math.max(1, n)))}`);
  }
  console.log('\n' + tally.join('\n'));
  const vs = opt('vs', null), lvl = opt('all', null);
  if (vs && lvl && vs !== lvl) {
    // level L against level V: overall and per pairing (L's faction, V's faction), both seat orders together
    const pair = {};
    let w = 0, l = 0, d = 0;
    for (const r of results) {
      const mu = matchups[r.mi];
      const ls = mu[0].endsWith(`:${lvl}`) ? 0 : 1;
      const k = `${mu[ls].split(':')[0]} ${lvl} vs ${mu[1 - ls].split(':')[0]} ${vs}`;
      const P = (pair[k] ||= [0, 0, 0]);
      if (r.wseats.includes(ls)) { P[0]++; w++; } else if (r.wseats.length) { P[1]++; l++; } else { P[2]++; d++; }
    }
    console.log(`\n${lvl} against ${vs}, per pairing (wins-losses, timeouts):`);
    for (const k of Object.keys(pair)) console.log(`  ${k.padEnd(28)} ${pair[k][0]}-${pair[k][1]}${pair[k][2] ? ` (${pair[k][2]})` : ''}`);
    const byF = {};
    for (const k of Object.keys(pair)) { const f = k.split(' ')[0]; const B = (byF[f] ||= [0, 0, 0]); for (let i = 0; i < 3; i++) B[i] += pair[k][i]; }
    for (const f of Object.keys(byF)) console.log(`  ${(f + ' ' + lvl + ' (all)').padEnd(28)} ${byF[f][0]}-${byF[f][1]}${byF[f][2] ? ` (${byF[f][2]})` : ''}`);
    console.log(`  total: ${lvl} ${w}, ${vs} ${l}, none ${d} (${Math.round((w * 100) / Math.max(1, w + l + d))} % for ${lvl})`);
  }
  if (lvl && (!vs || vs === lvl) && (maps.length > 1 || args.includes('--mixed'))) {
    // faction pairings per map, both seat orders together: X's wins-Y's wins (timeouts), X's share (a timeout counts
    // half), then X's record in seat 0 / in seat 1
    const pairs = [];
    for (let i = 0; i < FACTION_IDS.length; i++) for (let j = i + 1; j < FACTION_IDS.length; j++) pairs.push([FACTION_IDS[i], FACTION_IDS[j]]);
    const cell = (rs, x, y) => {
      const c = [0, 0, 0], s0 = [0, 0], s1 = [0, 0];
      for (const r of rs) {
        const [a, b] = matchups[r.mi].map((m) => m.split(':')[0]);
        const xs = a === x && b === y ? 0 : a === y && b === x ? 1 : -1;
        if (xs < 0) continue;
        const S = xs ? s1 : s0;
        if (r.wseats.includes(xs)) { c[0]++; S[0]++; } else if (r.wseats.length) { c[1]++; S[1]++; } else c[2]++;
      }
      const n = c[0] + c[1] + c[2];
      return `${c[0]}-${c[1]}${c[2] ? ` (${c[2]})` : ''} ${Math.round(((c[0] + c[2] / 2) * 100) / Math.max(1, n))}% [${s0.join('-')} / ${s1.join('-')}]`;
    };
    console.log(`\nper faction pairing (first faction's wins-losses (timeouts), share; its record in seat 0 / seat 1):`);
    console.log('map'.padEnd(10) + pairs.map(([x, y]) => `${x} vs ${y}`.padEnd(30)).join(''));
    for (const mp of [...maps, 'all']) {
      const rs = mp === 'all' ? results : results.filter((r) => r.mp === mp);
      console.log(mp.padEnd(10) + pairs.map(([x, y]) => cell(rs, x, y).padEnd(30)).join(''));
    }
  }
  if (tech === 'deep' && !hashMode) {
    // tier-3 adoption per map size (docs/ADVANCED.md 11.2): Normal and Hard seats in games longer than 12 / 14 minutes
    // mapInfo: the campaign-only maps too (crown)
    const size = (mp) => { const n = Math.max(mapInfo(mp).w, mapInfo(mp).h); return n <= 64 ? '64x64' : n <= 96 ? '96x96' : '128x128+'; };
    console.log('\ntier-3 adoption (Normal and Hard seats; tier 3 = tier-3 structure finished, W/A III = Weapons III or Armor III done):');
    for (const lvl of ['normal', 'hard']) {
      for (const min of [12, 14]) {
        const by = {};
        for (const r of results) {
          if (r.ticks <= min * 1200) continue;
          for (const a of r.adopt) {
            if (a.level !== lvl) continue;
            for (const k of [size(r.mp), 'all']) { const B = (by[k] ||= [0, 0, 0]); B[0]++; if (a.t3) B[1]++; if (a.w3a3) B[2]++; }
          }
        }
        const keys = Object.keys(by);
        if (!keys.length) continue;
        const pct = (x, n) => `${Math.round((x * 100) / Math.max(1, n))} %`;
        console.log(`  ${lvl}, games over ${min} min: ` + keys.map((k) => `${k} ${by[k][0]} seats, tier 3 ${by[k][1]} (${pct(by[k][1], by[k][0])}), W/A III ${by[k][2]} (${pct(by[k][2], by[k][0])})`).join('; '));
      }
    }
  }
  if (tech === 'deep' && !hashMode) {
    // casters (docs/ADVANCED.md 11.3 row M4)
    console.log('\ncasters (Normal and Hard seats):');
    for (const lvl of ['normal', 'hard']) {
      let n10 = 0, tr = 0, casts = 0, afford = 0;
      const spell = {};
      for (const r of results) {
        for (const a of r.adopt) {
          if (a.level !== lvl) continue;
          if (r.ticks >= 10 * 1200) { n10++; if (a.trained) tr++; }
          afford += a.afford;
          for (const n of Object.values(a.casts)) casts += n;
          for (const ab of Object.keys(a.lived)) { const S = (spell[ab] ||= [0, 0]); S[1]++; if (a.casts[ab]) S[0]++; }
        }
      }
      if (!n10 && !afford) continue;
      const pct = (x, n) => `${Math.round((x * 100) / Math.max(1, n))} %`;
      console.log(`  ${lvl}: caster trained in ${tr} of ${n10} seat-games reaching 10 min (${pct(tr, n10)}); casts ${casts} of ${afford} affordable (${pct(casts, afford)}); per spell, games cast where its caster lived 2 min: ${Object.entries(spell).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(', ') || '-'}`);
    }
  }
  if (tech === 'deep' && !hashMode) {
    // utility units (docs/ADVANCED.md 11.3 row M5): per level and pairing, the seat-games reaching 10 minutes in
    // which the seat trained its utility unit, and the utility units' share of its army value (minute samples
    // from 6:00, both forms); the Jackrig's anchorings
    console.log('\nutility units (Normal and Hard seats; trained in seat-games reaching 10 min; share of army value from 6:00):');
    const pct = (x, n) => `${Math.round((x * 100) / Math.max(1, n))} %`;
    for (const lvl of ['normal', 'hard']) {
      const by = {};
      for (const r of results) for (const a of r.adopt) {
        if (a.level !== lvl || !a.foe) continue;
        const B = (by[`${a.fac} vs ${a.foe}`] ||= { n10: 0, tr: 0, val: 0, army: 0, anchors: 0 });
        if (r.ticks >= 10 * 1200) { B.n10++; if (a.util.trained) B.tr++; }
        B.val += a.util.val; B.army += a.util.army; B.anchors += a.util.anchors;
      }
      const keys = Object.keys(by).sort();
      if (!keys.length) continue;
      console.log(`  ${lvl}: ` + keys.map((k) => `${k} trained ${by[k].tr}/${by[k].n10} (${pct(by[k].tr, by[k].n10)}), value ${pct(by[k].val, by[k].army)}${k.startsWith('forge') ? `, anchorings ${by[k].anchors}` : ''}`).join('; '));
    }
  }
  if (tech === 'deep' && !hashMode) {
    // siege units (docs/ADVANCED.md 11.3 row M6): per level and pairing, the seat-games reaching 12 minutes in which
    // the seat trained a siege unit, their share of its army value (minute samples from 6:00), shells and pods
    // landed, Heliostat unfoldings
    console.log('\nsiege units (Normal and Hard seats; trained in seat-games reaching 12 min; share of army value from 6:00):');
    const pct = (x, n) => `${Math.round((x * 100) / Math.max(1, n))} %`;
    for (const lvl of ['normal', 'hard']) {
      const by = {};
      for (const r of results) for (const a of r.adopt) {
        if (a.level !== lvl || !a.foe) continue;
        const B = (by[`${a.fac} vs ${a.foe}`] ||= { n12: 0, tr: 0, val: 0, army: 0, lands: 0, unfolds: 0 });
        if (r.ticks >= 12 * 1200) { B.n12++; if (a.util.siege) B.tr++; }
        B.val += a.util.sval; B.army += a.util.army; B.lands += a.util.lands; B.unfolds += a.util.unfolds;
      }
      const keys = Object.keys(by).sort();
      if (!keys.length) continue;
      console.log(`  ${lvl}: ` + keys.map((k) => `${k} trained ${by[k].tr}/${by[k].n12} (${pct(by[k].tr, by[k].n12)}), value ${pct(by[k].val, by[k].army)}, ${k.startsWith('lumen') ? `unfoldings ${by[k].unfolds}` : `landed ${by[k].lands}`}`).join('; '));
    }
  }
  if (tech === 'deep' && !hashMode) {
    const pct = (x, n) => `${Math.round((x * 100) / Math.max(1, n))} %`;
    // the siege-use gate (BACKLOG, M6 review; ADVANCED 11.3 row M7): seat-games over 14 minutes in which the seat had
    // seen 2 or more enemy towers: trained a siege unit, and of those, a siege unit fired
    console.log('\nsiege use (seat-games over 14 min that saw 2+ enemy towers: trained a siege unit; of those, it fired):');
    for (const lvl of ['normal', 'hard']) {
      const by = {};
      for (const r of results) for (const a of r.adopt) {
        if (a.level !== lvl || r.ticks < 14 * 1200 || a.util.tws < 2) continue;
        const B = (by[a.fac] ||= { n: 0, tr: 0, fired: 0 });
        B.n++; if (a.util.siege) { B.tr++; if (a.util.fired) B.fired++; }
      }
      const keys = Object.keys(by).sort();
      if (keys.length) console.log(`  ${lvl}: ` + keys.map((k) => `${k} trained ${by[k].tr}/${by[k].n} (${pct(by[k].tr, by[k].n)}), fired ${by[k].fired}/${by[k].tr} (${pct(by[k].fired, by[k].tr)})`).join('; '));
    }
    // pinnacles (M7): trained in seat-games reaching 14 min; their share of army value at game end (over every seat
    // and over the seats with one alive at the end); the pinnacle powers cast by the computer (Shed Thorns' own
    // trigger apart); games in which only one side trained a pinnacle and who won them
    console.log('\npinnacles (Normal and Hard seats; trained in seat-games reaching 14 min; share of army value at game end; powers cast):');
    for (const lvl of ['normal', 'hard']) {
      const by = {};
      for (const r of results) for (const a of r.adopt) {
        if (a.level !== lvl) continue;
        const B = (by[a.fac] ||= { n14: 0, tr: 0, sh: 0, nsh: 0, shp: 0, np: 0, casts: 0, games: 0, auto: 0 });
        if (r.ticks >= 14 * 1200) { B.n14++; if (a.util.pinn) B.tr++; }
        if (a.util.endArmy) { B.sh += a.util.pval / a.util.endArmy; B.nsh++; if (a.util.pval) { B.shp += a.util.pval / a.util.endArmy; B.np++; } }
        const pw = (a.casts.broadside || 0) + (a.casts.shed || 0) + (a.casts.flare || 0);
        B.casts += pw; if (pw) B.games++; B.auto += a.util.auto;
      }
      const keys = Object.keys(by).sort();
      if (keys.length) console.log(`  ${lvl}: ` + keys.map((k) => { const B = by[k]; return `${k} trained ${B.tr}/${B.n14} (${pct(B.tr, B.n14)}), share ${Math.round((B.sh * 100) / Math.max(1, B.nsh))} % (over the ${B.np} seats with one alive at the end: ${Math.round((B.shp * 100) / Math.max(1, B.np))} %), powers ${B.casts} in ${B.games} games${k === 'thorn' ? `, Shed Thorns by itself ${B.auto}` : ''}`; }).join('; '));
    }
    let one = 0, won = 0;
    for (const r of results) {
      if (r.adopt.length !== 2) continue;
      const [a, b] = r.adopt;
      if (!!a.util.pinn === !!b.util.pinn) continue;
      one++;
      if (r.wseats.includes((a.util.pinn ? a : b).seat)) won++;
    }
    console.log(`  only one side trained a pinnacle: ${one} games, that side won ${won} (${pct(won, one)})`);
  }
  if (!hashMode) console.log(`\n${Math.round(totalMs)} ms total, ${Math.round((totalTicks / Math.max(1, totalMs)) * 1000 / 20)}x real time, worst minute ${worst.toFixed(2)} ms per tick`);
}
