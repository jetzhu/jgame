// Chapter 2's star map, the wheel (docs/CHAPTER2.md 10.1, 10.2, 11.5 starmap2): the layout at phone and tablet
// sizes (every system a 44 px tap target, labels inside the canvas and clear of each other and of every disc, short
// labels when the wheel is small), hit testing and the arrow keys, the enemy-phase captions, and the views the sheets
// draw (computed once per state change). Pure parts only: no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wheelLayout, hitTest, stepToward, enemySteps2, displayState2, tokenBox, lampBox, HIT_R, approxWidth } from '../src/client/starmap2.js';
import { strikeLabelAt } from '../src/client/starmap.js';
import {
  createViews2, chipsView2, voicesView2, workshopView2, ordersView2, cardView2, infoView2, endingsView2, voiceSheet2,
  hearingView2, requestPins,
} from '../src/client/campaign2-flow.js';
import * as R from '../src/campaign/ch2/rules.js';
import { buildBattle, fixtureState2 } from '../src/campaign/ch2/setup.js';
import { SYSTEMS, SYSTEM_IDS, LINE, CAPITALS } from '../src/campaign/ch2/map.js';

// the canvas each screen leaves the wheel (header, Voices row and footer taken off; the iPad's portrait column beside
// the 360 px card; a phone on its side with the left column and the docked card)
const SIZES = [
  ['phone portrait 360', 360, 570], ['phone portrait 412', 412, 640], ['iPad portrait 768 (column)', 408, 860],
  ['phone landscape 844, card open', 322, 374], ['phone landscape 844', 668, 374], ['iPad landscape', 820, 656], ['desktop', 1000, 700],
];
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('every system is a 44 px tap target at phone and tablet sizes: centres at least 2 x 22 px apart, inside the canvas', () => {
  for (const [name, w, h] of SIZES) {
    const L = wheelLayout(w, h);
    assert.ok(L.hitR >= 22 && HIT_R >= 22);
    for (let i = 0; i < SYSTEM_IDS.length; i++) {
      const [x, y] = L.pos[SYSTEM_IDS[i]];
      assert.ok(x - L.r >= 0 && y - L.r >= 0 && x + L.r <= w && y + L.r <= h, `${name}: ${SYSTEM_IDS[i]}'s disc inside`);
      for (let j = i + 1; j < SYSTEM_IDS.length; j++) {
        const [u, v] = L.pos[SYSTEM_IDS[j]];
        assert.ok(Math.hypot(x - u, y - v) >= 2 * L.hitR, `${name}: ${SYSTEM_IDS[i]} and ${SYSTEM_IDS[j]} ${Math.hypot(x - u, y - v).toFixed(1)} px apart`);
      }
    }
  }
});

test('labels sit inside the canvas, clear of each other and of every other disc; short forms when the wheel is small (4.3, 10.2)', () => {
  for (const [name, w, h] of SIZES) {
    const L = wheelLayout(w, h);
    const boxes = SYSTEM_IDS.map((id) => L.labels[id]);
    for (const [k, b] of boxes.entries()) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h, `${name}: ${SYSTEM_IDS[k]}'s label inside the canvas`);
      for (let j = k + 1; j < boxes.length; j++) assert.ok(!overlap(b, boxes[j]), `${name}: ${SYSTEM_IDS[k]} and ${SYSTEM_IDS[j]} labels overlap`);
      for (const id of SYSTEM_IDS) {
        if (id === SYSTEM_IDS[k]) continue;
        const [x, y] = L.pos[id];
        assert.ok(!overlap(b, { x: x - L.r, y: y - L.r, w: 2 * L.r, h: 2 * L.r }), `${name}: ${SYSTEM_IDS[k]}'s label over ${id}`);
      }
    }
    const small = L.side < 560;
    for (const id of SYSTEM_IDS) assert.equal(L.labels[id].text, small ? SYSTEMS[id].short : SYSTEMS[id].name, `${name}: ${id}'s label form`);
  }
  // the 360 px portrait wheel is about 10.2's size: the outer ring near 150 px from the Crown
  const L = wheelLayout(360, 570);
  const far = Math.max(...SYSTEM_IDS.map((id) => Math.hypot(L.pos[id][0] - L.center[0], L.pos[id][1] - L.center[1])));
  assert.ok(far > 130 && far < 175, `outer ring ${far}`);
  // a wider measure (a real font) still fits at 360 px
  const W = wheelLayout(360, 570, { measure: (t) => approxWidth(t, 13) });
  for (const id of SYSTEM_IDS) assert.ok(W.labels[id].x >= 0 && W.labels[id].x + W.labels[id].w <= 360);
});

test('a tap picks the nearest system within 22 px, nothing outside; arrow keys step to the neighbour in that direction', () => {
  const L = wheelLayout(360, 570);
  const [x, y] = L.pos.gall;
  assert.equal(hitTest(L, x + 15, y - 10), 'gall');
  // 23 px out from Gall Barrow, in a direction with no other system near: nothing
  const free = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [x + 23 * Math.cos(i * Math.PI / 4), y + 23 * Math.sin(i * Math.PI / 4)])
    .find(([px, py]) => SYSTEM_IDS.every((id) => id === 'gall' || Math.hypot(L.pos[id][0] - px, L.pos[id][1] - py) > 22));
  assert.ok(free);
  assert.equal(hitTest(L, free[0], free[1]), null);
  assert.equal(hitTest(L, 2, 2), null);
  assert.equal(stepToward(L, 'landing', 1, 0) !== 'landing', true);
  const right = stepToward(L, 'crown', 1, 0);
  assert.ok(L.pos[right][0] > L.pos.crown[0] && Math.abs(L.pos[right][1] - L.pos.crown[1]) < L.pos[right][0] - L.pos.crown[0], `${right} is to the right`);
  assert.equal(stepToward(L, 'landing', -1, 0), 'landing', 'nothing to the left of the Landing');
});

test('the enemy phase: one caption per step with a line, the lamp flicker on a Draw level, strikes named by system', () => {
  const steps = enemySteps2([{ step: 2, k: 'strike', power: 'T', src: 'gall', tgt: 'cullet', S: 2 }, { step: 3, k: 'drawPips', pace: 2, pips: 5 }, { step: 3, k: 'drawLevel', level: 1 }]);
  assert.equal(steps.length, 2);
  assert.match(steps[0].text, /Gall Barrow.*Cullet Pit/);
  assert.equal(steps[0].sys, 'cullet');
  assert.ok(steps[1].flicker && /level 1/.test(steps[1].text));
});

test('labels clear the relay lamps; Patience and the Detachment sit beside their disc clear of every label, disc and lamp; a strike\'s S label sits by its arrow (C4 completeness)', () => {
  const overlap2 = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const [name, w, h] of SIZES) {
    const L = wheelLayout(w, h);
    for (const id of SYSTEM_IDS) for (const r of LINE) assert.ok(!overlap2(L.labels[id], lampBox(L.pos[r], L.r)), `${name}: ${id}'s label over ${r}'s lamp`);
    const p = tokenBox(L, CAPITALS.P, { prefer: 'right', w, h });
    // the Detachment at the Landing too (its usual start) and at a relay
    for (const at of [CAPITALS.P, 'gall', 'plumb']) {
      const d = tokenBox(L, at, { prefer: 'left', taken: at === CAPITALS.P ? [p] : [], w, h });
      for (const b of at === CAPITALS.P ? [p, d] : [d]) {
        assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h, `${name}: token inside`);
        for (const id of SYSTEM_IDS) {
          assert.ok(!overlap2(b, L.labels[id]), `${name}: a token at ${at} over ${id}'s label`);
          assert.ok(!overlap2(b, { x: L.pos[id][0] - L.r, y: L.pos[id][1] - L.r, w: 2 * L.r, h: 2 * L.r }), `${name}: a token at ${at} over ${id}'s disc`);
        }
      }
      if (at === CAPITALS.P) assert.ok(!overlap2(p, d), `${name}: Patience and the Detachment apart`);
    }
    // the S label is placed with its own 24 px box (the canvas width there put it far off the arrow)
    const [lx, ly] = strikeLabelAt(L.pos.chalk, L.pos.plumb, 24, L.r);
    const mx = (L.pos.chalk[0] + L.pos.plumb[0]) / 2, my = (L.pos.chalk[1] + L.pos.plumb[1]) / 2;
    assert.ok(Math.hypot(lx - mx, ly - my) < 40, `${name}: S label ${Math.hypot(lx - mx, ly - my).toFixed(0)} px from its arrow`);
  }
});

test('the enemy phase replays on the wheel step by step (displayState2): fallen and held strikes, the Draw level, the announced strike hidden until the end', () => {
  const st = fixtureState2({ turn: 8, hold: ['cullet', 'plumb', 'gall'], draw: 2 });
  st.sys.cullet.owner = 'T'; st.sys.plumb.gar = 1;
  st.pending.strikes = [{ power: 'T', src: 'quill', tgt: 'gall', S: 2 }];
  const ev = [
    { step: 2, k: 'strike', power: 'T', src: 'quill', tgt: 'cullet', S: 2, outcome: 'fallen' },
    { step: 2, k: 'strike', power: 'L', src: 'hush', tgt: 'plumb', S: 1, outcome: 'held', gar: 1 },
    { step: 3, k: 'drawPips', pace: 2, pips: 1 }, { step: 3, k: 'drawLevel', level: 2 },
    { step: 4, k: 'announce', power: 'T', src: 'quill', tgt: 'gall', S: 2 },
  ];
  const steps = enemySteps2(ev);
  assert.deepEqual(steps.map((x) => x.j), [0, 1, 3]);
  const before = displayState2(st, ev, -1);
  assert.equal(before.state.sys.cullet.owner, 'P');
  assert.equal(before.state.sys.plumb.gar, 2);
  assert.equal(before.state.draw.level, 1);
  assert.ok(before.hideStrikes);
  const one = displayState2(st, ev, 0);
  assert.equal(one.state.sys.cullet.owner, 'T');
  assert.equal(one.state.sys.plumb.gar, 2);
  const three = displayState2(st, ev, 3);
  assert.equal(three.state.draw.level, 2);
  assert.ok(three.hideStrikes, 'the announcement shows only once the phase has played');
  const all = displayState2(st, ev, Infinity);
  assert.equal(all.state, st);
  assert.ok(!all.hideStrikes);
  assert.equal(st.sys.cullet.owner, 'T', 'the real state is never touched');
});

const mid = () => {
  const st = fixtureState2({ turn: 8, hold: ['cullet', 'plumb'], lit: ['gall'], draw: 1, patience: 75, strikes: [{ power: 'L', src: 'chalk', tgt: 'plumb', S: 2 }] });
  st.voices.burl.spoke = true; st.voices.burl.trust = 1; st.voices.orune.spoke = true;
  return st;
};

test('star-map views are computed once per state change, never per frame or hover (BACKLOG: mapIntel, workshopRows)', () => {
  const n = { intel: 0, legal: 0, workshop: 0, cards: 0 };
  const count = (k, f) => (s) => { n[k]++; return f(s); };
  const views = createViews2({ intel: count('intel', R.mapIntel), legal: count('legal', R.legalOps), workshop: count('workshop', R.workshopRows), cards: count('cards', (s) => ({ s })) });
  const s1 = mid();
  for (let i = 0; i < 30; i++) { const v = views.of(s1); void v.intel; void v.legal; void v.workshop; void v.cards; } // 30 frames
  assert.deepEqual(n, { intel: 1, legal: 1, workshop: 1, cards: 1 });
  const s2 = { ...s1 }; // a new state object: every view again, once
  for (let i = 0; i < 5; i++) { const v = views.of(s2); void v.intel; void v.workshop; }
  assert.equal(n.intel, 2);
  assert.equal(n.workshop, 2);
  assert.equal(n.legal, 1, 'a view not read is not computed');
});

test('the header: at most five chips (Turn, Favour or the road badge, Cores, Reserves, Draw); the Voices row rings and trust pips', () => {
  const s = mid();
  const chips = chipsView2(s);
  assert.ok(chips.length <= 5);
  assert.deepEqual(chips.map((c) => c.k), ['turn', 'favour', 'cores', 'reserves', 'draw']);
  const road = chipsView2({ ...s, board: 'mutiny' });
  assert.ok(road.some((c) => c.k === 'road') && !road.some((c) => c.k === 'favour'), 'after the Hearing the Favour chip is the road badge');
  const v = voicesView2(s);
  assert.deepEqual(v.map((x) => x.who), ['brask', 'burl', 'orune']);
  assert.equal(v[1].trust, 1);
  assert.equal(v[1].hostile, true);
  assert.equal(voicesView2(fixtureState2({ turn: 2 }))[2].trust, null, 'no trust pips before a voice has spoken');
  const sheet = voiceSheet2(s, 'burl');
  assert.ok(sheet.compact && sheet.compact.blocked, 'the Compact row says why it cannot be signed yet');
});

test('the Workshop sheet: the top line, one card per item with Helps, bought items folded into Done, the confirm line names the pre-placed pair', () => {
  const s = mid();
  const w = workshopView2(s, R.workshopRows(s));
  assert.match(w.top, /^Cores 2 · one purchase this turn$/);
  assert.match(w.done, /Field Fitters/);
  assert.ok(!w.items.some((x) => x.id === 'fitters'));
  const jr = w.items.find((x) => x.id === 'jackrigs');
  assert.match(jr.confirm, /Arrives next battle with 2 Jackrigs pre-placed\./);
  assert.ok(w.items.some((x) => x.helps && /→/.test(x.helps)), 'a Helps line with the band change');
  const bought = { ...s, workshop: { done: ['fitters', 'jackrigs'], boughtTurn: s.turn } };
  const w2 = workshopView2(bought, R.workshopRows(bought));
  assert.ok(w2.bought && /Jackrigs/.test(w2.done));
});

test('the Orders sheet: each row has a one-line effect; a row that cannot be used says why; requests list their voice', () => {
  const s = mid();
  const o = ordersView2(s);
  for (const r of o.rows) { assert.ok(r.label && r.effect, r.id); for (const it of r.items) assert.ok(it.act && it.act.a, `${r.id} item`); }
  assert.ok(o.rows.some((r) => r.id === 'workshop'));
  const recon = o.rows.find((r) => r.id === 'recon');
  assert.ok(recon && (recon.items.length || recon.blocked));
  const early = ordersView2({ ...fixtureState2({ turn: 1 }), phase: 'orders' });
  assert.ok(!early.rows.some((r) => r.id === 'workshop'), 'no Workshop before it opens');
});

test('the target card: Chapter 2 rows in the order of 10.2 (Patience with hull and risk, Join, research, Fields or Not flown); a blocked toggle says why', () => {
  const s = mid();
  const v = createViews2().of(s);
  const [sys, { m }] = Object.entries(v.cards)[0];
  const op = { op: m.op, sys };
  const cv = cardView2(s, op, buildBattle(s, op).card);
  const order = cv.rows.map((r) => r.k);
  assert.deepEqual(order, order.slice().sort((a, b) => ['patience', 'join'].indexOf(a) - ['patience', 'join'].indexOf(b)));
  const p = cv.rows.find((r) => r.k === 'patience');
  assert.ok(p && /Hull 75 %/.test(p.note), 'Patience\'s hull on her toggle');
  assert.equal(cv.fields, 'Fields: not flown.');
  for (const r of cv.rows) if (r.blocked) assert.ok(typeof r.blocked === 'string' && r.blocked.length > 4);
  const low = { ...s, patience: { ...s.patience, hull: 25 } };
  const lp = cardView2(low, op, buildBattle(low, op).card).rows.find((r) => r.k === 'patience');
  assert.ok(lp.blocked, 'below her flying hull the toggle is disabled with its reason');
});

test('the system card, the Endings sheet, request pins and the Hearing preview read from the rules', () => {
  const s = mid();
  const iv = R.mapIntel(s);
  const gall = infoView2(s, 'gall', iv);
  assert.equal(gall.badge, 'R1');
  assert.ok(gall.lines.some((l) => /Lamp lit/.test(l)));
  const e = endingsView2(s);
  assert.deepEqual(e.rows.map((r) => r.id), ['well', 'breaking', 'measure']);
  assert.match(e.rows[0].text, /Always open/);
  assert.ok(e.projection.length > 10);
  assert.deepEqual(requestPins({ ...s, requests: [{ id: 'plumb', until: 9 }] }), { plumb: ['plumb'] });
  const h = hearingView2({ ...s, voices: { ...s.voices, burl: { ...s.voices.burl, compact: true } } });
  const swear = h.buttons.find((b) => b.id === 'swear');
  assert.ok(swear.disabled && !swear.cost, 'a disabled button carries its reason, not a cost');
  const refuse = h.buttons.find((b) => b.id === 'refuse');
  assert.ok(!refuse.disabled && /proof/.test(refuse.cost), 'an enabled button says what it costs later');
});
