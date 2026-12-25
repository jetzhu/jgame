// Resuming a battle (docs/CAMPAIGN.md 5.3, 5.6, tests of 10.2): a game rebuilt from { setup, log } reaches the same
// hash at the same tick, with system commands in the log; a changed build id or a hash mismatch reports a restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashGame } from '../src/sim/game.js';
import { LocalSession, ReplaySession, BUILD_ID } from '../src/client/session.js';
import { tutorialSetup } from '../src/campaign/tutorial.js';

const skirmish = () => ({
  seed: -123456789, map: 'kettle',
  players: [
    { name: 'A', faction: 'forge', team: 0, ai: 'normal' },
    { name: 'B', faction: 'thorn', team: 1, ai: 'normal' },
  ],
});

/** A session with player commands and system commands sprinkled over `ticks` ticks. */
function played(setup, ticks) {
  const s = new LocalSession(setup, 0);
  for (let i = 0; i < ticks; i++) {
    const g = s.game;
    if (i === 10) s.system({ t: 'grant', seat: 0, ore: 300 });
    if (i === 30) s.system({ t: 'spawn', seat: 1, type: 't_skitter', n: 3, tx: 38, ty: 38, amove: [10, 10] });
    if (i % 97 === 5) {
      const ws = g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === 'f_worker');
      const ore = g.ents.find((e) => !e.dead && e.t === 'ore');
      if (ws.length && ore) s.send({ t: 'gather', ids: ws.map((e) => e.id), target: ore.id });
    }
    if (i === 200) s.send({ t: 'train', ids: [g.ents.find((e) => e.owner === 0 && e.t === 'f_hub').id], type: 'f_worker' });
    // Patrol and Guard (docs/AUTOMATION.md 8.5): a route with a following point, and a guard on the main base
    const ws = g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === 'f_worker');
    if (i === 300 && ws.length > 2) s.send({ t: 'patrol', ids: [ws[0].id, ws[1].id], x: ws[0].x + 1500, y: ws[0].y, q: true });
    if (i === 301 && ws.length > 2) s.send({ t: 'patrol', ids: [ws[0].id, ws[1].id], x: ws[0].x + 1500, y: ws[0].y + 1500, add: 1 });
    // Base Autonomy and the settings (docs/AUTOMATION.md 8.5), all in the log
    const hb = g.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
    if (i === 400 && hb) { s.send({ t: 'auto', ids: [hb.id], lv: 1 }); s.send({ t: 'fund', ids: [hb.id], ore: 100, flux: 50 }); s.send({ t: 'pref', k: 'work', on: true }); }
    if (i === 700 && hb) s.send({ t: 'auto', ids: [hb.id], take: 1 });
    if (i === 750 && hb) s.send({ t: 'auto', ids: [hb.id], lv: 2 }); // Defend (A3): its RNG and seen memory replay too
    if (i === 850 && hb) { s.send({ t: 'auto', ids: [hb.id], lv: 3 }); s.send({ t: 'auto', ids: [hb.id], surplus: 2 }); } // Full and Surplus (A4)
    if (i === 320 && ws.length > 2) s.send({ t: 'guard', ids: [ws[2].id], target: g.ents.find((e) => e.owner === 0 && e.t === 'f_hub').id });
    s.tick();
  }
  return s;
}

test('LocalSession.system: its own queue, applied as seat -1 before the next tick even if sent while paused, and logged', () => {
  const s = new LocalSession(tutorialSetup('T'), 0);
  s.paused = true;
  s.send({ t: 'stop', ids: [1] });
  s.system({ t: 'grant', seat: 0, ore: 100 });
  assert.equal(s.pending.length, 0, 'send() drops commands while paused');
  assert.equal(s.sysq.length, 1, 'system() queues while paused');
  s.update(1000);
  assert.equal(s.game.tick, 0, 'nothing runs while paused');
  s.paused = false;
  s.update(50);
  assert.equal(s.game.tick, 1);
  assert.equal(s.game.players[0].ore, 400);
  assert.deepEqual(s.log[0], [0, -1, { t: 'grant', seat: 0, ore: 100 }]);
});

test('a game rebuilt from { setup, log } reaches the same hash at the same tick (system commands in the log)', async () => {
  for (const setup of [tutorialSetup('T'), skirmish()]) {
    const s = played(setup, 900);
    assert.ok(s.log.some((l) => l[1] === -1), 'system commands logged');
    const rep = JSON.parse(JSON.stringify(s.snapshot({ kind: 'test', tutorial: { step: 7 } })));
    assert.equal(rep.build, BUILD_ID);
    assert.equal(rep.ticks, 900);
    assert.equal(rep.kind, 'test');
    let calls = 0;
    const r = await LocalSession.resume(rep, () => calls++, { slice: 0 });
    assert.ok(r.ok, `resume failed: ${r.reason}`);
    assert.equal(r.session.game.tick, s.game.tick);
    assert.equal(hashGame(r.session.game), hashGame(s.game));
    assert.ok(r.session.paused, 'resumed paused');
    assert.equal(r.session.log.length, s.log.length);
    assert.ok(calls >= 1);
    // both continue identically
    for (const x of [s, r.session]) {
      x.system({ t: 'grant', seat: 1, ore: 50 });
      for (let i = 0; i < 300; i++) x.tick();
    }
    assert.equal(hashGame(r.session.game), hashGame(s.game));
  }
});

test('a Deep Tier game with cast commands in its log rebuilds to the same hash (energy, wind-ups, statuses)', async () => {
  const setup = { ...skirmish(), tech: 'deep', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'thorn', team: 1, ai: 'normal' }] };
  const s = new LocalSession(setup, 0);
  const mine = (t) => s.game.ents.filter((e) => !e.dead && e.owner === 0 && e.t === t);
  let casts = 0, landed = 0;
  for (let i = 0; i < 700; i++) {
    const hb = mine('f_hub')[0];
    const tx = Math.floor(hb.x / 256) + 4, ty = Math.floor(hb.y / 256) + 4;
    if (i === 5) { s.system({ t: 'spawn', seat: 0, type: 'f_fitter', n: 2, tx, ty }); s.system({ t: 'spawn', seat: 0, type: 'f_rifle', n: 4, tx: tx + 3, ty }); }
    const fs = mine('f_fitter'), rs = mine('f_rifle');
    if ((i === 60 || i === 61 || i === 400) && fs.length && rs.length) {
      const r = rs[i % rs.length];
      s.send({ t: 'cast', ids: fs.map((e) => e.id), ab: 'brace', x: r.x, y: r.y, q: i === 61 });
      casts++;
    }
    s.tick();
    landed += s.game.events.filter((e) => e.k === 'cast').length;
  }
  assert.equal(casts, 3);
  assert.ok(landed >= 2, `Braces landed: ${landed}`);
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  assert.ok(rep.log.filter((l) => l[2].t === 'cast').length === 3, 'casts logged');
  const r = await LocalSession.resume(rep, () => {}, { slice: 0 });
  assert.ok(r.ok, `resume failed: ${r.reason}`);
  assert.equal(hashGame(r.session.game), hashGame(s.game));
});

test('a Deep Tier game with form switches in its log rebuilds to the same hash (Anchor, a queued Pack, pack-first)', async () => {
  // Deep Tier M5: modeUntil and the swapped type (e.t, e.T) must come back from the log alone
  const setup = { ...skirmish(), tech: 'deep', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'thorn', team: 1, ai: 'normal' }] };
  const s = new LocalSession(setup, 0);
  const mine = (t) => s.game.ents.filter((e) => !e.dead && e.owner === 0 && (e.t === t || e.t === `${t}_d`));
  let anchored = 0;
  for (let i = 0; i < 400; i++) {
    const hb = s.game.ents.find((e) => !e.dead && e.owner === 0 && e.t === 'f_hub');
    const tx = Math.floor(hb.x / 256) + 4, ty = Math.floor(hb.y / 256) + 4;
    if (i === 5) s.system({ t: 'spawn', seat: 0, type: 'f_outrig', n: 3, tx, ty });
    const os = mine('f_outrig').map((e) => e.id);
    if (i === 20) s.send({ t: 'cast', ab: 'mode', ids: os, dir: 1 });
    if (i === 30) s.send({ t: 'cast', ab: 'mode', ids: os.slice(0, 1), dir: -1, q: true });
    if (i === 150) s.send({ t: 'move', ids: os, x: (tx + 6) * 256, y: ty * 256 });
    if (i === 120) anchored = s.game.ents.filter((e) => e.t === 'f_outrig_d').length;
    s.tick();
  }
  assert.equal(anchored, 2, 'two anchored, the third packed again by its queued Pack');
  assert.equal(s.game.ents.filter((e) => e.t === 'f_outrig_d').length, 0, 'the move packed them first');
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  assert.equal(rep.log.filter((l) => l[2].t === 'cast').length, 2, 'switches logged');
  const r = await LocalSession.resume(rep, () => {}, { slice: 0 });
  assert.ok(r.ok, `resume failed: ${r.reason}`);
  assert.equal(hashGame(r.session.game), hashGame(s.game));
});

test('a Deep Tier game saved with shells in flight and brambles growing rebuilds to the same hash (M6)', async () => {
  // game.hits and game.zones are rebuilt from the log alone; the save is taken while both are non-empty
  const setup = { ...skirmish(), tech: 'deep', players: [{ name: 'A', faction: 'thorn', team: 0 }, { name: 'B', faction: 'forge', team: 1 }] };
  const s = new LocalSession(setup, 0);
  let both = 0;
  for (let i = 0; i < 400 && !both; i++) {
    const hb = s.game.ents.find((e) => !e.dead && e.owner === 0 && e.t === 't_hub');
    const tx = Math.floor(hb.x / 256) + 5, ty = Math.floor(hb.y / 256) + 5;
    if (i === 5) { s.system({ t: 'spawn', seat: 0, type: 't_sower', n: 3, tx, ty }); s.system({ t: 'spawn', seat: 1, type: 'f_rifle', n: 4, tx: tx + 6, ty }); }
    if (i === 10) s.send({ t: 'attack', ids: s.game.ents.filter((e) => e.t === 't_sower').map((e) => e.id), x: (tx + 6) * 256, y: ty * 256 });
    s.tick();
    if (s.game.hits.length && s.game.zones.length) both = s.game.tick;
  }
  assert.ok(both, 'a save with a pod in flight and a bramble growing');
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  const r = await LocalSession.resume(rep, () => {}, { slice: 0 });
  assert.ok(r.ok, `resume failed: ${r.reason}`);
  assert.equal(hashGame(r.session.game), hashGame(s.game));
  assert.deepEqual(r.session.game.hits, s.game.hits);
  assert.deepEqual(r.session.game.zones, s.game.zones);
});

test('a Deep Tier game saved with a Broadside in flight, a settled Gloriole covering rebuilds to the same hash (M7)', async () => {
  // the pinnacle state (the hit's ability, coverUntil/coverBy, the settle record, the powers' ready ticks) is rebuilt from the log alone
  const setup = { ...skirmish(), map: 'winds', tech: 'deep', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'lumen', team: 1 }, { name: 'C', faction: 'thorn', team: 2 }] };
  const s = new LocalSession(setup, 0);
  let saved = 0;
  const one = (t) => s.game.ents.find((e) => !e.dead && e.t === t);
  for (let i = 0; i < 400 && !saved; i++) {
    const hb = s.game.ents.find((e) => !e.dead && e.owner === 0 && e.t === 'f_hub');
    const tx = Math.floor(hb.x / 256) + 6, ty = Math.floor(hb.y / 256) + 6;
    if (i === 5) {
      s.system({ t: 'spawn', seat: 0, type: 'f_dock', n: 1, tx, ty });
      s.system({ t: 'spawn', seat: 1, type: 'l_lode', n: 1, tx: tx + 7, ty });
      s.system({ t: 'spawn', seat: 1, type: 'l_warden', n: 3, tx: tx + 8, ty });
      s.system({ t: 'spawn', seat: 2, type: 't_rootmaw', n: 1, tx: tx + 7, ty: ty + 3 });
      s.system({ t: 'spawn', seat: 2, type: 't_skitter', n: 3, tx: tx + 8, ty: ty + 3 });
    }
    if (i === 10) s.send({ t: 'hold', ids: s.game.ents.filter((e) => e.owner === 0 && e.t === 'f_dock').map((e) => e.id) });
    if (i === 60) { const w = one('l_warden'); if (w) s.send({ t: 'cast', ids: [one('f_dock').id], ab: 'broadside', x: w.x, y: w.y }); }
    s.tick();
    if (s.game.hits.some((h) => h.ab === 'broadside') && s.game.ents.some((e) => e.coverUntil > s.game.tick)) saved = s.game.tick;
  }
  assert.ok(saved, 'a save with a Broadside in flight and a unit Covered');
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  const r = await LocalSession.resume(rep, () => {}, { slice: 0 });
  assert.ok(r.ok, `resume failed: ${r.reason}`);
  assert.equal(hashGame(r.session.game), hashGame(s.game));
  assert.deepEqual(r.session.game.hits, s.game.hits);
  const lode = (g) => g.ents.find((e) => e.t === 'l_lode');
  assert.deepEqual(lode(r.session.game).cov, lode(s.game).cov);
});

test('a self power sent through LocalSession (M7: Shed Thorns, a cast with no point) is applied, logged without a point and rebuilt to the same hash', async () => {
  const setup = { ...skirmish(), map: 'winds', tech: 'deep', players: [{ name: 'A', faction: 'thorn', team: 0 }, { name: 'B', faction: 'forge', team: 1 }] };
  const s = new LocalSession(setup, 0);
  let cast = 0;
  for (let i = 0; i < 200 && !cast; i++) {
    const hb = s.game.ents.find((e) => !e.dead && e.owner === 0 && e.t === 't_hub');
    const tx = Math.floor(hb.x / 256) + 6, ty = Math.floor(hb.y / 256) + 6;
    if (i === 5) {
      s.system({ t: 'spawn', seat: 0, type: 't_rootmaw', n: 1, tx, ty });
      s.system({ t: 'spawn', seat: 1, type: 'f_rifle', n: 2, tx: tx + 2, ty });
    }
    if (i === 10) s.send({ t: 'cast', ab: 'shed', ids: s.game.ents.filter((e) => e.t === 't_rootmaw').map((e) => e.id) });
    s.tick();
    if (s.game.events.some((e) => e.k === 'cast' && e.ab === 'shed' && !e.auto)) cast = s.game.tick;
  }
  assert.ok(cast, 'Shed Thorns went off');
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  const entry = rep.log.find((l) => l[2].t === 'cast');
  assert.ok(entry && entry[1] === 0 && entry[2].ab === 'shed' && entry[2].x === undefined, JSON.stringify(entry));
  const r = await LocalSession.resume(rep, () => {}, { slice: 0 });
  assert.ok(r.ok, `resume failed: ${r.reason}`);
  assert.equal(hashGame(r.session.game), hashGame(s.game));
});

test('resume in slices (the browser path) gives the same game', async () => {
  const s = played(skirmish(), 600);
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  const fr = [];
  const r = await LocalSession.resume(rep, (f) => fr.push(f), { slice: 1 });
  assert.ok(r.ok);
  assert.equal(hashGame(r.session.game), hashGame(s.game));
  assert.equal(fr[fr.length - 1], 1);
  for (let i = 1; i < fr.length; i++) assert.ok(fr[i] >= fr[i - 1]);
});

test('a changed build id or a hash mismatch reports a restart; a malformed entry too', async () => {
  const s = played(tutorialSetup('T'), 300);
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  assert.deepEqual(await LocalSession.resume({ ...rep, build: 'other' }, null, { slice: 0 }), { ok: false, reason: 'build' });
  assert.deepEqual(await LocalSession.resume({ ...rep, hash: (rep.hash + 1) | 0 }, null, { slice: 0 }), { ok: false, reason: 'hash' });
  // a log edited behind our back changes the game: the hash catches it
  const log = rep.log.map((l) => (l[1] === -1 && l[2].t === 'grant' ? [l[0], -1, { ...l[2], ore: 1 }] : l));
  assert.deepEqual(await LocalSession.resume({ ...rep, log }, null, { slice: 0 }), { ok: false, reason: 'hash' });
  for (const bad of [null, {}, { ...rep, log: null }, { ...rep, ticks: -1 }, { ...rep, ticks: 1.5 }]) {
    assert.equal((await LocalSession.resume(bad, null, { slice: 0 })).reason, 'bad');
  }
  assert.equal(LocalSession.resumeProblem(rep), null);
  assert.equal(LocalSession.resumeProblem(rep, 'v2'), 'build');
});

test('system commands queued but not applied yet are saved and resumed (paused save right after a tutorial spawn)', async () => {
  const s = played(tutorialSetup('T'), 120);
  const spawn = { t: 'spawn', seat: 1, type: 't_skitter', n: 2, tx: 30, ty: 30, amove: [10, 10] };
  s.paused = true; // pause menu or hidden tab: the director/tutorial already counts the command as sent
  s.system(spawn);
  s.system({ t: 'grant', seat: 0, ore: 75 });
  const rep = JSON.parse(JSON.stringify(s.snapshot({ tutorial: { step: 14 } })));
  assert.equal(rep.log.filter((l) => l[1] === -1 && l[0] >= 120).length, 0, 'not applied yet, so not in the log');
  assert.deepEqual(rep.sysq, [spawn, { t: 'grant', seat: 0, ore: 75 }]);
  const r = await LocalSession.resume(rep, null, { slice: 0 });
  assert.ok(r.ok, `resume failed: ${r.reason}`);
  assert.deepEqual(r.session.sysq, rep.sysq);
  for (const x of [s, r.session]) {
    x.paused = false;
    for (let i = 0; i < 200; i++) x.tick();
  }
  assert.equal(hashGame(r.session.game), hashGame(s.game));
  assert.deepEqual(r.session.log, s.log, 'the queued commands land in the log at the same tick');
  assert.ok(r.session.log.some((l) => l[0] === 120 && l[1] === -1 && l[2].t === 'spawn'));
  // older entries without sysq still resume; a malformed one does not
  const { sysq, ...old } = rep;
  assert.equal(sysq.length, 2);
  const r2 = await LocalSession.resume(old, null, { slice: 0 });
  assert.ok(r2.ok);
  assert.deepEqual(r2.session.sysq, []);
  for (const bad of [{ ...rep, sysq: 'x' }, { ...rep, sysq: [null] }]) assert.equal(LocalSession.resumeProblem(bad), 'bad');
});

test('a replay of a log with system commands matches the live game', () => {
  const s = played(tutorialSetup('T'), 500);
  const rp = new ReplaySession(s.replay());
  while (rp.game.tick < s.game.tick) rp.update(50);
  assert.equal(rp.game.tick, s.game.tick);
  assert.equal(hashGame(rp.game), hashGame(s.game));
});
