// Patrol and Guard on screen (docs/AUTOMATION.md 2.6): the status line of a patrolling or guarding unit, the glyph of
// the selection panel, and the drawing of routes and guard tethers. Pure apart from drawRoutes (a 2D context), so the
// status texts are tested in Node (test/patrol-view.test.js). Only the owner and allies ever see routes.
import { TYPES } from '../sim/data.js';
import { TPS } from '../sim/math.js';
import { PATROL, committed } from '../sim/auto.js';
import { ledgerView } from '../sim/gov.js';

/** the automation order a unit follows: { o: its patrol or guard order, rep: the automatic repair in front of it,
 *  mode: the form switch in front of it (Deep Tier M5: a pack-first, or a Jackrig anchoring on patrol) } */
export function autoOrder(e) {
  if (!e || !e.orders || !e.orders.length) return null;
  const o0 = e.orders[0];
  if (o0.k === 'patrol' || o0.k === 'guard') return { o: o0, rep: null };
  const o1 = e.orders[1];
  if (o0.k === 'repair' && o0.auto && o1 && (o1.k === 'patrol' || o1.k === 'guard')) return { o: o1, rep: o0 };
  if (o0.k === 'mode' && o1 && (o1.k === 'patrol' || o1.k === 'guard')) return { o: o1, rep: null, mode: o0 };
  return null;
}

/** 'patrol' | 'guard' | null: the selection panel's glyph (a loop or a shield) */
export function autoGlyph(e) {
  const a = autoOrder(e);
  return a ? a.o.k : null;
}

const nameOf = (game, id) => { const t = game.byId.get(id); return t && !t.dead ? TYPES[t.t].name : ''; };

/** the first own build order given but not placed: its structure's name (the ore floor's reason) */
function pendingBuild(game, seat) {
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.orders) continue;
    for (const o of e.orders) if (o.k === 'build' && !o.site && !o.gov && TYPES[o.type]) return TYPES[o.type].name;
  }
  return '';
}

/**
 * "Repair paused: ore below 100", "Repair paused: saving 400 ore for your Command Yard" (2.3), or with base funds set
 * aside (A2) "Repair paused: ore below 100 + 230 for your bases". Reads the sim without writing (ledgerView).
 */
export function pausedText(game, seat) {
  const cm = committed(game, seat);
  const held = ledgerView(game, seat).ore;
  const plus = held ? ` + ${held} for your bases` : '';
  if (cm > PATROL.floor) { const what = pendingBuild(game, seat); if (what) return `repair paused: saving ${cm} ore for your ${what}${plus}`; }
  return `repair paused: ore below ${PATROL.floor}${plus}`;
}

/**
 * The unit card's status line (2.6), or null when the unit neither patrols nor guards:
 *   "Patrol · 4 points · walking" (fighting Skitter, repairing Gun Turret, returning, waiting for group, under fire,
 *   cannot reach attacker, point 3 unreachable, skipped, repair paused: ...); "Guarding Walker · repairing";
 *   "Guarding Walker (ally) · cannot repair allies".
 */
export function autoStatus(game, e) {
  const a = autoOrder(e);
  if (!a) return null;
  const { o, rep, mode } = a;
  const now = game.tick;
  const pl = game.players[e.owner];
  const worker = TYPES[e.t].tags.includes('worker');
  const armed = !!(e.T || TYPES[e.t]).weapon && !worker;
  let head, ally = false;
  if (o.k === 'patrol') {
    const R = pl && pl.routes && pl.routes[o.gid];
    const n = R ? R.pts.length : 0;
    head = `Patrol · ${n} point${n === 1 ? '' : 's'}`;
  } else {
    const W = game.byId.get(o.target);
    ally = !!W && W.owner !== e.owner;
    head = `Guarding ${W && !W.dead ? TYPES[W.t].name : ''}${ally ? ' (ally)' : ''}`.trim();
  }
  let tail;
  // Deep Tier M5 (docs/AUTOMATION.md 2.2): a deployed form packs before it walks; a Jackrig anchors when flyers come
  const form = TYPES[e.t].trainable === false;
  // the word by the form it leaves; "(air)" only for the patrol's own anchoring (abilities.js patrolAnchor marks it)
  if (mode) return form ? `${head} · packing` : `${o.k === 'patrol' ? 'Patrolling' : head} · anchoring${mode.air ? ' (air)' : ''}`;
  if (form && o.k === 'patrol') return 'Patrolling · anchored (air)';
  if (rep) tail = o.k === 'guard' && rep.target === o.target ? 'repairing' : `repairing ${nameOf(game, rep.target)}`;
  else if (o.k === 'patrol' && o.sk && now < o.su) tail = `point ${o.sk} unreachable, skipped`;
  else if (o.rp && now - o.rp < 2 * TPS) tail = pausedText(game, e.owner);
  else if (armed && e.target && o.s === 1) tail = `fighting ${nameOf(game, e.target)}`;
  else if (armed && !e.target && now - e.lastHit < 2 * TPS) tail = 'under fire, cannot reach attacker';
  else if (o.k === 'guard' && ally && worker && pl && pl.faction === 'forge') tail = 'cannot repair allies';
  else if (o.k === 'patrol') tail = o.s === 2 ? 'returning' : o.s === 3 ? 'waiting for group' : 'walking';
  else tail = o.s === 2 ? 'holding' : 'following';
  return `${head} · ${tail}`;
}

// ---------------------------------------------------------------- drawing

/** the route colour: the player colour lifted toward white, so dark colours (blue, red) read on every ground */
const LIGHT = new Map();
function light(col) {
  let v = LIGHT.get(col);
  if (v) return v;
  const m = /^#([0-9a-f]{6})$/i.exec(col);
  if (!m) v = col;
  else {
    const n = parseInt(m[1], 16), mix = (c) => Math.round(c + (255 - c) * 0.42);
    v = `rgb(${mix(n >> 16)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
  }
  LIGHT.set(col, v);
  return v;
}

/**
 * The part of a segment inside the clip rectangle [x0, x1] x [y0, y1] (Liang-Barsky), as [t0, t1] along it, or null.
 * clip null: the whole segment.
 */
export function clipT(ax, ay, bx, by, clip) {
  if (!clip) return [0, 1];
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  const edge = (p, q) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  if (!edge(-dx, ax - clip[0]) || !edge(dx, clip[2] - ax) || !edge(-dy, ay - clip[1]) || !edge(dy, clip[3] - ay)) return null;
  return t0 < t1 ? [t0, t1] : null;
}

/**
 * dashes along a segment, added to the current path: dash d px, gap g px, starting `off` px into the pattern; only
 * the part inside `clip` (the view and a margin) is dashed, with the pattern where it would be. Returns the offset
 * at the end of the segment.
 */
function dashTo(ctx, x0, y0, x1, y1, d, g, off, clip) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  if (L < 1) return off;
  const per = d + g;
  const c = clipT(x0, y0, x1, y1, clip);
  if (!c) return (off + L) % per;
  const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
  const from = c[0] * L, to = c[1] * L;
  // the first dash at or before `from`, on the pattern that starts `off` px in at the segment's start
  let s = -(off % per);
  if (from > s + per) s += Math.floor((from - s) / per) * per;
  for (; s < to; s += per) {
    const a = Math.max(from, s), b = Math.min(to, s + d);
    if (b <= a) continue;
    ctx.moveTo(x0 + ux * a, y0 + uy * a);
    ctx.lineTo(x0 + ux * b, y0 + uy * b);
  }
  return (off + L) % per;
}
/** a small chevron at (x, y) pointing along (ux, uy), added to the current path */
function chevron(ctx, x, y, ux, uy, r) {
  ctx.moveTo(x - ux * r - uy * r * 0.8, y - uy * r + ux * r * 0.8);
  ctx.lineTo(x, y);
  ctx.lineTo(x - ux * r + uy * r * 0.8, y - uy * r - ux * r * 0.8);
}

/**
 * Routes and tethers (2.6): the routes of selected own patrolling units, every own route and guard tether while
 * `all` (Alt held, or the rail's Rings toggle), and the tethers of selected guards. Dashed in the player colour from
 * plain path segments (no setLineDash), with direction chevrons, the group's current leg brighter, and the points
 * (numbered on the touch UI). Two strokes per layer (a dark under-stroke keeps them readable at far zoom).
 *   view: { seat, sel (Set), allies (Set), all, nums, dpr, now, showAll (a spectator), alpha (the tick interpolation),
 *   w, h (the canvas size: what lies outside it, and a margin, is not drawn; leave them out to draw everything) }
 * Returns { routes, tethers } drawn (for tests and the shots script).
 */
export function drawRoutes(ctx, game, view, S, Sy) {
  const { seat, sel, all } = view;
  // a spectator (view.showAll) sees every player's; nobody else sees an enemy's
  if (seat < 0 && !view.showAll) return { routes: 0, tethers: 0 };
  const dpr = view.dpr || 1;
  const mine = (e) => (seat < 0 ? e.owner >= 0 : e.owner === seat || (view.allies && view.allies.has(e.owner)));
  const routes = new Map(); // `${owner}:${gid}` -> { owner, R }
  const tethers = [];
  const add = (e) => {
    const a = autoOrder(e);
    if (!a) return;
    if (a.o.k === 'patrol') {
      const R = game.players[e.owner].routes && game.players[e.owner].routes[a.o.gid];
      if (R) routes.set(`${e.owner}:${a.o.gid}`, { owner: e.owner, R });
    } else {
      const W = game.byId.get(a.o.target);
      if (W && !W.dead) tethers.push([e, W]);
    }
  };
  if (all) { for (const e of game.ents) if (!e.dead && e.orders && (seat < 0 ? e.owner >= 0 : e.owner === seat)) add(e); }
  for (const id of sel) { const e = game.byId.get(id); if (e && !e.dead && e.orders && mine(e)) add(e); }
  if (!routes.size && !tethers.length) return { routes: 0, tethers: 0 };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const dash = 7 * dpr, gap = 5 * dpr, lw = Math.max(1.5, 1.6 * dpr);
  const t = view.now || 0;
  const flow = ((t / 60) * dpr) % (dash + gap); // the dashes creep along the route
  const m = 16 * dpr;
  const clip = view.w > 0 && view.h > 0 ? [-m, -m, view.w + m, view.h + m] : null;
  const onView = (x, y) => !clip || (x >= clip[0] && x <= clip[2] && y >= clip[1] && y <= clip[3]);
  let drawn = 0;
  for (const { owner, R } of routes.values()) {
    const col = light(game.players[owner].color);
    const P = R.pts.map((p) => [S(p[0]), Sy(p[1])]);
    const n = P.length;
    // a route wholly off screen costs nothing
    if (clip) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      if (x1 < clip[0] || x0 > clip[2] || y1 < clip[1] || y0 > clip[3]) continue;
    }
    drawn++;
    const legs = [];
    if (n === 2) legs.push([0, 1], [1, 0]);
    else for (let k = 0; k < n; k++) legs.push([k, (k + 1) % n]);
    const cur = n > 1 ? [(R.i - 1 + n) % n, R.i] : null;
    for (const pass of [0, 1]) {
      // pass 0: every leg dim (the 2-point back-and-forth draws its one line once); pass 1: the current leg bright
      ctx.beginPath();
      let off = flow;
      for (const [a, b] of legs) {
        const isCur = cur && a === cur[0] && b === cur[1];
        if (pass === 1 ? !isCur : (n === 2 && a > b)) continue;
        off = dashTo(ctx, P[a][0], P[a][1], P[b][0], P[b][1], dash, gap, pass ? flow : off, clip);
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = lw + 2 * dpr;
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.globalAlpha = pass ? 1 : 0.62;
      ctx.lineWidth = pass ? lw + 0.8 * dpr : lw;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // chevrons in the middle of each leg, pointing the way the group walks it
    ctx.beginPath();
    for (const [a, b] of legs) {
      if (n === 2 && cur && !(a === cur[0] && b === cur[1])) continue;
      const L = Math.hypot(P[b][0] - P[a][0], P[b][1] - P[a][1]);
      if (L < 24 * dpr || !onView((P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2)) continue;
      chevron(ctx, (P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2, (P[b][0] - P[a][0]) / L, (P[b][1] - P[a][1]) / L, 6 * dpr);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = lw + 2 * dpr; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = lw + 0.6 * dpr; ctx.stroke();
    // the points: numbered discs on the touch UI, small rings with a mouse
    const r = (view.nums ? 7 : 3.5) * dpr;
    if (view.nums) { ctx.font = `700 ${Math.round(10 * dpr)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; }
    P.forEach(([x, y], k) => {
      if (!onView(x, y)) return;
      ctx.fillStyle = 'rgba(8,12,18,0.85)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, (k === R.i ? 2 : 1.2) * dpr);
      ctx.stroke();
      if (view.nums) { ctx.fillStyle = '#eef6ff'; ctx.fillText(String(k + 1), x, y + 0.5); }
    });
  }
  // guard tethers: a faint line from the guard to its ward, a small ring on the ward
  if (tethers.length) {
    ctx.beginPath();
    // drawn where the units are drawn (between the last two ticks)
    const a = view.alpha ?? 1;
    const X = (u) => S(u.px === undefined ? u.x : u.px + (u.x - u.px) * a), Y = (u) => Sy(u.py === undefined ? u.y : u.py + (u.y - u.py) * a);
    for (const [e, W] of tethers) { ctx.moveTo(X(e), Y(e)); ctx.lineTo(X(W), Y(W)); }
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3 * dpr; ctx.stroke();
    ctx.strokeStyle = 'rgba(150,205,255,0.55)'; ctx.lineWidth = 1.2 * dpr; ctx.stroke();
    ctx.beginPath();
    const seen = new Set();
    for (const [, W] of tethers) {
      if (seen.has(W.id)) continue;
      seen.add(W.id);
      ctx.moveTo(X(W) + 5 * dpr, Y(W));
      ctx.arc(X(W), Y(W), 5 * dpr, 0, Math.PI * 2);
    }
    ctx.stroke();
  }
  ctx.restore();
  return { routes: drawn, tethers: tethers.length };
}

