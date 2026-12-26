// Chapter 2's battle builder (docs/CHAPTER2.md 5, 6.3, 7, 11.5 campaign2-setup): every fightable system x support x
// Draw x legacy builds a kit with scenarioSkipped == 0; setup.tech === 'deep' on every Chapter 2 battle and never on
// Chapter 1; roster grants match the Workshop and enemy rosters match the throttle; goals, tags, seat-hub refs and `at`
// tiles are valid; one modifier list gives both card and setup. The recorded campaignsim2 numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/sim/game.js';
import { TYPES } from '../src/sim/data.js';
import { getMap, MAP_INFO } from '../src/sim/maps.js';
import { tagOk, GOAL_KINDS } from '../src/sim/goal.js';
import { SYSTEM_IDS, NEIGHBOURS, LINE, TYPE_TAG, mapOf, STANDIN_MAPS, WORKSHOP } from '../src/campaign/ch2/map.js';
import { buildBattle, fixtureState2, workshopKit, threat, strength, KINDS } from '../src/campaign/ch2/setup.js';
import { canonLegacy, CANON_IDS } from '../src/campaign/ch2/legacy.js';
import { buildBattle as buildBattle1, fixtureState } from '../src/campaign/setup.js';
import { newCampaign, finishTutorial, legalOps as legalOps1 } from '../src/campaign/rules.js';
import { ROWS, rowBattle } from '../scripts/campaignsim2.mjs';

const LEVELS = ['easy', 'standard', 'hard'];

/** every fightable system with 1-3 supporting systems of yours (a state per support count), as fixture options */
function fightable() {
  const out = [];
  const enemy = SYSTEM_IDS.filter((id) => id !== 'landing' && id !== 'crown');
  for (const X of enemy) {
    const near = NEIGHBOURS[X].filter((n) => n !== 'landing' && n !== 'crown' && n !== 'plumb');
    for (let k = 1; k <= Math.min(3, near.length); k++) {
      const hold = near.slice(0, k).filter((n) => !LINE.includes(n));
      const dark = near.slice(0, k).filter((n) => LINE.includes(n));
      // a path home: Cullet Pit and Plumb Station are yours unless they are the target
      for (const h of ['cullet', 'plumb']) if (h !== X && !hold.includes(h)) hold.push(h);
      if (X === 'plumb') { out.push({ X, k, fx: { hold: hold.filter((h) => h !== 'plumb'), dark }, op: { op: 'relieve', sys: 'plumb' } }); continue; }
      out.push({ X, k, fx: { hold, dark, board: 'mutiny', hostile: true }, op: { op: 'assault', sys: X } });
    }
  }
  for (let k = 1; k <= 3; k++) {
    out.push({ X: 'crown', k, fx: { hold: ['cullet', 'plumb'], lit: LINE.slice(0, k + 1).filter((id) => id !== 'ladder').slice(0, k), board: 'charter' }, op: { op: 'hold', sys: 'crown', patience: true, join: true } });
    out.push({ X: 'crown', k, fx: { hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'mirror'].slice(0, k), board: 'mutiny' }, op: { op: 'assault', sys: 'crown', join: true } });
  }
  out.push({ X: 'cullet', k: 0, fx: { hold: ['cullet', 'plumb'], strikes: [{ src: 'quill', tgt: 'cullet', S: 2 }] }, op: { op: 'defend', sys: 'cullet' } });
  out.push({ X: 'gall', k: 0, fx: { hold: ['cullet', 'plumb'], dark: ['gall'], board: 'mutiny', strikes: [{ power: 'B', src: 'ladder', tgt: 'gall', S: 3 }] }, op: { op: 'defend', sys: 'gall' } });
  out.push({ X: 'chalk', k: 0, fx: { hold: ['cullet', 'plumb'], dark: ['chalk'], hostile: true, strikes: [{ power: 'L', src: 'mirror', tgt: 'chalk', S: 2 }] }, op: { op: 'defend', sys: 'chalk' } });
  out.push({ X: 'spindle', k: 1, fx: { hold: ['cullet', 'quill', 'plumb'] }, op: { op: 'walk', sys: 'spindle' }, more: (s) => s.requests.push({ id: 'hungry_walk', until: 99 }) });
  out.push({ X: 'quill', k: 1, fx: { hold: ['cullet', 'plumb'], strand: false, legacy: canonLegacy('well') }, op: { op: 'assault', sys: 'quill' } });
  return out;
}

/** every `at` tile and tag in a setup's kits */
function kitOptions(setup) {
  const at = [], tags = [];
  for (const seat of setup.scenario.seats) {
    for (const u of seat.units || []) if (u[2] && typeof u[2] === 'object') { if (u[2].at) at.push(u[2].at); if (u[2].tag) tags.push(u[2].tag); }
    for (const p of seat.pre || []) if (Array.isArray(p) && p[1] && typeof p[1] === 'object') { if (p[1].at) at.push(p[1].at); if (p[1].tag) tags.push(p[1].tag); }
  }
  return { at, tags };
}

function check(state, op, label) {
  const { setup, card } = buildBattle(state, op);
  assert.equal(setup.tech, 'deep', label);
  assert.equal(setup.scenario.noGov, true, `${label}: Base Autonomy is off`);
  assert.ok(MAP_INFO[setup.map], `${label}: map ${setup.map}`);
  const starts = setup.scenario.seats.map((k) => k.start);
  assert.ok(starts.every((x) => Number.isInteger(x) && x >= 0 && x < MAP_INFO[setup.map].players), `${label}: start slots ${starts}`);
  assert.equal(new Set(starts).size, starts.length, `${label}: distinct starts`);
  const g = createGame(structuredClone(setup));
  assert.equal(g.scenarioSkipped, 0, `${label}: scenarioSkipped`);
  // roster grants match the Workshop
  if (card.kind !== 'proving' && !op.detach) assert.deepEqual(setup.scenario.seats[0].roster, workshopKit(state).roster, `${label}: your roster`);
  // enemy rosters match the throttle: no mechanic outside seen + admitted
  const seen = new Set(state.seen.tags);
  const admitted = new Set(card.kind === 'hold' || card.kind === 'storm' ? card.offered : card.new ? [card.new] : []);
  for (let i = 1; i < setup.players.length; i++) {
    if (setup.players[i].team !== 1) continue;
    for (const t of setup.scenario.seats[i].roster || []) {
      const tag = TYPE_TAG[t];
      if (tag) assert.ok(seen.has(tag) || admitted.has(tag), `${label}: enemy roster ${t} (${tag}) is not throttled`);
    }
    // Easy: every enemy seat plays Classic, whatever its computer level (6.5, 8.1): tier 1, no aimed casts, no
    // automatic powers; its Deep threats are pre-placed
    const tune = setup.scenario.seats[i].aiTune || {};
    if (card.level === 'easy') {
      assert.equal(tune.tier, 1, `${label}: Easy seat ${i} stays Classic`);
      assert.equal(tune.casts, 0, `${label}: Easy seat ${i} casts nothing itself`);
      assert.equal(setup.scenario.seats[i].noAutoCast, true, `${label}: Easy seat ${i} has no automatic powers`);
    } else if (setup.players[i].ai === 'easy') assert.ok(!tune.tier || tune.tier === 1, `${label}: an Easy computer stays Classic`);
  }
  // noAutoCast only on the enemy seats of an Easy battle (a Normal or Hard battle's computer casts its powers)
  setup.scenario.seats.forEach((k, i) => { if (k.noAutoCast) assert.ok(card.level === 'easy' && setup.players[i].team === 1, `${label}: noAutoCast on seat ${i}`); });
  // at most one unseen tag outside the finales
  if (card.kind !== 'hold' && card.kind !== 'storm') assert.ok(card.new === null || typeof card.new === 'string');
  // goals, tags, seat-hub refs, at tiles
  const sg = setup.scenario.goal;
  if (sg) {
    assert.ok(GOAL_KINDS.includes(sg.k), label);
    assert.ok(g.goal, `${label}: the goal is accepted`);
    for (const r of [...(sg.targets || []), ...(sg.guards || [])]) assert.ok(r.seat >= 0 && r.seat < setup.players.length && r.hub === true, label);
    if (sg.k === 'destroy') assert.ok(g.goal.tids.length > 0, `${label}: destroy has targets`);
    if (sg.guards) assert.ok(g.goal.gids.length > 0, `${label}: guards exist`);
  }
  const m = getMap(setup.map);
  const { at, tags } = kitOptions(setup);
  for (const [x, y] of at) assert.ok(x >= 0 && y >= 0 && x < m.w && y < m.h, `${label}: at ${x},${y} on ${setup.map}`);
  for (const t of tags) assert.ok(tagOk(t), `${label}: tag ${t}`);
  for (const [, c] of setup.scenario.cmds || []) assert.ok(tags.includes(c.tag), `${label}: script names a kit tag`);
  // one list: the card's sides are the kits
  assert.equal(card.you.strength, strength(card.you, workshopKit(state).items) - (op.detach ? 0 : 0));
  assert.equal(card.threat.marks, threat(card).marks);
  assert.ok(card.threat.marks >= 1 && card.threat.marks <= 4);
  assert.ok(KINDS.includes(card.kind));
  return { setup, card, g };
}

test('every fightable system x support x Draw x legacy x level builds a valid Deep Tier battle', () => {
  let n = 0;
  for (const f of fightable()) for (const draw of [0, 2, 4]) for (const canon of CANON_IDS) for (const level of LEVELS) {
    const s = fixtureState2({ turn: 9, draw, legacy: { ...canonLegacy(canon), level }, level, ...f.fx, ...(f.fx.legacy ? { legacy: { ...f.fx.legacy, level } } : {}) });
    if (f.more) f.more(s);
    check(s, f.op, `${f.op.op} ${f.X} k${f.k} draw${draw} ${canon} ${level}`);
    n++;
  }
  assert.ok(n > 1000, `${n} battles`);
});

test('the Proving and the Workshop states build; roster grants follow the purchases', () => {
  for (const level of LEVELS) check({ ...fixtureState2({ level, turn: 0 }), phase: 'proving' }, { op: 'proving' }, `proving ${level}`);
  const items = Object.keys(WORKSHOP).filter((id) => !WORKSHOP[id].up && !WORKSHOP[id].granted);
  for (let i = 0; i <= items.length; i++) {
    const bought = items.slice(0, i);
    const s = fixtureState2({ turn: 9, hold: ['cullet', 'plumb'], dark: ['gall'], board: 'mutiny', bought, up: { w: 3, a: 3 }, patience: 100 });
    const { setup } = check(s, { op: 'assault', sys: 'ladder', patience: true }, `bought ${bought.join('+')}`);
    for (const id of bought) for (const t of WORKSHOP[id].roster || []) assert.ok(setup.scenario.seats[0].roster.includes(t));
    assert.deepEqual(setup.scenario.seats[0].up, { w: 3, a: 3 }, 'level III in Deep Tier');
  }
});

test('setup.tech is deep on every Chapter 2 battle and never on Chapter 1', () => {
  let s = finishTutorial(newCampaign(5)).state;
  s = { ...s, phase: 'orders' };
  for (const o of legalOps1(s)) if (['assault', 'relieve', 'defend'].includes(o.op)) assert.equal(buildBattle1(s, { op: o.op, sys: o.sys }).setup.tech, undefined);
  const f = fixtureState({ seed: 3, turn: 6, hold: ['tallow', 'cinder', 'pale'] });
  for (const o of legalOps1({ ...f, phase: 'orders' })) if (['assault', 'relieve', 'defend'].includes(o.op)) assert.notEqual(buildBattle1(f, { op: o.op, sys: o.sys }).setup.tech, 'deep');
  for (const row of ROWS) assert.equal(rowBattle(row).setup.tech, 'deep', row.id);
});

test('the crown map is a stand-in until C5', () => {
  assert.equal(mapOf('crown'), STANDIN_MAPS.crown);
  assert.ok(MAP_INFO[mapOf('crown')].players >= 4);
  for (const id of SYSTEM_IDS) assert.ok(MAP_INFO[mapOf(id)], id);
});

test('the throttle: one new thing per battle, stand-ins of the same cost, Patience\'s first flight', () => {
  // Fathom Weir with nothing seen beyond Act I: one of its new things is admitted, the rest become stand-ins
  const s = fixtureState2({ turn: 8, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', seen: ['casters', 'destroy', 'deploy', 'siege'] });
  s.sys.ladder.owner = 'P'; s.sys.ladder.relay = 'dark';
  const { card, setup } = buildBattle(s, { op: 'assault', sys: 'fathom' });
  assert.ok(card.new);
  assert.ok(card.offered.length > 1);
  assert.ok(card.them.swapped.length > 0, 'unseen Deep units became stand-ins');
  const deepTypes = setup.scenario.seats[1].units.map((u) => u[0]).filter((t) => TYPES[t].deep && TYPE_TAG[t]);
  for (const t of deepTypes) assert.equal(TYPE_TAG[t], card.new, `only the admitted mechanic is placed (${t})`);
  // the finales admit everything
  const fin = buildBattle(fixtureState2({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', seen: [] }), { op: 'assault', sys: 'crown' });
  assert.equal(fin.card.them.swapped.length, 0);
});

test('recorded campaignsim2 numbers (C2, CHAPTER2.md 11.6; BALANCE.md 21): the cards of the P0 table', () => {
  // first numbers of the P0 table on Standard (marks, your strength, theirs); the stand-in records are in BALANCE.md 21
  const got = Object.fromEntries(ROWS.map((r) => { const { card } = rowBattle(r); return [r.id, [card.threat.marks, card.you.strength, card.them.strength, card.new]]; }));
  assert.deepEqual(got, RECORDED);
});

const RECORDED = {
  proving: [1, 1625, 1000, 'casters'], cullet: [1, 700, 435, 'destroy'], quill: [1, 1200, 2175, 'deploy'], beacon: [1, 1600, 1460, 'deploy'],
  plumb: [1, 700, 1005, 'rotted'], hush: [3, 700, 1475, 'seared'], gall: [1, 1750, 1460, 'siege'], chalk: [3, 1650, 3375, 'unfold'],
  fathom: [4, 1100, 3845, 'burrs'], mirror: [3, 1900, 3975, 'bells'], walk: [2, 850, 2150, 'shells'], shardmere: [4, 1250, 4025, null],
  ladder: [2, 2100, 3575, null], amberdeep: [3, 2250, 4780, 'drain'], firstlight: [4, 2600, 5435, 'cover'], charter: [4, 2700, 6645, null],
  defend: [2, 1150, 1655, null], hold: [2, 3350, 6070, null], storm: [3, 2900, 7325, null],
};
