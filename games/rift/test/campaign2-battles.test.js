// Chapter 2 battle smoke test (docs/CHAPTER2.md 11.5 campaign2-battles): createGame on every Chapter 2 battle of the P0
// table, step about 1,200 ticks with Easy, Normal and Hard enemy seats and the stand-in in your seat, catching AI
// exceptions (an exception in aiThink freezes clients, ADVANCED.md 7.1); the goal state, the tagged health and the goal
// record stay integer-only (the determinism walker's rule).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step } from '../src/sim/game.js';
import { goalState, taggedHp, eventTags } from '../src/sim/goal.js';
import { ROWS, rowBattle } from '../scripts/campaignsim2.mjs';

const TICKS = 1200;

/** paths of numbers that are not integers (and of NaN or Infinity) in a plain value */
function floats(v, path = '$', out = []) {
  if (typeof v === 'number') { if (!Number.isInteger(v)) out.push(path); }
  else if (Array.isArray(v)) v.forEach((x, i) => floats(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) floats(v[k], `${path}.${k}`, out);
  return out;
}

for (const ai of ['easy', 'normal', 'hard']) {
  test(`every P0 battle runs ${TICKS} ticks with ${ai} enemy seats`, () => {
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
        while (g.tick < TICKS && !g.over) { step(g); eventTags(g, g.events, 0, seen); }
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
