// Chapter 2 whole-battle smoke test (docs/CHAPTER2.md 11.5 campaign2-battles, second part): one battle of each kind
// run to its end. A file of its own so it runs beside campaign2-battles.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step } from '../src/sim/game.js';
import { goalState, taggedHp, eventTags } from '../src/sim/goal.js';
import { ROWS, rowBattle } from '../scripts/campaignsim2.mjs';

/** paths of numbers that are not integers (and of NaN or Infinity) in a plain value */
function floats(v, path = '$', out = []) {
  if (typeof v === 'number') { if (!Number.isInteger(v)) out.push(path); }
  else if (Array.isArray(v)) v.forEach((x, i) => floats(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) floats(v[k], `${path}.${k}`, out);
  return out;
}

// One whole battle of each kind (review fix C2: 1,200 ticks never reached Chalk Sound's unfold script, tier-3
// structures, the Dockbarge pinnacles or Hard's Weapons and Armor III, which come at 9-11 minutes): to the end, or
// 15 game-minutes, with Normal enemy seats on Standard and Hard ones on Hard, catching AI and script exceptions.
const FULL = { proving: 'standard', cullet: 'hard', beacon: 'standard', plumb: 'hard', chalk: 'standard', walk: 'hard', charter: 'hard', defend: 'standard', hold: 'hard', storm: 'standard' };
for (const [id, level] of Object.entries(FULL)) {
  test(`a whole ${id} battle (${level}) runs to its end without an exception`, () => {
    const row = ROWS.find((r) => r.id === id);
    const { setup, card } = rowBattle(row, { level, seed: 2 });
    const s = structuredClone(setup);
    s.players[0].ai = 'normal';
    s.scenario.seats[0].aiTune = { casts: 1, tier: 3 };
    const g = createGame(s);
    assert.equal(g.scenarioSkipped, 0);
    const seen = new Set();
    try {
      while (g.tick < 18000 && !g.over) { step(g); eventTags(g, g.events, 0, seen); }
    } catch (e) {
      assert.fail(`${id} (${level}): exception at tick ${g.tick}: ${e.stack}`);
    }
    assert.ok(g.over || g.tick === 18000);
    assert.deepEqual(floats(goalState(g)), [], `${id}: goal state`);
    assert.deepEqual(floats(taggedHp(g)), [], `${id}: tagged hp`);
    if (id === 'chalk' && g.tick > 6100) assert.ok(seen.has('unfold'), 'the scripted Heliostat unfolds');
    void card;
  });
}
