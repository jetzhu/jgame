// Debug helper: print a map (and optionally a game state) as ASCII.  node scripts/ascii.mjs [mapId]
import { getMap, MAP_IDS } from '../src/sim/maps.js';
import { createGame } from '../src/sim/game.js';
import { TILE } from '../src/sim/math.js';
export function ascii(game) {
  const m = game.map, rows = [];
  for (let y = 0; y < m.h; y++) {
    let r = '';
    for (let x = 0; x < m.w; x++) r += m.tiles[y * m.w + x] === 1 ? '#' : m.tiles[y * m.w + x] === 2 ? '~' : (game.P.block[y * m.w + x] & 2 ? 'B' : '.');
    rows.push(r.split(''));
  }
  for (const e of game.ents) {
    const x = Math.floor(e.x / TILE), y = Math.floor(e.y / TILE);
    if (e.t === 'ore') rows[e.ty][e.tx] = 'o';
    else if (e.t === 'vent') { for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) rows[e.ty + dy][e.tx + dx] = 'v'; }
    else if (e.orders) rows[y][x] = String(e.owner);
  }
  return rows.map((r) => r.join('')).join('\n');
}
if (process.argv[1].endsWith('ascii.mjs')) {
  for (const id of process.argv[2] ? [process.argv[2]] : MAP_IDS) {
    const map = getMap(id);
    const g = createGame({ seed: 1, map: id, players: Array.from({ length: map.players }, (_, i) => ({ faction: ['forge', 'thorn', 'lumen', 'forge'][i] })) });
    console.log(id, map.w, map.h);
    console.log(ascii(g));
  }
}
