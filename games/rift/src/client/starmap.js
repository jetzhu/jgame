// The campaign star map screen (docs/CAMPAIGN.md 3, 4.2, 4.8, 4.14, 8.1-8.3, 8.7): one canvas for the chart, DOM
// panels for the header, the situation report, the target card and the footer. It never changes the campaign
// state: every decision goes to a handler, and the controller (campaign.js) calls rules.js and shows the map again.
//
//   const map = new StarMap(rootEl, { onOrder, onFree, onBrief, onMenu, onOrders? })
//     onOrder(op)     Fortify / Stand by: { op: 'fortify', sys } | { op: 'standby' } (rules.launch applies them)
//     onBrief(op)     a battle: { op: 'assault' | 'relieve' | 'defend', sys, reserve, host, relief } (rules.brief).
//                     The first assault on a Neutral Accord has already been confirmed on the card.
//     onFree(action)  { a: 'post', sys } | { a: 'sign' } (rules.applyFree)
//     onMenu()        the ≡ button
//     onOrders()      optional: the report's Orders button was pressed (the panel collapses either way)
//     onExplained()   optional: the once-per-turn explainer of new header elements was shown (the controller
//                     remembers it in state.ctl.explained, which the map reads, so a reload does not repeat it)
//   map.show(state, { report, enemyEvents, animate })
//     report       { beat, status, more } from rules.reportFor. `beat` is a beat id or a beat event
//                  ({ k: 'beat', id: 'kettle', skipped }); the panel opens when the report is new (first show of
//                  a turn) and the phase is 'report'.
//     enemyEvents  events of rules.enemyPhase; with animate the map first plays them as steps of ~1.2 s (8.3),
//                  then opens the report. A tap or a key skips to the end.
//   map.hide(); map.destroy()
// Rendering: the nebula backdrop is pre-rendered once per size, the chart (lanes, arrows, systems, labels) is
// pre-rendered whenever the state or the selection changes, and a frame only blits both and draws the moving lane
// dots, the target pulses and the enemy-phase effects (no GPU on the host). The loop stops when hidden.
// `#debug` in the URL exposes the map as window.__riftStarmap (positions(), select(id), tap(id), skip()).
import { SYSTEMS, SYSTEM_IDS, LANES, NEIGHBOURS, CAPITALS, SITES, FORT_NAMES, SIEGE_NAME, COMMANDS } from '../campaign/map.js';
import * as R from '../campaign/rules.js';
import { buildBattle, num, round50, supplied } from '../campaign/setup.js';
import { BEATS, RESULTS, TERMS, UI, PACT, SPEAKERS, LEVEL_TEXT, reportLine, beatLines, fill } from '../campaign/story.js';
import { FACTIONS, TYPES } from '../sim/data.js';
import { siteIcon, threatMark } from './portraits.js';
import { lineHTML } from './comms.js';
import { esc } from './hud.js';
import { input } from './input-mode.js';

// ---------------------------------------------------------------- constants

/** Owner colours of 8.2. */
export const OWNER_COLOR = { P: '#5aa0e6', T: '#d9862b', L: '#3fc9b8', I: '#9a9a9a' };
/** Threat mark colours, by the number of marks (1 to 4). */
export const MARK_COLOR = ['#6fdc7a', '#e8d05a', '#ff9a3a', '#ff5a4f'];
const OWNER_FACTION = { P: 'forge', T: 'thorn', L: 'lumen', I: 'forge' };
const ORE = '#f0a03a';
const DISC_R = 22; // 8.2: a disc of 22 px radius, the touch target 44 px
/** room under a disc's centre for the disc and its labels (drawSystem: name, marks or pips, strength) */
const LABEL_B = DISC_R + 50;
const STEP_MS = 1250; // one enemy-phase step (8.3: about 1.2 s)
const FPS_MS = 1000 / 30;
const DOORS = ['rootfall', 'gate', 'shoal'];
const BATTLE_OPS = ['assault', 'relieve', 'defend'];
const ROMAN = ['', 'I', 'II', 'III'];
/** the whole chart in map units (3.2 positions) */
export const FULL_BOX = (() => {
  const xs = SYSTEM_IDS.map((id) => SYSTEMS[id].x), ys = SYSTEM_IDS.map((id) => SYSTEMS[id].y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
})();

// ---------------------------------------------------------------- pure helpers (tested in test/starmap.test.js)

/**
 * Fit a box of map units into a pixel rectangle. pad = { l, r, t, b } in pixels. The two axes may scale differently
 * (an affine stretch keeps lanes from crossing), by at most `aspect`; `maxScale` caps the larger scale.
 * Returns { sx, sy, ox, oy }: px = ox + x * sx, py = oy + y * sy.
 */
export function fitView(box, rect, pad = { l: 0, r: 0, t: 0, b: 0 }, { aspect = 1, maxScale = Infinity } = {}) {
  const bw = Math.max(1, box.x1 - box.x0), bh = Math.max(1, box.y1 - box.y0);
  const aw = Math.max(1, rect.w - pad.l - pad.r), ah = Math.max(1, rect.h - pad.t - pad.b);
  let sx = aw / bw, sy = ah / bh;
  if (sx > sy * aspect) sx = sy * aspect;
  if (sy > sx * aspect) sy = sx * aspect;
  const m = Math.max(sx, sy);
  if (m > maxScale) { sx *= maxScale / m; sy *= maxScale / m; }
  const cx = rect.x + pad.l + aw / 2, cy = rect.y + pad.t + ah / 2;
  return { sx, sy, ox: cx - ((box.x0 + box.x1) / 2) * sx, oy: cy - ((box.y0 + box.y1) / 2) * sy };
}

/**
 * Where a strike's label goes (centre, CSS px): at the apex of the arrow's curve (bent by 16% of the lane to its
 * left), or, when the lane is shorter than the label plus both discs, off the lane far enough to clear both discs,
 * on the upper side (the system names sit under the discs). w = label width, r = disc radius.
 */
export function strikeLabelAt([x0, y0], [x1, y1], w, r) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len, ny = dx / len;
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  if (len >= w + 2 * (r + 6)) return [mx + nx * len * 0.08, my + ny * len * 0.08];
  if (ny > 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; }
  // the label's box (w x 18) must clear both disc centres by r + 3 along the normal
  const reach = Math.abs(nx) * (w / 2) + Math.abs(ny) * 9;
  const d = Math.max(len * 0.08, reach + r + 3);
  return [mx + nx * d, my + ny * d];
}

/**
 * Move strike labels off each other and off the systems' own drawings (discs, names, marks, strength), in order: each
 * tag { x, y, w, nx, ny } (centre, width, height 18, and the unit direction it may slide along: away from its lane)
 * steps outwards along (nx, ny), then back, `step` px at a time up to `reach`, until its box (with a 2 px margin)
 * clears every box { x0, y0, x1, y1 } and the tags placed before it. When nothing clears, the place with the least
 * overlap wins (the starting place on a tie). bounds { w, h }: overlap with the outside counts too.
 * Returns new tags with x, y moved; strikeLabelAt picks the starting places.
 */
export function spreadTags(tags, boxes = [], { step = 4, reach = 48, bounds = null } = {}) {
  const M = 2, H = 9;
  const over = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const placed = [], out = [];
  for (const t of tags) {
    const n = Math.hypot(t.nx || 0, t.ny || 0);
    const nx = n ? t.nx / n : 0, ny = n ? t.ny / n : -1;
    let best = null;
    for (let i = 0; i <= 2 * Math.floor(reach / step); i++) {
      const d = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * step; // 0, +step, -step, +2 step, ...
      const x = t.x + nx * d, y = t.y + ny * d;
      const b = { x0: x - t.w / 2 - M, y0: y - H - M, x1: x + t.w / 2 + M, y1: y + H + M };
      let c = 0;
      for (const o of boxes) c += over(b, o);
      for (const o of placed) c += over(b, o);
      if (bounds) c += (b.x1 - b.x0) * (b.y1 - b.y0) - over(b, { x0: 0, y0: 0, x1: bounds.w, y1: bounds.h });
      if (!best || c < best.c) best = { x, y, b, c };
      if (c === 0) break;
    }
    placed.push(best.b);
    out.push({ ...t, x: best.x, y: best.y });
  }
  return out;
}

/** The systems a phone sheet keeps in view (8.2): the selected one, its neighbours and any strike touching them. */
export function focusBox(state, sys) {
  const ids = new Set([sys, ...NEIGHBOURS[sys]]);
  for (const k of (state.pending && state.pending.strikes) || []) {
    if (ids.has(k.tgt) || (k.src && ids.has(k.src))) { ids.add(k.tgt); if (k.src) ids.add(k.src); }
  }
  const xs = [...ids].map((id) => SYSTEMS[id].x), ys = [...ids].map((id) => SYSTEMS[id].y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), ids: [...ids] };
}

/**
 * How each lane is drawn (8.2): 'supply' (both ends one owner, both supplied: solid in the owner's colour, dots run
 * from `from`, the end nearer the capital), 'corridor' (under the Pact, through Accord space: dashed in your
 * colour), or 'plain' (thin grey).
 */
export function laneStyles(state) {
  const sup = supplied(state);
  const pact = state.accord && state.accord.stance === 'pact';
  const dist = {};
  for (const [W, cap] of Object.entries(CAPITALS)) { // breadth-first from each capital through its own systems
    if (state.sys[cap].owner !== W) continue;
    dist[cap] = 0;
    const q = [cap];
    while (q.length) {
      const id = q.shift();
      for (const n of NEIGHBOURS[id]) {
        if (dist[n] === undefined && state.sys[n].owner === W && sup.has(n)) { dist[n] = dist[id] + 1; q.push(n); }
      }
    }
  }
  return LANES.map(([a, b]) => {
    const oa = state.sys[a].owner, ob = state.sys[b].owner;
    if (pact && (oa === 'L' || ob === 'L') && (oa === 'L' || oa === 'P') && (ob === 'L' || ob === 'P')) return { a, b, kind: 'corridor', owner: 'P' };
    if (oa === ob && oa !== 'I' && sup.has(a) && sup.has(b)) {
      const from = (dist[a] ?? 99) <= (dist[b] ?? 99) ? a : b;
      return { a, b, kind: 'supply', owner: oa, from, to: from === a ? b : a };
    }
    return { a, b, kind: 'plain', owner: null };
  });
}

/** Turns Wren Hold has left while besieged (it falls at the end of turn 6), or null. */
export function wrenTurnsLeft(state) {
  if (state.flags.wren !== 'besieged' || state.sys.wren.owner !== 'I') return null;
  return Math.max(0, R.RULES.wrenDeadline - state.turn + 1);
}

/** The linked system that lies most in the direction (dx, dy) from `from` (arrow keys, 8.2), or null. */
export function neighbourToward(from, dx, dy) {
  let best = null, bestCos = 0.35;
  for (const n of NEIGHBOURS[from]) {
    const vx = SYSTEMS[n].x - SYSTEMS[from].x, vy = SYSTEMS[n].y - SYSTEMS[from].y;
    const c = (vx * dx + vy * dy) / (Math.hypot(vx, vy) * Math.hypot(dx, dy));
    if (c > bestCos) { bestCos = c; best = n; }
  }
  return best;
}

/**
 * The footer (8.2, 8.3): one advisor line about the most urgent matter, then the status lines that did not fit in
 * the report. Returns [[speaker, text]].
 */
export function advisorLines(state, report = null) {
  const out = [];
  const legal = R.legalOps(state);
  const falling = ((state.pending && state.pending.strikes) || [])
    .find((k) => !k.done && state.sys[k.tgt].owner === 'P' && R.strikeOutcome(state, k) === 'fall');
  const wren = wrenTurnsLeft(state);
  if (state.turn === 1 && legal.some((o) => o.op === 'assault' && o.sys === 'tallow')) out.push(reportLine('adviseStart', { sys: 'tallow' }));
  else if (falling) out.push(reportLine('adviseStrike', { target: falling.tgt }));
  else if (wren !== null && wren <= 2 && R.taught(state, 'reserves')) out.push(reportLine('adviseWren'));
  else if (!R.pactBlocked(state)) out.push(reportLine('advisePact'));
  else if (R.reliefOffer(state)) out.push(reportLine('adviseRelief'));
  else out.push(reportLine('adviseDefault'));
  for (const l of (report && report.more) || []) {
    try { out.push(reportLine(l.id, l.args)); } catch { /* an unknown line is left to the map */ }
  }
  return out;
}

/**
 * Status lines as the report shows them: a "cut off from Anchor" line is dropped when the strike line above it
 * already names the same systems (unless it carries the one-time teaching sentence), and the Bloom's level line when
 * the report's beat is bloom1, which already tells the same news.
 */
export function reportStatus(status = [], beat = null) {
  const named = new Set(status.filter((l) => l.id === 'strikeFell').flatMap((l) => (l.args && l.args.cut) || []));
  const beatId = beat && (beat.id || beat);
  return status.filter((l) => {
    if (l.id === 'bloomLevel' && beatId === 'bloom1') return false;
    if (l.id !== 'ownCutOff' || (l.args && l.args.first)) return true;
    const ids = (l.args && l.args.systems) || (l.sys ? [l.sys] : []);
    return !ids.length || !ids.every((id) => named.has(id));
  });
}

/** Is an enemy-phase event worth a step on the map? (A Bloom pip only once the Bloom has been introduced.) */
function visibleEvent(state, e) {
  switch (e.k) {
    case 'result': case 'cut': case 'uncut': case 'strike': case 'bloomLevel': case 'bloomHeld': case 'wrenFallen':
    case 'wrenLastTurn': case 'gather': case 'announce': case 'skipped': case 'relief':
      return true;
    case 'bloomPip': return R.taught(state, 'bloom');
    default: return false;
  }
}

/**
 * The enemy phase as animated steps (8.3): [{ step, events }] for the steps 1-4 of 4.11 that show something. Every
 * step has a caption: the events of a step without one (a quiet Bloom pip, a strike line the defence result already
 * told) play with the step before it (or the next, at the start).
 */
export function enemySteps(state, events = []) {
  const out = [];
  let carry = [];
  for (let step = 1; step <= 4; step++) {
    const ev = events.filter((e) => (e.step | 0) === step && visibleEvent(state, e));
    if (!ev.length) continue;
    if (stepCaption(state, { step, events: ev }, events).length) { out.push({ step, events: [...carry, ...ev] }); carry = []; }
    else if (out.length) out[out.length - 1].events.push(...ev);
    else carry.push(...ev);
  }
  return out;
}

/** who held a system before you took it (for drawing the enemy phase backwards) */
const priorOwner = (sys, op) => (op === 'relieve' ? 'I' : sys !== 'tallow' && SYSTEMS[sys].owner === 'L' ? 'L' : 'T');

/**
 * The state as the map draws it after `played` steps of the enemy phase: the events of the later steps are undone
 * (owners, Garrisons, the Bloom, the Gathering), and announced strikes stay hidden until their step.
 * Returns { state, hideStrikes }. With played >= the number of steps it is the state itself.
 */
export function displayState(state, events = [], played = Infinity) {
  const steps = enemySteps(state, events);
  if (played >= steps.length) return { state, hideStrikes: false };
  const s = JSON.parse(JSON.stringify(state));
  let hideStrikes = false;
  for (let i = steps.length - 1; i >= played; i--) {
    for (const e of [...steps[i].events].reverse()) {
      switch (e.k) {
        case 'result':
          if (e.won && (e.op === 'assault' || e.op === 'relieve') && s.sys[e.sys].owner === 'P') s.sys[e.sys].owner = priorOwner(e.sys, e.op);
          else if (!e.won && e.op === 'defend' && s.sys[e.sys].owner !== 'P') s.sys[e.sys] = { ...s.sys[e.sys], owner: 'P' };
          break;
        case 'strike':
          if (e.outcome === 'held') s.sys[e.tgt].gar = (e.gar | 0) + 1;
          else if (e.outcome === 'fallen') s.sys[e.tgt] = { ...s.sys[e.tgt], owner: 'P', gar: 0 };
          break;
        case 'bloomLevel': s.bloom = { level: Math.max(0, e.level - 1), pips: R.RULES.bloomPips - 1 }; break;
        case 'bloomPip': s.bloom = { ...s.bloom, pips: Math.max(0, e.pips - 1) }; break;
        case 'wrenFallen': s.sys.wren = { ...s.sys.wren, owner: 'I' }; s.flags.wren = 'besieged'; break;
        case 'gather': s.gather = Math.max(0, e.n - 1); break;
        case 'announce': hideStrikes = true; break;
        default: break;
      }
    }
  }
  return { state: s, hideStrikes };
}

/**
 * The caption of one enemy-phase step: [[speaker, text]] (story text, at most two lines). `all` = every event of the
 * phase: a strike on a system you defended in person is not told twice (the battle's result already says it).
 */
export function stepCaption(state, step, all = step.events) {
  const out = [];
  const defended = (sys) => all.some((x) => x.k === 'result' && x.op === 'defend' && x.sys === sys);
  const wrenFallen = state.flags && state.flags.wren === 'fallen';
  const say = (id, args) => { try { out.push(reportLine(id, args)); } catch { /* skip */ } };
  for (const e of step.events) {
    switch (e.k) {
      case 'result':
        if (e.won) out.push(['varga', e.op === 'defend' ? RESULTS.held({ sys: e.sys }) : RESULTS.gained({ sys: e.sys, wrenFallen })]);
        else out.push(['varga', e.op === 'defend' ? RESULTS.lost({ sys: e.sys }) : RESULTS.failed({ sys: e.sys })]);
        break;
      case 'cut': say(e.power === 'P' ? 'ownCutOff' : 'cutOff', { sys: e.sys, systems: [e.sys] }); break;
      case 'strike':
        if (e.outcome === 'held') say('strikeHeld', { tgt: e.tgt, gar: e.gar });
        else if (e.outcome === 'fallen') say('strikeFell', { tgt: e.tgt, site: SYSTEMS[e.tgt].site, cut: e.cut || [] });
        else if (e.outcome === 'cancelled') say('strikeCancelled', { tgt: e.tgt, src: e.src });
        else if (e.outcome === 'beaten' && !defended(e.tgt)) out.push(['varga', RESULTS.held({ sys: e.tgt })]);
        else if (e.outcome === 'lost' && !defended(e.tgt)) out.push(['varga', RESULTS.lost({ sys: e.tgt })]);
        break;
      case 'bloomLevel': say('bloomLevel', { level: e.level }); break;
      case 'bloomPip': if (e.soon) say('bloomSoon', {}); break;
      case 'bloomHeld': say(e.mode === 'restored' ? 'bloomSlowed' : 'bloomStopped', {}); break;
      case 'wrenFallen': out.push(['strand', RESULTS.lost({ sys: 'wren' })]); break;
      case 'wrenLastTurn': say('wrenLastTurn', {}); break;
      case 'gather': say('gathering', { n: e.n, max: R.RULES.gatherMax }); break;
      case 'announce': say('strikeAnnounced', e); break;
      case 'skipped': say('strikeSkipped', { sys: e.sys }); break;
      case 'relief': say('relief', { by: e.by }); break;
      default: break;
    }
  }
  return out.slice(0, 2);
}

/** 4 Riflemen, a Barracks */
function plural(name, n) {
  if (n === 1 || /s$/.test(name)) return name;
  return /man$/.test(name) ? name.replace(/man$/, 'men') : `${name}s`;
}
function countList(list) {
  const m = new Map();
  for (const it of list) { const [t, n] = Array.isArray(it) ? it : [it, 1]; m.set(t, (m.get(t) || 0) + (n | 0)); }
  return [...m].map(([t, n]) => {
    const nm = (TYPES[t] && TYPES[t].name) || t;
    if (n < 0) return `−${-n} ${plural(nm, -n)}`; // the difficulty row takes away
    return n > 1 ? `${n} ${plural(nm, n)}` : nm;
  }).join(', ');
}
/** One Why? row of a modifier: "+300 ore · 2 workers · Habitat, Barracks · 4 Riflemen" */
export function modParts(m) {
  const p = [];
  const signed = (n) => (n < 0 ? `−${num(-n)}` : num(n));
  if (m.ore) p.push(`${signed(m.ore)} ore`);
  if (m.flux) p.push(`${signed(m.flux)} flux`);
  if (m.workers) p.push(`${m.workers} worker${m.workers > 1 ? 's' : ''}`);
  if (m.pre && m.pre.length) p.push(countList(m.pre));
  if (m.units && m.units.length) p.push(countList(m.units));
  if (m.drop && m.drop.length) p.push(countList(m.drop.map((t) => [t, -1])));
  if (m.up && (m.up.w || m.up.a)) p.push([m.up.w ? `Weapons ${'I'.repeat(m.up.w)}` : '', m.up.a ? `Armor ${'I'.repeat(m.up.a)}` : ''].filter(Boolean).join(', '));
  return p.join(' · ');
}

// ---------------------------------------------------------------- card markup (the target card; the briefing's Intel reuses it)

/** The verdict strip: word and threat marks in the threat's colour, the two strengths, the fort and first attack. */
export function verdictHTML(card) {
  const v = card.verdict;
  const towers = card.them.towers ? `${card.them.towers} tower${card.them.towers > 1 ? 's' : ''} · ` : '';
  return `<div class="sm-verdict" style="--mk:${MARK_COLOR[v.marks - 1]}"><b class="w">${esc(v.word.toUpperCase())}</b>`
    + `<img class="mk" src="${markURL(v.marks)}" alt="${v.marks} of 4">`
    + `<span class="vs">${esc(UI.you)} <b>${num(v.you)}</b> vs ${esc(UI.them)} <b>${num(v.them)}</b></span></div>`
    + `<div class="sm-vsub">${esc(card.fort)} · ${towers}can attack from ${esc(v.first)} <i>${esc(UI.estimate)}</i></div>`;
}
/** The reward, pros and cons as list items. */
export function cardLinesHTML(card) {
  const L = card.lines;
  const line = (cls, t) => `<li class="${cls}">${esc(t)}</li>`;
  return [line('pro reward', L.reward), ...L.pros.map((p) => line('pro', p.text)), ...L.cons.map((x) => line('con', x.text))].join('');
}
/** Why?: both kits itemised by modifier, the ally's column under yours, the strengths. */
export function whyHTML(card) {
  const rows = (seat) => card.why.filter((m) => m.seat === seat)
    .map((m) => `<div class="wr"><span>${esc(m.label)}</span><b>${esc(modParts(m)) || '—'}</b></div>`).join('');
  const side = (k) => `<div class="wt">${esc(k === 'you' ? UI.youBring : UI.theyHave)}</div>`;
  const total = (st) => `<div class="wr tot"><span>Strength</span><b>${num(st)}</b></div>`;
  const ally = card.allies.length
    ? `<div class="wt sub">${esc(card.allies[0].name)}</div>${rows(2)}<div class="wr tot"><span>Strength</span><b>${num(card.allies[0].strength)}</b></div>` : '';
  return `<div class="sm-whybox"><div class="wc">${side('you')}${rows(0)}${total(card.you.strength)}${ally}</div>`
    + `<div class="wc">${side('them')}${rows(1)}${total(card.them.strength)}</div></div>`;
}
/** The briefing's Intel (8.4): the target card as the star map showed it, read-only (no toggles, no buttons). */
export function intelCardHTML(card) {
  if (!card) return '';
  return `<div class="sm-intel">${verdictHTML(card)}<ul class="sm-lines">${cardLinesHTML(card)}</ul>`
    + `<div class="sm-lose">${esc(card.lines.lose)}</div>${whyHTML(card)}</div>`;
}

// ---------------------------------------------------------------- small drawing helpers

const imgCache = new Map();
function canvasURL(key, make) {
  if (!imgCache.has(key)) imgCache.set(key, make().toDataURL());
  return imgCache.get(key);
}
const markURL = (n) => canvasURL(`m${n}`, () => threatMark(n, 24, MARK_COLOR[n - 1]));
const siteURL = (site, color = '#e8eef4') => canvasURL(`s${site}${color}`, () => siteIcon(site, 24, color));

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
function offscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

const TEMPLATE = `
<div class="sm-head">
  <div class="sm-chips"></div>
  <div class="sm-hbtns"><button class="sm-hb" data-act="log" title="Comms log">✉<span class="lbl"> ${esc(UI.log)}</span></button><button class="sm-hb" data-act="menu" title="Menu">☰</button></div>
</div>
<div class="sm-pop" hidden></div>
<div class="sm-body">
  <div class="sm-mapwrap">
    <canvas class="sm-canvas"></canvas>
    <div class="sm-report" hidden></div>
    <button class="sm-reportTab" data-act="report" hidden>✉ Report</button>
    <div class="sm-caption" hidden></div>
    <div class="sm-logbox" hidden></div>
  </div>
  <aside class="sm-card"></aside>
</div>
<div class="sm-foot"><div class="sm-advice"></div><button class="tb sm-standby" data-act="standbyCard">${esc(UI.standBy)}</button></div>`;

// ---------------------------------------------------------------- the screen

export class StarMap {
  constructor(root, handlers = {}) {
    this.root = root;
    this.h = handlers;
    root.classList.add('starmap');
    root.dataset.fac = 'forge';
    root.innerHTML = TEMPLATE;
    const q = (s) => root.querySelector(s);
    this.el = {
      chips: q('.sm-chips'), pop: q('.sm-pop'), body: q('.sm-body'), wrap: q('.sm-mapwrap'), canvas: q('.sm-canvas'),
      report: q('.sm-report'), reportTab: q('.sm-reportTab'), caption: q('.sm-caption'), log: q('.sm-logbox'),
      card: q('.sm-card'), advice: q('.sm-advice'), standby: q('.sm-standby'),
    };
    this.g = this.el.canvas.getContext('2d');
    this.state = null;
    this.ds = null; // the state as drawn (differs from this.state during the enemy phase)
    this.hideStrikes = false;
    this.report = null;
    this.reportKey = null;
    this.reportOpen = false;
    this.mode = null; // card: null | 'sys' | 'pact' | 'standby'
    this.sel = null;
    this.tog = { reserve: false, host: false, relief: false };
    this.why = false;
    this.warAsk = false;
    this.anim = null;
    this.pos = {};
    this.size = { w: 0, h: 0, dpr: 1 };
    this.bg = null;
    this.layer = null;
    this.dirty = true;
    this.running = false;
    this.lastFrame = 0;
    this.adviceI = 0;
    this.newChips = [];

    this.onClick = (e) => this.click(e);
    this.onKey = (e) => this.key(e);
    this.onResize = () => { this.dirty = true; this.layout(); this.start(); };
    this.onVis = () => { if (!document.hidden) this.start(); };
    root.addEventListener('click', this.onClick);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVis);
    if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(this.onResize); this.ro.observe(this.el.wrap); }
    this.bindPointer();
    this.adviceTimer = setInterval(() => this.cycleAdvice(), 7000);
    if (typeof location !== 'undefined' && location.hash.includes('debug')) window.__riftStarmap = this;
  }

  // ---------------------------------------------------------------- public API

  show(state, { report = null, enemyEvents = null, animate = false } = {}) {
    this.state = state;
    this.root.hidden = false;
    if (report) {
      const key = `${state.turn}:${report.beat && (report.beat.id || report.beat)}:${(report.status || []).map((l) => l.id).join(',')}`;
      if (key !== this.reportKey) {
        this.reportKey = key;
        this.hidePop();
        this.report = report;
        this.reportOpen = state.phase === 'report';
        const b = BEATS[report.beat && (report.beat.id || report.beat)];
        this.newChips = (b && b.show) || [];
        this.chipsShown = false;
      }
    } else if (state.phase === 'orders' || state.phase === 'report') {
      if (this.report && this.reportKey && !this.reportKey.startsWith(`${state.turn}:`)) { this.report = null; this.reportOpen = false; }
    }
    this.cards = this.computeCards(state);
    this.intel = R.mapIntel(state);
    // keep the selection if it still makes sense
    if (this.mode === 'pact' && R.pactBlocked(state) && R.pactBlocked(state) !== 'tallow') this.mode = null;
    this.validateToggles();
    if (animate && enemyEvents && enemySteps(state, enemyEvents).length) { this.hidePop(); this.startAnim(state, enemyEvents); }
    else { this.anim = null; this.setDisplay(state, false); this.el.caption.hidden = true; }
    this.adviceI = 0;
    this.renderAll();
    this.start();
  }

  hide() {
    this.root.hidden = true;
    this.running = false;
  }

  destroy() {
    this.running = false;
    clearInterval(this.adviceTimer);
    this.root.removeEventListener('click', this.onClick);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVis);
    if (this.ro) this.ro.disconnect();
    this.root.innerHTML = '';
    this.root.classList.remove('starmap', 'sm-narrow', 'sm-sheet');
    if (typeof window !== 'undefined' && window.__riftStarmap === this) delete window.__riftStarmap;
  }

  // debug helpers (window.__riftStarmap)
  /** client coordinates of every system's centre */
  positions() {
    const r = this.el.canvas.getBoundingClientRect();
    return Object.fromEntries(Object.entries(this.pos).map(([id, [x, y]]) => [id, [Math.round(r.left + x), Math.round(r.top + y)]]));
  }
  select(id) { this.pick(id); }
  tap(id) { const p = this.pos[id]; if (p) this.tapAt(p[0], p[1]); }
  skip() { if (this.anim) this.finishAnim(); }

  // ---------------------------------------------------------------- derived data

  /** buildBattle cards of every legal battle this turn, keyed by system (Defend wins over nothing else on a system) */
  computeCards(state) {
    const out = {};
    this.legal = R.legalOps(state);
    for (const o of this.legal) {
      if (!BATTLE_OPS.includes(o.op)) continue;
      try { out[o.sys] = { m: o, card: buildBattle(state, { op: o.op, sys: o.sys }).card }; } catch { /* not buildable */ }
    }
    return out;
  }

  validateToggles() {
    const c = this.sel && this.cards[this.sel];
    if (!c) { this.tog = { reserve: false, host: false, relief: false }; return; }
    for (const k of ['reserve', 'host', 'relief']) if (!c.m.can[k]) this.tog[k] = false;
  }

  get canAct() {
    const p = this.state && this.state.phase;
    return (p === 'report' || p === 'orders') && !this.anim;
  }

  isNarrow() {
    const w = this.root.clientWidth || window.innerWidth;
    const coarse = input.touchUI; // the touch-sized layout (docs/TOUCH.md 1.3)
    return w < 820 || (coarse && w < 1100);
  }

  setDisplay(state, hide) {
    this.ds = state;
    this.hideStrikes = hide;
    this.dsIntel = state === this.state ? this.intel : R.mapIntel(state);
    this.dirty = true;
  }

  // ---------------------------------------------------------------- DOM panels

  renderAll() {
    this.root.classList.toggle('sm-anim', !!this.anim);
    this.renderHeader();
    this.renderReport();
    this.renderCard();
    this.renderAdvice();
    this.renderLog();
    this.layout();
  }

  renderHeader() {
    const s = this.ds || this.state;
    const h = R.header(s);
    const pips = (n, of, cls) => Array.from({ length: of }, (_, i) => `<i class="${cls}${i < n ? ' on' : ''}"></i>`).join('');
    const chip = (k, inner) => `<button class="sm-chip${this.newChips.includes(k) && !this.anim ? ' new' : ''}" data-act="chip" data-k="${k}">${inner}</button>`;
    const out = [chip('turn', `<span class="k">Turn</span><b>${h.turn}</b><span class="k">· Act ${ROMAN[h.act] || h.act}</span>`)];
    if (h.bloom) {
      const word = h.bloom.mode === 'running' ? `<b>${h.bloom.level}</b>` : h.bloom.mode === 'slowed' ? `<b>${h.bloom.level}</b><b class="calm">· ${h.bloom.mode}</b>` : `<b class="calm">${h.bloom.mode}</b>`;
      out.push(chip('bloom', `<span class="k">Bloom</span><span class="pips">${pips(h.bloom.pips, R.RULES.bloomPips, 'bp')}</span><span class="k">level</span>${word}`));
    }
    if (h.reserves !== undefined) out.push(chip('reserves', `<span class="k">Reserves</span><span class="pips">${pips(h.reserves, R.RULES.maxReserves, 'rp')}</span>`));
    if (h.favour !== undefined) out.push(chip('favour', `<span class="k">Board</span><span class="pips">${pips(h.favour, R.RULES.maxFavour, 'fp')}</span>`));
    if (h.accord) out.push(chip('accord', `<span class="k">Accord:</span><b class="st-${h.accord}">${h.accord[0].toUpperCase()}${h.accord.slice(1)}</b>`));
    if (h.gather !== undefined) out.push(chip('gathering', `<span class="k">Gathering</span><b>${h.gather}/${R.RULES.gatherMax}</b>`));
    this.el.chips.innerHTML = out.join('');
    // a newly introduced element explains itself once (8.2): once per turn, remembered in the save (ctl.explained)
    if (this.newChips.length && !this.chipsShown && !this.anim && !this.reportOpen) {
      this.chipsShown = true;
      const k = this.newChips.find((x) => this.el.chips.querySelector(`[data-k="${x}"]`));
      const done = this.state.ctl && this.state.ctl.explained === this.state.turn;
      if (k && !done) {
        this.popover(k, this.newChips.filter((x) => TERMS[x]), { auto: true });
        if (this.h.onExplained) this.h.onExplained();
      }
    }
  }

  /** Close the header popover; the chart takes back the room it kept for an explainer. */
  hidePop() {
    if (this.el.pop.hidden) return;
    this.el.pop.hidden = true;
    if (this.popAuto) { this.popAuto = false; this.renderReport(); } // brings the phone's Report tab back, and lays out
  }

  /** The explanation of a header chip under it. auto: the once-per-turn explainer, which the chart makes room for. */
  popover(k, keys = [k], { auto = false } = {}) {
    if (this.popAuto && !auto) { this.popAuto = false; this.dirty = true; }
    const btn = this.el.chips.querySelector(`[data-k="${k}"]`);
    if (!btn) { this.hidePop(); return; }
    const term = (x) => TERMS[x === 'turn' ? 'turn' : x] || null;
    let html = keys.map((x) => term(x)).filter(Boolean).map((t) => `<p><b>${esc(t.term)}.</b> ${esc(t.text)}</p>`).join('');
    if (k === 'accord' && this.canAct && R.pactBlocked(this.state) !== 'stance' && R.pactBlocked(this.state) !== 'offer' && R.pactBlocked(this.state) !== 'closed') {
      html += `<button class="tb primary" data-act="pact">${esc(PACT.title)}</button>`;
    }
    this.el.pop.innerHTML = html;
    this.el.pop.hidden = !html;
    const r = btn.getBoundingClientRect(), rr = this.root.getBoundingClientRect();
    this.el.pop.style.left = `${Math.max(6, Math.min(rr.width - 300, r.left - rr.left))}px`;
    this.el.pop.style.top = `${r.bottom - rr.top + 6}px`;
    this.popKey = k;
    if (auto && html) { this.popAuto = true; this.renderReport(); } else if (!auto) this.layout();
  }

  /** The report's lines: { first (status lines the beat explains, drawn above it), beat, status }. */
  reportLines() {
    const r = this.report;
    if (!r) return { first: [], beat: [], status: [] };
    const k = (this.state.pending && this.state.pending.strikes || [])[0];
    const vars = k ? { S: k.S, source: k.src || '' } : {};
    const beat = r.beat ? beatLines(r.beat).map(([sp, t]) => [sp, fill(t, vars)]) : [];
    const B = BEATS[r.beat && (r.beat.id || r.beat)];
    const lead = (B && B.statusFirst) || [];
    const first = [], status = [];
    for (const l of reportStatus(r.status || [], r.beat)) {
      try { (lead.includes(l.id) ? first : status).push({ line: reportLine(l.id, l.args), sys: l.sys }); } catch { /* skip */ }
    }
    return { first, beat, status };
  }

  renderReport() {
    const { first, beat, status } = this.reportLines();
    const has = first.length || beat.length || status.length;
    const open = has && this.reportOpen && !this.anim;
    this.el.report.hidden = !open;
    // on a phone the tab gives way to a sheet and to the header explainer (both close with a tap anywhere)
    this.el.reportTab.hidden = !has || open || !!this.anim || (this.isNarrow() && (!!this.mode || (this.popAuto && !this.el.pop.hidden)));
    if (!open) { this.layout(); return; }
    const s = this.state;
    const slines = (xs) => (xs.length ? `<div class="sm-status">${xs.map((x) => `<div class="sm-sline"${x.sys ? ` data-act="pick" data-sys="${x.sys}"` : ''}>${lineHTML(x.line, 28)}</div>`).join('')}</div>` : '');
    this.el.report.innerHTML = `<div class="sm-rhead"><b>Turn ${s.turn} · Act ${ROMAN[s.flags.act] || s.flags.act}</b><span>Situation report</span></div>`
      + slines(first)
      + (beat.length ? `<div class="lines">${beat.map((l) => lineHTML(l, 36)).join('')}</div>` : '')
      + slines(status)
      + `<div class="sm-rfoot"><button class="tb primary sm-orders" data-act="orders">${esc(UI.orders)}</button></div>`;
    this.layout();
  }

  renderLog() {
    if (this.el.log.hidden) return;
    const { first, beat, status } = this.reportLines();
    const more = ((this.report && this.report.more) || []).map((l) => { try { return reportLine(l.id, l.args); } catch { return null; } }).filter(Boolean);
    const lines = [...first.map((x) => x.line), ...beat, ...status.map((x) => x.line), ...more];
    this.el.log.innerHTML = `<div class="sm-lhead"><b>${esc(UI.log)}</b><button class="sm-x" data-act="log">✕</button></div>`
      + `<div class="lines">${lines.length ? lines.map((l) => lineHTML(l, 28)).join('') : lineHTML(reportLine('quiet'), 28)}</div>`;
  }

  renderAdvice() {
    this.adviceLines = this.state ? advisorLines(this.state, this.report) : [];
    this.cycleAdvice(true);
    this.el.standby.disabled = !this.canAct;
  }

  cycleAdvice(reset = false) {
    const L = this.adviceLines || [];
    if (!L.length) { this.el.advice.innerHTML = ''; return; }
    if (!reset) this.adviceI = (this.adviceI + 1) % L.length;
    const [sp, text] = L[this.adviceI % L.length];
    const S = SPEAKERS[sp] || { name: sp, color: '#9aa4ae' };
    this.el.advice.innerHTML = `<b style="color:${S.color}">${esc(S.name)}:</b> <span>“${esc(text)}”</span>`;
  }

  // ---------------------------------------------------------------- the card (4.14, 8.2)

  renderCard() {
    const el = this.el.card;
    const s = this.state;
    if (!s) return;
    let html = '';
    if (this.mode === 'pact') html = this.pactHTML();
    else if (this.mode === 'standby') html = this.standbyHTML();
    else if (this.mode === 'sys' && this.sel) html = this.sysHTML(this.sel);
    const open = !!html;
    if (!open) html = this.overviewHTML();
    el.innerHTML = html;
    el.classList.toggle('open', open);
    this.root.classList.toggle('sm-cardopen', open);
  }

  head(id, sub) {
    const S = SYSTEMS[id];
    const o = this.state.sys[id].owner;
    return `<div class="sm-ctitle" style="--own:${OWNER_COLOR[o]}"><img src="${siteURL(S.site, OWNER_COLOR[o])}" alt="">`
      + `<div><b>${esc(S.name.toUpperCase())}</b><span>${esc(SITES[S.site].name)}</span></div>`
      + `<button class="sm-x" data-act="close" title="Close">✕</button></div>`
      + (sub ? `<div class="sm-csub">${sub}</div>` : '');
  }

  battleOp() {
    const c = this.cards[this.sel];
    return { op: c.m.op, sys: this.sel, reserve: this.tog.reserve, host: this.tog.host, relief: this.tog.relief };
  }

  sysHTML(id) {
    const s = this.state;
    const c = this.cards[id];
    if (c) return this.battleHTML(id, c);
    const o = s.sys[id].owner;
    if (o === 'P') return this.ownHTML(id);
    return this.infoHTML(id);
  }

  battleHTML(id, c) {
    const s = this.state;
    const op = this.battleOp();
    let card = c.card;
    if (op.reserve || op.host || op.relief) { try { card = buildBattle(s, op).card; } catch { /* keep the plain card */ } }
    const fac = FACTIONS[card.faction] ? FACTIONS[card.faction].name : '';
    const sub = esc([fac, card.fort, card.command].filter(Boolean).join(' · '));
    const L = card.lines;
    const verdict = verdictHTML(card);
    const lines = cardLinesHTML(card);
    const why = `<button class="sm-why tb quiet" data-act="why" aria-expanded="${this.why}">${esc(UI.why)} ${this.why ? '▾' : '▸'}</button>`
      + (this.why ? whyHTML(card) : '');
    // toggles
    const t = [];
    const sw = (k, label, extra = '') => `<button class="sm-tog${this.tog[k] ? ' on' : ''}" data-act="tog" data-k="${k}" role="switch" aria-checked="${this.tog[k]}"${this.canAct ? '' : ' disabled'}>`
      + `<i></i><span>${esc(label)}</span>${extra}</button>`;
    if (c.m.can.reserve || this.tog.reserve) {
      const prev = card.toggles && card.toggles.reserve && !this.tog.reserve ? `<em>→ ${esc(UI.you)} ${num(card.toggles.reserve.youShown)}</em>` : '';
      t.push(sw('reserve', fill(UI.commitReserve, { n: s.reserves }), prev));
    }
    if (c.m.can.host) {
      const prev = card.toggles && card.toggles.host && !this.tog.host ? `<em>→ ${esc(card.toggles.host.word)}</em>` : '';
      t.push(sw('host', UI.callHost, prev));
    }
    if (c.m.can.relief) t.push(sw('relief', UI.acceptRelief));
    // commit
    const m = c.m;
    const label = m.op === 'defend' ? UI.defend : m.op === 'relieve' ? (m.favour ? UI.relieveFavour : UI.relieve) : UI.launch;
    const extra = [];
    if (m.op === 'defend') {
      if (R.canPost(s, id) && this.canAct) extra.push(`<button class="tb" data-act="post">${esc(UI.postReserve)}</button>`);
      if (this.legal.some((o) => o.op === 'fortify' && o.sys === id)) extra.push(`<button class="tb" data-act="fortify"${this.canAct ? '' : ' disabled'}>${esc(UI.fortify)}</button>`);
    }
    const commit = this.warAsk
      ? `<div class="sm-confirm"><p>${esc(UI.warConfirm)}</p><div class="row"><button class="tb" data-act="warNo">✕</button><button class="big primary sm-commit danger" data-act="warYes">${esc(label)}</button></div></div>`
      : `<button class="big primary sm-commit" data-act="commit"${this.canAct ? '' : ' disabled'}>${esc(label)}</button>`;
    return `<div class="sm-cbody">${this.head(id, sub)}${verdict}<ul class="sm-lines">${lines}</ul>`
      + `<div class="sm-lose">${esc(L.lose)}</div>${why}</div>`
      + `<div class="sm-cfoot">${t.length ? `<div class="sm-togs">${t.join('')}</div>` : ''}${extra.length ? `<div class="sm-extra">${extra.join('')}</div>` : ''}${commit}</div>`;
  }

  ownHTML(id) {
    const s = this.state;
    const v = this.intel[id];
    const h = R.header(s);
    const site = SITES[SYSTEMS[id].site];
    const subParts = [FACTIONS.forge.name];
    if (id === CAPITALS.P) subParts.push(site.name);
    else if (h.garrison) subParts.push(`Garrison ${s.sys[id].gar} of ${R.RULES.maxGar}`);
    const lines = [];
    if (id === CAPITALS.P) lines.push(`<li class="pro">+ ${esc(site.name)}: ${esc(site.effect)}</li>`);
    else if (v.cut) lines.push(`<li class="con">− ${esc(TERMS.cutoff.text)}</li>`);
    else lines.push(`<li class="pro">+ ${esc(site.effect)}</li>`);
    const btns = [];
    if (R.canPost(s, id) && this.canAct) btns.push(`<button class="tb" data-act="post">${esc(UI.postReserve)}</button>`);
    const fort = this.legal.some((o) => o.op === 'fortify' && o.sys === id);
    if (fort) btns.push(`<button class="big primary sm-commit" data-act="fortify"${this.canAct ? '' : ' disabled'}>${esc(UI.fortify)}</button>`);
    return `<div class="sm-cbody">${this.head(id, esc(subParts.join(' · ')))}<ul class="sm-lines">${lines.join('')}</ul></div>`
      + (btns.length ? `<div class="sm-cfoot"><div class="sm-extra">${btns.join('')}</div></div>` : '');
  }

  infoHTML(id) {
    const s = this.state;
    const v = this.intel[id];
    const sys = s.sys[id];
    const site = SITES[SYSTEMS[id].site];
    const fac = { T: 'thorn', L: 'lumen', I: 'forge' }[sys.owner];
    const owner = sys.owner === 'I' ? SYSTEMS[id].name : FACTIONS[fac].name;
    const fort = sys.doc === 'siege' ? SIEGE_NAME : FORT_NAMES[sys.F] || '';
    const sub = [owner, fort, v.dist <= 2 ? COMMANDS[sys.cmd].name : ''].filter(Boolean).join(' · ');
    const lines = [];
    lines.push(`<li class="pro">+ ${esc(id === CAPITALS.T ? `Win: ${site.effect}` : site.effect)}</li>`);
    if (v.strength !== undefined) lines.push(`<li class="info">Strength ${num(round50(v.strength))}</li>`);
    else if (v.range) lines.push(`<li class="info">Strength ${num(v.range[0])}–${num(v.range[1])}</li>`);
    if (v.cut) lines.push(`<li class="pro">+ ${esc(TERMS.cutoff.text)}</li>`);
    const left = wrenTurnsLeft(s);
    if (id === 'wren' && left !== null && R.taught(s, 'reserves')) lines.push(`<li class="con">− ${esc(TERMS.wrenDeadline.text)}</li>`);
    const why = sys.owner === 'L' && s.accord.stance === 'pact' ? PACT.pay[2] : UI.notLegal;
    return `<div class="sm-cbody">${this.head(id, esc(sub))}<ul class="sm-lines">${lines.join('')}</ul></div>`
      + `<div class="sm-cfoot"><div class="sm-reason">${esc(why)}</div></div>`;
  }

  standbyHTML() {
    const s = this.state;
    const lines = [];
    for (const k of (s.pending && s.pending.strikes) || []) {
      if (k.done || s.sys[k.tgt].owner !== 'P') continue;
      const out = R.strikeOutcome(s, k);
      lines.push(out === 'fall' ? `<li class="con">− ${esc(reportLine('adviseStrike', { target: k.tgt })[1])}</li>`
        : `<li class="pro">+ ${esc(reportLine('strikeAnnounced', { ...k, outcome: out })[1])}</li>`);
    }
    lines.push(`<li class="info">${esc(TERMS.turn.text)}</li>`);
    return `<div class="sm-cbody"><div class="sm-ctitle"><div><b>${esc(UI.standBy.toUpperCase())}</b><span>Turn ${s.turn}</span></div>`
      + `<button class="sm-x" data-act="close">✕</button></div><ul class="sm-lines">${lines.join('')}</ul></div>`
      + `<div class="sm-cfoot"><button class="big primary sm-commit" data-act="standby"${this.canAct ? '' : ' disabled'}>${esc(UI.standBy)}</button></div>`;
  }

  pactHTML() {
    const s = this.state;
    const why = R.pactBlocked(s);
    const gain = PACT.gain.map((t) => `<li class="pro">+ ${esc(t)}</li>`).join('');
    const pay = PACT.pay.map((t) => `<li class="con">− ${esc(t)}</li>`).join('');
    const foot = why === 'tallow'
      ? `<div class="sm-reason">${esc(PACT.noTallow)}</div>`
      : `<div class="sm-extra"><button class="tb" data-act="close">${esc(PACT.later)}</button><button class="big primary sm-commit" data-act="sign"${!why && this.canAct ? '' : ' disabled'}>${esc(PACT.sign)}</button></div>`;
    return `<div class="sm-cbody"><div class="sm-ctitle" style="--own:${OWNER_COLOR.L}"><img src="${siteURL('core', OWNER_COLOR.L)}" alt="">`
      + `<div><b>${esc(PACT.title.toUpperCase())}</b><span>${esc(FACTIONS.lumen.name)}</span></div><button class="sm-x" data-act="close">✕</button></div>`
      + `<ul class="sm-lines">${gain}${pay}</ul><div class="sm-lose">${esc(PACT.closes)}</div></div><div class="sm-cfoot">${foot}</div>`;
  }

  overviewHTML() {
    const s = this.state;
    const rows = [];
    for (const o of this.legal) {
      const c = this.cards[o.sys];
      if (!c || c.m.op !== o.op) continue;
      const v = c.card.verdict;
      const tag = o.op === 'defend' ? UI.defend : o.op === 'relieve' ? UI.relieve : '';
      rows.push(`<button class="sm-orow" data-act="pick" data-sys="${o.sys}" style="--own:${OWNER_COLOR[s.sys[o.sys].owner]};--mk:${MARK_COLOR[v.marks - 1]}">`
        + `<img class="si" src="${siteURL(SYSTEMS[o.sys].site, OWNER_COLOR[s.sys[o.sys].owner])}" alt="">`
        + `<span class="nm"><b>${esc(SYSTEMS[o.sys].name)}</b>${tag ? `<small>${esc(tag)}</small>` : ''}<small>${esc(SITES[SYSTEMS[o.sys].site].name)}</small></span>`
        + `<span class="th"><b>${esc(v.word)}</b><img src="${markURL(v.marks)}" alt=""></span>`
        + `<span class="vs">${num(v.you)} vs ${num(v.them)}</span></button>`);
    }
    if (!R.pactBlocked(s) || R.pactBlocked(s) === 'tallow') {
      if (s.accord.offer === 'open' && s.accord.stance === 'neutral' && s.flags.act < 3) {
        rows.push(`<button class="sm-orow pact" data-act="pact" style="--own:${OWNER_COLOR.L}"><img class="si" src="${siteURL('core', OWNER_COLOR.L)}" alt="">`
          + `<span class="nm"><b>${esc(PACT.title)}</b><small>${esc(FACTIONS.lumen.name)}</small></span></button>`);
      }
    }
    // the difficulty (4.18): shown here, changed in the campaign menu between battles
    const lv = R.levelOf(s);
    const level = `<div class="sm-level lv-${lv}" data-level="${lv}"><b>${esc(fill(LEVEL_TEXT.map, { level: LEVEL_TEXT[lv].name }))}</b>`
      + `<button class="tb quiet" data-act="menu">${esc(UI.menuShort)}</button></div>`;
    return `<div class="sm-cbody sm-ov"><h3>${esc(UI.orders)} <small>Turn ${s.turn}</small></h3>${rows.join('')}</div><div class="sm-cfoot">${level}</div>`;
  }

  // ---------------------------------------------------------------- input

  click(e) {
    const t = e.target.closest('[data-act]');
    if (!t || !this.root.contains(t)) {
      if (!e.target.closest('.sm-pop') && !e.target.closest('.sm-chip')) this.hidePop();
      return;
    }
    const act = t.dataset.act;
    if (act !== 'chip' && !t.closest('.sm-pop')) this.hidePop();
    const s = this.state;
    switch (act) {
      case 'chip':
        if (!this.el.pop.hidden && this.popKey === t.dataset.k) this.hidePop();
        else this.popover(t.dataset.k);
        break;
      case 'menu': if (this.h.onMenu) this.h.onMenu(); break;
      case 'log': this.el.log.hidden = !this.el.log.hidden; this.renderLog(); break;
      case 'orders':
        this.reportOpen = false;
        this.renderReport();
        this.renderHeader();
        if (this.newChips.length && !this.chipsShown) this.renderHeader();
        this.dirty = true;
        if (this.report && this.report.beat && (this.report.beat.id || this.report.beat) === 'offer' && [null, 'tallow'].includes(R.pactBlocked(s))) this.openMode('pact'); // without Tallow the card says why
        if (this.h.onOrders) this.h.onOrders();
        break;
      case 'report': this.reportOpen = true; this.renderReport(); this.dirty = true; break;
      case 'pick': this.pick(t.dataset.sys); break;
      case 'close': this.closeCard(); break;
      case 'why': this.why = !this.why; this.renderCard(); this.layout(); break;
      case 'tog': this.tog[t.dataset.k] = !this.tog[t.dataset.k]; this.warAsk = false; this.renderCard(); break;
      case 'commit': {
        if (!this.canAct || !this.cards[this.sel]) break;
        const c = this.cards[this.sel];
        if (c.m.war && !this.warAsk) { this.warAsk = true; this.renderCard(); break; }
        if (this.h.onBrief) this.h.onBrief(this.battleOp());
        break;
      }
      case 'warYes': if (this.canAct && this.h.onBrief) this.h.onBrief(this.battleOp()); break;
      case 'warNo': this.warAsk = false; this.renderCard(); break;
      case 'post': if (this.canAct && R.canPost(s, this.sel) && this.h.onFree) this.h.onFree({ a: 'post', sys: this.sel }); break;
      case 'fortify': if (this.canAct && this.h.onOrder) this.h.onOrder({ op: 'fortify', sys: this.sel }); break;
      case 'standbyCard': this.openMode('standby'); break;
      case 'standby': if (this.canAct && this.h.onOrder) this.h.onOrder({ op: 'standby' }); break;
      case 'pact': this.openMode('pact'); break;
      case 'sign': if (this.canAct && !R.pactBlocked(s) && this.h.onFree) this.h.onFree({ a: 'sign' }); break;
      default: break;
    }
  }

  openMode(mode) {
    this.mode = mode;
    this.sel = null;
    this.why = false;
    this.warAsk = false;
    if (this.isNarrow()) this.reportOpen = false;
    this.renderReport();
    this.renderCard();
    this.layout();
  }

  pick(id) {
    if (!SYSTEMS[id]) return;
    if (this.sel !== id) { this.tog = { reserve: false, host: false, relief: false }; this.why = false; this.warAsk = false; }
    this.mode = 'sys';
    this.sel = id;
    if (this.isNarrow()) this.reportOpen = false;
    this.renderReport();
    this.renderCard();
    this.layout();
  }

  closeCard() {
    this.mode = null;
    this.sel = null;
    this.warAsk = false;
    this.renderReport(); // on a phone the Report tab hides while a sheet is open: bring it back
    this.renderCard();
    this.layout();
  }

  bindPointer() {
    const c = this.el.canvas;
    let down = null;
    c.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
    c.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 12) return; // drag does nothing (8.2)
      const r = c.getBoundingClientRect();
      this.tapAt(e.clientX - r.left, e.clientY - r.top);
    });
    c.addEventListener('pointercancel', () => { down = null; });
    this.el.caption.addEventListener('pointerup', () => this.skip());
  }

  /** a tap at canvas coordinates (CSS px) */
  tapAt(x, y) {
    if (this.anim) { this.hidePop(); this.finishAnim(); return; }
    // hit-test against the chart as the player saw it: closing the explainer gives its room back to the chart
    let best = null, bd = Infinity;
    const hit = Math.max(DISC_R, this.r + 8);
    for (const [id, [px, py]] of Object.entries(this.pos)) {
      const d = Math.hypot(px - x, py - y);
      if (d < hit && d < bd) { bd = d; best = id; }
    }
    this.hidePop();
    if (best) this.pick(best);
    else if (this.mode) this.closeCard();
  }

  key(e) {
    if (this.root.hidden || !this.state) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (document.querySelector('.screen.overlay:not([hidden])')) return; // a menu is open over the map
    if (this.anim) { this.finishAnim(); e.preventDefault(); return; }
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (dirs[e.key]) {
      e.preventDefault();
      if (this.mode === 'sys' && this.sel) { const n = neighbourToward(this.sel, ...dirs[e.key]); if (n) this.pick(n); }
      else {
        const first = (this.state.turn === 1 && this.cards.tallow) ? 'tallow' : Object.keys(this.cards)[0] || CAPITALS.P;
        this.pick(first);
      }
    } else if (e.key === 'Enter') {
      const b = this.el.card.querySelector('.sm-commit:not([disabled])');
      if (b && this.mode) { e.preventDefault(); b.click(); }
    } else if (e.key === 'Escape') {
      if (!this.el.pop.hidden) this.hidePop();
      else if (!this.el.log.hidden) this.el.log.hidden = true;
      else if (this.warAsk) { this.warAsk = false; this.renderCard(); }
      else if (this.mode) this.closeCard();
      else if (this.reportOpen) { this.reportOpen = false; this.renderReport(); }
    }
  }

  // ---------------------------------------------------------------- layout and view

  layout() {
    const wrap = this.el.wrap;
    const narrow = this.isNarrow();
    this.root.classList.toggle('sm-narrow', narrow);
    const sheet = narrow && !!this.mode;
    this.root.classList.toggle('sm-sheet', sheet);
    // a phone on its side: a bottom sheet would leave the chart a strip too short to tap a system in, so the card
    // docks on the right at full height instead (TOUCH.md 5.4). Touch UI only: a short mouse window keeps the sheet.
    const side = input.touchUI && narrow && window.innerHeight < 500 && window.innerWidth >= window.innerHeight * 1.5;
    this.root.classList.toggle('sm-side', side);
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w !== this.size.w || h !== this.size.h || dpr !== this.size.dpr) {
      this.size = { w, h, dpr };
      this.el.canvas.width = Math.round(w * dpr);
      this.el.canvas.height = Math.round(h * dpr);
      this.bg = null;
    }
    const full = { x: 0, y: 0, w, h };
    const capB = this.anim ? 64 : 0; // the enemy-phase caption sits under the chart
    // the bottom margin keeps a disc and its two label lines (name, marks, strength) inside the chart
    const pad = (rw, rh) => ({ l: Math.max(rw * 0.06, 44), r: Math.max(rw * 0.06, 44), t: Math.max(rh * 0.06, 34), b: Math.max(rh * 0.06, LABEL_B) + capB });
    const aspect = narrow ? 1.8 : 1.3;
    this.fullTf = fitView(FULL_BOX, full, pad(w, h), { aspect });
    let tf = this.fullTf;
    // desktop: the report panel sits over the map's left side, so the chart moves into the space beside it (8.3);
    // the same for the once-per-turn explainer under the header (on a phone the chart moves down below it instead)
    let rep = !narrow && !this.el.report.hidden ? this.el.report.offsetWidth + 12 : 0;
    let top = 0;
    if (this.popAuto && !this.el.pop.hidden) {
      const pr = this.el.pop.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      if (!narrow && pr.right - wr.left + 12 < w - 360) rep = Math.max(rep, pr.right - wr.left + 12);
      else top = Math.max(0, pr.bottom - wr.top + 4);
    }
    if (rep && w - rep > 360) {
      const rect = { x: rep, y: 0, w: w - rep, h };
      tf = fitView(FULL_BOX, rect, pad(rect.w, h), { aspect: 1.6 });
    } else if (top && h - top > 200) {
      const rect = { x: 0, y: top, w, h: h - top };
      tf = fitView(FULL_BOX, rect, pad(w, rect.h), { aspect });
    }
    if (sheet && side) {
      const cw = this.el.card.offsetWidth || 0;
      const rect = { x: 0, y: 0, w: Math.max(200, w - cw), h };
      tf = this.sel ? fitView(focusBox(this.state, this.sel), rect, pad(rect.w, h), { aspect: 1.8, maxScale: Math.max(this.fullTf.sx, this.fullTf.sy) * 2.4 })
        : fitView(FULL_BOX, rect, pad(rect.w, h), { aspect });
    } else if (sheet && this.sel) {
      const sh = this.el.card.offsetHeight || 0;
      const rect = { x: 0, y: 0, w, h: Math.max(120, h - sh) };
      const fb = focusBox(this.state, this.sel);
      const big = Math.max(this.fullTf.sx, this.fullTf.sy) * 2.4;
      tf = fitView(fb, rect, pad(rect.w, rect.h), { aspect: 1.8, maxScale: big });
    } else if (sheet) {
      const sh = this.el.card.offsetHeight || 0;
      tf = fitView(FULL_BOX, { x: 0, y: 0, w, h: Math.max(120, h - sh) }, pad(w, h - sh), { aspect });
    }
    this.tf = tf;
    this.r = narrow ? Math.max(14, Math.min(DISC_R, Math.min(tf.sx, tf.sy) * 2.6)) : DISC_R;
    for (const id of SYSTEM_IDS) this.pos[id] = [tf.ox + SYSTEMS[id].x * tf.sx, tf.oy + SYSTEMS[id].y * tf.sy];
    this.dirty = true;
  }

  // ---------------------------------------------------------------- the enemy phase (8.3)

  startAnim(state, events) {
    const steps = enemySteps(state, events);
    this.anim = { events, steps, i: 0, t0: performance.now(), applied: false };
    this.mode = null;
    this.sel = null;
    const d = displayState(state, events, 0);
    this.setDisplay(d.state, d.hideStrikes);
    this.showCaption();
  }

  showCaption() {
    const a = this.anim;
    const step = a.steps[a.i];
    const lines = stepCaption(this.state, step, a.events);
    this.el.caption.hidden = false;
    this.el.caption.innerHTML = `<span class="n">${a.i + 1}/${a.steps.length}</span>`
      + lines.map(([sp, t]) => { const S = SPEAKERS[sp] || { name: sp, color: '#9aa4ae' }; return `<p><b style="color:${S.color}">${esc(S.name)}</b> ${esc(t)}</p>`; }).join('');
  }

  advanceAnim(now) {
    const a = this.anim;
    const t = now - a.t0;
    if (!a.applied && t >= STEP_MS * 0.72) {
      a.applied = true;
      const d = displayState(this.state, a.events, a.i + 1);
      this.setDisplay(d.state, d.hideStrikes);
      this.renderHeader();
      const chip = a.steps[a.i].events.some((e) => e.k === 'bloomLevel' || e.k === 'bloomPip') && this.el.chips.querySelector('[data-k="bloom"]');
      if (chip) chip.classList.add('flash');
    }
    if (t >= STEP_MS) {
      a.i += 1;
      a.t0 = now;
      a.applied = false;
      if (a.i >= a.steps.length) this.finishAnim();
      else this.showCaption();
    }
  }

  finishAnim() {
    this.anim = null;
    this.el.caption.hidden = true;
    this.setDisplay(this.state, false);
    this.renderAll();
  }

  /** effects of the current step at time t (0..1 of the step) */
  drawEffects(g, t) {
    const a = this.anim;
    const step = a.steps[a.i];
    const P = (id) => this.pos[id];
    const burst = (id, color, at = 0.55) => {
      if (!P(id) || t < at) return;
      const k = Math.min(1, (t - at) / 0.4);
      const [x, y] = P(id);
      g.strokeStyle = rgba(color, 1 - k);
      g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, this.r + 4 + k * 26, 0, Math.PI * 2); g.stroke();
    };
    for (const e of step.events) {
      switch (e.k) {
        case 'result': burst(e.sys, e.won ? OWNER_COLOR.P : '#ff5a4f', 0.2); break;
        case 'cut': case 'uncut': burst(e.sys, '#c8d0d8', 0.4); break;
        case 'strike': {
          const col = e.outcome === 'fallen' || e.outcome === 'lost' ? '#ff5a4f' : e.outcome === 'cancelled' ? '#8a96a3' : '#6fdc7a';
          if (e.src && P(e.src) && e.outcome !== 'cancelled') {
            const k = Math.min(1, t / 0.55);
            const [x0, y0] = P(e.src), [x1, y1] = P(e.tgt);
            const x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k;
            g.strokeStyle = rgba(OWNER_COLOR[e.power] || OWNER_COLOR.T, 0.8);
            g.lineWidth = 3;
            g.beginPath(); g.moveTo(x0 + (x1 - x0) * Math.max(0, k - 0.3), y0 + (y1 - y0) * Math.max(0, k - 0.3)); g.lineTo(x, y); g.stroke();
            g.fillStyle = '#fff';
            g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
          }
          burst(e.tgt, col);
          break;
        }
        case 'bloomLevel': case 'bloomPip': burst('rootfall', OWNER_COLOR.T, 0.1); break;
        case 'wrenFallen': burst('wren', '#ff5a4f', 0.2); break;
        case 'wrenLastTurn': burst('wren', '#e8c96a', 0.2); break;
        case 'gather': burst(CAPITALS.T, '#e0a030', 0.2); break;
        case 'skipped': burst(e.sys, '#6fdc7a', 0.2); break;
        case 'announce': {
          if (!P(e.src) || !P(e.tgt)) break;
          const k = Math.min(1, t / 0.7);
          const [x0, y0] = P(e.src), [x1, y1] = P(e.tgt);
          g.setLineDash([8, 6]);
          g.strokeStyle = e.outcome === 'fall' ? '#ff5a4f' : '#6fdc7a';
          g.lineWidth = 2.5;
          g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k); g.stroke();
          g.setLineDash([]);
          break;
        }
        default: break;
      }
    }
  }

  // ---------------------------------------------------------------- the frame loop

  start() {
    if (this.running || this.root.hidden || !this.state) return;
    this.running = true;
    const loop = (now) => {
      if (!this.running || this.root.hidden || !this.root.getClientRects().length) { this.running = false; return; }
      if (document.hidden) { this.running = false; return; } // restarted by visibilitychange
      requestAnimationFrame(loop);
      if (now - this.lastFrame < FPS_MS) return;
      this.lastFrame = now;
      this.frame(now);
    };
    requestAnimationFrame(loop);
  }

  frame(now) {
    if (!this.state || !this.size.w) return;
    if (this.anim) this.advanceAnim(now);
    if (!this.bg) { this.bg = this.renderBackdrop(); this.dirty = true; }
    if (this.dirty) { this.layer = this.renderLayer(); this.dirty = false; }
    const g = this.g;
    const { dpr } = this.size;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.layer, 0, 0); // the backdrop is already in it: one full-size blit per frame
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawDots(g, now);
    if (this.anim) this.drawEffects(g, Math.min(1, (now - this.anim.t0) / STEP_MS));
    else this.drawPulses(g, now);
  }

  /** moving dots on supplied lanes: the only ambient animation (8.2) */
  drawDots(g, now) {
    for (const L of this.lanes || []) {
      if (L.kind !== 'supply') continue;
      const [x0, y0] = this.pos[L.from], [x1, y1] = this.pos[L.to];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(1, Math.floor(len / 46));
      const off = this.r / len;
      g.fillStyle = rgba(OWNER_COLOR[L.owner], 0.9);
      for (let i = 0; i < n; i++) {
        const k = off + (((now / 2600) + i / n) % 1) * (1 - 2 * off);
        g.fillRect(x0 + (x1 - x0) * k - 1.5, y0 + (y1 - y0) * k - 1.5, 3, 3);
      }
    }
  }

  drawPulses(g, now) {
    const s = this.state;
    const ph = (now % 1600) / 1600;
    if (this.canAct) {
      for (const id of Object.keys(this.cards)) {
        if (!this.pos[id]) continue;
        const strong = s.turn !== 1 || id === 'tallow';
        const a = (strong ? 0.75 : 0.28) * (1 - ph);
        const [x, y] = this.pos[id];
        g.strokeStyle = rgba(MARK_COLOR[this.cards[id].card.verdict.marks - 1], a);
        g.lineWidth = strong ? 2.5 : 1.5;
        g.beginPath(); g.arc(x, y, this.r + 5 + ph * (strong ? 16 : 10), 0, Math.PI * 2); g.stroke();
      }
    }
    // report: each line highlights its system (8.3)
    if (this.reportOpen && this.report) {
      const ids = new Set((this.report.status || []).map((l) => l.sys).filter(Boolean));
      const k = 0.5 + 0.5 * Math.sin(now / 260);
      for (const id of ids) {
        if (!this.pos[id]) continue;
        const [x, y] = this.pos[id];
        g.strokeStyle = `rgba(255,215,106,${0.35 + 0.5 * k})`;
        g.lineWidth = 2;
        g.setLineDash([5, 5]);
        g.beginPath(); g.arc(x, y, this.r + 9, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
      }
    }
    // the selection: four brackets turning slowly
    if (this.mode === 'sys' && this.sel && this.pos[this.sel]) {
      const [x, y] = this.pos[this.sel];
      const rot = now / 1800;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2.5;
      for (let i = 0; i < 4; i++) {
        const a0 = rot + (i * Math.PI) / 2;
        g.beginPath(); g.arc(x, y, this.r + 7, a0, a0 + 0.7); g.stroke();
      }
    }
  }

  // ---------------------------------------------------------------- pre-rendered layers

  /** the nebula backdrop, drawn once per canvas size */
  renderBackdrop() {
    const { w, h, dpr } = this.size;
    const c = offscreen(w * dpr, h * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    const rnd = mulberry(0x51a7);
    g.fillStyle = '#04070b';
    g.fillRect(0, 0, w, h);
    const tf = this.fullTf;
    const at = (x, y) => [tf.ox + x * tf.sx, tf.oy + y * tf.sy];
    const S = Math.max(w, h);
    // clouds, tinted by the powers that hold that part of the Reach
    const clouds = [
      [6, 52, 0.42, '#1d4f7a', 0.55], [26, 30, 0.36, '#173a5e', 0.4], [40, 70, 0.3, '#1e2f55', 0.35],
      [70, 34, 0.38, '#5a3212', 0.45], [92, 50, 0.34, '#6a2a12', 0.5], [62, 14, 0.3, '#3d2a14', 0.35],
      [76, 82, 0.4, '#0f4a44', 0.5], [46, 86, 0.3, '#13403f', 0.35], [54, 46, 0.5, '#2a1f45', 0.35],
    ];
    g.globalCompositeOperation = 'lighter';
    for (const [x, y, r, col, a] of clouds) {
      const [cx, cy] = at(x, y);
      for (let i = 0; i < 3; i++) {
        const rr = S * r * (0.6 + rnd() * 0.6);
        const ox = cx + (rnd() - 0.5) * rr * 0.6, oy = cy + (rnd() - 0.5) * rr * 0.5;
        const gr = g.createRadialGradient(ox, oy, 0, ox, oy, rr);
        gr.addColorStop(0, rgba(col, a * 0.55));
        gr.addColorStop(0.5, rgba(col, a * 0.2));
        gr.addColorStop(1, rgba(col, 0));
        g.fillStyle = gr;
        g.fillRect(ox - rr, oy - rr, rr * 2, rr * 2);
      }
    }
    // dust: darker streaks
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 7; i++) {
      const x = rnd() * w, y = rnd() * h, rr = S * (0.08 + rnd() * 0.14);
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, 'rgba(2,3,6,0.45)');
      gr.addColorStop(1, 'rgba(2,3,6,0)');
      g.save(); g.translate(x, y); g.scale(1.8, 0.6); g.rotate(rnd() * Math.PI); g.translate(-x, -y);
      g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      g.restore();
    }
    // stars
    const n = Math.round((w * h) / 700);
    for (let i = 0; i < n; i++) {
      const a = 0.15 + rnd() * rnd() * 0.85;
      const t = rnd();
      g.fillStyle = t < 0.15 ? `rgba(255,214,170,${a})` : t < 0.3 ? `rgba(170,210,255,${a})` : `rgba(235,240,255,${a})`;
      const sz = rnd() < 0.93 ? 1 : 1.6;
      g.fillRect(rnd() * w, rnd() * h, sz, sz);
    }
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 18; i++) {
      const x = rnd() * w, y = rnd() * h, rr = 3 + rnd() * 5;
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)');
      gr.addColorStop(0.3, 'rgba(180,210,255,0.25)');
      gr.addColorStop(1, 'rgba(180,210,255,0)');
      g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      g.fillStyle = 'rgba(200,225,255,0.25)';
      g.fillRect(x - rr * 2, y - 0.5, rr * 4, 1);
      g.fillRect(x - 0.5, y - rr * 2, 1, rr * 4);
    }
    g.globalCompositeOperation = 'source-over';
    // chart grid: the 0-100 box of the plotting table, every 10 units
    g.strokeStyle = 'rgba(110,170,230,0.06)';
    g.lineWidth = 1;
    g.beginPath();
    for (let u = 0; u <= 100; u += 10) {
      const [x] = at(u, 0); const [, y] = at(0, u);
      g.moveTo(Math.round(x) + 0.5, 0); g.lineTo(Math.round(x) + 0.5, h);
      g.moveTo(0, Math.round(y) + 0.5); g.lineTo(w, Math.round(y) + 0.5);
    }
    g.stroke();
    g.fillStyle = 'rgba(110,170,230,0.22)';
    g.font = '9px system-ui, sans-serif';
    for (let u = 10; u < 100; u += 20) { const [x] = at(u, 0); g.fillText(String(u), x + 3, 11); }
    // vignette
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
    return c;
  }

  /** the backdrop, then lanes, strike arrows, systems, labels and badges for the drawn state */
  renderLayer() {
    const { w, h, dpr } = this.size;
    const c = this.layer && this.layer.width === Math.round(w * dpr) && this.layer.height === Math.round(h * dpr) ? this.layer : offscreen(w * dpr, h * dpr);
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.bg, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = this.ds || this.state;
    const intel = this.dsIntel || this.intel;
    const r = this.r;
    const P = this.pos;
    this.lanes = laneStyles(s);
    // territory glow
    for (const id of SYSTEM_IDS) {
      const o = s.sys[id].owner;
      const [x, y] = P[id];
      const rr = r * 3.4;
      const gr = g.createRadialGradient(x, y, r * 0.6, x, y, rr);
      gr.addColorStop(0, rgba(OWNER_COLOR[o], o === 'I' ? 0.12 : 0.2));
      gr.addColorStop(1, rgba(OWNER_COLOR[o], 0));
      g.fillStyle = gr;
      g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    // lanes
    g.lineCap = 'round';
    for (const L of this.lanes) {
      const [x0, y0] = P[L.a], [x1, y1] = P[L.b];
      if (L.kind === 'plain') { g.strokeStyle = 'rgba(150,165,180,0.32)'; g.lineWidth = 1.2; g.setLineDash([]); }
      else if (L.kind === 'corridor') { g.strokeStyle = rgba(OWNER_COLOR.P, 0.85); g.lineWidth = 2.2; g.setLineDash([7, 6]); }
      else {
        g.strokeStyle = rgba(OWNER_COLOR[L.owner], 0.18); g.lineWidth = 7; g.setLineDash([]);
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        g.strokeStyle = rgba(OWNER_COLOR[L.owner], 0.75); g.lineWidth = 2;
      }
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    g.setLineDash([]);
    // strike arrows (3.4: always shown, with their outcome)
    const labels = [];
    if (!this.hideStrikes) for (const k of (s.pending && s.pending.strikes) || []) { const l = this.drawStrike(g, s, k); if (l) labels.push(l); }
    // systems
    const h0 = R.header(this.state);
    const fs = this.root.classList.contains('sm-narrow') ? 10.5 : 12;
    const boxes = [];
    for (const id of SYSTEM_IDS) boxes.push(...this.drawSystem(g, s, intel[id], id, r, fs, h0));
    // strike labels last, over the discs they might reach (a short lane on a phone), moved clear of the systems'
    // drawings and of each other where they can be
    for (const l of spreadTags(labels, boxes, { bounds: { w, h } })) drawTag(g, l);
    return c;
  }

  drawStrike(g, s, k) {
    if (!k.src || !this.pos[k.src] || !this.pos[k.tgt]) return;
    const out = R.strikeOutcome(s, k);
    const col = out === 'fall' || out === 'lost' ? '#ff5a4f' : '#6fdc7a';
    const [x0, y0] = this.pos[k.src], [x1, y1] = this.pos[k.tgt];
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const bend = len * 0.16;
    const mx = (x0 + x1) / 2 + nx * bend, my = (y0 + y1) / 2 + ny * bend;
    const a = (this.r + 4) / len;
    const sx = x0 + (mx - x0) * a * 2, sy = y0 + (my - y0) * a * 2;
    // end point on the target's edge, along the curve's last tangent
    const tx = x1 - mx, ty = y1 - my, tl = Math.hypot(tx, ty);
    const ex = x1 - (tx / tl) * (this.r + 6), ey = y1 - (ty / tl) * (this.r + 6);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 5; g.setLineDash([9, 6]);
    g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
    g.strokeStyle = col; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
    g.setLineDash([]);
    const ang = Math.atan2(ty, tx);
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(ex + Math.cos(ang) * 4, ey + Math.sin(ang) * 4);
    g.lineTo(ex + Math.cos(ang + 2.5) * 11, ey + Math.sin(ang + 2.5) * 11);
    g.lineTo(ex + Math.cos(ang - 2.5) * 11, ey + Math.sin(ang - 2.5) * 11);
    g.closePath(); g.fill();
    // the label (drawn after the systems): at the curve's apex, or off the lane when the lane is too short for it
    const text = `${k.S} · ${out === 'fall' || out === 'lost' ? 'will fall' : 'will hold'}`;
    g.font = 'bold 11px system-ui, sans-serif';
    const tw = g.measureText(text).width + 12;
    const [lx, ly] = strikeLabelAt([x0, y0], [x1, y1], tw, this.r);
    // the way it may slide (spreadTags): away from the lane, on the side strikeLabelAt chose
    const ox = lx - (x0 + x1) / 2, oy = ly - (y0 + y1) / 2;
    const away = Math.hypot(ox, oy) > 0.5 ? [ox, oy] : [nx, ny];
    return { x: lx, y: ly, w: tw, text, col, nx: away[0], ny: away[1] };
  }

  /** draws a system; returns the boxes of what it drew (disc with badges, labels) for spreadTags */
  drawSystem(g, s, v, id, r, fs, h0) {
    const [x, y] = this.pos[id];
    const o = s.sys[id].owner;
    const col = OWNER_COLOR[o];
    const sel = this.mode === 'sys' && this.sel === id;
    // disc
    const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
    gr.addColorStop(0, '#26364a');
    gr.addColorStop(1, '#0a1119');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgba(col, 0.14);
    g.fill();
    g.strokeStyle = col;
    g.lineWidth = o === 'P' ? 3.5 : 3;
    g.beginPath(); g.arc(x, y, r - 1.5, 0, Math.PI * 2); g.stroke();
    if (sel) { g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r + 2.5, 0, Math.PI * 2); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1;
    g.beginPath(); g.arc(x, y, r - 5, 0, Math.PI * 2); g.stroke();
    if (Object.values(CAPITALS).includes(id)) { // capitals: a second ring
      g.strokeStyle = rgba(col, 0.55); g.lineWidth = 1.2;
      g.beginPath(); g.arc(x, y, r + 4, 0, Math.PI * 2); g.stroke();
    }
    // site icon
    const isz = Math.round(r * 0.95);
    const icon = siteIcon(SYSTEMS[id].site, Math.round(isz * this.size.dpr), o === 'I' ? '#d8d8d8' : '#eef3f8');
    g.drawImage(icon, x - isz / 2, y - isz / 2, isz, isz);
    // badges
    const bx = x + r * 0.78, by = y - r * 0.78;
    if (v.cut) drawChain(g, x - r * 0.8, y - r * 0.8, o === 'P' ? '#ff8a80' : '#d0d6dc');
    const wren = id === 'wren' && R.taught(this.state, 'reserves') ? wrenTurnsLeft(s) : null;
    if (wren !== null) drawClock(g, bx, by, wren);
    else if (DOORS.includes(id)) drawDoor(g, bx, by);
    if (id === CAPITALS.T || id === CAPITALS.L) drawStar(g, x, y - r - 6, '#ffd76a');
    // left: Deepbriar sits at the right edge; its box goes to spreadTags with the disc's (C8 review note)
    const pill = id === CAPITALS.T && s.gather !== null && s.gather !== undefined ? drawPill(g, x - r - 6, y, `${s.gather}/${R.RULES.gatherMax}`, '#e0a030', true) : null;
    // labels: name, then the first line (marks / fort pips / Garrison) and the strength
    let ly = y + r + fs + 3;
    g.font = `700 ${fs}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineJoin = 'round';
    g.strokeText(SYSTEMS[id].name, x, ly);
    g.fillStyle = sel ? '#ffffff' : o === 'P' ? '#cfe4fa' : '#e8eef4';
    g.fillText(SYSTEMS[id].name, x, ly);
    const capital = id === CAPITALS.T || id === CAPITALS.L;
    const disc = { x0: x - r - 4, y0: y - r - (capital ? 12 : 5), x1: x + r + 4, y1: y + r + 2 };
    const lab = { half: g.measureText(SYSTEMS[id].name).width / 2 + 2, y1: ly + 4 };
    const boxes = () => [disc, { x0: x - lab.half, y0: y + r + 2, x1: x + lab.half, y1: lab.y1 }, ...(pill ? [pill] : [])];
    const changed = this.anim && this.state.sys[id].owner !== o;
    if (changed) { g.textAlign = 'left'; return boxes(); }
    ly += 5;
    const c = this.cards[id];
    if (o === 'P') {
      if (h0.garrison && id !== CAPITALS.P) { drawPips(g, x, ly + 4, 3, s.sys[id].gar, OWNER_COLOR.P, 'shield'); lab.half = Math.max(lab.half, 16); lab.y1 = ly + 9; }
    } else if (c && c.m.op !== 'defend' && !this.anim) {
      const mk = c.card.verdict.marks;
      const img = threatMark(mk, Math.round(12 * this.size.dpr), MARK_COLOR[mk - 1]);
      g.drawImage(img, x - 24, ly - 1, 48, 12);
      lab.half = Math.max(lab.half, 24); lab.y1 = ly + 11;
    } else {
      const F = s.sys[id].doc === 'siege' ? 0 : s.sys[id].F | 0;
      drawPips(g, x, ly + 4, 5, F + 1, rgba(col, 0.9), 'square');
      lab.half = Math.max(lab.half, 17); lab.y1 = ly + 8;
    }
    ly += 12;
    let txt = null;
    if (v && v.strength !== undefined) txt = num(round50(v.strength));
    else if (v && v.range) txt = `${num(v.range[0])}–${num(v.range[1])}`;
    if (txt && o !== 'P') {
      g.font = `600 ${fs - 1}px system-ui, sans-serif`;
      const tw = g.measureText(txt).width;
      const x0 = x - (tw + 11) / 2;
      g.fillStyle = ORE;
      g.beginPath(); g.moveTo(x0 + 4, ly + 3); g.lineTo(x0 + 8, ly + 7); g.lineTo(x0 + 4, ly + 11); g.lineTo(x0, ly + 7); g.closePath(); g.fill();
      g.textAlign = 'left';
      g.strokeText(txt, x0 + 11, ly + 11);
      g.fillStyle = '#ffd9a0';
      g.fillText(txt, x0 + 11, ly + 11);
      lab.half = Math.max(lab.half, (tw + 11) / 2 + 1); lab.y1 = ly + 14;
    }
    g.textAlign = 'left';
    return boxes();
  }
}

// ---------------------------------------------------------------- badges

/** a strike label: rounded box, text in the arrow's colour */
function drawTag(g, { x, y, w, text, col }) {
  g.font = 'bold 11px system-ui, sans-serif';
  g.fillStyle = 'rgba(8,12,18,0.92)';
  g.strokeStyle = col; g.lineWidth = 1;
  roundRect(g, x - w / 2, y - 9, w, 18, 4); g.fill(); g.stroke();
  g.fillStyle = col;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, x, y + 0.5);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function badgeBase(g, x, y, col) {
  g.fillStyle = 'rgba(8,12,18,0.92)';
  g.strokeStyle = col; g.lineWidth = 1.5;
  g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill(); g.stroke();
}
/** a broken chain: cut off */
function drawChain(g, x, y, col) {
  badgeBase(g, x, y, col);
  g.strokeStyle = col; g.lineWidth = 1.6;
  g.save(); g.translate(x, y); g.rotate(-0.7);
  roundRect(g, -6.5, -2.5, 5.5, 5, 2.4); g.stroke();
  roundRect(g, 1, -2.5, 5.5, 5, 2.4); g.stroke();
  g.restore();
  g.beginPath(); g.moveTo(x - 1, y - 6); g.lineTo(x + 1, y - 3); g.moveTo(x + 1, y + 6); g.lineTo(x - 1, y + 3); g.stroke();
}
/** a clock with the turns left (Wren Hold) */
function drawClock(g, x, y, n) {
  const col = n <= 1 ? '#ff5a4f' : '#e8c96a';
  badgeBase(g, x, y, col);
  g.fillStyle = col;
  g.font = 'bold 10px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(n), x, y + 0.5);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.strokeStyle = col; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(x - 3, y - 9.5); g.lineTo(x + 3, y - 9.5); g.stroke();
}
/** an open door: Rootfall, Marrow Gate, Lantern Shoal (the ways into Deepbriar) */
function drawDoor(g, x, y) {
  badgeBase(g, x, y, '#e8d8b0');
  g.beginPath(); g.moveTo(x - 4, y + 5); g.lineTo(x - 4, y - 1); g.arc(x, y - 1, 4, Math.PI, 0); g.lineTo(x + 4, y + 5); g.closePath();
  g.fillStyle = '#ffd98a'; g.fill(); // light through the doorway
  g.fillStyle = '#5a4630'; // the door leaf, swung open
  g.beginPath(); g.moveTo(x - 4, y + 5); g.lineTo(x - 4, y - 1.5); g.lineTo(x - 1, y - 3); g.lineTo(x - 1, y + 6.5); g.closePath(); g.fill();
  g.strokeStyle = '#e8d8b0'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(x - 4, y + 5); g.lineTo(x - 4, y - 1); g.arc(x, y - 1, 4, Math.PI, 0); g.lineTo(x + 4, y + 5); g.stroke();
}
function drawStar(g, x, y, col) {
  g.fillStyle = col;
  g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i / 10) * Math.PI * 2, rr = i % 2 ? 2.4 : 5.5; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fill(); g.stroke();
}
function drawPill(g, x, y, text, col, right = false) {
  g.font = 'bold 10px system-ui, sans-serif';
  const w = g.measureText(text).width + 10;
  if (right) x -= w; // x is the pill's right end
  g.fillStyle = 'rgba(8,12,18,0.92)'; g.strokeStyle = col; g.lineWidth = 1.2;
  roundRect(g, x, y - 8, w, 16, 8); g.fill(); g.stroke();
  g.fillStyle = col; g.textBaseline = 'middle'; g.fillText(text, x + 5, y + 0.5); g.textBaseline = 'alphabetic';
  return { x0: x - 1, y0: y - 9, x1: x + w + 1, y1: y + 9 };
}
function drawPips(g, x, y, of, n, col, shape) {
  const sz = shape === 'shield' ? 8 : 5, gap = shape === 'shield' ? 3 : 2;
  const w = of * sz + (of - 1) * gap;
  for (let i = 0; i < of; i++) {
    const px = x - w / 2 + i * (sz + gap);
    g.beginPath();
    if (shape === 'shield') { g.moveTo(px, y - 4); g.lineTo(px + sz, y - 4); g.lineTo(px + sz, y); g.lineTo(px + sz / 2, y + 4); g.lineTo(px, y); g.closePath(); }
    else g.rect(px, y - sz / 2, sz, sz);
    if (i < n) { g.fillStyle = col; g.fill(); }
    g.strokeStyle = i < n ? 'rgba(0,0,0,0.6)' : rgba('#8fa1b3', 0.6); g.lineWidth = 1; g.stroke();
  }
}
