// Chapter 2's star map, the wheel (docs/CHAPTER2.md 10.1, 10.2, 11.5 starmap2): the layout at phone and tablet
// sizes (every system a 44 px tap target, labels inside the canvas and clear of each other and of every disc, short
// labels when the wheel is small), hit testing and the arrow keys, the enemy-phase captions, and the views the sheets
// draw (computed once per state change). Pure parts only: no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wheelLayout, hitTest, stepToward, enemySteps2, displayState2, tokenBox, lampBox, HIT_R, approxWidth, strikeGeom, segHitsBox, SITE_ICON2 } from '../src/client/starmap2.js';
import { SITE_DRAWINGS } from '../src/client/portraits.js';
import { strikeLabelAt } from '../src/client/starmap.js';
import {
  createViews2, chipsView2, voicesView2, workshopView2, ordersView2, cardView2, infoView2, endingsView2, voiceSheet2,
  hearingView2, requestPins, requestsView2, detachView2, detachActs2, whyView2,
} from '../src/client/campaign2-flow.js';
import { REQUEST_TITLES, REQUEST_TERMS, ORDERS2, RESULTS2, WHY2, fill } from '../src/campaign/ch2/story.js';
import * as R from '../src/campaign/ch2/rules.js';
import { buildBattle, fixtureState2 } from '../src/campaign/ch2/setup.js';
import { SYSTEMS, SYSTEM_IDS, LINE, CAPITALS, NEIGHBOURS, SITES } from '../src/campaign/ch2/map.js';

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

test('the enemy phase says what each strike did: beaten, held, fallen, lost in battle, called off (C4 review)', () => {
  const at = (outcome, extra = {}) => enemySteps2([{ step: 2, k: 'strike', power: 'T', src: 'chalk', tgt: 'plumb', S: 2, outcome, ...extra }])[0].text;
  const texts = {
    beaten: at('beaten'), held: at('held', { gar: 1 }), fallen: at('fallen'), lost: at('lost'), cancelled: at('cancelled'),
  };
  for (const [k, t] of Object.entries(texts)) assert.match(t, /Chalk Sound/, `${k} names the source`), assert.match(t, /Plumb Station/, `${k} names the target`);
  assert.doesNotMatch(texts.beaten, /\b(hits|took|fell)\b/, 'a beaten strike never reads as a hit');
  assert.match(texts.beaten, /beat off/);
  assert.match(texts.held, /held.*Garrison 1/);
  assert.match(texts.fallen, /took/);
  assert.match(texts.lost, /lost in battle/);
  assert.match(texts.cancelled, /called off/);
  assert.equal(new Set(Object.values(texts)).size, 5, 'five different captions');
  // the skipped announcement is about next turn
  const sk = enemySteps2([{ step: 4, k: 'skipped', sys: 'plumb' }]);
  assert.match(sk[0].text, /next turn/);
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
  assert.match(jr.confirm, /You can build Jackrigs from the next battle\. 2 arrive pre-placed in the first battle with nothing else new to teach\./);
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
  assert.equal(cv.fields, 'Their field units: unknown (fly Recon to see them).');
  // before Recon opens the card says when it does (C8 review: "fly Recon" showed from turn 1)
  const early = { ...s, turn: R.RULES.reconFrom - 1 };
  assert.equal(cardView2(early, op, buildBattle(early, op).card).fields, `Their field units: unknown (Recon opens on turn ${R.RULES.reconFrom}).`);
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

test('no label sits on a strike\'s arrow or its S box, for every possible strike at every size (C4 review)', () => {
  const crossings = {};
  for (const [name, w, h] of SIZES) {
    crossings[name] = [];
    for (const tgt of SYSTEM_IDS) {
      if (tgt === CAPITALS.P) continue;
      for (const src of NEIGHBOURS[tgt]) {
        const L = wheelLayout(w, h, { strikes: [[src, tgt]] });
        const k = strikeGeom(L.pos, L.r, src, tgt);
        for (const id of SYSTEM_IDS) {
          const b = L.labels[id];
          assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h, `${name}: ${id}'s label inside with a strike ${src}->${tgt}`);
          if (overlap(k.box, b) || segHitsBox(k.seg, b, 1)) crossings[name].push(`${src}->${tgt} over ${id}`);
        }
        // the positions never move with a strike (taps and the arrow keys stay where they were)
        assert.deepEqual(L.pos, wheelLayout(w, h).pos);
      }
    }
  }
  for (const [name] of SIZES) {
    // the phone on its side with the card docked leaves a 322 px wheel: First Light's corner cannot always clear an
    // arrow that runs past it (5 of 50 strikes); every other size is clear
    const allowed = name === 'phone landscape 844, card open' ? 5 : 0;
    assert.ok(crossings[name].length <= allowed, `${name}: ${crossings[name].join('; ')}`);
  }
});

test('segHitsBox: a segment through, beside and ending short of a box', () => {
  const b = { x: 10, y: 10, w: 10, h: 10 };
  assert.ok(segHitsBox([0, 15, 30, 15], b));
  assert.ok(!segHitsBox([0, 0, 30, 0], b));
  assert.ok(!segHitsBox([0, 15, 8, 15], b));
  assert.ok(segHitsBox([0, 15, 9, 15], b, 1));
  assert.ok(segHitsBox([12, 12, 14, 14], b), 'inside');
});

test('Strand\'s Detachment waits for its introduction; the Landing\'s card lists Patience and the Detachment (C4 review)', async () => {
  const C2 = await import('../src/client/campaign2-flow.js');
  const { newCampaign2 } = await import('../src/campaign/ch2/rules.js');
  const { canonLegacy } = await import('../src/campaign/ch2/legacy.js');
  let s = C2.toOrders2(C2.afterProving(newCampaign2(5, { legacy: canonLegacy('watch') }), { won: true }).state);
  assert.equal(s.turn, 1);
  assert.ok(s.detachment.have, 'Strand is on the board from turn 1 (Wren saved)');
  assert.ok(!C2.detachmentKnown(s), 'but not introduced yet');
  const rows = (st) => Object.entries(C2.createViews2().of(st).cards).flatMap(([sys, { m, card }]) => C2.cardView2(st, { op: m.op, sys }, card).rows.map((r) => r.k));
  assert.ok(!rows(s).includes('join'), 'no Join toggle before his beat');
  assert.deepEqual(C2.tokenLines2(s, CAPITALS.P), []);
  const met = { ...s, seen: { ...s.seen, beats: [...s.seen.beats, 'column'] } };
  assert.ok(C2.detachmentKnown(met));
  assert.ok(rows(met).includes('join'), 'the Join toggle once he is introduced');
  assert.match(C2.tokenLines2(met, CAPITALS.P).join(' '), /Strand's Detachment is here/);
  const st = fixtureState2({ turn: 8, patience: 1 });
  st.patience = { ...st.patience, have: true, hull: 80, dock: 0 };
  const info = C2.infoView2(st, CAPITALS.P, R.mapIntel(st));
  assert.ok(info.lines.some((l) => /Patience is moored here: hull 80 %/.test(l)), info.lines.join(' | '));
  assert.ok(info.lines.some((l) => /Strand's Detachment/.test(l)), 'a fixture past turn 7 knows him');
  st.patience.dock = 2;
  assert.match(C2.tokenLines2(st, CAPITALS.P)[0], /in dock here: 2 more turns/);
});

test('the wheel slides up above a phone\'s bottom sheet so the selected system stays in view (C4 review)', async () => {
  const { shiftLayout, sheetShift } = await import('../src/client/starmap2.js');
  const L = wheelLayout(360, 570);
  const top = 300; // a sheet over the lower half
  for (const id of SYSTEM_IDS) {
    const d = sheetShift(L, id, top);
    const S = shiftLayout(L, d);
    const lb = S.labels[id];
    assert.ok(S.pos[id][1] + S.r <= top - 8, `${id}: its disc above the sheet`);
    assert.ok(lb.y + lb.h <= top, `${id}: its label above the sheet`);
    if (L.pos[id][1] + L.r + 40 < top) assert.equal(d, 0, `${id} is already clear: no slide`);
    assert.equal(S.pos[id][0], L.pos[id][0]);
  }
  assert.equal(shiftLayout(L, 0), L);
});

test('token name tags stay inside the canvas and clear of every label, disc and lamp', async () => {
  const { tokenLabelBox } = await import('../src/client/starmap2.js');
  for (const [name, w, h] of SIZES) {
    const L = wheelLayout(w, h);
    const p = tokenBox(L, CAPITALS.P, { prefer: 'right', w, h });
    const d = tokenBox(L, CAPITALS.P, { prefer: 'left', taken: [p], w, h });
    const taken = [p, d];
    for (const tw of [approxWidth('Patience · 100 %', 10) + 6, approxWidth('Strand', 10) + 6]) {
      const b = tokenLabelBox(L, p, tw, { taken, w, h });
      if (!b) continue; // no room: the Landing's card lists it
      taken.push(b);
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h, `${name}: inside`);
      for (const id of SYSTEM_IDS) assert.ok(!overlap(b, L.labels[id]), `${name}: over ${id}'s label`);
      assert.ok(!overlap(b, p) && !overlap(b, d), `${name}: clear of the tokens`);
    }
  }
});

test('every Chapter 2 site has its own icon for the wide-screen operations list (C5)', () => {
  for (const site of Object.keys(SITES)) assert.ok(SITE_DRAWINGS.includes(SITE_ICON2[site]), `${site}: ${SITE_ICON2[site]}`);
  for (const id of SYSTEM_IDS) assert.ok(SITE_ICON2[SYSTEMS[id].site], id);
});

test('C6: the Detachment in the Orders sheet: where it stands, orders grouped Take, Raid, March, Rest with results printed; the same orders on a system\'s card', () => {
  const s = { ...fixtureState2({ turn: 8, hold: ['cullet', 'plumb'], seed: 1 }), phase: 'orders' };
  const d = detachView2(s);
  assert.equal(d.at, 'landing');
  assert.ok(d.status.includes(SYSTEMS.landing.name));
  const order = ['take', 'raid', 'move', 'rest'];
  const groups = d.items.map((it) => it.group);
  assert.deepEqual(groups, [...groups].sort((a, b) => order.indexOf(a) - order.indexOf(b)), 'grouped in order');
  for (const g of new Set(groups)) assert.ok(ORDERS2.detachGroups[g], g);
  for (const it of d.items) {
    const out = R.detachOutcome(s, it.act.order, it.act.sys);
    if (it.blocked) assert.ok((out.blocked === 'band' && out.band >= 3 && it.group === 'raid') || (out.blocked === 'request' && it.group === 'take'), it.label);
    else assert.equal(out.blocked, null, it.label);
    assert.equal(it.sys, it.act.sys);
    if (it.group === 'take' || it.group === 'raid') assert.match(it.note, /Favourable|Even/);
  }
  assert.deepEqual(d.items.filter((it) => it.group === 'move').map((it) => it.sys).sort(), Object.keys(R.detachReach(s)).sort());
  assert.ok(d.items.some((it) => it.group === 'rest' && it.sys === 'landing'), 'rest where it stands');
  const row = ordersView2(s, d).rows.find((r) => r.id === 'detach');
  assert.equal(row.status, d.status);
  assert.equal(row.items, d.items);
  // Rest elsewhere is listed only where it meets Hale's quiet word (C6 review: every march target twice was 13-15 buttons)
  assert.deepEqual(detachActs2(d, 'cullet').map((it) => it.group).sort(), ['move']);
  assert.deepEqual(d.items.filter((it) => it.group === 'rest').map((it) => it.sys), ['landing']);
  assert.deepEqual(detachActs2(d, 'gall'), []);
  // a march names the battles it could join from there (maps of 4 or more starts only)
  const late = { ...fixtureState2({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', strandAt: 'cullet' }), phase: 'orders' };
  const toGall = detachView2(late).items.find((it) => it.group === 'move' && it.sys === 'gall');
  assert.ok(toGall && toGall.note.includes(SYSTEMS.ladder.name) && toGall.note.includes(SYSTEMS.crown.name), toGall && toGall.note);
  // resting or ordered: the row says so and offers nothing
  const resting = { ...s, detachment: { ...s.detachment, rest: 1 } };
  const rd = detachView2(resting);
  assert.equal(rd.items.length, 0);
  assert.ok(rd.blocked && rd.status.includes('resting'));
  const ordered = { ...s, detachment: { ...s.detachment, turn: s.turn } };
  assert.equal(detachView2(ordered).items.length, 0);
  // before its introduction there is no row (detachmentKnown)
  const t2 = { ...fixtureState2({ turn: 2 }), phase: 'orders' };
  assert.ok(!ordersView2(t2).rows.some((r) => r.id === 'detach'));
  for (const k of ['detachMove', 'detachBack']) assert.ok(RESULTS2[k], k);
});

test('C6 completeness: a Hard or Desperate target is listed disabled with its reason (5.8); the row says when Take and Raid open', () => {
  // (since C7's refit Hushwater reads Even for the militia kit here; Shardmere, next to a held Hushwater, Desperate)
  const hard = { ...fixtureState2({ turn: 10, hold: ['cullet', 'plumb', 'gall', 'chalk', 'hush'], lit: ['gall'], act: 2, level: 'hard', seed: 1 }), phase: 'orders' };
  assert.equal(R.detachOutcome(hard, 'raid', 'shardmere').band, 4, 'Shardmere reads Desperate for the militia kit on Hard');
  const d = detachView2(hard);
  const hush = d.items.filter((it) => it.sys === 'shardmere');
  assert.equal(hush.length, 1, 'one disabled entry per target');
  assert.equal(hush[0].group, 'raid');
  assert.ok(hush[0].blocked && hush[0].blocked.startsWith('Desperate') && !hush[0].blocked.includes('{'), hush[0].blocked);
  assert.deepEqual(detachActs2(d, 'shardmere'), hush, 'the system card shows it too');
  // before turn 7: Take and Raid are not offered, and the row says when they open
  const e0 = fixtureState2({ turn: 5, hold: ['cullet', 'plumb'] });
  const early = { ...e0, phase: 'orders', seen: { ...e0.seen, beats: [...e0.seen.beats, 'column'] } }; // after its beat
  const e = detachView2(early);
  assert.ok(!e.items.some((it) => it.group === 'take' || it.group === 'raid'));
  assert.equal(e.early, fill(ORDERS2.detachEarly, { turn: R.RULES.detachFrom }));
  assert.equal(ordersView2(early, e).rows.find((r) => r.id === 'detach').note, e.early);
  // held back a turn by the teaching order (flags.detachWait): "next turn"
  const wait = { ...early, turn: 9, flags: { ...early.flags, detachWait: true } };
  assert.equal(detachView2(wait).early, ORDERS2.detachNext);
  assert.equal(detachView2({ ...fixtureState2({ turn: 9, hold: ['cullet', 'plumb'] }), phase: 'orders' }).early, undefined);
});

test('C6 review: the Orders row prints a Take\'s trust cost, shows a request\'s system disabled, and joins only where a seat is free', () => {
  const base = (o = {}) => ({ ...fixtureState2({ turn: 9, hold: ['cullet', 'plumb', 'quill', 'gall', 'chalk'], lit: ['gall'], act: 2, strandAt: 'cullet', ...o }), phase: 'orders' });
  const s = base({ level: 'easy' });
  const take = detachView2(s).items.find((it) => it.group === 'take' && it.sys === 'spindle');
  assert.ok(take && !take.blocked && take.note.includes('Costs Burl\'s trust.'), take && take.note);
  // a Take of a system nobody speaks for, and every Raid, cost no trust
  for (const it of detachView2(s).items) if (it.group === 'raid') assert.ok(!/trust/.test(it.note || ''), it.label);
  // Burl's Hungry Walk asks you to fight for Spindlewood: listed under Take, disabled, saying who asked
  const hw = { ...s, requests: [{ id: 'hungry_walk', until: 11 }] };
  const items = detachView2(hw).items.filter((it) => it.sys === 'spindle' && (it.group === 'take' || it.group === 'raid'));
  assert.equal(items.length, 1);
  assert.equal(items[0].group, 'take');
  assert.match(items[0].blocked, /Burl/);
  // a target out of its reach is not listed (Take and Raid act next to its system or next to a march)
  const far = base({ strandAt: 'chalk' });
  assert.ok(!detachView2(far).items.some((it) => it.sys === 'spindle'));
  // a march's "can join" follows the card's Join rule: The Last Draw has no allied start left for it
  const h = { ...fixtureState2({ turn: 12, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'], board: 'charter', act: 3 }), phase: 'orders' };
  for (const it of detachView2(h).items.filter((x) => x.group === 'move')) assert.ok(!it.note.includes(SYSTEMS.crown.name), it.note);
  // the Take turn's status says it cannot join now or next turn
  const t = R.applyFree(s, { a: 'detach', order: 'take', sys: 'spindle' }).state;
  assert.match(detachView2(t).status, /No joining this turn/);
});

test('C6: requests are cards with ask, deadline, reward, penalty and a Go to target', () => {
  for (const id of Object.keys(REQUEST_TITLES)) {
    const t = REQUEST_TERMS[id];
    assert.ok(t && t.ask && t.reward && t.penalty, id);
  }
  const s = { ...fixtureState2({ turn: 9, hold: ['cullet', 'plumb', 'gall'], lit: ['gall'] }), phase: 'orders' };
  s.requests = [{ id: 'plumb', until: 9 }, { id: 'survey', until: 11 }, { id: 'quiet_word', until: 10 }];
  const v = requestsView2(s);
  assert.deepEqual(v.map((r) => r.id), ['plumb', 'survey', 'quiet_word']);
  const pins = requestPins(s);
  for (const r of v) {
    assert.ok(r.title && r.ask && r.reward && r.penalty && r.until);
    for (const id of r.sys) assert.ok(pins[id].includes(r.id));
    assert.equal(r.go, r.sys[0] || null);
  }
  assert.equal(v[0].until, ORDERS2.lastTurn, 'its last turn');
  assert.ok(v[0].last);
  assert.equal(v[1].go, 'gall', 'the lit lamp');
  assert.equal(v[2].go, 'ladder');
  assert.deepEqual(ordersView2(s).requests, v);
});

test('C6: the enemy phase replays the Detachment falling back', () => {
  const st = fixtureState2({ turn: 8, hold: ['cullet', 'plumb'], strandAt: 'cullet' });
  const ev = [{ step: 3, k: 'detachBack', sys: 'cullet', from: 'gall' }, { step: 3, k: 'drawPips', pace: 1, pips: 1 }];
  assert.equal(displayState2(st, ev, -1).state.detachment.at, 'gall');
  assert.equal(displayState2(st, ev, 0).state.detachment.at, 'cullet');
  assert.deepEqual(enemySteps2(ev).map((x) => x.sys), ['cullet']);
  // exact replay (BACKLOG C4 note): a hit clamped at Garrison 0 shows its pre-hit Garrison; a fallen system's cut-offs
  // are undone with it
  const h = fixtureState2({ turn: 8, hold: ['cullet', 'plumb'] });
  h.sys.plumb.gar = 0;
  const hev = [{ step: 2, k: 'strike', power: 'B', src: 'chalk', tgt: 'plumb', S: 1, outcome: 'held', gar: 0, before: 1 }, { step: 3, k: 'drawPips', pace: 1, pips: 1 }];
  assert.equal(displayState2(h, hev, -1).state.sys.plumb.gar, 1);
  const c = fixtureState2({ turn: 8, hold: ['plumb', 'cullet', 'quill'] });
  c.sys.cullet.owner = 'T';
  const cev = [{ step: 2, k: 'strike', power: 'T', src: 'gall', tgt: 'cullet', S: 2, outcome: 'fallen', cut: ['quill'] }, { step: 3, k: 'drawPips', pace: 1, pips: 1 }];
  assert.ok(!displayState2(c, cev, -1).cut.has('quill'), 'before the strike: in supply');
  assert.ok(displayState2(c, cev, 0).cut.has('quill'), 'after: cut off');
});

test('C6: the target card\'s Why? list: your kit by modifier, each ally (counted in the verdict) under it, every enemy seat beside; every modifier named', () => {
  const s = { ...fixtureState2({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', strandAt: 'gall' }), phase: 'orders' };
  const card = buildBattle(s, { op: 'assault', sys: 'crown', join: true }).card;
  const w = whyView2(card);
  // rounded to 50 like the card's verdict header (C6 review)
  assert.equal(w.you.strength, card.verdict.you);
  assert.equal(w.them.strength, card.verdict.them);
  assert.equal(w.allies.length, card.allies.length);
  assert.ok(w.allies.some((a) => a.title === 'Strand\'s Detachment'));
  const n = w.you.rows.length + w.them.rows.length + w.allies.reduce((k, a) => k + a.rows.length, 0);
  assert.equal(n, card.why.length, 'every modifier in one column');
  // every modifier source a battle can carry has a label
  for (const row of ['quill', 'gall', 'plumb', 'ladder', 'hush', 'crown']) {
    for (const op of R.legalOps(s).filter((o) => o.sys === row && ['assault', 'relieve', 'walk', 'defend', 'hold'].includes(o.op))) {
      for (const m of buildBattle(s, { op: op.op, sys: op.sys }).card.why) assert.ok(WHY2.src[m.src], `${row}: ${m.src}`);
    }
  }
});

test('C6: the Workshop\'s Helps line: the largest change first, with its size, at most two battles named', () => {
  const s = { ...fixtureState2({ turn: 9, hold: ['cullet', 'plumb'], seed: 1 }), phase: 'orders' };
  const rows = R.workshopRows(s).map((r) => ({ ...r, helps: [
    { op: 'assault', sys: 'quill', from: 'Hard', to: 'Even', gain: 100, drop: 0 }, { op: 'assault', sys: 'gall', from: 'Even', to: 'Favourable', gain: 300, drop: 50 },
    { op: 'assault', sys: 'hush', from: 'Hard', to: 'Even', gain: 50, drop: 0 }] }));
  const w = workshopView2(s, rows);
  const it = w.items.find((x) => x.helps);
  assert.ok(it.helps.includes('+100') && it.helps.includes('1 more'), it.helps);
  const real = R.workshopRows(s);
  for (const r of real) for (let i = 1; i < r.helps.length; i++) assert.ok(r.helps[i - 1].gain + r.helps[i - 1].drop >= r.helps[i].gain + r.helps[i].drop, r.id);
});

test('C8: each enemy-phase step carries its burst (red when a strike takes a system, green when it is held, gold on a Draw level) and a live strike its streak from the source', () => {
  const steps = enemySteps2([
    { step: 2, k: 'strike', power: 'T', src: 'gall', tgt: 'cullet', S: 2, outcome: 'fallen' },
    { step: 2, k: 'strike', power: 'L', src: 'chalk', tgt: 'plumb', S: 1, outcome: 'held', gar: 2 },
    { step: 2, k: 'strike', power: 'L', src: 'chalk', tgt: 'plumb', S: 1, outcome: 'cancelled' },
    { step: 3, k: 'drawLevel', level: 2 },
  ]);
  assert.equal(steps.length, 4);
  const [fall, held, off, draw] = steps;
  assert.ok(fall.burst[0] > 200 && fall.burst[1] < 120, 'red');
  assert.ok(held.burst[1] > 200 && held.burst[0] < 150, 'green');
  assert.equal(fall.from, 'gall');
  assert.equal(held.from, 'chalk');
  assert.equal(off.from, null, 'a cancelled strike has no streak');
  assert.ok(draw.flicker && draw.burst, 'the Draw level bursts at the Crown');
  for (const s of steps) assert.ok(Array.isArray(s.burst) && s.burst.length === 3);
});

test('C8 review: a result step\'s burst follows its outcome (a lost battle, a purge or a power turning hostile red), and your own news is captioned "Meanwhile", not as an enemy move', () => {
  const steps = enemySteps2([
    { k: 'result', sys: 'gall', won: false, fought: true },
    { k: 'purged' },
    { k: 'hostile', power: 'L' },
    { k: 'reserve', why: 'depot', added: 0 },
    { k: 'held', sys: 'cullet', gar: 2 },
  ]);
  const red = (b) => b[0] > 200 && b[1] < 120;
  assert.equal(steps.length, 5);
  const [lost, purged, hostile, reserve, held] = steps;
  assert.ok(red(lost.burst) && red(purged.burst) && red(hostile.burst), 'red');
  assert.ok(held.burst[1] > 200 && held.burst[0] < 150, 'green');
  assert.equal(reserve.own, true);
  assert.ok(!lost.own && !purged.own && !hostile.own);
  assert.match(reserve.text, /No room for another Reserve/);
});
