// Sessions drive the simulation. LocalSession: single player (speed, pause). NetSession: server-paced lockstep.
// Both expose: game, seat, send(cmd), update(dtMs) -> alpha, drainEvents(), paused, over.
import { createGame, step, applyCommand, hashGame } from '../sim/game.js';
import { DT_MS } from '../sim/math.js';

const MAX_STEPS_PER_FRAME = 8;

/**
 * Build id of this bundle: the `?v=<hash>` cache-buster that build.mjs writes into index.html for app.js (5.6). Node
 * tests and unbundled runs get 'dev'. A saved battle from another build is not resumed (the simulation may differ).
 */
export const BUILD_ID = (() => {
  try { return new URL(import.meta.url).searchParams.get('v') || 'dev'; } catch { return 'dev'; }
})();

/**
 * Simulation version of this bundle: a hash of src/sim and this file (NetSession's turn loop) that build.mjs defines as
 * __RIFT_SIM__ ('dev' unbundled). Sent
 * in hello: an online game only takes pages with the version it was created with (DESIGN.md §3, "Versions").
 */
export const SIM_VERSION = typeof __RIFT_SIM__ === 'string' ? __RIFT_SIM__ : 'dev';

export class LocalSession {
  constructor(setup, seat) {
    this.setup = setup;
    this.seat = seat;
    this.game = createGame(setup);
    this.pending = [];
    this.sysq = []; // system commands (seat -1): their own queue, accepted while paused (5.3)
    this.speed = 1;
    this.paused = false;
    this.acc = 0;
    this.events = [];
    this.log = []; // [tick, seat, cmd] for replays and resuming
    this.online = false;
  }
  send(cmd) {
    if (!this.paused) this.pending.push(cmd);
  }
  /** Queue a system command (spawn, grant): applied with seat -1 before the next tick that runs, and logged. */
  system(cmd) {
    if (cmd && typeof cmd === 'object') this.sysq.push(cmd);
  }
  /** Run one tick now: queued system commands, then the player's commands, then the step. Ignores pause and speed. */
  tick() {
    const g = this.game;
    if (g.over) return;
    // step() starts by clearing game.events: keep what the commands said (a refusal's err, salvage, aiTakeover)
    const k = g.events.length;
    for (const c of this.sysq) {
      applyCommand(g, -1, c);
      this.log.push([g.tick, -1, c]);
    }
    this.sysq.length = 0;
    for (const c of this.pending) {
      applyCommand(g, this.seat, c);
      this.log.push([g.tick, this.seat, c]);
    }
    this.pending.length = 0;
    for (let i = k; i < g.events.length; i++) this.events.push(g.events[i]);
    step(g);
    for (const ev of g.events) this.events.push(ev);
  }
  update(dt) {
    if (this.paused || this.game.over) return this.game.over ? 1 : this.acc / DT_MS;
    this.acc += Math.min(dt, 250) * this.speed;
    let n = 0;
    while (this.acc >= DT_MS && n < MAX_STEPS_PER_FRAME) {
      this.tick();
      this.acc -= DT_MS;
      n++;
      if (this.game.over) break;
    }
    if (n === MAX_STEPS_PER_FRAME) this.acc = Math.min(this.acc, DT_MS);
    return Math.min(1, this.acc / DT_MS);
  }
  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
  replay() {
    return { setup: this.setup, seat: this.seat, log: this.log, ticks: this.game.tick };
  }
  /**
   * The battle-in-progress entry of 5.6: replay() plus the state hash and the build id. `extra` is copied in as is
   * (the campaign controller adds its own fields, e.g. the tutorial step). Plain JSON.
   * `sysq` holds system commands queued but not applied yet (sent while paused, or between the frame that queued them
   * and the next tick): the tutorial or director state saved next to it already counts them as sent, so resume()
   * queues them again and they are applied before the next tick, as they would have been.
   */
  snapshot(extra = {}) {
    return { ...extra, ...this.replay(), log: this.log.slice(), sysq: this.sysq.slice(), hash: hashGame(this.game), build: BUILD_ID };
  }

  /**
   * Why a stored battle cannot be resumed, or null if it can: 'bad' (malformed), 'build' (another build id).
   * The hash is checked by resume() after the rebuild ('hash').
   */
  static resumeProblem(rep, build = BUILD_ID) {
    if (!rep || typeof rep !== 'object' || !rep.setup || !Array.isArray(rep.log) || !Number.isInteger(rep.ticks) || rep.ticks < 0) return 'bad';
    if (rep.sysq !== undefined && (!Array.isArray(rep.sysq) || rep.sysq.some((c) => !c || typeof c !== 'object'))) return 'bad';
    if (rep.build !== build) return 'build';
    return null;
  }

  /**
   * Rebuild a battle from a stored entry (5.6): create the game from `setup`, apply the log entries at their ticks
   * without rendering, check the hash at `ticks`. Runs in slices of ~30 ms (onProgress(fraction) after each) so a
   * browser stays responsive; `opts.slice = 0` runs it in one go (tests).
   * Resolves { ok: true, session } with a normal LocalSession, paused, holding the old log and the stored system
   * queue (`sysq`, applied before its next tick); or { ok: false, reason }
   * with reason 'bad' | 'build' | 'hash'. The caller restarts the battle from its briefing on a failure.
   */
  static async resume(rep, onProgress, opts = {}) {
    const why = LocalSession.resumeProblem(rep, opts.build ?? BUILD_ID);
    if (why) return { ok: false, reason: why };
    let s;
    try { s = new LocalSession(rep.setup, rep.seat); } catch { return { ok: false, reason: 'bad' }; }
    const g = s.game;
    const log = rep.log;
    let ix = 0;
    const slice = opts.slice ?? 30;
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    while (g.tick < rep.ticks && !g.over) {
      const t0 = now();
      while (g.tick < rep.ticks && !g.over) {
        while (ix < log.length && log[ix][0] < g.tick) ix++; // entries for ticks already run: cannot happen in a sane log
        while (ix < log.length && log[ix][0] === g.tick) {
          applyCommand(g, log[ix][1], log[ix][2]);
          ix++;
        }
        step(g);
        if (slice && now() - t0 > slice) break;
      }
      if (onProgress) onProgress(Math.min(1, g.tick / Math.max(1, rep.ticks)));
      if (slice) await new Promise((r) => setTimeout(r, 0));
    }
    if (g.tick !== rep.ticks || (rep.hash !== undefined && hashGame(g) !== rep.hash)) return { ok: false, reason: 'hash' };
    s.log = log.slice(0, ix);
    s.sysq = rep.sysq ? rep.sysq.slice() : [];
    s.paused = true;
    s.events = [];
    return { ok: true, session: s };
  }
}

/** Plays back a recorded LocalSession log (spectator view). */
export class ReplaySession extends LocalSession {
  constructor(rep) {
    super(rep.setup, -1);
    this.rep = rep;
    this.ix = 0;
    this.watchSeat = rep.seat;
  }
  send() {}
  update(dt) {
    if (this.paused || this.game.over) return 1;
    this.acc += Math.min(dt, 250) * this.speed;
    let n = 0;
    while (this.acc >= DT_MS && n < MAX_STEPS_PER_FRAME * 4) {
      const log = this.rep.log;
      while (this.ix < log.length && log[this.ix][0] === this.game.tick) {
        applyCommand(this.game, log[this.ix][1], log[this.ix][2]);
        this.ix++;
      }
      step(this.game);
      for (const ev of this.game.events) this.events.push(ev);
      this.acc -= DT_MS;
      n++;
      if (this.game.over) break;
    }
    return Math.min(1, this.acc / DT_MS);
  }
}

/**
 * Online lockstep. The server sends {t:'turn', n, c:[[seat, cmd]...]} every turnMs; each turn = ticksPerTurn ticks.
 * We never simulate past the last received turn; when behind, we catch up several turns per frame.
 */
export class NetSession {
  constructor(net, start) {
    this.net = net;
    this.online = true;
    this.setup = start.setup;
    this.seat = start.seat;
    this.turnMs = start.turnMs || 100;
    this.tpt = start.ticksPerTurn || 2;
    this.game = createGame(start.setup);
    this.turns = new Map(); // n -> commands
    this.nextTurn = 0; // next turn to apply (the server numbers turns from 0)
    this.lastTurn = -1; // highest turn received
    this.tickInTurn = 0; // ticks already run of the current turn (0 = commands not applied yet)
    this.acc = 0;
    this.events = [];
    this.paused = false;
    this.speed = 1;
    this.reported = false;
    this.catchingUp = false;
  }

  /** feed a history message (rejoin / late load): turns = [[n, c], ...], n = current turn */
  loadHistory(h) {
    for (const [n, c] of h.turns) this.turns.set(n, c);
    this.lastTurn = Math.max(this.lastTurn, (h.n || 0) - 1); // h.n = turns closed so far
    this.catchingUp = this.lastTurn - this.nextTurn > 20;
  }

  onTurn(msg) {
    if (msg.c && msg.c.length) this.turns.set(msg.n, msg.c);
    if (msg.n > this.lastTurn) this.lastTurn = msg.n;
  }

  send(cmd) {
    if (this.seat < 0) return;
    this.net.send({ t: 'cmd', c: cmd });
  }

  runTick() {
    const g = this.game;
    if (this.tickInTurn === 0) {
      const cmds = this.turns.get(this.nextTurn);
      if (cmds) {
        // step() starts by clearing game.events: keep what the commands said (aiTakeover, aiRelease, a refusal's
        // err for its own seat, salvage); the HUD filters by owner
        const k = g.events.length;
        for (const [seat, c] of cmds) applyCommand(g, seat, c);
        for (let i = k; i < g.events.length; i++) this.events.push(g.events[i]);
        this.turns.delete(this.nextTurn);
      }
    }
    step(g);
    for (const ev of g.events) this.events.push(ev);
    this.tickInTurn++;
    if (this.tickInTurn >= this.tpt) {
      const n = this.nextTurn;
      this.tickInTurn = 0;
      this.nextTurn++;
      if (n > 0 && n % 50 === 0) this.net.send({ t: 'hash', n, h: hashGame(g) });
    }
    if (g.over && !this.reported) {
      this.reported = true;
      this.net.send({ t: 'over', winner: g.winner });
    }
  }

  availableTicks() {
    return (this.lastTurn - this.nextTurn + 1) * this.tpt - this.tickInTurn;
  }

  /** run the history headless in slices; calls onProgress(fraction); resolves when caught up */
  async fastForward(onProgress) {
    const total = this.availableTicks();
    while (this.availableTicks() > this.tpt * 2 && !this.game.over) {
      const t0 = performance.now();
      while (this.availableTicks() > this.tpt * 2 && performance.now() - t0 < 30) this.runTick();
      onProgress && onProgress(1 - this.availableTicks() / Math.max(1, total));
      await new Promise((r) => setTimeout(r, 0));
    }
    this.events = [];
    this.catchingUp = false;
  }

  update(dt) {
    if (this.game.over) return 1;
    const avail = this.availableTicks();
    this.acc += Math.min(dt, 250);
    let n = 0;
    // behind by more than ~2 turns: catch up faster
    const extra = avail > this.tpt * 3 ? Math.min(avail - this.tpt * 2, 20) : 0;
    while (n < extra && this.availableTicks() > 0) { this.runTick(); n++; }
    while (this.acc >= DT_MS && this.availableTicks() > 0 && n < MAX_STEPS_PER_FRAME + extra) {
      this.runTick();
      this.acc -= DT_MS;
      n++;
    }
    if (this.availableTicks() <= 0) this.acc = Math.min(this.acc, DT_MS); // starved: wait for the server
    return Math.min(1, this.acc / DT_MS);
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
}

/** Reconnecting WebSocket client with a message handler. */
export class Net {
  constructor(url, onMsg, onState) {
    this.url = url;
    this.onMsg = onMsg;
    this.onState = onState || (() => {});
    this.queue = [];
    this.closed = false;
    this.retry = 0;
    this.connect();
  }
  connect() {
    if (this.closed) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onState('open');
      for (const m of this.queue) ws.send(JSON.stringify(m));
      this.queue = [];
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      this.onMsg(m);
    };
    ws.onclose = () => {
      this.onState('closed');
      if (this.closed) return;
      const delay = Math.min(5000, 300 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
    ws.onerror = () => {};
  }
  send(m) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
    else if (m.t !== 'cmd' && m.t !== 'hash') this.queue.push(m);
  }
  close() {
    this.closed = true;
    if (this.ws) this.ws.close();
  }
}
