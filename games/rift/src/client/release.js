// Release switches (docs/CHAPTER2.md 11.6: Chapter 2 ships whole after C7). Until CHAPTER2_OPEN is true, the chapter
// select shows Chapter 2 as "Coming soon" and Continue never picks it; `#debug&ch2` in the URL, or
// window.__rift.chapter2() under #debug, opens it for e2e runs and reviewers. Flip the constant at release (and the
// assertion in test/client-split.test.js with it).
export const CHAPTER2_OPEN = false;

let debugOpen = false;
/** Is Chapter 2 playable on this page? */
export const chapter2Open = () => CHAPTER2_OPEN || debugOpen;
/** Open Chapter 2 on this page (the #debug switch only). */
export function openChapter2ForDebug() { debugOpen = true; }
