// Starting points over HTTP: the parent sets the Khan unit, the kid's warm-up answers are attempts and its findings
// a seed, and the parent sees both (plus daily activity).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, makeClient, adminCli } from './helpers.js';

let srv, parent, kid, learnerId;

before(async () => {
  srv = await startServer();
  parent = makeClient(srv.base);
  kid = makeClient(srv.base);
  const token = adminCli(srv.data, 'setup').match(/#\/invite\/([\w-]+)/)[1];
  await parent.post(`/api/invite/${token}`, { family_name: 'F', username: 'admin1', password: 'correct horse' });
  learnerId = (await parent.post('/api/learners', { name: 'Kid', avatar: '🐼', pin: '2468' })).learner.id;
  await kid.post('/api/login', { username: 'admin1', password: 'correct horse' });
  await kid.post('/api/device');
  await kid.post('/api/logout');
  await kid.post('/api/login/pin', { learner_id: learnerId, pin: '2468' });
});
after(() => srv.stop());

test('a Khan unit presumes earlier units Familiar, but a skill the kid already struggled with stays as it is', async () => {
  await kid.post('/api/attempts', { challenge_id: 'io-input-02', outcome: 'wrong', tags: ['io.input_is_str'] });
  const r = await parent.put(`/api/learners/${learnerId}`, { khan_unit: 4 });
  assert.equal(r.learner?.khan_unit ?? (await parent.get(`/api/learners/${learnerId}`)).learner.khan_unit, 4);
  const view = await parent.get(`/api/learners/${learnerId}`);
  assert.equal(view.progress.states['var.assign'].level, 'familiar');
  assert.equal(view.progress.states['var.assign'].seeded, 'khan');
  assert.equal(view.progress.states['io.input'].level, 'attempted');
  assert.ok(view.activity.levels.some((e) => e.kp_id === 'var.assign' && e.reason.rule === 'khan'));
  assert.equal(view.progress.states['func.params']?.seeded, undefined, 'Khan unit 4 is functions: not presumed');

  // clearing it removes the presumption
  await parent.put(`/api/learners/${learnerId}`, { khan_unit: null });
  const cleared = await parent.get(`/api/learners/${learnerId}`);
  assert.equal(cleared.learner.khan_unit, null);
  assert.equal(cleared.progress.states['var.assign'], undefined);
  assert.equal((await parent.put(`/api/learners/${learnerId}`, { khan_unit: 9 })).status, 400);
});

test('the warm-up: answers are attempts marked as warm-up, findings are a seed, and only real skills are accepted', async () => {
  await kid.post('/api/attempts', { challenge_id: 'types-quotes-01', outcome: 'solved', source: 'placement' });
  const r = await kid.post('/api/placement', { kps: { 'var.assign': 0.75, 'types.quotes': 0.75, 'no.such.kp': 0.9, 'var.naming': 5 } });
  assert.ok(r.progress.placement_at > 0);
  assert.equal(r.progress.states['var.assign'].level, 'familiar');
  assert.equal(r.progress.states['var.naming'], undefined, 'out-of-range values are dropped');
  const view = await parent.get(`/api/learners/${learnerId}`);
  assert.ok(view.learner.placement_at > 0);
  assert.equal(view.activity.attempts.find((a) => a.challenge_id === 'types-quotes-01').source, 'placement');
  const today = view.activity.daily.at(-1);
  assert.equal(today.n, 2);
  assert.equal(today.solved, 1);
  assert.equal((await parent.post('/api/placement', { kps: {} })).status, 403, 'only a kid saves a warm-up');
});
