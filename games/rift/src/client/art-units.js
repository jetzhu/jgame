// Unit models (original designs). Each model draws one look of a unit into a sprite, in local space: facing +x,
// 1 unit = the unit's radius, light converted to local space by the Kit. art.js caches the results per facing,
// animation frame, team colour and zoom bucket, so nothing here runs per frame.
//   draw(k, team, frame, cargo): frame 0 = idle, 1..frames = gait/flap phases; cargo 0 none, 1 ore, 2 flux.
//   ext: sprite half-size in radii; frames: animation frame count; hover: floats (own soft shadow, bobs live);
//   h: height for the drop shadow length.
// Team colour covers roughly a quarter to a third of every model (armour, carapace, crystals), measured with
// window.__riftArt.coverage() in a #debug page; accents that could be mistaken for a team colour (Thornkin amber,
// Lumen teal and violet, Forge hazard yellow) come from accents(team) and step aside for a close team colour.
import { TAU, Kit, pPoly, pBlob, pEll, pRect, sym, regular, tint, mixc, rgbOf, css, teamTone, accents } from './art-kit.js';

// ---- palettes
const STEEL = '#69727c', GUN = '#3c434c', DARK = '#23282e', OLIVE = '#5e6a3c', OLIVE_D = '#434d2a';
const GLASS = '#8fe6ff', HOT = '#ff9a3c';
const BONE = '#dccfa8', BONE_D = '#a8996f', FLESH = '#56692f', FLESH_D = '#33401c', AMBER = '#ffad2e', SINEW = '#7d8f3c';
const PEARL = '#e8edf2', SILVER = '#aeb9c6', TEAL = '#5ff2e2', VIOLET = '#a88cff';
const ORE = '#f0a03a', FLUX = '#7dff8e';
const PEARL_O = { hi: 0.45, lo: 0.3 };

const phase = (frame, n = 4) => (frame ? ((frame - 1) / n) * TAU : 0);

// ---- shared parts
function boots(k, f, y, stride, col = DARK) {
  const s = f ? (f % 2 ? 1 : -1) * stride : 0;
  k.solid(pEll(0.12 + s, -y, 0.2, 0.13), col, { R: 0.2, x: 0.12 + s, y: -y, bev: 0.05 });
  k.solid(pEll(0.12 - s, y, 0.2, 0.13), col, { R: 0.2, x: 0.12 - s, y, bev: 0.05 });
}

function cargoBack(k, cargo, x, y, s = 1) {
  if (cargo === 1) {
    k.solid(pPoly([x + 0.22 * s, y - 0.05 * s, x + 0.05 * s, y - 0.24 * s, x - 0.2 * s, y - 0.14 * s, x - 0.22 * s, y + 0.12 * s, x + 0.02 * s, y + 0.24 * s, x + 0.2 * s, y + 0.14 * s]),
      ORE, { R: 0.24 * s, x, y, hi: 0.5, lift: 0.08 });
    k.solid(pPoly([x + 0.04 * s, y - 0.16 * s, x - 0.12 * s, y - 0.06 * s, x - 0.02 * s, y + 0.06 * s, x + 0.12 * s, y - 0.02 * s]), '#ffd88a', { R: 0.12 * s, x, y, ol: 0 });
  } else if (cargo === 2) {
    k.glow(x, y, 0.42 * s, FLUX, 0.55);
    k.solid(pRect(x - 0.2 * s, y - 0.17 * s, 0.4 * s, 0.34 * s, 0.1 * s), '#3d4a42', { R: 0.25 * s, x, y, lift: 0.08 });
    k.solid(pRect(x - 0.14 * s, y - 0.11 * s, 0.28 * s, 0.22 * s, 0.07 * s), FLUX, { R: 0.18 * s, x, y, hi: 0.6, ol: 0 });
  }
}

// ================================================================== Forge Union
const f_worker = {
  icon: 1.35, scale: 1.2, ext: 1.75, frames: 2, gait: 160, h: 0.8,
  draw(k, team, f, cargo) {
    const T = teamTone(team), A = accents(T);
    boots(k, f, 0.27, 0.22);
    // tool rig on the back: team-coloured frame with gas tanks
    k.solid(pRect(-0.95, -0.52, 0.62, 1.04, 0.14), T, { R: 0.6, x: -0.64 });
    k.solid(pRect(-0.95, -0.12, 0.62, 0.24, 0.05), A.hazard, { R: 0.3, x: -0.64, bev: 0.04 });
    k.stripes(pRect(-0.93, -0.1, 0.58, 0.2), A.hazard, DARK, 0.07);
    k.solid(pEll(-0.72, -0.32, 0.17, 0.13), STEEL, { R: 0.17, x: -0.72, y: -0.32, lift: 0.05 });
    k.solid(pEll(-0.72, 0.32, 0.17, 0.13), STEEL, { R: 0.17, x: -0.72, y: 0.32, lift: 0.05 });
    // shoulders / torso armour
    k.solid(pBlob([0.25, -0.2, 0.15, -0.58, -0.3, -0.62, -0.42, 0, -0.3, 0.62, 0.15, 0.58, 0.25, 0.2]), OLIVE, { R: 0.6, x: -0.05, lift: 0.06 });
    // team shoulder pads
    for (const s of [-1, 1]) k.solid(pBlob([0.16, s * 0.3, 0.1, s * 0.6, -0.28, s * 0.62, -0.34, s * 0.3]), T, { R: 0.35, x: -0.08, y: s * 0.45, lift: 0.04, gloss: 0.3 });
    k.groove(-0.32, -0.4, -0.32, 0.4);
    // arms: welding tool forward on the right, manipulator on the left
    k.tube([0.0, 0.48, 0.42, 0.42, 0.78, 0.3], 0.16, STEEL);
    k.solid(pRect(0.68, 0.18, 0.3, 0.2, 0.05), GUN, { R: 0.2, x: 0.83, y: 0.28 });
    k.glow(1.02, 0.28, 0.22, GLASS, 0.9);
    k.tube([0.0, -0.48, 0.38, -0.5, 0.6, -0.36], 0.14, STEEL);
    k.tube([0.6, -0.36, 0.78, -0.42], 0.07, A.hazard);
    k.tube([0.6, -0.36, 0.78, -0.28], 0.07, A.hazard);
    // hard hat with visor
    k.sphere(0.1, 0, 0.3, A.hazard, { gloss: 0.5, lift: 0.08 });
    k.solid(pPoly([0.36, -0.15, 0.4, 0, 0.36, 0.15, 0.25, 0.1, 0.25, -0.1]), DARK, { R: 0.15, x: 0.32, bev: 0, ol: 0 });
    k.glass(pPoly([0.37, -0.11, 0.39, 0, 0.37, 0.11, 0.29, 0.07, 0.29, -0.07]), 0.33, 0, 0.12);
    cargoBack(k, cargo, -0.62, 0, 1.15);
  },
};

const f_rifle = {
  icon: 1.2, scale: 1.2, ext: 1.6, frames: 2, gait: 160, h: 0.8,
  draw(k, team, f) {
    const T = teamTone(team);
    boots(k, f, 0.24, 0.22);
    // pack
    k.solid(pRect(-0.82, -0.34, 0.4, 0.68, 0.1), GUN, { R: 0.4, x: -0.62 });
    k.groove(-0.62, -0.3, -0.62, 0.3);
    // torso armour
    k.solid(pRect(-0.5, -0.5, 0.72, 1.0, 0.22), OLIVE, { R: 0.6, x: -0.14, lift: 0.05 });
    k.solid(pRect(-0.38, -0.32, 0.5, 0.64, 0.12), T, { R: 0.4, x: -0.13, bev: 0.06, gloss: 0.25 });
    k.groove(-0.13, -0.3, -0.13, 0.3, 0.035);
    // rifle: long barrel along the right side
    k.tube([-0.15, 0.24, 0.55, 0.24], 0.2, GUN, { cap: 'butt' });
    k.tube([0.55, 0.24, 1.32, 0.24], 0.1, DARK, { cap: 'butt' });
    k.solid(pRect(0.08, 0.3, 0.16, 0.22, 0.03), DARK, { R: 0.15, x: 0.16, y: 0.4, bev: 0.03 });
    k.solid(pRect(1.22, 0.17, 0.14, 0.14, 0.03), GUN, { R: 0.1, x: 1.29, y: 0.24, bev: 0.03 });
    // arms holding it
    k.tube([-0.05, -0.5, 0.3, -0.3, 0.42, 0.16], 0.15, OLIVE);
    k.tube([-0.05, 0.52, 0.12, 0.34], 0.15, OLIVE);
    // team pauldrons
    for (const s of [-1, 1]) {
      const p = pBlob([0.12, s * 0.36, 0.05, s * 0.72, -0.32, s * 0.72, -0.36, s * 0.38]);
      k.solid(p, T, { R: 0.4, x: -0.1, y: s * 0.55, lift: 0.07, gloss: 0.3 });
    }
    // helmet with cyan visor slit
    k.sphere(0.04, 0, 0.3, OLIVE, { lift: 0.08, gloss: 0.35 });
    k.glass(pPoly([0.32, -0.16, 0.36, 0, 0.32, 0.16, 0.24, 0.12, 0.24, -0.12]), 0.3, 0, 0.14);
  },
};

const f_gren = {
  icon: 1.2, scale: 1.12, ext: 1.55, frames: 2, gait: 170, h: 0.85,
  draw(k, team, f) {
    const T = teamTone(team), A = accents(T);
    boots(k, f, 0.3, 0.2);
    // ammo drums on the back
    k.solid(pRect(-0.9, -0.55, 0.42, 1.1, 0.12), GUN, { R: 0.6, x: -0.7 });
    for (const s of [-1, 1]) {
      k.solid(pEll(-0.68, s * 0.3, 0.2, 0.2), STEEL, { R: 0.2, x: -0.68, y: s * 0.3, lift: 0.06 });
      k.solid(pEll(-0.68, s * 0.3, 0.11, 0.11), A.hazard, { R: 0.11, x: -0.68, y: s * 0.3, bev: 0.03 });
    }
    // heavy torso
    k.solid(pRect(-0.55, -0.62, 0.82, 1.24, 0.2), STEEL, { R: 0.7, x: -0.14, lift: 0.06 });
    k.solid(pRect(-0.44, -0.3, 0.56, 0.5, 0.1), T, { R: 0.4, x: -0.16, y: -0.05, bev: 0.05, gloss: 0.25 });
    k.groove(-0.15, -0.55, -0.15, 0.55);
    k.rivet(-0.42, -0.45); k.rivet(-0.42, 0.45); k.rivet(0.15, -0.45);
    // angular team shoulder plates
    k.solid(pPoly([0.28, -0.3, 0.2, -0.78, -0.42, -0.8, -0.5, -0.36]), T, { R: 0.5, x: -0.1, y: -0.55, lift: 0.08, gloss: 0.3 });
    k.solid(pPoly([0.28, 0.25, 0.2, 0.62, -0.42, 0.66, -0.5, 0.3]), T, { R: 0.5, x: -0.1, y: 0.45, lift: 0.08, gloss: 0.3 });
    k.groove(0.2, -0.55, -0.45, -0.58);
    // drum launcher on the right shoulder: fat barrel with hazard band
    const lp = pRect(-0.35, 0.36, 1.45, 0.36, 0.08);
    k.solid(lp, GUN, { R: 0.6, x: 0.35, y: 0.54, lift: 0.12 });
    k.stripes(pRect(0.72, 0.38, 0.22, 0.32), A.hazard, DARK, 0.06);
    k.solid(pEll(1.1, 0.54, 0.07, 0.15), '#0d0f12', { R: 0.1, x: 1.1, y: 0.54, bev: 0, ol: 0 });
    k.solid(pEll(-0.05, 0.54, 0.2, 0.22), STEEL, { R: 0.22, x: -0.05, y: 0.54, bev: 0.05 });
    // helmet
    k.sphere(0.06, -0.08, 0.27, STEEL, { lift: 0.08, gloss: 0.4 });
    k.glass(pPoly([0.3, -0.24, 0.34, -0.08, 0.3, 0.08, 0.22, 0.04, 0.22, -0.2]), 0.28, -0.08, 0.14);
  },
};

const f_walker = {
  ext: 1.5, frames: 4, h: 1.1,
  draw(k, team, f) {
    const T = teamTone(team), A = accents(T);
    const a = phase(f);
    // four legs, diagonal pairs stepping
    const legs = [[0.32, -0.32, 0.78, -0.86, 0], [0.32, 0.32, 0.78, 0.86, Math.PI], [-0.38, -0.34, -0.72, -0.88, Math.PI], [-0.38, 0.34, -0.72, 0.88, 0]];
    for (const [hx, hy, fx, fy, off] of legs) {
      const st = f ? Math.sin(a + off) * 0.2 : 0;
      const lift = f ? Math.max(0, Math.cos(a + off)) * 0.06 : 0;
      const kx = (hx + fx + st) / 2 + Math.sign(hx) * 0.05, ky = (hy + fy) / 2 + Math.sign(hy) * 0.12;
      k.tube([hx, hy, kx, ky], 0.2, GUN);
      k.tube([kx, ky, fx + st, fy], 0.15, STEEL);
      k.solid(pEll(fx + st, fy, 0.16 + lift, 0.12 + lift), DARK, { R: 0.16, x: fx + st, y: fy, bev: 0.04 });
      k.sphere(kx, ky, 0.1, STEEL, { ol: 0 });
    }
    // hull
    const hull = pPoly(sym([0.74, 0, 0.56, -0.44, -0.38, -0.56, -0.72, -0.34]));
    k.solid(hull, GUN, { R: 0.8, lift: 0.12, liftA: 0.45 });
    // team armour plates on the flanks
    k.solid(pPoly([0.5, -0.44, -0.34, -0.54, -0.5, -0.28, 0.32, -0.26]), T, { R: 0.45, x: 0, y: -0.4, gloss: 0.25 });
    k.solid(pPoly([0.5, 0.44, -0.34, 0.54, -0.5, 0.28, 0.32, 0.26]), T, { R: 0.45, x: 0, y: 0.4, gloss: 0.25 });
    k.stripes(pPoly([0.74, 0, 0.6, -0.36, 0.52, -0.3, 0.64, 0, 0.52, 0.3, 0.6, 0.36]), A.hazard, DARK, 0.06);
    // exhausts
    for (const s of [-1, 1]) {
      k.solid(pEll(-0.6, s * 0.17, 0.09, 0.09), DARK, { R: 0.09, x: -0.6, y: s * 0.17, bev: 0.02 });
      k.glow(-0.6, s * 0.17, 0.09, HOT, 0.5, false);
    }
    k.rivet(0.4, -0.2); k.rivet(0.4, 0.2); k.rivet(-0.5, -0.12); k.rivet(-0.5, 0.12);
    // cockpit glass
    k.glass(pPoly([0.66, 0, 0.5, -0.18, 0.4, -0.12, 0.4, 0.12, 0.5, 0.18]), 0.52, 0, 0.2);
    // turret with twin cannons
    k.tube([0.15, -0.11, 1.35, -0.11], 0.13, DARK, { cap: 'butt', lift: 0.15 });
    k.tube([0.15, 0.11, 1.35, 0.11], 0.13, DARK, { cap: 'butt', lift: 0.15 });
    k.solid(pRect(1.2, -0.2, 0.18, 0.4, 0.04), GUN, { R: 0.2, x: 1.29, bev: 0.04 });
    k.solid(pPoly(regular(-0.05, 0, 0.36, 8, Math.PI / 8)), STEEL, { R: 0.38, x: -0.05, lift: 0.14, gloss: 0.3 });
    k.solid(pPoly(regular(-0.05, 0, 0.28, 8, Math.PI / 8)), T, { R: 0.3, x: -0.05, bev: 0.05, gloss: 0.3 });
    k.solid(pRect(-0.3, -0.12, 0.3, 0.24, 0.05), tint(T, -0.35), { R: 0.2, x: -0.15, bev: 0.04 });
    k.rivet(0.15, -0.2); k.rivet(0.15, 0.2);
  },
};

const f_hawk = {
  ext: 1.45, frames: 1, h: 0,
  draw(k, team) {
    const T = teamTone(team), A = accents(T);
    // tail boom and tail fan
    k.solid(pPoly([-0.3, -0.1, -1.12, -0.06, -1.12, 0.06, -0.3, 0.1]), GUN, { R: 0.5, x: -0.7 });
    k.solid(pPoly([-0.95, -0.06, -1.18, -0.38, -1.26, -0.36, -1.14, 0.06]), T, { R: 0.2, x: -1.1, y: -0.15 });
    k.solid(pPoly([-0.95, 0.06, -1.18, 0.38, -1.26, 0.36, -1.14, -0.06]), T, { R: 0.2, x: -1.1, y: 0.15 });
    k.solid(pEll(-1.05, 0.0, 0.08, 0.2), DARK, { R: 0.1, x: -1.05, bev: 0.02 });
    // stub wings with gun pods (team colour)
    k.solid(pPoly([0.25, -0.2, 0.1, -0.86, -0.22, -0.86, -0.18, -0.2]), T, { R: 0.6, x: 0, y: -0.5, gloss: 0.25 });
    k.solid(pPoly([0.25, 0.2, 0.1, 0.86, -0.22, 0.86, -0.18, 0.2]), T, { R: 0.6, x: 0, y: 0.5, gloss: 0.25 });
    for (const s of [-1, 1]) {
      k.solid(pRect(-0.22, s * 0.82 - 0.08, 0.62, 0.16, 0.07), GUN, { R: 0.3, x: 0.08, y: s * 0.82, lift: 0.05 });
      k.tube([0.38, s * 0.82, 0.56, s * 0.82], 0.06, DARK, { cap: 'butt' });
      k.stripes(pRect(-0.2, s * 0.55 - 0.05, 0.38, 0.1), A.hazard, DARK, 0.05);
    }
    // fuselage
    const body = pPoly(sym([1.08, 0, 0.88, -0.17, 0.5, -0.29, -0.05, -0.3, -0.38, -0.16]));
    k.solid(body, STEEL, { R: 0.7, x: 0.3, lift: 0.05, gloss: 0.3 });
    k.solid(pPoly(sym([0.42, -0.13, -0.36, -0.13])), T, { R: 0.3, x: 0, bev: 0.03 });
    k.groove(0.3, -0.27, 0.3, 0.27);
    k.groove(-0.1, -0.28, -0.1, 0.28);
    // canopy
    k.glass(pEll(0.66, 0, 0.27, 0.15), 0.66, 0, 0.27);
    k.gloss(0.62 + k.lx * 0.08, k.ly * 0.06, 0.08, 0.7);
    // rotor hub (blades are drawn live)
    k.sphere(0.05, 0, 0.13, GUN, { lift: 0.05 });
  },
};

// Deep Tier support (docs/ADVANCED.md 4.1, milestone M4): a stocky field fitter under a wide two-tank rig, with a
// thick hazard-banded crane boom arching high over its left shoulder and reaching well past its head to a hot torch,
// and a dark welding mask. The boom is the silhouette (M4 review: a Rifleman's body with a torch dot read as a
// Rifleman), so it is drawn broad enough to survive the 32 px zoom and the far look
const f_fitter = {
  icon: 1.3, scale: 1.18, ext: 1.9, frames: 2, gait: 170, h: 0.8,
  draw(k, team, f) {
    const T = teamTone(team), A = accents(T);
    boots(k, f, 0.28, 0.2);
    // rig on the back: a wide team-coloured frame carrying two gas cylinders with hazard caps
    k.solid(pRect(-1.1, -0.64, 0.68, 1.28, 0.18), T, { R: 0.7, x: -0.76, gloss: 0.25 });
    for (const s of [-1, 1]) {
      k.solid(pEll(-0.8, s * 0.32, 0.22, 0.22), STEEL, { R: 0.22, x: -0.8, y: s * 0.32, lift: 0.07, gloss: 0.45 });
      k.solid(pEll(-0.8, s * 0.32, 0.11, 0.11), A.hazard, { R: 0.11, x: -0.8, y: s * 0.32, bev: 0.03 });
    }
    // broad torso armour, wider than a rifleman's
    k.solid(pBlob([0.28, -0.25, 0.18, -0.64, -0.36, -0.68, -0.5, 0, -0.36, 0.68, 0.18, 0.64, 0.28, 0.25]), OLIVE_D, { R: 0.65, x: -0.08, lift: 0.06 });
    k.solid(pRect(-0.34, -0.36, 0.44, 0.72, 0.12), T, { R: 0.4, x: -0.12, bev: 0.05, gloss: 0.3 });
    k.groove(-0.12, -0.32, -0.12, 0.32, 0.035);
    k.rivet(-0.3, -0.5); k.rivet(-0.3, 0.5);
    // the crane boom: thick and hazard-yellow from the rig high over the left shoulder, dark bands, a steel elbow,
    // then the forearm reaching forward past the head to the torch
    k.tube([-0.82, -0.42, -0.5, -1.0, 0.2, -1.12], 0.22, A.hazard);
    for (const [bx, by] of [[-0.7, -0.68], [-0.18, -1.1]]) k.solid(pEll(bx, by, 0.09, 0.13), DARK, { R: 0.1, x: bx, y: by, bev: 0, ol: 0 });
    k.solid(pEll(0.2, -1.12, 0.17, 0.17), STEEL, { R: 0.17, x: 0.2, y: -1.12, lift: 0.08, gloss: 0.5 });
    k.tube([0.2, -1.12, 1.05, -0.72], 0.15, A.hazard);
    k.solid(pRect(0.98, -0.86, 0.26, 0.28, 0.05), DARK, { R: 0.16, x: 1.1, y: -0.72 });
    k.glow(1.28, -0.72, 0.4, HOT, 0.85);
    k.glow(1.28, -0.72, 0.14, '#fff2c8', 1, true);
    // right arm with a rivet gun
    k.tube([0.0, 0.55, 0.36, 0.48, 0.7, 0.36], 0.15, OLIVE);
    k.tube([0.62, 0.36, 1.02, 0.36], 0.1, GUN, { cap: 'butt' });
    // round helmet with the welding mask: a dark plate with a narrow amber slit
    k.sphere(0.06, 0, 0.31, OLIVE, { lift: 0.08, gloss: 0.4 });
    k.solid(pPoly([0.38, -0.2, 0.42, 0, 0.38, 0.2, 0.2, 0.17, 0.2, -0.17]), DARK, { R: 0.2, x: 0.32, bev: 0.03 });
    k.solid(pRect(0.33, -0.12, 0.05, 0.24, 0.02), HOT, { R: 0.1, x: 0.35, bev: 0, ol: 0, hi: 0.7 });
  },
};

// Deep Tier utility (docs/ADVANCED.md 4.1, milestone M5): the Jackrig, a long crane-cab tractor on two tracks. Mobile,
// its flak drum lies folded back along the hull and its four outrigger legs are stowed at the corners; the far look
// is a long low box with a cab at the front. Anchored (f_outrig_d), the four legs splay out to pads, the hull sits
// low between them and the drum stands up with its four short barrels: far, a cross of legs round a round drum
const outrigTracks = (k, f) => {
  for (const s of [-1, 1]) {
    k.solid(pRect(-0.98, s * 0.5 - 0.15, 1.9, 0.3, 0.12), DARK, { R: 0.6, y: s * 0.5, lift: 0.08, bev: 0.04 });
    // tread bars, shifted by the frame so the track rolls
    const off = f ? (f % 2) * 0.09 : 0;
    for (let x = -0.9 + off; x < 0.86; x += 0.18) k.groove(x, s * 0.5 - 0.13, x, s * 0.5 + 0.13, 0.03);
  }
};
function outrigLeg(k, s1, s2, out, A) {
  // a box beam from the hull corner to a dark foot pad; hazard bands near the foot
  const x0 = s1 * 0.42, y0 = s2 * 0.32;
  const x1 = s1 * (0.42 + 0.62 * out), y1 = s2 * (0.32 + 0.72 * out);
  k.tube([x0, y0, x1, y1], 0.16, STEEL, { lift: 0.06 });
  if (out > 0.5) {
    const mx = x0 + (x1 - x0) * 0.72, my = y0 + (y1 - y0) * 0.72;
    k.solid(pEll(mx, my, 0.09, 0.09), A.hazard, { R: 0.1, x: mx, y: my, bev: 0.02, ol: 0 });
    k.solid(pEll(x1, y1, 0.17, 0.15), DARK, { R: 0.17, x: x1, y: y1, bev: 0.04 });
  }
}
const f_outrig = {
  icon: 1.3, scale: 1.12, ext: 1.6, frames: 2, gait: 140, h: 0.6,
  draw(k, team, f) {
    const T = teamTone(team), A = accents(T);
    outrigTracks(k, f);
    // the hull, long and low
    k.solid(pRect(-0.92, -0.4, 1.7, 0.8, 0.12), OLIVE_D, { R: 0.9, x: -0.07, lift: 0.1 });
    // stowed outrigger legs folded along the corners
    for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) outrigLeg(k, s1, s2, 0.12, A);
    // the folded drum boom lying back along the hull, the drum at the rear
    k.tube([0.2, 0, -0.62, 0], 0.2, A.hazard, { cap: 'butt', lift: 0.08 });
    k.stripes(pRect(-0.2, -0.1, 0.3, 0.2), A.hazard, DARK, 0.06);
    k.solid(pEll(-0.66, 0, 0.3, 0.3), STEEL, { R: 0.3, x: -0.66, lift: 0.1, gloss: 0.4 });
    k.solid(pEll(-0.66, 0, 0.19, 0.19), T, { R: 0.19, x: -0.66, bev: 0.04, gloss: 0.3 });
    for (const [bx, by] of [[-0.6, -0.07], [-0.6, 0.07], [-0.72, -0.07], [-0.72, 0.07]]) k.solid(pEll(bx, by, 0.04, 0.04), DARK, { R: 0.04, x: bx, y: by, ol: 0, bev: 0 });
    // the cab at the front, team-coloured, with its windscreen and the small ground gun on the right
    k.solid(pRect(0.32, -0.36, 0.52, 0.72, 0.1), T, { R: 0.5, x: 0.58, lift: 0.1, gloss: 0.3 });
    k.glass(pPoly([0.84, -0.26, 0.84, 0.26, 0.68, 0.22, 0.68, -0.22]), 0.76, 0, 0.26);
    k.tube([0.5, 0.3, 1.02, 0.3], 0.09, GUN, { cap: 'butt' });
    k.rivet(0.42, -0.26); k.rivet(0.42, 0.26); k.rivet(-0.84, -0.3); k.rivet(-0.84, 0.3);
  },
};
// Anchored, the planted legs and hull keep the facing the rig anchored at, and only the drum turns to aim: two
// cached layers, `base` and `top` (art.js drawUnit), and `draw` (both) for icons and the coverage check
const f_outrig_d = {
  icon: 1.3, scale: 1.12, ext: 1.95, frames: 1, h: 0.9,
  base(k, team) {
    const T = teamTone(team), A = accents(T);
    // four legs splayed out to their pads, then the hull settled low between them (tracks tucked under)
    for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) outrigLeg(k, s1, s2, 1, A);
    k.solid(pRect(-0.7, -0.52, 1.4, 1.04, 0.14), DARK, { R: 0.7, lift: 0.05, bev: 0.04 });
    k.solid(pRect(-0.62, -0.42, 1.24, 0.84, 0.14), OLIVE_D, { R: 0.7, lift: 0.08 });
    k.solid(pRect(-0.56, -0.42, 0.36, 0.84, 0.08), T, { R: 0.4, x: -0.38, bev: 0.04, gloss: 0.3 });
    k.stripes(pRect(-0.2, -0.36, 0.14, 0.72), A.hazard, DARK, 0.05);
    k.rivet(0.46, -0.32); k.rivet(0.46, 0.32);
  },
  top(k, team) {
    const T = teamTone(team);
    // the flak drum stands up on its ring mount: a big steel ring, team core, and four short barrels pointing at the
    // sky ahead (the mount sits at the hull's centre, so the drum turns in place)
    k.solid(pEll(0, 0, 0.44, 0.44), STEEL, { R: 0.44, lift: 0.22, liftA: 0.5, gloss: 0.45 });
    k.solid(pEll(0, 0, 0.3, 0.3), T, { R: 0.3, bev: 0.05, gloss: 0.4 });
    for (const by of [-0.17, -0.06, 0.06, 0.17]) k.tube([0.16, by, 0.82, by], 0.075, DARK, { cap: 'butt', lift: 0.16 });
    k.solid(pRect(0.72, -0.24, 0.12, 0.48, 0.03), GUN, { R: 0.2, x: 0.78, bev: 0.03 });
    k.rivet(0, -0.36); k.rivet(0, 0.36);
    k.gloss(k.lx * 0.1, k.ly * 0.1, 0.1, 0.5);
  },
  draw(k, team) { this.base(k, team); this.top(k, team); },
};

// Deep Tier siege (docs/ADVANCED.md 4.1, milestone M6): the Breaker, a squat four-wheeled mortar carriage. A wide
// low chassis on four big wheels, a team-coloured armoured cradle at the rear holding a short fat mortar that points
// up (from above: a big round muzzle ring with a dark bore), a rack of shells along the left side and a small
// driver's hatch forward. Far: a square with a dark ring at the back, unlike the long Jackrig and the walking Walker
const f_breaker = {
  icon: 1.3, scale: 1.12, ext: 1.6, frames: 2, gait: 200, h: 0.75,
  draw(k, team, f) {
    const T = teamTone(team), A = accents(T);
    // four big wheels with tread grooves that turn with the gait
    for (const [wx, wy] of [[0.5, -0.62], [0.5, 0.62], [-0.55, -0.62], [-0.55, 0.62]]) {
      k.solid(pRect(wx - 0.27, wy - 0.15, 0.54, 0.3, 0.1), DARK, { R: 0.3, x: wx, y: wy, lift: 0.07, bev: 0.04 });
      const off = f ? (f % 2) * 0.09 : 0;
      for (let x = wx - 0.22 + off; x < wx + 0.22; x += 0.18) k.groove(x, wy - 0.13, x, wy + 0.13, 0.03);
    }
    // the chassis
    k.solid(pRect(-0.86, -0.5, 1.66, 1.0, 0.14), OLIVE_D, { R: 0.9, lift: 0.1 });
    k.groove(-0.1, -0.46, -0.1, 0.46);
    // the shell rack on the left: four brass-capped rounds
    for (let i = 0; i < 4; i++) {
      const x = 0.32 - i * 0.2;
      k.solid(pEll(x, -0.36, 0.08, 0.08), '#b08a3a', { R: 0.08, x, y: -0.36, lift: 0.04, gloss: 0.4, bev: 0.02 });
    }
    // the driver's hatch at the front with a slit
    k.solid(pRect(0.4, 0.0, 0.34, 0.36, 0.06), GUN, { R: 0.25, x: 0.57, y: 0.18, lift: 0.05 });
    k.glass(pPoly([0.76, 0.06, 0.76, 0.3, 0.7, 0.28, 0.7, 0.08]), 0.73, 0.18, 0.12);
    // the team cradle at the rear, hazard bands on its lip
    k.solid(pRect(-0.84, -0.46, 0.94, 0.92, 0.18), T, { R: 0.55, x: -0.37, lift: 0.14, gloss: 0.3 });
    k.stripes(pRect(-0.84, -0.46, 0.14, 0.92), A.hazard, DARK, 0.06);
    // the mortar pointing up: a thick steel muzzle ring round a dark bore, a short barrel stub tilted forward
    k.tube([-0.36, 0, -0.02, 0], 0.34, GUN, { cap: 'butt', lift: 0.2 });
    k.solid(pEll(-0.38, 0, 0.36, 0.36), STEEL, { R: 0.36, x: -0.38, lift: 0.3, liftA: 0.5, gloss: 0.45 });
    k.solid(pEll(-0.38, 0, 0.21, 0.21), '#101317', { R: 0.21, x: -0.38, bev: 0.02, ol: 0, hi: 0.1 });
    k.rivet(-0.38, -0.3); k.rivet(-0.38, 0.3); k.rivet(-0.68, 0); k.rivet(-0.08, 0);
    k.rivet(0.72, -0.42); k.rivet(-0.8, 0.42);
  },
};

// ================================================================== Thornkin
/** glowing eyes: amber, unless the team colour is close to amber (accents) */
function eyes(k, x, y, r = 0.07, team) {
  const col = team ? accents(team).amber : AMBER;
  for (const s of [-1, 1]) {
    k.glow(x, s * y, r * 2.6, col, 0.55, false);
    k.sphere(x, s * y, r, col, { hi: 0.8, ol: 0, gloss: 0.8 });
  }
}

const t_worker = {
  icon: 1.4, scale: 1.2, ext: 1.6, frames: 2, gait: 150, h: 0.5,
  draw(k, team, f, cargo) {
    const T = teamTone(team);
    const a = phase(f, 2);
    const wig = (i) => (f ? Math.sin(a - i * 1.3) * 0.08 : 0);
    // segments, back to front
    const segs = [[-0.78, 0.28], [-0.48, 0.38], [-0.14, 0.44]];
    segs.forEach(([x, r], i) => {
      const y = wig(3 - i);
      k.solid(pEll(x, y, r * 0.9, r), FLESH, { R: r, x, y, lift: 0.04, gloss: 0.35 });
      k.solid(pEll(x - 0.03, y, r * 0.55, r * 0.78), i === 2 ? T : BONE_D, { R: r * 0.8, x, y, bev: 0.04, gloss: i === 2 ? 0.4 : 0 });
    });
    // little legs
    for (const [x, s] of [[-0.45, 1], [-0.45, -1], [-0.12, 1], [-0.12, -1]]) {
      const st = f ? Math.sin(a + x * 6 + (s > 0 ? Math.PI : 0)) * 0.08 : 0;
      k.tube([x, s * 0.36, x + 0.1 + st, s * 0.58], 0.07, FLESH_D);
    }
    // glowing team sac on the back
    k.glow(-0.48, wig(2), 0.5, T, 0.35, false);
    k.solid(pEll(-0.5, wig(2), 0.3, 0.3), T, { R: 0.3, x: -0.5, y: wig(2), hi: 0.55, gloss: 0.7, lift: 0.06 });
    // head plate with mandibles
    const hy = wig(0);
    k.tube([0.42, hy - 0.16, 0.66, hy - 0.2, 0.74, hy - 0.06], 0.07, BONE);
    k.tube([0.42, hy + 0.16, 0.66, hy + 0.2, 0.74, hy + 0.06], 0.07, BONE);
    k.solid(pBlob([0.6, hy, 0.42, hy - 0.32, 0.12, hy - 0.34, 0.08, hy, 0.12, hy + 0.34, 0.42, hy + 0.32]), BONE, { R: 0.35, x: 0.32, y: hy, lift: 0.05, gloss: 0.4 });
    k.groove(0.3, hy - 0.25, 0.3, hy + 0.25, 0.03);
    eyes(k, 0.42, 0.14, 0.055, T);
    if (cargo === 1) cargoBack(k, 1, 0.82, hy, 0.75);
    else if (cargo === 2) {
      k.glow(-0.2, 0, 0.55, FLUX, 0.5);
      k.solid(pEll(-0.18, 0, 0.2, 0.22), FLUX, { R: 0.22, x: -0.18, hi: 0.6, gloss: 0.8, lift: 0.05 });
    }
  },
};

const t_skitter = {
  icon: 1.1, scale: 1.12, ext: 1.6, frames: 4, h: 0.5,
  draw(k, team, f) {
    const T = teamTone(team);
    const a = phase(f);
    // six legs, alternating tripods
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
      const x = 0.25 - i * 0.32;
      const off = (i % 2 === 0) === s > 0 ? 0 : Math.PI;
      const st = f ? Math.sin(a + off) * 0.18 : 0;
      const kx = x + 0.05 + st * 0.5, ky = s * 0.62;
      k.tube([x, s * 0.18, kx, ky, x - 0.15 + st, s * 0.92], 0.07, FLESH_D);
    }
    // abdomen and thorax
    k.solid(pEll(-0.42, 0, 0.5, 0.33), FLESH, { R: 0.5, x: -0.42, lift: 0.06, gloss: 0.4 });
    k.solid(pEll(0.18, 0, 0.32, 0.26), FLESH_D, { R: 0.32, x: 0.18 });
    // team carapace plates (elytra) with bone rims
    for (const s of [-1, 1]) {
      const p = pBlob([0.25, s * 0.04, 0.12, s * 0.33, -0.45, s * 0.38, -0.92, s * 0.12, -0.75, s * 0.02]);
      k.solid(p, T, { R: 0.55, x: -0.3, y: s * 0.2, gloss: 0.55, glossR: 0.6, lift: 0.05 });
    }
    k.groove(0.2, 0, -0.85, 0, 0.035);
    // head with scythe claws
    for (const s of [-1, 1]) k.tube([0.4, s * 0.12, 0.78, s * 0.4, 1.12, s * 0.22], 0.08, BONE);
    k.solid(pBlob([0.64, 0, 0.5, -0.2, 0.3, -0.18, 0.3, 0.18, 0.5, 0.2]), BONE, { R: 0.25, x: 0.48, lift: 0.04, gloss: 0.4 });
    eyes(k, 0.52, 0.1, 0.045, T);
  },
};

// drawn at radius 0.40 x scale 1.18: clearly bigger than the Skitter (0.30 x 1.12), about the size of the Grenadier
// (0.40 x 1.12) and Warden (0.42 x 1.1) it trades with
const t_spitter = {
  icon: 1.44, scale: 1.18, ext: 1.6, frames: 4, h: 0.65,
  draw(k, team, f) {
    const T = teamTone(team);
    const a = phase(f);
    for (const [x, s, off] of [[0.2, -1, 0], [0.2, 1, Math.PI], [-0.4, -1, Math.PI], [-0.4, 1, 0]]) {
      const st = f ? Math.sin(a + off) * 0.14 : 0;
      k.tube([x, s * 0.35, x + 0.1 + st, s * 0.7], 0.12, FLESH_D);
      k.sphere(x + 0.1 + st, s * 0.72, 0.07, BONE_D, { ol: 0 });
    }
    // squat body with bone plates
    k.solid(pBlob([0.45, 0, 0.32, -0.5, -0.4, -0.62, -0.85, -0.3, -0.85, 0.3, -0.4, 0.62, 0.32, 0.5]), FLESH, { R: 0.7, x: -0.2, lift: 0.06, gloss: 0.35 });
    for (const s of [-1, 1]) k.solid(pBlob([0.25, s * 0.38, -0.2, s * 0.6, -0.65, s * 0.45, -0.3, s * 0.3]), BONE_D, { R: 0.35, x: -0.2, y: s * 0.45, bev: 0.05 });
    // acid sac (team colour, translucent, glowing)
    k.glow(-0.28, 0, 0.75, T, 0.3, false);
    k.solid(pEll(-0.3, 0, 0.48, 0.42), T, { R: 0.48, x: -0.3, hi: 0.5, lo: 0.4, gloss: 0.75, lift: 0.1 });
    k.ctx.strokeStyle = css(tint(T, -0.45), 0.6);
    k.ctx.lineWidth = 0.035;
    for (const s of [-1, 1]) { k.ctx.beginPath(); k.ctx.moveTo(-0.7, s * 0.1); k.ctx.quadraticCurveTo(-0.3, s * 0.42, 0.1, s * 0.12); k.ctx.stroke(); }
    // neck tube and bone-ringed mouth
    k.tube([0.25, 0, 0.82, 0], 0.26, SINEW, { cap: 'butt' });
    for (const x of [0.42, 0.6]) k.solid(pEll(x, 0, 0.05, 0.16), BONE, { R: 0.1, x, bev: 0.02 });
    k.solid(pEll(0.9, 0, 0.12, 0.19), BONE, { R: 0.18, x: 0.9 });
    k.solid(pEll(0.93, 0, 0.06, 0.1), '#2a3a10', { R: 0.1, x: 0.93, bev: 0, ol: 0 });
    k.glow(0.93, 0, 0.12, FLUX, 0.6, false);
    eyes(k, 0.3, 0.2, 0.05, T);
  },
};

const t_ravager = {
  ext: 1.45, frames: 4, h: 0.9,
  draw(k, team, f) {
    const T = teamTone(team);
    const a = phase(f);
    // thick legs
    for (const [x, s, off] of [[0.3, -1, 0], [0.3, 1, Math.PI], [-0.42, -1, Math.PI], [-0.42, 1, 0]]) {
      const st = f ? Math.sin(a + off) * 0.18 : 0;
      k.tube([x, s * 0.4, x + 0.1 + st, s * 0.86], 0.24, FLESH_D);
      for (const c of [-0.07, 0.07]) k.tube([x + 0.12 + st, s * 0.88 + c, x + 0.24 + st, s * 0.9 + c * 1.6], 0.05, BONE);
    }
    // body
    k.solid(pBlob([0.55, 0, 0.45, -0.62, -0.3, -0.72, -0.9, -0.42, -0.95, 0, -0.9, 0.42, -0.3, 0.72, 0.45, 0.62]), FLESH, { R: 0.85, x: -0.2, lift: 0.14, liftA: 0.45, gloss: 0.3 });
    // overlapping dorsal plates in team colour, bone ridge spikes
    for (let i = 0; i < 3; i++) {
      const x = -0.68 + i * 0.32, w = 0.26 + i * 0.03;
      const p = pBlob([x + w, 0, x + w * 0.7, -0.56, x - w * 0.6, -0.6, x - w, 0, x - w * 0.6, 0.6, x + w * 0.7, 0.56]);
      k.solid(p, BONE_D, { R: 0.55, x, gloss: 0.35, glossR: 0.6, lift: 0.05 });
      const m = pBlob([x + w * 0.75, 0, x + w * 0.5, -0.44, x - w * 0.45, -0.46, x - w * 0.7, 0, x - w * 0.45, 0.46, x + w * 0.5, 0.44]);
      k.solid(m, T, { R: 0.45, x, gloss: 0.3, glossR: 0.5, bev: 0.04, ol: 0 });
      k.groove(x - w * 0.4, -0.48, x - w * 0.4, 0.48, 0.03);
      k.solid(pPoly([x + 0.14, 0, x - 0.08, -0.08, x - 0.22, 0, x - 0.08, 0.08]), BONE, { R: 0.12, x, bev: 0.03, lift: 0.06 });
    }
    // massive bone frontal shield with tusks
    for (const s of [-1, 1]) {
      const horn = new Path2D();
      horn.moveTo(0.5, s * 0.22); horn.quadraticCurveTo(0.95, s * 0.75, 1.3, s * 0.3);
      horn.quadraticCurveTo(1.02, s * 0.52, 0.56, s * 0.52); horn.closePath();
      k.solid(horn, BONE, { R: 0.45, x: 0.9, y: s * 0.45, lift: 0.08, gloss: 0.4 });
    }
    const shield = pBlob([0.78, 0, 0.66, -0.62, 0.36, -0.74, 0.26, -0.3, 0.32, 0, 0.26, 0.3, 0.36, 0.74, 0.66, 0.62]);
    k.solid(shield, BONE, { R: 0.6, x: 0.52, lift: 0.1, gloss: 0.5 });
    k.groove(0.6, -0.5, 0.6, 0.5, 0.035);
    k.solid(pPoly([0.72, 0, 0.5, -0.2, 0.4, 0, 0.5, 0.2]), T, { R: 0.2, x: 0.55, bev: 0.03 });
    eyes(k, 0.78, 0.36, 0.05, T);
  },
};

const t_wasp = {
  icon: 1.15, ext: 1.6, frames: 3, h: 0,
  draw(k, team, f) {
    const T = teamTone(team);
    const flap = [0.15, 0.55, 1.0][f % 3];
    // wings (behind the body), translucent amber-green
    const ctx = k.ctx;
    for (const s of [-1, 1]) {
      for (const [x, len, wid, rot] of [[0.05, 0.95, 0.3, 0.45], [-0.15, 0.72, 0.24, 0.9]]) {
        const ry = wid * (0.45 + flap * 0.55);
        const p = pEll(x - Math.sin(rot) * len * 0.5 * 0.4, s * len * 0.55, len * 0.5, ry, s * (Math.PI / 2 - rot));
        ctx.fillStyle = 'rgba(214,236,170,0.32)';
        ctx.fill(p);
        ctx.lineWidth = k.px;
        ctx.strokeStyle = 'rgba(236,250,210,0.55)';
        ctx.stroke(p);
      }
    }
    // abdomen with team bands and stinger
    k.solid(pPoly([-0.95, -0.05, -1.32, 0, -0.95, 0.05]), BONE, { R: 0.2, x: -1.1, bev: 0.02 });
    k.solid(pEll(-0.55, 0, 0.45, 0.24), FLESH_D, { R: 0.45, x: -0.55, lift: 0.05, gloss: 0.4 });
    for (const x of [-0.82, -0.6, -0.38]) k.solid(pEll(x, 0, 0.08, 0.22 - Math.abs(x + 0.6) * 0.3), T, { R: 0.22, x, bev: 0.03, ol: 0, gloss: 0.4 });
    // thorax plate
    k.solid(pEll(0.0, 0, 0.26, 0.22), T, { R: 0.26, lift: 0.05, gloss: 0.45 });
    k.groove(0, -0.18, 0, 0.18, 0.03);
    // head with compound eyes and mandibles
    for (const s of [-1, 1]) k.tube([0.44, s * 0.06, 0.6, s * 0.1], 0.05, BONE);
    k.solid(pEll(0.34, 0, 0.15, 0.16), BONE, { R: 0.16, x: 0.34 });
    eyes(k, 0.38, 0.1, 0.07, T);
  },
};

// Deep Tier support (docs/ADVANCED.md 4.2, milestone M4): a hunched, broad-backed gardener-beast; drooping fronds
// trail from its shoulders and a sap sac swells on its back; far: a wide low blob with a fringe
const t_grafter = {
  icon: 1.25, scale: 1.15, ext: 1.75, frames: 4, h: 0.6,
  draw(k, team, f) {
    const T = teamTone(team), A = accents(T);
    const a = phase(f);
    // four short legs
    for (const [x, s, off] of [[0.28, -1, 0], [0.28, 1, Math.PI], [-0.38, -1, Math.PI], [-0.38, 1, 0]]) {
      const st = f ? Math.sin(a + off) * 0.12 : 0;
      k.tube([x, s * 0.42, x + 0.08 + st, s * 0.78], 0.16, FLESH_D);
    }
    // drooping fronds: long curved leaves from the shoulders, swaying with the gait, drawn under the body
    const sway = f ? Math.sin(a) * 0.06 : 0;
    const ctx = k.ctx;
    for (const s of [-1, 1]) for (const [y0, len] of [[0.3, 1.0], [0.48, 0.85], [0.12, 0.9]]) {
      ctx.fillStyle = css(tint(SINEW, -0.1));
      ctx.strokeStyle = css(tint(FLESH_D, -0.3), 0.9);
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(0.1, s * y0);
      ctx.quadraticCurveTo(-0.3, s * (y0 + 0.55 + sway), -len, s * (y0 + 0.35 + sway));
      ctx.quadraticCurveTo(-0.35, s * (y0 + 0.25), 0.1, s * (y0 - 0.06));
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    // the broad back
    k.solid(pBlob([0.5, 0, 0.38, -0.6, -0.35, -0.72, -0.82, -0.35, -0.82, 0.35, -0.35, 0.72, 0.38, 0.6]), FLESH, { R: 0.8, x: -0.15, lift: 0.08, gloss: 0.3 });
    // team-coloured leaf plates over the shoulders
    for (const s of [-1, 1]) k.solid(pBlob([0.32, s * 0.12, 0.2, s * 0.55, -0.3, s * 0.62, -0.5, s * 0.3, -0.2, s * 0.14]), T, { R: 0.5, x: -0.05, y: s * 0.36, gloss: 0.5, lift: 0.05 });
    // the sap sac: amber, translucent, glowing
    k.glow(-0.42, 0, 0.6, A.amber, 0.35, false);
    k.solid(pEll(-0.42, 0, 0.32, 0.28), A.amber, { R: 0.32, x: -0.42, hi: 0.6, lo: 0.35, gloss: 0.8, lift: 0.1 });
    k.glow(-0.48, -0.06, 0.12, '#fff0c0', 0.7, true);
    // small low head with bone mandibles
    for (const s of [-1, 1]) k.tube([0.5, s * 0.1, 0.72, s * 0.2, 0.86, s * 0.08], 0.06, BONE);
    k.solid(pEll(0.52, 0, 0.18, 0.2), BONE_D, { R: 0.2, x: 0.52, lift: 0.04 });
    eyes(k, 0.58, 0.1, 0.04, T);
  },
};

// Deep Tier utility (docs/ADVANCED.md 4.2, milestone M5): the Burrback, a low, round, quick beast whose back is studded
// with hooked seed burrs (a burdock head, no quills), and a thick tail that flicks them, its club hung with more
// burrs. Far: a round blob with a fat tail
function seedBurr(k, x, y, r, pale = false) {
  const ctx = k.ctx;
  ctx.strokeStyle = pale ? '#5a3f18' : '#3a2a12'; ctx.lineWidth = r * 0.35; ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + x * 3, c = Math.cos(a), s = Math.sin(a);
    ctx.moveTo(x + c * r * 0.7, y + s * r * 0.7); ctx.lineTo(x + c * r * 1.45, y + s * r * 1.45); ctx.lineTo(x + c * r * 1.45 - s * r * 0.4, y + s * r * 1.45 + c * r * 0.4);
  }
  ctx.stroke();
  k.sphere(x, y, r, pale ? '#d2a957' : '#8a6a30', { ol: 0, gloss: 0.4 });
}

// the Burrback (M5 review: in red its spotted dome read as a ladybird): a brown seed-husk body split by a ridge, the
// team colour only on a saddle band, a few big pale hooked burrs, and a long tail with a burr-hung club
const HUSK = '#7a5a32', HUSK_D = '#4e3a1f';
const t_burr = {
  icon: 1.35, scale: 1.15, ext: 1.85, frames: 4, gait: 90, h: 0.45,
  draw(k, team, f) {
    const T = teamTone(team);
    const a = phase(f);
    // four quick short legs
    for (const [x, s, off] of [[0.3, -1, 0], [0.3, 1, Math.PI], [-0.3, -1, Math.PI], [-0.3, 1, 0]]) {
      const st = f ? Math.sin(a + off) * 0.2 : 0;
      k.tube([x, s * 0.4, x + 0.08 + st, s * 0.78], 0.13, FLESH_D);
    }
    // the long tail, swinging with the gait, its heavy club hung with burrs
    const sw = f ? Math.sin(a) * 0.18 : 0;
    k.tube([-0.5, 0, -0.95, sw * 0.5, -1.3, sw], 0.24, HUSK_D);
    k.solid(pEll(-1.36, sw, 0.27, 0.24), HUSK, { R: 0.27, x: -1.36, y: sw, lift: 0.05, gloss: 0.3 });
    for (const [bx, by] of [[-1.5, -0.12], [-1.44, 0.16], [-1.24, -0.16]]) seedBurr(k, bx, sw + by, 0.09, true);
    // the husk body: two brown halves split by a ridge, the team colour as a saddle band across the middle
    k.solid(pEll(-0.02, 0, 0.66, 0.6), HUSK, { R: 0.66, lift: 0.07, gloss: 0.35 });
    k.solid(pPoly([0.0, -0.6, 0.12, -0.56, 0.12, 0.56, 0.0, 0.6, -0.18, 0.59, -0.28, 0.54, -0.28, -0.54, -0.18, -0.59]), T, { R: 0.58, x: -0.08, gloss: 0.5, lift: 0.04, bev: 0.04 });
    k.groove(0.6, 0, -0.66, 0, 0.035);
    for (const sg of [-1, 1]) k.groove(0.46, sg * 0.3, -0.5, sg * 0.34, 0.02);
    // a few big pale burrs on the back, fore and aft of the band
    for (const [bx, by] of [[0.36, -0.22], [0.38, 0.2], [-0.5, -0.18], [-0.5, 0.2]]) seedBurr(k, bx, by, 0.11, true);
    // the low blunt head with bone jaws
    k.solid(pEll(0.66, 0, 0.22, 0.24), BONE_D, { R: 0.24, x: 0.66, lift: 0.04, gloss: 0.3 });
    for (const sg of [-1, 1]) k.tube([0.74, sg * 0.12, 0.92, sg * 0.1], 0.06, BONE);
    eyes(k, 0.72, 0.1, 0.045, T);
  },
};

// Deep Tier siege (docs/ADVANCED.md 4.2, milestone M6): the Sower, a broad six-legged siege beast carrying a great
// knobbed seed pod on its back, and a sprung bone flail arched over it that flings the pods. The team colour is on
// the hide plates either side; the pod is rust-brown husk with pale seed knobs (the colour of its brambles). Far: a
// wide oval with a round brown hump and a bone arc
const SEEDPOD = '#8b4e25';
const t_sower = {
  icon: 1.3, scale: 1.12, ext: 1.75, frames: 4, gait: 170, h: 0.65,
  draw(k, team, f) {
    const T = teamTone(team);
    const a = phase(f);
    // six short legs, in two tripods
    for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) {
      const x = 0.42 - i * 0.42, off = (i + (sd > 0 ? 1 : 0)) % 2 ? Math.PI : 0;
      const st = f ? Math.sin(a + off) * 0.16 : 0;
      k.tube([x, sd * 0.42, x + 0.06 + st, sd * 0.84], 0.13, FLESH_D);
      k.solid(pEll(x + 0.06 + st, sd * 0.86, 0.07, 0.07), BONE_D, { R: 0.07, x: x + 0.06 + st, y: sd * 0.86, ol: 0, bev: 0.02 });
    }
    // the broad body, team hide plates on the flanks
    k.solid(pBlob([0.72, 0, 0.55, -0.55, -0.3, -0.66, -0.86, -0.36, -0.86, 0.36, -0.3, 0.66, 0.55, 0.55]), FLESH, { R: 0.85, lift: 0.08, gloss: 0.25 });
    for (const sd of [-1, 1]) k.solid(pBlob([0.48, sd * 0.3, 0.3, sd * 0.62, -0.42, sd * 0.64, -0.7, sd * 0.36, -0.2, sd * 0.3]), T, { R: 0.55, x: -0.05, y: sd * 0.46, gloss: 0.45, lift: 0.05 });
    // the seed pod on the back: a rust husk with pale knobs
    k.solid(pEll(-0.22, 0, 0.44, 0.4), SEEDPOD, { R: 0.44, x: -0.22, lift: 0.18, liftA: 0.45, gloss: 0.35 });
    k.groove(0.18, 0, -0.62, 0, 0.03);
    for (const [bx, by] of [[0.02, -0.2], [0.04, 0.18], [-0.24, -0.28], [-0.26, 0.26], [-0.46, -0.12], [-0.46, 0.14], [-0.2, 0]]) k.sphere(bx, by, 0.07, '#e2c38a', { ol: 0, gloss: 0.5 });
    // the bone flail arched over the pod, from the shoulders to a cup behind it
    k.tube([0.42, -0.36, 0.1, -0.5, -0.52, -0.44, -0.78, -0.1], 0.08, BONE);
    k.tube([0.42, 0.36, 0.1, 0.5, -0.52, 0.44, -0.78, 0.1], 0.08, BONE);
    k.solid(pEll(-0.84, 0, 0.14, 0.18), BONE_D, { R: 0.18, x: -0.84, lift: 0.1, bev: 0.04 });
    // the low head with blunt bone tusks
    k.solid(pEll(0.74, 0, 0.2, 0.24), BONE_D, { R: 0.24, x: 0.74, lift: 0.04, gloss: 0.3 });
    for (const sg of [-1, 1]) k.tube([0.82, sg * 0.14, 1.0, sg * 0.2], 0.06, BONE);
    eyes(k, 0.82, 0.1, 0.045, T);
  },
};

// ================================================================== Lumen Accord
function crystal(k, x, y, len, wid, team, rot = 0) {
  // elongated diamond with two facets; team-coloured with a hot pale core
  const c = Math.cos(rot), s = Math.sin(rot);
  const P = (u, v) => [x + u * c - v * s, y + u * s + v * c];
  const tip = P(len, 0), back = P(-len, 0), l = P(0, -wid), r = P(0, wid);
  const T = rgbOf(team);
  k.solid(pPoly([...tip, ...l, ...back, ...r]), T, { R: Math.max(len, wid), x, y, hi: 0.55, lo: 0.35, bev: wid * 0.25 });
  // facet ridge: lit half and shaded half
  const ctx = k.ctx;
  const lit = (k.lx * -s + k.ly * c) < 0; // which half faces the light
  ctx.fillStyle = css(tint(T, 0.45), 0.55);
  ctx.beginPath(); ctx.moveTo(...tip); ctx.lineTo(...(lit ? r : l)); ctx.lineTo(...back); ctx.closePath(); ctx.fill();
  const cc = P(len * 0.05, 0);
  k.glow(cc[0], cc[1], wid * 1.1, tint(T, 0.6), 0.85, true);
}

function halo(k, r = 1.2, a = 0.35, team) { k.glow(0, 0, r, team ? accents(team).violet : VIOLET, a, false); }

const l_worker = {
  icon: 1.4, scale: 1.15, ext: 1.7, frames: 1, hover: 0.35, h: 0,
  draw(k, team, f, cargo) {
    const T = teamTone(team);
    halo(k, 1.15, 0.3, T);
    // two pearl shell halves around a crystal core
    if (cargo === 1) cargoBack(k, 1, 0.85, 0, 0.75);
    if (cargo === 2) { k.glow(0.82, 0, 0.45, FLUX, 0.6); k.sphere(0.82, 0, 0.17, FLUX, { hi: 0.7, gloss: 0.8 }); }
    k.ctx.strokeStyle = css(tint(T, 0.3), 0.7);
    k.ctx.lineWidth = 0.06;
    k.ctx.beginPath(); k.ctx.ellipse(0, 0, 0.82, 0.82, 0, 0, TAU); k.ctx.stroke();
    for (const s of [-1, 1]) {
      const p = new Path2D();
      p.arc(0, 0, 0.7, s > 0 ? 0.35 : Math.PI + 0.35, s > 0 ? Math.PI - 0.35 : TAU - 0.35);
      p.arc(0, s * 0.18, 0.36, s > 0 ? Math.PI - 0.6 : TAU - 0.6, s > 0 ? 0.6 : Math.PI + 0.6, true);
      p.closePath();
      k.solid(p, PEARL, { ...PEARL_O, R: 0.7, y: s * 0.4, gloss: 0.55, lift: 0.05, bev: 0.05 });
    }
    k.glow(0, 0, 0.55, T, 0.7, false);
    k.solid(pPoly(regular(0, 0, 0.3, 4, 0)), T, { R: 0.32, hi: 0.6, lo: 0.3, bev: 0.06 });
    k.glow(0, 0, 0.2, accents(T).teal, 0.9, true);
  },
};

const l_warden = {
  icon: 1.1, scale: 1.1, ext: 1.6, frames: 1, hover: 0.25, h: 0,
  draw(k, team) {
    const T = teamTone(team);
    halo(k, 1.3, 0.3, T);
    // floating energy blades on both flanks
    for (const s of [-1, 1]) {
      k.glow(0.35, s * 0.8, 0.5, T, 0.35, false);
      k.solid(pPoly([1.05, s * 0.66, 0.2, s * 0.94, -0.35, s * 0.78, 0.25, s * 0.74]), T, { R: 0.7, x: 0.3, y: s * 0.8, hi: 0.6, lo: 0.3, bev: 0.05, gloss: 0.5 });
      k.solid(pPoly([0.05, s * 0.62, -0.42, s * 0.74, -0.5, s * 0.52, -0.12, s * 0.46]), SILVER, { ...PEARL_O, R: 0.35, x: -0.25, y: s * 0.6, lift: 0.08 });
    }
    // torso shell: crescent shield in front, pearl body
    k.solid(pBlob([0.25, 0, 0.1, -0.5, -0.45, -0.52, -0.62, 0, -0.45, 0.52, 0.1, 0.5]), SILVER, { ...PEARL_O, R: 0.6, x: -0.15, lift: 0.08 });
    const shield = new Path2D();
    shield.arc(-0.1, 0, 0.82, -1.0, 1.0);
    shield.arc(-0.35, 0, 0.78, 0.82, -0.82, true);
    shield.closePath();
    k.solid(shield, PEARL, { ...PEARL_O, R: 0.6, x: 0.45, lift: 0.1, gloss: 0.6 });
    k.groove(0.62, -0.3, 0.62, 0.3, 0.03);
    // crystal core
    k.glow(-0.15, 0, 0.6, T, 0.6, false);
    k.solid(pPoly(regular(-0.15, 0, 0.3, 6, 0)), T, { R: 0.3, x: -0.15, hi: 0.6, lo: 0.3, bev: 0.06 });
    k.glow(-0.15, 0, 0.18, accents(T).teal, 0.9, true);
  },
};

const l_lancer = {
  icon: 1.1, scale: 1.1, ext: 1.6, frames: 1, hover: 0.3, h: 0,
  draw(k, team) {
    const T = teamTone(team);
    halo(k, 1.25, 0.28, T);
    // floating rear fins
    for (const s of [-1, 1]) {
      k.solid(pPoly([-0.2, s * 0.42, -0.65, s * 0.86, -0.95, s * 0.8, -0.6, s * 0.36]), PEARL, { ...PEARL_O, R: 0.45, x: -0.6, y: s * 0.6, gloss: 0.5, lift: 0.08 });
      k.solid(pPoly([-0.45, s * 0.56, -0.7, s * 0.78, -0.82, s * 0.74, -0.6, s * 0.5]), T, { R: 0.2, x: -0.65, y: s * 0.65, hi: 0.6, bev: 0.03, ol: 0 });
    }
    // long hull
    k.solid(pPoly(sym([0.8, 0, 0.3, -0.36, -0.55, -0.28, -0.8, 0])), PEARL, { ...PEARL_O, R: 0.8, x: 0, lift: 0.1, gloss: 0.55 });
    k.solid(pPoly(sym([0.5, -0.1, -0.5, -0.12])), SILVER, { ...PEARL_O, R: 0.5, bev: 0.03 });
    // team-coloured flank plates along the hull
    for (const s of [-1, 1]) k.solid(pPoly([0.3, s * 0.13, 0.22, s * 0.29, -0.48, s * 0.24, -0.56, s * 0.14]), T, { R: 0.4, x: -0.1, y: s * 0.2, hi: 0.55, lo: 0.3, bev: 0.03, ol: 0 });
    // the lance: crystal through the centre, emitter tip
    k.glow(0.3, 0, 0.75, T, 0.35, false);
    crystal(k, 0.35, 0, 0.95, 0.15, T);
    k.glow(1.28, 0, 0.22, accents(T).teal, 0.95, true);
  },
};

const l_strider = {
  ext: 1.45, frames: 4, h: 1.0, gait: 150,
  draw(k, team, f) {
    const T = teamTone(team);
    const a = phase(f);
    // three long jointed legs: armoured pearl thighs, slender silver shins, crystal feet
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * TAU + Math.PI / 3 + (f ? Math.sin(a + (i * TAU) / 3) * 0.16 : 0);
      const c = Math.cos(ang), s = Math.sin(ang);
      const P = (u, v) => [c * u - s * v, s * u + c * v];
      const [kx, ky] = P(0.66, 0.14);
      const [fx, fy] = P(1.05, 0.02);
      k.tube([kx, ky, fx, fy], 0.08, SILVER);
      k.solid(pPoly([...P(0.22, -0.12), ...P(0.7, 0.04), ...P(0.72, 0.22), ...P(0.24, 0.16)]), PEARL, { ...PEARL_O, R: 0.3, x: c * 0.47, y: s * 0.47, lift: 0.06 });
      k.solid(pPoly([...P(0.4, 0.0), ...P(0.62, 0.07), ...P(0.62, 0.13), ...P(0.4, 0.08)]), T, { R: 0.12, x: c * 0.5, y: s * 0.5, hi: 0.6, bev: 0.02, ol: 0 });
      k.solid(pPoly(regular(fx, fy, 0.07, 4, ang)), T, { R: 0.07, x: fx, y: fy, bev: 0.02, ol: 0 });
    }
    halo(k, 1.0, 0.35, T);
    // hexagonal pearl carapace split open over a big crystal
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * TAU + Math.PI;
      const c = Math.cos(ang), s = Math.sin(ang);
      const P = (u, v) => [c * u - s * v, s * u + c * v];
      const pts = [...P(0.58, 0), ...P(0.42, -0.36), ...P(0.18, -0.3), ...P(0.3, 0), ...P(0.18, 0.3), ...P(0.42, 0.36)];
      k.solid(pPoly(pts), PEARL, { ...PEARL_O, R: 0.4, x: c * 0.4, y: s * 0.4, gloss: 0.45, lift: 0.08 });
      k.groove(...P(0.48, -0.2), ...P(0.48, 0.2), 0.025);
    }
    k.glow(0, 0, 0.62, T, 0.55, false);
    k.solid(pPoly(regular(0, 0, 0.32, 6, Math.PI / 6)), T, { R: 0.32, hi: 0.6, lo: 0.3, bev: 0.07 });
    k.solid(pPoly(regular(0, 0, 0.17, 6, 0)), tint(T, 0.35), { R: 0.17, hi: 0.5, bev: 0.04, ol: 0 });
    k.glow(0, 0, 0.16, accents(T).teal, 0.9, true);
    // twin emitters pointing forward
    for (const s of [-1, 1]) { k.tube([0.3, s * 0.12, 0.62, s * 0.1], 0.07, SILVER); k.glow(0.64, s * 0.1, 0.1, accents(T).teal, 0.9, true); }
  },
};

const l_glider = {
  ext: 1.5, frames: 1, h: 0,
  draw(k, team) {
    const T = teamTone(team);
    halo(k, 1.3, 0.3, T);
    // crescent wings
    for (const s of [-1, 1]) {
      const w = new Path2D();
      w.moveTo(0.55, s * 0.12);
      w.quadraticCurveTo(0.2, s * 0.85, -0.55, s * 1.05);
      w.quadraticCurveTo(-0.2, s * 0.6, -0.45, s * 0.14);
      w.closePath();
      k.solid(w, PEARL, { ...PEARL_O, R: 0.7, x: 0, y: s * 0.55, gloss: 0.45, lift: 0.05 });
      // team-coloured wing panel behind the leading edge: the team colour reads at normal zoom too, also over lava
      const pn = new Path2D();
      pn.moveTo(0.32, s * 0.2);
      pn.quadraticCurveTo(0.02, s * 0.68, -0.42, s * 0.86);
      pn.quadraticCurveTo(-0.2, s * 0.52, -0.36, s * 0.2);
      pn.closePath();
      k.solid(pn, T, { R: 0.5, x: -0.1, y: s * 0.5, hi: 0.55, lo: 0.3, bev: 0.04, gloss: 0.35, ol: 0 });
      // team energy edge along the wing
      k.ctx.strokeStyle = css(tint(T, 0.2), 0.95);
      k.ctx.lineWidth = 0.09;
      k.ctx.beginPath(); k.ctx.moveTo(0.45, s * 0.24); k.ctx.quadraticCurveTo(0.12, s * 0.78, -0.48, s * 0.96); k.ctx.stroke();
      // floating wingtip shard
      crystal(k, -0.82, s * 1.0, 0.2, 0.07, T, s * 0.5);
      k.glow(-0.5, s * 0.18, 0.16, accents(T).teal, 0.7, true);
    }
    // body and crystal spine
    k.solid(pPoly(sym([0.95, 0, 0.35, -0.2, -0.55, -0.16, -0.7, 0])), SILVER, { ...PEARL_O, R: 0.7, lift: 0.08, gloss: 0.4 });
    crystal(k, 0.1, 0, 0.62, 0.12, T);
  },
};

// Deep Tier support (docs/ADVANCED.md 4.3, milestone M4): a tall, thin crystal singer; a bell-shaped head rings with
// resonance lines, a long bright spike runs forward through it; far: a thin bright spike
const l_cantor = {
  icon: 1.2, scale: 1.1, ext: 1.7, frames: 1, hover: 0.3, h: 0,
  draw(k, team) {
    const T = teamTone(team);
    halo(k, 1.2, 0.3, T);
    // two trailing ribbons
    for (const s of [-1, 1]) {
      k.ctx.strokeStyle = css(tint(T, 0.25), 0.8);
      k.ctx.lineWidth = 0.07;
      k.ctx.beginPath(); k.ctx.moveTo(-0.2, s * 0.14); k.ctx.quadraticCurveTo(-0.7, s * 0.5, -1.05, s * 0.3); k.ctx.stroke();
    }
    // slender pearl body
    k.solid(pPoly(sym([0.35, -0.14, -0.2, -0.2, -0.85, -0.08, -0.95, 0])), PEARL, { ...PEARL_O, R: 0.7, x: -0.3, lift: 0.08, gloss: 0.5 });
    k.solid(pPoly(sym([0.1, -0.08, -0.6, -0.06])), T, { R: 0.4, x: -0.25, hi: 0.55, lo: 0.3, bev: 0.03, ol: 0 });
    // the bell head: a pearl dome with a team-coloured rim and resonance rings
    k.solid(pEll(0.3, 0, 0.36, 0.42), T, { R: 0.42, x: 0.3, hi: 0.55, lo: 0.3, bev: 0.06 });
    k.solid(pEll(0.27, 0, 0.27, 0.32), PEARL, { ...PEARL_O, R: 0.32, x: 0.27, gloss: 0.6, lift: 0.06 });
    k.ctx.strokeStyle = css(accents(T).teal, 0.8);
    k.ctx.lineWidth = 0.035;
    for (const r of [0.5, 0.62]) { k.ctx.beginPath(); k.ctx.ellipse(0.3, 0, r * 0.86, r, 0, -1.1, 1.1); k.ctx.stroke(); }
    // the singing spike through the bell
    k.glow(0.75, 0, 0.5, T, 0.35, false);
    crystal(k, 0.62, 0, 0.62, 0.08, T);
    k.glow(1.22, 0, 0.18, accents(T).teal, 0.95, true);
  },
};

// Deep Tier utility (docs/ADVANCED.md 4.3, milestone M5): the Carillon, a squat three-legged walker under a flat pearl
// dome, with three crystal bells hung from silver yokes round it; far: a round dome with three bright bells
function bell(k, x, y, ang, T) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u, v) => [x + u * c - v * s, y + u * s + v * c];
  // the yoke from the dome, then a big bell hung outside the dome's edge (M5 review: the small ones read as a dome
  // with tips): a rounded crown widening to a pale lip round a dark mouth, team crystal, a glowing clapper
  k.tube([...P(-0.3, 0), ...P(0, 0)], 0.1, SILVER);
  k.solid(pPoly([...P(-0.06, -0.14), ...P(0.3, -0.28), ...P(0.36, 0), ...P(0.3, 0.28), ...P(-0.06, 0.14)]), T, { R: 0.3, x, y, hi: 0.6, lo: 0.3, bev: 0.05, lift: 0.1 });
  k.solid(pPoly([...P(0.28, -0.31), ...P(0.42, -0.27), ...P(0.42, 0.27), ...P(0.28, 0.31)]), tint(T, 0.45), { R: 0.16, x, y, bev: 0.02 });
  k.solid(pPoly([...P(0.33, -0.2), ...P(0.4, -0.12), ...P(0.42, 0), ...P(0.4, 0.12), ...P(0.33, 0.2)]), '#1c2230', { R: 0.12, x, y, bev: 0, ol: 0, hi: 0.2 });
  k.glow(...P(0.36, 0), 0.12, accents(T).teal, 0.9, true);
}
const l_carillon = {
  icon: 1.3, scale: 1.1, ext: 1.7, frames: 4, gait: 150, h: 0.6,
  draw(k, team, f) {
    const T = teamTone(team);
    const a = phase(f);
    // three short thick legs
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * TAU + Math.PI / 3 + (f ? Math.sin(a + (i * TAU) / 3) * 0.14 : 0);
      const c = Math.cos(ang), sn = Math.sin(ang);
      k.tube([c * 0.3, sn * 0.3, c * 0.78, sn * 0.78], 0.16, SILVER);
      k.solid(pEll(c * 0.8, sn * 0.8, 0.12, 0.12), PEARL, { ...PEARL_O, R: 0.12, x: c * 0.8, y: sn * 0.8, bev: 0.03 });
    }
    halo(k, 1.15, 0.3, T);
    // the flat pearl dome with a team-coloured band
    k.solid(pPoly(regular(0, 0, 0.6, 9, 0)), PEARL, { ...PEARL_O, R: 0.6, lift: 0.1, gloss: 0.45 });
    k.solid(pPoly(regular(0, 0, 0.44, 9, 0)), T, { R: 0.44, hi: 0.55, lo: 0.3, bev: 0.05 });
    k.solid(pPoly(regular(0, 0, 0.26, 9, 0)), PEARL, { ...PEARL_O, R: 0.26, gloss: 0.6, lift: 0.04 });
    k.glow(0, 0, 0.14, accents(T).teal, 0.85, true);
    // the three bells, one ahead and two behind
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * TAU;
      bell(k, Math.cos(ang) * 0.72, Math.sin(ang) * 0.72, ang, T);
    }
  },
};

// Deep Tier siege (docs/ADVANCED.md 4.3, milestone M6): the Heliostat, a tall four-legged crystal walker carrying its
// mirrors folded shut, a closed bud of six pearl petals round a team crystal lens. Unfolded (l_helio_d), the legs
// splay to planted pads and the six petals open into a wide flat ring of mirrors round the lens, which turns to aim
// (two cached layers like the anchored Jackrig): far, folded a small bud on legs, unfolded a big pale flower
function helioLegs(k, out, f) {
  const a = phase(f);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * TAU + Math.PI / 4 + (f ? Math.sin(a + i * Math.PI) * 0.16 : 0);
    const c = Math.cos(ang), sn = Math.sin(ang), L = 0.55 + 0.4 * out;
    k.tube([c * 0.2, sn * 0.2, c * L, sn * L], 0.1, SILVER);
    k.solid(pEll(c * L, sn * L, 0.1, 0.1), PEARL, { ...PEARL_O, R: 0.1, x: c * L, y: sn * L, bev: 0.03 });
  }
}
function helioPetal(k, ang, r0, r1, w, col) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u, v) => [u * c - v * s, u * s + v * c];
  k.solid(pPoly([...P(r0, -w * 0.5), ...P(r1, -w), ...P(r1 + w * 0.4, 0), ...P(r1, w), ...P(r0, w * 0.5)]), col, { ...PEARL_O, R: r1 - r0, x: c * (r0 + r1) / 2, y: s * (r0 + r1) / 2, bev: 0.03, gloss: 0.5 });
}
const l_helio = {
  icon: 1.3, scale: 1.1, ext: 1.6, frames: 4, gait: 160, h: 0.9,
  draw(k, team, f) {
    const T = teamTone(team);
    helioLegs(k, 0, f);
    halo(k, 1.0, 0.25, T);
    // the closed bud: six petals folded up round the lens
    k.solid(pPoly(regular(0, 0, 0.5, 6, 0)), SILVER, { R: 0.5, lift: 0.14, liftA: 0.5 });
    for (let i = 0; i < 6; i++) helioPetal(k, (i / 6) * TAU + Math.PI / 6, 0.12, 0.42, 0.18, PEARL);
    k.solid(pPoly(regular(0, 0, 0.2, 6, Math.PI / 6)), T, { R: 0.2, hi: 0.6, lo: 0.3, bev: 0.04, lift: 0.06 });
    k.glow(0, 0, 0.12, accents(T).teal, 0.85, true);
    // the small glint emitter forward
    k.tube([0.3, 0, 0.62, 0], 0.07, SILVER);
    k.glow(0.64, 0, 0.1, accents(T).teal, 0.9, true);
  },
};
const l_helio_d = {
  icon: 1.3, scale: 1.1, ext: 2.0, frames: 1, h: 0.7,
  base(k, team) {
    const T = teamTone(team);
    helioLegs(k, 1, 0);
    // the opened mirror ring: six wide petals, alternate ones edged with the team colour
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * TAU + Math.PI / 6;
      helioPetal(k, ang, 0.3, 1.05, 0.34, i % 2 ? PEARL : tint(rgbOf(T), 0.55));
      helioPetal(k, ang, 0.42, 0.92, 0.2, '#d7f4ff');
    }
    k.solid(pPoly(regular(0, 0, 0.4, 6, 0)), SILVER, { R: 0.4, lift: 0.08 });
  },
  top(k, team) {
    const T = teamTone(team);
    // the lens on its yoke, aiming ahead: a team crystal disc with a bright focus and a short collimator
    k.tube([0, 0, 0.5, 0], 0.12, SILVER, { lift: 0.12 });
    k.solid(pEll(0, 0, 0.3, 0.3), T, { R: 0.3, hi: 0.6, lo: 0.3, bev: 0.05, lift: 0.16, gloss: 0.5 });
    k.glow(0.04, 0, 0.18, accents(T).teal, 0.9, true);
    k.glow(0.54, 0, 0.12, '#ffffff', 0.9, true);
  },
  draw(k, team) { this.base(k, team); this.top(k, team); },
};

// ================================================================== the pinnacles (Deep Tier M7, docs/ADVANCED.md 4.1-4.3)
// Each is drawn at its large radius (1.0, 0.75, 1.0 tiles) with a silhouette of its own, readable at far zoom: the
// Dockbarge a long flying hull with a gun deck along both flanks, the Rootmaw a domed tuber on root legs with a
// thorn crown and a ringed maw, the Gloriole a four-pointed star of pearl vanes round a big team crystal.

// a flying repair barge: a long keel hull on four lift fans, a gun deck of three short barrels along each flank (the
// Broadside), a hazard-banded crane gantry over the deck (the Field Dock) and team-coloured deck plates
const f_dock = {
  icon: 1.0, ext: 1.5, frames: 1, h: 0,
  draw(k, team) {
    const T = teamTone(team), A = accents(T);
    // four rotor pods on outriggers at the corners (far zoom: a thick grey block with four circles)
    for (const [fx, fy] of [[0.62, -0.86], [0.62, 0.86], [-0.66, -0.86], [-0.66, 0.86]]) {
      k.tube([fx, fy * 0.5, fx, fy * 0.8], 0.16, GUN, { cap: 'butt' });
      k.solid(pEll(fx, fy, 0.33, 0.33), GUN, { R: 0.33, x: fx, y: fy, lift: 0.05, gloss: 0.3 });
      k.solid(pEll(fx, fy, 0.25, 0.25), '#161a1f', { R: 0.25, x: fx, y: fy, ol: 0, hi: 0.1 });
      k.tube([fx - 0.22, fy, fx + 0.22, fy], 0.06, STEEL, { cap: 'butt' });
      k.tube([fx, fy - 0.22, fx, fy + 0.22], 0.06, STEEL, { cap: 'butt' });
      k.solid(pEll(fx, fy, 0.08, 0.08), T, { R: 0.08, x: fx, y: fy, bev: 0.02 });
    }
    // the barge hull: a broad rectangle with chamfered corners, steel, a team-coloured deck
    k.solid(pPoly(sym([1.2, 0, 1.12, -0.5, 0.95, -0.6, -0.98, -0.6, -1.14, -0.46, -1.18, 0])), STEEL, { R: 1.0, lift: 0.1, gloss: 0.3 });
    k.solid(pPoly(sym([1.0, 0, 0.94, -0.42, -0.94, -0.44, -1.02, 0])), T, { R: 0.85, x: -0.02, bev: 0.04, gloss: 0.3, lift: 0.03 });
    k.groove(0.45, -0.42, 0.45, 0.42); k.groove(-0.4, -0.44, -0.4, 0.44);
    // the gun deck: three short barrels out of each flank, in dark sponsons (the Broadside)
    for (const sg of [-1, 1]) {
      k.solid(pRect(-0.72, sg * 0.56 - 0.08, 1.2, 0.16, 0.05), DARK, { R: 0.6, x: -0.12, y: sg * 0.58, lift: 0.04 });
      for (const bx of [-0.52, -0.12, 0.28]) k.tube([bx, sg * 0.6, bx, sg * 0.8], 0.09, GUN, { cap: 'butt', lift: 0.04 });
    }
    // the hanging crane gantry: a hazard-banded beam across the deck on two posts, the hook block below it
    for (const sg of [-1, 1]) k.solid(pRect(-0.26, sg * 0.34 - 0.07, 0.14, 0.14, 0.03), GUN, { R: 0.1, x: -0.19, y: sg * 0.34, lift: 0.12 });
    k.solid(pRect(-0.3, -0.42, 0.22, 0.84, 0.04), A.hazard, { R: 0.45, x: -0.19, lift: 0.14, bev: 0.03 });
    k.stripes(pRect(-0.28, -0.4, 0.18, 0.8), A.hazard, DARK, 0.07);
    k.tube([-0.19, 0, -0.19, 0.16], 0.03, DARK);
    k.solid(pRect(-0.26, 0.14, 0.14, 0.12, 0.03), DARK, { R: 0.1, x: -0.19, y: 0.2, lift: 0.06 });
    // the bridge at the bow with a long window strip
    k.solid(pPoly(sym([1.1, 0, 0.98, -0.24, 0.66, -0.26, 0.64, 0])), GUN, { R: 0.3, x: 0.86, lift: 0.08 });
    k.glass(pPoly(sym([1.05, 0, 0.95, -0.15, 0.84, -0.15, 0.84, 0])), 0.92, 0, 0.16);
    k.rivet(0.9, -0.5); k.rivet(0.9, 0.5); k.rivet(-0.92, -0.5); k.rivet(-0.92, 0.5);
  },
};

// a domed tuber on six root legs: a heavy bark dome with a crown of team-coloured thorns, a ringed maw at the
// front lined with inward teeth, two thick tendrils curling out beside it (its Drain lash)
const t_rootmaw = {
  icon: 1.15, ext: 1.6, frames: 4, gait: 190, h: 1.0,
  draw(k, team, f) {
    const T = teamTone(team), A = accents(T);
    const a = phase(f);
    // six root legs, gnarled, splayed
    for (let i = 0; i < 6; i++) {
      const s = i < 3 ? -1 : 1, j = i % 3, x = 0.35 - j * 0.42;
      const st = f ? Math.sin(a + j * 2.1 + (s > 0 ? Math.PI : 0)) * 0.14 : 0;
      k.tube([x, s * 0.45, x + 0.12 + st, s * 0.92, x - 0.04 + st, s * 1.08], 0.2, FLESH_D);
      k.tube([x - 0.04 + st, s * 1.08, x - 0.14 + st, s * 1.16], 0.07, BONE_D);
    }
    // the tendrils beside the maw
    for (const sg of [-1, 1]) {
      k.tube([0.5, sg * 0.4, 0.92, sg * 0.66, 1.14, sg * 0.4, 1.04, sg * 0.2], 0.1, SINEW);
      k.sphere(1.04, sg * 0.2, 0.06, A.amber, { ol: 0, hi: 0.7 });
    }
    // the dome: bark, heavy, and a darker ring at its base
    k.solid(pBlob([0.78, 0, 0.62, -0.7, -0.1, -0.86, -0.82, -0.62, -0.98, 0, -0.82, 0.62, -0.1, 0.86, 0.62, 0.7]), '#5a4630', { R: 0.95, x: -0.08, lift: 0.18, liftA: 0.45, gloss: 0.25 });
    k.solid(pBlob([0.6, 0, 0.46, -0.54, -0.1, -0.66, -0.66, -0.48, -0.78, 0, -0.66, 0.48, -0.1, 0.66, 0.46, 0.54]), FLESH, { R: 0.75, x: -0.1, lift: 0.06, gloss: 0.3, ol: 0 });
    // bark seams
    for (const ang of [-2.2, -1.2, 1.2, 2.2]) k.groove(-0.1 + Math.cos(ang) * 0.25, Math.sin(ang) * 0.25, -0.1 + Math.cos(ang) * 0.62, Math.sin(ang) * 0.6, 0.035);
    // the thorn crown: seven team thorns round the top of the dome
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * TAU + 0.45, cx = -0.12 + Math.cos(ang) * 0.36, cy = Math.sin(ang) * 0.36;
      const tx = -0.12 + Math.cos(ang) * 0.72, ty = Math.sin(ang) * 0.7, px = -Math.sin(ang) * 0.1, py = Math.cos(ang) * 0.1;
      k.solid(pPoly([cx + px, cy + py, tx, ty, cx - px, cy - py]), T, { R: 0.3, x: (cx + tx) / 2, y: (cy + ty) / 2, lift: 0.08, gloss: 0.4, bev: 0.03 });
    }
    k.solid(pEll(-0.12, 0, 0.24, 0.24), T, { R: 0.24, x: -0.12, lift: 0.1, gloss: 0.45 });
    // the maw at the front: a dark ring with bone teeth pointing in
    k.solid(pEll(0.62, 0, 0.26, 0.34), '#1c120c', { R: 0.34, x: 0.62, bev: 0.04 });
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * TAU, ex = 0.62 + Math.cos(ang) * 0.24, ey = Math.sin(ang) * 0.31;
      k.solid(pPoly([ex + Math.sin(ang) * 0.05, ey - Math.cos(ang) * 0.05, 0.62 + Math.cos(ang) * 0.1, Math.sin(ang) * 0.13, ex - Math.sin(ang) * 0.05, ey + Math.cos(ang) * 0.05]), BONE, { R: 0.1, x: ex, y: ey, ol: 0, hi: 0.6 });
    }
    k.glow(0.62, 0, 0.12, '#c0463c', 0.6, false);
  },
};

// a many-pointed star: four long pearl vanes (their inner halves in the team colour) and four short ones between
// them round a big faceted team crystal, a wide halo. Settled (Covering Light on), a second look: every point flares
// outward (longer, wider apart, a bright tip), and a pale ring of light lies round the core, so the cover reads at a
// glance (ADVANCED.md 4.3 "Reads as"); far zoom: a bright star either way
function lodeStar(k, team, open) {
  const T = teamTone(team), A = accents(T);
  halo(k, open ? 1.6 : 1.4, open ? 0.42 : 0.3, T);
  const L = open ? 1.22 : 1.08, Ls = open ? 0.86 : 0.66, W = open ? 0.27 : 0.22;
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0, ang = (i / 8) * TAU, c = Math.cos(ang), sn = Math.sin(ang);
    const P = (u, v) => [u * c - v * sn, u * sn + v * c];
    const len = long ? L : Ls, w = long ? W : W * 0.7;
    const vane = pPoly([...P(0.28, -w), ...P(len, 0), ...P(0.28, w), ...P(0.18, 0)]);
    k.solid(vane, PEARL, { ...PEARL_O, R: 0.6, x: c * len * 0.55, y: sn * len * 0.55, lift: 0.06, gloss: 0.45 });
    if (long) {
      const inner = pPoly([...P(0.3, -w * 0.62), ...P(len * 0.7, 0), ...P(0.3, w * 0.62), ...P(0.22, 0)]);
      k.solid(inner, T, { R: 0.4, x: c * 0.5, y: sn * 0.5, hi: 0.55, lo: 0.3, bev: 0.03, gloss: 0.35, ol: 0 });
    }
    k.glow(c * (len - 0.06), sn * (len - 0.06), open ? 0.16 : 0.1, A.teal, open ? 1 : 0.75, true);
  }
  if (open) {
    k.ctx.strokeStyle = css('#dff2ff', 0.75);
    k.ctx.lineWidth = 0.06;
    k.ctx.beginPath(); k.ctx.arc(0, 0, 0.56, 0, TAU); k.ctx.stroke();
  }
  // the core: a big octagonal team crystal, a pale facet, a hot centre
  k.solid(pPoly(regular(0, 0, 0.42, 8, TAU / 16)), SILVER, { ...PEARL_O, R: 0.42, lift: 0.1, gloss: 0.4 });
  k.solid(pPoly(regular(0, 0, 0.32, 8, TAU / 16)), T, { R: 0.32, hi: 0.6, lo: 0.3, bev: 0.05, gloss: 0.5, lift: 0.04 });
  k.solid(pPoly([0, -0.32, 0.12, -0.05, 0, 0.02, -0.12, -0.05]), '#eef6ff', { R: 0.15, y: -0.12, ol: 0, hi: 0.4 });
  k.glow(0, 0, open ? 0.26 : 0.2, A.teal, 0.9, true);
}
const l_lode = {
  icon: 1.0, ext: 1.6, frames: 1, h: 0,
  draw(k, team) { lodeStar(k, team, false); },
  settled(k, team) { lodeStar(k, team, true); },
};

export const MODELS = { f_worker, f_rifle, f_gren, f_walker, f_hawk, t_worker, t_skitter, t_spitter, t_ravager, t_wasp, l_worker, l_warden, l_lancer, l_strider, l_glider, f_fitter, t_grafter, l_cantor, f_outrig, f_outrig_d, t_burr, l_carillon, f_breaker, t_sower, l_helio, l_helio_d, f_dock, t_rootmaw, l_lode };
export { Kit };
