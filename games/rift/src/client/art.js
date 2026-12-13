// Unit, structure and resource art (original designs), plus HUD icons. Pure drawing: reads entities, never mutates.
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { hash2, rgb, mix, hexToRgb, shade } from './terrain.js';
export { shade };

/** ore node or flux vent centred at screen (x, y) */
export function drawResource(ctx, e, x, y, z, now) {
  if (e.t === 'ore') {
    const amt = e.amount / 1500;
    const n = 3 + Math.round(amt * 3);
    for (let i = 0; i < n; i++) {
      const a = hash2(e.id, i, 1) * Math.PI * 2, r = hash2(e.id, i, 2) * 0.28 * z;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * 0.7;
      const s = (0.22 + hash2(e.id, i, 3) * 0.16) * z;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(px + s * 0.3, py + s * 0.5, s, s * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#9a5a1e';
      poly(ctx, px, py, s, 5, hash2(e.id, i, 4) * 3);
      ctx.fill();
      ctx.fillStyle = '#f0a03a';
      poly(ctx, px - s * 0.15, py - s * 0.2, s * 0.6, 5, hash2(e.id, i, 5) * 3);
      ctx.fill();
      ctx.fillStyle = '#ffe08a';
      ctx.fillRect(px - s * 0.3, py - s * 0.45, s * 0.25, s * 0.18);
    }
  } else {
    // flux vent: dark crater with green glow and drifting vapour
    ctx.fillStyle = '#1c2a1e';
    ctx.beginPath(); ctx.ellipse(x, y, z * 0.95, z * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0d150f'; ctx.lineWidth = z * 0.12; ctx.stroke();
    if (!e.link) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, z * 0.7);
      g.addColorStop(0, e.amount > 0 ? 'rgba(120,255,140,0.95)' : 'rgba(60,80,60,0.5)');
      g.addColorStop(1, 'rgba(40,120,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, y, z * 0.7, z * 0.55, 0, 0, Math.PI * 2); ctx.fill();
      if (e.amount > 0) {
        for (let i = 0; i < 3; i++) {
          const t = ((now / 1600 + i / 3 + hash2(e.id, i, 1)) % 1);
          ctx.globalAlpha = 0.35 * (1 - t);
          ctx.fillStyle = '#9dffb0';
          ctx.beginPath(); ctx.arc(x + Math.sin(t * 5 + i) * z * 0.2, y - t * z * 1.4, z * (0.15 + t * 0.3), 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
  }
}

/** structure centred at screen (x, y); e may be a fake {t,done,owner,hp,prog,queue,x,y} (ghost, fog memory) */
export function drawBuilding(ctx, e, x, y, z, color, T, now) {
  const fac = T.faction;
  const w = T.size[0] * z, h = T.size[1] * z;
  const done = e.done;
  const p = done ? 1 : e.prog / T.time;
  ctx.save();
  ctx.translate(x, y);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(-w / 2 + z * 0.15, -h / 2 + z * 0.25, w, h);
  if (!done) ctx.globalAlpha *= 0.55 + 0.45 * p;
  if (fac === 'forge') drawForgeBuilding(ctx, T, w, h, z, color, e, now);
  else if (fac === 'thorn') drawThornBuilding(ctx, T, w, h, z, color, e, now);
  else drawLumenBuilding(ctx, T, w, h, z, color, e, now);
  if (!done) {
    // construction scaffold
    ctx.globalAlpha = 1;
    ctx.strokeStyle = fac === 'lumen' ? 'rgba(160,240,255,0.8)' : fac === 'thorn' ? 'rgba(170,230,120,0.7)' : 'rgba(255,210,90,0.8)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-w / 2, -h / 2, w, h * (1 - p));
  }
  // production indicator
  if (done && e.queue && e.queue.length) {
    const q = TYPES[e.queue[0]];
    const f = e.qprog / q.time;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w / 2 - z * 0.35, -h / 2 + z * 0.35, z * 0.22, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function poly(ctx, x, y, r, n, rot = 0, squash = 1) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * squash;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

// ================================================================== unit art (original vector designs)
export function drawUnit(ctx, e, T, x, y, z, color, ang, now, moving) {
  const r = (T.radius / TILE) * z;
  ctx.save();
  ctx.translate(x, y);
  if (!T.air) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(r * 0.15, r * 0.3, r * 1.05, r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
  }
  const bob = moving ? Math.sin(now / 90 + e.id) : 0;
  const fn = UNIT_ART[e.t];
  if (fn) fn(ctx, r, color, ang, now, bob, e, z);
  else { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); }
  // carried resource
  if (e.carry) {
    ctx.fillStyle = e.carryKind === 1 ? '#f0a03a' : '#7dff8e';
    ctx.beginPath(); ctx.arc(-Math.cos(ang) * r * 0.9, -Math.sin(ang) * r * 0.9, r * 0.38, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

const UNIT_ART = {
  // ---------- Forge Union: angular plates, hazard yellow, steel ----------
  f_worker(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    ctx.fillStyle = '#555c66'; ctx.fillRect(-r * 0.9, -r * 0.75, r * 1.5, r * 1.5);
    ctx.fillStyle = c; ctx.fillRect(-r * 0.7, -r * 0.55, r * 1.1, r * 1.1);
    ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.arc(r * 0.05, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c8ccd2'; ctx.lineWidth = r * 0.25;
    ctx.beginPath(); ctx.moveTo(r * 0.3, r * 0.5); ctx.lineTo(r * 1.2, r * (0.5 + bob * 0.1)); ctx.stroke();
  },
  f_rifle(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    ctx.fillStyle = '#3d434b'; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.8, r, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 0.6, r * 0.82, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.arc(r * 0.1, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#20252b'; ctx.fillRect(r * 0.2, r * 0.25, r * 1.25, r * 0.22);
  },
  f_gren(ctx, r, c, ang) {
    ctx.rotate(ang);
    ctx.fillStyle = '#3d434b'; ctx.fillRect(-r * 0.8, -r * 0.9, r * 1.5, r * 1.8);
    ctx.fillStyle = c; ctx.fillRect(-r * 0.62, -r * 0.72, r * 1.15, r * 1.44);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(-r * 0.62, -r * 0.1, r * 1.15, r * 0.2);
    ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(r * 0.1, -r * 0.62, r * 1.2, r * 0.42);
  },
  f_walker(ctx, r, c, ang, now, bob) {
    // legs
    ctx.save(); ctx.rotate(ang);
    ctx.strokeStyle = '#2a2f36'; ctx.lineWidth = r * 0.28;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(0, s * r * 0.4); ctx.lineTo(r * 0.55 * bob * s, s * r * 1.0); ctx.stroke();
    }
    ctx.fillStyle = '#4a515b'; poly(ctx, 0, 0, r * 0.95, 6, Math.PI / 6); ctx.fill();
    ctx.fillStyle = c; poly(ctx, 0, 0, r * 0.72, 6, Math.PI / 6); ctx.fill();
    ctx.fillStyle = '#ffd23a';
    ctx.fillRect(-r * 0.7, -r * 0.08, r * 0.3, r * 0.16);
    ctx.fillStyle = '#b8c0ca'; ctx.fillRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);
    ctx.fillStyle = '#1e2329'; ctx.fillRect(r * 0.2, -r * 0.14, r * 1.35, r * 0.28);
    ctx.restore();
  },
  f_hawk(ctx, r, c, ang, now) {
    ctx.rotate(ang);
    ctx.fillStyle = '#4a515b';
    ctx.beginPath(); ctx.moveTo(r * 1.1, 0); ctx.lineTo(-r * 0.6, -r * 0.55); ctx.lineTo(-r * 1.2, -r * 0.2); ctx.lineTo(-r * 1.2, r * 0.2); ctx.lineTo(-r * 0.6, r * 0.55); ctx.closePath(); ctx.fill();
    ctx.fillStyle = c; ctx.fillRect(-r * 0.5, -r * 0.3, r * 1.0, r * 0.6);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(r * 0.4, -r * 0.12, r * 0.4, r * 0.24);
    ctx.strokeStyle = 'rgba(220,230,240,0.6)'; ctx.lineWidth = r * 0.12;
    const a = now / 40;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3); ctx.lineTo(-Math.cos(a) * r * 1.3, -Math.sin(a) * r * 1.3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(Math.cos(a + 1.57) * r * 1.3, Math.sin(a + 1.57) * r * 1.3); ctx.lineTo(-Math.cos(a + 1.57) * r * 1.3, -Math.sin(a + 1.57) * r * 1.3); ctx.stroke();
  },
  // ---------- Thornkin: round bodies, spikes, organic greens ----------
  t_worker(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    for (let i = 2; i >= 0; i--) {
      ctx.fillStyle = i === 0 ? c : '#6b5a3a';
      ctx.beginPath(); ctx.arc(-i * r * 0.55 + bob * 0.08 * r * i, 0, r * (0.62 - i * 0.1), 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#e8f0a0'; ctx.beginPath(); ctx.arc(r * 0.35, -r * 0.2, r * 0.12, 0, Math.PI * 2); ctx.arc(r * 0.35, r * 0.2, r * 0.12, 0, Math.PI * 2); ctx.fill();
  },
  t_skitter(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    ctx.strokeStyle = '#3d3020'; ctx.lineWidth = r * 0.16;
    for (let i = -1; i <= 1; i++) for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(i * r * 0.35, 0); ctx.lineTo(i * r * 0.35 + bob * r * 0.2 * s, s * r * 1.05); ctx.stroke();
    }
    ctx.fillStyle = '#5c4a2c'; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.95, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 0.6, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e6e0c8';
    ctx.beginPath(); ctx.moveTo(r * 0.8, -r * 0.25); ctx.lineTo(r * 1.35, -r * 0.4); ctx.lineTo(r * 0.85, -r * 0.05); ctx.fill();
    ctx.beginPath(); ctx.moveTo(r * 0.8, r * 0.25); ctx.lineTo(r * 1.35, r * 0.4); ctx.lineTo(r * 0.85, r * 0.05); ctx.fill();
  },
  t_spitter(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    ctx.fillStyle = '#4e5a2a'; ctx.beginPath(); ctx.arc(-r * 0.25, 0, r * 0.85, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#a6e04a'; ctx.beginPath(); ctx.arc(-r * 0.4, 0, r * 0.5 + bob * r * 0.04, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(r * 0.45, 0, r * 0.5, r * 0.38, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#20250f'; ctx.beginPath(); ctx.arc(r * 0.9, 0, r * 0.14, 0, Math.PI * 2); ctx.fill();
    spikes(ctx, -r * 0.25, 0, r * 0.85, 7, '#d8d0a8', r * 0.3);
  },
  t_ravager(ctx, r, c, ang, now, bob) {
    ctx.rotate(ang);
    spikes(ctx, 0, 0, r * 0.95, 11, '#e6dcb8', r * 0.35);
    ctx.fillStyle = '#4a3a24'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 0.72, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6b5434'; ctx.beginPath(); ctx.arc(r * 0.6, 0, r * 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#efe6c8'; ctx.lineWidth = r * 0.16;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(r * 0.7, s * r * 0.3); ctx.quadraticCurveTo(r * 1.4, s * r * (0.7 + bob * 0.15), r * 1.25, s * r * 0.05); ctx.stroke();
    }
  },
  t_wasp(ctx, r, c, ang, now) {
    ctx.rotate(ang);
    const flap = Math.sin(now / 30) * 0.35;
    ctx.fillStyle = 'rgba(220,255,200,0.45)';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(0, s * r * 0.6, r * 0.75, r * (0.45 + flap * 0.4), s * 0.4, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#3a2e1a'; ctx.beginPath(); ctx.ellipse(-r * 0.3, 0, r * 0.75, r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(-r * 0.45, 0, r * 0.45, r * 0.25, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5a4a2a'; ctx.beginPath(); ctx.arc(r * 0.55, 0, r * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8e0b0'; ctx.beginPath(); ctx.moveTo(-r * 1.0, 0); ctx.lineTo(-r * 1.4, -r * 0.1); ctx.lineTo(-r * 1.4, r * 0.1); ctx.fill();
  },
  // ---------- Lumen Accord: crystal facets, glow ----------
  l_worker(ctx, r, c, ang, now) {
    glow(ctx, 0, 0, r * 1.4, c);
    ctx.rotate(now / 600);
    ctx.fillStyle = '#e8fbff'; poly(ctx, 0, 0, r * 0.8, 4, 0); ctx.fill();
    ctx.fillStyle = c; poly(ctx, 0, 0, r * 0.5, 4, 0); ctx.fill();
  },
  l_warden(ctx, r, c, ang, now) {
    glow(ctx, 0, 0, r * 1.2, c);
    ctx.rotate(ang);
    ctx.fillStyle = '#cfefff'; poly(ctx, 0, 0, r * 0.95, 6, 0); ctx.fill();
    ctx.fillStyle = c; poly(ctx, 0, 0, r * 0.65, 6, 0); ctx.fill();
    ctx.fillStyle = '#ffffff'; poly(ctx, -r * 0.1, -r * 0.1, r * 0.25, 6, 0); ctx.fill();
    ctx.strokeStyle = '#eaffff'; ctx.lineWidth = r * 0.14;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.15, -0.7, 0.7); ctx.stroke();
  },
  l_lancer(ctx, r, c, ang, now) {
    glow(ctx, 0, 0, r * 1.2, c);
    ctx.rotate(ang);
    ctx.fillStyle = '#d8f4ff';
    ctx.beginPath(); ctx.moveTo(r * 1.3, 0); ctx.lineTo(0, -r * 0.6); ctx.lineTo(-r * 0.9, 0); ctx.lineTo(0, r * 0.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(r * 0.8, 0); ctx.lineTo(0, -r * 0.35); ctx.lineTo(-r * 0.55, 0); ctx.lineTo(0, r * 0.35); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(r * 1.2, 0, r * 0.14 + Math.sin(now / 120) * r * 0.04, 0, Math.PI * 2); ctx.fill();
  },
  l_strider(ctx, r, c, ang, now, bob) {
    glow(ctx, 0, 0, r * 1.3, c);
    ctx.rotate(ang);
    ctx.strokeStyle = '#a8d8ea'; ctx.lineWidth = r * 0.14;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * (1.05 + bob * 0.08), Math.sin(a) * r * (1.05 + bob * 0.08)); ctx.stroke();
    }
    ctx.fillStyle = '#d8f4ff'; poly(ctx, 0, 0, r * 0.75, 3, 0); ctx.fill();
    ctx.fillStyle = c; poly(ctx, 0, 0, r * 0.5, 3, 0); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, r * 0.2 + Math.sin(now / 150) * r * 0.05, 0, Math.PI * 2); ctx.fill();
  },
  l_glider(ctx, r, c, ang, now) {
    glow(ctx, 0, 0, r * 1.3, c);
    ctx.rotate(ang);
    ctx.fillStyle = '#d8f4ff';
    ctx.beginPath(); ctx.moveTo(r * 1.2, 0); ctx.lineTo(-r * 0.9, -r * 1.05); ctx.lineTo(-r * 0.45, 0); ctx.lineTo(-r * 0.9, r * 1.05); ctx.closePath(); ctx.fill();
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(r * 0.7, 0); ctx.lineTo(-r * 0.6, -r * 0.6); ctx.lineTo(-r * 0.3, 0); ctx.lineTo(-r * 0.6, r * 0.6); ctx.closePath(); ctx.fill();
  },
};

function spikes(ctx, x, y, r, n, col, len) {
  ctx.fillStyle = col;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a - 0.18) * r, y + Math.sin(a - 0.18) * r);
    ctx.lineTo(x + Math.cos(a) * (r + len), y + Math.sin(a) * (r + len));
    ctx.lineTo(x + Math.cos(a + 0.18) * r, y + Math.sin(a + 0.18) * r);
    ctx.fill();
  }
}

function glow(ctx, x, y, r, c) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.5);
  g.addColorStop(0, 'rgba(200,250,255,0.35)');
  g.addColorStop(1, 'rgba(200,250,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r * 1.5, 0, Math.PI * 2); ctx.fill();
}

// ================================================================== building art
function drawForgeBuilding(ctx, T, w, h, z, c, e, now) {
  const id = T.id;
  // base slab
  ctx.fillStyle = '#3a4048'; ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.fillStyle = '#545c66'; ctx.fillRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
  // hazard stripes on the bottom edge
  ctx.save();
  ctx.beginPath(); ctx.rect(-w / 2 + 3, h / 2 - z * 0.3, w - 6, z * 0.22); ctx.clip();
  for (let x = -w / 2; x < w / 2; x += z * 0.4) {
    ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.moveTo(x, h / 2); ctx.lineTo(x + z * 0.2, h / 2); ctx.lineTo(x + z * 0.4, h / 2 - z * 0.3); ctx.lineTo(x + z * 0.2, h / 2 - z * 0.3); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = c;
  if (id === 'f_hub') {
    ctx.fillRect(-w * 0.32, -h * 0.32, w * 0.64, h * 0.5);
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(-w * 0.2, -h * 0.22, w * 0.4, h * 0.3);
    ctx.fillStyle = '#9fd8ff'; ctx.fillRect(-w * 0.16, -h * 0.18, w * 0.32, h * 0.08);
    ctx.fillStyle = '#b8c0ca'; ctx.beginPath(); ctx.arc(w * 0.32, -h * 0.32, z * 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e8eef4'; ctx.lineWidth = 2;
    const a = now / 700;
    ctx.beginPath(); ctx.moveTo(w * 0.32, -h * 0.32); ctx.lineTo(w * 0.32 + Math.cos(a) * z * 0.6, -h * 0.32 + Math.sin(a) * z * 0.6); ctx.stroke();
  } else if (id === 'f_supply') {
    ctx.fillRect(-w * 0.35, -h * 0.35, w * 0.7, h * 0.5);
    ctx.fillStyle = '#9fd8ff';
    for (let i = 0; i < 3; i++) ctx.fillRect(-w * 0.28 + i * w * 0.2, -h * 0.25, w * 0.12, h * 0.1);
  } else if (id === 'f_extract') {
    ctx.fillStyle = '#2a2f36'; ctx.beginPath(); ctx.arc(0, 0, w * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, w * 0.26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7dff8e'; ctx.beginPath(); ctx.arc(0, 0, w * 0.1, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'f_barracks') {
    ctx.fillRect(-w * 0.38, -h * 0.38, w * 0.76, h * 0.25);
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(-w * 0.18, -h * 0.05, w * 0.36, h * 0.35);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(-w * 0.18, -h * 0.05, w * 0.36, h * 0.05);
  } else if (id === 'f_armory') {
    ctx.fillRect(-w * 0.38, -h * 0.35, w * 0.4, h * 0.6);
    ctx.fillStyle = '#b8c0ca'; ctx.fillRect(w * 0.08, -h * 0.3, w * 0.28, h * 0.5);
    ctx.fillStyle = '#ff7a3a'; ctx.fillRect(w * 0.12, -h * 0.05, w * 0.2, h * 0.08);
  } else if (id === 'f_foundry') {
    ctx.fillRect(-w * 0.38, -h * 0.38, w * 0.5, h * 0.5);
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(w * 0.18, -h * 0.4, w * 0.14, h * 0.45);
    ctx.fillStyle = `rgba(255,140,60,${0.5 + 0.3 * Math.sin(now / 200)})`; ctx.fillRect(-w * 0.3, -h * 0.05, w * 0.34, h * 0.1);
    ctx.fillStyle = 'rgba(80,80,80,0.5)'; ctx.beginPath(); ctx.arc(w * 0.25, -h * 0.45 - ((now / 30) % 10), z * 0.25, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'f_airstrip') {
    ctx.fillStyle = '#2a2f36'; ctx.fillRect(-w * 0.12, -h * 0.42, w * 0.24, h * 0.84);
    ctx.fillStyle = '#e8eef4'; for (let i = 0; i < 4; i++) ctx.fillRect(-w * 0.02, -h * 0.38 + i * h * 0.2, w * 0.04, h * 0.1);
    ctx.fillStyle = c; ctx.fillRect(-w * 0.42, -h * 0.4, w * 0.25, h * 0.35);
  } else if (id === 'f_turret') {
    ctx.fillStyle = '#2a2f36'; ctx.beginPath(); ctx.arc(0, 0, w * 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, w * 0.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1e2329';
    const a = e.id ? (now / 1500 + e.id) : 0;
    ctx.save(); ctx.rotate(a); ctx.fillRect(0, -w * 0.06, w * 0.45, w * 0.12); ctx.restore();
  }
}

function drawThornBuilding(ctx, T, w, h, z, c, e, now) {
  const id = T.id;
  const pulse = 1 + Math.sin(now / 500 + (e.id || 0)) * 0.025;
  // creep-like organic base
  ctx.fillStyle = '#3a3020';
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.55, h * 0.55, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a4a2e';
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.48 * pulse, h * 0.48 * pulse, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = c;
  if (id === 't_hub') {
    ctx.beginPath(); ctx.ellipse(0, -h * 0.05, w * 0.32 * pulse, h * 0.3 * pulse, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#a8e04a'; ctx.beginPath(); ctx.arc(0, -h * 0.05, w * 0.12 * pulse, 0, Math.PI * 2); ctx.fill();
    spikes(ctx, 0, 0, w * 0.45, 12, '#e6dcb8', z * 0.4);
  } else if (id === 't_supply') {
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(Math.cos(i * 2.1) * w * 0.18, Math.sin(i * 2.1) * h * 0.18, w * 0.18 * pulse, 0, Math.PI * 2); ctx.fill(); }
  } else if (id === 't_extract') {
    ctx.beginPath(); ctx.arc(0, 0, w * 0.3 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7dff8e'; ctx.beginPath(); ctx.arc(0, 0, w * 0.12, 0, Math.PI * 2); ctx.fill();
  } else if (id === 't_den' || id === 't_pit') {
    ctx.beginPath(); ctx.ellipse(-w * 0.1, 0, w * 0.3, h * 0.26, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#20180c'; ctx.beginPath(); ctx.ellipse(w * 0.12, h * 0.05, w * 0.15, h * 0.12, 0, 0, Math.PI * 2); ctx.fill();
    spikes(ctx, 0, 0, w * 0.42, id === 't_pit' ? 10 : 6, id === 't_pit' ? '#f2ecd8' : '#cfc49a', z * 0.35);
  } else if (id === 't_pool') {
    ctx.fillStyle = '#2e5a2a'; ctx.beginPath(); ctx.ellipse(0, 0, w * 0.35, h * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(w * 0.1, -h * 0.05, w * 0.1 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9dff8e'; ctx.globalAlpha *= 0.6; ctx.beginPath(); ctx.arc(-w * 0.12, h * 0.05, w * 0.07, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha /= 0.6;
  } else if (id === 't_spire') {
    ctx.beginPath(); ctx.moveTo(0, -h * 0.45); ctx.lineTo(w * 0.22, h * 0.25); ctx.lineTo(-w * 0.22, h * 0.25); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a8e04a'; ctx.beginPath(); ctx.arc(0, -h * 0.1, w * 0.07, 0, Math.PI * 2); ctx.fill();
  } else if (id === 't_spine') {
    ctx.beginPath(); ctx.arc(0, 0, w * 0.28, 0, Math.PI * 2); ctx.fill();
    spikes(ctx, 0, 0, w * 0.26, 8, '#f2ecd8', w * 0.25);
  }
}

function drawLumenBuilding(ctx, T, w, h, z, c, e, now) {
  const id = T.id;
  // radiant platform
  ctx.fillStyle = '#2a3440';
  poly(ctx, 0, 0, Math.max(w, h) * 0.6, 8, Math.PI / 8, h / w);
  ctx.fill();
  ctx.fillStyle = '#3e4c5c';
  poly(ctx, 0, 0, Math.max(w, h) * 0.52, 8, Math.PI / 8, h / w);
  ctx.fill();
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) * 0.5);
  g.addColorStop(0, `rgba(190,245,255,${0.25 + 0.1 * Math.sin(now / 400 + (e.id || 0))})`);
  g.addColorStop(1, 'rgba(190,245,255,0)');
  ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h);
  const crystal = (x, y, s, col) => {
    ctx.fillStyle = '#e8fbff'; ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.5, y); ctx.lineTo(x, y + s * 0.45); ctx.lineTo(x - s * 0.5, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y - s * 0.7); ctx.lineTo(x + s * 0.3, y); ctx.lineTo(x, y + s * 0.3); ctx.lineTo(x - s * 0.3, y); ctx.closePath(); ctx.fill();
  };
  if (id === 'l_hub') { crystal(0, -h * 0.05, h * 0.42, c); crystal(-w * 0.3, h * 0.12, h * 0.2, c); crystal(w * 0.3, h * 0.12, h * 0.2, c); }
  else if (id === 'l_supply') { const fl = Math.sin(now / 500 + (e.id || 0)) * z * 0.08; crystal(0, fl, h * 0.42, c); }
  else if (id === 'l_extract') { ctx.fillStyle = '#7dff8e'; ctx.beginPath(); ctx.arc(0, 0, w * 0.12, 0, Math.PI * 2); ctx.fill(); crystal(-w * 0.22, 0, h * 0.28, c); crystal(w * 0.22, 0, h * 0.28, c); }
  else if (id === 'l_sanctum') { crystal(-w * 0.18, 0, h * 0.35, c); crystal(w * 0.18, 0, h * 0.35, c); ctx.strokeStyle = '#eaffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, h * 0.05, w * 0.12, 0, Math.PI * 2); ctx.stroke(); }
  else if (id === 'l_archive') { for (let i = -1; i <= 1; i++) crystal(i * w * 0.25, 0, h * 0.3, c); }
  else if (id === 'l_resonator') { crystal(0, 0, h * 0.4, c); ctx.strokeStyle = 'rgba(234,255,255,0.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, w * 0.32 + Math.sin(now / 300) * 2, 0, Math.PI * 2); ctx.stroke(); }
  else if (id === 'l_skyloom') { ctx.save(); ctx.rotate(now / 2000); for (let i = 0; i < 3; i++) { ctx.rotate((Math.PI * 2) / 3); crystal(0, -h * 0.22, h * 0.22, c); } ctx.restore(); }
  else if (id === 'l_obelisk') { crystal(0, -h * 0.05, h * 0.48, c); }
}

// ================================================================== icons for the HUD
const iconCache = new Map();
/** data URL of an icon for a type in a colour (cached) */
export function iconURL(typeId, color, size = 64) {
  const key = `${typeId}|${color}|${size}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const T = TYPES[typeId];
  if (T.kind === 'unit') {
    const z = (size * 0.36) / (T.radius / TILE);
    drawUnit(ctx, { id: 1, t: typeId, carry: 0 }, T, size / 2, size / 2 + (T.air ? size * 0.02 : 0), z, color, -Math.PI / 2, 0, false);
  } else if (T.kind === 'building') {
    const z = (size * 0.78) / Math.max(T.size[0], T.size[1]);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    const w = T.size[0] * z, h = T.size[1] * z;
    const fake = { id: 0, done: true, queue: [] };
    if (T.faction === 'forge') drawForgeBuilding(ctx, T, w, h, z, color, fake, 0);
    else if (T.faction === 'thorn') drawThornBuilding(ctx, T, w, h, z, color, fake, 0);
    else drawLumenBuilding(ctx, T, w, h, z, color, fake, 0);
    ctx.restore();
  }
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}
