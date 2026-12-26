// Chapter 2's legacy (docs/CHAPTER2.md 2.2, 3.2, 11.5 campaign2-legacy): every Chapter 1 end state and the three canon
// starts give a valid start with no undefined fields, and the first report renders; every knob has an effect; invalid
// combinations are rejected; legacy pips never exceed +4; each start has a consequence line; the backfill writes once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KNOBS, LEGACY_PIPS, invalidLegacy, legacyOf, CANON_IDS, canonLegacy, allLegacies, consequenceLine, legacyPips, chapterSeed, startState,
} from '../src/campaign/ch2/legacy.js';
import { newCampaign2, finishProving, reportFor, provingBattle } from '../src/campaign/ch2/rules.js';
import { BEATS2, CONSEQUENCE, STATUS, statusLine, speakersFor } from '../src/campaign/ch2/story.js';
import { SYSTEM_IDS } from '../src/campaign/ch2/map.js';
import { createStore, memoryStorage, recordLegacy } from '../src/campaign/store.js';
import { newCampaign, finishTutorial, legacyOf as legacyOfC1 } from '../src/campaign/rules.js';

/** paths of undefined values or non-integer numbers in a plain object */
function badPaths(v, path = '$', out = []) {
  if (v === undefined) out.push(path);
  else if (typeof v === 'number' && !Number.isInteger(v)) out.push(path);
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) badPaths(v[k], `${path}.${k}`, out);
  return out;
}

const starts = () => [...allLegacies({ minor: true }), ...CANON_IDS.map((id) => canonLegacy(id))];

test('every end state and canon start gives a valid start, and its first report renders', () => {
  const all = starts();
  assert.equal(allLegacies().length, 57, 'the end states of 2.2 (about 30) times the three Wren Hold values, less the invalid ones');
  for (const L of all) {
    const s = newCampaign2(5, { legacy: L });
    assert.deepEqual(badPaths(s), [], JSON.stringify(L));
    assert.equal(s.chapter, 2);
    assert.equal(s.phase, 'proving');
    assert.deepEqual(Object.keys(s.sys), SYSTEM_IDS);
    assert.ok(provingBattle(s).setup.tech === 'deep');
    const r = reportFor(finishProving(s).state, []);
    assert.ok(r.beat === null || BEATS2[r.beat], `beat ${r.beat} has text`);
    for (const line of [...r.status, ...r.more]) { assert.ok(STATUS[line.id], line.id); assert.equal(typeof statusLine(line), 'string'); }
    assert.ok(legacyPips(L) <= LEGACY_PIPS.cap);
    assert.ok(s.draw.level * 8 + s.draw.pips <= LEGACY_PIPS.cap, 'legacy pips never exceed +4');
    const c = consequenceLine(L);
    assert.ok(c.length >= 1, 'a consequence line');
    for (const x of c) assert.ok(CONSEQUENCE[x.id], x.id);
  }
});

test('invalid combinations are rejected', () => {
  const base = canonLegacy('watch');
  assert.equal(invalidLegacy(base), null);
  assert.equal(invalidLegacy({ ...base, relay: 'restored' }), 'watch_relay');
  assert.equal(invalidLegacy({ ...canonLegacy('closing'), stance: 'neutral' }), 'closing_pact');
  assert.equal(invalidLegacy({ ...base, chime: true }), 'chime_war');
  assert.equal(invalidLegacy({ ...base, favour: 'x' }), 'shape');
  assert.equal(legacyOf({ ...base, chime: true }), null);
  assert.throws(() => startState({ ...base, chime: true }, 1, 'standard'));
  for (const L of allLegacies({ minor: true })) assert.equal(invalidLegacy(L), null);
});

test('every knob of 2.2 has an effect on the start', () => {
  const base = { ...canonLegacy('watch'), stance: 'war' };
  const view = (L) => JSON.stringify(startState(L, 9, 'standard'));
  const variants = {
    ending: [{ ending: 'well', relay: 'shut' }, { ending: 'closing', stance: 'pact' }],
    stance: [{ stance: 'neutral' }, { stance: 'pact' }],
    chime: [{ chime: true }],
    relay: [{ ending: 'well', relay: 'restored' }, { ending: 'well', relay: 'never' }],
    wren: [{ wren: 'besieged' }, { wren: 'fallen' }],
    favour: [{ favour: 3 }],
    reserves: [{ reserves: 0 }, { reserves: 2 }],
    tech: [{ tech: { w: 1, a: 0 } }, { tech: { w: 0, a: 1 } }],
    medal: [{ medal: 'gold' }],
  };
  for (const k of Object.keys(KNOBS)) {
    assert.ok(variants[k], `variant for knob ${k}`);
    const ref = k === 'relay' ? { ...base, ending: 'well', relay: 'shut' } : base;
    let differs = false;
    for (const v of variants[k]) if (view({ ...ref, ...v }) !== view(ref)) differs = true;
    assert.ok(differs, `knob ${k} changes the start`);
  }
  // favour 0 and 1 both start at 1 (clamp), the Well adds 1
  assert.equal(startState({ ...base, favour: 0 }, 1, 'standard').favour, 1);
  assert.equal(startState({ ...canonLegacy('well'), favour: 3 }, 1, 'standard').favour, 3);
  assert.equal(startState({ ...canonLegacy('well'), favour: 1 }, 1, 'standard').favour, 2);
});

test('canon starts and pips', () => {
  assert.deepEqual(CANON_IDS, ['watch', 'well', 'closing']);
  const well = startState(canonLegacy('well'), 1, 'standard');
  assert.equal(well.draw.level * 8 + well.draw.pips, 4, 'the Well with Relay Six restored is capped at +4');
  assert.equal(well.flags.beacon, 'lost', 'Wren fell: The Beacon');
  assert.equal(well.voices.orune.trust, -1);
  assert.equal(well.voices.orune.hostile, true);
  const closing = startState(canonLegacy('closing'), 1, 'standard');
  assert.equal(closing.voices.burl.bonus, 1);
  assert.equal(closing.proof, 1);
  assert.notEqual(chapterSeed(1), chapterSeed(2));
  assert.equal(chapterSeed(1), chapterSeed(1));
  assert.equal(speakersFor(canonLegacy('well')).hale.full, 'Deputy Commissioner Hale Corvane');
});

test('a played Chapter 1 record is read through Chapter 1\'s legacyOf, and the backfill writes once', () => {
  const c1 = { ...finishTutorial(newCampaign(42)).state, phase: 'done', flags: { ...finishTutorial(newCampaign(42)).state.flags, ending: 'watch' }, relay: 'shut' };
  const L = legacyOf(c1);
  assert.deepEqual(L, legacyOfC1(c1));
  assert.equal(L.source, 'played');
  assert.equal(invalidLegacy(L), null);
  const store = createStore(memoryStorage());
  assert.equal(recordLegacy(store, c1), true);
  assert.equal(recordLegacy(store, c1), false, 'the backfill writes once');
  const s = newCampaign2(chapterSeed(L.seed), { legacy: store.loadProfile().legacy.c1 });
  assert.equal(s.legacy.source, 'played');
});
