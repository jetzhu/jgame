// The tutorial "Kettle Yard" (docs/CAMPAIGN.md 6.2, 7). Pure: no DOM, no clock of its own, no Math.random.
//
//   tutorialSetup(name)        the game setup of 7.1 (map 'kettle', a dormant nest, scenario.client.kind 'tutorial')
//   STEPS                      the step table of 7.4: title, text, control lines, test, highlights, on-enter actions
//   createTutorial({ restore }) the controller: update(ctx) about four times a second, cont(), skipStep(), skipAll(),
//                              view(ctx), save(), result()
//   createTutorial(table, { restore })   the same controller over another step table (KETTLE is the default; Chapter
//                              2's Proving passes ch2/proving.js PROVING); createTutorial(STEPS, TEXT) also works and
//                              takes the rest (home, win step, failsafes) from KETTLE
//
// A table: { id, steps, text, home, nest, winStep, debriefStep, debrief, title, objectives, lost(h), failsafes(h, S,
// act, go, table), touchNow(i, ctx), noNudge: [steps], spot(game, type), avoid: [DOM ids the panel never covers] }. The controller only knows the steps' fields (below), the
// win step (a step the player reaches by playing; winning earlier skips straight to the debrief) and the debrief step.
//
// Step tests are pure functions of a context object (7.3), so a headless bot can drive the whole tutorial:
//   ctx = { game, sel: [entity], cam: [tx, ty] (centre of the view), view: { x0, y0, x1, y1 } (tiles on screen),
//           groups: { [n]: [id] }, used: { pan, minimap, group1recall }, ui: { sub, mode }, touch }
// Time is game time (ticks): steps 0 and 18 pause the simulation, every other step runs live. Everything the
// controller does to the game goes out as system commands (update(...).cmds -> session.system()), so a resumed
// battle replays it exactly. Lines for the radio come back as update(...).say: [{ line: [speaker, text], pri }].
import { TYPES, COLORS } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { findPlacement } from '../sim/game.js';
import * as story from './story.js';

export const HOME = [10, 10]; // the Command Yard's centre tile
export const NEST = [54, 54]; // the Hive Heart's centre tile
export const DEFEND_AT = [26, 26]; // between the bridge (32, 32) and the yard
export const WAVE_AT = [38, 38]; // the nest's side of the bridge
export const SEC = 20; // ticks per second
export const ALREADY_TICKS = 30; // 1.5 s: a step already done when entered completes after this
export const SKIP_AFTER = 20 * SEC; // "Skip step" appears after 20 s
export const WIN_STEP = 17;
export const DEBRIEF_STEP = 18;

// The step text of 7.4 (title, Varga's instruction, mouse-and-keyboard and touch control lines, extra lines). Touch
// variants (docs/TOUCH.md 7.3): textTouch, doneTouch, extraTouch, and `now` (the collapsed panel's micro-actions,
// chosen by touchNow()); they are used when ctx.touch (the last input was a finger or a pen).
// story.js may carry the same table as TUTORIAL.steps (10.4: text as data); when it does, that one is used.
const LOCAL_TEXT = {
  steps: [
    { title: 'Welcome', text: "Commander, welcome to Kettle Yard. What's left of it. Hale wants flux flowing by the end of the week, and Penn says there's a nest across the canal. Let's get the lights on.", mouse: 'Continue', touch: 'Continue' },
    { title: 'Look around', text: 'Move the view away from the Command Yard.', mouse: 'Arrow keys, push the pointer against a screen edge, or drag with the middle button.', touch: 'Drag with one finger.' },
    { title: 'The minimap', text: 'The minimap shows the whole yard. Click it to jump there. Then jump back to the Command Yard.', textTouch: 'The minimap shows the whole yard. Tap it to jump there. Then jump back to the Command Yard.', mouse: 'Click the minimap.', touch: 'Tap the minimap.' },
    { title: 'Select', text: 'Select an Engineer.', mouse: 'Left-click it.', touch: 'Tap it.' },
    { title: 'Select several', text: 'Select all four Engineers.', mouse: 'Drag a box around them.', touch: 'Tap Select, then drag a box around them.', extraTouch: 'Or hold the ground until the ring fills, then drag.', now: { toggle: 'Tap Select on the rail', drag: 'Drag a box around them' } },
    { title: 'Mine ore', text: 'Ore pays for everything. Send the Engineers to an ore node. They carry it back to the Command Yard.', mouse: 'Right-click an ore node.', touch: 'Tap an ore node.' },
    { title: 'More Engineers', text: 'More Engineers, more ore. Select the Command Yard and train two.', mouse: 'Click the Yard, press E twice.', touch: 'Tap the Yard, tap the Engineer button twice.', done: 'With the Yard selected, right-click an ore node. New Engineers will go straight to work.', doneTouch: 'With the Yard selected, tap an ore node. New Engineers will go straight to work.', now: { select: 'Tap the Yard', train: 'Tap the Engineer button' } },
    { title: 'Supply', text: 'Every unit uses supply (top bar: used / limit). A Habitat adds 10. Build one.', mouse: 'Select an Engineer, press B, then S, and click the marked spot.', touch: 'Tap an Engineer, tap Build, tap Habitat, then tap ✓.', now: { select: 'Tap an Engineer', build: 'Tap Build', pick: 'Tap Habitat', place: 'Tap the marked spot', confirm: 'Tap ✓' } },
    { title: 'A flux pump', text: 'That steaming crack is a flux vent. A Flux Pump on a vent turns it into flux, which pays for advanced units and research. Build one on the glowing vent.', mouse: 'Engineer, B, F, click the vent.', touch: 'Engineer, Build, Flux Pump, then tap ✓. It snaps to the vent.', now: { select: 'Tap an Engineer', build: 'Tap Build', pick: 'Tap Flux Pump', place: 'Tap the vent', confirm: 'Tap ✓' } },
    { title: 'Barracks', text: 'Soldiers come from a Barracks. It needs a finished Habitat.', mouse: 'Engineer, B, then B, click the marked spot.', touch: 'Engineer, Build, Barracks, then tap ✓.', now: { select: 'Tap an Engineer', build: 'Tap Build', pick: 'Tap Barracks', place: 'Tap the marked spot', confirm: 'Tap ✓', help: 'Tap the Habitat' }, wait: 'The Habitat is almost done.', stalled: 'Nobody is building your Habitat. Select an Engineer and right-click the Habitat to finish it.', stalledTouch: 'Nobody is building your Habitat. Tap an Engineer, then tap the Habitat to finish it.' },
    { title: 'Pump crew', text: 'A pump needs a crew. Send three Engineers into it.', mouse: 'Select three Engineers, right-click the pump.', touch: 'Select three, tap the pump.', now: { select: 'Box three Engineers', order: 'Tap the pump' } },
    { title: 'Riflemen', text: 'Train four Riflemen. They can shoot ground and air.', mouse: 'Select the Barracks, press R four times.', touch: 'Tap the Barracks, tap the Rifleman button four times.', done: 'Right-click the ground with the Barracks selected to set where new soldiers gather.', doneTouch: 'Tap the ground with the Barracks selected to set where new soldiers gather.', now: { select: 'Tap the Barracks', train: 'Tap the Rifleman button', worker: 'Tap an Engineer', help: 'Tap the Barracks' }, stalled: 'Nobody is building your Barracks. Select an Engineer and right-click the Barracks to finish it.', stalledTouch: 'Nobody is building your Barracks. Tap an Engineer, then tap the Barracks to finish it.' },
    { title: 'Select a whole squad', text: 'Select every Rifleman at once.', mouse: 'Double-click a Rifleman.', touch: 'Double-tap a Rifleman.', extraTouch: 'Or hold the ground and drag a box.', wait: 'Waiting for two Riflemen.' },
    { title: 'Save the squad', text: 'Save them as group 1, so one key brings them back.', textTouch: 'Save them as group 1, so one tap brings them back.', mouse: 'Press Shift+1, click empty ground, then press 1.', touch: 'Tap group chip 1, tap Clear, then tap chip 1 again.', now: { save: 'Tap chip 1', clear: 'Tap Clear', recall: 'Tap chip 1 again' } },
    { title: 'Defend', say: ['penn', 'Movement at the bridge! Small swarm, heading for the yard.'], text: 'Right-click the ground to move your Riflemen between the bridge and the Command Yard. They fire at anything in range.', textTouch: 'Tap Army on the rail, then tap the ground to move every Rifleman between the bridge and the Command Yard. They fire at anything in range.', mouse: 'Right-click the ground.', touch: 'Tap Army on the rail, then tap the ground there.', now: { army: 'Tap Army on the rail', order: 'Tap the ground there' } },
    { title: 'Repair', text: 'Engineers repair. Select one, press R, then click the damaged building.', textTouch: 'Engineers repair. Select one, tap Repair, then tap the damaged building.', mouse: 'Engineer, R, click the building.', touch: 'Tap an Engineer, tap Repair, tap the building.', now: { select: 'Tap an Engineer', arm: 'Tap Repair', order: 'Tap the building' } },
    { title: 'Attack-move', text: 'Attack-move fights everything on the way. Send your army to the nest across the bridge.', mouse: 'Press 1, press A, click the nest on the map or the minimap.', touch: 'Tap chip 1, tap Attack, tap the nest on the minimap.', now: { recall: 'Tap chip 1', arm: 'Tap Attack', order: 'Tap the nest on the minimap', army: 'Tap Army on the rail', train: 'Train more Riflemen' }, few: 'Train more Riflemen first: you have fewer than three.' },
    { title: 'Destroy the nest', text: 'Destroy every enemy structure. That is how every battle is won. Keep training Riflemen while you fight.', mouse: '', touch: '', say: ['penn', 'Almost clean!'] },
    { title: 'Debrief', text: '', mouse: 'Continue', touch: 'Continue' },
  ],
  alreadyDone: 'Already done. Good.',
  skippedAhead: 'You skipped ahead. Fine by me.',
  skipStep: 'Skip step',
  skipTutorial: 'Skip tutorial',
  skipConfirm: 'Skip the tutorial and go straight to the star map?',
  failsafe: {
    loan: ['varga', "Quartermaster's loan. Don't tell anyone."],
    workers: ['varga', 'Two more Engineers off the shuttle. Look after these ones.'],
    rebuild: ['varga', 'Rebuild. Bring more friends this time.'],
    drill: ['varga', "Let's call that a drill. Again."],
  },
};
const ST = story.TUTORIAL;
export const TEXT = ST && Array.isArray(ST.steps) && ST.steps.length === LOCAL_TEXT.steps.length
  ? { ...LOCAL_TEXT, ...ST, steps: LOCAL_TEXT.steps.map((s, i) => ({ ...s, ...ST.steps[i] })), failsafe: { ...LOCAL_TEXT.failsafe, ...(ST.failsafe || {}) } }
  : LOCAL_TEXT;

const DEBRIEF_WIN = (story.DEBRIEFS && story.DEBRIEFS.kettle && story.DEBRIEFS.kettle.win) || [
  ['varga', 'Kettle Yard is ours. They were in the pump galleries. All of them. Like they were hiding.'],
  ['penn', 'No crew, Commander. No bodies. Just scorch marks on the pump floor. From underneath.'],
  ['varga', "You know the basics. The rest you'll learn by doing. I'll chip in."],
];
export const DEBRIEF = DEBRIEF_WIN;

/** The game setup of 7.1. */
export function tutorialSetup(name = 'Commander') {
  const script = typeof story.scriptFor === 'function' ? story.scriptFor('kettle')
    : JSON.parse(JSON.stringify((story.SCRIPTS && story.SCRIPTS.kettle) || []));
  return {
    seed: 1, map: 'kettle',
    players: [
      { name: String(name || 'Commander').slice(0, 24), faction: 'forge', team: 0, color: COLORS[0], ai: null },
      { name: 'Gallery nest', faction: 'thorn', team: 1, color: COLORS[1], ai: null },
    ],
    scenario: {
      noPulse: true, // no Rift Pulse in the tutorial (docs/DESIGN.md 2.2.2)
      noAuto: true, // no Patrol or Guard either (docs/AUTOMATION.md 7.2): the steps teach plain orders
      seats: [
        { start: 0, ore: 300, flux: 0, workers: 4, gather: false },
        { start: 1, ore: 0, flux: 0, workers: 0, pre: ['t_supply', 't_den'], units: [['t_skitter', 3, 'hold']] },
      ],
      client: { kind: 'tutorial', sys: 'anchor', turn: 0, seat: 0, reveal: [[54, 54, 9]], script, tips: false },
    },
  };
}

// ---------------------------------------------------------------- context helpers (7.3)

const tileOf = (e) => (Array.isArray(e) ? e : [Math.floor(e.x / TILE), Math.floor(e.y / TILE)]);
export function dist(a, b) {
  const [ax, ay] = tileOf(a), [bx, by] = tileOf(b);
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

/** The helpers of 7.3 over a context. */
export function helpers(ctx) {
  const g = ctx.game;
  const own = (e) => !e.dead && e.owner === 0;
  const h = {
    ctx, game: g, pl: g.players[0],
    mine: (t) => g.ents.filter((e) => own(e) && e.t === t && (TYPES[t].kind !== 'building' || e.done)),
    placed: (t) => g.ents.filter((e) => own(e) && e.t === t),
    queued: (t) => { let n = 0; for (const e of g.ents) if (own(e) && e.queue) for (const q of e.queue) if (q === t) n++; return n; },
    sel: (t) => (ctx.sel || []).filter((e) => e && own(e) && e.t === t),
    ord: (e) => (e.orders && e.orders[0] ? e.orders[0].k : null),
    army: () => g.ents.filter((e) => own(e) && e.orders && e.t !== 'f_worker'),
    enemyUnits: () => g.ents.filter((e) => !e.dead && e.owner === 1 && e.orders),
    enemyStructures: () => g.ents.filter((e) => !e.dead && e.owner === 1 && TYPES[e.t].kind === 'building'),
    near(t, r) { // home tile shown: the view centre within r tiles, or the tile well inside the view
      if (dist(ctx.cam || [-99, -99], t) <= r) return true;
      const v = ctx.view;
      return !!v && t[0] >= v.x0 + 3 && t[0] <= v.x1 - 3 && t[1] >= v.y0 + 3 && t[1] <= v.y1 - 3;
    },
    inView(t) { const v = ctx.view; return !!v && t[0] >= v.x0 && t[0] <= v.x1 && t[1] >= v.y0 && t[1] <= v.y1; },
    selType: (t) => (ctx.sel || []).some((e) => e && own(e) && e.t === t),
  };
  h.cost = (t) => TYPES[t].cost.ore;
  return h;
}

const centreOf = (t, xy) => [xy[0] + (TYPES[t].size[0] >> 1), xy[1] + (TYPES[t].size[1] >> 1)];
function nearestTo(list, t) {
  let best = null, bd = Infinity;
  for (const e of list) { const d = dist(e, t); if (d < bd || (d === bd && best && e.id < best.id)) { bd = d; best = e; } }
  return best;
}
const ids = (list) => list.filter(Boolean).map((e) => e.id);
function freeVent(g) {
  return nearestTo(g.ents.filter((e) => !e.dead && e.t === 'vent' && !e.link && e.amount > 0 && dist(e, HOME) <= 14), HOME);
}
function ownVent(h) {
  return nearestTo(h.placed('f_extract'), HOME) || freeVent(h.game);
}
/** an Engineer for the next job: the nearest to the yard that is not building something (giving a builder a new
 *  build order would leave its site unfinished, and the Barracks then waits for a Habitat nobody builds) */
function freeWorker(h) {
  const w = h.mine('f_worker').filter((e) => !e.inside);
  return nearestTo(w.filter((e) => h.ord(e) !== 'build'), HOME) || nearestTo(w, HOME);
}
/** a placed, unfinished structure of type t that no Engineer is building, while none of that type is finished */
export function stalledSite(h, t) {
  if (h.mine(t).length) return null;
  const building = (s) => h.mine('f_worker').some((w) => (w.orders || []).some((o) => o.k === 'build' && (o.site === s.id || (o.type === t && o.tx === s.tx && o.ty === s.ty))));
  return h.placed(t).find((s) => !s.done && !building(s)) || null;
}
/** Where the step asks for a structure: a free spot near the yard (the map ring of steps 7 and 9). */
export function spot(game, type) {
  const at = findPlacement(game, 0, type, HOME[0], HOME[1], 18, 1);
  return at ? centreOf(type, at) : null;
}
export const buildState = (ctx, type) => {
  const ui = ctx.ui || {};
  const h = helpers(ctx);
  if (ui.mode && ui.mode.k === 'build' && ui.mode.type === type) return 'place';
  if (ui.sub === 'build' && h.selType('f_worker')) return 'pick';
  if (h.selType('f_worker')) return 'build';
  return 'select';
};

const BUILD_TYPE = { 7: 'f_supply', 8: 'f_extract', 9: 'f_barracks' };
/**
 * The current micro-action of a step on touch (docs/TOUCH.md 7.3): a key of TEXT.steps[i].now, or null for steps
 * without one. ctx.ui carries { sub, mode, place, box } (place: the touch placement is up; box: the Select toggle).
 */
export function touchNow(i, ctx) {
  const h = helpers(ctx);
  const ui = ctx.ui || {};
  const mode = ui.mode && ui.mode.k;
  const sel = ctx.sel || [];
  switch (i) {
    case 4: return ui.box ? 'drag' : 'toggle';
    case 6: return h.selType('f_hub') ? 'train' : 'select';
    case 9: if (!ui.place && stalledSite(h, 'f_supply')) return h.selType('f_worker') ? 'help' : 'select';
      return ui.place ? 'confirm' : buildState(ctx, BUILD_TYPE[i]);
    case 7: case 8: return ui.place ? 'confirm' : buildState(ctx, BUILD_TYPE[i]);
    case 10: return h.sel('f_worker').length >= 3 ? 'order' : 'select';
    case 11: if (stalledSite(h, 'f_barracks')) return h.selType('f_worker') ? 'help' : 'worker';
      return h.selType('f_barracks') ? 'train' : 'select';
    case 13: {
      const g1 = (ctx.groups && ctx.groups[1]) || [];
      const n = g1.filter((id) => { const e = h.game.byId.get(id); return e && !e.dead && e.owner === 0 && e.t === 'f_rifle'; }).length;
      if (n < 2) return 'save';
      return sel.length ? 'clear' : 'recall';
    }
    case 14: { // every Rifleman, not only group 1: the ones trained since then wait at the Barracks
      const r = h.mine('f_rifle');
      return r.length && r.every((e) => sel.includes(e)) ? 'order' : 'army';
    }
    case 15: return h.selType('f_worker') ? (mode === 'repair' ? 'order' : 'arm') : 'select';
    case 16: {
      const army = h.army();
      if (army.length < 3) return 'train'; // the step's extra line says why
      if (army.some((e) => sel.includes(e))) return mode === 'attack' ? 'order' : 'arm';
      // group 1 lost in the fight at the bridge: the rail's Army selects whoever is left
      const g1 = (ctx.groups && ctx.groups[1]) || [];
      return army.some((e) => g1.includes(e.id)) ? 'recall' : 'army';
    }
    default: return null;
  }
}

// ---------------------------------------------------------------- the step table (7.4)
// Fields: skip (Skip step after 20 s), paused, skill (the 7.6 tip that teaches it if the step is not completed),
// need(h) (ore still needed for the step's purchase, for the loan failsafe), test(h, mark), tick(h, mark, act)
// (runs every evaluation: on-enter actions that wait for something), enter(h, mark, act), extra(h, mark) (an added
// panel line), hl(h, mark) (highlights: { dom }, { key }, { ring: [tx, ty], r }, { ents: [id] }, { ping: [tx, ty] }).

export const STEPS = [
  { // 0 Welcome
    paused: true, test: () => false, hl: () => [],
  },
  { // 1 Look around
    skip: true,
    test: (h) => !!h.ctx.used.pan && (dist(h.ctx.cam, HOME) >= 10 || !h.inView(HOME)),
    hl: () => [],
  },
  { // 2 The minimap
    skip: true,
    test: (h) => !!h.ctx.used.minimap && h.near(HOME, 8),
    hl: (h) => (h.ctx.used.minimap ? [{ ring: HOME, r: 3 }] : [{ dom: '#minimap' }]),
  },
  { // 3 Select
    skip: true, skill: 'idle',
    test: (h) => h.sel('f_worker').length >= 1,
    hl: (h) => [{ ents: ids([nearestTo(h.mine('f_worker'), HOME)]) }],
  },
  { // 4 Select several
    skip: true, skill: 'idle',
    test: (h) => h.sel('f_worker').length >= Math.min(4, h.mine('f_worker').length) && h.sel('f_worker').length > 0,
    hl: (h) => [{ ents: ids(h.mine('f_worker')) }, { dom: '#boxBtn', touch: true }],
  },
  { // 5 Mine ore
    skip: true, skill: 'idle',
    test: (h) => h.mine('f_worker').filter((e) => h.ord(e) === 'gather').length >= 3 && h.pl.stats.ore > 0,
    hl: (h) => (h.pl.stats.ore > 0 ? [{ dom: '#resOre' }]
      : [{ ents: ids(h.game.ents.filter((e) => !e.dead && e.t === 'ore' && dist(e, HOME) <= 9)) }]),
  },
  { // 6 More Engineers
    skill: 'idle',
    need: (h) => Math.max(0, 6 - h.mine('f_worker').length - h.queued('f_worker')) * h.cost('f_worker'),
    test: (h) => h.mine('f_worker').length + h.queued('f_worker') >= 6,
    done: 'done',
    hl: (h) => (h.selType('f_hub') ? [{ key: 'E' }] : [{ ents: ids(h.mine('f_hub')) }]),
  },
  { // 7 Supply
    skill: 'supply',
    need: (h) => (h.placed('f_supply').length ? 0 : h.cost('f_supply')),
    test: (h) => h.placed('f_supply').length >= 1,
    hl: (h) => {
      const s = buildState(h.ctx, 'f_supply');
      if (s === 'place') { const at = spot(h.game, 'f_supply'); return at ? [{ ring: at, r: 2 }] : []; }
      if (s === 'pick') return [{ key: 'S' }];
      if (s === 'build') return [{ key: 'B' }];
      return [{ dom: '#resSupply' }, { ents: ids([nearestTo(h.mine('f_worker'), HOME)]) }];
    },
  },
  { // 8 A flux pump
    skill: 'noflux',
    need: (h) => (h.placed('f_extract').length ? 0 : h.cost('f_extract')),
    test: (h) => h.placed('f_extract').length >= 1,
    hl: (h) => {
      const v = freeVent(h.game);
      const s = buildState(h.ctx, 'f_extract');
      const out = v ? [{ ents: [v.id] }] : [];
      if (s === 'pick') out.push({ key: 'F' });
      else if (s === 'build') out.push({ key: 'B' });
      else if (s === 'select') out.push({ ents: ids([freeWorker(h)]) }); // not the Habitat's builder
      return out;
    },
  },
  { // 9 Barracks
    skill: 'supply',
    need: (h) => (h.placed('f_barracks').length ? 0 : h.cost('f_barracks')),
    test: (h) => h.placed('f_barracks').length >= 1,
    extra: (h) => {
      if (h.mine('f_supply').length) return '';
      const T = TEXT.steps[9];
      return (stalledSite(h, 'f_supply') ? (h.ctx.touch && T.stalledTouch) || T.stalled : T.wait) || '';
    },
    hl: (h) => {
      // the Habitat's builder went elsewhere: an Engineer has to finish it first
      const site = stalledSite(h, 'f_supply');
      if (site) return h.selType('f_worker') ? [{ ents: [site.id] }] : [{ ents: ids([freeWorker(h), site]) }];
      const s = buildState(h.ctx, 'f_barracks');
      if (s === 'pick' || s === 'build') return [{ key: 'B' }];
      const at = spot(h.game, 'f_barracks');
      return at ? [{ ring: at, r: 2 }] : [];
    },
  },
  { // 10 Pump crew
    skill: 'noflux',
    test: (h) => h.pl.stats.flux > 0,
    hl: (h) => (h.pl.stats.flux > 0 ? [{ dom: '#resFlux' }] : [{ ents: ids([ownVent(h)]) }]),
  },
  { // 11 Riflemen
    need: (h) => Math.max(0, 4 - h.mine('f_rifle').length - h.queued('f_rifle')) * h.cost('f_rifle'),
    test: (h) => h.mine('f_rifle').length + h.queued('f_rifle') >= 4,
    tick: (h, mark, act) => { if (!mark.tip && h.mine('f_rifle').length >= 1) { mark.tip = 1; act.say(['varga', doneText(11, h.ctx)], 'tip'); } },
    // the Barracks' builder went into the pump (step 10): an Engineer has to finish it first
    extra: (h) => (stalledSite(h, 'f_barracks') ? (h.ctx.touch && TEXT.steps[11].stalledTouch) || TEXT.steps[11].stalled || '' : ''),
    hl: (h) => {
      const site = stalledSite(h, 'f_barracks');
      if (site) return h.selType('f_worker') ? [{ ents: [site.id] }] : [{ ents: ids([freeWorker(h), site]) }];
      return h.selType('f_barracks') ? [{ key: 'R' }] : [{ ents: ids(h.mine('f_barracks')) }];
    },
  },
  { // 12 Select a whole squad
    skip: true, skill: 'double',
    test: (h) => h.sel('f_rifle').length >= 2 && h.sel('f_worker').length === 0,
    extra: (h) => (h.mine('f_rifle').length < 2 ? TEXT.steps[12].wait || '' : ''),
    hl: (h) => [{ ents: ids(h.mine('f_rifle')) }],
  },
  { // 13 Save the squad
    skip: true, skill: 'groups',
    test: (h) => {
      const g1 = (h.ctx.groups && h.ctx.groups[1]) || [];
      const n = g1.filter((id) => { const e = h.game.byId.get(id); return e && !e.dead && e.owner === 0 && e.t === 'f_rifle'; }).length;
      return n >= 2 && !!h.ctx.used.group1recall;
    },
    // on touch, after chip 1 saved the squad, Clear is the next thing to tap (TOUCH.md 7.3)
    hl: (h) => (h.ctx.touch && touchNow(13, h.ctx) === 'clear' ? [{ dom: '#clearBtn' }] : [{ dom: '#grp1' }]),
  },
  { // 14 Defend: the one scripted wave. `keep`: the wave's sent/fromId outlive the step, so a go-back failsafe (Habitat
    // or Barracks lost) and the return here never send a second wave (7.1); the kill test then watches the first one.
    once: true, keep: true,
    tick: (h, mark, act) => {
      if (mark.sent !== undefined) return;
      // on touch the fourth Rifleman leaves the Barracks alone: give it 15 s to join the others (Army, tap the
      // ground), or the wave meets three and a straggler, which it beats, and then razes the yard (a drill restart).
      // The mouse keeps the old pacing (4 Riflemen or 45 s): the desktop is unchanged (TOUCH.md 1.1 #7).
      const four = h.mine('f_rifle').length >= 4;
      if (mark.four === undefined && four) mark.four = h.game.tick;
      const go = h.ctx.touch
        ? (mark.four !== undefined && h.game.tick - mark.four >= 15 * SEC) || h.game.tick - mark.tick >= 60 * SEC
        : four || h.game.tick - mark.tick >= 45 * SEC;
      if (go) {
        mark.fromId = h.game.nextId;
        mark.sent = h.game.tick;
        act.cmd({ t: 'spawn', seat: 1, type: 't_skitter', n: 4, tx: WAVE_AT[0], ty: WAVE_AT[1], amove: [HOME[0], HOME[1]] });
        if (TEXT.steps[14].say) act.say(TEXT.steps[14].say, 'story');
      }
    },
    test: (h, mark) => mark.sent !== undefined && h.game.tick > mark.sent + 2 && !h.enemyUnits().some((e) => e.id >= mark.fromId),
    hl: (h, mark) => [
      ...(h.ctx.touch && touchNow(14, h.ctx) === 'army' ? [{ dom: '#armyBtn', touch: true }] : []),
      ...(mark.sent !== undefined ? [{ ring: DEFEND_AT, r: 3 }, { ping: DEFEND_AT }] : [{ ring: DEFEND_AT, r: 3 }]),
    ],
  },
  { // 15 Repair: only if something of yours is damaged
    once: true, skip: true, skill: 'repair',
    enter: (h, mark) => {
      let worst = null;
      for (const e of h.game.ents) {
        if (e.dead || e.owner !== 0 || TYPES[e.t].kind !== 'building' || !e.done || e.hp >= TYPES[e.t].hp) continue;
        if (!worst || e.hp * TYPES[worst.t].hp < worst.hp * TYPES[e.t].hp) worst = e;
      }
      if (!worst) return 'skip';
      mark.target = worst.id;
      return null;
    },
    test: (h, mark) => {
      const e = h.game.byId.get(mark.target);
      return !e || e.dead || e.hp >= TYPES[e.t].hp || h.game.tick - mark.tick >= 30 * SEC;
    },
    hl: (h, mark) => [{ ents: [mark.target] }],
  },
  { // 16 Attack-move
    skip: true, skill: 'amove',
    test: (h) => h.army().filter((e) => h.ord(e) === 'amove').length >= 3,
    extra: (h) => (h.army().length < 3 ? TEXT.steps[16].few || '' : ''),
    hl: (h) => {
      const ui = h.ctx.ui || {};
      if (ui.mode && ui.mode.k === 'attack') return [{ ring: NEST, r: 4 }, { ping: NEST }];
      if (h.army().some((e) => h.ctx.sel && h.ctx.sel.includes(e))) return [{ key: 'A' }];
      if (h.ctx.touch && touchNow(16, h.ctx) === 'army') return [{ dom: '#armyBtn', touch: true }];
      return [{ dom: '#grp1' }];
    },
  },
  { // 17 Destroy the nest
    test: (h) => h.game.over && h.game.winner === 0,
    tick: (h, mark, act) => {
      if (mark.almost) return;
      const left = h.enemyStructures().filter((e) => e.done).length;
      if (left === 1) { mark.almost = 1; if (TEXT.steps[17].say) act.say(TEXT.steps[17].say, 'story'); }
    },
    hl: (h) => [{ ents: ids(h.enemyStructures()) }],
  },
  { // 18 Debrief
    paused: true, test: () => false, hl: () => [],
  },
];
export const STEP_COUNT = STEPS.length;
/** a step's done tip in the words of the last input (Kettle Yard's text) */
const doneText = (n, ctx) => { const T = TEXT.steps[n] || {}; return (ctx && ctx.touch && T.doneTouch) || T.done; };

// ---------------------------------------------------------------- the controller

/** Kettle Yard's failsafes (7.5): the loan, new Engineers, the rebuild grant, a lost Habitat or Barracks. */
function kettleFailsafes(h, S, act, go, T = KETTLE) {
  const g = h.game, pl = h.pl, t = g.tick;
  const TEXT = T.text && T.text.failsafe ? T.text : KETTLE.text, HOME = T.home, WIN_STEP = T.winStep; // the table's (Kettle Yard's by default)
  const eng = h.mine('f_worker');
  // ore only: a pump crew gathers too (flux), and a player whose other Engineers stand idle gets no ore from it
  const oreJob = (e) => {
    const o = e.orders && e.orders[0];
    if (!o) return false;
    if (o.k === 'return') return e.carryKind === 1;
    const n = o.k === 'gather' ? g.byId.get(o.target) : null;
    return !!n && n.t === 'ore';
  };
  if (eng.some(oreJob)) S.lastMining = t;
  // a purchase the player cannot pay for, with nobody mining: the loan
  const d = T.steps[S.step];
  const need = d && d.need ? d.need(h) : 0;
  if (need > 0 && pl.ore < need && t - S.lastMining >= 15 * SEC) {
    act.cmd({ t: 'grant', seat: 0, ore: need - pl.ore });
    act.say(TEXT.failsafe.loan, 'story');
    S.lastMining = t;
  }
  // no Engineers at all
  if (!eng.length && !h.queued('f_worker') && pl.ore < 50 && t - S.lastSpawn >= 10 * SEC) {
    act.cmd({ t: 'spawn', seat: 0, type: 'f_worker', n: 2, tx: HOME[0], ty: HOME[1] });
    act.say(TEXT.failsafe.workers, 'story');
    S.lastSpawn = t;
  }
  // from the Defend step on: an army too small to win with, and no ore to train one
  if (S.step >= 14 && S.step <= WIN_STEP && h.army().length < 3 && pl.ore < 100 && t - S.lastRebuild >= 30 * SEC
    && !h.placed('f_barracks').some((b) => b.queue && b.queue.length)) {
    act.cmd({ t: 'grant', seat: 0, ore: 150 });
    act.say(TEXT.failsafe.rebuild, 'story');
    S.lastRebuild = t;
  }
  // the Habitat or the Barracks lost: their build step again
  if (S.step > 7 && S.step <= WIN_STEP && !h.placed('f_supply').length) go(7, h);
  else if (S.step > 9 && S.step <= WIN_STEP && !h.placed('f_barracks').length) go(9, h);
}

/** Kettle Yard's table (today's tutorial): every number and step exactly as before the table existed. */
export const KETTLE = Object.freeze({
  id: 'kettle', steps: STEPS, text: TEXT, home: HOME, nest: NEST, winStep: WIN_STEP, debriefStep: DEBRIEF_STEP, debrief: DEBRIEF_WIN,
  title: (story.BRIEFINGS && story.BRIEFINGS.kettle && story.BRIEFINGS.kettle.title) || 'Kettle Yard',
  objectives: (story.BRIEFINGS && story.BRIEFINGS.kettle && story.BRIEFINGS.kettle.objectives) || ['Destroy every enemy structure.'],
  lost: (h) => !h.placed('f_hub').length || (h.game.over && h.game.winner !== 0),
  failsafes: kettleFailsafes, touchNow, noNudge: [1, 2], spot,
  holdBoxFrom: 4, placeSteps: [7, 9], // tutorial-ui.js: hold-to-box from the Box step; the touch ✓ on the build steps
});

/** The table of createTutorial's arguments: (opts), (table, opts) or (steps, text, opts). */
function tableOf(a, b, c) {
  if (Array.isArray(a)) return [{ ...KETTLE, steps: a, text: b || KETTLE.text }, c || {}];
  if (a && Array.isArray(a.steps)) return [{ ...KETTLE, ...a }, b || {}];
  return [KETTLE, a || {}];
}

export function createTutorial(a = undefined, b = undefined, c = undefined) {
  const [T, opts] = tableOf(a, b, c);
  // a save names its table when it is not Kettle Yard's (save()); a save of another table never restores into this
  // one (C3 review: a saved Proving must not resume as Kettle Yard)
  const restore = opts.restore && (opts.restore.table || 'kettle') === T.id ? opts.restore : null;
  const STEPS = T.steps, TEXT = T.text, WIN_STEP = T.winStep, DEBRIEF_STEP = T.debriefStep, DEBRIEF_WIN = T.debrief;
  const STEP_COUNT = STEPS.length;
  const doneOf = (n, ctx) => { const X = TEXT.steps[n] || {}; return (ctx && ctx.touch && X.doneTouch) || X.done; };
  const fresh = { step: 0, mark: { tick: 0 }, done: [], skipped: [], kept: {}, lastMining: 0, lastFs: -SEC, lastSpawn: -1e9, lastRebuild: -1e9, ahead: false, end: null };
  const S = restore && Number.isInteger(restore.step) ? { ...fresh, ...JSON.parse(JSON.stringify(restore)) } : fresh;
  let out = null; // the output being collected by update()
  const act = {
    cmd: (c) => out && out.cmds.push(c),
    say: (line, pri = 'story') => out && out.say.push({ line: [line[0], line[1]], pri }),
  };

  function go(n, h) {
    for (;;) {
      S.step = n;
      S.mark = { tick: h.game.tick };
      const d = STEPS[n];
      if (!d) return;
      if (d.once && S.done.includes(n)) { n++; continue; }
      if (d.keep && S.kept[n]) Object.assign(S.mark, S.kept[n]);
      if (d.enter && d.enter(h, S.mark, act) === 'skip') {
        if (d.skill && !S.skipped.includes(n)) S.skipped.push(n);
        n++;
        continue;
      }
      if (!d.paused && d.test(h, S.mark)) S.mark.already = h.game.tick;
      return;
    }
  }
  /** The skill steps from here to the win that were not done: skipped (their tips teach them later, 7.6). */
  function skipRest() {
    for (let n = S.step; n < WIN_STEP; n++) if (!S.done.includes(n) && !S.skipped.includes(n) && STEPS[n].skill) S.skipped.push(n);
  }
  function complete(h) {
    const n = S.step;
    if (!S.done.includes(n)) S.done.push(n);
    const d = STEPS[n];
    if (d.done && TEXT.steps[n].done) act.say(['varga', doneOf(n, h.ctx)], 'tip');
    go(n + 1, h);
  }

  return {
    get state() { return S; },
    get step() { return S.step; },
    /** the table this controller runs (the panel reads its text, step count, debrief and title) */
    get table() { return T; },
    /** Evaluate the current step (about four times a second). Returns { cmds, say, end, step, changed }. */
    update(ctx) {
      out = { cmds: [], say: [], end: null, step: S.step, changed: false };
      const before = S.step;
      if (S.end) { out.end = S.end; return out; }
      const h = helpers(ctx);
      const g = ctx.game;
      // a table's opening radio line (the Proving's Brask), once, as the drill starts: on step 0, or the first step if
      // Continue came before the first update (Kettle Yard has none)
      if (T.opening && !S.opened && S.step <= 1) { S.opened = 1; act.say(T.opening, 'story'); }
      // the Command Yard is gone (or the battle somehow lost): a drill, start again
      if (T.lost(h) && S.step < DEBRIEF_STEP) {
        S.end = 'restart';
        act.say(TEXT.failsafe.drill, 'story');
        out.end = 'restart';
        return out;
      }
      // the nest razed before the last step: straight to the debrief
      if (g.over && g.winner === 0 && S.step < WIN_STEP) {
        skipRest();
        S.ahead = true;
        act.say(['varga', TEXT.skippedAhead], 'story');
        go(DEBRIEF_STEP, h);
      } else {
        const d = STEPS[S.step];
        if (d && !d.paused) {
          if (d.tick) d.tick(h, S.mark, act);
          if (d.keep) { const { tick, already, ...rest } = S.mark; S.kept[S.step] = rest; }
          if (S.mark.already !== undefined ? g.tick >= S.mark.already + ALREADY_TICKS : d.test(h, S.mark)) complete(h);
        }
        if (g.tick - S.lastFs >= SEC && S.step < DEBRIEF_STEP) { S.lastFs = g.tick; if (T.failsafes) T.failsafes(h, S, act, go, T); }
      }
      out.step = S.step;
      out.changed = S.step !== before;
      return out;
    },
    /** Continue on a paused step (0 and 18). Returns 'won' after the debrief, else null. */
    cont(ctx) {
      if (S.step === 0) { const h = helpers(ctx); S.done.push(0); go(1, h); return null; }
      if (S.step === DEBRIEF_STEP) { S.end = 'won'; return 'won'; }
      return null;
    },
    /** Skip step is offered after 20 s on steps that build nothing. */
    canSkip(ctx) {
      const d = STEPS[S.step];
      return !!(d && d.skip && ctx.game.tick - S.mark.tick >= SKIP_AFTER);
    },
    skipStep(ctx) {
      if (!this.canSkip(ctx)) return false;
      if (!S.skipped.includes(S.step)) S.skipped.push(S.step);
      go(S.step + 1, helpers(ctx));
      return true;
    },
    /** Skip tutorial (after the player confirmed): ends the battle as if it had been won. The steps not done yet
     *  count as skipped, so the first battles' tips teach them (7.6), as when the player runs ahead. */
    skipAll() { skipRest(); S.end = 'skipped'; return 'skipped'; },
    /** Everything the panel shows for the current step. */
    view(ctx) {
      const n = S.step;
      const d = STEPS[n];
      const X = TEXT.steps[n] || {};
      const h = helpers(ctx);
      let text = (ctx.touch && X.textTouch) || X.text || '';
      if (n === DEBRIEF_STEP) text = DEBRIEF_WIN.map((l) => l[1]).join(' ');
      const nowKey = ctx.touch && X.now && T.touchNow ? T.touchNow(n, ctx) : null;
      return {
        step: n, count: STEP_COUNT, title: X.title || '', text,
        control: ctx.touch ? X.touch || '' : X.mouse || '',
        now: (nowKey && X.now[nowKey]) || '',
        extra: S.mark.already !== undefined ? TEXT.alreadyDone : (d.extra ? d.extra(h, S.mark) : '') || (ctx.touch && X.extraTouch) || '',
        highlights: d.hl ? d.hl(h, S.mark).filter((x) => !x.touch || ctx.touch) : [],
        paused: !!d.paused, canSkip: this.canSkip(ctx), canContinue: !!d.paused, debrief: n === DEBRIEF_STEP ? DEBRIEF_WIN : null,
      };
    },
    /** the state to store with the battle; a table other than Kettle Yard's adds its id (Kettle Yard's shape as before) */
    save() { const s = JSON.parse(JSON.stringify(S)); if (T.id !== 'kettle') s.table = T.id; return s; },
    /** For the campaign: the steps not completed and the 7.6 tips that teach them in the first battles. */
    result() {
      const tips = [];
      for (const n of S.skipped) { const k = STEPS[n] && STEPS[n].skill; if (k && !tips.includes(k)) tips.push(k); }
      return { skipped: S.skipped.slice(), tips, ahead: S.ahead, end: S.end };
    },
  };
}
