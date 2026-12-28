// Rift Command client entry: screens (home, skirmish, online lobby, game, results) and wiring.
import { FACTIONS, FACTION_IDS, COLORS, TYPES, aiName } from '../sim/data.js';
import { MAP_INFO, MAP_IDS } from '../sim/maps.js';

/** maps as the menus list them: most players first (8, then 6, 4, 2); same-size maps keep their maps.js order */
const MAP_MENU = [...MAP_IDS].sort((a, b) => MAP_INFO[b].players - MAP_INFO[a].players);
import { LocalSession, NetSession, ReplaySession, Net, SIM_VERSION } from './session.js';
import { GameUI } from './play.js';
import { esc } from './hud.js';
import { autoSummary } from './govview.js';
import { sfx, isMuted, setMuted, unlockAudio } from './audio.js';
import { TutorialUI } from './tutorial-ui.js';
import { tutorialSetup } from '../campaign/tutorial.js';
import { createStore, browserStorage, peekCampaign, continueChapter, touchChapter } from '../campaign/store.js';
import { BRIEFINGS, UI, LEVEL_TEXT } from '../campaign/story.js';
import { levelOf } from '../campaign/map.js';
import { Campaign, CAMPAIGN_SCREENS, confirmBox } from './campaign.js';
import { input, initInputMode } from './input-mode.js';
import { chapter2Open, openChapter2ForDebug } from './release.js';
import { CHAPTERS_UI, MENU2 } from '../campaign/ch2/strings.js';

const $ = (id) => document.getElementById(id);
const screens = ['home', 'skirmish', 'online', 'lobby', 'loading', 'result', 'campaign', ...CAMPAIGN_SCREENS];
const AI_LEVELS = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']];
const S = { ui: null, session: null, net: null, room: null, lastReplay: null, pendingJoin: null, token: sessionStorage.getItem('rift.token') || '', tut: null, cmpBattle: false, netDown: false, claimed: false, leaving: null, skipRoom: null, rejoin: null, restarting: false };
let store = null;
let io = null;
try { io = browserStorage(localStorage); store = createStore(io); } catch { io = { get: () => null, set: () => {}, remove: () => {} }; store = createStore(io); }
if (location.hash.includes('debug') && /[#&]ch2\b/.test(location.hash)) openChapter2ForDebug();

function show(id) {
  for (const s of screens) { const el = $(s); if (el) el.hidden = s !== id; }
  const inGame = id === null;
  $('hud').hidden = !inGame;
  document.body.classList.toggle('ingame', inGame);
}

function toast(text, ms = 3200) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.hidden = true), ms);
}

const playerName = () => (localStorage.getItem('rift.name') || '').slice(0, 24) || 'Commander';

// ------------------------------------------------------------------ home
function initHome() {
  $('btnSkirmish').onclick = () => { unlockAudio(); openSkirmish(); };
  $('btnCampaign').onclick = () => { unlockAudio(); openCampaign('home'); };
  campaignLabel();
  $('btnOnline').onclick = () => { unlockAudio(); openOnline(); };
  const snd = $('btnSound');
  const label = () => (snd.textContent = isMuted() ? '🔇 Sound off' : '🔊 Sound on');
  label();
  snd.onclick = () => { setMuted(!isMuted()); label(); };
  for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => { leaveOnline(); goHome(); };
  for (const f of FACTION_IDS) {
    const d = document.createElement('div');
    d.className = `faction ${f}`;
    d.innerHTML = `<b>${FACTIONS[f].name}</b><span>${FACTIONS[f].blurb}</span>`;
    $('factionList').appendChild(d);
  }
}

function goHome() {
  campaignLabel();
  show('home');
}

// ------------------------------------------------------------------ campaign
// The flow of a campaign lives in campaign.js (star map, briefing, battle, debrief, enemy phase, the end). Here: the
// Campaign menu (docs/CAMPAIGN.md 8.1) and the tutorial battle, which the campaign starts in phase 'tutorial' and
// which can be replayed from the menu without touching the save (a replay ends back on the home screen).
const savedTutorial = () => { const b = store.loadBattle(); return b && b.kind === 'tutorial' ? b : null; };
const campaign = new Campaign({
  store,
  show: (id) => show(id),
  startGame: (session, extra) => { startGame(session, extra); return S.ui; },
  leaveGame: () => leaveGame(),
  toast: (t) => toast(t),
  statsHTML: (g) => statsTable(g),
  mapThumb: (c, id) => drawMapThumb(c, id),
  playerName: () => playerName(),
  menu: (o) => openCampaign(o && o.back === 'map' ? 'map' : 'home'),
  home: () => goHome(),
  startTutorial: () => startTutorial(),
  resumeTutorial: () => resumeTutorial(),
});

function campaignLabel() {
  const b = $('btnCampaign');
  if (!b) return;
  const pick = continuePick();
  const cont = pick && pick.chapter === 2 ? T2label() : campaign.continueLabel();
  b.querySelector('small').textContent = cont || (savedTutorial() ? 'Resume the tutorial battle' : UI.menu.newCampaign);
}

// ------------------------------------------------------------------ chapters (docs/CHAPTER2.md 3.1, C4)
// Chapter 2 is a separate chunk (esbuild splitting): campaign2.js and everything under campaign/ch2/ load only when
// a player opens Chapter 2 (or Continue picks it). Until release.js opens it, its card says "Coming soon".
let c2 = null;
let c2loading = null;
/** The chapter Continue resumes: the one played last that has a save (and is open), else the other, else null. */
function continuePick() {
  return continueChapter({ lastChapter: store.loadProfile().lastChapter || null, has: { 1: !!campaign.load(), 2: !!peekCampaign(io, 2) }, open: { 2: chapter2Open() } });
}
/** Chapter 2's progress from its raw save, without loading the chunk. */
function T2label() {
  const p = peekCampaign(io, 2);
  if (!p) return null;
  const roman = ['', 'I', 'II', 'III'][p.act] || p.act;
  const text = p.phase === 'proving' ? CHAPTERS_UI.proving : p.phase === 'done' ? CHAPTERS_UI.finishedShort : CHAPTERS_UI.turn.replace('{turn}', p.turn).replace('{act}', roman);
  return CHAPTERS_UI.continueAs.replace('{n}', 2).replace('{label}', text);
}
/** Load Chapter 2's chunk once and make its controller. */
async function chapter2() {
  if (c2) return c2;
  if (!c2loading) {
    c2loading = import('./campaign2.js').then((m) => {
      c2 = new m.Campaign2({
        io, store,
        show: (id) => show(id),
        addScreens: (ids) => { for (const id of ids) if (!screens.includes(id)) screens.push(id); },
        startGame: (session, extra) => { startGame(session, extra); return S.ui; },
        leaveGame: () => leaveGame(),
        runTutorial: (o) => runTable(o),
        endTutorial: () => closeTutorial(),
        toast: (t) => toast(t),
        statsHTML: (g) => statsTable(g),
        mapThumb: (c, id) => drawMapThumb(c, id),
        playerName: () => playerName(),
        home: () => goHome(),
        back: () => openCampaign(),
        drill: () => { unlockAudio(); startTutorial(); },
        confirmBox: (t, o) => confirmBox(t, o),
      });
      if (location.hash.includes('debug')) window.__riftCampaign2 = c2.debugHooks();
      return c2;
    }).catch((e) => { c2loading = null; throw e; });
  }
  return c2loading;
}
async function openChapter2(fn) {
  if (!chapter2Open()) { toast(CHAPTERS_UI.soonText); return; }
  try { const c = await chapter2(); fn(c); } catch (e) { console.error(e); toast(MENU2.loadFailed); }
}
/**
 * Continue into Chapter 2. The title screen only peeks at its save (peekCampaign); when Chapter 2's own load rejects
 * it, Continue must not stay stuck on that chapter: lastChapter goes back to 1 and Chapter 1 resumes (or the Chapter
 * 2 menu opens when there is no Chapter 1 campaign). C4 review.
 */
function continueChapter2(c) {
  if (c.load()) { c.open(); return; }
  touchChapter(store, 1);
  if (campaign.load()) { toast(MENU2.unreadable); campaign.open(); } else c.menu();
}
/** The battle controller in charge of the pause menu: Chapter 2's while one of its battles runs, else Chapter 1's. */
const cmpCtl = () => (c2 && (c2.inBattle() || c2.battleDecided()) ? c2 : campaign);


/**
 * The Campaign menu (8.1): Continue, New campaign, Replay tutorial, Comms, Difficulty, Reset progress. `back`: where
 * its Back button goes, 'home' or 'map' (opened from the star map, e.g. to change the difficulty); omitted, it stays.
 */
let cmpBack = 'home';
function openCampaign(back) {
  if (back) cmpBack = back;
  const st = campaign.load();
  $('campaign').querySelector('[data-back]').onclick = () => {
    if (cmpBack === 'map' && campaign.load()) { campaign.open(); return; }
    leaveOnline(); goHome();
  };
  const prof = store.loadProfile();
  chapterCards(st);
  const pick = continuePick();
  const cont = $('cmpContinue');
  cont.hidden = !pick;
  const label = pick && pick.chapter === 2 ? T2label() : campaign.continueLabel();
  cont.innerHTML = pick ? `${esc(UI.menu.continue)}<small>${esc(label || '')}</small>` : '';
  cont.onclick = () => { unlockAudio(); if (pick && pick.chapter === 2) openChapter2(continueChapter2); else campaign.open(); };
  $('cmpNew').onclick = async () => {
    unlockAudio();
    if (campaign.load() && !(await confirmBox(UI.menu.newConfirm, { yes: UI.menu.newCampaign, danger: true }))) return;
    campaign.newCampaign();
  };
  $('cmpNew').classList.toggle('primary', !st && !pick);
  // with Chapter 2 open, the buttons under the cards say which chapter they start (C8 review: "New campaign" sat under a
  // Continue that resumed Chapter 2)
  $('cmpNew').textContent = chapter2Open() ? CHAPTERS_UI.newC1 : UI.menu.newCampaign;
  // a replayed tutorial in progress (the campaign is past its tutorial, or there is none)
  const replay = savedTutorial() && !(st && st.phase === 'tutorial');
  $('cmpResume').hidden = !replay;
  $('cmpResume').onclick = () => resumeTutorial();
  $('cmpTutorial').textContent = UI.menu.replayTutorial;
  $('cmpTutorial').onclick = () => { unlockAudio(); startTutorial(); };
  $('cmpCommsLabel').textContent = UI.menu.comms;
  for (const b of document.querySelectorAll('#cmpComms button')) {
    const v = b.dataset.comms;
    b.textContent = v === 'all' ? UI.menu.commsAll : v === 'story' ? UI.menu.commsStory : UI.menu.commsOff;
    b.classList.toggle('on', prof.comms === v);
    b.onclick = () => { const p = store.loadProfile(); p.comms = v; store.saveProfile(p); openCampaign(); };
  }
  // the difficulty (4.18): picked on the new campaign card, changed here between battles
  const lvOn = !!st && st.phase !== 'done';
  $('cmpLevelRow').hidden = $('cmpLevelHelp').hidden = !lvOn;
  if (lvOn) {
    const cur = levelOf(st);
    $('cmpLevelLabel').textContent = LEVEL_TEXT.title;
    $('cmpLevelHelp').textContent = LEVEL_TEXT[cur].help;
    for (const b of document.querySelectorAll('#cmpLevel button')) {
      const lv = b.dataset.level;
      b.textContent = LEVEL_TEXT[lv].name;
      b.classList.toggle('on', lv === cur);
      b.disabled = st.phase === 'battle'; // between battles only
      b.onclick = () => {
        if (lv === cur) return;
        campaign.free({ a: 'level', level: lv }, { quiet: true });
        store.saveProfile({ ...store.loadProfile(), level: lv });
        openCampaign();
      };
    }
  }
  $('cmpReset').textContent = UI.menu.reset;
  $('cmpReset').hidden = !st;
  $('cmpReset').onclick = async () => {
    if (!(await confirmBox(UI.menu.resetConfirm, { yes: UI.menu.reset, danger: true }))) return;
    store.reset();
    campaign.load();
    openCampaign();
  };
  show('campaign');
}

/** The chapter cards on the Campaign screen (3.1): Chapter 1 is the menu below; Chapter 2 opens its own menu, or says
 *  "Coming soon" until release.js opens it. */
function chapterCards(st) {
  const U = CHAPTERS_UI;
  const c1 = $('chap1'), c2b = $('chap2');
  if (!c1 || !c2b) return;
  const open = chapter2Open();
  const p2 = open ? peekCampaign(io, 2) : null;
  c1.querySelector('.ck').textContent = U.c1.kicker;
  c1.querySelector('b').textContent = U.c1.name;
  c1.querySelector('.cn').textContent = st ? campaign.continueLabel() || '' : U.notStarted;
  c2b.querySelector('.ck').textContent = U.c2.kicker;
  c2b.querySelector('b').textContent = U.c2.name;
  c2b.classList.toggle('soon', !open);
  c2b.setAttribute('aria-disabled', open ? 'false' : 'true');
  c2b.querySelector('.cn').textContent = !open ? U.soon : p2 ? T2label() : store.loadProfile().legacy && store.loadProfile().legacy.c1 ? U.open : U.finishFirst;
  c2b.onclick = () => { unlockAudio(); openChapter2((c) => c.menu()); };
}

function startTutorial() {
  if (savedTutorial()) store.clearBattle();
  runTutorial(new LocalSession(tutorialSetup(playerName()), 0), null, null, false);
}

async function resumeTutorial() {
  const rep = savedTutorial();
  if (!rep) return startTutorial();
  show('loading');
  $('loadText').textContent = 'Resuming the battle…';
  $('loadBar').style.width = '0%';
  const r = await LocalSession.resume(rep, (f) => ($('loadBar').style.width = `${Math.round(f * 100)}%`));
  if (!r.ok) {
    store.clearBattle();
    toast('This battle could not be resumed after an update. It starts again.');
    return startTutorial();
  }
  runTutorial(r.session, rep.tutorial || null, rep.story || null, true);
}

/** Write the tutorial battle in progress (never over a campaign battle). Kettle Yard's only: the Proving (debug hook
 *  until C4) has no save of its own yet and must never overwrite a saved Kettle Yard (C3 review). */
const kettleTut = () => !!S.tut && (!S.tut.T || S.tut.T.id === 'kettle');
/** A tutorial table that saves: Kettle Yard (here), or one run by a chapter with its own save (the Proving). */
const savableTut = () => kettleTut() || (!!S.tut && !!S.tutSave);
function saveTutorial() {
  if (S.tut && !kettleTut()) { if (S.tutSave) S.tutSave(); return; }
  const sess = S.session;
  if (!kettleTut() || !sess || sess.game.over || S.tut.finished) return;
  const cur = store.loadBattle();
  if (cur && cur.kind !== 'tutorial') return;
  store.saveBattle(sess.snapshot({ kind: 'tutorial', tutorial: S.tut.save(), story: S.ui && S.ui.story ? S.ui.story.snapshot(S.ui.animT) : null }));
}

function runTutorial(session, restore, storyRestore, resumed) {
  if (S.tut) S.tut.destroy();
  S.tutSave = null;
  const brief = BRIEFINGS.kettle || { lines: [], objectives: [] };
  const tut = new TutorialUI({
    restore,
    statsHTML: (g) => statsTable(g),
    showScreen: (id) => show(id),
    onEnd: (kind, result) => endTutorial(kind, result),
  });
  S.tut = tut;
  startGame(session, {
    campaign: { kind: 'tutorial' },
    briefing: brief.lines, objectives: brief.objectives, storyRestore,
    comms: store.loadProfile().comms,
    onSave: () => saveTutorial(),
    onFrame: (ui, now) => tut.frame(ui, now),
    onEnd: () => {}, // the tutorial shows its own debrief (step 18) or restarts
  });
  const bar = $('resumeBar');
  bar.hidden = !resumed;
  $('resumeBtn').onclick = () => { bar.hidden = true; if (S.session) S.session.paused = false; };
}

/**
 * A tutorial table run for a chapter (Chapter 2's Proving): its own save (o.onSave) and end (o.onEnd(kind, result));
 * Kettle Yard's save key and paths are never touched. Returns { tut, ui }.
 */
function runTable({ session, table, restore = null, storyRestore = null, resumed = false, briefing = [], objectives = [], onSave, onEnd }) {
  if (S.tut) S.tut.destroy();
  const tut = new TutorialUI({ table, restore, statsHTML: (g) => statsTable(g), showScreen: (id) => show(id), onEnd: (kind, result) => onEnd(kind, result) });
  S.tut = tut;
  S.tutSave = onSave;
  startGame(session, {
    campaign: { kind: 'tutorial' }, briefing, objectives, storyRestore, comms: store.loadProfile().comms,
    onSave: () => onSave(), onFrame: (ui, now) => tut.frame(ui, now), onEnd: () => {},
  });
  const bar = $('resumeBar');
  bar.hidden = !resumed;
  $('resumeBtn').onclick = () => { bar.hidden = true; if (S.session) S.session.paused = false; };
  return { tut, ui: S.ui };
}
/** Close a chapter's tutorial table (after its onEnd). */
function closeTutorial() {
  if (S.ui) { S.ui.destroy(); S.ui = null; }
  if (S.tut) { S.tut.destroy(); S.tut = null; }
  S.tutSave = null;
  S.session = null;
  $('resumeBar').hidden = true;
}

function endTutorial(kind, result) {
  if (savedTutorial()) store.clearBattle();
  if (S.ui) { S.ui.destroy(); S.ui = null; }
  if (S.tut) { S.tut.destroy(); S.tut = null; }
  S.session = null;
  $('resumeBar').hidden = true;
  if (kind === 'restart') { startTutorial(); return; }
  const prof = store.loadProfile();
  prof.tutorialDone = true;
  prof.tutorialTips = result && result.tips ? result.tips : [];
  store.saveProfile(prof);
  // the campaign's own tutorial leads into turn 1 on the star map (rules.finishTutorial); a replay goes home
  if (campaign.tutorialEnded(kind)) return;
  goHome();
  toast(kind === 'won' ? 'Tutorial complete. Kettle Yard is yours.' : 'Tutorial skipped.');
}

// ------------------------------------------------------------------ skirmish setup
/**
 * The Tech control (Classic / Deep Tier, docs/ADVANCED.md 3.12) on the skirmish and lobby screens, shown to everyone
 * since milestone M3 as "Deep Tier (preview)"; the name drops "(preview)" once every M7 gate is met (the clash
 * performance gate is not yet, docs/BALANCE.md 18.1). Classic leaves setup.tech out (absent means Classic).
 */
export const TECH_NAME = { classic: 'Classic', deep: 'Deep Tier (preview)' };
/** the note beside a computer seat of level Easy in a Deep Tier game: Easy always plays Classic (7.2) */
const easyNote = (tech, kind, ai) => (tech === 'deep' && kind === 'ai' && ai === 'easy' ? '<span class="easynote" title="An Easy computer uses only the Classic units and research">Easy plays Classic</span>' : '');
const SK = { map: localStorage.getItem('rift.map') || 'duel', rows: null, tech: localStorage.getItem('rift.tech') === 'deep' ? 'deep' : 'classic' };
function defaultRows(map) {
  const n = MAP_INFO[map].players;
  const rows = [{ kind: 'you', faction: localStorage.getItem('rift.faction') || 'forge', team: 0, color: COLORS[0] }];
  rows.push({ kind: 'ai', ai: 'easy', faction: FACTION_IDS[1], team: 1, color: COLORS[1] });
  for (let i = 2; i < n; i++) rows.push({ kind: 'closed', ai: 'normal', faction: FACTION_IDS[i % 3], team: i, color: COLORS[i] });
  return rows;
}

function openSkirmish() {
  if (!MAP_INFO[SK.map]) SK.map = 'duel';
  if (!SK.rows || SK.rows.length !== MAP_INFO[SK.map].players) SK.rows = defaultRows(SK.map);
  renderMaps($('skMaps'), SK.map, (m) => { SK.map = m; SK.rows = defaultRows(m); openSkirmish(); });
  $('skTech').value = SK.tech;
  $('skTech').onchange = () => { SK.tech = $('skTech').value === 'deep' ? 'deep' : 'classic'; localStorage.setItem('rift.tech', SK.tech); openSkirmish(); };
  const tb = $('skPlayers');
  tb.innerHTML = '';
  SK.rows.forEach((r, i) => {
    const tr = document.createElement('div');
    tr.className = 'prow';
    let kindSel;
    if (r.kind === 'you') kindSel = youSpan(playerName(), ' (you)');
    else kindSel = whoSelect(r.kind === 'ai' ? `ai:${r.ai}` : r.kind, false);
    tr.className = `prow${r.kind === 'closed' ? ' closed' : ''}`;
    tr.innerHTML = `<span class="swatch" style="background:${r.kind === 'closed' ? '#333' : r.color}" ${r.kind === 'closed' ? '' : 'data-k="color" title="Change colour"'}></span>${kindSel}`
      + (r.kind !== 'closed' ? factionSelect(r.faction) + teamSelect(r.team, SK.rows.length) : '') + easyNote(SK.tech, r.kind, r.ai);
    // colours in use by the other open rows (closed rows hold none)
    const usedBy = () => new Set(SK.rows.filter((x) => x !== r && x.kind !== 'closed').map((x) => x.color));
    tr.querySelectorAll('select').forEach((s) => (s.onchange = () => {
      const k = s.dataset.k;
      if (k === 'kind') {
        const open = r.kind === 'closed';
        if (s.value.startsWith('ai:')) { r.kind = 'ai'; r.ai = s.value.slice(3); } else r.kind = s.value;
        if (open && r.kind !== 'closed') {
          const used = usedBy();
          if (used.has(r.color)) r.color = COLORS.find((c) => !used.has(c)) || r.color;
        }
      } else r[k] = k === 'team' ? Number(s.value) : s.value;
      if (k === 'faction' && r.kind === 'you') localStorage.setItem('rift.faction', s.value);
      openSkirmish();
    }));
    const sw = tr.querySelector('[data-k=color]');
    if (sw) sw.onclick = () => {
      const used = usedBy();
      let ix = COLORS.indexOf(r.color);
      for (let k = 0; k < COLORS.length; k++) { ix = (ix + 1) % COLORS.length; if (!used.has(COLORS[ix])) break; }
      r.color = COLORS[ix];
      openSkirmish();
    };
    tb.appendChild(tr);
    void i;
  });
  $('skStart').onclick = startSkirmish;
  show('skirmish');
}

/** a phone-width seat list (style.css puts each seat on one line there): the selects carry short texts ("Normal AI",
 *  "Lumen"), so the level and the faction still show in a third of the row */
const NARROW = typeof matchMedia === 'function' ? matchMedia('(max-width: 600px)') : null;
const narrowRows = () => !!NARROW && NARROW.matches;
// turning a phone (or resizing) across the width redraws an open seat list with the texts for its new width
if (NARROW && NARROW.addEventListener) NARROW.addEventListener('change', () => {
  if (!$('skirmish').hidden) openSkirmish();
  else if (!$('lobby').hidden && S.room) renderLobby();
});
/** a player's name in a seat row, its marks ("(you)", the host's star) apart, so on a phone an ellipsis cuts the name
 *  and never the marks (style.css); the text reads the same */
const youSpan = (name, marks) => `<span class="you"><span class="nm">${esc(name)}</span>${marks ? `<span class="mk">${marks}</span>` : ''}</span>`;
/** a computer seat a guest sees: its name ("Computer 3 (Normal)"), or on a phone its level as in the host's select */
function aiSpan(s) {
  const lvl = AI_LEVELS.find(([v]) => v === s.ai);
  return narrowRows() && lvl ? `<span class="dim" title="${esc(s.name)}">${lvl[1]} AI</span>` : `<span class="dim">${esc(s.name)}</span>`;
}
/** a faction a guest sees, short on a phone like the select's options */
const factionSpan = (f) => (FACTIONS[f] ? (narrowRows() ? `<span title="${FACTIONS[f].name}">${FACTIONS[f].name.split(' ')[0]}</span>` : `<span>${FACTIONS[f].name}</span>`) : '<span></span>');
function factionSelect(v) {
  const short = narrowRows();
  return `<select data-k="faction" title="Faction">${FACTION_IDS.map((f) => `<option value="${f}" ${v === f ? 'selected' : ''}>${short ? FACTIONS[f].name.split(' ')[0] : FACTIONS[f].name}</option>`).join('')}<option value="random" ${v === 'random' ? 'selected' : ''}>Random</option></select>`;
}
/** team choice for a game of `seats` seats: Teams 1-4, or one team per seat on bigger maps (4v4, 2v2v2v2, eight alone) */
function teamSelect(v, seats) {
  const n = Math.max(4, seats, v + 1);
  return `<select data-k="team" title="Team">${Array.from({ length: n }, (_, t) => `<option value="${t}" ${v === t ? 'selected' : ''}>Team ${t + 1}</option>`).join('')}</select>`;
}
/** who sits in a seat, in one dropdown (one row stays short on phones): [Open,] Computer by level, Closed */
function whoSelect(cur, withOpen) {
  const short = narrowRows();
  const opts = [...(withOpen ? [['open', 'Open']] : []), ...AI_LEVELS.map(([v, l]) => [`ai:${v}`, short ? `${l} AI` : `Computer (${l})`]), ['closed', 'Closed']];
  return `<select data-k="kind" title="Seat">${opts.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
}

function renderMaps(box, current, onPick, disabled) {
  // sixteen maps: the list scrolls on its own so the player rows below stay in view, and keeps its place on a re-render.
  // Shorter on maps with many seats, so the rows below still show.
  const top = box.scrollTop, fresh = !box.childElementCount;
  box.style.maxHeight = MAP_INFO[current] && MAP_INFO[current].players > 4 ? 'min(300px, 32vh)' : 'min(400px, 48vh)';
  box.style.overflowY = 'auto';
  box.innerHTML = '';
  for (const id of MAP_MENU) {
    const m = MAP_INFO[id];
    const b = document.createElement('button');
    b.className = `mapcard ${id === current ? 'on' : ''}`;
    b.disabled = !!disabled;
    b.innerHTML = `<canvas width="96" height="96"></canvas><b>${m.name}</b><small>${m.players} players · ${m.w}×${m.h}</small><span>${m.blurb}</span>`;
    drawMapThumb(b.querySelector('canvas'), id);
    b.onclick = () => onPick(id);
    box.appendChild(b);
  }
  const on = box.querySelector('.mapcard.on');
  if (fresh && on) box.scrollTop = Math.max(0, on.offsetTop - box.offsetTop - 8);
  else box.scrollTop = top;
}

import { getMap } from '../sim/maps.js';
import { gallerySession } from './gallery.js';
import { portraitURL } from './portraits.js'; // the debug hook: speaker portraits for the art check
import { _test as simTest } from '../sim/game.js';
function drawMapThumb(c, id) {
  const m = getMap(id);
  const th = m.theme || id;
  const g = c.getContext('2d');
  const k = c.width / m.w;
  const img = g.createImageData(m.w, m.h);
  for (let i = 0; i < m.w * m.h; i++) {
    const t = m.tiles[i];
    // rock: dark, except on the grey industrial ground, where the map's light stone reads only when drawn lighter
    const col = t === 1 ? (th === 'crossing' ? [140, 138, 130] : [70, 66, 60]) : t === 2 ? (th === 'duel' ? [220, 100, 30] : [40, 100, 140]) : th === 'duel' ? [110, 72, 54] : th === 'winds' ? [116, 108, 70] : [86, 88, 82];
    img.data.set([...col, 255], i * 4);
  }
  const tmp = document.createElement('canvas');
  tmp.width = m.w; tmp.height = m.h;
  tmp.getContext('2d').putImageData(img, 0, 0);
  g.imageSmoothingEnabled = false;
  g.drawImage(tmp, 0, 0, c.width, c.height);
  for (const b of m.bases) {
    g.fillStyle = '#f0a03a';
    for (const o of b.ore) g.fillRect(o.x * k, o.y * k, Math.max(1.5, k), Math.max(1.5, k));
  }
  m.starts.forEach((s, i) => {
    g.fillStyle = COLORS[i];
    g.beginPath(); g.arc(s.x * k, s.y * k, 4, 0, Math.PI * 2); g.fill();
  });
}

function pickFaction(f, rngSeed) {
  return f === 'random' ? FACTION_IDS[rngSeed % 3] : f;
}

function startSkirmish() {
  localStorage.setItem('rift.map', SK.map);
  const rows = SK.rows.filter((r) => r.kind !== 'closed');
  if (rows.length < 2) return toast('Add at least one computer opponent');
  if (new Set(rows.map((r) => r.team)).size < 2) return toast('Put at least one player on another team');
  const seed = (Math.random() * 2 ** 31) | 0;
  const setup = {
    seed, map: SK.map,
    players: rows.map((r, i) => ({
      name: r.kind === 'you' ? playerName() : aiName(SK.rows.indexOf(r), r.ai),
      faction: pickFaction(r.faction, (seed >>> (i * 3)) & 0xff), team: r.team, color: r.color, ai: r.kind === 'ai' ? r.ai : null,
    })),
    ...(SK.tech === 'deep' ? { tech: 'deep' } : {}), // absent: Classic
  };
  const seat = rows.findIndex((r) => r.kind === 'you');
  startGame(new LocalSession(setup, seat));
}

// ------------------------------------------------------------------ in game
/** extra: GameUI options for a campaign battle (see play.js), plus `campaign` ({ kind }) */
function startGame(session, extra = {}) {
  if (S.ui) S.ui.destroy();
  if (!extra.campaign && S.tut) { S.tut.destroy(); S.tut = null; S.tutSave = null; }
  S.cmpBattle = !!(extra.campaign && extra.campaign.kind === 'battle');
  S.session = session;
  show(null);
  $('menuBtn').onclick = () => openMenu();
  $('chatLog').innerHTML = '';
  $('chatWrap').hidden = !session.online;
  $('boxBtn').hidden = !input.touchUI;
  // online chat without a keyboard: the top bar's chat button (TOUCH.md 5.1; CSS shows it on the touch UI only)
  $('chatBtn').hidden = !session.online;
  $('chatBtn').onclick = () => openChat();
  $('resumeBar').hidden = true;
  netBanner();
  watchCount();
  resetPageZoom();
  S.ui = new GameUI(session, {
    onEnd: (game, sess) => endGame(game, sess),
    onMenu: () => openMenu(),
    chat: session.online ? () => openChat() : null,
    ...extra,
  });
}

/** A menu pinched bigger leaves the page zoomed: re-setting the viewport tag makes Safari reset it (TOUCH.md 6.2). */
function resetPageZoom() {
  const vv = window.visualViewport, m = document.querySelector('meta[name=viewport]');
  if (!vv || !m || vv.scale <= 1.01) return;
  const content = m.content;
  m.content = content.replace(/,\s*maximum-scale=[\d.]+/, '');
  requestAnimationFrame(() => { m.content = content; });
}

function openMenu() {
  const sess = S.session;
  if (!sess) return;
  const m = $('menu');
  m.hidden = false;
  const local = !sess.online;
  if (local) sess.paused = true;
  $('menuTitle').textContent = local ? 'Paused' : 'Menu';
  // the tech setting of this game (campaign battles and the tutorial are always Classic: not shown there)
  const mt = $('menuTech');
  mt.hidden = !!S.tut || S.cmpBattle;
  mt.textContent = `Tech: ${TECH_NAME[sess.game.tech] || TECH_NAME.classic}`;
  $('speedRow').hidden = !local || sess instanceof ReplaySession ? !(sess instanceof ReplaySession) && !local : false;
  for (const b of document.querySelectorAll('#speedRow button')) {
    b.classList.toggle('on', Number(b.dataset.speed) === sess.speed);
    b.onclick = () => { sess.speed = Number(b.dataset.speed); openMenu(); };
  }
  $('menuResume').onclick = () => { m.hidden = true; if (local) sess.paused = false; };
  // a campaign battle: Surrender is Withdraw and Quit is Save and exit (8.5); the tutorial cannot be lost (7)
  const ctl = cmpCtl(); // Chapter 2's controller while one of its battles runs
  const cmp = S.cmpBattle && ctl.inBattle();
  const cmpDone = S.cmpBattle && ctl.battleDecided(); // decided and saved: only the debrief is left
  const sur = $('menuSurrender');
  sur.hidden = sess.seat < 0 || sess.game.over || !!S.tut || cmpDone;
  sur.innerHTML = cmp ? `${esc(UI.withdraw)}<small>${esc(UI.withdrawHelp)}</small>` : 'Surrender';
  const surrender = () => {
    m.hidden = true;
    if (local) sess.paused = false;
    sess.send({ t: 'surrender' });
  };
  // Surrender asks first on the touch UI (TOUCH.md 3.4; a desktop click keeps today's one step)
  $('surConfirm').hidden = true;
  sur.onclick = () => {
    if (cmp) { m.hidden = true; ctl.withdraw(); return; }
    if (input.touchUI) { $('surConfirm').hidden = false; sur.hidden = true; return; }
    surrender();
  };
  $('surYes').onclick = () => { $('surConfirm').hidden = true; surrender(); };
  $('surNo').onclick = () => { $('surConfirm').hidden = true; sur.hidden = false; };
  const quit = $('menuQuit');
  quit.innerHTML = cmpDone ? esc(UI.continue) : savableTut() || cmp ? `${esc(UI.saveExit)}<small>${esc(UI.saveExitHelp)}</small>` : sess.online ? 'Leave game' : 'Quit to menu';
  quit.onclick = () => {
    m.hidden = true;
    if (cmp || cmpDone) { ctl.saveExit(); return; }
    if (S.tut) saveTutorial();
    quitGame();
  };
  const snd = $('menuSound');
  snd.textContent = isMuted() ? '🔇 Sound off' : '🔊 Sound on';
  snd.onclick = () => { setMuted(!isMuted()); if (!isMuted()) unlockAudio(); openMenu(); };
  // Range rings (All, Selection only, Off), sight rings and (Deep Tier) detection rings, saved in rift.rings.v1
  // (DESIGN.md 4, Range rings)
  const rp = S.ui ? S.ui.ringPrefs : null;
  $('ringRow').hidden = !rp;
  $('sightRow').hidden = !rp;
  $('detectRow').hidden = !rp || sess.game.tech !== 'deep' || sess.seat < 0;
  for (const b of document.querySelectorAll('#detectRow button')) {
    const on = !!rp && rp.detect === (b.dataset.detect === 'on');
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.onclick = () => { if (S.ui) S.ui.setRingPrefs({ detect: b.dataset.detect === 'on' }); openMenu(); };
  }
  for (const b of document.querySelectorAll('#ringRow button')) {
    const on = !!rp && rp.rings === b.dataset.rings;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.onclick = () => { if (S.ui) S.ui.setRingPrefs({ rings: b.dataset.rings }); openMenu(); };
  }
  for (const b of document.querySelectorAll('#sightRow button')) {
    const on = !!rp && rp.sight === (b.dataset.sight === 'on');
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.onclick = () => { if (S.ui) S.ui.setRingPrefs({ sight: b.dataset.sight === 'on' }); openMenu(); };
  }
  // Automation settings (docs/AUTOMATION.md 3.1): each seat's own, off by default; not in the tutorial or for watchers
  const ar = $('autoRow');
  const ui = S.ui;
  ar.hidden = !ui || ui.spectator || sess.seat < 0 || !!sess.game.noAuto || !!S.tut;
  if (!ar.hidden) {
    const forge = sess.game.players[sess.seat].faction === 'forge';
    for (const [id, k] of [['menuWork', 'work'], ['menuRepair', 'repair']]) {
      const b = $(id);
      const on = !!ui.autoPrefs[k];
      b.hidden = k === 'repair' && !forge; // Engineers are Forge workers
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      b.onclick = () => { ui.setAutoPref(k, !on); openMenu(); };
    }
  }
  // Controls (touch UI, TOUCH.md 3.5, 6.6, 6.7): Confirm orders, the battery saver, and full screen where the browser
  // has it (not iPhone)
  const cfm = $('menuConfirm');
  const cOn = !!(S.ui && S.ui.confirmOrders);
  cfm.classList.toggle('on', cOn);
  cfm.setAttribute('aria-pressed', String(cOn));
  cfm.onclick = () => { if (S.ui) S.ui.setConfirmOrders(!S.ui.confirmOrders); openMenu(); };
  const bat = $('menuBattery');
  const on = !!(S.ui && S.ui.battery);
  bat.classList.toggle('on', on);
  bat.setAttribute('aria-pressed', String(on));
  bat.onclick = () => { if (S.ui) S.ui.setBattery(!S.ui.battery); openMenu(); };
  const full = $('menuFull');
  const canFull = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
  full.hidden = !canFull;
  full.textContent = isFull ? 'Exit full screen' : 'Full screen';
  full.onclick = () => { toggleFullscreen(); setTimeout(openMenu, 300); };
}

/** The root element, not the canvas, so the DOM HUD stays visible (TOUCH.md 6.7). Called from the tap handler. */
function toggleFullscreen() {
  const d = document, r = d.documentElement;
  try {
    const p = d.fullscreenElement || d.webkitFullscreenElement ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : (r.requestFullscreen || r.webkitRequestFullscreen).call(r);
    if (p && p.catch) p.catch(() => {});
  } catch { /* not allowed here */ }
}

/** Close the game view without going anywhere (the campaign controller decides what comes next). */
function leaveGame() {
  if (S.ui) { S.ui.destroy(); S.ui = null; }
  $('menu').hidden = true;
  $('resumeBar').hidden = true;
  S.session = null;
  S.cmpBattle = false;
}

function quitGame() {
  S.cmpBattle = false;
  if (S.ui) { S.ui.destroy(); S.ui = null; }
  if (S.tut) { S.tut.destroy(); S.tut = null; }
  S.tutSave = null;
  $('resumeBar').hidden = true;
  const online = S.session && S.session.online;
  S.session = null;
  if (online) { sendLeave(); S.room = null; S.netDown = false; S.restarting = false; netBanner(); openOnline(); }
  else goHome();
}

/** The results table (the result screen; the campaign debrief shows it behind "Battle statistics"). */
function statsTable(game, showTech = false) {
  const mins = Math.floor(game.tick / 20 / 60), secs = Math.floor(game.tick / 20) % 60;
  let html = `<p class="dim">Game time ${mins}:${String(secs).padStart(2, '0')}${showTech ? ` · Tech: ${TECH_NAME[game.tech] || TECH_NAME.classic}` : ''}</p><div class="statsWrap"><table class="stats"><tr><th>Player</th><th>Faction</th><th>Units built</th><th>Units lost</th><th>Kills</th><th>Structures</th><th>Ore</th><th>Flux</th></tr>`;
  for (const p of game.players) {
    const s = p.stats;
    html += `<tr><td><span class="swatch" style="background:${p.color}"></span>${esc(p.name)}${p.team === game.winner ? ' 🏆' : ''}</td><td>${FACTIONS[p.faction].name}</td><td>${s.unitsBuilt}</td><td>${s.unitsLost}</td><td>${s.kills}</td><td>${s.structuresBuilt}</td><td>${s.ore}</td><td>${s.flux}</td></tr>`;
  }
  html += '</table></div>';
  // the Autonomy line (docs/AUTOMATION.md 7.3): who used Base Autonomy, Patrol or Guard, and how much
  for (const p of game.players) { const a = autoSummary(p); if (a) html += `<p class="dim autoLine">${esc(p.name)} · ${esc(a)}</p>`; }
  return html;
}

function endGame(game, sess) {
  const seat = sess.seat;
  const me = seat >= 0 ? game.players[seat] : null;
  const won = me && game.winner === me.team;
  sfx(me ? (won ? 'victory' : 'defeat') : 'built');
  $('resVerdict').textContent = !me ? 'GAME OVER' : won ? 'VICTORY' : 'DEFEAT';
  $('resVerdict').className = `verdict ${!me ? '' : won ? 'win' : 'lose'}`;
  const winners = game.players.filter((p) => p.team === game.winner).map((p) => p.name);
  $('resTitle').textContent = game.winner < 0 ? 'Draw' : `${winners.join(' & ')} ${winners.length > 1 ? 'win' : 'wins'}`;
  $('resStats').innerHTML = statsTable(game, !S.cmpBattle && !S.tut);
  if (sess.online) { clearClaim(); netBanner(); }
  if (sess instanceof LocalSession && !(sess instanceof ReplaySession)) {
    S.lastReplay = sess.replay();
    try { localStorage.setItem('rift.replay', JSON.stringify(S.lastReplay)); } catch { /* too big */ }
  }
  $('resReplay').hidden = !S.lastReplay || sess.online;
  $('resReplay').onclick = () => watchReplay(S.lastReplay);
  $('resHome').onclick = () => {
    if (S.ui) { S.ui.destroy(); S.ui = null; }
    if (sess.online) { S.room = null; openOnline(); } else goHome();
  };
  show('result');
}

function watchReplay(rep) {
  if (!rep) return;
  startGame(new ReplaySession(rep));
  toast('Replay: Esc for speed controls');
}

// ------------------------------------------------------------------ online
const wsURL = () => {
  const u = new URL('ws', location.href);
  u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.href;
};

function ensureNet() {
  if (S.net) return;
  S.net = new Net(wsURL(), onNetMsg, (st) => {
    $('netState').textContent = st === 'open' ? 'Connected' : 'Connecting…';
    $('netState').className = st === 'open' ? 'ok' : 'wait';
    if (st === 'open') hello();
    // in a running online game the seat is held while we reconnect (DESIGN.md 3, "Lifetimes")
    else if (inOnlineGame()) S.netDown = true;
    netBanner();
  });
}

/** hello with our token and the simulation version of this page (a game refuses a page with another one) */
const hello = () => S.net.send({ t: 'hello', name: playerName(), token: S.token || undefined, sim: SIM_VERSION });

const inOnlineGame = () => !!(S.session && S.session.online && !S.session.game.over);

/**
 * The banner over the map of an online game while its connection is down, while the server restarts (an update), and
 * while a game restored after a restart waits for its players (hidden otherwise).
 */
function netBanner() {
  const b = $('netBanner');
  if (!b) return;
  const paused = !S.netDown && S.room && S.room.paused;
  const on = (S.netDown || paused) && inOnlineGame();
  b.hidden = !on;
  if (!on) return;
  if (paused) b.textContent = 'The server restarted. The game goes on when every player is back (at most a minute).';
  else if (S.restarting) b.textContent = 'Server restarting for an update. Reconnecting…';
  else {
    b.textContent = S.session.seat >= 0
      ? 'Connection lost. Reconnecting… Your seat is held; after 60 s a computer player covers it until you are back.'
      : 'Connection lost. Reconnecting…';
  }
}

/** The top bar's watcher count in an online game (players and watchers see it). */
function watchCount() {
  const el = $('watchCount');
  if (!el) return;
  const n = S.session && S.session.online && S.room && S.room.spectators ? S.room.spectators.length : 0;
  el.hidden = !n;
  el.textContent = `👁 ${n}`;
  el.title = n === 1 ? '1 person is watching this game' : `${n} people are watching this game`;
}

/**
 * The claim token of a running online game: kept in localStorage under rift.claim.<ROOM> so a new tab or a restarted
 * browser can take the seat back (sessionStorage alone dies with the tab). One game at a time.
 */
const CLAIM = 'rift.claim.';
function storeClaim(seat) {
  if (seat < 0 || !S.room || !S.token) return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CLAIM) && k !== CLAIM + S.room.id) localStorage.removeItem(k);
    }
    localStorage.setItem(CLAIM + S.room.id, S.token);
  } catch { /* storage full or off */ }
}
function clearClaim(roomId = S.room && S.room.id) {
  if (!roomId) return;
  try { localStorage.removeItem(CLAIM + roomId); } catch { /* off */ }
}

/**
 * Leave the room for good. While the socket is down the leave waits in the queue behind the reconnect hello, and the
 * server answers that hello with our room and history before it reads the leave: S.leaving tells onNetMsg to ignore them.
 */
function sendLeave() {
  if (!S.net) return;
  clearClaim();
  S.rejoin = null;
  S.leaving = S.net.ws && S.net.ws.readyState === 1 ? null : (S.room && S.room.id) || null;
  S.net.send({ t: 'leave' });
}

function leaveOnline() {
  if (S.net && S.room) sendLeave();
  S.room = null;
}

/** Back in our seat after a reconnect (same tab) or with the claim token (new tab). */
function backInControl(seat) {
  if (seat >= 0 && S.ui) S.ui.hud.message('You are back in control.', 'info', 4000);
}

function openOnline() {
  ensureNet();
  $('nameInput').value = playerName();
  $('nameInput').onchange = () => {
    localStorage.setItem('rift.name', $('nameInput').value.trim().slice(0, 24));
    hello();
  };
  const sel = $('createMap');
  sel.innerHTML = MAP_MENU.map((id) => `<option value="${id}">${MAP_INFO[id].name} (${MAP_INFO[id].players} players)</option>`).join('');
  sel.value = localStorage.getItem('rift.onlineMap') || 'crossing';
  $('btnCreate').onclick = () => {
    localStorage.setItem('rift.onlineMap', sel.value);
    S.net.send({ t: 'create', map: sel.value, public: $('createPublic').checked });
  };
  $('btnJoinCode').onclick = () => {
    const code = $('joinCode').value.trim().toUpperCase();
    if (code) S.net.send({ t: 'join', room: code });
  };
  $('btnRefresh').onclick = () => S.net.send({ t: 'list' });
  S.net.send({ t: 'list' });
  clearInterval(S.listTimer);
  S.listTimer = setInterval(() => { if (!$('online').hidden) S.net.send({ t: 'list' }); else clearInterval(S.listTimer); }, 4000);
  show('online');
}

function onNetMsg(m) {
  switch (m.t) {
    case 'welcome': {
      // the reconnect hello of a room we left while offline: skip its room and history (the queued leave follows)
      S.skipRoom = S.leaving && m.room === S.leaving ? m.room : null;
      S.leaving = null;
      if (!inOnlineGame()) S.restarting = false;
      const claimTried = S.claimed && S.token && m.token !== S.token;
      if (claimTried) { clearClaim(S.pendingJoin); S.claimed = false; }
      S.token = m.token;
      sessionStorage.setItem('rift.token', m.token);
      if (S.pendingJoin && S.pendingJoin !== m.room) S.net.send({ t: 'join', room: S.pendingJoin });
      S.pendingJoin = null;
      if (!m.room && S.room && S.room.state === 'lobby' && !$('lobby').hidden) {
        // a lobby seat is not held over a reconnect (or a server restart): join the same lobby again; a 'no-room'
        // error takes us back to the list
        S.net.send({ t: 'join', room: S.room.id });
      } else if (S.netDown && inOnlineGame() && !m.room && S.session.seat < 0 && S.room) {
        // a watcher's place is not held: watch the same game again (onNetMsg 'error' handles a refusal)
        S.rejoin = S.room.id;
        S.net.send({ t: 'join', room: S.room.id });
      } else if (S.netDown && inOnlineGame() && !m.room) {
        // back online, but the game is gone (ended or closed while we were away)
        S.netDown = false;
        S.restarting = false;
        clearClaim();
        toast('The game ended while you were away');
        quitGame();
      }
      break;
    }
    case 'rooms': renderRoomList(m.rooms); break;
    case 'room': {
      if (S.skipRoom && m.room.id === S.skipRoom) break;
      const wasPaused = S.room && S.room.id === m.room.id && S.room.paused;
      S.room = m.room;
      history.replaceState(null, '', `#room=${m.room.id}`);
      if (m.room.state === 'lobby' && !(S.session && S.session.online)) renderLobby();
      watchCount();
      netBanner();
      if (wasPaused && !m.room.paused && inOnlineGame() && S.ui) {
        // the clock runs again: everyone is back, or the grace period passed and a computer covers who is still away
        const away = m.room.seats.some((s) => (s.kind === 'human' && !s.connected) || s.claimed);
        S.ui.hud.message(away ? 'The game goes on. A computer covers players who are still away.' : 'Everyone is back. The game goes on.', 'info', 3600);
      }
      break;
    }
    case 'start':
      $('chatLog').innerHTML = '';
      startGame(new NetSession(S.net, m));
      storeClaim(m.seat);
      break;
    case 'history': {
      if (S.skipRoom) { S.skipRoom = null; break; }
      S.rejoin = null;
      if (m.seat >= 0 && S.room && S.room.state === 'running') storeClaim(m.seat);
      if (S.session && S.session.online && S.session.setup.seed === m.setup.seed) {
        S.session.loadHistory(m);
        if (S.netDown) {
          S.netDown = false;
          S.restarting = false;
          netBanner();
          if (!(S.room && S.room.paused)) backInControl(m.seat);
        }
        break;
      }
      S.netDown = false;
      S.restarting = false;
      const sess = new NetSession(S.net, { setup: m.setup, seat: m.seat, turnMs: m.turnMs, ticksPerTurn: m.ticksPerTurn });
      sess.loadHistory(m);
      show('loading');
      $('loadText').textContent = 'Catching up with the game…';
      // our seat of a running game, from a reload, a new tab or a restarted browser (claim token)
      const reclaimed = m.seat >= 0 && S.room && S.room.state === 'running';
      S.claimed = false;
      sess.fastForward((f) => ($('loadBar').style.width = `${Math.round(f * 100)}%`)).then(() => {
        if (S.session !== sess) return; // left (or another game came) while catching up
        startGame(sess);
        if (reclaimed && !sess.game.over && !(S.room && S.room.paused)) backInControl(sess.seat);
      });
      S.session = sess;
      break;
    }
    case 'turn': if (S.session && S.session.online) S.session.onTurn(m); break;
    case 'chat': addChat(m.name, m.text, m.seat); break;
    case 'note': onNote(m); break;
    case 'desync': toast('Warning: the game went out of sync between players'); break;
    case 'closed':
      clearClaim(m.room);
      toast('The room was closed');
      if (!(S.session && S.session.online)) { S.room = null; openOnline(); }
      break;
    case 'error':
      if (m.code === 'version') {
        // this page runs another simulation than the game (reloaded after an update): it cannot replay it
        toast(m.msg, 9000);
        if (m.room) {
          clearClaim(m.room);
          if (S.pendingJoin === m.room) S.pendingJoin = null;
        }
        if (S.rejoin && m.of === 'join') { S.rejoin = null; if (inOnlineGame()) quitGame(); }
        break;
      }
      if (S.rejoin && m.of === 'join') {
        // a watcher could not watch again after a reconnect: the game is gone or full now
        S.rejoin = null;
        toast(m.code === 'no-room' ? 'The game ended while you were away' : m.msg || m.code);
        if (inOnlineGame()) quitGame();
        break;
      }
      if (m.code !== 'rate') toast(m.msg || m.code);
      if (m.code === 'no-room' && !$('lobby').hidden) openOnline();
      break;
    default:
  }
}

/** Public games: lobbies to join (or watch when their seats are taken) and running games to watch. */
function renderRoomList(rooms) {
  const box = $('roomList');
  if (!rooms.length) { box.innerHTML = '<p class="dim">No public games right now. Create one and share the link.</p>'; return; }
  const sorted = rooms.slice().sort((a, b) => (a.state === 'lobby' ? 0 : 1) - (b.state === 'lobby' ? 0 : 1));
  box.innerHTML = sorted.map((r) => {
    const full = r.people >= r.limit;
    const eye = r.watchers ? ` · 👁 ${r.watchers}` : '';
    let info, btn;
    if (r.state === 'running') {
      info = `In game ${r.minutes} min · ${r.humans} human${r.humans === 1 ? '' : 's'}${eye}`;
      btn = `<button data-room="${r.id}" data-act="watch" ${full ? 'disabled title="Full"' : ''}>Watch</button>`;
    } else {
      info = `${r.humans} human · ${r.open} open${eye}`;
      btn = r.open && !full ? `<button data-room="${r.id}" data-act="join">Join</button>`
        : `<button data-room="${r.id}" data-act="watch" ${full ? 'disabled title="Full"' : ''}>Watch</button>`;
    }
    const tag = (r.tech === 'deep' ? '<span class="tag" title="Played with the Deep Tier setting">Deep Tier</span>' : '')
      // the Autonomy setting when it is not the usual Basic (AUTOMATION.md 7.3), so nobody is surprised
      + (r.auto === 'off' ? '<span class="tag" title="Base Autonomy is off in this game">No Autonomy</span>'
        : r.auto === 'limited' || r.auto === 'full' ? `<span class="tag" title="Base Autonomy allowed up to ${r.auto === 'full' ? 'Full' : 'Defend'}">Autonomy: ${r.auto === 'full' ? 'Full' : 'Limited'}</span>` : '');
    return `<div class="roomrow"><b>${esc(r.name)}${tag}</b><span>${MAP_INFO[r.map] ? MAP_INFO[r.map].name : esc(r.map)}</span><span>${info}</span>${btn}</div>`;
  }).join('');
  for (const b of box.querySelectorAll('button')) b.onclick = () => S.net.send({ t: 'join', room: b.dataset.room });
}

function renderLobby() {
  const r = S.room;
  const mySeat = r.seats.findIndex((s) => s.you);
  const isHost = mySeat >= 0 && mySeat === r.host;
  $('lobbyTitle').textContent = r.name;
  const link = `${location.origin}${location.pathname}#room=${r.id}`;
  $('lobbyLink').value = link;
  $('lobbyCode').textContent = r.id;
  $('btnCopy').onclick = () => { navigator.clipboard?.writeText(link).then(() => toast('Link copied')); };
  const pub = $('lobbyPublic');
  pub.checked = !!r.public;
  pub.disabled = !isHost;
  pub.onchange = () => S.net.send({ t: 'public', public: pub.checked });
  renderMaps($('lobbyMaps'), r.map, (m) => isHost && S.net.send({ t: 'map', map: m }), !isHost);
  // the tech setting: the host's choice, shown to everyone
  const tech = $('lobbyTech');
  tech.value = r.tech === 'deep' ? 'deep' : 'classic';
  tech.disabled = !isHost;
  tech.onchange = () => S.net.send({ t: 'tech', tech: tech.value });
  // Base Autonomy (docs/AUTOMATION.md 7.3): Off / Basic / Limited / Full, Basic by default with another human
  const auto = $('lobbyAuto');
  auto.value = ['off', 'basic', 'limited', 'full'].includes(r.auto) ? r.auto : 'basic';
  auto.disabled = !isHost;
  auto.onchange = () => S.net.send({ t: 'autonomy', auto: auto.value });
  const box = $('lobbySeats');
  box.innerHTML = '';
  r.seats.forEach((s, i) => {
    const row = document.createElement('div');
    row.className = 'prow';
    const mine = i === mySeat;
    const editable = mine || (isHost && s.kind === 'ai');
    let who;
    if (s.kind === 'human') who = youSpan(s.name, `${mine ? ' (you)' : ''}${i === r.host ? ' ★' : ''}${s.connected === false ? ' (away)' : ''}`);
    else if (isHost) who = whoSelect(s.kind === 'ai' ? `ai:${s.ai}` : s.kind, true);
    else if (s.kind === 'ai') who = aiSpan(s);
    else who = `<span class="dim">${s.kind === 'open' ? 'Open' : 'Closed'}</span>`;
    const filled = s.kind === 'human' || s.kind === 'ai';
    if (!filled) row.className = 'prow closed';
    row.innerHTML = `<span class="swatch" style="background:${filled ? s.color : '#333'}" ${editable ? 'data-k="color" title="Change colour"' : ''}></span>${who}`
      + (filled ? (editable ? factionSelect(s.faction).replace('<option value="random" >Random</option>', '').replace(/<option value="random"[^>]*>Random<\/option>/, '') + teamSelect(s.team, r.seats.length) : `${factionSpan(s.faction)}<span>Team ${s.team + 1}</span>`) : '')
      + easyNote(r.tech, s.kind, s.ai);
    row.querySelectorAll('select').forEach((el) => (el.onchange = () => {
      const k = el.dataset.k;
      const msg = { t: 'seat', seat: i };
      if (k === 'kind' && el.value.startsWith('ai:')) Object.assign(msg, { kind: 'ai', ai: el.value.slice(3) });
      else msg[k] = k === 'team' ? Number(el.value) : el.value;
      S.net.send(msg);
    }));
    const sw = row.querySelector('[data-k=color]');
    if (sw) sw.onclick = () => {
      const used = new Set(r.seats.filter((x, j) => j !== i && (x.kind === 'human' || x.kind === 'ai')).map((x) => x.color));
      let ix = COLORS.indexOf(s.color);
      for (let k = 0; k < COLORS.length; k++) { ix = (ix + 1) % COLORS.length; if (!used.has(COLORS[ix])) break; }
      S.net.send({ t: 'seat', seat: i, color: COLORS[ix] });
    };
    box.appendChild(row);
  });
  const people = r.seats.filter((s) => s.kind === 'human').length + (r.spectators ? r.spectators.length : 0);
  $('lobbySpect').textContent = (r.spectators && r.spectators.length ? `Watching: ${r.spectators.join(', ')} · ` : '') + `${people} of ${r.limit || '?'} people`;
  $('btnStart').hidden = !isHost;
  $('lobbyWait').hidden = isHost;
  $('btnStart').onclick = () => S.net.send({ t: 'start' });
  $('btnLeave').onclick = () => { S.net.send({ t: 'leave' }); S.room = null; history.replaceState(null, '', location.pathname); openOnline(); };
  $('lobbyChatForm').onsubmit = (ev) => {
    ev.preventDefault();
    const v = $('lobbyChatInput').value.trim();
    if (v) S.net.send({ t: 'chat', text: v });
    $('lobbyChatInput').value = '';
  };
  show('lobby');
}

/** A chat line. seat -1 = a watcher (in a running game only watchers see those); note: a system line. */
function addChat(name, text, seat, note = false) {
  const watcher = seat === -1 && S.room && S.room.state !== 'lobby';
  const line = note ? `<div class="chatnote">${esc(text)}</div>` : `<div><b>${esc(name)}${watcher ? ' (watching)' : ''}:</b> ${esc(text)}</div>`;
  for (const id of ['chatLog', 'lobbyChat']) {
    const box = $(id);
    box.insertAdjacentHTML('beforeend', line);
    while (box.children.length > 30) box.firstChild.remove();
    box.scrollTop = box.scrollHeight;
  }
  if (S.session && S.session.online) sfx('select');
}

/**
 * {t:'note', k, name, seat}: another player lost the connection or is back (our own notes are ours to show).
 * {t:'note', k:'restart'}: the server is restarting (an update); the socket closes next and the client reconnects.
 */
function onNote(m) {
  if (m.k === 'restart') {
    S.restarting = true;
    if (inOnlineGame()) S.netDown = true;
    else if (S.net) toast('Server restarting for an update. Reconnecting…', 5000);
    netBanner();
    return;
  }
  if (S.session && S.session.online && m.seat === S.session.seat && S.session.seat >= 0) return;
  const text = m.k === 'drop' ? `${m.name} lost connection` : m.k === 'back' ? `${m.name} is back` : '';
  if (!text) return;
  addChat('', text, undefined, true);
  if (S.ui && S.session && S.session.online) S.ui.hud.message(text, m.k === 'drop' ? 'warn' : 'info', 3600);
}

function openChat() {
  const f = $('chatForm');
  f.hidden = false;
  const inp = $('chatInput');
  inp.value = '';
  inp.focus();
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const v = inp.value.trim();
    if (v) S.net.send({ t: 'chat', text: v });
    f.hidden = true;
    inp.blur();
  };
  inp.onkeydown = (ev) => { if (ev.key === 'Escape') { f.hidden = true; inp.blur(); } };
}

// ------------------------------------------------------------------ boot
initInputMode(window); // html.touchui / html.kbd / data-input (docs/TOUCH.md 1.3)
input.on(() => { $('boxBtn').hidden = !input.touchUI; });
initHome();
const m = location.hash.match(/room=([A-Za-z0-9]+)/);
if (m) {
  S.pendingJoin = m[1].toUpperCase();
  // a new tab or a restarted browser: the claim token of that room's game takes our seat back (DESIGN.md 3)
  if (!S.token) {
    let c = null;
    try { c = localStorage.getItem(CLAIM + S.pendingJoin); } catch { /* off */ }
    if (c) { S.token = c; S.claimed = true; }
  }
  openOnline();
} else goHome();
window.addEventListener('beforeunload', (e) => {
  // a tutorial battle is saved on pagehide and resumes, so it needs no warning
  if (S.session && !S.session.game.over && S.session.seat >= 0 && !S.tut && !S.cmpBattle) { e.preventDefault(); e.returnValue = ''; }
});
// debug hook for automated browser tests
if (location.hash.includes('debug')) {
  const gallery = (scene) => {
    const { session, view } = gallerySession(scene);
    startGame(session);
    S.ui.cam.zoom = view.zoom;
    S.ui.centerOn(view.x, view.y);
    if (view.sel) S.ui.sel = view.sel.slice();
    if (view.reveal) S.ui.revealDiscs(view.reveal);
  };
  // simTest: the sim's test helpers (spawnBuilding, kill), for e2e set-ups the commands cannot make (an enemy tower)
  // Chapter 2 under #debug (CHAPTER2.md C4; the release switch is src/client/release.js): open its card, start the
  // Proving with a canon history (no campaign save), or show the star map of a fixture turn
  const chapter2Debug = () => { openChapter2ForDebug(); openCampaign('home'); };
  const proving = async (canon = 'watch') => { (await chapter2()).debugProving(canon); };
  const chapter2Fixture = async (turn = 8) => { openChapter2ForDebug(); const h = (await chapter2()).debugHooks(); if (turn === 'detach' || turn === 'detach-walk') h.detachFixture(turn === 'detach-walk'); else h.fixtureTurn(turn); };
  window.__rift = { S, TYPES, startSkirmish, openSkirmish, SK, gallery, startTutorial, resumeTutorial, store, openCampaign, simTest, portraitURL, proving, chapter2: chapter2Debug, chapter2Fixture };
  window.__riftCampaign = campaign.debugHooks();
}
