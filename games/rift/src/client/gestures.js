// Touch and pen gesture machine for the battle canvas (docs/TOUCH.md 2.1-2.3). Pure: no DOM and no timers. The
// caller passes the time of every input and calls tick(now) once a frame; every method returns the events it
// produced, in order:
//   { k:'tap', x, y, n } (n = 2 for a double tap)
//   { k:'panStart' } { k:'pan', dx, dy } { k:'panEnd' }
//   { k:'holdFeedback', x, y, f, label: 'box'|'info' } (the ring under the finger, f from 0 to 1) · { k:'held', x, y }
//   { k:'boxStart', x, y } { k:'box', x0, y0, x1, y1 } { k:'boxEnd', x0, y0, x1, y1 } · { k:'card', x, y }
//   { k:'inspect', x, y } { k:'inspectEnd' } · { k:'ghostStart', x, y } { k:'ghost', x, y } { k:'ghostEnd' }
//   { k:'pinchStart', mx, my, d } { k:'pinch', mx, my, d } { k:'pinchEnd' } · { k:'twoTap', x, y } · { k:'cancel' }
//
//   const g = createGestures();
//   g.down({ id, x, y, t, type: 'touch'|'pen', holdAs: 'none'|'box'|'hold'|'card'|'inspect', on: 'map'|'ghost', boxNow })
//   g.move({ id, x, y, t }); g.up({ id, x, y, t }); g.cancel(t); g.tick(t); g.state()
//
// holdAs says what a finger held still means (decided by the caller from exact hits, TOUCH.md 2.3): 'box' starts a
// box after HOLD_MS, 'hold' turns into a box when the finger then moves or opens the card when it lifts, 'card' opens
// the card at once, 'inspect' scrubs the info card after INSPECT_MS, 'none' never holds (a resting finger is a tap).
// A move past the slop before the hold fires is always a pan (or a ghost drag when the finger started on the ghost).

export const G = {
  SLOP: { touch: 10, pen: 6, ghost: 4 },
  HOLD_MS: 450, INSPECT_MS: 350, HOLD_FEEDBACK_MS: 150,
  DOUBLE_MS: 300, DOUBLE_PX: 30, TWO_TAP_MS: 250,
  // used by the HUD and GameUI, not by the machine: the "twice" action of a rail button or chip, the chip hold that
  // replaces a group, Queue switching itself off, and edge scrolling while the ghost is dragged
  PAIR_MS: 350, CHIP_HOLD_MS: 550, QUEUE_IDLE_MS: 10000, EDGE_PX: 32, EDGE_SPEED: 600,
  // the touch guard: how long after a HUD control's press a canvas touch on the same spot is a fall-through
  HUD_GUARD_MS: 400,
};

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

export function createGestures(cfg = G) {
  const C = { ...G, ...cfg, SLOP: { ...G.SLOP, ...(cfg.SLOP || {}) } };
  const ptrs = new Map(); // id -> { x, y, x0, y0 }
  let st = 'idle';
  let p = null; // the primary finger: { id, x0, y0, t0, x, y, lx, ly, holdAs, on, slop, dbl }
  let box = null; // { x0, y0, x1, y1, left } (left: the finger left the slop after the box started)
  let pinch = null; // { a, b } pointer ids
  let two = null; // two-finger tap candidate: { t0, ok }
  let panStarted = false;
  let lastTap = null; // { x, y, t } of the last quick tap's up, for double taps

  const holdMs = (h) => (h === 'inspect' ? C.INSPECT_MS : h === 'none' ? Infinity : C.HOLD_MS);
  const mid = () => {
    const a = ptrs.get(pinch.a), b = ptrs.get(pinch.b);
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: dist(a.x, a.y, b.x, b.y) };
  };
  const reset = () => { ptrs.clear(); st = 'idle'; p = null; box = null; pinch = null; two = null; panStarted = false; };

  /** Fire a pending hold whose time has come (also called before moves and ups, so a late frame cannot lose it). */
  function advance(t, out) {
    if (st !== 'pending' || !p) return;
    const ms = holdMs(p.holdAs);
    if (!Number.isFinite(ms)) return;
    const dt = t - p.t0;
    if (dt >= C.HOLD_FEEDBACK_MS) {
      out.push({ k: 'holdFeedback', x: p.x0, y: p.y0, f: Math.min(1, (dt - C.HOLD_FEEDBACK_MS) / (ms - C.HOLD_FEEDBACK_MS)), label: p.holdAs === 'box' ? 'box' : 'info' });
    }
    if (dt < ms) return;
    switch (p.holdAs) {
      case 'box':
        st = 'box';
        box = { x0: p.x0, y0: p.y0, x1: p.x, y1: p.y, left: false };
        out.push({ k: 'boxStart', x: p.x0, y: p.y0 });
        break;
      case 'inspect':
        st = 'inspect';
        out.push({ k: 'inspect', x: p.x, y: p.y });
        break;
      case 'hold':
        st = 'held';
        out.push({ k: 'held', x: p.x0, y: p.y0 });
        break;
      case 'card':
        st = 'card';
        out.push({ k: 'card', x: p.x0, y: p.y0 });
        break;
      default:
    }
  }

  function startPinch(id, x, y, t, out) {
    // the first finger's gesture ends without a result
    if (st === 'box') out.push({ k: 'cancel' });
    else if (st === 'pan' && panStarted) out.push({ k: 'panEnd' });
    else if (st === 'inspect') out.push({ k: 'inspectEnd' });
    else if (st === 'ghost') out.push({ k: 'ghostEnd' });
    const still = st === 'pending' || st === 'held' || (st === 'box' && !box.left);
    two = p && still && t - p.t0 <= C.TWO_TAP_MS ? { t0: p.t0, ok: true } : null;
    ptrs.set(id, { x, y, x0: x, y0: y });
    pinch = { a: p.id, b: id };
    st = 'pinch';
    box = null;
    panStarted = false;
    const m = mid();
    out.push({ k: 'pinchStart', ...m });
  }

  function moveTo(id, x, y, t, out) {
    const q = ptrs.get(id);
    q.x = x; q.y = y;
    if (two && dist(x, y, q.x0, q.y0) > (p ? p.slop : C.SLOP.touch)) two.ok = false;
    if (st === 'pinch') { if (ptrs.size === 2) out.push({ k: 'pinch', ...mid() }); return; }
    if (!p || id !== p.id) return;
    p.x = x; p.y = y;
    const d = dist(x, y, p.x0, p.y0);
    switch (st) {
      case 'pending':
        if (d <= p.slop) break;
        if (p.on === 'ghost') {
          st = 'ghost';
          out.push({ k: 'ghostStart', x: p.x0, y: p.y0 }, { k: 'ghost', x, y });
        } else {
          st = 'pan';
          panStarted = true;
          out.push({ k: 'panStart' }, { k: 'pan', dx: x - p.lx, dy: y - p.ly });
        }
        break;
      case 'held':
        if (d <= p.slop) break;
        st = 'box';
        box = { x0: p.x0, y0: p.y0, x1: x, y1: y, left: true };
        out.push({ k: 'boxStart', x: p.x0, y: p.y0 }, { k: 'box', x0: box.x0, y0: box.y0, x1: x, y1: y });
        break;
      case 'box':
        box.x1 = x; box.y1 = y;
        if (d > p.slop) box.left = true;
        out.push({ k: 'box', x0: box.x0, y0: box.y0, x1: x, y1: y });
        break;
      case 'pan':
        if (!panStarted) { panStarted = true; out.push({ k: 'panStart' }); }
        out.push({ k: 'pan', dx: x - p.lx, dy: y - p.ly });
        break;
      case 'inspect':
        out.push({ k: 'inspect', x, y });
        break;
      case 'ghost':
        out.push({ k: 'ghost', x, y });
        break;
      default:
    }
    p.lx = x; p.ly = y;
  }

  return {
    down({ id, x, y, t, type = 'touch', holdAs = 'none', on = 'map', boxNow = false }) {
      const out = [];
      if (ptrs.has(id) || ptrs.size >= 2) return out; // a third finger is ignored
      if (ptrs.size === 1) {
        advance(t, out);
        startPinch(id, x, y, t, out);
        return out;
      }
      reset();
      ptrs.set(id, { x, y, x0: x, y0: y });
      const slop = on === 'ghost' ? C.SLOP.ghost : C.SLOP[type] ?? C.SLOP.touch;
      const dbl = !!(lastTap && t - lastTap.t <= C.DOUBLE_MS && dist(x, y, lastTap.x, lastTap.y) <= C.DOUBLE_PX);
      p = { id, x0: x, y0: y, t0: t, x, y, lx: x, ly: y, holdAs, on, slop, dbl };
      if (boxNow && on !== 'ghost') {
        st = 'box';
        box = { x0: x, y0: y, x1: x, y1: y, left: false };
        out.push({ k: 'boxStart', x, y });
      } else st = 'pending';
      return out;
    },

    move({ id, x, y, t }) {
      const out = [];
      if (!ptrs.has(id)) return out;
      advance(t, out);
      moveTo(id, x, y, t, out);
      return out;
    },

    up({ id, x, y, t }) {
      const out = [];
      if (!ptrs.has(id)) return out;
      advance(t, out);
      if (x !== undefined && y !== undefined) {
        const q = ptrs.get(id);
        if (q.x !== x || q.y !== y) moveTo(id, x, y, t, out);
      }
      if (st === 'pinch') {
        ptrs.delete(id);
        out.push({ k: 'pinchEnd' });
        // the finger that stays down pans until it lifts (never a tap or a box)
        const [rid, r] = [...ptrs.entries()][0];
        p = { ...(p || {}), id: rid, x0: r.x, y0: r.y, x: r.x, y: r.y, lx: r.x, ly: r.y, holdAs: 'none', on: 'map', slop: p ? p.slop : C.SLOP.touch };
        pinch = null;
        st = 'pan';
        panStarted = false;
        return out;
      }
      ptrs.delete(id);
      switch (st) {
        case 'pending': {
          const n = p.dbl ? 2 : 1;
          out.push({ k: 'tap', x: p.x0, y: p.y0, n });
          lastTap = n === 1 ? { x: p.x0, y: p.y0, t } : null;
          break;
        }
        case 'held':
          out.push({ k: 'card', x: p.x0, y: p.y0 });
          lastTap = null;
          break;
        case 'box':
          // a box whose finger never left the slop was a slow tap
          if (!box.left) out.push({ k: 'tap', x: box.x0, y: box.y0, n: 1 });
          else out.push({ k: 'boxEnd', x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 });
          lastTap = null;
          break;
        case 'pan':
          if (panStarted) out.push({ k: 'panEnd' });
          if (two && two.ok && t - two.t0 <= C.TWO_TAP_MS) out.push({ k: 'twoTap', x: p.x, y: p.y });
          lastTap = null;
          break;
        case 'inspect':
          out.push({ k: 'inspectEnd' });
          lastTap = null;
          break;
        case 'ghost':
          out.push({ k: 'ghostEnd' });
          lastTap = null;
          break;
        default:
      }
      reset();
      return out;
    },

    /** System interruption (pointercancel, blur, hidden page): drop everything, no tap, no box, no order. */
    cancel() {
      const out = st === 'idle' ? [] : [{ k: 'cancel' }];
      reset();
      lastTap = null;
      return out;
    },

    tick(t) {
      const out = [];
      advance(t, out);
      return out;
    },

    state() { return st; },
    /** true while pointer id is part of the current gesture */
    has(id) { return ptrs.has(id); },
  };
}

/**
 * Screen-edge rejection (TOUCH.md 3.7): a touch that lands within EDGE_REJECT_PX of the screen edge (where iOS starts
 * its system swipes) starts no gesture. A pen is never rejected. The canvas only receives touches where no HUD covers
 * the edge.
 * There is no palm check by contact size: iPadOS and Android already reject palms, and WebKit reports PointerEvent
 * width as twice the touch radius, so an ordinary iPad finger (radius about 20 to 45 px) reads 40 to 90 px wide. A
 * 60 px palm limit swallowed most finger drags on a real iPad. `width` is still accepted and ignored.
 */
export const EDGE_REJECT_PX = 8;
export function rejectTouch({ type, x, y, W, H }) {
  if (type !== 'touch') return false;
  return x < EDGE_REJECT_PX || y < EDGE_REJECT_PX || x > W - EDGE_REJECT_PX || y > H - EDGE_REJECT_PX;
}

/**
 * Canvas touches the map must not see (TOUCH.md 2.3.4). Pure, like the machine: the caller passes every time.
 *  - the rest of a consumed touch: a touch that closed an overlay does nothing else, so any other finger that comes
 *    down while it is still on the glass, or within TWO_TAP_MS after it lifts, belongs to it (a two-finger tap on an
 *    open card closes the card and gives no order)
 *  - a canvas touch landing within DOUBLE_PX of a HUD control pressed (down or up) under HUD_GUARD_MS ago: the control
 *    hid itself (✓, ✕, a card button, the menu's Resume), so this is the second tap of a double tap falling through
 *
 *   const tg = createTouchGuard();
 *   tg.consume(id)          the capture listener ate this pointerdown (an overlay closed)
 *   tg.lift(id, t)          any pointerup / pointercancel
 *   tg.hud(x, y, t)         a touch or pen down or up on anything but the battle canvas
 *   tg.drop(id, x, y, t)    a canvas touch down: true = ignore it (it joins the consumed touch)
 *   tg.reset()              blur, page hidden
 * A consumed pointer whose lift never came is forgotten after STALE_MS.
 */
export const STALE_MS = 5000;
export function createTouchGuard(cfg = G) {
  const C = { ...G, ...cfg };
  const held = new Map(); // id -> t of its down
  let until = -Infinity;
  let hud = null;
  return {
    consume(id, t = 0) { held.set(id, t); },
    lift(id, t) { if (held.delete(id) && !held.size) until = t + C.TWO_TAP_MS; },
    hud(x, y, t) { hud = { x, y, t }; },
    drop(id, x, y, t) {
      for (const [k, t0] of held) if (t - t0 > STALE_MS) held.delete(k);
      if (held.size || t < until) { held.set(id, t); return true; }
      if (hud && t - hud.t <= C.HUD_GUARD_MS && dist(x, y, hud.x, hud.y) <= C.DOUBLE_PX) { hud = null; held.set(id, t); return true; }
      return false;
    },
    reset() { held.clear(); until = -Infinity; hud = null; },
  };
}

/**
 * The touch two-step of an aimed spell (docs/ADVANCED.md 8.3, TOUCH.md 3.4): with no ring placed a tap places it;
 * with one, a tap within r of its centre casts there and a tap outside moves the ring. Always on (unlike the
 * Confirm orders gate, which is a setting and off by default). pt: { x, y } or null, world sub-tiles.
 * Returns 'place' | 'cast' | 'move'.
 */
export function castTapStep(pt, x, y, r) {
  if (!pt) return 'place';
  const dx = x - pt.x, dy = y - pt.y;
  return dx * dx + dy * dy <= r * r ? 'cast' : 'move';
}
/** the inside of the ring for the second tap: the spell's area, at least half a 44 px target (CAST_TAP_PX) at this
 *  zoom (CSS px per tile), so a small ring far out still takes a finger */
export const CAST_TAP_PX = 22;
export const castTapRadius = (radius, zoom) => Math.max(radius, Math.ceil((CAST_TAP_PX * 256) / Math.max(1, zoom)));
