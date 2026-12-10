// Integer-only helpers for the deterministic simulation. No floats may leak into sim state.

export const TILE = 256; // sub-tile units per tile
export const TPS = 20; // ticks per second
export const DT_MS = 1000 / TPS;

/** floor division for integers (works for negatives too) */
export const idiv = (a, b) => Math.floor(a / b);

/** exact integer square root: floor(sqrt(n)) for 0 <= n < 2^53 */
export function isqrt(n) {
  if (n <= 0) return 0;
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

export const dist2 = (ax, ay, bx, by) => (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
export const dist = (ax, ay, bx, by) => isqrt(dist2(ax, ay, bx, by));
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** seconds -> ticks */
export const sec = (s) => Math.round(s * TPS);
/** tiles/second -> sub-tiles/tick */
export const tps = (t) => Math.round((t * TILE) / TPS);
/** tiles -> sub-tiles */
export const tiles = (t) => Math.round(t * TILE);

/** mulberry32 state step: returns [nextState, uint32 value] packed in an object-free way */
export function rngNext(state) {
  let t = (state + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return [t, (r ^ (r >>> 14)) >>> 0];
}

/** Random stream held in a plain object (so it is part of hashed/serializable state). */
export function makeRng(seed) {
  return { s: seed | 0 };
}
/** integer in [0, n) */
export function rint(rng, n) {
  const [s, v] = rngNext(rng.s);
  rng.s = s;
  return n > 0 ? v % n : 0;
}

/** 32-bit FNV-1a style mixer for hashing integer streams */
export function hmix(h, v) {
  h ^= v & 0xffff;
  h = Math.imul(h, 16777619);
  h ^= (v >>> 16) & 0xffff;
  h = Math.imul(h, 16777619);
  return h >>> 0;
}

/** Normalize vector (dx, dy) to length len, integer result. */
export function scaleTo(dx, dy, len) {
  const d = isqrt(dx * dx + dy * dy);
  if (d === 0) return [0, 0];
  return [Math.trunc((dx * len) / d), Math.trunc((dy * len) / d)];
}
