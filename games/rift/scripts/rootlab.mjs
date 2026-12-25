// Rootmaw lab (Deep Tier M7, docs/ADVANCED.md 11.3 row M7, 4.2). Pure sim on open ground, Hard's unit tactics and
// pinnacle powers on both sides (the Rootmaw's Shed Thorns by the computer's rule and by its own trigger).
//   node scripts/rootlab.mjs [--seeds 1-12]
// For each opposing army (Forge Walkers, Lumen Lancers) and each kit setting (Drain and Shed Thorns on, Drain off,
// Shed Thorns off, both off): a Rootmaw alone against the army's units of equal value, and a Rootmaw with 6 Spitters
// against an equal-value army. Prints the Rootmaw side's wins, the health it drained back and the thorn casts.
// Reading (no fixed gate in the plan): the Rootmaw alone should lose to equal value of the units that answer armour
// (Walkers, Lancers) with its kit on, and its kit should move its escorted fights by a few wins, not decide them.
import { createGame, applyCommand, step, _test, TYPES } from '../src/sim/game.js';
import { newAi, tacticsOnly, powersOnly } from '../src/sim/ai.js';
import { TILE, sec } from '../src/sim/math.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const [s0, s1] = opt('--seeds', '1-12').split('-').map(Number);
const seeds = []; for (let s = s0; s <= (s1 || s0); s++) seeds.push(s);
const at = (n) => n * TILE + TILE / 2;
const value = (t) => TYPES[t].cost.ore + TYPES[t].cost.flux;
const DRAIN = TYPES.t_rootmaw.weapon.drain;

function arenaGame(seed, foe) {
  const g = createGame({ seed, map: 'winds', tech: 'deep', players: [{ name: 'P0', faction: 'thorn', team: 0 }, { name: 'P1', faction: foe, team: 1 }] });
  for (const e of g.ents) if (!e.dead && e.orders) _test.kill(g, e, -1);
  g.ents = g.ents.filter((e) => !e.dead);
  for (const [id, e] of g.byId) if (e.dead) g.byId.delete(id);
  _test.recount(g);
  return { g, X: Math.floor(g.map.w / 2) - 12, Y: Math.floor(g.map.h / 2) - 6 };
}
const alive = (g, seat) => g.ents.filter((e) => !e.dead && e.owner === seat && e.orders && TYPES[e.t].weapon);

function fight(seed, foe, ft, escort, drain, shed) {
  TYPES.t_rootmaw.weapon.drain = drain ? DRAIN : 0;
  const { g, X, Y } = arenaGame(seed, foe);
  const sp = (t, s, x, y) => _test.spawnUnit(g, t, s, at(x), at(y));
  const R = sp('t_rootmaw', 0, X + 2, Y + 6);
  const mine = [R];
  if (escort) for (let i = 0; i < 6; i++) mine.push(sp('t_spitter', 0, X + 1, Y + 3 + i));
  let budget = mine.reduce((v, e) => v + value(e.t), 0);
  const army = [];
  while (budget >= value(ft) / 2) { army.push(sp(ft, 1, X + 20 + (army.length % 3), Y + 3 + Math.floor(army.length / 3) * 1.5)); budget -= value(ft); }
  _test.recount(g);
  const ais = [newAi('hard', seed, 0), newAi('hard', seed, 1)];
  for (const [s, tx] of [[0, X + 22], [1, X + 2]]) Object.assign(ais[s].mem, { init: true, mode: 'attack', tx: at(tx), ty: at(Y + 6), rx: at(tx), ry: at(Y + 6), st: 0, pend: [] });
  applyCommand(g, 0, { t: 'attack', ids: mine.map((e) => e.id), x: at(X + 22), y: at(Y + 6) });
  applyCommand(g, 1, { t: 'attack', ids: army.map((e) => e.id), x: at(X + 2), y: at(Y + 6) });
  let healed = 0, casts = 0, last = R.hp;
  for (let t = 0; t < sec(120); t++) {
    if (!shed) (R.ready ||= {}).shed = 1e9;
    step(g);
    for (const ev of g.events) if (ev.k === 'cast' && ev.ab === 'shed') casts++;
    if (!R.dead && R.hp > last) healed += R.hp - last;
    last = R.hp;
    if (t % 10 === 0) for (const s of [0, 1]) { tacticsOnly(g, s, ais[s], (c) => applyCommand(g, s, c)); powersOnly(g, s, ais[s], (c) => applyCommand(g, s, c)); }
    if (!alive(g, 0).length || !alive(g, 1).length) break;
  }
  TYPES.t_rootmaw.weapon.drain = DRAIN;
  const a = alive(g, 0).length, b = alive(g, 1).length;
  return { win: a && !b ? 1 : 0, loss: b && !a ? 1 : 0, healed, casts };
}

console.log(`Rootmaw lab: open ground, Hard tactics and powers both sides, seeds ${s0}-${s1 || s0} (wins-losses, health regained by drain and regeneration, Shed Thorns casts)`);
for (const [foe, ft] of [['forge', 'f_walker'], ['lumen', 'l_lancer']]) {
  for (const escort of [false, true]) {
    const cells = [];
    for (const [name, drain, shed] of [['kit on', 1, 1], ['no Drain', 0, 1], ['no Shed', 1, 0], ['both off', 0, 0]]) {
      let w = 0, l = 0, h = 0, c = 0;
      for (const seed of seeds) { const r = fight(seed, foe, ft, escort, drain, shed); w += r.win; l += r.loss; h += r.healed; c += r.casts; }
      cells.push(`${name} ${w}-${l} (healed ${Math.round(h / seeds.length)}, thorns ${c})`);
    }
    console.log(`  ${escort ? 'Rootmaw + 6 Spitters' : 'Rootmaw alone'} vs ${TYPES[ft].name}s: ${cells.join('; ')}`);
  }
}
