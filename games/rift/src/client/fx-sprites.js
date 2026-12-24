// Pre-rendered effect sprites (built once, lazily, cached per colour): glows, flares, muzzle flames, smoke and fire
// puffs, debris, shards, droplets and ground decals. Effects only drawImage these (with globalAlpha and 'lighter'),
// so no gradient, shadowBlur or filter is ever created per effect per frame. Light comes from the top-left.

const cache = new Map();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// small deterministic RNG so sprites look the same every session
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function memo(key, make) {
  let c = cache.get(key);
  if (!c) { c = make(); cache.set(key, c); }
  return c;
}

const rgba = (c, a) => `rgba(${c},${a})`;

/** soft round light, colour `c` ('r,g,b'); hot = white-hot core. Draw with 'lighter'. */
export function glow(c, hot = false) {
  return memo(`g${hot ? 'h' : ''}${c}`, () => {
    const n = 64, cv = canvas(n, n), g = cv.getContext('2d');
    const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    if (hot) {
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.12, 'rgba(255,255,255,0.9)');
      gr.addColorStop(0.3, rgba(c, 0.6));
      gr.addColorStop(0.6, rgba(c, 0.16));
    } else {
      gr.addColorStop(0, rgba(c, 0.85));
      gr.addColorStop(0.25, rgba(c, 0.45));
      gr.addColorStop(0.6, rgba(c, 0.1));
    }
    gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, n, n);
    return cv;
  });
}

/** soft annulus (shockwaves, halos): the bright band sits at 0.82 of the sprite radius */
export function ring(c) {
  return memo(`r${c}`, () => {
    const n = 128, cv = canvas(n, n), g = cv.getContext('2d');
    const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    gr.addColorStop(0, rgba(c, 0));
    gr.addColorStop(0.55, rgba(c, 0));
    gr.addColorStop(0.74, rgba(c, 0.35));
    gr.addColorStop(0.82, rgba(c, 1));
    gr.addColorStop(0.88, rgba(c, 0.45));
    gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, n, n);
    return cv;
  });
}

/** soft horizontal band (beam and arc glow): stretch along x, its soft falloff runs across y */
export function band(c) {
  return memo(`b${c}`, () => {
    const cv = canvas(4, 32), g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 32);
    gr.addColorStop(0, rgba(c, 0));
    gr.addColorStop(0.22, rgba(c, 0.4));
    gr.addColorStop(0.4, rgba(c, 0.95));
    gr.addColorStop(0.6, rgba(c, 0.95));
    gr.addColorStop(0.78, rgba(c, 0.4));
    gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 4, 32);
    return cv;
  });
}

/** four-point star flare (impacts, glints): hot core plus two thin rays */
export function flare(c) {
  return memo(`f${c}`, () => {
    const n = 64, cv = canvas(n, n), g = cv.getContext('2d');
    g.drawImage(glow(c, true), n * 0.25, n * 0.25, n * 0.5, n * 0.5);
    for (const [w, h] of [[n, n * 0.07], [n * 0.07, n * 0.62]]) {
      const gr = w > h ? g.createLinearGradient(0, 0, n, 0) : g.createLinearGradient(0, n * 0.19, 0, n * 0.81);
      gr.addColorStop(0, rgba(c, 0));
      gr.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      gr.addColorStop(1, rgba(c, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(n / 2, n / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      g.fill();
    }
    return cv;
  });
}

/** muzzle flame pointing along +x, origin at the left-middle of the sprite (draw with 'lighter') */
export function muzzle(c) {
  return memo(`m${c}`, () => {
    const w = 64, h = 32, cv = canvas(w, h), g = cv.getContext('2d');
    const lobe = (cx, len, wid, a) => {
      g.save();
      g.translate(cx, h / 2);
      g.scale(len / wid, 1);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, wid);
      gr.addColorStop(0, `rgba(255,255,240,${a})`);
      gr.addColorStop(0.35, rgba(c, a * 0.8));
      gr.addColorStop(1, rgba(c, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, wid, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    lobe(w * 0.42, w * 0.42, h * 0.32, 1);
    lobe(w * 0.2, w * 0.2, h * 0.45, 0.8);
    // side spikes
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = rgba(c, 0.55);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(w * 0.12, h / 2); g.lineTo(w * 0.3, h * 0.08);
    g.moveTo(w * 0.12, h / 2); g.lineTo(w * 0.3, h * 0.92);
    g.stroke();
    return cv;
  });
}

/** soft puff with lumpy outline, lit from the top-left. tone: a key of TONES. 4 variants. */
const TONES = {
  smoke: [[104, 98, 92], [44, 41, 39], 0.85],
  grey: [[158, 154, 148], [86, 82, 78], 0.8],
  soot: [[70, 66, 62], [24, 22, 21], 0.9],
  dust: [[176, 156, 120], [104, 90, 66], 0.75],
  vapour: [[190, 205, 110], [104, 128, 52], 0.6],
  bile: [[118, 128, 50], [46, 54, 20], 0.9],
  haze: [[196, 170, 255], [104, 84, 170], 0.55],
  steam: [[235, 240, 245], [150, 160, 172], 0.7],
  miasma: [[214, 236, 168], [128, 156, 84], 0.75],
};
export function puff(tone, v = 0) {
  return memo(`p${tone}${v & 3}`, () => {
    const n = 64, cv = canvas(n, n), g = cv.getContext('2d');
    const [lit, dark, op] = TONES[tone];
    const r = rng(97 + (v & 3) * 31 + tone.length * 7);
    const blobs = [];
    for (let i = 0; i < 12; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * n * 0.2;
      blobs.push([n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d, n * (0.09 + r() * 0.1)]);
    }
    // base (shadow colour), then lit caps offset to the top-left, so each lump reads as a ball of smoke
    for (const [pass, col, dx, a] of [[0, dark, 0.12, op], [1, lit, -0.3, op * 0.9]]) {
      for (const [x, y, rad] of blobs) {
        const px = x + dx * rad, py = y + dx * rad, R = rad * (pass ? 0.85 : 1.2);
        const gr = g.createRadialGradient(px, py, 0, px, py, R);
        gr.addColorStop(0, `rgba(${col},${a})`);
        gr.addColorStop(0.65, `rgba(${col},${a * 0.75})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr;
        g.beginPath();
        g.arc(px, py, R, 0, Math.PI * 2);
        g.fill();
      }
    }
    return cv;
  });
}

/**
 * Soft billow for smoke columns: a few broad, soft-edged lumps (shadowed base, lit cap to the top-left) so that
 * overlapping billows merge into one continuous plume. Same tones as puff(); 4 variants.
 */
export function plume(tone, v = 0) {
  return memo(`pl${tone}${v & 3}`, () => {
    const n = 64, cv = canvas(n, n), g = cv.getContext('2d');
    const [lit, dark, op] = TONES[tone];
    const r = rng(613 + (v & 3) * 37 + tone.length * 11);
    const blobs = [[n / 2, n / 2, n * 0.3]];
    for (let i = 0; i < 5; i++) {
      const a = r() * Math.PI * 2, d = n * (0.08 + r() * 0.1);
      blobs.push([n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d, n * (0.15 + r() * 0.07)]);
    }
    for (const [pass, col, dx, a] of [[0, dark, 0.1, op * 0.9], [1, lit, -0.25, op * 0.55]]) {
      for (const [x, y, rad] of blobs) {
        const px = x + dx * rad, py = y + dx * rad, R = rad * (pass ? 0.8 : 1.15);
        const gr = g.createRadialGradient(px, py, 0, px, py, R);
        gr.addColorStop(0, `rgba(${col},${a})`);
        gr.addColorStop(0.5, `rgba(${col},${a * 0.7})`);
        gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr;
        g.beginPath();
        g.arc(px, py, R, 0, Math.PI * 2);
        g.fill();
      }
    }
    return cv;
  });
}

/**
 * Wisp for thin smoke columns (light damage, steam): two or three very soft lumps with no lit cap, so a column of
 * many overlapping wisps reads as one smooth trail instead of a stack of separate balls. Same tones; 4 variants.
 */
export function wisp(tone, v = 0) {
  return memo(`w${tone}${v & 3}`, () => {
    const n = 64, cv = canvas(n, n), g = cv.getContext('2d');
    const [lit, dark, op] = TONES[tone];
    const r = rng(331 + (v & 3) * 41 + tone.length * 13);
    const mid = lit.map((c, i) => Math.round(c * 0.4 + dark[i] * 0.6)).join(',');
    const blobs = [[n / 2, n / 2, n * 0.42]];
    for (let i = 0; i < 2; i++) {
      const a = r() * Math.PI * 2, d = n * (0.06 + r() * 0.08);
      blobs.push([n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d, n * (0.22 + r() * 0.08)]);
    }
    for (const [x, y, R] of blobs) {
      const gr = g.createRadialGradient(x, y, 0, x, y, R);
      gr.addColorStop(0, `rgba(${mid},${op * 0.62})`);
      gr.addColorStop(0.4, `rgba(${mid},${op * 0.38})`);
      gr.addColorStop(0.75, `rgba(${mid},${op * 0.08})`);
      gr.addColorStop(1, `rgba(${mid},0)`);
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
    }
    return cv;
  });
}

/** fire puff (normal blend, fairly opaque): white-yellow core, orange body, red ragged rim. 4 variants. */
const FIRE = {
  fire: ['255,246,206', '255,172,52', '228,96,22', '66,42,30'],
};
export function fire(pal, v = 0) {
  return memo(`fi${pal}${v & 3}`, () => {
    const n = 64, cv = canvas(n, n), g = cv.getContext('2d');
    const [c0, c1, c2, c3] = FIRE[pal];
    const r = rng(11 + (v & 3) * 53 + pal.length);
    const blobs = [];
    for (let i = 0; i < 10; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * n * 0.2;
      blobs.push([n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d, n * (0.1 + r() * 0.11)]);
    }
    // sooty rim, ragged red-orange body, then the hot yellow-white heart (lumps nearer the centre are hotter)
    blobs.sort((p, q) => Math.hypot(q[0] - n / 2, q[1] - n / 2) - Math.hypot(p[0] - n / 2, p[1] - n / 2));
    for (const [x, y, rad] of blobs.slice(0, 4)) {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad * 1.3);
      gr.addColorStop(0, rgba(c3, 0.6));
      gr.addColorStop(1, rgba(c3, 0));
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, rad * 1.3, 0, Math.PI * 2); g.fill();
    }
    for (const [x, y, rad] of blobs) {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad * 1.15);
      gr.addColorStop(0, rgba(c1, 1));
      gr.addColorStop(0.5, rgba(c1, 0.85));
      gr.addColorStop(0.8, rgba(c2, 0.6));
      gr.addColorStop(1, rgba(c2, 0));
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, rad * 1.15, 0, Math.PI * 2); g.fill();
    }
    for (const [x, y, rad] of blobs.slice(-5)) {
      const gr = g.createRadialGradient(x - rad * 0.2, y - rad * 0.2, 0, x, y, rad);
      gr.addColorStop(0, rgba(c0, 1));
      gr.addColorStop(0.45, rgba(c0, 0.6));
      gr.addColorStop(1, rgba(c1, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
    }
    return cv;
  });
}

/** soft dab of colour along a spine: the building block of the flame sprites (build time only) */
function dab(g, x, y, R, col, a) {
  if (R < 0.4 || a <= 0) return;
  const gr = g.createRadialGradient(x, y, 0, x, y, R);
  gr.addColorStop(0, rgba(col, a));
  gr.addColorStop(0.45, rgba(col, a * 0.7));
  gr.addColorStop(1, rgba(col, 0));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, R, 0, Math.PI * 2);
  g.fill();
}

/**
 * Flame clump, 48x64, anchored at its base (24, 52): four tongues from a shared base (the middle one tallest, the
 * others leaning out), each layered from soft dabs along a wavering spine. Dark red rim and tips, orange body,
 * white-yellow heart low down. The tips lean downwind (WIND_LEAN px, +x), so it can be drawn without a skew. Normal
 * blend; 4 variants.
 */
const WIND_LEAN = 7;
export function flameTongue(v = 0) {
  return memo(`ft${v & 3}`, () => {
    const w = 48, h = 64, cv = canvas(w, h), g = cv.getContext('2d');
    const r = rng(71 + (v & 3) * 29);
    const lobes = [[0, 1], [-1, 0.62 + r() * 0.25], [1, 0.55 + r() * 0.3], [r() < 0.5 ? -0.5 : 0.5, 0.75 + r() * 0.2]].map(([side, len]) => ({
      x0: 24 + side * (5 + r() * 3), H: 42 * len, lean: side * (4 + r() * 5) + (r() - 0.5) * 4,
      ph: r() * 6.28, amp: 1 + r() * 2, w0: side ? 6.5 - Math.abs(side) : 9,
    }));
    const at = (L, u) => [L.x0 + (L.lean + WIND_LEAN) * u * u + Math.sin(u * 5 + L.ph) * L.amp * u, 52 - u * L.H];
    const wd = (L, u) => L.w0 * (1 - Math.pow(u, 1.7)) * (0.82 + 0.18 * Math.sin(u * 11 + L.ph)) + 0.8;
    const N = 22;
    const layer = (scale, maxU, a, col) => {
      for (const L of lobes) {
        for (let i = 0; i <= N; i++) {
          const u = (i / N) * maxU, [x, y] = at(L, u);
          dab(g, x, y, wd(L, u) * scale, col(u), a);
        }
      }
    };
    layer(1.35, 1, 0.26, (u) => (u < 0.5 ? '206,56,12' : '138,26,8'));
    layer(1, 0.82, 0.32, (u) => (u < 0.3 ? '255,170,48' : u < 0.55 ? '250,130,30' : '236,92,18'));
    // hot cores: a thin streak up each tongue (longest in the middle one) and a low, wide glow along the shared base;
    // thin and streaky rather than one round hot spot, so the middle of the flame never reads as a blob up close
    g.globalCompositeOperation = 'lighter';
    lobes.forEach((L, k) => {
      const top = k ? 0.32 : 0.5;
      for (let i = 0; i <= N; i++) {
        const u = (i / N) * top, [x, y] = at(L, u);
        dab(g, x, y, wd(L, u) * 0.38, u < top * 0.4 ? '255,226,160' : '255,176,70', 0.075 * (1 - u / top) + 0.02);
      }
    });
    g.save(); g.translate(24, 49.5); g.scale(1.7, 0.45);
    dab(g, 0, 0, 9, '255,170,60', 0.16);
    g.restore();
    return cv;
  });
}

/**
 * Small flame lick (24x32, centred): rising bits of fire. stage 0 hot (white-yellow into orange, draw with
 * 'lighter'), 1 orange into red ('lighter'), 2 dark red going to soot (normal blend).
 */
export function flameBit(stage) {
  return memo(`fb${stage}`, () => {
    const w = 24, h = 32, cv = canvas(w, h), g = cv.getContext('2d');
    const [c0, c1, a] = stage === 0 ? ['255,226,150', '255,140,36', 0.3] : stage === 1 ? ['255,124,28', '196,46,12', 0.28] : ['120,32,12', '50,22,14', 0.3];
    // a slim teardrop tapering to a point (a round lick stacked over the flame read as a bright blob up close)
    for (let i = 0; i <= 14; i++) {
      const u = i / 14, R = 7.5 * (1 - Math.pow(u, 1.1)) + 0.8;
      dab(g, 12 + u * u * 2, 24 - u * 19, R, u < 0.4 ? c0 : c1, a * (1 - u * 0.45));
    }
    return cv;
  });
}

/** debris chunk (spun at draw time). kind: metal | chitin | crystal | ember. 3 variants. */
export function chunk(kind, v = 0) {
  return memo(`c${kind}${v % 3}`, () => {
    const n = 16, cv = canvas(n, n), g = cv.getContext('2d');
    const r = rng(5 + (v % 3) * 17 + kind.length * 3);
    const pts = [];
    if (kind === 'chitin') {
      // curved sliver of bone shell
      g.fillStyle = '#d9cfae';
      g.strokeStyle = '#5c4f33';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(2, 11); g.quadraticCurveTo(8, 1 + r() * 3, 14, 6);
      g.quadraticCurveTo(9, 7, 3, 13);
      g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#7e9a42';
      g.fillRect(6, 7, 3, 2);
      return cv;
    }
    const m = kind === 'crystal' ? 4 : 5 + Math.floor(r() * 2);
    for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2 + r() * 0.5, d = (kind === 'crystal' ? (i % 2 ? 3 : 7) : 4 + r() * 3.5);
      pts.push([8 + Math.cos(a) * d, 8 + Math.sin(a) * d * (kind === 'crystal' ? 0.55 : 1)]);
    }
    const poly = () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
    const [base, hi, edge] = kind === 'crystal' ? ['#5fd8d4', '#f2fbff', '#2a6f86'] : kind === 'ember' ? ['#ff9a30', '#fff0a0', '#a03008'] : ['#4a4b48', '#a7a49a', '#1c1c1b'];
    g.fillStyle = base; poly(); g.fill();
    g.save(); g.clip();
    g.fillStyle = hi; g.globalAlpha = 0.8;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(11, 0); g.lineTo(0, 9); g.fill();
    g.restore();
    g.strokeStyle = edge; g.lineWidth = 1; poly(); g.stroke();
    if (kind === 'metal') { g.fillStyle = '#c86a1e'; g.fillRect(7, 8, 3, 2); }
    return cv;
  });
}

/** liquid droplet with a highlight. kind: ichor | acid */
export function drop(kind) {
  return memo(`d${kind}`, () => {
    const n = 12, cv = canvas(n, n), g = cv.getContext('2d');
    const [base, edge] = kind === 'acid' ? ['#b6e64a', '#4d7a16'] : ['#566a22', '#26300c'];
    g.fillStyle = edge; g.beginPath(); g.arc(6, 6.4, 4.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = base; g.beginPath(); g.arc(5.6, 5.8, 3.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = kind === 'acid' ? '#f6ffc8' : '#ffc860';
    g.beginPath(); g.arc(4.4, 4.4, 1.3, 0, Math.PI * 2); g.fill();
    return cv;
  });
}

/** a hooked seed burr (the Burrback's shot, Deep Tier M5): a brown seed ball with eight hooked spines */
export function burr() {
  return memo('burr', () => {
    const n = 16, cv = canvas(n, n), g = cv.getContext('2d');
    g.strokeStyle = '#3a2a12'; g.lineWidth = 1.4; g.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      g.beginPath(); g.moveTo(8 + c * 3, 8 + s * 3); g.lineTo(8 + c * 6.6, 8 + s * 6.6);
      g.lineTo(8 + c * 6.6 - s * 1.6, 8 + s * 6.6 + c * 1.6); g.stroke();
    }
    g.fillStyle = '#4a3416'; g.beginPath(); g.arc(8, 8, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9a7434'; g.beginPath(); g.arc(7.4, 7.4, 2.9, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e0c07a'; g.beginPath(); g.arc(6.4, 6.4, 1.1, 0, Math.PI * 2); g.fill();
    return cv;
  });
}

/** ground decals (drawn under units). kind: scorch | ichor | crystal | acid. 3 variants each. */
export function decal(kind, v = 0) {
  return memo(`dc${kind}${v % 3}`, () => {
    const n = 96, cv = canvas(n, n), g = cv.getContext('2d');
    const r = rng(301 + (v % 3) * 41 + kind.length * 13);
    const c = n / 2;
    const blob = (x, y, rad, col, a) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(${col},${a})`);
      gr.addColorStop(0.55, `rgba(${col},${a * 0.6})`);
      gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    };
    if (kind === 'scorch') {
      // soft soot: a wide faint brown halo, a darker irregular heart, a few faint blast rays
      blob(c, c, n * 0.48, '46,36,26', 0.28);
      for (let i = 0; i < 8; i++) {
        const a = r() * Math.PI * 2, d = r() * n * 0.13;
        blob(c + Math.cos(a) * d, c + Math.sin(a) * d, n * (0.13 + r() * 0.12), '30,24,18', 0.26);
      }
      for (let i = 0; i < 9; i++) {
        const a = r() * Math.PI * 2, d = n * (0.2 + r() * 0.14);
        blob(c + Math.cos(a) * d, c + Math.sin(a) * d * 0.9, n * (0.05 + r() * 0.05), '30,24,18', 0.25);
      }
      blob(c, c, n * 0.17, '24,18,13', 0.34);
      for (let i = 0; i < 14; i++) {
        const a = r() * Math.PI * 2, d = n * (0.12 + r() * 0.24);
        g.fillStyle = `rgba(${r() < 0.5 ? '64,52,40' : '30,26,22'},0.45)`;
        g.fillRect(c + Math.cos(a) * d, c + Math.sin(a) * d, 2, 2);
      }
    } else if (kind === 'ichor' || kind === 'acid') {
      const [dark, mid] = kind === 'ichor' ? ['44,50,20', '78,88,34'] : ['72,90,22', '128,150,44'];
      for (let i = 0; i < 6; i++) {
        const a = r() * Math.PI * 2, d = r() * n * 0.1;
        blob(c + Math.cos(a) * d, c + Math.sin(a) * d, n * (0.12 + r() * 0.12), dark, 0.75);
      }
      // splatter droplets and streaks radiating out
      for (let i = 0; i < 16; i++) {
        const a = r() * Math.PI * 2, d = n * (0.16 + r() * 0.26), rad = 1.2 + r() * 3.2;
        g.fillStyle = `rgba(${dark},0.8)`;
        g.beginPath(); g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, rad, 0, Math.PI * 2); g.fill();
        if (r() < 0.5) {
          g.strokeStyle = `rgba(${dark},0.55)`; g.lineWidth = rad;
          g.beginPath(); g.moveTo(c + Math.cos(a) * d * 0.5, c + Math.sin(a) * d * 0.5); g.lineTo(c + Math.cos(a) * d, c + Math.sin(a) * d); g.stroke();
        }
      }
      blob(c - 4, c - 4, n * 0.12, mid, 0.45);
      // wet highlights / amber bioluminescent specks
      for (let i = 0; i < 7; i++) {
        const a = r() * Math.PI * 2, d = r() * n * 0.2;
        g.fillStyle = kind === 'ichor' ? 'rgba(255,190,70,0.75)' : 'rgba(230,255,150,0.6)';
        g.fillRect(c + Math.cos(a) * d, c + Math.sin(a) * d, 2, 2);
      }
    } else {
      // crystal dust: faint violet stain with pale teal shards
      blob(c, c, n * 0.36, '90,70,150', 0.22);
      blob(c, c, n * 0.18, '160,230,240', 0.18);
      for (let i = 0; i < 22; i++) {
        const a = r() * Math.PI * 2, d = r() * n * 0.36, s = 1.5 + r() * 3.5, rot = r() * Math.PI;
        const x = c + Math.cos(a) * d, y = c + Math.sin(a) * d;
        g.save(); g.translate(x, y); g.rotate(rot);
        g.fillStyle = r() < 0.6 ? 'rgba(150,240,235,0.85)' : 'rgba(235,240,255,0.9)';
        g.beginPath(); g.moveTo(-s, 0); g.lineTo(0, -s * 0.45); g.lineTo(s, 0); g.lineTo(0, s * 0.45); g.closePath(); g.fill();
        g.restore();
      }
    }
    return cv;
  });
}
