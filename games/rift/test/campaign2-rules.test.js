// Chapter 2's rules (docs/CHAPTER2.md 5, 9; 11.5 campaign2-rules): supply with every stance; the Draw's net pips and
// levels; light, dark and the claw-back; relay effects; cores; one Workshop purchase per turn; trust only after the
// voice has spoken; the Compact gates; the Hearing's three buttons; the militia ally; Patience's bands, Withdraw and
// dock; Recon, flak and jamming; Detachment outcomes; request deadlines; one strike per turn; endings; medals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureState2, supplied, inReach, buildBattle } from '../src/campaign/ch2/setup.js';
import {
  RULES, legalOps, applyFree, launch, applyResult, enemyPhase, relayCount, drawPace, drawProjection, buyBlocked, itemCost, compactBlocked,
  hearingBlocked, reconBlocked, reconRisk, reconReach, detachOutcome, strikesDue, strikeTarget, strikeStrength, endings, endingsSheet, medal,
  reportFor, isLegal, workshopRows, mapIntel, header, commendations, epilogue, legacyOf2, isChapter2, currentBattle, restartBattle,
} from '../src/campaign/ch2/rules.js';
import { canonLegacy } from '../src/campaign/ch2/legacy.js';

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
  assert.equal(buyBlocked(s, 'anchors'), 'needs');
  s = free(s, { a: 'buy', item: 'jackrigs' });
  assert.equal(s.cores, 1);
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
  assert.equal(detachOutcome(orders({ turn: 5 }), 'take', 'quill').blocked, 'early');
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
  const noLit = reportFor({ ...fixtureState2({ turn: 7, hold: ['cullet'], dark: ['gall'] }), phase: 'report', report: null }, []).state;
  assert.ok(!noLit.requests.some((q) => q.id === 'survey'));
  const lit = reportFor({ ...fixtureState2({ turn: 7, hold: ['cullet'], lit: ['gall'] }), phase: 'report', report: null }, []).state;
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
  assert.deepEqual(endings({ ...s, proof: 3, board: 'charter' }), ['well'], 'the Charter road needs proof 4');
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
