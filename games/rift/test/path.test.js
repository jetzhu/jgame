import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePather, getField, setRect, walkTile, walkAt, nearestWalkable, nextTile, lineWalkable, steerPoint, INF } from '../src/sim/path.js';
import { TILE } from '../src/sim/math.js';

/** grid from strings: '#' blocked terrain, '.' ground */
function grid(rows) {
  const h = rows.length, w = rows[0].length;
  const t = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[y * w + x] = rows[y][x] === '#' ? 1 : 0;
  const P = makePather(w, h, t);
  P.budget = 1000;
  return P;
}
const at = (P, f, x, y) => f.dist[y * P.w + x];
const C = (t) => t * TILE + TILE / 2;

test('open grid: octile distances with costs 10 and 14', () => {
  const P = grid(['.....', '.....', '.....', '.....', '.....']);
  const f = getField(P, 0, 0, 1, 1);
  assert.equal(at(P, f, 0, 0), 0);
  assert.equal(at(P, f, 1, 0), 10);
  assert.equal(at(P, f, 1, 1), 14);
  assert.equal(at(P, f, 2, 1), 24);
  assert.equal(at(P, f, 4, 4), 56);
  assert.equal(at(P, f, 4, 1), 44);
  // a goal rect seeds every walkable cell inside it
  const g = getField(P, 1, 1, 3, 3);
  for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) assert.equal(at(P, g, x, y), 0);
  assert.equal(at(P, g, 4, 4), 28);
});

test('walls: distances go around, enclosed cells stay unreachable', () => {
  const P = grid([
    '.#...',
    '.#.#.',
    '.#.#.',
    '...#.',
    '####.',
  ]);
  const f = getField(P, 0, 0, 1, 1);
  assert.equal(at(P, f, 0, 3), 30);
  assert.equal(at(P, f, 2, 0), 80); // down 3, right 2 (no diagonal past the wall corner), up 3
  assert.equal(at(P, f, 1, 0), INF, 'blocked cell');
  assert.equal(at(P, f, 4, 0), 100);
  assert.equal(at(P, f, 4, 4), 140, 'the long way round');
  const Q = grid(['.....', '.###.', '.#.#.', '.###.', '.....']);
  assert.equal(at(Q, getField(Q, 0, 0, 1, 1), 2, 2), INF, 'enclosed cell');
});

test('no corner cutting between two blocked tiles or past one blocked corner', () => {
  const P = grid(['.#.', '#..', '...']);
  const f = getField(P, 0, 0, 1, 1);
  assert.equal(at(P, f, 1, 1), INF, 'diagonal squeeze between (1,0) and (0,1) is not allowed');
  const Q = grid(['.#.', '...', '...']);
  const g = getField(Q, 0, 0, 1, 1);
  assert.equal(at(Q, g, 1, 1), 20, 'diagonal past a blocked corner costs two straight steps');
  assert.equal(at(Q, g, 2, 0), 40, 'cannot step diagonally around the blocked tile either');
  assert.deepEqual(nextTile(Q, g, 1, 1), [0, 1], 'never steps diagonally past the corner');
});

test('blocked goal rect: the walkable ring around it becomes the goal', () => {
  const P = grid(['......', '......', '......', '......', '......']);
  setRect(P, 2, 1, 2, 2, true);
  const f = getField(P, 2, 1, 4, 3);
  for (const [x, y] of [[1, 0], [4, 0], [1, 3], [4, 3], [1, 1], [4, 2], [2, 0], [3, 3]]) assert.equal(at(P, f, x, y), 0, `${x},${y}`);
  assert.equal(at(P, f, 0, 1), 10);
  assert.equal(at(P, f, 2, 1), INF);
  // goal completely inside rock: falls back to the nearest walkable cell
  const Q = grid(['.....', '.###.', '.###.', '.###.', '.....']);
  const g = getField(Q, 2, 2, 3, 3);
  assert.ok(at(Q, g, 0, 0) < INF);
  assert.equal([...g.dist].filter((d) => d === 0).length >= 1, true);
});

test('field cache: reuse while the grid is unchanged, stale only when out of budget, rebuild after a change', () => {
  const P = grid(['.....', '.....', '.....']);
  const f1 = getField(P, 4, 1, 5, 2);
  assert.equal(getField(P, 4, 1, 5, 2), f1, 'cached');
  assert.equal(at(P, f1, 0, 1), 40);
  const v = P.ver;
  setRect(P, 2, 0, 1, 3, true); // wall the goal off
  assert.equal(P.ver, v + 1);
  P.budget = 0;
  const stale = getField(P, 4, 1, 5, 2);
  assert.equal(stale, f1, 'stale field when the budget is spent');
  assert.equal(getField(P, 0, 0, 1, 1), null, 'no field at all when uncached and out of budget');
  P.budget = 5;
  const f2 = getField(P, 4, 1, 5, 2);
  assert.notEqual(f2, f1);
  assert.equal(f2.ver, P.ver);
  assert.equal(at(P, f2, 0, 1), INF, 'rebuilt field sees the new wall');
  assert.equal(P.budget, 4, 'one build costs one unit of budget');
  assert.equal(getField(P, 4, 1, 5, 2), f2);
  assert.equal(P.budget, 4, 'cache hits are free');
  setRect(P, 2, 0, 1, 3, false);
  const f3 = getField(P, 4, 1, 5, 2);
  assert.equal(at(P, f3, 0, 1), 40, 'wall removed again');
});

test('field cache is an LRU bounded at 48 entries', () => {
  const P = grid(Array.from({ length: 10 }, () => '..........'));
  const first = getField(P, 0, 0, 1, 1);
  for (let i = 1; i < 60; i++) getField(P, i % 10, Math.floor(i / 10), (i % 10) + 1, Math.floor(i / 10) + 1);
  assert.ok(P.cache.size <= 48);
  assert.notEqual(getField(P, 0, 0, 1, 1), first, 'oldest entry evicted');
});

test('walkTile / walkAt / nearestWalkable / setRect', () => {
  const P = grid(['#....', '.....', '.....']);
  assert.equal(walkTile(P, 0, 0), false);
  assert.equal(walkTile(P, -1, 1), false);
  assert.equal(walkTile(P, 5, 1), false);
  assert.equal(walkAt(P, C(1), C(1)), true);
  setRect(P, 1, 1, 2, 1, true);
  assert.equal(walkTile(P, 1, 1), false);
  assert.deepEqual(nearestWalkable(P, 1, 1), [1, 0]);
  setRect(P, 1, 1, 2, 1, false);
  assert.equal(walkTile(P, 1, 1), true);
  // clearing a structure never clears terrain
  setRect(P, 0, 0, 1, 1, true);
  setRect(P, 0, 0, 1, 1, false);
  assert.equal(walkTile(P, 0, 0), false);
});

test('lineWalkable: blocked by walls and by diagonal squeezes between blocked tiles', () => {
  const P = grid(['.....', '..#..', '.....']);
  assert.equal(lineWalkable(P, C(0), C(1), C(4), C(1)), false);
  assert.equal(lineWalkable(P, C(0), C(0), C(4), C(0)), true);
  const Q = grid(['.#...', '#....', '.....']);
  assert.equal(lineWalkable(Q, C(0), C(0), C(2), C(2)), false, 'diagonal squeeze through the corner point');
  assert.equal(lineWalkable(Q, C(1), C(1), C(3), C(2)), true);
});

test('steerPoint: looks ahead along the field, never through walls', () => {
  const open = grid(Array.from({ length: 9 }, () => '.........'));
  const f = getField(open, 8, 4, 9, 5);
  assert.deepEqual(steerPoint(open, f, C(0), C(4)), [C(4), C(4)], 'up to 4 tiles ahead in the open');
  assert.deepEqual(steerPoint(open, f, C(0), C(4), 2), [C(2), C(4)]);
  assert.equal(steerPoint(open, f, C(8), C(4)), null, 'at the goal');
  // a wall with a gap at the bottom: the steer point must stay visible from the unit
  const P = grid([
    '...#...',
    '...#...',
    '...#...',
    '...#...',
    '.......',
  ]);
  const g = getField(P, 6, 0, 7, 1);
  for (let y = 0; y < 4; y++) {
    const sp = steerPoint(P, g, C(1), C(y));
    assert.ok(sp, `steer from row ${y}`);
    assert.ok(lineWalkable(P, C(1), C(y), sp[0], sp[1]), 'steer point visible');
    assert.ok(Math.floor(sp[0] / TILE) <= 3, 'does not jump past the wall');
  }
  // unreachable cell
  const Q = grid(['..#..', '..#..']);
  const h = getField(Q, 4, 0, 5, 1);
  assert.equal(steerPoint(Q, h, C(0), C(0)), null);
});

test('following the field reaches the goal on a maze', () => {
  const P = grid([
    '..........',
    '.########.',
    '.#......#.',
    '.#.####.#.',
    '.#.#..#.#.',
    '.#.#.##.#.',
    '.#.#....#.',
    '.#.######.',
    '.#........',
    '.#########',
  ]);
  const f = getField(P, 4, 4, 5, 5);
  let x = 0, y = 9, steps = 0;
  assert.ok(at(P, f, 0, 9) < INF);
  while (at(P, f, x, y) > 0 && steps < 200) {
    const n = nextTile(P, f, x, y);
    assert.ok(n, 'never stuck at a local minimum');
    assert.ok(walkTile(P, n[0], n[1]));
    assert.ok(at(P, f, n[0], n[1]) < at(P, f, x, y));
    [x, y] = n;
    steps++;
  }
  assert.deepEqual([x, y], [4, 4]);
});
