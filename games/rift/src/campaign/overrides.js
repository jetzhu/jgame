// Measured threat overrides (docs/CAMPAIGN.md 4.8, 9.3), keyed by the exact battle. threat() in setup.js looks here
// before it applies the formula. The first release ships the two hand-entered rows below: the two battles where the
// formula missed the stand-in's band by two. `campaignsim odds` (Should list) will generate the rest.

/**
 * The key of one battle: every input that changes either kit.
 *   sys, op        system id; 'assault' | 'relieve' | 'defend'
 *   fort           assault/relief: the enemy's effective fort level (after cut-off), or 'siege'; defence: 'S' + strike strength
 *   cmd            the enemy's effective Command (0 Scattered .. 3 Apex)
 *   support        your support (0..3); fed: the enemy's feeders (0..3)
 *   sites          the sites in effect in your kit, sorted (flux, ore, arsenal, muster, foundry), and tech as 'w1a0'
 *   reserve, relief  0 or 1;  ally: 'none' | 'militia' | 'host'
 *   bloom, gar, gather  Bloom level; your Garrison in a defence ('-' otherwise); turns of the Gathering at Deepbriar
 */
export function overrideKey(k) {
  return [k.sys, k.op, `F${k.fort}`, `C${k.cmd}`, `s${k.support}`, `f${k.fed}`, k.sites.join(',') || '-', `w${k.tech.w}a${k.tech.a}`,
    `r${k.reserve ? 1 : 0}`, `x${k.relief ? 1 : 0}`, k.ally, `b${k.bloom}`, `g${k.gar}`, `G${k.gather}`].join('/');
}

/** key -> { marks, note }. marks: 1 Favourable .. 4 Desperate. */
export const OVERRIDES = {
  // Defence of Tallow Drift at Garrison 0 against strength 1, held alone: formula Favourable, stand-in 0 of 6.
  [overrideKey({ sys: 'tallow', op: 'defend', fort: 'S1', cmd: 1, support: 1, fed: 0, sites: ['flux'], tech: { w: 0, a: 0 }, reserve: false, relief: false, ally: 'none', bloom: 0, gar: 0, gather: 0 })]:
    { marks: 4, note: 'measured 0 of 6 (9.3)' },
  // Marrow Gate from The Narrows alone (the western systems held), Bloom 1: formula Hard, stand-in 0 of 6 but 5 of 6 patient.
  [overrideKey({ sys: 'gate', op: 'assault', fort: 3, cmd: 1, support: 1, fed: 2, sites: ['flux', 'ore'], tech: { w: 0, a: 0 }, reserve: false, relief: false, ally: 'none', bloom: 1, gar: '-', gather: 0 })]:
    { marks: 2, note: 'measured 0 of 6, 5 of 6 patient (9.3)' },
};
