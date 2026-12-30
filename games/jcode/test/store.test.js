// The SQLite store directly: progress is derived from attempts and replayed when the engine or content changes;
// daily backups.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../src/server/store.js';
import { loadContent } from '../src/content/load.js';
import { compile } from '../src/content/validate.js';
import { replay } from '../src/engine/mastery.js';
import { tempDir } from './support/cleanup.mjs';

const content = compile(loadContent());
const tmp = () => tempDir('store');

test('stored progress equals a replay of the attempts, and is rebuilt when the engine/content key changes', () => {
  const dir = tmp();
  let t = Date.UTC(2026, 11, 1);
  const now = () => (t += 60000);
  let s = new Store(dir, content, { now, contentHash: 'a' });
  const fid = s.createFamily('F');
  const kid = s.createUser({ family_id: fid, role: 'learner', display_name: 'K' });
  const plan = [['types-quotes-01', 'wrong', ['types.quoted_number']], ['types-quotes-01', 'solved'], ['types-quotes-02', 'solved'], ['types-quotes-04', 'solved']];
  for (const [id, outcome, tags = []] of plan) s.recordAttempt(kid, { challenge_id: id, outcome, tags, hints: 0 });
  const live = s.kpStates(kid);
  const attempts = s.history(kid, 100);
  assert.deepEqual(live['types.quotes'], replay(attempts, content).states['types.quotes']);

  // simulate stale derived data, then reopen with a new content hash: it is replayed from attempts
  s.q('UPDATE kp_state SET state = ? WHERE learner_id = ?').run(JSON.stringify({ level: 'mastered', p: 0.99 }), kid);
  s.close();
  s = new Store(dir, content, { now, contentHash: 'a' });
  assert.equal(s.kpStates(kid)['types.quotes'].level, 'mastered', 'same key: nothing replayed');
  s.close();
  s = new Store(dir, content, { now, contentHash: 'b' });
  assert.deepEqual(s.kpStates(kid)['types.quotes'], live['types.quotes'], 'new key: replayed');
  assert.ok(s.activity(kid).levels.length > 0, 'level events rebuilt');
  s.close();
  fs.rmSync(dir, { recursive: true });
});

test('backups: one snapshot per day, the newest 14 kept', () => {
  const dir = tmp();
  let day = 0;
  const s = new Store(dir, content, { now: () => Date.UTC(2026, 0, 1) + day * 86400000 });
  assert.ok(s.backup());
  assert.equal(s.backup(), null, 'not twice a day');
  for (day = 1; day < 20; day++) s.backup();
  const files = fs.readdirSync(path.join(dir, 'backups'));
  assert.equal(files.length, 14);
  assert.ok(files.includes('jcode-2026-01-20.db') && !files.includes('jcode-2026-01-01.db'));
  s.close();
  fs.rmSync(dir, { recursive: true });
});

test('saved programs belong to one kid, newest first, and go when the kid is deleted', () => {
  const dir = tmp();
  let t = Date.UTC(2026, 11, 1);
  const s = new Store(dir, content, { now: () => (t += 1000) });
  const fid = s.createFamily('F');
  const a = s.createUser({ family_id: fid, role: 'learner', display_name: 'A' });
  const b = s.createUser({ family_id: fid, role: 'learner', display_name: 'B' });
  const p1 = s.addProgram(a, { name: 'Dice', code: 'import random\n', example: 'dice' });
  const p2 = s.addProgram(a, { name: 'Mine', code: 'print(1)\n' });
  assert.equal(p1.example, 'dice');
  assert.deepEqual(s.programs(a).map((p) => p.name), ['Mine', 'Dice']);
  assert.equal(s.updateProgram(a, p1.id, { code: 'print(6)\n' }).name, 'Dice', 'a code change keeps the name');
  assert.deepEqual(s.programs(a).map((p) => p.name), ['Dice', 'Mine'], 'the last changed comes first');
  assert.equal(s.updateProgram(b, p1.id, { code: 'x' }), null, "another kid can't change it");
  assert.equal(s.deleteProgram(b, p2.id), false, "or delete it");
  assert.equal(s.program(b, p1.id), null);
  assert.equal(s.programCount(a), 2);
  assert.equal(s.deleteProgram(a, p2.id), true);
  s.q('DELETE FROM users WHERE id = ?').run(a);
  assert.equal(s.q('SELECT COUNT(*) AS n FROM programs').get().n, 0);
  s.close();
  fs.rmSync(dir, { recursive: true });
});

test('reset links: only an open emailed link (1 hour) holds back the next email; stand-ins never open anything', () => {
  const dir = tmp();
  try {
    let t = Date.UTC(2026, 11, 1);
    const s = new Store(dir, content, { now: () => t, contentHash: 'a' });
    const fid = s.createFamily('F');
    const uid = s.createUser({ family_id: fid, role: 'parent', username: 'p1', display_name: 'P', pw_hash: 'x' });
    const HOUR = 3600000;
    s.addInvite('cli-link', 'reset', { userId: uid, ttlMs: 24 * HOUR }); // scripts/admin.mjs reset: no created_by
    s.addInvite('page-link', 'reset', { userId: uid, createdBy: uid, ttlMs: 24 * HOUR });
    assert.equal(s.openEmailResets(uid, HOUR), 0, "the admin's links don't count");
    s.addEmailReset('mail-link', uid, HOUR);
    assert.equal(s.openEmailResets(uid, HOUR), 1);
    s.addEmailReset('stand-in', null, 0);
    assert.equal(s.invite('stand-in'), null, 'a stand-in is never a usable link');
    t += HOUR + 1;
    assert.equal(s.openEmailResets(uid, HOUR), 0, 'after an hour the emailed link has run out');
    s.addEmailReset('stand-in-2', null, 0);
    assert.equal(Number(s.q("SELECT COUNT(*) AS n FROM invites WHERE user_id IS NULL").get().n), 1, 'older stand-ins are cleared');
    s.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

