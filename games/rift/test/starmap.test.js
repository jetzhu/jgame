// Pure helpers of the campaign star map (src/client/starmap.js; docs/CAMPAIGN.md 3.4, 8.2, 8.3): view fitting,
// lane styles, arrow-key navigation, the advisor footer, and the enemy phase played backwards for its animation.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// starmap.js imports client modules that touch `document` when used (portraits, the HUD); a minimal stand-in is
// enough to import it, as in comms.test.js
const noop = new Proxy(function () {}, { get: () => noop, apply: () => noop, set: () => true });
globalThis.document ??= {
  getElementById: () => ({ dataset: {}, classList: { toggle() {}, add() {}, remove() {} } }),
  createElement: () => ({ width: 0, height: 0, getContext: () => noop, toDataURL: () => 'data:,' }),
};
const SM = await import('../src/client/starmap.js');
const R = await import('../src/campaign/rules.js');
const { SYSTEMS, SYSTEM_IDS, LANES } = await import('../src/campaign/map.js');
const { fixtureState } = await import('../src/campaign/setup.js');

/** a campaign after the tutorial, in the orders of turn 1 */
function turn1() {
  let s = R.finishTutorial(R.newCampaign(11), { skipped: true }).state;
  s = R.reportFor(s, []).state;
  return { ...s, phase: 'orders' };
}
/** win `op` this turn, then run the enemy phase: { state, events } */
function winAndEnemy(s, op) {
  s = R.launch(R.brief(s, op).state, op).state;
  s = R.applyResult(s, { won: true, ticks: 9000 }).state;
  return R.enemyPhase(s);
}

test('fitView puts the box inside the padded rectangle, centred, within the aspect and scale limits', () => {
  const rect = { x: 10, y: 20, w: 800, h: 400 };
  const pad = { l: 40, r: 40, t: 30, b: 50 };
  const tf = SM.fitView(SM.FULL_BOX, rect, pad, { aspect: 1.3 });
  const px = (x, y) => [tf.ox + x * tf.sx, tf.oy + y * tf.sy];
  for (const id of SYSTEM_IDS) {
    const [x, y] = px(SYSTEMS[id].x, SYSTEMS[id].y);
    assert.ok(x >= rect.x + pad.l - 1e-6 && x <= rect.x + rect.w - pad.r + 1e-6, `${id} x inside`);
    assert.ok(y >= rect.y + pad.t - 1e-6 && y <= rect.y + rect.h - pad.b + 1e-6, `${id} y inside`);
  }
  assert.ok(Math.max(tf.sx, tf.sy) / Math.min(tf.sx, tf.sy) <= 1.3 + 1e-9, 'aspect clamped');
  const [cx, cy] = px((SM.FULL_BOX.x0 + SM.FULL_BOX.x1) / 2, (SM.FULL_BOX.y0 + SM.FULL_BOX.y1) / 2);
  assert.ok(Math.abs(cx - (rect.x + pad.l + (rect.w - pad.l - pad.r) / 2)) < 1e-6 && Math.abs(cy - (rect.y + pad.t + (rect.h - pad.t - pad.b) / 2)) < 1e-6, 'centred');
  const square = SM.fitView(SM.FULL_BOX, rect, pad);
  assert.equal(square.sx, square.sy, 'aspect 1 keeps the chart undistorted');
  const capped = SM.fitView({ x0: 0, y0: 0, x1: 1, y1: 1 }, rect, pad, { aspect: 2, maxScale: 25 });
  assert.ok(Math.max(capped.sx, capped.sy) <= 25 + 1e-9, 'maxScale caps the zoom');
});

test('focusBox keeps the selected system, its neighbours and any strike touching them (phone sheet, 8.2)', () => {
  const s = fixtureState({ turn: 5, hold: ['tallow', 'cinder'], strikes: [{ src: 'pale', tgt: 'tallow', S: 2 }] });
  const fb = SM.focusBox(s, 'anchor');
  for (const id of ['anchor', 'cinder', 'pale', 'tallow']) assert.ok(fb.ids.includes(id), id);
  assert.equal(fb.x0, 6); assert.equal(fb.x1, 22);
  const far = SM.focusBox(s, 'deepbriar');
  assert.ok(!far.ids.includes('tallow'), 'a strike elsewhere is not in view');
  assert.deepEqual([...far.ids].sort(), ['deepbriar', 'gate', 'rootfall', 'shoal'].sort());
});

test('laneStyles: supplied lanes of one owner are solid and flow from the capital; the Pact corridor is dashed', () => {
  const s = turn1();
  const L = SM.laneStyles(s);
  assert.equal(L.length, LANES.length);
  const lane = (a, b) => L.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  assert.equal(lane('anchor', 'cinder').kind, 'plain', 'yours against theirs');
  assert.deepEqual([lane('rootfall', 'deepbriar').kind, lane('rootfall', 'deepbriar').from], ['supply', 'deepbriar']);
  assert.equal(lane('brink', 'rootfall').from, 'rootfall', 'dots run outward from Deepbriar');
  assert.deepEqual([lane('glass', 'chime').kind, lane('glass', 'chime').owner, lane('glass', 'chime').from], ['supply', 'L', 'chime']);
  assert.equal(lane('wren', 'sunder').kind, 'plain', 'Wren Hold blocks every search');
  // under the Pact, Tallow Drift is the Accord's: the lanes from your space into theirs are the corridor
  const t = fixtureState({ hold: ['cinder'], stance: 'pact' });
  const P = SM.laneStyles(t);
  const pl = (a, b) => P.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  assert.equal(pl('anchor', 'tallow').kind, 'corridor', 'under the Pact your lanes into Accord space are the corridor');
  assert.equal(pl('glass', 'chime').kind, 'corridor');
  assert.equal(pl('anchor', 'cinder').kind, 'supply');
  // after taking Tallow Drift: anchor–tallow is your supply line
  const n = fixtureState({ hold: ['tallow'] });
  assert.deepEqual([SM.laneStyles(n).find((l) => l.a === 'anchor' && l.b === 'tallow').kind, SM.laneStyles(n).find((l) => l.a === 'anchor' && l.b === 'tallow').from], ['supply', 'anchor']);
});

test('neighbourToward follows the arrow keys along lanes, and wrenTurnsLeft counts down to the fall', () => {
  assert.equal(SM.neighbourToward('anchor', 1, 0), 'pale');
  assert.equal(SM.neighbourToward('anchor', 0, -1), 'cinder');
  assert.equal(SM.neighbourToward('anchor', 0, 1), 'tallow');
  assert.equal(SM.neighbourToward('anchor', -1, 0), null, 'nothing to the west');
  assert.equal(SM.neighbourToward('gate', 1, 0), 'deepbriar');
  const s = turn1();
  assert.equal(SM.wrenTurnsLeft(s), 6);
  assert.equal(SM.wrenTurnsLeft({ ...s, turn: 6 }), 1);
  assert.equal(SM.wrenTurnsLeft({ ...s, flags: { ...s.flags, wren: 'saved' } }), null);
});

test('advisorLines: the start line on turn 1, a falling strike first, then the status lines that did not fit', () => {
  const s = turn1();
  const a = SM.advisorLines(s);
  assert.equal(a.length, 1);
  assert.equal(a[0][0], 'varga');
  assert.match(a[0][1], /Tallow Drift/);
  const f = fixtureState({ turn: 5, hold: ['tallow', 'cinder'], strikes: [{ src: 'pale', tgt: 'tallow', S: 2 }] });
  const b = SM.advisorLines(f, { more: [{ id: 'bloomSoon', sys: null, args: {} }, { id: 'nonsense', args: {} }] });
  assert.match(b[0][1], /^Tallow Drift will fall/);
  assert.equal(b.length, 2, 'the extra status line is appended; an unknown one is skipped');
  assert.equal(b[1][0], 'penn');
  f.sys.tallow.gar = 2; // posted Reserves: the strike holds
  assert.doesNotMatch(SM.advisorLines(f)[0][1], /will fall/);
});

test('the enemy phase plays backwards: steps, the state before each step, and captions from story text', () => {
  let s = turn1();
  const r = winAndEnemy(s, { op: 'assault', sys: 'tallow' });
  const r2 = winAndEnemy({ ...R.reportFor(r.state, r.events).state, phase: 'orders' }, { op: 'assault', sys: 'cinder' });
  s = r2.state; // turn 3, a strike announced at the end of turn 2
  const steps = SM.enemySteps(s, r2.events);
  assert.deepEqual(steps.map((x) => x.step), [1, 4], 'the result, then the announcement (an untaught Bloom pip is not a step)');
  const before = SM.displayState(s, r2.events, 0);
  assert.equal(before.state.sys.cinder.owner, 'T', 'Cinder Step is drawn as theirs until step 1 plays');
  assert.equal(before.hideStrikes, true);
  assert.equal(s.sys.cinder.owner, 'P', 'the real state is not touched');
  const mid = SM.displayState(s, r2.events, 1);
  assert.equal(mid.state.sys.cinder.owner, 'P');
  assert.equal(mid.hideStrikes, true, 'the strike arrow waits for its own step');
  const after = SM.displayState(s, r2.events, steps.length);
  assert.equal(after.state, s);
  assert.equal(after.hideStrikes, false);
  for (const st of steps) {
    const cap = SM.stepCaption(s, st);
    assert.ok(cap.length >= 1 && cap.length <= 2);
    for (const [sp, text] of cap) { assert.ok(sp); assert.doesNotMatch(text, /undefined|\{/); }
  }
  assert.match(SM.stepCaption(s, steps[0])[0][1], /Cinder Step is yours/);
  assert.match(SM.stepCaption(s, steps[1])[0][1], /Pods launching from/);
});

test('displayState undoes a fallen strike, a held strike, the Bloom and the Gathering', () => {
  const s = fixtureState({ turn: 7, hold: ['cinder', 'brink'], bloom: 2, gather: 2 });
  s.sys.tallow = { owner: 'T', F: 1, cmd: 1, doc: 'garrison', gar: 0 }; // fell this phase
  s.sys.cinder.gar = 1; // held, down from 2
  s.seen.beats.push('bloom1');
  const events = [
    { step: 2, k: 'strike', power: 'T', src: 'pale', tgt: 'tallow', S: 2, outcome: 'fallen', cut: [] },
    { step: 2, k: 'strike', power: 'T', src: 'pale', tgt: 'cinder', S: 1, outcome: 'held', gar: 1 },
    { step: 3, k: 'bloomLevel', level: 2 },
    { step: 3, k: 'gather', n: 2 },
  ];
  const d0 = SM.displayState(s, events, 0).state;
  assert.equal(d0.sys.tallow.owner, 'P');
  assert.equal(d0.sys.cinder.gar, 2);
  assert.deepEqual(d0.bloom, { level: 1, pips: 3 });
  assert.equal(d0.gather, 1);
  const d1 = SM.displayState(s, events, 1).state;
  assert.equal(d1.sys.tallow.owner, 'T');
  assert.equal(d1.bloom.level, 1, 'the clocks are step 3');
  assert.equal(SM.displayState(s, events, 2).state, s);
});

test('modParts writes a Why? row: ore, flux, workers, structures and units', () => {
  assert.equal(SM.modParts({ ore: 1200, workers: 8 }), '1,200 ore · 8 workers');
  assert.equal(SM.modParts({ pre: ['f_supply', 'f_barracks', 'f_turret', 'f_turret'] }), 'Habitat, Barracks, 2 Gun Turrets');
  assert.equal(SM.modParts({ units: [['f_rifle', 4], ['f_gren', 2]] }), '4 Riflemen, 2 Grenadiers');
  assert.equal(SM.modParts({ up: { w: 1, a: 1 } }), 'Weapons I, Armor I');
  assert.equal(SM.modParts({ tune: { first: 600 } }), '');
  // the difficulty row takes away (4.18)
  assert.equal(SM.modParts({ ore: -1250, flux: -60, units: [['t_skitter', -2], ['t_spitter', -1]], drop: ['t_spine', 't_spine'] }),
    '−1,250 ore · −60 flux · −2 Skitters, −1 Spitter · −2 Thorn Spines');
});

test('reportStatus drops a cut-off line that only repeats the systems the strike line already names', () => {
  const fell = { id: 'strikeFell', sys: 'cinder', args: { tgt: 'cinder', cut: ['brink', 'wren'] } };
  const own = { id: 'ownCutOff', sys: 'brink', args: { systems: ['brink', 'wren'] } };
  assert.deepEqual(SM.reportStatus([fell, own]), [fell]);
  const first = { ...own, args: { ...own.args, first: true } };
  assert.deepEqual(SM.reportStatus([fell, first]), [fell, first], 'the teaching sentence is kept');
  const other = { id: 'ownCutOff', sys: 'sunder', args: { systems: ['sunder'] } };
  assert.deepEqual(SM.reportStatus([fell, other]), [fell, other]);
  assert.deepEqual(SM.reportStatus([own]), [own]);
});

/** play a route through the controller's pure flow: [[op, sys, won]] -> the state and events of the last enemy phase */
async function route(steps) {
  const F = await import('../src/client/campaign-flow.js');
  let s = F.afterTutorial(R.newCampaign(42), { skipped: true }).state, n = null;
  for (const [op, sys, won] of steps) {
    s = F.toOrders(s);
    s = R.brief(s, { op, sys }).state;
    s = F.begin(s, s.battle, 'T').state;
    s = F.afterBattle(s, { won, ticks: 9000, keep: true }).state;
    n = F.nextTurn(s);
    s = F.currentReport(n.state, n.events).state;
  }
  return { state: s, events: n.events, report: s.report };
}

test('every enemy-phase step has a caption, and a defence won in person is told once', async () => {
  const r = await route([['assault', 'tallow', false], ['assault', 'cinder', true], ['relieve', 'wren', true], ['assault', 'brink', true], ['defend', 'cinder', true]]);
  assert.ok(r.events.some((e) => e.k === 'strike' && e.outcome === 'beaten'), 'the fixture has the beaten strike');
  assert.ok(r.events.some((e) => e.k === 'bloomPip' && !e.soon), 'and a quiet Bloom pip');
  const steps = SM.enemySteps(r.state, r.events);
  const caps = steps.map((st) => SM.stepCaption(r.state, st, r.events).map((l) => l[1]).join(' / '));
  assert.ok(caps.every(Boolean), `no empty caption: ${JSON.stringify(caps)}`);
  assert.equal(new Set(caps).size, caps.length, `no caption twice: ${JSON.stringify(caps)}`);
  assert.equal(caps.filter((c) => /Cinder Step holds/.test(c)).length, 1);
  // the merged events still play: the last step leaves the real state
  assert.equal(SM.displayState(r.state, r.events, steps.length).state, r.state);
});

test('the report: no Bloom level line under bloom1; strike1 draws its strike line above the beat', async () => {
  const b = { id: 'bloomLevel', sys: 'rootfall', args: { level: 1 } }, k = { id: 'strikeAnnounced', sys: 'cinder', args: {} };
  assert.deepEqual(SM.reportStatus([k, b], 'bloom1'), [k]);
  assert.deepEqual(SM.reportStatus([k, b], { k: 'beat', id: 'bloom1' }), [k]);
  assert.deepEqual(SM.reportStatus([k, b], 'contact'), [k, b]);
  const r = await route([['assault', 'tallow', true], ['assault', 'cinder', true]]);
  assert.equal(r.report.beat, 'strike1');
  const map = Object.create(SM.StarMap.prototype);
  map.state = r.state;
  map.report = r.report;
  const L = map.reportLines();
  assert.equal(L.first.length, 1, 'the strike line leads');
  assert.match(L.first[0].line[1], /Pods launching from/);
  assert.ok(!L.status.some((x) => /Pods launching from/.test(x.line[1])), 'and is not repeated below');
  assert.match(L.beat[0][1], /^A Garrison of/);
});

test('a strike label sits on its arrow, or off a lane too short for it, clear of both discs and above the lane', () => {
  const r = 22, w = 90;
  const [lx, ly] = SM.strikeLabelAt([0, 0], [400, 0], w, r);
  assert.equal(lx, 200);
  assert.ok(Math.abs(ly - 32) < 1e-9, 'a long lane: at the apex of the curve (8% of the lane to its side)');
  for (const [a, b] of [[[0, 0], [80, 10]], [[80, 10], [0, 0]], [[0, 0], [0, 70]], [[0, 0], [60, 60]]]) {
    const [x, y] = SM.strikeLabelAt(a, b, w, r);
    for (const [cx, cy] of [a, b]) { // the label box clears the disc: nearest point of the box to the centre
      const dx = Math.max(Math.abs(x - cx) - w / 2, 0), dy = Math.max(Math.abs(y - cy) - 9, 0);
      assert.ok(Math.hypot(dx, dy) >= r, `label at ${x},${y} touches the disc at ${cx},${cy}`);
    }
    assert.ok(y <= (a[1] + b[1]) / 2, 'on the upper side');
  }
});

test('spreadTags moves strike labels off each other and off system labels, along their own lane normal', () => {
  const r = 22, w = 84;
  const hit = (a, b) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);
  const box = (t) => ({ x0: t.x - t.w / 2, y0: t.y - 9, x1: t.x + t.w / 2, y1: t.y + 9 });
  // two close strikes on parallel short lanes: both labels start in the same place, above the lanes
  const tags = [[[0, 100], [70, 100]], [[10, 104], [80, 104]]].map(([a, b]) => {
    const [x, y] = SM.strikeLabelAt(a, b, w, r);
    return { x, y, w, text: '2 · will fall', col: '#f00', nx: x - (a[0] + b[0]) / 2, ny: y - (a[1] + b[1]) / 2 };
  });
  assert.ok(hit(box(tags[0]), box(tags[1])), 'the fixture starts overlapped');
  // a system's name and strength just above where the labels want to go
  const name = { x0: 20, y0: 40, x1: 90, y1: 62 };
  const out = SM.spreadTags(tags, [name], { bounds: { w: 400, h: 400 } });
  assert.equal(out.length, 2);
  assert.ok(!hit(box(out[0]), box(out[1])), 'the labels no longer overlap');
  for (const t of out) assert.ok(!hit(box(t), name), `label at ${t.x},${t.y} clears the system label`);
  for (const [i, t] of out.entries()) {
    assert.equal(t.text, tags[i].text);
    assert.ok(Math.abs(t.x - tags[i].x) < 1e-9, 'a horizontal lane: the label only slides vertically');
    assert.ok(Math.abs(t.y - tags[i].y) <= 48, 'within reach');
  }
  // a label already clear stays where strikeLabelAt put it
  const far = { x: 300, y: 300, w, nx: 0, ny: -1 };
  assert.deepEqual(SM.spreadTags([far], [name])[0], far);
  // inside the canvas: a label at the top edge slides down (back along its normal)
  const top = SM.spreadTags([{ x: 200, y: 4, w, nx: 0, ny: -1 }], [], { bounds: { w: 400, h: 400 } })[0];
  assert.ok(top.y - 9 >= 0, 'inside the canvas');
});
