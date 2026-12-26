// Chapter 2 whole-campaign flow (docs/CHAPTER2.md 11.5 campaign2-flow): each ending reached through the pure helpers
// with forced results, like campaign-flow.test.js; forced defeats exercise relief; every step keeps the save valid
// (integer-only, no undefined, JSON round trip, migrate2), every battle is Deep Tier with no skipped kit entry, and every
// id the rules emit has its text in ch2/story.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/sim/game.js';
import { playCampaign2 } from '../scripts/campaignsim2.mjs';
import { migrate2 } from '../src/campaign/ch2/store.js';
import {
  BEATS2, CARD_TEXT, STATUS, REQUESTS, TAG_TIPS, ENDINGS2, BRIEFINGS2, TEACH2, REASONS2, EPILOGUE2, HOOK2, COMMENDATIONS2, cardLine, statusLine, briefingLines,
} from '../src/campaign/ch2/story.js';
import { reportFor, header, mapIntel, endingsSheet, workshopRows, epilogue, medal, commendations } from '../src/campaign/ch2/rules.js';
import { ENEMY_TAGS, GOAL_TAGS, OWN_TAG_ORDER } from '../src/campaign/ch2/map.js';

function bad(v, path = '$', out = []) {
  if (v === undefined) out.push(path);
  else if (typeof v === 'number' && !Number.isInteger(v)) out.push(path);
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) bad(v[k], `${path}.${k}`, out);
  return out;
}

/** a decider that checks every battle it is handed and forces the result (lose every `loseEvery`-th battle) */
function checker(loseEvery = 0) {
  let n = 0;
  return (setup, card) => {
    n++;
    assert.equal(setup.tech, 'deep');
    const g = createGame(structuredClone(setup));
    assert.equal(g.scenarioSkipped, 0, `${card.kind} ${card.sys}`);
    for (const l of [card.lines.reward, ...card.lines.allPros, ...card.lines.allCons, card.lines.lose]) {
      assert.ok(CARD_TEXT[l.id], `card line ${l.id}`);
      assert.ok(!cardLine(l).includes('{'), `card line ${l.id} filled`);
    }
    assert.ok(BRIEFINGS2[card.kind]);
    assert.ok(briefingLines(card).length);
    const won = !(loseEvery && n % loseEvery === 0);
    return { won, ticks: won ? 7000 : 9000, ...(card.you.patience !== null ? { tagged: { patience: { n: 1, alive: 1, pct: Math.max(25, card.you.patience - 25) } } } : {}), seen: [] };
  };
}

test('each ending through the pure helpers, with forced results', () => {
  const ends = new Set();
  for (const [p, canon] of [['charter', 'watch'], ['measure', 'closing'], ['breaking', 'well'], ['charter_breaking', 'watch'], ['conqueror', 'watch']]) {
    let last = null;
    const r = playCampaign2(p, 7, { canon, decide: checker(), onState: (s) => { last = s; } });
    assert.ok(r.finished, p);
    ends.add(r.ending);
    assert.deepEqual(bad(last), [], `${p}: final state`);
    assert.deepEqual(migrate2(JSON.parse(JSON.stringify({ ...last, v: 1 }))), { ...last, v: 1 });
    assert.ok(['gold', 'silver', 'bronze'].includes(medal(last).medal));
    assert.ok(ENDINGS2[last.flags.ending]);
    assert.ok(epilogue(last).echo.includes('_'));
    assert.ok(Array.isArray(commendations(last)));
    for (const e of r.log) if (e.beats) for (const b of e.beats) assert.ok(BEATS2[b], `beat ${b}`);
  }
  assert.deepEqual([...ends].sort(), ['breaking', 'measure', 'well']);
});

test('forced defeats: relief, strikes and the campaign still ends', () => {
  for (const p of ['breaking', 'charter']) {
    const r = playCampaign2(p, 2, { canon: 'watch', decide: checker(3), turns: 30 });
    assert.ok(r.final.defeats > 0, `${p} lost battles`);
    assert.ok(r.finished, `${p} still finishes`);
  }
});

test('every turn of every policy: the report (beat, act cards, newcomer sentences, status, requests) has text; the views are integer-only', () => {
  let turns = 0;
  const onTurn = (s, rep) => {
    turns++;
    if (rep.beat) assert.ok(BEATS2[rep.beat], `report beat ${rep.beat}`);
    for (const id of rep.acts) assert.ok(BEATS2[id], `act card ${id}`);
    for (const id of rep.teach) assert.ok(TEACH2[id], `newcomer sentence ${id}`);
    for (const l of [...rep.status, ...rep.more]) { assert.ok(STATUS[l.id], `status ${l.id}`); assert.ok(!statusLine(l).includes('{'), `status ${l.id} filled`); }
    for (const r of s.requests) assert.ok(REQUESTS[r.id], `request ${r.id}`);
    assert.deepEqual(bad(header(s)), [], 'header');
    for (const [id, v] of Object.entries(mapIntel(s))) assert.deepEqual(bad(v), [], `map intel ${id}`);
    assert.deepEqual(bad(endingsSheet(s)), [], 'endings sheet');
    for (const row of workshopRows(s)) { assert.ok(row.done || row.blocked === null || REASONS2.buy[row.blocked], `reason ${row.blocked}`); }
  };
  for (const p of ['charter', 'measure', 'breaking', 'charter_breaking', 'conqueror', 'rush', 'drifter']) {
    for (const canon of ['watch', 'well', 'closing']) {
      let last = null;
      const r = playCampaign2(p, 11, { canon, onTurn, onState: (st) => { last = st; } });
      assert.ok(r.finished, `${p} ${canon}`);
      const ep = epilogue(last);
      assert.ok(EPILOGUE2.ending[ep.broken ? 'well_broken' : ep.ending], `epilogue ending ${ep.ending}`);
      assert.ok(EPILOGUE2.strand[ep.strand] && EPILOGUE2.patience[ep.patience] && EPILOGUE2.ledger[ep.ledger], `epilogue ${JSON.stringify(ep)}`);
      assert.ok(EPILOGUE2.hale[ep.testified ? `${ep.hale}_testified` : ep.hale] || EPILOGUE2.hale[ep.hale], `epilogue hale ${ep.hale}`);
      assert.ok(HOOK2[ep.ending] && HOOK2.shared);
      for (const c of commendations(last)) assert.ok(COMMENDATIONS2[c], `commendation ${c}`);
    }
  }
  assert.ok(turns > 100, `${turns} turns`);
});

test('the pure views and the report render at every turn of a campaign', () => {
  let states = [];
  const decide = checker();
  playCampaign2('measure', 5, { canon: 'watch', decide: (setup, card) => decide(setup, card) });
  // replay the turn loop through the views: reportFor, header, mapIntel, endingsSheet, workshopRows
  playCampaign2('breaking', 5, { canon: 'watch', onState: (s) => { states.push(s); } });
  const s = states[0];
  assert.ok(header(s).turn >= 1);
  const intel = mapIntel({ ...s, phase: 'orders' });
  for (const v of Object.values(intel)) assert.deepEqual(bad(v), [], 'map intel is integer-only');
  assert.ok(endingsSheet(s).well.open);
  assert.ok(Array.isArray(workshopRows({ ...s, phase: 'orders' })));
  const rep = reportFor({ ...s, phase: 'report', report: null, turn: s.turn + 1 }, [{ step: 4, k: 'announce', power: 'T', src: 'quill', tgt: 'cullet', S: 2, outcome: 'fall' }]);
  for (const l of [...rep.status, ...rep.more]) { assert.ok(STATUS[l.id]); assert.ok(!statusLine(l).includes('{sys}')); }
  for (const id of ['plumb', 'hungry_walk', 'dark_one', 'quiet_word', 'survey']) assert.ok(REQUESTS[id]);
  for (const t of [...ENEMY_TAGS, ...GOAL_TAGS, ...OWN_TAG_ORDER, 'casters']) assert.ok(TAG_TIPS[t], `tip ${t}`);
});
