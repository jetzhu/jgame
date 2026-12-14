// In-game controller: owns the camera, selection, input modes, control groups and the frame loop.
// Campaign battles (setup.scenario.client present, docs/CAMPAIGN.md 5.4-5.6, 7.2, 8.5) also get: the story director
// (evaluated about four times a second and on every batch of events) feeding the radio panel; client.reveal applied
// to the vision; input flags for the tutorial (this.used); map marks (this.marks: rings with an edge arrow when off
// screen); the end of the battle when the commander's own seat is defeated; and autosave triggers (opts.onSave).
import { TYPES, FACTIONS } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { canPlace } from '../sim/game.js';
import { walkTile } from '../sim/path.js';
import { Renderer, unitBoost } from './render.js';
import { Vision } from './vision.js';
import { Hud } from './hud.js';
import { sfx, blip } from './audio.js';
import { createDirector } from '../campaign/director.js';
import { BANKS, SPEAKERS } from '../campaign/story.js';
import { Radio, TOUCH_STORY_MS } from './comms.js';

const EDGE = 10;
const ZMIN = 14, ZMAX = 56;

export class GameUI {
  /**
   * opts: { onEnd(game, session, info), onMenu(), chat(text),
   *   campaign only: comms ('all' | 'story' | 'off'), storyRestore (director.snapshot() of a resumed battle),
   *   briefing ([[speaker, text]] seeded into the comms log), objectives ([text], the line under the clock),
   *   onSave(reason) (write the battle in progress: 'timer' every 30 s of play, 'pause', 'hidden', 'pagehide'),
   *   onFrame(ui, now) (called every frame after drawing; the tutorial UI hangs off it),
   *   onDecided(game, session, info) (called at once when the battle is decided, ~1.8 s before onEnd: commit the
   *   result there, so a reload or a menu choice in between cannot undo it) }
   * onEnd's and onDecided's info is { eliminated: true } when the commander's seat was defeated while an ally fought on.
   */
  constructor(session, opts) {
    this.session = session;
    this.game = session.game;
    this.seat = session.seat;
    this.opts = opts;
    this.canvas = document.getElementById('game');
    this.renderer = new Renderer(this.canvas);
    this.renderer.setGame(this.game);
    const g = this.game;
    const me = this.seat >= 0 ? g.players[this.seat] : null;
    this.allies = new Set(me ? g.players.filter((p) => p.team === me.team).map((p) => p.seat) : []);
    this.spectator = this.seat < 0;
    this.vision = new Vision(g, this.allies, this.spectator);
    this.hud = new Hud(this);
    this.sel = [];
    this.groups = {};
    this.mode = null;
    this.sub = null;
    this.hover = 0;
    this.box = null;
    this.mouse = { x: -1, y: -1, in: false };
    this.keys = new Set();
    this.pings = [];
    this.lastAlert = null;
    this.lastGroupTap = { n: -1, t: 0 };
    this.cam = { x: 0, y: 0, zoom: 32 };
    this.running = true;
    this.lastVis = 0;
    this.lastFrame = performance.now();
    this.ended = false;
    this.touchBox = false;
    this.used = { pan: false, minimap: false, group1recall: false }; // input flags for the tutorial (7.3)
    this.marks = []; // map marks: { x, y, r (tiles), color } in world sub-tiles; off screen they get an edge arrow
    this.client = (session.setup && session.setup.scenario && session.setup.scenario.client) || null;
    // camera starts on our base
    const startSeat = this.seat >= 0 ? this.seat : (session.watchSeat ?? 0);
    const sp = g.players[startSeat] || g.players[0];
    if (window.innerWidth < 700) this.cam.zoom = 24;
    this.centerOn(sp.startX, sp.startY);
    if (this.client && !this.spectator) this.initCampaign(opts);
    this.vision.update(g);
    this.bind();
    this.hud.refreshCard(true);
    this.hud.updatePanel(true);
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ campaign
  initCampaign(opts) {
    const g = this.game, c = this.client;
    // reveal: discs [tx, ty, r] marked explored at the start; enemy structures in them are remembered
    for (const d of Array.isArray(c.reveal) ? c.reveal : []) {
      const [cx, cy, r] = d;
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++) {
          if (x < 0 || y < 0 || x >= g.map.w || y >= g.map.h || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
          this.vision.explored[y * g.map.w + x] = 1;
        }
      for (const e of g.ents) {
        if (e.dead || e.owner < 0 || this.allies.has(e.owner) || TYPES[e.t].kind !== 'building') continue;
        if ((e.x / TILE - cx) ** 2 + (e.y / TILE - cy) ** 2 <= r * r) this.vision.memory.set(e.id, { t: e.t, x: e.x, y: e.y, owner: e.owner });
      }
    }
    const touch = matchMedia('(pointer: coarse)').matches;
    this.story = createDirector({
      script: c.script || [], seat: c.seat ?? this.seat, seed: g.seed, banks: BANKS, comms: opts.comms || 'all', restore: opts.storyRestore || null,
      storyMinMs: touch ? TOUCH_STORY_MS : 0, // the touch story card stays 12 s (8.5): hold the next line as long
    });
    this.radio = new Radio({ touch, onDismiss: () => this.story.dismiss() });
    this.radio.logLines(opts.briefing || []);
    this.lastStory = 0;
    this.playMs = 0;
    const obj = document.getElementById('objective');
    if (obj) { obj.textContent = (opts.objectives || []).join(' '); obj.hidden = !(opts.objectives || []).length; }
    if (opts.onSave) {
      const hidden = () => { if (document.visibilityState === 'hidden') this.save('hidden'); };
      this.saveHandlers = [['visibilitychange', hidden, document], ['pagehide', () => this.save('pagehide'), window]];
      for (const [ev, fn, t] of this.saveHandlers) t.addEventListener(ev, fn);
    }
  }
  /** The battle is decided: tell the controller now (onDecided); the end screen follows after a pause (onEnd). */
  decided(info) {
    if (!this.opts.onDecided) return;
    try { this.opts.onDecided(this.game, this.session, info); } catch (e) { console.error(e); }
  }
  save(reason) {
    if (!this.opts.onSave || this.ended || this.game.over) return;
    try { this.opts.onSave(reason); } catch { /* the controller's problem; never break the frame loop */ }
  }
  /** Run the director: on every batch of events and about four times a second. */
  runStory(evs, now) {
    if (!this.story) return;
    const out = this.story.update(this.game, evs, (x, y) => this.vision.visibleAt(x, y), now);
    for (const c of out.cmds) this.session.system && this.session.system(c);
    for (const l of out.log) this.radio.log(l);
    for (const l of out.lines) this.showLine(l, now);
  }
  showLine(l, now) {
    this.radio.show(l, now);
    const sp = SPEAKERS[l.speaker];
    blip(sp ? sp.blip : 'forge');
  }
  /** An ad-hoc radio line (the tutorial): queued through the director, so it obeys the same queue. */
  say(line, pri = 'story') {
    if (!this.story) return;
    this.story.say(line, this.animT ?? 0, pri);
  }

  // ------------------------------------------------------------------ helpers
  send(cmd) {
    if (this.spectator) return;
    this.session.send(cmd);
  }
  selected() {
    const out = [];
    for (const id of this.sel) {
      const e = this.game.byId.get(id);
      if (e && !e.dead) out.push(e);
    }
    return out;
  }
  setSelection(ids) {
    this.sel = ids.slice(0, 255);
    this.sub = null;
    if (this.mode && this.mode.k !== 'build') this.mode = null;
    this.hud.refreshCard(true);
    this.hud.updatePanel(true);
  }
  setMode(m) {
    this.mode = m;
    this.canvas.style.cursor = m ? 'crosshair' : '';
    this.hud.refreshCard(true);
  }
  refreshCard() { this.hud.refreshCard(true); }
  centerOn(x, y) {
    const c = this.canvas;
    this.cam.x = x / TILE - c.clientWidth / this.cam.zoom / 2;
    this.cam.y = y / TILE - (c.clientHeight - 150) / this.cam.zoom / 2;
    this.clampCam();
  }
  clampCam() {
    const m = this.game.map;
    const vw = this.canvas.clientWidth / this.cam.zoom, vh = this.canvas.clientHeight / this.cam.zoom;
    this.cam.x = Math.max(-2, Math.min(m.w - vw + 2, this.cam.x));
    this.cam.y = Math.max(-2, Math.min(m.h - vh + 6, this.cam.y));
  }
  toWorld(sx, sy) {
    return [(sx / this.cam.zoom + this.cam.x) * TILE, (sy / this.cam.zoom + this.cam.y) * TILE];
  }
  toScreen(wx, wy) {
    return [(wx / TILE - this.cam.x) * this.cam.zoom, (wy / TILE - this.cam.y) * this.cam.zoom];
  }
  isVisibleEnt(e) {
    if (e.owner === this.seat || this.allies.has(e.owner)) return true;
    if (TYPES[e.t].kind === 'resource') return this.vision.exploredAt(e.x, e.y);
    return this.vision.visibleAt(e.x, e.y);
  }
  /** entity under screen point (units first, then structures/resources) */
  pick(sx, sy) {
    const [wx, wy] = this.toWorld(sx, sy);
    let best = null, bd = Infinity;
    for (const e of this.game.ents) {
      if (e.dead || e.inside || !this.isVisibleEnt(e)) continue;
      const T = TYPES[e.t];
      if (T.size) {
        const hw = (T.size[0] * TILE) / 2, hh = (T.size[1] * TILE) / 2;
        if (Math.abs(wx - e.x) <= hw && Math.abs(wy - e.y) <= hh) {
          // units beat structures, structures beat the resource under them (an extractor covers its vent exactly)
          const d = (T.kind === 'resource' ? 2e9 : 1e9) + Math.abs(wx - e.x) + Math.abs(wy - e.y);
          if (d < bd) { bd = d; best = e; }
        }
      } else {
        const ey = T.air ? e.y - TILE / 2 : e.y;
        const r = T.radius * (T.size ? 1 : unitBoost(this.cam.zoom)) + TILE * 0.25;
        const d = (wx - e.x) ** 2 + (wy - ey) ** 2;
        if (d <= r * r && d < bd) { bd = d; best = e; }
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ input binding
  bind() {
    const c = this.canvas;
    this.handlers = [];
    const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); this.handlers.push([t, ev, fn, o]); };
    on(window, 'resize', () => this.resize());
    on(c, 'contextmenu', (e) => e.preventDefault());
    on(c, 'mousedown', (e) => this.onDown(e));
    on(window, 'mousemove', (e) => this.onMove(e));
    on(window, 'mouseup', (e) => this.onUp(e));
    on(c, 'mouseenter', () => (this.mouse.in = true));
    on(document, 'mouseleave', () => (this.mouse.in = false));
    on(c, 'dblclick', (e) => this.onDouble(e));
    on(c, 'wheel', (e) => { e.preventDefault(); this.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
    on(window, 'keydown', (e) => this.onKey(e));
    on(window, 'keyup', (e) => this.keys.delete(e.key));
    on(window, 'blur', () => { this.keys.clear(); this.mouse.in = false; });
    // minimap
    const mm = document.getElementById('minimap');
    const mmAct = (e) => {
      const r = mm.getBoundingClientRect();
      const [tx, ty] = this.hud.miniToTile((e.clientX - r.left) * (mm.width / r.width), (e.clientY - r.top) * (mm.height / r.height));
      return [tx * TILE, ty * TILE];
    };
    on(mm, 'contextmenu', (e) => e.preventDefault());
    on(mm, 'mousedown', (e) => {
      e.preventDefault();
      const [x, y] = mmAct(e);
      // with Move or Attack armed a left click on the minimap gives the target point (7.2)
      if (e.button === 2 || (this.mode && this.mode.k !== 'build' && e.button === 0)) { this.commandAt(Math.round(x), Math.round(y), null, e.shiftKey, e.button === 2); return; }
      this.mmDrag = true;
      this.used.minimap = true;
      this.centerOn(x, y);
    });
    on(window, 'mousemove', (e) => { if (this.mmDrag) { const [x, y] = mmAct(e); this.centerOn(x, y); } });
    on(window, 'mouseup', () => (this.mmDrag = false));
    // touch
    on(c, 'touchstart', (e) => this.onTouch(e, 'start'), { passive: false });
    on(c, 'touchmove', (e) => this.onTouch(e, 'move'), { passive: false });
    on(c, 'touchend', (e) => this.onTouch(e, 'end'), { passive: false });
    on(mm, 'touchstart', (e) => {
      e.preventDefault();
      const t = e.touches[0];
      const [x, y] = mmAct(t);
      if (this.mode && this.mode.k !== 'build') { this.mmOrder = true; this.commandAt(Math.round(x), Math.round(y), null, false, false); return; }
      this.mmOrder = false;
      this.used.minimap = true;
      this.centerOn(x, y);
    }, { passive: false });
    on(mm, 'touchmove', (e) => { e.preventDefault(); if (this.mmOrder) return; const t = e.touches[0]; const [x, y] = mmAct(t); this.centerOn(x, y); }, { passive: false });
    const boxBtn = document.getElementById('boxBtn');
    if (boxBtn) on(boxBtn, 'click', () => { this.touchBox = !this.touchBox; boxBtn.classList.toggle('on', this.touchBox); });
  }

  destroy() {
    this.running = false;
    for (const [t, ev, fn, o] of this.handlers) t.removeEventListener(ev, fn, o);
    for (const [ev, fn, t] of this.saveHandlers || []) t.removeEventListener(ev, fn);
    this.saveHandlers = null;
    if (this.radio) this.radio.destroy();
    const obj = document.getElementById('objective');
    if (obj) obj.hidden = true;
  }

  resize() {
    const c = this.canvas;
    const dpr = this.lowRes ? 1 : Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    c.width = Math.floor(c.clientWidth * dpr);
    c.height = Math.floor(c.clientHeight * dpr);
    this.clampCam();
  }

  zoomAt(sx, sy, k) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.cam.zoom = Math.max(ZMIN, Math.min(ZMAX, this.cam.zoom * k));
    this.cam.x = wx / TILE - sx / this.cam.zoom;
    this.cam.y = wy / TILE - sy / this.cam.zoom;
    this.clampCam();
  }

  onDown(e) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    if (e.button === 1) { e.preventDefault(); this.pan = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y }; return; }
    if (e.button === 2) {
      if (this.mode) { this.setMode(null); return; }
      this.smartAt(e.clientX, e.clientY, e.shiftKey);
      return;
    }
    if (e.button !== 0) return;
    if (this.mode) { this.modeClick(e.clientX, e.clientY, e.shiftKey); return; }
    this.box = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
  }

  onMove(e) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    if (e.target === this.canvas) this.mouse.in = true;
    if (this.pan) {
      this.used.pan = true;
      this.cam.x = this.pan.cx - (e.clientX - this.pan.x) / this.cam.zoom;
      this.cam.y = this.pan.cy - (e.clientY - this.pan.y) / this.cam.zoom;
      this.clampCam();
    }
    if (this.box) { this.box.x1 = e.clientX; this.box.y1 = e.clientY; }
  }

  onUp(e) {
    if (e.button === 1) { this.pan = null; return; }
    if (e.button !== 0 || !this.box) return;
    const b = this.box;
    this.box = null;
    const drag = Math.abs(b.x1 - b.x0) > 5 || Math.abs(b.y1 - b.y0) > 5;
    if (drag) this.boxSelect(b, b.shift);
    else this.clickSelect(b.x0, b.y0, b.shift, b.ctrl);
  }

  boxSelect(b, add) {
    const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
    const inBox = [];
    for (const e of this.game.ents) {
      if (e.dead || e.inside || e.owner !== this.seat) continue;
      const T = TYPES[e.t];
      const [sx, sy] = this.toScreen(e.x, T.air ? e.y - TILE / 2 : e.y);
      const r = T.size ? 0 : (T.radius / TILE) * this.cam.zoom * unitBoost(this.cam.zoom);
      if (sx + r >= x0 && sx - r <= x1 && sy + r >= y0 && sy - r <= y1) inBox.push(e);
    }
    let pick = inBox.filter((e) => e.orders);
    if (!pick.length) pick = inBox.filter((e) => e.queue).slice(0, 1).flatMap((b0) => inBox.filter((e) => e.t === b0.t));
    if (!pick.length && !add) {
      if (this.spectator) {
        const any = this.game.ents.filter((e) => { if (e.dead || !e.orders) return false; const [sx, sy] = this.toScreen(e.x, e.y); return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1; });
        this.setSelection(any.map((e) => e.id));
      }
      return;
    }
    // workers last unless only workers
    const army = pick.filter((e) => !TYPES[e.t].tags.includes('worker'));
    if (army.length && army.length < pick.length && !add) pick = army.concat(pick.filter((e) => TYPES[e.t].tags.includes('worker')));
    const ids = pick.map((e) => e.id);
    this.setSelection(add ? [...new Set(this.sel.concat(ids))] : ids);
    if (pick.length) sfx('select');
  }

  clickSelect(sx, sy, add, ctrl) {
    const e = this.pick(sx, sy);
    if (!e) { if (!add) this.setSelection([]); return; }
    if (ctrl && e.owner === this.seat) { this.selectSameType(e); return; }
    if (add && e.owner === this.seat) {
      if (this.sel.includes(e.id)) this.setSelection(this.sel.filter((x) => x !== e.id));
      else this.setSelection(this.sel.concat(e.id));
      return;
    }
    this.setSelection([e.id]);
    if (e.owner === this.seat) sfx('select');
  }

  onDouble(e) {
    const t = this.pick(e.clientX, e.clientY);
    if (t && t.owner === this.seat) this.selectSameType(t);
  }

  selectSameType(t) {
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    const ids = this.game.ents.filter((e) => {
      if (e.dead || e.owner !== this.seat || e.t !== t.t) return false;
      const [sx, sy] = this.toScreen(e.x, e.y);
      return sx >= 0 && sy >= 0 && sx <= W && sy <= H;
    }).map((e) => e.id);
    this.setSelection(ids);
  }

  /** right-click preview: crosshair = attack, pointer = workers will gather from it */
  hoverCursor(h) {
    if (!h) return '';
    const own = this.ownSelected();
    if (h.owner >= 0 && h.owner !== this.seat && !this.allies.has(h.owner)) return own.some((e) => e.orders) ? 'crosshair' : '';
    const T = TYPES[h.t];
    const gatherable = (h.t === 'ore' && h.amount > 0) || (h.owner === this.seat && h.done && T.tags.includes('extractor'));
    return gatherable && own.some((e) => TYPES[e.t].tags.includes('worker')) ? 'pointer' : '';
  }

  ownSelected() {
    return this.selected().filter((e) => e.owner === this.seat);
  }

  smartAt(sx, sy, shift) {
    const [wx, wy] = this.toWorld(sx, sy);
    const t = this.pick(sx, sy);
    this.commandAt(Math.round(wx), Math.round(wy), t, shift, true);
  }

  /** issue an order at world point (x, y); `smart` = right click, otherwise the current mode */
  commandAt(x, y, t, shift, smart) {
    const own = this.ownSelected();
    if (!own.length) return;
    const ids = own.map((e) => e.id);
    const units = own.filter((e) => e.orders);
    const m = smart ? null : this.mode;
    if (!m) {
      this.send({ t: 'smart', ids, x, y, target: t ? t.id : 0, q: shift });
      const enemy = t && t.owner >= 0 && t.owner !== this.seat && !this.allies.has(t.owner);
      this.renderer.addEvents([{ k: 'click', x, y, color: enemy ? '#ff5050' : t && t.owner < 0 ? '#ffd23a' : '#5dff86' }], () => true, this.animT ?? performance.now());
      if (units.length) sfx(enemy ? 'attack' : 'move');
      return;
    }
    const keep = shift;
    if (m.k === 'move') this.send({ t: 'move', ids: units.map((e) => e.id), x, y, q: shift });
    else if (m.k === 'attack') {
      if (t && t.owner >= 0 && t.owner !== this.seat) this.send({ t: 'attack', ids: units.map((e) => e.id), target: t.id, q: shift });
      else this.send({ t: 'attack', ids: units.map((e) => e.id), x, y, q: shift });
      this.renderer.addEvents([{ k: 'click', x, y, color: '#ff5050' }], () => true, this.animT ?? performance.now());
      sfx('attack');
    } else if (m.k === 'gather') {
      if (t) this.send({ t: 'gather', ids: units.map((e) => e.id), target: t.id, q: shift });
    } else if (m.k === 'repair') {
      if (t) this.send({ t: 'repair', ids: units.map((e) => e.id), target: t.id, q: shift });
    }
    if (m.k !== 'move' && m.k !== 'attack') sfx('move');
    if (!keep) this.setMode(null);
  }

  modeClick(sx, sy, shift) {
    const m = this.mode;
    if (m.k === 'build') {
      const gh = this.ghostAt(sx, sy);
      if (!gh) return;
      if (!gh.ok) { this.hud.message('Cannot build there', 'warn'); sfx('error'); return; }
      const workers = this.ownSelected().filter((e) => (TYPES[e.t].builds || []).includes(m.type));
      if (!workers.length) { this.setMode(null); return; }
      this.send({ t: 'build', ids: workers.map((e) => e.id), type: m.type, tx: gh.tx, ty: gh.ty, q: shift });
      sfx('place');
      if (!shift) { this.setMode(null); this.sub = null; this.hud.refreshCard(true); }
      return;
    }
    const [wx, wy] = this.toWorld(sx, sy);
    this.commandAt(Math.round(wx), Math.round(wy), this.pick(sx, sy), shift, false);
  }

  ghostAt(sx, sy) {
    const m = this.mode;
    if (!m || m.k !== 'build') return null;
    const T = TYPES[m.type];
    const [wx, wy] = this.toWorld(sx, sy);
    let tx = Math.round(wx / TILE - T.size[0] / 2), ty = Math.round(wy / TILE - T.size[1] / 2);
    if (T.tags.includes('extractor')) {
      // snap to the vent under / near the cursor
      let best = null, bd = Infinity;
      for (const v of this.game.ents) {
        if (v.dead || v.t !== 'vent') continue;
        const d = (v.x - wx) ** 2 + (v.y - wy) ** 2;
        if (d < bd) { bd = d; best = v; }
      }
      if (best && bd < (3 * TILE) ** 2) { tx = best.tx; ty = best.ty; }
    }
    const ok = canPlace(this.game, this.seat, m.type, tx, ty) && this.vision.exploredAt((tx + 1) * TILE, (ty + 1) * TILE);
    const P = this.game.P;
    const ext = T.tags.includes('extractor');
    return { type: m.type, tx, ty, ok, owner: this.seat, color: this.game.players[this.seat].color, tileOk: ext ? null : (x, y) => walkTile(P, x, y) && this.vision.tileVisible(x, y) !== undefined && this.vision.explored[y * P.w + x] === 1 };
  }

  onKey(e) {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!this.running) return;
    const k = e.key;
    if (k === 'Enter' && this.opts.chat) { e.preventDefault(); this.opts.chat(); return; }
    if (k === 'F10' || (k === 'Escape' && !this.mode && !this.sub && !(this.hud.slots || []).some((s) => s && s.hotkey === 'Escape'))) {
      e.preventDefault();
      this.opts.onMenu();
      return;
    }
    if (k === 'Escape') {
      e.preventDefault();
      if (this.mode) { this.setMode(null); return; }
      if (this.hud.hotkey('Escape', e)) return;
      if (this.sub) { this.sub = null; this.hud.refreshCard(true); }
      return;
    }
    // Shift+digit is ")!@#..." on many layouts: read the digit from the physical key as well
    const digit = /^[0-9]$/.test(k) ? k : /^Digit[0-9]$/.test(e.code || '') && (e.shiftKey || e.ctrlKey || e.metaKey) ? e.code.slice(5) : null;
    if (digit !== null) {
      e.preventDefault();
      const n = Number(digit);
      if (e.ctrlKey || e.metaKey) { this.groupSet(n); this.hud.message(`Control group ${n} set`); return; }
      if (e.shiftKey) { this.groupAdd(n); return; }
      this.groupRecall(n);
      return;
    }
    if ((k === 'l' || k === 'L') && this.radio && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); this.radio.toggleLog(); return; }
    if (k === 'F1') { e.preventDefault(); this.idleWorker(); return; }
    if (k === ' ') { e.preventDefault(); if (this.lastAlert) this.centerOn(this.lastAlert.x, this.lastAlert.y); return; }
    if (k.startsWith('Arrow')) { this.keys.add(k); e.preventDefault(); return; }
    if (k === '+' || k === '=') { this.zoomAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2, 1.15); return; }
    if (k === '-' || k === '_') { this.zoomAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2, 1 / 1.15); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.hud.hotkey(k, e)) { e.preventDefault(); return; }
    if (k === 'Tab') e.preventDefault();
  }

  // ------------------------------------------------------------------ control groups (keys and the group chips)
  /** live ids of group n (dead ones pruned) */
  group(n) {
    const ids = (this.groups[n] || []).filter((id) => { const x = this.game.byId.get(id); return x && !x.dead; });
    this.groups[n] = ids;
    return ids;
  }
  groupSet(n) { this.groups[n] = this.ownSelected().map((e) => e.id); this.hud.updateGroups(true); }
  groupAdd(n) { this.groups[n] = [...new Set(this.group(n).concat(this.ownSelected().map((e) => e.id)))]; this.hud.updateGroups(true); }
  /** select group n; a second recall within 350 ms centres the view on it */
  groupRecall(n) {
    const ids = this.group(n);
    if (!ids.length) return false;
    const now = performance.now();
    if (this.lastGroupTap.n === n && now - this.lastGroupTap.t < 350) {
      const e0 = this.game.byId.get(ids[0]);
      this.centerOn(e0.x, e0.y);
    }
    this.lastGroupTap = { n, t: now };
    this.setSelection(ids);
    if (n === 1) this.used.group1recall = true;
    return true;
  }

  idleWorker() {
    const idle = this.game.ents.filter((e) => !e.dead && e.owner === this.seat && e.orders && TYPES[e.t].tags.includes('worker') && !e.orders.length && !e.inside);
    if (!idle.length) { this.hud.message('No idle workers'); return; }
    this.idleIx = ((this.idleIx || 0) + 1) % idle.length;
    const w = idle[this.idleIx];
    this.setSelection([w.id]);
    this.centerOn(w.x, w.y);
  }

  // ------------------------------------------------------------------ touch
  onTouch(e, phase) {
    e.preventDefault();
    const ts = e.touches;
    if (phase === 'start') {
      if (ts.length === 2) {
        const [a, b] = [ts[0], ts[1]];
        this.pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: this.cam.zoom, mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2, cx: this.cam.x, cy: this.cam.y };
        this.touch = null;
        return;
      }
      const t = ts[0];
      this.touch = { x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, t0: performance.now(), cx: this.cam.x, cy: this.cam.y, moved: false };
      if (this.touchBox) this.box = { x0: t.clientX, y0: t.clientY, x1: t.clientX, y1: t.clientY };
      return;
    }
    if (phase === 'move') {
      if (this.pinch && ts.length === 2) {
        const [a, b] = [ts[0], ts[1]];
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        const mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
        const z = Math.max(ZMIN, Math.min(ZMAX, this.pinch.z * (d / this.pinch.d)));
        const wx = this.pinch.cx + this.pinch.mx / this.pinch.z, wy = this.pinch.cy + this.pinch.my / this.pinch.z;
        this.cam.zoom = z;
        this.cam.x = wx - mx / z;
        this.cam.y = wy - my / z;
        this.clampCam();
        return;
      }
      if (!this.touch) return;
      const t = ts[0];
      this.touch.x = t.clientX; this.touch.y = t.clientY;
      if (Math.hypot(t.clientX - this.touch.x0, t.clientY - this.touch.y0) > 12) this.touch.moved = true;
      if (this.box) { this.box.x1 = t.clientX; this.box.y1 = t.clientY; return; }
      if (this.touch.moved) {
        this.used.pan = true;
        this.cam.x = this.touch.cx - (t.clientX - this.touch.x0) / this.cam.zoom;
        this.cam.y = this.touch.cy - (t.clientY - this.touch.y0) / this.cam.zoom;
        this.clampCam();
      }
      return;
    }
    // end
    if (this.pinch) { if (ts.length < 2) this.pinch = null; return; }
    const tc = this.touch;
    this.touch = null;
    if (!tc) return;
    if (this.box) {
      const b = this.box;
      this.box = null;
      if (tc.moved) { this.boxSelect(b, false); this.touchBox = false; document.getElementById('boxBtn')?.classList.remove('on'); return; }
    }
    if (tc.moved) return;
    const { x0: x, y0: y } = tc;
    if (this.mode) { this.modeClick(x, y, false); return; }
    const t = this.pick(x, y);
    const own = this.ownSelected();
    if (t && t.owner === this.seat && (!own.length || !own.some((e) => e.orders) || !(TYPES[t.t].kind === 'building' && !t.done))) {
      if (performance.now() - (this.lastTap || 0) < 350 && this.lastTapId === t.id) this.selectSameType(t);
      else this.setSelection([t.id]);
      this.lastTap = performance.now(); this.lastTapId = t.id;
      return;
    }
    if (own.length) this.smartAt(x, y, false);
    else if (t) this.setSelection([t.id]);
  }

  // ------------------------------------------------------------------ frame loop
  frame(now) {
    if (!this.running) return;
    const dt = Math.min(250, now - this.lastFrame);
    this.lastFrame = now;
    // adaptive resolution: slow frames for ~3 s on a high-DPI canvas -> render at 1 px per CSS px
    this.slowAvg = (this.slowAvg || 16) * 0.97 + dt * 0.03;
    // effects quality follows the frame time: slow frames (<~45 fps) thin effects out, fast ones restore them
    const fx = this.renderer.effects;
    fx.perfQ = Math.max(0.35, Math.min(1, (fx.perfQ ?? 1) + (this.slowAvg > 22 ? -0.01 : this.slowAvg < 18 ? 0.004 : 0)));
    if (!this.lowRes && this.dpr > 1 && this.slowAvg > 30 && now - (this.startT || (this.startT = now)) > 3000) { this.lowRes = true; this.resize(); }
    const alpha = this.session.update(dt);
    const g = this.game;
    // animation clock: everything drawn (units, effects, terrain) animates on it, so a pause freezes the picture
    if (this.animT === undefined) this.animT = now;
    else if (!this.session.paused) this.animT += dt;
    const anim = this.animT;
    // camera scroll
    const sp = (this.cam.zoom < 30 ? 30 : this.cam.zoom) * 0 + 900 / this.cam.zoom;
    let dx = 0, dy = 0;
    if (this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('ArrowUp')) dy -= 1;
    if (this.keys.has('ArrowDown')) dy += 1;
    if (this.mouse.in && !this.box && !this.pan && document.hasFocus() && matchMedia('(pointer: fine)').matches) {
      if (this.mouse.x <= EDGE) dx -= 1;
      if (this.mouse.x >= window.innerWidth - EDGE) dx += 1;
      if (this.mouse.y <= EDGE) dy -= 1;
      if (this.mouse.y >= window.innerHeight - EDGE) dy += 1;
    }
    if (dx || dy) { this.cam.x += (dx * sp * dt) / 1000 / 1; this.cam.y += (dy * sp * dt) / 1000; this.clampCam(); this.used.pan = true; }
    // events
    const evs = this.session.drainEvents();
    if (evs.length) this.handleEvents(evs, anim);
    if (now - this.lastVis > 180) { this.vision.update(g); this.lastVis = now; }
    if (this.story) {
      if (evs.length || now - this.lastStory >= 250) { this.lastStory = now; this.runStory(evs, anim); }
      this.radio.tick(anim);
      // autosave: every 30 s of play, and when the game is paused (5.6)
      if (!this.session.paused && !g.over) {
        this.playMs += dt;
        if (this.playMs >= 30000) { this.playMs = 0; this.save('timer'); }
      }
      if (this.session.paused && !this.wasPaused) this.save('pause');
      this.wasPaused = this.session.paused;
    }
    // prune dead selection
    if (this.sel.length && this.sel.some((id) => { const e = g.byId.get(id); return !e || e.dead; })) {
      this.sel = this.sel.filter((id) => { const e = g.byId.get(id); return e && !e.dead; });
      this.hud.refreshCard(true);
    }
    // hover
    if (this.mouse.in && !this.touch) {
      const h = this.pick(this.mouse.x, this.mouse.y);
      this.hover = h ? h.id : 0;
      if (!this.mode) this.canvas.style.cursor = this.hoverCursor(h);
    }
    const ghost = this.mode && this.mode.k === 'build' && this.mouse.in ? this.ghostAt(this.mouse.x, this.mouse.y) : null;
    const selSet = new Set(this.sel);
    this.renderer.draw({
      cam: this.cam, alpha, seat: this.seat, sel: selSet, hover: this.hover, box: this.box, ghost, vision: this.vision,
      now: anim, showAll: this.spectator, allies: this.allies, dpr: this.dpr, showPaths: this.keys.has('Shift'),
    });
    if (this.marks.length) this.drawMarks(now);
    if (!this.hudT || now - this.hudT > 120) {
      this.hudT = now;
      this.hud.updateTop(g, this.seat);
      this.hud.updatePanel(false);
      this.hud.refreshCard(false);
      this.hud.drawMinimap({ vision: this.vision, seat: this.seat, showAll: this.spectator, allies: this.allies });
    }
    if (g.over && !this.ended) {
      this.ended = true;
      this.decided();
      setTimeout(() => this.opts.onEnd(g, this.session), 1800);
    }
    if (this.opts.onFrame) this.opts.onFrame(this, now);
    requestAnimationFrame((t) => this.frame(t));
  }

  /** pulsing rings on the map; a mark off screen gets an arrow at the screen edge pointing to it */
  drawMarks(now) {
    const ctx = this.renderer.ctx;
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    const bottom = H - (W < 600 ? 130 : W < 900 ? 160 : 210); // keep arrows above the bottom HUD
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const pulse = 0.5 + 0.5 * Math.sin(now / 180);
    for (const m of this.marks) {
      const [sx, sy] = this.toScreen(m.x, m.y);
      const r = Math.max(10, (m.r || 1) * this.cam.zoom) * (1 + 0.12 * pulse);
      const col = m.color || '#ffd23a';
      if (sx >= -r && sx <= W + r && sy >= -r && sy <= H + r) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.55 + 0.45 * pulse;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.35;
        ctx.beginPath(); ctx.arc(sx, sy, r + 6 + 6 * pulse, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
        continue;
      }
      // edge arrow
      const cx = W / 2, cy = Math.min(H / 2, bottom / 2);
      const ang = Math.atan2(sy - cy, sx - cx);
      const ax = Math.max(28, Math.min(W - 28, cx + Math.cos(ang) * W));
      const ay = Math.max(70, Math.min(bottom - 20, cy + Math.sin(ang) * H));
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.6 + 0.4 * pulse;
      ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -11); ctx.lineTo(-4, 0); ctx.lineTo(-10, 11); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    ctx.restore();
  }

  handleEvents(evs, now) {
    const g = this.game;
    const seat = this.seat;
    const visible = (x, y) => this.spectator || this.vision.visibleAt(x, y);
    this.renderer.addEvents(evs, visible, now);
    const cam = this.cam;
    const vw = this.canvas.clientWidth / cam.zoom, vh = this.canvas.clientHeight / cam.zoom;
    const onScreen = (x, y) => x / TILE >= cam.x - 2 && x / TILE <= cam.x + vw + 2 && y / TILE >= cam.y - 2 && y / TILE <= cam.y + vh + 2;
    let shots = 0;
    for (const ev of evs) {
      switch (ev.k) {
        case 'shot':
          if (shots < 4 && onScreen(ev.x, ev.y) && visible(ev.x, ev.y)) { sfx(ev.fx); shots++; }
          break;
        case 'death':
          if (onScreen(ev.x, ev.y) && visible(ev.x, ev.y)) sfx(ev.building ? 'bigboom' : 'boom');
          break;
        case 'attacked':
          if (ev.owner === seat) {
            const last = this.lastAttackMsg || -1e9;
            if (now - last > 9000 && !onScreen(ev.x, ev.y)) {
              this.lastAttackMsg = now;
              const e = this.game.ents.find((x) => !x.dead && x.owner === seat && Math.abs(x.x - ev.x) < 2 && Math.abs(x.y - ev.y) < 2);
              const building = e ? TYPES[e.t].kind === 'building' : false;
              this.hud.message(building ? 'Your base is under attack' : 'Your forces are under attack', 'danger');
              sfx('alert');
            }
            this.lastAlert = { x: ev.x, y: ev.y };
            this.pings.push({ x: ev.x, y: ev.y, t0: now, color: '#ff4040' });
            if (this.pings.length > 12) this.pings.shift();
          }
          break;
        case 'err':
          if (ev.owner === seat) { this.hud.message(ev.msg, 'warn'); sfx('error'); }
          break;
        case 'built':
          if (ev.owner === seat) { this.hud.message(`${TYPES[ev.t].name} complete`); sfx('built'); this.lastAlert = { x: ev.x, y: ev.y }; }
          break;
        case 'trained':
          if (ev.owner === seat && onScreen(ev.x, ev.y)) sfx('trained');
          break;
        case 'research':
          if (ev.owner === seat) { this.hud.message('Research complete'); sfx('built'); }
          break;
        case 'defeat':
          this.hud.message(`${g.players[ev.owner].name} has been defeated`, ev.owner === seat ? 'danger' : 'info');
          // a campaign battle ends when the commander's own seat is out, even while an ally fights on (5.4)
          if (this.client && ev.owner === seat && !g.over && !this.ended) {
            this.ended = true;
            this.decided({ eliminated: true });
            setTimeout(() => { this.session.paused = true; this.opts.onEnd(g, this.session, { eliminated: true }); }, 1800);
          }
          break;
        case 'aiTakeover':
          this.hud.message(`${g.players[ev.owner].name} left: the computer takes over`);
          break;
        default:
      }
    }
  }
}

export { FACTIONS };
