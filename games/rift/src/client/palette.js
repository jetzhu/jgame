// Colour science for player colours (pure, no DOM; tested in Node): OKLab, colour-vision-deficiency simulation and
// the faction accents that step aside when a player's colour comes too close to them.
// The player palette itself is COLORS in src/sim/data.js (the server validates seat colours against it);
// test/palette.test.js keeps it distinct for normal vision and for deuteranopia and protanopia.

/** '#rrggbb' -> [r, g, b] 0..255 */
export function hexRgb(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => { v = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, v * 255)); };

/** sRGB [0..255] -> OKLab [L 0..1, a, b] */
export function oklab(rgb) {
  const [r, g, b] = rgb.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
/** Euclidean distance in OKLab (about 0.02 is a just-noticeable difference) */
export function dE(p, q) {
  const a = oklab(typeof p === 'string' ? hexRgb(p) : p), b = oklab(typeof q === 'string' ? hexRgb(q) : q);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

// Machado, Oliveira and Fernandes (2009), severity 1.0, applied to linear RGB
const CVD = {
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
/** how a colour looks with a colour-vision deficiency ('deutan', 'protan', 'tritan'); [r, g, b] 0..255 */
export function simulateCVD(c, kind) {
  const [r, g, b] = (typeof c === 'string' ? hexRgb(c) : c).map(lin);
  const M = CVD[kind];
  return [M[0] * r + M[1] * g + M[2] * b, M[3] * r + M[4] * g + M[5] * b, M[6] * r + M[7] * g + M[8] * b].map(gam);
}

/** the closest pair of a palette: { d, i, j } (OKLab distance), optionally as seen with a deficiency */
export function closestPair(colors, kind) {
  const pts = colors.map((c) => (kind ? simulateCVD(c, kind) : hexRgb(c)));
  let best = { d: Infinity, i: -1, j: -1 };
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) {
      const d = dE(pts[i], pts[j]);
      if (d < best.d) best = { d, i, j };
    }
  return best;
}

/** OKLab lightness of a colour (0..1) */
export const lightness = (c) => oklab(typeof c === 'string' ? hexRgb(c) : c)[0];

/**
 * A faction accent that keeps clear of the team colour: the first of `choices` (the faction's own accent first)
 * at least `min` OKLab away from the team colour, else the farthest one. Accents are lights and eyes that are not
 * team-coloured (Lumen's teal crystal light, Thornkin's amber eyes and glands), so a teal Lumen or an orange
 * Thornkin player still reads as one colour.
 */
export function accentFor(team, choices, min = 0.16) {
  let far = choices[0], fd = -1;
  for (const c of choices) {
    const d = dE(team, c);
    if (d >= min) return c;
    if (d > fd) { fd = d; far = c; }
  }
  return far;
}

/**
 * Faction accents with their stand-ins, first choice first, and the least OKLab distance each keeps from the team
 * colour: Thornkin amber eyes and glands (then ember red, then lime), Lumen teal crystal light (then pale white, then
 * ice blue), Lumen violet halos (then pale gold, then teal), Forge hazard yellow (then off-white).
 */
export const ACCENTS = {
  amber: [['#ffad2e', '#ff6248', '#bff060'], 0.2],
  teal: [['#5ff2e2', '#eef4ff', '#9cc8ff'], 0.2],
  violet: [['#a88cff', '#ffe08a', '#5ff2e2'], 0.15],
  hazard: [['#f2a51f', '#e6e2d4'], 0.15],
};
/** the accent set for a team colour ('#rrggbb'): { amber, teal, violet, hazard } */
export function factionAccents(team) {
  const out = {};
  for (const [k, [choices, min]] of Object.entries(ACCENTS)) out[k] = accentFor(team, choices, min);
  return out;
}
