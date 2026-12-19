// Canvas 2D renderer: frame orchestration (layers, selection, bars, rally, fog, ghost).
// Art lives in terrain.js (ground), art.js (units, structures, resources, icons) and fx.js (effects).
// Reads the simulation; never mutates it. Positions are interpolated between ticks with `alpha`.
import { TYPES, SALVAGE_TIME } from '../sim/data.js';
import { TILE, TPS } from '../sim/math.js';
import { CHUNK, THEMES, buildChunk, buildChunkPiece, newChunkCanvas, buildMinimapBase, drawTerrainAnim, shade } from './terrain.js';
import { drawUnit, drawBuilding, drawResource, drawAirShadow, drawTeamRing, prewarmUnits, lerpAngle, iconURL, actionIconURL } from './art.js';
import { zBucket, newFrame } from './art-kit.js';
import { pulseDots } from '../sim/game.js';

// far zoom: units are drawn larger (up to 1.35x at the farthest zoom) so their shapes still read
export const unitBoost = (z) => (z < 26 ? Math.min(1.35, 1 + (26 - z) / 34) : 1);
import { Effects } from './fx.js';
import { ringTiles, drawRings, unionArcs, MAX_RINGS } from './ranges.js';
export { shade, iconURL, actionIconURL };

/** the salvage countdown bar: torch amber (Forge), sap green (Thornkin), crystal teal (Lumen) */
const SALV_BAR = { forge: '#ffb347', thorn: '#b9e24c', lumen: '#7ff0ff' };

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
    this.pulseBuf = []; // Rift Pulse positions, reused every frame (pulseDots)
    this.pulseStat = { mini: 0, map: 0 }; // Rift Pulse dots drawn last on the minimap and on the map (e2e)
  }

  setGame(game) {
    this.game = game;
    this.chunks.clear();
    this.partial = null;
    this.effects.reset();
    this.effects.game = game;
    this.facing.clear();
    this.mapId = game.map.id;
    this.theme = THEMES[game.map.theme] || THEMES[game.map.id] || THEMES.crossing;
    this.minimapBase = buildMinimapBase(game, this.theme);
  }

  chunk(cx, cy) {
    const k = cy * 1000 + cx;
    let c = this.chunks.get(k);
    if (!c) { c = buildChunk(this.game, this.theme, cx, cy); this.chunks.set(k, c); }
    return c;
  }

  /** build the terrain chunks not yet seen in idle time, nearest the camera first, so panning never hitches */
  prebuild(cam) {
    if (this.prebuilding || typeof requestIdleCallback !== 'function') return;
    const m = this.game.map, nx = Math.ceil(m.w / CHUNK), ny = Math.ceil(m.h / CHUNK);
    if (this.chunks.size >= nx * ny) return;
    this.prebuilding = true;
    const game = this.game;
    // a chunk is built in PIECE x PIECE tile pieces, as many per idle callback as fit, so no idle task is long
    const PIECE = 8, NP = (CHUNK / PIECE) ** 2;
    requestIdleCallback((dl) => {
      this.prebuilding = false;
      if (this.game !== game) return;
      do {
        let p = this.partial;
        if (!p || this.chunks.has(p.k)) {
          let best = null, bd = Infinity;
          const ccx = (cam.x + 20) / CHUNK, ccy = (cam.y + 12) / CHUNK;
          for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
            if (this.chunks.has(y * 1000 + x)) continue;
            const d = (x + 0.5 - ccx) ** 2 + (y + 0.5 - ccy) ** 2;
            if (d < bd) { bd = d; best = [x, y]; }
          }
          if (!best) { this.partial = null; return; }
          p = this.partial = { k: best[1] * 1000 + best[0], cx: best[0], cy: best[1], c: newChunkCanvas(), i: 0 };
        }
        const per = CHUNK / PIECE;
        buildChunkPiece(game, this.theme, p.c, p.cx, p.cy, (p.i % per) * PIECE, Math.floor(p.i / per) * PIECE, PIECE);
        if (++p.i >= NP) { this.chunks.set(p.k, p.c); this.partial = null; }
      } while (dl.timeRemaining() > 6);
    }, { timeout: 2000 });
  }

  /** darkened screen edges: four cached gradient strips blitted without transforms (rotated blits are slow
   *  in software rasterisers) */
  drawVignette(ctx, W, H) {
    const k = Math.round(Math.min(W, H) * 0.12);
    if (k < 8) return;
    if (!this.vig || this.vig.k !== k) {
      const strip = (w, h, x0, y0, x1, y1) => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const g = c.getContext('2d');
        const gr = g.createLinearGradient(x0, y0, x1, y1);
        gr.addColorStop(0, 'rgba(0,0,0,0.42)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        return c;
      };
      this.vig = { k, top: strip(1, k, 0, 0, 0, k), bottom: strip(1, k, 0, k, 0, 0), left: strip(k, 1, 0, 0, k, 0), right: strip(k, 1, k, 0, 0, 0) };
    }
    const v = this.vig;
    ctx.drawImage(v.top, 0, 0, W, k);
    ctx.drawImage(v.bottom, 0, H - k, W, k);
    ctx.drawImage(v.left, 0, 0, k, H);
    ctx.drawImage(v.right, W - k, 0, k, H);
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
    this.dpr = dpr;
    newFrame();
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
    const offSel = []; // selected but off screen: not drawn, but their range rings can still reach into the view
    for (const e of ents) {
      if (e.dead || e.inside) continue;
      const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
      const off = x < minX || x > maxX || y < minY || y > maxY;
      if (off && !view.sel.has(e.id)) continue;
      const T = TYPES[e.t];
      if (T.kind === 'resource') {
        if (!view.showAll && !vis.exploredAt(e.x, e.y)) continue;
      } else if (e.owner !== view.seat && !visibleAt(e.x, e.y)) {
        if (!(view.allies && view.allies.has(e.owner))) continue;
      }
      (off ? offSel : T.air ? air : ground).push([e, x, y]);
    }
    const zu = z * unitBoost(z / dpr) ; // unit drawing scale
    const zb = zBucket(zu);
    // once the zoom has settled on a new step (300 ms), pre-render every player's units for it in idle time
    if (zb !== this.seenZb) { this.seenZb = zb; this.seenZbT = performance.now(); }
    else if (zb !== this.warmZb && performance.now() - this.seenZbT > 300) { this.warmZb = zb; prewarmUnits(game.players, zu); }
    this.zu = zu;
    // far zoom: team-coloured ground rings under units, fading in as the camera pulls back
    const ringA = Math.min(1, (24 - z / dpr) / 6);
    if (ringA > 0) {
      for (const [e, x, y] of ground.concat(air)) {
        const T = TYPES[e.t];
        if (T.kind !== 'unit') continue;
        const r = (T.radius / TILE) * zu * 1.02 + 1;
        drawTeamRing(ctx, S(x) + (T.air ? z * 0.22 : 0), Sy(y) + (T.air ? z * 0.3 : 0), r, game.players[e.owner].color, ringA * (T.air ? 0.5 : 0.8));
      }
    }
    // weapon range rings of the selection and of the placement ghost: tint under everything, outline over the fog
    const rings = this.rangeRings(view, ground.concat(air, offSel), S, Sy, z);
    for (const g of rings) drawRings(ctx, g.circles, g.style, 'fill');
    // selection rings under everything: a dark under-stroke keeps them readable on any ground. A worker inside one of
    // its own structures (workers walk through them) gets its ring over the structure, after the ground layer.
    const ringOf = (e, x, y) => {
      const selected = view.sel.has(e.id);
      if (!selected && view.hover !== e.id) return;
      const T = TYPES[e.t];
      const own = e.owner === view.seat;
      const col = e.owner < 0 ? '#e8d26a' : own ? '#4dff7a' : view.allies && view.allies.has(e.owner) ? '#6ab8ff' : '#ff5050';
      let ex = S(x), ey, rx, ry;
      if (T.size) {
        const hw = (T.size[0] / 2) * z, hh = (T.size[1] / 2) * z;
        ey = Sy(y) + hh * 0.06; rx = hw * 1.18 + 2; ry = hh * 1.05 + 2;
      } else {
        const r = (T.radius / TILE) * zu;
        ey = Sy(y) + (T.air ? z * 0.12 : r * 0.3); rx = r * 1.25 + 3; ry = r * 0.95 + 2;
      }
      const lw = selected ? Math.max(1.6, z / 16) : Math.max(1, z / 28);
      ctx.beginPath();
      ctx.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2);
      ctx.globalAlpha = selected ? 0.55 : 0.3;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = lw + 2;
      ctx.stroke();
      ctx.globalAlpha = selected ? 1 : 0.6;
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
      if (selected) {
        // soft inner fill so a selected group reads as a group
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = col;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    for (const [e, x, y] of ground.concat(air)) if (!this.inOwnStructure(e)) ringOf(e, x, y);
    // ground layer (resources & buildings first, then units)
    ground.sort((p, q) => (TYPES[q[0].t].kind === 'unit' ? 0 : 1) - (TYPES[p[0].t].kind === 'unit' ? 0 : 1) || p[2] - q[2]);
    for (const [e, x, y] of ground) this.drawEntity(ctx, e, S(x), Sy(y), z, now);
    for (const [e, x, y] of ground) if (this.inOwnStructure(e)) ringOf(e, x, y);
    // ground effects, then ambient effects on visible entities (smoke/fire on damaged structures, ...)
    this.effects.draw(ctx, S, Sy, z, now, false, game.players);
    this.effects.drawAmbient(ctx, ground, S, Sy, z, now);
    // air units: silhouette shadow on the ground, body raised
    for (const [e, x, y] of air) drawAirShadow(ctx, e, TYPES[e.t], S(x), Sy(y), zu);
    for (const [e, x, y] of air) this.drawEntity(ctx, e, S(x), Sy(y) - z * 0.5, z, now);
    this.effects.draw(ctx, S, Sy, z, now, true, game.players);
    // health bars
    for (const [e, x, y] of ground.concat(air)) {
      const T = TYPES[e.t];
      if (T.kind === 'resource') continue;
      const show = view.sel.has(e.id) || view.hover === e.id || e.hp < T.hp || (T.shields && e.sh < T.shields) || view.showBars;
      if (show) this.drawBars(ctx, e, T, S(x), Sy(y) - (T.air ? z * 0.5 : 0), z);
      if (e.salv) this.drawSalvage(ctx, e, T, S(x), Sy(y), z);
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
      // touch UI: each waypoint gets its number (1, 2, 3...), once per spot (docs/TOUCH.md 3.3)
      if (view.wpNums) {
        const seen = new Set();
        const r = 7 * dpr;
        ctx.font = `700 ${Math.round(10 * dpr)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const id of view.sel) {
          const e = game.byId.get(id);
          if (!e || e.dead || e.owner !== view.seat || !e.orders) continue;
          let n = 0;
          for (const o of e.orders) {
            if (o.x === undefined) continue;
            n++;
            const key = `${Math.round(o.x / 64)},${Math.round(o.y / 64)},${n}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const x = S(o.x), y = Sy(o.y);
            ctx.fillStyle = 'rgba(10,20,14,0.85)';
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(120,255,140,0.9)';
            ctx.stroke();
            ctx.fillStyle = '#c8ffd2';
            ctx.fillText(String(n), x, y + 0.5);
          }
        }
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
      }
    }
    // fog
    if (!view.showAll) vis.drawFog(ctx, cx, cy, z, W, H);
    // Rift Pulse markers over the fog, only where the side cannot see (there the real thing is drawn)
    this.pulseStat.map = view.showAll ? 0 : this.drawPulse(ctx, view, S, Sy, minX, maxX, minY, maxY, now);
    this.drawVignette(ctx, W, H);
    for (const g of rings) g.arcs = drawRings(ctx, g.circles, g.style, 'line', g.arcs);
    this.rangeStat = { groups: rings.length, rings: rings.reduce((n, g) => n + g.circles.length, 0), arcs: rings.reduce((n, g) => n + (g.arcs ? g.arcs.length : 0), 0) };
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
    this.prebuild(view.cam);
  }

  /**
   * Rift Pulse markers (docs/DESIGN.md 2.2.2): one identical small light dot with a dark rim per enemy position from
   * pulseDots (no type, size or colour), gently pulsing, in two paths for the whole frame; none where the local side
   * sees. Returns how many were drawn.
   */
  drawPulse(ctx, view, S, Sy, minX, maxX, minY, maxY, now) {
    const pts = pulseDots(this.game, view.seat, this.pulseBuf);
    if (!pts.length) return 0;
    const vis = view.vision;
    const dpr = this.dpr || 1;
    const k = 0.5 + 0.5 * Math.sin(now / 260);
    const r = (2.6 + 0.8 * k) * dpr;
    ctx.beginPath();
    let n = 0;
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], y = pts[i + 1];
      if (x < minX || x > maxX || y < minY || y > maxY || vis.visibleAt(x, y)) continue;
      const sx = S(x), sy = Sy(y);
      ctx.moveTo(sx + r + 1.2 * dpr, sy);
      ctx.arc(sx, sy, r + 1.2 * dpr, 0, Math.PI * 2);
      n++;
    }
    if (!n) return 0;
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = '#060b12';
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], y = pts[i + 1];
      if (x < minX || x > maxX || y < minY || y > maxY || vis.visibleAt(x, y)) continue;
      const sx = S(x), sy = Sy(y);
      ctx.moveTo(sx + r, sy);
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
    }
    ctx.globalAlpha = 0.75 + 0.25 * k;
    ctx.fillStyle = '#eef5ff';
    ctx.fill();
    ctx.globalAlpha = 1;
    return n;
  }

  /**
   * The range ring groups of this frame: [{ circles:[{x,y,r}] (screen px), style }]. Selected units and structures
   * with a ranged weapon (own green, allied blue, enemy red, for a spectator each player's colour; a structure still
   * being built dashed), one union outline per distinct reach (up to four per side, then one per side), selected ones
   * off screen included (`list` carries them), and while a tower
   * is being placed its ring at the ghost plus the faint coverage of the player's other towers (docs/DESIGN.md 4, Range rings).
   */
  rangeRings(view, list, S, Sy, z) {
    const dpr = this.dpr || 1;
    const lw = Math.max(1.25, 1.5 * dpr);
    const groups = new Map();
    const add = (key, style, x, y, tilesR, id) => {
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { circles: [], ids: [], style }));
      if (g.circles.length < MAX_RINGS) { g.circles.push({ x, y, r: tilesR * z }); g.ids.push(id); }
    };
    const REL = {
      own: { color: '#b4ffc8', fill: 0.06, alpha: 0.85, lw },
      ally: { color: '#9ccfff', fill: 0.05, alpha: 0.8, lw },
      enemy: { color: '#ff6a5e', fill: 0.07, alpha: 0.9, lw },
    };
    // a spectator has no side: each player's rings get that player's colour and are kept apart
    const spect = view.seat < 0;
    const relOf = (o) => (spect ? `p${o}` : o === view.seat ? 'own' : view.allies && view.allies.has(o) ? 'ally' : 'enemy');
    const styleOf = (rel) => REL[rel] || (REL[rel] = { color: this.game.players[+rel.slice(1)].color, fill: 0.06, alpha: 0.85, lw });
    if (view.sel.size) {
      for (const [e, x, y] of list) {
        if (!view.sel.has(e.id)) continue;
        const r = ringTiles(e.t);
        if (!r) continue;
        const rel = relOf(e.owner);
        const T = TYPES[e.t];
        const site = T.kind === 'building' && !e.done;
        // one outline per reach, so a mixed group shows each distinct reach (a long one does not swallow a short one)
        add(`${rel}:${site ? 's' : ''}${r.toFixed(2)}`, site ? { ...styleOf(rel), dash: true, fill: 0.03, alpha: 0.6 } : styleOf(rel), S(x), Sy(y), r, e.id);
      }
      // a mixed army of many unit types: past four reaches per side the rings merge back into one outline per side
      // (structures still being built keep their own dashed outline)
      const byRel = new Map();
      for (const k of groups.keys()) {
        const [rel, reach] = k.split(':');
        if (reach[0] !== 's') (byRel.get(rel) || byRel.set(rel, []).get(rel)).push(k);
      }
      for (const [rel, keys] of byRel) {
        if (keys.length <= 4) continue;
        // round robin over the reaches, so a cut at MAX_RINGS thins every kind instead of dropping the last ones
        const merged = { circles: [], ids: [], style: styleOf(rel) };
        const parts = keys.map((k) => groups.get(k));
        for (let n = 0; merged.circles.length < MAX_RINGS; n++) {
          let any = false;
          for (const g of parts) {
            if (n >= g.circles.length || merged.circles.length >= MAX_RINGS) continue;
            merged.circles.push(g.circles[n]); merged.ids.push(g.ids[n]); any = true;
          }
          if (!any) break;
        }
        for (const k of keys) groups.delete(k);
        groups.set(rel + ':all', merged);
      }
    }
    const gh = view.ghost;
    const gr = gh && ringTiles(gh.type);
    if (gr) {
      // the player's own towers (finished or not), so a new one can be spaced to cover what they do not
      for (const e of this.game.ents) {
        if (e.dead || e.owner !== view.seat || !TYPES[e.t].tags.includes('tower')) continue;
        if (view.sel.has(e.id)) continue; // already drawn as selected
        add('cover', { color: '#b4ffc8', fill: 0.035, alpha: 0.45, lw: Math.max(1, dpr) }, S(e.x), Sy(e.y), ringTiles(e.t), e.id);
      }
      const [w, h] = TYPES[gh.type].size;
      const col = !gh.ok ? '#ff5050' : gh.wall ? '#ff9a2e' : '#b4ffc8';
      add('ghost', { color: col, fill: 0.08, alpha: 0.95, lw: lw * 1.2 }, (gh.tx + w / 2 - view.cam.x) * z, (gh.ty + h / 2 - view.cam.y) * z, gr, -1);
    }
    // The outline's arcs are angles, unchanged by camera moves and zoom; they are recomputed when the group's members
    // change and otherwise at most every 120 ms (units moving), and drawn round the live centres in between.
    const t = performance.now();
    const cache = this.ringCache || (this.ringCache = new Map());
    const next = new Map();
    for (const [key, g] of groups) {
      const ids = g.ids.join(',');
      const old = cache.get(key);
      g.arcs = old && old.ids === ids && t - old.t < 120 ? old.arcs : unionArcs(g.circles);
      next.set(key, old && old.arcs === g.arcs ? old : { ids, arcs: g.arcs, t });
    }
    this.ringCache = next;
    return [...groups.values()];
  }

  drawFlag(ctx, x, y, z) {
    const hgt = z * 0.9, wave = Math.sin(this.time / 220) * z * 0.06;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(x + z * 0.08, y + z * 0.04, z * 0.18, z * 0.08, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d8e4ea'; ctx.lineWidth = Math.max(1.5, z / 20);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - hgt); ctx.stroke();
    ctx.fillStyle = '#4dff7a';
    ctx.beginPath(); ctx.moveTo(x, y - hgt); ctx.quadraticCurveTo(x + z * 0.25, y - hgt + wave, x + z * 0.5, y - hgt + z * 0.14 + wave);
    ctx.quadraticCurveTo(x + z * 0.25, y - hgt + z * 0.3 - wave, x, y - hgt + z * 0.36); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1; ctx.stroke();
  }

  drawBars(ctx, e, T, x, y, z) {
    // far zoom (z < 20 css px per tile): slim bars that don't bury the units
    const far = z / (this.dpr || 1) < 20, zu = T.size ? z : this.zu || z;
    const w = Math.round(T.size ? T.size[0] * z * 0.78 : Math.max(z * (far ? 0.8 : 0.9), (T.radius / TILE) * zu * (far ? 2 : 2.4)));
    const hgt = far ? 2 * (this.dpr || 1) : Math.max(3, Math.round(z / 9));
    const left = Math.round(x - w / 2);
    let top = Math.round(T.size ? y - (T.size[1] / 2 + 0.5) * z - hgt - 4 : y - (T.radius / TILE) * zu - hgt - (far ? 3 : 6));
    const bar = (frac, fill, h, segHp, maxHp) => {
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(left - 1, top - 1, w + 2, h + 2);
      ctx.fillStyle = 'rgba(40,44,52,0.9)';
      ctx.fillRect(left, top, w, h);
      ctx.fillStyle = fill;
      ctx.fillRect(left, top, Math.round(w * Math.max(0, Math.min(1, frac))), h);
      // top highlight
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(left, top, Math.round(w * Math.max(0, Math.min(1, frac))), Math.max(1, h >> 2));
      // segment ticks (one per segHp), only when they are far enough apart to read
      const n = Math.floor(maxHp / segHp);
      if (segHp && n > 1 && w / n >= 4) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        for (let i = 1; i <= n; i++) {
          const px = left + Math.round((w * i * segHp) / maxHp);
          if (px < left + w) ctx.fillRect(px, top, 1, h);
        }
      }
      top -= h + 2;
    };
    const f = Math.max(0, e.hp / T.hp);
    if (!e.done && T.kind === 'building') {
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(left - 1, top + hgt + 2, w + 2, 4);
      ctx.fillStyle = '#e8eef4';
      ctx.fillRect(left, top + hgt + 3, Math.round((w * e.prog) / T.time), 2);
    }
    bar(f, f > 0.6 ? '#3fd45a' : f > 0.3 ? '#e8c440' : '#e8483c', hgt, T.kind === 'building' ? 250 : 50, T.hp);
    if (T.shields) bar(e.sh / T.shields, '#4fc3ff', Math.max(2, hgt - 1), T.kind === 'building' ? 250 : 50, T.shields);
  }

  /** the salvage countdown on a structure: a bar across its foot in the faction's light that empties, and the
   *  seconds left in a small tag at its left end */
  drawSalvage(ctx, e, T, x, y, z) {
    const dpr = this.dpr || 1;
    const col = SALV_BAR[T.faction] || SALV_BAR.forge;
    const w = Math.round(T.size[0] * z * 0.62), h = Math.max(4 * dpr, Math.round(z / 6));
    const left = Math.round(x - w / 2 + z * 0.18), top = Math.round(y + (T.size[1] / 2) * z * 0.3);
    const f = Math.max(0, Math.min(1, e.salv / SALVAGE_TIME));
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.fillRect(left - 1, top - 1, w + 2, h + 2);
    ctx.fillStyle = 'rgba(40,44,52,0.92)';
    ctx.fillRect(left, top, w, h);
    ctx.fillStyle = col;
    ctx.fillRect(left, top, Math.round(w * f), h);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(left, top, Math.round(w * f), Math.max(1, h >> 2));
    // the tag: seconds left, readable on any ground
    const fs = Math.max(9 * dpr, Math.round(z * 0.34));
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const txt = String(Math.ceil(e.salv / TPS));
    const tw = Math.max(fs * 1.25, ctx.measureText(txt).width + fs * 0.6), th = fs * 1.2;
    const tx = left - tw / 2 - 2 * dpr, ty = top + h / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(Math.round(tx - tw / 2), Math.round(ty - th / 2), Math.round(tw), Math.round(th));
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeRect(Math.round(tx - tw / 2) + 0.5, Math.round(ty - th / 2) + 0.5, Math.round(tw) - 1, Math.round(th) - 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(txt, tx, ty + 0.5);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }

  drawGhost(ctx, gh, cx, cy, z) {
    const T = TYPES[gh.type];
    const [w, h] = T.size;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const ok = gh.tileOk ? gh.tileOk(gh.tx + x, gh.ty + y) : gh.ok;
        ctx.fillStyle = !ok ? 'rgba(255,60,60,0.38)' : gh.wall ? 'rgba(255,150,40,0.34)' : 'rgba(80,255,120,0.28)';
        ctx.fillRect((gh.tx + x - cx) * z + 1, (gh.ty + y - cy) * z + 1, z - 2, z - 2);
      }
    ctx.globalAlpha = 0.6;
    drawBuilding(ctx, { t: gh.type, done: true, owner: gh.owner, hp: 1, prog: 0, queue: [], x: 0, y: 0 }, (gh.tx + w / 2 - cx) * z, (gh.ty + h / 2 - cy) * z, z, gh.color, T, this.time);
    ctx.globalAlpha = 1;
    // the touch placement: an outline round the whole ghost, red while it cannot be built (docs/TOUCH.md 2.5)
    if (gh.outline || (gh.wall && gh.ok)) {
      ctx.lineWidth = Math.max(2, z / 14) * (gh.flash ? 2 : 1);
      ctx.strokeStyle = !gh.ok || gh.flash ? '#ff4040' : gh.wall ? '#ff9a2e' : 'rgba(93,255,134,0.9)';
      ctx.strokeRect((gh.tx - cx) * z, (gh.ty - cy) * z, w * z, h * z);
    }
    // the wall-in warning (client only): this spot would cut the main base off from the rest of the map
    if (gh.wall && gh.ok) {
      const dpr = this.dpr || 1;
      const fs = Math.round(12 * dpr);
      ctx.font = `700 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const txt = 'This blocks your base exit';
      const tw = ctx.measureText(txt).width + fs, th = fs * 1.7;
      const mx = (gh.tx + w / 2 - cx) * z, my = (gh.ty - cy) * z - th / 2 - 4 * dpr;
      ctx.fillStyle = 'rgba(20,12,4,0.86)';
      ctx.fillRect(Math.round(mx - tw / 2), Math.round(my - th / 2), Math.round(tw), Math.round(th));
      ctx.strokeStyle = '#ff9a2e';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.strokeRect(Math.round(mx - tw / 2) + 0.5, Math.round(my - th / 2) + 0.5, Math.round(tw) - 1, Math.round(th) - 1);
      ctx.fillStyle = '#ffd7a8';
      ctx.fillText(txt, mx, my + 0.5);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }
  }

  // ------------------------------------------------------------- entities
  /** a ground unit standing on a tile of its owner's structure: only workers can (sim/path.js seatView) */
  inOwnStructure(e) {
    if (!e.orders || TYPES[e.t].air) return false;
    const P = this.game.P, tx = Math.floor(e.x / TILE), ty = Math.floor(e.y / TILE);
    return tx >= 0 && ty >= 0 && tx < P.w && ty < P.h && P.own[ty * P.w + tx] === e.owner;
  }
  drawEntity(ctx, e, x, y, z, now) {
    const T = TYPES[e.t];
    if (T.kind === 'resource') return drawResource(ctx, e, x, y, z, now);
    const color = this.game.players[e.owner].color;
    if (T.kind === 'building') {
      // a Lumen structure being recalled fades over the last 40% of the countdown
      if (e.salv && T.faction === 'lumen' && e.salv < SALVAGE_TIME * 0.4) {
        ctx.globalAlpha = 0.3 + (0.7 * e.salv) / (SALVAGE_TIME * 0.4);
        drawBuilding(ctx, e, x, y, z, color, T, now, this.facing.get(e.id));
        ctx.globalAlpha = 1;
        return;
      }
      // a Thornkin structure being reabsorbed sinks into the ground over the last 40%
      if (e.salv && T.faction === 'thorn' && e.salv < SALVAGE_TIME * 0.4) {
        const k = 0.72 + (0.28 * e.salv) / (SALVAGE_TIME * 0.4), base = y + (T.size[1] / 2) * z * 0.8;
        ctx.save();
        ctx.translate(x, base); ctx.scale(0.9 + 0.1 * k, k); ctx.translate(-x, -base);
        drawBuilding(ctx, e, x, y, z, color, T, now, this.facing.get(e.id));
        ctx.restore();
        return;
      }
      return drawBuilding(ctx, e, x, y, z, color, T, now, this.facing.get(e.id));
    }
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
    // a worker passing through its own structure is drawn over it, see-through, so it reads as inside
    const through = this.inOwnStructure(e);
    if (through) ctx.globalAlpha = 0.55;
    drawUnit(ctx, e, T, x, y, this.zu || z, color, ang, now, moving);
    if (through) ctx.globalAlpha = 1;
  }
}
