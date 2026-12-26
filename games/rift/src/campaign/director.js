// In-battle story director (docs/CAMPAIGN.md 5.5, 8.5). Pure: no DOM, no clock of its own, no Math.random. It only
// reads the game; what it decides comes back as data (lines to show, system commands to send).
//
//   const d = createDirector({ script, seat, seed, banks, comms, storyMinMs });
//   const { lines, cmds, log } = d.update(game, events, visible, nowMs);
//
// - script: scenario.client.script, entries { id, when: { k, sec, tag, type, seat, n, pct }, say: [speaker, text] |
//   bank: id, pri: 'story' | 'event' | 'tip', once (default true), do: [systemCmd] }.
// - seat: the commander's seat. seed: the battle seed (often negative). banks: story.js BANKS.
// - comms: 'all' | 'story' (hides tip and event lines) | 'off' (hides every line). Hidden lines still go to `log`.
// - visible(x, y, ent?): the client's vision of the commander (world sub-tile coords; with the entity, false for an
//   enemy lying low that the commander's side has not detected, H1). nowMs: the ANIMATION clock (it
//   stops while paused, so lines freeze with the picture).
// - update() is meant to run about four times a second and on every batch of events (pass [] when there are none).
//   Returns lines that become visible NOW ({ id, speaker, text, pri, slot: 'radio' | 'tip', ms }), system commands
//   of the lines that fired (`do`, sent through session.system()), and every line that fired (for the comms log).
//
// Queue (5.5): one radio line at a time. Story lines are never dropped and go first. At most 3 event lines wait; an
// event line older than 20 s is dropped. Two event lines of the same trigger kind are at least 25 s apart (a line
// held back by that rule is not used up: it fires when the gap has passed, if its condition still holds). A line
// stays 4 s + 45 ms per character. Tips have their own slot with the same timing, so they never push a story line.
// storyMinMs (touch: 12 s, 8.5) holds the slot for at least that long after a story line, matching the touch story
// card that stays until it is tapped (dismiss()) or that time has passed, so the next line never replaces it early.
//
// setStoryMinMs(ms) changes that hold from the next line (a hybrid device switching between touch and the mouse).
// hold(b, nowMs, slot) pauses the timer of the line on show in a slot ('radio' or 'tip') while the touch message lane
// shows something more important (docs/TOUCH.md 5.1, 7.1): a held line runs late rather than being cut short.
//
// say(line, nowMs) queues an ad-hoc line (the tutorial's step lines and failsafe lines use it).
// snapshot(nowMs) / createDirector({ ..., restore }) carry the fired ids across a resumed battle, so story lines that
// were already shown do not play again, and the lines not yet shown (story and tip lines waiting, plus the radio line
// on show: pause freezes it, so it is shown again in full) come back queued, so a story line is never lost. Waiting
// event lines are not saved (they may be dropped anyway).
//
// Chapter 2's trigger kinds (docs/CHAPTER2.md 6.3, 11.6 C3), read from the sim's own state, so a resumed battle sees
// the same: met { tag } (an enemy mechanic met in this battle: sim/goal.js eventTags over the events passed to
// update), goalLeft { n } (the goal's targets left are n or fewer, after at least one fell), goalTime { sec } (a
// survive goal has sec seconds or fewer left), tagHp { tag, pct } (a tagged group of the commander, e.g. Patience,
// below pct % of its health) and tagLost { tag } (one of them destroyed). Chapter 1's scripts use none of them, so
// its battles run exactly as before. With a `visible` function, `met` counts only events the commander could see
// (perceived()); without one (headless tests), every event.
import { TYPES } from '../sim/data.js';
import { eventTags, goalState, taggedHp } from '../sim/goal.js';

export const TPS = 20;
export const EVENT_MAX = 3;
export const EVENT_TTL = 20000;
export const KIND_GAP = 25000;
export const REFIRE_GAP = 25000; // a repeatable entry (once: false) fires at most this often
export const BASE_HIT_TICKS = 2 * TPS;
const PRI_RANK = { story: 0, event: 1, tip: 2 };

/** How long a line stays on screen, in ms of the animation clock. */
export const lineMs = (text) => 4000 + 45 * String(text || '').length;

/** Variant of a line bank for the n-th firing of an entry: ((seed >>> 0) + n) % size (5.5). */
export function bankPick(seed, n, size) {
  if (!size) return -1;
  return ((seed >>> 0) + n) % size;
}

const isStructure = (e) => TYPES[e.t] && TYPES[e.t].kind === 'building';
const hasTag = (e, tag) => {
  const T = TYPES[e.t];
  if (!T) return false;
  if (tag === 'air') return !!T.air;
  return T.tags.includes(tag);
};

/**
 * Chapter 2's `met`: an event the commander could perceive, by the vision given to update(): its source (the shooter or
 * caster, as `visible(x, y, ent)` sees it, so an enemy lying low that nobody has detected does not count) or where it
 * lands (a shot's target, a cast's point). Fog and far-off fights meet nothing (C3 review).
 */
export function perceived(game, ev, visible) {
  if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return true;
  const src = Number.isInteger(ev.id) ? game.byId.get(ev.id) : null;
  if (visible(ev.x, ev.y, src && !src.dead ? src : undefined)) return true;
  return Number.isFinite(ev.tx) && Number.isFinite(ev.ty) && !!visible(ev.tx, ev.ty);
}

export function createDirector({ script = [], seat = 0, seed = 0, banks = {}, comms = 'all', restore = null, storyMinMs = 0 } = {}) {
  const entries = (Array.isArray(script) ? script : []).filter((e) => e && e.id && e.when && e.when.k);
  const fired = new Map(); // id -> times fired
  const lastFire = new Map(); // id -> nowMs of the last firing
  const kindLast = new Map(); // trigger kind -> nowMs of the last event line
  const seenIds = new Map(); // sighted entry id -> Set of entity ids already announced
  const counts = { built: {}, trained: {}, hubDown: new Map() }; // event counters for the commander
  let maxEnemy = -1; // the most finished enemy structures seen at once (structuresLeft only fires after a drop)
  const met = new Set(); // Chapter 2: the enemy mechanics met in this battle (met)
  const usesMet = entries.some((e) => e.when.k === 'met');
  const queue = []; // radio lines waiting: { line, at }
  const tipq = [];
  let showing = null; // { line, until }
  let tipShowing = null;
  let mode = comms;
  const heldAt = { radio: null, tip: null }; // nowMs when the slot's timer was paused (hold), or null
  const sayLog = []; // ad-hoc lines, reported in the next update's log
  if (restore && Array.isArray(restore.fired)) for (const [id, n] of restore.fired) fired.set(id, n | 0);
  if (restore && Array.isArray(restore.met)) for (const t of restore.met) if (typeof t === 'string') met.add(t); // Chapter 2
  if (restore && Array.isArray(restore.pending)) {
    for (const p of restore.pending) {
      if (!p || typeof p.text !== 'string') continue;
      const line = mk(String(p.id || 'say'), p.speaker, p.text, p.pri, p.kind ?? null);
      (line.slot === 'tip' ? tipq : queue).push({ line, at: 0 });
    }
  }

  const enemySeats = (game) => {
    const me = game.players[seat];
    return new Set(game.players.filter((p) => !me || p.team !== me.team).map((p) => p.seat));
  };

  function lineOf(entry) {
    const n = fired.get(entry.id) || 0;
    if (Array.isArray(entry.say)) return [entry.say[0], entry.say[1]];
    const bank = banks[entry.bank];
    if (!Array.isArray(bank) || !bank.length) return null;
    const l = bank[bankPick(seed, n, bank.length)];
    return l ? [l[0], l[1]] : null;
  }

  function cond(game, e, enemies, visible) {
    const w = e.when;
    const g = game;
    switch (w.k) {
      case 'start': return g.tick >= (w.sec ?? 3) * TPS;
      case 'time': return g.tick >= (w.sec | 0) * TPS;
      case 'sighted': {
        const seen = seenIds.get(e.id) || new Set();
        for (const x of g.ents) {
          if (x.dead || x.inside || x.owner < 0 || !enemies.has(x.owner) || seen.has(x.id)) continue;
          if (w.tag && !hasTag(x, w.tag)) continue;
          if (w.type && x.t !== w.type) continue;
          if (visible && visible(x.x, x.y, x)) return { ent: x.id };
        }
        return false;
      }
      case 'baseHit': {
        const s = w.seat ?? seat;
        for (const x of g.ents) {
          if (x.dead || x.owner !== s || !isStructure(x) || !x.done) continue;
          if (g.tick - x.lastHit <= BASE_HIT_TICKS && x.lastHit >= 0) return true;
        }
        return false;
      }
      case 'built':
      case 'trained': {
        // 5.5 "events and an entity count": a matching event of the commander must have happened in this battle
        // (so a starting kit alone never fires a line), and the count is the larger of the events seen and the
        // commander's live entities of the type (finished, for structures). The entity count includes what the
        // battle started with (the starting Command Yard counts toward `built f_hub n: 2`) and survives a resume,
        // where the event counters start again from zero.
        const c = counts[w.k];
        const n = w.n ?? 1;
        const evs = w.type ? (c[w.type] || 0) : Object.values(c).reduce((a, b) => a + b, 0);
        if (evs < 1) return false;
        if (evs >= n) return true;
        let ents = 0;
        for (const x of g.ents) {
          if (x.dead || x.owner !== seat || (w.type && x.t !== w.type)) continue;
          const st = isStructure(x);
          if (w.k === 'built' ? !st || !x.done : st) continue;
          ents++;
        }
        return ents >= n;
      }
      case 'hubDown': {
        let n = 0;
        for (const [owner, k] of counts.hubDown) if (w.seat !== undefined ? owner === w.seat : enemies.has(owner)) n += k;
        return n > (fired.get(e.id) || 0);
      }
      case 'structuresLeft': {
        let n = 0;
        for (const x of g.ents) if (!x.dead && x.owner >= 0 && enemies.has(x.owner) && isStructure(x) && x.done) n++;
        return n <= (w.n | 0) && n < maxEnemy;
      }
      case 'hubHp': {
        const s = w.seat ?? seat;
        const pct = w.pct ?? 40;
        for (const x of g.ents) {
          if (x.dead || x.owner !== s || !x.done || !hasTag(x, 'hub')) continue;
          if (x.hp * 100 < pct * TYPES[x.t].hp) return true;
        }
        return false;
      }
      case 'defeat': {
        if (w.seat !== undefined) return !!g.players[w.seat] && !g.players[w.seat].alive;
        for (const p of g.players) if (enemies.has(p.seat) && !p.alive) return true;
        return false;
      }
      case 'met': return met.has(w.tag);
      case 'goalLeft': {
        const gs = g.goal ? goalState(g) : null;
        return !!gs && gs.targets > 0 && gs.targetsLeft < gs.targets && gs.targetsLeft <= (w.n | 0);
      }
      case 'goalTime': {
        const gs = g.goal ? goalState(g) : null;
        return !!gs && gs.k === 'survive' && !gs.done && gs.at > 0 && gs.left <= (w.sec | 0) * TPS;
      }
      case 'tagHp': case 'tagLost': {
        if (!g.tags || !g.tags[w.tag]) return false;
        const t = taggedHp(g)[w.tag];
        if (!t || !t.n) return false;
        return w.k === 'tagLost' ? t.alive < t.n : t.alive > 0 && t.pct < (w.pct ?? 50);
      }
      default: return false;
    }
  }

  function enqueue(line, now, out) {
    out.log.push(line);
    if (mode === 'off') return;
    if (mode === 'story' && line.pri !== 'story') return;
    if (line.slot === 'tip') { tipq.push({ line, at: now }); return; }
    if (line.pri === 'event') {
      const waiting = queue.filter((q) => q.line.pri === 'event');
      if (waiting.length >= EVENT_MAX) queue.splice(queue.indexOf(waiting[0]), 1);
    }
    queue.push({ line, at: now });
  }

  /** a held slot's line does not age: push its end out by the time held so far */
  function sync(now) {
    if (now === undefined) return;
    if (heldAt.radio !== null) { if (showing) showing.until += now - heldAt.radio; heldAt.radio = now; }
    if (heldAt.tip !== null) { if (tipShowing) tipShowing.until += now - heldAt.tip; heldAt.tip = now; }
  }

  function release(now, out) {
    sync(now);
    // drop stale event lines
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].line.pri === 'event' && now - queue[i].at > EVENT_TTL) queue.splice(i, 1);
    if (!showing || now >= showing.until) {
      showing = null;
      if (queue.length) {
        let best = 0;
        for (let i = 1; i < queue.length; i++) if (PRI_RANK[queue[i].line.pri] < PRI_RANK[queue[best].line.pri]) best = i;
        const { line } = queue.splice(best, 1)[0];
        showing = { line, until: now + (line.pri === 'story' ? Math.max(line.ms, storyMinMs) : line.ms) };
        out.lines.push(line);
      }
    }
    if (!tipShowing || now >= tipShowing.until) {
      tipShowing = null;
      if (tipq.length) {
        const { line } = tipq.shift();
        tipShowing = { line, until: now + line.ms };
        out.lines.push(line);
      }
    }
  }

  function mk(id, speaker, text, pri = 'story', kind = null) {
    const p = PRI_RANK[pri] !== undefined ? pri : 'event';
    return { id, speaker, text, pri: p, slot: p === 'tip' ? 'tip' : 'radio', ms: lineMs(text), kind };
  }

  return {
    /** Chapter 2: the enemy mechanics met so far in this battle (a Deep Tier battle or a script with `met`) */
    get met() { return met; },
    get comms() { return mode; },
    setComms(m) { mode = m; },
    /** The touch story card's minimum time (TOUCH_STORY_MS on touch, 0 with the mouse), from the next line on. */
    setStoryMinMs(ms) { storyMinMs = Math.max(0, Number(ms) || 0); },
    /** Pause (true) or resume (false) the timer of the line on show in a slot ('radio' | 'tip'). */
    hold(b, now = 0, slot = 'radio') {
      const s = slot === 'tip' ? 'tip' : 'radio';
      const cur = s === 'tip' ? tipShowing : showing;
      if (b) { if (heldAt[s] === null) heldAt[s] = now; return; }
      if (heldAt[s] !== null && cur) cur.until += Math.max(0, now - heldAt[s]);
      heldAt[s] = null;
    },
    /** The line on the radio now (or null), and the tip on show. */
    current(now) {
      sync(now);
      return {
        radio: showing && now < showing.until ? showing.line : null,
        tip: tipShowing && now < tipShowing.until ? tipShowing.line : null,
      };
    },
    /** Queue an ad-hoc line ([speaker, text] or { speaker, text }). Returns the line. */
    say(l, now = 0, pri = 'story', id = 'say') {
      const line = Array.isArray(l) ? mk(id, l[0], l[1], pri) : mk(l.id || id, l.speaker, l.text, l.pri || pri);
      enqueue(line, now, { log: sayLog });
      return line;
    },
    /** Skip the radio line on show (the panel's dismiss button, or a tap on the touch story card). */
    dismiss() { showing = null; },
    /** Saved state for a resumed battle: fired ids and the story/tip lines not yet (fully) shown, plus (Chapter 2, when
     *  any) the enemy mechanics met. Without nowMs the radio line on show counts as not fully shown. */
    snapshot(now) {
      sync(now);
      const keep = (l) => ({ id: l.id, speaker: l.speaker, text: l.text, pri: l.pri, kind: l.kind ?? null });
      const pending = [];
      const live = (s) => s && (now === undefined || now < s.until);
      if (live(showing) && showing.line.pri !== 'event') pending.push(keep(showing.line));
      for (const q of queue) if (q.line.pri !== 'event') pending.push(keep(q.line));
      if (live(tipShowing)) pending.push(keep(tipShowing.line));
      for (const q of tipq) pending.push(keep(q.line));
      const snap = { fired: [...fired], pending };
      if (met.size) snap.met = [...met].sort(); // Chapter 2 only (a Classic battle never meets one): the mechanics met so far
      return snap;
    },
    update(game, events = [], visible = null, now = 0) {
      const out = { lines: [], cmds: [], log: sayLog.splice(0) };
      if (!game) return out;
      const enemies = enemySeats(game);
      if ((usesMet || game.tech === 'deep') && events && events.length) eventTags(game, visible ? events.filter((ev) => perceived(game, ev, visible)) : events, seat, met);
      for (const ev of events || []) {
        if ((ev.k === 'built' || ev.k === 'trained') && ev.owner === seat) counts[ev.k][ev.t] = (counts[ev.k][ev.t] || 0) + 1;
        else if (ev.k === 'death' && ev.building && TYPES[ev.t] && TYPES[ev.t].tags.includes('hub')) counts.hubDown.set(ev.owner, (counts.hubDown.get(ev.owner) || 0) + 1);
      }
      let ne = 0;
      for (const x of game.ents) if (!x.dead && x.owner >= 0 && enemies.has(x.owner) && isStructure(x) && x.done) ne++;
      if (ne > maxEnemy) maxEnemy = ne;
      for (const e of entries) {
        const once = e.once !== false;
        const n = fired.get(e.id) || 0;
        if (once && n > 0) continue;
        if (!once && lastFire.has(e.id) && now - lastFire.get(e.id) < REFIRE_GAP) continue;
        const c = cond(game, e, enemies, visible);
        if (!c) continue;
        const pri = PRI_RANK[e.pri] !== undefined ? e.pri : 'event';
        if (pri === 'event' && kindLast.has(e.when.k) && now - kindLast.get(e.when.k) < KIND_GAP) continue; // held back, not used up
        const l = lineOf(e);
        fired.set(e.id, n + 1);
        lastFire.set(e.id, now);
        if (c && c.ent !== undefined) {
          if (!seenIds.has(e.id)) seenIds.set(e.id, new Set());
          seenIds.get(e.id).add(c.ent);
        }
        if (Array.isArray(e.do)) for (const cmd of e.do) out.cmds.push(cmd);
        if (!l) continue;
        if (pri === 'event') kindLast.set(e.when.k, now);
        enqueue(mk(e.id, l[0], l[1], pri, e.when.k), now, out);
      }
      release(now, out);
      return out;
    },
  };
}
