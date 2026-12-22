// Unit abilities (docs/ADVANCED.md 3.5): the validation every caster, the command card and the computer players share,
// and (from milestone M4) the effects. Pure and deterministic like the rest of the simulation: integers only, no clock,
// no Math.random. The numbers live in ABILITIES (data.js); this file holds the rules.
import { ABILITIES, TYPES } from './data.js';
import { TPS } from './math.js';

const secsLeft = (ticks) => Math.max(1, Math.ceil(ticks / TPS));

/**
 * Why unit e of `seat` cannot cast ability `ab` (at point x, y for an aimed one) now, or '' when it can. The same text
 * reaches the player as the sim's error, the card's disabled reason and the AI's check (as pulseBlock does for the
 * Rift Pulse). Ability ids are looked up with Object.hasOwn: ABILITIES['constructor'] would be truthy.
 * Milestone M1 has the skeleton (ownership, the unit's ability list, the tech setting, energy and cooldown fields);
 * range, research and target rules arrive with the abilities that need them (M4).
 */
export function castBlock(game, seat, e, ab, x, y) {
  if (typeof ab !== 'string' || !Object.hasOwn(ABILITIES, ab)) return 'Unknown ability';
  const A = ABILITIES[ab];
  if (!e || e.dead || e.owner !== seat || !e.orders) return 'Cannot cast that';
  if (game.tech !== 'deep') return 'Deep Tier only';
  const T = TYPES[e.t];
  if (!T.abilities || !T.abilities.includes(ab)) return `${T.name} cannot ${A.name}`;
  if (A.kind === 'auto' || A.kind === 'aura') return `${A.name} works by itself`;
  if (A.energy && (e.en || 0) < A.energy) return `Needs ${A.energy} energy (${e.en || 0})`;
  const ready = e.ready && e.ready[ab];
  if (ready && game.tick < ready) return `Ready in ${secsLeft(ready - game.tick)} s`;
  if (A.kind === 'point' && (!Number.isInteger(x) || !Number.isInteger(y))) return 'Choose a point';
  return '';
}
