// Chapter 2 text (docs/CHAPTER2.md 2, 6.4, 9.2, 10). PLACEHOLDERS for milestone C2: every id that ch2/rules.js,
// ch2/setup.js and ch2/legacy.js emit has an entry here, so the campaign is complete headless and a test can check
// that no id is missing. Milestone C3 writes the real story text (legacy variants, tips, director lines) into these same
// keys. The rules and the battle builder never hold player text; they emit ids with plain-data arguments.
// - A line is [speakerId, text]. Speaker ids are the keys of SPEAKERS2.
// - {placeholders} are filled by fill() (Chapter 1's), from the id's arguments.
import { SPEAKERS } from '../story.js';
import { SYSTEMS } from './map.js';

/** {key} placeholders from `vars` (a system id under `sys` reads as its Chapter 2 name; lists join with commas). */
export function fill(text, vars = {}) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => {
    if (!(k in vars)) return m;
    const v = vars[k];
    if (k === 'sys' && SYSTEMS[v]) return SYSTEMS[v].name;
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
  bells: '[C3] Carillon bells ring through shields.',
  shells: '[C3] Enemy Breakers shell your base.',
  brambles: '[C3] Sower pods grow brambles.',
  drain: '[C3] The Rootmaw drains.',
  cover: '[C3] Covering Light shields its friends.',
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
