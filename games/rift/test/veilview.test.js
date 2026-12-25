// Lie low on the client (docs/AUTOMATION.md 4.4, milestone H1): the texts, the tip flag and the reveal watch in
// src/client/veilview.js, read the same way in Node as in the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, _test } from '../src/sim/game.js';
import { TILE, TPS } from '../src/sim/math.js';
import { VEIL } from '../src/sim/veil.js';
import { veilLine, detectLine, tipText, holdTip, loadVeilPrefs, saveVeilPrefs, VEIL_KEY, revealed, SHIMMER_TEXT, shimmerAlpha } from '../src/client/veilview.js';

const game = (tech = 'deep') => {
  const g = createGame({ seed: 4, map: 'winds', tech, players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'thorn', team: 1 }, { name: 'C', faction: 'lumen', team: 0 }] });
  g.rethrow = true;
  return g;
};
const run = (g, n) => { for (let i = 0; i < n; i++) step(g); };

test('the card lines: counting down, lying low (own and ally), nothing for an enemy or a spectator; detection lines in Deep Tier only', () => {
  const g = game();
  const r = _test.spawnUnit(g, 'f_rifle', 0, 30 * TILE, 30 * TILE);
  _test.recount(g);
  assert.equal(veilLine(g, r, 0), '', 'not on Hold');
  applyCommand(g, 0, { t: 'hold', ids: [r.id] });
  run(g, 1);
  assert.match(veilLine(g, r, 0), /^Lies low in [1-5] s if it stays still$/);
  run(g, VEIL.still + VEIL.every + 1);
  assert.ok(r.veil);
  assert.equal(veilLine(g, r, 0), 'Lying low: hidden until it moves, fires or casts');
  assert.equal(veilLine(g, r, 2), 'Lying low', 'an ally');
  assert.equal(veilLine(g, r, 1), '', 'an enemy sees nothing');
  assert.equal(veilLine(g, r, -1), '', 'a spectator');
  const hub = g.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
  assert.equal(detectLine(g, hub), 'Reveals units lying low within 8 tiles');
  const tw = _test.spawnBuilding(g, 't_spine', 1, 20, 20, true);
  assert.equal(detectLine(g, tw), 'Reveals units lying low within 9 tiles');
  const site = _test.spawnBuilding(g, 't_spine', 1, 24, 20, false);
  assert.equal(detectLine(g, site), '', 'not while being built');
  const fit = _test.spawnUnit(g, 'f_fitter', 0, 31 * TILE, 30 * TILE);
  assert.equal(detectLine(g, fit), '', "the caster's trait line says it");
  const c = game('classic');
  assert.equal(detectLine(c, c.ents.find((e) => e.t === 'f_hub')), '', 'Classic: none');
});

test('the tip, the Hold tooltip line and the shimmer text', () => {
  assert.equal(tipText('f_rifle'), 'Your Riflemen on Hold are lying low: hidden until they move or fire.');
  assert.equal(tipText('t_spitter'), 'Your Spitters on Hold are lying low: hidden until they move or fire.');
  assert.equal(tipText('l_lancer'), 'Your Lancers on Hold are lying low: hidden until they move or fire.');
  const g = game(), c = game('classic');
  const r = _test.spawnUnit(g, 'f_rifle', 0, 30 * TILE, 30 * TILE), w = _test.spawnUnit(g, 'f_walker', 0, 31 * TILE, 30 * TILE);
  assert.match(holdTip(g, [w, r]), /lie low after 5 s on Hold/);
  assert.equal(holdTip(g, [w]), '', 'nothing selected can lie low');
  assert.equal(holdTip(c, [r]), '', 'Classic');
  assert.equal(SHIMMER_TEXT, 'Lying low. Towers, main buildings and support casters reveal it.');
  for (let t = 0; t < 5000; t += 137) { const a = shimmerAlpha(7, t); assert.ok(a >= 0.15 && a <= 0.37); }
});

test('the tip flag is saved once in rift.veil.v1 and survives a broken store', () => {
  const m = new Map();
  const st = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
  assert.deepEqual(loadVeilPrefs(st), { tip: false });
  saveVeilPrefs(st, { tip: true });
  assert.equal(m.get(VEIL_KEY), '{"tip":true}');
  assert.deepEqual(loadVeilPrefs(st), { tip: true });
  m.set(VEIL_KEY, '{oops');
  assert.deepEqual(loadVeilPrefs(st), { tip: false });
  assert.deepEqual(loadVeilPrefs(null), { tip: false });
  assert.doesNotThrow(() => saveVeilPrefs({ setItem() { throw new Error('private'); } }, { tip: true }));
});

test('the reveal watch: an enemy turning from hidden to seen in a lit tile gives one ring; the map is cleaned up', () => {
  const g = game();
  const e = _test.spawnUnit(g, 't_spitter', 1, 30 * TILE, 30 * TILE);
  _test.recount(g);
  applyCommand(g, 1, { t: 'hold', ids: [e.id] });
  e.cd = 1e9;
  run(g, VEIL.still + VEIL.every + 1);
  assert.ok(e.veil && !(e.seen & 1));
  const st = new Map(), lit = () => true;
  assert.deepEqual(revealed(g, 0, [e], lit, st), [], 'hidden: no ring');
  e.seen = 1; // detected by seat 0's team
  assert.deepEqual(revealed(g, 0, [e], lit, st), [e.id], 'one ring');
  assert.deepEqual(revealed(g, 0, [e], lit, st), [], 'once');
  e.seen = 0;
  revealed(g, 0, [e], lit, st);
  e.seen = 1;
  assert.deepEqual(revealed(g, 0, [e], () => false, st), [], 'not in a lit tile: no ring');
  revealed(g, 0, [], lit, st);
  assert.equal(st.size, 0);
  void TPS;
});
