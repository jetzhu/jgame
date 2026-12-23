# Rift Command campaign: "The Cinder Reach"

Design for the single-player story campaign, which is built from it (section 10). This document is the one source
for the campaign: where it disagrees with an earlier draft, this document wins. `REQUIREMENTS.md` and `DESIGN.md`
describe the game the campaign is built on.

This is the second revision. It was rewritten after three reviews (strategic decisions, feasibility, a first-time
player). Appendix A lists what changed, what was cut, and the review points that were not adopted, with reasons.

All names, characters, places and lines are original. Only general mechanics are borrowed from other strategy games
(section 4.17 lists them). Every stand-in figure was measured again with the shipped rules on 2026-12-14
(section 9.3), and two numbers changed with it: Marrow Gate's bank and the Gathering.

Contents: 1 Overview · 2 Story · 3 Star map · 4 Strategic rules · 5 Battle setup contract · 6 Battles ·
7 Tutorial · 8 Interface · 9 Balance plan · 10 Implementation plan · Appendix A Design decisions

---

## 1. Overview and design pillars

### 1.1 What the campaign is

- One player commands a **Forge Union** expedition against computer opponents: the **Thornkin** (main enemy) and
  the **Lumen Accord** (a third power that starts neutral).
- The campaign has two layers:
  - **Battles** are ordinary Rift Command games in the existing `LocalSession` (pause, speed), with the existing
    controls and the existing victory rule.
  - **The star map** is a turn-based layer of 14 star systems joined by 22 lanes. Each turn the player reads a
    short situation report, picks one operation (usually where to attack), and fights at most one battle.
- The choice on the star map sets the battle up: starting ore and flux for both sides, pre-built structures,
  starting units, upgrades, allies, and how the computer plays. Every number shown before the choice is a number in
  that battle's setup.
- A campaign is the tutorial plus 8 to 13 battles of about 8 to 25 minutes. A strategic turn takes about a minute
  to read.
- The story is told in the situation report, the briefing, radio lines during the battle, the debrief, three act
  cards and an epilogue. It starts with a tutorial battle that teaches the controls.
- Progress is saved in `localStorage`, including a battle in progress. The campaign cannot be lost: a defeat costs
  a turn, and the enemy uses that turn.

### 1.2 Pillars

1. **Where you attack from decides the battle.** The same target ranges from hopeless to easy depending on what
   you hold around it: each neighbour you hold adds ore and a forward base for you and removes defenders from the
   target. Measured: Rootfall went 0 wins of 8 from one supporting system and 16 of 16 from two (section 9).
2. **The card and the battle cannot disagree.** One list of modifiers produces both the target card and the
   battle setup.
3. **The enemy's strength is one number you can read.** Every enemy system shows its strength in ore: the ore in
   its bank plus the ore already spent on structures and units. The card puts it beside your own.
4. **The enemy shows its hand.** Its next strike on one of your systems is announced one turn ahead with its
   outcome. There are no dice on the star map.
5. **A clock you can stop.** The Bloom strengthens every Thornkin system every fourth turn until you take Rootfall.
   It ticks every turn whatever you do, so a wasted turn is never free. After Rootfall a shorter clock, the
   Gathering, keeps the last act a race.
6. **The story lives in the rules.** The Bloom is the Board's secret project. Board favour is the price of
   disobeying it. The Pact is a decision to trust a stranger. Playing the map tells the story.
7. **Losing costs tempo, never the campaign.** Anchor cannot be attacked, and help arrives after two defeats.
8. **A small footprint in the simulation.** A battle is plain data in the game setup. The simulation stays
   integer-only and deterministic, and online play never sees a scenario.
9. **Few rules, each with weight.** The strategic layer is ten rules (4.1). A rule that could not be made to
   matter was cut (Appendix A).

### 1.3 How the request is met

| Asked for | Where |
|---|---|
| A story told during play | Sections 2, 6 and 8.4 to 8.6 |
| A tutorial stage first | Section 7 |
| Choose where to attack or move on a star map | Sections 3 and 4.2 |
| Pros and cons shown before the choice | The target card, sections 4.14 and 8.2 |
| A well-connected target starts you with more ore | Support, section 4.4 |
| See how much ore (the game's gold) the enemy starts with, to judge difficulty | Enemy strength in ore on the map and the card, and the threat marks built from it, sections 4.5 and 4.8 |
| Enemy-held areas already have structures | Fort levels, section 4.6 |
| The choice decides whether the next battle can be won | Section 6 variant tables and section 9 |
| Choices that go beyond the request | Strikes and garrisons (4.9), the Bloom and the Gathering (4.10), Board favour (4.12), the Accord (4.13), three roads and three second doors (3.4) |

### 1.4 Terms

| Term | Meaning |
|---|---|
| System | A node of the star map. One battlefield each |
| Lane | A link between two systems. Operations only cross one lane |
| Supplied / cut off | Linked (or not) to its owner's capital through systems of the same owner |
| Support (1 to 3) | How many supplied systems of yours touch the battle's system. It sets your starting ore and forward base |
| Site | The bonus a system gives to every battle while you hold it in supply |
| Kit | Everything a side starts a battle with |
| Bank | The ore an enemy system starts a battle with |
| Strength | A kit's worth in ore: bank, flux, and the cost of its pre-built structures and starting units |
| Threat (1 to 4 marks) | Favourable, Even, Hard, Desperate. Computed from both strengths and the enemy's Command |
| Fort level | The enemy's pre-built base in a system: Outpost, Camp, Stronghold, Fortress, Citadel |
| Command | How well the enemy commander plays: Scattered, Organised, Elite, Apex (computer levels with overrides) |
| Doctrine | The enemy's style in a system: Garrison, Fortress, Rush, Enclave |
| Fed | An enemy system gets extra defenders from each supplied neighbour of its own power |
| Garrison (0 to 3) | What you leave to guard a system of yours. Compared with a strike's strength |
| Strike (strength 1 to 3) | An announced enemy attack on one of your systems |
| The Bloom | The campaign clock. Levels 0 to 3 |
| The Gathering | The clock of the last act: Deepbriar grows for up to three turns after you take Rootfall |
| Reserve | A veteran company held back (0 to 2). Spent on one battle or as Garrison |
| Board favour (0 to 3) | How pleased the Union Board is with you. It decides how many Reserves the Board sends |
| Fought defeat | A lost battle that ran at least 6:00 or ended with your last structure destroyed. An early Withdraw is a defeat but not a fought one |
| Stand-in | A Normal Forge computer player in the commander's seat, used to measure battles headless |

### 1.5 Scope

The first release is deliberately smaller than the earlier draft. Each item under "Should" can be dropped without
touching the rest. Nothing under "Later" may be built early.

- **Must (first release):**
  - The simulation changes of section 5 and all seven new maps.
  - The tutorial.
  - The star map with the ten rules of 4.1: supply and cut-off, support and forward base, sites, enemy strength,
    fort levels, Command and doctrine, threat marks from the formula, one operation per turn, strikes with
    Garrison, Fortify and Defend, the Bloom and the Gathering, Reserves and Board favour, Wren Hold and the
    militia, the Accord (Neutral, Pact with the host and the corridor, War without Accord strikes), relief after
    two fought defeats.
  - Save and continue, including resuming a battle in progress from its command log.
  - Briefing, radio lines, debrief, the three act cards, the choice at Relay Six, the three endings and the
    epilogue.
- **Should (same release if time allows, in this order):** authored radio lines for every battle beyond the
  standard script; the Accord strike; the Assist setting (since replaced by difficulty levels, 4.18); the comms
  recap in the debrief;
  animated portraits; measured threat overrides from `campaignsim odds` (4.8).
- **Later (not in the first release):** an enemy that digs in between turns (Appendix A gives the corrected rule),
  lasting damage from a failed assault, par times, a hold-the-line
  objective for defences, scheduled waves, breaking a Pact, campaigns for the other two factions, translated text.

---

## 2. Story

### 2.1 Premise

The opening card is two sentences, under the title "Act I: Silence at Kettle Yard". It is the only text before the
first click.

> Kettle Yard, the last Union pump yard in the Cinder Reach, stopped answering nine days ago. You command the 3rd
> Drill Corps: find out why, and take the Reach back.

The background below is **not** shown up front. The player learns it in play: flux and the swarm's hunger in the
`drinking` beat, the Rift and Deepbriar in the `contact` beat, the rest at Rootfall (2.5).

- Thirty years ago a Forge Union deep drill at Deepbriar broke through into something that was not rock. Out of
  that wound, the **Rift**, came **flux**: the energy that now runs every Union engine.
- Pump worlds grew along the lanes of the Cinder Reach. Then the vents began to wander, swarms came up out of the
  ground, and crystal strangers settled the southern stars.
- The player is the newly promoted Commander of the 3rd Drill Corps, sent on the command ship *Long Haul* to retake
  the Reach as far as the Rift's mouth, **the Throat**, at Deepbriar.

### 2.2 Why the player plays Forge Union

- Its build style (the Engineer stays to build) is the most conventional and the easiest to teach, and repair gives
  a new player a second chance.
- Its tech tree is short and readable: Habitat, Barracks, then Armory or Foundry, then Airstrip.
- The other two factions can then each be an opponent with its own feel: the Thornkin as a swarm that rushes, the
  Accord as a shielded enclave that arrives late.

### 2.3 The secret

- **Project Wellspring.** The Union Board, the Forge Union's governing council, fires flux charges into the
  Throat to widen the Rift and raise flux output. The charges are guided by an unlisted relay, **Relay Six**, at Rootfall.
- **The far side** of the Rift is the Thornkin's home. Each charge burns it. The swarms in the Reach are not an
  invasion: they are fleeing upward through the vents, and they gather at flux vents because flux is what they
  drink.
- **Kettle Yard** was not overrun. A Wellspring charge set off a flux surge under it. The swarm arrived afterwards,
  running from the same fire.
- **The Lumen Accord** call themselves the Lattice: flux that cooled and slowly crystallised into minds over a
  thousand years. To them the Rift is a wound, and they know how to close it.

The star map clock is this secret in play: **each Bloom level is one more Wellspring charge.** Until the player
learns that, the Bloom reads as "the swarm is multiplying".

### 2.4 Cast

The Commander never speaks. The player's choices are the Commander's voice. The name comes from the existing
`rift.name` setting (default "Commander").

| Id | Speaker | Faction | Role | Voice | Portrait (section 8.7) |
|---|---|---|---|---|---|
| `varga` | Chief Engineer Ilse Varga | Forge Union | Advisor for economy and tactics. The tutorial voice. Reads the map for you | Dry, practical, talks in numbers, quiet humour. Short sentences. Says "Commander", never a name | Steel grey, wrench glyph |
| `penn` | Lt. Dario Penn | Forge Union | Scout pilot. Recon on targets, first sightings | Eager, vivid, talks fast, a little too honest. "Eyes on!" | Sky blue, wing glyph |
| `hale` | Director Hale Corvane | Forge Union (the Union Board) | Relays orders from the *Long Haul*. The antagonist: he runs Wellspring | Polished office language: "assets", "regrettable", "deliverables". Never raises his voice | White and gold, diamond glyph |
| `strand` | Colonel Marek Strand | Forge Union (Wren Hold garrison) | Commands a colony the Board wrote off. Your ally if you relieve him | Professional soldier. Terse, courteous, tired | Oxide red, chevron glyph |
| `marrow` | Old Marrow | Thornkin | A vast, ancient root-creature under Deepbriar that the swarms answer to | Fragments. Always "we". Lower case, sensory words, no punctuation except full stops. Frightened and hungry, not evil. Shown in italics | Amber, maw glyph, wobbling frame |
| `ilun` | Speaker Ilun of the Ninth Facet | Lumen Accord | The Accord's voice, seated at Chime Deep. Rival or ally | Formal and slow. Light and glass images. Calls humans "the Loud" and "the short-lived" | Teal, facet glyph, shimmer |

### 2.5 Three acts

Acts follow the player's depth on the star map, not a fixed list of battles, so every route tells the story in
order. Rings: **west** = Tallow Drift, Cinder Step, Pale Ford. **Middle** = Wren Hold, Sunder Rock, Brink, The
Narrows, Glass Verge. **Approaches** = Rootfall, Marrow Gate, Lantern Shoal (the three systems that touch
Deepbriar), plus Chime Deep.

| Act | Starts when | What the player believes | What changes |
|---|---|---|---|
| **1. Silence at Kettle Yard** | New campaign (the tutorial) | The swarm overran the Reach. Retake it | The swarm does not behave like an army: it sits on the vents. Wren Hold is still alive. A crystal voice warns you off |
| **2. The Widening** | You first hold a middle system | The swarm is breeding faster (the Bloom). Race it to Rootfall | Ilun says the Union is causing it. Hale calls that propaganda. The player may sign the Pact on trust, or attack the Accord for its technology |
| **3. The Throat** | You first hold an approach | Either "Ilun was right" (if you took Rootfall) or still "secure the Throat" | Old Marrow speaks plainly. The swarm gathers at Deepbriar. The finale. The decision at the Throat |

Story beats and their triggers. Each sets a flag in the save (section 4.16) and is shown once.

| Beat | Shown in | Trigger | Content |
|---|---|---|---|
| `premise` | Card | New campaign | The opening card (2.1) |
| `kettle` | Debrief | Tutorial won or skipped | Varga: the swarm at Kettle Yard was hiding in the pump galleries |
| `drinking` | Debrief | The first system you gain | Penn: "They're not hunting us. They're *drinking*." Varga on flux. First Old Marrow fragment in the static |
| `wren_call` | Report | Turn 2 or later | Strand's distress call, Hale's order to ignore it, the deadline (end of turn 6). Board favour is introduced |
| `strike1` | Report | The first report with a pending strike | Varga explains Garrison. Marrow: "*warm-place. take the warm-place back.*" |
| `contact` | Report | Turn 4 or later, while the stance is Neutral | Ilun's warning and the memory shard: Union canisters falling into the Throat at Deepbriar. Hale: "Fabricated." |
| `bloom1` | Report | The Bloom first rises | Penn: every nest in the Reach just got louder. The Bloom track is introduced |
| `offer` | Report | A turn after `contact`, while the stance is Neutral and Act III has not begun | Ilun names the price. The Pact offer opens (section 4.13) |
| `act2` | Debrief | You first hold a middle system | Act card. Hale sets the goal: the Throat. The Board's dispatch (4.12) |
| `wren_saved` / `wren_fallen` | Debrief / report | Relief won / deadline passed | Strand joins, or his last transmission |
| `pact` / `war` | At the action | Pact signed / first assault on an Accord system | Ilun and Hale react |
| `relay` | Debrief | You capture Rootfall | Varga opens Relay Six: the Wellspring logs. **The choice:** shut the relay or restore it as ordered (2.6) |
| `act3` | Debrief | You first hold an approach. After `relay` when both are due | Act card. Old Marrow speaks clearly for the first time. The Board's dispatch. The Pact offer closes |
| `throat` | Debrief | Deepbriar captured | The decision (2.6) and the epilogue (2.7) |

**One beat per report.** A situation report plays at most one beat. Report beats that are due wait in this order:
`wren_call`, `strike1`, `contact`, `bloom1`, `offer`, `wren_fallen`. On the standard timeline that gives one new
thing per turn: turn 2 Wren Hold and the Board, turn 3 the first strike, turn 4 Ilun, turn 5 the Bloom, turn 6 the
Pact offer. Section 4.2 has the teaching order and the test that guards it.

If the player never takes Rootfall, the truth still arrives: at the Throat, in the finale debrief, Varga finds the
charge casings. Without the logs it is suspicion, not proof, and one ending stays closed.

### 2.6 Choices that carry weight

The Commander never speaks, so the story is told by what the player does on the map. Three choices go against
Director Hale's orders or follow them. Each has a price in the rules, paid in **Board favour** (4.12): the Board
sends Reserve companies to a commander it is pleased with, and stops when it is not.

| Choice | When | Obey the Board | Defy the Board |
|---|---|---|---|
| **Wren Hold** | Turns 2 to 6 | Leave it. Favour is kept. Wren Hold falls and becomes one more Thornkin camp | Relieve it: favour −1. Gain a system, the militia as an ally at Brink and Sunder Rock, and Strand in the epilogue |
| **The Accord** | From the `offer` beat until Act III | Attack it (War): favour +1, its technology and Walkers, a southern door. Or stay Neutral: nothing gained, nothing paid | Sign the Pact: favour −1 and Tallow Drift ceded. Gain the Accord host for one battle, the corridor through Accord space, and the third ending |
| **Relay Six** | Debrief of Rootfall | Restore it as ordered: favour +1 and a Reserve company at once. The Bloom keeps running at half rate | Shut it: favour −1. The Bloom stops. You keep the proof, which opens the second ending |

Favour starts at 2 of 3. A commander who defies the Board every time fights the last battles with no new Reserves
and with allies instead. A commander who obeys every time has Reserves to spare, a harder swarm, and only one
ending. Neither is the "right" line: sections 4.12 and 4.17 give the numbers.

**The decision at the Throat.** After the finale is won the debrief offers up to three choices. Two of them have to
be earned on the star map.

| Choice | Offered when | Ending |
|---|---|---|
| **Hand the Throat to the Board** | Always | **The Well.** Wellspring resumes at full scale. Endless flux, a burned world beyond |
| **Hold the Throat and keep Wellspring shut** | You shut Relay Six (flag `relay: 'shut'`: you hold the proof and already acted on it) | **The Watch.** The Rift stays open at its natural width. No more charges, less flux, an uneasy peace |
| **Let the Accord seal the Rift** | The Accord stance is Pact | **The Closing.** The wound closes. Peace, and flux runs out within a generation |

A player at war with the Accord who restored the relay, or never reached it, has only The Well. Both earned
endings must be paid for before the finale: the Pact offer closes when Act III begins, and the relay choice is made
once, in the Rootfall debrief.

Each choice button shows one line of consequences:

- Hand over: "Hale gets his deliverable. Whatever is on the far side keeps burning."
- Hold: "You defy the Board with the logs in your hand. The Rift stays open, and quiet."
- Seal: "The Accord closes the wound. The Reach loses its flux within a generation."

### 2.7 Epilogue

Four panels with portraits, at most 40 words each, then a closing card and the record (turns, battles, defeats,
medal). Panels 1 and 2 depend on the ending. Panels 3 and 4 depend on flags.

| Panel | The Well | The Watch | The Closing |
|---|---|---|---|
| 1 | Varga: "Flux output up four hundred percent. The Board sent a plaque. It's very shiny." | Varga: "Relay Six stays dark. Hale can file all the complaints he likes. I welded the hatch." | Ilun: "The wound closes. You gave up a well that was never yours. That is rare among the Loud." |
| 2 | Marrow (faint): "*cold now. quiet now. we are. fewer.*" | Marrow: "*the burning stops. the door stays. we watch you. you watch us.*" | Marrow: "*home. going home. the burning stops. we remember you. warm ones.*" |
| Closing card | *The Union held the Rift. It never asked what that cost the far side.* | *The Rift stayed open, and quiet. Nobody knows for how long.* | *The Reach went dark one vent at a time. The far side began to heal.* |

| Panel | Flag | Line |
|---|---|---|
| 3 | `wren: 'saved'` | Strand: "Wren Hold is planting again. You came when the Board didn't. We know which was which." |
| 3 | `wren: 'fallen'` | Varga: "We never found Strand. Only his beacon, still asking for help." |
| 3 | Wren Hold never relieved and never fell (campaign won by turn 6) | Strand: "Somebody finally broke the siege from the far end. I'll take it." |
| 4 | Pact, The Closing | Varga: "A generation of flux left. So we learn to build without it. Engineers are good at that." |
| 4 | Pact, another ending | Ilun: "You stood beside us, and then you closed your hand. We will remember both." |
| 4 | War | Penn: "Chime Deep is dark now. It used to sing, on the long-range. I never told anyone I listened." |
| 4 | Neutral | Ilun: "You kept your distance, short-lived. So shall we." |
| 4 (extra, The Well with `relay: 'restored'`) | | Varga: "I switched it back on myself. I keep telling myself that was an order." |
| 4 (extra, The Well, Rootfall never taken) | | Penn: "Found Union charge casings in the Throat. Old ones, new ones. Nobody will tell me why." |

Hale closes The Well with "Exemplary. The Board rewards results." and the other two with "This will be
reviewed, Commander. At length."

**Medal** (shown with the record): Gold for 9 turns or fewer with no defeat, no relief accepted and no battle on
Easy. Silver for 12 turns or fewer with at most two defeats. Bronze otherwise. Board favour at the end is printed
beside it, and the record names the lowest difficulty a battle was fought on (4.18). A campaign fought entirely on
Hard carries a separate Hard mark beside its medal.

---

## 3. Star map

### 3.1 Chart

```
                  Wren Hold ────────────── Sunder Rock
                 ╱      ╲                         ╲
       Cinder Step ───── Brink ─────────────── Rootfall ────────╮
      ╱     │                                     │             │
Anchor ── Pale Ford ──── The Narrows ───────── Marrow Gate ── Deepbriar
      ╲     │               │                     │             │
       Tallow Drift ──── Glass Verge ───────── Chime Deep ── Lantern Shoal
```

- **North arm:** Cinder Step, Brink, Rootfall, with an outer arc (Wren Hold, Sunder Rock) around Brink.
- **Centre:** Pale Ford, The Narrows, Marrow Gate. The most fortified road.
- **South arm:** Tallow Drift, then the three Accord systems.
- Deepbriar is 4 lanes from Anchor by the north or the centre, and 5 by the south.

### 3.2 Systems: place, links, owner, battlefield

Positions are for the star-map screen, in a 0 to 100 box (x to the right, y down). The order of this table is the
**table order** used to break ties in the rules.

| Id | Name | x, y | Linked to | Starts as | Enemy faction | Battle map (look) |
|---|---|---|---|---|---|---|
| `anchor` | Anchor | 6, 52 | cinder, pale, tallow | yours after the tutorial | Thornkin (tutorial only) | `kettle` Kettle Yard, new, 64×64 (industrial) |
| `tallow` | Tallow Drift | 20, 76 | anchor, pale, glass | Thornkin | Thornkin | `drift`, new, 64×64 (savanna) |
| `cinder` | Cinder Step | 20, 32 | anchor, pale, wren, brink | Thornkin | Thornkin | `duel` Ember Basin, 64×64 (volcanic) |
| `pale` | Pale Ford | 22, 54 | anchor, cinder, tallow, narrows | Thornkin | Thornkin | `ford`, new, 64×64 (industrial) |
| `wren` | Wren Hold | 34, 12 | cinder, brink, sunder | independent, besieged | Thornkin besiegers | `yard`, new, 96×96, 4 starts (industrial) |
| `sunder` | Sunder Rock | 60, 12 | wren, rootfall | Thornkin | Thornkin | `rim`, new, 96×96, 4 starts (volcanic) |
| `brink` | Brink | 40, 34 | cinder, wren, rootfall | Thornkin | Thornkin | `yard` |
| `narrows` | The Narrows | 44, 56 | pale, glass, gate | Thornkin | Thornkin | `crossing` Ashen Crossing, 96×96 (industrial) |
| `glass` | Glass Verge | 42, 80 | tallow, narrows, chime | Accord | Lumen Accord | `verge`, new, 96×96 (savanna) |
| `shoal` | Lantern Shoal | 90, 78 | chime, deepbriar | Accord | Lumen Accord | `ford` |
| `rootfall` | Rootfall | 70, 32 | sunder, brink, gate, deepbriar | Thornkin | Thornkin | `verge` |
| `gate` | Marrow Gate | 70, 56 | narrows, chime, rootfall, deepbriar | Thornkin | Thornkin | `rim` |
| `chime` | Chime Deep | 68, 80 | glass, gate, shoal | Accord capital | Lumen Accord | `winds` Four Winds, 128×128, 4 starts (savanna) |
| `deepbriar` | Deepbriar | 92, 50 | shoal, rootfall, gate | Thornkin capital | Thornkin | `throat`, new, 128×128, 4 starts (volcanic) |

**Lanes (22):** anchor–cinder, anchor–pale, anchor–tallow, cinder–pale, pale–tallow, cinder–wren, cinder–brink,
wren–brink, wren–sunder, sunder–rootfall, brink–rootfall, pale–narrows, narrows–gate, tallow–glass, glass–narrows,
glass–chime, chime–gate, chime–shoal, shoal–deepbriar, rootfall–gate, rootfall–deepbriar, gate–deepbriar.

Checked with a script: with these positions no two lanes cross, no system lies within 12 units of a lane it is not
on, and the two closest systems are 16 units apart.

### 3.3 Systems: site, strength, story

"Bank" is the ore the system's commander starts a battle with (4.5). "Strength at start" is the system's full
worth in ore on turn 1, as section 4.5 computes it and as the map shows it: bank, flux, pre-built structures and
standing units, including what its neighbours feed it. Fort levels are in 4.6, Command and doctrine in 4.7.

| System | Site: what it gives while you hold it in supply | Bank | Strength at start | Fort | Command | Doctrine | Story |
|---|---|---|---|---|---|---|---|
| Anchor | **Capital.** The source of your supply. It cannot be attacked | | | | | | Kettle Yard, where it began. The tutorial |
| Tallow Drift | **Flux fields:** a Flux Pump already built and 200 starting flux. Also the price of the Pact | 100 | 300 | Outpost | Scattered | Garrison | The Accord's doorstep. Lights watch from the southern lane |
| Cinder Step | **Ore world:** +300 starting ore and 2 more Engineers | 150 | 400 | Outpost | Scattered | Garrison | The old smelter. Penn picks up Wren Hold's carrier wave |
| Pale Ford | **Junction:** it counts as two supporting systems in battles next to it | 250 | 1,000 | Camp | Organised | Garrison | Where three lanes meet. Holding it cuts Tallow Drift off |
| Wren Hold | **Holdout:** the Wren militia fights beside you at Sunder Rock and Brink | 300 | 750 | Siege camp | Scattered | Siege | Strand's colony, written off by Hale. Falls at the end of turn 6 unless relieved |
| Sunder Rock | **Arsenal:** an Armory already built | 250 | 850 | Camp | Scattered | Garrison | The long way round to Rootfall. A Corps arsenal under the ash |
| Brink | **Muster yard:** 4 Riflemen at the start of every battle | 400 | 1,600 | Stronghold | Organised | Garrison | The Corps' old muster yard. Rifle sections sealed in its bunkers |
| The Narrows | **Depot:** one Reserve company, once, when you first take it | 550 | 2,650 | Fortress | Organised | Fortress | A brood that has had years to dig in, on top of a Corps depot |
| Glass Verge | **Archive:** Weapons I already researched (kept once taken) | 400 | 900 | Outpost | Organised | Enclave | The Accord's crystal field. Attacking it starts the war |
| Lantern Shoal | **Foundry:** 2 Walkers at the start of every battle. A door into Deepbriar | 400 | 1,400 | Camp | Organised | Enclave | A Union foundry the Accord has grown through |
| Rootfall | **Relay Six.** The Bloom runs while you do not hold it (4.10) | 550 | 2,050 | Stronghold | Elite | Rush | Where the swarm surfaces. Relay Six and the Wellspring logs |
| Marrow Gate | **The Gate.** While the Thornkin hold it, its brood also stands at Deepbriar (4.10) | 900 | 3,150 | Fortress | Organised | Fortress | The pass down to the Throat |
| Chime Deep | **Core:** Armor I already researched (kept once taken). Its fall cuts off the other Accord systems | 550 | 2,400 | Stronghold | Elite | Enclave | The Ninth Facet, Ilun's seat |
| Deepbriar | Capturing it wins the campaign | 800 | 4,050 | Citadel | Apex | Garrison | The Throat, and Old Marrow under it |

- Strengths are rounded to the nearest 50 on the map and in this table. The card's **Why?** rows are exact.
- Scattered commanders have small banks on purpose: they hardly spend ore, so a large bank there would be a number
  that means nothing (4.5).
- Sites were sized to be comparable, about 300 to 500 ore of strength each: the ore world is 300 ore and 100 in
  workers, the flux fields 275, the Muster yard 200 plus two minutes of Barracks time, the Arsenal 175 plus the
  research it starts early, the Foundry 450. The Junction and the Holdout are worth more and cost more to get.
- Compared with the first revision: Pale Ford has an Organised commander, Brink is a Stronghold, banks replaced
  "base ore plus fed ore", and four sites changed. Section 9.3 gives the measurements behind this.
- Changed by the measurement of 2026-12-14 (9.3): Marrow Gate's bank is 900 instead of 700 (strength 3,150 instead
  of 2,900), so that the fortress is Hard without a Reserve from either side.

### 3.4 Geography that matters

Checked with a graph script against the lanes above.

**Three roads, one keystone, three second doors**

- **North:** Cinder Step, Brink, Rootfall, with the arc through Wren Hold and Sunder Rock that brings the militia
  and a second side on Rootfall.
- **Centre:** Pale Ford, The Narrows, Marrow Gate. Two fortresses in a row.
- **South:** Tallow Drift, then Accord space, by treaty or by force.
- **Rootfall is the keystone.** Every measured finale without it was lost, with any kit (0 wins of 8 from Marrow
  Gate alone at Bloom 2, 2 of 8 with a Reserve, 1 of 8 with the Accord host). It stops or slows the Bloom, it is
  one door into Deepbriar, and it is where the story turns. The roads differ in how you reach it and from how many
  sides.
- **One door is not enough.** Deepbriar from Rootfall alone was 0 wins of 8 and 1 of 8 with a Reserve, because the
  Gate brood stands there too. The second door is the real choice of the last act, and each one was won by the
  stand-in (9.3):
  - **Marrow Gate**, by assault: a fortress battle that wants a Reserve or a second side (from Rootfall alone
    3 wins of 16, with a Reserve 8 of 8, from Rootfall and The Narrows 14 of 16). It removes the brood for good.
  - **The Pact:** the corridor through Lantern Shoal counts as a supporting system, and the host holds the Gate
    brood off while it fights beside you. No fortress battle, at the Pact's price.
  - **Lantern Shoal**, by conquest: three extra battles through Accord space, paid back with both upgrades and
    Walkers.

**Cut points**

- Against the enemy: holding Pale Ford cuts off Tallow Drift. Holding Rootfall cuts off whichever of Brink and
  Sunder Rock you bypassed. Holding Rootfall and Marrow Gate cuts off The Narrows and every Thornkin system west of
  it. Holding Chime Deep cuts off Glass Verge and Lantern Shoal: Lantern Shoal can only be reached through Chime
  Deep, so by the time you attack it, it is always cut off. Rootfall, Marrow Gate and Deepbriar touch each other
  and can never be cut off.
- Against you: on a northern advance, losing Cinder Step strands Brink and Rootfall. On a centre advance, losing
  Pale Ford strands The Narrows and Marrow Gate. The enemy's strike rule (4.9) looks for exactly these.

**What the map shows.** The whole map is visible from turn 1 so that routes can be planned.

| Distance from your supplied systems | Shown |
|---|---|
| Next to one (a legal target) | Owner, site, fort level, Command, exact strength, and the threat marks under the disc |
| Two lanes away | Owner, site, fort level, Command, strength as a range 500 wide ("2,500–3,000") |
| Farther | Owner, site and fort level |
| Always | The strike arrow with its outcome, cut-off badges, the clocks in the header once they have been introduced (8.2) |

### 3.5 Battlefields

Ten map ids serve the 14 systems: the three existing maps and seven new descriptions. A map description gains a
`theme` field naming one of the three existing looks (`duel` volcanic, `crossing` industrial, `winds` savanna). The
existing maps get `theme` equal to their own id. `getMap()` copies it to `map.theme`, `MAP_INFO[id].theme` exposes
it, the renderer uses `THEMES[game.map.theme]` in place of `THEMES[game.map.id]`, and the map thumbnail in
`main.js` picks its colours by theme.

All seven were built in a scratch copy of the simulation and pass every check of `test/maps.test.js` (exact
symmetry, resources on ground, all bases reachable, hub room, start placement). The new maps also appear in
skirmish and online play, which costs nothing and adds variety there.

```js
// add to DEFS in src/sim/maps.js (and theme: 'duel' | 'crossing' | 'winds' to the three existing entries)
kettle: {
  name: 'Kettle Yard', w: 64, h: 64, sym: 2, players: 2, theme: 'crossing',
  blurb: 'A small two-player yard split by a coolant canal with one wide bridge. One expansion each.',
  feats: [
    { s: [1, 19, 11, 19, 1.6, ROCK] }, { s: [19, 1, 19, 11, 1.6, ROCK] },
    { s: [2, 62, 27, 37, 2.5, WATER] },
    { c: [24, 24, 2.2, ROCK] }, { c: [40, 14, 2.5, ROCK] }, { c: [30, 50, 2, ROCK] },
  ],
  bases: [{ cx: 10, cy: 10, dir: 7, main: true }, { cx: 10, cy: 32, dir: 6 }],
},
drift: {
  name: 'Tallow Drift', w: 64, h: 64, sym: 2, players: 2, theme: 'winds',
  blurb: 'A small, open two-player map. Mains face each other across a plain with two ponds; the expansions sit on the flanks.',
  feats: [
    { c: [30, 16, 4, WATER] }, { c: [24, 37, 2.5, ROCK] }, { c: [6, 44, 3, ROCK] },
  ],
  bases: [{ cx: 10, cy: 22, dir: 6, main: true }, { cx: 20, cy: 52, dir: 4 }],
},
ford: {
  name: 'Pale Ford', w: 64, h: 64, sym: 2, players: 2, theme: 'crossing',
  blurb: 'A small two-player map. A river runs between the bases and can be crossed at two fords, one near each expansion.',
  feats: [
    { s: [1, 19, 11, 19, 1.6, ROCK] }, { s: [19, 1, 19, 11, 1.6, ROCK] },
    { s: [24, 40, 40, 24, 2.2, WATER] }, { s: [2, 62, 11, 53, 2.2, WATER] },
    { c: [27, 21, 2.2, ROCK] }, { c: [44, 8, 2.5, ROCK] },
  ],
  bases: [{ cx: 10, cy: 10, dir: 7, main: true }, { cx: 10, cy: 32, dir: 6 }],
},
rim: {
  name: 'Crater Rim', w: 96, h: 96, sym: 4, players: 4, theme: 'duel',
  blurb: 'Four starts around a lava crater. Ground armies must go around it; an expansion lies on the way to each neighbour.',
  feats: [
    { s: [1, 21, 15, 21, 1.6, ROCK] }, { s: [21, 1, 21, 15, 1.6, ROCK] },
    { c: [48, 48, 11, WATER] },
    { c: [31, 31, 3, ROCK] }, { c: [48, 24, 2.5, ROCK] }, { c: [36, 8, 2.2, ROCK] },
  ],
  bases: [{ cx: 12, cy: 12, dir: 7, main: true }, { cx: 12, cy: 37, dir: 6 }],
},
yard: {
  name: 'Muster Yard', w: 96, h: 96, sym: 4, players: 4, theme: 'crossing',
  blurb: 'Four starts in the corners of a works yard. Canals close the edges, so every road leads through the central plaza.',
  feats: [
    { s: [1, 21, 15, 21, 1.6, ROCK] }, { s: [21, 1, 21, 15, 1.6, ROCK] },
    { s: [48, 1, 48, 24, 2, WATER] },
    { c: [35, 35, 3.5, ROCK] }, { c: [48, 48, 3, ROCK] }, { c: [48, 34, 2, ROCK] },
  ],
  bases: [{ cx: 12, cy: 12, dir: 7, main: true }, { cx: 12, cy: 37, dir: 6 }],
},
verge: {
  name: 'Glass Verge', w: 96, h: 96, sym: 2, players: 2, theme: 'winds',
  blurb: 'Two players. Open grassland around three shallow lakes, with wide flanks that are hard to wall. Mains, naturals and a forward third base.',
  feats: [
    { s: [1, 23, 15, 23, 1.6, ROCK] }, { s: [23, 1, 23, 15, 1.6, ROCK] },
    { c: [48, 48, 6, WATER] }, { c: [28, 64, 5, WATER] },
    { c: [34, 34, 2.5, ROCK] }, { c: [56, 28, 2.5, ROCK] }, { c: [44, 70, 2.2, ROCK] }, { c: [70, 10, 2.5, ROCK] },
  ],
  bases: [{ cx: 11, cy: 11, dir: 7, main: true }, { cx: 11, cy: 38, dir: 6 }, { cx: 40, cy: 12, dir: 0 }],
},
throat: {
  name: 'The Throat', w: 128, h: 128, sym: 4, players: 4, theme: 'duel',
  blurb: 'Four starts around the Rift crater. Each side has a natural and a forward third base. A broken rock rim rings the lava.',
  feats: [
    { s: [1, 23, 17, 23, 1.6, ROCK] }, { s: [23, 1, 23, 17, 1.6, ROCK] },
    { c: [64, 64, 11, WATER] }, { s: [47, 59, 59, 47, 2.2, ROCK] },
    { c: [42, 18, 3, ROCK] }, { c: [28, 62, 3.5, WATER] }, { c: [50, 36, 2, ROCK] },
  ],
  bases: [{ cx: 12, cy: 12, dir: 7, main: true }, { cx: 12, cy: 37, dir: 6 }, { cx: 38, cy: 40, dir: 7 }],
},
```

What each map is for:

| Map | Shape | Why it suits its systems |
|---|---|---|
| `kettle` | A canal on the diagonal with one bridge about 9 tiles wide at the centre | The tutorial's single approach: one place to look for the enemy |
| `drift` | Open, mains on the left and right edges, two ponds | An easy first battle with nothing to learn but the basics |
| `ford` | A river on the diagonal with two fords about 14 tiles wide | Two approaches to watch: the first map that punishes a single defensive line |
| `yard` | Four corners, canals from each edge towards the centre, a plaza with pillars | Fights funnel through the plaza. Room for an ally in a neighbouring corner |
| `rim` | Four corners around a lava crater 22 tiles across | Ground armies circle the crater while towers and flyers command it |
| `verge` | Two corners, three lakes, wide open flanks | Hard to wall, which is what a Rush doctrine wants |
| `throat` | Four Winds' base layout around a crater 22 tiles across with a broken rock rim | The finale. The crater is the Throat |

On the four-start maps start 0 is the top-left corner, 1 the top-right, 2 the bottom-right and 3 the bottom-left.

---

## 4. Strategic turn rules

All star-map rules are deterministic and live in pure modules (section 10). "Yours in supply" below always means
a system you own that is supplied (4.3). An **enemy system** is one the Thornkin own, or one the Accord owns while
the stance is War. An Accord system at Neutral or Pact is not an enemy system: nothing in 4.9 or 4.10 applies to
it.

### 4.1 The layer in ten rules

1. **Map.** 14 systems, 22 lanes. A system belongs to you, the Thornkin, the Accord, or (Wren Hold) nobody yet.
2. **Supply.** A system is supplied when a chain of same-owner systems links it to its owner's capital. A cut-off
   system is weak, and stays where it is until somebody takes it.
3. **Support.** You attack with what your neighbours can send: each supplied system of yours next to the target
   adds 200 starting ore and builds up a forward base. The enemy is fed the same way: each of its supplied
   neighbours adds defenders.
4. **Sites.** Each system gives one bonus to every battle while you hold it in supply.
5. **Strength.** Every kit has a worth in ore. The card shows yours against theirs and turns the pair into one to
   four threat marks.
6. **Tempo.** One operation per turn, and at most one battle per turn.
7. **Strikes.** Every second turn the enemy announces an attack on one of your systems, one turn ahead, with its
   outcome.
8. **The clocks.** Every fourth turn every Thornkin system gets stronger (the Bloom), until you take Rootfall.
   After that Deepbriar itself grows for three turns (the Gathering).
9. **The Board.** Favour decides how many Reserve companies you are sent. Disobeying costs favour.
10. **The Accord.** Leave it alone, buy its help, or conquer it for its technology.

### 4.2 One turn

Turn 1 is the first turn after the tutorial. A turn runs through these phases:

1. **Situation report.** At most one story beat and two status lines (8.3).
2. **Orders.** Free actions, then exactly one operation.
3. **Briefing and battle,** if the operation is a battle.
4. **Debrief.** Result, what changed.
5. **Enemy phase** (4.11), shown as two or three animated steps on the map. Then the turn number rises by one.

**Operations** (exactly one per turn):

| Operation | Legal when | Battle |
|---|---|---|
| **Assault** X | X is an enemy system, or an Accord system while the stance is Neutral, and X is next to a system of yours in supply (or, under the Pact, next to an Accord system: the corridor, 4.13) | Yes |
| **Relieve** Wren Hold | Wren Hold is independent and next to a system of yours in supply | Yes, with the militia as ally |
| **Defend** X | X is yours and a strike lands on it at the end of this turn | Yes |
| **Fortify** X | X is yours in supply, is not Anchor, and its Garrison is below 3 | No. +2 Garrison, maximum 3 |
| **Stand by** | Always | No |

Assaulting an Accord system while the stance is Neutral asks for confirmation and sets the stance to War at
launch, whatever the result. Under the Pact, Accord systems cannot be assaulted.

**Free actions** (any number, before the operation):

- **Post a Reserve:** +1 Garrison on a system of yours in supply (not Anchor, maximum 3).
- **Commit a Reserve** to this turn's battle (a toggle on the card, spent at launch, win or lose).
- **Sign the Pact** (4.13).
- **Call the Accord host** to this battle (a toggle on the card at Marrow Gate or Deepbriar, once per campaign,
  spent at launch).
- **Accept relief** when it is offered (4.15).

**Expected length,** counted from the map with every battle won and no turn spent on Fortify or Defend. The rule
test of section 10.2 pins these counts.

| Line of play | Turns | Battles, with the tutorial |
|---|---|---|
| North rush (Cinder Step, Brink, Rootfall, Deepbriar) or centre rush (Pale Ford, The Narrows, Marrow Gate, Deepbriar) | 4 | 5 |
| Balanced north (Tallow Drift, Cinder Step, Wren Hold, Brink, Sunder Rock, Rootfall, Marrow Gate, Deepbriar) | 8 | 9 |
| Pact north (Tallow Drift, Cinder Step, Wren Hold, Brink, Sunder Rock, sign on turn 6, Rootfall, Deepbriar with the host) | 7 | 8 |
| Conqueror (all thirteen systems) | 13 | 14 |

The rushes are fast on paper and were lost 0 to 6 by the stand-in (section 9). A normal campaign spends one to
four more turns on Fortify, Defend, a retaken system or a defeat: 9 to 12 turns, 8 to 13 battles.

**Teaching order: one new thing per turn.** Each is introduced by one beat in the situation report and by the
header element that appears with it (8.2).

| Turn | What is introduced | How |
|---|---|---|
| 0 | The tutorial battle at Anchor. No star map yet | Section 7 |
| 1 | The map: lanes, legal targets, threat marks, sites | Three western targets. Varga recommends Tallow Drift. The header shows only the turn |
| 2 | The Board: favour and Reserves. Wren Hold's call and its deadline | Beat `wren_call`. Reserve and favour pips appear. From this turn support is also visible in practice: the second target can have a forward base |
| 3 | The first announced strike (strength 1) and Garrison | Beat `strike1`. Garrison pips appear on your systems |
| 4 | Ilun's warning | Beat `contact`. Story only: no rule |
| 5 | The Bloom | Beat `bloom1`. The Bloom track appears. The second strike (strength 2) is a status line: its rule is already known |
| 6 | The Pact offer | Beat `offer`. The Accord's stance appears |
| any | Cut off | The first time any system is cut off the status line carries one extra sentence. If that turn already has a beat, the sentence waits for the next turn; the badge shows at once |

`test/campaign-teaching.test.js` plays the balanced route through the rule engine and fails if any report carries
more than one beat or more than two status lines, or names a rule before its turn.

### 4.3 Supply and cut-off

```
supplied(state) -> set of system ids
for each power W in [you, Thornkin, Accord]:
  if W does not own its capital (anchor, deepbriar, chime): nothing of W is supplied
  breadth-first search from the capital, visiting neighbours in table order,
    passing only through systems owned by W
    (under a Pact, your search may also pass through Accord systems; they do not become yours)
  every system owned by W that the search reaches is supplied
```

- Wren Hold while independent is neither supplied nor cut off, feeds nobody and blocks every search.
- A **cut-off enemy system** fights at half strength (4.5), is fed by nobody, feeds nobody, gets nothing from the
  Bloom and launches no strike. **It never surrenders.** It is harmless and can be left alone, but its site is
  yours only when you take it, in an easy battle that still costs the turn.
- A **cut-off system of yours** gives no site bonus and no support, cannot launch an assault and cannot be
  fortified. Its Garrison is unchanged. It never surrenders either.

There are no surrender counters and no timers: "cut off" is a property a system has or does not have this turn.

### 4.4 Your kit

For an assault, a relief or a defence at system X:

```
n       = number of systems of yours in supply that are adjacent to X      (X itself never counts)
          + 1 if Pale Ford is one of them                                  (the Junction, section 3.3)
          + 1 if the stance is Pact and an Accord system is adjacent to X  (the corridor, section 4.13)
support = min(3, n)                 (an assault or relief always has at least 1; a defence of a cut-off system can have 0)
ore     = 200 + 200 * support
          + 300 if you hold Cinder Step in supply                          (ore world)
          + 300 if a Reserve is committed
flux    = 200 if you hold Tallow Drift in supply, else 0                   (flux fields)
workers = 8, or 10 if you hold Cinder Step in supply
```

The range runs from 400 ore and nothing else, to 1,400 ore, 200 flux, ten Engineers, seven pre-built structures,
twelve starting units and both upgrades. Marrow Gate alone can add twelve more units (the second road, below).

| Part of the kit | Rule | Setup field (section 5) |
|---|---|---|
| Forward base (assault, relief) | Support 1: nothing. Support 2: Habitat, Barracks, Gun Turret. Support 3: + a second Barracks and a second Gun Turret | `pre` |
| The second road (an assault on Marrow Gate while it is a Fortress) | Each Gun Turret of the forward base is left out. A column of 4 Riflemen and 2 Grenadiers stands in your base in its place: one column at support 2, two at support 3 | `units` |
| Garrison base (defence) | The Garrison table in 4.9, in place of the forward base | `pre`, `units` |
| Flux fields (Tallow Drift in supply) | A Flux Pump on the nearest vent, and the 200 flux above | `pre`, `flux` |
| Ore world (Cinder Step in supply) | The 300 ore and the 2 extra Engineers above | `ore`, `workers` |
| Arsenal (Sunder Rock in supply) | An Armory: research and Grenadiers from the first minute | `pre` |
| Muster yard (Brink in supply) | 4 Riflemen | `units` |
| Foundry (Lantern Shoal in supply) | 2 Walkers | `units` |
| Archive, Core (once taken) | Weapons I, Armor I for the rest of the campaign | `up` |
| Reserve, if committed | +300 ore, 4 Riflemen, 2 Grenadiers | `ore`, `units` |
| Holdout (Wren Hold in supply), at Sunder Rock and Brink; also the relief of Wren Hold itself | The Wren militia: an extra Forge seat on your team, computer level `easy`, start slot 1, with a Habitat, a Barracks, 2 Gun Turrets and 6 Riflemen | extra player |
| Pact, host called | The Accord host: an extra Lumen seat on your team, computer level `normal` with `{ first: 7:00 }`, Weapons I, a plain start. At Deepbriar the Gate brood is left out of the enemy's kit | extra player |

**Supply rule for starting units (both sides).** After the kit is assembled, the builder appends supply structures
(Habitat, Brood Nest or Prism) to `pre` until the supply cap is at least 6 above the starting supply. Without this,
free units block worker production. The card lists these structures like any other.

**The second road (Marrow Gate only).** A Fortress garrison stays in until 8:00 and then comes out once, with
everything it has. A forward base does not reach that fight. Measured at 8:00 over 12 seeds, the stand-in's army
was worth 4,490 ore from one side and 4,504 from two (against 5,446 and 5,383): the extra 200 ore and the Barracks
had become six more Engineers. And its Gun Turret did harm (9.3). Soldiers that stand in your base from the first
second are still there at 8:00. So at Marrow Gate, while it is a Fortress, every side after the first sends a
column in place of its Gun Turret: 4 Riflemen and 2 Grenadiers, the soldiers of a Reserve company without its ore.
The column is a row of its own on the card ("the second road"), and its cost is in your strength like any unit:
450 for the column and 100 for the Habitat the supply rule adds, where the turret was 100. The Pact's corridor
counts as a side here as everywhere. The rule is a table entry (`KIT.column` in `map.js`: where, under which
doctrine, which units). A Gate you took and lost again is a Camp under the Garrison doctrine, and retaking it
brings the ordinary forward base. The Narrows is a Fortress too and keeps its turret: 9.3 says why.

### 4.5 The enemy's kit and its strength

For the defender of system X, owned by power W (the Thornkin besiegers count as the owner of independent Wren Hold):

```
in supply:
  ore     = bank(X)                              the system's own ore, a table value (3.3)
            + 100 * bloom                        Thornkin only
            + 50 * turns of the Gathering        Deepbriar only (4.10)
  F, command, doctrine = the system's current values
  fed     = min(3, number of supplied systems of W adjacent to X)
cut off:
  ore     = floor(bank(X) / 2)
  F       = fort level - 1 (not below Outpost);  command = one step down
  fed     = 0;  no Bloom;  no strike force at home

flux = floor(ore / 4)
standing units = fort table for F (4.6), times 1.5 under the Rush doctrine (each count rounded down)
               + 2 Skitters per feeder            (Accord: 1 Warden per feeder)
               + (2 Skitters, 1 Spitter) * bloom
               + half a strike force, if an announced strike starts from X:
                   Thornkin 2 * S Skitters and S Spitters; Accord 1 Warden
               + the Gate brood and the Gathering's Thrashers at Deepbriar (4.10)
then: relief moves the command one step down (4.15), and the supply rule of 4.4 applies
```

**Feeding gives bodies, not ore,** because headless battles showed that standing units move a battle far more
than ore in the bank does. So every neighbour you take before an assault does two visible things: it adds to your
forward base and it removes two defenders from the target.

**Strength** is the number the player compares. It is the same sum for both sides, so it means the same thing on
both sides of the card:

```
strength(kit) = ore + flux
              + the cost (ore + flux, from data.js) of every pre-built structure except the starting hub
              + the cost of every starting unit, and 50 for each worker above 8
              + 200 for each upgrade level already researched
```

- The map shows each enemy system's strength in ore under its disc. The card's verdict line shows
  "You 1,650 vs Them 1,750" and the **Why?** rows itemise both: how much is in the bank, how much is built, who
  feeds it, what the Bloom added.
- **Why strength and not just the bank:** the request was to see how much ore the enemy starts with and judge the
  difficulty from it. The bank alone does not do that. A computer player at the lowest level hardly spends its
  bank, and a fortress is hard because of what is already built. Strength counts the ore in the bank and the ore
  already spent, so the number rises with everything that makes the battle harder, and Scattered systems are given
  small banks by design so their number is not padded with ore they will not use.
- Strength is still not the whole story: who commands matters. That is what the threat marks add (4.8).

### 4.6 Fort levels

Pre-built structures and standing units. Levels are cumulative. Every level includes the hub and 8 workers.

| F | Name | Thornkin structures | Thornkin standing | Accord structures | Accord standing |
|---|---|---|---|---|---|
| 0 | Outpost | none | none | none | none |
| 1 | Camp | + Brood Nest, Spawning Den, Thorn Spine | 4 Skitters | + Prism, Sanctum, Obelisk | 2 Wardens |
| 2 | Stronghold | + Mutation Pool, Sap Well, Thorn Spine | + 2 Spitters | + Archive, Condenser, Obelisk | + 1 Lancer |
| 3 | Fortress | + Brood Nest, 2 Thorn Spines (4 in all) | + 4 Skitters, 2 Spitters | + Prism, 2 Obelisks (4 in all) | + 2 Wardens, 1 Lancer |
| 4 | Citadel (Deepbriar only) | + Bone Pit | none: its Thrashers are the Gathering's (4.10) | | |

As type ids, in placement order:

```js
FORT.thorn.pre   = [[], ['t_supply', 't_den', 't_spine'], ['t_pool', 't_extract', 't_spine'], ['t_supply', 't_spine', 't_spine'], ['t_pit']]
FORT.thorn.units = [[], [['t_skitter', 4]], [['t_spitter', 2]], [['t_skitter', 4], ['t_spitter', 2]], []]
FORT.lumen.pre   = [[], ['l_supply', 'l_sanctum', 'l_obelisk'], ['l_archive', 'l_extract', 'l_obelisk'], ['l_supply', 'l_obelisk', 'l_obelisk']]
FORT.lumen.units = [[], [['l_warden', 2]], [['l_lancer', 1]], [['l_warden', 2], ['l_lancer', 1]]]
```

Forts never get tier-2 production beyond the Citadel's Bone Pit, and never a second hub: a second hub measured as
far stronger than its cost.

### 4.7 Command and doctrine

**Command** is the computer level plus overrides (`aiTune`, section 5.2). The last column is the level's real
`first` value, the earliest tick at which that computer player launches an attack. The earlier draft printed 5:00
for every level; Scattered is 8:00.

| Command | Computer level | Overrides | Can attack from |
|---|---|---|---|
| Scattered | `easy` | none | 8:00 |
| Organised | `normal` | `{ maxWorkers: 30, maxProd: 4, maxHubs: 2 }` | 5:00 |
| Elite | `normal` | none | 5:00 |
| Apex | `hard` | `{ fxHard: false }`: Hard without the Thornkin Hard doctrine (since Deep Tier M2, 9.3) | 5:00 |

**Doctrine** changes the fort and the timing:

| Doctrine | Change to the fort | Timing override | Can attack from |
|---|---|---|---|
| Garrison | none | none | as the Command row |
| Fortress | 2 extra towers | `{ first: 8:00 }` | 8:00 |
| Rush | 1 tower at most. Fort units × 1.5 | `{ first: 3:30, need: 500 }` | 3:30 |
| Siege (the besiegers of Wren Hold only) | A fixed kit (6.6) | `{ first: 4:30, need: 500 }` | 4:30, or 7:00 when the relief is one of your first two battles |
| Enclave (every Accord system) | starts with Weapons I. Chime Deep also Armor I | `{ first: 7:00 }` | 7:00 |

- Times in `aiTune` are ticks (20 per second): 3:30 is 4200, 4:30 is 5400, 7:00 is 8400, 8:00 is 9600.
- **Every timing the player reads is generated from the merged `aiTune`,** never typed: the card's "can attack
  from m:ss", Penn's warning line 60 s before it (5.5), and the doctrine warning. The army arrives 10 to 30 s
  after it launches (measured first contact: 8:07 for a Scattered commander, 5:26 for an Organised one, 3:51 to
  3:57 for a Rush).

### 4.8 Threat marks

Every legal operation that leads to a battle shows one to four marks on the map and a word on the card:
**Favourable ●, Even ●●, Hard ●●●, Desperate ●●●●.** The mark is never hidden and never "no data": a new player's
first question is "which of these can I win", and the mark is the answer.

```
yours  = strength(your kit) + 800 + 800 for each allied commander (militia, host)
theirs = strength(enemy kit)
         * 0.3  if the commander is Scattered
         * 1.15 if the doctrine is Rush
         + 600  if it is an Accord commander that is not Scattered
         + 800
t      = theirs / yours
marks, assault or relief:  1 if t < 1.15;  2 if t < 1.6;  3 if t < 2.0;  else 4
marks, defence:            1 if t < 1.15;  2 if t < 1.3;  3 if t < 1.5;  else 4
```

- The 800 on both sides is the hub and eight workers that every commander starts with (400 + 8 × 50). Without it
  the ratio overstates small differences in the first battles.
- The coefficients are data in `map.js`, and they were **fitted to headless battles, not guessed.** Section 9.3
  compares the formula with 93 measured battles: it gives the stand-in's own band in 60, the neighbouring band in
  29, and misses by two or more in 4, which carry overrides (2026-12-22). Where it is off by one it was usually the
  harsher of the two until the faction balance pass made the Thornkin stronger; now it is the kinder in 15 of 29
  (9.3).
- A defence has tighter steps because the landing camp attacks early: what stands at minute zero decides it.
- **Measured overrides.** `threat()` first looks in `overrides.js`, keyed by the exact battle (system, operation,
  fort, Command, support, sites, Reserve, ally, Bloom, Garrison). The first release shipped three hand-entered
  rows: the two misses of 9.3, and one Garrison 0 defence that the formula calls Hard and section 9.2 wants marked
  Desperate. Two more were added on 2026-12-22 (9.3): the retake with Tallow Drift held and Rootfall from two sides
  at Bloom 3, both shown as Hard. `campaignsim odds --emit` prints an entry for every measured battle whose formula is two or more
  bands from the stand-in, for the section 6 rows or, with `--battles`, for every battle the scripted policies
  met.
- There are no "+1 step for a Reserve" modifiers. A Reserve, an ally, the Muster yard and the Bloom all change
  the strengths, and the marks follow from those.
- The marks are a guide for comparing choices on one turn. The card says "Varga's estimate" beside them.

### 4.9 Garrison, strikes and defending

Garrison (0 to 3, stored per system of yours) is both the number a strike is compared with and your pre-built base
when you defend in person.

| Garrison | You start a defence with |
|---|---|
| 0 | Command Yard, Habitat |
| 1 | + Barracks, 2 Gun Turrets |
| 2 | + Armory, 2 more Gun Turrets, 4 Riflemen |
| 3 | + Foundry, 2 Walkers |

- A system taken by assault starts at Garrison 1. Wren Hold joins at 1, or 2 if Strand's Command Yard survived the
  relief. Anchor has no Garrison: it is never a target.
- Fortify adds 2 and a posted Reserve adds 1, to a maximum of 3. Repelling a strike without you costs 1.
- A defence in person also gets everything of 4.4 that your sites give, and ore by the support of the defended
  system.

**Strikes**

- Announced at the end of every even turn from turn 2, landing at the end of the next turn. Strength
  S = 1 + Bloom level, **at most 3**. At most one Thornkin strike is pending. The rhythm does not change with the
  Bloom: strikes get stronger, never more frequent.
- *Target:* among your systems other than Anchor that border a supplied Thornkin system, sort by:
  1. the number of cut-off Thornkin systems that would be back in supply if it fell (highest first: a relief
     strike);
  2. Garrison (lowest first);
  3. table order (section 3.2).
- *Source:* the supplied Thornkin system next to the target with the highest strength, then table order.
- *Resolution without you:* if Garrison is S or more, the system holds and its Garrison drops by 1. Otherwise it
  changes hands. The outcome ("will hold" or "will fall") is shown on the arrow in advance and updates live when
  you post a Reserve.
- *Cancelled* if, when it lands, the source no longer belongs to the striker or is cut off.
- **Anchor is never struck.** If you hold nothing else in reach, no strike is announced. So no defence can trap a
  player, and Garrison 3 always holds.

**A strike of strength S** lands a camp on the defended system's map, at the start opposite yours:

| Striker | Camp | Ore, flux | Units | Commander |
|---|---|---|---|---|
| Thornkin | Hive Heart, 8 Grubs, 2 Brood Nests, Spawning Den | 100 + 150 × S, a quarter of that | 4 × S Skitters, 2 × S Spitters | `normal` with `{ first: 3:00, need: 0, ratio: 0, stage: false }`: it attacks from 3:00 and keeps coming |
| Accord (always S = 2, Should list) | Beacon, 8 Motes, 2 Prisms, Sanctum | 400, 100 | 2 Wardens, 1 Lancer | `normal` with `{ first: 4:00, need: 0, ratio: 0, stage: false }` |

You win a defence by destroying the camp, which is the existing victory rule. **A defence won in person breaks
the strike force:** the next Thornkin strike announcement is skipped, so the next strike lands four turns after
this one instead of two. That is what a defence buys over Fortify, which is safe but only raises a number.

How hard a defence is depends on the Garrison base and on your sites, and the threat marks say so before you
choose. Measured with the stand-in (9.3): Garrison 1 against strength 2 or 3 was won 8 of 8 behind a full kit and
2 of 8 behind a thin one. Garrison 0 was won only where the ore world or the Muster yard stood behind it (8 of 8
each), and lost 0 of 8 elsewhere.

**A system the enemy takes from you is lost properly.** It becomes a **Camp under an Organised commander**
(Garrison doctrine) of the power that took it, with its table bank, and stays that way. There is no "lightly held"
grace period, so "let it fall and take it back" costs a real battle. A strike cannot take a system before the end
of turn 5 (a system starts at Garrison 1 and the first strike has strength 1), so the camp it leaves stands at
Bloom 1 or more, unless you took Rootfall in the first four turns. Measured for Cinder Step at Bloom 1 (9.3):
1 win of 8 from Anchor with nothing else held, 3 of 16 with the flux fields behind you, 8 of 8 from three sides
and 8 of 8 with relief. The site comes back with the system.

**Your answers to a strike**

| Answer | Cost | Effect |
|---|---|---|
| Post a Reserve | a Reserve | +1 Garrison at once |
| Fortify | the operation | +2 Garrison |
| Defend in person | the operation, a battle | The system holds and keeps its Garrison, and the next strike announcement is skipped |
| Pre-empt: assault the source | a harder battle | A win cancels the strike and takes ground. Half the strike force fights at home |
| Cut off the source | an operation elsewhere | Cancels the strike |
| Let it fall | the system and its site, and a full battle if you want it back | Your operation is free this turn |

### 4.10 The clocks

Ties always break by the table order of section 3.2.

**The Bloom** (tempo pressure)

- The Bloom clock gains one pip at the end of **every** turn, whatever happened in it: a win, a defeat, a
  Withdraw, a Fortify or a Stand by. There is no way to pause it.
- It runs at full rate while you do not hold Rootfall. Once you hold Rootfall it depends on the choice at Relay
  Six (2.6): **shut,** the clock is stopped; **restored,** it gains a pip only at the end of even turns. If you
  lose Rootfall the clock runs at full rate again until you retake it.
- At 4 pips the Bloom level rises by 1 (maximum 3) and the pips reset. The level never falls.
- Each level gives every supplied Thornkin system +100 ore and 2 Skitters and 1 Spitter more standing, and adds 1
  to strike strength (to the cap of 3).
- On the full clock the level is 1 from turn 5, 2 from turn 9 and 3 from turn 13. Measured at Rootfall from two
  supporting systems, without a Reserve: 12 wins of 16 at Bloom 1, 2 of 16 at Bloom 2 and 0 of 16 at Bloom 3. With
  a Reserve at Bloom 3: 16 of 16 (9.3, 2026-12-22). Arriving late is paid for with a Reserve.

**Wren Hold** falls to the Thornkin at the end of turn 6 if it is still independent. It becomes a Thornkin Camp
under an Organised commander with a bank of 300, the militia is gone for good, and the Holdout site gives nothing
even if you take the system later. The besiegers grow with the Bloom like any Thornkin force, so a relief on
turn 5 or 6 meets more of them.

**The Gate.** While the Thornkin hold Marrow Gate in supply, its brood also stands at Deepbriar: 2 Thrashers,
6 Skitters and 3 Spitters are added to Deepbriar's standing units (about 1,000 ore of strength). Capturing Marrow
Gate removes them for good. Calling the Accord host to Deepbriar holds them off for that battle (4.13). This
replaces the second enemy commander of the first revision, which the stand-in could not play against at all
(0 wins of 6 with every kit), so nothing about it could be balanced.

**The Gathering** (the clock of the last act)

- It starts when you first take Rootfall. From the turn after that, at the end of every turn, Deepbriar gains
  50 ore and 1 Thrasher, **at most three times.** The count is on Deepbriar's disc. It never falls.
- It exists because the Bloom stops or slows at Rootfall, and without a clock a careful player could sweep every
  remaining system before the finale at no cost.
- Measured from Rootfall and Marrow Gate (9.3, 2026-12-22, 32 seeds, better profile): without a Reserve the
  finale is won 27 of 32 with no Gathering, 20 after one turn, 14 after two and 1 at the cap. With a Reserve it is
  won 12 of 16 at the cap, and with relief 12 of 16. So each turn spent elsewhere after Rootfall is paid for at
  Deepbriar by a commander who arrives without a Reserve, and the finale is never hopeless: a Reserve kept for it,
  or relief after two defeats, opens it again. That is easier at the cap than the target of 9.2 asked for (9.3
  says why). The Thrashers at Deepbriar are the Gathering's own: since 2026-12-22 the Citadel has none standing
  (4.6), because with two of them, once Thrashers had armour 2, the finale was a coin flip before the Gathering
  began and lost after one turn (10, 2, 1 and 2 of 16).
- There is one clock at a time for the Thornkin: the Bloom until Rootfall, the Gathering after it. If you restored
  the relay, the Bloom also runs on at half rate.

### 4.11 Enemy phase, in this fixed order

1. **Result.** The battle result is applied (4.15) and supply is recomputed.
2. **Strikes land,** in the order they were announced: cancelled, beaten in person, held or fallen (4.9). Supply
   is recomputed.
3. **Clocks.** The Bloom pip, and the level if it fills. Wren Hold's deadline at the end of turn 6. The Gathering.
4. **Announcements.** A Thornkin strike if the turn number is even and at least 2, unless a defence won in person
   since the last announcement skips it. An Accord strike if the stance is War and (turn − turn the war began) is
   a positive multiple of 3 (Should list, 4.13).

Then the turn number rises. A strike announced at the end of turn 4 already has the strength of Bloom 1, because
clocks come before announcements.

### 4.12 The Board: favour and Reserves

**Reserves** (0 to 2) are veteran companies held back on the *Long Haul*. You start with 1.

- **Committed** to a battle: +300 ore, 4 Riflemen and 2 Grenadiers at the start. It is spent at launch, win or
  lose. Measured, it is the strongest single lever in the campaign: Rootfall from one supporting system went
  from 0 wins of 8 to 8 of 8 with one, Marrow Gate from Rootfall from 3 of 16 to 8 of 8 (9.3).
- **Posted** on a system: +1 Garrison.
- They are scarce on purpose. A whole campaign sees two to six of them, so where each one goes is a decision.

**Board favour** (0 to 3, starts at 2) is how pleased the Union Board is with you. It changes only at the choices
of section 2.6:

| Event | Favour |
|---|---|
| You launch the relief of Wren Hold (once, at the first launch, whatever the result) | −1 |
| You sign the Pact | −1 |
| You shut Relay Six | −1 |
| You launch your first assault on the Accord (War) | +1 |
| You restore Relay Six as ordered | +1, and 1 Reserve at once |

**The Board's dispatch.** When Act II begins and again when Act III begins, the Board sends
**favour − 1 Reserve companies** (so 2, 1, 0 or 0), up to the cap of 2. A favour change in the same debrief is
applied first: the relay choice at Rootfall comes before the Act III dispatch.

**The depot.** The first time you take The Narrows you find one Reserve company's worth of kit in the old Corps
depot there (once per campaign).

| Line of play | Favour path | Reserves received over the campaign |
|---|---|---|
| Obey every time: let Wren Hold fall, War, restore the relay | 2, 3, 3 | 1 at the start, 2 + 2 from the dispatches, 1 for the relay: up to 6 |
| Middle: leave Wren Hold, stay Neutral, shut the relay | 2, 2, 1 | 1 at the start, 1 at Act II, 0 at Act III: 2 |
| Defy every time: relieve Wren Hold, sign the Pact, shut the relay | 1, 0, 0 | 1 at the start. The militia and the host instead |

- The order of your own moves matters. Taking Brink before relieving Wren Hold starts Act II at favour 2 (one
  company), but Brink without the militia is the harder battle. Relieving Wren Hold first makes it your first
  middle system: Act II starts at favour 1 and the Board sends nothing.
- Favour never blocks anything. It only decides what the Board sends. Relief after two defeats (4.15) does not
  depend on it.

### 4.13 The Accord: leave, ally or conquer

The Accord holds Glass Verge, Chime Deep (its capital) and Lantern Shoal. It starts **Neutral**: it does not
strike, does not feed Thornkin systems, and its systems block the lanes.

| Stance | How you get there | You gain | You pay |
|---|---|---|---|
| **Neutral** | Default | You keep the flux fields and your favour | The south stays closed: two doors into Deepbriar, not three. No host. The Closing is out of reach |
| **Pact** | A free action from the `offer` beat (turn 6 on the standard timeline) **until Act III begins**, while Neutral and while you hold Tallow Drift in supply | **The host** joins your team for one battle of your choice, at Marrow Gate or Deepbriar. At Deepbriar it also holds the Gate brood off: the brood does not stand there in that battle. **The corridor:** Thornkin systems next to Accord space (The Narrows, Marrow Gate, Deepbriar) become legal targets, and the corridor counts as one supporting system there. Your supply may pass through Accord systems. The Closing becomes possible | **Tallow Drift** is ceded to the Accord: no Flux Pump and no 200 flux in any later battle. **Favour −1.** Accord systems cannot be assaulted, so no Accord technology and no Walkers |
| **War** | Assault any Accord system while Neutral. Permanent | **Favour +1.** Glass Verge: Weapons I. Chime Deep: Armor I, and its fall cuts off the other two. Lantern Shoal: 2 Walkers every battle and a door into Deepbriar. All three count as support | One to three extra battles while the Bloom runs, against the faction the stand-in found hardest. The Closing is lost. With the Should list: a strength-2 Accord strike every third turn |

- **The offer closes for good when Act III begins,** that is when you first hold Rootfall, Marrow Gate or Lantern
  Shoal. So the Pact cannot be signed on the eve of the finale: it has to be paid for while its price still hurts,
  two or three battles before the end, and the Act III dispatch is counted at the lower favour.
- **The player is told in advance.** The `contact` beat (turn 4) ends with Varga: "She wants something. She'll
  name it soon." From then on, while the stance is Neutral, the card of every approach carries the line
  "− Taking this ends the talks with Ilun", so nobody loses the offer by accident.
- If you do not hold Tallow Drift the offer card says so: Ilun wants the flux fields back, and you must take them
  before you can give them.
- The host follows the Enclave doctrine, so its army arrives after 7:00. It does not save you from an early rush.
- The corridor does not make Accord systems yours: they give no sites, and however many touch the target they
  count as one supporting system.
- **Accord strikes (Should list).** At War, at the end of every third turn after the war began, the Accord
  strikes the system of yours (not Anchor) with the lowest Garrison among those next to a supplied Accord system,
  ties by table order, from the adjacent supplied Accord system that is first in table order. A system that
  already has a strike pending is skipped; if none is left, no strike is announced. It resolves like any strike,
  and a system it takes becomes an Accord Camp.
- Breaking a Pact is not offered in the first release.

### 4.14 The target card

One list of modifiers produces the card and the battle setup (pillar 2). The card must pass a five-second test:
the first line alone has to be enough to compare two targets.

**Example.** Turn 5. You hold Cinder Step (Garrison 1), Tallow Drift (Garrison 0 after the first strike) and Wren
Hold. The Bloom is at level 1. A strike of strength 2 from Pale Ford lands on Tallow Drift at the end of the turn.
You open Brink:

```
BRINK                                          Thornkin · Stronghold · Organised
FAVOURABLE ●○○○   You 1,650  vs  Them 1,850    can attack from 5:00
───────────────────────────────────────────────────────────────────────────────
+ Win: Muster yard (4 Riflemen in every battle). Opens Rootfall
+ An ally fights beside you: the Wren militia
+ Supported from 2 sides: Cinder Step, Wren Hold
− Tallow Drift (Garrison 0) is left to the strike from Pale Ford (strength 2):
  it will fall, and the flux fields with it
− Bloom 1: +100 ore and 3 more defenders
− Towers: 2
If you lose: the turn is spent and Brink is as strong as before
───────────────────────────────────────────────────────────────────────────────
[ ] Commit a Reserve (1 held): You 2,400          Why? ▸          [ Launch ]
```

**Why?** opens the itemised rows, the same numbers the setup gets:

| You bring | | They have | |
|---|---|---|---|
| Ore | 900 = 200 + 2 × 200 support + 300 ore world | Ore | 500 = bank 400 + Bloom 100 |
| Flux | 200, flux fields | Flux | 125 |
| Engineers | 10, ore world | Workers | 8 |
| Forward base | Habitat, Barracks, Gun Turret | Fort | Brood Nest, Spawning Den, 2 Thorn Spines, Mutation Pool, Sap Well |
| Sites | Flux Pump | Standing | 8 Skitters, 3 Spitters: fort 4 + 2, fed by Rootfall 2, Bloom 2 + 1 |
| Units | none | Commander | Organised. Can attack from 5:00 |
| Ally | Wren militia: Habitat, Barracks, 2 Gun Turrets, 6 Riflemen | | |
| **Strength** | **1,625** | **Strength** | **1,845** |

- The verdict line is: threat word and marks, both strengths rounded to 50, and the enemy's first-attack time from
  the merged `aiTune`.
- The toggles (Commit a Reserve, Call the host) update the verdict line as they are switched.
- On a phone the card is a bottom sheet at most 55% of the screen high, with the map shrunk and re-centred above
  it so the target, its lanes and the strike arrow stay in view (8.2). The verdict, the lines and Launch fit
  without scrolling. **Why?** scrolls.

**Line rules.** Lines are generated by rule, never written by hand. The card shows the reward line, then at most
**two** more pros and at most **three** cons, taken from the top of the lists below. Lines marked *always* are
shown whenever they apply and take one of the places. The rest is behind **Why?**.

| Pro, in priority order | Shown when |
|---|---|
| + Win: (site effect), opens (enemy systems that become reachable) | *always*, first |
| + Cancels the strike on X | the target is the source of an announced strike |
| + Stops the Bloom / + Removes the Gate brood from Deepbriar / + Saves Wren Hold | the target is Rootfall / Marrow Gate / the relief |
| + Cut off: half strength | the target is cut off |
| + An ally fights beside you: (name) | militia or host present |
| + Cuts off X, Y | capturing it would break the enemy's supply |
| + Supported from N sides (with the Junction / the corridor) | support is 2 or more |

| Con, in priority order | Shown when |
|---|---|
| − X (Garrison g) is left to the strike from Y (strength S): it will fall (and what that loses) | *always*, when a strike lands elsewhere this turn and will succeed |
| − Rouses the Accord: war, and no Pact afterwards | *always*, on the first assault on an Accord system |
| − Costs Board favour: Hale ordered you to leave it | *always*, on the first relief of Wren Hold |
| − Taking this ends the talks with Ilun | *always*, on an approach, from the `contact` beat on while the stance is Neutral |
| − Thin support: one lane, no forward base | support is 1 |
| − The Gate brood stands here too: 2 Thrashers, 6 Skitters, 3 Spitters | Deepbriar, while the Thornkin hold Marrow Gate in supply |
| − Part of the strike force is still here | the target is the source of an announced strike |
| − Rush: it can attack from m:ss / − N towers: it sits back until m:ss, then comes in force / − Shielded and patient: its army arrives after m:ss | doctrine is Rush or Siege / Fortress / Enclave, with the time from the merged `aiTune` |
| − Bloom N: +N00 ore and more defenders | Bloom level is 1 or more and the target is a supplied Thornkin system |
| − Fed by N neighbours: (names), 2 defenders each | the target has 2 or more feeders |
| − Towers: N | the target has towers and no doctrine line already says so |
| If you lose: … | *always*, last (4.15) |

Cards for Defend, Fortify, Stand by and for systems that are not legal targets use the same layout with the lines
that apply (for Defend: your Garrison base against the camp, "Holds without you" or "Falls without you").

### 4.15 Winning, losing and help

**Applying a result**

| Result | Effect |
|---|---|
| Assault won | The system is yours at Garrison 1. Its site works from the next battle (Glass Verge and Chime Deep: the upgrade is kept for good, even if the system is lost later). The Narrows: the depot's Reserve, once. Rootfall: the relay choice (2.6) |
| Assault lost | The operation and any committed Reserve or host are spent, and the enemy phase runs. Nothing else changes: the target keeps no damage |
| Relief won | Wren Hold is yours at Garrison 1, or 2 if Strand's Command Yard survived. The militia is available from the next turn |
| Relief lost | As a lost assault. Wren Hold stays independent and its deadline stays. The favour is already spent |
| Defence won | The system holds and keeps its Garrison. The next Thornkin strike announcement is skipped (4.9) |
| Defence lost | The system changes hands (4.9) |

- A battle is **won** when the game ends with your team as the winner, and **lost** when the game ends otherwise or
  your own seat is eliminated (section 5.4). **Withdraw** in the pause menu concedes.
- **A defeat is "fought"** when the battle ran at least 6:00 of game time or ended with your last structure
  destroyed. A Withdraw before 6:00 is a defeat that is not fought: it spends the turn, the Reserve and the host
  like any defeat, and counts for nothing else.
- **A defeat gives nothing.** The Bloom ticks, the announced strike lands, and the target is as strong as before.
  The earlier draft paid for defeats (a paused clock, a free Reserve, a worn target), which made throwing a
  battle a strategy. Help now comes from one place only:
- **Relief.** After two fought defeats in a row you may accept relief for the next battle: the Reserve kit
  (without spending a Reserve) and the enemy's Command one step down. Hale offers it while favour is 1 or more
  ("The Long Haul can release additional assets"). At favour 0 Varga does ("I've stripped the ship's own security
  detail. Don't tell Hale."). The rules are the same. It is recorded on the medal.
- **Leaving a battle does not restart it.** "Save and exit" and a closed tab both resume the same battle where it
  stopped (5.6). The only way out of a battle is to win, lose or Withdraw. If the battle cannot be resumed
  (a new build was deployed in between), it restarts from its briefing with the same seed; this is counted in the
  record and is not a defeat.
- **The campaign cannot be lost.** Anchor is never struck, so there is always a system to attack from. In the
  worst case Anchor's three neighbours are Camps under Organised commanders. From Anchor alone at Bloom 1 the
  stand-in won 6 of 8 at Tallow Drift and 1 of 8 at Cinder Step, and 8 of 8 at Cinder Step with relief, and relief
  arrives after two tries.

**Difficulty.** The first release had one difficulty and an Assist setting (200 more ore, one more Gun Turret, no
enemy attack before 6:00). Both are replaced by three levels, Easy, Standard and Hard (4.18). Assist is part of
Easy.

### 4.16 What persists, and the save

| Persists | How |
|---|---|
| Territory and sites | Your kit is recomputed every turn from what you hold in supply |
| Garrison per system | Spent by strikes, raised by Fortify and Reserves |
| Captured technology | Weapons I and Armor I stay once taken, even if the system is lost later |
| Bloom level, the Gathering's count | Never fall. The Bloom clock stops or slows only at Rootfall |
| Fort level, Command and doctrine of each enemy system | Table values. They change only when the enemy takes a system from you (Camp, Organised) or when Wren Hold falls |
| Reserves (0 to 2) | Start with 1. The Board's dispatches, the relay reward, the depot. Spent when committed or posted |
| Board favour, Accord stance, host used, the relay choice | Section 4.12, 4.13, 2.6 |
| Story flags and the record | Below |

**Units are not carried over one by one.** Carry-over rewards stalling a won battle to bank an army, and it makes
winners stronger and losers weaker. The bounded substitute is the Reserve. There is no morale meter and no
campaign currency: Garrison, Reserves, favour and the Bloom carry those meanings.

**Save state.** Three keys in `localStorage`, all through `store.js`:

- `rift.campaign.v1`: the campaign, about 1.5 KB, written after every state change.
- `rift.campaign.battle.v1`: the battle in progress (5.6). Removed when the battle ends.
- `rift.profile.v1`: what belongs to the player and not to one campaign: seen tips, tutorial done, comms setting,
  the difficulty last picked for a new campaign (4.18).

```js
{
  v: 2, seed: 123456789, level: 'standard',   // v1 saves had assist: true | false (4.18 migrates them)
  phase: 'report',                 // tutorial | report | orders | briefing | battle | debrief | enemy | decision | done
  turn: 5,
  sys: { brink: { owner: 'T',      // 'P' you, 'T' Thornkin, 'L' Accord, 'I' independent
                  F: 1, cmd: 1, doc: 'garrison', gar: 0 }, /* ... */ },
  bloom: { level: 1, pips: 0 },
  reserves: 1, favour: 2,
  accord: { stance: 'neutral', since: 0, hostUsed: false, offer: 'none' },   // offer: none | open | closed
  relay: null,                     // null | 'shut' | 'restored'
  tech: { w: 0, a: 0 },
  gather: null,                    // null until Rootfall is first taken, then the Gathering's count (0 to 3)
  pending: { strikes: [{ power: 'T', src: 'narrows', tgt: 'pale', S: 2 }], skipNext: false },
  battle: null,                    // or { op: 'assault', sys: 'brink', reserve: true, host: false, relief: false, started: true }
  flags: { act: 2, wren: 'saved', wrenFavour: true, depot: false, ending: null },
  record: { battles: 5, defeats: 1, streak: 0, reliefs: 0, restarts: 0, lowest: 'standard' },   // streak counts fought
                                   // defeats in a row; lowest: the lowest level a battle was launched on
  seen: { beats: ['premise', 'kettle'] }
}
```

- `battle.started` is set when Begin is pressed. From then on the operation is spent whatever happens.
- The battle result is applied and saved in `onEnd`, before the debrief is drawn.
- The campaign seed is drawn once with `Math.random()` when the campaign is created (client side, like the skirmish
  seed today). Everything after that is a pure function of the state and the battle results.

### 4.17 Campaign end, and why no single choice is always best

**The campaign is won** when Deepbriar is captured. The decision and the epilogue follow (2.6, 2.7). The save then
keeps `phase: 'done'` so the epilogue and record can be shown again, and New campaign starts over.

| Tempting rule | What stops it | When it is right |
|---|---|---|
| Always take the weakest target | Weak systems are weak because they are off the roads that matter. The Bloom strengthens everything you postpone | Early, to build support and sites for a junction |
| Take Pale Ford first, it is the junction | On turn 1 it is an organised camp fed from three sides and you have nothing behind you (4 wins of 8). After its two western neighbours it is 8 of 8 | Third |
| Always rush the north | Rootfall from one supporting system: 4 wins of 8 at Bloom 0 and 1 of 8 at Bloom 1 without a Reserve. Deepbriar from Rootfall alone, with the Gate brood there: 0 of 8 | With the starting Reserve saved for Rootfall, for a low turn count. Not for the finale |
| Always rush the centre | The Narrows and Marrow Gate are fortresses. From one side each, without a Reserve, the stand-in won 1 or 2 games of 8 | With a Reserve for each, or the Pact's host and corridor |
| Cut it off and wait | Nothing surrenders. A cut-off system keeps its site until you spend a turn on it, and the relief strike aims at the system that corks it | To make a fortress cheap (The Narrows after Rootfall and Marrow Gate), when you have the turn to spare |
| Throw a battle to stall or to earn help | A defeat pays nothing, the Bloom ticks anyway, and an early Withdraw does not count towards relief | Never |
| Always fortify | It spends the operation while the Bloom rises | To hold a junction through one strike |
| Always defend in person | It holds the ground but makes no progress, and it is another battle to win | When the system's site or position is worth a turn and Garrison is short |
| Let it fall and retake it | It comes back as an organised camp with the Bloom behind it: Cinder Step from Anchor alone was 0 wins of 8, and 2 of 8 with the flux fields | A system whose site you can spare for a while |
| Always pre-empt the strike | Half the strike force is at home, and the source is the strongest neighbour | When the source is also your best-supported target |
| Commit a Reserve every time | You get two to six in a campaign, and the Board sends fewer the more you defy it | The battles marked Hard: by measurement a Reserve turns most of them |
| Always obey the Board | More Reserves, but no militia, no host, a swarm that keeps blooming, and one ending | A long campaign that conquers the Accord |
| Always defy the Board | Allies instead of Reserves: the militia only fights at Brink and Sunder Rock, the host once | When Marrow Gate or the finale is the battle you cannot win alone, or for the other two endings |
| Never touch the Accord | Two doors instead of three, no host, no upgrades, one ending closed | A fast northern campaign that keeps the flux fields |
| Sign the Pact at the last moment | The offer closes when Act III begins, and the card says so beforehand | Never possible |
| Always conquer the Accord | Up to three extra battles while the Bloom runs, against shields | A long campaign aiming at the full kit |
| Sweep every system before the finale | The Bloom until Rootfall, strikes every second turn, then the Gathering: without a Reserve the two-door finale falls from 7 wins of 8 to 1 in two turns | One or two systems whose sites the finale needs, with a Reserve kept for the end |

**Mechanics adapted** (mechanics only; all names and text are original):

| Source | Mechanic | Here |
|---|---|---|
| Risk | Attack only next to what you hold; holdings pay out | Adjacency, support ore, sites |
| Total War, Unity of Command | Supply lines and encirclement | Cut-off systems at half strength; feeding from supplied neighbours |
| Dawn of War: Dark Crusade | Province bonuses, strongholds with pre-built bases, garrisons left behind, honour-guard units | Sites, fort levels, the Garrison table, Reserves |
| Into the Breach | The enemy's next action is shown before you act | Strike arrows with their outcome |
| XCOM, FTL | A clock you cannot fully answer, and a target that stops it | The Bloom and Rootfall; Wren Hold's deadline; the Gathering |
| Slay the Spire | The whole branching map is visible up front | Route planning on a fully drawn map |
| Endless Space, Civilization | Stances toward a third power, with a price for friendship | Neutral, Pact, War |
| Advance Wars | A pre-battle intel screen that compares both sides | The target card and the strength pair |
| Frostpunk, This War of Mine | Orders from above that cost something to refuse | Board favour |

### 4.18 Difficulty levels

**Why.** Every number of this document was first fitted to a stand-in (9.1): a computer player that decides twice a
second and never leaves a structure idle. A person does neither, and the last battles were close to impossible for
one. Measured with a casual stand-in (the same player slowed to a person who clicks slowly, 9.1), the first
release's campaign is won only in its gentle first battles: Pale Ford on turn 1, Rootfall from two sides, Marrow
Gate and the finale with two doors were 0 of 6 (9.5). So the campaign has three levels, picked on the new campaign
card and changed between battles in the campaign menu.

- **Hard** is the first release's campaign, and the targets of 9.2 are Hard's, measured with the full-speed
  stand-in (9.3). The simulation changed after the first release (workers walk through their own structures,
  salvage, the Hard computer player's unit tactics, which the Apex commander uses, and the faction balance pass),
  and the Apex commander plays without the Thornkin Hard doctrine added in Deep Tier M2 (9.3),
  and the campaign was retuned for it on 2026-12-22: the Citadel lost its two standing Thrashers, and Rootfall's and
  Chime Deep's banks are 550 (all shared by every level; 9.3, 9.5). Hard now meets the finale's ladder and Pale Ford on turn 1 again
  and misses three targets narrowly (9.3). It is for players who can match the full-speed stand-in.
- **Standard** (the default) and **Easy** are new. They are measured with the casual stand-in against their own
  targets (9.2), and every lever is a modifier in `buildBattle` (4.14, pillar 2), so the target card's numbers,
  marks and Why? rows show the level.

| Lever (`DIFFICULTY` in `map.js`) | Easy | Standard | Hard |
|---|---|---|---|
| Enemy decisions (`period`, 4.18 keys below) | every 2 s, and at most 2 army structures (`maxProd` 2) | every 1.5 s | every 0.5 s (the level's own) |
| Enemy production uptime (`prodUp`), worker uptime (`workUp`) | 55 %, 65 % | 65 %, 65 % | 100 % |
| Command | one step down (Apex plays as Elite, Elite as Organised, Organised as Scattered) | none above Elite (Apex plays as Elite) | as the map says |
| Enemy ore, flux and standing units (`cut`) | a quarter less | a fifth less | all |
| Enemy pre-built towers (`towerCut`) | half fewer | a quarter fewer | all |
| First enemy attack (`firstMin`) | not before 7:00 (6:00 until 2026-12-22, 9.5) | as the doctrine says | as the doctrine says |
| The Gathering at Deepbriar (`gatherMax`, `gatherUnits`) | does not count | counts at most once, its 50 ore without the Thrasher | up to three times, ore and Thrasher |
| Your kit (`you`) | +200 ore and a Gun Turret (the old Assist) | — | — |
| Your workers (`autoWorkers`) | the main base trains them up to 18, leaving 3 supply free, and new workers mine | — | — |
| Game speed a battle starts at (`speed`) | ¾ (the pause menu changes it) | 1 | 1 |
| Medal | no Gold | Gold possible | Gold possible, and a Hard mark |

Standard's slowness is the casual stand-in's own (a decision every 1.5 s, two thirds uptime): on Standard the
enemy commanders play at a person's pace, and the kits of the map do the rest, as they did on Hard between two
full-speed players. A fifth less, the Apex cap and the capped Gathering were added because that alone still left
Pale Ford on turn 1 and the finale at 0 of 6 (9.5).

**How each lever works.**

- **Uptime and decisions** are three `aiTune` keys of the computer player (5.2): `period` is the number of ticks
  between two decisions; below 100, `prodUp` makes an army structure that runs empty wait (a random 0 to 2W ticks
  from the AI's own random stream, W = training time × (100 − prodUp) / prodUp) before it is given the next unit,
  one unit at a time, so it is busy about `prodUp` percent of the time. `workUp` does the same for workers at the
  hubs. At their defaults (the level's period, 100, 100) they change nothing and draw nothing, so skirmish, online
  and every Hard battle play exactly as before.
- **Command** moves before the level's tuning is merged, after cut-off and relief, and never below Scattered. The
  card names the Command that plays and the Command row says what it was ("Easy: an Apex commander, playing as
  Elite").
- **The cut** is one row in the enemy's Why? column, reduced from the enemy kit as it stands after every other
  rule, so it takes the same share of the bank, the Bloom, the feeders, the brood and the Gathering: ore and flux
  rounded, each unit count rounded down, towers rounded down. It is the only modifier that takes away.
- **Your Easy kit** is two rows in your column ("Easy" +200 ore, "Easy: a Gun Turret"; at Marrow Gate the second
  road leaves the turret out as it leaves the forward base's out, 4.4) and a third, "Easy: workers trained
  automatically up to 18" (the `autoWorkers` seat field, 5.2).
- **Threat marks** use the same formula on every level, from the reduced strengths and the Command that plays. The
  three hand-entered overrides of 4.8 are keyed to Hard: the battle key carries the level when it is not Hard.

**Picking and changing.** New campaign opens a card with the three levels (each with one line of help; the last
level picked is highlighted, Standard the first time). The campaign menu shows a Difficulty row while a campaign is
in progress; it is locked during a battle (a restart must rebuild the same setup) and after the end. The star map's
orders panel names the level, with a "Change in Menu" button; the menu opened from the star map (that button or ≡)
goes back to the map with Back. The level picked last is kept in the profile (`level`) for the next new campaign.
The record keeps `lowest`, the lowest level a battle was launched on; the epilogue
prints it, and the medal reads it (2.7).

**Old saves** (version 1 of 4.16) are migrated: Assist on becomes Easy, Assist off becomes Hard (the campaign the
save was played on; the player can lower it). `record.assisted` becomes `record.lowest`: Easy if Assist was ever
on, otherwise Hard once a battle was fought. The first release's profile preference `assist: true` becomes
`level: 'easy'` (the level a new campaign preselects); `assist: false` was its default, not a choice, so it leaves
Standard preselected. The old key is dropped on the next profile save.

---

## 5. Battle setup contract

A campaign battle is an ordinary game setup plus one optional object, `setup.scenario`. Skirmish and online setups
never have it. `rooms.js` builds its setup from seat fields only, so a client cannot inject one, and with no
scenario `createGame` must behave exactly as today (a test compares hashes).

The whole contract was prototyped in a scratch copy of the simulation by two people independently (the author and
the feasibility reviewer). Every kit in this document placed without a skipped entry and gave the same state hash
twice.

### 5.1 Shape

```js
setup = {
  seed, map,                                   // as today
  players: [{ name, faction, team, color, ai }],   // as today. Seat i is players[i]
  scenario: {
    seats: [SeatKit | null, ...],              // read by the simulation. Index = seat. null = default start
    client: { ... }                            // never read by src/sim (5.4, 5.5)
  }
}

SeatKit = {
  start,     // integer: index into map.starts (see the rule below)
  ore, flux, // integers, 0 to 99999. Defaults: START_ORE (50) and 0
  workers,   // integer 0 to 16. Default START_WORKERS (8)
  gather,    // false: starting workers stand idle. Default true (they start mining)
  up,        // { w: 0..2, a: 0..2 }: weapons and armor levels already researched
  pre,       // structures that stand finished at tick 0: [typeId | [typeId, tx, ty], ...], at most 32
  units,     // starting units besides the workers: [[typeId, n] | [typeId, n, 'hold'], ...], at most 16 entries
  aiTune     // overrides for this seat's computer player (5.2). Ignored for a human seat
}
```

Rules:

- Everything is plain data with integers, strings and booleans. `createGame` clamps numbers, ignores unknown or
  wrong-faction type ids and unknown fields, and never throws on a malformed scenario.
- **Start slots.** If every seat has a `start` and the values are in range and all different, they are used. If
  any `start` is missing, out of range or a duplicate, every `start` is ignored and the existing `startOrder()`
  applies. There is no partial case.
- **Colours.** `color` must be one of the hex strings in `COLORS` (`createGame` keeps whatever truthy value it is
  given, so a number would break the renderer). `buildBattle` gives the commander `COLORS[0]` and the other seats
  `COLORS[1]`, `COLORS[2]`, `COLORS[3]` in seat order. The colour picked in the skirmish screen is not saved
  anywhere today and is not used.
- **Order of application:** all hubs and workers for every seat (as today, with `start`, `workers` and `gather`),
  then for each seat in seat order its resources and upgrades, then `pre` in list order, then `units` in list
  order. Then `recount`. No random numbers are drawn, so the seed still fully determines the game.
- A scenario with every field absent gives the same hash as no scenario.
- Teams, allies and computer levels need nothing new: an ally is a seat with the commander's `team` and an `ai`
  level. `checkVictory` already works per team.

### 5.2 Placement rules for `pre` and `units`

```
hub    = the seat's starting hub;  (hx, hy) = its centre tile
front  = scaleTo(mapCentre - hub.centre, tiles(7));  (fx, fy) = tile of hub.centre + front
for each entry of pre, in order:
  [type, tx, ty]            -> that tile, if canPlace(game, seat, type, tx, ty); else skip
  an extractor              -> the free vent nearest the hub centre (squared distance, lowest id first),
                               within 12 tiles; else skip
  a hub                     -> skip (a second hub is not part of the first release)
  a tower                   -> findPlacement(game, seat, type, fx, fy, 18, 1)
  anything else             -> findPlacement(game, seat, type, hx, hy, 18, 1)
  placed with spawnBuilding(..., done = true)
for each entry of units, unit k = 0, 1, 2, ... across the whole list:
  n is clamped to 1..32; a unit that would take the seat's starting supply above 200 is skipped
  x = hub.x + front.x + ((k % 6) - 3) * 200 + 100,  y = hub.y + front.y + (floor(k / 6) - 1) * 200
  a ground unit on a blocked point moves to nearestWalkable(..., 10)
  'hold' gives the unit a hold order at its spot
```

Things an implementer must know:

- **`pre` ignores tech requirements.** A Gun Turret may stand without a Barracks, an Armory without one too, a
  Thorn Spine without a Den. Training and building during the battle still check requirements as usual.
- **`spawnBuilding(done = true)` is silent.** It raises no `built` event and does not count in
  `stats.structuresBuilt`. So the `built` trigger of 5.5 never fires for pre-built structures, and the results
  table shows only what was built during the battle.
- `createGame` counts skipped entries in `game.scenarioSkipped` so tests can assert it is 0.

**`aiTune`.** `buildBattle` produces one flat object per computer seat, composed in this order (later entries
win): Command overrides, doctrine overrides, strike-camp overrides, then battle modifiers (the Wren Hold opener),
then the difficulty level's tune and its first-attack floor (4.18). `newAi(level, seed, seat, tune)` keeps only whitelisted keys with integer or boolean values and merges
them over `LV[level]` once, into `ai.lv`, when the seat is created. That is before the first `think()`, which
matters because `think()` copies `need` into the AI's memory on its first call. `think()` then reads only `ai.lv`
(today the single place that reads `LV` is the first line of `think()`). Whitelist: `first`, `need`, `ratio`,
`stage`, `group`, `maxWorkers`, `maxProd`, `maxHubs`, `expandAt`, `towers`, `towerAt`, `bank`, `retreat`, and the
three keys of the difficulty levels (4.18): `period` (ticks between decisions, default 30 for the easy level and 10
otherwise), `prodUp` and `workUp` (production and worker uptime in percent, default 100). At their defaults these
three change nothing and draw nothing from the AI's random stream. Two more came later: `tier` (Deep Tier, the
highest tech tier the computer uses) and `fxHard` (Hard only; `false` leaves out the faction's Hard doctrine, which
the Apex commander does: 4.7, 9.3). A seat taken over by `{ t: 'ai' }` has no tune.

**`autoWorkers`** (a seat kit field, campaign Easy): the seat's main base, the finished hub nearest its start,
(not one being salvaged) trains one worker at a time while the seat has fewer workers (trained and queued) than
the count and at least 3 supply stays free after the worker (so the automatic workers never take the supply the
army needs; they go on when the player builds supply), checked every 10 ticks through an ordinary `train` command;
new workers mine even when the hub's rally point is a spot on the ground.

### 5.3 System commands

The tutorial needs to add units and ore while a battle runs. That must go through the command stream so replays
and resumed battles stay identical. Two commands join `ai` as system commands, accepted by `applyCommand` only
from seat −1:

| Command | Fields | Effect |
|---|---|---|
| `spawn` | `seat, type, n (1 to 24), tx, ty, amove?: [tx, ty]` | `n` units of `type` (the seat's faction) appear on the nearest walkable tiles to (tx, ty). With `amove` they get one attack-move order to that tile |
| `grant` | `seat, ore?, flux?` (0 to 5000 each) | Adds resources |

- `data.js` exports `SYSTEM_CMDS = ['ai', 'spawn', 'grant']`. `rooms.js` rejects any client command whose `t` is in
  that list (today it rejects only `ai`). Online play later added `human` (DESIGN.md 2.2).
- `LocalSession` gains `system(cmd)`. It has **its own queue**: `send()` drops commands while the session is
  paused, and the tutorial sends system commands from paused steps. A queued system command is applied with
  seat −1 before the next tick that runs, and logged as `[tick, -1, cmd]`. `ReplaySession` already applies log
  entries with their own seat.
- The campaign itself does not use them. Only the tutorial does (section 7).

### 5.4 Victory, defeat and objectives

The simulation keeps its one victory rule: a team is out when it has no structures, and `checkVictory` is not
changed. Everything else is evaluated by the client from read-only state, so it cannot affect determinism.

| Condition | Evaluated | Used by |
|---|---|---|
| **Win:** `game.over` and `game.winner` is the commander's team | `onEnd` | Every battle. In a defence, "destroy the landing camp" is this rule |
| **Loss:** `game.over` with another winner | `onEnd` | Every battle |
| **Loss:** the commander's own seat is eliminated (`defeat` event for `client.seat`) while an ally fights on | The campaign controller ends the session and reports a loss | Battles with an ally |
| **Loss:** Withdraw in the pause menu, or "Back to the star map" | The existing `surrender` command, then as above | Every battle. Section 4.15 |
| **Bonus, keep:** the hub that seat `client.keep` started with is alive when the battle is won | `onEnd` | The relief of Wren Hold (Strand's Command Yard) |

The controller reports `{ won, ticks, eliminated, withdrawn, keep }` to the rule engine. A defeat is **fought**
when `ticks >= 7200` (6:00) or `eliminated` is true (4.15).

```js
scenario.client = {
  kind: 'assault',        // tutorial | assault | relieve | defend
  sys: 'brink', turn: 5,
  seat: 0,                // the commander's seat
  keep: 2,                // optional seat for the keep bonus
  reveal: [[54, 54, 9]],  // optional: discs [tx, ty, r] marked explored for the commander at the start
  script: [ /* radio lines, 5.5 */ ],
  tips: true              // show the first-battles tips (7.6)
}
```

Deliberately **not** in the first release, so nobody builds them early: a par time, a survive-for-N-minutes win, a
destroy-this-structure win, a protect-this-structure loss, and scheduled waves in the setup. If one is added later
it belongs in the simulation as data under `scenario` (for example `scenario.waves: [{ at, seat, type, n, tx, ty,
amove }]` applied in `step`, sharing the code of the `spawn` command), not in the client, so that headless
calibration sees it.

### 5.5 Story message triggers

Radio lines ride in `scenario.client.script` as data. A small **director** evaluates them about four times a
second and on every batch of events. It only reads state.

```js
{ id: 'brink_move', when: { k: 'time', sec: 240 }, say: ['penn', "Their army moves in about a minute, Commander."],
  once: true, pri: 'story' }                       // pri: story > event > tip
{ id: 'sight', when: { k: 'sighted' }, bank: 'sight.thorn', pri: 'event' }   // a line bank picks a variant
```

| `when.k` | Fires when | Source |
|---|---|---|
| `start` | `tick >= sec × 20` (default 3 s) | `game.tick` |
| `time` | `tick >= sec × 20` | `game.tick` |
| `sighted` | an entity of an enemy seat (optionally `tag`: `air`, `tower`, `hub`, or `type`) is first visible to the commander | the client's vision grid, passed to the director as `visible(x, y)` |
| `baseHit` | a finished structure of the commander's seat (or of `seat`, for an ally) has `lastHit` within the last 2 s | `game.ents` |
| `built` / `trained` | a `built` or `trained` event of `type` for the commander, when the count reaches `n` (default 1) | events and an entity count |
| `hubDown` | a `death` event of a hub owned by `seat` (default: any enemy seat) | events |
| `structuresLeft` | the enemy team has `n` or fewer finished structures | `game.ents` |
| `hubHp` | a hub of `seat` (default the commander) is below `pct` percent | `game.ents` |
| `defeat` | a `defeat` event for `seat` | events |

- **Why `baseHit` polls instead of using the `attacked` event:** `attacked` events carry no entity and are
  throttled to one per player every 4 s, so a hit on a building can hide behind a hit on a unit. The event also
  gains an `id` field (the entity that was hit) for the off-screen alert tip. Events are not part of the state
  hash, so adding a field is safe.
- A line may carry `do: [systemCommand, ...]`, sent through `session.system()`. Only the tutorial uses this.
- **Line banks** hold variants of generic lines. The director picks variant
  `((battle seed >>> 0) + times this id has fired) % bank size`. The unsigned shift matters: the battle seed is
  often negative.
- **No replay promise.** Which lines appear depends on the comms setting, on the animation clock and on the
  client's vision grid, which updates on wall time. A resumed battle may show different generic lines. Nothing in
  the rules depends on them.
- **Queue:** one line visible at a time. `story` lines are never dropped: they wait their turn. At most 3 `event`
  lines wait, and an `event` line older than 20 s is dropped. Two `event` lines of the same trigger kind are at
  least 25 s apart. A line stays for 4 s plus 45 ms per character on the animation clock, so a pause freezes it.
- **Tips** (7.6) have their own slot under the radio panel in the first two battles, so they never push a story
  line out.
- **The first-attack warning** is generated, not authored: `buildBattle` adds a `time` line for Penn at the enemy
  commander's effective `first` minus 60 s (from the merged `aiTune`), so the warning and the card always agree
  with the computer player's real timing.

### 5.6 Resuming a battle

A battle in progress survives a closed tab, a locked phone and a crash. This also removes the free retry that a
reload used to give.

- `LocalSession` already keeps the command log (`[tick, seat, cmd]`) and `replay()` already returns
  `{ setup, seat, log, ticks }`. The campaign controller stores that object, plus `hashGame(game)` and the build
  id, under the key `rift.campaign.battle.v1`.
- It is written every 30 s of play, when the game is paused, on `visibilitychange` to hidden and on `pagehide`.
  If `localStorage` refuses the write (quota), the entry is removed and the battle falls back to a restart.
- **Continue** rebuilds the game from `setup`, applies the log entries at their ticks without rendering (in
  slices, behind a progress bar: the simulation runs far faster than real time), checks the hash at `ticks`, and
  hands the game to a normal `LocalSession`, paused, with a "Resume battle" button. System commands are in the log
  with seat −1, so the tutorial resumes the same way, together with its saved step index.
- **Fallback.** If the build id differs (a deploy happened), or the hash does not match, the battle restarts from
  its briefing. This is counted in `record.restarts`. It is not a defeat and costs nothing, because it is not the
  player's doing.
- `build.mjs` passes the build id to the bundle (the hash it already writes into `?v=`). Node tests use `'dev'`.

### 5.7 Complete example

The Brink example of 4.14 with the Reserve committed, as `buildBattle` returns it. `yard` has four starts: the
commander at 0, the militia beside him at 1, Brink opposite at 2.

```js
{
  seed: 1457525633,                     // hash of (campaign seed, turn, system id)
  map: 'yard',
  players: [
    { name: 'Commander',    faction: 'forge', team: 0, color: '#364efa', ai: null },
    { name: 'Brink',        faction: 'thorn', team: 1, color: '#d0362a', ai: 'normal' },
    { name: 'Wren militia', faction: 'forge', team: 0, color: '#2ee84a', ai: 'easy' },
  ],
  scenario: {
    seats: [
      { start: 0, ore: 1200, flux: 200, workers: 10, up: { w: 0, a: 0 },
        pre: ['f_supply', 'f_barracks', 'f_turret', 'f_extract'],
        units: [['f_rifle', 4], ['f_gren', 2]] },
      { start: 2, ore: 500, flux: 125, up: { w: 0, a: 0 },
        pre: ['t_supply', 't_den', 't_spine', 't_pool', 't_extract', 't_spine'],
        units: [['t_skitter', 8], ['t_spitter', 3]],
        aiTune: { maxWorkers: 30, maxProd: 4, maxHubs: 2 } },
      { start: 1, pre: ['f_supply', 'f_barracks', 'f_turret', 'f_turret'], units: [['f_rifle', 6]] },
    ],
    client: {
      kind: 'assault', sys: 'brink', turn: 5, seat: 0, tips: false,
      script: [
        { id: 'open',  when: { k: 'start' }, say: ['varga', 'Muster yard is under the nest. Break the nest, keep the bunkers.'], pri: 'story' },
        { id: 'first', when: { k: 'time', sec: 240 }, say: ['penn', 'Their army moves in about a minute, Commander.'], pri: 'story' },
        { id: 'sight', when: { k: 'sighted' }, bank: 'sight.thorn', pri: 'event' },
        { id: 'hit',   when: { k: 'baseHit' }, bank: 'basehit', pri: 'event' },
      ],
    },
  },
}
```

The colour strings are `COLORS[0]`, `COLORS[1]` and `COLORS[2]` from `data.js`. The card for this battle reads
"You 2,400 vs Them 1,850", and
`strength(seats[0]) = 1200 + 200 + (100 + 150 + 100 + 75) + (4 × 50 + 2 × 125) + 2 × 50 = 2,375`.

---

## 6. Battles

### 6.1 How a battle is assembled

Every campaign battle is produced by `buildBattle(state, op)` from the rules of section 4. This section gives what
is authored per battle (briefing, radio lines, debrief) and the numbers the rules produce for typical variants.

**Seats.** Seat 0 is always the commander (Forge Union, team 0, `COLORS[0]`).

| Map | You | Enemy | Ally (Wren militia or Accord host) |
|---|---|---|---|
| Two starts (`kettle`, `drift`, `duel`, `ford`, `crossing`, `verge`) | start 0 | start 1 | |
| Four starts (`yard`, `rim`, `winds`, `throat`) | start 0, top-left | start 2, the far corner | start 1, top-right |

Seat names: "(System) brood" for Thornkin, "(System) enclave" for the Accord, "Landing camp" for a strike, "Wren
militia", "Accord host". There is never more than one enemy commander.

**Objectives.** Every battle: *Destroy every enemy structure.* The relief of Wren Hold has one bonus. There is no
timer and no par.

**Briefing** = two or three authored lines (at most 50 words together), at most one situational line (the first
row below that applies), and the objectives. The numbers are not repeated: they are behind **Intel ▸** (8.4).

| Situation | Line |
|---|---|
| Relief accepted, favour 1 or more | Hale: "The Long Haul is releasing additional assets. Do not make this a habit." |
| Relief accepted, favour 0 | Varga: "I've stripped the ship's own security detail. Don't tell Hale." |
| Target cut off | Varga: "Nothing has reached them for a while. Half the bank, half the fight. Finish it." |
| Target is a strike source | Penn: "Their strike force is still loading pods. Hit them now and it never launches. But half of it is here." |
| Support 1 | Varga: "One lane behind us and nothing prebuilt. We start from a Command Yard and good intentions." |
| Support 3 | Varga: "Short supply lines on every side. I like short supply lines." |
| Reserve committed | Varga: "Reserve company is loaded. Four Riflemen, two Grenadiers, extra ore." |

**Standard script.** These lines are in every campaign battle. A battle's own line for the same trigger replaces
the standard one. Radio lines are at most 110 characters.

| Id | Trigger | Line (a bank picks one variant) | Priority |
|---|---|---|---|
| `first` | `time`, the enemy commander's effective `first` minus 60 s (generated, 5.5) | Garrison: Penn: "Their army moves in about a minute, Commander." Rush or Siege: Penn: "They're massing already. The rush is a minute out." Fortress: Penn: "The nest is boiling over. All of it comes out in a minute." Enclave: Penn: "Accord columns forming up. A minute, maybe less." | story |
| `sight` | `sighted`, enemy is Thornkin | Penn: "Eyes on! Lots of legs. Too many legs." / Penn: "Movement in the vents. They're coming up!" / Varga: "Swarm contact. They regenerate, so finish what you start." | event |
| `sight` | `sighted`, enemy is the Accord | Penn: "Crystal walkers, glowing like lanterns. Pretty. Armed." / Varga: "Accord troops. Their shields come back if you stop hitting. So don't stop." | event |
| `base` | `baseHit` | Varga: "They're hitting the base! Pull something back." / Varga: "Something's chewing on my Habitat, Commander." / Varga: "Base under fire. Engineers can patch it if you keep them alive." | event |
| `tower` | `sighted`, tag `tower` | Varga: "Tower. Don't feed it units one by one." / Penn: "Tower ahead. It outranges a lone Rifleman." | event |
| `air` | `sighted`, tag `air` | Penn: "Flyers! Riflemen, Hawks and Gun Turrets can hit air. Walkers can't." | event |
| `hubhp` | `hubHp`, 40 percent | Varga: "Command Yard's in trouble. If it goes, we go." | story |
| `hubdown` | `hubDown`, Thornkin | Varga: "Their heart's down. Everything else out there is leftovers." / Penn: "Ha! Did you see that come down? I saw that come down!" / Marrow: "*heart-hurt. scatter. scatter.*" | story |
| `hubdown` | `hubDown`, Accord | Varga: "Beacon's dark. Mop up." / Ilun: "A Beacon dims. We remember every one." | story |
| `last3` | `structuresLeft`, 3 | Penn: "Almost clean. Hunt the stragglers, check the minimap edges." | event |
| `home` | `start` 8 s, strike force at home | Penn: "That's the strike force, still at home. More of them than the nest alone." | story |
| `mil1` | `start` 5 s, militia present | Strand: "Wren militia on your flank, Commander. We hold our corner. You do the walking." | story |
| `mil2` | `hubHp`, militia seat, 50 percent | Strand: "My Command Yard is burning. If you can spare anyone, now would be good." | story |
| `mil3` | `defeat`, militia seat | Varga: "The militia's gone. We finish this for them." | story |
| `host1` | `start` 5 s, host present | Ilun: "The Lattice is with you. We are slow to move. Hold until the seventh minute." | story |
| `host2` | `time` 420, host present | Ilun: "We come. Light travels slowly through stone, but it arrives." | story |
| `host3` | `defeat`, host seat | Ilun: "Our Beacon is dark. The rest is yours to finish, short-lived." | story |

**Debrief** = a banner (Victory or Defeat), the authored lines of the battle (the generic bank when a battle has
none for the case), the generated result lines (what was gained or lost, what is now cut off or in reach), a story
beat if one is due (2.5), the comms recap and the existing results table. Generic bank, win: Varga: "System's
ours. I'll get the pumps running." / Penn: "Sky's clear. Best feeling in the world." Loss: Varga: "We pull out. We
regroup. We come back smarter." / Hale: "Regrettable. The Board expects better."

**Variant tables** below show the kit both sides get in typical situations, as `buildBattle` computes them.

- **Strength** is yours against theirs (4.5). **Marks** is the formula of 4.8.
- **Stand-in** is the measured result of a Normal Forge computer player in the commander's seat on the real map,
  wins to losses over 8 seeds, and 16 where a decision hangs on the row (section 9.1; `campaignsim odds`, measured
  again on 2026-12-16 on Hard after the worker and salvage rules of the simulation, 9.3; first measured 2026-12-14). "patient" is the second
  profile, which holds its army back until after the enemy's first attack. Both are given for every row, and the
  better one counts. "unfinished" games ran to 35 game minutes and count as not won. A stand-in plays faster than
  a new player and worse than a good one, so read the column as a comparison between rows, not as a forecast.
- "from m:ss" is the earliest time the enemy commander can launch an attack.

### 6.2 Kettle Yard (tutorial)

- **System:** Anchor. **Map:** `kettle`. **Enemy:** a dormant Thornkin nest with no computer player. Section 7
  has the setup and the full step list.
- **No briefing screen.** Step 0 of the tutorial is the briefing. Its text is in 7.4: Varga's welcome, with
  Hale's order in it.
- **Objectives:** Follow Varga's steps. Destroy every enemy structure.
- **Radio:** the tutorial steps. No standard script except `hubhp`.
- **Debrief, win**
  - Varga: "Kettle Yard is ours. They were in the pump galleries. All of them. Like they were hiding."
  - Penn: "No crew, Commander. No bodies. Just scorch marks on the pump floor. From underneath."
  - Varga: "You know the basics. The rest you'll learn by doing. I'll chip in."
- **If the Command Yard is lost:** Varga: "Let's call that a drill. Again." The tutorial restarts from step 0.

### 6.3 Tallow Drift

- **System:** `tallow`. **Map:** `drift`. **Enemy:** Thornkin, Outpost, Scattered, Garrison.
- **Briefing**
  - Penn: "Tallow Drift. Flat, wet, and the vents here run rich. One small nest, sitting right on them."
  - Varga: "Flux fields. Take them and every landing after this starts with a pump running and a full tank."
  - Penn: "Also, there are lights on the southern lane. Not ours. They're just watching."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| Turn 1, from Anchor alone | 400 ore · support 1 | 100 ore, 25 flux · Outpost · 2 Skitters · Scattered, from 8:00 | 400 vs 280 | ● Favourable | 8–0 · patient 8–0 |
| After Cinder Step | 700 ore · support 1 · 10 Engineers · Habitat | 100 ore, 25 flux · Outpost · 2 Skitters · Scattered, from 8:00 | 900 vs 280 | ● Favourable | 8–0 · patient 8–0 |
| Cut off (you hold Cinder Step and Pale Ford) | 1,100 ore · support 3 · 10 Engineers · Habitat, 2 Barracks, 2 Gun Turrets | 50 ore, 12 flux · Outpost · Scattered, from 8:00 | 1,800 vs 62 | ● Favourable | 8–0 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Open ground, no walls. Get Riflemen out early and keep your Engineers mining." |
| `time` 240 | Penn | "Those lights again, south ridge. Crystal. They're not moving. Just counting us, I think." |
| `hubDown` | Marrow | "*the sweet ground. taken. the cold comes up behind us.*" |

- **Debrief, win:** Varga: "Flux fields are ours. Pumps go in tonight." Penn: "The lights left when the nest fell.
  Like they'd seen enough."
- **Debrief, loss:** Varga: "A nest that size shouldn't have stopped us. More Riflemen before we walk out next
  time."

### 6.4 Cinder Step

- **System:** `cinder`. **Map:** `duel`. **Enemy:** Thornkin, Outpost, Scattered, Garrison.
- **Briefing**
  - Varga: "Cinder Step. The old smelter world. The ore is still there, under about a thousand legs."
  - Penn: "Small nest by the slag lake. And I'm picking up a carrier wave from the north. Union band. Weak."
  - Hale: "Disregard stray signals. The ore is the deliverable."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| Turn 1, from Anchor alone | 400 ore · support 1 | 150 ore, 37 flux · Outpost · 4 Skitters · Scattered, from 8:00 | 400 vs 422 | ● Favourable | 8–0 · patient 8–0 |
| After Tallow Drift | 400 ore, 200 flux · support 1 · Flux Pump | 150 ore, 37 flux · Outpost · 4 Skitters · Scattered, from 8:00 | 675 vs 422 | ● Favourable | 8–0 · patient 8–0 |
| Third (you hold Pale Ford and Tallow Drift) | 800 ore, 200 flux · support 3 · Habitat, 2 Barracks, 2 Gun Turrets, Flux Pump | 150 ore, 37 flux · Outpost · 2 Skitters · Scattered, from 8:00 | 1,675 vs 342 | ● Favourable | 8–0 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Lava on both flanks. The roads are narrow, so the fight comes to you along them." |
| `time` 200 | Penn | "That signal again. It's a loop. 'Wren Hold, still holding.' Somebody's alive up there." |
| `hubDown` | Marrow | "*heart-hurt. scatter. scatter.*" |

- **Debrief, win:** Varga: "Smelters are warm again. Three hundred more ore at every landing, and two more
  Engineers to dig it." Penn: "Wren Hold is one lane north. Just saying, Commander."
- **Debrief, loss:** Penn: "They came out of the vents behind us. I should have seen it. Sorry, Commander."

### 6.5 Pale Ford

- **System:** `pale`. **Map:** `ford`. **Enemy:** Thornkin, Camp, Organised, Garrison.
- This is the one western system that can beat a new player. On turn 1 its card reads Even, with the lines
  "− Thin support", "− Fed by 3 neighbours" and "− Towers: 1", and Varga's footer line points at Tallow Drift
  instead.
- **Briefing**
  - Varga: "Pale Ford. Three lanes meet here. Hold it and it counts double behind every landing next door."
  - Penn: "This brood is organised. A den, a spine tower, Skitters on patrol. River between us, two fords."
  - Varga: "Two fords means two ways in. For them too."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| Turn 1, from Anchor alone | 400 ore · support 1 | 250 ore, 62 flux · Camp, 1 tower · 10 Skitters · Organised, from 5:00 | 400 vs 1,012 | ●● Even | 32 seeds: 18–14 · patient 18–14 |
| After Cinder Step | 900 ore · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret | 250 ore, 62 flux · Camp, 1 tower · 8 Skitters · Organised, from 5:00 | 1,350 vs 932 | ● Favourable | 16 seeds: 12–4 · patient 12–4 |
| After Tallow Drift | 600 ore, 200 flux · support 2 · Habitat, Barracks, Gun Turret, Flux Pump | 250 ore, 62 flux · Camp, 1 tower · 8 Skitters · Organised, from 5:00 | 1,225 vs 932 | ● Favourable | 16 seeds: 14–2 · patient 14–2 |
| Third (you hold Cinder Step and Tallow Drift) | 1,100 ore, 200 flux · support 3 · 10 Engineers · Habitat, 2 Barracks, 2 Gun Turrets, Flux Pump | 250 ore, 62 flux · Camp, 1 tower · 6 Skitters · Organised, from 5:00 | 2,075 vs 852 | ● Favourable | 32 seeds: 28–4 · patient 29–3 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Two fords. Watch both, or put a turret on the one you can't watch." |
| `hubDown` | Varga | "Junction's ours. Anything they hold south of here just lost its supply." |

- **Debrief, win:** Varga: "Junction's open. Any landing next door to Pale Ford now has two systems' worth of
  supply behind it."
- **Debrief, loss:** Varga: "They held the fords. Next time we cross at both, at once."

### 6.6 Wren Hold (relief)

- **System:** `wren`. **Map:** `yard`. **Enemy:** Thornkin besiegers, Scattered, Siege doctrine: a fixed kit of
  a Hive Heart, a Brood Nest and 8 Skitters with a bank of 300, growing with the Bloom like any Thornkin force.
- **Seats:** you (start 0), besiegers (start 2), Wren militia (start 1): Forge, `easy`, Command Yard, Habitat,
  Barracks, 2 Gun Turrets, 6 Riflemen on hold, 8 Engineers.
- **Available** until the end of turn 6, from Cinder Step (or from Brink or Sunder Rock if you hold them). The
  first launch costs 1 Board favour, shown on the button.
- **A gentle opener.** The besiegers attack from 4:30. When the relief is one of your first two battles after the
  tutorial, they attack from 7:00 instead, and Strand's turrets and Riflemen take the first wave either way.
- **Briefing**
  - Strand: "Colonel Strand, Wren Hold garrison. Two months under siege. We have walls, one Barracks, and very
    little else."
  - Hale: "Wren Hold was written off last quarter. It is not on your list, Commander."
  - Varga: "It's on mine. North-east corner. Keep Strand's Command Yard standing."
- **Objectives:** Destroy every enemy structure. Bonus: Strand's Command Yard survives (Wren Hold joins at Garrison
  2 instead of 1; `client.keep` is the militia seat).

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| From Cinder Step alone, as your second battle (turn 2) | 700 ore · support 1 · 10 Engineers · Habitat · the Wren militia | 300 ore, 75 flux · Siege camp · 8 Skitters · Scattered, from 7:00 | 900 vs 770 | ● Favourable | 8–0 · patient 8–0 |
| The same as a later battle (turn 3 or 4) | 700 ore · support 1 · 10 Engineers · Habitat · the Wren militia | 300 ore, 75 flux · Siege camp · 8 Skitters · Scattered, from 4:30 | 900 vs 770 | ● Favourable | 8–0 · patient 8–0 |
| Late, Bloom 1 (turn 5 or 6), with all three western systems | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · the Wren militia | 400 ore, 100 flux · Siege camp · 10 Skitters, 1 Spitter · Scattered, from 4:30 | 1,175 vs 1,075 | ● Favourable | 8–0 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s (replaces `mil1`) | Strand | "Good to see Union colours. We'll hold our gate. You do the walking." |
| `baseHit`, militia seat | Strand | "They're at my wall. We'll manage a while. Don't take all day." |
| `hubDown` | Strand | "Two months. Then you turn up and it takes a morning." |

- **Debrief, win, Command Yard kept:** Strand: "Wren Hold stands, and it stands with you. My people will fight at
  Sunder Rock and at Brink." Hale: "Noted. The Board's support will reflect it."
- **Debrief, win, Command Yard lost:** Strand: "We lost the Yard and a lot of good people. What's left of us is
  yours, Commander."
- **Debrief, loss:** Strand: "We're still here. Barely. Come back soon, or don't bother."
- **If Wren Hold has fallen** (after turn 6) it is an ordinary Thornkin system: a Camp under an Organised
  commander, bank 300, no militia, no site. Measured from Cinder Step with the three western systems at Bloom 1
  (1,175 vs 1,300): 7–1 · patient 7–1. The relief itself at Bloom 1 from Cinder Step alone (900 vs 1,075): 8–0.

### 6.7 Sunder Rock

- **System:** `sunder`. **Map:** `rim`. **Enemy:** Thornkin, Camp, Scattered, Garrison.
- **Briefing**
  - Penn: "Sunder Rock. One big crater full of lava, and everything worth having sits on the rim."
  - Varga: "There's a Corps arsenal under the ash. And it is the back road to Rootfall, around Brink."
  - With the militia, Strand: "My people know this rock. We'll hold the north rim."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| From Wren Hold, with the three western systems | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · the Wren militia | 250 ore, 62 flux · Camp, 1 tower · 6 Skitters · Scattered, from 8:00 | 1,175 vs 852 | ● Favourable | 8–0 · patient 8–0 |
| Cut off (you hold Brink and Rootfall, not Wren Hold), Bloom 1 | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · 4 Riflemen | 125 ore, 31 flux · Outpost · Scattered, from 8:00 | 1,375 vs 156 | ● Favourable | 8–0 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Nothing walks across that crater. Pick a side to go around, and watch the other." |
| `time` 300 | Penn | "Heat shimmer on the far rim. No, that's them. They're on the move around the crater." |
| `hubDown` | Marrow | "*the hot stone. we were warm here. we were warm.*" |

- **Debrief, win:** Varga: "The arsenal's intact. An Armory goes up with every landing from now on. And we're on
  Rootfall's doorstep from the north."
- **Debrief, loss:** Penn: "We went one way round and they went the other. Next time we lock the door first."

### 6.8 Brink

- **System:** `brink`. **Map:** `yard`. **Enemy:** Thornkin, Stronghold, Organised, Garrison.
- Brink is where support is first felt. From Cinder Step alone the stand-in won 5 of 8. With the militia it won
  16 of 16, with a Reserve 8 of 8.
- **Briefing**
  - Varga: "Brink was the Corps' muster yard. There are rifle sections sealed in the bunkers under it. I want
    them back."
  - Penn: "This brood is organised. Proper patrols, two towers, a proper economy."
  - Varga: "Every road crosses the central plaza. Own the plaza and you own Brink."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| Thin: from Cinder Step alone (turn 2) | 700 ore · support 1 · 10 Engineers · Habitat | 400 ore, 100 flux · Stronghold, 2 towers · 6 Skitters, 2 Spitters · Organised, from 5:00 | 900 vs 1,540 | ●● Even | 4–4 · patient 4–4 |
| The same with the Reserve | 1,000 ore · support 1 · 10 Engineers · Habitat · 4 Riflemen, 2 Grenadiers | 400 ore, 100 flux · Stronghold, 2 towers · 6 Skitters, 2 Spitters · Organised, from 5:00 | 1,650 vs 1,540 | ● Favourable | 6–2 · patient 7–1 |
| From Cinder Step and Wren Hold, with the militia | 900 ore · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret · the Wren militia | 400 ore, 100 flux · Stronghold, 2 towers · 6 Skitters, 2 Spitters · Organised, from 5:00 | 1,350 vs 1,540 | ● Favourable | 8–0 · patient 8–0 |
| From Cinder Step alone, with all three western systems, Bloom 1 | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat | 500 ore, 125 flux · Stronghold, 2 towers · 8 Skitters, 3 Spitters · Organised, from 5:00 | 1,175 vs 1,845 | ●● Even | 7–1 · patient 7–1 |
| The same from Wren Hold as well, with the militia, Bloom 1 | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump · the Wren militia | 500 ore, 125 flux · Stronghold, 2 towers · 8 Skitters, 3 Spitters · Organised, from 5:00 | 1,625 vs 1,845 | ● Favourable | 8–0 · patient 8–0 |
| Cut off (you hold Wren Hold, Sunder Rock and Rootfall), Bloom 1 | 1,100 ore, 200 flux · support 3 · 10 Engineers · Habitat, 2 Barracks, 2 Gun Turrets, Flux Pump, Armory · the Wren militia | 200 ore, 50 flux · Camp, 1 tower · 4 Skitters · Scattered, from 8:00 | 2,250 vs 710 | ● Favourable | 8–0 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Canals on every edge. The plaza in the middle is the only road. Hold it." |
| `hubDown` | Varga | "Bunker doors are opening. Four Riflemen, slightly dusty, reporting for duty." |

- **Debrief, win:** Varga: "Brink is ours. Four Riflemen walk out with us at every landing from now on." Penn:
  "Rootfall's next door. You can see the nests glowing from here."
- **Debrief, loss:** Varga: "They out-produced us. We need another side to come at them from, or a Reserve."

### 6.9 The Narrows

- **System:** `narrows`. **Map:** `crossing`. **Enemy:** Thornkin, Fortress, Organised, Fortress doctrine.
- **Briefing**
  - Penn: "The Narrows. Six spine towers that I could count before they started shooting at me."
  - Varga: "This brood has had years. It sits behind its towers for eight minutes, then comes out all at once."
  - Varga: "Bring a Reserve, or cut it off first. There's a Corps depot under it worth having."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| From Pale Ford with the three western systems, Bloom 0 | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump | 550 ore, 137 flux · Fortress, 6 towers · 10 Skitters, 4 Spitters · Organised, from 8:00 | 1,625 vs 2,562 | ●● Even | 1–7 · patient 1–7 (1 unfinished) |
| The same at Bloom 1 | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump | 650 ore, 162 flux · Fortress, 6 towers · 12 Skitters, 5 Spitters · Organised, from 8:00 | 1,625 vs 2,867 | ●● Even | 0–8 · patient 2–6 |
| The same with a Reserve | 1,200 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump · 4 Riflemen, 2 Grenadiers | 650 ore, 162 flux · Fortress, 6 towers · 12 Skitters, 5 Spitters · Organised, from 8:00 | 2,375 vs 2,867 | ●● Even | 1–7 · patient 4–4 |
| The same with a Reserve and the Muster yard | 1,200 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Flux Pump · 8 Riflemen, 2 Grenadiers | 650 ore, 162 flux · Fortress, 6 towers · 12 Skitters, 5 Spitters · Organised, from 8:00 | 2,675 vs 2,867 | ● Favourable | 4–4 · patient 6–2 |
| Cut off (you hold Rootfall and Marrow Gate, not Pale Ford), Bloom 1 | 700 ore · support 1 · 10 Engineers · Habitat · 4 Riflemen | 275 ore, 68 flux · Stronghold, 4 towers · 4 Skitters, 2 Spitters · Scattered, from 8:00 | 1,100 vs 1,503 | ● Favourable | 6–2 · patient 7–1 (1 unfinished) |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Don't feed those towers one squad at a time. Build up. Go in together." |
| `sighted`, tag `tower` | Varga | "Spine towers outrange Riflemen. Bring Grenadiers or Walkers, in a group." |
| `hubDown` | Marrow | "*the deep place. the safe place. no safe place.*" |

- **Debrief, win:** Varga: "The Narrows are ours, towers and all. And the depot was sealed: a full Reserve
  company's kit, still in its crates."
- **Debrief, loss:** Varga: "I did mention the towers. We go around, or we come back with more."

### 6.10 Glass Verge

- **System:** `glass`. **Map:** `verge`. **Enemy:** Lumen Accord, Outpost, Organised, Enclave (Weapons I). The
  first assault on any Accord system starts the war: Board favour +1, and the Pact is gone for good.
- **Briefing**
  - Ilun: "You stand at the edge of the Lattice, short-lived. We have not fired on you. Consider what you begin."
  - Hale: "The Accord is sitting on a weapons archive. The Board would view its acquisition favourably."
  - Varga: "Their shields recharge if you stop hitting. So don't stop."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| First strike on the Accord: from Tallow Drift, with the three western systems | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat | 400 ore, 100 flux · Outpost · 1 Warden · Weapons I · Organised, from 7:00 | 1,175 vs 900 | ●● Even | 5–3 · patient 2–6 |
| The same with a Reserve | 1,000 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · 4 Riflemen, 2 Grenadiers | 400 ore, 100 flux · Outpost · 1 Warden · Weapons I · Organised, from 7:00 | 1,925 vs 900 | ● Favourable | 8–0 · patient 8–0 |
| From Tallow Drift and The Narrows, with the Muster yard | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump · 4 Riflemen | 400 ore, 100 flux · Outpost · 1 Warden · Weapons I · Organised, from 7:00 | 1,825 vs 900 | ● Favourable | 7–1 · patient 8–0 |
| Cut off (Chime Deep has fallen) | 1,100 ore, 200 flux · support 3 · 10 Engineers · Habitat, 2 Barracks, 2 Gun Turrets, Flux Pump · 4 Riflemen · Armor I | 200 ore, 50 flux · Outpost · Weapons I · Scattered, from 7:00 | 2,475 vs 450 | ● Favourable | 8–0 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Ilun | "So. The Loud choose noise." |
| `time` 200 | Varga | "Wide open flanks and no walls worth the name. Keep the army between them and the Engineers." |
| `hubDown` | Ilun | "A Beacon dims. We remember every one." |

- **Debrief, win:** Varga: "Their archive reads like a weapons manual written by a poet. Weapons I, for good."
  Penn: "They never came north of the lakes, Commander. Not once. Until we did."
- **Debrief, loss:** Ilun: "Go back to your ships. The offer is gone. The door is not yet a wall."

### 6.11 Lantern Shoal

- **System:** `shoal`. **Map:** `ford`. **Enemy:** Lumen Accord, Camp, Organised, Enclave. It can only be reached
  through Chime Deep, and Chime Deep's fall cuts it off, so it is always fought cut off: an easy battle that still
  costs its turn.
- **Briefing**
  - Penn: "Lantern Shoal. That's a Union foundry down there, with crystal growing through the roof."
  - Varga: "If the presses still work I can hand you two Walkers at every landing. And it is a door into
    Deepbriar."
  - Ilun: "We kept your machines from rusting. We did not expect thanks."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| Cut off, from Chime Deep, with both upgrades and the Muster yard | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · 4 Riflemen · Weapons I and Armor I | 200 ore, 50 flux · Outpost · Weapons I · Scattered, from 7:00 | 1,775 vs 450 | ● Favourable | 8–0 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Same river, two fords. Find out which one their Obelisk covers before you commit." |
| `hubDown` | Ilun | "The Shoal goes dark. You will find your machines in good order. We are not vandals." |

- **Debrief, win:** Varga: "Presses work. Two Walkers per landing. Somebody oiled them. Recently."
- **Debrief, loss:** Penn: "Their shields came back faster than we could chip them. We hit harder next time, all
  at once."

### 6.12 Rootfall

- **System:** `rootfall`. **Map:** `verge`. **Enemy:** Thornkin, Stronghold, Elite, Rush. Capturing it gives the
  `relay` beat and the relay choice, starts the Gathering and, if it is your first approach, Act III.
- Rootfall is the clearest case of pillar 1. From one side at Bloom 1 it is lost (0 wins of 8). From two sides it
  is won (12 of 16). One Bloom level later it is against you (2 of 16), and at Bloom 3 it wants a Reserve again
  (0 of 16 without one, 16 of 16 with one). The Bloom rows are run with 16 seeds because 8 seeds are noisy at
  Bloom 2 (6 of 8 on 2026-12-14, 3 of 8 on 2026-12-16). Figures of 2026-12-22 (9.3): the bank is 550 since then
  (650 before), because the faction balance pass had made the Thornkin stronger (16, 6 and 2 of 16 before it).
- **Briefing**
  - Penn: "Rootfall. This is where they come up. The ground is alive with them, and they come fast."
  - Hale: "There is a Board relay at Rootfall. Secure it. Do not access it."
  - Varga: "A relay that isn't on any chart I own. Hold the first four minutes. Then we go and look."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| North rush: from Brink alone, Bloom 0 (you hold Cinder Step, Brink) | 700 ore · support 1 · 10 Engineers · Habitat · 4 Riflemen | 550 ore, 137 flux · Stronghold, 1 tower · 12 Skitters, 3 Spitters · Elite, from 3:30 | 1,100 vs 2,042 | ●●● Hard | 1–7 · patient 1–7 |
| The same with the Reserve | 1,000 ore · support 1 · 10 Engineers · 2 Habitats · 8 Riflemen, 2 Grenadiers | 550 ore, 137 flux · Stronghold, 1 tower · 12 Skitters, 3 Spitters · Elite, from 3:30 | 1,950 vs 2,042 | ● Favourable | 8–0 · patient 8–0 |
| From Brink alone with the three western systems, Bloom 1 | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · 4 Riflemen | 650 ore, 162 flux · Stronghold, 1 tower · 14 Skitters, 4 Spitters · Elite, from 3:30 | 1,375 vs 2,347 | ●●● Hard | 0–8 · patient 0–8 |
| The same with a Reserve | 1,000 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, 2 Habitats · 8 Riflemen, 2 Grenadiers | 650 ore, 162 flux · Stronghold, 1 tower · 14 Skitters, 4 Spitters · Elite, from 3:30 | 2,225 vs 2,347 | ●● Even | 8–0 · patient 8–0 |
| Balanced: from Brink and Sunder Rock, Bloom 1 | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump, Armory · 4 Riflemen | 650 ore, 162 flux · Stronghold, 1 tower · 12 Skitters, 4 Spitters · Elite, from 3:30 | 2,000 vs 2,267 | ●● Even | 16 seeds: 12–4 · patient 12–4 |
| The same at Bloom 2 | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump, Armory · 4 Riflemen | 750 ore, 187 flux · Stronghold, 1 tower · 14 Skitters, 5 Spitters · Elite, from 3:30 | 2,000 vs 2,572 | ●● Even | 16 seeds: 2–14 · patient 2–14 |
| The same at Bloom 3 | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump, Armory · 4 Riflemen | 850 ore, 212 flux · Stronghold, 1 tower · 16 Skitters, 6 Spitters · Elite, from 3:30 | 2,000 vs 2,952 | ●● Even by the formula. Shown as ●●● Hard by override (9.3) | 16 seeds: 0–16 · patient 0–16 |
| The same at Bloom 3 with a Reserve | 1,200 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Flux Pump, Armory · 8 Riflemen, 2 Grenadiers | 850 ore, 212 flux · Stronghold, 1 tower · 16 Skitters, 6 Spitters · Elite, from 3:30 | 2,850 vs 2,952 | ● Favourable | 16 seeds: 15–1 · patient 16–0 |
| From the centre: from Marrow Gate alone, Bloom 2 | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat | 750 ore, 187 flux · Stronghold, 1 tower · 16 Skitters, 5 Spitters · Elite, from 3:30 | 1,175 vs 2,652 | ●●● Hard | 0–8 · patient 0–8 |
| The same with a Reserve | 1,000 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · 4 Riflemen, 2 Grenadiers | 750 ore, 187 flux · Stronghold, 1 tower · 16 Skitters, 5 Spitters · Elite, from 3:30 | 1,925 vs 2,652 | ●● Even | 4–4 · patient 4–4 |
| From Marrow Gate and Brink, Bloom 2 | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump · 4 Riflemen | 750 ore, 187 flux · Stronghold, 1 tower · 14 Skitters, 5 Spitters · Elite, from 3:30 | 1,825 vs 2,572 | ●● Even | 1–7 · patient 1–7 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Open flanks, no walls. They rush early. Riflemen and a turret, now." |
| `time` 480 | Marrow | "*burning below. burning above. where. where do we go.*" |
| `hubDown` | Varga | "Relay Six. It's still transmitting. Straight down. Into the Throat." |

- **Debrief, win** (the `relay` beat, then the choice)
  - Varga: "I'm in. These are firing logs. Project Wellspring: flux charges into the Throat to widen it, each one
    bigger than the last."
  - Varga: "Kettle Yard wasn't overrun. A charge surged under it. The swarm is running from the fire. Every Bloom
    is one more charge."
  - Hale: "You were told not to access it. Leave the relay running, Commander. The Board will be generous."
  - **Shut Relay Six.** "The Bloom stops. You keep the logs. Board favour −1." Varga: "Dark. I welded the breaker
    myself." Hale: "That will be remembered."
  - **Restore it as ordered.** "Board favour +1 and a Reserve company now. The Bloom runs on at half rate."
    Hale: "Sensible. A company is on its way down." Varga says nothing. Penn: "Chief? ... Chief."
- **Debrief, loss:** Penn: "Too many, too fast. We need a wall up before the four-minute mark."

### 6.13 Marrow Gate

- **System:** `gate`. **Map:** `rim`. **Enemy:** Thornkin, Fortress, Organised, Fortress doctrine. The Accord host
  may be called here. Capturing it removes the Gate brood from Deepbriar.
- Marrow Gate is the battle a Reserve or a second side is for. From one side without a Reserve it is Hard: 3 wins
  of 16 from The Narrows alone, 3 from Rootfall alone. A Reserve turns the one from Rootfall (8 of 8) but, since
  the worker rule of 2026-12-15, no longer the one from The Narrows (2 of 8, where it was 10 of 16: 9.3). The
  second side turns it: from Rootfall and The Narrows 14 of 16, and 8 of 8 with a Reserve as well. Under the Pact
  the host does that work (8 of 8 against 2 with the same kit and no host).
- The second side counts here because of the second road (4.4): the garrison comes out all at once at 8:00, so
  the forward base brings a column of 4 Riflemen and 2 Grenadiers in place of its Gun Turret. Before that rule
  two sides were won 5 times of 16 against 6 from one, and the card marked the worse of the two Even (9.3,
  exception 1). All seven rows were run with 16 seeds on 2026-12-14, the first and the third with 52 as well; on
  2026-12-16 the first, third and fifth with 16, the others with 8.
- **Briefing**
  - Varga: "Marrow Gate. The pass down to the Throat. As long as they hold it, its brood stands at Deepbriar too."
  - Penn: "Fortress brood. Six towers on the crater rim, and a lot of teeth behind them."
  - Varga: "If there's a battle worth a Reserve, this is it."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| From Rootfall alone (the northern systems held), Bloom 1 | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Armory, Habitat · 4 Riflemen | 1,000 ore, 250 flux · Fortress, 6 towers · 14 Skitters, 5 Spitters · Organised, from 8:00 | 1,550 vs 3,385 | ●●● Hard | 0–8 · patient 0–8 |
| The same with a Reserve | 1,000 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Armory, 2 Habitats · 8 Riflemen, 2 Grenadiers | 1,000 ore, 250 flux · Fortress, 6 towers · 14 Skitters, 5 Spitters · Organised, from 8:00 | 2,400 vs 3,385 | ●● Even | 0–8 · patient 7–1 |
| From Rootfall and The Narrows, Bloom 1 | 900 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Flux Pump, Armory · 8 Riflemen, 2 Grenadiers (the column and the Muster yard) | 1,000 ore, 250 flux · Fortress, 6 towers · 12 Skitters, 5 Spitters · Organised, from 8:00 | 2,450 vs 3,305 | ●● Even | 1–7 · patient 7–1 |
| The same with a Reserve | 1,200 ore, 200 flux · support 2 · 10 Engineers · 3 Habitats, Barracks, Flux Pump, Armory · 12 Riflemen, 4 Grenadiers | 1,000 ore, 250 flux · Fortress, 6 towers · 12 Skitters, 5 Spitters · Organised, from 8:00 | 3,300 vs 3,305 | ● Favourable | 5–3 · patient 8–0 |
| Centre: from The Narrows alone (the western systems held), Bloom 1 | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat | 1,000 ore, 250 flux · Fortress, 6 towers · 14 Skitters, 5 Spitters · Organised, from 8:00 | 1,175 vs 3,385 | ●●●● Desperate | 16 seeds: 0–16 · patient 1–15 |
| The same with a Reserve | 1,000 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · 4 Riflemen, 2 Grenadiers | 1,000 ore, 250 flux · Fortress, 6 towers · 14 Skitters, 5 Spitters · Organised, from 8:00 | 1,925 vs 3,385 | ●● Even | 16 seeds: 0–16 · patient 4–12 |
| Pact: from Rootfall and the corridor, the host called, Bloom 1 | 900 ore · support 2 · 10 Engineers · 2 Habitats, Barracks, Armory · 8 Riflemen, 2 Grenadiers · the Accord host | 1,000 ore, 250 flux · Fortress, 6 towers · 14 Skitters, 5 Spitters · Organised, from 8:00 | 2,175 vs 3,385 | ● Favourable | 6–2 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Towers on the rim cover both roads. Pick one road and break it properly." |
| `hubDown` | Marrow | "*the gate. open. they are on the throat-road. old one. old one. they come.*" |

- **Debrief, win:** Varga: "The Gate is ours. Deepbriar fights alone now." Penn: "I can see the Throat from the
  pass. It's bigger than the charts say. A lot bigger."
- **Debrief, loss:** Varga: "That fortress needs more than we brought. More support, a Reserve, or friends."

### 6.14 Chime Deep

- **System:** `chime`. **Map:** `winds`. **Enemy:** Lumen Accord, Stronghold, Elite, Enclave (Weapons I and
  Armor I).
- **Briefing**
  - Ilun: "This is the Ninth Facet. A thousand years of thought stand here. You come to break it for a recipe."
  - Hale: "Their core holds armour science decades ahead of ours. Acquire it."
  - Varga: "Biggest ground we've fought on. They're patient and shielded. Expand early."

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| From Glass Verge and Marrow Gate, with the Muster yard | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump · 4 Riflemen · Weapons I | 550 ore, 137 flux · Stronghold, 2 towers · 3 Wardens, 1 Lancer · Weapons I and Armor I · Elite, from 7:00 | 2,025 vs 2,312 | ●● Even | 16 seeds: 5–11 · patient 7–9 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Four corners and a lot of ground. Take a second base early. They won't move before seven minutes." |
| `time` 400 | Penn | "Lancers with the column. Their beams eat armour, so keep the Walkers behind the Riflemen." |
| `structuresLeft` 3 (replaces `last3`) | Ilun | "You will have what you came for. It will not be worth what you paid." |
| `hubDown` | Ilun | "The Ninth Facet falls silent. I remain. I will watch what you do at the Throat." |

- **Debrief, win:** Varga: "Armor I, for good. And with the Core gone, the other Accord systems are cut off." Penn:
  "It used to sing, on the long-range. It's quiet now."
- **Debrief, loss:** Ilun: "Leave. We will not follow you."

### 6.15 Deepbriar (the finale)

- **System:** `deepbriar`. **Map:** `throat`. **Enemy:** Thornkin, Citadel, Apex, Garrison. One enemy commander.
  The Accord host may be called here, at start 1.
- **Its kit moves with three things you can see on the map:** the Gate brood (2 Thrashers, 6 Skitters, 3 Spitters
  while the Thornkin hold Marrow Gate and no host is called), the Gathering (50 ore and 1 Thrasher per turn after
  Rootfall, at most 3), and the Bloom.
- **Briefing**
  - Varga: "Deepbriar. The Throat. Whatever the swarm answers to is rooted under that crater."
  - Penn: "Citadel brood on the far rim." With the Gate brood: "And the Gate's brood is down there with it."
  - Hale: "Secure the Throat, Commander. Everything else has been a rehearsal."
  - With `relay: 'shut'`, Varga: "For the record, I know what he wants it for. So do you."

Stand-in figures measured again on 2026-12-22 after Deep Tier M2 (the Apex commander plays Hard without the Thornkin
Hard doctrine; 9.3).

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| North rush (you hold Cinder Step, Brink, Rootfall), Bloom 1, Gate brood | 700 ore · support 1 · 10 Engineers · Habitat · 4 Riflemen | 900 ore, 225 flux · Citadel, 4 towers · 18 Skitters, 8 Spitters, 2 Thrashers · Apex, from 5:00 | 1,100 vs 4,345 | ●●●● Desperate | 0–8 · patient 0–8 |
| One door: Rootfall alone (the northern systems held), Bloom 1, Gate brood | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Armory, Habitat · 4 Riflemen | 900 ore, 225 flux · Citadel, 4 towers · 18 Skitters, 8 Spitters, 2 Thrashers · Apex, from 5:00 | 1,550 vs 4,345 | ●●●● Desperate | 0–8 · patient 0–8 |
| The same with a Reserve | 1,000 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Armory, 2 Habitats · 8 Riflemen, 2 Grenadiers | 900 ore, 225 flux · Citadel, 4 towers · 18 Skitters, 8 Spitters, 2 Thrashers · Apex, from 5:00 | 2,400 vs 4,345 | ●●● Hard | 4–4 · patient 3–5 |
| Two doors: Rootfall and Marrow Gate, Bloom 1, no Gathering | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump, Armory · 4 Riflemen | 900 ore, 225 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters · Apex, from 5:00 | 2,000 vs 3,125 | ●● Even | 32 seeds: 31–1 · patient 31–1 |
| The same after 1 turn of the Gathering | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump, Armory · 4 Riflemen | 950 ore, 237 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters, 1 Thrasher · Apex, from 5:00 | 2,000 vs 3,412 | ●● Even | 32 seeds: 21–11 · patient 21–11 |
| The same after 2 turns | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump, Armory · 4 Riflemen | 1,000 ore, 250 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters, 2 Thrashers · Apex, from 5:00 | 2,000 vs 3,700 | ●●● Hard | 32 seeds: 16–16 (1 unfinished) · patient 16–16 (1 unfinished) |
| The same after 3 turns (the cap) | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Flux Pump, Armory · 4 Riflemen | 1,050 ore, 262 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters, 3 Thrashers · Apex, from 5:00 | 2,000 vs 4,062 | ●●● Hard | 32 seeds: 5–27 · patient 4–28 (1 unfinished) |
| Two doors with a Reserve, no Gathering | 1,200 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Flux Pump, Armory · 8 Riflemen, 2 Grenadiers | 900 ore, 225 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters · Apex, from 5:00 | 2,850 vs 3,125 | ● Favourable | 16 seeds: 9–7 · patient 11–5 |
| The same after 1 turn of the Gathering | 1,200 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Flux Pump, Armory · 8 Riflemen, 2 Grenadiers | 950 ore, 237 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters, 1 Thrasher · Apex, from 5:00 | 2,850 vs 3,412 | ●● Even | 16 seeds: 16–0 · patient 12–4 |
| The same after 2 turns | 1,200 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Flux Pump, Armory · 8 Riflemen, 2 Grenadiers | 1,000 ore, 250 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters, 2 Thrashers · Apex, from 5:00 | 2,850 vs 3,700 | ●● Even | 32 seeds: 28–4 · patient 23–9 |
| The same after 3 turns (the cap) | 1,200 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Flux Pump, Armory · 8 Riflemen, 2 Grenadiers | 1,050 ore, 262 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters, 3 Thrashers · Apex, from 5:00 | 2,850 vs 4,062 | ●● Even | 32 seeds: 22–10 (1 unfinished) · patient 24–8 (1 unfinished) |
| Two doors with relief instead of a Reserve, after 3 turns (the cap) | 1,200 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Flux Pump, Armory · 8 Riflemen, 2 Grenadiers | 1,050 ore, 262 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters, 3 Thrashers · Elite, from 5:00 | 2,850 vs 4,062 | ●● Even | 16 seeds: 9–7 · patient 12–4 |
| Pact: Rootfall and the corridor, the host called (it holds the Gate brood off), Bloom 1 | 900 ore · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Armory · 4 Riflemen · the Accord host | 900 ore, 225 flux · Citadel, 4 towers · 12 Skitters, 5 Spitters · Apex, from 5:00 | 1,725 vs 3,205 | ●● Even | 6–2 · patient 6–2 |
| The same after 2 turns of the Gathering | 900 ore · support 2 · 10 Engineers · Habitat, Barracks, Gun Turret, Armory · 4 Riflemen · the Accord host | 1,000 ore, 250 flux · Citadel, 4 towers · 12 Skitters, 5 Spitters, 2 Thrashers · Apex, from 5:00 | 1,725 vs 3,855 | ●● Even | 4–4 · patient 5–3 |
| The same with a Reserve, no Gathering | 1,200 ore · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Armory · 8 Riflemen, 2 Grenadiers · the Accord host | 900 ore, 225 flux · Citadel, 4 towers · 12 Skitters, 5 Spitters · Apex, from 5:00 | 2,575 vs 3,205 | ● Favourable | 4–4 · patient 7–1 |
| Pact with Marrow Gate taken as well, the host called | 1,100 ore · support 3 · 10 Engineers · Habitat, 2 Barracks, 2 Gun Turrets, Armory · 4 Riflemen · the Accord host | 900 ore, 225 flux · Citadel, 4 towers · 10 Skitters, 5 Spitters · Apex, from 5:00 | 2,175 vs 3,125 | ● Favourable | 7–1 · patient 8–0 |
| War: Rootfall and Lantern Shoal, both upgrades, Walkers, Bloom 2, 1 turn of the Gathering, Gate brood | 900 ore, 200 flux · support 2 · 10 Engineers · 2 Habitats, Barracks, Gun Turret, Flux Pump, Armory · 4 Riflemen, 2 Walkers · Weapons I and Armor I | 1,050 ore, 262 flux · Citadel, 4 towers · 20 Skitters, 9 Spitters, 3 Thrashers · Apex, from 5:00 | 2,950 vs 4,937 | ●● Even | 5–3 · patient 5–3 |
| Without Rootfall: from Marrow Gate alone, Bloom 2 | 700 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat | 1,000 ore, 250 flux · Citadel, 4 towers · 14 Skitters, 6 Spitters · Apex, from 5:00 | 1,175 vs 3,510 | ●●●● Desperate | 0–8 · patient 0–8 |
| The same with a Reserve | 1,000 ore, 200 flux · support 1 · 10 Engineers · Flux Pump, Habitat · 4 Riflemen, 2 Grenadiers | 1,000 ore, 250 flux · Citadel, 4 towers · 14 Skitters, 6 Spitters · Apex, from 5:00 | 1,925 vs 3,510 | ●● Even | 4–4 · patient 4–4 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s | Varga | "Don't look at the crater too long. Second base early. This one is a siege." |
| `time` 330 | Marrow | "*you again. warm ones. you bring the fire with you.*" |
| `structuresLeft` 6 | Marrow | "*we only wanted the door. the door home. you are standing in it.*" |
| `hubDown` | Marrow | "*the old one falls. listen. listen. it is not us who burn the deep.*" |

- **Debrief, win**
  - Varga: "It's over. The Throat is ours."
  - With `relay: 'shut'`, Varga: "Relay Six is still dark. Hale's shuttle is already on its way down."
  - With `relay: 'restored'`, Varga: "Relay Six is still firing. I can hear it from here."
  - Rootfall never taken, Varga: "Commander. There are Union charge casings in the crater. Hundreds. Old ones and
    new ones."
  - Marrow: "*the door is yours. warm ones. what will you do with it.*"
  - Then the decision (2.6) and the epilogue (2.7).
- **Debrief, loss:** Varga: "We pull out. They are still gathering down there, so it will not be easier next
  turn. We need another door, a Reserve, or friends." Hale: "Regrettable. The Board expects better."

### 6.16 Defences and retaking a lost system

A defence is fought on the map of the system that is struck, with your Garrison base (4.9) against the landing
camp at the opposite start.

- **Briefing** (the names and numbers are filled in)
  - Penn: "Landing pods inbound on (system)! Strength (S). They attack three minutes after they touch down."
  - Varga, Garrison 0: "All we have there is a Command Yard and a Habitat. Build fast."
  - Varga, Garrison 1 or more: "The garrison's turrets will buy you time. Use it."
- **Objectives:** Destroy the landing camp (every enemy structure).

| Variant | You bring | The camp | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| Cinder Step, Garrison 1, strength 2 (you also hold Tallow Drift) | 700 ore, 200 flux · support 1 · 10 Engineers · Habitat, Barracks, 2 Gun Turrets, Flux Pump | 400 ore, 100 flux · Landing camp · 8 Skitters, 4 Spitters · Organised, from 3:00 | 1,525 vs 1,495 | ● Favourable | 8–0 · patient 8–0 |
| The same at Garrison 0 | 700 ore, 200 flux · support 1 · 10 Engineers · Habitat, Flux Pump | 400 ore, 100 flux · Landing camp · 8 Skitters, 4 Spitters · Organised, from 3:00 | 1,175 vs 1,495 | ●● Even | 6–2 · patient 6–2 |
| Tallow Drift, Garrison 0, strength 1, held alone | 400 ore, 200 flux · support 1 · Habitat, Flux Pump | 250 ore, 62 flux · Landing camp · 4 Skitters, 2 Spitters · Organised, from 3:00 | 775 vs 947 | ● Favourable by the formula. Shown as ●●●● Desperate by override (9.3) | 0–8 · patient 0–8 |
| The same against strength 2 | 400 ore, 200 flux · support 1 · Habitat, Flux Pump | 400 ore, 100 flux · Landing camp · 8 Skitters, 4 Spitters · Organised, from 3:00 | 775 vs 1,495 | ●●● Hard by the formula. Shown as ●●●● Desperate by override (9.3) | 0–8 · patient 0–8 |
| Pale Ford, Garrison 1, strength 3 (you also hold Tallow Drift) | 600 ore, 200 flux · support 2 · Habitat, Barracks, 2 Gun Turrets, Flux Pump | 550 ore, 137 flux · Landing camp · 12 Skitters, 6 Spitters · Organised, from 3:00 | 1,325 vs 2,042 | ●●● Hard | 1–7 · patient 1–7 |
| The same at Garrison 0 | 600 ore, 200 flux · support 2 · Habitat, Flux Pump | 550 ore, 137 flux · Landing camp · 12 Skitters, 6 Spitters · Organised, from 3:00 | 975 vs 2,042 | ●●●● Desperate | 0–8 · patient 0–8 |
| Brink, Garrison 1, strength 3, with the northern and western systems | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Barracks, 2 Gun Turrets, Flux Pump, Armory · 4 Riflemen | 550 ore, 137 flux · Landing camp · 12 Skitters, 6 Spitters · Organised, from 3:00 | 2,100 vs 2,042 | ● Favourable | 8–0 · patient 8–0 |
| The same at Garrison 0 | 900 ore, 200 flux · support 2 · 10 Engineers · Habitat, Flux Pump, Armory · 4 Riflemen | 550 ore, 137 flux · Landing camp · 12 Skitters, 6 Spitters · Organised, from 3:00 | 1,750 vs 2,042 | ● Favourable | 8–0 · patient 8–0 |
| Tallow Drift, Garrison 1, Accord strike (Should list) | 1,100 ore, 200 flux · support 3 · 10 Engineers · Habitat, Barracks, 2 Gun Turrets, Flux Pump | 400 ore, 100 flux · Landing camp · 2 Wardens, 1 Lancer · Organised, from 4:00 | 1,925 vs 1,225 | ● Favourable | 8–0 · patient 8–0 |

| Trigger | Speaker | Line |
|---|---|---|
| `start` 5 s, Thornkin | Varga | "They attack from three minutes and they don't stop. Hold first. Then go and burn the camp." |
| `start` 5 s, Accord | Ilun | "You taught us this. We learn quickly." |
| `start` 12 s, Accord | Varga | "Accord landing. They take four minutes to form up. Use every one of them." |
| `time` 360 | Varga | "Their camp keeps feeding the attack. It won't end until you end it." |
| `hubDown` | Varga | "Camp's down. The strike is over." |

- **Debrief, win:** Varga: "(System) holds, and their strike force is gone. They'll need time before they try
  again."
- **Debrief, loss:** Varga: "(System) is gone. They are digging a proper camp there. Taking it back will be a
  real fight."

**Retaking a lost system.** A system taken from you is a Camp under an Organised commander with its table bank.
It is an ordinary assault with the system's own briefing and one situational line (Varga: "We held this once. We
know the ground."). A strike cannot take a system before the end of turn 5 (4.9), so the usual retake is at
Bloom 1 or later. The Bloom 0 rows can only happen to a commander who took Rootfall in the first four turns.

| Variant | You bring | They have | Strength | Marks | Stand-in |
|---|---|---|---|---|---|
| Cinder Step, lost, from Anchor alone with nothing else held, Bloom 1 | 400 ore · support 1 | 250 ore, 62 flux · Camp, 1 tower · 10 Skitters, 1 Spitter · Organised, from 5:00 | 400 vs 1,112 | ●● Even by the formula. Shown as ●●●● Desperate by override (9.3) | 0–8 · patient 0–8 |
| The same with relief (the Reserve kit, Command one step down) | 700 ore · support 1 · Habitat · 4 Riflemen, 2 Grenadiers | 250 ore, 62 flux · Camp, 1 tower · 10 Skitters, 1 Spitter · Scattered, from 8:00 | 1,250 vs 1,112 | ● Favourable | 8–0 · patient 8–0 |
| From Anchor alone, with Tallow Drift held, Bloom 1 | 400 ore, 200 flux · support 1 · Flux Pump | 250 ore, 62 flux · Camp, 1 tower · 10 Skitters, 1 Spitter · Organised, from 5:00 | 675 vs 1,112 | ●● Even by the formula. Shown as ●●● Hard by override (9.3) | 32 seeds: 1–31 · patient 1–31 |
| The same with a Reserve | 700 ore, 200 flux · support 1 · Flux Pump, Habitat · 4 Riflemen, 2 Grenadiers | 250 ore, 62 flux · Camp, 1 tower · 10 Skitters, 1 Spitter · Organised, from 5:00 | 1,525 vs 1,112 | ● Favourable | 32 seeds: 19–13 · patient 19–13 |
| From Anchor and Pale Ford (you also hold Tallow Drift), Bloom 1 | 800 ore, 200 flux · support 3 · Habitat, 2 Barracks, 2 Gun Turrets, Flux Pump | 250 ore, 62 flux · Camp, 1 tower · 8 Skitters, 1 Spitter · Organised, from 5:00 | 1,675 vs 1,032 | ● Favourable | 5–3 · patient 5–3 |
| Bloom 0: from Anchor alone with nothing else held | 400 ore · support 1 | 150 ore, 37 flux · Camp, 1 tower · 8 Skitters · Organised, from 5:00 | 400 vs 807 | ●● Even | 4–4 · patient 4–4 |
| Bloom 0: the same with relief | 700 ore · support 1 · Habitat · 4 Riflemen, 2 Grenadiers | 150 ore, 37 flux · Camp, 1 tower · 8 Skitters · Scattered, from 8:00 | 1,250 vs 807 | ● Favourable | 8–0 · patient 8–0 |
| Bloom 0: from Anchor and Pale Ford (you also hold Tallow Drift) | 800 ore, 200 flux · support 3 · Habitat, 2 Barracks, 2 Gun Turrets, Flux Pump | 150 ore, 37 flux · Camp, 1 tower · 6 Skitters · Organised, from 5:00 | 1,675 vs 727 | ● Favourable | 6–2 · patient 6–2 |

The Bloom 1 rows were run with `campaignsim case` (for example `case cinder --lost cinder --hold tallow --bloom 1
--both --seeds 8`). Tallow Drift lost and retaken from Anchor alone at Bloom 1 (400 vs 970) was 7–1: with a
400-ore kit one Bloom level or two Skitters decide the battle (9.3).

### 6.17 Star-map text

**Status lines** of the situation report. They are generated from what the last enemy phase did, most important
first, and at most two are shown beside the turn's beat (8.3). The rest stays visible as arrows and badges on the
map.

| Event | Speaker | Template |
|---|---|---|
| Strike announced | Penn | "Pods launching from (source), heading for (target). Strength (S). As it stands, (target) will (hold / fall)." |
| Strike held without you | Varga | "(Target) held. The garrison is down to (g)." |
| Strike took a system | Varga | "We lost (target). (What it cost: site, systems cut off.) They are building a camp there." |
| Strike cancelled | Penn | "The strike on (target) never launched. (Source) had other problems." |
| Strike skipped after a defence | Penn | "No pods this time. We broke their strike force at (system)." |
| System cut off | Varga | "(System) is cut off. Half strength now, and nothing reaches it. It will not surrender, but it will not hurt us." |
| One of yours cut off | Varga | "(System) is cut off from Anchor. No support from it, and nothing for it, until we reopen the lane." |
| Bloom pip, one turn before a level | Penn | "The nests are getting louder again. Next turn, I think." |
| Bloom level | Penn | "Bloom (n). Every nest in the Reach just grew. Strikes will be stronger too." |
| Bloom stopped / slowed | Varga | "No new growth anywhere since Rootfall." / "Growth has slowed since Rootfall. Not stopped." |
| The Gathering | Penn | "Deepbriar is filling up. One more Thrasher on the rim since yesterday. (n) of 3." |
| Wren Hold, one turn left | Strand | "Wren Hold. We can give you one more turn. After that there is nothing to relieve." |
| The Board's dispatch | Hale | "The Board is sending (n) Reserve companies." / "The Board has no assets to spare for you at present." |
| Relief available | Hale or Varga | The lines of 6.1 |
| Nothing happened | Varga | "Quiet turn. I don't trust it." |

**Story beats** (2.5). Each is a short scene of at most four lines, shown once. A report carries at most one.

| Beat | Lines |
|---|---|
| `kettle` | The tutorial's win debrief (6.2). Then, on the star map for the first time, Varga: "Three systems in reach. The marks under each are my guess at the odds. Tallow Drift is the gentle one. Start there." |
| `drinking` | Penn: "Commander, they weren't guarding that nest. They were curled round the vents. They're not hunting us. They're *drinking*." Marrow, in the static: "*warm. below is burning. warm here.*" Varga: "Did the static just talk?" |
| `wren_call` | Strand: "This is Colonel Strand, Wren Hold garrison. We have held for two months. We cannot hold much longer." Hale: "Wren Hold was written off last quarter. Do not divert assets. The Board supports commanders who follow the plan." Varga: "He means the Reserve companies. Go north and he sends fewer. It is one lane from Cinder Step. I'm only saying." The map marks Wren Hold: "falls after turn 6". The Reserve and favour pips appear. |
| `strike1` | The strike line above, then Varga: "A Garrison of (S) holds it without us. Less, and it falls. We can post a Reserve, fortify, defend it ourselves, or hit (source) first." Marrow: "*warm-place. take the warm-place back.*" Garrison pips appear. |
| `contact` | Ilun: "Loud ones. I am Ilun, Speaker of the Ninth Facet. You pour fire into a wound and call it a well. Look." Penn: "It sent an image. Canisters with Union stencils, falling into a crater. Hundreds." Hale: "Fabricated. Accord propaganda. Proceed." Varga: "She wants something. She'll name it soon." |
| `bloom1` | Penn: "Every nest in the Reach just got louder. More of them coming up, everywhere at once." Varga: "It starts at Rootfall, every fourth turn by my count. Take Rootfall and it stops." The Bloom track appears. |
| `offer` | Ilun: "Give back the flux fields of Tallow Drift, and the Lattice will stand beside you once, where you choose, and open its roads to you." Hale: "Any arrangement with the Accord would be viewed very poorly." Varga: "Her offer won't outlast our first step onto the approaches." The Pact card opens (4.13). The Accord's stance appears. |
| `act2` | Card: "Act II: The Widening". Hale: "Good progress. Your objective is now the Throat at Deepbriar. Secure it before the swarm outgrows us." Then the Board's dispatch line. |
| `wren_fallen` | Strand: "Wren Hold to any Union vessel. They are through the wall. It was an honour. Strand out." Hale: "Regrettable." |
| `pact` | Ilun: "It is done. The fields return to the Lattice. Call once, and we will come." Hale: "You have ceded a Union asset to a foreign power. This will be reviewed." Varga: "I'll miss the flux. I won't miss having them at our backs." |
| `war` | Ilun: "Then the Loud are what we feared. We will not be gentle twice." Hale: "Excellent initiative, Commander." |
| `relay` | The Rootfall debrief and the choice (6.12). |
| `act3` | Card: "Act III: The Throat". Marrow: "*we hear you on the stone above. warm ones. we cannot go back down. it burns.*" Penn: "They've stopped spreading. They're all heading one way. Down. To Deepbriar." Then the Board's dispatch line. |

The opening card (2.1) carries the title of Act I. There is no separate Act I card.

---

## 7. Tutorial: "Kettle Yard"

The tutorial is turn 0 of every new campaign and can be replayed from the campaign menu. It takes about 8 to 10
minutes, cannot be lost in practice, and teaches the controls that exist today plus one small addition, the group
bar (7.2). Control names below are the real ones: building is a two-key sequence (**B** for Build, then the
structure's key).

### 7.1 Setup

```js
{ seed: 1, map: 'kettle',
  players: [
    { name: playerName(), faction: 'forge', team: 0, color: COLORS[0], ai: null },
    { name: 'Gallery nest', faction: 'thorn', team: 1, color: COLORS[1], ai: null } ],
  scenario: {
    seats: [
      { start: 0, ore: 300, flux: 0, workers: 4, gather: false },
      { start: 1, ore: 0, flux: 0, workers: 0, pre: ['t_supply', 't_den'], units: [['t_skitter', 3, 'hold']] } ],
    client: { kind: 'tutorial', sys: 'anchor', turn: 0, seat: 0, reveal: [[54, 54, 9]] } } }
```

- Your Command Yard is centred on tile (10, 10) and the nest's Hive Heart on (54, 54). The canal's one bridge is
  around tile (32, 32).
- The nest has no computer player, no workers and no ore. It never builds, trains or attacks. Its three Skitters
  hold their ground and only fight what comes into range. So **nothing can hurt the player before the Defend
  step**, and the build steps have no time pressure even though the simulation runs.
- The only hostile action is one scripted wave (step 14), sent with the `spawn` system command.
- The enemy base disc is marked explored at the start (`reveal`), so the last steps can point at it.
- There is no separate briefing screen. Step 0 is the briefing.

### 7.2 Presentation

- **Tutorial panel, desktop:** top centre under the top bar, at most 520 px wide: Varga's portrait, a step title,
  one or two sentences, one control line, a row of progress dots, and the buttons **Skip step** and **Skip
  tutorial**.
- **Tutorial panel, touch:** one line (step title and the control line) with a chevron that expands it, docked at
  the bottom left above the command card. The radio line stays at the top, so the two never stack.
- **Nothing important is covered.** If the current highlight (a DOM element or a map ring) would lie under the
  panel, the panel moves to the opposite side for that step. The e2e check walks every step at a phone size and
  fails on an overlap.
- **Control line:** the mouse-and-keyboard text by default. The touch text when `matchMedia('(pointer: coarse)')`
  matches.
- **Highlights:** a pulsing outline on a DOM element (a resource counter, `#minimap`, a command-card button found
  by its hotkey, `#boxBtn`, a group chip), or a pulsing ring drawn on the map at a tile, with an arrow at the
  screen edge when that tile is off screen.
- **Pacing:** steps 0 and 18 pause the simulation until Continue. Every other step runs live at normal speed.
- **Steps complete on state, not on order.** The controller evaluates the current step's test about four times a
  second. A step whose test is already true when it is entered completes after 1.5 s with "Already done. Good."
  So a player who runs ahead is never stuck.
- **Skip step** appears after 20 s on steps that teach a skill and build nothing (1 to 5, 12, 13, 15, 16). **Skip
  tutorial** asks for confirmation, ends the battle, and opens the star map as if it had been won.
- **Resume.** The step index is saved with the battle (5.6), so a closed tab resumes at the same step.

**Two small additions to the game's controls,** needed because the existing ones cannot be taught safely:

- **Group bar.** Ctrl+1 to Ctrl+8 switch tabs in desktop browsers. The game calls `preventDefault` on them, but
  whether a page is allowed to win differs by browser and platform (to be checked per browser in milestone 2),
  and when it loses, "Ctrl+number saves a group" throws the player out of the game tab. Touch has no way to save
  a group at all. So the tutorial must not teach Ctrl+number. The HUD gains four **group chips** (1 to 4) beside
  the selection panel. Tapping an empty chip saves the current selection. Tapping a filled chip selects that group (twice: centres on it). Pressing and holding a
  filled chip replaces it with the current selection. On the keyboard, **Shift+number** already adds the selection
  to a group, which on an empty group is the same as saving it, and the plain number recalls it. The tutorial
  teaches Shift+1 and 1, or the chip on touch. Ctrl+number keeps working where the browser allows it.
- **Minimap as a target.** With Attack (or Move) armed, a click or tap on the minimap gives the target point. On
  touch this is the only practical way to attack-move across the map.

### 7.3 Step context

Tests are pure functions of a context object, so a headless bot can drive the whole tutorial in a test.

```
ctx.game, ctx.pl = game.players[0]
ctx.sel          entities currently selected (from GameUI.sel)
ctx.cam          tile at the centre of the view
ctx.groups       control groups (GameUI.groups)
ctx.used         input flags set by play.js: pan, minimap, group1recall
ctx.mark         scratch values the step stored when it was entered (ids, ticks, tiles)
home             (10, 10), the Command Yard's centre tile
mine(t)          live entities of type t owned by seat 0 (structures only when finished)
placed(t)        live structures of type t owned by seat 0, finished or not
queued(t)        units of type t in the production queues of seat 0
sel(t)           ctx.sel filtered to live entities of type t owned by seat 0
ord(e)           e.orders && e.orders[0] ? e.orders[0].k : null
dist(a, b)       max(|a.tx - b.tx|, |a.ty - b.ty|), in tiles
army             live units of seat 0 that are not Engineers
```

### 7.4 Steps

Each step asks for one action and has one completion test that matches its text. Build steps complete when the
structure is **placed**, so the player is never left waiting on a progress bar with nothing to do.

| # | Title | Instruction. Mouse and keyboard / touch | Done when | Highlight | On enter |
|---|---|---|---|---|---|
| 0 | Welcome | Varga: "Commander, welcome to Kettle Yard. What's left of it. Hale wants flux flowing by the end of the week, and Penn says there's a nest across the canal. Let's get the lights on." | Continue pressed | none | simulation paused |
| 1 | Look around | "Move the view away from the Command Yard." Arrow keys, or push the pointer against a screen edge, or drag with the middle button / drag with one finger | `dist(ctx.cam, home) >= 10` | none | |
| 2 | The minimap | "The minimap shows the whole yard. Click it to jump there. Then jump back to the Command Yard." Click / tap the minimap | `ctx.used.minimap && dist(ctx.cam, home) <= 8` | `#minimap`, then a map ring at `home` | |
| 3 | Select | "Select an Engineer." Left-click it / tap it | `sel('f_worker').length >= 1` | ring on the nearest Engineer | |
| 4 | Select several | "Select all four Engineers." Drag a box around them / tap **Select** in the top bar, then drag a box | `sel('f_worker').length >= min(4, mine('f_worker').length)` | ring around the Engineers; `#boxBtn` on touch | |
| 5 | Mine ore | "Ore pays for everything. Send the Engineers to an ore node. They carry it back to the Command Yard." Right-click an ore node / tap an ore node | at least 3 Engineers have `ord(e) === 'gather'` and `ctx.pl.stats.ore > 0` | the ore nodes, then `#resOre` after the first delivery | |
| 6 | More Engineers | "More Engineers, more ore. Select the Command Yard and train two." Click the Yard, press **E** twice / tap the Yard, tap the Engineer button twice | `mine('f_worker').length + queued('f_worker') >= 6` | the Command Yard, then the card button **E** | when done, a tip: "With the Yard selected, right-click an ore node. New Engineers will go straight to work." |
| 7 | Supply | "Every unit uses supply (top bar: used / limit). A Habitat adds 10. Build one." Select an Engineer, press **B**, then **S**, and click the marked spot / tap an Engineer, tap Build, tap Habitat, tap the marked spot | `placed('f_supply').length >= 1` | `#resSupply`, then card buttons **B** and **S**, then a map ring at `findPlacement(game, 0, 'f_supply', 10, 10)` | |
| 8 | A flux pump | "That steaming crack is a flux vent. A Flux Pump on a vent turns it into flux, which pays for advanced units and research. Build one on the glowing vent." Engineer, **B**, **F**, click the vent / the same with taps | `placed('f_extract').length >= 1` | the nearest vent, then card button **F** | |
| 9 | Barracks | "Soldiers come from a Barracks. It needs a finished Habitat." Engineer, **B**, then **B**, click the marked spot / Engineer, Build, Barracks, tap the marked spot | `placed('f_barracks').length >= 1` | card buttons, then a map ring at a free spot | while the Habitat is unfinished the panel adds "The Habitat is almost done." |
| 10 | Pump crew | "A pump needs a crew. Send three Engineers into it." Select three Engineers, right-click the pump / select three, tap the pump | `ctx.pl.stats.flux > 0` | the pump, then `#resFlux` | |
| 11 | Riflemen | "Train four Riflemen. They can shoot ground and air." Select the Barracks, press **R** four times / tap the Barracks, tap the Rifleman button four times | `mine('f_rifle').length + queued('f_rifle') >= 4` | the Barracks, card button **R** | at the first Rifleman, a tip: "Right-click the ground with the Barracks selected to set where new soldiers gather." |
| 12 | Select a whole squad | "Select every Rifleman at once." Double-click a Rifleman / tap **Select**, then drag a box around them | `sel('f_rifle').length >= 2` and no Engineer is selected | ring around the Riflemen | waits for 2 Riflemen |
| 13 | Save the squad | "Save them as group 1, so one key brings them back." Press **Shift+1**, click empty ground, then press **1** / tap group chip **1**, tap empty ground, tap chip **1** again | `ctx.groups[1]` holds at least 2 live Riflemen and `ctx.used.group1recall` | group chip 1 | |
| 14 | Defend | Penn: "Movement at the bridge! Small swarm, heading for the yard." "Right-click the ground to move your Riflemen between the bridge and the Command Yard. They fire at anything in range." / "Tap the ground to move them there." | the wave was applied (`game.tick > mark.tick + 2`) and no live unit of seat 1 has `id >= mark.fromId` | map ring at (26, 26), a minimap ping | when 4 Riflemen are alive or 45 s have passed: `mark.fromId = game.nextId`, `mark.tick = game.tick`, then `session.system({ t: 'spawn', seat: 1, type: 't_skitter', n: 4, tx: 38, ty: 38, amove: [10, 10] })` |
| 15 | Repair | Only if a structure of yours is damaged: "Engineers repair. Select one, press **R**, then click the damaged building." / tap an Engineer, tap Repair, tap the building | that structure is at full hit points, or 30 s have passed | the damaged structure | skipped when nothing is damaged |
| 16 | Attack-move | "Attack-move fights everything on the way. Send your army to the nest across the bridge." Press **1**, press **A**, click the nest on the map or the minimap / tap chip **1**, tap Attack, tap the nest on the minimap. When `army` has fewer than 3 units the text adds: "Train more Riflemen first: you have fewer than three." | at least 3 units of `army` have `ord(e) === 'amove'` | card button **A**, then the nest on the minimap and a map ring at (54, 54) | |
| 17 | Destroy the nest | "Destroy every enemy structure. That is how every battle is won. Keep training Riflemen while you fight." | `game.over && game.winner === 0` | a ring on each remaining enemy structure | at 1 structure left, Penn: "Almost clean!" |
| 18 | Debrief | The win debrief of section 6.2 | Continue pressed | none | sets the `kettle` flag and opens the star map at turn 1 |

- The wave appears on the nest's side of the bridge, at (38, 38), so it always comes over the bridge towards the
  yard, wherever the player's army is. A player who has already crossed meets it on the way.
- **Running ahead.** If `game.over` arrives before step 17 (the player razed the nest early), the tutorial jumps
  to step 18 with the line "You skipped ahead. Fine by me." Every skill whose step was not completed is added to
  the tips of 7.6 so it is still taught in the first battles.
- Grenadiers, the Armory, research, Walkers, Hawks and turrets are not in the tutorial. They are taught by tips in
  the first battles (7.6), so the tutorial stays short.

### 7.5 Failsafes

Checked once a second by the tutorial controller. Each sends a system command, so resumed battles stay identical.

| Situation | Action |
|---|---|
| The current step needs a purchase, `ctx.pl.ore` is below its cost, and for 15 s no Engineer has had a `gather` or `return` order | `grant` the shortfall. Varga: "Quartermaster's loan. Don't tell anyone." |
| You have no Engineer, none is queued, and less than 50 ore | `spawn` 2 `f_worker` at `home`. Varga: "Two more Engineers off the shuttle. Look after these ones." |
| From step 14 on: `army` has fewer than 3 units, the Barracks queue is empty and you have less than 100 ore | `grant` 150 ore at once. Varga: "Rebuild. Bring more friends this time." |
| The Barracks or the last Habitat is destroyed | The matching build step becomes current again |
| The Command Yard is destroyed (needs several minutes of neglect: the wave is 4 Skitters against 1,500 hit points). The simulation does not end the game here, because a Habitat or Barracks still stands | The controller ends the session itself, shows "Let's call that a drill. Again." and restarts the tutorial |

### 7.6 Tips in the first battles

Tips are short lines in their own slot under the radio panel (5.5), shown in the first two campaign battles after
the tutorial. Each is shown once per **profile**: the list of seen tips lives under its own key, `rift.profile.v1`,
not in the campaign save, so starting a new campaign does not replay them. They are always readable in the comms
log. The speaker is Varga unless noted.

| Id | Trigger | Tip |
|---|---|---|
| `supply` | supply used is within 1 of the limit and the limit is below 200 | "Supply blocked. Build a Habitat. Plan one ahead whenever you add a Barracks." |
| `idle` | an Engineer has had no order for 10 s | "Idle Engineer. Press F1 to find it, then send it to mine." (touch: "Idle Engineer. Tap it and send it to mine.") |
| `noflux` | 3:00 passed and you have no Flux Pump | "No flux yet. Grenadiers, Walkers and research all need it." |
| `armory` | first Armory finished, or the battle starts with one | "The Armory unlocks Grenadiers, good against swarms, and Weapons and Armor research." |
| `foundry` | first Foundry finished | "Walkers hit armour hard. They can't shoot air." |
| `alert` | an `attacked` event off screen | "Press Space to jump to the latest alert." (touch: "Tap the alert at the top to jump there.") |
| `towers` | first enemy tower sighted | "Towers outrange a lone unit. Gather a group, then go in together." |
| `turret` | you have a Barracks, no Gun Turret, and the enemy's first attack is 90 s away | "A Gun Turret by the Command Yard buys time. Build, then T." |
| `repair` | a structure of yours is damaged and an Engineer is idle (always shown if step 15 was skipped) | "Engineers repair. Right-click a damaged building or Walker." |
| `amove` | only if step 16 was skipped: your army is selected and has a plain move order towards the enemy | "Attack-move (A) fights everything on the way. A plain move walks past it." |
| `touch` | touch device, battle start | "Use the Select button to drag a box, and the Attack button to attack-move. The minimap takes orders too." |
| `groups` | battle start, if step 13 was skipped | "Shift+1 saves a group. Press 1 to select it again, twice to jump to it." (touch: "Tap a group chip to save your selection.") |
| `air` | enemy flyer sighted (Penn) | "Flyers! Riflemen, Hawks and Gun Turrets shoot air." |
| `double` | a unit selected while a structure of yours is under attack | "Double-click a unit to select every unit of that type on screen." |

---

## 8. Interface

Everything works with a mouse and with touch. Nothing depends on hover, tap targets are at least 44 px, and all
campaign screens are DOM sections like the existing ones in `public/index.html`. The star map itself is one canvas.

### 8.1 Entry and flow

```
Home ─ Campaign ─┬─ New campaign ─ opening card ─ tutorial (step 0 is its briefing)
                 ├─ Continue ─ wherever the save's phase says (a battle in progress resumes, 5.6)
                 └─ Replay tutorial · Comms setting · Difficulty · Reset progress

Star map:  report (a panel over the map) ─ orders (target card) ─ briefing ─ battle ─ debrief ─ enemy phase ─ next turn
```

- The home screen gets a **Campaign** button above Skirmish. With a save it reads "Continue campaign: turn 5".
- **Before the first click** a new player picks a difficulty on one card (three buttons, Standard highlighted, 4.18),
  then reads one card of two sentences (2.1) and Varga's welcome in step 0. There is no separate act card and no
  tutorial briefing screen.
- **Campaign menu:** Continue; New campaign (asks for confirmation when a save exists); Replay tutorial (does not
  touch the save); Comms: All / Story only / Off; Difficulty: Easy / Standard / Hard (4.18; shown while a
  campaign is in progress, locked during a battle); Reset progress (confirmation). The star map's orders panel
  names the level, with a button to this menu.
- **Save:** written after every change of the campaign state (4.16), and the battle result is written in `onEnd`
  **before** the debrief is drawn, so closing the tab on the debrief cannot undo a result.
- **Between battles there are three screens, not five:** the debrief, the star map (the enemy phase and the next
  report both play on it as panels), and the briefing.

### 8.2 Star map screen

```
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Turn 5 · Act II    Bloom ●○○○ level 1    Reserves ■□    Board ●●○    Accord: Neutral   [Log] [≡]│
├─────────────────────────────────────────────────────────────────┬─────────────────────────────┤
│                                                                 │ BRINK · Muster yard         │
│      star map canvas: systems, lanes, strike arrows,            │ FAVOURABLE ●○○○             │
│      cut-off badges                                             │ You 1,650 vs Them 1,850     │
│                                                                 │ + …                         │
│                                                                 │ − …                         │
│                                                                 │ [Why?]                      │
│                                                                 │ [Commit Reserve]   [LAUNCH] │
├─────────────────────────────────────────────────────────────────┴─────────────────────────────┤
│ Varga: "Pale Ford will fall this turn unless we do something about it."        [Stand by]     │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Layout.** Desktop: the map on the left and the card as a side panel 360 px wide. Narrow or touch screens: the
  card is a bottom sheet of at most 55 percent of the height with its commit button always visible, and **the map
  redraws in the space above the sheet**, scaled and centred so that the selected system, its neighbours and any
  strike arrow touching them stay in view.
- **Systems.** A disc of 22 px radius (the touch target is 44 px) at its position from section 3.2, scaled to the
  canvas with a 6 percent margin. Inside: the site icon. Below: the name. Around it:
  - a ring in the owner's colour: you steel blue `#5aa0e6`, Thornkin amber `#d9862b`, Accord teal `#3fc9b8`,
    independent grey `#9a9a9a`;
  - enemy systems, first line: **threat marks** (1 to 4) when the system is a legal target, otherwise fort pips;
  - enemy systems, second line: **strength in ore**, with the ore icon. Exact next to your supplied systems,
    a range elsewhere ("2,500–3,000"), as section 3.4 says;
  - your systems: Garrison pips (0 to 3);
  - badges: a broken chain (cut off), a clock with the turns left (Wren Hold), a star (capital), a door
    (Rootfall, Marrow Gate, Lantern Shoal), and on Deepbriar the Gathering's count (0 to 3) once it has begun.
- **Lanes.** A supplied lane between two systems of one owner is a solid line in the owner's colour with dots
  moving outward from the capital. Under the Pact the corridor through Accord space is drawn dashed in your
  colour. Other lanes are thin grey lines. The moving dots are the only animation and stop when the tab is hidden.
- **Strikes** are dashed arrows from source to target, labelled with the strength and "will hold" or "will fall".
  The label updates at once when a Reserve is posted.
- **Legal targets** pulse. On turn 1 only Tallow Drift pulses strongly, with Varga's "start here" line in the
  footer; the other two legal targets pulse faintly. Systems that are not legal targets can still be opened, with
  the reason shown in place of the commit button ("Not next to a supplied system of yours").
- **Header.** An element appears on the turn its rule is introduced (4.2), with a one-line pulse explanation, and
  not before: Turn and act from turn 1; Reserve pips and Board favour pips from turn 2; the Bloom track (4 pips
  and the level, or "stopped") from the turn the Bloom first rises; the Accord's stance from the `offer` beat (or
  from the first assault on the Accord). **Every header element can be tapped** for one plain sentence about what
  it is. The comms log and the menu are always there.
- **Footer.** One advisor line about the most urgent matter, and the Stand by button.
- **Input.** Tap or click a system to open its card. Tap the map background to close it. On desktop, arrow keys
  move between linked systems, Enter launches and Esc closes. Drag does nothing: the map always fits the screen.

**The target card** has the content of section 4.14, top to bottom: the title line; the verdict line (threat word
and marks, "You … vs Them …", and the enemy's fort level, tower count and first-attack time); at most three pro
lines (green, "+") and three con lines (red, "−"); the "If you lose" line; a **Why?** row that expands the two
itemised kit columns; toggles (Commit Reserve, Call the Accord host, Accept relief); the commit button. The commit
button reads LAUNCH for an assault, RELIEVE, DEFEND, or FORTIFY (+2 Garrison). For one of your own systems the card
also offers **Post a Reserve** when that is legal. Launching asks for confirmation when it starts the war with
the Accord, and the relief of Wren Hold shows its favour cost on the button ("RELIEVE · Board favour −1").

**The Pact offer** is a card of the same kind: what you gain, what you pay (section 4.13), and the buttons Sign the
Pact and Not now.

### 8.3 Situation report and enemy phase

- **Situation report:** a panel over the map at the start of each turn, not a modal: the map stays visible and
  usable behind it. At most one story beat (speaker portraits, up to four lines) and at most two status lines.
  Each line highlights its system on the map. One button: Orders, which only collapses the panel.
- Status lines that do not fit are not lost: their arrows and badges are on the map, and the footer advisor line
  cycles through them.
- **Enemy phase:** after the debrief the map plays the phase of section 4.11 as two or three steps of about 1.2 s
  each (an arrow flies and a system changes colour; a chain breaks; a Bloom pip fills), with a caption line per
  step. A tap skips to the end. Then the next situation report opens.

### 8.4 Briefing

- Header: act, turn, operation and system ("Act II · Turn 5 · Assault on Brink"), over the 96 px map preview that
  the skirmish screen already draws.
- Two or three speaker lines (portrait, name, text) and the objectives. Nothing else by default.
- **Intel ▸** is a collapsed row that opens the same content as the target card, read-only, for a player who
  wants to check the numbers again.
- Buttons: **Begin** and **Back to the map** (allowed until Begin; the operation is not spent).

### 8.5 In-battle messages

- **Radio panel, desktop:** on the left above the minimap, at most 360 px wide: portrait (40 px), the speaker's
  name in the speaker's colour, the text. It never covers the command card, the selection panel or the minimap.
- **Radio panel, touch:** `event` lines are a one-line ticker under the top bar. A **`story` line is a two-line
  card** that stays until it is tapped or 12 s have passed, so a player busy with a fight still sees the story.
- **Non-blocking:** the panel takes pointer events only on its own dismiss and log buttons. Everything else passes
  through to the game.
- **Queue and priority:** section 5.5. Story lines are never dropped. Tips have their own slot. Comms set to
  *Story only* hides `tip` and `event` lines. *Off* hides all.
- **Comms log:** the Log button in the top bar (key **L**) opens the last 30 lines of this battle and its briefing.
- **Objectives:** a small line under the clock ("Destroy every enemy structure", plus the bonus objective if there
  is one). There is no countdown of any kind.
- **Sound:** a short synthesized blip per speaker family in `audio.js`: Forge click, Thornkin wet chirp, Accord
  chime, Board two-tone.
- **Pause menu:** in a campaign battle Surrender is labelled **Withdraw** ("Concede this battle. The turn is
  spent.") and Quit reads **Save and exit** ("The battle resumes where you left it."). There is no way to leave a
  battle and start it again fresh.

### 8.6 Debrief

- A banner: Victory or Defeat. Then the speaker lines, the objectives with ticks, and the generated result lines
  ("Brink is yours: 4 Riflemen at every battle", "Rootfall is in reach").
- A story beat when one is due. At Rootfall the two relay buttons (2.6), each with its line of consequences. After
  the finale the decision buttons of section 2.6.
- **Comms recap:** a collapsed row listing the story lines of this battle, for a player who missed them in the
  fight.
- The existing results table, collapsed behind "Battle statistics".
- One button: Continue (to the enemy phase).
- **Epilogue:** four panels shown one at a time with Continue, then the closing card and the record with the medal.

### 8.7 Portraits and icons

No image files, in line with the game's procedural art. `portraits.js` draws each portrait once into a 64 px
canvas and caches it: a rounded frame in the speaker's colour, a silhouette (helmet, flight cap, collar, officer's
cap, a mass of tendrils, a crystal head), a glyph and a faint scanline. Site icons (flux drop, ore block, mast,
shield, anvil, rifle, crate, book, gear, sprout, gate, crystal, crater) and the threat mark are drawn the same way
at 24 px. Animated frames for Old Marrow and Ilun are on the Should list.

---

## 9. Balance plan

### 9.1 Method

The existing balance method stays: computer players fight each other headless, and numbers in data files are
tuned from the results. For the campaign the commander's seat is played by a **stand-in**: a Normal Forge computer
player given the commander's kit. The stand-in is a proxy, not a human. It plays faster than a new player and
worse than a good one. It shows direction and relative difficulty, which is what the threat marks and the tuning
targets need.

`scripts/campaignsim.mjs` (in the style of `scripts/aimatch.mjs`, not part of CI). The `case` command is part of
milestone 1, the others of milestone 6. The file's header lists every option:

```
node scripts/campaignsim.mjs case   <system> [--hold a,b,c] [--lost a,b] [--bloom n] [--gather n] [--reserve]
                                    [--host] [--relief] [--defend --garrison g --strike s] [--patient | --both]
                                    [--seeds 8]
node scripts/campaignsim.mjs policy <north|centre|pact|war|rush|all> [--seeds 6] [--json out.json]
node scripts/campaignsim.mjs odds   [row filter] [--seeds 8] [--cache games.jsonl] [--battles out.json] [--emit]
```

- A case builds the state, calls `buildBattle`, replaces seat 0's `ai: null` with `'normal'`, and runs the game to
  the end or to 35 game minutes (unfinished counts as not won).
- **Two profiles.** The default stand-in attacks as soon as its own thresholds allow, and against a fortress it
  often throws its army at the towers. The **patient** profile (`aiTune: { first: enemy first attack + 2:00 }`)
  holds until the enemy has come out. A case is judged by the better of the two, because a human can choose.
- A policy plays a whole campaign with the rule engine, choosing operations by a fixed script and deciding each
  battle by simulation, and prints the route, turns, defeats and final kit.
- `odds` measures the variant rows of section 6 and the extra levers of 9.3 (93 battles) with both profiles,
  prints each row's band beside its marks and checks the targets of 9.2. With `--battles` it measures every battle
  the policies met instead. `--emit` prints `overrides.js` entries. With `--cache` every game is kept in a file
  under its row and a fingerprint of the battle's two kits, so after a change to a rule or a table only the
  battles it touched are played again.
- **Bands.** Wins of the better profile, scaled to 6 games: 4.5 or more Favourable, 2.5 or more Even, 0.5 or more
  Hard, less Desperate. On 8 seeds that is 6 to 8 wins, 4 or 5, 1 to 3, and 0.
- **Two stand-ins** (`STANDS` in campaignsim, `--stand`). The **full** stand-in is the one above: every figure of
  9.3 is the full stand-in on Hard. The **casual** stand-in is the same Normal player with `aiTune { period: 30,
  prodUp: 65, workUp: 65, retreat: false }` (4.18): a decision every 1.5 s instead of 0.5 s, army structures and
  the hub busy about two thirds of the time, one unit queued at a time, and no retreat (no unit micro). It stands
  for a person who clicks slowly and does not babysit production. It plays the same opening and the same attack
  moves, so it is still not a person: it never scouts, and it never learns. It has both profiles, and is judged
  by the better one like the full stand-in. The levels Standard and Easy are measured with it (9.5), on Easy
  with its automatic workers but at the game speed of the simulation (the ¾ start speed of Easy gives a person
  a third more time per game second, which the stand-in does not model: a margin on top).
- **Levels.** `--level easy|standard|hard` sets the difficulty of every battle (Hard by default). `odds --levels`
  measures the 24 rows of `LEVEL_ROWS` (the main roads from turn 1 to each door of the finale, and two defences)
  against `LEVEL_TARGETS` (9.2).

**Where the numbers in this document come from.** Since 2026-12-14 every stand-in figure is a result of
`campaignsim` on the shipped rules and maps: the 93 rows of `odds` with 8 seeds and both profiles (1,488 games),
19 of them again with 16 seeds, four with 32 and two with 52, and 30 whole campaigns with `policy`. On 2026-12-16
the 93 rows were run again on the current simulation (8 seeds, 20 rows with 16) and the three finishing policies
too; 9.3 says which figures carry that run. The second
road at Marrow Gate (4.4) was added after that run. The four battles it changes were measured again with 16 seeds,
and the war policy was played again. The first two revisions of this document were written from a scratch model
beside a scratch copy of the simulation (154 runs of 6 seeds, 924 games), which is not in the repository. Section
9.3 calls that the first measurement. Its figures were in wins of 6. Where one of them did not hold, 9.3 and 9.4
say so.

### 9.2 Targets

| What | Target for the stand-in (better profile) |
|---|---|
| The two gentle turn-1 targets | 6 of 6 |
| Pale Ford on turn 1 | 3 or 4 of 6: a real risk, clearly marked |
| A Camp or better from one side, and the same from two or three sides | at least 3 wins of 6 apart |
| Cut off against in supply, same approach | cut off wins at least 5 of 6 |
| A Reserve committed to a battle marked Hard | at least 3 wins of 6 better |
| Each Bloom level at Rootfall | visibly worse, and winnable again with a Reserve |
| The rusher's finale (one door, Gate brood present) | 0 or 1 of 6 |
| The finale with two doors and no Reserve, by turns of the Gathering | from 5 of 6 down to 1 of 6 |
| The finale at the Gathering's cap with a Reserve or with relief | about 3 of 6: never hopeless |
| Defence in person at Garrison 1 or more behind a full kit | at least 5 of 6 |
| Defence in person at Garrison 0 with a thin kit | 0 or 1 of 6, and marked Desperate |
| Retaking a lost system from one side, and with relief | 1 or 2 of 6, and at least 5 of 6 |
| The threat marks | the stand-in's band or the next one in at least 95 percent of measured cases |
| Three whole-campaign policies (north, Pact, war) | each finishes, by different final doors (milestone 6) |

These are the targets of **Hard**, for the full stand-in. The levels of 4.18 have their own, for the casual
stand-in on the 24 rows of `LEVEL_ROWS` (better profile, scaled to 6; checked by `odds --levels`):

| Level | Target for the casual stand-in |
|---|---|
| Easy | every row about 5 of 6 or better (4.5), the finale included; whole campaigns finish |
| Standard | it wins most battles: 3 of 6 or better on at least 18 of the 20 rows before the finale, and none below 0.5 (the Hard band). The finale with two doors is a real fight: 2 to 4.5 of 6 at every count of the Gathering. Whole campaigns finish |
| Hard | not a target: the casual stand-in's figures on Hard are kept as the reason for the levels (9.5) |

### 9.3 What has been measured

First measured on 2026-12-14 with `campaignsim` on the shipped rules and maps (9.1), measured again on 2026-12-16
(all 93 rows, 8 seeds, both profiles; 20 rows again with 16) after three changes to the simulation that every
battle feels (workers walk through their own structures, structures can be salvaged, and workers step out of a
structure they finish), and **measured and retuned on 2026-12-22** after two more: the Hard computer player got unit
tactics (the Apex commander plays Hard, so the finale on Hard fights them), and the faction balance pass gave
Skitters, Spitters and Thrashers armour (`docs/BALANCE.md`), which made every Thornkin battle harder for the Forge
stand-in. On the old tables that run (all 93 rows on 8 seeds, the rows a target hangs on with 16 or 32) found the
two-door finale at 10, 2, 1 and 2 of 16 by turns of the Gathering, Rootfall from two sides at 6, 1 and 1 of 8 by
Bloom, and Pale Ford on turn 1 back at 8 of 16; Standard's finale fell to 1 of 16 once the Gathering had started
(9.5), and the war road stalled at Chime Deep (1 and 2 of 8, of 8 with a Reserve 6). Three numbers were changed
(table below): **the Citadel has no standing Thrashers** (4.6; the Gathering still adds one per turn on Hard),
**Rootfall's bank is 550** (650) and **Chime Deep's bank is 550** (700). Two measured overrides were added (4.8). The lever
tables and the verdict below carry the 2026-12-22 figures, and so do the stand-in columns of section 6. The three
exceptions keep the history of their runs. All of it is the full stand-in on **Hard** (4.18); the levels Standard
and Easy and the casual stand-in are in 9.5. Figures are wins of 8 with the better profile; "of 16" and "of 32"
mark the rows run with more seeds because a decision hangs on them.

**Deep Tier M2 (2026-12-22, `BALANCE.md` 9).** Hard's close-range tactics changed again: every melee unit takes only
targets it can catch, and Hard Thornkin got a doctrine of their own (no Skitters, hurt Spitters stepping out of
reach, melee keeping pace with the army; since the M2 completeness pass only against enemy melee units, which the
Forge stand-in hardly fields, and the mix alone already breaks the ladder, below). The Apex commander plays Hard,
and with the doctrine the Hard finale fell
far below its ladder: the two-door finale was 5, 4, 1 and 0 of 32 by turns of the Gathering (27, 20, 14 and 1
before), and 4 of 16 with a Reserve at the cap. Of 8, on the ladder's four rows and the first Reserve row: the
doctrine's mix alone gave 4, 2, 1, 0 and 4; pacing alone 6, 4, 1, 1, 7; Spitters stepping out alone 8, 4, 3, 1,
4; the melee rule alone 8, 6, 4, 3, 5; the M2 code before the doctrine 8, 5, 3, 1, 5. A slower Apex did not bring
it back (production 75 % and 60 % of the time: 1, 2, 0, 0 and 2, 0, 1, 0; a decision every 0.75 s or 1 s: 2, 2,
1, 0 and 1, 0, 0, 0), nor did the Classic mix with the rest of the doctrine (6, 3, 0, 0). So **the Apex commander
plays Hard without the Thornkin doctrine** (`aiTune { fxHard: false }`, 4.7). Chapter 1 stays as it was tuned; the
melee rule, which every Hard player now uses, is the only change the finale sees. All 20 Deepbriar rows were
measured again (8 seeds, 16 or 32 where 6.15 says so), and the three whole-campaign policies (3 seeds each) played
exactly as in the table below. No other battle has a Hard commander. The casual stand-in's Hard rows of 9.5 that
meet the Apex were measured again too (9.5, after its first table): still nearly nothing won, as before. The points
that carry the design:

| Lever | Measured (wins of 8, or of 16 or 32 where it says so) |
|---|---|
| **Sides** (support and feeding together) | Brink from one side 4, from two with the militia 8. Rootfall at Bloom 1 from one side 0, from two 12 of 16. Pale Ford on turn 1: 18 of 32, after one western neighbour 12 and 14 of 16, after both 29 of 32. Cinder Step retaken at Bloom 1 from Anchor alone 0, from three sides 5. Marrow Gate: from Rootfall 0, from Rootfall and The Narrows 7 |
| **A Reserve** | Brink thin 4 → 7. Rootfall from one side 0 → 8 (Bloom 1) and 1 → 8 (Bloom 0). Rootfall at Bloom 3 from two sides 0 → 16 of 16. Rootfall from Marrow Gate at Bloom 2: 0 → 4. The Narrows 2 → 4. Marrow Gate: from Rootfall 0 → 7, from both 7 → 8, from The Narrows 1 → 4 of 16. Glass Verge 5 → 8. Chime Deep 7 → 14 of 16. The one-door finale 0 → 4. The two-door finale after two turns of the Gathering 16 → 28 of 32, at its cap 5 → 24 of 32 (since M2; before, 14 of 32 → 14 of 16 and 1 of 32 → 12 of 16) |
| **The Bloom** | Rootfall from two sides, of 16: Bloom 1: 12. Bloom 2: 2. Bloom 3: 0. Cinder Step retaken from Anchor alone: Bloom 0: 4. Bloom 1: 0 |
| **Cut off** | The Narrows 2 → 7. Tallow Drift, Sunder Rock, Brink, Glass Verge, Lantern Shoal: 8 |
| **The Gate brood** | The finale from Rootfall alone 0 (3 with a Reserve). With Marrow Gate taken 27 of 32 |
| **The Gathering** | Two-door finale after 0, 1, 2 and 3 turns, of 32: 31, 21, 16, 5 since M2 (27, 20, 14, 1 before; with the Citadel's two Thrashers, of 16: 10, 2, 1, 2; on 2026-12-16: 11, 6, 3, 6). With a Reserve: 11 and 16 of 16, 28 and 24 of 32 (before, of 16: 11, 16, 14, 12). With relief at the cap 12 of 16 |
| **The militia** | Brink with it 8 (one side without it 4). Sunder Rock 8 |
| **The host** | Marrow Gate 8 (1 with the same kit and no host). The Pact finale from Rootfall and the corridor 8, 4 after 2 turns of the Gathering, 7 with a Reserve |
| **The second door** | Marrow Gate 27 of 32. The Pact host 8. Lantern Shoal with Accord technology (the war finale, with the Gate brood present) 5. No second door 0. No Rootfall 0 (5 with a Reserve, 2 with the host) |
| **Sites** | The Narrows with a Reserve 4, and 6 with the Muster yard as well. Cinder Step retaken at Bloom 1: 0, and 1 of 32 with the flux fields behind you. A defence at Garrison 0: 6 with the ore world behind it, 8 with the Muster yard, 0 with neither |
| **Command** | Western Outposts under Scattered commanders 8. The same ground as a Camp under an Organised commander, from one side: Tallow Drift 7, Cinder Step 4 at Bloom 0 and 0 at Bloom 1. Relief, which lowers Command one step and brings the Reserve kit: 8 |
| **Defence** (camp attacks from 3:00) | Garrison 1 against strength 2 or 3 behind a full kit: 8. Behind a thin one: 1. Garrison 0 with the ore world or the Muster yard behind it: 6 and 8. Garrison 0 elsewhere: 0. An Accord strike at Garrison 1: 8 |

**The targets of 9.2 against the measurement**

| Target | Measured (2026-12-22) | Met |
|---|---|---|
| The two gentle turn-1 targets: 6 of 6 | 8 of 8 each | Yes |
| Pale Ford on turn 1: 3 or 4 of 6 | 18 of 32 (3.4 of 6) | Yes, again: the balance pass brought it back from 12 of 16 (2026-12-16) with no number changed |
| One side against two or three: at least 3 of 6 apart | Pale Ford 18 and 29 of 32 (3.4 and 5.4 of 6). Brink 4 and 8 of 8 (3 and 6). Rootfall 0 and 12 of 16. Cinder Step retaken at Bloom 1: 0 and 5. Marrow Gate 0 and 7 | **Partly**: all but Pale Ford (2.1 apart). Its second side still loses 3 of 32 with 2,075 against 852, and with the first turn inside 3 or 4 of 6 the target needs the second side to win every game |
| Cut off: at least 5 of 6 | 7 or 8 of 8 in all six rows | Yes |
| A Reserve on a battle marked Hard: at least 3 of 6 better | Rootfall 1 → 8 and 0 → 8. Marrow Gate from Rootfall 0 → 7. Since M2, the finale at the Gathering's cap 5 → 24 of 32 (0.9 → 4.5 of 6); after two turns 16 → 28 of 32 (3.0 → 5.25 of 6) | **Nearly**: the finale after two turns is 2.25 better, 0.75 short (2.6 before M2; a heavier Gathering met it and broke the ladder, table below). Marrow Gate from The Narrows (marked Desperate, so not named by the target) goes 1 → 4 of 16: one band, not three wins |
| Each Bloom level at Rootfall visibly worse, and winnable again with a Reserve | 12, 2 and 0 of 16. With a Reserve at Bloom 3: 16 of 16 | Yes |
| The rusher's finale: 0 or 1 of 6 | 0 of 8 from the north rush and from one door | Yes |
| The two-door finale without a Reserve, by turns of the Gathering: from 5 of 6 down to 1 of 6 | Since M2 31, 21, 16 and 5 of 32, which is 5.8, 3.9, 3.0 and 0.9 of 6 | **Yes** (27, 20, 14 and 1 of 32 before M2; it was 4.1, 2.25, 1.1 and 2.25 on 2026-12-16, and 3.75, 0.75, 0.4 and 0.75 before the retune) |
| The finale at the cap with a Reserve or with relief: about 3 of 6 | 24 of 32 and 12 of 16 (4.5 of 6) | At least 3, as the tool asks; still easier than "about 3": exception 2 |
| Defence at Garrison 1 or more behind a full kit: at least 5 of 6 | 8 of 8 in three rows | Yes |
| Defence at Garrison 0 with a thin kit: 0 or 1 of 6, and marked Desperate | 0 of 8 in three rows, all marked Desperate (two by override) | Yes |
| Retaking from one side 1 or 2 of 6, with relief at least 5 of 6 | Cinder Step at Bloom 1: 0 of 8 from Anchor with nothing else held, 1 of 32 with Tallow Drift held, 8 with relief | **Partly**: with Tallow Drift held it is 0.2 of 6 (3 of 16 on 2026-12-16); the card now says Hard by override (exception 3) |
| The threat marks: the stand-in's band or the next one in 95 percent | 93 of 93 rows (two of them by the overrides added on 2026-12-22) | Yes |
| Three whole-campaign policies finish by different final doors | North 3 of 3 (Marrow Gate), Pact 3 of 3 (the host), War 2 of 3 (Lantern Shoal; the third reached Lantern Shoal on turn 30), 3 seeds each | **Partly**: the war road is slower (table below) |

On the figures above `campaignsim odds` prints three rows as outside their target: the second side at Pale Ford, the
finale with a Reserve after two turns of the Gathering, and retaking with Tallow Drift held. On 8 seeds alone a few
more rows sit one win past a band edge (the retake with a Reserve, 3 of 8, read 19 of 32 on more seeds). The tool's rows and targets follow exceptions 2 and 3: it
asks of the finale at the cap with a Reserve or with relief only that it is at least 3 of 6, and it measures
retaking at Bloom 1 (rows 6.16j to 6.16n; the Bloom 0 battles are 6.16o to 6.16q).

**The three exceptions**

1. **A second side did not show at Marrow Gate, and does since the second road.** With the forward base of
   every other battle, the patient stand-in won 6 of 16 from Rootfall alone and 5 of 16 from Rootfall and The
   Narrows (23 and 10 of 52), and the card marked the first Hard and the second Even. Two causes were found.
   - *A forward base does not reach the fight.* A Fortress garrison comes out once, at 8:00. At that moment the
     stand-in's army was worth 4,490 ore from one side and 4,504 from two (12 seeds), against 5,446 and 5,383.
     The 200 ore and the Barracks had become six more Engineers, and all that was left of the second side was two
     Skitters fewer. Moving the first attack to 5:00, 6:00 or 10:00, a bank of 700 and an Elite commander had been
     tried before (table below). None separated the rows.
   - *The Gun Turret misled the stand-in.* A computer player builds one tower for each base, the main base first.
     In the corner pocket of Crater Rim that placement mostly fails, and then it builds none: from one side it
     had no tower at 8:00 in 9 games of 12 and none at its second base in any. With the forward base's turret
     already beside its Command Yard, its own tower stood at its second base in 12 of 12. The sortie goes for the
     nearest structure, and that was now the tower: in 34 games of 34, against 3 of 34 from one side. Over 102
     games (one side, two sides, and two sides without the turret) the stand-in won 12 of the 49 in which the
     sortie went for a tower and 26 of the other 53. Without the turret two sides won 28 of 52. With the turret
     and no tower at the second base 20. With the turret in a far corner of the base 17. Why the fight at the
     tower goes worse was looked at in single replays only: the garrison reaches the tower in one body and the
     stand-in's army walks into it.

   So the turret had to go, and what takes its place had to be something that is still there at 8:00, which is
   soldiers. A column of 2 Riflemen won 30 of 52, 4 Riflemen 33, 4 Riflemen and 2 Grenadiers 44. The last is the
   rule (4.4). With it the stand-in's army at 8:00 is worth 5,079, and two sides win 14 of 16 against 6 (44 of
   52 against 23, and 21 against 0 with the default profile). With a Reserve as well 16 of 16, where the default
   profile went from 3 to 15. The Pact road from Rootfall and the corridor went from 6 to 18 of 52 without the
   host (3 of 16), and is 16 of 16 with it. From three sides (two columns, on the war road at Bloom 2 with both
   upgrades) it was 16 of 16 with either profile. One side is unchanged: no forward base, no column.

   The rule names Marrow Gate alone. The Narrows is the other Fortress, and the same column was measured there
   (16 seeds): from Pale Ford at Bloom 0 it went from 3 to 12, at Bloom 1 from 4 to 6, with a Reserve from 9 to
   15. That makes the first fortress of the centre road easy where 4.17 wants it to cost a Reserve, and at The
   Narrows the card never ranked a worse approach above a better one. Leaving out its turret and adding nothing
   gave 2 of 16 at Bloom 0 and 9 at Bloom 1, where the shipped kit gives 3 and 4: not settled on 16 seeds (9.4).
2. **A Reserve cancels the Gathering.** At the cap a Reserve won 16 of 16 and relief 12 of 16, where the target was
   about 3 of 6. No value tried brought the Reserve row down: at 100 ore and 1 Thrasher per turn it was still
   7 of 8, while the finale without a Reserve went 7, 2, 0, 0. The Reserve's six soldiers stand in your base from
   the first second, and three more Thrashers do not outweigh them. The ladder without a Reserve was fitted and the
   cap with one was not: "never hopeless" holds, and so does "at the cap the finale needs a Reserve or relief".
   "A coin flip even with a Reserve" does not.
3. **Retaking a system is a knife edge.** With the 400-ore kit from Anchor alone, Cinder Step as a lost Camp was
   won 6 of 8 at Bloom 0 (400 vs 807) and 0 of 8 at Bloom 1 (400 vs 1,112), and Tallow Drift at Bloom 1 (400 vs
   970) 7 of 8. The target of 1 or 2 of 6 lies on the cliff between them. A system cannot fall before the end of
   turn 5 (4.9), so Bloom 1 is the case that happens. There the row from Anchor alone is marked Desperate by
   override, and each thing you can add changes it: one held site (2 of 8), three sides (6), a Reserve on top of
   the site (7) or relief (8). The lost camp's garrison is the Camp row of the fort table, which every Camp on
   the map uses. Four other garrisons were tried, and each moved the cliff without flattening it.

**Numbers that were changed because of a measurement**

The first seven questions are from the first measurement and are in wins of 6. The next four are from 2026-12-14
and are in wins of 8, or of 16 or 52 where it says so. The rows of 52 are the patient profile on seeds 1 to 34 and
101 to 118. The last five are from 2026-12-22 (after the Hard unit tactics and the faction balance pass), in wins
of 16 or 32 with the default profile unless it says patient (at the finale the two profiles played the same games).
Those trials were run with the tables changed in a scratch copy; every chosen row was then measured with `odds`.

| Question | Tried | Result | Decision |
|---|---|---|---|
| Is Pale Ford a risk on turn 1? | Scattered Camp (revision 1) | 6 | Too easy for the best site in the west |
| | Organised Camp | 4 on turn 1. 5 or 6 after one neighbour | **Chosen** |
| | Organised Stronghold | 0 on turn 1, and still only 4 after both neighbours | Too hard |
| | Elite Camp | 5 | No better than Organised |
| Is thin support felt at Brink? | Organised Camp, with the new ore world behind you | 5 from one side | Too easy: the ore world had swallowed it |
| | Organised Stronghold | 2 from one side, 5 with a Reserve, 6 with the militia | **Chosen** |
| | Elite Camp | 5 | No |
| When should a landing camp attack? | From 1:30 | Garrison 0 lost everywhere. Garrison 1 behind a thin kit 0 | Too sharp |
| | From 2:30 | Garrison 0 with the ore world 1 | |
| | From 3:00 | The spread of the Defence row above | **Chosen** |
| | A Barracks in the Garrison 0 base | No change: 0 | Not adopted |
| What makes the last act a race? | The Gathering as ore only (+300, +600) | 6 and 4: no effect | |
| | 100 ore and 1 Thrasher per turn | 5, 3, 1 after 0, 1, 2 turns | Chosen then, with a cap of 3. Halved on 2026-12-14 (below) |
| Can the Pact replace Marrow Gate? | Host called, Gate brood still present | 3, and 1p | No |
| | Host holds the brood off | 3, and 5p | **Chosen** |
| Should the first battles be slowed for everyone? | No enemy attack before 7:00 in the first two battles | Pale Ford on turn 1 became 5 | Dropped. Kept only for the relief of Wren Hold |
| Does a first-attack time of 5:00 hold for every commander? | Measured first contact | Scattered 8:07, Organised 5:26, Rush 3:51 to 3:57 | Every timing shown is generated from the merged `aiTune` |
| Is Marrow Gate Hard without a Reserve, and does a Reserve turn it? | Bank 700 (the first value) | From Rootfall 5, with a Reserve 8. From The Narrows 6, with a Reserve 5 | Too easy without a Reserve, and the Reserve did not show |
| | Bank 700, Elite commander | 7 from every approach, with or without a Reserve | No: the stand-in beat the Elite fortress more easily |
| | Bank 700, first attack at 6:00 | From Rootfall 5, from both sides 4, from The Narrows 5 | No change |
| | Bank 900 | Of 16: from The Narrows 2, with a Reserve 10. From Rootfall 6 and 14. From both 5 and 16. With the host 8 of 8, with the same kit and no host 2 | **Chosen** |
| Can a second side be made to show at Marrow Gate? | Bank 900, first attack at 10:00 | One side 0, two sides 2 | No |
| | Bank 900, first attack at 5:00 | One side 0, two sides 4. With a Reserve from Rootfall 5, from The Narrows 0 | No: a gap only because one side fell to 0, and the Reserve stopped working |
| | Bank 700, first attack at 5:00 | One side 4, two sides 4 | No. The briefings also name six towers and eight minutes |
| | Bank 900, the forward base without its Gun Turret | Of 52: one side 23, two sides 28 (10 with the turret) | No longer worse, and no better |
| | The turret in a far corner of the base. The turret kept, and no tower of the stand-in's at its second base | Of 52: 17 and 20 | No: both halves of the harm are real, and neither is a kit |
| | A column in place of the turret: 2 Riflemen. 4 Riflemen | Of 52: 30 and 33 | Not clearly better than one side |
| | A column of 4 Riflemen and 2 Grenadiers in place of the turret | Of 52: 44. Of 16: 14, with a Reserve 16, under the Pact 16 with the host and 3 without | **Chosen**: the second road (4.4, exception 1) |
| | The same column at The Narrows as well | Of 16: at Bloom 0 3 → 12, at Bloom 1 4 → 6, with a Reserve 9 → 15 | Not adopted: the centre road's first fortress would no longer ask for a Reserve |
| How hard should each turn of the Gathering bite? | 100 ore and 1 Thrasher (the first value) | After 0 to 3 turns: 7, 2, 0, 0. With a Reserve at the cap 7 | Too steep after one turn |
| | 1 Thrasher, no ore | Of 16: 13, 6, 3, 7. With a Reserve at the cap 16 | No: the cap was no harder than one turn |
| | 50 ore and 1 Thrasher | Of 16: 13, 8, 2, 3. With a Reserve at the cap 16, with relief 12 | **Chosen** |
| Can retaking from one side be 1 or 2 of 6? Cinder Step from Anchor alone at Bloom 0, the Camp's 4 Skitters: 6 | The lost camp as a Stronghold | 0, and only 2 from three sides | No |
| | The Camp row as 6 Skitters and 1 Spitter, as 8 and 1, as 8 and 2 | 0, 1, 0. From three sides 8, 7, 8 | No: it changes every Camp on the map and the cliff stays |
| | No change, measured at Bloom 1 | 0. With Tallow Drift held 2. From three sides 6. With relief 8 | **Chosen**, with an override for the first row (exception 3) |
| Can the Hard finale fall from 5 of 6 to 1 of 6 again? On the old tables, of 16: 10, 2, 1, 2 | The Apex commander's tuning: first attack at 4:00 or 8:00, `need` 900 or 1,800, a decision every 0.75 s, at most 6 army structures, 2 bases, 2 towers, no retreat | No Gathering, of 16: 4, 0, 9, 8, 10, 10, 10, 10, 10 | No: an earlier or later first attack is worse for the stand-in, and the rest changes nothing; the battle is decided in the first big clash around 5:00 |
| | The Citadel with 1 Thrasher instead of 2 | Of 16: 8, 11, 4, 1 | No |
| | The same, the Gathering adding 2 Spitters instead of a Thrasher | Of 16: 8, 12, 5, 4 | No |
| | The Citadel without standing Thrashers | Of 32: 27, 20, 14, 1. Reserve, of 16: 11, 16, 14, 12. Standard (casual stand-in), of 16: 9, then 6 at every count | **Chosen** (4.6): the Thrashers at Deepbriar are now the Gathering's. It also brings Standard's finale back (9.5) |
| | The same, the Gathering adding a Thrasher and 2 Skitters | Of 32: 19 after one turn, 4 after two, 3 at the cap. Reserve after two turns and at the cap, of 16: 10 and 10 | No: two turns fell below 1 of 6. It would have met the Reserve target after two turns |
| Can the Hard finale keep its ladder after Deep Tier M2 (Hard Thornkin's doctrine)? With it, of 32: 5, 4, 1, 0 | The Apex producing 75 % or 60 % of the time; a decision every 0.75 s or 1 s; the Classic mix with the rest of the doctrine | Of 8, after 0 to 3 turns: 1, 2, 0, 0. 2, 0, 1, 0. 2, 2, 1, 0. 1, 0, 0, 0. 6, 3, 0, 0 | No |
| | The Apex without the doctrine (`fxHard: false`) | Of 32: 31, 21, 16, 5. Reserve after two turns and at the cap, of 32: 28 and 24 | **Chosen**: Chapter 1's finale as tuned (the melee rule of M2 stays) |
| Can Rootfall from one side on Standard reach 0.5 of 6 again? Casual stand-in, of 32: 2 | Rootfall's bank 550, 450. Standard's first attack floor at 4:00, 4:30 | Of 32, both profiles: 4, 5. 3, 2 | Bank **550** chosen: Hard's Rootfall rows keep their targets (two sides 12, 2, 0 of 16 by Bloom; 16 of 16 with a Reserve) |
| Can a Reserve turn Marrow Gate from The Narrows? Patient, of 16: 1 → 4 | Bank 800, 700 | 5 → 6, 6 → 5 (from Rootfall 8 and 4, so its second side would no longer show) | No |
| | A Reserve of 6 Riflemen and 2 Grenadiers, or with 500 ore, or with a Walker | 3, 3, 6 | No: the sortie at 8:00 decides it. A Reserve on top of the Muster yard and the Armory does turn it (from Rootfall, 0 → 7) |
| Can retaking with Tallow Drift held be 1 or 2 of 6 again? Of 32: 1 | Cinder Step's bank 100, 0 | 3, 2 | No: the card reads Hard by override instead (4.8) |
| Can the war road get past Chime Deep again? Of 8: 1 and 2 (on 2026-12-16, of 16: 1 and 7) | Chime Deep's bank 550, 450 | Of 16: 5 and 7, 5 and 12 | **550** chosen (2,400, 3.3): 7 of 16 is the 2026-12-16 figure, and with a Reserve it is 14 of 16. On Easy (casual stand-in) it is 28 of 32, on Standard 7 of 32 (11 of 32 at 700: noise) |

**The threat formula against the measurements.** Over the 93 rows of `odds` (2026-12-22: 8 seeds, 16 or 32 on the
rows a target hangs on), taking the better profile as the stand-in's band (9.1):

| Formula against stand-in | Cases |
|---|---|
| The same band | 60 |
| One band apart | 29 (14 of them harsher than the stand-in) |
| Two or more bands apart | 4 (the four overrides of assaults and defences below that change a mark by two bands) |

The marks a card shows are in the stand-in's band in 63 and one band away in 30 (2026-12-16: 59 and 34). The
balance pass made the formula kinder than the stand-in, where it used to be harsher: 16 cards read one band kinder,
among them The Narrows from Pale Ford at Bloom 0 and 1, Rootfall from one side, at Bloom 2, from Marrow Gate and
from Marrow Gate and Brink, Marrow Gate from Rootfall, the finale at the Gathering's cap and the two retakes with
Tallow Drift held (with and without a Reserve; the first by override, still one band kind). The history of the counts: on 2026-12-14 the formula
was in the stand-in's band in 59 rows, on 2026-12-16 in 57. Five rows ship as hand-entered overrides (4.8): the
first three set from the 2026-12-14 run and kept since, the last two added on 2026-12-22. The two new ones show
Hard, one band kinder than the stand-in, because 9.2 asks for 1 or 2 of 6 at the retake and because a Reserve
turns Rootfall at Bloom 3 (16 of 16):

| Battle | Formula | Stand-in | Override |
|---|---|---|---|
| Defence of Tallow Drift at Garrison 0 against strength 1, held alone | Favourable | 0 of 8 | Desperate |
| The same against strength 2, Bloom 1 | Hard | 0 of 8 | Desperate. One band, but 9.2 asks for the mark |
| Cinder Step retaken from Anchor with nothing else held, Bloom 1 | Even | 0 of 8 | Desperate |
| Cinder Step retaken from Anchor with Tallow Drift held, Bloom 1 (2026-12-22) | Even | 1 of 32 | Hard |
| Rootfall from Brink and Sunder Rock (the west and Wren Hold held), Bloom 3, no Reserve (2026-12-22) | Even | 0 of 16 | Hard |

Marrow Gate from The Narrows alone had an override (Even) while its bank was 700. At 900 the formula says
Desperate and the stand-in Hard, so the card shows the formula again.

**Whole campaigns** (`campaignsim policy`, 6 campaigns each, better profile, 30-turn cap). Played again on
2026-12-22 after the retune, with 3 campaigns each (the war row after Chime Deep's bank change):

| Policy, 2026-12-22 | Finished | Turns | Battles lost | Ending |
|---|---|---|---|---|
| North | 3 of 3 | 10 to 12, average 11.0 | 0 to 2, average 1.0 | Watch. Silver in 3 |
| Pact | 3 of 3 | 14 in each | 4 in each: Rootfall from Brink and Sunder Rock, twice, then relief after a defence | Closing. Bronze in 3 |
| War | 2 of 3 | 19 and 27 | 2, 7 and 9 | Watch. Bronze in 2. The third took Chime Deep on turn 29 and Lantern Shoal on turn 30 |

The faction balance pass made the Thornkin systems harder everywhere, so the Pact is no longer the easy road
(risk 10 of 9.4) and the war road loses more battles at The Narrows, Rootfall and Marrow Gate (the policies never
keep a Reserve). Before Chime Deep's bank change the war road finished 1 of 3. Played again on 2026-12-16 on the
simulation of then (the three finishing policies):

| Policy, 2026-12-16 | Finished | Turns | Battles lost | Defend turns | Ending and medal |
|---|---|---|---|---|---|
| North | 6 of 6 | 10 to 12, average 11.3 | 0 to 2, average 1.3 | 2 | Watch. Silver in 6 |
| Pact | **5 of 6** | 8 to 10, average 8.8 | 0 or 1 in the five; the sixth lost 17 | 1 or 2 (7 in the sixth) | Closing. Gold in 3, Silver in 2 |
| War | 6 of 6 | 17 to 20, average 18.3 | 1 to 3, average 1.8 | 2 to 4 | Watch. Bronze in 6 |

The Pact campaign that did not finish lost Rootfall's first assault, reached Deepbriar a turn late, spent its
Reserve and the host there in a battle that ran out of time (unfinished at 35 minutes), and then attacked the
Pact finale without them at the Gathering's cap for 20 turns, with relief every third try, and lost every time.
The policy never turns to Marrow Gate as a second door; a person would. The figures of 2026-12-14:

| Policy (route of 4.2) | Finished | Turns | Battles lost | Defend turns | Ending and medal |
|---|---|---|---|---|---|
| North (balanced: west, Wren Hold, Rootfall, Marrow Gate) | 6 of 6 | 11 to 16, average 12.3 | 1 to 5, average 2.2 | 2 or 3 | Watch. Silver in 5, Bronze in 1 |
| Pact (the same to Rootfall, then the host at Deepbriar) | 6 of 6 | 8 to 10, average 8.3 | 0 or 1, average 0.2 | 1 or 2 | Closing. Gold in 5, Silver in 1 |
| War (all 13 systems) | 6 of 6 | 17 to 25, average 19.7 | 1 to 5, average 2.5 | 3 to 5 | Watch. Bronze in 6 |
| North rush (Cinder Step, Brink, Rootfall, Deepbriar) | 1 of 6 | 7 | 2. The others 20 or 21 by turn 30 | | Well |
| Centre rush (Pale Ford, The Narrows, Marrow Gate, Deepbriar) | 0 of 6 | | 18 to 21 by turn 30 | | |

- The three finishing policies end through different doors: Rootfall with Marrow Gate, Rootfall with the host,
  Rootfall with Marrow Gate and Lantern Shoal.
- The north policy spends its Reserve at Marrow Gate, reaches Deepbriar at the Gathering's cap without one, loses
  there once or twice and wins with relief or on the next try. That is the price 4.10 describes.
- Only the war policy attacks Marrow Gate from two sides (from The Narrows and Rootfall, at Bloom 2 or 3, without
  a Reserve). It was played again with the second road. Its row did not change. It took the Gate at the first
  attempt in three campaigns of six, where it had been two, and at the second attempt in the others.
- The rushes do not finish. The stand-in cannot win Deepbriar from Rootfall alone or without Rootfall, and the
  policy keeps trying. The two rush rows are from the run before the two changes of this measurement. Neither
  change helps a rusher: Marrow Gate is harder now, and the one-door finale is 0 of 8 before the Gathering starts.
- The policy's own rules matter. A first version never defended once the finale was next, lost Marrow Gate again
  and again, and took 15 to 30 turns on the north road.

**Not measured yet:** the battles the policies met, as a set (`odds --battles`); Assist (since replaced by Easy,
measured in 9.5); Chime Deep and Glass
Verge from more than two approaches each; an Accord strike inside a whole campaign; any battle with a human in
the seat.

### 9.4 Open risks

1. **The stand-in is not a player.** Its two profiles disagree widely at fortresses (Marrow Gate from Rootfall
   with a Reserve: 1 and 14 of 16. Chime Deep: 0 and 4 of 8). The marks are fitted to the better profile, which a
   new player will not match. The casual stand-in of 9.1 measured how far: on Hard it wins almost nothing after
   the first battles (9.5). The levels of 4.18 answer it, measured with that stand-in, but it is still a model of
   a slow player, not a person: playtests decide whether Easy and Standard sit where 9.5 says.
2. **Eight seeds are noisy.** One or two wins of 8 either way is ordinary: Rootfall at Bloom 2 read 6 of 8 and 9 of
   16. The rows a decision hangs on were run with 16 seeds. A row within one win of a band's edge is not settled. One
   oddity survived 32 seeds on 2026-12-16: the finale at the Gathering's cap (7 of 32) was no harder than after two
   turns (3 of 32). Since the 2026-12-22 retune the ladder falls in order (27, 20, 14, 1 of 32). What decides the
   finale is the first big clash, between 5:00 and 6:00: in traced games the stand-in's army is either wiped out
   there or wins, and moving the Apex commander's first attack to 4:00 or 8:00 made the finale harder, not easier
   (9.3). The
   finale is a knife edge: before the retune 40 more enemy ore (the Gathering's on Standard) took the casual stand-in
   from 7 to 1 of 16.
3. **Rootfall is on every winning road.** That is intended (it is the keystone of the story and of the Bloom),
   but it means the map's variety is in how Rootfall is reached and which second door is used, not in whether it
   is taken. The policies confirm it: all three that finish take Rootfall, and the finale without it is 0 or 1
   of 8. If playtests find that too narrow, the first thing to try is letting the Gate brood be removed by holding
   both of the other doors.
4. **Defences are decided early.** With a camp that attacks at 3:00, a defence is a build-order test. The spread
   between kits is wide (0 to 8 of 8), and a human may find Garrison 0 defences either hopeless or trivial with
   one turret. The camp's `first` time is the knob.
5. **The ore world is the strongest western site** in the stand-in's hands (a Garrison 0 defence with it behind
   you is 6 of 8, without it 0). The stand-in uses ore better than flux. A human may value the flux fields more.
6. **A Reserve cancels the Gathering** (exception 2 of 9.3). A commander who keeps one Reserve for the finale
   does not feel the clock at all. The knobs are the Gathering's kit per turn and its cap, but at twice the
   present ore a Reserve still won 7 of 8, so a number alone may not do it.
7. **Scope.** The Must list is still large. If time runs short, cut in this order, none of which touches the
   rules already built: the Accord's War branch as a playable route (keep Neutral and the Pact), then the relay
   choice (the relay is simply shut), then Wren Hold (the militia and its favour cost).
8. **Strike pressure over a whole campaign.** Measured with the policies (9.3): the north road spends 2 or 3 turns
   defending and the war road 3 to 5, and every campaign finished. The war road takes 17 to 25 turns against 13
   on paper, and two of six war campaigns lost five battles. The knobs are still the rhythm (every third turn) and
   the strength step.
9. **Reading load.** One beat per report is enforced by a test, but the first card still shows a verdict line,
   three pros and three cons. The e2e check measures the card on a phone. Whether a first-time player reads it
   in five seconds needs a person.
10. **The Pact is the easy road.** The Pact policy finished in 8 turns with no defeat and a Gold medal in 5 of 6
    campaigns, and the Pact finale is Favourable or Even in every row of 6.15. The Pact has a price in the story and
    in the ending. Whether it also needs one on the map is a playtest question. The knobs: the host's kit, and the
    turn from which the Pact can be signed. Since the faction balance pass (2026-12-22) it is not: 14 turns and 4
    defeats at Rootfall in each of 3 campaigns, Bronze (9.3).
11. **The second road is one battle's rule** (exception 1 of 9.3). The two findings behind it are general: a
    forward base adds nothing to the stand-in's army by 8:00, and a tower of its own draws a Fortress sortie onto
    its second base. The Narrows, the other Fortress, keeps the ordinary forward base. Its two rows from Pale Ford
    read one band kind (Even on the card, 3 and 4 of 16), and with the column they were 12 and 6. Whether the
    centre road should be that much easier is a design decision, not a number. Half of the old gap at the Gate
    was the stand-in's own tower habit (`ai.js`), which a person does not have: for a person the column may be
    worth more than the card says. Playtests decide whether two sides at the Gate are now too generous.
12. **Retaking is a knife edge** (exception 3 of 9.3), and so is any battle fought with the 400-ore kit: two
    Skitters and a Spitter turn 6 of 8 into 0 of 8. The lost camp's fort and Command are in `rules.js`. A gentler
    slope needs the lost camp to scale with what you bring, which is also a rule.
13. **Command is a weak lever for the stand-in.** Tallow Drift as a Camp under an Organised commander is 7 of 8
    where the first measurement said 1 of 6, and an Elite Marrow Gate was easier than an Organised one. The
    formula's Command weights were fitted to the first measurement and may now be on the harsh side.
14. **The Pact road to Marrow Gate without the host reads one band kind.** Even on the card, 3 of 16 and 18 of
    52 for the stand-in. The Pact gave up the flux fields, so the stand-in reaches 8:00 one Armor level behind
    (measured), and strength does not count research that has not happened yet. The same holds for any Fortress
    attacked without Tallow Drift. The host is the Pact's answer here (16 of 16, marked Favourable).
15. **The levels share one threat formula** (4.18, 9.5). Fitted on Hard, it reads Standard's two hard roads
    (Rootfall from one side, Chime Deep) one band kind for the casual stand-in. Within the tolerance of 9.2 on all
    24 level rows, but a per-level refit or override table is the knob if playtests find the card too kind.
16. **Hard drifts with the simulation.** Measured again on 2026-12-16 after the worker and salvage rules, Hard missed
    four targets of 9.2. On 2026-12-22, after the Hard unit tactics and the faction balance pass, it was retuned
    (9.3): the Citadel lost its standing Thrashers, Rootfall's bank went from 650 to 550 and Chime Deep's from 700 to
    550, and two overrides were added. Hard now meets the finale's ladder (5.1, 3.75, 2.6 and 0.2 of 6) and Pale Ford
    on turn 1 (3.4 of 6). Still short: Pale Ford's second side (2.1 of 6 apart, not 3), a Reserve after two turns of
    the Gathering (2.6 better, not 3), and retaking Cinder Step with Tallow Drift held (0.2 of 6, not 1 or 2). A
    Reserve does not turn Marrow Gate from The Narrows (1 → 4 of 16, a row marked Desperate); nothing tried changed
    that without breaking another row. The war road finished 2 of 3 whole campaigns within 30 turns (9.3). Every
    change to the simulation or to the computer player moves these battles again: re-run `odds` and `odds --levels`
    after one, since the tables are shared by all levels.

### 9.5 Difficulty levels and the casual stand-in

Measured on 2026-12-16 with `campaignsim odds --levels --level L --stand casual` (the casual stand-in of 9.1,
better profile, 8 seeds; 16 on the fortresses and the finale) after the levers of 4.18 were settled, and **measured
again on 2026-12-22** after the faction balance pass and the retune of 9.3 (Standard on 16 seeds for every row,
Easy on 8 and 16 as before; 32 where a row sat on a target's edge). The results are recorded in `LEVEL_DOC` of
campaignsim, which `test/campaignsim.test.js` checks against the targets of 9.2. The tables below are the
2026-12-22 run; the casual stand-in on Hard is the 2026-12-16 run, kept as the reason for the levels.

**Why the levels exist: the casual stand-in on Hard** (6 seeds). It wins the gentle battles of the first turns
(Tallow Drift, Cinder Step, the third battle at Pale Ford, Wren Hold, Sunder Rock, the defence of Brink at strength
3) and almost nothing after them: 0 of 6 at Pale Ford on turn 1, Brink from Cinder Step, both balanced Rootfall
rows, Marrow Gate, Chime Deep and every row of the finale without a Reserve; 3 of 6 at the finale with a Reserve.
Marks were within one band of it on only 14 of the 24 rows.

| Row | Default | Patient | Of | Card | Stand-in band |
|---|---|---|---|---|---|
| 6.3a Tallow Drift, turn 1 | 6 | 6 | 6 | 1 | 1 Favourable |
| 6.4a Cinder Step, turn 1 | 6 | 6 | 6 | 1 | 1 Favourable |
| 6.5a Pale Ford, turn 1 | 0 | 0 | 6 | 2 | 4 Desperate |
| 6.5d Pale Ford third | 6 | 6 | 6 | 1 | 1 Favourable |
| 6.6a Wren Hold, second battle | 6 | 6 | 6 | 1 | 1 Favourable |
| 6.7a Sunder Rock from Wren Hold | 6 | 6 | 6 | 1 | 1 Favourable |
| 6.8c Brink with the militia | 2 | 2 | 6 | 1 | 3 Hard |
| 6.8d Brink from Cinder Step, west, Bloom 1 | 0 | 0 | 6 | 2 | 4 Desperate |
| 6.9d The Narrows, Reserve and Muster yard | 0 | 3 | 6 | 1 | 2 Even |
| 6.10a Glass Verge, first strike | 1 | 1 | 6 | 2 | 3 Hard |
| 6.12c Rootfall from Brink, west, Bloom 1 | 0 | 0 | 6 | 3 | 4 Desperate |
| 6.12e Rootfall balanced, Bloom 1 | 0 | 0 | 6 | 2 | 4 Desperate |
| 6.12f Rootfall balanced, Bloom 2 | 0 | 0 | 6 | 2 | 4 Desperate |
| 6.13a Marrow Gate from Rootfall, Bloom 1 | 0 | 0 | 6 | 3 | 4 Desperate |
| 6.13c Marrow Gate from Rootfall and The Narrows | 0 | 0 | 6 | 2 | 4 Desperate |
| 6.14a Chime Deep | 0 | 0 | 6 | 2 | 4 Desperate |
| 6.15d Deepbriar two doors | 0 | 0 | 6 | 2 | 4 Desperate |
| 6.15e Deepbriar two doors, Gathering 1 | 0 | 0 | 6 | 3 | 4 Desperate |
| 6.15f Deepbriar two doors, Gathering 2 | 0 | 0 | 6 | 3 | 4 Desperate |
| 9.3d Deepbriar two doors, Gathering 3 (cap) | 0 | 0 | 6 | 3 | 4 Desperate |
| 6.15g Deepbriar two doors, Reserve | 3 | 3 | 6 | 2 | 2 Even |
| 6.15j Deepbriar Pact host | 0 | 0 | 6 | 2 | 4 Desperate |
| 6.16a Defence: Cinder Step, Garrison 1, strength 2 | 2 | 2 | 6 | 1 | 3 Hard |
| 6.16g Defence: Brink, Garrison 1, strength 3 | 6 | 6 | 6 | 1 | 1 Favourable |

Measured again on 2026-12-22 for the six finale rows, which meet the Apex (`odds '6\.15[d-gj]|9\.3d' --levels
--level hard --stand casual --seeds 6`), before and after Deep Tier M2 (9.3): the four two-door rows 0 of 6 both
times; with a Reserve 3 and 2 of 6 before, 2 and 2 after (default and patient); the Pact host 1 and 1 before, 0 and 0
after. The casual stand-in still wins next to nothing at the Hard finale, which is the point of this table.

**How the levers were found** (6 seeds each, casual stand-in):

1. First guess: Easy as in 4.18 but deciding every 1.5 s, building 65 % of the time, the Gathering counted once;
   Standard with a tenth less and 85 % uptime, at full decision speed. Easy missed Rootfall from one side (2 of 6),
   Chime Deep (3) and the finale with the Gathering (2). Standard missed 10 rows, the finale at 0 or 1 of 6.
2. Easy slower (every 2 s, 55 % uptime) and the Gathering not counted: every Easy row 4 or more of 6 (the finale
   6). Standard given the casual stand-in's own pace (every 1.5 s, 65 % uptime, the Gathering counted twice at
   most): Pale Ford on turn 1, one-sided Rootfall, Marrow Gate from Rootfall, Chime Deep and the finale still 0 to
   2.
3. No commander above Elite on Standard (the finale's and Marrow Gate's Apex) and a fifth less instead of a tenth:
   every main road 3 of 6 or more except one-sided Rootfall (1) and Chime Deep (2); the finale 4 of 6 without the
   Gathering and 0 to 2 with it.
4. The Gathering on Standard: at most one turn (8 seeds: 2 of 8 at every count), then its ore without the Thrasher
   (16 seeds: 9, 6, 3 and 4 of 16 by count), then one turn of ore only, which is the rule: 9 of 16 without the
   Gathering, 6 of 16 with it.
5. 2026-12-22, after the faction balance pass (Standard and Easy have no Apex, so the Hard unit tactics do not
   play there). On the old tables Standard missed its finale (7 of 16 before the Gathering, 1 of 16 with it), the
   finale with the Pact host and with a Reserve (6 and 8 of 16) and Rootfall from one side (1 of 16, 2 of 32:
   below the Hard band). The shared changes of 9.3 brought all of them back (the Citadel without standing
   Thrashers; Rootfall's bank 550; Chime Deep's bank 550), with no Standard lever changed. Easy missed Chime Deep,
   the Accord capital (9 of 16, 4.5 needed), which the Lumen buffs of the balance pass had made stronger, and on 32
   seeds Rootfall from one side (23 of 32, 4.3 of 6; its 8 documented seeds had been lucky). Tried on Easy, of 16
   (better profile) at Chime Deep: a cut of 30 % or 35 % (11, 11), three quarters of the towers gone (9), 45 %
   production uptime (10), 400 ore (9), automatic workers up to 22 (7), no enclave upgrades (10), never a second
   base (12, but Rootfall from one side fell to 3 of 8: a rush commander that does not expand puts the ore into
   its army), two Command steps down (16, every Elite commander playing as Scattered: too broad), and at most two
   army structures (12; 24 of 32), kept: `maxProd` 2 in Easy's tuning. At Rootfall from one side, of 32: a cut of
   30 % 25, of 35 % 29, no attack before 7:00 30, kept: `firstMin` 8400. With both and Chime Deep's lower bank,
   Chime Deep is 28 of 32 and Rootfall from one side 30 of 32.

**Standard** (the default). Card marks are those of Standard; the stand-in band is that of the better profile.

| Row | Default | Patient | Of | Card | Stand-in band |
|---|---|---|---|---|---|
| 6.3a Tallow Drift, turn 1 | 16 | 16 | 16 | 1 | 1 Favourable |
| 6.4a Cinder Step, turn 1 | 16 | 16 | 16 | 1 | 1 Favourable |
| 6.5a Pale Ford, turn 1 | 9 | 8 | 16 | 2 | 2 Even |
| 6.5d Pale Ford third | 14 | 14 | 16 | 1 | 1 Favourable |
| 6.6a Wren Hold, second battle | 16 | 16 | 16 | 1 | 1 Favourable |
| 6.7a Sunder Rock from Wren Hold | 16 | 16 | 16 | 1 | 1 Favourable |
| 6.8c Brink with the militia | 13 | 15 | 16 | 1 | 1 Favourable |
| 6.8d Brink from Cinder Step, west, Bloom 1 | 13 | 13 | 16 | 2 | 1 Favourable |
| 6.9d The Narrows, Reserve and Muster yard | 3 | 15 | 16 | 1 | 1 Favourable |
| 6.10a Glass Verge, first strike | 10 | 12 | 16 | 1 | 1 Favourable |
| 6.12c Rootfall from Brink, west, Bloom 1 | 4 | 4 | 32 | 2 | 3 Hard |
| 6.12e Rootfall balanced, Bloom 1 | 15 | 15 | 16 | 1 | 1 Favourable |
| 6.12f Rootfall balanced, Bloom 2 | 12 | 13 | 16 | 2 | 1 Favourable |
| 6.13a Marrow Gate from Rootfall, Bloom 1 | 8 | 8 | 16 | 2 | 2 Even |
| 6.13c Marrow Gate from Rootfall and The Narrows | 2 | 12 | 16 | 1 | 1 Favourable |
| 6.14a Chime Deep | 7 | 4 | 32 | 2 | 3 Hard |
| 6.15d Deepbriar two doors | 9 | 8 | 16 | 2 | 2 Even |
| 6.15e Deepbriar two doors, Gathering 1 | 6 | 6 | 16 | 2 | 3 Hard |
| 6.15f Deepbriar two doors, Gathering 2 | 6 | 6 | 16 | 2 | 3 Hard |
| 9.3d Deepbriar two doors, Gathering 3 (cap) | 6 | 6 | 16 | 2 | 3 Hard |
| 6.15g Deepbriar two doors, Reserve | 9 | 10 | 16 | 1 | 2 Even |
| 6.15j Deepbriar Pact host | 11 | 11 | 16 | 1 | 2 Even |
| 6.16a Defence: Cinder Step, Garrison 1, strength 2 | 9 | 9 | 16 | 1 | 2 Even |
| 6.16g Defence: Brink, Garrison 1, strength 3 | 16 | 16 | 16 | 1 | 1 Favourable |

- Inside its targets: 18 of the 20 roads before the finale are 3 of 6 or better, none is below the Hard band, and
  the finale with two doors is 3.4 of 6 before the Gathering and 2.25 of 6 once it has started (target 2 to 4.5).
- Below 3 of 6, as allowed by the target: **Rootfall from one side** (6.12c, 4 of 32: 0.75 of 6, just inside the
  Hard band) and **Chime Deep** (6.14a, 7 of 32; 11 of 32 with its old bank of 700, so the two read the same
  within the noise), the two roads 9.3 also marks as the hard ones. The card shows
  Even for both, one band kinder than the stand-in: the formula is not refitted per level (the band tolerance of
  9.2 holds on all 24 rows).
- The finale with a Reserve (10 of 16) and with the Pact host (11 of 16) stays easier than the plain finale, as on
  Hard (risk 6 of 9.4). Before the retune they were 8 and 6 of 16; on 2026-12-16 12 and 15.

**Easy.**

| Row | Default | Patient | Of | Card | Stand-in band |
|---|---|---|---|---|---|
| 6.3a Tallow Drift, turn 1 | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.4a Cinder Step, turn 1 | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.5a Pale Ford, turn 1 | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.5d Pale Ford third | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.6a Wren Hold, second battle | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.7a Sunder Rock from Wren Hold | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.8c Brink with the militia | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.8d Brink from Cinder Step, west, Bloom 1 | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.9d The Narrows, Reserve and Muster yard | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.10a Glass Verge, first strike | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.12c Rootfall from Brink, west, Bloom 1 | 28 | 30 | 32 | 2 | 1 Favourable |
| 6.12e Rootfall balanced, Bloom 1 | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.12f Rootfall balanced, Bloom 2 | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.13a Marrow Gate from Rootfall, Bloom 1 | 16 | 16 | 16 | 1 | 1 Favourable |
| 6.13c Marrow Gate from Rootfall and The Narrows | 16 | 16 | 16 | 1 | 1 Favourable |
| 6.14a Chime Deep | 21 | 28 | 32 | 1 | 1 Favourable |
| 6.15d Deepbriar two doors | 13 | 15 | 16 | 1 | 1 Favourable |
| 6.15e Deepbriar two doors, Gathering 1 | 13 | 15 | 16 | 1 | 1 Favourable |
| 6.15f Deepbriar two doors, Gathering 2 | 13 | 15 | 16 | 1 | 1 Favourable |
| 9.3d Deepbriar two doors, Gathering 3 (cap) | 13 | 15 | 16 | 1 | 1 Favourable |
| 6.15g Deepbriar two doors, Reserve | 6 | 16 | 16 | 1 | 1 Favourable |
| 6.15j Deepbriar Pact host | 15 | 16 | 16 | 1 | 1 Favourable |
| 6.16a Defence: Cinder Step, Garrison 1, strength 2 | 8 | 8 | 8 | 1 | 1 Favourable |
| 6.16g Defence: Brink, Garrison 1, strength 3 | 8 | 8 | 8 | 1 | 1 Favourable |

- Every row is 4.5 of 6 or better (2026-12-22). The lowest: Chime Deep 28 of 32 (5.25 of 6) and the finale with
  two doors 15 of 16 at every count of the Gathering; Rootfall from one side 30 of 32, the finale with a Reserve 16
  of 16. Easy's enemies now attack no earlier than 7:00 and build at most two army structures (4.18, item 5 above).
- On 2026-12-16 the lowest were Chime Deep 12 of 16 and the finale 12 of 16. Those rows had been measured again
  after the automatic workers learned to leave 3 supply free (4.18): a margin of 5 was tried first and took the
  finale to 10 of 16 and Chime Deep to 9 of 16, because the stand-in builds supply only when less than 4 is free,
  so at 5 its workers stopped early.
- The stand-in plays Easy at the simulation's speed: the ¾ start speed is a margin on top that it does not
  model, and so is the Gun Turret's place (it uses the kit's turret as built, 4.15).

**Whole campaigns** (`policy north|pact|war --level L --stand casual`, 6 seeds each; 2026-12-16, **not played again
after the 2026-12-22 retune**. Every row of both levels meets its target again, but some Standard rows are harder
than on 2026-12-16: Marrow Gate from Rootfall 8 of 16 (12), the finale with a Reserve 10 (12) and with the Pact
host 11 of 16 (15), and Rootfall from one side and the finale easier):

| Policy | Easy: finished, turns (avg), defeats (avg), medals | Standard: finished, turns (avg), defeats (avg), medals |
|---|---|---|
| north | 6 of 6, 9.5, 0.5; 6 Silver | 6 of 6, 15.8, 4.3; 3 Silver, 3 Bronze |
| pact | 6 of 6, 8.3, 0.3; 6 Silver (Gold needs Standard or Hard) | 6 of 6, 10.2, 1.3; 2 Gold, 3 Silver, 1 Bronze |
| war | 6 of 6, 16.0, 0.5; 6 Bronze | 6 of 6, 18.7, 2.0; 6 Bronze |

The Easy column was played again after the 3-supply margin of the automatic workers (before it: north 10.5 turns,
1.0 defeats, 5 Silver and 1 Bronze; pact the same; war 16.3 and 0.7).

Every campaign of both levels finishes, all at Deepbriar. On Standard the north road is the slow one: one
campaign took 29 turns and 11 defeats at the finale before relief and a Reserve carried it, which is the "real
fight" of the target; the Pact stays the easy road (risk 10 of 9.4).

**Not measured.** The full stand-in on Standard and Easy (both are strictly easier kits than Hard, measured in
9.3 on the same simulation); the casual stand-in on the rows of 9.3 outside `LEVEL_ROWS` (the third-power, Glass Verge and side
battles); people (risk 1 of 9.4).

---

## 10. Implementation plan

Each milestone leaves `tools/check.sh` green and the deployed game working. Skirmish and online play are unchanged
throughout. The campaign entry on the home screen appears at milestone 2.

### 10.1 Files

**Simulation (`src/sim/`), deterministic and integer-only**

| File | Change |
|---|---|
| `data.js` | Export `SYSTEM_CMDS = ['ai', 'spawn', 'grant']` |
| `maps.js` | Seven descriptions (3.5). `theme` on every description, copied to `map.theme` by `getMap()` and to `MAP_INFO[id].theme` |
| `game.js` | `createGame`: read `setup.scenario.seats` (5.1, 5.2): `start`, `ore`, `flux`, `workers`, `gather`, `up`, `pre`, `units`; pass `aiTune` to `newAi`; count `game.scenarioSkipped`. `applyCommand`: `spawn` and `grant` for seat −1 only. `applyDamage`: add `id` to the `attacked` event. `step` and `checkVictory`: no change |
| `ai.js` | `think()` reads `ai.lv`, built once in `newAi` from `LV[level]` and the whitelisted tune |

**Campaign rules (`src/campaign/`, new), pure modules with no DOM, tested like the simulation**

| File | Content |
|---|---|
| `map.js` | Systems, lanes, positions, sites, bank and fort tables, Command and doctrine tables, threat coefficients (sections 3 and 4) |
| `setup.js` | `buildBattle(state, op)` returning `{ setup, card }` from one modifier list; `strength(kit)`; `threat(card)` |
| `rules.js` | `newCampaign(seed)`, `supplied(state)`, `legalOps(state)`, `applyFree(state, action)`, `applyResult(state, result)`, `enemyPhase(state)` returning the new state and a list of events for the report and the animation; `reportFor(state, events)` (beat queue, one beat per report) |
| `story.js` | All text as data: speakers, the opening card, beats, briefings, scripts, line banks, debriefs, report templates, endings. One file, ready for translation later |
| `director.js` | Pure trigger evaluation: `director.update(game, events, visible)` returns the lines to say and the system commands to send |
| `tutorial.js` | The step table of section 7 and its failsafes |
| `store.js` | Load, save, reset and migrate through an injected `{ get, set, remove }` store: the campaign (`rift.campaign.v1`), the battle in progress (`rift.campaign.battle.v1`) and the profile (`rift.profile.v1`) |
| `overrides.js` | Threat overrides keyed by the exact battle (4.8). Two hand-entered rows in the first release; `campaignsim odds` (Should list) generates the rest |

**Client (`src/client/`)**

| File | Change |
|---|---|
| `session.js` | `LocalSession.system(cmd)` with its own queue. `LocalSession.resume(rep, onProgress)`: rebuild from a stored log (5.6) |
| `render.js`, `main.js` | Theme from `game.map.theme` (today `render.js` picks `THEMES[game.map.id]`). Map thumbnail colours by theme (today `main.js` picks them by map id) |
| `main.js` | The Campaign button and menu. `startGame` accepts a campaign context. `onEnd` routes to the campaign debrief. Withdraw and "Save and exit" in the pause menu |
| `play.js` | Input flags for the tutorial (`used.pan`, `used.minimap`, `used.group1recall`). Minimap clicks and taps as order targets while a mode is armed. Calls the director with each event batch and about four times a second. Applies `client.reveal` to the vision grid. Ends the session when the commander's seat is defeated. Saves the battle log on the triggers of 5.6 |
| `hud.js` | The group chips (7.2) |
| `campaign.js` (new) | The controller: owns the campaign state, moves between phases, starts and resumes battles, applies results |
| `starmap.js` (new) | The star-map canvas, header, target card, report panel and enemy-phase animation |
| `comms.js` (new) | Briefing, radio panel, tips slot, comms log, debrief, relay choice, decision and epilogue |
| `portraits.js` (new) | Speaker portraits, site icons, the threat mark |
| `tutorial-ui.js` (new) | The tutorial panel and highlights |
| `audio.js` | Four speaker blips |
| `public/index.html`, `public/style.css` | The new screens and panels |

**Server:** `src/server/rooms.js` rejects every command type in `SYSTEM_CMDS`. Nothing else changes: rooms never
build a scenario.

**Scripts and docs:** `scripts/campaignsim.mjs`. `build.mjs` passes the build id to the bundle (5.6); it already
packs `src`, `test`, `docs` and `scripts` whole, so the source tarball needs no new entries. `README.md`,
`DESIGN.md` (a campaign section and the scenario contract), `REQUIREMENTS.md` (campaign requirements),
`TEST_PLAN.md`, `BACKLOG.md` (the open risks of 9.4 and the "Later" items of 1.5).

### 10.2 Tests (all in `npm test`, no browser)

| File | Asserts |
|---|---|
| `test/maps.test.js` (existing) | Covers the seven new maps automatically (the feasibility review ran it on them: 62 of 62 pass). Add: every map has a known `theme` |
| `test/scenario.test.js` | A setup without a scenario hashes as before. An empty scenario changes nothing. Each field does what 5.1 says. A duplicate or out-of-range `start` falls back to `startOrder()` for every seat. Unknown ids are ignored. Pre-built structures raise no `built` event. The same scenario gives the same hash twice and an integer-only state. `spawn` and `grant` work from seat −1 and are ignored from seats 0 and up. `aiTune` keeps only whitelisted keys and changes behaviour (a later `first` delays the first attack) |
| `test/rooms.test.js` (existing) | A client command with `t` in `SYSTEM_CMDS` is dropped |
| `test/campaign-rules.test.js` | The supply search and every cut case of 3.4. Starting strengths equal the table in 3.3. The enemy phase follows the order of 4.11 and is deterministic. A legal operation always exists. Anchor is never a strike target. Strike targeting and resolution. A defence won in person skips the next announcement. The Gathering starts the turn after Rootfall is first taken and stops at 3. A system lost to a strike becomes a Camp under an Organised commander. A cut-off system never changes owner by itself. The Bloom gains a pip on every turn, also after a defeat and a Withdraw. Wren Hold's deadline. The three Accord stances, the corridor and the closing of the offer. Board favour and both dispatches. A Withdraw before 6:00 does not count towards relief. Scripted policies that win every battle finish in the turn counts of 4.2 |
| `test/campaign-teaching.test.js` | The rule engine plays the balanced route turn by turn and checks every report: at most one beat, at most two status lines, and no header element or rule named before the turn that introduces it (4.2) |
| `test/campaign-setup.test.js` | Every number on a card equals the number in the setup built for it. Every system in supply and cut off, at support 1 to 3, at Bloom 0 to 3, and every defence at Garrison 0 to 3 builds a game with `scenarioSkipped === 0`, a supply limit at least 6 above the starting supply, and the same hash twice. The first-attack time on the card equals the merged `first` of the computer seat. Each threat mark of the measured cases of 9.3 is within one step of the measured band. The second road of 4.4 applies at Marrow Gate as a Fortress and nowhere else, and no approach to Marrow Gate is marked easier than one that was measured better |
| `test/campaign-story.test.js` | Every script entry names a known speaker, trigger kind and type id. Every radio line is at most 110 characters and every briefing at most 50 words. Every system has a briefing and both debriefs. Every beat has text |
| `test/director.test.js` | Each trigger kind fires once on a hand-made event list. Story lines are never dropped. A negative battle seed picks a valid bank variant |
| `test/tutorial.test.js` | The tutorial setup is deterministic. A bot issues the commands each step expects and every step completes in order. The battle is won within 15 game minutes. The failsafes fire in the situations of 7.5. An early win jumps to the debrief |
| `test/resume.test.js` | A game rebuilt from `{ setup, log }` reaches the same hash at the same tick, with system commands in the log. A changed build id or a hash mismatch reports "restart" |
| `test/campaign-store.test.js` | Save round trip for all three keys. An unknown version starts a new campaign without throwing |
| `scripts/e2e.mjs` (existing, not in CI) | New campaign, skip tutorial, open a card, launch, save and exit, continue (resume), withdraw, see the debrief and the next report. The tutorial panel never covers a highlight at a phone size |

### 10.3 Order of work

| Milestone | Content | Shippable result |
|---|---|---|
| **M1. Simulation support and the measuring tool** | `theme`, the seven maps, the scenario fields in `createGame`, `aiTune`, the two system commands, `SYSTEM_CMDS` in `rooms.js`, `test/scenario.test.js`. Also `src/campaign/map.js`, `setup.js` (`buildBattle`) and `scripts/campaignsim.mjs case`. **Then every row of section 6 is measured again from the repository and the tables of sections 3 and 6 are corrected before any rule is coded around them** | New maps in skirmish and online. Battle numbers that anyone can reproduce |
| **M2. Tutorial** | `LocalSession.system` and `resume`, `director.js`, `tutorial.js`, the tutorial panel and highlights, group chips, minimap targets, the radio panel and comms log, portraits, the Campaign button with only "Play the tutorial" | A playable tutorial from the home screen |
| **M3. Campaign rules** | `rules.js`, `store.js` with their tests, including the teaching test | Nothing new for players. The whole campaign is playable headless and by the test bots |
| **M4. Star map** | `campaign.js`, `starmap.js`, the target card, briefing, debrief, the enemy-phase animation, save and continue, Withdraw | A full campaign from the tutorial to Deepbriar with the standard script |
| **M5. Story** | `story.js` complete: beats, act cards, the relay choice, the decision and the epilogue. Then the Should list of 1.5 in its order | The campaign as designed |
| **M6. Calibration** | `campaignsim policy` and `odds`, the targets of 9.2 with both stand-in profiles, human playtests, docs and the backlog | Release |

Three engineers can work in parallel after M1: one on the tutorial and message interface (M2), one on the rules
(M3), one on the star-map screen against the M3 interfaces (M4).

### 10.4 Decisions fixed by this document

- The simulation gets no new victory rule, no timers and no scripts. Scenario data is applied once in
  `createGame`. The only additions at run time are two system commands, used by the tutorial alone.
- All campaign rules are pure functions of the saved state and the battle results. The only random draw is the
  campaign seed at creation.
- The star map has no hidden timers. Every state on it is either a property a system has now (owner, fort,
  Garrison, cut off) or one of three visible clocks (the Bloom, Wren Hold's deadline, the Gathering).
- All text is data in `story.js`. Nothing is written in code.
- Online play is untouched: no scenario, and system commands are rejected by the server.
- Difficulty (4.18) changes only what a battle starts with and how the enemy commanders are tuned, through the
  modifier list. Hard keeps the first release's kits, cards and marks unchanged (9.3 measures it).

---

## Appendix A. Design decisions and rejected critiques

The first revision was reviewed three times: for its strategic decisions (D), for feasibility in this codebase (F)
and by a paper playtest from a first-time player's seat (P). This appendix records what each point led to.

### A.1 What was cut, and why

| Cut from the first release | Why | Where it went |
|---|---|---|
| Par times and "decisive" victories | They paid out a Reserve on every easy win (D2) and read as a time limit to a beginner (P15) | Removed. The Later list keeps "par times" as an optional record, with no reward |
| The free Reserve after a defeat, worn targets, the Bloom pausing after a lost battle | Together they made throwing a battle the best move (D1, F2) | Removed. A defeat now gives nothing |
| Dig-in | It hardened the target the player was about to hit anyway (D10), and it was one more thing on turn 5 (P1) | Later list, with the corrected rule in A.3 |
| "Lightly held" systems and their timers | They made "let it fall, then retake it" free (D7) | Removed. A lost system is an organised camp at once |
| Surrender of cut-off systems | A free second operation every turn (D8) | Removed. Cut-off systems are weak and stay |
| The Relay (support in every battle), the Bastion | The Relay made Pale Ford the only sane first move (D5). The Bastion needed an "effective Garrison" | The Junction (local) and the Depot (once) |
| The second enemy commander in the finale | The stand-in lost every game against it, with every kit, so it could not be tuned (D9) | The Gate brood: units in Deepbriar's own kit |
| Strikes of strength 4, strikes every turn at Bloom 3, the defence of Anchor | A spiral for a slow player (D11) and a battle that could trap a weak one (F4) | Strength is capped at 3, the rhythm is fixed, Anchor is never struck |
| The odds table (about 4,000 headless games) | Six to ten CPU-hours, impossible states, not monotonic (F1, F9, D14) | Threat marks from a formula fitted to 84 measured battles, with an override table |
| Difficulty levels (Cadet, Veteran) and the Veteran second hub | Scope (F1). Cadet changed nothing in the first three battles (P4) | One difficulty and the Assist setting in the first release. Later replaced by three measured levels (4.18): the old difficulty is Hard, and Assist is part of Easy |
| Accord strikes, measured overrides, animated portraits | Scope (F1) | Should list |

### A.2 Review points and what was done

**Strategic decisions**

| # | Point | Decision |
|---|---|---|
| D1 | Losing is rewarded | **Accepted and taken further.** The Bloom ticks every turn. The defeat Reserve, worn targets and dig-in denial no longer exist. Relief counts only fought defeats (6:00 or elimination) |
| D2 | Reserves are free and always full | **Accepted.** No decisive victories. A committed Reserve is always spent. Reserves come only from the Board, the relay reward and the depot (4.12). *Not adopted:* keeping par at 1.3 × the median win time. Removing the timer was simpler and also answers P15 |
| D3 | The Pact is dominant and has no timing cost | **Accepted.** The offer closes when Act III begins. The price is Tallow Drift and Board favour, which means fewer Reserves. The Closing needs the Pact. *Not adopted:* "the host must be used within 3 turns", which is a counter to track; the closing date and the price do that work |
| D4 | The enemy stockpile does not predict difficulty | **Accepted.** Strength in ore replaces the stockpile. Feeding and the Bloom give standing units. Scattered banks are small. Support is 200 ore a side, the ore world 300. *Not adopted:* multiplying the shown number by a Command factor. The shown strength stays a plain sum so that the Why? rows add up; Command enters the threat marks instead |
| D5 | Turn 1 is solved: Pale Ford first | **Accepted.** Pale Ford has an Organised commander (4 of 8 on turn 1, 8 of 8 as the third system). Its site works only next to it |
| D6 | Site values are out of balance | **Accepted.** New values in 3.3, sized to about 300 to 500 ore each |
| D7 | Defend in person is dominated | **Accepted.** A lost system is a real battle to retake (at Bloom 1, 0 of 8 from Anchor alone and 2 of 8 with one site behind you). A defence won in person skips the next strike. *Not adopted:* "the site stays lost for 2 turns after a retake", a timer; the battle is cost enough |
| D8 | Surrender is a free second operation | **Accepted** (the reviewer's third option): cut-off systems never surrender |
| D9 | The map reduces to one route | **Partly accepted.** There are now three measured ways through the last act (Marrow Gate, the Pact host, Lantern Shoal), and Rootfall can be reached from Marrow Gate. *Not adopted:* making Rootfall optional. It is the keystone on purpose; 9.4 says what to try if that proves too narrow. Whole-route policies are milestone 6; the deciding battles of three routes were measured now |
| D10 | Dig-in aims at the wrong system | **Cut** from the first release. Corrected rule in A.3 |
| D11 | Bloom 3 is a death spiral | **Accepted.** Strike strength at most 3, a fixed rhythm, Anchor never struck, no Bloom on cut-off systems. Rootfall was measured at Bloom 2 and 3. *Not adopted:* relief removing a Bloom pip. The level never falls, which keeps the clock honest; relief lowers the enemy's Command instead |
| D12 | Relieving Wren Hold is free | **Accepted** through Board favour (−1 at the first launch) and besiegers that grow with the Bloom. *Not adopted:* moving the deadline. One review asked for turn 4, another for turn 7; it stays at turn 6 |
| D13 | Story choices carry no weight | **Accepted.** Board favour, the choice at Relay Six, and two endings that must be paid for before the finale |
| D14 | The odds label misleads | **Accepted.** No fixed step modifiers. Marks come from both strengths, fitted to measurements, with overrides for the misses. First-attack times are generated. *Not adopted:* showing "No data". A first-time player needs a mark on every card; the formula errs on the harsh side and is labelled as an estimate |
| D15 | No catch-up after Rootfall | **Accepted** as the Gathering (4.10). *Not adopted:* a Marrow Gate strike every turn, which would undo D11 |

**Feasibility**

| # | Point | Decision |
|---|---|---|
| F1 | Scope too large for one release | **Accepted.** See A.1 and 1.5. *Kept against the suggested cut list:* relief after two fought defeats, because it is what makes "the campaign cannot be lost" true, and it is a few lines of rule code |
| F2 | Withdrawing at once beats Stand by | **Accepted** (see D1). The threshold for a fought defeat is 6:00, not 3:00: a rush arrives around 3:50, so 3:00 could be reached by doing nothing |
| F3 | Quitting replays the battle for free | **Accepted.** A battle resumes from its command log. "Back to the star map" is Withdraw. *Not adopted:* a second restart counting as a defeat. A restart now happens only after a deploy or a hash mismatch, which is not the player's doing |
| F4 | The Anchor defence can trap the player | **Accepted.** Anchor is never struck |
| F5 | "Hostile" leaks rules onto a Neutral Accord | **Accepted.** "Enemy system" is defined in section 4, and the Accord strike has its own target rule |
| F6 | Gaps in the setup contract | **Accepted,** all five (5.1, 5.2) |
| F7 | Timing text wrong for Scattered systems | **Accepted** (4.7) |
| F8 | Line-bank index bug, false replay claim | **Accepted** (5.5) |
| F9 | The odds table and its test | **Accepted.** There is no table to be complete. Tests cover reachable states |
| F10 | Map fallbacks contradict the battle text | **Accepted.** All seven maps are Must |
| F11 | Tutorial details | **Accepted** (group chips, the nest at (54, 54), the controller ends the session, `system()` has its own queue) |
| F12 | Small inconsistencies | **Fixed,** or gone with the mechanic they belonged to |
| F13 | Calibration cannot be reproduced | **Accepted.** `buildBattle` and `campaignsim case` are in milestone 1, and section 6 is re-measured first |

**First-time player**

| # | Point | Decision |
|---|---|---|
| P1 | Turns 3 and 5 pile up new concepts | **Accepted.** One beat per report, the teaching order of 4.2, and a test that enforces it |
| P2 | Enemy ore on the map does not show difficulty | **Accepted.** Threat marks under every legal target, "You … vs Them …" on the first line, ranges for far systems, marks never hidden |
| P3 | The card fails the five-second test | **Accepted** (4.14, 8.2) |
| P4 | A jump in difficulty after the tutorial | **Partly accepted.** Tallow Drift is pointed out, Penn warns a minute before the first attack, tips have their own slot, Pale Ford's tower is on its card, and Assist gives real help (Assist is now part of Easy, 4.18). *Not adopted:* delaying the first attack to 7:00 in battle 1 for everyone. The two gentle targets already cannot attack before 8:00, and on Pale Ford the delay removed the risk the map needs there (measured 5 of 6) |
| P5 | Battle 2 is probably a rush under a deadline | **Accepted.** The besiegers attack from 4:30, or 7:00 when the relief is one of the first two battles, and the militia starts with turrets and six Riflemen. The deadline stays at turn 6 (see D12) |
| P6 | Ctrl+1 can cost the player the tab | **Accepted.** Group chips and Shift+number. The browser behaviour is to be verified in milestone 2; the fix holds either way |
| P7 | Chained and redundant tutorial steps | **Accepted,** except pausing the simulation while a build menu is open. `LocalSession` drops commands while paused, and the nest is dormant during those steps, so there is no pressure to remove |
| P8 | Too much text before the first click | **Accepted.** One card of two sentences, then step 0 |
| P9 | Progress lost when the page closes | **Accepted.** Battles and the tutorial resume. The result is saved before the debrief is drawn |
| P10 | Story lines are missed in combat | **Accepted.** Story lines are never dropped, stay longer on touch, and are listed in the debrief |
| P11 | Touch layout | **Accepted** (7.2, 8.2, 8.5) |
| P12 | Header meters before they are taught | **Accepted.** Each appears with its rule and explains itself when tapped |
| P13 | The briefing repeats the card | **Accepted.** Dialogue and objectives only; three screens between battles |
| P14 | Tutorial completion tests | **Accepted** (7.4, 7.5) |
| P15 | The par countdown pushes novices to attack early | **Accepted** by removing it |

### A.3 Rules for the Later list, corrected now so they are not rebuilt wrong

- **Dig-in.** If it returns: the target is the enemy system on your shortest path to Deepbriar that is *not*
  your best-supported legal target, so that hitting the easy target and stopping the dig-in are different moves.
  Only a win denies it.
- **Lasting damage from a failed assault.** Only for a fought defeat, only as destroyed towers (never ore), and
  never together with any reward for losing.
- **Difficulty levels.** Built (4.18): they change the first battles too, and were measured with both profiles of
  the casual stand-in (9.5).
- **Par times.** A record on the debrief only. No reward, and not shown during the battle.
