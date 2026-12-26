// The battle shell's chapter tables (docs/CHAPTER2.md 11.2, C3): the speakers, the radio line banks and the tip engine
// that comms.js, portraits.js, play.js and the campaign flows read. Pure data and plain functions (no DOM), so the
// Node tests can check them. One shell is active at a time; Chapter 1's is the default, so every Chapter 1 battle,
// skirmish and the tutorial behave exactly as before.
//
//   setShell(shell) / activeShell()   the shell of the battle on screen (play.js sets it when a campaign battle starts)
//   shellOf(client, given)            the shell for a battle: the one given, else by scenario.client.chapter (and
//                                     client.ending, Chapter 1's ending, for Hale's title)
//   speakerOf(id)                     the active speaker entry (a Chapter 2 id falls back to Chapter 2's table)
import { SPEAKERS, BANKS } from './story.js';
import { createTips } from './tips.js';
import { SPEAKERS2, BANKS2, speakersFor } from './ch2/story.js';
import { createTips2 } from './ch2/tips.js';

export const SHELL1 = Object.freeze({ id: 1, speakers: SPEAKERS, banks: BANKS, createTips });
/** Chapter 2's shell; Hale's title follows the legacy (2.2). */
export const shell2 = (legacy = null) => ({ id: 2, speakers: speakersFor(legacy), banks: BANKS2, createTips: createTips2 });

let active = SHELL1;
export function setShell(s) { active = s || SHELL1; return active; }
export const activeShell = () => active;
export const shellOf = (client, given = null) => given || (client && client.chapter === 2 ? shell2({ ending: client.ending }) : SHELL1);
export const speakerOf = (id) => active.speakers[id] || SPEAKERS2[id] || null;
