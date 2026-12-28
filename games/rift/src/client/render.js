// Canvas 2D renderer: frame orchestration (layers, selection, bars, rally, fog, ghost).
// Art lives in terrain.js (ground), art.js (units, structures, resources, icons) and fx.js (effects).
// Reads the simulation; never mutates it. Positions are interpolated between ticks with `alpha`.
import { TYPES, SALVAGE_TIME } from '../sim/data.js';
import { TILE, TPS } from '../sim/math.js';
import { CHUNK, THEMES, buildChunk, buildChunkPiece, newChunkCanvas, buildMinimapBase, drawTerrainAnim, shade } from './terrain.js';
import { drawUnit, drawBuilding, drawResource, drawAirShadow, drawTeamRing, prewarmUnits, lerpAngle, iconURL, actionIconURL, FAR_ZOOM } from './art.js';
import { zBucket, newFrame } from './art-kit.js';
import { pulseDots, CELL } from '../sim/game.js';

// far zoom: units are drawn larger (up to 1.35x at the farthest zoom) so their shapes still read
export const unitBoost = (z) => (z < 26 ? Math.min(1.35, 1 + (26 - z) / 34) : 1);
import { Effects } from './fx.js';
import { ringTiles, sightTiles, detectTiles, sightCentre, knownTowers, ringLayers, drawRings, unionArcs, MAX_RINGS, SIGHT_MAX } from './ranges.js';
import { drawRoutes } from './routes.js';
import { govBadge, govCog } from './govart.js';
import { govState } from './govview.js';
import { drawStatuses, drawCasts, drawAim, ringSprite, ENERGY_BAR, waypointOf } from './casting.js';
import { drawZones, drawHits } from './siege.js';
import { isSettled } from '../sim/abilities.js';
import { input } from './input-mode.js';
import { seenBy, lyingLow, revealed, shimmerAlpha, RING_MS } from './veilview.js';
import { shimmerSprite, veilMark, revealRing, blitCentre } from './veilart.js';
import { goalMark } from './goalart.js';
export { shade, iconURL, actionIconURL };

// Terrain chunks are built in idle time in PIECE x PIECE tile pieces. A chunk needed on screen before that is shown
// at once from a quick first pass at DRAFT_TS px per tile (about 1/16 of the work, scaled up as it is drawn), and
// its full version is built off screen in small DPIECE pieces and swapped in when complete. Writing into the canvas
// on screen instead cost a copy of its whole backing store per frame in Chrome's software canvas (about 2-3 ms).
// The pieces run in idle time, and inside frames from a budget of REFINE_MS per frame: a frame runs a piece only
// when the budget it has saved up covers the piece's estimated cost (a running average of the last ones), and the
// savings are capped at one frame's share or one piece, so frames pay at most REFINE_MS each on average and about
// one piece at a time. Frames refine only the drafts the player can see (on screen and explored); the rest wait for
// idle time.
const PIECE = 8, DPIECE = 2, DRAFT_TS = 6, REFINE_MS = 3;
// how far past the drawing margin a damaged structure still gets its smoke drawn (sub-tiles): smoke rises up to
// about 5 tiles and drifts right with the wind
const SMOKE_LEFT = 4 * TILE, SMOKE_BELOW = 5 * TILE;

/** the salvage countdown bar: torch amber (Forge), sap green (Thornkin), crystal teal (Lumen) */
/** the ring layers when the caller gives none (the gallery): everything on */
const ALL_LAYERS = ringLayers();
const SALV_BAR = { forge: '#ffb347', thorn: '#b9e24c', lumen: '#7ff0ff' };

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.chunks = new Map();
    this.drafts = new Map(); // chunks shown from the quick first pass: key -> the full build's progress {k, cx, cy, c, i, n}
    this.refineCredit = 0; // ms of in-frame refinement saved up (see REFINE_MS)
    this.pieceMs = 1; // running estimate of one in-frame refinement piece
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
    this.drafts.clear();
    this.partial = this.parked = this.wanted = this.seenVis = null;
    this.refineCredit = 0;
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
    if (!c) {
      // not built yet: a quick first pass now (a full chunk took up to a second at game start on the volcanic and
      // industrial maps); the full one is built off screen piece by piece (refine())
      c = buildChunk(this.game, this.theme, cx, cy, DRAFT_TS);
      let d = null;
      for (const p of [this.partial, this.parked]) {
        if (!p || p.k !== k) continue;
        // idle building had started on this chunk: go on in its canvas from its last finished row of pieces, in
        // small pieces (the started row is redone)
        const rows = Math.floor(p.i / (CHUNK / p.n));
        d = { k, cx, cy, c: p.c, i: rows * (p.n / DPIECE) * (CHUNK / DPIECE), n: DPIECE };
        if (p === this.partial) this.partial = d; else this.parked = null;
      }
      this.chunks.set(k, c);
      this.drafts.set(k, d || { k, cx, cy, c: null, i: 0, n: DPIECE });
    }
    return c;
  }

  /** one piece of terrain work, false when there is nothing left. Without `only` (idle time): the chunk in progress,
   *  else the drafts on screen first (those `wanted` last frame before the others), then unbuilt chunks nearest the
   *  camera; a chunk built off screen is set aside (parked) while drafts wait, and resumed after them. With `only`
   *  (inside a frame): only drafts it accepts, nearest the camera first. A draft keeps its progress when left; it is
   *  built in its own canvas (off screen) and replaces the quick pass when its last piece is done. */
  refine(cam, only = null) {
    const need = (k) => !this.chunks.has(k) || this.drafts.has(k);
    const isDraft = (p) => this.drafts.get(p.k) === p;
    let p = this.partial;
    const fits = p && need(p.k) && (only ? isDraft(p) && only(p.k) : isDraft(p) || !this.drafts.size);
    if (!fits) {
      if (p && !isDraft(p) && need(p.k)) this.parked = p; // an off-screen chunk being built: resume it later
      p = this.partial = null;
      if (!only && !this.drafts.size && this.parked) {
        p = this.parked; this.parked = null;
        if (!need(p.k)) p = null;
      }
      if (!p) {
        const m = this.game.map, nx = Math.ceil(m.w / CHUNK), ny = Math.ceil(m.h / CHUNK);
        const ccx = (cam.x + 20) / CHUNK, ccy = (cam.y + 12) / CHUNK;
        const wanted = this.wanted;
        let best = -1, bd = Infinity;
        const consider = (k) => {
          const x = k % 1000, y = Math.floor(k / 1000);
          const draft = this.drafts.has(k);
          const d = (x + 0.5 - ccx) ** 2 + (y + 0.5 - ccy) ** 2 - (draft ? (wanted && wanted(k) ? 2e6 : 1e6) : 0);
          if (d < bd) { bd = d; best = k; }
        };
        if (only) { for (const k of this.drafts.keys()) if (only(k)) consider(k); }
        else for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (need(y * 1000 + x)) consider(y * 1000 + x);
        if (best < 0) return false;
        p = this.drafts.get(best) || { k: best, cx: best % 1000, cy: Math.floor(best / 1000), c: newChunkCanvas(), i: 0, n: PIECE };
      }
      this.partial = p;
    }
    const per = CHUNK / p.n;
    if (!p.c) p.c = newChunkCanvas(); // a draft's full canvas, made when its first piece is built
    buildChunkPiece(this.game, this.theme, p.c, p.cx, p.cy, (p.i % per) * p.n, Math.floor(p.i / per) * p.n, p.n);
    if (++p.i >= per * per) { this.chunks.set(p.k, p.c); this.drafts.delete(p.k); this.partial = null; }
    return true;
  }

  /** inside a frame: refine the drafts the player can see from the saved-up budget (see REFINE_MS) */
  refineInFrame(cam, only) {
    this.wanted = only;
    this.refineCredit = Math.min(this.refineCredit + REFINE_MS, Math.max(REFINE_MS, this.pieceMs));
    while (this.refineCredit >= this.pieceMs) {
      const t0 = performance.now();
      if (!this.refine(cam, only)) break;
      const dt = performance.now() - t0;
      this.refineCredit -= dt;
      this.pieceMs += (dt - this.pieceMs) * 0.25;
    }
  }

  /** build the terrain chunks not yet seen (and refine the quick first passes) in idle time, so panning never
   *  hitches; as many pieces per idle callback as fit, so no idle task is long */
  prebuild(cam) {
    if (this.prebuilding || typeof requestIdleCallback !== 'function') return;
    const m = this.game.map, nx = Math.ceil(m.w / CHUNK), ny = Math.ceil(m.h / CHUNK);
    if (this.chunks.size >= nx * ny && !this.drafts.size) return;
    this.prebuilding = true;
    const game = this.game;
    requestIdleCallback((dl) => {
      this.prebuilding = false;
      if (this.game !== game) return;
      while (this.refine(cam) && dl.timeRemaining() > 6);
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
   * view = { cam:{x,y,zoom}, alpha, seat, sel:Set, hover, box, ghost:{type,tx,ty,ok,wall,danger}, vision, now, showAll,
   *   rings (ranges.js ringLayers), peek (id whose range ring shows: hover or the touch info card), altRings, towers }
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
    this.seat = view.seat;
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
    if (this.drafts.size) {
      // quick first passes the player can see (on screen, explored): sharpen them a little every frame, whether or
      // not frames leave idle time; terrain under the black shroud waits for idle time
      const vis = view.vision, all = view.showAll || !vis || vis.all;
      if (this.seenVis !== vis) { this.seenVis = vis; this.seenChunks = new Set(); }
      const seen = this.seenChunks;
      this.refineInFrame(view.cam, (k) => {
        const x = k % 1000, y = Math.floor(k / 1000);
        if (x < c0x || x > c1x || y < c0y || y > c1y) return false;
        if (all || seen.has(k)) return true;
        const x1 = Math.min(m.w, (x + 1) * CHUNK), y1 = Math.min(m.h, (y + 1) * CHUNK);
        for (let ty = y * CHUNK; ty < y1; ty++) for (let tx = x * CHUNK, i = ty * m.w + tx; tx < x1; tx++, i++)
          if (vis.explored[i]) { seen.add(k); return true; }
        return false;
      });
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
    // damaged structures and vehicles just off screen to the left or below: not drawn, but their smoke rises and
    // drifts (up and downwind, to the right) into the view
    const amb = [];
    // Lie low (H1, veil.js; Deep Tier only): enemies hidden from this seat in a tile it sees shimmer; units just out of
    // hiding get a dashed ring (the reveal watch)
    const deep = game.tech === 'deep';
    const shimmer = [], watch = [];
    const vst = deep ? this.veilState || (this.veilState = new Map()) : null; // id -> hidden last frame (revealed)
    for (const e of ents) {
      if (e.dead || e.inside) continue;
      const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
      const off = x < minX || x > maxX || y < minY || y > maxY;
      let smoke = false;
      if (off && !view.sel.has(e.id)) {
        if (x < minX - SMOKE_LEFT || x > maxX || y < minY || y > maxY + SMOKE_BELOW || e.owner < 0) continue;
        const T = TYPES[e.t];
        if (!(e.hp < T.hp * 0.6 && (T.kind === 'building' ? e.done : T.tags.includes('mech')))) continue;
        smoke = true;
      }
      const T = TYPES[e.t];
      if (T.kind === 'resource') {
        if (!view.showAll && !vis.exploredAt(e.x, e.y)) continue;
      } else if (e.owner !== view.seat && !visibleAt(e.x, e.y)) {
        if (!(view.allies && view.allies.has(e.owner))) continue;
      }
      // (a unit that was hidden last frame stays watched after it moved out: moving sets neither field)
      if (deep && (e.stillSince || e.unveilUntil || (vst.size && vst.get(e.id) === true)) && !view.showAll && e.owner !== view.seat && !(view.allies && view.allies.has(e.owner))) {
        watch.push(e);
        if (!seenBy(game, e, view.seat)) { if (!off) shimmer.push([e, x, y]); continue; }
      }
      (smoke ? amb : off ? offSel : T.air ? air : ground).push([e, x, y]);
    }
    if (deep && (watch.length || vst.size)) {
      for (const id of revealed(game, view.seat, watch, visibleAt, vst)) (this.veilRings ||= []).push({ id, t0: now });
    }
    const zu = z * unitBoost(z / dpr) ; // unit drawing scale
    const zb = zBucket(zu);
    // once the zoom has settled on a new step (300 ms), pre-render every player's units for it in idle time
    // far zoom (under FAR_ZOOM css px per tile): units take their team-washed far look
    const far = z / dpr < FAR_ZOOM;
    const zk = far ? -zb : zb;
    if (zk !== this.seenZb) { this.seenZb = zk; this.seenZbT = performance.now(); }
    else if (zk !== this.warmZb && performance.now() - this.seenZbT > 300) { this.warmZb = zk; prewarmUnits(game.players, zu, far); }
    this.zu = zu;
    this.far = far;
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
    const rings = this.rangeRings(view, ground.concat(air, offSel), S, Sy, z, W, H);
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
    // Deep Tier siege (siege.js, M6): brambles over the structures (a patch on a tower would hide under its sprite)
    // and under the units that stand in them
    let zonesAt = game.zones.length ? ground.findIndex((g) => TYPES[g[0].t].kind === 'unit') : -2;
    if (zonesAt === -1) zonesAt = ground.length;
    for (let i = 0; i < ground.length; i++) {
      if (i === zonesAt) drawZones(ctx, game, view, S, Sy, z, visibleAt, minX, maxX, minY, maxY);
      const [e, x, y] = ground[i];
      // your own (or an ally's) unit lying low: drawn at half strength (H1)
      const dim = e.veil && lyingLow(e) && this.ownSide(e, view);
      if (dim) ctx.globalAlpha = 0.5;
      this.drawEntity(ctx, e, S(x), Sy(y), z, now);
      if (dim) ctx.globalAlpha = 1;
    }
    // enemies lying low in a tile this seat sees: a faint cached shimmer, never the unit (H1)
    for (const [e, x, y] of shimmer) {
      // (far zoom: a little larger and stronger, so it still reads among the far looks)
      const d = Math.max((far ? 20 : 16) * dpr, (TYPES[e.t].radius / TILE) * zu * 3);
      ctx.globalAlpha = shimmerAlpha(e.id, now) * (far ? 1.7 : 1);
      blitCentre(ctx, shimmerSprite(d), S(x), Sy(y), d);
    }
    if (shimmer.length) ctx.globalAlpha = 1;
    this.shimmer = shimmer; // (the hover and hold text, play.js pickShimmer)
    if (zonesAt === ground.length) drawZones(ctx, game, view, S, Sy, z, visibleAt, minX, maxX, minY, maxY);
    for (const [e, x, y] of ground) if (this.inOwnStructure(e)) ringOf(e, x, y);
    // ground effects, then ambient effects on visible entities (smoke/fire on damaged structures, ...)
    this.effects.draw(ctx, S, Sy, z, now, false, game.players);
    this.effects.drawAmbient(ctx, amb.length ? ground.concat(amb) : ground, S, Sy, z, now);
    // air units: silhouette shadow on the ground, body raised
    for (const [e, x, y] of air) drawAirShadow(ctx, e, TYPES[e.t], S(x), Sy(y), zu);
    // a large air unit (the air capitals, M7) is drawn at 75 % whenever a ground unit is under its footprint
    // (ADVANCED.md 8.4), so a squad below stays readable
    for (const [e, x, y] of air) {
      const big = TYPES[e.t].limit ? underAir(game, e) : false;
      if (big) ctx.globalAlpha = 0.75;
      this.drawEntity(ctx, e, S(x), Sy(y) - z * 0.5, z, now);
      if (big) ctx.globalAlpha = 1;
    }
    this.effects.draw(ctx, S, Sy, z, now, true, game.players);
    // every drawn entity once more, for the passes below (one list, built once per frame)
    const all = ground.concat(air);
    // Deep Tier casters (casting.js): status overlays, casts winding up, selected aura carriers' radius. Classic
    // games never have them, so they skip the pass
    if (game.tech === 'deep') {
      this.castStat = { statuses: drawStatuses(ctx, all, game, S, Sy, zu, far, z * 0.5), ...drawCasts(ctx, game, all, view, S, Sy, z, visibleAt) };
    }
    // health bars
    for (const [e, x, y] of all) {
      const T = TYPES[e.t];
      if (T.kind === 'resource') continue;
      const show = view.sel.has(e.id) || view.hover === e.id || e.hp < T.hp || (T.shields && e.sh < T.shields) || view.showBars;
      if (show) this.drawBars(ctx, e, T, S(x), Sy(y) - (T.air ? z * 0.5 : 0), z);
      // the mark over your own unit lying low (H1): a half-shut eye above it, readable at far zoom too
      if (e.veil && lyingLow(e) && this.ownSide(e, view)) { const d = Math.max(11 * dpr, z * 0.42); blitCentre(ctx, veilMark(d), S(x) + (T.radius / TILE) * zu * 0.9, Sy(y) - (T.radius / TILE) * zu * 1.1 - d * 0.3, d); }
      if (e.salv) this.drawSalvage(ctx, e, T, S(x), Sy(y), z);
    }
    // the dashed ring of a unit just out of hiding, for 2 s (H1)
    if (this.veilRings && this.veilRings.length) {
      this.veilRings = this.veilRings.filter((r) => now - r.t0 < RING_MS);
      for (const r of this.veilRings) {
        const e = game.byId.get(r.id);
        if (!e || e.dead || !visibleAt(e.x, e.y)) continue;
        const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
        const k = (now - r.t0) / RING_MS, d = Math.max(22 * dpr, (TYPES[e.t].radius / TILE) * zu * 3.4) * (1 + 0.25 * k);
        ctx.globalAlpha = 1 - k * k;
        blitCentre(ctx, revealRing(d), S(x), Sy(y), d);
      }
      ctx.globalAlpha = 1;
    }
    // the markers of delayed hits in flight (siege.js, M6), over the units, selection rings and health bars so a
    // crowd cannot hide them; a bolder stroke at far zoom and with the touch UI (a small screen)
    if (game.tech === 'deep' && game.hits.length) this.castStat.marks = drawHits(ctx, game, view, S, Sy, z, visibleAt, far || z / dpr < 30 || input.touchUI, minX, maxX, minY, maxY);
    // Base Autonomy marks: their own pass, only while some seat has a governed base (every tag needs one), so the
    // bar loop above stays as it was for games without Autonomy
    if (game.players.some((p) => p.govs)) {
      for (const [e, x, y] of all) {
        if (!e.gov || e.owner < 0 || !(view.showAll || e.owner === view.seat || (view.allies && view.allies.has(e.owner)))) continue;
        const T = TYPES[e.t];
        const show = view.sel.has(e.id) || view.hover === e.id || e.hp < T.hp || (T.shields && e.sh < T.shields) || view.showBars;
        this.drawGov(ctx, e, T, S(x), Sy(y) - (T.air ? z * 0.5 : 0), z, show, view);
      }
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
          if (!waypointOf(o)) continue;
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
            if (!waypointOf(o)) continue;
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
    // patrol routes and guard tethers over the fog (docs/AUTOMATION.md 2.6): own and allied only, so a forgotten
    // patrol in the dark still shows
    this.routeStat = drawRoutes(ctx, game, { seat: view.seat, sel: view.sel, allies: view.allies, all: !!view.allRoutes, nums: !!view.wpNums, dpr, now, showAll: !!view.showAll, alpha: a, w: W, h: H }, S, Sy);
    // Rift Pulse markers over the fog, only where the side cannot see (there the real thing is drawn)
    this.pulseStat.map = view.showAll ? 0 : this.drawPulse(ctx, view, S, Sy, minX, maxX, minY, maxY, now);
    // a Chapter 2 battle's goal marks over the fog (goalart.js): no goal, no work
    this.goalStat = game.goal ? this.drawGoalMarks(ctx, game, all, S, Sy, z, minX, maxX, minY, maxY) : 0;
    this.drawVignette(ctx, W, H);
    for (const g of rings) g.arcs = drawRings(ctx, g.circles, g.style, 'line', g.arcs);
    // the dead zone of a selected weapon with a minimum range (docs/ADVANCED.md 8.4; Deep Tier siege, M6): a dashed
    // inner ring from the cached ring sprite, at most 24 (a box over a siege line)
    if (view.sel.size && game.tech === 'deep') {
      let dz = 0;
      for (const [e, x, y] of all) {
        if (dz >= 24 || !view.sel.has(e.id) || e.owner !== view.seat) continue;
        const w = (e.T || TYPES[e.t]).weapon;
        if (!w || !w.min) continue;
        ctx.globalAlpha = 0.8;
        const c = ringSprite('#ffd0a0', ((w.min + TYPES[e.t].radius) / TILE) * z, true, 0);
        ctx.drawImage(c, Math.round(S(x) - c.width / 2), Math.round(Sy(y) - c.height / 2));
        ctx.globalAlpha = 1;
        dz++;
      }
    }
    this.rangeStat = { groups: rings.length, rings: rings.reduce((n, g) => n + g.circles.length, 0), arcs: rings.reduce((n, g) => n + (g.arcs ? g.arcs.length : 0), 0), keys: Object.fromEntries(rings.map((g) => [g.key, g.circles.length])) };
    // an armed cast's aim over the fog (casting.js): the area, the caster's range and the units it would affect
    if (view.aim) drawAim(ctx, view.aim.aim, view.aim.x, view.aim.y, S, Sy, z, zu, view.aim.pinned);
    // placement ghost
    if (view.ghost) this.drawGhost(ctx, view.ghost, cx, cy, z);
    this.ghostStat = view.ghost ? { ok: !!view.ghost.ok, wall: !!view.ghost.wall, danger: !!view.ghost.danger } : null;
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
   * A Chapter 2 battle's goal marks (docs/CHAPTER2.md 7.1; C4 review: the tips and radio say "marked", and the minimap
   * alone is ~100 px on a phone): the minimap's shapes as a cached badge above each goal entity, over the fog. Drawn
   * where the entity is drawn this frame (yours, or a foe you see); a structure, which never moves, also where it is not
   * (in the fog, seen or not: the briefing names it, as on the minimap); a target unit out of sight gets none here (the
   * minimap keeps its last-seen spot). Returns how many were drawn.
   */
  drawGoalMarks(ctx, game, all, S, Sy, z, minX, maxX, minY, maxY) {
    const goal = game.goal;
    if (this.goalIds !== goal) { this.goalIds = goal; this.goalRole = new Map([...goal.tids.map((id) => [id, false]), ...goal.gids.map((id) => [id, true])]); }
    const role = this.goalRole;
    if (!role.size) return 0;
    const dpr = this.dpr || 1, zu = this.zu || z;
    const d = Math.max(22 * dpr, Math.min(34 * dpr, z * 0.7));
    const drawn = new Set();
    let n = 0;
    const hgt = Math.max(3, Math.round(z / 9)); // drawBars' bar height
    const mark = (e, T, x, y, guard) => {
      // above where drawBars puts the health bar (and a shield bar over it), so the two never overlap
      const barTop = T.size ? y - (T.size[1] / 2 + 0.5) * z - hgt - 4 : y - (T.air ? z * 0.5 : 0) - (T.radius / TILE) * zu - hgt - 6;
      const img = goalMark(d, guard);
      ctx.drawImage(img, Math.round(x - img.width / 2), Math.round(barTop - (T.shields ? hgt + 3 : 0) - img.height - 3 * dpr));
      n++;
    };
    for (const [e, x, y] of all) {
      const guard = role.get(e.id);
      if (guard === undefined || e.dead) continue;
      drawn.add(e.id);
      mark(e, TYPES[e.t], S(x), Sy(y), guard);
    }
    for (const [id, guard] of role) {
      if (drawn.has(id)) continue;
      const e = game.byId.get(id);
      if (!e || e.dead || TYPES[e.t].kind !== 'building') continue;
      if (e.x < minX || e.x > maxX || e.y < minY || e.y > maxY) continue;
      mark(e, TYPES[e.t], S(e.x), Sy(e.y), guard);
    }
    return n;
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
   * The range ring groups of this frame: [{ circles:[{x,y,r}] (screen px), style }], in drawing order (docs/DESIGN.md
   * 4, Range rings). Which layers come from `view.rings` (ranges.js ringLayers, the menu setting):
   * - sight: the selection's sight, one faint thin white outline, first so it lies under the weapon rings (none for a
   *   selection of more than SIGHT_MAX);
   * - detect (Deep Tier): the detection reach of the player's own selected towers, main buildings and casters, or of
   *   all of them while Alt or the Rings toggle is on, one faint dashed lilac outline;
   * - sel: selected units and structures with a ranged weapon (own green, allied blue, enemy red, for a spectator
   *   each player's colour; a structure still being built dashed), one union outline per distinct reach (up to four
   *   per side, then one per side), selected ones off screen included (`list` carries them);
   * - hover: the entity under the mouse or on the open touch info card (`view.peek`), also an enemy structure
   *   remembered in the fog, at the spot it was last seen;
   * - alt: every known tower while Alt or the rail's Rings toggle is on (`view.altRings`);
   * - threat: known enemy towers, faintly, while any structure is placed;
   * - cover and ghost: while a tower is placed, the player's other towers faintly and its own ring at the ghost
   *   (green, orange, red like the ghost; drawn whatever the setting).
   * `view.towers` (ranges.js knownTowers) may be passed in; it is worked out here when it is needed and missing.
   */
  rangeRings(view, list, S, Sy, z, W, H) {
    const L = view.rings || ALL_LAYERS;
    const dpr = this.dpr || 1;
    const lw = Math.max(1.25, 1.5 * dpr);
    const groups = new Map();
    const drawn = new Set(); // ids with a ring already: a hovered or Alt-shown tower that is also selected gets one
    const add = (key, style, x, y, tilesR, id) => {
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { circles: [], ids: [], style }));
      if (g.circles.length < MAX_RINGS) { g.circles.push({ x, y, r: tilesR * z }); g.ids.push(id); }
    };
    // rings that need not reach into the view are left out (the Alt view and the placement over a big map)
    const seen = (x, y, r) => x + r * z > 0 && x - r * z < W && y + r * z > 0 && y - r * z < H;
    const REL = {
      own: { color: '#b4ffc8', fill: 0.06, alpha: 0.85, lw },
      ally: { color: '#9ccfff', fill: 0.05, alpha: 0.8, lw },
      enemy: { color: '#ff6a5e', fill: 0.07, alpha: 0.9, lw },
    };
    // a spectator has no side: each player's rings get that player's colour and are kept apart
    const spect = view.seat < 0;
    const relOf = (o) => (spect ? `p${o}` : o === view.seat ? 'own' : view.allies && view.allies.has(o) ? 'ally' : 'enemy');
    const styleOf = (rel) => REL[rel] || (REL[rel] = { color: this.game.players[+rel.slice(1)].color, fill: 0.06, alpha: 0.85, lw });
    // a lighter look for rings that are not the selection: hover, Alt, a structure remembered in the fog
    const soft = (rel, k) => { const b = styleOf(rel); return { ...b, fill: b.fill * k, alpha: b.alpha * (0.5 + 0.5 * k) }; };
    const siteStyle = (st) => ({ ...st, dash: true, fill: Math.min(st.fill, 0.03), alpha: st.alpha * 0.7 });
    const isSite = (e) => TYPES[e.t].kind === 'building' && !e.done;
    if (view.sel.size && view.sel.size <= SIGHT_MAX && L.sight) {
      // thin, faint and solid: a dotted outline (round caps on short dashes) costs several times as much to raster
      const st = { color: '#ffffff', fill: 0, alpha: 0.34, lw: Math.max(1, dpr) };
      for (const [e, x, y] of list) {
        if (!view.sel.has(e.id)) continue;
        const r = sightTiles(e, !isSite(e));
        // centred where vision.js reveals (the centre of the entity's tile), so it sits on the fog edge
        if (r) add('sight', st, S(sightCentre(e.x)), Sy(sightCentre(e.y)), r, e.id);
      }
    }
    // Deep Tier detection (H1): the reach at which the player's own selected detectors, or with Alt all of them
    // (finished towers and main buildings, the casters' aura), reveal enemies lying low; one faint dashed outline,
    // centred like the sight ring (veil.js measures it from the detector's tile), under the weapon rings
    const tech = this.game.tech;
    if (L.detect && tech === 'deep' && !spect && (view.sel.size || (L.alt && view.altRings))) {
      const st = { color: '#dcc4ff', fill: 0, alpha: 0.55, lw: Math.max(1, dpr), dash: true };
      const det = (e) => {
        if (e.dead || e.owner !== view.seat) return;
        const r = detectTiles(e, tech);
        const x = S(sightCentre(e.x)), y = Sy(sightCentre(e.y));
        if (r && seen(x, y, r)) add('detect', st, x, y, r, e.id);
      };
      if (L.alt && view.altRings) { for (const e of this.game.ents) det(e); }
      else if (L.sel) { for (const [e] of list) if (view.sel.has(e.id)) det(e); }
    }
    if (view.sel.size && L.sel) {
      const sel = new Map();
      for (const [e, x, y] of list) {
        if (!view.sel.has(e.id)) continue;
        const r = ringTiles(e);
        if (!r) continue;
        const rel = relOf(e.owner);
        const site = isSite(e);
        // one outline per reach, so a mixed group shows each distinct reach (a long one does not swallow a short one)
        const key = `${rel}:${site ? 's' : ''}${r.toFixed(2)}`;
        let g = sel.get(key);
        if (!g) sel.set(key, (g = { circles: [], ids: [], style: site ? siteStyle(styleOf(rel)) : styleOf(rel) }));
        if (g.circles.length < MAX_RINGS) { g.circles.push({ x: S(x), y: Sy(y), r: r * z }); g.ids.push(e.id); }
        drawn.add(e.id);
      }
      // a mixed army of many unit types: past four reaches per side the rings merge back into one outline per side
      // (structures still being built keep their own dashed outline)
      const byRel = new Map();
      for (const k of sel.keys()) {
        const [rel, reach] = k.split(':');
        if (reach[0] !== 's') (byRel.get(rel) || byRel.set(rel, []).get(rel)).push(k);
      }
      for (const [rel, keys] of byRel) {
        if (keys.length <= 4) continue;
        // round robin over the reaches, so a cut at MAX_RINGS thins every kind instead of dropping the last ones
        const merged = { circles: [], ids: [], style: styleOf(rel) };
        const parts = keys.map((k) => sel.get(k));
        for (let n = 0; merged.circles.length < MAX_RINGS; n++) {
          let any = false;
          for (const g of parts) {
            if (n >= g.circles.length || merged.circles.length >= MAX_RINGS) continue;
            merged.circles.push(g.circles[n]); merged.ids.push(g.ids[n]); any = true;
          }
          if (!any) break;
        }
        for (const k of keys) sel.delete(k);
        sel.set(rel + ':all', merged);
      }
      for (const [k, g] of sel) groups.set(k, g);
    }
    // the hovered (or inspected) entity: live where it is drawn, or a structure remembered in the fog
    const peek = L.hover && view.peek && !drawn.has(view.peek) ? view.peek : 0;
    if (peek) {
      let hit = null;
      for (const p of list) if (p[0].id === peek) { hit = p; break; }
      const vis = view.vision;
      const mem = !hit && !view.showAll && vis && vis.memory ? vis.memory.get(peek) : null;
      if (hit) {
        const [e, x, y] = hit;
        const r = ringTiles(e);
        if (r) {
          const rel = relOf(e.owner);
          add(`hover:${rel}`, isSite(e) ? siteStyle(soft(rel, 0.8)) : soft(rel, 0.8), S(x), Sy(y), r, e.id);
          drawn.add(e.id);
        }
      } else if (mem && !vis.visibleAt(mem.x, mem.y) && ringTiles(mem.t)) {
        const rel = relOf(mem.owner);
        add(`hover:${rel}:m`, soft(rel, 0.5), S(mem.x), Sy(mem.y), ringTiles(mem.t), peek);
        drawn.add(peek);
      }
    }
    const gh = view.ghost;
    const wantAlt = L.alt && view.altRings;
    const wantThreat = gh && L.threat && !spect;
    let towers = view.towers;
    if (!towers && (wantAlt || wantThreat)) {
      const vis = view.vision;
      towers = knownTowers(this.game, { seat: view.seat, allies: view.allies, all: !!view.showAll || !vis, visibleAt: (x, y) => vis.visibleAt(x, y), memory: vis && vis.memory });
    }
    if (wantAlt && this.game.tech === 'deep') {
      // deployed units (Deep Tier M5: the anchored Jackrig) act as towers while they stand: their rings too, for
      // the ones drawn (seen) now
      for (const [e, x, y] of list) {
        if (drawn.has(e.id) || TYPES[e.t].trainable !== false) continue;
        const r = ringTiles(e);
        const sx = S(x), sy = Sy(y);
        if (!r || !seen(sx, sy, r)) continue;
        const rel = relOf(e.owner);
        add(`alt:${rel}:d`, { ...soft(rel, 0.75), fill: 0, dash: true }, sx, sy, r, e.id);
        drawn.add(e.id);
      }
    }
    if (view.deployPeek && view.sel.size) {
      // the deploy button hovered or held, or D held (M5): each selected mobile unit's deployed reach, dashed
      for (const [e, x, y] of list) {
        if (!view.sel.has(e.id) || e.owner !== view.seat || !TYPES[e.t].mode || TYPES[e.t].trainable === false) continue;
        const r = ringTiles(TYPES[e.t].mode.to);
        if (r) add('deploy', { ...styleOf('own'), dash: true, fill: 0.03 }, S(x), Sy(y), r, e.id);
      }
    }
    if (wantAlt) {
      // every known tower: own, allied, and enemy ones seen or remembered (where they were last seen)
      for (const o of towers) {
        if (drawn.has(o.id)) continue;
        const r = ringTiles(o.t);
        const x = S(o.x), y = Sy(o.y);
        if (!seen(x, y, r)) continue;
        const rel = relOf(o.owner);
        const st = { ...soft(rel, o.mem ? 0.5 : 0.75), fill: 0 }; // outlines only: many big tints cost raster time
        add(`alt:${rel}${o.done ? '' : ':s'}${o.mem ? ':m' : ''}`, o.done ? st : siteStyle(st), x, y, r, o.id);
        drawn.add(o.id);
      }
    }
    if (wantThreat) {
      // any placement: the known enemy towers faintly, so a structure is not put where one already reaches
      for (const o of towers) {
        if (drawn.has(o.id) || relOf(o.owner) !== 'enemy') continue;
        const r = ringTiles(o.t);
        const x = S(o.x), y = Sy(o.y);
        if (!seen(x, y, r)) continue;
        add('threat', { color: '#ff6a5e', fill: 0, alpha: 0.55, lw: Math.max(1, dpr) }, x, y, r, o.id);
        drawn.add(o.id);
      }
    }
    const gr = gh && ringTiles(gh.type);
    if (gr) {
      // the player's own towers (finished or not), so a new one can be spaced to cover what they do not
      if (L.cover) {
        for (const e of this.game.ents) {
          if (e.dead || e.owner !== view.seat || !TYPES[e.t].tags.includes('tower') || drawn.has(e.id)) continue;
          add('cover', { color: '#b4ffc8', fill: 0.035, alpha: 0.45, lw: Math.max(1, dpr) }, S(e.x), Sy(e.y), ringTiles(e), e.id);
        }
      }
      const [w, h] = TYPES[gh.type].size;
      const col = !gh.ok ? '#ff5050' : gh.wall || gh.danger ? '#ff9a2e' : '#b4ffc8';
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
      g.key = key;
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

  /**
   * Base Autonomy marks (docs/AUTOMATION.md 5.7), owner and allies only: a governed hub's badge (level pips, coloured
   * by state) over its top-right corner at every zoom, and its base area as a faint dashed ring while selected; a base
   * unit's cog pip beside its health bar while the bar shows. Cached sprites (govart.js).
   */
  drawGov(ctx, e, T, x, y, z, barShown, view) {
    const dpr = this.dpr || 1;
    if (typeof e.gov === 'object') {
      const st = govState(e);
      if (!st) return;
      const hh = Math.max(9 * dpr, Math.min(16 * dpr, z * 0.42));
      const img = govBadge(st, e.gov.lv, hh);
      const bx = Math.round(x + (T.size[0] / 2) * z - img.width * 0.8), by = Math.round(y - (T.size[1] / 2) * z - img.height * 0.4);
      ctx.drawImage(img, bx, by);
      if (view.sel.has(e.id) && T.sight) {
        const r = T.sight * z;
        ctx.save();
        ctx.setLineDash([6 * dpr, 8 * dpr]);
        ctx.lineWidth = Math.max(1, dpr);
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = '#cfe6ff';
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      return;
    }
    if (!barShown || T.kind !== 'unit') return;
    const far = z / dpr < 20, zu = this.zu || z;
    const d = far ? 7 * dpr : Math.max(9 * dpr, Math.round(z / 5));
    const img = govCog(d);
    const w = Math.max(z * (far ? 0.8 : 0.9), (T.radius / TILE) * zu * (far ? 2 : 2.4));
    const top = y - (T.radius / TILE) * zu - (far ? 2 * dpr : Math.max(3, Math.round(z / 9))) - (far ? 3 : 6);
    ctx.drawImage(img, Math.round(x - w / 2 - img.width - 2), Math.round(top - img.height / 2 + 1));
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
    // energy (Deep Tier casters, docs/ADVANCED.md 8.4): a pale-blue third bar, own units only (a spectator sees all),
    // a tick per 25
    const En = e.T && e.T.energy;
    if (En && (e.owner === this.seat || this.seat < 0)) bar(e.en / En.max, ENERGY_BAR, Math.max(2, hgt - 1), 25, En.max);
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
        ctx.fillStyle = !ok ? 'rgba(255,60,60,0.38)' : gh.wall || gh.danger ? 'rgba(255,150,40,0.34)' : 'rgba(80,255,120,0.28)';
        ctx.fillRect((gh.tx + x - cx) * z + 1, (gh.ty + y - cy) * z + 1, z - 2, z - 2);
      }
    ctx.globalAlpha = 0.6;
    drawBuilding(ctx, { t: gh.type, done: true, owner: gh.owner, hp: 1, prog: 0, queue: [], x: 0, y: 0 }, (gh.tx + w / 2 - cx) * z, (gh.ty + h / 2 - cy) * z, z, gh.color, T, this.time);
    ctx.globalAlpha = 1;
    // the touch placement: an outline round the whole ghost, red while it cannot be built (docs/TOUCH.md 2.5); orange
    // where it would wall the base in or stand inside a known enemy tower's reach
    const warn = gh.ok && (gh.wall || gh.danger);
    if (gh.outline || warn) {
      ctx.lineWidth = Math.max(2, z / 14) * (gh.flash ? 2 : 1);
      ctx.strokeStyle = !gh.ok || gh.flash ? '#ff4040' : warn ? '#ff9a2e' : 'rgba(93,255,134,0.9)';
      ctx.strokeRect((gh.tx - cx) * z, (gh.ty - cy) * z, w * z, h * z);
    }
    // the wall-in warning (client only): this spot would cut the main base off from the rest of the map; else the
    // warning that a known enemy tower reaches it (a hint only: it can be built there)
    if (warn) {
      const dpr = this.dpr || 1;
      const fs = Math.round(12 * dpr);
      ctx.font = `700 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const txt = gh.wall ? 'This blocks your base exit' : 'Inside enemy tower range';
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
  /** e is the viewer's own or an ally's (a spectator sees every side as its own: the hiding marks show for all) */
  ownSide(e, view) { return view.showAll || e.owner === view.seat || !!(view.allies && view.allies.has(e.owner)); }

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
    drawUnit(ctx, e, T, x, y, this.zu || z, color, ang, now, moving, this.far, T.limit > 0 && T.air && isSettled(this.game, e));
    if (through) ctx.globalAlpha = 1;
  }
}

/** a ground unit stands under air unit a's footprint (its radius plus a quarter tile; read from the sim's spatial
 *  hash, the cells round it only) */
function underAir(game, a) {
  const H = game.hash, R = TYPES[a.t].radius + TILE / 4;
  const hit = (o) => !o.dead && o.orders && !TYPES[o.t].air && (o.x - a.x) ** 2 + (o.y - a.y) ** 2 <= (R + TYPES[o.t].radius) ** 2;
  if (!H) return game.ents.some(hit); // (a game that has not stepped yet: the gallery's paused scenes)
  const x0 = Math.max(0, Math.floor((a.x - R - TILE) / CELL)), x1 = Math.min(H.cw - 1, Math.floor((a.x + R + TILE) / CELL));
  const y0 = Math.max(0, Math.floor((a.y - R - TILE) / CELL)), y1 = Math.min(H.ch - 1, Math.floor((a.y + R + TILE) / CELL));
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) for (const o of H.cells[cy * H.cw + cx]) if (hit(o)) return true;
  return false;
}
