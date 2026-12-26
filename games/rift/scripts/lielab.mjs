// The Lie low lab (docs/AUTOMATION.md 4.5 and 9, milestone H1): a human-like scripted seat lies low against a computer.
//   node scripts/lielab.mjs [--maps duel,crossing] [--seeds 1-2] [--levels easy,normal] [--fac forge,thorn,lumen]
//                           [--foe forge,thorn,lumen] [--mins 20] [--at 240] [--push 270] [--army 100] [--bait] [-v]
// Every game is played twice from the same seed: hiding (the pickets lie low) and its control (the same pickets on a
// Hold that never hides: an automatic order), and the two are compared.
// Seat 0 is a human seat (no computer) in a Deep Tier game: its workers mine, and at --at seconds (240) two pickets of
// units that can lie low (6 supply each, its faction's) are put on Hold, as a player would: one on the lane 45 % of
// the way from the computer's main building to seat 0's start, one 4 tiles from the computer's nearest expansion
// toward the map centre.
// They lie low after 5 s and open fire on whatever comes into reach (out of hiding), and the player keeps them on Hold
// (they lie low again 5 s after their last shot). Seat 1 is the computer (Easy or Normal) and plays as usual.
// --push S (0: off): the seat also fields an army of 18 supply at its start with the pickets (on an automatic Hold that
// never hides: it defends the base) and attack-moves it onto the computer's main building at S seconds, so the
// computer can lose the game at all. --army P: P % of that army (100), to find the even fights.
// --bait (gameplay review H1 8): one picket unit, alone 30 % of the way down the lane, fires a shot every 40 s and is put
// back on Hold at once (put out at 60 s unless --at says otherwise); seat 0's main building is kept standing (a test write) so the game lasts --mins. The lab counts
// how often the computer's army walks out to it (hunts) and how far from home.
// A pairing passes when:
//   - the computer never loses to the ambush: it never loses a game hiding whose control it did not lose (losing = the
//     game was won by seat 0, or the computer's main building fell by --mins);
//   - Easy never answers it (no ambush memory: Easy always plays as if Classic), and Normal, whenever it was ambushed,
//     has its support caster and a tower at the standing main base nearest the ambush while its answer stands (VEIL.react, 3 min
//     after the last ambush), unless the game ended first; the control (nothing ever lay low) is never "ambushed".
// Losses at the pickets are counted the same way in both runs: computer units dying within 10 tiles of a picket's
// spot. Prints one line per faction pairing and level (hiding against control: won, minutes, losses at the pickets;
// ambushed and answered) and the total; with -v one line per game.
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
/** --push: 18 supply of each faction's ordinary army */
export const PUSH = {
  forge: ['f_rifle', 'f_rifle', 'f_rifle', 'f_rifle', 'f_rifle', 'f_rifle', 'f_rifle', 'f_rifle', 'f_gren', 'f_gren', 'f_walker', 'f_walker'],
  thorn: ['t_skitter', 't_skitter', 't_skitter', 't_skitter', 't_skitter', 't_skitter', 't_spitter', 't_spitter', 't_spitter', 't_spitter', 't_spitter', 't_spitter', 't_ravager', 't_ravager'],
  lumen: ['l_warden', 'l_warden', 'l_warden', 'l_warden', 'l_lancer', 'l_lancer', 'l_lancer', 'l_strider'],
};

/** one run -> { won, hubStood, mins, amb, answered, losses, errs } */
export function lieRun({ map = 'duel', fac = 'forge', foe = 'forge', level = 'normal', seed = 1, mins = 20, at = 240, control = false, push = 0, army: armyPct = 100, bait = false } = {}) {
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
  let errs = 0, losses = 0, answered = false, ambSeen = false, hunts = 0, huntFar = 0, wasHunt = false;
  const picket = [], spotXY = [];
  const casters0 = () => g.ents.filter((e) => !e.dead && e.owner === 1 && (e.t === CASTER[foe] || (e.queue && e.queue.includes(CASTER[foe])))).length;
  const towersNear = (x, y) => g.ents.filter((e) => !e.dead && e.owner === 1 && TYPES[e.t].tags.includes('tower') && Math.abs(e.x - x) <= tiles(16) && Math.abs(e.y - y) <= tiles(16)).length;
  // the base nearest the (latest) ambush among the computer's standing main buildings, as the computer picks it (ai.js
  // structures): a main building that stood at the first ambush may be gone since (an expansion killed under the pickets)
  const ambHub = () => g.ents.filter((e) => !e.dead && e.owner === 1 && TYPES[e.t].tags.includes('hub')).sort((a, b) => ((a.x - ai.mem.ax) ** 2 + (a.y - ai.mem.ay) ** 2) - ((b.x - ai.mem.ax) ** 2 + (b.y - ai.mem.ay) ** 2))[0] || hub1;
  const tick = () => {
    step(g);
    for (const e of g.events) {
      if (e.k === 'err' && e.owner === 1) errs++;
      // a loss at the pickets: a computer unit dying within 10 tiles of a picket's spot (the same count hiding or not)
      if (e.k === 'death' && e.owner === 1 && !e.building && spotXY.some(([x, y]) => Math.abs(x - e.x) <= tiles(10) && Math.abs(y - e.y) <= tiles(10))) losses++;
    }
    // the bait case: each time the computer's army starts a hunt for the spot (m.hunt), and how far from home it walks
    const hunt = !!ai.mem.hunt;
    if (hunt && !wasHunt) hunts++;
    wasHunt = hunt;
    if (hunt && g.tick % 20 === 0) {
      for (const u of g.ents) if (!u.dead && u.owner === 1 && u.orders && !TYPES[u.t].tags.includes('worker')) huntFar = Math.max(huntFar, Math.round(Math.hypot(u.x - hub1.x, u.y - hub1.y) / TILE));
    }
    if (ai.mem.amb && !ambSeen) ambSeen = true;
    if (ambSeen && !answered && g.tick <= ai.mem.amb) {
      // a detector with the army (its support caster, alive or in production) and a tower at the base nearest the
      // ambush (one it already had counts: the answer adds only what is missing)
      const h = ambHub();
      answered = casters0() > 0 && towersNear(h.x, h.y) > 0;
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
    [Math.floor((hub1.x + (s0.x * TILE - hub1.x) * (bait ? 0.3 : 0.45)) / TILE), Math.floor((hub1.y + (s0.y * TILE - hub1.y) * (bait ? 0.3 : 0.45)) / TILE)],
    [Math.floor(exp.x + ((cx - exp.x) * 4) / el), Math.floor(exp.y + ((cy - exp.y) * 4) / el)],
  ];
  for (const [tx, ty] of bait ? spots.slice(0, 1) : spots) {
    const n = nearestWalkable(g.P, tx, ty, 8) || [tx, ty];
    spotXY.push([n[0] * TILE + TILE / 2, n[1] * TILE + TILE / 2]);
    const ids = [];
    (bait ? PICKET[fac].slice(0, 1) : PICKET[fac]).forEach((t, i) => {
      if (!LIE.has(t)) throw new Error(`${t} cannot lie low`);
      const u = _test.spawnUnit(g, t, 0, n[0] * TILE + TILE / 2 + ((i % 3) - 1) * TILE, n[1] * TILE + TILE / 2 + (Math.floor(i / 3) - 1) * TILE);
      picket.push(u); ids.push(u.id);
    });
    _test.recount(g);
    applyCommand(g, 0, { t: 'hold', ids }, src);
  }
  // --push: an army at seat 0's start, attack-moving onto the computer's main building at --push seconds
  const army = [];
  // --bait: the lone picket fires one shot every 40 s at the nearest enemy in its reach (a test write of its cooldown:
  // muzzled in between)
  if (bait) picket.forEach((u) => { u.cd = 1e9; });
  const hub0 = g.ents.find((e) => e.owner === 0 && TYPES[e.t].tags.includes('hub'));
  // the player keeps them there: a picket that fired is put back on Hold (it lies low again 5 s after its last shot)
  while (g.tick < sec(mins * 60) && !g.over) {
    tick();
    if (push && g.tick === sec(at) + 1) {
      const ids = [];
      PUSH[fac].slice(0, Math.round((PUSH[fac].length * armyPct) / 100)).forEach((t, i) => {
        const u = _test.spawnUnit(g, t, 0, s0.x * TILE + TILE / 2 + ((i % 5) - 2) * TILE + tiles(3) * Math.sign(hub1.x - s0.x * TILE), s0.y * TILE + TILE / 2 + (Math.floor(i / 5) - 1) * TILE);
        army.push(u); ids.push(u.id);
      });
      _test.recount(g);
      applyCommand(g, 0, { t: 'hold', ids }, 'auto'); // (wait at home: an automatic Hold never hides)
    }
    if (push && g.tick === sec(push)) applyCommand(g, 0, { t: 'attack', ids: army.filter((u) => !u.dead).map((u) => u.id), x: hub1.x, y: hub1.y }, 'you');
    if (bait) {
      if (hub0 && !hub0.dead) hub0.hp = TYPES[hub0.t].hp; // (the game lasts: only the bait is measured)
      // free to fire for the first second of every 40; muzzled again right after its shot (or when none came)
      const w = g.tick % sec(40);
      for (const u of picket) if (!u.dead) { if (w === 0) u.cd = 0; else if ((u.cd > 0 && u.cd < 1e8) || w >= sec(1)) u.cd = 1e9; }
    }
    if (g.tick % sec(10) === 0) {
      const off = picket.filter((u) => !u.dead && !(u.orders.length && u.orders[u.orders.length - 1].k === 'hold')).map((u) => u.id);
      if (off.length) applyCommand(g, 0, { t: 'hold', ids: off }, src);
    }
  }
  while (g.tick < sec(mins * 60) && !g.over) tick();
  const won = g.over && g.winner === 1;
  // an answer cut short by the end of the game (the computer won first) is not a failure
  const short = ambSeen && !answered && g.over && g.tick <= ai.mem.amb;
  const lost = (g.over && g.winner === 0) || hub1.dead;
  return { won, lost, short, hubStood: !hub1.dead, over: g.over, mins: Math.round(g.tick / sec(60) * 10) / 10, amb: ambSeen, answered, losses, errs, hidden: picket.filter((u) => !u.dead && u.veil).length, hunts, huntFar };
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
  const bait = args.includes('--bait');
  const at = Number(opt('--at', bait ? '60' : '240')); // (the bait is put out before the computer's army walks the lane)
  const push = Number(opt('--push', '0'));
  const armyPct = Number(opt('--army', '100'));
  const v = args.includes('-v');
  const T = { n: 0, pass: 0, wonH: 0, wonC: 0, lostH: 0, lostC: 0, minH: 0, minC: 0, lossH: 0, lossC: 0, amb: 0, ambN: 0, ans: 0, hunts: 0, far: 0 };
  const bad = [];
  for (const level of levels) for (const fac of facs) for (const foe of foes) {
    const L = { n: 0, wonH: 0, wonC: 0, lostH: 0, lostC: 0, minH: 0, minC: 0, lossH: 0, lossC: 0, amb: 0, ans: 0, hunts: 0, far: 0 };
    for (const map of maps) for (const seed of seeds) {
      const o = { map, fac, foe, level, seed, mins, at, push, army: armyPct, bait };
      const h = lieRun(o), c = lieRun({ ...o, control: true });
      const why = [];
      if (h.lost && !c.lost) why.push('lost to the ambush (hiding lost, control did not)');
      if (level === 'easy' && h.amb) why.push('Easy answered');
      if (level !== 'easy' && h.amb && !h.answered && !h.short) why.push('not answered');
      if (c.amb) why.push('the control was "ambushed"');
      const ok = !why.length;
      T.n++; L.n++; if (ok) T.pass++; else bad.push(`${level} ${fac} vs ${foe} ${map} ${seed}: ${why.join(', ')} hide ${JSON.stringify(h)} control ${JSON.stringify(c)}`);
      for (const [k, X] of [['H', h], ['C', c]]) {
        if (X.won) { L[`won${k}`]++; T[`won${k}`]++; }
        if (X.lost) { L[`lost${k}`]++; T[`lost${k}`]++; }
        L[`min${k}`] += X.mins; T[`min${k}`] += X.mins; L[`loss${k}`] += X.losses; T[`loss${k}`] += X.losses;
      }
      if (h.amb) { L.amb++; T.amb++; if (level !== 'easy') { T.ambN++; if (h.answered) { L.ans++; T.ans++; } } }
      L.hunts += h.hunts; T.hunts += h.hunts; L.far = Math.max(L.far, h.huntFar); T.far = Math.max(T.far, h.huntFar);
      if (v) console.log(`${level} ${fac} hides vs ${foe} ${map} s${seed}: ${ok ? 'ok' : 'FAIL'} hide ${JSON.stringify(h)} control ${JSON.stringify(c)}`);
    }
    const f = (x) => (x / L.n).toFixed(1);
    console.log(`${level.padEnd(6)} ${fac.padEnd(5)} hides vs ${foe.padEnd(5)}: computer won ${L.wonH}/${L.wonC} of ${L.n} (hiding/control), lost ${L.lostH}/${L.lostC}, ${f(L.minH)}/${f(L.minC)} min, losses at the pickets ${f(L.lossH)}/${f(L.lossC)}; ambushed ${L.amb}, answered ${L.ans}${bait ? `, hunts ${f(L.hunts)} per game, farthest ${L.far} tiles` : ''}`);
  }
  const f = (x) => (x / T.n).toFixed(1);
  console.log(`total: ${T.pass}/${T.n} pass; the computer won ${T.wonH}/${T.wonC} (hiding/control), lost ${T.lostH}/${T.lostC}, ${f(T.minH)}/${f(T.minC)} min; losses at the pickets ${f(T.lossH)}/${f(T.lossC)} per game; ambushed ${T.amb}, answered ${T.ans}/${T.ambN} (Normal; Easy never answers)${bait ? `; hunts ${f(T.hunts)} per game, farthest ${T.far} tiles from home` : ''}`);
  for (const b of bad) console.log(`FAIL ${b}`);
  process.exitCode = T.pass === T.n ? 0 : 1;
}
