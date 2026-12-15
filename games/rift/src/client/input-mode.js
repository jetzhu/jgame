// Input style and layout class (docs/TOUCH.md 1.2, 1.3). Every place that asks "is this touch?" reads this module.
//   input.last      'mouse' | 'touch' | 'pen': the pointerType of the last pointerdown (a mouse move over 4 px also
//                   sets 'mouse'). Words and behaviour follow it (tutorial lines, tips, edge scrolling).
//   input.touchUI   touch-sized HUD: any coarse pointer exists, or the last input was touch or pen. Sizes and layout
//                   follow it; it sets class="touchui" on <html>, and data-input="<last>".
//   input.keyboard  a key was pressed outside a text field in this page session; sets class="kbd" on <html>
//                   (hotkey labels show when !touchUI || keyboard, by CSS only).
//   input.on(fn) / input.off(fn): fn(input) after any of the three changes.
// Nothing here touches `window` at import time, so Node tests and the star map tests can import it.

/** The four touch layouts as media queries (1.2); evaluated only under the touch UI. */
export const LAYOUTS = {
  phoneL: '(max-height: 500px) and (min-aspect-ratio: 6/5)',
  phoneP: '(max-width: 600px) and (max-aspect-ratio: 5/6)',
  compact: '(max-width: 1023px), (max-height: 619px)',
};

const TEXT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** A fresh input-mode object bound to `win` (tests make their own; the game uses the shared `input`). */
export function createInputMode(win, target = {}) {
  const fns = new Set();
  const mm = (q) => (win && typeof win.matchMedia === 'function' ? win.matchMedia(q) : null);
  const anyCoarse = mm('(any-pointer: coarse)');
  const primaryCoarse = mm('(pointer: coarse)');
  let mouseRef = null; // where a mouse started moving while the last input was not the mouse
  const st = target;
  // before any event, a device whose primary pointer is coarse (a phone, a tablet) starts as touch
  st.last = primaryCoarse && primaryCoarse.matches ? 'touch' : 'mouse';
  st.keyboard = false;
  st.touchUI = false;
  st.layout = 'mouse'; // the layout class (1.2), mirrored on <html data-layout>; the touch CSS keys on it
  st.on = (fn) => { fns.add(fn); };
  st.off = (fn) => { fns.delete(fn); };
  st.win = win;

  const root = () => (win && win.document && win.document.documentElement) || null;
  function apply() {
    const touchUI = !!(anyCoarse && anyCoarse.matches) || st.last !== 'mouse';
    const changed = touchUI !== st.touchUI;
    st.touchUI = touchUI;
    const r = root();
    const lay = layoutClass(win, st);
    const layChanged = lay !== st.layout;
    st.layout = lay;
    if (r) {
      r.classList.toggle('touchui', st.touchUI);
      r.classList.toggle('kbd', st.keyboard);
      if (r.dataset) { r.dataset.input = st.last; r.dataset.layout = lay; }
    }
    return changed || layChanged;
  }
  function emit() { for (const fn of [...fns]) { try { fn(st); } catch (e) { console.error(e); } } }
  function setLast(type) {
    if (type !== 'mouse' && type !== 'touch' && type !== 'pen') return;
    if (type !== 'mouse') mouseRef = null;
    if (type === st.last) return;
    st.last = type;
    apply();
    emit();
  }
  apply();
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('pointerdown', (e) => setLast(e.pointerType), true);
    win.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || st.last === 'mouse') { mouseRef = null; return; }
      if (!mouseRef) { mouseRef = [e.clientX, e.clientY]; return; }
      if (Math.hypot(e.clientX - mouseRef[0], e.clientY - mouseRef[1]) > 4) { mouseRef = null; setLast('mouse'); }
    }, true);
    win.addEventListener('keydown', (e) => {
      if (st.keyboard) return;
      const t = e.target;
      if (t && (TEXT_TAGS.has(t.tagName) || t.isContentEditable)) return;
      st.keyboard = true;
      apply();
      emit();
    }, true);
  }
  // the layout class follows the window size (rotation, Stage Manager, a resized desktop window with the touch UI)
  if (win && typeof win.addEventListener === 'function') win.addEventListener('resize', () => { if (apply()) emit(); });
  // attaching or removing a keyboard and trackpad, or a touch screen, changes any-pointer
  if (anyCoarse && typeof anyCoarse.addEventListener === 'function') anyCoarse.addEventListener('change', () => { if (apply()) emit(); });
  return st;
}

/** The shared input mode of the page (initInputMode fills it in at boot). */
export const input = { last: 'mouse', touchUI: false, keyboard: false, on() {}, off() {} };
let installed = null;

/** Install the listeners once; returns `input`. */
export function initInputMode(win = typeof window !== 'undefined' ? window : null) {
  if (installed === win) return input;
  installed = win;
  createInputMode(win, input);
  return input;
}

/** 'phoneL' | 'phoneP' | 'compact' | 'desk' under the touch UI, 'mouse' without it (1.2). */
export function layoutClass(win = input.win || (typeof window !== 'undefined' ? window : null), st = input) {
  if (!st.touchUI || !win || typeof win.matchMedia !== 'function') return 'mouse';
  if (win.matchMedia(LAYOUTS.phoneL).matches) return 'phoneL';
  if (win.matchMedia(LAYOUTS.phoneP).matches) return 'phoneP';
  if (win.matchMedia(LAYOUTS.compact).matches) return 'compact';
  return 'desk';
}

/**
 * The clear map rectangle (5.1): the window minus the fixed chrome. rects: bounding rects of the chrome elements
 * (zero-size ones are ignored). A rect touching the top edge pushes the top down; a tall narrow rect at a side
 * (a phone column, a vertical rail) pushes that side in; anything else in the lower half pulls the bottom up.
 */
export function clearRect(W, H, rects) {
  let left = 0, top = 0, right = W, bottom = H;
  for (const r of rects) {
    if (!r || r.width <= 0 || r.height <= 0 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
    // the caller may know where a rect belongs: a row on the bottom HUD, a phone's side column, the top bar
    if (r.edge === 'bottom') { bottom = Math.min(bottom, r.top); continue; }
    if (r.edge === 'left') { left = Math.max(left, r.right); continue; }
    if (r.edge === 'right') { right = Math.min(right, r.left); continue; }
    if (r.edge === 'top') { top = Math.max(top, r.bottom); continue; }
    // a column at a side: tall, or much taller than wide (the vertical rail of a portrait phone), near that edge
    const tallSide = (r.height > H * 0.4 && r.width < W * 0.3) || (r.height > r.width * 3 && r.width < W * 0.2);
    if (tallSide && r.left <= W * 0.15 && r.left + r.right < W) left = Math.max(left, r.right);
    else if (tallSide && r.right >= W * 0.85 && r.left + r.right > W) right = Math.min(right, r.left);
    else if (r.top <= 2 || (r.top + r.bottom) / 2 < H / 2) top = Math.max(top, r.bottom);
    else bottom = Math.min(bottom, r.top);
  }
  if (bottom - top < 40) bottom = Math.min(H, top + 40);
  if (right - left < 40) right = Math.min(W, left + 40);
  return { left, top, right, bottom, w: right - left, h: bottom - top };
}
