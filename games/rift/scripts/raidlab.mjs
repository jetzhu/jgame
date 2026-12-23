// The Defend raid lab (docs/AUTOMATION.md 8.5, phase A3): a second main base on Defend repels a small raid.
//   node scripts/raidlab.mjs [--maps duel,crossing,folds] [--seeds 1-24] [--at 480] [--sup 10] [--tech deep] [--fac thorn] [--foe forge,lumen] [-v]
// Seat 0 (a human seat that gives no orders after the start) takes its nearest expansion with a finished main
// building, sends 6 workers of its main base there and turns Defend on at 0:20 with two Add funds taps (200 ore,
// 100 flux); its main base keeps mining for the bank. Seat 1 (idle) is the raider: at --at seconds (plus 0, 15, 30 or
// 45 s by seed) a raid of --sup supply in the Normal computer's mix appears beyond the base, on the side of seat 1's
// start (turned by -30, -15, 0, 15 or 30 degrees by seed), and attack-moves onto the hub. A run is held when, 150 s
// later, no raider is left within the base area plus 6 tiles and the base is still worth having: the hub stands with
// at least half its health, and at least half of the base's workers at the raid are alive (a hub that stands over a
// dead economy is not a held base).
// Prints one line per faction pairing and map (held, mean workers lost, mean garrison supply left) and the total; with
// -v one line per run.
import { fileURLToPath } from 'node:url';
import { createGame, step, applyCommand, _test, TYPES, FACTIONS } from '../src/sim/game.js';
import { baseResources, GOV, PRODUCER } from '../src/sim/gov.js';
import { TILE, dist2, scaleTo, sec } from '../src/sim/math.js';
import { FACTION_IDS } from '../src/sim/data.js';
import { nearestWalkable } from '../src/sim/path.js';

/** a raid of about `sup` supply in the Normal computer's mix (ai.js FX[f].mix), in id order of spawning */
export function raidMix(faction, sup) {
  const MIX = {
    forge: [['f_walker', 3], ['f_gren', 2], ['f_rifle', 1], ['f_rifle', 1], ['f_rifle', 1]],
    thorn: [['t_ravager', 3], ['t_spitter', 1], ['t_spitter', 1], ['t_skitter', 1], ['t_spitter', 1], ['t_skitter', 1]],
    lumen: [['l_lancer', 2], ['l_warden', 2], ['l_warden', 2], ['l_lancer', 2], ['l_warden', 2]],
  }[faction];
  const out = [];
  let n = 0, i = 0;
  while (n < sup) { const [t, s] = MIX[i % MIX.length]; if (n + s > sup && n > 0) break; out.push(t); n += s; i++; }
  return out;
}

/** one run -> { held, garrison, towers, raidersLeft, hubHp, workers, errs, govErr, ... }; onTick(game, hub) after every step */
export function raid({ map = 'duel', fac = 'forge', foe = 'forge', seed = 1, at = 480, sup = 10, tech = null, log = null, onTick = null } = {}) {
  const g = createGame({ seed, map, players: [{ name: 'P0', faction: fac }, { name: 'P1', faction: foe }], ...(tech ? { tech } : {}) });
  g.rethrow = true;
  const s = g.map.starts[0], s1 = g.map.starts[1];
  const B = g.map.bases.filter((b) => !g.map.starts.some((t) => t.x === b.x && t.y === b.y))
    .sort((a, b) => ((a.x - s.x) ** 2 + (a.y - s.y) ** 2) - ((b.x - s.x) ** 2 + (b.y - s.y) ** 2))[0];
  const h = _test.spawnBuilding(g, FACTIONS[fac].hub, 0, B.x - 2, B.y - 2, true);
  _test.recount(g);
  const pl = g.players[0];
  const isW = (e) => TYPES[e.t].tags.includes('worker');
  const ws = g.ents.filter((e) => e.owner === 0 && e.orders && isW(e));
  const node = g.byId.get(baseResources(g, h).res[0]);
  applyCommand(g, 0, { t: 'gather', ids: ws.slice(0, 6).map((w) => w.id), target: node.id });
  let errs = 0, govErr = 0;
  const tick = () => {
    step(g);
    if (onTick) onTick(g, h);
    for (const e of g.events) { if (e.k === 'err' && e.owner === 0) errs++; if (e.k === 'gov' && e.m === 'error') govErr++; }
  };
  while (g.tick < sec(20)) tick();
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
  // the main base keeps its other workers mining (Upkeep there would change the bank, not the lab)
  // the seed varies the raid's arrival time and side, so the seeds are different fights
  const atS = at + 15 * (seed % 4);
  while (g.tick < sec(atS)) tick();
  const gov0 = h.gov ? { gs: h.gov.gs, st: h.gov.st } : null;
  const crew0 = g.ents.filter((e) => !e.dead && e.owner === 0 && e.gov === h.id && isW(e));
  const workers0 = crew0.length;
  const towers = g.ents.filter((e) => !e.dead && e.owner === 0 && e.gov === h.id && TYPES[e.t].tags.includes('tower') && e.done).length;
  // the raid: beyond the base area on the side of the raider's start, attack-moving onto the hub
  const [ux, uy] = scaleTo(s1.x * TILE - h.x, s1.y * TILE - h.y, (TYPES[h.t].sight + GOV.near + 4) * TILE);
  const [c, sn] = [[1000, 0], [966, 259], [866, 500], [966, -259], [866, -500]][seed % 5];
  const vx = Math.trunc((ux * c - uy * sn) / 1000), vy = Math.trunc((ux * sn + uy * c) / 1000);
  const n = nearestWalkable(g.P, Math.floor((h.x + vx) / TILE), Math.floor((h.y + vy) / TILE), 8) || [Math.floor(h.x / TILE) + 18, Math.floor(h.y / TILE)];
  const raiders = [];
  raidMix(foe, sup).forEach((t, i) => {
    const u = _test.spawnUnit(g, t, 1, n[0] * TILE + TILE / 2 + ((i % 3) - 1) * TILE, n[1] * TILE + TILE / 2 + (Math.floor(i / 3) - 1) * TILE);
    raiders.push(u);
  });
  _test.recount(g);
  applyCommand(g, 1, { t: 'attack', ids: raiders.map((u) => u.id), x: h.x, y: h.y });
  const t0 = g.tick;
  while (g.tick < t0 + sec(150) && !h.dead) tick();
  const R = TYPES[h.t].sight + GOV.near;
  const left = raiders.filter((u) => !u.dead && dist2(u.x, u.y, h.x, h.y) <= (R * TILE) ** 2).length;
  // the base's workers at the raid that were killed (a worker the base sent elsewhere, or a Grub that became a
  // structure, is not a loss)
  const killed = crew0.filter((e) => e.dead && !e.consumed).length;
  const workers = workers0 - killed;
  const hubMax = TYPES[h.t].hp;
  const out = {
    held: !h.dead && left === 0 && h.hp * 2 >= hubMax && workers * 2 >= workers0,
    standing: !h.dead && left === 0, garrison: gov0 ? gov0.gs : -1, towers, raidersLeft: raiders.filter((u) => !u.dead).length, hubHp: h.dead ? 0 : h.hp,
    workers0, workers, workersLost: Math.max(0, workers0 - workers),
    garrisonAfter: h.gov ? h.gov.gs : -1, errs, govErr, prod: g.ents.some((e) => !e.dead && e.owner === 0 && e.t === PRODUCER[fac] && e.gov === h.id),
  };
  if (log) log(`${map} ${fac}-${foe} seed ${seed}: ${out.held ? 'held' : out.standing ? 'HURT' : 'LOST'} garrison ${out.garrison} towers ${towers} raiders left ${out.raidersLeft} hub ${out.hubHp}/${hubMax} workers ${workers}/${workers0} garrison after ${out.garrisonAfter} err ${errs} govErr ${govErr}`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const maps = opt('maps', 'duel,crossing,folds').split(',');
  const sr = opt('seeds', '1-4');
  const seeds = sr.includes('-') ? (([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))(sr.split('-').map(Number)) : sr.split(',').map(Number);
  const at = Number(opt('at', 480)), sup = Number(opt('sup', 10)), tech = opt('tech', null);
  const v = args.includes('-v');
  const facs = opt('fac', FACTION_IDS.join(',')).split(','), foes = opt('foe', FACTION_IDS.join(',')).split(',');
  let held = 0, all = 0, errs = 0, govErr = 0, lostW = 0;
  for (const map of maps) for (const fac of facs) for (const foe of foes) {
    let h = 0, wl = 0, ga = 0;
    for (const seed of seeds) {
      const r = raid({ map, fac, foe, seed, at, sup, tech, log: v ? console.log : null });
      if (r.held) h++;
      wl += r.workersLost; ga += Math.max(0, r.garrisonAfter);
      errs += r.errs; govErr += r.govErr;
    }
    held += h; all += seeds.length; lostW += wl;
    const n = seeds.length;
    console.log(`${map} ${fac} vs ${foe}: held ${h}/${n}, workers lost ${(wl / n).toFixed(1)}, garrison left ${(ga / n).toFixed(1)}`);
  }
  console.log(`total held ${held}/${all} (${Math.round((100 * held) / all)} %), workers lost ${(lostW / all).toFixed(1)} per run, err ${errs}, governor errors ${govErr}`);
}
