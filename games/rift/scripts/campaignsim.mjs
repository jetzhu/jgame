// Headless campaign battles for balance work (docs/CAMPAIGN.md 9.1). Not part of CI.
//
//   node scripts/campaignsim.mjs case <system> [--hold a,b,c] [--lost a,b] [--bloom n] [--gather n] [--reserve] [--host]
//        [--relief] [--pact | --war] [--tech w,a] [--wren besieged|saved|fallen] [--battles n] [--turn n]
//        [--defend --garrison g --strike s [--power T|L] [--src id]] [--patient | --both] [--seeds 6 | 1-6 | 3,5,9]
//        [--level easy|standard|hard] [--stand full|casual] [--max 35] [--jobs 3] [-v]
//   node scripts/campaignsim.mjs policy <rush|centre|north|pact|war> [--seeds 6] [--profile better|default|patient]
//        [--relay shut|restored] [--turns 30] [--level hard] [--stand full] [--max 35] [--jobs 3] [--json out.json] [-v]
//   node scripts/campaignsim.mjs odds [row filter] [--battles policy.json] [--seeds 6] [--patient | --default]
//        [--level hard] [--stand full] [--levels] [--max 35] [--jobs 3] [--cache results.jsonl] [--json out.json] [--emit]
//
// --level: the difficulty (docs/CAMPAIGN.md 4.18) of every battle; default hard, the campaign of 9.3. --stand: who plays
// the commander's seat (STANDS below): full, the Normal computer player as it is (the figures of 9.3), or casual, the
// same player slowed down to a person who clicks slowly (9.5). --levels (odds): the rows of LEVEL_ROWS only, judged
// against the targets of the level (LEVEL_TARGETS) instead of 9.2.
//
// case: builds a campaign state (fixtureState in src/campaign/setup.js), calls buildBattle, gives the commander's seat
// to a Normal Forge computer player (the stand-in) and runs the game to the end or to --max game minutes (unfinished
// counts as not won). The battle is lost as soon as the commander's own seat is eliminated, also while an ally fights.
// --patient: the stand-in holds its army until 2:00 after the enemy's first attack ({ first: enemy first + 2400 }).
// --both runs both profiles. Each seed is a campaign seed, so the battle seed differs per run.
//
// policy: plays whole campaigns through rules.js (newCampaign .. decision) with a scripted strategic policy (POLICIES
// below) and decides every battle headless. Each seed is one campaign. --profile better (default) runs the default
// stand-in and, if it does not win, the patient one: the battle is won if either wins (a human can choose, 9.1).
// Prints the route, turns, defeats and the final kit; --json saves every campaign, with each battle met as
// { state, op } so `odds --battles` can measure them.
//
// odds: measures battles across seeds with both stand-in profiles and prints the band of the better profile
// (5-6 of 6 Favourable, 3-4 Even, 1-2 Hard, 0 Desperate; scaled for other seed counts) beside the card's marks.
// Without --battles it measures the variant rows of section 6 and the extra levers of 9.3 (ROWS below) and checks the
// targets of 9.2 (TARGETS). A filter (a regular expression) picks rows by id or name. --cache keeps every game in a
// JSON-lines file and skips games already in it, so a rerun with more seeds only plays the new ones. A cached game is
// keyed by its row and a fingerprint of the battle's kits (kitHash), so after a change to a rule or a table only the
// battles it touched are played again; after a change to the simulation or the computer player, start a new file.
// --emit prints overrides.js entries for battles whose formula is two or more bands from the measured band.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { createGame, step } from '../src/sim/game.js';
import { TYPES } from '../src/sim/data.js';
import { SYSTEMS, SYSTEM_IDS } from '../src/campaign/map.js';
import { buildBattle, fixtureState, clock, num } from '../src/campaign/setup.js';
import {
  newCampaign, finishTutorial, reportFor, legalOps, applyFree, launch, applyResult, enemyPhase, pactBlocked,
  strikeOutcome, canPost, reliefOffer, endings, medal,
} from '../src/campaign/rules.js';

const PATIENT_DELAY = 2400; // 2:00

/**
 * Stand-ins for the commander's seat (9.1, 9.5): aiTune on a Normal Forge computer player.
 *   full    as it is: a decision every 0.5 s, production never idle, retreats when an attack goes badly
 *   casual  a person who clicks slowly: a decision every 1.5 s, army structures and the hub busy about two thirds of
 *           the time, one unit queued at a time, and no retreat (no unit micro). It still scouts nothing, builds the
 *           same opening and attack-moves like the full stand-in.
 */
export const STANDS = {
  full: {},
  casual: { period: 30, prodUp: 65, workUp: 65, retreat: false },
};
const BATTLE_OPS = ['assault', 'relieve', 'defend'];
const WORDS = ['Favourable', 'Even', 'Hard', 'Desperate'];

// ---------------------------------------------------------------- one battle

/**
 * One headless battle with the stand-in in seat 0. `setup` is not modified.
 * Returns { result: 'win' | 'loss' | 'unfinished', ticks, eliminated, keep, battleSeed }.
 */
export function runBattle(setup0, card, { patient = false, max = 35, stand = 'full' } = {}) {
  const setup = structuredClone(setup0);
  setup.players[0].ai = 'normal';
  const tune = { ...STANDS[stand], ...(patient ? { first: card.them.first + PATIENT_DELAY } : {}) };
  if (Object.keys(tune).length) setup.scenario.seats[0].aiTune = tune;
  const g = createGame(setup);
  const keepSeat = setup.scenario.client.keep;
  const hub = keepSeat != null ? g.ents.find((e) => !e.dead && e.owner === keepSeat && TYPES[e.t].tags.includes('hub')) : null;
  const end = max * 1200;
  while (!g.over && g.tick < end && g.players[0].alive) step(g);
  const won = g.over && g.winner === 0 && g.players[0].alive;
  const result = won ? 'win' : g.over || !g.players[0].alive ? 'loss' : 'unfinished';
  const keep = !!(hub && g.ents.some((e) => e.id === hub.id && !e.dead && e.hp > 0));
  return { result, ticks: g.tick, eliminated: !g.players[0].alive, keep, battleSeed: setup.seed };
}

/** the campaign state and operation of a case, from its options */
export function caseBattle(o, seed) {
  const hold = [...o.hold];
  if (o.defend && !hold.includes(o.sys)) hold.push(o.sys);
  const state = fixtureState({
    seed, turn: o.turn, hold, lost: o.lost, bloom: o.bloom, gather: o.gather, stance: o.stance, tech: o.tech, wren: o.wren,
    battles: o.battles, level: o.level, gar: o.defend ? { [o.sys]: o.garrison } : {},
    strikes: o.defend ? [{ power: o.power, src: o.src, tgt: o.sys, S: o.strike }] : [],
  });
  const op = o.defend ? { op: 'defend', sys: o.sys, reserve: o.reserve, relief: o.relief }
    : state.sys[o.sys].owner === 'I' ? { op: 'relieve', sys: o.sys, reserve: o.reserve, relief: o.relief }
      : { op: 'assault', sys: o.sys, reserve: o.reserve, relief: o.relief, host: o.host };
  return { state, op, ...buildBattle(state, op) };
}

/** one case battle (kept for the `case` command and older callers) */
export function runCase(o, seed, patient) {
  const { setup, card } = caseBattle(o, seed);
  const r = runBattle(setup, card, { patient, max: o.max, stand: o.stand });
  return { seed, patient, result: r.result, ticks: r.ticks, battleSeed: r.battleSeed };
}

/** The band of 9.3 for `wins` of `n` games: 1 Favourable .. 4 Desperate (thresholds of 6 games, scaled). */
export function bandOf(wins, n) {
  if (!n) return null;
  const w6 = (wins * 6) / n;
  return w6 >= 4.5 ? 1 : w6 >= 2.5 ? 2 : w6 >= 0.5 ? 3 : 4;
}

// ---------------------------------------------------------------- section 6 and 9.3: the measured rows

const W = ['cinder', 'tallow', 'pale']; // the three western systems
const N = ['cinder', 'tallow', 'brink', 'sunder', 'rootfall']; // the northern systems with the flux fields
const PACT_N = ['cinder', 'brink', 'sunder', 'wren', 'rootfall'];
const A = (sys, more = {}) => ({ op: 'assault', sys, ...more });

/**
 * [id, name, fixture options, operation, doc result]. doc: { d, p, n }: the wins of the default and the patient profile
 * that docs/CAMPAIGN.md reports (section 6 tables and 9.3; measured 2026-12-22 on Hard, after the Hard unit tactics,
 * the faction balance pass and the retune of 9.3; the Deepbriar rows again after Deep Tier M2), of n seeds: 32 or 16
 * where the document has them, else 8.
 * Ids: a row of the variant table of that section (6.5b = second row of 6.5; the retake rows of 6.16 follow its
 * defence rows), or 9.3x for the extra levers of 9.3. An id never changes once results are published under it, so
 * the finale's cap rows keep 9.3d to 9.3f although 6.15 lists them now. Refresh `doc` when the document changes.
 */
export const ROWS = [
  ['6.3a', 'Tallow Drift, turn 1', {}, A('tallow'), { d: 8, p: 8, n: 8 }],
  ['6.3b', 'Tallow Drift after Cinder Step', { hold: ['cinder'] }, A('tallow'), { d: 8, p: 8, n: 8 }],
  ['6.3c', 'Tallow Drift cut off', { hold: ['cinder', 'pale'] }, A('tallow'), { d: 8, p: 8, n: 8 }],
  ['6.4a', 'Cinder Step, turn 1', {}, A('cinder'), { d: 8, p: 8, n: 8 }],
  ['6.4b', 'Cinder Step after Tallow Drift', { hold: ['tallow'] }, A('cinder'), { d: 8, p: 8, n: 8 }],
  ['6.4c', 'Cinder Step third', { hold: ['pale', 'tallow'] }, A('cinder'), { d: 8, p: 8, n: 8 }],
  ['6.5a', 'Pale Ford, turn 1', {}, A('pale'), { d: 18, p: 18, n: 32 }],
  ['6.5b', 'Pale Ford after Cinder Step', { hold: ['cinder'] }, A('pale'), { d: 12, p: 12, n: 16 }],
  ['6.5c', 'Pale Ford after Tallow Drift', { hold: ['tallow'] }, A('pale'), { d: 14, p: 14, n: 16 }],
  ['6.5d', 'Pale Ford third', { hold: ['cinder', 'tallow'] }, A('pale'), { d: 28, p: 29, n: 32 }],
  ['6.6a', 'Wren Hold, second battle', { hold: ['cinder'], battles: 1, turn: 2 }, { op: 'relieve', sys: 'wren' }, { d: 8, p: 8, n: 8 }],
  ['6.6b', 'Wren Hold, later', { hold: ['cinder'], battles: 2, turn: 3 }, { op: 'relieve', sys: 'wren' }, { d: 8, p: 8, n: 8 }],
  ['6.6c', 'Wren Hold, Bloom 1, west held', { hold: W, bloom: 1, battles: 4, turn: 5 }, { op: 'relieve', sys: 'wren' }, { d: 8, p: 8, n: 8 }],
  ['6.6d', 'Wren Hold fallen, Bloom 1', { hold: W, bloom: 1, wren: 'fallen', turn: 7 }, A('wren'), { d: 6, p: 6, n: 8 }],
  ['9.3a', 'Wren Hold relief, Bloom 1, Cinder Step alone', { hold: ['cinder'], bloom: 1, battles: 4, turn: 5 }, { op: 'relieve', sys: 'wren' }, { d: 8, p: 8, n: 8 }],
  ['6.7a', 'Sunder Rock from Wren Hold', { hold: [...W, 'wren'] }, A('sunder'), { d: 8, p: 8, n: 8 }],
  ['6.7b', 'Sunder Rock cut off, Bloom 1', { hold: ['cinder', 'tallow', 'brink', 'rootfall'], bloom: 1 }, A('sunder'), { d: 8, p: 8, n: 8 }],
  ['6.8a', 'Brink thin', { hold: ['cinder'] }, A('brink'), { d: 4, p: 4, n: 8 }],
  ['6.8b', 'Brink thin, Reserve', { hold: ['cinder'] }, A('brink', { reserve: true }), { d: 6, p: 7, n: 8 }],
  ['6.8c', 'Brink with the militia', { hold: ['cinder', 'wren'] }, A('brink'), { d: 8, p: 8, n: 8 }],
  ['6.8d', 'Brink from Cinder Step, west, Bloom 1', { hold: W, bloom: 1 }, A('brink'), { d: 7, p: 7, n: 8 }],
  ['6.8e', 'Brink with the militia, west, Bloom 1', { hold: [...W, 'wren'], bloom: 1 }, A('brink'), { d: 8, p: 8, n: 8 }],
  ['6.8f', 'Brink cut off, Bloom 1', { hold: ['cinder', 'tallow', 'wren', 'sunder', 'rootfall'], bloom: 1 }, A('brink'), { d: 8, p: 8, n: 8 }],
  ['6.9a', 'The Narrows from Pale Ford, Bloom 0', { hold: W }, A('narrows'), { d: 1, p: 1, n: 8 }],
  ['6.9b', 'The Narrows, Bloom 1', { hold: W, bloom: 1 }, A('narrows'), { d: 0, p: 2, n: 8 }],
  ['6.9c', 'The Narrows, Bloom 1, Reserve', { hold: W, bloom: 1 }, A('narrows', { reserve: true }), { d: 1, p: 4, n: 8 }],
  ['6.9d', 'The Narrows, Reserve and Muster yard', { hold: [...W, 'brink'], bloom: 1 }, A('narrows', { reserve: true }), { d: 4, p: 6, n: 8 }],
  ['6.9e', 'The Narrows cut off', { hold: ['cinder', 'brink', 'rootfall', 'gate'], bloom: 1 }, A('narrows'), { d: 6, p: 7, n: 8 }],
  ['6.10a', 'Glass Verge, first strike', { hold: W }, A('glass'), { d: 5, p: 2, n: 8 }],
  ['6.10b', 'Glass Verge, Reserve', { hold: W }, A('glass', { reserve: true }), { d: 8, p: 8, n: 8 }],
  ['6.10c', 'Glass Verge from Tallow and The Narrows', { hold: [...W, 'narrows', 'brink'] }, A('glass'), { d: 7, p: 8, n: 8 }],
  ['6.10d', 'Glass Verge cut off', { hold: [...W, 'narrows', 'brink', 'gate', 'chime', 'rootfall'], stance: 'war', tech: { w: 0, a: 1 } }, A('glass'), { d: 8, p: 8, n: 8 }],
  ['6.11a', 'Lantern Shoal cut off', { hold: [...W, 'brink', 'glass', 'chime'], stance: 'war', tech: { w: 1, a: 1 } }, A('shoal'), { d: 8, p: 8, n: 8 }],
  ['6.12a', 'Rootfall north rush, Bloom 0', { hold: ['cinder', 'brink'] }, A('rootfall'), { d: 1, p: 1, n: 8 }],
  ['6.12b', 'Rootfall north rush, Reserve', { hold: ['cinder', 'brink'] }, A('rootfall', { reserve: true }), { d: 8, p: 8, n: 8 }],
  ['6.12c', 'Rootfall from Brink, west, Bloom 1', { hold: [...W, 'brink'], bloom: 1 }, A('rootfall'), { d: 0, p: 0, n: 8 }],
  ['6.12d', 'Rootfall from Brink, west, Bloom 1, Reserve', { hold: [...W, 'brink'], bloom: 1 }, A('rootfall', { reserve: true }), { d: 8, p: 8, n: 8 }],
  ['6.12e', 'Rootfall balanced, Bloom 1', { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 1 }, A('rootfall'), { d: 12, p: 12, n: 16 }],
  ['6.12f', 'Rootfall balanced, Bloom 2', { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 2 }, A('rootfall'), { d: 2, p: 2, n: 16 }],
  ['6.12g', 'Rootfall balanced, Bloom 3', { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 3 }, A('rootfall'), { d: 0, p: 0, n: 16 }],
  ['6.12h', 'Rootfall balanced, Bloom 3, Reserve', { hold: [...W, 'wren', 'brink', 'sunder'], bloom: 3 }, A('rootfall', { reserve: true }), { d: 15, p: 16, n: 16 }],
  ['6.12i', 'Rootfall from Marrow Gate, Bloom 2', { hold: [...W, 'narrows', 'gate'], bloom: 2 }, A('rootfall'), { d: 0, p: 0, n: 8 }],
  ['6.12j', 'Rootfall from Marrow Gate, Bloom 2, Reserve', { hold: [...W, 'narrows', 'gate'], bloom: 2 }, A('rootfall', { reserve: true }), { d: 4, p: 4, n: 8 }],
  ['6.12k', 'Rootfall from Marrow Gate and Brink, Bloom 2', { hold: [...W, 'narrows', 'gate', 'brink'], bloom: 2 }, A('rootfall'), { d: 1, p: 1, n: 8 }],
  ['6.13a', 'Marrow Gate from Rootfall, Bloom 1', { hold: N, bloom: 1 }, A('gate'), { d: 0, p: 0, n: 8 }],
  ['6.13b', 'Marrow Gate from Rootfall, Reserve', { hold: N, bloom: 1 }, A('gate', { reserve: true }), { d: 0, p: 7, n: 8 }],
  ['6.13c', 'Marrow Gate from Rootfall and The Narrows', { hold: [...N, 'pale', 'narrows'], bloom: 1 }, A('gate'), { d: 1, p: 7, n: 8 }],
  ['6.13d', 'Marrow Gate from Rootfall and The Narrows, Reserve', { hold: [...N, 'pale', 'narrows'], bloom: 1 }, A('gate', { reserve: true }), { d: 5, p: 8, n: 8 }],
  ['6.13e', 'Marrow Gate from The Narrows alone', { hold: [...W, 'narrows'], bloom: 1 }, A('gate'), { d: 0, p: 1, n: 16 }],
  ['6.13f', 'Marrow Gate from The Narrows, Reserve', { hold: [...W, 'narrows'], bloom: 1 }, A('gate', { reserve: true }), { d: 0, p: 4, n: 16 }],
  ['6.13g', 'Marrow Gate, Pact host', { hold: PACT_N, bloom: 1, stance: 'pact' }, A('gate', { host: true }), { d: 6, p: 8, n: 8 }],
  ['9.3b', 'Marrow Gate, Pact, no host', { hold: PACT_N, bloom: 1, stance: 'pact' }, A('gate'), { d: 0, p: 1, n: 8 }],
  ['6.14a', 'Chime Deep', { hold: [...W, 'narrows', 'glass', 'gate', 'brink', 'rootfall'], stance: 'war', tech: { w: 1, a: 0 } }, A('chime'), { d: 5, p: 7, n: 16 }],
  ['9.3c', 'Chime Deep, Reserve', { hold: [...W, 'narrows', 'glass', 'gate', 'brink', 'rootfall'], stance: 'war', tech: { w: 1, a: 0 } }, A('chime', { reserve: true }), { d: 0, p: 14, n: 16 }],
  ['6.15a', 'Deepbriar north rush', { hold: ['cinder', 'brink', 'rootfall'], bloom: 1, gather: 0 }, A('deepbriar'), { d: 0, p: 0, n: 8 }],
  ['6.15b', 'Deepbriar one door', { hold: N, bloom: 1, gather: 0 }, A('deepbriar'), { d: 0, p: 0, n: 8 }],
  ['6.15c', 'Deepbriar one door, Reserve', { hold: N, bloom: 1, gather: 0 }, A('deepbriar', { reserve: true }), { d: 4, p: 3, n: 8 }],
  ['6.15d', 'Deepbriar two doors', { hold: [...N, 'gate'], bloom: 1, gather: 0 }, A('deepbriar'), { d: 31, p: 31, n: 32 }],
  ['6.15e', 'Deepbriar two doors, Gathering 1', { hold: [...N, 'gate'], bloom: 1, gather: 1 }, A('deepbriar'), { d: 21, p: 21, n: 32 }],
  ['6.15f', 'Deepbriar two doors, Gathering 2', { hold: [...N, 'gate'], bloom: 1, gather: 2 }, A('deepbriar'), { d: 16, p: 16, n: 32 }],
  ['9.3d', 'Deepbriar two doors, Gathering 3 (cap)', { hold: [...N, 'gate'], bloom: 1, gather: 3 }, A('deepbriar'), { d: 5, p: 4, n: 32 }],
  ['6.15g', 'Deepbriar two doors, Reserve', { hold: [...N, 'gate'], bloom: 1, gather: 0 }, A('deepbriar', { reserve: true }), { d: 9, p: 11, n: 16 }],
  ['6.15h', 'Deepbriar two doors, Reserve, Gathering 1', { hold: [...N, 'gate'], bloom: 1, gather: 1 }, A('deepbriar', { reserve: true }), { d: 16, p: 12, n: 16 }],
  ['6.15i', 'Deepbriar two doors, Reserve, Gathering 2', { hold: [...N, 'gate'], bloom: 1, gather: 2 }, A('deepbriar', { reserve: true }), { d: 28, p: 23, n: 32 }],
  ['9.3e', 'Deepbriar two doors, Reserve, Gathering 3 (cap)', { hold: [...N, 'gate'], bloom: 1, gather: 3 }, A('deepbriar', { reserve: true }), { d: 22, p: 24, n: 32 }],
  ['9.3f', 'Deepbriar two doors, relief, Gathering 3 (cap)', { hold: [...N, 'gate'], bloom: 1, gather: 3 }, A('deepbriar', { relief: true }), { d: 9, p: 12, n: 16 }],
  ['6.15j', 'Deepbriar Pact host', { hold: PACT_N, bloom: 1, gather: 0, stance: 'pact' }, A('deepbriar', { host: true }), { d: 6, p: 6, n: 8 }],
  ['6.15k', 'Deepbriar Pact host, Gathering 2', { hold: PACT_N, bloom: 1, gather: 2, stance: 'pact' }, A('deepbriar', { host: true }), { d: 4, p: 5, n: 8 }],
  ['6.15l', 'Deepbriar Pact host, Reserve', { hold: PACT_N, bloom: 1, gather: 0, stance: 'pact' }, A('deepbriar', { host: true, reserve: true }), { d: 4, p: 7, n: 8 }],
  ['6.15m', 'Deepbriar Pact and Marrow Gate, host', { hold: [...PACT_N, 'gate'], bloom: 1, gather: 0, stance: 'pact' }, A('deepbriar', { host: true }), { d: 7, p: 8, n: 8 }],
  ['6.15n', 'Deepbriar war', { hold: [...N, 'pale', 'glass', 'chime', 'shoal'], bloom: 2, gather: 1, stance: 'war', tech: { w: 1, a: 1 } }, A('deepbriar'), { d: 5, p: 5, n: 8 }],
  ['6.15o', 'Deepbriar without Rootfall', { hold: [...W, 'narrows', 'gate'], bloom: 2 }, A('deepbriar'), { d: 0, p: 0, n: 8 }],
  ['6.15p', 'Deepbriar without Rootfall, Reserve', { hold: [...W, 'narrows', 'gate'], bloom: 2 }, A('deepbriar', { reserve: true }), { d: 4, p: 4, n: 8 }],
  ['9.3g', 'Deepbriar without Rootfall, Pact host', { hold: ['cinder', 'pale', 'narrows', 'gate'], bloom: 2, stance: 'pact' }, A('deepbriar', { host: true }), { d: 2, p: 2, n: 8 }],
  ['6.16a', 'Defence: Cinder Step, Garrison 1, strength 2', { hold: ['cinder', 'tallow'], bloom: 1, strikes: [{ src: 'brink', tgt: 'cinder', S: 2 }] }, { op: 'defend', sys: 'cinder' }, { d: 8, p: 8, n: 8 }],
  ['6.16b', 'Defence: Cinder Step, Garrison 0', { hold: ['cinder', 'tallow'], bloom: 1, gar: { cinder: 0 }, strikes: [{ src: 'brink', tgt: 'cinder', S: 2 }] }, { op: 'defend', sys: 'cinder' }, { d: 6, p: 6, n: 8 }],
  ['6.16c', 'Defence: Tallow Drift alone, Garrison 0, strength 1 (override)', { hold: ['tallow'], gar: { tallow: 0 }, strikes: [{ src: 'pale', tgt: 'tallow', S: 1 }] }, { op: 'defend', sys: 'tallow' }, { d: 0, p: 0, n: 8 }],
  ['6.16d', 'Defence: Tallow Drift alone, Garrison 0, strength 2', { hold: ['tallow'], bloom: 1, gar: { tallow: 0 }, strikes: [{ src: 'pale', tgt: 'tallow', S: 2 }] }, { op: 'defend', sys: 'tallow' }, { d: 0, p: 0, n: 8 }],
  ['6.16e', 'Defence: Pale Ford, Garrison 1, strength 3', { hold: ['pale', 'tallow'], bloom: 2, strikes: [{ src: 'narrows', tgt: 'pale', S: 3 }] }, { op: 'defend', sys: 'pale' }, { d: 1, p: 1, n: 8 }],
  ['6.16f', 'Defence: Pale Ford, Garrison 0', { hold: ['pale', 'tallow'], bloom: 2, gar: { pale: 0 }, strikes: [{ src: 'narrows', tgt: 'pale', S: 3 }] }, { op: 'defend', sys: 'pale' }, { d: 0, p: 0, n: 8 }],
  ['6.16g', 'Defence: Brink, Garrison 1, strength 3', { hold: [...W, 'wren', 'sunder', 'brink'], wren: 'fallen', bloom: 2, strikes: [{ src: 'rootfall', tgt: 'brink', S: 3 }] }, { op: 'defend', sys: 'brink' }, { d: 8, p: 8, n: 8 }],
  ['6.16h', 'Defence: Brink, Garrison 0', { hold: [...W, 'wren', 'sunder', 'brink'], wren: 'fallen', bloom: 2, gar: { brink: 0 }, strikes: [{ src: 'rootfall', tgt: 'brink', S: 3 }] }, { op: 'defend', sys: 'brink' }, { d: 8, p: 8, n: 8 }],
  ['6.16i', 'Defence: Tallow Drift, Accord strike', { hold: ['tallow', 'cinder', 'pale'], stance: 'war', strikes: [{ power: 'L', src: 'glass', tgt: 'tallow', S: 2 }] }, { op: 'defend', sys: 'tallow' }, { d: 8, p: 8, n: 8 }],
  ['6.16j', 'Retake Cinder Step from Anchor, Bloom 1 (override)', { lost: ['cinder'], bloom: 1 }, A('cinder'), { d: 0, p: 0, n: 8 }],
  ['6.16k', 'Retake Cinder Step with relief, Bloom 1', { lost: ['cinder'], bloom: 1 }, A('cinder', { relief: true }), { d: 8, p: 8, n: 8 }],
  ['6.16l', 'Retake Cinder Step from Anchor and Pale Ford, Bloom 1', { hold: ['pale', 'tallow'], lost: ['cinder'], bloom: 1 }, A('cinder'), { d: 5, p: 5, n: 8 }],
  ['6.16m', 'Retake Cinder Step from Anchor, Tallow Drift held, Bloom 1', { hold: ['tallow'], lost: ['cinder'], bloom: 1 }, A('cinder'), { d: 1, p: 1, n: 32 }],
  ['6.16n', 'Retake Cinder Step, Tallow Drift held, Reserve, Bloom 1', { hold: ['tallow'], lost: ['cinder'], bloom: 1 }, A('cinder', { reserve: true }), { d: 19, p: 19, n: 32 }],
  ['6.16o', 'Retake Cinder Step from Anchor, Bloom 0', { lost: ['cinder'] }, A('cinder'), { d: 4, p: 4, n: 8 }],
  ['6.16p', 'Retake Cinder Step with relief, Bloom 0', { lost: ['cinder'] }, A('cinder', { relief: true }), { d: 8, p: 8, n: 8 }],
  ['6.16q', 'Retake Cinder Step from Anchor and Pale Ford, Bloom 0', { hold: ['pale', 'tallow'], lost: ['cinder'] }, A('cinder'), { d: 6, p: 6, n: 8 }],
  ['9.3h', 'Tallow Drift as an Organised Camp, from Anchor (Command)', { lost: ['tallow'] }, A('tallow'), { d: 7, p: 7, n: 8 }],
  ['9.3i', 'Tallow Drift as an Organised Camp, from Anchor, Bloom 1', { lost: ['tallow'], bloom: 1 }, A('tallow'), { d: 5, p: 5, n: 8 }],
].map(([id, name, opts, op, doc]) => ({ id, name, opts, op, doc }));

/** a row's (or a policy battle's) state for one seed */
function specState(spec, seed) {
  const lv = spec.level ? { level: spec.level } : {};
  if (spec.state) return { ...structuredClone(spec.state), seed, ...lv };
  return fixtureState({ ...spec.opts, seed, ...lv });
}
function specBattle(spec, seed) {
  const state = specState(spec, seed);
  return { state, ...buildBattle(state, spec.op) };
}

/**
 * A fingerprint of a battle's kits (map, seats, computer levels and tuning): part of the cache key of `odds`, so a
 * change to a rule or a table replays exactly the battles it touches. The battle seed is left out.
 */
export function kitHash(setup) {
  const text = JSON.stringify([setup.map, setup.players.map((p) => [p.faction, p.team, p.ai]), setup.scenario.seats]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Targets of 9.2. Each has the rows it judges; `row` is the row its pass/fail is reported on (the last of `rows`
 * unless given). best(id) = wins of the better profile, scaled to 6 games.
 */
export const TARGETS = [
  { what: 'gentle turn-1 target: 6 of 6', rows: ['6.3a'], ok: (b) => b('6.3a') >= 6 },
  { what: 'gentle turn-1 target: 6 of 6', rows: ['6.4a'], ok: (b) => b('6.4a') >= 6 },
  { what: 'Pale Ford turn 1: 3 or 4 of 6', rows: ['6.5a'], ok: (b) => b('6.5a') >= 3 && b('6.5a') <= 4 },
  ...[['6.5a', '6.5d'], ['6.8a', '6.8c'], ['6.12c', '6.12e'], ['6.13a', '6.13c'], ['6.16j', '6.16l']].map(([one, more]) => ({
    what: `more sides: at least 3 wins better than ${one}`, rows: [one, more], ok: (b) => b(more) - b(one) >= 3,
  })),
  ...['6.3c', '6.7b', '6.8f', '6.9e', '6.10d', '6.11a'].map((id) => ({ what: 'cut off: at least 5 of 6', rows: [id], ok: (b) => b(id) >= 5 })),
  ...[['6.12a', '6.12b'], ['6.12c', '6.12d'], ['6.13a', '6.13b'], ['6.13e', '6.13f'], ['6.15e', '6.15h'], ['6.15f', '6.15i'], ['9.3d', '9.3e']].map(([base, res]) => ({
    what: `Reserve on a Hard battle: at least 3 wins better than ${base}`, rows: [base, res], ok: (b) => b(res) - b(base) >= 3, hardOnly: base,
  })),
  { what: 'Bloom 2 at Rootfall visibly worse than Bloom 1 (2+ fewer wins)', rows: ['6.12e', '6.12f'], ok: (b) => b('6.12e') - b('6.12f') >= 2 },
  { what: 'Bloom 3 at Rootfall visibly worse than Bloom 1 (2+ fewer wins)', rows: ['6.12e', '6.12g'], ok: (b) => b('6.12e') - b('6.12g') >= 2 },
  { what: 'Bloom 3 at Rootfall winnable again with a Reserve (3+)', rows: ['6.12g', '6.12h'], ok: (b) => b('6.12h') >= 3 },
  { what: "rusher's finale: 0 or 1 of 6", rows: ['6.15a'], ok: (b) => b('6.15a') <= 1 },
  { what: "rusher's finale (one door): 0 or 1 of 6", rows: ['6.15b'], ok: (b) => b('6.15b') <= 1 },
  { what: 'two doors, no Reserve, Gathering 0: 5 of 6', rows: ['6.15d'], ok: (b) => b('6.15d') >= 5 },
  { what: 'two doors, Gathering 1: between (2-4), not above Gathering 0', rows: ['6.15d', '6.15e'], ok: (b) => b('6.15e') >= 2 && b('6.15e') <= 4 && b('6.15e') <= b('6.15d') },
  { what: 'two doors, Gathering 2: between (1-3), not above Gathering 1', rows: ['6.15e', '6.15f'], ok: (b) => b('6.15f') >= 1 && b('6.15f') <= 3 && b('6.15f') <= b('6.15e') },
  { what: 'two doors, Gathering 3 (cap): down to about 1 (0-2)', rows: ['6.15f', '9.3d'], ok: (b) => b('9.3d') <= 2 && b('9.3d') <= b('6.15f') },
  // 9.3 exception 2: a Reserve or relief wins the capped finale far more often than "about 3"; what is kept is the floor
  { what: 'finale at the cap with a Reserve: at least 3 of 6, never hopeless', rows: ['9.3e'], ok: (b) => b('9.3e') >= 3 },
  { what: 'finale at the cap with relief: at least 3 of 6, never hopeless', rows: ['9.3f'], ok: (b) => b('9.3f') >= 3 },
  ...['6.16a', '6.16g', '6.16i'].map((id) => ({ what: 'defence at Garrison 1+ behind a full kit: 5+', rows: [id], ok: (b) => b(id) >= 5 })),
  ...['6.16c', '6.16d', '6.16f'].map((id) => ({ what: 'defence at Garrison 0, thin kit: 0 or 1, marked Desperate', rows: [id], ok: (b, m) => b(id) <= 1 && m(id) === 4 })),
  // retaking is measured at Bloom 1: a strike cannot take a system before the end of turn 5 (4.9). 9.3 exception 3
  { what: 'retaking from Anchor with nothing else held: 0 or 1 of 6, and marked Desperate', rows: ['6.16j'], ok: (b, m) => b('6.16j') <= 1 && m('6.16j') === 4 },
  { what: 'retaking from one side with a site behind you: 1 or 2 of 6', rows: ['6.16m'], ok: (b) => b('6.16m') >= 1 && b('6.16m') <= 2 },
  { what: 'retaking with relief: 5+', rows: ['6.16k'], ok: (b) => b('6.16k') >= 5 },
];

// ---------------------------------------------------------------- 9.5: the levels against the casual stand-in

/**
 * The rows every difficulty level is measured on (9.5): the battles of the campaign's main roads, from the first
 * turn to each door of the finale, and two defences. Measured with --levels --level L --stand casual.
 */
export const LEVEL_ROWS = [
  '6.3a', '6.4a', '6.5a', '6.5d', '6.6a', '6.7a', '6.8c', '6.8d', '6.9d', '6.10a', '6.12c', '6.12e', '6.12f', '6.13a', '6.13c',
  '6.14a', '6.15d', '6.15e', '6.15f', '9.3d', '6.15g', '6.15j', '6.16a', '6.16g',
];
const FINALE = ['6.15d', '6.15e', '6.15f', '9.3d'];

/** Targets of 9.2 for the casual stand-in (better profile, scaled to 6), per level. Same shape as TARGETS. */
const NOT_FINALE = LEVEL_ROWS.filter((id) => !FINALE.includes(id));
export const LEVEL_TARGETS = {
  easy: LEVEL_ROWS.map((id) => ({ what: 'Easy: the casual stand-in wins about 5 of 6 or better', rows: [id], ok: (b) => b(id) >= 4.5 })),
  standard: [
    // "wins most battles": 3 of 6 or better on all but two of the 20 roads; no road below the Hard band
    { what: 'Standard: the casual stand-in wins most battles (3 of 6 or better on 18 of the 20 roads)', rows: NOT_FINALE,
      ok: (b) => NOT_FINALE.filter((id) => b(id) >= 3).length >= NOT_FINALE.length - 2 },
    ...NOT_FINALE.map((id) => ({ what: 'Standard: no road is Desperate for the casual stand-in (0.5 of 6 or better)', rows: [id], ok: (b) => b(id) >= 0.5 })),
    ...FINALE.map((id) => ({ what: 'Standard: the finale is a real fight (about half: 2 to 4.5 of 6)', rows: [id], ok: (b) => b(id) >= 2 && b(id) <= 4.5 })),
  ],
};

/**
 * The casual stand-in's results of 9.5, per level and row ({ d, p, n }: wins of the default and the patient profile of
 * n seeds; 16 on the finale and the fortresses, 32 where a row sat on a target's edge; Standard 16 throughout). Measured
 * 2026-12-22 after the faction balance pass and the retune of 9.3. Shown as the doc column of `odds --levels`; the test
 * checks that they meet LEVEL_TARGETS. Refresh with the document.
 */
export const LEVEL_DOC = {
  easy: {
    '6.3a': { d: 8, p: 8 }, '6.4a': { d: 8, p: 8 }, '6.5a': { d: 8, p: 8 }, '6.5d': { d: 8, p: 8 },
    '6.6a': { d: 8, p: 8 }, '6.7a': { d: 8, p: 8 }, '6.8c': { d: 8, p: 8 }, '6.8d': { d: 8, p: 8 },
    '6.9d': { d: 8, p: 8 }, '6.10a': { d: 8, p: 8 }, '6.12c': { d: 28, p: 30, n: 32 }, '6.12e': { d: 8, p: 8 },
    '6.12f': { d: 8, p: 8 }, '6.13a': { d: 16, p: 16, n: 16 }, '6.13c': { d: 16, p: 16, n: 16 },
    '6.14a': { d: 21, p: 28, n: 32 }, '6.15d': { d: 13, p: 15, n: 16 }, '6.15e': { d: 13, p: 15, n: 16 },
    '6.15f': { d: 13, p: 15, n: 16 }, '9.3d': { d: 13, p: 15, n: 16 }, '6.15g': { d: 6, p: 16, n: 16 },
    '6.15j': { d: 15, p: 16, n: 16 }, '6.16a': { d: 8, p: 8 }, '6.16g': { d: 8, p: 8 },
  },
  standard: {
    '6.3a': { d: 16, p: 16, n: 16 }, '6.4a': { d: 16, p: 16, n: 16 }, '6.5a': { d: 9, p: 8, n: 16 },
    '6.5d': { d: 14, p: 14, n: 16 }, '6.6a': { d: 16, p: 16, n: 16 }, '6.7a': { d: 16, p: 16, n: 16 },
    '6.8c': { d: 13, p: 15, n: 16 }, '6.8d': { d: 13, p: 13, n: 16 }, '6.9d': { d: 3, p: 15, n: 16 },
    '6.10a': { d: 10, p: 12, n: 16 }, '6.12c': { d: 4, p: 4, n: 32 }, '6.12e': { d: 15, p: 15, n: 16 },
    '6.12f': { d: 12, p: 13, n: 16 }, '6.13a': { d: 8, p: 8, n: 16 }, '6.13c': { d: 2, p: 12, n: 16 },
    '6.14a': { d: 7, p: 4, n: 32 }, '6.15d': { d: 9, p: 8, n: 16 }, '6.15e': { d: 6, p: 6, n: 16 },
    '6.15f': { d: 6, p: 6, n: 16 }, '9.3d': { d: 6, p: 6, n: 16 }, '6.15g': { d: 9, p: 10, n: 16 },
    '6.15j': { d: 11, p: 11, n: 16 }, '6.16a': { d: 9, p: 9, n: 16 }, '6.16g': { d: 16, p: 16, n: 16 },
  },
};

// ---------------------------------------------------------------- whole-campaign policies

/**
 * Scripted strategic policies (9.1). Each turn, in order:
 *   1. sign the Pact (pact: from turn signTurn, as soon as it is offered);
 *   2. the route target: the first system of `route` that is not yours and has a legal assault or relief;
 *   3. a strike that will fall: post Reserves if enough are left (one is kept when the route battle is marked Hard
 *      or worse), otherwise Defend it, except when the route target is Deepbriar (a win ends the campaign);
 *   4. otherwise the route battle, with a Reserve when it is marked Hard or worse, at Deepbriar, or when two are in
 *      hand and it is marked Even; relief whenever it is offered; the host where it can be called (pact);
 *   5. nothing to do: Fortify the weakest system, or Stand by.
 * A lost assault is retried; a lost system that is on the route is retaken. The relay is answered with `relay`.
 */
export const POLICIES = {
  rush: { route: ['cinder', 'brink', 'rootfall', 'deepbriar'], relay: 'restored' },
  centre: { route: ['pale', 'narrows', 'gate', 'deepbriar'], relay: 'restored' },
  north: { route: ['tallow', 'cinder', 'wren', 'brink', 'sunder', 'rootfall', 'gate', 'deepbriar'], relay: 'shut' },
  pact: { route: ['tallow', 'cinder', 'wren', 'brink', 'sunder', 'rootfall', 'deepbriar'], relay: 'shut', signTurn: 6, host: true },
  war: { route: ['tallow', 'cinder', 'pale', 'wren', 'brink', 'sunder', 'narrows', 'glass', 'rootfall', 'gate', 'chime', 'shoal', 'deepbriar'], relay: 'shut' },
};

const marksOf = (s, op) => buildBattle(s, op).card.threat.marks;

/** The route target's legal operation, or null. */
export function routeOp(s, pol) {
  const ops = legalOps(s);
  for (const id of pol.route) {
    if (s.sys[id].owner === 'P') continue;
    const o = ops.find((l) => l.sys === id && (l.op === 'assault' || l.op === 'relieve'));
    if (o) return o;
  }
  return null;
}

/**
 * The policy's free actions and operation for this turn (phase 'orders'). Returns { state, op, why }.
 * `op` has its toggles set (reserve, host, relief) and is legal in the returned state.
 */
export function policyTurn(state, pol) {
  let s = state;
  if (pol.signTurn && s.turn >= pol.signTurn && !pactBlocked(s)) s = applyFree(s, { a: 'sign' }).state;
  const target = routeOp(s, pol);
  const tMarks = target ? marksOf(s, { op: target.op, sys: target.sys }) : 0;
  const keep = tMarks >= 3 ? 1 : 0;
  for (const k of s.pending.strikes) {
    if (k.done || s.sys[k.tgt].owner !== 'P' || strikeOutcome(s, k) !== 'fall') continue;
    const need = k.S - s.sys[k.tgt].gar;
    if (need > s.reserves - keep) continue;
    for (let i = 0; i < need && canPost(s, k.tgt); i++) s = applyFree(s, { a: 'post', sys: k.tgt }).state;
  }
  const relief = !!reliefOffer(s);
  const ops = legalOps(s);
  const falling = s.pending.strikes.filter((k) => !k.done && s.sys[k.tgt].owner === 'P' && strikeOutcome(s, k) === 'fall');
  if (falling.length && !(target && target.sys === 'deepbriar' && tMarks <= 2)) {
    const d = ops.find((o) => o.op === 'defend' && o.sys === falling[0].tgt);
    if (d) {
      const m = marksOf(s, { op: 'defend', sys: d.sys });
      return { state: s, op: { op: 'defend', sys: d.sys, reserve: m >= 3 && s.reserves > 0, relief }, why: 'strike' };
    }
  }
  if (target) {
    const reserve = s.reserves > 0 && (target.sys === 'deepbriar' || tMarks >= 3 || (tMarks === 2 && s.reserves >= 2));
    return { state: s, op: { op: target.op, sys: target.sys, reserve, host: !!(pol.host && target.can.host), relief }, why: 'route' };
  }
  const fort = ops.filter((o) => o.op === 'fortify').sort((a, b) => s.sys[a.sys].gar - s.sys[b.sys].gar)[0];
  return { state: s, op: fort ? { op: 'fortify', sys: fort.sys } : { op: 'standby' }, why: 'idle' };
}

/** Decide one campaign battle with the stand-in: 'better' tries the default profile, then the patient one. */
function decide(setup, card, profile, max, stand) {
  const tries = profile === 'better' ? [false, true] : [profile === 'patient'];
  let r = null;
  for (const patient of tries) {
    r = { ...runBattle(setup, card, { patient, max, stand }), patient };
    if (r.result === 'win') break;
  }
  return r;
}

/** Play one whole campaign. Returns { policy, seed, finished, turns, log, battles, final }. */
export function playCampaign(name, seed, { profile = 'better', relay = null, turns = 30, max = 35, level = 'hard', stand = 'full' } = {}) {
  const pol = { ...POLICIES[name], ...(relay ? { relay } : {}) };
  let s = finishTutorial(newCampaign(seed, { level })).state;
  let prev = [];
  const log = [];
  const battles = [];
  while (s.turn <= turns) {
    const rep = reportFor(s, prev);
    s = { ...rep.state, phase: 'orders' };
    const t = policyTurn(s, pol);
    s = t.state;
    const entry = { turn: s.turn, op: t.op.op, sys: t.op.sys || null, why: t.why };
    if (BATTLE_OPS.includes(t.op.op)) {
      const pre = s;
      const L = launch(s, t.op);
      s = L.state;
      const r = decide(L.setup, L.card, profile, max, stand);
      Object.assign(entry, {
        reserve: !!t.op.reserve, host: !!t.op.host, relief: !!t.op.relief, marks: L.card.threat.marks,
        you: L.card.you.strength, them: L.card.them.strength, result: r.result, ticks: r.ticks, patient: r.patient,
      });
      battles.push({ turn: pre.turn, op: { op: t.op.op, sys: t.op.sys, reserve: !!t.op.reserve, host: !!t.op.host, relief: !!t.op.relief }, state: pre, marks: L.card.threat.marks, won: r.result === 'win' });
      s = applyResult(s, { won: r.result === 'win', ticks: r.ticks, eliminated: r.eliminated, keep: r.keep }).state;
      if (s.flags.relayPending) { s = applyFree(s, { a: 'relay', choice: pol.relay }).state; entry.relay = pol.relay; }
    } else {
      s = launch(s, t.op).state;
    }
    log.push(entry);
    if (s.phase === 'decision') {
      const ends = endings(s);
      s = applyFree(s, { a: 'decide', ending: ends.includes('closing') ? 'closing' : ends.includes('watch') ? 'watch' : 'well' }).state;
      break;
    }
    const e = enemyPhase(s);
    s = e.state;
    prev = e.events;
    for (const ev of prev) if (ev.k === 'strike' && (ev.outcome === 'fallen')) log.push({ turn: s.turn - 1, lost: ev.tgt, power: ev.power });
  }
  const finished = s.phase === 'done';
  const own = SYSTEM_IDS.filter((id) => s.sys[id].owner === 'P');
  return {
    policy: name, seed, finished, turns: finished ? s.record.finalTurn : s.turn - 1, log, battles,
    final: {
      battles: s.record.battles, defeats: s.record.defeats, reliefs: s.record.reliefs, reserves: s.reserves, favour: s.favour,
      tech: s.tech, bloom: s.bloom.level, gather: s.gather, stance: s.accord.stance, relay: s.relay, ending: s.flags.ending,
      wren: s.flags.wren, own, medal: finished ? medal(s).medal : null, level: s.level,
    },
  };
}

// ---------------------------------------------------------------- workers

/** A pool of `jobs` workers; each task is posted to a free one. */
async function pool(tasks, jobs, data, onResult) {
  const n = Math.max(1, Math.min(jobs, tasks.length));
  if (!tasks.length) return;
  let next = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: data });
    const feed = () => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate().then(resolve); };
    w.on('message', (r) => { onResult(r); feed(); });
    w.on('error', reject);
    feed();
  })));
}

function work(data, t) {
  if (data.kind === 'case') return runCase(data.o, t.seed, t.patient);
  if (data.kind === 'policy') return playCampaign(t.policy, t.seed, data.opt);
  const spec = data.specs[t.i];
  const { setup, card } = specBattle(spec, t.seed);
  const r = runBattle(setup, card, { patient: t.patient, max: data.max, stand: data.stand });
  return { key: t.key, i: t.i, seed: t.seed, patient: t.patient, result: r.result, ticks: r.ticks, battleSeed: r.battleSeed };
}

// ---------------------------------------------------------------- command line

function argTools(argv) {
  const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; };
  const flag = (name) => argv.includes(`--${name}`);
  const list = (name) => (opt(name, '') || '').split(',').filter(Boolean);
  const seeds = (def) => {
    const a = String(opt('seeds', def));
    return a.includes(',') ? a.split(',').map(Number)
      : a.includes('-') ? (([x, y]) => Array.from({ length: y - x + 1 }, (_, i) => x + i))(a.split('-').map(Number))
        : Array.from({ length: Number(a) }, (_, i) => i + 1);
  };
  const jobs = () => Number(opt('jobs', Math.min(3, availableParallelism())));
  return { opt, flag, list, seeds, jobs };
}

function parseCase(argv) {
  const { opt, flag, list, seeds, jobs } = argTools(argv);
  const sys = argv[1];
  if (!SYSTEMS[sys]) usage();
  for (const id of [...list('hold'), ...list('lost')]) if (!SYSTEMS[id]) { console.error(`unknown system ${id}`); process.exit(2); }
  const [tw, ta] = (opt('tech', '0,0')).split(',').map(Number);
  const gather = opt('gather', null);
  const bloom = Number(opt('bloom', 0));
  return {
    sys, hold: list('hold'), lost: list('lost'), bloom, gather: gather === null ? null : Number(gather),
    reserve: flag('reserve'), host: flag('host'), relief: flag('relief'), level: opt('level', 'hard'), stand: opt('stand', 'full'),
    stance: flag('pact') ? 'pact' : flag('war') ? 'war' : 'neutral', tech: { w: tw | 0, a: ta | 0 },
    wren: opt('wren', null), battles: Number(opt('battles', 2)), turn: Number(opt('turn', 1)),
    defend: flag('defend'), garrison: Number(opt('garrison', 1)), strike: Number(opt('strike', Math.min(3, 1 + bloom))),
    power: opt('power', 'T'), src: opt('src', null),
    profiles: flag('both') ? [false, true] : [flag('patient')],
    seeds: seeds('6'), max: Number(opt('max', 35)), jobs: jobs(), verbose: argv.includes('-v'),
  };
}

function usage() {
  console.error('usage: node scripts/campaignsim.mjs case <system> [options]');
  console.error(`       node scripts/campaignsim.mjs policy <${Object.keys(POLICIES).join('|')}> [options]`);
  console.error('       node scripts/campaignsim.mjs odds [row filter] [options]');
  console.error(`systems: ${SYSTEM_IDS.slice(1).join(' ')}`);
  process.exit(2);
}

function kitText(side) {
  const parts = [`${num(side.ore)} ore`];
  if (side.flux) parts.push(`${num(side.flux)} flux`);
  if (side.workers !== 8) parts.push(`${side.workers} workers`);
  const count = (l) => { const m = new Map(); for (const t of l) m.set(t, (m.get(t) || 0) + 1); return [...m].map(([t, n]) => `${n > 1 ? `${n} ` : ''}${t}`).join(', '); };
  if (side.pre.length) parts.push(count(side.pre));
  if (side.units.length) parts.push(side.units.map(([t, n]) => `${n} ${t}`).join(', '));
  if (side.up.w || side.up.a) parts.push(`up w${side.up.w} a${side.up.a}`);
  return parts.join(' · ');
}

function describeCard(card, setup, verbose) {
  console.log(`${card.name} (${card.op}) on ${setup.map}: ${card.fort}, ${card.command}, ${card.doctrine}${card.them.cut ? ', cut off' : ''}`);
  console.log(`  you   ${num(card.you.strength)} = ${kitText(card.you)} · support ${card.you.support}${card.allies.length ? ` · ${card.allies[0].name}` : ''}`);
  console.log(`  them  ${num(card.them.strength)} = ${kitText(card.them)} · from ${card.verdict.first}`);
  console.log(`  marks ${card.threat.marks} ${card.threat.word}${card.threat.override ? ` (override; formula ${card.threat.formula})` : ''}, theirs/yours ${card.threat.pct}%`);
  if (verbose) for (const m of card.why) console.log(`    seat ${m.seat} ${m.src.padEnd(10)} ${m.label}`);
}

async function mainCase(argv) {
  const o = parseCase(argv);
  const { card, setup } = caseBattle(o, o.seeds[0]);
  describeCard(card, setup, o.verbose);
  const tasks = [];
  for (const patient of o.profiles) for (const seed of o.seeds) tasks.push({ seed, patient });
  const results = [];
  const t0 = performance.now();
  const report = (r) => console.log(`  ${r.patient ? 'patient' : 'default'} seed ${r.seed} (battle seed ${r.battleSeed}): ${r.result} at ${clock(r.ticks)}`);
  if (Math.min(o.jobs, tasks.length) <= 1) for (const t of tasks) { const r = runCase(o, t.seed, t.patient); results.push(r); report(r); }
  else await pool(tasks, o.jobs, { kind: 'case', o }, (r) => { results.push(r); report(r); });
  console.log('');
  for (const patient of o.profiles) {
    const rs = results.filter((r) => r.patient === patient);
    const wins = rs.filter((r) => r.result === 'win');
    const unf = rs.filter((r) => r.result === 'unfinished').length;
    const avg = wins.length ? clock(Math.round(wins.reduce((s, r) => s + r.ticks, 0) / wins.length)) : '-';
    console.log(`${patient ? 'patient' : 'default'}: ${wins.length}–${rs.length - wins.length}${unf ? ` (${unf} unfinished)` : ''}, wins about ${avg}`);
  }
  console.log(`${Math.round((performance.now() - t0) / 1000)} s`);
}

// ---- policy

function campaignLine(c, verbose) {
  const steps = c.log.map((e) => {
    if (e.lost) return `T${e.turn} lost ${e.lost}`;
    if (!e.result) return `T${e.turn} ${e.op}${e.sys ? ` ${e.sys}` : ''}`;
    const tog = `${e.reserve ? '+R' : ''}${e.host ? '+H' : ''}${e.relief ? '+relief' : ''}`;
    return `T${e.turn} ${e.op === 'assault' ? '' : `${e.op} `}${e.sys}${tog} ${e.result === 'win' ? 'W' : e.result === 'loss' ? 'L' : 'U'}${e.result === 'win' && e.patient ? 'p' : ''}${verbose ? ` m${e.marks} ${clock(e.ticks)}` : ''}`;
  });
  const f = c.final;
  return `${c.policy} seed ${c.seed}: ${c.finished ? `finished on turn ${c.turns}` : `NOT finished after turn ${c.turns}`}, ${f.battles} battles, ${f.defeats} lost, ${f.reliefs} relief`
    + ` · ${f.ending || '-'} ${f.medal || ''} · reserves ${f.reserves}, favour ${f.favour}, tech w${f.tech.w}a${f.tech.a}, Bloom ${f.bloom}, Gathering ${f.gather ?? '-'}, ${f.stance}, relay ${f.relay || '-'}, Wren ${f.wren}`
    + `\n    ${steps.join(' · ')}`;
}

async function mainPolicy(argv) {
  const { opt, seeds, jobs } = argTools(argv);
  const names = argv[1] === 'all' ? Object.keys(POLICIES) : String(argv[1] || '').split(',');
  if (!names.every((n) => POLICIES[n])) usage();
  const o = { profile: opt('profile', 'better'), relay: opt('relay', null), turns: Number(opt('turns', 30)), max: Number(opt('max', 35)), level: opt('level', 'hard'), stand: opt('stand', 'full') };
  const tasks = [];
  for (const policy of names) for (const seed of seeds('6')) tasks.push({ policy, seed });
  const out = [];
  const t0 = performance.now();
  const verbose = argv.includes('-v');
  const done = (c) => { out.push(c); console.log(campaignLine(c, verbose)); };
  if (Math.min(jobs(), tasks.length) <= 1) for (const t of tasks) done(playCampaign(t.policy, t.seed, o));
  else await pool(tasks, jobs(), { kind: 'policy', opt: o }, done);
  console.log('');
  for (const name of names) {
    const cs = out.filter((c) => c.policy === name).sort((a, b) => a.seed - b.seed);
    const fin = cs.filter((c) => c.finished);
    const avg = (f, l) => (l.length ? (l.reduce((s, c) => s + f(c), 0) / l.length).toFixed(1) : '-');
    console.log(`${name}: finished ${fin.length} of ${cs.length}; turns ${fin.map((c) => c.turns).join(',') || '-'} (avg ${avg((c) => c.turns, fin)});`
      + ` battles avg ${avg((c) => c.final.battles, cs)}, lost avg ${avg((c) => c.final.defeats, cs)} (${cs.map((c) => c.final.defeats).join(',')});`
      + ` endings ${[...new Set(fin.map((c) => c.final.ending))].join('/') || '-'}`);
  }
  console.log(`${Math.round((performance.now() - t0) / 1000)} s`);
  const json = opt('json', null);
  if (json) { writeFileSync(json, JSON.stringify(out)); console.log(`saved ${json}`); }
}

// ---- odds

/** better-profile wins scaled to 6, for one measured spec */
function tally(rs) {
  const by = (p) => rs.filter((r) => r.patient === p);
  const t = (l) => ({ wins: l.filter((r) => r.result === 'win').length, n: l.length, unf: l.filter((r) => r.result === 'unfinished').length });
  const d = t(by(false)), p = t(by(true));
  const s6 = (x) => (x.n ? (x.wins * 6) / x.n : -1);
  const best = s6(d) >= s6(p) ? d : p;
  return { d, p, best, best6: Math.max(s6(d), s6(p)), band: bandOf(best.wins, best.n) };
}

const wl = (x) => (x.n ? `${x.wins}-${x.n - x.wins}${x.unf ? ` (${x.unf}u)` : ''}` : '-');
const docText = (doc) => {
  if (doc.text) return doc.text;
  const n = doc.n || 8;
  const parts = [];
  if (doc.d != null) parts.push(`${doc.d}-${n - doc.d}`);
  if (doc.p != null) parts.push(`p ${doc.p}-${n - doc.p}`);
  return parts.join(' · ') || 'not run';
};

async function mainOdds(argv) {
  const { opt, flag, seeds, jobs } = argTools(argv);
  const filter = argv[1] && !argv[1].startsWith('--') ? new RegExp(argv[1], 'i') : null;
  const max = Number(opt('max', 35));
  const level = opt('level', null), stand = opt('stand', 'full'), levels = flag('levels');
  const profiles = flag('patient') ? [true] : flag('default') ? [false] : [false, true];
  let specs;
  const battlesFile = opt('battles', null);
  if (battlesFile) {
    const seen = new Map();
    for (const c of JSON.parse(readFileSync(battlesFile, 'utf8'))) {
      for (const b of c.battles) {
        const { card } = buildBattle(b.state, b.op);
        const key = card.key || JSON.stringify([b.op, b.state.sys]);
        if (!seen.has(key)) seen.set(key, { id: `${c.policy}:T${b.turn}`, name: `${card.name} ${b.op.op}${b.op.reserve ? ' +R' : ''}${b.op.host ? ' +host' : ''}${b.op.relief ? ' +relief' : ''}`, state: b.state, op: b.op, doc: {}, key });
      }
    }
    specs = [...seen.values()];
  } else {
    specs = (levels ? ROWS.filter((r) => LEVEL_ROWS.includes(r.id)) : ROWS).map((r) => ({ ...r, key: `row:${r.id}` }));
  }
  if (filter) specs = specs.filter((s) => filter.test(s.id) || filter.test(s.name));
  if (level) specs = specs.map((s) => ({ ...s, level }));
  if (levels && LEVEL_DOC[level]) specs = specs.map((s) => ({ ...s, doc: LEVEL_DOC[level][s.id] || {} })); // Hard keeps 9.3's
  // the stand-in is part of the key (a cached game without one was played by the full stand-in)
  specs = specs.map((s) => ({ ...s, key: `${s.key}#${kitHash(specBattle(s, 1).setup)}${stand === 'full' ? '' : `@${stand}`}` }));
  const cache = opt('cache', null);
  const results = [];
  const have = new Set();
  const cacheKey = (key, seed, patient) => `${key}|${seed}|${patient ? 'p' : 'd'}|${max}`;
  if (cache && existsSync(cache)) {
    const keys = new Set(specs.map((s) => s.key));
    for (const line of readFileSync(cache, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const r = JSON.parse(line);
      if (r.max !== max || !keys.has(r.key)) continue;
      const k = cacheKey(r.key, r.seed, r.patient);
      if (have.has(k)) continue;
      have.add(k);
      results.push(r);
    }
  }
  const wanted = seeds('6');
  const tasks = [];
  specs.forEach((s, i) => { for (const patient of profiles) for (const seed of wanted) if (!have.has(cacheKey(s.key, seed, patient))) tasks.push({ i, key: s.key, seed, patient }); });
  console.log(`${specs.length} battles, ${tasks.length} games to play (${results.length} cached)`);
  const t0 = performance.now();
  let n = 0;
  await pool(tasks, jobs(), { kind: 'odds', specs, max, stand }, (r) => {
    const rec = { key: r.key, seed: r.seed, patient: r.patient, result: r.result, ticks: r.ticks, battleSeed: r.battleSeed, max };
    results.push(rec);
    if (cache) appendFileSync(cache, `${JSON.stringify(rec)}\n`);
    if (++n % 20 === 0) console.log(`  ${n}/${tasks.length} games, ${Math.round((performance.now() - t0) / 1000)} s`);
  });
  const wantKey = new Set(wanted.flatMap((seed) => profiles.map((p) => `${seed}|${p}`)));
  const rows = specs.map((s) => {
    const rs = results.filter((r) => r.key === s.key && wantKey.has(`${r.seed}|${r.patient}`));
    const { card } = specBattle(s, 1);
    return { ...s, card, marks: card.threat.marks, formula: card.threat.formula, override: card.threat.override, ...tally(rs) };
  });
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const best = (id) => (byId[id] ? byId[id].best6 : NaN);
  const marksOfRow = (id) => (byId[id] ? byId[id].marks : NaN);
  const verdict = new Map();
  if (!battlesFile) {
    for (const t of levels ? LEVEL_TARGETS[level || 'hard'] || [] : TARGETS) {
      if (!t.rows.every((id) => byId[id] && byId[id].best.n)) continue;
      if (t.hardOnly && byId[t.hardOnly].marks !== 3 && byId[t.hardOnly].formula !== 3) continue;
      const at = t.row || t.rows[t.rows.length - 1];
      const ok = !!t.ok(best, marksOfRow);
      if (!verdict.has(at)) verdict.set(at, []);
      verdict.get(at).push({ what: t.what, ok });
    }
  }
  console.log('');
  console.log('row | doc result | measured default | measured patient | doc mark | computed mark | inside target?');
  let inMarks = 0, measured = 0;
  const outside = [];
  for (const r of rows) {
    if (!r.best.n) continue;
    measured++;
    const marksOk = Math.abs(r.band - r.marks) <= 1;
    if (marksOk) inMarks++;
    const ts = [...(verdict.get(r.id) || [])];
    ts.push({ what: `marks ${r.marks} within one band of the stand-in (${r.band})`, ok: marksOk });
    const ok = ts.every((x) => x.ok);
    if (!ok) outside.push({ r, failed: ts.filter((x) => !x.ok) });
    const mk = `${r.marks}${r.override ? ` (override; formula ${r.formula})` : ''}`;
    console.log(`${r.id} ${r.name} | ${docText(r.doc)} | ${wl(r.d)} | ${wl(r.p)} | ${mk} | ${r.band} ${WORDS[r.band - 1]} | ${ok ? 'yes' : 'no'}`);
  }
  console.log('');
  console.log(`marks within one band of the stand-in: ${inMarks} of ${measured} (${measured ? Math.round((100 * inMarks) / measured) : 0}%, target 95%)`);
  if (outside.length) {
    console.log('outside their target:');
    for (const { r, failed } of outside) console.log(`  ${r.id} ${r.name}: ${failed.map((f) => f.what).join('; ')}`);
  }
  if (flag('emit')) {
    console.log('\n// overrides (formula two or more bands from the measured band)');
    for (const r of rows) {
      if (!r.best.n || Math.abs(r.formula - r.band) < 2 || !r.card.key) continue;
      console.log(`  ${JSON.stringify(r.card.key)}: { marks: ${r.band}, note: 'measured ${wl(r.d)}, patient ${wl(r.p)} (campaignsim odds)' }, // ${r.name}`);
    }
  }
  console.log(`${Math.round((performance.now() - t0) / 1000)} s`);
  const json = opt('json', null);
  if (json) {
    writeFileSync(json, JSON.stringify(rows.map((r) => ({
      id: r.id, name: r.name, doc: r.doc, docText: docText(r.doc), you: r.card.you.strength, them: r.card.them.strength, marks: r.marks,
      formula: r.formula, override: r.override, default: r.d, patient: r.p, best6: r.best6, band: r.band, targets: verdict.get(r.id) || [],
    })), null, 1));
    console.log(`saved ${json}`);
  }
}

if (!isMainThread) {
  parentPort.on('message', (t) => parentPort.postMessage(work(workerData, t)));
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  const cmd = { case: mainCase, policy: mainPolicy, odds: mainOdds }[argv[0]];
  if (!cmd) usage();
  cmd(argv);
}
