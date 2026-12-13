// Effects from simulation events: shots, projectiles, explosions, rings, click markers, scorch decals.
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { hash2 } from './terrain.js';

export class Effects {
  constructor() {
    this.fx = [];
    this.decals = [];
    this.facing = null; // Map id -> angle, shared with the renderer (units turn toward what they shoot)
    this.game = null; // read-only access to the live game (e.g. is the shot's target shielded?)
  }
  reset() { this.fx = []; this.decals = []; }

  addEvents(events, isVisible, now) {
    for (const ev of events) {
      if (ev.k === 'shot') {
        if (!isVisible(ev.x, ev.y) && !isVisible(ev.tx, ev.ty)) continue;
        this.facing && this.facing.set(ev.id, Math.atan2(ev.ty - ev.y, ev.tx - ev.x));
        const dur = ev.fx === 'shell' ? 380 : ev.fx === 'spit' ? 260 : ev.fx === 'beam' || ev.fx === 'arc' ? 180 : ev.fx === 'bite' ? 160 : 110;
        this.fx.push({ k: ev.fx, x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, t0: now, dur, owner: ev.owner, splash: ev.splash, seed: Math.random() });
      } else if (ev.k === 'death') {
        if (!isVisible(ev.x, ev.y)) continue;
        const big = ev.building ? 2.2 : (TYPES[ev.t].radius || 80) / 90;
        const fac = TYPES[ev.t].faction;
        this.fx.push({ k: 'boom', x: ev.x, y: ev.y, t0: now, dur: ev.building ? 900 : 500, big, fac, parts: makeParts(ev.building ? 26 : 10) });
        if (ev.building || big > 1.3) this.decals.push({ x: ev.x, y: ev.y, r: big * 0.6, t0: now });
        if (this.decals.length > 60) this.decals.shift();
      } else if (ev.k === 'built' || ev.k === 'trained') {
        if (!isVisible(ev.x, ev.y)) continue;
        this.fx.push({ k: 'ring', x: ev.x, y: ev.y, t0: now, dur: 500, r: ev.k === 'built' ? 2.2 : 0.8 });
      } else if (ev.k === 'click') {
        this.fx.push({ k: 'click', x: ev.x, y: ev.y, t0: now, dur: 420, color: ev.color });
      }
    }
    if (this.fx.length > 900) this.fx.splice(0, this.fx.length - 900);
  }

  /** scorch marks etc. under everything (after terrain) */
  drawDecals(ctx, S, Sy, z, now) {
    for (const d of this.decals) {
      const age = (now - d.t0) / 30000;
      if (age > 1) continue;
      ctx.globalAlpha = 0.45 * (1 - age);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(S(d.x), Sy(d.y), d.r * z * 1.2, d.r * z * 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** airPass false: ground effects (after ground entities); true: explosions, rings, clicks (top) */
  draw(ctx, S, Sy, z, now, airPass, players) {
    for (const f of this.fx) {
      const t = (now - f.t0) / f.dur;
      if (t < 0 || t > 1) continue;
      const x0 = S(f.x), y0 = Sy(f.y), x1 = S(f.tx), y1 = Sy(f.ty);
      if (airPass) {
        if (f.k === 'boom') drawBoom(ctx, f, x0, y0, z, t);
        if (f.k === 'ring') {
          ctx.strokeStyle = `rgba(200,255,220,${1 - t})`;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x0, y0, f.r * z * (0.4 + t * 0.8), 0, Math.PI * 2); ctx.stroke();
        }
        if (f.k === 'click') {
          ctx.strokeStyle = f.color || '#5dff86';
          ctx.globalAlpha = 1 - t;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(x0, y0, z * 0.5 * (1 - t * 0.6), z * 0.3 * (1 - t * 0.6), 0, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        continue;
      }
      const col = (players && players[f.owner] ? players[f.owner].color : '#fff');
      switch (f.k) {
        case 'bullet': {
          const k = Math.min(1, t * 1.6);
          ctx.strokeStyle = '#fff3b0';
          ctx.lineWidth = 2;
          ctx.globalAlpha = 1 - t;
          ctx.beginPath();
          ctx.moveTo(x0 + (x1 - x0) * Math.max(0, k - 0.35), y0 + (y1 - y0) * Math.max(0, k - 0.35));
          ctx.lineTo(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k);
          ctx.stroke();
          ctx.fillStyle = '#ffe680';
          if (t < 0.3) { ctx.beginPath(); ctx.arc(x0, y0, z * 0.12, 0, Math.PI * 2); ctx.fill(); }
          ctx.globalAlpha = 1;
          break;
        }
        case 'cannon': {
          ctx.strokeStyle = '#ffcf6a'; ctx.lineWidth = 3.5; ctx.globalAlpha = 1 - t;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          ctx.fillStyle = '#fff1c0';
          ctx.beginPath(); ctx.arc(x1, y1, z * 0.35 * (1 - t), 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
          break;
        }
        case 'shell':
        case 'spit': {
          const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * z * (f.k === 'shell' ? 1.4 : 0.6);
          ctx.fillStyle = f.k === 'shell' ? '#3a3a3a' : '#9dff4a';
          ctx.beginPath(); ctx.arc(px, py, z * (f.k === 'shell' ? 0.13 : 0.12), 0, Math.PI * 2); ctx.fill();
          if (t > 0.85) {
            ctx.fillStyle = f.k === 'shell' ? 'rgba(255,170,60,0.8)' : 'rgba(150,255,80,0.7)';
            const rr = (f.splash ? f.splash / TILE : 0.35) * z * (t - 0.85) * 6;
            ctx.beginPath(); ctx.arc(x1, y1, rr, 0, Math.PI * 2); ctx.fill();
          }
          break;
        }
        case 'beam': {
          ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.globalAlpha = (1 - t) * 0.5;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          ctx.strokeStyle = '#eaffff'; ctx.lineWidth = 1.5; ctx.globalAlpha = 1 - t;
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'arc': {
          ctx.strokeStyle = '#b8f4ff'; ctx.lineWidth = 2; ctx.globalAlpha = 1 - t;
          ctx.beginPath(); ctx.moveTo(x0, y0);
          for (let i = 1; i < 6; i++) {
            const k = i / 6;
            ctx.lineTo(x0 + (x1 - x0) * k + (hash2(i, f.seed * 1000 | 0, 1) - 0.5) * z * 0.6, y0 + (y1 - y0) * k + (hash2(i, f.seed * 1000 | 0, 2) - 0.5) * z * 0.6);
          }
          ctx.lineTo(x1, y1); ctx.stroke();
          ctx.beginPath(); ctx.arc(x1, y1, (f.splash / TILE) * z * t, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'bite': {
          ctx.strokeStyle = '#ffd0d0'; ctx.lineWidth = 2; ctx.globalAlpha = 1 - t;
          for (let i = -1; i <= 1; i++) {
            ctx.beginPath();
            ctx.moveTo(x1 - z * 0.25 + i * 4, y1 - z * 0.25);
            ctx.lineTo(x1 + z * 0.25 + i * 4, y1 + z * 0.25);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          break;
        }
        default:
      }
    }
  }

  /** list: visible ground entities as [e, worldX, worldY] (interpolated); called after ground entities and effects */
  drawAmbient(ctx, list, S, Sy, z, now) {}

  expire(now) { this.fx = this.fx.filter((f) => now - f.t0 < f.dur); }
}

function makeParts(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push([Math.random() * Math.PI * 2, 0.4 + Math.random(), Math.random()]);
  return out;
}

function drawBoom(ctx, f, x, y, z, t) {
  const r = f.big * z;
  const fac = f.fac;
  const core = fac === 'thorn' ? '160,255,90' : fac === 'lumen' ? '160,230,255' : '255,190,80';
  ctx.fillStyle = `rgba(${core},${(1 - t) * 0.8})`;
  ctx.beginPath(); ctx.arc(x, y, r * (0.3 + t * 0.9), 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 0.9 - t * 3)})`;
  ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `rgba(${fac === 'forge' ? '60,50,45' : core},${(1 - t) * 0.9})`;
  for (const [a, s, k] of f.parts) {
    const d = r * s * t * 1.6;
    ctx.fillRect(x + Math.cos(a) * d - 2, y + Math.sin(a) * d - 2 - Math.sin(t * Math.PI) * r * k * 0.6, 3 + k * 3, 3 + k * 3);
  }
  if (t < 0.6) {
    ctx.fillStyle = `rgba(30,30,30,${0.35 * (1 - t)})`;
    ctx.beginPath(); ctx.arc(x + r * 0.2, y - r * t, r * (0.4 + t), 0, Math.PI * 2); ctx.fill();
  }
}
