// createTutorial over two tables (docs/CHAPTER2.md 11.6 C3): Kettle Yard's (the default, also as (STEPS, TEXT)) and
// Chapter 2's Proving (src/campaign/ch2/proving.js). A bot plays the Proving headless on the battle buildBattle makes
// for it, including the cast step: Brace armed (the cast mode the card and the touch two-step state share) and cast on
// the Walkers as the scripted Spitter wave comes; touch micro-actions follow the two-step cast (place, confirm).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES } from '../src/sim/data.js';
import { TILE } from '../src/sim/math.js';
import { hashGame, findPlacement } from '../src/sim/game.js';
import { LocalSession } from '../src/client/session.js';
import { createTutorial, helpers, KETTLE, STEPS, TEXT, STEP_COUNT, WIN_STEP, DEBRIEF_STEP, HOME, NEST } from '../src/campaign/tutorial.js';
import { PROVING, PROVING_STEPS, provingNow, READY, WAVE_FROM, WAVE_TYPE } from '../src/campaign/ch2/proving.js';
import { PROVING_TEXT } from '../src/campaign/ch2/story.js';
import { buildBattle } from '../src/campaign/ch2/setup.js';
import { canonLegacy, startState } from '../src/campaign/ch2/legacy.js';
import { castTapStep } from '../src/client/gestures.js';

const SEC = 20, EVAL = 5;
const own = (g, t) => g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === t);
const helpersFor = (b) => helpers(b.ctx());
const provingSetup = () => buildBattle(startState(canonLegacy('watch'), 7, 'standard'), { op: 'proving' }).setup;

function bot(g) {
  const b = {
    sel: [], cam: [12, 12], groups: {}, used: {}, ui: { sub: null, mode: null }, touch: false, sent: {},
    ctx: () => ({ game: g, sel: b.sel.map((id) => g.byId.get(id)).filter((e) => e && !e.dead), cam: b.cam,
      view: { x0: b.cam[0] - 30, x1: b.cam[0] + 30, y0: b.cam[1] - 16, y1: b.cam[1] + 16 }, groups: b.groups, used: b.used, ui: b.ui, touch: b.touch }),
  };
  return b;
}

/** What a player does on each Proving step; `touch` aims with the two taps of the touch cast state. */
function act(b, session, tut, log) {
  const g = session.game;
  const send = (c) => session.send(c);
  const fit = own(g, 'f_fitter');
  const walk = own(g, 'f_walker');
  economy(g, send);
  switch (tut.step) {
    case 0: tut.cont(b.ctx()); break;
    case 1: b.sel = fit.map((e) => e.id); break;
    case 2: b.sel = fit.map((e) => e.id); b.ui.mode = { k: 'cast', ab: 'brace' }; break; // Q, or Brace on the card
    case 3: {
      if (b.sent[3] || !walk.length) break;
      // wait until the Spitters are close, as a player would
      const near = g.ents.some((e) => !e.dead && e.owner === 1 && e.t === 't_spitter' && Math.hypot(e.x - walk[0].x, e.y - walk[0].y) < 9 * TILE);
      if (!near && g.tick < 60 * SEC) break;
      const x = walk[0].x, y = walk[0].y;
      if (b.touch) {
        // the touch cast: the first tap places the ring, a tap inside it casts
        if (!b.ui.mode.pt) { log.push(provingNow(3, b.ctx())); assert.equal(castTapStep(null, x, y, 300), 'place'); b.ui.mode.pt = { x, y }; break; }
        log.push(provingNow(3, b.ctx()));
        assert.equal(castTapStep(b.ui.mode.pt, x + 40, y, 300), 'cast');
      }
      b.sent[3] = 1;
      send({ t: 'cast', ids: fit.map((e) => e.id), ab: 'brace', x, y });
      b.ui.mode = null;
      break;
    }
    case 5: {
      // the whole army once it is big enough (or late): attack-move to the brood's structures
      const army = g.ents.filter((e) => !e.dead && e.owner === 0 && e.orders && TYPES[e.t].weapon && e.t !== 'f_worker');
      if (!b.sent[5] && army.length < 14 && g.tick < 8 * 60 * SEC) break;
      b.sent[5] = 1;
      const idle = army.filter((e) => !e.orders.length || e.orders[0].k === 'move');
      if (idle.length) {
        const tgt = g.ents.find((e) => !e.dead && e.owner === 1 && TYPES[e.t].kind === 'building');
        const [x, y] = tgt ? [tgt.x, tgt.y] : [NEST[0] * TILE, NEST[1] * TILE];
        send({ t: 'attack', ids: idle.map((e) => e.id), x, y });
      }
      break;
    }
    case 6: tut.cont(b.ctx()); break;
    default:
  }
}

/** a sensible player's economy: idle Engineers mine, the Barracks trains Riflemen, a Habitat when supply runs short */
function economy(g, send) {
  const pl = g.players[0];
  for (const w of own(g, 'f_worker')) {
    if (w.inside || w.orders.length) continue;
    let best = null, bd = Infinity;
    for (const o of g.ents) if (!o.dead && o.t === 'ore' && o.amount > 0) { const d = (o.x - w.x) ** 2 + (o.y - w.y) ** 2; if (d < bd) { bd = d; best = o; } }
    if (best) send({ t: 'smart', ids: [w.id], x: best.x, y: best.y, target: best.id });
  }
  const bar = own(g, 'f_barracks').find((e) => e.done);
  if (bar && bar.queue.length < 2 && pl.ore >= 50 && pl.supply + 2 <= pl.supplyCap) send({ t: 'train', ids: [bar.id], type: 'f_rifle' });
  if (pl.supply + 3 >= pl.supplyCap && pl.ore >= 100 && !own(g, 'f_supply').some((e) => !e.done)) {
    const w = own(g, 'f_worker').find((e) => !e.inside && !(e.orders[0] && e.orders[0].k === 'build'));
    const at = findPlacement(g, 0, 'f_supply', HOME[0], HOME[1], 18, 1);
    if (w && at) send({ t: 'build', ids: [w.id], type: 'f_supply', tx: at[0], ty: at[1] });
  }
}

function playProving({ touch = false, maxTicks = 20 * 60 * SEC } = {}) {
  const session = new LocalSession(provingSetup(), 0);
  const tut = createTutorial(PROVING);
  const b = bot(session.game);
  b.touch = touch;
  const order = [0], cmds = [], log = [], said = [];
  let end = null, braced = false, weld = null;
  while (session.game.tick < maxTicks && !end) {
    act(b, session, tut, log);
    const m4 = tut.step === 4 ? tut.state.mark : null;
    const out = tut.update(b.ctx());
    if (m4 && tut.step !== 4) weld = { welded: !!m4.welded, ticks: session.game.tick - m4.tick };
    for (const s of out.say) said.push(s.line);
    for (const c of out.cmds) { session.system(c); cmds.push(c); }
    if (tut.step !== order[order.length - 1]) order.push(tut.step);
    if (out.end || tut.state.end) { end = out.end || tut.state.end; break; }
    for (let i = 0; i < EVAL; i++) {
      session.tick();
      if (session.game.ents.some((e) => !e.dead && e.owner === 0 && e.braceUntil > session.game.tick)) braced = true;
    }
  }
  return { session, tut, order, end, cmds, log, braced, said, weld };
}

test('createTutorial: no argument, { restore }, (KETTLE) and (STEPS, TEXT) all run Kettle Yard', () => {
  const a = createTutorial(), b = createTutorial(KETTLE), c = createTutorial(STEPS, TEXT);
  for (const t of [a, b, c]) {
    assert.equal(t.table.steps, STEPS);
    assert.equal(t.table.winStep, WIN_STEP);
    assert.equal(t.table.debriefStep, DEBRIEF_STEP);
    assert.deepEqual(t.table.home, HOME);
  }
  assert.equal(STEP_COUNT, 19);
  const r = createTutorial({ restore: { ...a.save(), step: 5 } });
  assert.equal(r.step, 5);
  assert.equal(r.table, KETTLE);
});

test('the Proving table: every step has text, control lines and a touch micro-action key that exists', () => {
  assert.equal(PROVING_STEPS.length, PROVING_TEXT.steps.length);
  assert.equal(PROVING.winStep, PROVING_STEPS.length - 2);
  assert.equal(PROVING.debriefStep, PROVING_STEPS.length - 1);
  PROVING_TEXT.steps.forEach((s, i) => {
    assert.ok(s.title, `step ${i} title`);
    assert.ok(typeof s.mouse === 'string' && typeof s.touch === 'string', `step ${i} control lines`);
    if (i !== PROVING.debriefStep) assert.ok(s.text, `step ${i} text`);
  });
  for (const line of [...PROVING_TEXT.debrief, ...Object.values(PROVING_TEXT.failsafe)]) assert.ok(line[1].length <= 110, line[1]);
  assert.ok(PROVING_TEXT.steps[5].thin[1].length <= 110 && PROVING_TEXT.steps[5].few, 'step 5 names a thin squad');
  assert.ok(PROVING_TEXT.steps[3].now.place && PROVING_TEXT.steps[3].now.confirm, 'the cast step names both touch taps');
});

for (const touch of [false, true]) {
  test(`a bot completes the Proving in order with a Brace cast on the Walkers (${touch ? 'touch' : 'mouse'})`, () => {
    const run = playProving({ touch });
    assert.equal(run.end, 'won', `ended ${run.end} at step ${run.tut.step} (order ${run.order})`);
    assert.deepEqual(run.order, [0, 1, 2, 3, 4, 5, 6]);
    assert.ok(run.braced, 'a Brace landed on the commander\'s units');
    const wave = run.cmds.filter((c) => c.t === 'spawn' && c.seat === 1);
    assert.equal(wave.length, 1, 'the scripted wave goes out once');
    assert.deepEqual([wave[0].tx, wave[0].ty], WAVE_FROM);
    assert.equal(run.tut.result().skipped.length, 0);
    if (touch) assert.deepEqual(run.log, ['place', 'confirm'], 'touch: place the ring, then tap inside it');
    // the Welding step shows a weld before it moves on (C3 review: it used to end before the Fitters welded anything)
    assert.ok(run.weld && run.weld.welded, `a weld was seen in the Welding step (${JSON.stringify(run.weld)})`);
    // every radio line of the table is reachable: Brask's opening and the steps' own lines (C3 review)
    const said = run.said.map((l) => l.join('|'));
    for (const l of [PROVING_TEXT.opening, ...PROVING_TEXT.steps.filter((x) => x.say).map((x) => x.say)]) assert.ok(said.includes(l.join('|')), `said: ${l[1]}`);
  });
}

test('the Proving\'s Brace step is honest: the wave does not blast, so the text says the cast is a drill (C3 review)', () => {
  // Brace halves only blast damage (sim/game.js: a splash weapon reaching 2 tiles or more, a delayed hit, a zone)
  const blast = (t) => { const w = TYPES[t].weapon; return !!w && (!!w.land || !!w.zone || !!w.nova || (w.splash > 0 && w.range >= 2 * TILE)); };
  const setup = provingSetup();
  const enemy = [WAVE_TYPE, ...setup.scenario.seats[1].units.map((u) => u[0])];
  if (enemy.some(blast)) return; // a real blast in the drill: the plain text is right
  assert.match(PROVING_TEXT.steps[3].text, /not a blast/i);
  assert.doesNotMatch(PROVING_TEXT.steps[3].text + PROVING_TEXT.steps[4].text, /halve|protect/i);
});

test('a saved Proving restores as the Proving and never as Kettle Yard; Kettle Yard\'s save shape is unchanged', () => {
  const session = new LocalSession(provingSetup(), 0);
  const b = bot(session.game);
  const tut = createTutorial(PROVING);
  tut.cont(b.ctx());
  const save = tut.save();
  assert.equal(save.table, 'proving');
  assert.equal(save.step, 1);
  const back = createTutorial(PROVING, { restore: save });
  assert.equal(back.table.id, 'proving');
  assert.equal(back.table.steps, PROVING_STEPS);
  assert.equal(back.step, 1);
  // offered to Kettle Yard (no table, KETTLE, or the (STEPS, TEXT) form), a Proving save starts Kettle Yard afresh
  for (const k of [createTutorial({ restore: save }), createTutorial(KETTLE, { restore: save }), createTutorial(STEPS, TEXT, { restore: save })]) {
    assert.equal(k.table.id, 'kettle');
    assert.equal(k.step, 0);
  }
  // Kettle Yard's save carries no table id (the shape stored battles have), and restores as before
  const kettle = createTutorial();
  assert.equal('table' in kettle.save(), false);
  assert.equal(createTutorial({ restore: { ...kettle.save(), step: 4 } }).step, 4);
  // and a Kettle Yard save never restores into the Proving
  assert.equal(createTutorial(PROVING, { restore: { ...kettle.save(), step: 4 } }).step, 0);
});

test('the Proving run is deterministic', () => {
  const a = playProving(), b = playProving();
  assert.deepEqual(a.order, b.order);
  assert.equal(hashGame(a.session.game), hashGame(b.session.game));
});

test('Proving touch micro-actions: select, arm, place, confirm; skipping to the end grants the casters tip', () => {
  const session = new LocalSession(provingSetup(), 0);
  const b = bot(session.game);
  b.touch = true;
  const fit = own(session.game, 'f_fitter');
  assert.equal(provingNow(3, b.ctx()), 'select');
  b.sel = fit.map((e) => e.id);
  assert.equal(provingNow(3, b.ctx()), 'arm');
  b.ui.mode = { k: 'cast', ab: 'brace' };
  assert.equal(provingNow(3, b.ctx()), 'place');
  b.ui.mode.pt = { x: 1000, y: 1000 };
  assert.equal(provingNow(3, b.ctx()), 'confirm');
  const tut = createTutorial(PROVING);
  tut.cont(b.ctx());
  assert.equal(tut.step, 1);
  tut.skipAll();
  assert.deepEqual(tut.result().tips, ['casters']);
});

test('Proving failsafe: Fitters lost before the Welding step bring two more, once per 20 s', () => {
  const session = new LocalSession(provingSetup(), 0);
  const b = bot(session.game);
  const tut = createTutorial(PROVING);
  tut.cont(b.ctx());
  for (const e of own(session.game, 'f_fitter')) e.dead = true;
  session.game.ents = session.game.ents.filter((e) => !e.dead);
  for (const e of [...session.game.byId.values()]) if (e.dead) session.game.byId.delete(e.id);
  for (let i = 0; i < 25; i++) session.tick();
  const out = tut.update(b.ctx());
  const spawn = out.cmds.filter((c) => c.t === 'spawn' && c.type === 'f_fitter');
  assert.equal(spawn.length, 1);
  assert.deepEqual(out.say.map((x) => x.line).filter((l) => l[1] === PROVING_TEXT.failsafe.rebuild[1]), [PROVING_TEXT.failsafe.rebuild]);
});

test('Proving step 5: a squad too small to take the brood gets one word to train first as the step opens, and the panel, the touch action and the highlight say so (C8 review)', () => {
  const session = new LocalSession(provingSetup(), 0);
  const b = bot(session.game);
  const tut0 = createTutorial(PROVING);
  tut0.cont(b.ctx());
  const tut = createTutorial(PROVING, { restore: { ...tut0.save(), step: 5, mark: { tick: session.game.tick } } });
  assert.equal(tut.step, 5);
  const g = session.game;
  const thin = (out) => out.say.map((x) => x.line).filter((l) => l[1] === PROVING_TEXT.steps[5].thin[1]);
  const few = PROVING_TEXT.steps[5].few.replace('{n}', READY);
  assert.ok(!few.includes('{'), few);
  // the starting squad (2 Walkers, 2 Fitters) is not enough (C8 review: sent alone it lost the Command Yard)
  assert.ok(own(g, 'f_walker').length + own(g, 'f_fitter').length < READY);
  const out = tut.update(b.ctx());
  assert.deepEqual(thin(out), [PROVING_TEXT.steps[5].thin], 'Varga\'s word as the step opens');
  assert.equal(out.cmds.filter((c) => c.t !== 'grant').length, 0, 'a say only (the loan failsafe is its own)');
  assert.equal(tut.view(b.ctx()).extra, few);
  const bar = own(g, 'f_barracks').map((e) => e.id);
  assert.deepEqual(PROVING_STEPS[5].hl(helpersFor(b)), [{ ents: bar }], 'the Barracks is highlighted');
  b.touch = true;
  assert.equal(provingNow(5, b.ctx()), 'train');
  assert.equal(tut.view(b.ctx()).now, PROVING_TEXT.steps[5].now.train, 'the collapsed phone panel says train, not Army');
  b.sel = own(g, 'f_walker').map((e) => e.id);
  b.ui.mode = { k: 'attack' };
  assert.equal(provingNow(5, b.ctx()), 'order', 'a player already ordering the attack is not told to train');
  b.ui.mode = null;
  b.sel = [];
  for (let i = 0; i < 25; i++) session.tick();
  assert.deepEqual(thin(tut.update(b.ctx())), [], 'said once');
  // a restored battle keeps the mark: no second word
  const back = createTutorial(PROVING, { restore: tut.save() });
  assert.deepEqual(thin(back.update(b.ctx())), []);
  // an army of READY units that can fight: no panel line, the touch flow goes back to Army, the brood is highlighted
  const free = own(g, 'f_walker')[0];
  for (let i = own(g, 'f_walker').length + own(g, 'f_fitter').length; i < READY; i++) {
    session.system({ t: 'spawn', seat: 0, type: 'f_rifle', n: 1, tx: Math.floor(free.x / TILE) + 2, ty: Math.floor(free.y / TILE) + 2 });
  }
  for (let i = 0; i < 5; i++) session.tick();
  assert.equal(tut.view(b.ctx()).extra, '');
  assert.equal(provingNow(5, b.ctx()), 'army');
  b.touch = false;
  assert.deepEqual(PROVING_STEPS[5].hl(helpersFor(b)), [{ ents: g.ents.filter((e) => !e.dead && e.owner === 1 && TYPES[e.t].kind === 'building').map((e) => e.id) }]);
});

test('Proving step 5: the ore loan and the word to train on the same update play one Varga line, and the loan still lands', () => {
  const session = new LocalSession(provingSetup(), 0);
  const g = session.game;
  const b = bot(g);
  const tut0 = createTutorial(PROVING);
  tut0.cont(b.ctx());
  for (const e of own(g, 'f_walker')) e.dead = true;
  g.ents = g.ents.filter((e) => !e.dead);
  for (const e of [...g.byId.values()]) if (e.dead) g.byId.delete(e.id);
  g.players[0].ore = 20;
  for (let i = 0; i < 25; i++) session.tick();
  const tut = createTutorial(PROVING, { restore: { ...tut0.save(), step: 5, mark: { tick: g.tick } } });
  const out = tut.update(b.ctx());
  const lines = out.say.map((x) => x.line[1]);
  assert.ok(lines.includes(PROVING_TEXT.steps[5].thin[1]));
  assert.ok(!lines.includes(PROVING_TEXT.failsafe.rebuild[1]), lines.join(' / '));
  assert.equal(out.cmds.filter((c) => c.t === 'grant').length, 1);
});
