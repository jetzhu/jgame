// Deep Tier casters on screen (docs/ADVANCED.md 3.4-3.6, 8.2-8.4, milestone M4): the status overlays, the wind-up
// rings of casts in progress, a selected Grafter's aura radius, and the aim of an armed cast (its area ring, the
// chosen caster's casting range and the units it would affect). Reads the simulation, never mutates it.
// Everything costly is a sprite drawn once per colour and size bucket and blitted: the host has no GPU, so there is
// no gradient, filter or shadowBlur per frame (CLAUDE.md, Rendering).
import { TYPES, ABILITIES, STATUSES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { affects, castBlock, isSettled } from '../sim/abilities.js';
import { seenBy } from '../sim/veil.js';

/**
 * Status colours (8.4): checked against the player colours and the faction accents in test/palette.test.js. The
 * shape carries the meaning (colour-blind safe): Braced = two steel brackets at the flanks, Rotted = drips over the
 * head, Seared = a cracked spark, Slowed = chevrons under the feet, Shaken (structures only, M6) = forked cracks with
 * falling grit. Mending is never drawn (3.6: "shown as: none"; a
 * selected Grafter shows its aura ring instead): on a Thornkin army it would be on every unit near a Grafter.
 */
export const STATUS_COLORS = { slow: '#a9b8d8', brace: '#9aa3ad', rot: '#8fa83a', sear: '#fff2b8', shake: '#d9b48a' };
/** Covering Light (M7): its aura ring and the facet glint of a diverted hit (fx.js C.facet is the same colour), pale
 *  facet blue, checked in test/palette.test.js like the statuses */
export const COVER_COLOR = '#c8e6ff';
/** the statuses drawn, in drawing order (and for the far-zoom rule: only Seared stays, as one bright dot). Covered
 *  (M7) has no overlay either: a facet glint shows when a hit is diverted (fx.js), and the card names it */
export const STATUS_KEYS = Object.keys(STATUSES).filter((k) => k !== 'mend' && k !== 'cover');
/** the statuses on e now, in STATUS_KEYS order */
export function statusesOf(e, tick) {
  const out = [];
  for (const k of STATUS_KEYS) if ((e[STATUSES[k].field] || 0) > tick) out.push(k);
  return out;
}

const mk = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
};

const SPR = new Map();
/** one status's overlay for a unit drawn at radius r px (bucketed to 3 px): a canvas of side about 4.4r centred on the unit */
export function statusSprite(k, r) {
  const rb = Math.max(6, Math.round(r / 3) * 3);
  const key = `${k}:${rb}`;
  let c = SPR.get(key);
  if (c) return c;
  const s = Math.ceil(rb * 4.4) + 6, m = s / 2;
  c = mk(s, s);
  const x = c.getContext('2d');
  const col = STATUS_COLORS[k];
  const lw = Math.max(1.5, rb / 6);
  x.lineCap = 'round'; x.lineJoin = 'round';
  const both = (fn) => { x.strokeStyle = 'rgba(0,0,0,0.75)'; x.lineWidth = lw + 2; fn(); x.stroke(); x.strokeStyle = col; x.lineWidth = lw; fn(); x.stroke(); };
  if (k === 'brace') {
    // two steel brackets at the flanks with a rivet each: the unit holds behind a set of plates
    for (const sgn of [-1, 1]) {
      both(() => { x.beginPath(); x.arc(m, m, rb * 1.25, sgn < 0 ? Math.PI * 0.72 : -Math.PI * 0.28, sgn < 0 ? Math.PI * 1.28 : Math.PI * 0.28); });
      x.fillStyle = '#e6ecf2';
      x.beginPath(); x.arc(m + sgn * rb * 1.25, m, lw * 0.7, 0, Math.PI * 2); x.fill();
    }
  } else if (k === 'rot') {
    // three sap drips hanging over the head
    for (const [dx, dy, f] of [[-0.62, -1.05, 0.85], [0, -1.35, 1], [0.62, -1.05, 0.85]]) {
      const px = m + dx * rb, py = m + dy * rb, d = Math.max(2.5, rb * 0.42 * f);
      x.beginPath();
      x.moveTo(px, py - d * 1.6);
      x.quadraticCurveTo(px + d * 1.1, py - d * 0.1, px, py + d);
      x.quadraticCurveTo(px - d * 1.1, py - d * 0.1, px, py - d * 1.6);
      x.fillStyle = col; x.fill();
      x.lineWidth = 1; x.strokeStyle = 'rgba(0,0,0,0.8)'; x.stroke();
      x.beginPath(); x.arc(px, py + d * 0.1, d * 0.72, 0, Math.PI * 2); x.fillStyle = col; x.fill();
      x.beginPath(); x.arc(px - d * 0.25, py - d * 0.15, d * 0.22, 0, Math.PI * 2); x.fillStyle = '#e2f0b4'; x.fill();
    }
  } else if (k === 'sear') {
    // a four-point spark with two crack lines through the body: the unit is cracked open
    both(() => { x.beginPath(); x.moveTo(m - rb * 0.7, m - rb * 0.2); x.lineTo(m - rb * 0.15, m + rb * 0.1); x.lineTo(m + rb * 0.25, m - rb * 0.35); x.moveTo(m - rb * 0.15, m + rb * 0.1); x.lineTo(m + rb * 0.05, m + rb * 0.6); });
    const sx = m + rb * 0.9, sy = m - rb * 0.95, a = rb * 0.55, b = rb * 0.14;
    x.beginPath();
    x.moveTo(sx, sy - a); x.lineTo(sx + b, sy - b); x.lineTo(sx + a, sy); x.lineTo(sx + b, sy + b);
    x.lineTo(sx, sy + a); x.lineTo(sx - b, sy + b); x.lineTo(sx - a, sy); x.lineTo(sx - b, sy - b); x.closePath();
    x.lineWidth = 2; x.strokeStyle = 'rgba(0,0,0,0.8)'; x.stroke();
    x.fillStyle = col; x.fill();
  } else if (k === 'shake') {
    // forked cracks across the face and three grit chips falling (a structure under siege fire cannot be repaired):
    // a dark split with a dusty tan rim, thin at any size (a main building's cracks once read as two flat strokes,
    // M6 review), and a third, finer crack on big footprints
    const cw = Math.max(1.2, Math.min(2.4, rb / 10));
    const crack = (fn, k = 1) => { x.strokeStyle = col; x.lineWidth = cw * k + 2; fn(); x.stroke(); x.strokeStyle = '#24170c'; x.lineWidth = cw * k; fn(); x.stroke(); };
    crack(() => { x.beginPath(); x.moveTo(m - rb * 1.0, m - rb * 0.5); x.lineTo(m - rb * 0.72, m - rb * 0.38); x.lineTo(m - rb * 0.4, m - rb * 0.15); x.lineTo(m - rb * 0.48, m + rb * 0.1); x.lineTo(m - rb * 0.55, m + rb * 0.35); x.moveTo(m - rb * 0.4, m - rb * 0.15); x.lineTo(m - rb * 0.12, m - rb * 0.12); x.lineTo(m + rb * 0.1, m - rb * 0.05); });
    crack(() => { x.beginPath(); x.moveTo(m + rb * 1.0, m - rb * 0.6); x.lineTo(m + rb * 0.78, m - rb * 0.28); x.lineTo(m + rb * 0.5, m - rb * 0.1); x.lineTo(m + rb * 0.62, m + rb * 0.18); x.lineTo(m + rb * 0.75, m + rb * 0.45); });
    if (rb > 24) crack(() => { x.beginPath(); x.moveTo(m - rb * 0.1, m + rb * 0.25); x.lineTo(m + rb * 0.12, m + rb * 0.42); x.lineTo(m + rb * 0.05, m + rb * 0.62); }, 0.7);
    x.fillStyle = col;
    for (const [dx, dy] of [[-0.2, 0.75], [0.25, 0.95], [0.6, 0.7]]) { x.fillStyle = '#000'; x.fillRect(m + dx * rb - 2, m + dy * rb - 2, 4, 4); x.fillStyle = col; x.fillRect(m + dx * rb - 1, m + dy * rb - 1, 2, 2); }
  } else if (k === 'slow') {
    // two chevrons under the feet, pointing back
    for (const o of [0.95, 1.3]) both(() => { x.beginPath(); x.moveTo(m - rb * 0.45, m + rb * (o - 0.2)); x.lineTo(m, m + rb * o); x.lineTo(m + rb * 0.45, m + rb * (o - 0.2)); });
  }
  SPR.set(key, c);
  return c;
}

const SET = new Map();
/** several statuses on one unit as one sprite (the single sprites drawn into one canvas, in STATUS_KEYS order) */
export function statusSetSprite(ks, r) {
  const rb = Math.max(6, Math.round(r / 3) * 3);
  const key = `${ks.join('+')}:${rb}`;
  let c = SET.get(key);
  if (c) return c;
  const parts = ks.map((k) => statusSprite(k, r));
  const s = parts[0].width; // every single sprite of one bucket has the same side
  c = mk(s, s);
  const x = c.getContext('2d');
  for (const p of parts) x.drawImage(p, 0, 0);
  if (SET.size > 300) SET.clear();
  SET.set(key, c);
  return c;
}

/**
 * The status overlays of the drawn units (list of [e, x, y] in world sub-tiles, y already raised for air). Far zoom:
 * only Seared, as one bright dot (8.4). Returns how many overlays it drew.
 */
export function drawStatuses(ctx, list, game, S, Sy, zu, far, airLift) {
  let n = 0;
  const z = airLift * 2; // the tile scale (airLift is half a tile)
  const tick = game.tick;
  for (const [e, wx, wy] of list) {
    if (!e.slowUntil && !e.braceUntil && !e.rotUntil && !e.searUntil && !e.shakeUntil) continue;
    const T = TYPES[e.t];
    if (T.kind === 'building') {
      // a structure shows only Rotted (Rotsap: weaker armour, repairs at half speed), one drip mark at the top of its
      // footprint sized like a large unit, and Shaken (siege fire, M6: no repair), cracks over its middle; at far zoom
      // nothing (only Seared stays there, and structures never are)
      if (far) continue;
      if (e.rotUntil > tick) { blit(ctx, statusSprite('rot', 0.6 * zu), S(wx), Sy(wy) - (T.size[1] * z) / 4); n++; }
      if (e.shakeUntil > tick) { blit(ctx, statusSprite('shake', Math.min(T.size[0], T.size[1]) * 0.3 * z), S(wx), Sy(wy)); n++; }
      continue;
    }
    if (T.kind !== 'unit') continue;
    const sx = S(wx), sy = Sy(wy) - (T.air ? airLift : 0);
    const r = (T.radius / TILE) * zu;
    if (far) {
      if (e.searUntil > tick) {
        ctx.fillStyle = '#000';
        ctx.fillRect(Math.round(sx + r * 0.6) - 2, Math.round(sy - r) - 2, 5, 5);
        ctx.fillStyle = STATUS_COLORS.sear;
        ctx.fillRect(Math.round(sx + r * 0.6) - 1, Math.round(sy - r) - 1, 3, 3);
        n++;
      }
      continue;
    }
    // one cached blit per unit (8.4), whatever the number of statuses on it
    const ks = statusesOf(e, tick);
    if (!ks.length) continue;
    const c = ks.length === 1 ? statusSprite(ks[0], r) : statusSetSprite(ks, r);
    ctx.drawImage(c, Math.round(sx - c.width / 2), Math.round(sy - c.height / 2));
    n++;
  }
  return n;
}

const RING = new Map();
/**
 * A ring of radius r px (bucketed to 2 px) in colour col: solid (own casts and the aim) or dashed (incoming enemy
 * fire, 8.4), with a faint fill of the same colour. Cached, so a frame only blits it.
 */
export function ringSprite(col, r, dashed = false, fill = 0.12) {
  const rb = Math.max(4, Math.round(r / 2) * 2);
  const key = `${col}:${rb}:${dashed ? 1 : 0}:${fill}`;
  let c = RING.get(key);
  if (c) return c;
  const s = rb * 2 + 8, m = s / 2;
  c = mk(s, s);
  const x = c.getContext('2d');
  x.beginPath(); x.arc(m, m, rb, 0, Math.PI * 2);
  if (fill) { x.globalAlpha = fill; x.fillStyle = col; x.fill(); x.globalAlpha = 1; }
  if (dashed) x.setLineDash([Math.max(4, rb / 5), Math.max(3, rb / 7)]);
  x.lineWidth = 4; x.strokeStyle = 'rgba(0,0,0,0.55)'; x.stroke();
  x.lineWidth = 2; x.strokeStyle = col; x.stroke();
  if (RING.size > 400) RING.clear(); // zooming through many buckets: start over rather than grow
  RING.set(key, c);
  return c;
}
const blit = (ctx, c, x, y) => ctx.drawImage(c, Math.round(x - c.width / 2), Math.round(y - c.height / 2));

/**
 * Casts in progress (8.4): a solid ring in the caster's colour where the spell will land, for everyone who can see
 * the point (seen(x, y)) or owns the caster. And the aura radius of each selected own aura carrier (faint).
 * list: the drawn units [e, x, y]. Returns { winds, auras }.
 */
export function drawCasts(ctx, game, list, view, S, Sy, z, seen) {
  let winds = 0, auras = 0;
  for (const [e, wx, wy] of list) {
    const T = TYPES[e.t];
    if (!T.abilities) continue;
    const o = e.orders && e.orders[0];
    if (e.castAt && o && o.k === 'cast') {
      const A = ABILITIES[o.ab];
      const self = A && A.kind === 'self'; // a power around the caster (M7): the ring round the caster itself
      const ox = self ? e.x : o.x, oy = self ? e.y : o.y;
      if (A && (e.owner === view.seat || (view.allies && view.allies.has(e.owner)) || seen(ox, oy))) {
        const col = game.players[e.owner].color;
        blit(ctx, ringSprite(col, (A.radius / TILE) * z, false, 0.16), S(ox), Sy(oy));
        // a thin line from the caster to its mark, so it reads who casts
        if (!self) {
          ctx.globalAlpha = 0.5; ctx.strokeStyle = col; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(S(wx), Sy(wy)); ctx.lineTo(S(o.x), Sy(o.y)); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        winds++;
      }
    }
    // a form switch (Deep Tier M5, 3.10): a steel ring round the unit fills clockwise as the switch goes on (its
    // owner and allies, and anyone who sees it: the unit stands still, unable to fire, which is worth reading)
    if (e.modeUntil && e.T && e.T.mode) {
      const left = Math.max(0, e.modeUntil - game.tick), all = Math.max(1, e.T.mode.time);
      const r = (T.radius / TILE) * z * 1.35 + 3;
      ctx.globalAlpha = 0.85; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath(); ctx.arc(S(wx), Sy(wy), r, -Math.PI / 2, -Math.PI / 2 + (1 - left / all) * Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2; ctx.strokeStyle = '#d8e0ea'; ctx.stroke();
      ctx.globalAlpha = 1;
      winds++;
    }
    if (T.auto && view.sel.has(e.id) && e.owner === view.seat) {
      for (const ab of T.auto) {
        const A = ABILITIES[ab];
        if (A.kind !== 'aura') continue;
        // Covering Light (M7) in facet blue, faint while the Gloriole is not settled (it covers nobody then)
        const cov = A.effect.k === 'cover';
        ctx.globalAlpha = cov && !isSettled(game, e) ? 0.22 : 0.55;
        blit(ctx, ringSprite(cov ? COVER_COLOR : '#d8f0c0', (A.range / TILE + T.radius / TILE) * z, true, 0.05), S(cov ? e.x : wx), Sy(cov ? e.y : wy));
        ctx.globalAlpha = 1;
        auras++;
      }
    }
  }
  return { winds, auras };
}

/**
 * The aim of an armed cast (8.2, 8.3): which own selected unit would cast it at (x, y) (the one castCmd picks:
 * ready, no pending cast of it, nearest the point, ties lowest id), and which units the area would affect now. An
 * enemy-affecting spell only counts enemies the seat sees (seen(x, y)): the aim gives no information through the fog.
 */
export function castAim(game, seat, units, ab, x, y, seen) {
  const A = ABILITIES[ab];
  if (!A) return null;
  let caster = null, best = Infinity;
  for (const e of units) {
    if (!TYPES[e.t].abilities || !TYPES[e.t].abilities.includes(ab)) continue;
    if (e.orders && e.orders.some((o) => o.k === 'cast' && o.ab === ab)) continue;
    if (castBlock(game, seat, e, ab, x, y)) continue;
    const d = (e.x - x) ** 2 + (e.y - y) ** 2;
    if (d < best || (d === best && e.id < caster.id)) { best = d; caster = e; }
  }
  const hits = [];
  const r = A.radius || 0;
  for (const o of game.ents) {
    if (o.dead || o.inside || o.owner < 0) continue;
    const T = TYPES[o.t];
    if (T.kind === 'resource') continue;
    const half = T.size ? (Math.max(T.size[0], T.size[1]) * TILE) / 2 : T.radius;
    const d = Math.hypot(o.x - x, o.y - y) - half;
    if (d > r) continue;
    if (!affects(game, seat, A, o)) continue;
    if (o.owner !== seat && !seen(o.x, o.y)) continue;
    if (o.veil && !seenBy(game, o, seat)) continue; // lying low (H1): the aim does not count a hidden enemy
    hits.push(o);
  }
  return { A, caster, hits, inRange: !!caster && Math.hypot(caster.x - x, caster.y - y) <= A.range };
}

/**
 * Draw an aim: the caster's casting range (dashed, faint), the area ring (bright, solid; orange when the caster
 * must walk first, grey when nobody can cast) and a small ring on each unit it would affect.
 */
export function drawAim(ctx, aim, x, y, S, Sy, z, zu, pinned) {
  if (!aim) return;
  const { A, caster, hits } = aim;
  if (caster) {
    ctx.globalAlpha = 0.6;
    blit(ctx, ringSprite('#8fd0ff', (A.range / TILE) * z, true, 0.03), S(caster.x), Sy(caster.y));
    ctx.globalAlpha = 1;
  }
  const col = !caster ? '#8a96a3' : aim.inRange ? '#8fd0ff' : '#ffb35c';
  blit(ctx, ringSprite(col, (A.radius / TILE) * z, false, pinned ? 0.22 : 0.12), S(x), Sy(y));
  for (const o of hits) {
    const T = TYPES[o.t];
    const r = T.size ? (Math.max(T.size[0], T.size[1]) * z) / 2 + 2 : (T.radius / TILE) * zu + 3;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.arc(S(o.x), Sy(o.y) - (T.air ? z * 0.5 : 0), r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = col;
    ctx.stroke();
  }
}

/** the energy bar (8.4): a pale-blue third bar, own units only */
/** order o has a map point to draw as a waypoint: a self power's cast (Shed Thorns, Flare) carries x/y 0 in the sim
 *  and is drawn by drawCasts, so it is never a waypoint (M7 review: a line and a numbered disc at map (0,0)) */
export const waypointOf = (o) => o.x !== undefined && !(o.k === 'cast' && ABILITIES[o.ab] && ABILITIES[o.ab].kind === 'self');

export const ENERGY_BAR = '#a8dcff';
