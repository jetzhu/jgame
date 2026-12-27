// Chapter 2's star map, the wheel (docs/CHAPTER2.md 10.1, 10.2): sixteen systems round the Blind Crown, the Sounding
// Line ring with its lamps, root lanes only once usable, the Crown's glow by Draw level, Patience and the
// Detachment, request pins, the Recon eye and next turn's strikes. DOM around the canvas: the header chips (at most
// five), the Voices row, the situation report, one sheet (target card, system info, Orders, Workshop, Endings, a
// voice, Stand by) and the footer with Orders and Stand by.
//
// Forked from starmap.js (11.1: "fork, don't adapt"); it reuses only that file's pure exports. Rules come through
// campaign2-flow.js's views, computed once per state (createViews2), never per frame or hover. The canvas has three
// parts: a backdrop drawn once per size, a layer drawn when the state or selection changes, and a 30 fps frame that
// blits both and draws the pulses only (TOUCH.md 6, no GPU on the host).
//
//   const m = new StarMap2(root, { onBrief(op), onOrder(op), onFree(action), onMenu(), onOrders(), onCompact(who),
//                                  onHearingPreview() })
//   m.show(state, { report, enemyEvents, animate })   m.hide()   m.destroy()
// `#debug` exposes it as window.__riftStarmap (positions(), select(id), tap(id), skip(), sheet(kind)).
import { SYSTEMS, SYSTEM_IDS, LANES, ROOT_LANES, LINE, RELAY_BADGE, CAPITALS } from '../campaign/ch2/map.js';
import * as T from '../campaign/ch2/story.js';
import { buildBattle, supplied } from '../campaign/ch2/setup.js';
import { settleToggles, RULES, freeActionPhase } from '../campaign/ch2/rules.js';
import { strikeLabelAt, MARK_COLOR } from './starmap.js';
import { lineHTML } from './comms.js';
import { portraitURL, threatMark, siteIcon } from './portraits.js';
import { esc } from './hud.js';
import { input } from './input-mode.js';
import {
  createViews2, chipsView2, voicesView2, voiceSheet2, endingsView2, workshopView2, ordersView2, cardView2, infoView2,
  requestPins, flownOver, roman, screenSpeakers2, detachmentKnown, requestsView2, detachActs2, whyView2,
} from './campaign2-flow.js';

export const OWNER_COLOR2 = { P: '#5aa0e6', T: '#d9862b', L: '#3fc9b8', B: '#d4b25a', I: '#9a9a9a' };
const REGION_TINT = { rootlands: '#d9862b', glasswaste: '#3fc9b8', gilt: '#d4b25a', line: '#8fa1b3', hub: '#ffffff' };
/** The smallest distance between two system centres and the hit radius, in CSS px (TOUCH.md: 44 px targets). */
export const HIT_R = 22;
const DISC_R = { narrow: 11, wide: 14 };
/** The drawing (portraits.js SITE_DRAW) of each Chapter 2 site (ch2/map.js SITES): the wide-screen operations list's icons. */
export const SITE_ICON2 = { mooring: 'anchor', amber: 'crystal', mast: 'mast', radar: 'radar', springs: 'flux', relay: 'lamp', brood: 'sprout', shards: 'shards', nursery: 'pod', seat: 'crystal', drydock: 'crane', sink: 'valve' };
const siteURLs = new Map();
/** a site icon as a data URL, made once per site and colour */
function siteURL2(site, color) {
  const k = `${site}${color}`;
  if (!siteURLs.has(k)) siteURLs.set(k, siteIcon(SITE_ICON2[site] || 'star', 24, color).toDataURL());
  return siteURLs.get(k);
}
const LABEL_FONT = 12;
const LABEL_H = 15;

/** A rough text width for Node tests (the browser passes canvas measureText). */
export const approxWidth = (text, px = LABEL_FONT) => Math.ceil(text.length * px * 0.58);

/**
 * The wheel's geometry (pure, tested at 360, 412 and 768 px): system centres, the disc radius, the hit radius and one
 * label box per system, placed inside the canvas and clear of every disc and earlier label. On a narrow screen the
 * labels are the short forms (4.3), and outer-ring labels try the side toward the Crown first (10.2).
 *   w, h: the canvas size in CSS px; narrow: phone layout; measure(text): text width in px
 */
export function wheelLayout(w, h, { narrow = null, measure = approxWidth, pad = null, strikes = [] } = {}) {
  const P = pad || { l: 8, r: 8, t: 8, b: 8 };
  const side = Math.max(120, Math.min(w - P.l - P.r, h - P.t - P.b));
  // short labels (4.3) on a phone and whenever the wheel is small (the iPad's portrait column, a phone on its side)
  if (narrow === null) narrow = side < 560;
  const ox = P.l + (w - P.l - P.r - side) / 2, oy = P.t + (h - P.t - P.b - side) / 2;
  // the systems' 0-100 coordinates, inset so a disc and a short label fit at the edges
  const inset = narrow ? 0.05 : 0.06;
  const at = (v) => inset + (v / 100) * (1 - 2 * inset);
  const pos = {};
  for (const id of SYSTEM_IDS) pos[id] = [Math.round(ox + at(SYSTEMS[id].x) * side), Math.round(oy + at(SYSTEMS[id].y) * side)];
  const r = narrow ? DISC_R.narrow : DISC_R.wide;
  // obstacles for the labels: every disc, and the relays' lamps above their discs (a label over a lamp hid it)
  const discs = SYSTEM_IDS.map((id) => ({ id, x: pos[id][0] - r - 2, y: pos[id][1] - r - 2, w: 2 * r + 4, h: 2 * r + 4 }));
  const lamps = LINE.map((id) => ({ id, ...lampBox(pos[id], r) }));
  // next turn's strikes (C4 review): a label never sits on a strike's arrow or its "S" box
  const arrows = strikes.filter(([a, b]) => pos[a] && pos[b]).map(([a, b]) => strikeGeom(pos, r, a, b));
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const onArrow = (b) => arrows.some((k) => hit(k.box, b) || segHitsBox(k.seg, b, 1));
  const inside = (b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h;
  const [cx, cy] = pos.crown;
  const labels = {};
  const placed = [];
  for (const id of SYSTEM_IDS) {
    const text = narrow ? SYSTEMS[id].short : SYSTEMS[id].name;
    const tw = measure(text) + 4;
    const [x, y] = pos[id];
    const below = { x: x - tw / 2, y: y + r + 3 }, above = { x: x - tw / 2, y: y - r - 3 - LABEL_H };
    const right = { x: x + r + 4, y: y - LABEL_H / 2 }, left = { x: x - r - 4 - tw, y: y - LABEL_H / 2 };
    // toward the Crown first for the outer ring on a phone (10.2), below first otherwise
    const inward = x < cx ? [right, left] : [left, right];
    const vert = y < cy ? [below, above] : [above, below];
    const outer = Math.hypot(x - cx, y - cy) > side * 0.3;
    // the corners last (a strike's arrow can block all four sides of a crowded disc)
    const corners = [{ x: x + r - 2, y: y + r }, { x: x - r + 2 - tw, y: y + r }, { x: x + r - 2, y: y - r - LABEL_H }, { x: x - r + 2 - tw, y: y - r - LABEL_H }];
    const order = [...(narrow && outer ? [...inward, ...vert] : [below, above, ...inward]), ...corners];
    let pick = null;
    for (const c of order) {
      const b = { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(tw), h: LABEL_H };
      if (!inside(b) || placed.some((o) => hit(o, b)) || discs.some((d) => d.id !== id && hit(d, b)) || lamps.some((m) => hit(m, b)) || (arrows.length && onArrow(b))) continue;
      pick = b;
      break;
    }
    // with a strike on screen and no clear spot: the clear-but-for-the-arrow spot first (as before strikes counted),
    // then the one crossing least
    if (!pick && arrows.length) {
      for (const c of order) {
        const b = { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(tw), h: LABEL_H };
        if (!inside(b) || placed.some((o) => hit(o, b)) || discs.some((d) => d.id !== id && hit(d, b)) || lamps.some((m) => hit(m, b))) continue;
        pick = b;
        break;
      }
    }
    if (!pick) {
      const c = order[0];
      pick = { x: Math.round(Math.min(Math.max(0, c.x), w - tw)), y: Math.round(Math.min(Math.max(0, c.y), h - LABEL_H)), w: Math.round(tw), h: LABEL_H };
    }
    placed.push(pick);
    labels[id] = { ...pick, text };
  }
  return { pos, r, hitR: HIT_R, labels, side, center: [cx, cy] };
}

/**
 * A strike arrow's geometry on the wheel: the shaft from the source's rim to just short of the target's (seg: [x0, y0,
 * x1, y1]), and the "S" box beside it (24 x 16 around (lx, ly), placed by starmap.js strikeLabelAt).
 */
export function strikeGeom(pos, r, src, tgt) {
  const [x0, y0] = pos[src], [x1, y1] = pos[tgt];
  const a = Math.atan2(y1 - y0, x1 - x0), c = Math.cos(a), s = Math.sin(a);
  const [lx, ly] = strikeLabelAt([x0, y0], [x1, y1], 24, r);
  return { seg: [x0 + c * (r + 4), y0 + s * (r + 4), x1 - c * (r + 6), y1 - s * (r + 6)], a, lx, ly, box: { x: lx - 12, y: ly - 8, w: 24, h: 16 } };
}

/** Whether the segment [x0, y0, x1, y1] crosses the box grown by m px (Liang-Barsky clipping). */
export function segHitsBox([x0, y0, x1, y1], b, m = 0) {
  const dx = x1 - x0, dy = y1 - y0;
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, x0 - (b.x - m)], [dx, b.x + b.w + m - x0], [-dy, y0 - (b.y - m)], [dy, b.y + b.h + m - y0]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t0 <= t1;
}

/** A relay lamp's box above its disc (drawn at (x, y - r - 6), radius 4). */
export const lampBox = ([x, y], r) => ({ x: x - 5, y: y - r - 11, w: 10, h: 10 });

/**
 * Where a token (Patience, the Detachment; TOKEN_W x TOKEN_H) sits beside a system's disc: the first of right, left,
 * below-right and above-left (from `prefer`) that is clear of every label, disc and lamp and of `taken` boxes, inside
 * the canvas; else the preferred spot. Returns its box.
 */
export const TOKEN_W = 12, TOKEN_H = 10;
export function tokenBox(L, id, { prefer = 'right', taken = [], w = Infinity, h = Infinity } = {}) {
  const [x, y] = L.pos[id], r = L.r;
  const spots = {
    right: { x: x + r + 3, y: y - TOKEN_H / 2 }, left: { x: x - r - 3 - TOKEN_W, y: y - TOKEN_H / 2 },
    belowRight: { x: x + r - 2, y: y + r }, aboveLeft: { x: x - r - TOKEN_W + 2, y: y - r - TOKEN_H },
    belowLeft: { x: x - r - TOKEN_W + 2, y: y + r }, aboveRight: { x: x + r - 2, y: y - r - TOKEN_H },
  };
  const order = prefer === 'left' ? ['left', 'right', 'belowLeft', 'aboveRight', 'belowRight', 'aboveLeft'] : ['right', 'left', 'belowRight', 'aboveLeft', 'belowLeft', 'aboveRight'];
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const blocks = [...Object.values(L.labels), ...taken, ...SYSTEM_IDS.map((s) => ({ x: L.pos[s][0] - r, y: L.pos[s][1] - r, w: 2 * r, h: 2 * r })),
    ...LINE.map((s) => lampBox(L.pos[s], r))];
  for (const k of order) {
    const b = { x: Math.round(spots[k].x), y: Math.round(spots[k].y), w: TOKEN_W, h: TOKEN_H };
    if (b.x < 0 || b.y < 0 || b.x + b.w > w || b.y + b.h > h || blocks.some((o) => hit(o, b))) continue;
    return b;
  }
  const s0 = spots[order[0]];
  return { x: Math.round(s0.x), y: Math.round(s0.y), w: TOKEN_W, h: TOKEN_H };
}

/**
 * A token's name tag (tw px wide, 13 high) beside its token: right, left, below or above it, clear of every label, disc,
 * lamp and `taken` box, inside the canvas; null when there is no room (the system card lists the token then).
 */
export function tokenLabelBox(L, tb, tw, { taken = [], w = Infinity, h = Infinity } = {}) {
  const th = 13, r = L.r;
  const spots = [
    { x: tb.x + tb.w + 2, y: tb.y + tb.h / 2 - th / 2 }, { x: tb.x - 2 - tw, y: tb.y + tb.h / 2 - th / 2 },
    { x: tb.x + tb.w / 2 - tw / 2, y: tb.y + tb.h + 1 }, { x: tb.x + tb.w / 2 - tw / 2, y: tb.y - th - 1 },
    // corners, toward the token's open side (a token at the canvas edge)
    { x: tb.x + tb.w - tw, y: tb.y - th - 1 }, { x: tb.x, y: tb.y - th - 1 }, { x: tb.x + tb.w - tw, y: tb.y + tb.h + 1 }, { x: tb.x, y: tb.y + tb.h + 1 },
  ].map((p) => ({ x: Math.min(Math.max(0, p.x), w - tw), y: p.y })); // slid inside the canvas, never cut off
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const blocks = [...Object.values(L.labels), ...taken, ...SYSTEM_IDS.map((s) => ({ x: L.pos[s][0] - r - 2, y: L.pos[s][1] - r - 2, w: 2 * r + 4, h: 2 * r + 4 })),
    ...LINE.map((s) => lampBox(L.pos[s], r))];
  for (const sp of spots) {
    const b = { x: Math.round(sp.x), y: Math.round(sp.y), w: Math.round(tw), h: th };
    if (b.x < 0 || b.y < 0 || b.x + b.w > w || b.y + b.h > h || blocks.some((o) => hit(o, b))) continue;
    return b;
  }
  return null;
}

/** The layout moved up by dy px (positions, labels, the centre); the same object when dy is 0. */
export function shiftLayout(L, dy) {
  if (!dy) return L;
  const pos = {}, labels = {};
  for (const id of Object.keys(L.pos)) pos[id] = [L.pos[id][0], L.pos[id][1] - dy];
  for (const id of Object.keys(L.labels)) labels[id] = { ...L.labels[id], y: L.labels[id].y - dy };
  return { ...L, pos, labels, center: [L.center[0], L.center[1] - dy], shift: dy };
}

/**
 * How far the wheel must slide up so system `id` (its disc, label and threat marks) ends 8 px above a sheet whose top
 * is at `top` px: 0 when it already does.
 */
export function sheetShift(L, id, top) {
  const [, y] = L.pos[id], lb = L.labels[id];
  const bottom = Math.max(y + L.r + 14, lb.y + lb.h + (lb.y > y ? 12 : 0));
  return Math.max(0, Math.ceil(bottom + 8 - top));
}

/** The system under (x, y), within the hit radius, nearest first; null if none. */
export function hitTest(layout, x, y) {
  let best = null, bd = Infinity;
  for (const id of SYSTEM_IDS) {
    const [px, py] = layout.pos[id];
    const d = Math.hypot(px - x, py - y);
    if (d <= layout.hitR && d < bd) { best = id; bd = d; }
  }
  return best;
}

/** The neighbour of `from` best in the direction (dx, dy), by screen angle (arrow keys). */
export function stepToward(layout, from, dx, dy) {
  const [fx, fy] = layout.pos[from];
  let best = null, bs = -Infinity;
  for (const id of SYSTEM_IDS) {
    if (id === from) continue;
    const [x, y] = layout.pos[id];
    const vx = x - fx, vy = y - fy, d = Math.hypot(vx, vy);
    const cos = (vx * dx + vy * dy) / d;
    if (cos < 0.5) continue;
    const score = cos * 2 - d / 200;
    if (score > bs) { bs = score; best = id; }
  }
  return best || from;
}

/** The enemy phase as caption steps (CHAPTER2.md 10.1: as Chapter 1, plus the lamp flicker on a Draw level). */
export function enemySteps2(events = []) {
  const steps = [];
  events.forEach((e, j) => {
    if (e.k === 'drawLevel') { steps.push({ j, text: T.fill(T.MAP_UI2.drawFlicker, { level: e.level }), sys: 'crown', flicker: true, burst: BURST.draw }); return; }
    if (e.k === 'strike') {
      const W = T.MAP_UI2.strikeSteps;
      const text = T.fill(W[e.outcome] || W.cancelled, { src: SYSTEMS[e.src] ? SYSTEMS[e.src].name : e.src, tgt: SYSTEMS[e.tgt] ? SYSTEMS[e.tgt].name : e.tgt, gar: e.gar | 0 });
      const live = e.outcome !== 'cancelled' && SYSTEMS[e.src];
      steps.push({ j, text, sys: e.tgt, flicker: false, burst: e.outcome === 'fallen' ? BURST.lost : e.outcome === 'cancelled' ? BURST.quiet : BURST.held, from: live ? e.src : null, streak: live ? OWNER_COLOR2[e.power] || OWNER_COLOR2.T : null });
      return;
    }
    if (T.NO_RESULT2.includes(e.k)) return;
    const text = T.resultLine2(e);
    if (!text) return;
    steps.push({ j, text, sys: e.tgt || e.sys || null, flicker: false, burst: burstOf(e), ...(OWN_STEP.has(e.k) ? { own: true } : {}) });
  });
  return steps;
}
/** The burst ring of an enemy-phase step (10.1, C8; Chapter 1's drawEffects): red for a loss, green for a hold, grey
 *  otherwise, gold for a Draw level. Plain strokes each frame: no gradient, filter or shadow. */
const BURST = { lost: [255, 90, 79], held: [111, 220, 122], quiet: [200, 208, 216], draw: [255, 230, 140] };
/** a result step's burst (C8 review): a lost battle, a purge, a power turning hostile or a lost system red; a held or
 *  taken system green; everything else grey (the strikes and the Draw level have their own above) */
function burstOf(e) {
  if (e.k === 'result') return e.won ? BURST.held : BURST.lost;
  if (e.k === 'purged' || e.k === 'hostile' || e.k === 'lost') return BURST.lost;
  if (e.k === 'held' || e.k === 'gain' || e.k === 'take' || e.k === 'skipped') return BURST.held;
  return BURST.quiet;
}
/** the steps that are your side's news, not an enemy move (C8 review): their caption reads "Meanwhile", not "The enemy
 *  moves" ("No room for another Reserve." is your own status) */
const OWN_STEP = new Set(['reserve', 'dispatch', 'relief', 'patience', 'patienceHull', 'patienceRepair', 'refit', 'refitPick', 'request', 'requestDone',
  'detachMove', 'detachBack', 'take', 'raid', 'rest', 'favour', 'cores', 'proof', 'trust', 'buy', 'recon', 'fortify', 'post']);
const rgbaOf = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

/**
 * The state as the wheel draws it during the enemy phase (10.1, as Chapter 1's displayState): every event after index
 * `upto` of the phase's events is undone, so the map changes step by step (a fallen system turns back to yours until
 * its strike plays, a held one keeps its Garrison, the Crown's glow rises with the Draw level, and next turn's
 * announced strikes stay hidden until the end, the Detachment stands where it stood). The battle's own result is not
 * undone (the debrief showed it). A held strike restores its pre-hit Garrison (`before`), and `cut` holds the cut-off
 * rings of that state (C6: exact, BACKLOG C4 note). Returns { state, hideStrikes, cut }; with upto past the last
 * event it is the state itself (no `cut`: the map reads mapIntel).
 */
export function displayState2(state, events = [], upto = Infinity) {
  if (upto >= events.length - 1) return { state, hideStrikes: false };
  const s = JSON.parse(JSON.stringify(state));
  let hideStrikes = false;
  for (let j = events.length - 1; j > upto; j--) {
    const e = events[j];
    switch (e.k) {
      case 'strike':
        if (e.outcome === 'held' && s.sys[e.tgt]) s.sys[e.tgt] = { ...s.sys[e.tgt], gar: e.before !== undefined ? e.before : (e.gar | 0) + (e.power === 'B' ? 2 : 1) };
        else if (e.outcome === 'fallen' && s.sys[e.tgt]) s.sys[e.tgt] = { ...s.sys[e.tgt], owner: 'P' };
        break;
      case 'plumbFallen': s.sys.plumb = { ...s.sys.plumb, owner: 'I' }; break;
      case 'drawLevel': s.draw = { ...s.draw, level: Math.max(0, e.level - 1) }; break;
      case 'announce': hideStrikes = true; break;
      case 'detachBack': s.detachment = { ...s.detachment, at: e.from }; break;
      default: break;
    }
  }
  // the cut-off rings as of this step (a fallen system's cut undone with it): your systems out of supply
  const sup = supplied(s);
  const cut = new Set(SYSTEM_IDS.filter((id) => s.sys[id].owner !== 'I' && !sup.has(id)));
  return { state: s, hideStrikes, cut };
}

const TEMPLATE = `
<header class="sm-head"><div class="sm-chips" role="toolbar"></div>
  <div class="sm-hbtns"><button class="sm-hb sm2-ends" data-act="endings" title="Endings"><span>◉</span><span class="lbl"></span></button>
  <button class="sm-hb" data-act="menu" title="Menu"><span>☰</span></button></div></header>
<div class="sm2-voices" role="toolbar"></div>
<div class="sm-body"><div class="sm-mapwrap"><canvas class="sm-canvas" tabindex="0" aria-label="Star map"></canvas>
  <section class="sm-report" hidden></section><button class="sm-reportTab" data-act="report" hidden></button>
  <div class="sm-caption" data-act="skip" hidden></div><div class="sm2-note" data-act="note" role="status" hidden></div></div>
  <aside class="sm-card" aria-live="polite"></aside></div>
<footer class="sm-foot"><div class="sm-advice"></div><button class="tb sm2-ordersBtn" data-act="orders"></button>
  <button class="big sm-standby" data-act="standby"></button></footer>`;

export class StarMap2 {
  constructor(root, handlers = {}) {
    this.root = root;
    this.h = handlers;
    root.classList.add('starmap', 'sm2');
    root.innerHTML = TEMPLATE;
    const q = (s) => root.querySelector(s);
    this.el = {
      chips: q('.sm-chips'), voices: q('.sm2-voices'), body: q('.sm-body'), wrap: q('.sm-mapwrap'), canvas: q('.sm-canvas'),
      report: q('.sm-report'), reportTab: q('.sm-reportTab'), caption: q('.sm-caption'), card: q('.sm-card'),
      advice: q('.sm-advice'), standby: q('.sm-standby'), orders: q('.sm2-ordersBtn'), ends: q('.sm2-ends'), note: q('.sm2-note'),
    };
    this.g = this.el.canvas.getContext('2d');
    this.views = createViews2();
    this.state = null;
    this.sheet = null; // null | { k: 'sys' | 'orders' | 'workshop' | 'endings' | 'voice' | 'standby', id }
    this.sel = null;
    this.op = null; // the selected battle with its toggles
    this.open = null; // the Workshop item or Orders row opened
    this.ask = null; // a confirmation inside the sheet: { act, text }
    this.report = null;
    this.reportOpen = false;
    this.anim = null;
    this.L = null;
    this.size = { w: 0, h: 0, dpr: 1 };
    this.bg = null;
    this.layer = null;
    this.dirty = true;
    this.running = false;
    this.flicker = 0;
    this.onClick = (e) => this.click(e);
    this.onKey = (e) => this.key(e);
    this.onResize = () => { this.layout(); this.start(); };
    root.addEventListener('click', this.onClick);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('resize', this.onResize);
    if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(this.onResize); this.ro.observe(this.el.wrap); }
    if (typeof location !== 'undefined' && location.hash.includes('debug')) window.__riftStarmap = this;
  }

  // ---------------------------------------------------------------- public API

  show(state, { report = null, enemyEvents = null, animate = false } = {}) {
    const turnChanged = !this.state || this.state.turn !== state.turn;
    this.state = state;
    this.v = this.views.of(state);
    this.root.hidden = false;
    if (report) { this.report = report; this.reportOpen = state.phase === 'report'; }
    else if (turnChanged) { this.report = null; this.reportOpen = false; }
    if (turnChanged) { this.sheet = null; this.sel = null; this.op = null; }
    // the selection survives a free action only while its battle is still legal
    if (this.op && !this.v.cards[this.op.sys]) { this.op = null; if (this.sheet && this.sheet.k === 'sys') this.sheet = null; }
    this.ask = null;
    const steps = animate && enemyEvents ? enemySteps2(enemyEvents) : [];
    this.anim = steps.length ? { steps, events: enemyEvents, i: 0, t: 0, upto: null, disp: displayState2(state, enemyEvents, steps[0].j - 1) } : null;
    this.dirty = true;
    this.renderAll();
    this.start();
  }

  hide() { this.root.hidden = true; this.running = false; this.hideNote(); }

  destroy() {
    this.running = false;
    clearTimeout(this.noteT);
    this.root.removeEventListener('click', this.onClick);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    if (this.ro) this.ro.disconnect();
    this.root.innerHTML = '';
    this.root.classList.remove('starmap', 'sm2', 'sm-narrow', 'sm-sheet', 'sm-side', 'sm-tall');
    if (typeof window !== 'undefined' && window.__riftStarmap === this) delete window.__riftStarmap;
  }

  // debug helpers (window.__riftStarmap; scripts/e2e.mjs and scripts/shots.mjs)
  positions() {
    const r = this.el.canvas.getBoundingClientRect();
    return Object.fromEntries(Object.entries(this.L ? this.L.pos : {}).map(([id, [x, y]]) => [id, [Math.round(r.left + x), Math.round(r.top + y)]]));
  }
  select(id) { this.pick(id); }
  tap(id) { this.pick(id); }
  skip() { if (this.anim) this.endAnim(); }
  openSheet(k, id = null) { this.sheet = { k, id }; this.open = null; this.renderSheet(); this.layout(); }
  frame(now = performance.now()) { this.draw(now); }
  renderLayer() { this.dirty = true; this.drawLayer(); }

  // ---------------------------------------------------------------- input

  click(e) {
    const t = e.target.closest('[data-act]');
    if (e.target === this.el.canvas) {
      if (this.anim) { this.endAnim(); return; }
      const r = this.el.canvas.getBoundingClientRect();
      const cx = e.clientX - r.left, cy = e.clientY - r.top;
      // a system first; then a token or its name tag opens the card of the system it stands at
      const tok = (this.tokenHits || []).find((b) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h);
      const id = this.L ? hitTest(this.L, cx, cy) || (tok && tok.sys) : null;
      if (id) this.pick(id);
      else if (this.sheet) this.closeSheet();
      return;
    }
    if (!t || !this.root.contains(t) || t.disabled) return;
    const a = t.dataset.act;
    const S = this.state;
    switch (a) {
      case 'menu': return this.h.onMenu && this.h.onMenu();
      case 'endings': return this.openSheet('endings');
      case 'report': this.reportOpen = true; return this.renderReport();
      case 'closeReport': return this.toOrders();
      case 'skip': return this.endAnim();
      case 'orders': this.toOrders(); return this.openSheet('orders');
      case 'workshop': return this.openSheet('workshop');
      case 'standby': return this.openSheet('standby');
      case 'standbyGo': return this.h.onOrder && this.h.onOrder({ op: 'standby' });
      case 'close': return this.closeSheet();
      case 'voice': return this.openSheet('voice', t.dataset.who);
      // the Draw chip opens the Endings sheet; the Cores chip the Workshop once it is open (C8 review: its note said cores
      // buy Workshop kit, but the Workshop lived only under Orders)
      case 'chip': return t.dataset.k === 'draw' ? this.openSheet('endings')
        : t.dataset.k === 'cores' && this.state.turn >= RULES.workshopFrom && freeActionPhase(this.state) && !this.anim ? (this.toOrders(), this.openSheet('workshop')) : this.chipNote(t.dataset.k, t.querySelector('.k') ? t.querySelector('.k').textContent : '');
      case 'note': return this.hideNote();
      case 'item': this.open = this.open === t.dataset.id ? null : t.dataset.id; this.ask = null; return this.renderSheet();
      case 'row': this.open = this.open === t.dataset.id ? null : t.dataset.id; this.ask = null; return this.renderSheet();
      case 'buy': this.ask = { act: { a: 'buy', item: t.dataset.id }, text: t.dataset.confirm }; return this.renderSheet();
      case 'free': {
        const act = JSON.parse(t.dataset.free);
        if (t.dataset.confirm && !(this.ask && JSON.stringify(this.ask.act) === t.dataset.free)) {
          this.ask = { act, text: t.dataset.confirm };
          return this.renderSheet();
        }
        this.ask = null;
        return this.h.onFree && this.h.onFree(act);
      }
      case 'yes': { const act = this.ask && this.ask.act; this.ask = null; if (act) this.h.onFree && this.h.onFree(act); return; }
      case 'no': this.ask = null; return this.renderSheet();
      case 'tog': return this.toggle(t.dataset.k);
      case 'brief': return this.brief(t.dataset.force === '1');
      case 'fortify': return this.h.onOrder && this.h.onOrder({ op: 'fortify', sys: t.dataset.sys });
      case 'hearing': return this.h.onHearingPreview && this.h.onHearingPreview();
      case 'pin': return this.pick(t.dataset.sys);
      case 'goto': this.toOrders(); return this.pick(t.dataset.sys);
      case 'why': this.why = !this.why; return this.renderSheet();
      default:
    }
    void S;
  }

  key(e) {
    if (this.root.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (dir && this.L) { e.preventDefault(); this.pick(stepToward(this.L, this.sel || CAPITALS.P, dir[0], dir[1])); return; }
    if (e.key === 'Escape') {
      if (this.anim) this.endAnim(); else if (this.ask) { this.ask = null; this.renderSheet(); } else if (this.sheet) this.closeSheet(); else if (this.h.onMenu) this.h.onMenu();
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter' && this.sheet && this.sheet.k === 'sys' && this.op && e.target === this.el.canvas) { e.preventDefault(); this.brief(false); }
  }

  pick(id) {
    if (!SYSTEMS[id]) return;
    if (this.sel !== id) this.why = false;
    this.sel = id;
    this.ask = null;
    const c = this.v.cards[id];
    if (c && this.state.phase !== 'report') {
      if (!this.op || this.op.sys !== id) this.op = { op: c.m.op, sys: id };
    } else this.op = null;
    if (id === 'crown' && !c) { this.sheet = { k: 'endings' }; } else this.sheet = { k: 'sys', id };
    this.dirty = true;
    this.renderSheet();
    this.layout();
  }

  closeSheet() { this.sheet = null; this.ask = null; this.open = null; this.sel = null; this.op = null; this.dirty = true; this.renderSheet(); this.layout(); }

  toOrders() {
    if (this.reportOpen) { this.reportOpen = false; this.renderReport(); }
    if (this.state.phase === 'report' && this.h.onOrders) this.h.onOrders();
  }

  toggle(k) {
    if (!this.op) return;
    const o = { ...this.op };
    if (k === 'burl' || k === 'orune') o.host = o.host === k ? null : k;
    else o[k] = !o[k];
    // a host that takes the last allied start turns Join off (5.8; its toggle then reads "no start left")
    this.op = settleToggles(this.state, o);
    this.renderSheet();
  }

  brief(force) {
    if (!this.op) return;
    const cv = this.cardOf(this.op);
    if (cv.hostile && !force) { this.ask = { brief: true, text: T.CARD_UI2.hostileAsk }; this.renderSheet(); return; }
    this.h.onBrief && this.h.onBrief({ ...this.op });
  }

  cardOf(op) {
    const card = buildBattle(this.state, op).card;
    return cardView2(this.state, op, card);
  }

  /**
   * A header chip's note (C4 review: on a phone the chips are icons and the footer cut the note at two lines): a note
   * over the map that wraps, starting with the chip's name and number ("Favour 2"); a tap or 6 s closes it.
   */
  chipNote(k, label = '') {
    const n = T.HEADER2.notes && T.HEADER2.notes[k];
    if (!n) return;
    const el = this.el.note;
    el.innerHTML = `${label ? `<b>${esc(label)}</b>` : ''}<span>${esc(n)}</span>`;
    el.hidden = false;
    clearTimeout(this.noteT);
    this.noteT = setTimeout(() => this.hideNote(), 6000);
  }
  hideNote() { clearTimeout(this.noteT); if (this.el.note) this.el.note.hidden = true; }
  flash(text) {
    this.el.advice.textContent = text;
  }

  // ---------------------------------------------------------------- DOM

  renderAll() {
    this.renderChips();
    this.renderVoices();
    this.renderReport();
    this.renderSheet();
    this.renderFoot();
    this.layout();
  }

  renderChips() {
    const chips = chipsView2(this.state);
    this.root.classList.toggle('has-draw', chips.some((c) => c.k === 'draw'));
    this.el.chips.innerHTML = chips.map((c) => {
      const pips = c.pips ? `<span class="pips">${Array.from({ length: c.pips[1] }, (_, i) => `<i class="${c.k === 'favour' ? 'fp' : 'rp'}${i < c.pips[0] ? ' on' : ''}"></i>`).join('')}</span>` : '';
      return `<button class="sm-chip sm2-chip k-${c.k}" data-act="chip" data-k="${c.k}" title="${esc(c.text)}"><span class="ic">${esc(c.icon)}</span><span class="k">${esc(c.text)}</span><b class="n">${esc(c.short)}</b>${pips}</button>`;
    }).join('');
    this.el.ends.querySelector('.lbl').textContent = T.MAP_UI2.endings;
  }

  renderVoices() {
    this.el.voices.innerHTML = voicesView2(this.state).map((v) => {
      const pips = v.trust === null ? '' : `<span class="tp">${Array.from({ length: v.need }, (_, i) => `<i class="${i < v.trust ? 'on' : ''}"></i>`).join('')}</span>`;
      return `<button class="sm2-voice${v.spoke ? '' : ' silent'}${v.hostile ? ' hostile' : ''}" data-act="voice" data-who="${v.who}" style="--ring:${v.ring}" title="${esc(v.stance)}">`
        + `<img src="${portraitURL(v.who, 64)}" alt="" width="32" height="32"><span class="vn">${esc(T.SPEAKERS2[v.who].name)}</span>${pips}</button>`;
    }).join('');
  }

  renderReport() {
    const R0 = this.report, el = this.el.report;
    const showTab = !!R0 && !this.reportOpen && !this.anim;
    this.el.reportTab.hidden = !showTab;
    this.el.reportTab.textContent = T.MAP_UI2.reportTab;
    if (!R0 || !this.reportOpen || this.anim) { el.hidden = true; return; }
    el.hidden = false;
    const status = [...R0.status, ...(R0.more || [])].map((l) => `<div class="sm-sline"${l.sys ? ` data-act="pin" data-sys="${l.sys}"` : ''}>${esc(l.text)}</div>`).join('');
    // a request that opened this turn is a card (5.9): its voice's line, then ask, deadline, reward, penalty and Go to
    const open = requestsView2(this.state);
    const reqs = (R0.requests || []).map((q) => {
      const v = open.find((x) => x.id === q.id);
      return `<div class="sm2-req">${q.lines.map((l) => lineHTML(l, 32, this.speakers())).join('')}${v ? this.requestHTML(v, 'goto') : `<b>${esc(q.title)}</b>`}</div>`;
    }).join('');
    el.innerHTML = `<div class="sm-rhead"><b>${esc(T.MAP_UI2.report)}</b><span>${esc(T.fill(T.MAP_UI2.turnAct, { turn: R0.turn, act: roman(R0.act) }))}</span></div>`
      + `<div class="lines">${R0.lines.map((l) => lineHTML(l, 36, this.speakers())).join('') || `<p class="dim">${esc(T.MAP_UI2.quiet)}</p>`}</div>`
      + reqs + (status ? `<div class="sm-status">${status}</div>` : '')
      + `<div class="sm-rfoot"><button class="big primary sm-orders" data-act="closeReport">${esc(T.MAP_UI2.orders)}</button></div>`;
  }

  speakers() { return screenSpeakers2(this.state.legacy); }

  renderFoot() {
    const S = this.state;
    this.el.orders.textContent = T.MAP_UI2.orders;
    this.el.standby.textContent = T.MAP_UI2.standBy;
    const legal = this.v.legal;
    this.el.standby.disabled = !legal.some((o) => o.op === 'standby') || S.phase === 'report';
    const ops = Object.keys(this.v.cards).length;
    this.el.advice.textContent = S.phase === 'report' ? T.MAP_UI2.reportHint : ops ? T.fill(T.MAP_UI2.pickHint, { n: ops }) : T.MAP_UI2.noOps;
  }

  renderSheet() {
    const el = this.el.card;
    const sh = this.sheet;
    el.classList.toggle('open', !!sh);
    if (!sh) { el.innerHTML = this.overviewHTML(); this.applyShift(); return; }
    const x = `<button class="sm-x" data-act="close" aria-label="${esc(T.MAP_UI2.close)}">✕</button>`;
    let body = '';
    let foot = '';
    if (sh.k === 'sys') [body, foot] = this.sysHTML(sh.id);
    else if (sh.k === 'orders') body = this.ordersHTML();
    else if (sh.k === 'workshop') body = this.workshopHTML();
    else if (sh.k === 'endings') body = this.endingsHTML();
    else if (sh.k === 'voice') body = this.voiceHTML(sh.id);
    else if (sh.k === 'standby') {
      body = `<div class="sm-ctitle"><div><b>${esc(T.MAP_UI2.standByTitle)}</b></div>${x}</div><p>${esc(T.MAP_UI2.standByText)}</p>`
        + (this.state.patience.have && this.state.patience.hull < 100 ? `<p class="dim">${esc(T.MAP_UI2.standByPatience)}</p>` : '');
      foot = `<button class="big primary sm-commit" data-act="standbyGo">${esc(T.MAP_UI2.standByGo)}</button>`;
    }
    if (sh.k !== 'sys' && sh.k !== 'standby') body = body.replace('<!--x-->', x);
    else body = body.replace('<!--x-->', x);
    if (this.ask) foot = `<div class="sm-confirm"><p>${esc(this.ask.text)}</p><div class="row"><button class="tb" data-act="no">${esc(T.CARD_UI2.no)}</button>`
      + `<button class="big primary" ${this.ask.brief ? 'data-act="brief" data-force="1"' : 'data-act="yes"'}>${esc(this.ask.brief ? T.CARD_UI2.yes : T.MAP_UI2.confirm)}</button></div></div>`;
    // c2wide: a target card, laid out in two columns on a tablet held upright (campaign2-css.js, C8)
    el.innerHTML = `<div class="sm-cbody${sh.k === 'sys' && body.includes('sm-verdict') ? ' c2wide' : ''}">${body}</div>${foot ? `<div class="sm-cfoot">${foot}</div>` : ''}`;
    this.applyShift(); // the sheet's height may have changed (a toggle, a confirmation)
  }

  /** Desktop with nothing selected: the battles of the turn, one row each (as Chapter 1's overview). */
  overviewHTML() {
    const rows = Object.entries(this.v.cards).map(([id, { card }]) => {
      const mk = MARK_COLOR[card.verdict.marks - 1] || MARK_COLOR[1];
      const own = OWNER_COLOR2[this.state.sys[id].owner];
      return `<button class="sm-orow" data-act="pin" data-sys="${id}" style="--own:${own};--mk:${mk}"><img class="si" src="${siteURL2(SYSTEMS[id].site, own)}" alt="">`
        + `<span class="nm"><b>${esc(SYSTEMS[id].name)}</b><small>${esc(T.BRIEF_UI2.op[card.kind] ? T.fill(T.BRIEF_UI2.op[card.kind], { sys: id }) : '')}</small></span>`
        + `<span class="th"><b>${esc(card.verdict.word)}</b></span></button>`;
    }).join('');
    return `<div class="sm-cbody sm-ov"><h3>${esc(T.MAP_UI2.opsTitle)}<small>${esc(T.fill(T.MAP_UI2.turnAct, { turn: this.state.turn, act: roman(this.state.flags.act) }))}</small></h3>${rows || `<p class="dim">${esc(T.MAP_UI2.noOps)}</p>`}</div>`;
  }

  sysHTML(id) {
    const S = this.state;
    const c = this.v.cards[id];
    const own = OWNER_COLOR2[S.sys[id].owner] || '#9a9a9a';
    if (c && this.op && this.op.sys === id) {
      const card = buildBattle(this.state, this.op).card;
      const v = cardView2(this.state, this.op, card);
      const mk = MARK_COLOR[v.verdict.marks - 1] || MARK_COLOR[1];
      const tog = (t) => `<button class="sm-tog${t.on ? ' on' : ''}" data-act="tog" data-k="${t.k}"${t.blocked ? ' disabled' : ''}><i></i><span>${esc(t.label)}${t.note ? `<small>${esc(t.note)}</small>` : ''}${t.blocked ? `<small class="why">${esc(t.blocked)}</small>` : ''}</span>${t.then ? `<em>${esc(t.then)}</em>` : ''}</button>`;
      const body = `<div class="sm-ctitle" style="--own:${own}"><div><b>${esc(v.name)}</b><span>${esc(v.sub)}</span></div><!--x--></div>`
        + `<div class="sm-verdict" style="--mk:${mk}"><span class="w">${esc(v.verdict.word)}</span><img class="mk" src="${threatMark(v.verdict.marks, 16, mk).toDataURL()}" alt="">`
        + `<span class="vs">${esc(T.CARD_UI2.you)} <b>${v.verdict.you}</b> · ${esc(T.CARD_UI2.them)} <b>${v.verdict.them}</b></span></div>`
        + `<ul class="sm-lines"><li class="pro reward">${esc(v.reward)}</li>${v.pros.map((p) => `<li class="pro">${esc(p)}</li>`).join('')}${v.cons.map((p) => `<li class="con">${esc(p)}</li>`).join('')}</ul>`
        + (v.rows.length ? `<div class="sm-togs sm2-rows">${v.rows.map(tog).join('')}</div>` : '')
        + (v.research.length ? `<ul class="sm-lines sm2-res">${v.research.map((r) => `<li class="info">${esc(r)}</li>`).join('')}</ul>` : '')
        + (v.fields ? `<div class="sm2-fields">${esc(v.fields)}</div>` : '')
        + (v.toggles.length ? `<div class="sm-togs">${v.toggles.map(tog).join('')}</div>` : '')
        + `<div class="sm-lose">${esc(v.lose)}</div>`
        + `<button class="sm-why tb quiet" data-act="why" aria-expanded="${!!this.why}">${esc(T.WHY2.button)} ${this.why ? '▾' : '▸'}</button>${this.why ? this.whyHTML(card) : ''}`;
      const foot = S.phase === 'report' ? '' : `<button class="big primary sm-commit${v.hostile ? ' danger' : ''}" data-act="brief">${esc(v.commit)}</button>`;
      return [body, foot];
    }
    const iv = infoView2(S, id, this.v.intel);
    let body = `<div class="sm-ctitle" style="--own:${own}"><div><b>${esc(iv.name)}${iv.badge ? ` <small class="sm2-badge">${esc(iv.badge)}</small>` : ''}</b><span>${esc(iv.site)}</span></div><!--x--></div>`
      + `<ul class="sm-lines">${iv.lines.map((l) => `<li class="info">${esc(l)}</li>`).join('')}</ul>` + (iv.fields ? `<div class="sm2-fields">${esc(iv.fields)}</div>` : '');
    const btns = [];
    if (id === 'crown') btns.push(`<button class="tb" data-act="endings">${esc(T.MAP_UI2.endings)}</button>`);
    if (iv.recon) {
      if (iv.recon.blocked) body += `<p class="sm-reason">${esc(T.MAP_UI2.recon)}: ${esc(iv.recon.blocked)}</p>`;
      else btns.push(`<button class="tb" data-act="free" data-free='${JSON.stringify({ a: 'recon', sys: id })}'${iv.recon.risk ? ` data-confirm="${esc(iv.recon.risk)}"` : ''}>${esc(T.MAP_UI2.recon)}</button>`);
    }
    if (iv.post && S.phase !== 'report') btns.push(`<button class="tb" data-act="free" data-free='${JSON.stringify({ a: 'post', sys: id })}'>${esc(T.MAP_UI2.post)}</button>`);
    if (iv.darken) btns.push(`<button class="tb" data-act="free" data-free='${JSON.stringify({ a: 'darken', sys: id })}' data-confirm="${esc(T.ORDERS2.darken.effect)}">${esc(T.ORDERS2.darken.label)}</button>`);
    // Strand's orders on this system (5.8, C6): march, rest, take or raid, each with its result
    for (const it of detachActs2(this.v.detach, id)) btns.push(`<button class="tb sm2-dact" data-act="free" data-free='${JSON.stringify(it.act)}'${it.blocked ? ' disabled' : ''}><b>${esc(it.label)}</b>${it.note ? `<small>${esc(it.note)}</small>` : ''}${it.blocked ? `<small class="why">${esc(it.blocked)}</small>` : ''}</button>`);
    if (id === 'crown' && !btns.length) body += `<p class="dim">${esc(T.MAP_UI2.crownText)}</p>`;
    const foot = [];
    if (iv.fortify && S.phase !== 'report') foot.push(`<button class="big primary sm-commit" data-act="fortify" data-sys="${id}">${esc(T.MAP_UI2.fortify)}</button><small class="dim">${esc(T.MAP_UI2.fortifyText)}</small>`);
    return [body + (btns.length ? `<div class="sm-extra">${btns.join('')}</div>` : ''), foot.join('')];
  }

  ordersHTML() {
    const o = ordersView2(this.state, this.v.detach);
    const G = T.ORDERS2.detachGroups;
    const item = (it) => `<button class="tb sm2-it" data-act="free" data-free='${JSON.stringify(it.act)}'${it.blocked ? ' disabled' : ''}${it.confirm && !it.blocked ? ` data-confirm="${esc(this.confirmText(it))}"` : ''}><b>${esc(it.label)}</b>${it.note ? `<small>${esc(it.note)}</small>` : ''}${it.blocked ? `<small class="why">${esc(it.blocked)}</small>` : ''}</button>`;
    const rows = o.rows.map((r) => {
      const opened = this.open === r.id;
      const sub = r.status ? `<small class="st">${esc(r.status)}</small>` : '';
      const head = r.open ? `<button class="sm2-orow" data-act="workshop"><b>${esc(r.label)}</b><small>${esc(r.effect)}</small><span class="chev">›</span></button>`
        : `<button class="sm2-orow${opened ? ' on' : ''}" data-act="row" data-id="${r.id}"${r.blocked ? ' aria-disabled="true"' : ''}><b>${esc(r.label)}</b>${sub}<small>${esc(r.effect)}</small>${r.note ? `<small class="st">${esc(r.note)}</small>` : ''}${r.blocked ? `<small class="why">${esc(r.blocked)}</small>` : ''}<span class="chev">${opened ? '⌄' : '›'}</span></button>`;
      if (!opened || r.blocked) return head;
      // the Detachment's choices under a heading per order (5.8, C6): what each one does, once
      let last = null, body = '';
      for (const it of r.items) {
        if (it.group && it.group !== last) { last = it.group; body += `<div class="sm2-ig">${esc(G[it.group] || '')}</div>`; }
        body += item(it);
      }
      return `${head}<div class="sm2-items">${body}</div>`;
    }).join('');
    const reqs = o.requests.length ? `<h3 class="sm2-h">${esc(T.ORDERS2.requests)}</h3>${o.requests.map((q) => `<div class="sm2-req">${q.line ? lineHTML(q.line, 28, this.speakers()) : ''}${this.requestHTML(q, 'pin')}</div>`).join('')}` : '';
    return `<div class="sm-ctitle"><div><b>${esc(o.title)}</b><span>${esc(o.hint)}</span></div><!--x--></div><div class="sm2-list">${rows}</div>${reqs}`;
  }

  /** Why? (C6, Chapter 1's whyHTML): your kit by modifier, each ally under it, theirs beside; the strengths */
  whyHTML(card) {
    const w = whyView2(card), W = T.WHY2;
    const rows = (col) => col.rows.map((r) => `<div class="wr"><span>${esc(r.label)}</span><b>${esc(r.parts)}</b></div>`).join('')
      + `<div class="wr tot"><span>${esc(W.strength)}</span><b>${col.strength}</b></div>`;
    const allies = w.allies.map((a) => `<div class="wt sub">${esc(a.title)}</div>${rows(a)}`).join('');
    return `<div class="sm-whybox"><div class="wc"><div class="wt">${esc(w.you.title)}</div>${rows(w.you)}${allies}</div>`
      + `<div class="wc"><div class="wt">${esc(w.them.title)}</div>${rows(w.them)}</div></div>`;
  }

  /** a request's terms (5.9): title and deadline, ask, reward, penalty, and the Go to button (act 'pin' or 'goto') */
  requestHTML(q, act) {
    const O = T.ORDERS2;
    return `<div class="sm2-rq"><b>${esc(q.title)}</b> <small class="${q.last ? 'why' : 'dim'}">${esc(q.until)}</small></div>`
      + `<dl class="sm2-terms">${q.ask ? `<dt>${esc(O.ask)}</dt><dd>${esc(q.ask)}</dd>` : ''}${q.reward ? `<dt>${esc(O.reward)}</dt><dd>${esc(q.reward)}</dd>` : ''}${q.penalty ? `<dt>${esc(O.penalty)}</dt><dd>${esc(q.penalty)}</dd>` : ''}</dl>`
      + (q.go ? `<button class="tb sm2-go" data-act="${act}" data-sys="${q.go}">${esc(O.goTo)} ${esc(SYSTEMS[q.go].name)}</button>` : '');
  }

  confirmText(it) {
    if (it.confirm === 'darken') return T.ORDERS2.darken.effect;
    const C = T.COMPACT2[it.confirm];
    return C ? `${C.pay.join(' ')} ${C.closes || ''}`.trim() : '';
  }

  workshopHTML() {
    const w = workshopView2(this.state, this.v.workshop);
    const items = w.items.map((it) => {
      const opened = this.open === it.id;
      const det = opened ? `<div class="sm2-det"><p><b>${esc(T.WORKSHOP_UI2.gives)}</b> ${esc(it.gives)}</p>${it.teaches ? `<p><b>${esc(T.WORKSHOP_UI2.teaches)}</b> ${esc(it.teaches)}</p>` : ''}`
        + (it.blocked ? '' : `<button class="big primary sm2-buy" data-act="buy" data-id="${it.id}" data-confirm="${esc(it.confirm)}">${esc(T.fill(T.WORKSHOP_UI2.buy, { cost: it.cost }))}</button>`) + '</div>' : '';
      return `<button class="sm2-wrow${it.blocked ? ' locked' : ''}${opened ? ' on' : ''}" data-act="item" data-id="${it.id}"><span class="nm"><b>${esc(it.name)}</b><em>⬢ ${it.cost}</em></span>`
        + `${it.reason ? `<small class="why">${esc(it.reason)}</small>` : it.helps ? `<small>${esc(it.helps)}</small>` : `<small class="dim">${esc(it.gives)}</small>`}</button>${det}`;
    }).join('');
    return `<div class="sm-ctitle"><div><b>${esc(w.title)}</b><span>${esc(w.top)}</span></div><!--x--></div>${w.bought ? `<p class="sm-reason">${esc(w.bought)}</p>` : ''}`
      + `<div class="sm2-list sm2-cap">${items}</div>${w.done ? `<div class="sm2-done">${esc(w.done)}</div>` : ''}`;
  }

  endingsHTML() {
    const e = endingsView2(this.state);
    return `<div class="sm-ctitle"><div><b>${esc(e.title)}</b><span>${esc(T.fill(T.HEADER2.draw, { level: this.state.draw.level }))}</span></div><!--x--></div>`
      + `<div class="sm2-list">${e.rows.map((r) => `<div class="sm2-end${r.open ? ' open' : ''}${r.closed ? ' closed' : ''}"><b>${esc(r.name)}</b><span>${esc(r.text)}</span></div>`).join('')}</div>`
      + `<p class="sm2-proj">${esc(e.projection)}</p>`;
  }

  voiceHTML(who) {
    const v = voiceSheet2(this.state, who);
    let h = `<div class="sm-ctitle"><div><b>${esc(v.title)}</b><span>${esc(v.stance)}</span></div><!--x--></div>${lineHTML(v.quote, 40, this.speakers())}`;
    if (v.trust) h += `<p class="sm2-trust">${esc(v.trust)}</p>`;
    if (v.request) h += `<div class="sm2-req"><b>${esc(v.request.text)}</b> <small class="dim">${esc(T.fill(T.ORDERS2.until, { turn: v.request.until }))}</small></div>`;
    if (v.compact) {
      h += `<p>${esc(v.compact.cost)}</p>`;
      h += v.compact.blocked ? `<p class="sm-reason">${esc(v.compact.blocked)}</p>`
        : `<button class="big primary" data-act="free" data-free='${JSON.stringify({ a: 'compact', who })}' data-confirm="${esc(T.COMPACT2[who].pay.join(' '))}">${esc(v.compact.sign)}</button>`;
    }
    if (v.preview) {
      h += `<h3 class="sm2-h">${esc(v.preview.title)}</h3>${v.preview.lines.map((l) => lineHTML(l, 28, this.speakers())).join('')}`;
      h += `<div class="sm2-hear">${v.preview.hearing.buttons.map((b) => `<div class="sm2-hb${b.disabled ? ' off' : ''}"><b>${esc(b.label)}</b><small>${esc(b.disabled || b.cost)}</small></div>`).join('')}</div>`;
    }
    return h;
  }

  // ---------------------------------------------------------------- layout

  /** A phone, upright or on its side (the card is a sheet, not a column). */
  isNarrow() { return window.innerWidth < 760 || window.innerHeight < 500; }
  /** A tablet held upright (C8 layout pass): the sheet goes under the wheel, which takes the full width. */
  isTall() { return !this.isNarrow() && window.innerHeight > window.innerWidth * 1.1; }

  layout() {
    const narrow = this.isNarrow();
    this.root.classList.toggle('sm-narrow', narrow);
    this.root.classList.toggle('sm-tall', this.isTall());
    this.root.classList.toggle('sm-sheet', narrow && !!this.sheet);
    const side = input.touchUI && narrow && window.innerHeight < 500 && window.innerWidth >= window.innerHeight * 1.5;
    this.root.classList.toggle('sm-side', side);
    const wrap = this.el.wrap;
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rep = !narrow && !this.el.report.hidden ? this.el.report.offsetWidth + 16 : 0;
    const sideW = side && this.sheet ? Math.min(400, w / 2) : 0;
    const key = `${w}x${h}x${dpr}:${narrow}:${rep}:${sideW}`;
    if (key === this.layoutKey) { this.applyShift(); return; }
    this.layoutKey = key;
    if (w !== this.size.w || h !== this.size.h || dpr !== this.size.dpr) {
      this.size = { w, h, dpr };
      this.el.canvas.width = Math.round(w * dpr);
      this.el.canvas.height = Math.round(h * dpr);
    }
    const g = this.g;
    g.font = `600 ${LABEL_FONT}px system-ui, sans-serif`;
    // the docked card (a phone on its side) covers the right of the canvas: the wheel and its labels keep to the rest
    const pad = { l: 8 + (rep && w - rep > 380 ? rep : 0), r: 8, t: 8, b: 8 };
    this.layoutArgs = [w - sideW, h, { measure: (t) => Math.ceil(g.measureText(t).width), pad }];
    this.strikeKey = null;
    this.shiftY = 0;
    this.placeLabels();
    this.applyShift();
    this.bg = null;
    this.dirty = true;
  }

  /**
   * A phone held upright with a sheet open (C4 review): the bottom sheet covered the selected system while the space
   * above the wheel stayed empty. The wheel slides up so the selected disc, its label and marks clear the sheet's top
   * (at most as far as the empty band above it, then further as a pan); back down when the sheet closes.
   */
  applyShift() {
    if (!this.L0) return;
    const el = this.el, card = el.card;
    let d = 0;
    if (this.sel && this.sheet && this.root.classList.contains('sm-narrow') && !this.root.classList.contains('sm-side') && card.classList.contains('open')) {
      const top = card.offsetTop - el.wrap.offsetTop; // the sheet's top inside the map's box (transforms not counted)
      d = sheetShift(this.L0, this.sel, top);
    }
    if (d === this.shiftY && this.L) return;
    this.shiftY = d;
    this.L = shiftLayout(this.L0, d);
    this.bg = null;
    this.dirty = true;
  }

  /** The strikes the layer draws now (hidden during the enemy phase until their announcement plays). */
  shownStrikes() {
    const D = this.anim && this.anim.disp;
    const S = D ? D.state : this.state;
    if (!S || (D && D.hideStrikes)) return [];
    return ((S.pending && S.pending.strikes) || []).filter((k) => !k.done).map((k) => [k.src, k.tgt]);
  }

  /** (Re)place the labels clear of the strikes on screen: once per size and per change of the strikes shown. */
  placeLabels() {
    if (!this.layoutArgs) return;
    const strikes = this.shownStrikes();
    const key = JSON.stringify(strikes);
    if (key === this.strikeKey && this.L) return;
    this.strikeKey = key;
    const [w, h, o] = this.layoutArgs;
    this.L0 = wheelLayout(w, h, { ...o, strikes });
    this.L = shiftLayout(this.L0, this.shiftY || 0);
  }

  // ---------------------------------------------------------------- drawing

  start() {
    if (this.running || this.root.hidden) return;
    this.running = true;
    // a generation per loop: a hide() then show() before the old loop's next frame must not leave two loops (C4 review)
    const gen = this.loopGen = (this.loopGen || 0) + 1;
    let last = 0;
    const loop = (now) => {
      if (gen !== this.loopGen) return;
      if (!this.running || this.root.hidden) { this.running = false; return; }
      if (now - last >= 33) { last = now; this.frame(now); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  draw(now) {
    if (!this.L) this.layout();
    if (!this.L || !this.state) return;
    if (this.anim) this.tickAnim(now);
    if (!this.bg) this.drawBackdrop();
    if (this.dirty || !this.layer) this.renderLayer();
    const g = this.g, { dpr } = this.size;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.bg, 0, 0);
    g.drawImage(this.layer, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // pulses: the selection ring, the strike arrows' heads, the lamp flicker after a Draw level (10.1)
    const p = (Math.sin(now / 260) + 1) / 2;
    if (this.sel) {
      const [x, y] = this.L.pos[this.sel];
      g.strokeStyle = `rgba(255,255,255,${0.35 + 0.5 * p})`;
      g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, this.L.r + 6 + 2 * p, 0, Math.PI * 2); g.stroke();
    }
    if (this.flicker > now) {
      const on = Math.floor(now / 90) % 2 === 0;
      if (on) for (const id of LINE) if (this.state.sys[id].relay === 'lit') { const [x, y] = this.L.pos[id]; g.fillStyle = '#fff3b0'; g.beginPath(); g.arc(x, y - this.L.r - 6, 4, 0, Math.PI * 2); g.fill(); }
    }
    if (this.anim && this.anim.sys && this.L.pos[this.anim.sys]) {
      const [x, y] = this.L.pos[this.anim.sys];
      g.strokeStyle = `rgba(255,120,90,${0.4 + 0.6 * p})`;
      g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, this.L.r + 10 + 4 * p, 0, Math.PI * 2); g.stroke();
    }
    if (this.anim) this.drawBurst(g, now);
  }

  /** The current enemy-phase step's effect (10.1, C8, as Chapter 1's drawEffects): a strike's streak from its source
   *  in the first half of the step, then a ring bursting from the system as the change lands (60 % of the step). */
  drawBurst(g, now) {
    const a = this.anim;
    if (!a.t || a.shown === undefined) return;
    const st = a.steps[a.shown];
    if (!st || !st.sys || !this.L.pos[st.sys]) return;
    const t = (now - a.t - a.shown * 1300) / 1300;
    if (t < 0 || t > 1) return;
    const [x1, y1] = this.L.pos[st.sys];
    if (st.from && this.L.pos[st.from] && t < 0.6) {
      const [x0, y0] = this.L.pos[st.from];
      const k = Math.min(1, t / 0.55), k0 = Math.max(0, k - 0.3);
      g.strokeStyle = st.streak;
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(x0 + (x1 - x0) * k0, y0 + (y1 - y0) * k0); g.lineTo(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k); g.stroke();
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, 4, 0, Math.PI * 2); g.fill();
    }
    if (t >= 0.6 && st.burst) {
      const k = Math.min(1, (t - 0.6) / 0.35);
      g.strokeStyle = rgbaOf(st.burst, 1 - k);
      g.lineWidth = 3;
      g.beginPath(); g.arc(x1, y1, this.L.r + 4 + k * 26, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 1.5;
      g.beginPath(); g.arc(x1, y1, this.L.r + 2 + k * 14, 0, Math.PI * 2); g.stroke();
    }
  }

  /** Stars, region tints (no names: they collided with system labels), the ghost of the Cinder Reach (Chapter 1's map, far to the left) and the Crown's well. */
  drawBackdrop() {
    const { w, h, dpr } = this.size;
    const c = document.createElement('canvas');
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.fillStyle = '#04070b'; g.fillRect(0, 0, w, h);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let i = 0; i < Math.round((w * h) / 1800); i++) { g.fillStyle = `rgba(220,230,255,${0.15 + rnd() * 0.5})`; g.fillRect(rnd() * w, rnd() * h, rnd() < 0.1 ? 2 : 1, 1); }
    const L = this.L;
    for (const [rg, col] of Object.entries(REGION_TINT)) {
      const ids = SYSTEM_IDS.filter((id) => SYSTEMS[id].region === rg);
      if (!ids.length || rg === 'hub' || rg === 'line') continue;
      const xs = ids.map((id) => L.pos[id][0]), ys = ids.map((id) => L.pos[id][1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const rr = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + L.side * 0.08;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
      gr.addColorStop(0, `${col}22`); gr.addColorStop(1, `${col}00`);
      g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.fill();
    }
    // the Cinder Reach, ghosted behind the Landing: three faint discs and a lane
    const [lx, ly] = L.pos.landing;
    g.strokeStyle = '#5aa0e622'; g.lineWidth = 1; g.setLineDash([3, 5]);
    g.beginPath(); g.moveTo(lx, ly); g.lineTo(Math.max(2, lx - L.side * 0.08), ly - L.side * 0.04); g.stroke(); g.setLineDash([]);
    for (const [dx, dy] of [[-0.08, -0.04], [-0.1, 0.05], [-0.06, 0.12]]) { g.fillStyle = '#5aa0e618'; g.beginPath(); g.arc(lx + dx * L.side, ly + dy * L.side, 5, 0, Math.PI * 2); g.fill(); }
    // the Sink's well under the Crown
    const [cx, cy] = L.center;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, L.side * 0.16);
    gr.addColorStop(0, '#000000cc'); gr.addColorStop(1, '#00000000');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, L.side * 0.16, 0, Math.PI * 2); g.fill();
    this.bg = c;
  }

  /** Lanes, the ring, the Crown's glow, discs, labels, marks and tokens: redrawn only when dirty. */
  drawLayer() {
    const { w, h, dpr } = this.size;
    if (!this.layer || this.layer.width !== Math.round(w * dpr) || this.layer.height !== Math.round(h * dpr)) {
      this.layer = document.createElement('canvas');
      this.layer.width = Math.round(w * dpr); this.layer.height = Math.round(h * dpr);
    }
    const g = this.layer.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.layer.width, this.layer.height);
    g.scale(dpr, dpr);
    const D = this.anim && this.anim.disp; // the enemy phase: the state as of the step on screen (displayState2)
    this.placeLabels();
    const S = D ? D.state : this.state, L = this.L, iv = this.v.intel;
    const P = (id) => L.pos[id];
    // lanes: bright when both ends are yours, dim otherwise; root lanes only once the broods' Compact opens them
    for (const [a, b] of LANES) {
      const mine = S.sys[a].owner === 'P' && S.sys[b].owner === 'P';
      g.strokeStyle = mine ? '#5aa0e6aa' : '#8fa1b344'; g.lineWidth = mine ? 2 : 1.2;
      g.beginPath(); g.moveTo(...P(a)); g.lineTo(...P(b)); g.stroke();
    }
    if (S.voices.burl.compact) {
      g.setLineDash([6, 4]); g.strokeStyle = '#a4c84a99'; g.lineWidth = 1.5;
      for (const [a, b] of ROOT_LANES) { g.beginPath(); g.moveTo(...P(a)); g.lineTo(...P(b)); g.stroke(); }
      g.setLineDash([]);
    }
    // the Sounding Line ring through R1-R5
    const [cx, cy] = L.center;
    const rr = LINE.reduce((s, id) => s + Math.hypot(P(id)[0] - cx, P(id)[1] - cy), 0) / LINE.length;
    g.strokeStyle = '#ffd76a33'; g.lineWidth = 3; g.setLineDash([2, 6]);
    g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    // the Crown's glow: one ring per Draw level
    for (let i = 0; i <= S.draw.level; i++) { g.strokeStyle = `rgba(255,${200 - i * 30},${120 - i * 25},${0.5 - i * 0.08})`; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, L.r + 6 + i * 5, 0, Math.PI * 2); g.stroke(); }
    // next turn's strikes: arrows with "S"
    for (const k of (D && D.hideStrikes ? [] : S.pending.strikes) || []) {
      if (k.done || !P(k.src) || !P(k.tgt)) continue;
      const { seg: [sx, sy, ex, ey], a, lx, ly } = strikeGeom(L.pos, L.r, k.src, k.tgt); // the labels keep clear of both
      g.strokeStyle = '#ff6a50'; g.fillStyle = '#ff6a50'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
      g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex - Math.cos(a - 0.5) * 8, ey - Math.sin(a - 0.5) * 8); g.lineTo(ex - Math.cos(a + 0.5) * 8, ey - Math.sin(a + 0.5) * 8); g.fill();
      g.font = '700 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#04070bcc'; g.fillRect(lx - 12, ly - 8, 24, 16); g.fillStyle = '#ffb3a0'; g.fillText(`S${k.S}`, lx, ly);
    }
    // discs
    const pins = requestPins(S);
    for (const id of SYSTEM_IDS) {
      const [x, y] = P(id);
      const o = S.sys[id].owner;
      const col = OWNER_COLOR2[o] || '#9a9a9a';
      const legal = !!this.v.cards[id];
      g.fillStyle = '#0a1119'; g.beginPath(); g.arc(x, y, L.r, 0, Math.PI * 2); g.fill();
      g.fillStyle = `${col}${legal ? 'ff' : 'bb'}`; g.beginPath(); g.arc(x, y, L.r - 3, 0, Math.PI * 2); g.fill();
      g.strokeStyle = legal ? '#ffffff' : '#ffffff55'; g.lineWidth = legal ? 2 : 1; g.beginPath(); g.arc(x, y, L.r, 0, Math.PI * 2); g.stroke();
      if (D && D.cut ? D.cut.has(id) : iv[id] && iv[id].cut) { g.strokeStyle = '#ff5a4f'; g.setLineDash([3, 3]); g.beginPath(); g.arc(x, y, L.r + 3, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
      // the relay lamp and badge
      if (LINE.includes(id)) {
        const r = S.sys[id].relay;
        g.fillStyle = r === 'lit' ? '#ffd76a' : r === 'dark' ? '#3a3f46' : '#6a6f76';
        g.beginPath(); g.arc(x, y - L.r - 6, 4, 0, Math.PI * 2); g.fill();
        g.font = '700 9px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#04070b'; g.fillText(RELAY_BADGE[id].slice(1), x, y + 0.5);
      }
      if (id === CAPITALS.P) { g.fillStyle = '#fff'; g.font = `700 ${L.r}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('★', x, y + 1); }
      // threat marks under a battle's disc
      const c = this.v.cards[id];
      if (c) {
        const m = c.card.verdict.marks, mk = MARK_COLOR[m - 1] || MARK_COLOR[1];
        g.drawImage(threatMark(m, 10, mk), x - 20, y + L.r + (L.labels[id].y > y ? LABEL_H + 3 : 2), 40, 10);
      }
      if (pins[id]) { g.fillStyle = '#e8c96a'; g.beginPath(); g.moveTo(x + L.r - 2, y - L.r - 10); g.lineTo(x + L.r + 6, y - L.r - 10); g.lineTo(x + L.r + 2, y - L.r - 2); g.fill(); }
      if (flownOver(S, id)) { g.strokeStyle = '#9fe0ff'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(x - L.r - 4, y - L.r, 5, 3, 0, 0, Math.PI * 2); g.stroke(); g.fillStyle = '#9fe0ff'; g.beginPath(); g.arc(x - L.r - 4, y - L.r, 1.5, 0, Math.PI * 2); g.fill(); }
    }
    // tokens: Patience at the Landing (amber while in dock), the Detachment where it stands
    // each beside its disc where no label, disc or lamp is (tokenBox)
    // and named where there is room (a short name on a small wheel); a tap on one opens its system's card, which lists
    // them (C4 review)
    const taken = [];
    const tokens = [];
    const narrow = L.side < 560;
    if (S.patience.have) {
      const b = tokenBox(L, CAPITALS.P, { prefer: 'right', w, h });
      taken.push(b);
      g.fillStyle = S.patience.dock > 0 ? '#e8862b' : '#9cc9f5'; g.strokeStyle = '#04070b'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x + b.w, b.y + b.h / 2); g.lineTo(b.x, b.y + b.h); g.closePath(); g.fill(); g.stroke();
      const M = T.MAP_UI2, dock = S.patience.dock > 0;
      const text = narrow ? T.fill(dock ? M.patienceDockShort : M.patienceShort, { hull: S.patience.hull, turns: S.patience.dock })
        : T.fill(dock ? M.patienceDock : M.patience, { hull: S.patience.hull, turns: S.patience.dock });
      tokens.push({ b, sys: CAPITALS.P, text, color: dock ? '#f0a860' : '#b8dcff' });
    }
    if (detachmentKnown(S) && P(S.detachment.at)) {
      const b = tokenBox(L, S.detachment.at, { prefer: 'left', taken, w, h });
      taken.push(b);
      g.fillStyle = '#5aa0e6'; g.strokeStyle = '#fff'; g.lineWidth = 1;
      g.beginPath(); g.rect(b.x + 1.5, b.y + 0.5, 9, 9); g.fill(); g.stroke();
      tokens.push({ b, sys: S.detachment.at, text: narrow ? T.MAP_UI2.detachmentShort : T.MAP_UI2.detachment, color: '#9cc9f5' });
    }
    g.font = '600 10px system-ui, sans-serif'; g.textBaseline = 'middle';
    this.tokenHits = tokens.map((t) => ({ sys: t.sys, x: t.b.x - 8, y: t.b.y - 8, w: t.b.w + 16, h: t.b.h + 16 }));
    for (const t of tokens) {
      const lb = tokenLabelBox(L, t.b, Math.ceil(g.measureText(t.text).width) + 6, { taken, w, h });
      if (!lb) continue;
      taken.push(lb);
      this.tokenHits.push({ sys: t.sys, ...lb });
      g.fillStyle = '#04070bcc'; g.fillRect(lb.x, lb.y, lb.w, lb.h);
      g.fillStyle = t.color; g.textAlign = 'left'; g.fillText(t.text, lb.x + 3, lb.y + lb.h / 2 + 0.5);
    }
    // labels
    g.font = `600 ${LABEL_FONT}px system-ui, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'top';
    for (const id of SYSTEM_IDS) {
      const lb = L.labels[id];
      g.fillStyle = '#04070baa'; g.fillRect(lb.x, lb.y, lb.w, lb.h);
      g.fillStyle = id === this.sel ? '#ffffff' : this.v.cards[id] ? '#e8eef4' : '#a8b6c4';
      g.fillText(lb.text, lb.x + 2, lb.y + 1);
    }
    this.dirty = false;
  }

  // ---------------------------------------------------------------- the enemy phase (10.1)

  tickAnim(now) {
    const a = this.anim;
    if (!a.t) a.t = now;
    const i = Math.min(a.steps.length - 1, Math.floor((now - a.t) / 1300));
    // each step shows the map before it, then its change from 60 % of the step on (as Chapter 1's 8.3)
    const applied = (now - a.t) - i * 1300 >= 780 || now - a.t >= a.steps.length * 1300;
    const upto = applied ? (a.steps[i + 1] ? a.steps[i + 1].j - 1 : Infinity) : a.steps[i].j - 1;
    if (upto !== a.upto) {
      a.upto = upto;
      a.disp = displayState2(this.state, a.events, upto);
      this.dirty = true;
    }
    if (i !== a.shown) {
      a.shown = i;
      const st = a.steps[i];
      a.sys = st.sys;
      if (st.flicker) this.flicker = now + 1200;
      this.el.caption.hidden = false;
      this.el.caption.innerHTML = `<span class="n">${i + 1}/${a.steps.length}</span><p><b>${esc(st.own ? T.MAP_UI2.meanwhile : T.MAP_UI2.enemyPhase)}</b>${esc(st.text)}</p><p class="dim">${esc(T.MAP_UI2.skip)}</p>`;
      this.renderReport();
    }
    if (now - a.t > a.steps.length * 1300 + 600) this.endAnim();
  }

  endAnim() {
    this.anim = null;
    this.dirty = true;
    this.el.caption.hidden = true;
    this.renderReport();
    this.layoutKey = null;
    this.layout();
  }
}
