// Chapter 2's words that the main bundle needs before the chapter's chunk loads (docs/CHAPTER2.md 3.1, C4): the
// chapter select's card and the Chapter 2 menu's load messages. Every other Chapter 2 text is in story.js, which
// re-exports these; keep this file to plain strings (it must not import anything from ch2/).

/**
 * The chapter select on the Campaign screen (3.1): the two chapter cards and their progress lines. `soon` is the
 * Chapter 2 card's word until the release switch (src/client/release.js) opens it.
 */
export const CHAPTERS_UI = {
  title: 'Campaign',
  c1: { kicker: 'Chapter 1', name: 'The Cinder Reach', blurb: 'Take the Reach back, one system at a time.' },
  c2: { kicker: 'Chapter 2', name: 'The Deep Draw', blurb: 'Eighteen months on, every vent roared. Follow it down, with Deep Tier units.' },
  soon: 'Coming soon',
  soonText: 'Chapter 2 is still being made. It will arrive complete in a later update.',
  notStarted: 'Not started',
  proving: 'The Proving',
  turn: 'Turn {turn} · Act {act}',
  finished: 'Finished: {ending}',
  open: 'Open',
  finishFirst: 'Play now, or finish Chapter 1 first to carry your choices.',
  finishedShort: 'Finished',
  // the Campaign screen's New campaign button while Chapter 2 is open: the menu under the cards is Chapter 1's (C8 review)
  newC1: 'New Chapter 1 campaign',
  continueAs: 'Chapter {n}: {label}',
};

/** Chapter 2's menu (its card opened from the chapter select). */
export const MENU2 = {
  title: 'Chapter 2: The Deep Draw',
  continue: 'Continue',
  newChapter: 'Start Chapter 2 again',
  newConfirm: 'Start Chapter 2 again? This Chapter 2 campaign will be lost. Chapter 1 is not touched.',
  reset: 'Reset Chapter 2',
  resetConfirm: 'Delete this Chapter 2 campaign? Chapter 1 is not touched.',
  back: 'Back',
  difficulty: 'Difficulty',
  restarted: 'This battle could not be resumed after an update. It starts again from its briefing.',
  loading: 'Loading Chapter 2…',
  loadFailed: 'Chapter 2 could not be loaded. Check the connection, then reload the page and try again.',
  unreadable: 'This Chapter 2 save could not be read, so Continue goes back to Chapter 1.',
};
