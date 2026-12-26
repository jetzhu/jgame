// The tutorial panel and highlights (docs/CAMPAIGN.md 7.2). Drives the pure controller of campaign/tutorial.js from
// the live game: builds the step context from the GameUI (7.3) about four times a second, sends the controller's
// system commands through the session, puts its lines on the radio, pauses the simulation on steps 0 and 18, shows
// the panel (Varga's portrait, title, text, control line, progress dots, Continue / Skip step / Skip tutorial) and
// the highlights (a pulsing outline over a DOM element, or a ring on the map with an edge arrow when off screen).
// Nothing important is covered: when a highlight would lie under the panel, the panel moves to the opposite side.
//
//   const tut = new TutorialUI({ restore, onEnd, statsHTML, showScreen, table });
//   table: the step table (campaign/tutorial.js KETTLE by default; Chapter 2's Proving passes ch2/proving.js PROVING):
//   its text, step count, debrief step, debrief lines, title, objectives, placement spots, no-nudge steps, the step
//   hold-to-box starts at (holdBoxFrom) and the build steps whose touch ✓ is highlighted (placeSteps).
//   new GameUI(session, { ..., onFrame: (ui, now) => tut.frame(ui, now) });
//   onEnd(kind, result): kind 'won' (debrief Continue), 'skipped' (Skip tutorial, confirmed), 'restart' (the
//   Command Yard was lost: start again from step 0); result = controller.result() ({ skipped, tips, ahead }).
//   tut.save() -> the controller state to store with the battle (5.6); tut.destroy().
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { createTutorial, KETTLE } from '../campaign/tutorial.js';
import { portraitURL } from './portraits.js';
import { renderDebrief } from './comms.js';
import { input, layoutClass } from './input-mode.js';

const $ = (id) => document.getElementById(id);
const EVAL_MS = 250;
const HL_COLOR = '#ffd23a';

/** The step context of 7.3 from a GameUI. */
export function tutorialContext(ui, touch) {
  const c = ui.canvas, z = ui.cam.zoom;
  const vw = c.clientWidth / z, vh = c.clientHeight / z;
  // the centre of the clear map rect, as GameUI.centerOn (docs/TOUCH.md 5.1)
  const v = ui.viewRect ? ui.viewRect() : { left: 0, top: 0, w: c.clientWidth, h: c.clientHeight - 150 };
  const cx = ui.cam.x + (v.left + v.w / 2) / z, cy = ui.cam.y + (v.top + v.h / 2) / z;
  return {
    game: ui.game, sel: ui.selected(), cam: [Math.floor(cx), Math.floor(cy)],
    view: { x0: Math.floor(ui.cam.x), y0: Math.floor(ui.cam.y), x1: Math.floor(ui.cam.x + vw), y1: Math.floor(ui.cam.y + vh) },
    groups: ui.groups, used: ui.used, ui: { sub: ui.sub, mode: ui.mode, place: ui.place || null, box: !!ui.touchBox }, touch,
  };
}

const overlap = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const MIN_ZOOM = 14; // play.js ZMIN

export class TutorialUI {
  constructor({ restore = null, onEnd = () => {}, statsHTML = null, showScreen = null, table = KETTLE } = {}) {
    this.T = table;
    this.tut = createTutorial(table, { restore });
    // steps whose map ring is the goal of a camera move (Kettle Yard's 1 Look around, 2 The minimap): never nudge there
    this.noNudge = new Set(table.noNudge || []);
    this.onEnd = onEnd;
    this.statsHTML = statsHTML;
    this.showScreen = showScreen;
    this.ui = null;
    this.lastEval = -1e9;
    this.shownStep = -1;
    this.alt = false;
    this.finished = false;
    this.hlBoxes = [];
    this.lastPing = -1e9;
    this.panel = $('tutPanel');
    this.hlLayer = $('tutHl');
  }

  attach(ui) {
    this.ui = ui;
    // the touch ghost appears on the step's marked spot (docs/TOUCH.md 2.5, 7.2): Kettle Yard's ring of steps 7 and 9,
    // the highlighted vent of step 8
    ui.placeHint = (type) => this.placeHint(type);
    const P = this.panel;
    P.hidden = false;
    P.classList.toggle('touch', input.touchUI); // the docked one-line panel follows the touch-sized HUD (render re-checks)
    P.classList.remove('open', 'alt');
    $('tutFace').src = portraitURL('varga', 64);
    $('tutContinue').onclick = () => this.cont();
    $('tutSkip').onclick = () => { if (this.tut.skipStep(this.ctx())) this.evaluate(true); };
    $('tutSkipAll').onclick = () => { $('tutConfirm').hidden = false; };
    $('tutNo').onclick = () => { $('tutConfirm').hidden = true; };
    $('tutYes').onclick = () => { $('tutConfirm').hidden = true; this.tut.skipAll(); this.finish('skipped'); };
    $('tutChev').onclick = () => { P.classList.toggle('open'); if (this.view) this.render(false); };
    $('tutSkip').textContent = this.T.text.skipStep;
    $('tutSkipAll').textContent = this.T.text.skipTutorial;
    $('tutConfirmText').textContent = this.T.text.skipConfirm;
    $('tutConfirm').hidden = true;
    $('tutDots').innerHTML = Array.from({ length: this.T.steps.length }, () => '<i></i>').join('');
    this.evaluate(true);
  }

  placeHint(type) {
    const ui = this.ui, T = TYPES[type];
    if (!ui || !T || !T.size) return null;
    if (T.tags.includes('extractor')) {
      for (const h of (this.view && this.view.highlights) || []) for (const id of h.ents || []) {
        const v = ui.game.byId.get(id);
        if (v && v.t === 'vent' && !v.link) return [v.tx, v.ty];
      }
      return null;
    }
    const at = this.T.spot ? this.T.spot(ui.game, type) : null;
    return at ? [at[0] - (T.size[0] >> 1), at[1] - (T.size[1] >> 1)] : null;
  }

  /** touch wording: the last pointer was a finger or a pen, read at every use (docs/TOUCH.md 1.3, 7.2) */
  get touch() { return input.last !== 'mouse'; }

  ctx() { return tutorialContext(this.ui, this.touch); }

  /** GameUI opts.onFrame */
  frame(ui, now) {
    if (this.finished) return;
    if (!this.ui) this.attach(ui);
    if (now - this.lastEval >= EVAL_MS) { this.lastEval = now; this.evaluate(false); }
    if (this.finished) return;
    const v = this.view;
    // steps 0 and 18 hold the simulation until Continue
    if (v && v.paused && !this.ui.session.game.over) this.ui.session.paused = true;
    this.placeHighlights(now);
  }

  evaluate(force) {
    const ui = this.ui;
    if (!ui) return;
    const ctx = this.ctx();
    const out = this.tut.update(ctx);
    for (const c of out.cmds) ui.session.system(c);
    for (const s of out.say) ui.say(s.line, s.pri);
    if (out.end === 'restart' && !this.finished) {
      this.finished = true;
      this.clearHighlights();
      // kept so destroy() can cancel it: a player who leaves (Save and exit) in these 2.6 s must not be pulled back
      // into a restarted drill (C4 review)
      this.restartT = setTimeout(() => { this.restartT = 0; if (!this.destroyed) this.onEnd('restart', this.tut.result()); }, 2600);
      return;
    }
    this.view = this.tut.view(ctx);
    // Kettle Yard's steps 0 to 3 teach panning and tapping: no hold-to-box yet, so a resting finger cannot box (TOUCH.md
    // 7.2); the table says from which step (the Proving: from the start)
    if (ui.touchOpts) ui.touchOpts.holdBox = this.view.step >= (this.T.holdBoxFrom ?? 4);
    if (this.view.step === this.T.debriefStep) { this.debrief(); return; }
    this.render(force || out.changed);
  }

  render(stepChanged) {
    const v = this.view;
    const P = this.panel;
    if (stepChanged || v.step !== this.shownStep) {
      this.shownStep = v.step;
      this.alt = false;
      this.nudged = false;
      this.stepT = null;
      this.clipChecked = false;
      P.classList.remove('alt');
      P.classList.remove('flash');
      void P.offsetWidth;
      P.classList.add('flash');
    }
    // the docked one-line panel follows the touch-sized HUD; its words follow the last input (TOUCH.md 1.3, 7.2)
    P.classList.toggle('touch', input.touchUI);
    $('tutTitle').textContent = v.title;
    $('tutCount').textContent = `${v.step}/${this.T.steps.length - 1}`;
    $('tutText').textContent = v.text;
    // collapsed on touch: only the next micro-action (7.3); the full touch line stays behind the chevron
    const ctl = input.touchUI && !P.classList.contains('open') && v.now ? v.now : v.control;
    if ($('tutControl').textContent !== ctl) $('tutControl').textContent = ctl;
    $('tutControl').hidden = !v.control || v.control === 'Continue';
    $('tutExtra').textContent = v.extra || '';
    $('tutExtra').hidden = !v.extra;
    $('tutContinue').hidden = !v.canContinue;
    $('tutSkip').hidden = !v.canSkip;
    const done = new Set(this.tut.state.done);
    const dots = $('tutDots').children;
    for (let i = 0; i < dots.length; i++) dots[i].className = i === v.step ? 'cur' : done.has(i) ? 'done' : this.tut.state.skipped.includes(i) ? 'skip' : '';
    this.dock();
  }

  /**
   * The touch panel's normal place per layout (TOUCH.md 7.2), from the rects of the chips, the strip and the rail:
   * tablets bottom left above the chips; phoneL between the columns above the strip; phoneP above the strip, left of
   * the rail. The alt position is the message lane (Hud.updateLane moves it there). Without the touch UI: today's CSS.
   */
  dock() {
    const P = this.panel;
    if (!input.touchUI) { if (this.docked) { this.docked = false; for (const k of ['left', 'right', 'bottom', 'top', 'width', 'transform']) P.style[k] = ''; } return; }
    this.docked = true;
    const lay = layoutClass();
    const W = window.innerWidth, H = window.innerHeight;
    const rect = (id) => { const e = $(id); if (!e) return null; const b = e.getBoundingClientRect(); return b.width && b.height ? b : null; };
    let left, width, bottom;
    if (lay === 'phoneL' || lay === 'phoneP') {
      const st = rect('strip');
      bottom = st ? H - st.top + 6 : 60;
      left = st ? st.left : 6;
      const right = lay === 'phoneL' ? (st ? st.right : W - 176) : (rect('rail') ? rect('rail').left - 6 : W - 68);
      width = Math.max(200, right - left);
    } else {
      const ch = rect('groups') || rect('panel');
      bottom = ch ? H - ch.top + 8 : 214;
      left = null;
      width = Math.min(420, W - 16);
    }
    P.style.top = 'auto';
    P.style.transform = 'none';
    P.style.right = 'auto';
    P.style.left = left === null ? 'calc(8px + var(--sal))' : `${Math.round(left)}px`;
    P.style.bottom = `${Math.round(bottom)}px`;
    P.style.width = `${Math.round(width)}px`;
  }

  cont() {
    const r = this.tut.cont(this.ctx());
    if (r === 'won') { this.finish('won'); return; }
    this.ui.session.paused = false;
    this.evaluate(true);
  }

  // ---------------------------------------------------------------- highlights

  /** Resolve the step's highlights: DOM elements get an outline box, map targets become GameUI marks. */
  placeHighlights(now) {
    const ui = this.ui, v = this.view;
    const rects = [];
    const marks = [];
    const mapAt = []; // map rings with their world point (the camera nudge)
    let boxes = 0;
    // a touch placement on a build step: ✓ is the next thing to tap (TOUCH.md 2.5)
    const hls = ((v && v.highlights) || []).slice();
    const ps = this.T.placeSteps || [7, 9]; // the table's build steps (Kettle Yard's 7 to 9; the Proving has none)
    if (ui.place && ui.place.by === 'touch' && v && ps.length && v.step >= ps[0] && v.step <= ps[1]) hls.push({ dom: '#placeOk' });
    for (const h of hls) {
      let elx = null;
      if (h.dom) elx = document.querySelector(h.dom);
      else if (h.key) elx = [...document.querySelectorAll('#card .cmd')].find((b) => { const k = b.querySelector('kbd'); return k && k.textContent === (h.key === 'Escape' ? 'Esc' : h.key) && !b.classList.contains('empty'); });
      if (elx) {
        const r = elx.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const b = this.box(boxes++);
          b.style.left = `${r.left - 4}px`; b.style.top = `${r.top - 4}px`;
          b.style.width = `${r.width + 8}px`; b.style.height = `${r.height + 8}px`;
          b.hidden = false;
          rects.push({ left: r.left - 4, top: r.top - 4, right: r.right + 4, bottom: r.bottom + 4 });
        }
        continue;
      }
      const at = [];
      if (h.ring) at.push({ x: (h.ring[0] + 0.5) * TILE, y: (h.ring[1] + 0.5) * TILE, r: h.r || 2 });
      if (h.ents) for (const id of h.ents) {
        const e = ui.game.byId.get(id);
        if (!e || e.dead) continue;
        const T = TYPES[e.t];
        at.push({ x: e.x, y: e.y, r: T.size ? Math.max(T.size[0], T.size[1]) / 2 + 0.5 : 0.6 });
      }
      if (h.ping && now - this.lastPing > 2500) {
        this.lastPing = now;
        ui.pings.push({ x: (h.ping[0] + 0.5) * TILE, y: (h.ping[1] + 0.5) * TILE, t0: ui.animT ?? now, color: HL_COLOR });
      }
      for (const m of at) {
        marks.push({ ...m, color: HL_COLOR });
        const [sx, sy] = ui.toScreen(m.x, m.y);
        const rp = m.r * ui.cam.zoom + 8;
        const r = { left: sx - rp, top: sy - rp, right: sx + rp, bottom: sy + rp };
        rects.push(r);
        mapAt.push({ x: m.x, y: m.y, rect: r });
      }
    }
    for (let i = boxes; i < this.hlBoxes.length; i++) this.hlBoxes[i].hidden = true;
    ui.marks = marks;
    // never cover a highlight: move the panel to the other side for the rest of the step. On the touch UI the chips,
    // the rail, the strip and the placement bar are never covered either (TOUCH.md 7.2).
    // A table may name more (the Proving's `avoid`: the cast mode bar, which sits where the desktop panel does).
    const neverIds = [...(input.touchUI ? ['groups', 'rail', 'strip', 'placeBar'] : []), ...(this.T.avoid || [])];
    const never = neverIds.map((id) => { const e = $(id); const r = e && !e.hidden ? e.getBoundingClientRect() : null; return r && r.width && r.height ? r : null; }).filter(Boolean);
    if (!this.alt && (rects.length || never.length)) {
      const pr = this.panel.getBoundingClientRect();
      if (rects.some((r) => overlap(r, pr)) || never.some((r) => overlap(r, pr))) { this.alt = true; this.altT = now; this.panel.classList.add('alt'); }
    }
    // a map ring under the panel in both places: pan the camera so the ring sits at the clear map's centre, once
    // per step (touch UI; the alt position takes a moment to apply, as the lane runs at the HUD rate)
    if (this.alt && input.touchUI && !this.nudged && now - (this.altT || 0) > 300 && mapAt.length) {
      const pr = this.panel.getBoundingClientRect();
      if (mapAt.some((x) => overlap(x.rect, pr))) { this.nudged = true; this.fitRings(this.withSelection(mapAt), pr); }
    }
    // at the start of a step, rings on the screen but none of them whole in the clear map (under the top bar, the
    // rail or the HUD, or cut by the screen edge: the ore field of step 5 on a small phone, the Defend mark on an
    // iPad held upright): centre them once, as above. Rings wholly off the screen are left to the edge arrows.
    // One look, 0.4 s into the step, and only while the camera is where the step found it (never fight a pan).
    if (this.stepT == null) { this.stepT = now; this.stepCam = { ...ui.cam }; }
    if (!this.clipChecked && now - this.stepT > 400) {
      this.clipChecked = true;
      const c0 = this.stepCam, still = c0.x === ui.cam.x && c0.y === ui.cam.y && c0.zoom === ui.cam.zoom;
      const vr = ui.viewRect(), W = window.innerWidth, H = window.innerHeight;
      const onScreen = (m) => m.rect.right > 0 && m.rect.left < W && m.rect.bottom > 0 && m.rect.top < H;
      const whole = (m) => m.rect.left >= vr.left && m.rect.right <= vr.right && m.rect.top >= vr.top && m.rect.bottom <= vr.bottom;
      if (input.touchUI && still && !this.nudged && mapAt.length && v && !this.noNudge.has(v.step) && mapAt.some(onScreen) && !mapAt.some(whole)) {
        // where the panel docks (bottom of the clear map, dock()): early in a step it may still sit in the lane
        const h = this.panel.offsetHeight || 60;
        this.fitRings(this.withSelection(mapAt), { left: vr.left, right: vr.right, top: vr.bottom - 8 - h, bottom: vr.bottom - 8 }); // the panel's own nudge may still follow
      }
    }
    this.rects = rects;
  }

  /** the rings plus the selected own units near them: a nudge shows the Riflemen and the Defend mark together, not
   *  the mark alone in unexplored dark (touch pass) */
  withSelection(mapAt) {
    const ui = this.ui, z = ui.cam.zoom;
    const cx = mapAt.reduce((a, m) => a + m.x, 0) / mapAt.length, cy = mapAt.reduce((a, m) => a + m.y, 0) / mapAt.length;
    const near = (ui.ownSelected ? ui.ownSelected() : []).filter((e) => Math.hypot(e.x - cx, e.y - cy) <= 18 * TILE);
    return mapAt.concat(near.map((e) => ({ x: e.x, y: e.y, rect: { left: 0, right: 2 * (0.6 * z + 8), top: 0, bottom: 0 } })));
  }

  /**
   * The camera nudge (TOUCH.md 7.2): the step's map rings are under the panel in both places. Centre them in the
   * clear map rect beside the panel, zooming out (down to the minimum zoom) when several rings would not fit: the ore
   * field of step 5 on a phone. One ring alone keeps the zoom.
   */
  fitRings(mapAt, pr) {
    const ui = this.ui, v = ui.viewRect();
    let top = v.top, bottom = v.bottom;
    if ((pr.top + pr.bottom) / 2 < (v.top + v.bottom) / 2) top = Math.max(top, pr.bottom + 8); else bottom = Math.min(bottom, pr.top - 8);
    if (bottom - top < 60) { top = v.top; bottom = v.bottom; }
    const z0 = ui.cam.zoom, pad = 8 / z0;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const m of mapAt) {
      const r = (m.rect.right - m.rect.left) / 2 / z0 + pad; // tiles
      x0 = Math.min(x0, m.x / TILE - r); x1 = Math.max(x1, m.x / TILE + r);
      y0 = Math.min(y0, m.y / TILE - r); y1 = Math.max(y1, m.y / TILE + r);
    }
    const w = v.right - v.left, h = bottom - top;
    ui.cam.zoom = Math.max(MIN_ZOOM, Math.min(z0, w / (x1 - x0), h / (y1 - y0)));
    ui.cam.x = (x0 + x1) / 2 - (v.left + w / 2) / ui.cam.zoom;
    ui.cam.y = (y0 + y1) / 2 - (top + h / 2) / ui.cam.zoom;
    if (ui.clampCam) ui.clampCam();
  }

  box(i) {
    while (this.hlBoxes.length <= i) {
      const d = document.createElement('div');
      d.className = 'hlbox';
      this.hlLayer.appendChild(d);
      this.hlBoxes.push(d);
    }
    return this.hlBoxes[i];
  }

  clearHighlights() {
    for (const b of this.hlBoxes) b.hidden = true;
    if (this.ui) this.ui.marks = [];
  }

  // ---------------------------------------------------------------- the end

  debrief() {
    if (this.debriefShown) return;
    this.debriefShown = true;
    this.clearHighlights();
    this.panel.hidden = true;
    const ui = this.ui;
    const objectives = (this.T.objectives || ['Destroy every enemy structure.']).map((text) => ({ text, done: true }));
    setTimeout(() => {
      if (this.finished) return;
      renderDebrief({
        won: true, title: this.T.title || 'Kettle Yard', lines: this.T.debrief, objectives,
        recap: ui.radio ? ui.radio.storyLines() : null, stats: this.statsHTML ? this.statsHTML(ui.game) : '',
        onContinue: () => this.cont(),
      });
      if (this.showScreen) this.showScreen('debrief');
    }, 1800);
  }

  finish(kind) {
    if (this.finished) return;
    this.finished = true;
    this.clearHighlights();
    this.panel.hidden = true;
    this.onEnd(kind, this.tut.result());
  }

  save() { return this.tut.save(); }

  destroy() {
    this.destroyed = true;
    if (this.restartT) { clearTimeout(this.restartT); this.restartT = 0; }
    this.finished = true;
    this.clearHighlights();
    this.panel.hidden = true;
    for (const k of ['left', 'right', 'bottom', 'top', 'width', 'transform']) this.panel.style[k] = '';
    this.panel.classList.remove('alt');
    for (const b of this.hlBoxes) b.remove();
    this.hlBoxes = [];
  }
}

