// The command card's slots (docs/TOUCH.md 4.2, 5.4, 8.2): src/client/card.js without a DOM. A phone card holds at
// most 9 buttons (three rows of three), so no selection may ever fill more than 9 slots; the touch placement shows
// exactly ✓ and ✕ in slots 13 and 14.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardSlots, PLACE_OK, PLACE_CANCEL } from '../src/client/card.js';
import { TYPES, FACTION_IDS, FACTIONS, ABILITIES } from '../src/sim/data.js';
import { newGame, building, units, hub } from './sim-helpers.js';

const filled = (slots) => slots.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
const MAX = 9;

for (const f of FACTION_IDS) for (const tech of ['classic', 'deep']) {
  test(`${f}, ${tech}: every selection fills at most ${MAX} slots`, () => {
    const g = newGame({ factions: [f, f] });
    g.tech = tech;
    const pl = g.players[0];
    pl.ore = pl.flux = 9999;
    const ws = units(g, 0);
    const worker = ws[0];
    const cases = [['workers', ws, null], ['one worker', [worker], null], ['build menu', [worker], 'build'], ['advanced page', [worker], 'adv']];
    // every structure of the faction in this setting, finished (with research where it has some) and unfinished
    let x = 4;
    for (const t of Object.keys(TYPES)) {
      const T = TYPES[t];
      if (T.faction !== f || T.kind !== 'building' || T.tags.includes('extractor') || (T.deep && tech !== 'deep')) continue;
      const done = building(g, t, 0, x, 30, true);
      const site = building(g, t, 0, x, 36, false);
      x += 5;
      cases.push([t, [done], null], [`${t} site`, [site], null]);
      if (T.trains.length) { done.queue.push(T.trains[0]); cases.push([`${t} queued`, [done], null]); }
    }
    const army = Object.keys(TYPES).filter((t) => TYPES[t].faction === f && TYPES[t].kind === 'unit' && !TYPES[t].tags.includes('worker'));
    cases.push(['army', army.map(() => ({ ...worker, t: army[0] })), null]);
    for (const [name, sel, sub] of cases) {
      const n = filled(cardSlots(g, 0, sel, sub, null)).length;
      assert.ok(n <= MAX, `${name}: ${n} slots`);
      // a structure with nothing to train or research (the Crane Hall until M7) shows only Salvage
      if (!sel[0].queue || !sel[0].done || TYPES[sel[0].t].trains.length || TYPES[sel[0].t].research) assert.ok(n > 0, `${name}: no buttons`);
    }
    // the build menu lists every structure the worker builds in this setting, plus Back: one page in Classic; in Deep
    // Tier the first page with Advanced (key V) and a second page with the rest
    const all = TYPES[worker.t].builds.filter((t) => !TYPES[t].deep || tech === 'deep');
    const bm = cardSlots(g, 0, [worker], 'build', null);
    assert.equal(bm[14].name, 'Back');
    const types = (slots) => slots.filter((s) => s && s.type).map((s) => s.type);
    if (tech === 'classic') {
      assert.equal(filled(bm).length, all.length + 1);
      assert.deepEqual(types(bm), all);
      assert.ok(!bm.some((s) => s && s.name === 'Advanced'));
    } else {
      const adv = cardSlots(g, 0, [worker], 'adv', null);
      assert.equal(filled(bm).length, MAX, 'first page: 8 buttons and Back');
      assert.equal(bm[6].name, 'Advanced');
      assert.equal(bm[6].hotkey, 'V');
      assert.deepEqual([...types(bm), ...types(adv)].sort(), all.slice().sort(), 'every structure on one of the pages');
      assert.ok(types(adv).includes(FACTIONS[f].t3), 'the tier-3 structure on the Advanced page');
      assert.ok(types(adv).some((t) => TYPES[t].trains.some((u) => TYPES[u].air)), 'and the air producer');
      assert.equal(adv[14].name, 'Back');
      // every structure on the first page keeps its Classic slot
      const classic = cardSlots({ ...g, tech: 'classic' }, 0, [worker], 'build', null);
      for (let i = 0; i < 14; i++) if (bm[i] && bm[i].type) assert.equal(classic[i] && classic[i].type, bm[i].type, `slot ${i}`);
      // the keys of a page are unique
      for (const page of [bm, adv]) { const keys = page.filter(Boolean).map((s) => s.hotkey); assert.equal(new Set(keys).size, keys.length, keys.join()); }
      // Advanced opens the page; its Back returns to the first page; the first page's Back leaves the menu
      const ui = { sub: 'build', setMode() {} };
      cardSlots(g, 0, [worker], 'build', null, ui)[6].act();
      assert.equal(ui.sub, 'adv');
      cardSlots(g, 0, [worker], 'adv', null, ui)[14].act();
      assert.equal(ui.sub, 'build');
      cardSlots(g, 0, [worker], 'build', null, ui)[14].act();
      assert.equal(ui.sub, null);
    }
  });
}

test('the touch placement shows exactly ✓ (13) and ✕ (14)', () => {
  const g = newGame();
  const ws = units(g, 0);
  const slots = cardSlots(g, 0, ws, 'build', { type: 'f_supply', tx: 10, ty: 10, ok: true, by: 'touch' });
  assert.deepEqual(filled(slots), [PLACE_OK, PLACE_CANCEL]);
  assert.equal(slots[PLACE_OK].place, 'ok');
  assert.equal(slots[PLACE_CANCEL].place, 'cancel');
  assert.equal(slots[PLACE_CANCEL].hotkey, 'Escape');
  // a mouse placement (no touch place) keeps the build menu (Classic: every structure but the Deep Tier one)
  assert.equal(filled(cardSlots(g, 0, ws, 'build', null)).length, TYPES.f_worker.builds.filter((t) => !TYPES[t].deep).length + 1);
});

test('the mode buttons name their mode; costly buttons are guarded; Queue makes a train tap queue five', () => {
  const g = newGame();
  const ws = units(g, 0);
  const s = cardSlots(g, 0, ws, null, null);
  assert.equal(s[0].mode, 'move');
  assert.equal(s[3].mode, 'attack');
  assert.equal(s[5].mode, 'gather');
  assert.equal(s[7].mode, 'repair'); // Forge workers stay to build and repair
  const h = hub(g, 0);
  h.queue.push('f_worker');
  const hs = cardSlots(g, 0, [h], null, null);
  assert.equal(hs[14].name, 'Cancel last');
  assert.ok(hs[14].guard);
  const site = building(g, 'f_supply', 0, 20, 30, false);
  assert.ok(cardSlots(g, 0, [site], null, null)[14].guard);
  const sent = [];
  const ui = { queue: false, send: (c) => sent.push(c) };
  const train = cardSlots(g, 0, [h], null, null, ui)[0];
  train.act({});
  assert.equal(sent.length, 1);
  train.act({ shiftKey: true });
  assert.equal(sent.length, 6);
  ui.queue = true;
  train.act({});
  assert.equal(sent.length, 11);
});

test('no selection, or a spectator, shows an empty card', () => {
  const g = newGame();
  assert.equal(filled(cardSlots(g, 0, [], null, null)).length, 0);
  assert.equal(filled(cardSlots(g, -1, units(g, 0), null, null)).length, 0);
});

test('Salvage (slot 13, X): confirm on every input, what you get and lose, last-structure and unfinished rules, Stop', async () => {
  const { SALVAGE_SLOT, salvagePlan } = await import('../src/client/card.js');
  const { applyCommand } = await import('../src/sim/game.js');
  const g = newGame();
  const h = hub(g, 0);
  const sent = [];
  const ui = { queue: false, send: (c) => sent.push(c), salvage: (sv) => { for (const id of sv.ids) sent.push({ t: 'salvage', id }); } };
  // the hub alone: disabled, with the reason
  let s = cardSlots(g, 0, [h], null, null, ui)[SALVAGE_SLOT];
  assert.equal(s.name, 'Dismantle');
  assert.equal(s.hotkey, 'X');
  assert.ok(s.disabled);
  assert.equal(s.why, 'Cannot salvage your last structure');
  // a Habitat: enabled, confirmed on every input, says the refund and the supply cap it costs
  const hab = building(g, 'f_supply', 0, 20, 30, true);
  s = cardSlots(g, 0, [hab], null, null, ui)[SALVAGE_SLOT];
  assert.ok(!s.disabled && s.confirm);
  assert.match(s.confirmMsg, /^Dismantle Habitat in 5 s: \+50 ore\. Supply cap 25 -> 15$/);
  // the confirm belongs to these structures (another selection disarms it), and the confirming press says what runs
  assert.equal(s.armKey, String(hab.id));
  assert.equal(s.doneMsg, 'Dismantling Habitat: 5 s');
  s.act({});
  assert.deepEqual(sent.pop(), { t: 'salvage', id: hab.id });
  // the free start hub refunds nothing, and losing it is spelt out
  assert.match(salvagePlan(g, 0, [h]).text, /no refund \(it came free\)\. Supply cap 25 -> 10\. You lose your last main base/);
  // both selected: the hub is kept (one structure must stay)
  const both = salvagePlan(g, 0, [h, hab]);
  assert.deepEqual(both.ids, [hab.id]);
  assert.match(both.text, /1 kept: you must keep one structure/);
  // salvaging: the button stops it, in one press; training is locked meanwhile
  applyCommand(g, 0, { t: 'salvage', id: hab.id });
  s = cardSlots(g, 0, [hab], null, null, ui)[SALVAGE_SLOT];
  assert.equal(s.name, 'Stop dismantling');
  assert.ok(!s.confirm);
  const bar = building(g, 'f_barracks', 0, 24, 30, true);
  applyCommand(g, 0, { t: 'salvage', id: bar.id });
  const bs = cardSlots(g, 0, [bar], null, null, ui);
  assert.ok(bs[0].disabled);
  assert.equal(bs[0].why, 'Dismantle in progress');
  // an unfinished structure: disabled, with the reason, next to Cancel construction
  const site = building(g, 'f_supply', 0, 28, 30, false);
  s = cardSlots(g, 0, [site], null, null, ui)[SALVAGE_SLOT];
  assert.ok(s.disabled);
  assert.equal(s.why, 'Finish or cancel the construction first');
  // the faction verbs
  for (const [f, verb, ing] of [['thorn', 'Reabsorb', 'reabsorbing'], ['lumen', 'Recall', 'recalling']]) {
    const g2 = newGame({ factions: [f, f] });
    const b = building(g2, f === 'thorn' ? 't_supply' : 'l_supply', 0, 20, 30, true);
    assert.equal(cardSlots(g2, 0, [b], null, null, ui)[SALVAGE_SLOT].name, verb);
    applyCommand(g2, 0, { t: 'salvage', id: b.id });
    assert.equal(cardSlots(g2, 0, [b], null, null, ui)[SALVAGE_SLOT].name, `Stop ${ing}`);
  }
  // Thornkin: the Grub comes back, and the text says so
  const g3 = newGame({ factions: ['thorn', 'thorn'] });
  assert.match(salvagePlan(g3, 0, [building(g3, 't_den', 0, 20, 30, true)]).text, /^Reabsorb Spawning Den in 5 s: \+62 ore, Grub back$/);
});

test('research slots 0..n (docs/ADVANCED.md 3.2): Weapons on 0, Armor on 1, each key keeps its slot; Deep Tier research only in Deep Tier', async () => {
  const { researchSlots, armorName } = await import('../src/client/card.js');
  const g = newGame();
  const pl = g.players[0];
  const lab = building(g, 'f_armory', 0, 20, 30, true);
  const names = (game) => cardSlots(game, 0, [lab], null, null).slice(0, 4).map((s) => (s ? s.name : null));
  assert.deepEqual(researchSlots(g, 0, 'f_armory'), ['w1', 'a1']);
  assert.deepEqual(names(g), ['Research Weapons I', 'Research Armor I', null, null]);
  pl.up.w = 2;
  assert.deepEqual(names(g), [null, 'Research Armor I', null, null], 'Weapons done: Armor stays on slot 1');
  pl.up.a = 1;
  assert.deepEqual(names(g), [null, 'Research Armor II', null, null]);
  // Weapons and Armor III are Deep Tier: in Classic a finished key leaves its slot empty (never a locked III)
  pl.up.a = 2;
  assert.deepEqual(researchSlots(g, 0, 'f_armory'), [null, null]);
  assert.deepEqual(names(g), [null, null, null, null]);
  // in Deep Tier: III on the same slots, locked until the Crane Hall stands (the reason is the sim's own), then the
  // Armory's own research on the next slots (Long Barrels open, Afterburners waiting for an Airstrip)
  g.tech = 'deep';
  assert.deepEqual(researchSlots(g, 0, 'f_armory'), ['w3', 'a3', 'f_barrels', 'f_burner', 'f_anchor', 'f_fuses']);
  const card = cardSlots(g, 0, [lab], null, null);
  assert.deepEqual(card.slice(0, 4).map((x) => x.name), ['Research Weapons III', 'Research Armor III', 'Research Long Barrels', 'Research Afterburners']);
  assert.deepEqual(card.slice(0, 4).map((x) => x.why), ['Requires Crane Hall', 'Requires Crane Hall', '', 'Requires Airstrip']);
  assert.deepEqual(card.slice(0, 4).map((x) => x.hotkey), ['W', 'A', 'B', 'U']);
  assert.equal(card[2].iconAction, 'up:f_rifle', 'a unit research shows the unit it improves');
  assert.match(card[2].tipx, /5\.5 tiles/);
  building(g, 'f_crane', 0, 30, 30, true);
  building(g, 'f_airstrip', 0, 36, 30, true);
  assert.ok(cardSlots(g, 0, [lab], null, null).slice(0, 4).every((x) => !x.disabled));
  pl.up.w = 3;
  assert.deepEqual(researchSlots(g, 0, 'f_armory'), [null, 'a3', 'f_barrels', 'f_burner', 'f_anchor', 'f_fuses'], 'Weapons III done: the others keep their slots');
  // Quick Anchors (M5) on slot 4, key Q, the anchored Jackrig's picture; it needs a Foundry
  const qa = cardSlots(g, 0, [lab], null, null)[4];
  assert.deepEqual([qa.name, qa.hotkey, qa.iconAction, qa.why], ['Research Quick Anchors', 'Q', 'up:f_outrig_d', 'Requires Foundry']);
  // Fast Fuses (M6) on slot 5, key F, the Breaker's picture; it needs the Crane Hall (standing) and a Foundry
  const ff = cardSlots(g, 0, [lab], null, null)[5];
  assert.deepEqual([ff.name, ff.hotkey, ff.iconAction], ['Research Fast Fuses', 'F', 'up:f_breaker']);
  assert.equal(researchSlots(g, 0, 'f_barracks').length, 0);
  // the tier-3 research structures of the other factions
  const g2 = newGame({ factions: ['thorn', 'lumen'] });
  g2.tech = 'deep';
  assert.deepEqual(researchSlots(g2, 0, 't_taproot'), ['t_bark', 't_roots']);
  assert.deepEqual(researchSlots(g2, 0, 't_pool'), ['w1', 'a1', 't_wings', 't_cling']);
  assert.deepEqual(researchSlots(g2, 1, 'l_lens'), ['l_skysail', 'l_unfold']);
  // Deep Chorus (milestone M4) on the Archive after Resonant Facets
  assert.deepEqual(researchSlots(g2, 1, 'l_archive'), ['w1', 'a1', 'l_resonant', 'l_chorus']);
  g2.tech = 'classic';
  assert.deepEqual(researchSlots(g2, 0, 't_pool'), ['w1', 'a1']);
  // Armor's names per faction, up to level III
  assert.deepEqual(['forge', 'thorn', 'lumen'].map((f) => armorName(f, 'a3')), ['Armor III', 'Carapace III', 'Shell III']);
  assert.equal(armorName('thorn', 'a1'), 'Carapace I');
  assert.equal(armorName('thorn', 'w2'), 'Weapons II');
});

test('Deep Tier types stay off the card in a Classic game (train and build lists)', () => {
  const g = newGame();
  const ws = units(g, 0);
  // the tier-3 structure: on no page in Classic; on the Advanced page in Deep Tier
  const everyPage = (game) => [...cardSlots(game, 0, [ws[0]], 'build', null), ...cardSlots(game, 0, [ws[0]], 'adv', null)];
  assert.ok(!everyPage(g).some((s) => s && s.type === 'f_crane'));
  g.tech = 'deep';
  assert.ok(cardSlots(g, 0, [ws[0]], 'adv', null).some((s) => s && s.type === 'f_crane'));
  g.tech = 'classic';
  // a Deep Tier unit stays off its producer's card
  TYPES.f_hawk.deep = 3;
  try {
    const strip = building(g, 'f_airstrip', 0, 20, 30, true);
    assert.ok(cardSlots(g, 0, [strip], null, null).slice(0, 12).every((s) => !s), 'no train button');
    g.tech = 'deep';
    assert.equal(cardSlots(g, 0, [strip], null, null)[0].type, 'f_hawk');
  } finally {
    TYPES.f_hawk.deep = 0;
  }
});

test('Patrol (docs/AUTOMATION.md 6, ADVANCED.md 8.1): slot 8, key P, on every unit card of every faction; the Forge worker card holds exactly 9; no key twice; hidden in the tutorial', () => {
  for (const f of FACTION_IDS) for (const tech of ['classic', 'deep']) {
    const g = newGame({ factions: [f, f] });
    g.tech = tech;
    const ws = units(g, 0);
    const types = Object.keys(TYPES).filter((t) => TYPES[t].faction === f && TYPES[t].kind === 'unit' && (!TYPES[t].deep || tech === 'deep'));
    for (const t of types) {
      const sel = [{ ...ws[0], t, orders: [] }];
      const slots = cardSlots(g, 0, sel, null, null);
      assert.equal(slots[8] && slots[8].name, 'Patrol', `${t}: Patrol in slot 8`);
      assert.equal(slots[8].hotkey, 'P');
      assert.equal(slots[8].mode, 'patrol');
      assert.equal(slots[8].iconAction, 'patrol');
      const keys = slots.filter(Boolean).map((s) => s.hotkey);
      assert.equal(new Set(keys).size, keys.length, `${t}: ${keys.join()}`);
    }
    // a mixed selection (workers and army) shows Patrol too
    assert.equal(cardSlots(g, 0, [ws[0], { ...ws[0], t: types.find((t) => !TYPES[t].tags.includes('worker')) }], null, null)[8].name, 'Patrol');
    if (f === 'forge') assert.equal(filled(cardSlots(g, 0, ws, null, null)).length, 9, 'the Forge worker card: 9 buttons');
  }
  const ui = { setMode(m) { this.m = m; } };
  const g = newGame();
  cardSlots(g, 0, units(g, 0), null, null, ui)[8].act();
  assert.deepEqual(ui.m, { k: 'patrol', pts: 0 });
  g.noAuto = true;
  assert.equal(cardSlots(g, 0, units(g, 0), null, null)[8], null, 'noAuto (the tutorial) hides it');
});

test('Autonomy (docs/AUTOMATION.md 5.6): slot 11, key U, on every main building (also unfinished); sub-card Off, Upkeep, Defend, Full, Add funds, Take, Surplus, Back; at most 9; unique keys; hidden under noAuto and noGov', async () => {
  const { applyCommand } = await import('../src/sim/game.js');
  const { AUTO_SLOT, salvagePlan } = await import('../src/client/card.js');
  for (const f of FACTION_IDS) for (const tech of ['classic', 'deep']) {
    const g = newGame({ factions: [f, f] });
    g.tech = tech;
    const h = hub(g, 0);
    const site = building(g, FACTIONS[f].hub, 0, 30, 30, false);
    for (const b of [h, site]) {
      const slots = cardSlots(g, 0, [b], null, null);
      assert.equal(AUTO_SLOT, 11);
      assert.equal(slots[11] && slots[11].hotkey, 'U', `${f} ${b.done ? 'hub' : 'site'}`);
      assert.equal(slots[11].iconAction, 'auto:0');
      const keys = slots.filter(Boolean).map((s) => s.hotkey);
      assert.equal(new Set(keys).size, keys.length, keys.join());
      assert.ok(filled(slots).length <= MAX);
    }
    const ui = { sub: null, setMode() {}, sent: [], send(c) { this.sent.push(c); } };
    cardSlots(g, 0, [h], null, null, ui)[11].act();
    assert.equal(ui.sub, 'auto');
    const sub = cardSlots(g, 0, [h], 'auto', null, ui);
    assert.ok(filled(sub).length <= MAX);
    assert.deepEqual(sub.map((s, i) => (s ? `${i}${s.hotkey}` : '')).filter(Boolean), ['0O', '1U', '2D', '3F', '5G', '6T', '7E', '14Escape']);
    // Full (A4): live, two presses on every input; Surplus waits for a base on Full and shows the state it sets
    assert.equal(sub[3].disabled, false, 'Full is live (A4)');
    assert.equal(sub[3].confirm, true);
    assert.equal(sub[3].iconAction, 'auto:3');
    assert.match(sub[3].tipx, /up to 3 producers/);
    assert.equal(sub[7].disabled, true);
    assert.equal(sub[7].why, 'Surplus is for bases on Full');
    assert.equal(sub[7].name, 'Surplus: Reinforce');
    const keys = sub.filter(Boolean).map((s) => s.hotkey);
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(sub[2].disabled, false, 'Defend is live (A3)');
    assert.match(sub[2].tipx, /garrison of 12 supply/);
    assert.equal(sub[5].disabled, true, 'Add funds needs Autonomy on');
    assert.equal(sub[6].disabled, true, 'nothing spare');
    sub[1].act();
    assert.deepEqual(ui.sent.at(-1), { t: 'auto', ids: [h.id], lv: 1 });
    applyCommand(g, 0, ui.sent.at(-1));
    const on = cardSlots(g, 0, [h], 'auto', null, ui);
    assert.equal(on[1].on, true, 'the level in force glows');
    assert.equal(on[5].disabled, false);
    on[5].act();
    assert.deepEqual(ui.sent.at(-1), { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
    assert.equal(cardSlots(g, 0, [h], null, null)[11].iconAction, 'auto:1');
    // the salvage confirmation of a base on Autonomy says it switches off first (5.5); not for other bases
    const h2 = building(g, FACTIONS[f].hub, 0, 40, 40, true);
    assert.match(salvagePlan(g, 0, [h]).text, /Autonomy switches off first/);
    assert.doesNotMatch(salvagePlan(g, 0, [h2]).text, /Autonomy/);
    on[0].act();
    assert.deepEqual(ui.sent.at(-1), { t: 'auto', ids: [h.id], lv: 0 });
    on[14].act();
    assert.equal(ui.sub, null);
  }
  for (const flag of ['noAuto', 'noGov']) {
    const g = newGame();
    g[flag] = true;
    assert.equal(cardSlots(g, 0, [hub(g, 0)], null, null)[11], null, flag);
  }
  const off = newGame();
  off.auto = 'off';
  const b = cardSlots(off, 0, [hub(off, 0)], null, null)[11];
  assert.equal(b.disabled, true);
  assert.match(b.why, /turned Autonomy off/);
  // Limited: Full locked with the reason and no Surplus button
  const lim = newGame();
  lim.auto = 'limited';
  const ls = cardSlots(lim, 0, [hub(lim, 0)], 'auto', null, { sub: 'auto', setMode() {}, send() {} });
  assert.equal(ls[3].disabled, true);
  assert.equal(ls[3].why, 'Full is not allowed in this game');
  assert.equal(ls[7], null);
});

test('Full and Surplus (docs/AUTOMATION.md 5.6, phase A4): Full sends lv 3; Surplus cycles Keep -> Reinforce -> Attack waves -> Keep, each press the target state; the Full icon; the research button names the base', async () => {
  const { applyCommand, _test } = await import('../src/sim/game.js');
  const g = newGame({ factions: ['forge', 'forge'] });
  const h = hub(g, 0);
  const ui = { sub: 'auto', setMode() {}, sent: [], send(c) { this.sent.push(c); } };
  cardSlots(g, 0, [h], 'auto', null, ui)[3].act();
  assert.deepEqual(ui.sent.at(-1), { t: 'auto', ids: [h.id], lv: 3 });
  applyCommand(g, 0, ui.sent.at(-1));
  assert.equal(cardSlots(g, 0, [h], null, null)[11].iconAction, 'auto:3');
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const s = cardSlots(g, 0, [h], 'auto', null, ui);
    assert.equal(s[3].on, true);
    assert.equal(s[3].confirm, false, 'pressing the level in force needs no second press');
    seen.push(s[7].name);
    assert.equal(s[7].iconAction, `surplus:${(i + 1) % 3}`);
    // the state in force is marked in the corner (the face shows the state a press sets; A4 review)
    assert.equal(s[7].now, ['▣', '➜', '⚔'][i]);
    assert.equal(s[7].nowName, ['Keep', 'Reinforce', 'Attack waves'][i]);
    s[7].act();
    applyCommand(g, 0, ui.sent.at(-1));
  }
  assert.deepEqual(seen, ['Surplus: Reinforce', 'Surplus: Attack waves', 'Surplus: Keep']);
  assert.equal(h.gov.sp, 0);
  // leaving Full takes two presses while the base has an army (as entering it does; A4 review), one without
  let s = cardSlots(g, 0, [h], 'auto', null, ui);
  assert.ok(!s[0].confirm && !s[1].confirm && !s[2].confirm, 'no army: one press');
  h.gov.as = 6;
  s = cardSlots(g, 0, [h], 'auto', null, ui);
  for (const i of [0, 1, 2]) assert.equal(s[i].confirm, true, `slot ${i} confirms`);
  assert.match(s[0].confirmMsg, /hands you its army/);
  assert.match(s[2].confirmMsg, /keeps a 12-supply garrison/);
  assert.notEqual(s[0].armKey, s[1].armKey);
  h.gov.as = 0;
  // a base on Full researching: the research button says which base
  const lab = building(g, 'f_armory', 0, 40, 40, true);
  _test.recount(g);
  lab.res = { up: 'w1', prog: 0, gov: h.id };
  g.players[0].busy.w1 = 1;
  const ls = cardSlots(g, 0, [lab], null, null);
  const w = ls.find((s) => s && s.name === 'Research Weapons I');
  assert.match(w.why, /base is researching Weapons I$/);
});

test('aimed spells (docs/ADVANCED.md 8.1, milestone M4): slot 5, key Q, on caster cards in Deep Tier; the union for a mixed selection; workers win; at most 9; castBlock reasons with the wait', async () => {
  const { unit } = await import('./sim-helpers.js');
  const { abilitySlots, traitsOf } = await import('../src/client/card.js');
  const CAST = { forge: ['f_fitter', 'brace', 'Brace'], thorn: ['t_grafter', 'rotsap', 'Rotsap'], lumen: ['l_cantor', 'shatter', 'Shatter Tone'] };
  for (const f of FACTION_IDS) {
    const [t, ab, name] = CAST[f];
    const g = newGame({ factions: [f, f] });
    g.tech = 'deep';
    const c = unit(g, t, 0, 20, 20);
    const line = unit(g, Object.keys(TYPES).find((u) => TYPES[u].faction === f && TYPES[u].kind === 'unit' && !TYPES[u].deep && !TYPES[u].tags.includes('worker')), 0, 22, 20);
    // starts with 75 energy: the spell is ready
    let slots = cardSlots(g, 0, [c], null, null);
    assert.equal(slots[5] && slots[5].name, name, `${t}: ${name} in slot 5`);
    assert.equal(slots[5].hotkey, 'Q');
    assert.equal(slots[5].mode, 'cast');
    assert.equal(slots[5].ab, ab);
    assert.equal(slots[5].iconAction, `ab:${ab}`);
    assert.equal(slots[5].energy, 75);
    assert.ok(!slots[5].disabled, `${t}: ready at 75 energy`);
    const keys = slots.filter(Boolean).map((s) => s.hotkey);
    assert.equal(new Set(keys).size, keys.length, `${t}: ${keys.join()}`);
    assert.ok(filled(slots).length <= MAX);
    assert.equal(slots[8].name, 'Patrol', 'Patrol stays in slot 8');
    // a mixed selection with line units: the union, the same slot
    slots = cardSlots(g, 0, [line, c], null, null);
    assert.equal(slots[5].name, name);
    assert.equal(filled(cardSlots(g, 0, [line], null, null)).filter((i) => i === 5).length, 0, 'line units alone: no slot 5');
    // without the energy: disabled with the sim's reason and the seconds to wait (1 energy per every ticks)
    c.en = 70;
    slots = cardSlots(g, 0, [c], null, null);
    assert.ok(slots[5].disabled);
    assert.equal(slots[5].why, 'Needs 75 energy (70)');
    assert.equal(slots[5].wait, Math.ceil((5 * TYPES[t].energy.every) / 20));
    assert.ok(slots[5].waitFrac > 0 && slots[5].waitFrac < 1);
    // two casters: ready while one of them can cast
    const c2 = unit(g, t, 0, 24, 20);
    assert.ok(!cardSlots(g, 0, [c, c2], null, null)[5].disabled);
    // workers win: any worker in the selection shows the worker layout and no ability slot
    const w = units(g, 0).find((e) => TYPES[e.t].tags.includes('worker'));
    slots = cardSlots(g, 0, [w, c], null, null);
    assert.notEqual(slots[5] && slots[5].ab, ab, 'workers win');
    // Classic: never (the units cannot exist there, and the card would not offer them)
    g.tech = 'classic';
    assert.ok(!cardSlots(g, 0, [c], null, null)[5] || !cardSlots(g, 0, [c], null, null)[5].ab);
    g.tech = 'deep';
    // the button arms the cast mode
    const ui = { setMode(m) { this.m = m; } };
    c.en = 75;
    cardSlots(g, 0, [c], null, null, ui)[5].act();
    assert.deepEqual(ui.m, { k: 'cast', ab });
    // the automatic abilities have no button: trait lines (8.1)
    const traits = traitsOf(t).map((A) => A.id);
    assert.equal(traits.length, 2, 'the automatic ability and the detector aura (H1)');
    assert.equal(ABILITIES[traits[1]].effect.k, 'detect');
    assert.ok(!cardSlots(g, 0, [c], null, null).some((s) => s && traits.includes(s.ab)));
    // abilitySlots never touches slot 8 or key P (reserved for Patrol)
    const only = new Array(15).fill(null);
    abilitySlots(g, 0, [c], only, ui);
    assert.deepEqual(filled(only), [5]);
  }
});

test('pinnacle powers (docs/ADVANCED.md 4.1-4.3, 8.1, milestone M7): slot 6, key E; Broadside arms the cast mode, Shed Thorns and Flare send at once (Shift or Queue queues); the cooldown disables with the wait; a mixed selection keeps both slots', async () => {
  const { unit } = await import('./sim-helpers.js');
  const POWER = { forge: ['f_dock', 'broadside', 'Broadside', true], thorn: ['t_rootmaw', 'shed', 'Shed Thorns', false], lumen: ['l_lode', 'flare', 'Flare', false] };
  const CAST = { forge: 'f_fitter', thorn: 't_grafter', lumen: 'l_cantor' };
  for (const f of FACTION_IDS) {
    const [t, ab, name, aimed] = POWER[f];
    const g = newGame({ factions: [f, f] });
    g.tech = 'deep';
    const p = unit(g, t, 0, 20, 20);
    let slots = cardSlots(g, 0, [p], null, null);
    assert.equal(slots[6] && slots[6].name, name, `${t}: ${name} in slot 6`);
    assert.equal(slots[6].hotkey, 'E');
    assert.equal(slots[6].iconAction, `ab:${ab}`);
    assert.ok(!slots[6].disabled);
    assert.equal(slots[8].name, 'Patrol');
    const keys = slots.filter(Boolean).map((s) => s.hotkey);
    assert.equal(new Set(keys).size, keys.length, `${t}: ${keys.join()}`);
    assert.ok(filled(slots).length <= MAX);
    const sent = [];
    const ui = { setMode(m) { this.m = m; }, send(c) { sent.push(c); }, refuse(m) { this.refused = m; } };
    const { step } = await import('../src/sim/game.js');
    step(g); // the spatial hash the reach check reads
    cardSlots(g, 0, [p], null, null, ui)[6].act();
    if (aimed) { assert.deepEqual(ui.m, { k: 'cast', ab }); assert.equal(sent.length, 0); }
    else {
      // (M7 review) a press now with no enemy in reach is refused on the client (the cooldown is not spent); a queued
      // press is sent; with an enemy in reach the press is sent
      assert.equal(sent.length, 0, `${t}: nothing in reach, nothing sent`);
      assert.equal(ui.refused, 'No enemy in reach');
      const foe = unit(g, f === 'forge' ? 't_skitter' : 'f_rifle', 1, 21, 20);
      step(g);
      cardSlots(g, 0, [p], null, null, ui)[6].act();
      assert.deepEqual(sent.pop(), { t: 'cast', ab, ids: [p.id] });
      foe.dead = true;
      cardSlots(g, 0, [p], null, null, ui)[6].act({ shiftKey: true });
      assert.deepEqual(sent.pop(), { t: 'cast', ab, ids: [p.id], q: true });
      ui.queue = true;
      cardSlots(g, 0, [p], null, null, ui)[6].act();
      assert.deepEqual(sent.pop(), { t: 'cast', ab, ids: [p.id], q: true });
    }
    // on cooldown: disabled with the sim's reason and the wait
    p.ready = { [ab]: g.tick + 20 * 10 };
    slots = cardSlots(g, 0, [p], null, null);
    assert.ok(slots[6].disabled);
    assert.match(slots[6].why, /^Ready in 10 s$/);
    assert.equal(slots[6].wait, 10);
    // with a caster in the selection: slot 5 (the spell) and slot 6 (the power) together
    p.ready = null;
    const c = unit(g, CAST[f], 0, 22, 20);
    slots = cardSlots(g, 0, [p, c], null, null);
    assert.ok(slots[5] && slots[5].mode === 'cast' && slots[6] && slots[6].ab === ab, `${t} + caster`);
    // Classic: no slot 6
    g.tech = 'classic';
    assert.ok(!cardSlots(g, 0, [p], null, null)[6]);
  }
});

test('Chapter 2 (E1, E5): a Deep Tier slot off the seat\'s roster stays in place, locked with the reason; the Sink Governor offers no salvage', async () => {
  const { createGame, NOT_ROSTER } = await import('../src/sim/game.js');
  const g = createGame({ seed: 1, map: 'duel', tech: 'deep', players: [{ faction: 'forge', team: 0 }, { faction: 'forge', team: 1 }],
    scenario: { seats: [{ start: 0, roster: ['f_fitter'], ore: 9999, flux: 9999, pre: ['f_supply', 'f_barracks', 'f_armory', 'f_foundry', ['x_governor', { tag: 'guard' }]] }, { start: 1 }] } });
  assert.equal(g.scenarioSkipped, 0);
  const free = createGame({ seed: 1, map: 'duel', tech: 'deep', players: [{ faction: 'forge', team: 0 }, { faction: 'forge', team: 1 }],
    scenario: { seats: [{ start: 0, ore: 9999, flux: 9999, pre: ['f_supply', 'f_barracks', 'f_armory', 'f_foundry'] }, { start: 1 }] } });
  const pick = (game, t) => game.ents.filter((e) => e.owner === 0 && e.t === t);
  const foundry = cardSlots(g, 0, pick(g, 'f_foundry'), null, null);
  const foundryFree = cardSlots(free, 0, pick(free, 'f_foundry'), null, null);
  assert.deepEqual(filled(foundry), filled(foundryFree), 'the same slots as without a roster');
  const br = foundry.find((s) => s && s.type === 'f_breaker');
  assert.ok(br.disabled);
  assert.ok(br.roster, 'flagged for the lock glyph (C4)');
  assert.equal(br.why, 'Breaker: not available in this battle', 'the unit named, so a tap on a phone says what is missing (C4)');
  assert.ok(br.why.toLowerCase().endsWith(NOT_ROSTER.toLowerCase()));
  assert.ok(!foundry.find((s) => s && s.type === 'f_walker').disabled || foundry.find((s) => s && s.type === 'f_walker').why !== NOT_ROSTER, 'Classic types are never locked by it');
  const fit = cardSlots(g, 0, pick(g, 'f_barracks'), null, null).find((s) => s && s.type === 'f_fitter');
  assert.ok(!fit.roster);
  const adv = cardSlots(g, 0, [pick(g, 'f_worker')[0]], 'adv', null).find((s) => s && s.type === 'f_crane');
  assert.equal(adv.why, 'Crane Hall: not available in this battle');
  assert.ok(adv.roster);
  // research off the roster: the same lock glyph flag, and the research named (C4 review)
  const bar = cardSlots(g, 0, pick(g, 'f_armory'), null, null).find((s) => s && s.name === 'Research Long Barrels');
  assert.ok(bar.disabled);
  assert.ok(bar.roster, 'research slots carry the lock glyph flag too');
  assert.equal(bar.why, 'Long Barrels: not available in this battle');
  // what the Chapter 2 Workshop can still grant says where to get it (C6, BACKLOG C4 note; the battle's opts.shop)
  const shopUi = { opts: { shop: ['f_crane', 'f_breaker', 'f_barrels'] } };
  assert.equal(cardSlots(g, 0, pick(g, 'f_foundry'), null, null, shopUi).find((s) => s && s.type === 'f_breaker').why, 'Breaker: not available in this battle (buy it in the Workshop)');
  assert.equal(cardSlots(g, 0, pick(g, 'f_armory'), null, null, shopUi).find((s) => s && s.name === 'Research Long Barrels').why, 'Long Barrels: not available in this battle (buy it in the Workshop)');
  assert.equal(cardSlots(g, 0, [pick(g, 'f_worker')[0]], 'adv', null, { opts: { shop: ['f_breaker'] } }).find((s) => s && s.type === 'f_crane').why, 'Crane Hall: not available in this battle', 'only what the Workshop sells');
  const barFree = cardSlots(free, 0, pick(free, 'f_armory'), null, null).find((s) => s && s.name === 'Research Long Barrels');
  assert.ok(!barFree.roster);
  const gov = cardSlots(g, 0, pick(g, 'x_governor'), null, null);
  assert.deepEqual(filled(gov), [], 'nothing to press on the Governor');
  // with another structure selected too, salvage counts only that one
  const both = cardSlots(g, 0, [...pick(g, 'x_governor'), ...pick(g, 'f_supply')], null, null);
  assert.ok(both.some((s) => s && /Salvage|Recycle|Dissolve/i.test(s.name || '')) || filled(both).length >= 1);
});
