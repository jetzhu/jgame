// Headless campaign battles for balance work (docs/CAMPAIGN.md 9.1). Not part of CI.
//
//   node scripts/campaignsim.mjs case <system> [--hold a,b,c] [--lost a,b] [--bloom n] [--gather n] [--reserve] [--host]
//        [--relief] [--pact | --war] [--tech w,a] [--wren besieged|saved|fallen] [--battles n] [--turn n] [--assist]
//        [--defend --garrison g --strike s [--power T|L] [--src id]] [--patient | --both] [--seeds 6 | 1-6 | 3,5,9]
//        [--max 35] [--jobs 4] [-v]
//
// A case builds a campaign state (fixtureState in src/campaign/setup.js), calls buildBattle, gives the commander's seat
// to a Normal Forge computer player (the stand-in) and runs the game to the end or to --max game minutes (unfinished
// counts as not won). The battle is lost as soon as the commander's own seat is eliminated, also while an ally fights.
// --patient: the stand-in holds its army until 2:00 after the enemy's first attack ({ first: enemy first + 2400 }).
// --both runs both profiles. Each seed is a campaign seed, so the battle seed differs per run.
// `policy` and `odds` are milestone 6.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createGame, step } from '../src/sim/game.js';
import { SYSTEMS, SYSTEM_IDS } from '../src/campaign/map.js';
import { buildBattle, fixtureState, clock, num } from '../src/campaign/setup.js';

const PATIENT_DELAY = 2400; // 2:00

/** the campaign state and operation of a case, from its options */
export function caseBattle(o, seed) {
  const hold = [...o.hold];
  if (o.defend && !hold.includes(o.sys)) hold.push(o.sys);
  const state = fixtureState({
    seed, turn: o.turn, hold, lost: o.lost, bloom: o.bloom, gather: o.gather, stance: o.stance, tech: o.tech, wren: o.wren,
    battles: o.battles, assist: o.assist, gar: o.defend ? { [o.sys]: o.garrison } : {},
    strikes: o.defend ? [{ power: o.power, src: o.src, tgt: o.sys, S: o.strike }] : [],
  });
  const op = o.defend ? { op: 'defend', sys: o.sys, reserve: o.reserve, relief: o.relief }
    : state.sys[o.sys].owner === 'I' ? { op: 'relieve', sys: o.sys, reserve: o.reserve, relief: o.relief }
      : { op: 'assault', sys: o.sys, reserve: o.reserve, relief: o.relief, host: o.host };
  return { state, op, ...buildBattle(state, op) };
}

/** one headless battle with the stand-in in seat 0 */
export function runCase(o, seed, patient) {
  const { setup, card } = caseBattle(o, seed);
  setup.players[0].ai = 'normal';
  if (patient) setup.scenario.seats[0].aiTune = { first: card.them.first + PATIENT_DELAY };
  const g = createGame(setup);
  const max = o.max * 1200;
  while (!g.over && g.tick < max && g.players[0].alive) step(g);
  const won = g.over && g.winner === 0 && g.players[0].alive;
  const result = won ? 'win' : g.over || !g.players[0].alive ? 'loss' : 'unfinished';
  return { seed, patient, result, ticks: g.tick, battleSeed: setup.seed };
}

function parse(argv) {
  const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; };
  const flag = (name) => argv.includes(`--${name}`);
  const list = (name) => (opt(name, '') || '').split(',').filter(Boolean);
  const sys = argv[1];
  if (argv[0] !== 'case' || !SYSTEMS[sys]) {
    console.error(`usage: node scripts/campaignsim.mjs case <system> [options]   systems: ${SYSTEM_IDS.slice(1).join(' ')}`);
    process.exit(2);
  }
  for (const id of [...list('hold'), ...list('lost')]) if (!SYSTEMS[id]) { console.error(`unknown system ${id}`); process.exit(2); }
  const seedsArg = opt('seeds', '6');
  const seeds = seedsArg.includes(',') ? seedsArg.split(',').map(Number)
    : seedsArg.includes('-') ? (([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))(seedsArg.split('-').map(Number))
      : Array.from({ length: Number(seedsArg) }, (_, i) => i + 1);
  const [tw, ta] = (opt('tech', '0,0')).split(',').map(Number);
  const gather = opt('gather', null);
  const bloom = Number(opt('bloom', 0));
  return {
    sys, hold: list('hold'), lost: list('lost'), bloom, gather: gather === null ? null : Number(gather),
    reserve: flag('reserve'), host: flag('host'), relief: flag('relief'), assist: flag('assist'),
    stance: flag('pact') ? 'pact' : flag('war') ? 'war' : 'neutral', tech: { w: tw | 0, a: ta | 0 },
    wren: opt('wren', null), battles: Number(opt('battles', 2)), turn: Number(opt('turn', 1)),
    defend: flag('defend'), garrison: Number(opt('garrison', 1)), strike: Number(opt('strike', Math.min(3, 1 + bloom))),
    power: opt('power', 'T'), src: opt('src', null),
    profiles: flag('both') ? [false, true] : [flag('patient')],
    seeds, max: Number(opt('max', 35)), jobs: Number(opt('jobs', availableParallelism())), verbose: argv.includes('-v'),
  };
}

function describe(o) {
  const { card, setup } = caseBattle(o, o.seeds[0]);
  const kit = (side) => {
    const parts = [`${num(side.ore)} ore`];
    if (side.flux) parts.push(`${num(side.flux)} flux`);
    if (side.workers !== 8) parts.push(`${side.workers} workers`);
    const count = (list) => { const m = new Map(); for (const t of list) m.set(t, (m.get(t) || 0) + 1); return [...m].map(([t, n]) => `${n > 1 ? `${n} ` : ''}${t}`).join(', '); };
    if (side.pre.length) parts.push(count(side.pre));
    if (side.units.length) parts.push(side.units.map(([t, n]) => `${n} ${t}`).join(', '));
    if (side.up.w || side.up.a) parts.push(`up w${side.up.w} a${side.up.a}`);
    return parts.join(' · ');
  };
  console.log(`${card.name} (${card.op}) on ${setup.map}: ${card.fort}, ${card.command}, ${card.doctrine}${card.them.cut ? ', cut off' : ''}`);
  console.log(`  you   ${num(card.you.strength)} = ${kit(card.you)} · support ${card.you.support}${card.allies.length ? ` · ${card.allies[0].name}` : ''}`);
  console.log(`  them  ${num(card.them.strength)} = ${kit(card.them)} · from ${card.verdict.first}`);
  console.log(`  marks ${card.threat.marks} ${card.threat.word}${card.threat.override ? ` (override; formula ${card.threat.formula})` : ''}, theirs/yours ${card.threat.pct}%`);
  if (o.verbose) for (const m of card.why) console.log(`    seat ${m.seat} ${m.src.padEnd(10)} ${m.label}`);
}

async function main() {
  const o = parse(process.argv.slice(2));
  describe(o);
  const tasks = [];
  for (const patient of o.profiles) for (const seed of o.seeds) tasks.push({ seed, patient });
  const results = [];
  const jobs = Math.max(1, Math.min(o.jobs, tasks.length));
  const t0 = performance.now();
  if (jobs === 1) {
    for (const t of tasks) { const r = runCase(o, t.seed, t.patient); results.push(r); report(r); }
  } else {
    let next = 0;
    await Promise.all(Array.from({ length: jobs }, () => new Promise((resolve, reject) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { o } });
      const feed = () => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate().then(resolve); };
      w.on('message', (r) => { results.push(r); report(r); feed(); });
      w.on('error', reject);
      feed();
    })));
  }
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

function report(r) {
  console.log(`  ${r.patient ? 'patient' : 'default'} seed ${r.seed} (battle seed ${r.battleSeed}): ${r.result} at ${clock(r.ticks)}`);
}

if (!isMainThread) {
  parentPort.on('message', (t) => parentPort.postMessage(runCase(workerData.o, t.seed, t.patient)));
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
