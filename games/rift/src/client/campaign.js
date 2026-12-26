// Campaign controller (docs/CAMPAIGN.md 4.2, 4.15-4.17, 5.4-5.6, 8): the flow between the screens of a campaign.
//   tutorial -> report -> orders -> briefing -> battle -> debrief (act cards, relay choice) -> enemy phase -> report
//   ... -> decision -> epilogue
// Rules come from src/campaign/rules.js (through the pure helpers of campaign-flow.js), text from story.js. The
// campaign is saved after every transition (store.js), the battle result in onEnd before the debrief is drawn, and
// the battle in progress every 30 s of play, on pause, when the tab hides and on pagehide (5.6).
//
//   const cmp = new Campaign({ store, show, startGame, leaveGame, toast, statsHTML, mapThumb, playerName, menu,
//                              startTutorial, resumeTutorial })
//   cmp.open()                       Continue: wherever the save's phase says
//   cmp.newCampaign(level?)          the difficulty card (without a level), the opening card, then the tutorial
//   cmp.tutorialEnded(kind)          the campaign's tutorial was won or skipped: turn 1 on the star map
//   cmp.withdraw() / cmp.saveExit()  the pause menu of a campaign battle (main.js asks cmp.inBattle())
// Screens it owns (public/index.html): briefing, debrief (comms.js renderers), actcard (also the opening card and
// the Pact), relay, decision, epilogue, starmap (the StarMap of starmap.js inside #starmapRoot).
import {
  brief, cancelBrief, applyFree, newCampaign as rulesNew, currentBattle, header, legalOps,
} from '../campaign/rules.js';
import { SYSTEMS, LEVELS, DEFAULT_LEVEL } from '../campaign/map.js';
import { TYPES } from '../sim/data.js';
import { OPENING, PACT, RELAY, UI, LEVEL_TEXT, beatLines, relayChoice, reportLine } from '../campaign/story.js';
import { LocalSession } from './session.js';
import { renderBriefing, renderDebrief, lineHTML } from './comms.js';
import { StarMap, intelCardHTML } from './starmap.js';
import { tipShown } from '../campaign/tips.js';
import { shellOf } from '../campaign/shell.js';
import { deepContext } from '../campaign/ch2/tips.js';
import { recordLegacy, touchChapter } from '../campaign/store.js';
import { esc } from './hud.js';
import { sfx } from './audio.js';
import { input } from './input-mode.js';
import {
  isBattle, briefingView, begin, restart, afterBattle, nextTurn, currentReport, afterTutorial, resultOf, battleMatches,
  decisionView, epilogueView, ctlOf, toOrders, playing,
} from './campaign-flow.js';

const $ = (id) => document.getElementById(id);
const clone = (o) => JSON.parse(JSON.stringify(o));
/** The screens this controller shows (main.js adds them to its screen list). */
export const CAMPAIGN_SCREENS = ['briefing', 'debrief', 'actcard', 'relay', 'decision', 'epilogue', 'starmap', 'cmpnew'];

// Labels story.js has no entry for yet (move them to story.UI).
const TEXT = { loading: 'Resuming the battle…', confirmYes: 'Yes', confirmNo: 'No', home: 'Home' };

/**
 * A confirmation inside the page (no window.confirm: it blocks, and looks foreign on a phone). Resolves true or false.
 * Uses #cmpConfirm (public/index.html), shown over whatever screen is up.
 */
export function confirmBox(text, { yes = TEXT.confirmYes, no = TEXT.confirmNo, danger = false } = {}) {
  const box = $('cmpConfirm');
  $('cmpConfirmText').textContent = text;
  const y = $('cmpConfirmYes'), n = $('cmpConfirmNo');
  y.textContent = yes;
  n.textContent = no;
  y.classList.toggle('danger', !!danger);
  box.hidden = false;
  return new Promise((resolve) => {
    const done = (v) => { box.hidden = true; y.onclick = n.onclick = null; resolve(v); };
    y.onclick = () => done(true);
    n.onclick = () => done(false);
  });
}

export class Campaign {
  constructor(deps) {
    this.d = deps;
    this.store = deps.store;
    this.state = this.load();
    this.map = null;
    this.battle = null; // { session, ui, keepId, withdrawn, ended, launchEvents }
  }

  // ---------------------------------------------------------------- state and save

  /** The campaign in the save (null if none), re-read from the store. A finished save also writes Chapter 1's record
   *  for Chapter 2 once (docs/CHAPTER2.md 11.2: the backfill for runs finished before it existed). */
  load() {
    this.state = this.store.load();
    if (this.state && this.state.phase === 'done') recordLegacy(this.store, this.state);
    return this.state;
  }
  save(state = this.state) {
    this.state = state;
    if (!this.store.save(state)) this.d.toast('The campaign could not be saved (storage full?).');
  }
  /** "Continue campaign: turn 5" (null without a save). */
  continueLabel() {
    const s = this.load();
    if (!s) return null;
    return s.phase === 'tutorial' ? OPENING.title : s.phase === 'done' ? UI.continue : UI.continueTurn.replace('{turn}', s.turn);
  }
  /** A campaign battle is being played and not decided yet (the pause menu offers Withdraw and Save and exit). */
  inBattle() { return !!this.battle && !this.battle.ended && !this.battle.committed; }
  /** The battle in view is decided and its result already saved: only the debrief is left to show. */
  battleDecided() { return !!this.battle && !this.battle.ended && !!this.battle.committed; }

  screen(id) {
    if (id !== 'starmap' && this.map) this.map.hide();
    this.d.show(id);
  }

  // ---------------------------------------------------------------- entry

  /**
   * A new campaign: the difficulty (4.18) unless `level` is given, then the opening card (2.1), then the tutorial (step
   * 0 is its briefing). The old save goes only once a level is picked: Back on the difficulty card keeps it.
   */
  newCampaign(level = null) {
    if (!LEVELS.includes(level)) { this.pickLevel(); return; }
    const prof = this.store.loadProfile();
    if (prof.level !== level) this.store.saveProfile({ ...prof, level });
    // a finished campaign leaves its record for Chapter 2 before it goes (docs/CHAPTER2.md 11.2)
    const old = this.store.load();
    if (old && old.phase === 'done') recordLegacy(this.store, old);
    touchChapter(this.store, 1);
    this.store.reset();
    this.save(rulesNew((Math.random() * 2 ** 31) | 0, { level }));
    this.actCard({ title: OPENING.title, text: OPENING.text, button: UI.begin, onContinue: () => this.d.startTutorial() });
  }

  /** The new campaign card: three levels, the one picked last time (or Standard) highlighted. */
  pickLevel() {
    const prof = this.store.loadProfile();
    const pre = LEVELS.includes(prof.level) ? prof.level : DEFAULT_LEVEL;
    $('newTitle').textContent = UI.menu.newCampaign;
    $('newPick').textContent = LEVEL_TEXT.pick;
    const box = $('newLevels');
    box.innerHTML = '';
    for (const lv of LEVELS) {
      const b = document.createElement('button');
      b.className = `big${lv === pre ? ' primary' : ''}`;
      b.dataset.level = lv;
      b.innerHTML = `${esc(LEVEL_TEXT[lv].name)}<small>${esc(LEVEL_TEXT[lv].help)}</small>`;
      b.onclick = () => this.newCampaign(lv);
      box.appendChild(b);
    }
    $('newBack').onclick = () => this.d.menu();
    this.screen('cmpnew');
  }

  /** Continue: wherever the save's phase says (8.1). */
  open() {
    const s = this.load();
    if (!s) return this.newCampaign();
    touchChapter(this.store, 1);
    switch (s.phase) {
      case 'tutorial': {
        const b = this.store.loadBattle();
        return b && b.kind === 'tutorial' ? this.d.resumeTutorial() : this.d.startTutorial();
      }
      case 'report': case 'orders': return this.showMap();
      case 'briefing': return this.openBriefing(s.battle);
      case 'battle': return this.resumeBattle();
      case 'debrief': return this.showDebrief();
      case 'enemy': return this.runEnemy();
      // Deepbriar's debrief is saved in phase 'decision': draw it again, its pages lead to the decision (8.1)
      case 'decision': return ctlOf(s).debrief ? this.showDebrief() : this.showDecision();
      case 'done': return this.showEpilogue();
      default: return this.showMap();
    }
  }

  /** The campaign's tutorial ended: turn 1 begins, and the star map opens with the `kettle` beat (2.5). */
  tutorialEnded(kind) {
    const s = this.load();
    if (!s || s.phase !== 'tutorial') return false;
    const r = afterTutorial(s, { skipped: kind !== 'won' });
    this.save(r.state);
    this.showMap({ report: r.report });
    return true;
  }

  // ---------------------------------------------------------------- star map

  showMap({ report = null, enemyEvents = null, animate = false } = {}) {
    let s = this.state;
    if (!report) {
      const r = currentReport(s);
      if (JSON.stringify(r.state) !== JSON.stringify(s)) this.save(r.state);
      report = r.report;
    }
    this.screen('starmap');
    if (!this.map) {
      this.map = new StarMap($('starmapRoot'), {
        onOrder: (op) => this.order(op),
        onBrief: (op) => this.order(op),
        onFree: (action) => this.free(action),
        onMenu: () => { this.map.hide(); this.d.menu({ back: 'map' }); }, // its Back returns to the map
        onOrders: () => { const s = toOrders(this.state); if (s !== this.state) this.save(s); },
        // the header explainer was shown this turn: not again after a reload (ctl.explained = the turn)
        onExplained: () => this.save({ ...this.state, ctl: { ...ctlOf(this.state), explained: this.state.turn } }),
      });
    }
    this.map.show(this.state, { report, enemyEvents, animate });
  }

  /** An operation from the star map: a battle opens its briefing; Fortify and Stand by apply at once (4.2). */
  order(op) {
    if (!op || !op.op) return;
    if (isBattle(op)) { this.openBriefing(op); return; }
    try {
      const r = begin(this.state, op);
      this.save(r.state);
    } catch (e) { this.d.toast(String(e.message || e)); return; }
    this.runEnemy();
  }

  /** Free actions (4.2): post a Reserve, sign the Pact, the difficulty. Signing plays the `pact` beat. */
  free(action, { quiet = false } = {}) {
    let r;
    try { r = applyFree(this.state, action); } catch (e) { this.d.toast(String(e.message || e)); return; }
    this.save(r.state);
    if (quiet) return;
    const beat = r.events.find((e) => e.k === 'beat');
    if (beat) {
      this.actCard({ title: beat.id === 'pact' ? PACT.title : '', lines: beatLines(beat), onContinue: () => this.showMap() });
      return;
    }
    this.showMap();
  }

  // ---------------------------------------------------------------- briefing (8.4)

  openBriefing(op) {
    let r;
    try { r = brief(this.state, op); } catch (e) { this.d.toast(String(e.message || e)); this.showMap(); return; }
    this.save(r.state);
    this.renderBrief(r.state.battle, r.card, {
      onBack: () => { this.save(cancelBrief(this.state).state); this.showMap(); },
      onBegin: () => this.beginBattle(),
    });
  }

  renderBrief(op, card, { onBack = null, onBegin }) {
    const v = briefingView(this.state, op, card);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    try { this.d.mapThumb(cv, v.map); } catch { /* the preview is decoration */ }
    renderBriefing({
      kicker: v.kicker, title: v.title, preview: cv, lines: v.lines, objectives: v.objectives, intel: intelHTML(card),
      beginLabel: UI.begin, backLabel: UI.backToMap, onBegin, onBack,
    });
    this.screen('briefing');
  }

  /** Begin (4.16 battle.started): from here the operation is spent whatever happens. The first assault on a Neutral
   *  Accord was confirmed on the target card (starmap.js) before the briefing opened. */
  beginBattle() {
    const s = this.state, op = s.battle;
    if (!op || op.started) return;
    let r;
    try { r = begin(s, op, this.d.playerName()); } catch (e) { this.d.toast(String(e.message || e)); this.showMap(); return; }
    this.save(r.state);
    this.playBattle(new LocalSession(r.setup, 0), { launchEvents: r.events });
  }

  // ---------------------------------------------------------------- battle (5.4-5.6)

  playBattle(session, { restore = null, resumed = false, keepId, launchEvents = [] } = {}) {
    const s = this.state, op = s.battle;
    const client = session.setup.scenario.client;
    if (client.speed > 0) session.speed = client.speed; // Easy starts at ¾ speed (4.18); the pause menu changes it
    if (keepId === undefined) {
      const hub = client.keep != null ? session.game.ents.find((e) => e.owner === client.keep && TYPES[e.t].tags.includes('hub')) : null;
      keepId = hub ? hub.id : null;
    }
    const v = briefingView(s, op, currentBattle(s).card);
    const b = { session, ui: null, keepId, withdrawn: false, ended: false, launchEvents };
    this.battle = b;
    if (this.map) this.map.hide();
    b.ui = this.d.startGame(session, {
      campaign: { kind: 'battle' },
      briefing: v.lines, objectives: v.objectives, storyRestore: restore,
      comms: this.store.loadProfile().comms,
      onSave: () => this.saveBattle(),
      // only for this battle: a view left early (Withdraw, then Save and exit) must not end the next battle
      onDecided: (game, sess, info) => (this.battle === b ? this.commitResult(game, info) : false),
      onEnd: (game, sess, info) => { if (this.battle === b) this.battleEnded(game, info); },
      onFrame: (ui, now) => this.tipFrame(ui, now),
    });
    // the tips of the first two campaign battles (7.6), once per profile
    if (client.tips) {
      const prof = this.store.loadProfile();
      b.tips = shellOf(client).createTips({ seen: prof.tips, taught: prof.tutorialTips || [] }); // Chapter 1's unless the battle is Chapter 2's
      b.second = ((this.state && this.state.record && this.state.record.battles) | 0) === 1; // the army tip (TOUCH.md 7.4)
      b.tipT = 0;
      b.tipSeen = { idle: new Map(), hp: new Map(), hitAt: -1e9, attack: b.ui.lastAttackMsg };
    }
    // "at the action" (2.5): the war beat plays on the radio as the battle starts
    if (!resumed) for (const e of launchEvents) if (e.k === 'beat') for (const l of beatLines(e)) b.ui.say(l, 'story');
    const bar = $('resumeBar');
    bar.hidden = !resumed;
    $('resumeBtn').textContent = `▶ ${UI.resume}`;
    $('resumeBtn').onclick = () => { bar.hidden = true; session.paused = false; };
    if (!resumed) {
      const st = playing(this.state);
      if (st !== this.state) this.save(st);
      this.saveBattle();
    }
  }

  /** Every frame of a campaign battle: a few times a second, the first battles' tips (7.6). */
  tipFrame(ui, now) {
    const b = this.battle;
    if (!b || !b.tips || b.ended || ui !== b.ui || now - b.tipT < 250 || b.session.paused) return;
    b.tipT = now;
    const touch = input.last !== 'mouse';
    const deep = ui.client && ui.client.chapter === 2 // Chapter 2's tips also read its Deep units, markers and mechanics met
      ? deepContext(ui.game, ui.seat, { met: ui.story && ui.story.met, visible: (x, y) => ui.vision.visibleAt(x, y), goals: ui.client.tags || [] }) : null;
    const tip = b.tips.update({ ...tipContext(ui, b.tipSeen, now), ...deep, touch, second: b.second }, now);
    if (!tip) return;
    // the words follow the input of the moment the tip shows (TOUCH.md 7.4)
    ui.say({ id: `tip_${tip.id}`, speaker: tip.speaker, text: touch && tip.touch ? tip.touch : tip.text }, 'tip');
    this.store.saveProfile(tipShown(this.store.loadProfile(), tip.id));
  }

  /** Write the battle in progress (5.6). Only through session.snapshot, so the system queue is kept. */
  saveBattle() {
    const b = this.battle, s = this.state;
    if (!b || b.ended || b.committed || !s || !s.battle || b.session.game.over) return;
    const ui = b.ui;
    this.store.saveBattle(b.session.snapshot({
      kind: 'campaign', cid: s.seed, turn: s.turn, sys: s.battle.sys, op: s.battle.op, keepId: b.keepId,
      launchEvents: b.launchEvents, story: ui && ui.story ? ui.story.snapshot(ui.animT) : null,
    }));
  }

  /** Continue into a battle in progress: resume it where it stopped, or restart it from its briefing (5.6). */
  async resumeBattle() {
    const s = this.state;
    const entry = this.store.loadBattle();
    if (battleMatches(entry, s)) {
      this.screen('loading');
      $('loadText').textContent = TEXT.loading;
      $('loadBar').style.width = '0%';
      const r = await LocalSession.resume(entry, (f) => ($('loadBar').style.width = `${Math.round(f * 100)}%`));
      if (r.ok) {
        this.playBattle(r.session, { restore: entry.story || null, resumed: true, keepId: entry.keepId ?? null, launchEvents: entry.launchEvents || [] });
        return;
      }
    }
    // the launch's own beat (war) plays again when the restarted battle begins
    const launchEvents = battleMatches(entry, s) && Array.isArray(entry.launchEvents) ? entry.launchEvents : [];
    this.store.clearBattle();
    const r = restart(s, this.d.playerName());
    this.save(r.state);
    this.d.toast(UI.restarted);
    this.renderBrief(r.state.battle, r.card, { onBegin: () => this.playBattle(new LocalSession(r.setup, 0), { launchEvents }) });
  }

  /** Withdraw (4.15): concede. The surrender ends the game; onEnd reports a defeat that is not "fought" before 6:00. */
  withdraw() {
    const b = this.battle;
    if (!b || b.ended || b.committed) return;
    b.withdrawn = true;
    b.session.paused = false;
    b.session.send({ t: 'surrender' });
  }

  /** Save and exit: the battle resumes where it stopped (8.5). A decided battle goes on to its debrief instead. */
  saveExit() {
    if (this.battleDecided()) { this.battleEnded(this.battle.session.game); return; }
    this.saveBattle();
    this.leave();
    this.d.menu();
  }

  leave() {
    if (this.battle) this.battle.ended = true;
    this.battle = null;
    this.d.leaveGame();
  }

  /**
   * onDecided (4.16, 5.6): the moment the battle is decided (game over, or the commander's seat out), apply the result,
   * save it and drop the battle entry, so neither a reload nor Save and exit in the moments before the debrief can
   * undo a defeat or a Withdraw. Returns false if the result could not be applied. `forced` = debug hook.
   */
  commitResult(game, info = {}, forced = null) {
    const b = this.battle;
    if (!b || b.ended) return false;
    if (b.committed) return true;
    const result = resultOf(game, b.session.seat, { withdrawn: b.withdrawn, keepId: b.keepId, forced });
    if (info && info.eliminated && !b.withdrawn) result.eliminated = true;
    const recap = b.ui && b.ui.radio ? b.ui.radio.storyLines() : [];
    const stats = this.d.statsHTML(game);
    let r;
    try {
      r = afterBattle(this.state, result, { recap, seed: b.session.setup.seed, stats });
    } catch (e) {
      this.d.toast(String(e.message || e));
      return false;
    }
    b.committed = true;
    b.won = result.won;
    this.save(r.state);
    this.store.clearBattle();
    return true;
  }

  /** onEnd (5.4): the debrief, about 2 s after the battle was decided (the result is committed by then). */
  battleEnded(game, info = {}, forced = null) {
    const b = this.battle;
    if (!b || b.ended) return;
    if (!this.commitResult(game, info, forced)) { this.leave(); this.d.menu(); return; }
    b.ended = true;
    sfx(b.won ? 'victory' : 'defeat');
    this.leave();
    this.showDebrief();
  }

  // ---------------------------------------------------------------- debrief and its pages (8.6)

  /** The pages after the debrief: act cards, the relay choice, the decision (in beat order). */
  pages(view) {
    return (view.beats || []).filter((x) => x.card || x.id === 'relay' || x.id === 'throat');
  }

  showDebrief() {
    const c = ctlOf(this.state);
    const view = c.debrief;
    if (!view) return this.runEnemy();
    if (c.step > 0) return this.debriefNext(c.step);
    const inline = (view.beats || []).filter((x) => !(x.card || x.id === 'relay' || x.id === 'throat'));
    renderDebrief({
      won: view.won, title: view.title, lines: view.lines, objectives: view.objectives, results: view.results,
      beat: inline.flatMap((x) => x.lines), recap: view.recap, stats: view.stats || '', continueLabel: UI.continue,
      onContinue: () => this.debriefNext(1),
    });
    this.screen('debrief');
  }

  /** Page n of the debrief (1 = the first page after it). */
  debriefNext(n) {
    const view = ctlOf(this.state).debrief;
    const pages = view ? this.pages(view) : [];
    if (ctlOf(this.state).step !== n) this.save({ ...this.state, ctl: { ...ctlOf(this.state), step: n } });
    const p = pages[n - 1];
    if (!p) {
      if (this.state.phase === 'decision') return this.showDecision();
      if (this.state.flags.relayPending) return this.showRelay(() => this.debriefNext(n));
      return this.runEnemy();
    }
    const next = () => this.debriefNext(n + 1);
    if (p.id === 'relay') return this.state.flags.relayPending ? this.showRelay(next, p.lines) : next();
    if (p.id === 'throat') return this.showDecision(p.lines);
    // an act card: the card, the beat's lines, the Board's dispatch line
    const dispatch = p.dispatch || (p.dispatchLater ? ctlOf(this.state).dispatch : null);
    this.actCard({ kicker: '', title: p.card.title, text: p.card.text, lines: p.lines, after: dispatch ? [dispatch] : [], onContinue: next });
  }

  /** The act card screen; also the opening card and the Pact's beat. */
  actCard({ kicker = '', title = '', text = '', lines = [], after = [], button = UI.continue, onContinue }) {
    $('actKicker').textContent = kicker;
    $('actKicker').hidden = !kicker;
    $('actTitle').textContent = title;
    $('actText').textContent = text;
    $('actText').hidden = !text;
    $('actLines').innerHTML = [...lines, ...after].map((l) => lineHTML(l, 48)).join('');
    $('actLines').hidden = !lines.length && !after.length;
    const b = $('actContinue');
    b.textContent = button;
    b.onclick = () => onContinue && onContinue();
    this.screen('actcard');
  }

  /** The relay choice (2.6) in the Rootfall debrief. */
  showRelay(next, lines = beatLines('relay')) {
    const s = this.state;
    $('relayTitle').textContent = RELAY.title;
    $('relayPrompt').textContent = RELAY.prompt;
    $('relayLines').innerHTML = lines.map((l) => lineHTML(l, 48)).join('');
    $('relayReply').innerHTML = '';
    $('relayReply').hidden = true;
    $('relayNext').hidden = true;
    const box = $('relayChoices');
    box.innerHTML = '';
    for (const [key, choice] of [['shut', 'shut'], ['restore', 'restored']]) {
      const c = relayChoice(key, s);
      const btn = document.createElement('button');
      btn.className = 'big'; // neither choice is the right one (2.6): no button is highlighted
      btn.dataset.relay = choice;
      btn.innerHTML = `${esc(c.label)}<small>${esc(c.text)}</small>`;
      btn.onclick = () => {
        let r;
        try { r = applyFree(this.state, { a: 'relay', choice }); } catch (e) { this.d.toast(String(e.message || e)); return; }
        const d = r.events.find((e) => e.k === 'dispatch');
        const st = { ...r.state, ctl: { ...ctlOf(r.state), dispatch: d ? reportLine('dispatch', d) : null } };
        this.save(st);
        box.innerHTML = '';
        $('relayReply').innerHTML = c.reply.map((l) => lineHTML(l, 40)).join('');
        $('relayReply').hidden = false;
        const nb = $('relayNext');
        nb.hidden = false;
        nb.textContent = UI.continue;
        nb.onclick = () => next();
      };
      box.appendChild(btn);
    }
    this.screen('relay');
  }

  /** The decision at the Throat (2.6). */
  showDecision(lines = beatLines('throat')) {
    const v = decisionView(this.state);
    $('decTitle').textContent = v.title;
    $('decLines').innerHTML = lines.map((l) => lineHTML(l, 48)).join('');
    $('decPrompt').textContent = v.prompt;
    const box = $('decChoices');
    box.innerHTML = '';
    for (const c of v.choices) {
      const btn = document.createElement('button');
      btn.className = 'big';
      btn.disabled = !c.open;
      btn.dataset.ending = c.id;
      btn.innerHTML = `${esc(c.label)}<small>${esc(c.open ? c.text : c.needs || '')}</small>`;
      btn.onclick = () => {
        let r;
        try { r = applyFree(this.state, { a: 'decide', ending: c.id }); } catch (e) { this.d.toast(String(e.message || e)); return; }
        this.save(r.state);
        recordLegacy(this.store, r.state); // Chapter 1's record for Chapter 2 (docs/CHAPTER2.md 2.2, 11.2)
        this.showEpilogue();
      };
      box.appendChild(btn);
    }
    this.screen('decision');
  }

  /** The epilogue (2.7): panels one at a time, then the closing card and the record with the medal. */
  showEpilogue(i = 0) {
    const v = epilogueView(this.state);
    const panel = $('epiPanel'), end = $('epiEnd');
    $('epiTitle').textContent = v.title;
    if (i < v.panels.length) {
      panel.hidden = false;
      end.hidden = true;
      panel.innerHTML = lineHTML(v.panels[i], 64);
      $('epiCount').textContent = `${i + 1} / ${v.panels.length}`;
      const b = $('epiNext');
      b.hidden = false;
      b.textContent = UI.continue;
      b.onclick = () => this.showEpilogue(i + 1);
      $('epiHome').hidden = true;
      $('epiAgain').hidden = true;
    } else {
      panel.hidden = true;
      end.hidden = false;
      $('epiCount').textContent = '';
      $('epiNext').hidden = true;
      $('epiHale').innerHTML = lineHTML(v.hale, 48);
      $('epiClosing').textContent = v.closing;
      $('epiMedal').innerHTML = `<b class="medal ${esc(v.medal.id)}">${esc(v.medal.name)}</b>${v.medal.hard ? ` <b class="medal hardmark">${esc(v.medal.hard)}</b>` : ''} <span class="dim">${esc(v.medal.text)}</span>`;
      $('epiRecord').innerHTML = `<h3>${esc(v.record.title)}</h3><table class="stats">${v.record.rows.map(([k, x]) => `<tr><td>${esc(k)}</td><td>${esc(String(x))}</td></tr>`).join('')}</table>`;
      const h = $('epiHome'), a = $('epiAgain');
      h.hidden = false; a.hidden = false;
      h.textContent = TEXT.home;
      a.textContent = UI.menu.newCampaign;
      h.onclick = () => this.d.home();
      a.onclick = () => this.newCampaign();
    }
    this.screen('epilogue');
  }

  // ---------------------------------------------------------------- enemy phase (4.11, 8.3)

  /** The enemy phase, then the next situation report on the star map (animated). */
  runEnemy() {
    let r;
    try { r = nextTurn(this.state); } catch (e) {
      // the relay choice comes first (rules.enemyPhase refuses until it is made)
      if (this.state.flags && this.state.flags.relayPending) return this.showRelay(() => this.runEnemy());
      this.d.toast(String(e.message || e));
      return this.showMap();
    }
    this.save(r.state);
    const rep = currentReport(r.state, r.events);
    if (JSON.stringify(rep.state) !== JSON.stringify(r.state)) this.save(rep.state);
    this.showMap({ report: rep.report, enemyEvents: r.events, animate: true });
  }

  // ---------------------------------------------------------------- debug (automated browser tests only)

  debugHooks() {
    const self = this;
    return {
      get state() { return self.state; },
      campaign: self,
      header: () => header(self.state),
      /** End the battle in progress as won / lost, through the same path as onEnd. */
      winBattle() { const b = self.battle; if (b) self.battleEnded(b.session.game, {}, { won: true }); },
      loseBattle() { const b = self.battle; if (b) self.battleEnded(b.session.game, {}, { won: false }); },
      order: (op) => self.order(op),
      ops: () => legalOps(self.state),
      free: (a) => self.free(a),
      systems: () => clone(SYSTEMS),
    };
  }
}

/** The read-only Intel row of the briefing (8.4): the target card's own markup (starmap.js), without its controls. */
export const intelHTML = (card) => intelCardHTML(card);

/**
 * What the tips of 7.6 look at, measured from the battle in progress (src/campaign/tips.js documents the fields).
 * `seen` carries what needs a memory between samples: when each Engineer went idle, structure hit points, the last
 * off-screen attack alert.
 */
export function tipContext(ui, seen, now) {
  const g = ui.game, seat = ui.seat, me = g.players[seat];
  const c = { sec: Math.floor(g.tick / 20), supply: me.supply, supplyCap: me.supplyCap, pump: false, armory: false, foundry: false,
    barracks: false, turret: false, idleWorker: false, idleNow: false, damaged: false, towerSeen: false, flyerSeen: false };
  const enemyBuildings = [];
  const idle = new Map();
  for (const e of g.ents) {
    if (e.dead || e.owner < 0) continue;
    const T = TYPES[e.t];
    if (e.owner === seat) {
      if (T.kind === 'building') {
        if (e.t === 'f_extract') c.pump = true;
        if (e.done) {
          if (e.t === 'f_armory') c.armory = true;
          if (e.t === 'f_foundry') c.foundry = true;
          if (e.t === 'f_barracks') c.barracks = true;
          if (e.t === 'f_turret') c.turret = true;
          if (e.hp < T.hp) c.damaged = true;
        }
        const was = seen.hp.get(e.id);
        if (was !== undefined && e.hp < was) seen.hitAt = now;
        seen.hp.set(e.id, e.hp);
      } else if (T.tags.includes('worker') && e.orders && !e.orders.length && !e.inside) {
        const since = seen.idle.get(e.id) ?? now;
        idle.set(e.id, since);
        c.idleNow = true;
        if (now - since >= 10000) c.idleWorker = true;
      }
    } else if (g.players[e.owner] && g.players[e.owner].team !== me.team) {
      if (T.kind === 'building') enemyBuildings.push(e);
      if (ui.vision.visibleAt(e.x, e.y)) {
        if (T.tags.includes('tower')) c.towerSeen = true;
        if (T.air) c.flyerSeen = true;
      }
    }
  }
  seen.idle = idle;
  c.underAttack = now - seen.hitAt < 5000;
  if (ui.lastAttackMsg !== seen.attack) { c.alertOff = ui.lastAttackMsg !== undefined; seen.attack = ui.lastAttackMsg; }
  const first = (ui.session.setup.scenario.client.script || []).find((x) => x.id === 'first');
  if (first && first.when && Number.isFinite(first.when.sec)) c.firstSec = first.when.sec + 60;
  const sel = ui.sel.map((id) => g.byId.get(id)).filter((e) => e && !e.dead && e.owner === seat && TYPES[e.t].kind === 'unit');
  c.selUnit = sel.length > 0;
  const d2 = (a, x, y) => (a.x - x) ** 2 + (a.y - y) ** 2;
  c.plainMove = sel.some((u) => {
    const o = u.orders && u.orders[0];
    if (!o || o.k !== 'move' || TYPES[u.t].tags.includes('worker') || !TYPES[u.t].weapon || !enemyBuildings.length) return false;
    const near = enemyBuildings.reduce((m, e) => (d2(e, u.x, u.y) < d2(m, u.x, u.y) ? e : m));
    return d2(near, o.x, o.y) < d2(near, u.x, u.y);
  });
  return c;
}
