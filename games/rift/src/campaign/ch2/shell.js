// Chapter 2's battle shell (docs/CHAPTER2.md 11.2, C3, C4): its speakers (Hale's title by Chapter 1's ending), line
// banks, tip engine, the tips' Deep Tier context and the battle HUD's goal words. Importing this module registers it
// with ../shell.js; it is part of Chapter 2's lazily loaded client chunk (campaign2.js imports it), so Chapter 1 and
// skirmish players never download Chapter 2's tables.
import { registerChapter2 } from '../shell.js';
import { SPEAKERS2, BANKS2, speakersFor, goalHud2, goalRole2 } from './story.js';
import { createTips2, deepContext } from './tips.js';

/** Chapter 2's shell; Hale's title follows the legacy (2.2). */
export const make = (legacy = null) => ({ id: 2, speakers: speakersFor(legacy), banks: BANKS2, createTips: createTips2, deepContext, goalHud: goalHud2, goalRole: goalRole2 });
registerChapter2({ make, speakers: SPEAKERS2 });
export { make as shell2 };
