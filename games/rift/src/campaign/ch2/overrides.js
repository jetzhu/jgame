// Chapter 2's measured threat overrides (docs/CHAPTER2.md 5.3, 8.3), keyed by the exact battle. ch2/setup.js threat()
// looks here before it applies the formula. Empty until the C7 tuning passes (`campaignsim2 odds --emit` prints entries).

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

/** key -> { marks, note }. marks: 1 Favourable .. 4 Desperate. */
export const OVERRIDES = {};
