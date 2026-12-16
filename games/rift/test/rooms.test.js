// RoomHub driven directly: fake connections, a manual clock and seeded random numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomHub, TURN_MS, TICKS_PER_TURN, LIMITS } from '../src/server/rooms.js';
import { COLORS, SYSTEM_CMDS } from '../src/sim/data.js';

function makeHub() {
  let t = 1_000_000;
  let seed = 12345;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  // messages are copied through JSON, as on the wire
  const hub = new RoomHub({ send: (c, m) => c.msgs.push(JSON.parse(JSON.stringify(m))), now: () => t, random });
  const h = {
    hub,
    now: () => t,
    /** Advance the clock in small steps, ticking like server.js does. */
    advance(ms) {
      const end = t + ms;
      while (t < end) {
        t = Math.min(end, t + 25);
        hub.tick();
      }
    },
    conn(name, token) {
      const c = { name, msgs: [] };
      c.send = (m) => hub.message(c, m);
      c.all = (type) => c.msgs.filter((m) => m.t === type);
      c.last = (type) => c.all(type).at(-1);
      c.clear = () => (c.msgs.length = 0);
      c.room = () => c.last('room')?.room;
      c.drop = () => hub.disconnect(c);
      hub.connect(c);
      if (name !== undefined) {
        c.send({ t: 'hello', name, token });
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

test('join takes the first open seat, then watches; list shows public lobby rooms only', () => {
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
  assert.deepEqual(rooms[0], { id, name: "Alice's game", map: 'duel', seats: 2, humans: 2, open: 0, state: 'lobby' });
  b.send({ t: 'seat', seat: 1, team: 1 });
  a.send({ t: 'start' });
  l.send({ t: 'list' });
  assert.equal(l.last('rooms').rooms.length, 0);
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
  a.send({ t: 'map', map: 'winds' });
  assert.equal(a.room().map, 'winds');
  assert.equal(a.room().seats.length, 4);
  const c = h.conn('C');
  c.send({ t: 'join', room: id });
  const d = h.conn('D');
  d.send({ t: 'join', room: id });
  assert.equal(d.room().seats[3].you, true);
  // shrinking: the host frees seat 1 (Bob watches), C (seat 2) moves there and D (seat 3) watches
  a.send({ t: 'seat', seat: 1, kind: 'open' });
  a.send({ t: 'map', map: 'crossing' });
  const r = a.room();
  assert.equal(r.map, 'crossing');
  assert.equal(r.seats.length, 2);
  assert.deepEqual(r.seats.map((s) => s.name), ['Alice', 'C']);
  assert.equal(c.room().seats[1].you, true);
  assert.deepEqual(r.spectators.sort(), ['Bob', 'D']);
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
  assert.deepEqual(SYSTEM_CMDS, ['ai', 'spawn', 'grant']);
  const cmds = { ai: { t: 'ai', seat: 1, level: 'hard' }, spawn: { t: 'spawn', seat: 0, type: 'f_rifle', n: 5, tx: 10, ty: 10 }, grant: { t: 'grant', seat: 0, ore: 5000 } };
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

test('rejoin: a dropped player keeps the seat for 120 s and gets the history', () => {
  const { h, a, b, id } = started();
  b.send({ t: 'cmd', c: { t: 'stop', ids: [5] } });
  h.advance(TURN_MS * 3);
  a.send({ t: 'cmd', c: { t: 'hold', ids: [1] } });
  h.advance(TURN_MS);
  b.drop();
  assert.equal(a.room().seats[1].connected, false);
  h.advance(60_000);
  const b2 = h.conn('Bob', b.token);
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

test('leave in a running game: a computer player takes over at once', () => {
  const { h, a, b } = started();
  b.send({ t: 'leave' });
  assert.equal(a.room().seats[1].kind, 'ai');
  assert.equal(a.room().seats[1].ai, 'normal');
  h.advance(TURN_MS);
  assert.deepEqual(a.last('turn').c, [[-1, { t: 'ai', seat: 1, level: 'normal' }]]);
  assert.equal(b.all('turn').length, 0);
  b.send({ t: 'cmd', c: { t: 'stop', ids: [1] } });
  assert.equal(b.last('error').code, 'not-running');
});

test('disconnect for 120 s: a computer player takes over and the token no longer rejoins', () => {
  const { h, a, b } = started();
  b.drop();
  h.advance(119_000);
  assert.equal(a.room().seats[1].kind, 'human');
  const before = a.all('turn').length;
  h.advance(1_000 + TURN_MS);
  assert.equal(a.room().seats[1].kind, 'ai');
  const takeovers = a.all('turn').slice(before).flatMap((t) => t.c);
  assert.deepEqual(takeovers, [[-1, { t: 'ai', seat: 1, level: 'normal' }]]);
  const b2 = h.conn('Bob', b.token);
  assert.notEqual(b2.token, b.token);
  assert.equal(b2.last('welcome').room, null);
  assert.equal(b2.all('history').length, 0);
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

test('over: a dropped player does not hold up the end', () => {
  const { h, a, b } = started();
  b.drop();
  a.send({ t: 'over' });
  assert.equal(a.room().state, 'finished');
  h.advance(TURN_MS * 3);
  assert.equal(a.room().state, 'finished');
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

test('limits: 30 rooms, spectators, and garbage input never throws', () => {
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
  // spectators are capped
  const id = cs[0].room().id;
  h.conn('Seat').send({ t: 'join', room: id });
  for (let i = 0; i < LIMITS.spectators; i++) h.conn(`S${i}`).send({ t: 'join', room: id });
  const late = h.conn('Late');
  late.send({ t: 'join', room: id });
  assert.equal(late.last('error').code, 'full');
  // garbage
  const g = h.conn('Garbage');
  const junk = [undefined, null, 1, 'x', '{bad', '[]', [], {}, { t: 5 }, { t: 'nope' }, { t: '__proto__' }, { t: 'constructor' }];
  const types = ['hello', 'list', 'create', 'join', 'seat', 'map', 'start', 'cmd', 'hash', 'chat', 'leave', 'over', 'toString'];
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
    assert.ok(room.spectators.size <= LIMITS.spectators, 'spectators stay within the limit');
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
  // 9 watchers would be too many when the map shrinks to 2 seats with 4 humans: refused, nothing changes
  for (let i = 0; i < LIMITS.spectators - 1; i++) h.conn(`S${i}`).send({ t: 'join', room: id });
  assert.equal(a.room().spectators.length, LIMITS.spectators - 1);
  a.send({ t: 'map', map: 'duel' });
  assert.equal(a.last('error').code, 'too-many-watchers');
  assert.equal(a.room().map, 'saltire');
  a.send({ t: 'seat', seat: 3, kind: 'open' }); // D watches: now the limit is full
  assert.equal(a.room().spectators.length, LIMITS.spectators);
  a.send({ t: 'seat', seat: 2, kind: 'closed' });
  assert.equal(a.last('error').code, 'too-many-watchers', 'moving one more player out would pass the limit');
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
