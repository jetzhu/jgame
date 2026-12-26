// Procedural speaker portraits, site icons and the threat mark (docs/CAMPAIGN.md 8.7). No image files: each picture
// is drawn once into a small canvas and cached.
//
//   portrait(id, size = 64)      -> canvas: a rounded frame in the speaker's colour, a silhouette, a glyph, scanlines
//   portraitURL(id, size = 64)   -> data URL of the same (for <img> in HTML strings)
//   siteIcon(site, size = 24)    -> canvas for a SITES key of campaign/map.js (flux drop, ore block, mast, ...), or a
//                                   drawing's own name (Chapter 2's sites: starmap2.js SITE_ICON2)
//   threatMark(n, size = 24)     -> canvas: n filled marks of 4
// Speakers come from the active chapter's table (campaign/shell.js speakerOf: color, glyph, silhouette, rim), so
// Chapter 2's four new voices (Brask, Mott, Burl, Orune) draw too. An unknown id gets a plain grey frame.
import { speakerOf } from '../campaign/shell.js';

const cache = new Map();

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function shade(hex, k) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const ch = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

// ---------------------------------------------------------------- silhouettes (drawn in a 64 x 64 box)

const SIL = {
  helmet(g, col) { // Varga: a work helmet with a brim and a lamp
    g.fillStyle = col;
    g.beginPath(); g.ellipse(32, 64, 22, 14, 0, Math.PI, 0); g.fill(); // shoulders
    g.fillRect(27, 40, 10, 10); // neck
    g.beginPath(); g.ellipse(32, 34, 11, 13, 0, 0, Math.PI * 2); g.fill(); // head
    g.beginPath(); g.arc(32, 28, 14, Math.PI, 0); g.fill(); // helmet dome
    g.fillRect(15, 27, 34, 4); // brim
    g.fillStyle = '#ffe9a0'; g.fillRect(29, 17, 6, 4); // lamp
  },
  flightcap(g, col) { // Penn: a flight cap with goggles pushed up
    g.fillStyle = col;
    g.beginPath(); g.ellipse(32, 64, 21, 13, 0, Math.PI, 0); g.fill();
    g.fillRect(27, 40, 10, 10);
    g.beginPath(); g.ellipse(32, 33, 11, 13, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(32, 30, 13, Math.PI * 1.05, Math.PI * 1.95); g.fill();
    g.fillRect(19, 30, 4, 12); g.fillRect(41, 30, 4, 12); // ear flaps
    g.fillStyle = '#1a2a38'; g.beginPath(); g.arc(26, 22, 4, 0, Math.PI * 2); g.arc(38, 22, 4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#cfe8ff'; g.lineWidth = 1; g.beginPath(); g.arc(26, 22, 4, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(38, 22, 4, 0, Math.PI * 2); g.stroke();
  },
  collar(g, col) { // Hale: a high collar and a neat parting
    g.fillStyle = col;
    g.beginPath(); g.moveTo(8, 64); g.lineTo(18, 46); g.lineTo(32, 54); g.lineTo(46, 46); g.lineTo(56, 64); g.fill();
    g.fillStyle = '#f4f0e0'; g.beginPath(); g.moveTo(24, 46); g.lineTo(32, 56); g.lineTo(40, 46); g.lineTo(36, 44); g.lineTo(32, 49); g.lineTo(28, 44); g.fill();
    g.fillStyle = col;
    g.beginPath(); g.ellipse(32, 31, 11, 14, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(32, 26, 12, Math.PI, Math.PI * 2); g.fill();
    g.fillStyle = '#0006'; g.fillRect(35, 14, 2, 8);
  },
  officerscap(g, col) { // Strand: a peaked officer's cap
    g.fillStyle = col;
    g.beginPath(); g.ellipse(32, 64, 23, 14, 0, Math.PI, 0); g.fill();
    g.fillRect(27, 40, 10, 10);
    g.beginPath(); g.ellipse(32, 34, 11, 13, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(16, 24); g.lineTo(48, 24); g.lineTo(44, 14); g.lineTo(20, 14); g.fill(); // crown
    g.fillStyle = '#0008'; g.fillRect(17, 24, 30, 3); // band
    g.fillStyle = col; g.beginPath(); g.ellipse(32, 28, 15, 3, 0, 0, Math.PI); g.fill(); // peak
    g.fillStyle = '#ffd76a'; g.fillRect(30, 17, 4, 4);
  },
  tendrils(g, col) { // Old Marrow: a mass of tendrils around a maw
    g.strokeStyle = col; g.lineCap = 'round';
    for (let i = 0; i < 11; i++) {
      const a = Math.PI * (0.9 + (i / 10) * 1.2);
      g.lineWidth = 5 - (i % 3);
      g.beginPath();
      g.moveTo(32, 40);
      g.quadraticCurveTo(32 + Math.cos(a) * 18 + (i % 2 ? 6 : -6), 40 + Math.sin(a) * 14, 32 + Math.cos(a) * 30, 40 + Math.sin(a) * 30);
      g.stroke();
    }
    g.fillStyle = col; g.beginPath(); g.ellipse(32, 44, 18, 14, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1a0c02'; g.beginPath(); g.ellipse(32, 46, 9, 6, 0, 0, Math.PI * 2); g.fill();
  },
  crystalhead(g, col) { // Ilun: a faceted crystal head on a narrow neck
    g.fillStyle = col;
    g.beginPath(); g.moveTo(14, 64); g.lineTo(26, 48); g.lineTo(38, 48); g.lineTo(50, 64); g.fill();
    g.beginPath(); g.moveTo(32, 6); g.lineTo(46, 26); g.lineTo(40, 46); g.lineTo(24, 46); g.lineTo(18, 26); g.closePath(); g.fill();
    g.strokeStyle = '#ffffff66'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(32, 6); g.lineTo(32, 46); g.moveTo(18, 26); g.lineTo(46, 26); g.moveTo(24, 46); g.lineTo(32, 26); g.lineTo(40, 46); g.stroke();
  },
  highcollar(g, col) { // Brask: a tall stiff collar to the ears, hair drawn up, a pin at the throat
    g.fillStyle = col;
    g.beginPath(); g.moveTo(6, 64); g.lineTo(16, 47); g.lineTo(48, 47); g.lineTo(58, 64); g.fill(); // shoulders
    g.beginPath(); g.ellipse(32, 31, 10, 13, 0, 0, Math.PI * 2); g.fill(); // head
    g.beginPath(); g.ellipse(32, 17, 8, 6, 0, 0, Math.PI * 2); g.fill(); // hair drawn up
    g.beginPath(); g.moveTo(19, 52); g.lineTo(21, 34); g.lineTo(27, 44); g.lineTo(32, 50); g.lineTo(37, 44); g.lineTo(43, 34); g.lineTo(45, 52); g.closePath(); g.fill(); // the collar
    g.strokeStyle = '#00000055'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(21, 34); g.lineTo(27, 44); g.lineTo(32, 50); g.lineTo(37, 44); g.lineTo(43, 34); g.stroke();
    g.fillStyle = '#ffe08a'; g.beginPath(); g.arc(32, 53, 2, 0, Math.PI * 2); g.fill(); // the pin
  },
  spectacles(g, col) { // Mott: an old surveyor, bald crown, round spectacles, a short beard
    g.fillStyle = col;
    g.beginPath(); g.ellipse(32, 64, 21, 13, 0, Math.PI, 0); g.fill();
    g.fillRect(27, 41, 10, 9);
    g.beginPath(); g.ellipse(32, 31, 12, 14, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(32, 42, 8, 6, 0, 0, Math.PI); g.fill(); // beard
    g.fillRect(18, 27, 3, 9); g.fillRect(43, 27, 3, 9); // the fringe left at the sides
    g.strokeStyle = '#ffe9c8'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(27, 31, 4, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(37, 31, 4, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(31, 31); g.lineTo(33, 31); g.stroke();
  },
  smalltendrils(g, col) { // Burl: a young seed-body, a few short tendrils, one eye-pit
    g.strokeStyle = col; g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (1.05 + (i / 5) * 0.9);
      g.lineWidth = 3 - (i % 2);
      g.beginPath();
      g.moveTo(32, 38);
      g.quadraticCurveTo(32 + Math.cos(a) * 12 + (i % 2 ? 4 : -4), 38 + Math.sin(a) * 10, 32 + Math.cos(a) * 19, 38 + Math.sin(a) * 19);
      g.stroke();
    }
    g.fillStyle = col;
    g.beginPath(); g.ellipse(32, 46, 14, 16, 0, 0, Math.PI * 2); g.fill(); // the seed
    g.beginPath(); g.moveTo(14, 64); g.quadraticCurveTo(32, 54, 50, 64); g.fill(); // roots
    g.fillStyle = '#132006'; g.beginPath(); g.ellipse(32, 46, 4, 5, 0, 0, Math.PI * 2); g.fill(); // eye-pit
    g.fillStyle = '#e6ff9a'; g.beginPath(); g.arc(33, 45, 1.2, 0, Math.PI * 2); g.fill();
  },
  crownofshards(g, col) { // Orune: a broad faceted head under a crown of upright shards
    g.fillStyle = col;
    g.beginPath(); g.moveTo(10, 64); g.lineTo(24, 50); g.lineTo(40, 50); g.lineTo(54, 64); g.fill();
    g.beginPath(); g.moveTo(32, 18); g.lineTo(47, 30); g.lineTo(42, 50); g.lineTo(22, 50); g.lineTo(17, 30); g.closePath(); g.fill(); // head
    for (const [x, h, w] of [[19, 13, 4], [25, 18, 4], [32, 22, 5], [39, 18, 4], [45, 13, 4]]) { // the crown
      g.beginPath(); g.moveTo(x - w, 26); g.lineTo(x, 26 - h); g.lineTo(x + w, 26); g.closePath(); g.fill();
    }
    g.strokeStyle = '#ffffff55'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(17, 30); g.lineTo(47, 30); g.moveTo(32, 18); g.lineTo(32, 50); g.moveTo(22, 50); g.lineTo(32, 38); g.lineTo(42, 50); g.stroke();
  },
  none(g, col) {
    g.fillStyle = col;
    g.beginPath(); g.ellipse(32, 64, 22, 14, 0, Math.PI, 0); g.fill();
    g.beginPath(); g.ellipse(32, 34, 11, 13, 0, 0, Math.PI * 2); g.fill();
  },
};
const SIL_KEY = {
  helmet: 'helmet', 'flight cap': 'flightcap', collar: 'collar', "officer's cap": 'officerscap', tendrils: 'tendrils', 'crystal head': 'crystalhead',
  'high collar': 'highcollar', spectacles: 'spectacles', 'small tendrils': 'smalltendrils', 'crown of shards': 'crownofshards',
};

// ---------------------------------------------------------------- glyphs (drawn in a 14 x 14 box at the origin)

const GLYPH = {
  wrench(g) { g.lineWidth = 2.5; g.beginPath(); g.moveTo(3, 11); g.lineTo(9, 5); g.stroke(); g.beginPath(); g.arc(10, 4, 3, 0.8, Math.PI * 2.2); g.stroke(); },
  wing(g) { g.beginPath(); g.moveTo(1, 9); g.quadraticCurveTo(7, 1, 13, 3); g.quadraticCurveTo(9, 6, 11, 7); g.quadraticCurveTo(6, 8, 7, 11); g.closePath(); g.fill(); },
  diamond(g) { g.beginPath(); g.moveTo(7, 1); g.lineTo(13, 7); g.lineTo(7, 13); g.lineTo(1, 7); g.closePath(); g.fill(); },
  chevron(g) { g.lineWidth = 2.5; for (const y of [4, 9]) { g.beginPath(); g.moveTo(2, y + 3); g.lineTo(7, y); g.lineTo(12, y + 3); g.stroke(); } },
  maw(g) { g.beginPath(); g.ellipse(7, 7, 6, 4, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#1a0c02'; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(3 + i * 2.6, 4); g.lineTo(4.3 + i * 2.6, 8); g.lineTo(5.6 + i * 2.6, 4); g.fill(); } },
  facet(g) { g.beginPath(); g.moveTo(7, 0); g.lineTo(13, 5); g.lineTo(10, 13); g.lineTo(4, 13); g.lineTo(1, 5); g.closePath(); g.fill(); g.strokeStyle = '#0006'; g.lineWidth = 1; g.beginPath(); g.moveTo(7, 0); g.lineTo(7, 13); g.stroke(); },
  // Chapter 2 (2.3): Brask's keystone, Mott's plumb bob, Burl's seed, Orune's many facets
  // an arch with its keystone at the crown, wider at the top (C3 review: a lone trapezoid read as a bin)
  keystone(g) {
    g.strokeStyle = g.fillStyle; g.lineWidth = 2.4; g.beginPath(); g.arc(7, 12, 5.6, Math.PI, 0); g.lineTo(12.6, 14); g.moveTo(1.4, 12); g.lineTo(1.4, 14); g.stroke();
    g.fillRect(0, 13, 14, 1.5); // the ground the piers stand on
    g.beginPath(); g.moveTo(3.6, 1.5); g.lineTo(10.4, 1.5); g.lineTo(8.6, 8); g.lineTo(5.4, 8); g.closePath(); g.fill();
    g.strokeStyle = '#0008'; g.lineWidth = 1; g.beginPath(); g.moveTo(3.6, 1.5); g.lineTo(5.4, 8); g.moveTo(10.4, 1.5); g.lineTo(8.6, 8); g.stroke();
  },
  plumb(g) { g.lineWidth = 1.2; g.beginPath(); g.moveTo(7, 0); g.lineTo(7, 5); g.stroke(); g.beginPath(); g.moveTo(3, 6); g.lineTo(11, 6); g.lineTo(7, 13); g.closePath(); g.fill(); },
  // a long seed lying aslant, splitting, with one shoot curling up from its end (C3 review: round with two stems read
  // as an apple)
  seed(g) {
    g.beginPath(); g.ellipse(6, 10, 5.4, 2.8, -0.45, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#0007'; g.lineWidth = 1; g.beginPath(); g.moveTo(2, 12); g.quadraticCurveTo(6, 9.2, 10, 8); g.stroke();
    g.strokeStyle = g.fillStyle; g.lineWidth = 1.5; g.beginPath(); g.moveTo(10, 7.5); g.quadraticCurveTo(11.5, 3, 8.5, 1.5); g.stroke();
    g.beginPath(); g.moveTo(11, 4.5); g.quadraticCurveTo(13.5, 3.5, 13.2, 1.2); g.quadraticCurveTo(11, 2, 11, 4.5); g.fill();
  },
  facets(g) {
    g.beginPath(); g.moveTo(7, 0); g.lineTo(10, 4); g.lineTo(7, 7); g.lineTo(4, 4); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(3, 6); g.lineTo(6, 9); g.lineTo(3, 13); g.lineTo(0, 9); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(11, 6); g.lineTo(14, 9); g.lineTo(11, 13); g.lineTo(8, 9); g.closePath(); g.fill();
  },
};

/** A speaker portrait canvas (cached). */
export function portrait(id, size = 64) {
  const key = `p:${id}:${size}`;
  if (cache.has(key)) return cache.get(key);
  const sp = speakerOf(id) || { color: '#8a96a3', silhouette: '', glyph: '' };
  const c = canvas(size);
  const g = c.getContext('2d');
  const k = size / 64;
  g.scale(k, k);
  const col = sp.color || '#8a96a3';
  // background: a dark plate lit from above in the speaker's colour
  rr(g, 1, 1, 62, 62, 9);
  g.save();
  g.clip();
  const bg = g.createRadialGradient(32, 18, 4, 32, 32, 46);
  bg.addColorStop(0, shade(col, 0.45));
  bg.addColorStop(1, '#06090d');
  g.fillStyle = bg;
  g.fillRect(0, 0, 64, 64);
  // silhouette, darker than the frame so the frame reads first
  // silhouette: a lit figure in a darker tone of the speaker's colour (drawn apart, so the light only falls on it)
  const fig = canvas(64);
  const f = fig.getContext('2d');
  (SIL[SIL_KEY[sp.silhouette]] || SIL.none)(f, sp.figure || shade(col, 0.62)); // `figure`: a set tone (Brask's dark coat on a pale plate)
  f.globalCompositeOperation = 'source-atop';
  const lit = f.createLinearGradient(0, 8, 0, 64);
  lit.addColorStop(0, '#ffffff38');
  lit.addColorStop(0.6, '#00000000');
  lit.addColorStop(1, '#00000070');
  f.fillStyle = lit;
  f.fillRect(0, 0, 64, 64);
  g.save();
  g.shadowColor = col;
  g.shadowBlur = 5;
  g.drawImage(fig, 0, 0);
  g.restore();
  // scanlines
  g.fillStyle = '#00000038';
  for (let y = 0; y < 64; y += 3) g.fillRect(0, y, 64, 1);
  // a soft rim of light on the silhouette side
  const sh = g.createLinearGradient(0, 0, 0, 64);
  sh.addColorStop(0, '#ffffff14');
  sh.addColorStop(0.5, '#ffffff00');
  g.fillStyle = sh;
  g.fillRect(0, 0, 64, 64);
  g.restore();
  // frame
  rr(g, 1.5, 1.5, 61, 61, 9);
  g.lineWidth = 3;
  g.strokeStyle = col;
  if (sp.wobble) g.setLineDash([9, 3]);
  g.stroke();
  g.setLineDash([]);
  rr(g, 4, 4, 56, 56, 7);
  g.lineWidth = 1;
  g.strokeStyle = sp.rim || '#00000088'; // a second colour on the inner edge (Brask's gold rim, 2.3)
  g.stroke();
  // glyph badge, bottom right
  g.fillStyle = '#06090dd8';
  rr(g, 43, 43, 18, 18, 4);
  g.fill();
  g.strokeStyle = col;
  g.lineWidth = 1;
  g.stroke();
  if (GLYPH[sp.glyph]) {
    g.save();
    g.translate(45, 45);
    g.fillStyle = col;
    g.strokeStyle = col;
    g.lineCap = 'round';
    GLYPH[sp.glyph](g);
    g.restore();
  }
  if (sp.shimmer) {
    const s = g.createLinearGradient(0, 0, 64, 64);
    s.addColorStop(0.35, '#ffffff00');
    s.addColorStop(0.5, '#ffffff22');
    s.addColorStop(0.65, '#ffffff00');
    g.fillStyle = s;
    rr(g, 1, 1, 62, 62, 9);
    g.fill();
  }
  cache.set(key, c);
  return c;
}

export function portraitURL(id, size = 64) {
  const key = `u:${id}:${size}`;
  if (!cache.has(key)) cache.set(key, portrait(id, size).toDataURL());
  return cache.get(key);
}

// ---------------------------------------------------------------- site icons and the threat mark (24 x 24 box)

const SITE_DRAW = {
  flux(g) { g.beginPath(); g.moveTo(12, 3); g.quadraticCurveTo(20, 13, 17, 17); g.arc(12, 16, 5, 0.3, Math.PI - 0.3); g.quadraticCurveTo(4, 13, 12, 3); g.fill(); },
  ore(g) { g.beginPath(); g.moveTo(5, 9); g.lineTo(12, 5); g.lineTo(19, 9); g.lineTo(19, 16); g.lineTo(12, 20); g.lineTo(5, 16); g.closePath(); g.fill(); g.strokeStyle = '#0006'; g.beginPath(); g.moveTo(5, 9); g.lineTo(12, 13); g.lineTo(19, 9); g.moveTo(12, 13); g.lineTo(12, 20); g.stroke(); },
  mast(g) { g.lineWidth = 2; g.beginPath(); g.moveTo(12, 4); g.lineTo(7, 21); g.moveTo(12, 4); g.lineTo(17, 21); g.moveTo(9, 14); g.lineTo(15, 14); g.stroke(); g.beginPath(); g.arc(12, 4, 2.5, 0, Math.PI * 2); g.fill(); },
  shield(g) { g.beginPath(); g.moveTo(12, 3); g.lineTo(19, 6); g.quadraticCurveTo(19, 16, 12, 21); g.quadraticCurveTo(5, 16, 5, 6); g.closePath(); g.fill(); },
  anvil(g) { g.beginPath(); g.moveTo(3, 8); g.lineTo(20, 8); g.lineTo(18, 12); g.lineTo(15, 12); g.lineTo(15, 16); g.lineTo(18, 20); g.lineTo(6, 20); g.lineTo(9, 16); g.lineTo(9, 12); g.quadraticCurveTo(4, 12, 3, 8); g.fill(); },
  rifle(g) { g.lineWidth = 2.5; g.beginPath(); g.moveTo(3, 15); g.lineTo(21, 7); g.stroke(); g.fillRect(4, 14, 5, 5); g.fillRect(12, 11, 2, 5); },
  crate(g) { g.fillRect(5, 6, 14, 13); g.strokeStyle = '#0007'; g.lineWidth = 1.5; g.strokeRect(5, 6, 14, 13); g.beginPath(); g.moveTo(5, 6); g.lineTo(19, 19); g.moveTo(19, 6); g.lineTo(5, 19); g.stroke(); },
  book(g) { g.beginPath(); g.moveTo(12, 7); g.lineTo(3, 5); g.lineTo(3, 18); g.lineTo(12, 20); g.lineTo(21, 18); g.lineTo(21, 5); g.closePath(); g.fill(); g.strokeStyle = '#0007'; g.beginPath(); g.moveTo(12, 7); g.lineTo(12, 20); g.stroke(); },
  gear(g) { g.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 6 : 9; g.lineTo(12 + Math.cos(a) * r, 12 + Math.sin(a) * r); } g.closePath(); g.fill(); g.fillStyle = '#06090d'; g.beginPath(); g.arc(12, 12, 3, 0, Math.PI * 2); g.fill(); },
  sprout(g) { g.lineWidth = 2; g.beginPath(); g.moveTo(12, 21); g.lineTo(12, 10); g.stroke(); g.beginPath(); g.ellipse(8, 9, 5, 2.5, -0.6, 0, Math.PI * 2); g.ellipse(16, 7, 5, 2.5, 0.6, 0, Math.PI * 2); g.fill(); },
  gate(g) { g.fillRect(4, 5, 4, 15); g.fillRect(16, 5, 4, 15); g.fillRect(4, 4, 16, 3); g.globalAlpha = 0.5; for (let x = 9; x < 16; x += 3) g.fillRect(x, 7, 1.5, 13); g.globalAlpha = 1; },
  crystal(g) { g.beginPath(); g.moveTo(12, 2); g.lineTo(18, 9); g.lineTo(15, 21); g.lineTo(9, 21); g.lineTo(6, 9); g.closePath(); g.fill(); },
  crater(g) { g.beginPath(); g.ellipse(12, 14, 9, 5, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#06090d'; g.beginPath(); g.ellipse(12, 14, 5, 2.5, 0, 0, Math.PI * 2); g.fill(); },
  star(g) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i / 10) * Math.PI * 2, r = i % 2 ? 4 : 9; g.lineTo(12 + Math.cos(a) * r, 12 + Math.sin(a) * r); } g.closePath(); g.fill(); },
  // Chapter 2's sites (starmap2.js SITE_ICON2)
  anchor(g) { g.lineWidth = 2.2; g.beginPath(); g.arc(12, 5.5, 2.5, 0, Math.PI * 2); g.moveTo(12, 8); g.lineTo(12, 20); g.moveTo(7, 11); g.lineTo(17, 11); g.moveTo(4.5, 14); g.quadraticCurveTo(6, 20, 12, 20); g.quadraticCurveTo(18, 20, 19.5, 14); g.stroke(); },
  radar(g) { g.beginPath(); g.ellipse(11, 10, 8, 4.5, -0.6, 0, Math.PI * 2); g.fill(); g.lineWidth = 2; g.beginPath(); g.moveTo(11, 12); g.lineTo(9, 20); g.moveTo(5, 20); g.lineTo(15, 20); g.moveTo(11, 10); g.lineTo(17, 4); g.stroke(); },
  lamp(g) { g.beginPath(); g.arc(12, 8, 5, 0, Math.PI * 2); g.fill(); g.lineWidth = 2; g.beginPath(); g.moveTo(12, 13); g.lineTo(12, 21); g.moveTo(7, 21); g.lineTo(17, 21); g.stroke(); g.globalAlpha = 0.45; g.beginPath(); g.arc(12, 8, 8.5, 0, Math.PI * 2); g.lineWidth = 1.2; g.stroke(); g.globalAlpha = 1; },
  shards(g) { for (const [x, h, w] of [[7, 12, 3], [12, 17, 3.5], [17, 10, 3]]) { g.beginPath(); g.moveTo(x, 21 - h); g.lineTo(x + w, 21 - h * 0.45); g.lineTo(x + w * 0.6, 21); g.lineTo(x - w * 0.6, 21); g.lineTo(x - w, 21 - h * 0.45); g.closePath(); g.fill(); } },
  pod(g) { g.beginPath(); g.ellipse(12, 13, 6, 8, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#06090d'; g.beginPath(); g.moveTo(12, 7); g.quadraticCurveTo(9, 13, 12, 19); g.quadraticCurveTo(15, 13, 12, 7); g.fill(); },
  crane(g) { g.lineWidth = 2; g.beginPath(); g.moveTo(5, 21); g.lineTo(5, 4); g.lineTo(20, 4); g.moveTo(5, 9); g.lineTo(10, 4); g.moveTo(17, 4); g.lineTo(17, 12); g.stroke(); g.fillRect(14.5, 12, 5, 3); g.fillRect(3, 19, 10, 2.5); },
  valve(g) { g.lineWidth = 2.2; g.beginPath(); g.arc(12, 12, 8, 0, Math.PI * 2); g.stroke(); g.beginPath(); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 4; g.moveTo(12 - Math.cos(a) * 8, 12 - Math.sin(a) * 8); g.lineTo(12 + Math.cos(a) * 8, 12 + Math.sin(a) * 8); } g.lineWidth = 1.5; g.stroke(); g.beginPath(); g.arc(12, 12, 3, 0, Math.PI * 2); g.fill(); },
};
/** the names of the site drawings (siteIcon takes a site key of campaign/map.js or one of these) */
export const SITE_DRAWINGS = Object.keys(SITE_DRAW);
/** Which drawing each site of campaign/map.js uses. */
export const SITE_ICON = {
  capital: 'star', flux: 'flux', ore: 'ore', junction: 'sprout', holdout: 'shield', arsenal: 'gear', muster: 'rifle',
  depot: 'crate', archive: 'book', foundry: 'anvil', relay: 'mast', gate: 'gate', core: 'crystal', throat: 'crater',
};

export function siteIcon(site, size = 24, color = '#e8eef4') {
  const key = `s:${site}:${size}:${color}`;
  if (cache.has(key)) return cache.get(key);
  const c = canvas(size);
  const g = c.getContext('2d');
  g.scale(size / 24, size / 24);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineCap = 'round';
  (SITE_DRAW[SITE_ICON[site] || site] || SITE_DRAW.star)(g);
  cache.set(key, c);
  return c;
}

/** n filled threat marks of 4 (8.2: FAVOURABLE ●○○○). */
export function threatMark(n, size = 24, color = '#ffb347') {
  const key = `t:${n}:${size}:${color}`;
  if (cache.has(key)) return cache.get(key);
  const c = canvas(size);
  c.width = size * 4;
  const g = c.getContext('2d');
  g.scale(size / 24, size / 24);
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(i * 24 + 12, 4); g.lineTo(i * 24 + 20, 12); g.lineTo(i * 24 + 12, 20); g.lineTo(i * 24 + 4, 12); g.closePath();
    if (i < n) { g.fillStyle = color; g.fill(); }
    g.lineWidth = 2; g.strokeStyle = color; g.stroke();
  }
  cache.set(key, c);
  return c;
}
