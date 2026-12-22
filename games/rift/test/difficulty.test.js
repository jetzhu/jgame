// Campaign difficulty levels (docs/CAMPAIGN.md 4.18): the computer player's uptime and decision keys, automatic
// workers, and the levels' modifiers on the target card and in the setup. Hard is the campaign of 9.3, unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, hashGame, applyCommand, findPlacement, TYPES, FACTIONS, TILE } from '../src/sim/game.js';
import { newAi, AI_PERIOD } from '../src/sim/ai.js';
import { sec } from '../src/sim/math.js';
import { buildBattle, fixtureState, strength } from '../src/campaign/setup.js';
import { DIFFICULTY, LEVELS, COMMANDS, levelOf, lowerLevel } from '../src/campaign/map.js';

const duel = (tune0, extra = {}) => ({
  seed: 11, map: 'duel',
  players: [{ name: 'A', faction: 'forge', ai: 'normal', team: 0 }, { name: 'B', faction: 'thorn', ai: 'normal', team: 1 }],
  scenario: { seats: [tune0 ? { aiTune: tune0, ...extra } : { ...extra }, null] }, ...(extra.top || {}),
});
const play = (setup, ticks, each) => {
  const g = createGame(setup);
  while (!g.over && g.tick < ticks) { const t = g.tick; step(g); if (each) each(g, t); }
  return g;
};
const prods = (g, seat) => g.ents.filter((e) => !e.dead && e.owner === seat && e.done && e.queue && TYPES[e.t].trains.length && !TYPES[e.t].tags.includes('hub'));
const workers = (g, seat) => g.ents.filter((e) => !e.dead && e.owner === seat && TYPES[e.t].tags.includes('worker')).length;

// ---------------------------------------------------------------- the computer player's levers (ai.js)

test('uptime and decision keys: at their defaults nothing changes, and nothing is drawn from the random stream', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    const lv = newAi(level, 1, 0).lv;
    assert.deepEqual([lv.period, lv.prodUp, lv.workUp], [AI_PERIOD[level], 100, 100], level);
  }
  const plain = play(duel(null), sec(360));
  const defaults = play(duel({ period: 10, prodUp: 100, workUp: 100 }), sec(360));
  assert.equal(hashGame(defaults), hashGame(plain), 'explicit defaults play the same game');
  // out of range values are clamped to their own range
  const c = newAi('normal', 1, 0, { period: 0, prodUp: 400, workUp: -5 }).lv;
  assert.deepEqual([c.period, c.prodUp, c.workUp], [1, 100, 1]);
});

test('period: the computer player decides only every `period` ticks', () => {
  const at = [];
  let q = 0;
  play(duel({ period: 30 }), sec(120), (g, t) => {
    const n = g.ents.filter((e) => e.owner === 0 && e.queue).reduce((s, e) => s + e.queue.length, 0);
    if (n > q) at.push(t);
    q = n;
  });
  assert.ok(at.length > 5, 'it trains');
  for (const t of at) assert.equal(t % 30, 0, `a queue grew on tick ${t}`);
});

test('prodUp / workUp: production and workers idle as asked, deterministically, in integers', () => {
  const busy = (tune) => {
    let on = 0, all = 0;
    const g = play(duel(tune), sec(600), (gg) => { for (const p of prods(gg, 0)) { all++; if (p.queue.length) on++; } });
    return { pct: Math.round((100 * on) / Math.max(1, all)), g };
  };
  const full = busy(null), half = busy({ prodUp: 50 });
  assert.ok(half.pct < full.pct - 15, `busy ${half.pct}% at prodUp 50 against ${full.pct}%`);
  const w = (tune) => workers(play(duel(tune), sec(240)), 0);
  assert.ok(w({ workUp: 40 }) < w(null), 'fewer workers at 4:00 with workUp 40');
  // the idle memory is plain integers, and the same tuned game plays the same twice
  const tune = { period: 30, prodUp: 65, workUp: 65, retreat: false };
  const a = play(duel(tune), sec(420)), b = play(duel(tune), sec(420));
  assert.equal(hashGame(a), hashGame(b));
  const mem = a.players[0].ai.mem;
  for (const [k, v] of Object.entries(mem.idle || {})) assert.ok(Number.isInteger(+k) && Number.isInteger(v), `${k}: ${v}`);
});

// ---------------------------------------------------------------- automatic workers (game.js)

test('autoWorkers: the main base trains workers up to the count, and they mine, with nobody at the controls', () => {
  const human = (auto, pre) => ({
    seed: 5, map: 'duel',
    players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'thorn', team: 1 }],
    scenario: { seats: [{ ore: 600, ...(auto ? { autoWorkers: auto } : {}), ...(pre ? { pre } : {}) }, null] },
  });
  const off = play(human(0), sec(180));
  assert.equal(workers(off, 0), 8, 'off: nothing is trained');
  const g = play(human(12, ['f_supply']), sec(180));
  assert.equal(workers(g, 0), 12);
  const ws = g.ents.filter((e) => e.owner === 0 && e.t === 'f_worker');
  assert.ok(ws.every((w) => w.orders[0] && w.orders[0].k === 'gather'), 'every worker mines');
  assert.equal(g.players[0].autoW, 12);
  // a rally point on the ground does not take new workers off the ore
  const g2 = createGame(human(10));
  const hub = g2.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
  hub.rally = { x: hub.x, y: hub.y - 2000, target: 0 };
  while (g2.tick < sec(120)) step(g2);
  const fresh = g2.ents.filter((e) => e.owner === 0 && e.t === 'f_worker' && e.id > hub.id + 8);
  assert.ok(fresh.length >= 2 && fresh.every((w) => w.orders[0] && w.orders[0].k === 'gather'));
  // the hub alone (15 supply): they stop with 3 supply free for the army (they go on once the player builds supply)
  const room = createGame(human(18));
  while (room.tick < sec(180)) step(room);
  assert.equal(workers(room, 0), 12);
  assert.equal(room.players[0].supplyCap - room.players[0].supply, 3);
  // a main hub being dismantled is passed over: the seat's other finished hub trains instead
  const two = createGame(human(18, ['f_supply']));
  const main = two.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
  const [tx, ty] = findPlacement(two, 0, 'f_hub', Math.floor(main.x / TILE) + 9, Math.floor(main.y / TILE), 10, 1);
  const builder = two.ents.find((e) => e.owner === 0 && e.t === 'f_worker');
  two.players[0].ore = 2000;
  applyCommand(two, 0, { t: 'build', ids: [builder.id], type: 'f_hub', tx, ty });
  let other = null;
  while (two.tick < sec(150) && !(other && other.done)) { step(two); other = two.ents.find((e) => e.owner === 0 && e.t === 'f_hub' && e !== main); }
  assert.ok(other && other.done, 'a second hub is built');
  main.salv = 1e6; // being dismantled (never finishes here)
  main.queue.length = 0;
  const n0 = workers(two, 0), t0 = two.tick;
  let trained = false;
  while (two.tick < t0 + sec(40)) { step(two); assert.equal(main.queue.length, 0); if (other.queue.length) trained = true; }
  assert.ok(trained && workers(two, 0) > n0, 'the second hub trains the workers');
  // Thornkin too, and a kit value out of range is clamped
  const t = play({ ...human(0), players: [{ name: 'A', faction: 'thorn', team: 0 }, { name: 'B', faction: 'forge', team: 1 }], scenario: { seats: [{ ore: 600, autoWorkers: 99 }, null] } }, sec(30));
  assert.equal(t.players[0].autoW, 40);
  assert.ok(workers(t, 0) > 8);
  void FACTIONS;
});

test('autoWorkers on Easy: the first battle, with nobody at the controls, still has supply free for the army at 3:00', () => {
  const { setup } = buildBattle(fixtureState({ level: 'easy' }), { op: 'assault', sys: 'pale' });
  assert.ok(setup.scenario.seats[0].autoWorkers > 0 && !setup.players[0].ai);
  const g = play(setup, sec(180));
  const pl = g.players[0];
  assert.ok(workers(g, 0) > setup.scenario.seats[0].workers, 'workers were trained');
  assert.ok(pl.supplyCap - pl.supply >= 3, `supply ${pl.supply}/${pl.supplyCap}`);
});

// ---------------------------------------------------------------- the levels in the modifier list (setup.js)

const N = ['cinder', 'tallow', 'brink', 'sunder', 'rootfall'];
const at = (level, opts, op) => buildBattle(fixtureState({ ...opts, level }), op);
const rows = (card, seat, src) => card.why.filter((m) => m.seat === seat && m.src === src);

test('levels: Hard is the campaign of 9.3, with no difficulty row and no new tuning', () => {
  assert.deepEqual(LEVELS, ['easy', 'standard', 'hard']);
  assert.equal(levelOf({}), 'hard', 'a state that names no level (fixtures, old saves) is Hard');
  assert.equal(lowerLevel('hard', 'easy'), 'easy');
  assert.equal(lowerLevel(null, 'standard'), 'standard');
  const H = DIFFICULTY.hard;
  assert.deepEqual([H.shift, H.cut, H.towerCut, H.tune, H.firstMin, H.you, H.autoWorkers, H.speed], [0, 0, 0, null, 0, null, 0, 1]);
  const op = { op: 'assault', sys: 'deepbriar' };
  const { card, setup } = at('hard', { hold: [...N, 'gate'], bloom: 1, gather: 3 }, op);
  assert.equal(card.why.filter((m) => m.src === 'difficulty').length, 0);
  assert.equal(setup.scenario.client.speed, undefined);
  assert.equal(setup.scenario.seats[0].autoWorkers, undefined);
  for (const k of ['period', 'prodUp', 'workUp']) assert.equal(k in (setup.scenario.seats[1].aiTune || {}), false, k);
  assert.equal(card.command, 'Apex');
});

test('levels: Easy and Standard take from the enemy, and the card shows each lever as a row', () => {
  const op = { op: 'assault', sys: 'deepbriar' };
  const opts = { hold: [...N, 'gate'], bloom: 1, gather: 3 };
  const H = at('hard', opts, op), S = at('standard', opts, op), E = at('easy', opts, op);
  // strengths fall level by level; the card's sum is the setup's kit
  assert.ok(E.card.them.strength < S.card.them.strength && S.card.them.strength < H.card.them.strength);
  for (const B of [H, S, E]) {
    const k = B.setup.scenario.seats[1];
    assert.equal(strength(k), B.card.them.strength);
  }
  // Easy: one step down the Command ladder, slower, later, a quarter less, half the towers, the Gathering capped
  assert.equal(E.card.command, COMMANDS[2].name);
  const tune = E.setup.scenario.seats[1].aiTune;
  assert.deepEqual([tune.period, tune.prodUp, tune.workUp], [DIFFICULTY.easy.tune.period, DIFFICULTY.easy.tune.prodUp, DIFFICULTY.easy.tune.workUp]);
  assert.ok(tune.first >= DIFFICULTY.easy.firstMin);
  const cut = rows(E.card, 1, 'difficulty');
  assert.equal(cut.length, 1);
  assert.ok(cut[0].ore < 0 && cut[0].flux < 0 && cut[0].units.every(([, n]) => n < 0) && cut[0].drop.length > 0);
  assert.match(cut[0].label, new RegExp(`^Easy: ${DIFFICULTY.easy.cut}% less`));
  // the Gathering: Easy does not count it, Standard counts one turn's ore and no Thrasher, Hard adds both
  const gRows = (B) => B.card.why.filter((m) => m.src === 'gathering');
  assert.equal(E.card.them.gather, 0);
  assert.deepEqual(gRows(E).map((m) => [m.label, m.ore | 0, m.units || null]), [['the Gathering, 3 of 3 (Easy: does not count)', 0, null]]);
  assert.equal(S.card.them.gather, 1);
  assert.deepEqual(gRows(S).map((m) => [m.label, m.ore, m.units || null]), [['the Gathering, 3 of 3 (Standard: counts as 1, its ore, no Thrashers)', 50, null]]);
  assert.equal(H.card.them.gather, 3);
  assert.equal(gRows(H).length, 2);
  assert.ok(E.card.them.towers < H.card.them.towers);
  const sec = (t) => String(t / 20).replace(/\.0$/, '');
  assert.equal(rows(E.card, 1, 'command')[0].label,
    `Elite (normal), can attack from 7:00; Easy: an Apex commander, playing as Elite; Easy: decides every ${sec(DIFFICULTY.easy.tune.period)} s, builds ${DIFFICULTY.easy.tune.prodUp}% of the time, at most ${DIFFICULTY.easy.tune.maxProd} army structures`);
  // Standard: no step down, but no commander above Elite; slower to decide and build, a fifth less
  assert.equal(S.card.command, 'Elite');
  assert.match(rows(S.card, 1, 'command')[0].label, /Standard: an Apex commander, playing as Elite/);
  assert.equal(S.setup.scenario.seats[1].aiTune.prodUp, DIFFICULTY.standard.tune.prodUp);
  assert.match(rows(S.card, 1, 'difficulty')[0].label, new RegExp(`^Standard: ${DIFFICULTY.standard.cut}% less`));
  assert.equal(at('standard', { hold: ['cinder'] }, { op: 'assault', sys: 'pale' }).card.command, 'Organised', 'Standard steps nobody below Elite down');
  // the level travels with the card and the battle
  assert.deepEqual([E.card.level, E.setup.scenario.client.level, S.card.level, H.card.level], ['easy', 'easy', 'standard', 'hard']);
});

test('levels: Easy helps you (the old Assist, automatic workers, ¾ speed) and the marks follow', () => {
  const op = { op: 'assault', sys: 'pale' };
  const H = at('hard', {}, op), E = at('easy', {}, op), S = at('standard', {}, op);
  const mine = rows(E.card, 0, 'difficulty');
  assert.deepEqual(mine.map((m) => [m.ore || 0, (m.pre || []).join(), m.auto || 0]), [[200, '', 0], [0, 'f_turret', 0], [0, '', DIFFICULTY.easy.autoWorkers]]);
  assert.equal(E.card.you.strength, H.card.you.strength + 200 + TYPES.f_turret.cost.ore + TYPES.f_turret.cost.flux);
  assert.equal(E.setup.scenario.seats[0].autoWorkers, DIFFICULTY.easy.autoWorkers);
  assert.equal(E.setup.scenario.client.speed, 0.75);
  assert.equal(rows(S.card, 0, 'difficulty').length, 0, 'Standard gives you nothing extra');
  // Pale Ford's Organised commander plays as Scattered on Easy
  assert.deepEqual([H.card.command, S.card.command, E.card.command], ['Organised', 'Organised', 'Scattered']);
  assert.ok(E.card.threat.marks <= S.card.threat.marks && S.card.threat.marks <= H.card.threat.marks);
  // a landing camp is a step down too, and the second road at Marrow Gate keeps its column instead of the turret
  const D = at('easy', { hold: ['cinder', 'tallow'], bloom: 1, strikes: [{ src: 'brink', tgt: 'cinder', S: 2 }] }, { op: 'defend', sys: 'cinder' });
  assert.equal(D.card.command, 'Scattered');
  const G = at('easy', { hold: [...N, 'pale', 'narrows'], bloom: 1 }, { op: 'assault', sys: 'gate' });
  assert.ok(rows(G.card, 0, 'column').length === 1 && !G.setup.scenario.seats[0].pre.includes('f_turret'));
});

test('levels: the measured overrides of 4.8 belong to Hard; other levels key their own battles', () => {
  const op = { op: 'assault', sys: 'cinder' };
  const opts = { lost: ['cinder'], bloom: 1 };
  assert.equal(at('hard', opts, op).card.threat.override, true);
  for (const level of ['standard', 'easy']) {
    const c = at(level, opts, op).card;
    assert.equal(c.threat.override, false, level);
    assert.ok(c.key.endsWith(`/${level}`), c.key);
  }
  assert.ok(!at('hard', opts, op).card.key.endsWith('/hard'));
});

test('levels: every level builds every measured battle without a skipped scenario entry', async () => {
  const { ROWS } = await import('../scripts/campaignsim.mjs');
  for (const level of LEVELS) {
    for (const r of ROWS) {
      const { setup } = buildBattle(fixtureState({ ...r.opts, level }), r.op);
      const g = createGame(setup);
      assert.equal(g.scenarioSkipped, 0, `${level} ${r.id}`);
    }
  }
});
