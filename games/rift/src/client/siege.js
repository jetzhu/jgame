// Deep Tier siege on screen (docs/ADVANCED.md 3.7, 3.9, 8.4; milestone M6): the markers of delayed hits in flight,
// the bramble zones, and the worker alert. Reads the simulation (game.hits, game.zones), never mutates it. Everything
// shaped is a sprite drawn once per size bucket and blitted (the host has no GPU: no gradient, filter or shadowBlur
// per frame, CLAUDE.md Rendering); a frame adds at most one arc fill per marker for the filling-in.
//
// The fog rule (8.4): a marker or zone is drawn for whoever can see its point, or owns it (or is its owner's ally).
// Shape carries the meaning, not hue: incoming enemy fire is a DASHED ring that fills in as it nears impact, own and
// allied fire a SOLID ring; the fill is the shooter's player colour at low alpha. Brambles are a rust-brown thorn
// tangle with a dashed rust edge when they are an enemy's. Both stay drawn at far zoom (dodge information).
import { TILE } from '../sim/math.js';
import { ringSprite } from './casting.js';

/** the brambles' rust brown (8.4; checked against the player colours, accents and statuses in palette.test.js) */
export const BRAMBLE = '#9a5a2c';
/** markers drawn per frame at most (8.4): beyond, the oldest are left out */
export const MAX_MARKS = 64;

const mk = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
};

/** a small seeded random sequence (art only, never the sim) */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const TANGLE = new Map();
/**
 * The bramble tangle for a zone of radius r px (bucketed to 4 px), variant v (0-2): curling rust stems with thorn
 * ticks over a faint dark ground stain, inside the circle. Cached.
 */
export function brambleSprite(r, v = 0) {
  const rb = Math.max(6, Math.round(r / 4) * 4);
  const key = `${rb}:${v}`;
  let c = TANGLE.get(key);
  if (c) return c;
  const s = rb * 2 + 4, m = s / 2;
  c = mk(s, s);
  const x = c.getContext('2d');
  const R = rng(rb * 7 + v * 131 + 1);
  x.globalAlpha = 0.28;
  x.fillStyle = '#2a1a0e';
  x.beginPath(); x.arc(m, m, rb * 0.95, 0, Math.PI * 2); x.fill();
  x.globalAlpha = 1;
  x.lineCap = 'round';
  const stems = 5 + Math.round(rb / 10);
  for (let i = 0; i < stems; i++) {
    let a = R() * Math.PI * 2, d = R() * rb * 0.5;
    let px = m + Math.cos(a) * d, py = m + Math.sin(a) * d;
    let h = R() * Math.PI * 2;
    const n = 5 + Math.floor(R() * 4);
    const pts = [[px, py]];
    for (let k = 0; k < n; k++) {
      h += (R() - 0.5) * 1.6;
      const st = rb * (0.16 + R() * 0.12);
      let nx = px + Math.cos(h) * st, ny = py + Math.sin(h) * st;
      if (Math.hypot(nx - m, ny - m) > rb * 0.9) { h += Math.PI * 0.8; nx = px + Math.cos(h) * st; ny = py + Math.sin(h) * st; }
      px = nx; py = ny;
      pts.push([px, py]);
    }
    const stem = () => { x.beginPath(); x.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) x.lineTo(pts[k][0], pts[k][1]); };
    x.strokeStyle = 'rgba(20,10,4,0.8)'; x.lineWidth = Math.max(2.5, rb / 9) + 1.5; stem(); x.stroke();
    x.strokeStyle = i % 3 ? BRAMBLE : '#c07a3e'; x.lineWidth = Math.max(1.5, rb / 9); stem(); x.stroke();
    // thorn ticks along the stem
    x.strokeStyle = '#e0b07a'; x.lineWidth = Math.max(1, rb / 22);
    x.beginPath();
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, sd = k % 2 ? 1 : -1;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, tl = Math.max(2, rb / 12);
      x.moveTo(mx, my); x.lineTo(mx + nx * tl * sd + (dx / L) * tl * 0.5, my + ny * tl * sd + (dy / L) * tl * 0.5);
    }
    x.stroke();
  }
  if (TANGLE.size > 120) TANGLE.clear();
  TANGLE.set(key, c);
  return c;
}

const blit = (ctx, c, x, y) => ctx.drawImage(c, Math.round(x - c.width / 2), Math.round(y - c.height / 2));
/** whose fire is "own" for the viewer: the seat itself or an ally (view.allies); a spectator (seat < 0) sees all dashed */
const friendly = (view, owner) => owner === view.seat || !!(view.allies && view.allies.has(owner));

/**
 * The bramble zones the viewer can see (seen(x, y)) or owns, inside the world box minX..maxY (the view plus its
 * margin; all when left out): the cached tangle, growing over its first 0.5 s (the full-size sprite drawn smaller, so
 * a zoom never builds a sprite per growth step) and withering over its last second (globalAlpha), with a dashed rust
 * edge for an enemy's. Drawn over the structures and under the units. Returns how many it drew.
 */
export function drawZones(ctx, game, view, S, Sy, z, seen, minX = -Infinity, maxX = Infinity, minY = -Infinity, maxY = Infinity) {
  if (!game.zones.length) return 0;
  const tick = game.tick + (view.alpha || 0);
  let n = 0;
  for (const zn of game.zones) {
    if (zn.x < minX || zn.x > maxX || zn.y < minY || zn.y > maxY) continue;
    if (!friendly(view, zn.owner) && !seen(zn.x, zn.y)) continue;
    const r = (zn.r / TILE) * z;
    const grow = Math.min(1, (tick - zn.t0) / 10), wither = Math.min(1, (zn.until - tick) / 20);
    const a = Math.max(0, Math.min(grow, wither));
    if (a <= 0) continue;
    ctx.globalAlpha = a;
    const c = brambleSprite(r, zn.id % 3);
    if (grow < 1) {
      const k = 0.7 + 0.3 * grow, w = c.width * k, h = c.height * k;
      ctx.drawImage(c, Math.round(S(zn.x) - w / 2), Math.round(Sy(zn.y) - h / 2), Math.round(w), Math.round(h));
    } else blit(ctx, c, S(zn.x), Sy(zn.y));
    if (!friendly(view, zn.owner)) blit(ctx, ringSprite(BRAMBLE, r, true, 0), S(zn.x), Sy(zn.y));
    n++;
  }
  ctx.globalAlpha = 1;
  return n;
}

const MARK = new Map();
/**
 * A marker ring of radius r px (bucketed to 2 px) in colour col: dashed (enemy fire) or solid, with a dark
 * under-stroke; bold: a wider stroke and longer dashes for far zoom and small screens (8.4, M6 review). Cached.
 */
export function markSprite(col, r, dashed, bold) {
  const rb = Math.max(4, Math.round(r / 2) * 2);
  const key = `${col}:${rb}:${dashed ? 1 : 0}:${bold ? 1 : 0}`;
  let c = MARK.get(key);
  if (c) return c;
  const s = rb * 2 + 12, m = s / 2;
  c = mk(s, s);
  const x = c.getContext('2d');
  x.beginPath(); x.arc(m, m, rb, 0, Math.PI * 2);
  x.globalAlpha = 0.08; x.fillStyle = col; x.fill(); x.globalAlpha = 1;
  if (dashed) x.setLineDash(bold ? [Math.max(6, rb / 3), Math.max(4, rb / 6)] : [Math.max(4, rb / 5), Math.max(3, rb / 7)]);
  x.lineWidth = bold ? 6 : 4; x.strokeStyle = 'rgba(0,0,0,0.6)'; x.stroke();
  x.lineWidth = bold ? 3.5 : 2; x.strokeStyle = col; x.stroke();
  if (MARK.size > 200) MARK.clear();
  MARK.set(key, c);
  return c;
}

/**
 * The markers of delayed hits in flight the viewer can see (seen(x, y)) or owns, inside the world box minX..maxY
 * (all when left out): a ring of the hit's outer radius, dashed for enemy fire and solid for own and allied (bold:
 * wider, markSprite), and a disc in the shooter's colour that grows from the centre as the hit nears impact. At most
 * MAX_MARKS, the newest first. Returns how many it drew.
 */
export function drawHits(ctx, game, view, S, Sy, z, seen, bold = false, minX = -Infinity, maxX = Infinity, minY = -Infinity, maxY = Infinity) {
  if (!game.hits.length) return 0;
  const tick = game.tick + (view.alpha || 0);
  let n = 0;
  for (let i = game.hits.length - 1; i >= 0 && n < MAX_MARKS; i--) {
    const h = game.hits[i];
    if (h.x < minX || h.x > maxX || h.y < minY || h.y > maxY) continue;
    const own = friendly(view, h.owner);
    if (!own && !seen(h.x, h.y)) continue;
    const col = h.owner >= 0 ? game.players[h.owner].color : '#ffffff';
    const r = (h.r / TILE) * z;
    const x = S(h.x), y = Sy(h.y);
    const p = Math.max(0, Math.min(1, (tick - h.t0) / Math.max(1, h.at - h.t0)));
    ctx.globalAlpha = 0.22 + 0.2 * p;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(x, y, Math.max(1, r * p), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    blit(ctx, markSprite(col, r, !own, bold), x, y);
    n++;
  }
  return n;
}

/**
 * The worker alert (8.4): true when an enemy marker or zone now covers one of seat's workers (the caller says it
 * once per 30 s). Pure: reads the sim's lists and the workers' positions.
 */
export function workersUnderMarker(game, seat, isWorker) {
  if (seat < 0 || (!game.hits.length && !game.zones.length)) return false;
  const team = game.players[seat].team;
  const marks = [];
  for (const h of game.hits) if (h.owner >= 0 && game.players[h.owner].team !== team) marks.push(h);
  for (const zn of game.zones) if (zn.owner >= 0 && game.players[zn.owner].team !== team) marks.push(zn);
  if (!marks.length) return false;
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.orders || !isWorker(e.t)) continue;
    for (const m of marks) if ((e.x - m.x) ** 2 + (e.y - m.y) ** 2 <= m.r * m.r) return true;
  }
  return false;
}
