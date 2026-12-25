// Player colours (src/sim/data.js COLORS) tell eight players apart: far apart in OKLab for normal vision, still apart
// with red-green colour blindness (mostly by lightness, where the hue goes), readable on dark and light ground, and
// clear of the faction accents, which step aside when a team colour comes close (src/client/palette.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLORS } from '../src/sim/data.js';
import { oklab, hexRgb, dE, simulateCVD, closestPair, lightness, accentFor, ACCENTS, factionAccents } from '../src/client/palette.js';
import { accents } from '../src/client/art-kit.js';

const show = (p, P = COLORS) => `${P[p.i]} / ${P[p.j]}: ${p.d.toFixed(3)}`;

test('OKLab and the colour-blindness simulation behave', () => {
  const w = oklab([255, 255, 255]), k = oklab([0, 0, 0]);
  assert.ok(Math.abs(w[0] - 1) < 1e-3 && Math.abs(w[1]) < 1e-3 && Math.abs(w[2]) < 1e-3, 'white');
  assert.ok(Math.abs(k[0]) < 1e-6, 'black');
  assert.ok(dE('#ff0000', '#00ff00') > 0.4);
  // greys are unchanged by every deficiency; red and green collapse for deuteranopia
  for (const kind of ['deutan', 'protan', 'tritan']) assert.ok(dE(simulateCVD('#808080', kind), '#808080') < 0.01, kind);
  assert.ok(dE(simulateCVD('#d03020', 'deutan'), simulateCVD('#40a030', 'deutan')) < dE('#d03020', '#40a030') / 3);
  assert.deepEqual(hexRgb('#0a10ff'), [10, 16, 255]);
});

test('eight distinct player colours', () => {
  assert.equal(COLORS.length, 8);
  assert.equal(new Set(COLORS).size, 8);
  for (const c of COLORS) assert.match(c, /^#[0-9a-f]{6}$/);
});

test('the palette stays apart for normal vision and for colour blindness', () => {
  const normal = closestPair(COLORS);
  assert.ok(normal.d >= 0.15, `closest pair ${show(normal)}`);
  // deuteranopia and protanopia (about 1 in 12 men between them): hue alone fails, lightness keeps pairs apart
  for (const kind of ['deutan', 'protan']) {
    const p = closestPair(COLORS, kind);
    assert.ok(p.d >= 0.06, `${kind}: closest pair ${show(p)}`);
  }
  const tritan = closestPair(COLORS, 'tritan');
  assert.ok(tritan.d >= 0.05, `tritan: closest pair ${show(tritan)}`);
});

test('every player colour reads on dark volcanic rock and on pale savanna sand', () => {
  for (const c of COLORS) {
    const L = lightness(c);
    assert.ok(L >= 0.5 && L <= 0.95, `${c} lightness ${L.toFixed(2)}`);
    const [, a, b] = oklab(hexRgb(c));
    assert.ok(Math.hypot(a, b) >= 0.1, `${c} is a colour, not a grey`);
  }
});

test('faction accents keep clear of the team colour (teal Lumen, orange Thornkin)', () => {
  for (const c of COLORS) {
    const A = factionAccents(c);
    for (const [k, [, min]] of Object.entries(ACCENTS)) assert.ok(dE(c, A[k]) >= min, `${k} accent ${A[k]} for ${c}: ${dE(c, A[k]).toFixed(3)}`);
    // the art uses the same accents, for the slightly toned team colour it draws with
    assert.deepEqual(accents(c), A);
  }
  // a colour far from every accent keeps the faction's own ones
  assert.deepEqual(factionAccents('#d0362a'), { amber: '#ffad2e', teal: '#5ff2e2', violet: '#a88cff', hazard: '#f2a51f' });
  // the backlog clashes: an orange Thornkin player's eyes and a teal or green Lumen player's crystal light move aside
  assert.notEqual(factionAccents('#ea8226').amber, '#ffad2e');
  assert.notEqual(factionAccents('#2ee0d6').teal, '#5ff2e2');
  assert.notEqual(factionAccents('#2ee84a').teal, '#5ff2e2');
  // with no choice far enough, the farthest one
  assert.equal(accentFor('#ffad2e', ['#ffad2e', '#ffb030'], 0.5), '#ffb030');
});

test('status colours (docs/ADVANCED.md 8.4): clear of every player colour and the faction accents, and apart from each other', async () => {
  const { STATUS_COLORS } = await import('../src/client/casting.js');
  const accentsAll = ['#ffad2e', '#5ff2e2', '#a88cff', '#f2a51f'];
  const cs = Object.entries(STATUS_COLORS);
  // Mending is never drawn (ADVANCED.md 3.6, M4 review), so it has no colour
  assert.deepEqual(cs.map(([k]) => k).sort(), ['brace', 'rot', 'sear', 'shake', 'slow']);
  for (const [k, c] of cs) {
    for (const p of COLORS) assert.ok(dE(c, p) >= 0.08, `${k} ${c} vs player ${p}: ${dE(c, p).toFixed(3)}`);
    for (const a of accentsAll) assert.ok(dE(c, a) >= 0.08, `${k} ${c} vs accent ${a}: ${dE(c, a).toFixed(3)}`);
  }
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) assert.ok(dE(cs[i][1], cs[j][1]) >= 0.06, `${cs[i][0]} / ${cs[j][0]}: ${dE(cs[i][1], cs[j][1]).toFixed(3)}`);
});

test('the Carillon ring colour (docs/ADVANCED.md 8.4, Deep Tier M5): pale gold, clear of the player colours, the accents and the statuses', async () => {
  const { STATUS_COLORS } = await import('../src/client/casting.js');
  const { BELL } = await import('../src/client/fx.js');
  for (const p of COLORS) assert.ok(dE(BELL, p) >= 0.08, `ring ${BELL} vs player ${p}: ${dE(BELL, p).toFixed(3)}`);
  for (const a of ['#ffad2e', '#5ff2e2', '#a88cff', '#f2a51f']) assert.ok(dE(BELL, a) >= 0.08, `ring ${BELL} vs accent ${a}: ${dE(BELL, a).toFixed(3)}`);
  for (const [k, c] of Object.entries(STATUS_COLORS)) assert.ok(dE(BELL, c) >= 0.06, `ring ${BELL} vs ${k} ${c}: ${dE(BELL, c).toFixed(3)}`);
});

test('the brambles colour (docs/ADVANCED.md 8.4, Deep Tier M6): rust brown, clear of the player colours, the accents, the statuses and the Ring', async () => {
  const { STATUS_COLORS } = await import('../src/client/casting.js');
  const { BELL } = await import('../src/client/fx.js');
  const { BRAMBLE } = await import('../src/client/siege.js');
  for (const p of COLORS) assert.ok(dE(BRAMBLE, p) >= 0.08, `brambles ${BRAMBLE} vs player ${p}: ${dE(BRAMBLE, p).toFixed(3)}`);
  for (const a of ['#ffad2e', '#5ff2e2', '#a88cff', '#f2a51f']) assert.ok(dE(BRAMBLE, a) >= 0.08, `brambles ${BRAMBLE} vs accent ${a}: ${dE(BRAMBLE, a).toFixed(3)}`);
  for (const [k, c] of Object.entries({ ...STATUS_COLORS, ring: BELL })) assert.ok(dE(BRAMBLE, c) >= 0.06, `brambles ${BRAMBLE} vs ${k} ${c}: ${dE(BRAMBLE, c).toFixed(3)}`);
});

test('the Covering Light colour (docs/ADVANCED.md 8.4, Deep Tier M7): pale facet blue, clear of the player colours, the accents, the statuses, the Ring and the brambles', async () => {
  const { STATUS_COLORS, COVER_COLOR } = await import('../src/client/casting.js');
  const { BELL } = await import('../src/client/fx.js');
  const { BRAMBLE } = await import('../src/client/siege.js');
  for (const p of COLORS) assert.ok(dE(COVER_COLOR, p) >= 0.08, `cover ${COVER_COLOR} vs player ${p}: ${dE(COVER_COLOR, p).toFixed(3)}`);
  for (const a of ['#ffad2e', '#5ff2e2', '#a88cff', '#f2a51f']) assert.ok(dE(COVER_COLOR, a) >= 0.08, `cover ${COVER_COLOR} vs accent ${a}: ${dE(COVER_COLOR, a).toFixed(3)}`);
  for (const [k, c] of Object.entries({ ...STATUS_COLORS, ring: BELL, brambles: BRAMBLE })) assert.ok(dE(COVER_COLOR, c) >= 0.06, `cover ${COVER_COLOR} vs ${k} ${c}: ${dE(COVER_COLOR, c).toFixed(3)}`);
});
