// Two panes side by side with a divider to drag (mouse, finger or arrow keys), or one above the other.
// Each kind of page (the playground, a challenge, a problem) remembers its own layout in this browser.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from './i18n.js';

const GUTTER = 14; // px: the divider's own width (keep in step with .split.side's grid in style.css)
const MIN_PANE = 300; // px: neither pane gets narrower than this
const AUTO_SIDE = 930; // px of room: below this, "auto" puts the output under the code
const STICKY = 40; // px: once beside, stay beside until this much narrower (a scrollbar coming and going can't flip it)
export const DEFAULT_RATIO = { play: 0.55, challenge: 0.55, problem: 0.45 };
const MODES = ['auto', 'side', 'stack'];

const key = (kind) => `jcode.layout.${kind}`;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function load(kind) {
  const fallback = { ratio: DEFAULT_RATIO[kind] ?? 0.5, mode: 'auto' };
  try {
    const v = JSON.parse(localStorage.getItem(key(kind)));
    return {
      ratio: Number.isFinite(v?.ratio) ? clamp(v.ratio, 0.15, 0.85) : fallback.ratio,
      mode: MODES.includes(v?.mode) ? v.mode : 'auto',
    };
  } catch {
    return fallback;
  }
}

function save(kind, v) {
  try {
    localStorage.setItem(key(kind), JSON.stringify(v));
  } catch {
    /* not remembered */
  }
}

/** The layout of one kind of page: where the divider is, beside or below, and the full-window "focus" view. */
export function useLayout(kind) {
  const [state, setState] = useState(() => load(kind));
  const [focus, setFocus] = useState(false);
  // What the split on the page is showing (it knows its own room): beside or not, and whether beside would fit.
  const [view, setView] = useState({ side: false, canSide: false, autoSide: false });
  const update = (patch, persist = true) =>
    setState((s) => {
      const next = { ...s, ...patch };
      if (persist) save(kind, next);
      return next;
    });

  useEffect(() => {
    document.body.classList.toggle('focus-mode', focus);
    if (!focus) return undefined;
    // Esc leaves the focus view, unless it closes something in the editor first (its word suggestions).
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setFocus(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('focus-mode');
    };
  }, [focus]);

  return {
    kind,
    ratio: state.ratio,
    mode: state.mode,
    focus,
    view,
    setView: (v) => setView((o) => (o.side === v.side && o.canSide === v.canSide && o.autoSide === v.autoSide ? o : v)),
    setRatio: (ratio, persist = true) => update({ ratio }, persist),
    setMode: (mode) => update({ mode }),
    reset: () => update({ ratio: DEFAULT_RATIO[kind] ?? 0.5 }),
    setFocus,
  };
}

/** Can two panes fit beside each other in this much room? */
export const fitsSide = (width) => width >= 2 * MIN_PANE + GUTTER;

/** Whether the panes are side by side, for a layout and the room it has (and whether they were a moment ago). */
export function isSide(mode, width, was = false) {
  if (mode === 'stack' || !width) return false;
  const need = mode === 'side' ? 2 * MIN_PANE + GUTTER : AUTO_SIDE;
  return width >= need - (was ? STICKY : 0) && fitsSide(width);
}

/** The divider's position kept so that both panes have their minimum width. */
export function fitRatio(ratio, width) {
  const room = width - GUTTER;
  if (room <= 2 * MIN_PANE) return 0.5;
  return clamp(ratio, MIN_PANE / room, 1 - MIN_PANE / room);
}

/** Two panes and the divider between them. `first` is the code; `second` what happened. */
export function Split({ layout, first, second, cls = '', firstCls = '', secondCls = '', fill = false }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [top, setTop] = useState(0);
  const was = useRef(false);
  const drag = useRef(null);
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    // fill: the panes reach the bottom of the window, so they need to know where they start on the page.
    const measure = () => {
      setWidth(el.clientWidth);
      if (fill) setTop(Math.round(el.getBoundingClientRect().top + globalThis.scrollY));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (fill && el.parentElement) ro.observe(el.parentElement); // something above it grew or shrank
    return () => ro.disconnect();
  }, [fill]);

  const side = isSide(layout.mode, width, was.current);
  was.current = side;
  const ratio = fitRatio(layout.ratio, width);
  const pct = Math.round(ratio * 100);
  const canSide = fitsSide(width);
  const autoSide = isSide('auto', width, side);
  useEffect(() => layout.setView({ side, canSide, autoSide }), [side, canSide, autoSide]);
  // The divider went away mid-drag (the layout changed): the drag is over.
  useEffect(() => {
    if (!side && drag.current) {
      drag.current = null;
      setDragging(false);
    }
  }, [side]);

  // Where the divider goes for the pointer at clientX, keeping the spot where it was grabbed under the pointer.
  const at = (clientX) => {
    const r = box.current.getBoundingClientRect();
    return fitRatio((clientX - drag.current.grab - r.left - GUTTER / 2) / (r.width - GUTTER), r.width);
  };
  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const g = e.currentTarget.getBoundingClientRect();
    drag.current = { id: e.pointerId, x: e.clientX, grab: e.clientX - (g.left + g.width / 2), moved: false };
    setDragging(true);
  };
  const onPointerMove = (e) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    if (!drag.current.moved && Math.abs(e.clientX - drag.current.x) < 3) return; // a wobble isn't a drag
    drag.current.moved = true;
    layout.setRatio(at(e.clientX), false);
  };
  const end = (e) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    if (drag.current.moved) layout.setRatio(at(e.clientX));
    drag.current = null;
    setDragging(false);
  };
  const onKeyDown = (e) => {
    const step = e.shiftKey ? 0.1 : 0.03;
    const moves = {
      ArrowLeft: ratio - step,
      ArrowRight: ratio + step,
      Home: 0,
      End: 1,
    };
    if (e.key in moves) {
      e.preventDefault();
      layout.setRatio(fitRatio(moves[e.key], width));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      layout.reset();
    }
  };
  useEffect(() => {
    document.body.classList.toggle('split-dragging', dragging);
    if (!dragging) return () => document.body.classList.remove('split-dragging');
    // However the finger or button comes up (even off the divider, or after it went away), the drag ends.
    const stop = () => {
      drag.current = null;
      setDragging(false);
    };
    globalThis.addEventListener('pointerup', stop);
    globalThis.addEventListener('pointercancel', stop);
    return () => {
      globalThis.removeEventListener('pointerup', stop);
      globalThis.removeEventListener('pointercancel', stop);
      document.body.classList.remove('split-dragging');
    };
  }, [dragging]);

  const style = {
    ...(side ? { gridTemplateColumns: `minmax(0, ${ratio}fr) ${GUTTER}px minmax(0, ${1 - ratio}fr)` } : {}),
    ...(fill ? { '--split-top': `${top}px` } : {}),
  };
  return (
    <div ref={box} class={`split ${side ? 'side' : 'stack'} ${fill ? 'fill' : ''} ${cls}`} style={style} data-ratio={side ? pct : undefined}>
      <div class={`pane-a ${firstCls}`}>{first}</div>
      {side && (
        <div
          class={`gutter ${dragging ? 'on' : ''}`}
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={t('layout.divider')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          title={t('layout.dividerTip')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onDblClick={() => layout.reset()}
          onKeyDown={onKeyDown}
        >
          <span class="grip" aria-hidden="true" />
        </div>
      )}
      <div class={`pane-b ${secondCls}`}>{second}</div>
    </div>
  );
}

/** Buttons for the layout: output beside or below the code, and the full-window focus view. */
export function LayoutTools({ layout, focusable = true }) {
  // Without room for two panes (a phone), there's nothing to switch.
  const { side, canSide, autoSide } = layout.view;
  // Choosing what "auto" would pick anyway goes back to auto, so the layout follows the screen again (an iPad turned).
  const choose = (beside) => layout.setMode(beside === autoSide ? 'auto' : beside ? 'side' : 'stack');
  return (
    <div class="tool-group layout-tools" role="group" aria-label={t('layout.tools')}>
      {canSide && (
        <button
          type="button"
          class="tool"
          aria-pressed={side}
          title={side ? t('layout.toBelow') : t('layout.toBeside')}
          aria-label={side ? t('layout.toBelow') : t('layout.toBeside')}
          onClick={() => choose(!side)}
        >
          <span aria-hidden="true">{side ? '⬓' : '◫'}</span>
          <span class="tool-text">{side ? t('layout.below') : t('layout.beside')}</span>
        </button>
      )}
      {focusable && (
        <button
          type="button"
          class={`tool focus-toggle ${layout.focus ? 'on' : ''}`}
          aria-pressed={layout.focus}
          title={layout.focus ? t('layout.focusOffTip') : t('layout.focusOnTip')}
          onClick={() => layout.setFocus(!layout.focus)}
        >
          <span aria-hidden="true">{layout.focus ? '✕' : '⛶'}</span>
          <span class="tool-text">{layout.focus ? t('layout.focusOff') : t('layout.focusOn')}</span>
        </button>
      )}
    </div>
  );
}
