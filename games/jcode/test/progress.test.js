// Guest progress in the browser: logged attempts replayed through the engine, level events, import payload.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { _useStorage, setContent, record, getProgress, localAttempts, clearLocal, levelOf } from '../src/client/progress.js';
import { loadContent } from '../src/content/load.js';
import { compile } from '../src/content/validate.js';

const content = compile(loadContent());
const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
let store;
beforeEach(() => {
  store = memory();
  _useStorage(store);
  setContent(content);
});

test('guest attempts are kept in the browser and replayed into levels', async () => {
  await record('types-quotes-01', 'wrong', { tags: ['types.quoted_number'] });
  await record('types-quotes-01', 'solved');
  await record('types-quotes-02', 'solved');
  const { events } = await record('types-quotes-04', 'solved');
  const p = getProgress();
  assert.equal(p.mode, 'guest');
  assert.deepEqual(p.c['types-quotes-01'], { tries: 2, solved: true, first: false, hints: 0, revealed: false });
  assert.equal(p.c['types-quotes-04'].first, true);
  assert.equal(levelOf(p, 'types.quotes'), 'familiar');
  assert.ok(events.some((e) => e.kp === 'types.quotes' && e.to === 'familiar'), 'the level change is reported');
  assert.equal(p.history.length, 4);
  assert.equal(JSON.parse(store.m.get('jcode.progress.v1')).log.length, 4, 'saved in storage');
});

test('M2 progress (older format) still loads, and the import payload is engine-shaped', async () => {
  store = memory({ 'jcode.progress.v1': JSON.stringify({ c: { x: {} }, tags: {}, log: [{ id: 'var-assign-01', o: 'solved', tags: [], h: 0, at: 1765000000000 }] }) });
  _useStorage(store);
  assert.equal(getProgress().c['var-assign-01'].solved, true);
  assert.deepEqual(localAttempts(), [{ challenge_id: 'var-assign-01', outcome: 'solved', tags: [], hints: 0, at: 1765000000000 }]);
  clearLocal();
  assert.deepEqual(localAttempts(), []);
  assert.equal(store.m.has('jcode.progress.v1'), false);
});
