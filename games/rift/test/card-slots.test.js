// The command card's slots (docs/TOUCH.md 4.2, 5.4, 8.2): src/client/card.js without a DOM. A phone card holds at
// most 9 buttons (three rows of three), so no selection may ever fill more than 9 slots; the touch placement shows
// exactly ✓ and ✕ in slots 13 and 14.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardSlots, PLACE_OK, PLACE_CANCEL } from '../src/client/card.js';
import { TYPES, FACTION_IDS } from '../src/sim/data.js';
import { newGame, building, units, hub } from './sim-helpers.js';

const filled = (slots) => slots.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
const MAX = 9;

for (const f of FACTION_IDS) {
  test(`${f}: every selection fills at most ${MAX} slots`, () => {
    const g = newGame({ factions: [f, f] });
    const pl = g.players[0];
    pl.ore = pl.flux = 9999;
    const ws = units(g, 0);
    const worker = ws[0];
    const cases = [['workers', ws, null], ['one worker', [worker], null], ['build menu', [worker], 'build']];
    // every structure of the faction, finished (with research where it has some) and unfinished
    let x = 4;
    for (const t of Object.keys(TYPES)) {
      const T = TYPES[t];
      if (T.faction !== f || T.kind !== 'building' || T.tags.includes('extractor')) continue;
      const done = building(g, t, 0, x, 30, true);
      const site = building(g, t, 0, x, 36, false);
      x += 5;
      cases.push([t, [done], null], [`${t} site`, [site], null]);
      if (T.trains.length) { done.queue.push(T.trains[0]); cases.push([`${t} queued`, [done], null]); }
    }
    const army = Object.keys(TYPES).filter((t) => TYPES[t].faction === f && TYPES[t].kind === 'unit' && !TYPES[t].tags.includes('worker'));
    cases.push(['army', army.map(() => ({ ...worker, t: army[0] })), null]);
    for (const [name, sel, sub] of cases) {
      const n = filled(cardSlots(g, 0, sel, sub, null)).length;
      assert.ok(n <= MAX, `${name}: ${n} slots`);
      if (!sel[0].queue || !sel[0].done || TYPES[sel[0].t].trains.length) assert.ok(n > 0, `${name}: no buttons`);
    }
    // the build menu lists every structure the worker builds, plus Back
    const bm = cardSlots(g, 0, [worker], 'build', null);
    assert.equal(filled(bm).length, TYPES[worker.t].builds.length + 1);
    assert.equal(bm[14].name, 'Back');
  });
}

test('the touch placement shows exactly ✓ (13) and ✕ (14)', () => {
  const g = newGame();
  const ws = units(g, 0);
  const slots = cardSlots(g, 0, ws, 'build', { type: 'f_supply', tx: 10, ty: 10, ok: true, by: 'touch' });
  assert.deepEqual(filled(slots), [PLACE_OK, PLACE_CANCEL]);
  assert.equal(slots[PLACE_OK].place, 'ok');
  assert.equal(slots[PLACE_CANCEL].place, 'cancel');
  assert.equal(slots[PLACE_CANCEL].hotkey, 'Escape');
  // a mouse placement (no touch place) keeps the build menu
  assert.equal(filled(cardSlots(g, 0, ws, 'build', null)).length, TYPES.f_worker.builds.length + 1);
});

test('the mode buttons name their mode; costly buttons are guarded; Queue makes a train tap queue five', () => {
  const g = newGame();
  const ws = units(g, 0);
  const s = cardSlots(g, 0, ws, null, null);
  assert.equal(s[0].mode, 'move');
  assert.equal(s[3].mode, 'attack');
  assert.equal(s[5].mode, 'gather');
  assert.equal(s[7].mode, 'repair'); // Forge workers stay to build and repair
  const h = hub(g, 0);
  h.queue.push('f_worker');
  const hs = cardSlots(g, 0, [h], null, null);
  assert.equal(hs[14].name, 'Cancel last');
  assert.ok(hs[14].guard);
  const site = building(g, 'f_supply', 0, 20, 30, false);
  assert.ok(cardSlots(g, 0, [site], null, null)[14].guard);
  const sent = [];
  const ui = { queue: false, send: (c) => sent.push(c) };
  const train = cardSlots(g, 0, [h], null, null, ui)[0];
  train.act({});
  assert.equal(sent.length, 1);
  train.act({ shiftKey: true });
  assert.equal(sent.length, 6);
  ui.queue = true;
  train.act({});
  assert.equal(sent.length, 11);
});

test('no selection, or a spectator, shows an empty card', () => {
  const g = newGame();
  assert.equal(filled(cardSlots(g, 0, [], null, null)).length, 0);
  assert.equal(filled(cardSlots(g, -1, units(g, 0), null, null)).length, 0);
});

test('Salvage (slot 13, X): confirm on every input, what you get and lose, last-structure and unfinished rules, Stop', async () => {
  const { SALVAGE_SLOT, salvagePlan } = await import('../src/client/card.js');
  const { applyCommand } = await import('../src/sim/game.js');
  const g = newGame();
  const h = hub(g, 0);
  const sent = [];
  const ui = { queue: false, send: (c) => sent.push(c), salvage: (sv) => { for (const id of sv.ids) sent.push({ t: 'salvage', id }); } };
  // the hub alone: disabled, with the reason
  let s = cardSlots(g, 0, [h], null, null, ui)[SALVAGE_SLOT];
  assert.equal(s.name, 'Dismantle');
  assert.equal(s.hotkey, 'X');
  assert.ok(s.disabled);
  assert.equal(s.why, 'Cannot salvage your last structure');
  // a Habitat: enabled, confirmed on every input, says the refund and the supply cap it costs
  const hab = building(g, 'f_supply', 0, 20, 30, true);
  s = cardSlots(g, 0, [hab], null, null, ui)[SALVAGE_SLOT];
  assert.ok(!s.disabled && s.confirm);
  assert.match(s.confirmMsg, /^Dismantle Habitat in 5 s: \+50 ore\. Supply cap 25 -> 15$/);
  // the confirm belongs to these structures (another selection disarms it), and the confirming press says what runs
  assert.equal(s.armKey, String(hab.id));
  assert.equal(s.doneMsg, 'Dismantling Habitat: 5 s');
  s.act({});
  assert.deepEqual(sent.pop(), { t: 'salvage', id: hab.id });
  // the free start hub refunds nothing, and losing it is spelt out
  assert.match(salvagePlan(g, 0, [h]).text, /no refund \(it came free\)\. Supply cap 25 -> 10\. You lose your last main base/);
  // both selected: the hub is kept (one structure must stay)
  const both = salvagePlan(g, 0, [h, hab]);
  assert.deepEqual(both.ids, [hab.id]);
  assert.match(both.text, /1 kept: you must keep one structure/);
  // salvaging: the button stops it, in one press; training is locked meanwhile
  applyCommand(g, 0, { t: 'salvage', id: hab.id });
  s = cardSlots(g, 0, [hab], null, null, ui)[SALVAGE_SLOT];
  assert.equal(s.name, 'Stop dismantling');
  assert.ok(!s.confirm);
  const bar = building(g, 'f_barracks', 0, 24, 30, true);
  applyCommand(g, 0, { t: 'salvage', id: bar.id });
  const bs = cardSlots(g, 0, [bar], null, null, ui);
  assert.ok(bs[0].disabled);
  assert.equal(bs[0].why, 'Dismantle in progress');
  // an unfinished structure: disabled, with the reason, next to Cancel construction
  const site = building(g, 'f_supply', 0, 28, 30, false);
  s = cardSlots(g, 0, [site], null, null, ui)[SALVAGE_SLOT];
  assert.ok(s.disabled);
  assert.equal(s.why, 'Finish or cancel the construction first');
  // the faction verbs
  for (const [f, verb, ing] of [['thorn', 'Reabsorb', 'reabsorbing'], ['lumen', 'Recall', 'recalling']]) {
    const g2 = newGame({ factions: [f, f] });
    const b = building(g2, f === 'thorn' ? 't_supply' : 'l_supply', 0, 20, 30, true);
    assert.equal(cardSlots(g2, 0, [b], null, null, ui)[SALVAGE_SLOT].name, verb);
    applyCommand(g2, 0, { t: 'salvage', id: b.id });
    assert.equal(cardSlots(g2, 0, [b], null, null, ui)[SALVAGE_SLOT].name, `Stop ${ing}`);
  }
  // Thornkin: the Grub comes back, and the text says so
  const g3 = newGame({ factions: ['thorn', 'thorn'] });
  assert.match(salvagePlan(g3, 0, [building(g3, 't_den', 0, 20, 30, true)]).text, /^Reabsorb Spawning Den in 5 s: \+62 ore, Grub back$/);
});
