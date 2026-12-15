// The command card's slots (docs/TOUCH.md 4.2, 5.4, 8.2): which button sits in which of the 15 slots for a
// selection. Pure apart from the `act` closures, which call the controller (GameUI) only when a button is pressed,
// so Node tests can list the slots of every faction and selection without a DOM (test/card-slots.test.js).
// Hud.buildCard adds the icons (iconType -> iconURL).
//
//   cardSlots(game, seat, sel, sub, place, ui) -> [15] of null | slot
//   sel: the own selected entities; sub: 'build' while the build submenu is open; place: the touch placement
//   (GameUI.place, { by: 'touch' }) or null; ui: the controller (acts only).
//   slot: { label | iconType, hotkey, name, type?, mode?, cost?, supply?, time?, disabled?, why?, tipx?, guard?,
//           act(ev) }
//   mode: the armed mode the button arms ('move'|'attack'|'gather'|'repair'); a non-mouse press while that mode is
//   armed disarms it (3.3). guard: a costly button that takes two taps on touch (3.4).
import { TYPES, FACTIONS, UPGRADES, hasTech } from '../sim/data.js';

export const SLOTS = 15;
/** The touch placement's two slots (2.5): the last row's last two, the same place on every layout. */
export const PLACE_OK = 13, PLACE_CANCEL = 14;

export function armorName(faction, up) {
  const U = UPGRADES[up];
  if (up[0] === 'w') return U.name;
  return (faction === 'thorn' ? 'Carapace ' : faction === 'lumen' ? 'Shell ' : 'Armor ') + (U.level === 1 ? 'I' : 'II');
}

export function cardSlots(game, seat, sel, sub, place, ui = null) {
  const slots = new Array(SLOTS).fill(null);
  const pl = seat >= 0 ? game.players[seat] : null;
  if (!pl || !sel.length) return slots;
  const units = sel.filter((e) => e.orders);
  const builds = sel.filter((e) => e.queue);
  if (place && place.by === 'touch') {
    const T = TYPES[place.type];
    slots[PLACE_OK] = { label: '✓', hotkey: '', name: `Place ${T ? T.name : ''}`.trim(), place: 'ok', tipx: 'Build it where the ghost stands.', act: () => ui.placeConfirm() };
    slots[PLACE_CANCEL] = { label: '✕', hotkey: 'Escape', name: 'Cancel placement', place: 'cancel', act: () => ui.placeCancel() };
    return slots;
  }
  if (sub === 'build' && units.some((e) => TYPES[e.t].builds)) {
    const w = units.find((e) => TYPES[e.t].builds);
    TYPES[w.t].builds.forEach((bt, i) => {
      const T = TYPES[bt];
      const tech = hasTech(game, seat, T.req);
      slots[i] = { iconType: bt, hotkey: T.hotkey, name: `Build ${T.name}`, type: bt, cost: T.cost, time: T.time, disabled: !tech,
        why: tech ? '' : `Requires ${T.req.map((r) => TYPES[r].name).join(', ')}`, act: () => ui.chooseBuild(bt) };
    });
    slots[14] = { label: '↩', hotkey: 'Escape', name: 'Back', act: () => { ui.sub = null; ui.setMode(null); } };
    return slots;
  }
  if (units.length) {
    slots[0] = { label: '➜', hotkey: 'M', name: 'Move', mode: 'move', tipx: 'Move without stopping to fight.', act: () => ui.setMode({ k: 'move' }) };
    slots[1] = { label: '■', hotkey: 'S', name: 'Stop', act: () => ui.send({ t: 'stop', ids: units.map((e) => e.id) }) };
    slots[2] = { label: '✋', hotkey: 'H', name: 'Hold position', tipx: 'Fire at enemies in range without moving.', act: () => ui.send({ t: 'hold', ids: units.map((e) => e.id) }) };
    slots[3] = { label: '⚔', hotkey: 'A', name: 'Attack', mode: 'attack', tipx: 'Attack a target, or attack-move: fight anything on the way.', act: () => ui.setMode({ k: 'attack' }) };
    const workers = units.filter((e) => TYPES[e.t].builds);
    if (workers.length && workers.length === units.length) {
      slots[5] = { label: '⛏', hotkey: 'G', name: 'Gather', mode: 'gather', tipx: 'Gather from an ore node or your extractor.', act: () => ui.setMode({ k: 'gather' }) };
      slots[6] = { label: '⇩', hotkey: 'C', name: 'Return cargo', act: () => ui.send({ t: 'return', ids: workers.map((e) => e.id) }) };
      if (FACTIONS[pl.faction].build === 'stay') slots[7] = { label: '🔧', hotkey: 'R', name: 'Repair', mode: 'repair', tipx: 'Repair a structure or machine (costs a little ore).', act: () => ui.setMode({ k: 'repair' }) };
      slots[10] = { label: '⚒', hotkey: 'B', name: 'Build', tipx: 'Choose a structure to build.', act: () => { ui.sub = 'build'; ui.refreshCard(); } };
    }
    return slots;
  }
  // structures: all of the first selected type
  const t0 = builds[0].t;
  const same = builds.filter((b) => b.t === t0);
  const T0 = TYPES[t0];
  if (!same[0].done) {
    slots[14] = { label: '✖', hotkey: 'Escape', name: 'Cancel construction', guard: true, tipx: 'Refunds 75% of the cost.', act: () => ui.send({ t: 'cancel', id: same[0].id }) };
    return slots;
  }
  T0.trains.forEach((ut, i) => {
    const T = TYPES[ut];
    const tech = hasTech(game, seat, T.req);
    slots[i] = { iconType: ut, hotkey: T.hotkey, name: `Train ${T.name}`, type: ut, cost: T.cost, supply: T.supply, time: T.time, disabled: !tech,
      why: tech ? '' : `Requires ${T.req.map((r) => TYPES[r].name).join(', ')}`,
      // Shift+click, or a tap with Queue on, queues five (3.3)
      act: (ev) => { const n = (ev && ev.shiftKey) || (ui && ui.queue) ? 5 : 1; for (let k = 0; k < n; k++) ui.send({ t: 'train', ids: same.map((b) => b.id), type: ut }); } };
  });
  if (T0.research) {
    const nextW = pl.up.w < 2 ? (pl.up.w === 0 ? 'w1' : 'w2') : null;
    const nextA = pl.up.a < 2 ? (pl.up.a === 0 ? 'a1' : 'a2') : null;
    [nextW, nextA].forEach((up, i) => {
      if (!up) return;
      const U = UPGRADES[up];
      const busy = pl.busy[up];
      slots[i] = { label: up[0] === 'w' ? '⚔' + U.level : '⛨' + U.level, hotkey: U.hotkey, name: `Research ${armorName(pl.faction, up)}`, cost: U.cost, time: U.time, disabled: busy, why: busy ? 'Researching…' : '',
        tipx: up[0] === 'w' ? 'Increases the damage of all your units.' : 'Increases the armor of all your units by 1.',
        act: () => ui.send({ t: 'research', id: (same.find((b) => !b.res) || same[0]).id, up }) };
    });
  }
  if (same.some((b) => b.queue.length || b.res)) slots[14] = { label: '✖', hotkey: 'Escape', name: 'Cancel last', guard: true, tipx: 'Cancel the last queued item (full refund).', act: () => ui.send({ t: 'cancel', id: (same.find((b) => b.queue.length || b.res) || same[0]).id }) };
  return slots;
}
