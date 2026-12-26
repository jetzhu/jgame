// Chapter 2's measured threat overrides (docs/CHAPTER2.md 5.3, 8.3), keyed by the exact battle. ch2/setup.js threat()
// looks here before it applies the formula. Filled by the C7 tuning passes (`campaignsim2 odds --emit` prints entries).

/**
 * The key of one battle: every input that changes either kit. Wider than Chapter 1's (5.3): the roster, the research,
 * Patience's band, the Draw and the goal are part of it, so the Workshop's "Helps" line can move a verdict.
 *   sys, kind (the battle kind of setup.js), fort (effective fort, 'siege', or 'S' + strike strength), cmd, support,
 *   fed, sites (sorted), up 'w1a0', roster (Workshop items, sorted), res (research keys, sorted), patience ('-' or her
 *   band), draw, goal, reserve, relief, allies (kinds), raid, level (only when not Hard), new (the throttle's tag)
 */
export function overrideKey(k) {
  return [k.sys, k.kind, `F${k.fort}`, `C${k.cmd}`, `s${k.support}`, `f${k.fed}`, k.sites.join(',') || '-', `w${k.up.w}a${k.up.a}`,
    k.roster.join(',') || '-', k.res.join(',') || '-', `p${k.patience}`, `d${k.draw}`, k.goal, `r${k.reserve ? 1 : 0}`, `x${k.relief ? 1 : 0}`,
    k.allies.join(',') || 'none', `R${k.raid ? 1 : 0}`, `n${k.new || '-'}`, ...(k.level && k.level !== 'hard' ? [k.level] : [])].join('/');
}

/**
 * key -> { marks, note }. marks: 1 Favourable .. 4 Desperate. C7 (BALANCE.md 25): the rows whose refitted formula
 * stays two or more bands from the stand-in's measured band (`campaignsim2 odds --emit`). The Hungry Walk's rows are
 * left to the formula: its stand-in never defends the brood it must keep alive, so its 0 of 6 is the stand-in's, not
 * a player's (BALANCE.md 25).
 */
export const OVERRIDES = {
  "amberdeep/assault/F4/C2/s2/f0/mooring/w1a1/crane,fitters,jackrigs,slips/-/p-/d1/destroy/r0/x0/none/R0/ndrain/standard": { marks: 4, note: 'C7: measured 0-10 default, casual (campaignsim2 odds)' }, // amberdeep standard
  "firstlight/assault/F3/C2/s2/f0/mooring,shards,springs/w1a1/crane,fitters,jackrigs,slips/-/p-/d1/destroy/r0/x0/none/R0/ncover/standard": { marks: 4, note: 'C7: measured 0-10 default, casual (campaignsim2 odds)' }, // firstlight standard
  "crown/hold/F2/C2/s2/f2/mooring/w1a1/crane,fitters,jackrigs,slips/-/p100/d3/survive/r0/x0/guard/R0/n-": { marks: 4, note: 'C7: measured 0-10 default, full (campaignsim2 odds)' }, // hold hard
  "cullet/defend/FS3/C1/s1/f0/mooring/w0a0/fitters/-/p-/d2/wipe/r0/x0/none/R0/nbrambles": { marks: 4, note: 'C7: measured 0-6 default, full (campaignsim2 odds)' }, // defend3 hard
  "crown/hold/F2/C2/s1/f3/mooring/w1a1/crane,fitters,jackrigs,slips/-/p100/d3/survive/r0/x0/guard/R0/n-": { marks: 4, note: 'C7: measured 0-10 default, full (campaignsim2 odds)' }, // hold1 hard
};
