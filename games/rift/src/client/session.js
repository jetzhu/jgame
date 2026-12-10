// Sessions drive the simulation. LocalSession: single player (speed, pause). NetSession: server-paced lockstep.
// Both expose: game, seat, send(cmd), update(dtMs) -> alpha, drainEvents(), paused, over.
import { createGame, step, applyCommand, hashGame } from '../sim/game.js';
import { DT_MS } from '../sim/math.js';

const MAX_STEPS_PER_FRAME = 8;

export class LocalSession {
  constructor(setup, seat) {
    this.setup = setup;
    this.seat = seat;
    this.game = createGame(setup);
    this.pending = [];
    this.speed = 1;
    this.paused = false;
    this.acc = 0;
    this.events = [];
    this.log = []; // [tick, seat, cmd] for replays
    this.online = false;
  }
  send(cmd) {
    if (!this.paused) this.pending.push(cmd);
  }
  update(dt) {
    if (this.paused || this.game.over) return this.game.over ? 1 : this.acc / DT_MS;
    this.acc += Math.min(dt, 250) * this.speed;
    let n = 0;
    while (this.acc >= DT_MS && n < MAX_STEPS_PER_FRAME) {
      for (const c of this.pending) {
        applyCommand(this.game, this.seat, c);
        this.log.push([this.game.tick, this.seat, c]);
      }
      this.pending.length = 0;
      const before = this.game.events.length;
      step(this.game);
      for (const ev of this.game.events) this.events.push(ev);
      void before;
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
        for (const [seat, c] of cmds) applyCommand(g, seat, c);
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
