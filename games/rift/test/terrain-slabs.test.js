// Concrete slab layouts (src/client/terrain-materials.js slab()): a pure function of world position, with block and
// slab lookups cached between neighbouring pixels. No slab is left as a thin sliver along a section's joints, and the
// cache never changes what a pixel shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slab, slabInfo, SLC } from '../src/client/terrain-materials.js';

const G = new Uint8ClampedArray(32);
for (let i = 0; i < 32; i++) G[i] = 90 + i * 5;
G[11] = 255;
const BIG = 1e9, SLIV = 0.5;

test('no thin slab slivers along the stepped bottom edges or the ends of a row', () => {
  let bottom = 0, ends = 0, banded = 0;
  const seen = [];
  for (let wy = 0.05; wy < 160; wy += 0.1)
    for (let wx = 0.05; wx < 160; wx += 0.1) {
      slab(wx, wy, G, 0);
      const s = slabInfo();
      if (s.strip >= 0) banded++;
      // the strip of a slab that runs on to the bottom edge (the top of the row below, here or a step lower)
      if (s.strip > 0 && s.strip < SLIV) { bottom++; if (seen.length < 5) seen.push(`bottom ${wx.toFixed(2)},${wy.toFixed(2)}: ${s.strip.toFixed(3)}`); }
      // any slab narrower than a sliver: one cut off by the block's start or far edge, or at a run-on slab from the row
      // above (that cut sets neither ja0 nor ja1, C8 review note)
      if (s.a1 !== BIG && s.a1 - s.a0 < SLIV) { ends++; if (seen.length < 5) seen.push(`end ${wx.toFixed(2)},${wy.toFixed(2)}: ${(s.a1 - s.a0).toFixed(3)}`); }
    }
  assert.ok(banded > 100000, 'the scan crosses many stepped edges');
  assert.equal(bottom + ends, 0, seen.join('; '));
});

test('a pixel looks the same whatever was drawn before it (the slab cache is only a cache)', () => {
  // scan order (the cache reused along rows), then the same points again column-major and in a scattered order
  const pts = [];
  for (let wy = 30.03; wy < 78; wy += 0.37) for (let wx = 40.02; wx < 88; wx += 0.37) pts.push([wx, wy]);
  const ref = new Map();
  for (const [x, y] of pts) { slab(x, y, G, 0); ref.set(`${x},${y}`, [...SLC]); }
  const cols = [...pts].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  let h = 12345;
  const scattered = [...pts].map((p) => { h = (h * 1103515245 + 12345) >>> 0; return [h, p]; }).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  for (const order of [cols, scattered])
    for (const [x, y] of order) {
      slab(x, y, G, 0);
      assert.deepEqual([...SLC], ref.get(`${x},${y}`), `${x},${y}`);
    }
});
