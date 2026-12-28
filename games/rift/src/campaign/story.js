// Campaign text as data (docs/CAMPAIGN.md 2, 4.2, 4.14, 6, 6.17, 7.6, 8.3-8.6). Pure: no DOM, no clock, no random.
// One file, so it can be translated later (10.4: no campaign text is written in code elsewhere).
//
// Conventions
// - A line is [speakerId, text]. Speaker ids are the keys of SPEAKERS.
// - Old Marrow's lines are written without the doc's asterisks: SPEAKERS.marrow.italic tells the UI to set them in
//   italics. Inside any other text, *word* marks emphasis (only Penn's "*drinking*" uses it).
// - Text may hold {placeholders}; fill(text, vars) replaces them. {sys}, {source} and {target} take a system id (or
//   a name) and print the system's name; anything else prints as given.
// - Conditional lines are kept out of the plain line arrays: they live in `extra: [{ if, at, line }]` next to them
//   (`at` = index in the plain array to insert before; omitted = append). Conditions are names of boolean context
//   fields (see CTX below); a leading '!' negates. briefingFor / debriefFor / scriptFor apply them.
// - Script entries follow 5.5: { id, when: { k, sec?, tag?, type?, seat?, n?, pct? }, say: [speaker, text] | bank,
//   pri: 'story' | 'event' | 'tip', once, if? }. `if` is a condition (as above) that scriptFor uses to keep or drop
//   the entry; the director never sees it. A battle entry with the same id as a STANDARD_SCRIPT entry replaces it
//   (6.1: "a battle's own line for the same trigger replaces the standard one").
// - Seats as buildBattle lays them out (6.1): 0 the commander, 1 the enemy commander, 2 the ally (militia or host).
//
// CTX, the context object of the helpers (all optional; missing = false):
//   faction 'thorn' | 'lumen'   the enemy faction of the battle (sets the derived flags thorn / lumen)
//   militia, host               an ally of that kind is in the battle
//   home                        an announced strike starts from the target (half the strike force at home)
//   brood                       Deepbriar only: the Gate brood stands there
//   relayShut, relayRestored    the relay choice (state.relay)
//   noRootfall                  Rootfall has never been taken (Deepbriar debrief)
//   rootfallHeld                you hold Rootfall now (the relay choice only matters while you do)
//   wrenCalled, accordMet       the wren_call / contact beats were shown: first-visit lines that set them up give way
//   (derived by flagsOf: relayKnown = the relay choice was made; relayDark / relayFiring = shut / restored and
//    Rootfall held)
//   keepLost                    relief won but Strand's Command Yard was lost
//   wrenFallen                  Wren Hold fell; its battle is an ordinary assault
//   situational fields (briefingFor): retake, reliefAccepted, favour, cut, strikeSource, support, reserve
import { SYSTEMS } from './map.js';

// ---------------------------------------------------------------- speakers (2.4, 8.7)

export const SPEAKERS = {
  varga: {
    name: 'Varga', full: 'Chief Engineer Ilse Varga', role: 'Chief Engineer', faction: 'forge',
    color: '#9aa4ae', initials: 'IV', glyph: 'wrench', silhouette: 'helmet', blip: 'forge',
  },
  penn: {
    name: 'Penn', full: 'Lt. Dario Penn', role: 'Scout pilot', faction: 'forge',
    color: '#6cc4f0', initials: 'DP', glyph: 'wing', silhouette: 'flight cap', blip: 'forge',
  },
  hale: {
    name: 'Hale', full: 'Director Hale Corvane', role: 'Union Board', faction: 'forge',
    color: '#e8c96a', initials: 'HC', glyph: 'diamond', silhouette: 'collar', blip: 'board',
  },
  strand: {
    name: 'Strand', full: 'Colonel Marek Strand', role: 'Wren Hold garrison', faction: 'forge',
    color: '#c0583a', initials: 'MS', glyph: 'chevron', silhouette: "officer's cap", blip: 'forge',
  },
  marrow: {
    name: 'Old Marrow', full: 'Old Marrow', role: 'Thornkin', faction: 'thorn',
    color: '#e0a030', initials: 'OM', glyph: 'maw', silhouette: 'tendrils', blip: 'thorn', italic: true, wobble: true,
  },
  ilun: {
    name: 'Ilun', full: 'Speaker Ilun of the Ninth Facet', role: 'Lumen Accord', faction: 'lumen',
    color: '#3fc9b8', initials: 'IL', glyph: 'facet', silhouette: 'crystal head', blip: 'lumen', shimmer: true,
  },
};

// ---------------------------------------------------------------- opening and act cards (2.1, 2.5, 6.17)

export const OPENING = {
  title: 'Act I: Silence at Kettle Yard',
  text: 'Kettle Yard, the last Union pump yard in the Cinder Reach, stopped answering nine days ago. ' +
    'You command the 3rd Drill Corps: find out why, and take the Reach back.',
};

// Act I has no separate card: the opening card carries its title (6.17).
export const ACT_CARDS = {
  1: { title: OPENING.title, text: OPENING.text },
  2: {
    title: 'Act II: The Widening',
    // Act II usually begins before the Bloom is introduced (bloom1, turn 5): the card must not tell that news first
    text: 'The Board has set your course for the Throat at Deepbriar. Every lane between here and there belongs to ' +
      'the swarm, and it will not give them up quietly.',
  },
  3: {
    title: 'Act III: The Throat',
    text: 'The swarm has stopped spreading. Every brood in the Reach is drawing back to Deepbriar, and the ground ' +
      'there has never been louder.',
  },
};

// ---------------------------------------------------------------- line banks (6.1 standard script, debrief bank)

export const BANKS = {
  // the generated first-attack warning (5.5, 6.1 `first`), one per doctrine. buildBattle picks by doctrine.
  'first.garrison': [['penn', "Their army moves in about a minute, Commander."]],
  'first.rush': [['penn', "They're massing already. The rush is a minute out."]],
  'first.siege': [['penn', "They're massing already. The rush is a minute out."]],
  'first.fortress': [['penn', "The nest is boiling over. All of it comes out in a minute."]],
  'first.enclave': [['penn', "Accord columns forming up. A minute, maybe less."]],
  'sight.thorn': [
    ['penn', "Eyes on! Lots of legs. Too many legs."],
    ['penn', "Movement in the vents. They're coming up!"],
    ['varga', "Swarm contact. They regenerate, so finish what you start."],
    ['penn', "Contact! Skitters, a whole carpet of them, heading our way."],
  ],
  'sight.lumen': [
    ['penn', "Crystal walkers, glowing like lanterns. Pretty. Armed."],
    ['varga', "Accord troops. Their shields come back if you stop hitting. So don't stop."],
    ['penn', "Glow on the horizon. That's not dawn, Commander. That's Accord."],
  ],
  basehit: [
    ['varga', "They're hitting the base! Pull something back."],
    ['varga', "Something's chewing on my Habitat, Commander."],
    ['varga', "Base under fire. Engineers can patch it if you keep them alive."],
  ],
  tower: [
    ['varga', "Tower. Don't feed it units one by one."],
    ['penn', "Tower ahead. It outranges a lone Rifleman."],
  ],
  air: [['penn', "Flyers! Riflemen, Hawks and Gun Turrets can hit air. Walkers can't."]],
  hubhp: [['varga', "Command Yard's in trouble. If it goes, we go."]],
  'hubdown.thorn': [
    ['varga', "Their heart's down. Everything else out there is leftovers."],
    ['penn', "Ha! Did you see that come down? I saw that come down!"],
    ['marrow', "heart-hurt. scatter. scatter."],
  ],
  'hubdown.lumen': [
    ['varga', "Beacon's dark. Mop up."],
    ['ilun', "A Beacon dims. We remember every one."],
  ],
  last3: [['penn', "Almost clean. Hunt the stragglers, check the minimap edges."]],
  // the generic debrief bank (6.1), used when a battle has no authored line for the case
  'debrief.win': [
    ['varga', "System's ours. I'll get the pumps running."],
    ['penn', "Sky's clear. Best feeling in the world."],
  ],
  'debrief.loss': [
    ['varga', "We pull out. We regroup. We come back smarter."],
    ['hale', "Regrettable. The Board expects better."],
  ],
};

/** The first-attack warning line by doctrine ([speaker, text]; setup.js firstWarning copies it). */
export const FIRST_LINES = {
  garrison: BANKS['first.garrison'][0], rush: BANKS['first.rush'][0], siege: BANKS['first.siege'][0],
  fortress: BANKS['first.fortress'][0], enclave: BANKS['first.enclave'][0],
};

// ---------------------------------------------------------------- the standard script (6.1)

// In every campaign battle (not the tutorial, which keeps only `hubhp`). `first` is generated by buildBattle.
export const STANDARD_SCRIPT = [
  { id: 'sight', when: { k: 'sighted' }, bank: 'sight.thorn', pri: 'event', once: true, if: 'thorn' },
  { id: 'sight', when: { k: 'sighted' }, bank: 'sight.lumen', pri: 'event', once: true, if: 'lumen' },
  { id: 'base', when: { k: 'baseHit' }, bank: 'basehit', pri: 'event', once: false },
  { id: 'tower', when: { k: 'sighted', tag: 'tower' }, bank: 'tower', pri: 'event', once: true },
  { id: 'air', when: { k: 'sighted', tag: 'air' }, bank: 'air', pri: 'event', once: true },
  { id: 'hubhp', when: { k: 'hubHp', pct: 40 }, bank: 'hubhp', pri: 'story', once: true },
  { id: 'hubdown', when: { k: 'hubDown' }, bank: 'hubdown.thorn', pri: 'story', once: true, if: 'thorn' },
  { id: 'hubdown', when: { k: 'hubDown' }, bank: 'hubdown.lumen', pri: 'story', once: true, if: 'lumen' },
  { id: 'last3', when: { k: 'structuresLeft', n: 3 }, bank: 'last3', pri: 'event', once: true },
  { id: 'home', when: { k: 'start', sec: 8 }, pri: 'story', once: true, if: 'home',
    say: ['penn', "That's the strike force, still at home. More of them than the nest alone."] },
  { id: 'mil1', when: { k: 'start', sec: 5 }, pri: 'story', once: true, if: 'militia',
    say: ['strand', "Wren militia on your flank, Commander. We hold our corner. You do the walking."] },
  { id: 'mil2', when: { k: 'hubHp', seat: 2, pct: 50 }, pri: 'story', once: true, if: 'militia',
    say: ['strand', "My Command Yard is burning. If you can spare anyone, now would be good."] },
  { id: 'mil3', when: { k: 'defeat', seat: 2 }, pri: 'story', once: true, if: 'militia',
    say: ['varga', "The militia's gone. We finish this for them."] },
  { id: 'host1', when: { k: 'start', sec: 5 }, pri: 'story', once: true, if: 'host',
    say: ['ilun', "The Lattice is with you. We are slow to move. Hold until the seventh minute."] },
  { id: 'host2', when: { k: 'time', sec: 420 }, pri: 'story', once: true, if: 'host',
    say: ['ilun', "We come. Light travels slowly through stone, but it arrives."] },
  { id: 'host3', when: { k: 'defeat', seat: 2 }, pri: 'story', once: true, if: 'host',
    say: ['ilun', "Our Beacon is dark. The rest is yours to finish, short-lived."] },
];

// ---------------------------------------------------------------- briefings (6.2-6.15)

const DESTROY = 'Destroy every enemy structure.';

export const BRIEFINGS = {
  // No briefing screen: tutorial step 0 is the briefing (6.2, 7.4).
  kettle: {
    title: 'Kettle Yard',
    lines: [
      ['varga', "Commander, welcome to Kettle Yard. What's left of it. Hale wants flux flowing by the end of the " +
        "week, and Penn says there's a nest across the canal. Let's get the lights on."],
    ],
    objectives: ["Follow Varga's steps.", DESTROY],
  },
  tallow: {
    title: 'Tallow Drift',
    lines: [
      ['penn', "Tallow Drift. Flat, wet, and the vents here run rich. One small nest, sitting right on them."],
      ['varga', "Flux fields. Take them and every landing after this starts with a pump running and a full tank."],
      ['penn', "Also, there are lights on the southern lane. Not ours. They're just watching."],
    ],
    // `alt`: the first entry whose condition holds replaces `lines` (after a beat already answered them)
    alt: [{
      if: 'accordMet',
      lines: [
        ['penn', "Tallow Drift. Flat, wet, and the vents here run rich. One small nest, sitting right on them."],
        ['varga', "Flux fields. Take them and every landing after this starts with a pump running and a full tank."],
        ['penn', "Ilun's lights are on the southern lane again. The Accord is still watching."],
      ],
    }],
    objectives: [DESTROY],
  },
  cinder: {
    title: 'Cinder Step',
    lines: [
      ['varga', "Cinder Step. The old smelter world. The ore is still there, under about a thousand legs."],
      ['penn', "Small nest by the slag lake. And I'm picking up a carrier wave from the north. Union band. Weak."],
      ['hale', "Disregard stray signals. The ore is the deliverable."],
    ],
    alt: [{
      if: 'wrenCalled', // Strand has already spoken on the channel (wren_call)
      lines: [
        ['varga', "Cinder Step. The old smelter world. The ore is still there, under about a thousand legs."],
        ['penn', "Small nest by the slag lake. Wren Hold is one lane north of it."],
        ['hale', "The ore is the deliverable, Commander."],
      ],
    }],
    objectives: [DESTROY],
  },
  pale: {
    title: 'Pale Ford',
    lines: [
      ['varga', "Pale Ford. Three lanes meet here. Hold it and it counts double behind every landing next door."],
      ['penn', "This brood is organised. A den, a spine tower, Skitters on patrol. River between us, two fords."],
      ['varga', "Two fords means two ways in. For them too."],
    ],
    objectives: [DESTROY],
  },
  wren: {
    title: 'The relief of Wren Hold',
    lines: [
      ['strand', "Colonel Strand, Wren Hold garrison. Two months under siege. We have walls, one Barracks, and " +
        "very little else."],
      ['hale', "Wren Hold was written off last quarter. It is not on your list, Commander."],
      ['varga', "It's on mine. North-east corner. Keep Strand's Command Yard standing."],
    ],
    objectives: [DESTROY, "Bonus: Strand's Command Yard survives."],
    // After the deadline Wren Hold is an ordinary Thornkin Camp (6.6): briefingFor uses this with ctx.wrenFallen.
    fallen: {
      title: 'Wren Hold',
      lines: [
        ['penn', "Wren Hold. Strand's beacon is still on the mast, still asking for help. The walls are theirs now."],
        ['varga', "A proper camp on top of his yard. We take it back for what it was."],
      ],
      objectives: [DESTROY],
    },
  },
  sunder: {
    title: 'Sunder Rock',
    lines: [
      ['penn', "Sunder Rock. One big crater full of lava, and everything worth having sits on the rim."],
      ['varga', "There's a Corps arsenal under the ash. And it is the back road to Rootfall, around Brink."],
    ],
    extra: [{ if: 'militia', line: ['strand', "My people know this rock. We'll hold the north rim."] }],
    objectives: [DESTROY],
  },
  brink: {
    title: 'Brink',
    lines: [
      ['varga', "Brink was the Corps' muster yard. There are rifle sections sealed in the bunkers under it. I want " +
        "them back."],
      ['penn', "This brood is organised. Proper patrols, two towers, a proper economy."],
      ['varga', "Every road crosses the central plaza. Own the plaza and you own Brink."],
    ],
    objectives: [DESTROY],
  },
  narrows: {
    title: 'The Narrows',
    lines: [
      ['penn', "The Narrows. Six spine towers that I could count before they started shooting at me."],
      ['varga', "This brood has had years. It sits behind its towers for eight minutes, then comes out all at once."],
      ['varga', "Bring a Reserve, or cut it off first. There's a Corps depot under it worth having."],
    ],
    objectives: [DESTROY],
  },
  glass: {
    title: 'Glass Verge',
    lines: [
      ['ilun', "You stand at the edge of the Lattice, short-lived. We have not fired on you. Consider what you begin."],
      ['hale', "The Accord is sitting on a weapons archive. The Board would view its acquisition favourably."],
      ['varga', "Their shields recharge if you stop hitting. So don't stop."],
    ],
    objectives: [DESTROY],
  },
  shoal: {
    title: 'Lantern Shoal',
    lines: [
      ['penn', "Lantern Shoal. That's a Union foundry down there, with crystal growing through the roof."],
      ['varga', "If the presses still work I can hand you two Walkers at every landing. And it is a door into " +
        "Deepbriar."],
      ['ilun', "We kept your machines from rusting. We did not expect thanks."],
    ],
    objectives: [DESTROY],
  },
  rootfall: {
    title: 'Rootfall',
    lines: [
      ['penn', "Rootfall. This is where they come up. The ground is alive with them, and they come fast."],
      ['hale', "There is a Board relay at Rootfall. Secure it. Do not access it."],
      ['varga', "A relay that isn't on any chart I own. Hold the first four minutes. Then we go and look."],
    ],
    alt: [{
      if: 'relayKnown', // a retake: the relay was opened and decided on the first capture
      lines: [
        ['penn', "Rootfall again. They came back up through the same ground, and they came fast."],
        ['varga', "We know what's under that hatch now. Hold the first four minutes, then take it back."],
      ],
    }],
    objectives: [DESTROY],
  },
  gate: {
    title: 'Marrow Gate',
    lines: [
      ['varga', "Marrow Gate. The pass down to the Throat. As long as they hold it, its brood stands at Deepbriar too."],
      ['penn', "Fortress brood. Six towers on the crater rim, and a lot of teeth behind them."],
      ['varga', "If there's a battle worth a Reserve, this is it."],
    ],
    objectives: [DESTROY],
  },
  chime: {
    title: 'Chime Deep',
    lines: [
      ['ilun', "This is the Ninth Facet. A thousand years of thought stand here. You come to break it for a recipe."],
      ['hale', "Their core holds armour science decades ahead of ours. Acquire it."],
      ['varga', "Biggest ground we've fought on. They're patient and shielded. Expand early."],
    ],
    objectives: [DESTROY],
  },
  deepbriar: {
    title: 'Deepbriar',
    lines: [
      ['varga', "Deepbriar. The Throat. Whatever the swarm answers to is rooted under that crater."],
      ['penn', "Citadel brood on the far rim."],
      ['hale', "Secure the Throat, Commander. Everything else has been a rehearsal."],
    ],
    extra: [
      { if: 'brood', at: 2, line: ['penn', "The Gate's brood is down there with it."] },
      { if: 'relayShut', line: ['varga', "For the record, I know what he wants it for. So do you."] },
    ],
    objectives: [DESTROY],
  },
};

// The situational briefing line (6.1, 6.16): the first entry whose condition holds is shown, at most one.
// Conditions on ctx: retake; reliefAccepted with favour >= 1 / favour 0; cut; strikeSource; support 1 / 3; reserve.
export const BRIEFING_SITUATION = [
  { if: 'retake', line: ['varga', "We held this once. We know the ground."] },
  { if: 'reliefFavour', line: ['hale', "The Long Haul is releasing additional assets. Do not make this a habit."] },
  { if: 'reliefNoFavour', line: ['varga', "I've stripped the ship's own security detail. Don't tell Hale."] },
  { if: 'cut', line: ['varga', "Nothing has reached them for a while. Half the bank, half the fight. Finish it."] },
  { if: 'strikeSource', line: ['penn', "Their strike force is still loading pods. Hit them now and it never launches. " +
    "But half of it is here."] },
  { if: 'support1', line: ['varga', "One lane behind us and nothing prebuilt. We start from a Command Yard and good " +
    "intentions."] },
  { if: 'support3', line: ['varga', "Short supply lines on every side. I like short supply lines."] },
  { if: 'reserve', line: ['varga', "Reserve company is loaded. Four Riflemen, two Grenadiers, extra ore."] },
];

// The situational lines that can apply to a defence (the Garrison base is prebuilt, so support lines do not fit).
const DEFENCE_SITUATIONS = new Set(['reliefFavour', 'reliefNoFavour', 'reserve']);

// ---------------------------------------------------------------- battle radio scripts (6.2-6.15)

const story = (id, when, speaker, text, extra = {}) => ({ id, when, say: [speaker, text], pri: 'story', once: true, ...extra });
const at = (sec) => ({ k: 'start', sec });
const time = (sec) => ({ k: 'time', sec });
const HUBDOWN = { k: 'hubDown' };

export const SCRIPTS = {
  // The tutorial: its steps are the radio (7.4). Of the standard script only `hubhp` (6.2).
  kettle: [
    { id: 'hubhp', when: { k: 'hubHp', pct: 40 }, bank: 'hubhp', pri: 'story', once: true },
  ],
  tallow: [
    story('open', at(5), 'varga', "Open ground, no walls. Get Riflemen out early and keep your Engineers mining."),
    story('lights', time(240), 'penn', "Those lights again, south ridge. Crystal. They're not moving. Just counting us, I think.", { if: '!accordMet' }),
    story('lights', time(240), 'penn', "Accord lights on the south ridge. Not moving. Ilun is keeping count.", { if: 'accordMet' }),
    story('pump', { k: 'built', type: 'f_extract' }, 'varga', "Pump's down on the vent. Put three Engineers inside and it pays for itself."),
    story('hubdown', HUBDOWN, 'marrow', "the sweet ground. taken. the cold comes up behind us."),
  ],
  cinder: [
    story('open', at(5), 'varga', "Lava on both flanks. The roads are narrow, so the fight comes to you along them."),
    story('signal', time(200), 'penn', "That signal again. It's a loop. 'Wren Hold, still holding.' Somebody's alive up there.", { if: '!wrenCalled' }),
    story('signal', time(200), 'penn', "Strand's loop is still on the band. 'Wren Hold, still holding.' One lane north.", { if: 'wrenCalled' }),
    story('hubdown', HUBDOWN, 'marrow', "heart-hurt. scatter. scatter."),
  ],
  pale: [
    story('open', at(5), 'varga', "Two fords. Watch both, or put a turret on the one you can't watch."),
    story('turret', { k: 'built', type: 'f_turret' }, 'varga', "Turret's up. That's one ford they'll think twice about."),
    story('hubdown', HUBDOWN, 'varga', "Junction's ours. Anything they hold south of here just lost its supply."),
  ],
  wren: [
    story('mil1', at(5), 'strand', "Good to see Union colours. We'll hold our gate. You do the walking.", { if: 'militia' }),
    story('wall', { k: 'baseHit', seat: 2 }, 'strand', "They're at my wall. We'll manage a while. Don't take all day.", { if: 'militia' }),
    story('hubdown', HUBDOWN, 'strand', "Two months. Then you turn up and it takes a morning.", { if: 'militia' }),
    // Wren Hold after the deadline: an ordinary assault, no militia
    story('open', at(5), 'varga', "Canals on every edge and the plaza in the middle. Strand's walls face the wrong way now.", { if: '!militia' }),
    story('hubdown', HUBDOWN, 'penn', "Their heart's down. Strand's beacon is still blinking. I'm switching it off.", { if: '!militia' }),
  ],
  sunder: [
    story('open', at(5), 'varga', "Nothing walks across that crater. Pick a side to go around, and watch the other."),
    story('rim', time(300), 'penn', "Heat shimmer on the far rim. No, that's them. They're on the move around the crater."),
    story('hubdown', HUBDOWN, 'marrow', "the hot stone. we were warm here. we were warm."),
  ],
  brink: [
    story('open', at(5), 'varga', "Canals on every edge. The plaza in the middle is the only road. Hold it."),
    story('hubdown', HUBDOWN, 'varga', "Bunker doors are opening. Four Riflemen, slightly dusty, reporting for duty."),
  ],
  narrows: [
    story('open', at(5), 'varga', "Don't feed those towers one squad at a time. Build up. Go in together."),
    story('tower', { k: 'sighted', tag: 'tower' }, 'varga', "Spine towers outrange Riflemen. Bring Grenadiers or Walkers, in a group."),
    story('grens', { k: 'trained', type: 'f_gren', n: 4 }, 'varga', "Four Grenadiers. Now we can talk to those towers."),
    story('hubdown', HUBDOWN, 'marrow', "the deep place. the safe place. no safe place."),
  ],
  glass: [
    story('open', at(5), 'ilun', "So. The Loud choose noise."),
    story('flanks', time(200), 'varga', "Wide open flanks and no walls worth the name. Keep the army between them and the Engineers."),
    story('hubdown', HUBDOWN, 'ilun', "A Beacon dims. We remember every one."),
  ],
  shoal: [
    story('open', at(5), 'varga', "Same river, two fords. Find out which one their Obelisk covers before you commit."),
    story('hubdown', HUBDOWN, 'ilun', "The Shoal goes dark. You will find your machines in good order. We are not vandals."),
  ],
  rootfall: [
    story('open', at(5), 'varga', "Open flanks, no walls. They rush early. Riflemen and a turret, now."),
    story('turret', { k: 'built', type: 'f_turret' }, 'varga', "Turret's up. They'll hit it first. Let them."),
    story('burning', time(480), 'marrow', "burning below. burning above. where. where do we go."),
    story('hubdown', HUBDOWN, 'varga', "Relay Six. It's still transmitting. Straight down. Into the Throat.", { if: '!relayKnown' }),
    story('hubdown', HUBDOWN, 'varga', "Rootfall is ours again. The hatch is still welded. Relay Six stays dark.", { if: 'relayShut' }),
    story('hubdown', HUBDOWN, 'varga', "Rootfall is ours again. Relay Six never stopped transmitting.", { if: 'relayRestored' }),
  ],
  gate: [
    story('open', at(5), 'varga', "Towers on the rim cover both roads. Pick one road and break it properly."),
    story('hubdown', HUBDOWN, 'marrow', "the gate. open. they are on the throat-road. old one. old one. they come."),
  ],
  chime: [
    story('open', at(5), 'varga', "Four corners and a lot of ground. Take a second base early. They won't move before seven minutes."),
    story('second', { k: 'built', type: 'f_hub', n: 2 }, 'varga', "Second Yard is up. Now we can afford to be patient too."),
    story('lancers', time(400), 'penn', "Lancers with the column. Their beams eat armour, so keep the Walkers behind the Riflemen."),
    story('last3', { k: 'structuresLeft', n: 3 }, 'ilun', "You will have what you came for. It will not be worth what you paid."),
    story('hubdown', HUBDOWN, 'ilun', "The Ninth Facet falls silent. I remain. I will watch what you do at the Throat."),
  ],
  deepbriar: [
    story('open', at(5), 'varga', "Don't look at the crater too long. Second base early. This one is a siege."),
    story('ravager', { k: 'sighted', type: 't_ravager' }, 'penn', "Thrasher! Big as a shuttle. Grenadiers and Walkers on it, all together."),
    story('warm', time(330), 'marrow', "you again. warm ones. you bring the fire with you."),
    story('door', { k: 'structuresLeft', n: 6 }, 'marrow', "we only wanted the door. the door home. you are standing in it."),
    story('hubdown', HUBDOWN, 'marrow', "the old one falls. listen. listen. it is not us who burn the deep."),
  ],
};

// ---------------------------------------------------------------- debriefs (6.2-6.15)

export const DEBRIEFS = {
  kettle: {
    win: [
      ['varga', "Kettle Yard is ours. They were in the pump galleries. All of them. Like they were hiding."],
      ['penn', "No crew, Commander. No bodies. Just scorch marks on the pump floor. From underneath."],
      ['varga', "You know the basics. The rest you'll learn by doing. I'll chip in."],
    ],
    // the Command Yard lost: the tutorial restarts from step 0 (6.2, 7.5)
    loss: [['varga', "Let's call that a drill. Again."]],
  },
  tallow: {
    win: [
      ['varga', "Flux fields are ours. Pumps go in tonight."],
      ['penn', "The lights left when the nest fell. Like they'd seen enough."],
    ],
    loss: [['varga', "A nest that size shouldn't have stopped us. More Riflemen before we walk out next time."]],
  },
  cinder: {
    win: [
      ['varga', "Smelters are warm again. Three hundred more ore at every landing, and two more Engineers to dig it."],
      ['penn', "Wren Hold is one lane north. Just saying, Commander."],
    ],
    loss: [['penn', "They came out of the vents behind us. I should have seen it. Sorry, Commander."]],
  },
  pale: {
    win: [['varga', "Junction's open. Any landing next door to Pale Ford now has two systems' worth of supply behind it."]],
    loss: [['varga', "They held the fords. Next time we cross at both, at once."]],
  },
  wren: {
    // win with Strand's Command Yard kept; debriefFor uses winNoKeep when ctx.keepLost
    win: [
      ['strand', "Wren Hold stands, and it stands with you. My people will fight at Sunder Rock and at Brink."],
      ['hale', "Noted. The Board's support will reflect it."],
    ],
    winNoKeep: [['strand', "We lost the Yard and a lot of good people. What's left of us is yours, Commander."]],
    loss: [['strand', "We're still here. Barely. Come back soon, or don't bother."]],
    // Wren Hold retaken after it fell (ctx.wrenFallen)
    fallen: {
      win: [
        ['varga', "Wren Hold is ours. No militia left to join us. Just the walls, and Strand's beacon."],
        ['penn', "I left the beacon on. Felt wrong to switch it off."],
      ],
      loss: [['varga', "They dug in on top of his yard. We needed more than we brought."]],
    },
  },
  sunder: {
    win: [['varga', "The arsenal's intact. An Armory goes up with every landing from now on. And we're on Rootfall's " +
      "doorstep from the north."]],
    loss: [['penn', "We went one way round and they went the other. Next time we lock the door first."]],
  },
  brink: {
    win: [
      ['varga', "Brink is ours. Four Riflemen walk out with us at every landing from now on."],
      ['penn', "Rootfall's next door. You can see the nests glowing from here."],
    ],
    loss: [['varga', "They out-produced us. We need another side to come at them from, or a Reserve."]],
  },
  narrows: {
    win: [['varga', "The Narrows are ours, towers and all. And the depot was sealed: a full Reserve company's kit, " +
      "still in its crates."]],
    loss: [['varga', "I did mention the towers. We go around, or we come back with more."]],
  },
  glass: {
    win: [
      ['varga', "Their archive reads like a weapons manual written by a poet. Weapons I, for good."],
      ['penn', "They never came north of the lakes, Commander. Not once. Until we did."],
    ],
    loss: [['ilun', "Go back to your ships. The offer is gone. The door is not yet a wall."]],
  },
  shoal: {
    win: [['varga', "Presses work. Two Walkers per landing. Somebody oiled them. Recently."]],
    loss: [['penn', "Their shields came back faster than we could chip them. We hit harder next time, all at once."]],
  },
  rootfall: {
    // The first capture follows this with the `relay` beat and the relay choice (RELAY). Nothing here may promise
    // what the Bloom does next: that depends on the choice still to come.
    win: [
      ['varga', "Rootfall is ours, and the relay with it. Give me a minute with that hatch."],
    ],
    // a retake (the relay was decided on the first capture): no hatch, the relay as it was left
    winAlt: [{
      if: 'relayKnown',
      lines: [['varga', "Rootfall is ours again."]],
      extra: [
        { if: 'relayShut', line: ['varga', "The hatch is still welded. Relay Six stays dark, and the nests should go quiet again."] },
        { if: 'relayRestored', line: ['varga', "Relay Six is still transmitting. Hale will be pleased. The swarm won't."] },
      ],
    }],
    loss: [['penn', "Too many, too fast. We need a wall up before the four-minute mark."]],
  },
  gate: {
    win: [
      ['varga', "The Gate is ours. Deepbriar fights alone now."],
      ['penn', "I can see the Throat from the pass. It's bigger than the charts say. A lot bigger."],
    ],
    loss: [['varga', "That fortress needs more than we brought. More support, a Reserve, or friends."]],
  },
  chime: {
    win: [
      ['varga', "Armor I, for good. And with the Core gone, the other Accord systems are cut off."],
      ['penn', "It used to sing, on the long-range. It's quiet now."],
    ],
    loss: [['ilun', "Leave. We will not follow you."]],
  },
  deepbriar: {
    // Then the `throat` beat (Old Marrow), the decision (DECISION) and the epilogue (EPILOGUE).
    win: [['varga', "It's over. The Throat is ours."]],
    extra: [
      { if: 'relayDark', line: ['varga', "Relay Six is still dark. Hale's shuttle is already on its way down."] },
      { if: 'relayFiring', line: ['varga', "Relay Six is still firing. I can hear it from here."] },
      { if: 'noRootfall', line: ['varga', "Commander. There are Union charge casings in the crater. Hundreds. Old ones " +
        "and new ones."] },
    ],
    loss: [
      ['varga', "We pull out. They are still gathering down there, so it will not be easier next turn. We need " +
        "another door, a Reserve, or friends."],
      ['hale', "Regrettable. The Board expects better."],
    ],
  },
};

// ---------------------------------------------------------------- defences (6.16)

export const DEFENCE = {
  briefing: {
    title: 'Defence of {sys}',
    thorn: ['penn', "Landing pods inbound on {sys}! Strength {S}. They attack three minutes after they touch down."],
    lumen: ['penn', "Accord landing on {sys}! They form up for four minutes, then they come."],
    gar0: ['varga', "All we have there is a Command Yard and a Habitat. Build fast."],
    gar1: ['varga', "The garrison's turrets will buy you time. Use it."],
    objectives: ['Destroy the landing camp (every enemy structure).'],
  },
  script: [
    story('open', at(5), 'varga', "They attack from three minutes and they don't stop. Hold first. Then go and burn the camp.", { if: 'thorn' }),
    story('open', at(5), 'ilun', "You taught us this. We learn quickly.", { if: 'lumen' }),
    story('form', at(12), 'varga', "Accord landing. They take four minutes to form up. Use every one of them.", { if: 'lumen' }),
    story('feed', time(360), 'varga', "Their camp keeps feeding the attack. It won't end until you end it."),
    story('hubdown', HUBDOWN, 'varga', "Camp's down. The strike is over."),
  ],
  debrief: {
    win: [['varga', "{sys} holds, and their strike force is gone. They'll need time before they try again."]],
    loss: [['varga', "{sys} is gone. They are digging a proper camp there. Taking it back will be a real fight."]],
  },
};

// ---------------------------------------------------------------- story beats (2.5, 6.17)

// Each beat: at most four lines, shown once. `card` names an act card (ACT_CARDS) or 'opening' shown before the
// lines; `dispatch: true` means the Board's dispatch status line (REPORT.dispatch) follows; `show` names the UI
// element the beat introduces (8.2). Lines may hold {placeholders} (fill).
const KETTLE_MAP_LINE = ['varga', "Three systems in reach. The marks under each are my guess at the odds. Tallow " +
  "Drift is the gentle one. Start there."];

export const BEATS = {
  premise: { card: 'opening', lines: [], text: OPENING.text },
  // shown after the tutorial's win debrief (DEBRIEFS.kettle.win), on the star map for the first time. When the
  // tutorial was skipped (event { k: 'beat', id: 'kettle', skipped: true }) there is no battle and no debrief, so
  // play `skipped` instead of `lines`: the Kettle Yard clues (pump galleries, scorch marks from underneath, which set
  // up Rootfall) followed by the same map line. beatLines(event) picks the right one.
  kettle: {
    lines: [KETTLE_MAP_LINE],
    skipped: [...DEBRIEFS.kettle.win.slice(0, 2), KETTLE_MAP_LINE],
  },
  drinking: {
    lines: [
      ['penn', "Commander, they weren't guarding that nest. They were curled round the vents. They're not hunting " +
        "us. They're *drinking*."],
      ['marrow', "warm. below is burning. warm here."],
      ['varga', "Did the static just talk?"],
    ],
  },
  wren_call: {
    show: ['reserves', 'favour', 'wrenDeadline'],
    lines: [
      ['strand', "This is Colonel Strand, Wren Hold garrison. We have held for two months. We cannot hold much longer."],
      ['hale', "Wren Hold was written off last quarter. Do not divert assets. The Board supports commanders who " +
        "follow the plan."],
      ['varga', "He means the Reserve companies. Go north and he sends fewer. It is one lane from Cinder Step. " +
        "I'm only saying."],
    ],
  },
  // The strike announcement itself is the report's status line (REPORT.strikeAnnounced), shown above this beat
  // (statusFirst: the beat explains the strike line, 6.17).
  strike1: {
    show: ['garrison'], statusFirst: ['strikeAnnounced'],
    lines: [
      ['varga', "A Garrison of {S} holds it without us. Less, and it falls. We can post a Reserve, fortify, defend " +
        "it ourselves, or hit {source} first."],
      ['marrow', "warm-place. take the warm-place back."],
    ],
  },
  contact: {
    lines: [
      ['ilun', "Loud ones. I am Ilun, Speaker of the Ninth Facet. You pour fire into a wound and call it a well. Look."],
      ['penn', "It sent an image. Canisters with Union stencils, falling into a crater. Hundreds."],
      ['hale', "Fabricated. Accord propaganda. Proceed."],
      ['varga', "She wants something. She'll name it soon."],
    ],
  },
  bloom1: {
    show: ['bloom'],
    lines: [
      ['penn', "Every nest in the Reach just got louder. More of them coming up, everywhere at once."],
      ['varga', "It starts at Rootfall, every fourth turn by my count. Take Rootfall and it stops."],
    ],
  },
  offer: {
    show: ['accord', 'pact'],
    lines: [
      ['ilun', "Give back the flux fields of Tallow Drift, and the Lattice will stand beside you once, where you " +
        "choose, and open its roads to you."],
      ['hale', "Any arrangement with the Accord would be viewed very poorly."],
      ['varga', "Her offer won't outlast our first step onto the approaches."],
    ],
  },
  act2: {
    card: 2, dispatch: true,
    lines: [['hale', "Good progress. Your objective is now the Throat at Deepbriar. Secure it before the swarm " +
      "outgrows us."]],
  },
  wren_saved: {
    lines: [
      ['strand', "Wren militia, stand to. From today we march with the Corps."],
      ['varga', "Wren Hold is on the map in our colours. Hale can put that in his quarterly report."],
    ],
  },
  wren_fallen: {
    lines: [
      ['strand', "Wren Hold to any Union vessel. They are through the wall. It was an honour. Strand out."],
      ['hale', "Regrettable."],
    ],
  },
  pact: {
    lines: [
      ['ilun', "It is done. The fields return to the Lattice. Call once, and we will come."],
      ['hale', "You have ceded a Union asset to a foreign power. This will be reviewed."],
      ['varga', "I'll miss the flux. I won't miss having them at our backs."],
    ],
  },
  war: {
    lines: [
      ['ilun', "Then the Loud are what we feared. We will not be gentle twice."],
      ['hale', "Excellent initiative, Commander."],
    ],
  },
  // shown after DEBRIEFS.rootfall.win on the first capture; then the relay choice (RELAY)
  relay: {
    lines: [
      ['varga', "I'm in. These are firing logs. Project Wellspring: flux charges into the Throat to widen it, each " +
        "one bigger than the last."],
      ['varga', "Kettle Yard wasn't overrun. A charge surged under it. The swarm is running from the fire. Every " +
        "Bloom is one more charge."],
      ['hale', "You were told not to access it. Leave the relay running, Commander. The Board will be generous."],
    ],
  },
  act3: {
    card: 3, dispatch: true,
    lines: [
      ['marrow', "we hear you on the stone above. warm ones. we cannot go back down. it burns."],
      ['penn', "They've stopped spreading. They're all heading one way. Down. To Deepbriar."],
    ],
  },
  // shown after DEBRIEFS.deepbriar.win; then the decision (DECISION) and the epilogue (EPILOGUE)
  throat: {
    lines: [['marrow', "the door is yours. warm ones. what will you do with it."]],
  },
};

// ---------------------------------------------------------------- choices (2.6, 6.12)

// Caps of 4.12 (rules.js RULES.maxReserves / maxFavour; test/campaign-story.test.js checks they agree). Text that
// promises a company or a favour change must not promise what the cap takes away.
const MAX_RESERVES = 2;
const MAX_FAVOUR = 3;

// `text` and `reply` are the uncapped wording. Show relayChoice(key, state) instead: it drops the promises the
// caps would break (favour already 0 or 3, Reserves already full).
export const RELAY = {
  title: 'Relay Six',
  prompt: 'Hale ordered the relay left running. What do you do with it?',
  shut: {
    label: 'Shut Relay Six',
    text: 'The Bloom stops. You keep the logs. Board favour −1.',
    reply: [['varga', "Dark. I welded the breaker myself."], ['hale', "That will be remembered."]],
  },
  restore: {
    label: 'Restore it as ordered',
    text: 'Board favour +1 and a Reserve company now. The Bloom runs on at half rate.',
    // Varga says nothing.
    reply: [['hale', "Sensible. A company is on its way down."], ['penn', "Chief? ... Chief."]],
  },
};

/**
 * The relay choice as it should be shown for this campaign state: { label, text, reply }. `key` is 'shut' or
 * 'restore' (the rules action's choice 'restored' is accepted too). Only state.reserves and state.favour are read.
 */
export function relayChoice(key, { reserves = 0, favour = 0 } = {}) {
  if (key === 'restored') key = 'restore';
  const c = RELAY[key];
  if (!c) throw new Error(`unknown relay choice ${key}`);
  if (key === 'shut') {
    if (favour > 0) return { label: c.label, text: c.text, reply: c.reply };
    return { label: c.label, text: 'The Bloom stops. You keep the logs. Board favour is already as low as it goes.', reply: c.reply };
  }
  const gains = [];
  if (favour < MAX_FAVOUR) gains.push('Board favour +1');
  if (reserves < MAX_RESERVES) gains.push('a Reserve company now');
  const full = [];
  if (favour >= MAX_FAVOUR) full.push('Board favour is already at its highest');
  if (reserves >= MAX_RESERVES) full.push('your Reserves are full, so no company comes');
  const head = gains.length ? cap(gains.join(' and ')) + '. ' : '';
  const capped = full.length ? cap(full.join(', and ')) + '. ' : '';
  const text = `${head}The Bloom runs on at half rate.${capped ? ' ' + capped.trim() : ''}`;
  const reply = reserves < MAX_RESERVES ? c.reply : [['hale', "Sensible."], c.reply[1]];
  return { label: c.label, text, reply };
}

// The decision at the Throat (2.6). `needs` is shown in place of a choice that has not been earned.
export const DECISION = {
  title: 'The Throat',
  prompt: 'The Throat is yours. Up to three roads lead from here, and two of them had to be earned on the way.',
  choices: {
    well: {
      label: 'Hand the Throat to the Board',
      text: "Hale gets his deliverable. Whatever is on the far side keeps burning.",
      needs: null,
    },
    watch: {
      label: 'Hold the Throat and keep Wellspring shut',
      text: "You defy the Board with the logs in your hand. The Rift stays open, and quiet.",
      needs: 'Needs Relay Six shut.',
    },
    closing: {
      label: 'Let the Accord seal the Rift',
      text: "The Accord closes the wound. The Reach loses its flux within a generation.",
      needs: 'Needs the Pact with the Accord.',
    },
  },
};

// ---------------------------------------------------------------- endings and epilogue (2.7)

export const ENDINGS = {
  well: {
    title: 'The Well',
    text: 'Wellspring resumes at full scale. Endless flux, a burned world beyond.',
    panels: [
      ['varga', "Flux output up four hundred percent. The Board sent a plaque. It's very shiny."],
      ['marrow', "cold now. quiet now. we are. fewer."],
    ],
    hale: ['hale', "Exemplary. The Board rewards results."],
    closing: 'The Union held the Rift. It never asked what that cost the far side.',
  },
  watch: {
    title: 'The Watch',
    text: 'The Rift stays open at its natural width. No more charges, less flux, an uneasy peace.',
    panels: [
      ['varga', "Relay Six stays dark. Hale can file all the complaints he likes. I welded the hatch."],
      ['marrow', "the burning stops. the door stays. we watch you. you watch us."],
    ],
    hale: ['hale', "This will be reviewed, Commander. At length."],
    closing: 'The Rift stayed open, and quiet. Nobody knows for how long.',
  },
  closing: {
    title: 'The Closing',
    text: 'The wound closes. Peace, and flux runs out within a generation.',
    panels: [
      ['ilun', "The wound closes. You gave up a well that was never yours. That is rare among the Loud."],
      ['marrow', "home. going home. the burning stops. we remember you. warm ones."],
    ],
    hale: ['hale', "This will be reviewed, Commander. At length."],
    closing: 'The Reach went dark one vent at a time. The far side began to heal.',
  },
};

// Panels 3 and 4 by flags, and the extra panel (2.7). Closing cards are set in italics.
export const EPILOGUE = {
  wren: {
    saved: ['strand', "Wren Hold is planting again. You came when the Board didn't. We know which was which."],
    fallen: ['varga', "We never found Strand. Only his beacon, still asking for help."],
    // never relieved and never fell: the campaign was won by turn 6
    besieged: ['strand', "Somebody finally broke the siege from the far end. I'll take it."],
  },
  accord: {
    pactClosing: ['varga', "A generation of flux left. So we learn to build without it. Engineers are good at that."],
    pact: ['ilun', "You stood beside us, and then you closed your hand. We will remember both."],
    war: ['penn', "Chime Deep is dark now. It used to sing, on the long-range. I never told anyone I listened."],
    // at war, but Chime Deep was never taken: it still sings
    warChime: ['penn', "Chime Deep still sings on the long-range. Angrier now. I never told anyone I listened."],
    neutral: ['ilun', "You kept your distance, short-lived. So shall we."],
  },
  extra: {
    wellRestored: ['varga', "I switched it back on myself. I keep telling myself that was an order."],
    wellNoRootfall: ['penn', "Found Union charge casings in the Throat. Old ones, new ones. Nobody will tell me why."],
  },
  record: {
    title: 'Record',
    turns: 'Turns', battles: 'Battles', defeats: 'Defeats', reliefs: 'Relief accepted', restarts: 'Restarts',
    favour: 'Board favour at the end',
  },
  medals: {
    gold: { name: 'Gold', text: '9 turns or fewer, no defeat, no relief accepted, never on Easy.' },
    silver: { name: 'Silver', text: '12 turns or fewer, at most two defeats.' },
    bronze: { name: 'Bronze', text: 'The Throat is taken.' },
  },
  again: 'New campaign',
};

// ---------------------------------------------------------------- situation report (4.2, 6.17, 8.2, 8.3)

const nm = (x) => (SYSTEMS[x] ? SYSTEMS[x].name : String(x));
const list = (xs) => {
  const n = xs.map(nm);
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const said = (speaker, fn) => Object.assign(fn, { speaker });

// Status lines and the footer advisor line. Each entry is a function of plain data returning the text, with the
// speaker on its `.speaker` property; reportLine(key, args) returns [speaker, text]. System arguments take ids.
// The status keys and their arguments are exactly the status entries of rules.reportFor ({ id, sys, args }, rules.STATUS),
// so the controller shows a status line with reportLine(line.id, line.args).
const CUT_TEACH = 'A system cut off from its capital fights at half strength and feeds nobody. That works both ways.';
const cutSystems = ({ systems, sys }) => (systems && systems.length ? systems : sys ? [sys] : []);
export const REPORT = {
  /** { power: 'T' | 'L', src, tgt, S, outcome: 'hold' | 'fall' } */
  strikeAnnounced: said('penn', ({ power, src, tgt, S, outcome }) => {
    const opening = power === 'L' ? `Accord landers leaving ${nm(src)}` : `Pods launching from ${nm(src)}`;
    return `${opening}, heading for ${nm(tgt)}. Strength ${S}. As it stands, ${nm(tgt)} will ${outcome === 'fall' ? 'fall' : 'hold'}.`;
  }),
  /** { tgt, gar } */
  strikeHeld: said('varga', ({ tgt, gar }) => `${nm(tgt)} held. The garrison is down to ${gar}.`),
  /** { tgt, site (its site id; losing the system loses the site), cut: [ids of our systems now cut off] } */
  strikeFell: said('varga', ({ tgt, site, cut = [] }) => {
    const cost = [];
    if (site && SYSTEMS[tgt]) cost.push(`The ${siteNoun(tgt)} ${SYSTEMS[tgt].site === 'flux' ? 'go' : 'goes'} with it.`);
    if (cut.length) cost.push(`${list(cut)} ${cut.length > 1 ? 'are' : 'is'} cut off.`);
    return `We lost ${nm(tgt)}. ${cost.length ? cost.join(' ') + ' ' : ''}They are building a camp there.`;
  }),
  /** { tgt, src (null when the strike had no source left) } */
  strikeCancelled: said('penn', ({ tgt, src }) => `The strike on ${nm(tgt)} never launched.${src ? ` ${nm(src)} had other problems.` : ''}`),
  /** { sys }: where the strike force was broken */
  strikeSkipped: said('penn', ({ sys }) => `No pods this time. We broke their strike force at ${nm(sys)}.`),
  /** { systems: [enemy system ids newly cut off], first: bool (add the one-time teaching sentence, 4.2) } */
  cutOff: said('varga', (a) => {
    const ids = cutSystems(a);
    const many = ids.length > 1;
    return `${cap(list(ids))} ${many ? 'are' : 'is'} cut off. Half strength now, and nothing reaches ${many ? 'them' : 'it'}. `
      + `${many ? 'They' : 'It'} will not surrender, but ${many ? 'they' : 'it'} will not hurt us.${a.first ? ` ${CUT_TEACH}` : ''}`;
  }),
  /** { systems: [ids of ours newly cut off], first: bool } */
  ownCutOff: said('varga', (a) => {
    const ids = cutSystems(a);
    const many = ids.length > 1;
    return `${cap(list(ids))} ${many ? 'are' : 'is'} cut off from Anchor. No support from ${many ? 'them' : 'it'}, and nothing for `
      + `${many ? 'them' : 'it'}, until we reopen the lane.${a.first ? ` ${CUT_TEACH}` : ''}`;
  }),
  /** the one extra sentence the first time anything is cut off (4.2), when no cut-off line carries it */
  cutTeach: said('varga', () => CUT_TEACH),
  /** { pips }: one turn before a Bloom level */
  bloomSoon: said('penn', () => "The nests are getting louder again. Next turn, I think."),
  /** { level } */
  bloomLevel: said('penn', ({ level }) => `Bloom ${level}. Every nest in the Reach just grew. Strikes will be stronger too.`),
  bloomStopped: said('varga', () => "No new growth anywhere since Rootfall."),
  bloomSlowed: said('varga', () => "Growth has slowed since Rootfall. Not stopped."),
  /** { n, max }: the Gathering's count after this turn */
  gathering: said('penn', ({ n, max = 3 }) => `Deepbriar is filling up. One more Thrasher on the rim since yesterday. ${n} of ${max}.`),
  wrenLastTurn: said('strand', () => "Wren Hold. We can give you one more turn. After that there is nothing to relieve."),
  /** the rules' dispatch event as is: { n: companies offered (favour - 1), added: companies that fit under the
   *  Reserve cap }. Announces `added`; without it, `n`. */
  dispatch: said('hale', ({ n = 0, added = n }) => added > 0
    ? `The Board is sending ${added === 1 ? 'one Reserve company' : `${added} Reserve companies`}.`
    : n > 0
      ? "The Board has companies for you, but your Reserves are already full."
      : "The Board has no assets to spare for you at present."),
  /** { by: 'hale' | 'varga' }: relief after two fought defeats (4.15); Hale at favour 1 or more, else Varga */
  relief: said('hale', ({ by }) => by === 'varga'
    ? "I've stripped the ship's own security detail. Don't tell Hale."
    : "The Long Haul can release additional assets."),
  /** the depot's Reserve (4.12) */
  depot: said('varga', () => "The Narrows depot: one Reserve company's kit, ready for the next landing."),
  quiet: said('varga', () => "Quiet turn. I don't trust it."),

  // footer advisor lines (8.2): one line about the most urgent matter
  /** { sys }: turn 1, the recommended first target */
  adviseStart: said('varga', ({ sys }) => `${nm(sys)} is the gentle one. Start there.`),
  /** { target } */
  adviseStrike: said('varga', ({ target }) => `${nm(target)} will fall this turn unless we do something about it.`),
  adviseWren: said('varga', () => "Wren Hold won't last past turn 6. Your call, Commander."),
  advisePact: said('varga', () => "Ilun's offer is still on the table. It won't be once we reach the approaches."),
  adviseRelief: said('varga', () => "Relief is on offer for the next landing. No shame in taking it."),
  adviseDefault: said('varga', () => "Pick a target, Commander. The clock won't wait for us."),
};
REPORT.relief.speakerFor = ({ by }) => (by === 'varga' ? 'varga' : 'hale');

function siteNoun(id) {
  const s = SYSTEMS[id];
  const nouns = {
    flux: 'flux fields', ore: 'ore world', junction: 'junction', holdout: 'holdout', arsenal: 'arsenal',
    muster: 'muster yard', depot: 'depot', archive: 'archive', foundry: 'foundry', relay: 'relay', gate: 'Gate',
    core: 'Core', throat: 'Throat', capital: 'capital',
  };
  return nouns[s.site] || 'site';
}

/** [speaker, text] of a REPORT entry */
export function reportLine(key, args = {}) {
  const f = REPORT[key];
  if (!f) throw new Error(`unknown report line ${key}`);
  return [f.speakerFor ? f.speakerFor(args) : f.speaker, f(args)];
}

// Generated result lines of the debrief (8.6). Arguments take system ids.
export const RESULTS = {
  /** { sys, wrenFallen }: ours now, with the site's effect. A Wren Hold retaken after it fell has no militia and no
   *  site (6.6), so pass wrenFallen (state.flags.wren === 'fallen') for it. */
  gained: ({ sys, wrenFallen }) => (sys === 'wren' && wrenFallen
    ? `${nm(sys)} is yours, but the Wren militia is gone for good.`
    : `${nm(sys)} is yours: ${SITE_GAIN[SYSTEMS[sys].site] || 'a new foothold'}.`),
  /** { ids }: enemy systems that became reachable */
  inReach: ({ ids }) => `${cap(list(ids))} ${ids.length > 1 ? 'are' : 'is'} in reach.`,
  /** { ids }: enemy systems cut off by the win */
  cutOff: ({ ids }) => `${cap(list(ids))} ${ids.length > 1 ? 'are' : 'is'} cut off.`,
  /** { sys } */
  held: ({ sys }) => `${nm(sys)} holds. The next strike is skipped.`,
  /** { sys } */
  lost: ({ sys }) => `${nm(sys)} is lost.`,
  /** { sys }: a lost assault */
  failed: ({ sys }) => `The turn is spent and ${nm(sys)} is as strong as before.`,
  reserveSpent: () => 'The committed Reserve company is spent.',
  hostSpent: () => 'The Accord host has answered its one call.',
  depot: () => "The Narrows depot: one Reserve company.",
  keep: ({ kept }) => (kept ? "Strand's Command Yard stands: Wren Hold joins at Garrison 2." : "Strand's Command Yard fell: Wren Hold joins at Garrison 1."),
};

const SITE_GAIN = {
  flux: 'a Flux Pump and 200 flux in every battle',
  ore: '300 ore and 2 more Engineers in every battle',
  junction: 'it counts as two supporting systems next door',
  holdout: 'the Wren militia fights beside you at Sunder Rock and Brink',
  arsenal: 'an Armory in every battle',
  muster: '4 Riflemen in every battle',
  depot: 'one Reserve company, once',
  archive: 'Weapons I, for good',
  foundry: '2 Walkers in every battle',
  relay: 'Relay Six',
  gate: 'the Gate brood no longer stands at Deepbriar',
  core: 'Armor I, for good',
  throat: 'the Throat',
};

// ---------------------------------------------------------------- the Pact offer card (4.13, 8.2)

export const PACT = {
  title: 'The Pact',
  gain: [
    'The Accord host fights beside you once, at Marrow Gate or Deepbriar. At Deepbriar it holds the Gate brood off.',
    'The corridor: The Narrows, Marrow Gate and Deepbriar become targets through Accord space, as one supporting system.',
    'The Closing becomes possible.',
  ],
  pay: [
    'Tallow Drift is ceded to the Accord: no Flux Pump and no 200 flux in later battles.',
    'Board favour −1.',
    'Accord systems can no longer be attacked: no Accord technology, no Walkers.',
  ],
  closes: 'The offer closes when you first hold Rootfall, Marrow Gate or Lantern Shoal.',
  noTallow: 'Ilun wants the flux fields of Tallow Drift back. Take them before you can give them.',
  sign: 'Sign the Pact',
  later: 'Not now',
};

// ---------------------------------------------------------------- first-battles tips (7.6)

// Shown once per profile in the first two campaign battles, in their own slot. `touch` replaces `text` when the last
// input was a finger or a pen (picked when the tip is shown, docs/TOUCH.md 7.4); `touch` and `army` are touch only. `when` documents the trigger (evaluated by the client).
export const TIPS = {
  supply: { speaker: 'varga', when: 'supply used within 1 of the limit, limit below 200',
    text: "Supply blocked. Build a Habitat. Plan one ahead whenever you add a Barracks." },
  idle: { speaker: 'varga', when: 'an Engineer has had no order for 10 s',
    text: "Idle Engineer. Press F1 to find it, then send it to mine.", touch: "Idle Engineer. Tap Idle on the rail to find it, then tap an ore node." },
  noflux: { speaker: 'varga', when: '3:00 passed and no Flux Pump',
    text: "No flux yet. Grenadiers, Walkers and research all need it." },
  armory: { speaker: 'varga', when: 'first Armory finished, or the battle starts with one',
    text: "The Armory unlocks Grenadiers, good against swarms, and Weapons and Armor research." },
  foundry: { speaker: 'varga', when: 'first Foundry finished',
    text: "Walkers hit armour hard. They can't shoot air." },
  alert: { speaker: 'varga', when: 'an attacked event off screen',
    text: "Press Space to jump to the latest alert.", touch: "Tap Alert (!) on the rail to jump to the latest alert." },
  towers: { speaker: 'varga', when: 'first enemy tower sighted',
    text: "Towers outrange a lone unit. Gather a group, then go in together." },
  turret: { speaker: 'varga', when: "a Barracks, no Gun Turret, and the enemy's first attack 90 s away",
    text: "A Gun Turret by the Command Yard buys time. Build, then T." },
  repair: { speaker: 'varga', when: 'a structure damaged and an Engineer idle (always if tutorial step 15 was skipped)',
    text: "Engineers repair. Right-click a damaged building or Walker.",
    touch: "Engineers repair. Select one, tap Repair, then the building or Walker." },
  amove: { speaker: 'varga', when: 'tutorial step 16 skipped: the army has a plain move order towards the enemy',
    text: "Attack-move (A) fights everything on the way. A plain move walks past it.",
    touch: "Attack-move fights everything on the way. Tap Attack, then the target point. A plain tap walks past enemies." },
  touch: { speaker: 'varga', when: 'touch device, battle start',
    text: "Hold the ground, then drag: select several. Hold a unit: details. Attack, then the minimap: send an army." },
  groups: { speaker: 'varga', when: 'battle start, if tutorial step 13 was skipped',
    text: "Shift+1 saves a group. Press 1 to select it again, twice to jump to it.",
    touch: "Tap a group chip to save your selection." },
  army: { speaker: 'varga', when: 'touch device, battle start of the second campaign battle',
    text: "Army on the rail selects every soldier you have. Tap it twice to jump to them." },
  air: { speaker: 'penn', when: 'enemy flyer sighted',
    text: "Flyers! Riflemen, Hawks and Gun Turrets shoot air." },
  double: { speaker: 'varga', when: 'a unit selected while a structure is under attack',
    text: "Double-click a unit to select every unit of that type on screen.",
    touch: "Double-tap a unit to select every unit of that type on screen." },
};

// ---------------------------------------------------------------- tutorial text (7.4, 7.5)

// The text of the tutorial steps and failsafes, for tutorial.js / tutorial-ui.js. Index = step number of 7.4.
// `text` is Varga's instruction, `mouse` / `touch` the control line. Tests and highlights live in tutorial.js.
// Touch (docs/TOUCH.md 7.3): `textTouch` replaces `text` and `doneTouch` replaces `done` when the last input was a
// finger or a pen; `extraTouch` is an added panel line on touch; `now` holds the words of the micro-actions
// (touchNow() in tutorial.js picks one) shown in the collapsed touch panel.
export const TUTORIAL = {
  steps: [
    { title: 'Welcome', text: BRIEFINGS.kettle.lines[0][1], mouse: 'Continue', touch: 'Continue' },
    { title: 'Look around', text: 'Move the view away from the Command Yard.',
      mouse: 'Arrow keys, push the pointer against a screen edge, or drag with the middle button.', touch: 'Drag with one finger.' },
    { title: 'The minimap', text: 'The minimap shows the whole yard. Click it to jump there. Then jump back to the Command Yard.',
      textTouch: 'The minimap shows the whole yard. Tap it to jump there. Then jump back to the Command Yard.',
      mouse: 'Click the minimap.', touch: 'Tap the minimap.' },
    { title: 'Select', text: 'Select an Engineer.', mouse: 'Left-click it.', touch: 'Tap it.' },
    { title: 'Select several', text: 'Select all four Engineers.',
      mouse: 'Drag a box around them.', touch: 'Tap Select, then drag a box around them.',
      extraTouch: 'Or hold the ground until the ring fills, then drag.',
      now: { toggle: 'Tap Select on the rail', drag: 'Drag a box around them' } },
    { title: 'Mine ore', text: 'Ore pays for everything. Send the Engineers to an ore node. They carry it back to the Command Yard.',
      mouse: 'Right-click an ore node.', touch: 'Tap an ore node.' },
    { title: 'More Engineers', text: 'More Engineers, more ore. Select the Command Yard and train two.',
      mouse: 'Click the Yard, press E twice.', touch: 'Tap the Yard, tap the Engineer button twice.',
      done: 'With the Yard selected, right-click an ore node. New Engineers will go straight to work.',
      doneTouch: 'With the Yard selected, tap an ore node. New Engineers will go straight to work.',
      now: { select: 'Tap the Yard', train: 'Tap the Engineer button' } },
    { title: 'Supply', text: 'Every unit uses supply (top bar: used / limit). A Habitat adds 10. Build one.',
      mouse: 'Select an Engineer, press B, then S, and click the marked spot.',
      touch: 'Tap an Engineer, tap Build, tap Habitat, then tap ✓.',
      now: { select: 'Tap an Engineer', build: 'Tap Build', pick: 'Tap Habitat', place: 'Tap the marked spot', confirm: 'Tap ✓' } },
    { title: 'A flux pump', text: 'That steaming crack is a flux vent. A Flux Pump on a vent turns it into flux, which pays for advanced units and research. Build one on the glowing vent.',
      mouse: 'Engineer, B, F, click the vent.', touch: 'Engineer, Build, Flux Pump, then tap ✓. It snaps to the vent.',
      now: { select: 'Tap an Engineer', build: 'Tap Build', pick: 'Tap Flux Pump', place: 'Tap the vent', confirm: 'Tap ✓' } },
    { title: 'Barracks', text: 'Soldiers come from a Barracks. It needs a finished Habitat.',
      mouse: 'Engineer, B, then B, click the marked spot.', touch: 'Engineer, Build, Barracks, then tap ✓.',
      now: { select: 'Tap an Engineer', build: 'Tap Build', pick: 'Tap Barracks', place: 'Tap the marked spot', confirm: 'Tap ✓', help: 'Tap the Habitat' },
      wait: 'The Habitat is almost done.',
      stalled: 'Nobody is building your Habitat. Select an Engineer and right-click the Habitat to finish it.', stalledTouch: 'Nobody is building your Habitat. Tap an Engineer, then tap the Habitat to finish it.' },
    { title: 'Pump crew', text: 'A pump needs a crew. Send three Engineers into it.',
      mouse: 'Select three Engineers, right-click the pump.', touch: 'Select three, tap the pump.',
      now: { select: 'Box three Engineers', order: 'Tap the pump' } },
    { title: 'Riflemen', text: 'Train four Riflemen. They can shoot ground and air.',
      mouse: 'Select the Barracks, press R four times.', touch: 'Tap the Barracks, tap the Rifleman button four times.',
      done: 'Right-click the ground with the Barracks selected to set where new soldiers gather.',
      doneTouch: 'Tap the ground with the Barracks selected to set where new soldiers gather.',
      now: { select: 'Tap the Barracks', train: 'Tap the Rifleman button', worker: 'Tap an Engineer', help: 'Tap the Barracks' },
      stalled: 'Nobody is building your Barracks. Select an Engineer and right-click the Barracks to finish it.', stalledTouch: 'Nobody is building your Barracks. Tap an Engineer, then tap the Barracks to finish it.' },
    { title: 'Select a whole squad', text: 'Select every Rifleman at once.',
      mouse: 'Double-click a Rifleman.', touch: 'Double-tap a Rifleman.', extraTouch: 'Or hold the ground and drag a box.',
      wait: 'Waiting for two Riflemen.' },
    { title: 'Save the squad', text: 'Save them as group 1, so one key brings them back.',
      textTouch: 'Save them as group 1, so one tap brings them back.',
      mouse: 'Press Shift+1, click empty ground, then press 1.', touch: 'Tap group chip 1, tap Clear, then tap chip 1 again.',
      now: { save: 'Tap chip 1', clear: 'Tap Clear', recall: 'Tap chip 1 again' } },
    { title: 'Defend', say: ['penn', 'Movement at the bridge! Small swarm, heading for the yard.'],
      text: 'Right-click the ground to move your Riflemen between the bridge and the Command Yard. They fire at anything in range.',
      textTouch: 'Tap Army on the rail, then tap the ground to move every Rifleman between the bridge and the Command Yard. They fire at anything in range.',
      mouse: 'Right-click the ground.', touch: 'Tap Army on the rail, then tap the ground there.', now: { army: 'Tap Army on the rail', order: 'Tap the ground there' } },
    { title: 'Repair', text: 'Engineers repair. Select one, press R, then click the damaged building.',
      textTouch: 'Engineers repair. Select one, tap Repair, then tap the damaged building.',
      mouse: 'Engineer, R, click the building.', touch: 'Tap an Engineer, tap Repair, tap the building.',
      now: { select: 'Tap an Engineer', arm: 'Tap Repair', order: 'Tap the building' } },
    { title: 'Attack-move', text: 'Attack-move fights everything on the way. Send your army to the nest across the bridge.',
      mouse: 'Press 1, press A, click the nest on the map or the minimap.', touch: 'Tap chip 1, tap Attack, tap the nest on the minimap.',
      now: { recall: 'Tap chip 1', arm: 'Tap Attack', order: 'Tap the nest on the minimap', army: 'Tap Army on the rail', train: 'Train more Riflemen' },
      few: 'Train more Riflemen first: you have fewer than three.' },
    { title: 'Destroy the nest', text: 'Destroy every enemy structure. That is how every battle is won. Keep training Riflemen while you fight.',
      mouse: '', touch: '', say: ['penn', 'Almost clean!'] },
    { title: 'Debrief', text: '', mouse: 'Continue', touch: 'Continue' },
  ],
  alreadyDone: 'Already done. Good.',
  skippedAhead: 'You skipped ahead. Fine by me.',
  skipStep: 'Skip step',
  skipTutorial: 'Skip tutorial',
  skipConfirm: 'Skip the tutorial and go straight to the star map?',
  failsafe: {
    loan: ['varga', "Quartermaster's loan. Don't tell anyone."],
    workers: ['varga', "Two more Engineers off the shuttle. Look after these ones."],
    rebuild: ['varga', "Rebuild. Bring more friends this time."],
    drill: ['varga', "Let's call that a drill. Again."],
  },
};

// ---------------------------------------------------------------- glossary and UI labels (1.4, 8)

// One plain sentence each; also what a tapped header element says (8.2).
export const TERMS = {
  system: { term: 'System', text: 'A star system on the map. Each one is a battlefield.' },
  lane: { term: 'Lane', text: 'A link between two systems. You can only attack across one lane.' },
  supplied: { term: 'Supplied', text: 'Linked to its owner\'s capital through systems of the same owner.' },
  cutoff: { term: 'Cut off', text: 'Not linked to its capital: half strength, no support, no site bonus. It never surrenders.' },
  support: { term: 'Support', text: 'How many of your supplied systems touch the target (1 to 3). Each adds ore and a forward base.' },
  site: { term: 'Site', text: 'The bonus a system gives to every battle while you hold it in supply.' },
  strength: { term: 'Strength', text: 'A side\'s worth in ore: its bank, flux, and everything already built or standing.' },
  threat: { term: 'Threat', text: "Varga's estimate of the odds, from both strengths and the enemy's Command: one to four marks." },
  fort: { term: 'Fort level', text: 'What the enemy has already built: Outpost, Camp, Stronghold, Fortress, Citadel.' },
  command: { term: 'Command', text: 'How well the enemy commander plays: Scattered, Organised, Elite or Apex.' },
  doctrine: { term: 'Doctrine', text: 'The enemy\'s style in a system. It decides when its army first attacks.' },
  fed: { term: 'Fed', text: 'An enemy system gets extra defenders from each of its supplied neighbours.' },
  garrison: { term: 'Garrison', text: 'What guards one of your systems (0 to 3). A strike of that strength or less is held.' },
  strike: { term: 'Strike', text: 'An enemy attack on one of your systems, announced a turn ahead with its outcome.' },
  bloom: { term: 'The Bloom', text: 'Every fourth turn every Thornkin system grows stronger, until you take Rootfall.' },
  gathering: { term: 'The Gathering', text: 'After Rootfall, Deepbriar grows at the end of every turn, up to three times.' },
  reserves: { term: 'Reserves', text: 'Veteran companies (up to 2). Commit one to a battle, or post it as Garrison.' },
  favour: { term: 'Board favour', text: 'How pleased the Union Board is with you (0 to 3). It decides how many Reserves it sends.' },
  accord: { term: 'The Accord', text: 'The Lumen Accord: Neutral, at War with you, or bound to you by the Pact.' },
  turn: { term: 'Turn', text: 'One operation per turn. The enemy moves after every turn, whatever you do.' },
  wrenDeadline: { term: 'Wren Hold', text: 'Wren Hold falls after turn 6 unless you relieve it.' },
};

// ---------------------------------------------------------------- difficulty levels (4.18)
// The names and help of the three levels (campaign menu, new campaign card, star map, epilogue), and the labels of
// the Why? rows that buildBattle writes for them. {level} is the level's name.
export const LEVEL_TEXT = {
  title: 'Difficulty',
  pick: 'How hard should the enemy fight? You can change this between battles in the campaign menu.',
  easy: {
    name: 'Easy',
    help: 'For a first campaign. Enemy commanders think and build slower, start smaller, attack later and build at most two army structures. You start with 200 more ore and a Gun Turret, your main base trains workers on its own (always leaving supply for your army), and battles start at ¾ speed. No Gold medal.',
  },
  standard: {
    name: 'Standard',
    help: 'The campaign as it is meant to be played. Enemy commanders think and build at a person\'s pace, start a fifth weaker than on Hard, and none plays above Elite.',
  },
  hard: {
    name: 'Hard',
    help: 'Enemy commanders at full speed and full strength. A campaign finished entirely on Hard is marked on its medal.',
  },
  rows: {
    cut: '{level}: {pct}% less ore, flux and units',
    towers: ', {n} of {of} towers fewer',
    shift: '{level}: an {from} commander, playing as {to}',
    slow: '{level}: decides every {sec} s, builds {up}% of the time',
    prod: ', at most {n} army structures',
    gatherNote: ' ({level}: {what})',
    gather: 'counts as {n}',
    gatherNone: 'does not count',
    gatherOre: 'its ore, no Thrashers',
    pre: 'a Gun Turret',
    auto: '{level}: workers trained automatically up to {n}',
  },
  map: 'Difficulty: {level}',
  lowest: 'Lowest difficulty',
  hardMark: 'Hard',
};

export const UI = {
  campaign: 'Campaign',
  // The briefing kicker (campaign-flow.js briefingView): "Act II · Turn 5 · Assault on Rootfall".
  kicker: { act: 'Act', turn: 'Turn', assault: 'Assault on {sys}', relieve: 'Relief of {sys}', defend: 'Defence of {sys}' },
  continueTurn: 'Continue campaign: turn {turn}',
  menu: {
    continue: 'Continue', newCampaign: 'New campaign', newConfirm: 'Start a new campaign? The current one is lost.',
    replayTutorial: 'Replay tutorial', comms: 'Comms', commsAll: 'All', commsStory: 'Story only', commsOff: 'Off',
    reset: 'Reset progress', resetConfirm: 'Erase the campaign and start over?',
  },
  orders: 'Orders',
  menuShort: 'Change in Menu',
  standBy: 'Stand by',
  launch: 'LAUNCH', relieve: 'RELIEVE', relieveFavour: 'RELIEVE · Board favour −1', defend: 'DEFEND', fortify: 'FORTIFY (+2 Garrison)',
  postReserve: 'Post a Reserve', commitReserve: 'Commit a Reserve ({n} held)', callHost: 'Call the Accord host',
  acceptRelief: 'Accept relief', why: 'Why?', estimate: "Varga's estimate",
  notLegal: 'Not next to a supplied system of yours',
  warConfirm: 'This attack starts a war with the Lumen Accord. Board favour +1, and the Pact is gone for good.',
  begin: 'Begin', backToMap: 'Back to the map', intel: 'Intel',
  victory: 'Victory', defeat: 'Defeat', continue: 'Continue', stats: 'Battle statistics', recap: 'Comms recap', log: 'Log',
  withdraw: 'Withdraw', withdrawHelp: 'Concede this battle. The turn is spent.',
  saveExit: 'Save and exit', saveExitHelp: 'The battle resumes where you left it.',
  resume: 'Resume battle', restarted: 'This battle could not be resumed after an update. It starts again from its briefing.',
  wrenBadge: 'falls after turn 6',
  you: 'You', them: 'Them', youBring: 'You bring', theyHave: 'They have', ifYouLose: 'If you lose: ',
};

// ---------------------------------------------------------------- helpers (pure)

/**
 * The lines to play for a beat event ({ k: 'beat', id, ... } from rules.js) or a bare beat id. A skipped tutorial
 * (`kettle` with skipped: true) gets the Kettle Yard clues before the map line, since no debrief was played.
 */
export function beatLines(event) {
  const id = typeof event === 'string' ? event : event && event.id;
  const b = BEATS[id];
  if (!b) return [];
  return (event && event.skipped && b.skipped) ? b.skipped : b.lines;
}

/** Replace {placeholders}. sys / source / target print a system's name when given an id. */
export function fill(text, vars = {}) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => {
    if (!(k in vars)) return m;
    const v = vars[k];
    return (k === 'sys' || k === 'source' || k === 'target') ? nm(v) : String(v);
  });
}

/** Derived boolean flags of a context object (CTX at the top). */
export function flagsOf(ctx = {}) {
  const f = { ...ctx };
  f.thorn = ctx.faction === 'thorn';
  f.lumen = ctx.faction === 'lumen';
  f.reliefFavour = !!ctx.reliefAccepted && (ctx.favour | 0) >= 1;
  f.reliefNoFavour = !!ctx.reliefAccepted && (ctx.favour | 0) < 1;
  f.support1 = ctx.support === 1;
  f.support3 = ctx.support === 3;
  f.relayKnown = !!ctx.relayShut || !!ctx.relayRestored;
  f.relayDark = !!ctx.relayShut && !!ctx.rootfallHeld;
  f.relayFiring = !!ctx.relayRestored && !!ctx.rootfallHeld;
  return f;
}

/** Does a condition ('name' or '!name', or none) hold for the flags? */
export function holds(cond, flags) {
  if (!cond) return true;
  return cond[0] === '!' ? !flags[cond.slice(1)] : !!flags[cond];
}

function merge(lines, extra, flags) {
  const out = lines.map((l) => [...l]);
  // insert from the highest `at` down so earlier indices stay valid; appended ones keep their order
  const ins = (extra || []).filter((e) => holds(e.if, flags));
  const placed = ins.filter((e) => e.at != null).sort((a, b) => b.at - a.at);
  for (const e of placed) out.splice(e.at, 0, [...e.line]);
  for (const e of ins.filter((e) => e.at == null)) out.push([...e.line]);
  return out;
}

/**
 * The briefing of a battle: { title, lines, objectives }. key = system id or 'kettle'; ctx as CTX, plus for a
 * defence { defend: true, sys, S, gar, faction }. The situational line (at most one) comes last before the objectives.
 */
export function briefingFor(key, ctx = {}) {
  const f = flagsOf(ctx);
  if (ctx.defend) {
    const B = DEFENCE.briefing;
    const vars = { sys: ctx.sys || key, S: ctx.S };
    const lines = [f.lumen ? B.lumen : B.thorn, (ctx.gar | 0) > 0 ? B.gar1 : B.gar0].map(([s, t]) => [s, fill(t, vars)]);
    // a defence can carry relief and a Reserve (6.1); retake, cut, strike source and support are assault situations
    const sit = BRIEFING_SITUATION.find((s) => DEFENCE_SITUATIONS.has(s.if) && holds(s.if, f));
    if (sit) lines.push([...sit.line]);
    return { title: fill(B.title, vars), lines, objectives: [...B.objectives] };
  }
  let b = BRIEFINGS[key];
  if (!b) throw new Error(`no briefing for ${key}`);
  if (key === 'wren' && f.wrenFallen) b = b.fallen;
  const alt = (b.alt || []).find((a) => holds(a.if, f));
  const lines = merge(alt ? alt.lines : b.lines, b.extra, f);
  const sit = key === 'kettle' ? null : BRIEFING_SITUATION.find((s) => holds(s.if, f));
  if (sit) lines.push([...sit.line]);
  return { title: b.title, lines, objectives: [...b.objectives] };
}

/**
 * The authored debrief lines of a battle. key = system id or 'kettle'; for a defence pass ctx.defend and ctx.sys.
 * Falls back to the generic bank (6.1), variant picked by `pick` (e.g. the battle seed >>> 0).
 */
export function debriefFor(key, won, ctx = {}, pick = 0) {
  const f = flagsOf(ctx);
  if (ctx.defend) return DEFENCE.debrief[won ? 'win' : 'loss'].map(([s, t]) => [s, fill(t, { sys: ctx.sys || key })]);
  let d = DEBRIEFS[key];
  if (d && key === 'wren' && f.wrenFallen) d = d.fallen;
  let lines = d && (won && key === 'wren' && f.keepLost && !f.wrenFallen ? d.winNoKeep : d[won ? 'win' : 'loss']);
  if (!lines || !lines.length) {
    const bank = BANKS[won ? 'debrief.win' : 'debrief.loss'];
    return [[...bank[(pick >>> 0) % bank.length]]];
  }
  const alt = won && (d.winAlt || []).find((a) => holds(a.if, f));
  if (alt) return merge(alt.lines, alt.extra, f);
  return won ? merge(lines, d.extra, f) : lines.map((l) => [...l]);
}

/**
 * The radio script of a battle (scenario.client.script without the generated `first` line): the battle's own
 * entries plus the standard script, an own entry replacing the standard one with the same id (6.1). Entries whose
 * `if` fails are dropped, and the `if` field is removed. key = system id, 'kettle', or 'defend'.
 */
export function scriptFor(key, ctx = {}) {
  const f = flagsOf(ctx);
  const own = (key === 'defend' || ctx.defend ? DEFENCE.script : SCRIPTS[key] || []).filter((e) => holds(e.if, f));
  const std = key === 'kettle' ? [] : STANDARD_SCRIPT.filter((e) => holds(e.if, f));
  const ids = new Set(own.map((e) => e.id));
  const out = [...own, ...std.filter((e) => !ids.has(e.id))];
  return out.map(({ if: _drop, ...e }) => JSON.parse(JSON.stringify(e)));
}

/**
 * The epilogue panels in order (2.7): two for the ending, then Wren Hold, the Accord, and the extra panel if any.
 * ctx = { ending: 'well' | 'watch' | 'closing', wren: 'saved' | 'fallen' | 'besieged', stance, relay, rootfall,
 *         chime (you hold Chime Deep; at war without it, Chime Deep is not "dark"; omitted = held) }
 */
export function epiloguePanels({ ending, wren, stance, relay, rootfall, chime = true }) {
  const E = ENDINGS[ending];
  const out = E.panels.map((l) => [...l]);
  out.push([...(EPILOGUE.wren[wren] || EPILOGUE.wren.besieged)]);
  if (stance === 'pact') out.push([...(ending === 'closing' ? EPILOGUE.accord.pactClosing : EPILOGUE.accord.pact)]);
  else if (stance === 'war' && !chime) out.push([...EPILOGUE.accord.warChime]);
  else out.push([...(EPILOGUE.accord[stance] || EPILOGUE.accord.neutral)]);
  if (ending === 'well' && relay === 'restored') out.push([...EPILOGUE.extra.wellRestored]);
  else if (ending === 'well' && !rootfall) out.push([...EPILOGUE.extra.wellNoRootfall]);
  return out;
}
