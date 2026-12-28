// Campaign text as data (docs/CAMPAIGN.md 2, 6, 6.17, 7.6; tests listed in 10.2): every script entry names a known
// speaker, trigger kind and type id; radio lines fit 110 characters and briefings 50 words; every system has a
// briefing and both debriefs; every beat has text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES } from '../src/sim/data.js';
import { SYSTEM_IDS, SYSTEMS } from '../src/campaign/map.js';
import { firstWarning } from '../src/campaign/setup.js';
import {
  SPEAKERS, BANKS, BRIEFINGS, BRIEFING_SITUATION, SCRIPTS, STANDARD_SCRIPT, DEBRIEFS, DEFENCE, BEATS, ACT_CARDS,
  OPENING, REPORT, RESULTS, ENDINGS, EPILOGUE, RELAY, DECISION, TIPS, TERMS, TUTORIAL, PACT, UI, FIRST_LINES,
  fill, reportLine, briefingFor, debriefFor, scriptFor, epiloguePanels, beatLines, relayChoice,
} from '../src/campaign/story.js';
import { newCampaign, finishTutorial, applyFree, RULES } from '../src/campaign/rules.js';

const KINDS = ['start', 'time', 'sighted', 'baseHit', 'built', 'trained', 'hubDown', 'structuresLeft', 'hubHp', 'defeat'];
const TAGS = ['air', 'tower', 'hub'];
const PRI = ['story', 'event', 'tip'];
const RADIO_MAX = 110;
const BRIEF_WORDS = 50;
// the battles: every system that can be fought (Anchor only as the tutorial), plus the tutorial
const BATTLES = [...SYSTEM_IDS.filter((id) => id !== 'anchor'), 'kettle'];
// beats of 2.5
const BEAT_IDS = ['premise', 'kettle', 'drinking', 'wren_call', 'strike1', 'contact', 'bloom1', 'offer', 'act2',
  'wren_saved', 'wren_fallen', 'pact', 'war', 'relay', 'act3', 'throat'];
const CONDS = ['thorn', 'lumen', 'militia', 'host', 'home', 'brood', 'relayShut', 'relayRestored', 'noRootfall',
  'keepLost', 'wrenFallen', 'rootfallHeld', 'wrenCalled', 'accordMet', 'relayKnown', 'relayDark', 'relayFiring'];

const words = (s) => s.split(/\s+/).filter(Boolean).length;
const isLine = (l) => Array.isArray(l) && l.length === 2 && typeof l[0] === 'string' && typeof l[1] === 'string';

function checkLine(l, where) {
  assert.ok(isLine(l), `${where}: a line is [speaker, text]`);
  assert.ok(SPEAKERS[l[0]], `${where}: unknown speaker ${l[0]}`);
  assert.ok(l[1].trim().length > 0, `${where}: empty text`);
  assert.ok(!/undefined|NaN|\s{2}/.test(l[1]), `${where}: broken text "${l[1]}"`);
  if (l[0] === 'marrow') {
    assert.ok(!l[1].includes('*'), `${where}: Old Marrow is italic by speaker, no asterisks`);
    assert.equal(l[1], l[1].toLowerCase(), `${where}: Old Marrow speaks in lower case`);
  }
}

function allScripts() {
  const out = [];
  for (const [k, list] of Object.entries(SCRIPTS)) list.forEach((e, i) => out.push([`SCRIPTS.${k}[${i}]`, e]));
  STANDARD_SCRIPT.forEach((e, i) => out.push([`STANDARD_SCRIPT[${i}]`, e]));
  DEFENCE.script.forEach((e, i) => out.push([`DEFENCE.script[${i}]`, e]));
  return out;
}

// every combination of the boolean context flags that matter for scripts, as faction pairs
function* contexts() {
  for (const faction of ['thorn', 'lumen']) {
    for (const ally of [null, 'militia', 'host']) {
      for (const home of [false, true]) yield { faction, militia: ally === 'militia', host: ally === 'host', home };
    }
  }
}

// ---------------------------------------------------------------- speakers

test('speakers: the cast of 2.4, each with a name, role, faction, css colour and initials', () => {
  for (const id of ['varga', 'penn', 'hale', 'strand', 'marrow', 'ilun']) assert.ok(SPEAKERS[id], id);
  for (const [id, s] of Object.entries(SPEAKERS)) {
    for (const k of ['name', 'role', 'faction', 'initials']) assert.equal(typeof s[k], 'string', `${id}.${k}`);
    assert.match(s.color, /^#[0-9a-f]{6}$/i, `${id}.color`);
    assert.ok(['forge', 'thorn', 'lumen'].includes(s.faction), `${id}.faction`);
  }
});

// ---------------------------------------------------------------- scripts (5.5)

test('every script entry names a known speaker, trigger kind and type id', () => {
  for (const [where, e] of allScripts()) {
    assert.equal(typeof e.id, 'string', `${where}: id`);
    assert.ok(e.when && KINDS.includes(e.when.k), `${where}: trigger kind ${e.when && e.when.k}`);
    assert.ok(PRI.includes(e.pri), `${where}: pri ${e.pri}`);
    assert.ok(!!e.say !== !!e.bank, `${where}: exactly one of say and bank`);
    if (e.say) checkLine(e.say, where);
    if (e.bank) {
      assert.ok(BANKS[e.bank] && BANKS[e.bank].length > 0, `${where}: unknown bank ${e.bank}`);
    }
    const w = e.when;
    if (w.type !== undefined) assert.ok(TYPES[w.type] && TYPES[w.type].faction, `${where}: unknown type id ${w.type}`);
    if (w.tag !== undefined) assert.ok(TAGS.includes(w.tag), `${where}: tag ${w.tag}`);
    if (w.k === 'built' || w.k === 'trained') {
      assert.ok(TYPES[w.type], `${where}: ${w.k} needs a type`);
      assert.equal(TYPES[w.type].faction, 'forge', `${where}: ${w.k} counts the commander's (Forge) types`);
      assert.equal(TYPES[w.type].kind, w.k === 'built' ? 'building' : 'unit', `${where}: ${w.k} type kind`);
    }
    for (const k of ['sec', 'n', 'pct', 'seat']) {
      if (w[k] !== undefined) assert.ok(Number.isInteger(w[k]) && w[k] >= 0, `${where}: ${k} is a whole number`);
    }
    if (w.k === 'time') assert.ok(Number.isInteger(w.sec), `${where}: time needs sec`);
    if (w.k === 'structuresLeft') assert.ok(Number.isInteger(w.n) && w.n > 0, `${where}: structuresLeft needs n`);
    if (w.k === 'hubHp') assert.ok(w.pct > 0 && w.pct < 100, `${where}: hubHp needs pct`);
    if (w.seat !== undefined) assert.ok(w.seat <= 2, `${where}: seat 0 commander, 1 enemy, 2 ally`);
    if (e.if !== undefined) assert.ok(CONDS.includes(e.if.replace(/^!/, '')), `${where}: unknown condition ${e.if}`);
    assert.equal(typeof e.once, 'boolean', `${where}: once`);
    if (e.pri === 'story') assert.equal(e.once, true, `${where}: a story line is said once`);
  }
});

test('every bank line has a known speaker; banks used by the doc examples exist', () => {
  for (const [id, bank] of Object.entries(BANKS)) {
    assert.ok(Array.isArray(bank) && bank.length > 0, `bank ${id} empty`);
    bank.forEach((l, i) => checkLine(l, `BANKS.${id}[${i}]`));
  }
  for (const id of ['sight.thorn', 'sight.lumen', 'basehit', 'debrief.win', 'debrief.loss']) assert.ok(BANKS[id], id);
});

test('every radio line is at most 110 characters (scripts, banks, tips, tutorial lines)', () => {
  const radio = [];
  for (const [where, e] of allScripts()) if (e.say) radio.push([where, e.say[1]]);
  for (const [id, bank] of Object.entries(BANKS)) bank.forEach((l, i) => radio.push([`BANKS.${id}[${i}]`, l[1]]));
  for (const [id, t] of Object.entries(TIPS)) {
    radio.push([`TIPS.${id}`, t.text]);
    if (t.touch) radio.push([`TIPS.${id}.touch`, t.touch]);
  }
  for (const [id, l] of Object.entries(TUTORIAL.failsafe)) radio.push([`TUTORIAL.failsafe.${id}`, l[1]]);
  TUTORIAL.steps.forEach((s, i) => { if (s.say) radio.push([`TUTORIAL.steps[${i}].say`, s.say[1]]); });
  // the defence lines with the longest system name filled in
  for (const l of [DEFENCE.briefing.thorn, DEFENCE.briefing.lumen]) radio.push(['DEFENCE', fill(l[1], { sys: 'sunder', S: 3 })]);
  assert.ok(radio.length > 60);
  for (const [where, text] of radio) assert.ok(text.length <= RADIO_MAX, `${where}: ${text.length} characters: "${text}"`);
});

test('scriptFor: unique ids, no condition left, battle lines replace standard ones, every context', () => {
  for (const key of [...BATTLES, 'defend']) {
    for (const ctx of contexts()) {
      for (const wrenFallen of key === 'wren' ? [false, true] : [false]) {
        const c = { ...ctx, wrenFallen, militia: wrenFallen ? false : ctx.militia };
        const s = scriptFor(key, c);
        const ids = s.map((e) => e.id);
        assert.equal(new Set(ids).size, ids.length, `${key} ${JSON.stringify(c)}: duplicate ids ${ids}`);
        for (const e of s) assert.ok(!('if' in e), `${key}: if removed`);
        assert.deepEqual(JSON.parse(JSON.stringify(s)), s, `${key}: plain JSON`);
        if (key !== 'kettle') {
          assert.ok(ids.includes('hubdown'), `${key}: a hubDown line`);
          assert.ok(ids.includes('sight') && ids.includes('base'), `${key}: the standard script`);
        }
        if (c.militia && key !== 'kettle') assert.ok(ids.includes('mil1'), `${key}: militia line`);
        if (c.host && key !== 'kettle') assert.ok(ids.includes('host1') && ids.includes('host3'), `${key}: host lines`);
        if (!c.militia) assert.ok(!ids.includes('mil1') && !ids.includes('mil2'), `${key}: no militia lines without the militia`);
      }
    }
  }
  // the battle's own hubDown line wins over the standard bank
  const tallow = scriptFor('tallow', { faction: 'thorn' }).filter((e) => e.id === 'hubdown');
  assert.equal(tallow.length, 1);
  assert.equal(tallow[0].say[0], 'marrow');
  // the tutorial keeps only hubhp of the standard script (6.2)
  assert.deepEqual(scriptFor('kettle', { faction: 'thorn' }).map((e) => e.id), ['hubhp']);
  // Wren Hold's relief opens with Strand in place of the standard militia line
  const wren = scriptFor('wren', { faction: 'thorn', militia: true }).find((e) => e.id === 'mil1');
  assert.equal(wren.say[0], 'strand');
  assert.match(wren.say[1], /Union colours/);
});

test('the first-attack warning text matches what buildBattle generates', () => {
  for (const doc of ['garrison', 'rush', 'siege', 'fortress', 'enclave']) {
    const w = firstWarning({ doc, faction: doc === 'enclave' ? 'lumen' : 'thorn', first: 6000 });
    assert.deepEqual(w.say, FIRST_LINES[doc], doc);
    assert.notEqual(w.say, FIRST_LINES[doc], `${doc}: a copy, so a script edit never reaches story.js`);
  }
});

// ---------------------------------------------------------------- briefings

test('every system has a briefing of at most 50 words, with objectives', () => {
  for (const key of BATTLES) {
    const variants = [BRIEFINGS[key]];
    assert.ok(variants[0], `${key}: briefing`);
    if (BRIEFINGS[key].fallen) variants.push(BRIEFINGS[key].fallen);
    for (const b of variants) {
      assert.equal(typeof b.title, 'string', `${key}: title`);
      assert.ok(b.lines.length >= 1 && b.lines.length <= 3, `${key}: one to three authored lines`);
      b.lines.forEach((l, i) => checkLine(l, `BRIEFINGS.${key}.lines[${i}]`));
      (b.extra || []).forEach((e, i) => {
        checkLine(e.line, `BRIEFINGS.${key}.extra[${i}]`);
        assert.ok(CONDS.includes(e.if.replace(/^!/, '')), `${key}: condition ${e.if}`);
      });
      // worst case: every conditional line shown
      const all = [...b.lines, ...(b.extra || []).map((e) => e.line)];
      const n = all.reduce((s, l) => s + words(l[1]), 0);
      assert.ok(n <= BRIEF_WORDS, `${key}: briefing is ${n} words`);
      assert.ok(b.objectives.length >= 1 && b.objectives.every((o) => typeof o === 'string' && o.length > 0), `${key}: objectives`);
    }
  }
  // the relief has its bonus objective
  assert.ok(BRIEFINGS.wren.objectives.some((o) => /Bonus/.test(o)));
  // the defence briefing, filled
  const d = briefingFor('pale', { defend: true, sys: 'pale', S: 2, gar: 0, faction: 'thorn' });
  assert.ok(d.lines.length === 2 && d.lines.every((l) => !l[1].includes('{')));
  assert.match(d.lines[0][1], /Pale Ford! Strength 2\./);
  assert.match(d.title, /Pale Ford/);
  assert.ok(d.lines.reduce((s, l) => s + words(l[1]), 0) <= BRIEF_WORDS);
  BRIEFING_SITUATION.forEach((s, i) => checkLine(s.line, `BRIEFING_SITUATION[${i}]`));
});

test('briefingFor: a defence carries the relief or Reserve situational line (6.1)', () => {
  const base = { defend: true, sys: 'tallow', S: 2, gar: 1, faction: 'thorn' };
  assert.equal(briefingFor('tallow', base).lines.length, 2);
  const hale = briefingFor('tallow', { ...base, reserve: true, reliefAccepted: true, favour: 2 }).lines;
  assert.equal(hale.length, 3);
  assert.equal(hale[2][0], 'hale');
  assert.equal(briefingFor('tallow', { ...base, reliefAccepted: true, favour: 0 }).lines[2][0], 'varga');
  assert.match(briefingFor('tallow', { ...base, reserve: true }).lines[2][1], /Reserve company is loaded/);
  // assault-only situations stay off a defence; the reserve line still shows after them
  assert.equal(briefingFor('tallow', { ...base, retake: true, cut: true, strikeSource: true, support: 1 }).lines.length, 2);
  assert.match(briefingFor('tallow', { ...base, support: 3, reserve: true }).lines.at(-1)[1], /Reserve company/);
});

test('briefingFor: conditional lines and one situational line', () => {
  const plain = briefingFor('deepbriar', {});
  assert.equal(plain.lines.length, 3);
  const full = briefingFor('deepbriar', { brood: true, relayShut: true });
  assert.equal(full.lines.length, 5);
  assert.match(full.lines[2][1], /Gate's brood/);
  assert.match(full.lines[4][1], /For the record/);
  assert.equal(briefingFor('sunder', { militia: true }).lines.at(-1)[0], 'strand');
  assert.equal(briefingFor('sunder', {}).lines.length, 2);
  // only the first situational line that applies
  const b = briefingFor('brink', { retake: true, support: 1, reserve: true });
  assert.equal(b.lines.length, 4);
  assert.match(b.lines[3][1], /We held this once/);
  assert.equal(briefingFor('brink', { reliefAccepted: true, favour: 0 }).lines[3][0], 'varga');
  assert.equal(briefingFor('brink', { reliefAccepted: true, favour: 2 }).lines[3][0], 'hale');
  assert.match(briefingFor('brink', { support: 3 }).lines[3][1], /Short supply lines/);
  assert.equal(briefingFor('wren', { wrenFallen: true }).title, 'Wren Hold');
  assert.equal(briefingFor('kettle', { support: 1 }).lines.length, 1);
});

// ---------------------------------------------------------------- debriefs

test('every system has both debriefs', () => {
  for (const key of BATTLES) {
    const d = DEBRIEFS[key];
    assert.ok(d, `${key}: debrief`);
    for (const k of ['win', 'loss']) {
      assert.ok(Array.isArray(d[k]) && d[k].length > 0, `${key}: ${k}`);
      d[k].forEach((l, i) => checkLine(l, `DEBRIEFS.${key}.${k}[${i}]`));
    }
    (d.extra || []).forEach((e, i) => checkLine(e.line, `DEBRIEFS.${key}.extra[${i}]`));
  }
  DEBRIEFS.wren.winNoKeep.forEach((l, i) => checkLine(l, `DEBRIEFS.wren.winNoKeep[${i}]`));
  for (const k of ['win', 'loss']) DEBRIEFS.wren.fallen[k].forEach((l, i) => checkLine(l, `DEBRIEFS.wren.fallen.${k}[${i}]`));
  for (const k of ['win', 'loss']) {
    const lines = debriefFor('cinder', k === 'win', { defend: true, sys: 'cinder' });
    lines.forEach((l, i) => checkLine(l, `defence ${k}[${i}]`));
    assert.ok(lines.every((l) => l[1].startsWith('Cinder Step')));
  }
});

test('story continuity: lines written for a first visit give way once a beat or a choice has answered them', () => {
  const said = (key, ctx) => scriptFor(key, { faction: 'thorn', ...ctx }).filter((e) => e.say).map((e) => e.say[1]).join(' | ');
  const brief = (key, ctx) => briefingFor(key, ctx).lines.map((l) => l[1]).join(' | ');
  // Cinder Step after Strand spoke (wren_call), Tallow Drift after the Accord made contact
  assert.match(brief('cinder', {}), /carrier wave/);
  assert.doesNotMatch(brief('cinder', { wrenCalled: true }), /carrier wave|stray signals/);
  assert.match(said('cinder', {}), /Somebody's alive up there/);
  assert.doesNotMatch(said('cinder', { wrenCalled: true }), /Somebody's alive up there/);
  assert.match(brief('tallow', {}), /Not ours/);
  assert.doesNotMatch(brief('tallow', { accordMet: true }), /Not ours/);
  assert.doesNotMatch(said('tallow', { accordMet: true }), /counting us/);
  // Rootfall retaken after the relay choice: no "do not access it", no hatch, no promise about the nests
  for (const ctx of [{ relayShut: true }, { relayRestored: true }]) {
    assert.doesNotMatch(brief('rootfall', { ...ctx, retake: true }), /Do not access it|go and look/);
    const d = debriefFor('rootfall', true, ctx).map((l) => l[1]).join(' | ');
    assert.doesNotMatch(d, /hatch\.|going quiet/);
    assert.match(d, /ours again/);
    assert.doesNotMatch(said('rootfall', ctx), /still transmitting\. Straight down/);
  }
  assert.match(debriefFor('rootfall', true, { relayRestored: true }).map((l) => l[1]).join(' '), /still transmitting/);
  assert.doesNotMatch(debriefFor('rootfall', true, {}).map((l) => l[1]).join(' '), /going quiet/, 'the relay choice is still to come');
  // Act II must not announce the Bloom before bloom1 teaches it; wren_saved must not contradict Hale's "Noted"
  assert.doesNotMatch(ACT_CARDS[2].text, /grow|clock/i);
  assert.doesNotMatch(BEATS.wren_saved.lines.map((l) => l[1]).join(' '), /quiet/);
});

test('debriefFor: variants and the generic bank', () => {
  assert.match(debriefFor('wren', true, { keepLost: true })[0][1], /lost the Yard/);
  assert.match(debriefFor('wren', true, {})[0][1], /stands with you/);
  assert.match(debriefFor('wren', true, { wrenFallen: true })[0][1], /No militia/);
  assert.equal(debriefFor('deepbriar', true, {}).length, 1);
  assert.match(debriefFor('deepbriar', true, { relayShut: true, rootfallHeld: true })[1][1], /still dark/);
  assert.equal(debriefFor('deepbriar', true, { relayShut: true }).length, 1, 'Rootfall lost: the relay is not dark any more');
  assert.match(debriefFor('deepbriar', true, { noRootfall: true })[1][1], /charge casings/);
  // a key with no authored debrief falls back to the bank; a negative seed still picks a valid variant
  const g = debriefFor('nowhere', false, {}, -123456789);
  assert.equal(g.length, 1);
  assert.ok(BANKS['debrief.loss'].some((l) => l[1] === g[0][1]));
});

// ---------------------------------------------------------------- beats, cards, endings

test('every beat has text, at most four lines, known speakers', () => {
  for (const id of BEAT_IDS) {
    const b = BEATS[id];
    assert.ok(b, `beat ${id}`);
    assert.ok(Array.isArray(b.lines) && b.lines.length <= 4, `${id}: at most four lines`);
    assert.ok(b.lines.length > 0 || (b.card && b.text), `${id}: has text`);
    b.lines.forEach((l, i) => checkLine(l, `BEATS.${id}[${i}]`));
    if (b.card !== undefined) assert.ok(b.card === 'opening' || ACT_CARDS[b.card], `${id}: card`);
  }
  for (const id of Object.keys(BEATS)) assert.ok(BEAT_IDS.includes(id), `unexpected beat ${id}`);
  for (const n of [1, 2, 3]) {
    assert.match(ACT_CARDS[n].title, new RegExp(`^Act ${'I'.repeat(n)}: `));
    assert.ok(ACT_CARDS[n].text.length > 0);
  }
  assert.equal(OPENING.title, 'Act I: Silence at Kettle Yard');
  assert.ok(OPENING.text.split('. ').length === 2, 'the opening card is two sentences');
  const s = fill(BEATS.strike1.lines[0][1], { S: 2, source: 'pale' });
  assert.match(s, /Garrison of 2 .* hit Pale Ford first/);
});

test('a skipped tutorial still hears the Kettle Yard clues before the map line (2.5, 6.17)', () => {
  const b = BEATS.kettle;
  assert.ok(Array.isArray(b.skipped) && b.skipped.length <= 4, 'kettle.skipped: at most four lines');
  b.skipped.forEach((l, i) => checkLine(l, `BEATS.kettle.skipped[${i}]`));
  const clues = b.skipped.map((l) => l[1]).join(' ');
  assert.match(clues, /pump galleries/);
  assert.match(clues, /scorch marks/i);
  assert.match(clues, /From underneath/);
  assert.deepEqual(b.skipped.at(-1), b.lines.at(-1), 'the map line closes the beat');
  // the event rules.js emits picks the right variant
  const skip = finishTutorial(newCampaign(1), { skipped: true }).events.find((e) => e.k === 'beat' && e.id === 'kettle');
  const won = finishTutorial(newCampaign(1), { skipped: false }).events.find((e) => e.k === 'beat' && e.id === 'kettle');
  assert.deepEqual(beatLines(skip), b.skipped);
  assert.deepEqual(beatLines(won), b.lines, 'a won tutorial already played the clues in its debrief');
  assert.deepEqual(beatLines('drinking'), BEATS.drinking.lines);
  assert.deepEqual(beatLines({ k: 'beat', id: 'drinking', skipped: true }), BEATS.drinking.lines);
  assert.deepEqual(beatLines('nope'), []);
});

test('relay choice and dispatch never promise what the caps take away (4.12)', () => {
  const base = finishTutorial(newCampaign(7), {}).state;
  const at = (reserves, favour) => ({ ...base, reserves, favour, flags: { ...base.flags, relayPending: true, dispatchPending: true } });
  for (let reserves = 0; reserves <= RULES.maxReserves; reserves++) {
    for (let favour = 0; favour <= RULES.maxFavour; favour++) {
      for (const [key, choice] of [['restore', 'restored'], ['shut', 'shut']]) {
        const s = at(reserves, favour);
        const shown = relayChoice(key, s);
        assert.equal(shown.label, RELAY[key].label);
        shown.reply.forEach((l, i) => checkLine(l, `relayChoice(${key})[${i}]`));
        const { state, events } = applyFree(s, { a: 'relay', choice });
        const favourUp = state.favour > favour, favourDown = state.favour < favour;
        const gotCompany = events.some((e) => e.k === 'reserve' && e.why === 'relay' && e.added > 0);
        const ctx = `${key} at reserves ${reserves}, favour ${favour}: ${shown.text}`;
        assert.equal(/favour \+1/.test(shown.text), favourUp, ctx);
        assert.equal(/favour −1/.test(shown.text), favourDown, ctx);
        assert.equal(/Reserve company now/.test(shown.text), gotCompany, ctx);
        assert.equal(shown.reply.some(([, t]) => /company is on its way/.test(t)), gotCompany, ctx);
        if (key === 'restore' && !gotCompany) assert.match(shown.text, /Reserves are full/, ctx);
        // the Act III dispatch that waited for this choice, passed to reportLine as is
        for (const e of events.filter((ev) => ev.k === 'dispatch')) {
          const line = reportLine('dispatch', e)[1];
          if (e.added > 0) assert.match(line, e.added === 1 ? /one Reserve company\./ : new RegExp(`${e.added} Reserve companies`), ctx);
          else assert.doesNotMatch(line, /is sending/, `${ctx} / ${line}`);
        }
      }
    }
  }
  assert.deepEqual(relayChoice('restore', { reserves: 0, favour: 1 }), { label: RELAY.restore.label, text: RELAY.restore.text, reply: RELAY.restore.reply });
  assert.deepEqual(relayChoice('restored', { reserves: 0, favour: 1 }).text, RELAY.restore.text);
  assert.equal(relayChoice('shut', { reserves: 0, favour: 2 }).text, RELAY.shut.text);
  assert.equal(reportLine('dispatch', { n: 1, added: 0 })[1], 'The Board has companies for you, but your Reserves are already full.');
  assert.match(reportLine('dispatch', { n: 2, added: 1 })[1], /sending one Reserve company\./);
  assert.match(reportLine('dispatch', { n: 0, added: 0 })[1], /no assets to spare/);
});

test('relay choice, decision, endings and epilogue', () => {
  for (const k of ['shut', 'restore']) {
    assert.ok(RELAY[k].label && RELAY[k].text);
    RELAY[k].reply.forEach((l, i) => checkLine(l, `RELAY.${k}[${i}]`));
  }
  for (const k of ['well', 'watch', 'closing']) {
    assert.ok(DECISION.choices[k].label && DECISION.choices[k].text, k);
    const E = ENDINGS[k];
    assert.ok(E.title && E.text && E.closing, k);
    E.panels.forEach((l, i) => checkLine(l, `ENDINGS.${k}.panels[${i}]`));
    checkLine(E.hale, `ENDINGS.${k}.hale`);
  }
  for (const group of ['wren', 'accord', 'extra']) {
    for (const [k, l] of Object.entries(EPILOGUE[group])) checkLine(l, `EPILOGUE.${group}.${k}`);
  }
  for (const ending of ['well', 'watch', 'closing']) {
    for (const wren of ['saved', 'fallen', 'besieged']) {
      for (const stance of ['neutral', 'pact', 'war']) {
        for (const relay of [null, 'shut', 'restored']) {
          for (const rootfall of [false, true]) {
            const p = epiloguePanels({ ending, wren, stance, relay, rootfall });
            assert.ok(p.length >= 4 && p.length <= 5);
            for (const l of p) assert.ok(words(l[1]) <= 40, `epilogue panel over 40 words: ${l[1]}`);
          }
        }
      }
    }
  }
  assert.deepEqual(epiloguePanels({ ending: 'closing', wren: 'saved', stance: 'pact', relay: 'shut', rootfall: true })[3],
    EPILOGUE.accord.pactClosing);
  assert.equal(epiloguePanels({ ending: 'well', wren: 'fallen', stance: 'war', relay: null, rootfall: false }).length, 5);
  // at war, Chime Deep is "dark" only once you took it
  assert.deepEqual(epiloguePanels({ ending: 'watch', wren: 'saved', stance: 'war', relay: 'shut', rootfall: true, chime: true })[3], EPILOGUE.accord.war);
  assert.deepEqual(epiloguePanels({ ending: 'watch', wren: 'saved', stance: 'war', relay: 'shut', rootfall: true, chime: false })[3], EPILOGUE.accord.warChime);
});

// ---------------------------------------------------------------- report and the rest

test('report lines: known speakers, no placeholder left', () => {
  const args = {
    strikeAnnounced: [{ power: 'T', src: 'pale', tgt: 'tallow', S: 2, outcome: 'fall' }, { power: 'L', src: 'glass', tgt: 'tallow', S: 2, outcome: 'hold' }],
    strikeHeld: [{ tgt: 'cinder', gar: 1 }],
    strikeFell: [{ tgt: 'pale', site: 'junction', cut: ['narrows'] }, { tgt: 'cinder', site: null, cut: [] }, { tgt: 'cinder', site: 'ore', cut: ['brink', 'rootfall'] }],
    strikeCancelled: [{ tgt: 'pale', src: 'narrows' }, { tgt: 'pale', src: null }],
    strikeSkipped: [{ sys: 'brink' }],
    cutOff: [{ sys: 'tallow', systems: ['tallow'] }, { sys: 'tallow', systems: ['tallow', 'pale'], first: true }],
    ownCutOff: [{ sys: 'brink', systems: ['brink'] }, { sys: 'brink', systems: ['brink', 'wren'], first: true }],
    bloomLevel: [{ level: 2 }], bloomSoon: [{ pips: 3 }], gathering: [{ n: 1, max: 3 }],
    dispatch: [{ n: 0 }, { n: 1 }, { n: 2 }],
    relief: [{ by: 'varga' }, { by: 'hale' }],
    adviseStart: [{ sys: 'tallow' }], adviseStrike: [{ target: 'pale' }],
  };
  for (const key of Object.keys(REPORT)) {
    for (const a of args[key] || [{}]) {
      const l = reportLine(key, a);
      checkLine(l, `REPORT.${key}`);
      assert.ok(!/[{}]/.test(l[1]), `REPORT.${key}: "${l[1]}"`);
    }
  }
  assert.equal(reportLine('relief', { by: 'varga' })[0], 'varga');
  assert.equal(reportLine('relief', { by: 'hale' })[0], 'hale');
  assert.match(reportLine('strikeAnnounced', args.strikeAnnounced[0])[1], /^Pods launching from Pale Ford, heading for Tallow Drift\. Strength 2\. As it stands, Tallow Drift will fall\.$/);
  assert.match(reportLine('strikeAnnounced', args.strikeAnnounced[1])[1], /^Accord landers leaving Glass Verge, .* Tallow Drift will hold\.$/);
  assert.equal(reportLine('strikeCancelled', args.strikeCancelled[1])[1], 'The strike on Pale Ford never launched.');
  assert.match(reportLine('dispatch', { n: 1 })[1], /one Reserve company\./);
  assert.match(reportLine('strikeFell', args.strikeFell[2])[1], /^We lost Cinder Step\. The ore world goes with it\. Brink and Rootfall are cut off\./);
  assert.match(reportLine('cutOff', args.cutOff[1])[1], /^Tallow Drift and Pale Ford are cut off\..* fights at half strength/);
  assert.ok(!/half strength and feeds/.test(reportLine('ownCutOff', args.ownCutOff[0])[1]), 'teaching sentence only with first');
  assert.match(reportLine('ownCutOff', args.ownCutOff[0])[1], /^Brink is cut off from Anchor\./);
  for (const id of SYSTEM_IDS) {
    const t = RESULTS.gained({ sys: id });
    assert.ok(t.startsWith(SYSTEMS[id].name) && !/undefined/.test(t), t);
  }
  // a Wren Hold retaken after it fell has no militia and no site (6.6), matching its fallen debrief
  assert.match(RESULTS.gained({ sys: 'wren' }), /militia fights beside you/);
  const fallen = RESULTS.gained({ sys: 'wren', wrenFallen: true });
  assert.ok(fallen.startsWith('Wren Hold') && /gone for good/.test(fallen) && !/fights beside you/.test(fallen), fallen);
  assert.equal(RESULTS.gained({ sys: 'brink', wrenFallen: true }), RESULTS.gained({ sys: 'brink' }), 'flag only affects Wren Hold');
  assert.equal(RESULTS.inReach({ ids: ['rootfall'] }), 'Rootfall is in reach.');
});

test('tips, terms, tutorial text and UI labels are complete', () => {
  const tipIds = ['supply', 'idle', 'noflux', 'armory', 'foundry', 'alert', 'towers', 'turret', 'repair', 'amove', 'touch', 'groups', 'army', 'air', 'double'];
  assert.deepEqual(Object.keys(TIPS).sort(), [...tipIds].sort());
  for (const [id, t] of Object.entries(TIPS)) assert.ok(SPEAKERS[t.speaker] && t.text, id);
  for (const [id, t] of Object.entries(TERMS)) assert.ok(t.term && t.text, id);
  assert.equal(TUTORIAL.steps.length, 19, 'steps 0 to 18 of 7.4');
  for (const [i, s] of TUTORIAL.steps.entries()) assert.ok(typeof s.title === 'string' && s.title.length > 0, `step ${i}`);
  for (const [id, l] of Object.entries(TUTORIAL.failsafe)) checkLine(l, `TUTORIAL.failsafe.${id}`);
  assert.ok(PACT.gain.length && PACT.pay.length && PACT.sign && PACT.later);
  assert.equal(fill(UI.continueTurn, { turn: 5 }), 'Continue campaign: turn 5');
  for (const k of ['act', 'turn', 'assault', 'relieve', 'defend']) assert.ok(UI.kicker[k], `UI.kicker.${k}`);
});

test('the data exports are plain JSON (saveable, translatable)', () => {
  for (const [name, v] of Object.entries({ SPEAKERS, BANKS, BRIEFINGS, BRIEFING_SITUATION, SCRIPTS, STANDARD_SCRIPT, DEBRIEFS, DEFENCE, BEATS, ACT_CARDS, OPENING, ENDINGS, EPILOGUE, RELAY, DECISION, TIPS, TERMS, TUTORIAL, PACT, UI })) {
    assert.deepEqual(JSON.parse(JSON.stringify(v)), v, name);
  }
});

// Every status line rules.reportFor can produce is shown with reportLine(line.id, line.args): same keys, same args.
test('report lines render every status line of rules.reportFor', async () => {
  const R = await import('../src/campaign/rules.js');
  for (const [id] of R.STATUS) assert.ok(REPORT[id], `rules status ${id} has no REPORT line`);
  const show = (lines) => lines.map((l) => {
    const line = reportLine(l.id, l.args);
    checkLine(line, `status ${l.id} ${JSON.stringify(l.args)}`);
    return line;
  });
  // a turn where everything is taught and every kind of enemy-phase event happens at once
  const base = { ...R.finishTutorial(R.newCampaign(3)).state, turn: 9 };
  base.seen = { beats: [...base.seen.beats, ...R.REPORT_BEATS, ...R.DEBRIEF_BEATS] };
  const events = [
    { k: 'announce', power: 'T', src: 'pale', tgt: 'tallow', S: 2, outcome: 'fall' },
    { k: 'announce', power: 'L', src: 'glass', tgt: 'tallow', S: 2, outcome: 'hold' },
    { k: 'strike', power: 'T', src: 'brink', tgt: 'cinder', S: 2, outcome: 'held', gar: 1 },
    { k: 'strike', power: 'T', src: 'narrows', tgt: 'pale', S: 3, outcome: 'fallen', cut: ['tallow'] },
    { k: 'strike', power: 'L', src: null, tgt: 'tallow', S: 2, outcome: 'cancelled' },
    { k: 'skipped', sys: 'brink' },
    { k: 'cut', sys: 'tallow', power: 'P' },
    { k: 'cut', sys: 'sunder', power: 'T' }, { k: 'cut', sys: 'brink', power: 'T' },
    { k: 'bloomLevel', level: 2 }, { k: 'bloomPip', pips: 3, soon: true },
    { k: 'bloomHeld', mode: 'restored' }, { k: 'bloomHeld', mode: 'shut' },
    { k: 'gather', n: 2 }, { k: 'wrenLastTurn' }, { k: 'relief', by: 'varga' },
  ];
  const r = R.reportFor({ ...base, flags: { ...base.flags, cutTeach: 'due' } }, events);
  const all = [...r.status, ...r.more];
  const lines = show(all);
  const ids = new Set(all.map((l) => l.id));
  for (const [id] of R.STATUS) if (id !== 'cutTeach' && id !== 'quiet') assert.ok(ids.has(id), `no ${id} line made`);
  const text = (id) => lines[all.findIndex((l) => l.id === id)][1];
  assert.match(text('strikeAnnounced'), /^Pods launching from Pale Ford, heading for Tallow Drift\. Strength 2\. .* will fall\.$/);
  assert.match(text('strikeFell'), /^We lost Pale Ford\. The junction goes with it\. Tallow Drift is cut off\./);
  assert.equal(text('strikeCancelled'), 'The strike on Tallow Drift never launched.');
  assert.match(text('bloomLevel'), /^Bloom 2\./);
  assert.match(text('cutOff'), /^Sunder Rock and Brink are cut off\./);
  assert.match(text('ownCutOff'), /fights at half strength/, 'the first cut-off line carries the teaching sentence');
  assert.equal(lines[all.findIndex((l) => l.id === 'relief')][0], 'varga');
  // the teaching sentence on its own, and the quiet turn
  const t = R.reportFor({ ...base, flags: { ...base.flags, cutTeach: 'due' } }, []);
  assert.deepEqual(show(t.status), [reportLine('cutTeach')]);
  assert.deepEqual(show(R.reportFor(base, []).status), [reportLine('quiet')]);

  // real turns: take Tallow Drift, Cinder Step and Pale Ford, then stand by
  let state = R.finishTutorial(R.newCampaign(7)).state;
  let evs = [];
  const plan = ['tallow', 'cinder', 'pale'];
  for (let turn = 0; turn < 12 && !state.flags.relayPending && !state.flags.ending; turn++) {
    const rep = R.reportFor(state, evs);
    show([...rep.status, ...rep.more]);
    state = { ...rep.state, phase: 'orders' };
    const ops = R.legalOps(state);
    const op = ops.find((o) => o.op === 'assault' && o.sys === plan[turn]) || ops.find((o) => o.op === 'standby');
    if (op.op === 'assault') {
      state = R.launch(R.brief(state, op).state).state;
      state = R.applyResult(state, { won: true, ticks: 6000 }).state;
    } else state = R.launch(state, op).state;
    const e = R.enemyPhase(state);
    state = e.state;
    evs = e.events;
  }
});
