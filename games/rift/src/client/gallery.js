// Debug-only art gallery: fixed scenes for judging graphics (scripts/shots.mjs). Reached through window.__rift
// (#debug in the URL); never part of a real game. Mutates a fresh local game directly with the sim's test hooks.
import { TYPES, FACTIONS, COLORS } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { applyCommand, _test } from '../sim/game.js';
import { LocalSession } from './session.js';

const FACS = ['forge', 'thorn', 'lumen'];
const at = (t) => t * TILE + TILE / 2;

/** scenes: units, buildings, battle, base (a lived-in main base per faction), terrain */
export function gallerySession(scene) {
  const setup = {
    seed: 7, map: 'winds',
    players: ['forge', 'thorn', 'lumen', 'forge'].map((f, i) => ({ name: `P${i + 1}`, faction: f, team: i, color: COLORS[i], ai: null })),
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
  } else if (scene === 'battle') {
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
    Object.assign(view, { x: at(61), y: at(44), zoom: 36 });
  } else if (scene === 'base') {
    // the forge player's start, a few minutes in, with workers mining (runs live)
    const p = g.players[0];
    Object.assign(view, { x: p.startX + 4 * TILE, y: p.startY + 2 * TILE, zoom: 32 });
  } else {
    // terrain: a view with cliffs, water, ore and vents, nothing else
    Object.assign(view, { x: at(60), y: at(30), zoom: 26 });
    s.paused = true;
  }
  return { session: s, view };
}

export { FACTIONS };
