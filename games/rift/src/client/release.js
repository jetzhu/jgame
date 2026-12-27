// Release switches (docs/CHAPTER2.md 11.6). Chapter 2 shipped whole in C8 (2026-12-26): CHAPTER2_OPEN is true, so the
// chapter select's Chapter 2 card opens it for everyone and Continue may pick it. Set it back to false only to hide
// the chapter again: its card then says "Coming soon" and Continue never picks it, while `#debug&ch2` in the URL, or
// window.__rift.chapter2() under #debug, still opens it (test/client-split.test.js asserts the value).
export const CHAPTER2_OPEN = true;

let debugOpen = false;
/** Is Chapter 2 playable on this page? */
export const chapter2Open = () => CHAPTER2_OPEN || debugOpen;
/** Open Chapter 2 on this page (the #debug switch only). */
export function openChapter2ForDebug() { debugOpen = true; }
