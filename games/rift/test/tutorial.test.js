// The tutorial "Kettle Yard" (docs/CAMPAIGN.md 7, tests of 10.2): the setup is deterministic; a bot that does what
// each step asks completes every step in order and wins within 15 game minutes; the failsafes of 7.5 fire in their
// situations; an early win jumps to the debrief. Runs headless: a LocalSession driven tick by tick.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES } from '../src/sim/data.js';
import { TILE } from '../src/sim/math.js';
import { createGame, hashGame, findPlacement, _test } from '../src/sim/game.js';
import { LocalSession } from '../src/client/session.js';
import {
  tutorialSetup, createTutorial, STEPS, STEP_COUNT, HOME, NEST, DEFEND_AT, WIN_STEP, DEBRIEF_STEP, TEXT, spot,
} from '../src/campaign/tutorial.js';

const SEC = 20;
const EVAL = 5; // the controller runs about four times a second

/** A pretend player: the UI state the step tests read (7.3) plus helpers to send orders like a player would. */
function makeBot(session) {
  const g = session.game;
  const bot = {
    sel: [], cam: [14, 12], groups: {}, used: { pan: false, minimap: false, group1recall: false }, ui: { sub: null, mode: null },
    sent: {},
    ctx() {
      return {
        game: g, sel: bot.sel.map((id) => g.byId.get(id)).filter((e) => e && !e.dead), cam: bot.cam,
        view: { x0: bot.cam[0] - 30, x1: bot.cam[0] + 30, y0: bot.cam[1] - 16, y1: bot.cam[1] + 16 },
        groups: bot.groups, used: bot.used, ui: bot.ui, touch: false,
      };
    },
  };
  return bot;
}
const own = (g, t) => g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === t);
const done = (g, t) => own(g, t).filter((e) => e.done);
const idleWorkers = (g) => own(g, 'f_worker').filter((e) => !e.inside && e.orders.length === 0);
function nearestOre(g, e) {
  let best = null, bd = Infinity;
  for (const o of g.ents) if (!o.dead && o.t === 'ore' && o.amount > 0) { const d = (o.x - e.x) ** 2 + (o.y - e.y) ** 2; if (d < bd) { bd = d; best = o; } }
  return best;
}
const freeWorker = (g) => own(g, 'f_worker').find((e) => !e.inside && !(e.orders[0] && (e.orders[0].k === 'build' || e.orders[0].k === 'repair')));

/** What a player does on each step. Called every evaluation. */
function act(bot, session, tut) {
  const g = session.game;
  const send = (c) => session.send(c);
  const step = tut.step;
  // general housekeeping a sensible player does: idle Engineers go mining
  if (step >= 5) for (const w of idleWorkers(g)) { const o = nearestOre(g, w); if (o) send({ t: 'smart', ids: [w.id], x: o.x, y: o.y, target: o.id }); }
  const pl = g.players[0];
  const rifles = own(g, 'f_rifle');
  const trainRifles = (max) => {
    const b = done(g, 'f_barracks')[0];
    if (!b || b.queue.length >= 2 || pl.ore < 50 || pl.supply + 1 > pl.supplyCap) return;
    if (rifles.length + b.queue.length < max) send({ t: 'train', ids: [b.id], type: 'f_rifle' });
  };
  const moreSupply = () => {
    if (pl.supply + 3 < pl.supplyCap || own(g, 'f_supply').some((e) => !e.done) || pl.ore < 100) return;
    const w = freeWorker(g);
    const at = findPlacement(g, 0, 'f_supply', HOME[0], HOME[1], 18, 1);
    if (w && at) send({ t: 'build', ids: [w.id], type: 'f_supply', tx: at[0], ty: at[1] });
  };
  const build = (type, at) => {
    if (own(g, type).length || own(g, 'f_worker').some((e) => e.orders[0] && e.orders[0].k === 'build' && e.orders[0].type === type)) return;
    if (pl.ore < TYPES[type].cost.ore) return;
    const w = freeWorker(g);
    if (w && at) send({ t: 'build', ids: [w.id], type, tx: at[0], ty: at[1] });
  };
  switch (step) {
    case 0: tut.cont(bot.ctx()); break;
    case 1: bot.cam = [36, 30]; bot.used.pan = true; break;
    case 2: bot.used.minimap = true; bot.cam = [11, 11]; break;
    case 3: bot.sel = [own(g, 'f_worker')[0].id]; break;
    case 4: bot.sel = own(g, 'f_worker').map((e) => e.id); break;
    case 5:
      if (!bot.sent[5]) {
        bot.sent[5] = 1;
        for (const w of own(g, 'f_worker')) { const o = nearestOre(g, w); send({ t: 'smart', ids: [w.id], x: o.x, y: o.y, target: o.id }); }
      }
      break;
    case 6: {
      const hub = done(g, 'f_hub')[0];
      bot.sel = [hub.id];
      if (own(g, 'f_worker').length + hub.queue.length < 6) send({ t: 'train', ids: [hub.id], type: 'f_worker' });
      break;
    }
    case 7: build('f_supply', findPlacement(g, 0, 'f_supply', HOME[0], HOME[1], 18, 1)); break;
    case 8: {
      const v = g.ents.filter((e) => !e.dead && e.t === 'vent' && !e.link).sort((a, b) => Math.hypot(a.x - 10 * TILE, a.y - 10 * TILE) - Math.hypot(b.x - 10 * TILE, b.y - 10 * TILE))[0];
      build('f_extract', [v.tx, v.ty]);
      break;
    }
    case 9: if (done(g, 'f_supply').length) build('f_barracks', findPlacement(g, 0, 'f_barracks', HOME[0], HOME[1], 18, 1)); break;
    case 10: {
      const p = done(g, 'f_extract')[0];
      if (p && !bot.sent[10]) {
        bot.sent[10] = 1;
        const ws = own(g, 'f_worker').filter((e) => !e.inside && !(e.orders[0] && e.orders[0].k === 'build')).slice(0, 3);
        send({ t: 'gather', ids: ws.map((e) => e.id), target: p.id });
      }
      break;
    }
    case 11: trainRifles(4); break;
    case 12: trainRifles(6); bot.sel = rifles.map((e) => e.id); break;
    case 13: trainRifles(6); bot.groups[1] = rifles.map((e) => e.id); bot.sel = rifles.map((e) => e.id); bot.used.group1recall = true; break;
    case 14:
      trainRifles(8);
      if (!bot.sent[14] && rifles.length) { bot.sent[14] = 1; send({ t: 'move', ids: rifles.map((e) => e.id), x: DEFEND_AT[0] * TILE, y: DEFEND_AT[1] * TILE }); }
      break;
    case 15: {
      const m = tut.state.mark;
      const w = freeWorker(g);
      if (w && !bot.sent[15]) { bot.sent[15] = 1; send({ t: 'repair', ids: [w.id], target: m.target }); }
      trainRifles(8);
      break;
    }
    case 16:
    case 17: {
      trainRifles(16);
      moreSupply();
      const army = g.ents.filter((e) => !e.dead && e.owner === 0 && e.orders && e.t !== 'f_worker');
      const idle = army.filter((e) => !e.orders.length || e.orders[0].k === 'move');
      if ((step === 16 && army.length >= 3) || (step === 17 && idle.length >= 3)) {
        const tgt = g.ents.find((e) => !e.dead && e.owner === 1 && TYPES[e.t].kind === 'building');
        const [x, y] = tgt ? [tgt.x, tgt.y] : [NEST[0] * TILE, NEST[1] * TILE];
        send({ t: 'attack', ids: (step === 16 ? army : idle).map((e) => e.id), x, y });
      }
      break;
    }
    case 18: tut.cont(bot.ctx()); break;
    default:
  }
}

/** Play the tutorial with the bot. Returns the run's record. */
function playThrough({ maxTicks = 15 * 60 * SEC } = {}) {
  const session = new LocalSession(tutorialSetup('Bot'), 0);
  const tut = createTutorial();
  const bot = makeBot(session);
  const order = [0];
  const cmds = [];
  let end = null;
  while (session.game.tick < maxTicks + 40 && !end) {
    act(bot, session, tut);
    const out = tut.update(bot.ctx());
    for (const c of out.cmds) { session.system(c); cmds.push(c); }
    if (tut.step !== order[order.length - 1]) order.push(tut.step);
    if (out.end || tut.state.end) { end = out.end || tut.state.end; break; }
    for (let i = 0; i < EVAL; i++) session.tick();
  }
  return { session, tut, order, end, cmds };
}

test('the tutorial setup is deterministic and places every scenario entry', () => {
  const a = createGame(tutorialSetup('A')), b = createGame(tutorialSetup('A'));
  assert.equal(a.scenarioSkipped, 0);
  assert.equal(hashGame(a), hashGame(b));
  const s = tutorialSetup();
  assert.equal(s.map, 'kettle');
  assert.equal(s.scenario.client.kind, 'tutorial');
  assert.deepEqual(s.scenario.client.reveal, [[54, 54, 9]]);
  assert.ok(s.scenario.client.script.some((e) => e.id === 'hubhp'), 'the standard hubhp line');
  const hub = a.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
  assert.deepEqual([Math.floor(hub.x / TILE), Math.floor(hub.y / TILE)], HOME);
  const heart = a.ents.find((e) => e.owner === 1 && e.t === 't_hub');
  assert.deepEqual([Math.floor(heart.x / TILE), Math.floor(heart.y / TILE)], NEST);
  assert.equal(a.players[1].ai, null, 'the nest has no computer player');
  assert.equal(a.ents.filter((e) => e.owner === 0 && e.t === 'f_worker').length, 4);
  assert.ok(a.ents.filter((e) => e.owner === 0 && e.t === 'f_worker').every((e) => e.orders.length === 0), 'Engineers start idle');
  assert.equal(STEP_COUNT, 19);
  assert.equal(TEXT.steps.length, 19);
});

test('a bot completes every step in order and wins within 15 game minutes', () => {
  const run = playThrough();
  assert.equal(run.end, 'won', `ended ${run.end} at step ${run.tut.step}, tick ${run.session.game.tick}`);
  const g = run.session.game;
  assert.ok(g.over && g.winner === 0);
  assert.ok(g.tick <= 15 * 60 * SEC, `won at ${g.tick / SEC} s`);
  // every step in order; 15 (Repair) may be skipped when nothing was damaged
  const expect = [...Array(STEP_COUNT).keys()];
  const seen = run.order.filter((n, i, a) => a.indexOf(n) === i);
  const missing = expect.filter((n) => !seen.includes(n) && n !== 15);
  assert.deepEqual(missing, [], `steps never reached: ${missing}`);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] > seen[i - 1], `out of order: ${seen}`);
  assert.ok(!run.tut.state.ahead, 'not an early win');
  const r = run.tut.result();
  assert.deepEqual(r.skipped.filter((n) => n !== 15), [], 'nothing skipped');
  // exactly one scripted wave
  assert.equal(run.cmds.filter((c) => c.t === 'spawn' && c.seat === 1).length, 1);
});

test('the bot run is deterministic: same log, same hash', () => {
  const a = playThrough(), b = playThrough();
  assert.equal(a.session.game.tick, b.session.game.tick);
  assert.equal(hashGame(a.session.game), hashGame(b.session.game));
  assert.deepEqual(JSON.stringify(a.session.log), JSON.stringify(b.session.log));
  assert.ok(a.session.log.some((l) => l[1] === -1 && l[2].t === 'spawn'), 'the wave is in the log as a system command');
});

// ---------------------------------------------------------------- failsafes (7.5)

/** A session at a given step (the tutorial restored mid-way), with a bot context that does nothing. */
function at(step, prep) {
  const session = new LocalSession(tutorialSetup('T'), 0);
  if (prep) prep(session.game, session);
  for (let i = 0; i < 2; i++) session.tick();
  const tut = createTutorial({ restore: { step, mark: { tick: session.game.tick }, done: [...Array(step).keys()] } });
  const bot = makeBot(session);
  const run = (secs, each) => {
    const outs = [];
    for (let k = 0; k < (secs * SEC) / EVAL; k++) {
      if (each) each(session.game);
      const o = tut.update(bot.ctx());
      outs.push(o);
      for (const c of o.cmds) session.system(c);
      if (o.end) break;
      for (let i = 0; i < EVAL; i++) session.tick();
    }
    return outs;
  };
  return { session, tut, bot, run, g: session.game };
}
const allCmds = (outs) => outs.flatMap((o) => o.cmds);
const allSay = (outs) => outs.flatMap((o) => o.say.map((s) => s.line[1]));

test('failsafe: a purchase with no ore and nobody mining for 15 s gets a loan', () => {
  const t = at(7, (g) => { g.players[0].ore = 0; });
  const early = t.run(10);
  assert.equal(allCmds(early).filter((c) => c.t === 'grant').length, 0, 'not before 15 s');
  const outs = t.run(8);
  const grants = allCmds(outs).filter((c) => c.t === 'grant');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].ore, TYPES.f_supply.cost.ore);
  assert.ok(allSay(outs).includes(TEXT.failsafe.loan[1]));
  assert.ok(t.g.players[0].ore >= TYPES.f_supply.cost.ore, 'the grant was applied');
  // Engineers mining: no loan
  const m = at(7, (g, s) => { g.players[0].ore = 0; for (const w of g.ents.filter((e) => e.t === 'f_worker')) { const o = g.ents.find((x) => x.t === 'ore'); s.send({ t: 'gather', ids: [w.id], target: o.id }); } });
  m.g.players[0].ore = 0;
  assert.equal(allCmds(m.run(18, (g) => { g.players[0].ore = 0; })).filter((c) => c.t === 'grant').length, 0);
});

test('failsafe: no Engineer, none queued, under 50 ore: two arrive at the yard', () => {
  const t = at(6, (g) => {
    for (const e of g.ents.filter((x) => x.owner === 0 && x.t === 'f_worker')) _test.kill(g, e, -1);
    g.players[0].ore = 10;
  });
  const outs = t.run(3);
  const sp = allCmds(outs).filter((c) => c.t === 'spawn');
  assert.equal(sp.length, 1);
  assert.deepEqual([sp[0].seat, sp[0].type, sp[0].n, sp[0].tx, sp[0].ty], [0, 'f_worker', 2, HOME[0], HOME[1]]);
  assert.ok(allSay(outs).includes(TEXT.failsafe.workers[1]));
  assert.equal(own(t.g, 'f_worker').length, 2);
});

test('failsafe: from the Defend step on, a broken army and no ore gets 150 ore', () => {
  const t = at(16, (g) => {
    _test.spawnBuilding(g, 'f_supply', 0, 14, 7, true);
    _test.spawnBuilding(g, 'f_barracks', 0, 16, 12, true);
    _test.recount(g);
    g.players[0].ore = 20;
  });
  const outs = t.run(2);
  const grants = allCmds(outs).filter((c) => c.t === 'grant');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].ore, 150);
  assert.ok(allSay(outs).includes(TEXT.failsafe.rebuild[1]));
});

test('failsafe: losing the Habitat or the Barracks makes its build step current again', () => {
  let sup, bar;
  const t = at(11, (g) => {
    sup = _test.spawnBuilding(g, 'f_supply', 0, 14, 7, true);
    bar = _test.spawnBuilding(g, 'f_barracks', 0, 16, 12, true);
    _test.spawnBuilding(g, 'f_extract', 0, 13, 3, true);
    _test.recount(g);
  });
  t.run(1);
  assert.equal(t.tut.step, 11);
  _test.kill(t.g, bar, -1);
  t.run(2);
  assert.equal(t.tut.step, 9, 'Barracks lost: step 9');
  _test.kill(t.g, sup, -1);
  t.run(2);
  assert.equal(t.tut.step, 7, 'Habitat lost: step 7');
});

test('the scripted wave goes out once, even after a go-back failsafe returns to the Defend step', () => {
  let sup;
  const t = at(14, (g) => {
    sup = _test.spawnBuilding(g, 'f_supply', 0, 14, 7, true);
    _test.spawnBuilding(g, 'f_barracks', 0, 16, 12, true);
    _test.spawnBuilding(g, 'f_extract', 0, 13, 3, true);
    _test.recount(g);
    for (let i = 0; i < 4; i++) _test.spawnUnit(g, 'f_rifle', 0, HOME[0] * TILE + 128 + i * 64, (HOME[1] + 2) * TILE + 128);
    _test.recount(g);
    g.players[0].stats.flux = 5; g.players[0].stats.ore = 5; // the pump crew and the miners have already delivered
  });
  // a player who has done steps 8 to 13 before: they pass as 'already done' on the way back
  t.bot.groups = { 1: own(t.g, 'f_rifle').map((e) => e.id) };
  t.bot.sel = t.bot.groups[1].slice();
  Object.assign(t.bot.used, { pan: true, minimap: true, group1recall: true });
  const waves = (outs) => allCmds(outs).filter((c) => c.t === 'spawn' && c.seat === 1);
  const first = t.run(0.5);
  assert.equal(waves(first).length, 1, 'the wave goes out');
  assert.equal(t.tut.step, 14);
  _test.kill(t.g, sup, -1); // the wave razes the Habitat
  t.run(1.5);
  assert.equal(t.tut.step, 7, 'Habitat lost: step 7');
  _test.spawnBuilding(t.g, 'f_supply', 0, 14, 7, false); // the player places a new one
  _test.recount(t.g);
  let back = false;
  const later = t.run(60, () => { if (t.tut.step === 14) back = true; });
  assert.ok(back, 'the Defend step is current again');
  assert.equal(waves(later).length, 0, 'no second wave');
  // the saved state keeps it too
  const again = createTutorial({ restore: t.tut.save() });
  assert.deepEqual(again.state.kept, t.tut.state.kept);
});

test('failsafe: the Command Yard destroyed ends the battle as a drill and restarts', () => {
  const t = at(14, (g) => { _test.spawnBuilding(g, 'f_supply', 0, 14, 7, true); _test.recount(g); });
  const hub = t.g.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
  _test.kill(t.g, hub, -1);
  const outs = t.run(1);
  assert.equal(outs[outs.length - 1].end, 'restart');
  assert.ok(allSay(outs).includes(TEXT.failsafe.drill[1]));
});

test('an early win jumps to the debrief and turns the steps not done into tips', () => {
  const t = at(5);
  for (const e of t.g.ents.filter((x) => x.owner === 1)) _test.kill(t.g, e, -1);
  for (let i = 0; i < 40; i++) t.session.tick();
  assert.ok(t.g.over && t.g.winner === 0);
  const outs = t.run(1);
  assert.equal(t.tut.step, DEBRIEF_STEP);
  assert.ok(allSay(outs).includes(TEXT.skippedAhead));
  const r = t.tut.result();
  assert.ok(r.ahead);
  for (const tip of ['groups', 'amove', 'double']) assert.ok(r.tips.includes(tip), `tip ${tip}`);
  assert.equal(t.tut.cont(t.bot.ctx()), 'won');
});

test('Skip tutorial turns every skill step not done into a tip, like running ahead', () => {
  const t = at(5);
  assert.equal(t.tut.skipAll(), 'skipped');
  const r = t.tut.result();
  assert.equal(r.end, 'skipped');
  for (const tip of ['supply', 'noflux', 'double', 'groups', 'repair', 'amove']) assert.ok(r.tips.includes(tip), `tip ${tip}`);
  assert.ok(r.skipped.every((n) => n >= 5), 'steps already done stay done');
});

test('a step already done when entered completes after 1.5 s; Skip step only after 20 s on skill steps', () => {
  const t = at(3);
  t.bot.sel = own(t.g, 'f_worker').map((e) => e.id); // select all four already: steps 3 and 4 are both true
  t.run(1);
  assert.equal(t.tut.step, 4);
  assert.ok(t.tut.state.mark.already !== undefined, 'step 4 was already true');
  assert.equal(t.tut.view(t.bot.ctx()).extra, TEXT.alreadyDone);
  t.run(2);
  assert.equal(t.tut.step, 5);
  assert.equal(t.tut.canSkip(t.bot.ctx()), false);
  t.run(21);
  assert.equal(t.tut.canSkip(t.bot.ctx()), true);
  assert.ok(t.tut.skipStep(t.bot.ctx()));
  assert.equal(t.tut.step, 6);
  assert.equal(t.tut.canSkip(t.bot.ctx()), false, 'a build step has no Skip step');
  assert.ok(t.tut.result().tips.includes('idle'));
});

test('the tutorial state saves and restores; every step has text and highlights that resolve', () => {
  const t = at(9);
  t.run(1);
  const saved = JSON.parse(JSON.stringify(t.tut.save()));
  const again = createTutorial({ restore: saved });
  assert.equal(again.step, t.tut.step);
  assert.deepEqual(again.save(), saved);
  const ctx = t.bot.ctx();
  for (let n = 0; n < STEP_COUNT; n++) {
    const tut = createTutorial({ restore: { step: n, mark: { tick: 0, target: own(t.g, 'f_hub')[0].id } } });
    const v = tut.view(ctx);
    assert.equal(v.step, n);
    assert.ok(v.title, `step ${n} title`);
    assert.ok(Array.isArray(v.highlights));
    for (const h of v.highlights) assert.ok(h.dom || h.key || h.ring || h.ents || h.ping, `step ${n}: highlight ${JSON.stringify(h)}`);
  }
  assert.ok(spot(t.g, 'f_barracks'));
  assert.equal(STEPS[WIN_STEP].paused, undefined);
});
