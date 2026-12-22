// Computer players: they win against an idle side, AI-vs-AI games end, Hard beats Easy, a 4-player FFA runs, and
// eight computers start an economy on every 8-player map.
// Seeds and matchups are fixed (the simulation is deterministic), chosen to keep this file well under a minute.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, TYPES, _test } from '../src/sim/game.js';
import { MAP_IDS, MAP_INFO } from '../src/sim/maps.js';

const MIN = 1200; // ticks per game minute

function play(setup, maxTicks) {
  const g = createGame(setup);
  while (!g.over && g.tick < maxTicks) step(g);
  return g;
}
const p = (faction, ai = null) => ({ name: `${faction}:${ai || 'idle'}`, faction, ai });
const fmt = (g) => `${g.players.map((x) => x.name).join(' vs ')} ended=${g.over} winner=${g.winner} at ${Math.floor(g.tick / MIN)}m`;
const isWorker = (e) => TYPES[e.t].tags.includes('worker');

/** every number in the lockstep state that is not an integer (AI memory, economy, unit positions and health) */
function nonIntegers(g) {
  const bad = [];
  const walk = (v, path) => {
    if (typeof v === 'number') { if (!Number.isInteger(v)) bad.push(`${path}=${v}`); return; }
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) { for (const k of Object.keys(v)) walk(v[k], `${path}.${k}`); return; }
    bad.push(`${path}: ${typeof v} ${v && v.constructor && v.constructor.name}`);
  };
  for (const pl of g.players) walk(pl.ai, `players[${pl.seat}].ai`);
  for (const pl of g.players) for (const k of ['ore', 'flux', 'supply', 'supplyCap']) walk(pl[k], `players[${pl.seat}].${k}`);
  for (const e of g.ents) for (const k of ['x', 'y', 'hp', 'sh', 'cd']) walk(e[k], `ent${e.id}.${k}`);
  return bad;
}

test('each faction\'s Normal AI beats an idle opponent on duel within 12 minutes', () => {
  const idle = { forge: 'thorn', thorn: 'lumen', lumen: 'forge' };
  for (const f of ['forge', 'thorn', 'lumen']) {
    const g = play({ seed: 11, map: 'duel', players: [p(f, 'normal'), p(idle[f])] }, 12 * MIN);
    assert.ok(g.over && g.winner === 0, fmt(g));
  }
});

test('AI-vs-AI games end with a winner within 25 minutes', () => {
  const games = [
    [1, 'forge', 'thorn'],
    [2, 'thorn', 'lumen'],
    [3, 'lumen', 'forge'],
  ];
  for (const [seed, a, b] of games) {
    const g = play({ seed, map: 'duel', players: [p(a, 'normal'), p(b, 'normal')] }, 25 * MIN);
    assert.ok(g.over && g.winner >= 0, fmt(g));
  }
});

test('Hard beats Easy in most seeds', () => {
  const games = [
    [1, p('forge', 'hard'), p('thorn', 'easy'), 0],
    [2, p('lumen', 'easy'), p('thorn', 'hard'), 1],
    [3, p('lumen', 'hard'), p('forge', 'easy'), 0],
    [4, p('forge', 'easy'), p('lumen', 'hard'), 1],
    [5, p('thorn', 'hard'), p('thorn', 'easy'), 0],
  ];
  let wins = 0;
  const log = [];
  for (const [seed, a, b, hard] of games) {
    const g = play({ seed, map: 'duel', players: [a, b] }, 20 * MIN);
    if (g.over && g.winner === hard) wins++;
    log.push(fmt(g));
  }
  assert.ok(wins >= 4, `Hard won ${wins}/5:\n${log.join('\n')}`);
});

test('4-player free-for-all on winds runs; every AI builds an economy and an army; state stays integral', () => {
  const g = createGame({ seed: 5, map: 'winds', players: [p('forge', 'normal'), p('thorn', 'hard'), p('lumen', 'normal'), p('forge', 'easy')] });
  while (!g.over && g.tick < 7 * MIN) step(g);
  for (const pl of g.players) {
    if (!pl.alive) continue;
    assert.ok(pl.stats.structuresBuilt >= 5, `${pl.name} built ${pl.stats.structuresBuilt} structures`);
    assert.ok(pl.stats.unitsBuilt >= 10, `${pl.name} trained ${pl.stats.unitsBuilt} units`);
  }
  // AI memory must be plain integers/strings/booleans (it is part of the lockstep state)
  assert.deepEqual(nonIntegers(g), []);
});

// a short smoke game per 8-player map (full games and their timing: scripts/aimatch.mjs, docs/TEST_PLAN.md)
for (const map of MAP_IDS.filter((id) => MAP_INFO[id].players === 8)) {
  test(`8 computer players on ${map}: every one mines, builds and trains in the first minute; state stays integral`, () => {
    const levels = ['normal', 'easy', 'hard', 'normal'];
    const g = createGame({ seed: 3, map, players: Array.from({ length: 8 }, (_, i) => p(['forge', 'thorn', 'lumen'][i % 3], levels[i % 4])) });
    for (let i = 0; i < MIN; i++) step(g);
    assert.equal(g.over, false);
    for (const pl of g.players) {
      assert.ok(pl.alive, `${pl.name} alive`);
      assert.ok(pl.stats.ore >= 300, `${pl.name} mined ${pl.stats.ore} ore`);
      assert.ok(pl.stats.structuresBuilt >= 2, `${pl.name} built ${pl.stats.structuresBuilt} structures`);
      assert.ok(pl.stats.unitsBuilt >= 2, `${pl.name} trained ${pl.stats.unitsBuilt} units`);
    }
    assert.deepEqual(nonIntegers(g), []);
  });
}

test('AI decisions are deterministic', () => {
  const setup = { seed: 9, map: 'duel', players: [p('thorn', 'hard'), p('lumen', 'normal')] };
  const run = () => {
    const g = createGame(setup);
    for (let i = 0; i < 4 * MIN && !g.over; i++) step(g);
    return [g.tick, hashGame(g), JSON.stringify(g.players.map((x) => x.ai.mem))];
  };
  assert.deepEqual(run(), run());
});

test('the AI puts idle workers back to work', () => {
  const g = createGame({ seed: 2, map: 'duel', players: [p('lumen', 'normal'), p('forge')] });
  for (let i = 0; i < 400; i++) step(g);
  const ws = g.ents.filter((e) => e.owner === 0 && isWorker(e));
  applyCommand(g, 0, { t: 'stop', ids: ws.map((w) => w.id) });
  for (let i = 0; i < 60; i++) step(g);
  const idle = ws.filter((w) => !w.dead && w.orders.length === 0);
  assert.equal(idle.length, 0);
});

test('a Forge AI resumes a construction site whose builder died', () => {
  const g = createGame({ seed: 4, map: 'duel', players: [p('forge', 'normal'), p('thorn')] });
  let site = null;
  for (let i = 0; i < 3 * MIN && !site; i++) {
    step(g);
    site = g.ents.find((e) => e.owner === 0 && !e.dead && e.queue && !e.done && e.prog > 0);
  }
  assert.ok(site, 'a site was started');
  const builders = () => g.ents.filter((e) => !e.dead && e.owner === 0 && e.orders && e.orders.some((o) => o.k === 'build' && o.site === site.id));
  for (const b of builders()) _test.kill(g, b, -1);
  assert.equal(builders().length, 0);
  for (let i = 0; i < 40 * 20 && !site.done; i++) step(g);
  assert.ok(site.done && !site.dead, 'the site was finished by another engineer');
});

test('a computer player can take over an idle seat mid-game', () => {
  const g = createGame({ seed: 6, map: 'duel', players: [p('thorn'), p('lumen')] });
  for (let i = 0; i < MIN; i++) step(g);
  applyCommand(g, -1, { t: 'ai', seat: 1, level: 'normal' });
  const before = g.players[1].stats.structuresBuilt;
  for (let i = 0; i < 3 * MIN; i++) step(g);
  assert.ok(g.players[1].stats.structuresBuilt >= before + 3);
  assert.ok(g.players[1].stats.unitsBuilt >= 5);
  assert.equal(g.players[0].stats.structuresBuilt, 0, 'the idle seat stays idle');
});
