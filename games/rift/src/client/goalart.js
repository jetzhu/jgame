// A Chapter 2 battle's goal marks on the battlefield (docs/CHAPTER2.md 7.1, 10; C4 review): the same white shapes as
// the minimap, on a dark disc, over each goal entity: a target still standing gets a ring with four crosshair ticks, a
// guard a diamond. Drawn once per pixel size and blitted (no gradients, filters or shadows per frame; the host has no
// GPU). Which entities and where: render.js drawGoalMarks.
import { canvas, TAU } from './art-kit.js';

const cache = new Map();
const bucket = (px) => Math.max(14, Math.min(72, Math.round(px / 2) * 2));

/** the mark sprite: guard (diamond) or target (ring with ticks), px across (device pixels) */
export function goalMark(d, guard) {
  const px = bucket(d);
  const key = `${guard ? 'g' : 't'}|${px}`;
  let c = cache.get(key);
  if (c) return c;
  c = canvas(px, px);
  const g = c.getContext('2d');
  const m = px / 2;
  g.beginPath(); g.arc(m, m, m - 0.5, 0, TAU); g.fillStyle = 'rgba(6,9,14,0.82)'; g.fill();
  g.lineWidth = Math.max(1, px / 16); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.stroke();
  const shape = () => {
    g.beginPath();
    if (guard) {
      const r = m * 0.58;
      g.moveTo(m, m - r); g.lineTo(m + r, m); g.lineTo(m, m + r); g.lineTo(m - r, m); g.closePath();
    } else {
      const r = m * 0.4, t0 = r - m * 0.12, t1 = m * 0.74;
      g.arc(m, m, r, 0, TAU);
      g.moveTo(m, m - t0); g.lineTo(m, m - t1); g.moveTo(m, m + t0); g.lineTo(m, m + t1);
      g.moveTo(m - t0, m); g.lineTo(m - t1, m); g.moveTo(m + t0, m); g.lineTo(m + t1, m);
    }
  };
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.lineWidth = Math.max(2.5, px / 6); g.strokeStyle = '#05080c'; shape(); g.stroke();
  g.lineWidth = Math.max(1.2, px / 12); g.strokeStyle = '#ffffff'; shape(); g.stroke();
  cache.set(key, c);
  return c;
}
