// Campaign persistence (docs/CAMPAIGN.md 4.16, 5.6, 7.6; test listed in 10.2): save round trips for all three keys,
// and bad data (unknown version, corrupt JSON, a refused write) never throws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryStorage, browserStorage, migrate, KEYS, PROFILE_DEFAULTS } from '../src/campaign/store.js';
import { newCampaign, finishTutorial, legalOps, launch, applyResult, enemyPhase, reportFor } from '../src/campaign/rules.js';

/** a campaign a few turns in, with a strike pending and a battle in progress */
function midCampaign() {
  let s = finishTutorial(newCampaign(123456789)).state;
  for (const sys of ['tallow', 'cinder']) {
    s = { ...reportFor(s, []).state, phase: 'orders' };
    s = launch(s, legalOps(s).find((o) => o.sys === sys && o.op === 'assault')).state;
    s = enemyPhase(applyResult(s, { won: true, ticks: 9000 }).state).state;
  }
  s = { ...reportFor(s, []).state, phase: 'orders' };
  return launch(s, { ...legalOps(s).find((o) => o.op === 'relieve'), reserve: true }).state;
}

test('save round trip: the campaign', () => {
  const io = memoryStorage();
  const store = createStore(io);
  assert.equal(store.load(), null, 'nothing saved yet');
  const s = midCampaign();
  assert.equal(store.save(s), true);
  assert.ok(typeof io.dump()[KEYS.campaign] === 'string');
  assert.deepEqual(store.load(), s);
  assert.ok(io.dump()[KEYS.campaign].length < 4000, 'small enough for localStorage on every change');
  const { state, fresh } = store.loadOrNew(5);
  assert.equal(fresh, false);
  assert.deepEqual(state, s);
  // the loaded state keeps playing
  const after = applyResult(state, { won: true, ticks: 8000, keep: true }).state;
  assert.equal(after.sys.wren.owner, 'P');
  store.reset();
  assert.equal(store.load(), null);
});

test('save round trip: the battle in progress', () => {
  const io = memoryStorage();
  const store = createStore(io);
  assert.equal(store.loadBattle(), null);
  const entry = { setup: { seed: -12, map: 'drift', players: [], scenario: { seats: [] } }, seat: 0, log: [[20, 0, { t: 'move' }], [40, -1, { t: 'grant' }]], ticks: 600, hash: 'abc', build: 'dev', step: 3 };
  assert.equal(store.saveBattle(entry), true);
  assert.deepEqual(store.loadBattle(), { v: 1, ...entry });
  store.clearBattle();
  assert.equal(store.loadBattle(), null);
  // a refused write (quota) removes the entry: the battle falls back to a restart (5.6)
  let full = false;
  const q = memoryStorage({}, (k) => full && k === KEYS.battle);
  const qs = createStore(q);
  assert.equal(qs.saveBattle(entry), true);
  full = true;
  assert.equal(qs.saveBattle({ ...entry, ticks: 1200 }), false);
  assert.equal(qs.loadBattle(), null);
  // reset removes the campaign and the battle, not the profile
  qs.saveProfile({ tips: ['idle'] });
  qs.save(newCampaign(1));
  qs.reset();
  assert.equal(qs.load(), null);
  assert.deepEqual(qs.loadProfile().tips, ['idle']);
});

test('save round trip: the profile', () => {
  const store = createStore(memoryStorage());
  assert.deepEqual(store.loadProfile(), PROFILE_DEFAULTS, 'defaults before anything is saved');
  const p = { ...store.loadProfile(), tips: ['supply', 'idle'], tutorialDone: true, comms: 'story', tutorialStep: 4 };
  assert.equal(store.saveProfile(p), true);
  assert.deepEqual(store.loadProfile(), { ...p, v: 1 });
  // a new campaign does not touch the seen tips
  store.save(newCampaign(9));
  store.reset();
  assert.deepEqual(store.loadProfile().tips, ['supply', 'idle']);
});

test('profile migration: the first release\'s Assist preference becomes the Easy level, and the old key goes', () => {
  const old = (p, mem) => createStore(mem || memoryStorage({ [KEYS.profile]: JSON.stringify({ v: 1, tips: [], tutorialDone: true, comms: 'all', ...p }) }));
  const mem = memoryStorage({ [KEYS.profile]: JSON.stringify({ v: 1, tips: [], tutorialDone: true, comms: 'all', assist: true }) });
  const on = old(null, mem);
  const p = on.loadProfile();
  assert.equal(p.level, 'easy');
  assert.equal('assist' in p, false);
  on.saveProfile(p);
  assert.equal('assist' in JSON.parse(mem.dump()[KEYS.profile]), false, 'the next save drops it');
  // Assist off was the first release's default, not a choice: no level, so a new campaign preselects Standard
  assert.equal(old({ assist: false }).loadProfile().level, undefined);
  // a level already picked wins over a stale Assist key
  assert.equal(old({ assist: true, level: 'hard' }).loadProfile().level, 'hard');
});

test('an unknown version or corrupt data starts a new campaign without throwing', () => {
  const s = newCampaign(77);
  const cases = {
    'unknown version': JSON.stringify({ ...s, v: 3 }),
    'no version': JSON.stringify({ ...s, v: undefined }),
    'corrupt JSON': '{"v":1,"seed":',
    'not an object': '[1,2,3]',
    'missing systems': JSON.stringify({ ...s, sys: { anchor: s.sys.anchor } }),
    'bad counters': JSON.stringify({ ...s, reserves: 'many' }),
    empty: '',
  };
  for (const [name, raw] of Object.entries(cases)) {
    const store = createStore(memoryStorage({ [KEYS.campaign]: raw, [KEYS.battle]: raw, [KEYS.profile]: raw }));
    assert.doesNotThrow(() => store.load(), name);
    assert.equal(store.load(), null, name);
    const { state, fresh } = store.loadOrNew(31);
    assert.equal(fresh, true, name);
    assert.deepEqual(state, newCampaign(31), `${name}: a new campaign`);
    assert.equal(store.loadBattle(), null, name);
    const prof = store.loadProfile();
    assert.deepEqual([prof.v, prof.tips, prof.tutorialDone, prof.comms], [1, [], false, 'all'], name);
  }
  // a store that throws on every call (private mode, disabled storage)
  const broken = createStore({ get: () => { throw new Error('denied'); }, set: () => { throw new Error('denied'); }, remove: () => { throw new Error('denied'); } });
  assert.equal(broken.load(), null);
  assert.equal(broken.save(s), false);
  assert.equal(broken.saveBattle({ setup: {}, log: [], ticks: 0 }), false);
  assert.doesNotThrow(() => broken.reset());
  assert.deepEqual(broken.loadProfile(), PROFILE_DEFAULTS);
});

test('migrate fills fields a v1 save from an earlier build lacks', () => {
  const s = newCampaign(5);
  const old = JSON.parse(JSON.stringify(s));
  delete old.report;
  delete old.flags.cutTeach;
  delete old.record.lowest;
  const m = migrate(old);
  assert.deepEqual(m, s);
});

test('migrate: a version 1 save (Assist setting) becomes version 2 (difficulty levels, 4.18)', () => {
  const v1 = (s, assist, assisted) => {
    const o = JSON.parse(JSON.stringify(s));
    delete o.level;
    delete o.record.lowest;
    return { ...o, v: 1, assist, record: { ...o.record, assisted } };
  };
  const fresh = newCampaign(5);
  // Assist on -> Easy; Assist off -> Hard, the campaign the save was being played on
  const a = migrate(v1(fresh, true, false));
  assert.deepEqual([a.v, a.level, a.record.lowest, 'assist' in a, 'assisted' in a.record], [2, 'easy', null, false, false]);
  const h = migrate(v1(fresh, false, false));
  assert.deepEqual([h.level, h.record.lowest], ['hard', null]);
  // a save with battles: the record's lowest level is Hard, or Easy if Assist was ever on (it ruled out Gold, as Easy does)
  const mid = midCampaign();
  const m1 = migrate(v1(mid, false, false));
  assert.deepEqual([m1.level, m1.record.lowest, m1.record.battles], ['hard', 'hard', mid.record.battles]);
  const m2 = migrate(v1(mid, false, true));
  assert.deepEqual([m2.level, m2.record.lowest], ['hard', 'easy']);
  // everything else is kept, and the migrated save loads, plays and saves as version 2
  assert.deepEqual({ ...m1, level: mid.level, record: { ...m1.record, lowest: mid.record.lowest } }, mid);
  const io = memoryStorage({ [KEYS.campaign]: JSON.stringify(v1(mid, true, true)) });
  const store = createStore(io);
  const loaded = store.load();
  assert.equal(loaded.level, 'easy');
  store.save(loaded);
  assert.equal(JSON.parse(io.dump()[KEYS.campaign]).v, 2);
  assert.deepEqual(store.load(), loaded);
  // an unknown level in a version 2 save falls back to the default
  assert.equal(migrate({ ...fresh, level: 'nightmare' }).level, fresh.level);
});

test('browserStorage adapts a localStorage-like object', () => {
  const m = new Map();
  const ls = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const store = createStore(browserStorage(ls));
  const s = newCampaign(8);
  store.save(s);
  assert.deepEqual(store.load(), s);
  assert.ok(m.has('rift.campaign.v1'));
});
