// Effects from simulation events: muzzle flashes, tracers, projectiles, beams, impacts, shield ripples, explosions
// (flash, fireball, smoke, debris, sparks, shockwave), scorch/ichor/crystal decals, build rings, click markers, and
// ambient smoke/fire/drips/sparks on damaged structures. Client-only: never mutates the game.
//
// Everything is drawn from pre-rendered sprites (fx-sprites.js) with drawImage, globalAlpha and 'lighter'; no
// gradients or blur are created per frame. Particles move analytically (position is a function of age), so a frozen
// clock freezes them. Positions are world units (256 per tile); `h` is height above the ground (drawn upward).
import { TYPES, SALVAGE_TIME } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { glow, flare, ring, band, muzzle, puff, plume, wisp, fire, flameTongue, flameBit, chunk, drop, decal, burr } from './fx-sprites.js';

const V = TILE / 1000; // 1 tile per second, in world units per ms
const G = (TILE * 18) / 1e6; // debris gravity: 18 tiles/s²
const AIR_H = TILE / 2; // air units are drawn half a tile up
const MAX_PARTS = 2200;
const MAX_FX = 700;
const MAX_DECALS = 90;
const TAU = Math.PI * 2;
// damaged structures smoke below SMOKE_HP of their health and burn (ooze, crackle) below FIRE_HP
const SMOKE_HP = 0.6;
const FIRE_HP = 0.35;
// one wind for all smoke, embers and flames: screen direction smoke drifts in as it rises
const WIND_X = 0.85;
const WIND_Y = -0.25;

// faction palettes ('r,g,b')
/** the Carillon's Ring colour (docs/ADVANCED.md 8.4: pale gold, clear of the player colours, accents and statuses) */
export const BELL = '#ffd296';
const C = {
  tracer: '255,214,140', fireLight: '255,190,90', flash: '255,226,170', spark: '255,196,110',
  acid: '178,236,64', amber: '255,186,64',
  teal: '96,240,228', cyan: '170,250,255', violet: '160,112,255', pearl: '236,240,250',
  shield: '120,220,255',
  // Deep Tier casts (docs/ADVANCED.md 8.4): steel grey Brace, sap green Rotsap, white-gold Shatter Tone, weld orange
  steel: '186,196,208', sap: '150,184,60', gold: '255,240,184', weld: '255,170,80',
  // the utility units (M5): the Carillon's Ring, a warm pale bell gold (BELL, checked in palette.test.js); the
  // Burrback's burr dust
  bell: '255,210,150', burr: '176,140,80',
  // the siege units (M6): the Sower's rust bramble seed (the brambles' colour, siege.js BRAMBLE), the Heliostat's
  // sunlight beam
  seed: '154,90,44', sun: '255,236,170',
  // the pinnacles (M7): the Rootmaw's tendril and thorns (bark and a red sap), the Flare's white-gold and the
  // Covering Light glint (pale facet blue: casting.js COVER_COLOR)
  bark: '150,110,70', redsap: '190,70,60', facet: '200,230,255',
};

/** the light of each faction's salvage: torch sparks, amber sap, teal crystal */
const SALV_COL = { forge: C.spark, thorn: C.amber, lumen: C.teal };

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
/** how much of a smoke column to draw for an ambient budget aq (0.35..1) */
const colL = (aq) => Math.min(1, 0.55 + 0.45 * aq);
/** smooth value noise in 0..1 (flicker): t in knots, s a seed */
function vn(t, s) {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return hh(i, s) * (1 - u) + hh(i + 1, s) * u;
}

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
        case 'salvage':
          if (isVisible(ev.x, ev.y)) this.salvageRing(ev, now);
          break;
        case 'salvaged':
          if (isVisible(ev.x, ev.y)) this.salvaged(ev, now);
          break;
        case 'pulse':
          if (isVisible(ev.x, ev.y)) this.pulseRing(ev, now);
          break;
        case 'cast': // an aimed spell lands (Deep Tier)
          if (isVisible(ev.tx, ev.ty) || isVisible(ev.x, ev.y)) this.cast(ev, now);
          break;
        case 'heal': // Weld and Refrain, on their own
          if (isVisible(ev.tx, ev.ty) || isVisible(ev.x, ev.y)) this.heal(ev, now);
          break;
        case 'land': // a delayed hit lands (Deep Tier M6): the shell bursts, the pod splits
          if (isVisible(ev.x, ev.y)) this.land(ev, now);
          break;
        case 'cover': // Covering Light takes a share of a hit (M7): a thin facet beam to the Gloriole, a glint on the unit
          if (isVisible(ev.x, ev.y)) this.coverFx(ev, now);
          break;
        case 'mode': // a form switch starts or ends (Deep Tier M5)
          if (isVisible(ev.x, ev.y)) this.modeFx(ev, now);
          break;
        case 'click':
          // a touch order's marker is half again as large and lasts 600 ms (docs/TOUCH.md 3.2)
          this.addFx({ k: 'click', x: ev.x, y: ev.y, t0: now, dur: ev.big ? 600 : 520, col: hexRgb(ev.color || '#5dff86'), top: true, s: ev.big ? 1.5 : 1 });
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

  /** a delayed hit lands (Deep Tier M6): a Breaker shell's blast (fire and a scorch) or a Sower pod splitting into a
   *  rust burst (the brambles themselves are drawn from the sim's zones, siege.js) */
  land(ev, now) {
    const R = Math.max(0.5, ev.r / TILE);
    if (ev.fx === 'broadside') {
      // Broadside (M7): four blasts staggered over the ring, a big shock and one scorch
      for (let i = 0; i < 4; i++) {
        const a = rnd() * TAU, d = i ? rr(0.3, 0.75) * ev.r : 0, t = now + i * 70;
        this.later(t, () => this.boomForge(ev.x + Math.cos(a) * d, ev.y + Math.sin(a) * d, 0, R * (i ? 0.45 : 0.7), false, t, { decal: 0, dust: i === 0, small: i > 0 }));
      }
      this.addFx({ k: 'shock', x: ev.x, y: ev.y, h: 0, r0: R * 0.3, r1: R * 1.2, t0: now, dur: 380, col: C.fireLight, a: 0.55 });
      this.addDecal('scorch', ev.x, ev.y, R * 1.1, now, 12000, 0.7);
      return;
    }
    if (ev.fx === 'pod') {
      this.addFx({ k: 'flash', img: glow(C.seed, true), x: ev.x, y: ev.y, h: 0, size: R * 1.8, t0: now, dur: 200, a: 0.7 });
      this.addFx({ k: 'shock', x: ev.x, y: ev.y, h: 0, r0: R * 0.2, r1: R * 1.3, t0: now, dur: 320, col: C.seed, a: 0.55 });
      for (let i = 0; i < this.q(5); i++) {
        const a = rnd() * TAU, s = rr(0.6, 1.8) * V;
        this.part({ img: chunk('chitin', i), x: ev.x, y: ev.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: rr(1, 2.5) * V, g: G, floor: true, t0: now, life: rr(500, 800), s0: rr(0.1, 0.16), rot: rnd() * TAU, vr: rr(-0.02, 0.02), cur: 3 });
      }
      this.part({ img: puff('dust', rnd() * 4 | 0), x: ev.x, y: ev.y, vh: 0.4 * V, t0: now, life: 800, s0: R * 0.6, s1: R * 1.5, a: 0.45, cur: 1 });
      return;
    }
    this.boomForge(ev.x, ev.y, 0, R * 0.9, false, now, { decal: R * 1.2, dust: true });
  }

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
      // the casters' sidearms (Deep Tier): a rivet gun, a sap squirt, a ringing tone
      case 'rivet':
        this.addFx({ k: 'muzzle', x: sx, y: sy, h: sh, ang, t0: now, dur: 50, size: 0.4, top });
        this.addFx({ ...base, k: 'tracer', t0: now, dur: Math.max(40, (dist / 40) * 1000), len: 0.6, lw: 1.2, hit: 'bullet' });
        break;
      case 'sap':
        this.addFx({ ...base, k: 'lob', t0: now, dur: 160 + dist * 40, arc: 0.25 + dist * 0.1, big: false, hit: 'spit' });
        break;
      case 'tone':
        this.addFx({ ...base, k: 'beam', t0: now, dur: 140, w: 0.45, seed: rnd() * 1e6 | 0 });
        this.later(now + 25, () => this.impact({ ...base, tx: this.liveX(base), ty: this.liveY(base), k: 'beam', w: 0.45 }, 'beam', now + 25));
        break;
      // the utility units (Deep Tier M5): the anchored Jackrig's flak, the Burrback's burr, the Carillon's Ring
      case 'flak':
        this.addFx({ k: 'muzzle', x: sx, y: sy, h: TILE * 0.35, ang, t0: now, dur: 70, size: 0.7, top: true });
        this.addFx({ ...base, sh: TILE * 0.35, k: 'tracer', t0: now, dur: Math.max(60, (dist / 34) * 1000), len: 0.7, lw: 1.4, hit: 'flak' });
        break;
      case 'burr':
        this.addFx({ ...base, k: 'lob', t0: now, dur: 150 + dist * 38, arc: 0.2 + dist * 0.06, burr: true, hit: 'burr' });
        break;
      case 'chime': this.chime(ev, se, now); break;
      // the pinnacles (M7): the Rootmaw's bark tendril lash (Drain: a red sap bead runs back along it) and the
      // Dockbarge's Broadside volley (the shells fly for the marker's whole time, the burst comes with 'land')
      case 'tendril':
        this.addFx({ ...base, k: 'slash', t0: now, dur: 240, big: true, flip: rnd() < 0.5 });
        this.impact(base, 'maul', now);
        this.part({ spark: C.redsap, x: base.tx, y: base.ty, h: TILE * 0.2, vx: (sx - base.tx) / 300, vy: (sy - base.ty) / 300, vh: 0, t0: now + 60, life: 300 });
        break;
      case 'broadside': {
        const flight = Math.max(200, (ev.land || 40) * (1000 / 20));
        for (let i = 0; i < 3; i++) {
          const t0 = now + i * 90, j = (i - 1) * TILE * 0.6;
          this.addFx({ k: 'muzzle', x: ev.x, y: ev.y, h: AIR_H, ang: ang + (i - 1) * 0.3, t0, dur: 110, size: 1.2, top: true });
          this.addFx({ ...base, sx: ev.x, sy: ev.y, sh: AIR_H, tx: ev.tx + j, ty: ev.ty - j * 0.5, ox: 0, oy: 0, tid: 0, th: 0, k: 'lob', t0, dur: flight - i * 90, arc: 1.2 + dist * 0.15, shell: true });
        }
        break;
      }
      // Deep Tier siege (M6): a delayed hit flies to the point for exactly its landing time (ev.land ticks; the
      // burst comes with the 'land' event, not here), high and slow, so the marker and the shell read together
      case 'lob': case 'pod': {
        const flight = Math.max(200, (ev.land || 20) * (1000 / 20));
        const at = { ...base, tx: ev.tx, ty: ev.ty, ox: 0, oy: 0, tid: 0, th: 0 };
        if (ev.fx === 'lob') {
          this.addFx({ k: 'muzzle', x: ev.x, y: ev.y, h: TILE * 0.35, ang, t0: now, dur: 110, size: 1.2, top: true });
          for (let i = 0; i < this.q(2); i++)
            this.part({ img: puff('grey', i), x: ev.x, y: ev.y, h: TILE * 0.3, vx: rr(-0.2, 0.2) * V, vy: rr(-0.2, 0.2) * V, vh: 0.6 * V, dr: 0.004, t0: now, life: rr(600, 900), s0: 0.3, s1: 0.9, a: 0.45, cur: 1 });
        }
        this.addFx({ ...at, sx: ev.x, sy: ev.y, sh: TILE * 0.3, k: 'lob', t0: now, dur: flight, arc: 1.4 + dist * 0.2, shell: ev.fx === 'lob', pod: ev.fx === 'pod' });
        break;
      }
      case 'glint':
        this.addFx({ ...base, k: 'beam', t0: now, dur: 110, w: 0.35, seed: rnd() * 1e6 | 0, col: C.sun });
        this.later(now + 25, () => this.impact({ ...base, tx: this.liveX(base), ty: this.liveY(base), k: 'beam', w: 0.35 }, 'beam', now + 25));
        break;
      case 'helio':
        // the unfolded Heliostat's long sun beam: wide, held a while, a white-hot burn where it lands
        this.addFx({ ...base, sh: TILE * 0.3, k: 'beam', t0: now, dur: 520, w: 1.7, seed: rnd() * 1e6 | 0, col: C.sun });
        this.later(now + 30, () => this.impact({ ...base, tx: this.liveX(base), ty: this.liveY(base), k: 'beam', w: 1.6 }, 'beam', now + 30));
        this.later(now + 30, () => this.addFx({ k: 'flash', img: glow(C.sun, true), x: this.liveX(base), y: this.liveY(base), h: TILE * 0.1, size: 1.3, t0: now + 30, dur: 420, a: 0.8 }));
        break;
      default:
        this.addFx({ ...base, k: 'tracer', t0: now, dur: Math.max(40, (dist / 48) * 1000), len: 0.9, lw: 1, hit: 'bullet' });
    }
  }

  // ------------------------------------------------------------------ casts (Deep Tier, docs/ADVANCED.md 4.1-4.3)
  /** an aimed spell lands at (tx, ty) with radius r: Brace a steel ring, Rotsap a sap splash, Shatter Tone a gold
   *  implosion and burst. The wind-up ring before it is drawn by casting.js. */
  cast(ev, now) {
    const x = ev.tx, y = ev.ty, R = (ev.r || TILE) / TILE;
    const sparks = (n, col, sp, life) => {
      for (let i = 0; i < this.q(n); i++) {
        const a = rnd() * TAU, s = rr(sp * 0.4, sp) * V;
        this.part({ spark: col, x, y, h: TILE * 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.5, 2) * V, g: G * 0.3, dr: 0.004, t0: now, life: rr(life * 0.5, life) });
      }
    };
    if (ev.ab === 'shed') {
      // Shed Thorns (M7): a bark ring bursting outwards and thorn chips flying flat to the ring's edge
      this.addFx({ k: 'shock', x, y, h: TILE * 0.1, r0: 0.6, r1: R * 1.05, t0: now, dur: 300, col: C.bark, a: 0.8, normal: true });
      for (let i = 0; i < this.q(14); i++) {
        const a = (i / 14) * TAU + rr(-0.15, 0.15), s = R * rr(2.6, 3.4) * V;
        this.part({ img: chunk('chitin', i), x, y, h: TILE * 0.25, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.2, 0.8) * V, g: G * 0.4, floor: true, t0: now, life: 340, s0: 0.12, rot: a, vr: 0, cur: 3 });
      }
      return;
    }
    if (ev.ab === 'flare') {
      // Flare (M7): a blinding white-gold burst from the Gloriole's core and a ring of light rolling out over the area
      // (M7 review: it read as a fleeting flash) the burst and the ring last longer, and a second ring holds at the
      // edge of the reach, so the area that was hit stays readable for about a second
      this.addFx({ k: 'flash', img: flare(C.gold), x, y, h: AIR_H, size: R * 0.9, t0: now, dur: 380, a: 1, rot: rnd() * TAU, top: true });
      this.addFx({ k: 'shock', x, y, h: TILE * 0.1, r0: 0.5, r1: R * 1.05, t0: now, dur: 620, col: C.sun, a: 0.75, normal: true });
      this.addFx({ k: 'shock', x, y, h: TILE * 0.1, r0: R * 0.95, r1: R * 1.05, t0: now + 300, dur: 900, col: C.gold, a: 0.45, normal: true });
      this.addFx({ k: 'flash', img: glow(C.sun, true), x, y, h: 0, size: R * 1.6, t0: now + 60, dur: 560, a: 0.45 });
      sparks(8, C.gold, 3.2, 420);
      return;
    }
    if (ev.ab === 'brace') {
      this.addFx({ k: 'shock', x, y, h: 0, r0: R * 1.1, r1: R * 0.6, t0: now, dur: 260, col: C.steel, a: 0.75, implode: true });
      this.addFx({ k: 'flash', img: glow(C.steel), x, y, h: TILE * 0.1, size: R * 1.4, t0: now, dur: 300, a: 0.45, normal: true });
      sparks(5, C.spark, 2.5, 320);
    } else if (ev.ab === 'rotsap') {
      const dist = Math.hypot(x - ev.x, y - ev.y) / TILE;
      this.addFx({ sx: ev.x, sy: ev.y, sh: TILE * 0.2, tx: x, ty: y, th: 0, ang: Math.atan2(y - ev.y, x - ev.x), k: 'lob', t0: now - 120, dur: 120 + dist * 25, arc: 0.4 + dist * 0.1, big: true });
      this.later(now, () => {
        this.addFx({ k: 'flash', img: glow(C.sap, true), x, y, h: 0, size: R * 1.6, t0: now, dur: 220, a: 0.6 });
        this.addFx({ k: 'shock', x, y, h: 0, r0: R * 0.2, r1: R * 1.1, t0: now, dur: 360, col: C.sap, a: 0.5 });
        for (let i = 0; i < this.q(10); i++) {
          const a = rnd() * TAU, s = rr(0.8, 2.6) * V;
          this.part({ img: drop('acid'), x, y, h: TILE * 0.1, vx: Math.cos(a) * s * R, vy: Math.sin(a) * s * 0.8 * R, vh: rr(0.8, 2.2) * V, g: G * 0.8, floor: true, t0: now, life: rr(350, 600), s0: rr(0.1, 0.16), cur: 3 });
        }
        this.addDecal('acid', x, y, R * 1.2, now, 9000, 0.6);
      });
    } else if (ev.ab === 'shatter') {
      this.addFx({ k: 'shock', x, y, h: TILE * 0.1, r0: R * 1.2, r1: R * 0.1, t0: now, dur: 180, col: C.gold, a: 0.85, implode: true });
      this.later(now + 160, () => {
        this.addFx({ k: 'flash', img: flare(C.gold), x, y, h: TILE * 0.15, size: R * 1.1, t0: now + 160, dur: 200, a: 1, rot: rnd() * TAU });
        this.addFx({ k: 'shock', x, y, h: TILE * 0.1, r0: R * 0.3, r1: R * 1.25, t0: now + 160, dur: 300, col: C.gold, a: 0.6, normal: true });
        for (let i = 0; i < this.q(7); i++) {
          const a = rnd() * TAU, s = rr(1.2, 3.5) * V;
          this.part({ img: chunk('crystal', i), x, y, h: TILE * 0.15, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(1, 2.4) * V, g: G, floor: true, t0: now + 160, life: 420, s0: 0.1, rot: rnd() * TAU, vr: rr(-0.02, 0.02), cur: 3 });
        }
      });
    }
  }

  /** an automatic ability: Weld a short orange torch line and sparks on the machine, Refrain a teal ripple on the
   *  re-tuned shield */
  heal(ev, now) {
    const te = this.entity(ev.tid);
    const top = !!(te && TYPES[te.t].air);
    const th = top ? AIR_H : TILE * 0.15;
    const base = { sx: ev.x, sy: ev.y, sh: TILE * 0.2, tx: ev.tx, ty: ev.ty, th, tid: ev.tid, ox: 0, oy: 0, ang: Math.atan2(ev.ty - ev.y, ev.tx - ev.x), top };
    if (ev.ab === 'weld') {
      this.addFx({ ...base, k: 'beam', t0: now, dur: 260, w: 0.35, seed: rnd() * 1e6 | 0, col: C.weld });
      for (let i = 0; i < this.q(5); i++) {
        const a = rnd() * TAU, s = rr(0.8, 2.5) * V;
        this.part({ spark: C.weld, x: ev.tx, y: ev.ty, h: th, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.5, 2) * V, g: G * 0.5, dr: 0.004, t0: now + i * 40, life: rr(160, 320), top });
      }
    } else {
      if (te) this.addFx({ k: 'shield', tid: ev.tid, x: te.x, y: te.y, ang: base.ang + Math.PI, t0: now, dur: 420, top, strong: true });
      this.addFx({ k: 'flash', img: glow(C.teal), x: ev.tx, y: ev.ty, h: th, size: 0.7, t0: now, dur: 260, a: 0.55, top });
    }
  }

  /** Covering Light diverts a share of a hit (M7): a facet-blue thread from the Gloriole (air) down to the unit and a
   *  shield glint on the unit; at most one per unit every 250 ms */
  coverFx(ev, now) {
    const last = (this.covLast ||= new Map());
    if (now - (last.get(ev.id) || -1e9) < 250) return;
    last.set(ev.id, now);
    if (last.size > 200) last.clear();
    const te = this.entity(ev.id), top = !!(te && TYPES[te.t].air);
    this.addFx({ sx: ev.tx, sy: ev.ty, sh: AIR_H, tx: ev.x, ty: ev.y, th: top ? AIR_H : TILE * 0.2, tid: ev.id, ox: 0, oy: 0, ang: Math.atan2(ev.y - ev.ty, ev.x - ev.tx), top: true,
      k: 'beam', t0: now, dur: 200, w: 0.3, seed: rnd() * 1e6 | 0, col: C.facet });
    if (te) this.addFx({ k: 'shield', tid: ev.id, x: te.x, y: te.y, ang: Math.atan2(ev.ty - ev.y, ev.tx - ev.x), t0: now, dur: 260, top });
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
      case 'flak': {
        // an air burst: a hot flash, a dark smoke puff where the shell went off, and a few fragments
        this.addFx({ k: 'flash', img: glow(C.fireLight, true), x, y, h, size: 0.75, t0: now, dur: 110, a: 0.8, top: true });
        for (let i = 0; i < this.q(2); i++)
          this.part({ img: puff('grey', i), x: x + rr(-0.15, 0.15) * TILE, y: y + rr(-0.15, 0.15) * TILE, h, vx: rr(-0.2, 0.2) * V, vh: 0.2 * V, dr: 0.004, t0: now, life: rr(500, 750), s0: 0.3, s1: 0.8, a: 0.55, cur: 1, top: true });
        sparks(3, C.spark, 4, 260);
        break;
      }
      case 'burr':
        // the burr hooks in: a puff of seed dust and a couple of husk bits
        this.addFx({ k: 'flash', img: glow(C.burr), x, y, h, size: 0.45, t0: now, dur: 140, a: 0.55, top, normal: true });
        sparks(2, C.burr, 2.5, 240);
        break;
      default:
    }
  }

  /** the Carillon's Ring (M5): the bells flash and one pale gold ring sweeps out to the nova radius (a cached ring
   *  sprite, as every shock), a fainter one behind it marking the full-damage half */
  chime(ev, se, now) {
    const x = ev.x, y = ev.y;
    const body = se ? TYPES[se.t].radius / TILE : 0.55;
    const R = (ev.nova || 3 * TILE) / TILE + body;
    this.addFx({ k: 'flash', img: glow(C.bell, true), x, y, h: TILE * 0.3, size: 1.1, t0: now, dur: 160, a: 0.7 });
    this.addFx({ k: 'shock', x, y, h: 0, r0: body, r1: R, t0: now, dur: 360, col: C.bell, a: 0.75 });
    this.addFx({ k: 'shock', x, y, h: 0, r0: body, r1: R * 0.6, t0: now + 60, dur: 300, col: C.bell, a: 0.35, normal: true });
  }

  /** a form switch (M5): starting, a small steel ring; done, the anchors bite (dust) or come up (a puff) */
  modeFx(ev, now) {
    const T = TYPES[ev.t];
    const R = T ? (T.radius / TILE) * 1.6 : 0.9;
    if (!ev.done) {
      this.addFx({ k: 'shock', x: ev.x, y: ev.y, h: 0, r0: R * 1.2, r1: R * 0.7, t0: now, dur: 300, col: C.steel, a: 0.6, implode: true });
      return;
    }
    const n = T && T.trainable === false ? 4 : 2;
    for (let i = 0; i < this.q(n); i++) {
      const a = (i / n) * TAU + 0.8;
      this.part({ img: puff('dust', i), x: ev.x + Math.cos(a) * R * TILE * 0.7, y: ev.y + Math.sin(a) * R * TILE * 0.5, vx: Math.cos(a) * 0.3 * V, vy: Math.sin(a) * 0.2 * V, vh: 0.3 * V, dr: 0.003, t0: now, life: rr(500, 800), s0: 0.25, s1: 0.6, a: 0.45, cur: 1 });
    }
    this.addFx({ k: 'shock', x: ev.x, y: ev.y, h: 0, r0: R * 0.5, r1: R * 1.2, t0: now, dur: 260, col: C.steel, a: 0.45, normal: true });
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

  // ------------------------------------------------------------------ Rift Pulse (docs/DESIGN.md 2.2.2)
  /** a Rift Pulse leaves the main base: a flash on the hub and three pale rings racing outward (sprites only) */
  pulseRing(ev, now) {
    const { x, y } = ev;
    this.addFx({ k: 'flash', img: glow(C.pearl, true), x, y, h: TILE * 0.6, size: 3.2, t0: now, dur: 450, a: 0.75 });
    for (let i = 0; i < 3; i++)
      this.addFx({ k: 'shock', x, y, h: 0, r0: 1.2, r1: 9 + i * 4, t0: now + i * 260, dur: 1500 + i * 300, col: C.pearl, a: 0.85 - i * 0.2, top: true });
  }

  // ------------------------------------------------------------------ salvage (Dismantle, Reabsorb, Recall)
  /** a salvage starts (two rings in the faction's light) or stops (one ring, team colour) */
  salvageRing(ev, now) {
    const T = TYPES[ev.t];
    if (!T || !T.size) return;
    const pl = this.game && this.game.players[ev.owner];
    const rx = T.size[0] * 0.62, ry = T.size[1] * 0.55;
    const col = ev.on ? SALV_COL[T.faction] : pl ? hexRgb(pl.color) : '200,255,220';
    this.addFx({ k: 'spawn', x: ev.x, y: ev.y, rx, ry, col, t0: now, dur: ev.on ? 600 : 420, rings: ev.on ? 2 : 1, top: true, a: ev.on ? 0.9 : 0.6 });
  }

  /** the structure is gone: Forge crews take it apart (dust, falling plates, no fire); Thornkin flesh sinks back into
   *  the ground (a wet slump, sap, vapour); Lumen crystal is called home (implosion, a column of light, rising motes) */
  salvaged(ev, now) {
    const T = TYPES[ev.t];
    if (!T || !T.size) return;
    const [w, hgt] = T.size;
    const R = (w + hgt) / 4;
    const { x, y } = ev;
    if (T.faction === 'thorn') {
      for (let i = 0; i < this.q(3 + R * 3); i++) {
        const a = rnd() * TAU, s = rr(0.2, 0.6) * R * V;
        this.part({ img: puff('bile', i), x: x + Math.cos(a) * R * 0.3 * TILE, y: y + Math.sin(a) * R * 0.24 * TILE, h: R * 0.25 * TILE, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7, vh: -0.25 * V, dr: 0.004, t0: now + rr(0, 120), life: rr(600, 900), s0: R * 0.9, s1: R * 1.5, a: 0.85, cur: 2 });
      }
      for (let i = 0; i < this.q(2 + R * 2); i++)
        this.part({ img: puff('vapour', i), x: x + rr(-0.4, 0.4) * w * TILE, y: y + rr(-0.3, 0.3) * hgt * TILE, vx: rr(0, 0.25) * V, vh: rr(0.25, 0.5) * V, t0: now + rr(100, 400), life: rr(1000, 1500), s0: R * 0.5, s1: R * 1.3, a: 0.35, cur: 1 });
      for (let i = 0; i < this.q(2 + R * 2); i++)
        this.part({ img: glow(C.amber, true), x: x + rr(-0.4, 0.4) * w * TILE, y: y + rr(-0.3, 0.3) * hgt * TILE, h: TILE * 0.1, vh: rr(0.4, 0.9) * V, t0: now + rr(0, 300), life: rr(700, 1200), s0: 0.24, s1: 0.1, a: 0.8, cur: 0, add: true });
      this.addFx({ k: 'shock', x, y, h: 0, r0: R * 1.4, r1: R * 0.5, t0: now, dur: 380, col: C.acid, a: 0.35, implode: true });
      this.addDecal('ichor', x, y, R * 1.3, now, 14000, 0.55);
      return;
    }
    if (T.faction === 'lumen') {
      this.addFx({ k: 'shock', x, y, h: TILE * 0.3, r0: R * 1.6, r1: R * 0.2, t0: now, dur: 260, col: C.teal, a: 0.7, implode: true });
      this.addFx({ k: 'flash', img: glow(C.cyan, true), x, y, h: TILE * 0.3, size: R * 1.6, t0: now, dur: 300, a: 0.8, swell: true });
      this.addFx({ k: 'pillar', x, y, size: R * 0.9, t0: now + 180, dur: 900, col: C.teal });
      for (let i = 0; i < this.q(5 + R * 4); i++) {
        const a = rnd() * TAU;
        this.part({ img: flare(i % 3 ? C.teal : C.pearl), x: x + Math.cos(a) * rr(0.1, 0.45) * w * TILE, y: y + Math.sin(a) * rr(0.1, 0.4) * hgt * TILE, h: TILE * 0.2, vh: rr(1.5, 3.2) * V, dr: 0.0008, t0: now + rr(120, 420), life: rr(700, 1100), s0: 0.36, s1: 0.1, a: 1, cur: 0, add: true, rot: rnd() * TAU });
      }
      return;
    }
    // Forge: the crew lowers it in sections; dust rolls out, a few plates and bolts drop, the team ring closes
    for (let i = 0; i < this.q(4 + R * 3); i++) {
      const a = (i / (4 + R * 3)) * TAU + rnd() * 0.4, s = rr(0.6, 1.2) * R * V;
      this.part({ img: puff('dust', i), x: x + Math.cos(a) * R * 0.35 * TILE, y: y + Math.sin(a) * R * 0.28 * TILE, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7, vh: 0.2 * V, dr: 0.003, t0: now + rr(0, 160), life: rr(800, 1200), s0: R * 0.55, s1: R * 1.25, a: 0.7, cur: 1 });
    }
    for (let i = 0; i < this.q(3 + R * 2); i++) {
      const a = rnd() * TAU, s = rr(0.3, 0.9) * V;
      this.part({ img: chunk('metal', i), x: x + rr(-0.3, 0.3) * w * TILE, y: y + rr(-0.3, 0.3) * hgt * TILE, h: TILE * rr(0.3, 0.7), vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.8, vh: rr(0.5, 1.5) * V, g: G, floor: true, t0: now + rr(0, 200), life: rr(700, 1000), s0: rr(0.18, 0.28), rot: rnd() * TAU, vr: rr(-0.02, 0.02), cur: 3 });
    }
    const pl = this.game && this.game.players[ev.owner];
    this.addFx({ k: 'spawn', x, y, rx: w * 0.62, ry: hgt * 0.55, col: pl ? hexRgb(pl.color) : C.flash, t0: now, dur: 700, rings: 2, top: true, a: 0.8 });
  }

  /** while the countdown runs: welding sparks at the seams (Forge), sap seeping and the flesh pulsing (Thornkin),
   *  motes of light lifting off the crystal (Lumen). Drawn from the clock, no state; a few sprites per structure. */
  salvaging(ctx, e, T, x, y, z, now, aq) {
    const [w, hgt] = T.size;
    const left = e.salv / SALVAGE_TIME; // 1 at the start, 0 at the end
    const go = 1 - left;
    const sd = e.id * 7919;
    if (T.faction === 'thorn') {
      // sap wells up round the rim, then the living tissue draws it (and itself) back into the ground
      ctx.globalCompositeOperation = 'source-over';
      const n = this.q(3 + w);
      for (let i = 0; i < n; i++) {
        const P = 1100 + 300 * hh(sd, i, 5);
        const tt = now / P + hh(sd, i, 6), ph = tt - Math.floor(tt), c = Math.floor(tt);
        const a = hh(c, i, sd) * TAU;
        const px = x + Math.cos(a) * w * z * 0.42, py = y + Math.sin(a) * hgt * z * 0.34 + z * 0.1;
        const s = z * (0.45 + 0.35 * ph) * (0.8 + 0.3 * go);
        ctx.globalAlpha = 0.8 * Math.sin(ph * Math.PI);
        ctx.drawImage(puff('bile', (c + i) & 3), px - s / 2, py - s * 0.35, s, s * 0.7);
      }
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 0.5 + 0.5 * Math.sin(now / (200 - 100 * go));
      ctx.globalAlpha = (0.3 + 0.35 * go) * pulse;
      const gs = Math.max(w, hgt) * z * 1.25;
      ctx.drawImage(glow(C.amber), x - gs / 2, y - gs * 0.4, gs, gs * 0.8);
      const nm = this.q(5 + w * 2);
      for (let i = 0; i < nm; i++) {
        const P = 900 + 400 * hh(sd, i, 11);
        const tt = now / P + hh(sd, i, 12), ph = tt - Math.floor(tt), c = Math.floor(tt);
        const a = hh(c, i, sd + 5) * TAU, r = 1 - ph * ph; // drawn in towards the heart
        const px = x + Math.cos(a) * w * z * 0.55 * r, py = y + Math.sin(a) * hgt * z * 0.45 * r;
        ctx.globalAlpha = Math.min(1, ph * 4) * (1 - ph) * 0.9;
        const ms = z * 0.2;
        ctx.drawImage(glow(C.amber, true), px - ms / 2, py - ms / 2, ms, ms);
      }
      return;
    }
    if (T.faction === 'lumen') {
      ctx.globalCompositeOperation = 'lighter';
      const n = this.q(4 + w * 2);
      for (let i = 0; i < n; i++) {
        const P = 900 + 500 * hh(sd, i, 7);
        const tt = now / P + hh(sd, i, 8), ph = tt - Math.floor(tt), c = Math.floor(tt);
        const px = x + (hh(c, i, sd + 2) - 0.5) * w * z * 0.75;
        const py = y + (hh(c, i, sd + 3) - 0.5) * hgt * z * 0.5 - ph * z * (1.2 + go);
        const s = z * 0.32 * (1 - ph * 0.6);
        ctx.globalAlpha = Math.min(1, ph * 5) * (1 - ph) * (0.6 + 0.4 * go);
        ctx.drawImage(glow(i % 3 ? C.teal : C.pearl, true), px - s / 2, py - s / 2, s, s);
      }
      ctx.globalAlpha = 0.25 * go * aq;
      const gw = w * z * 0.9, gh = z * (1.5 + hgt);
      ctx.drawImage(glow(C.teal), x - gw / 2, y - gh * 0.8, gw, gh);
      return;
    }
    // Forge: two or three torches on the seams, each a flickering white-hot point that throws short sparks
    ctx.globalCompositeOperation = 'lighter';
    const nt = w >= 3 ? 3 : 2;
    for (let i = 0; i < nt; i++) {
      const slot = Math.floor(now / 1400 + hh(sd, i, 9)); // a torch moves to another seam every 1.4 s
      const px = x + (hh(slot, i, sd) - 0.5) * w * z * 0.7, py = y + (hh(slot, i, sd + 4) - 0.5) * hgt * z * 0.5 - z * 0.1;
      const fl = vn(now * 0.04, sd + i * 13);
      if (fl < 0.25) continue;
      ctx.globalAlpha = 0.5 + 0.5 * fl;
      const s = z * (0.35 + 0.35 * fl);
      ctx.drawImage(glow(C.spark, true), px - s / 2, py - s / 2, s, s);
      for (let k = 0; k < 3; k++) {
        const tt = now / 380 + hh(sd, i, k + 20), ph = tt - Math.floor(tt), c = Math.floor(tt);
        const a = hh(c, k, sd + i) * TAU;
        const d = ph * z * 0.45;
        const sx = px + Math.cos(a) * d, sy = py + Math.sin(a) * d * 0.6 + ph * ph * z * 0.35;
        ctx.globalAlpha = (1 - ph) * fl;
        const ss = z * 0.1;
        ctx.drawImage(glow(C.spark, true), sx - ss / 2, sy - ss / 2, ss, ss);
      }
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
      if (d.burn && age < 7000) {
        // the rubble keeps burning for a few seconds, dying down
        const A = Math.min(1, age / 300, (7000 - age) / 2500), aq = this.ambientQ(z) * 0.6;
        for (let i = 0; i < d.burn; i++) {
          const fx = x + (hh(i, d.t0 | 0, 1) - 0.5) * s * 0.6, fy = y + (hh(i, d.t0 | 0, 2) - 0.5) * s * 0.45;
          // one smoke column for the wreck; the other spots just burn
          if (i) this.flames(ctx, fx, fy, z * 0.5, now, 0.3 + 0.5 * A, (hh(i, d.t0 | 0, 3) * 1e4) | 0, aq, A);
          else this.burn(ctx, fx, fy, z, now, 1, 0.3 + 0.5 * A, hh(i, d.t0 | 0, 3), 0.5, aq, A);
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
    // the glow trail tapers: thin and faint at the tail, wide and strong at the head
    ctx.strokeStyle = f.slug ? 'rgb(235,110,30)' : 'rgb(230,140,40)';
    for (let i = 0; i < 3; i++) {
      const u0 = i / 3, u1 = (i + 1) / 3;
      ctx.globalAlpha = (f.slug ? 0.2 : 0.14) * (i + 1);
      ctx.lineWidth = lw * (1.2 + 0.6 * i);
      ctx.lineCap = i === 2 ? 'round' : 'butt';
      ctx.beginPath(); ctx.moveTo(tx + (hx - tx) * u0, ty + (hy - ty) * u0); ctx.lineTo(tx + (hx - tx) * u1, ty + (hy - ty) * u1); ctx.stroke();
    }
    ctx.lineCap = 'round';
    ctx.globalAlpha = 1;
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
    if (f.burr) {
      // a tumbling seed burr (M5)
      ctx.globalAlpha = 1;
      const s = Math.max(4, z * 0.22), a = t * 9;
      const c = Math.cos(a) * s / 16, sn = Math.sin(a) * s / 16;
      ctx.setTransform(c, sn, -sn, c, x, y);
      ctx.drawImage(burr(), -8, -8);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else if (f.pod) {
      // the Sower's seed pod (M6): a tumbling rust husk with pale knobs
      ctx.globalAlpha = 1;
      const s = Math.max(3, z * 0.13);
      ctx.fillStyle = '#2a1a0e';
      ctx.beginPath(); ctx.arc(x, y, s + 1, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgb(${C.seed})`;
      ctx.beginPath(); ctx.arc(x, y, s, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e2c38a';
      const a = t * 8;
      for (let i = 0; i < 3; i++) { const b = a + (i * TAU) / 3; ctx.fillRect(x + Math.cos(b) * s * 0.5 - 1, y + Math.sin(b) * s * 0.5 - 1, 2, 2); }
    } else if (f.shell) {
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
    // f.col: a beam in another light (Weld's orange torch line); the default is the Lumen violet and teal
    ctx.globalAlpha = 0.35 * I;
    bandLine(ctx, band(f.col || C.violet), x0, y0, ex, ey, Math.max(8, z * 0.45 * w));
    ctx.globalAlpha = 0.95 * I;
    bandLine(ctx, band(f.col || '24,200,184'), x0, y0, ex, ey, Math.max(4, z * 0.2 * w));
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = f.col ? `rgba(255,236,200,${0.85 * I})` : `rgba(200,255,250,${0.85 * I})`;
    ctx.lineWidth = Math.max(1, z * 0.03 * w);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.lineCap = 'butt';
    const s = z * (0.35 + 0.3 * f.w) * (0.6 + 0.4 * I);
    ctx.globalAlpha = I;
    ctx.drawImage(glow(f.col || C.teal, true), x0 - s / 2, y0 - s / 2, s, s);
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
    const r = z * (0.62 - 0.36 * e) * (f.s || 1);
    const al = t < 0.7 ? 1 : (1 - t) / 0.3;
    const col = f.col;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 * (1 - t);
    const gs = z * 0.9 * (1 - t * 0.5) * (f.s || 1);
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
  /** budget for ambient effects: thins out under load (perfQ) and when zoomed far out */
  ambientQ(z) { return Math.max(0.35, this.perfQ ?? 1) * Math.min(1, Math.max(0.45, z / 32)); }

  /** list: visible ground entities as [e, worldX, worldY]: smoke/fire/ooze/sparks on damaged structures */
  drawAmbient(ctx, list, S, Sy, z, now) {
    const aq = this.ambientQ(z);
    for (const [e, wx, wy] of list) {
      const T = TYPES[e.t];
      if (T.kind === 'resource' || e.owner < 0) continue;
      const f = e.hp / T.hp;
      if (T.kind === 'building') {
        if (e.done && f < SMOKE_HP) this.damaged(ctx, e, T, S(wx), Sy(wy), z, now, f, aq);
        if (e.salv) { this.salvaging(ctx, e, T, S(wx), Sy(wy), z, now, aq); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
      } else if (f < 0.35 && T.tags.includes('mech')) this.crippled(ctx, e, S(wx), Sy(wy), z, now, f, aq);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /** a crippled vehicle trails dark smoke; nearly dead, it burns */
  crippled(ctx, e, x, y, z, now, f, aq) {
    const sd = (e.id * 7919) & 0xffff;
    this.smokeColumn(ctx, x, y - z * 0.15, z * 0.42, now, 'soot', 0.65, 0.9, 4, 1200, sd, 1, colL(aq));
    if (f < 0.15) this.flames(ctx, x, y - z * 0.05, z * 0.36, now, 0.45, sd, aq * 0.4, 1);
  }

  /**
   * Damaged structure. Below SMOKE_HP a thin smoke (steam, haze) rises from one spot; below FIRE_HP it burns
   * (oozes, crackles), from two spots on big structures, harder the lower its health.
   */
  damaged(ctx, e, T, x, y, z, now, f, aq) {
    const [w, hgt] = T.size;
    const sm = Math.min(1, (SMOKE_HP - f) / (SMOKE_HP - FIRE_HP));
    const fi = f < FIRE_HP ? Math.min(1, 0.35 + (0.65 * (FIRE_HP - f)) / (FIRE_HP - 0.08)) : 0;
    const big = w >= 3;
    const np = fi && big ? 2 : 1;
    const sc = Math.min(1.35, 0.7 + w * 0.14);
    if (T.faction === 'lumen') this.shell(ctx, e, T, x, y, z, now, sm, fi);
    for (let i = 0; i < np; i++) {
      const px = x + (hh(e.id, i, 1) - 0.5) * w * z * 0.55;
      const py = y + (hh(e.id, i, 2) - 0.5) * hgt * z * 0.42 - z * 0.12;
      const seed = hh(e.id, i, 3);
      const pf = fi * (i ? 0.8 : 1);
      const s = sc * (i ? 0.85 : 1);
      // the second spot gets a lighter smoke budget
      const q = i ? aq * 0.5 : aq;
      if (T.faction === 'thorn') this.ooze(ctx, px, py, z, now, sm, pf, seed, s, q);
      else if (T.faction === 'lumen') this.flicker(ctx, px, py, z, now, sm, pf, seed, s, q);
      else this.burn(ctx, px, py, z, now, sm, pf, seed, s, q);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /**
   * Rising, widening puffs that drift with the wind: a smoke column from (x, y), U px per unit, n puffs per period
   * P ms; A scales the alpha. The smoke thins out (and so looks lighter) as it rises. Under load (L < 1) the column
   * gets shorter rather than sparser: puffs fade out after L of their rise, and the big old ones are skipped. A slow
   * column (long P for few puffs: light damage, steam) gets more, softer puffs (wisp()), so it reads as one trail.
   */
  smokeColumn(ctx, x, y, U, now, tone, a, tall, n, P, sd, A, L = 1) {
    ctx.globalCompositeOperation = 'source-over';
    const off = (sd % 997) / 997;
    // a thin, slow column (a few puffs over a long period) showed them one by one: draw one soft wisp per ~340 ms
    const ne = Math.round(P / 340), thin = ne >= n * 1.5;
    if (thin) { a *= Math.pow(n / ne, 0.35); n = ne; }
    const sprite = thin ? wisp : plume;
    for (let j = 0; j < n; j++) {
      const tt = now / P + j / n + off;
      const c = Math.floor(tt), ph = tt - c;
      if (ph >= L) continue;
      const r1 = hh(c, j, sd + 31), r2 = hh(c, j, sd + 32);
      const rise = (0.35 * ph + 0.65 * ph * ph) * U * 2.5 * tall; // slow at the base, so the column starts dense
      const drift = (0.3 * ph + 0.7 * ph * ph) * U * 1.8 * tall;
      const px = x + (r1 - 0.5) * U * 0.22 + drift * WIND_X + Math.sin(ph * 4 + r2 * 6) * U * 0.06;
      const py = y - rise + drift * WIND_Y;
      const s = U * (0.55 + 1.15 * ph) * (0.8 + 0.4 * r2) * (0.75 + 0.25 * tall) * (thin ? 1.4 : 1);
      const al = A * a * Math.min(1, ph * 6) * Math.pow(1 - ph / L, 0.75);
      if (al < 0.04) continue;
      ctx.globalAlpha = al;
      ctx.drawImage(sprite(tone, (c + j) & 3), px - s / 2, py - s / 2, s, s);
    }
  }

  /** Forge: a burning wound. Light damage smokes; heavy damage burns with a thick black column, embers and light. */
  burn(ctx, x, y, z, now, sm, fi, seed, sc, aq, A = 1) {
    const U = z * sc, sd = (seed * 1e4) | 0;
    if (!fi) {
      this.smokeColumn(ctx, x, y - U * 0.1, U * 0.85, now, 'soot', 0.4 + 0.3 * sm, 0.85, 5 + Math.round(2 * sm), 3600, sd, A, colL(aq));
      return;
    }
    this.smokeColumn(ctx, x, y - U * (0.22 + 0.3 * fi), U * 1.1, now, 'soot', 0.95, 1 + 0.4 * fi, 9 + Math.round(4 * fi), 3400 - 600 * fi, sd, A, colL(aq));
    this.flames(ctx, x, y, U, now, fi, sd, aq, A);
  }

  /**
   * A fire at (x, y) (its base), U px per unit, fi 0..1 how hard it burns: warm light on what's beneath, dark red
   * licks that break off and turn to soot, flickering flame tongues leaning with the wind, hot additive licks,
   * a white-yellow heart and embers. All motion is a function of `now`.
   */
  flames(ctx, x, y, U, now, fi, sd, aq, A = 1) {
    const fl = vn(now * 0.011, sd) * 0.6 + vn(now * 0.027, sd + 7) * 0.4;
    ctx.globalCompositeOperation = 'lighter';
    let s = U * (1.3 + 0.7 * fi) * (0.9 + 0.2 * fl);
    ctx.globalAlpha = A * (0.16 + 0.2 * fl) * (0.55 + 0.45 * fi);
    ctx.drawImage(glow(C.fireLight), x - s / 2, y - s * 0.34, s, s * 0.62);
    // rising licks: each is born hot at the base, rises, shrinks and cools to dark red, then soot
    const m = Math.max(3, Math.round((4 + 5 * fi) * (0.4 + 0.6 * aq)));
    const lick = (j, wantDark) => {
      const P = 460 + 300 * hh(j, sd, 9);
      const tt = now / P + hh(j, sd, 10), c = Math.floor(tt), ph = tt - c;
      const st = ph < 0.38 ? 0 : ph < 0.7 ? 1 : 2;
      if ((st === 2) !== wantDark) return;
      const r1 = hh(c, j, sd + 3), r2 = hh(c, j, sd + 4);
      const rise = ph * U * (0.45 + 0.45 * fi) * (0.75 + 0.5 * r2);
      const px = x + (r1 - 0.5) * U * 0.42 * (1 - ph * 0.4) + WIND_X * ph * ph * U * 0.4 + Math.sin(ph * 6 + r2 * 6) * U * 0.035;
      const py = y - U * 0.06 - rise;
      const q = U * (0.26 + 0.16 * fi) * (1 - ph * 0.75) * (ph < 0.1 ? 0.5 + ph * 5 : 1);
      ctx.globalAlpha = A * (st === 2 ? (0.7 * (1 - ph)) / 0.3 : st === 1 ? 0.65 - (ph - 0.38) : 0.55);
      const qw = st ? q * 0.6 : q * 0.46; // hot licks are slimmer: stacked over the flame they made a bright core
      ctx.drawImage(flameBit(st), px - qw / 2, py - q * 0.7, qw, q);
    };
    ctx.globalCompositeOperation = 'source-over';
    for (let j = 0; j < m; j++) lick(j, true);
    // flame clumps: each flickers in height and sways, and morphs by cross-fading between sprite variants that
    // change every ~110 ms
    const K = 1 + Math.round(1.6 * fi);
    for (let k = 0; k < K; k++) {
      const u = K > 1 ? k / (K - 1) - 0.5 : 0;
      const n1 = vn(now * 0.013 + k * 7.3, sd + k), n2 = vn(now * 0.019 + k * 3.1, sd + k + 50);
      const mid = 1 - Math.abs(u);
      const fh = U * (0.55 + 0.5 * fi) * (0.7 + 0.45 * n1) * (0.62 + 0.38 * mid);
      const fw = U * (0.5 + 0.3 * fi) * (0.88 + 0.24 * n2) * (0.75 + 0.25 * mid);
      // sway: the clump slides a little sideways (the sprites already lean downwind)
      const bx = x + u * U * 0.3 + (n2 - 0.5) * U * 0.07 - fw / 2, by = y + Math.abs(u) * U * 0.05 - fh * (52 / 44);
      const ft = now / (95 + k * 17) + k * 0.37, fv = Math.floor(ft), fm = ft - fv, dh = fh * (64 / 44);
      ctx.globalAlpha = A * 0.95 * (1 - fm);
      ctx.drawImage(flameTongue(fv + sd + k), bx, by, fw, dh);
      ctx.globalAlpha = A * 0.95 * fm;
      ctx.drawImage(flameTongue(fv + 1 + sd + k), bx, by, fw, dh);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let j = 0; j < m; j++) lick(j, false);
    // the hot base: a low, wide band of light where the flames rise (a round heart read as a bright blob up close)
    s = U * (0.42 + 0.25 * fi) * (0.85 + 0.3 * fl);
    ctx.globalAlpha = A * (0.12 + 0.14 * fl);
    ctx.drawImage(glow('255,170,60', true), x - s / 2, y - s * 0.3, s, s * 0.36);
    // embers: carried up and downwind, twinkling
    const ne = Math.round((2 + 5 * fi) * aq);
    const er = Math.max(2, U * 0.075);
    for (let j = 0; j < ne; j++) {
      const P = 1300 + 900 * hh(j, sd, 21);
      const tt = now / P + hh(j, sd, 22), c = Math.floor(tt), ph = tt - c;
      const r1 = hh(c, j, sd + 23), r2 = hh(c, j, sd + 24);
      const px = x + (r1 - 0.5) * U * 0.5 + WIND_X * ph * U * (0.7 + r2) + Math.sin(ph * 10 + r2 * 9) * U * 0.08;
      const py = y - U * 0.2 - ph * U * (1.2 + r2 * 0.9);
      const tw = 0.55 + 0.45 * Math.sin(now * 0.04 + j * 2.7 + r2 * 6);
      s = er * (1 - ph * 0.5);
      ctx.globalAlpha = A * (1 - ph) * tw;
      ctx.drawImage(glow('255,168,64', true), px - s / 2, py - s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Thornkin: a wet amber wound that throbs, bubbles, drips ichor down the hide and steams; spurts when bad */
  ooze(ctx, x, y, z, now, sm, fi, seed, sc, aq) {
    const U = z * sc, sd = (seed * 1e4) | 0;
    const hv = fi > 0;
    // steam (light damage) or sour yellow-green vapour (heavy) rising from the wound, behind everything
    this.smokeColumn(ctx, x, y - U * 0.15, U * (hv ? 0.8 : 0.65), now, hv ? 'miasma' : 'steam', hv ? 0.55 + 0.25 * fi : 0.35 + 0.2 * sm, hv ? 1 : 0.7, hv ? 6 + Math.round(2 * fi) : 4, hv ? 2600 : 3200, sd, 1, colL(aq));
    // heartbeat: two quick throbs, then rest
    const bt = ((now + seed * 4000) % 1100) / 1100;
    const pu = Math.exp(-bt * 14) + 0.6 * Math.exp(-Math.abs(bt - 0.2) * 22);
    const W = U * (hv ? 0.85 + 0.3 * fi : 0.55);
    // drips (under the wound): tapering wet runs down the hide; a bead swells at the lip, runs down its streak and
    // joins the bead hanging at its end
    let s;
    const n = hv ? 1 + Math.round(2 * fi * Math.min(1, aq * 1.5)) : 1;
    for (let j = 0; j < n; j++) {
      const dx = x + (hh(j, sd, 13) - 0.5) * W * 0.7, y0 = y + W * 0.12;
      const fall = U * (0.45 + 0.5 * hh(j, sd, 14)) * (hv ? 1 : 0.7);
      const P = 1500 + 700 * hh(j, sd, 11);
      const tt = now / P + hh(j, sd, 12), ph = tt - Math.floor(tt);
      const lw = Math.max(1.2, U * 0.05), wb = (hh(j, sd, 15) - 0.5) * U * 0.12, ye = y0 + fall;
      // a tapering wet run, wide where it leaves the wound, slightly wavering
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#26300c';
      ctx.beginPath();
      ctx.moveTo(dx - lw * 1.6, y0 - lw);
      ctx.quadraticCurveTo(dx - lw * 0.5 + wb, y0 + fall * 0.5, dx - lw * 0.55, ye);
      ctx.lineTo(dx + lw * 0.55, ye);
      ctx.quadraticCurveTo(dx + lw * 0.5 + wb, y0 + fall * 0.5, dx + lw * 1.6, y0 - lw);
      ctx.closePath();
      ctx.fill();
      // the bead hanging at the end of the run swells as each drop arrives
      const sw = ph > 0.75 ? 1 + 0.35 * Math.sin(((ph - 0.75) / 0.25) * Math.PI) : 1;
      s = U * 0.15 * sw;
      ctx.globalAlpha = 1;
      ctx.drawImage(drop('ichor'), dx - s / 2, ye - s * 0.45, s, s * 1.1);
      ctx.globalAlpha = 1;
      if (ph < 0.3) {
        s = U * 0.19 * (0.35 + 0.65 * (ph / 0.3));
        ctx.drawImage(drop('ichor'), dx - s / 2, y0 - s / 2, s, s * (1 + ph));
      } else if (ph < 0.75) {
        const u = (ph - 0.3) / 0.45;
        s = U * 0.19;
        ctx.drawImage(drop('ichor'), dx - s / 2, y0 + u * u * fall - s * 0.7, s, s * 1.4);
      }
    }
    // dark wet wound, then a throbbing amber glow inside it
    ctx.globalAlpha = hv ? 0.95 : 0.75;
    ctx.drawImage(puff('bile', sd & 3), x - W * 0.6, y - W * 0.5, W * 1.2, W);
    ctx.globalAlpha = (hv ? 0.45 : 0.3) + 0.3 * pu;
    s = W * (1.25 + 0.25 * pu);
    ctx.drawImage(glow(C.amber), x - s / 2, y - s * 0.4, s, s * 0.8);
    ctx.globalCompositeOperation = 'lighter';
    s = W * (0.75 + 0.4 * pu);
    ctx.globalAlpha = hv ? 0.5 + 0.5 * pu : 0.15 + 0.35 * pu;
    ctx.drawImage(glow(C.amber, true), x - s / 2, y - s * 0.4, s, s * 0.8);
    ctx.globalCompositeOperation = 'source-over';
    // bubbles swell and pop in the wound
    const nb = hv ? 3 : 1;
    for (let j = 0; j < nb; j++) {
      const P = 900 + 500 * hh(j, sd, 5);
      const tt = now / P + hh(j, sd, 6), c = Math.floor(tt), ph = tt - c;
      const bx = x + (hh(c, j, sd + 7) - 0.5) * W * 0.6, by = y + (hh(c, j, sd + 8) - 0.5) * W * 0.4;
      if (ph < 0.85) {
        s = U * 0.2 * Math.sqrt(ph / 0.85);
        ctx.globalAlpha = 0.95;
        ctx.drawImage(drop('ichor'), bx - s / 2, by - s / 2, s, s);
      } else {
        // pop: a quick amber ring of spray
        const u = (ph - 0.85) / 0.15;
        s = U * (0.14 + 0.2 * u);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.6 * (1 - u);
        ctx.drawImage(ring(C.amber), bx - s / 2, by - s * 0.4, s, s * 0.8);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    if (!hv) return;
    // spurts: every so often the wound squirts a few droplets that arc out and fall
    {
      const P = 1700 + 600 * hh(sd, 3), tt = now / P + hh(sd, 4), c = Math.floor(tt), ph = tt - c;
      if (ph < 0.32) {
        const u = ph / 0.32, nd = 2 + Math.round(3 * fi);
        for (let j = 0; j < nd; j++) {
          const a = hh(c, j, sd + 40) * TAU, sp = U * (0.4 + 0.5 * hh(c, j, sd + 41));
          const hz = U * (0.5 + 0.4 * hh(c, j, sd + 42)) * 4 * u * (1 - u) - u * U * 0.25;
          s = U * 0.13 * (1 - u * 0.3);
          ctx.globalAlpha = 1 - u * 0.4;
          ctx.drawImage(drop('ichor'), x + Math.cos(a) * sp * u - s / 2, y + Math.sin(a) * sp * u * 0.7 - hz - s / 2, s, s);
        }
      }
    }
    // spores: amber motes drifting up and downwind
    ctx.globalCompositeOperation = 'lighter';
    const ns = Math.round((2 + 4 * fi) * aq);
    for (let j = 0; j < ns; j++) {
      const P = 2200 + 1200 * hh(j, sd, 51);
      const tt = now / P + hh(j, sd, 52), c = Math.floor(tt), ph = tt - c;
      const r1 = hh(c, j, sd + 53), r2 = hh(c, j, sd + 54);
      const px = x + (r1 - 0.5) * U * 0.6 + WIND_X * ph * U * 0.6 + Math.sin(ph * 7 + r2 * 9) * U * 0.1;
      const py = y - ph * U * (0.9 + r2 * 0.6);
      s = Math.max(2, U * 0.11);
      ctx.globalAlpha = 0.9 * Math.sin(ph * Math.PI);
      ctx.drawImage(glow(C.amber, true), px - s / 2, py - s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';  ctx.globalAlpha = 1;
  }

  /** Lumen: its failing shield shell flickers in broken arcs around the structure (once per structure) */
  shell(ctx, e, T, x, y, z, now, sm, fi) {
    const b = Math.floor(now / 90), id = e.id;
    const on = hh(b, id, 61) < (fi ? 0.08 + 0.12 * fi : 0.04 + 0.04 * sm);
    if (!on) return;
    ctx.globalAlpha = 1;
    const rx = T.size[0] * 0.6 * z, ry = T.size[1] * 0.52 * z;
    const a0 = hh(b, id, 62) * TAU, segs = 2 + (hh(b, id, 63) * 3 | 0);
    const al = 0.5 + 0.5 * hh(b, id, 64);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(150,235,255,${al})`;
    ctx.lineWidth = Math.max(1.5, z * 0.04);
    ctx.beginPath();
    for (let i = 0; i < segs; i++) {
      const s0 = a0 + (i / segs) * TAU, len = 0.4 + hh(b, id, 70 + i) * 0.9;
      ctx.moveTo(x + Math.cos(s0) * rx, y + Math.sin(s0) * ry);
      ctx.ellipse(x, y, rx, ry, 0, s0, s0 + len);
    }
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.globalAlpha = 0.4 * al;
    const s = Math.max(rx, ry) * 0.5;
    ctx.drawImage(glow(C.shield, true), x + Math.cos(a0) * rx - s / 2, y + Math.sin(a0) * ry - s / 2, s, s);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /** Lumen: a wounded crystal. Its glow stutters, arcs crackle out and spit sparks, violet haze and motes rise. */
  flicker(ctx, x, y, z, now, sm, fi, seed, sc, aq) {
    const U = z * sc, sd = (seed * 1e4) | 0, hv = fi > 0;
    this.smokeColumn(ctx, x, y - U * 0.1, U * (hv ? 0.65 : 0.5), now, 'haze', hv ? 0.55 + 0.3 * fi : 0.25 + 0.15 * sm, 0.8, hv ? 4 + Math.round(2 * fi) : 3, 2800, sd, 1, colL(aq));
    // the glow stutters: mostly on, dropping out in short irregular gaps
    const b = Math.floor(now / 60);
    const lvl = hh(b, sd, 1);
    const on = lvl > (hv ? 0.3 + 0.2 * fi : 0.15);
    let s = U * (hv ? 1.1 : 0.7);
    ctx.globalAlpha = on ? 0.5 + 0.25 * lvl : 0.12;
    ctx.drawImage(glow('30,200,196'), x - s / 2, y - s / 2, s, s);
    if (on) {
      ctx.globalCompositeOperation = 'lighter';
      s *= 0.42;
      ctx.globalAlpha = 0.5 + 0.4 * lvl;
      ctx.drawImage(glow(C.cyan, true), x - s / 2, y - s / 2, s, s);
      ctx.globalCompositeOperation = 'source-over';
    }
    // crackling arcs: each lasts one 100 ms beat, branches once and throws sparks from its end
    const ba = Math.floor(now / 100), bu = (now % 100) / 100;
    const n = hv ? 1 + Math.round(2 * fi) : 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let j = 0; j < n; j++) {
      if (hh(ba, j, sd) > (hv ? 0.5 + 0.25 * fi : 0.2 + 0.15 * sm)) continue;
      const a0 = hh(ba, j, 7) * TAU, L = U * (hv ? 0.5 + 0.5 * hh(ba, j, 8) : 0.35 + 0.3 * hh(ba, j, 8));
      const pts = [[x, y]];
      let px = x, py = y;
      for (let i = 1; i <= 5; i++) {
        const a = a0 + (hh(ba, i, j + 11) - 0.5) * 1.7;
        px += (Math.cos(a) * L) / 5; py += (Math.sin(a) * L) / 5 * 0.8;
        pts.push([px, py]);
      }
      const [bx0, by0] = pts[2], ab = a0 + (hh(ba, j, 9) < 0.5 ? -1 : 1) * 0.9;
      const bx1 = bx0 + Math.cos(ab) * L * 0.35, by1 = by0 + Math.sin(ab) * L * 0.28;
      const path = () => {
        ctx.beginPath();
        pts.forEach(([qx, qy], i) => (i ? ctx.lineTo(qx, qy) : ctx.moveTo(qx, qy)));
        ctx.moveTo(bx0, by0); ctx.lineTo(bx1, by1);
      };
      const I = 1 - bu * 0.6;
      ctx.globalCompositeOperation = 'source-over';
      path();
      ctx.globalAlpha = 0.7 * I; ctx.strokeStyle = 'rgb(90,90,220)'; ctx.lineWidth = Math.max(2.5, z * 0.075); ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = I; ctx.strokeStyle = 'rgb(210,255,250)'; ctx.lineWidth = Math.max(1, z * 0.014); ctx.stroke();
      s = U * 0.32 * I;
      ctx.drawImage(flare(C.cyan), px - s / 2, py - s / 2, s, s);
      // sparks spraying from where the arc grounds
      ctx.strokeStyle = `rgb(${C.cyan})`;
      ctx.lineWidth = Math.max(1, z * 0.025);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = hh(ba, i, j + 30) * TAU, d = U * (0.1 + 0.22 * hh(ba, i, j + 31)) * (0.3 + bu);
        const sx = px + Math.cos(a) * d, sy = py + Math.sin(a) * d * 0.8 + bu * bu * U * 0.12;
        ctx.moveTo(sx - Math.cos(a) * U * 0.06, sy - Math.sin(a) * U * 0.05);
        ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';
    // crystal motes: teal glints drifting up, twinkling
    ctx.globalCompositeOperation = 'lighter';
    const nm = Math.round((hv ? 2 + 3 * fi : 1) * aq);
    for (let j = 0; j < nm; j++) {
      const P = 1800 + 900 * hh(j, sd, 81);
      const tt = now / P + hh(j, sd, 82), c = Math.floor(tt), ph = tt - c;
      const r1 = hh(c, j, sd + 83), r2 = hh(c, j, sd + 84);
      const px = x + (r1 - 0.5) * U * 0.6 + WIND_X * ph * U * 0.3;
      const py = y - ph * U * (0.8 + r2 * 0.6);
      const tw = Math.max(0, Math.sin(now * 0.02 + j * 3.1 + r2 * 6));
      s = U * 0.22 * (0.4 + 0.6 * tw);
      ctx.globalAlpha = Math.sin(ph * Math.PI) * (0.4 + 0.6 * tw);
      ctx.drawImage(flare(j & 1 ? C.violet : C.teal), px - s / 2, py - s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}
