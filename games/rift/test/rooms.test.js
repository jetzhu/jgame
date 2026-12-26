// RoomHub driven directly: fake connections, a manual clock and seeded random numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RoomHub, TURN_MS, TICKS_PER_TURN, LIMITS, TIMES, VERSION_MSG } from '../src/server/rooms.js';
import { RoomStore, KEEP_MS } from '../src/server/store.js';
import { COLORS, SYSTEM_CMDS } from '../src/sim/data.js';

/** `dir`: keep running games in a RoomStore there (h.restart() then stands for a server restart). */
function makeHub({ dir = null, storeOpts = {} } = {}) {
  let t = 1_000_000;
  let seed = 12345;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  // messages are copied through JSON, as on the wire
  const make = () =>
    new RoomHub({
      send: (c, m) => c.msgs.push(JSON.parse(JSON.stringify(m))),
      now: () => t,
      random,
      store: dir ? new RoomStore(dir, { now: () => t, ...storeOpts }) : null,
    });
  const h = {
    hub: make(),
    now: () => t,
    /** Advance the clock in small steps, ticking like server.js does. */
    advance(ms) {
      const end = t + ms;
      while (t < end) {
        t = Math.min(end, t + 25);
        h.hub.tick();
      }
    },
    /** SIGTERM and a new process after `downMs`: the old connections are gone (they got the restart note). */
    restart(downMs = 2000) {
      h.hub.shutdown();
      t += downMs;
      h.hub = make();
    },
    conn(name, token, sim) {
      const c = { name, msgs: [] };
      c.send = (m) => h.hub.message(c, m);
      c.all = (type) => c.msgs.filter((m) => m.t === type);
      c.last = (type) => c.all(type).at(-1);
      c.clear = () => (c.msgs.length = 0);
      c.room = () => c.last('room')?.room;
      c.drop = () => h.hub.disconnect(c);
      h.hub.connect(c);
      if (name !== undefined) {
        c.send(sim === undefined ? { t: 'hello', name, token } : { t: 'hello', name, token, sim });
        c.token = c.last('welcome').token;
      }
      return c;
    },
  };
  return h;
}

/** Host A creates a room on `map`; B joins. */
function twoPlayers(map = 'duel') {
  const h = makeHub();
  const a = h.conn('Alice');
  a.send({ t: 'create', map, public: true });
  const id = a.room().id;
  const b = h.conn('Bob');
  b.send({ t: 'join', room: id });
  return { h, a, b, id };
}

function started(map = 'duel') {
  const g = twoPlayers(map);
  g.b.send({ t: 'seat', seat: 1, team: 1 });
  g.a.send({ t: 'start' });
  return g;
}

test('hello issues a token; messages before hello are refused; unknown tokens get a fresh one', () => {
  const h = makeHub();
  const x = h.conn();
  x.send({ t: 'create', map: 'duel' });
  assert.equal(x.last('error').code, 'no-hello');
  x.send({ t: 'hello', name: '  A\u0000very-long-name-that-goes-on-and-on  ' });
  const w = x.last('welcome');
  assert.ok(w.token.length >= 16);
  assert.equal(w.room, null);
  const y = h.conn('Y', 'made-up-token');
  assert.notEqual(y.token, 'made-up-token');
  x.send({ t: 'create', map: 'duel' });
  assert.equal(x.room().seats[0].name.length, LIMITS.name);
  assert.equal(x.room().seats[0].name.startsWith('A very'), true);
});

test('create: host in seat 0, seat count from the map, short URL-safe id', () => {
  const h = makeHub();
  const a = h.conn('Alice');
  a.send({ t: 'create', map: 'nowhere' });
  assert.equal(a.last('error').code, 'bad-map');
  a.send({ t: 'create', map: 'crown' }); // campaign-only (Chapter 2), never in a room
  assert.equal(a.last('error').code, 'bad-map');
  a.send({ t: 'create', map: 'winds', public: true, name: 'Fun' });
  const r = a.room();
  assert.match(r.id, /^[A-HJKMNP-Z2-9]{5}$/);
  assert.equal(r.name, 'Fun');
  assert.equal(r.host, 0);
  assert.equal(r.state, 'lobby');
  assert.equal(r.public, true);
  assert.equal(r.seats.length, 4);
  assert.deepEqual(r.seats.map((s) => s.kind), ['human', 'open', 'open', 'open']);
  assert.equal(r.seats[0].you, true);
  assert.equal(r.seats[0].name, 'Alice');
  assert.deepEqual(r.spectators, []);
  assert.equal(new Set(r.seats.map((s) => s.color)).size, 4);
  const b = h.conn('B');
  b.send({ t: 'create', map: 'duel' });
  assert.equal(b.room().seats.length, 2);
  assert.equal(b.room().public, false);
  assert.equal(b.room().name, "B's game");
});

test('join takes the first open seat, then watches; list shows public rooms (lobby and running)', () => {
  const { h, a, b, id } = twoPlayers();
  assert.equal(b.room().seats[1].kind, 'human');
  assert.equal(b.room().seats[1].you, true);
  assert.equal(b.room().seats[0].you, undefined);
  assert.equal(a.room().seats[1].name, 'Bob'); // the host saw the change
  const c = h.conn('Cy');
  c.send({ t: 'join', room: id.toLowerCase() });
  assert.deepEqual(c.room().spectators, ['Cy']);
  assert.ok(!c.room().seats.some((s) => s.you));
  c.send({ t: 'join', room: 'ZZZZZ' });
  assert.equal(c.last('error').code, 'no-room');

  const p = h.conn('Priv');
  p.send({ t: 'create', map: 'duel', public: false });
  const l = h.conn('Looker');
  l.send({ t: 'list' });
  const rooms = l.last('rooms').rooms;
  assert.equal(rooms.length, 1);
  assert.deepEqual(rooms[0], { id, name: "Alice's game", map: 'duel', tech: 'classic', auto: 'basic', state: 'lobby', seats: 2, humans: 2, open: 0, watchers: 1, people: 3, limit: 3, minutes: 0 });
  b.send({ t: 'seat', seat: 1, team: 1 });
  a.send({ t: 'start' });
  h.advance(3 * 60_000 + 500);
  l.send({ t: 'list' });
  assert.deepEqual(l.last('rooms').rooms, [{ id, name: "Alice's game", map: 'duel', tech: 'classic', auto: 'basic', state: 'running', seats: 2, humans: 2, open: 0, watchers: 1, people: 3, limit: 3, minutes: 3 }]);
  // a game already over on a player's screen is not listed, even while it waits for a claim; finished ones neither
  a.send({ t: 'over' });
  l.send({ t: 'list' });
  assert.deepEqual(l.last('rooms').rooms, []);
  b.send({ t: 'over' });
  l.send({ t: 'list' });
  assert.deepEqual(l.last('rooms').rooms, []);
});

test('seat: validation and permissions', () => {
  const { h, a, b } = twoPlayers('winds');
  const err = (c) => c.last('error')?.code;
  // players edit their own faction, team and colour
  b.send({ t: 'seat', seat: 1, faction: 'thorn', team: 3, color: COLORS[5] });
  let s = a.room().seats[1];
  assert.deepEqual([s.faction, s.team, s.color], ['thorn', 3, COLORS[5]]);
  // ...but not other seats, kinds or levels
  b.send({ t: 'seat', seat: 0, faction: 'lumen' });
  assert.equal(err(b), 'not-allowed');
  b.send({ t: 'seat', seat: 2, kind: 'ai' });
  assert.equal(err(b), 'not-allowed');
  b.send({ t: 'seat', seat: 1, kind: 'closed' });
  assert.equal(err(b), 'not-allowed');
  // bad values are refused as a whole
  for (const [m, code] of [
    [{ seat: 1, faction: 'zerg' }, 'bad-faction'],
    [{ seat: 1, team: 8 }, 'bad-team'],
    [{ seat: 1, team: -1 }, 'bad-team'],
    [{ seat: 1, team: 1.5 }, 'bad-team'],
    [{ seat: 1, team: '1' }, 'bad-team'],
    [{ seat: 1, color: '#123456' }, 'bad-color'],
    [{ seat: 1, color: COLORS[0] }, 'color-taken'],
    [{ seat: 1, faction: 'lumen', team: 99 }, 'bad-team'],
    [{ seat: 9, team: 1 }, 'bad-seat'],
    [{ seat: '1', team: 1 }, 'bad-seat'],
  ]) {
    b.clear();
    b.send({ t: 'seat', ...m });
    assert.equal(err(b), code, JSON.stringify(m));
  }
  s = a.room().seats[1];
  assert.deepEqual([s.faction, s.team], ['thorn', 3]);
  // the host: computer seats with a level, closed seats, and moving a player out
  a.send({ t: 'seat', seat: 2, kind: 'ai', ai: 'hard', faction: 'lumen' });
  s = a.room().seats[2];
  assert.deepEqual([s.kind, s.ai, s.faction], ['ai', 'hard', 'lumen']);
  a.send({ t: 'seat', seat: 2, ai: 'easy' });
  assert.equal(a.room().seats[2].ai, 'easy');
  a.send({ t: 'seat', seat: 3, ai: 'easy' });
  assert.equal(err(a), 'bad-ai'); // not a computer seat
  a.send({ t: 'seat', seat: 2, kind: 'ai', ai: 'godlike' });
  assert.equal(err(a), 'bad-ai');
  a.send({ t: 'seat', seat: 3, kind: 'human' });
  assert.equal(err(a), 'bad-kind');
  a.send({ t: 'seat', seat: 0, kind: 'ai' });
  assert.equal(err(a), 'not-allowed');
  a.send({ t: 'seat', seat: 3, kind: 'closed' });
  assert.equal(a.room().seats[3].kind, 'closed');
  a.send({ t: 'seat', seat: 1, team: 2 }); // the host may set anyone's team
  assert.equal(a.room().seats[1].team, 2);
  a.send({ t: 'seat', seat: 1, kind: 'open' });
  assert.equal(a.room().seats[1].kind, 'open');
  assert.deepEqual(b.room().spectators, ['Bob']);
  assert.ok(!b.room().seats.some((x) => x.you));
  // colours stay distinct among filled seats
  const c = h.conn('C');
  c.send({ t: 'create', map: 'duel' });
  const filled = a.room().seats.filter((x) => x.kind === 'human' || x.kind === 'ai').map((x) => x.color);
  assert.equal(new Set(filled).size, filled.length);
});

test('map change resizes the seats and keeps the players', () => {
  const { h, a, b, id } = twoPlayers('duel');
  const err = (c) => c.last('error')?.code;
  b.send({ t: 'map', map: 'winds' });
  assert.equal(err(b), 'not-allowed');
  a.send({ t: 'map', map: 'mars' });
  assert.equal(err(a), 'bad-map');
  a.send({ t: 'map', map: 'crown' });
  assert.equal(err(a), 'bad-map');
  a.send({ t: 'map', map: 'winds' });
  assert.equal(a.room().map, 'winds');
  assert.equal(a.room().seats.length, 4);
  const c = h.conn('C');
  c.send({ t: 'join', room: id });
  const d = h.conn('D');
  d.send({ t: 'join', room: id });
  assert.equal(d.room().seats[3].you, true);
  // four people do not fit a 2-player map (2 + 1 people): refused
  a.send({ t: 'map', map: 'crossing' });
  assert.equal(err(a), 'too-many-watchers');
  assert.equal(a.room().map, 'winds');
  d.send({ t: 'leave' });
  // shrinking: the host frees seat 1 (Bob watches), C (seat 2) moves there
  a.send({ t: 'seat', seat: 1, kind: 'open' });
  a.send({ t: 'map', map: 'crossing' });
  const r = a.room();
  assert.equal(r.map, 'crossing');
  assert.equal(r.seats.length, 2);
  assert.deepEqual(r.seats.map((s) => s.name), ['Alice', 'C']);
  assert.equal(c.room().seats[1].you, true);
  assert.deepEqual(r.spectators, ['Bob']);
  assert.equal(r.limit, 3);
});

test('tech setting: Classic by default; host only, lobby only, classic or deep; listed, and in the setup only for Deep Tier', () => {
  const { h, a, b, id } = twoPlayers('duel');
  const err = (c) => c.last('error')?.code;
  assert.equal(a.room().tech, 'classic');
  b.send({ t: 'tech', tech: 'deep' });
  assert.equal(err(b), 'not-allowed');
  for (const bad of ['Deep', 'tier3', 3, null, undefined, { tech: 'deep' }]) {
    a.send({ t: 'tech', tech: bad });
    assert.equal(err(a), 'bad-tech', String(bad));
  }
  assert.equal(a.room().tech, 'classic');
  a.send({ t: 'tech', tech: 'deep' });
  assert.equal(a.room().tech, 'deep');
  assert.equal(b.room().tech, 'deep', 'every member hears it');
  const w = h.conn('Walt');
  w.send({ t: 'list' });
  assert.equal(w.last('rooms').rooms.find((x) => x.id === id).tech, 'deep');
  // a Classic game's setup has no tech field at all (absent = Classic): exactly the setup from before the setting
  a.send({ t: 'tech', tech: 'classic' });
  b.send({ t: 'seat', seat: 1, team: 1 });
  const c = started('duel');
  assert.equal('tech' in c.a.last('start').setup, false);
  a.send({ t: 'tech', tech: 'deep' });
  a.send({ t: 'start' });
  assert.equal(a.last('start').setup.tech, 'deep');
  assert.deepEqual(a.last('start').setup, b.last('start').setup);
  a.send({ t: 'tech', tech: 'classic' });
  assert.equal(err(a), 'not-lobby');
  assert.equal(a.room().tech, 'deep');
  w.send({ t: 'tech', tech: 'deep' });
  assert.equal(err(w), 'no-room');
});

test('Autonomy setting (docs/AUTOMATION.md 7.3): Basic with two humans, Full against computers only; host only, lobby only; listed and in the setup', () => {
  const { h, a, b, id } = twoPlayers('duel');
  const err = (c) => c.last('error')?.code;
  assert.equal(a.room().auto, 'basic', 'another human: Basic');
  // alone with a computer: Full
  const s = makeHub();
  const solo = s.conn('Sol');
  solo.send({ t: 'create', map: 'duel' });
  solo.send({ t: 'seat', seat: 1, kind: 'ai', ai: 'normal' });
  assert.equal(solo.room().auto, 'full');
  // the room list shows what a joiner gets: Basic (a second human), not the Full of the host alone
  const pub = s.conn('Pub');
  pub.send({ t: 'create', map: 'duel', public: true });
  const look = s.conn('Look');
  look.send({ t: 'list' });
  assert.equal(pub.room().auto, 'full');
  assert.equal(look.last('rooms').rooms.find((x) => x.id === pub.room().id).auto, 'basic');
  solo.send({ t: 'seat', seat: 1, team: 1 });
  solo.send({ t: 'start' });
  assert.equal(solo.last('start').setup.auto, 'full');
  b.send({ t: 'autonomy', auto: 'off' });
  assert.equal(err(b), 'not-allowed');
  for (const bad of ['Basic', 'upkeep', 2, null, undefined, { auto: 'off' }]) {
    a.send({ t: 'autonomy', auto: bad });
    assert.equal(err(a), 'bad-auto', String(bad));
  }
  a.send({ t: 'autonomy', auto: 'off' });
  assert.equal(a.room().auto, 'off');
  assert.equal(b.room().auto, 'off', 'every member hears it');
  const w = h.conn('Walt');
  w.send({ t: 'list' });
  assert.equal(w.last('rooms').rooms.find((x) => x.id === id).auto, 'off');
  b.send({ t: 'seat', seat: 1, team: 1 });
  a.send({ t: 'start' });
  assert.equal(a.last('start').setup.auto, 'off');
  a.send({ t: 'autonomy', auto: 'full' });
  assert.equal(err(a), 'not-lobby');
  assert.equal(a.room().auto, 'off');
});

test('cmd: auto, fund and pref are relayed as the Autonomy setting allows (Off: no level, funds or Take; Basic: Upkeep; Limited: Defend, not Full or Surplus; Full: all)', () => {
  const run = (auto, cmds) => {
    const g = twoPlayers('duel');
    if (auto) g.a.send({ t: 'autonomy', auto });
    g.b.send({ t: 'seat', seat: 1, team: 1 });
    g.a.send({ t: 'start' });
    for (const c of cmds) g.a.send({ t: 'cmd', c });
    g.h.advance(TURN_MS);
    return { turn: g.a.last('turn').c.map(([, c]) => c), errors: g.a.all('error').map((e) => e.code) };
  };
  for (const t of ['auto', 'fund', 'pref']) assert.ok(!SYSTEM_CMDS.includes(t));
  const all = [{ t: 'auto', ids: [1], lv: 1 }, { t: 'auto', ids: [1], lv: 2 }, { t: 'auto', ids: [1], lv: 0 }, { t: 'auto', ids: [1], take: 1 }, { t: 'fund', ids: [1], ore: 100, flux: 50 }, { t: 'pref', k: 'work', on: true }];
  const off = run('off', all);
  assert.deepEqual(off.turn, [{ t: 'auto', ids: [1], lv: 0 }, { t: 'pref', k: 'work', on: true }]);
  assert.deepEqual(off.errors, ['not-allowed', 'not-allowed', 'not-allowed', 'not-allowed']);
  const basic = run(null, all); // two humans: Basic
  assert.deepEqual(basic.turn, all.filter((c) => c.lv !== 2));
  assert.deepEqual(basic.errors, ['not-allowed']);
  // Limited: Defend too; a Full level (3) and the Surplus switch are refused
  const full = [{ t: 'auto', ids: [1], lv: 3 }, { t: 'auto', ids: [1], surplus: 2 }];
  const lim = run('limited', [...all, ...full]);
  assert.deepEqual(lim.turn, all);
  assert.deepEqual(lim.errors, ['not-allowed', 'not-allowed']);
  // Full (phase A4): everything, Full and the Surplus switch included
  assert.deepEqual(run('full', [...all, ...full]).turn, [...all, ...full]);
  assert.deepEqual(run('full', [...all, ...full]).errors, []);
});

test('start: host only, at least 2 sides and 2 teams', () => {
  const h = makeHub();
  const a = h.conn('Alice');
  a.send({ t: 'create', map: 'duel' });
  a.send({ t: 'start' });
  assert.equal(a.last('error').code, 'too-few');
  a.send({ t: 'seat', seat: 1, kind: 'ai', team: 0 });
  a.send({ t: 'start' });
  assert.equal(a.last('error').code, 'one-team');
  const b = h.conn('B');
  b.send({ t: 'join', room: a.room().id });
  b.send({ t: 'start' });
  assert.deepEqual(b.room().spectators, ['B']); // no open seat left
  assert.equal(b.last('error').code, 'not-allowed');
});

test('start: only the host may start, then everyone gets the setup', () => {
  const { a, b } = twoPlayers();
  b.send({ t: 'seat', seat: 1, team: 1 });
  b.send({ t: 'start' });
  assert.equal(b.last('error').code, 'not-allowed');
  a.send({ t: 'start' });
  const sa = a.last('start');
  const sb = b.last('start');
  assert.deepEqual(sa.setup, sb.setup);
  assert.equal(sa.seat, 0);
  assert.equal(sb.seat, 1);
  assert.equal(sa.turnMs, TURN_MS);
  assert.equal(sa.ticksPerTurn, TICKS_PER_TURN);
  assert.equal(a.room().state, 'running');
  a.send({ t: 'start' });
  assert.equal(a.last('error').code, 'not-lobby');
  b.send({ t: 'seat', seat: 1, team: 0 });
  assert.equal(b.last('error').code, 'not-lobby');
});

test('setup drops open and closed seats and maps lobby seats to simulation seats', () => {
  const { h, a, b, id } = twoPlayers('winds');
  a.send({ t: 'seat', seat: 1, kind: 'closed' }); // B now watches
  a.send({ t: 'seat', seat: 2, kind: 'ai', ai: 'hard', faction: 'lumen', team: 1 });
  b.send({ t: 'leave' });
  const c = h.conn('Cat');
  c.send({ t: 'join', room: id }); // first open seat: 3
  assert.equal(c.room().seats[3].you, true);
  c.send({ t: 'seat', seat: 3, faction: 'thorn', team: 2 });
  a.send({ t: 'start' });
  const st = c.last('start');
  assert.equal(st.seat, 2);
  assert.equal(a.last('start').seat, 0);
  assert.equal(st.setup.map, 'winds');
  assert.ok(Number.isInteger(st.setup.seed) && st.setup.seed >= 0 && st.setup.seed < 2 ** 31);
  assert.deepEqual(
    st.setup.players.map((p) => [p.name, p.faction, p.team, p.ai]),
    [
      ['Alice', 'forge', 0, null],
      ['Computer 3 (Hard)', 'lumen', 1, 'hard'],
      ['Cat', 'thorn', 2, null],
    ],
  );
  assert.equal(new Set(st.setup.players.map((p) => p.color)).size, 3);
  assert.equal(b.all('start').length, 0); // B left before the start
});

test('turns: every TURN_MS, numbered from 0, commands stamped with the sender seat', () => {
  const { h, a, b } = started();
  a.send({ t: 'cmd', c: { t: 'move', ids: [1], x: 10, y: 20 } });
  // B tries to pass for seat 0: the stamp is still B's own seat
  b.send({ t: 'cmd', c: { t: 'move', ids: [2], x: 1, y: 1, seat: 0 }, seat: 0 });
  assert.equal(a.all('turn').length, 0);
  h.advance(TURN_MS);
  const ta = a.all('turn');
  assert.equal(ta.length, 1);
  assert.deepEqual(ta[0], {
    t: 'turn',
    n: 0,
    c: [
      [0, { t: 'move', ids: [1], x: 10, y: 20 }],
      [1, { t: 'move', ids: [2], x: 1, y: 1, seat: 0 }],
    ],
  });
  assert.deepEqual(b.all('turn'), ta);
  h.advance(TURN_MS * 10);
  const ns = a.all('turn').map((t) => t.n);
  assert.deepEqual(ns, [...Array(11).keys()]);
  assert.ok(a.all('turn').slice(1).every((t) => t.c.length === 0));
});

test('cmd: refused outside a running game, from spectators, and when malformed or too big', () => {
  const { h, a, b, id } = twoPlayers();
  a.send({ t: 'cmd', c: { t: 'stop', ids: [1] } });
  assert.equal(a.last('error').code, 'not-running');
  b.send({ t: 'seat', seat: 1, team: 1 });
  a.send({ t: 'start' });
  const s = h.conn('Spec');
  s.send({ t: 'join', room: id });
  s.send({ t: 'cmd', c: { t: 'stop', ids: [1] } });
  assert.equal(s.last('error').code, 'not-player');
  for (const c of [null, 5, 'x', [1], {}, { t: 7 }, { t: 'ai', seat: 0, level: 'hard' }, { t: 'x'.repeat(40) }, { t: 'move', pad: 'x'.repeat(3000) }]) {
    a.clear();
    a.send({ t: 'cmd', c });
    assert.equal(a.last('error').code, 'bad-cmd', JSON.stringify(c)?.slice(0, 40));
  }
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, []);
  assert.deepEqual(s.last('turn'), a.last('turn'));
});

test('cmd: every system command type (SYSTEM_CMDS) from a client is dropped', () => {
  const { h, a } = started();
  assert.deepEqual(SYSTEM_CMDS, ['ai', 'human', 'spawn', 'grant']);
  const cmds = { ai: { t: 'ai', seat: 1, level: 'hard' }, human: { t: 'human', seat: 1 }, spawn: { t: 'spawn', seat: 0, type: 'f_rifle', n: 5, tx: 10, ty: 10 }, grant: { t: 'grant', seat: 0, ore: 5000 } };
  for (const t of SYSTEM_CMDS) {
    a.clear();
    a.send({ t: 'cmd', c: cmds[t] || { t } });
    assert.equal(a.last('error').code, 'bad-cmd', t);
  }
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, []);
});

test('cmd: salvage is an ordinary player command, relayed in the turn with the sender seat', () => {
  const { h, a, b } = started();
  assert.ok(!SYSTEM_CMDS.includes('salvage'));
  a.send({ t: 'cmd', c: { t: 'salvage', id: 42 } });
  b.send({ t: 'cmd', c: { t: 'salvage', id: 43 } });
  assert.equal(a.last('error'), undefined);
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, [[0, { t: 'salvage', id: 42 }], [1, { t: 'salvage', id: 43 }]]);
});

test('cmd: patrol and guard (docs/AUTOMATION.md 8.1) are ordinary player commands, relayed in the turn with the sender seat', () => {
  const { h, a, b } = started();
  for (const t of ['patrol', 'guard']) assert.ok(!SYSTEM_CMDS.includes(t));
  a.send({ t: 'cmd', c: { t: 'patrol', ids: [5, 6], x: 900, y: 1400, q: true } });
  a.send({ t: 'cmd', c: { t: 'patrol', ids: [5, 6], x: 1900, y: 1400, add: 1 } });
  b.send({ t: 'cmd', c: { t: 'guard', ids: [11], target: 12, q: false } });
  assert.equal(a.last('error'), undefined);
  assert.equal(b.last('error'), undefined);
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, [[0, { t: 'patrol', ids: [5, 6], x: 900, y: 1400, q: true }], [0, { t: 'patrol', ids: [5, 6], x: 1900, y: 1400, add: 1 }], [1, { t: 'guard', ids: [11], target: 12, q: false }]]);
});

test('cmd: pulse (Rift Pulse) is an ordinary player command, relayed in the turn with the sender seat', () => {
  const { h, a, b } = started();
  assert.ok(!SYSTEM_CMDS.includes('pulse'));
  a.send({ t: 'cmd', c: { t: 'pulse', id: 7 } });
  b.send({ t: 'cmd', c: { t: 'pulse', id: 9 } });
  assert.equal(a.last('error'), undefined);
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, [[0, { t: 'pulse', id: 7 }], [1, { t: 'pulse', id: 9 }]]);
});

test('cmd: cast (Deep Tier M4) is an ordinary player command, relayed in the turn with the sender seat', () => {
  const { h, a, b } = started();
  assert.ok(!SYSTEM_CMDS.includes('cast'));
  a.send({ t: 'cmd', c: { t: 'cast', ids: [5, 6], ab: 'brace', x: 900, y: 1400 } });
  b.send({ t: 'cmd', c: { t: 'cast', ids: [11], ab: 'shatter', x: 1900, y: 1400, q: true } });
  assert.equal(a.last('error'), undefined);
  assert.equal(b.last('error'), undefined);
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, [[0, { t: 'cast', ids: [5, 6], ab: 'brace', x: 900, y: 1400 }], [1, { t: 'cast', ids: [11], ab: 'shatter', x: 1900, y: 1400, q: true }]]);
});

test('cmd: the form switch (Deep Tier M5, cast with ab mode and no point) is relayed like any cast', () => {
  const { h, a, b } = started();
  a.send({ t: 'cmd', c: { t: 'cast', ab: 'mode', ids: [5, 6], dir: 1 } });
  b.send({ t: 'cmd', c: { t: 'cast', ab: 'mode', ids: [11], dir: -1, q: true } });
  assert.equal(a.last('error'), undefined);
  assert.equal(b.last('error'), undefined);
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, [[0, { t: 'cast', ab: 'mode', ids: [5, 6], dir: 1 }], [1, { t: 'cast', ab: 'mode', ids: [11], dir: -1, q: true }]]);
});

test('cmd: a pinnacle self power (Deep Tier M7: Shed Thorns, Flare; cast with no point) is relayed like any cast', () => {
  const { h, a, b } = started();
  a.send({ t: 'cmd', c: { t: 'cast', ab: 'shed', ids: [5] } });
  b.send({ t: 'cmd', c: { t: 'cast', ab: 'flare', ids: [11], q: true } });
  assert.equal(a.last('error'), undefined);
  assert.equal(b.last('error'), undefined);
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, [[0, { t: 'cast', ab: 'shed', ids: [5] }], [1, { t: 'cast', ab: 'flare', ids: [11], q: true }]]);
});

test('cmd rate limit: about 30 per second per connection', () => {
  const { h, a } = started();
  for (let i = 0; i < 40; i++) a.send({ t: 'cmd', c: { t: 'stop', ids: [i] } });
  assert.equal(a.all('error').filter((e) => e.code === 'rate').length, 1);
  h.advance(TURN_MS);
  assert.equal(a.last('turn').c.length, LIMITS.cmdPerSec);
  h.advance(1000);
  for (let i = 0; i < 10; i++) a.send({ t: 'cmd', c: { t: 'stop', ids: [i] } });
  h.advance(TURN_MS);
  assert.equal(a.last('turn').c.length, 10);
});

test('rejoin within 60 s: the seat waits, the room hears "lost connection" and "is back", history follows', () => {
  const { h, a, b, id } = started();
  b.send({ t: 'cmd', c: { t: 'stop', ids: [5] } });
  h.advance(TURN_MS * 3);
  a.send({ t: 'cmd', c: { t: 'hold', ids: [1] } });
  h.advance(TURN_MS);
  b.drop();
  assert.equal(a.room().seats[1].connected, false);
  assert.deepEqual(a.last('note'), { t: 'note', k: 'drop', name: 'Bob', seat: 1 });
  h.advance(TIMES.caretaker - 1000);
  assert.equal(a.room().seats[1].kind, 'human', 'nothing changes during the first 60 s');
  const b2 = h.conn('Bob', b.token);
  assert.deepEqual(a.last('note'), { t: 'note', k: 'back', name: 'Bob', seat: 1 });
  assert.equal(b2.token, b.token);
  assert.equal(b2.last('welcome').room, id);
  assert.equal(b2.room().state, 'running');
  assert.equal(b2.room().seats[1].you, true);
  assert.equal(a.room().seats[1].connected, true);
  const hist = b2.last('history');
  assert.equal(hist.seat, 1);
  assert.deepEqual(hist.setup, a.last('start').setup);
  assert.equal(hist.n, a.last('turn').n + 1);
  assert.deepEqual(hist.turns, [
    [0, [[1, { t: 'stop', ids: [5] }]]],
    [3, [[0, { t: 'hold', ids: [1] }]]],
  ]);
  // live turns continue right after the history, and B can give orders again
  b2.send({ t: 'cmd', c: { t: 'stop', ids: [6] } });
  h.advance(TURN_MS);
  const t = b2.last('turn');
  assert.equal(t.n, hist.n);
  assert.deepEqual(t.c, [[1, { t: 'stop', ids: [6] }]]);
  // the seat was never handed to the computer
  h.advance(120_000);
  assert.equal(a.room().seats[1].kind, 'human');
  assert.ok(!a.all('turn').some((x) => x.c.some(([s]) => s === -1)), 'no system command');
});

test('a second page with the same token replaces the first', () => {
  const { h, b } = started();
  const b2 = h.conn('Bob', b.token);
  assert.equal(b.last('error').code, 'replaced');
  b.clear();
  h.advance(TURN_MS);
  assert.equal(b.all('turn').length, 0);
  assert.equal(b2.all('turn').length, 1);
  b.drop(); // the old page closing does not drop the seat
  assert.equal(b2.room().seats[1].connected, true);
});

test('leave in a running game: a computer player takes over at once, for good (no claim)', () => {
  const { h, a, b, id } = started();
  b.send({ t: 'leave' });
  assert.equal(a.room().seats[1].kind, 'ai');
  assert.equal(a.room().seats[1].ai, 'normal');
  assert.equal(a.room().seats[1].claimed, undefined);
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, [[-1, { t: 'ai', seat: 1, level: 'normal' }]]);
  assert.equal(b.all('turn').length, 0);
  b.send({ t: 'cmd', c: { t: 'stop', ids: [1] } });
  assert.equal(b.last('error').code, 'not-running');
  // the same token on a new page does not get the seat back: it can only watch
  b.drop();
  const b2 = h.conn('Bob', b.token);
  assert.equal(b2.last('welcome').room, null);
  b2.send({ t: 'join', room: id });
  assert.equal(b2.last('history').seat, -1);
  assert.equal(a.room().seats[1].kind, 'ai');
  h.advance(TURN_MS * 3);
  assert.ok(!a.all('turn').some((x) => x.c.some(([, c]) => c.t === 'human')));
});

/** started(), B drops, the caretaker delay passes: a computer covers seat 1 for B. Returns the turn index before. */
function covered() {
  const g = started();
  g.b.drop();
  const before = g.a.all('turn').length;
  g.h.advance(TIMES.caretaker + TURN_MS);
  return { ...g, before };
}

test('after 60 s a computer covers the dropped seat; the owner token reclaims it and the computer lets go', () => {
  const { h, a, b, id, before } = covered();
  let s = a.room().seats[1];
  assert.deepEqual([s.kind, s.ai, s.name, s.claimed, s.connected], ['ai', 'normal', 'Bob', true, false]);
  assert.deepEqual(a.all('turn').slice(before).flatMap((t) => t.c), [[-1, { t: 'ai', seat: 1, level: 'normal', hold: true }]]);
  assert.equal(h.hub.ids.has(b.token), false, 'the identity is gone while the seat waits');
  h.advance(10 * 60_000); // much later, still running
  assert.equal(a.room().state, 'running');
  const t0 = a.all('turn').length;
  const b2 = h.conn('Bob', b.token);
  assert.equal(b2.token, b.token);
  assert.equal(b2.last('welcome').room, id);
  s = a.room().seats[1];
  assert.deepEqual([s.kind, s.ai, s.connected, s.claimed], ['human', null, true, undefined]);
  assert.equal(b2.room().seats[1].you, true);
  assert.deepEqual(a.last('note'), { t: 'note', k: 'back', name: 'Bob', seat: 1 });
  const hist = b2.last('history');
  assert.equal(hist.seat, 1);
  b2.send({ t: 'cmd', c: { t: 'stop', ids: [9] } });
  h.advance(TURN_MS);
  assert.deepEqual(a.all('turn').slice(t0).flatMap((t) => t.c), [[-1, { t: 'human', seat: 1 }], [1, { t: 'stop', ids: [9] }]]);
  assert.equal(b2.last('turn').n, hist.n, 'the release is in the first live turn after the history');
  // it can drop and be covered again
  b2.drop();
  h.advance(TIMES.caretaker + TURN_MS);
  assert.equal(a.room().seats[1].claimed, true);
});

test('reclaim from a new page after the identity was deleted (the client then also sends join)', () => {
  const { h, a, b, id } = covered();
  const n = h.conn('Robert, new tab', b.token);
  n.send({ t: 'join', room: id });
  assert.equal(n.token, b.token);
  assert.equal(n.last('history').seat, 1);
  assert.equal(n.room().seats[1].you, true);
  assert.deepEqual(n.room().spectators, []);
  assert.equal(a.room().seats[1].name, 'Bob', 'the seat keeps the name the game started with');
  // a second page with the same token: the newer page wins
  const n2 = h.conn('Bob', b.token);
  assert.equal(n.last('error').code, 'replaced');
  assert.equal(n2.room().seats[1].you, true);
  h.advance(TURN_MS * 2);
  assert.equal(a.all('turn').flatMap((t) => t.c).filter(([, c]) => c.t === 'human').length, 1, 'released once');
  // leaving after the reclaim is permanent
  n2.send({ t: 'leave' });
  assert.equal(a.room().seats[1].claimed, undefined);
  n2.drop();
  const n3 = h.conn('Bob', b.token);
  assert.equal(n3.last('welcome').room, null);
});

test('a client cannot release a computer: {t:"human"} is a system command', () => {
  const { h, a } = covered();
  a.send({ t: 'cmd', c: { t: 'human', seat: 1 } });
  assert.equal(a.last('error').code, 'bad-cmd');
  h.advance(TURN_MS);
  assert.ok(!a.all('turn').some((x) => x.c.some(([, c]) => c.t === 'human')));
  assert.equal(a.room().seats[1].kind, 'ai');
});

test('one player cannot end the game while a seat waits for its owner: the owner comes back and reports too', () => {
  const { h, a, b, id } = covered();
  a.send({ t: 'over' }); // a crafted (or real) report from the only connected player
  h.advance(TURN_MS * 3);
  assert.equal(a.room().state, 'running');
  assert.equal(a.room().seats[1].claimed, true);
  const b2 = h.conn('Bob', b.token);
  assert.equal(b2.last('history').seat, 1);
  assert.equal(a.room().state, 'running', 'A reported, but B has not yet');
  b2.send({ t: 'over' });
  assert.equal(a.room().state, 'finished');
  // a finished room behaves as before: the results stay readable, the same token gets them again
  b2.drop();
  const b3 = h.conn('Bob', b.token);
  assert.equal(b3.last('welcome').room, id);
  assert.equal(b3.room().state, 'finished');
});

test('a waiting seat ends with its room: everyone else leaves, the room expires, the claim is gone', () => {
  const { h, a, b } = covered();
  a.send({ t: 'over' });
  a.send({ t: 'leave' });
  h.advance(TIMES.empty + 100);
  assert.equal(h.hub.rooms.size, 0);
  const b2 = h.conn('Bob', b.token);
  assert.equal(b2.last('welcome').room, null);
});

test('a player who reported over and then dropped counts once back (same tab, no second report)', () => {
  const { h, a, b } = started();
  b.send({ t: 'over' });
  b.drop();
  a.send({ t: 'over' });
  assert.equal(a.room().state, 'running', 'B may still come back');
  h.advance(TIMES.caretaker + TURN_MS); // covered meanwhile
  assert.equal(a.room().seats[1].claimed, true);
  h.conn('Bob', b.token);
  assert.equal(a.room().state, 'finished');
});

test('spectators of a running game get the history and the live turns', () => {
  const { h, a, id } = started();
  a.send({ t: 'cmd', c: { t: 'stop', ids: [1] } });
  h.advance(TURN_MS * 5);
  const s = h.conn('Spec');
  s.send({ t: 'join', room: id });
  const hist = s.last('history');
  assert.equal(hist.seat, -1);
  assert.equal(hist.n, 5);
  assert.deepEqual(hist.turns, [[0, [[0, { t: 'stop', ids: [1] }]]]]);
  assert.deepEqual(s.room().spectators, ['Spec']);
  h.advance(TURN_MS);
  assert.equal(s.last('turn').n, 5);
  s.send({ t: 'leave' });
  assert.deepEqual(a.room().spectators, []);
});

test('desync: different hashes for the same turn are reported once', () => {
  const { h, a, b, id } = started();
  const s = h.conn('Spec');
  s.send({ t: 'join', room: id });
  h.advance(TURN_MS * 60);
  a.send({ t: 'hash', n: 49, h: 1234 });
  b.send({ t: 'hash', n: 49, h: 1234 });
  s.send({ t: 'hash', n: 49, h: 999 }); // spectators are not compared
  a.send({ t: 'hash', n: 5000, h: 1 }); // a turn that has not happened
  b.send({ t: 'hash', n: 'x', h: 1 });
  assert.equal(a.all('desync').length, 0);
  h.advance(TURN_MS * 50);
  a.send({ t: 'hash', n: 99, h: 1 });
  b.send({ t: 'hash', n: 99, h: 2 });
  assert.deepEqual(a.last('desync'), { t: 'desync', n: 99 });
  assert.deepEqual(b.last('desync'), { t: 'desync', n: 99 });
  assert.deepEqual(s.last('desync'), { t: 'desync', n: 99 });
  a.send({ t: 'hash', n: 100, h: 1 });
  b.send({ t: 'hash', n: 100, h: 2 });
  assert.equal(a.all('desync').length, 1);
});

test('chat in a running game: watchers talk to watchers only, players reach everyone', () => {
  const { h, a, b, id } = started('winds');
  const s = h.conn('Spec');
  s.send({ t: 'join', room: id });
  const t = h.conn('Tess');
  t.send({ t: 'join', room: id });
  s.send({ t: 'chat', text: 'they are coming from the left' });
  assert.deepEqual(t.last('chat'), { t: 'chat', name: 'Spec', seat: -1, text: 'they are coming from the left' });
  assert.equal(s.all('chat').length, 1);
  assert.equal(a.all('chat').length, 0);
  assert.equal(b.all('chat').length, 0);
  b.send({ t: 'chat', text: 'gg' });
  for (const c of [a, b, s, t]) assert.deepEqual(c.last('chat'), { t: 'chat', name: 'Bob', seat: 1, text: 'gg' });
  // after the game, everyone hears everyone again
  a.send({ t: 'over' });
  b.send({ t: 'over' });
  s.send({ t: 'chat', text: 'well played' });
  assert.equal(a.last('chat').text, 'well played');
});

test('public toggle: host only, lobby only, true or false; the list follows', () => {
  const { h, a, b } = twoPlayers();
  const l = h.conn('Looker');
  const listed = () => { l.send({ t: 'list' }); return l.last('rooms').rooms.length; };
  assert.equal(listed(), 1);
  b.send({ t: 'public', public: false });
  assert.equal(b.last('error').code, 'not-allowed');
  a.send({ t: 'public', public: 'no' });
  assert.equal(a.last('error').code, 'bad-msg');
  a.send({ t: 'public', public: false });
  assert.equal(b.room().public, false);
  assert.equal(listed(), 0);
  a.send({ t: 'public', public: true });
  assert.equal(a.room().public, true);
  assert.equal(listed(), 1);
  b.send({ t: 'seat', seat: 1, team: 1 });
  a.send({ t: 'start' });
  a.send({ t: 'public', public: false });
  assert.equal(a.last('error').code, 'not-lobby');
  l.send({ t: 'public', public: false });
  assert.equal(l.last('error').code, 'no-room');
});

test('people limit: players + watchers at most the map player count + 1; a covered seat still counts', () => {
  const { h, a, b, id } = started(); // duel: 2 players, so 3 people
  assert.equal(a.room().limit, 3);
  const s = h.conn('S1');
  s.send({ t: 'join', room: id });
  assert.deepEqual(a.room().spectators, ['S1']);
  const late = h.conn('Late');
  late.send({ t: 'join', room: id });
  assert.equal(late.last('error').code, 'full');
  // B drops and a computer covers the seat: it is still B's, so nobody takes the place
  b.drop();
  h.advance(TIMES.caretaker + TURN_MS);
  late.send({ t: 'join', room: id });
  assert.equal(late.last('error').code, 'full');
  const b2 = h.conn('Bob', b.token);
  assert.equal(b2.last('history').seat, 1);
  // a watcher leaving frees a place
  s.send({ t: 'leave' });
  late.clear();
  late.send({ t: 'join', room: id });
  assert.equal(late.last('error'), undefined);
  assert.deepEqual(a.room().spectators, ['Late']);
  // the lobby too: a full lobby refuses even its open seat
  const x = h.conn('X');
  x.send({ t: 'create', map: 'duel' });
  const rid = x.room().id;
  x.send({ t: 'seat', seat: 1, kind: 'ai' });
  h.conn('W1').send({ t: 'join', room: rid });
  h.conn('W2').send({ t: 'join', room: rid });
  x.send({ t: 'seat', seat: 1, kind: 'open' });
  const y = h.conn('Y');
  y.send({ t: 'join', room: rid });
  assert.equal(y.last('error').code, 'full');
  assert.equal(x.room().seats[1].kind, 'open');
});

test('chat: relayed with the sender name and seat, trimmed to 200 characters, rate limited', () => {
  const { h, a, b, id } = twoPlayers();
  b.send({ t: 'chat', text: '  hi  ' });
  assert.deepEqual(a.last('chat'), { t: 'chat', name: 'Bob', seat: 1, text: 'hi' });
  assert.deepEqual(b.last('chat'), a.last('chat'));
  a.send({ t: 'chat', text: 'x'.repeat(500) });
  assert.equal(b.last('chat').text.length, 200);
  const n = b.all('chat').length;
  a.send({ t: 'chat', text: '   ' });
  a.send({ t: 'chat', text: 42 });
  assert.equal(b.all('chat').length, n);
  const s = h.conn('Spec');
  s.send({ t: 'join', room: id });
  s.send({ t: 'chat', text: 'watching' });
  assert.deepEqual(a.last('chat'), { t: 'chat', name: 'Spec', seat: -1, text: 'watching' });
  for (let i = 0; i < 10; i++) s.send({ t: 'chat', text: `spam ${i}` });
  assert.ok(a.all('chat').filter((m) => m.name === 'Spec').length <= LIMITS.chatBurst);
  assert.equal(s.last('error').code, 'rate');
  const lone = h.conn('Lone');
  lone.send({ t: 'chat', text: 'anyone?' });
  assert.equal(lone.last('error').code, 'no-room');
});

test('over: once every connected player reports, the clock stops', () => {
  const { h, a, b } = started();
  h.advance(TURN_MS * 5);
  a.send({ t: 'over' });
  h.advance(TURN_MS);
  assert.equal(a.room().state, 'running');
  b.send({ t: 'over' });
  assert.equal(a.room().state, 'finished');
  const n = a.all('turn').length;
  h.advance(TURN_MS * 10);
  assert.equal(a.all('turn').length, n);
});

test('over: a player who left does not hold up the end; a dropped one does until back', () => {
  const { h, a, b } = started();
  b.drop();
  a.send({ t: 'over' });
  assert.equal(a.room().state, 'running');
  const b2 = h.conn('Bob', b.token);
  b2.send({ t: 'leave' }); // leaving is permanent: nothing to wait for
  assert.equal(a.room().state, 'finished');
  h.advance(TURN_MS * 3);
  assert.equal(a.room().state, 'finished');
});

test('people limit: players who left a finished room no longer count', () => {
  const { h, a, b, id } = started();
  a.send({ t: 'over' });
  b.send({ t: 'over' });
  a.send({ t: 'leave' });
  b.send({ t: 'leave' });
  const ws = ['W1', 'W2', 'W3'].map((n) => h.conn(n));
  for (const w of ws) w.send({ t: 'join', room: id });
  assert.deepEqual(ws.map((w) => w.last('error')?.code), [undefined, undefined, undefined]);
  const w4 = h.conn('W4');
  w4.send({ t: 'join', room: id });
  assert.equal(w4.last('error').code, 'full');
});

test('lobby: the host leaving passes the room on; the last human leaving deletes it', () => {
  const { h, a, b, id } = twoPlayers('winds');
  const s = h.conn('C');
  a.send({ t: 'leave' });
  let r = b.room();
  assert.equal(r.host, 1);
  assert.equal(r.seats[0].kind, 'open');
  b.send({ t: 'map', map: 'duel' }); // B is the host now
  assert.equal(b.room().map, 'duel');
  b.drop(); // a lobby disconnect frees the seat at once
  assert.equal(h.hub.rooms.size, 0);
  s.send({ t: 'join', room: id });
  assert.equal(s.last('error').code, 'no-room');
  // a spectator is promoted when the host leaves and no other human is seated
  const x = h.conn('X');
  x.send({ t: 'create', map: 'duel' });
  const rid = x.room().id;
  x.send({ t: 'seat', seat: 1, kind: 'ai', team: 1 });
  const y = h.conn('Y');
  y.send({ t: 'join', room: rid });
  assert.deepEqual(y.room().spectators, ['Y']);
  x.send({ t: 'leave' });
  r = y.room();
  assert.equal(r.seats[0].you, true);
  assert.equal(r.host, 0);
  assert.deepEqual(r.spectators, []);
});

test('cleanup: rooms with no humans for 120 s, finished for 5 min, or 2 h after start', () => {
  // nobody connected
  let g = started();
  g.a.drop();
  g.b.drop();
  g.h.advance(119_000);
  assert.equal(g.h.hub.rooms.size, 1);
  g.h.advance(1_100);
  assert.equal(g.h.hub.rooms.size, 0);
  assert.equal(g.h.hub.ids.size, 0);
  // finished
  g = started();
  g.a.send({ t: 'over' });
  g.b.send({ t: 'over' });
  g.h.advance(299_000);
  assert.equal(g.h.hub.rooms.size, 1);
  g.h.advance(1_100);
  assert.equal(g.h.hub.rooms.size, 0);
  assert.equal(g.a.last('closed').room, g.id);
  // too long
  g = started();
  g.h.advance(2 * 3600_000 + 100);
  assert.equal(g.h.hub.rooms.size, 0);
  assert.equal(g.b.last('closed').reason, 'expired');
});

test('limits: 30 rooms, people per room, and garbage input never throws', () => {
  const h = makeHub();
  const cs = [];
  for (let i = 0; i < LIMITS.rooms; i++) {
    const c = h.conn(`P${i}`);
    c.send({ t: 'create', map: 'duel' });
    cs.push(c);
  }
  const extra = h.conn('Extra');
  extra.send({ t: 'create', map: 'duel' });
  assert.equal(extra.last('error').code, 'too-many-rooms');
  assert.equal(h.hub.rooms.size, LIMITS.rooms);
  // people are capped: 2 seats on Duel, so 1 watcher
  const id = cs[0].room().id;
  h.conn('Seat').send({ t: 'join', room: id });
  h.conn('S0').send({ t: 'join', room: id });
  const late = h.conn('Late');
  late.send({ t: 'join', room: id });
  assert.equal(late.last('error').code, 'full');
  // garbage
  const g = h.conn('Garbage');
  const junk = [undefined, null, 1, 'x', '{bad', '[]', [], {}, { t: 5 }, { t: 'nope' }, { t: '__proto__' }, { t: 'constructor' }];
  const types = ['hello', 'list', 'create', 'join', 'seat', 'map', 'public', 'start', 'cmd', 'hash', 'chat', 'leave', 'over', 'toString'];
  const vals = [undefined, null, -1, 0, 1, 1e300, NaN, '', 'duel', 'x'.repeat(5000), [], {}, { t: 'move' }, { __proto__: { t: 1 } }, true];
  let r = 1;
  const pick = (a) => a[(r = (r * 48271) % 2147483647) % a.length];
  for (const m of junk) g.send(m);
  for (let i = 0; i < 3000; i++) {
    const m = { t: pick(types) };
    for (const k of ['name', 'token', 'map', 'public', 'room', 'seat', 'kind', 'ai', 'faction', 'team', 'color', 'c', 'n', 'h', 'text']) {
      if (pick([0, 1, 2]) === 0) m[k] = pick(vals);
    }
    pick(cs.concat([g])).send(m);
    if (i % 100 === 0) h.advance(TURN_MS);
  }
  h.hub.disconnect({ unknown: true });
  h.hub.message({ fresh: true }, { t: 'list' });
  assert.ok(h.hub.rooms.size <= LIMITS.rooms);
  for (const room of h.hub.rooms.values()) {
    assert.ok(room.seats.length <= LIMITS.seats);
    assert.ok(h.hub.people(room) <= h.hub.peopleLimit(room), 'people stay within the limit');
  }
});

test('8-player maps: 8 seats with 8 colours and teams; humans and computers fill them; shrinking keeps the limits', () => {
  assert.equal(LIMITS.seats, 8);
  const h = makeHub();
  const a = h.conn('Alice');
  a.send({ t: 'create', map: 'saltire' });
  let r = a.room();
  assert.equal(r.seats.length, 8);
  assert.deepEqual(r.seats.map((s) => s.team), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(new Set(r.seats.map((s) => s.color)).size, 8);
  const id = r.id;
  const people = ['B', 'C', 'D'].map((n) => {
    const c = h.conn(n);
    c.send({ t: 'join', room: id });
    return c;
  });
  // seats 4-7: computers, numbered by seat; teams 4v4 (top and right against bottom and left)
  for (let i = 4; i < 8; i++) a.send({ t: 'seat', seat: i, kind: 'ai', ai: i % 2 ? 'hard' : 'easy' });
  for (let i = 0; i < 8; i++) a.send({ t: 'seat', seat: i, team: i < 4 ? 0 : 1 });
  r = a.room();
  assert.deepEqual(r.seats.map((s) => s.kind), ['human', 'human', 'human', 'human', 'ai', 'ai', 'ai', 'ai']);
  assert.deepEqual(r.seats.slice(4).map((s) => s.name), ['Computer 5 (Easy)', 'Computer 6 (Hard)', 'Computer 7 (Easy)', 'Computer 8 (Hard)']);
  assert.equal(new Set(r.seats.map((s) => s.color)).size, 8, 'every filled seat keeps its own colour');
  a.send({ t: 'seat', seat: 0, color: r.seats[5].color });
  assert.equal(a.last('error').code, 'color-taken');
  a.send({ t: 'seat', seat: 4, team: 7 });
  assert.equal(a.room().seats[4].team, 7);
  a.send({ t: 'seat', seat: 4, team: 1 });
  // 8 seats: 9 people; 4 humans, so 5 watchers fit and a sixth is refused
  assert.equal(a.room().limit, 9);
  for (let i = 0; i < 5; i++) h.conn(`S${i}`).send({ t: 'join', room: id });
  assert.equal(a.room().spectators.length, 5);
  const late = h.conn('Late');
  late.send({ t: 'join', room: id });
  assert.equal(late.last('error').code, 'full');
  // 9 people are too many for Duel (3): refused, nothing changes
  a.send({ t: 'map', map: 'duel' });
  assert.equal(a.last('error').code, 'too-many-watchers');
  assert.equal(a.room().map, 'saltire');
  a.send({ t: 'seat', seat: 3, kind: 'open' }); // D watches: the head count stays 9
  assert.equal(a.room().spectators.length, 6);
  late.send({ t: 'join', room: id });
  assert.equal(late.last('error').code, 'full', 'an open seat does not raise the limit');
  a.send({ t: 'seat', seat: 3, kind: 'ai', ai: 'normal' });
  a.send({ t: 'start' });
  const st = people[0].last('start');
  assert.equal(st.setup.map, 'saltire');
  assert.equal(st.setup.players.length, 8);
  assert.deepEqual(st.setup.players.map((p) => p.team), [0, 0, 0, 0, 1, 1, 1, 1]);
  assert.deepEqual(st.setup.players.map((p) => p.ai), [null, null, null, 'normal', 'easy', 'hard', 'easy', 'hard']);
  assert.equal(new Set(st.setup.players.map((p) => p.color)).size, 8);
  assert.deepEqual([a.last('start').seat, st.seat, people[1].last('start').seat], [0, 1, 2]);
});

test('stats count rooms, running games and connected players', () => {
  const { h } = started();
  const s = h.hub.stats();
  assert.equal(s.rooms, 1);
  assert.equal(s.running, 1);
  assert.equal(s.players, 2);
  assert.ok(Number.isInteger(s.uptime));
});

// ---------------------------------------------------------------- persistence (RoomStore): surviving a restart

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rift-rooms-'));

/** A persisted 1v1 (Alice host, Bob) on `sim`, with commands in a few turns. */
function persisted(sim = 'S1', storeOpts = {}) {
  const dir = tmpDir();
  const h = makeHub({ dir, storeOpts });
  const a = h.conn('Alice', undefined, sim);
  a.send({ t: 'create', map: 'duel', public: true });
  const id = a.room().id;
  const b = h.conn('Bob', undefined, sim);
  b.send({ t: 'join', room: id });
  b.send({ t: 'seat', seat: 1, team: 1 });
  a.send({ t: 'start' });
  b.send({ t: 'cmd', c: { t: 'stop', ids: [5] } });
  h.advance(TURN_MS * 3);
  a.send({ t: 'cmd', c: { t: 'hold', ids: [1] } });
  h.advance(TURN_MS * 4);
  return { dir, h, a, b, id, sim };
}

test('persistence: a restart restores the same turn, history, setup and seats; the game goes on from there', (t) => {
  const { dir, h, a, b, id, sim } = persisted();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const old = h.hub.rooms.get(id);
  const n = old.n;
  const turns = structuredClone(old.turns);
  const setup = structuredClone(old.setup);
  a.send({ t: 'cmd', c: { t: 'stop', ids: [2] } }); // queued for turn n when the server stops
  h.restart();
  assert.deepEqual(a.last('note'), { t: 'note', k: 'restart' }, 'connections hear about the restart');
  assert.deepEqual(b.last('note'), { t: 'note', k: 'restart' });
  const r = h.hub.rooms.get(id);
  assert.ok(r, 'the room is back');
  assert.deepEqual([r.state, r.n, r.paused, r.public, r.sim], ['running', n, true, true, sim]);
  assert.deepEqual(r.turns, turns);
  assert.deepEqual(r.setup, setup);
  assert.deepEqual(r.seats.map((s) => [s.kind, s.token, s.name]), [['human', a.token, 'Alice'], ['human', b.token, 'Bob']]);
  // the list shows it as before
  const w = h.conn('Walt', undefined, sim);
  w.send({ t: 'list' });
  assert.equal(w.last('rooms').rooms.find((x) => x.id === id).state, 'running');
  // paused: no turn closes while the players are away
  h.advance(5000);
  assert.equal(r.n, n);
  const a2 = h.conn('Alice', a.token, sim);
  assert.deepEqual(a2.last('welcome'), { t: 'welcome', token: a.token, room: id });
  assert.equal(a2.room().paused, true);
  const hist = a2.last('history');
  assert.deepEqual([hist.seat, hist.n], [0, n]);
  assert.deepEqual(hist.turns, turns);
  h.advance(1000);
  assert.equal(r.n, n, 'still waiting for Bob');
  assert.equal(a2.all('turn').length, 0);
  const b2 = h.conn('Bob', b.token, sim);
  assert.equal(b2.last('history').n, n);
  assert.deepEqual(a2.last('note'), { t: 'note', k: 'back', name: 'Bob', seat: 1 });
  h.advance(TURN_MS * 2);
  assert.equal(a2.room().paused, undefined, 'everyone is back: the clock runs');
  const live = a2.all('turn');
  assert.equal(live[0].n, n, 'the first live turn follows the history');
  assert.deepEqual(live[0].c, [[0, { t: 'stop', ids: [2] }]], 'a command queued before the restart is kept');
  assert.ok(!live.some((x) => x.c.some(([s]) => s === -1)), 'nobody was handed to a computer');
  b2.send({ t: 'cmd', c: { t: 'move', ids: [3], x: 1, y: 2 } });
  h.advance(TURN_MS);
  assert.deepEqual(a2.last('turn').c, [[1, { t: 'move', ids: [3], x: 1, y: 2 }]]);
  // and a second restart restores everything including the turns played since
  const n2 = r.n;
  const turns2 = structuredClone(r.turns);
  h.restart();
  assert.equal(h.hub.rooms.get(id).n, n2);
  assert.deepEqual(h.hub.rooms.get(id).turns, turns2);
});

test('persistence: the tech setting survives a restart; a header whose tech disagrees with its setup is dropped', (t) => {
  /** a running Deep Tier room against a computer, kept in a new store dir */
  const deepRoom = () => {
    const dir = tmpDir();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const h = makeHub({ dir });
    const a = h.conn('Alice', undefined, 'S1');
    a.send({ t: 'create', map: 'duel' });
    const id = a.room().id;
    a.send({ t: 'seat', seat: 1, kind: 'ai', team: 1 });
    a.send({ t: 'tech', tech: 'deep' });
    a.send({ t: 'start' });
    h.advance(TURN_MS * 2);
    return { dir, h, id };
  };
  const { h, id } = deepRoom();
  h.restart();
  const r = h.hub.rooms.get(id);
  assert.equal(r.tech, 'deep');
  assert.equal(r.setup.tech, 'deep');
  // headers changed by hand so that the tech and the setup disagree, or the tech is unknown: dropped like any broken one
  for (const [tech, setupTech, kept] of [['deep', 'deep', true], ['classic', 'deep'], ['deep', undefined], [undefined, 'deep'], ['tier3', undefined]]) {
    const d = deepRoom();
    d.h.hub.shutdown();
    const file = path.join(d.dir, `${d.id}.json`);
    const head = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (tech === undefined) delete head.tech; else head.tech = tech;
    if (setupTech === undefined) delete head.setup.tech; else head.setup.tech = setupTech;
    fs.writeFileSync(file, JSON.stringify(head), { mode: 0o600 });
    d.h.restart();
    assert.equal(!!d.h.hub.rooms.get(d.id), !!kept, `${tech} / ${setupTech}`);
  }
});

test('persistence: the restart grace keeps the seats for 60 s, then a computer covers the absent ones (claimable)', (t) => {
  const { dir, h, a, b, id, sim } = persisted();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const n = h.hub.rooms.get(id).n;
  h.restart();
  const a2 = h.conn('Alice', a.token, sim);
  h.advance(TIMES.restartGrace - 1000);
  const r = h.hub.rooms.get(id);
  assert.equal(r.n, n, 'no turn during the grace period');
  assert.deepEqual(r.seats.map((s) => s.kind), ['human', 'human'], 'no computer takes over during the grace period');
  assert.equal(a2.room().seats[1].connected, false);
  h.advance(1000 + TURN_MS);
  assert.equal(a2.room().paused, undefined);
  const s = a2.room().seats[1];
  assert.deepEqual([s.kind, s.claimed, s.name], ['ai', true, 'Bob']);
  assert.equal(a2.all('turn')[0].n, n);
  assert.deepEqual(a2.all('turn')[0].c, [[-1, { t: 'ai', seat: 1, level: 'normal', hold: true }]]);
  // Bob comes back later with his token: the seat is his again
  h.advance(5000);
  const b2 = h.conn('Bob', b.token, sim);
  assert.equal(b2.last('history').seat, 1);
  assert.equal(a2.room().seats[1].kind, 'human');
  // a seat a computer covered before the restart stays claimable after it
  b2.drop();
  h.advance(TIMES.caretaker + TURN_MS);
  assert.equal(a2.room().seats[1].claimed, true);
  h.restart();
  const seat = h.hub.rooms.get(id).seats[1];
  assert.deepEqual([seat.kind, seat.claim], ['ai', b.token]);
  const b3 = h.conn('Bob', b.token, sim);
  assert.equal(b3.last('welcome').room, id);
  assert.equal(b3.last('history').seat, 1);
});

test('persistence: a page with another simulation version is refused (resume and watch); the same version works', (t) => {
  const { dir, h, a, b, id } = persisted('OLD');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  h.restart();
  // Bob reloaded after the update: new JS, another sim version
  const b2 = h.conn('Bob', b.token, 'NEW');
  assert.deepEqual(b2.all('error'), [{ t: 'error', code: 'version', msg: VERSION_MSG.resume, of: 'hello', room: id }]);
  const wel = b2.last('welcome');
  assert.equal(wel.room, null);
  assert.notEqual(wel.token, b.token, 'a new identity: the seat keeps waiting for its own page');
  assert.equal(b2.all('history').length, 0);
  b2.send({ t: 'join', room: id });
  assert.equal(b2.last('error').code, 'version');
  assert.equal(b2.last('error').msg, VERSION_MSG.watch);
  assert.equal(b2.all('history').length, 0, 'watching needs the same simulation too');
  assert.equal(h.hub.rooms.get(id).spectators.size, 0);
  // Alice kept the page open: same version, back in her seat
  const a2 = h.conn('Alice', a.token, 'OLD');
  assert.equal(a2.all('error').length, 0);
  assert.equal(a2.last('history').seat, 0);
  // Bob's own old page (still open) is welcome
  const b3 = h.conn('Bob', b.token, 'OLD');
  assert.equal(b3.last('history').seat, 1);
  // lobbies: a page on another version cannot join (the host's page and the joiner's would desync)
  const host = h.conn('Hana', undefined, 'NEW');
  host.send({ t: 'create', map: 'duel' });
  const lob = host.room().id;
  const x = h.conn('Xi', undefined, 'OLD');
  x.send({ t: 'join', room: lob });
  assert.deepEqual(x.last('error'), { t: 'error', code: 'version', msg: VERSION_MSG.join, of: 'join', room: lob });
  assert.equal(host.room().seats[1].kind, 'open');
  const y = h.conn('Yu', undefined, 'NEW');
  y.send({ t: 'join', room: lob });
  assert.equal(y.room().seats[1].you, true);
});

test('persistence: files are 0600 in a 0700 dir; lobbies are not kept; files go when the game ends or expires', (t) => {
  const { dir, h, a, b, id } = persisted();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mode = (f) => fs.statSync(f).mode & 0o777;
  assert.equal(mode(dir), 0o700);
  assert.equal(mode(path.join(dir, `${id}.json`)), 0o600, 'the header holds the seat tokens');
  assert.equal(mode(path.join(dir, `${id}.log`)), 0o600);
  assert.ok(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8').includes(a.token));
  // a lobby leaves nothing on disk
  const c = h.conn('Cy');
  c.send({ t: 'create', map: 'duel' });
  const lob = c.room().id;
  h.advance(1000);
  assert.ok(!fs.existsSync(path.join(dir, `${lob}.json`)));
  // the game ends: its files go
  a.send({ t: 'over' });
  b.send({ t: 'over' });
  assert.equal(a.room().state, 'finished');
  assert.deepEqual(fs.readdirSync(dir), []);
  h.restart();
  assert.equal(h.hub.rooms.size, 0, 'neither the finished game nor the lobby comes back');
  // a restored game nobody comes back to expires (120 s empty) and its files go too
  const g = persisted();
  t.after(() => fs.rmSync(g.dir, { recursive: true, force: true }));
  g.h.restart();
  g.h.advance(TIMES.empty + 1000);
  assert.equal(g.h.hub.rooms.size, 0);
  assert.deepEqual(fs.readdirSync(g.dir), []);
});

test('persistence: a torn last line is ignored and cut off; later turns append cleanly', (t) => {
  const { dir, h, a, id, sim } = persisted();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const n = h.hub.rooms.get(id).n;
  const turns = structuredClone(h.hub.rooms.get(id).turns);
  h.hub.store.close();
  h.hub.stopped = true; // a crash: no shutdown()
  const logFile = path.join(dir, `${id}.log`);
  const size = fs.statSync(logFile).size;
  fs.appendFileSync(logFile, `[${n},[[0,{"t":"st`);
  h.hub = new RoomHub({ send: (c, m) => c.msgs.push(JSON.parse(JSON.stringify(m))), now: h.now, store: new RoomStore(dir, { now: h.now }) });
  const r = h.hub.rooms.get(id);
  assert.equal(r.n, n);
  assert.deepEqual(r.turns, turns);
  assert.equal(fs.statSync(logFile).size, size, 'the torn line is cut off');
  // one line per closed turn: [n] or [n, commands]
  const lines = fs.readFileSync(logFile, 'utf8').split('\n');
  assert.equal(lines.length, n + 1);
  assert.equal(lines.at(-1), '');
  assert.deepEqual(JSON.parse(lines[0]), [0, [[1, { t: 'stop', ids: [5] }]]]);
  assert.deepEqual(JSON.parse(lines[1]), [1]);
  const a2 = h.conn('Alice', a.token, sim);
  h.conn('Bob', h.hub.rooms.get(id).seats[1].token, sim);
  a2.send({ t: 'cmd', c: { t: 'hold', ids: [4] } });
  h.advance(TURN_MS * 3);
  const n2 = r.n;
  h.restart();
  assert.equal(h.hub.rooms.get(id).n, n2);
  assert.deepEqual(h.hub.rooms.get(id).turns.at(-1), [n, [[0, { t: 'hold', ids: [4] }]]]);
  // a bad line in the middle (or a gap in the numbers): the turns before it are kept, the rest is cut off
  h.hub.shutdown();
  const ls = fs.readFileSync(logFile, 'utf8').split('\n');
  ls[2] = '[7]';
  fs.writeFileSync(logFile, ls.join('\n'));
  h.restart();
  assert.equal(h.hub.rooms.get(id).n, 2);
  assert.equal(fs.readFileSync(logFile, 'utf8'), `${ls.slice(0, 2).join('\n')}\n`);
});

test('persistence: start-up prunes files older than 24 h, logs without a header and broken headers', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const g = persisted();
  t.after(() => fs.rmSync(g.dir, { recursive: true, force: true }));
  // copy one stored game three times: fresh, old, broken
  for (const [to, ext] of [['FRESH', 'json'], ['FRESH', 'log'], ['OLD', 'json'], ['OLD', 'log']]) {
    const src = fs.readFileSync(path.join(g.dir, `${g.id}.${ext}`), 'utf8');
    fs.writeFileSync(path.join(dir, `${to}.${ext}`), ext === 'json' ? src.replace(`"id":"${g.id}"`, `"id":"${to}"`) : src);
  }
  const old = new Date(g.h.now() - KEEP_MS - 60_000);
  fs.utimesSync(path.join(dir, 'OLD.json'), old, old);
  fs.utimesSync(path.join(dir, 'OLD.log'), old, old);
  fs.writeFileSync(path.join(dir, 'BROKEN.json'), '{"id":"BRO');
  fs.writeFileSync(path.join(dir, 'ORPHAN.log'), '[0]\n');
  fs.writeFileSync(path.join(dir, 'X.json.tmp'), '{}');
  fs.writeFileSync(path.join(dir, 'BADV.json'), JSON.stringify({ id: 'BADV', v: 99 }));
  // a stored game on the campaign-only map (Chapter 2's crown, never in a room): dropped like a broken header
  const crown = JSON.parse(fs.readFileSync(path.join(g.dir, `${g.id}.json`), 'utf8'));
  Object.assign(crown, { id: 'CROWN', map: 'crown' });
  crown.setup.map = 'crown';
  fs.writeFileSync(path.join(dir, 'CROWN.json'), JSON.stringify(crown));
  fs.copyFileSync(path.join(g.dir, `${g.id}.log`), path.join(dir, 'CROWN.log'));
  const hub = new RoomHub({ send: () => {}, now: g.h.now, store: new RoomStore(dir, { now: g.h.now }) });
  assert.deepEqual([...hub.rooms.keys()], ['FRESH']);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['FRESH.json', 'FRESH.log']);
});

test('persistence: a failed write drops the room from the store: it goes on in memory and a restart does not bring it back', (t) => {
  for (const kind of ['throw', 'short']) {
    const { dir, h, a, b, id } = persisted();
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const logs = [];
    h.hub.store.log = (...x) => logs.push(x.join(' '));
    const real = fs.writeSync;
    // the disk is full for a moment (or a write comes back short), then works again
    const m = t.mock.method(fs, 'writeSync', (fd, buf, ...rest) => {
      if (kind === 'short') return real(fd, buf.subarray(0, 3), ...rest);
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    });
    const n0 = a.all('turn').length;
    h.advance(TURN_MS * 2);
    m.mock.restore();
    h.advance(TURN_MS * 5);
    assert.equal(a.all('turn').length, n0 + 7, 'the game goes on in memory');
    assert.equal(h.hub.store.keeps(id), false);
    assert.deepEqual(fs.readdirSync(dir), [], 'its files are gone and nothing more is written');
    assert.equal(logs.length, 1);
    assert.match(logs[0], kind === 'short' ? /short write/ : /ENOSPC/);
    a.clear();
    b.clear();
    h.restart();
    assert.equal(a.all('note').length, 0, 'no restart note: this game does not come back');
    assert.equal(h.hub.rooms.size, 0, 'not restored behind the turns its players already ran');
  }
});

test('persistence: a log past maxLog drops the room from the store; restoring skips games past their time limit and logs over the budget', (t) => {
  // a room whose log grows past the cap goes on in memory only
  const big = persisted('S1', { maxLog: 200 });
  t.after(() => fs.rmSync(big.dir, { recursive: true, force: true }));
  big.h.advance(TURN_MS * 40);
  assert.equal(big.h.hub.store.keeps(big.id), false);
  assert.deepEqual(fs.readdirSync(big.dir), []);
  assert.equal(big.h.hub.rooms.get(big.id).state, 'running');
  // two stored games, one with a longer log: a budget for one restores the smaller and drops the other
  const g = persisted();
  t.after(() => fs.rmSync(g.dir, { recursive: true, force: true }));
  const host = g.h.conn('Hana', undefined, g.sim);
  host.send({ t: 'create', map: 'duel' });
  const id2 = host.room().id;
  g.h.conn('Ivo', undefined, g.sim).send({ t: 'join', room: id2 });
  g.h.hub.rooms.get(id2).seats[1].team = 1;
  host.send({ t: 'start' });
  g.h.advance(TURN_MS * 20); // both run on: id2 has the shorter log
  g.h.hub.shutdown();
  const size = (id) => fs.statSync(path.join(g.dir, `${id}.log`)).size;
  assert.ok(size(id2) < size(g.id));
  const hub = new RoomHub({ send: () => {}, now: g.h.now, store: new RoomStore(g.dir, { now: g.h.now, maxRestore: size(id2) + 10 }) });
  assert.deepEqual([...hub.rooms.keys()], [id2]);
  assert.ok(!fs.existsSync(path.join(g.dir, `${g.id}.json`)), 'the dropped game leaves no files');
  hub.shutdown();
  // a game past the 2-hour limit is dropped before its log is read
  const reads = [];
  const real = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (f, ...rest) => (reads.push(String(f)), real(f, ...rest)));
  const late = () => g.h.now() + TIMES.maxGame;
  const hub2 = new RoomHub({ send: () => {}, now: late, store: new RoomStore(g.dir, { now: late }) });
  assert.equal(hub2.rooms.size, 0);
  assert.ok(!reads.some((f) => f.endsWith('.log')), 'its log was not read');
  assert.deepEqual(fs.readdirSync(g.dir), []);
});

test('persistence: without a store nothing is written and shutdown sends no restart note (nothing comes back)', () => {
  const { h, a } = started();
  h.hub.shutdown();
  assert.equal(a.all('note').length, 0);
  const n = a.all('turn').length;
  h.advance(1000);
  assert.equal(a.all('turn').length, n, 'a stopped hub does nothing');
});
