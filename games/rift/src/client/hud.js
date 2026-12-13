// HUD: resource bar, minimap, selection panel, command card, alerts. Plain DOM, rebuilt only when its inputs change.
import { TYPES, FACTIONS, UPGRADES, MAX_SUPPLY, hasTech } from '../sim/data.js';
import { TILE, TPS } from '../sim/math.js';
import { canTrain, canResearch } from '../sim/game.js';
import { iconURL } from './render.js';

export const DESC = {
  f_worker: 'Gathers ore and flux, builds and repairs structures and machines. Stays on site while building.',
  f_rifle: 'Cheap ranged infantry. Hits ground and air.',
  f_gren: 'Lobs shells that splash nearby ground enemies. Strong against swarms of light units.',
  f_walker: 'Heavy combat walker with a cannon. Bonus damage against armored targets.',
  f_hawk: 'Gunship. Flies over terrain and hits ground and air.',
  t_worker: 'Gathers ore and flux. Becomes the structure it builds. Regenerates.',
  t_skitter: 'Very fast and cheap melee creature. Regenerates.',
  t_spitter: 'Spits acid at ground and air targets. Regenerates.',
  t_ravager: 'Huge armored brute whose claws cleave groups of ground units. Regenerates quickly.',
  t_wasp: 'Fast flyer with a short-range sting against ground and air. Regenerates.',
  l_worker: 'Gathers ore and flux. Starts a structure and leaves it to build itself. Shielded.',
  l_warden: 'Sturdy short-range fighter with strong shields.',
  l_lancer: 'Long-range beam against ground and air. Bonus damage against armored targets.',
  l_strider: 'Walking crystal that fires arcs of energy, splashing groups of ground units.',
  l_glider: 'Powerful crystal flyer with a long-range beam.',
  f_hub: 'Main base. Trains Engineers; workers drop off resources here. +15 supply.',
  t_hub: 'Main base. Spawns Grubs; workers drop off resources here. +15 supply.',
  l_hub: 'Main base. Forms Motes; workers drop off resources here. +15 supply.',
  f_supply: '+10 supply.', t_supply: '+10 supply.', l_supply: '+10 supply.',
  f_extract: 'Build on a flux vent so workers can gather flux.', t_extract: 'Build on a flux vent so workers can gather flux.', l_extract: 'Build on a flux vent so workers can gather flux.',
  f_barracks: 'Trains Riflemen and Grenadiers.', f_armory: 'Researches weapon and armor upgrades. Unlocks Grenadiers.', f_foundry: 'Builds Walkers.', f_airstrip: 'Builds Hawks.', f_turret: 'Defensive tower that hits ground and air.',
  t_den: 'Spawns Skitters and Spitters.', t_pool: 'Evolves weapon and carapace upgrades. Unlocks Spitters.', t_pit: 'Grows Ravagers.', t_spire: 'Grows Wasps.', t_spine: 'Defensive spine that hits ground and air. Regenerates.',
  l_sanctum: 'Forms Wardens and Lancers.', l_archive: 'Researches weapon and shield upgrades. Unlocks Lancers.', l_resonator: 'Forms Striders.', l_skyloom: 'Forms Gliders.', l_obelisk: 'Defensive obelisk that hits ground and air.',
};

const el = (id) => document.getElementById(id);

export class Hud {
  constructor(ui) {
    this.ui = ui; // the controller (main.js) with game, seat, sel, mode, send(), etc.
    // console accent follows the local player's faction (style.css #hud[data-fac])
    const me = ui.seat >= 0 ? ui.game.players[ui.seat] : null;
    document.getElementById('hud').dataset.fac = me ? me.faction : 'spec';
    this.cardSig = '';
    this.panelSig = '';
    this.msgs = [];
    this.mini = el('minimap');
    this.mctx = this.mini.getContext('2d');
    this.cardEl = el('card');
    this.panelEl = el('panel');
    this.tip = el('tip');
    this.buttons = [];
    this.cardEl.addEventListener('mousemove', (ev) => this.showTip(ev));
    this.cardEl.addEventListener('mouseleave', () => (this.tip.hidden = true));
    this.initGroups();
  }

  // ------------------------------------------------------------------ group chips (docs/CAMPAIGN.md 7.2)
  // Four chips beside the selection panel. Tap an empty chip: save the selection. Tap a filled chip: select the
  // group (twice: centre on it). Press and hold a filled chip: replace it with the current selection.
  initGroups() {
    const box = el('groups');
    this.groupsEl = box;
    this.groupSig = '';
    if (!box) return;
    box.hidden = this.ui.seat < 0;
    box.innerHTML = '';
    for (let n = 1; n <= 4; n++) {
      const b = document.createElement('button');
      b.className = 'grp';
      b.id = `grp${n}`;
      b.dataset.n = n;
      b.title = `Group ${n}: tap to save or select, hold to replace`;
      b.innerHTML = `<kbd>${n}</kbd><span></span>`;
      let timer = 0, held = false;
      const down = (ev) => {
        ev.preventDefault();
        held = false;
        clearTimeout(timer);
        if (this.ui.group(n).length) timer = setTimeout(() => { held = true; this.ui.groupSet(n); this.message(`Group ${n} replaced`); }, 550);
      };
      const up = (ev) => {
        ev.preventDefault();
        clearTimeout(timer);
        if (held) return;
        if (this.ui.group(n).length) this.ui.groupRecall(n);
        else if (this.ui.ownSelected().length) { this.ui.groupSet(n); this.message(`Group ${n} saved`); }
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointerleave', () => clearTimeout(timer));
      b.addEventListener('contextmenu', (ev) => ev.preventDefault());
      box.appendChild(b);
    }
    this.updateGroups(true);
  }

  updateGroups(force) {
    if (!this.groupsEl || this.ui.seat < 0) return;
    const G = this.ui.groups || {};
    const counts = [1, 2, 3, 4].map((n) => (G[n] || []).filter((id) => { const e = this.ui.game.byId.get(id); return e && !e.dead; }).length);
    const sig = counts.join(',');
    if (!force && sig === this.groupSig) return;
    this.groupSig = sig;
    counts.forEach((c, i) => {
      const b = this.groupsEl.children[i];
      b.classList.toggle('filled', c > 0);
      b.querySelector('span').textContent = c ? String(c) : '+';
    });
  }

  // ------------------------------------------------------------------ top bar
  updateTop(game, seat) {
    const pl = game.players[seat >= 0 ? seat : 0];
    if (seat < 0) {
      el('resOre').textContent = '—'; el('resFlux').textContent = '—'; el('resSupply').textContent = '—';
    } else {
      el('resOre').textContent = pl.ore;
      el('resFlux').textContent = pl.flux;
      const sup = el('resSupply');
      sup.textContent = `${pl.supply}/${pl.supplyCap}`;
      sup.parentElement.classList.toggle('blocked', pl.supply >= pl.supplyCap && pl.supplyCap < MAX_SUPPLY);
    }
    this.updateGroups(false);
    const s = Math.floor(game.tick / TPS);
    el('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  // ------------------------------------------------------------------ alerts
  message(text, kind = 'info') {
    const box = el('alerts');
    const now = performance.now();
    if (this.msgs.some((m) => m.text === text && now - m.t < 1500)) return;
    const d = document.createElement('div');
    d.className = `alert ${kind}`;
    d.textContent = text;
    box.appendChild(d);
    this.msgs.push({ text, t: now, d });
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => d.classList.add('fade'), 2600);
    setTimeout(() => d.remove(), 3400);
  }

  // ------------------------------------------------------------------ minimap
  drawMinimap(view) {
    const { game } = this.ui;
    const R = this.ui.renderer;
    const c = this.mini, ctx = this.mctx;
    const m = game.map;
    const W = c.width, H = c.height;
    const k = Math.min(W / m.w, H / m.h);
    const ox = (W - m.w * k) / 2, oy = (H - m.h * k) / 2;
    this.mk = { k, ox, oy };
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    if (R.minimapBase) ctx.drawImage(R.minimapBase, ox, oy, m.w * k, m.h * k);
    const vis = view.vision;
    // entities
    for (const e of game.ents) {
      if (e.dead || e.inside) continue;
      const T = TYPES[e.t];
      let col;
      if (T.kind === 'resource') {
        if (!view.showAll && !vis.exploredAt(e.x, e.y)) continue;
        col = e.t === 'ore' ? '#f0a03a' : '#7dff8e';
      } else {
        if (!view.showAll && e.owner !== view.seat && !(view.allies && view.allies.has(e.owner)) && !vis.visibleAt(e.x, e.y)) continue;
        col = game.players[e.owner].color;
      }
      const s = T.size ? Math.max(2, T.size[0] * k) : Math.max(2, k * 0.9);
      ctx.fillStyle = col;
      ctx.fillRect(ox + (e.x / TILE) * k - s / 2, oy + (e.y / TILE) * k - s / 2, s, s);
    }
    // remembered enemy buildings
    if (!view.showAll) {
      for (const g of vis.memory.values()) {
        if (vis.visibleAt(g.x, g.y)) continue;
        const T = TYPES[g.t];
        ctx.fillStyle = game.players[g.owner].color;
        ctx.globalAlpha = 0.6;
        ctx.fillRect(ox + (g.x / TILE) * k - (T.size[0] * k) / 2, oy + (g.y / TILE) * k - (T.size[1] * k) / 2, T.size[0] * k, T.size[1] * k);
        ctx.globalAlpha = 1;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(vis.canvas, ox, oy, m.w * k, m.h * k);
    }
    // pings (stamped and aged on the animation clock, so they freeze during a pause)
    const now = this.ui.animT ?? performance.now();
    for (const p of this.ui.pings) {
      const t = (now - p.t0) / 2500;
      if (t > 1) continue;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 1 - t;
      ctx.beginPath(); ctx.arc(ox + (p.x / TILE) * k, oy + (p.y / TILE) * k, 4 + 14 * ((t * 3) % 1), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // camera rect
    const cam = this.ui.cam;
    const vw = this.ui.canvas.clientWidth / cam.zoom, vh = this.ui.canvas.clientHeight / cam.zoom;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + cam.x * k + 0.5, oy + cam.y * k + 0.5, vw * k, vh * k);
  }

  /** minimap pixel -> world tile coords */
  miniToTile(px, py) {
    const { k, ox, oy } = this.mk || { k: 1, ox: 0, oy: 0 };
    return [(px - ox) / k, (py - oy) / k];
  }

  // ------------------------------------------------------------------ selection panel
  updatePanel(force) {
    const { game, seat } = this.ui;
    const sel = this.ui.selected();
    const sig = sel.map((e) => `${e.id}:${e.hp}:${e.sh}:${e.queue ? e.queue.join(',') + e.qprog : ''}:${e.res ? e.res.prog : ''}:${e.prog}:${e.done}:${e.carry}:${e.amount}`).join('|') + (seat >= 0 ? game.players[seat].up.w + ':' + game.players[seat].up.a : '');
    if (!force && sig === this.panelSig) return;
    this.panelSig = sig;
    const P = this.panelEl;
    if (!sel.length) {
      P.innerHTML = `<div class="hint">${seat < 0 ? 'Spectating' : 'Select units or structures. Drag a box, or click.'}</div>`;
      return;
    }
    if (sel.length === 1) {
      const e = sel[0];
      const T = TYPES[e.t];
      const owner = e.owner >= 0 ? game.players[e.owner] : null;
      const color = owner ? owner.color : '#cccccc';
      let html = `<div class="single"><img class="portrait" src="${iconURL(e.t, color, 96)}" alt=""><div class="info">`;
      html += `<div class="name">${T.name}${owner ? ` <small style="color:${color}">${esc(owner.name)}</small>` : ''}</div>`;
      if (T.kind === 'resource') {
        html += `<div class="stat">${e.t === 'ore' ? 'Ore' : 'Flux'} remaining: <b>${e.amount}</b></div>`;
      } else {
        html += `<div class="bars"><div class="hpbar"><i style="width:${(100 * e.hp) / T.hp}%"></i><span>${Math.max(0, e.hp)} / ${T.hp}</span></div>`;
        if (T.shields) html += `<div class="shbar"><i style="width:${(100 * e.sh) / T.shields}%"></i><span>${e.sh} / ${T.shields}</span></div>`;
        html += `</div>`;
        const up = owner ? owner.up : { w: 0, a: 0 };
        const armor = T.armor + (T.kind === 'unit' ? up.a : 0);
        html += `<div class="stat">Armor <b>${armor}</b>`;
        if (T.weapon) {
          const w = T.weapon;
          html += ` · Damage <b>${w.dmg + w.up * up.w}</b>${w.bonus ? ` (+${w.bonus.armored} vs armored)` : ''}${w.splash ? ' splash' : ''} · Range <b>${Math.max(1, Math.round(w.range / TILE))}</b> · ${w.air && w.ground ? 'ground & air' : w.air ? 'air' : 'ground'}`;
        }
        html += `</div>`;
        if (e.carry) html += `<div class="stat">Carrying ${e.carry} ${e.carryKind === 1 ? 'ore' : 'flux'}</div>`;
        if (T.kind === 'building' && !e.done) html += `<div class="stat">Under construction: ${Math.floor((100 * e.prog) / T.time)}%</div>`;
        if (T.tags.includes('extractor')) {
          const v = game.byId.get(e.link);
          html += `<div class="stat">Flux remaining: <b>${v ? v.amount : 0}</b></div>`;
        }
        if (e.owner === seat && e.queue && (e.queue.length || e.res)) {
          html += `<div class="queue">`;
          if (e.res) {
            const U = UPGRADES[e.res.up];
            html += `<button class="qitem" data-cancel="1" title="Cancel research"><span class="up">${U.name}</span><i style="width:${(100 * e.res.prog) / U.time}%"></i></button>`;
          }
          e.queue.forEach((q, i) => {
            const f = i === 0 ? (100 * e.qprog) / TYPES[q].time : 0;
            html += `<button class="qitem" data-cancel="1" title="Cancel (refund)"><img src="${iconURL(q, color, 48)}" alt=""><i style="width:${f}%"></i></button>`;
          });
          html += `</div>`;
        }
        if (T.desc || DESC[e.t]) html += `<div class="desc">${DESC[e.t] || ''}</div>`;
      }
      html += `</div></div>`;
      P.innerHTML = html;
      for (const b of P.querySelectorAll('[data-cancel]')) b.onclick = () => this.ui.send({ t: 'cancel', id: e.id });
      return;
    }
    // multi
    let html = '<div class="multi">';
    for (const e of sel.slice(0, 40)) {
      const T = TYPES[e.t];
      const color = e.owner >= 0 ? game.players[e.owner].color : '#ccc';
      html += `<button class="mini-unit" data-id="${e.id}" title="${T.name}"><img src="${iconURL(e.t, color, 48)}" alt=""><i style="width:${(100 * e.hp) / T.hp}%"></i>${T.shields ? `<b style="width:${(100 * e.sh) / T.shields}%"></b>` : ''}</button>`;
    }
    if (sel.length > 40) html += `<span class="more">+${sel.length - 40}</span>`;
    html += '</div>';
    P.innerHTML = html;
    for (const b of P.querySelectorAll('.mini-unit')) {
      b.onclick = (ev) => {
        const id = Number(b.dataset.id);
        if (ev.shiftKey) this.ui.setSelection(this.ui.sel.filter((x) => x !== id));
        else if (ev.ctrlKey) { const t = game.byId.get(id).t; this.ui.setSelection(this.ui.sel.filter((x) => game.byId.get(x) && game.byId.get(x).t === t)); }
        else this.ui.setSelection([id]);
      };
    }
  }

  // ------------------------------------------------------------------ command card
  buildCard() {
    const ui = this.ui;
    const { game, seat } = ui;
    const sel = ui.selected().filter((e) => e.owner === seat);
    const pl = seat >= 0 ? game.players[seat] : null;
    const slots = new Array(15).fill(null);
    if (!pl || !sel.length) return slots;
    const units = sel.filter((e) => e.orders);
    const builds = sel.filter((e) => e.queue);
    if (ui.sub === 'build' && units.some((e) => TYPES[e.t].builds)) {
      const w = units.find((e) => TYPES[e.t].builds);
      TYPES[w.t].builds.forEach((bt, i) => {
        const T = TYPES[bt];
        const tech = hasTech(game, seat, T.req);
        slots[i] = { icon: iconURL(bt, pl.color), hotkey: T.hotkey, name: `Build ${T.name}`, type: bt, cost: T.cost, time: T.time, disabled: !tech,
          why: tech ? '' : `Requires ${T.req.map((r) => TYPES[r].name).join(', ')}`, act: () => ui.setMode({ k: 'build', type: bt }) };
      });
      slots[14] = { label: '↩', hotkey: 'Escape', name: 'Back', act: () => { ui.sub = null; ui.setMode(null); } };
      return slots;
    }
    if (units.length) {
      slots[0] = { label: '➜', hotkey: 'M', name: 'Move', tipx: 'Move without stopping to fight.', act: () => ui.setMode({ k: 'move' }) };
      slots[1] = { label: '■', hotkey: 'S', name: 'Stop', act: () => ui.send({ t: 'stop', ids: units.map((e) => e.id) }) };
      slots[2] = { label: '✋', hotkey: 'H', name: 'Hold position', tipx: 'Fire at enemies in range without moving.', act: () => ui.send({ t: 'hold', ids: units.map((e) => e.id) }) };
      slots[3] = { label: '⚔', hotkey: 'A', name: 'Attack', tipx: 'Attack a target, or attack-move: fight anything on the way.', act: () => ui.setMode({ k: 'attack' }) };
      const workers = units.filter((e) => TYPES[e.t].builds);
      if (workers.length && workers.length === units.length) {
        slots[5] = { label: '⛏', hotkey: 'G', name: 'Gather', tipx: 'Gather from an ore node or your extractor.', act: () => ui.setMode({ k: 'gather' }) };
        slots[6] = { label: '⇩', hotkey: 'C', name: 'Return cargo', act: () => ui.send({ t: 'return', ids: workers.map((e) => e.id) }) };
        if (FACTIONS[pl.faction].build === 'stay') slots[7] = { label: '🔧', hotkey: 'R', name: 'Repair', tipx: 'Repair a structure or machine (costs a little ore).', act: () => ui.setMode({ k: 'repair' }) };
        slots[10] = { label: '⚒', hotkey: 'B', name: 'Build', tipx: 'Choose a structure to build.', act: () => { ui.sub = 'build'; ui.refreshCard(); } };
      }
      return slots;
    }
    // structures: all of the first selected type
    const t0 = builds[0].t;
    const same = builds.filter((b) => b.t === t0);
    const T0 = TYPES[t0];
    if (!same[0].done) {
      slots[14] = { label: '✖', hotkey: 'Escape', name: 'Cancel construction', tipx: 'Refunds 75% of the cost.', act: () => ui.send({ t: 'cancel', id: same[0].id }) };
      return slots;
    }
    T0.trains.forEach((ut, i) => {
      const T = TYPES[ut];
      const tech = hasTech(game, seat, T.req);
      slots[i] = { icon: iconURL(ut, pl.color), hotkey: T.hotkey, name: `Train ${T.name}`, type: ut, cost: T.cost, supply: T.supply, time: T.time, disabled: !tech,
        why: tech ? '' : `Requires ${T.req.map((r) => TYPES[r].name).join(', ')}`,
        act: (ev) => { for (let k = 0; k < (ev && ev.shiftKey ? 5 : 1); k++) ui.send({ t: 'train', ids: same.map((b) => b.id), type: ut }); } };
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
    if (same.some((b) => b.queue.length || b.res)) slots[14] = { label: '✖', hotkey: 'Escape', name: 'Cancel last', tipx: 'Cancel the last queued item (full refund).', act: () => ui.send({ t: 'cancel', id: (same.find((b) => b.queue.length || b.res) || same[0]).id }) };
    return slots;
  }

  refreshCard(force) {
    const { game, seat } = this.ui;
    const slots = this.buildCard();
    const pl = seat >= 0 ? game.players[seat] : null;
    const sig = slots.map((s) => (s ? `${s.name}:${s.disabled ? 1 : 0}:${s.cost && pl ? (pl.ore >= s.cost.ore && pl.flux >= s.cost.flux ? 1 : 0) : ''}` : '-')).join('|') + (this.ui.mode ? this.ui.mode.k + this.ui.mode.type : '');
    this.slots = slots;
    if (!force && sig === this.cardSig) return;
    this.cardSig = sig;
    const C = this.cardEl;
    C.innerHTML = '';
    slots.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'cmd';
      b.dataset.i = i;
      if (!s) { b.disabled = true; b.classList.add('empty'); C.appendChild(b); return; }
      const afford = !s.cost || !pl || (pl.ore >= s.cost.ore && pl.flux >= s.cost.flux);
      if (s.disabled) b.classList.add('locked');
      if (!afford) b.classList.add('poor');
      if (this.ui.mode && ((s.type && this.ui.mode.type === s.type) || (!s.type && s.name.toLowerCase().startsWith(this.ui.mode.k)))) b.classList.add('active');
      b.innerHTML = (s.icon ? `<img src="${s.icon}" alt="">` : `<span class="glyph">${s.label}</span>`) + `<kbd>${s.hotkey === 'Escape' ? 'Esc' : s.hotkey}</kbd>`;
      b.onclick = (ev) => this.press(i, ev);
      C.appendChild(b);
    });
  }

  press(i, ev) {
    const s = this.slots && this.slots[i];
    if (!s) return false;
    if (s.disabled) { this.message(s.why || 'Not available', 'warn'); return true; }
    s.act(ev);
    this.refreshCard(true);
    return true;
  }

  /** hotkey -> button; returns true if handled */
  hotkey(key, ev) {
    if (!this.slots) return false;
    const k = key.length === 1 ? key.toUpperCase() : key;
    const i = this.slots.findIndex((s) => s && s.hotkey === k);
    if (i < 0) return false;
    return this.press(i, ev);
  }

  showTip(ev) {
    const b = ev.target.closest('.cmd');
    const s = b && this.slots ? this.slots[Number(b.dataset.i)] : null;
    if (!s) { this.tip.hidden = true; return; }
    const pl = this.ui.seat >= 0 ? this.ui.game.players[this.ui.seat] : null;
    let html = `<b>${s.name}</b> <kbd>${s.hotkey === 'Escape' ? 'Esc' : s.hotkey}</kbd>`;
    if (s.cost) {
      html += `<div class="cost"><span class="ore ${pl && pl.ore < s.cost.ore ? 'no' : ''}">${s.cost.ore}</span>`;
      if (s.cost.flux) html += `<span class="flux ${pl && pl.flux < s.cost.flux ? 'no' : ''}">${s.cost.flux}</span>`;
      if (s.supply) html += `<span class="sup">${s.supply}</span>`;
      if (s.time) html += `<span class="time">${Math.round(s.time / TPS)}s</span>`;
      html += `</div>`;
    }
    if (s.type && DESC[s.type]) html += `<div>${DESC[s.type]}</div>`;
    if (s.tipx) html += `<div>${s.tipx}</div>`;
    if (s.why) html += `<div class="why">${s.why}</div>`;
    if (s.type && s.name.startsWith('Train')) html += `<div class="dim">Shift+click: queue 5</div>`;
    this.tip.innerHTML = html;
    this.tip.hidden = false;
    const r = b.getBoundingClientRect();
    this.tip.style.left = `${Math.max(8, Math.min(window.innerWidth - 268, r.left - 100))}px`;
    this.tip.style.bottom = `${window.innerHeight - r.top + 8}px`;
  }
}

function armorName(faction, up) {
  const U = UPGRADES[up];
  if (up[0] === 'w') return U.name;
  return (faction === 'thorn' ? 'Carapace ' : faction === 'lumen' ? 'Shell ' : 'Armor ') + (U.level === 1 ? 'I' : 'II');
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
