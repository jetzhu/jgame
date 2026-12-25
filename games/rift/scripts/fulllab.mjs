// The Full labs (docs/AUTOMATION.md 8.5, phase A4): the three strength gates of Base Autonomy level Full.
//   node scripts/fulllab.mjs cap   [--maps two|duel,crossing,...] [--seeds 1-2] [--tech classic|deep] [--fac forge,thorn,lumen] [-v]
//   node scripts/fulllab.mjs fair  [same options]
//   node scripts/fulllab.mjs abuse [--maps two] [--seeds 1-2] [--foe hard|normal] [--given] [--scouted] [--tech ...] [-v]
//   node scripts/fulllab.mjs never [--maps two] [--seeds 1-2] [--tech ...]   (all with [--jobs 2])
// 'two' is the six 2-player maps; 6 maps x 3 factions x 2 seeds = 36 runs per mode.
// cap: seat 0 (a human seat that gives no orders) turns Full on at its main base at 0:00 (one base's income, nothing
//   added) against an idle seat 1; the run passes when the base's army reaches its 40-supply cap (within 3 supply: a
//   Walker does not fit the last 2) by 12:00. Gate: at least 80 % of runs.
// fair: the same Full base against a one-base Normal computer on the same map and seed (Normal's rules with maxHubs 1,
//   no expansion, no attack, maxProd 3, tier 2, one base's 22 workers and 2 extractors, 2 towers: what Full may build;
//   capped at 40 army supply by cancelling, with a full refund, any army item that would pass it), each alone against
//   an idle seat. Both are measured at 12:00: army value (ore + flux of the living armed units, and
//   of the research done or under way, which is army strength too) per ore and flux spent (collected plus the start money, less the bank). Gate: Full at 70-100 % of Normal.
// abuse: the upper bound (no free player). Seat 0 takes 3 bases (its main base and the two nearest expansions, each
//   built by one worker as soon as the bank holds a main building's price) and turns Full with Attack waves on at
//   each, doing nothing else; seat 1 is a --foe computer. With --given both expansions stand finished at 0:00 for
//   free (the generous form); with --scouted the enemy main building counts as seen from 3:00 (as if scouted once), so
//   the waves have a target. Gate: seat 0 loses (or has not won by 25:00) in at least 80 %
//   of games against Hard and 60 % against Normal.
// never: every Full base of the cap and abuse runs is watched for a main building, a second lab or tech producer, a
//   second tier-3 structure (any in Classic; Deep Tier M6 allows one) or a capital unit placed or trained by a
//   governor (gate: none in 48 games); also counts err
//   events of seat 0 and governor errors (both 0).
// --jobs N runs N child processes (at most 2 on the shared host).
import { fileURLToPath } from 'node:url';
import { fork } from 'node:child_process';
import { createGame, step, applyCommand, _test, TYPES, FACTIONS } from '../src/sim/game.js';
import { techType, GOV } from '../src/sim/gov.js';
import { FACTION_IDS, START_ORE, UPGRADES } from '../src/sim/data.js';
import { MAP_IDS, MAP_INFO } from '../src/sim/maps.js';
import { sec } from '../src/sim/math.js';

const MIN = 1200;
const armed = (e) => e.orders && TYPES[e.t].weapon && !TYPES[e.t].tags.includes('worker') && TYPES[e.t].kind === 'unit';
const valueOf = (t) => TYPES[t].cost.ore + TYPES[t].cost.flux;

/** watches a game for what Full must never do (gate "never"); returns { bad: [], errs, govErr } */
function watcher(g, seat) {
  const W = { bad: [], errs: 0, govErr: 0 };
  W.tick = () => {
    for (const e of g.events) {
      if (e.k === 'err' && e.owner === seat) W.errs++;
      if (e.k === 'gov' && e.m === 'error') W.govErr++;
    }
    if (g.tick % 20) return;
    const have = {};
    for (const e of g.ents) {
      if (e.dead || e.owner !== seat) continue;
      const T = TYPES[e.t];
      if (T.kind === 'building') {
        have[e.t] = (have[e.t] || 0) + 1;
        if (typeof e.gov === 'number' && e.gov && !e.seen0) {
          e.seen0 = 1;
          if (T.tags.includes('hub')) W.bad.push(`${g.tick}: main building ${e.t}`);
          // (Deep Tier M6: a Full base may build the seat's tier-3 structure, once; never in Classic)
          if (T.deep >= 3 && (g.tech !== 'deep' || e.t !== FACTIONS[T.faction].t3)) W.bad.push(`${g.tick}: tier-3 structure ${e.t}`);
        }
      } else if (typeof e.gov === 'number' && e.gov && (T.capital || T.limit || (T.deep >= 3 && g.tech !== 'deep')) && !e.seen0) { e.seen0 = 1; W.bad.push(`${g.tick}: capital unit ${e.t}`); }
    }
    const fac = g.players[seat].faction;
    for (const t in have) if (have[t] > 1 && (techType(fac, t) || t === FACTIONS[fac].t3) && !W.dup) { W.dup = 1; W.bad.push(`${g.tick}: ${have[t]} x ${t}`); }
  };
  return W;
}

function sandbox(map, fac, seed, tech) {
  const g = createGame({ seed, map, tech, players: [{ name: 'P0', faction: fac }, { name: 'P1', faction: FACTION_IDS[(FACTION_IDS.indexOf(fac) + 1) % 3] }] });
  g.rethrow = true;
  return g;
}
const hubOf = (g, seat) => g.ents.find((e) => !e.dead && e.owner === seat && TYPES[e.t].tags.includes('hub'));
/** the army's supply and value: the living armed units' cost, plus the research done or under way (it is army strength) */
function armyOf(g, seat) {
  let sup = 0, val = 0;
  for (const e of g.ents) {
    if (e.dead || e.owner !== seat) continue;
    if (armed(e)) { sup += TYPES[e.t].supply; val += valueOf(e.t); }
    if (e.res && UPGRADES[e.res.up]) val += UPGRADES[e.res.up].cost.ore + UPGRADES[e.res.up].cost.flux;
  }
  const pl = g.players[seat];
  for (const [id, U] of Object.entries(UPGRADES)) if ((pl.up[U.key] || 0) >= U.level && id) val += U.cost.ore + U.cost.flux;
  return { sup, val };
}
const spentOf = (g, seat) => { const p = g.players[seat]; return p.stats.ore + p.stats.flux + START_ORE - p.ore - p.flux; };

/** cap and fair (Full side): -> { capAt (tick or -1), ratio, sup, val, spent, W } */
export function fullRun({ map, fac, seed, tech, at12 = false }) {
  const g = sandbox(map, fac, seed, tech);
  const h = hubOf(g, 0);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 3 });
  const W = watcher(g, 0);
  let capAt = -1;
  while (g.tick < 12 * MIN) {
    step(g); W.tick();
    if (g.tick % 20) continue;
    if (capAt < 0 && armyOf(g, 0).sup >= GOV.army - 3) { capAt = g.tick; if (!at12) break; }
  }
  const at = { ...armyOf(g, 0), spent: spentOf(g, 0), tick: g.tick };
  return { capAt, ratio: Math.round((at.val * 1000) / Math.max(1, at.spent)), ...at, W: { bad: W.bad, errs: W.errs, govErr: W.govErr } };
}

/** fair (Normal side): a one-base Normal computer capped like Full */
export function normalRun({ map, fac, seed, tech }) {
  const g = createGame({ seed, map, tech, players: [{ name: 'P0', faction: fac, ai: 'normal' }, { name: 'P1', faction: FACTION_IDS[(FACTION_IDS.indexOf(fac) + 1) % 3] }] });
  const lv = g.players[0].ai.lv;
  Object.assign(lv, { maxHubs: 1, expandAt: -1, first: 1000000, need: 1000000, maxProd: 3, prodPerHub: 3, tier: 2, rebuildHub: false, maxWorkers: GOV.oreMax + 2 * GOV.perExt, maxExt: 2, towers: GOV.towers });
  const cap = () => {
    // the 40-supply cap of the lab: an army item that would pass it is cancelled at once (full refund), like a Full
    // base that stops training at its cap
    let sup = armyOf(g, 0).sup;
    for (const e of g.ents) {
      if (e.dead || e.owner !== 0 || !e.queue || !e.queue.length) continue;
      for (let i = 0; i < e.queue.length; i++) {
        const T = TYPES[e.queue[i]];
        if (!T || !T.weapon || T.tags.includes('worker')) continue;
        if (sup + T.supply > GOV.army) { for (let k = e.queue.length; k > i; k--) applyCommand(g, 0, { t: 'cancel', id: e.id }); break; } // cancel drops the last item
        sup += T.supply;
      }
    }
  };
  let capAt = -1;
  while (g.tick < 12 * MIN) {
    step(g);
    if (g.tick % 10) continue;
    cap();
    if (capAt < 0 && armyOf(g, 0).sup >= GOV.army - 3) capAt = g.tick;
  }
  const at = { ...armyOf(g, 0), spent: spentOf(g, 0), tick: g.tick };
  return { capAt, ratio: Math.round((at.val * 1000) / Math.max(1, at.spent)), ...at };
}

/** abuse: 3 bases on Full + Attack waves, nothing else, against a computer -> { lost, won, tick, waves, W } */
export function abuseRun({ map, fac, seed, tech, foe, given = false, scouted = false }) {
  const g = createGame({ seed, map, tech, players: [{ name: 'P0', faction: fac }, { name: 'P1', faction: FACTION_IDS[(FACTION_IDS.indexOf(fac) + seed) % 3], ai: foe }] });
  g.rethrow = true;
  const pl = g.players[0];
  const s = g.map.starts[0];
  const exp = g.map.bases.filter((b) => !g.map.starts.some((t) => t.x === b.x && t.y === b.y))
    .sort((a, b) => ((a.x - s.x) ** 2 + (a.y - s.y) ** 2) - ((b.x - s.x) ** 2 + (b.y - s.y) ** 2)).slice(0, 2);
  const W = watcher(g, 0);
  const F = FACTIONS[fac];
  const on = new Set();
  let next = 0, waves = 0, sent = 0;
  const main = hubOf(g, 0);
  if (given) {
    // the generous form: both expansions stand finished at 0:00, free (an upper bound must hold even then)
    for (const B of exp) _test.spawnBuilding(g, F.hub, 0, B.x - 2, B.y - 2, true);
    _test.recount(g);
    next = exp.length;
  }
  applyCommand(g, 0, { t: 'auto', ids: [main.id], lv: 3 });
  applyCommand(g, 0, { t: 'auto', ids: [main.id], surplus: 2 });
  on.add(main.id);
  while (!g.over && g.tick < 25 * MIN) {
    if (scouted && g.tick === 3 * MIN && pl.seen) {
      // as if a scout had seen the enemy's main building at 3:00 (the waves then have a target)
      for (const e of g.ents) if (!e.dead && e.owner === 1 && TYPES[e.t].tags.includes('hub')) pl.seen.bld[e.id] = { id: e.id, t: e.t, x: e.x, y: e.y, owner: 1 };
    }
    step(g); W.tick();
    for (const e of g.events) if (e.k === 'gov' && e.owner === 0 && e.m === 'wave') waves++;
    if (g.tick % 20) continue;
    // a new main building when the bank holds its price (the bank less every base's funds: the free money)
    if (next < exp.length && sent <= g.tick) {
      let held = 0;
      for (const id of pl.govs || []) { const b = g.byId.get(id); if (b && b.gov) held += b.gov.ore; }
      if (pl.ore - held >= TYPES[F.hub].cost.ore) {
        const w = g.ents.find((e) => !e.dead && e.owner === 0 && e.orders && TYPES[e.t].tags.includes('worker') && !e.inside);
        const B = exp[next];
        if (w) { applyCommand(g, 0, { t: 'build', ids: [w.id], type: F.hub, tx: B.x - 2, ty: B.y - 2 }); sent = g.tick + sec(20); }
      }
    }
    for (const e of g.ents) {
      if (e.dead || e.owner !== 0 || !TYPES[e.t].tags.includes('hub') || !e.done || on.has(e.id)) continue;
      on.add(e.id); if (!given) next++;
      applyCommand(g, 0, { t: 'auto', ids: [e.id], lv: 3 });
      applyCommand(g, 0, { t: 'auto', ids: [e.id], surplus: 2 });
    }
  }
  return { lost: g.over && g.winner !== pl.team, won: g.over && g.winner === pl.team, tick: g.tick, hubs: on.size, waves, W: { bad: W.bad, errs: W.errs, govErr: W.govErr } };
}

function range(s) { const [a, b] = s.split('-').map(Number); const out = []; for (let i = a; i <= (b || a); i++) out.push(i); return out; }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--child') {
    process.on('message', (job) => {
      const fn = { full: fullRun, normal: normalRun, abuse: abuseRun }[job.kind];
      process.send({ id: job.id, r: fn(job) });
    });
  } else {
    const mode = args[0] || 'cap';
    const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 && i + 1 < args.length ? args[i + 1] : d; };
    const verbose = args.includes('-v');
    const tech = opt('tech', 'classic');
    const facs = opt('fac', FACTION_IDS.join(',')).split(',');
    const mapsOpt = opt('maps', 'two');
    const maps = mapsOpt === 'two' ? MAP_IDS.filter((id) => MAP_INFO[id].players === 2) : mapsOpt.split(',');
    const seeds = range(opt('seeds', mode === 'abuse' ? '1-2' : '1-2'));
    const foe = opt('foe', 'hard');
    const jobs = Math.min(2, Math.max(1, Number(opt('jobs', 1))));
    const list = [];
    for (const map of maps) for (const fac of facs) for (const seed of seeds) {
      if (mode === 'cap' || mode === 'never') list.push({ kind: 'full', map, fac, seed, tech });
      if (mode === 'fair') { list.push({ kind: 'full', map, fac, seed, tech, at12: true }); list.push({ kind: 'normal', map, fac, seed, tech }); }
      if (mode === 'abuse' || mode === 'never') list.push({ kind: 'abuse', map, fac, seed, tech, foe, given: args.includes('--given'), scouted: args.includes('--scouted') });
    }
    list.forEach((j, i) => { j.id = i; });
    const res = new Array(list.length);
    const t0 = Date.now();
    await new Promise((done) => {
      let nextJob = 0, left = list.length;
      const kids = [];
      for (let k = 0; k < jobs; k++) {
        const c = fork(fileURLToPath(import.meta.url), ['--child']);
        kids.push(c);
        const feed = () => { if (nextJob < list.length) c.send(list[nextJob++]); };
        c.on('message', (m) => { res[m.id] = m.r; left--; if (!left) { for (const x of kids) x.kill(); done(); } else feed(); });
        feed();
      }
    });
    const pct = (a, b) => (b ? Math.round((a * 100) / b) : 0);
    const bad = [], errs = { errs: 0, govErr: 0 };
    const note = (r, j) => { if (!r.W) return; for (const x of r.W.bad) bad.push(`${j.map} ${j.fac} ${j.seed}: ${x}`); errs.errs += r.W.errs; errs.govErr += r.W.govErr; };
    list.forEach((j, i) => note(res[i], j));
    if (mode === 'cap' || mode === 'never') {
      const full = list.map((j, i) => [j, res[i]]).filter(([j]) => j.kind === 'full');
      const ok = full.filter(([, r]) => r.capAt >= 0);
      for (const fac of facs) {
        const f = full.filter(([j]) => j.fac === fac);
        const o = f.filter(([, r]) => r.capAt >= 0);
        const mean = o.length ? Math.round(o.reduce((s, [, r]) => s + r.capAt, 0) / o.length / 120) / 10 : 0;
        console.log(`cap ${fac}: ${o.length}/${f.length} by 12:00, mean ${mean} min`);
      }
      if (verbose) for (const [j, r] of full) console.log(`  ${j.map} ${j.fac} ${j.seed}: ${r.capAt >= 0 ? (r.capAt / MIN).toFixed(1) + ' min' : `not reached (${r.sup} supply)`}`);
      console.log(`cap total: ${ok.length}/${full.length} = ${pct(ok.length, full.length)} % (gate 80 %)`);
    }
    if (mode === 'fair') {
      const rows = [];
      for (const fac of facs) {
        let fs = 0, ns = 0, n = 0;
        for (let i = 0; i < list.length; i += 2) {
          if (list[i].fac !== fac) continue;
          fs += res[i].ratio; ns += res[i + 1].ratio; n++;
          if (verbose) console.log(`  ${list[i].map} ${fac} ${list[i].seed}: Full ${res[i].ratio / 10} % at ${(res[i].tick / MIN).toFixed(1)} min (${res[i].sup} supply), Normal ${res[i + 1].ratio / 10} % at ${(res[i + 1].tick / MIN).toFixed(1)} min (${res[i + 1].sup})`);
        }
        rows.push([fac, fs, ns]);
        console.log(`fair ${fac}: Full ${Math.round(fs / n) / 10} %, Normal ${Math.round(ns / n) / 10} % of spending in the army -> ${pct(fs, ns)} % (gate 70-100 %)`);
      }
      const F = rows.reduce((s, r) => s + r[1], 0), N = rows.reduce((s, r) => s + r[2], 0);
      console.log(`fair total: ${pct(F, N)} % (gate 70-100 %)`);
    }
    if (mode === 'abuse' || mode === 'never') {
      const ab = list.map((j, i) => [j, res[i]]).filter(([j]) => j.kind === 'abuse');
      const lost = ab.filter(([, r]) => !r.won);
      for (const fac of facs) { const f = ab.filter(([j]) => j.fac === fac); console.log(`abuse ${fac} vs ${foe}: not won ${f.filter(([, r]) => !r.won).length}/${f.length}, lost ${f.filter(([, r]) => r.lost).length}`); }
      if (verbose) for (const [j, r] of ab) console.log(`  ${j.map} ${j.fac} ${j.seed}: ${r.won ? 'WON' : r.lost ? 'lost' : 'open'} at ${(r.tick / MIN).toFixed(1)} min, ${r.hubs} bases, ${r.waves} waves`);
      console.log(`abuse total vs ${foe}: seat 0 did not win ${lost.length}/${ab.length} = ${pct(lost.length, ab.length)} % (gate ${foe === 'hard' ? 80 : 60} %), waves ${ab.reduce((s, [, r]) => s + r.waves, 0)}`);
    }
    console.log(`never: ${bad.length ? bad.join('; ') : `no main building, duplicate tech structure, ${tech === 'deep' ? 'second ' : ''}tier-3 structure or capital`} in ${list.filter((j) => j.kind !== 'normal').length} games; err ${errs.errs}, governor errors ${errs.govErr}`);
    console.log(`${Math.round((Date.now() - t0) / 1000)} s`);
  }
}
