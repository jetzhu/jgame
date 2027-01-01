// The numbers on a child's Challenges card: solved, first try, still trying, answer shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateOf, countsOf } from '../src/client/challenge-counts.js';

test('a challenge is solved, still being tried, or its answer was shown; solved wins', () => {
  assert.equal(stateOf(undefined), null);
  assert.equal(stateOf({ tries: 0 }), null);
  assert.equal(stateOf({ tries: 2, solved: false, revealed: false }), 'trying');
  assert.equal(stateOf({ tries: 1, solved: false, revealed: true }), 'shown');
  assert.equal(stateOf({ tries: 3, solved: true, revealed: true }), 'solved', 'solved after looking');
  const c = {
    a: { tries: 1, solved: true, first: true },
    b: { tries: 3, solved: true, first: false },
    d: { tries: 2, solved: false },
    e: { tries: 1, solved: false, revealed: true },
    other: { tries: 1, solved: true, first: true },
  };
  assert.deepEqual(countsOf(['a', 'b', 'd', 'e', 'f'], c), { total: 5, solved: 2, first: 1, trying: 1, shown: 1 });
});
