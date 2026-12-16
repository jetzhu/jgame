// Debug-only art gallery: fixed scenes for judging graphics (scripts/shots.mjs). Reached through window.__rift
// (#debug in the URL); never part of a real game. Mutates a fresh local game directly with the sim's test hooks.
import { TYPES, FACTIONS, COLORS } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { applyCommand, _test } from '../sim/game.js';
import { LocalSession } from './session.js';

const FACS = ['forge', 'thorn', 'lumen'];
const at = (t) => t * TILE + TILE / 2;

/** scenes: units, buildings, battle, base (a lived-in main base per faction), terrain,
 *  far (battle at the farthest zoom), ash (the industrial map's concrete pads), damaged (burning structures, live),
 *  salvage (structures of every faction mid-countdown, live), through (workers crossing their own structures, live) */
export function gallerySession(scene) {
  const setup = {
    seed: 7, map: scene === 'ash' ? 'crossing' : 'winds',
    players: (scene === 'ash' ? ['forge', 'thorn'] : ['forge', 'thorn', 'lumen', 'forge']).map((f, i) => ({ name: `P${i + 1}`, faction: f, team: i, color: COLORS[i], ai: null })),
  };
  const s = new LocalSession(setup, -1);
  const g = s.game;
  const view = { x: at(36), y: at(36), zoom: 40 };
  if (scene === 'units') {
    // one row per faction: every unit four times (different facings), one worker carrying each resource
    FACS.forEach((f, row) => {
      const types = Object.values(TYPES).filter((T) => T.kind === 'unit' && T.faction === f);
      types.forEach((T, i) => {
        for (let k = 0; k < 4; k++) {
          const e = _test.spawnUnit(g, T.id, row, at(14 + i * 4 + (k % 2) * 1.6), at(28 + row * 4 + Math.floor(k / 2) * 1.6));
          e.orders.push({ k: 'hold' });
          if (T.tags.includes('worker') && k >= 2) { e.carry = 5; e.carryKind = k - 1; }
        }
      });
    });
    Object.assign(view, { x: at(24), y: at(33), zoom: 44 });
    s.paused = true;
  } else if (scene === 'buildings') {
    // one row per faction: every structure, finished; the last one of each row under construction
    FACS.forEach((f, row) => {
      let x = 12;
      const types = Object.values(TYPES).filter((T) => T.kind === 'building' && T.faction === f && !T.tags.includes('extractor'));
      types.forEach((T, i) => {
        const b = _test.spawnBuilding(g, T.id, row, x, 26 + row * 6, i !== types.length - 1);
        if (!b.done) b.prog = Math.floor(T.time * 0.5);
        x += T.size[0] + 1;
      });
    });
    _test.recount(g);
    Object.assign(view, { x: at(30), y: at(34), zoom: 30 });
    s.paused = true;
  } else if (scene === 'damaged') {
    // every faction's main structures at a third of their health, so damage art and burning run live
    FACS.forEach((f, row) => {
      let x = 14;
      for (const T of Object.values(TYPES).filter((T) => T.kind === 'building' && T.faction === f && !T.tags.includes('extractor')).slice(0, 5)) {
        const b = _test.spawnBuilding(g, T.id, row, x, 26 + row * 6, true);
        b.hp = Math.max(1, Math.floor(T.hp * (0.15 + 0.1 * (x % 3))));
        x += T.size[0] + 1;
      }
    });
    _test.recount(g);
    Object.assign(view, { x: at(24), y: at(32), zoom: 34 });
  } else if (scene === 'salvage') {
    // every faction's structures being salvaged at different points of the countdown (runs live: they go one by one)
    FACS.forEach((f, row) => {
      let x = 14, k = 0;
      for (const T of Object.values(TYPES).filter((T) => T.kind === 'building' && T.faction === f && !T.tags.includes('extractor')).slice(0, 6)) {
        const b = _test.spawnBuilding(g, T.id, row, x, 26 + row * 6, true);
        if (k > 0) b.salv = [95, 70, 45, 25, 12][k - 1]; // the first one stays (salvage never takes the last structure)
        x += T.size[0] + 1;
        k++;
      }
    });
    _test.recount(g);
    Object.assign(view, { x: at(26), y: at(32), zoom: 34 });
  } else if (scene === 'through') {
    // workers walk through their own structures (live): per faction a wall of structures, workers crossing it, one
    // standing inside, and a soldier sent the same way that has to go around
    FACS.forEach((f, row) => {
      const y = 24 + row * 7;
      const types = Object.values(TYPES).filter((T) => T.kind === 'building' && T.faction === f && !T.tags.includes('extractor') && !T.tags.includes('hub'));
      let x = 22;
      for (const T of types.slice(0, 3)) { _test.spawnBuilding(g, T.id, row, x, y, true); x += T.size[0]; }
      const worker = FACTIONS[f].worker;
      for (let k = 0; k < 4; k++) {
        const e = _test.spawnUnit(g, worker, row, at(15 + (k % 2)), at(y + 0.5 + k * 0.6));
        e.orders.push({ k: 'move', x: at(x + 6), y: at(y + 1), gid: 0, n: 1 });
      }
      _test.spawnUnit(g, worker, row, at(23), at(y + 1)).orders.push({ k: 'hold' });
      const soldier = Object.values(TYPES).find((T) => T.kind === 'unit' && T.faction === f && !T.air && !T.tags.includes('worker'));
      _test.spawnUnit(g, soldier.id, row, at(14), at(y + 1)).orders.push({ k: 'move', x: at(x + 6), y: at(y + 1), gid: 0, n: 1 });
    });
    _test.recount(g);
    Object.assign(view, { x: at(26), y: at(32), zoom: 30 });
  } else if (scene === 'battle' || scene === 'far') {
    // three armies meet in the middle of the map; runs live
    const mk = (owner, f, cx, cy) => {
      const types = Object.values(TYPES).filter((T) => T.kind === 'unit' && T.faction === f && !T.tags.includes('worker'));
      let n = 0;
      for (const T of types) for (let k = 0; k < 4; k++, n++) _test.spawnUnit(g, T.id, owner, at(cx + (n % 4) * 1.2), at(cy + Math.floor(n / 4) * 1.2));
    };
    mk(0, 'forge', 50, 44); mk(1, 'thorn', 70, 44); mk(2, 'lumen', 60, 36);
    _test.spawnBuilding(g, 'f_turret', 0, 54, 46, true);
    _test.spawnBuilding(g, 't_spine', 1, 66, 46, true);
    _test.recount(g);
    for (const seat of [0, 1, 2]) {
      const ids = g.ents.filter((e) => e.owner === seat && e.orders && !TYPES[e.t].tags.includes('worker')).map((e) => e.id);
      applyCommand(g, seat, { t: 'attack', ids, x: at(61), y: at(44) });
    }
    Object.assign(view, { x: at(61), y: at(44), zoom: scene === 'far' ? 14 : 36 });
  } else if (scene === 'base') {
    // the forge player's start, a few minutes in, with workers mining (runs live)
    const p = g.players[0];
    Object.assign(view, { x: p.startX + 4 * TILE, y: p.startY + 2 * TILE, zoom: 32 });
  } else if (scene === 'ash') {
    // a start base area on the industrial map: concrete pads, rubble, ash
    const p = g.players[0];
    Object.assign(view, { x: p.startX + 6 * TILE, y: p.startY + 4 * TILE, zoom: 20 });
    s.paused = true;
  } else {
    // terrain: a view with cliffs, water, ore and vents, nothing else
    Object.assign(view, { x: at(60), y: at(30), zoom: 26 });
    s.paused = true;
  }
  return { session: s, view };
}

export { FACTIONS };
