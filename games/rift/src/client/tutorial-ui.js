// The tutorial panel and highlights (docs/CAMPAIGN.md 7.2). Drives the pure controller of campaign/tutorial.js from
// the live game: builds the step context from the GameUI (7.3) about four times a second, sends the controller's
// system commands through the session, puts its lines on the radio, pauses the simulation on steps 0 and 18, shows
// the panel (Varga's portrait, title, text, control line, progress dots, Continue / Skip step / Skip tutorial) and
// the highlights (a pulsing outline over a DOM element, or a ring on the map with an edge arrow when off screen).
// Nothing important is covered: when a highlight would lie under the panel, the panel moves to the opposite side.
//
//   const tut = new TutorialUI({ restore, onEnd, statsHTML, showScreen });
//   new GameUI(session, { ..., onFrame: (ui, now) => tut.frame(ui, now) });
//   onEnd(kind, result): kind 'won' (debrief Continue), 'skipped' (Skip tutorial, confirmed), 'restart' (the
//   Command Yard was lost: start again from step 0); result = controller.result() ({ skipped, tips, ahead }).
//   tut.save() -> the controller state to store with the battle (5.6); tut.destroy().
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { createTutorial, TEXT, STEP_COUNT, DEBRIEF_STEP, DEBRIEF } from '../campaign/tutorial.js';
import { BRIEFINGS } from '../campaign/story.js';
import { portraitURL } from './portraits.js';
import { renderDebrief } from './comms.js';

const $ = (id) => document.getElementById(id);
const EVAL_MS = 250;
const HL_COLOR = '#ffd23a';

/** The step context of 7.3 from a GameUI. */
export function tutorialContext(ui, touch) {
  const c = ui.canvas, z = ui.cam.zoom;
  const vw = c.clientWidth / z, vh = c.clientHeight / z;
  const cx = ui.cam.x + vw / 2, cy = ui.cam.y + (c.clientHeight - 150) / z / 2; // as GameUI.centerOn
  return {
    game: ui.game, sel: ui.selected(), cam: [Math.floor(cx), Math.floor(cy)],
    view: { x0: Math.floor(ui.cam.x), y0: Math.floor(ui.cam.y), x1: Math.floor(ui.cam.x + vw), y1: Math.floor(ui.cam.y + vh) },
    groups: ui.groups, used: ui.used, ui: { sub: ui.sub, mode: ui.mode }, touch,
  };
}

const overlap = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export class TutorialUI {
  constructor({ restore = null, onEnd = () => {}, statsHTML = null, showScreen = null } = {}) {
    this.tut = createTutorial({ restore });
    this.onEnd = onEnd;
    this.statsHTML = statsHTML;
    this.showScreen = showScreen;
    this.touch = matchMedia('(pointer: coarse)').matches;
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
    const P = this.panel;
    P.hidden = false;
    P.classList.toggle('touch', this.touch);
    P.classList.remove('open', 'alt');
    $('tutFace').src = portraitURL('varga', 64);
    $('tutContinue').onclick = () => this.cont();
    $('tutSkip').onclick = () => { if (this.tut.skipStep(this.ctx())) this.evaluate(true); };
    $('tutSkipAll').onclick = () => { $('tutConfirm').hidden = false; };
    $('tutNo').onclick = () => { $('tutConfirm').hidden = true; };
    $('tutYes').onclick = () => { $('tutConfirm').hidden = true; this.tut.skipAll(); this.finish('skipped'); };
    $('tutChev').onclick = () => P.classList.toggle('open');
    $('tutSkip').textContent = TEXT.skipStep;
    $('tutSkipAll').textContent = TEXT.skipTutorial;
    $('tutConfirmText').textContent = TEXT.skipConfirm;
    $('tutConfirm').hidden = true;
    $('tutDots').innerHTML = Array.from({ length: STEP_COUNT }, () => '<i></i>').join('');
    this.evaluate(true);
  }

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
      setTimeout(() => this.onEnd('restart', this.tut.result()), 2600);
      return;
    }
    this.view = this.tut.view(ctx);
    if (this.view.step === DEBRIEF_STEP) { this.debrief(); return; }
    this.render(force || out.changed);
  }

  render(stepChanged) {
    const v = this.view;
    const P = this.panel;
    if (stepChanged || v.step !== this.shownStep) {
      this.shownStep = v.step;
      this.alt = false;
      P.classList.remove('alt');
      P.classList.remove('flash');
      void P.offsetWidth;
      P.classList.add('flash');
    }
    $('tutTitle').textContent = v.title;
    $('tutCount').textContent = `${v.step}/${STEP_COUNT - 1}`;
    $('tutText').textContent = v.text;
    $('tutControl').textContent = v.control;
    $('tutControl').hidden = !v.control || v.control === 'Continue';
    $('tutExtra').textContent = v.extra || '';
    $('tutExtra').hidden = !v.extra;
    $('tutContinue').hidden = !v.canContinue;
    $('tutSkip').hidden = !v.canSkip;
    const done = new Set(this.tut.state.done);
    const dots = $('tutDots').children;
    for (let i = 0; i < dots.length; i++) dots[i].className = i === v.step ? 'cur' : done.has(i) ? 'done' : this.tut.state.skipped.includes(i) ? 'skip' : '';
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
    let boxes = 0;
    for (const h of (v && v.highlights) || []) {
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
        rects.push({ left: sx - rp, top: sy - rp, right: sx + rp, bottom: sy + rp });
      }
    }
    for (let i = boxes; i < this.hlBoxes.length; i++) this.hlBoxes[i].hidden = true;
    ui.marks = marks;
    // never cover a highlight: move the panel to the other side for the rest of the step
    if (!this.alt && rects.length) {
      const pr = this.panel.getBoundingClientRect();
      if (rects.some((r) => overlap(r, pr))) { this.alt = true; this.panel.classList.add('alt'); }
    }
    this.rects = rects;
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
    const objectives = ((BRIEFINGS.kettle && BRIEFINGS.kettle.objectives) || ['Destroy every enemy structure.']).map((text) => ({ text, done: true }));
    setTimeout(() => {
      if (this.finished) return;
      renderDebrief({
        won: true, title: (BRIEFINGS.kettle && BRIEFINGS.kettle.title) || 'Kettle Yard', lines: DEBRIEF, objectives,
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
    this.finished = true;
    this.clearHighlights();
    this.panel.hidden = true;
    for (const b of this.hlBoxes) b.remove();
    this.hlBoxes = [];
  }
}

