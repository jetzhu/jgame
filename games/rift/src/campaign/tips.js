// Tips in the first campaign battles (docs/CAMPAIGN.md 7.6). Pure: no DOM, no clock of its own. The client measures
// the battle a few times a second (tipContext in src/client/campaign.js) and shows the tip this returns in the
// director's tip slot (5.5), so the comms setting applies (Story only and Off hide tips).
//
//   const tips = createTips({ seen, taught, touch })
//     seen    tip ids the profile has already shown (profile.tips): each tip is shown once per profile
//     taught  tips the tutorial left to teach (profile.tutorialTips, tutorial.result().tips): shown even if seen, and
//             the only way `amove` and `groups` are shown at all
//   tips.update(ctx, nowMs) -> { id, speaker, text } | null    at most one tip every TIP_GAP_MS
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
import { TIPS } from './story.js';

export const TIP_GAP_MS = 20000;
/** Checked in this order: the battle-start tips first, then the table of 7.6. */
export const TIP_ORDER = ['touch', 'groups', 'supply', 'idle', 'noflux', 'armory', 'foundry', 'alert', 'towers', 'turret', 'repair', 'amove', 'air', 'double'];
const ONLY_IF_TAUGHT = new Set(['amove', 'groups']);

function due(id, c, touch) {
  switch (id) {
    case 'touch': return touch;
    case 'groups': return true;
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

export function createTips({ seen = [], taught = [], touch = false } = {}) {
  const teach = new Set(taught);
  const done = new Set(seen.filter((id) => !teach.has(id)));
  let last = -Infinity;
  return {
    /** The next tip to show now, or null. */
    update(ctx = {}, now = 0) {
      if (now - last < TIP_GAP_MS) return null;
      for (const id of TIP_ORDER) {
        const T = TIPS[id];
        if (!T || done.has(id) || (ONLY_IF_TAUGHT.has(id) && !teach.has(id))) continue;
        if (!due(id, ctx, touch)) continue;
        done.add(id);
        last = now;
        return { id, speaker: T.speaker, text: touch && T.touch ? T.touch : T.text };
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
