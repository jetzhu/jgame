// Effects from simulation events: muzzle flashes, tracers, projectiles, beams, impacts, shield ripples, explosions
// (flash, fireball, smoke, debris, sparks, shockwave), scorch/ichor/crystal decals, build rings, click markers, and
// ambient smoke/fire/drips/sparks on damaged structures. Client-only: never mutates the game.
//
// Everything is drawn from pre-rendered sprites (fx-sprites.js) with drawImage, globalAlpha and 'lighter'; no
// gradients or blur are created per frame. Particles move analytically (position is a function of age), so a frozen
// clock freezes them. Positions are world units (256 per tile); `h` is height above the ground (drawn upward).
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { glow, flare, ring, band, muzzle, puff, fire, chunk, drop, decal } from './fx-sprites.js';

const V = TILE / 1000; // 1 tile per second, in world units per ms
const G = (TILE * 18) / 1e6; // debris gravity: 18 tiles/s²
const AIR_H = TILE / 2; // air units are drawn half a tile up
const MAX_PARTS = 2200;
const MAX_FX = 700;
const MAX_DECALS = 90;
const TAU = Math.PI * 2;

// faction palettes ('r,g,b')
const C = {
  tracer: '255,214,140', fireLight: '255,190,90', flash: '255,226,170', spark: '255,196,110',
  acid: '178,236,64', amber: '255,186,64',
  teal: '96,240,228', cyan: '170,250,255', violet: '160,112,255', pearl: '236,240,250',
  shield: '120,220,255',
};

const rnd = Math.random;
const rr = (a, b) => a + rnd() * (b - a);
function hh(a, b, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const hexRgb = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  return Number.isFinite(n) ? `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}` : '255,255,255';
};
const ease = (t) => 1 - (1 - t) * (1 - t);

/** soft glow band from (x0,y0) to (x1,y1), w px wide (current composite and alpha) */
function bandLine(ctx, img, x0, y0, x1, y1, w) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const c = dx / len, s = dy / len;
  ctx.setTransform(c, s, -s, c, x0, y0);
  ctx.drawImage(img, -w * 0.25, -w / 2, len + w * 0.5, w);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export class Effects {
  constructor() {
    this.facing = null; // Map id -> angle, shared with the renderer (units turn toward what they shoot)
    this.game = null; // read-only access to the live game
    this.reset();
  }
  reset() {
    this.fx = [];
    this.parts = [];
    this.decals = [];
    this.pending = [];
    this.quality = 1;
    this.lastZ = 36;
    this.lastNow = -1;
    this.decalGC = 0;
  }

  // ------------------------------------------------------------------ events
  addEvents(events, isVisible, now) {
    for (const ev of events) {
      switch (ev.k) {
        case 'shot':
          if (!isVisible(ev.x, ev.y) && !isVisible(ev.tx, ev.ty)) break;
          this.facing && this.facing.set(ev.id, Math.atan2(ev.ty - ev.y, ev.tx - ev.x));
          this.shot(ev, now);
          break;
        case 'death':
          this.facing && this.facing.delete(ev.id);
          if (isVisible(ev.x, ev.y)) this.death(ev, now);
          break;
        case 'built': case 'trained': case 'placed': case 'research':
          if (isVisible(ev.x, ev.y)) this.spawnRing(ev, now);
          break;
        case 'click':
          this.addFx({ k: 'click', x: ev.x, y: ev.y, t0: now, dur: 520, col: hexRgb(ev.color || '#5dff86'), top: true });
          break;
        default:
      }
    }
    if (this.fx.length > MAX_FX) this.fx.splice(0, this.fx.length - MAX_FX);
  }

  addFx(f) { this.fx.push(f); return f; }
  q(n) { return Math.max(1, Math.round(n * this.quality)); }
  later(at, fn) { this.pending.push({ at, fn }); }

  /** particle: img (sprite) or spark (colour), position, velocity (world units/ms), gravity g, drag dr (1/ms) */
  part(p) {
    if (this.parts.length >= MAX_PARTS * (this.perfQ ?? 1)) return;
    p.h ??= 0; p.vx ??= 0; p.vy ??= 0; p.vh ??= 0; p.g ??= 0; p.dr ??= 0; p.a ??= 1; p.cur ??= 0;
    p.s1 ??= p.s0;
    if (p.floor && p.g > 0) p.tl = (p.vh + Math.sqrt(p.vh * p.vh + 2 * p.g * Math.max(0, p.h))) / p.g;
    this.parts.push(p);
  }

  entity(id) {
    const e = this.game && this.game.byId.get(id);
    return e && !e.dead ? e : null;
  }

  shielded(e) { return e && TYPES[e.t].shields > 0 && e.sh > 0; }

  // ------------------------------------------------------------------ shots
  shot(ev, now) {
    const se = this.entity(ev.id), ST = se && TYPES[se.t];
    const te = this.entity(ev.tid), TT = te && TYPES[te.t];
    const ang = Math.atan2(ev.ty - ev.y, ev.tx - ev.x);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const bld = ST && ST.kind === 'building';
    const md = (bld ? 0.55 : ST ? ST.radius / TILE : 0.3) * TILE;
    const sh = ST && ST.air ? AIR_H : bld ? TILE * 0.42 : TILE * 0.1;
    const sx = ev.x + ca * md, sy = ev.y + sa * md;
    // impact point: on the near side of the target, a little jitter
    let tr = 0.25, th = ev.air ? AIR_H : TILE * 0.12;
    if (TT) {
      if (TT.size) { tr = Math.min(TT.size[0], TT.size[1]) * 0.3; th = rnd() * TILE * 0.4; } else tr = (TT.radius / TILE) * 0.55;
    }
    const ox = -ca * tr * TILE + rr(-0.12, 0.12) * TILE, oy = -sa * tr * TILE + rr(-0.12, 0.12) * TILE;
    const top = !!(ST && ST.air) || ev.air;
    const base = { sx, sy, sh, tx: ev.tx + ox, ty: ev.ty + oy, th, tid: ev.tid, ox, oy, ang, top, splash: ev.splash || 0, owner: ev.owner };
    const dist = Math.hypot(base.tx - sx, base.ty - sy) / TILE;
    const t = ST ? ST.id : '';

    switch (ev.fx) {
      case 'bullet': {
        const n = t === 'f_turret' ? 2 : t === 'f_hawk' ? 2 : 3;
        const gap = t === 'f_turret' ? 70 : 55;
        const size = t === 'f_turret' ? 0.8 : t === 'f_hawk' ? 0.6 : 0.5;
        for (let i = 0; i < n; i++) {
          const t0 = now + i * gap;
          const j = i ? rr(-0.1, 0.1) * TILE : 0;
          this.addFx({ k: 'muzzle', x: sx, y: sy, h: sh, ang: ang + rr(-0.08, 0.08), t0, dur: 60, size, top });
          this.addFx({ ...base, k: 'tracer', tx: base.tx + j, ty: base.ty + j, ox: ox + j, oy: oy + j, t0, dur: Math.max(40, (dist / 48) * 1000), len: 0.9, lw: 1, hit: i === n - 1 ? 'bullet' : 'graze' });
        }
        break;
      }
      case 'cannon': {
        this.addFx({ k: 'muzzle', x: sx, y: sy, h: sh, ang, t0: now, dur: 90, size: 1.1, top });
        this.addFx({ k: 'flash', img: glow(C.fireLight, true), x: sx, y: sy, h: sh, size: 1.0, t0: now, dur: 90, a: 0.7, top });
        for (let i = 0; i < this.q(2); i++)
          this.part({ img: puff('grey', i), x: sx + ca * TILE * 0.2, y: sy + sa * TILE * 0.2, h: sh, vx: ca * rr(0.4, 0.9) * V + rr(-0.2, 0.2) * V, vy: sa * rr(0.4, 0.9) * V, vh: 0.5 * V, dr: 0.004, t0: now, life: rr(500, 800), s0: 0.3, s1: 0.8, a: 0.45, cur: 1, top });
        this.addFx({ ...base, k: 'tracer', t0: now, dur: Math.max(60, (dist / 26) * 1000), len: 1.5, lw: 1.8, slug: true, hit: 'cannon' });
        break;
      }
      case 'shell': {
        this.addFx({ k: 'muzzle', x: sx, y: sy, h: sh, ang, t0: now, dur: 70, size: 0.55, top });
        this.addFx({ ...base, k: 'lob', t0: now, dur: 280 + dist * 45, arc: 0.6 + dist * 0.22, shell: true, hit: 'shell' });
        break;
      }
      case 'spit': {
        const big = !!bld;
        this.part({ img: puff('vapour', 0), x: sx, y: sy, h: sh, vx: ca * 0.6 * V, vy: sa * 0.6 * V, vh: 0.3 * V, t0: now, life: 350, s0: 0.2, s1: 0.5, a: 0.5, cur: 1, top });
        this.addFx({ ...base, k: 'lob', t0: now, dur: 180 + dist * (big ? 34 : 40), arc: 0.3 + dist * (big ? 0.08 : 0.12), big, hit: 'spit' });
        break;
      }
      case 'beam': {
        const w = t === 'l_obelisk' ? 1.4 : t === 'l_glider' ? 1.15 : t === 'l_lancer' ? 1 : t === 'l_warden' ? 0.9 : 0.55;
        this.addFx({ ...base, k: 'beam', t0: now, dur: 120 + w * 80, w, seed: rnd() * 1e6 | 0 });
        this.later(now + 25, () => this.impact({ ...base, tx: this.liveX(base), ty: this.liveY(base), k: 'beam', w }, 'beam', now + 25));
        break;
      }
      case 'arc': {
        this.addFx({ ...base, k: 'arc', t0: now, dur: 260, seed: rnd() * 1e6 | 0 });
        this.later(now + 20, () => this.impact({ ...base, tx: this.liveX(base), ty: this.liveY(base) }, 'arc', now + 20));
        break;
      }
      case 'bite': {
        const big = ev.splash > 0;
        this.addFx({ ...base, k: 'slash', t0: now, dur: big ? 260 : 200, big, flip: rnd() < 0.5 });
        this.impact(base, big ? 'maul' : 'bite', now);
        break;
      }
      default:
        this.addFx({ ...base, k: 'tracer', t0: now, dur: Math.max(40, (dist / 48) * 1000), len: 0.9, lw: 1, hit: 'bullet' });
    }
  }

  liveX(f) { const e = this.entity(f.tid); return e ? e.x + f.ox : f.tx; }
  liveY(f) { const e = this.entity(f.tid); return e ? e.y + f.oy : f.ty; }

  /** projectile arrived (or beam/bite landed) at f.tx, f.ty, f.th */
  impact(f, kind, now) {
    const x = f.tx, y = f.ty, h = f.th, top = f.top;
    const te = this.entity(f.tid);
    const ground = h < TILE * 0.2 && !top;
    if (kind !== 'graze' && this.shielded(te)) {
      this.addFx({ k: 'shield', tid: f.tid, x: te.x, y: te.y, ang: f.ang + Math.PI, t0: now, dur: 300, top: top || TYPES[te.t].air, strong: kind === 'cannon' || kind === 'shell' || kind === 'maul' });
      if (kind === 'shell' || kind === 'cannon') this.addFx({ k: 'flash', img: glow(C.shield, true), x, y, h, size: 0.9, t0: now, dur: 120, a: 0.6, top });
      if (kind !== 'shell') return;
    }
    const sparks = (n, col, sp, life, up = 1) => {
      for (let i = 0; i < this.q(n); i++) {
        const a = f.ang + Math.PI + rr(-1.4, 1.4), s = rr(sp * 0.4, sp) * V;
        this.part({ spark: col, x, y, h, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.5, 2.5) * up * V, g: G * 0.35, dr: 0.004, t0: now, life: rr(life * 0.5, life), top });
      }
    };
    switch (kind) {
      case 'graze':
      case 'bullet':
        this.addFx({ k: 'flash', img: flare(C.flash), x, y, h, size: kind === 'graze' ? 0.3 : 0.42, t0: now, dur: 70, a: 0.9, rot: rnd() * TAU, top });
        sparks(kind === 'graze' ? 1 : 3, C.spark, 5, 260);
        if (te && TYPES[te.t].kind === 'building' && kind === 'bullet') this.part({ img: puff('dust', rnd() * 4 | 0), x, y, h, vh: 0.4 * V, t0: now, life: 500, s0: 0.2, s1: 0.45, a: 0.35, cur: 1, top });
        break;
      case 'cannon':
        this.boomForge(x, y, h, 0.45, top, now, { decal: ground && rnd() < 0.5 ? 0.55 : 0, small: true });
        break;
      case 'shell':
        this.boomForge(x, y, h, Math.max(0.55, f.splash / TILE * 0.85), top, now, { decal: ground ? 1 : 0, dust: ground });
        break;
      case 'spit': {
        const R = f.big ? 0.65 : 0.45;
        this.addFx({ k: 'flash', img: glow(C.acid, true), x, y, h, size: R * 1.8, t0: now, dur: 140, a: 0.75, top });
        for (let i = 0; i < this.q(f.big ? 9 : 6); i++) {
          const a = rnd() * TAU, s = rr(0.6, 2.4) * V;
          this.part({ img: drop('acid'), x, y, h, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.8, 2.5) * V, g: G * 0.8, floor: true, t0: now, life: rr(350, 550), s0: rr(0.09, 0.15), cur: 3, top });
        }
        this.part({ img: puff('vapour', rnd() * 4 | 0), x, y, h, vh: 0.5 * V, vx: 0.15 * V, t0: now + 40, life: 700, s0: R * 0.6, s1: R * 1.4, a: 0.45, cur: 1, top });
        if (ground) this.addDecal('acid', x, y, R * 1.1, now, 7000, 0.7);
        break;
      }
      case 'beam': {
        const w = f.w || 1;
        this.addFx({ k: 'flash', img: flare(C.cyan), x, y, h, size: 0.55 + w * 0.35, t0: now, dur: 110 + w * 50, a: 1, rot: rnd() * TAU, top });
        this.addFx({ k: 'flash', img: glow(C.violet), x, y, h, size: 0.6 + w * 0.5, t0: now, dur: 160, a: 0.5, top });
        sparks(w > 1 ? 4 : 2, C.cyan, 3.5, 300);
        break;
      }
      case 'arc': {
        const R = Math.max(0.6, f.splash / TILE);
        this.addFx({ k: 'shock', x, y, h, r0: R * 1.2, r1: R * 0.15, t0: now, dur: 160, col: C.teal, a: 0.8, implode: true, top });
        this.later(now + 140, () => {
          this.addFx({ k: 'flash', img: glow(C.teal), x, y, h, size: R * 1.6, t0: now + 140, dur: 220, a: 0.5, top, normal: true });
          this.addFx({ k: 'flash', img: glow(C.cyan, true), x, y, h, size: R * 1.2, t0: now + 140, dur: 160, a: 0.8, top });
          this.addFx({ k: 'shock', x, y, h, r0: R * 0.3, r1: R * 1.3, t0: now + 140, dur: 320, col: C.violet, a: 0.5, normal: true, top });
          for (let i = 0; i < this.q(6); i++) {
            const a = rnd() * TAU, s = rr(1.5, 4.5) * V;
            this.part({ spark: C.cyan, x, y, h, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.5, 2) * V, g: G * 0.2, dr: 0.004, t0: now + 140, life: rr(200, 420), top });
          }
        });
        break;
      }
      case 'bite':
      case 'maul': {
        const big = kind === 'maul';
        this.addFx({ k: 'flash', img: glow(C.amber, true), x, y, h, size: big ? 0.9 : 0.5, t0: now + 40, dur: 110, a: 0.55, top });
        const col = te && TYPES[te.t].tags.includes('mech') ? null : te && TYPES[te.t].faction === 'lumen' ? 'crystal' : 'ichor';
        for (let i = 0; i < this.q(big ? 7 : 3); i++) {
          const a = f.ang + rr(-0.8, 0.8), s = rr(0.6, 2) * V;
          if (col === 'crystal') this.part({ img: chunk('crystal', i), x, y, h, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: rr(1, 2.5) * V, g: G, floor: true, t0: now + 40, life: 450, s0: 0.12, rot: rnd() * TAU, vr: rr(-0.02, 0.02), cur: 3, top });
          else if (col) this.part({ img: drop('ichor'), x, y, h, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: rr(1, 2.5) * V, g: G, floor: true, t0: now + 40, life: 450, s0: rr(0.08, 0.13), cur: 3, top });
          else this.part({ spark: C.spark, x, y, h, vx: Math.cos(a) * s * 2, vy: Math.sin(a) * s * 2, vh: rr(1, 2.5) * V, g: G * 0.4, t0: now + 40, life: 260, top });
        }
        if (big) this.addFx({ k: 'shock', x, y, h: 0, r0: 0.2, r1: Math.max(0.8, f.splash / TILE), t0: now + 40, dur: 260, col: C.amber, a: 0.35, top });
        break;
      }
      default:
    }
  }

  // ------------------------------------------------------------------ deaths
  death(ev, now) {
    const T = TYPES[ev.t];
    if (!T || T.kind === 'resource') return;
    const fac = T.faction;
    const air = !!T.air;
    const h = air ? AIR_H : 0;
    if (ev.building) {
      const [w, hgt] = T.size;
      const R = (w + hgt) / 4;
      const n = 1 + Math.round(R * 1.5);
      const off = () => [ev.x + rr(-0.35, 0.35) * w * TILE, ev.y + rr(-0.35, 0.35) * hgt * TILE];
      for (let i = 0; i < n; i++) {
        const [x, y] = off(), t = now + i * 120;
        this.later(t, () => {
          if (fac === 'thorn') this.burstThorn(x, y, TILE * 0.3, R * 0.5, false, t, { decal: 0 });
          else if (fac === 'lumen') this.shatterLumen(x, y, TILE * 0.3, R * 0.45, false, t, { decal: 0 });
          else this.boomForge(x, y, TILE * 0.3, R * 0.55, false, t, { decal: 0 });
        });
      }
      const tf = now + n * 120;
      this.later(tf, () => {
        if (fac === 'thorn') this.burstThorn(ev.x, ev.y, 0, R * 1.1, false, tf, { decal: R * 2, collapse: w });
        else if (fac === 'lumen') this.shatterLumen(ev.x, ev.y, 0, R * 1.05, false, tf, { decal: R * 1.8, pillar: true });
        else this.boomForge(ev.x, ev.y, 0, R * 1.1, false, tf, { decal: R * 2.1, dust: true, column: w, burn: Math.round(R * 2) });
      });
      return;
    }
    const R = (T.radius / TILE) * 1.8;
    const bio = T.tags.includes('bio');
    if (fac === 'thorn') this.burstThorn(ev.x, ev.y, h, R, air, now, { decal: air ? 0 : R * 1.3 });
    else if (fac === 'lumen') this.shatterLumen(ev.x, ev.y, h, R, air, now, { decal: air ? 0 : R * 1.2 });
    else if (bio) this.downForge(ev.x, ev.y, R, now);
    else this.boomForge(ev.x, ev.y, h, R, air, now, { decal: air ? 0 : R * 1.5, dust: !air });
  }

  addDecal(kind, x, y, size, now, life, a = 0.85, extra) {
    this.decals.push({ img: decal(kind, rnd() * 3 | 0), kind, x, y, size, rot: rnd() * TAU, t0: now, life, a, ...extra });
    if (this.decals.length > MAX_DECALS) this.decals.shift();
  }

  /** Forge infantry: no fireball, a puff of dust, a few bits of kit and sparks */
  downForge(x, y, R, now) {
    this.addFx({ k: 'flash', img: glow(C.fireLight, true), x, y, h: TILE * 0.1, size: 0.7, t0: now, dur: 110, a: 0.6 });
    for (let i = 0; i < this.q(3); i++)
      this.part({ img: puff('dust', i), x: x + rr(-0.15, 0.15) * TILE, y: y + rr(-0.15, 0.15) * TILE, vx: rr(-0.4, 0.4) * V, vy: rr(-0.3, 0.3) * V, vh: rr(0.2, 0.5) * V, dr: 0.003, t0: now, life: rr(600, 900), s0: 0.3, s1: 0.75, a: 0.5, cur: 1 });
    for (let i = 0; i < this.q(3); i++) {
      const a = rnd() * TAU, s = rr(0.6, 1.6) * V;
      this.part({ img: chunk('metal', i), x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: rr(1.5, 3) * V, g: G, floor: true, t0: now, life: rr(600, 900), s0: rr(0.1, 0.15), rot: rnd() * TAU, vr: rr(-0.02, 0.02), cur: 3 });
    }
    for (let i = 0; i < this.q(3); i++) {
      const a = rnd() * TAU, s = rr(2, 4) * V;
      this.part({ spark: C.spark, x, y, h: TILE * 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: rr(0.5, 2) * V, g: G * 0.3, t0: now, life: rr(150, 300) });
    }
  }

  /** Forge vehicles, shells and structures: flash, fireballs, black smoke, metal debris, sparks, shockwave, scorch */
  boomForge(x, y, h, R, top, now, o = {}) {
    const small = o.small;
    this.addFx({ k: 'flash', img: glow(C.fireLight, true), x, y, h, size: R * 3, t0: now, dur: small ? 110 : 160, a: 0.95, top });
    this.addFx({ k: 'flash', img: flare(C.flash), x, y, h, size: R * 2, t0: now, dur: 90, a: 1, rot: rnd() * TAU, top });
    // central fireball that blooms, then a ring of rolling fire puffs
    this.part({ img: fire('fire', rnd() * 4 | 0), x, y, h: h + R * 0.1 * TILE, vh: 0.3 * R * V, t0: now, life: small ? 260 : 400, s0: R * 1.3, s1: R * 2.4, a: 1, cur: 2, top });
    const nf = this.q(small ? 2 : 3 + R * 3);
    for (let i = 0; i < nf; i++) {
      const a = rnd() * TAU, s = rr(0.5, 1.6) * R * V;
      this.part({ img: fire('fire', i), x: x + Math.cos(a) * R * 0.2 * TILE, y: y + Math.sin(a) * R * 0.16 * TILE, h: h + rnd() * R * 0.25 * TILE, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.75, vh: rr(0.4, 1.3) * R * V, dr: 0.005, t0: now + rnd() * 60, life: rr(320, 600) * (small ? 0.7 : 1), s0: R * 0.85, s1: R * rr(1.5, 2.1), a: 1, cur: 2, top });
    }
    // heat: additive glow riding on the fireball
    this.part({ img: glow(C.fireLight, true), x, y, h: h + R * 0.15 * TILE, vh: 0.4 * R * V, t0: now, life: small ? 200 : 320, s0: R * 1.6, s1: R * 2.2, a: 0.6, cur: 2, add: true, top });
    const ns = this.q(small ? 1 : 2 + R * 2.5);
    for (let i = 0; i < ns; i++) {
      const a = rnd() * TAU, s = rr(0.1, 0.5) * R * V;
      this.part({ img: puff('smoke', i), x: x + Math.cos(a) * R * 0.25 * TILE, y: y + Math.sin(a) * R * 0.25 * TILE, h: h + R * 0.2 * TILE, vx: Math.cos(a) * s + 0.2 * V, vy: Math.sin(a) * s * 0.7 - 0.05 * V, vh: rr(0.6, 1.2) * V * Math.sqrt(R + 0.3), dr: 0.0015, t0: now + rr(90, 220), life: rr(1100, 1900) * (small ? 0.6 : Math.sqrt(R + 0.4)), s0: R * 0.8, s1: R * rr(1.8, 2.5), a: small ? 0.45 : 0.6, cur: 1, top });
    }
    if (!small || rnd() < 0.5) {
      const nd = this.q(small ? 2 : 2 + R * 3);
      for (let i = 0; i < nd; i++) {
        const a = rnd() * TAU, s = rr(1, 3.2) * Math.sqrt(R) * V;
        this.part({ img: chunk(rnd() < 0.25 ? 'ember' : 'metal', i), x, y, h: h + TILE * 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(2.5, 5.5) * Math.sqrt(R) * V, g: G, floor: true, t0: now, life: rr(800, 1300), s0: rr(0.16, 0.26) * (0.7 + R * 0.3), rot: rnd() * TAU, vr: rr(-0.03, 0.03), cur: 3, top });
      }
    }
    const nk = this.q(small ? 3 : 4 + R * 5);
    for (let i = 0; i < nk; i++) {
      const a = rnd() * TAU, s = rr(2.5, 7) * Math.sqrt(R) * V;
      this.part({ spark: C.spark, x, y, h, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(1, 3.5) * V, g: G * 0.35, dr: 0.003, t0: now, life: rr(200, 480), top });
    }
    if (!small) this.addFx({ k: 'shock', x, y, h: h > TILE * 0.35 ? h : 0, r0: R * 0.4, r1: R * 2, t0: now, dur: 300, col: C.flash, a: 0.4, top });
    if (o.dust) {
      const nu = this.q(3 + R * 2);
      for (let i = 0; i < nu; i++) {
        const a = (i / nu) * TAU + rnd() * 0.5, s = rr(0.9, 1.5) * R * V;
        this.part({ img: puff('dust', i), x: x + Math.cos(a) * R * 0.4 * TILE, y: y + Math.sin(a) * R * 0.32 * TILE, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.75, vh: 0.15 * V, dr: 0.003, t0: now + 30, life: rr(600, 900), s0: R * 0.4, s1: R * 0.95, a: 0.45, cur: 1, top });
      }
    }
    if (o.column) {
      // a column of black smoke rising from the wreck for a few seconds
      const n = this.q(5 + o.column * 2);
      for (let i = 0; i < n; i++)
        this.part({ img: puff('smoke', i), x: x + rr(-0.3, 0.3) * o.column * TILE, y: y + rr(-0.25, 0.25) * o.column * TILE, h: TILE * 0.2, vx: rr(0.15, 0.35) * V, vy: -0.08 * V, vh: rr(0.7, 1.1) * V, t0: now + 150 + i * 260, life: rr(2200, 3000), s0: R * 0.7, s1: R * 1.9, a: 0.55, cur: 1, top });
    }
    if (o.decal) this.addDecal('scorch', x, y, o.decal, now, o.burn ? 40000 : small ? 9000 : 22000, small ? 0.6 : 0.8, o.burn ? { burn: o.burn, fac: 'forge' } : null);
  }

  /** Thornkin: amber flash, ichor spray, chitin shards, sour vapour, spores; ichor splat. No fire. */
  burstThorn(x, y, h, R, top, now, o = {}) {
    this.addFx({ k: 'flash', img: glow(C.amber), x, y, h, size: R * 2.6, t0: now, dur: 220, a: 0.7, top, normal: true });
    this.addFx({ k: 'flash', img: glow(C.amber, true), x, y, h, size: R * 1.5, t0: now, dur: 140, a: 0.75, top });
    this.addFx({ k: 'shock', x, y, h: top ? h : 0, r0: R * 0.3, r1: R * 1.5, t0: now, dur: 260, col: C.acid, a: 0.35, top });
    // a wet pop: the body bursts into a dark blob that spreads and sinks
    const nb = this.q(2 + R * 2);
    for (let i = 0; i < nb; i++) {
      const a = rnd() * TAU, s = rr(0.4, 1.2) * R * V;
      this.part({ img: puff('bile', i), x: x + Math.cos(a) * R * 0.15 * TILE, y: y + Math.sin(a) * R * 0.12 * TILE, h: h + R * 0.1 * TILE, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.75, vh: rr(0, 0.5) * V, dr: 0.006, t0: now, life: rr(320, 560), s0: R * 0.7, s1: R * rr(1.4, 1.9), a: 0.9, cur: 2, top });
    }
    const nl = this.q(6 + R * 6);
    for (let i = 0; i < nl; i++) {
      const a = rnd() * TAU, s = rr(1.5, 4) * Math.sqrt(R) * V;
      this.part({ spark: i % 3 ? '56,66,22' : '120,140,40', liquid: true, x, y, h: h + TILE * 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(1, 2.5) * V, g: G * 0.8, dr: 0.002, t0: now, life: rr(220, 380), top, w: 1.5 + R });
    }
    const nd = this.q(3 + R * 4);
    for (let i = 0; i < nd; i++) {
      const a = rnd() * TAU, s = rr(0.8, 2.6) * Math.sqrt(R) * V;
      this.part({ img: drop('ichor'), x, y, h: h + TILE * 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(1.5, 3.5) * Math.sqrt(R) * V, g: G * 0.85, floor: true, t0: now, life: rr(500, 850), s0: rr(0.1, 0.17) * (0.8 + R * 0.25), cur: 3, top });
    }
    const nc = this.q(2 + R * 3);
    for (let i = 0; i < nc; i++) {
      const a = rnd() * TAU, s = rr(0.8, 2.4) * Math.sqrt(R) * V;
      this.part({ img: chunk('chitin', i), x, y, h: h + TILE * 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(2, 4) * Math.sqrt(R) * V, g: G, floor: true, t0: now, life: rr(800, 1300), s0: rr(0.24, 0.34) * (0.8 + R * 0.25), rot: rnd() * TAU, vr: rr(-0.025, 0.025), cur: 3, top });
    }
    const nv = this.q(1 + R * 1.5);
    for (let i = 0; i < nv; i++)
      this.part({ img: puff('vapour', i), x: x + rr(-0.2, 0.2) * R * TILE, y: y + rr(-0.2, 0.2) * R * TILE, h, vx: rr(0, 0.3) * V, vh: rr(0.3, 0.6) * V, t0: now + rr(60, 160), life: rr(800, 1300), s0: R * 0.6, s1: R * 1.5, a: 0.4, cur: 1, top });
    const nm = this.q(2 + R * 2);
    for (let i = 0; i < nm; i++)
      this.part({ img: glow(C.amber, true), x: x + rr(-0.4, 0.4) * R * TILE, y: y + rr(-0.3, 0.3) * R * TILE, h: h + TILE * 0.1, vx: rr(-0.3, 0.4) * V, vy: rr(-0.3, 0.1) * V, vh: rr(0.5, 1.1) * V, t0: now + rr(0, 150), life: rr(700, 1300), s0: 0.26, s1: 0.12, a: 0.9, cur: 0, add: true, top });
    if (o.collapse) {
      for (let i = 0; i < this.q(4 + o.collapse); i++) {
        const a = rnd() * TAU, s = rr(0.6, 1.2) * R * V;
        this.part({ img: puff('dust', i), x: x + Math.cos(a) * R * 0.4 * TILE, y: y + Math.sin(a) * R * 0.3 * TILE, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7, vh: 0.2 * V, dr: 0.003, t0: now + 60, life: rr(800, 1200), s0: R * 0.5, s1: R * 1.1, a: 0.45, cur: 1, top });
      }
    }
    if (o.decal) this.addDecal('ichor', x, y, o.decal, now, 24000, 0.85);
  }

  /** Lumen Accord: teal implosion, then a burst of crystal shards, glints and a violet halo; crystal dust */
  shatterLumen(x, y, h, R, top, now, o = {}) {
    const ti = 160;
    this.addFx({ k: 'shock', x, y, h, r0: R * 1.5, r1: R * 0.2, t0: now, dur: ti, col: C.teal, a: 0.8, top, implode: true });
    this.addFx({ k: 'flash', img: glow(C.teal, true), x, y, h, size: R * 1.3, t0: now, dur: ti + 40, a: 0.8, swell: true, top });
    const tb = now + ti;
    this.later(tb, () => {
      this.addFx({ k: 'flash', img: glow(C.teal), x, y, h, size: R * 2.4, t0: tb, dur: 260, a: 0.6, top, normal: true });
      this.addFx({ k: 'flash', img: glow(C.cyan, true), x, y, h, size: R * 1.8, t0: tb, dur: 180, a: 0.9, top });
      this.addFx({ k: 'flash', img: flare(C.pearl), x, y, h, size: R * 2, t0: tb, dur: 140, a: 1, rot: rnd() * TAU, top });
      this.addFx({ k: 'shock', x, y, h: top ? h : 0, r0: R * 0.4, r1: R * 1.9, t0: tb, dur: 420, col: C.violet, a: 0.55, top, normal: true });
      const ns = this.q(4 + R * 5);
      for (let i = 0; i < ns; i++) {
        const a = rnd() * TAU, s = rr(1.5, 4) * Math.sqrt(R) * V;
        this.part({ img: chunk('crystal', i), x, y, h: h + TILE * 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(1.5, 3.5) * Math.sqrt(R) * V, g: G, floor: true, t0: tb, life: rr(700, 1200), s0: rr(0.26, 0.4) * (0.8 + R * 0.2), rot: rnd() * TAU, vr: rr(-0.03, 0.03), cur: 3, top });
      }
      const ng = this.q(2 + R * 3);
      for (let i = 0; i < ng; i++) {
        const a = rnd() * TAU, s = rr(0.5, 2) * Math.sqrt(R) * V;
        this.part({ img: flare(C.teal), x, y, h: h + TILE * 0.15, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.4, 1.2) * V, dr: 0.003, t0: tb, life: rr(500, 900), s0: 0.4, s1: 0.12, a: 1, cur: 0, add: true, top, rot: rnd() * TAU });
      }
      const nk = this.q(4 + R * 4);
      for (let i = 0; i < nk; i++) {
        const a = rnd() * TAU, s = rr(2.5, 6) * Math.sqrt(R) * V;
        this.part({ spark: C.cyan, x, y, h, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.5, 2.5) * V, g: G * 0.2, dr: 0.003, t0: tb, life: rr(200, 420), top });
      }
      this.part({ img: puff('haze', rnd() * 4 | 0), x, y, h, vh: 0.4 * V, t0: tb + 50, life: 900, s0: R * 0.7, s1: R * 1.6, a: 0.45, cur: 1, top });
      if (o.pillar) this.addFx({ k: 'pillar', x, y, size: R, t0: tb, dur: 700, col: C.teal, top });
      if (o.decal) this.addDecal('crystal', x, y, o.decal, tb, 20000, 0.8, { twinkle: true });
    });
  }

  // ------------------------------------------------------------------ build / train rings
  spawnRing(ev, now) {
    const T = TYPES[ev.t] || (this.game && this.entity(ev.id) && TYPES[this.entity(ev.id).t]);
    const pl = this.game && this.game.players[ev.owner];
    const col = pl ? hexRgb(pl.color) : '200,255,220';
    const fac = T ? T.faction : pl && pl.faction;
    const bld = T && T.size;
    const rx = bld ? T.size[0] * 0.62 : T ? (T.radius / TILE) * 1.9 : 0.8;
    const ry = bld ? T.size[1] * 0.55 : rx * 0.78;
    const glowCol = fac === 'thorn' ? C.amber : fac === 'lumen' ? C.teal : C.flash;
    if (ev.k === 'placed') {
      this.addFx({ k: 'spawn', x: ev.x, y: ev.y, rx, ry, col, t0: now, dur: 450, rings: 1, top: true, a: 0.7 });
      if (fac === 'forge') for (let i = 0; i < this.q(4); i++) this.part({ img: puff('dust', i), x: ev.x + rr(-0.5, 0.5) * rx * TILE, y: ev.y + rr(-0.5, 0.5) * ry * TILE, vh: 0.3 * V, vx: rr(-0.3, 0.3) * V, t0: now, life: 700, s0: 0.4, s1: 0.9, a: 0.4, cur: 1 });
      else this.addFx({ k: 'flash', img: glow(glowCol, true), x: ev.x, y: ev.y, h: TILE * 0.2, size: rx * 1.8, t0: now, dur: 300, a: 0.55 });
      return;
    }
    const big = ev.k === 'built';
    this.addFx({ k: 'spawn', x: ev.x, y: ev.y, rx, ry, col, t0: now, dur: big ? 800 : 560, rings: 2, top: true, a: 1 });
    this.addFx({ k: 'flash', img: glow(glowCol, true), x: ev.x, y: ev.y, h: TILE * 0.2, size: rx * (big ? 1.8 : 1.6), t0: now, dur: big ? 320 : 220, a: 0.5, top: true });
    if (ev.k === 'research') this.addFx({ k: 'pillar', x: ev.x, y: ev.y, size: rx * 0.7, t0: now, dur: 800, col: glowCol, top: true });
    const n = this.q(big ? 12 : 6);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd() * 0.4;
      const px = ev.x + Math.cos(a) * rx * 0.85 * TILE, py = ev.y + Math.sin(a) * ry * 0.85 * TILE;
      this.part({ img: glow(glowCol, true), x: px, y: py, h: TILE * 0.05, vx: Math.cos(a) * 0.1 * V, vy: Math.sin(a) * 0.1 * V, vh: rr(0.8, 1.6) * V, dr: 0.001, t0: now + rr(0, 200), life: rr(600, 1000), s0: 0.3, s1: 0.1, a: 0.9, cur: 0, add: true, top: true });
    }
  }

  // ------------------------------------------------------------------ per-frame update
  update(now) {
    if (now === this.lastNow) return;
    this.lastNow = now;
    if (this.pending.length) {
      const due = [];
      this.pending = this.pending.filter((p) => (p.at <= now ? (due.push(p), false) : true));
      for (const p of due) p.fn();
    }
    for (const f of this.fx) {
      if (f.hit && !f.done && now - f.t0 >= f.dur) {
        f.done = true;
        f.tx = this.liveX(f); f.ty = this.liveY(f);
        this.impact(f, f.hit, now);
      }
    }
    const load = this.parts.length;
    const lq = load < 350 ? 1 : Math.max(0.25, 1 - (load - 350) / 900);
    // perfQ (set by the game UI from the measured frame time) thins effects out on machines that can't keep up
    this.quality = lq * Math.min(1, Math.max(0.5, this.lastZ / 30)) * (this.perfQ ?? 1);
  }

  expire(now) {
    let w = 0;
    const fx = this.fx;
    for (let i = 0; i < fx.length; i++) {
      const f = fx[i];
      if (now - f.t0 < f.dur || (f.hit && !f.done)) fx[w++] = f;
    }
    fx.length = w;
    const ps = this.parts;
    w = 0;
    for (let i = 0; i < ps.length; i++) if (now - ps[i].t0 < ps[i].life) ps[w++] = ps[i];
    ps.length = w;
    if (this.decals.length && now - (this.decalGC || 0) > 1000) {
      this.decalGC = now;
      this.decals = this.decals.filter((d) => now - d.t0 < d.life);
    }
  }

  // ------------------------------------------------------------------ drawing
  /** scorch marks, ichor stains and crystal dust under everything (after terrain) */
  drawDecals(ctx, S, Sy, z, now) {
    this.lastZ = z;
    this.update(now);
    if (!this.decals.length) return;
    const W = ctx.canvas.width, H = ctx.canvas.height;
    for (const d of this.decals) {
      const age = now - d.t0;
      if (age < 0) continue;
      const t = age / d.life;
      if (t >= 1) continue;
      const x = S(d.x), y = Sy(d.y), s = d.size * z;
      if (x < -s || y < -s || x > W + s || y > H + s) continue;
      ctx.globalAlpha = d.a * Math.min(1, age / 120) * (t > 0.7 ? (1 - t) / 0.3 : 1);
      const c = Math.cos(d.rot) * s / 96, sn = Math.sin(d.rot) * s / 96;
      ctx.setTransform(c, sn * 0.8, -sn, c * 0.8, x, y);
      ctx.drawImage(d.img, -48, -48);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (d.burn && age < 6000) {
        // small fires on the rubble for a few seconds
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < d.burn; i++) {
          const fx = x + (hh(i, d.t0 | 0, 1) - 0.5) * s * 0.7, fy = y + (hh(i, d.t0 | 0, 2) - 0.5) * s * 0.5;
          const fl = 0.6 + 0.4 * Math.sin(now * 0.023 + i * 2.1) * Math.sin(now * 0.011 + i);
          const fs = z * 0.5 * (0.8 + 0.3 * fl);
          ctx.globalAlpha = Math.min(1, (6000 - age) / 1500) * 0.75 * fl;
          ctx.drawImage(fire('fire', i), fx - fs / 2, fy - fs * 0.75, fs, fs);
        }
        ctx.globalCompositeOperation = 'source-over';
      } else if (d.twinkle && age < 8000) {
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const tw = Math.sin(now * 0.006 + i * 2.3 + d.rot * 5);
          if (tw < 0.4) continue;
          const fx = x + (hh(i, d.t0 | 0, 3) - 0.5) * s * 0.6, fy = y + (hh(i, d.t0 | 0, 4) - 0.5) * s * 0.45;
          const fs = z * 0.35 * tw;
          ctx.globalAlpha = (tw - 0.4) * 1.4 * Math.min(1, (8000 - age) / 2000);
          ctx.drawImage(flare(C.cyan), fx - fs / 2, fy - fs / 2, fs, fs);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.globalAlpha = 1;
  }

  /** airPass false: ground effects (after ground entities); true: air-level effects, rings, clicks (top) */
  draw(ctx, S, Sy, z, now, airPass) {
    this.update(now);
    const ox = S(0), oy = Sy(0), k = z / TILE;
    const top = !!airPass;
    for (const f of this.fx) {
      if (!!f.top !== top) continue;
      const age = now - f.t0;
      if (age < 0 || age > f.dur) continue;
      const t = age / f.dur;
      ctx.globalCompositeOperation = 'source-over';
      switch (f.k) {
        case 'tracer': this.drawTracer(ctx, f, t, ox, oy, k, z); break;
        case 'lob': this.drawLob(ctx, f, t, ox, oy, k, z); break;
        case 'beam': this.drawBeam(ctx, f, t, ox, oy, k, z, now); break;
        case 'arc': this.drawArc(ctx, f, t, age, ox, oy, k, z); break;
        case 'slash': this.drawSlash(ctx, f, t, ox, oy, k, z); break;
        case 'muzzle': this.drawMuzzle(ctx, f, t, ox, oy, k, z); break;
        case 'flash': {
          const px = ox + f.x * k, py = oy + (f.y - (f.h || 0)) * k;
          const s = f.size * z * (f.swell ? 0.4 + 0.6 * t : 1 + 0.25 * t);
          ctx.globalCompositeOperation = f.normal ? 'source-over' : 'lighter';
          ctx.globalAlpha = f.a * (f.swell ? Math.min(1, t * 1.6) * (t > 0.8 ? (1 - t) * 5 : 1) : (1 - t) * (1 - t));
          if (f.rot) {
            const c = Math.cos(f.rot) * s / 64, sn = Math.sin(f.rot) * s / 64;
            ctx.setTransform(c, sn, -sn, c, px, py);
            ctx.drawImage(f.img, -32, -32);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
          } else ctx.drawImage(f.img, px - s / 2, py - s / 2, s, s);
          break;
        }
        case 'shock': {
          const px = ox + f.x * k, py = oy + (f.y - (f.h || 0)) * k;
          const r = (f.r0 + (f.r1 - f.r0) * ease(t)) * z / 0.82;
          ctx.globalCompositeOperation = f.normal ? 'source-over' : 'lighter';
          ctx.globalAlpha = f.a * (f.implode ? Math.min(1, t * 3) : (1 - t) * (1 - t * 0.5));
          ctx.drawImage(ring(f.col), px - r, py - r * 0.72, r * 2, r * 1.44);
          break;
        }
        case 'shield': this.drawShield(ctx, f, t, ox, oy, k, z); break;
        case 'pillar': {
          const px = ox + f.x * k, py = oy + f.y * k;
          const w = f.size * z * 1.1 * (1 - t * 0.5), hgt = z * (2.5 + f.size);
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.8 * (t < 0.15 ? t / 0.15 : (1 - t) / 0.85);
          const img = glow(f.col, true);
          ctx.drawImage(img, px - w / 2, py - hgt, w, hgt * 1.15);
          ctx.drawImage(img, px - w * 0.2, py - hgt * 0.9, w * 0.4, hgt);
          break;
        }
        case 'spawn': this.drawSpawn(ctx, f, t, age, ox, oy, k, z); break;
        case 'click': this.drawClick(ctx, f, t, ox, oy, k, z); break;
        default:
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.drawParts(ctx, top, now, ox, oy, k, z);
  }

  drawParts(ctx, top, now, ox, oy, k, z) {
    const ps = this.parts;
    if (!ps.length) return;
    const W = ctx.canvas.width, H = ctx.canvas.height;
    // pass 0: normal-blend sprites (smoke, fire, debris, droplets) and liquid streaks; pass 1: additive sprites and sparks
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalCompositeOperation = pass ? 'lighter' : 'source-over';
      for (const p of ps) {
        if (p.spark || !!p.top !== top || !!p.add !== (pass === 1)) continue;
        const a = now - p.t0;
        if (a < 0 || a >= p.life) continue;
        const t = a / p.life;
        const [x, y] = this.ppos(p, a, ox, oy, k);
        const s = (p.s0 + (p.s1 - p.s0) * ease(t)) * z;
        if (x < -s || y < -s || x > W + s || y > H + s) continue;
        const al = p.cur === 0 ? 1 - t : p.cur === 1 ? (t < 0.12 ? t / 0.12 : (1 - t) / 0.88) : p.cur === 2 ? (1 - t) * (1 - t) : t < 0.7 ? 1 : (1 - t) / 0.3;
        ctx.globalAlpha = p.a * al;
        if (p.vr !== undefined || p.rot !== undefined) {
          const r = (p.rot || 0) + (p.vr || 0) * (p.tl ? Math.min(a, p.tl) : a);
          const sc = s / p.img.width;
          const c = Math.cos(r) * sc, sn = Math.sin(r) * sc;
          ctx.setTransform(c, sn, -sn, c, x, y);
          ctx.drawImage(p.img, -p.img.width / 2, -p.img.height / 2);
          ctx.setTransform(1, 0, 0, 1, 0, 0);
        } else ctx.drawImage(p.img, x - s / 2, y - s / 2, s, s);
      }
      this.drawSparks(ctx, top, now, ox, oy, k, z, pass === 0);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /** sparks and liquid streaks: short lines along the motion, batched into one path per colour */
  drawSparks(ctx, top, now, ox, oy, k, z, liquid) {
    const ps = this.parts;
    ctx.lineCap = 'round';
    ctx.globalAlpha = liquid ? 0.9 : 0.95;
    let col = null, lw = 0;
    for (const p of ps) {
      if (!p.spark || !!p.top !== top || !!p.liquid !== liquid) continue;
      const a = now - p.t0;
      if (a < 0 || a >= p.life) continue;
      const w = Math.max(1, z * 0.04 * (p.w || 1));
      if (p.spark !== col || w !== lw) {
        if (col) ctx.stroke();
        col = p.spark; lw = w;
        ctx.strokeStyle = `rgb(${col})`;
        ctx.lineWidth = w;
        ctx.beginPath();
      }
      const t = a / p.life;
      const [x1, y1] = this.ppos(p, a, ox, oy, k);
      const [x0, y0] = this.ppos(p, Math.max(0, a - 22 - 30 * (1 - t)), ox, oy, k);
      // fade by shortening toward the head
      ctx.moveTo(x1 + (x0 - x1) * (1 - t), y1 + (y0 - y1) * (1 - t));
      ctx.lineTo(x1, y1);
    }
    if (col) ctx.stroke();
    ctx.lineCap = 'butt';
  }

  /** screen position of a particle at age a */
  ppos(p, a, ox, oy, k) {
    let ax = a, h;
    if (p.tl !== undefined && a > p.tl) {
      ax = p.tl + (a - p.tl) * 0.15; // slide a little after landing
      h = 0;
    } else h = p.h + p.vh * a - 0.5 * p.g * a * a;
    const s = ax / (1 + p.dr * ax);
    return [ox + (p.x + p.vx * s) * k, oy + (p.y + p.vy * s - h) * k];
  }

  // projectile helpers
  ends(f, ox, oy, k) {
    if (!f.done) { f.tx = this.liveX(f); f.ty = this.liveY(f); }
    return [ox + f.sx * k, oy + (f.sy - f.sh) * k, ox + f.tx * k, oy + (f.ty - f.th) * k];
  }

  drawTracer(ctx, f, t, ox, oy, k, z) {
    const [x0, y0, x1, y1] = this.ends(f, ox, oy, k);
    const dist = Math.hypot(x1 - x0, y1 - y0) || 1;
    const lf = Math.min(0.85, (f.len * z) / dist);
    const hx = x0 + (x1 - x0) * t, hy = y0 + (y1 - y0) * t;
    const tt = Math.max(0, t - lf);
    const tx = x0 + (x1 - x0) * tt, ty = y0 + (y1 - y0) * tt;
    const lw = Math.max(1, z * 0.04 * f.lw);
    ctx.lineCap = 'round';
    ctx.globalAlpha = 1;
    ctx.strokeStyle = f.slug ? 'rgba(235,110,30,0.6)' : 'rgba(230,140,40,0.45)';
    ctx.lineWidth = lw * 2.4;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    const mx = (tx + hx) / 2, my = (ty + hy) / 2;
    ctx.strokeStyle = f.slug ? 'rgb(255,236,190)' : `rgb(${C.tracer})`;
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.lineCap = 'butt';
    const s = z * (f.slug ? 0.55 : 0.3);
    ctx.drawImage(glow(f.slug ? C.fireLight : C.tracer, true), hx - s / 2, hy - s / 2, s, s);
    ctx.globalCompositeOperation = 'source-over';
  }

  drawLob(ctx, f, t, ox, oy, k, z) {
    if (!f.done) { f.tx = this.liveX(f); f.ty = this.liveY(f); }
    const pos = (u) => {
      const wx = f.sx + (f.tx - f.sx) * u, wy = f.sy + (f.ty - f.sy) * u;
      const h = f.sh + (f.th - f.sh) * u + f.arc * TILE * 4 * u * (1 - u);
      return [ox + wx * k, oy + (wy - h) * k, ox + wx * k, oy + wy * k];
    };
    const [x, y, gx, gy] = pos(t);
    // ground shadow sells the arc
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(gx, gy, z * 0.1, z * 0.06, 0, 0, TAU); ctx.fill();
    if (f.shell) {
      ctx.globalAlpha = 1;
      for (let i = 3; i >= 1; i--) {
        const [tx, ty] = pos(Math.max(0, t - i * 0.07));
        const s = z * (0.14 + i * 0.07);
        ctx.globalAlpha = 0.28 - i * 0.06;
        ctx.drawImage(puff('grey', i), tx - s / 2, ty - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#2b2d2a';
      ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, z * 0.085), 0, TAU); ctx.fill();
      ctx.fillStyle = '#8c8f86';
      ctx.beginPath(); ctx.arc(x - z * 0.025, y - z * 0.025, Math.max(0.6, z * 0.03), 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      const s = z * 0.3 * (0.8 + 0.2 * Math.sin(t * 60));
      ctx.drawImage(glow(C.fireLight, true), x + z * 0.05 - s / 2, y - z * 0.05 - s / 2, s, s);
    } else {
      const sz = f.big ? 1.35 : 1;
      ctx.globalCompositeOperation = 'lighter';
      let s = z * 0.5 * sz;
      ctx.globalAlpha = 0.65;
      ctx.drawImage(glow(C.acid), x - s / 2, y - s / 2, s, s);
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 3; i >= 1; i--) {
        const [tx, ty] = pos(Math.max(0, t - i * 0.06));
        s = z * (0.17 - i * 0.03) * sz;
        ctx.globalAlpha = 0.8 - i * 0.18;
        ctx.drawImage(drop('acid'), tx - s / 2, ty - s / 2, s, s);
      }
      s = z * 0.22 * sz;
      ctx.globalAlpha = 1;
      ctx.drawImage(drop('acid'), x - s / 2, y - s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  drawBeam(ctx, f, t, ox, oy, k, z, now) {
    const [x0, y0, x1, y1] = this.ends(f, ox, oy, k);
    const I = t < 0.15 ? 1 : (1 - t) / 0.85;
    const grow = Math.min(1, t / 0.12); // the beam snaps out from the emitter
    const ex = x0 + (x1 - x0) * grow, ey = y0 + (y1 - y0) * grow;
    const wob = 0.85 + 0.15 * Math.sin(now * 0.09 + f.seed);
    const w = f.w * wob;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 1;
    // coloured body in normal blend (keeps its hue on bright ground), white-hot core added on top
    ctx.globalAlpha = 0.35 * I;
    bandLine(ctx, band(C.violet), x0, y0, ex, ey, Math.max(8, z * 0.45 * w));
    ctx.globalAlpha = 0.95 * I;
    bandLine(ctx, band('24,200,184'), x0, y0, ex, ey, Math.max(4, z * 0.2 * w));
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(200,255,250,${0.85 * I})`;
    ctx.lineWidth = Math.max(1, z * 0.03 * w);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.lineCap = 'butt';
    const s = z * (0.35 + 0.3 * f.w) * (0.6 + 0.4 * I);
    ctx.globalAlpha = I;
    ctx.drawImage(glow(C.teal, true), x0 - s / 2, y0 - s / 2, s, s);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  drawArc(ctx, f, t, age, ox, oy, k, z) {
    const [x0, y0, x1, y1] = this.ends(f, ox, oy, k);
    const I = t < 0.2 ? 1 : (1 - t) / 0.8;
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const b = Math.floor(age / 45);
    const N = 8;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, off = i === 0 || i === N ? 0 : (hh(f.seed, i, b) - 0.5) * z * 0.7 * Math.sin(u * Math.PI);
      pts.push([x0 + dx * u + nx * off, y0 + dy * u + ny * off]);
    }
    const bi = 3 + (b % 3);
    const br = [pts[bi]];
    for (let i = 1; i <= 2; i++) {
      const [px, py] = br[i - 1];
      br.push([px + dx / N * 0.8 + nx * (hh(f.seed, i, b + 99) - 0.3) * z * 0.6, py + dy / N * 0.8 + ny * (hh(f.seed, i, b + 99) - 0.3) * z * 0.6]);
    }
    const path = () => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      br.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    };
    const segs = (img, w, a) => {
      ctx.globalAlpha = a;
      for (let i = 1; i < pts.length; i++) bandLine(ctx, img, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], w);
      for (let i = 1; i < br.length; i++) bandLine(ctx, img, br[i - 1][0], br[i - 1][1], br[i][0], br[i][1], w * 0.7);
    };
    segs(band(C.violet), Math.max(8, z * 0.4), 0.45 * I);
    segs(band('24,200,184'), Math.max(4, z * 0.16), 0.95 * I);
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    path();
    ctx.strokeStyle = `rgba(200,255,250,${0.85 * I})`; ctx.lineWidth = Math.max(1, z * 0.028); ctx.stroke();
    ctx.lineJoin = 'miter';
    const s = z * 0.8 * I;
    ctx.drawImage(glow(C.cyan, true), x0 - s / 2, y0 - s / 2, s, s);
    ctx.globalCompositeOperation = 'source-over';
  }

  drawSlash(ctx, f, t, ox, oy, k, z) {
    const x = ox + f.tx * k, y = oy + (f.ty - f.th) * k;
    const r = z * (f.big ? 0.6 : 0.36);
    const p = Math.min(1, t / 0.35);
    const al = t < 0.35 ? 1 : (1 - t) / 0.65;
    const base = f.ang + Math.PI / 2 * (f.flip ? -1 : 1);
    const span = 1.6;
    const nx = Math.cos(f.ang), ny = Math.sin(f.ang);
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalCompositeOperation = pass ? 'lighter' : 'source-over';
      ctx.strokeStyle = pass ? `rgba(255,232,190,${al})` : `rgba(40,24,8,${0.55 * al})`;
      ctx.lineWidth = pass ? Math.max(1, z * 0.04) : Math.max(2, z * 0.09);
      ctx.beginPath();
      for (let i = -1; i <= 1; i++) {
        const cx = x - nx * r * 0.6 + Math.cos(base) * i * z * 0.1, cy = y - ny * r * 0.6 + Math.sin(base) * i * z * 0.1;
        const a0 = f.ang - span / 2 * (f.flip ? -1 : 1);
        const a1 = a0 + span * p * (f.flip ? -1 : 1);
        ctx.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r * 0.8);
        const steps = 6;
        for (let s = 1; s <= steps; s++) {
          const a = a0 + (a1 - a0) * (s / steps);
          ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8);
        }
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  drawMuzzle(ctx, f, t, ox, oy, k, z) {
    const x = ox + f.x * k, y = oy + (f.y - f.h) * k;
    const s = (f.size * z) / 64 * (1 + t * 0.3);
    const c = Math.cos(f.ang) * s, sn = Math.sin(f.ang) * s;
    ctx.globalAlpha = (1 - t) * (1 - t * 0.5);
    ctx.setTransform(c, sn, -sn, c, x, y);
    ctx.drawImage(muzzle('255,150,40'), -6, -16);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glow(C.flash, true), -20, -20, 40, 40);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  drawShield(ctx, f, t, ox, oy, k, z) {
    const e = this.entity(f.tid);
    if (e) { f.x = e.x; f.y = e.y; }
    const T = e ? TYPES[e.t] : null;
    const rx = T ? (T.size ? T.size[0] * 0.62 : (T.radius / TILE) * 1.45) * z : z * 0.5;
    const ry = T && T.size ? rx * (T.size[1] / T.size[0]) * 0.85 : rx * 0.85;
    const x = ox + f.x * k, y = oy + f.y * k - (T && T.air ? AIR_H * k : 0);
    const al = (1 - t) * (f.strong ? 1 : 0.85);
    ctx.globalAlpha = 1;
    // faint bubble
    ctx.strokeStyle = `rgba(60,170,230,${0.35 * al})`;
    ctx.lineWidth = Math.max(1, z * 0.05);
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.stroke();
    // bright arc facing the hit
    const sp = 0.7 + t * 0.6;
    ctx.strokeStyle = `rgba(${C.violet},${0.5 * al})`;
    ctx.lineWidth = Math.max(2, z * 0.11 * (1 - t * 0.5));
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, f.ang - sp * 0.8, f.ang + sp * 0.8); ctx.stroke();
    ctx.strokeStyle = `rgba(70,200,255,${0.9 * al})`;
    ctx.lineWidth = Math.max(1.4, z * (f.strong ? 0.07 : 0.05) * (1 - t * 0.5));
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, f.ang - sp, f.ang + sp); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(220,250,255,${al})`;
    ctx.lineWidth = Math.max(1, z * 0.022);
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, f.ang - sp * 0.6, f.ang + sp * 0.6); ctx.stroke();
    const hx = x + Math.cos(f.ang) * rx, hy = y + Math.sin(f.ang) * ry;
    const s = z * (f.strong ? 0.8 : 0.55) * (1 - t * 0.5);
    ctx.globalAlpha = al;
    ctx.drawImage(glow(C.shield, true), hx - s / 2, hy - s / 2, s, s);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  drawSpawn(ctx, f, t, age, ox, oy, k, z) {
    const x = ox + f.x * k, y = oy + f.y * k;
    for (let i = 0; i < f.rings; i++) {
      const tt = (age - i * 140) / (f.dur - i * 140);
      if (tt < 0 || tt > 1) continue;
      const e = ease(tt);
      const sc = i ? 0.8 + 0.5 * e : 1.12 - 0.14 * e;
      const rx = f.rx * z * sc, ry = f.ry * z * sc;
      const al = f.a * (i ? 0.7 * (1 - tt) : tt < 0.6 ? 1 : (1 - tt) / 0.4);
      const lw = Math.max(1.2, z * (i ? 0.04 : 0.06));
      ctx.globalCompositeOperation = 'source-over';
      if (!i) {
        ctx.globalAlpha = al * 0.45;
        ctx.strokeStyle = '#000';
        ctx.lineWidth = lw + 2;
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = al;
      ctx.strokeStyle = `rgb(${f.col})`;
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.stroke();
      if (!i) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = al * (1 - tt);
        ctx.strokeStyle = 'rgb(255,255,255)';
        ctx.lineWidth = Math.max(1, lw * 0.4);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  drawClick(ctx, f, t, ox, oy, k, z) {
    const x = ox + f.x * k, y = oy + f.y * k;
    const e = ease(Math.min(1, t * 1.4));
    const r = z * (0.62 - 0.36 * e);
    const al = t < 0.7 ? 1 : (1 - t) / 0.3;
    const col = f.col;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 * (1 - t);
    const gs = z * 0.9 * (1 - t * 0.5);
    ctx.drawImage(glow(col), x - gs / 2, y - gs * 0.36, gs, gs * 0.72);
    ctx.globalCompositeOperation = 'source-over';
    // dark under-stroke keeps it crisp on bright ground
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = al * (pass ? 1 : 0.5);
      ctx.strokeStyle = pass ? `rgb(${col})` : 'rgba(0,0,0,0.8)';
      ctx.lineWidth = Math.max(1.2, z * 0.045) + (pass ? 0 : 2);
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.7, 0, 0, TAU); ctx.stroke();
      // four inward chevrons closing on the point
      const d = z * (0.95 - 0.55 * e), c = z * 0.13;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        const ca = Math.cos(a), sa = Math.sin(a) * 0.7;
        const px = x + ca * d, py = y + sa * d;
        const nx = -Math.sin(a), ny = Math.cos(a) * 0.7;
        ctx.moveTo(px + ca * c + nx * c, py + sa * c + ny * c);
        ctx.lineTo(px, py);
        ctx.lineTo(px + ca * c - nx * c, py + sa * c - ny * c);
      }
      ctx.stroke();
    }
    if (t < 0.35) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1 - t / 0.35;
      const s = z * 0.35;
      ctx.drawImage(glow(col, true), x - s / 2, y - s / 2, s, s);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ ambient
  /** list: visible ground entities as [e, worldX, worldY]: smoke/fire/drips/sparks on damaged structures */
  drawAmbient(ctx, list, S, Sy, z, now) {
    for (const [e, wx, wy] of list) {
      const T = TYPES[e.t];
      if (T.kind === 'resource' || e.owner < 0) continue;
      const f = e.hp / T.hp;
      if (T.kind === 'building') {
        if (!e.done || f >= 0.5) continue;
        this.damaged(ctx, e, T, S(wx), Sy(wy), z, now, f < 0.25 ? 2 : 1);
      } else if (f < 0.35 && T.tags.includes('mech')) {
        // a thin trail of smoke from a crippled vehicle
        const x = S(wx), y = Sy(wy);
        for (let j = 0; j < 3; j++) {
          const ph = ((now / 900 + j / 3 + hh(e.id, j)) % 1);
          const s = z * (0.25 + 0.4 * ph);
          ctx.globalAlpha = 0.45 * Math.min(1, ph * 6) * (1 - ph);
          ctx.drawImage(puff('smoke', j), x + ph * z * 0.3 - s / 2, y - z * 0.2 - ph * z * 0.8 - s / 2, s, s);
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  damaged(ctx, e, T, x, y, z, now, sev) {
    const [w, hgt] = T.size;
    const np = (w >= 3 ? 2 : 1) + (sev === 2 ? 1 : 0);
    const sc = Math.min(1.4, 0.7 + w * 0.15);
    for (let i = 0; i < np; i++) {
      const px = x + (hh(e.id, i, 1) - 0.5) * w * z * 0.6;
      const py = y + (hh(e.id, i, 2) - 0.5) * hgt * z * 0.5 - z * 0.25;
      const seed = hh(e.id, i, 3) * 10;
      if (T.faction === 'thorn') this.ooze(ctx, px, py, z, now, sev, seed, sc);
      else if (T.faction === 'lumen') this.flicker(ctx, px, py, z, now, sev, seed, sc);
      else this.burn(ctx, px, py, z, now, sev, seed, sc);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  burn(ctx, x, y, z, now, sev, seed, sc) {
    // smoke first (behind the flames), rising and drifting right
    const n = sev === 2 ? 7 : 5, P = sev === 2 ? 2200 : 2800;
    for (let j = 0; j < n; j++) {
      const ph = ((now / P + j / n + seed) % 1);
      const s = z * sc * (0.45 + 1.0 * ph);
      ctx.globalAlpha = (sev === 2 ? 0.8 : 0.65) * Math.min(1, ph * 5) * (1 - ph);
      ctx.drawImage(puff('soot', j), x + ph * z * 0.9 * sc - s / 2, y - z * 0.25 - ph * z * 2 * sc - s / 2, s, s);
    }
    if (sev === 2) {
      // tongues of flame: fire sprites stretched upward from a common base, flickering in height
      for (let j = 0; j < 3; j++) {
        const fl = 0.6 + 0.4 * Math.sin(now * 0.023 + j * 2.3 + seed) * Math.sin(now * 0.014 + j * 1.7 + seed);
        const w = z * sc * (j === 1 ? 0.42 : 0.3), hgt = w * (1.4 + 0.8 * fl);
        ctx.globalAlpha = 0.85 + 0.15 * fl;
        ctx.drawImage(fire('fire', j), x + (j - 1) * z * 0.13 * sc - w / 2, y + w * 0.15 - hgt, w, hgt);
      }
      ctx.globalCompositeOperation = 'lighter';
      const fl = 0.7 + 0.3 * Math.sin(now * 0.017 + seed);
      let s = z * 0.9 * sc;
      ctx.globalAlpha = 0.35 * fl;
      ctx.drawImage(glow(C.fireLight), x - s / 2, y - s * 0.6, s, s);
      // embers
      for (let j = 0; j < 3; j++) {
        const ph = (now / 1100 + j / 3 + seed) % 1;
        s = z * 0.12;
        ctx.globalAlpha = 1 - ph;
        ctx.drawImage(glow(C.fireLight, true), x + Math.sin(ph * 6 + j * 2 + seed) * z * 0.25 + ph * z * 0.3 - s / 2, y - z * 0.3 - ph * z * 1.4 - s / 2, s, s);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  ooze(ctx, x, y, z, now, sev, seed, sc) {
    // a pulsing amber wound (normal blend so it reads on green flesh, then a hot additive heart)
    const pu = 0.5 + 0.5 * Math.sin(now * 0.004 + seed * 3);
    let s = z * 0.6 * sc * (0.85 + 0.25 * pu);
    ctx.globalAlpha = 0.35 + 0.2 * pu;
    ctx.drawImage(glow(C.amber), x - s / 2, y - s / 2, s, s);
    ctx.globalCompositeOperation = 'lighter';
    s *= 0.45;
    ctx.globalAlpha = 0.35 + 0.35 * pu;
    ctx.drawImage(glow(C.amber, true), x - s / 2, y - s / 2, s, s);
    ctx.globalCompositeOperation = 'source-over';
    // bubbles swelling and popping in the wound
    for (let j = 0; j < 3; j++) {
      const ph = (now / 1300 + j / 3 + seed * 0.37) % 1;
      const bx = x + (hh(j, seed * 100 | 0, 5) - 0.5) * z * 0.35 * sc, by = y + (hh(j, seed * 100 | 0, 6) - 0.5) * z * 0.25 * sc;
      s = z * 0.2 * ph;
      ctx.globalAlpha = ph < 0.9 ? 0.95 : (1 - ph) * 9;
      ctx.drawImage(drop('ichor'), bx - s / 2, by - s / 2, s, s);
    }
    // drips running down the side and splashing
    const n = sev === 2 ? 5 : 3;
    for (let j = 0; j < n; j++) {
      const ph = (now / 1500 + j / n + seed) % 1;
      const dx = x + (hh(j, seed * 100 | 0) - 0.5) * z * 0.7 * sc;
      if (ph < 0.8) {
        const u = ph / 0.8;
        s = z * 0.17 * (0.5 + 0.5 * Math.min(1, u * 3));
        ctx.globalAlpha = 1;
        ctx.drawImage(drop('ichor'), dx - s / 2, y + u * u * z * 0.7 - s / 2, s, s * (1 + u * 0.7));
      } else {
        const u = (ph - 0.8) / 0.2;
        ctx.globalAlpha = 0.8 * (1 - u);
        ctx.fillStyle = '#34401a';
        ctx.beginPath(); ctx.ellipse(dx, y + z * 0.72, z * 0.14 * (0.5 + u), z * 0.06 * (0.5 + u), 0, 0, TAU); ctx.fill();
      }
    }
    if (sev === 2) {
      for (let j = 0; j < 3; j++) {
        const ph = (now / 2400 + j / 3 + seed) % 1;
        s = z * sc * (0.4 + 0.7 * ph);
        ctx.globalAlpha = 0.5 * Math.min(1, ph * 5) * (1 - ph);
        ctx.drawImage(puff('vapour', j), x + ph * z * 0.5 - s / 2, y - z * 0.2 - ph * z * 1.3 - s / 2, s, s);
      }
    }
  }

  flicker(ctx, x, y, z, now, sev, seed, sc) {
    // a wounded crystal: its glow stutters (normal-blend teal so it shows on pearl surfaces, plus a hot core)
    const b = Math.floor(now / 70);
    const on = hh(b, seed * 1000 | 0) > (sev === 2 ? 0.45 : 0.3);
    let s = z * 0.75 * sc;
    ctx.globalAlpha = on ? 0.55 : 0.15;
    ctx.drawImage(glow('30,200,196'), x - s / 2, y - s / 2, s, s);
    if (on) {
      ctx.globalCompositeOperation = 'lighter';
      s *= 0.4;
      ctx.globalAlpha = 0.7;
      ctx.drawImage(glow(C.cyan, true), x - s / 2, y - s / 2, s, s);
      ctx.globalCompositeOperation = 'source-over';
    }
    // crackling arcs
    const ba = Math.floor(now / 110);
    const n = sev === 2 ? 2 : 1;
    ctx.lineJoin = 'round';
    for (let j = 0; j < n; j++) {
      if (hh(ba, j, seed * 1000 | 0) > (sev === 2 ? 0.55 : 0.35)) continue;
      const a0 = hh(ba, j, 7) * TAU, L = z * (0.35 + 0.35 * hh(ba, j, 8)) * sc;
      ctx.beginPath();
      let px = x, py = y;
      ctx.moveTo(px, py);
      for (let i = 1; i <= 4; i++) {
        const a = a0 + (hh(ba, i, j + 11) - 0.5) * 1.6;
        px += Math.cos(a) * L / 4; py += Math.sin(a) * L / 4 * 0.8;
        ctx.lineTo(px, py);
      }
      ctx.globalAlpha = 0.9;
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(110,70,210,0.55)'; ctx.lineWidth = Math.max(2.5, z * 0.08); ctx.stroke();
      ctx.strokeStyle = 'rgb(20,190,190)'; ctx.lineWidth = Math.max(1.4, z * 0.035); ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgb(200,255,250)'; ctx.lineWidth = Math.max(1, z * 0.014); ctx.stroke();
      s = z * 0.3;
      ctx.drawImage(flare(C.cyan), px - s / 2, py - s / 2, s, s);
    }
    ctx.lineJoin = 'miter';
    ctx.globalCompositeOperation = 'source-over';
    if (sev === 2) {
      for (let j = 0; j < 3; j++) {
        const ph = (now / 2600 + j / 3 + seed) % 1;
        s = z * sc * (0.35 + 0.6 * ph);
        ctx.globalAlpha = 0.35 * Math.min(1, ph * 5) * (1 - ph);
        ctx.drawImage(puff('haze', j), x + ph * z * 0.4 - s / 2, y - z * 0.2 - ph * z * 1.1 - s / 2, s, s);
      }
    }
  }
}
