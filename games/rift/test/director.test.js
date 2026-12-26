// The in-battle story director (docs/CAMPAIGN.md 5.5, tests of 10.2): each trigger kind fires once on a hand-made
// game and event list; story lines are never dropped; the event queue limits; a negative battle seed picks a valid
// bank variant; the comms setting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TILE } from '../src/sim/math.js';
import { createGame, _test } from '../src/sim/game.js';
import { createDirector, bankPick, lineMs, KIND_GAP, EVENT_TTL } from '../src/campaign/director.js';
import { BANKS, SPEAKERS } from '../src/campaign/story.js';
import { tutorialSetup } from '../src/campaign/tutorial.js';

const SEC = 20;
const game = () => createGame(tutorialSetup('T')); // seat 0 Forge at (10, 10), seat 1 a nest at (54, 54)
const all = () => true;
const none = () => false;
const say = (id, when, pri = 'story', extra = {}) => ({ id, when, say: ['varga', `line ${id}`], pri, once: true, ...extra });
/** Run update until the lines show; returns every line shown (radio and tip slots) over `ms` of animation time. */
function drain(d, g, ms, from = 0, visible = all) {
  const shown = [];
  for (let t = from; t <= from + ms; t += 250) shown.push(...d.update(g, [], visible, t).lines);
  return shown;
}

test('start and time fire on game time', () => {
  const g = game();
  const d = createDirector({ script: [say('a', { k: 'start' }), say('b', { k: 'time', sec: 10 }), say('c', { k: 'start', sec: 1 })], seat: 0, seed: 1 });
  assert.deepEqual(d.update(g, [], all, 0).lines, []);
  g.tick = 1 * SEC;
  assert.deepEqual(d.update(g, [], all, 0).lines.map((l) => l.id), ['c']);
  g.tick = 3 * SEC;
  const shown = drain(d, g, 20000, 1);
  assert.deepEqual(shown.map((l) => l.id), ['a']);
  g.tick = 10 * SEC;
  assert.deepEqual(drain(d, g, 20000, 30000).map((l) => l.id), ['b']);
  assert.deepEqual(drain(d, g, 20000, 60000), [], 'once');
});

test('sighted: an enemy entity first visible to the commander, with tag and type filters', () => {
  const g = game();
  const heart = g.ents.find((e) => e.t === 't_hub');
  const d = createDirector({
    script: [
      say('any', { k: 'sighted' }, 'story'),
      say('hub', { k: 'sighted', tag: 'hub' }, 'story'),
      say('den', { k: 'sighted', type: 't_den' }, 'story'),
      say('air', { k: 'sighted', tag: 'air' }, 'story'),
    ], seat: 0, seed: 5,
  });
  assert.deepEqual(d.update(g, [], none, 0).lines, [], 'nothing visible');
  const nearHeart = (x, y) => Math.abs(x - heart.x) < 3 * TILE && Math.abs(y - heart.y) < 3 * TILE;
  const shown = drain(d, g, 60000, 0, nearHeart);
  assert.deepEqual(shown.map((l) => l.id).sort(), ['any', 'hub']);
  const shown2 = drain(d, g, 60000, 70000, all);
  assert.deepEqual(shown2.map((l) => l.id), ['den']);
});

test('baseHit: a finished structure of the commander (or of `seat`) hit within 2 s', () => {
  const g = game();
  const d = createDirector({ script: [{ id: 'hit', when: { k: 'baseHit' }, bank: 'basehit', pri: 'event', once: false }], seat: 0, seed: 0, banks: BANKS });
  assert.deepEqual(d.update(g, [], all, 0).lines, []);
  const hub = g.ents.find((e) => e.t === 'f_hub');
  g.tick = 200;
  hub.lastHit = 170;
  const l = d.update(g, [], all, 1000).lines;
  assert.equal(l.length, 1);
  assert.equal(l[0].text, BANKS.basehit[0][1]);
  hub.lastHit = 100; // older than 2 s
  assert.deepEqual(drain(d, g, 60000, 30000), []);
  // repeatable: again after the gap, with the next bank variant
  hub.lastHit = 195;
  const again = d.update(g, [], all, 100000).lines;
  assert.equal(again[0].text, BANKS.basehit[1][1]);
  // a unit being hit does not count
  const d2 = createDirector({ script: [say('hit', { k: 'baseHit' })], seat: 0 });
  hub.lastHit = -1000;
  g.ents.find((e) => e.t === 'f_worker').lastHit = 199;
  assert.deepEqual(d2.update(g, [], all, 0).lines, []);
});

test('built and trained fire on events of the commander when the count reaches n', () => {
  const g = game();
  const d = createDirector({ script: [say('pump', { k: 'built', type: 'f_extract' }), say('four', { k: 'trained', type: 'f_rifle', n: 4 })], seat: 0 });
  const ev = (k, t, owner = 0) => ({ k, t, owner, id: 1, x: 0, y: 0 });
  assert.deepEqual(d.update(g, [ev('built', 'f_extract', 1)], all, 0).lines, [], 'not for another seat');
  assert.deepEqual(d.update(g, [ev('built', 'f_extract')], all, 10).lines.map((l) => l.id), ['pump']);
  for (let i = 0; i < 3; i++) assert.deepEqual(d.update(g, [ev('trained', 'f_rifle')], all, 20000 + i).lines, []);
  assert.deepEqual(d.update(g, [ev('trained', 'f_rifle')], all, 30000).lines.map((l) => l.id), ['four']);
});

test('built counts the starting Yard: Chime Deep "second" fires on the first new Yard (events and an entity count)', async () => {
  const { scriptFor } = await import('../src/campaign/story.js');
  const entry = scriptFor('chime', { faction: 'thorn' }).find((e) => e.id === 'second');
  assert.ok(entry, 'chime has the second-Yard line');
  const g = game();
  const d = createDirector({ script: [entry], seat: 0, seed: 1 });
  assert.equal(g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === 'f_hub').length, 1, 'one starting Yard');
  assert.deepEqual(drain(d, g, 30000), [], 'the starting Yard alone (no event) does not fire');
  // an unfinished second Yard does not count
  const site = _test.spawnBuilding(g, 'f_hub', 0, 30, 10, false);
  assert.deepEqual(d.update(g, [{ k: 'built', t: 'f_hub', owner: 1, id: 999, x: 0, y: 0 }], all, 31000).lines, [], 'not for another seat');
  const hub2 = _test.spawnBuilding(g, 'f_hub', 0, 30, 20, true);
  _test.recount(g);
  const shown = [...d.update(g, [{ k: 'built', t: 'f_hub', owner: 0, id: hub2.id, x: hub2.x, y: hub2.y }], all, 32000).lines, ...drain(d, g, 20000, 32250)];
  assert.deepEqual(shown.map((l) => l.id), ['second']);
  assert.ok(site && !site.done);
});

test('built/trained after a resume: live entities count, event counters restart', () => {
  const g = game();
  for (let i = 0; i < 3; i++) _test.spawnUnit(g, 'f_rifle', 0, (12 + i) * TILE, 12 * TILE);
  _test.spawnUnit(g, 'f_rifle', 1, 40 * TILE, 40 * TILE); // another seat's unit does not count
  const d = createDirector({ script: [say('four', { k: 'trained', type: 'f_rifle', n: 4 })], seat: 0, restore: { fired: [] } });
  assert.deepEqual(drain(d, g, 5000), [], 'no event yet: the kit alone does not fire');
  const r = _test.spawnUnit(g, 'f_rifle', 0, 16 * TILE, 12 * TILE);
  assert.deepEqual(d.update(g, [{ k: 'trained', t: 'f_rifle', owner: 0, id: r.id, x: r.x, y: r.y }], all, 6000).lines.map((l) => l.id), ['four'],
    'one event after the resume, four live Riflemen');
});

test('hubDown, structuresLeft, hubHp and defeat', () => {
  const g = game();
  const d = createDirector({
    script: [
      say('down', { k: 'hubDown' }), say('left', { k: 'structuresLeft', n: 1 }), say('hp', { k: 'hubHp', pct: 40 }),
      say('def', { k: 'defeat', seat: 1 }), say('mine', { k: 'hubDown', seat: 0 }),
    ], seat: 0,
  });
  assert.deepEqual(drain(d, g, 5000), [], 'nothing at the start (3 enemy structures, no drop yet)');
  // the Hive Heart dies
  const heart = g.ents.find((e) => e.t === 't_hub');
  _test.kill(g, heart, -1);
  const evs = g.events.splice(0);
  assert.ok(evs.some((e) => e.k === 'death' && e.building));
  let shown = d.update(g, evs, all, 10000).lines;
  shown = shown.concat(drain(d, g, 30000, 10250));
  assert.deepEqual(shown.map((l) => l.id), ['down']);
  // one structure left
  _test.kill(g, g.ents.find((e) => e.t === 't_supply'), -1);
  g.ents = g.ents.filter((e) => !e.dead);
  assert.deepEqual(drain(d, g, 30000, 50000).map((l) => l.id), ['left']);
  // the commander's Yard under 40 %
  const hub = g.ents.find((e) => e.t === 'f_hub');
  hub.hp = 700;
  assert.deepEqual(drain(d, g, 10000, 90000), []);
  hub.hp = 500;
  assert.deepEqual(drain(d, g, 30000, 100000).map((l) => l.id), ['hp']);
  // seat 1 defeated
  g.players[1].alive = false;
  assert.deepEqual(drain(d, g, 30000, 140000).map((l) => l.id), ['def']);
});

test('story lines are never dropped and go before waiting event lines; event queue limits', () => {
  const g = game();
  g.tick = 100 * SEC;
  const script = [];
  for (let i = 0; i < 8; i++) script.push(say(`s${i}`, { k: 'time', sec: 1 }, 'story'));
  const d = createDirector({ script, seat: 0 });
  const shown = drain(d, g, 8 * 10000);
  assert.deepEqual(shown.map((l) => l.id), script.map((e) => e.id), 'all eight story lines, in order');
  // one at a time: the next line only after the last one's time
  const d2 = createDirector({ script: script.slice(0, 2), seat: 0 });
  const first = d2.update(g, [], all, 0).lines;
  assert.equal(first.length, 1);
  assert.deepEqual(d2.update(g, [], all, lineMs(first[0].text) - 1).lines, []);
  assert.equal(d2.update(g, [], all, lineMs(first[0].text)).lines.length, 1);
  // events: at most 3 wait, older than 20 s are dropped, and story goes first
  const d3 = createDirector({ script: [], seat: 0 });
  d3.say(['varga', 'story one'], 0, 'story', 'st1');
  d3.update(g, [], all, 0); // story one is on show
  for (let i = 0; i < 5; i++) d3.say(['penn', `event ${i}`], 100 + i, 'event', `e${i}`);
  d3.say(['varga', 'story two'], 200, 'story', 'st2');
  const next = drain(d3, g, 60000, 300);
  assert.equal(next[0].text, 'story two', 'story first');
  assert.ok(next.length <= 1 + 3, 'at most three events waited');
  assert.ok(!next.some((l) => l.text === 'event 0' || l.text === 'event 1'), 'the oldest events were dropped');
  // a stale event never shows
  const d4 = createDirector({ script: [], seat: 0 });
  d4.say(['varga', 'long story '.repeat(40)], 0, 'story');
  d4.update(g, [], all, 0);
  d4.say(['penn', 'stale'], 1, 'event');
  assert.ok(!drain(d4, g, 60000, EVENT_TTL + 10).some((l) => l.text === 'stale'));
});

test('two event lines of the same trigger kind are 25 s apart; a held-back line is not used up', () => {
  const g = game();
  g.tick = 100 * SEC;
  const d = createDirector({ script: [say('t1', { k: 'time', sec: 1 }, 'event'), say('t2', { k: 'time', sec: 2 }, 'event'), say('s', { k: 'start' }, 'event')], seat: 0 });
  const shown = [];
  for (let t = 0; t <= 60000; t += 250) for (const l of d.update(g, [], all, t).lines) shown.push([l.id, t]);
  const t1 = shown.find((x) => x[0] === 't1'), t2 = shown.find((x) => x[0] === 't2');
  assert.ok(t1 && t2, JSON.stringify(shown));
  assert.ok(t2[1] - t1[1] >= KIND_GAP);
  assert.ok(shown.find((x) => x[0] === 's')[1] < KIND_GAP, 'another kind is not held back');
});

test('a negative battle seed picks a valid bank variant: ((seed >>> 0) + n) % size', () => {
  for (const seed of [-1, -1457525633, -2147483648, 0, 7, 2147483647]) {
    for (let n = 0; n < 5; n++) {
      const k = bankPick(seed, n, 4);
      assert.ok(Number.isInteger(k) && k >= 0 && k < 4, `seed ${seed}: ${k}`);
      assert.equal(k, ((seed >>> 0) + n) % 4);
    }
  }
  const g = game();
  g.tick = 10 * SEC;
  const d = createDirector({ script: [{ id: 'b', when: { k: 'start' }, bank: 'sight.thorn', pri: 'story' }], seat: 0, seed: -1457525633, banks: BANKS });
  const l = d.update(g, [], all, 0).lines[0];
  const bank = BANKS['sight.thorn'];
  assert.equal(l.text, bank[((-1457525633 >>> 0) % bank.length)][1]);
  assert.ok(SPEAKERS[l.speaker]);
});

test('comms setting: story only hides event and tip lines, off hides all; the log keeps them; do commands still go out', () => {
  const g = game();
  g.tick = 10 * SEC;
  const script = [say('s', { k: 'start' }, 'story', { do: [{ t: 'grant', seat: 0, ore: 5 }] }), say('e', { k: 'start' }, 'event'), say('t', { k: 'start' }, 'tip')];
  const run = (comms) => {
    const d = createDirector({ script, seat: 0, comms });
    const out = d.update(g, [], all, 0);
    return { ids: out.lines.map((l) => l.id), log: out.log.map((l) => l.id), cmds: out.cmds };
  };
  const a = run('all');
  assert.deepEqual(a.ids.sort(), ['s', 't'], 'story on the radio, tip in its own slot');
  assert.equal(run('all').log.length, 3);
  assert.deepEqual(run('story').ids, ['s']);
  assert.deepEqual(run('off').ids, []);
  assert.deepEqual(run('off').cmds, [{ t: 'grant', seat: 0, ore: 5 }]);
  assert.equal(run('off').log.length, 3);
});

test('snapshot / restore: lines already fired do not play again after a resume', () => {
  const g = game();
  g.tick = 10 * SEC;
  const script = [say('a', { k: 'start' }), say('b', { k: 'time', sec: 60 })];
  const d = createDirector({ script, seat: 0 });
  drain(d, g, 10000);
  const snap = JSON.parse(JSON.stringify(d.snapshot()));
  const d2 = createDirector({ script, seat: 0, restore: snap });
  assert.deepEqual(drain(d2, g, 10000), []);
  g.tick = 60 * SEC;
  assert.deepEqual(drain(d2, g, 10000).map((l) => l.id), ['b']);
});

test('snapshot / restore: story lines still waiting (or on show) at save time are shown after a resume, not lost', () => {
  const g = game();
  g.tick = 10 * SEC;
  const script = [say('a', { k: 'start' }), say('b', { k: 'start' }), say('e', { k: 'start' }, 'event')];
  const d = createDirector({ script, seat: 0 });
  assert.deepEqual(d.update(g, [], all, 1000).lines.map((l) => l.id), ['a']); // 'b' and 'e' wait
  d.say(['varga', 'tutorial step line'], 1000, 'story', 'step');
  d.say(['varga', 'tutorial tip'], 1000, 'tip', 'tip1');
  const snap = JSON.parse(JSON.stringify(d.snapshot(1500))); // autosave on pause: 'a' is still on screen
  const d2 = createDirector({ script, seat: 0, restore: snap });
  const ids = drain(d2, g, 60000).map((l) => l.id);
  assert.deepEqual(ids, ['a', 'tip1', 'b', 'step'], 'line on show again, then the waiting story lines in order; event lines are not saved');
  // nothing fires twice after the restore
  assert.deepEqual(drain(d2, g, 60000, 60250), []);

  // the line on show is not saved once its time is up, and a snapshot without nowMs keeps it
  const d3 = createDirector({ script: [say('x', { k: 'start' })], seat: 0 });
  d3.update(g, [], all, 0);
  assert.deepEqual(d3.snapshot(60000).pending, []);
  assert.deepEqual(d3.snapshot().pending.map((l) => l.id), ['x']);
});

test('snapshot / restore: an old snapshot without pending lines and junk entries are accepted', () => {
  const g = game();
  g.tick = 10 * SEC;
  const d = createDirector({ script: [say('a', { k: 'start' })], seat: 0, restore: { fired: [['a', 1]], pending: [null, { id: 'q' }, 5] } });
  assert.deepEqual(drain(d, g, 10000), []);
});

test('storyMinMs (touch) holds the slot for the story card; dismiss() frees it at once', () => {
  const g = game();
  g.tick = 5 * SEC;
  const script = [say('open', { k: 'start', sec: 5 }), say('mil1', { k: 'start', sec: 5 }), say('host1', { k: 'start', sec: 5 })];
  // desktop: the next story line follows when the first one's own time (4 s + 45 ms/char) runs out
  const desk = createDirector({ script, seat: 0, seed: 1 });
  const first = desk.update(g, [], all, 0).lines;
  assert.deepEqual(first.map((l) => l.id), ['open']);
  assert.ok(first[0].ms < 12000);
  assert.deepEqual(desk.update(g, [], all, first[0].ms).lines.map((l) => l.id), ['mil1']);
  // touch: the slot stays busy for 12 s, as long as the story card stays on screen
  const d = createDirector({ script, seat: 0, seed: 1, storyMinMs: 12000 });
  assert.deepEqual(d.update(g, [], all, 0).lines.map((l) => l.id), ['open']);
  assert.deepEqual(d.update(g, [], all, first[0].ms).lines, []);
  assert.deepEqual(d.update(g, [], all, 11999).lines, []);
  assert.equal(d.current(11999).radio.id, 'open');
  assert.deepEqual(d.update(g, [], all, 12000).lines.map((l) => l.id), ['mil1']);
  // a tap on the card (dismiss) releases the next line on the next update
  d.dismiss();
  assert.deepEqual(d.update(g, [], all, 12250).lines.map((l) => l.id), ['host1']);
});

test('storyMinMs does not lengthen event lines', () => {
  const g = game();
  g.tick = 5 * SEC;
  const d = createDirector({ script: [say('e', { k: 'start', sec: 5 }, 'event'), say('s', { k: 'start', sec: 5 })], seat: 0, seed: 1, storyMinMs: 12000 });
  const a = d.update(g, [], all, 0).lines;
  assert.deepEqual(a.map((l) => l.id), ['s']);
  assert.deepEqual(d.update(g, [], all, 12000).lines.map((l) => l.id), ['e']);
  assert.deepEqual(d.current(12000 + lineMs('line e')).radio, null);
});

test('setStoryMinMs changes the touch hold from the next line; hold() pauses the line on show (TOUCH.md 7.1)', () => {
  const g = game();
  g.tick = 5 * SEC;
  const script = [say('open', { k: 'start', sec: 5 }), say('mil1', { k: 'start', sec: 5 }), say('host1', { k: 'start', sec: 5 })];
  const d = createDirector({ script, seat: 0, seed: 1 });
  const first = d.update(g, [], all, 0).lines;
  assert.deepEqual(first.map((l) => l.id), ['open']);
  d.setStoryMinMs(12000); // the player picked up a finger: the next line holds 12 s
  const t1 = first[0].ms;
  assert.deepEqual(d.update(g, [], all, t1).lines.map((l) => l.id), ['mil1']);
  assert.deepEqual(d.update(g, [], all, t1 + 11999).lines, []);
  // the lane shows the mode bar for 5 s: the story line is held, its timer does not run
  d.hold(true, t1 + 1000);
  assert.deepEqual(d.update(g, [], all, t1 + 5000).lines, [], 'held');
  assert.equal(d.current(t1 + 5500).radio.id, 'mil1');
  d.hold(false, t1 + 6000);
  assert.deepEqual(d.update(g, [], all, t1 + 12500).lines, [], 'not at its old end');
  assert.deepEqual(d.update(g, [], all, t1 + 16999).lines, [], 'runs 5 s late');
  assert.deepEqual(d.update(g, [], all, t1 + 17000).lines.map((l) => l.id), ['host1']);
  // back to the mouse: lines keep their own time again
  d.setStoryMinMs(0);
  d.dismiss();
  assert.equal(d.current(t1 + 17001).radio, null);
});

test('Chapter 2 kinds: met (an enemy mechanic from the events), goalLeft, goalTime, tagHp and tagLost', () => {
  const g = game();
  const heart = g.ents.find((e) => e.t === 't_hub'), den = g.ents.find((e) => e.t === 't_den');
  const rifle = g.ents.find((e) => e.owner === 0 && e.t === 'f_worker');
  g.goal = { k: 'destroy', team: 0, tids: [heart.id, den.id], gids: [], at: 0 };
  g.tags = { patience: [rifle.id] };
  g.tagMax = { patience: [rifle.hp + (rifle.sh || 0)] };
  const d = createDirector({
    script: [
      say('rot', { k: 'met', tag: 'rotted' }, 'event'),
      say('one', { k: 'goalLeft', n: 1 }),
      say('none', { k: 'goalLeft', n: 0 }),
      say('half', { k: 'tagHp', tag: 'patience', pct: 50 }),
      say('lost', { k: 'tagLost', tag: 'patience' }),
    ], seat: 0, seed: 3,
  });
  assert.deepEqual(drain(d, g, 3000), [], 'nothing yet');
  // a friendly cast or one of another kind is not met; an enemy Rotsap is
  let shown = d.update(g, [{ k: 'cast', ab: 'rotsap', owner: 0 }, { k: 'cast', ab: 'brace', owner: 1 }], all, 4000).lines;
  assert.deepEqual(shown, []);
  shown = [...d.update(g, [{ k: 'cast', ab: 'rotsap', owner: 1 }], all, 5000).lines, ...drain(d, g, 5000, 5250)];
  assert.deepEqual(shown.map((l) => l.id), ['rot']);
  _test.kill(g, den);
  assert.deepEqual(drain(d, g, 12000, 11000).map((l) => l.id), ['one']);
  rifle.hp = Math.floor(rifle.hp / 3);
  assert.deepEqual(drain(d, g, 12000, 24000).map((l) => l.id), ['half']);
  _test.kill(g, rifle);
  _test.kill(g, heart);
  assert.deepEqual(drain(d, g, 30000, 37000).map((l) => l.id).sort(), ['lost', 'none']);
});

test('goalTime: a survive goal\'s time left; no goal, no line (Chapter 1 battles never fire the new kinds)', () => {
  const g = game();
  const d = createDirector({ script: [say('min', { k: 'goalTime', sec: 60 }), say('m', { k: 'met', tag: 'bells' })], seat: 0, seed: 1 });
  g.tick = 1000 * SEC;
  assert.deepEqual(drain(d, g, 3000), [], 'no goal');
  g.goal = { k: 'survive', team: 0, tids: [], gids: [], at: g.tick + 120 * SEC };
  assert.deepEqual(drain(d, g, 3000, 4000), []);
  g.tick += 61 * SEC;
  assert.deepEqual(drain(d, g, 12000, 8000).map((l) => l.id), ['min']);
});

test('met carries across a resumed battle (Chapter 2); a Classic snapshot has no met field', () => {
  const g = game();
  const d = createDirector({ script: [say('rot', { k: 'met', tag: 'rotted' }, 'event')], seat: 0, seed: 2 });
  assert.equal('met' in d.snapshot(1000), false, 'nothing met: the snapshot is Chapter 1\'s shape');
  d.update(g, [{ k: 'cast', ab: 'rotsap', owner: 1 }], all, 2000);
  const snap = d.snapshot(2000);
  assert.deepEqual(snap.met, ['rotted']);
  const r = createDirector({ script: [say('rot', { k: 'met', tag: 'rotted' }, 'event')], seat: 0, seed: 2, restore: JSON.parse(JSON.stringify(snap)) });
  assert.deepEqual([...r.met], ['rotted']);
  assert.deepEqual(drain(r, g, 3000, 9000), [], 'the line fired before the resume does not play again');
});

test('met counts only what the commander could see: the source in vision (not lying low) or where it lands (C3 review)', () => {
  const g = game();
  const T = TILE;
  const d = createDirector({ script: [say('burr', { k: 'met', tag: 'burrs' }, 'event'), say('bell', { k: 'met', tag: 'bells' }, 'event')], seat: 0, seed: 4 });
  // vision: only the left half of the map; an entity with `veil` set counts as hidden (a unit lying low)
  const vis = (x, y, e) => x < 30 * T && (!e || !e.veil);
  const shooter = g.ents.find((e) => e.owner === 1);
  const far = { k: 'shot', fx: 'burr', id: shooter.id, owner: 1, x: 60 * T, y: 10 * T, tx: 62 * T, ty: 10 * T };
  d.update(g, [far], vis, 1000);
  assert.equal(d.met.size, 0, 'a burr fight in the fog meets nothing');
  shooter.veil = 1;
  d.update(g, [{ ...far, x: 10 * T, tx: 40 * T }], vis, 2000);
  assert.equal(d.met.size, 0, 'a shooter lying low, aiming into the fog, meets nothing');
  d.update(g, [{ ...far, x: 60 * T, tx: 12 * T }], vis, 3000);
  assert.deepEqual([...d.met], ['burrs'], 'a burr landing where the commander can see is met');
  delete shooter.veil;
  d.update(g, [{ k: 'shot', fx: 'chime', id: shooter.id, owner: 1, x: 10 * T, y: 10 * T, tx: 50 * T, ty: 10 * T }], vis, 4000);
  assert.deepEqual([...d.met].sort(), ['bells', 'burrs'], 'a bell seen ringing is met');
  // without a vision function (headless), every event counts, as before
  const h = createDirector({ script: [say('burr', { k: 'met', tag: 'burrs' }, 'event')], seat: 0, seed: 4 });
  h.update(g, [far], null, 1000);
  assert.deepEqual([...h.met], ['burrs']);
});
