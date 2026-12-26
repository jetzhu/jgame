// Campaign messages in the client (docs/CAMPAIGN.md 8.4-8.6): the in-battle radio panel with its tip slot and comms
// log, and the briefing and debrief screens. Plain DOM over the elements in public/index.html.
//
// Radio (in battle; GameUI creates one when the setup has a scenario):
//   const radio = new Radio({ touch, onDismiss });
//   radio.show(line, nowMs)   line = { speaker, text, pri: 'story' | 'event' | 'tip', slot: 'radio' | 'tip', ms }
//                             (what director.update() returns in `lines`). One line at a time per slot.
//   radio.tick(nowMs)         hide lines whose time ran out (nowMs = the animation clock, so a pause freezes them)
//   radio.log(line)           add to the comms log (every line that fired, also hidden ones); seed it with the
//                             briefing lines: radio.log({ speaker, text, pri: 'story' }) or radio.logLines(lines)
//   radio.openLog() / closeLog() / toggleLog()   the comms log: the last 30 lines (Log button, key L)
//   radio.setTouch(b)         switch between the touch card and ticker and the desktop panel (a hybrid device)
//   radio.hold(b, nowMs, slot) the touch message lane shows something more important: the line on show in that slot
//                             ('radio' | 'tip') keeps its remaining time (docs/TOUCH.md 5.1)
//   radio.laned = true        the message lane places the card, ticker and tip slot (no docking of its own)
//   radio.destroy()
//   Non-blocking: the panel takes pointer events only on its own dismiss and log buttons (and, on touch, a story
//   card, which stays until tapped or 12 s have passed). The director must hold its radio slot just as long:
//   createDirector({ storyMinMs: touch ? TOUCH_STORY_MS : 0 }); a dismiss or card tap calls onDismiss.
//
// Screens (the caller shows / hides the section, e.g. with main.js show('briefing')):
//   renderBriefing({ kicker, title, preview, lines, objectives, intel, beginLabel, backLabel, onBegin, onBack })
//     -> fills #briefing. kicker: "Act II · Turn 5 · Assault on Brink"; preview: a canvas (the 96 px map thumbnail)
//        or null; lines: [[speakerId, text]]; objectives: [text]; intel: an HTML string or Node shown under a
//        collapsed "Intel" row (omit for none); onBack omitted = no Back button.
//   renderDebrief({ won, title, lines, objectives, results, beat, choices, recap, stats, continueLabel, onContinue })
//     -> fills #debrief. objectives: [{ text, done }]; results: [text]; beat: [[speakerId, text]] (a story beat);
//        choices: [{ label, help, primary, onClick }] (relay or decision buttons: shown instead of Continue when
//        given); recap: [[speakerId, text]] (story lines of the battle, collapsed); stats: HTML string (the results
//        table, collapsed behind "Battle statistics").
//   lineHTML([speakerId, text], size, speakers?) -> one speaker line (portrait, name in the speaker's colour, text);
//        `speakers` is a chapter's own table (Chapter 2's screens), else the active battle shell's.
import { speakerOf } from '../campaign/shell.js';
import { portraitURL } from './portraits.js';
import { esc } from './hud.js';

const $ = (id) => document.getElementById(id);
export const LOG_MAX = 30;
export const TOUCH_STORY_MS = 12000;

/** Speaker display data, with a neutral fallback. */
export function speaker(id) {
  return speakerOf(id) || { name: id || '', color: '#9aa4ae' };
}

/** Text with *word* emphasis; Old Marrow (italic speakers) is set in italics by the caller's class. */
export function richText(text) {
  return esc(text).replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

export function lineHTML(line, size = 40, speakers = null) {
  const [id, text] = Array.isArray(line) ? line : [line.speaker, line.text];
  // a chapter's screens pass their own speakers (Chapter 2: Hale's full title by legacy, campaign2-flow.js)
  const sp = (speakers && speakers[id]) || speaker(id);
  return `<div class="sayline${sp.italic ? ' italic' : ''}"><img class="face" width="${size}" height="${size}" src="${portraitURL(id, 64)}" alt="">`
    + `<div class="said"><b style="color:${sp.color}">${esc(sp.name)}</b><span>${richText(text)}</span></div></div>`;
}

export class Radio {
  constructor({ touch = false, onDismiss = null } = {}) {
    this.touch = touch;
    this.onDismiss = onDismiss;
    this.entries = [];
    this.el = $('radio');
    this.tipEl = $('tipSlot');
    this.tickerEl = $('radioTicker');
    this.logEl = $('commsLog');
    this.cur = null; // { line, until }
    this.tipCur = null;
    this.tickCur = null;
    this.heldAt = { radio: null, tip: null };
    this.laned = false;
    this.el.hidden = true;
    this.tipEl.hidden = true;
    this.tickerEl.hidden = true;
    this.el.classList.toggle('touch', touch);
    // The dismiss button, and on touch a tap on the story card, skip the line: onDismiss tells the director
    // (director.dismiss()) so the next queued line follows at once instead of when the line's time runs out.
    this.el.onclick = (ev) => {
      const x = ev.target && ev.target.closest && ev.target.closest('[data-x]');
      if (!x && !(this.touch && this.cur && this.cur.line.pri === 'story')) return;
      this.hide();
      if (this.onDismiss) this.onDismiss();
    };
    const lb = $('logBtn');
    if (lb) { lb.hidden = false; lb.onclick = () => this.toggleLog(); }
    $('commsLogClose').onclick = () => this.closeLog();
  }

  /** The touch card and ticker, or the desktop panel; the line on show moves over at its next show. */
  setTouch(b) {
    b = !!b;
    if (b === this.touch) return;
    this.touch = b;
    this.el.classList.toggle('touch', b);
    if (!b) for (const x of [this.el, this.tickerEl, this.tipEl && this.tipEl.parentElement]) if (x && x.style) x.style.top = '';
  }

  /** Pause (true) or resume the timers of a slot: 'radio' covers the story card and the ticker, 'tip' the tip slot. */
  hold(b, now, slot = 'radio') {
    const s = slot === 'tip' ? 'tip' : 'radio';
    if (b) { if (this.heldAt[s] === null) this.heldAt[s] = now; return; }
    if (this.heldAt[s] === null) return;
    const d = Math.max(0, now - this.heldAt[s]);
    this.heldAt[s] = null;
    if (s === 'tip') { if (this.tipCur) this.tipCur.until += d; } else { if (this.cur) this.cur.until += d; if (this.tickCur) this.tickCur.until += d; }
  }

  /** Touch: the card and the ticker sit just under the top bar, which wraps taller on a narrow phone. */
  dock() {
    if (this.laned) return;
    const bar = typeof document !== 'undefined' && document.getElementById('topbar');
    if (!bar || !bar.children || typeof bar.children[Symbol.iterator] !== 'function') return;
    let bottom = 40;
    for (const c of bar.children) if (!c.hidden && c.offsetParent && c.getBoundingClientRect) bottom = Math.max(bottom, c.getBoundingClientRect().bottom);
    const top = `${Math.round(bottom + 6)}px`;
    this.el.style.top = top;
    if (this.tickerEl) this.tickerEl.style.top = top;
    // a narrow phone stacks the tip slot at the top too (style.css): keep it clear of the story card
    const stack = this.tipEl && this.tipEl.parentElement;
    if (stack && stack.style && typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches) {
      const r = !this.el.hidden && this.el.getBoundingClientRect ? this.el.getBoundingClientRect() : null;
      stack.style.top = `${Math.round((r && r.height ? r.bottom : bottom) + 6)}px`;
    }
  }

  show(line, now) {
    if (!line) return;
    if (line.slot === 'tip') {
      this.tipEl.innerHTML = `<b>Tip</b> ${richText(line.text)}`;
      this.tipEl.hidden = false;
      if (this.touch) this.dock();
      this.tipCur = { line, until: now + (line.ms || 6000) };
      return;
    }
    if (this.touch) this.dock();
    if (this.touch && line.pri !== 'story') {
      const sp = speaker(line.speaker);
      this.tickerEl.innerHTML = `<b style="color:${sp.color}">${esc(sp.name)}:</b> ${richText(line.text)}`;
      this.tickerEl.hidden = false;
      this.tickCur = { line, until: now + (line.ms || 6000) };
      return;
    }
    const ms = this.touch ? Math.max(line.ms || 0, TOUCH_STORY_MS) : line.ms || 6000;
    this.el.innerHTML = `${lineHTML(line, this.touch ? 32 : 40)}<button class="rx" data-x title="Dismiss">✕</button>`;
    this.el.dataset.pri = line.pri;
    this.el.hidden = false;
    this.el.classList.remove('in');
    void this.el.offsetWidth;
    this.el.classList.add('in');
    if (this.touch) this.dock(); // again, now that the card has its height
    this.cur = { line, until: now + ms };
  }

  hide() { this.el.hidden = true; this.cur = null; }

  tick(now) {
    // a held slot does not age
    if (this.heldAt.radio !== null) { const d = now - this.heldAt.radio; if (this.cur) this.cur.until += d; if (this.tickCur) this.tickCur.until += d; this.heldAt.radio = now; }
    if (this.heldAt.tip !== null) { if (this.tipCur) this.tipCur.until += now - this.heldAt.tip; this.heldAt.tip = now; }
    if (this.cur && now >= this.cur.until) this.hide();
    if (this.tipCur && now >= this.tipCur.until) { this.tipEl.hidden = true; this.tipCur = null; }
    if (this.tickCur && now >= this.tickCur.until) { this.tickerEl.hidden = true; this.tickCur = null; }
  }

  log(line) {
    this.entries.push({ speaker: line.speaker, text: line.text, pri: line.pri || 'story' });
    if (this.entries.length > 200) this.entries.splice(0, this.entries.length - 200);
    if (!this.logEl.hidden) this.renderLog();
  }
  logLines(lines) { for (const [s, t] of lines || []) this.log({ speaker: s, text: t, pri: 'story' }); }
  /** Story lines of this battle (the debrief's comms recap). */
  storyLines() { return this.entries.filter((e) => e.pri === 'story').map((e) => [e.speaker, e.text]); }

  renderLog() {
    const list = this.entries.slice(-LOG_MAX);
    $('commsLogList').innerHTML = list.length
      ? list.map((e) => lineHTML([e.speaker, e.text], 32)).join('')
      : '<p class="dim">No messages yet.</p>';
    const box = $('commsLogList');
    box.scrollTop = box.scrollHeight;
  }
  openLog() { this.renderLog(); this.logEl.hidden = false; }
  closeLog() { this.logEl.hidden = true; }
  toggleLog() { if (this.logEl.hidden) this.openLog(); else this.closeLog(); }

  destroy() {
    this.hide();
    this.tipEl.hidden = true;
    this.tickerEl.hidden = true;
    this.logEl.hidden = true;
    const lb = $('logBtn');
    if (lb) { lb.hidden = true; lb.onclick = null; }
  }
}

// ---------------------------------------------------------------- briefing (8.4)

/** A disclosure row (Intel, Comms recap, Battle statistics): starts closed; its arrow and aria-expanded follow. */
function foldRow(row, body) {
  const btn = row.querySelector('button');
  const set = (open) => {
    body.hidden = !open;
    row.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = btn.textContent.replace(/[▸▾]\s*$/, open ? '▾' : '▸');
  };
  if (body.id) btn.setAttribute('aria-controls', body.id);
  set(false);
  btn.onclick = () => set(body.hidden);
}

export function renderBriefing({ kicker = '', title = '', preview = null, lines = [], objectives = [], intel = null,
  beginLabel = 'Begin', backLabel = 'Back to the map', onBegin = null, onBack = null, speakers = null } = {}) {
  $('brfKicker').textContent = kicker;
  $('brfTitle').textContent = title;
  const pv = $('brfPreview');
  pv.innerHTML = '';
  if (preview) pv.appendChild(preview);
  pv.hidden = !preview;
  $('brfLines').innerHTML = lines.map((l) => lineHTML(l, 48, speakers)).join('');
  $('brfObjectives').innerHTML = objectives.map((o) => `<li>${esc(o)}</li>`).join('');
  const row = $('brfIntel'), body = $('brfIntelBody');
  row.hidden = !intel;
  foldRow(row, body);
  body.innerHTML = '';
  if (intel) { if (typeof intel === 'string') body.innerHTML = intel; else body.appendChild(intel); }
  const begin = $('brfBegin'), back = $('brfBack');
  begin.textContent = beginLabel;
  begin.onclick = () => onBegin && onBegin();
  back.textContent = backLabel;
  back.hidden = !onBack;
  back.onclick = () => onBack && onBack();
}

// ---------------------------------------------------------------- debrief (8.6)

export function renderDebrief({ won = true, title = '', lines = [], objectives = [], results = [], beat = null, choices = null,
  recap = null, stats = '', continueLabel = 'Continue', onContinue = null, speakers = null } = {}) {
  const v = $('dbfVerdict');
  v.textContent = won ? 'VICTORY' : 'DEFEAT';
  v.className = `verdict ${won ? 'win' : 'lose'}`;
  $('dbfTitle').textContent = title;
  $('dbfLines').innerHTML = lines.map((l) => lineHTML(l, 48, speakers)).join('');
  $('dbfObjectives').innerHTML = objectives.map((o) => `<li class="${o.done ? 'done' : 'open'}">${esc(o.text)}</li>`).join('');
  $('dbfObjectives').hidden = !objectives.length;
  $('dbfResults').innerHTML = results.map((r) => `<li>${esc(r)}</li>`).join('');
  $('dbfResults').hidden = !results.length;
  $('dbfBeat').innerHTML = beat && beat.length ? beat.map((l) => lineHTML(l, 48, speakers)).join('') : '';
  $('dbfBeat').hidden = !(beat && beat.length);
  const fold = (rowId, bodyId, html) => {
    const row = $(rowId), body = $(bodyId);
    row.hidden = !html;
    foldRow(row, body);
    body.innerHTML = html || '';
  };
  fold('dbfRecapRow', 'dbfRecap', recap && recap.length ? recap.map((l) => lineHTML(l, 32, speakers)).join('') : '');
  fold('dbfStatsRow', 'dbfStats', stats);
  const box = $('dbfChoices');
  box.innerHTML = '';
  const cont = $('dbfContinue');
  if (choices && choices.length) {
    cont.hidden = true;
    for (const c of choices) {
      const b = document.createElement('button');
      b.className = `big${c.primary ? ' primary' : ''}`;
      b.innerHTML = `${esc(c.label)}${c.help ? `<small>${esc(c.help)}</small>` : ''}`;
      b.onclick = () => c.onClick && c.onClick();
      box.appendChild(b);
    }
  } else {
    cont.hidden = false;
    cont.textContent = continueLabel;
    cont.onclick = () => onContinue && onContinue();
  }
}
