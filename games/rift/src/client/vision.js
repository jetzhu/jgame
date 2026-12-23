// Fog of war for the local player's team: visible / explored tiles, memory of enemy structures, fog drawing.
// Client-side only (not part of the deterministic simulation).
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { inCircle } from '../sim/gov.js'; // the fog formula lives in the sim (a base's area, docs/AUTOMATION.md 5.1)

const circles = new Map();
function circle(r) {
  if (!circles.has(r)) {
    const out = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (inCircle(dx, dy, r)) out.push(dx, dy);
    circles.set(r, out);
  }
  return circles.get(r);
}

export class Vision {
  /** seats: Set of seats whose vision we share (our team). Empty set + all=true for spectators. */
  constructor(game, seats, all = false) {
    const { w, h } = game.map;
    this.w = w; this.h = h;
    this.seats = seats;
    this.all = all;
    this.vis = new Uint8Array(w * h);
    this.explored = new Uint8Array(w * h);
    this.memory = new Map(); // enemy structure id -> {t, x, y, owner}
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.cctx = this.canvas.getContext('2d');
    this.img = this.cctx.createImageData(w, h);
    this.dirty = true;
  }

  update(game) {
    const { w, h, vis, explored } = this;
    vis.fill(0);
    for (const e of game.ents) {
      if (e.dead || e.owner < 0 || !this.seats.has(e.owner)) continue;
      const T = e.T || TYPES[e.t]; // sight with the owner's research (docs/ADVANCED.md 3.1)
      if (T.kind === 'building' && !e.done && T.sight > 4) {
        this.reveal(e.x, e.y, 4);
        continue;
      }
      this.reveal(e.x, e.y, T.sight);
    }
    // memory of enemy structures
    for (const e of game.ents) {
      if (e.dead || e.owner < 0 || this.seats.has(e.owner) || TYPES[e.t].kind !== 'building') continue;
      if (this.visibleAt(e.x, e.y)) this.memory.set(e.id, { t: e.t, x: e.x, y: e.y, owner: e.owner });
    }
    for (const [id, m] of this.memory) {
      if (!this.visibleAt(m.x, m.y)) continue;
      const e = game.byId.get(id);
      if (!e || e.dead) this.memory.delete(id);
    }
    // fog image: 0 = clear, 150 = explored, 250 = unexplored; a 3x3 blur of the alpha softens the edges,
    // so after the bilinear upscale sight reads as round soft circles instead of tile steps
    const d = this.img.data;
    const a = this.alpha || (this.alpha = new Uint8Array(w * h));
    for (let i = 0; i < w * h; i++) a[i] = vis[i] ? 0 : explored[i] ? 150 : 250;
    for (let y = 0; y < h; y++) {
      const y0 = y > 0 ? y - 1 : y, y1 = y < h - 1 ? y + 1 : y;
      for (let x = 0; x < w; x++) {
        const x0 = x > 0 ? x - 1 : x, x1 = x < w - 1 ? x + 1 : x;
        // centre weighted 4, edges 2, corners 1 (sum 16)
        const s = a[y0 * w + x0] + a[y0 * w + x1] + a[y1 * w + x0] + a[y1 * w + x1]
          + 2 * (a[y0 * w + x] + a[y1 * w + x] + a[y * w + x0] + a[y * w + x1]) + 4 * a[y * w + x];
        const i = (y * w + x) * 4;
        d[i] = 4; d[i + 1] = 7; d[i + 2] = 12;
        d[i + 3] = s >> 4;
      }
    }
    this.cctx.putImageData(this.img, 0, 0);
  }

  reveal(x, y, r) {
    const { w, h, vis, explored } = this;
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    const c = circle(r);
    for (let i = 0; i < c.length; i += 2) {
      const nx = tx + c[i], ny = ty + c[i + 1];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const k = ny * w + nx;
      vis[k] = 1; explored[k] = 1;
    }
  }

  visibleAt(x, y) {
    if (this.all) return true;
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return false;
    return this.vis[ty * this.w + tx] === 1;
  }
  exploredAt(x, y) {
    if (this.all) return true;
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return false;
    return this.explored[ty * this.w + tx] === 1;
  }
  tileVisible(tx, ty) {
    return this.all || (tx >= 0 && ty >= 0 && tx < this.w && ty < this.h && this.vis[ty * this.w + tx] === 1);
  }

  drawFog(ctx, cx, cy, z, W, H) {
    if (this.all) return;
    ctx.imageSmoothingEnabled = true;
    // only the visible part of the fog image, scaled up (much cheaper than scaling the whole map off screen)
    const sx = Math.max(0, Math.floor(cx) - 1), sy = Math.max(0, Math.floor(cy) - 1);
    const sw = Math.min(this.w - sx, Math.ceil(W / z) + 3), sh = Math.min(this.h - sy, Math.ceil(H / z) + 3);
    if (sw <= 0 || sh <= 0) return;
    ctx.drawImage(this.canvas, sx, sy, sw, sh, (sx - cx) * z, (sy - cy) * z, sw * z, sh * z);
  }
}
