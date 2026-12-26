// Chapter 2 text (docs/CHAPTER2.md 2, 6.4, 9.2, 10). PLACEHOLDERS for milestone C2: every id that ch2/rules.js,
// ch2/setup.js and ch2/legacy.js emit has an entry here, so the campaign is complete headless and a test can check
// that no id is missing. Milestone C3 writes the real story text (legacy variants, tips, director lines) into these same
// keys. The rules and the battle builder never hold player text; they emit ids with plain-data arguments.
// - A line is [speakerId, text]. Speaker ids are the keys of SPEAKERS2.
// - {placeholders} are filled by fill() (Chapter 1's), from the id's arguments.
import { SPEAKERS } from '../story.js';
import { SYSTEMS } from './map.js';

/**
 * Seat names in battle (players[].name, which the sim's own messages print, e.g. "... has been defeated"), by
 * ch2/setup.js seatName: an enemy seat by its power (or the Proving's brood), an allied seat by its kind, the militia
 * by whose it is (setup.js militiaOf). Plain names from the cast of 2.3; C3 may reword them.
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

/**
 * {key} placeholders from `vars`: a system id under `sys` reads as its Chapter 2 name, a tag under `tag` as its
 * TAG_NAMES name, allied seat kinds under `allies` as their seat names; lists join with commas.
 */
export function fill(text, vars = {}) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => {
    if (!(k in vars)) return m;
    const v = vars[k];
    if (k === 'sys' && SYSTEMS[v]) return SYSTEMS[v].name;
    if (k === 'tag' && TAG_NAMES[v]) return TAG_NAMES[v];
    if (k === 'allies' && Array.isArray(v)) return v.map((a) => (typeof a === 'string' ? allyName(a) : allyName(a.kind, a.from))).join(', ');
    return Array.isArray(v) ? v.join(', ') : String(v);
  });
}

/** Chapter 1's six returning voices (Hale's full name changes with the legacy, 2.2) and the four new ones (2.3). */
export const SPEAKERS2 = {
  ...SPEAKERS,
  brask: {
    name: 'Brask', full: 'Commissioner Ottilie Brask', role: 'Union Board', faction: 'forge',
    color: '#f1ead6', rim: '#d4b25a', initials: 'OB', glyph: 'keystone', silhouette: 'high collar', blip: 'board',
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

const P = (who, text) => [[who, `[C3] ${text}`]];

/** Report and debrief beats (2.6): one placeholder line each. */
export const BEATS2 = {
  undertow: P('varga', 'Project Undertow: the Board has opened the Sink.'),
  proving: P('varga', 'The Proving: Field Fitters are ours.'),
  ring: P('varga', 'The Workshop is open, and the broods are moving.'),
  mott_call: P('mott', 'Plumb Station is besieged. Six turns.'),
  column: P('strand', 'The Detachment is with you.'),
  draw: P('varga', 'The relays feed the Draw. Light or dark.'),
  burl: P('burl', 'i hear the singer. talk.'),
  patience: P('penn', 'The Long Haul lowers Patience.'),
  recon: P('penn', 'Recon flights are open.'),
  orune: P('orune', 'You were loud. Dark the lamp and we will talk.'),
  ilun_truth: P('ilun', 'What I hid, and why.'),
  listening: P('penn', 'The bells and the roots: the same tune.'),
  hearing_preview: P('brask', 'The Hearing is coming.'),
  desperate: P('orune', 'The Draw is at three. The First Facet strikes.'),
  plumb_fallen: P('varga', 'Plumb Station has fallen.'),
  drinking2: P('varga', 'The first system of the Deep Draw is ours.'),
  strand_found: P('strand', 'Strand is found. The Detachment joins.'),
  act2: P('varga', 'Act II: the Sounding Line.'),
  logs: P('mott', 'The relay logs.'),
  logs_signed: P('mott', 'The logs are signed.'),
  six_mouths: P('mott', 'Six mouths.'),
  hale_review: P('hale', 'A quiet word about the review.'),
  act3: P('varga', 'Act III: the Hearing.'),
  three: P('penn', 'Three voices on one channel.'),
  crown: P('brask', 'The Governor is down.'),
  crown_hold: P('brask', 'The Governor held. The Sink drank its fill.'),
  sworn: P('brask', 'Sworn.'),
  plead: P('brask', 'Pleaded.'),
  mutiny: P('brask', 'Mutiny.'),
};

/** The consequence line of a history (3.2), by ch2/legacy.js consequenceLine id. */
export const CONSEQUENCE = {
  open: '[C3] Every road is open.',
  drinking: '[C3] The Draw starts {pips} pips ahead.',
  war: '[C3] The First Facet remembers the war.',
  closing: '[C3] Burl remembers the Closing.',
  pact: '[C3] The Pact softens the First Facet.',
  hale: '[C3] Hale watches from the Board.',
  restored: '[C3] Relay Six was restored: the Draw starts {pips} pips ahead.',
  proof: '[C3] Relay Six was shut: proof 1.',
  beacon: '[C3] Wren Hold fell: Strand is out there.',
  strand_late: '[C3] Strand arrives late.',
  measure_hard: '[C3] The Measure will be hard.',
};

/** Card lines (4.14) by id: reward, pros, cons, lose. */
export const CARD_TEXT = {
  holds: '[C3] {sys} holds (Garrison {gar}).',
  finale: '[C3] The finale.',
  walk: '[C3] Spindlewood, and Burl\'s trust.',
  relieve: '[C3] Plumb Station and the Ledger.',
  site: '[C3] {sys}: {site}.',
  new: '[C3] New: {tag}.',
  cut: '[C3] Cut off: half bank, one fort and Command step lower.',
  ally: '[C3] Allies: {allies}.',
  support: '[C3] Support {n}.',
  patience: '[C3] Patience at {hull} %.',
  loan: '[C3] On loan: {items}.',
  hostile: '[C3] Makes the First Facet hostile.',
  trust: '[C3] Costs {who} trust.',
  favour: '[C3] Costs Board favour.',
  compactEnds: '[C3] Closes the Compact with {who}.',
  thin: '[C3] Support 1 only.',
  hunger: '[C3] Hunger {level}: +{ore} ore.',
  towers: '[C3] {n} towers.',
  risk: '[C3] Patience risk: {level}.',
  patienceFalls: '[C3] If she falls: {dock} turns in dock.',
  standins: '[C3] Stand-ins for what you have not met yet.',
  first: '[C3] First attack around {at}.',
  lose: '[C3] Lose: {sys} stays theirs.',
  loseDefend: '[C3] Lose: {sys} falls.',
  loseRelieve: '[C3] Lose: Plumb Station holds one more turn, or falls.',
};

/** Report status lines (10.1) by id. */
export const STATUS = {
  strikeAnnounced: '[C3] A strike on {sys} (strength {S}).',
  strikeFell: '[C3] {sys} fell.',
  strikeHeld: '[C3] {sys} held (Garrison {gar}).',
  drawLevel: '[C3] The Draw reached {level}.',
  plumbFallen: '[C3] Plumb Station fell.',
  requestExpired: '[C3] A request lapsed.',
  patienceBack: '[C3] Patience is back at {hull} %.',
  ownCutOff: '[C3] {sys} is cut off.',
  latticeHostile: '[C3] The First Facet is hostile.',
  quiet: '[C3] A quiet turn.',
};

/** Requests (5.9). */
export const REQUESTS = {
  plumb: P('mott', 'Relieve Plumb Station.'),
  hungry_walk: P('burl', 'the walk. come.'),
  dark_one: P('orune', 'Dark one lamp.'),
  quiet_word: P('hale', 'Send Strand near Brine Ladder.'),
  survey: P('brask', 'Survey a lit relay.'),
};

/** One tip per battle tag (6.3, 6.4): the tip the battle shell shows the first time a tag is met. */
export const TAG_TIPS = {
  casters: '[C3] Casters spend energy on aimed powers.',
  deploy: '[C3] Deploy anchors a Jackrig.',
  siege: '[C3] Breakers fire delayed shells.',
  patience: '[C3] Patience is persistent: her hull carries over.',
  destroy: '[C3] Destroy the targets to win.',
  survive: '[C3] Survive until the timer runs out.',
  guard: '[C3] Keep the guarded structure alive.',
  rotted: '[C3] Rotsap rots armour.',
  seared: '[C3] Shatter Tone and Flare sear.',
  unfold: '[C3] A Heliostat is weak while it unfolds.',
  burrs: '[C3] Burrs stick and slow.',
  bells: '[C3] No infantry into the bells: a Carillon rings at ground units that come close.',
  shells: '[C3] Enemy Breakers shell your base.',
  brambles: '[C3] Sower pods grow brambles.',
  drain: '[C3] The Rootmaw drains.',
  cover: '[C3] Covering Light shields its friends.',
};

/** 3.3: one extra Varga sentence for a newcomer (no recorded Chapter 1) the first time a report uses each idea. */
export const TEACH2 = {
  favour: P('varga', 'Board favour pays for dispatches and shipments.'),
  supply: P('varga', 'A system cut off from its capital fights at half strength.'),
  garrison: P('varga', 'Garrison holds a system against a strike of its strength.'),
  strikes: P('varga', 'A strike is announced a turn ahead: defend it or post a Reserve.'),
  reserves: P('varga', 'A Reserve: commit it to a battle or post it as Garrison.'),
};

/** Why a button or toggle is disabled (the line under it, 5.3-5.9), by the reason ids the rules return. */
export const REASONS2 = {
  buy: { done: '[C3] Done.', hidden: '[C3] Not yet.', level3: '[C3] Level III needs the Crane Hall and Act III.', top: '[C3] At the top.', cores: '[C3] Not enough cores.', turn: '[C3] One purchase a turn.', phase: '[C3] Not now.', early: '[C3] The Workshop opens at turn 2.', unknown: '[C3] Unknown item.' },
  patience: { none: '[C3] Patience is not with you.', dock: '[C3] Patience is in dock.', hull: '[C3] Patience needs hull 50 %.', reach: '[C3] Too far from your supply.', firstFlight: '[C3] Her first flight cannot be into a new set piece.' },
  join: { none: '[C3] The Detachment is not with you.', rest: '[C3] The Detachment is resting.', starts: '[C3] This map has no room for another force.', far: '[C3] Too far from the Detachment.', full: '[C3] Two allies already fight here.' },
  compact: { signed: '[C3] Signed.', silent: '[C3] Has not spoken yet.', closed: '[C3] Closed.', sworn: '[C3] You swore to the Board.', draw: '[C3] The Draw is too deep.', trust: '[C3] Needs trust 2.', phase: '[C3] Not now.', unknown: '[C3] Unknown.' },
  hearing: { compact: '[C3] Any Compact means Mutiny.', favour: '[C3] Swear needs favour 1.', plead: '[C3] Plead is for favour 0.', unknown: '[C3] Unknown.' },
  recon: { early: '[C3] Recon opens at turn 8.', phase: '[C3] Not now.', flown: '[C3] Penn flew this turn.', grounded: '[C3] Penn is grounded.', yours: '[C3] Already yours.', reach: '[C3] Out of reach.', unknown: '[C3] Unknown.', flak: '[C3] Flak likely. Penn grounded next turn.', jam: '[C3] Jamming likely.' },
  detach: { none: '[C3] The Detachment is not with you.', phase: '[C3] Not now.', ordered: '[C3] One order a turn.', rest: '[C3] Resting.', where: '[C3] Only at a system you hold.', early: '[C3] Orders open at turn 7.', target: '[C3] Not a target.', fort: '[C3] Not a relay, fortress or capital.', order: '[C3] Unknown order.', band: '[C3] The odds are not good enough.' },
};

/** The militia of a Mutiny without a Compact (5.5), by setup.js militiaOf. */
export const MILITIA2 = { mott: '[C3] Mott\'s station crews.', hale: '[C3] Hale\'s defectors.', varga: '[C3] Varga\'s yard crews.' };

/** Epilogue panels (9.2) by rules.epilogue flags, and the hook card (9.3) by ending. */
export const EPILOGUE2 = {
  ending: { well: '[C3] The Deep Well.', well_broken: '[C3] The Compacts were broken at the Crown.', breaking: '[C3] The Breaking.', measure: '[C3] The Measure.' },
  strand: { home: '[C3] Strand went home with the Wren militia.', fallen: '[C3] He went down with his rifles, facing the right way.', never: '[C3] Strand was never found.' },
  patience: { none: '[C3] Patience never came down.', whistles: '[C3] She still whistles when the pumps run hot.', lost: '[C3] We found her bell. Varga kept it.', limps: '[C3] She limps. She flies.' },
  ledger: { kept: '[C3] Mott\'s Ledger went to every school in the Reach.', handed: '[C3] The Board filed the Ledger.', lost: '[C3] Nobody has the Ledger.' },
  hale: { well: '[C3] Hale, promoted.', watch: '[C3] Hale, reviewed.', watch_testified: '[C3] Hale testified.', closing: '[C3] Hale, on his last chance.' },
  echo: '[C3] Old Marrow: {echo}.',
};
export const HOOK2 = {
  well: P('burl', 'something under the floor wears the old mark.'),
  breaking: P('mott', 'My mast still hears one mouth. Survey Zero\'s sign.'),
  measure: P('penn', 'A fourth voice in the song.'),
  shared: P('varga', 'Survey Zero. Not the Board\'s.'),
};
/** Commendations (9.1) by rules.commendations id. */
export const COMMENDATIONS2 = {
  whistles: '[C3] She Still Whistles', lightsOut: '[C3] Lights Out', threeVoices: '[C3] Three Voices', strandHome: '[C3] Strand Came Home',
  ledgerKept: '[C3] The Ledger Kept', noStepBack: '[C3] Not One Step Back',
};

/** The Hearing's buttons and the decision's endings (2.5, 5.5). */
export const HEARING = { swear: '[C3] Swear.', plead: '[C3] Plead.', refuse: '[C3] Refuse.' };
export const ENDINGS2 = {
  well: { title: '[C3] The Deep Well', line: '[C3] The Sink drinks on.' },
  breaking: { title: '[C3] The Breaking', line: '[C3] The Sink is broken.' },
  measure: { title: '[C3] The Measure', line: '[C3] Three peoples shared one well and argued about it every year. That was the peace.' },
};

/** Briefing headlines by battle kind (the per-system text is C3). */
export const BRIEFINGS2 = {
  proving: P('varga', 'The Proving at the Landing.'),
  assault: P('varga', 'Assault {name}.'),
  beacon: P('strand', 'The Beacon at Quillfen.'),
  relieve: P('mott', 'Relieve Plumb Station.'),
  walk: P('burl', 'the hungry walk.'),
  defend: P('varga', 'Defend {name}.'),
  hold: P('brask', 'The Last Draw.'),
  storm: P('varga', 'Storm the Crown.'),
};

/** a card line's text */
export const cardLine = (line) => fill(CARD_TEXT[line.id] || `[C3] ${line.id}`, line.args || {});
/** a status line's text */
export const statusLine = (line) => fill(STATUS[line.id] || `[C3] ${line.id}`, { ...line.args, sys: line.sys || '' });
/** a briefing's lines for a card */
export const briefingLines = (card) => (BRIEFINGS2[card.kind] || BRIEFINGS2.assault).map(([w, t]) => [w, fill(t, { name: card.name })]);

/** Hale's post by Chapter 1 ending (2.2): his speaker entry with that `full` name; colour and glyph stay Chapter 1's. */
export const HALE_FULL = { well: 'Deputy Commissioner Hale Corvane', watch: 'Liaison Hale Corvane', closing: 'Security Chief Hale Corvane' };
export const speakersFor = (legacy) => ({ ...SPEAKERS2, hale: { ...SPEAKERS2.hale, full: HALE_FULL[legacy && legacy.ending] || SPEAKERS2.hale.full } });
