// Campaign battle builder (docs/CAMPAIGN.md 4.4-4.8, 4.14, 5, 6; tests listed in 10.2): the card and the setup come
// from one modifier list, every reachable battle builds a clean game, and the threat marks track the measurements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, hashGame } from '../src/sim/game.js';
import { TYPES, FACTIONS, COLORS, START_ORE, MAX_SUPPLY } from '../src/sim/data.js';
import { newAi } from '../src/sim/ai.js';
import { MAP_INFO } from '../src/sim/maps.js';
import { SYSTEMS, SYSTEM_IDS, LANES, NEIGHBOURS, KIT, FORT, COMMANDS, DOCTRINES, THREAT } from '../src/campaign/map.js';
import { OVERRIDES } from '../src/campaign/overrides.js';
import { buildBattle, strength, threat, supplied, fixtureState, battleSeed, round50, clock } from '../src/campaign/setup.js';

const W = ['cinder', 'tallow', 'pale']; // the three western systems
const N = ['cinder', 'tallow', 'brink', 'sunder', 'rootfall']; // the northern systems with the flux fields

// ---------------------------------------------------------------- the map tables

test('the star map: 14 systems, 22 lanes, links symmetric and equal to the lane list', () => {
  assert.equal(SYSTEM_IDS.length, 14);
  assert.equal(LANES.length, 22);
  const lanes = new Set(LANES.map(([a, b]) => [a, b].sort().join('-')));
  assert.equal(lanes.size, 22);
  const fromLinks = new Set();
  for (const id of SYSTEM_IDS) {
    for (const n of SYSTEMS[id].links) {
      assert.ok(SYSTEMS[n].links.includes(id), `${id}-${n} symmetric`);
      fromLinks.add([id, n].sort().join('-'));
    }
    assert.deepEqual([...NEIGHBOURS[id]].sort(), [...SYSTEMS[id].links].sort());
    assert.ok(MAP_INFO[SYSTEMS[id].map], `${id} map exists`);
    assert.ok(DOCTRINES[SYSTEMS[id].doc], `${id} doctrine`);
    assert.ok(SYSTEMS[id].cmd >= 0 && SYSTEMS[id].cmd < COMMANDS.length);
  }
  assert.deepEqual([...fromLinks].sort(), [...lanes].sort());
  for (const f of Object.keys(FORT)) for (const level of FORT[f].pre) for (const t of level) assert.equal(TYPES[t].faction, f === 'thorn' ? 'thorn' : 'lumen');
});

test('strength at start equals the table of 3.3 (rounded to 50)', () => {
  const s = fixtureState();
  for (const id of SYSTEM_IDS) {
    if (id === 'anchor') continue;
    const op = id === 'wren' ? { op: 'relieve', sys: id } : { op: 'assault', sys: id };
    const { card } = buildBattle(s, op);
    assert.equal(round50(card.them.strength), SYSTEMS[id].startStrength, id);
  }
});

test('supply: cut points of 3.4', () => {
  const sup = (hold, o = {}) => supplied(fixtureState({ hold, ...o }));
  assert.ok(!sup(['pale']).has('tallow'), 'holding Pale Ford cuts Tallow Drift off');
  assert.ok(sup([]).has('tallow'));
  const r = sup(['cinder', 'brink', 'rootfall']);
  assert.ok(!r.has('sunder'), 'Rootfall cuts off the bypassed Sunder Rock');
  const rg = sup(['cinder', 'brink', 'rootfall', 'gate']);
  for (const id of ['narrows', 'pale', 'tallow']) assert.ok(!rg.has(id), `Rootfall and Marrow Gate cut off ${id}`);
  const c = sup([...W, 'narrows', 'glass', 'chime'], { stance: 'war' });
  assert.ok(!c.has('shoal'), 'Chime Deep cuts off Lantern Shoal');
  assert.ok(!sup(['brink', 'rootfall']).has('brink'), 'without Cinder Step, Brink is stranded');
  assert.ok(sup(['brink', 'tallow', 'pale'], { stance: 'pact' }).has('pale'));
});

// ---------------------------------------------------------------- one modifier list

/** the setup numbers a card's Why? rows add up to, computed here independently of setup.js */
function fromWhy(why, seat) {
  const k = { ore: 0, flux: 0, workers: 0, pre: [], units: {}, up: { w: 0, a: 0 }, tune: {} };
  for (const m of why) {
    if (m.seat !== seat) continue;
    k.ore += m.ore || 0; k.flux += m.flux || 0; k.workers += m.workers || 0;
    if (m.pre) k.pre.push(...m.pre);
    for (const [t, n] of m.units || []) k.units[t] = (k.units[t] || 0) + n;
    if (m.up) { k.up.w += m.up.w || 0; k.up.a += m.up.a || 0; }
    Object.assign(k.tune, m.tune || {});
  }
  return k;
}
const unitTotals = (units = []) => { const o = {}; for (const [t, n] of units) o[t] = (o[t] || 0) + n; return o; };

function checkCardMatchesSetup(state, op) {
  const { setup, card } = buildBattle(state, op);
  const seats = setup.scenario.seats;
  for (let i = 0; i < seats.length; i++) {
    const w = fromWhy(card.why, i);
    const kit = seats[i];
    assert.equal(kit.ore, w.ore, `seat ${i} ore`);
    assert.equal(kit.flux, w.flux, `seat ${i} flux`);
    assert.equal(kit.workers, w.workers, `seat ${i} workers`);
    assert.deepEqual(kit.pre || [], w.pre, `seat ${i} pre`);
    assert.deepEqual(unitTotals(kit.units), w.units, `seat ${i} units`);
    assert.deepEqual(kit.up, w.up, `seat ${i} up`);
    if (i > 0) assert.deepEqual(kit.aiTune || {}, w.tune, `seat ${i} aiTune`);
  }
  assert.equal(card.you.strength, strength(seats[0]));
  assert.equal(card.them.strength, strength(seats[1]));
  assert.equal(card.you.ore, seats[0].ore);
  assert.equal(card.them.ore, seats[1].ore);
  assert.equal(card.verdict.you, round50(strength(seats[0])));
  assert.equal(card.verdict.them, round50(strength(seats[1])));
  assert.equal(card.allies.length, seats.length - 2);
  card.allies.forEach((al, j) => {
    assert.equal(al.strength, strength(seats[2 + j]), `ally ${j} strength`);
    assert.equal(al.ore, seats[2 + j].ore, `ally ${j} ore`);
    assert.equal(al.flux, seats[2 + j].flux, `ally ${j} flux`);
  });
  // the first-attack time: card, generated warning and the computer seat's merged tuning all agree
  const lv = newAi(setup.players[1].ai, setup.seed, 1, seats[1].aiTune).lv;
  assert.equal(card.them.first, lv.first);
  assert.equal(card.verdict.first, clock(lv.first));
  const warn = setup.scenario.client.script.find((l) => l.id === 'first');
  assert.equal(warn.when.k, 'time');
  assert.equal(warn.when.sec, Math.max(0, Math.floor(lv.first / 20) - 60));
  // colours and teams
  setup.players.forEach((p, i) => assert.equal(p.color, COLORS[i]));
  assert.deepEqual(setup.players.map((p) => p.team), seats.length === 3 ? [0, 1, 0] : [0, 1]);
  assert.equal(setup.players[0].ai, null);
  // the verdict follows the threat function, and the Reserve toggle is the same battle with the Reserve switched
  assert.deepEqual(threat(card), card.threat);
  if (card.toggles.reserve) {
    const other = buildBattle(state, { ...op, reserve: !op.reserve }).card;
    assert.equal(card.toggles.reserve.you, other.you.strength);
    assert.equal(card.toggles.reserve.marks, other.threat.marks);
  }
  return { setup, card };
}

/** createGame twice: no skipped entry, supply headroom of at least 6 for every seat, the same hash twice */
function checkGame(setup, ticks = 0) {
  const g1 = createGame(setup), g2 = createGame(setup);
  assert.equal(g1.scenarioSkipped, 0, `${setup.map} skipped entries`);
  for (const p of g1.players) assert.ok(p.supplyCap >= Math.min(MAX_SUPPLY, p.supply + 6), `${p.name}: supply ${p.supply}/${p.supplyCap}`);
  for (let i = 0; i < ticks; i++) { step(g1); step(g2); }
  assert.equal(hashGame(g1), hashGame(g2));
  return g1;
}

test('the Brink example of 4.14 and 5.7: the card, the Why? rows and the setup', () => {
  const state = fixtureState({ turn: 5, hold: ['cinder', 'tallow', 'wren'], bloom: 1, gar: { tallow: 0 }, strikes: [{ src: 'pale', tgt: 'tallow', S: 2 }] });
  const { setup, card } = checkCardMatchesSetup(state, { op: 'assault', sys: 'brink' });
  assert.equal(card.you.strength, 1625);
  assert.equal(card.them.strength, 1845);
  assert.deepEqual(card.verdict, { word: 'Favourable', marks: 1, you: 1650, them: 1850, first: '5:00' });
  assert.equal(card.toggles.reserve.youShown, 2400);
  assert.equal(card.lines.reward, '+ Win: Muster yard (4 Riflemen in every battle). Opens Rootfall');
  assert.deepEqual(card.lines.pros.map((l) => l.id), ['ally', 'support']);
  assert.deepEqual(card.lines.cons.map((l) => l.id), ['strike', 'bloom', 'towers']);
  assert.equal(setup.map, 'yard');
  assert.deepEqual(setup.scenario.seats.map((s) => s.start), [0, 2, 1]);
  assert.deepEqual(setup.scenario.seats[1].pre, ['t_supply', 't_den', 't_spine', 't_pool', 't_extract', 't_spine']);
  assert.deepEqual(setup.scenario.seats[1].units, [['t_skitter', 8], ['t_spitter', 3]]);
  assert.deepEqual(setup.scenario.seats[1].aiTune, { maxWorkers: 30, maxProd: 4, maxHubs: 2 });
  assert.equal(setup.scenario.client.script[0].when.sec, 240);
  // with the Reserve: the setup of 5.7
  const r = checkCardMatchesSetup(state, { op: 'assault', sys: 'brink', reserve: true });
  assert.equal(r.setup.scenario.seats[0].ore, 1200);
  assert.deepEqual(r.setup.scenario.seats[0].pre, ['f_supply', 'f_barracks', 'f_turret', 'f_extract']);
  assert.deepEqual(r.setup.scenario.seats[0].units, [['f_rifle', 4], ['f_gren', 2]]);
  assert.equal(r.card.you.strength, 2375);
  checkGame(r.setup, 20);
});

test('battle seeds are a deterministic hash of (campaign seed, turn, system)', () => {
  assert.equal(battleSeed(123, 5, 'brink'), battleSeed(123, 5, 'brink'));
  const seen = new Set();
  for (const s of [1, 2, -5]) for (const t of [1, 2]) for (const id of SYSTEM_IDS) seen.add(battleSeed(s, t, id));
  assert.equal(seen.size, 3 * 2 * SYSTEM_IDS.length);
  const a = buildBattle(fixtureState({ seed: 99 }), { op: 'assault', sys: 'tallow' });
  const b = buildBattle(fixtureState({ seed: 99 }), { op: 'assault', sys: 'tallow' });
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------- every battle builds

/** every connected set of your systems (with the stance it needs), deterministic order */
function heldSets() {
  const ids = SYSTEM_IDS.filter((id) => id !== 'anchor' && id !== 'deepbriar');
  const out = [];
  for (let mask = 0; mask < 1 << ids.length; mask++) {
    const hold = ids.filter((_, i) => mask & (1 << i));
    const accord = hold.filter((id) => SYSTEMS[id].owner === 'L');
    const stances = accord.length ? ['war'] : ['neutral', 'pact'];
    for (const stance of stances) {
      if (stance === 'pact' && hold.includes('tallow')) continue;
      const s = fixtureState({ hold, stance });
      const sup = supplied(s);
      if (hold.every((id) => sup.has(id))) out.push({ hold, stance });
    }
  }
  return out;
}

test('every system, in supply and cut off, at support 1 to 3 and Bloom 0 to 3, builds a clean game', () => {
  const seen = new Map(); // (system, cut, support, ally) -> fixture options
  for (const { hold, stance } of heldSets()) {
    const s = fixtureState({ hold, stance });
    const sup = supplied(s);
    for (const X of SYSTEM_IDS) {
      const o = s.sys[X].owner;
      const near = SYSTEMS[X].links.some((n) => s.sys[n].owner === 'P' && sup.has(n))
        || (stance === 'pact' && o === 'T' && SYSTEMS[X].links.some((n) => s.sys[n].owner === 'L'));
      if (!near || o === 'P' || (o === 'L' && stance === 'pact')) continue;
      const op = o === 'I' ? 'relieve' : 'assault';
      const { card } = buildBattle(s, { op, sys: X });
      const key = `${X}/${card.them.cut}/${card.you.support}/${card.allies.length}`;
      if (!seen.has(key)) seen.set(key, { hold, stance, op, sys: X });
    }
  }
  // coverage: every system is fought in supply at support 1, and the reachable cut-off and support 2-3 cases exist
  const keys = [...seen.keys()];
  // (Lantern Shoal is only reachable through Chime Deep, whose fall cuts it off: it is always fought cut off, 3.4)
  for (const X of SYSTEM_IDS.filter((id) => id !== 'anchor' && id !== 'shoal')) assert.ok(keys.some((k) => k.startsWith(`${X}/false/1/`)), `${X} from one side`);
  for (const X of ['tallow', 'cinder', 'sunder', 'brink', 'narrows', 'glass', 'shoal', 'pale']) assert.ok(keys.some((k) => k.startsWith(`${X}/true/`)), `${X} cut off`);
  for (const sp of [2, 3]) assert.ok(keys.filter((k) => k.split('/')[2] === String(sp)).length >= 5, `support ${sp}`);
  let built = 0;
  for (const c of seen.values()) {
    for (let bloom = 0; bloom <= 3; bloom++) {
      const gather = c.hold.includes('rootfall') ? bloom : null; // the Gathering 0..3 at Deepbriar
      const state = fixtureState({ hold: c.hold, stance: c.stance, bloom, gather, tech: { w: bloom & 1, a: bloom >> 1 } });
      const ops = [{ op: c.op, sys: c.sys }];
      if (bloom === 3) ops.push({ op: c.op, sys: c.sys, reserve: true }, { op: c.op, sys: c.sys, relief: true });
      if (c.stance === 'pact' && (c.sys === 'gate' || c.sys === 'deepbriar')) ops.push({ op: c.op, sys: c.sys, host: true });
      for (const op of ops) {
        const { setup } = checkCardMatchesSetup(state, op);
        checkGame(setup, bloom === 3 && op === ops[0] ? 10 : 0);
        built++;
      }
    }
  }
  assert.ok(built > 300, `built ${built}`);
});

test('every defence at Garrison 0 to 3 builds a clean game (both strikers, strengths 1 to 3, with and without sites)', () => {
  let built = 0;
  for (const X of SYSTEM_IDS.filter((id) => id !== 'anchor')) {
    // a thin holding (the shortest chain to X) and a full one (everything you could hold in the west and north)
    const chains = { tallow: ['tallow'], cinder: ['cinder'], pale: ['pale'], wren: ['cinder', 'wren'], sunder: ['cinder', 'wren', 'sunder'],
      brink: ['cinder', 'brink'], narrows: ['pale', 'narrows'], glass: ['tallow', 'glass'], shoal: ['tallow', 'glass', 'chime', 'shoal'],
      rootfall: ['cinder', 'brink', 'rootfall'], gate: ['pale', 'narrows', 'gate'], chime: ['tallow', 'glass', 'chime'],
      deepbriar: ['cinder', 'brink', 'rootfall', 'deepbriar'] };
    const thin = chains[X];
    const full = [...new Set([...W, 'wren', 'brink', 'sunder', ...thin])];
    for (const hold of [thin, full]) {
      for (let g = 0; g <= 3; g++) {
        for (const [power, S] of [['T', 1], ['T', 2], ['T', 3], ['L', 2]]) {
          const stance = hold.some((id) => SYSTEMS[id].owner === 'L') || power === 'L' ? 'war' : 'neutral';
          const state = fixtureState({ hold, stance, gar: { [X]: g }, bloom: S - 1, tech: { w: 1, a: g & 1 }, strikes: [{ power, src: null, tgt: X, S }] });
          const { setup, card } = checkCardMatchesSetup(state, { op: 'defend', sys: X });
          assert.equal(card.op, 'defend');
          assert.equal(setup.players[1].name, 'Landing camp');
          checkGame(setup, g === 3 && S === 3 ? 10 : 0);
          built++;
        }
      }
    }
  }
  assert.ok(built >= 13 * 2 * 4 * 4);
});

test('the second road at Marrow Gate: a column in place of each Gun Turret of the forward base (4.4)', () => {
  const kit = (opts, op) => {
    const { setup, card } = checkCardMatchesSetup(fixtureState(opts), op);
    checkGame(setup);
    const k = setup.scenario.seats[0];
    const count = (list, t) => (list || []).filter((x) => x === t).length;
    const u = unitTotals(k.units);
    return { card, turrets: count(k.pre, 'f_turret'), barracks: count(k.pre, 'f_barracks'), rifles: u.f_rifle || 0, grens: u.f_gren || 0, column: card.why.find((m) => m.src === 'column') };
  };
  assert.deepEqual(KIT.column, { at: ['gate'], doc: 'fortress', units: [['f_rifle', 4], ['f_gren', 2]] });
  assert.equal(SYSTEMS.gate.doc, 'fortress');
  // from Rootfall and The Narrows (support 2): Habitat and Barracks, no turret, and the column beside the Muster yard's four
  const two = kit({ hold: [...N, 'pale', 'narrows'], bloom: 1 }, { op: 'assault', sys: 'gate' });
  assert.deepEqual([two.card.you.support, two.turrets, two.barracks, two.rifles, two.grens], [2, 0, 1, 8, 2]);
  assert.deepEqual(two.column.units, KIT.column.units);
  assert.ok(!two.card.why.find((m) => m.src === 'forward').pre.includes('f_turret'));
  // a Reserve comes on top of it
  const res = kit({ hold: [...N, 'pale', 'narrows'], bloom: 1 }, { op: 'assault', sys: 'gate', reserve: true });
  assert.deepEqual([res.turrets, res.rifles, res.grens], [0, 12, 4]);
  // the Pact corridor is a second side too
  const pact = kit({ hold: ['cinder', 'brink', 'sunder', 'wren', 'rootfall'], bloom: 1, stance: 'pact' }, { op: 'assault', sys: 'gate', host: true });
  assert.deepEqual([pact.card.you.support, pact.turrets, pact.rifles, pact.grens], [2, 0, 8, 2]);
  // from three sides (the war road, with Chime Deep): both Barracks, no turret, two columns in one row of the card
  const three = kit({ hold: [...N, 'pale', 'narrows', 'glass', 'chime'], bloom: 2, stance: 'war' }, { op: 'assault', sys: 'gate' });
  assert.deepEqual([three.card.you.support, three.turrets, three.barracks, three.rifles, three.grens], [3, 0, 2, 12, 4]);
  assert.match(three.column.label, /2 columns in place of the Gun Turrets/);
  // from one side there is no forward base, so no column either
  for (const hold of [N, [...W, 'narrows']]) {
    const one = kit({ hold, bloom: 1 }, { op: 'assault', sys: 'gate' });
    assert.deepEqual([one.card.you.support, one.turrets, one.grens, one.column], [1, 0, 0, undefined]);
  }
  // support 3 would bring two columns: reduced from the table, whatever the support
  for (let support = 2; support < KIT.forward.length; support++) {
    const towers = KIT.forward[support].filter((t) => t === 'f_turret').length;
    assert.equal(towers, support - 1, 'one Gun Turret, so one column, for each side after the first');
  }
  // every other battle keeps its Gun Turret: the other Fortress, the other battle on Crater Rim, a Garrison camp at
  // the Gate after it was lost, and the Gate's own defence
  const lost = fixtureState({ hold: [...N, 'pale', 'narrows'], bloom: 1 });
  lost.sys.gate = { ...lost.sys.gate, F: 1, cmd: 1, doc: 'garrison' };
  for (const [state, op] of [
    [fixtureState({ hold: W }), { op: 'assault', sys: 'narrows' }],
    [fixtureState({ hold: [...W, 'wren', 'brink', 'rootfall'], bloom: 1 }), { op: 'assault', sys: 'sunder' }],
    [fixtureState({ hold: [...W, 'wren', 'brink', 'sunder'], bloom: 1 }), { op: 'assault', sys: 'rootfall' }],
    [lost, { op: 'assault', sys: 'gate' }],
  ]) {
    const { card } = checkCardMatchesSetup(state, op);
    assert.ok(card.you.support >= 2 && card.you.pre.includes('f_turret') && !card.why.some((m) => m.src === 'column'), `${op.sys} keeps its turret`);
  }
  const held = kit({ hold: [...N, 'gate'], bloom: 2, strikes: [{ src: 'deepbriar', tgt: 'gate', S: 3 }] }, { op: 'defend', sys: 'gate' });
  assert.ok(held.turrets >= 2 && !held.column);
});

test('an ally starts with the ore its card shows', () => {
  const militia = checkCardMatchesSetup(fixtureState({ turn: 5, hold: ['cinder', 'wren', 'tallow'], wren: 'saved', bloom: 1 }), { op: 'assault', sys: 'brink', reserve: true });
  const al = militia.card.allies[0];
  assert.equal(al.kind, 'militia');
  assert.equal(al.ore, START_ORE);
  assert.equal(al.flux, 0);
  const g = createGame(militia.setup);
  assert.equal(g.players[2].ore, al.ore);
  assert.equal(g.players[2].flux, al.flux);
  assert.ok(militia.card.why.some((m) => m.seat === 2 && m.ore === START_ORE));
});

test('a landing camp plays as the Command its card shows (5.2: Command, then camp overrides)', () => {
  for (const relief of [false, true]) {
    const state = fixtureState({ hold: ['cinder'], gar: { cinder: 1 }, strikes: [{ src: 'brink', tgt: 'cinder', S: 2 }] });
    const { setup, card } = checkCardMatchesSetup(state, { op: 'defend', sys: 'cinder', relief });
    const C = COMMANDS[card.them.cmd];
    assert.equal(card.command, C.name);
    assert.equal(card.them.cmd, relief ? 0 : 1);
    assert.equal(setup.players[1].ai, C.level);
    const lv = createGame(setup).players[1].ai.lv;
    for (const [k, v] of Object.entries(C.tune || {})) assert.equal(lv[k], v, `${C.name} ${k}`);
    assert.equal(lv.first, card.them.first);
  }
});

// ---------------------------------------------------------------- measured cases (section 6, 9.3)

// [name, fixture options, operation, your strength, their strength, marks shown in section 6, stand-in band or null]
// Stand-in band from the better profile, 8 seeds scaled to 6, or 16 or 32 where 9.3 has them (campaignsim bandOf;
// measured 2026-12-22, docs/CAMPAIGN.md 9.3; the Deepbriar rows again after Deep Tier M2, the same day):
// 5-6 wins of 6 Favourable (1), 3-4 Even (2), 1-2 Hard (3), 0 Desperate (4).
const CASES = [
  ['Tallow Drift, turn 1', {}, { op: 'assault', sys: 'tallow' }, 400, 280, 1, 1],
  ['Tallow Drift after Cinder Step', { hold: ['cinder'] }, { op: 'assault', sys: 'tallow' }, 900, 280, 1, 1],
  ['Tallow Drift cut off', { hold: ['cinder', 'pale'] }, { op: 'assault', sys: 'tallow' }, 1800, 62, 1, 1],
  ['Cinder Step, turn 1', {}, { op: 'assault', sys: 'cinder' }, 400, 422, 1, 1],
  ['Cinder Step after Tallow Drift', { hold: ['tallow'] }, { op: 'assault', sys: 'cinder' }, 675, 422, 1, 1],
  ['Cinder Step third', { hold: ['pale', 'tallow'] }, { op: 'assault', sys: 'cinder' }, 1675, 342, 1, 1],
  ['Pale Ford, turn 1', {}, { op: 'assault', sys: 'pale' }, 400, 1012, 2, 2],
  ['Pale Ford after Cinder Step', { hold: ['cinder'] }, { op: 'assault', sys: 'pale' }, 1350, 932, 1, 1],
  ['Pale Ford after Tallow Drift', { hold: ['tallow'] }, { op: 'assault', sys: 'pale' }, 1225, 932, 1, 1],
  ['Pale Ford third', { hold: ['cinder', 'tallow'] }, { op: 'assault', sys: 'pale' }, 2075, 852, 1, 1],
  ['Wren Hold, second battle', { hold: ['cinder'], battles: 1, turn: 2 }, { op: 'relieve', sys: 'wren' }, 900, 770, 1, 1],
  ['Wren Hold, later', { hold: ['cinder'], battles: 2, turn: 3 }, { op: 'relieve', sys: 'wren' }, 900, 770, 1, 1],
  ['Wren Hold, Bloom 1', { hold: W, bloom: 1, battles: 4, turn: 5 }, { op: 'relieve', sys: 'wren' }, 1175, 1075, 1, 1],
  ['Wren Hold fallen, Bloom 1', { hold: W, bloom: 1, wren: 'fallen', turn: 7 }, { op: 'assault', sys: 'wren' }, 1175, 1300, null, 1],
  ['Sunder Rock from Wren Hold', { hold: [...W, 'wren'] }, { op: 'assault', sys: 'sunder' }, 1175, 852, 1, 1],
  ['Sunder Rock cut off, Bloom 1', { hold: ['cinder', 'tallow', 'brink', 'rootfall'], bloom: 1 }, { op: 'assault', sys: 'sunder' }, 1375, 156, 1, 1],
  ['Brink thin', { hold: ['cinder'] }, { op: 'assault', sys: 'brink' }, 900, 1540, 2, 2],
  ['Brink thin, Reserve', { hold: ['cinder'] }, { op: 'assault', sys: 'brink', reserve: true }, 1650, 1540, 1, 1],
  ['Brink with the militia', { hold: ['cinder', 'wren'] }, { op: 'assault', sys: 'brink' }, 1350, 1540, 1, 1],
  ['Brink from Cinder Step, west, Bloom 1', { hold: W, bloom: 1 }, { op: 'assault', sys: 'brink' }, 1175, 1845, 2, 1],
  ['Brink with the militia, west, Bloom 1', { hold: [...W, 'wren'], bloom: 1 }, { op: 'assault', sys: 'brink' }, 1625, 1845, 1, 1],
  ['Brink cut off, Bloom 1', { hold: ['cinder', 'tallow', 'wren', 'sunder', 'rootfall'], bloom: 1 }, { op: 'assault', sys: 'brink' }, 2250, 710, 1, 1],
  ['The Narrows from Pale Ford', { hold: W }, { op: 'assault', sys: 'narrows' }, 1625, 2562, 2, 3],
  ['The Narrows, Bloom 1', { hold: W, bloom: 1 }, { op: 'assault', sys: 'narrows' }, 1625, 2867, 2, 3],
  ['The Narrows, Bloom 1, Reserve', { hold: W, bloom: 1 }, { op: 'assault', sys: 'narrows', reserve: true }, 2375, 2867, 2, 2],
  ['The Narrows, Reserve and Muster yard', { hold: [...W, 'brink'], bloom: 1 }, { op: 'assault', sys: 'narrows', reserve: true }, 2675, 2867, 1, 1],
  ['The Narrows cut off', { hold: ['cinder', 'brink', 'rootfall', 'gate'], bloom: 1 }, { op: 'assault', sys: 'narrows' }, 1100, 1503, 1, 1],
  ['Glass Verge, first strike', { hold: W }, { op: 'assault', sys: 'glass' }, 1175, 900, 2, 2],
  ['Glass Verge, Reserve', { hold: W }, { op: 'assault', sys: 'glass', reserve: true }, 1925, 900, 1, 1],
  ['Glass Verge from Tallow and The Narrows', { hold: [...W, 'narrows', 'brink'] }, { op: 'assault', sys: 'glass' }, 1825, 900, 1, 1],
  ['Glass Verge cut off', { hold: [...W, 'narrows', 'brink', 'gate', 'chime', 'rootfall'], stance: 'war', tech: { w: 0, a: 1 } }, { op: 'assault', sys: 'glass' }, 2475, 450, 1, 1],
  ['Lantern Shoal cut off', { hold: [...W, 'brink', 'glass', 'chime'], stance: 'war', tech: { w: 1, a: 1 } }, { op: 'assault', sys: 'shoal' }, 1775, 450, 1, 1],
  ['Rootfall north rush', { hold: ['cinder', 'brink'] }, { op: 'assault', sys: 'rootfall' }, 1100, 2042, 3, 3],
  ['Rootfall north rush, Reserve', { hold: ['cinder', 'brink'] }, { op: 'assault', sys: 'rootfall', reserve: true }, 1950, 2042, 1, 1],
  ['Rootfall from Brink, west, Bloom 1', { hold: [...W, 'brink'], bloom: 1 }, { op: 'assault', sys: 'rootfall' }, 1375, 2347, 3, 4],
  ['Rootfall from Brink, west, Bloom 1, Reserve', { hold: [...W, 'brink'], bloom: 1 }, { op: 'assault', sys: 'rootfall', reserve: true }, 2225, 2347, 2, 1],
  ['Rootfall balanced, Bloom 1', { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 1 }, { op: 'assault', sys: 'rootfall' }, 2000, 2267, 2, 1],
  ['Rootfall balanced, Bloom 2', { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 2 }, { op: 'assault', sys: 'rootfall' }, 2000, 2572, 2, 3],
  ['Rootfall balanced, Bloom 3', { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 3 }, { op: 'assault', sys: 'rootfall' }, 2000, 2952, 3, 4],
  ['Rootfall balanced, Bloom 3, Reserve', { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 3 }, { op: 'assault', sys: 'rootfall', reserve: true }, 2850, 2952, 1, 1],
  ['Rootfall from Marrow Gate, Bloom 2', { hold: [...W, 'narrows', 'gate'], bloom: 2 }, { op: 'assault', sys: 'rootfall' }, 1175, 2652, 3, 4],
  ['Rootfall from Marrow Gate, Bloom 2, Reserve', { hold: [...W, 'narrows', 'gate'], bloom: 2 }, { op: 'assault', sys: 'rootfall', reserve: true }, 1925, 2652, 2, 2],
  ['Rootfall from Marrow Gate and Brink, Bloom 2', { hold: [...W, 'narrows', 'gate', 'brink'], bloom: 2 }, { op: 'assault', sys: 'rootfall' }, 1825, 2572, 2, 3],
  ['Marrow Gate from Rootfall, Bloom 1', { hold: N, bloom: 1 }, { op: 'assault', sys: 'gate' }, 1550, 3385, 3, 4],
  ['Marrow Gate from Rootfall, Reserve', { hold: N, bloom: 1 }, { op: 'assault', sys: 'gate', reserve: true }, 2400, 3385, 2, 1],
  ['Marrow Gate from Rootfall and The Narrows', { hold: [...N, 'pale', 'narrows'], bloom: 1 }, { op: 'assault', sys: 'gate' }, 2450, 3305, 2, 1],
  ['Marrow Gate from Rootfall and The Narrows, Reserve', { hold: [...N, 'pale', 'narrows'], bloom: 1 }, { op: 'assault', sys: 'gate', reserve: true }, 3300, 3305, 1, 1],
  ['Marrow Gate from The Narrows alone', { hold: [...W, 'narrows'], bloom: 1 }, { op: 'assault', sys: 'gate' }, 1175, 3385, 4, 4],
  ['Marrow Gate from The Narrows, Reserve', { hold: [...W, 'narrows'], bloom: 1 }, { op: 'assault', sys: 'gate', reserve: true }, 1925, 3385, 2, 3],
  ['Marrow Gate, Pact host', { hold: ['cinder', 'brink', 'sunder', 'wren', 'rootfall'], bloom: 1, stance: 'pact' }, { op: 'assault', sys: 'gate', host: true }, 2175, 3385, 1, 1],
  ['Marrow Gate, Pact, no host', { hold: ['cinder', 'brink', 'sunder', 'wren', 'rootfall'], bloom: 1, stance: 'pact' }, { op: 'assault', sys: 'gate' }, 2175, 3385, 2, 3],
  ['Chime Deep', { hold: [...W, 'narrows', 'glass', 'gate', 'brink', 'rootfall'], stance: 'war', tech: { w: 1, a: 0 } }, { op: 'assault', sys: 'chime' }, 2025, 2312, 2, 2],
  ['Deepbriar north rush', { hold: ['cinder', 'brink', 'rootfall'], bloom: 1, gather: 0 }, { op: 'assault', sys: 'deepbriar' }, 1100, 4345, 4, 4],
  ['Deepbriar one door', { hold: N, bloom: 1, gather: 0 }, { op: 'assault', sys: 'deepbriar' }, 1550, 4345, 4, 4],
  ['Deepbriar one door, Reserve', { hold: N, bloom: 1, gather: 0 }, { op: 'assault', sys: 'deepbriar', reserve: true }, 2400, 4345, 3, 2],
  ['Deepbriar two doors', { hold: [...N, 'gate'], bloom: 1, gather: 0 }, { op: 'assault', sys: 'deepbriar' }, 2000, 3125, 2, 1],
  ['Deepbriar two doors, Gathering 1', { hold: [...N, 'gate'], bloom: 1, gather: 1 }, { op: 'assault', sys: 'deepbriar' }, 2000, 3412, 2, 2],
  ['Deepbriar two doors, Gathering 2', { hold: [...N, 'gate'], bloom: 1, gather: 2 }, { op: 'assault', sys: 'deepbriar' }, 2000, 3700, 3, 2],
  ['Deepbriar two doors, Gathering 3 (the cap)', { hold: [...N, 'gate'], bloom: 1, gather: 3 }, { op: 'assault', sys: 'deepbriar' }, 2000, 4062, 3, 3],
  ['Deepbriar two doors, Reserve', { hold: [...N, 'gate'], bloom: 1, gather: 0 }, { op: 'assault', sys: 'deepbriar', reserve: true }, 2850, 3125, 1, 2],
  ['Deepbriar two doors, Reserve, Gathering 1', { hold: [...N, 'gate'], bloom: 1, gather: 1 }, { op: 'assault', sys: 'deepbriar', reserve: true }, 2850, 3412, 2, 1],
  ['Deepbriar two doors, Reserve, Gathering 2', { hold: [...N, 'gate'], bloom: 1, gather: 2 }, { op: 'assault', sys: 'deepbriar', reserve: true }, 2850, 3700, 2, 1],
  ['Deepbriar two doors, Reserve, Gathering 3 (the cap)', { hold: [...N, 'gate'], bloom: 1, gather: 3 }, { op: 'assault', sys: 'deepbriar', reserve: true }, 2850, 4062, 2, 1],
  ['Deepbriar two doors, relief, Gathering 3 (the cap)', { hold: [...N, 'gate'], bloom: 1, gather: 3 }, { op: 'assault', sys: 'deepbriar', relief: true }, 2850, 4062, 2, 1],
  ['Deepbriar Pact host', { hold: ['cinder', 'brink', 'sunder', 'wren', 'rootfall'], bloom: 1, gather: 0, stance: 'pact' }, { op: 'assault', sys: 'deepbriar', host: true }, 1725, 3205, 2, 1],
  ['Deepbriar Pact host, Gathering 2', { hold: ['cinder', 'brink', 'sunder', 'wren', 'rootfall'], bloom: 1, gather: 2, stance: 'pact' }, { op: 'assault', sys: 'deepbriar', host: true }, 1725, 3855, 2, 2],
  ['Deepbriar Pact host, Reserve', { hold: ['cinder', 'brink', 'sunder', 'wren', 'rootfall'], bloom: 1, gather: 0, stance: 'pact' }, { op: 'assault', sys: 'deepbriar', host: true, reserve: true }, 2575, 3205, 1, 1],
  ['Deepbriar Pact and Marrow Gate, host', { hold: ['cinder', 'brink', 'sunder', 'wren', 'rootfall', 'gate'], bloom: 1, gather: 0, stance: 'pact' }, { op: 'assault', sys: 'deepbriar', host: true }, 2175, 3125, 1, 1],
  ['Deepbriar war', { hold: [...N, 'pale', 'glass', 'chime', 'shoal'], bloom: 2, gather: 1, stance: 'war', tech: { w: 1, a: 1 } }, { op: 'assault', sys: 'deepbriar' }, 2950, 4937, 2, 2],
  ['Deepbriar without Rootfall', { hold: [...W, 'narrows', 'gate'], bloom: 2 }, { op: 'assault', sys: 'deepbriar' }, 1175, 3510, 4, 4],
  ['Deepbriar without Rootfall, Reserve', { hold: [...W, 'narrows', 'gate'], bloom: 2 }, { op: 'assault', sys: 'deepbriar', reserve: true }, 1925, 3510, 2, 2],
  ['Defence: Cinder Step, Garrison 1, strength 2', { hold: ['cinder', 'tallow'], bloom: 1, strikes: [{ src: 'brink', tgt: 'cinder', S: 2 }] }, { op: 'defend', sys: 'cinder' }, 1525, 1495, 1, 1],
  ['Defence: Cinder Step, Garrison 0', { hold: ['cinder', 'tallow'], bloom: 1, gar: { cinder: 0 }, strikes: [{ src: 'brink', tgt: 'cinder', S: 2 }] }, { op: 'defend', sys: 'cinder' }, 1175, 1495, 2, 1],
  ['Defence: Tallow Drift alone, strength 1 (override)', { hold: ['tallow'], gar: { tallow: 0 }, strikes: [{ src: 'pale', tgt: 'tallow', S: 1 }] }, { op: 'defend', sys: 'tallow' }, 775, 947, 4, 4],
  ['Defence: Tallow Drift alone, strength 2 (override)', { hold: ['tallow'], bloom: 1, gar: { tallow: 0 }, strikes: [{ src: 'pale', tgt: 'tallow', S: 2 }] }, { op: 'defend', sys: 'tallow' }, 775, 1495, 4, 4],
  ['Defence: Pale Ford, Garrison 1, strength 3', { hold: ['pale', 'tallow'], bloom: 2, strikes: [{ src: 'narrows', tgt: 'pale', S: 3 }] }, { op: 'defend', sys: 'pale' }, 1325, 2042, 3, 3],
  ['Defence: Pale Ford, Garrison 0', { hold: ['pale', 'tallow'], bloom: 2, gar: { pale: 0 }, strikes: [{ src: 'narrows', tgt: 'pale', S: 3 }] }, { op: 'defend', sys: 'pale' }, 975, 2042, 4, 4],
  ['Defence: Brink, Garrison 1, strength 3', { hold: [...W, 'wren', 'sunder', 'brink'], wren: 'fallen', bloom: 2, strikes: [{ src: 'rootfall', tgt: 'brink', S: 3 }] }, { op: 'defend', sys: 'brink' }, 2100, 2042, 1, 1],
  ['Defence: Brink, Garrison 0', { hold: [...W, 'wren', 'sunder', 'brink'], wren: 'fallen', bloom: 2, gar: { brink: 0 }, strikes: [{ src: 'rootfall', tgt: 'brink', S: 3 }] }, { op: 'defend', sys: 'brink' }, 1750, 2042, 1, 1],
  ['Defence: Tallow Drift, Accord strike', { hold: ['tallow', 'cinder', 'pale'], stance: 'war', strikes: [{ power: 'L', src: 'glass', tgt: 'tallow', S: 2 }] }, { op: 'defend', sys: 'tallow' }, 1925, 1225, 1, 1],
  ['Retake Cinder Step from Anchor, Bloom 1 (override)', { lost: ['cinder'], bloom: 1 }, { op: 'assault', sys: 'cinder' }, 400, 1112, 4, 4],
  ['Retake Cinder Step with relief, Bloom 1', { lost: ['cinder'], bloom: 1 }, { op: 'assault', sys: 'cinder', relief: true }, 1250, 1112, 1, 1],
  ['Retake Cinder Step from Anchor with Tallow Drift held, Bloom 1', { hold: ['tallow'], lost: ['cinder'], bloom: 1 }, { op: 'assault', sys: 'cinder' }, 675, 1112, 3, 4],
  ['Retake Cinder Step with Tallow Drift held and a Reserve, Bloom 1', { hold: ['tallow'], lost: ['cinder'], bloom: 1 }, { op: 'assault', sys: 'cinder', reserve: true }, 1525, 1112, 1, 2],
  ['Retake Cinder Step from Anchor and Pale Ford, Bloom 1', { hold: ['pale', 'tallow'], lost: ['cinder'], bloom: 1 }, { op: 'assault', sys: 'cinder' }, 1675, 1032, 1, 2],
  ['Retake Cinder Step from Anchor, Bloom 0', { lost: ['cinder'] }, { op: 'assault', sys: 'cinder' }, 400, 807, 2, 2],
  ['Retake Cinder Step with relief, Bloom 0', { lost: ['cinder'] }, { op: 'assault', sys: 'cinder', relief: true }, 1250, 807, 1, 1],
  ['Retake Cinder Step from Anchor and Pale Ford, Bloom 0', { hold: ['pale', 'tallow'], lost: ['cinder'] }, { op: 'assault', sys: 'cinder' }, 1675, 727, 1, 1],
];

test('measured cases of section 6: strengths and marks as documented, marks within one step of the stand-in', () => {
  let same = 0, measured = 0;
  for (const [name, opts, op, you, them, marks, band] of CASES) {
    const { setup, card } = checkCardMatchesSetup(fixtureState(opts), op);
    assert.equal(card.you.strength, you, `${name}: your strength`);
    assert.equal(card.them.strength, them, `${name}: their strength`);
    if (marks !== null) assert.equal(card.threat.marks, marks, `${name}: marks`);
    if (band !== null) {
      measured++;
      assert.ok(Math.abs(card.threat.marks - band) <= 1, `${name}: marks ${card.threat.marks}, stand-in band ${band}`);
      if (card.threat.marks === band) same++;
    }
    checkGame(setup);
  }
  assert.ok(measured >= 60);
  assert.ok(same * 2 >= measured, `formula in the stand-in's band for ${same} of ${measured}`);
});

test('Marrow Gate: the card never marks an approach easier than one the stand-in found better (9.3, exception 1)', () => {
  const gate = CASES.filter(([, , op, , , marks, band]) => op.sys === 'gate' && op.op === 'assault' && marks !== null && band !== null);
  assert.ok(gate.length >= 8);
  for (const [a, , , , , ma, ba] of gate) {
    for (const [b, , , , , mb, bb] of gate) if (ma < mb) assert.ok(ba <= bb, `"${a}" is marked easier than "${b}" and was measured harder`);
  }
  // pillar 1: the second side is a step easier than one side, on the card and for the stand-in (14 against 6 of 16)
  const row = (name) => gate.find((c) => c[0] === name);
  const one = row('Marrow Gate from Rootfall, Bloom 1'), two = row('Marrow Gate from Rootfall and The Narrows');
  assert.ok(two[5] < one[5] && two[6] < one[6]);
});

test('the five hand-entered overrides of 4.8 apply to exactly their battles', () => {
  assert.equal(Object.keys(OVERRIDES).length, 5);
  const tallow = buildBattle(fixtureState({ hold: ['tallow'], gar: { tallow: 0 }, strikes: [{ src: 'pale', tgt: 'tallow', S: 1 }] }), { op: 'defend', sys: 'tallow' }).card;
  assert.deepEqual([tallow.threat.formula, tallow.threat.marks, tallow.threat.override], [1, 4, true]);
  const tallowS2 = buildBattle(fixtureState({ hold: ['tallow'], bloom: 1, gar: { tallow: 0 }, strikes: [{ src: 'pale', tgt: 'tallow', S: 2 }] }), { op: 'defend', sys: 'tallow' }).card;
  assert.deepEqual([tallowS2.threat.formula, tallowS2.threat.marks, tallowS2.threat.override], [3, 4, true]);
  const tallowG1 = buildBattle(fixtureState({ hold: ['tallow'], strikes: [{ src: 'pale', tgt: 'tallow', S: 1 }] }), { op: 'defend', sys: 'tallow' }).card;
  assert.equal(tallowG1.threat.override, false);
  // Marrow Gate from The Narrows alone had an override while its bank was 700. At 900 the formula is within one band
  // of the measurement (Desperate against Hard), so the card shows the formula again.
  const gate = buildBattle(fixtureState({ hold: [...W, 'narrows'], bloom: 1 }), { op: 'assault', sys: 'gate' }).card;
  assert.deepEqual([gate.threat.formula, gate.threat.marks, gate.threat.override], [4, 4, false]);
  // Cinder Step retaken from Anchor with nothing else held, at Bloom 1: formula Even, stand-in 0 of 8. With anything
  // else behind it, or at Bloom 0, the card shows the formula.
  const retake = buildBattle(fixtureState({ lost: ['cinder'], bloom: 1 }), { op: 'assault', sys: 'cinder' }).card;
  assert.deepEqual([retake.threat.formula, retake.threat.marks, retake.threat.override], [2, 4, true]);
  // 2026-12-22 (after the faction balance pass): the same retake with Tallow Drift held (stand-in 1 of 32) and Rootfall
  // from two sides at Bloom 3 without a Reserve (0 of 16) read Hard, one band kinder than the stand-in
  const retakeFlux = buildBattle(fixtureState({ lost: ['cinder'], bloom: 1, hold: ['tallow'] }), { op: 'assault', sys: 'cinder' }).card;
  assert.deepEqual([retakeFlux.threat.formula, retakeFlux.threat.marks, retakeFlux.threat.override], [2, 3, true]);
  const bloom3 = { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 3 };
  const root3 = buildBattle(fixtureState(bloom3), { op: 'assault', sys: 'rootfall' }).card;
  assert.deepEqual([root3.threat.formula, root3.threat.marks, root3.threat.override], [2, 3, true]);
  for (const [opts, op] of [
    [{ lost: ['cinder'] }, { op: 'assault', sys: 'cinder' }],
    [{ lost: ['cinder'], bloom: 1, hold: ['tallow'] }, { op: 'assault', sys: 'cinder', reserve: true }],
    [{ lost: ['cinder'], bloom: 1 }, { op: 'assault', sys: 'cinder', relief: true }],
    [{ bloom: 1 }, { op: 'assault', sys: 'cinder' }],
    [bloom3, { op: 'assault', sys: 'rootfall', reserve: true }],
    [{ ...bloom3, bloom: 2 }, { op: 'assault', sys: 'rootfall' }],
    [{ ...bloom3, level: 'standard' }, { op: 'assault', sys: 'rootfall' }],
  ]) assert.equal(buildBattle(fixtureState(opts), op).card.threat.override, false, JSON.stringify(opts));
});

test('timings come from the merged aiTune: Command, doctrine, camp, the Siege opener and the Easy floor', () => {
  const first = (opts, op) => buildBattle(fixtureState(opts), op).card.verdict.first;
  assert.equal(first({}, { op: 'assault', sys: 'tallow' }), '8:00'); // Scattered
  assert.equal(first({}, { op: 'assault', sys: 'pale' }), '5:00'); // Organised
  assert.equal(first({ hold: ['cinder', 'brink'] }, { op: 'assault', sys: 'rootfall' }), '3:30'); // Rush
  assert.equal(first({ hold: W }, { op: 'assault', sys: 'narrows' }), '8:00'); // Fortress
  assert.equal(first({ hold: W }, { op: 'assault', sys: 'glass' }), '7:00'); // Enclave
  assert.equal(first({ hold: ['cinder'], battles: 1 }, { op: 'relieve', sys: 'wren' }), '7:00'); // Siege opener
  assert.equal(first({ hold: ['cinder'], battles: 2 }, { op: 'relieve', sys: 'wren' }), '4:30'); // Siege
  assert.equal(first({ hold: ['cinder'], strikes: [{ src: 'brink', tgt: 'cinder', S: 1 }] }, { op: 'defend', sys: 'cinder' }), '3:00'); // camp
  assert.equal(first({ hold: ['cinder', 'brink'], level: 'easy' }, { op: 'assault', sys: 'rootfall' }), '7:00'); // Easy: not before 7:00
  assert.equal(first({ level: 'easy' }, { op: 'assault', sys: 'tallow' }), '8:00');
  assert.equal(first({ hold: ['cinder', 'brink'], level: 'standard' }, { op: 'assault', sys: 'rootfall' }), '3:30'); // no floor
  // a cut-off Organised commander is Scattered: easy, 8:00
  const cut = buildBattle(fixtureState({ hold: ['cinder', 'pale'] }), { op: 'assault', sys: 'tallow' }).card;
  assert.equal(cut.command, 'Scattered');
  assert.equal(cut.them.cut, true);
  // the warning line names the doctrine
  const rush = buildBattle(fixtureState({ hold: ['cinder', 'brink'] }), { op: 'assault', sys: 'rootfall' }).setup.scenario.client.script[0];
  assert.deepEqual([rush.when.sec, rush.say[0]], [150, 'penn']);
  assert.match(rush.say[1], /rush/);
});

test('allies, starts and seats follow 6.1', () => {
  const relief = buildBattle(fixtureState({ hold: ['cinder'] }), { op: 'relieve', sys: 'wren' });
  assert.equal(relief.setup.scenario.client.keep, 2);
  assert.deepEqual(relief.setup.players.map((p) => p.name), ['Commander', 'Wren Hold brood', 'Wren militia']);
  assert.equal(relief.card.lines.cons[0].id, 'favour');
  const host = buildBattle(fixtureState({ hold: ['cinder', 'brink', 'rootfall'], stance: 'pact', bloom: 1, gather: 0 }), { op: 'assault', sys: 'deepbriar', host: true });
  assert.equal(host.setup.players[2].faction, 'lumen');
  assert.equal(host.setup.scenario.seats[2].start, 1);
  assert.deepEqual(host.setup.scenario.seats[2].up, { w: 1, a: 0 });
  assert.equal(host.setup.scenario.seats[2].aiTune.first, 8400);
  assert.equal(host.card.them.brood, false, 'the host holds the Gate brood off');
  const noHost = buildBattle(fixtureState({ hold: ['cinder', 'brink', 'rootfall'], stance: 'pact', bloom: 1, gather: 0 }), { op: 'assault', sys: 'deepbriar' });
  assert.equal(noHost.card.them.brood, true);
  // the Apex commander plays Hard without Hard Thornkin's doctrine (CAMPAIGN.md 9.3, Deep Tier M2)
  assert.equal(noHost.setup.players[1].ai, 'hard');
  assert.equal(noHost.setup.scenario.seats[1].aiTune.fxHard, false);
  assert.equal(newAi('hard', 1, 1, noHost.setup.scenario.seats[1].aiTune).lv.fxHard, false);
  assert.equal(noHost.card.toggles.host.on, false);
  assert.equal(noHost.card.toggles.host.you, noHost.card.you.strength);
  const two = buildBattle(fixtureState(), { op: 'assault', sys: 'tallow' });
  assert.deepEqual(two.setup.scenario.seats.map((s) => s.start), [0, 1]);
  assert.equal(two.setup.scenario.seats[1].aiTune, undefined);
  // illegal operations throw
  assert.throws(() => buildBattle(fixtureState(), { op: 'assault', sys: 'anchor' }));
  assert.throws(() => buildBattle(fixtureState(), { op: 'defend', sys: 'tallow' }));
  assert.throws(() => buildBattle(fixtureState(), { op: 'relieve', sys: 'brink' }));
  assert.throws(() => buildBattle(fixtureState(), { op: 'fortify', sys: 'tallow' }));
});

test('card lines: the reward first, at most two more pros, every always-con then up to three', () => {
  const pale = buildBattle(fixtureState(), { op: 'assault', sys: 'pale' }).card;
  assert.equal(pale.verdict.word, 'Even');
  assert.deepEqual(pale.lines.cons.map((l) => l.id), ['thin', 'fed', 'towers']); // 6.5: thin support, fed by 3, towers 1
  assert.match(pale.lines.reward, /Junction/);
  const glass = buildBattle(fixtureState({ hold: W, turn: 4 }), { op: 'assault', sys: 'glass' }).card;
  assert.equal(glass.lines.cons[0].id, 'war');
  const root = buildBattle(fixtureState({ hold: ['cinder', 'brink'], turn: 4 }), { op: 'assault', sys: 'rootfall' }).card;
  assert.deepEqual(root.lines.cons.slice(0, 1).map((l) => l.id), ['talks']);
  assert.equal(root.lines.pros[0].id, 'special');
  const src = buildBattle(fixtureState({ hold: ['cinder'], strikes: [{ src: 'pale', tgt: 'cinder', S: 1 }] }), { op: 'assault', sys: 'pale' }).card;
  assert.equal(src.lines.pros[0].text, '+ Cancels the strike on Cinder Step');
  assert.ok(src.lines.allCons.some((l) => l.id === 'home'));
  assert.equal(src.them.home, 1);
  for (const [, opts, op] of CASES) {
    const l = buildBattle(fixtureState(opts), op).card.lines;
    assert.ok(l.reward.startsWith('+ Win: '));
    assert.ok(l.pros.length <= 2);
    const always = l.allCons.filter((c) => c.always).length;
    assert.ok(l.cons.length <= Math.max(3, always));
    assert.ok(l.lose.startsWith('If you lose: '));
  }
  const cutCard = buildBattle(fixtureState({ hold: ['cinder', 'pale'] }), { op: 'assault', sys: 'tallow' }).card;
  assert.ok(cutCard.lines.pros.some((l) => l.id === 'cut'));
  const cutsOff = buildBattle(fixtureState({ hold: ['cinder', 'tallow'] }), { op: 'assault', sys: 'pale' }).card;
  assert.ok(cutsOff.lines.allPros.every((l) => l.id !== 'cutsOff'));
  const narrowsCut = buildBattle(fixtureState({ hold: ['cinder', 'brink', 'rootfall'] }), { op: 'assault', sys: 'gate' }).card;
  assert.match(narrowsCut.lines.allPros.find((l) => l.id === 'cutsOff').text, /The Narrows/);
});

test('strength() follows 4.5 and the example of 5.7', () => {
  assert.equal(strength({ ore: 1200, flux: 200, workers: 10, pre: ['f_supply', 'f_barracks', 'f_turret', 'f_extract'], units: [['f_rifle', 4], ['f_gren', 2]], up: { w: 0, a: 0 } }), 2375);
  assert.equal(strength({ ore: 0, flux: 0 }), 0);
  assert.equal(strength({ ore: 10, flux: 5, up: { w: 1, a: 2 }, workers: 7, pre: [['f_supply', 3, 3]] }), 10 + 5 + 600 + 100);
  // the threat coefficients are data, and the marks need no floating point
  assert.equal(THREAT.base, 800);
  const card = { op: 'assault', you: { strength: 1200 }, them: { strength: 1200, cmd: 1, doc: 'garrison', power: 'T' }, allies: [], key: null };
  assert.equal(threat(card).marks, 1); // 2000 / 2000
  card.them.strength = 1960; // 2760 / 2400 = 1.15 exactly: the next step
  assert.equal(threat(card).marks, 2);
  assert.equal(START_ORE, 50);
  assert.equal(FACTIONS.thorn.supply, 't_supply');
});

test('difficulty levels (CAMPAIGN.md 4.18, 9.5): pinned cards of the rows the levels were calibrated on', () => {
  // you / them / marks / Command that plays, per level (the Citadel without standing Thrashers and Chime Deep's bank 550
  // since 2026-12-22). Change these only with a campaignsim run (odds --levels --level L --stand casual) recorded in 9.5.
  const rows = [
    [{}, { op: 'assault', sys: 'pale' }, { easy: '700/853/1/Scattered', standard: '400/870/2/Organised', hard: '400/1012/2/Organised' }],
    [{ hold: ['cinder', 'tallow', 'pale', 'narrows', 'glass', 'gate', 'brink', 'rootfall'], stance: 'war', tech: { w: 1, a: 0 } }, { op: 'assault', sys: 'chime' },
      { easy: '2325/2015/1/Organised', standard: '2025/2175/2/Elite', hard: '2025/2312/2/Elite' }],
    [{ hold: ['cinder', 'tallow', 'brink', 'sunder', 'rootfall', 'gate'], bloom: 1, gather: 0 }, { op: 'assault', sys: 'deepbriar' },
      { easy: '2300/2464/1/Elite', standard: '2000/2620/2/Elite', hard: '2000/3125/2/Apex' }],
    [{ hold: ['cinder', 'tallow', 'brink', 'sunder', 'rootfall', 'gate'], bloom: 1, gather: 3 }, { op: 'assault', sys: 'deepbriar' },
      { easy: '2300/2464/1/Elite', standard: '2000/2670/2/Elite', hard: '2000/4062/3/Apex' }],
  ];
  for (const [opts, op, want] of rows) {
    for (const level of ['easy', 'standard', 'hard']) {
      const c = buildBattle(fixtureState({ ...opts, level }), op).card;
      assert.equal(`${c.you.strength}/${c.them.strength}/${c.threat.marks}/${c.command}`, want[level], `${op.sys} ${level}`);
    }
  }
});
