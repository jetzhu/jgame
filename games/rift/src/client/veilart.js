// Lie low on the map (docs/AUTOMATION.md 4.4, milestone H1): the faint shimmer of an enemy lying low in a tile you see,
// the mark over your own units lying low (a half-shut eye on a dark disc), and the dashed ring of a unit just out of
// hiding. Every sprite is drawn once per pixel size and blitted, with only the global alpha changing per frame: no
// gradients, filters, shadows or setLineDash per frame (the host has no GPU).
import { canvas, TAU } from './art-kit.js';

const cache = new Map();
const bucket = (px, lo) => Math.max(lo, Math.min(256, Math.round(px / 4) * 4));

/** the shimmer: a heat-haze knot of three thin broken rings and a few glints, pale blue-white; d = css diameter */
export function shimmerSprite(d) {
  const px = bucket(d, 12);
  const key = `s|${px}`;
  let c = cache.get(key);
  if (c) return c;
  c = canvas(px, px);
  const g = c.getContext('2d');
  const m = px / 2;
  g.lineCap = 'round';
  // a dark under-stroke keeps it readable on pale ground, then the light arcs
  for (const [col, lw] of [['rgba(4,8,14,0.55)', Math.max(2, px / 10)], ['rgba(205,230,255,0.95)', Math.max(1, px / 22)]]) {
    g.strokeStyle = col; g.lineWidth = lw;
    for (let k = 0; k < 3; k++) {
      const r = m * (0.42 + k * 0.2);
      const a0 = k * 1.9;
      for (let s = 0; s < 3; s++) {
        g.beginPath();
        g.arc(m, m, r, a0 + (s * TAU) / 3, a0 + (s * TAU) / 3 + 1.1 - k * 0.15);
        g.stroke();
      }
    }
  }
  g.fillStyle = 'rgba(235,245,255,0.95)';
  for (let i = 0; i < 4; i++) {
    const a = 0.6 + i * 1.57, r = m * 0.72;
    g.beginPath(); g.arc(m + Math.cos(a) * r, m + Math.sin(a) * r, Math.max(0.8, px / 28), 0, TAU); g.fill();
  }
  cache.set(key, c);
  return c;
}

/** the mark over your own unit lying low: a half-shut eye (lid and lashes) on a dark disc; d = css diameter */
export function veilMark(d) {
  const px = bucket(d, 10);
  const key = `m|${px}`;
  let c = cache.get(key);
  if (c) return c;
  c = canvas(px, px);
  const g = c.getContext('2d');
  const m = px / 2;
  g.beginPath(); g.arc(m, m, m - 0.5, 0, TAU); g.fillStyle = 'rgba(8,12,18,0.88)'; g.fill();
  g.lineWidth = Math.max(1, px / 12); g.strokeStyle = 'rgba(170,215,255,0.95)'; g.stroke();
  // the lid: a flat arc, and the lashes hanging below it
  g.lineCap = 'round';
  g.lineWidth = Math.max(1.2, px / 9);
  g.strokeStyle = '#e6f1ff';
  g.beginPath(); g.moveTo(m - m * 0.6, m - m * 0.05); g.quadraticCurveTo(m, m + m * 0.45, m + m * 0.6, m - m * 0.05); g.stroke();
  g.lineWidth = Math.max(1, px / 14);
  for (const dx of [-0.36, 0, 0.36]) {
    const x = m + dx * m, y = m + m * (dx === 0 ? 0.2 : 0.12);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx * m * 0.25, y + m * 0.3); g.stroke();
  }
  cache.set(key, c);
  return c;
}

/** the reveal ring: a dashed circle (12 dashes) in pale gold with a dark under-stroke; d = css diameter */
export function revealRing(d) {
  const px = bucket(d, 16);
  const key = `r|${px}`;
  let c = cache.get(key);
  if (c) return c;
  c = canvas(px, px);
  const g = c.getContext('2d');
  const m = px / 2, r = m - Math.max(2, px / 16);
  for (const [col, lw] of [['rgba(4,8,14,0.6)', Math.max(3, px / 11)], ['#ffe08a', Math.max(1.5, px / 22)]]) {
    g.strokeStyle = col; g.lineWidth = lw;
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      g.beginPath(); g.arc(m, m, r, a, a + TAU / 24); g.stroke();
    }
  }
  cache.set(key, c);
  return c;
}

/** blit sprite c centred on (x, y) at css size d (the sprite was drawn at its bucket's size) */
export function blitCentre(ctx, c, x, y, d) {
  ctx.drawImage(c, x - d / 2, y - d / 2, d, d);
}
