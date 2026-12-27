// Chapter 2's rules (docs/CHAPTER2.md 5, 9; 11.5 campaign2-rules): supply with every stance; the Draw's net pips and
// levels; light, dark and the claw-back; relay effects; cores; one Workshop purchase per turn; trust only after the
// voice has spoken; the Compact gates; the Hearing's three buttons; the militia ally; Patience's bands, Withdraw and
// dock; Recon, flak and jamming; Detachment outcomes; request deadlines; one strike per turn; endings; medals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureState2, supplied, inReach, buildBattle } from '../src/campaign/ch2/setup.js';
import {
  RULES, legalOps, applyFree, launch, applyResult, enemyPhase, relayCount, drawPace, drawProjection, buyBlocked, itemCost, compactBlocked,
  hearingBlocked, reconBlocked, reconRisk, reconReach, detachOutcome, detachReach, strikesDue, strikeTarget, strikeStrength, endings, endingsSheet, medal,
  reportFor, isLegal, workshopRows, mapIntel, header, commendations, epilogue, legacyOf2, isChapter2, currentBattle, restartBattle,
  REPORT_BEATS, NEWCOMER_TEACH, hearingView, newCampaign2, finishProving, settleToggles, breakingNeed,
} from '../src/campaign/ch2/rules.js';
import { DETACH_FROM } from '../src/campaign/ch2/setup.js';
import { canonLegacy } from '../src/campaign/ch2/legacy.js';
import { WORKSHOP, NEIGHBOURS, SYSTEM_IDS } from '../src/campaign/ch2/map.js';
import { TEACH2, MILITIA2, REASONS2, BEATS2, beatLines2 } from '../src/campaign/ch2/story.js';

const orders = (o) => ({ ...fixtureState2(o), phase: 'orders' });
const free = (s, a) => applyFree(s, a).state;
const won = (s, op, extra = {}) => applyResult(launch(s, op).state, { won: true, ticks: 8000, ...extra }).state;
const lost = (s, op, extra = {}) => applyResult(launch(s, op).state, { won: false, ticks: 9000, ...extra }).state;

test('supply with every stance: corridors, root lanes and cut-offs', () => {
  let s = orders({ hold: ['cullet', 'gall'], turn: 6 });
  assert.ok(supplied(s).has('gall'));
  assert.ok(!inReach(s, supplied(s), 'fathom'), 'Fathom is beyond the Board');
  // the Charter corridor: Board systems block nothing
  const ch = orders({ hold: ['cullet', 'gall'], turn: 12, board: 'charter' });
  assert.ok(inReach(ch, supplied(ch), 'fathom'), 'through Brine Ladder');
  assert.ok(legalOps(ch).some((o) => o.op === 'assault' && o.sys === 'fathom'));
  assert.ok(!legalOps(ch).some((o) => o.sys === 'ladder' && o.op === 'assault'), 'the Board is not a target on the Charter road');
  // the Mutiny: Board systems are targets
  const mu = orders({ hold: ['cullet', 'gall'], turn: 12, board: 'mutiny' });
  assert.ok(legalOps(mu).some((o) => o.op === 'assault' && o.sys === 'ladder'));
  // the Root Compact: root lanes and Thornkin space
  const rc = orders({ hold: ['plumb'], turn: 8, compacts: ['burl'] });
  assert.ok(!legalOps(rc).some((o) => o.op === 'assault' && rc.sys[o.sys].owner === 'T'), 'broods are neutral');
  assert.ok(inReach(rc, supplied(rc), 'fathom'), 'the root lane from Cullet Pit (Thornkin space) reaches Fathom Weir');
  // Fathom dark opens Cullet-Fathom without a Compact
  const fd = orders({ hold: ['cullet'], dark: ['fathom'], turn: 9 });
  assert.ok(supplied(fd).has('fathom'));
  // cut off: a system of yours beyond an enemy is not supplied
  const cut = orders({ hold: ['gall'], turn: 6 });
  assert.ok(!supplied(cut).has('gall'), 'Gall without Cullet is cut off');
  // a besieged Plumb Station is never supplied
  assert.ok(!supplied(orders({})).has('plumb'));
});

test('the Draw: 1 + lit - dark pips a turn, 8 a level, never falls; projection', () => {
  let s = orders({ turn: 2 });
  assert.deepEqual(relayCount(s), { lit: 1, dark: 0 }, 'the Board\'s Brine Ladder is lit');
  assert.equal(drawPace(s), 2);
  s = orders({ turn: 6, hold: ['cullet'], lit: ['gall'] });
  assert.equal(drawPace(s), 3);
  s = orders({ turn: 6, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'] });
  assert.equal(drawPace(s), 0, 'never below 0');
  let t = { ...orders({ turn: 4, hold: ['cullet'], lit: ['gall'] }), phase: 'debrief', battle: { op: 'standby', started: true } };
  t.draw = { level: 0, pips: 6 };
  const e = enemyPhase(t);
  assert.equal(e.state.draw.level, 1);
  assert.equal(e.state.draw.pips, 1);
  assert.ok(e.events.some((x) => x.k === 'drawLevel' && x.level === 1));
  assert.ok(e.events.some((x) => x.k === 'cores' && x.why === 'shipment'), 'a Board shipment at each level while favoured');
  const p = drawProjection(orders({ turn: 1 }));
  assert.equal(p.pace, 2);
  assert.equal(p.reach[1], 4, 'Draw 1 at the end of turn 4 with only the Board\'s relay lit (5.2 table)');
  assert.equal(p.reach[4], 16);
});

test('light, dark and the claw-back; relay effects', () => {
  let s = orders({ turn: 5, hold: ['cullet'] });
  s.voices.orune.spoke = true; s.voices.burl.spoke = true;
  s = won(s, { op: 'assault', sys: 'gall' });
  assert.equal(s.flags.relayPending, 'gall');
  assert.throws(() => enemyPhase(s), /relay/);
  const lit = free(s, { a: 'relay', choice: 'light' });
  assert.equal(lit.sys.gall.relay, 'lit');
  assert.equal(lit.favour, s.favour + 1);
  assert.equal(lit.cores, s.cores + 1, 'the first-light core (the salvage core came with the win)');
  assert.equal(lit.voices.orune.trust, s.voices.orune.trust - 1);
  assert.equal(lit.voices.burl.trust, s.voices.burl.trust - 1, 'lighting a relay taken from the broods');
  const dark = free(s, { a: 'relay', choice: 'dark' });
  assert.equal(dark.proof, s.proof + 1);
  assert.equal(dark.favour, s.favour - 1);
  assert.equal(dark.voices.burl.trust, s.voices.burl.trust + 1, 'Gall dark: Burl trust (5.2 relay effects)');
  assert.equal(dark.voices.orune.trust, s.voices.orune.trust + 1);
  // the claw-back: dark a relay you lit
  const back = free({ ...lit, phase: 'orders', flags: { ...lit.flags, relayPending: null } }, { a: 'darken', sys: 'gall' });
  assert.equal(back.sys.gall.relay, 'dark');
  assert.equal(back.proof, lit.proof, 'no proof');
  assert.equal(back.cores, lit.cores - 1, 'the Board claws back a core');
  assert.equal(back.voices.orune.trust, lit.voices.orune.trust, 'no trust');
  // relay effects reach the battle: Gall lit gives the forward base a tower crew; Ladder lit a Reserve
  const g = orders({ turn: 7, hold: ['cullet', 'quill', 'spindle'], lit: ['gall'], board: 'mutiny' }); // support 2: a forward base
  const b = buildBattle(g, { op: 'assault', sys: 'ladder' });
  assert.ok(b.card.why.some((m) => m.src === 'relayTowers'));
  assert.ok(b.card.why.some((m) => m.src === 'battery' && m.flux === 150));
});

test('the Workshop: one purchase a turn, costs, needs, level III gate', () => {
  let s = orders({ turn: 1 });
  assert.equal(buyBlocked(s, 'jackrigs'), 'hidden');
  s = orders({ turn: 2 });
  assert.equal(buyBlocked(s, 'fitters'), 'done');
  assert.equal(buyBlocked(s, 'crane'), 'hidden', 'the Crane Hall shows from Act II');
  assert.equal(buyBlocked(s, 'anchors'), 'hidden', 'an item shows only once its prerequisite is met (5.3)');
  assert.ok(!workshopRows(s).some((r) => r.id === 'anchors'));
  s = free(s, { a: 'buy', item: 'jackrigs' });
  assert.equal(s.cores, 1);
  assert.equal(buyBlocked(s, 'anchors'), 'turn', 'Quick Anchors show once the Jackrigs are bought');
  assert.equal(buyBlocked(s, 'barrels'), 'hidden', 'Long Barrels show from turn 3');
  s = { ...s, turn: 3, cores: 5 };
  assert.equal(buyBlocked(s, 'weapons'), null);
  s = free(s, { a: 'buy', item: 'weapons' });
  assert.equal(buyBlocked(s, 'armor'), 'turn', 'one purchase per turn');
  s = { ...s, turn: 4, up: { w: 2, a: 0 }, flags: { ...s.flags, act: 3 } };
  assert.equal(itemCost(s, 'weapons'), 2);
  assert.equal(buyBlocked(s, 'weapons'), 'level3', 'III needs the Crane Hall');
  s = { ...s, workshop: { ...s.workshop, done: [...s.workshop.done, 'crane'] } };
  assert.equal(buyBlocked(s, 'weapons'), null);
  s = free(s, { a: 'buy', item: 'weapons' });
  assert.equal(s.up.w, 3);
  assert.equal(buyBlocked({ ...s, turn: 5 }, 'weapons'), 'top');
  const rows = workshopRows(orders({ turn: 3, hold: ['cullet'] }));
  assert.ok(rows.find((r) => r.id === 'fitters').done);
  assert.ok(rows.every((r) => Array.isArray(r.helps)));
  // the grant reaches the battle: roster and research keys
  const k = buildBattle(orders({ turn: 5, hold: ['cullet'], bought: ['jackrigs', 'barrels'] }), { op: 'assault', sys: 'gall' });
  assert.deepEqual(k.setup.scenario.seats[0].roster, ['f_fitter', 'f_outrig']);
  assert.deepEqual(k.setup.scenario.seats[0].res, ['f_barrels']);
});

test('trust moves only after the voice has spoken; the Compact gates', () => {
  let s = orders({ turn: 2, hold: ['cullet'] });
  s.voices.burl.spoke = false;
  const q = won(s, { op: 'assault', sys: 'quill' });
  assert.equal(q.voices.burl.trust, 0, 'Quillfen costs no trust before Burl speaks');
  s.voices.burl.spoke = true;
  assert.equal(won(s, { op: 'assault', sys: 'quill' }).voices.burl.trust, -1);
  let c = orders({ turn: 8, hold: ['cullet'] });
  assert.equal(compactBlocked(c, 'burl'), 'trust');
  c.voices.burl.trust = 2;
  assert.equal(compactBlocked(c, 'burl'), null);
  c.draw.level = 4;
  assert.equal(compactBlocked(c, 'burl'), 'draw');
  c.draw.level = 0;
  c.voices.orune.spoke = false;
  assert.equal(compactBlocked(c, 'orune'), 'silent');
  const pact = { ...c, legacy: canonLegacy('closing') };
  pact.voices = { ...c.voices, orune: { ...c.voices.orune, spoke: true, trust: 1 } };
  assert.equal(compactBlocked(pact, 'orune'), null, 'Facet trust 1 after a Pact');
  const signed = free(c, { a: 'compact', who: 'burl' });
  assert.equal(signed.sys.cullet.owner, 'T', 'Cullet Pit is ceded');
  assert.equal(signed.favour, c.favour - 1);
  assert.equal(compactBlocked(signed, 'burl'), 'signed');
  assert.equal(hearingBlocked(signed, 'swear'), 'compact', 'any Compact means Mutiny');
  // the Facet Compact darkens relays you lit and claws back their cores
  let f = orders({ turn: 9, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'] });
  f.voices.orune.spoke = true; f.voices.orune.trust = 2; f.cores = 1;
  const proof0 = f.proof;
  f = free(f, { a: 'compact', who: 'orune' });
  assert.deepEqual([f.sys.gall.relay, f.sys.chalk.relay], ['dark', 'dark']);
  assert.equal(f.cores, 0);
  assert.equal(f.proof, proof0, 'no proof from the Facet darkening');
  assert.equal(compactBlocked({ ...orders({ turn: 9 }), voices: { ...f.voices, burl: { ...f.voices.burl, spoke: true, trust: 2, closed: true } } }, 'burl'), 'closed');
});

test('the Hearing: Swear, Plead, Refuse; the militia joins a Compact-less Mutiny', () => {
  const base = { ...orders({ turn: 11, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'] }), flags: { ...orders({}).flags, act: 3, hearingDue: true } };
  assert.throws(() => launch(base, { op: 'standby' }), /Hearing/);
  const sw = free(base, { a: 'hearing', choice: 'swear' });
  assert.equal(sw.board, 'charter');
  assert.equal(sw.favour, Math.min(3, base.favour + 1));
  assert.equal(hearingBlocked(base, 'plead'), 'plead');
  const zero = { ...base, favour: 0, proof: 3, flags: { ...base.flags, ledger: 'kept' } };
  assert.equal(hearingBlocked(zero, 'swear'), 'favour');
  const pl = free(zero, { a: 'hearing', choice: 'plead' });
  assert.deepEqual([pl.board, pl.favour, pl.proof, pl.flags.ledger], ['charter', 1, 1, 'handed']);
  const re = free(base, { a: 'hearing', choice: 'refuse' });
  assert.deepEqual([re.board, re.favour], ['mutiny', 0]);
  assert.equal(re.flags.mutinyTurn, 11);
  const storm = buildBattle({ ...re, phase: 'orders' }, { op: 'assault', sys: 'crown' });
  assert.ok(storm.card.allies.some((a) => a.kind === 'militia'), 'the militia joins');
  assert.equal(storm.card.goal.k, 'destroy');
  const hold = buildBattle({ ...sw, phase: 'orders' }, { op: 'hold', sys: 'crown' });
  assert.ok(hold.card.allies.some((a) => a.kind === 'guard'), 'the Charter Guard joins the Last Draw');
  assert.equal(hold.setup.players.filter((p) => p.team === 1).length, 2, 'two enemy seats');
});

test('Patience: bands, the dock, repair; not into an unseen set piece first', () => {
  let s = orders({ turn: 8, hold: ['cullet', 'plumb'], dark: ['gall'], patience: 100 });
  const op = { op: 'assault', sys: 'chalk', patience: true };
  assert.ok(isLegal(s, op));
  let r = applyResult(launch(s, op).state, { won: true, ticks: 9000, tagged: { patience: { n: 1, alive: 1, pct: 62 } } }).state;
  assert.equal(r.patience.hull, 50, 'bands of 25');
  r = applyResult(launch(s, op).state, { won: true, ticks: 9000, tagged: { patience: { n: 1, alive: 1, pct: 3 } } }).state;
  assert.equal(r.patience.hull, 25, 'at least 25');
  const sunk = applyResult(launch(s, op).state, { won: false, ticks: 9000, tagged: { patience: { n: 1, alive: 0, pct: 0 } } }).state;
  assert.equal(sunk.patience.dock, RULES.patience.dock);
  assert.equal(sunk.favour, s.favour - 1, 'losing her costs favour on Standard before a Mutiny');
  let d = enemyPhase({ ...sunk, flags: { ...sunk.flags, relayPending: null } }).state;
  assert.equal(d.patience.dock, 1);
  d = enemyPhase({ ...d, phase: 'orders', battle: null }).state;
  assert.equal(d.patience.hull, RULES.patience.back);
  assert.ok(!isLegal({ ...d, phase: 'orders' }, { op: 'assault', sys: 'mirror', patience: true }) || d.patience.hull >= 50);
  // repair between battles
  const rep = enemyPhase({ ...s, patience: { ...s.patience, hull: 50 }, battle: { op: 'standby', started: true } }).state;
  assert.equal(rep.patience.hull, 100, 'Stand by repairs +50');
  // her first flight is not into an unseen set piece
  const first = orders({ turn: 6, hold: ['cullet', 'plumb'], patience: 100, seen: ['casters', 'destroy', 'deploy', 'rotted', 'seared', 'siege'] });
  assert.ok(!legalOps(first).find((o) => o.sys === 'chalk').can.patience, 'Chalk Sound teaches the unfold window first');
  // Withdraw: a withdrawn battle keeps her stored hull band from the payload
  const w = applyResult(launch(s, op).state, { won: false, withdrawn: true, ticks: 1200, tagged: { patience: { n: 1, alive: 1, pct: 80 } } }).state;
  assert.equal(w.patience.hull, 75);
});

test('Recon: reach, flak and jamming; once a turn', () => {
  const s = orders({ turn: 8, hold: ['cullet', 'plumb'] });
  assert.equal(reconReach(s), 2);
  assert.equal(reconBlocked(s, 'cullet'), 'yours');
  assert.equal(reconBlocked(s, 'amberdeep'), 'reach');
  assert.equal(reconBlocked(s, 'gall'), null);
  assert.equal(reconRisk(s, 'firstlight'), 'flak');
  assert.equal(reconRisk({ ...s, draw: { level: 1, pips: 0 } }, 'ladder'), 'jam');
  assert.equal(reconRisk({ ...s, draw: { level: 1, pips: 0 } }, 'gall'), null);
  const f = free(s, { a: 'recon', sys: 'gall' });
  assert.equal(reconBlocked(f, 'chalk'), 'flown');
  assert.ok(mapIntel(f).gall.strength > 0);
  assert.equal(reconBlocked(orders({ turn: 3 }), 'cullet'), 'early');
  const j = free({ ...s, draw: { level: 1, pips: 0 }, sys: { ...s.sys, gall: { ...s.sys.gall, owner: 'P', gar: 1 } } }, { a: 'recon', sys: 'ladder' });
  assert.equal(j.recon.grounded, s.turn + 1, 'jammed: grounded next turn');
  assert.equal(reconReach(orders({ turn: 8, hold: ['cullet', 'quill'] })), 3, 'Quillfen\'s radar');
});

test('the Detachment: outcomes printed before the order; rest', () => {
  const s = orders({ turn: 7, hold: ['cullet', 'plumb'] });
  const t5 = orders({ turn: 5 });
  assert.equal(detachOutcome(t5, 'take', 'quill').blocked, 'none', 'not introduced yet (C7)');
  t5.seen.beats.push('column');
  assert.equal(detachOutcome(t5, 'take', 'quill').blocked, 'early');
  assert.equal(detachOutcome(s, 'take', 'gall').blocked, 'fort', 'never a relay');
  const q = detachOutcome(s, 'take', 'quill');
  assert.ok(Number.isInteger(q.band));
  const any = ['quill', 'hush'].map((id) => [id, detachOutcome(s, 'take', id)]).find(([, o]) => !o.blocked);
  if (any) {
    const t = free(s, { a: 'detach', order: 'take', sys: any[0] });
    assert.equal(t.sys[any[0]].owner, 'P');
    assert.equal(detachOutcome(t, 'take', 'hush').blocked, 'ordered');
    assert.equal(t.detachment.rest, 2);
  }
  const r = free(s, { a: 'detach', order: 'rest', sys: 'cullet' });
  assert.equal(r.detachment.at, 'cullet');
  assert.equal(detachOutcome({ ...r, turn: 8 }, 'take', 'quill').blocked, 'rest');
});

test('C6: the Detachment\'s token: marches 2 lanes through your supply, rests, holds what it takes, falls back', () => {
  // it stands where it is put; the old rule (it follows the system you gained last) is gone
  const s = orders({ turn: 7, hold: ['cullet', 'plumb'] });
  assert.equal(s.detachment.at, 'landing');
  const g = won(orders({ turn: 7, hold: ['cullet', 'plumb'] }), { op: 'assault', sys: 'quill' });
  assert.equal(g.detachment.at, 'landing', 'a battle it did not join leaves it where it was');
  // reach: your supplied systems within RULES.detachMove lanes, through your systems only
  const reach = detachReach(s);
  assert.deepEqual(Object.keys(reach).sort(), ['cullet', 'plumb']);
  for (const [id, n] of Object.entries(reach)) assert.ok(n >= 1 && n <= RULES.detachMove && s.sys[id].owner === 'P', id);
  const wide = orders({ turn: 9, hold: ['cullet', 'plumb', 'quill', 'gall', 'hush'] });
  const r2 = detachReach(wide);
  assert.ok(Object.values(r2).includes(2), 'two lanes');
  for (const id of Object.keys(r2)) assert.equal(wide.sys[id].owner, 'P');
  // march: from its introduction (the `column` beat, before turn 7 when Take and Raid open), one order a turn, can still join
  const early = orders({ turn: 5, hold: ['cullet', 'plumb'] });
  assert.equal(detachOutcome(early, 'move', 'cullet').blocked, 'none', 'not introduced yet (C7)');
  early.seen.beats.push('column');
  assert.equal(detachOutcome(early, 'move', 'cullet').blocked, null);
  assert.equal(detachOutcome(early, 'take', 'quill').blocked, 'early');
  assert.equal(detachOutcome(early, 'move', 'gall').blocked, 'where', 'never onto a system you do not hold');
  const m = applyFree(early, { a: 'detach', order: 'move', sys: 'cullet' });
  assert.equal(m.state.detachment.at, 'cullet');
  assert.equal(m.state.detachment.rest, 0);
  assert.deepEqual(m.events.map((e) => e.k), ['detachMove']);
  assert.equal(detachOutcome(m.state, 'move', 'plumb').blocked, 'ordered');
  // rest: march and stand down this turn only (no join); free next turn
  const r = free(early, { a: 'detach', order: 'rest', sys: 'plumb' });
  assert.equal(r.detachment.at, 'plumb');
  assert.equal(r.detachment.rest, 1);
  const after = enemyPhase(r).state;
  assert.equal(after.detachment.rest, 0);
  const here = orders({ turn: 7, hold: ['cullet', 'plumb'], strandAt: 'cullet' });
  assert.equal(detachOutcome(here, 'rest', 'cullet').blocked, null, 'rest where it stands');
  // take: it holds the system it took, and rests the next turn
  const t0 = ['quill', 'hush'].find((id) => !detachOutcome(s, 'take', id).blocked);
  assert.ok(t0);
  {
    const t = free(s, { a: 'detach', order: 'take', sys: t0 });
    assert.equal(t.detachment.at, t0);
    assert.equal(t.detachment.rest, 2);
    assert.equal(enemyPhase(t).state.detachment.rest, 1);
  }
  // a battle it joined: it stands at the system it helped take
  const j = orders({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', strandAt: 'gall' });
  const op = legalOps(j).find((o) => o.op === 'assault' && o.sys === 'ladder');
  assert.ok(op && op.can.join);
  const jw = applyResult(launch(j, { op: 'assault', sys: 'ladder', join: true }).state, { won: true, ticks: 8000 });
  assert.equal(jw.state.detachment.at, 'ladder');
  assert.ok(jw.events.some((x) => x.k === 'detachMove' && x.joined));
  // a defence it joined and won leaves it there too (5.8: "a battle it joined and won")
  const dj = orders({ turn: 9, hold: ['cullet', 'plumb', 'gall', 'chalk'], strikes: [{ power: 'L', src: 'hush', tgt: 'plumb', S: 2 }] });
  const dop = legalOps(dj).find((o) => o.op === 'defend' && o.sys === 'plumb');
  assert.ok(dop && dop.can.join, 'the Detachment can join the defence next to it');
  const dw = applyResult(launch(dj, { op: 'defend', sys: 'plumb', join: true }).state, { won: true, ticks: 8000 });
  assert.equal(dw.state.detachment.at, 'plumb');
  const dn = applyResult(launch(dj, { op: 'defend', sys: 'plumb' }).state, { won: true, ticks: 8000 });
  assert.equal(dn.state.detachment.at, 'landing', 'not joined: it stays');
  // a lost system: it falls back to the nearest system you hold in supply, in the enemy phase
  const base = orders({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], strandAt: 'chalk' });
  const pw = base.sys.mirror.owner;
  const lostSys = { ...base, pending: { ...base.pending, strikes: [{ power: pw, src: 'mirror', tgt: 'chalk', S: 9 }] } };
  const e = enemyPhase(lostSys);
  assert.notEqual(e.state.sys.chalk.owner, 'P', 'the strike took Chalk Sound');
  const back = e.events.find((x) => x.k === 'detachBack');
  assert.ok(back && back.from === 'chalk' && back.sys === e.state.detachment.at);
  assert.equal(e.state.sys[back.sys].owner, 'P');
  assert.ok(NEIGHBOURS.chalk.includes(back.sys), back.sys);
  // Hale's quiet word: resting next to Brine Ladder answers it
  const qw = { ...orders({ turn: 9, hold: ['cullet', 'plumb', 'gall', 'chalk'], strandAt: 'chalk' }), requests: [{ id: 'quiet_word', until: 11 }] };
  const ladderSide = SYSTEM_IDS.find((id) => NEIGHBOURS.ladder.includes(id) && qw.sys[id].owner === 'P' && !detachOutcome(qw, 'rest', id).blocked);
  assert.equal(ladderSide, 'gall');
  const q = applyFree(qw, { a: 'detach', order: 'rest', sys: ladderSide });
  assert.ok(q.events.some((x) => x.k === 'requestDone' && x.id === 'quiet_word'), JSON.stringify(q.events));
});

test('C6 review: Take and Raid stay within the Detachment\'s reach and leave a request\'s system to you', () => {
  // a target lies next to its system or next to a system it can march to (a Take moved it 4 lanes in one order)
  const at = (strandAt) => orders({ turn: 9, hold: ['cullet', 'plumb', 'quill', 'gall', 'chalk'], lit: ['gall'], act: 2, strandAt });
  // in reach from Cullet Pit (since C7's refit its militia kit reads Hard there, so the band may block it instead)
  assert.ok([null, 'band'].includes(detachOutcome(at('cullet'), 'take', 'spindle').blocked));
  assert.equal(detachOutcome(at('chalk'), 'take', 'spindle').blocked, 'far');
  assert.throws(() => applyFree(at('chalk'), { a: 'detach', order: 'take', sys: 'spindle' }), /far/);
  for (const strandAt of ['landing', 'quill', 'plumb', 'cullet', 'chalk']) {
    const s = at(strandAt);
    const from = [s.detachment.at, ...Object.keys(detachReach(s))];
    for (const id of SYSTEM_IDS) for (const order of ['take', 'raid']) {
      if (detachOutcome(s, order, id).blocked === 'far') continue;
      if (['early', 'target', 'fort'].includes(detachOutcome(s, order, id).blocked)) continue;
      assert.ok(NEIGHBOURS[id].some((n) => from.includes(n)), `${strandAt}: ${order} ${id}`);
    }
  }
  // Burl's Hungry Walk asks you to fight for Spindlewood: no Take or Raid there while it is open (it cost his trust
  // twice and left the request pointing at nothing)
  const hw = { ...at('cullet'), requests: [{ id: 'hungry_walk', until: 11 }] };
  for (const order of ['take', 'raid']) assert.equal(detachOutcome(hw, order, 'spindle').blocked, 'request', order);
  assert.throws(() => applyFree(hw, { a: 'detach', order: 'take', sys: 'spindle' }), /request/);
  assert.ok(legalOps(hw).some((o) => o.op === 'walk' && o.sys === 'spindle'), 'the Walk stays on offer');
  assert.ok(REASONS2.detach.request && REASONS2.detach.far);
});

test('requests: deadlines and rewards; survey only with a lit relay', () => {
  let s = { ...fixtureState2({ turn: 3 }), phase: 'report', seen: { beats: ['undertow', 'ring'], tags: [] } };
  const r = reportFor(s, []);
  assert.equal(r.beat, 'mott_call');
  assert.ok(r.state.requests.some((q) => q.id === 'plumb' && q.until === RULES.plumbDeadline));
  // Plumb Station falls at the end of turn 6 if not relieved
  let p = { ...r.state, turn: 6, phase: 'orders', battle: { op: 'standby', started: true } };
  const e = enemyPhase(p);
  assert.equal(e.state.sys.plumb.owner, 'T');
  assert.equal(e.state.flags.ledger, 'lost');
  // survey opens only with a lit relay, on the Board road, from Act II
  // (the earlier ideas already taught: a request that opens without a beat waits for a report with no other idea, 6.4)
  const taughtBy7 = (s) => ({ ...s, seen: { ...s.seen, beats: [...s.seen.beats, 'idea_wheel', 'idea_workshop', 'idea_draw', 'idea_requests'] } });
  const noLit = reportFor({ ...taughtBy7(fixtureState2({ turn: 7, hold: ['cullet'], dark: ['gall'] })), phase: 'report', report: null }, []).state;
  assert.ok(!noLit.requests.some((q) => q.id === 'survey'));
  const lit = reportFor({ ...taughtBy7(fixtureState2({ turn: 7, hold: ['cullet'], lit: ['gall'] })), phase: 'report', report: null }, []).state;
  assert.ok(lit.requests.some((q) => q.id === 'survey'));
  // an ignored request expires with its penalty
  const ex = { ...lit, phase: 'orders', battle: { op: 'standby', started: true }, requests: [{ id: 'survey', until: 7 }] };
  assert.equal(enemyPhase(ex).state.favour, ex.favour - 1);
  // a met survey: Fortify a lit relay
  const met = launch({ ...lit, phase: 'orders', flags: { ...lit.flags, hearingDue: false }, requests: [{ id: 'survey', until: 9 }] }, { op: 'fortify', sys: 'gall' });
  assert.ok(met.events.some((x) => x.k === 'requestDone' && x.id === 'survey'));
});

test('strikes: one announced a turn, by priority; strength; outcome', () => {
  const s = orders({ turn: 6, hold: ['cullet', 'plumb', 'gall'], board: 'mutiny', hostile: true });
  s.flags.mutinyTurn = 4; s.voices.orune.since = 3;
  const due = strikesDue(s);
  assert.deepEqual(due, ['B', 'T', 'L']);
  const e = enemyPhase({ ...s, battle: { op: 'standby', started: true } });
  const ann = e.events.filter((x) => x.k === 'announce');
  assert.equal(ann.length, 1, 'at most one strike a turn');
  assert.equal(ann[0].power, 'B');
  assert.deepEqual(e.state.pending.waiting, ['T', 'L'], 'displaced strikes wait');
  assert.equal(strikeStrength(s, 'T'), 1);
  assert.equal(strikeStrength({ ...s, legacy: canonLegacy('well') }, 'T'), 2, 'the Well\'s hunger');
  const k = strikeTarget(s, 'T');
  assert.ok(k && s.sys[k.tgt].owner === 'P');
  // a strike lands on a Garrison below its strength
  const land = { ...orders({ turn: 6, hold: ['cullet'], gar: { cullet: 1 } }), battle: { op: 'standby', started: true } };
  land.pending.strikes = [{ power: 'T', src: 'quill', tgt: 'cullet', S: 2 }];
  const fell = enemyPhase(land);
  assert.equal(fell.state.sys.cullet.owner, 'T');
  // a won defence
  const def = orders({ turn: 6, hold: ['cullet'], strikes: [{ src: 'quill', tgt: 'cullet', S: 2 }] });
  const w = won(def, { op: 'defend', sys: 'cullet' });
  assert.equal(w.pending.strikes[0].done, 'beaten');
  const l = lost(def, { op: 'defend', sys: 'cullet' });
  assert.equal(l.sys.cullet.owner, 'T');
});

test('endings and their gates; medals; the record', () => {
  const s = orders({ turn: 12, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny' });
  s.flags.finale = 'storm';
  assert.deepEqual(endings(s), ['well']);
  assert.deepEqual(endings({ ...s, proof: 3 }), ['well', 'breaking']);
  assert.deepEqual(endings({ ...s, proof: 3, board: 'charter', level: 'easy' }), ['well'], 'the Charter road needs proof 4 on Easy');
  assert.deepEqual(endings({ ...s, proof: 4, board: 'charter', level: 'easy' }), ['well', 'breaking']);
  // C8 (12.3 #39): proof 3 on Standard and Hard, where charter_breaking's lost battles cost the darks it needed
  for (const level of ['standard', 'hard']) {
    assert.deepEqual(endings({ ...s, proof: 2, board: 'charter', level }), ['well'], level);
    assert.deepEqual(endings({ ...s, proof: 3, board: 'charter', level }), ['well', 'breaking'], level);
  }
  const both = { ...s, voices: { burl: { ...s.voices.burl, compact: true }, orune: { ...s.voices.orune, compact: true } } };
  assert.deepEqual(endings(both), ['well', 'measure']);
  assert.deepEqual(endings({ ...both, draw: { level: 4, pips: 0 } }), ['well'], 'the Measure needs Draw 3 or less');
  const sheet = endingsSheet(both);
  assert.equal(sheet.measure.open, true);
  assert.equal(sheet.breaking.need, RULES.breaking.mutiny);
  const m = (rec, level = 'standard') => medal({ ...s, level, record: { ...s.record, ...rec } }).medal;
  assert.equal(m({ finalTurn: 13, defeats: 0, reliefs: 0 }), 'gold');
  assert.equal(m({ finalTurn: 13, defeats: 0, reliefs: 0 }, 'easy'), 'silver', 'never Gold on Easy');
  assert.equal(m({ finalTurn: 16, defeats: 2 }), 'silver');
  assert.equal(m({ finalTurn: 17, defeats: 0 }), 'bronze');
  const done = { ...s, phase: 'done', flags: { ...s.flags, ending: 'breaking' } };
  assert.equal(legacyOf2(s), null);
  assert.equal(legacyOf2(done).ending, 'breaking');
  assert.equal(epilogue(done).echo, 'watch_breaking');
  assert.ok(Array.isArray(commendations(done)));
  assert.ok(isChapter2(s));
  assert.ok(header(s).road === 'mutiny' && header(s).favour === undefined);
  assert.equal(header(orders({ turn: 1 })).cores, undefined, 'cores show from turn 2');
});

test('relief after two fought defeats; the campaign cannot be lost', () => {
  let s = orders({ turn: 4, hold: ['cullet'] });
  s = lost(s, { op: 'assault', sys: 'quill' });
  s = enemyPhase(s).state;
  s = lost({ ...reportFor(s, []).state, phase: 'orders' }, { op: 'assault', sys: 'quill' });
  assert.equal(s.record.streak, 2);
  s = enemyPhase(s).state;
  const ops = legalOps({ ...reportFor(s, []).state, phase: 'orders' });
  assert.ok(ops.find((o) => o.sys === 'quill').can.relief);
  assert.ok(ops.some((o) => o.op === 'standby'));
});

test('a restarted battle rebuilds exactly what was launched (Reserve, host, the Walk\'s favour, Patience)', () => {
  const walk = orders({ turn: 7, hold: ['cullet', 'quill', 'plumb'], patience: 75, seen: ['casters', 'destroy', 'deploy', 'rotted', 'seared', 'siege', 'patience'] });
  walk.requests.push({ id: 'hungry_walk', until: 9 });
  walk.reserves = 1;
  const ops = [{ op: 'walk', sys: 'spindle', reserve: true, patience: true }];
  const host = orders({ turn: 9, hold: ['plumb', 'hush'], compacts: ['orune'] });
  host.voices.burl.trust = 0;
  const L = launch(walk, ops[0]);
  assert.deepEqual(currentBattle(L.state).setup, L.setup);
  assert.deepEqual(restartBattle(L.state).setup, L.setup);
  assert.equal(restartBattle(L.state).state.record.restarts, 1);
  const hop = legalOps(host).find((o) => o.op === 'assault' && o.can.orune);
  if (hop) {
    const H = launch(host, { op: hop.op, sys: hop.sys, host: 'orune' });
    assert.equal(H.state.voices.orune.hostUsed, true);
    assert.deepEqual(currentBattle(H.state).setup, H.setup);
  }
});

test('C2 completeness: Penn\'s listening beat, logs_signed in the next debrief, act cards, newcomer sentences', () => {
  // Penn's listening beat (5.4): once, when both voices have spoken and stand at trust 1 or more: +1 with each
  const before = REPORT_BEATS.slice(0, REPORT_BEATS.indexOf('listening'));
  const v = orders({ turn: 9, hold: ['cullet', 'plumb'] });
  v.voices.burl.trust = 1; v.voices.orune.trust = 1;
  v.seen.beats.push(...before);
  const L = reportFor({ ...v, phase: 'report', report: null }, []);
  assert.equal(L.beat, 'listening');
  assert.equal(L.state.voices.burl.trust, 2);
  assert.equal(L.state.voices.orune.trust, 2);
  const again = reportFor({ ...L.state, turn: 10, report: null }, []);
  assert.notEqual(again.beat, 'listening', 'once');
  const low = { ...v, voices: { ...v.voices, orune: { ...v.voices.orune, trust: 0 } } };
  assert.notEqual(reportFor({ ...low, phase: 'report', report: null }, []).beat, 'listening', 'both at 1 or more');
  // logs in the debrief of the first relay, logs_signed in the next debrief (2.6, 7.3)
  const g = orders({ turn: 5, hold: ['cullet', 'quill'] });
  const r1 = applyResult(launch(g, { op: 'assault', sys: 'gall' }).state, { won: true, ticks: 8000 });
  assert.ok(r1.beats.includes('logs') && !r1.beats.includes('logs_signed'));
  let n = free(r1.state, { a: 'relay', choice: 'dark' });
  n = { ...enemyPhase(n).state, phase: 'orders' };
  const r2 = applyResult(launch(n, { op: 'assault', sys: 'spindle' }).state, { won: false, ticks: 9000 });
  assert.ok(r2.beats.includes('logs_signed'), 'in the next debrief, won or lost');
  // an act reached at the end of a turn plays in the next report
  const a = { ...orders({ turn: 6, act: 1 }), battle: { op: 'standby', started: true } };
  const e = enemyPhase(a).state;
  assert.equal(e.flags.act, 2);
  const rep = reportFor(e, []);
  assert.deepEqual(rep.acts, ['act2']);
  assert.ok(rep.state.seen.beats.includes('act2'));
  assert.deepEqual(reportFor({ ...rep.state, report: null }, []).acts, [], 'once');
  // 3.3: a chosen history (no recorded Chapter 1) gets one extra sentence the first time a report uses an idea
  const c = reportFor({ ...orders({ turn: 2 }), phase: 'report', report: null }, [{ step: 4, k: 'announce', power: 'T', src: 'quill', tgt: 'cullet', S: 1, outcome: 'hold' }]);
  assert.ok(c.teach.includes('favour') && c.teach.includes('strikes') && c.teach.includes('garrison'));
  assert.ok(!reportFor({ ...c.state, turn: 3, report: null }, []).teach.includes('favour'), 'once');
  const played = orders({ turn: 2, legacy: { ...canonLegacy('watch'), source: 'played' } });
  assert.deepEqual(reportFor({ ...played, phase: 'report', report: null }, []).teach, [], 'a recorded Chapter 1 needs none');
  for (const id of NEWCOMER_TEACH) assert.ok(TEACH2[id], `text for ${id}`);
});

test('C2 completeness: Storm the Crown\'s Breakers, the militia, the Detachment\'s reach, the finale epilogue', () => {
  // +1 Breaker per lit relay the Board still holds (7.2 row 15b)
  const breakers = (s) => buildBattle(s, { op: 'assault', sys: 'crown' }).setup.scenario.seats[1].units.filter((u) => u[0] === 'f_breaker').reduce((k, u) => k + u[1], 0);
  const board = orders({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny' });
  const taken = orders({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'ladder'], board: 'mutiny' });
  assert.equal(breakers(board) - breakers(taken), 1, 'Brine Ladder lit and the Board\'s');
  // the militia of a Mutiny without a Compact (5.5): Mott's crews, Hale's defectors, Varga's yard crews
  const mil = (s) => buildBattle(s, { op: 'assault', sys: 'crown' }).card.allies.find((x) => x.kind === 'militia').from;
  assert.equal(mil(board), 'mott');
  const noPlumb = orders({ turn: 13, hold: ['cullet'], dark: ['gall', 'chalk'], board: 'mutiny' });
  assert.equal(mil(noPlumb), 'hale');
  assert.equal(mil({ ...noPlumb, legacy: { ...canonLegacy('well') } }), 'varga');
  for (const k of ['mott', 'hale', 'varga']) assert.ok(MILITIA2[k]);
  // the Detachment joins only next to its own system (5.8)
  const far = { ...board, detachment: { ...board.detachment, at: 'landing' } };
  assert.ok(!legalOps(far).find((o) => o.sys === 'crown').can.join);
  const near = { ...board, detachment: { ...board.detachment, at: 'gall' } };
  assert.ok(legalOps(near).find((o) => o.sys === 'crown').can.join);
  assert.equal(buildBattle(near, { op: 'assault', sys: 'ladder' }).card.toggles.join.blocked, null);
  assert.equal(buildBattle(far, { op: 'assault', sys: 'ladder' }).card.toggles.join.blocked, 'far');
  for (const id of ['none', 'rest', 'starts', 'far', 'full']) assert.ok(REASONS2.join[id]);
  // in a finale the Detachment's units carry the `strand` tag: none back means Strand fell (9.2)
  const storm = launch(near, { op: 'assault', sys: 'crown', join: true });
  assert.ok(storm.setup.scenario.seats.some((k) => (k.units || []).some((u) => u[2] && u[2].tag === 'strand')));
  const fell = applyResult(storm.state, { won: true, ticks: 9000, tagged: { strand: { n: 8, alive: 0, pct: 0 }, target: { n: 1, alive: 0, pct: 0 } } }).state;
  assert.equal(epilogue(free(fell, { a: 'decide', ending: 'well' })).strand, 'fallen');
  const home = applyResult(storm.state, { won: true, ticks: 9000, tagged: { strand: { n: 8, alive: 3, pct: 30 } } }).state;
  assert.equal(epilogue(free(home, { a: 'decide', ending: 'well' })).strand, 'home');
  // Patience lost in the finale, or lost earlier and back from dock (9.2)
  const pat = { ...near, patience: { ...near.patience, have: true, hull: 100 }, seen: { ...near.seen, tags: [...near.seen.tags, 'patience'] } };
  const sunk = applyResult(launch(pat, { op: 'assault', sys: 'crown', patience: true }).state, { won: true, ticks: 9000, tagged: { patience: { n: 1, alive: 0, pct: 0 } } }).state;
  assert.equal(epilogue(free(sunk, { a: 'decide', ending: 'well' })).patience, 'lost');
  const limps = { ...pat, patience: { ...pat.patience, lost: 1 } };
  const back = applyResult(launch(limps, { op: 'assault', sys: 'crown', patience: true }).state, { won: true, ticks: 9000, tagged: { patience: { n: 1, alive: 1, pct: 60 } } }).state;
  assert.equal(epilogue(free(back, { a: 'decide', ending: 'well' })).patience, 'limps');
  // the policies' cores earned (8.3)
  const lit = free({ ...orders({ turn: 6, hold: ['cullet'] }), phase: 'debrief', flags: { ...orders({}).flags, relayPending: 'gall' }, sys: { ...orders({ hold: ['cullet', 'gall'] }).sys } }, { a: 'relay', choice: 'light' });
  assert.equal(lit.record.earned, 1);
});

test('C2 completeness: every reason a rule returns has its line in ch2/story.js', () => {
  const s = orders({ turn: 9, hold: ['cullet', 'plumb'], patience: 100 });
  const ids = { buy: new Set(), patience: new Set(), compact: new Set(), hearing: new Set(), recon: new Set(), detach: new Set() };
  for (const t of [1, 2, 3, 9]) for (const it of Object.keys(WORKSHOP)) { const w = buyBlocked({ ...s, turn: t }, it); if (w) ids.buy.add(w); }
  for (const who of ['burl', 'orune']) { const w = compactBlocked(s, who); if (w) ids.compact.add(w); }
  for (const c of ['swear', 'plead']) { const w = hearingBlocked({ ...s, favour: 0 }, c) || hearingBlocked(s, c); if (w) ids.hearing.add(w); }
  for (const id of ['cullet', 'amberdeep', 'firstlight', 'ladder']) { const w = reconBlocked(s, id); if (w) ids.recon.add(w); const k = reconRisk({ ...s, draw: { level: 1, pips: 0 } }, id); if (k) ids.recon.add(k); }
  for (const id of ['quill', 'gall', 'hush']) for (const o of ['take', 'raid']) { const w = detachOutcome(s, o, id).blocked; if (w) ids.detach.add(w); }
  for (const o of legalOps(s)) if (['assault', 'relieve'].includes(o.op)) { const w = buildBattle(s, o).card.toggles.patience; if (w && w.blocked) ids.patience.add(w.blocked); }
  for (const [k, set] of Object.entries(ids)) for (const id of set) assert.ok(REASONS2[k][id], `${k}: ${id}`);
  const all = { buy: ['done', 'hidden', 'level3', 'top', 'cores', 'turn', 'phase', 'early'], patience: ['none', 'dock', 'hull', 'reach', 'firstFlight'], compact: ['signed', 'silent', 'closed', 'sworn', 'draw', 'trust', 'phase'], hearing: ['compact', 'favour', 'plead'], recon: ['early', 'phase', 'flown', 'grounded', 'yours', 'reach', 'flak', 'jam'], detach: ['none', 'phase', 'ordered', 'rest', 'where', 'early', 'target', 'fort', 'order', 'band'] };
  for (const [k, list] of Object.entries(all)) for (const id of list) assert.ok(REASONS2[k][id], `${k}: ${id}`);
});

test('C2 completeness: a raid weakens the next battle there only; a restart rebuilds it', () => {
  const s = { ...orders({ turn: 8, hold: ['cullet', 'plumb'] }), raids: { quill: { until: 10 } } };
  const L = launch(s, { op: 'assault', sys: 'quill' });
  assert.ok(L.card.them.raid, 'the raided battle');
  assert.ok(!L.state.raids.quill, 'spent at Begin');
  assert.deepEqual(currentBattle(L.state).setup, L.setup, 'a restart rebuilds the raided battle');
  const again = { ...applyResult(L.state, { won: false, ticks: 9000 }).state, phase: 'orders', battle: null, turn: 9 };
  assert.ok(!buildBattle(again, { op: 'assault', sys: 'quill' }).card.them.raid, 'not the battle after');
});

test('C2 completeness: the Hearing preview (5.5): buttons, why disabled, the Breaking on each road', () => {
  const s = orders({ turn: 9, hold: ['cullet', 'plumb'] });
  const v = hearingView(s);
  assert.equal(v.swear, null);
  assert.equal(v.plead, 'plead');
  assert.equal(v.breaking.charter, 3, 'Standard: the Charter road needs proof 3 (C8)');
  assert.equal(v.breaking.mutiny, 3);
  assert.equal(hearingView({ ...s, level: 'easy' }).breaking.charter, 4, 'Easy: proof 4');
  assert.equal(hearingView({ ...s, level: 'hard' }).breaking.charter, 3);
  const c = hearingView({ ...s, voices: { ...s.voices, burl: { ...s.voices.burl, compact: true } } });
  assert.equal(c.swear, 'compact');
  assert.equal(c.militia, false);
  assert.equal(hearingView({ ...s, favour: 0 }).plead, null);
});

test('C2 review: Act III (the Hearing, the finales) waits for two Line systems and the end of turn 8 (12.3 #36)', () => {
  // a second relay on turn 5 opens nothing yet
  const g = orders({ turn: 5, hold: ['cullet', 'plumb'], dark: ['gall'] });
  assert.equal(g.flags.act, 2);
  let s = won(g, { op: 'assault', sys: 'chalk' });
  s = free(s, { a: 'relay', choice: 'dark' });
  assert.equal(s.flags.act, 2, 'two relays on turn 5: still Act II');
  assert.equal(s.flags.hearingDue, false);
  // the end of turns 5-7 changes nothing; the end of turn 8 starts Act III and the Hearing comes due
  for (let t = 5; t <= 8; t++) {
    s = { ...s, turn: t, phase: 'orders', battle: { op: 'standby', started: true }, pending: { ...s.pending, strikes: [] } };
    s = enemyPhase(s).state;
    if (t < 8) assert.equal(s.flags.act, 2, `end of turn ${t}`);
  }
  assert.equal(s.flags.act, 3);
  assert.equal(s.flags.hearingDue, true);
  assert.equal(s.flags.act3Turn, 8);
  // after turn 8 a second relay starts Act III at once
  const late = orders({ turn: 9, hold: ['cullet', 'plumb'], dark: ['gall'], act: 2 });
  const l2 = won(late, { op: 'assault', sys: 'chalk' });
  assert.equal(l2.flags.act, 3);
  assert.equal(l2.flags.hearingDue, true);
  // the end of turn 11 starts it without the relays (2.4)
  const t11 = enemyPhase({ ...orders({ turn: 11, hold: ['cullet'], act: 2 }), battle: { op: 'standby', started: true } }).state;
  assert.equal(t11.flags.act, 3);
});

test('C2 review: no operation is offered while the Hearing is due; The Last Draw needs Act III', () => {
  const s = orders({ turn: 9, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'] });
  s.flags.hearingDue = true;
  assert.deepEqual(legalOps(s), []);
  s.flags.hearingDue = false;
  assert.ok(legalOps(s).length > 0);
  const c = orders({ turn: 9, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'], board: 'charter' });
  assert.ok(legalOps(c).some((o) => o.op === 'hold'));
  c.flags.act = 2;
  assert.ok(!legalOps(c).some((o) => o.op === 'hold'), 'not before Act III');
});

test('C2 review: the finale debrief beat follows the finale (the Governor falls only at Storm the Crown)', () => {
  const h = orders({ turn: 12, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'], board: 'charter' });
  const rh = applyResult(launch(h, { op: 'hold', sys: 'crown' }).state, { won: true, ticks: 16800, goal: { k: 'survive', done: true } });
  assert.ok(rh.beats.includes('crown_hold') && !rh.beats.includes('crown'));
  const m = orders({ turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny' });
  const rs = applyResult(launch(m, { op: 'assault', sys: 'crown' }).state, { won: true, ticks: 9000 });
  assert.ok(rs.beats.includes('crown') && !rs.beats.includes('crown_hold'));
});

test('C2 review: the map\'s strengths are the cards\' (measured with card numbers only)', () => {
  const s = orders({ turn: 9, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny' });
  const intel = mapIntel(s);
  for (const [id, v] of Object.entries(intel)) {
    if (v.strength === undefined) continue;
    const op = v.owner === 'I' ? { op: 'relieve', sys: id } : { op: 'assault', sys: id };
    assert.equal(v.strength, buildBattle(s, op).card.them.strength, id);
  }
});

test('a voice displaced by another beat still speaks its own words: the report names it in `also` (6.4)', () => {
  let s = JSON.parse(JSON.stringify(finishProving(newCampaign2(5, { legacy: canonLegacy('watch'), level: 'standard' })).state));
  s.turn = 7; s.phase = 'report'; s.report = null;
  s.seen.beats.push('ring', 'mott_call', 'idea_wheel', 'idea_requests', 'idea_workshop');
  // the Draw's first lamp comes first in the queue, Burl is due since turn 6 (Strand's column no longer displaces a
  // voice's first words since C7: it waits for a report without one)
  s.sys.gall.owner = 'P'; s.sys.gall.relay = 'light';
  const r = reportFor(s, []);
  assert.equal(r.beat, 'draw');
  assert.deepEqual(r.also, ['burl']);
  assert.ok(r.state.voices.burl.spoke);
  assert.ok(beatLines2('burl', { ending: 'watch' }).length && BEATS2.burl);
  assert.deepEqual(reportFor(r.state, []).also, ['burl'], 'the stored report keeps it');
  // the usual case has no `also` field at all
  const plain = reportFor({ ...JSON.parse(JSON.stringify(s)), turn: 1, seen: { ...s.seen, beats: [] } }, []);
  assert.equal('also' in plain, false);
});

test('C7 pacing (6.4): Strand reports from turn 5; his token, Join and orders wait for that beat', () => {
  // a saved Wren: he is with you from turn 1, but his column beat waits until RULES.columnFrom
  let s = newCampaign2(5, { legacy: canonLegacy('watch'), level: 'standard' });
  s = finishProving(s, { won: true }).state;
  const beats = [];
  for (let t = 0; t < 6; t++) {
    const rep = reportFor(s, []);
    if (rep.beat) beats.push([rep.state.turn, rep.beat]);
    const st = { ...rep.state, phase: 'orders' };
    if (st.detachment.have && !st.seen.beats.includes('column')) {
      assert.equal(detachOutcome(st, 'move', 'landing').blocked, 'none', `turn ${st.turn}: no order before his beat`);
      assert.ok(legalOps(st).every((o) => !o.can || !o.can.join), `turn ${st.turn}: no Join before his beat`);
    }
    s = enemyPhase(launch(st, { op: 'standby' }).state).state;
  }
  const col = beats.find(([, b]) => b === 'column');
  assert.ok(col && col[0] >= RULES.columnFrom, `column on turn ${col && col[0]}`);
  assert.equal(RULES.detachFrom, DETACH_FROM);
});

test('C7: a called host that takes the last allied start clears Join; launching both is refused (5.8)', () => {
  // Plumb Station's relief: Mott on one allied start, Burl's host on the other: no start is left for the Detachment
  const s = orders({ turn: 7, hold: ['cullet'], compacts: ['burl'], strandAt: 'landing' });
  s.seen.beats.push('column');
  const o = legalOps(s).find((x) => x.op === 'relieve');
  assert.ok(o && o.can.join && o.can.burl, 'each alone is offered');
  const both = { op: 'relieve', sys: 'plumb', join: true, host: 'burl' };
  assert.equal(isLegal(s, both), false);
  assert.deepEqual(settleToggles(s, both), { ...both, join: false });
  assert.equal(isLegal(s, settleToggles(s, both)), true);
  assert.equal(buildBattle(s, both).card.toggles.join.blocked, 'full');
  // without the host, Join stays
  assert.deepEqual(settleToggles(s, { op: 'relieve', sys: 'plumb', join: true }), { op: 'relieve', sys: 'plumb', join: true });
});

test('C8 review: the Charter road\'s Breaking gate reads the lowest level fought (as the medal does), and the level is fixed once the ending is due', () => {
  const at = (level, lowest, proof) => {
    const s = fixtureState2({ turn: 14, level, board: 'charter' });
    return { ...s, phase: 'decision', proof, flags: { ...s.flags, finale: 'storm' }, record: { ...s.record, lowest } };
  };
  // decision 2 (12.3 #39): proof 3 is enough on Standard and Hard at the decision, never on Easy
  for (const level of ['standard', 'hard']) assert.ok(endings(at(level, level, 3)).includes('breaking'), level);
  assert.ok(!endings(at('easy', 'easy', 3)).includes('breaking'));
  assert.ok(endings(at('easy', 'easy', 4)).includes('breaking'));
  // a battle fought on Easy keeps Easy's gate, whatever the level is set to now
  assert.equal(breakingNeed(at('standard', 'easy', 3)), 4);
  assert.ok(!endings(at('hard', 'easy', 3)).includes('breaking'));
  // set to Easy now (the next battle will be fought on it): Easy's gate already
  assert.equal(breakingNeed({ ...at('easy', 'standard', 3), phase: 'orders' }), 4);
  assert.equal(breakingNeed(at('easy', 'standard', 3), 'mutiny'), 3, 'the Mutiny road is 3 on every level');
  // the repro: Easy, proof 3, switch to Standard after the finale: refused, so the Breaking stays shut
  assert.throws(() => applyFree(at('easy', 'easy', 3), { a: 'level', level: 'standard' }), /ending is due/);
  assert.doesNotThrow(() => applyFree({ ...at('easy', 'easy', 3), phase: 'orders' }, { a: 'level', level: 'standard' }));
});
