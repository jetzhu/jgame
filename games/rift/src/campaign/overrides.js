// Measured threat overrides (docs/CAMPAIGN.md 4.8, 9.3), keyed by the exact battle. threat() in setup.js looks here
// before it applies the formula. Five hand-entered rows below: the two measured defences at Garrison 0 behind a thin kit
// that the formula does not call Desperate (target of 9.2), and three measured assaults where the formula is two bands
// kinder than the stand-in (the first release's retake, and two added on 2026-12-22 after the faction balance pass made
// the Thornkin stronger: they show one band kinder than the stand-in, Hard, as the retake target of 9.2 asks).
// `campaignsim odds --emit` prints entries for battles whose formula is two or more bands from the measured band.

/**
 * The key of one battle: every input that changes either kit.
 *   sys, op        system id; 'assault' | 'relieve' | 'defend'
 *   fort           assault/relief: the enemy's effective fort level (after cut-off), or 'siege'; defence: 'S' + strike strength
 *   cmd            the enemy's effective Command (0 Scattered .. 3 Apex)
 *   support        your support (0..3); fed: the enemy's feeders (0..3)
 *   sites          the sites in effect in your kit, sorted (flux, ore, arsenal, muster, foundry), and tech as 'w1a0'
 *   reserve, relief  0 or 1;  ally: 'none' | 'militia' | 'host'
 *   bloom, gar, gather  Bloom level; your Garrison in a defence ('-' otherwise); turns of the Gathering at Deepbriar
 *   level          the difficulty (4.18), only when it is not Hard: the rows below were measured on Hard
 */
export function overrideKey(k) {
  return [k.sys, k.op, `F${k.fort}`, `C${k.cmd}`, `s${k.support}`, `f${k.fed}`, k.sites.join(',') || '-', `w${k.tech.w}a${k.tech.a}`,
    `r${k.reserve ? 1 : 0}`, `x${k.relief ? 1 : 0}`, k.ally, `b${k.bloom}`, `g${k.gar}`, `G${k.gather}`,
    ...(k.level && k.level !== 'hard' ? [k.level] : [])].join('/');
}

/** key -> { marks, note }. marks: 1 Favourable .. 4 Desperate. */
export const OVERRIDES = {
  // Defence of Tallow Drift at Garrison 0 against strength 1, held alone: formula Favourable, stand-in 0 of 8.
  [overrideKey({ sys: 'tallow', op: 'defend', fort: 'S1', cmd: 1, support: 1, fed: 0, sites: ['flux'], tech: { w: 0, a: 0 }, reserve: false, relief: false, ally: 'none', bloom: 0, gar: 0, gather: 0 })]:
    { marks: 4, note: 'measured 0 of 8 (9.3)' },
  // The same against strength 2 (Bloom 1): formula Hard, stand-in 0 of 8.
  [overrideKey({ sys: 'tallow', op: 'defend', fort: 'S2', cmd: 1, support: 1, fed: 0, sites: ['flux'], tech: { w: 0, a: 0 }, reserve: false, relief: false, ally: 'none', bloom: 1, gar: 0, gather: 0 })]:
    { marks: 4, note: 'measured 0 of 8 (9.3)' },
  // Cinder Step retaken from Anchor alone with nothing else held, Bloom 1 (the earliest a strike can take a system):
  // formula Even, stand-in 0 of 8 with either profile.
  [overrideKey({ sys: 'cinder', op: 'assault', fort: 1, cmd: 1, support: 1, fed: 2, sites: [], tech: { w: 0, a: 0 }, reserve: false, relief: false, ally: 'none', bloom: 1, gar: '-', gather: 0 })]:
    { marks: 4, note: 'measured 0 of 8 (9.3)' },
  // The same retake with Tallow Drift held: formula Even, stand-in 1 of 32 with either profile (2026-12-22).
  [overrideKey({ sys: 'cinder', op: 'assault', fort: 1, cmd: 1, support: 1, fed: 2, sites: ['flux'], tech: { w: 0, a: 0 }, reserve: false, relief: false, ally: 'none', bloom: 1, gar: '-', gather: 0 })]:
    { marks: 3, note: 'measured 1 of 32 (9.3)' },
  // Rootfall from Brink and Sunder Rock with the west and Wren Hold held, Bloom 3, no Reserve: formula Even, stand-in
  // 0 of 16 (2 of 16 on 2026-12-16); with a Reserve 16 of 16, which the formula gets right.
  [overrideKey({ sys: 'rootfall', op: 'assault', fort: 2, cmd: 2, support: 2, fed: 2, sites: ['arsenal', 'flux', 'muster', 'ore'], tech: { w: 0, a: 0 }, reserve: false, relief: false, ally: 'none', bloom: 3, gar: '-', gather: 0 })]:
    { marks: 3, note: 'measured 0 of 16 (9.3)' },
};
