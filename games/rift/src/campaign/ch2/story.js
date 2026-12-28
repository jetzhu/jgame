// Chapter 2 text, "The Deep Draw" (docs/CHAPTER2.md 2, 3, 6.4, 7, 9, 10). Pure: no DOM, no clock, no random. All of
// Chapter 2's player text lives here (as Chapter 1's lives in ../story.js); the rules, the battle builder and the
// legacy module emit ids with plain-data arguments, and these tables and helpers turn them into words.
//
// Conventions (as Chapter 1's story.js)
// - A line is [speakerId, text]. Speaker ids are the keys of SPEAKERS2. Radio lines fit 110 characters, a briefing
//   has one to three authored lines and at most 50 words, a beat at most four lines, an epilogue panel and a closing
//   card at most 40 words (test/campaign2-story.test.js).
// - Burl and Old Marrow write in lower case with full stops only (set in italics by the speaker entry). Burl says
//   "i", never "we", except in The Measure's lines, and never calls Old Marrow anything but "the singer". Orune is
//   "it" in every line, never "she".
// - A beat or a battle line that depends on the history is a variant object { by: ctxKey, <value>: lines, ... } (one
//   entry per value of DOMAINS[ctxKey]), optionally with extra: [{ if, at?, line }] like Chapter 1's.
// - {placeholders} are filled by fill().
// - Script entries follow Chapter 1's (5.5) plus the Chapter 2 trigger kinds of director.js: met (an enemy mechanic
//   first met, by eventTags), goalLeft (targets left), goalTime (survive time left), tagHp and tagLost (a tagged unit
//   of yours, e.g. Patience).
import { SPEAKERS, BANKS } from '../story.js';
import { SYSTEMS, KIT, TYPE_TAG } from './map.js';

// ---------------------------------------------------------------- seats, names, speakers

/**
 * Seat names in battle (players[].name, which the sim's own messages print, e.g. "... has been defeated"), by
 * ch2/setup.js seatName: an enemy seat by its power (or the Proving's brood), an allied seat by its kind, the militia
 * by whose it is (setup.js militiaOf).
 */
export const SEATS2 = {
  enemy: { T: 'The broods', L: 'The First Facet', B: 'The Charter Guard' },
  proving: 'The vent brood',
  ally: { mott: 'Mott\'s station', detachment: 'Strand\'s Detachment', burl: 'Burl\'s brood', orune: 'Orune\'s host', guard: 'The Charter Guard', brood: 'The Spindlewood brood' },
  militia: { mott: 'Mott\'s crews', hale: 'Hale\'s defectors', varga: 'Varga\'s yard crews' },
};
/** an allied seat's name (militia by whose it is) */
export const allyName = (kind, from = null) => (kind === 'militia' ? SEATS2.militia[from] || SEATS2.militia.varga : SEATS2.ally[kind] || kind);

/** The name of each battle tag (6.3) where a card or report shows it ({tag} in a line). */
export const TAG_NAMES = {
  casters: 'Field Fitters', deploy: 'Jackrigs', siege: 'Breakers', patience: 'Patience', destroy: 'Destroy the targets', survive: 'Survive',
  guard: 'Guard', rotted: 'Rotsap', seared: 'Searing', unfold: 'Heliostats', burrs: 'Burrs', bells: 'Carillon bells', shells: 'Enemy Breakers',
  brambles: 'Brambles', drain: 'The Rootmaw', cover: 'Covering Light',
};

/** What each site gives, as the card's reward noun ({site}). */
export const SITE_TEXT2 = {
  mooring: 'Patience\'s mooring', amber: 'an amber seam (one Deep core)', mast: 'the Sounding Mast (exact strengths)', radar: 'a radar (Recon reaches further)',
  springs: 'hot springs (+150 flux)', relay: 'a relay of the Sounding Line', brood: 'the spindle brood', shards: 'shard fields (+200 flux)',
  nursery: 'the nursery (Thornkin strikes end)', seat: 'the Facet\'s seat (Lattice strikes end)', drydock: 'the dry dock (the Board\'s files)', sink: 'the Sink',
};
const LOAN_NAMES = { jackrigs: 'two Jackrigs', breakers: 'two Breakers' };
const RISK_NAMES = { low: 'low', medium: 'medium', high: 'high' };

/** Chapter 1's six returning voices (Hale's full name changes with the legacy, 2.2) and the four new ones (2.3). */
export const SPEAKERS2 = {
  ...SPEAKERS,
  brask: {
    name: 'Brask', full: 'Commissioner Ottilie Brask', role: 'Union Board', faction: 'forge',
    color: '#f1ead6', rim: '#d4b25a', figure: '#2e2b26', initials: 'OB', glyph: 'keystone', silhouette: 'high collar', blip: 'board',
  },
  mott: {
    name: 'Mott', full: 'Surveyor Ansel Mott', role: 'Plumb Station', faction: 'forge',
    color: '#c08a6a', initials: 'AM', glyph: 'plumb', silhouette: 'spectacles', blip: 'forge',
  },
  burl: {
    name: 'Burl', full: 'Burl', role: 'Thornkin', faction: 'thorn',
    color: '#a4c84a', initials: 'B', glyph: 'seed', silhouette: 'small tendrils', blip: 'thorn', italic: true, wobble: true,
  },
  orune: {
    name: 'Orune', full: 'Eldest Orune of the First Facet', role: 'Lumen Accord', faction: 'lumen',
    color: '#b6a8f0', initials: 'EO', glyph: 'facets', silhouette: 'crown of shards', blip: 'lumen', shimmer: true,
  },
};

/** Hale's post by Chapter 1 ending (2.2): his speaker entry with that `full` name; colour and glyph stay Chapter 1's. */
export const HALE_FULL = { well: 'Deputy Commissioner Hale Corvane', watch: 'Liaison Hale Corvane', closing: 'Security Chief Hale Corvane' };
export const speakersFor = (legacy) => ({ ...SPEAKERS2, hale: { ...SPEAKERS2.hale, full: HALE_FULL[legacy && legacy.ending] || SPEAKERS2.hale.full } });

/**
 * {key} placeholders from `vars`: a system id under `sys` reads as its Chapter 2 name, a tag under `tag` as its
 * TAG_NAMES name, allied seat kinds under `allies` as their seat names, `site` as SITE_TEXT2, `items` as loan names,
 * `who` as a speaker's name; lists join with commas.
 */
export function fill(text, vars = {}) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => {
    if (!(k in vars)) return m;
    const v = vars[k];
    if (k === 'sys' && SYSTEMS[v]) return SYSTEMS[v].name;
    if (k === 'tag' && TAG_NAMES[v]) return TAG_NAMES[v];
    if (k === 'site' && SITE_TEXT2[v]) return SITE_TEXT2[v];
    if (k === 'who' && SPEAKERS2[v]) return SPEAKERS2[v].name;
    if (k === 'level' && RISK_NAMES[v]) return RISK_NAMES[v];
    if (k === 'items' && Array.isArray(v)) return v.map((x) => LOAN_NAMES[x] || x).join(', ');
    if (k === 'allies' && Array.isArray(v)) return v.map((a) => (typeof a === 'string' ? allyName(a) : allyName(a.kind, a.from))).join(', ');
    return Array.isArray(v) ? v.join(', ') : String(v);
  });
}

// ---------------------------------------------------------------- the story context

/** The values each variant key can take (the campaign2-story test checks every variant has them all). */
export const DOMAINS = {
  ending: ['well', 'watch', 'closing'],
  stance: ['pact', 'neutral', 'war'],
  relay: ['shut', 'restored', 'never'],
  wren: ['saved', 'besieged', 'fallen'],
  mott: ['here', 'gone'],
  compact: ['none', 'burl', 'orune', 'both'],
  board: ['board', 'charter', 'mutiny'],
  faction: ['thorn', 'lumen', 'forge'],
};

/**
 * The story context of a Chapter 2 state (pure): the legacy knobs, whether Mott is still at Plumb Station, the
 * Compacts, the road, and booleans for the `if` conditions (chime, burlSpoke, oruneSpoke, burlTrusts, newcomer).
 * `extra` adds battle fields (reserve, ...).
 */
export function ctxOf2(state, extra = {}) {
  const L = (state && state.legacy) || {};
  const v = (state && state.voices) || { burl: {}, orune: {} };
  const both = !!(v.burl.compact && v.orune.compact);
  return {
    ending: L.ending || 'watch', stance: L.stance || 'neutral', relay: L.relay || 'shut', wren: L.wren || 'saved', chime: !!L.chime,
    mott: state && state.flags && state.flags.plumb === 'fallen' ? 'gone' : 'here',
    compact: both ? 'both' : v.burl.compact ? 'burl' : v.orune.compact ? 'orune' : 'none',
    board: (state && state.board) || 'board',
    burlSpoke: !!v.burl.spoke, oruneSpoke: !!v.orune.spoke, burlTrusts: (v.burl.trust | 0) >= 1,
    newcomer: L.source !== 'played',
    ...extra,
  };
}

/** an `if` condition: a ctx key, '!key', or several joined by '&' (all must hold) */
const holds = (cond, ctx) => {
  if (!cond) return true;
  return cond.split('&').every((c) => (c[0] === '!' ? !ctx[c.slice(1)] : !!ctx[c]));
};
/** Lines of a plain or variant entry for a context (extras with `if` inserted; `at` before that index). */
export function linesOf(entry, ctx = {}) {
  if (!entry) return [];
  let base = Array.isArray(entry) ? entry : entry.by ? entry[ctx[entry.by]] || entry[DOMAINS[entry.by][0]] : entry.lines || [];
  base = (base || []).map((l) => [...l]);
  const extra = (!Array.isArray(entry) && entry.extra) || [];
  const ins = extra.filter((e) => holds(e.if, ctx));
  for (const e of ins.filter((x) => x.at != null).sort((a, b) => b.at - a.at)) base.splice(e.at, 0, [...e.line]);
  for (const e of ins.filter((x) => x.at == null)) base.push([...e.line]);
  return base;
}

// ---------------------------------------------------------------- the opening, act cards and recaps (3.1, 3.2)

export const OPENING2 = {
  title: 'Act I: Aftershock',
  text: 'Eighteen months after the Throat, every vent in the Reach went cold for a minute, then roared. Follow it down.',
};
export const ACT_CARDS2 = {
  1: { title: OPENING2.title, text: OPENING2.text },
  2: {
    title: 'Act II: The Sounding Line',
    text: 'A Board courier lands with crated siege kits stamped "for the Line". The Crane Hall opens in the Workshop.',
  },
  3: {
    title: 'Act III: The Sink',
    text: 'The Blind Crown glows from inside. Commissioner Brask has called a Hearing, and the Charter Guard is moving.',
  },
};

/** Without a recorded Chapter 1 (3.1): three panels tell it in brief, then the canon picker. */
export const RECAP_C1 = [
  ['varga', 'Kettle Yard, the last Union pump yard in the Cinder Reach, went silent. The Corps went in and found the swarm in the pump galleries, drinking the flux.'],
  ['penn', 'The Board\'s answer was Wellspring: blast the Rift wider and drink faster. Relay Six guided it to the Throat at Deepbriar, where the broods came up.'],
  ['varga', 'At the Throat the Corps chose. The Rift was fed, watched or closed. Eighteen months later the vents went cold for one minute, all at once.'],
];

/** The canon picker (3.2): one line per history, the badge, and the screen's labels. */
export const CANON_TEXT = {
  watch: { title: 'The Watch', line: 'You shut Relay Six and left the Rift open, watched and quiet.', badge: 'Suggested' },
  well: { title: 'The Well', line: 'You obeyed the Union Board. Wellspring runs at full scale.' },
  closing: { title: 'The Closing', line: 'You made peace with the Lumen Accord and closed the Throat.' },
};
export const PICKER2 = {
  chapter1: 'Chapter 1: The Cinder Reach', chapter2: 'Chapter 2: The Deep Draw',
  finishFirst: 'Play now, or finish Chapter 1 first to carry your choices.', newToRift: 'New to Rift? Play the Kettle Yard drill first (5 min).',
  drill: 'Play the drill', continueStory: 'Continue the story', different: 'Start from a different history',
  chooseDetail: 'Choose every detail', pick: 'Choose a history', start: 'Begin Chapter 2',
};

/** A recorded Chapter 1 as five short lines (3.1): ending, relay, Wren Hold, the Accord, the Board. */
export const RECAP_LINES = {
  ending: { well: 'Wellspring runs at full scale.', watch: 'The Throat is open, watched and quiet.', closing: 'You closed the Throat.' },
  relay: { shut: 'You shut Relay Six.', restored: 'You switched Relay Six back on.', never: 'Nobody reached Relay Six.' },
  wren: { saved: 'Wren Hold is planting again.', besieged: 'Wren Hold held out until someone opened the road.', fallen: 'Wren Hold fell. Strand is missing.' },
  stance: { pact: 'You signed the Pact with the Accord.', neutral: 'The Accord kept its distance.', war: 'You went to war with the Accord.' },
  favour: ['The Board has not forgiven you.', 'The Board is watching you.', 'The Board likes you, for now.', 'The Board likes you, for now.'],
};
export function recapLines(L) {
  return [RECAP_LINES.ending[L.ending], RECAP_LINES.relay[L.relay], RECAP_LINES.wren[L.wren], RECAP_LINES.stance[L.stance],
    RECAP_LINES.favour[Math.max(0, Math.min(3, L.favour | 0))]].filter(Boolean);
}

/** The consequence line of a history (3.2), by ch2/legacy.js consequenceLine id. */
export const CONSEQUENCE = {
  open: 'Every road is open.',
  drinking: 'The Sink is already drinking: the Draw (the Sink\'s pull, 8 pips to a level) starts {pips} pips up.',
  // both pip sources together (capped): one line, so the two never read as adding up (C4 review)
  drinking_restored: 'The Sink is already drinking and Relay Six feeds it: the Draw (the Sink\'s pull, 8 pips to a level) starts {pips} pips up, the most a history can give.',
  // names are glossed at their first mention: a newcomer meets none of them before the picker (C8 review)
  war: 'The Lattice, the crystal minds of the Lumen Accord, is at war with you, and Orune, eldest of its First Facet, starts at trust -1.',
  closing: 'The Lumen Accord trusts you; the Union Board does not. No flux from the Landing, your home base.',
  pact: 'The Pact with the Lumen Accord holds: the Facet Compact needs trust 1, not 2.',
  hale: 'Hale Corvane of the Union Board may testify.',
  restored: 'Relay Six was restored: the Draw (the Sink\'s pull, 8 pips to a level) starts {pips} pips up.',
  proof: 'Varga, your chief engineer, kept the relay logs: you start with 1 proof, evidence against the Union Board.',
  beacon: 'Colonel Strand of Wren Hold is lost somewhere below: the Quillfen battle becomes The Beacon, a rescue. Win it and he joins you.',
  strand_late: 'Colonel Strand of Wren Hold reaches you on turn 3.',
  measure_hard: 'The Measure, the ending that shares the Sink, is the hardest road.',
};
/** The consequence line as one sentence chain ("Every road is open. Hale may testify."). */
export const consequenceText = (list) => list.map((x) => fill(CONSEQUENCE[x.id] || '', x)).filter(Boolean).join(' ');

// ---------------------------------------------------------------- beats (2.6)

/**
 * Report, debrief and event beats. A card beat (undertow, act2, act3) also has `card` and `text`. Variant keys:
 * DOMAINS. Conditions in `extra`: ctxOf2 booleans plus `skipped` (the Proving was skipped).
 */
export const BEATS2 = {
  undertow: { card: OPENING2.title, text: OPENING2.text, lines: [] },
  proving: {
    by: 'ending',
    well: [
      ['brask', 'Commissioner Brask, Project Undertow. Eleven million homes run on flux, Commander. I keep them warm.'],
      ['hale', 'Output up four hundred percent, Commander. Then last night: zero. For one whole minute.'],
      ['varga', 'The Fitters are ours now. They weld while they walk. Keep them close behind the Walkers.'],
    ],
    watch: [
      ['brask', 'Commissioner Brask, Project Undertow. Eleven million homes run on flux, Commander. I keep them warm.'],
      ['varga', 'The Throat\'s been quiet since last spring. Last night it breathed in. I don\'t like a hole that breathes.'],
      ['varga', 'The Fitters are ours now. They weld while they walk. Keep them close behind the Walkers.'],
    ],
    closing: [
      ['brask', 'Commissioner Brask, Project Undertow. Eleven million homes run on flux, Commander. I keep them warm.'],
      ['varga', 'The Throat\'s been shut a year and a half. Last night every vent in the Reach coughed anyway.'],
      ['varga', 'The Fitters are ours now. They weld while they walk. Keep them close behind the Walkers.'],
    ],
    extra: [{ if: 'skipped', line: ['brask', 'No show today, then. The Fitters are signed over anyway. Learn them in the field.'] }],
  },
  ring: [
    ['penn', 'Five lights round a hole. Four lit. No, three. It\'s blinking, Commander.'],
    ['varga', 'That\'s the Sounding Line: five relays round the Blind Crown. The broods sit on most of them.'],
    ['varga', 'The Workshop opens next turn: deep cores buy new kit. Strikes still come with a turn\'s warning.'],
  ],
  mott_call: [
    ['mott', 'Ansel Mott. Surveyor. Thirty-one years ago I picked the spot at Deepbriar. They told me to write \'rock\'.'],
    // no turn count (the request card shows the deadline), and still true after a relief lost on turns 1-2
    ['mott', 'Plumb Station. Broods at the fence. We are holding. Not for long.'],
    ['varga', 'That\'s a request, Commander. Answer it in time and it pays. Leave it and it lapses.'],
  ],
  column: {
    by: 'wren',
    saved: [['strand', 'Wren militia, reporting. You\'ll want someone on the other road. That\'s us.']],
    besieged: [['strand', 'We walked out the far end once somebody opened it. Wren militia, reporting.']],
    fallen: [['strand', 'Found our own way down. Wren militia, what\'s left of it. Point us somewhere.']],
    extra: [{ line: ['varga', 'Strand\'s Detachment has its own token. Once he\'s settled in, he takes orders: take, raid or rest.'] }],
  },
  draw: [
    ['varga', 'Every lit relay pulls a little more. That gauge is how much. Every dark one pulls a little less.'],
    ['brask', 'Light it, Commander. Winter is long in the Reach.'],
    ['varga', 'Light pays cores and favour. Dark builds proof. The Draw decides which endings stay open.'],
  ],
  burl: {
    by: 'ending',
    well: [['burl', 'i was in the amber. the singer sang me. then the song went quiet. are you the ones who burn.']],
    watch: [['burl', 'i was in the amber. the singer sang me. then the song turned to the throat. are you the ones who burn.']],
    closing: [['burl', 'i was in the amber. the singer sang me. then the song went far. are you the ones who burn.']],
    extra: [{ line: ['varga', 'That voice is Burl. Every system we take from the broods, Burl will remember.'] }],
  },
  patience: [
    ['penn', 'She\'s slow, she\'s ugly, she fixes everything. I\'m calling her Patience.'],
    ['varga', 'The Long Haul lent her to us. Her hull carries over from battle to battle. Bring her home.'],
  ],
  recon: [
    ['penn', 'Give me one hop a turn and I\'ll tell you what\'s waiting. Not the flak, though. I don\'t fly into flak.'],
  ],
  orune: {
    by: 'stance',
    pact: [['orune', 'I was cold stone when your kind learned fire. Now I am going dark. You are the reason, or the cure.']],
    neutral: [['orune', 'I was cold stone when your kind learned fire. Now I am going dark. You are the reason, or the cure.']],
    war: [['orune', 'I was cold stone when your kind learned fire. You made war on the Ninth. Now I am going dark.']],
    extra: [{ line: ['orune', 'Dark one of your lamps, loud one. Then I will listen.'] }],
  },
  ilun_truth: {
    by: 'stance',
    pact: [
      ['ilun', 'I said the Closing would heal the far side. I did not say it would dim my kind. I asked anyway.'],
      ['ilun', 'Save the First Facet, Commander. I disagree with it. That is no reason to let it die.'],
    ],
    neutral: [['ilun', 'The Closing would have dimmed my kind. I knew, and I asked for it anyway.']],
    war: [
      ['ilun', 'I remain, and I watch. I said the Closing would heal the far side. It would have dimmed us too.'],
      ['ilun', 'Save the First Facet, Commander. Not for me. For what it still remembers.'],
    ],
    extra: [{ if: 'chime', at: 0, line: ['penn', 'Ilun\'s on the band. One shard\'s worth of her. Chime Deep is still dark.'] }],
  },
  listening: [
    ['penn', 'I keep the band open at night. The bells and the roots keep the same time. I don\'t know why.'],
    ['varga', 'Both of them listened to us this turn. Let\'s keep it that way.'],
  ],
  hearing_preview: [
    ['brask', 'When I call you in, I will ask one thing. Think about your answer before I ask.'],
    ['brask', 'Swear to the Charter and the Guard stands with you. Sign with the broods or the Facet and it will not.'],
  ],
  desperate: [
    ['orune', 'The light is thin. We will not wait for the loud ones to choose.'],
    ['varga', 'Draw three. The First Facet just turned on us, Commander.'],
  ],
  plumb_fallen: [
    ['varga', 'Plumb Station\'s gone dark. The broods have the mast.'],
    ['penn', 'No word from Mott. I\'ll keep the band open.'],
  ],
  drinking2: [
    ['penn', 'They\'re round the dead pylon, Commander. Drinking the cable. Like back in the Reach, only thinner.'],
    ['varga', 'Amber in the pit wall. One deep core for the Workshop. First of many, if Brask has her way.'],
  ],
  strand_found: [
    ['strand', 'You took your time. So did we.'],
    ['strand', 'Wren militia, what\'s left of it. We know the tunnels down here. Use us.'],
  ],
  act2: {
    card: ACT_CARDS2[2].title, text: ACT_CARDS2[2].text,
    by: 'ending',
    well: [['hale', 'Siege kits for the Line, Commander. The Commissioner wants those relays by spring.']],
    watch: [['hale', 'Siege kits for the Line. My name is on the cover sheet. I am trying to keep it there.']],
    closing: [['hale', 'Breakers and cranes. Everything you need to finish what your Closing started. Sign here.']],
    extra: [{ line: ['varga', 'The Crane Hall is in the Workshop now. Breakers, Commander. Proper siege guns.'] }],
  },
  logs: [
    ['varga', 'Test pulls. Every Undertow since spring, logged and signed. It\'s not the Rift breathing. It\'s us.'],
    ['penn', 'Every cold minute in the Reach. Somebody pulled every one of them.'],
  ],
  logs_signed: [
    ['brask', 'I signed every one. A minute of cold, so a century stays warm. I would sign them again.'],
    ['brask', 'Eleven million homes, Commander. Name the ones you would turn off.'],
  ],
  six_mouths: {
    by: 'mott',
    here: [['mott', 'The Throat fed the Reach. The other five feed nothing of ours. Until the Sink.']],
    gone: [['varga', 'The Throat fed the Reach. The other five feed nothing of ours. Until the Sink.']],
  },
  hale_review: [
    ['hale', 'I have read my review, Commander. All of it. I would rather not be its footnote.'],
    ['hale', 'Send Strand to rest near Brine Ladder. I can tell him what the Board keeps there.'],
  ],
  act3: {
    card: ACT_CARDS2[3].title, text: ACT_CARDS2[3].text,
    lines: [['brask', 'Swear to the Charter and the Corps eats for a century. Refuse, and you are a deserter with a nice ship.']],
  },
  three: [
    ['penn', 'Commander, the bells and the roots. Listen. They\'re singing the same tune.'],
    ['burl', 'i hear it. the bright one sings low. like the singer.'],
    ['orune', 'It is an old tune. Older than either of us.'],
  ],
  crown: {
    by: 'compact',
    none: [['varga', 'Lock\'s off. The valve\'s ours. Now what?']],
    burl: [['burl', 'the warm is here. under the gold. do not drink it all.'], ['varga', 'Lock\'s off. The valve\'s ours. Now what?']],
    orune: [['orune', 'The lock is broken. The light may choose again.'], ['varga', 'Lock\'s off. The valve\'s ours. Now what?']],
    both: [['burl', 'the warm is here. under the gold. do not drink it all.'], ['orune', 'The lock is broken. The light may choose again.'], ['varga', 'Lock\'s off. The valve\'s ours. Now what?']],
  },
  crown_hold: [
    ['brask', 'Fourteen minutes. The Crown held and the Sink drank its fill. Thank you, Commander.'],
    ['varga', 'The valve is still the Board\'s. Unless somebody finds the switch.'],
  ],
  sworn: [['brask', 'Good. Now hold the Crown when it fires. Everything that hates us will come at once.']],
  plead: [['brask', 'Your engineer\'s copies, and the Ledger. Thank you. That is what a second chance costs.']],
  mutiny: {
    by: 'ending',
    well: [['varga', 'Board\'s cut our pay. Patience is still ours. I checked the registry. I may have edited the registry.'], ['hale', 'Regrettable. I did like you, Commander.']],
    watch: [['varga', 'Board\'s cut our pay. Patience is still ours. I checked the registry. I may have edited the registry.'], ['hale', 'I am coming with you, Commander. A few of my people too.']],
    closing: [['varga', 'Board\'s cut our pay. Patience is still ours. I checked the registry. I may have edited the registry.'], ['hale', 'You shut the Throat. Let us call it even when the Sink runs.']],
  },
};
/** The lines of a beat event ({ k: 'beat', id, skipped? } or a bare id) for a story context. */
export function beatLines2(event, ctx = {}) {
  const id = typeof event === 'string' ? event : event && event.id;
  return linesOf(BEATS2[id], { ...ctx, skipped: !!(event && event.skipped) });
}

// ---------------------------------------------------------------- the target card, status lines, requests (10.1, 5.9)

/** Card lines (4.14) by id: reward, pros, cons, lose. */
export const CARD_TEXT = {
  holds: '{sys} holds (Garrison {gar}).',
  finale: 'The Blind Crown, and the end of the chapter.',
  walk: 'Spindlewood stays a brood, and Burl remembers.',
  relieve: 'Plumb Station, Mott and his Ledger.',
  site: '{sys}: {site}.',
  new: 'New: {tag}.',
  cut: 'They are cut off: half bank, one fort and Command step lower.',
  ally: 'Allies: {allies}.',
  escort: 'A squad of yours already stands at the brood.',
  support: 'Support {n}: more ore at the start.',
  patience: 'Patience flies at {hull} %.',
  loan: 'On loan: {items}.',
  hostile: 'Makes the First Facet hostile.',
  trust: 'Costs {who}\'s trust.',
  favour: 'Costs Board favour.',
  compactEnds: 'Ends any Compact with {who}.',
  thin: 'Support 1 only: a lean start.',
  hunger: 'Hunger {level}: they have +{ore} ore.',
  towers: '{n} towers.',
  tower: '1 tower.',
  // C8: the risk is the loss chance the stand-in measured (ch2/overrides.js PATIENCE_LOSS), never a guess from anti-air
  risk: 'Patience risk: {level}. Shot down in about {lost} of 10 battles like this.',
  riskPool: 'Patience risk: {level}. Shot down in about {lost} of 10 of her battles on {lvl}.',
  patienceFalls: 'If she falls: {dock} turns in dock.',
  standins: 'Stand-ins for what you have not met yet.',
  first: 'First attack around {at}.',
  lose: 'If you lose, {sys} stays theirs.',
  loseDefend: 'If you lose, {sys} falls.',
  loseRelieve: 'If you lose, Plumb Station holds one more turn, or falls.',
};

/** Report status lines (10.1) by id. */
export const STATUS = {
  strikeAnnounced: 'Strike on {sys} next turn, strength {S}.',
  strikeFell: '{sys} fell to the strike.',
  strikeHeld: '{sys} held the strike (Garrison {gar}).',
  drawLevel: 'The Draw reached level {level}.',
  plumbFallen: 'Plumb Station fell.',
  requestExpired: 'A request lapsed unanswered.',
  patienceBack: 'Patience is back from dock at {hull} %.',
  ownCutOff: '{sys} is cut off from the Landing.',
  latticeHostile: 'The First Facet is hostile now.',
  quiet: 'A quiet turn on the wheel.',
};

/** a card line's text */
export const cardLine = (line) => {
  const a = line.args || {};
  // the first attack's time arrives in ticks (setup.js cardLines): shown as m:ss (C4: the card printed "around 9600")
  if (line.id === 'towers' && a.n === 1) return CARD_TEXT.tower;
  if (line.id === 'riskPool') return fill(CARD_TEXT.riskPool, { ...a, lvl: (LEVEL_TEXT2[a.lvl] || { name: a.lvl }).name });
  return fill(CARD_TEXT[line.id] || line.id, line.id === 'first' && Number.isInteger(a.at) ? { ...a, at: `${Math.floor(a.at / 1200)}:${String(Math.floor(a.at / 20) % 60).padStart(2, '0')}` } : a);
};
/** a status line's text */
export const statusLine = (line) => fill(STATUS[line.id] || line.id, { ...line.args, sys: line.sys || '' });

/** Requests (5.9), each a line of the voice that asks. */
export const REQUESTS = {
  plumb: [['mott', 'Relieve Plumb Station before the broods break the fence.']],
  hungry_walk: [['burl', 'the gold ones burn my brood in the spindle trees. come. walk with me.']],
  dark_one: [['orune', 'Dark one lamp of the Line. One. Then I will believe you.']],
  quiet_word: [['hale', 'Send Strand to rest near Brine Ladder. I will tell him what the Board keeps there.']],
  survey: [['brask', 'Survey a lit relay for the Board. I want numbers, Commander, not stories.']],
};

// ---------------------------------------------------------------- tips (ADVANCED 9.3, CHAPTER2 6.2-6.4)

/**
 * The battle tips of Chapter 2 (ch2/tips.js decides when): ADVANCED 9.3's eight (casters, marker, deploy, brambles,
 * seared, rotted, patience, cover) and one per battle tag of 6.3, so every tag has its tip. `touch` replaces `text`
 * when the last input was a finger or a pen (docs/TOUCH.md 7.4).
 */
export const TIPS2 = {
  casters: { speaker: 'varga', text: 'Fitters weld machines on their own. Q (or tap Brace): halve blast damage in an area.',
    touch: 'Fitters weld machines on their own. Tap Brace, then tap twice where it should land.' },
  marker: { speaker: 'varga', text: 'A dashed ring is incoming fire. Move out before it lands.' },
  deploy: { speaker: 'varga', text: 'A Jackrig anchors itself when flyers come. It cannot shoot ground while anchored.' },
  siege: { speaker: 'varga', text: 'Breakers lob delayed shells and cannot hit close. Keep a screen in front of them.' },
  patience: { speaker: 'varga', text: 'Patience\'s cranes mend machines below her. She cannot shoot air: keep escorts.' },
  destroy: { speaker: 'varga', text: 'Destroy the marked targets to win. The rest of their base can wait.' },
  survive: { speaker: 'varga', text: 'Hold until the timer runs out, and keep the guarded structure standing.' },
  guard: { speaker: 'varga', text: 'A guarded structure is marked. If it falls, the battle is lost.' },
  rotted: { speaker: 'varga', text: 'Rotted: weaker armour, and repairs work at half speed. Pull back and repair later.' },
  seared: { speaker: 'varga', text: 'Shatter Tone hits through armour and sears: Patience cannot mend the seared. Spread out.' },
  unfold: { speaker: 'penn', text: 'A Heliostat is weak while it unfolds. Hit it then.' },
  burrs: { speaker: 'varga', text: 'Burrs slow. Use splash, or outrange them.' },
  bells: { speaker: 'varga', text: 'No infantry into the bells. A Carillon rings at ground troops that come close.' },
  shells: { speaker: 'varga', text: 'Enemy Breakers cannot fire close. Get under their shells.' },
  brambles: { speaker: 'varga', text: 'Thorn brambles grind whatever stays inside. Step out. Brace halves them.' },
  drain: { speaker: 'varga', text: 'The Rootmaw heals on what it bites. Kite it, and never feed it a clump.' },
  cover: { speaker: 'varga', text: 'A Gloriole holding still shields its escort. Break the light or make it move.' },
};
/** One tip per battle tag (6.3, 6.4), plain text: the briefing's tip preview. */
export const TAG_TIPS = Object.fromEntries(Object.entries(TIPS2).filter(([k]) => k !== 'marker').map(([k, v]) => [k, v.text]));

/** 3.3: one extra Varga sentence for a newcomer (no recorded Chapter 1) the first time a report uses each idea. */
export const TEACH2 = {
  favour: [['varga', 'Board favour buys dispatches and kit. Win for the Board and it grows.']],
  supply: [['varga', 'A system cut off from the Landing fights at half strength and feeds nobody.']],
  garrison: [['varga', 'Garrison holds a system against a strike of its strength or less.']],
  strikes: [['varga', 'Strikes come with a turn\'s warning. Defend the system, or post a Reserve there.']],
  reserves: [['varga', 'A Reserve: commit it to a battle, or post it on a system as Garrison.']],
};

/**
 * Why a button or toggle is disabled (the line under it, 5.3-5.9), by the reason ids the rules return. A {turn} is the
 * rules' own turn (reasonLine2 with RULES.workshopFrom or RULES.reconFrom), never a number written here.
 */
export const REASONS2 = {
  buy: { done: 'Done.', hidden: 'Not yet.', level3: 'Level III needs the Crane Hall and Act III.', top: 'At the top level.', cores: 'Not enough cores.', turn: 'One purchase a turn.', phase: 'Not now.', early: 'The Workshop opens on turn {turn}.', unknown: 'Unknown item.' },
  patience: { none: 'Patience is not with you yet.', dock: 'Patience is in dock.', hull: 'Patience needs 50 % hull to fly.', reach: 'Too far from your supply.', firstFlight: 'Her first flight cannot be into a new set piece.' },
  join: { none: 'The Detachment is not with you.', rest: 'The Detachment is resting.', starts: 'This map has no room for another force.', far: 'Too far: march the Detachment next to it first (Orders).', full: 'No room for another ally in this battle.' },
  compact: { signed: 'Signed.', silent: 'Has not spoken yet.', closed: 'Closed for good.', sworn: 'You swore to the Board.', draw: 'The Draw is too deep.', trust: 'Needs trust 2.', phase: 'Not now.', unknown: 'Unknown.' },
  hearing: { compact: 'You hold a Compact: refusing is the only answer left.', favour: 'Swear needs favour 1 or more.', plead: 'Plead is for favour 0.', unknown: 'Unknown.' },
  recon: { early: 'Recon opens on turn {turn}.', phase: 'Not now.', flown: 'Penn has flown this turn.', grounded: 'Penn is grounded this turn.', yours: 'Already yours.', reach: 'Out of reach.', unknown: 'Unknown.', flak: 'Flak likely: Penn is grounded next turn.', jam: 'Jamming likely: the report may be thin.' },
  detach: { none: 'The Detachment is not with you.', phase: 'Not now.', ordered: 'One order a turn.', rest: 'Resting.', where: 'Only at a system you hold.', early: 'Orders open soon.', target: 'Not a target.', fort: 'Not a relay, fortress or capital.', order: 'Unknown order.', band: 'The odds are not good enough.', far: 'Too far from the Detachment.', request: '{who} asked you to fight here yourself.' },
};

/** A disabled reason's text: REASONS2[group][id] filled from vars ({ turn }). */
export const reasonLine2 = (group, id, vars = {}) => fill((REASONS2[group] || {})[id] || '', vars);

/** The militia of a Mutiny without a Compact (5.5), by setup.js militiaOf. */
export const MILITIA2 = { mott: 'Mott\'s station crews, with rifles from the mast.', hale: 'Hale\'s defectors, still in Board grey.', varga: 'Varga\'s yard crews, with whatever they could carry.' };

/** The Workshop screen (10.4): each item's name and one line. */
export const WORKSHOP_TEXT2 = {
  fitters: { name: 'Field Fitters', line: 'Casters: weld, Brace. Granted by the Proving.' },
  jackrigs: { name: 'Jackrigs', line: 'Anchor against flyers.' },
  weapons: { name: 'Weapons', line: 'Every unit hits harder.' },
  armor: { name: 'Armor', line: 'Every unit takes less.' },
  crane: { name: 'Crane Hall', line: 'Breakers: delayed siege shells.' },
  crews: { name: 'Field Crews', line: 'Two more Engineers in every battle.' },
  barrels: { name: 'Long Barrels', line: 'Riflemen reach further.' },
  anchors: { name: 'Deep Anchors', line: 'Jackrigs anchor faster.' },
  fuses: { name: 'Short Fuses', line: 'Breaker shells land sooner.' },
  burners: { name: 'Afterburners', line: 'Hawks fly faster.' },
  slips: { name: 'Dock Slips', line: 'Build your own Dockbarge in battle.' },
  forward: { name: 'Forward Base', line: 'Start every battle with a second Barracks and a Turret.' },
};

// ---------------------------------------------------------------- choice cards and result lines (5.2-5.12, 10.1-10.4)

/**
 * The light-or-dark card (5.2): in the debrief when you first take a relay, a two-button card like Relay Six. Each
 * button lists what it gains and costs; an item with `voice` is a trust change, shown only once that voice has spoken
 * (5.4). `fx` is each relay's own line (5.2; `trust`: whose trust +1 darking it also gives), `darken` the later choice
 * to dark a relay you lit.
 */
export const RELAY2 = {
  title: '{sys}: light or dark?',
  prompt: 'The relay is ours. Light it for the Board, or weld it shut.',
  light: {
    label: 'Light it',
    gains: [{ text: '+1 Deep core (once).' }, { text: 'Board favour +1.' }, { text: `Relay battery: +${KIT.battery} flux in every battle it supports.` }],
    costs: [{ text: 'The Draw gains 1 pip more a turn.' }, { text: 'Orune\'s trust -1.', voice: 'orune' }],
    reply: [['brask', 'Thank you, Commander. Somewhere in the Reach a furnace just stayed lit.']],
  },
  dark: {
    label: 'Dark it',
    gains: [{ text: 'Proof +1.' }, { text: 'Orune\'s trust +1.', voice: 'orune' }, { text: 'The Draw gains 1 pip less a turn.' }],
    costs: [{ text: 'Board favour -1.' }],
    reply: [['varga', 'Welded shut. It won\'t pull for anyone now.'], ['brask', 'Noted, Commander. Winter will note it too.']],
  },
  fx: {
    gall: { lit: 'Board crews: +1 Gun Turret in every forward base it supports.', trust: 'burl' },
    chalk: { lit: 'Board beacons: Penn is never grounded over Board systems.', dark: 'Recon reaches one lane farther.' },
    ladder: { lit: 'The Charter depot: +1 Reserve, once.', dark: 'Board barrage strength -1.' },
    fathom: { lit: 'Board siege crews: 1 Breaker on loan in every battle it supports.', dark: 'The root lane from Cullet Pit to Fathom Weir opens.', trust: 'burl' },
    mirror: { lit: '+1 Reserve, once.', dark: 'Lattice strike strength -1.' },
  },
  darken: {
    label: 'Dark it now',
    text: 'Board favour -1, and the Board claws back its core (at 0 cores, favour -1 more). No proof, no trust.',
    reply: [['varga', 'Welded shut. The Board took its core back on the way out.']],
  },
  never: 'A dark relay stays dark. Varga welds it shut.',
};
/** The light-or-dark card's lines for one relay and story context: { title, prompt, light, dark } with plain strings. */
export function relayCard2(sys, ctx = {}) {
  const spoke = { orune: !!ctx.oruneSpoke, burl: !!ctx.burlSpoke };
  const keep = (items) => items.filter((x) => !x.voice || spoke[x.voice]).map((x) => x.text);
  const fx = RELAY2.fx[sys] || {};
  const side = (k, extra) => ({ label: RELAY2[k].label, gains: [...keep(RELAY2[k].gains), ...extra], costs: keep(RELAY2[k].costs), reply: RELAY2[k].reply.map((l) => [...l]) });
  const darkFx = [...(fx.dark ? [fx.dark] : []), ...(fx.trust && spoke[fx.trust] ? [`${SPEAKERS2[fx.trust].name}'s trust +1.`] : [])];
  return { title: fill(RELAY2.title, { sys }), prompt: RELAY2.prompt, light: side('light', fx.lit ? [fx.lit] : []), dark: side('dark', darkFx) };
}

/** The Ledger card (5.12): in the debrief after Plumb Station is relieved. Opening it answers who ordered the drill. */
export const LEDGER2 = {
  title: 'Mott\'s Ledger',
  lines: [
    ['mott', 'Survey order, thirty-one years ago. Board Survey Office. Site the drill at Deepbriar. Write "rock".'],
    ['mott', 'The order cites an older survey. Its stamp says Survey Zero. No office owns that stamp.'],
    ['varga', 'Hand it over and the Board pays. Keep it and it\'s proof. Your call, Commander.'],
  ],
  hand: {
    label: 'Hand it to the Board', text: 'Board favour +1, +2 Deep cores. Mott goes quiet.',
    reply: [['brask', 'Thank you. The Survey Office will be glad to have it back on its shelf.'], ['mott', 'Thirty-one years. Filed again.']],
  },
  keep: {
    label: 'Keep it', text: 'Board favour -1, proof +1. Mott stays: Plumb Station shows exact strength everywhere.',
    reply: [['mott', 'Good. The mast stays on. I will read you every figure in it.']],
  },
};

/** The Compact offer cards (5.4), like Chapter 1's Pact: the voice's offer, what it gives and costs, when it closes. */
export const COMPACT2 = {
  burl: {
    title: 'The Root Compact',
    offer: [['burl', 'you came when i called. share the deep with my broods. i will share the roots.']],
    gain: [
      'The broods are neutral: no Thornkin strikes, and their systems block nothing.',
      'Root lanes: Fathom Weir is one lane from Cullet Pit.',
      'Burl\'s brood fights beside you once, and again at the Crown.',
      'Half of The Measure.',
    ],
    pay: ['Board favour -1.', 'Cullet Pit is ceded, with its amber seam.', 'Any Compact means Mutiny at the Hearing.'],
    closes: 'The offer closes if you assault Amberdeep.',
    sign: 'Sign the Root Compact', later: 'Not now',
    reply: [['burl', 'share. i will remember the word.']],
  },
  orune: {
    title: 'The Facet Compact',
    offer: [['orune', 'You darked a lamp. Dark them all, and my light will stand beside yours.']],
    gain: [
      'The First Facet is neutral: no Lattice strikes.',
      'Supply through Lattice space.',
      'Orune\'s host fights beside you once, and again at the Crown.',
      'Half of The Measure.',
    ],
    pay: ['Board favour -1.', 'Relays you lit go dark, and the Board takes their cores back.', 'Any Compact means Mutiny at the Hearing.'],
    closes: 'The offer closes if you assault Oldlight.',
    sign: 'Sign the Facet Compact', later: 'Not now',
    reply: [['orune', 'Then we are bound. I have not been bound to anything in a long time.']],
  },
};

/** Patience's refit choice (5.6, after her 2nd and 4th battle survived) and the free repair. */
export const REFIT2 = {
  title: 'Refit Patience',
  prompt: 'She came through again. Pick one refit. It stays with her.',
  crane: { label: 'Crane crew', text: '2 Engineers start under her.' },
  flak: { label: 'Flak escort', text: '2 Jackrigs start with her.' },
  magazine: { label: 'Deep magazine', text: 'Her battles start with 200 extra flux.' },
  repair: { label: 'Refit', text: '1 Deep core: +25 % hull.' },
  reply: [['varga', 'Done. She\'ll grumble about it for a week.']],
};

/** Recon's result (5.7): Penn's line after a flight, by the flight's risk. */
export const RECON2 = {
  none: ['penn', 'Over {sys} and back. Exact numbers, this turn and the next.'],
  flak: ['penn', 'Got the numbers on {sys}. Got flak too. I\'m grounded next turn.'],
  jam: ['penn', 'Charter airspace. They don\'t shoot, they just jam me.'],
};

/** The Workshop screen's fixed words (10.4); item names and lines are WORKSHOP_TEXT2. */
export const WORKSHOP_UI2 = {
  title: 'Workshop', top: 'Cores {cores} · one purchase this turn', bought: 'Bought this turn.', done: 'Done',
  needs: 'Needs: {needs}.', helps: 'Helps: {list}.', helpsMore: '{n} more', gives: 'Gives', teaches: 'Teaches', confirm: 'Arrives next battle.', confirmUnit: 'You can build {name} from the next battle. {n} arrive pre-placed in the first battle with nothing else new to teach.', buy: 'Buy · ⬢ {cost}',
};

/**
 * The Voices row's sheets (10.1): each voice's title, a quote, its stance by state, and the fixed words of the sheet.
 * A trust line shows only once that voice has spoken (5.4); before, `silent`. Brask's sheet carries the Hearing
 * preview (the `hearing_preview` beat's lines) from the Act II card.
 */
export const VOICES2 = {
  brask: {
    title: 'Commissioner Brask', quote: ['brask', 'I keep them warm, Commander. What do you keep?'],
    stance: { board: 'The Board: she pays for the war.', charter: 'Sworn: the Charter road.', mutiny: 'Mutiny: the Board is against you.' },
  },
  burl: {
    title: 'Burl of the deep broods', quote: ['burl', 'i was in the amber. the singer sang me.'],
    stance: { hostile: 'Hostile: the broods strike.', compact: 'Neutral under the Root Compact.' },
    silent: 'Burl has not spoken yet.',
  },
  orune: {
    title: 'Eldest Orune of the First Facet', quote: ['orune', 'I was cold stone when your kind learned fire.'],
    stance: { neutral: 'Neutral, and watching.', hostile: 'Hostile: the First Facet strikes.', compact: 'Neutral under the Facet Compact.' },
    silent: 'Orune has not spoken yet.',
  },
  trust: 'Trust {trust} of {need}.',
  request: 'Asks: {ask}.',
  compact: 'A Compact would cost: {cost}',
  preview: 'When she calls you in',
};

/** The star map header's chips and road badges (10.1). */
export const HEADER2 = {
  turn: 'Turn {turn}', favour: 'Favour {favour}', cores: 'Cores {cores}', reserves: 'Reserves {reserves}', draw: 'Draw {level}', pace: '+{pace}/turn',
  road: { charter: 'Charter road', mutiny: 'Mutiny' },
  roadShort: { charter: 'Charter', mutiny: 'Mutiny' },
  notes: {
    turn: 'Each turn: free orders, then one operation, then the enemy moves.',
    favour: 'Board favour buys kit and dispatches. Win for the Board to keep it.',
    road: 'The road you chose at the Hearing.',
    cores: 'Deep cores buy Workshop kit, one purchase a turn.',
    reserves: 'Reserves commit to a battle or post to a system.',
  },
};

/** The Endings sheet (10.1): one row per ending, with the numbers behind each gate. */
export const ENDINGS_SHEET2 = {
  title: 'Endings',
  well: 'Always open.',
  breaking: 'Proof {proof} of {need}.',
  breakingSworn: 'Proof {proof} of {need} ({sworn} if you swear).',
  // {storm}: not sworn to the Board, so Storm the Crown can still be fought (C4 review: "Storm the Crown ✓" read as won)
  measure: 'Burl\'s Root Compact {root}, Orune\'s Facet Compact {facet}, Draw 3 or less {draw}, not sworn to the Board {storm}; then win Storm the Crown.',
  measureClosed: 'Closed: {why}.',
  closedWhy: { draw: 'the Draw passed 3', charter: 'you swore to the Board' },
  trustOf: '(trust {trust} of {need})',
  yes: '✓', no: '✗',
  projection: 'At this pace the Draw reaches {list}.',
  reachOne: '{level} on turn {turn}',
  still: 'At this pace the Draw stays where it is.',
  closesMeasure: 'Level 4 closes The Measure.',
};
/** The Endings sheet's lines from rules.endingsSheet (pure): { well, breaking, measure, projection }. */
export function endingsLines2(sheet, { facetNeed = 2, burlNeed = 2 } = {}) {
  const T = ENDINGS_SHEET2;
  const tick = (ok) => (ok ? T.yes : T.no);
  const b = sheet.breaking;
  const breaking = !b.road && b.needIfSworn !== b.need ? fill(T.breakingSworn, { proof: b.proof, need: b.need, sworn: b.needIfSworn }) : fill(T.breaking, b);
  const m = sheet.measure;
  const withTrust = (ok, trust, need) => (ok ? T.yes : `${T.no} ${fill(T.trustOf, { trust, need })}`);
  const measure = m.closed
    ? fill(T.measureClosed, { why: m.drawOk ? T.closedWhy.charter : T.closedWhy.draw })
    : fill(T.measure, { root: withTrust(m.root, m.burlTrust, burlNeed), facet: withTrust(m.facet, m.oruneTrust, facetNeed), draw: tick(m.drawOk), storm: tick(m.storm) });
  const reach = Object.entries(sheet.projection.reach || {}).filter(([, t]) => t !== null)
    .map(([level, turn]) => fill(T.reachOne, { level, turn }));
  const list = reach.length > 1 ? `${reach.slice(0, -1).join(', ')} and ${reach[reach.length - 1]}` : reach.join('');
  let projection = reach.length ? fill(T.projection, { list }) : T.still;
  if (reach.length && !m.closed && sheet.projection.reach[4] != null) projection += ` ${T.closesMeasure}`;
  return { well: T.well, breaking, measure, projection };
}

/**
 * Result lines (10.3): the debrief's and the free actions' outcomes, by rules event kind. Each is a template filled
 * from the event (system ids under `sys` read as names), or a function of the event. NO_RESULT2 lists the kinds that
 * have their own text elsewhere (beats, act cards, the Hearing) or none.
 */
const sign = (d) => (d > 0 ? `+${d}` : `${d}`);
export const RESULTS2 = {
  gain: (e) => (e.walk ? 'Spindlewood is ours, and the brood lives.'
    : e.sys === 'plumb' ? (e.keep ? 'Plumb Station is ours, mast and all: it joins at Garrison 2.' : 'Plumb Station is ours, but the mast fell: it joins at Garrison 1.')
      : fill('{sys} is ours: {site}.', { sys: e.sys, site: SYSTEMS[e.sys] ? SYSTEMS[e.sys].site : '' })),
  failed: (e) => fill('The turn is spent, and {sys} is as strong as before.', e),
  held: (e) => fill('{sys} holds (Garrison {gar}).', e),
  lost: (e) => fill('{sys} is lost.', e),
  fortify: (e) => fill('{sys} fortified: Garrison {gar}.', e),
  post: (e) => fill('A Reserve is posted on {sys}: Garrison {gar}.', e),
  favour: (e) => (e.changed ? `Board favour ${sign(e.delta)}.` : null),
  cores: (e) => (e.changed ? `Deep cores ${sign(e.delta)}.` : null),
  proof: (e) => (e.changed ? `Proof ${sign(e.delta)}.` : null),
  trust: (e) => (e.changed ? `${SPEAKERS2[e.who] ? SPEAKERS2[e.who].name : e.who}'s trust ${sign(e.delta)}.` : null),
  reserve: (e) => (e.added > 0 ? `+${e.added} Reserve.` : 'No room for another Reserve.'),
  dispatch: (e) => (e.added > 0 ? `The Board sends ${e.added === 1 ? 'one Reserve company' : `${e.added} Reserve companies`}.` : e.n > 0 ? 'The Board has companies for you, but your Reserves are full.' : null),
  relief: (e) => (e.by === 'varga' ? 'Varga has scraped together a relief company for the next battle.' : 'The Board offers a relief company for the next battle.'),
  patience: () => 'Patience is with you: the Long Haul lowered her to the Landing.',
  patienceHull: (e) => fill('Patience came home at {hull} %.', e),
  patienceLost: () => `Patience was destroyed: ${KIT.patienceDock} turns in dock.`,
  refit: (e) => fill('Patience refitted: {hull} %.', e),
  refitPick: (e) => `${(REFIT2[e.choice] || {}).label || e.choice}: ${(REFIT2[e.choice] || {}).text || ''}`.trim(),
  ceded: () => 'Cullet Pit goes back to the broods, with its amber seam.',
  relay: (e) => (e.facet ? fill('{sys} goes dark for the Facet. The Board took its core back.', e)
    : e.clawback ? fill('{sys} is dark now. The Board took its core back.', e)
      : fill(e.choice === 'light' ? '{sys} is lit.' : '{sys} is dark.', e)),
  compact: (e) => `${(COMPACT2[e.who] || {}).title || 'The Compact'} is signed.`,
  ledger: (e) => (e.choice === 'kept' ? 'You kept Mott\'s Ledger.' : 'The Ledger went to the Board.'),
  request: (e) => (REQUEST_TITLES[e.id] ? `New request: ${REQUEST_TITLES[e.id]}.` : null),
  requestDone: (e) => (REQUEST_TITLES[e.id] ? `Request answered: ${REQUEST_TITLES[e.id]}.` : null),
  take: (e) => fill('Strand\'s Detachment took {sys}. It holds at Garrison 1.', e),
  raid: (e) => fill('Strand\'s Detachment raided {sys}: a weaker bank and one tower fewer in the next battle there.', e),
  rest: (e) => fill('Strand\'s Detachment rests at {sys}.', e),
  detachMove: (e) => (e.joined ? fill('Strand\'s Detachment stays at {sys}, where it fought.', e) : fill('Strand\'s Detachment marched to {sys}.', e)),
  detachBack: (e) => fill('Strand\'s Detachment fell back to {sys}.', e),
  buy: (e) => `${(WORKSHOP_TEXT2[e.item] || {}).name || e.item}${e.up ? ` ${['', 'I', 'II', 'III'][e.up] || e.up}` : ''}: ready for the next battle.`,
  recon: (e) => fill(RECON2[e.risk || 'none'][1], e),
  hostile: () => STATUS.latticeHostile,
  result: (e) => (e.withdrawn ? fill('We pulled out of {sys}.', e) : !e.won && e.fought ? RESULTS2.failed(e) : null),
  purged: () => 'The Charter Guard burned the Spindlewood brood. Spindlewood is the Board\'s now.',
  skipped: (e) => fill('No strike next turn: we broke their strike force at {sys}.', e),
  patienceRepair: (e) => fill('Patience repaired to {hull} %.', e),
};
/** Each request's terms on its card (5.9, C6): the ask, the reward and what ignoring it costs. */
export const REQUEST_TERMS = {
  plumb: { ask: 'Relieve Plumb Station.', reward: 'Mott\'s Ledger, and Plumb\'s mooring.', penalty: 'Plumb falls to the broods; the Ledger is lost.' },
  hungry_walk: { ask: 'Fight the Charter Guard\'s purge at Spindlewood.', reward: 'Burl trust +1; Spindlewood is yours.', penalty: 'Burl trust -1; the brood is burned.' },
  dark_one: { ask: 'Dark one lamp of the Line, or leave the next one dark.', reward: 'Orune trust +1.', penalty: 'Orune trust -1.' },
  quiet_word: { ask: 'Rest Strand\'s Detachment next to Brine Ladder.', reward: 'Hale\'s testimony: proof +1.', penalty: 'The chance passes.' },
  survey: { ask: 'Fortify a lamp you lit.', reward: 'Board favour +1 and a Deep core.', penalty: 'Board favour -1.' },
};
/** Each request's short title (a result line and the request card's heading). */
export const REQUEST_TITLES = { plumb: 'relieve Plumb Station', hungry_walk: 'the Hungry Walk', dark_one: 'dark one lamp', quiet_word: 'a quiet word', survey: 'survey a lit relay' };
/**
 * The rules events whose words live elsewhere: beats, act cards, the Hearing card and the ending have their own text;
 * the enemy phase's strike, Draw, Plumb, request and cut-off events are report status lines (STATUS, rules.statusLines);
 * `op` (your own operation, replayed), `drawPips` (the Draw chip) and `restart` (the battle starts again from its
 * briefing) show none.
 */
export const NO_RESULT2 = ['beat', 'act', 'hearing', 'ending', 'announce', 'strike', 'drawLevel', 'plumbFallen', 'requestExpired', 'patienceBack', 'cut', 'uncut', 'op', 'drawPips', 'restart'];
/** A result line's text for a rules event, or null (no line for this event). */
export function resultLine2(e) {
  const f = e && RESULTS2[e.k];
  return f ? f(e) : null;
}
/** Penn's radio line after a Recon flight ([speaker, text]). */
export const reconLine2 = (e) => { const l = RECON2[(e && e.risk) || 'none'] || RECON2.none; return [l[0], fill(l[1], e || {})]; };

// ---------------------------------------------------------------- the Hearing, endings, epilogue, hook (2.5, 9)

/** The Hearing (10.3): a full-screen card with three buttons, each with what it costs later. */
export const HEARING = {
  title: 'The Hearing',
  lines: [['brask', 'Swear to the Charter and the Corps eats for a century. Refuse, and you are a deserter with a nice ship.']],
  swear: 'Swear', plead: 'Plead', refuse: 'Refuse',
  cost: {
    swear: 'The Charter road: the Guard fights beside you. The Breaking will need proof {charter}.',
    plead: 'The Charter road, paid with proof: {pleadCost} proof, and the Ledger if you kept it.',
    refuse: 'Mutiny: the Board turns on you. The Breaking needs proof {mutiny}.',
    militia: 'With no Compact, a militia stands with you at the Crown.',
  },
};

export const ENDINGS2 = {
  well: { title: 'The Deep Well', line: 'The Reach stayed warm for a hundred winters. Under the far side, the deep went cold, and nobody went down to look.',
    decide: 'Let the Sink run in full.', needs: 'Always open.' },
  breaking: { title: 'The Breaking', line: 'The Sink came down in one long night. The Board came down in a longer year. The Reach learned to be cold.',
    decide: 'Break the Sink.', needs: 'Proof {need}.' },
  measure: { title: 'The Measure', line: 'Three peoples shared one well and argued about it every year. That was the peace.',
    decide: 'Turn the Sink down to a measured draw.', needs: 'Both Compacts, Draw 3 or less, Storm the Crown.' },
};
/** The decision's lines (2.5), before the ending's closing card. */
export const DECISION2 = {
  title: 'The valve',
  lines: [['varga', 'The lock is gone. Whatever we set now stays set. Your call, Commander.']],
  charterBreaking: [['brask', 'You held it for fourteen minutes just to break it yourself?'], ['varga', 'Somebody had to hold the door while I found the switch.']],
};

/** Epilogue panels (9.2) by rules.epilogue flags; each panel at most 40 words. */
export const EPILOGUE2 = {
  ending: {
    well: [['brask', 'Eleven million homes stayed warm. Thank you, Commander.'], ['burl', 'cold. so cold. where is the floor.']],
    well_broken: [['burl', 'you said share.'], ['varga', 'Orune\'s frame went dark and stayed dark. The Compacts were broken at the Crown.']],
    breaking: [['brask', 'I asked you which homes. You did not answer. You only broke the question.'], ['varga', 'We learned to build lean. Again.']],
    measure: [['varga', 'We learn to build lean. We\'ve done it before.'], ['orune', 'Three voices. One measure. The light keeps.'], ['burl', 'we. not i. we.']],
  },
  strand: {
    home: ['strand', 'Home with the Wren militia for planting. I\'m told I\'m bad at it.'],
    fallen: ['varga', 'He went down with his rifles, facing the right way.'],
    never: ['penn', 'Strand was never found. I still leave the band open at night.'],
  },
  patience: {
    none: ['varga', 'Patience never came down from the Long Haul. Their loss.'],
    whistles: ['varga', 'She still whistles when the pumps run hot.'],
    lost: ['penn', 'We found her bell. Varga kept it.'],
    limps: ['varga', 'She limps. She flies.'],
  },
  ledger: {
    kept: ['varga', 'Mott\'s Ledger went to every school in the Reach.'],
    handed: ['varga', 'The Board filed the Ledger. Mott filed a complaint. Both are still waiting.'],
    lost: ['varga', 'Nobody has the Ledger. Mott still recites it.'],
  },
  hale: {
    well: ['varga', 'Hale made Commissioner within the year. He sends a card every winter. Nobody opens it.'],
    watch: ['hale', 'My review is closed. I am a liaison still. It suits me better than I expected.'],
    watch_testified: ['hale', 'I testified. Every word. The Board will not forgive it, and I find I do not mind.'],
    closing: ['varga', 'Hale kept his post by one vote. He still looks at the Throat as if it owes him money.'],
  },
  /** Old Marrow's one line, set by both endings (Chapter 1's then Chapter 2's) */
  echo: {
    well_well: ['marrow', 'cold.'],
    well_breaking: ['marrow', 'free.'],
    well_measure: ['marrow', 'share.'],
    watch_well: ['marrow', 'the seed went cold. we watched. we will watch the cold too.'],
    watch_breaking: ['marrow', 'the floor broke. the seed is free. the singer is glad.'],
    watch_measure: ['marrow', 'the seed is grown. the seed says we.'],
    closing_well: ['marrow', 'far side. dark. the seed did not come home.'],
    closing_breaking: ['marrow', 'far side. the floor is broken. the seed can come.'],
    closing_measure: ['marrow', 'far side. a small song. three voices. good.'],
  },
};
/** The epilogue panels in order (9.2): the ending, Strand and Patience, Mott and Hale, the Chapter 1 echo. */
export function epiloguePanels2(ep) {
  const hale = (ep.testified && EPILOGUE2.hale[`${ep.hale}_testified`]) || EPILOGUE2.hale[ep.hale] || EPILOGUE2.hale.watch;
  return [
    (EPILOGUE2.ending[ep.broken ? 'well_broken' : ep.ending] || EPILOGUE2.ending.well).map((l) => [...l]),
    [[...EPILOGUE2.strand[ep.strand]], [...EPILOGUE2.patience[ep.patience]]],
    [[...EPILOGUE2.ledger[ep.ledger]], [...hale]],
    [[...(EPILOGUE2.echo[ep.echo] || EPILOGUE2.echo.watch_measure)]],
  ];
}

/** The Chapter 3 hook card (9.3): the ending's line, then Varga's shared line. */
export const HOOK2 = {
  title: 'Chapter 3: Survey Zero',
  well: [['burl', 'the floor breaks. something under it. someone put it there. it wears the old mark.']],
  breaking: [['mott', 'Five mouths collapsed. My mast still hears one. Far out. It calls in Survey Zero\'s sign.']],
  measure: [['penn', 'There\'s a fourth voice in the song, Commander. It\'s singing the call sign on Mott\'s stamp.']],
  shared: [['varga', 'Mott\'s first survey has a stamp on it. Survey Zero. Not the Board\'s. Not anyone\'s we know.']],
};
export const hookCard = (ending) => [...(HOOK2[ending] || HOOK2.well), ...HOOK2.shared].map((l) => [...l]);

/** Commendations (9.1) by rules.commendations id. */
export const COMMENDATIONS2 = {
  whistles: 'She Still Whistles', lightsOut: 'Lights Out', threeVoices: 'Three Voices', strandHome: 'Strand Came Home',
  ledgerKept: 'The Ledger Kept', noStepBack: 'Not One Step Back',
};

// ---------------------------------------------------------------- briefings and debriefs (7.3, 10.3)

/** Briefing headlines by battle kind: the fallback when a battle has no authored briefing. */
export const BRIEFINGS2 = {
  proving: [['varga', 'The Proving at the Landing. Live fire, with the Board in the gallery.']],
  assault: [['varga', 'Assault {name}. Clear it and it is ours.']],
  beacon: [['strand', 'The Beacon at Quillfen. We are still here.']],
  relieve: [['mott', 'Relieve Plumb Station.']],
  walk: [['burl', 'the gold ones burn my brood. come.']],
  defend: [['varga', 'Defend {name}. Hold the Command Yard.']],
  hold: [['brask', 'The Last Draw. Hold the Governor while the Sink fires.']],
  storm: [['varga', 'Storm the Crown. Break the Governor, the Board\'s lock.']],
};

const DESTROY_ALL = 'Destroy every enemy structure.';
/**
 * The authored briefings, by battle key (briefKey): title, one to three lines, the goal line; `extra` by the story
 * context (ctxOf2 plus the battle's fields); a defence by its enemy faction.
 */
export const BRIEFS2 = {
  proving: { title: 'The Proving', goal: DESTROY_ALL, lines: [
    ['varga', 'A brood is coming up the Landing vent, and the Board is watching from the gallery. Live fire.'],
    ['brask', 'The Board likes to see what it is paying for, Commander.'],
  ] },
  cullet: { title: 'Cullet Pit', goal: 'Destroy the drinking nest at the pylon.', lines: [
    ['penn', 'Broods round a dead relay pylon. They\'ve chewed into its cable.'],
    ['varga', 'Kill the nest at the pylon and the rest will scatter. No need to dig out every hole.'],
  ] },
  quill: { title: 'Quillfen', goal: DESTROY_ALL, lines: [
    ['penn', 'Quillfen. Wasps off a spire, raiding from about three minutes in.'],
    ['varga', 'Jackrigs anchor when flyers come over. Put them where the wasps want to go.'],
  ] },
  beacon: { title: 'The Beacon', goal: 'Destroy the camp. Keep Strand\'s Habitat standing.', lines: [
    ['strand', 'The beacon\'s real. We\'re dug in at the old Habitat. Bring guns.'],
    ['varga', 'Keep his Habitat standing and clear the camp. Jackrigs for the wasps.'],
  ] },
  plumb: { title: 'Plumb Station', goal: 'Destroy the siege camp. Bonus: keep the Sounding Mast standing.', lines: [
    ['mott', 'Siege camp at the fence. Two of them spit a sap that eats armour.'],
    ['varga', 'Pull rotted machines back and repair them later. Save the mast if you can.'],
  ] },
  hush: { title: 'Hushwater', goal: DESTROY_ALL, lines: [
    ['penn', 'Hushwater. Hot springs, and the First Facet camped round them.'],
  ], extra: [
    { if: 'has_seared', line: ['penn', 'Two Cantors among them. Facet singers.'] },
    { if: 'has_seared', line: ['varga', 'Their tone goes straight through armour. Spread out and hit the singers first.'] },
    { if: '!has_seared', line: ['varga', 'Take the springs and their flux is ours. Keep together.'] },
  ] },
  gall: { title: 'Gall Barrow', goal: 'Destroy the two pylon nests.', lines: [
    ['varga', 'Relay One. Two nests on the pylons and a fortress round them. Breakers, Commander.'],
    ['penn', 'Thorn Spines all along the ridge. Shell them from range.'],
  ] },
  chalk: { title: 'Chalk Sound', goal: 'Destroy the Prism and the Sanctum at the lamp.', lines: [
    ['penn', 'Relay Five. A Heliostat by the lamp. It unfolds at five minutes.'],
    ['varga', 'It\'s soft while it unfolds. Be there when it does.'],
  ] },
  fathom: { title: 'Fathom Weir', goal: DESTROY_ALL, lines: [
    ['varga', 'Relay Three. The Warren is dug in behind its Spines. Biggest field yet.'],
  ], extra: [
    { if: 'has_burrs', line: ['varga', 'Burrbacks in there. Their burrs slow whatever they hit.'] },
    { if: 'has_brambles', line: ['penn', 'Sowers too. Their pods grow brambles. Step out of them.'] },
    { if: '!has_burrs', line: ['penn', 'Don\'t string out.'] },
  ] },
  mirror: { title: 'Mirror Flats', goal: 'Destroy the Lens structures.', lines: [
    ['penn', 'Relay Four. Bells on the flats: Carillons.'],
    ['varga', 'No infantry into the bells. Walkers and Breakers break the Lens structures.'],
  ], extra: [{ if: 'has_seared', at: 1, line: ['penn', 'Cantors behind the bells. Their tone goes through armour.'] }] },
  walk: { title: 'The Hungry Walk', goal: 'Destroy the purge. Keep Burl\'s Hive Heart standing.', lines: [
    ['burl', 'the gold ones burn my brood. come.'],
    ['varga', 'A Charter purge with Breakers. We defend the brood, we don\'t lead the purge. Keep its heart alive.'],
    ['penn', 'A squad of ours already waits there. Walk fast.'],
  ] },
  spindle: { title: 'Spindlewood', goal: DESTROY_ALL, lines: [
    ['penn', 'Spindlewood. A brood up in the spindle trees.'],
    ['varga', 'A plain fight. Clear it out.'],
  ] },
  shardmere: { title: 'Shardmere', goal: DESTROY_ALL, lines: [
    ['penn', 'Shardmere. Glass flats, and the First Facet dug in on the ridge.'],
    ['varga', 'Take it and its flux is ours. Good practice for the Line.'],
  ], extra: [
    { if: 'has_unfold&has_bells', at: 1, line: ['penn', 'Heliostats on the ridge, and bells down in the glass.'] },
    { if: 'has_unfold&!has_bells', at: 1, line: ['penn', 'Heliostats on the ridge. They\'re soft while they unfold.'] },
    { if: '!has_unfold&has_bells', at: 1, line: ['penn', 'Bells down in the glass. Keep the infantry clear.'] },
  ] },
  ladder: { title: 'Brine Ladder', goal: 'Destroy the Charter depot.', lines: [
    ['varga', 'Relay Two. A Charter depot: Fitters and Jackrigs. Our own kit, pointed at us.'],
    ['penn', 'Their Jackrigs shoot air. Keep Patience back until they\'re down.'],
  ], extra: [{ if: 'has_shells', at: 1, line: ['varga', 'A Breaker too. Get in close, under its shells.'] }] },
  amberdeep: { title: 'Amberdeep', goal: 'Destroy the Mawkeeper.', lines: [
    ['penn', 'Amberdeep. The nursery, and a Rootmaw keeping it. A big one.'],
    ['varga', 'Kill the Mawkeeper and the brood lives. Kite it: it drains what it bites.'],
  ], extra: [{ if: 'burlTrusts', line: ['burl', 'do not. it is the singer\'s keeper.'] }] },
  firstlight: { title: 'Oldlight', goal: 'Destroy the elder Gloriole.', lines: [
    ['penn', 'Oldlight. The elder Gloriole holds the seat.'],
    ['varga', 'Its light shields everything near it while it holds still. Make it move.'],
  ] },
  charter: { title: 'Charter Slips', goal: 'Destroy the two Crane Halls.', lines: [
    ['varga', 'Charter Slips. Two Crane Halls on the slips, and a Dockbarge at sixty percent.'],
    ['penn', 'Capital against capital. I\'ll take the low road.'],
  ] },
  hold: { title: 'The Last Draw', goal: 'Hold the Governor for 14:00.', lines: [
    ['brask', 'The Sink fires in full. Hold the Governor for fourteen minutes. The Guard stands with you.'],
    ['varga', 'Broods from one side, the Facet from the other. Every lit relay pulses.'],
  ] },
  storm: { title: 'Storm the Crown', goal: 'Destroy the Sink Governor.', lines: [
    ['varga', 'The Guard\'s last fortress, built round a machine. The Governor is the Board\'s lock on the Sink.'],
    ['strand', 'Break the lock and the valve is ours. Let\'s go.'],
  ] },
  defend: { title: 'Defend {sys}', goal: 'Destroy every enemy structure, and keep your Command Yard standing.', by: 'faction',
    thorn: [['penn', 'Strike on {sys}: broods, strength {S}.'], ['varga', 'Hold the Command Yard.']],
    lumen: [['penn', 'The First Facet is coming for {sys}, strength {S}.'], ['varga', 'Hold the Command Yard.']],
    forge: [['penn', 'Charter Guard at {sys}, strength {S}.'], ['varga', 'Hold the Command Yard. It\'s our own kit against us.']],
    extra: [
      { if: 'thorn&has_brambles&has_rotted', line: ['varga', 'They\'re hungry: Grafters and a Sower. Step out of the brambles.'] },
      { if: 'thorn&has_brambles&!has_rotted', line: ['varga', 'They\'re hungry: a Sower with them. Step out of its brambles.'] },
      { if: 'thorn&has_rotted&!has_brambles', line: ['varga', 'Grafters with them. Pull rotted machines back and repair later.'] },
      { if: 'lumen&has_seared', line: ['varga', 'A Cantor with them. Its tone cuts through armour, so spread out.'] },
      { if: 'forge&has_shells', line: ['varga', 'They bring Breakers. Get in close, under their shells.'] },
    ],
  },
};

/** At most one situational line, the first that holds (10.3). */
export const BRIEFING_SITUATION2 = [
  { if: 'reserve', line: ['varga', 'The Reserve is with us: four Riflemen and two Grenadiers.'] },
  { if: 'cut', line: ['penn', 'They\'re cut off. Half a bank, and it shows.'] },
  { if: 'support1', line: ['varga', 'Only one system feeding this one. A lean start.'] },
  { if: 'support3', line: ['varga', 'Three systems feeding this one. We start rich.'] },
];

/** The battle key of a card: the authored briefing, debrief and script it uses. */
export function briefKey(card) {
  if (!card) return 'assault';
  if (['proving', 'beacon', 'walk', 'defend', 'hold', 'storm'].includes(card.kind)) return card.kind;
  if (card.kind === 'relieve') return 'plumb';
  return card.sys;
}
/** the enemy mechanics a card's enemy seats really field pre-placed (its `why` rows; a stand-in is another type) */
export function fieldedTags(card) {
  const out = new Set();
  const nEnemy = card && card.kind === 'hold' ? 2 : 1;
  for (const m of (card && card.why) || []) {
    if (!(m.seat >= 1 && m.seat <= nEnemy)) continue;
    for (const u of m.units || []) if (TYPE_TAG[u[0]]) out.add(TYPE_TAG[u[0]]);
  }
  return out;
}
/**
 * A card's briefing context: ctxOf2 plus its faction (also as thorn/lumen/forge booleans), situations, and
 * `has_<tag>` for each enemy mechanic its enemy seats really field (a set piece the throttle swapped for a stand-in is
 * not named: C3 review).
 */
export function cardCtx(card, ctx = {}) {
  const sp = (card && card.you && card.you.support) | 0;
  const faction = (card && card.faction) || 'thorn';
  const has = fieldedTags(card);
  return {
    ...ctx, faction, thorn: faction === 'thorn', lumen: faction === 'lumen', forge: faction === 'forge',
    reserve: !!ctx.reserve, cut: !!(card && card.them && card.them.cut),
    support1: sp === 1 && !['hold', 'storm', 'defend', 'proving'].includes(card && card.kind), support3: sp >= 3,
    patience: !!(card && card.you && card.you.patience !== null && card.you.patience !== undefined),
    ...Object.fromEntries([...new Set(Object.values(TYPE_TAG))].map((t) => [`has_${t}`, has.has(t)])),
  };
}

/**
 * The briefing of a Chapter 2 battle (10.3): { title, lines, goal, newLine, tip } from its card. ctx: ctxOf2(state)
 * plus situational fields (reserve). `tip` is the tip preview of the one new thing.
 */
export function briefingFor2(card, ctx = {}) {
  const key = briefKey(card);
  const B = BRIEFS2[key];
  const c = cardCtx(card, ctx);
  const vars = { sys: card.sys, S: (card.them && card.them.S) || '', name: card.name };
  const lines = B ? linesOf(B, c) : (BRIEFINGS2[card.kind] || BRIEFINGS2.assault).map((l) => [...l]);
  const sit = key === 'proving' ? null : BRIEFING_SITUATION2.find((s) => holds(s.if, c));
  if (sit) lines.push([...sit.line]);
  const tag = card.new || null;
  return {
    title: fill(B ? B.title : card.name || '', vars),
    lines: lines.map(([s, t]) => [s, fill(t, vars)]),
    goal: B ? B.goal : DESTROY_ALL,
    newLine: tag ? fill(CARD_TEXT.new, { tag }) : null,
    tip: tag && TIPS2[tag] ? TIPS2[tag].text : null,
  };
}

/** a briefing's lines for a card (the authored ones, or the kind's headline) */
export const briefingLines = (card) => briefingFor2(card).lines;

/** The authored debriefs (10.3), by battle key: win and loss, two lines at most each. */
export const DEBRIEFS2 = {
  proving: { win: [['brask', 'Well fought. The Board has seen what it paid for, and so have I.'], ['varga', 'Fitters are ours. Next stop, the Sounding Line.']],
    loss: [['varga', 'Messy, and the Board saw it. The Fitters are ours anyway, Commander.']] },
  cullet: { win: [['penn', 'The nest\'s down, and the rest scattered like spilt ore.'], ['varga', 'Pit\'s clear. The amber in the wall is a deep core for the Workshop.']], loss: [['penn', 'They\'re still drinking. We\'ll be back.']] },
  quill: { win: [['varga', 'The Jackrigs did their job. Quillfen\'s radar is ours: Penn reaches further now.']], loss: [['penn', 'Too many wasps. More anchors next time.']] },
  beacon: { win: [['varga', 'Strand\'s alive, and the Detachment is ours.']], loss: [['strand', 'Beacon\'s still lit. We\'ll hold. Come back.']] },
  plumb: { win: [['mott', 'The fence holds. The mast too. Commander, you will want to read my Ledger.']], loss: [['mott', 'One more turn. Perhaps. Perhaps not.']] },
  hush: { win: [['varga', 'The springs are ours. The First Facet knows our name now.']], loss: [['penn', 'Those singers. My ears are still ringing.']] },
  gall: { win: [['varga', 'Relay One is quiet. First time in years, I\'d guess. Now we find out what it\'s been doing.']], loss: [['varga', 'The Spines held. More Breakers, or more patience.']] },
  chalk: { win: [['penn', 'The lamp\'s ours. That Heliostat folded like paper once we caught it open.']], loss: [['varga', 'We missed the window. It will unfold again.']] },
  fathom: { win: [['varga', 'Relay Three. Burrs in everything, but it\'s ours.']], loss: [['penn', 'The Warren\'s deeper than it looked.']] },
  mirror: { win: [['varga', 'Relay Four. Nobody walked into the bells. Well done.']], loss: [['penn', 'The bells won. My ears lost.']] },
  walk: { win: [['burl', 'you came. nobody comes.'], ['varga', 'The brood lives. The Board won\'t thank us for it.']], loss: [['burl', 'the gold ones burned it. you were late.']] },
  spindle: { win: [['varga', 'Spindlewood is ours.']], loss: [['varga', 'Not today. The trees are thicker than they look.']] },
  shardmere: { win: [['varga', 'Shardmere\'s flux is ours. Good practice for the Line.']], loss: [['penn', 'The glass got us. Everything echoes out there.']] },
  ladder: { win: [['varga', 'Charter depot down. Our own kit, and we were better with it.']], loss: [['varga', 'They know our tricks. Time we learned theirs.']] },
  amberdeep: { win: [['penn', 'The Mawkeeper\'s down. The nursery\'s still there. Just quiet.']], loss: [['varga', 'It drained us dry. Kite it next time.']],
    extra: [{ if: 'burlSpoke', line: ['burl', 'the keeper is gone. i will remember this.'] }] },
  firstlight: { win: [['penn', 'The elder\'s out. All that light, just gone.'], ['orune', 'You put out a star. I felt it.']], loss: [['penn', 'We couldn\'t break the light.']] },
  charter: { win: [['varga', 'Both Crane Halls down. And their files: the Board signed everything.']], loss: [['varga', 'The slips held. They\'ll rebuild faster than we do.']] },
  hold: { win: [['varga', 'Fourteen minutes. The Crown held.']], loss: [['brask', 'The Governor fell. What happens now is out of my hands, Commander.']] },
  storm: { win: [['strand', 'Fortress taken. Nobody ran.']], loss: [['varga', 'The Guard held the Crown. We regroup.']] },
  defend: { win: [['varga', '{sys} holds.']], loss: [['varga', '{sys} is lost. We\'ll take it back.']] },
};
/** The generic debrief bank, when a battle has no authored line. */
export const DEBRIEF_BANK2 = {
  win: [['varga', 'System\'s ours. I\'ll get the pumps running.'], ['penn', 'Sky\'s clear. Best feeling in the world.']],
  loss: [['varga', 'We pull out. We regroup. We come back smarter.'], ['strand', 'We lost the field, not the war.']],
};
/** The authored debrief lines of a battle (10.3). Falls back to the bank (variant by `pick`). */
export function debriefFor2(card, won, ctx = {}, pick = 0) {
  const d = DEBRIEFS2[briefKey(card)];
  const vars = { sys: card && card.sys };
  let lines = d && (won ? d.win : d.loss);
  if (!lines || !lines.length) { const b = DEBRIEF_BANK2[won ? 'win' : 'loss']; return [[...b[(pick >>> 0) % b.length]]]; }
  lines = won ? linesOf({ lines, extra: d.extra }, ctx) : lines.map((l) => [...l]);
  return lines.map(([s, t]) => [s, fill(t, vars)]);
}

// ---------------------------------------------------------------- the radio (5.5, director.js)

/** Chapter 2's line banks: Chapter 1's where they fit (no Old Marrow or Ilun lines here: they speak rarely, 2.3). */
export const BANKS2 = {
  'first.garrison': [['penn', 'Their army moves in about a minute, Commander.']],
  'first.fortress': [['penn', 'The nest is boiling over. All of it comes out in a minute.']],
  'first.rush': [['penn', 'They\'re massing already. The rush is a minute out.']],
  'first.siege': [['penn', 'The siege camp is stirring. A minute, maybe less.']],
  'first.enclave': [['penn', 'Facet columns forming up. A minute, maybe less.']],
  'first.choir': [['penn', 'The singers are moving. A minute out, and they bring the tone.']],
  'first.warren': [['penn', 'The Warren\'s opening up. A minute, and it\'s all coming at once.']],
  'first.audit': [['penn', 'Charter column forming. A minute out. Neat rows, as ever.']],
  'sight.thorn': BANKS['sight.thorn'],
  'sight.lumen': [
    ['penn', 'Crystal walkers, glowing like lanterns. Pretty. Armed.'],
    ['varga', 'Facet troops. Their shields come back if you stop hitting. So don\'t stop.'],
  ],
  'sight.forge': [
    ['penn', 'Gold trim on the hulls. That\'s the Charter Guard.'],
    ['varga', 'Board kit. Same as ours, better paint.'],
  ],
  basehit: BANKS.basehit,
  tower: BANKS.tower,
  air: BANKS.air,
  hubhp: BANKS.hubhp,
  'hubdown.thorn': [['varga', 'Their heart\'s down. Everything else out there is leftovers.'], ['penn', 'Ha! Did you see that come down?']],
  'hubdown.lumen': [['varga', 'Their beacon\'s dark. Mop up.'], ['penn', 'Lights out over there.']],
  'hubdown.forge': [['varga', 'Their Command Yard is down. Tell the Board it was an accident.'], ['penn', 'Charter yard down. Shiny bits everywhere.']],
  last3: BANKS.last3,
};
/** The first-attack warning line of a card (Chapter 2's counterpart of Chapter 1's firstWarning). */
export function firstEntry2(card) {
  const doc = card.them.doc === 'camp' ? (card.faction === 'lumen' ? 'enclave' : 'garrison') : card.them.doc;
  const bank = BANKS2[`first.${doc}`] ? `first.${doc}` : 'first.garrison';
  return { id: 'first', when: { k: 'time', sec: Math.max(0, Math.floor((card.them.first | 0) / 20) - 60) }, bank, pri: 'story', once: true };
}

const story = (id, when, speaker, text, extra = {}) => ({ id, when, say: [speaker, text], pri: 'story', once: true, ...extra });
const ev = (id, when, speaker, text, extra = {}) => ({ id, when, say: [speaker, text], pri: 'event', once: true, ...extra });
const at = (sec) => ({ k: 'start', sec });
const time = (sec) => ({ k: 'time', sec });

/** In every Chapter 2 battle but the Proving. Conditions: the battle's faction, allies, Patience. */
export const STANDARD_SCRIPT2 = [
  { id: 'sight', when: { k: 'sighted' }, bank: 'sight.thorn', pri: 'event', once: true, if: 'thorn' },
  { id: 'sight', when: { k: 'sighted' }, bank: 'sight.lumen', pri: 'event', once: true, if: 'lumen' },
  { id: 'sight', when: { k: 'sighted' }, bank: 'sight.forge', pri: 'event', once: true, if: 'forge' },
  { id: 'base', when: { k: 'baseHit' }, bank: 'basehit', pri: 'event', once: false },
  { id: 'tower', when: { k: 'sighted', tag: 'tower' }, bank: 'tower', pri: 'event', once: true },
  { id: 'air', when: { k: 'sighted', tag: 'air' }, bank: 'air', pri: 'event', once: true },
  { id: 'hubhp', when: { k: 'hubHp', pct: 40 }, bank: 'hubhp', pri: 'story', once: true },
  { id: 'hubdown', when: { k: 'hubDown' }, bank: 'hubdown.thorn', pri: 'story', once: true, if: 'thorn' },
  { id: 'hubdown', when: { k: 'hubDown' }, bank: 'hubdown.lumen', pri: 'story', once: true, if: 'lumen' },
  { id: 'hubdown', when: { k: 'hubDown' }, bank: 'hubdown.forge', pri: 'story', once: true, if: 'forge' },
  { id: 'last3', when: { k: 'structuresLeft', n: 3 }, bank: 'last3', pri: 'event', once: true },
  story('hull50', { k: 'tagHp', tag: 'patience', pct: 50 }, 'varga', 'She\'s leaking, Commander. Bring her home or bring me a bucket.', { if: 'patience' }),
  story('hull0', { k: 'tagLost', tag: 'patience' }, 'penn', 'Patience is down! Varga, tell me she\'s coming back.', { if: 'patience' }),
  story('det1', at(6), 'strand', 'Detachment on your flank. We hold our corner. You do the walking.', { if: 'detachment' }),
  story('mott1', at(6), 'mott', 'Station guns are yours to call on, Commander. Two of them. Old, but they aim true.', { if: 'mott' }),
  story('burl1', at(6), 'burl', 'my brood is with you. do not waste it.', { if: 'burl' }),
  story('orune1', at(6), 'orune', 'My light walks with you. Slowly. It was never in a hurry.', { if: 'orune' }),
  story('guard1', at(6), 'hale', 'The Charter Guard is on your flank, Commander. Do try to keep up.', { if: 'guard' }),
  story('mil1', at(6), 'varga', 'Militia on the flank. Not pretty, but they came.', { if: 'militia' }),
];

/** Each enemy mechanic's radio line the first time it is met in a battle (6.2). */
export const TAG_SCRIPT2 = {
  rotted: ev('m_rotted', { k: 'met', tag: 'rotted' }, 'varga', 'Rotsap on our armour. Pull back and repair later.'),
  seared: ev('m_seared', { k: 'met', tag: 'seared' }, 'varga', 'Seared! That tone goes through armour. Spread out and go for the singers.'),
  unfold: ev('m_unfold', { k: 'met', tag: 'unfold' }, 'penn', 'It\'s unfolding! Hit it while it unfolds.'),
  burrs: ev('m_burrs', { k: 'met', tag: 'burrs' }, 'varga', 'Burrs. They slow. Use splash, or outrange them.'),
  bells: ev('m_bells', { k: 'met', tag: 'bells' }, 'varga', 'Bells ringing. No infantry into the bells.'),
  shells: ev('m_shells', { k: 'met', tag: 'shells' }, 'varga', 'Their shells can\'t land close. Get under them.'),
  brambles: ev('m_brambles', { k: 'met', tag: 'brambles' }, 'varga', 'Brambles. Step out. Brace halves them.'),
  drain: ev('m_drain', { k: 'met', tag: 'drain' }, 'varga', 'It heals on every bite. Kite it, and keep shooting while it walks.'),
  cover: ev('m_cover', { k: 'met', tag: 'cover' }, 'varga', 'Covering Light. Break the light, or make it move.'),
};

/** Each battle's own radio, by battle key (an entry with the id of a standard one replaces it). */
export const SCRIPTS2 = {
  proving: [{ id: 'hubhp', when: { k: 'hubHp', pct: 40 }, bank: 'hubhp', pri: 'story', once: true }],
  cullet: [
    story('open', at(5), 'varga', 'The nest at the pylon is marked. That\'s the one that matters.'),
  ],
  quill: [
    story('open', at(5), 'varga', 'Wasps soon. Jackrigs anchor by themselves when flyers come over.'),
    story('wasps', time(180), 'penn', 'Wasps off the spire! Here they come.'),
  ],
  beacon: [
    story('open', at(5), 'strand', 'Good to see Union colours. Mind the walls. They\'re mine.'),
    story('camp', { k: 'hubDown' }, 'strand', 'Camp\'s down. Two months in a hole, and you take a morning.'),
  ],
  plumb: [
    story('open', at(5), 'mott', 'The mast is the tall thing. Please do not let them knock it over.'),
    story('camp', { k: 'hubDown' }, 'mott', 'They are going. Thirty years, and I have never seen them go.'),
  ],
  hush: [story('open', at(5), 'penn', 'Pretty water, pretty singers. Don\'t stand still near either.')],
  gall: [
    story('open', at(5), 'varga', 'Set the Breakers out of the Spines\' reach and let them work.'),
    story('one', { k: 'goalLeft', n: 1 }, 'penn', 'One nest left on the pylons!'),
  ],
  chalk: [
    story('open', at(5), 'penn', 'Heliostat by the lamp. Five minutes until it unfolds.'),
    story('soon', time(280), 'varga', 'It unfolds any moment. Get close and hit it while it\'s soft.'),
    story('orune', time(120), 'orune', 'Loud ones at my lamp. I see you. I have seen your kind before.', { if: '!oruneSpoke' }),
  ],
  fathom: [story('open', at(5), 'varga', 'Big field. Keep together and let the Breakers open the Spines.')],
  mirror: [story('open', at(5), 'penn', 'Bells on the flats. Ground troops, keep your distance.')],
  walk: [
    story('open', at(5), 'burl', 'i am here. the gold ones are coming. they bring fire.'),
    story('heart', { k: 'hubHp', seat: 'brood', pct: 50 }, 'burl', 'it burns. the heart burns.'),
    story('purge', { k: 'hubDown' }, 'varga', 'The purge is broken. The Board will hear about this. Let them.'),
  ],
  spindle: [story('open', at(5), 'penn', 'Branches everywhere. Watch the canopy.')],
  shardmere: [story('open', at(5), 'penn', 'Glass everywhere. Watch the ridge.')],
  ladder: [story('open', at(5), 'varga', 'Their Jackrigs shoot air, Commander. Ground first.')],
  amberdeep: [
    story('open', at(5), 'penn', 'There it is. The Mawkeeper. Bigger than the briefing.'),
  ],
  firstlight: [
    story('open', at(5), 'orune', 'You came to my seat with fire. Of course you did.'),
  ],
  charter: [story('open', at(5), 'penn', 'Their Dockbarge is up, sixty percent hull. Somebody hit her once already.')],
  hold: [
    story('open', at(4), 'brask', 'The Sink fires now. Fourteen minutes, Commander. I am on the channel the whole time.'),
    story('both', time(40), 'penn', 'Broods on one side, the Facet on the other. Both at once.'),
    story('half', { k: 'goalTime', sec: 420 }, 'varga', 'Halfway. Every lit relay is pulsing.'),
    story('last', { k: 'goalTime', sec: 60 }, 'brask', 'One minute. Hold.'),
  ],
  storm: [
    story('open', at(5), 'varga', 'The Governor is in the middle. Everything else is in the way.'),
    story('three', time(20), 'burl', 'i am with you. the bright one too.', { if: 'compactBoth' }),
    story('three2', time(32), 'orune', 'We share a channel now. Do not make it strange.', { if: 'compactBoth' }),
  ],
  defend: [story('open', at(5), 'varga', 'Hold the Yard. Everything else can burn.')],
};

/**
 * The radio script of a Chapter 2 battle (scenario.client.script; the campaign flow merges it as Chapter 1's does):
 * the battle's own entries, the standard script, the first-attack warning, and the line of each enemy mechanic the
 * card admits (`card.offered`; a finale's every leftover). Entries whose `if` fails are dropped. An ally entry's
 * `seat: 'brood'` (an ALLIES kind) names the allied seat of that kind (setup.players order: you, the enemy seats, then the allies; The
 * Last Draw has two enemy seats).
 */
export function scriptFor2(card, ctx = {}) {
  const key = briefKey(card);
  const allies = (card.allies || []).map((a) => a.kind);
  const nEnemy = card.kind === 'hold' ? 2 : 1;
  const allySeat = (kind) => { const i = allies.indexOf(kind); return i < 0 ? null : 1 + nEnemy + i; };
  const c = {
    ...cardCtx(card, ctx),
    compactBoth: ctx.compact === 'both',
  };
  for (const k of ['detachment', 'mott', 'burl', 'orune', 'guard', 'militia']) c[k] = allies.includes(k);
  const own = (SCRIPTS2[key] || []).filter((e) => holds(e.if, c));
  const std = key === 'proving' ? [] : STANDARD_SCRIPT2.filter((e) => holds(e.if, c));
  const ids = new Set(own.map((e) => e.id));
  const out = [...own, ...std.filter((e) => !ids.has(e.id))];
  if (key !== 'proving' && card.them && card.kind !== 'defend' && card.kind !== 'hold') out.push(firstEntry2(card));
  for (const t of card.offered || []) if (TAG_SCRIPT2[t]) out.push(TAG_SCRIPT2[t]);
  return out.map(({ if: _drop, ...e }) => {
    const x = JSON.parse(JSON.stringify(e));
    if (typeof x.when.seat === 'string') {
      const s = allySeat(x.when.seat);
      if (s === null) return null;
      x.when.seat = s;
    }
    // Patience's hull carries over (5.6): a line for "fell below half" must not fire at the start of a battle she
    // begins at half or less, so it waits for half of what she started with (C3 review)
    if (x.when.k === 'tagHp' && x.when.tag === 'patience' && card.you && Number.isFinite(card.you.patience)) {
      x.when.pct = Math.min(x.when.pct ?? 50, Math.floor(card.you.patience / 2));
    }
    return x;
  }).filter(Boolean);
}

// ---------------------------------------------------------------- the Proving's tutorial text (7.3, tutorial.js)

/**
 * The Proving's steps for tutorial.js PROVING (createTutorial(PROVING_STEPS, PROVING_TEXT)): title, Varga's text, the
 * mouse and touch control lines, `now` (the touch micro-actions), `say` (a radio line the step's own code plays:
 * ch2/proving.js steps 3 and 5). Index = step number. `opening` is Brask's line as the drill starts.
 */
export const PROVING_TEXT = {
  steps: [
    { title: 'The Proving', text: 'Live fire, Commander. A brood is coming up the Landing vent, and the Board is watching from the gallery. Their audience, our rifles.',
      mouse: 'Continue', touch: 'Continue' },
    { title: 'Field Fitters', text: 'Field Fitters weld machines near them on their own, and carry an aimed power. Select a Fitter.',
      mouse: 'Left-click a Fitter.', touch: 'Tap a Fitter.' },
    { title: 'Brace', text: 'Brace halves blast damage (shells, pods, brambles) in a small area for ten seconds. It costs 75 energy: the blue bar under the Fitter.',
      mouse: 'Press Q.', touch: 'Tap Brace on the card.', now: { select: 'Tap a Fitter', arm: 'Tap Brace' } },
    { title: 'Aim it', say: ['penn', 'Spitters on the ridge! They\'re going for the Walkers!'],
      text: 'Spit is not a blast, so Brace will not stop it. This cast is for the gallery: aim Brace at your Walkers.',
      mouse: 'Click on the Walkers.', touch: 'Tap the Walkers to place the ring, then tap inside the ring to cast.',
      now: { select: 'Tap a Fitter', arm: 'Tap Brace', place: 'Tap the Walkers', confirm: 'Tap inside the ring' } },
    { title: 'Welding', text: 'Braced, and a little slower for it. The spit still hurts: watch the Fitters weld the Walkers by themselves. Keep them behind the Walkers.',
      mouse: 'Clear the Spitters.', touch: 'Clear the Spitters.' },
    { title: 'Finish it', text: 'Now finish the brood. Destroy every enemy structure at the vent.',
      mouse: 'Select your army, press A, click the nest.', touch: 'Tap Army, tap Attack, then tap the nest on the minimap.',
      now: { train: 'Train Riflemen at the Barracks', army: 'Tap Army on the rail', arm: 'Tap Attack', order: 'Tap the nest' }, say: ['penn', 'Almost clean!'],
      // a squad too small to take the brood (fewer than ch2/proving.js READY units that can fight, {n}): the panel
      // line and Varga's one word as step 5 opens
      few: 'Train Riflemen at the Barracks first: go in with {n} or more units that can fight (Engineers do not count).',
      thin: ['varga', 'Not enough guns to crack a brood. Train Riflemen at the Barracks, then go in.'] },
    { title: 'Debrief', text: '', mouse: 'Continue', touch: 'Continue' },
  ],
  alreadyDone: 'Already done. Good.',
  skippedAhead: 'You skipped ahead. The gallery noticed.',
  skipStep: 'Skip step',
  skipTutorial: 'Skip the Proving',
  skipConfirm: 'Skip the Proving? The Field Fitters are granted anyway.',
  /** Brask's line from the gallery when the drill starts (createTutorial plays a table's `opening` on its first update) */
  opening: ['brask', 'The gallery is full, Commander. Show them what a Fitter is for.'],
  failsafe: {
    energy: ['varga', 'Out of energy? It comes back on its own. Give it a few seconds.'],
    rebuild: ['varga', 'Quartermaster\'s loan. The Board can afford it.'],
    drill: ['brask', 'Again, Commander. The Board has all day.'],
  },
  debrief: DEBRIEFS2.proving.win.map((l) => [...l]), // the same words as the campaign's debrief
  title: 'The Proving',
  objectives: [DESTROY_ALL],
};

// ---------------------------------------------------------------- the client's words (C4: docs/CHAPTER2.md 3, 10)

// CHAPTERS_UI and MENU2 (the title screen's words for Chapter 2) live in ./strings.js, so the main bundle can show
// the chapter select without this file (C4: Chapter 2 is a lazy chunk); re-exported here with the rest of the text.
export { CHAPTERS_UI, MENU2 } from './strings.js';

/** The difficulty for Chapter 2 (8.1): the levels are Chapter 1's, with Chapter 2's own rows. */
export const LEVEL_TEXT2 = {
  pick: 'How hard should the enemy fight? You can change it between battles.',
  easy: { name: 'Easy', help: 'Enemy computers build only Classic units and start smaller; their few placed Deep Tier units cast on a fixed timetable. Patience flies at full hull. No Gold medal, and once you fight a battle on Easy, the Breaking on the Charter road needs proof 4 (3 otherwise).' },
  standard: { name: 'Standard', help: 'The chapter as it is meant to be played.' },
  hard: { name: 'Hard', help: 'Every enemy seat at full strength, Elite and Apex commanders play the hardest computer, and a hungrier Draw.' },
};

/** The recap and canon picker screens (3.1, 3.2); PICKER2, CANON_TEXT and RECAP_C1 hold the rest. */
export const PICKER_UI2 = {
  recapTitle: 'The story so far',
  yourTitle: 'Your Chapter 1',
  next: 'Next',
  back: 'Back',
  level: 'Difficulty',
  detailTitle: 'Choose every detail',
  detailNote: 'A chosen history plays the same, but does not count toward the Long Haul ribbon.',
};

/** "Choose every detail" (3.2): each knob's name and values, and why a combination cannot happen (legacy.js invalidLegacy). */
export const DETAIL2 = {
  knobs: { ending: 'How Chapter 1 ended', stance: 'The Accord', chime: 'Chime Deep', relay: 'Relay Six', wren: 'Wren Hold', favour: 'Board favour', reserves: 'Reserves', tech: 'Research carried over', medal: 'Medal' },
  values: {
    ending: { well: 'The Well', watch: 'The Watch', closing: 'The Closing' },
    stance: { pact: 'Pact', neutral: 'Neutral', war: 'War' },
    chime: { false: 'Not taken', true: 'Taken' },
    relay: { shut: 'Shut', restored: 'Restored', never: 'Never reached' },
    wren: { saved: 'Saved', besieged: 'Besieged', fallen: 'Fallen' },
    favour: ['0', '1', '2', '3'],
    reserves: ['0', '1', '2'],
    tech: ['None', 'Weapons I', 'Armor I', 'Weapons I and Armor I'],
    medal: { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' },
  },
  invalid: {
    watch_relay: 'The Watch means Relay Six was shut.',
    closing_pact: 'The Closing means the Pact was signed.',
    chime_war: 'Chime Deep could only be taken in a war.',
    shape: 'That history cannot happen.',
  },
};

/** The star map's own words (10.1, 10.2): panels, buttons, the system card and the Stand by card. */
export const MAP_UI2 = {
  report: 'Situation report', reportTab: 'Report', orders: 'Orders', log: 'Log', menu: 'Menu', close: 'Close',
  standBy: 'Stand by', standByTitle: 'Stand by this turn?', standByText: 'No operation this turn. The enemy moves.',
  standByPatience: 'Patience repairs at the mooring meanwhile.', standByGo: 'Stand by',
  turnAct: 'Turn {turn} · Act {act}',
  owners: { P: 'Yours', T: 'The broods', L: 'The First Facet', B: 'The Board', I: 'Besieged' },
  garrison: 'Garrison {gar}', cut: 'Cut off from the Landing.',
  strength: 'Strength {n}', range: 'Strength {lo} to {hi}', unknown: 'Strength unknown: too far for intel.',
  relay: { lit: 'Lamp lit: it pulls for the Sink.', dark: 'Lamp dark: welded shut.', board: 'The Board\'s lamp, lit.', none: 'Lamp not taken yet.' },
  fortify: 'Fortify', fortifyText: 'Garrison +2. This is the turn\'s operation.',
  post: 'Post a Reserve', postText: 'Garrison +1. Free.',
  recon: 'Fly Recon', reconText: 'Exact numbers and its Fields, this turn and the next.',
  endings: 'Endings', crownText: 'The Blind Crown glows with the Draw. Tap it for the endings.',
  strike: 'Strike {S} next turn', request: 'Request', recon_eye: 'Penn flew here',
  patience: 'Patience · {hull} %', patienceDock: 'Patience · in dock ({turns})', detachment: 'Strand\'s Detachment',
  // the tokens' labels on a small wheel, and their lines on the system card (C4 review: the tokens were unnamed)
  patienceShort: '{hull} %', patienceDockShort: 'dock {turns}', detachmentShort: 'Strand',
  patienceHere: 'Patience is moored here: hull {hull} %.', patienceDockHere: 'Patience is in dock here: {turns} more turns.',
  detachmentHere: 'Strand\'s Detachment is here.', detachmentRest: 'Strand\'s Detachment rests here this turn.', detachmentRestNext: 'Strand\'s Detachment is here. No joining this turn; it rests next turn.',
  quiet: 'Nothing new on the wheel.', enemyPhase: 'The enemy moves', meanwhile: 'Meanwhile', skip: 'Tap or click to skip',
  drawFlicker: 'The Draw reached level {level}.',
  reportHint: 'Read the report, then Orders.', pickHint: 'Pick a system with marks: {n} operations this turn.',
  noOps: 'No operation this turn: Stand by, or use Orders.', opsTitle: 'Operations', confirm: 'Confirm',
  // the enemy phase's strike step, one caption per outcome (C4 review: a beaten strike must never read as a hit)
  strikeSteps: {
    beaten: 'We beat off the strike from {src} on {tgt}.',
    held: '{tgt} held the strike from {src} (Garrison {gar}).',
    fallen: 'A strike from {src} took {tgt}.',
    lost: '{tgt} was lost in battle: the strike from {src} is spent.',
    cancelled: 'The strike from {src} on {tgt} was called off.',
  },
};

/** The target card's rows (10.2): toggles, the commit button, research lines, the Fields chips. */
export const CARD_UI2 = {
  brief: 'Brief', briefDefend: 'Brief the defence', briefHold: 'Brief The Last Draw', siegeCamp: 'Siege camp', strikeCamp: 'Strike camp',
  you: 'You', them: 'Them', first: 'First attack {at}',
  reserve: 'Commit a Reserve', relief: 'Take the relief company',
  patience: 'Patience flies', patienceHull: 'Hull {hull} % · risk {risk}', patienceRisk: '{level}, shot down {lost} in 10', patienceRare: '{level}, rarely shot down',
  join: 'The Detachment joins',
  hostNoJoin: 'The Detachment then stays home: no allied start is left.',
  host: { burl: 'Burl\'s brood fights beside you', orune: 'Orune\'s host fights beside you' },
  researched: '+ {name} (researched)',
  fields: 'Fields:', notFlown: 'Their field units: unknown (fly Recon to see them).', notFlownEarly: 'Their field units: unknown (Recon opens on turn {turn}).', fieldPre: '{n} {name}', fieldFrom: '{name} from {at}',
  hostileAsk: 'This assault makes the First Facet hostile. Brief anyway?', yes: 'Brief anyway', no: 'Cancel',
  changes: '{from} → {to}',
};

/**
 * The target card's Why? list (C6, Chapter 1's pattern, BACKLOG C4 note): each modifier of ch2/setup.js by its `src`,
 * the columns' titles and the strength line.
 */
export const WHY2 = {
  button: 'Why?', you: 'You bring', them: 'They have', strength: 'Strength',
  src: {
    base: 'Base kit', support: 'Supporting systems', mooring: 'Long Haul mooring', site: 'Site', forward: 'Forward base', forwardCrane: 'Forward Crane Hall',
    loan: 'On loan', pair: 'Workshop pair', up: 'Workshop research', crews: 'Yard crews', reserve: 'Reserve company', relief: 'Relief company',
    patience: 'Patience', refit: 'Patience\'s refit', raid: 'Raided', strand: 'Strand\'s Detachment', detachment: 'Strand\'s Detachment',
    allyBase: 'Their base', ally: 'Their force', governor: 'The Governor', target: 'The target', bank: 'Bank', bankCut: 'Bank (cut off)',
    flux: 'Flux', fort: 'Defences', battle: 'This battle', fed: 'Fed by the Draw', command: 'Command', difficulty: 'Difficulty',
    supply: 'Supply', doctrine: 'Doctrine', deep: 'Deep Tier', camp: 'Strike camp', garrison: 'Garrison', hunger: 'Hunger', fade: 'Fading',
    battery: 'Battery', relayBreaker: 'Lit lamp: Breaker', relayTowers: 'Lit lamp: towers', proving: 'The Proving',
    research: 'Research they can do', escort: 'Squad at the brood',
  },
  // the enemy's research row: the keys its roster allows and what the strength counts for them (C7 review)
  researchKeys: '{n} research keys (+{strength})',
};

/** The Orders sheet (10.2): the free actions, each with a one-line effect. */
export const ORDERS2 = {
  title: 'Orders', hint: 'Free actions come before the turn\'s operation.',
  workshop: { label: 'Workshop', effect: 'Spend Deep cores on kit for every battle.' },
  recon: { label: 'Recon', effect: 'Penn flies over a system: exact numbers and its Fields.' },
  detach: { label: 'Strand\'s Detachment', effect: 'March, rest, or take or raid a weak enemy system. One order a turn.' },
  refit: { label: 'Refit Patience', effect: '1 Deep core: +25 % hull.' },
  post: { label: 'Post a Reserve', effect: 'Garrison +1 on a system you hold.' },
  compact: { label: 'Sign a Compact', effect: 'Peace with a voice, at a price.' },
  darken: { label: 'Dark a lit relay', effect: 'Board favour -1, and the Board claws back its core.' },
  requests: 'Requests',
  until: 'until turn {turn}',
  take: 'Take {sys}', raid: 'Raid {sys}', rest: 'Rest at {sys}', restHere: 'Rest here', move: 'March to {sys}',
  // the Detachment's row (5.8, C6): where it stands, what each order does, and the groups of its choices
  detachAt: 'At {sys}.', detachResting: 'At {sys}, resting this turn.', detachRestNext: 'At {sys}. No joining this turn; it rests next turn.', detachOrdered: 'At {sys}. Ordered this turn.',
  detachGroups: { take: 'Take: a Favourable target (it holds the system; no joining this turn or next)', raid: 'Raid: an Even target (their next battle there is weaker; no joining this turn or next)', move: 'March (it can still join this turn\'s battle)', rest: 'Rest (no orders or joining this turn)' },
  lanes: '{n} lanes', lane: '1 lane', canJoin: 'can join {list}', takeNote: 'yours at Garrison 1', raidNote: 'their bank -25 %, one tower fewer',
  tooStrong: '{band}: too strong for Strand. Take needs Favourable odds, Raid needs Even.', detachEarly: 'Take and Raid open on turn {turn}.', detachNext: 'Take and Raid open soon.',
  quietNote: 'Hale\'s quiet word', lastTurn: 'last turn', goTo: 'Go to', ask: 'Ask', reward: 'Reward', penalty: 'If ignored',
  refitFull: 'She is at full hull.',
  noTarget: 'No system in reach this turn.',
  trustLine: '{who}: trust {trust} of {need}.',
};

/** The briefing's kicker (10.3): act, turn and the operation. */
export const BRIEF_UI2 = {
  kicker: 'Act {act} · Turn {turn} · {op}',
  op: { assault: 'Assault on {sys}', relieve: 'Relief of {sys}', walk: 'The Hungry Walk', defend: 'Defence of {sys}', hold: 'The Last Draw', storm: 'Storm the Crown', beacon: 'The Beacon', proving: 'The Proving' },
  begin: 'Begin', back: 'Back to the map', intel: 'Intel',
};

/** The battle HUD's goal line and bar (10.3) and the info card's goal role line (C4). */
export const GOAL_HUD2 = {
  destroy: 'Targets left: {left} of {n}',
  survive: 'Hold for {time}',
  guard: 'Keep the guarded structure standing',
  // the guard named when the HUD knows it (C4 review): yours, or an ally's
  guardMine: 'Keep your {name} standing', guardAlly: 'Keep the {name} standing',
  guards: '{left} of {n} guarded standing',
  wipe: 'Destroy every enemy structure',
  role: {
    target: 'Target: destroy it to win.',
    guard: 'Protect this: if it falls, the battle is lost.',
    theirTarget: 'Their target.',
    theirGuard: 'Their guard.',
  },
};
const clockText = (ticks) => { const s = Math.ceil(Math.max(0, ticks) / 20); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/**
 * The HUD's goal line for goal.js goalState (pure): { text, frac } with frac the bar's fill (0-1: targets destroyed,
 * or time held), or null without a goal. `guardName`: the one guard's name ("Keep your Command Yard standing"), and
 * whether it is the viewer's own (else an ally's).
 */
export function goalHud2(gs, { guardName = null, guardMine = true } = {}) {
  if (!gs) return null;
  const G = GOAL_HUD2;
  const one = guardName ? fill(guardMine ? G.guardMine : G.guardAlly, { name: guardName }) : G.guard;
  const guard = gs.guards ? (gs.guards > 1 ? fill(G.guards, { left: gs.guardsLeft, n: gs.guards }) : one) : '';
  if (gs.k === 'destroy') {
    const t = fill(G.destroy, { left: gs.targetsLeft, n: gs.targets });
    return { text: guard ? `${t} · ${guard}` : t, frac: gs.targets ? (gs.targets - gs.targetsLeft) / gs.targets : 0 };
  }
  if (gs.k === 'survive') {
    const t = fill(G.survive, { time: clockText(gs.left) });
    return { text: guard ? `${t} · ${guard}` : t, frac: gs.at ? Math.min(1, (gs.at - gs.left) / gs.at) : 0 };
  }
  return { text: guard ? `${G.wipe} · ${guard}` : G.wipe, frac: null };
}
/** The info card's line for a goal entity: 'target' or 'guard', and whether the goal is the viewer's side's. */
export const goalRole2 = (role, mine) => (role === 'guard' ? (mine ? GOAL_HUD2.role.guard : GOAL_HUD2.role.theirGuard) : (mine ? GOAL_HUD2.role.target : GOAL_HUD2.role.theirTarget));

/** The medal of 9.1 (Chapter 2's turn limits) and the epilogue's record rows. */
export const MEDALS2 = {
  gold: { name: 'Gold', text: '13 turns or fewer, no defeat, no relief accepted, never on Easy.' },
  silver: { name: 'Silver', text: '16 turns or fewer, at most two defeats.' },
  bronze: { name: 'Bronze', text: 'The chapter is done.' },
};
export const EPILOGUE_UI2 = {
  record: 'Record', turns: 'Turns', battles: 'Battles', defeats: 'Defeats', reliefs: 'Relief accepted', restarts: 'Restarts',
  lowest: 'Lowest difficulty', hardMark: 'Hard', commendations: 'Commendations', home: 'Home', again: 'Start Chapter 2 again',
  kicker: 'Epilogue', continue: 'Continue',
};
/** The debrief's words for Chapter 2's choice pages. */
export const DEBRIEF_UI2 = { victory: 'VICTORY', defeat: 'DEFEAT', continue: 'Continue', gains: 'Gains', costs: 'Costs', later: 'Not now', choose: 'Choose' };
