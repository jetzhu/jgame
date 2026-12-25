// The Lie low lab (docs/AUTOMATION.md 4.5 and 9, milestone H1): a human-like scripted seat lies low against a computer.
//   node scripts/lielab.mjs [--maps duel,crossing] [--seeds 1-2] [--levels easy,normal] [--fac forge,thorn,lumen]
//                           [--foe forge,thorn,lumen] [--mins 20] [--at 240] [--control] [-v]
// --control: the same pickets on Hold never lie low (the baseline the hiding runs are compared with).
// Seat 0 is a human seat (no computer) in a Deep Tier game: its workers mine, and at --at seconds (240) two pickets of
// units that can lie low (6 supply each, its faction's) are put on Hold, as a player would: one on the lane 45 % of
// the way from the computer's main building to seat 0's start, one 4 tiles from the computer's nearest expansion
// toward the map centre.
// They lie low after 5 s and open fire on whatever comes into reach (out of hiding), and the player keeps them on Hold
// (they lie low again 5 s after their last shot). Seat 1 is the computer (Easy or Normal) and plays as usual.
// A run passes when the computer never loses to the ambush (it wins, or its main building still stands at --mins),
// Easy never answers it (no ambush memory: Easy always plays as if Classic), and Normal, whenever it was ambushed, has
// its support caster and a tower at the base nearest the ambush (adding what is missing) while its answer stands
// (VEIL.react, 3 min after the last ambush), unless the game ended first.
// Prints one line per faction pairing and level (won, mean minutes, ambushed, answered, mean ambush losses) and the
// total; with -v one line per run.
import { fileURLToPath } from 'node:url';
import { createGame, step, applyCommand, _test, TYPES, FACTIONS } from '../src/sim/game.js';
import { TILE, sec, tiles } from '../src/sim/math.js';
import { nearestWalkable } from '../src/sim/path.js';
import { LIE, VEIL } from '../src/sim/veil.js';

export const PICKET = {
  forge: ['f_rifle', 'f_rifle', 'f_gren', 'f_rifle', 'f_rifle'],
  thorn: ['t_spitter', 't_spitter', 't_burr', 't_spitter', 't_spitter'],
  lumen: ['l_lancer', 'l_lancer', 'l_lancer'],
};
export const CASTER = { forge: 'f_fitter', thorn: 't_grafter', lumen: 'l_cantor' };

/** one run -> { won, hubStood, mins, amb, answered, losses, errs } */
export function lieRun({ map = 'duel', fac = 'forge', foe = 'forge', level = 'normal', seed = 1, mins = 20, at = 240, control = false } = {}) {
  // control: the same pickets on Hold that never lie low (the Hold given as an automatic order, which never hides)
  const src = control ? 'auto' : 'you';
  const g = createGame({ seed, map, tech: 'deep', players: [{ name: 'P0', faction: fac, team: 0 }, { name: 'P1', faction: foe, team: 1, ai: level }] });
  g.rethrow = true;
  const ai = g.players[1].ai;
  const isW = (e) => TYPES[e.t].tags.includes('worker');
  const hub1 = g.ents.find((e) => e.owner === 1 && TYPES[e.t].tags.includes('hub'));
  const s0 = g.map.starts[0];
  const ore = g.ents.filter((e) => e.t === 'ore').sort((a, b) => ((a.x / TILE - s0.x) ** 2 + (a.y / TILE - s0.y) ** 2) - ((b.x / TILE - s0.x) ** 2 + (b.y / TILE - s0.y) ** 2))[0];
  const ws = g.ents.filter((e) => e.owner === 0 && e.orders && isW(e));
  applyCommand(g, 0, { t: 'gather', ids: ws.map((w) => w.id), target: ore.id }, 'you');
  let errs = 0, losses = 0, answered = false, ambSeen = false;
  const picket = [];
  const casters0 = () => g.ents.filter((e) => !e.dead && e.owner === 1 && (e.t === CASTER[foe] || (e.queue && e.queue.includes(CASTER[foe])))).length;
  const towersNear = (x, y) => g.ents.filter((e) => !e.dead && e.owner === 1 && TYPES[e.t].tags.includes('tower') && Math.abs(e.x - x) <= tiles(16) && Math.abs(e.y - y) <= tiles(16)).length;
  let ambHub = null;
  const tick = () => {
    step(g);
    for (const e of g.events) {
      if (e.k === 'err' && e.owner === 1) errs++;
      // an ambush loss: a computer unit dying within 10 tiles of a picket unit that is (or just was) lying low
      if (e.k === 'death' && e.owner === 1 && !e.building && picket.some((u) => !u.dead && (u.veil || u.unveilUntil > g.tick) && Math.abs(u.x - e.x) <= tiles(10) && Math.abs(u.y - e.y) <= tiles(10))) losses++;
    }
    if (ai.mem.amb && !ambSeen) {
      ambSeen = true;
      ambHub = g.ents.filter((e) => !e.dead && e.owner === 1 && TYPES[e.t].tags.includes('hub')).sort((a, b) => ((a.x - ai.mem.ax) ** 2 + (a.y - ai.mem.ay) ** 2) - ((b.x - ai.mem.ax) ** 2 + (b.y - ai.mem.ay) ** 2))[0] || hub1;
    }
    if (ambSeen && !answered && g.tick <= ai.mem.amb) {
      // a detector with the army (its support caster, alive or in production) and a tower at the base nearest the
      // ambush (one it already had counts: the answer adds only what is missing)
      answered = casters0() > 0 && towersNear(ambHub.x, ambHub.y) > 0;
    }
  };
  while (g.tick < sec(at)) tick();
  // the two pickets, on Hold (a player's command: source 'you'): on the lane 45 % of the way from the computer's main
  // building to seat 0's start, and 4 tiles from the computer's nearest expansion toward the map centre
  const s1 = g.map.starts[1];
  const exp = g.map.bases.filter((b) => !g.map.starts.some((t) => t.x === b.x && t.y === b.y))
    .sort((a, b) => ((a.x - s1.x) ** 2 + (a.y - s1.y) ** 2) - ((b.x - s1.x) ** 2 + (b.y - s1.y) ** 2))[0];
  const cx = g.map.w / 2, cy = g.map.h / 2, el = Math.hypot(cx - exp.x, cy - exp.y) || 1;
  const spots = [
    [Math.floor((hub1.x + (s0.x * TILE - hub1.x) * 0.45) / TILE), Math.floor((hub1.y + (s0.y * TILE - hub1.y) * 0.45) / TILE)],
    [Math.floor(exp.x + ((cx - exp.x) * 4) / el), Math.floor(exp.y + ((cy - exp.y) * 4) / el)],
  ];
  for (const [tx, ty] of spots) {
    const n = nearestWalkable(g.P, tx, ty, 8) || [tx, ty];
    const ids = [];
    PICKET[fac].forEach((t, i) => {
      if (!LIE.has(t)) throw new Error(`${t} cannot lie low`);
      const u = _test.spawnUnit(g, t, 0, n[0] * TILE + TILE / 2 + ((i % 3) - 1) * TILE, n[1] * TILE + TILE / 2 + (Math.floor(i / 3) - 1) * TILE);
      picket.push(u); ids.push(u.id);
    });
    _test.recount(g);
    applyCommand(g, 0, { t: 'hold', ids }, src);
  }
  // the player keeps them there: a picket that fired is put back on Hold (it lies low again 5 s after its last shot)
  while (g.tick < sec(mins * 60) && !g.over) {
    tick();
    if (g.tick % sec(10) === 0) {
      const off = picket.filter((u) => !u.dead && !(u.orders.length && u.orders[u.orders.length - 1].k === 'hold')).map((u) => u.id);
      if (off.length) applyCommand(g, 0, { t: 'hold', ids: off }, src);
    }
  }
  while (g.tick < sec(mins * 60) && !g.over) tick();
  const won = g.over && g.winner === 1;
  // an answer cut short by the end of the game (the computer won first) is not a failure
  const short = ambSeen && !answered && g.over && g.tick <= ai.mem.amb;
  return { won, short, hubStood: !hub1.dead, over: g.over, mins: Math.round(g.tick / sec(60) * 10) / 10, amb: ambSeen, answered, losses, errs, hidden: picket.filter((u) => !u.dead && u.veil).length };
}

function range(s) { const [a, b] = s.split('-').map(Number); const o = []; for (let i = a; i <= (b || a); i++) o.push(i); return o; }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const maps = opt('--maps', 'duel,crossing').split(',');
  const seeds = range(opt('--seeds', '1-2'));
  const levels = opt('--levels', 'easy,normal').split(',');
  const facs = opt('--fac', 'forge,thorn,lumen').split(',');
  const foes = opt('--foe', 'forge,thorn,lumen').split(',');
  const mins = Number(opt('--mins', '20'));
  const at = Number(opt('--at', '240'));
  const v = args.includes('-v');
  const control = args.includes('--control');
  let n = 0, pass = 0, won = 0, stood = 0, amb = 0, ans = 0, ambN = 0, loss = 0;
  const bad = [];
  for (const level of levels) for (const fac of facs) for (const foe of foes) {
    let ln = 0, lw = 0, lm = 0, la = 0, lans = 0, ll = 0;
    for (const map of maps) for (const seed of seeds) {
      const r = lieRun({ map, fac, foe, level, seed, mins, at, control });
      // never lose to the ambush: its main building stands; Easy never answers; Normal answers every ambush
      const ok = (r.won || r.hubStood) && (level === 'easy' ? !r.amb : !r.amb || r.answered || r.short);
      n++; ln++; if (ok) pass++; else bad.push(`${level} ${fac} vs ${foe} ${map} ${seed}: ${JSON.stringify(r)}`);
      if (r.won) { won++; lw++; } if (r.hubStood) stood++;
      lm += r.mins; ll += r.losses; loss += r.losses;
      if (r.amb) { amb++; la++; ambN++; if (r.answered) { ans++; lans++; } }
      if (v) console.log(`${level} ${fac} hides vs ${foe} ${map} s${seed}: ${ok ? 'ok' : 'FAIL'} ${JSON.stringify(r)}`);
    }
    console.log(`${level.padEnd(6)} ${fac.padEnd(5)} hides vs ${foe.padEnd(5)}: won ${lw}/${ln}, ${(lm / ln).toFixed(1)} min, ambushed ${la}, answered ${lans}, ambush losses ${(ll / ln).toFixed(1)}`);
  }
  console.log(`total: ${pass}/${n} pass; the computer won ${won}/${n}, its main building stood ${stood}/${n}; ambushed ${amb}, answered ${ans}/${ambN} (Normal; Easy never answers); ambush losses ${(loss / n).toFixed(1)} per game`);
  for (const b of bad) console.log(`FAIL ${b}`);
  process.exitCode = pass === n ? 0 : 1;
}
