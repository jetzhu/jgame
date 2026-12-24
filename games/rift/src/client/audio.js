// Synthesized sound effects (WebAudio). No audio files; everything is generated.
let ac = null;
let master = null;
let muted = localStorage.getItem('rift.muted') === '1';
let noiseBuf = null;
const lastPlay = new Map();

function ctx() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.35;
    master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume().catch(() => {});
  return ac;
}

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  localStorage.setItem('rift.muted', m ? '1' : '0');
}
/**
 * Unlock in a user gesture (TOUCH.md 6.4): resume the context and play one silent sample in the same call stack,
 * which iOS needs. Safe to call again: it only does work while the context is not running (iOS reports
 * 'suspended' or 'interrupted' after a call or an app switch).
 */
export function unlockAudio() {
  if (muted) return;
  const a = ctx();
  if (!a) return;
  try {
    const b = a.createBuffer(1, 1, a.sampleRate);
    const src = a.createBufferSource();
    src.buffer = b;
    src.connect(a.destination);
    src.start(0);
  } catch { /* nothing to unlock */ }
}
/** true while the context exists and is not running (the next gesture should unlock it) */
export function audioNeedsUnlock() { return !!ac && ac.state !== 'running'; }
/** the page is hidden: stop the audio thread; the next gesture resumes it */
export function suspendAudio() { if (ac && ac.state === 'running') ac.suspend().catch(() => {}); }

function tone(freq, dur, type = 'sine', vol = 0.3, slide = 0, delay = 0) {
  const a = ctx();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, freq, q = 1, vol = 0.3, type = 'bandpass', delay = 0) {
  const a = ctx();
  if (!a) return;
  const t = a.currentTime + delay;
  const s = a.createBufferSource();
  s.buffer = noiseBuf;
  const f = a.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  f.Q.value = q;
  const g = a.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.02);
}

const SOUNDS = {
  bullet: () => noise(0.06, 2400, 2, 0.12),
  cannon: () => { noise(0.25, 300, 1, 0.3, 'lowpass'); tone(90, 0.2, 'triangle', 0.15, 0.5); },
  shell: () => noise(0.12, 900, 1.5, 0.15),
  spit: () => { noise(0.1, 1600, 4, 0.1); tone(500, 0.08, 'sine', 0.05, 0.6); },
  bite: () => noise(0.05, 3200, 6, 0.08),
  beam: () => tone(1200, 0.12, 'sawtooth', 0.04, 0.5),
  arc: () => { noise(0.15, 4000, 8, 0.08); tone(1800, 0.1, 'square', 0.03, 0.4); },
  boom: () => noise(0.35, 500, 0.8, 0.25, 'lowpass'),
  bigboom: () => { noise(0.9, 260, 0.7, 0.45, 'lowpass'); tone(60, 0.6, 'sine', 0.25, 0.5); },
  select: () => tone(880, 0.05, 'square', 0.04),
  move: () => tone(660, 0.06, 'triangle', 0.06, 1.3),
  attack: () => { tone(440, 0.07, 'square', 0.05, 0.7); },
  place: () => { tone(520, 0.08, 'triangle', 0.08); tone(780, 0.1, 'triangle', 0.06, 1, 0.07); },
  built: () => { tone(660, 0.12, 'sine', 0.1); tone(990, 0.16, 'sine', 0.08, 1, 0.1); },
  trained: () => tone(740, 0.08, 'sine', 0.05, 1.2),
  error: () => tone(160, 0.15, 'square', 0.06),
  // Rift Pulse: a low swell and a rising sonar sweep with one faint echo
  pulse: () => { tone(110, 0.6, 'sine', 0.12, 1.6); tone(420, 0.5, 'sine', 0.06, 2.2, 0.05); tone(840, 0.35, 'sine', 0.025, 1.5, 0.42); },
  alert: () => { tone(520, 0.18, 'square', 0.08); tone(390, 0.25, 'square', 0.08, 1, 0.2); },
  victory: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.4, 'triangle', 0.12, 1, i * 0.15)),
  defeat: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.45, 'triangle', 0.12, 1, i * 0.18)),
  // radio blips per speaker family (docs/CAMPAIGN.md 8.5): Forge click, Thornkin wet chirp, Accord chime, Board two-tone
  blip_forge: () => { noise(0.025, 3800, 3, 0.1); tone(1250, 0.04, 'square', 0.035, 0.9, 0.03); },
  blip_thorn: () => { tone(320, 0.14, 'sine', 0.09, 2.4); noise(0.08, 900, 5, 0.05, 'bandpass', 0.03); },
  blip_lumen: () => { tone(1568, 0.5, 'sine', 0.05); tone(2349, 0.42, 'sine', 0.03, 1, 0.05); },
  blip_board: () => { tone(880, 0.09, 'triangle', 0.06); tone(660, 0.12, 'triangle', 0.06, 1, 0.1); },
  // Deep Tier siege (M6): the Breaker's mortar thump, the Sower's sprung flail, the Heliostat's beam hum and glint
  lob: () => { noise(0.2, 240, 1, 0.22, 'lowpass'); tone(70, 0.18, 'sine', 0.14, 0.6); },
  pod: () => { noise(0.09, 700, 3, 0.1); tone(180, 0.12, 'triangle', 0.06, 0.5); },
  helio: () => { tone(620, 0.45, 'sine', 0.05, 1.4); tone(1240, 0.35, 'sine', 0.025, 1.2, 0.04); },
  glint: () => tone(1500, 0.06, 'sine', 0.03, 0.8),
};
const MIN_GAP = { bullet: 50, spit: 60, bite: 60, beam: 60, shell: 80, cannon: 90, arc: 90, boom: 70, bigboom: 150, select: 40, move: 60, trained: 120, blip_forge: 250, blip_thorn: 250, blip_lumen: 250, blip_board: 250, lob: 120, pod: 100, helio: 150, glint: 60 };

export function sfx(name) {
  if (muted || !SOUNDS[name]) return;
  const now = performance.now();
  const gap = MIN_GAP[name] || 0;
  if (now - (lastPlay.get(name) || 0) < gap) return;
  lastPlay.set(name, now);
  try { SOUNDS[name](); } catch { /* audio not available */ }
}

/** The radio blip of a speaker family ('forge' | 'thorn' | 'lumen' | 'board'). */
export function blip(family) { sfx(`blip_${family || 'forge'}`); }
