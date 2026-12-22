// Renders the faction / unit reference on about.html straight from the game data, so it never drifts.
import { TYPES, FACTIONS, FACTION_IDS, COLORS } from '../sim/data.js';
import { TILE, TPS } from '../sim/math.js';
import { iconURL } from './render.js';
import { DESC } from './hud.js';

const COLOR = { forge: COLORS[0], thorn: COLORS[1], lumen: COLORS[4] }; // player colours (blue, red, violet)
const box = document.getElementById('ref');
let html = '';
for (const f of FACTION_IDS) {
  const F = FACTIONS[f];
  const types = Object.values(TYPES).filter((t) => t.faction === f);
  html += `<section class="fac ${f}"><h2>${F.name}</h2><p>${F.blurb}</p>`;
  html += '<table><tr><th></th><th>Unit</th><th>Cost</th><th>Supply</th><th>HP</th><th>Armor</th><th>Attack</th><th>Range</th><th>Needs</th></tr>';
  for (const t of types.filter((x) => x.kind === 'unit')) {
    const w = t.weapon;
    const atk = w ? `${w.dmg}${w.bonus ? ` (+${w.bonus.armored} armored)` : ''}${w.splash ? ' splash' : ''} / ${(w.cd / TPS).toFixed(1)}s · ${w.air && w.ground ? 'ground+air' : w.air ? 'air' : 'ground'}` : '—';
    const prod = Object.values(TYPES).find((b) => b.trains && b.trains.includes(t.id));
    html += `<tr><td><img src="${iconURL(t.id, COLOR[f], 48)}" alt=""></td><td><b>${t.name}</b>${t.air ? ' ✈' : ''}<br><small>${DESC[t.id] || ''}</small></td><td>${t.cost.ore}${t.cost.flux ? ` / ${t.cost.flux}` : ''}</td><td>${t.supply}</td><td>${t.hp}${t.shields ? ` +${t.shields} shields` : ''}</td><td>${t.armor}</td><td>${atk}</td><td>${w ? Math.max(1, Math.round(w.range / TILE)) : ''}</td><td>${[prod ? prod.name : '', ...t.req.map((r) => TYPES[r].name)].filter(Boolean).join(', ')}</td></tr>`;
  }
  html += '</table><table><tr><th></th><th>Structure</th><th>Cost</th><th>HP</th><th>Size</th><th>Needs</th></tr>';
  for (const t of types.filter((x) => x.kind === 'building')) {
    html += `<tr><td><img src="${iconURL(t.id, COLOR[f], 48)}" alt=""></td><td><b>${t.name}</b><br><small>${DESC[t.id] || ''}</small></td><td>${t.cost.ore}${t.cost.flux ? ` / ${t.cost.flux}` : ''}</td><td>${t.hp}${t.shields ? ` +${t.shields}` : ''}</td><td>${t.size.join('×')}</td><td>${t.req.map((r) => TYPES[r].name).join(', ')}</td></tr>`;
  }
  html += '</table></section>';
}
box.innerHTML = html;
