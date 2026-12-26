// Chapter 2's save rules (docs/CHAPTER2.md 11.4, 11.5 campaign2-store): both chapters in progress at once; resetting one
// keeps the other; each chapter's battle key is its own; Chapter 1 saves never load as Chapter 2 (and back); the
// Chapter 2 record writes once; unknown profile fields are kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryStorage, KEYS, touchChapter } from '../src/campaign/store.js';
import { createStore2, KEYS2, migrate2, CHAPTER2, recordLegacy2, chapterOneRecord } from '../src/campaign/ch2/store.js';
import { newCampaign, finishTutorial } from '../src/campaign/rules.js';
import { newCampaign2, finishProving, applyFree } from '../src/campaign/ch2/rules.js';
import { canonLegacy } from '../src/campaign/ch2/legacy.js';
import { playCampaign2 } from '../scripts/campaignsim2.mjs';

const c2 = () => finishProving(newCampaign2(77, { legacy: canonLegacy('watch') })).state;

test('both chapters in progress at once; resetting one keeps the other', () => {
  const io = memoryStorage();
  const one = createStore(io), two = createStore2(io);
  const s1 = finishTutorial(newCampaign(11)).state, s2 = c2();
  assert.ok(one.save(s1) && two.save(s2));
  one.saveBattle({ setup: { a: 1 }, log: [], ticks: 0 });
  two.saveBattle({ setup: { b: 2 }, log: [], ticks: 5 });
  assert.deepEqual(Object.keys(KEYS2).map((k) => KEYS2[k] !== KEYS[k]), [true, true]);
  assert.equal(two.load().turn, s2.turn);
  assert.equal(one.load().seed, s1.seed);
  assert.equal(two.loadBattle().ticks, 5, 'the battle key is per chapter');
  assert.equal(one.loadBattle().ticks, 0);
  two.reset();
  assert.equal(two.load(), null);
  assert.equal(two.loadBattle(), null);
  assert.ok(one.load(), 'Chapter 1 kept');
  assert.ok(one.loadBattle());
  assert.equal(createStore2(io).loadOrNew(3).fresh, true);
});

test('a Chapter 2 save round-trips; Chapter 1 saves are not Chapter 2 saves', () => {
  const s = applyFree({ ...c2(), turn: 3, phase: 'orders' }, { a: 'level', level: 'hard' }).state;
  const io = memoryStorage();
  const two = createStore2(io);
  two.save(s);
  assert.deepEqual(two.load(), { ...s, v: 1 });
  assert.equal(migrate2({ ...finishTutorial(newCampaign(1)).state, v: 2 }), null);
  assert.equal(migrate2({ ...s, v: 1, chapter: 1 }), null);
  assert.equal(migrate2({ ...s, v: 2 }), null);
  const { gall, ...missing } = s.sys;
  assert.equal(migrate2({ ...s, v: 1, sys: missing }), null);
  assert.equal(migrate2({ ...s, v: 1, turn: 1.5 }), null);
  assert.equal(migrate2({ ...s, v: 1, legacy: { ...s.legacy, chime: true } }), null, 'an invalid legacy');
  const { requests, ...old } = s;
  assert.deepEqual(migrate2({ ...old, v: 1 }).requests, [], 'a missing optional field is filled');
  io.set(KEYS2.campaign, '{bad json');
  assert.equal(two.load(), null);
  assert.equal(CHAPTER2.id, 2);
  // a Chapter 2 save under Chapter 1's key does not load as Chapter 1
  io.set(KEYS.campaign, JSON.stringify({ ...s, v: 2 }));
  assert.equal(createStore(io).load(), null);
});

test('Chapter 2\'s record writes once; the profile keeps both records, unknown fields and the chapter played last', () => {
  const io = memoryStorage();
  const two = createStore2(io);
  two.saveProfile({ ...two.loadProfile(), legacy: { c1: canonLegacy('watch'), c2: null }, extra: 'kept' });
  assert.equal(chapterOneRecord(two).ending, 'watch');
  assert.equal(recordLegacy2(two, c2()), false, 'not before the end');
  const done = playCampaign2('breaking', 4, { canon: 'watch' });
  assert.ok(done.finished);
  // replay the same campaign to its final state through the forced decider
  const end = finalState('breaking', 4);
  assert.equal(recordLegacy2(two, end), true);
  assert.equal(recordLegacy2(two, end), false);
  const p = two.loadProfile();
  assert.equal(p.legacy.c2.ending, 'breaking');
  assert.equal(p.legacy.c1.ending, 'watch');
  assert.equal(p.extra, 'kept');
  assert.equal(touchChapter(two, 2), true);
  assert.equal(createStore(io).loadProfile().lastChapter, 2, 'Continue picks Chapter 2');
});

/** a finished campaign's final state (the forced route) */
function finalState(policy, seed) {
  let last = null;
  playCampaign2(policy, seed, { canon: 'watch', onState: (s) => { last = s; } });
  return last;
}

// ---------------------------------------------------------------- Continue across chapters (C4)
import { peekCampaign, continueChapter, CHAPTER_KEYS } from '../src/campaign/store.js';

test('Continue across chapters (C4, 3.1): the chapter played last with a save, else the other; Chapter 2 only once open', () => {
  const both = { 1: true, 2: true };
  assert.equal(continueChapter({ lastChapter: 2, has: both, open: { 2: true } }).chapter, 2);
  assert.equal(continueChapter({ lastChapter: 1, has: both, open: { 2: true } }).chapter, 1);
  assert.equal(continueChapter({ lastChapter: 2, has: both, open: { 2: false } }).chapter, 1, 'before the release Continue never picks Chapter 2');
  assert.equal(continueChapter({ lastChapter: 2, has: { 1: true, 2: false }, open: { 2: true } }).chapter, 1);
  assert.equal(continueChapter({ lastChapter: 1, has: { 1: false, 2: true }, open: { 2: true } }).chapter, 2);
  assert.equal(continueChapter({ lastChapter: null, has: {}, open: { 2: true } }), null);
  assert.deepEqual(continueChapter({ lastChapter: 2, has: both, open: { 2: true } }).keys, KEYS2, 'and its own battle key');
  assert.deepEqual(continueChapter({ lastChapter: 1, has: both, open: { 2: true } }).keys, CHAPTER_KEYS[1]);
});

test('peekCampaign reads each chapter\'s progress without loading its rules, and never mixes the chapters', () => {
  const io = memoryStorage();
  assert.equal(peekCampaign(io, 1), null);
  const s1 = createStore(io), s2 = createStore2(io);
  s1.save(finishTutorial(newCampaign(5)).state);
  const c2 = finishProving(newCampaign2(9, { legacy: canonLegacy('watch') }), { won: true }).state;
  s2.save(c2);
  assert.deepEqual(peekCampaign(io, 1), { chapter: 1, turn: 1, phase: 'report', act: 1, ending: null });
  assert.deepEqual(peekCampaign(io, 2), { chapter: 2, turn: 1, phase: 'report', act: 1, ending: null });
  io.set(KEYS2.campaign, io.get(KEYS.campaign)); // a Chapter 1 save under Chapter 2's key
  assert.equal(peekCampaign(io, 2), null);
  io.set(KEYS2.campaign, '{not json');
  assert.equal(peekCampaign(io, 2), null, 'never throws');
  // touchChapter marks the chapter played last, and Continue follows it
  touchChapter(s1, 2);
  assert.equal(s1.loadProfile().lastChapter, 2);
});

test('a Chapter 2 save the title screen peeks but Chapter 2 cannot load does not take Continue over (C4 review)', () => {
  const io = memoryStorage();
  const one = createStore(io);
  one.save(finishTutorial(newCampaign(11)).state);
  touchChapter(one, 2);
  // looks usable to peekCampaign (v, chapter, turn, phase) but migrate2 rejects it (an empty system map)
  io.set(KEYS2.campaign, JSON.stringify({ v: 1, chapter: 2, turn: 5, seed: 3, phase: 'orders', flags: { act: 2 }, sys: {} }));
  const pick = () => continueChapter({ lastChapter: one.loadProfile().lastChapter, has: { 1: !!one.load(), 2: !!peekCampaign(io, 2) }, open: { 2: true } });
  assert.ok(peekCampaign(io, 2));
  assert.equal(pick().chapter, 2);
  assert.equal(createStore2(io).load(), null, 'Chapter 2 rejects it when opened');
  // what main.js continueChapter2 and Campaign2.open() do then: lastChapter back to 1, so Continue resumes Chapter 1
  touchChapter(one, 1);
  assert.equal(pick().chapter, 1);
  assert.ok(one.load(), 'Chapter 1 untouched');
});
