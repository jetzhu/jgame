// Chapter 2's text as data (docs/CHAPTER2.md 2.3, 2.6, 9, 10, tests of 11.5): length limits as Chapter 1's (radio
// lines 110 characters, briefings one to three authored lines and 50 words, beats four lines, epilogue panels and
// closing cards 40 words); every speaker exists; every beat, briefing and debrief has text for every legacy value it
// reads; Burl's and Orune's rules; every speaker pair that can share a channel differs by at least 0.09 in OKLab; no
// [C3] placeholder is left; real campaign cards (every policy route) get a briefing, a debrief and a valid script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S2 from '../src/campaign/ch2/story.js';
import {
  SPEAKERS2, BEATS2, DOMAINS, linesOf, beatLines2, ctxOf2, BRIEFS2, briefingFor2, DEBRIEFS2, debriefFor2, scriptFor2,
  BANKS2, STANDARD_SCRIPT2, TAG_SCRIPT2, SCRIPTS2, CONSEQUENCE, consequenceText, RECAP_C1, recapLines, CANON_TEXT,
  EPILOGUE2, epiloguePanels2, HOOK2, hookCard, ENDINGS2, HEARING, DECISION2, REQUESTS, TEACH2, TIPS2, PROVING_TEXT,
  HALE_FULL, speakersFor, ACT_CARDS2, OPENING2, BRIEFING_SITUATION2, DEBRIEF_BANK2, CARD_TEXT, STATUS, fill,
  briefKey, fieldedTags, REASONS2, reasonLine2,
} from '../src/campaign/ch2/story.js';
import { REPORT_BEATS, DEBRIEF_BEATS, RULES } from '../src/campaign/ch2/rules.js';
import { allLegacies, consequenceLine, CANON_IDS } from '../src/campaign/ch2/legacy.js';
import { ENEMY_TAGS, TYPE_TAG } from '../src/campaign/ch2/map.js';
import { buildBattle } from '../src/campaign/ch2/setup.js';
import { createDirector } from '../src/campaign/director.js';
import { LocalSession } from '../src/client/session.js';

/** the words a briefing uses for each enemy mechanic's unit (a stand-in replaced it: the briefing must not name it) */
const NAMES = {
  l_helio: /Heliostat/i, l_carillon: /Carillon|\bbells?\b/i, l_cantor: /Cantor|singer/i, t_sower: /Sower|bramble/i,
  t_burr: /Burrback|\bburrs?\b/i, t_grafter: /Grafter|\bsap\b|Rotsap|rotted/i, f_breaker: /Breaker|shells/i, t_rootmaw: /Rootmaw|Mawkeeper/i,
  l_lode: /Gloriole/i,
};
import { playCampaign2, POLICIES2 } from '../scripts/campaignsim2.mjs';

const RADIO_MAX = 110, BRIEF_WORDS = 50, PANEL_WORDS = 40, BEAT_LINES = 4;
const KINDS = ['start', 'time', 'sighted', 'baseHit', 'built', 'trained', 'hubDown', 'structuresLeft', 'hubHp', 'defeat',
  'met', 'goalLeft', 'goalTime', 'tagHp', 'tagLost'];
const PRI = ['story', 'event', 'tip'];
const words = (s) => s.split(/\s+/).filter(Boolean).length;
const isLine = (l) => Array.isArray(l) && l.length === 2 && typeof l[0] === 'string' && typeof l[1] === 'string';

// The Measure's lines: the only place Burl says "we" (2.3)
const MEASURE = new Set([...EPILOGUE2.ending.measure.map((l) => l[1])]);
function checkLine(l, where, max = RADIO_MAX) {
  assert.ok(isLine(l), `${where}: a line is [speaker, text]`);
  assert.ok(SPEAKERS2[l[0]], `${where}: unknown speaker ${l[0]}`);
  const t = l[1];
  assert.ok(t.trim().length > 0, `${where}: empty text`);
  assert.ok(!/undefined|NaN|\s{2}|\[C3\]/.test(t), `${where}: broken text "${t}"`);
  if (max) assert.ok(t.length <= max, `${where}: ${t.length} characters: "${t}"`);
  if (l[0] === 'marrow' || l[0] === 'burl') {
    assert.equal(t, t.toLowerCase(), `${where}: ${l[0]} writes in lower case`);
    assert.ok(!/[!?;:*]/.test(t.replace(/\.$/, '')), `${where}: ${l[0]} uses full stops only`);
  }
  if (l[0] === 'burl') {
    if (!MEASURE.has(t)) assert.ok(!/\b(we|us|our)\b/.test(t), `${where}: Burl says "we" only in the Measure's lines: "${t}"`);
    assert.ok(!/the old one/.test(t), `${where}: Burl never says "the old one"`);
  }
  // Orune is never "she" (2.3): no line that names Orune uses she or her
  if (/Orune/.test(t) || l[0] === 'orune') assert.ok(!/\b(she|her|hers|herself)\b/i.test(t), `${where}: Orune is never "she": "${t}"`);
}

/** every combination of the variant keys an entry reads (the full DOMAINS product would be large: per key) */
function* ctxs() {
  const base = ctxOf2(null);
  yield { ...base };
  for (const [k, vals] of Object.entries(DOMAINS)) for (const v of vals) yield { ...base, [k]: v };
  yield { ...base, chime: true, skipped: true, burlSpoke: true, oruneSpoke: true, burlTrusts: true, reserve: true };
  // a briefing's set-piece lines by what the enemy really fields (has_<tag>), and the faction booleans
  const tags = [...new Set(Object.values(TYPE_TAG))];
  for (const on of [true, false]) for (const f of DOMAINS.faction) {
    yield { ...base, faction: f, thorn: f === 'thorn', lumen: f === 'lumen', forge: f === 'forge', ...Object.fromEntries(tags.map((t) => [`has_${t}`, on])) };
  }
  for (const t of tags) yield { ...base, [`has_${t}`]: true };
}
/** every variant object below `o` (an entry with `by`), with its path */
function* variants(o, path) {
  if (!o || typeof o !== 'object') return;
  if (o.by) yield [path, o];
  if (Array.isArray(o)) return;
  for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object' && !Array.isArray(v)) yield* variants(v, `${path}.${k}`);
}

test('the speakers: Chapter 1\'s six and the four new voices, each with colour, glyph and silhouette', () => {
  for (const id of ['varga', 'penn', 'hale', 'strand', 'marrow', 'ilun', 'brask', 'mott', 'burl', 'orune']) {
    const sp = SPEAKERS2[id];
    assert.ok(sp && sp.name && sp.full && /^#[0-9a-f]{6}$/.test(sp.color) && sp.glyph && sp.silhouette, id);
  }
  assert.ok(SPEAKERS2.burl.italic && SPEAKERS2.marrow.italic, 'Burl and Old Marrow are set in italics');
  assert.equal(SPEAKERS2.brask.rim, '#d4b25a', 'Brask\'s second colour (2.3)');
  for (const e of ['well', 'watch', 'closing']) assert.equal(speakersFor({ ending: e }).hale.full, HALE_FULL[e]);
  assert.equal(speakersFor({ ending: 'watch' }).hale.color, SPEAKERS2.hale.color, 'Hale keeps Chapter 1\'s colour');
});

// OKLab (Björn Ottosson's matrices) from sRGB
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
function oklab(hex) {
  const n = parseInt(hex.slice(1), 16), r = lin(n >> 16), g = lin((n >> 8) & 255), b = lin(n & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
test('every speaker pair that can share a channel differs by at least 0.09 in OKLab (every pair: all ten can)', () => {
  const ids = Object.keys(SPEAKERS2);
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = oklab(SPEAKERS2[ids[i]].color), b = oklab(SPEAKERS2[ids[j]].color);
    const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    assert.ok(d >= 0.09, `${ids[i]} / ${ids[j]}: ${d.toFixed(3)}`);
  }
});

test('no [C3] placeholder is left anywhere in Chapter 2\'s text', () => {
  const walk = (v, path) => {
    if (typeof v === 'string') assert.ok(!v.includes('[C3]'), `${path}: "${v}"`);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  for (const [k, v] of Object.entries(S2)) if (typeof v !== 'function') walk(v, k);
});

test('every variant entry has text for every value of the key it reads', () => {
  const tables = { BEATS2, BRIEFS2, DEBRIEFS2 };
  for (const [name, t] of Object.entries(tables)) for (const [path, v] of variants(t, name)) {
    assert.ok(DOMAINS[v.by], `${path}: unknown key ${v.by}`);
    for (const val of DOMAINS[v.by]) assert.ok(Array.isArray(v[val]) && v[val].length, `${path}: no text for ${v.by} = ${val}`);
  }
});

test('beats: every report and debrief beat has text, at most four lines, for every legacy value', () => {
  for (const id of [...REPORT_BEATS, ...DEBRIEF_BEATS, 'undertow', 'proving', 'sworn', 'plead', 'mutiny']) {
    assert.ok(BEATS2[id], `beat ${id}`);
    for (const c of ctxs()) {
      const lines = beatLines2({ k: 'beat', id, skipped: !!c.skipped }, c);
      const card = BEATS2[id].card;
      assert.ok(lines.length || card, `${id}: no lines for ${JSON.stringify(c)}`);
      assert.ok(lines.length <= BEAT_LINES, `${id}: ${lines.length} lines`);
      lines.forEach((l, i) => checkLine(l, `${id}[${i}]`));
    }
  }
  for (const a of [1, 2, 3]) assert.ok(ACT_CARDS2[a].title && words(ACT_CARDS2[a].text) <= PANEL_WORDS);
  assert.ok(words(OPENING2.text) <= PANEL_WORDS);
});

test('Burl says "i" before the three beat (lower case, the singer), "we" only in the Measure\'s lines', () => {
  const burlLines = [];
  const collect = (v) => {
    if (isLine(v)) { if (v[0] === 'burl') burlLines.push(v[1]); return; }
    if (v && typeof v === 'object') for (const x of Object.values(v)) collect(x);
  };
  for (const [k, v] of Object.entries(S2)) if (typeof v !== 'function' && k !== 'SPEAKERS2' && k !== 'SPEAKERS') collect(v);
  assert.ok(burlLines.length >= 10, `Burl speaks (${burlLines.length} lines)`);
  assert.ok(burlLines.some((t) => /\bi\b/.test(t)), 'Burl says "i"');
  const we = burlLines.filter((t) => /\bwe\b/.test(t));
  assert.ok(we.length >= 1 && we.every((t) => MEASURE.has(t)), `Burl's "we" only in the Measure: ${we}`);
  assert.ok(BEATS2.three.some((l) => l[0] === 'burl' && /\bi\b/.test(l[1])), 'the three beat is the last "i"');
  assert.ok(burlLines.some((t) => /the singer/.test(t)), 'Burl calls Old Marrow "the singer"');
});

test('briefings: an authored one for every battle key and faction; one to three authored lines, 50 words', () => {
  for (const [key, B] of Object.entries(BRIEFS2)) {
    for (const c of ctxs()) {
      const lines = linesOf(B, c);
      assert.ok(lines.length >= 1 && lines.length <= 3, `${key}: ${lines.length} authored lines`);
      lines.forEach((l, i) => checkLine(l, `BRIEFS2.${key}[${i}]`));
      const sit = BRIEFING_SITUATION2.map((s) => s.line);
      const longest = Math.max(0, ...sit.map((l) => words(l[1])));
      const n = lines.reduce((s, l) => s + words(fill(l[1], { sys: 'gall', S: 3 })), 0);
      assert.ok(n + longest <= BRIEF_WORDS, `${key}: ${n} words + situational ${longest}`);
    }
    assert.ok(B.title && B.goal, `${key}: title and goal`);
  }
});

test('debriefs: both results for every battle key, two lines at most; the bank as a fallback', () => {
  for (const [key, d] of Object.entries(DEBRIEFS2)) {
    for (const won of [true, false]) {
      const base = won ? d.win : d.loss;
      assert.ok(base && base.length >= 1 && base.length <= 2, `${key} ${won}`);
      for (const c of ctxs()) linesOf({ lines: base, extra: won ? d.extra : null }, c).forEach((l, i) => checkLine(l, `DEBRIEFS2.${key}.${won}[${i}]`));
    }
  }
  for (const l of [...DEBRIEF_BANK2.win, ...DEBRIEF_BANK2.loss]) checkLine(l, 'DEBRIEF_BANK2');
  assert.ok(debriefFor2({ kind: 'assault', sys: 'nowhere' }, true).length === 1);
});

test('radio: banks, the standard script, mechanic lines and battle scripts name known speakers, kinds and banks', () => {
  for (const [k, list] of Object.entries(BANKS2)) {
    assert.ok(list.length, `bank ${k}`);
    list.forEach((l, i) => { checkLine(l, `BANKS2.${k}[${i}]`); assert.ok(!['marrow', 'ilun'].includes(l[0]), `${k}: Old Marrow and Ilun speak rarely (2.3)`); });
  }
  const all = [...STANDARD_SCRIPT2.map((e) => ['STANDARD', e]), ...Object.entries(TAG_SCRIPT2), ...Object.entries(SCRIPTS2).flatMap(([k, l]) => l.map((e) => [k, e]))];
  for (const [where, e] of all) {
    assert.ok(e.id && e.when && KINDS.includes(e.when.k), `${where}: kind ${e.when && e.when.k}`);
    assert.ok(PRI.includes(e.pri), `${where}: pri`);
    assert.ok(!!e.say !== !!e.bank, `${where}: say or bank`);
    if (e.say) checkLine(e.say, `${where}.${e.id}`);
    if (e.bank) assert.ok(BANKS2[e.bank], `${where}: bank ${e.bank}`);
    if (e.when.k === 'met') assert.ok(ENEMY_TAGS.includes(e.when.tag), `${where}: met tag`);
  }
});

test('legacy: the consequence line, the recap and the canon picker for every history', () => {
  for (const L of allLegacies({ minor: true })) {
    for (const x of consequenceLine(L)) assert.ok(CONSEQUENCE[x.id], `consequence ${x.id}`);
    const t = consequenceText(consequenceLine(L));
    assert.ok(t.length > 0 && !/\{|undefined/.test(t), t);
    const r = recapLines(L);
    assert.equal(r.length, 5, JSON.stringify(L));
    for (const line of r) assert.ok(line.length <= RADIO_MAX);
    const c = ctxOf2({ legacy: L, voices: { burl: {}, orune: {} }, flags: {} });
    for (const k of ['ending', 'stance', 'relay', 'wren']) assert.ok(DOMAINS[k].includes(c[k]), `${k} = ${c[k]}`);
  }
  assert.equal(RECAP_C1.length, 3);
  RECAP_C1.forEach((l, i) => { checkLine(l, `RECAP_C1[${i}]`, 0); assert.ok(words(l[1]) <= PANEL_WORDS); });
  for (const id of CANON_IDS) assert.ok(CANON_TEXT[id].title && CANON_TEXT[id].line.length <= RADIO_MAX);
});

test('endings, the Hearing, epilogue panels and the hook: 40 words a panel, every combination', () => {
  for (const id of ['well', 'breaking', 'measure']) {
    assert.ok(words(ENDINGS2[id].line) <= PANEL_WORDS && ENDINGS2[id].title && ENDINGS2[id].decide);
    const hook = hookCard(id);
    assert.ok(words(hook.map((l) => l[1]).join(' ')) <= PANEL_WORDS * 2);
    hook.forEach((l, i) => { checkLine(l, `hook ${id}[${i}]`, 0); assert.ok(words(l[1]) <= PANEL_WORDS); });
  }
  assert.ok(HOOK2.title);
  HEARING.lines.forEach((l) => checkLine(l, 'HEARING'));
  for (const k of ['swear', 'plead', 'refuse', 'militia']) assert.ok(HEARING.cost[k]);
  [...DECISION2.lines, ...DECISION2.charterBreaking].forEach((l) => checkLine(l, 'DECISION2'));
  for (const c1 of ['well', 'watch', 'closing']) for (const ending of ['well', 'breaking', 'measure']) for (const broken of [false, true]) {
    for (const strand of ['home', 'fallen', 'never']) for (const patience of ['none', 'whistles', 'lost', 'limps']) for (const ledger of ['kept', 'handed', 'lost']) for (const testified of [false, true]) {
      const panels = epiloguePanels2({ ending, broken: broken && ending === 'well', strand, patience, ledger, hale: c1, testified, echo: `${c1}_${ending}` });
      assert.equal(panels.length, 4);
      panels.forEach((p, i) => {
        assert.ok(p.length >= 1);
        p.forEach((l) => checkLine(l, `epilogue ${ending} panel ${i}`, 0));
        assert.ok(words(p.map((l) => l[1]).join(' ')) <= PANEL_WORDS, `panel ${i} of ${ending}: ${words(p.map((l) => l[1]).join(' '))} words`);
      });
    }
  }
  for (const k of Object.keys(EPILOGUE2.echo)) assert.equal(EPILOGUE2.echo[k][0], 'marrow');
});

test('requests, newcomer lines, tips, the Proving\'s text and the card and status lines fit', () => {
  for (const [k, l] of Object.entries(REQUESTS)) l.forEach((x) => checkLine(x, `REQUESTS.${k}`));
  for (const [k, l] of Object.entries(TEACH2)) l.forEach((x) => checkLine(x, `TEACH2.${k}`));
  for (const [k, t] of Object.entries(TIPS2)) {
    checkLine([t.speaker, t.text], `TIPS2.${k}`);
    if (t.touch) checkLine([t.speaker, t.touch], `TIPS2.${k}.touch`);
  }
  for (const s of PROVING_TEXT.steps) if (s.say) checkLine(s.say, 'PROVING say');
  checkLine(PROVING_TEXT.steps[5].thin, 'PROVING thin');
  for (const l of [...PROVING_TEXT.debrief, ...Object.values(PROVING_TEXT.failsafe)]) checkLine(l, 'PROVING');
  for (const t of [...Object.values(CARD_TEXT), ...Object.values(STATUS)]) assert.ok(t.length <= 80 && !t.includes('[C3]'), t);
});

test('real cards on every policy route get a briefing, a debrief and a script whose ally seats exist', () => {
  let n = 0;
  const scripted = new Map(); // battle key -> the script ids its real cards got
  for (const p of Object.keys(POLICIES2)) for (const canon of ['watch', 'closing']) {
    playCampaign2(p, 1, {
      canon,
      onStep: (k, s, d) => {
        if (k !== 'battle') return;
        n++;
        const c = ctxOf2(s);
        const b = briefingFor2(d.card, c);
        assert.ok(b.title && b.goal && b.lines.length >= 1, `${p} ${d.card.kind} ${d.card.sys}`);
        b.lines.forEach((l, i) => checkLine(l, `${d.card.kind} ${d.card.sys} briefing[${i}]`));
        assert.ok(!/\{\w+\}/.test(b.title + b.lines.map((l) => l[1]).join(' ')), `filled: ${b.title}`);
        // a set piece the throttle swapped for a stand-in is not named in the briefing (C3 review)
        const text = b.lines.map((l) => l[1]).join(' ');
        const has = fieldedTags(d.card);
        for (const t of d.card.them.swapped) {
          if (!NAMES[t] || has.has(TYPE_TAG[t])) continue;
          assert.doesNotMatch(text, NAMES[t], `${p} turn ${s.turn} ${briefKey(d.card)}: ${t} was swapped for a stand-in, yet the briefing names it: ${text}`);
        }
        if (d.card.new) assert.ok(b.newLine && b.tip, `${d.card.sys}: the New line and tip of ${d.card.new}`);
        for (const won of [true, false]) debriefFor2(d.card, won, c).forEach((l, i) => checkLine(l, `${d.card.sys} debrief[${i}]`));
        const sc = scriptFor2(d.card, c);
        const nSeats = d.setup.players.length;
        for (const e of sc) {
          assert.ok(KINDS.includes(e.when.k), e.id);
          if (e.when.seat !== undefined) assert.ok(Number.isInteger(e.when.seat) && e.when.seat > 0 && e.when.seat < nSeats, `${d.card.sys}: seat ${e.when.seat}`);
          if (e.bank) assert.ok(BANKS2[e.bank], e.bank);
        }
        assert.equal(new Set(sc.map((e) => e.id)).size, sc.length, `${d.card.sys}: script ids unique`);
        const bk = briefKey(d.card);
        if (!scripted.has(bk)) scripted.set(bk, new Set());
        for (const e of sc) scripted.get(bk).add(e.id);
      },
    });
  }
  assert.ok(n > 50, `cards checked: ${n}`);
  // every battle line that names an allied seat reaches a real card of its battle (C3 review: Burl's line in the Walk
  // named a seat kind the Walk never has, so scriptFor2 dropped it on every route)
  for (const [k, list] of Object.entries(SCRIPTS2)) for (const e of list) {
    if (typeof e.when.seat !== 'string' || !scripted.has(k)) continue;
    assert.ok(scripted.get(k).has(e.id), `${k}.${e.id}: the seat '${e.when.seat}' is on no card of this battle`);
  }
  for (const k of ['walk']) assert.ok(scripted.has(k), `a policy route reaches ${k}`);
});

test('Patience\'s "below half" line waits for half of the hull she started with (C3 review: it fired at once from 25 %)', () => {
  let found = null;
  playCampaign2('charter', 1, { onStep: (k, s, d) => {
    if (found || k !== 'battle' || !JSON.stringify(d.setup).includes('"tag":"patience"')) return;
    found = { s: JSON.parse(JSON.stringify(s)) };
  } });
  assert.ok(found, 'a battle with Patience on the charter route');
  for (const hull of [100, 75, 50, 25]) {
    const st = JSON.parse(JSON.stringify(found.s));
    st.patience.hull = hull;
    const { setup, card } = buildBattle(st, st.battle || {});
    if (card.you.patience !== hull) continue; // not flown at this hull
    const sc = scriptFor2(card, ctxOf2(st));
    const e = sc.find((x) => x.id === 'hull50');
    assert.ok(e, `hull ${hull}: the line is in the script`);
    assert.equal(e.when.pct, Math.min(50, Math.floor(hull / 2)), `hull ${hull}`);
    // the director: nothing about her hull in the first seconds of the battle
    const sess = new LocalSession(setup, 0);
    const dir = createDirector({ script: sc, seat: 0, seed: sess.game.seed, banks: BANKS2 });
    const said = [];
    for (let t = 0; t < 10 * 20; t++) { sess.tick(); for (const l of dir.update(sess.game, sess.drainEvents(), () => false, t * 50).log) said.push(l.id); }
    assert.ok(!said.includes('hull50'), `hull ${hull}: hull50 fired at the start`);
  }
});

test('disabled reasons name the rules\' turns, not numbers written in the text (C3 review)', () => {
  assert.equal(reasonLine2('buy', 'early', { turn: RULES.workshopFrom }), `The Workshop opens on turn ${RULES.workshopFrom}.`);
  assert.equal(reasonLine2('recon', 'early', { turn: RULES.reconFrom }), `Recon opens on turn ${RULES.reconFrom}.`);
  for (const [g, o] of Object.entries(REASONS2)) for (const [id, t] of Object.entries(o)) assert.ok(!/\bturn \d/.test(t), `${g}.${id}: "${t}"`);
  for (const b of Object.values(BEATS2)) for (const c of ctxs()) for (const l of linesOf(b, c)) assert.ok(!/\bturn \d/i.test(l[1]), l[1]);
});

test('the battle shell: Chapter 1 by default, Chapter 2 by scenario.client.chapter, Hale\'s title by client.ending', async () => {
  const { SHELL1, shellOf, setShell, speakerOf, activeShell, chapter2Loaded } = await import('../src/campaign/shell.js');
  await import('../src/campaign/ch2/shell.js'); // Chapter 2's chunk registers its tables (C4: lazily loaded in the client)
  assert.ok(chapter2Loaded());
  const { SPEAKERS, BANKS } = await import('../src/campaign/story.js');
  const { buildBattle } = await import('../src/campaign/ch2/setup.js');
  const { startState, canonLegacy } = await import('../src/campaign/ch2/legacy.js');
  assert.equal(shellOf(null), SHELL1);
  assert.equal(shellOf({ kind: 'assault' }), SHELL1, 'a Chapter 1 battle (no chapter field)');
  assert.equal(SHELL1.speakers, SPEAKERS);
  assert.equal(SHELL1.banks, BANKS);
  for (const ending of DOMAINS.ending) {
    const sh = shellOf({ chapter: 2, ending });
    assert.equal(sh.id, 2);
    assert.equal(sh.speakers.hale.full, HALE_FULL[ending]);
    assert.equal(sh.banks, BANKS2);
    const st = startState(canonLegacy(ending), 3, 'standard');
    const { setup } = buildBattle(st, { op: 'proving' });
    assert.equal(setup.scenario.client.chapter, 2);
    assert.equal(setup.scenario.client.ending, ending);
    assert.equal(shellOf(setup.scenario.client).speakers.hale.full, HALE_FULL[ending]);
  }
  setShell(shellOf({ chapter: 2, ending: 'well' }));
  assert.equal(speakerOf('brask').name, 'Brask');
  assert.equal(speakerOf('hale').full, HALE_FULL.well);
  setShell(null);
  assert.equal(activeShell(), SHELL1);
  assert.equal(speakerOf('hale'), SPEAKERS.hale);
  assert.equal(speakerOf('burl').name, 'Burl', 'a Chapter 2 id still draws under Chapter 1\'s shell');
});

test('choice cards (relay, Ledger, Compacts, refit), Recon, the Workshop and Endings sheet words, result lines', async () => {
  const { readFileSync } = await import('node:fs');
  const { endingsSheet } = await import('../src/campaign/ch2/rules.js');
  const { LINE } = await import('../src/campaign/ch2/map.js');
  // the light-or-dark card for every relay, before and after the voices speak; trust lines only once spoken (5.4)
  for (const sys of LINE) for (const spoke of [false, true]) {
    const c = S2.relayCard2(sys, { burlSpoke: spoke, oruneSpoke: spoke });
    assert.ok(c.title.includes(S2.fill('{sys}', { sys })), `${sys}: title`);
    for (const side of ['light', 'dark']) {
      const items = [...c[side].gains, ...c[side].costs];
      assert.ok(c[side].label && items.length >= 2, `${sys} ${side}`);
      for (const t of items) assert.ok(t.length <= 80 && !/undefined|\{/.test(t), `${sys} ${side}: "${t}"`);
      assert.equal(items.some((t) => /trust/.test(t)), spoke && (side === 'dark' || side === 'light'), `${sys} ${side}: trust lines follow the voices`);
      c[side].reply.forEach((l, i) => checkLine(l, `relay ${side} reply ${i}`));
    }
  }
  S2.RELAY2.darken.reply.forEach((l, i) => checkLine(l, `darken ${i}`));
  [...S2.LEDGER2.lines, ...S2.LEDGER2.hand.reply, ...S2.LEDGER2.keep.reply].forEach((l, i) => checkLine(l, `ledger ${i}`));
  assert.ok(S2.LEDGER2.lines.some((l) => /Survey Zero/.test(l[1])), 'the Ledger shows the Survey Zero stamp (5.12, 9.3)');
  for (const who of ['burl', 'orune']) {
    const C = S2.COMPACT2[who];
    [...C.offer, ...C.reply].forEach((l, i) => checkLine(l, `compact ${who} ${i}`));
    assert.equal(C.offer[0][0], who);
    for (const t of [...C.gain, ...C.pay, C.closes]) assert.ok(t.length <= 90, t);
    assert.ok(C.pay.some((t) => /Mutiny/.test(t)), 'any Compact means Mutiny');
  }
  for (const k of ['crane', 'flak', 'magazine', 'repair']) assert.ok(S2.REFIT2[k].label && S2.REFIT2[k].text);
  for (const risk of [null, 'flak', 'jam']) checkLine(S2.reconLine2({ k: 'recon', sys: 'ladder', risk }), `recon ${risk}`);
  assert.equal(S2.reconLine2({ k: 'recon', sys: 'ladder', risk: 'jam' })[1], 'Charter airspace. They don\'t shoot, they just jam me.');
  // every event kind the rules emit has a result line or is listed where its words live
  const src = readFileSync(new URL('../src/campaign/ch2/rules.js', import.meta.url), 'utf8');
  const kinds = new Set([...src.matchAll(/k: '([a-zA-Z]+)'/g)].map((m) => m[1]));
  for (const k of kinds) assert.ok(S2.RESULTS2[k] || S2.NO_RESULT2.includes(k), `event kind ${k} has no result line`);
  // and on real routes: each debrief event gives a short line or none; the Endings sheet reads at every turn
  for (const policy of ['measure', 'charter', 'breaking']) {
    playCampaign2(policy, 1, {
      canon: 'watch', level: 'standard',
      onTurn: (s) => {
        const L = S2.endingsLines2(endingsSheet(s));
        for (const t of Object.values(L)) assert.ok(t && t.length <= 160 && !/undefined|NaN|\{/.test(t), `${policy} t${s.turn}: "${t}"`);
      },
      onStep: (k, s, d) => {
        if (k !== 'debrief' && k !== 'enemy') return;
        for (const e of d.events) {
          const t = S2.resultLine2(e);
          if (t !== null) assert.ok(typeof t === 'string' && t.length <= 110 && !/undefined|NaN|\{|\[C3\]/.test(t), `${policy} ${e.k}: "${t}"`);
        }
      },
    });
  }
});

test('the Voices row sheets: a title, a quote and a stance for each voice; Orune is never "she"', () => {
  for (const who of ['brask', 'burl', 'orune']) {
    const V = S2.VOICES2[who];
    assert.ok(V.title && Object.keys(V.stance).length >= 2, who);
    checkLine(V.quote, `voices ${who}`);
    assert.equal(V.quote[0], who);
    for (const t of [...Object.values(V.stance), V.silent || '']) assert.ok(t.length <= 80 && !(who === 'orune' && /\b(she|her)\b/i.test(t)), t);
  }
});

test('C4 review words: the guard named on the HUD, "Protect this", the defence goal, one pip line, the Endings tick', async () => {
  const S2 = await import('../src/campaign/ch2/story.js');
  const { consequenceLine: cl, canonLegacy: canon } = await import('../src/campaign/ch2/legacy.js');
  const gs = { k: 'wipe', guards: 1, guardsLeft: 1, targets: 0, targetsLeft: 0 };
  assert.equal(S2.goalHud2(gs, { guardName: 'Command Yard', guardMine: true }).text, 'Destroy every enemy structure · Keep your Command Yard standing');
  assert.match(S2.goalHud2(gs, { guardName: 'Hive Heart', guardMine: false }).text, /Keep the Hive Heart standing/);
  assert.match(S2.goalHud2(gs).text, /guarded structure/, 'without a name, the generic line');
  assert.match(S2.goalRole2('guard', true), /^Protect this/);
  assert.doesNotMatch(S2.goalRole2('guard', true), /guard/i, 'never "guard" (the Patrol order\'s word)');
  assert.match(S2.BRIEFS2.defend.goal, /Destroy every enemy structure/, 'the defence briefing states the win condition');
  // the Well with a restored relay: one capped line, never two "4 pips" lines
  const L = { ...canon('well'), relay: 'restored' };
  const ids = cl(L).map((x) => x.id);
  assert.ok(ids.includes('drinking_restored') && !ids.includes('drinking') && !ids.includes('restored'), ids.join());
  assert.equal((consequenceText(cl(L)).match(/pips/g) || []).length, 2, 'one line: "8 pips to a level" and the start');
  const e = S2.endingsLines2({ breaking: { road: 'mutiny', proof: 1, need: 3 }, measure: { closed: false, root: false, facet: false, burlTrust: 0, oruneTrust: 0, drawOk: true, storm: true }, projection: { reach: { 2: 10, 3: 13, 4: 15 } } });
  assert.match(e.measure, /not sworn to the Board ✓; then win Storm the Crown/);
  assert.equal(e.projection.split(' and ').length, 2, 'commas, then one "and"');
});

test('C8 review words: the picker glosses each name at its first mention, Mott counts no turns, the magazine is flux', async () => {
  const S2 = await import('../src/campaign/ch2/story.js');
  const { KIT } = await import('../src/campaign/ch2/map.js');
  // a newcomer meets nobody before the picker: every history's line introduces each name the first time it appears
  const GLOSS = { Hale: 'Hale Corvane of the Union Board', Lattice: 'The Lattice, the crystal minds of the Lumen Accord',
    Orune: 'Orune, eldest of its First Facet', Strand: 'Colonel Strand of Wren Hold', Varga: 'Varga, your chief engineer', Accord: 'Lumen Accord', Board: 'Union Board',
    Landing: 'the Landing, your home base', Measure: 'The Measure, the ending that shares the Sink' };
  for (const L of allLegacies({ minor: true })) {
    const t = consequenceText(consequenceLine(L));
    for (const [name, gloss] of Object.entries(GLOSS)) {
      const at = t.indexOf(name);
      if (at >= 0) assert.ok(t.indexOf(gloss) >= 0 && t.indexOf(gloss) <= at, `${name} unglossed in "${t}"`);
    }
    assert.doesNotMatch(t, /Orune[^.]*\b(she|her)\b/i);
  }
  // Mott's call plays after a relief lost on turns 1-2 too: no turn count (the request card shows the deadline)
  for (const l of linesOf(BEATS2.mott_call, {})) assert.doesNotMatch(l[1], /\b(one|two|three|four|five|six|seven|\d+) turns?\b|perhaps/i, l[1]);
  // the Dockbarge has no energy: the refit is flux, and the text says how much
  assert.ok(KIT.refits.magazine.flux > 0 && !KIT.refits.magazine.energy);
  assert.ok(S2.REFIT2.magazine.text.includes(`${KIT.refits.magazine.flux} extra flux`) && !/energy/i.test(S2.REFIT2.magazine.text));
});
