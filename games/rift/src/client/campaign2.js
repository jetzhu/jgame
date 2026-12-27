// Chapter 2's controller (docs/CHAPTER2.md 3, 10, 11.2 C4): the flow between its screens, loaded on demand (main.js
// imports it with a dynamic import(), so esbuild puts Chapter 2 in its own chunk and a Chapter 1 player never downloads
// it). Like campaign.js for Chapter 1:
//   the Chapter 2 menu -> recap (and the canon picker without a Chapter 1 record) -> opening card -> the Proving
//   -> report -> orders -> briefing -> battle -> debrief (act cards, light or dark, Ledger, refit, Hearing) -> enemy
//   phase -> report ... -> decision -> epilogue
// Rules come through campaign2-flow.js, text from ch2/story.js. The campaign is saved after every transition in its
// own keys (rift.campaign2.*), the battle result in onDecided before the debrief is drawn, the battle (and the
// Proving) in progress whenever main.js asks (every 30 s, on pause, on hide and on pagehide).
//
//   const c2 = new Campaign2({ io, store, show, addScreens, startGame, leaveGame, runTutorial, toast, statsHTML,
//                              mapThumb, playerName, home, back, drill, confirmBox, resetZoom })
//   c2.menu()      the Chapter 2 menu (Continue, Start again, Difficulty, Reset, Back)
//   c2.open()      Continue: wherever the save's phase says
//   c2.inBattle() / battleDecided() / withdraw() / saveExit()   the pause menu of a Chapter 2 battle
import '../campaign/ch2/shell.js'; // registers Chapter 2's battle shell (speakers, banks, tips) with shell.js
import * as R from '../campaign/ch2/rules.js';
import { createStore2, chapterOneRecord, recordLegacy2 } from '../campaign/ch2/store.js';
import { touchChapter } from '../campaign/store.js';
import { canonLegacy, chapterSeed, consequenceLine, invalidLegacy, KNOBS, SUGGESTED, CANON_IDS } from '../campaign/ch2/legacy.js';
import { LEVELS, DEFAULT_LEVEL } from '../campaign/ch2/map.js';
import { PROVING } from '../campaign/ch2/proving.js';
import { fixtureState2 } from '../campaign/ch2/setup.js';
import { startState } from '../campaign/ch2/legacy.js';
import * as T from '../campaign/ch2/story.js';
import { shellOf } from '../campaign/shell.js';
import { tipShown } from '../campaign/tips.js';
import { TYPES } from '../sim/data.js';
import { LocalSession } from './session.js';
import { renderBriefing, renderDebrief, lineHTML } from './comms.js';
import { StarMap2 } from './starmap2.js';
import { tipContext } from './campaign.js';
import { esc } from './hud.js';
import { sfx } from './audio.js';
import { input } from './input-mode.js';
import { CSS2 } from './campaign2-css.js';
import * as F from './campaign2-flow.js';

const $ = (id) => document.getElementById(id);
/** The screens this controller adds to the page (created on first use, registered with main.js's show()). */
export const CAMPAIGN2_SCREENS = ['c2menu', 'c2recap', 'c2card', 'starmap2'];

const SCREENS_HTML = `
<section class="screen" id="c2menu" hidden><div class="card cmpmenu c2menu">
  <h2 id="c2mTitle"></h2><p class="dim small" id="c2mBlurb"></p><div id="c2mDrill" class="c2drill" hidden></div>
  <button class="big primary" id="c2mContinue" hidden></button><button class="big" id="c2mNew"></button>
  <div class="setrow" id="c2mLevelRow" hidden><span id="c2mLevelLabel"></span><div class="seg" id="c2mLevel"></div></div>
  <p class="dim small" id="c2mLevelHelp" hidden></p>
  <div class="row"><button class="big" id="c2mBack"></button><button class="big danger" id="c2mReset" hidden></button></div></div></section>
<section class="screen" id="c2recap" hidden><div class="card brief c2recap"><div class="kicker" id="c2rKicker"></div><h2 id="c2rTitle"></h2>
  <div id="c2rBody" class="c2rbody"></div><div class="row c2rfoot" id="c2rFoot"></div></div></section>
<section class="screen" id="c2card" hidden><div class="card brief actcard c2card"><div class="kicker" id="c2cKicker" hidden></div><h2 id="c2cTitle"></h2>
  <p class="acttext" id="c2cText" hidden></p><div id="c2cLines" class="lines"></div><div id="c2cChoices" class="c2choices"></div>
  <div id="c2cReply" class="lines" hidden></div><div class="row"><span id="c2cCount" class="dim"></span><button class="big primary" id="c2cNext"></button></div></div></section>
<section class="screen mapscreen" id="starmap2" hidden><div id="starmap2Root"></div></section>`;

export class Campaign2 {
  constructor(deps) {
    this.d = deps;
    this.store = createStore2(deps.io);
    this.profile = deps.store; // the shared profile (lastChapter, legacy, tips) through Chapter 1's store
    this.state = null;
    this.map = null;
    this.battle = null;
    this.prov = null;
    this.ensureDom();
    this.load();
  }

  ensureDom() {
    if (!$('c2menu')) {
      const tpl = document.createElement('template');
      tpl.innerHTML = SCREENS_HTML;
      document.body.insertBefore(tpl.content, $('hud') || null);
      const st = document.createElement('style');
      st.id = 'c2css';
      st.textContent = CSS2;
      document.head.appendChild(st);
    }
    this.d.addScreens(CAMPAIGN2_SCREENS);
  }

  // ---------------------------------------------------------------- state and save

  load() {
    this.state = this.store.load();
    if (this.state && this.state.phase === 'done') recordLegacy2(this.profile, this.state);
    return this.state;
  }
  save(state = this.state) {
    this.state = state;
    if (!this.store.save(state)) this.d.toast('Chapter 2 could not be saved (storage full?).');
  }
  speakers() { return F.screenSpeakers2(this.state ? this.state.legacy : null); }
  line(l, size = 44) { return lineHTML(l, size, this.speakers()); }
  /** "Turn 5 · Act II" (null without a save). */
  continueLabel() {
    const s = this.load();
    if (!s) return null;
    const U = T.CHAPTERS_UI;
    if (s.phase === 'proving') return U.proving;
    if (s.phase === 'done') return T.fill(U.finished, { ending: (T.ENDINGS2[s.flags.ending] || {}).title || '' });
    return T.fill(U.turn, { turn: s.turn, act: F.roman(s.flags.act) });
  }
  inBattle() { return !!this.battle && !this.battle.ended && !this.battle.committed; }
  battleDecided() { return !!this.battle && !this.battle.ended && !!this.battle.committed; }

  screen(id) {
    if (id !== 'starmap2' && this.map) this.map.hide();
    this.d.show(id);
  }

  // ---------------------------------------------------------------- the Chapter 2 menu (3.1)

  menu({ back = 'campaign' } = {}) {
    const st = this.load();
    const M = T.MENU2, U = T.PICKER2;
    $('c2mTitle').textContent = M.title;
    $('c2mBlurb').textContent = T.CHAPTERS_UI.c2.blurb;
    const prof = this.profile.loadProfile();
    // New to Rift (3.1): the Kettle Yard drill first, once, for a profile that never finished it
    const drill = $('c2mDrill');
    drill.hidden = !!prof.tutorialDone;
    if (!prof.tutorialDone) {
      drill.innerHTML = `<p>${esc(U.newToRift)}</p><button class="tb" id="c2mDrillBtn">${esc(U.drill)}</button>`;
      $('c2mDrillBtn').onclick = () => this.d.drill();
    }
    const cont = $('c2mContinue');
    cont.hidden = !st;
    cont.innerHTML = st ? `${esc(M.continue)}<small>${esc(this.continueLabel() || '')}</small>` : '';
    cont.onclick = () => this.open();
    const nb = $('c2mNew');
    nb.textContent = st ? M.newChapter : U.start;
    nb.classList.toggle('primary', !st);
    nb.onclick = async () => {
      if (this.load() && !(await this.d.confirmBox(M.newConfirm, { yes: M.newChapter, danger: true }))) return;
      this.recap();
    };
    const lvOn = !!st && st.phase !== 'done' && st.phase !== 'decision';
    $('c2mLevelRow').hidden = $('c2mLevelHelp').hidden = !lvOn;
    if (lvOn) {
      $('c2mLevelLabel').textContent = M.difficulty;
      $('c2mLevelHelp').textContent = T.LEVEL_TEXT2[st.level].help;
      const box = $('c2mLevel');
      box.innerHTML = LEVELS.map((lv) => `<button data-level="${lv}" class="${lv === st.level ? 'on' : ''}"${st.phase === 'battle' || st.phase === 'proving' ? ' disabled' : ''}>${esc(T.LEVEL_TEXT2[lv].name)}</button>`).join('');
      for (const b of box.querySelectorAll('button')) b.onclick = () => {
        if (b.dataset.level === st.level) return;
        try { this.save(R.applyFree(this.state, { a: 'level', level: b.dataset.level }).state); } catch (e) { this.d.toast(String(e.message || e)); }
        this.menu({ back });
      };
    }
    $('c2mBack').textContent = M.back;
    $('c2mBack').onclick = () => (back === 'map' && this.load() ? this.open() : this.d.back());
    const rs = $('c2mReset');
    rs.textContent = M.reset;
    rs.hidden = !st;
    rs.onclick = async () => {
      if (!(await this.d.confirmBox(M.resetConfirm, { yes: M.reset, danger: true }))) return;
      this.store.reset();
      this.load();
      this.menu({ back });
    };
    this.screen('c2menu');
  }

  // ---------------------------------------------------------------- recap and canon picker (3.1, 3.2)

  /** With a Chapter 1 record: five lines, Continue the story, and "Start from a different history". Without: three
   *  recap panels, then the picker. */
  recap(page = 0) {
    const rec = chapterOneRecord(this.profile);
    const U = T.PICKER_UI2, P = T.PICKER2;
    $('c2rKicker').textContent = P.chapter2;
    const foot = $('c2rFoot');
    if (rec) {
      $('c2rTitle').textContent = U.yourTitle;
      $('c2rBody').innerHTML = `<ul class="c2recap-lines">${T.recapLines(rec).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
        + `<p class="dim">${esc(T.consequenceText(consequenceLine(rec)))}</p>`;
      foot.innerHTML = `<button class="big" id="c2rBack">${esc(U.back)}</button><button class="big primary" id="c2rGo">${esc(P.continueStory)}</button>`
        + `<button class="link c2link" id="c2rOther">${esc(P.different)}</button>`;
      $('c2rGo').onclick = () => this.pickLevel({ ...rec, source: 'played' }, { seed: chapterSeed(rec.seed) });
      $('c2rOther').onclick = () => this.picker();
      $('c2rBack').onclick = () => this.menu();
      this.screen('c2recap');
      return;
    }
    const panels = T.RECAP_C1;
    if (page >= panels.length) { this.picker(); return; }
    $('c2rTitle').textContent = U.recapTitle;
    $('c2rBody').innerHTML = `${this.line(panels[page], 56)}<p class="dim c2count">${page + 1} / ${panels.length}</p>`;
    foot.innerHTML = `<button class="big" id="c2rBack">${esc(U.back)}</button><button class="big primary" id="c2rGo">${esc(U.next)}</button>`;
    $('c2rGo').onclick = () => this.recap(page + 1);
    $('c2rBack').onclick = () => (page ? this.recap(page - 1) : this.menu());
    this.screen('c2recap');
  }

  /** The canon picker: three histories with their consequence lines (Watch suggested), and "Choose every detail". */
  picker() {
    const U = T.PICKER_UI2, P = T.PICKER2;
    $('c2rTitle').textContent = P.pick;
    $('c2rBody').innerHTML = `<div class="c2picks">${CANON_IDS.map((id) => {
      const C = T.CANON_TEXT[id];
      const L = canonLegacy(id);
      return `<button class="big c2pick${id === SUGGESTED ? ' primary' : ''}" data-canon="${id}"><span class="c2ph"><b>${esc(C.title)}</b>${C.badge ? `<em>${esc(C.badge)}</em>` : ''}</span>`
        + `<span class="c2pl">${esc(C.line)}</span><small>${esc(T.consequenceText(consequenceLine(L)))}</small></button>`;
    }).join('')}</div><button class="link c2link" id="c2rDetail">${esc(P.chooseDetail)}</button>`;
    for (const b of $('c2rBody').querySelectorAll('[data-canon]')) b.onclick = () => this.pickLevel(canonLegacy(b.dataset.canon), {});
    $('c2rDetail').onclick = () => this.detail({ ...canonLegacy(SUGGESTED) });
    $('c2rFoot').innerHTML = `<button class="big" id="c2rBack">${esc(U.back)}</button>`;
    $('c2rBack').onclick = () => (chapterOneRecord(this.profile) ? this.recap() : this.menu());
    this.screen('c2recap');
  }

  /** "Choose every detail" (3.2): each knob as a row of choices; a value that would make the history impossible is
   *  greyed with its reason. */
  detail(L) {
    const D = T.DETAIL2, U = T.PICKER_UI2;
    $('c2rTitle').textContent = U.detailTitle;
    const val = (k, v) => (k === 'tech' ? KNOBS.tech.findIndex((t) => t.w === L.tech.w && t.a === L.tech.a) === KNOBS.tech.indexOf(v) : L[k] === v);
    const label = (k, v, i) => (Array.isArray(D.values[k]) ? D.values[k][k === 'tech' ? i : v] : D.values[k][String(v)]);
    const rows = Object.keys(KNOBS).map((k) => `<div class="c2knob"><span>${esc(D.knobs[k])}</span><div class="seg">${KNOBS[k].map((v, i) => {
      const next = { ...L, [k]: k === 'tech' ? { ...v } : v };
      const why = invalidLegacy(next);
      return `<button data-k="${k}" data-i="${i}" class="${val(k, v) ? 'on' : ''}"${why ? ` disabled title="${esc(D.invalid[why] || '')}"` : ''}>${esc(label(k, v, i))}</button>`;
    }).join('')}</div>${this.whyRow(L, k)}</div>`).join('');
    $('c2rBody').innerHTML = `<p class="dim small">${esc(U.detailNote)}</p>${rows}<p class="dim">${esc(T.consequenceText(consequenceLine(L)))}</p>`;
    for (const b of $('c2rBody').querySelectorAll('[data-k]')) b.onclick = () => {
      const k = b.dataset.k, v = KNOBS[k][Number(b.dataset.i)];
      this.detail({ ...L, [k]: k === 'tech' ? { ...v } : v });
    };
    $('c2rFoot').innerHTML = `<button class="big" id="c2rBack">${esc(U.back)}</button><button class="big primary" id="c2rGo">${esc(U.next)}</button>`;
    $('c2rBack').onclick = () => this.picker();
    $('c2rGo').onclick = () => this.pickLevel({ ...L, source: 'chosen' }, {});
  }
  /** Under a knob: the reason its greyed values are greyed (one line, the first). */
  whyRow(L, k) {
    for (const v of KNOBS[k]) {
      const why = invalidLegacy({ ...L, [k]: k === 'tech' ? { ...v } : v });
      if (why) return `<small class="why">${esc(T.DETAIL2.invalid[why] || '')}</small>`;
    }
    return '';
  }

  /** The difficulty, preselected from the history (or the profile), then the new campaign. */
  pickLevel(legacy, { seed = null }) {
    const prof = this.profile.loadProfile();
    const pre = LEVELS.includes(legacy.level) ? legacy.level : LEVELS.includes(prof.level) ? prof.level : DEFAULT_LEVEL;
    $('c2rTitle').textContent = T.PICKER_UI2.level;
    $('c2rBody').innerHTML = `<p class="dim">${esc(T.LEVEL_TEXT2.pick)}</p><div class="levels">${LEVELS.map((lv) => `<button class="big${lv === pre ? ' primary' : ''}" data-level="${lv}">${esc(T.LEVEL_TEXT2[lv].name)}<small>${esc(T.LEVEL_TEXT2[lv].help)}</small></button>`).join('')}</div>`;
    for (const b of $('c2rBody').querySelectorAll('[data-level]')) b.onclick = () => this.start(legacy, b.dataset.level, seed);
    $('c2rFoot').innerHTML = `<button class="big" id="c2rBack">${esc(T.PICKER_UI2.back)}</button>`;
    $('c2rBack').onclick = () => this.recap();
    this.screen('c2recap');
  }

  /** A new Chapter 2 campaign: the opening card, then the Proving. */
  start(legacy, level, seed = null) {
    const s0 = seed != null ? seed : (Math.random() * 2 ** 31) | 0;
    this.store.reset();
    touchChapter(this.profile, 2);
    this.save(R.newCampaign2(s0, { legacy: { ...legacy, level }, level }));
    const B = T.BEATS2.undertow || {};
    this.card({ kicker: '', title: T.OPENING2.title, text: T.OPENING2.text, lines: T.beatLines2('undertow', T.ctxOf2(this.state)), button: T.BRIEF_UI2.begin, onNext: () => this.startProving() });
    void B;
  }

  // ---------------------------------------------------------------- Continue (8.1)

  open() {
    const s = this.load();
    // no usable save (none, or one this build's migrate2 rejects): never leave lastChapter on 2, or every later
    // Continue would come back here (C4 review)
    if (!s) { touchChapter(this.profile, 1); return this.menu(); }
    touchChapter(this.profile, 2);
    switch (s.phase) {
      case 'proving': {
        const e = this.store.loadBattle();
        return F.provingMatches(e, s) ? this.resumeProving(e) : this.startProving();
      }
      case 'report': case 'orders': return this.showMap();
      case 'briefing': return this.openBriefing(s.battle);
      case 'battle': return this.resumeBattle();
      case 'debrief': return this.showDebrief();
      case 'enemy': return this.runEnemy();
      case 'decision': return F.ctlOf2(s).debrief ? this.showDebrief() : this.showDecision();
      case 'done': return this.showEpilogue();
      default: return this.showMap();
    }
  }

  // ---------------------------------------------------------------- the Proving (7.2 row 0), its own save and end

  startProving() {
    this.store.clearBattle();
    const p = F.provingSetup(this.state, this.d.playerName());
    this.runProving(new LocalSession(p.setup, 0), { brief: p.brief });
  }

  async resumeProving(entry) {
    this.screen('loading');
    $('loadText').textContent = T.MENU2.loading.replace('Chapter 2', T.CHAPTERS_UI.proving);
    $('loadBar').style.width = '0%';
    const r = await LocalSession.resume(entry, (f) => ($('loadBar').style.width = `${Math.round(f * 100)}%`));
    if (!r.ok) { this.d.toast(T.MENU2.restarted); this.startProving(); return; }
    const card = R.provingBattle(this.state, this.d.playerName()).card;
    this.runProving(r.session, { brief: T.briefingFor2(card, T.ctxOf2(this.state)), restore: entry.tutorial || null, storyRestore: entry.story || null, resumed: true });
  }

  runProving(session, { brief, restore = null, storyRestore = null, resumed = false }) {
    if (this.map) this.map.hide();
    const p = { session, tut: null, ui: null };
    this.prov = p;
    const h = this.d.runTutorial({
      session, table: PROVING, restore, storyRestore, resumed,
      briefing: brief.lines, objectives: [brief.goal],
      onSave: () => this.saveProving(),
      // only while this Proving is the one running (a late end from a left or replaced run is ignored)
      onEnd: (kind) => { if (this.prov === p) this.provingEnded(kind); },
    });
    p.tut = h.tut;
    p.ui = h.ui;
    if (!resumed) this.saveProving();
  }

  /** Write the Proving in progress to Chapter 2's battle key (never Kettle Yard's). */
  saveProving() {
    const p = this.prov, s = this.state;
    if (!p || !s || s.phase !== 'proving' || p.session.game.over || (p.tut && p.tut.finished)) return;
    const ui = p.ui;
    this.store.saveBattle(p.session.snapshot({ kind: 'proving', cid: s.seed, tutorial: p.tut ? p.tut.save() : null, story: ui && ui.story ? ui.story.snapshot(ui.animT) : null }));
  }

  provingEnded(kind) {
    this.prov = null;
    this.store.clearBattle();
    this.d.endTutorial();
    if (kind === 'restart') { this.startProving(); return; }
    const r = F.afterProving(this.state, { skipped: kind !== 'won', won: kind === 'won' });
    this.save(r.state);
    this.card({ title: T.CHAPTERS_UI.proving, lines: r.beat, onNext: () => this.showMap({ report: r.report }) });
  }

  // ---------------------------------------------------------------- star map

  showMap({ report = null, enemyEvents = null, animate = false } = {}) {
    if (!report) {
      const r = F.currentReport2(this.state);
      if (JSON.stringify(r.state) !== JSON.stringify(this.state)) this.save(r.state);
      report = r.report;
    }
    // the report's act cards and the Compact offers, once per turn (ctl.acts), before the map
    const c = F.ctlOf2(this.state);
    if (c.acts !== this.state.turn && !animate) {
      const queue = [...report.acts.map((a) => ({ kind: 'act', a })), ...F.compactOffers(this.state, report).map((who) => ({ kind: 'compact', who }))];
      this.save(F.withCtl2(this.state, { acts: this.state.turn }));
      if (queue.length) return this.runQueue(queue, () => this.showMap({ report }));
    }
    const pending = F.pendingChoice(this.state);
    if (pending) return this.showChoice(pending, () => this.showMap({ report }));
    this.screen('starmap2');
    if (!this.map) {
      this.map = new StarMap2($('starmap2Root'), {
        onBrief: (op) => this.openBriefing(op),
        onOrder: (op) => this.order(op),
        onFree: (a) => this.free(a),
        onMenu: () => { this.map.hide(); this.menu({ back: 'map' }); },
        // Orders on the report: phase 'orders', and the map redraws with it (its cards can be briefed from now on)
        onOrders: () => { const s = F.toOrders2(this.state); if (s !== this.state) { this.save(s); this.map.show(s); } },
      });
    }
    this.map.show(this.state, { report, enemyEvents, animate });
  }

  runQueue(queue, done) {
    const q = queue.shift();
    if (!q) return done();
    const next = () => this.runQueue(queue, done);
    if (q.kind === 'act') return this.card({ title: q.a.title, text: q.a.text, lines: q.a.lines, onNext: next });
    if (q.kind === 'compact') return this.compactCard(q.who, next);
    return next();
  }

  /** Fortify and Stand by apply at once; a battle opens its briefing. */
  order(op) {
    if (F.isBattle2(op)) return this.openBriefing(op);
    try { this.save(F.begin2(this.state, op).state); } catch (e) { this.d.toast(String(e.message || e)); return; }
    this.runEnemy();
  }

  /** Free actions: buy, recon, detach, refit, post, compact, darken. Beats play as a card; other results as a toast. */
  free(action) {
    let r;
    try { r = R.applyFree(this.state, action); } catch (e) { this.d.toast(String(e.message || e)); return; }
    this.save(r.state);
    const lines = [];
    for (const e of r.events) {
      if (e.k === 'beat') lines.push(...T.beatLines2(e, T.ctxOf2(this.state)));
      else if (e.k === 'recon') lines.push(T.reconLine2(e));
      else if (e.k === 'compact') lines.push(...T.COMPACT2[e.who].reply.map((l) => [...l]));
    }
    const results = r.events.filter((e) => !T.NO_RESULT2.includes(e.k) && e.k !== 'beat').map((e) => T.resultLine2(e)).filter(Boolean);
    if (lines.length) return this.card({ lines, after: results, onNext: () => this.showMap() });
    if (results.length) this.d.toast(results.join(' '));
    this.showMap();
  }

  // ---------------------------------------------------------------- briefing (10.3)

  openBriefing(op) {
    let r;
    try { r = R.brief(this.state, op); } catch (e) { this.d.toast(String(e.message || e)); this.showMap(); return; }
    this.save(r.state);
    this.renderBrief(r.state.battle, r.card, {
      onBack: () => { this.save(R.cancelBrief(this.state).state); this.showMap(); },
      onBegin: () => this.beginBattle(),
    });
  }

  renderBrief(op, card, { onBack = null, onBegin }) {
    const v = F.briefingView2(this.state, op, card);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    try { this.d.mapThumb(cv, v.map); } catch { /* decoration */ }
    renderBriefing({ kicker: v.kicker, title: v.title, preview: cv, lines: v.lines, objectives: v.objectives, beginLabel: T.BRIEF_UI2.begin, backLabel: T.BRIEF_UI2.back, onBegin, onBack, speakers: this.speakers() });
    this.screen('briefing');
  }

  beginBattle() {
    const s = this.state, op = s.battle;
    if (!op || op.started) return;
    let r;
    try { r = F.begin2(s, op, this.d.playerName()); } catch (e) { this.d.toast(String(e.message || e)); this.showMap(); return; }
    this.save(r.state);
    this.playBattle(new LocalSession(r.setup, 0), { launchEvents: r.events });
  }

  // ---------------------------------------------------------------- battle

  playBattle(session, { restore = null, resumed = false, keepId, launchEvents = [] } = {}) {
    const s = this.state, op = s.battle;
    const client = session.setup.scenario.client;
    if (client.speed > 0) session.speed = client.speed;
    if (keepId === undefined) {
      const hub = client.keep != null ? session.game.ents.find((e) => e.owner === client.keep && TYPES[e.t].tags.includes('hub')) : null;
      keepId = hub ? hub.id : null;
    }
    const v = F.briefingView2(s, op, R.currentBattle(s).card);
    const b = { session, ui: null, keepId, withdrawn: false, ended: false, launchEvents };
    this.battle = b;
    if (this.map) this.map.hide();
    b.ui = this.d.startGame(session, {
      campaign: { kind: 'battle', chapter: 2 },
      // the battle's objective line is the goal alone (the briefing showed the New line and its tip; the tips teach it
      // in battle): a phone shows it in the lane, where the whole list was too long (C4 play review)
      briefing: v.lines, objectives: [v.goal], storyRestore: restore, shop: F.shopTypes2(s),
      comms: this.profile.loadProfile().comms,
      onSave: () => this.saveBattle(),
      onDecided: (game, sess, info) => (this.battle === b ? this.commitResult(game, info) : false),
      onEnd: (game, sess, info) => { if (this.battle === b) this.battleEnded(game, info); },
      onFrame: (ui, now) => this.tipFrame(ui, now),
    });
    if (client.tips) {
      const prof = this.profile.loadProfile();
      b.tips = shellOf(client).createTips({ seen: prof.tips, taught: prof.tutorialTips || [] });
      b.second = (s.record.battles | 0) === 1;
      b.tipT = 0;
      b.tipSeen = { idle: new Map(), hp: new Map(), hitAt: -1e9, attack: b.ui.lastAttackMsg };
    }
    if (!resumed) for (const e of launchEvents) if (e.k === 'beat') for (const l of T.beatLines2(e, T.ctxOf2(s))) b.ui.say(l, 'story');
    const bar = $('resumeBar');
    bar.hidden = !resumed;
    $('resumeBtn').onclick = () => { bar.hidden = true; session.paused = false; };
    if (!resumed) {
      const st = F.playing2(this.state);
      if (st !== this.state) this.save(st);
      this.saveBattle();
    }
  }

  tipFrame(ui, now) {
    const b = this.battle;
    if (!b || !b.tips || b.ended || ui !== b.ui || now - b.tipT < 250 || b.session.paused) return;
    b.tipT = now;
    const touch = input.last !== 'mouse';
    const deep = ui.shell && ui.shell.deepContext ? ui.shell.deepContext(ui.game, ui.seat, { met: ui.story && ui.story.met, visible: (x, y) => ui.vision.visibleAt(x, y), goals: ui.client.tags || [] }) : null;
    const tip = b.tips.update({ ...tipContext(ui, b.tipSeen, now), ...deep, touch, second: b.second }, now);
    if (!tip) return;
    ui.say({ id: `tip_${tip.id}`, speaker: tip.speaker, text: touch && tip.touch ? tip.touch : tip.text }, 'tip');
    this.profile.saveProfile(tipShown(this.profile.loadProfile(), tip.id));
  }

  saveBattle() {
    const b = this.battle, s = this.state;
    if (!b || b.ended || b.committed || !s || !s.battle || b.session.game.over) return;
    const ui = b.ui;
    this.store.saveBattle(b.session.snapshot({
      kind: 'campaign2', cid: s.seed, turn: s.turn, sys: s.battle.sys, op: s.battle.op, keepId: b.keepId,
      launchEvents: b.launchEvents, story: ui && ui.story ? ui.story.snapshot(ui.animT) : null,
    }));
  }

  async resumeBattle() {
    const s = this.state;
    const entry = this.store.loadBattle();
    if (F.battleMatches2(entry, s)) {
      this.screen('loading');
      $('loadText').textContent = 'Resuming the battle…';
      $('loadBar').style.width = '0%';
      const r = await LocalSession.resume(entry, (f) => ($('loadBar').style.width = `${Math.round(f * 100)}%`));
      if (r.ok) { this.playBattle(r.session, { restore: entry.story || null, resumed: true, keepId: entry.keepId ?? null, launchEvents: entry.launchEvents || [] }); return; }
    }
    const launchEvents = F.battleMatches2(entry, s) && Array.isArray(entry.launchEvents) ? entry.launchEvents : [];
    this.store.clearBattle();
    const r = F.restart2(s, this.d.playerName());
    this.save(r.state);
    this.d.toast(T.MENU2.restarted);
    this.renderBrief(r.state.battle, r.card, { onBegin: () => this.playBattle(new LocalSession(r.setup, 0), { launchEvents }) });
  }

  withdraw() {
    const b = this.battle;
    if (!b || b.ended || b.committed) return;
    b.withdrawn = true;
    b.session.paused = false;
    b.session.send({ t: 'surrender' });
  }

  saveExit() {
    if (this.battleDecided()) { this.battleEnded(this.battle.session.game); return; }
    this.saveBattle();
    this.leave();
    this.d.back();
  }

  leave() {
    if (this.battle) this.battle.ended = true;
    this.battle = null;
    this.d.leaveGame();
  }

  /** onDecided: apply the result with the tagged hp (Patience's hull), the goal state and the mechanics met. */
  commitResult(game, info = {}, forced = null) {
    const b = this.battle;
    if (!b || b.ended) return false;
    if (b.committed) return true;
    const ui = b.ui;
    const result = F.resultOf(game, b.session.seat, { withdrawn: b.withdrawn, keepId: b.keepId, forced, seen: ui && ui.story ? ui.story.met : null });
    if (info && info.eliminated && !b.withdrawn) result.eliminated = true;
    const recap = ui && ui.radio ? ui.radio.storyLines() : [];
    let r;
    try { r = F.afterBattle2(this.state, result, { recap, seed: b.session.setup.seed, stats: this.d.statsHTML(game) }); } catch (e) { this.d.toast(String(e.message || e)); return false; }
    b.committed = true;
    b.won = result.won;
    this.save(r.state);
    this.store.clearBattle();
    return true;
  }

  battleEnded(game, info = {}, forced = null) {
    const b = this.battle;
    if (!b || b.ended) return;
    if (!this.commitResult(game, info, forced)) { this.leave(); this.d.back(); return; }
    b.ended = true;
    sfx(b.won ? 'victory' : 'defeat');
    this.leave();
    this.showDebrief();
  }

  // ---------------------------------------------------------------- debrief and its pages (10.3)

  showDebrief() {
    const c = F.ctlOf2(this.state);
    const view = c.debrief;
    if (!view) return this.afterDebrief();
    if (c.step > 0) return this.debriefNext(c.step);
    renderDebrief({
      won: view.won, title: view.title, lines: view.lines, objectives: view.objectives, results: view.results,
      beat: F.inlineBeats2(view), recap: view.recap, stats: view.stats || '', continueLabel: T.DEBRIEF_UI2.continue,
      onContinue: () => this.debriefNext(1), speakers: this.speakers(),
    });
    this.screen('debrief');
  }

  debriefNext(n) {
    const view = F.ctlOf2(this.state).debrief;
    const pages = view ? F.debriefPages2(view) : [];
    if (F.ctlOf2(this.state).step !== n) this.save(F.withCtl2(this.state, { step: n }));
    const p = pages[n - 1];
    if (!p) return this.afterDebrief();
    this.card({ title: p.card.title, text: p.card.text, lines: p.lines, onNext: () => this.debriefNext(n + 1) });
  }

  /** After the debrief's pages: the choices it carries (light or dark, Ledger, refit, Hearing), then the decision or
   *  the enemy phase. */
  afterDebrief() {
    const pending = F.pendingChoice(this.state);
    if (pending) return this.showChoice(pending, () => this.afterDebrief());
    if (this.state.phase === 'decision') return this.showDecision();
    if (this.state.phase === 'done') return this.showEpilogue();
    return this.runEnemy();
  }

  // ---------------------------------------------------------------- cards

  /** The card screen: act cards, the opening, beats; with `choices`, a choice card. */
  card({ kicker = '', title = '', text = '', lines = [], after = [], choices = null, button = T.DEBRIEF_UI2.continue, count = '', onNext = null }) {
    $('c2cKicker').textContent = kicker;
    $('c2cKicker').hidden = !kicker;
    $('c2cTitle').textContent = title;
    $('c2cTitle').hidden = !title;
    $('c2cText').textContent = text;
    $('c2cText').hidden = !text;
    $('c2cLines').innerHTML = lines.map((l) => this.line(l, 48)).join('') + after.map((t) => `<p class="c2after">${esc(t)}</p>`).join('');
    $('c2cReply').innerHTML = '';
    $('c2cReply').hidden = true;
    const box = $('c2cChoices');
    box.innerHTML = '';
    $('c2cCount').textContent = count;
    const nb = $('c2cNext');
    nb.textContent = button;
    nb.hidden = !!choices;
    nb.onclick = () => onNext && onNext();
    if (choices) {
      for (const c of choices) {
        const b = document.createElement('button');
        b.className = `big c2choice${c.primary ? ' primary' : ''}`;
        b.dataset.choice = c.id;
        b.disabled = !!c.disabled;
        const list = (xs, cls) => (xs && xs.length ? `<ul class="${cls}">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
        b.innerHTML = `<b>${esc(c.label)}</b>${c.text ? `<small>${esc(c.text)}</small>` : ''}${list(c.gains, 'gains')}${list(c.costs, 'costs')}${c.disabled ? `<small class="why">${esc(c.disabled)}</small>` : c.cost ? `<small class="cost">${esc(c.cost)}</small>` : ''}`;
        b.onclick = () => c.pick();
        box.appendChild(b);
      }
    }
    this.screen('c2card');
  }

  /** After a choice: its reply lines and Continue. */
  reply(lines, next) {
    $('c2cChoices').innerHTML = '';
    const r = $('c2cReply');
    r.innerHTML = lines.map((l) => this.line(l, 40)).join('');
    r.hidden = !lines.length;
    const nb = $('c2cNext');
    nb.hidden = false;
    nb.textContent = T.DEBRIEF_UI2.continue;
    nb.onclick = () => next();
    if (!lines.length) next();
  }

  act(action) {
    try { const r = R.applyFree(this.state, action); this.save(r.state); return r; } catch (e) { this.d.toast(String(e.message || e)); return null; }
  }

  showChoice(kind, next) {
    const s = this.state;
    if (kind === 'relay') {
      const v = F.relayView2(s);
      const pick = (choice) => { const r = this.act({ a: 'relay', choice }); if (r) this.reply(v[choice].reply.concat(r.events.filter((e) => e.k === 'beat').flatMap((e) => T.beatLines2(e, T.ctxOf2(this.state)))), next); };
      return this.card({ kicker: v.badge || '', title: v.title, text: v.prompt, choices: ['light', 'dark'].map((k) => ({ id: k, label: v[k].label, gains: v[k].gains, costs: v[k].costs, pick: () => pick(k) })) });
    }
    if (kind === 'ledger') {
      const v = F.ledgerView2();
      const pick = (choice) => { if (this.act({ a: 'ledger', choice })) this.reply(v[choice].reply, next); };
      return this.card({ title: v.title, lines: v.lines, choices: ['hand', 'keep'].map((k) => ({ id: k, label: v[k].label, text: v[k].text, pick: () => pick(k) })) });
    }
    if (kind === 'refit') {
      const v = F.refitView2(s);
      return this.card({ title: v.title, text: v.prompt, choices: v.choices.map((c) => ({ id: c.id, label: c.label, text: c.text, pick: () => { if (this.act({ a: 'refitPick', choice: c.id })) this.reply(T.REFIT2.reply, next); } })) });
    }
    if (kind === 'hearing') return this.showHearing(next);
    return next();
  }

  /** The Hearing (10.3): three buttons; a disabled one says why under it, an enabled one what it costs later. */
  showHearing(next) {
    const v = F.hearingView2(this.state);
    const pick = (choice) => {
      const r = this.act({ a: 'hearing', choice });
      if (r) this.reply(r.events.filter((e) => e.k === 'beat').flatMap((e) => T.beatLines2(e, T.ctxOf2(this.state))), next);
    };
    this.card({ title: v.title, lines: v.lines, choices: v.buttons.map((b) => ({ id: b.id, label: b.label, disabled: b.disabled, cost: b.cost, pick: () => pick(b.id) })) });
  }

  compactCard(who, next) {
    const v = F.compactView2(this.state, who);
    this.card({
      title: v.title, lines: v.lines, text: v.closes,
      choices: [
        { id: 'sign', label: v.sign, gains: v.gain, costs: v.pay, disabled: v.blocked, primary: true, pick: () => { const r = this.act({ a: 'compact', who }); if (r) this.reply(v.reply.concat(r.events.filter((e) => e.k === 'beat').flatMap((e) => T.beatLines2(e, T.ctxOf2(this.state)))), next); } },
        { id: 'later', label: v.later, pick: () => next() },
      ],
    });
  }

  showDecision() {
    const v = F.decisionView2(this.state);
    this.card({
      title: v.title, lines: v.lines,
      choices: v.choices.map((c) => ({ id: c.id, label: c.label, text: c.open ? c.text : c.needs, disabled: c.open ? null : c.needs, pick: () => {
        if (!this.act({ a: 'decide', ending: c.id })) return;
        recordLegacy2(this.profile, this.state);
        this.showEpilogue();
      } })),
    });
  }

  /** The epilogue: its panels one at a time, the closing card with the medal and the record, then the Chapter 3 hook. */
  showEpilogue(i = 0) {
    const v = F.epilogueView2(this.state);
    const U = T.EPILOGUE_UI2;
    const n = v.panels.length;
    if (i < n) return this.card({ kicker: U.kicker, title: v.title, lines: [v.panels[i]], count: `${i + 1} / ${n}`, onNext: () => this.showEpilogue(i + 1) });
    if (i === n) {
      const rec = `<table class="stats">${v.record.rows.map(([k, x]) => `<tr><td>${esc(k)}</td><td>${esc(String(x))}</td></tr>`).join('')}</table>`;
      this.card({ kicker: U.kicker, title: v.title, text: v.closing, after: [], onNext: () => this.showEpilogue(i + 1) });
      $('c2cLines').innerHTML = `<p><b class="medal ${esc(v.medal.id)}">${esc(v.medal.name)}</b>${v.medal.hard ? ` <b class="medal hardmark">${esc(v.medal.hard)}</b>` : ''} <span class="dim">${esc(v.medal.text)}</span></p>`
        + `<h3>${esc(v.record.title)}</h3>${rec}` + (v.commendations.length ? `<h3>${esc(U.commendations)}</h3><ul>${v.commendations.map((c) => `<li>${esc(c.name || c)}</li>`).join('')}</ul>` : '');
      return;
    }
    this.card({ title: v.hook.title, lines: v.hook.lines, choices: [
      { id: 'home', label: U.home, pick: () => this.d.home() },
      { id: 'again', label: U.again, pick: () => this.recap() },
    ] });
  }

  // ---------------------------------------------------------------- enemy phase

  runEnemy() {
    const pending = F.pendingChoice(this.state);
    if (pending) return this.showChoice(pending, () => this.runEnemy());
    let r;
    try { r = F.nextTurn2(this.state); } catch (e) { this.d.toast(String(e.message || e)); return this.showMap(); }
    this.save(r.state);
    this.showMap({ report: r.report, enemyEvents: r.events, animate: true });
  }

  // ---------------------------------------------------------------- debug (automated browser tests only)

  /** The Proving alone, with a canon history and no campaign save (window.__rift.proving; its end goes home). */
  debugProving(canon = 'watch') {
    const st = startState(canonLegacy(canon), 7, 'standard');
    const p = F.provingSetup(st, this.d.playerName());
    this.d.runTutorial({
      session: new LocalSession(p.setup, 0), table: PROVING, briefing: p.brief.lines, objectives: [p.brief.goal],
      onSave: () => {}, onEnd: () => { this.d.endTutorial(); this.d.home(); },
    });
  }

  debugHooks() {
    const self = this;
    return {
      get state() { return self.state; },
      campaign: self,
      winBattle() { const b = self.battle; if (b) self.battleEnded(b.session.game, {}, { won: true }); },
      loseBattle() { const b = self.battle; if (b) self.battleEnded(b.session.game, {}, { won: false }); },
      endProving(kind = 'won') { if (self.prov) self.provingEnded(kind); },
      ops: () => R.legalOps(self.state),
      free: (a) => self.free(a),
      order: (op) => self.order(op),
      /** Load a state and show its map (the report already seen). */
      fixture(state) { self.store.reset(); self.save(F.withCtl2(state, { acts: state.turn })); touchChapter(self.profile, 2); self.showMap(); },
      /** A mid-campaign fixture (scripts/shots.mjs `starmap2`, e2e): two systems and a lit relay held, Patience, the
       *  Detachment, a strike due, both voices spoken. */
      fixtureTurn(turn = 8) {
        const st = fixtureState2({ turn, hold: ['cullet', 'plumb'], lit: ['gall'], draw: 1, patience: 75, strikes: [{ power: 'L', src: 'chalk', tgt: 'plumb', S: 2 }] });
        st.voices.burl.spoke = true; st.voices.burl.trust = 1; st.voices.orune.spoke = true;
        this.fixture(st);
      },
      /** Strand's Detachment at the Landing with four systems held and Hale's quiet word open (e2e, C6: march, rest,
       *  the request card's Go to). */
      detachFixture(walk = false) {
        const st = fixtureState2({ turn: 9, hold: ['cullet', 'plumb', 'gall', 'chalk', ...(walk ? ['quill'] : [])], lit: ['gall'], draw: 1, act: 2 });
        st.voices.burl.spoke = true; st.voices.orune.spoke = true;
        st.requests = [{ id: 'quiet_word', until: 11 }];
        st.seen.beats.push('idea_detach'); // its orders already taught, so Take and Raid are open (not held a turn)
        // walk (e2e, C6 review): Quillfen held too, at Cullet Pit with Burl's Hungry Walk open, so Spindlewood's Take
        // is disabled
        if (walk) { st.detachment.at = 'cullet'; st.requests.push({ id: 'hungry_walk', until: 11 }); }
        this.fixture(st);
      },
      /** The Hearing due with the Root Compact signed (e2e: Swear and Plead disabled, each with its reason). */
      hearingFixture() {
        const st = fixtureState2({ turn: 10, hold: ['plumb', 'gall'], lit: ['gall'], compacts: ['burl'], act: 2 });
        st.voices.burl.spoke = true; st.voices.burl.compact = true; st.voices.burl.trust = 2;
        st.flags.hearingDue = true;
        this.fixture(st);
      },
    };
  }
}
