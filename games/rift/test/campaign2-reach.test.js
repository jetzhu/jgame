// Chapter 2 reachability (docs/CHAPTER2.md 2.2, 11.5 campaign2-reach): with forced wins, from every canon start and
// every Chapter 1 end state (the Draw-relevant ones included), the measure, breaking, charter_breaking and charter
// policies reach the endings their rules allow, on every level. No legacy closes an ending by arithmetic alone.
// Legacies meant to lock an ending, with their reasons: none today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playCampaign2 } from '../scripts/campaignsim2.mjs';
import { allLegacies, canonLegacy, CANON_IDS, legacyPips } from '../src/campaign/ch2/legacy.js';

const WANT = { measure: 'measure', breaking: 'breaking', charter_breaking: 'breaking', charter: 'well' };
const LOCKED = []; // [policy, legacy predicate, reason]: none today

test('every canon start reaches every ending on every level', () => {
  for (const canon of CANON_IDS) for (const level of ['easy', 'standard', 'hard']) for (const [p, ending] of Object.entries(WANT)) {
    const r = playCampaign2(p, 1, { canon, level });
    assert.ok(r.finished, `${p} ${canon} ${level} finishes`);
    assert.equal(r.ending, ending, `${p} from ${canon} on ${level}`);
  }
});

test('every Chapter 1 end state reaches every ending (the Draw-relevant legacies included)', () => {
  const all = allLegacies({ minor: true });
  assert.ok(all.some((L) => legacyPips(L) === 4), 'the +4 legacy is covered');
  for (const L of all) for (const [p, ending] of Object.entries(WANT)) {
    if (LOCKED.some(([lp, pred]) => lp === p && pred(L))) continue;
    const r = playCampaign2(p, 2, { legacy: L, level: L.level });
    assert.equal(r.ending, ending, `${p} from ${JSON.stringify(L)}`);
  }
});

test('the Deep Well is always on offer, and the remaining policies finish', () => {
  for (const p of ['conqueror', 'rush', 'drifter']) for (const canon of CANON_IDS) {
    const r = playCampaign2(p, 1, { canon });
    assert.ok(r.finished, `${p} ${canon}`);
    assert.ok(['well', 'breaking', 'measure'].includes(r.ending));
  }
  assert.equal(canonLegacy('watch').source, 'chosen');
});

// the played runs that needed the per-level gate are in BALANCE.md 27 (campaignsim2 policy, played); this forced run with
// losses only guards that the road stays robust to lost battles and pins the gate's numbers
test('C8 (12.3 #39): charter_breaking reaches the Breaking on every level even when it loses every second battle before the finale; the Charter road\'s gate is proof 4 on Easy, 3 on Standard and Hard', async () => {
  const { ENEMY_TAGS } = await import('../src/campaign/ch2/map.js');
  const { breakingNeed } = await import('../src/campaign/ch2/rules.js');
  for (const level of ['easy', 'standard', 'hard']) for (const canon of CANON_IDS) {
    let n = 0;
    const decide = (setup, card, ctx) => {
      const fin = card.kind === 'hold' || card.kind === 'storm';
      const lose = !(ctx && ctx.proving) && !fin && ++n % 2 === 0;
      return {
        won: !lose, ticks: 6000, seen: card.offered.filter((t) => ENEMY_TAGS.includes(t) && (fin || t === card.new)),
        ...(card.you.patience !== null ? { tagged: { patience: { n: 1, alive: 1, pct: card.you.patience } } } : {}),
      };
    };
    const r = playCampaign2('charter_breaking', 1, { canon, level, decide });
    assert.ok(r.finished, `${canon} ${level} finishes`);
    assert.equal(r.ending, 'breaking', `${canon} ${level}: proof ${r.final.proof}`);
    assert.equal(breakingNeed({ board: 'charter', level }, 'charter'), level === 'easy' ? 4 : 3);
  }
});
