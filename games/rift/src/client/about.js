// Renders the faction / unit reference on about.html straight from the game data, so it never drifts.
import { TYPES, FACTIONS, FACTION_IDS, COLORS, UPGRADES, ABILITIES, upgradeAt } from '../sim/data.js';
import { TILE, TPS } from '../sim/math.js';
import { iconURL } from './render.js';
import { DESC } from './hud.js';
import { armorName, RESEARCH_ICON } from './card.js';

/** the Deep Tier mark on a row (docs/ADVANCED.md: preview content, only in a Deep Tier game) */
const DEEP = ' <span class="deep" title="Only in a game with the Deep Tier setting">Deep Tier</span>';
const range = (r) => String(Math.max(1, Math.round((r * 10) / TILE) / 10));
/** "25 %" never wraps between the number and the sign */
const nb = (s) => s.replace(/(\d) %/g, '$1&nbsp;%');
/** a type's description; the badge already says Deep Tier, so its leading "Deep Tier." goes */
const descOf = (t) => nb((DESC[t.id] || '').replace(t.deep ? /^Deep Tier\. / : /^$/, '').replace('(2 at most)', '(2 at most, 1 in games of 5 or more players)'));

const COLOR = { forge: COLORS[0], thorn: COLORS[1], lumen: COLORS[4] }; // player colours (blue, red, violet)
const box = document.getElementById('ref');
let html = '';
/** a cost, ore / flux: a narrow column on a phone breaks it only after the slash ("100 /" over "100"), never into
 *  three lines or with the slash on the flux's line */
const costOf = (c) => `${c.ore}${c.flux ? `\u00a0/ ${c.flux}` : ''}`;
for (const f of FACTION_IDS) {
  const F = FACTIONS[f];
  const types = Object.values(TYPES).filter((t) => t.faction === f && !t.kitOnly); // not Chapter 2's objective (kit-only)
  html += `<section class="fac ${f}"><h2>${F.name}</h2><p>${F.blurb}</p>`;
  // each table in a scroller (.tw), so on a phone a wide table scrolls by itself and never widens the page
  html += '<div class="tw"><table class="units"><tr><th></th><th>Unit</th><th>Cost</th><th>Supply</th><th>HP</th><th>Armor</th><th>Attack</th><th>Range</th><th>Needs</th></tr>';
  for (const t of types.filter((x) => x.kind === 'unit')) {
    const w = t.weapon;
    const bonus = w && w.bonus ? Object.entries(w.bonus).map(([k, v]) => `+${v} ${k}`).join(', ') : '';
    const atk = w ? `${w.dmg}${bonus ? ` (${bonus})` : ''}${w.splash ? ' splash' : ''}${w.nova ? ' ring' : ''}${w.land ? `, lands after ${(w.land / TPS).toFixed(2).replace(/0$/, '')} s` : ''}${w.zone ? ', brambles' : ''} / ${(w.cd / TPS).toFixed(1)}s · ${w.air && w.ground ? 'ground+<wbr>air' : w.air ? 'air' : w.nobld ? 'ground units' : 'ground'}` : '—';
    // a deployed form (Deep Tier M5) is reached from its mobile form, never trained
    const mobile = t.trainable === false ? Object.values(TYPES).find((m) => m.mode && m.mode.to === t.id && m.trainable !== false) : null;
    const prod = Object.values(TYPES).find((b) => b.trains && b.trains.includes(t.id));
    // a caster's abilities (Deep Tier M4): the aimed spell with its key and energy, the automatic ones, the energy pool
    const abs = (t.abilities || []).map((ab) => {
      const A = ABILITIES[ab];
      const name = A.kind === 'self' && t.mode ? t.mode.verb : A.name;
      // a pinnacle power (Deep Tier M7): its key and cooldown, no energy
      const every = ` (<kbd>${A.key}</kbd>, every ${Math.round(A.cd / TPS)} s)`;
      const tag = A.kind === 'point' ? (A.energy ? ` (<kbd>${A.key}</kbd>, ${A.energy} energy)` : every)
        : A.kind === 'self' ? (t.mode && A.effect.k === 'mode' ? ` (<kbd>${A.key}</kbd>, ${Math.round((t.mode.time * 10) / TPS) / 10} s)` : every)
          : ' (automatic)';
      return `<b>${name}</b>${tag}: ${nb(A.desc)}`;
    });
    if (t.energy) abs.push(`Energy ${t.energy.max}, starts with ${t.energy.start}, +1 every ${(t.energy.every / TPS).toFixed(2).replace(/0$/, '')} s.`);
    const abLine = abs.length ? `<br><small class="abil">${abs.join('<br>')}</small>` : '';
    const reach = w ? `${w.min ? `${range(w.min)}–` : ''}${range(w.range)}` : '';
    // on a phone the Supply and Range columns are hidden and said under the name instead (about.html)
    const phone = `<small class="ph">Supply ${t.supply}${reach ? ` · Range ${reach}` : ''}</small>`;
    html += `<tr><td><img src="${iconURL(t.id, COLOR[f], 48)}" alt=""></td><td><b>${t.name}</b>${t.air ? ' ✈' : ''}${t.deep ? DEEP : ''}${phone}<br><small>${descOf(t)}</small>${abLine}</td><td>${costOf(t.cost)}</td><td>${t.supply}</td><td>${t.hp}${t.shields ? ` +${t.shields} shields` : ''}</td><td>${t.armor}</td><td>${atk}</td><td>${reach}</td><td>${mobile ? `${mobile.name}, ${mobile.mode.verb === 'Unfold' ? 'unfolded' : 'anchored'}` : [prod ? prod.name : '', ...t.req.map((r) => TYPES[r].name)].filter(Boolean).join(', ')}</td></tr>`;
  }
  html += '</table></div><div class="tw"><table><tr><th></th><th>Structure</th><th>Cost</th><th>HP</th><th>Size</th><th>Needs</th></tr>';
  for (const t of types.filter((x) => x.kind === 'building')) {
    html += `<tr><td><img src="${iconURL(t.id, COLOR[f], 48)}" alt=""></td><td><b>${t.name}</b>${t.deep ? DEEP : ''}<br><small>${descOf(t)}</small></td><td>${costOf(t.cost)}</td><td>${t.hp}${t.shields ? ` +${t.shields}` : ''}</td><td>${t.size.join('×')}</td><td>${t.req.map((r) => TYPES[r].name).join(', ')}</td></tr>`;
  }
  // research: Weapons and Armor at the faction lab (III with the tier-3 structure, Deep Tier), then the faction's own
  html += '</table></div><div class="tw"><table class="res"><tr><th></th><th>Research</th><th>Cost</th><th>Time</th><th>Where</th><th>Needs</th></tr>';
  const rank = (U) => (U.key === 'w' ? 0 : U.key === 'a' ? 1 : 2) * 10 + U.level; // Weapons I-III, Armor I-III, the rest
  for (const [k, U] of Object.entries(UPGRADES).sort(([, a], [, b]) => rank(a) - rank(b))) {
    if (U.faction && U.faction !== f) continue;
    const at = TYPES[upgradeAt(U, f)];
    const needs = [U.level > 1 ? armorName(f, Object.keys(UPGRADES).find((x) => UPGRADES[x].key === U.key && UPGRADES[x].level === U.level - 1)) : '', U.tier === 3 && upgradeAt(U, f) !== F.t3 ? TYPES[F.t3].name : '', ...U.req.map((r) => TYPES[r].name)].filter((n, i, a) => n && a.indexOf(n) === i).join(', '); // Fast Fuses: Crane Hall once
    const text = U.desc || (U.key === 'w' ? 'Every unit hits harder (the weapon\'s own step per level).' : U.key === 'a' ? 'Every unit gets +1 armor.' : '');
    // Weapons and Armor have no unit icon: the command card's glyphs (⚔, ⛨) instead of an empty cell
    const icon = RESEARCH_ICON[k] ? `<img src="${iconURL(RESEARCH_ICON[k], COLOR[f], 48)}" alt="">` : U.key === 'w' || U.key === 'a' ? `<span class="glyph" aria-hidden="true">${U.key === 'w' ? '⚔' : '⛨'}</span>` : '';
    html += `<tr><td>${icon}</td><td><b>${armorName(f, k)}</b>${U.deep ? DEEP : ''}<br><small>${nb(text)}</small></td><td>${costOf(U.cost)}</td><td>${Math.round(U.time / TPS)}&nbsp;s</td><td>${at ? at.name : ''}</td><td>${needs}</td></tr>`;
  }
  html += '</table></div></section>';
}
box.innerHTML = html;
