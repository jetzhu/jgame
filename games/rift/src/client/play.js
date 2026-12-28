// In-game controller: owns the camera, selection, input modes, control groups and the frame loop.
// Campaign battles (setup.scenario.client present, docs/CAMPAIGN.md 5.4-5.6, 7.2, 8.5) also get: the story director
// (evaluated about four times a second and on every batch of events) feeding the radio panel; client.reveal applied
// to the vision; input flags for the tutorial (this.used); map marks (this.marks: rings with an edge arrow when off
// screen); the end of the battle when the commander's own seat is defeated; and autosave triggers (opts.onSave).
import { TYPES, FACTIONS, PULSE, UPGRADES, ABILITIES } from '../sim/data.js';
import { TILE, TPS } from '../sim/math.js';
import { canPlace, findPlacement } from '../sim/game.js';
import { walkTile } from '../sim/path.js';
import { Renderer, unitBoost } from './render.js';
import { Vision } from './vision.js';
import { Hud } from './hud.js';
import { sfx, blip, unlockAudio, audioNeedsUnlock, suspendAudio } from './audio.js';
import { createDirector } from '../campaign/director.js';
import { setShell, shellOf, speakerOf, activeShell } from '../campaign/shell.js';
import { goalState } from '../sim/goal.js';
import { Radio, TOUCH_STORY_MS } from './comms.js';
import { input, layoutClass, clearRect } from './input-mode.js';
import { createGestures, createTouchGuard, G, rejectTouch, castTapStep, castTapRadius } from './gestures.js';
import { castAim } from './casting.js';
import { HIT, rankPick, tapIntent, tapLabel, confirmStep, CONFIRM } from './picking.js';
import { createCoach, loadTouchPrefs, saveTouchPrefs } from './coach.js';
import { laneMode } from './lane.js';
import { createWallCheck } from './wallin.js';
import { salvageWords, armorName, MODE_SLOT } from './card.js';
import { loadRingPrefs, saveRingPrefs, ringLayers, knownTowers, towerReaching, settleHover, ringTiles } from './ranges.js';
import { autoOrder } from './routes.js';
import { govMessage, govBuiltText, govResearchText, govThrottle, loadAutoPrefs, saveAutoPrefs, prefCommands } from './govview.js';
import { patrolPoint } from './picking.js';
import { workersUnderMarker } from './siege.js';
import { ROUTE_MAX } from '../sim/auto.js';
import { seenBy, lyingLow, tipText, loadVeilPrefs, saveVeilPrefs, veilEvents } from './veilview.js';

const EDGE = 10;
const MAX_PIXELS = 2.6e6; // backing-store cap on the touch UI (TOUCH.md 6.6)
const ZMIN = 14, ZMAX = 56;
/** wheel zoom factor: a trackpad pinch (ctrlKey, small pixel deltas) scales with deltaY; a mouse wheel keeps ×1.12 */
function wheelZoom(e) {
  if (e.ctrlKey && e.deltaMode === 0 && Math.abs(e.deltaY) < 50) return Math.max(0.5, Math.min(2, Math.exp(-e.deltaY * 0.01)));
  return e.deltaY < 0 ? 1.12 : 1 / 1.12;
}
const isWorker = (e) => TYPES[e.t].tags.includes('worker');
/** client mirror of the simulation's orderHits (src/sim/game.js): does attacker e take an attack order on target t
 *  (its weapon can shoot t, or its other form's can: a folded Heliostat walks into reach of a structure and unfolds) */
const wHits = (w, t) => !!(w && !(w.nobld && TYPES[t.t].kind === 'building') && (TYPES[t.t].air ? w.air : w.ground));
const canHit = (e, t) => !!(t && !t.dead && t.owner >= 0 && (wHits(TYPES[e.t].weapon, t) || (TYPES[e.t].mode && wHits(TYPES[TYPES[e.t].mode.to].weapon, t))));
/**
 * The fixed chrome that bounds the clear map rect (TOUCH.md 5.1), per layout: [selector, edge]. Tablets: the top bar
 * and the bottom HUD with the chips and the rail above it. phoneL: the left column (minimap, chips) and the right
 * column (rail, card); the strip floats between them and does not count. phoneP: the dock (strip, minimap, chips,
 * card) and the upright rail. Elements that come and go (the lane, the tutorial, cards) never count.
 */
const CHROME = {
  desk: [['#topbar', 'top'], ['#bottom > *', 'bottom'], ['#groups', 'bottom'], ['#rail', 'bottom']],
  phoneL: [['#topbar', 'top'], ['#mmWrap', 'left'], ['#groups', 'left'], ['#rail', 'right'], ['#card', 'right'], ['#strip', 'bottom']],
  phoneP: [['#topbar', 'top'], ['#mmWrap', 'bottom'], ['#card', 'bottom'], ['#groups', 'bottom'], ['#strip', 'bottom'], ['#rail', 'right']],
};
CHROME.compact = CHROME.desk;
const $ = (id) => document.getElementById(id);
/** the touch HUD elements a battle owns; hidden again when it ends */
const TOUCH_BITS = ['modeBar', 'placeBar', 'inspect', 'selMenu', 'coach'];
const storage = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
/** the mode bar line of Patrol with a mouse (docs/AUTOMATION.md 6.1) */
export const PATROL_HINT = 'Patrol: click points (Shift adds more) · first click on a friendly guards it';
/**
 * The mouse cursors of Patrol mode (2.6): a route (a dashed loop with an arrow) over ground, a shield over a friendly
 * unit or structure while the first point would make it Guard. Drawn once into a data URL.
 */
const cursors = {};
function patrolCursor(kind) {
  if (cursors[kind] !== undefined) return cursors[kind];
  let url = '';
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    g.lineCap = 'round'; g.lineJoin = 'round';
    const both = (fn) => { fn(); g.strokeStyle = '#05080c'; g.lineWidth = 4; g.stroke(); fn(); g.strokeStyle = '#e8f4ff'; g.lineWidth = 1.8; g.stroke(); };
    // the hot spot: a small cross at (8, 8)
    both(() => { g.beginPath(); g.moveTo(8, 2); g.lineTo(8, 14); g.moveTo(2, 8); g.lineTo(14, 8); });
    if (kind === 'guard') {
      both(() => { g.beginPath(); g.moveTo(22, 13); g.lineTo(29, 15); g.lineTo(28, 23); g.quadraticCurveTo(26, 28, 22, 30); g.quadraticCurveTo(18, 28, 16, 23); g.lineTo(15, 15); g.closePath(); });
      g.fillStyle = 'rgba(106,184,255,0.85)'; g.fill();
    } else {
      both(() => { g.beginPath(); g.ellipse(22, 22, 7, 5, 0, Math.PI * 0.15, Math.PI * 1.85); });
      both(() => { g.beginPath(); g.moveTo(25, 14); g.lineTo(29, 17.5); g.lineTo(24.5, 20); });
    }
    url = `url(${c.toDataURL()}) 8 8, crosshair`;
  } catch { url = 'crosshair'; }
  cursors[kind] = url;
  return url;
}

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
    this.hoverRing = { shown: 0, cand: 0, since: 0 }; // ranges.js settleHover: whose hover ring shows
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
    this.gest = createGestures(); // touch and pen gestures on the canvas (TOUCH.md 2.3)
    this.tguard = createTouchGuard(); // the rest of a consumed touch, a double tap through a hidden control (2.3.4)
    this.touchOpts = { holdBox: true }; // hold-to-box allowed (the tutorial turns it off for its first steps)
    this.ring = null; // the hold feedback ring under the finger: { x, y, f, label }
    this.pickFlash = null; // { id, until }: the outline flashed after a touch selects (2.4)
    this.used = { pan: false, minimap: false, group1recall: false }; // input flags for the tutorial (7.3)
    this.queue = false; // the Queue toggle of the rail: every order behaves as with Shift held (TOUCH.md 3.3)
    this.queueT = 0; // last map, card or chip input (Queue switches itself off after G.QUEUE_IDLE_MS)
    this.queueIdleMs = G.QUEUE_IDLE_MS;
    this.place = null; // the touch placement (2.5): { type, tx, ty, ok, by: 'touch' }
    this.lastPlace = {}; // last valid spot per structure type in this battle
    this.pendingSites = []; // spots just ordered (Queue placement skips them): { tx, ty, w, h, t }
    this.ghostDrag = null; // { ox, oy, x, y }: grab offset and finger while the ghost is dragged
    this.ghostFlash = 0; // the ghost outline flashes red until this time (an invalid ✓)
    this.wall = createWallCheck(); // the wall-in warning while placing and the walled-in tip (wallin.js)
    this.wallMemo = null; // { key, wall }: the warning for the ghost's tile, recomputed when the tile or the grid changes
    this.wallAck = null; // { type, tx, ty, until }: a refused spot; a second click or ✓ there (within 4 s) builds anyway
    this.wallTip = false; // the walled-in tip was shown (once per game)
    this.wallTipT = 0;
    this.marks = []; // map marks: { x, y, r (tiles), color } in world sub-tiles; off screen they get an edge arrow
    this.client = (session.setup && session.setup.scenario && session.setup.scenario.client) || null;
    // the chapter's speakers and line banks (campaign/shell.js): Chapter 1's unless this battle names another
    this.shell = setShell(shellOf(this.client, opts.shell || null));
    // camera starts on our base
    const startSeat = this.seat >= 0 ? this.seat : (session.watchSeat ?? 0);
    const sp = g.players[startSeat] || g.players[0];
    // phones start closer in (5.6); without the touch UI the old width rule stands
    const lc = layoutClass();
    if (lc === 'phoneL' || lc === 'phoneP' || (lc === 'mouse' && window.innerWidth < 700)) this.cam.zoom = 24;
    this.centerOn(sp.startX, sp.startY);
    if (this.client && !this.spectator) this.initCampaign(opts);
    // coach marks: touch skirmishes against the computer only (TOUCH.md 4.5; not online, not campaign or tutorial)
    if (!this.spectator && !session.online && !opts.campaign && !this.client) {
      this.coachPrefs = loadTouchPrefs(storage());
      this.coach = createCoach({ seen: this.coachPrefs.coach || [] });
      if (this.coach.finished()) this.coach = null;
    }
    this.local = !session.online && !session.rep; // auto-pause on hidden (TOUCH.md 6.5)
    this.resumeBar = $('resumeBar');
    this.battery = !!loadTouchPrefs(storage()).battery; // the battery saver (6.6)
    this.confirmOrders = !!loadTouchPrefs(storage()).confirm; // Confirm orders (3.5): a touch order needs a second tap
    // range and sight rings (the pause menu, rift.rings.v1; docs/DESIGN.md 4, Range rings)
    this.ringPrefs = loadRingPrefs(storage());
    this.rings = ringLayers(this.ringPrefs);
    this.ringsAll = false; // the rail's Rings toggle: every known tower's ring, as holding Alt
    this.towerMemo = null; // { t, list }: knownTowers, refreshed at most every 150 ms while the Alt view or a placement needs it
    this.pendingOrder = null;
    // the Automation settings (docs/AUTOMATION.md 3.1): sent only when they differ from this seat's state in the sim
    this.autoPrefs = loadAutoPrefs(storage());
    this.builtCount = 0; // workers idle right after a build with Back to work off: the third shows the one-time tip
    if (!this.spectator && !session.rep) for (const c of prefCommands(g, this.seat, this.autoPrefs)) this.send(c);
    this.vision.update(g);
    this.bind();
    this.hud.refreshCard(true);
    this.hud.updatePanel(true);
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ campaign
  /** reveal: discs [tx, ty, r] marked explored (display only, never the sim); enemy structures in them are remembered */
  revealDiscs(list) {
    const g = this.game;
    for (const d of Array.isArray(list) ? list : []) {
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
  }

  initCampaign(opts) {
    const g = this.game, c = this.client;
    this.revealDiscs(c.reveal);
    const touch = input.touchUI; // the touch story card and its 12 s hold follow the touch-sized HUD (1.3)
    this.story = createDirector({
      script: c.script || [], seat: c.seat ?? this.seat, seed: g.seed, banks: this.shell.banks, comms: opts.comms || 'all', restore: opts.storyRestore || null,
      storyMinMs: touch ? TOUCH_STORY_MS : 0, // the touch story card stays 12 s (8.5): hold the next line as long
    });
    this.radio = new Radio({ touch, onDismiss: () => this.story.dismiss() });
    this.radio.laned = true; // on the touch UI the message lane places the card, the ticker and the tip slot (5.1)
    this.radio.logLines(opts.briefing || []);
    this.lastStory = 0;
    this.playMs = 0;
    const obj = document.getElementById('objective');
    if (obj) { obj.textContent = (opts.objectives || []).join(' '); obj.hidden = !(opts.objectives || []).length; }
    this.goalBase = (opts.objectives || []).join(' ');
    this.goalKey = null;
    this.goalT = -1e9;
    this.flashObjective(4000); // phones keep the objective behind the clock: it shows in the lane at the start (5.1)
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
    // the director sees what the commander sees: a hidden enemy lying low is not "sighted" (H1)
    const out = this.story.update(this.game, evs, (x, y, e) => this.vision.visibleAt(x, y) && (!e || !e.veil || seenBy(this.game, e, this.seat)), now);
    for (const c of out.cmds) this.session.system && this.session.system(c);
    for (const l of out.log) this.radio.log(l);
    for (const l of out.lines) this.showLine(l, now);
  }
  showLine(l, now) {
    this.radio.show(l, now);
    const sp = speakerOf(l.speaker);
    blip(sp ? sp.blip : 'forge');
  }
  /** An ad-hoc radio line (the tutorial): queued through the director, so it obeys the same queue. */
  say(line, pri = 'story') {
    if (!this.story) return;
    this.story.say(line, this.animT ?? 0, pri);
  }

  /**
   * A Chapter 2 goal's live line under the objective (docs/CHAPTER2.md 7.1, C4): "Targets left: 2 of 3", "Hold for
   * 9:40" and the guard, with a progress bar. Redrawn only when its text changes; flashed into the phone lane when a
   * target or guard falls (not on every clock second).
   */
  goalLine() {
    const obj = document.getElementById('objective');
    const gs = goalState(this.game);
    // one guard: named on the line ("Keep your Command Yard standing"; C4 review)
    const gid = gs && gs.guards === 1 ? this.game.goal.gids[0] : null;
    const ge = gid != null ? this.game.byId.get(gid) : null;
    // the name stays on the line after the guard falls (C7 review: it switched to "the guarded structure")
    if (ge && !ge.dead) this.goalGuard = { guardName: TYPES[ge.t].name, guardMine: ge.owner === this.seat };
    const hud = gs && this.shell.goalHud(gs, gid != null && this.goalGuard ? this.goalGuard : {});
    if (!obj || !hud) return;
    const pct = hud.frac == null ? null : Math.round(hud.frac * 100);
    const key = `${hud.text}|${pct}`;
    if (key === this.goalKey) return;
    const counts = `${gs.targetsLeft}:${gs.guardsLeft}`;
    if (this.goalCounts !== undefined && counts !== this.goalCounts) this.flashObjective(3000);
    this.goalCounts = counts;
    this.goalKey = key;
    obj.textContent = this.goalBase;
    const line = document.createElement('span');
    line.className = 'goalline';
    line.textContent = hud.text;
    obj.appendChild(line);
    if (pct != null) {
      const bar = document.createElement('span');
      bar.className = 'gbar';
      const i = document.createElement('i');
      i.style.width = `${pct}%`;
      bar.appendChild(i);
      obj.appendChild(bar);
    }
    obj.hidden = false;
  }
  /** the objective in the lane for ms (phones and narrow tablets; elsewhere it always shows under the clock) */
  flashObjective(ms = 4000) { this.objFlashUntil = performance.now() + ms; }
  /** the lane holds the story line or the tip: their timers pause until it shows them again (5.1, 7.1) */
  laneHeld(story, tip) {
    const t = this.animT ?? 0;
    if (this.story) { this.story.hold(!!story, t, 'radio'); this.story.hold(!!tip, t, 'tip'); }
    if (this.radio) { this.radio.hold(!!story, t, 'radio'); this.radio.hold(!!tip, t, 'tip'); }
  }
  /** a hybrid device switched input: the Radio re-docks and the story pacing changes from the next line (7.1) */
  inputChanged() {
    if (this.radio) this.radio.setTouch(input.touchUI);
    if (this.story && this.story.setStoryMinMs) this.story.setStoryMinMs(input.touchUI ? TOUCH_STORY_MS : 0);
    if (!input.touchUI) this.hud.closeOverlays();
  }

  // ------------------------------------------------------------------ helpers
  /** a card button the client refuses before sending (M7 review: a self power with no enemy in reach) */
  refuse(msg) {
    this.hud.message(msg, 'warn');
    sfx('error');
  }
  send(cmd) {
    if (this.spectator) return;
    this.session.send(cmd);
    if (!this.wallTip && cmd && (cmd.t === 'move' || cmd.t === 'attack' || cmd.t === 'smart') && Number.isInteger(cmd.x) && Number.isInteger(cmd.y)) this.checkWalledIn(cmd);
  }
  /** the walled-in tip: own army units ordered somewhere only their own structures keep them from (once per game) */
  checkWalledIn(cmd) {
    const now = performance.now();
    if (now - this.wallTipT < 400) return; // a burst of orders checks once
    this.wallTipT = now;
    const t = cmd.target ? this.game.byId.get(cmd.target) : null;
    if (t && t.owner === this.seat) return;
    if (!this.wall.walledIn(this.game, this.seat, cmd.ids, cmd.x, cmd.y)) return;
    this.wallTip = true;
    this.hud.message('Your base is walled in. Select a structure and use Salvage.', 'warn', 7000);
    sfx('error');
  }
  /** the Salvage button (card or hold card): one command per structure; start or stop as the plan says */
  salvage(sv) {
    if (!sv || !sv.ids.length) return;
    // on: the state asked for, so a press repeated while the first is still in flight (online) does nothing
    const on = sv.mode !== 'stop';
    for (const id of sv.ids) this.send({ t: 'salvage', id, on });
    for (const id of sv.ids) { const e = this.game.byId.get(id); if (e) this.flashPick(e, sv.mode === 'stop' ? '#5dff86' : '#ffb347', 500); }
    sfx(sv.mode === 'stop' ? 'select' : 'place');
  }
  /** Rift Pulse from a main base (docs/DESIGN.md 2.2.2): the simulation checks it; the alert comes with its event */
  pulse(hub) {
    if (!hub || hub.dead) return;
    this.send({ t: 'pulse', id: hub.id });
    this.flashPick(hub, '#e8f4ff', 500);
  }
  /** would a structure of `type` at (tx, ty) wall the main base in? Memoised per tile and grid version */
  ghostWall(type, tx, ty) {
    if (this.seat < 0) return false;
    const key = `${type}:${tx}:${ty}:${this.game.P.ver}`;
    if (!this.wallMemo || this.wallMemo.key !== key) this.wallMemo = { key, wall: this.wall.blocksExit(this.game, this.seat, type, tx, ty) };
    return this.wallMemo.wall;
  }
  /** a placement that walls the base in: the first try is refused with the warning, a second on the same spot builds */
  wallRefuses(type, tx, ty, touch) {
    const a = this.wallAck;
    this.wallAck = null; // any build (here or elsewhere) uses the acknowledgement up
    if (!this.ghostWall(type, tx, ty)) return false;
    const now = performance.now();
    if (a && a.type === type && a.tx === tx && a.ty === ty && now < a.until) return false;
    // the refusal holds for a few seconds and while this placement lasts (setMode clears it)
    this.wallAck = { type, tx, ty, until: now + 4000 };
    this.hud.message(`This blocks your base exit. ${touch ? 'Tap ✓ again' : 'Click again'} to build anyway.`, 'warn', 3500);
    sfx('error');
    this.ghostFlash = performance.now() + 400;
    return true;
  }
  selected() {
    const out = [];
    for (const id of this.sel) {
      const e = this.game.byId.get(id);
      if (e && !e.dead) out.push(e);
    }
    return out;
  }
  /** keepQueue: the change came from a Queue action (a box that adds); any other selection change ends Queue (3.3) */
  setSelection(ids, keepQueue = false) {
    this.sel = ids.slice(0, 255);
    this.sub = null;
    if (!keepQueue) this.queue = false;
    if (this.mode && this.mode.k !== 'build') this.mode = null;
    this.hud.refreshCard(true);
    this.hud.updatePanel(true);
  }
  setMode(m) {
    // leaving placement (Escape, another mode, another structure type) forgets a refused wall-in spot
    if (this.wallAck && (!m || m.k !== 'build' || m.type !== this.wallAck.type)) this.wallAck = null;
    this.mode = m;
    if (!m || m.k !== 'build') { this.place = null; this.ghostDrag = null; }
    this.canvas.style.cursor = m ? (m.k === 'patrol' ? patrolCursor('route') : 'crosshair') : '';
    // Patrol with a mouse: the line the touch mode bar shows (docs/AUTOMATION.md 6.1), gone as soon as the mode ends
    this.hud.retractMessage(PATROL_HINT);
    if (m && m.k === 'patrol' && input.last === 'mouse') this.hud.message(PATROL_HINT, 'info', 4000);
    this.hud.refreshCard(true);
  }
  refreshCard() { this.hud.refreshCard(true); }
  centerOn(x, y) {
    const v = this.viewRect();
    this.cam.x = x / TILE - (v.left + v.w / 2) / this.cam.zoom;
    this.cam.y = y / TILE - (v.top + v.h / 2) / this.cam.zoom;
    this.clampCam();
  }
  /**
   * The clear map rect in CSS px (TOUCH.md 5.1): the window minus the fixed chrome. Without the touch UI it is
   * today's constant (the bottom 150 px are HUD), so the desktop does not change. Measured lazily and again after
   * a resize or an input change; the first frame re-measures once the HUD has its layout.
   */
  viewRect() {
    const c = this.canvas;
    const W = c.clientWidth || window.innerWidth, H = c.clientHeight || window.innerHeight;
    if (!input.touchUI) return { left: 0, top: 0, right: W, bottom: H - 150, w: W, h: H - 150 };
    if (this.vr && this.vr.W === W && this.vr.H === H) return this.vr;
    const rects = [];
    for (const [sel, edge] of CHROME[layoutClass()] || CHROME.desk) for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, edge });
    }
    this.vr = { ...clearRect(W, H, rects), W, H };
    return this.vr;
  }
  /** Re-measure the clear map rect and keep the world point at its centre in place (rotation, layout change). */
  remeasure() {
    if (!input.touchUI) { this.vr = null; return; }
    const old = this.vr;
    this.vr = null;
    if (!old) return;
    const [wx, wy] = this.toWorld(old.left + old.w / 2, old.top + old.h / 2);
    this.centerOn(wx, wy);
  }
  clampCam() {
    const m = this.game.map;
    if (input.touchUI) {
      // the touch HUD covers the screen's edges: let the map's edges reach the clear map rect, with the same 2-tile
      // margin (touch pass: on a landscape phone the left column hid the first five columns of tiles for good, the
      // Command Yard's ore line on a corner start among them); a map smaller than the rect is centred in it
      const v = this.viewRect(), z = this.cam.zoom;
      const fit = (c, lo, hi) => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, c)));
      this.cam.x = fit(this.cam.x, -2 - v.left / z, m.w + 2 - v.right / z);
      this.cam.y = fit(this.cam.y, -2 - v.top / z, m.h + 2 - v.bottom / z);
      return;
    }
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
    // lying low (H1): a hidden enemy cannot be picked, hovered or ringed (its shimmer has its own text, pickShimmer)
    if (e.veil && !this.spectator && !seenBy(this.game, e, this.seat)) return false;
    return this.vision.visibleAt(e.x, e.y);
  }
  /** the shimmer of a hidden enemy under a screen point (the renderer's last list), or null; at least 22 css px */
  pickShimmer(sx, sy) {
    const list = this.renderer.shimmer;
    if (!list || !list.length) return null;
    const [wx, wy] = this.toWorld(sx, sy);
    let best = null, bd = Infinity;
    for (const [e, x, y] of list) {
      if (e.dead) continue;
      const r = Math.max((22 * TILE) / this.cam.zoom, TYPES[e.t].radius * unitBoost(this.cam.zoom) * 1.5);
      const d = (wx - x) ** 2 + (wy - y) ** 2;
      if (d <= r * r && d < bd) { bd = d; best = e; }
    }
    return best;
  }
  /**
   * Entity under screen point (units first, then structures/resources). kind 'touch' or 'pen' uses the touch hit
   * slop and the tap rules (TOUCH.md 2.4, rankPick); the mouse (no kind) keeps today's radius.
   */
  pick(sx, sy, kind) {
    if (kind === 'touch' || kind === 'pen') { const c = rankPick(this.pickCands(sx, sy, kind), { ordering: this.selFlags().units }); return c ? c.e : null; }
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

  /** touch and pen pick candidates around a screen point, for rankPick (TOUCH.md 2.4) */
  pickCands(sx, sy, kind) {
    const z = this.cam.zoom, px = TILE / z; // world sub-units per CSS px
    const [wx, wy] = this.toWorld(sx, sy);
    const hit = HIT[kind] || HIT.touch;
    const sel = this.selFlags();
    const out = [];
    for (const e of this.game.ents) {
      if (e.dead || e.inside || !this.isVisibleEnt(e)) continue;
      const T = TYPES[e.t];
      let exact, d, r;
      if (T.size) {
        const hw = (T.size[0] * TILE) / 2, hh = (T.size[1] * TILE) / 2, pad = HIT.pad * px;
        const dx = Math.abs(wx - e.x), dy = Math.abs(wy - e.y);
        if (dx > hw + pad || dy > hh + pad) continue;
        exact = dx <= hw && dy <= hh;
        d = Math.hypot(dx, dy) / px;
        r = Math.max(hw, hh) / px;
      } else {
        const ey = T.air ? e.y - TILE / 2 : e.y;
        r = (T.radius * unitBoost(z)) / px;
        d = Math.hypot(wx - e.x, wy - ey) / px;
        if (d > Math.max(r * hit.k, hit.min)) continue;
        exact = d <= r;
      }
      const target = this.targetFlags(e, sel);
      out.push({ id: e.id, e, kind: T.kind, rel: target.rel, exact, d, r, intent: tapIntent(sel, target) });
    }
    return out;
  }
  /** the selection as tapIntent's flags (own entities only, TOUCH.md 3.1) */
  selFlags() {
    const own = this.ownSelected();
    const units = own.filter((e) => e.orders);
    const combat = units.filter((e) => !isWorker(e));
    const structs = own.filter((e) => TYPES[e.t].kind === 'building');
    return {
      units: units.length > 0, workers: units.length > combat.length, combat: combat.length > 0, combatUnits: combat,
      structures: structs.length > 0, producers: structs.some((b) => b.done && TYPES[b.t].trains.length > 0), any: this.sel.length > 0,
    };
  }
  /** an entity as tapIntent's target flags */
  targetFlags(t, sel = this.selFlags()) {
    const T = TYPES[t.t];
    const rel = t.owner === this.seat ? 'own' : t.owner < 0 ? 'neutral' : this.allies.has(t.owner) ? 'ally' : 'enemy';
    const me = this.seat >= 0 ? this.game.players[this.seat] : null;
    const own = rel === 'own' && T.kind === 'building';
    return {
      kind: T.kind, rel,
      unfinished: own && !t.done,
      // the simulation has no crew limit (workers queue at the pump), so every finished, linked extractor has room
      crewRoom: own && t.done && T.tags.includes('extractor') && !!t.link,
      stayBuild: own && !t.done && !!me && FACTIONS[me.faction].build === 'stay',
      canHit: rel === 'enemy' && sel.combatUnits.some((e) => canHit(e, t)),
    };
  }
  /** what a touch hold at a screen point would mean (TOUCH.md 2.3), from exact hits only */
  holdAsAt(sx, sy, kind) {
    // a touch placement: the ghost (its footprint plus 16 px) drags; elsewhere a drag pans and nothing holds
    if (this.place) return { holdAs: 'none', on: this.onGhost(sx, sy, 16) ? 'ghost' : 'map' };
    if (this.mode) return { holdAs: 'none', on: 'map' }; // armed modes never hold
    const hit = rankPick(this.pickCands(sx, sy, kind).filter((c) => c.exact));
    const box = this.touchOpts.holdBox;
    if (hit && (hit.rel === 'enemy' || hit.rel === 'ally')) return { holdAs: 'inspect', on: 'map' };
    if (hit) return { holdAs: box ? 'hold' : 'card', on: 'map' };
    if (this.pickShimmer(sx, sy)) return { holdAs: 'inspect', on: 'map' }; // an enemy lying low (H1): its text
    return { holdAs: box ? 'box' : 'none', on: 'map' };
  }

  // ------------------------------------------------------------------ input binding
  bind() {
    const c = this.canvas;
    this.handlers = [];
    const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); this.handlers.push([t, ev, fn, o]); };
    // a text field raising the on-screen keyboard (chat) must not re-lay the map (TOUCH.md 5.6): with the touch UI,
    // a resize that keeps the width while a text field has focus is skipped, and the map re-lays when it loses focus
    const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable); };
    const onResize = () => { if (input.touchUI && typing() && this.canvas.width === Math.floor(this.canvas.clientWidth * this.dpr)) return; this.resize(); };
    on(window, 'resize', onResize);
    if (window.visualViewport) on(window.visualViewport, 'resize', () => { if (!typing() && (this.canvas.width !== Math.floor(this.canvas.clientWidth * this.dpr) || this.canvas.height !== Math.floor(this.canvas.clientHeight * this.dpr))) this.resize(); });
    on(document, 'focusout', () => { if (input.touchUI) setTimeout(() => { if (this.running && !typing()) this.resize(); }, 120); });
    // iOS reports the old size during orientationchange: resize once more a moment later (TOUCH.md 5.6)
    on(window, 'orientationchange', () => setTimeout(() => { if (this.running) this.resize(); }, 150));
    // the touch UI switching on or off changes the layout (a hybrid device)
    this.onInput = () => { if (this.running) { this.resize(); this.inputChanged(); } };
    input.on(this.onInput);
    on(c, 'contextmenu', (e) => e.preventDefault());
    on(c, 'mousedown', (e) => this.onDown(e));
    on(window, 'mousemove', (e) => this.onMove(e));
    on(window, 'mouseup', (e) => this.onUp(e));
    on(c, 'mouseenter', () => (this.mouse.in = true));
    on(document, 'mouseleave', () => (this.mouse.in = false));
    on(c, 'dblclick', (e) => this.onDouble(e));
    on(c, 'wheel', (e) => { e.preventDefault(); if (e.ctrlKey) this.ctrlWheelT = performance.now(); this.zoomAt(e.clientX, e.clientY, wheelZoom(e)); }, { passive: false });
    on(window, 'keydown', (e) => this.onKey(e));
    on(window, 'keyup', (e) => {
      this.keys.delete(e.key);
      if (e.key === 'd' || e.key === 'D') this.keys.delete('D');
      // Patrol with a mouse: releasing Shift ends the route just drawn (docs/AUTOMATION.md 6.1)
      if (e.key === 'Shift' && this.mode && this.mode.k === 'patrol' && this.mode.pts) this.setMode(null);
      // a lone Alt press must not move the focus to the browser's menu bar (Windows, Linux) while it shows tower rings
      if (e.key === 'Alt' && this.running && !this.typingIn(e)) e.preventDefault();
    });
    on(window, 'blur', () => { this.keys.clear(); this.mouse.in = false; this.cancelGesture(); this.tguard.reset(); });
    on(document, 'visibilitychange', () => this.visibility(document.visibilityState));
    // iOS page pinch while a battle runs (TOUCH.md 6.2): Safari ignores user-scalable=no, so block its gesture events.
    // A trackpad pinch on a hybrid iPad or a Mac also arrives as gesturechange: it zooms the map, but only while no
    // finger or pen is on the canvas and no ctrlKey wheel came in the last 100 ms (those zoom by themselves).
    on(document, 'gesturestart', (e) => { e.preventDefault(); this.gScale = e.scale || 1; }, { passive: false });
    on(document, 'gesturechange', (e) => {
      e.preventDefault();
      const k = (e.scale || 1) / (this.gScale || 1);
      this.gScale = e.scale || 1;
      if (this.gest.state() !== 'idle' || performance.now() - (this.ctrlWheelT || -1e9) < 100 || !isFinite(k) || k <= 0) return;
      const x = e.clientX ?? this.canvas.clientWidth / 2, y = e.clientY ?? this.canvas.clientHeight / 2;
      this.zoomAt(x, y, Math.max(0.5, Math.min(2, k)));
    }, { passive: false });
    on(document, 'gestureend', (e) => e.preventDefault(), { passive: false });
    // the window moved to a screen with another pixel ratio: resize the backing store (6.6)
    this.watchDpr();
    on(document, 'fullscreenchange', () => this.resize());
    on(document, 'webkitfullscreenchange', () => this.resize());
    // touch and pen: Pointer Events (6.3); the mouse keeps the handlers above
    on(c, 'pointerdown', (e) => this.onPointer(e, 'down'));
    on(c, 'pointermove', (e) => this.onPointer(e, 'move'));
    on(c, 'pointerup', (e) => this.onPointer(e, 'up'));
    on(c, 'pointercancel', (e) => this.onPointer(e, 'cancel'));
    on(c, 'lostpointercapture', (e) => this.onPointer(e, 'lost'));
    // belt and braces against iOS page scroll, double-tap zoom, the callout and compatibility clicks
    const stop = (e) => { if (e.cancelable) e.preventDefault(); };
    on(c, 'touchstart', stop, { passive: false });
    on(c, 'touchmove', stop, { passive: false });
    on(c, 'touchend', stop, { passive: false });
    on(c, 'touchcancel', () => this.cancelGesture());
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
      // an armed cast: a right click cancels it, here as on the map (docs/ADVANCED.md 8.2)
      if (e.button === 2 && this.mode && this.mode.k === 'cast') { this.setMode(null); return; }
      if (e.button === 2 || (this.mode && this.mode.k !== 'build' && e.button === 0)) { this.commandAt(Math.round(x), Math.round(y), null, e.shiftKey, e.button === 2); return; }
      this.mmDrag = true;
      this.used.minimap = true;
      this.centerOn(x, y);
    });
    on(window, 'mousemove', (e) => { if (this.mmDrag) { const [x, y] = mmAct(e); this.centerOn(x, y); } });
    on(window, 'mouseup', () => (this.mmDrag = false));
    // minimap by touch and pen: down and drag centre the camera; with Move or Attack armed a tap orders. No hold.
    // An armed spell is never cast from the minimap by touch: the tap places (or moves) its ring there and centres the
    // view on it, and the second tap, inside the ring on the map, casts (the two-step guard, docs/ADVANCED.md 8.3)
    on(mm, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' || this.mmPtr != null) return;
      e.preventDefault();
      try { mm.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
      this.mmPtr = e.pointerId;
      const [x, y] = mmAct(e);
      if (this.mode && this.mode.k === 'cast') {
        this.mmOrder = true;
        this.mode.pt = { x: Math.round(x), y: Math.round(y) };
        this.centerOn(x, y);
        if (navigator.vibrate) navigator.vibrate(6);
        this.hud.updateModeBar();
        return;
      }
      if (this.mode && this.mode.k !== 'build') { this.mmOrder = true; this.commandAt(Math.round(x), Math.round(y), null, false, false); return; }
      this.mmOrder = false;
      this.used.minimap = true;
      this.centerOn(x, y);
    });
    on(mm, 'pointermove', (e) => { if (e.pointerId !== this.mmPtr || this.mmOrder) return; const [x, y] = mmAct(e); this.centerOn(x, y); });
    const mmEnd = (e) => { if (e.pointerId === this.mmPtr) this.mmPtr = null; };
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) on(mm, ev, mmEnd);
    on(mm, 'touchstart', stop, { passive: false });
    on(mm, 'touchmove', stop, { passive: false });
    const boxBtn = document.getElementById('boxBtn');
    if (boxBtn) on(boxBtn, 'click', () => { this.touchBox = !this.touchBox; boxBtn.classList.toggle('on', this.touchBox); });
    // the action rail, the mode bar, the placement bar and the coach bubble (TOUCH.md 3.3, 5.1, 2.5, 4.5)
    const btn = (id, fn) => { const b = $(id); if (b) on(b, 'click', fn); };
    btn('armyBtn', () => this.selectArmy());
    btn('idleBtn', () => this.idleWorker());
    btn('alertBtn', () => this.jumpAlertOrHome('auto'));
    btn('queueBtn', () => this.toggleQueue());
    btn('ringsBtn', () => this.toggleRingsAll());
    btn('clearBtn', () => { if (this.clear()) this.coachDone(3); });
    btn('moreBtn', () => this.hud.toggleMore());
    // a button in the ⋯ popover acts, then the popover closes
    const more = $('railMore');
    if (more) on(more, 'click', () => setTimeout(() => this.hud.closeMore(), 0));
    btn('modeX', () => { if (this.mode) this.cancelMode(); else this.queue = false; this.hud.updateModeBar(); });
    btn('placeOk', () => this.placeConfirm());
    btn('placeCancel', () => this.placeCancel());
    btn('coachX', () => this.coachDismiss());
    // overlays (the held tooltip, the info and hold card, the icon menu): the next touch outside closes them and is
    // consumed: no tap, no order, no button (2.3.4). A tap's leftover mouse tooltip goes too (4.2).
    on(window, 'pointerdown', (e) => {
      // audio: the first press of a battle (and any press while iOS has suspended it) unlocks it (6.4)
      if (this.running && (!this.audioOk || audioNeedsUnlock())) { this.audioOk = true; unlockAudio(); }
      if (e.pointerType === 'mouse' || !this.running) return;
      // a new press: the consumed one's click (if the browser sent one at all: a canvas touch sends none) is past
      this.swallowClick = 0;
      if (e.target !== this.canvas) this.tguard.hud(e.clientX, e.clientY, performance.now());
      const H = this.hud;
      if (!H.overlayOpen()) { if (!H.tipHeld && !H.tip.hidden) H.hideTip(); return; }
      if (H.inOverlay(e.target)) return;
      H.closeOverlays();
      e.preventDefault();
      e.stopPropagation();
      this.swallowClick = performance.now() + 700;
      this.tguard.consume(e.pointerId, performance.now()); // a second finger of the same touch gives nothing either
    }, true);
    const lift = (e) => {
      if (e.pointerType === 'mouse' || !this.running) return;
      const t = performance.now();
      this.tguard.lift(e.pointerId, t);
      if (e.type === 'pointerup' && e.target !== this.canvas) this.tguard.hud(e.clientX, e.clientY, t);
    };
    on(window, 'pointerup', lift, true);
    on(window, 'pointercancel', lift, true);
    on(window, 'click', (e) => {
      if (performance.now() < (this.swallowClick || 0)) { this.swallowClick = 0; e.preventDefault(); e.stopPropagation(); return; }
      // a control acts (and may hide) on its click: the touch guard's window runs from here too
      if (this.running && e.detail && (e.pointerType || input.last) !== 'mouse' && e.target !== this.canvas) this.tguard.hud(e.clientX, e.clientY, performance.now());
    }, true);
  }

  /** page hidden: stop gestures, suspend audio, pause a local battle; shown again: offer Resume (6.4, 6.5).
   *  Touch UI only: the desktop (mouse and keyboard) keeps running as before when its tab comes back (1.1 #7). */
  visibility(state) {
    if (state === 'hidden') {
      this.cancelGesture();
      this.tguard.reset();
      if (!input.touchUI) return;
      suspendAudio();
      if (this.local && !this.session.paused && !this.game.over && !this.ended && this.seat >= 0) { this.session.paused = true; this.autoPaused = true; }
      return;
    }
    if (audioNeedsUnlock()) unlockAudio();
    if (!this.autoPaused) return;
    this.autoPaused = false;
    const bar = $('resumeBar'), b = $('resumeBtn');
    if (!bar || !b) { this.session.paused = false; return; }
    bar.hidden = false;
    b.onclick = () => { bar.hidden = true; this.session.paused = false; };
  }
  /** re-run resize() when devicePixelRatio changes (a window moving between screens) */
  watchDpr() {
    if (typeof matchMedia !== 'function' || !this.running) return;
    if (this.dprMq) this.dprMq.removeEventListener('change', this.dprFn);
    this.dprMq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.dprFn = () => { if (this.running) { this.resize(); this.watchDpr(); } };
    this.dprMq.addEventListener('change', this.dprFn);
  }
  /** the battery saver (pause menu, rift.touch.v1): about 30 fps drawing, 1 px per CSS px, fewer effects (6.6) */
  setBattery(b) {
    this.battery = !!b;
    saveTouchPrefs(storage(), { ...loadTouchPrefs(storage()), battery: this.battery });
    this.resize();
  }

  destroy() {
    this.running = false;
    if (activeShell() === this.shell) setShell(null); // back to Chapter 1's shell: screens after a battle never read its tables
    if (this.dprMq) this.dprMq.removeEventListener('change', this.dprFn);
    for (const [t, ev, fn, o] of this.handlers) t.removeEventListener(ev, fn, o);
    this.hud.destroy();
    for (const id of TOUCH_BITS) { const x = $(id); if (x) x.hidden = true; }
    input.off(this.onInput);
    for (const [ev, fn, t] of this.saveHandlers || []) t.removeEventListener(ev, fn);
    this.saveHandlers = null;
    if (this.radio) this.radio.destroy();
    const obj = document.getElementById('objective');
    if (obj) obj.hidden = true;
  }

  /**
   * The backing store (6.6): at most 2 device pixels per CSS px; with the touch UI also at most 2.6 megapixels, and
   * on a phone (short side under 500 px) at most 1.5; 1 after sustained slow frames or with the battery saver.
   * A mouse-only desktop keeps today's rule (2, or 1 when slow).
   */
  resize() {
    const c = this.canvas;
    const cw = c.clientWidth || window.innerWidth, ch = c.clientHeight || window.innerHeight;
    let dpr = Math.min(2, window.devicePixelRatio || 1);
    if (input.touchUI) dpr = Math.max(Math.min(1, dpr), Math.min(dpr, Math.sqrt(MAX_PIXELS / Math.max(1, cw * ch)), Math.min(cw, ch) < 500 ? 1.5 : 2));
    if (this.lowRes || this.battery) dpr = 1;
    this.dpr = dpr;
    c.width = Math.floor(c.clientWidth * dpr);
    c.height = Math.floor(c.clientHeight * dpr);
    this.remeasure();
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
    if (this.mode) {
      if (this.place) { this.place = null; this.refreshCard(); } // a mouse click during a touch placement: the mouse flow
      this.modeClick(e.clientX, e.clientY, e.shiftKey);
      return;
    }
    this.box = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
  }

  onMove(e) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    if (!e.altKey) this.keys.delete('Alt'); // its keyup went elsewhere (Alt+Tab away and back)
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

  /** touch: with own units selected, a box without an own unit changes nothing (TOUCH.md 2.3.1) */
  boxSelect(b, add, touch = false) {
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
    // a base's units drop out of a box that also holds your other units (docs/AUTOMATION.md 5.4): one drag never
    // strips a base; a box of only base units selects them (taking one over on purpose stays easy)
    const free = pick.filter((e) => !govTagged(e));
    if (free.length && free.length < pick.length) pick = free;
    if (touch && !pick.length && this.ownSelected().some((e) => e.orders)) return;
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
    this.setSelection(add ? [...new Set(this.sel.concat(ids))] : ids, touch && add); // a Queue box keeps Queue on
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

  smartAt(sx, sy, shift, kind) {
    const [wx, wy] = this.toWorld(sx, sy);
    const t = this.pick(sx, sy, kind);
    this.commandAt(Math.round(wx), Math.round(wy), t, shift, true, !t && !!this.pickShimmer(sx, sy));
  }

  /** issue an order at world point (x, y); `smart` = right click, otherwise the current mode; `shim`: the point is on an
   *  enemy shimmer (lying low, H1) */
  commandAt(x, y, t, shift, smart, shim = false) {
    const own = this.ownSelected();
    if (!own.length) return;
    shift = shift || this.queue; // the rail's Queue acts as Shift (3.3)
    const big = !!this.fxBig; // a touch order: a larger, longer marker and a flash on the target (3.2)
    const ids = own.map((e) => e.id);
    const units = own.filter((e) => e.orders);
    const m = smart ? null : this.mode;
    if (!m && shim && units.length) {
      // a right click or tap on an enemy shimmer (H1): an attack-move to that point, so the units fire once contact or
      // the hidden units' shots reveal them (a plain move walked them into the ambush; gameplay review H1 2). The sim
      // never hears of the hidden unit: no id is sent.
      this.send({ t: 'attack', ids: units.map((e) => e.id), x, y, q: shift });
      const bs = own.filter((e) => !e.orders);
      if (bs.length) this.send({ t: 'smart', ids: bs.map((e) => e.id), x, y, target: 0, q: shift }); // their rally
      this.renderer.addEvents([{ k: 'click', x, y, color: '#ff5050', big }], () => true, this.animT ?? performance.now());
      sfx('attack');
      return;
    }
    if (!m) {
      this.send({ t: 'smart', ids, x, y, target: t ? t.id : 0, q: shift });
      const enemy = t && t.owner >= 0 && t.owner !== this.seat && !this.allies.has(t.owner);
      const color = enemy ? '#ff5050' : t && (t.owner < 0 || t.owner === this.seat) ? '#ffd23a' : units.length ? '#5dff86' : '#4dc3ff';
      this.renderer.addEvents([{ k: 'click', x, y, color: big ? color : enemy ? '#ff5050' : t && t.owner < 0 ? '#ffd23a' : '#5dff86', big }], () => true, this.animT ?? performance.now());
      if (big && t) this.flashPick(t, color, 400);
      if (units.length) sfx(enemy ? 'attack' : 'move');
      return;
    }
    const keep = shift;
    if (m.k === 'move') this.send({ t: 'move', ids: units.map((e) => e.id), x, y, q: shift });
    else if (m.k === 'attack') {
      if (t && t.owner >= 0 && t.owner !== this.seat) this.send({ t: 'attack', ids: units.map((e) => e.id), target: t.id, q: shift });
      else this.send({ t: 'attack', ids: units.map((e) => e.id), x, y, q: shift });
      this.renderer.addEvents([{ k: 'click', x, y, color: '#ff5050', big }], () => true, this.animT ?? performance.now());
      if (big && t) this.flashPick(t, '#ff5050', 400);
      sfx('attack');
    } else if (m.k === 'gather') {
      if (t) this.send({ t: 'gather', ids: units.map((e) => e.id), target: t.id, q: shift });
    } else if (m.k === 'repair') {
      if (t) this.send({ t: 'repair', ids: units.map((e) => e.id), target: t.id, q: shift });
    } else if (m.k === 'patrol') {
      if (this.patrolAt(x, y, t, shift, units, big)) return;
    } else if (m.k === 'cast') {
      this.castOrder(m.ab, x, y, shift, units, big);
      if (!keep) this.setMode(null);
      return;
    }
    if (big && m.k !== 'attack' && m.k !== 'patrol') {
      this.renderer.addEvents([{ k: 'click', x, y, color: m.k === 'move' ? '#5dff86' : '#ffd23a', big }], () => true, this.animT ?? performance.now());
      if (t && m.k !== 'move') this.flashPick(t, '#ffd23a', 400);
    }
    if (m.k !== 'move' && m.k !== 'attack') sfx('move');
    if (!keep) this.setMode(null);
  }

  /**
   * A point of Patrol mode (docs/AUTOMATION.md 2.1, 2.4, 6): the first point on an own or allied unit or structure,
   * without Queue, guards it (one press of the button serves both); otherwise the first point starts a new route
   * from the group's centre and every further point (Shift held, or Queue on while the mode stays armed) adds a
   * ground point, up to 8. A minimap point is always ground (t null). Returns true when the mode stays armed as it is.
   */
  patrolAt(x, y, t, shift, units, big) {
    const m = this.mode;
    const ids = units.map((e) => e.id);
    if (!ids.length) return false;
    const touch = input.last !== 'mouse';
    const anim = this.animT ?? performance.now();
    const what = patrolPoint(m.pts, shift, this.wardable(t, units), ROUTE_MAX);
    if (what === 'guard') {
      this.send({ t: 'guard', ids, target: t.id, q: false });
      this.renderer.addEvents([{ k: 'click', x: t.x, y: t.y, color: '#6ab8ff', big }], () => true, anim);
      this.flashPick(t, '#6ab8ff', 500);
      if (touch) this.hud.message(`Guard ${TYPES[t.t].name}`, 'info', 1800);
      return false;
    }
    if (what === 'full') { this.hud.message(`A patrol route has at most ${ROUTE_MAX} points`, 'warn'); sfx('error'); return true; }
    if (what === 'new') {
      this.send({ t: 'patrol', ids, x, y, q: shift });
      // the route has the group's centre and this point (one point when both fall on the same tile, as in the sim)
      let cx = 0, cy = 0;
      for (const e of units) { cx += e.x; cy += e.y; }
      const tl = (v) => Math.floor(v / TILE);
      m.pts = tl(Math.trunc(cx / units.length)) === tl(x) && tl(Math.trunc(cy / units.length)) === tl(y) ? 1 : 2;
      if (touch) this.hud.message(shift ? 'Patrol to here · tap more points' : 'Patrol to here', 'info', 1800);
    } else {
      this.send({ t: 'patrol', ids, x, y, add: 1 });
      m.pts++;
    }
    // the mark where the point goes: the centre of its tile (the sim moves it to the nearest walkable tile centre)
    const c = (v) => Math.floor(v / TILE) * TILE + TILE / 2;
    this.renderer.addEvents([{ k: 'click', x: c(x), y: c(y), color: '#5dff86', big }], () => true, anim);
    return false;
  }

  /**
   * An aimed spell at (x, y) (docs/ADVANCED.md 3.5, 8.2): one cast command with every selected unit that has it; the
   * sim picks the caster (ready, nearest, lowest id). Shift or Queue keeps the mode armed, so the next point casts
   * with the next ready caster.
   */
  castOrder(ab, x, y, shift, units, big) {
    const ids = units.filter((e) => (TYPES[e.t].abilities || []).includes(ab)).map((e) => e.id);
    if (!ids.length) return;
    this.send({ t: 'cast', ids, ab, x, y, q: shift });
    this.renderer.addEvents([{ k: 'click', x, y, color: '#8fd0ff', big }], () => true, this.animT ?? performance.now());
    sfx('attack');
  }

  /**
   * A touch tap while an aimed spell is armed (8.3): the always-on two-step state. The first tap places the area ring
   * (mode.pt), a tap inside the ring casts there, a tap outside moves the ring. Clear, ✕ and a two-finger tap cancel.
   */
  castTap(sx, sy) {
    const m = this.mode, A = ABILITIES[m.ab];
    const [wx, wy] = this.toWorld(sx, sy);
    const x = Math.round(wx), y = Math.round(wy);
    const step = castTapStep(m.pt, x, y, castTapRadius(A.radius, this.cam.zoom));
    if (step === 'cast') {
      const units = this.ownSelected().filter((e) => e.orders);
      const keep = this.queue;
      this.fxBig = true;
      try { this.castOrder(m.ab, m.pt.x, m.pt.y, keep, units, true); } finally { this.fxBig = false; }
      if (keep) m.pt = null; else this.setMode(null);
    } else {
      m.pt = { x, y };
      if (navigator.vibrate) navigator.vibrate(6);
    }
    this.hud.updateModeBar();
  }

  /** an own or allied unit or structure that a first Patrol point would guard (not a resource, not the only unit) */
  wardable(t, units) {
    return !!t && t.owner >= 0 && (t.owner === this.seat || this.allies.has(t.owner)) && TYPES[t.t].kind !== 'resource' && !(units.length === 1 && units[0] === t);
  }

  modeClick(sx, sy, shift, kind) {
    const m = this.mode;
    if (m.k === 'build') {
      const gh = this.ghostAt(sx, sy);
      if (!gh) return;
      if (!gh.ok) { this.hud.message('Cannot build there', 'warn'); sfx('error'); return; }
      const workers = this.ownSelected().filter((e) => (TYPES[e.t].builds || []).includes(m.type));
      if (!workers.length) { this.setMode(null); return; }
      if (this.wallRefuses(m.type, gh.tx, gh.ty, false)) return;
      const q = shift || this.queue;
      this.send({ t: 'build', ids: workers.map((e) => e.id), type: m.type, tx: gh.tx, ty: gh.ty, q });
      sfx('place');
      if (!q) { this.setMode(null); this.sub = null; this.hud.refreshCard(true); }
      return;
    }
    const [wx, wy] = this.toWorld(sx, sy);
    this.commandAt(Math.round(wx), Math.round(wy), this.pick(sx, sy, kind), shift, false);
  }

  /** the mouse ghost under a screen point (the tile under the cursor, extractors snap to a free vent) */
  ghostAt(sx, sy) {
    const m = this.mode;
    if (!m || m.k !== 'build') return null;
    const [tx, ty] = this.tileAt(m.type, sx, sy);
    return this.ghostAtTile(m.type, tx, ty);
  }
  /** the top-left tile a structure would take with its centre at screen point (sx, sy); extractors snap to the
   * nearest free vent within 3 tiles (TOUCH.md 2.5) */
  tileAt(type, sx, sy) {
    const T = TYPES[type];
    const [wx, wy] = this.toWorld(sx, sy);
    let tx = Math.round(wx / TILE - T.size[0] / 2), ty = Math.round(wy / TILE - T.size[1] / 2);
    if (T.tags.includes('extractor')) {
      let best = null, bd = Infinity;
      for (const v of this.game.ents) {
        if (!this.freeVent(v)) continue;
        const d = (v.x - wx) ** 2 + (v.y - wy) ** 2;
        if (d < bd) { bd = d; best = v; }
      }
      if (best && bd < (3 * TILE) ** 2) { tx = best.tx; ty = best.ty; }
    }
    return [tx, ty];
  }
  /** a vent nothing stands on, with flux left (the tutorial's freeVent test) */
  freeVent(v) { return !!v && !v.dead && v.t === 'vent' && !v.link && v.amount > 0 && !this.pendingSites.some((p) => p.tx === v.tx && p.ty === v.ty); }
  /** the placement ghost of `type` at tile (tx, ty): ok, per-tile validity, and why it is not ok */
  ghostAtTile(type, tx, ty) {
    const T = TYPES[type];
    const explored = this.vision.exploredAt((tx + 1) * TILE, (ty + 1) * TILE);
    const ok = canPlace(this.game, this.seat, type, tx, ty) && explored;
    const P = this.game.P;
    const ext = T.tags.includes('extractor');
    return { type, tx, ty, ok, why: ok ? '' : explored ? 'Cannot build there' : 'Not explored', owner: this.seat, color: this.game.players[this.seat].color,
      tileOk: ext ? null : (x, y) => walkTile(P, x, y) && this.vision.tileVisible(x, y) !== undefined && this.vision.explored[y * P.w + x] === 1 };
  }

  // ------------------------------------------------------------------ touch placement (TOUCH.md 2.5)
  /** A structure button: the touch flow (ghost, ✓, ✕) when a finger or pen pressed it, the hover ghost otherwise. */
  chooseBuild(type) {
    this.setMode({ k: 'build', type });
    if (this.hud.lastPressType && this.hud.lastPressType !== 'mouse') this.startPlace(type);
  }
  /** Start (or move) the touch placement; at: [tx, ty] or a suggested spot. Centres the camera when it is off screen. */
  startPlace(type, at = null) {
    if (!this.mode || this.mode.k !== 'build' || this.mode.type !== type) this.mode = { k: 'build', type };
    const [tx, ty] = at || this.suggestPlace(type);
    this.place = { type, tx, ty, ok: false, by: 'touch' };
    this.place.ok = this.ghostAtTile(type, tx, ty).ok;
    const T = TYPES[type];
    const c = [(tx + T.size[0] / 2) * TILE, (ty + T.size[1] / 2) * TILE];
    // the whole ghost in the clear map, not only its centre (touch pass: a Habitat ghost half under a phone's
    // left column, a Barracks ghost under the strip)
    const r = this.ghostRect(), v = this.viewRect();
    if (r.left < v.left + 4 || r.right > v.right - 4 || r.top < v.top + 4 || r.bottom > v.bottom - 4) this.centerOn(c[0], c[1]);
    this.canvas.style.cursor = '';
    this.hud.refreshCard(true);
  }
  /** where the ghost first appears: the hook (the tutorial's marked spot), the last spot, near the builder, a free vent */
  suggestPlace(type) {
    const T = TYPES[type];
    const ok = (at) => at && this.ghostAtTile(type, at[0], at[1]).ok && !this.reserved(type, at[0], at[1]);
    const v = this.viewRect();
    const onScreen = (at) => { const [sx, sy] = this.toScreen((at[0] + T.size[0] / 2) * TILE, (at[1] + T.size[1] / 2) * TILE); return sx >= v.left && sx <= v.right && sy >= v.top && sy <= v.bottom; };
    const hook = this.placeHint || this.opts.placeHint;
    const hint = hook ? hook(type) : null;
    if (ok(hint)) return hint;
    const last = this.lastPlace[type];
    if (ok(last) && onScreen(last)) return last;
    const [cwx, cwy] = this.toWorld(v.left + v.w / 2, v.top + v.h / 2);
    const workers = this.ownSelected().filter((e) => (TYPES[e.t].builds || []).includes(type));
    let w = null, wd = Infinity;
    for (const e of workers) { const d = (e.x - cwx) ** 2 + (e.y - cwy) ** 2; if (d < wd) { wd = d; w = e; } }
    const ox = w ? w.x : cwx, oy = w ? w.y : cwy;
    if (T.tags.includes('extractor')) {
      // the nearest free vent, preferring one in view
      let best = null, bd = Infinity;
      for (const e of this.game.ents) {
        if (!this.freeVent(e) || !this.vision.exploredAt(e.x, e.y)) continue;
        const d = (e.x - ox) ** 2 + (e.y - oy) ** 2 + (onScreen([e.tx, e.ty]) ? 0 : 1e12);
        if (d < bd) { bd = d; best = e; }
      }
      if (best) return [best.tx, best.ty];
    } else {
      // the simulation's search keeps a free border (not on the ore line); the client's ring search is the fallback
      const cx = Math.floor(ox / TILE), cy = Math.floor(oy / TILE);
      const f = findPlacement(this.game, this.seat, type, cx, cy, 14, 1);
      if (ok(f)) return f;
      const at = this.nextSpot(type, cx - (T.size[0] >> 1), cy - (T.size[1] >> 1), true);
      if (at) return at;
    }
    return [Math.round(cwx / TILE - T.size[0] / 2), Math.round(cwy / TILE - T.size[1] / 2)];
  }
  /** drop ordered spots no own worker still holds a build order for (failed: not enough ore, cancelled, lost); a
   *  spot keeps a 2 s grace while its command is on its way to the simulation, and none outlives 30 s */
  prunePending(now) {
    if (!this.pendingSites.length) return;
    const held = new Set();
    for (const e of this.game.ents) {
      if (e.dead || e.owner !== this.seat || !e.orders) continue;
      for (const o of e.orders) if (o.k === 'build') held.add(`${o.tx},${o.ty}`);
    }
    this.pendingSites = this.pendingSites.filter((p) => now - p.t < 30000 && (now - p.t < 2000 || held.has(`${p.tx},${p.ty}`)));
  }
  /** a spot ordered a moment ago (its site is not up yet) */
  reserved(type, tx, ty) {
    const [w, h] = TYPES[type].size;
    return this.pendingSites.some((p) => tx < p.tx + p.w && tx + w > p.tx && ty < p.ty + p.h && ty + h > p.ty);
  }
  /** the nearest valid spot around tile (tx, ty), ring by ring, skipping spots just ordered (Queue: tap, tap, tap) */
  nextSpot(type, tx, ty, includeSelf = false) {
    const T = TYPES[type];
    if (T.tags.includes('extractor')) {
      let best = null, bd = Infinity;
      for (const e of this.game.ents) {
        if (!this.freeVent(e) || !this.vision.exploredAt(e.x, e.y)) continue;
        const d = (e.tx - tx) ** 2 + (e.ty - ty) ** 2;
        if (d < bd) { bd = d; best = e; }
      }
      return best ? [best.tx, best.ty] : null;
    }
    for (let r = includeSelf ? 0 : 1; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const x = tx + dx, y = ty + dy;
          if (this.reserved(type, x, y) || !this.ghostAtTile(type, x, y).ok) continue;
          return [x, y];
        }
    }
    // the simulation's own search (a spot with a free border) as a last resort
    return findPlacement(this.game, this.seat, type, tx + (T.size[0] >> 1), ty + (T.size[1] >> 1));
  }
  /** move the touch ghost so its centre sits at screen point (sx, sy) */
  moveGhostTo(sx, sy) {
    const p = this.place;
    if (!p) return;
    const [tx, ty] = this.tileAt(p.type, sx, sy);
    if (tx === p.tx && ty === p.ty) return;
    p.tx = tx; p.ty = ty;
    p.ok = this.ghostAtTile(p.type, tx, ty).ok && !this.reserved(p.type, tx, ty);
    this.hud.refreshCard(false);
  }
  /** the ghost's screen rect (CSS px) */
  ghostRect() {
    const p = this.place;
    if (!p) return null;
    const T = TYPES[p.type];
    const [x0, y0] = this.toScreen(p.tx * TILE, p.ty * TILE);
    const [x1, y1] = this.toScreen((p.tx + T.size[0]) * TILE, (p.ty + T.size[1]) * TILE);
    return { left: x0, top: y0, right: x1, bottom: y1 };
  }
  onGhost(sx, sy, pad = 0) {
    const r = this.ghostRect();
    return !!r && sx >= r.left - pad && sx <= r.right + pad && sy >= r.top - pad && sy <= r.bottom + pad;
  }
  /** ✓: build where the ghost stands (q with Queue on); an invalid spot only explains why */
  placeConfirm() {
    const p = this.place;
    if (!p) return;
    this.prunePending(performance.now());
    const gh = this.ghostAtTile(p.type, p.tx, p.ty);
    if (!gh.ok || this.reserved(p.type, p.tx, p.ty)) {
      this.hud.message(gh.why || 'Cannot build there', 'warn');
      sfx('error');
      this.ghostFlash = performance.now() + 500;
      return;
    }
    const workers = this.ownSelected().filter((e) => (TYPES[e.t].builds || []).includes(p.type));
    if (!workers.length) { this.placeCancel(); return; }
    if (this.wallRefuses(p.type, p.tx, p.ty, true)) return;
    const T = TYPES[p.type];
    this.send({ t: 'build', ids: workers.map((e) => e.id), type: p.type, tx: p.tx, ty: p.ty, q: this.queue });
    sfx('place');
    this.lastPlace[p.type] = [p.tx, p.ty];
    const now = performance.now();
    this.pendingSites = this.pendingSites.filter((s) => now - s.t < 30000);
    this.pendingSites.push({ tx: p.tx, ty: p.ty, w: T.size[0], h: T.size[1], t: now });
    this.renderer.addEvents([{ k: 'click', x: (p.tx + T.size[0] / 2) * TILE, y: (p.ty + T.size[1] / 2) * TILE, color: '#ffd23a', big: true }], () => true, this.animT ?? now);
    if (this.queue) {
      // Queue: the ghost stays, on the next valid spot beside the one just placed
      const at = this.nextSpot(p.type, p.tx, p.ty);
      if (at) { p.tx = at[0]; p.ty = at[1]; p.ok = this.ghostAtTile(p.type, at[0], at[1]).ok; }
      else p.ok = false;
      this.hud.refreshCard(true);
      return;
    }
    this.setMode(null);
    this.sub = null;
    this.hud.refreshCard(true);
  }
  /** ✕: end the placement (back to the build menu); Queue switches off with it (3.3) */
  placeCancel() {
    this.queue = false;
    this.setMode(null);
    this.hud.refreshCard(true);
  }

  /** a key event aimed at a text field or a select (chat): the game leaves it alone */
  typingIn(e) {
    const tag = (e.target && e.target.tagName) || '';
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  onKey(e) {
    if (this.typingIn(e)) return;
    if (!this.running) return;
    const k = e.key;
    // Alt held: every known tower's range ring. A lone Alt is kept from the browser (its menu bar would take the
    // focus); Alt+Tab still reaches the system, but the game keys handled before the e.altKey check below (arrows,
    // digits, Space, Backspace, Escape) take Alt+key too, so Alt+Left/Right pan the camera instead of going back/forward
    if (k === 'Alt') { e.preventDefault(); this.keys.add('Alt'); return; }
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
      if (this.sub) { this.subBack(); return; }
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
    if (k === 'F2') { e.preventDefault(); this.selectArmy(); return; }
    if (k === ' ') { e.preventDefault(); if (this.lastAlert) this.centerOn(this.lastAlert.x, this.lastAlert.y); return; }
    if (k === 'Backspace') { e.preventDefault(); this.jumpAlertOrHome('home'); return; }
    if (k.startsWith('Arrow')) { this.keys.add(k); e.preventDefault(); return; }
    if (k === '+' || k === '=') { this.zoomAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2, 1.15); return; }
    if (k === '-' || k === '_') { this.zoomAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2, 1 / 1.15); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // D held shows the deployed reach of the selected units that can deploy (Deep Tier M5; deployPeek)
    if (k === 'd' || k === 'D') {
      this.keys.add('D');
      // a held D only shows the reach: its key repeats must not switch again (Anchor, then Pack once anchored, ...)
      if (e.repeat && this.hud.slots && this.hud.slots[MODE_SLOT] && this.hud.slots[MODE_SLOT].deploy) { e.preventDefault(); return; }
    }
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

  /**
   * every own non-worker unit on the map (F2, Army on the rail); a second call within PAIR_MS centres on it. Units on
   * Patrol or Guard are left out and counted (docs/AUTOMATION.md 5.4), so one press never cancels a patrol.
   */
  selectArmy() {
    const all = this.game.ents.filter((e) => !e.dead && e.owner === this.seat && e.orders && !e.inside && !isWorker(e));
    const army = all.filter((e) => !autoOrder(e) && !govTagged(e));
    const busy = all.filter((e) => autoOrder(e)).length;
    const based = all.filter((e) => !autoOrder(e) && govTagged(e)).length; // a base's units (5.4)
    const why = [busy ? `${busy} on patrol or guard` : '', based ? `${based} at bases not selected` : ''].filter(Boolean).join(', ');
    if (!army.length) { this.hud.message(why ? `No army to select: ${why}` : 'No army yet'); return; }
    if (why) this.hud.message(`Army: ${army.length} unit${army.length === 1 ? '' : 's'} (${why})`, 'info', 2200);
    const now = performance.now();
    const again = now - (this.lastArmyTap || -1e9) < G.PAIR_MS;
    this.lastArmyTap = now;
    this.setSelection(army.map((e) => e.id));
    sfx('select');
    if (again) {
      let x = 0, y = 0;
      for (const e of army) { x += e.x; y += e.y; }
      x /= army.length; y /= army.length;
      // the unit nearest the middle, so a split army does not centre on empty ground
      let best = army[0], bd = Infinity;
      for (const e of army) { const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < bd) { bd = d; best = e; } }
      this.centerOn(best.x, best.y);
    }
  }
  /** 'alert' (Space): the last alert; 'home' (Backspace): the main buildings in turn; 'auto' (Alert on the rail):
   * the last alert while it is under 15 s old, else home */
  jumpAlertOrHome(kind = 'auto') {
    const a = this.lastAlert;
    const recent = a && performance.now() - (a.t || 0) < 15000;
    if (kind === 'alert' || (kind === 'auto' && recent)) { if (a) this.centerOn(a.x, a.y); return; }
    const hubs = this.game.ents.filter((e) => !e.dead && e.owner === this.seat && TYPES[e.t].tags.includes('hub')).sort((p, q) => p.id - q.id);
    if (!hubs.length) { if (a) this.centerOn(a.x, a.y); return; }
    this.homeIx = this.homeIx === undefined ? 0 : (this.homeIx + 1) % hubs.length;
    const h = hubs[this.homeIx % hubs.length];
    this.centerOn(h.x, h.y);
  }
  /** the rail's Queue: every order, placement and box behaves as with Shift held until it goes off (3.3) */
  toggleQueue() {
    this.queue = !this.queue;
    this.queueT = performance.now();
    // Queue off ends a patrol route being tapped point by point (docs/AUTOMATION.md 6.2)
    if (!this.queue && this.mode && this.mode.k === 'patrol' && this.mode.pts) this.setMode(null);
    this.hud.updateRail(performance.now());
    this.hud.updateModeBar();
  }
  /** the rail's Rings: every known tower's range ring until it is tapped again (as holding Alt) */
  toggleRingsAll() {
    this.ringsAll = !this.ringsAll;
    // lit while on: it shows every patrol route even when the menu leaves tower rings out (docs/AUTOMATION.md 2.6)
    $('ringsBtn')?.classList.toggle('on', this.ringsAll);
    $('ringsBtn')?.classList.toggle('dim', !this.rings.alt && !this.ringsAll);
  }
  /** a pause-menu Automation setting ('work' | 'repair'), saved in rift.auto.v1 and sent as a pref command */
  setAutoPref(k, on) {
    this.autoPrefs = saveAutoPrefs(storage(), { ...this.autoPrefs, [k]: on });
    if (!this.spectator && !this.session.rep) for (const c of prefCommands(this.game, this.seat, this.autoPrefs)) this.send(c);
  }
  /**
   * The one-time tip (3.1): the third time one of your workers stands idle right after it finished a building (Forge)
   * or started a warp-in (Lumen) while Back to work is off. ev: the 'built' or 'placed' event; the builder is the idle
   * worker of yours (not a base's) beside the footprint.
   */
  backToWorkTip(ev) {
    const g = this.game;
    const pl = g.players[this.seat];
    if (!pl || this.autoPrefs.tip || this.autoPrefs.work || g.noAuto || this.client) return;
    const T = TYPES[ev.t];
    const r = ((T.size ? Math.max(T.size[0], T.size[1]) : 1) / 2 + 1.5) * TILE;
    const idle = g.ents.some((e) => !e.dead && e.owner === this.seat && e.orders && !e.orders.length && !e.inside && !govTagged(e)
      && TYPES[e.t].tags.includes('worker') && Math.abs(e.x - ev.x) <= r && Math.abs(e.y - ev.y) <= r);
    if (!idle || ++this.builtCount < 3) return;
    this.autoPrefs = saveAutoPrefs(storage(), { ...this.autoPrefs, tip: true });
    this.hud.message('Tip: Pause menu, Automation, Back to work sends workers back to mining after a build', 'info', 6000);
  }
  /**
   * The one-time tip (H1, AUTOMATION.md 4.4): the first time a unit of yours lies low, looked at twice a second while
   * the game is Deep Tier and the tip was never shown (saved in rift.veil.v1).
   */
  veilTip() {
    const g = this.game;
    if (g.tech !== 'deep' || this.spectator || this.client || this.seat < 0) return;
    if (!this.veilPrefs) this.veilPrefs = loadVeilPrefs(storage());
    if (this.veilPrefs.tip) return;
    const e = g.ents.find((x) => !x.dead && x.owner === this.seat && x.veil && lyingLow(x));
    if (!e) return;
    this.veilPrefs = saveVeilPrefs(storage(), { tip: true });
    // no map point: a phone's one-lane strip leaves a message with a point to the Alert dot (gameplay review H1 1)
    this.hud.message(`Tip: ${tipText(e.t)}`, 'info', 6500);
  }
  /** the menu's ring settings ({ rings: 'all' | 'sel' | 'off', sight, detect }), saved in rift.rings.v1 */
  setRingPrefs(p) {
    this.ringPrefs = saveRingPrefs(storage(), { ...this.ringPrefs, ...p });
    this.rings = ringLayers(this.ringPrefs);
    this.hud.updateRail(performance.now());
  }
  /** the deployed reach shows (Deep Tier M5, docs/ADVANCED.md 4.4): D held, or the card's Deploy button under the
   *  mouse or held on touch (the hold that shows its tooltip) */
  deployPeek() {
    const h = this.hud, slots = h.slots;
    if (!slots || !slots[MODE_SLOT] || !slots[MODE_SLOT].deploy) return false;
    return this.keys.has('D') || h.tipHover === MODE_SLOT || !!(h.pressing && h.pressing.i === MODE_SLOT);
  }

  /** the armed structures this side knows (ranges.js knownTowers), at most 150 ms old */
  knownTowers(now) {
    if (this.towerMemo && now - this.towerMemo.t < 150 && now >= this.towerMemo.t) return this.towerMemo.list;
    const vis = this.vision;
    const list = knownTowers(this.game, { seat: this.seat, allies: this.allies, all: this.spectator, visibleAt: (x, y) => vis.visibleAt(x, y), memory: vis.memory });
    this.towerMemo = { t: now, list };
    return list;
  }
  /** an enemy structure remembered in the fog under a screen point (its last-seen footprint), for the hover ring */
  /** whether the hovered id (a live entity or a structure remembered in the fog) would get a hover ring */
  hoverHasRing(id) {
    const e = this.game.byId.get(id);
    if (e) return ringTiles(e) > 0;
    const m = this.vision && this.vision.memory ? this.vision.memory.get(id) : null;
    return !!m && ringTiles(m.t) > 0;
  }
  pickMemory(sx, sy) {
    if (this.spectator) return 0;
    const [wx, wy] = this.toWorld(sx, sy);
    const vis = this.vision;
    for (const [id, m] of vis.memory) {
      const T = TYPES[m.t];
      if (!T || !T.size) continue;
      if (Math.abs(wx - m.x) <= (T.size[0] * TILE) / 2 && Math.abs(wy - m.y) <= (T.size[1] * TILE) / 2 && !vis.visibleAt(m.x, m.y)) return id;
    }
    return 0;
  }
  /** a map, card or chip input: Queue stays on while the player keeps playing */
  touchInput() { this.queueT = performance.now(); }
  /** disarm Move, Attack, Gather or Repair (✕ on the mode bar, Clear): Queue goes with it */
  cancelMode() {
    this.queue = false;
    this.setMode(null);
  }
  /** the hold card's buttons (4.3): the same commands as the card or a right click, then the card closes */
  holdAction(a, e) {
    const own = this.ownSelected();
    const units = own.filter((u) => u.orders);
    const workers = units.filter(isWorker);
    const q = this.queue;
    const mark = (color) => { this.renderer.addEvents([{ k: 'click', x: e.x, y: e.y, color, big: true }], () => true, this.animT ?? performance.now()); this.flashPick(e, color, 400); };
    switch (a) {
      case 'repair': this.send({ t: 'repair', ids: workers.map((u) => u.id), target: e.id, q }); mark('#ffd23a'); sfx('move'); break;
      case 'return': this.send({ t: 'return', ids: workers.filter((u) => u.carry).map((u) => u.id), q }); mark('#ffd23a'); sfx('move'); break;
      case 'gather': this.send({ t: 'gather', ids: workers.map((u) => u.id), target: e.id, q }); mark('#ffd23a'); sfx('move'); break;
      case 'move': this.send({ t: 'move', ids: units.map((u) => u.id), x: e.x, y: e.y, q }); mark('#5dff86'); sfx('move'); break;
      case 'rally': this.fxBig = true; this.commandAt(e.x, e.y, e, false, true); this.fxBig = false; break;
      case 'selectType': this.selectSameType(e); break;
      case 'autonomy': this.setSelection([e.id]); this.sub = 'auto'; this.setMode(null); sfx('select'); break;
      case 'stopPatrol': {
        // the held unit, and the selected units patrolling or guarding with it
        const ids = new Set([e.id]);
        if (this.sel.includes(e.id)) for (const u of units) if (autoOrder(u)) ids.add(u.id);
        this.send({ t: 'stop', ids: [...ids] });
        mark('#ffffff'); sfx('select');
        break;
      }
      default: this.setSelection([e.id]); if (e.owner === this.seat) sfx('select'); this.flashPick(e);
    }
  }
  /** client mirror of the simulation's canRepair (src/sim/game.js) for the selected workers */
  canRepairTarget(t) {
    if (!t || t.owner !== this.seat || this.seat < 0) return false;
    if (FACTIONS[this.game.players[this.seat].faction].build !== 'stay') return false;
    if (!this.ownSelected().some((e) => isWorker(e) && e !== t)) return false;
    const T = TYPES[t.t];
    if (T.kind === 'building') return t.done && t.hp < T.hp;
    return T.tags.includes('mech') && t.hp < T.hp;
  }
  /** the info or hold card opened: coach mark 2 is learnt */
  onCardOpened() { this.coachDone(2); }
  coachDone(id) {
    if (!this.coach || input.last === 'mouse') return;
    if (this.coach.done(id)) this.coachSave();
  }
  coachDismiss() { if (this.coach && this.coach.dismiss()) this.coachSave(); const c = $('coach'); if (c) c.hidden = true; }
  coachSave() {
    this.coachPrefs = { ...loadTouchPrefs(storage()), coach: this.coach.seen() };
    saveTouchPrefs(storage(), this.coachPrefs);
    if (this.coach.finished()) { this.coach = null; const c = $('coach'); if (c) c.hidden = true; }
  }

  /** the first portrait battle on a phone: a dismissible tip in the strip (5.5), remembered in rift.touch.v1 */
  portraitHint() {
    if (this.portraitDone || this.spectator || !input.touchUI || layoutClass() !== 'phoneP') return;
    this.portraitDone = true;
    const prefs = loadTouchPrefs(storage());
    if (prefs.portraitHint) return;
    saveTouchPrefs(storage(), { ...prefs, portraitHint: true });
    this.hud.stripMessage('Tip: turn your phone sideways for a wider view.', 'info', 8000, true);
  }

  idleWorker() {
    const idle = this.game.ents.filter((e) => !e.dead && e.owner === this.seat && e.orders && TYPES[e.t].tags.includes('worker') && !e.orders.length && !e.inside && !govTagged(e));
    if (!idle.length) { this.hud.message('No idle workers'); return; }
    this.idleIx = ((this.idleIx || 0) + 1) % idle.length;
    const w = idle[this.idleIx];
    this.setSelection([w.id]);
    this.centerOn(w.x, w.y);
  }

  // ------------------------------------------------------------------ touch and pen (TOUCH.md 2.3, 6.3)
  /** Pointer Events on the canvas for touch and pen; the mouse returns at once (its own handlers stay). */
  onPointer(e, phase) {
    if (e.pointerType === 'mouse') return;
    const type = e.pointerType === 'pen' ? 'pen' : 'touch';
    const x = e.clientX, y = e.clientY, t = performance.now();
    if (phase === 'down') {
      e.preventDefault(); // no compatibility mouse events
      if (!this.running) return;
      // an open overlay (the info card, hold card, sheets: step 5) takes the touch that closes it (2.3.4)
      if (this.overlayOpen && this.overlayOpen()) { this.closeOverlays(); return; }
      // part of a touch that closed an overlay, or a double tap's second tap through a control that hid itself
      if (this.tguard.drop(e.pointerId, x, y, t)) return;
      // a palm, or a finger landing on the screen edge (an iOS system swipe), starts nothing (3.7)
      if (rejectTouch({ type, width: e.width, x, y, W: window.innerWidth, H: window.innerHeight })) return;
      try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      // a pen barrel button acts as a right click
      if (type === 'pen' && e.button === 2) { if (this.mode) this.setMode(null); else this.smartAt(x, y, false, 'pen'); return; }
      this.lastKind = type;
      this.touchInput();
      const { holdAs, on } = this.gest.state() === 'idle' ? this.holdAsAt(x, y, type) : { holdAs: 'none', on: 'map' };
      const boxNow = this.touchBox && !this.mode;
      this.onGesture(this.gest.down({ id: e.pointerId, x, y, t, type, holdAs, on, boxNow }));
    } else if (phase === 'move') {
      if (this.gest.has(e.pointerId)) this.onGesture(this.gest.move({ id: e.pointerId, x, y, t }));
    } else if (phase === 'up') {
      if (this.gest.has(e.pointerId)) this.onGesture(this.gest.up({ id: e.pointerId, x, y, t }));
    } else if (this.gest.has(e.pointerId)) {
      // pointercancel, or capture lost while the pointer was still part of a gesture (pointerup releases it first)
      this.cancelGesture();
    }
  }

  /** a touch box in screen px: its first corner from the world point where it started (it may have scrolled) */
  boxFrom(ev) {
    if (!this.boxW) return { x0: ev.x0, y0: ev.y0, x1: ev.x1, y1: ev.y1 };
    const [x0, y0] = this.toScreen(this.boxW[0], this.boxW[1]);
    return { x0, y0, x1: ev.x1, y1: ev.y1 };
  }
  /** System interruption: no tap, no box select, no order; the camera keeps its place. */
  cancelGesture() {
    if (!this.gest) return;
    this.onGesture(this.gest.cancel(performance.now()));
  }

  /** Map gesture events to actions. */
  onGesture(evs) {
    const kind = this.lastKind || 'touch';
    for (const ev of evs) {
      switch (ev.k) {
        case 'tap':
          this.box = null; this.boxW = null; this.ring = null;
          this.tapAt(ev.x, ev.y, ev.n, kind);
          break;
        case 'pan':
          if (!ev.dx && !ev.dy) break;
          this.used.pan = true;
          this.cam.x -= ev.dx / this.cam.zoom;
          this.cam.y -= ev.dy / this.cam.zoom;
          this.clampCam();
          break;
        case 'panStart': this.ring = null; break;
        case 'holdFeedback': this.ring = { x: ev.x, y: ev.y, f: ev.f, label: ev.label }; break;
        case 'held': this.ring = { x: ev.x, y: ev.y, f: 1, label: 'info' }; break;
        // the box's first corner is kept in the world, so the edge scroll in frame() can move the camera under it
        case 'boxStart': this.ring = null; this.boxW = this.toWorld(ev.x, ev.y); this.box = { x0: ev.x, y0: ev.y, x1: ev.x, y1: ev.y }; break;
        case 'box': this.box = this.boxFrom(ev); break;
        case 'boxEnd':
          this.box = null;
          this.boxSelect(this.boxFrom(ev), this.queue, true);
          this.boxW = null; // with Queue on, a box adds to the selection (2.2)
          if (this.touchBox) { this.touchBox = false; document.getElementById('boxBtn')?.classList.remove('on'); }
          this.coachDone(1);
          break;
        case 'card': {
          this.ring = null;
          // hold and lift on an own entity or a resource: the hold card (4.3); nothing exact under the finger: a tap
          const hit = rankPick(this.pickCands(ev.x, ev.y, kind).filter((c) => c.exact));
          if (hit) { this.hud.holdCard(hit.e, ev.x, ev.y); if (navigator.vibrate) navigator.vibrate(8); }
          else if (this.pickShimmer(ev.x, ev.y)) this.hud.inspectShimmer(ev.x, ev.y, true); // lying low (H1)
          else this.tapAt(ev.x, ev.y, 1, kind);
          break;
        }
        case 'inspect': {
          // the info card follows the entity under the finger; moving onto ground keeps the last one (4.3)
          this.ring = null;
          const hit = rankPick(this.pickCands(ev.x, ev.y, kind).filter((c) => c.exact));
          if (hit) this.hud.inspect(hit.e, ev.x, ev.y);
          else if (this.pickShimmer(ev.x, ev.y)) this.hud.inspectShimmer(ev.x, ev.y, true); // lying low (H1)
          else if (this.hud.inspectId) { const e0 = this.game.byId.get(this.hud.inspectId); if (e0 && !e0.dead) this.hud.placeInspect(ev.x, ev.y); }
          break;
        }
        case 'inspectEnd': this.hud.uninspect(1500); break;
        case 'ghostStart': {
          // drag the ghost by where it was grabbed, so it does not jump under the finger
          const r = this.ghostRect();
          if (!r) break;
          this.ghostDrag = { ox: (r.left + r.right) / 2 - ev.x, oy: (r.top + r.bottom) / 2 - ev.y, x: ev.x, y: ev.y, sx: ev.x, sy: ev.y };
          break;
        }
        case 'ghost':
          if (!this.ghostDrag) break;
          this.ghostDrag.x = ev.x; this.ghostDrag.y = ev.y;
          this.moveGhostTo(ev.x + this.ghostDrag.ox, ev.y + this.ghostDrag.oy);
          break;
        case 'ghostEnd': this.ghostDrag = null; break;
        case 'pinchStart':
          this.ring = null; this.box = null;
          this.pinch = { d: Math.max(1, ev.d), z: this.cam.zoom, mx: ev.mx, my: ev.my, cx: this.cam.x, cy: this.cam.y };
          break;
        case 'pinch': {
          const P = this.pinch;
          if (!P) break;
          // zoom around the midpoint and pan with it: the world point under the first midpoint follows the fingers
          const z = Math.max(ZMIN, Math.min(ZMAX, P.z * (ev.d / P.d)));
          const wx = P.cx + P.mx / P.z, wy = P.cy + P.my / P.z;
          this.cam.zoom = z;
          this.cam.x = wx - ev.mx / z;
          this.cam.y = wy - ev.my / z;
          this.clampCam();
          break;
        }
        case 'pinchEnd': this.pinch = null; break;
        case 'twoTap': if (this.clear()) this.coachDone(3); break;
        case 'cancel':
          this.box = null; this.boxW = null; this.ring = null; this.pinch = null; this.ghostDrag = null;
          this.hud.uninspect(0);
          break;
        default: // panEnd
      }
    }
  }

  /** A touch tap at a screen point: an armed mode takes it; otherwise the tap rules decide (TOUCH.md 3.1). */
  tapAt(sx, sy, n, kind) {
    // a touch placement: a tap on the ground moves the ghost there (only ✓ builds, 2.5)
    if (this.place) { if (!this.onGhost(sx, sy)) this.moveGhostTo(sx, sy); return; }
    // a touch during a mouse placement switches to the touch flow, with the ghost at the tap
    if (this.mode && this.mode.k === 'build') { this.startPlace(this.mode.type, this.tileAt(this.mode.type, sx, sy)); return; }
    // an aimed spell has its own two taps, whatever the Confirm orders setting (docs/ADVANCED.md 8.3)
    if (this.mode && this.mode.k === 'cast') { this.castTap(sx, sy); return; }
    if (this.mode) {
      if (this.confirmGate(sx, sy, this.mode.k[0].toUpperCase() + this.mode.k.slice(1))) return;
      this.fxBig = true; try { this.modeClick(sx, sy, false, kind); } finally { this.fxBig = false; } return;
    }
    let t = this.pick(sx, sy, kind);
    // a tap on an enemy shimmer (lying low, H1) with no unit of yours selected to order: its card, as a hold shows it
    if (!t && n === 1 && !this.ownSelected().some((e) => e.orders) && this.pickShimmer(sx, sy)) { this.hud.inspectShimmer(sx, sy, true); return; }
    // the second tap of a double tap means the unit the first tap picked: that tap selected it, so this one would
    // otherwise need an exact hit (2.4) and a finger a few px off would give a move order instead
    const prev = this.lastTapPick;
    if (n === 2 && prev && performance.now() - prev.t < 1000) { const e = this.game.byId.get(prev.id); if (e && !e.dead && (!t || t.id !== e.id)) t = e; }
    this.lastTapPick = null;
    const sel = this.selFlags();
    const intent = tapIntent(sel, t ? this.targetFlags(t, sel) : null);
    const shim = !t && intent === 'order' && sel.units && !!this.pickShimmer(sx, sy); // an enemy shimmer: attack-move (H1)
    if (intent === 'order' && this.confirmGate(sx, sy, shim ? 'Attack' : tapLabel(sel, t ? this.targetFlags(t, sel) : null) || 'Order')) return;
    // double tap a unit: every unit of that type on screen (a second order tap on a building stays an order)
    if (n === 2 && t && t.owner === this.seat && (TYPES[t.t].kind === 'unit' || intent === 'select')) { this.selectSameType(t); this.flashPick(t); return; }
    if (intent === 'order') {
      const [wx, wy] = this.toWorld(sx, sy);
      this.fxBig = true;
      try { this.commandAt(Math.round(wx), Math.round(wy), t, false, true, shim); } finally { this.fxBig = false; }
      return;
    }
    if (intent !== 'select') return;
    if (!t) { this.setSelection([]); return; }
    this.setSelection([t.id]);
    if (t.owner === this.seat) { sfx('select'); this.lastTapPick = { id: t.id, t: performance.now() }; }
    this.flashPick(t);
  }
  /**
   * Confirm orders (3.5, pause menu, off by default): the first order tap leaves a dashed marker with the verb and
   * returns true (the caller gives no order); a second tap within 40 px and 2.5 s returns false, and the order is
   * given there. A tap elsewhere moves the marker; Clear drops it. Without the setting: false at once.
   */
  confirmGate(sx, sy, verb) {
    if (!this.confirmOrders) return false;
    const now = performance.now(), P = this.pendingOrder;
    const at = P ? this.toScreen(P.wx, P.wy) : null;
    if (confirmStep(P && { sx: at[0], sy: at[1], t: P.t }, sx, sy, now) === 'commit') { this.pendingOrder = null; return false; }
    const [wx, wy] = this.toWorld(sx, sy);
    this.pendingOrder = { wx, wy, t: now, verb };
    return true;
  }
  setConfirmOrders(b) {
    this.confirmOrders = !!b;
    this.pendingOrder = null;
    saveTouchPrefs(storage(), { ...loadTouchPrefs(storage()), confirm: this.confirmOrders });
  }
  /** outline an entity for a moment: white after a touch selects it (2.4), the order colour after an order (3.2) */
  flashPick(t, color = '#ffffff', ms = 300) { this.pickFlash = { id: t.id, until: performance.now() + ms, ms, color }; }

  overlayOpen() { return !!this.hud.overlayOpen(); }
  closeOverlays() { this.hud.closeOverlays(); }
  /** one step back out of the build menu: the Advanced page (Deep Tier) to the first page, the first page out */
  subBack() {
    this.sub = this.sub === 'adv' ? 'build' : null;
    this.hud.refreshCard(true);
  }
  /** what clear() would do now (the rail label, 3.3) */
  clearLevel() {
    if (this.overlayOpen()) return 'overlay';
    if (this.pendingOrder) return 'confirm';
    if (this.place) return 'place';
    if (this.mode) return 'mode';
    if (this.sub) return 'sub';
    if (this.queue) return 'queue';
    if (this.sel.length) return 'selection';
    return null;
  }
  /**
   * Clear, in its own order (TOUCH.md 3.3): an open overlay, a placement, an armed mode, the build submenu, Queue,
   * the selection. Never presses an Esc card button (Cancel construction, Cancel last). Returns what it cleared.
   */
  clear() {
    const lvl = this.clearLevel();
    switch (lvl) {
      case 'overlay': this.closeOverlays(); break;
      case 'confirm': this.pendingOrder = null; break;
      case 'place': this.placeCancel(); break;
      case 'mode': this.cancelMode(); break;
      case 'sub': this.subBack(); break;
      case 'queue': this.queue = false; break;
      case 'selection': this.setSelection([]); break;
      default:
    }
    if (lvl) { this.hud.updateRail(performance.now()); this.hud.updateModeBar(); }
    return lvl;
  }

  /** edge scrolling needs a real mouse or trackpad somewhere (any-pointer: an iPad trackpad counts, 1.3) */
  finePointer() {
    if (this.fineMq === undefined) this.fineMq = typeof matchMedia === 'function' ? matchMedia('(any-pointer: fine)') : null;
    return !!(this.fineMq && this.fineMq.matches);
  }

  /** the hold ring and the pick flash, drawn over the map in CSS px */
  drawTouch(now) {
    const ctx = this.renderer.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const R = this.ring;
    if (R) {
      const r = 30;
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0009';
      ctx.beginPath(); ctx.arc(R.x, R.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = R.label === 'box' ? '#5dff86' : '#3fd0ff';
      ctx.beginPath(); ctx.arc(R.x, R.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, R.f))); ctx.stroke();
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000c';
      ctx.strokeText(R.label === 'box' ? 'Box' : 'Info', R.x, R.y - r - 8);
      ctx.fillStyle = '#fff';
      ctx.fillText(R.label === 'box' ? 'Box' : 'Info', R.x, R.y - r - 8);
    }
    // spots ordered by the touch placement whose site is not up yet: a dashed outline, so Queue walls read
    if (this.place && this.pendingSites.length) {
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,210,58,0.8)';
      for (const p of this.pendingSites) {
        if (this.game.ents.some((e) => !e.dead && e.queue && e.tx === p.tx && e.ty === p.ty)) continue; // the site is up
        const [x0, y0] = this.toScreen(p.tx * TILE, p.ty * TILE);
        ctx.strokeRect(x0 + 2, y0 + 2, p.w * this.cam.zoom - 4, p.h * this.cam.zoom - 4);
      }
      ctx.setLineDash([]);
    }
    const C = this.pendingOrder;
    if (C) { // Confirm orders: the dashed marker with its verb, until the second tap (3.5)
      const [x, y] = this.toScreen(C.wx, C.wy);
      ctx.globalAlpha = Math.max(0.3, 1 - (now - C.t) / CONFIRM.ms);
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffd23a';
      ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000c';
      const label = `${C.verb}? Tap again`;
      ctx.strokeText(label, x, y - 30);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, x, y - 30);
      ctx.globalAlpha = 1;
    }
    const F = this.pickFlash;
    if (F) {
      const e = now < F.until ? this.game.byId.get(F.id) : null;
      if (!e || e.dead) this.pickFlash = null;
      else {
        const T = TYPES[e.t];
        const [sx, sy] = this.toScreen(e.x, T.air ? e.y - TILE / 2 : e.y);
        const r = T.size ? (Math.max(T.size[0], T.size[1]) * this.cam.zoom) / 2 + 4 : (T.radius / TILE) * this.cam.zoom * unitBoost(this.cam.zoom) + 6;
        ctx.globalAlpha = Math.max(0, (F.until - now) / (F.ms || 300));
        ctx.lineWidth = 3;
        ctx.strokeStyle = F.color || '#ffffff';
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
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
    fx.perfQ = Math.max(0.35, Math.min(this.battery ? 0.6 : 1, (fx.perfQ ?? 1) + (this.slowAvg > 22 ? -0.01 : this.slowAvg < 18 ? 0.004 : 0)));
    this.slowTip(now);
    if (!this.lowRes && this.dpr > 1 && this.slowAvg > 30 && now - (this.startT || (this.startT = now)) > 3000) { this.lowRes = true; this.resize(); }
    const alpha = this.session.update(dt);
    const g = this.game;
    // animation clock: everything drawn (units, effects, terrain) animates on it, so a pause freezes the picture
    if (this.animT === undefined) this.animT = now;
    else if (!this.session.paused) this.animT += dt;
    const anim = this.animT;
    // touch holds fire on time even while the finger is still; the first frame measures the clear map rect
    const gev = this.gest.tick(now);
    if (gev.length) this.onGesture(gev);
    if (!this.measured) { this.measured = true; this.remeasure(); }
    // camera scroll
    const sp = (this.cam.zoom < 30 ? 30 : this.cam.zoom) * 0 + 900 / this.cam.zoom;
    let dx = 0, dy = 0;
    if (this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('ArrowUp')) dy -= 1;
    if (this.keys.has('ArrowDown')) dy += 1;
    if (this.mouse.in && !this.box && !this.pan && document.hasFocus() && input.last === 'mouse' && this.finePointer()) {
      if (this.mouse.x <= EDGE) dx -= 1;
      if (this.mouse.x >= window.innerWidth - EDGE) dx += 1;
      if (this.mouse.y <= EDGE) dy -= 1;
      if (this.mouse.y >= window.innerHeight - EDGE) dy += 1;
    }
    if (dx || dy) { this.cam.x += (dx * sp * dt) / 1000 / 1; this.cam.y += (dy * sp * dt) / 1000; this.clampCam(); this.used.pan = true; }
    // a finger dragging the ghost near the edge of the clear map scrolls the camera (TOUCH.md 2.1 EDGE_PX)
    if (this.ghostDrag && this.place && this.gest.state() === 'ghost') {
      // only toward an edge the finger moved to: a ghost grabbed near the edge and dragged inwards stays put
      const v = this.viewRect(), f = this.ghostDrag;
      const ex = f.x < v.left + G.EDGE_PX && f.x < f.sx ? -1 : f.x > v.right - G.EDGE_PX && f.x > f.sx ? 1 : 0;
      const ey = f.y < v.top + G.EDGE_PX && f.y < f.sy ? -1 : f.y > v.bottom - G.EDGE_PX && f.y > f.sy ? 1 : 0;
      if (ex || ey) {
        const k = ((G.EDGE_SPEED / this.cam.zoom) * dt) / 1000;
        this.cam.x += ex * k; this.cam.y += ey * k;
        this.clampCam();
        this.moveGhostTo(f.x + f.ox, f.y + f.oy);
      }
    }
    // the same while a finger drags a box (2.1): the first corner stays on its world point
    if (this.boxW && this.box && this.gest.state() === 'box') {
      const v = this.viewRect(), b = this.box;
      const ex = b.x1 < v.left + G.EDGE_PX && b.x1 < b.x0 ? -1 : b.x1 > v.right - G.EDGE_PX && b.x1 > b.x0 ? 1 : 0;
      const ey = b.y1 < v.top + G.EDGE_PX && b.y1 < b.y0 ? -1 : b.y1 > v.bottom - G.EDGE_PX && b.y1 > b.y0 ? 1 : 0;
      if (ex || ey) {
        const k = ((G.EDGE_SPEED / this.cam.zoom) * dt) / 1000;
        this.cam.x += ex * k; this.cam.y += ey * k;
        this.clampCam();
        this.box = this.boxFrom(b);
      }
    }
    // events
    const evs = this.session.drainEvents();
    if (evs.length) this.handleEvents(evs, anim);
    // lying low (H1): the one-time tip, looked at twice a second (not only on frames with events)
    if (g.tech === 'deep' && now - (this.lastVeilTip || 0) >= 500) { this.lastVeilTip = now; this.veilTip(); }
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
    // prune dead selection, and an enemy that went into hiding (lying low, H1: the card would tell where it is)
    const gone = (id) => { const e = g.byId.get(id); return !e || e.dead || (e.veil && !this.spectator && e.owner !== this.seat && !seenBy(g, e, this.seat)); };
    if (this.sel.length && this.sel.some(gone)) {
      this.sel = this.sel.filter((id) => !gone(id));
      this.hud.refreshCard(true);
    }
    // ... and the info card of an enemy that went into hiding (a touch hold or tap keeps it up to 6 s: its health and
    // statuses would stay live; engine review H1 5)
    if (this.hud.inspectId && this.hud.inspectKind !== 'shimmer' && gone(this.hud.inspectId)) this.hud.hideInspect();
    // hover
    const mouseLive = this.mouse.in && input.last === 'mouse' && this.gest.state() === 'idle';
    if (mouseLive) {
      const h = this.pick(this.mouse.x, this.mouse.y);
      this.hover = h ? h.id : this.pickMemory(this.mouse.x, this.mouse.y);
      // the shimmer of an enemy lying low under the cursor (H1): its text on the info card beside the cursor
      const shim = !h && !this.mode && this.renderer.shimmer && this.renderer.shimmer.length && this.pickShimmer(this.mouse.x, this.mouse.y);
      if (shim) this.hud.inspectShimmer(this.mouse.x + 0, this.mouse.y, false);
      else this.hud.unshimmer();
      // (a right click on a shimmer attack-moves there: the attack cursor)
      if (!this.mode) this.canvas.style.cursor = shim ? (this.ownSelected().some((e) => e.orders) ? 'crosshair' : '') : this.hoverCursor(h);
      else if (this.mode.k === 'patrol') {
        const guard = patrolPoint(this.mode.pts, this.keys.has('Shift') || this.queue, this.wardable(h, this.ownSelected().filter((e) => e.orders))) === 'guard';
        const cur = patrolCursor(guard ? 'guard' : 'route');
        if (this.canvas.style.cursor !== cur) this.canvas.style.cursor = cur;
      }
    }
    // the touch placement's ghost stays where it was put; the mouse ghost follows the cursor
    const P = this.place;
    const ghost = P ? { ...this.ghostAtTile(P.type, P.tx, P.ty), ok: P.ok, outline: true, flash: now < this.ghostFlash }
      : this.mode && this.mode.k === 'build' && mouseLive ? this.ghostAt(this.mouse.x, this.mouse.y) : null;
    if (ghost && ghost.ok) ghost.wall = this.ghostWall(ghost.type, ghost.tx, ghost.ty);
    // range rings: the hovered entity (or the one on the open touch info card), the Alt view, known enemy towers
    // while placing (the ghost turns orange inside one's reach)
    const R = this.rings;
    // the hover ring settles (100 ms on a new entity) so it does not flicker across a packed army; this.hover itself
    // (health bars, the cursor) stays immediate. Only an entity with a ring counts: moving from a worker or a melee
    // unit straight onto a tower shows the tower's ring at once (client-ui review)
    const ringHover = settleHover(this.hoverRing, mouseLive && this.hover && this.hoverHasRing(this.hover) ? this.hover : 0, now);
    const peek = (mouseLive && ringHover) || (this.hud.inspectId && this.hud.inspectEl && !this.hud.inspectEl.hidden ? this.hud.inspectId : 0);
    const altRings = R.alt && (this.keys.has('Alt') || this.ringsAll);
    const towers = altRings || (ghost && R.threat && !this.spectator) ? this.knownTowers(now) : null;
    if (ghost && ghost.ok && R.threat && towers) {
      const foes = towers.filter((o) => o.owner !== this.seat && !this.allies.has(o.owner));
      ghost.danger = !!(foes.length && towerReaching(ghost.type, ghost.tx, ghost.ty, foes));
    }
    const selSet = new Set(this.sel);
    // the battery saver draws every second frame while frames are fast (about 30 fps); the simulation is unaffected
    this.skipDraw = this.battery && dt < 25 && !this.skipDraw;
    if (!this.skipDraw) this.renderer.draw({
      cam: this.cam, alpha, seat: this.seat, sel: selSet, hover: this.hover, box: this.box, ghost, vision: this.vision,
      now: anim, showAll: this.spectator, allies: this.allies, dpr: this.dpr, rings: R, peek, altRings, towers,
      // queued orders' waypoint lines: while Shift is held, or while Queue is on; numbered on the touch UI (3.3)
      showPaths: this.keys.has('Shift') || (this.queue && input.touchUI), wpNums: input.touchUI,
      // every own patrol route and guard tether: Alt held, or the rail's Rings toggle (docs/AUTOMATION.md 2.6)
      allRoutes: this.keys.has('Alt') || this.ringsAll,
      aim: this.aim(mouseLive),
      deployPeek: this.deployPeek(),
    });
    if (this.marks.length && !this.skipDraw) this.drawMarks(now);
    if (this.pendingOrder && now - this.pendingOrder.t > CONFIRM.ms) this.pendingOrder = null;
    if ((this.ring || this.pickFlash || this.pendingOrder || (this.place && this.pendingSites.length)) && !this.skipDraw) this.drawTouch(now);
    this.updatePlaceBar();
    // the Resume bar goes once the battle runs again by any route (the pause menu's Resume, a speed button)
    if (!this.session.paused && this.resumeBar && !this.resumeBar.hidden) { this.resumeBar.hidden = true; this.autoPaused = false; }
    if (!this.hudT || now - this.hudT > 120) {
      this.hudT = now;
      // Queue goes off by itself after a while without map, card or chip input, while nothing is armed (3.3)
      if (this.queue && !this.mode && now - this.queueT > this.queueIdleMs) this.queue = false;
      this.prunePending(now);
      // units walking into the ghost's footprint make it invalid
      if (P) P.ok = this.ghostAtTile(P.type, P.tx, P.ty).ok && !this.reserved(P.type, P.tx, P.ty);
      this.hud.updateTop(g, this.seat);
      this.hud.updatePanel(false);
      this.hud.refreshCard(false);
      this.hud.updateRail(now);
      this.hud.updateModeBar();
      this.updateCoach();
      this.hud.updateLane(now);
      this.portraitHint();
      this.hud.drawMinimap({ vision: this.vision, seat: this.seat, showAll: this.spectator, allies: this.allies });
    }
    if (g.over && !this.ended) {
      this.ended = true;
      this.decided();
      setTimeout(() => { if (this.running) this.opts.onEnd(g, this.session); }, 1800); // not after the view was left
    }
    if (g.goal && this.shell.goalHud && now - this.goalT >= 250) { this.goalT = now; this.goalLine(); }
    if (this.opts.onFrame) this.opts.onFrame(this, now);
    requestAnimationFrame((t) => this.frame(t));
  }

  /**
   * The aim of an armed cast for the renderer (casting.js): at the cursor with a mouse, at the placed ring on touch
   * (nothing before the first tap). The units it would affect count only enemies the seat sees.
   */
  aim(mouseLive) {
    const m = this.mode;
    if (!m || m.k !== 'cast' || this.seat < 0) return null;
    let x, y, pinned = false;
    if (m.pt) { x = m.pt.x; y = m.pt.y; pinned = true; }
    else if (mouseLive) { const w = this.toWorld(this.mouse.x, this.mouse.y); x = Math.round(w[0]); y = Math.round(w[1]); }
    else return null;
    const seen = (px, py) => this.spectator || this.vision.visibleAt(px, py);
    const a = castAim(this.game, this.seat, this.ownSelected().filter((e) => e.orders), m.ab, x, y, seen);
    this.aimStat = a ? { caster: a.caster ? a.caster.id : 0, hits: a.hits.length, inRange: a.inRange, pinned } : null;
    return a ? { aim: a, x, y, pinned } : null;
  }

  /** a phone battle under 40 fps for 20 s: one tip, ever, that the battery saver exists (6.6) */
  slowTip(now) {
    if (this.batteryTipped || this.battery || !input.touchUI || !/^phone/.test(layoutClass())) return;
    if (this.slowAvg <= 25 || this.session.paused) { this.slowSince = 0; return; }
    if (!this.slowSince) { this.slowSince = now; return; }
    if (now - this.slowSince < 20000) return;
    this.batteryTipped = true;
    const prefs = loadTouchPrefs(storage());
    if (prefs.batteryTip) return;
    saveTouchPrefs(storage(), { ...prefs, batteryTip: true });
    this.hud.stripMessage('Running slow? Menu ☰, then Battery saver.', 'info', 6000, true);
  }

  /** #placeBar: 12 px below the ghost, else above, beside it, whichever lies fully in the clear map (2.5) */
  updatePlaceBar() {
    const bar = $('placeBar');
    if (!bar) return;
    const P = this.place;
    if (!P || !input.touchUI) { if (!bar.hidden) bar.hidden = true; return; }
    if (bar.hidden) { bar.hidden = false; this.pbSize = null; }
    if (!this.pbSize) this.pbSize = [bar.offsetWidth, bar.offsetHeight];
    const [bw, bh] = this.pbSize;
    const r = this.ghostRect(), v = this.viewRect();
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    const spots = [[cx - bw / 2, r.bottom + 12], [cx - bw / 2, r.top - 12 - bh], [r.right + 12, cy - bh / 2], [r.left - 12 - bw, cy - bh / 2]];
    const inside = ([x, y]) => x >= v.left && y >= v.top && x + bw <= v.right && y + bh <= v.bottom;
    let at = spots.find(inside);
    if (!at) at = [Math.max(v.left, Math.min(v.right - bw, spots[0][0])), Math.max(v.top, Math.min(v.bottom - bh, spots[0][1]))];
    bar.style.transform = `translate(${Math.round(at[0])}px, ${Math.round(at[1])}px)`;
    const ok = $('placeOk');
    if (ok && ok.classList.contains('bad') === !!P.ok) ok.classList.toggle('bad', !P.ok);
  }
  /** the coach bubble (4.5): one mark at a time, on touch, while no mode bar is up */
  updateCoach() {
    const box = $('coach');
    if (!box) return;
    const mark = this.coach && input.touchUI && input.last !== 'mouse' ? this.coach.update(this.animT ?? 0) : null;
    const show = !!mark; // the lane decides whether it shows now (lowest priority, 5.1)
    if (show && $('coachText').textContent !== mark.text) $('coachText').textContent = mark.text;
    if (box.hidden === show) box.hidden = !show;
  }

  /** pulsing rings on the map; a mark off screen gets an arrow at the screen edge pointing to it */
  drawMarks(now) {
    const ctx = this.renderer.ctx;
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    // keep arrows inside the clear map: today's constants with a mouse, the measured rect with the touch UI
    const vr = input.touchUI ? this.viewRect() : null;
    const bottom = vr ? vr.bottom : H - (W < 600 ? 130 : W < 900 ? 160 : 210);
    const top = vr ? vr.top + 24 : 70, minX = vr ? vr.left + 28 : 28, maxX = vr ? vr.right - 28 : W - 28;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const pulse = 0.5 + 0.5 * Math.sin(now / 180);
    for (const m of this.marks) {
      const [sx, sy] = this.toScreen(m.x, m.y);
      const r = Math.max(10, (m.r || 1) * this.cam.zoom) * (1 + 0.12 * pulse);
      const col = m.color || '#ffd23a';
      // touch UI: a ring whose centre is under the HUD (or just past the screen edge with its rim showing) is
      // hidden by the chrome, so it gets the arrow too (touch pass: the Defend mark under a phone's card)
      const hidden = vr && (sx < vr.left - r / 2 || sx > vr.right + r / 2 || sy < vr.top - r / 2 || sy > vr.bottom + r / 2);
      if (sx >= -r && sx <= W + r && sy >= -r && sy <= H + r) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.55 + 0.45 * pulse;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.35;
        ctx.beginPath(); ctx.arc(sx, sy, r + 6 + 6 * pulse, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
        if (!hidden) continue;
      }
      // edge arrow
      const cx = vr ? (vr.left + vr.right) / 2 : W / 2, cy = vr ? (vr.top + vr.bottom) / 2 : Math.min(H / 2, bottom / 2);
      const ang = Math.atan2(sy - cy, sx - cx);
      const ax = Math.max(minX, Math.min(maxX, cx + Math.cos(ang) * W));
      let ay = Math.max(top, Math.min(bottom - 20, cy + Math.sin(ang) * H));
      // never under the docked tutorial panel (touch UI): step past it on the side away from the clear map's edge
      const tp = vr && $('tutPanel');
      if (tp && !tp.hidden) {
        const p = tp.getBoundingClientRect();
        if (p.width && ax > p.left - 16 && ax < p.right + 16 && ay > p.top - 16 && ay < p.bottom + 16) ay = (p.top + p.bottom) / 2 > cy ? p.top - 18 : p.bottom + 18;
      }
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

  /** a base's quiet "complete" lines: at most one per base every 20 s (docs/AUTOMATION.md 5.7) */
  govQuiet(id, now) { return (this.govThrottle || (this.govThrottle = govThrottle()))(id, now); }

  handleEvents(evs, now) {
    const g = this.game;
    const seat = this.seat;
    const visible = (x, y) => this.spectator || this.vision.visibleAt(x, y);
    // lying low (H1): an automatic heal (Weld, Refrain) from or onto an enemy hidden from this seat draws nothing
    if (g.tech === 'deep' && !this.spectator) evs = veilEvents(g, seat, evs);
    // the worker alert (docs/ADVANCED.md 8.4, Deep Tier M6): an enemy marker or bramble zone over own workers, once per
    // 30 s, looked at every 10th step and only while the sim has any
    if (seat >= 0 && (g.hits.length || g.zones.length) && g.tick % 10 === 0 && now - (this.lastMarkAlert || -1e9) > 30000
      && workersUnderMarker(g, seat, (t) => TYPES[t].tags.includes('worker'))) {
      this.lastMarkAlert = now;
      this.hud.message('Your workers are under a marker', 'danger', 2600);
    }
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
              this.hud.message(building ? 'Your base is under attack' : 'Your forces are under attack', 'danger', 2600, { x: ev.x, y: ev.y });
              sfx('alert');
            }
            this.lastAlert = { x: ev.x, y: ev.y, t: performance.now() };
            this.pings.push({ x: ev.x, y: ev.y, t0: now, color: '#ff4040' });
            if (this.pings.length > 12) this.pings.shift();
          }
          break;
        case 'err':
          if (ev.owner === seat) { this.hud.message(ev.msg, 'warn'); sfx('error'); }
          break;
        case 'built':
          // a base's own build (docs/AUTOMATION.md 5.7): one quiet line per base every 20 s, no sound, no alert jump
          if (ev.owner === seat && ev.gov) { if (this.govQuiet(ev.gov, now)) this.hud.message(govBuiltText(g, ev), 'info', 2000); }
          else if (ev.owner === seat) { if (FACTIONS[g.players[seat].faction].build === 'stay' && TYPES[ev.t].kind === 'building') this.backToWorkTip(ev); this.lastAlert = { x: ev.x, y: ev.y, t: performance.now() }; this.hud.message(`${TYPES[ev.t].name} complete`, 'info', 2600, { x: ev.x, y: ev.y }); sfx('built'); }
          break;
        case 'placed':
          if (ev.owner === seat && !ev.gov && FACTIONS[g.players[seat].faction].build === 'warp') this.backToWorkTip(ev);
          break;
        case 'trained':
          if (ev.owner === seat && !ev.gov && onScreen(ev.x, ev.y)) sfx('trained');
          break;
        case 'gov':
          // Base Autonomy (5.7): activation, loss, mined out, attack (at most once per 30 s in the sim), error, Take
          if (ev.owner === seat) {
            const text = govMessage(g, ev);
            if (!text) break;
            if (ev.m === 'attack') {
              // the base's line is the attack alert itself (same 9 s throttle, sound and Alert jump as "Your base is
              // under attack"), so a governed base never makes a raid quieter
              this.lastAlert = { x: ev.x, y: ev.y, t: performance.now() };
              if (now - (this.lastAttackMsg || -1e9) > 9000 && !onScreen(ev.x, ev.y)) { this.lastAttackMsg = now; this.hud.message(text, 'danger', 2600, { x: ev.x, y: ev.y }); sfx('alert'); }
            } else this.hud.message(text, ev.m === 'lost' || ev.m === 'error' ? 'warn' : 'info', ev.m === 'on' ? 4500 : 3200, ev.m === 'lost' || ev.m === 'mined' ? { x: ev.x, y: ev.y } : null);
            if (ev.m === 'error') sfx('error');
          }
          break;
        case 'research':
          // research a base on Full started (AUTOMATION.md 5.7): its quiet line with the base's name, no sound
          if (ev.owner === seat && ev.gov) this.hud.message(govResearchText(g, ev), 'info', 2600);
          else if (ev.owner === seat) { this.hud.message(UPGRADES[ev.up] ? `${armorName(g.players[seat].faction, ev.up)} complete` : 'Research complete'); sfx('built'); }
          break;
        case 'salvaged':
          if (ev.owner === seat) {
            const W = salvageWords(g.players[seat].faction);
            const got = [ev.ore ? `+${ev.ore} ore` : '', ev.flux ? `+${ev.flux} flux` : ''].filter(Boolean).join(', ');
            this.hud.message(`${TYPES[ev.t].name} ${W.past}${got ? `: ${got}` : ''}`, 'info', 2600, { x: ev.x, y: ev.y });
            if (onScreen(ev.x, ev.y)) sfx('built');
          }
          break;
        case 'pulse': {
          // Rift Pulse (2.2.2): the caster's team learns where the enemy is; its enemies get a fair warning (no place)
          const caster = g.players[ev.owner];
          if (this.spectator) this.hud.message(`${caster.name} cast a Rift Pulse`, 'info', 2600, { x: ev.x, y: ev.y });
          else if (ev.owner === seat || this.allies.has(ev.owner)) {
            const secs = Math.round(PULSE.duration / TPS);
            this.hud.message(ev.owner === seat ? `Rift Pulse: enemy positions revealed for ${secs} s` : `${caster.name}'s Rift Pulse: enemy positions revealed for ${secs} s`, 'info', 4000);
            sfx('pulse');
          } else {
            this.hud.message('An enemy Rift Pulse revealed your positions', 'danger', 4000);
            sfx('alert');
          }
          break;
        }
        case 'defeat':
          this.hud.message(`${g.players[ev.owner].name} has been defeated`, ev.owner === seat ? 'danger' : 'info');
          // a campaign battle ends when the commander's own seat is out, even while an ally fights on (5.4)
          if (this.client && ev.owner === seat && !g.over && !this.ended) {
            this.ended = true;
            this.decided({ eliminated: true });
            setTimeout(() => { if (!this.running) return; this.session.paused = true; this.opts.onEnd(g, this.session, { eliminated: true }); }, 1800);
          }
          break;
        case 'aiTakeover':
          // hold: the player lost the connection and may come back (rooms.js); our own seat: main.js has the banner
          if (ev.hold) { if (ev.owner !== seat) this.hud.message(`${g.players[ev.owner].name}'s seat is covered by a computer player until they return`); }
          else this.hud.message(`${g.players[ev.owner].name} left: the computer takes over`);
          break;
        case 'aiRelease':
          // the owner took the seat back: they see "You are back in control.", the others "<name> is back" (main.js)
          break;
        default:
      }
    }
  }
}

/** a unit or structure a base gives orders to (u.gov = its hub id; a hub's own b.gov is its state object) */
const govTagged = (e) => typeof e.gov === 'number' && e.gov > 0;

export { FACTIONS };
