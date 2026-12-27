// Chapter 2's measured threat overrides (docs/CHAPTER2.md 5.3, 8.3), keyed by the battle without the card's toggles.
// ch2/setup.js threat() moves the formula's marks by an entry's delta. Filled by the C7 tuning passes
// (`campaignsim2 odds --emit` prints entries).

/**
 * The key of one battle: every input that changes either kit except the card's own toggles (Patience, a Reserve, the
 * relief company, a called host, the Detachment's Join; C7 review: an override keyed on them fell back to the formula
 * when a toggle was flipped, so leaving Patience home read two bands easier). Wider than Chapter 1's (5.3): the roster,
 * the research, the Draw and the goal are part of it, so the Workshop's "Helps" line can move a verdict.
 *   sys, kind (the battle kind of setup.js), fort (effective fort, 'siege', or 'S' + strike strength), cmd, support,
 *   fed, sites (sorted), up 'w1a0', roster (Workshop items, sorted), res (research keys, sorted), draw, goal, allies (the
 *   battle's own allied kinds), raid, level (only when not Hard), new (the throttle's tag)
 */
export function overrideKey(k) {
  return [k.sys, k.kind, `F${k.fort}`, `C${k.cmd}`, `s${k.support}`, `f${k.fed}`, k.sites.join(',') || '-', `w${k.up.w}a${k.up.a}`,
    k.roster.join(',') || '-', k.res.join(',') || '-', `d${k.draw}`, k.goal,
    k.allies.join(',') || 'none', `R${k.raid ? 1 : 0}`, `n${k.new || '-'}`, ...(k.level && k.level !== 'hard' ? [k.level] : [])].join('/');
}

/**
 * key -> { delta, note }: the measured band minus the formula's marks for the row it was measured on (marks stay 1-4).
 * C7 (BALANCE.md 25, 26): the rows whose refitted formula stays two or more bands from the stand-in's measured band, and
 * the finales' rows that are not in the same band (`campaignsim2 odds --emit`).
 */
export const OVERRIDES = {
  "amberdeep/assault/F4/C2/s2/f0/mooring/w1a1/crane,fitters,jackrigs,slips/-/d1/destroy/none/R0/ndrain/standard": { delta: 2, note: 'C7 review fixes: measured 0-10 default, casual, formula 2 (campaignsim2 odds)' }, // amberdeep standard
  "firstlight/assault/F3/C2/s2/f0/mooring,shards,springs/w1a1/crane,fitters,jackrigs,slips/-/d1/destroy/none/R0/ncover/standard": { delta: 1, note: 'C7 review fixes: measured 0-10 default without Patience (band 4), 3.0 of 6 with her (band 2), casual, formula 2 for both: +1 keeps both within one band (campaignsim2 odds)' }, // firstlight standard
  "crown/storm/F4/C2/s3/f2/mooring/w2a1/crane,fitters,jackrigs,slips/-/d1/destroy/militia/R0/n-/easy": { delta: -1, note: 'C7 review fixes: measured 10-0 default, casual, formula 2 (campaignsim2 odds)' }, // storm easy
  "crown/storm/F4/C2/s3/f2/mooring/w2a1/crane,fitters,jackrigs,slips/-/d1/destroy/militia/R0/n-/standard": { delta: -1, note: 'C7 review fixes: measured 10-0 siege, casual, formula 2 (campaignsim2 odds)' }, // storm standard
  "crown/storm/F4/C3/s3/f2/mooring/w2a1/crane,fitters,jackrigs,slips/-/d1/destroy/militia/R0/n-": { delta: -1, note: 'C7 review fixes: measured 6-4 siege, full, formula 3 (campaignsim2 odds)' }, // storm hard
  "crown/hold/F2/C1/s1/f3/mooring/w1a1/crane,fitters,jackrigs,slips/-/d3/survive/guard/R0/n-/easy": { delta: -1, note: 'C7 review fixes: measured 9-1 default, casual, formula 2 (campaignsim2 odds)' }, // hold1 easy
  "crown/hold/F2/C2/s1/f3/mooring/w1a1/crane,fitters,jackrigs,slips/-/d3/survive/guard/R0/n-/standard": { delta: 1, note: 'C7 review fixes: measured 3-7 default, casual, formula 2 (campaignsim2 odds)' }, // hold1 standard
  "crown/hold/F2/C2/s1/f3/mooring/w1a1/crane,fitters,jackrigs,slips/-/d3/survive/guard/R0/n-": { delta: 2, note: 'C7 review fixes: measured 0-10 default, full, formula 2 (campaignsim2 odds)' }, // hold1 hard
  "crown/hold/F2/C2/s3/f1/mooring/w1a1/crane,fitters,jackrigs,slips/-/d3/survive/guard/R0/n-/standard": { delta: -1, note: 'C7 review fixes: measured 10-0 default, casual, formula 2 (campaignsim2 odds)' }, // hold3 standard
  "crown/storm/F4/C2/s1/f2/mooring/w2a1/crane,fitters,jackrigs,slips/-/d1/destroy/militia/R0/n-/easy": { delta: -1, note: 'C7 review fixes: measured 10-0 default, casual, formula 2 (campaignsim2 odds)' }, // storm1 easy
  "crown/storm/F4/C2/s2/f2/mooring/w2a1/crane,fitters,jackrigs,slips/-/d1/destroy/militia/R0/n-/easy": { delta: -1, note: 'C7 review fixes: measured 10-0 default, casual, formula 2 (campaignsim2 odds)' }, // storm2 easy
  "crown/storm/F4/C2/s3/f2/mooring/w2a1/crane,fitters,jackrigs,slips/-/d1/destroy/burl,orune/R0/n-/standard": { delta: -1, note: 'C7 review fixes: measured 10-0 default, casual, formula 2 (campaignsim2 odds)' }, // storm_c standard
  "crown/storm/F4/C3/s3/f2/mooring/w2a1/crane,fitters,jackrigs,slips/-/d1/destroy/burl,orune/R0/n-": { delta: -1, note: 'C7 review fixes: measured 10-0 patient, full, formula 2 (campaignsim2 odds)' }, // storm_c hard
  "amberdeep/assault/F4/C3/s2/f0/mooring/w1a1/crane,fitters,jackrigs,slips/-/d1/destroy/none/R0/ndrain": { delta: 1, note: 'C7 review fixes: measured 0.6 of 6 default without Patience, 1.8 with her, full, formula 2 (campaignsim2 odds; band 3 both)' }, // amberdeep hard
  "chalk/assault/F2/C1/s1/f1/mooring/w0a0/fitters,jackrigs/-/d0/destroy/none/R0/nunfold/standard": { delta: -2, note: 'C8: measured 3-3 default with TUNE2 ai.prodUp 31 at support 1, casual, formula 4 (campaignsim2 odds)' }, // chalk1 standard
};

/**
 * Patience's measured losses (C8, 12.3 #41): out of 10 battles she flew, how many ended with her hull at 0 (won or
 * lost), per battle (setup.js tuneKey: the system, or the finale's kind) and level; `*` is each level's pool, for a
 * battle no row measured. The card's risk line states this number, and its level follows it (0-3 low, 4-6 medium, 7-10
 * high): the anti-air count it used to read did not predict her losses (BALANCE.md 27: "low" lost her 85 % of the time
 * on Hard). From `campaignsim2 patience --cache` over the C7 odds cache (380 games a level with her aboard).
 */
export const PATIENCE_LOSS = {
  mirror: { easy: 3, standard: 4, hard: 9 },
  ladder: { easy: 0, standard: 4, hard: 3 },
  charter: { easy: 5, standard: 7, hard: 8 },
  hold: { easy: 2, standard: 5, hard: 2 },
  fathom: { easy: 4, standard: 2, hard: 5 },
  shardmere: { easy: 2, standard: 6, hard: 9 },
  amberdeep: { easy: 2, standard: 7, hard: 8 },
  firstlight: { easy: 4, standard: 9, hard: 9 },
  storm: { easy: 3, standard: 5, hard: 3 },
  '*': { easy: 3, standard: 6, hard: 6 },
};
