// Tips in the first campaign battles (docs/CAMPAIGN.md 7.6). Pure: no DOM, no clock of its own. The client measures
// the battle a few times a second (tipContext in src/client/campaign.js) and shows the tip this returns in the
// director's tip slot (5.5), so the comms setting applies (Story only and Off hide tips).
//
//   const tips = createTips({ seen, taught })
//     seen    tip ids the profile has already shown (profile.tips): each tip is shown once per profile
//     taught  tips the tutorial left to teach (profile.tutorialTips, tutorial.result().tips): shown even if seen, and
//             the only way `amove` and `groups` are shown at all
//   tips.update(ctx, nowMs) -> { id, speaker, text, mouse, touch } | null    at most one tip every TIP_GAP_MS
//     text is the variant for ctx.touch; mouse and touch are both words (touch: null when the tip has no touch
//     variant), so the caller can pick with the input of the moment it shows the tip (docs/TOUCH.md 7.4).
//
// ctx (all optional; a missing field never fires its tip):
//   sec          game seconds            supply, supplyCap   the commander's supply
//   idleWorker   an Engineer has had no order for 10 s       idleNow      an Engineer has no order now
//   pump         the commander has a Flux Pump               armory, foundry, barracks, turret: one is finished
//   alertOff     an `attacked` alert just came from off screen
//   towerSeen    an enemy tower is in sight                  flyerSeen    an enemy flyer is in sight
//   firstSec     the enemy's first attack (game seconds)     damaged      a structure of the commander is damaged
//   plainMove    selected army units have a plain move order towards the enemy
//   selUnit      a unit of the commander is selected         underAttack  a structure of the commander is under attack
//   touch        the last input was a finger or a pen        second       the second campaign battle (the army tip)
import { TIPS } from './story.js';

export const TIP_GAP_MS = 20000;
/** Checked in this order: the battle-start tips first, then the table of 7.6. */
export const TIP_ORDER = ['touch', 'groups', 'army', 'supply', 'idle', 'noflux', 'armory', 'foundry', 'alert', 'towers', 'turret', 'repair', 'amove', 'air', 'double'];
const ONLY_IF_TAUGHT = new Set(['amove', 'groups']);

/** Chapter 1's tip conditions (exported for Chapter 2's tips, which keep the general ones). */
export function due(id, c, touch) {
  switch (id) {
    case 'touch': return touch;
    case 'groups': return true;
    case 'army': return touch && !!c.second;
    case 'supply': return c.supplyCap > 0 && c.supplyCap < 200 && c.supply >= c.supplyCap - 1;
    case 'idle': return !!c.idleWorker;
    case 'noflux': return c.sec >= 180 && c.pump === false;
    case 'armory': return !!c.armory;
    case 'foundry': return !!c.foundry;
    case 'alert': return !!c.alertOff;
    case 'towers': return !!c.towerSeen;
    case 'turret': return !!c.barracks && c.turret === false && Number.isFinite(c.firstSec) && c.sec >= c.firstSec - 90 && c.sec < c.firstSec;
    case 'repair': return !!c.damaged && !!c.idleNow;
    case 'amove': return !!c.plainMove;
    case 'air': return !!c.flyerSeen;
    case 'double': return !!c.selUnit && !!c.underAttack;
    default: return false;
  }
}

/**
 * touch: the default when ctx.touch is not given (the caller should pass ctx.touch at every update).
 * table, order, due, onlyIfTaught: the chapter's tips (default Chapter 1's TIPS, TIP_ORDER, due and the tutorial-only
 * tips); Chapter 2 passes its own (ch2/tips.js createTips2).
 */
export function createTips({ seen = [], taught = [], touch = false, table = TIPS, order = TIP_ORDER, due: dueOf = due, onlyIfTaught = ONLY_IF_TAUGHT } = {}) {
  const teach = new Set(taught);
  const done = new Set(seen.filter((id) => !teach.has(id)));
  let last = -Infinity;
  return {
    /** The next tip to show now, or null. */
    update(ctx = {}, now = 0) {
      if (now - last < TIP_GAP_MS) return null;
      for (const id of order) {
        const T = table[id];
        if (!T || done.has(id) || (onlyIfTaught.has(id) && !teach.has(id))) continue;
        const t = ctx.touch ?? touch;
        if (!dueOf(id, ctx, t)) continue;
        done.add(id);
        last = now;
        return { id, speaker: T.speaker, text: t && T.touch ? T.touch : T.text, mouse: T.text, touch: T.touch || null };
      }
      return null;
    },
  };
}

/** The profile after a tip was shown: seen once, no longer left to teach. A new object. */
export function tipShown(profile, id) {
  const tips = [...new Set([...(profile.tips || []), id])];
  const tutorialTips = (profile.tutorialTips || []).filter((t) => t !== id);
  return { ...profile, tips, tutorialTips };
}
