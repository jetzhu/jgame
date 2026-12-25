// Picks the games of test/deep-roster.test.js (the M7 ai.test gate, docs/ADVANCED.md 11.3 row M7) from a Hard vs
// Hard Deep Tier run, by a fixed rule, so the set can be regenerated after an intended change to Hard's play:
//   node scripts/aimatch.mjs --tech deep --all hard --mixed --maps two --seeds 1-24 --jobs 2 > hard.txt
//   node scripts/rosterpick.mjs hard.txt
// The rule (M7 review: the first version was hand-picked): for each faction pairing (Forge-Thornkin, Forge-Lumen,
// Thornkin-Lumen), the first 4 games that lasted 14 minutes or more (a pinnacle exists from 11:00, so a shorter game
// cannot show one), in the order seed (ascending), map (the 'two' order: duel, crossing, kettle, drift, ford, verge),
// seat order (the first faction of the pairing in seat 0 first). Each faction is then in 8 games. Prints the GAMES
// array for the test.
import fs from 'node:fs';

const MAPS = ['duel', 'crossing', 'kettle', 'drift', 'ford', 'verge'];
const PAIRS = [['forge', 'thorn'], ['forge', 'lumen'], ['thorn', 'lumen']];
const len = new Map();
for (const l of fs.readFileSync(process.argv[2], 'utf8').split('\n')) {
  const m = /^(\w+) (\w+):hard vs (\w+):hard seed (\d+): \S+ at (\d+):(\d+)/.exec(l);
  if (m) len.set(`${m[1]} ${m[2]} ${m[3]} ${m[4]}`, +m[5] * 60 + +m[6]);
}
const seeds = [...new Set([...len.keys()].map((k) => +k.split(' ')[3]))].sort((a, b) => a - b);
const out = [];
for (const [a, b] of PAIRS) {
  let n = 0;
  for (const seed of seeds) for (const map of MAPS) for (const [x, y] of [[a, b], [b, a]]) {
    if (n >= 4) continue;
    if ((len.get(`${map} ${x} ${y} ${seed}`) || 0) >= 14 * 60) { out.push([map, x, y, seed]); n++; }
  }
  if (n < 4) throw new Error(`only ${n} games of ${a}-${b} reach 14 minutes`);
}
console.log('const GAMES = [\n' + [0, 1, 2].map((i) => '  ' + out.slice(i * 4, i * 4 + 4).map((g) => `['${g[0]}', '${g[1]}', '${g[2]}', ${g[3]}]`).join(', ') + ',').join('\n') + '\n];');
