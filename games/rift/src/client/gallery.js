// Debug-only art gallery: fixed scenes for judging graphics (scripts/shots.mjs). Reached through window.__rift
// (#debug in the URL); never part of a real game. Mutates a fresh local game directly with the sim's test hooks.
import { TYPES, FACTIONS, COLORS } from '../sim/data.js';
import { TILE, TPS } from '../sim/math.js';
import { applyCommand, _test } from '../sim/game.js';
import { LocalSession } from './session.js';

const FACS = ['forge', 'thorn', 'lumen'];
const at = (t) => t * TILE + TILE / 2;

/** scenes: units, buildings, deep, deep-far and deep-near@<row> (the Deep Tier structures; row 0-2 = faction), battle, base (a lived-in main base per faction), terrain,
 *  far (battle at the farthest zoom), fire (damage effects at the nearest zoom, live), ash (the industrial map's concrete pads), damaged (burning structures, live),
 *  salvage (structures of every faction mid-countdown, live), through (workers crossing their own structures, live),
 *  teams (all eight player colours, one row each: every unit of every faction and two structures per faction, one
 *  of them being built), teams-far (the same at the farthest zoom); `@map` picks the map (theme) for teams, e.g.
 *  teams@saltire; patrol and patrol-far (patrol routes, guard tethers and an Engineer repair round, selected, live);
 *  autonomy and autonomy-far (Base Autonomy badges, the base-area ring and cog pips, live);
 *  game8 and game8-far (an 8-player game four minutes in, armies meeting in the middle; @map as for teams);
 *  game8-classic (the same with the Classic roster only: the pre-Deep Tier unit count, for renderer comparisons);
 *  casters and casters-far (Deep Tier support units, docs/ADVANCED.md 4.1-4.3: per faction its caster, a cast
 *  winding up, units under every status, a selected Grafter's aura radius, the energy bars, a unit with two statuses
 *  and a Rotted tower; live);
 *  utility, utility-far and utility-live (Deep Tier utility units, docs/ADVANCED.md 4.1-4.3, M5: per faction a row of
 *  its utility unit in every look: the Jackrig mobile, anchored and switching (ring filling) under enemy flyers,
 *  Burrbacks with a Slowed enemy pack, Carillons in a Skitter swarm; utility-live lets them fight, for the flak,
 *  burr and Ring effects);
 *  siege, siege-far and siege-live (Deep Tier siege units, docs/ADVANCED.md 4.1-4.3, M6: per faction a row of its siege
 *  unit (the Heliostat folded, unfolding and unfolded) before an enemy tower line, a Breaker shell and a Sower pod in
 *  flight with their markers (one enemy's dashed, one own solid), bramble patches, a Shaken tower; siege-live lets them
 *  fire, for the lob, pod, beam and landing effects);
 *  pinnacles, pinnacles-far and pinnacles-live (Deep Tier pinnacles, docs/ADVANCED.md 4.1-4.3, M7: a Dockbarge over a
 *  Walker squad it mends (one selected: the Field Dock ring) with a Broadside marker on an enemy clump; a Rootmaw with
 *  Spitters against Riflemen, Shed Thorns winding up; two Glorioles, one settled over Wardens (Covered, the cover
 *  ring) and one moving; pinnacles-live lets them fight, for the tendril, Broadside, thorns, Flare and cover glints)
 *  veil, veil-far and veil-live (Lie low, docs/AUTOMATION.md 4.4, H1; viewed as P1, not a spectator: P1's Riflemen
 *  and a Fitter lie low (half strength, the eye mark), enemy Spitters and Lancers lie low in P1's sight (the shimmer),
 *  one enemy Lancer seen; veil-live walks a second Fitter (its Survey Lamp) up to the shimmer, which turns into
 *  units with the dashed reveal ring);
 *  crown, crown-far and crown-live (Chapter 2's `crown` map: the Sink plaza with the Governor, both sides at its gates,
 *  docs/CHAPTER2.md 7.2, C5); crown-fog and crown-fog-far (the same from your seat, with the fog and the plaza explored
 *  as a finale starts); governor@crown (and -far, -near) shows the Governor scenes on the crown map's ground */
export function gallerySession(scene) {
  const [name, mapArg] = scene.split('@');
  if (name === 'game8' || name === 'game8-far' || name === 'game8-classic') return game8(name === 'game8-far', mapArg, name === 'game8-classic');
  if (name === 'crown' || name === 'crown-far' || name === 'crown-live' || name === 'crown-fog' || name === 'crown-fog-far') return crownScene(name);
  const teams = name === 'teams' || name === 'teams-far';
  const veil = name.startsWith('veil');
  const setup = {
    seed: 7, map: teams ? mapArg || 'sluice' : scene === 'ash' ? 'crossing' : name.startsWith('governor') && mapArg ? mapArg : 'winds', tech: name.startsWith('casters') || name.startsWith('utility') || name.startsWith('siege') || name.startsWith('pinnacles') || veil ? 'deep' : undefined,
    players: (teams ? COLORS.map((_, i) => FACS[i % 3]) : scene === 'ash' ? ['forge', 'thorn'] : ['forge', 'thorn', 'lumen', 'forge']).map((f, i) => ({ name: `P${i + 1}`, faction: f, team: name.startsWith('siege') || name.startsWith('pinnacles') ? (i === 3 ? 1 : 0) : veil ? (i === 0 || i === 3 ? 0 : 1) : i, color: COLORS[i], ai: null })),
  };
  const s = new LocalSession(setup, veil ? 0 : -1);
  const g = s.game;
  const view = { x: at(36), y: at(36), zoom: 40 };
  if (veil) return veilScene(s, name, view);
  if (teams) {
    // one row per player colour, the map's middle cleared of the starting bases' view
    const x0 = Math.floor(g.map.w / 2) - 22, y0 = Math.floor(g.map.h / 2) - 16;
    COLORS.forEach((_, row) => {
      const y = y0 + row * 3.5;
      let x = x0;
      for (const f of FACS) {
        for (const T of Object.values(TYPES).filter((T) => T.kind === 'unit' && T.faction === f)) {
          _test.spawnUnit(g, T.id, row, at(x), at(y + 1.5)).orders.push({ k: 'hold' });
          x += 1.5;
        }
      }
      x += 0.5;
      FACS.forEach((f, k) => {
        const big = Object.values(TYPES).find((T) => T.faction === f && T.kind === 'building' && T.size[0] === 3 && T.size[1] === 3);
        for (const T of [TYPES[FACTIONS[f].supply], big]) {
          const b = _test.spawnBuilding(g, T.id, row, Math.round(x), Math.floor(y), !(T === big && k === row % 3));
          if (!b.done) b.prog = Math.floor(T.time * 0.5);
          x += T.size[0] + 1;
        }
      });
    });
    _test.recount(g);
    Object.assign(view, { x: at(x0 + 22), y: at(y0 + 17), zoom: name === 'teams-far' ? 14 : 24 });
    s.paused = true;
  } else if (scene === 'units') {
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
    // one row per faction: every Classic structure, finished; the last one of each row under construction (the Deep
    // Tier structures are in the scene 'deep', so this one stays comparable)
    FACS.forEach((f, row) => {
      let x = 12;
      const types = Object.values(TYPES).filter((T) => T.kind === 'building' && T.faction === f && !T.tags.includes('extractor') && !T.deep && !T.kitOnly);
      types.forEach((T, i) => {
        const b = _test.spawnBuilding(g, T.id, row, x, 26 + row * 6, i !== types.length - 1);
        if (!b.done) b.prog = Math.floor(T.time * 0.5);
        x += T.size[0] + 1;
      });
    });
    _test.recount(g);
    Object.assign(view, { x: at(30), y: at(34), zoom: 30 });
    s.paused = true;
  } else if (name === 'deep' || name === 'deep-far' || name === 'deep-near') {
    // the Deep Tier structures (docs/ADVANCED.md 4): per faction its tier-3 structure finished, beside its Classic
    // neighbours for scale (the lab and the tower), then the same one under construction and one damaged
    FACS.forEach((f, row) => {
      let x = 12;
      const y = 26 + row * 6;
      const t3 = TYPES[FACTIONS[f].t3];
      const lab = Object.values(TYPES).find((T) => T.faction === f && T.research && !T.deep);
      for (const [T, mode] of [[lab, 'done'], [t3, 'done'], [t3, 'site'], [t3, 'hurt'], [TYPES[FACTIONS[f].tower], 'done']]) {
        const b = _test.spawnBuilding(g, T.id, row, x, y, mode !== 'site');
        if (mode === 'site') b.prog = Math.floor(T.time * 0.5);
        if (mode === 'hurt') b.hp = Math.floor(T.hp * 0.3);
        x += T.size[0] + 1;
      }
    });
    _test.recount(g);
    // deep-near@<row>: one faction's row at a near zoom (0 Forge, 1 Thornkin, 2 Lumen)
    const row = name === 'deep-near' ? Math.max(0, Math.min(2, Number(mapArg) || 0)) : 1;
    Object.assign(view, { x: at(23), y: at(27.5 + row * 6), zoom: name === 'deep-far' ? 14 : name === 'deep-near' ? 60 : 34 });
    s.paused = name !== 'deep';
  } else if (name === 'governor' || name === 'governor-far' || name === 'governor-near') {
    // Chapter 2's objective (docs/CHAPTER2.md 7.1, E5): the Sink Governor in two team colours, one damaged, beside a
    // Command Yard and a Crane Hall for scale; the blue one is the battle's guard, the other its target (goal marks on the map and the minimap)
    let x = 12;
    for (const [t, owner, mode] of [['f_hub', 0, 'done'], ['x_governor', 0, 'done'], ['x_governor', 3, 'hurt'], ['f_crane', 0, 'done']]) {
      const b = _test.spawnBuilding(g, t, owner, x, 28, true);
      if (mode === 'hurt') b.hp = Math.floor(TYPES[t].hp * 0.3);
      if (t === 'x_governor') b.tag = owner === 0 ? 'guard' : 'target';
      x += TYPES[t].size[0] + 1;
    }
    _test.recount(g);
    const ids = (tag) => g.ents.filter((e) => e.tag === tag).map((e) => e.id);
    g.goal = { k: 'destroy', seat: 0, team: 0, at: 0, tids: ids('target'), gids: ids('guard') };
    Object.assign(view, { x: at(22), y: at(30), zoom: name === 'governor-far' ? 14 : name === 'governor-near' ? 60 : 36 });
    s.paused = name !== 'governor';
  } else if (name === 'casters' || name === 'casters-far') {
    // one row per faction: three casters (one selected with its energy shown, one winding up a cast at the enemy
    // pack in front, one walking), then a pack of the faction's line units with a status each, and an enemy pack
    // under the row's aimed spell
    const sel = [];
    const caster = { forge: 'f_fitter', thorn: 't_grafter', lumen: 'l_cantor' };
    const line = { forge: 'f_rifle', thorn: 't_skitter', lumen: 'l_warden' };
    const aimed = { forge: 'brace', thorn: 'rotsap', lumen: 'shatter' };
    const T0 = g.tick, long = 99999;
    FACS.forEach((f, row) => {
      const y = 28 + row * 5;
      const cs = [0, 1, 2].map((k) => _test.spawnUnit(g, caster[f], row, at(40 + k * 1.6), at(y)));
      cs[0].orders.push({ k: 'hold' });
      cs[0].en = 120;
      sel.push(cs[0].id);
      if (f === 'thorn') sel.push(cs[1].id);
      // the second caster winds up its spell at the enemy pack (Brace: over its own pack)
      const tx = f === 'forge' ? at(46) : at(52), ty = at(y);
      cs[1].orders.push({ k: 'cast', ab: aimed[f], x: tx, y: ty });
      cs[1].castAt = T0 + long;
      cs[1].en = 100;
      cs[2].orders.push({ k: 'move', x: at(38), y: at(y + 2) });
      // own pack: every status once, a little hurt so the bars show
      ['brace', 'rot', 'sear', 'slow'].forEach((st, k) => {
        const u = _test.spawnUnit(g, line[f], row, at(45 + k * 1.2), at(y + (k % 2) * 1.2));
        u.orders.push({ k: 'hold' });
        u.hp = Math.floor(u.hp * 0.6);
        if (st === 'brace') u.braceUntil = T0 + long;
        if (st === 'rot') u.rotUntil = T0 + long;
        if (st === 'sear') u.searUntil = T0 + long;
        if (st === 'slow') { u.slowUntil = T0 + long; u.slowPct = 30; }
      });
      // two statuses on one unit (Rotted and Slowed): still one overlay sprite
      const two = _test.spawnUnit(g, line[f], row, at(51), at(y + 1.6));
      two.orders.push({ k: 'hold' });
      two.rotUntil = two.slowUntil = T0 + long; two.slowPct = 25;
      // the enemy pack under the row's spell (the next faction's line units)
      for (let k = 0; k < 3; k++) {
        const u = _test.spawnUnit(g, line[FACS[(row + 1) % 3]], 3, at(51.5 + k * 1.1), at(y + 0.2));
        u.orders.push({ k: 'hold' });
        if (f === 'thorn') u.rotUntil = T0 + long;
        if (f === 'lumen') u.searUntil = T0 + long;
      }
      // Rotsap's row: an enemy tower under it too (a Rotted structure shows the drips at the top of its footprint)
      if (f === 'thorn') _test.spawnBuilding(g, 'f_turret', 3, 55, y - 1, true).rotUntil = T0 + long;
    });
    _test.recount(g);
    // the scene shows the art, not a fight: the packs stand, the casts never land
    s.paused = true;
    Object.assign(view, { x: at(46), y: at(33), zoom: name === 'casters-far' ? 14 : 34, sel });
  } else if (name === 'utility' || name === 'utility-far' || name === 'utility-live') {
    const sel = [];
    const T0 = g.tick, long = 99999;
    const hold = (e) => { e.orders.push({ k: 'hold' }); return e; };
    // Forge: mobile (selected), anchored, switching, and a second anchored one; two enemy Wasps over them
    const y0 = 28;
    const om = hold(_test.spawnUnit(g, 'f_outrig', 0, at(40), at(y0)));
    sel.push(om.id);
    hold(_test.spawnUnit(g, 'f_outrig_d', 0, at(42.5), at(y0)));
    const sw = _test.spawnUnit(g, 'f_outrig', 0, at(45), at(y0));
    sw.orders.push({ k: 'mode', dir: 1, w: 1 }); sw.modeUntil = T0 + 60;
    hold(_test.spawnUnit(g, 'f_outrig_d', 0, at(47.5), at(y0 + 0.5)));
    for (let k = 0; k < 2; k++) hold(_test.spawnUnit(g, 't_wasp', 1, at(50 + k * 1.4), at(y0 - 1)));
    // Thornkin: three Burrbacks (one selected), a Slowed enemy pack in front
    const y1 = 33;
    for (let k = 0; k < 3; k++) { const b = hold(_test.spawnUnit(g, 't_burr', 1, at(40 + k * 1.4), at(y1 + (k % 2) * 0.8))); if (!k) sel.push(b.id); }
    for (let k = 0; k < 4; k++) { const u = hold(_test.spawnUnit(g, k < 3 ? 'l_warden' : 'l_glider', 2, at(46 + k * 1.2), at(y1))); u.slowUntil = T0 + long; u.slowPct = 30; }
    // Lumen: two Carillons in a Skitter swarm, one selected
    const y2 = 38;
    for (let k = 0; k < 2; k++) { const c = hold(_test.spawnUnit(g, 'l_carillon', 2, at(42 + k * 4), at(y2))); if (!k) sel.push(c.id); }
    for (let k = 0; k < 10; k++) hold(_test.spawnUnit(g, 't_skitter', 1, at(40.5 + (k % 5) * 1.5), at(y2 - 1.3 + Math.floor(k / 5) * 2.6)));
    _test.recount(g);
    if (name === 'utility-live') {
      // let everyone fire: the hold orders off the attackers (the targets stay)
      for (const e of g.ents) if (!e.dead && e.orders && ['f_outrig_d', 't_burr', 'l_carillon'].includes(e.t)) e.orders.length = 0;
    } else s.paused = true;
    Object.assign(view, { x: at(45), y: at(33), zoom: name === 'utility-far' ? 14 : 34, sel });
  } else if (name === 'siege' || name === 'siege-far' || name === 'siege-live') {
    const sel = [];
    const T0 = g.tick;
    const hold = (e) => { e.orders.push({ k: 'hold' }); return e; };
    // the enemy line: three towers of seat 3 (Forge) along x = 52, one of them Shaken, an Engineer behind
    for (let k = 0; k < 3; k++) { const b = _test.spawnBuilding(g, 'f_turret', 3, 52, 27 + k * 5, true); if (k === 1) { b.shakeUntil = T0 + 99999; b.hp = Math.floor(b.hp * 0.55); } }
    hold(_test.spawnUnit(g, 'f_worker', 3, at(55), at(33)));
    // Forge: three Breakers (one selected), a shell in flight at the first tower (the gallery views as a spectator, so
    // every marker is dashed, as an enemy sees it)
    const y0 = 28;
    for (let k = 0; k < 3; k++) { const b = hold(_test.spawnUnit(g, 'f_breaker', 0, at(42 + k * 1.6), at(y0 + (k % 2) * 0.9))); if (!k) sel.push(b.id); }
    g.hits.push({ id: ++g.hitN, t0: T0 - 10, at: T0 + 99999, owner: 0, type: 'f_breaker', upw: 0, x: at(52.5), y: at(27.5), r: TILE, full: TILE * 0.4, zone: null });
    // Thornkin: two Sowers, a pod in flight and two bramble patches before the second tower
    const y1 = 33;
    for (let k = 0; k < 2; k++) { const u = hold(_test.spawnUnit(g, 't_sower', 1, at(42 + k * 2), at(y1))); if (!k) sel.push(u.id); }
    g.hits.push({ id: ++g.hitN, t0: T0 - 5, at: T0 + 99999, owner: 1, type: 't_sower', upw: 0, x: at(51), y: at(33.5), r: TILE * 0.75, full: TILE * 0.4, zone: 'bramble' });
    for (const [x, y] of [[52.5, 32.5], [50.5, 34]]) g.zones.push({ id: ++g.zoneN, owner: 1, kind: 'bramble', x: at(x), y: at(y), r: TILE * 1.25, t0: T0 - 40, until: T0 + 99999, next: T0 + 99999 });
    // Lumen: a Heliostat folded (selected), one unfolding (ring filling) and one unfolded aiming at the third tower
    const y2 = 38;
    const hf = hold(_test.spawnUnit(g, 'l_helio', 2, at(40), at(y2)));
    sel.push(hf.id);
    const hs = _test.spawnUnit(g, 'l_helio', 2, at(42.5), at(y2));
    hs.orders.push({ k: 'mode', dir: 1, w: 1 }); hs.modeUntil = T0 + 40;
    hold(_test.spawnUnit(g, 'l_helio_d', 2, at(45), at(y2 + 0.5)));
    _test.recount(g);
    if (name === 'siege-live') {
      g.hits.length = 0; g.zones.length = 0;
      for (const e of g.ents) if (!e.dead && e.orders && ['f_breaker', 't_sower', 'l_helio_d'].includes(e.t)) e.orders.length = 0;
    } else s.paused = true;
    Object.assign(view, { x: at(47), y: at(33), zoom: name === 'siege-far' ? 14 : 32, sel });
  } else if (name === 'pinnacles' || name === 'pinnacles-far' || name === 'pinnacles-live') {
    const sel = [];
    const T0 = g.tick;
    const hold = (e) => { e.orders.push({ k: 'hold' }); return e; };
    // the enemy (seat 3, Forge): a clump of Riflemen and a tower on the right
    for (let k = 0; k < 8; k++) hold(_test.spawnUnit(g, 'f_rifle', 3, at(51 + (k % 4) * 0.9), at(29 + Math.floor(k / 4) * 0.9 + (k > 3 ? 5 : 0))));
    _test.spawnBuilding(g, 'f_turret', 3, 55, 36, true);
    for (let k = 0; k < 4; k++) hold(_test.spawnUnit(g, 'f_rifle', 3, at(50 + k * 0.8), at(39)));
    // Forge: a Dockbarge (selected) over three Walkers, one hurt and mending; a Broadside in flight at the clump
    const d = hold(_test.spawnUnit(g, 'f_dock', 0, at(43), at(29.5)));
    sel.push(d.id);
    for (let k = 0; k < 3; k++) { const w = hold(_test.spawnUnit(g, 'f_walker', 0, at(42 + k * 1.2), at(30.5 + (k % 2) * 0.8))); if (!k) { w.hp = Math.floor(w.hp * 0.6); w.mendUntil = T0 + 99999; w.mendAmt = 3; } }
    g.hits.push({ id: ++g.hitN, t0: T0 - 15, at: T0 + 99999, owner: 0, type: 'f_dock', upw: 0, x: at(52.4), y: at(29.5), r: TILE * 2, full: TILE * 2, zone: null, sx: d.x, sy: d.y, ab: 'broadside' });
    // Thornkin: a Rootmaw with Spitters, Shed Thorns winding up
    const r = hold(_test.spawnUnit(g, 't_rootmaw', 1, at(44), at(34.5)));
    r.orders.unshift({ k: 'cast', ab: 'shed', x: 0, y: 0 }); r.castAt = T0 + 99999;
    for (let k = 0; k < 4; k++) hold(_test.spawnUnit(g, 't_spitter', 1, at(41.5 + (k % 2)), at(33.5 + Math.floor(k / 2) * 1.6)));
    // Lumen: a settled Gloriole over three Wardens (Covered), and a second one moving behind
    const L = hold(_test.spawnUnit(g, 'l_lode', 2, at(44), at(39)));
    L.cov = { x: L.x, y: L.y, at: T0 - 999 };
    sel.push(L.id);
    for (let k = 0; k < 3; k++) { const w = hold(_test.spawnUnit(g, 'l_warden', 2, at(42.8 + k * 1.2), at(40.2))); w.coverUntil = T0 + 99999; w.coverBy = L.id; }
    const L2 = _test.spawnUnit(g, 'l_lode', 2, at(39.5), at(39.5));
    L2.orders.push({ k: 'move', x: at(41), y: at(41) });
    _test.recount(g);
    if (name === 'pinnacles-live') {
      g.hits.length = 0;
      r.orders.length = 0; r.castAt = 0;
      for (const e of g.ents) if (!e.dead && e.orders && e.owner === 3) e.orders.length = 0;
      for (const e of g.ents) if (!e.dead && e.orders && e.owner !== 3 && e.owner >= 0) { e.orders.length = 0; e.orders.push({ k: 'amove', x: at(52), y: at(34) }); }
      d.orders.length = 0; d.orders.push({ k: 'cast', ab: 'broadside', x: at(52.4), y: at(29.5) });
      L.orders.length = 0; L.orders.push({ k: 'hold' });
    } else s.paused = true;
    Object.assign(view, { x: at(47), y: at(34), zoom: name === 'pinnacles-far' ? 14 : 32, sel });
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
  } else if (scene === 'fire') {
    // close-up of damage effects at the nearest zoom (live): a Forge row at light, medium and heavy damage, a burning
    // tank, and a Thornkin and a Lumen structure burning
    let x = 14;
    for (const [id, owner, f] of [['f_barracks', 0, 0.5], ['f_barracks', 0, 0.3], ['f_foundry', 0, 0.08], ['t_den', 1, 0.1], ['l_sanctum', 2, 0.1]]) {
      const T = TYPES[id];
      const b = _test.spawnBuilding(g, id, owner, x, 30, true);
      b.hp = Math.max(1, Math.floor(T.hp * f));
      x += T.size[0] + 1;
    }
    const tank = Object.values(TYPES).find((T) => T.kind === 'unit' && T.faction === 'forge' && T.tags.includes('mech'));
    const u = _test.spawnUnit(g, tank.id, 0, at(15), at(34.5));
    u.hp = Math.max(1, Math.floor(tank.hp * 0.1)); u.orders.push({ k: 'hold' });
    _test.recount(g);
    Object.assign(view, { x: at(23), y: at(32), zoom: 56 });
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
      const types = Object.values(TYPES).filter((T) => T.kind === 'building' && T.faction === f && !T.tags.includes('extractor') && !T.tags.includes('hub') && !T.kitOnly);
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
  } else if (scene === 'patrol' || scene === 'patrol-far') {
    // Patrol and Guard on screen (docs/AUTOMATION.md 2.6), runs live and selected so the routes show: a Forge squad
    // on a 4-point loop, Thornkin on a 2-point back-and-forth, Lumen on a 3-point loop, two guards tethered to a
    // Walker, and Engineers on a repair round past a damaged turret
    const squad = (owner, t, n, cx, cy) => {
      const ids = [];
      for (let k = 0; k < n; k++) ids.push(_test.spawnUnit(g, t, owner, at(cx + (k % 3) * 1.1), at(cy + Math.floor(k / 3) * 1.1)).id);
      return ids;
    };
    const route = (owner, ids, pts) => {
      applyCommand(g, owner, { t: 'patrol', ids, x: at(pts[0][0]), y: at(pts[0][1]), q: true });
      for (const [x, y] of pts.slice(1)) applyCommand(g, owner, { t: 'patrol', ids, x: at(x), y: at(y), add: 1 });
    };
    const sel = [];
    const a = squad(0, 'f_rifle', 6, 44, 30); route(0, a, [[54, 30], [54, 38], [44, 38]]); sel.push(...a);
    const b = squad(1, 't_skitter', 5, 60, 30); route(1, b, [[72, 30]]); sel.push(...b);
    const c = squad(2, Object.values(TYPES).find((T) => T.faction === 'lumen' && T.kind === 'unit' && !T.tags.includes('worker')).id, 4, 62, 40);
    route(2, c, [[72, 44], [64, 48]]); sel.push(...c);
    const w = _test.spawnUnit(g, 'f_walker', 0, at(48), at(46));
    w.orders.push({ k: 'hold' });
    const gd = squad(0, 'f_rifle', 2, 46, 48);
    applyCommand(g, 0, { t: 'guard', ids: gd, target: w.id });
    sel.push(...gd);
    const tur = _test.spawnBuilding(g, 'f_turret', 0, 40, 42, true);
    tur.hp = Math.floor(tur.hp / 3);
    g.players[0].ore = 2000;
    const en = squad(0, 'f_worker', 2, 38, 46); route(0, en, [[38, 36]]); sel.push(...en);
    _test.recount(g);
    Object.assign(view, { x: at(55), y: at(39), zoom: scene === 'patrol-far' ? 14 : 30, sel });
  } else if (scene === 'autonomy' || scene === 'autonomy-far') {
    // Base Autonomy on screen (docs/AUTOMATION.md 5.7): three main buildings on Upkeep, one per faction. The
    // Forge base is funded and trains (green badge, selected: its base-area ring; its Engineers show the cog pip), the
    // Thornkin base waits for funds (amber), the Lumen base is on Defend (two pips) with its garrison on guard and an
    // enemy squad in its area (red)
    const hubs = FACS.map((f, k) => _test.spawnBuilding(g, FACTIONS[f].hub, k, 44 + k * 10, 32, true));
    _test.recount(g);
    hubs.forEach((h, k) => applyCommand(g, k, { t: 'auto', ids: [h.id], lv: k === 2 ? 2 : 1 }));
    g.players[0].ore = 2000;
    applyCommand(g, 0, { t: 'fund', ids: [hubs[0].id], ore: 300 });
    g.players[1].ore = 0;
    const sel = [hubs[0].id];
    for (let k = 0; k < 4; k++) {
      const w = _test.spawnUnit(g, 'f_worker', 0, at(44 + k), at(37));
      w.gov = hubs[0].id;
      w.orders.push({ k: 'hold' });
      if (k < 2) sel.push(w.id);
    }
    for (let k = 0; k < 3; k++) _test.spawnUnit(g, 'f_rifle', 3, at(66 + k), at(36)).orders.push({ k: 'hold' });
    for (let k = 0; k < 3; k++) {
      const u = _test.spawnUnit(g, 'l_warden', 2, at(63 + k), at(34));
      u.gov = hubs[2].id;
      u.orders.push({ k: 'guard', target: hubs[2].id, fx: hubs[2].x, fy: hubs[2].y, s: 0, ct: 0, lt: 0, lu: 0, rp: 0 });
    }
    _test.recount(g);
    // the middle of the map has no resources (the bases would read "mined out"): the states are set and the scene
    // paused, so each badge colour shows
    Object.assign(hubs[0].gov, { st: 'train', sa: 12 });
    Object.assign(hubs[1].gov, { st: 'funds', sa: 30, sb: 50 });
    Object.assign(hubs[2].gov, { st: 'defend', sa: 3, thr: 1, gs: 6, gt: 12 });
    s.paused = true;
    Object.assign(view, { x: at(55), y: at(35), zoom: scene === 'autonomy-far' ? 14 : 30, sel });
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

/** veil scenes (H1): see gallerySession's comment. Hiding is set directly (a gallery is not a game) */
function veilScene(s, name, view) {
  const g = s.game;
  const T0 = g.tick;
  const hide = (e, seen = 0) => { e.orders.push({ k: 'hold' }); e.stillSince = T0 - 200; e.veil = T0 - 100; e.seen = seen; return e; };
  const sel = [];
  // P1 (Forge, the viewer): four Riflemen and a Fitter lying low, two Riflemen standing beside them
  for (let k = 0; k < 4; k++) { const r = hide(_test.spawnUnit(g, 'f_rifle', 0, at(38 + (k % 2) * 1.2), at(31 + Math.floor(k / 2) * 1.2))); if (!k) sel.push(r.id); }
  hide(_test.spawnUnit(g, 'f_fitter', 0, at(37), at(34)));
  for (let k = 0; k < 2; k++) _test.spawnUnit(g, 'f_rifle', 0, at(41 + k), at(36)).orders.push({ k: 'hold' });
  // the enemy (P2 Thornkin, P3 Lumen): Spitters and Lancers lying low 5 to 6 tiles away, in P1's sight; one Lancer seen
  for (let k = 0; k < 3; k++) hide(_test.spawnUnit(g, 't_spitter', 1, at(45 + k * 1.1), at(30 + (k % 2) * 0.8)));
  for (let k = 0; k < 2; k++) hide(_test.spawnUnit(g, 'l_lancer', 2, at(45.5 + k * 1.3), at(34.5)));
  hide(_test.spawnUnit(g, 'l_lancer', 2, at(46), at(37)), 1 | 8);
  _test.recount(g);
  if (name === 'veil-live') {
    // a second Fitter walks at the Spitters: within 8 tiles its Survey Lamp reveals them (the ring), and they fire
    const f = _test.spawnUnit(g, 'f_fitter', 0, at(34), at(30.5));
    applyCommand(g, 0, { t: 'move', ids: [f.id], x: at(39.5), y: at(30.5) });
    sel.push(f.id);
  } else s.paused = true;
  return { session: s, view: { x: at(42), y: at(33), zoom: name === 'veil-far' ? 14 : 34, sel } };
}

/** crown, crown-far, crown-live: Chapter 2's finale ground (docs/CHAPTER2.md 7.2, The Last Draw; C5). The `crown` map's
 *  Sink plaza with the Sink Governor on it (yours, its guard mark), your squad and a Charter Guard ally (gold) at its
 *  north gate, the broods (red) coming through the south gate and the First Facet (pink) through the west one; the far
 *  view shows the ring, its gates, the spires and the flux mouths; crown-live lets them fight */
function crownScene(name) {
  const C2 = { you: COLORS[0], guard: COLORS[3], thorn: COLORS[1], lumen: COLORS[6] };
  const setup = { seed: 7, map: 'crown', tech: 'deep', players: [
    { name: 'Commander', faction: 'forge', team: 0, color: C2.you, ai: null }, { name: 'Charter Guard', faction: 'forge', team: 0, color: C2.guard, ai: null },
    { name: 'The broods', faction: 'thorn', team: 1, color: C2.thorn, ai: null }, { name: 'The First Facet', faction: 'lumen', team: 1, color: C2.lumen, ai: null },
  ] };
  const fog = name.startsWith('crown-fog'), far = name.endsWith('-far');
  const s = new LocalSession(setup, fog ? 0 : -1);
  const g = s.game;
  const c = g.map.w / 2;
  const gov = _test.spawnBuilding(g, 'x_governor', 0, c - 2, c - 2, true);
  gov.tag = 'guard';
  const put = (t, seat, x, y, n, cols = 3) => { const out = []; for (let k = 0; k < n; k++) out.push(_test.spawnUnit(g, t, seat, at(x + (k % cols) * 1.3), at(y + Math.floor(k / cols) * 1.3))); return out; };
  const hold = (l) => { for (const e of l) e.orders.push({ k: 'hold' }); return l; };
  hold([...put('f_rifle', 0, c - 6, c - 9, 6), ...put('f_walker', 0, c - 2, c - 9, 2, 2), ...put('f_fitter', 0, c - 6, c - 6, 2, 2)]);
  hold([...put('f_rifle', 1, c + 3, c - 9, 4, 2), ...put('f_outrig', 1, c + 6, c - 8, 1)]);
  const foes = [...put('t_skitter', 2, c - 2, c + 14, 6), ...put('t_spitter', 2, c + 2, c + 17, 2, 2), ...put('t_grafter', 2, c - 1, c + 18, 1),
    ...put('l_warden', 3, c - 17, c - 1, 3, 1), ...put('l_cantor', 3, c - 19, c + 1, 1)];
  _test.recount(g);
  // The Last Draw's goal: hold the Governor 14:00 (a destroy goal with no targets ended crown-live at once, C6 review)
  g.goal = { k: 'survive', seat: 0, team: 0, at: 14 * 60 * 20, tids: [], gids: [gov.id] };
  if (name === 'crown-live') {
    for (const seat of [2, 3]) { const ids = foes.filter((e) => e.owner === seat).map((e) => e.id); applyCommand(g, seat, { t: 'attack', ids, x: at(c), y: at(c) }); }
  } else { hold(foes); s.paused = true; }
  // the fogged views explore the plaza as ch2/setup.js's finale `client.reveal` does
  return { session: s, view: { x: at(c), y: at(c - (far ? 0 : 1)), zoom: far ? 14 : 30, ...(fog ? { reveal: [[c, c, 23]] } : {}) } };
}

/** game8: eight hard computers (factions in turn, every player colour) on an 8-player map build up for four minutes
 *  (a few seconds of work); then they hand over and every player sends a fresh army into the middle; runs live */
function game8(far, map = 'meres', classic = false) {
  const setup = { seed: 11, map, players: COLORS.map((color, i) => ({ name: `P${i + 1}`, faction: FACS[i % 3], team: i, color, ai: 'hard' })) };
  const s = new LocalSession(setup, -1);
  const g = s.game;
  for (let t = 0; t < 240 * TPS && !g.over; t++) s.tick();
  const cx = g.map.w / 2, cy = g.map.h / 2;
  g.players.forEach((p, seat) => {
    s.system({ t: 'human', seat });
    const a = (seat / 8) * Math.PI * 2, ax = cx + Math.cos(a) * 11, ay = cy + Math.sin(a) * 11;
    const types = Object.values(TYPES).filter((T) => T.kind === 'unit' && T.faction === p.faction && !T.tags.includes('worker') && T.trainable !== false && !(classic && T.deep));
    let n = 0;
    for (const T of types) for (let k = 0; k < 2; k++, n++) _test.spawnUnit(g, T.id, seat, at(ax + (n % 3) - 1), at(ay + Math.floor(n / 3) - 1));
  });
  _test.recount(g);
  s.tick();
  g.players.forEach((p, seat) => {
    const ids = g.ents.filter((e) => !e.dead && e.owner === seat && TYPES[e.t].kind === 'unit' && !TYPES[e.t].tags.includes('worker')).map((e) => e.id);
    if (ids.length) applyCommand(g, seat, { t: 'attack', ids, x: at(cx), y: at(cy) });
  });
  s.events.length = 0;
  return { session: s, view: { x: at(cx), y: at(cy), zoom: far ? 14 : 30 } };
}

export { FACTIONS };
