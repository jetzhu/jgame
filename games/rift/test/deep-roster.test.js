// Deep Tier M7 gate (docs/ADVANCED.md 11.3 row M7, 7.1): in 8 Hard vs Hard games per faction, each faction's Hard
// trains every Deep Tier unit at least once and uses each manual ability. A caster counts only in the pairings
// where its aimed spell has a target (Fitter against Lumen, Grafter against Forge, Cantor against Thornkin) and a
// utility unit only where it has work (the opponent trained flyers for the Jackrig and the Burrback, light melee
// units for the Carillon; BACKLOG "counts only where it has work"). The manual abilities are the aimed spells, the
// pinnacle powers and the Heliostat's Unfold (the Jackrig anchors by itself, so its Anchor is not one). The 12 games (each faction in 8) are fixed seeds
// from the M7 Hard vs Hard run (BALANCE.md 18); the simulation is deterministic, so this is a recording of what
// Hard does. Re-pick the games (scripts in TEST_PLAN.md "M7 results") only with an intended change to Hard's play.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, TYPES } from '../src/sim/game.js';

const MIN = 1200;
const GAMES = [
  ['duel', 'forge', 'thorn', 1], ['crossing', 'thorn', 'forge', 2], ['kettle', 'forge', 'thorn', 8], ['verge', 'thorn', 'forge', 4],
  ['kettle', 'forge', 'lumen', 5], ['crossing', 'lumen', 'forge', 2], ['crossing', 'lumen', 'forge', 5], ['verge', 'forge', 'lumen', 5],
  ['crossing', 'thorn', 'lumen', 7], ['ford', 'thorn', 'lumen', 6], ['drift', 'lumen', 'thorn', 5], ['drift', 'thorn', 'lumen', 4],
];
const ROSTER = {
  forge: { caster: ['f_fitter', 'lumen', 'brace'], util: ['f_outrig', 'air', ''], siege: 'f_breaker', cap: ['f_dock', 'broadside'] },
  thorn: { caster: ['t_grafter', 'forge', 'rotsap'], util: ['t_burr', 'air', ''], siege: 't_sower', cap: ['t_rootmaw', 'shed'] },
  lumen: { caster: ['l_cantor', 'thorn', 'shatter'], util: ['l_carillon', 'swarm', ''], siege: 'l_helio', cap: ['l_lode', 'flare'] },
};
const lightMelee = (T) => T.tags.includes('light') && T.weapon && T.weapon.range <= 384 && !T.tags.includes('worker');

test('M7 gate: each faction\'s Hard trains every Deep Tier unit (where it has work) and uses each manual ability in 8 games', () => {
  const by = { forge: { tr: {}, ab: {}, work: { air: 0, swarm: 0 }, games: 0 }, thorn: null, lumen: null };
  by.thorn = structuredClone(by.forge); by.lumen = structuredClone(by.forge);
  for (const [map, a, b, seed] of GAMES) {
    const fac = [a, b];
    const g = createGame({ seed, map, tech: 'deep', players: [{ faction: a, ai: 'hard' }, { faction: b, ai: 'hard' }] });
    by[a].games++; by[b].games++;
    while (!g.over && g.tick < 25 * MIN) {
      step(g);
      for (const ev of g.events) {
        if (ev.owner == null || ev.owner < 0 || ev.owner > 1) continue;
        const me = by[fac[ev.owner]], foe = by[fac[1 - ev.owner]];
        if (ev.k === 'trained') {
          const T = TYPES[ev.t];
          if (T.deep) me.tr[`${ev.t}/${fac[1 - ev.owner]}`] = (me.tr[`${ev.t}/${fac[1 - ev.owner]}`] || 0) + 1;
          if (T.air && !T.tags.includes('worker')) foe.work.air++;
          if (lightMelee(T)) foe.work.swarm++;
        } else if (ev.k === 'cast' && ev.ab && !ev.auto) me.ab[ev.ab] = (me.ab[ev.ab] || 0) + 1;
        else if (ev.k === 'mode' && ev.done) me.ab[`mode:${ev.t}`] = (me.ab[`mode:${ev.t}`] || 0) + 1;
      }
    }
  }
  const trained = (f, u, vs) => Object.keys(by[f].tr).some((k) => k.startsWith(`${u}/`) && (!vs || k.endsWith(`/${vs}`)));
  for (const f of ['forge', 'thorn', 'lumen']) {
    const R = ROSTER[f], B = by[f], why = `${f}: ${JSON.stringify(B)}`;
    assert.equal(B.games, 8, why);
    assert.ok(trained(f, R.cap[0]), `${f} trains its pinnacle ${R.cap[0]}; ${why}`);
    assert.ok(B.ab[R.cap[1]] > 0, `${f} uses ${R.cap[1]}; ${why}`);
    assert.ok(trained(f, R.siege), `${f} trains its siege unit ${R.siege}; ${why}`);
    if (R.siege === 'l_helio') assert.ok(B.ab['mode:l_helio_d'] > 0, `the Heliostat unfolds; ${why}`);
    assert.ok(trained(f, R.caster[0], R.caster[1]), `${f} trains ${R.caster[0]} against ${R.caster[1]}; ${why}`);
    assert.ok(B.ab[R.caster[2]] > 0, `${f} casts ${R.caster[2]}; ${why}`);
    if (B.work[R.util[1]] > 0) {
      assert.ok(trained(f, R.util[0]), `${f} trains ${R.util[0]} where it has work; ${why}`);
      if (R.util[2]) assert.ok(B.ab[R.util[2]] > 0, `${f} uses ${R.util[2]}; ${why}`);
    }
  }
});
