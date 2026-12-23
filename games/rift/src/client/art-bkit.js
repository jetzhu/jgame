// Building kit: an oblique "3/4 top-down" projection for structures. The ground plane is drawn as seen from straight
// above (so a structure fills exactly its footprint), and height lifts things up the screen by K per tile, which
// shows the south walls. Units: 1 = one tile, origin at the footprint centre. Every model is run three times:
// pass 'shadow' (ground shadows, composited once so overlaps don't double), 'draw', and optionally 'wire'
// (the Lumen warp-in outline). Heights are scaled by `hs` (Forge structures rise while under construction).
import { TAU, LIGHT, rgbOf, css, tint, mixc, pPoly, pBlob, pEll, hash } from './art-kit.js';

export const K = 0.55; // screen rise per tile of height
const SHV = [0.62, 0.42]; // ground shadow offset per tile of height (toward the bottom-right)

function area(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const j = (i + 2) % pts.length;
    a += pts[i] * pts[j + 1] - pts[j] * pts[i + 1];
  }
  return a / 2;
}
function hull(pts) {
  const P = [];
  for (let i = 0; i < pts.length; i += 2) P.push([pts[i], pts[i + 1]]);
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const h = lo.slice(0, -1).concat(up.slice(0, -1));
  return h.flat();
}
/** inset a convex polygon by d */
function inset(pts, d) {
  const n = pts.length / 2, out = [];
  const ccw = area(pts) > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const p = i, a = (i + n - 1) % n, b = (i + 1) % n;
    const e1x = pts[2 * p] - pts[2 * a], e1y = pts[2 * p + 1] - pts[2 * a + 1];
    const e2x = pts[2 * b] - pts[2 * p], e2y = pts[2 * b + 1] - pts[2 * p + 1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
    // inward normals
    const n1x = (-e1y / l1) * ccw, n1y = (e1x / l1) * ccw, n2x = (-e2y / l2) * ccw, n2y = (e2x / l2) * ccw;
    const dot = n1x * n2x + n1y * n2y;
    const k = d / (1 + dot);
    out.push(pts[2 * p] + (n1x + n2x) * k, pts[2 * p + 1] + (n1y + n2y) * k);
  }
  return out;
}

export class BKit {
  constructor(ctx, z, pass, hs = 1) {
    this.ctx = ctx;
    this.pass = pass;
    this.hs = hs;
    this.px = 1 / z;
    this.wire = '#9ff';
  }
  Y(y, h) { return y - h * K * this.hs; }

  /** extruded polygon (ground outline pts) from height z0 to z0 + h. o: {z0, bev, roof, wall, ol, cast, gloss} */
  prism(pts, h, col, o = {}) {
    const { ctx, pass } = this;
    const z0 = o.z0 || 0, z1 = z0 + h;
    const hs = this.hs;
    if (pass === 'shadow') {
      if (o.noShadow) return;
      const s = [];
      for (let i = 0; i < pts.length; i += 2) {
        s.push(pts[i] + SHV[0] * z0 * hs, pts[i + 1] + SHV[1] * z0 * hs);
        s.push(pts[i] + SHV[0] * z1 * hs, pts[i + 1] + SHV[1] * z1 * hs);
      }
      ctx.fillStyle = '#000';
      ctx.fill(pPoly(hull(s)));
      return;
    }
    const ccw = area(pts) > 0 ? 1 : -1;
    const n = pts.length / 2;
    const c = rgbOf(col);
    const roofC = rgbOf(o.roof || col), wallC = rgbOf(o.wall || tint(c, -0.12));
    if (pass === 'wire') {
      ctx.strokeStyle = this.wire;
      ctx.lineWidth = this.px * 1.2;
      const top = [];
      for (let i = 0; i < n; i++) top.push(pts[2 * i], this.Y(pts[2 * i + 1], z1));
      ctx.stroke(pPoly(top));
      for (let i = 0; i < n; i++) {
        const x = pts[2 * i], y = pts[2 * i + 1];
        ctx.beginPath(); ctx.moveTo(x, this.Y(y, z0)); ctx.lineTo(x, this.Y(y, z1)); ctx.stroke();
      }
      return;
    }
    // shadow cast onto lower parts already drawn
    if (z0 > 0 && o.cast !== false) {
      const s = [];
      for (let i = 0; i < pts.length; i += 2) {
        s.push(pts[i], this.Y(pts[i + 1], z0));
        s.push(pts[i] + SHV[0] * h * hs, this.Y(pts[i + 1], z0) + SHV[1] * h * hs);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fill(pPoly(hull(s)));
      ctx.restore();
    }
    // south-facing walls
    if (h > 0) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = pts[2 * i], ay = pts[2 * i + 1], bx = pts[2 * j], by = pts[2 * j + 1];
        const ex = bx - ax, ey = by - ay, l = Math.hypot(ex, ey) || 1;
        const nx = (ey / l) * ccw, ny = (-ex / l) * ccw; // outward normal
        if (ny <= 0.02) continue;
        const f = 0.78 - 0.22 * nx;
        const top = Math.min(this.Y(ay, z1), this.Y(by, z1)), bot = Math.max(this.Y(ay, z0), this.Y(by, z0));
        const g = ctx.createLinearGradient(0, top, 0, bot);
        g.addColorStop(0, css(tint(wallC, (f - 1) * 0.9 + 0.04)));
        g.addColorStop(1, css(tint(wallC, (f - 1) * 0.9 - 0.32)));
        ctx.fillStyle = g;
        const q = pPoly([ax, this.Y(ay, z0), bx, this.Y(by, z0), bx, this.Y(by, z1), ax, this.Y(ay, z1)]);
        ctx.fill(q);
        ctx.lineWidth = this.px * 0.8;
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.stroke(q);
      }
    }
    // roof
    const top = [];
    for (let i = 0; i < n; i++) top.push(pts[2 * i], this.Y(pts[2 * i + 1], z1));
    const bev = o.bev ?? 0.06;
    let inner = top;
    if (bev > 0) {
      inner = inset(top, bev);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ex = top[2 * j] - top[2 * i], ey = top[2 * j + 1] - top[2 * i + 1], l = Math.hypot(ex, ey) || 1;
        const nx = (ey / l) * ccw, ny = (-ex / l) * ccw;
        const d = -(nx * LIGHT[0] + ny * LIGHT[1]) * -1; // toward light > 0
        const k = d > 0 ? 0.42 * d : 0.5 * d;
        ctx.fillStyle = css(tint(roofC, k));
        ctx.fill(pPoly([top[2 * i], top[2 * i + 1], top[2 * j], top[2 * j + 1], inner[2 * j], inner[2 * j + 1], inner[2 * i], inner[2 * i + 1]]));
      }
    }
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    for (let i = 0; i < inner.length; i += 2) {
      minx = Math.min(minx, inner[i]); maxx = Math.max(maxx, inner[i]);
      miny = Math.min(miny, inner[i + 1]); maxy = Math.max(maxy, inner[i + 1]);
    }
    const g = ctx.createLinearGradient(minx, miny, maxx, maxy);
    g.addColorStop(0, css(tint(roofC, 0.14)));
    g.addColorStop(1, css(tint(roofC, -0.14)));
    ctx.fillStyle = g;
    const rp = pPoly(inner);
    ctx.fill(rp);
    if (o.gloss) {
      const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, r = Math.max(maxx - minx, maxy - miny) * 0.6;
      const gg = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.4, 0, cx - r * 0.4, cy - r * 0.4, r);
      gg.addColorStop(0, `rgba(255,255,255,${o.gloss})`);
      gg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save(); ctx.clip(rp); ctx.fillStyle = gg; ctx.fillRect(minx, miny, maxx - minx, maxy - miny); ctx.restore();
    }
    if (o.ol !== 0) {
      // outline of the whole volume
      ctx.lineWidth = this.px * (o.ol || 1);
      ctx.strokeStyle = 'rgba(6,8,10,0.6)';
      ctx.stroke(pPoly(top));
    }
    return inner;
  }
  box(x, y, w, d, h, col, o) { return this.prism([x, y, x + w, y, x + w, y + d, x, y + d], h, col, o); }

  /** upright cylinder */
  cyl(cx, cy, r, h, col, o = {}) {
    const { ctx, pass } = this;
    const z0 = o.z0 || 0, z1 = z0 + h, hs = this.hs;
    const ry = r * (o.sq ?? 1);
    if (pass === 'shadow') {
      if (o.noShadow) return;
      ctx.fillStyle = '#000';
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const t = z0 + (h * i) / steps;
        ctx.beginPath(); ctx.ellipse(cx + SHV[0] * t * hs, cy + SHV[1] * t * hs, r, ry, 0, 0, TAU); ctx.fill();
      }
      return;
    }
    const y0 = this.Y(cy, z0), y1 = this.Y(cy, z1);
    if (pass === 'wire') {
      ctx.strokeStyle = this.wire; ctx.lineWidth = this.px * 1.2;
      ctx.beginPath(); ctx.ellipse(cx, y1, r, ry, 0, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - r, y0); ctx.lineTo(cx - r, y1); ctx.moveTo(cx + r, y0); ctx.lineTo(cx + r, y1); ctx.stroke();
      return;
    }
    const c = rgbOf(col), wallC = rgbOf(o.wall || col), roofC = rgbOf(o.roof || col);
    if (z0 > 0 && o.cast !== false) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(0,0,0,0.3)';
      for (let i = 0; i <= 4; i++) { const t = (h * hs * i) / 4; ctx.beginPath(); ctx.ellipse(cx + SHV[0] * t, y0 + SHV[1] * t, r, ry, 0, 0, TAU); ctx.fill(); }
      ctx.restore();
    }
    if (h > 0) {
      const side = new Path2D();
      side.ellipse(cx, y0, r, ry, 0, 0, Math.PI);
      side.lineTo(cx - r, y1);
      side.ellipse(cx, y1, r, ry, 0, Math.PI, 0, true);
      side.closePath();
      const g = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
      g.addColorStop(0, css(tint(wallC, -0.05)));
      g.addColorStop(0.25, css(tint(wallC, 0.12)));
      g.addColorStop(0.6, css(tint(wallC, -0.3)));
      g.addColorStop(1, css(tint(wallC, -0.55)));
      ctx.fillStyle = g;
      ctx.fill(side);
      ctx.lineWidth = this.px; ctx.strokeStyle = 'rgba(6,8,10,0.55)'; ctx.stroke(side);
    }
    const top = pEll(cx, y1, r, ry);
    const g = ctx.createRadialGradient(cx - r * 0.35, y1 - ry * 0.35, 0, cx, y1, r * 1.1);
    g.addColorStop(0, css(tint(roofC, 0.28)));
    g.addColorStop(1, css(tint(roofC, -0.2)));
    ctx.fillStyle = g;
    ctx.fill(top);
    if (o.rim !== false) {
      ctx.lineWidth = Math.min(r * 0.12, 0.05);
      ctx.strokeStyle = css(tint(roofC, 0.45), 0.7);
      ctx.beginPath(); ctx.ellipse(cx, y1, r * 0.92, ry * 0.92, 0, Math.PI * 0.9, Math.PI * 1.6); ctx.stroke();
    }
    ctx.lineWidth = this.px; ctx.strokeStyle = 'rgba(6,8,10,0.55)'; ctx.stroke(top);
  }

  /** dome (hemisphere-ish) on the ground or on a roof */
  dome(cx, cy, r, h, col, o = {}) {
    const { ctx, pass } = this;
    const z0 = o.z0 || 0, hs = this.hs;
    const y0 = this.Y(cy, z0);
    const ry = (o.sq ?? 1) * r;
    const rise = h * K * hs;
    if (pass === 'shadow') {
      if (o.noShadow) return;
      ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(cx + SHV[0] * (z0 + h * 0.6) * hs, cy + SHV[1] * (z0 + h * 0.6) * hs, r * 1.05, ry * 1.05, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx, cy, r, ry, 0, 0, TAU); ctx.fill();
      return;
    }
    const p = new Path2D();
    const top = Math.sqrt(ry * ry + rise * rise);
    p.ellipse(cx, y0, r, ry, 0, 0, Math.PI);
    p.ellipse(cx, y0, r, top, 0, Math.PI, TAU);
    p.closePath();
    if (pass === 'wire') { ctx.strokeStyle = this.wire; ctx.lineWidth = this.px * 1.2; ctx.stroke(p); return; }
    const c = rgbOf(col);
    if (z0 > 0 && o.cast !== false) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(cx + SHV[0] * h * hs * 0.6, y0 + SHV[1] * h * hs * 0.6, r, ry, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    const hx = cx - r * 0.38, hy = y0 - rise * 0.6 - ry * 0.3;
    const g = ctx.createRadialGradient(hx, hy, r * 0.05, cx, y0 - rise * 0.3, r * 1.15);
    g.addColorStop(0, css(tint(c, o.hi ?? 0.55)));
    g.addColorStop(0.45, css(c));
    g.addColorStop(1, css(tint(c, -(o.lo ?? 0.55))));
    ctx.fillStyle = g;
    ctx.fill(p);
    if (o.gloss) {
      const gg = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 0.5);
      gg.addColorStop(0, `rgba(255,255,255,${o.gloss})`);
      gg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gg; ctx.fill(p);
    }
    if (o.ol !== 0) { ctx.lineWidth = this.px; ctx.strokeStyle = 'rgba(6,8,10,0.55)'; ctx.stroke(p); }
  }

  /** pyramid / cone with n faces from base radius r to an apex at height h (apex offset ax, ay) */
  spire(cx, cy, r, h, col, o = {}) {
    const { ctx, pass } = this;
    const n = o.n || 6, rot = o.rot || 0, z0 = o.z0 || 0, hs = this.hs, sq = o.sq ?? 1;
    const base = [];
    for (let i = 0; i < n; i++) { const a = rot + (i / n) * TAU; base.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * sq); }
    const ax = cx + (o.ax || 0), ay = cy + (o.ay || 0);
    if (pass === 'shadow') {
      if (o.noShadow) return;
      const s = base.map((v, i) => (i % 2 ? v + SHV[1] * z0 * hs : v + SHV[0] * z0 * hs));
      s.push(ax + SHV[0] * (z0 + h) * hs, ay + SHV[1] * (z0 + h) * hs);
      ctx.fillStyle = '#000'; ctx.fill(pPoly(hull(s)));
      return;
    }
    const tx = ax, ty = this.Y(ay, z0 + h);
    const c = rgbOf(col);
    const faces = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p1x = base[2 * i], p1y = this.Y(base[2 * i + 1], z0), p2x = base[2 * j], p2y = this.Y(base[2 * j + 1], z0);
      const cr = (p2x - p1x) * (ty - p1y) - (p2y - p1y) * (tx - p1x);
      if (cr > 0) continue; // faces away
      const mx = (base[2 * i] + base[2 * j]) / 2 - cx, my = (base[2 * i + 1] + base[2 * j + 1]) / 2 - cy;
      const l = Math.hypot(mx, my) || 1;
      faces.push([p1x, p1y, p2x, p2y, mx / l, my / l]);
    }
    for (const [p1x, p1y, p2x, p2y, nx, ny] of faces) {
      const q = pPoly([p1x, p1y, p2x, p2y, tx, ty]);
      if (pass === 'wire') { ctx.strokeStyle = this.wire; ctx.lineWidth = this.px * 1.2; ctx.stroke(q); continue; }
      const d = -(nx * LIGHT[0] + ny * LIGHT[1]) * -1;
      ctx.fillStyle = css(tint(c, d > 0 ? d * (o.hi ?? 0.45) : d * (o.lo ?? 0.5)));
      ctx.fill(q);
      ctx.lineWidth = this.px * 0.7; ctx.strokeStyle = css(tint(c, -0.6), 0.5); ctx.stroke(q);
    }
  }

  /** floating bipyramid crystal (team-coloured facets with a glow) */
  crystal(cx, cy, r, h, col, o = {}) {
    const z0 = o.z0 || 0, n = o.n || 4, rot = o.rot ?? Math.PI / 4;
    const mid = z0 + h * (o.waist ?? 0.32);
    if (this.pass === 'shadow') {
      if (o.noShadow) return;
      const { ctx } = this;
      ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(cx + SHV[0] * mid * this.hs, cy + SHV[1] * mid * this.hs, r * 0.9, r * 0.7, 0, 0, TAU); ctx.fill();
      return;
    }
    if (this.pass === 'draw' && o.glow !== false) this.glow(cx, cy, mid, r * (o.glowR || 2.6), col, o.glowA ?? 0.5);
    // lower half: an inverted spire seen from above (draw as faces below the waist)
    this.spireDown(cx, cy, r, mid - z0, col, { z0: mid, n, rot });
    this.spire(cx, cy, r, z0 + h - mid, col, { z0: mid, n, rot, hi: 0.7, lo: 0.35, noShadow: true });
    if (this.pass === 'draw') this.glow(cx, cy, mid + (h * 0.3), r * 0.7, tint(col, 0.6), 0.8, true);
  }
  spireDown(cx, cy, r, h, col, o) {
    const { ctx, pass } = this;
    const n = o.n, rot = o.rot, z = o.z0;
    const base = [];
    for (let i = 0; i < n; i++) { const a = rot + (i / n) * TAU; base.push(cx + Math.cos(a) * r, this.Y(cy + Math.sin(a) * r, z)); }
    const tx = cx, ty = this.Y(cy, z - h);
    const c = rgbOf(col);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p1x = base[2 * i], p1y = base[2 * i + 1], p2x = base[2 * j], p2y = base[2 * j + 1];
      const cr = (p2x - p1x) * (ty - p1y) - (p2y - p1y) * (tx - p1x);
      if (cr < 0) continue;
      const q = pPoly([p1x, p1y, p2x, p2y, tx, ty]);
      if (pass === 'wire') { ctx.strokeStyle = this.wire; ctx.lineWidth = this.px * 1.2; ctx.stroke(q); continue; }
      const a = rot + ((i + 0.5) / n) * TAU;
      const d = -(Math.cos(a) * LIGHT[0] + Math.sin(a) * LIGHT[1]) * -1;
      ctx.fillStyle = css(tint(c, -0.25 + d * 0.25));
      ctx.fill(q);
      ctx.lineWidth = this.px * 0.7; ctx.strokeStyle = css(tint(c, -0.6), 0.5); ctx.stroke(q);
    }
  }

  // ---------------------------------------------------------------- details (draw pass only)
  get drawing() { return this.pass === 'draw'; }
  glow(x, y, z, r, col, a = 0.6, core = false) {
    if (!this.drawing) return;
    const { ctx } = this;
    const c = rgbOf(col), yy = this.Y(y, z);
    const g = ctx.createRadialGradient(x, yy, 0, x, yy, r);
    if (core) g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(core ? 0.3 : 0, css(c, a));
    g.addColorStop(1, css(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, yy, r, 0, TAU); ctx.fill();
  }
  /** flat shape lying on a surface at height z (pts in ground coordinates) */
  flat(pts, z, col, o = {}) {
    if (!this.drawing) return;
    const { ctx } = this;
    const q = [];
    for (let i = 0; i < pts.length; i += 2) q.push(pts[i], this.Y(pts[i + 1], z));
    const p = pPoly(q);
    ctx.fillStyle = typeof col === 'string' && col.startsWith('rgba') ? col : css(col, o.a ?? 1);
    ctx.fill(p);
    if (o.inset) { // recessed: dark top-left edge, light bottom-right edge
      ctx.save(); ctx.clip(p);
      ctx.lineWidth = this.px * 2.2;
      ctx.translate(this.px, this.px); ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke(p);
      ctx.translate(-2 * this.px, -2 * this.px); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.stroke(p);
      ctx.restore();
    }
    if (o.ol) { ctx.lineWidth = this.px * o.ol; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke(p); }
    return p;
  }
  rectOn(x, y, w, d, z, col, o) { return this.flat([x, y, x + w, y, x + w, y + d, x, y + d], z, col, o); }
  /** screen points of a ground outline lifted to height z */
  lift(pts, z) {
    const q = [];
    for (let i = 0; i < pts.length; i += 2) q.push(pts[i], this.Y(pts[i + 1], z));
    return q;
  }
  /**
   * smooth extrusion of a convex curved outline (dense pts): one wall band lit across its width and a bevelled roof.
   * Cheaper and rounder than prism() for many-sided shapes. o: {z0, roof, wall, lip, ol, cast, gloss, noShadow}
   */
  shell(pts, h, col, o = {}) {
    const { ctx, pass } = this;
    const z0 = o.z0 || 0, z1 = z0 + h, hs = this.hs;
    if (pass === 'shadow') {
      if (o.noShadow) return;
      const s = [];
      for (let i = 0; i < pts.length; i += 2) {
        s.push(pts[i] + SHV[0] * z0 * hs, pts[i + 1] + SHV[1] * z0 * hs);
        s.push(pts[i] + SHV[0] * z1 * hs, pts[i + 1] + SHV[1] * z1 * hs);
      }
      ctx.fillStyle = '#000';
      ctx.fill(pPoly(hull(s)));
      return;
    }
    const bot = this.lift(pts, z0), top = this.lift(pts, z1);
    if (pass === 'wire') {
      ctx.strokeStyle = this.wire; ctx.lineWidth = this.px * 1.2;
      ctx.stroke(pPoly(top));
      if (h > 0.05) ctx.stroke(pPoly(bot));
      return;
    }
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (let i = 0; i < top.length; i += 2) {
      minx = Math.min(minx, top[i]); maxx = Math.max(maxx, top[i]);
      miny = Math.min(miny, top[i + 1]); maxy = Math.max(maxy, bot[i + 1]);
    }
    if (z0 > 0 && o.cast !== false) {
      const s = [];
      for (let i = 0; i < pts.length; i += 2) s.push(bot[i], bot[i + 1], bot[i] + SHV[0] * h * hs, bot[i + 1] + SHV[1] * h * hs);
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fill(pPoly(hull(s))); ctx.restore();
    }
    const roofC = rgbOf(o.roof || col), wallC = rgbOf(o.wall || tint(col, -0.18));
    if (h > 0) {
      const sil = pPoly(hull(bot.concat(top)));
      const g = ctx.createLinearGradient(minx, 0, maxx, 0);
      g.addColorStop(0, css(tint(wallC, -0.08)));
      g.addColorStop(0.28, css(tint(wallC, 0.1)));
      g.addColorStop(0.7, css(tint(wallC, -0.3)));
      g.addColorStop(1, css(tint(wallC, -0.5)));
      ctx.fillStyle = g; ctx.fill(sil);
      ctx.lineWidth = this.px; ctx.strokeStyle = 'rgba(6,8,12,0.6)'; ctx.stroke(sil);
    }
    const rp = pPoly(top);
    const cx = (minx + maxx) / 2, r = Math.max(maxx - minx, maxy - miny) / 2;
    const g = ctx.createLinearGradient(minx, miny, maxx, maxy);
    g.addColorStop(0, css(tint(roofC, 0.12)));
    g.addColorStop(1, css(tint(roofC, -0.2)));
    ctx.fillStyle = g; ctx.fill(rp);
    if (o.gloss) {
      const hx = cx - r * 0.35, hy = miny + (maxy - miny) * 0.25;
      const gg = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 0.8);
      gg.addColorStop(0, `rgba(255,255,255,${o.gloss})`); gg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gg; ctx.fill(rp);
    }
    const lip = o.lip ?? 0.035;
    if (lip > 0) {
      // bevel: one stroke just inside the roof outline (the outline scaled in by lip/2; no clip, clips are slow in
      // software), light on the top-left rim and dark on the bottom-right
      const lg = ctx.createLinearGradient(minx, miny, maxx, maxy);
      lg.addColorStop(0, css(tint(roofC, 0.45), 0.9));
      lg.addColorStop(0.5, css(tint(roofC, 0.1), 0.3));
      lg.addColorStop(1, css(tint(roofC, -0.5), 0.8));
      let tmax = -1e9;
      for (let i = 1; i < top.length; i += 2) tmax = Math.max(tmax, top[i]);
      const cy = (miny + tmax) / 2, hw = (maxx - minx) / 2, hh = Math.max(lip, (tmax - miny) / 2);
      ctx.save();
      ctx.translate(cx, cy); ctx.scale(Math.max(0.1, 1 - lip / 2 / hw), Math.max(0.1, 1 - lip / 2 / hh)); ctx.translate(-cx, -cy);
      ctx.lineWidth = lip; ctx.strokeStyle = lg; ctx.stroke(rp);
      ctx.restore();
    }
    if (o.ol !== 0) { ctx.lineWidth = this.px * (o.ol || 1); ctx.strokeStyle = 'rgba(6,8,12,0.6)'; ctx.stroke(rp); }
    return rp;
  }
  /** open or closed polyline of ground points at height z (screen path) */
  path(pts, z, closed = false) {
    const p = new Path2D();
    for (let i = 0; i < pts.length; i += 2) p[i ? 'lineTo' : 'moveTo'](pts[i], this.Y(pts[i + 1], z));
    if (closed) p.closePath();
    return p;
  }
  /** glowing energy line: wide faint halo, coloured body, pale core */
  energy(p, w, col, a = 1) {
    if (!this.drawing) return;
    const { ctx } = this;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = w * 3.2; ctx.strokeStyle = css(col, 0.18 * a); ctx.stroke(p);
    ctx.lineWidth = w; ctx.strokeStyle = css(col, 0.95 * a); ctx.stroke(p);
    ctx.lineWidth = w * 0.35; ctx.strokeStyle = css(tint(col, 0.75), 0.9 * a); ctx.stroke(p);
  }
  /** thin metal trim along a path: dark groove below a bright line */
  trim(p, w, col) {
    if (!this.drawing) return;
    const { ctx } = this;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = w * 1.9; ctx.strokeStyle = 'rgba(8,10,18,0.55)'; ctx.stroke(p);
    ctx.lineWidth = w; ctx.strokeStyle = css(col); ctx.stroke(p);
  }
  /** rectangle painted on a south wall at ground line yS, from height za to zb */
  onWall(x, w, yS, za, zb, col, o = {}) {
    if (!this.drawing) return;
    const { ctx } = this;
    const y1 = this.Y(yS, zb), y0 = this.Y(yS, za);
    ctx.fillStyle = css(col, o.a ?? 1);
    ctx.fillRect(x, y1, w, y0 - y1);
    if (o.glass) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x, y1, w, (y0 - y1) * 0.3);
    }
    if (o.ol !== 0) { ctx.lineWidth = this.px * 0.8; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.strokeRect(x, y1, w, y0 - y1); }
  }
  line(pts, z, w, col, a = 1) {
    if (!this.drawing) return;
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) ctx[i ? 'lineTo' : 'moveTo'](pts[i], this.Y(pts[i + 1], z));
    ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = css(col, a);
    ctx.stroke();
  }
  /** pipe between two 3D points */
  pipe(x1, y1, z1, x2, y2, z2, w, col) {
    if (this.pass === 'wire') return;
    const { ctx } = this;
    if (this.pass === 'shadow') {
      ctx.strokeStyle = '#000'; ctx.lineWidth = w; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1 + SHV[0] * z1 * this.hs, y1 + SHV[1] * z1 * this.hs); ctx.lineTo(x2 + SHV[0] * z2 * this.hs, y2 + SHV[1] * z2 * this.hs); ctx.stroke();
      return;
    }
    const a = [x1, this.Y(y1, z1)], b = [x2, this.Y(y2, z2)];
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b);
    ctx.lineWidth = w + this.px * 1.5; ctx.strokeStyle = 'rgba(6,8,10,0.6)'; ctx.stroke();
    ctx.lineWidth = w; ctx.strokeStyle = css(tint(col, -0.3)); ctx.stroke();
    ctx.save(); ctx.translate(-w * 0.15, -w * 0.2);
    ctx.lineWidth = w * 0.4; ctx.strokeStyle = css(tint(col, 0.3)); ctx.stroke();
    ctx.restore();
  }
  /**
   * a tapering pipe through 3D points [[x, y, z, w], ...] (each segment as wide as its first point): outline, body and
   * highlight are drawn for the whole run in turn, so the joints show no seams (roots, tendrils)
   */
  taper(pts, col) {
    if (this.pass === 'wire') return;
    const { ctx } = this;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const seg = (i, dx = 0, dy = 0) => {
      const [x1, y1, z1] = pts[i], [x2, y2, z2] = pts[i + 1];
      ctx.beginPath();
      if (this.pass === 'shadow') { ctx.moveTo(x1 + SHV[0] * z1 * this.hs, y1 + SHV[1] * z1 * this.hs); ctx.lineTo(x2 + SHV[0] * z2 * this.hs, y2 + SHV[1] * z2 * this.hs); }
      else { ctx.moveTo(x1 + dx, this.Y(y1, z1) + dy); ctx.lineTo(x2 + dx, this.Y(y2, z2) + dy); }
    };
    if (this.pass === 'shadow') {
      ctx.strokeStyle = '#000';
      for (let i = 0; i < pts.length - 1; i++) { seg(i); ctx.lineWidth = pts[i][3]; ctx.stroke(); }
      return;
    }
    const n = pts.length - 1, body = css(tint(col, -0.3)), hi = css(tint(col, 0.3));
    for (let i = 0; i < n; i++) { seg(i); ctx.lineWidth = pts[i][3] + this.px * 1.5; ctx.strokeStyle = 'rgba(6,8,10,0.6)'; ctx.stroke(); }
    for (let i = 0; i < n; i++) { seg(i); ctx.lineWidth = pts[i][3]; ctx.strokeStyle = body; ctx.stroke(); }
    for (let i = 0; i < n; i++) { const w = pts[i][3]; seg(i, -w * 0.15, -w * 0.2); ctx.lineWidth = w * 0.4; ctx.strokeStyle = hi; ctx.stroke(); }
  }
  rivets(pts, z, r = 0.03) {
    if (!this.drawing) return;
    const { ctx } = this;
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], y = this.Y(pts[i + 1], z);
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.arc(x + r * 0.3, y + r * 0.3, r, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.arc(x - r * 0.2, y - r * 0.2, r * 0.7, 0, TAU); ctx.fill();
    }
  }
  /** hazard stripes on a flat rect at height z */
  hazard(x, y, w, d, z, s = 0.12, a = this.hazardCol || '#f2a51f', b = '#22262b') {
    if (!this.drawing) return;
    const { ctx } = this;
    const p = this.flat([x, y, x + w, y, x + w, y + d, x, y + d], z, a);
    ctx.save(); ctx.clip(p);
    ctx.fillStyle = css(b);
    const y0 = this.Y(y, z), y1 = this.Y(y + d, z);
    for (let xx = x - (y1 - y0); xx < x + w; xx += s * 2) {
      ctx.beginPath(); ctx.moveTo(xx, y1); ctx.lineTo(xx + s, y1); ctx.lineTo(xx + s + (y1 - y0), y0); ctx.lineTo(xx + (y1 - y0), y0); ctx.fill();
    }
    ctx.restore();
    ctx.lineWidth = this.px * 0.8; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke(p);
  }
  /** hazard stripes on a south wall */
  hazardWall(x, w, yS, za, zb, s = 0.1) {
    if (!this.drawing) return;
    const { ctx } = this;
    const y1 = this.Y(yS, zb), y0 = this.Y(yS, za);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y1, w, y0 - y1); ctx.clip();
    ctx.fillStyle = this.hazardCol || '#f2a51f'; ctx.fillRect(x, y1, w, y0 - y1);
    ctx.fillStyle = '#22262b';
    const hgt = y0 - y1;
    for (let xx = x - hgt; xx < x + w; xx += s * 2) { ctx.beginPath(); ctx.moveTo(xx, y0); ctx.lineTo(xx + s, y0); ctx.lineTo(xx + s + hgt, y1); ctx.lineTo(xx + hgt, y1); ctx.fill(); }
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x, y1 + hgt * 0.6, w, hgt * 0.4);
    ctx.restore();
  }
  /** organic mound: a blob outline rising in soft contour layers to height h. o: {z0, gloss, seed} */
  mound(pts, h, col, o = {}) {
    const { ctx, pass } = this;
    const z0 = o.z0 || 0, hs = this.hs;
    let cx = 0, cy = 0;
    const n = pts.length / 2;
    for (let i = 0; i < pts.length; i += 2) { cx += pts[i]; cy += pts[i + 1]; }
    cx /= n; cy /= n;
    const layer = (k, z) => {
      const q = [];
      for (let i = 0; i < pts.length; i += 2) q.push(cx + (pts[i] - cx) * k, this.Y(cy + (pts[i + 1] - cy) * k, z));
      return q;
    };
    if (pass === 'shadow') {
      if (o.noShadow) return;
      const s = [];
      for (let i = 0; i < pts.length; i += 2) { s.push(pts[i], pts[i + 1]); s.push(pts[i] + SHV[0] * h * hs * 0.75, pts[i + 1] + SHV[1] * h * hs * 0.75); }
      ctx.fillStyle = '#000'; ctx.fill(pPoly(hull(s)));
      return;
    }
    const outer = pBlob(layer(1, z0));
    // silhouette: base outline plus a lifted, shrunken top
    const top = layer(o.top ?? 0.62, z0 + h);
    const sil = new Path2D();
    sil.addPath(outer);
    sil.addPath(pBlob(layer(0.84, z0 + h * 0.6)));
    sil.addPath(pBlob(top));
    if (pass === 'wire') { ctx.strokeStyle = this.wire; ctx.lineWidth = this.px * 1.2; ctx.stroke(outer); ctx.stroke(pBlob(top)); return; }
    const c = rgbOf(col);
    if (z0 > 0 && o.cast !== false) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.translate(SHV[0] * h * hs * 0.5, SHV[1] * h * hs * 0.5); ctx.fill(outer); ctx.restore();
    }
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (let i = 0; i < pts.length; i += 2) { minx = Math.min(minx, pts[i]); maxx = Math.max(maxx, pts[i]); miny = Math.min(miny, pts[i + 1]); maxy = Math.max(maxy, pts[i + 1]); }
    const r = Math.max(maxx - minx, maxy - miny) / 2;
    const ty = this.Y(cy, z0 + h);
    const g = ctx.createRadialGradient(cx - r * 0.3, ty - r * 0.25, r * 0.05, cx, this.Y(cy, z0 + h * 0.4), r * 1.15);
    g.addColorStop(0, css(tint(c, o.hi ?? 0.35)));
    g.addColorStop(0.5, css(c));
    g.addColorStop(1, css(tint(c, -(o.lo ?? 0.6))));
    ctx.fillStyle = g;
    ctx.fill(sil, 'nonzero');
    if (o.gloss) {
      const gg = ctx.createRadialGradient(cx - r * 0.3, ty - r * 0.2, 0, cx - r * 0.3, ty - r * 0.2, r * 0.6);
      gg.addColorStop(0, `rgba(255,255,255,${o.gloss})`);
      gg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gg; ctx.fill(sil);
    }
    if (o.ol !== 0) { ctx.lineWidth = this.px; ctx.strokeStyle = 'rgba(6,8,10,0.5)'; ctx.stroke(outer); }
    return { cx, cy, top: z0 + h };
  }
  /** soft organic blob on the ground or at height (creep mats, flesh) */
  blob(cx, cy, rx, ry, z, col, seed, o = {}) {
    const n = o.n || 12, jit = o.jit ?? 0.18;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, k = 1 - jit + hash(seed, i, 3) * jit * 2;
      pts.push(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k);
    }
    return pts;
  }
}
export { hash, mixc, tint, css, rgbOf };

/** superellipse outline (e = 2 ellipse, larger = squarer), `segs` points, optional rotation */
export function sEll(cx, cy, rx, ry, e = 2, segs = 32, rot = 0) {
  const pts = [], k = 2 / e, c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * TAU, ca = Math.cos(a), sa = Math.sin(a);
    const x = Math.sign(ca) * Math.abs(ca) ** k * rx, y = Math.sign(sa) * Math.abs(sa) ** k * ry;
    pts.push(cx + x * c - y * s, cy + x * s + y * c);
  }
  return pts;
}
/** pointed lens (vesica) from (x0,y0) to (x1,y1), half width w; `b` > 0 pushes the widest point toward the end */
export function lens(x0, y0, x1, y1, w, segs = 8, b = 0) {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
  const pts = [];
  for (let side = 1; side >= -1; side -= 2) {
    for (let i = 0; i <= segs; i++) {
      const t = side > 0 ? i / segs : 1 - i / segs;
      if (side < 0 && (i === 0 || i === segs)) continue;
      const tt = Math.min(1, Math.max(0, t + b * t * (1 - t)));
      const q = Math.sin(Math.PI * tt) * w * side;
      pts.push(x0 + dx * t + nx * q, y0 + dy * t + ny * q);
    }
  }
  return pts;
}
