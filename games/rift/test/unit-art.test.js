// Unit art against the sim's collision bodies: a model is drawn in units of the body radius times its `scale`, and
// the selection ring, health bar, picking and far-zoom team ring all follow the radius. Keeping the scale close to 1
// keeps the drawn unit where the game thinks it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES } from '../src/sim/data.js';
import { MODELS } from '../src/client/art-units.js';
import { TILE } from '../src/sim/math.js';

const units = Object.values(TYPES).filter((T) => T.kind === 'unit');
const drawn = (id) => (TYPES[id].radius / TILE) * (MODELS[id].scale || 1);

test('every unit has a model drawn close to its collision body', () => {
  for (const T of units) {
    const M = MODELS[T.id];
    assert.ok(M, `${T.id} model`);
    const s = M.scale || 1;
    assert.ok(s >= 1 && s <= 1.25, `${T.id} scale ${s}`);
    assert.ok((M.icon || 1) >= 1 && (M.icon || 1) <= 1.5, `${T.id} icon ${M.icon}`);
  }
});

test('the Spitter reads as a step up from the Skitter, the size of the infantry it trades with', () => {
  assert.ok(drawn('t_spitter') >= drawn('t_skitter') * 1.3, 'clearly bigger than the Skitter');
  assert.ok(MODELS.t_spitter.icon > MODELS.t_skitter.icon, 'icon bigger than the Skitter');
  for (const id of ['f_gren', 'l_warden']) {
    const r = drawn('t_spitter') / drawn(id);
    assert.ok(r > 0.9 && r < 1.1, `about the size of ${id} (${r.toFixed(2)})`);
  }
});
