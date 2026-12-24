// Rift Command multiplayer rooms: lobby, turn clock and command relay (DESIGN.md §3).
//
// The server never simulates the game. Every TURN_MS it closes turn n and broadcasts every command received since
// the previous turn, each stamped with the sender's simulation seat. Clients run the deterministic simulation.
//
// Transport-agnostic: connections are opaque keys, output goes through `send(conn, msg)`, and time comes from the
// injected `now()`. The owner calls `tick()` often (server.js: every 25 ms; tests: a manual clock).
//
// With a `store` (RoomStore, src/server/store.js) running games survive a restart: every closed turn is appended to the
// room's log before it is sent, the header follows room changes, and a new hub restores the rooms paused until their
// players are back (TIMES.restartGrace). Lobbies, finished games and watchers are not kept.
import crypto from 'node:crypto';
import { FACTION_IDS, COLORS, SYSTEM_CMDS, TECHS, aiName } from '../sim/data.js';
import { AUTO_SETTINGS, AUTO_MAX } from '../sim/gov.js';
import { MAP_INFO } from '../sim/maps.js';

export const TURN_MS = 100;
export const TICKS_PER_TURN = 2;

export const LIMITS = {
  rooms: 30,
  seats: 8, // people per room (players + watchers) are the map's player count + 1: peopleLimit()
  name: 24,
  roomName: 32,
  chat: 200,
  cmdBytes: 2048,
  cmdPerSec: 30,
  chatBurst: 5, // chat messages, refilled at 1 per second
  teams: 8,
  hashKeep: 64, // turns whose hashes are remembered
  catchUp: 50, // turns closed at most per tick() after a stall
};

export const TIMES = {
  caretaker: 60_000, // a dropped player's seat waits this long, then a computer covers it until they are back
  empty: 120_000, // a room with no connected humans is removed after this
  finished: 5 * 60_000,
  maxGame: 2 * 3600_000,
  restartGrace: 60_000, // a restored game waits this long for its players before the caretaker rules apply
};

/** Refusals when the page runs another simulation than the game (`sim` in hello, DESIGN.md §3 "Versions"). */
export const VERSION_MSG = {
  resume: "This game started on an older version of Rift Command and can't be resumed after reloading. Players who kept the page open can continue.",
  watch: "This game runs on another version of Rift Command and can't be watched from this page.",
  join: 'This game was created on another version of Rift Command. Reload the page (the host too) to play together.',
};
const HEADER_VERSION = 1;

const AI_LEVELS = ['easy', 'normal', 'hard'];
const ID_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ID_LEN = 5;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Trimmed single-line text without control characters, at most `max` characters. */
export function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  return Array.from(v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').trim()).slice(0, max).join('').trim();
}

export class RoomHub {
  /**
   * @param {object} o
   * @param {(conn:any, msg:object) => void} o.send
   * @param {() => number} [o.now] milliseconds
   * @param {() => number} [o.random] uniform [0, 1) (room ids, seeds)
   * @param {(...a:any[]) => void} [o.log]
   * @param {import('./store.js').RoomStore|null} [o.store] keep running games on disk (null: in memory only)
   */
  constructor({ send, now = Date.now, random = Math.random, log = () => {}, store = null } = {}) {
    this.sendRaw = send;
    this.now = now;
    this.random = random;
    this.log = log;
    this.store = store;
    this.stopped = false;
    this.clients = new Map(); // conn -> { conn, id: identity|null, sim, cmdTokens, cmdAt, chatTokens, chatAt, rateWarnAt }
    this.ids = new Map(); // token -> identity { token, name, conn|null, room: roomId|null }
    this.rooms = new Map(); // id -> room
    this.startedAt = now();
    if (store) this.restore();
  }

  // ------------------------------------------------------------------ transport entry points

  connect(conn) {
    if (!this.clients.has(conn)) {
      const t = this.now();
      this.clients.set(conn, { conn, id: null, sim: '', cmdTokens: LIMITS.cmdPerSec, cmdAt: t, chatTokens: LIMITS.chatBurst, chatAt: t, rateWarnAt: -1e15 });
    }
  }

  /** Handle one message (an object, or a JSON string). Never throws. */
  message(conn, msg) {
    if (this.stopped) return;
    try {
      if (!this.clients.has(conn)) this.connect(conn);
      if (typeof msg === 'string') {
        try {
          msg = JSON.parse(msg);
        } catch {
          return this.error(conn, 'bad-json', 'not JSON');
        }
      }
      if (!isObj(msg) || typeof msg.t !== 'string') return this.error(conn, 'bad-msg', 'expected {t: ...}');
      this.handle(this.clients.get(conn), msg);
    } catch (e) {
      this.log('rift: message error', e);
    }
  }

  disconnect(conn) {
    if (this.stopped) return;
    try {
      const cl = this.clients.get(conn);
      if (!cl) return;
      this.clients.delete(conn);
      if (cl.id && cl.id.conn === conn) this.detach(cl.id);
    } catch (e) {
      this.log('rift: disconnect error', e);
    }
  }

  /**
   * The identity lost its connection. A running game holds its seat: after TIMES.caretaker a computer covers it, and
   * the owner's token can claim it back for the rest of the game. A lobby seat is freed.
   */
  detach(id) {
    id.conn = null;
    const room = id.room ? this.rooms.get(id.room) : null;
    if (!room) return this.ids.delete(id.token);
    const li = this.seatOf(room, id.token);
    if (room.state === 'running' && li >= 0) {
      room.seats[li].droppedAt = this.now();
      this.note(room, 'drop', li);
      this.checkEmpty(room);
      this.checkOver(room);
      this.broadcastRoom(room);
      return;
    }
    if (room.state === 'finished' && li >= 0) return this.checkEmpty(room);
    this.removeMember(room, id);
    this.ids.delete(id.token);
  }

  /** Close due turns, let a computer cover seats dropped for TIMES.caretaker and remove stale rooms. Call often. */
  tick() {
    if (this.stopped) return;
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      try {
        if (room.state === 'running' && room.paused) {
          // restored after a restart: wait for the players (every human seat connected) or the grace period
          if (room.seats.every((s) => s.kind !== 'human' || s.droppedAt == null)) this.resume(room, false);
          else if (now >= room.resumeAt) this.resume(room, true);
        }
        // the header before the turns: a system command in the log (a computer taking a seat) never comes back
        // without the seat change that queued it
        if (room.dirty) this.persist(room);
        if (room.state === 'running' && !room.paused) {
          let k = 0;
          while (room.state === 'running' && now >= room.nextTurnAt) {
            this.closeTurn(room);
            room.nextTurnAt += TURN_MS;
            if (++k >= LIMITS.catchUp) {
              room.nextTurnAt = Math.max(room.nextTurnAt, now + TURN_MS);
              break;
            }
          }
          let changed = false;
          room.seats.forEach((s, li) => {
            if (s.kind === 'human' && s.droppedAt != null && now - s.droppedAt >= TIMES.caretaker) {
              this.aiTakeover(room, li, true);
              changed = true;
            }
          });
          if (changed) {
            this.checkOver(room);
            this.broadcastRoom(room);
          }
        }
        if (
          (room.emptySince != null && now - room.emptySince >= TIMES.empty) ||
          (room.state === 'finished' && now - room.finishedAt >= TIMES.finished) ||
          (room.startedAt != null && now - room.startedAt >= TIMES.maxGame)
        ) {
          this.deleteRoom(room, 'expired');
        }
        if (room.dirty) this.persist(room);
      } catch (e) {
        this.log('rift: tick error', e);
      }
    }
  }

  // ------------------------------------------------------------------ persistence (with a store)

  /** The header of a running room: everything but the turns (in the log), watchers and connection state. */
  record(room) {
    return {
      v: HEADER_VERSION,
      id: room.id,
      name: room.name,
      host: room.host,
      map: room.map,
      tech: room.tech,
      auto: room.auto,
      public: room.public,
      sim: room.sim,
      createdAt: room.createdAt,
      startedAt: room.startedAt,
      setup: room.setup,
      simSeatOf: room.simSeatOf,
      seats: room.seats.map((s) => ({ kind: s.kind, token: s.token, name: s.name, faction: s.faction, team: s.team, color: s.color, ai: s.ai, claim: s.claim })),
      overs: [...room.overs],
      desynced: room.desynced,
      // queued for turn pendingN: restored only if the log stops right before it (else that turn was closed already)
      pending: room.pending,
      pendingN: room.n,
    };
  }

  /** Write the header of a running room now. */
  persist(room) {
    room.dirty = false;
    if (this.store && room.state === 'running' && this.rooms.get(room.id) === room) this.store.saveHeader(room.id, this.record(room));
  }

  /** Rebuild the rooms the store kept, paused until their players are back. Broken entries are deleted. */
  restore() {
    const now = this.now();
    let restored = 0;
    // a game past its time limit is dropped before its log is read (it would be removed at the first tick anyway)
    const keep = (h) => Number.isFinite(h.startedAt) && now - h.startedAt < TIMES.maxGame;
    for (const { header: h, turns, n } of this.store.load(keep)) {
      try {
        if (
          h.v !== HEADER_VERSION || !has(MAP_INFO, h.map) || !Array.isArray(h.seats) || !isObj(h.setup) || !Array.isArray(h.setup.players) ||
          !Array.isArray(h.simSeatOf) || h.simSeatOf.length !== h.seats.length || !Number.isFinite(h.startedAt) ||
          // the tech setting (absent in headers from before it existed: Classic) must agree with the setup's
          (h.tech !== undefined && !TECHS.includes(h.tech)) || (h.setup.tech !== undefined && h.setup.tech !== 'deep') ||
          (h.tech === 'deep') !== (h.setup.tech === 'deep') ||
          // the Autonomy setting (docs/AUTOMATION.md 7.3; absent in headers from before it existed)
          (h.auto != null && !AUTO_SETTINGS.includes(h.auto)) || (h.setup.auto !== undefined && !AUTO_SETTINGS.includes(h.setup.auto))
        ) throw new Error('bad header');
        if (this.rooms.size >= LIMITS.rooms) throw new Error('too many rooms');
        const seats = h.seats.map((s) => ({
          kind: s.kind, token: s.token ?? null, name: String(s.name ?? ''), faction: s.faction, team: s.team, color: s.color, ai: s.ai ?? null,
          claim: s.claim ?? null, droppedAt: s.kind === 'human' ? now : null,
        }));
        const room = {
          id: h.id, name: String(h.name ?? ''), host: h.host | 0, map: h.map, tech: h.tech === 'deep' ? 'deep' : 'classic', auto: AUTO_SETTINGS.includes(h.auto) ? h.auto : null, public: h.public === true, sim: typeof h.sim === 'string' ? h.sim : '',
          state: 'running', seats, spectators: new Set(), createdAt: h.createdAt ?? h.startedAt, startedAt: h.startedAt, finishedAt: null,
          emptySince: now, setup: h.setup, simSeatOf: h.simSeatOf, n, turns,
          pending: h.pendingN === n && Array.isArray(h.pending) ? h.pending : [],
          nextTurnAt: 0, hashes: new Map(), desynced: h.desynced === true, overs: new Set(Array.isArray(h.overs) ? h.overs : []),
          paused: true, resumeAt: now + TIMES.restartGrace, dirty: false,
        };
        for (const s of seats) {
          if (s.kind === 'human' && typeof s.token === 'string') this.ids.set(s.token, { token: s.token, name: s.name, conn: null, room: room.id });
        }
        this.rooms.set(room.id, room);
        restored++;
      } catch (e) {
        this.log(`rift: dropping stored room ${h && h.id}: ${e.message}`);
        if (h && typeof h.id === 'string') this.store.remove(h.id);
      }
    }
    if (restored) this.log(`rift: restored ${restored} running game${restored === 1 ? '' : 's'}`);
  }

  /**
   * A restored room starts its clock again: everyone is back, or TIMES.restartGrace passed (`late`): then a computer
   * covers each seat still empty at once, as after any long drop, and the owner can claim it back.
   */
  resume(room, late) {
    room.paused = false;
    room.resumeAt = null;
    room.nextTurnAt = this.now() + TURN_MS;
    if (late) room.seats.forEach((s, li) => s.kind === 'human' && s.droppedAt != null && this.aiTakeover(room, li, true));
    this.checkOver(room);
    this.broadcastRoom(room);
  }

  /**
   * The process is about to exit (SIGTERM): write every running room, close the files and tell the connections whose
   * game comes back that the server restarts (clients show that instead of a lost connection). Without a store, or
   * for a game the store dropped (a write failed), nothing comes back: those clients get no note and see the plain
   * lost connection, then "the game ended". Nothing is handled afterwards.
   */
  shutdown() {
    if (this.stopped) return;
    if (this.store) {
      for (const room of this.rooms.values()) if (room.state === 'running') this.persist(room);
      this.store.close();
      for (const cl of this.clients.values()) {
        const room = cl.id && cl.id.room ? this.rooms.get(cl.id.room) : null;
        if (room && room.state === 'running' && !this.store.keeps(room.id)) continue;
        this.send(cl.conn, { t: 'note', k: 'restart' });
      }
    }
    this.stopped = true;
  }

  stats() {
    let running = 0;
    for (const r of this.rooms.values()) if (r.state === 'running') running++;
    let players = 0;
    for (const id of this.ids.values()) if (id.conn) players++;
    return { rooms: this.rooms.size, running, players, uptime: Math.floor((this.now() - this.startedAt) / 1000) };
  }

  // ------------------------------------------------------------------ helpers

  send(conn, msg) {
    try {
      this.sendRaw(conn, msg);
    } catch (e) {
      this.log('rift: send error', e);
    }
  }

  error(conn, code, msg, of) {
    this.send(conn, of ? { t: 'error', code, msg, of } : { t: 'error', code, msg });
  }

  seatOf(room, token) {
    return room.seats.findIndex((s) => s.kind === 'human' && s.token === token);
  }

  /** The running room and lobby seat a computer covers for the owner of `token`, or null. */
  findClaim(token) {
    for (const room of this.rooms.values()) {
      if (room.state !== 'running') continue;
      const li = room.seats.findIndex((s) => s.kind === 'ai' && s.claim === token);
      if (li >= 0) return { room, li };
    }
    return null;
  }

  /** At most this many people in a room, players and watchers together: the map's player count + 1. */
  peopleLimit(room, map = room.map) {
    return MAP_INFO[map].players + 1;
  }

  /**
   * Human players: seats with an owner, connected or not, including seats a computer covers until their owner is back.
   * A finished room keeps a departed player's seat for the results (token null): that one no longer counts.
   */
  humans(room) {
    return room.seats.filter((s) => (s.kind === 'human' && s.token) || (s.kind === 'ai' && s.claim)).length;
  }

  /**
   * The Autonomy setting of a room (docs/AUTOMATION.md 7.3): the host's choice, else Full while every other player is
   * a computer and Basic as soon as a second human sits down. A running game keeps the one it started with.
   */
  autoOf(room) {
    if (room.setup && AUTO_SETTINGS.includes(room.setup.auto)) return room.setup.auto;
    return room.auto || (this.humans(room) > 1 ? 'basic' : 'full');
  }

  /** Players (humans()) plus watchers. */
  people(room) {
    return this.humans(room) + room.spectators.size;
  }

  /** A seat whose owner may still come back: dropped and waiting, or covered by a computer. */
  claimable(room) {
    return room.seats.some((s) => (s.kind === 'human' && s.droppedAt != null) || (s.kind === 'ai' && s.claim));
  }

  /** Tell the room that the player in lobby seat li lost the connection ('drop') or is back ('back'). */
  note(room, k, li) {
    const s = room.seats[li];
    this.broadcast(room, { t: 'note', k, name: s.name, seat: room.simSeatOf ? room.simSeatOf[li] : li });
  }

  /** Every identity in the room with a live connection: [identity, lobbySeat (-1 = spectator)]. */
  members(room) {
    const out = [];
    room.seats.forEach((s, li) => {
      if (s.kind === 'human') {
        const id = this.ids.get(s.token);
        if (id && id.conn && id.room === room.id) out.push([id, li]);
      }
    });
    for (const tok of room.spectators) {
      const id = this.ids.get(tok);
      if (id && id.conn && id.room === room.id) out.push([id, -1]);
    }
    return out;
  }

  broadcast(room, msg) {
    for (const [id] of this.members(room)) this.send(id.conn, msg);
  }

  roomView(room, token) {
    return {
      id: room.id,
      name: room.name,
      host: room.host,
      map: room.map,
      tech: room.tech,
      auto: this.autoOf(room),
      public: room.public,
      state: room.state,
      limit: this.peopleLimit(room),
      ...(room.paused ? { paused: true } : {}),
      seats: room.seats.map((s) => {
        const v = { kind: s.kind, name: s.name, faction: s.faction, team: s.team, color: s.color, ai: s.ai };
        if (s.kind === 'human') v.connected = s.droppedAt == null;
        if (s.kind === 'ai' && s.claim) {
          v.claimed = true; // a computer covers the seat until its owner is back
          v.connected = false;
        }
        if (s.kind === 'human' && s.token === token) v.you = true;
        return v;
      }),
      spectators: [...room.spectators].map((t) => this.ids.get(t)?.name || '?'),
    };
  }

  sendRoom(room, id) {
    this.send(id.conn, { t: 'room', room: this.roomView(room, id.token) });
  }

  broadcastRoom(room) {
    room.dirty = true; // every change of a room is broadcast: its header follows in the next tick()
    for (const [id] of this.members(room)) this.sendRoom(room, id);
  }

  simSeat(room, token) {
    const li = this.seatOf(room, token);
    return li >= 0 && room.simSeatOf ? room.simSeatOf[li] : -1;
  }

  sendHistory(room, id) {
    this.send(id.conn, {
      t: 'history',
      setup: room.setup,
      seat: this.simSeat(room, id.token),
      turns: room.turns,
      n: room.n,
      turnMs: TURN_MS,
      ticksPerTurn: TICKS_PER_TURN,
    });
  }

  newRoomId() {
    for (let tries = 0; tries < 1000; tries++) {
      let id = '';
      for (let i = 0; i < ID_LEN; i++) id += ID_ALPHABET[Math.floor(this.random() * ID_ALPHABET.length) % ID_ALPHABET.length];
      if (!this.rooms.has(id)) return id;
    }
    return null;
  }

  defaultSeat(i) {
    return { kind: 'open', token: null, name: '', faction: FACTION_IDS[0], team: i, color: COLORS[i % COLORS.length], ai: null, droppedAt: null, claim: null };
  }

  /** Give seat li a colour no other filled seat uses. */
  fixColor(room, li) {
    const used = new Set(room.seats.filter((s, j) => j !== li && (s.kind === 'human' || s.kind === 'ai')).map((s) => s.color));
    if (used.has(room.seats[li].color)) room.seats[li].color = COLORS.find((c) => !used.has(c)) || room.seats[li].color;
  }

  checkEmpty(room) {
    const any = this.members(room).length > 0;
    if (any) room.emptySince = null;
    else if (room.emptySince == null) room.emptySince = this.now();
  }

  // ------------------------------------------------------------------ message dispatch

  handle(cl, msg) {
    const { conn } = cl;
    if (msg.t === 'hello') return this.onHello(cl, msg);
    if (msg.t === 'list') return this.onList(cl);
    if (msg.t === 'ping') return this.send(conn, { t: 'pong' });
    const id = cl.id;
    if (!id) return this.error(conn, 'no-hello', 'send hello first', msg.t);
    const room = id.room ? this.rooms.get(id.room) : null;
    switch (msg.t) {
      case 'create':
        return this.onCreate(cl, id, msg);
      case 'join':
        return this.onJoin(cl, id, msg);
      case 'leave':
        if (room) this.removeMember(room, id);
        return;
      case 'seat':
        return room ? this.onSeat(room, id, msg) : this.error(conn, 'no-room', 'not in a room', msg.t);
      case 'map':
        return room ? this.onMap(room, id, msg) : this.error(conn, 'no-room', 'not in a room', msg.t);
      case 'tech':
        return room ? this.onTech(room, id, msg) : this.error(conn, 'no-room', 'not in a room', msg.t);
      case 'autonomy':
        return room ? this.onAutonomy(room, id, msg) : this.error(conn, 'no-room', 'not in a room', msg.t);
      case 'public':
        return room ? this.onPublic(room, id, msg) : this.error(conn, 'no-room', 'not in a room', msg.t);
      case 'start':
        return room ? this.onStart(room, id) : this.error(conn, 'no-room', 'not in a room', msg.t);
      case 'cmd':
        return this.onCmd(cl, room, id, msg);
      case 'hash':
        return room && this.onHash(room, id, msg);
      case 'chat':
        return room ? this.onChat(cl, room, id, msg) : this.error(conn, 'no-room', 'not in a room', msg.t);
      case 'over':
        return room && this.onOver(room, id);
      default:
        return this.error(conn, 'unknown', 'unknown message type', String(msg.t).slice(0, 16));
    }
  }

  onHello(cl, msg) {
    const conn = cl.conn;
    const name = cleanText(msg.name, LIMITS.name) || 'Player';
    const tok = typeof msg.token === 'string' && msg.token.length <= 64 ? msg.token : null;
    cl.sim = typeof msg.sim === 'string' ? msg.sim.slice(0, 64) : '';
    let id = tok ? this.ids.get(tok) : null;
    // the owner of a seat a computer covers: its identity may be gone (deleted when the computer took over); recreate
    // it bound to that room so the seat comes back below
    let claim = tok && (!id || !id.room) ? this.findClaim(tok) : null;
    const target = claim ? claim.room : id && id.room ? this.rooms.get(id.room) : null;
    if (target && target.state !== 'lobby' && target.sim !== cl.sim && !(id && cl.id === id)) {
      // a page with another simulation (reloaded after an update) would desync replaying this game: refuse, and go on
      // as a new player; the seat keeps waiting for a page that still runs the game's version
      const seated = claim || this.seatOf(target, tok) >= 0;
      this.send(conn, { t: 'error', code: 'version', msg: seated ? VERSION_MSG.resume : VERSION_MSG.watch, of: 'hello', room: target.id });
      id = null;
      claim = null;
    }
    if (claim && !id) {
      id = { token: tok, name, conn: null, room: claim.room.id };
      this.ids.set(tok, id);
    } else if (claim) id.room = claim.room.id;
    if (cl.id && cl.id !== id) {
      // a second hello on the same connection with another identity: let go of the old one first
      const old = cl.id;
      cl.id = null;
      if (old.conn === conn) this.detach(old);
    }
    if (id) {
      if (id.conn && id.conn !== conn) {
        const other = this.clients.get(id.conn);
        if (other) other.id = null;
        this.error(id.conn, 'replaced', 'this player connected from another page');
      }
      id.conn = conn;
    } else {
      id = { token: crypto.randomBytes(16).toString('base64url'), name, conn, room: null };
      this.ids.set(id.token, id);
    }
    cl.id = id;
    const room = id.room ? this.rooms.get(id.room) : null;
    if (room && room.state === 'lobby') {
      // lobby seats are freed on disconnect, so this is a duplicate hello on a live connection
      const li = this.seatOf(room, id.token);
      if (li >= 0 && name !== id.name) room.seats[li].name = name;
    }
    id.name = name;
    if (room && room.state === 'running') {
      const ci = room.seats.findIndex((s) => s.kind === 'ai' && s.claim === id.token);
      if (ci >= 0) this.reclaim(room, ci, id);
    }
    this.send(conn, { t: 'welcome', token: id.token, room: room ? room.id : null });
    if (!room) return;
    const li = this.seatOf(room, id.token);
    if (li >= 0 && room.seats[li].droppedAt != null) {
      room.seats[li].droppedAt = null;
      if (room.state === 'running') this.note(room, 'back', li);
    }
    this.checkEmpty(room);
    this.checkOver(room); // the owner may have reported `over` before they dropped
    this.broadcastRoom(room);
    if (room.state !== 'lobby') this.sendHistory(room, id);
  }

  /** Public rooms in the lobby (to join) and running (to watch). */
  onList(cl) {
    const rooms = [];
    const now = this.now();
    for (const r of this.rooms.values()) {
      if (!r.public || (r.state !== 'lobby' && r.state !== 'running')) continue;
      if (r.overs.size) continue; // already won or lost on a player's screen (it may wait for a dropped player's claim)
      rooms.push({
        id: r.id,
        name: r.name,
        map: r.map,
        tech: r.tech,
        // what a player who joins gets: a lobby without the host's choice turns Basic with a second human (7.3)
        auto: r.state === 'lobby' && !r.auto ? 'basic' : this.autoOf(r),
        state: r.state,
        seats: r.seats.length,
        humans: this.humans(r),
        open: r.state === 'lobby' ? r.seats.filter((s) => s.kind === 'open').length : 0,
        watchers: r.spectators.size,
        people: this.people(r),
        limit: this.peopleLimit(r),
        minutes: r.state === 'running' ? Math.floor((now - r.startedAt) / 60_000) : 0,
      });
    }
    this.send(cl.conn, { t: 'rooms', rooms });
  }

  onCreate(cl, id, msg) {
    const conn = cl.conn;
    const map = typeof msg.map === 'string' && has(MAP_INFO, msg.map) ? msg.map : null;
    if (!map) return this.error(conn, 'bad-map', 'unknown map', 'create');
    const old = id.room ? this.rooms.get(id.room) : null;
    if (old) this.removeMember(old, id);
    if (this.rooms.size >= LIMITS.rooms) return this.error(conn, 'too-many-rooms', 'the server is full, try again later', 'create');
    const rid = this.newRoomId();
    if (!rid) return this.error(conn, 'too-many-rooms', 'no room id available', 'create');
    const n = Math.min(LIMITS.seats, MAP_INFO[map].players);
    const room = {
      id: rid,
      name: cleanText(msg.name, LIMITS.roomName) || `${id.name}'s game`,
      host: 0,
      map,
      tech: 'classic', // the host picks Deep Tier in the lobby ('tech' message)
      auto: null, // the Autonomy setting ('autonomy' message); null: by the number of humans (autoOf)
      public: msg.public === true,
      sim: cl.sim, // the simulation version of the creator's page: every member must run the same one
      state: 'lobby',
      seats: Array.from({ length: n }, (_, i) => this.defaultSeat(i)),
      spectators: new Set(),
      createdAt: this.now(),
      startedAt: null,
      finishedAt: null,
      emptySince: null,
      setup: null,
      simSeatOf: null,
      n: 0,
      turns: [],
      pending: [],
      nextTurnAt: 0,
      hashes: new Map(),
      desynced: false,
      overs: new Set(),
    };
    Object.assign(room.seats[0], { kind: 'human', token: id.token, name: id.name });
    this.rooms.set(rid, room);
    id.room = rid;
    this.broadcastRoom(room);
  }

  onJoin(cl, id, msg) {
    const conn = cl.conn;
    const rid = typeof msg.room === 'string' ? msg.room.trim().toUpperCase().slice(0, 16) : '';
    const room = this.rooms.get(rid);
    if (!room) return this.error(conn, 'no-room', 'that game does not exist (any more)', 'join');
    if (id.room === rid) {
      // already in it: send the state again
      this.sendRoom(room, id);
      if (room.state !== 'lobby') this.sendHistory(room, id);
      return;
    }
    if (room.sim !== cl.sim) {
      return this.send(conn, { t: 'error', code: 'version', msg: room.state === 'lobby' ? VERSION_MSG.join : VERSION_MSG.watch, of: 'join', room: room.id });
    }
    if (this.people(room) >= this.peopleLimit(room)) return this.error(conn, 'full', 'this game is full', 'join');
    const open = room.state === 'lobby' ? room.seats.findIndex((s) => s.kind === 'open') : -1;
    const old = id.room ? this.rooms.get(id.room) : null;
    if (old) this.removeMember(old, id);
    if (open >= 0) {
      Object.assign(room.seats[open], { kind: 'human', token: id.token, name: id.name, ai: null, droppedAt: null, claim: null });
      this.fixColor(room, open);
    } else {
      room.spectators.add(id.token);
    }
    id.room = rid;
    room.emptySince = null;
    this.broadcastRoom(room);
    if (room.state !== 'lobby') this.sendHistory(room, id);
  }

  /**
   * Remove `id` from `room` (leave, or a lobby disconnect). In a running game a computer player takes the seat for
   * good (no claim: leaving on purpose is permanent).
   */
  removeMember(room, id) {
    if (id.room === room.id) id.room = null;
    room.spectators.delete(id.token);
    room.overs.delete(id.token);
    const li = this.seatOf(room, id.token);
    if (li >= 0) {
      const s = room.seats[li];
      if (room.state === 'running') {
        this.aiTakeover(room, li);
      } else if (room.state === 'lobby') {
        Object.assign(s, { kind: 'open', token: null, name: '', ai: null, droppedAt: null });
      } else {
        s.token = null; // finished: keep the seat as it was for the results
        s.droppedAt = null;
      }
      if (room.state === 'lobby' && room.host === li) {
        const next = room.seats.findIndex((x) => x.kind === 'human' && this.ids.get(x.token)?.conn);
        if (next >= 0) {
          room.host = next;
        } else {
          // promote a spectator into the freed seat, or close the room
          const tok = [...room.spectators].find((t) => this.ids.get(t)?.conn);
          if (tok) {
            room.spectators.delete(tok);
            Object.assign(s, { kind: 'human', token: tok, name: this.ids.get(tok).name, ai: null, droppedAt: null });
            this.fixColor(room, li);
          } else {
            return this.deleteRoom(room, 'empty');
          }
        }
      }
    }
    if (room.state === 'lobby' && !room.seats.some((x) => x.kind === 'human') && room.spectators.size === 0) {
      return this.deleteRoom(room, 'empty');
    }
    this.checkEmpty(room);
    if (room.state === 'running') this.checkOver(room);
    this.broadcastRoom(room);
  }

  /**
   * A computer player ('normal') takes lobby seat li of a running game. `hold`: the owner only lost the connection,
   * so the seat keeps their token in `claim` and comes back to them on their next hello (reclaim()).
   */
  aiTakeover(room, li, hold = false) {
    const s = room.seats[li];
    const tok = s.token;
    const id = tok ? this.ids.get(tok) : null;
    if (id && id.room === room.id) id.room = null;
    if (id && !id.conn) this.ids.delete(tok);
    if (!hold) room.overs.delete(tok); // a held seat keeps its owner's report: it still counts when they are back
    Object.assign(s, { kind: 'ai', token: null, ai: 'normal', claim: hold && tok ? tok : null, droppedAt: hold ? s.droppedAt : null });
    const c = { t: 'ai', seat: room.simSeatOf[li], level: 'normal' };
    if (hold) c.hold = true;
    room.pending.push([-1, c]);
  }

  /** The owner of a covered seat is back: the seat is human again and the computer lets go in the next turn. */
  reclaim(room, li, id) {
    const s = room.seats[li];
    Object.assign(s, { kind: 'human', token: id.token, ai: null, claim: null, droppedAt: null });
    id.room = room.id;
    room.spectators.delete(id.token);
    room.pending.push([-1, { t: 'human', seat: room.simSeatOf[li] }]);
    this.note(room, 'back', li);
  }

  deleteRoom(room, reason) {
    if (!this.rooms.has(room.id)) return;
    this.rooms.delete(room.id);
    if (this.store) this.store.remove(room.id);
    const toks = [...room.seats.filter((s) => s.kind === 'human').map((s) => s.token), ...room.spectators];
    for (const tok of toks) {
      const id = this.ids.get(tok);
      if (!id || id.room !== room.id) continue;
      id.room = null;
      if (id.conn) this.send(id.conn, { t: 'closed', room: room.id, reason });
      else this.ids.delete(tok);
    }
  }

  onSeat(room, id, msg) {
    const conn = id.conn;
    const err = (code, text) => this.error(conn, code, text, 'seat');
    if (room.state !== 'lobby') return err('not-lobby', 'the game has started');
    const li = msg.seat;
    if (!Number.isInteger(li) || li < 0 || li >= room.seats.length) return err('bad-seat', 'no such seat');
    const s = room.seats[li];
    const mine = s.kind === 'human' && s.token === id.token;
    const isHost = this.seatOf(room, id.token) === room.host;
    if (!isHost && !mine) return err('not-allowed', 'only the host can change other seats');
    const ch = {};
    if (has(msg, 'kind')) {
      if (!isHost) return err('not-allowed', 'only the host can change seat kinds');
      if (!['open', 'closed', 'ai'].includes(msg.kind)) return err('bad-kind', 'kind must be open, closed or ai');
      if (mine) return err('not-allowed', 'the host cannot give up their own seat');
      ch.kind = msg.kind;
    }
    if (has(msg, 'ai')) {
      if (!isHost) return err('not-allowed', 'only the host can set computer levels');
      if (!AI_LEVELS.includes(msg.ai)) return err('bad-ai', 'ai must be easy, normal or hard');
      if ((ch.kind ?? s.kind) !== 'ai') return err('bad-ai', 'not a computer seat');
      ch.ai = msg.ai;
    }
    if (has(msg, 'faction')) {
      if (!FACTION_IDS.includes(msg.faction)) return err('bad-faction', 'unknown faction');
      ch.faction = msg.faction;
    }
    if (has(msg, 'team')) {
      if (!Number.isInteger(msg.team) || msg.team < 0 || msg.team >= LIMITS.teams) return err('bad-team', 'team must be 0..7');
      ch.team = msg.team;
    }
    if (has(msg, 'color')) {
      if (!COLORS.includes(msg.color)) return err('bad-color', 'unknown colour');
      const kind = ch.kind ?? s.kind;
      const taken = room.seats.some((x, j) => j !== li && (x.kind === 'human' || x.kind === 'ai') && x.color === msg.color);
      if (taken && (kind === 'human' || kind === 'ai')) return err('color-taken', 'another player has that colour');
      ch.color = msg.color;
    }
    if (Object.keys(ch).length === 0) return;
    // a player moved out keeps watching: the head count does not change, so this only refuses a room already over it
    if (ch.kind && s.kind === 'human' && this.people(room) > this.peopleLimit(room)) return err('too-many-watchers', 'too many people are watching to move a player out');
    // apply
    if (ch.kind && s.kind === 'human') {
      // the host moved a player out of their seat: they keep watching
      room.spectators.add(s.token);
    }
    if (ch.kind) {
      s.token = null;
      s.droppedAt = null;
      s.kind = ch.kind;
      s.ai = ch.kind === 'ai' ? ch.ai || s.ai || 'normal' : null;
      s.name = ch.kind === 'ai' ? aiName(li, s.ai) : '';
    } else if (ch.ai) {
      s.ai = ch.ai;
      s.name = aiName(li, s.ai);
    }
    if (ch.faction) s.faction = ch.faction;
    if (has(ch, 'team')) s.team = ch.team;
    if (ch.color) s.color = ch.color;
    if (s.kind === 'ai' || s.kind === 'human') this.fixColor(room, li);
    this.broadcastRoom(room);
  }

  onMap(room, id, msg) {
    const conn = id.conn;
    if (room.state !== 'lobby') return this.error(conn, 'not-lobby', 'the game has started', 'map');
    if (this.seatOf(room, id.token) !== room.host) return this.error(conn, 'not-allowed', 'only the host can change the map', 'map');
    if (typeof msg.map !== 'string' || !has(MAP_INFO, msg.map)) return this.error(conn, 'bad-map', 'unknown map', 'map');
    const n = Math.min(LIMITS.seats, MAP_INFO[msg.map].players);
    if (n < room.seats.length) {
      const dropped = room.seats.slice(n);
      const kept = room.seats.slice(0, n);
      const hostSeat = room.seats[room.host];
      const humans = dropped.filter((s) => s.kind === 'human');
      // dropped humans move into open seats that remain, host first
      humans.sort((a, b) => (b === hostSeat) - (a === hostSeat));
      if (room.host >= n && !kept.some((s) => s.kind === 'open')) {
        return this.error(conn, 'host-seat', 'open a seat for yourself on the smaller map first', 'map');
      }
      if (this.people(room) > this.peopleLimit(room, msg.map)) {
        return this.error(conn, 'too-many-watchers', 'too many people for this map (its players + 1)', 'map');
      }
      for (const s of humans) {
        const j = kept.findIndex((x) => x.kind === 'open');
        if (j >= 0) {
          Object.assign(kept[j], { kind: 'human', token: s.token, name: s.name, faction: s.faction, team: s.team, ai: null, droppedAt: null, claim: null });
          if (s === hostSeat) room.host = j;
        } else {
          room.spectators.add(s.token);
        }
      }
      room.seats = kept;
      room.seats.forEach((s, j) => (s.kind === 'human' || s.kind === 'ai') && this.fixColor(room, j));
    } else {
      while (room.seats.length < n) room.seats.push(this.defaultSeat(room.seats.length));
    }
    room.map = msg.map;
    this.broadcastRoom(room);
  }

  /** Host, lobby: the tech setting, 'classic' or 'deep' (docs/ADVANCED.md 3.12); it goes into the game's setup. */
  onTech(room, id, msg) {
    const conn = id.conn;
    if (room.state !== 'lobby') return this.error(conn, 'not-lobby', 'the game has started', 'tech');
    if (this.seatOf(room, id.token) !== room.host) return this.error(conn, 'not-allowed', 'only the host can change this', 'tech');
    if (typeof msg.tech !== 'string' || !TECHS.includes(msg.tech)) return this.error(conn, 'bad-tech', 'unknown tech setting', 'tech');
    if (room.tech === msg.tech) return;
    room.tech = msg.tech;
    this.broadcastRoom(room);
  }

  /** Host, lobby: the Autonomy setting, 'off', 'basic', 'limited' or 'full' (docs/AUTOMATION.md 7.3); into the setup. */
  onAutonomy(room, id, msg) {
    const conn = id.conn;
    if (room.state !== 'lobby') return this.error(conn, 'not-lobby', 'the game has started', 'autonomy');
    if (this.seatOf(room, id.token) !== room.host) return this.error(conn, 'not-allowed', 'only the host can change this', 'autonomy');
    if (typeof msg.auto !== 'string' || !AUTO_SETTINGS.includes(msg.auto)) return this.error(conn, 'bad-auto', 'unknown Autonomy setting', 'autonomy');
    if (room.auto === msg.auto) return;
    room.auto = msg.auto;
    this.broadcastRoom(room);
  }

  /** Host, lobby: list the room publicly or not. */
  onPublic(room, id, msg) {
    const conn = id.conn;
    if (room.state !== 'lobby') return this.error(conn, 'not-lobby', 'the game has started', 'public');
    if (this.seatOf(room, id.token) !== room.host) return this.error(conn, 'not-allowed', 'only the host can change this', 'public');
    if (typeof msg.public !== 'boolean') return this.error(conn, 'bad-msg', 'public must be true or false', 'public');
    room.public = msg.public;
    this.broadcastRoom(room);
  }

  onStart(room, id) {
    const conn = id.conn;
    const err = (code, text) => this.error(conn, code, text, 'start');
    if (room.state !== 'lobby') return err('not-lobby', 'the game has already started');
    if (this.seatOf(room, id.token) !== room.host) return err('not-allowed', 'only the host can start');
    const filled = room.seats.map((s, li) => [s, li]).filter(([s]) => s.kind === 'human' || s.kind === 'ai');
    if (filled.length < 2) return err('too-few', 'at least 2 players (human or computer) are needed');
    if (new Set(filled.map(([s]) => s.team)).size < 2) return err('one-team', 'at least 2 teams are needed');
    room.simSeatOf = room.seats.map(() => -1);
    filled.forEach(([, li], i) => (room.simSeatOf[li] = i));
    room.setup = {
      seed: Math.floor(this.random() * 0x80000000) & 0x7fffffff,
      map: room.map,
      players: filled.map(([s]) => ({ name: s.name, faction: s.faction, team: s.team, color: s.color, ai: s.kind === 'ai' ? s.ai : null })),
      // absent = Classic, so a Classic game's setup is exactly what it was before the setting existed
      ...(room.tech === 'deep' ? { tech: 'deep' } : {}),
      auto: this.autoOf(room), // the Autonomy setting (docs/AUTOMATION.md 7.3): the sim caps the level by it
    };
    room.state = 'running';
    room.startedAt = this.now();
    room.nextTurnAt = room.startedAt + TURN_MS;
    room.n = 0;
    room.turns = [];
    room.pending = [];
    this.broadcastRoom(room);
    this.persist(room);
    for (const [m] of this.members(room)) {
      this.send(m.conn, { t: 'start', setup: room.setup, seat: this.simSeat(room, m.token), turnMs: TURN_MS, ticksPerTurn: TICKS_PER_TURN });
    }
  }

  closeTurn(room) {
    const n = room.n++;
    const c = room.pending;
    room.pending = [];
    if (c.length) room.turns.push([n, c]);
    if (this.store) this.store.appendTurn(room.id, n, c); // before it is sent: a client never runs a turn the log lacks
    this.broadcast(room, { t: 'turn', n, c });
  }

  onCmd(cl, room, id, msg) {
    const conn = cl.conn;
    // token bucket: LIMITS.cmdPerSec per second, burst of the same size
    const now = this.now();
    cl.cmdTokens = Math.min(LIMITS.cmdPerSec, cl.cmdTokens + ((now - cl.cmdAt) * LIMITS.cmdPerSec) / 1000);
    cl.cmdAt = now;
    if (!room || room.state !== 'running') return this.error(conn, 'not-running', 'no game is running', 'cmd');
    const li = this.seatOf(room, id.token);
    if (li < 0) return this.error(conn, 'not-player', 'spectators cannot give orders', 'cmd');
    if (cl.cmdTokens < 1) {
      if (now - cl.rateWarnAt >= 1000) {
        cl.rateWarnAt = now;
        this.error(conn, 'rate', 'too many commands', 'cmd');
      }
      return;
    }
    cl.cmdTokens -= 1;
    const c = msg.c;
    if (!isObj(c) || typeof c.t !== 'string' || c.t.length > 16 || SYSTEM_CMDS.includes(c.t)) return this.error(conn, 'bad-cmd', 'bad command', 'cmd');
    let size;
    try {
      size = JSON.stringify(c).length;
    } catch {
      return this.error(conn, 'bad-cmd', 'bad command', 'cmd');
    }
    if (size > LIMITS.cmdBytes) return this.error(conn, 'bad-cmd', 'command too large', 'cmd');
    // Base Autonomy only as far as the room's setting allows (docs/AUTOMATION.md 7.3): Off refuses every level, Add
    // funds and Take spare workers; Basic allows Upkeep, Limited also Defend, Full everything (and the Surplus switch,
    // phase A4). Switching off is always
    // allowed, and the sim checks the same rule (setup.auto)
    if (c.t === 'auto' || c.t === 'fund') {
      const max = AUTO_MAX[this.autoOf(room)] ?? 0;
      if ((c.t === 'fund' && max === 0) || (c.t === 'auto' && ((c.take && max === 0) || (Number.isInteger(c.lv) && c.lv > max) || (c.surplus !== undefined && max < 3)))) {
        return this.error(conn, 'not-allowed', 'Autonomy is limited in this game', 'cmd');
      }
    }
    room.pending.push([room.simSeatOf[li], c]);
  }

  onHash(room, id, msg) {
    if (room.state !== 'running' && room.state !== 'finished') return;
    const li = this.seatOf(room, id.token);
    if (li < 0) return; // only seated players are compared
    const { n, h } = msg;
    if (!Number.isInteger(n) || n < 0 || n >= room.n) return;
    if (!((typeof h === 'number' && Number.isFinite(h)) || (typeof h === 'string' && h.length <= 64))) return;
    let e = room.hashes.get(n);
    if (!e) {
      e = { h, seats: new Set() };
      room.hashes.set(n, e);
      while (room.hashes.size > LIMITS.hashKeep) room.hashes.delete(room.hashes.keys().next().value);
    }
    e.seats.add(li);
    if (e.h !== h && !room.desynced) {
      room.desynced = true;
      room.dirty = true;
      this.log(`rift: desync in room ${room.id} at turn ${n}`);
      this.broadcast(room, { t: 'desync', n });
    }
  }

  onChat(cl, room, id, msg) {
    const now = this.now();
    cl.chatTokens = Math.min(LIMITS.chatBurst, cl.chatTokens + (now - cl.chatAt) / 1000);
    cl.chatAt = now;
    const text = cleanText(msg.text, LIMITS.chat);
    if (!text) return;
    if (cl.chatTokens < 1) return this.error(cl.conn, 'rate', 'slow down', 'chat');
    cl.chatTokens -= 1;
    const li = this.seatOf(room, id.token);
    const seat = li < 0 ? -1 : room.state === 'lobby' ? li : room.simSeatOf[li];
    const m = { t: 'chat', name: id.name, seat, text };
    // a watcher of a running game talks to the other watchers only: players never see what they say
    if (li < 0 && room.state === 'running') {
      for (const [w, wl] of this.members(room)) if (wl < 0) this.send(w.conn, m);
      return;
    }
    this.broadcast(room, m);
  }

  onOver(room, id) {
    if (room.state !== 'running' || this.seatOf(room, id.token) < 0) return;
    room.overs.add(id.token);
    room.dirty = true;
    this.checkOver(room);
  }

  /**
   * Finish the game once every connected seated human has reported `over`. The server cannot check that report, so
   * while a seat waits for its owner (dropped, or covered by a computer) the game keeps running: the owner can still
   * come back, and then reports `over` too if the game really ended. Otherwise the room ends when it empties.
   */
  checkOver(room) {
    if (room.state !== 'running' || room.overs.size === 0 || this.claimable(room)) return;
    const live = this.members(room).filter(([, li]) => li >= 0 && room.seats[li].droppedAt == null);
    if (live.length === 0 || !live.every(([m]) => room.overs.has(m.token))) return;
    if (room.pending.length) this.closeTurn(room); // deliver what was queued (e.g. an AI takeover)
    room.state = 'finished';
    if (this.store) this.store.remove(room.id); // a finished game is not restored
    for (const s of room.seats) s.claim = null; // nothing left to come back to
    room.finishedAt = this.now();
    this.broadcastRoom(room);
  }
}
