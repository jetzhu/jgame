// The tutorial "Kettle Yard" (docs/CAMPAIGN.md 6.2, 7). Pure: no DOM, no clock of its own, no Math.random.
//
//   tutorialSetup(name)        the game setup of 7.1 (map 'kettle', a dormant nest, scenario.client.kind 'tutorial')
//   STEPS                      the step table of 7.4: title, text, control lines, test, highlights, on-enter actions
//   createTutorial({ restore }) the controller: update(ctx) about four times a second, cont(), skipStep(), skipAll(),
//                              view(ctx), save(), result()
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

// The step text of 7.4 (title, Varga's instruction, mouse-and-keyboard and touch control lines, extra lines).
// story.js may carry the same table as TUTORIAL.steps (10.4: text as data); when it does, that one is used.
const LOCAL_TEXT = {
  steps: [
    { title: 'Welcome', text: "Commander, welcome to Kettle Yard. What's left of it. Hale wants flux flowing by the end of the week, and Penn says there's a nest across the canal. Let's get the lights on.", mouse: 'Continue', touch: 'Continue' },
    { title: 'Look around', text: 'Move the view away from the Command Yard.', mouse: 'Arrow keys, push the pointer against a screen edge, or drag with the middle button.', touch: 'Drag with one finger.' },
    { title: 'The minimap', text: 'The minimap shows the whole yard. Click it to jump there. Then jump back to the Command Yard.', mouse: 'Click the minimap.', touch: 'Tap the minimap.' },
    { title: 'Select', text: 'Select an Engineer.', mouse: 'Left-click it.', touch: 'Tap it.' },
    { title: 'Select several', text: 'Select all four Engineers.', mouse: 'Drag a box around them.', touch: 'Tap Select in the top bar, then drag a box.' },
    { title: 'Mine ore', text: 'Ore pays for everything. Send the Engineers to an ore node. They carry it back to the Command Yard.', mouse: 'Right-click an ore node.', touch: 'Tap an ore node.' },
    { title: 'More Engineers', text: 'More Engineers, more ore. Select the Command Yard and train two.', mouse: 'Click the Yard, press E twice.', touch: 'Tap the Yard, tap the Engineer button twice.', done: 'With the Yard selected, right-click an ore node. New Engineers will go straight to work.' },
    { title: 'Supply', text: 'Every unit uses supply (top bar: used / limit). A Habitat adds 10. Build one.', mouse: 'Select an Engineer, press B, then S, and click the marked spot.', touch: 'Tap an Engineer, tap Build, tap Habitat, tap the marked spot.' },
    { title: 'A flux pump', text: 'That steaming crack is a flux vent. A Flux Pump on a vent turns it into flux, which pays for advanced units and research. Build one on the glowing vent.', mouse: 'Engineer, B, F, click the vent.', touch: 'Engineer, Build, Flux Pump, tap the vent.' },
    { title: 'Barracks', text: 'Soldiers come from a Barracks. It needs a finished Habitat.', mouse: 'Engineer, B, then B, click the marked spot.', touch: 'Engineer, Build, Barracks, tap the marked spot.', wait: 'The Habitat is almost done.' },
    { title: 'Pump crew', text: 'A pump needs a crew. Send three Engineers into it.', mouse: 'Select three Engineers, right-click the pump.', touch: 'Select three, tap the pump.' },
    { title: 'Riflemen', text: 'Train four Riflemen. They can shoot ground and air.', mouse: 'Select the Barracks, press R four times.', touch: 'Tap the Barracks, tap the Rifleman button four times.', done: 'Right-click the ground with the Barracks selected to set where new soldiers gather.' },
    { title: 'Select a whole squad', text: 'Select every Rifleman at once.', mouse: 'Double-click a Rifleman.', touch: 'Tap Select, then drag a box around them.', wait: 'Waiting for two Riflemen.' },
    { title: 'Save the squad', text: 'Save them as group 1, so one key brings them back.', mouse: 'Press Shift+1, click empty ground, then press 1.', touch: 'Tap group chip 1, tap empty ground, tap chip 1 again.' },
    { title: 'Defend', say: ['penn', 'Movement at the bridge! Small swarm, heading for the yard.'], text: 'Right-click the ground to move your Riflemen between the bridge and the Command Yard. They fire at anything in range.', mouse: 'Right-click the ground.', touch: 'Tap the ground to move them there.' },
    { title: 'Repair', text: 'Engineers repair. Select one, press R, then click the damaged building.', mouse: 'Engineer, R, click the building.', touch: 'Tap an Engineer, tap Repair, tap the building.' },
    { title: 'Attack-move', text: 'Attack-move fights everything on the way. Send your army to the nest across the bridge.', mouse: 'Press 1, press A, click the nest on the map or the minimap.', touch: 'Tap chip 1, tap Attack, tap the nest on the minimap.', few: 'Train more Riflemen first: you have fewer than three.' },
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
/** Where the step asks for a structure: a free spot near the yard (the map ring of steps 7 and 9). */
export function spot(game, type) {
  const at = findPlacement(game, 0, type, HOME[0], HOME[1], 18, 1);
  return at ? centreOf(type, at) : null;
}
const buildState = (ctx, type) => {
  const ui = ctx.ui || {};
  const h = helpers(ctx);
  if (ui.mode && ui.mode.k === 'build' && ui.mode.type === type) return 'place';
  if (ui.sub === 'build' && h.selType('f_worker')) return 'pick';
  if (h.selType('f_worker')) return 'build';
  return 'select';
};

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
      return out;
    },
  },
  { // 9 Barracks
    skill: 'supply',
    need: (h) => (h.placed('f_barracks').length ? 0 : h.cost('f_barracks')),
    test: (h) => h.placed('f_barracks').length >= 1,
    extra: (h) => (h.mine('f_supply').length ? '' : TEXT.steps[9].wait || ''),
    hl: (h) => {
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
    tick: (h, mark, act) => { if (!mark.tip && h.mine('f_rifle').length >= 1) { mark.tip = 1; act.say(['varga', TEXT.steps[11].done], 'tip'); } },
    hl: (h) => (h.selType('f_barracks') ? [{ key: 'R' }] : [{ ents: ids(h.mine('f_barracks')) }]),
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
    hl: () => [{ dom: '#grp1' }],
  },
  { // 14 Defend: the one scripted wave. `keep`: the wave's sent/fromId outlive the step, so a go-back failsafe (Habitat
    // or Barracks lost) and the return here never send a second wave (7.1); the kill test then watches the first one.
    once: true, keep: true,
    tick: (h, mark, act) => {
      if (mark.sent !== undefined) return;
      if (h.mine('f_rifle').length >= 4 || h.game.tick - mark.tick >= 45 * SEC) {
        mark.fromId = h.game.nextId;
        mark.sent = h.game.tick;
        act.cmd({ t: 'spawn', seat: 1, type: 't_skitter', n: 4, tx: WAVE_AT[0], ty: WAVE_AT[1], amove: [HOME[0], HOME[1]] });
        if (TEXT.steps[14].say) act.say(TEXT.steps[14].say, 'story');
      }
    },
    test: (h, mark) => mark.sent !== undefined && h.game.tick > mark.sent + 2 && !h.enemyUnits().some((e) => e.id >= mark.fromId),
    hl: (h, mark) => (mark.sent !== undefined ? [{ ring: DEFEND_AT, r: 3 }, { ping: DEFEND_AT }] : [{ ring: DEFEND_AT, r: 3 }]),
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

// ---------------------------------------------------------------- the controller

export function createTutorial({ restore = null } = {}) {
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
    if (d.done && TEXT.steps[n].done) act.say(['varga', TEXT.steps[n].done], 'tip');
    go(n + 1, h);
  }

  function failsafes(h) {
    const g = h.game, pl = h.pl, t = g.tick;
    const eng = h.mine('f_worker');
    if (eng.some((e) => { const k = h.ord(e); return k === 'gather' || k === 'return'; })) S.lastMining = t;
    // a purchase the player cannot pay for, with nobody mining: the loan
    const d = STEPS[S.step];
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

  return {
    get state() { return S; },
    get step() { return S.step; },
    /** Evaluate the current step (about four times a second). Returns { cmds, say, end, step, changed }. */
    update(ctx) {
      out = { cmds: [], say: [], end: null, step: S.step, changed: false };
      const before = S.step;
      if (S.end) { out.end = S.end; return out; }
      const h = helpers(ctx);
      const g = ctx.game;
      // the Command Yard is gone (or the battle somehow lost): a drill, start again
      if ((!h.placed('f_hub').length || (g.over && g.winner !== 0)) && S.step < DEBRIEF_STEP) {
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
        if (g.tick - S.lastFs >= SEC && S.step < DEBRIEF_STEP) { S.lastFs = g.tick; failsafes(h); }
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
      const T = TEXT.steps[n] || {};
      const h = helpers(ctx);
      let text = T.text || '';
      if (n === DEBRIEF_STEP) text = DEBRIEF_WIN.map((l) => l[1]).join(' ');
      return {
        step: n, count: STEP_COUNT, title: T.title || '', text,
        control: ctx.touch ? T.touch || '' : T.mouse || '',
        extra: S.mark.already !== undefined ? TEXT.alreadyDone : (d.extra ? d.extra(h, S.mark) : ''),
        highlights: d.hl ? d.hl(h, S.mark).filter((x) => !x.touch || ctx.touch) : [],
        paused: !!d.paused, canSkip: this.canSkip(ctx), canContinue: !!d.paused, debrief: n === DEBRIEF_STEP ? DEBRIEF_WIN : null,
      };
    },
    save() { return JSON.parse(JSON.stringify(S)); },
    /** For the campaign: the steps not completed and the 7.6 tips that teach them in the first battles. */
    result() {
      const tips = [];
      for (const n of S.skipped) { const k = STEPS[n] && STEPS[n].skill; if (k && !tips.includes(k)) tips.push(k); }
      return { skipped: S.skipped.slice(), tips, ahead: S.ahead, end: S.end };
    },
  };
}
