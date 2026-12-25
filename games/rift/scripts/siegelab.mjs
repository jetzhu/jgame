// Siege labs (Deep Tier M6, docs/ADVANCED.md 11.3 row M6, 5.4, 7.2). Pure sim, no computer players unless named.
//   node scripts/siegelab.mjs open   [--seeds 1-12]  open ground: each siege unit (a group of 4, the Heliostats
//        unfolded where they stand) against an equal-value mobile army of each faction's line units (attack-move into
//        each other on an empty arena, Hard's unit tactics on both sides). Gate: no siege unit wins (its share of
//        wins at most 50 % against every army)
//   node scripts/siegelab.mjs line   [--seeds 1-12]  a tower line: 3 siege units of each faction against 4 towers of
//        each faction (3 tiles apart) with 2 workers repairing; gate: the line falls in every run, the siege units
//        never take a tower's fire (all fire from outside its reach), and the time. --orders: no computer pass, each
//        siege unit is given an attack order on the nearest standing tower, as a player would (the Heliostat walks
//        into reach and unfolds by itself on that order)
//   node scripts/siegelab.mjs helio  [--seeds 1-12]  (M7) the computer's Heliostat at a tower: 3 Heliostats and 4 Wardens
//        attack-move at a structure behind a tower; unfoldings inside the tower's reach (gate: none), Heliostats hurt
//   node scripts/siegelab.mjs dodge  [--seeds 1-12]  Hard's dodge rate: 3 Breakers (with and without Fast Fuses)
//        shell a squad of 8 Riflemen, 8 Spitters or 8 Lancers holding its post for 12 s, with a Hard computer's dodge passes;
//        prints the share of units under a marker at fire time that were outside it when it landed, with dodging on
//        and off, and the damage taken
import { createGame, applyCommand, step, refreshTypes, _test, TYPES, FACTIONS } from '../src/sim/game.js';
import { newAi, tacticsOnly, dodgeOnly, utilityOnly } from '../src/sim/ai.js';
import { TILE, TPS, sec } from '../src/sim/math.js';

const args = process.argv.slice(2);
const mode = args[0] || 'open';
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const [s0, s1] = opt('--seeds', '1-12').split('-').map(Number);
const seeds = []; for (let s = s0; s <= (s1 || s0); s++) seeds.push(s);
const at = (n) => n * TILE + TILE / 2;
const value = (t) => TYPES[t].cost.ore + TYPES[t].cost.flux;

function arenaGame(seed, factions) {
  const g = createGame({ seed, map: 'winds', tech: 'deep', players: factions.map((f, i) => ({ name: `P${i}`, faction: f, team: i })) });
  for (const e of g.ents) if (!e.dead && e.orders) _test.kill(g, e, -1);
  g.ents = g.ents.filter((e) => !e.dead);
  for (const [id, e] of g.byId) if (e.dead) g.byId.delete(id);
  _test.recount(g);
  // an open block far from the starts (the middle of Wind Gap)
  const X = Math.floor(g.map.w / 2) - 12, Y = Math.floor(g.map.h / 2) - 6;
  return { g, X, Y };
}
const spawn = (g, t, seat, x, y) => { const e = _test.spawnUnit(g, t, seat, at(x), at(y)); return e; };
const alive = (g, seat) => g.ents.filter((e) => !e.dead && e.owner === seat && e.orders && TYPES[e.t].weapon);

const SIEGE = { forge: 'f_breaker', thorn: 't_sower', lumen: 'l_helio' };
const LINE = { forge: ['f_rifle', 'f_gren', 'f_walker'], thorn: ['t_skitter', 't_spitter', 't_ravager'], lumen: ['l_warden', 'l_lancer', 'l_strider'] };
const TOWER = { forge: 'f_turret', thorn: 't_spine', lumen: 'l_obelisk' };
const WORKER = { forge: 'f_worker', thorn: 't_worker', lumen: 'l_worker' };

if (mode === 'open') {
  console.log('open ground: 4 siege units against an equal-value mobile army (line units in equal value thirds), Hard tactics both sides');
  for (const sf of Object.keys(SIEGE)) for (const af of Object.keys(LINE)) {
    let wins = 0, losses = 0, draws = 0;
    for (const seed of seeds) {
      const { g, X, Y } = arenaGame(seed, [sf, af]);
      const st = SIEGE[sf];
      const sieg = [0, 1, 2, 3].map((k) => spawn(g, st === 'l_helio' ? 'l_helio_d' : st, 0, X + 2, Y + 3 + k * 1.5));
      let budget = 4 * value(st), k = 0;
      const army = [];
      while (budget >= Math.min(...LINE[af].map(value))) {
        const t = LINE[af][k % 3]; k++;
        if (value(t) > budget) continue;
        budget -= value(t);
        army.push(spawn(g, t, 1, X + 20 + (army.length % 4), Y + 2 + Math.floor(army.length / 4) * 1.2));
      }
      _test.recount(g);
      const ais = [newAi('hard', seed, 0), newAi('hard', seed, 1)];
      const go = (seat, ids, tx) => applyCommand(g, seat, { t: 'attack', ids, x: at(tx), y: at(Y + 6) });
      for (const [seat, tx] of [[0, X + 22], [1, X + 2]]) Object.assign(ais[seat].mem, { init: true, mode: 'attack', tx: at(tx), ty: at(Y + 6), rx: at(tx), ry: at(Y + 6), st: 0, pend: [] });
      go(0, sieg.filter((e) => TYPES[e.t].speed).map((e) => e.id), X + 22);
      go(1, army.map((e) => e.id), X + 2);
      let t = 0;
      for (; t < sec(120); t++) {
        step(g);
        if (t % 10 === 0) for (const s of [0, 1]) { tacticsOnly(g, s, ais[s], (c) => applyCommand(g, s, c)); if (s === 0) utilityOnly(g, s, ais[s], (c) => applyCommand(g, s, c)); }
        if (!alive(g, 0).length || !alive(g, 1).length) break;
      }
      const a = alive(g, 0).length, b = alive(g, 1).length;
      if (a && !b) wins++; else if (b && !a) losses++; else draws++;
    }
    console.log(`  ${SIEGE[sf].padEnd(9)} vs ${af.padEnd(5)} army: siege ${wins}-${losses} (${draws} unresolved), ${Math.round((wins * 100) / Math.max(1, wins + losses))} %`);
  }
} else if (mode === 'line') {
  const byOrders = process.argv.includes('--orders');
  console.log(`tower line${byOrders ? ' by player orders' : ''}: 3 siege units against 4 towers 3 tiles apart, 2 workers repairing (seconds to break the line; hits taken)`);
  for (const sf of Object.keys(SIEGE)) for (const df of Object.keys(TOWER)) {
    const times = [];
    let fell = 0, hurt = 0;
    for (const seed of seeds) {
      const { g, X, Y } = arenaGame(seed, [sf, df]);
      const tw = [0, 1, 2, 3].map((i) => _test.spawnBuilding(g, TOWER[df], 1, X + 16, Y + i * 3, true));
      const st = SIEGE[sf];
      const us = [-3, 0, 3].map((dy) => spawn(g, st, 0, X + 1, Y + 5 + dy));
      const ws = [0, 1].map((i) => spawn(g, WORKER[df], 1, X + 19, Y + 2 + i * 6));
      g.players[1].ore = 9999;
      _test.recount(g);
      const ai = newAi('normal', seed, 0);
      Object.assign(ai.mem, { init: true, mode: 'attack', tx: at(X + 16), ty: at(Y + 5), rx: at(X), ry: at(Y + 5), st: 0, pend: [] });
      // by the computer (an attack-move, Normal's unfolding) or by a player's orders (--orders: every siege unit
      // ordered onto the nearest standing tower, again whenever its target falls; the Heliostat is never unfolded by
      // hand, the attack order walks it into reach and unfolds it, M6 review)
      if (!byOrders) applyCommand(g, 0, { t: 'attack', ids: us.map((e) => e.id), x: at(X + 16), y: at(Y + 5) });
      let t = 0;
      for (; t < sec(120) && !tw.every((x) => x.dead); t++) {
        if (t % 20 === 0) for (const w of ws) if (!w.dead && !w.orders.length) { const d = tw.find((x) => !x.dead && x.hp < TYPES[x.t].hp && !(x.shakeUntil > g.tick)) || tw.find((x) => !x.dead && x.hp < TYPES[x.t].hp); if (d) applyCommand(g, 1, { t: 'repair', ids: [w.id], target: d.id }); }
        if (byOrders && t % 20 === 0) for (const u of us) {
          if (u.dead || u.orders.some((o) => o.k === 'attack' && !g.byId.get(o.target)?.dead && g.byId.get(o.target))) continue;
          const live = tw.filter((x) => !x.dead).sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y) || a.id - b.id);
          if (live.length) applyCommand(g, 0, { t: 'attack', ids: [u.id], target: live[0].id });
        }
        step(g);
        if (!byOrders && t % 10 === 0) utilityOnly(g, 0, ai, (c) => applyCommand(g, 0, c)); // the Heliostat unfolds as Normal does
      }
      if (tw.every((x) => x.dead)) { fell++; times.push(t / TPS); }
      if (us.some((u) => u.dead || u.hp + (u.sh || 0) < TYPES[u.t].hp + (TYPES[u.t].shields || 0))) hurt++;
    }
    const mean = times.length ? (times.reduce((a, b) => a + b, 0) / times.length).toFixed(1) : '-';
    console.log(`  3 ${st(sf)} vs 4 ${TOWER[df].padEnd(10)}: fell ${fell}/${seeds.length}, mean ${mean} s, siege hurt in ${hurt}`);
  }
} else if (mode === 'helio') {
  // M7 (BACKLOG, M6 review): the computer's Heliostat must not unfold inside a seen tower's reach. 3 Heliostats and 4
  // Wardens attack-move at a supply structure 6 tiles behind a tower with 4 guards (the folded walker sees both; from 11 tiles the
  // beam reaches the structure while the tower's reach still covers it); the computer's pass (Normal and Hard) unfolds
  // them. Counts unfoldings finished inside a living tower's reach, Heliostats hurt or lost, and whether the tower and
  // the structure fell in 90 s.
  console.log("Heliostat at a tower: 3 Heliostats + 4 Wardens attack-move at a supply structure 6 tiles behind a guarded tower (unfoldings inside the tower's reach / all; Heliostats hurt; lost; tower and structure down)");
  for (const lvl of ['normal', 'hard']) for (const df of Object.keys(TOWER)) {
    let inside = 0, all = 0, hurt = 0, lost = 0, down = 0;
    for (const seed of seeds) {
      const { g, X, Y } = arenaGame(seed, ['lumen', df]);
      const tw = _test.spawnBuilding(g, TOWER[df], 1, X + 16, Y + 4, true);
      const sp = _test.spawnBuilding(g, FACTIONS[df].supply, 1, X + 22, Y + 4, true);
      const hs = [-2, 0, 2].map((dy) => spawn(g, 'l_helio', 0, X + 1, Y + 5 + dy));
      const ws = [0, 1, 2, 3].map((k) => spawn(g, 'l_warden', 0, X + 3, Y + 3 + k * 1.5));
      // the tower's guard: 4 line units of the defender in front of it (they meet the escort inside the beam's dead
      // zone, so the walkers come on, and the fight drifts into the tower's reach)
      [0, 1, 2, 3].forEach((k) => spawn(g, LINE[df][k % 2], 1, X + 12, Y + 2 + k * 1.5));
      _test.recount(g);
      const ai = newAi(lvl, seed, 0);
      Object.assign(ai.mem, { init: true, mode: 'attack', tx: sp.x, ty: sp.y, rx: at(X), ry: at(Y + 5), st: 0, pend: [] });
      applyCommand(g, 0, { t: 'attack', ids: hs.concat(ws).map((e) => e.id), x: sp.x, y: sp.y });
      const reach = TYPES[TOWER[df]].weapon.range + TYPES[TOWER[df]].size[0] * TILE / 2 + TYPES.l_helio.radius;
      for (let t = 0; t < sec(90) && !(tw.dead && sp.dead); t++) {
        step(g);
        for (const ev of g.events) if (ev.k === 'mode' && ev.done && ev.t === 'l_helio_d') {
          const u = g.byId.get(ev.id);
          all++;
          if (u && !tw.dead && Math.hypot(u.x - tw.x, u.y - tw.y) <= reach) inside++;
        }
        if (t % 10 === 0) utilityOnly(g, 0, ai, (c) => applyCommand(g, 0, c));
        if (t % 40 === 0) for (const u of hs.concat(ws)) if (!u.dead && !u.orders.length) applyCommand(g, 0, { t: 'attack', ids: [u.id], x: sp.x, y: sp.y });
      }
      for (const u of hs) { if (u.dead) lost++; else if (u.hp + u.sh < TYPES[u.t].hp + TYPES[u.t].shields) hurt++; }
      if (tw.dead && sp.dead) down++;
    }
    console.log(`  ${lvl.padEnd(6)} vs ${TOWER[df].padEnd(10)}: unfoldings inside ${inside}/${all}, Heliostats hurt ${hurt} lost ${lost} of ${3 * seeds.length}, both down ${down}/${seeds.length}`);
  }
} else if (mode === 'dodge') {
  console.log('dodge rate: share of the units under a Breaker marker at fire time that are outside it when it lands');
  for (const fuses of [false, true]) for (const tf of ['forge', 'thorn', 'lumen']) {
    const res = {};
    for (const on of [true, false]) {
      let under = 0, out = 0, dmg = 0;
      for (const seed of seeds) {
        const { g, X, Y } = arenaGame(seed, ['forge', tf]);
        if (fuses) { g.players[0].up.f_fuses = 1; refreshTypes(g); }
        const sq = { forge: 'f_rifle', thorn: 't_spitter', lumen: 'l_lancer' }[tf];
        const us = [];
        for (let i = 0; i < 8; i++) { const e = spawn(g, sq, 1, X + 9 + (i % 4) * 0.7, Y + 4 + Math.floor(i / 4) * 0.7); e.orders.push({ k: 'hold' }); e.cd = 1e9; us.push(e); }
        const bs = [0, 1, 2].map((k) => spawn(g, 'f_breaker', 0, X, Y + 3 + k));
        _test.recount(g);
        const ai = newAi('hard', seed, 1, on ? {} : { dodge: 0 });
        Object.assign(ai.mem, { init: true, mode: 'defend', dx: at(X + 10), dy: at(Y + 4), rx: at(X + 10), ry: at(Y + 4), pend: [] });
        const hp0 = us.reduce((a, e) => a + e.hp + (e.sh || 0), 0);
        const watch = new Map(); // hit id -> ids under it at fire time
        applyCommand(g, 0, { t: 'attack', ids: bs.map((e) => e.id), x: at(X + 10), y: at(Y + 4) });
        for (let t = 0; t < sec(12); t++) {
          step(g);
          for (const h of g.hits) if (!watch.has(h.id)) watch.set(h.id, { h, ids: us.filter((e) => !e.dead && Math.hypot(e.x - h.x, e.y - h.y) - TYPES[e.t].radius <= h.r).map((e) => e.id) });
          for (const [id, w] of watch) if (w.h.at === g.tick && !w.done) {
            w.done = true;
            for (const uid of w.ids) { const e = g.byId.get(uid); if (!e || e.dead) continue; under++; if (Math.hypot(e.x - w.h.x, e.y - w.h.y) - TYPES[e.t].radius > w.h.r) out++; }
          }
          if (g.tick % 10 === 0 && on) dodgeOnly(g, 1, ai, (c) => applyCommand(g, 1, c));
          // the dodgers walk back to their post between shells (as the army's attack-move would bring them)
          if (g.tick % 40 === 0) for (const e of us) if (!e.dead && !e.orders.length) e.orders.push({ k: 'hold' });
        }
        dmg += hp0 - us.reduce((a, e) => a + (e.dead ? 0 : e.hp + (e.sh || 0)), 0);
      }
      res[on] = { under, out, dmg };
    }
    const r = (x) => `${Math.round((x.out * 100) / Math.max(1, x.under))} % (${x.out}/${x.under}), damage ${x.dmg}`;
    console.log(`  ${fuses ? 'Fast Fuses' : 'plain     '} vs ${tf.padEnd(5)}: dodging ${r(res.true)}; without ${r(res.false)}`);
  }
}
function st(f) { return SIEGE[f].padEnd(9); }
