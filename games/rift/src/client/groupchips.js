// The group chips' plan (docs/CAMPAIGN.md 7.2, docs/TOUCH.md 2.2): which chip shows what. Pure, Node-tested; hud.js
// owns the buttons. The keys 0-9 are the control groups (- and = are the zoom keys, so they are not groups).

/** the chips in keyboard order: 1 2 3 4 5 6 7 8 9 0 (group 0 is a real group id) */
export const GROUP_KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
/** chips always shown on a landscape phone; the rest (5-9, 0) sit behind the "more" chip */
export const LOW_KEYS = 4;

/**
 * counts: live members per chip, in GROUP_KEYS order. cap: how many filled higher groups (5-9, 0) a landscape phone
 * shows inline above the "more" chip (its height decides). Returns { inline: the group numbers shown inline (the
 * first `cap` filled ones, keyboard order), behind: filled higher groups only the "more" strip shows, sig } where
 * sig changes whenever the chips must be redrawn.
 */
export function chipPlan(counts, cap) {
  const inline = [], behind = [];
  for (let i = LOW_KEYS; i < GROUP_KEYS.length; i++) {
    if (!counts[i]) continue;
    (inline.length < cap ? inline : behind).push(GROUP_KEYS[i]);
  }
  return { inline, behind, sig: `${counts.join(',')}|${cap}` };
}
