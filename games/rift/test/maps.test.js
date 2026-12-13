import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getMap, MAP_IDS, MAP_INFO, GROUND, THEME_IDS } from '../src/sim/maps.js';
import { makePather, setRect, walkTile, getField, INF } from '../src/sim/path.js';
import { TYPES, FACTIONS, FACTION_IDS, START_WORKERS } from '../src/sim/data.js';
import { createGame, canPlace } from '../src/sim/game.js';
import { TILE } from '../src/sim/math.js';

const resRects = (map) => {
  const out = [];
  for (const b of map.bases) {
    for (const o of b.ore) out.push({ t: 'ore', x: o.x, y: o.y, w: 1, h: 1, amount: o.amount });
    for (const v of b.vents) out.push({ t: 'vent', x: v.x, y: v.y, w: 2, h: 2, amount: v.amount });
  }
  return out;
};
const key = (r) => `${r.t}:${r.x},${r.y},${r.w},${r.h},${r.amount}`;

/** rotate a tile rect by the map's symmetry (180 degrees for 2 players, 90 degrees clockwise for 4) */
function rot(map, r) {
  if (map.players === 4) return { ...r, x: map.w - r.y - r.h, y: r.x, w: r.h, h: r.w };
  return { ...r, x: map.w - r.x - r.w, y: map.h - r.y - r.h };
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

test('MAP_INFO lists at least three maps including a duel, an expansion map and a 4-player map', () => {
  assert.ok(MAP_IDS.length >= 3);
  assert.ok(MAP_IDS.some((id) => MAP_INFO[id].players === 4));
  assert.ok(MAP_IDS.filter((id) => MAP_INFO[id].players === 2).length >= 2);
  assert.throws(() => getMap('nope'));
  assert.equal(getMap('duel'), getMap('duel'), 'maps are cached');
});

test('every map names a known terrain theme; the original maps keep their own look', () => {
  assert.deepEqual(THEME_IDS, ['duel', 'crossing', 'winds']);
  for (const id of MAP_IDS) {
    assert.ok(THEME_IDS.includes(MAP_INFO[id].theme), `${id} theme ${MAP_INFO[id].theme}`);
    assert.equal(getMap(id).theme, MAP_INFO[id].theme, `${id}: map.theme`);
  }
  for (const id of THEME_IDS) assert.equal(MAP_INFO[id].theme, id);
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

for (const id of MAP_IDS) {
  const map = getMap(id);

  test(`${id}: dimensions, border and starts`, () => {
    assert.equal(map.w, MAP_INFO[id].w);
    assert.equal(map.h, MAP_INFO[id].h);
    assert.equal(map.tiles.length, map.w * map.h);
    assert.equal(map.starts.length, map.players);
    for (let i = 0; i < map.tiles.length; i++) assert.ok(map.tiles[i] <= 2);
    for (let x = 0; x < map.w; x++) assert.ok(map.tiles[x] && map.tiles[(map.h - 1) * map.w + x], 'border');
    for (let y = 0; y < map.h; y++) assert.ok(map.tiles[y * map.w] && map.tiles[y * map.w + map.w - 1], 'border');
    const mains = map.bases.filter((b) => b.main);
    assert.equal(mains.length, map.players);
    for (const s of map.starts) assert.ok(mains.some((b) => b.x === s.x && b.y === s.y));
    assert.equal(map.bases.length % map.players, 0);
    for (const b of map.bases) {
      assert.equal(b.ore.length, 8);
      assert.equal(b.vents.length, 2);
    }
  });

  test(`${id}: exact rotational symmetry of terrain, resources and starts`, () => {
    if (map.players === 4) assert.equal(map.w, map.h);
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        const r = rot(map, { x, y, w: 1, h: 1 });
        assert.equal(map.tiles[y * map.w + x], map.tiles[r.y * map.w + r.x], `tile ${x},${y} vs ${r.x},${r.y}`);
      }
    const all = new Set(resRects(map).map(key));
    for (const r of resRects(map)) assert.ok(all.has(key(rot(map, r))), `resource ${key(r)} has no mirror`);
    const starts = new Set(map.starts.map((s) => `${s.x},${s.y}`));
    for (const s of map.starts) {
      const r = rot(map, { x: s.x, y: s.y, w: 0, h: 0 });
      assert.ok(starts.has(`${r.x},${r.y}`), 'start mirror');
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
