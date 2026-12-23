// Base Autonomy on screen (src/client/govview.js, docs/AUTOMATION.md 5.7): every text and view from the sim, read-only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, applyCommand, hashGame, _test, FACTIONS, TYPES } from '../src/sim/game.js';
import { TPS } from '../src/sim/math.js';
import { govLines, govHTML, nowText, govState, topTag, govMessage, govThrottle, govBuiltText, cogTip, takeInfo, freeMoney, pips, prefCommands, loadAutoPrefs, saveAutoPrefs } from '../src/client/govview.js';
import { baseName } from '../src/sim/gov.js';

function game(fac = 'forge') {
  const g = createGame({ seed: 2, map: 'duel', players: [{ name: 'A', faction: fac, team: 0 }, { name: 'B', faction: 'forge', team: 1 }] });
  g.rethrow = true;
  const s = g.map.starts[0];
  const B = g.map.bases.filter((b) => !g.map.starts.some((t) => t.x === b.x && t.y === b.y)).sort((a, b) => ((a.x - s.x) ** 2 + (a.y - s.y) ** 2) - ((b.x - s.x) ** 2 + (b.y - s.y) ** 2))[0];
  const h = _test.spawnBuilding(g, FACTIONS[fac].hub, 0, B.x - 2, B.y - 2, true);
  _test.recount(g);
  return { g, h };
}
const esc = (s) => String(s).replace(/[&<>"']/g, '');

test('hub lines: level and pips, clamped funds against the cap, counts, a reason with every wait; nothing for enemies', () => {
  const { g, h } = game();
  assert.equal(govLines(g, 0, h), null, 'no Autonomy: no lines');
  g.players[0].ore = 500;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 200 });
  const L = govLines(g, 0, h);
  assert.equal(L.head, 'Autonomy: Upkeep ●○○');
  assert.equal(L.ore, 200);
  assert.equal(L.cap, 300);
  assert.equal(L.capF, 0);
  assert.equal(L.counts, '', 'no "Workers 0/0" before the first think');
  assert.equal(L.now, 'Starting');
  assert.equal(govLines(g, 1, h), null, 'an enemy sees no lines');
  // the HUD's view is clamped: a bank below the funds shows the bank (and writes nothing to the sim)
  const before = hashGame(g);
  g.players[0].ore = 120;
  assert.equal(govLines(g, 0, h).ore, 120);
  assert.equal(h.gov.ore, 200, 'the view never clamps the sim');
  g.players[0].ore = 500;
  assert.equal(hashGame(g), before);
  const html = govHTML(govLines(g, 0, h), esc);
  assert.match(html, /Autonomy: Upkeep/);
  assert.match(html, /200\/300/);
  assert.match(html, /Now: Starting/);
  for (let i = 0; i < 30 * TPS; i++) step(g);
  assert.ok(govLines(g, 0, h).now.length > 3);
  assert.equal(pips(0), '○○○');
  assert.equal(pips(3), '●●●');
});

test('every status has a text with its numbers, and a badge state', () => {
  const { g, h } = game('thorn');
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  const cases = {
    start: 'Starting', caretaker: 'Paused: caretaker', mined: 'Base mined out', enemies: 'Paused: enemies at the base',
    funds: 'Waiting: funds 30/50 ore', spent: 'Waiting: funds 30/50 ore, you spent the rest', crew: 'Vent waiting for crew (9/12 ore workers)',
    full: 'Workers full · keeps 100 ore for replacements, the rest is yours', novent: 'Workers full · no free vent in sight', youtrain: 'Paused: you are training here',
    train: 'Training Grub · 7 supply still free', supfull: 'Supply full (200)', supwait: 'Waiting for supply',
    ext: 'Building a Sap Well', sup: 'Building a Brood Nest', nospot: 'No room for a Brood Nest in the base area',
    you: 'Waiting: your build orders come first', hub: 'Starts when the Hive Heart is finished',
  };
  for (const [st, text] of Object.entries(cases)) {
    h.gov.st = st;
    h.gov.sa = st === 'crew' ? 9 : st === 'train' ? 7 : 30;
    h.gov.sb = st === 'crew' ? 12 : 50;
    const got = nowText(g, h);
    assert.equal(got, text, st);
    assert.ok(['work', 'wait', 'pause', 'attack'].includes(govState(h)), st);
  }
  h.gov.st = 'enemies';
  assert.equal(govState(h), 'attack');
  h.gov.st = 'caretaker';
  assert.equal(govState(h), 'pause');
});

test('Defend (A3): the head, flux cap, garrison count, every new status text exactly, its badge states', () => {
  for (const [fac, P, T, U] of [['forge', 'a Barracks', 'a Gun Turret', 'Rifleman'], ['thorn', 'a Spawning Den', 'a Thorn Spine', 'Skitter'], ['lumen', 'a Sanctum', 'an Obelisk', 'Warden']]) {
    const { g, h } = game(fac);
    g.players[0].ore = 1000; g.players[0].flux = 400;
    applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
    applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
    for (let i = 0; i < 30; i++) step(g);
    const L = govLines(g, 0, h);
    assert.equal(L.head, 'Autonomy: Defend ●●○');
    assert.equal(L.cap, 600);
    assert.equal(L.capF, 300);
    assert.equal(L.flux, 50);
    assert.match(L.counts, /^Workers \d+\/\d+ · Garrison 0\/12 supply$/);
    const unit = Object.keys(TYPES).find((k) => TYPES[k].name === U);
    const cases = {
      defend: ['Defending: 4 enemy units seen in the base area', 'attack', { sa: 4 }],
      army: [`Training ${U} for the garrison`, 'work', { sx: unit }],
      prod: [`Building ${P}`, 'work', { sx: '' }],
      tower: [`Building ${T}`, 'work', { sx: '' }],
      nospotp: [`No room for ${P} in the base area`, 'wait', { sx: '' }],
      fluxw: ['Waiting: flux for the garrison', 'wait', {}],
      full: ['Workers and garrison full · keeps 100 ore for replacements, the rest is yours', 'work', {}],
    };
    for (const [st, [text, state, extra]] of Object.entries(cases)) {
      Object.assign(h.gov, { st, sa: 0, sb: 0 }, extra);
      assert.equal(nowText(g, h), text, `${fac} ${st}`);
      assert.equal(govState(h), state, `${fac} ${st}`);
    }
  }
});

test('the top bar: free money as the number and "+N bases" only while funds are set aside', () => {
  const { g, h } = game();
  assert.equal(topTag(g, 0), null, 'Classic look without earmarks');
  g.players[0].ore = 1000;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  assert.equal(topTag(g, 0), null, 'empty funds: no tag');
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 230 });
  const t = topTag(g, 0);
  assert.equal(t.text, '+230 bases');
  assert.equal(t.freeOre, 770);
  assert.match(t.tip, new RegExp(`${baseName(g, h)}: 230 ore`));
  assert.equal(freeMoney(g, 0), 770);
});

test('messages: activation preview, lost, mined out, attack, error, take; quiet built lines; throttle 20 s per base', () => {
  const { g, h } = game();
  const name = baseName(g, h);
  assert.match(name, /base$/);
  assert.equal(govMessage(g, { k: 'gov', m: 'on', owner: 0, id: h.id, n: 4, tw: 18, te: 2, ts: 1, ore: 1050 }), `${name}, Upkeep: adopted 4 workers; will train 18 Engineers, build 2 Flux Pumps and maybe 1 Habitat (about 1,050 ore from base funds)`);
  assert.equal(govMessage(g, { k: 'gov', m: 'on', owner: 0, id: h.id, n: 0, tw: 0, te: 0, ts: 0, ore: 0 }), `${name}, Upkeep: workers full`);
  assert.equal(govMessage(g, { k: 'gov', m: 'lost', owner: 0, id: 999, x: h.x, y: h.y, n: 9, u: 7 }), `${name} lost: 9 workers sent home, 7 units now yours`);
  assert.equal(govMessage(g, { k: 'gov', m: 'mined', owner: 0, id: h.id, n: 3 }), `${name} mined out: 3 workers free`);
  assert.equal(govMessage(g, { k: 'gov', m: 'attack', owner: 0, id: h.id }), `${name} is under attack`);
  assert.equal(govMessage(g, { k: 'gov', m: 'error', owner: 0, id: h.id }), `${name}: Autonomy stopped after an error`);
  assert.equal(govMessage(g, { k: 'gov', m: 'take', owner: 0, id: h.id, n: 1 }), `${name}: took 1 spare worker`);
  assert.equal(govBuiltText(g, { gov: h.id, t: 'f_supply' }), `${name}: Habitat complete`);
  const q = govThrottle();
  assert.equal(q(h.id, 0), true);
  assert.equal(q(h.id, 19999), false);
  assert.equal(q(7, 100), true, 'per base');
  assert.equal(q(h.id, 20000), true);
  const w = g.ents.find((e) => e.owner === 0 && e.orders);
  w.gov = h.id;
  assert.equal(cogTip(g, w), `Belongs to the ${name}. Order it to take it over.`);
  assert.deepEqual(takeInfo(g, 0, h), { n: 0, why: 'No spare workers at other bases' });
});

test('base names: compass position on the map, numbered when two share one', () => {
  const g = createGame({ seed: 1, map: 'saltire', players: [{ faction: 'forge' }, { faction: 'forge' }] });
  const names = new Set();
  for (const b of g.map.bases.slice(0, 8)) {
    const h = _test.spawnBuilding(g, 'f_hub', 0, b.x - 2, b.y - 2, true);
    names.add(baseName(g, h));
  }
  assert.equal(names.size, 8, [...names].join(', '));
});

test('settings: stored per browser; pref commands only for a difference with the sim (none by default); none under noAuto', () => {
  const store = new Map();
  const st = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.deepEqual(loadAutoPrefs(st), { work: false, repair: false, tip: false });
  const { g } = game();
  assert.deepEqual(prefCommands(g, 0, loadAutoPrefs(st)), [], 'nothing sent by default: games hash as before');
  saveAutoPrefs(st, { work: true, repair: false });
  assert.deepEqual(prefCommands(g, 0, loadAutoPrefs(st)), [{ t: 'pref', k: 'work', on: true }]);
  applyCommand(g, 0, { t: 'pref', k: 'work', on: true });
  assert.deepEqual(prefCommands(g, 0, loadAutoPrefs(st)), [], 'a restored game already has it');
  assert.deepEqual(prefCommands(g, -1, loadAutoPrefs(st)), [], 'watchers send nothing');
  g.noAuto = true;
  assert.deepEqual(prefCommands(g, 0, { work: false, repair: true }), []);
  assert.deepEqual(loadAutoPrefs({ getItem: () => '{bad json' }), { work: false, repair: false, tip: false });
});
