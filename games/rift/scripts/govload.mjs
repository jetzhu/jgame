// Base Autonomy load (docs/AUTOMATION.md 8.4, phase A3): the cost of the governors on an 8-player map.
//   node scripts/govload.mjs [--level 0|1|2|3|mixed] [--surplus 0|1|2] [--minutes 12] [--from 1] [--raid 7] [--patrol] [--ai normal] [--seed 1] [--map saltire] [--src DIR]
// Every seat of the map (8 on Cinder Saltire; factions cycle forge, thorn, lumen; human-style seats, no computer
// players, nobody gives orders) has its main base and a second main building at its nearest free expansion, 2,000
// ore and 1,000 flux; with --level 1 or 2 both hubs are switched to Upkeep or Defend at the start and get 1,200 ore and
// 600 flux of Add funds (so 8 seats x 2 governors); --level 3 is Full (phase A4) at both, with the Surplus state
// --surplus (default 0, Keep); --level mixed puts the main base on Upkeep and the expansion on Full. With --raid M, at minute M every expansion is raided by 16 units
// of the next seat (its faction's mix) attack-moving onto it, so the garrisons and towers fight. With --patrol (8.4: "its
// full patrol point budget") every seat gets 6 units of its own (not governed) at its main base on two looping routes
// that use its whole patrol point budget (distinct points spread over the map); --still spawns the same units without
// routes (the units' own cost, for the difference). --ai L instead plays the 8.4 reference:
// every seat a computer player of level L from the usual start (no second main building, no governors), so its CPU per
// tick can be measured in the same session as the loads (the host's load moves every absolute number). Measured from minute
// --from to the end: CPU ms per tick (process.cpuUsage, so other jobs on the host count less than in wall time), the
// worst tick in wall time and in CPU time, and through the simulation's phase hook (game.onPhase 'gov', when it offers one) the
// governors' own wall time per tick, their worst tick and the ticks over 1 ms. Also counts err events and governor
// errors (both must stay 0), the garrison units and the expansions lost. --src runs another copy of the simulation (a
// directory holding sim/game.js) for before/after comparisons run in turn on the same host. Use level 0 for the same
// game without governors (the reference), and compare against docs/AUTOMATION.md 8.4 (mean tick 1.30 ms at most).
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 && i + 1 < args.length ? args[i + 1] : d; };
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(opt('src', path.join(here, '..', 'src')));
const G = await import(pathToFileURL(path.join(src, 'sim', 'game.js')).href);
const D = await import(pathToFileURL(path.join(src, 'sim', 'data.js')).href);
const { createGame, applyCommand, step, _test, TYPES, FACTIONS } = G;
const lvArg = opt('level', '2'), mixed = lvArg === 'mixed', lv = mixed ? 3 : Number(lvArg), surplus = Number(opt('surplus', 0));
const minutes = Number(opt('minutes', 12)), from = Number(opt('from', 1));
const raidAt = args.includes('--raid') ? Number(opt('raid', 7)) : 0;
const patrol = args.includes('--patrol');
const still = args.includes('--still'); // with --patrol: the same units, idle (the units' own cost, without the routes)
const aiLv = opt('ai', '');
const seed = Number(opt('seed', 1)), mapId = opt('map', 'saltire');

const g0 = createGame({ seed, map: mapId, players: [{ name: 'P0', faction: 'forge' }, { name: 'P1', faction: 'thorn' }] });
const nSeats = g0.map.starts.length;
const g = createGame({ seed, map: mapId, players: Array.from({ length: nSeats }, (_, i) => ({ name: `P${i}`, faction: D.FACTION_IDS[i % 3], team: i, ...(aiLv ? { ai: aiLv } : {}) })) });
const used = new Set(g.map.starts.map((s) => `${s.x},${s.y}`));
const h2s = [];
for (const pl of aiLv ? [] : g.players) {
  const st = g.map.starts[pl.seat];
  const B = g.map.bases.filter((b) => !used.has(`${b.x},${b.y}`)).sort((a, b) => ((a.x - st.x) ** 2 + (a.y - st.y) ** 2) - ((b.x - st.x) ** 2 + (b.y - st.y) ** 2))[0];
  used.add(`${B.x},${B.y}`);
  const h2 = _test.spawnBuilding(g, FACTIONS[pl.faction].hub, pl.seat, B.x - 2, B.y - 2, true);
  h2s.push(h2);
  _test.recount(g);
  const main = g.ents.find((e) => e.owner === pl.seat && e.t === FACTIONS[pl.faction].hub && e !== h2);
  pl.ore = 2000; pl.flux = 1000;
  if (lv) {
    if (mixed) { applyCommand(g, pl.seat, { t: 'auto', ids: [main.id], lv: 1 }); applyCommand(g, pl.seat, { t: 'auto', ids: [h2.id], lv: 3 }); }
    else applyCommand(g, pl.seat, { t: 'auto', ids: [main.id, h2.id], lv });
    applyCommand(g, pl.seat, { t: 'fund', ids: [main.id, h2.id], ore: 1200, flux: 600 });
    if (lv >= 3 && surplus) applyCommand(g, pl.seat, { t: 'auto', ids: [main.id, h2.id], surplus });
  }
}
const ARMY = { forge: ['f_rifle', 'f_rifle', 'f_gren', 'f_walker'], thorn: ['t_skitter', 't_spitter', 't_spitter', 't_ravager'], lumen: ['l_warden', 'l_lancer', 'l_warden', 'l_lancer'] };
function raid() {
  for (const pl of g.players) {
    const h = h2s[pl.seat];
    if (h.dead) continue;
    const foe = (pl.seat + 1) % nSeats, F = g.players[foe].faction;
    const cx = g.map.w * 128, cy = g.map.h * 128;
    const dx = cx - h.x, dy = cy - h.y, d = Math.hypot(dx, dy) || 1;
    const x0 = Math.round(h.x + (dx / d) * 18 * 256), y0 = Math.round(h.y + (dy / d) * 18 * 256);
    const ids = [];
    for (let i = 0; i < 16; i++) { const u = _test.spawnUnit(g, ARMY[F][i % 4], foe, x0 + ((i % 4) - 2) * 256, y0 + (Math.floor(i / 4) - 2) * 256); ids.push(u.id); }
    _test.recount(g);
    applyCommand(g, foe, { t: 'attack', ids, x: h.x, y: h.y });
  }
}
// --patrol: two looping routes per seat over its whole point budget (distinct tiles, spread round the map)
let patrolPts = 0;
if (patrol) {
  const { pointBudget } = await import(pathToFileURL(path.join(src, 'sim', 'auto.js')).href);
  const budget = pointBudget(g);
  const UNIT = { forge: 'f_rifle', thorn: 't_skitter', lumen: 'l_warden' };
  const W = g.map.w, H = g.map.h;
  for (const pl of g.players) {
    const st = g.map.starts[pl.seat];
    const ids = [];
    for (let i = 0; i < 6; i++) ids.push(_test.spawnUnit(g, UNIT[pl.faction], pl.seat, (st.x + 3 + (i % 3)) * 256 + 128, (st.y + 3 + Math.floor(i / 3)) * 256 + 128).id);
    _test.recount(g);
    // points on a ring round the seat's start (radius 14-30 tiles), clamped to the map; the sim moves each to the
    // nearest walkable tile
    const pts = [];
    for (let k = 0; k < budget; k++) {
      const a = (k * 2 * Math.PI) / budget + pl.seat, r = 14 + (k % 3) * 8;
      pts.push([Math.max(2, Math.min(W - 3, Math.round(st.x + Math.cos(a) * r))), Math.max(2, Math.min(H - 3, Math.round(st.y + Math.sin(a) * r)))]);
    }
    const half = Math.ceil(pts.length / 2);
    if (still) continue;
    for (const [grp, list] of [[ids.slice(0, 3), pts.slice(0, half)], [ids.slice(3), pts.slice(half)]]) {
      list.forEach(([tx, ty], k) => applyCommand(g, pl.seat, { t: 'patrol', ids: grp, x: tx * 256 + 128, y: ty * 256 + 128, ...(k ? { add: 1 } : {}) }));
    }
    for (const id of ids) { const u = g.byId.get(id); const o = u && u.orders[0]; if (o && o.k === 'patrol') { const R = pl.routes && pl.routes[o.gid]; if (R) patrolPts += R.pts.length; } }
  }
  patrolPts = Math.round(patrolPts / 3); // three members share each route
}
// the governors' wall time through the phase hook: from 'gov' to the next phase
// and its CPU time (process.cpuUsage: a job elsewhere on a shared host does not count, so the worst governor tick in CPU
// time is the figure to read on a busy host; A4 review)
let govT = 0, govStart = -1, govC = 0, govC0 = null;
if (G.PHASE_HOOK) g.onPhase = (name) => {
  const now = performance.now();
  if (govStart >= 0) { govT += now - govStart; govStart = -1; const c = process.cpuUsage(govC0); govC += (c.user + c.system) / 1000; govC0 = null; }
  if (name === 'gov') { govStart = now; govC0 = process.cpuUsage(); }
};
const T0 = from * 60 * 20, T1 = minutes * 60 * 20;
let cpu = 0, n = 0, worst = 0, worstCpu = 0, errs = 0, govErr = 0, govSum = 0, govMax = 0, govOver1 = 0, govCpuSum = 0, govCpuMax = 0;
while (g.tick < T1) {
  if (raidAt && g.tick === raidAt * 60 * 20) raid();
  const c0 = process.cpuUsage(), w0 = performance.now();
  govT = 0; govC = 0;
  step(g);
  const w = performance.now() - w0, c = process.cpuUsage(c0);
  for (const e of g.events) { if (e.k === 'err') errs++; if (e.k === 'gov' && e.m === 'error') govErr++; }
  if (g.tick <= T0) continue;
  const cms = (c.user + c.system) / 1000;
  cpu += cms; n++;
  if (w > worst) worst = w;
  if (cms > worstCpu) worstCpu = cms;
  govSum += govT; if (govT > govMax) govMax = govT; if (govT > 1) govOver1++;
  govCpuSum += govC; if (govC > govCpuMax) govCpuMax = govC;
}
const garrison = g.ents.filter((e) => !e.dead && e.gov && e.orders && TYPES[e.t].weapon && !TYPES[e.t].tags.includes('worker')).length;
console.log(JSON.stringify({
  level: aiLv ? `ai ${aiLv}` : mixed ? 'mixed' : lv, ...(lv >= 3 ? { surplus } : {}), seats: nSeats, raid: raidAt, ...(patrol ? { patrolPts, still } : {}), minutes: `${from}-${minutes}`, cpuPerTick: +(cpu / n).toFixed(4), worst: +worst.toFixed(2), worstCpu: +worstCpu.toFixed(2),
  govPerTick: +(govSum / n).toFixed(4), govWorst: +govMax.toFixed(2), govOver1ms: govOver1, govCpuPerTick: +(govCpuSum / n).toFixed(4), govCpuWorst: +govCpuMax.toFixed(2), ents: g.ents.filter((e) => !e.dead).length,
  garrison, expansionsLost: h2s.filter((h) => h.dead).length, errs, govErr,
}));
