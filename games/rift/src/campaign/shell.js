// The battle shell's chapter tables (docs/CHAPTER2.md 11.2, C3): the speakers, the radio line banks and the tip engine
// that comms.js, portraits.js, play.js and the campaign flows read. Pure data and plain functions (no DOM), so the
// Node tests can check them. One shell is active at a time; Chapter 1's is the default, so every Chapter 1 battle,
// skirmish and the tutorial behave exactly as before.
//
// Chapter 2's tables live in its own lazily loaded part of the client (C4: esbuild code splitting, so a player who
// never opens Chapter 2 never downloads it): ch2/shell.js registers them here when it is imported (by campaign2.js,
// and by the Node tests that need them). Before that, a Chapter 2 battle cannot start, and Chapter 2's speaker ids are
// unknown (the portraits fall back to a neutral figure).
//
//   setShell(shell) / activeShell()   the shell of the battle on screen (play.js sets it when a campaign battle starts)
//   shellOf(client, given)            the shell for a battle: the one given, else by scenario.client.chapter (and
//                                     client.ending, Chapter 1's ending, for Hale's title)
//   speakerOf(id)                     the active speaker entry (a Chapter 2 id falls back to Chapter 2's table once
//                                     it is registered)
//   registerChapter2({ make, speakers })   ch2/shell.js: Chapter 2's shell factory and its speaker table
import { SPEAKERS, BANKS } from './story.js';
import { createTips } from './tips.js';

export const SHELL1 = Object.freeze({ id: 1, speakers: SPEAKERS, banks: BANKS, createTips });

let chapter2 = null; // { make(legacy) -> shell, speakers }
/** Chapter 2's tables (ch2/shell.js calls this once when it loads). */
export function registerChapter2(c) { chapter2 = c; }
/** Is Chapter 2's part of the client loaded? */
export const chapter2Loaded = () => !!chapter2;
/** Chapter 2's shell for a legacy (Hale's title follows it, 2.2). Throws before Chapter 2 is loaded. */
export function shell2(legacy = null) {
  if (!chapter2) throw new Error('Chapter 2 is not loaded');
  return chapter2.make(legacy);
}

let active = SHELL1;
export function setShell(s) { active = s || SHELL1; return active; }
export const activeShell = () => active;
export const shellOf = (client, given = null) => given || (client && client.chapter === 2 ? shell2({ ending: client.ending }) : SHELL1);
export const speakerOf = (id) => active.speakers[id] || (chapter2 && chapter2.speakers[id]) || null;
