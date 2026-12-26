// Chapter 2 battle smoke test (docs/CHAPTER2.md 11.5 campaign2-battles): createGame on every Chapter 2 battle of the P0
// table, step about 1,200 ticks (and 600 past its last scripted command) with Easy, Normal and Hard enemy seats and the
// stand-in in your seat, catching AI exceptions (whole battles: campaign2-battles-full.test.js) (an exception in aiThink freezes clients, ADVANCED.md 7.1); the goal state, the tagged health and the goal
// record stay integer-only (the determinism walker's rule).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step } from '../src/sim/game.js';
import { goalState, taggedHp, eventTags } from '../src/sim/goal.js';
import { ROWS, rowBattle } from '../scripts/campaignsim2.mjs';
import { fixtureState2, buildBattle } from '../src/campaign/ch2/setup.js';

const TICKS = 1200;
/** a battle runs at least TICKS, and 600 ticks past its last scripted command (Chalk Sound's Heliostat unfolds at 6000) */
const ticksOf = (setup) => Math.max(TICKS, ...(setup.scenario.cmds || []).map(([t]) => t + 600));

/** paths of numbers that are not integers (and of NaN or Infinity) in a plain value */
function floats(v, path = '$', out = []) {
  if (typeof v === 'number') { if (!Number.isInteger(v)) out.push(path); }
  else if (Array.isArray(v)) v.forEach((x, i) => floats(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) floats(v[k], `${path}.${k}`, out);
  return out;
}

/**
 * The battle kinds the P0 table does not cover, so that every kind of Chapter 2 battle is created and stepped: the
 * Lattice and Board landing camps (a Cantor at Draw 1; the firebase's Breakers at S 2 or more), a Compact host beside
 * you, Storm the Crown with both Compacts (Burl's brood and Orune's host with its Gloriole) and with the militia and
 * the Detachment, the Thornkin camp's Sowers at hunger 2.
 */
const EXTRA = [
  { id: 'defend-lattice', fx: { turn: 8, hold: ['cullet', 'plumb'], dark: ['chalk'], draw: 1, hostile: true, strikes: [{ power: 'L', src: 'mirror', tgt: 'chalk', S: 2 }] }, op: { op: 'defend', sys: 'chalk' } },
  { id: 'defend-board', fx: { turn: 12, hold: ['cullet', 'plumb'], dark: ['gall'], board: 'mutiny', draw: 3, strikes: [{ power: 'B', src: 'ladder', tgt: 'gall', S: 3 }] }, op: { op: 'defend', sys: 'gall' } },
  { id: 'defend-brambles', fx: { turn: 8, hold: ['cullet', 'plumb'], draw: 2, strikes: [{ src: 'quill', tgt: 'cullet', S: 2 }] }, op: { op: 'defend', sys: 'cullet' } },
  { id: 'host-burl', fx: { turn: 11, hold: ['cullet', 'plumb'], dark: ['gall'], board: 'mutiny', compacts: ['burl'] }, op: { op: 'assault', sys: 'ladder', host: 'burl' } },
  { id: 'storm-compacts', fx: { turn: 13, hold: ['plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', compacts: ['burl', 'orune'], patience: 100 }, op: { op: 'assault', sys: 'crown', patience: true } },
  { id: 'storm-militia', fx: { turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny' }, op: { op: 'assault', sys: 'crown', join: true }, more: (s) => { s.detachment.at = 'gall'; } },
];

function stepAll(id, setup, ai) {
  const s = structuredClone(setup);
  s.players[0].ai = 'normal';
  s.scenario.seats[0].aiTune = { casts: 1, tier: 3 };
  for (const p of s.players) if (p.team === 1) p.ai = ai;
  const g = createGame(s);
  assert.equal(g.scenarioSkipped, 0, id);
  const seen = new Set();
  try {
    const end = ticksOf(setup);
    while (g.tick < end && !g.over) { step(g); eventTags(g, g.events, 0, seen); }
  } catch (e) {
    assert.fail(`${id} (${ai}): exception at tick ${g.tick}: ${e.stack}`);
  }
  assert.deepEqual(floats(goalState(g)), [], `${id}: goal state`);
  assert.deepEqual(floats(taggedHp(g)), [], `${id}: tagged hp`);
  assert.deepEqual(floats(g.goal || null), [], `${id}: goal record`);
  if (s.scenario.goal) assert.ok(g.goal, `${id}: the goal is live`);
  return g;
}

for (const ai of ['easy', 'normal', 'hard']) {
  test(`every other battle kind runs ${TICKS} ticks with ${ai} enemy seats`, () => {
    const level = ai === 'easy' ? 'easy' : ai === 'hard' ? 'hard' : 'standard';
    for (const row of EXTRA) {
      const st = fixtureState2({ ...row.fx, level, seed: 3 });
      if (row.more) row.more(st);
      const { setup, card } = buildBattle(st, row.op);
      if (row.id === 'storm-compacts') assert.deepEqual(card.allies.map((x) => x.kind), ['burl', 'orune']);
      if (row.id === 'storm-militia') assert.deepEqual(card.allies.map((x) => x.kind), ['militia', 'detachment']);
      if (row.id === 'host-burl') assert.deepEqual(card.allies.map((x) => x.kind), ['burl']);
      stepAll(row.id, setup, ai);
    }
  });
}

for (const ai of ['easy', 'normal', 'hard']) {
  test(`every P0 battle runs ${TICKS} ticks (and past its scripts) with ${ai} enemy seats`, () => {
    for (const row of ROWS) {
      const { setup } = rowBattle(row, { level: ai === 'easy' ? 'easy' : ai === 'hard' ? 'hard' : 'standard', seed: 3 });
      const s = structuredClone(setup);
      s.players[0].ai = 'normal';
      s.scenario.seats[0].aiTune = { casts: 1, tier: 3 };
      for (const p of s.players) if (p.team === 1) p.ai = ai;
      const g = createGame(s);
      assert.equal(g.scenarioSkipped, 0, row.id);
      const seen = new Set();
      try {
        const end = ticksOf(setup);
        while (g.tick < end && !g.over) { step(g); eventTags(g, g.events, 0, seen); }
      } catch (e) {
        assert.fail(`${row.id} (${ai}): exception at tick ${g.tick}: ${e.stack}`);
      }
      assert.deepEqual(floats(goalState(g)), [], `${row.id}: goal state`);
      assert.deepEqual(floats(taggedHp(g)), [], `${row.id}: tagged hp`);
      assert.deepEqual(floats(g.goal || null), [], `${row.id}: goal record`);
      if (s.scenario.goal) assert.ok(g.goal, `${row.id}: the goal is live`);
      for (const t of seen) assert.equal(typeof t, 'string');
    }
  });
}

