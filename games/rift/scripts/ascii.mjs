// Debug helper: print a map (and optionally a game state) as ASCII.
//   node scripts/ascii.mjs [mapId]          a map from DEFS (all of them without an id)
//   node scripts/ascii.mjs --def file.json  a map description that is not in DEFS yet (same shape as a DEFS entry;
//                                           terrain may be written 0/1/2 or "GROUND"/"ROCK"/"WATER")
// '#' rock, '~' water, 'o' ore, 'v' vent, 'B' a structure, digits the starting workers of each seat.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { getMap, registerMap, MAP_IDS, GROUND, ROCK, WATER } from '../src/sim/maps.js';
import { createGame } from '../src/sim/game.js';
import { FACTION_IDS } from '../src/sim/data.js';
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
    else if (e.orders) rows[y][x] = String(e.owner % 10);
  }
  return rows.map((r) => r.join('')).join('\n');
}

const TERRAIN = { GROUND, ROCK, WATER };

/** Read a map description from a JSON file; returns { id, def } (id: the file's "id" field or its base name). */
export function loadDef(file) {
  const def = JSON.parse(readFileSync(file, 'utf8'));
  for (const f of def.feats || []) {
    const a = f.c || f.s;
    if (Array.isArray(a) && typeof a[a.length - 1] === 'string') a[a.length - 1] = TERRAIN[a[a.length - 1].toUpperCase()];
  }
  return { id: String(def.id || basename(file).replace(/\.json$/, '')), def };
}

/** Make a description loadable by getMap/createGame under its id (see loadDef); returns the id. */
export function useDef(file) {
  const { id, def } = loadDef(file);
  registerMap(id, def);
  return id;
}

/** A game on the map with every start filled (factions cycle), for pictures and checks. */
export function fullGame(id, seed = 1) {
  const n = getMap(id).players;
  return createGame({ seed, map: id, players: Array.from({ length: n }, (_, i) => ({ faction: FACTION_IDS[i % FACTION_IDS.length] })) });
}

if (process.argv[1].endsWith('ascii.mjs')) {
  const args = process.argv.slice(2);
  const di = args.indexOf('--def');
  let ids;
  if (di >= 0) {
    if (!args[di + 1]) { console.error('usage: node scripts/ascii.mjs --def file.json'); process.exit(2); }
    ids = [useDef(args[di + 1])];
  } else ids = args[0] ? [args[0]] : MAP_IDS;
  for (const id of ids) {
    const map = getMap(id);
    console.log(id, map.w, map.h, `sym ${map.sym}`, `${map.players} players`, `${map.bases.length} bases`);
    console.log(ascii(fullGame(id)));
  }
}
