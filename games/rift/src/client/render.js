// Canvas 2D renderer: frame orchestration (layers, selection, bars, rally, fog, ghost).
// Art lives in terrain.js (ground), art.js (units, structures, resources, icons) and fx.js (effects).
// Reads the simulation; never mutates it. Positions are interpolated between ticks with `alpha`.
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { CHUNK, THEMES, buildChunk, buildMinimapBase, drawTerrainAnim, shade } from './terrain.js';
import { drawUnit, drawBuilding, drawResource, lerpAngle, iconURL } from './art.js';
import { Effects } from './fx.js';
export { shade, iconURL };

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.chunks = new Map();
    this.effects = new Effects();
    this.facing = new Map();
    this.effects.facing = this.facing;
    this.mapId = null;
    this.time = 0;
  }

  setGame(game) {
    this.game = game;
    this.chunks.clear();
    this.effects.reset();
    this.effects.game = game;
    this.facing.clear();
    this.mapId = game.map.id;
    this.theme = THEMES[game.map.id] || THEMES.crossing;
    this.minimapBase = buildMinimapBase(game, this.theme);
  }

  chunk(cx, cy) {
    const k = cy * 1000 + cx;
    let c = this.chunks.get(k);
    if (!c) { c = buildChunk(this.game, this.theme, cx, cy); this.chunks.set(k, c); }
    return c;
  }

  addEvents(events, isVisible, now) { this.effects.addEvents(events, isVisible, now); }

  // ------------------------------------------------------------- frame
  /**
   * view = { cam:{x,y,zoom}, alpha, seat, sel:Set, hover, box, ghost:{type,tx,ty,ok}, vision, now, showAll }
   */
  draw(view) {
    const { ctx, canvas, game } = this;
    const W = canvas.width, H = canvas.height;
    const dpr = view.dpr || 1;
    const z = view.cam.zoom * dpr; // px per tile
    const cx = view.cam.x, cy = view.cam.y;
    const now = view.now;
    this.time = now;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05070a';
    ctx.fillRect(0, 0, W, H);
    const m = game.map;
    const tilesW = W / z, tilesH = H / z;
    // terrain chunks
    ctx.imageSmoothingEnabled = true;
    const c0x = Math.max(0, Math.floor(cx / CHUNK)), c1x = Math.min(Math.ceil(m.w / CHUNK) - 1, Math.floor((cx + tilesW) / CHUNK));
    const c0y = Math.max(0, Math.floor(cy / CHUNK)), c1y = Math.min(Math.ceil(m.h / CHUNK) - 1, Math.floor((cy + tilesH) / CHUNK));
    for (let y = c0y; y <= c1y; y++)
      for (let x = c0x; x <= c1x; x++) {
        const c = this.chunk(x, y);
        ctx.drawImage(c, Math.round((x * CHUNK - cx) * z), Math.round((y * CHUNK - cy) * z), Math.ceil(CHUNK * z) + 1, Math.ceil(CHUNK * z) + 1);
      }
    drawTerrainAnim(ctx, game, this.theme, cx, cy, z, W, H, now);
    const S = (wx) => (wx / TILE - cx) * z; // world sub-tile x -> screen
    const Sy = (wy) => (wy / TILE - cy) * z;
    this.effects.drawDecals(ctx, S, Sy, z, now);
    const vis = view.vision;
    const visibleAt = (x, y) => view.showAll || vis.visibleAt(x, y);
    const a = view.alpha;
    const margin = 3 * TILE;
    const minX = cx * TILE - margin, maxX = (cx + tilesW) * TILE + margin, minY = cy * TILE - margin, maxY = (cy + tilesH) * TILE + margin;

    // remembered enemy structures (fog memory)
    if (!view.showAll) {
      for (const g of vis.memory.values()) {
        if (g.x < minX || g.x > maxX || g.y < minY || g.y > maxY) continue;
        if (vis.visibleAt(g.x, g.y)) continue;
        const T = TYPES[g.t];
        ctx.globalAlpha = 0.55;
        drawBuilding(ctx, { t: g.t, x: g.x, y: g.y, done: true, owner: g.owner, hp: 1, prog: 0, queue: [] }, S(g.x), Sy(g.y), z, game.players[g.owner].color, T, now);
        ctx.globalAlpha = 1;
      }
    }

    const ents = game.ents;
    const ground = [], air = [];
    for (const e of ents) {
      if (e.dead || e.inside) continue;
      const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      const T = TYPES[e.t];
      if (T.kind === 'resource') {
        if (!view.showAll && !vis.exploredAt(e.x, e.y)) continue;
      } else if (e.owner !== view.seat && !visibleAt(e.x, e.y)) {
        if (!(view.allies && view.allies.has(e.owner))) continue;
      }
      (T.air ? air : ground).push([e, x, y]);
    }
    // selection rings under everything
    for (const [e, x, y] of ground.concat(air)) {
      if (!view.sel.has(e.id) && view.hover !== e.id) continue;
      const T = TYPES[e.t];
      const own = e.owner === view.seat;
      const col = e.owner < 0 ? '#e8d26a' : own ? '#4dff7a' : view.allies && view.allies.has(e.owner) ? '#6ab8ff' : '#ff5050';
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, z / 18);
      ctx.globalAlpha = view.sel.has(e.id) ? 1 : 0.5;
      ctx.beginPath();
      if (T.size) {
        const hw = (T.size[0] / 2) * z + 3, hh = (T.size[1] / 2) * z + 3;
        ctx.ellipse(S(x), Sy(y) + hh * 0.08, hw * 1.12, hh * 1.0, 0, 0, Math.PI * 2);
      } else {
        const r = (T.radius / TILE) * z + 3;
        ctx.ellipse(S(x), Sy(y) + (T.air ? z * 0.7 : r * 0.25), r * 1.1, r * 0.8, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // ground layer (resources & buildings first, then units)
    ground.sort((p, q) => (TYPES[q[0].t].kind === 'unit' ? 0 : 1) - (TYPES[p[0].t].kind === 'unit' ? 0 : 1) || p[2] - q[2]);
    for (const [e, x, y] of ground) this.drawEntity(ctx, e, S(x), Sy(y), z, now);
    // ground effects, then ambient effects on visible entities (smoke/fire on damaged structures, ...)
    this.effects.draw(ctx, S, Sy, z, now, false, game.players);
    this.effects.drawAmbient(ctx, ground, S, Sy, z, now);
    // air units: shadow + body raised
    for (const [e, x, y] of air) {
      const T = TYPES[e.t];
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(S(x) + z * 0.25, Sy(y) + z * 0.55, (T.radius / TILE) * z, (T.radius / TILE) * z * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [e, x, y] of air) this.drawEntity(ctx, e, S(x), Sy(y) - z * 0.5, z, now);
    this.effects.draw(ctx, S, Sy, z, now, true, game.players);
    // health bars
    for (const [e, x, y] of ground.concat(air)) {
      const T = TYPES[e.t];
      if (T.kind === 'resource') continue;
      const show = view.sel.has(e.id) || view.hover === e.id || e.hp < T.hp || (T.shields && e.sh < T.shields) || view.showBars;
      if (!show) continue;
      this.drawBars(ctx, e, T, S(x), Sy(y) - (T.air ? z * 0.5 : 0), z);
    }
    // rally points of selected own structures
    for (const id of view.sel) {
      const e = game.byId.get(id);
      if (!e || e.dead || e.owner !== view.seat || !e.rally) continue;
      ctx.strokeStyle = 'rgba(120,255,140,0.7)';
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(S(e.x), Sy(e.y));
      ctx.lineTo(S(e.rally.x), Sy(e.rally.y));
      ctx.stroke();
      ctx.setLineDash([]);
      this.drawFlag(ctx, S(e.rally.x), Sy(e.rally.y), z);
    }
    // waypoint lines for selected own units (queued orders)
    if (view.showPaths) {
      ctx.strokeStyle = 'rgba(120,255,140,0.45)';
      ctx.lineWidth = 1;
      for (const id of view.sel) {
        const e = game.byId.get(id);
        if (!e || e.dead || e.owner !== view.seat || !e.orders || e.orders.length < 1) continue;
        let lx = S(e.x), ly = Sy(e.y);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        for (const o of e.orders) {
          if (o.x === undefined) continue;
          lx = S(o.x); ly = Sy(o.y);
          ctx.lineTo(lx, ly);
        }
        ctx.stroke();
      }
    }
    // fog
    if (!view.showAll) vis.drawFog(ctx, cx, cy, z, W, H);
    // placement ghost
    if (view.ghost) this.drawGhost(ctx, view.ghost, cx, cy, z);
    // selection box
    if (view.box) {
      const { x0, y0, x1, y1 } = view.box;
      ctx.strokeStyle = '#5dff86';
      ctx.fillStyle = 'rgba(93,255,134,0.08)';
      ctx.lineWidth = 1;
      ctx.fillRect(Math.min(x0, x1) * dpr, Math.min(y0, y1) * dpr, Math.abs(x1 - x0) * dpr, Math.abs(y1 - y0) * dpr);
      ctx.strokeRect(Math.min(x0, x1) * dpr + 0.5, Math.min(y0, y1) * dpr + 0.5, Math.abs(x1 - x0) * dpr, Math.abs(y1 - y0) * dpr);
    }
    // expire effects
    this.effects.expire(now);
  }

  drawFlag(ctx, x, y, z) {
    ctx.strokeStyle = '#cfe'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - z * 0.8); ctx.stroke();
    ctx.fillStyle = '#5dff86';
    ctx.beginPath(); ctx.moveTo(x, y - z * 0.8); ctx.lineTo(x + z * 0.45, y - z * 0.65); ctx.lineTo(x, y - z * 0.5); ctx.fill();
  }

  drawBars(ctx, e, T, x, y, z) {
    const w = T.size ? T.size[0] * z * 0.8 : Math.max(z * 0.8, (T.radius / TILE) * z * 2.2);
    const top = T.size ? y - (T.size[1] / 2) * z - 6 : y - (T.radius / TILE) * z - 8;
    const f = Math.max(0, e.hp / T.hp);
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - w / 2 - 1, top - 1, w + 2, 5);
    ctx.fillStyle = f > 0.6 ? '#4cdc5a' : f > 0.3 ? '#e8c440' : '#e8483c';
    ctx.fillRect(x - w / 2, top, w * f, 3);
    if (T.shields) {
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x - w / 2 - 1, top - 5, w + 2, 4);
      ctx.fillStyle = '#58c8ff';
      ctx.fillRect(x - w / 2, top - 4, (w * e.sh) / T.shields, 2);
    }
    if (!e.done && T.kind === 'building') {
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x - w / 2 - 1, top + 5, w + 2, 4);
      ctx.fillStyle = '#f0f0f0';
      ctx.fillRect(x - w / 2, top + 6, (w * e.prog) / T.time, 2);
    }
  }

  drawGhost(ctx, gh, cx, cy, z) {
    const T = TYPES[gh.type];
    const [w, h] = T.size;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const ok = gh.tileOk ? gh.tileOk(gh.tx + x, gh.ty + y) : gh.ok;
        ctx.fillStyle = ok ? 'rgba(80,255,120,0.28)' : 'rgba(255,60,60,0.38)';
        ctx.fillRect((gh.tx + x - cx) * z + 1, (gh.ty + y - cy) * z + 1, z - 2, z - 2);
      }
    ctx.globalAlpha = 0.6;
    drawBuilding(ctx, { t: gh.type, done: true, owner: gh.owner, hp: 1, prog: 0, queue: [], x: 0, y: 0 }, (gh.tx + w / 2 - cx) * z, (gh.ty + h / 2 - cy) * z, z, gh.color, T, this.time);
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------- entities
  drawEntity(ctx, e, x, y, z, now) {
    const T = TYPES[e.t];
    if (T.kind === 'resource') return drawResource(ctx, e, x, y, z, now);
    const color = this.game.players[e.owner].color;
    if (T.kind === 'building') return drawBuilding(ctx, e, x, y, z, color, T, now);
    // facing from motion or last shot
    let ang = this.facing.get(e.id);
    const mx = e.x - e.px, my = e.y - e.py;
    if (mx !== 0 || my !== 0) {
      const tgt = Math.atan2(my, mx);
      ang = ang === undefined ? tgt : lerpAngle(ang, tgt, 0.25);
      this.facing.set(e.id, ang);
    }
    if (ang === undefined) { ang = (e.id % 8) * (Math.PI / 4); this.facing.set(e.id, ang); }
    const moving = mx !== 0 || my !== 0;
    drawUnit(ctx, e, T, x, y, z, color, ang, now, moving);
  }
}
