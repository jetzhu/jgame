// Canvas 2D renderer: terrain (chunk cache), resources, structures, units, effects, fog, selection, placement ghost.
// Reads the simulation; never mutates it. Positions are interpolated between ticks with `alpha`.
import { TYPES, FACTIONS } from '../sim/data.js';
import { TILE } from '../sim/math.js';

const CHUNK = 32; // tiles per terrain chunk
const TS = 24; // terrain cache px per tile
const THEMES = {
  duel: { ground: [92, 62, 48], ground2: [120, 78, 56], rock: [58, 44, 40], rockTop: [104, 84, 74], water: [255, 112, 32], water2: [255, 196, 64], lava: true },
  crossing: { ground: [74, 76, 72], ground2: [96, 98, 90], rock: [44, 46, 48], rockTop: [118, 120, 118], water: [32, 92, 120], water2: [70, 150, 170] },
  winds: { ground: [104, 98, 64], ground2: [128, 120, 78], rock: [70, 64, 50], rockTop: [150, 140, 108], water: [28, 84, 132], water2: [64, 140, 190] },
};

// deterministic per-tile noise (client only; floats are fine here)
function hash2(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const rgb = (c, k = 1) => `rgb(${Math.max(0, Math.min(255, c[0] * k)) | 0},${Math.max(0, Math.min(255, c[1] * k)) | 0},${Math.max(0, Math.min(255, c[2] * k)) | 0})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex, k) {
  return rgb(hexToRgb(hex), k);
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.chunks = new Map();
    this.fx = [];
    this.facing = new Map();
    this.decals = [];
    this.mapId = null;
    this.time = 0;
  }

  setGame(game) {
    this.game = game;
    this.chunks.clear();
    this.fx = [];
    this.decals = [];
    this.facing.clear();
    this.mapId = game.map.id;
    this.theme = THEMES[game.map.id] || THEMES.crossing;
    this.minimapBase = this.buildMinimapBase();
  }

  // ------------------------------------------------------------- terrain
  terrainAt(x, y) {
    const m = this.game.map;
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) return 1;
    return m.tiles[y * m.w + x];
  }

  buildChunk(cx, cy) {
    const m = this.game.map;
    const th = this.theme;
    const c = document.createElement('canvas');
    c.width = CHUNK * TS; c.height = CHUNK * TS;
    const g = c.getContext('2d');
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    // ground with noise
    const img = g.createImageData(c.width, c.height);
    const d = img.data;
    for (let py = 0; py < c.height; py++) {
      for (let px = 0; px < c.width; px++) {
        const wx = x0 + px / TS, wy = y0 + py / TS;
        const n = vnoise(wx * 0.35, wy * 0.35, 1) * 0.6 + vnoise(wx * 1.3, wy * 1.3, 2) * 0.3 + vnoise(wx * 5, wy * 5, 3) * 0.1;
        const col = mix(th.ground, th.ground2, n);
        const speck = hash2(Math.floor(wx * 8), Math.floor(wy * 8), 9) > 0.985 ? 0.75 : 1;
        const i = (py * c.width + px) * 4;
        d[i] = col[0] * speck; d[i + 1] = col[1] * speck; d[i + 2] = col[2] * speck; d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // small craters / pebbles for texture
    for (let ty = 0; ty < CHUNK; ty++)
      for (let tx = 0; tx < CHUNK; tx++) {
        const wx = x0 + tx, wy = y0 + ty;
        if (this.terrainAt(wx, wy) !== 0) continue;
        const r = hash2(wx, wy, 5);
        if (r > 0.93) {
          g.fillStyle = rgb(th.ground, 0.78);
          g.beginPath();
          g.ellipse((tx + hash2(wx, wy, 6)) * TS, (ty + hash2(wx, wy, 7)) * TS, TS * 0.25, TS * 0.16, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = rgb(th.ground2, 1.1);
          g.fillRect((tx + hash2(wx, wy, 6)) * TS - 2, (ty + hash2(wx, wy, 7)) * TS - TS * 0.17, 4, 2);
        }
      }
    // water / lava
    for (let pass = 0; pass < 2; pass++)
      for (let ty = -1; ty <= CHUNK; ty++)
        for (let tx = -1; tx <= CHUNK; tx++) {
          const wx = x0 + tx, wy = y0 + ty;
          if (this.terrainAt(wx, wy) !== 2) continue;
          const px = tx * TS + TS / 2, py = ty * TS + TS / 2;
          g.fillStyle = pass === 0 ? rgb(th.water, th.lava ? 0.55 : 0.6) : rgb(th.water);
          g.beginPath();
          g.arc(px, py, TS * (pass === 0 ? 0.95 : 0.72), 0, Math.PI * 2);
          g.fill();
        }
    for (let ty = 0; ty < CHUNK; ty++)
      for (let tx = 0; tx < CHUNK; tx++) {
        const wx = x0 + tx, wy = y0 + ty;
        if (this.terrainAt(wx, wy) !== 2) continue;
        if (hash2(wx, wy, 11) > 0.7) {
          g.fillStyle = rgb(th.water2, 1);
          g.globalAlpha = 0.5;
          g.fillRect(tx * TS + hash2(wx, wy, 12) * TS * 0.6, ty * TS + hash2(wx, wy, 13) * TS, TS * 0.4, 2);
          g.globalAlpha = 1;
        }
      }
    // rocks: union of jittered discs; shadow, body, highlight
    const rocks = [];
    for (let ty = -2; ty < CHUNK + 2; ty++)
      for (let tx = -2; tx < CHUNK + 2; tx++) {
        const wx = x0 + tx, wy = y0 + ty;
        if (this.terrainAt(wx, wy) !== 1 || wx < 0 || wy < 0 || wx >= m.w || wy >= m.h) continue;
        rocks.push([tx * TS + TS / 2 + (hash2(wx, wy, 21) - 0.5) * TS * 0.3, ty * TS + TS / 2 + (hash2(wx, wy, 22) - 0.5) * TS * 0.3, TS * (0.68 + hash2(wx, wy, 23) * 0.18), wx, wy]);
      }
    const layer = (dx, dy, rk, color) => {
      g.fillStyle = color;
      g.beginPath();
      for (const [x, y, r] of rocks) { g.moveTo(x + dx + r * rk, y + dy); g.arc(x + dx, y + dy, r * rk, 0, Math.PI * 2); }
      g.fill();
    };
    layer(4, 7, 1.02, 'rgba(0,0,0,0.35)');
    layer(0, 3, 1, rgb(th.rock, 0.8));
    layer(0, 0, 0.92, rgb(th.rock));
    layer(-1, -2, 0.7, rgb(mix(th.rock, th.rockTop, 0.55)));
    for (const [x, y, r, wx, wy] of rocks) {
      if (hash2(wx, wy, 24) > 0.6) {
        g.fillStyle = rgb(th.rockTop, 1);
        g.beginPath();
        g.ellipse(x - r * 0.2, y - r * 0.35, r * 0.28, r * 0.16, -0.4, 0, Math.PI * 2);
        g.fill();
      }
    }
    // map edge darkening
    return c;
  }

  chunk(cx, cy) {
    const k = cy * 1000 + cx;
    let c = this.chunks.get(k);
    if (!c) { c = this.buildChunk(cx, cy); this.chunks.set(k, c); }
    return c;
  }

  buildMinimapBase() {
    const m = this.game.map, th = this.theme;
    const c = document.createElement('canvas');
    c.width = m.w; c.height = m.h;
    const g = c.getContext('2d');
    const img = g.createImageData(m.w, m.h);
    for (let i = 0; i < m.w * m.h; i++) {
      const t = m.tiles[i];
      const col = t === 1 ? mix(th.rock, th.rockTop, 0.4) : t === 2 ? th.water : mix(th.ground, th.ground2, 0.5);
      img.data[i * 4] = col[0]; img.data[i * 4 + 1] = col[1]; img.data[i * 4 + 2] = col[2]; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ------------------------------------------------------------- events -> effects
  addEvents(events, isVisible, now) {
    for (const ev of events) {
      if (ev.k === 'shot') {
        if (!isVisible(ev.x, ev.y) && !isVisible(ev.tx, ev.ty)) continue;
        this.facing.set(ev.id, Math.atan2(ev.ty - ev.y, ev.tx - ev.x));
        const dur = ev.fx === 'shell' ? 380 : ev.fx === 'spit' ? 260 : ev.fx === 'beam' || ev.fx === 'arc' ? 180 : ev.fx === 'bite' ? 160 : 110;
        this.fx.push({ k: ev.fx, x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, t0: now, dur, owner: ev.owner, splash: ev.splash, seed: Math.random() });
      } else if (ev.k === 'death') {
        if (!isVisible(ev.x, ev.y)) continue;
        const big = ev.building ? 2.2 : (TYPES[ev.t].radius || 80) / 90;
        const fac = TYPES[ev.t].faction;
        this.fx.push({ k: 'boom', x: ev.x, y: ev.y, t0: now, dur: ev.building ? 900 : 500, big, fac, parts: makeParts(ev.building ? 26 : 10) });
        if (ev.building || big > 1.3) this.decals.push({ x: ev.x, y: ev.y, r: big * 0.6, t0: now });
        if (this.decals.length > 60) this.decals.shift();
      } else if (ev.k === 'built' || ev.k === 'trained') {
        if (!isVisible(ev.x, ev.y)) continue;
        this.fx.push({ k: 'ring', x: ev.x, y: ev.y, t0: now, dur: 500, r: ev.k === 'built' ? 2.2 : 0.8 });
      } else if (ev.k === 'click') {
        this.fx.push({ k: 'click', x: ev.x, y: ev.y, t0: now, dur: 420, color: ev.color });
      }
    }
    if (this.fx.length > 900) this.fx.splice(0, this.fx.length - 900);
  }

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
    // lava glow animation
    if (this.theme.lava) {
      ctx.globalAlpha = 0.12 + 0.08 * Math.sin(now / 600);
      ctx.fillStyle = '#ffcc55';
      for (let ty = Math.max(0, Math.floor(cy)); ty < Math.min(m.h, cy + tilesH + 1); ty++)
        for (let tx = Math.max(0, Math.floor(cx)); tx < Math.min(m.w, cx + tilesW + 1); tx++)
          if (m.tiles[ty * m.w + tx] === 2) ctx.fillRect((tx - cx) * z, (ty - cy) * z, z + 1, z + 1);
      ctx.globalAlpha = 1;
    }
    const S = (wx) => (wx / TILE - cx) * z; // world sub-tile x -> screen
    const Sy = (wy) => (wy / TILE - cy) * z;
    // scorch decals
    for (const d of this.decals) {
      const age = (now - d.t0) / 30000;
      if (age > 1) continue;
      ctx.globalAlpha = 0.45 * (1 - age);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(S(d.x), Sy(d.y), d.r * z * 1.2, d.r * z * 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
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
        this.drawBuilding(ctx, { t: g.t, x: g.x, y: g.y, done: true, owner: g.owner, hp: 1, prog: 0, queue: [] }, S(g.x), Sy(g.y), z, game.players[g.owner].color, T);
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
    // ground effects
    this.drawFx(ctx, S, Sy, z, now, false);
    // air units: shadow + body raised
    for (const [e, x, y] of air) {
      const T = TYPES[e.t];
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(S(x) + z * 0.25, Sy(y) + z * 0.55, (T.radius / TILE) * z, (T.radius / TILE) * z * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [e, x, y] of air) this.drawEntity(ctx, e, S(x), Sy(y) - z * 0.5, z, now);
    this.drawFx(ctx, S, Sy, z, now, true);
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
    this.fx = this.fx.filter((f) => now - f.t0 < f.dur);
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
    this.drawBuilding(ctx, { t: gh.type, done: true, owner: gh.owner, hp: 1, prog: 0, queue: [], x: 0, y: 0 }, (gh.tx + w / 2 - cx) * z, (gh.ty + h / 2 - cy) * z, z, gh.color, T);
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------- entities
  drawEntity(ctx, e, x, y, z, now) {
    const T = TYPES[e.t];
    if (T.kind === 'resource') return this.drawResource(ctx, e, x, y, z, now);
    const color = this.game.players[e.owner].color;
    if (T.kind === 'building') return this.drawBuilding(ctx, e, x, y, z, color, T);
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

  drawResource(ctx, e, x, y, z, now) {
    if (e.t === 'ore') {
      const amt = e.amount / 1500;
      const n = 3 + Math.round(amt * 3);
      for (let i = 0; i < n; i++) {
        const a = hash2(e.id, i, 1) * Math.PI * 2, r = hash2(e.id, i, 2) * 0.28 * z;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * 0.7;
        const s = (0.22 + hash2(e.id, i, 3) * 0.16) * z;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath(); ctx.ellipse(px + s * 0.3, py + s * 0.5, s, s * 0.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#9a5a1e';
        poly(ctx, px, py, s, 5, hash2(e.id, i, 4) * 3);
        ctx.fill();
        ctx.fillStyle = '#f0a03a';
        poly(ctx, px - s * 0.15, py - s * 0.2, s * 0.6, 5, hash2(e.id, i, 5) * 3);
        ctx.fill();
        ctx.fillStyle = '#ffe08a';
        ctx.fillRect(px - s * 0.3, py - s * 0.45, s * 0.25, s * 0.18);
      }
    } else {
      // flux vent: dark crater with green glow and drifting vapour
      ctx.fillStyle = '#1c2a1e';
      ctx.beginPath(); ctx.ellipse(x, y, z * 0.95, z * 0.75, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0d150f'; ctx.lineWidth = z * 0.12; ctx.stroke();
      if (!e.link) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, z * 0.7);
        g.addColorStop(0, e.amount > 0 ? 'rgba(120,255,140,0.95)' : 'rgba(60,80,60,0.5)');
        g.addColorStop(1, 'rgba(40,120,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(x, y, z * 0.7, z * 0.55, 0, 0, Math.PI * 2); ctx.fill();
        if (e.amount > 0) {
          for (let i = 0; i < 3; i++) {
            const t = ((now / 1600 + i / 3 + hash2(e.id, i, 1)) % 1);
            ctx.globalAlpha = 0.35 * (1 - t);
            ctx.fillStyle = '#9dffb0';
            ctx.beginPath(); ctx.arc(x + Math.sin(t * 5 + i) * z * 0.2, y - t * z * 1.4, z * (0.15 + t * 0.3), 0, Math.PI * 2); ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  drawBuilding(ctx, e, x, y, z, color, T) {
    const fac = T.faction;
    const w = T.size[0] * z, h = T.size[1] * z;
    const done = e.done;
    const p = done ? 1 : e.prog / T.time;
    ctx.save();
    ctx.translate(x, y);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-w / 2 + z * 0.15, -h / 2 + z * 0.25, w, h);
    if (!done) ctx.globalAlpha *= 0.55 + 0.45 * p;
    if (fac === 'forge') drawForgeBuilding(ctx, T, w, h, z, color, e, this.time);
    else if (fac === 'thorn') drawThornBuilding(ctx, T, w, h, z, color, e, this.time);
    else drawLumenBuilding(ctx, T, w, h, z, color, e, this.time);
    if (!done) {
      // construction scaffold
      ctx.globalAlpha = 1;
      ctx.strokeStyle = fac === 'lumen' ? 'rgba(160,240,255,0.8)' : fac === 'thorn' ? 'rgba(170,230,120,0.7)' : 'rgba(255,210,90,0.8)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-w / 2, -h / 2, w, h * (1 - p));
    }
    // production indicator
    if (done && e.queue && e.queue.length) {
      const q = TYPES[e.queue[0]];
      const f = e.qprog / q.time;
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w / 2 - z * 0.35, -h / 2 + z * 0.35, z * 0.22, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawFx(ctx, S, Sy, z, now, airPass) {
    for (const f of this.fx) {
      const t = (now - f.t0) / f.dur;
      if (t < 0 || t > 1) continue;
      const x0 = S(f.x), y0 = Sy(f.y), x1 = S(f.tx), y1 = Sy(f.ty);
      if (airPass) {
        if (f.k === 'boom') drawBoom(ctx, f, x0, y0, z, t);
        if (f.k === 'ring') {
          ctx.strokeStyle = `rgba(200,255,220,${1 - t})`;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x0, y0, f.r * z * (0.4 + t * 0.8), 0, Math.PI * 2); ctx.stroke();
        }
        if (f.k === 'click') {
          ctx.strokeStyle = f.color || '#5dff86';
          ctx.globalAlpha = 1 - t;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(x0, y0, z * 0.5 * (1 - t * 0.6), z * 0.3 * (1 - t * 0.6), 0, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        continue;
      }
      const col = this.game.players[f.owner] ? this.game.players[f.owner].color : '#fff';
      switch (f.k) {
        case 'bullet': {
          const k = Math.min(1, t * 1.6);
          ctx.strokeStyle = '#fff3b0';
          ctx.lineWidth = 2;
          ctx.globalAlpha = 1 - t;
          ctx.beginPath();
          ctx.moveTo(x0 + (x1 - x0) * Math.max(0, k - 0.35), y0 + (y1 - y0) * Math.max(0, k - 0.35));
          ctx.lineTo(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k);
          ctx.stroke();
          ctx.fillStyle = '#ffe680';
          if (t < 0.3) { ctx.beginPath(); ctx.arc(x0, y0, z * 0.12, 0, Math.PI * 2); ctx.fill(); }
          ctx.globalAlpha = 1;
          break;
        }
        case 'cannon': {
          ctx.strokeStyle = '#ffcf6a'; ctx.lineWidth = 3.5; ctx.globalAlpha = 1 - t;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          ctx.fillStyle = '#fff1c0';
          ctx.beginPath(); ctx.arc(x1, y1, z * 0.35 * (1 - t), 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
          break;
        }
        case 'shell':
        case 'spit': {
          const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * z * (f.k === 'shell' ? 1.4 : 0.6);
          ctx.fillStyle = f.k === 'shell' ? '#3a3a3a' : '#9dff4a';
          ctx.beginPath(); ctx.arc(px, py, z * (f.k === 'shell' ? 0.13 : 0.12), 0, Math.PI * 2); ctx.fill();
          if (t > 0.85) {
            ctx.fillStyle = f.k === 'shell' ? 'rgba(255,170,60,0.8)' : 'rgba(150,255,80,0.7)';
            const rr = (f.splash ? f.splash / TILE : 0.35) * z * (t - 0.85) * 6;
            ctx.beginPath(); ctx.arc(x1, y1, rr, 0, Math.PI * 2); ctx.fill();
          }
          break;
        }
        case 'beam': {
          ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.globalAlpha = (1 - t) * 0.5;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          ctx.strokeStyle = '#eaffff'; ctx.lineWidth = 1.5; ctx.globalAlpha = 1 - t;
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'arc': {
          ctx.strokeStyle = '#b8f4ff'; ctx.lineWidth = 2; ctx.globalAlpha = 1 - t;
          ctx.beginPath(); ctx.moveTo(x0, y0);
          for (let i = 1; i < 6; i++) {
            const k = i / 6;
            ctx.lineTo(x0 + (x1 - x0) * k + (hash2(i, f.seed * 1000 | 0, 1) - 0.5) * z * 0.6, y0 + (y1 - y0) * k + (hash2(i, f.seed * 1000 | 0, 2) - 0.5) * z * 0.6);
          }
          ctx.lineTo(x1, y1); ctx.stroke();
          ctx.beginPath(); ctx.arc(x1, y1, (f.splash / TILE) * z * t, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'bite': {
          ctx.strokeStyle = '#ffd0d0'; ctx.lineWidth = 2; ctx.globalAlpha = 1 - t;
          for (let i = -1; i <= 1; i++) {
            ctx.beginPath();
            ctx.moveTo(x1 - z * 0.25 + i * 4, y1 - z * 0.25);
            ctx.lineTo(x1 + z * 0.25 + i * 4, y1 + z * 0.25);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          break;
        }
        default:
      }
    }
  }
}

function makeParts(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push([Math.random() * Math.PI * 2, 0.4 + Math.random(), Math.random()]);
  return out;
}

function drawBoom(ctx, f, x, y, z, t) {
  const r = f.big * z;
  const fac = f.fac;
  const core = fac === 'thorn' ? '160,255,90' : fac === 'lumen' ? '160,230,255' : '255,190,80';
  ctx.fillStyle = `rgba(${core},${(1 - t) * 0.8})`;
  ctx.beginPath(); ctx.arc(x, y, r * (0.3 + t * 0.9), 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 0.9 - t * 3)})`;
  ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `rgba(${fac === 'forge' ? '60,50,45' : core},${(1 - t) * 0.9})`;
  for (const [a, s, k] of f.parts) {
    const d = r * s * t * 1.6;
    ctx.fillRect(x + Math.cos(a) * d - 2, y + Math.sin(a) * d - 2 - Math.sin(t * Math.PI) * r * k * 0.6, 3 + k * 3, 3 + k * 3);
  }
  if (t < 0.6) {
    ctx.fillStyle = `rgba(30,30,30,${0.35 * (1 - t)})`;
    ctx.beginPath(); ctx.arc(x + r * 0.2, y - r * t, r * (0.4 + t), 0, Math.PI * 2); ctx.fill();
  }
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function poly(ctx, x, y, r, n, rot = 0, squash = 1) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * squash;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

// ================================================================== unit art (original vector designs)
function drawUnit(ctx, e, T, x, y, z, color, ang, now, moving) {
  const r = (T.radius / TILE) * z;
  ctx.save();
  ctx.translate(x, y);
  if (!T.air) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(r * 0.15, r * 0.3, r * 1.05, r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
  }
  const bob = moving ? Math.sin(now / 90 + e.id) : 0;
  const fn = UNIT_ART[e.t];
  if (fn) fn(ctx, r, color, ang, now, bob, e, z);
  else { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); }
  // carried resource
  if (e.carry) {
    ctx.fillStyle = e.carryKind === 1 ? '#f0a03a' : '#7dff8e';
    ctx.beginPath(); ctx.arc(-Math.cos(ang) * r * 0.9, -Math.sin(ang) * r * 0.9, r * 0.38, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

const UNIT_ART = {
  // ---------- Forge Union: angular plates, hazard yellow, steel ----------
  f_worker(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    ctx.fillStyle = '#555c66'; ctx.fillRect(-r * 0.9, -r * 0.75, r * 1.5, r * 1.5);
    ctx.fillStyle = c; ctx.fillRect(-r * 0.7, -r * 0.55, r * 1.1, r * 1.1);
    ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.arc(r * 0.05, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c8ccd2'; ctx.lineWidth = r * 0.25;
    ctx.beginPath(); ctx.moveTo(r * 0.3, r * 0.5); ctx.lineTo(r * 1.2, r * (0.5 + bob * 0.1)); ctx.stroke();
  },
  f_rifle(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    ctx.fillStyle = '#3d434b'; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.8, r, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 0.6, r * 0.82, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.arc(r * 0.1, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#20252b'; ctx.fillRect(r * 0.2, r * 0.25, r * 1.25, r * 0.22);
  },
  f_gren(ctx, r, c, ang) {
    ctx.rotate(ang);
    ctx.fillStyle = '#3d434b'; ctx.fillRect(-r * 0.8, -r * 0.9, r * 1.5, r * 1.8);
    ctx.fillStyle = c; ctx.fillRect(-r * 0.62, -r * 0.72, r * 1.15, r * 1.44);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(-r * 0.62, -r * 0.1, r * 1.15, r * 0.2);
    ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(r * 0.1, -r * 0.62, r * 1.2, r * 0.42);
  },
  f_walker(ctx, r, c, ang, now, bob) {
    // legs
    ctx.save(); ctx.rotate(ang);
    ctx.strokeStyle = '#2a2f36'; ctx.lineWidth = r * 0.28;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(0, s * r * 0.4); ctx.lineTo(r * 0.55 * bob * s, s * r * 1.0); ctx.stroke();
    }
    ctx.fillStyle = '#4a515b'; poly(ctx, 0, 0, r * 0.95, 6, Math.PI / 6); ctx.fill();
    ctx.fillStyle = c; poly(ctx, 0, 0, r * 0.72, 6, Math.PI / 6); ctx.fill();
    ctx.fillStyle = '#ffd23a';
    ctx.fillRect(-r * 0.7, -r * 0.08, r * 0.3, r * 0.16);
    ctx.fillStyle = '#b8c0ca'; ctx.fillRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);
    ctx.fillStyle = '#1e2329'; ctx.fillRect(r * 0.2, -r * 0.14, r * 1.35, r * 0.28);
    ctx.restore();
  },
  f_hawk(ctx, r, c, ang, now) {
    ctx.rotate(ang);
    ctx.fillStyle = '#4a515b';
    ctx.beginPath(); ctx.moveTo(r * 1.1, 0); ctx.lineTo(-r * 0.6, -r * 0.55); ctx.lineTo(-r * 1.2, -r * 0.2); ctx.lineTo(-r * 1.2, r * 0.2); ctx.lineTo(-r * 0.6, r * 0.55); ctx.closePath(); ctx.fill();
    ctx.fillStyle = c; ctx.fillRect(-r * 0.5, -r * 0.3, r * 1.0, r * 0.6);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(r * 0.4, -r * 0.12, r * 0.4, r * 0.24);
    ctx.strokeStyle = 'rgba(220,230,240,0.6)'; ctx.lineWidth = r * 0.12;
    const a = now / 40;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3); ctx.lineTo(-Math.cos(a) * r * 1.3, -Math.sin(a) * r * 1.3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(Math.cos(a + 1.57) * r * 1.3, Math.sin(a + 1.57) * r * 1.3); ctx.lineTo(-Math.cos(a + 1.57) * r * 1.3, -Math.sin(a + 1.57) * r * 1.3); ctx.stroke();
  },
  // ---------- Thornkin: round bodies, spikes, organic greens ----------
  t_worker(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    for (let i = 2; i >= 0; i--) {
      ctx.fillStyle = i === 0 ? c : '#6b5a3a';
      ctx.beginPath(); ctx.arc(-i * r * 0.55 + bob * 0.08 * r * i, 0, r * (0.62 - i * 0.1), 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#e8f0a0'; ctx.beginPath(); ctx.arc(r * 0.35, -r * 0.2, r * 0.12, 0, Math.PI * 2); ctx.arc(r * 0.35, r * 0.2, r * 0.12, 0, Math.PI * 2); ctx.fill();
  },
  t_skitter(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    ctx.strokeStyle = '#3d3020'; ctx.lineWidth = r * 0.16;
    for (let i = -1; i <= 1; i++) for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(i * r * 0.35, 0); ctx.lineTo(i * r * 0.35 + bob * r * 0.2 * s, s * r * 1.05); ctx.stroke();
    }
    ctx.fillStyle = '#5c4a2c'; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.95, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 0.6, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e6e0c8';
    ctx.beginPath(); ctx.moveTo(r * 0.8, -r * 0.25); ctx.lineTo(r * 1.35, -r * 0.4); ctx.lineTo(r * 0.85, -r * 0.05); ctx.fill();
    ctx.beginPath(); ctx.moveTo(r * 0.8, r * 0.25); ctx.lineTo(r * 1.35, r * 0.4); ctx.lineTo(r * 0.85, r * 0.05); ctx.fill();
  },
  t_spitter(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    ctx.fillStyle = '#4e5a2a'; ctx.beginPath(); ctx.arc(-r * 0.25, 0, r * 0.85, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#a6e04a'; ctx.beginPath(); ctx.arc(-r * 0.4, 0, r * 0.5 + bob * r * 0.04, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(r * 0.45, 0, r * 0.5, r * 0.38, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#20250f'; ctx.beginPath(); ctx.arc(r * 0.9, 0, r * 0.14, 0, Math.PI * 2); ctx.fill();
    spikes(ctx, -r * 0.25, 0, r * 0.85, 7, '#d8d0a8', r * 0.3);
  },
  t_ravager(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    spikes(ctx, 0, 0, r * 0.95, 11, '#e6dcb8', r * 0.35);
    ctx.fillStyle = '#4a3a24'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 0.72, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6b5434'; ctx.beginPath(); ctx.arc(r * 0.6, 0, r * 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#efe6c8'; ctx.lineWidth = r * 0.16;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(r * 0.7, s * r * 0.3); ctx.quadraticCurveTo(r * 1.4, s * r * (0.7 + bob * 0.15), r * 1.25, s * r * 0.05); ctx.stroke();
    }
  },
  t_wasp(ctx, r, c, ang, now) {
    ctx.rotate(ang);
    const flap = Math.sin(now / 30) * 0.35;
    ctx.fillStyle = 'rgba(220,255,200,0.45)';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(0, s * r * 0.6, r * 0.75, r * (0.45 + flap * 0.4), s * 0.4, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#3a2e1a'; ctx.beginPath(); ctx.ellipse(-r * 0.3, 0, r * 0.75, r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(-r * 0.45, 0, r * 0.45, r * 0.25, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5a4a2a'; ctx.beginPath(); ctx.arc(r * 0.55, 0, r * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8e0b0'; ctx.beginPath(); ctx.moveTo(-r * 1.0, 0); ctx.lineTo(-r * 1.4, -r * 0.1); ctx.lineTo(-r * 1.4, r * 0.1); ctx.fill();
  },
  // ---------- Lumen Accord: crystal facets, glow ----------
  l_worker(ctx, r, c, ang, now) {
    glow(ctx, 0, 0, r * 1.4, c);
    ctx.rotate(now / 600);
    ctx.fillStyle = '#e8fbff'; poly(ctx, 0, 0, r * 0.8, 4, 0); ctx.fill();
    ctx.fillStyle = c; poly(ctx, 0, 0, r * 0.5, 4, 0); ctx.fill();
  },
  l_warden(ctx, r, c, ang, now) {
    glow(ctx, 0, 0, r * 1.2, c);
    ctx.rotate(ang);
    ctx.fillStyle = '#cfefff'; poly(ctx, 0, 0, r * 0.95, 6, 0); ctx.fill();
    ctx.fillStyle = c; poly(ctx, 0, 0, r * 0.65, 6, 0); ctx.fill();
    ctx.fillStyle = '#ffffff'; poly(ctx, -r * 0.1, -r * 0.1, r * 0.25, 6, 0); ctx.fill();
    ctx.strokeStyle = '#eaffff'; ctx.lineWidth = r * 0.14;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.15, -0.7, 0.7); ctx.stroke();
  },
  l_lancer(ctx, r, c, ang, now) {
    glow(ctx, 0, 0, r * 1.2, c);
    ctx.rotate(ang);
    ctx.fillStyle = '#d8f4ff';
    ctx.beginPath(); ctx.moveTo(r * 1.3, 0); ctx.lineTo(0, -r * 0.6); ctx.lineTo(-r * 0.9, 0); ctx.lineTo(0, r * 0.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(r * 0.8, 0); ctx.lineTo(0, -r * 0.35); ctx.lineTo(-r * 0.55, 0); ctx.lineTo(0, r * 0.35); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(r * 1.2, 0, r * 0.14 + Math.sin(now / 120) * r * 0.04, 0, Math.PI * 2); ctx.fill();
  },
  l_strider(ctx, r, c, ang, now, bob) {
    glow(ctx, 0, 0, r * 1.3, c);
    ctx.rotate(ang);
    ctx.strokeStyle = '#a8d8ea'; ctx.lineWidth = r * 0.14;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * (1.05 + bob * 0.08), Math.sin(a) * r * (1.05 + bob * 0.08)); ctx.stroke();
    }
    ctx.fillStyle = '#d8f4ff'; poly(ctx, 0, 0, r * 0.75, 3, 0); ctx.fill();
    ctx.fillStyle = c; poly(ctx, 0, 0, r * 0.5, 3, 0); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, r * 0.2 + Math.sin(now / 150) * r * 0.05, 0, Math.PI * 2); ctx.fill();
  },
  l_glider(ctx, r, c, ang, now) {
    glow(ctx, 0, 0, r * 1.3, c);
    ctx.rotate(ang);
    ctx.fillStyle = '#d8f4ff';
    ctx.beginPath(); ctx.moveTo(r * 1.2, 0); ctx.lineTo(-r * 0.9, -r * 1.05); ctx.lineTo(-r * 0.45, 0); ctx.lineTo(-r * 0.9, r * 1.05); ctx.closePath(); ctx.fill();
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(r * 0.7, 0); ctx.lineTo(-r * 0.6, -r * 0.6); ctx.lineTo(-r * 0.3, 0); ctx.lineTo(-r * 0.6, r * 0.6); ctx.closePath(); ctx.fill();
  },
};

function spikes(ctx, x, y, r, n, col, len) {
  ctx.fillStyle = col;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a - 0.18) * r, y + Math.sin(a - 0.18) * r);
    ctx.lineTo(x + Math.cos(a) * (r + len), y + Math.sin(a) * (r + len));
    ctx.lineTo(x + Math.cos(a + 0.18) * r, y + Math.sin(a + 0.18) * r);
    ctx.fill();
  }
}

function glow(ctx, x, y, r, c) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.5);
  g.addColorStop(0, 'rgba(200,250,255,0.35)');
  g.addColorStop(1, 'rgba(200,250,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r * 1.5, 0, Math.PI * 2); ctx.fill();
}

// ================================================================== building art
function drawForgeBuilding(ctx, T, w, h, z, c, e, now) {
  const id = T.id;
  // base slab
  ctx.fillStyle = '#3a4048'; ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.fillStyle = '#545c66'; ctx.fillRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
  // hazard stripes on the bottom edge
  ctx.save();
  ctx.beginPath(); ctx.rect(-w / 2 + 3, h / 2 - z * 0.3, w - 6, z * 0.22); ctx.clip();
  for (let x = -w / 2; x < w / 2; x += z * 0.4) {
    ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.moveTo(x, h / 2); ctx.lineTo(x + z * 0.2, h / 2); ctx.lineTo(x + z * 0.4, h / 2 - z * 0.3); ctx.lineTo(x + z * 0.2, h / 2 - z * 0.3); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = c;
  if (id === 'f_hub') {
    ctx.fillRect(-w * 0.32, -h * 0.32, w * 0.64, h * 0.5);
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(-w * 0.2, -h * 0.22, w * 0.4, h * 0.3);
    ctx.fillStyle = '#9fd8ff'; ctx.fillRect(-w * 0.16, -h * 0.18, w * 0.32, h * 0.08);
    ctx.fillStyle = '#b8c0ca'; ctx.beginPath(); ctx.arc(w * 0.32, -h * 0.32, z * 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e8eef4'; ctx.lineWidth = 2;
    const a = now / 700;
    ctx.beginPath(); ctx.moveTo(w * 0.32, -h * 0.32); ctx.lineTo(w * 0.32 + Math.cos(a) * z * 0.6, -h * 0.32 + Math.sin(a) * z * 0.6); ctx.stroke();
  } else if (id === 'f_supply') {
    ctx.fillRect(-w * 0.35, -h * 0.35, w * 0.7, h * 0.5);
    ctx.fillStyle = '#9fd8ff';
    for (let i = 0; i < 3; i++) ctx.fillRect(-w * 0.28 + i * w * 0.2, -h * 0.25, w * 0.12, h * 0.1);
  } else if (id === 'f_extract') {
    ctx.fillStyle = '#2a2f36'; ctx.beginPath(); ctx.arc(0, 0, w * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, w * 0.26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7dff8e'; ctx.beginPath(); ctx.arc(0, 0, w * 0.1, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'f_barracks') {
    ctx.fillRect(-w * 0.38, -h * 0.38, w * 0.76, h * 0.25);
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(-w * 0.18, -h * 0.05, w * 0.36, h * 0.35);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(-w * 0.18, -h * 0.05, w * 0.36, h * 0.05);
  } else if (id === 'f_armory') {
    ctx.fillRect(-w * 0.38, -h * 0.35, w * 0.4, h * 0.6);
    ctx.fillStyle = '#b8c0ca'; ctx.fillRect(w * 0.08, -h * 0.3, w * 0.28, h * 0.5);
    ctx.fillStyle = '#ff7a3a'; ctx.fillRect(w * 0.12, -h * 0.05, w * 0.2, h * 0.08);
  } else if (id === 'f_foundry') {
    ctx.fillRect(-w * 0.38, -h * 0.38, w * 0.5, h * 0.5);
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(w * 0.18, -h * 0.4, w * 0.14, h * 0.45);
    ctx.fillStyle = `rgba(255,140,60,${0.5 + 0.3 * Math.sin(now / 200)})`; ctx.fillRect(-w * 0.3, -h * 0.05, w * 0.34, h * 0.1);
    ctx.fillStyle = 'rgba(80,80,80,0.5)'; ctx.beginPath(); ctx.arc(w * 0.25, -h * 0.45 - ((now / 30) % 10), z * 0.25, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'f_airstrip') {
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(-w * 0.12, -h * 0.42, w * 0.24, h * 0.84);
    ctx.fillStyle = '#e8eef4'; for (let i = 0; i < 4; i++) ctx.fillRect(-w * 0.02, -h * 0.38 + i * h * 0.2, w * 0.04, h * 0.1);
    ctx.fillStyle = c; ctx.fillRect(-w * 0.42, -h * 0.4, w * 0.25, h * 0.35);
  } else if (id === 'f_turret') {
    ctx.fillStyle = '#2a2f36'; ctx.beginPath(); ctx.arc(0, 0, w * 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, w * 0.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1e2329';
    const a = e.id ? (now / 1500 + e.id) : 0;
    ctx.save(); ctx.rotate(a); ctx.fillRect(0, -w * 0.06, w * 0.45, w * 0.12); ctx.restore();
  }
}

function drawThornBuilding(ctx, T, w, h, z, c, e, now) {
  const id = T.id;
  const pulse = 1 + Math.sin(now / 500 + (e.id || 0)) * 0.025;
  // creep-like organic base
  ctx.fillStyle = '#3a3020';
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.55, h * 0.55, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a4a2e';
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.48 * pulse, h * 0.48 * pulse, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = c;
  if (id === 't_hub') {
    ctx.beginPath(); ctx.ellipse(0, -h * 0.05, w * 0.32 * pulse, h * 0.3 * pulse, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#a8e04a'; ctx.beginPath(); ctx.arc(0, -h * 0.05, w * 0.12 * pulse, 0, Math.PI * 2); ctx.fill();
    spikes(ctx, 0, 0, w * 0.45, 12, '#e6dcb8', z * 0.4);
  } else if (id === 't_supply') {
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(Math.cos(i * 2.1) * w * 0.18, Math.sin(i * 2.1) * h * 0.18, w * 0.18 * pulse, 0, Math.PI * 2); ctx.fill(); }
  } else if (id === 't_extract') {
    ctx.beginPath(); ctx.arc(0, 0, w * 0.3 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7dff8e'; ctx.beginPath(); ctx.arc(0, 0, w * 0.12, 0, Math.PI * 2); ctx.fill();
  } else if (id === 't_den' || id === 't_pit') {
    ctx.beginPath(); ctx.ellipse(-w * 0.1, 0, w * 0.3, h * 0.26, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#20180c'; ctx.beginPath(); ctx.ellipse(w * 0.12, h * 0.05, w * 0.15, h * 0.12, 0, 0, Math.PI * 2); ctx.fill();
    spikes(ctx, 0, 0, w * 0.42, id === 't_pit' ? 10 : 6, id === 't_pit' ? '#f2ecd8' : '#cfc49a', z * 0.35);
  } else if (id === 't_pool') {
    ctx.fillStyle = '#2e5a2a'; ctx.beginPath(); ctx.ellipse(0, 0, w * 0.35, h * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(w * 0.1, -h * 0.05, w * 0.1 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9dff8e'; ctx.globalAlpha *= 0.6; ctx.beginPath(); ctx.arc(-w * 0.12, h * 0.05, w * 0.07, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha /= 0.6;
  } else if (id === 't_spire') {
    ctx.beginPath(); ctx.moveTo(0, -h * 0.45); ctx.lineTo(w * 0.22, h * 0.25); ctx.lineTo(-w * 0.22, h * 0.25); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a8e04a'; ctx.beginPath(); ctx.arc(0, -h * 0.1, w * 0.07, 0, Math.PI * 2); ctx.fill();
  } else if (id === 't_spine') {
    ctx.beginPath(); ctx.arc(0, 0, w * 0.28, 0, Math.PI * 2); ctx.fill();
    spikes(ctx, 0, 0, w * 0.26, 8, '#f2ecd8', w * 0.25);
  }
}

function drawLumenBuilding(ctx, T, w, h, z, c, e, now) {
  const id = T.id;
  // radiant platform
  ctx.fillStyle = '#2a3440';
  poly(ctx, 0, 0, Math.max(w, h) * 0.6, 8, Math.PI / 8, h / w);
  ctx.fill();
  ctx.fillStyle = '#3e4c5c';
  poly(ctx, 0, 0, Math.max(w, h) * 0.52, 8, Math.PI / 8, h / w);
  ctx.fill();
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) * 0.5);
  g.addColorStop(0, `rgba(190,245,255,${0.25 + 0.1 * Math.sin(now / 400 + (e.id || 0))})`);
  g.addColorStop(1, 'rgba(190,245,255,0)');
  ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h);
  const crystal = (x, y, s, col) => {
    ctx.fillStyle = '#e8fbff'; ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.5, y); ctx.lineTo(x, y + s * 0.45); ctx.lineTo(x - s * 0.5, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y - s * 0.7); ctx.lineTo(x + s * 0.3, y); ctx.lineTo(x, y + s * 0.3); ctx.lineTo(x - s * 0.3, y); ctx.closePath(); ctx.fill();
  };
  if (id === 'l_hub') { crystal(0, -h * 0.05, h * 0.42, c); crystal(-w * 0.3, h * 0.12, h * 0.2, c); crystal(w * 0.3, h * 0.12, h * 0.2, c); }
  else if (id === 'l_supply') { const fl = Math.sin(now / 500 + (e.id || 0)) * z * 0.08; crystal(0, fl, h * 0.42, c); }
  else if (id === 'l_extract') { ctx.fillStyle = '#7dff8e'; ctx.beginPath(); ctx.arc(0, 0, w * 0.12, 0, Math.PI * 2); ctx.fill(); crystal(-w * 0.22, 0, h * 0.28, c); crystal(w * 0.22, 0, h * 0.28, c); }
  else if (id === 'l_sanctum') { crystal(-w * 0.18, 0, h * 0.35, c); crystal(w * 0.18, 0, h * 0.35, c); ctx.strokeStyle = '#eaffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, h * 0.05, w * 0.12, 0, Math.PI * 2); ctx.stroke(); }
  else if (id === 'l_archive') { for (let i = -1; i <= 1; i++) crystal(i * w * 0.25, 0, h * 0.3, c); }
  else if (id === 'l_resonator') { crystal(0, 0, h * 0.4, c); ctx.strokeStyle = 'rgba(234,255,255,0.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, w * 0.32 + Math.sin(now / 300) * 2, 0, Math.PI * 2); ctx.stroke(); }
  else if (id === 'l_skyloom') { ctx.save(); ctx.rotate(now / 2000); for (let i = 0; i < 3; i++) { ctx.rotate((Math.PI * 2) / 3); crystal(0, -h * 0.22, h * 0.22, c); } ctx.restore(); }
  else if (id === 'l_obelisk') { crystal(0, -h * 0.05, h * 0.48, c); }
}

export { shade };

// ================================================================== icons for the HUD
const iconCache = new Map();
/** data URL of an icon for a type in a colour (cached) */
export function iconURL(typeId, color, size = 64) {
  const key = `${typeId}|${color}|${size}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const T = TYPES[typeId];
  if (T.kind === 'unit') {
    const z = (size * 0.36) / (T.radius / TILE);
    drawUnit(ctx, { id: 1, t: typeId, carry: 0 }, T, size / 2, size / 2 + (T.air ? size * 0.02 : 0), z, color, -Math.PI / 2, 0, false);
  } else if (T.kind === 'building') {
    const z = (size * 0.78) / Math.max(T.size[0], T.size[1]);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    const w = T.size[0] * z, h = T.size[1] * z;
    const fake = { id: 0, done: true, queue: [] };
    if (T.faction === 'forge') drawForgeBuilding(ctx, T, w, h, z, color, fake, 0);
    else if (T.faction === 'thorn') drawThornBuilding(ctx, T, w, h, z, color, fake, 0);
    else drawLumenBuilding(ctx, T, w, h, z, color, fake, 0);
    ctx.restore();
  }
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}
