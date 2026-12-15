// The message lane (docs/TOUCH.md 5.1): the band under the top bar that the mode bar, the tutorial panel in its alt
// position, the Radio's story card and ticker (and the objective on phones), tips, failures, alerts and coach marks
// all want. On the touch UI one pure function decides what shows; the DOM side (Hud.updateLane) moves the shown
// elements into #lane and hides the rest. Without the touch UI the lane is off and nothing changes.
//
//   arbitrate(wants, layout, width) -> { show: Set, held: Set, dot: bool, mode: 'one' | 'stack' | 'off' }
//     wants: { mode, tutorial, story, tip, warn, alert, coach } (booleans). layout: layoutClass(). width: innerWidth.
//   - phones, and tablets whose stack would be under STACK_MIN px wide: ONE item, the first wanting in LANE order.
//     Alerts never show there; they light the red dot on the rail's Alert button (dot). The others wait (held).
//   - tablets: a stack. The mode bar replaces the story line (held), then failures and alerts, then the tutorial.
//     Tips and the coach mark show too (tips stay in their own slot on the left, outside the lane).

export const LANE = ['mode', 'tutorial', 'story', 'tip', 'warn', 'alert', 'coach']; // priority, high first
export const STACK_MIN = 320;
export const STACK_MAX = 560;

/** 'one' | 'stack' for the touch layouts, 'off' without the touch UI */
export function laneMode(layout, width = 1180) {
  if (!layout || layout === 'mouse') return 'off';
  if (layout === 'phoneL' || layout === 'phoneP') return 'one';
  return stackWidth(width) < STACK_MIN ? 'one' : 'stack';
}
/** the tablet stack's width: it leaves 380 px on each side for the objective and the comms stack */
export const stackWidth = (width) => Math.min(STACK_MAX, width - 760);

export function arbitrate(wants = {}, layout = 'mouse', width = 1180) {
  const mode = laneMode(layout, width);
  const show = new Set(), held = new Set();
  let dot = false;
  if (mode === 'off') {
    for (const id of LANE) if (wants[id]) show.add(id);
  } else if (mode === 'one') {
    dot = !!wants.alert;
    for (const id of LANE) {
      if (!wants[id] || id === 'alert') continue;
      if (!show.size) show.add(id); else held.add(id);
    }
  } else {
    if (wants.mode) { show.add('mode'); if (wants.story) held.add('story'); } else if (wants.story) show.add('story');
    for (const id of ['warn', 'alert', 'tutorial', 'tip', 'coach']) if (wants[id]) show.add(id);
  }
  return { show, held, dot, mode };
}
