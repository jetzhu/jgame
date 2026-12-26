// Chapter 2's battle builder (docs/CHAPTER2.md 5, 6.3, 7, 11.5 campaign2-setup): every fightable system x support x
// Draw x legacy builds a kit with scenarioSkipped == 0; setup.tech === 'deep' on every Chapter 2 battle and never on
// Chapter 1; roster grants match the Workshop and enemy rosters match the throttle; goals, tags, seat-hub refs and `at`
// tiles are valid; one modifier list gives both card and setup. The recorded campaignsim2 numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/sim/game.js';
import { TYPES, UPGRADES } from '../src/sim/data.js';
import { newAi } from '../src/sim/ai.js';
import { getMap, mapInfo, MAP_INFO } from '../src/sim/maps.js';
import { makePather, setRect, getField } from '../src/sim/path.js';
import { tagOk, GOAL_KINDS } from '../src/sim/goal.js';
import { SYSTEM_IDS, SYSTEMS, NEIGHBOURS, LINE, TYPE_TAG, mapOf, MAP_STARTS, START_TABLE, startTable, WORKSHOP, ENEMY } from '../src/campaign/ch2/map.js';
import { buildBattle, fixtureState2, workshopKit, threat, strength, KINDS, SEAT_COLOR, researchFor } from '../src/campaign/ch2/setup.js';
import { SEATS2, TAG_NAMES, CARD_TEXT, cardLine } from '../src/campaign/ch2/story.js';
import { canonLegacy, CANON_IDS } from '../src/campaign/ch2/legacy.js';
import { buildBattle as buildBattle1, fixtureState } from '../src/campaign/setup.js';
import { newCampaign, finishTutorial, legalOps as legalOps1 } from '../src/campaign/rules.js';
import { ROWS, rowBattle, POLICIES2, playCampaign2, ODDS_ROWS, LEVEL_DOC2, TARGETS2, GROUP } from '../scripts/campaignsim2.mjs';
import * as R2 from '../src/campaign/ch2/rules.js';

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
  assert.ok(mapInfo(setup.map), `${label}: map ${setup.map}`);
  const starts = setup.scenario.seats.map((k) => k.start);
  assert.ok(starts.every((x) => Number.isInteger(x) && x >= 0 && x < mapInfo(setup.map).players), `${label}: start slots ${starts}`);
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

test('battle maps: the Crown on its own campaign-only map, no map used twice; the 8-start maps\' start tables (C5, 4.3)', () => {
  assert.equal(mapOf('crown'), 'crown');
  assert.equal(mapInfo('crown').players, 4);
  assert.ok(!MAP_INFO.crown, 'crown is campaign-only');
  for (const id of SYSTEM_IDS) assert.ok(mapInfo(mapOf(id)), id);
  // 15 fightable systems, 15 maps (Quillfen's Beacon is the same system)
  const used = SYSTEM_IDS.filter((id) => id !== 'landing').map(mapOf);
  assert.equal(new Set(used).size, used.length, `no map twice: ${used}`);
  // the 8-start maps: every one has a table; you, the enemies and the allies on distinct starts; the first ally is the
  // start nearest you by ground; the enemy is the opposite start and the second enemy beside it
  for (const id of ['sluice', 'folds', 'floes', 'meres', 'saltire', 'wardstone']) {
    const t = MAP_STARTS[id], m = getMap(id);
    assert.ok(t, `${id} has a start table`);
    assert.equal(startTable(id, 8), t);
    const slots = [t.you, t.enemy, t.enemy2, ...t.allies];
    assert.equal(new Set(slots).size, slots.length, `${id}: distinct starts`);
    assert.ok(slots.every((x) => Number.isInteger(x) && x >= 0 && x < m.players), id);
    const P = makePather(m.w, m.h, m.tiles);
    for (const b of m.bases) { for (const o of b.ore) setRect(P, o.x, o.y, 1, 1, true); for (const v of b.vents) setRect(P, v.x, v.y, 2, 2, true); }
    P.budget = 1e9;
    const me = m.starts[t.you];
    const f = getField(P, me.x - 2, me.y - 2, me.x + 2, me.y + 2).dist;
    const d = m.starts.map((s) => f[s.y * m.w + s.x]);
    const others = d.map((v, i) => [v, i]).filter(([, i]) => i !== t.you).sort((a, b) => a[0] - b[0]);
    // the first ally: your pair (seats 2i, 2i + 1 share a corner, fold, island or plateau) or, on the maps without
    // pairs, the nearest start; either way within 5 % of the nearest start by ground
    assert.ok(t.allies[0] === (t.you ^ 1) || t.allies[0] === others[0][1], `${id}: first ally ${t.allies[0]}`);
    assert.ok(d[t.allies[0]] <= others[0][0] * 1.05, `${id}: the first ally is beside you (${d})`);
    assert.equal(t.enemy, (t.you + 4) % 8, `${id}: the enemy sits opposite`);
    assert.equal(Math.abs(t.enemy2 - t.enemy), 1, `${id}: the second enemy beside the first`);
  }
  // maps of 2 and 4 starts keep the rule by start count
  assert.equal(startTable('crown', 4), START_TABLE[4]);
  assert.equal(startTable('duel', 2), START_TABLE[2]);
});

test('the Governor stands on the Sink in both finales (C5)', () => {
  for (const [op, fx, tag, seat] of [[{ op: 'hold', sys: 'crown' }, { board: 'charter', lit: ['gall'] }, 'guard', 0], [{ op: 'assault', sys: 'crown' }, { board: 'mutiny', dark: ['gall'] }, 'target', 1]]) {
    const s = fixtureState2({ turn: 12, hold: ['cullet', 'plumb'], ...fx });
    const { setup } = buildBattle(s, op);
    assert.equal(setup.map, 'crown');
    const g = createGame(structuredClone(setup));
    const gov = g.ents.find((e) => e.t === 'x_governor');
    assert.ok(gov && gov.owner === seat && gov.tag === tag, `${op.op}: Governor of seat ${seat} tagged ${tag}`);
    const m = getMap('crown');
    assert.ok(Math.abs(gov.tx + 2 - m.w / 2) <= 1 && Math.abs(gov.ty + 2 - m.h / 2) <= 1, `${op.op}: Governor at ${gov.tx},${gov.ty}`);
  }
});

test('Storm the Crown: the Guard\'s towers ring the Sink and its standing units hold there; the card is unchanged (C5)', () => {
  const s = fixtureState2({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', draw: 1 });
  const { setup, card } = buildBattle(s, { op: 'assault', sys: 'crown' });
  const kit = setup.scenario.seats[1];
  const ringed = kit.pre.filter((p) => Array.isArray(p) && p[0] === 'f_turret' && p[1].at);
  assert.equal(ringed.length, 8, 'eight towers around the machine');
  // the card counts the same towers as the kit holds
  assert.equal(card.them.towers, kit.pre.filter((p) => (Array.isArray(p) ? p[0] : p) === 'f_turret').length);
  assert.ok(kit.units.length && kit.units.every((u) => u[2] && u[2].tag === 'sink' && u[2].hold), 'every standing unit holds at the Sink');
  assert.ok(setup.scenario.cmds.some(([, c]) => c.tag === 'sink'), 'the script names the garrison, so the computer leaves it');
  const g = createGame(structuredClone(setup));
  assert.equal(g.scenarioSkipped, 0);
  const gov = g.ents.find((e) => e.t === 'x_governor');
  const near = (e, r) => Math.abs(e.x - gov.x) <= r * 256 && Math.abs(e.y - gov.y) <= r * 256;
  assert.equal(g.ents.filter((e) => e.owner === 1 && e.t === 'f_turret' && near(e, 12)).length, 8);
  assert.ok(g.held && g.held.has('sink'));
  const units = g.ents.filter((e) => e.owner === 1 && e.tag === 'sink');
  assert.ok(units.length > 0 && units.every((e) => near(e, 12)));
  // The Last Draw keeps the Charter Guard's units free (held at the Sink they defended worse), and its enemies' first
  // attacks come per level (C7, TUNE2.hold, BALANCE.md 25): the brood probes four minutes before the Facet's wave; the
  // card shows the earlier one
  const want = { easy: [8400, 10800], standard: [7200, 12000], hard: [3600, 8400] };
  for (const [level, [T, L]] of Object.entries(want)) {
    const hb = buildBattle(fixtureState2({ turn: 12, hold: ['cullet', 'plumb'], board: 'charter', lit: ['gall'], level }), { op: 'hold', sys: 'crown' });
    const h = hb.setup;
    assert.ok(!h.scenario.seats.some((k) => (k.units || []).some((u) => u[2] && u[2].tag === 'sink')));
    assert.equal(hb.card.them.first, T, level);
    assert.deepEqual([1, 2].map((i) => [h.players[i].faction, h.scenario.seats[i].aiTune.first]), [['thorn', T], ['lumen', L]], level);
  }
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

test('recorded campaignsim2 numbers (C7, CHAPTER2.md 8.4; BALANCE.md 25): the cards of the P0 table', () => {
  // the P0 table's cards on Standard after the C7 tuning (marks, your strength, theirs, the throttle's tag); the
  // stand-in's results are LEVEL_DOC2 (BALANCE.md 25)
  const got = Object.fromEntries(ROWS.map((r) => { const { card } = rowBattle(r); return [r.id, [card.threat.marks, card.you.strength, card.them.strength, card.new]]; }));
  assert.deepEqual(got, RECORDED);
});

const RECORDED = {
  proving: [1, 1625, 875, 'casters'], cullet: [1, 700, 420, 'destroy'], quill: [1, 1200, 1912, 'deploy'],
  beacon: [1, 1600, 1472, 'deploy'], plumb: [1, 700, 971, 'rotted'], hush: [2, 700, 1566, 'seared'],
  gall: [1, 2200, 1438, 'siege'], chalk: [2, 1600, 3450, 'unfold'], fathom: [2, 1500, 2772, 'burrs'],
  mirror: [2, 2300, 3650, 'bells'], walk: [2, 800, 2243, 'shells'], shardmere: [3, 1650, 4565, null],
  ladder: [2, 2700, 3700, null], amberdeep: [4, 3250, 4806, 'drain'], firstlight: [4, 3600, 5179, 'cover'],
  charter: [2, 3900, 6107, null], defend: [1, 1150, 1065, 'brambles'], hold: [2, 4350, 5992, null],
  storm: [2, 4100, 8675, null],
};

// ---------------------------------------------------------------- C2 review fixes

test('a system a strike gave to another power fights as that power\'s camp: a clean kit, and the card\'s goal is the game\'s', () => {
  // rules.js loseSystem hands a struck system to the striking power; its own battle (BATTLES[X]) names its first owner's
  // types, which the sim would skip (review finding: a Board-held Gall Barrow fielded Thornkin targets)
  const camp = { F: 1, cmd: 1, doc: 'garrison' };
  let n = 0;
  for (const power of ['T', 'L', 'B']) for (const X of SYSTEM_IDS) {
    if (['landing', 'crown'].includes(X) || SYSTEMS[X].owner === power) continue;
    const near = NEIGHBOURS[X].filter((h) => !['landing', 'crown'].includes(h) && h !== X).slice(0, 1);
    for (const level of LEVELS) {
      const s = fixtureState2({ turn: 9, level, hold: ['cullet', 'plumb', ...near].filter((h) => h !== X), board: 'mutiny', hostile: true });
      s.sys[X] = { ...s.sys[X], owner: power, ...camp, gar: 0 };
      const { setup, card, g } = check(s, { op: 'assault', sys: X }, `${X} held by ${power} (${level})`);
      assert.equal(card.goal.k === 'wipe', !setup.scenario.goal || setup.scenario.goal.k === 'wipe', `${X} by ${power}: card goal ${card.goal.k}`);
      if (card.goal.k === 'destroy') assert.ok(g.goal && g.goal.tids.length, `${X} by ${power}: destroy has live targets`);
      n++;
    }
  }
  assert.ok(n > 80, `${n} battles`);
});

test('forced-loss fuzz: every policy, canon and level with lost battles builds every battle cleanly', () => {
  let n = 0;
  for (const level of LEVELS) for (const name of Object.keys(POLICIES2)) for (const canon of CANON_IDS) for (const lose of [2, 3]) {
    let k = 0;
    const decide = (setup, card) => {
      k++; n++;
      const g = createGame(structuredClone(setup));
      assert.equal(g.scenarioSkipped, 0, `${level} ${name} ${canon} lose${lose}: ${card.kind} ${card.sys}`);
      if (card.goal.k !== 'wipe') assert.ok(g.goal, `${card.kind} ${card.sys}: the card's goal is live`);
      const won = k % lose !== 0;
      return { won, ticks: won ? 7000 : 9000, seen: card.offered.filter((t) => t === card.new), ...(card.you.patience !== null ? { tagged: { patience: { n: 1, alive: won ? 1 : 0, pct: won ? card.you.patience : 0 } } } : {}) };
    };
    playCampaign2(name, 5, { canon, level, decide, turns: 30 });
  }
  assert.ok(n > 1000, `${n} battles`);
});

test('a pre-placed caster whose seat cannot cast is scripted, on every level (Plumb Station teaches Rotted)', () => {
  // an Easy computer (every seat on Easy, a Scattered camp, Plumb Station's besiegers, a relief camp) never casts: its
  // casters cast by script (E8); a seat that can cast (Normal or Hard computer, casts >= 1) is left to its computer
  const casterTag = { rotted: 't_grafter', seared: 'l_cantor' };
  const rows = [...ROWS.map((r) => ({ id: r.id, fx: r.fx, more: r.more, op: r.op })),
    { id: 'relief-camp', fx: { turn: 8, hold: ['cullet', 'plumb'], draw: 1, gar: { cullet: 1 }, strikes: [{ src: 'gall', tgt: 'cullet', S: 2 }], reserves: 0 }, op: { op: 'defend', sys: 'cullet', relief: true } }];
  for (const row of rows) for (const level of LEVELS) {
    const s = fixtureState2({ ...row.fx, level, seed: 3 });
    if (row.more) row.more(s);
    if (row.op.relief) s.record.streak = 2;
    const { setup, card } = buildBattle(s, row.op);
    for (let i = 1; i < setup.players.length; i++) {
      if (setup.players[i].team !== 1) continue;
      const kit = setup.scenario.seats[i];
      const lv = newAi(setup.players[i].ai, 0, 1, kit.aiTune || {}).lv;
      const canCast = setup.players[i].ai !== 'easy' && lv.casts >= 1;
      for (const [tag, type] of Object.entries(casterTag)) {
        const entries = (kit.units || []).filter((u) => u[0] === type);
        if (!entries.length) continue;
        for (const u of entries) {
          const t = u[2] && u[2].tag;
          if (canCast) continue;
          assert.ok(t && t.startsWith('cast_'), `${row.id} ${level}: seat ${i}'s ${type} cannot cast and is not scripted`);
          assert.ok((setup.scenario.cmds || []).some(([, c]) => c.tag === t && c.t === 'cast'), `${row.id} ${level}: a script casts ${t}`);
        }
        if (card.new === tag) assert.ok(canCast || (setup.scenario.cmds || []).length, `${row.id} ${level}: ${tag} is taught`);
      }
    }
  }
  // Plumb Station on Standard and Hard: the besiegers are an Easy computer, so the Grafters cast by script
  for (const level of ['standard', 'hard']) {
    const { setup, card } = rowBattle(ROWS.find((r) => r.id === 'plumb'), { level });
    assert.equal(card.new, 'rotted');
    assert.equal(setup.players[1].ai, 'easy');
    assert.ok(setup.scenario.cmds.some(([, c]) => c.ab === 'rotsap'), `plumb ${level}: Rotsap is scripted`);
  }
});

test('a script-held caster waits where the defenders meet it: your side in a defence, the Sink\'s plaza in The Last Draw', () => {
  for (const id of ['defend', 'hold']) {
    // the defence row's Thornkin strike carries its Grafters from Draw 2 (its Draw 1 Sower teaches Brambles, 12.3 #37)
    const row = ROWS.find((r) => r.id === id);
    const { setup } = rowBattle(id === 'defend' ? { ...row, fx: { ...row.fx, draw: 2 } } : row, { level: 'easy', seed: 3 });
    const m = getMap(setup.map);
    const you = m.starts[setup.scenario.seats[0].start];
    let n = 0;
    for (let i = 1; i < setup.players.length; i++) {
      if (setup.players[i].team !== 1) continue;
      const own = m.starts[setup.scenario.seats[i].start];
      for (const u of setup.scenario.seats[i].units || []) {
        if (!(u[2] && typeof u[2].tag === 'string' && u[2].tag.startsWith('cast_'))) continue;
        n++;
        const [x, y] = u[2].at;
        if (id === 'defend') {
          const d = Math.hypot(x - you.x, y - you.y);
          assert.ok(Math.abs(d - ENEMY.heldCasterAt.defend) <= 1, `${id}: ${u[0]} at ${u[2].at} is ${d.toFixed(1)} tiles from your start`);
        } else {
          // inside the ring (inner radius 18.5), at least 13 tiles from the Governor's middle, on its own seat's side
          const d = Math.hypot(x - m.w / 2, y - m.h / 2);
          assert.ok(Math.abs(d - ENEMY.heldCasterAt.hold) <= 1 && d < 18, `${id}: ${u[0]} at ${u[2].at} is ${d.toFixed(1)} tiles from the Sink`);
          assert.ok(Math.hypot(x - own.x, y - own.y) < Math.hypot(x - you.x, y - you.y), `${id}: ${u[0]} waits on its own side`);
          assert.equal(m.tiles[y * m.w + x], 0, `${id}: on open ground`);
        }
      }
    }
    assert.ok(n > 0, `${id}: Easy places scripted casters`);
  }
});

test('Easy halves each placed Deep entry (every teaching unit stays); targets and pinnacles stay whole', () => {
  for (const row of ROWS) {
    const std = rowBattle(row, { level: 'standard', seed: 3 });
    const easy = rowBattle(row, { level: 'easy', seed: 3 });
    // placed entries (an `at` tile, not a target) of the enemy seats
    const count = (setup, type) => setup.scenario.seats.slice(1).filter((k, i) => setup.players[i + 1].team === 1).flatMap((k) => k.units || [])
      .filter((u) => u[0] === type && u[2] && u[2].at && u[2].tag !== 'target' && u[2].tag !== 'sink').reduce((a, u) => a + u[1], 0);
    for (const [type] of easy.card.them.seats.flatMap((x) => x.units).filter((u) => TYPES[u[0]].deep)) {
      const e = count(easy.setup, type), s = count(std.setup, type);
      if (!s) continue;
      assert.ok(e >= 1, `${row.id}: Easy keeps a ${type}`);
      if (!TYPES[type].tags.includes('capital')) assert.ok(e <= Math.ceil(s / 2) || e === 1, `${row.id}: Easy ${type} ${e} of ${s}`);
    }
  }
  // a pinnacle target is never halved (Amberdeep's Rootmaw)
  const a = rowBattle(ROWS.find((r) => r.id === 'amberdeep'), { level: 'easy' });
  assert.ok(a.setup.scenario.seats[1].units.some((u) => u[0] === 't_rootmaw' && u[2].tag === 'target'));
});

test('The Beacon: Strand\'s Habitat stands out towards the centre with his Riflemen; the Governor stands forward in both finales', () => {
  const dist = (setup, slot, [x, y]) => { const s = getMap(setup.map).starts[slot]; return Math.hypot(x - s.x, y - s.y); };
  for (const level of LEVELS) {
    const b = rowBattle(ROWS.find((r) => r.id === 'beacon'), { level });
    assert.equal(b.card.kind, 'beacon');
    const k = b.setup.scenario.seats[0];
    const hab = k.pre.find((p) => Array.isArray(p) && p[1].tag === 'guard');
    assert.ok(hab && hab[1].at, 'the Habitat has its own tile');
    assert.ok(dist(b.setup, k.start, hab[1].at) >= 15, `the Habitat is out of your base (${hab[1].at})`);
    const rifles = k.units.find((u) => u[0] === 'f_rifle' && u[2] && u[2].at);
    assert.ok(rifles && Math.hypot(rifles[2].at[0] - hab[1].at[0], rifles[2].at[1] - hab[1].at[1]) <= 4, 'Strand\'s Riflemen stand at its walls');
    const g = createGame(structuredClone(b.setup));
    assert.equal(g.scenarioSkipped, 0);
    for (const id of ['hold', 'storm']) {
      const f = rowBattle(ROWS.find((r) => r.id === id), { level });
      const seat = id === 'hold' ? 0 : 1;
      const gov = f.setup.scenario.seats[seat].pre.find((p) => Array.isArray(p) && p[0] === 'x_governor');
      const m = getMap(f.setup.map);
      const [x, y] = gov[1].at;
      assert.ok(x >= 8 && y >= 8 && x <= m.w - 12 && y <= m.h - 12, `${id}: the Governor is off the map edge (${x},${y})`);
      assert.ok(dist(f.setup, f.setup.scenario.seats[seat].start, gov[1].at) >= 15, `${id}: the Governor stands forward of its base`);
      assert.equal(createGame(structuredClone(f.setup)).scenarioSkipped, 0, `${id} ${level}`);
    }
  }
});

test('seat names come from ch2/story.js and seat colours follow the side (12.1 risk 5)', () => {
  const ALLY = new Set(SEAT_COLOR.allies);
  const cases = [...ROWS.map((r) => rowBattle(r, { seed: 3 })), ...['standard'].flatMap(() => {
    const s = fixtureState2({ turn: 13, hold: ['plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', compacts: ['burl', 'orune'] });
    const t = fixtureState2({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny' }); t.detachment.at = 'gall';
    const h = fixtureState2({ turn: 12, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'], board: 'charter' }); h.detachment.at = 'gall';
    return [buildBattle(s, { op: 'assault', sys: 'crown' }), buildBattle(t, { op: 'assault', sys: 'crown', join: true }), buildBattle(h, { op: 'hold', sys: 'crown', join: true })];
  })];
  for (const { setup, card } of cases) {
    const ps = setup.players;
    assert.equal(ps[0].color, SEAT_COLOR.you);
    assert.equal(new Set(ps.map((p) => p.color)).size, ps.length, `${card.kind} ${card.sys}: distinct colours`);
    for (let i = 1; i < ps.length; i++) {
      assert.ok(typeof ps[i].name === 'string' && ps[i].name.length > 0 && !/[:_]/.test(ps[i].name), `${card.kind}: seat name ${ps[i].name}`);
      assert.ok(!/^(T|L|B|guard|militia|mott|brood|burl|orune|detachment)$/.test(ps[i].name), `${card.kind}: raw id ${ps[i].name}`);
      if (ps[i].team === 1) {
        assert.ok(!ALLY.has(ps[i].color) && ps[i].color !== SEAT_COLOR.you, `${card.kind}: enemy seat ${i} wears ${ps[i].color}`);
        const power = card.them.seats[i - 1].power;
        assert.equal(ps[i].color, SEAT_COLOR[power], `${card.kind}: enemy ${power}`);
        if (card.kind !== 'proving') assert.equal(ps[i].name, SEATS2.enemy[power]);
      } else {
        const kind = card.allies[i - 1 - card.them.seats.length].kind;
        if (kind === 'guard') assert.equal(ps[i].color, SEAT_COLOR.B, 'the Charter Guard is gold beside you too');
        else assert.ok(ALLY.has(ps[i].color), `${kind}: ally colour`);
      }
    }
  }
  // card text names tags and allies, not ids
  assert.equal(cardLine({ id: 'new', args: { tag: 'bells' } }), CARD_TEXT.new.replace('{tag}', TAG_NAMES.bells));
  assert.ok(!cardLine({ id: 'ally', args: { allies: ['guard', 'detachment'] } }).includes('guard'));
});

test('the Fields chips name each type once; the Storm card offers the Detachment', () => {
  for (const row of ROWS) {
    const { card } = rowBattle(row, { level: 'hard', seed: 3 });
    const types = card.fields.map((f) => f.type);
    assert.equal(new Set(types).size, types.length, `${row.id}: ${types}`);
  }
  const st = fixtureState2({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', bought: ['jackrigs', 'crane', 'slips'] });
  const storm = buildBattle(st, { op: 'assault', sys: 'crown' }).card;
  const dock = storm.fields.find((f) => f.type === 'f_dock' && f.pre);
  assert.equal(dock.n, 2, 'Storm\'s two Dockbarge entries are one chip (Charter Slips is not yours)');
  st.detachment.at = 'gall';
  const c = buildBattle(st, { op: 'assault', sys: 'crown' }).card;
  assert.ok(c.toggles.join && c.toggles.join.blocked === null, 'the Detachment can join Storm the Crown');
  const both = fixtureState2({ turn: 13, hold: ['plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', compacts: ['burl', 'orune'] }); both.detachment.at = 'gall';
  assert.equal(buildBattle(both, { op: 'assault', sys: 'crown' }).card.toggles.join.blocked, 'full', 'two Compacts fill the allied seats');
});

test('C6 review: every Join the rules offer fights (an allied start is left for it); The Last Draw has none', () => {
  const { legalOps } = R2;
  let n = 0;
  const check = (s, what) => {
    for (const o of legalOps(s)) {
      if (!o.can || !o.can.join) continue;
      const b = buildBattle(s, { op: o.op, sys: o.sys, join: true });
      assert.ok(b.card.allies.some((a) => a.kind === 'detachment'), `${what}: ${o.op} ${o.sys} offers Join but the Detachment has no seat`);
      assert.equal(b.card.toggles.join.blocked, null, `${what}: ${o.op} ${o.sys}`);
      n++;
    }
  };
  // (since C7 the Detachment joins only after Strand's report, so the conqueror route brings most of the joins)
  for (const name of ['charter', 'measure', 'breaking', 'conqueror']) playCampaign2(name, 1, { canon: 'watch', level: 'standard', onTurn: (s) => check(s, `${name} t${s.turn}`) });
  assert.ok(n > 5, `${n} joins checked`);
  // The Last Draw: the Charter Guard takes the one allied start the second enemy leaves, so no Join even next door
  const h = { ...fixtureState2({ turn: 12, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'], board: 'charter', act: 3, strandAt: 'gall' }), phase: 'orders' };
  const hold = legalOps(h).find((o) => o.op === 'hold');
  assert.equal(hold.can.join, false);
  assert.equal(buildBattle(h, { op: 'hold', sys: 'crown' }).card.toggles.join.blocked, 'full');
  assert.equal(R2.isLegal(h, { op: 'hold', sys: 'crown', join: true }), false);
});

test('enemy rosters carry their faction\'s Deep Tier research for what they may field, within the act\'s tier', () => {
  for (const row of ROWS) for (const level of LEVELS) {
    const { setup } = rowBattle(row, { level, seed: 3 });
    for (let i = 1; i < setup.players.length; i++) {
      if (setup.players[i].team !== 1) continue;
      const roster = setup.scenario.seats[i].roster;
      if (!roster) continue;
      const fac = setup.players[i].faction;
      const res = roster.filter((id) => UPGRADES[id] && id !== 'w3' && id !== 'a3');
      if (level === 'easy') { assert.deepEqual(res, [], `${row.id}: Easy researches nothing Deep`); continue; }
      const units = roster.filter((id) => TYPES[id]);
      assert.deepEqual(res, researchFor(fac, 3, units).filter((id) => res.includes(id)), `${row.id}`);
      for (const id of res) {
        const e = UPGRADES[id].effect || {};
        for (const t of e.types || []) assert.ok(!TYPES[t].deep || roster.includes(t), `${row.id}: ${id} improves ${t}, outside the roster`);
      }
    }
  }
  // the Oldlight Hard roster has Heliostats, so Swift Unfolding is allowed; Breakers bring Fast Fuses
  assert.ok(researchFor('lumen', 3, ['l_helio', 'l_lens']).includes('l_unfold'));
  assert.ok(!researchFor('lumen', 3, []).includes('l_unfold'));
  assert.ok(researchFor('forge', 3, ['f_breaker', 'f_crane']).includes('f_fuses'));
  assert.ok(!researchFor('forge', 2, ['f_breaker', 'f_crane']).includes('f_fuses'), 'a tier-3 key waits for tier 3');
});

// ---------------------------------------------------------------- C7 tuning levers

test('C7: on Hard, Elite and Apex seats play as the Hard computer (hardFrom); Standard and Easy keep Chapter 1\'s Command levels', () => {
  const mirror = (level) => rowBattle(ROWS.find((r) => r.id === 'mirror'), { level });
  assert.equal(mirror('hard').setup.players[1].ai, 'hard', 'Mirror Flats is Elite');
  assert.equal(mirror('standard').setup.players[1].ai, 'normal');
  assert.equal(mirror('easy').setup.players[1].ai, 'normal', 'Easy shifts Elite to Organised');
  // without the Hard Thornkin doctrine, as Apex
  assert.equal(mirror('hard').setup.scenario.seats[1].aiTune.fxHard, false);
  assert.equal(rowBattle(ROWS.find((r) => r.id === 'cullet'), { level: 'hard' }).setup.players[1].ai, 'easy', 'Scattered stays the Easy computer');
});

test('C7: TUNE2 levers reach the kit and the card: bank percent, first attack (per power at The Last Draw), computer tune keys', async () => {
  const { TUNE2 } = await import('../src/campaign/ch2/map.js');
  const saved = JSON.parse(JSON.stringify(TUNE2));
  try {
    const row = ROWS.find((r) => r.id === 'hush');
    for (const k of Object.keys(TUNE2)) delete TUNE2[k];
    const a = rowBattle(row, { level: 'hard' });
    TUNE2.hush = { hard: { bank: 50, first: 9000, ai: { maxWorkers: 9 } } };
    const b = rowBattle(row, { level: 'hard' });
    assert.ok(b.card.them.strength < a.card.them.strength, 'a lower bank weakens the card');
    assert.equal(b.setup.scenario.seats[1].aiTune.first, 9000);
    assert.equal(b.setup.scenario.seats[1].aiTune.maxWorkers, 9);
    assert.deepEqual(rowBattle(row, { level: 'standard' }).card.them, rowBattle(row, { level: 'standard' }).card.them, 'other levels untouched');
    const hold = ROWS.find((r) => r.id === 'hold');
    TUNE2.hold = { hard: { first: { T: 6000, L: 10800 } } };
    const h = rowBattle(hold, { level: 'hard' });
    const seat = (p) => h.setup.scenario.seats[h.setup.players.findIndex((x, i) => i > 0 && x.team === 1 && x.faction === p)];
    assert.equal(seat('thorn').aiTune.first, 6000);
    assert.equal(seat('lumen').aiTune.first, 10800);
    // units (8.3 item 4's second lever): a garrison on the card, held at the Sink in Storm
    const storm = ROWS.find((r) => r.id === 'storm');
    TUNE2.storm = {};
    const s0 = rowBattle(storm, { level: 'hard' });
    TUNE2.storm = { hard: { units: [['f_rifle', 4]] } };
    const s1 = rowBattle(storm, { level: 'hard' });
    assert.ok(s1.card.them.strength > s0.card.them.strength, 'the garrison is on the card');
    const held = (b) => b.setup.scenario.seats[1].units.filter((u) => u[0] === 'f_rifle' && u[2].tag === 'sink').reduce((a, u) => a + u[1], 0);
    assert.equal(held(s1), held(s0) + 4);
  } finally {
    for (const k of Object.keys(TUNE2)) delete TUNE2[k];
    Object.assign(TUNE2, saved);
  }
});

test('C7: the smoke subset (8.3 item 8) is 12 measured rows of LEVEL_DOC2, none a sure win', async () => {
  const { SMOKE2 } = await import('../scripts/campaignsim2.mjs');
  assert.equal(SMOKE2.length, 12);
  assert.equal(new Set(SMOKE2.map(([id, l]) => `${id}@${l}`)).size, 12);
  for (const [id, level] of SMOKE2) {
    assert.ok(ODDS_ROWS.some((r) => r.id === id), id);
    assert.ok(LEVEL_DOC2[id][level][0] < 60, `${id} ${level} is not a sure win`);
  }
});

test('C7: LEVEL_DOC2 covers every odds row and level, its marks are today\'s cards, and at least 95 % are within one band', () => {
  const levels = ['easy', 'standard', 'hard'];
  assert.deepEqual(Object.keys(LEVEL_DOC2).sort(), ODDS_ROWS.map((r) => r.id).sort());
  const band = (b) => (b >= 45 ? 1 : b >= 25 ? 2 : b >= 5 ? 3 : 4); // 9.3's bands on wins of 6 (x 10)
  let within = 0, n = 0;
  for (const r of ODDS_ROWS) for (const level of levels) {
    const [best, , marks] = LEVEL_DOC2[r.id][level];
    assert.equal(rowBattle(r, { level }).card.threat.marks, marks, `${r.id} ${level}: the card moved; measure it again`);
    n++; if (Math.abs(band(best) - marks) <= 1) within++;
  }
  assert.ok(within * 100 >= 95 * n, `marks within one band ${within} of ${n}`);
  // 8.2's promises the tuning keeps (BALANCE.md 25): Easy wins every finale for the casual stand-in, Standard's finales
  // are real fights at two doors and won at three, Hard's need the third door
  const best = (id, level) => LEVEL_DOC2[id][level][0] / 10;
  for (const id of ['hold', 'hold1', 'hold3', 'storm', 'storm1', 'storm2']) assert.equal(best(id, 'easy'), 6, `${id} easy`);
  for (const id of ['hold', 'storm']) assert.ok(best(id, 'standard') >= 2 && best(id, 'standard') <= 6, `${id} standard`);
  assert.ok(best('hold3', 'hard') > best('hold', 'hard'), 'a third door helps on Hard');
  const easy = ODDS_ROWS.filter((r) => GROUP[r.id]);
  const onTarget = easy.filter((r) => { const [lo, hi] = TARGETS2[GROUP[r.id]].easy; const b = best(r.id, 'easy'); return b >= lo && b <= hi; });
  assert.equal(onTarget.length, easy.length, `Easy on target ${onTarget.length} of ${easy.length}`); // since the C7 completeness pass (First Light's Easy cut)
});
