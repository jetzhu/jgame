// Base Autonomy on the map (docs/AUTOMATION.md 5.7): the badge over a governed hub (level pips on a plate coloured by
// state), the cog pip beside a base unit's health bar and the faint base-area ring of a selected governed hub. Every
// sprite is drawn once per (state, level, pixel size) and blitted: no gradients, filters or shadows per frame.
import { canvas } from './art-kit.js';
import { STATE_COLOR } from './govview.js';

const cache = new Map();

/** the hub badge: a dark plate with a state-coloured rim and three pips (lit: the level); h = its css height */
export function govBadge(state, lv, h) {
  const px = Math.max(8, Math.round(h));
  const key = `b|${state}|${lv}|${px}`;
  let c = cache.get(key);
  if (c) return c;
  const w = Math.round(px * 2.3);
  c = canvas(w, px);
  const g = c.getContext('2d');
  const col = STATE_COLOR[state] || STATE_COLOR.wait;
  const r = px * 0.35;
  const plate = (inset) => {
    const x0 = inset, y0 = inset, x1 = w - inset, y1 = px - inset, rr = Math.max(1, r - inset);
    g.beginPath();
    g.moveTo(x0 + rr, y0); g.lineTo(x1 - rr, y0); g.quadraticCurveTo(x1, y0, x1, y0 + rr);
    g.lineTo(x1, y1 - rr); g.quadraticCurveTo(x1, y1, x1 - rr, y1);
    g.lineTo(x0 + rr, y1); g.quadraticCurveTo(x0, y1, x0, y1 - rr);
    g.lineTo(x0, y0 + rr); g.quadraticCurveTo(x0, y0, x0 + rr, y0);
    g.closePath();
  };
  plate(0); g.fillStyle = col; g.fill();
  plate(Math.max(1, px * 0.12)); g.fillStyle = 'rgba(8,12,18,0.92)'; g.fill();
  for (let i = 0; i < 3; i++) {
    const cx = w / 2 + (i - 1) * px * 0.62, cy = px / 2, pr = px * 0.2;
    g.beginPath(); g.arc(cx, cy, pr, 0, Math.PI * 2);
    g.fillStyle = i < lv ? col : '#2c3642';
    g.fill();
  }
  cache.set(key, c);
  return c;
}

/** the cog pip of a base unit (a light cog on a dark disc), d = its css diameter */
export function govCog(d) {
  const px = Math.max(6, Math.round(d));
  const key = `c|${px}`;
  let c = cache.get(key);
  if (c) return c;
  c = canvas(px, px);
  const g = c.getContext('2d');
  const m = px / 2;
  g.beginPath(); g.arc(m, m, m, 0, Math.PI * 2); g.fillStyle = 'rgba(8,12,18,0.9)'; g.fill();
  const R = m * 0.78, teeth = 6;
  g.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2, rr = i % 2 ? R * 0.68 : R;
    g.lineTo(m + Math.cos(a) * rr, m + Math.sin(a) * rr);
  }
  g.closePath();
  g.fillStyle = '#dfe9f4'; g.fill();
  g.beginPath(); g.arc(m, m, R * 0.3, 0, Math.PI * 2); g.fillStyle = 'rgba(8,12,18,0.95)'; g.fill();
  cache.set(key, c);
  return c;
}

/** how many sprites are cached (the gallery and tests check that the cache stays small) */
export const govArtCount = () => cache.size;
