// Touch picking, the tap intent table and the standing tap hint (docs/TOUCH.md 2.4, 3.1, 4.4; test list 8.2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankPick, tapIntent, tapHint, HIT } from '../src/client/picking.js';

// selections (own entities only)
const NONE = { units: false, workers: false, combat: false, structures: false, producers: false, any: false };
const RIFLES = { ...NONE, units: true, combat: true, any: true };
const WORKERS = { ...NONE, units: true, workers: true, any: true };
const MIXED = { ...NONE, units: true, workers: true, combat: true, any: true };
const BARRACKS = { ...NONE, structures: true, producers: true, any: true };
const HABITAT = { ...NONE, structures: true, any: true };
// targets
const own = (o = {}) => ({ kind: 'building', rel: 'own', unfinished: false, crewRoom: false, stayBuild: false, canHit: false, ...o });
const ownUnit = { kind: 'unit', rel: 'own' };
const enemy = (canHit) => ({ kind: 'unit', rel: 'enemy', canHit });
const ore = { kind: 'resource', rel: 'neutral' };
const ally = { kind: 'building', rel: 'ally' };

test('tapIntent: empty ground', () => {
  assert.equal(tapIntent(NONE, null), 'none');
  assert.equal(tapIntent(RIFLES, null), 'order');
  assert.equal(tapIntent(WORKERS, null), 'order');
  assert.equal(tapIntent(BARRACKS, null), 'order'); // rally
  assert.equal(tapIntent(HABITAT, null), 'select'); // nothing to rally: the tap deselects
  assert.equal(tapIntent({ ...NONE, any: true }, null), 'select'); // an inspected enemy: deselect
});

test('tapIntent: own units and finished structures always select', () => {
  for (const sel of [NONE, RIFLES, WORKERS, MIXED, BARRACKS]) {
    assert.equal(tapIntent(sel, ownUnit), 'select');
    assert.equal(tapIntent(sel, own()), 'select');
  }
});

test('tapIntent: workers crew an extractor with room (step 10); a full one selects', () => {
  assert.equal(tapIntent(WORKERS, own({ crewRoom: true })), 'order');
  assert.equal(tapIntent(MIXED, own({ crewRoom: true })), 'order');
  assert.equal(tapIntent(WORKERS, own({ crewRoom: false })), 'select');
  assert.equal(tapIntent(RIFLES, own({ crewRoom: true })), 'select');
  assert.equal(tapIntent(NONE, own({ crewRoom: true })), 'select');
  assert.equal(tapIntent(BARRACKS, own({ crewRoom: true })), 'select');
});

test('tapIntent: carrying workers and the hub select it (step 6); a damaged Barracks selects', () => {
  // return cargo and repair are never a plain tap: the hub and a damaged building are just own structures
  assert.equal(tapIntent(WORKERS, own()), 'select');
});

test('tapIntent: help build only for workers that stay to build', () => {
  assert.equal(tapIntent(WORKERS, own({ unfinished: true, stayBuild: true })), 'order');
  assert.equal(tapIntent(WORKERS, own({ unfinished: true, stayBuild: false })), 'select');
  assert.equal(tapIntent(RIFLES, own({ unfinished: true, stayBuild: true })), 'select');
  assert.equal(tapIntent(NONE, own({ unfinished: true, stayBuild: true })), 'select');
});

test('tapIntent: enemies are attacked only when a selected non-worker can hit them', () => {
  assert.equal(tapIntent(RIFLES, enemy(true)), 'order');
  assert.equal(tapIntent(RIFLES, enemy(false)), 'select');
  assert.equal(tapIntent(WORKERS, enemy(true)), 'select'); // workers alone never attack by tap
  assert.equal(tapIntent(BARRACKS, enemy(true)), 'select');
  assert.equal(tapIntent(NONE, enemy(true)), 'select');
  assert.equal(tapIntent(MIXED, enemy(true)), 'order');
});

test('tapIntent: ore and vents take orders from units and rallies from producers', () => {
  assert.equal(tapIntent(WORKERS, ore), 'order'); // gather
  assert.equal(tapIntent(RIFLES, ore), 'order'); // move there
  assert.equal(tapIntent(BARRACKS, ore), 'order'); // rally on it
  assert.equal(tapIntent(HABITAT, ore), 'select');
  assert.equal(tapIntent(NONE, ore), 'select');
});

test('tapIntent: allied entities always select', () => {
  for (const sel of [NONE, RIFLES, WORKERS, BARRACKS]) assert.equal(tapIntent(sel, ally), 'select');
});

// candidates: { id, kind, rel, exact, d, r, intent }
const cand = (o) => ({ exact: false, d: 10, r: 8, intent: 'select', ...o });

test('rankPick: an exact hit on a structure beats a slop hit on a unit', () => {
  const p = rankPick([
    cand({ id: 1, kind: 'unit', rel: 'own', d: 12, r: 6 }),
    cand({ id: 2, kind: 'building', rel: 'own', exact: true, d: 20, r: 32 }),
  ]);
  assert.equal(p.id, 2);
});

test('rankPick: with nothing selected, an own worker 18 px away beats an enemy unit 12 px away', () => {
  const p = rankPick([
    cand({ id: 1, kind: 'unit', rel: 'enemy', d: 12, r: 6 }),
    cand({ id: 2, kind: 'unit', rel: 'own', d: 18, r: 6 }),
  ], { ordering: false });
  assert.equal(p.id, 2);
});

test('rankPick: with riflemen selected, an enemy in the slop beats a nearer own unit', () => {
  const p = rankPick([
    cand({ id: 1, kind: 'unit', rel: 'own', d: 8, r: 6, intent: 'select' }),
    cand({ id: 2, kind: 'unit', rel: 'enemy', d: 16, r: 6, intent: 'order' }),
  ], { ordering: true });
  assert.equal(p.id, 2);
});

test('rankPick: with riflemen selected, a tap beside an own rifleman picks nothing; an exact hit picks it', () => {
  assert.equal(rankPick([cand({ id: 1, kind: 'unit', rel: 'own', d: 15, r: 6 })], { ordering: true }), null);
  assert.equal(rankPick([cand({ id: 1, kind: 'unit', rel: 'own', d: 4, r: 6, exact: true })], { ordering: true }).id, 1);
  // without a selection the same slop hit selects it
  assert.equal(rankPick([cand({ id: 1, kind: 'unit', rel: 'own', d: 15, r: 6 })], { ordering: false }).id, 1);
});

test('rankPick: a resource loses to the structure on top of it', () => {
  const p = rankPick([
    cand({ id: 1, kind: 'resource', rel: 'neutral', exact: true, d: 2, r: 32 }),
    cand({ id: 2, kind: 'building', rel: 'own', exact: true, d: 2, r: 32 }),
  ]);
  assert.equal(p.id, 2);
});

test('rankPick: fogged entities are absent', () => {
  assert.equal(rankPick([cand({ id: 1, kind: 'unit', rel: 'enemy', exact: true, visible: false })]), null);
  const p = rankPick([cand({ id: 1, kind: 'unit', rel: 'enemy', exact: true, visible: false }), cand({ id: 2, kind: 'resource', rel: 'neutral' })]);
  assert.equal(p.id, 2);
});

test('rankPick: ordering prefers enemy units the selection can hit, then enemy structures, then order targets', () => {
  const list = [
    cand({ id: 1, kind: 'resource', rel: 'neutral', intent: 'order', d: 5 }),
    cand({ id: 2, kind: 'building', rel: 'enemy', intent: 'order', d: 9 }),
    cand({ id: 3, kind: 'unit', rel: 'enemy', intent: 'order', d: 14 }),
  ];
  assert.equal(rankPick(list, { ordering: true }).id, 3);
  assert.equal(rankPick(list.slice(0, 2), { ordering: true }).id, 2);
  // the selecting order: units before structures before resources, by distance over radius within a class
  assert.equal(rankPick([cand({ id: 1, kind: 'unit', rel: 'own', d: 20, r: 10 }), cand({ id: 2, kind: 'unit', rel: 'own', d: 9, r: 3 })]).id, 1);
});

test('hit sizes are the documented constants', () => {
  assert.deepEqual(HIT, { touch: { k: 1.6, min: 22 }, pen: { k: 1.2, min: 10 }, pad: 6 });
});

test('tapHint: riflemen, Engineers, a Barracks, an empty selection and an armed mode', () => {
  assert.equal(tapHint(RIFLES), 'Tap map: Move · Tap enemy: Attack');
  assert.equal(tapHint(WORKERS), 'Tap map: Move · Ore: Gather · Pump: Crew');
  assert.equal(tapHint(WORKERS, { extractor: 'Flux Pump' }), 'Tap map: Move · Ore: Gather · Flux Pump: Crew');
  assert.equal(tapHint(BARRACKS), 'Tap map: Rally');
  assert.equal(tapHint(NONE), 'Tap a unit. Hold the ground, then drag, to select several.');
  assert.equal(tapHint(WORKERS, { mode: 'gather' }), 'Gather: tap ore or a pump');
  assert.equal(tapHint(RIFLES, { mode: 'attack' }), 'Attack: tap a target, the ground or the minimap');
});

// ---------------------------------------------------------------- the hold card (4.3)
import { tapLabel, holdActions } from '../src/client/picking.js';

test('tapLabel: the hold card says what a tap on the target does', () => {
  assert.equal(tapLabel(NONE, ownUnit), 'Select');
  assert.equal(tapLabel(WORKERS, own({ crewRoom: true })), 'Crew');
  assert.equal(tapLabel(WORKERS, own({ unfinished: true, stayBuild: true })), 'Help build');
  assert.equal(tapLabel(WORKERS, ore), 'Gather');
  assert.equal(tapLabel(RIFLES, ore), 'Move');
  assert.equal(tapLabel(BARRACKS, ore), 'Rally');
  assert.equal(tapLabel(RIFLES, enemy(true)), 'Attack');
  assert.equal(tapLabel(WORKERS, own()), 'Select');
});

test('holdActions: the orders a plain tap does not give, from the selection', () => {
  const W = { ...WORKERS, carrying: true };
  assert.deepEqual(holdActions(W, own({ repairable: true, drop: true })), ['repair', 'return', 'select']);
  assert.deepEqual(holdActions({ ...WORKERS, carrying: false }, own({ drop: true })), ['select']);
  assert.deepEqual(holdActions(W, { kind: 'unit', rel: 'own', repairable: true }), ['repair', 'select']);
  assert.deepEqual(holdActions(RIFLES, ownUnit), ['select', 'selectType']);
  assert.deepEqual(holdActions(RIFLES, own()), ['select']);
  assert.deepEqual(holdActions(BARRACKS, ore), ['rally']);
  assert.deepEqual(holdActions(WORKERS, ore), ['gather', 'move', 'select']);
  assert.deepEqual(holdActions(RIFLES, ore), ['move', 'select']);
  // an own finished structure offers its Salvage button last (start or stop), with any selection
  assert.deepEqual(holdActions(RIFLES, own({ salvage: 'start' })), ['select', 'salvage']);
  assert.deepEqual(holdActions(W, own({ repairable: true, salvage: 'stop' })), ['repair', 'select', 'salvage']);
  assert.deepEqual(holdActions(RIFLES, { ...ownUnit, salvage: 'start' }), ['select', 'selectType'], 'never on a unit');
  assert.deepEqual(holdActions(WORKERS, { ...ore, gatherable: false }), ['move', 'select'], 'a bare vent is not gathered');
  assert.deepEqual(holdActions(NONE, ore), ['select']);
  assert.deepEqual(holdActions(RIFLES, enemy(true)), [], 'the info card has no buttons');
  assert.deepEqual(holdActions(RIFLES, ally), []);
});

test('confirmStep: a second tap within 40 px and 2.5 s commits; late or far taps move the marker (3.5)', async () => {
  const { confirmStep, CONFIRM } = await import('../src/client/picking.js');
  assert.equal(CONFIRM.px, 40);
  assert.equal(CONFIRM.ms, 2500);
  assert.equal(confirmStep(null, 100, 100, 0), 'mark');
  const p = { sx: 100, sy: 100, t: 1000 };
  assert.equal(confirmStep(p, 120, 125, 2000), 'commit');
  assert.equal(confirmStep(p, 100, 141, 2000), 'mark');
  assert.equal(confirmStep(p, 100, 100, 3501), 'mark');
  assert.equal(confirmStep(p, 100, 100, 3500), 'commit');
});
