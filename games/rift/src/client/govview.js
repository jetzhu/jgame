// Base Autonomy on screen (docs/AUTOMATION.md 5.6, 5.7): the hub card's lines and meter, the badge state of a governed
// hub (map and minimap), the top bar's "+230 bases" tag, the messages of governor events, and the throttle that keeps
// them from spamming. Pure (no DOM), so Node tests check every text (test/govview.test.js). Reads the sim without ever
// writing to it: ledgerView and committed() are the HUD's views (a write from here would desync online games).
import { TYPES, FACTIONS, UPGRADES } from '../sim/data.js';
import { TPS } from '../sim/math.js';
import { isGov, ledgerView, committed, baseName, spareWorkers, capOf, capFOf, LEVEL_NAMES, SURPLUS_NAMES, GOV, PRODUCER } from '../sim/gov.js';

const fmt = (n) => String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

/** level pips: ●○○ Upkeep, ●●○ Defend, ●●● Full */
export const pips = (lv) => '●'.repeat(lv) + '○'.repeat(Math.max(0, 3 - lv));

/** the state colour of a governed hub's badge: 'work' (green), 'wait' (amber), 'pause' (grey), 'attack' (red) */
export function govState(b) {
  if (!isGov(b)) return null;
  const st = b.gov.st;
  if (st === 'enemies' || st === 'defend') return 'attack';
  if (st === 'caretaker' || st === 'mined') return 'pause';
  if (st === 'train' || st === 'ext' || st === 'sup' || st === 'full' || st === 'start' || st === 'army' || st === 'prod' || st === 'tower'
    || st === 'tech' || st === 'research' || st === 'wave' || st === 'waveon' || st === 'reinf') return 'work';
  return 'wait';
}
export const STATE_COLOR = { work: '#5dff86', wait: '#ffc24a', pause: '#9aa6b4', attack: '#ff5a4a' };

/** the name of the first own build order given but not placed (your order that comes first) */
function pendingBuild(game, seat) {
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.orders) continue;
    for (const o of e.orders) if (o.k === 'build' && !o.site && !o.gov && TYPES[o.type]) return TYPES[o.type].name;
  }
  return '';
}

/** "a Barracks", "an Obelisk" */
const an = (name) => `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`;

/** the "Now:" line of a governed hub (5.7): what it does or why it waits, every reason with its number */
export function nowText(game, b) {
  const g = b.gov;
  const fac = game.players[b.owner].faction;
  const F = FACTIONS[fac];
  const W = TYPES[F.worker].name, X = TYPES[F.extractor].name, S = TYPES[F.supply].name;
  const N = g.sx && TYPES[g.sx] ? TYPES[g.sx].name : '';
  switch (g.st) {
    case 'start': return 'Starting';
    case 'hub': return `Starts when the ${TYPES[b.t].name} is finished`;
    case 'caretaker': return 'Paused: caretaker';
    case 'mined': return 'Base mined out';
    case 'enemies': return 'Paused: enemies at the base';
    case 'defend': return `Defending: ${plural(g.sa, 'enemy unit')} seen in the base area`;
    case 'army': return g.lv >= 3 ? `Training ${N || 'units'} for the base army` : `Training ${N || 'the garrison'} for the garrison`;
    case 'prod': return `Building ${an(N || TYPES[PRODUCER[fac]].name)}`;
    case 'tech': return `Building ${an(N || TYPES[F.lab].name)}`;
    case 'research': return `Researching ${g.rs && UPGRADES[g.rs] ? armorWord(fac, g.rs) : 'an upgrade'}`;
    case 'wave': return `Attack waves: gathering ${fmt(g.sa)}/${fmt(g.sb)} supply`;
    case 'nowave': return `Attack waves: no enemy base seen yet, scout one to start (${fmt(g.sa)}/${fmt(g.sb)} supply ready)`;
    case 'waveon': return `Wave on its way: ${plural(g.sa, 'unit')} attacking ${N ? `an enemy ${N}` : 'an enemy base'}`;
    case 'reinf': return `Reinforce: ${plural(g.sa, 'unit')} sent to your rally so far`;
    case 'tower': return `Building ${an(N || TYPES[F.tower].name)}`;
    case 'nospotp': return `No room for ${an(N || TYPES[PRODUCER[fac]].name)} in the base area`;
    case 'nospott': return `${g.lv >= 3 ? 'Army' : 'Garrison'} full · no room for ${an(N || TYPES[F.tower].name)} in the base area`;
    case 't3w': return `Waiting: flux for ${an(N || 'the tier-3 structure')}`;
    case 'fluxw': return `Waiting: flux for the ${g.lv >= 3 ? 'army' : 'garrison'}`;
    case 'funds': return `Waiting: funds ${fmt(g.sa)}/${fmt(g.sb)} ore`;
    case 'needs': return 'Needs workers or funds: send workers here, Take spare workers, or Add funds';
    case 'you': { const what = pendingBuild(game, b.owner); return what ? `Waiting: your ${what} order comes first` : 'Waiting: your build orders come first'; }
    case 'spent': return `Waiting: funds ${fmt(g.sa)}/${fmt(g.sb)} ore, you spent the rest`;
    case 'ext': return `Building a ${X}`;
    case 'crew': return `Vent waiting for crew (${g.sa}/${g.sb} ore workers)`;
    case 'full': return g.lv >= 3 ? `Army and base complete · keeps ${GOV.keep} ore${g.kpF ? ` and ${fmt(g.kpF)} flux` : ''} for replacements, the rest is yours` : g.lv >= 2 ? `Workers and garrison full · keeps ${GOV.keep} ore${g.kpF ? ` and ${fmt(g.kpF)} flux` : ''} for replacements, the rest is yours` : `Workers full · keeps ${GOV.keep} ore for replacements, the rest is yours`;
    case 'novent': return 'Workers full · no free vent in sight';
    case 'youtrain': return 'Paused: you are training here';
    case 'train': return g.sa > 0 && g.sa <= 10 ? `Training ${W} · ${g.sa} supply still free` : `Training ${W}`;
    case 'supfull': return 'Supply full (200)';
    case 'supwait': return 'Waiting for supply';
    case 'sup': return `Building a ${S}`;
    case 'nospot': return `No room for a ${S} in the base area`;
    default: return '';
  }
}

/**
 * The lines of a governed hub for its owner and allies (5.7), or null:
 *   { head: 'Autonomy: Upkeep ●○○', ore, cap, flux, capF, mark (the next item's cost, 0: none), counts, now, pips }
 * counts: "Workers 19/22 · To your bank 1,240 ore" (empty before the first think); funds are the clamped view (ledgerView).
 */
export function govLines(game, seat, b) {
  if (!isGov(b) || seat < 0 || !game.players[seat] || game.players[b.owner].team !== game.players[seat].team) return null;
  const g = b.gov;
  const view = ledgerView(game, b.owner).hubs.find((h) => h.id === b.id) || { ore: 0, flux: 0 };
  // no "Workers 0/0" before the first think (or while the hub is a site): it has counted nothing yet
  const parts = g.wt || (g.st !== 'start' && g.st !== 'hub') ? [`Workers ${g.wk}/${g.wt}`] : [];
  if (g.lv >= 3 && parts.length) parts.push(`Army ${g.as}/${GOV.army} supply`, `Surplus: ${SURPLUS_NAMES[g.sp] || 'Keep'}`);
  else if (g.lv >= 2 && parts.length) parts.push(`Garrison ${g.gs}/${g.gt || GOV.garrison} supply`);
  if (g.sent) parts.push(`To your bank ${fmt(g.sent)} ore${g.sentF ? `, ${fmt(g.sentF)} flux` : ''}`);
  else if (g.sentF) parts.push(`To your bank ${fmt(g.sentF)} flux`);
  return {
    head: `Autonomy: ${LEVEL_NAMES[g.lv]} ${pips(g.lv)}`, name: baseName(game, b), lv: g.lv,
    ore: view.ore, cap: capOf(g), flux: view.flux, capF: capFOf(g), mark: g.nx || 0,
    counts: parts.join(' · '), now: nowText(game, b), state: govState(b),
    rally: g.byYou ? 'Rally set by you: new workers go there first' : '',
  };
}

/** the hub card's HTML block (the info card, the hold card and the panel share it) */
export function govHTML(L, esc) {
  if (!L) return '';
  const pct = (v, c) => (c > 0 ? Math.max(0, Math.min(100, (100 * v) / c)) : 0);
  const mark = L.mark && L.cap ? `<b class="gmark" style="left:${pct(L.mark, L.cap)}%" title="Next: ${L.mark} ore"></b>` : '';
  let html = `<div class="gov ${L.state || ''}"><div class="ghead"><span>${esc(L.head)}</span>`;
  html += `<span class="gmeter" title="Base funds: ${L.ore}/${L.cap} ore"><i style="width:${pct(L.ore, L.cap)}%"></i>${mark}<em>${L.ore}/${L.cap}</em></span>`;
  if (L.capF) html += `<span class="gmeter flux" title="Base funds: ${L.flux}/${L.capF} flux"><i style="width:${pct(L.flux, L.capF)}%"></i><em>${L.flux}/${L.capF}</em></span>`;
  // two rows (the panel must still show the hub's queue, 5.7): head, meter and counts; then Now (and your rally)
  if (L.counts) html += `<span class="stat gcount">${esc(L.counts)}</span>`;
  html += `</div><div class="stat gnow">Now: ${esc(L.now)}${L.rally ? ` <span class="dim">· ${esc(L.rally)}</span>` : ''}</div></div>`;
  return html;
}

/** a signature of what the hub card shows (the panel and inspect signatures include it, or the lines go stale) */
export function govSig(b) {
  if (!isGov(b)) return '';
  const g = b.gov;
  return `${g.lv}:${g.ore}:${g.flux}:${g.wk}:${g.wt}:${g.st}:${g.sa}:${g.sb}:${g.sx}:${g.gs}:${g.sent}:${g.sentF}:${g.nx}:${g.byYou}:${g.as}:${g.sp}:${g.rs}`;
}

/**
 * The top bar's money while any base holds funds (5.3): the free money as the main number and the tag
 * "+230 bases"; null without earmarks (Classic and unused games look the same). tip lists the bases.
 */
export function topTag(game, seat) {
  const pl = seat >= 0 ? game.players[seat] : null;
  if (!pl || !pl.govs) return null;
  const v = ledgerView(game, seat);
  if (v.ore <= 0 && v.flux <= 0) return null;
  const tip = v.hubs.map((h) => { const b = game.byId.get(h.id); return `${b ? baseName(game, b) : 'Base'}: ${h.ore} ore${h.flux ? `, ${h.flux} flux` : ''}`; });
  return { freeOre: Math.max(0, pl.ore - v.ore), freeFlux: Math.max(0, pl.flux - v.flux), ore: v.ore, flux: v.flux, text: `+${fmt(v.ore)} bases`, tip: `Set aside for your bases (you can still spend it): ${tip.join('; ')}` };
}

/** free money a press of Add funds could move now (bank minus earmarks minus your pending builds) */
export function freeMoney(game, seat) {
  const pl = game.players[seat];
  return Math.max(0, pl.ore - ledgerView(game, seat).ore - committed(game, seat));
}

/** what Take spare workers would do for hub b: { n, why } */
export function takeInfo(game, seat, b) {
  const n = spareWorkers(game, seat, b).length;
  return { n, why: n ? '' : 'No spare workers at other bases' };
}

/**
 * The message of a governor event (`{ k: 'gov', m, id, n, ... }`) for its owner, or '' (5.7). The base's name comes
 * from its position (the hub may be gone: lost).
 */
export function govMessage(game, ev) {
  const b = game.byId.get(ev.id) || { x: ev.x, y: ev.y, owner: ev.owner, id: ev.id, t: '' };
  const name = baseName(game, b);
  const F = FACTIONS[game.players[ev.owner].faction];
  const W = TYPES[F.worker].name, X = TYPES[F.extractor].name, S = TYPES[F.supply].name;
  switch (ev.m) {
    case 'on': {
      if ((ev.lv || 1) >= 3) return fullOnText(game, ev, name, F, W, X, S);
      if ((ev.lv || 1) >= 2) return defendOnText(game, ev, name, F, W, X, S);
      const will = [];
      if (ev.tw) will.push(`train ${plural(ev.tw, W)}`);
      const bld = [];
      if (ev.te) bld.push(plural(ev.te, X));
      if (ev.tp) bld.push(an(TYPES[PRODUCER[game.players[ev.owner].faction]].name));
      if (ev.tt) bld.push(ev.tt === 1 ? an(TYPES[F.tower].name) : plural(ev.tt, TYPES[F.tower].name));
      if (bld.length) will.push(`build ${bld.length > 1 ? `${bld.slice(0, -1).join(', ')} and ${bld.at(-1)}` : bld[0]}`);
      if (ev.tg) will.push(`keep ${ev.tg} supply of units at home`);
      let line = will.join(', ');
      if (ev.ts) line += `${line ? ' and ' : ''}maybe ${plural(ev.ts, S)}`;
      const head = `${name}, ${LEVEL_NAMES[ev.lv || 1]}: ${ev.n ? `adopted ${plural(ev.n, 'worker')}; ` : ''}`;
      return line ? `${head}will ${line} (about ${fmt(ev.ore)} ore from base funds)` : `${head}${(ev.lv || 1) >= 2 ? 'workers and garrison full' : 'workers full'}`;
    }
    case 'lower': {
      const yours = ev.n ? `${plural(ev.n, 'unit')} ${ev.n === 1 ? 'is' : 'are'} yours` : '';
      if (ev.lv === 0) return `${name}, Autonomy off${yours ? `: ${yours}` : ''}`;
      return `${name} lowered to ${LEVEL_NAMES[ev.lv] || 'Upkeep'}${yours ? `: ${yours}` : ''}`;
    }
    case 'lost': return `${name} lost: ${plural(ev.n || 0, 'worker')} sent home${ev.u ? `, ${plural(ev.u, 'unit')} now yours` : ''}`;
    case 'mined': return `${name} mined out: ${plural(ev.n, 'worker')} free`;
    case 'attack': return `${name} is under attack`;
    case 'error': return `${name}: Autonomy stopped after an error`;
    case 'take': return `${name}: took ${plural(ev.n, 'spare worker')}`;
    case 'wave': return `${name}: a wave of ${plural(ev.n, 'unit')} is attacking ${ev.tt && TYPES[ev.tt] ? `an enemy ${TYPES[ev.tt].name}` : 'an enemy base'}`;
    case 'reinf': return `${name}: ${plural(ev.n, 'unit')} sent to your rally`;
    default: return '';
  }
}

/**
 * Defend's activation line (5.7), cost first so a phone's two-line strip never cuts it off:
 * "West base, Defend (about 2,150 ore): 17 Engineers, 2 Flux Pumps, a Barracks, a Gun Turret, a 12-supply garrison,
 * maybe 3 Habitats; adopted 4 workers, a Barracks and 6 units"
 */
function defendOnText(game, ev, name, F, W, X, S) {
  const parts = [];
  if (ev.tw) parts.push(plural(ev.tw, W));
  if (ev.te) parts.push(plural(ev.te, X));
  if (ev.tp) parts.push(an(TYPES[PRODUCER[game.players[ev.owner].faction]].name));
  if (ev.tt) parts.push(ev.tt === 1 ? an(TYPES[F.tower].name) : plural(ev.tt, TYPES[F.tower].name));
  if (ev.tg) parts.push(`a ${ev.tg}-supply garrison`);
  if (ev.ts) parts.push(`maybe ${plural(ev.ts, S)}`);
  const took = [];
  if (ev.n) took.push(plural(ev.n, 'worker'));
  if (ev.ab) took.push(plural(ev.ab, 'structure'));
  if (ev.au) took.push(plural(ev.au, 'unit'));
  const adopted = took.length ? `adopted ${took.length > 1 ? `${took.slice(0, -1).join(', ')} and ${took.at(-1)}` : took[0]}` : '';
  if (!parts.length) return `${name}, Defend: workers and garrison full${adopted ? `; ${adopted}` : ''}`;
  return `${name}, Defend (about ${fmt(ev.ore)} ore): ${parts.join(', ')}${adopted ? `; ${adopted}` : ''}`;
}

/**
 * Full's activation line (5.7), cost first like Defend's: "East base, Full (about 3,900 ore): 16 Engineers, 2 Flux
 * Pumps, 3 producers, an Armory, a Gun Turret, a 40-supply army, maybe 3 Habitats; adopted 4 workers"
 */
function fullOnText(game, ev, name, F, W, X, S) {
  const parts = [];
  if (ev.tw) parts.push(plural(ev.tw, W));
  if (ev.te) parts.push(plural(ev.te, X));
  if (ev.tp) parts.push(ev.tp === 1 ? 'a producer' : `${ev.tp} producers`);
  if (ev.tl) parts.push(an(TYPES[F.lab].name));
  if (ev.tt) parts.push(ev.tt === 1 ? an(TYPES[F.tower].name) : plural(ev.tt, TYPES[F.tower].name));
  if (ev.tg) parts.push(`a ${ev.tg}-supply army`);
  if (ev.ts) parts.push(`maybe ${plural(ev.ts, S)}`);
  const took = [];
  if (ev.n) took.push(plural(ev.n, 'worker'));
  if (ev.ab) took.push(plural(ev.ab, 'structure'));
  if (ev.au) took.push(plural(ev.au, 'unit'));
  const adopted = took.length ? `adopted ${took.length > 1 ? `${took.slice(0, -1).join(', ')} and ${took.at(-1)}` : took[0]}` : '';
  if (!parts.length) return `${name}, Full: army and base complete${adopted ? `; ${adopted}` : ''}`;
  return `${name}, Full (about ${fmt(ev.ore)} ore): ${parts.join(', ')}${adopted ? `; ${adopted}` : ''}`;
}

/** Armor is Carapace (Thornkin) or Shell (Lumen) on screen (card.js armorName); other research keeps its name */
function armorWord(fac, up) {
  const U = UPGRADES[up];
  if (U.key !== 'a') return U.name;
  return U.name.replace('Armor', fac === 'thorn' ? 'Carapace' : fac === 'lumen' ? 'Shell' : 'Armor');
}

/**
 * Who is researching `up` for the seat, when a base on Full is (5.2: "your research button then says 'East base is
 * researching Weapons I'"): -> 'East base is researching Weapons I', or ''
 */
export function govResearchWhy(game, seat, up) {
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.res || e.res.up !== up || !e.res.gov) continue;
    const b = game.byId.get(e.res.gov);
    return `${b && !b.dead ? baseName(game, b) : 'A base'} is researching ${armorWord(game.players[seat].faction, up)}`;
  }
  return '';
}

/**
 * The end screen's Autonomy line for a player (7.3), or '' when they used none of it:
 * "Autonomy: 2 bases, peak Full, 9 min · 4 patrol and 1 guard orders"
 */
export function autoSummary(pl) {
  const A = pl && pl.stats && pl.stats.auto;
  if (!A) return '';
  const parts = [];
  if (A.hubs.length) parts.push(`Autonomy: ${plural(A.hubs.length, 'base')}, peak ${LEVEL_NAMES[A.peak] || 'Upkeep'}, ${Math.max(1, Math.round(A.ticks / (TPS * 60)))} min`);
  const orders = [];
  if (A.patrol) orders.push(`${fmt(A.patrol)} patrol`);
  if (A.guard) orders.push(`${fmt(A.guard)} guard`);
  if (orders.length) parts.push(`${orders.join(' and ')} order${A.patrol + A.guard === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/**
 * Throttle for the "complete" lines of governor builds (5.7): at most one per base every 20 s. Keys by base id.
 * -> (base, now ms) => true when the line may show
 */
export function govThrottle(ms = 20000) {
  const last = new Map();
  return (id, now) => {
    const t = last.get(id);
    if (t !== undefined && now - t < ms) return false;
    last.set(id, now);
    return true;
  };
}

/** the quiet line of a base's own finished build: "East base: Barracks complete" (5.7) */
export function govBuiltText(game, ev) {
  const b = game.byId.get(ev.gov);
  return `${b && !b.dead ? `${baseName(game, b)}: ` : ''}${TYPES[ev.t] ? TYPES[ev.t].name : 'Structure'} complete`;
}

/** the quiet line of research a base on Full started: "East base: Weapons II complete" (5.7) */
export function govResearchText(game, ev) {
  const b = game.byId.get(ev.gov);
  const U = UPGRADES[ev.up];
  return `${b && !b.dead ? `${baseName(game, b)}: ` : ''}${U ? armorWord(game.players[ev.owner].faction, ev.up) : 'Research'} complete`;
}

/** the cog pip's tooltip on a unit of a base */
export function cogTip(game, e) {
  const b = e.gov ? game.byId.get(e.gov) : null;
  return b && !b.dead ? `Belongs to the ${baseName(game, b)}. Order it to take it over.` : '';
}

export { TPS };

/** the pause menu's Automation settings (docs/AUTOMATION.md 3.1), saved in rift.auto.v1: { work, repair, tip } */
export const AUTO_KEY = 'rift.auto.v1';
export function loadAutoPrefs(storage) {
  try {
    const p = JSON.parse((storage && storage.getItem(AUTO_KEY)) || '{}');
    return { work: p.work === true, repair: p.repair === true, tip: p.tip === true };
  } catch { return { work: false, repair: false, tip: false }; }
}
export function saveAutoPrefs(storage, p) {
  const v = { work: p.work === true, repair: p.repair === true, tip: p.tip === true };
  try { if (storage) storage.setItem(AUTO_KEY, JSON.stringify(v)); } catch { /* private mode */ }
  return v;
}
/**
 * The pref commands that bring a seat's settings to the stored ones: only those that differ from the sim's state,
 * so a game where nobody turned one on never carries a pref command (and hashes as before).
 */
export function prefCommands(game, seat, prefs) {
  const pl = seat >= 0 ? game.players[seat] : null;
  if (!pl || game.noAuto) return [];
  const out = [];
  for (const [k, bit] of [['work', 1], ['repair', 2]]) {
    const want = prefs[k] === true, have = (pl.prefs & bit) !== 0;
    if (want !== have) out.push({ t: 'pref', k, on: want });
  }
  return out;
}
