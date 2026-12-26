// Chapter 2's teaching order (docs/CHAPTER2.md 6.2-6.4, tests of 11.5): on every policy route (scripts/campaignsim2.mjs
// POLICIES2, forced wins, every canon start) one new strategic idea per turn and one new battle thing per battle; the
// latest turns of 6.4 met; no finale with more than one unseen tag besides its own goal (12.3 #37 (b), built in C3);
// every battle tag has its tip, and the tip engine shows a tag's tip when the director first meets it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playCampaign2, POLICIES2 } from '../scripts/campaignsim2.mjs';
import { RULES, IDEAS, IDEA_OF, EVENT_IDEAS, compactBlocked } from '../src/campaign/ch2/rules.js';
import { ENEMY_TAGS, GOAL_TAGS, OWN_TAG_ORDER, OWN_TAGS, TYPE_TAG, THROTTLED_GOALS } from '../src/campaign/ch2/map.js';
import { TIPS2, TAG_TIPS, TAG_SCRIPT2 } from '../src/campaign/ch2/story.js';
import { createTips2, TIP_ORDER2, TABLE2, deepContext } from '../src/campaign/ch2/tips.js';
import { createTips } from '../src/campaign/tips.js';
import { TIPS } from '../src/campaign/story.js';

const POLICIES = Object.keys(POLICIES2);
const CANONS = ['watch', 'well', 'closing'];
const FINALE = ['hold', 'storm'];
const OWN_GOAL = { hold: 'survive', storm: 'destroy' };

/**
 * One route's teaching trace: the ideas each report and debrief introduces (an idea counts the first time its beat,
 * card or rule shows), checked independently of rules.js's own `ideas` list, plus each battle's card.
 */
function trace(policy, canon, seed, level) {
  const known = new Set();
  const turns = {};
  const cards = [];
  let turn = 0;
  const T = (t) => (turns[t] ||= { report: [], debrief: [], reported: [] });
  const learn = (where, id) => { if (known.has(id)) return; known.add(id); T(turn)[where].push(id); };
  const run = playCampaign2(policy, seed, {
    canon, level,
    onTurn: (s, rep) => {
      turn = s.turn;
      T(turn).reported = rep.ideas || [];
      if (rep.beat && IDEA_OF[rep.beat]) learn('report', IDEA_OF[rep.beat]);
      if ((rep.acts || []).includes('act3')) learn('report', 'hearing');
      if (s.requests.length) learn('report', 'requests');
      if (s.turn >= RULES.workshopFrom) learn('report', 'workshop');
      if (s.detachment.have && s.turn >= RULES.detachFrom && !s.flags.detachWait) learn('report', 'detach');
      if (['burl', 'orune'].some((w) => !compactBlocked(s, w))) learn('report', 'compacts');
    },
    onStep: (k, s, d) => {
      if (k === 'battle') cards.push({ turn, card: d.card, fresh: freshIn(d.setup, d.card, s) });
      if (k === 'debrief') {
        for (const e of d.events) if (e.k === 'beat' && IDEA_OF[e.id]) learn('debrief', IDEA_OF[e.id]);
        if (d.beats.includes('act3')) learn('debrief', 'hearing');
      }
    },
  });
  return { run, turns, cards, known };
}

/**
 * The unseen tags a battle actually contains (6.3): the commander's pre-placed Deep units (OWN_TAGS) and Patience, the
 * enemy seats' pre-placed units and rosters (TYPE_TAG), the throttled goal kinds. `guard` never takes the slot (7.2).
 */
function freshIn(setup, card, state) {
  const seen = new Set(state.seen.tags);
  const out = new Set();
  const sc = setup.scenario;
  sc.seats.forEach((seat, i) => {
    const types = [...(seat.pre || []), ...(seat.units || []).map((u) => u[0]), ...(i === 0 ? [] : seat.roster || [])];
    for (const t of types) {
      const tag = i === 0 ? OWN_TAGS[t] : setup.players[i].team !== setup.players[0].team ? TYPE_TAG[t] : null;
      if (tag && !seen.has(tag)) out.add(tag);
    }
  });
  if (card.you.patience !== null && !seen.has('patience')) out.add('patience');
  for (const t of card.tags || []) if (THROTTLED_GOALS.includes(t) && !seen.has(t)) out.add(t);
  return [...out].sort();
}

function violations(tr) {
  const bad = [];
  for (const [t, r] of Object.entries(tr.turns)) {
    // a voice's first request comes with its card (6.4): requests and voices in one report are one idea
    const rr = r.report.filter((i) => !(i === 'requests' && r.report.includes('voices')));
    if (rr.length > 1 && rr.some((i) => !EVENT_IDEAS.includes(i))) bad.push(`turn ${t}: report teaches ${r.report}`);
    if (r.debrief.length > 1) bad.push(`turn ${t}: debrief teaches ${r.debrief}`);
    if (r.report.length && r.debrief.some((i) => !EVENT_IDEAS.includes(i))) bad.push(`turn ${t}: report ${r.report} and debrief ${r.debrief}`);
    for (const i of r.reported) assert.ok(IDEAS.includes(i), `rules.js reports a known idea (${i})`);
  }
  for (const { turn, card, fresh } of tr.cards) {
    const left = fresh.filter((x) => x !== OWN_GOAL[card.kind]);
    if (!FINALE.includes(card.kind) && (fresh.length > 1 || (fresh.length === 1 && fresh[0] !== card.new))) bad.push(`turn ${turn}: ${card.kind} ${card.sys} holds ${fresh} (new ${card.new})`);
    if (FINALE.includes(card.kind) && left.length > 1) bad.push(`turn ${turn}: finale ${card.kind} with leftovers ${left}`);
  }
  const at = (id) => { const e = Object.entries(tr.turns).find(([, r]) => r.report.includes(id) || r.debrief.includes(id)); return e ? Number(e[0]) : null; };
  for (const [id, by] of Object.entries(RULES.ideaBy)) {
    const t = at(id);
    if (t !== null && t > by) bad.push(`${id} first taught on turn ${t} (latest ${by})`);
    if (t === null && tr.run.turns >= by && (id !== 'detach' || tr.run.final.battles > 0) && id !== 'detach') bad.push(`${id} never taught in ${tr.run.turns} turns`);
  }
  return bad;
}

for (const level of ['easy', 'standard', 'hard']) {
  test(`6.4 and 6.3 on every policy route (${level}, forced wins, every canon): one idea a turn, one new thing a battle, latest turns, finales`, () => {
    const bad = [];
    let taught = 0;
    for (const seed of level === 'standard' ? [1, 2] : [1]) for (const p of POLICIES) for (const c of CANONS) {
      const tr = trace(p, c, seed, level);
      assert.ok(tr.run.finished, `${p} ${c} seed ${seed}: finished`);
      taught += tr.cards.filter((x) => x.fresh.length === 1).length;
      for (const v of violations(tr)) bad.push(`${p} ${c} seed ${seed}: ${v}`);
    }
    assert.deepEqual(bad, []);
    assert.ok(taught >= POLICIES.length * CANONS.length * 4, `battles teach their one new thing (${taught})`);
  });
}

test('12.3 #37 (b): the Charter road reaches its finale with at most one unseen tag besides the finale\'s own', () => {
  for (const p of ['charter', 'charter_breaking']) for (const c of CANONS) for (const seed of [1, 2, 3]) {
    const tr = trace(p, c, seed, 'standard');
    const fin = tr.cards.filter(({ card }) => FINALE.includes(card.kind));
    assert.ok(fin.length >= 1, `${p} ${c} ${seed}: reaches a finale`);
    for (const { card } of fin) assert.ok(card.offered.filter((x) => x !== OWN_GOAL[card.kind]).length <= 1, `${p} ${c} ${seed}: ${card.kind} leftovers ${card.offered}`);
  }
});

test('every battle tag has its tip, its name and (enemy mechanics) its first-sighting radio line', () => {
  for (const tag of [...ENEMY_TAGS, ...GOAL_TAGS, ...OWN_TAG_ORDER]) {
    assert.ok(TIPS2[tag] && TIPS2[tag].text, `tip for ${tag}`);
    assert.ok(TIPS2[tag].text.length <= 110, `${tag}: tip fits the card`);
    assert.ok(TAG_TIPS[tag], `TAG_TIPS.${tag}`);
    assert.ok(TIP_ORDER2.includes(tag), `${tag} is in the tip order`);
  }
  for (const tag of ENEMY_TAGS) {
    assert.ok(TAG_SCRIPT2[tag], `radio line for ${tag}`);
    assert.deepEqual(TAG_SCRIPT2[tag].when, { k: 'met', tag });
  }
  // ADVANCED 9.3's eight
  for (const id of ['casters', 'marker', 'deploy', 'brambles', 'seared', 'rotted', 'patience', 'cover']) assert.ok(TIPS2[id], `9.3 tip ${id}`);
  for (const id of TIP_ORDER2) assert.ok(TABLE2[id], `table has ${id}`);
});

test('Chapter 2 tips: once each, the met tag\'s tip, the touch words; Chapter 1\'s engine unchanged by default', () => {
  const tips = createTips2();
  const shown = [];
  let now = 0;
  const step = (ctx) => { now += 31000; const t = tips.update({ sec: 60, ...ctx }, now); if (t) shown.push(t.id); return t; };
  assert.equal(step({ fitter: true, touch: true }).touch, TIPS2.casters.touch);
  assert.equal(step({ fitter: true }), null, 'casters only once');
  assert.equal(step({ met: new Set(['brambles']) }).id, 'brambles');
  assert.equal(step({ met: new Set(['brambles']) }), null);
  assert.equal(step({ goals: ['survive'] }).id, 'survive');
  assert.equal(step({ marker: true }).id, 'marker');
  assert.deepEqual(shown, ['casters', 'brambles', 'survive', 'marker']);
  // Chapter 1's createTips with no table: Chapter 1's tips only
  const c1 = createTips();
  assert.equal(c1.update({ sec: 60, met: new Set(['brambles']), fitter: true }, 40000), null);
  assert.ok(TIPS.supply && !TIPS.brambles);
});

test('deepContext reads the commander\'s Deep units, enemy delayed hits and met tags from the game', () => {
  const g = {
    players: [{ team: 0 }, { team: 1 }],
    ents: [{ id: 1, owner: 0, t: 'f_fitter' }, { id: 2, owner: 0, t: 'f_breaker' }, { id: 3, owner: 1, t: 'l_lode', x: 0, y: 0 }],
    hits: [{ owner: 1 }],
  };
  const c = deepContext(g, 0, { met: new Set(['cover']), goals: ['destroy', 'casters'] });
  assert.deepEqual([c.fitter, c.breaker, c.jackrig, c.dock, c.marker, c.gloriole], [true, true, false, false, true, true]);
  assert.deepEqual(c.goals, ['destroy']);
  assert.ok(c.met.has('cover'));
  assert.equal(deepContext(g, 0, { visible: () => false }).gloriole, false);
  assert.equal(deepContext(g, 0, { visible: () => false }).marker, false, 'a marker out of sight is not shown (C3 review)');
});
