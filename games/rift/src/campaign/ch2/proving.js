// The Proving (docs/CHAPTER2.md 7.3 battle 0, 11.6 C3): Chapter 2's short drill on the Kettle map, run by the same
// tutorial controller as Kettle Yard (../tutorial.js createTutorial(PROVING)). Pure: no DOM, no clock, no random.
// The battle itself is ch2/setup.js buildBattle(state, { op: 'proving' }) (Fitters, Walkers, an easy vent brood);
// this table only adds the steps: select a Fitter, arm Brace, aim it at the Walkers as a scripted Spitter wave opens
// up (on touch the two-step cast of docs/ADVANCED.md 8.3: place the ring, tap inside it), watch the weld, finish the
// brood. Spitters do not blast, so the cast is a drill and the text says so (C3 review: Brace halves only blasts).
// Text: ch2/story.js PROVING_TEXT. Like Kettle Yard, everything it does to the game goes out as system commands, so a
// resumed battle replays it exactly.
import { TYPES } from '../../sim/data.js';
import { TILE } from '../../sim/math.js';
import { helpers, SEC } from '../tutorial.js';
import { PROVING_TEXT } from './story.js';

export const HOME = [10, 10]; // the Command Yard
export const NEST = [54, 54]; // the brood's Hive Heart
export const WAVE_FROM = [24, 22]; // where the scripted Spitters come out of the ground: in range of the Walkers soon
export const WIN_STEP = 5;
export const DEBRIEF_STEP = 6;
export const WAVE = 4; // Spitters in the scripted wave: enough to scratch the Walkers, so the Fitters have work (C3 review)
export const WAVE_TYPE = 't_spitter';
const WELD_MAX = 40 * SEC; // the Welding step completes on its own after this
const WELD_WATCH = 8 * SEC; // with the wave beaten and no weld seen yet, the step waits this long for one
const NEAR = 12; // tiles: an enemy this close to the Walkers is still part of the fight

const ids = (list) => list.filter(Boolean).map((e) => e.id);
const centre = (list) => {
  if (!list.length) return HOME;
  let x = 0, y = 0;
  for (const e of list) { x += e.x; y += e.y; }
  return [Math.floor(x / list.length / TILE), Math.floor(y / list.length / TILE)];
};
const braceArmed = (h) => { const m = h.ctx.ui && h.ctx.ui.mode; return !!m && m.k === 'cast' && m.ab === 'brace'; };
/** a Brace on its way (a Fitter's cast order) or landed (a unit of yours braced now) */
const braced = (h) => h.game.ents.some((e) => !e.dead && e.owner === 0 && e.braceUntil > h.game.tick);
const casting = (h) => h.mine('f_fitter').some((e) => e.orders && e.orders.some((o) => o.k === 'cast' && o.ab === 'brace'));
const walkers = (h) => h.mine('f_walker');
/** your units that can fight (Walkers, Fitters, anything trained): the failsafe's and step 5's count */
const armed = (h) => h.army().filter((e) => TYPES[e.t].weapon);
const THIN = 3; // fewer armed units than this in the last step: the ore loan below
// Fewer armed units than this in the last step: the word to train first, the panel line, the touch 'train' action and
// the Barracks highlight (C8 review fixes). Measured with the test's bot on this battle (economy on, attack once the
// army reaches N): N 4-6 and 8 lose the Command Yard, 9 to 14 win; the starting squad (2 Walkers, 2 Fitters) is 4.
export const READY = 10;
const ready = (h) => armed(h).length >= READY;

/** The current touch micro-action of a step (a key of PROVING_TEXT.steps[i].now), as tutorial.js touchNow. */
export function provingNow(i, ctx) {
  const h = helpers(ctx);
  const sel = ctx.sel || [];
  const mode = ctx.ui && ctx.ui.mode;
  switch (i) {
    case 2: return h.selType('f_fitter') ? 'arm' : 'select';
    case 3:
      if (!braceArmed(h)) return h.selType('f_fitter') ? 'arm' : 'select';
      return mode.pt ? 'confirm' : 'place';
    case 5: {
      const army = armed(h);
      if (army.length < READY && !(mode && mode.k === 'attack')) return 'train'; // the step's extra line says why
      if (army.some((e) => sel.includes(e))) return mode && mode.k === 'attack' ? 'order' : 'arm';
      return 'army';
    }
    default: return null;
  }
}

/** The steps (fields as tutorial.js STEPS). */
export const PROVING_STEPS = [
  { // 0 The Proving
    paused: true, test: () => false, hl: () => [],
  },
  { // 1 Field Fitters
    skip: true, skill: 'casters',
    test: (h) => h.selType('f_fitter') || braced(h) || casting(h),
    hl: (h) => [{ ents: ids(h.mine('f_fitter')) }],
  },
  { // 2 Brace: armed (Q or the card's button), or already cast
    skip: true, skill: 'casters',
    test: (h) => braceArmed(h) || braced(h) || casting(h),
    hl: (h) => (h.selType('f_fitter') ? [{ key: 'Q' }] : [{ ents: ids(h.mine('f_fitter')) }]),
  },
  { // 3 Aim it: the Spitter wave comes for the Walkers; the step is done when a Brace lands on your units.
    // `keep`: the wave outlives the step, so a return here never sends a second one.
    once: true, keep: true, skill: 'casters',
    tick: (h, mark, act) => {
      if (mark.sent !== undefined) return;
      mark.sent = h.game.tick;
      const at = centre(walkers(h));
      act.cmd({ t: 'spawn', seat: 1, type: WAVE_TYPE, n: WAVE, tx: WAVE_FROM[0], ty: WAVE_FROM[1], amove: at });
      if (PROVING_TEXT.steps[3].say) act.say(PROVING_TEXT.steps[3].say, 'story');
    },
    test: (h) => braced(h),
    hl: (h) => {
      if (braceArmed(h)) { const at = centre(walkers(h)); return [{ ring: at, r: 2 }, { ping: at }]; }
      if (h.selType('f_fitter')) return [{ key: 'Q' }];
      return [{ ents: ids(h.mine('f_fitter')) }];
    },
  },
  { // 4 Welding: the wave beaten (no enemy left near the Walkers) and a weld seen (a Walker's health went up), or the
    // wave beaten and 8 s of watching, or 40 s. `tick` keeps the Walkers' health to see a weld (C3 review: the step
    // used to end before the Fitters had welded anything).
    skip: true,
    tick: (h, mark) => {
      const hp = mark.hp || {};
      for (const e of walkers(h)) { if (hp[e.id] !== undefined && e.hp > hp[e.id]) mark.welded = 1; hp[e.id] = e.hp; }
      mark.hp = hp;
    },
    test: (h, mark) => {
      const t = h.game.tick - mark.tick;
      if (t >= WELD_MAX) return true;
      const at = centre(walkers(h));
      const beaten = t > 2 && !h.enemyUnits().some((e) => Math.max(Math.abs(e.x / TILE - at[0]), Math.abs(e.y / TILE - at[1])) <= NEAR);
      return beaten && (!!mark.welded || t >= WELD_WATCH);
    },
    hl: (h) => [{ ents: ids(walkers(h)) }],
  },
  { // 5 Finish it
    test: (h) => h.game.over && h.game.winner === 0,
    tick: (h, mark, act) => {
      // a squad too small to finish it (the starting squad, or the wave took the Walkers): one word to train first,
      // as the step opens (C8 review); a say only, so a resumed battle replays the same
      if (!mark.thin && !h.game.over && !ready(h)) { mark.thin = 1; mark.thinAt = h.game.tick; act.say(PROVING_TEXT.steps[5].thin, 'story'); }
      if (mark.almost) return;
      if (h.enemyStructures().filter((e) => e.done).length === 1) { mark.almost = 1; if (PROVING_TEXT.steps[5].say) act.say(PROVING_TEXT.steps[5].say, 'story'); }
    },
    extra: (h) => (ready(h) ? '' : PROVING_TEXT.steps[5].few.replace('{n}', READY)),
    hl: (h) => {
      const ui = h.ctx.ui || {};
      if (ui.mode && ui.mode.k === 'attack') return [{ ring: NEST, r: 4 }, { ping: NEST }];
      if (!ready(h)) return [{ ents: ids(h.mine('f_barracks')) }];
      if (h.ctx.touch && provingNow(5, h.ctx) === 'army') return [{ dom: '#armyBtn', touch: true }];
      return [{ ents: ids(h.enemyStructures()) }];
    },
  },
  { // 6 Debrief
    paused: true, test: () => false, hl: () => [],
  },
];
/**
 * The Proving's failsafes: Brace has no energy (a word: it comes back), the Fitters lost before the Welding step (two
 * more), the army broken in the last step with no ore (a grant, as Kettle Yard's).
 */
function provingFailsafes(h, S, act) {
  const g = h.game, t = g.tick;
  const fit = h.mine('f_fitter');
  if ((S.step === 2 || S.step === 3) && fit.length && fit.every((e) => (e.en | 0) < 75) && t - (S.lastEnergy ?? -1e9) >= 20 * SEC) {
    act.say(PROVING_TEXT.failsafe.energy, 'story');
    S.lastEnergy = t;
  }
  if (S.step >= 1 && S.step <= 4 && !fit.length && t - S.lastSpawn >= 20 * SEC) {
    act.cmd({ t: 'spawn', seat: 0, type: 'f_fitter', n: 2, tx: HOME[0] + 3, ty: HOME[1] + 4 });
    act.say(PROVING_TEXT.failsafe.rebuild, 'story');
    S.lastSpawn = t;
  }
  if (S.step === WIN_STEP && armed(h).length < THIN && h.pl.ore < 100 && t - S.lastRebuild >= 30 * SEC) {
    act.cmd({ t: 'grant', seat: 0, ore: 150 });
    // not on the update that played step 5's word to train: two lines from Varga back to back (C8 review note)
    if (!S.mark || S.mark.thinAt !== t) act.say(PROVING_TEXT.failsafe.rebuild, 'story');
    S.lastRebuild = t;
  }
}

/** The Proving's table for createTutorial (fields: tutorial.js KETTLE). */
export const PROVING = Object.freeze({
  id: 'proving', steps: PROVING_STEPS, text: PROVING_TEXT, home: HOME, nest: NEST, winStep: WIN_STEP, debriefStep: DEBRIEF_STEP,
  debrief: PROVING_TEXT.debrief, title: PROVING_TEXT.title, objectives: PROVING_TEXT.objectives,
  // lost: the Command Yard gone, or the battle lost (the brood broke the Landing): a drill, again
  lost: (h) => !h.placed('f_hub').length || (h.game.over && h.game.winner !== 0),
  failsafes: provingFailsafes, touchNow: provingNow, noNudge: [], spot: null, opening: PROVING_TEXT.opening,
  holdBoxFrom: 0, placeSteps: [], // tutorial-ui.js: hold-to-box from the start (no panning lesson); no build step
  avoid: ['modeBar'], // the panel never covers the cast mode bar (tutorial-ui.js)
});
