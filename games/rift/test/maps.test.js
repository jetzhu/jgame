import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getMap, buildMap, registerMap, baseLayout, MAP_IDS, MAP_INFO, CAMPAIGN_MAP_IDS, mapInfo, GROUND, ROCK, WATER, THEME_IDS } from '../src/sim/maps.js';
import { makePather, setRect, walkTile, getField, INF } from '../src/sim/path.js';
import { TYPES, FACTIONS, FACTION_IDS, START_WORKERS } from '../src/sim/data.js';
import { createGame, canPlace, startOrder } from '../src/sim/game.js';
import { TILE } from '../src/sim/math.js';

// Descriptions outside DEFS that run through every per-map test below (registered so createGame can load them).
// t_octa: an 8-player sym 8 map; its (30, 30) base sits on the diagonal x = y, so it is shared and placed 4 times.
const FIXTURES = {
  t_octa: {
    name: 'Test Octagon', w: 128, h: 128, sym: 8, players: 8, theme: 'winds', blurb: 'test fixture',
    feats: [
      { c: [64, 64, 6, WATER] }, { c: [26, 50, 2.5, ROCK] }, { s: [50, 30, 56, 36, 1.6, ROCK] }, { c: [44, 40, 1.5, WATER] },
    ],
    bases: [{ cx: 12, cy: 36, dir: 6, main: true }, { cx: 30, cy: 30, dir: 7 }, { cx: 40, cy: 54, dir: 7 }],
  },
};
for (const [id, def] of Object.entries(FIXTURES)) registerMap(id, def);
/** every map the generic tests cover: all of DEFS, campaign-only maps included (so new maps are checked automatically),
 *  plus the fixtures */
const ALL_IDS = [...MAP_IDS, ...CAMPAIGN_MAP_IDS, ...Object.keys(FIXTURES)];
const infoOf = (id) => mapInfo(id) || FIXTURES[id];

const resRects = (map) => {
  const out = [];
  for (const b of map.bases) {
    for (const o of b.ore) out.push({ t: 'ore', x: o.x, y: o.y, w: 1, h: 1, amount: o.amount });
    for (const v of b.vents) out.push({ t: 'vent', x: v.x, y: v.y, w: 2, h: 2, amount: v.amount });
  }
  return out;
};
const key = (r) => `${r.t}:${r.x},${r.y},${r.w},${r.h},${r.amount}`;

// symmetry elements as tile-rect transforms
// (a point is a rect of size 0); a base's dir turns with it: +2 per 90 degrees, and the mirror maps d to 14 - d
const nd = (r, d) => (r.dir === undefined ? {} : { dir: d % 8 });
const turn = (map, r) => ({ ...r, x: map.w - r.y - r.h, y: r.x, w: r.h, h: r.w, ...nd(r, r.dir + 2) }); // 90 degrees clockwise
const flip = (map, r) => ({ ...r, x: r.y, y: r.x, w: r.h, h: r.w, ...nd(r, 14 - r.dir) }); // mirror across x = y
const halfTurn = (map, r) => ({ ...r, x: map.w - r.x - r.w, y: map.h - r.y - r.h, ...nd(r, r.dir + 4) });
/** the non-identity elements of the map's symmetry group: the half turn (sym 2), the turns (sym 4), turns and mirrors (sym 8) */
function symmetries(map) {
  if (map.sym === 2) return [halfTurn];
  const turns = [1, 2, 3].map((k) => (m, r) => { for (let i = 0; i < k; i++) r = turn(m, r); return r; });
  if (map.sym === 4) return turns;
  assert.equal(map.sym, 8);
  return [...turns, (m, r) => flip(m, r), ...turns.map((t) => (m, r) => t(m, flip(m, r)))];
}

/** pather over terrain + resources only (no structures) */
function terrainPather(map) {
  const P = makePather(map.w, map.h, map.tiles);
  for (const r of resRects(map)) setRect(P, r.x, r.y, r.w, r.h, true);
  return P;
}

/** BFS over walkable tiles with the units' movement rule (8-connected, no corner cutting) */
function reach(P, sx, sy) {
  const seen = new Uint8Array(P.w * P.h);
  const q = [[sx, sy]];
  seen[sy * P.w + sx] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (!walkTile(P, nx, ny) || seen[ny * P.w + nx]) continue;
        if (dx && dy && (!walkTile(P, nx, y) || !walkTile(P, x, ny))) continue;
        seen[ny * P.w + nx] = 1;
        q.push([nx, ny]);
      }
  }
  return seen;
}

const hubSize = TYPES.f_hub.size;
for (const f of FACTION_IDS) assert.deepEqual(TYPES[FACTIONS[f].hub].size, hubSize);

test('MAP_INFO lists 2-player maps, a 4-player map and at least six 8-player maps', () => {
  assert.ok(MAP_IDS.length >= 3);
  assert.ok(MAP_IDS.some((id) => MAP_INFO[id].players === 4));
  assert.ok(MAP_IDS.filter((id) => MAP_INFO[id].players === 8).length >= 6);
  for (const id of MAP_IDS) assert.ok([2, 4, 8].includes(MAP_INFO[id].players), id);
  assert.ok(MAP_IDS.filter((id) => MAP_INFO[id].players === 2).length >= 2);
  assert.throws(() => getMap('nope'));
  assert.equal(getMap('duel'), getMap('duel'), 'maps are cached');
});

test('every map names a known terrain theme; the original maps keep their own look', () => {
  assert.deepEqual(THEME_IDS, ['duel', 'crossing', 'winds', 'crown']);
  for (const id of [...MAP_IDS, ...CAMPAIGN_MAP_IDS]) {
    assert.ok(THEME_IDS.includes(mapInfo(id).theme), `${id} theme ${mapInfo(id).theme}`);
    assert.equal(getMap(id).theme, mapInfo(id).theme, `${id}: map.theme`);
  }
  for (const id of THEME_IDS) assert.equal(mapInfo(id).theme, id);
});

test('campaign-only maps: built and loadable, never offered in a menu or an online room (docs/CHAPTER2.md 4.3)', () => {
  assert.deepEqual(CAMPAIGN_MAP_IDS, ['crown']);
  for (const id of CAMPAIGN_MAP_IDS) {
    assert.ok(!MAP_IDS.includes(id) && !Object.hasOwn(MAP_INFO, id), `${id} is not offered`);
    assert.equal(mapInfo(id).campaign, true);
    assert.equal(getMap(id).id, id);
  }
  for (const id of MAP_IDS) assert.equal(mapInfo(id), MAP_INFO[id]);
  assert.equal(mapInfo('nope'), undefined);
  assert.equal(mapInfo('toString'), undefined);
});

test('the seven campaign battlefields exist with their shapes (docs/CAMPAIGN.md 3.5)', () => {
  const want = { kettle: [64, 2], drift: [64, 2], ford: [64, 2], rim: [96, 4], yard: [96, 4], verge: [96, 2], throat: [128, 4] };
  for (const [id, [size, players]] of Object.entries(want)) {
    assert.ok(MAP_INFO[id], id);
    assert.deepEqual([MAP_INFO[id].w, MAP_INFO[id].h, MAP_INFO[id].players], [size, size, players], id);
  }
  assert.equal(getMap('verge').bases.length, 6, 'verge: mains, naturals and a third each');
  assert.equal(getMap('throat').bases.length, 12);
});

for (const id of ALL_IDS) {
  const map = getMap(id);

  test(`${id}: dimensions, border and starts`, () => {
    assert.equal(map.w, infoOf(id).w);
    assert.equal(map.h, infoOf(id).h);
    assert.equal(map.players, map.sym, 'one start per symmetry copy');
    assert.equal(map.tiles.length, map.w * map.h);
    assert.equal(map.starts.length, map.players);
    for (let i = 0; i < map.tiles.length; i++) assert.ok(map.tiles[i] <= 2);
    for (let x = 0; x < map.w; x++) assert.ok(map.tiles[x] && map.tiles[(map.h - 1) * map.w + x], 'border');
    for (let y = 0; y < map.h; y++) assert.ok(map.tiles[y * map.w] && map.tiles[y * map.w + map.w - 1], 'border');
    const mains = map.bases.filter((b) => b.main);
    assert.equal(mains.length, map.players);
    for (const s of map.starts) assert.ok(mains.some((b) => b.x === s.x && b.y === s.y));
    if (map.sym !== 8) assert.equal(map.bases.length % map.players, 0); // sym 8: a base on a mirror line has 4 copies
    for (const b of map.bases) {
      assert.equal(b.ore.length, 8);
      assert.equal(b.vents.length, 2);
    }
  });

  test(`${id}: exact symmetry (sym ${map.sym}) of terrain, resources, bases and starts`, () => {
    if (map.sym !== 2) assert.equal(map.w, map.h);
    const all = new Set(resRects(map).map(key));
    const bkey = (b) => `${b.x},${b.y},${b.dir},${b.main}`;
    const bases = new Set(map.bases.map((b) => bkey(b)));
    assert.equal(bases.size, map.bases.length, 'no two bases on one spot');
    const starts = new Set(map.starts.map((s) => `${s.x},${s.y}`));
    for (const xf of symmetries(map)) {
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++) {
          const r = xf(map, { x, y, w: 1, h: 1 });
          if (map.tiles[y * map.w + x] !== map.tiles[r.y * map.w + r.x]) assert.fail(`tile ${x},${y} vs ${r.x},${r.y}`);
        }
      for (const r of resRects(map)) assert.ok(all.has(key(xf(map, r))), `resource ${key(r)} has no mirror`);
      for (const b of map.bases) assert.ok(bases.has(bkey({ ...xf(map, { x: b.x, y: b.y, w: 0, h: 0, dir: b.dir }), main: b.main })), `base ${bkey(b)} has no mirror`);
      for (const s of map.starts) {
        const r = xf(map, { x: s.x, y: s.y, w: 0, h: 0 });
        assert.ok(starts.has(`${r.x},${r.y}`), 'start mirror');
      }
    }
  });

  test(`${id}: resources lie on ground, inside the map, and never overlap`, () => {
    const occ = new Set();
    for (const r of resRects(map)) {
      for (let y = r.y; y < r.y + r.h; y++)
        for (let x = r.x; x < r.x + r.w; x++) {
          assert.ok(x >= 1 && y >= 1 && x < map.w - 1 && y < map.h - 1, `${key(r)} inside`);
          assert.equal(map.tiles[y * map.w + x], GROUND, `${key(r)} on ground`);
          assert.ok(!occ.has(`${x},${y}`), `${key(r)} overlaps`);
          occ.add(`${x},${y}`);
        }
    }
  });

  test(`${id}: all starts and bases are mutually reachable by ground`, () => {
    const P = terrainPather(map);
    const s0 = map.starts[0];
    const seen = reach(P, s0.x, s0.y);
    for (const s of map.starts) assert.ok(seen[s.y * map.w + s.x], `start ${s.x},${s.y} unreachable from ${s0.x},${s0.y}`);
    for (const b of map.bases) {
      assert.ok(seen[b.y * map.w + b.x], `base ${b.x},${b.y} unreachable`);
      // every resource can be mined: some walkable reachable tile touches it
      for (const r of [...b.ore.map((o) => ({ ...o, w: 1, h: 1 })), ...b.vents.map((v) => ({ ...v, w: 2, h: 2 }))]) {
        let touch = false;
        for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) if (walkTile(P, x, y) && seen[y * map.w + x]) touch = true;
        assert.ok(touch, `resource at ${r.x},${r.y} is walled in`);
      }
    }
    // a main's own resources are close to it, and every main has a nearby expansion
    for (const m of map.bases.filter((b) => b.main)) {
      for (const o of m.ore) assert.ok(Math.abs(o.x - m.x) <= 8 && Math.abs(o.y - m.y) <= 8);
      const nat = map.bases.filter((b) => !b.main).map((b) => Math.abs(b.x - m.x) + Math.abs(b.y - m.y));
      assert.ok(Math.min(...nat) <= 40, 'nearby expansion');
    }
  });

  test(`${id}: every base has room for its hub, 3 tiles clear of resources`, () => {
    const res = resRects(map);
    for (const b of map.bases) {
      const tx = b.x - 2, ty = b.y - 2;
      for (let y = ty; y < ty + hubSize[1]; y++) for (let x = tx; x < tx + hubSize[0]; x++) assert.equal(map.tiles[y * map.w + x], GROUND);
      for (const r of res) {
        const gx = Math.max(r.x - (tx + hubSize[0]), tx - (r.x + r.w)), gy = Math.max(r.y - (ty + hubSize[1]), ty - (r.y + r.h));
        assert.ok(Math.max(gx, gy) >= 3, `base ${b.x},${b.y}: resource ${key(r)} only ${Math.max(gx, gy)} tiles from the hub`);
      }
    }
    // in a real game every free base accepts a hub of each faction at its centre
    const g = createGame({ seed: 3, map: id, players: [{ faction: 'forge' }, { faction: 'thorn' }] });
    const taken = new Set(g.ents.filter((e) => TYPES[e.t].tags.includes('hub')).map((e) => `${e.tx},${e.ty}`));
    for (const b of map.bases) {
      if (taken.has(`${b.x - 2},${b.y - 2}`)) continue;
      for (const f of FACTION_IDS) assert.ok(canPlace(g, 0, FACTIONS[f].hub, b.x - 2, b.y - 2), `${id} base ${b.x},${b.y} rejects ${f} hub`);
    }
  });

  test(`${id}: start hubs and workers are placed validly for a full game`, () => {
    const g = createGame({ seed: 5, map: id, players: Array.from({ length: map.players }, (_, i) => ({ faction: FACTION_IDS[i % 3], team: i })) });
    g.P.budget = 100;
    const seats = new Set();
    for (let i = 0; i < map.players; i++) {
      const hub = g.ents.find((e) => e.owner === i && TYPES[e.t].tags.includes('hub'));
      assert.ok(hub, `seat ${i} hub`);
      assert.ok(hub.done && hub.hp === TYPES[hub.t].hp);
      const s = map.starts.find((st) => st.x - 2 === hub.tx && st.y - 2 === hub.ty);
      assert.ok(s, 'hub sits on a start');
      seats.add(`${s.x},${s.y}`);
      const workers = g.ents.filter((e) => e.owner === i && e.orders);
      assert.equal(workers.length, START_WORKERS);
      const f = getField(g.P, hub.tx, hub.ty, hub.tx + 4, hub.ty + 4);
      for (const w of workers) {
        assert.ok(walkTile(g.P, Math.floor(w.x / TILE), Math.floor(w.y / TILE)), 'worker on a walkable tile');
        assert.ok(f.dist[Math.floor(w.y / TILE) * map.w + Math.floor(w.x / TILE)] < INF, 'worker can reach its hub');
        assert.equal(w.orders[0] && w.orders[0].k, 'gather', 'workers start gathering');
      }
      assert.equal(g.players[i].supply, START_WORKERS);
      assert.equal(g.players[i].supplyCap, TYPES[hub.t].provides);
    }
    assert.equal(seats.size, map.players, 'one start per seat');
  });
}

test('2 players on the 4-player map start in opposite corners', () => {
  const g = createGame({ seed: 1, map: 'winds', players: [{ faction: 'forge' }, { faction: 'lumen' }] });
  const [a, b] = [0, 1].map((s) => g.ents.find((e) => e.owner === s && TYPES[e.t].tags.includes('hub')));
  assert.equal(a.x + b.x, g.map.w * TILE);
  assert.equal(a.y + b.y, g.map.h * TILE);
});

test('startOrder: 4-start maps keep their orders; 8-start maps give distinct starts for every seat count', () => {
  assert.deepEqual(startOrder(4, 2), [0, 2]);
  assert.deepEqual(startOrder(4, 3), [0, 1, 2]);
  assert.deepEqual(startOrder(4, 4), [0, 1, 2, 3]);
  assert.deepEqual(startOrder(2, 2), [0, 1]);
  for (let seats = 2; seats <= 8; seats++) {
    const o = startOrder(8, seats).slice(0, seats);
    assert.equal(o.length, seats);
    assert.equal(new Set(o).size, seats, `${seats} seats: distinct`);
    assert.ok(o.every((i) => Number.isInteger(i) && i >= 0 && i < 8));
  }
  assert.deepEqual(startOrder(8, 2), [0, 4]);
  assert.deepEqual(startOrder(8, 4), [0, 2, 4, 6]);
});

// fewer seats than starts on an 8-player map: the seats spread out evenly
for (const id of [...MAP_IDS.filter((m) => MAP_INFO[m].players === 8), 't_octa']) {
  test(`${id}: fewer players than starts spread out (2 opposite, 3 equally far, 4 one per quarter)`, () => {
    const map = getMap(id);
    const hubsOf = (seats) => {
      const g = createGame({ seed: 1, map: id, players: Array.from({ length: seats }, (_, i) => ({ faction: FACTION_IDS[i % 3] })) });
      return Array.from({ length: seats }, (_, s) => g.ents.find((e) => e.owner === s && TYPES[e.t].tags.includes('hub')));
    };
    const W = map.w * TILE, H = map.h * TILE;
    const [a, b] = hubsOf(2);
    assert.deepEqual([a.x + b.x, a.y + b.y], [W, H], '2 players: half-turn images');
    // 3 players: every player's nearest rival is equally far
    const three = hubsOf(3);
    const near = three.map((h) => Math.min(...three.filter((o) => o !== h).map((o) => (o.x - h.x) ** 2 + (o.y - h.y) ** 2)));
    assert.equal(new Set(near).size, 1, `3 players: nearest rivals ${near}`);
    // 4 players: the starts are one set of 90-degree turns
    const four = hubsOf(4).map((h) => `${h.x},${h.y}`); // hub centres
    const set = new Set(four);
    for (const k of four) {
      const [x, y] = k.split(',').map(Number);
      assert.ok(set.has(`${W - y},${x}`), `4 players: ${k} turned 90 degrees is a start`);
    }
    for (let seats = 5; seats <= 8; seats++) assert.equal(new Set(hubsOf(seats).map((h) => h.id)).size, seats);
  });
}

// Design rules of single 8-player maps that the generic checks above cannot see. Ground paths between hub squares
// (the 4x4 tiles a base's hub covers) over terrain and resources, in tenths of a tile (a straight step costs 10, a
// diagonal 14); hub squares are exact images of each other, so the distances keep the map's symmetry.
function hubPaths(id) {
  const map = getMap(id);
  const P = terrainPather(map);
  P.budget = 1e9;
  const fields = map.starts.map((s) => getField(P, s.x - 2, s.y - 2, s.x + 2, s.y + 2).dist);
  const to = (seat, b) => {
    let m = INF;
    for (let y = b.y - 2; y < b.y + 2; y++) for (let x = b.x - 2; x < b.x + 2; x++) m = Math.min(m, fields[seat][y * map.w + x]);
    return m;
  };
  const others = map.bases.filter((b) => !b.main);
  /** per non-main base: its distance from every start, the nearest distance and the seats at that distance */
  const near = others.map((b) => {
    const d = map.starts.map((_, s) => to(s, b));
    const min = Math.min(...d);
    return { b, d, min, seats: d.flatMap((v, s) => (v === min ? [s] : [])), next: Math.min(...d.filter((v) => v > min)) };
  });
  return { map, start: (i, j) => to(i, map.starts[j]), near };
}

test('floes: no natural is private; every expansion is equally near two starts, and neighbours start far apart', () => {
  const { start, near } = hubPaths('floes');
  assert.equal(near.length, 16, 'every expansion sits on a mirror line (4 copies)');
  for (const n of near) assert.ok(n.seats.length >= 2, `base ${n.b.x},${n.b.y} belongs to seat ${n.seats} alone`);
  // seat 0's three nearest expansions: the edge plate (shared with seat 7), the inner diagonal plate and the corner plate (seat 1)
  const mine = near.filter((n) => n.seats.includes(0)).sort((a, b) => a.min - b.min).slice(0, 3);
  assert.deepEqual(mine.map((n) => [n.b.x, n.b.y]), [[14, 80], [49, 49], [15, 15]]);
  assert.ok(start(0, 1) >= 500 && start(0, 7) >= 500, `neighbours ${start(0, 1)}, ${start(0, 7)}`);
});

test('folds: a pairs map; team-mates are close, everyone else far; a natural each and a forward base per pair', () => {
  const { map, start, near } = hubPaths('folds');
  for (let s = 0; s < 8; s += 2) assert.ok(start(s, s + 1) <= 350, `seats ${s}, ${s + 1}: ${start(s, s + 1)}`);
  for (let j = 2; j < 8; j++) assert.ok(start(0, j) >= 550, `seat 0 to seat ${j}: ${start(0, j)}`);
  for (let s = 0; s < 8; s++) {
    const own = near.filter((n) => n.seats.length === 1 && n.seats[0] === s).sort((a, b) => a.min - b.min)[0];
    assert.ok(own, `seat ${s} has a natural`);
    assert.ok(own.next - own.min >= 50, `seat ${s}: natural ${own.min} vs ${own.next}`);
  }
  // the pair's forward base on the diagonal: equally near both, much nearer than to anyone else
  const fwd = near.find((n) => n.b.x === 50 && n.b.y === 50);
  assert.deepEqual(fwd.seats, [0, 1]);
  assert.ok(fwd.next - fwd.min >= 200, `forward base ${fwd.min} vs ${fwd.next}`);
  assert.equal(map.w, 136);
  // the divider between the pair's naturals is a solid wall, not a chain of rock tiles touching only at the corners
  const rock = (x, y) => map.tiles[y * map.w + x] === ROCK;
  for (let t = 8; t <= 19; t++) assert.ok(rock(t, t) && rock(t + 1, t) && rock(t, t + 1), `divider at ${t},${t}`);
});

test('wardstone: walled valleys; neighbours are far by ground though close in a straight line; a private natural each', () => {
  const { map, start, near } = hubPaths('wardstone');
  const [a, b] = [map.starts[0], map.starts[7]];
  const straight = Math.hypot(a.x - b.x, a.y - b.y) * 10;
  assert.ok(start(0, 7) >= 1.8 * straight, `seat 7: ${start(0, 7)} by ground, ${straight.toFixed(0)} straight`);
  assert.ok(start(0, 1) >= 700 && start(0, 7) >= 700, `neighbours ${start(0, 1)}, ${start(0, 7)}`);
  const own = near.filter((n) => n.seats.length === 1 && n.seats[0] === 0).sort((x, y) => x.min - y.min)[0];
  assert.ok(own && own.next - own.min >= 200, 'a natural inside the valley');
  // eight basin bases inside the ring, none nearer than 35 tiles to any main
  const c = map.w / 2;
  const basin = near.filter((n) => Math.hypot(n.b.x - c, n.b.y - c) < 44);
  assert.equal(basin.length, 8);
  for (const n of basin) assert.ok(n.min >= 350, `basin base ${n.b.x},${n.b.y} only ${n.min} from a main`);
});

test('crown: the Sink plaza in a ring with four gates, a spire per main, two edge bases each (docs/CHAPTER2.md 4.3, 7.2)', () => {
  const { map, start, near } = hubPaths('crown');
  const c = map.w / 2, T = (x, y) => map.tiles[Math.floor(y) * map.w + Math.floor(x)];
  assert.deepEqual([map.w, map.h, map.players, map.sym, map.theme], [128, 128, 4, 4, 'crown']);
  // the plaza: open ground round the middle but for the four flux mouths; the Governor (4x4) fits at its centre
  let water = 0;
  for (let y = c - 17; y < c + 17; y++) for (let x = c - 17; x < c + 17; x++) {
    if ((x + 0.5 - c) ** 2 + (y + 0.5 - c) ** 2 > 17 * 17) continue;
    assert.notEqual(map.tiles[y * map.w + x], ROCK, `plaza tile ${x},${y}`);
    if (map.tiles[y * map.w + x] === WATER) water++;
  }
  assert.ok(water >= 4 * 12 && water <= 4 * 30, `four flux mouths: ${water} tiles`);
  for (let y = c - 4; y < c + 4; y++) for (let x = c - 4; x < c + 4; x++) assert.equal(map.tiles[y * map.w + x], GROUND, `Sink ${x},${y}`);
  const g = createGame({ seed: 1, map: 'crown', players: [{ faction: 'forge' }, { faction: 'thorn' }] });
  assert.ok(canPlace(g, 0, 'f_crane', c - 2, c - 2), 'a 4x4 structure fits on the Sink');
  // the ring (radius 18.5 to 23): rock all round but for four gates, one on each axis
  const gaps = [];
  for (let i = 0; i < 720; i++) {
    const a = (i / 720) * Math.PI * 2, open = T(c + Math.cos(a) * 20.75, c + Math.sin(a) * 20.75) !== ROCK;
    if (open && (!gaps.length || gaps[gaps.length - 1].end !== i - 1)) gaps.push({ from: i, end: i }); else if (open) gaps[gaps.length - 1].end = i;
  }
  if (gaps.length > 1 && gaps[0].from === 0 && gaps[gaps.length - 1].end === 719) { gaps[0].from = gaps.pop().from - 720; }
  assert.equal(gaps.length, 4, `ring gates ${JSON.stringify(gaps)}`);
  for (const gp of gaps) {
    const mid = (((gp.from + gp.end) / 2) + 720) % 720;
    assert.ok([0, 180, 360, 540].some((q) => Math.abs(mid - q) <= 2), `gate at ${mid / 2} degrees`);
  }
  // a spire on each diagonal, joined to the ring, pointing at the main's ramp
  for (let t = 40; t <= 46; t++) assert.equal(map.tiles[t * map.w + t], ROCK, `spire ${t},${t}`);
  // every start is as far from the Sink by ground (the field's tie-breaks differ by a tile at most)
  const fields = map.starts.map((s) => { const P = terrainPather(map); P.budget = 1e9; return getField(P, s.x - 2, s.y - 2, s.x + 2, s.y + 2).dist; });
  const toSink = fields.map((f) => f[c * map.w + c]);
  assert.ok(Math.max(...toSink) - Math.min(...toSink) <= 20, `to the Sink ${toSink}`);
  assert.ok(Math.min(...toSink) >= 700, 'the Sink is a march away from every main');
  // two edge bases per main, equally near it and far nearer to it than to anyone else
  const own = near.filter((n) => n.seats.length === 1 && n.seats[0] === 0).sort((a, b) => a.min - b.min);
  assert.equal(own.length, 2);
  assert.ok(Math.abs(own[0].min - own[1].min) <= 10 && own[0].next - own[0].min >= 400, JSON.stringify(own.map((n) => [n.min, n.next])));
  assert.ok(start(0, 1) >= 900 && start(0, 2) > start(0, 1), `neighbour ${start(0, 1)}, opposite ${start(0, 2)}`);
});

test('buildMap builds a description without caching it; getMap caches the same result', () => {
  assert.notEqual(buildMap('t_octa', FIXTURES.t_octa), buildMap('t_octa', FIXTURES.t_octa), 'not cached');
  assert.equal(getMap('t_octa'), getMap('t_octa'), 'cached');
  const b = buildMap('t_octa', FIXTURES.t_octa);
  const m = getMap('t_octa');
  assert.deepEqual({ ...b, tiles: [...b.tiles] }, { ...m, tiles: [...m.tiles] });
  assert.ok(!MAP_IDS.includes('t_octa') && !MAP_INFO.t_octa, 'registered maps are never offered');
  assert.throws(() => registerMap('duel', FIXTURES.t_octa), /exists/);
});

test('baseLayout: a mirrored base gets the mirror image across the diagonal through its centre, 3 tiles clear of the hub', () => {
  const cx = 40, cy = 50;
  const set = (lay) => new Set([...lay.ore.map((o) => `o${o.x},${o.y},${o.amount}`), ...lay.vents.map((v) => `v${v.x},${v.y},${v.amount}`)]);
  for (let d = 0; d < 8; d++) {
    const plain = baseLayout(cx, cy, d);
    const mir = baseLayout(cx, cy, (14 - d) % 8, true);
    // reflect a square rect at offset (ox, oy) to (oy, ox)
    const want = new Set([...plain.ore.map((o) => `o${cx + o.y - cy},${cy + o.x - cx},${o.amount}`), ...plain.vents.map((v) => `v${cx + v.y - cy},${cy + v.x - cx},${v.amount}`)]);
    assert.deepEqual(set(mir), want, `dir ${d}`);
    for (const lay of [plain, mir]) {
      for (const [r, s] of [...lay.ore.map((o) => [o, 1]), ...lay.vents.map((v) => [v, 2])]) {
        const gx = Math.max(r.x - (cx + 2), cx - 2 - (r.x + s)), gy = Math.max(r.y - (cy + 2), cy - 2 - (r.y + s));
        assert.ok(Math.max(gx, gy) >= 3, `dir ${d}: ${r.x},${r.y}`);
      }
    }
  }
});

test('sym 8: starts run clockwise; start i + 4 is the half turn of start i; even and odd starts are 90-degree sets', () => {
  const map = getMap('t_octa');
  const c = map.w / 2;
  const v = map.starts.map((s) => [s.x - c, s.y - c]);
  for (let i = 0; i < 8; i++) {
    const [ax, ay] = v[i], [bx, by] = v[(i + 1) % 8];
    assert.ok(ax * by - ay * bx > 0, `start ${i + 1} is clockwise of start ${i}`);
    assert.deepEqual(v[(i + 4) % 8], [-ax, -ay]);
    assert.deepEqual(v[(i + 2) % 8], [-ay, ax], `start ${i + 2} is start ${i} turned 90 degrees clockwise`);
  }
  assert.deepEqual(map.starts[0], { x: 12, y: 36 }, 'player 0 gets the described main');
  for (const b of map.bases.filter((b) => b.main)) assert.deepEqual(map.starts[b.owner], { x: b.x, y: b.y });
  // the (30, 30) base sits on the diagonal: 4 copies, not 8
  assert.equal(map.bases.length, 8 + 4 + 8);
  assert.equal(map.bases.filter((b) => b.x === b.y || b.x + b.y === map.w).length, 4);
});

test('buildMap rejects descriptions it cannot make fair', () => {
  const d = FIXTURES.t_octa;
  const main = (cx, cy) => ({ ...d, bases: [{ cx, cy, dir: 6, main: true }] });
  assert.throws(() => buildMap('x', { ...d, h: 120 }), /square/);
  assert.throws(() => buildMap('x', main(30, 30)), /mirror line/);
  assert.throws(() => buildMap('x', main(64, 20)), /mirror line/);
  assert.throws(() => buildMap('x', { ...d, sym: 6 }), /sym/);
  assert.throws(() => buildMap('x', { ...d, players: 4 }), /players/);
  assert.throws(() => buildMap('x', { ...d, bases: [...d.bases, { cx: 30, cy: 30, dir: 7, main: true }] }), /main/);
  // a base on the diagonal that faces across it would get two different layouts on one spot
  assert.throws(() => buildMap('x', { ...d, bases: [d.bases[0], { cx: 30, cy: 30, dir: 0 }] }), /disagree/);
  assert.throws(() => buildMap('x', { ...d, feats: [{ c: [1, 2, 3] }] }), /feature/);
});
