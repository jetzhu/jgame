# Rift Command, Chapter 2: "The Deep Draw" (integrated design, revision 2)

Written 2026-12-22 against commit 5413383. This is a plan only: no repository file was edited. It builds on
`chapter1-brief.md` and the three proposals in the same folder. "CAM x.y" means a section of `docs/CAMPAIGN.md`, and
"ADV x.y" means a section of `docs/ADVANCED.md`.

**Revision 2** answers the story/UX review and the engineering review. Every must-fix and every accepted should-fix is
folded into the sections below; Appendix A lists each finding, what was done, and the items rejected with reasons.
The first version is kept as `CHAPTER2.v1.md` in the same folder.

---

## 1. Summary and scorecard

### 1.1 In plain words

- **What it is.** Chapter 2 is a second campaign with its own star map. It picks up the Chapter 1 story eighteen months
  after the Throat, and it is the campaign where Deep Tier units appear. Chapter 1 stays Classic. Its rules, numbers,
  text and save format do not change.
- **The story in one line.** Relay Six was one of six relays. The other five ring a dead star in the **Deep Draw**,
  where the Board is finishing **the Sink**, an engine that drinks deep flux through every mouth of the Rift at once.
  Chapter 1 asked "what is the Rift for?" Chapter 2 asks "who gets to drink from it?"
- **What carries over.** Chapter 1 writes a small record of how it ended. Chapter 2 reads it through independent
  knobs, so all of Chapter 1's roughly 30 end states give a defined start. A player who has not played Chapter 1 picks
  one of three canon histories, each with its consequence printed on the button.
- **The map.** The map is a wheel. An outer ring of systems surrounds the **Sounding Line**, an inner ring of five
  relays, and the relays surround the hub, **the Blind Crown**, where the Sink stands. Each relay you take is a
  choice: **light** it (the Board pays you and the Sink drinks faster) or **dark** it (proof against the Board, trust
  from the two peoples, and the Sink drinks slower). Each relay also has one effect of its own, lit or dark.
- **New strategic systems.** Each one shows on the target card and changes the next battle through `buildBattle`:
  - the **Draw**, the clock that replaces the Bloom (darking relays slows it);
  - the **Workshop**, where Deep cores unlock Deep Tier one mechanic at a time;
  - ***Patience***, a Dockbarge that keeps its hull between battles;
  - **two Voices** and their Compacts;
  - **Recon**;
  - **Strand's Detachment**;
  - **Requests**;
  - an **Endings sheet** that shows every ending's gates and how fast the Draw is closing them.
- **The roads.** At the Act III **Hearing** you swear to the Board (the **Charter road**: defend the Sink at the
  finale), plead your way back if favour has run out, or you are in **Mutiny** (storm the Crown with the allies you
  made, or a militia if you made none). There are three endings: **The Deep Well**, **The Breaking** and **The
  Measure**.
- **Cost.** About 1.6-1.9 times Chapter 1's campaign build (the first version said 1.2; the engineering review
  re-sized it). One new battle map (with a fallback), one new structure type and ten small engine hooks (E1-E10), half
  of which fold into Deep Tier milestones M3, M4 and M7. Tuning takes **15-25 hours of host time**, about 4-6 calendar
  days on the shared host.

### 1.2 Scorecard of the three proposals

Each score is out of 10. For the two cost rows, a higher score means cheaper.

| Criterion | Story first ("The Deep Draw") | Strategy first ("The Undershelf") | Reuse first ("The Sounding") |
|---|---|---|---|
| Story quality and continuity | **9.** It answers nine of the brief's twelve loose threads (Relays One to Five, who ordered the drill, minds made of flux, Penn's listening, Strand's beacon). Every Chapter 1 ending changes the mood. The antagonist asks a real question | **7.** The sincere antagonist works and Hale defects well. But the cast is crowded: four new voices, plus a ship captain who competes with Varga | **7.** The choice between the Brood and the Lattice is fresh. But the Board is always the enemy, so Chapter 1's obey-or-defy theme is lost. The Well start forces a break on turn 2 |
| Strategic depth | **8.** Light or dark relays, trust, the Hearing, persistent hull, fog, the Column | **9.** The richest: the currency has competing uses, the Workshop shows the verdict it would give, typed Reserves, intel levels, deep lanes, a second front | **7.** Bounded: it keeps two levers per battle row and makes the two Pacts exclusive |
| Readability on a phone | **6.** Five header chips, plus a Voices row and three bottom sheets. The wheel fits a portrait screen | **5.** Casks, quotas, feeding the drill, the Workshop, the Halfpenny, three intel levels, the front and requests all compete for attention | **8.** One Orders sheet. The Detachment's result is printed on the button. There are few counters |
| Teaching Deep Tier | **8.** The Proving teaches casters. Each research item teaches one mechanic. There is a pacing guard by turn | **9.** The **throttle**: at most one unseen enemy mechanic per battle, enforced inside `buildBattle` | **8.** Each unlock arrives with a pre-placed pair in the next battle. Destroy objectives |
| Originality | **8.** Original names, but "Executor" is a rank used in a well-known RTS, and "the Hollow Crown" is a known title. Both are renamed here | **8** | **7.** "Fathom Gate" echoes Chapter 1's Marrow Gate |
| Engineering cost | **5.** Five goal kinds, two enemy seats, a new map, Column orders, trust and fog | **4.** Reveal tiles, tunnel starts, two or three new maps, seeded rolls | **8.** No new map is required and there is one objective kind |
| Tuning cost | **5.** Two finales (one with two enemy seats), about 70 rows, legacy variants | **4.** About 110 rows, six policies, 10-12 hours of host time | **8.** About 56 rows and 5-8 hours. But Act I and Act II battles are put on 144-160² maps, which makes them long on phones |
| **Overall** | **8.0** | **6.5** | **7.5** |


### 1.3 How the integrated design was put together

- **The spine is Story first.** The user asked for a story that extends the classic line, and this proposal is the
  strongest continuation. It also keeps Chapter 1's obey-or-defy structure while adding a third way (The Measure).
- **It is trimmed with Reuse first's discipline:**
  - Two goal kinds (`destroy`, `survive`) plus an optional `guard` loss rule. The proposal had five kinds.
  - The Hearing is the only point where the Board can turn hostile.
  - Recon replaces fog.
  - Strand's front is deterministic, with its result printed in advance.
  - *Patience*'s hull moves in four bands.
  - No big map is used before Act II's late battles.
  - One new structure type serves both finales.
- **Grafted from Strategy first:**
  - the **throttle**, widened in revision 2 to *one new thing per battle*, yours or theirs;
  - the Workshop's **"helps" verdict** (the target card rerun with the hypothetical roster);
  - *Patience*'s **risk line**;
  - **at most one strike lands per turn**;
  - the **returning-player teaching variant**;
  - the shared **Chapter 3 hook card**.
- **Grafted from Reuse first:**
  - each unlock arrives with **a pre-placed pair** of that unit;
  - Penn's **recon flight** and its flak risk;
  - **the Detachment**;
  - the "Fields:" **roster chips**;
  - the `x_governor` objective structure (from its relay mast);
  - the **three-place legacy write** (at the decision, before a reset, and as a backfill).
- **Renamed for originality or clarity:**

  | In the proposal or v1 | In this design | Why |
  |---|---|---|
  | Executor Brask | **Commissioner** Ottilie Brask | "Executor" is a rank in a well-known RTS |
  | the Hollow Crown | **the Blind Crown** | "The Hollow Crown" is a well-known title |
  | the Kettle | ***Patience*** | Clashes with Kettle Yard and the `kettle` map id |
  | Lamp Sound | **Chalk Sound** | Too close to Lantern Shoal |
  | Fathom Gate | **Fathom Weir** | Too close to Marrow Gate |
  | Sallow Pit (v1) | **Cullet Pit** (id `cullet`) | Too close to Chapter 1's Tallow Drift. "Ashkeel" was rejected as too close to the Ashen Crossing map |
  | Spindle Reach (v1) | **Spindlewood** (id `spindle`) | "the Reach" means the Cinder Reach |
  | the Charter Reach (v1) | **the Gilt Marches** | Same reason |
  | Charter Yard (v1) | **Charter Slips** (id `charter`) | Too many "Yard" names (Kettle Yard, Command Yard, the `yard` map) |
  | Mirror Fen (v1) | **Mirror Flats** (id `mirror`) | Two "-fen" names with Quillfen |
  | First Light (v1) | **Oldlight** (id `firstlight`) | A common game and expansion subtitle |

---

## 2. Story

### 2.1 Premise

- **Time:** eighteen months after the decision at the Throat, whatever that decision was.
- **The Undertow.** One night every flux vent in the Cinder Reach goes cold for a minute, then roars back. The Board
  calls it the Undertow and sends the 3rd Drill Corps to "secure the Sounding Line".
- **Place:** the **Deep Draw**, 16 systems around **the Blind Crown**, a burnt-out star with a hole where its heart
  was. The only way in is past Deepbriar, through the old Corps survey lane beside the Throat. That lane is open in
  every ending, including The Closing.
- **The secret, learned in play:**
  - The Rift has six mouths. The Throat was the sixth, and Relay Six guided Wellspring into it. The other five mouths
    lie in the Deep Draw, each under a relay of the **Sounding Line**.
  - **The Sink** is Wellspring's successor. Wellspring blasted the Rift wider. The Sink drinks the **deep flux**, the
    layer under the far side, through all five mouths at once. Every Undertow was a test pull, and Brask signed each
    one (beat `logs_signed`: she owns it).
  - **Why the Reach still needs it after The Closing.** The Throat fed the Reach; the other five mouths feed nothing of
    the Union's. The Sink is the Board's plan to make them feed it. One line says so in the Closing legacy (beat
    `six_mouths`).
  - **The Deepbriar drill was no accident.** Thirty-one years ago surveyor **Ansel Mott** found deep flux here. His
    Ledger answers brief loose thread 9 in full: the order to site the drill and write "rock" came from the Board's
    Survey Office, on a director's desk long since emptied. The survey the order cites is older still, and carries a
    stamp no office owns: **Survey Zero**. That stamp is the one Chapter 3 mystery (9.3).
  - The Thornkin who never made it up the Throat live in the Deep Draw. The deep flux is their last water.
  - The Lattice is flux that cooled into minds. **Any loss of flux kills it slowly, and the Sink kills it fast.** The
    Closing would have dimmed it over a generation. Ilun knew, did not say, and pushed for the Closing anyway: she chose
    to dim her own kind to heal the far side. Her `ilun_truth` admission is courage, not a confession of a trick
    (loose thread 5).
  - Every Deep Tier machine (the Crane Hall, the Breaker, the Dockbarge) runs on deep flux. Every new tool comes from
    the thing you are fighting over.
- **The moral shape:** Commissioner Brask is not a liar like Hale. She asks a real question: *"Eleven million homes
  run on flux. Name the ones you would turn off."* She signed every test pull knowing what a minute of cold costs, and
  says so. The Measure is the only ending that answers her question in full.

### 2.2 How each Chapter 1 ending carries over

Chapter 1 is reduced to independent knobs. Each Chapter 2 rule reads exactly one knob, so all ~30 end states are
defined by construction. Invalid combinations cannot occur: The Watch implies the relay was shut, and The Closing
implies the Pact. **No legacy may close an ending by arithmetic alone**: legacy Draw pips are capped at +4 in total,
and the `campaign2-reach` test (11.5) proves every start can still reach every ending its rules allow.

| Knob | Value | Chapter 2 start | Story change |
|---|---|---|---|
| **Ending** | The Well | The Draw starts with **+4 pips** (half a level). Thornkin **hunger +1** (strike strength +1, at most 3). Favour +1 (at most 3) | Wellspring ran at full scale. The Board is loud. Old Marrow is silent, and Burl is alone and angry |
| | The Watch | Hale can testify (the `quiet_word` request, 5.9) | An uneasy peace. Old Marrow watches the Throat. Burl is "the singer's seed", sent to the cold stars |
| | The Closing | Burl trust +1 (applied when Burl first speaks). The Landing gives no flux (the Throat is shut) | The Board lost the Reach's future and is rushing the Sink. Burl was left behind when the door closed |
| **Accord stance** | Pact | The Lattice is neutral. The Facet Compact needs trust 1, not 2. Ilun advises from turn 4 | Ilun admits what The Closing would have cost her own people, and that she asked for it anyway |
| | Neutral | The Lattice is neutral, with standard values | Orune reveals the cost. Ilun stays distant |
| | War | The Lattice is hostile from turn 1 (strikes from turn 4). Orune's trust starts at −1. Ilun mediates once: **the first relay you dark gives Orune trust +1 extra** | Ilun "remains, and watches" |
| **Chime Deep** | taken (War only) | Every Lattice bank −20 % | The Ninth Facet is dark. Ilun speaks from a single shard |
| **Relay Six** | shut | Proof +1 | Varga kept a copy of the logs |
| | restored | The Draw starts with **+2 pips** (within the +4 cap). Varga has one guilt beat | "I switched it back on myself. I'd like to switch something off." |
| | never reached | Nothing | Penn still carries a charge casing |
| **Wren Hold** | saved | Strand is with you from turn 1; his token and Join toggle show once he reports (from turn 5, 2.6; C7 pacing); his Take and Raid orders open with the teaching order (6.4) | Wren Hold is planting again. Strand came anyway |
| | never relieved (besieged at the end; Chapter 1's 'never' panel) | Strand from turn 3 | "We walked out the far end once somebody opened it." |
| | fallen | The Quillfen battle becomes **The Beacon**. Win it and Strand joins | His beacon was real. He led survivors down the Thornkin tunnels |
| **Board favour** | 0-3 | Starting favour = clamp(favour, 1, 3), then the ending's change | Hale's tone |
| **Reserves left** | 0-2 | 1 Reserve, or 2 if Chapter 1 ended with any | — |
| **Captured tech** | Weapons I, Armor I | Kept as starting levels | Varga: "We kept the Accord's homework." |
| **Medal** | Gold | +1 Deep core at the start | "The Corps remembers." |
| **Level** | Easy, Standard or Hard | Preselected | — |
| **Seed** | — | The Chapter 2 seed is `hash(c1.seed, 2)` | — |

**Hale is in every run.** His post, title and speaker entry (`full`) depend on the Chapter 1 ending. Chapter 2's
`SPEAKERS` picks the entry by legacy; the colour and glyph stay Chapter 1's.

| Ending | Hale is (`full`) | His arc |
|---|---|---|
| The Well | **Deputy Commissioner Hale Corvane**, Brask's second, promoted | The smiling tempter. On a Mutiny: "Regrettable. I did like you, Commander." |
| The Watch | **Liaison Hale Corvane**, demoted after his review | The only Board man who changes. He can testify (proof +1) and, in a Mutiny without a Compact, brings defectors (5.5) |
| The Closing | **Security Chief Hale Corvane**, Charter Guard, on his last chance | The bitterest: "You shut the Throat. Let us call it even when the Sink runs." |

### 2.3 Cast

**Returning (six).** Colours, glyphs and voices are unchanged from Chapter 1's `SPEAKERS`, except Hale's `full` name
(2.2).

| Id | Name | Chapter 2 role | Growth |
|---|---|---|---|
| `varga` | Chief Engineer Ilse Varga | Advisor and the footer line. She runs the **Workshop** | From conscience to leader. In a Mutiny she quietly edits the Long Haul's registry so that *Patience* stays the Corps' |
| `penn` | Lt. Dario Penn | **Recon** flights, sightings and markers. He names *Patience* | His secret listening pays off. He is the first to say that the Lattice song and Burl's sound alike |
| `hale` | Hale Corvane | See 2.2 | One possible redemption, in the Watch legacy |
| `strand` | Colonel Marek Strand | Commands the **Detachment** (the Wren militia) | Terse and tired. If he was lost in Chapter 1, finding him is an Act I set piece |
| `ilun` | Speaker Ilun of the Ninth Facet | A mediator, rarely heard | Admits what she hid and why. Asks you to save the First Facet, which she disagrees with |
| `marrow` | Old Marrow | At most one line per act | Watch: speaks at the end. Well: silent, then one word. Closing: heard once, from the far side |

**New (four).** Text rules are unchanged: the Commander never speaks, and text lives only in a story module.

| Id | Name | Side | Role | Voice | Portrait |
|---|---|---|---|---|---|
| `brask` | **Commissioner Ottilie Brask** | Union Board | Runs Project Undertow, the Sink and the Charter Guard. **The antagonist** | Warm, direct, sincere, never contemptuous. Talks in homes and winters, not assets. Owns her choices. "I keep them warm, Commander. What do you keep?" | **ivory `#f1ead6` with a gold rim**, keystone glyph, high collar, Board blip |
| `mott` | **Surveyor Ansel Mott** | Union exile | Sited the Deepbriar drill. Holds the **Ledger** (the survey of all six mouths) at Plumb Station | Old, exact, guilty. Short sentences with figures in them. "Depth four thousand. They told me to write 'rock'." | **weathered copper `#c08a6a`**, plumb-bob glyph, spectacles |
| `burl` | **Burl** | Thornkin | A young Rootmaw grown in Old Marrow's amber. Speaks for the broods that never went home. Calls Marrow **"the singer"** (never "the old one": in Chapter 1 that is the thing that fell at Deepbriar) | Marrow's style (lower case, fragments, only full stops, italics, a wobbling frame), but says **"i", not "we"**. Says "we" only in The Measure | **amber-green `#a4c84a`**, seed glyph, small tendrils |
| `orune` | **Eldest Orune of the First Facet** | Lumen Accord | A Gloriole, the oldest Lattice mind. **"It"** in all text. It is going dark as the Sink drinks | Slower and colder than Ilun. Speaks of humans in the past tense. "I was cold stone when your kind learned fire." | pale violet `#b6a8f0`, many-facet glyph, a crown of shards |

**Colour rule.** Every pair of speakers that can share a channel differs by at least 0.09 in OKLab distance (Chapter
1's closest pair, Penn and Ilun, is 0.096). The new colours were chosen with that measure: the closest new pairs are
Mott–Varga, Mott–Marrow and Burl–Hale at 0.104. Brask and Hale also differ in glyph family (keystone against diamond).
A `campaign2-story` test checks the rule.

**Factions on the map:**

| Power | Faction | Who | Stance at the start | Can become |
|---|---|---|---|---|
| P | Forge | You (the 3rd Drill Corps) | — | — |
| B | Forge, gold trim | **The Charter Guard**, the Board's own army | Board: its systems block your lanes and cannot be assaulted | **Charter** (an ally, after you swear or plead) or **Mutiny** (hostile) |
| T | Thornkin | The deep broods (Burl) | Hostile | Neutral under the **Root Compact** |
| L | Lumen | The First Facet (Orune) | Neutral (hostile after a Chapter 1 War) | Neutral under the **Facet Compact**. Turns hostile if you assault it, or at Draw 3 |
| I | Forge | Plumb Station (Mott), besieged | Independent | Yours if relieved. A Thornkin Camp if it falls |

### 2.4 Acts

Acts follow how far into the map you are, not a fixed battle list, as in Chapter 1.
- **Act I, "Aftershock".** Turns 0 to about 5, on the outer west: Cullet Pit, Plumb Station, Quillfen and Hushwater.
  - The Proving: a brood surfaces at the Landing's vent while Brask watches; it teaches casters.
  - Cullet Pit: a brood drinking from a dead relay pylon's cable.
  - Mott calls for help, and the Ledger choice follows.
  - Strand joins.
  - Penn's first look at the wheel: "Five lights round a hole. Four lit. No, three. It's blinking, Commander."
  - It ends when you first hold a Sounding Line system, or at the end of turn 6.
- **Act II, "The Sounding Line".** About turns 5 to 10.
  - The Act II card: Hale's dispatch of siege kits "for the Line". The Crane Hall appears in the Workshop.
  - **The first relay is opened.** Its logs show that every Undertow was the Sink, and Brask owns it. The first
    light-or-dark choice, with the Draw explained.
  - *Patience* comes down from the Long Haul.
  - Burl's and Orune's first words. Ilun's admission. Requests. The Compacts open at trust 2.
  - From the Act II card, Brask's voice sheet previews the Hearing.
  - It ends when you hold two Sounding Line systems once turn 8 has ended, or at the end of turn 11 (12.3 #36).
- **Act III, "The Sink".** About turns 10 to 15.
  - **The Hearing** (the Act III card). Brask summons you by link. **Swear** (no Compact, favour 1 or more),
    **Plead** (no Compact, favour 0: pay with proof), or **Refuse**. Swearing or pleading puts you on the **Charter
    road**. Refusing, or holding any Compact, puts you in **Mutiny**.
  - The far ring: Amberdeep (Burl's nursery and its Rootmaw keeper), Oldlight (Orune's seat and its Gloriole elder),
    and Charter Slips (the Guard's dry dock).
  - The finale at the Blind Crown, then the decision.

### 2.5 Finales and the decision

**The Sink Governor** is the Board's lock on the Sink's valve, not the valve itself. While it stands, only the Board
can set the Sink. Whoever breaks it, or holds it, decides what the Sink does next. Both finales turn on it.

| Road | Finale | Shape |
|---|---|---|
| **Charter road** | **The Last Draw** (op `hold`) | The Sink fires in full. You hold the Governor for 14:00, with the Charter Guard beside you, against the broods and the First Facet together (two enemy seats on one team). Each enemy is sized by its own supplied systems next to the Crown, and by the Draw |
| **Mutiny** | **Storm the Crown** | Assault the Guard's last fortress and break the Governor, the Board's lock. The valve is then yours to set. Allies come from what you built: Strand, Burl's brood and Orune's host, at most two of them. **With no Compact**, a militia always joins (5.5) |

The staging of Storm the Crown is an industrial fortress around a machine, never a sacred site or a last stand at a
holy place (see note 26 in Appendix A).

The decision comes after the finale, as in Chapter 1:

| Ending | Needs | What happens | Closing card (at most 40 words) |
|---|---|---|---|
| **The Deep Well** | Always offered | The Sink runs in full. The Reach is warm for a century. The deep broods starve, and the First Facet goes dark | *The Reach stayed warm for a hundred winters. Under the far side, the deep went cold, and nobody went down to look.* |
| **The Breaking** | Proof 3 or more on the Mutiny road; **on the Charter road proof 4 on Easy, 3 on Standard and Hard** (C8, 12.3 #39; the lowest level fought, as the medal reads it; shown on the Hearing card) | You break the Sink. The Board falls in a review. The Reach dims, or keeps dimming after The Closing | *The Sink came down in one long night. The Board came down in a longer year. The Reach learned to be cold.* |
| **The Measure** | Both Compacts, Draw 3 or less, and Storm the Crown won | The Sink is turned down to a measured draw, shared by three peoples | *Three peoples shared one well and argued about it every year. That was the peace.* |

- **The Breaking on the Charter road** is possible, but it is a betrayal, so it needs airtight evidence (proof 4 on Easy;
  3 on Standard and Hard since C8, where proof 4 came too late for the road's own policy, 12.3 #39). The
  Mutiny road earns an extra proof at Charter Slips (the Board's own files, 5.12). Brask: "You held it for fourteen
  minutes just to break it yourself?" Varga: "Somebody had to hold the door while I found the switch."
- **The Deep Well after a Compact** is a broken word, and the game says so. The ending panel changes (9.2): Burl:
  "you said share." Orune says nothing; its frame goes dark. The epilogue records "The Compacts were broken at the
  Crown."

### 2.6 Beats on the standard timeline

Each report plays one beat and each debrief plays one beat, in a fixed queue order, as in Chapter 1.
- **Report queue:** `ring`, `mott_call`, `column`, `draw`, `burl`, `patience`, `recon`, `orune`, `ilun_truth`,
  `hearing_preview`, `desperate`, `plumb_fallen`.
- **Strand's `column`** (C7 pacing): from turn 5, and not in a report where a voice's first beat (`burl`, `orune`) is
  due; on a fast route the Ledger, the Workshop, the first light-or-dark card and *Patience* take turns 1-4.
- **Debrief queue:** `drinking2`, `strand_found`, `act2`, `logs`, `logs_signed`, `six_mouths`, `hale_review`, `act3`,
  `three`, `crown`.

| When | Beat | Sample line (each at most 110 characters) |
|---|---|---|
| Opening card | `undertow` | *Eighteen months after the Throat, every vent in the Reach went cold for a minute, then roared. Follow it down.* |
| Turn 0 | `proving` | Brask: "Commissioner Brask, Project Undertow. Eleven million homes run on flux, Commander. I keep them warm." |
| Turn 0 (Well) | `proving` | Hale: "Output up four hundred percent, Commander. Then last night: zero. For one whole minute." |
| Turn 0 (Watch) | `proving` | Varga: "The Throat's been quiet since last spring. Last night it breathed in. I don't like a hole that breathes." |
| Turn 0 (Closing) | `proving` | Varga: "The Throat's been shut a year and a half. Last night every vent in the Reach coughed anyway." |
| Turn 1 | `ring` | Penn: "Five lights round a hole. Four lit. No, three. It's blinking, Commander." |
| First system gained | `drinking2` | Penn: "They're round the dead pylon, Commander. Drinking the cable. Like back in the Reach, only thinner." |
| Turn 3 | `mott_call` | Mott: "Ansel Mott. Surveyor. Thirty-one years ago I picked the spot at Deepbriar. They told me to write 'rock'." |
| Strand reports (turn 5 or later) | `column` | Strand: "Wren militia, reporting. You'll want someone on the other road. That's us." |
| Strand joins (never relieved) | `column` | Strand: "We walked out the far end once somebody opened it. Wren militia, reporting." |
| First light-or-dark card | `draw` | Varga: "Every lit relay pulls a little more. That gauge is how much. Every dark one pulls a little less." |
| Turn 6 (Watch) | `burl` | Burl: "i was in the amber. the singer sang me. then the song turned to the throat. are you the ones who burn." |
| Turn 6 (Well) | `burl` | Burl: "i was in the amber. the singer sang me. then the song went quiet. are you the ones who burn." |
| Turn 6 (Closing) | `burl` | Burl: "i was in the amber. the singer sang me. then the song went far. are you the ones who burn." |
| First relay opened | `logs` | Varga: "Test pulls. Every Undertow since spring, logged and signed. It's not the Rift breathing. It's us." |
| The next debrief | `logs_signed` | Brask: "I signed every one. A minute of cold, so a century stays warm. I would sign them again." |
| Closing legacy, after `logs` | `six_mouths` | Mott (Varga if Mott is gone): "The Throat fed the Reach. The other five feed nothing of ours. Until the Sink." |
| The light-or-dark choice | — | Brask: "Light it, Commander. Winter is long in the Reach." |
| *Patience* joins | `patience` | Penn: "She's slow, she's ugly, she fixes everything. I'm calling her Patience." |
| Turn 8 | `recon` | Penn: "Give me one hop a turn and I'll tell you what's waiting. Not the flak, though. I don't fly into flak." |
| First Lattice battle, or turn 8 | `orune` | Orune: "I was cold stone when your kind learned fire. Now I am going dark. You are the reason, or the cure." |
| Pact or War legacy, after `orune` | `ilun_truth` | Ilun: "I said the Closing would heal the far side. I did not say it would dim my kind. I asked anyway." |
| Watch legacy, a relay darked | `hale_review` | Hale: "I have read my review, Commander. All of it. I would rather not be its footnote." |
| Act II card, on Brask's sheet | `hearing_preview` | Brask: "When I call you in, I will ask one thing. Think about your answer before I ask." |
| Draw level 3 | `desperate` | Orune: "The light is thin. We will not wait for the Loud to choose." |
| Act III card | `hearing` | Brask: "Swear to the Charter and the Corps eats for a century. Refuse, and you are a deserter with a nice ship." |
| Plead | `plead` | Brask: "Your engineer's copies, and the Ledger. Thank you. That is what a second chance costs." |
| Mutiny | `mutiny` | Varga: "Board's cut our pay. Patience is still ours. I checked the registry. I may have edited the registry." |
| Sworn | `sworn` | Brask: "Good. Now hold the Crown when it fires. Everything that hates us will come at once." |
| Both Compacts | `three` | Penn: "Commander, the bells and the roots. Listen. They're singing the same tune." |
| Crown taken or held | `crown` | Burl (if compacted): "the warm is here. under the gold. do not drink it all." |

**More sample lines:**
- **Patience under 50 % hull:** Varga: "She's leaking, Commander. Bring her home or bring me a bucket."
- **First Board shells:** Varga: "Their shells can't land close. Get under them."
- **Recon over Board space:** Penn: "Charter airspace. They don't shoot, they just jam me."
- **Hungry Walk win:** Burl: "you came. nobody comes."
- **Oldlight won:** Orune: "You put out a star. I felt it."
- **Amberdeep, Burl trust 1 or more:** Burl: "do not. it is the singer's keeper."
- **The Deep Well:**
  - Brask: "Eleven million homes stayed warm. Thank you, Commander."
  - Burl: "cold. so cold. where is the floor." (after a Root Compact: "you said share.")
- **The Breaking:** Brask: "I asked you which homes. You did not answer. You only broke the question."
- **The Measure:**
  - Varga: "We learn to build lean. We've done it before."
  - Orune: "Three voices. One measure. The light keeps."
  - Burl: "we. not i. we."

---

## 3. Starting without Chapter 1

### 3.1 Chapter select

The Campaign screen shows two cards: **Chapter 1: The Cinder Reach** and **Chapter 2: The Deep Draw**.
- Chapter 2 is never locked. Until a legacy exists, its card says "Finish Chapter 1 to carry your choices".
- **New to Rift:** if `profile.tutorialDone` is false, the Chapter 2 card adds one line and a button: "New to Rift?
  Play the Kettle Yard drill first (5 min)." The drill is Chapter 1's existing tutorial; finishing it sets the same
  flag. The Proving does not re-teach select, mine, build and supply.
- **With a recorded legacy:** a one-screen recap shows five short lines ("You shut Relay Six.", "Wren Hold is planting
  again.", ...), a **Continue the story** button, and a small "Start from a different history" link.
- **Without one:** three recap panels tell Chapter 1 in brief (Kettle Yard, the swarm that was drinking, Wellspring,
  the Throat), then the canon picker.
- **Continue** on the title screen resumes the chapter played last (a `profile.lastChapter` field); the Campaign screen
  shows both chapters' progress.

### 3.2 Canon picker

Each option prints its consequence under its one line, so no history closes a road silently. The line glosses each
name at its first mention (Hale, the Lattice, Orune, Strand, Varga): a newcomer meets none of them before the picker
(C8 review; `ch2/story.js` `CONSEQUENCE`, checked by `campaign2-story`).

| Option | Sets | One line | Consequence line |
|---|---|---|---|
| **The Watch** (preselected, "Suggested") | watch, relay shut, neutral, Wren Hold saved, favour 1, 1 Reserve, no tech | *You shut Relay Six and left the Rift open, watched and quiet.* | "Every road is open. Hale Corvane of the Union Board may testify. Varga, your chief engineer, kept the relay logs: you start with 1 proof, evidence against the Union Board." |
| The Well | well, relay restored, war with Chime Deep taken, Wren Hold fallen, favour 3, 2 Reserves, Weapons I and Armor I | *You obeyed the Union Board. Wellspring runs at full scale.* | "The Sink is already drinking and Relay Six feeds it: the Draw (the Sink's pull, 8 pips to a level) starts 4 pips up, the most a history can give. The Lattice, the crystal minds of the Lumen Accord, is at war with you, and Orune, eldest of its First Facet, starts at trust -1. Colonel Strand of Wren Hold is lost somewhere below: the Quillfen battle becomes The Beacon, a rescue. Win it and he joins you. The Measure, the ending that shares the Sink, is the hardest road." |
| The Closing | closing, relay shut, pact, Wren Hold saved, favour 1, 1 Reserve, no tech | *You made peace with the Lumen Accord and closed the Throat.* | "The Lumen Accord trusts you; the Union Board does not. No flux from the Landing, your home base. Varga, your chief engineer, kept the relay logs: you start with 1 proof, evidence against the Union Board." |

- **Why The Watch is suggested:** it keeps every Chapter 2 option open at standard values, and it is the middle road.
- **"Choose every detail"** (advanced) sets the knobs one by one. Invalid combinations are greyed out, with the reason.
  The consequence line is rebuilt from the chosen knobs.
- **A recorded legacy** shows the same consequence line in its recap.
- **A chosen history** is stored with `source: 'chosen'`. It plays the same way, but it does not count toward the Long
  Haul ribbon (9.1).
- **Known gap:** a player who finished Chapter 1 and then started a new Chapter 1 run before the C0 deploy has no
  record, so they get the picker. This is accepted; the picker's Watch default is close to most real runs.

### 3.3 Re-teaching for newcomers

Without `profile.legacy.c1` (Chapter 1's own `seen.beats` live in its save and are lost on a reset, so they are not
used), the first report that uses supply, Garrison, strikes, Reserves or Board favour adds one extra Varga sentence.
These are Chapter 1's `TEACH` texts, shortened. Nothing else changes.

---

## 4. The star map

### 4.1 How it differs from Chapter 1

| | Chapter 1 | Chapter 2 |
|---|---|---|
| Shape | A west-to-east chain with three roads | **A wheel**: an outer ring, the Sounding Line (an inner ring of five relays), and the hub |
| Centre | Nothing | **The Blind Crown**: a black star with a gold rim. It glows brighter with each Draw level. Tapping it opens the **Endings sheet** (10.1) |
| Special line | None | **The Sounding Line**: a thin ring through the five relays. A lit relay is gold and pulses toward the hub; a dark one is grey. Each relay carries a lamp badge, R1 to R5 |
| Regions | Rings by depth | Three shaded regions: the **Rootlands** (north, amber), the **Glasswaste** (south, teal) and the **Gilt Marches** (east, gold) |
| Lanes | One kind | Normal lanes, plus two **root lanes** (amber, dotted) that open only under the Root Compact (one also opens when Fathom Weir is darked) |
| Tokens | None | ***Patience*** (your Dockbarge) and **the Detachment** (Strand) |
| Callback | — | The Landing sits on the left edge with Chapter 1's Throat icon, and the Cinder Reach is ghosted beyond it |
| Shape on a phone | Wide | Roughly square, so it fits a portrait phone. Short labels (4.3) |

### 4.2 Sketch

```
                  QUILLFEN ─────────── SPINDLEWOOD ─────── AMBERDEEP (T cap)
                ╱    ┊root               │                    │
          CULLET     ┊             ┌── LADDER(2) ──┐          │
         ╱    │╲     ┊            ╱       │         ╲         │
        ╱     │  GALL(1) ────────╯     ╔══╧══╗       FATHOM(3) ── CHARTER SLIPS (B cap)
  LANDING     │      ╲ ───────────────║CROWN║──────╱              │
   (P cap)    │      ╱ ───────────────╚══╤══╝──────╲              │
        ╲     │  CHALK(5) ─────────╮     │           ╲            │
         PLUMB     ╲                ╲── MIRROR(4) ── OLDLIGHT (L cap)
             ╲                             │        ╱
              HUSH ─────────── SHARDMERE ──┴───────╯
  Numbers are relays. The root lane Cullet┊Fathom runs under the Crown; Quill┊Amberdeep runs along the north edge.
```

### 4.3 Systems

- **Coordinates** use Chapter 1's 0-100 grid.
- **Fort, Command and doctrine** use Chapter 1's tables (CAM 4.5-4.7) plus the new rows in 5.11.
- **Banks** are starting values. They are higher than Chapter 1's because Deep Tier units cost more. Final numbers come
  from campaignsim (8.3).
- **The order of `SYSTEM_IDS`** (the # column) breaks every tie.
- **Short labels** (the "Short" column) are used on phones and wherever a full name would clip; relays add their lamp
  badge (R1-R5). Full names appear on the card.

| # | Id | Name | Short | Region | x,y | Links | Starts as | Battle map | Site (while held in supply) | Bank | Fort | Command | Doctrine |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | landing | Deepbriar Landing | Landing | — | 6,50 | cullet, plumb | **P capital** | kettle 64² (the Proving only) | Long Haul mooring: *Patience* repairs +25 % more. +100 flux in every battle (none after The Closing). Never attacked | — | | | |
| 2 | cullet | Cullet Pit | Cullet | Rootlands | 20,32 | landing, quill, gall | T | drift 64² | Amber seam: +1 Deep core, once. The Root Compact's price | 200 | Outpost | Scattered | Garrison |
| 3 | plumb | Plumb Station | Plumb | — | 20,68 | landing, chalk, hush | **I** (besieged) | yard 96², 4 starts (Mott on start 1) | Sounding mast: exact strength on every system. The Ledger | 350 | Siege camp | Scattered | Siege |
| 4 | quill | Quillfen | Quill | Rootlands | 30,12 | cullet, spindle; root lane to amberdeep | T | duel 64² | Old Corps radar: Recon reaches 3 lanes. The Beacon (if Wren Hold fell) | 300 | Camp | Scattered | Garrison |
| 5 | hush | Hushwater | Hush | Glasswaste | 32,86 | plumb, shardmere | L | ford 64² | Glass springs: +150 flux | 300 | Camp | Organised | Choir |
| 6 | gall | Gall Barrow (Relay One) | Gall | Line | 40,34 | cullet, ladder, chalk, crown | T | crossing 96² | Relay | 500 | Fortress | Organised | Fortress |
| 7 | chalk | Chalk Sound (Relay Five) | Chalk | Line | 42,66 | plumb, gall, mirror, crown | L | verge 96² | Relay | 500 | Stronghold | Organised | Choir |
| 8 | ladder | Brine Ladder (Relay Two) | Ladder | Line | 60,24 | gall, spindle, fathom, crown | **B** (lit) | rim 96², 4 starts | Relay. Charter depot: one Reserve, once | 600 | Stronghold | Organised | Audit |
| 9 | fathom | Fathom Weir (Relay Three) | Fathom | Line | 76,40 | ladder, amberdeep, charter, crown; root lane to cullet | T | sluice 144² | Relay | 750 | Fortress | Elite | Warren |
| 10 | mirror | Mirror Flats (Relay Four) | Mirror | Line | 66,68 | chalk, shardmere, firstlight, crown | L | folds 136² | Relay | 700 | Stronghold | Elite | Choir |
| 11 | spindle | Spindlewood | Spindle | Rootlands | 62,8 | quill, ladder, amberdeep | T | throat 128², 4 starts | The starving brood (the Hungry Walk) | 450 | Camp | Organised | Garrison |
| 12 | shardmere | Shardmere | Shard | Glasswaste | 60,90 | hush, mirror, firstlight | L | winds 128², 4 starts | Shard fields: +200 flux | 550 | Stronghold | Organised | Choir |
| 13 | amberdeep | Amberdeep | Amber | Rootlands | 86,14 | spindle, fathom; root lane to quill | **T capital** | floes 160² | Burl's nursery. Taking it ends Thornkin strikes, and the Root Compact for good | 900 | Citadel | Apex | Garrison |
| 14 | firstlight | Oldlight | Oldlight | Glasswaste | 86,80 | shardmere, mirror, charter | **L capital** | meres 144² | Orune's seat. Taking it ends Lattice strikes, and the Facet Compact for good | 900 | Fortress | Elite | Choir |
| 15 | charter | Charter Slips | Slips | Gilt Marches | 94,50 | fathom, firstlight, crown | **B capital** | saltire 160² | The dry dock. Holding it cuts off the Crown (half bank, one fort level down, one Dockbarge fewer). The Board's files: proof +1, once (Mutiny only) | 1,000 | Citadel | Elite | Audit |
| 16 | crown | The Blind Crown | Crown | Hub | 56,50 | gall, chalk, ladder, mirror, fathom, charter | **B** (the Sink) | **new map `crown`** 128², 4 starts (fallback: wardstone 160²) | The finale | 1,200 | Citadel | Apex | Fortress |

**Lanes.** There are 26 lanes and 2 root lanes.
- cullet–landing, plumb–landing
- quill–cullet, gall–cullet
- chalk–plumb, hush–plumb
- quill–spindle
- hush–shardmere
- gall–ladder, gall–chalk, gall–crown
- chalk–mirror, chalk–crown
- ladder–spindle, ladder–fathom, ladder–crown
- fathom–amberdeep, fathom–charter, fathom–crown
- mirror–shardmere, mirror–firstlight, mirror–crown
- spindle–amberdeep
- shardmere–firstlight
- firstlight–charter
- charter–crown
- Root lanes: *cullet–fathom* (also open while you hold Fathom Weir dark, 5.2) and *quill–amberdeep*.

**Battle maps:**
- **15 fightable systems** use 14 existing maps plus `crown`. No map is used twice (Quillfen and The Beacon are the
  same system on `duel`).
- **No 136-160² map appears before Fathom Weir** (late Act II). The big maps carry the long late battles where tier 3
  has room.
- **On 8-player maps** the campaign uses a per-map **start table** in `ch2/map.js`: you, the enemy, and an adjacent ally
  start. The starts are chosen once by hand and pinned in a test.
- **`crown`** must pass `maps.test.js` like every map (fairness, reachability, start spacing). **Built in C5:** "The
  Blind Crown", 128², four starts in the corners (4-fold symmetry, so every start is the same), the Sink's plaza in the
  middle inside a ring of black rock with one gate between each pair of neighbours, a basalt spire on each main's
  diagonal, two edge bases per main. Campaign-only (`DEFS.crown.campaign`, kept out of `MAP_IDS`, so the skirmish and
  online lists never offer it and `rooms.js` rejects it); its theme `crown` is basalt with gold-rimmed ledges and
  violet flux seams. Shardmere keeps `winds` (7.2), so no map is used twice.

### 4.4 Roads, keystones and cut points

**Roads:**
- **North (Rootlands):** Cullet Pit, Gall Barrow, then Brine Ladder or Spindlewood. Thornkin all the way: fast, but
  hungry.
- **South (Glasswaste):** Plumb Station, Chalk Sound or Hushwater, then Mirror Flats. This is Lattice space, where the
  question of peace comes back.
- **The spokes:** every relay links to the Crown. **Support at the finale = the relays you hold next to the Crown, at
  most 3.** This is Chapter 1's "two doors" lesson, widened.

**Keystones:**
- **Gall Barrow** opens the Line from the west.
- **Fathom Weir** joins the north road to Charter Slips.

**Cut points** (Chapter 1's rule: half bank, one fort level and one Command step down, no strikes):
- Holding Gall Barrow and Quillfen cuts Cullet Pit off from the Rootlands, if the broods still hold it (Cullet Pit
  links Quillfen, which links Spindlewood; 12.3 #38).
- Holding Brine Ladder and Fathom Weir cuts Spindlewood and Amberdeep off from the Line.
- Holding Mirror Flats cuts Shardmere and Oldlight off from Chalk Sound.
- On the Mutiny road, holding Charter Slips cuts off the Crown.

**Intel:** Chapter 1's rule (exact strength next to your supply, a range two lanes away, hidden farther), plus Recon
(5.7).

---

## 5. Strategic systems

Every system below keeps Chapter 1's promise: **a decision on the map visibly changes the next battle**, through a
card line, a kit change or a strength change, and its cost is shown before you commit.
- **Priority:** P0 is needed for the story to work. P1 is in the first release if the phone review passes. P2 is
  deferred.
- **Purity:** everything lives in pure campaign modules. Any "random" choice is a hash of the campaign seed, the turn and
  the system.

### 5.1 Kept from Chapter 1 unchanged

- The turn phases: report → orders → briefing → battle → debrief → enemy phase.
- One operation per turn: Assault, Relieve, Defend, Fortify (+2 Garrison, at most 3) or Stand by.
- Supply by breadth-first search, extended so that you can also pass through a power's systems under its Compact or the
  Charter.
- Support, with the Compact or Charter corridor adding +1.
- The Garrison rules, posting a Reserve (+1 Garrison), and committing a Reserve (+300 ore, 4 Riflemen, 2 Grenadiers).
- Board favour (0-3) and the Board's dispatch at Acts II and III (favour − 1 companies). This stops after a Mutiny.
- Relief after two fought defeats. "The campaign cannot be lost." Battles resume and do not restart.
- The threat card, the "Why?" rows, the verdict toggles, the generated first-attack warning, and the three difficulty
  levels.
- `buildBattle(state, op)` is the **single source** of every number. The map calls it for every legal battle, so it stays
  pure and cheap.

### 5.2 The Draw and the Sounding Line (P0; replaces the Bloom)

**Rules:**
- The Draw has levels 0-4 and **8 pips per level**. It never falls.
- At the end of every turn it gains **1 pip (the Sink's own pull) + 1 per lit relay − 1 per relay you hold dark**,
  never less than 0 in a turn. A dark relay is a closed valve the Sink pulls against.
  - Relays held by the Board are lit.
  - Relays you hold are lit or dark, as you chose.
  - Relays held by the broods or the Lattice count as neither: the broods chew them and the Lattice shuts them, but
    only a relay you welded shut pulls against the Sink.
- **Legacy pips:** The Well +4, Relay Six restored +2, **at most +4 in total**.
- **Expected pace** (computed, not tuned; the `campaign2-reach` test pins it):

  | Line of play | Net pips a turn | Level reached |
  |---|---|---|
  | Passive (only the Board's Brine Ladder lit) | 2 | 1 at the end of turn 4, 2 at turn 8, 3 at turn 12, 4 at turn 16 |
  | Charter road, relays lit at turns 6, 7 and 8 | 2, then 3, 4, 5 | 3 at turn 9, 4 at turn 10 |
  | Measure road, relays darked at turns 6, 7, 8 and 9 | 2, then 1, 0 | Stays at 1 (11-15 pips with any legacy) |
  | Mixed: one lit (turn 6), two dark (turns 7, 8) | 2, then 3, 2, 1 | 2 at turn 8, 3 around turn 16 |

  With the worst legacy (+4) the Measure road still sits at level 1-2, and level 4 never comes before turn 14 on any
  line that keeps at least two relays dark. The Measure is therefore decided by trust and the Compacts, not by a
  legacy's head start.

**Light or dark** is chosen once, in the debrief, when you first take a relay. It is a two-button card, like Relay Six.
The first time, it is the turn's teaching idea (6.4) and the Draw chip appears with it.

| | **Light it** | **Dark it** |
|---|---|---|
| Gains | +1 Deep core (once). Favour +1. **Relay battery:** +150 flux in every battle that this relay supports. Plus the relay's own lit effect (below) | +1 proof. Orune trust +1. The Draw gains 1 pip less a turn. Plus the relay's own dark effect |
| Costs | The Draw gains 1 pip more a turn. Orune trust −1 | Favour −1 |
| Later | You may dark it later: favour −1, and **the Board claws back the core** (cores −1; at 0 cores, favour −1 more). No proof and no trust are gained; the dark effect and the −1 pip apply | Never. Varga welds it shut |

Trust changes here, as everywhere, apply only after that voice has spoken (5.4).

**Each relay's own effect** (one line on the card, so the choice differs relay by relay):

| Relay | Lit | Dark |
|---|---|---|
| R1 Gall Barrow | Board crews: +1 Gun Turret pre-built in every forward base it supports | Burl trust +1 |
| R5 Chalk Sound | Board beacons: Recon is never grounded over Board systems | Recon reaches one lane farther |
| R2 Brine Ladder (Mutiny only; the Board's until then) | The Charter depot: +1 Reserve, once | Board barrage strength −1 |
| R3 Fathom Weir | Board siege crews: 1 Breaker on loan in every battle it supports | The root lane Cullet–Fathom opens even without the Root Compact. Burl trust +1 |
| R4 Mirror Flats | +1 Reserve, once | Lattice strike strength −1 |

**What each Draw level does:**
- **Broods (hunger):** per level, +100 ore and +2 Skitters in Thornkin kits. From level 2, +1 Burrback (once that
  mechanic has been seen; see the throttle in 6.3). Thornkin strike strength S = 1 + ceil(level / 2), plus 1 for
  the Well legacy, at most 3.
- **First Facet (fading):** Lattice banks −10 % per level. **At level 3 the Lattice turns hostile** unless a Facet
  Compact exists (beat `desperate`).
- **The Board:** +1 Deep core per level reached, while favour is 1 or more and before a Mutiny.
- **Level 4:** The Measure closes, and unsigned Compacts can no longer be signed.

**By difficulty:** on Easy the Draw adds enemy ore only. On Standard it adds ore and half the units, rounded down. On
Hard it adds everything.

**On screen:**
- The Crown glows brighter per level, from turn 0.
- The header chip appears with the first light-or-dark card (turn 6 at the latest): `Draw 2 ●●●●○○○○ +3/turn`.
- Each enemy card has a line such as "Hunger 2: +4 Skitters, +200 ore".
- The Endings sheet projects it: "At this pace the Draw reaches 3 on turn 11 and 4 on turn 15."

**buildBattle:** enemy ore, hunger units, Lattice bank, the relay battery and lit effects on your side. **Cost:** S.
It reuses the Bloom's code shape.

### 5.3 Deep cores and the Workshop (P0)

Deep cores are the research currency, from 0 to 9.

**Earning cores:**

| Source | Cores |
|---|---|
| Start | 2 (+1 with a Chapter 1 Gold medal) |
| A won assault on a relay, Fortress, Citadel or capital ("salvage") | +1 |
| A relay lit (once per relay; clawed back if you dark it later) | +1 |
| The Board's shipment: each Draw level reached while favour is 1 or more, before a Mutiny | +1 |
| Cullet Pit's amber seam (once) | +1 |
| Handing the Ledger to the Board | +2 |

**Expected totals:**
- **Measure road:** about 8-10.
- **Charter road:** about 12-14.

Buying everything costs 20, so the player chooses.

**The backfire:** the fastest cores come from lighting relays and pleasing the Board, and both feed the Sink. That is
the chapter's theme as a rule.

**The Workshop** is a free action, taught at turn 2 (6.4). Its rules:
- **At most one purchase per turn.** This is the teaching rule.
- A purchase takes effect from the next battle (this turn's battle, if bought in this turn's orders).
- **A new unit arrives with a pre-placed pair** of that unit in your next battle, together with its tip and a radio
  line. That battle's new thing is then that unit (6.3).
- An item shows only once its act and its prerequisite are met.
- **Field Fitters** are granted by the Proving and show as a "Done" row from the start, not as a free purchase.

| Item | Cost | Shows from | Needs | Effect in `buildBattle` | Teaches |
|---|---|---|---|---|---|
| **Field Fitters** | granted | turn 0 | — | Roster grant: Fitter | Energy, aimed casts (Brace, Q, or the two-step touch cast), Weld |
| **Jackrigs** | 1 | turn 2 | — | Roster grant: Jackrig | Deploy (D); anchoring against air; not while on Hold |
| **Weapons +1 / Armor +1** | 1 (I and II), 2 (III) | turn 3 | Level III also needs the Crane Hall and Act III | Kit `up` level | Research levels; III is tier-3 research |
| **Crane Hall + Breakers** | 2 | Act II card | — | Roster grants: Crane Hall, Breaker; Advanced build page | Tier 3, delayed shells, minimum range, Shaken |
| **Field Crews** | 1 | Act II | — | +2 Engineers in every battle | (a kit lever) |
| **Research packs**: Long Barrels, Quick Anchors, Fast Fuses, Afterburners | 1 each | the unit's own item | That unit | The research key is pre-researched in the kit | — |
| **Dockbarge Slips** | 2 | *Patience* has joined | Crane Hall | Roster grant: Dockbarge (train one more in battle; the limit is 2) | The pinnacle limit |
| **Forward Crane** | 2 | Act III card | Crane Hall | A pre-built Crane Hall in forward bases at support 2 or more | (a kit lever) |

**What the player sees** (10.4):
- A bottom sheet with at most 6 rows. Each row shows **name, cost and Helps**; Gives and Teaches open with a tap.
- **The "Helps" line** names the upcoming battles the item improves, for example "Crane Hall helps: Gall Barrow (Hard →
  Even)". It is computed by running `buildBattle` with the hypothetical roster, the way Chapter 1's Reserve toggle
  shows its verdict. For a roster grant to move a verdict, `strength()` gets fitted **roster and research terms**
  (`STRENGTH.roster[item]`, `STRENGTH.res`, 8.3), and the Chapter 2 override key includes the roster, research, the
  *Patience* band, the Draw and the goal. A 6-item × 8-target sheet costs about 10 ms on the host (0.22 ms per
  `buildBattle`).

**buildBattle:**
- `scenario.seats[0].roster` (the grants);
- `kit.res` (pre-researched keys);
- `up` levels 0-3 for Deep Tier seats;
- the pre-placed pair;
- Forward Crane in the base kits.

**Loans:** a teaching battle whose unit is not yet bought gets a pair **on loan** (for example two Breakers at Gall
Barrow, "from Hale's dispatch"). The lesson therefore lands on every route. Buying adds trainability; the Helps line
shows what that is worth. Watch in the policy runs whether Field Crews dominates first purchases (Appendix A, note 31).

**Cost:** M (the sheet UI, the roster plumbing and the strength terms). The roster grants were already planned for
ADV M3.

### 5.4 Voices, trust and the two Compacts (P0; generalises the Pact)

**Trust:** Burl and Orune each have trust from −1 to 2. Both start at 0. Legacy changes: Closing gives Burl +1, and a
Chapter 1 War sets Orune to −1.

**Trust moves only after that voice has spoken** (beat `burl`, beat `orune`). Before then the target card shows no
trust line, and taking their systems costs nothing in trust. On the standard route this means Cullet Pit and Quillfen
(turns 1-3) never cost Burl trust, because Burl speaks at turn 6.

| Trust +1 | Trust −1 |
|---|---|
| Take one of their relays and dark it | Take any other of their systems |
| Complete their request | Light a relay (Orune only) |
| Penn's listening beat (once, when both voices are at 1 or more) | Ignore their request past its deadline |
| War legacy: the first relay you dark (Orune, once, on top of the usual +1) | |

**The Lattice stance moves:**
- Assaulting a Lattice system makes the Lattice hostile, so it starts to strike. The **first** time, the target card
  says so before you commit: "− Makes the First Facet hostile", with a "Why?" row, like Chapter 1's first-attack
  warning. Hushwater (turn 4, optional) is the usual first case.
- Unlike Chapter 1's War, this is **not permanent**: a Facet Compact can still be signed later. Orune: "Dark the lamp
  and we will talk."

**When a Compact is offered:** at trust 2 (or Facet trust 1 after a Chapter 1 Pact), while the Draw is 3 or less, and
until that people's capital is assaulted. The first offer is that turn's teaching idea.

| | **Root Compact** (Burl) | **Facet Compact** (Orune) |
|---|---|---|
| Price | Favour −1. Cullet Pit is ceded, and its amber seam goes back to the broods | Favour −1. Every relay you lit goes dark: no proof, and the Board claws back 1 core each (to 0) |
| Gives | The Thornkin are neutral: no strikes, and their systems block nothing. Supply through Thornkin space and the two root lanes. **Burl's brood** as an ally once, and again at the finale. Half of The Measure | The Lattice is neutral: no strikes. Supply through Lattice space. **Orune's host** (Cantors, Carillons, one Gloriole at the finale) as an ally once, and again at the finale. Half of The Measure |
| Closes | Assaulting Amberdeep | Assaulting Oldlight |
| Card lines | "+ Root lanes: Fathom Weir is one lane from Cullet Pit." / "− Any Compact means Mutiny at the Hearing." | "+ Orune's host fights at the Crown." / "− Relays you lit go dark, and the Board takes their cores back." / "− Any Compact means Mutiny at the Hearing." |

- **Any Compact means the Mutiny road** at the Hearing. A Compact cannot be broken, as in Chapter 1, except by
  choosing The Deep Well at the end (2.5).
- **Engine:** ally seats of faction Thornkin or Lumen, built like Chapter 1's `HOST` kits, with per-seat rosters
  (E9). Normal ally AIs build Deep Tier units within their roster.
- **Cost:** M.

### 5.5 The Board, the Hearing and the Mutiny (P0)

**Before the Hearing:**
- Board systems block your lanes and cannot be assaulted.
- The Board pays: dispatches, core shipments, the Brine Ladder depot (one Reserve, once, while the Board holds it and
  you are next to it, "requisitioned").
- **From the Act II card, Brask's voice sheet previews the Hearing** in one line, kept current: "At the Hearing: Swear
  needs favour 1 and no Compact (you: favour 2, no Compact). Plead costs proof 2."

**At the Hearing** (the Act III card), three buttons. A disabled button says why under it.
- **Swear:** needs no Compact and favour 1 or more. Favour +1.
- **Plead:** needs no Compact and favour 0. You hand over Varga's copies and the Ledger: proof −2 (to 0 at least), and
  a kept Ledger becomes "handed over" (Mott goes quiet). Favour becomes 1 (Swear's +1 does not also apply).
  Otherwise as Swear.
- **Swear or Plead** puts you on the **Charter road**:
  - Board systems become a corridor and count as support.
  - The Charter Guard is your ally at the finale: Forge, Normal, with one Dockbarge.
  - The finale is The Last Draw.
  - The button says what it costs later: "The Breaking will need proof 4 (you have 2)." (the level's number since C8:
    4 on Easy, 3 on Standard and Hard)
- **Refuse, or hold any Compact:** the **Mutiny**.
  - Favour is set to 0. Board shipments and dispatches stop, but the Reserves you hold stay.
  - Board systems become assault targets.
  - **The Board barrage** begins (5.10). Losing *Patience* no longer costs favour.
  - The finale is Storm the Crown.
  - **With no Compact, a militia joins the finale**, so no player storms the Crown alone: Mott's station crews if Plumb
    Station is yours, otherwise Hale's defectors in the Watch legacy, otherwise Varga's yard crews. It is a Forge
    Normal ally seat (Barracks, 6 Riflemen, 2 Fitters) and counts toward the two-ally limit.

The Board can turn hostile **only at the Hearing**. This keeps the alignment states to three (Board, Charter, Mutiny),
and each one appears only in the act it belongs to.

### 5.6 *Patience*: the persistent Dockbarge (P0)

**Joining and committing her:**
- The Long Haul lowers her when you first hold a Sounding Line system, or at turn 8 at the latest. The report after
  that plays `patience` and teaches her (6.4).
- She is **committed per battle** with a toggle on the target card, like a Reserve. Defences included: she starts at
  the Garrison base.
- She needs hull 50 % or more, and the target must be next to a supplied system of yours (any system, for a defence).
- She is pre-placed at your start with her stored hull, tagged `patience`.
- **Her first flight is scripted wherever it happens**: she comes down through the clouds, and the Broadside tutorial
  runs (the 2 s marker, and "it kills nothing healthy on its own"). That battle's new thing is *Patience* (6.3), so any
  unseen enemy mechanic there waits. If the battle's target is itself unseen (Amberdeep's Mawkeeper, Oldlight's elder),
  the toggle is disabled for her first flight, with the reason.

**Hull bands:**
- **Bands:** 100, 75, 50 and 25 %.
- **After a battle she survived:** her end hp, rounded down to a band, and at least 25 %.
- **After a Withdraw:** the same; she escaped and is not counted as destroyed.
- **If she was destroyed:**
  - she is **in dock for 2 turns** and returns at 50 %;
  - favour −1 ("an asset", Brask) on Standard and Hard, never on Easy, and not after a Mutiny.

**Repairs:**
- +25 % a turn when she is not deployed (full each turn on Easy).
- +50 % on a Stand-by turn or while she is at the Landing.
- **Refit:** a free action, 1 core for +25 %.

**Refits** after her 2nd and 4th battle survived. Choose one of three; each is a kit lever:
- **Crane crew:** 2 Engineers start under her.
- **Flak escort:** 2 Jackrigs start with her.
- **Deep magazine:** her battles start with 200 extra flux (the Dockbarge has no energy: Broadside is cooldown-only;
  `KIT.refits.magazine`).

**The card:**
- "+ *Patience* (75 %): mends your machines, Broadside (E)."
- "− If she falls: 2 turns in dock, favour −1."
- **Risk line** (Low, Medium or High) with the loss chance the stand-in measured (C8, 12.3 #41): "Patience risk:
  medium. Shot down in about 5 of 10 battles like this." The number is `PATIENCE_LOSS` (`ch2/overrides.js`, per battle
  and level, from `campaignsim2 patience`), and the level follows it (0-3 low, 4-6 medium, 7-10 high). A battle keeps
  its own row only with 40 games or more on every level (Mirror Flats, Charter Slips, The Last Draw, Amberdeep); every
  other battle reads its level's pool and says so: "Shot down in about 6 of 10 of her battles on Standard." (C8 review:
  "lost" read as the battle lost, and rows of 20-30 games gave odd orders). It was first read
  from the enemy kit's anti-air ("High (2 Jackrigs, 3 Gun Turrets)"), but that count did not predict her losses
  (`BALANCE.md` 27: "low" lost her 85 % of the time on Hard).

**Strength:** 700 × hull, to be fitted (8.3).

**Limit:** she counts toward the in-battle pinnacle limit of 2 (ADV 3.11).

**Backfire:**
- She is the enemy's favourite target. Charter Guard Jackrigs and Lattice Glorioles beat her outright.
- At 50 % she is bait.
- She cannot hit air.

**Engine (E3):**
- Kit unit entry `[type, 1, { tag: 'patience', hp, energy }]`, hp an integer percentage.
- The result payload carries `tagged: { patience: hp }`, read from the final state. That state is deterministic, so
  this survives a resume. A restart after a new build uses the stored pre-battle hull.
- campaignsim2 models her hull across `policy` runs the same way.

**Cost:** S-M.

### 5.7 Recon (P0)

**Penn's flight:**
- A free action, once per turn, taught at turn 8 (6.4).
- It reaches any system within 2 lanes of your supply, or 3 lanes with Quillfen held (+1 with Chalk Sound dark).
- For this turn and the next, that system shows:
  - its exact strength, doctrine and first-attack time;
  - a **"Fields:" chip row**: its pre-placed Deep Tier units, and what its AI's roster allows, with timing (for example
    "Fields: Grafter · Sower (from ~9:00)").

**Flak and jamming:**
- Flying over a Lattice Fortress or higher **grounds Penn for the next turn** (flak).
- Flying over a Board system at Draw 1 or more also grounds him for a turn, but the Board does not shoot: it jams.
  Penn: "Charter airspace. They don't shoot, they just jam me." (Never with Chalk Sound lit.)
- The button warns first: "Flak likely. Penn grounded next turn." or "Jamming likely."

**Plumb Station** held with Mott (the Ledger kept) shows exact strength everywhere. The "Fields" chips still need a
flight.

**buildBattle:** none for the enemy. It changes only what the card reveals (`mapIntel`).

**Cost:** S.

### 5.8 Strand's Detachment (P1)

**Availability:** while Strand is with you (from turn 1, turn 3, or after The Beacon). Its token, Join toggle, March
and Rest work from his introduction (his `column` report beat from turn 5, `strand_found` after The Beacon, or turn 7
at the latest; C7 pacing); its Take and Raid orders open as the teaching idea of turn 7 (6.4). One order per turn, a
free action. Join needs an allied start left once the battle's own allies stand: a called host that takes the last one
clears Join, and an operation with both is refused (C7).

**Orders:**

| Order | Target | Result |
|---|---|---|
| **Take** | An enemy system next to your supply that is not a relay, Fortress, Citadel or capital, within the Detachment's reach: next to its system or to a system it can march to (C6 review). Not a system an open request asks you to fight for (the Hungry Walk's Spindlewood, Plumb Station). Only if its band is **Favourable** | The system is yours at Garrison 1. Its site works from the following turn |
| **Raid** | The same targets, at band **Even** | For the next battle there (within 3 turns): enemy bank −25 % and one tower fewer |
| **Join** | This turn's battle target, when it is next to the Detachment's system, the map has 4 or more starts and an allied start is left once the battle's own allies stand (The Last Draw's Charter Guard takes the only one; both Compacts' hosts fill Storm the Crown; a called host beside Mott or the brood fills a 4-start map) | It fights as the ally seat: Forge, Normal, roster up to tier 2; Barracks, Armory, 6 Riflemen, 2 Fitters, and 1 Jackrig if researched |

**How a Take or Raid resolves:**
- There is no randomness and no simulated battle. The band comes from `buildBattle` with the militia kit in seat 0
  (its strength term fitted with the other rows), and **the result is printed on the button before you press it**.
- Hard or Desperate targets are disabled, with the reason shown; so is a request's system ("Burl asked you to fight
  here yourself."). A Take of a Thornkin or Lumen system prints its trust cost on the button ("Costs Burl's trust.").

**Rest:** after a Take or a Raid the Detachment rests one turn and cannot Join: no Join in the turn of the order nor
in the next one (the Orders row says "No joining this turn; it rests next turn.").

**The token (C6).** The Detachment is a token on the wheel that stands at one of your systems:
- It arrives at the Landing (turn 1 or 3), or at Quillfen after The Beacon.
- **March** (an order, from its arrival): to one of your supplied systems within **2 lanes**, through your supplied
  systems only. It can still Join this turn's battle from there.
- **Rest** (an order, from its arrival): march there (or stay) and stand down for this turn: no Join this turn. Hale's
  `quiet_word` asks for a Rest next to Brine Ladder.
- **Take** moves it into the system it took (it holds it, then rests); **Raid** leaves it where it is.
- **A battle it joined** and won leaves it at that system.
- **Falling back:** if its system is lost or cut off, in the enemy phase it falls back to the nearest system you hold
  in supply (by lanes; the Landing if none), and the enemy phase shows the step.
- The Orders sheet's row says where it stands ("At Gall Barrow.", resting, or ordered this turn) and lists its orders
  under one heading each (Take, Raid, March, Rest), every one with its result printed (the band; a march's lanes and
  the battles it could join from there). Rest lists "Rest here" and, elsewhere, only a rest that answers Hale's quiet
  word (C6 review: every march target twice made 13-15 buttons at 360 px). A system's card shows the orders that act
  on that system.

**Backfire:** a system taken at Garrison 1 is the lowest Garrison on the map, so it is often the next strike target.

**Cost:** S-M.

### 5.9 Requests (P1)

At most two are open at once. Each shows in the report as a card with its ask, deadline, reward and penalty, plus a
"Go to" button. The map pins the request to its system. Requests are taught at turn 3 (6.4). **Built in C6:** the
report's card for a request that just opened, and the Orders sheet's Requests list (every open request), carry the
same terms (`REQUEST_TERMS` in `ch2/story.js`); the deadline reads "last turn" on its last turn; Go to opens the first
pinned system's card (none for a request with nothing on the map yet).

| Id | From | Opens | Ask | Reward | If ignored |
|---|---|---|---|---|---|
| `plumb` | Mott | Turn 3; deadline the end of turn 6 | Relieve Plumb Station | The Ledger choice (5.12). Plumb's site | Plumb falls and becomes a Thornkin Camp. The Ledger is lost |
| `hungry_walk` | Burl | After the `burl` beat; 3 turns | Fight the Charter Guard's purge at Spindlewood (a special battle, 7.2) | Burl trust +1. Spindlewood becomes yours at Garrison 1 | Burl trust −1. The brood is burned, and Spindlewood becomes a Board Camp |
| `dark_one` | Orune | After the `orune` beat; 3 turns | Dark one relay, or don't light the next one you take | Orune trust +1 | Orune trust −1 |
| `quiet_word` | Hale (Watch legacy) | Act II, once | Send the Detachment to rest next to Brine Ladder for one turn | Hale's testimony: proof +1 | Nothing; the chance passes |
| `survey` | Brask | Act II, **only while you hold a lit relay** | Fortify a relay you lit | Favour +1, +1 core | Favour −1 |

- **Fighting the purge before the Hearing costs favour −1** ("The cleaners will file a report."). This is the clearest
  moment where both sides pull at once.
- **Cost:** S, plus text.

### 5.10 Strikes (P0)

- **At most one strike lands per turn.** Priority: the Board barrage, then Thornkin, then Lattice. A displaced strike
  waits a turn.
- **Thornkin:** announced at the end of every even turn **from turn 4** (Chapter 1 started at turn 2; Chapter 2 moves it
  to fit the teaching order), strength by hunger (5.2). It stops under the Root Compact or once Amberdeep is taken.
- **Lattice** (when hostile): every third turn, strength 1 + floor(Draw / 2) (−1 with Mirror Flats dark, at least 1),
  on your lowest-Garrison system next to Lattice space.
- **Board barrage** (after a Mutiny): every second turn, strength 2 (3 at Draw 3 or more; −1 with Brine Ladder dark).
  A barrage you hold costs 2 Garrison, not 1.
- **The landing camps** in defence battles:

  | Enemy | Camp |
  |---|---|
  | Thornkin | As in Chapter 1, plus Grafters at hunger 1 or more, and **2 Sowers at hunger 2 or more** (the usual first meeting with brambles) |
  | Lattice | Prism, Sanctum, 2 Wardens, 1 Lancer, plus a Cantor at Draw 1 or more |
  | Board | A firebase: Barracks, Foundry, 4 Riflemen, 2 Fitters, 1 Jackrig, and 2 Breakers at S ≥ 2. It shells your base from range, so the lesson is "get under the shells" |

- **A defence won in person** skips the next announcement, as in Chapter 1.

### 5.11 New fort and doctrine rows

**Charter Guard forts** (Forge, cumulative):

| Fort | Contents |
|---|---|
| Camp | Barracks, 2 Gun Turrets, 4 Riflemen |
| Stronghold | + Armory, Foundry, 2 Gun Turrets, 2 Walkers |
| Fortress | + Crane Hall, 2 Gun Turrets, 2 Jackrigs |
| Citadel | + Airstrip, 2 Gun Turrets. At the Crown: the **Sink Governor** and a Dockbarge |

**Deep rows for the other factions:**
- Thornkin Citadel: + Taproot, Bone Pit.
- Lumen Citadel: + Lens Garden, Skyloom.

**New doctrines:**

| Doctrine | Faction | Effect |
|---|---|---|
| **Audit** | Board | +1 Gun Turret. 1 Jackrig at Draw 1 or more, 1 Breaker at Draw 2 or more. First attack 6:00, with a shelling column |
| **Warren** | Thornkin | 2 Burrbacks and 2 Sowers placed behind the Thorn Spines (E7 `at`). The throttle swaps whichever is unseen beyond the battle's one new thing. First attack 8:00 |
| **Choir** | Lattice | 2 Cantors pre-placed. Starts with Weapons I. First attack 7:00 |

Chapter 1's doctrines (Garrison, Fortress, Rush, Siege, Enclave) are kept.

### 5.12 The Ledger and proof

**The Ledger** is decided in the debrief after Plumb Station is relieved. Opening it answers who ordered the drill:
the Board's Survey Office, thirty-one years ago. It also shows the older survey the order cites, stamped "Survey
Zero" (9.3).

| | Hand it to the Board | Keep it |
|---|---|---|
| Effect | Favour +1, +2 cores | Favour −1, proof +1 |
| Mott | Goes quiet | Stays: Plumb shows exact strength everywhere |

**Proof** runs from 0 to 5. It gates The Breaking at 3 on the Mutiny road and on the Charter road at 4 on Easy and 3 on Standard and Hard (C8,
12.3 #39; it was 4 on every level). Its sources:
- Relay Six shut in Chapter 1;
- the Ledger kept;
- each relay darked (not one that was lit first);
- Hale's testimony;
- the Board's files at Charter Slips (Mutiny only, once).

Pleading at the Hearing costs proof 2 (5.5). Proof is shown on the Endings sheet, not in the header (10.1).

**The three choices of Chapter 2**, each toward or away from the Board, as in Chapter 1:

| Choice | Toward the Board | Away from the Board |
|---|---|---|
| The Ledger | Hand it over | Keep it |
| Each relay | Light it | Dark it |
| The Hearing | Swear (or Plead) | Refuse |

### 5.13 Deferred (P2) and rejected

- **P2, deferred:**
  - **Typed Reserves** (Rifle, Fitter, Flak or Siege kits).
  - **Undertow surges** (a lane goes soft for 2 turns, announced a turn ahead).

  Both are cheap, but they add rules text on a phone. Revisit them after the first release.
- **Rejected:**
  - Fog with uncharted outlines: Recon gives the same decision more simply.
  - Tunnel starts next to the enemy: they need engine start choices and a tuning row each.
  - Seeded rolls for Strand: they fight "decisions visibly change the next battle".
  - A cask economy with quotas: a second currency on a phone.
  - Unit veterancy: it touches lockstep code for every unit.
  - Moving fleets.
  - Random events.

---

## 6. Deep Tier unlock and teaching order

### 6.1 Your unlocks

| Mechanic family | How you get it | First scripted use |
|---|---|---|
| Casters (energy, Q, the two-step touch cast, Brace, Weld) | Field Fitters, granted by the Proving | The Proving (turn 0) |
| Deploy modes (the Jackrig anchors itself; not on Hold) | Workshop from turn 2, or a pair on loan at Quillfen | Quillfen (turn 2) |
| Siege (delayed shells, minimum range, Shaken, the Advanced page V) | Workshop at the Act II card, or a pair on loan at Gall Barrow | Gall Barrow |
| Your capital (Field Dock, Broadside E with its 2 s marker, the repair cap) | *Patience* joins at the first Line system | Her first flight, wherever it is (5.6) |
| Tier-3 research (Weapons/Armor III) | Workshop, Act III | Tip only |

### 6.2 Enemy threats, taught by first encounter

| Threat | Where on the standard route | Tip and radio line |
|---|---|---|
| Rotted (Grafter) | Plumb Station | "Pull back and repair later." |
| Seared (Cantor) | Hushwater, or the first Lattice battle | ADV tip 5 |
| The unfold window (Heliostat) | Chalk Sound (unfolds at 5:00 by script, E8) | "Hit it while it unfolds." |
| Burrs (Burrback) | Fathom Weir (Warren) | "Burrs slow. Use splash, or outrange them." |
| Bells (Carillon) | Mirror Flats | "No infantry into the bells." |
| Enemy shells (Breaker) | The Hungry Walk, or Brine Ladder | "Get under them." |
| Brambles (Sower) | A Thornkin defence at hunger 2, or the next Warren battle | ADV tip 4, plus "Brace halves them." |
| Drain (Rootmaw) | Amberdeep | "Kite it, and never feed it a clump." (Seared stops the drain, but only Orune's host can sear: C3 review) |
| Covering Light (Gloriole) | Oldlight, or the finale | ADV tip 8 |

### 6.3 The throttle: one new thing per battle

- **Everything new in a battle carries a tag**, in three families:
  - **goal kinds:** `destroy`, `survive`, `guard`;
  - **yours:** `casters`, `deploy`, `siege`, `patience`;
  - **theirs:** `rotted`, `seared`, `unfold`, `burrs`, `bells`, `shells`, `brambles`, `drain`, `cover`.
  Story beats and strategic cards are paced separately, by 6.4.
- **`state.seen`** records the tags met.
  - Goal and own tags are marked when the battle is fought.
  - Enemy tags are marked **from the battle's events**, which the result payload carries (E3): a status applied to
    your units, a bramble or shell marker that appeared, a Heliostat that unfolded, a drain that ticked. Fighting a
    battle that contained a Grafter that never cast does not count.
- **`buildBattle` admits at most one unseen tag per battle, yours or theirs.**
  - The battle's **set piece** (its goal target, or its named lesson, fixed per system in `ch2/map.js`) always wins.
  - Otherwise the priority is: `patience`, then your new unit, then a goal kind, then enemy tags in the 6.2 order.
  - Every other unseen enemy element is swapped for a Classic stand-in of equal cost. An unseen own unit on loan is
    left out (it still trains if bought).
  - **Enemy AI seats get per-seat rosters** (E9), built from the same rule: an AI never trains a type whose tag is
    unseen or not admitted. ADV's coarse `tier` key stays as a ceiling; the roster does the fine work, so ADV's
    `pinnacle` knob is not needed. A roster replaces everything, research too, so it also lists the faction's Deep
    Tier research that improves only what the seat may field, within the act's tier (none on Easy; C2 review).
- **The finales are exempt**: they admit any leftover tags, each with its tip. The teaching test fails if any policy
  route reaches a finale with more than one unseen tag, and the map data is adjusted until none does.
- The card's and the briefing's **"New:"** line names the one thing being taught.
- **Result:** whatever route the player takes, no battle stacks two new things, and every threat arrives with its tip.

### 6.4 Teaching order on the star map

One new strategic idea per turn, and one new battle thing per battle. A `campaign2-teaching.test.js` guards both on
every policy route, as Chapter 1's test does.

| Turn (standard route) | Strategic idea (report or debrief) | Battle's new thing (6.3) |
|---|---|---|
| 0 | Board favour (Brask's welcome; the newcomer variant adds Reserves) | Casters (The Proving) |
| 1 | The wheel and the Sounding Line | The `destroy` goal (Cullet Pit) |
| 2 | The Workshop (Jackrigs on sale; Field Fitters shown as Done) | Deploy (Quillfen, or The Beacon) |
| 3 | Requests (Mott's call) | Rotted (Plumb Station) |
| 4 | Strikes and Garrison (the first strike is announced at the end of this turn) | Seared (Hushwater, optional), or nothing new |
| 5 | Relays and the Draw: the first light-or-dark card, with the Draw chip | Your siege (Gall Barrow) |
| 6 | Voices and trust (Burl). Orune joins this row when it first speaks; that is not a second idea | The unfold window (Chalk Sound) |
| 7 | The Detachment's orders (Strand's token and Join toggle are there from his arrival) | Burrs (Fathom Weir), or *Patience*'s first flight |
| event | *Patience* joins (the report after the first Line system is held) | Her first flight, in whichever battle it happens |
| 8 | Recon | Bells (Mirror Flats) |
| first offer | The Compacts | — |
| Act III card | The Hearing | — |

- **Event ideas** (light or dark, *Patience*, the first Compact offer, the Hearing) take their turn when they happen.
  A fixed-turn idea they displace moves to the next free turn, in table order.
- Each idea has a latest turn (the Draw chip by 6, Recon by 10, the Detachment by 10); the test checks it.

### 6.5 Easy

- The Easy AI is always Classic (ADV decision 12). On Easy, therefore, **every Deep threat comes from pre-placed units
  and structures**, one of each teaching unit, and every battle's kit lists them.
- **Pre-placed casters still cast on Easy**, through scripted system commands (E8): a Grafter casts Rotsap and a Cantor
  casts Shatter Tone at fixed times on the nearest of your units in range, then again each time its energy is full. A
  Heliostat unfolds by script at its set time. So Easy players see the same statuses and windows, and `seen` is marked
  from real events (6.3).
- Enemy pinnacles on Easy start at 60 % hp, and the Rootmaw's automatic Shed Thorns is off (a per-seat ability flag,
  E6).
- **Easy halves each pre-placed Deep entry** (rounded up, so one of each teaching unit stays; targets and pinnacles
  stay whole). Easy's 25 % difficulty cut never touched placed entries, so the late rows were barely easier than
  Standard (C2 review).
- **A caster scripts whenever its seat cannot cast**, on every level: an Easy computer (Easy's Command shift, a
  Scattered camp, Plumb Station's besiegers, a relief camp) never casts. A scripted caster belongs to the script and
  never walks, so in a defence (a strike, The Last Draw) it waits on your side of the map, past your towers' reach and
  past the Governor (C2 review).
- Losing *Patience* on Easy costs no favour, and she is fully repaired each turn.

---

## 7. Battles

### 7.1 Goals

Chapter 2 adds a small simulation extension, `scenario.goal` (E5). It is integer-only, checked every 20 ticks in id
order, and absent in Classic games and in Chapter 1.

| Goal | Win | Extra loss |
|---|---|---|
| `wipe` (the default) | The enemy has no structures | — |
| `destroy` | Every enemy entity tagged `target` is dead | — |
| `survive` | The timer reaches T | — |
| Any goal with `guard` | — | A friendly entity tagged `guard` is destroyed (including on an ally seat) |

- **Naming:** the loss rule is `guard`, not `keep`, because `scenario.client.keep` and `result.keep` already mean
  Chapter 1's relief bonus (the militia hub survived). Those stay as they are.
- **Targets and guards** are named by tag on a kit entry (E3), or, for a seat's start hub, by a seat reference
  `{ seat, hub: true }`, because kits cannot place or tag a hub (`preBuild` rejects hubs). This mirrors the existing
  `client.keep` seat-hub pattern.
- **The sim ends the game itself**: a met goal sets `game.over` and `winner`, so campaignsim's win test works unchanged
  and `survive` rows stop at T instead of running to `--max`.
- Bonus objectives stay as in Chapter 1, judged after the battle.
- The HUD shows one goal line with a bar. The director gains `goal` triggers (half, nearly done) for radio lines.
- **One new structure type, `x_governor` (the Sink Governor).** It is `faction: 'forge'` (so `preBuild` accepts it),
  kit-only, in no `builds` list, with high hp. `data.test` gets a "kit-only, no producer" exception, as for deployed
  forms; card, picking and minimap handle it; the AI never salvages it. It is your `guard` in The Last Draw and the
  enemy's `target` in Storm the Crown.
- **Why `destroy` matters:** it gives relay and capital battles their own shape, and it **shortens battles**, which also
  cuts tuning time.
- **A new op, `hold`,** for The Last Draw: Chapter 1's ops (assault, relieve, defend) cannot express defending a
  Board-owned Crown.

### 7.2 Battle list

- "Turn" is the standard timeline.
- "New" is the battle's one new thing (6.3) on the standard route; the throttle may swap it on unusual routes.
- "Deep" lists the pre-placed Deep Tier enemy units (on every level). The AI's own roster follows 6.3 (Normal and
  Hard only; Easy uses scripts, 6.5).
- "`at`" means placed at fixed tiles (E7).

| # | Battle | Turn | Map | Goal | Enemy (fort, Command, doctrine) and Deep | Your extras | New |
|---|---|---|---|---|---|---|---|
| 0 | **The Proving** (Landing) | 0 | kettle 64² | `wipe` (a brood at the Landing's vent) | A small Thornkin brood: easy AI; Brood Nest, Spawning Den, 6 Skitters, 4 Spitters. Brask watches from the gallery | 2 Fitters, 2 Walkers, a Classic base | **Casters.** Scripted first cast, on touch too. Skippable: the Fitters are granted anyway |
| 1 | **Cullet Pit** | 1 | drift 64² | `destroy` the drinking nest (the Brood Nest at the pylon, tagged `target`) | Outpost, Scattered, Garrison. Classic | Fitters | **The `destroy` goal** |
| 2 | **Quillfen** | 2 | duel 64² | `wipe` | Camp, Wasp Spire, 4 Wasps raiding from 3:00 | Jackrigs (bought or on loan) | **Deploy** |
| 2b | **The Beacon** (Quillfen, if Wren Hold fell) | 2 | duel 64² | `wipe` + `guard` (Strand's Habitat, `at`) | The same Camp, plus 4 Skitters at his walls (`at`) | Strand's 6 Riflemen, Jackrigs | **Deploy**; Strand joins if you win |
| 3 | **Plumb Station** (relief) | 3-6 | yard 96²; Mott on start 1 | `wipe`. Bonus: the Sounding Mast survives (Plumb joins at Garrison 2) | Siege camp; **2 Grafters** pre-placed | Mott (Forge, easy AI, 2 Gun Turrets) | **Rotted** |
| 4 | **Hushwater** (optional) | 4+ | ford 64² | `wipe` | Camp, Organised, Choir; **2 Cantors** | — | **Seared**. The card warns that it makes the First Facet hostile |
| 5 | **Gall Barrow** (Relay One) | 5-6 | crossing 96² | `destroy` the two pylon nests: the Hive Heart (`{seat, hub}`) and a Brood Nest | Fortress, Organised, Fortress: Thorn Spine lines, Mutation Pool. No Deep units | Breakers (bought or 2 on loan) | **Your siege** |
| 6 | **Chalk Sound** (Relay Five) | 6-7 | verge 96² | `destroy` the Prism and the Sanctum at the lamp | Stronghold, Organised, Choir; **1 Heliostat** by the lamp (`at`), unfolding at 5:00 (E8) | — | **The unfold window** |
| 7 | **Fathom Weir** (Relay Three) | 7-8 | sluice 144² | `wipe` | Fortress, Elite, Warren: **2 Burrbacks** and 2 Sowers behind the Spines (`at`), Taproot | *Patience* (if committed) | **Burrs** (or *Patience*'s first flight, and the burrs wait) |
| 8 | **Mirror Flats** (Relay Four) | 8-9 | folds 136² | `destroy` the Lens structures | Stronghold, Elite, Choir: **2 Carillons**, Cantors | *Patience* | **Bells** |
| 9 | **The Hungry Walk** (Spindlewood) | 6-9 | throat 128²; Burl's brood on start 1 | `wipe` + `guard` (Burl's Hive Heart, `{seat: ally, hub}`) | Charter Guard purge: Forge, Organised; **2 Breakers**, 2 Fitters | *Patience* | **Enemy shells**; fighting beside a Thornkin ally |
| 10 | **Shardmere** | 9-10 | winds 128² | `wipe` | Stronghold, Organised, Choir; Heliostats on the ridge (`at`) | — | Practice (or a leftover tag) |
| 11 | **Brine Ladder** (Relay Two; Mutiny) | 10+ | rim 96² | `destroy` the Charter depot | Stronghold, Organised, Audit: Fitters, **2 Jackrigs**, 1 Breaker | The Detachment may join | The Forge mirror: enemy flak against *Patience* |
| 12 | **Amberdeep** (no Root Compact) | 10+ | floes 160² | `destroy` the **Mawkeeper** (a Rootmaw at the nursery, `at`) | Citadel, Apex, Garrison: Sowers, Grafters; the roster allows one Rootmaw on Hard | *Patience*, the Detachment | **Drain** (set piece). A hunt leaves the brood alive |
| 13 | **Oldlight** (Lattice hostile) | 10+ | meres 144² | `destroy` the **elder Gloriole** | Fortress, Elite, Choir: Cantors, Heliostats | *Patience* | **Covering Light** (set piece). Orune is not killed; the elder is |
| 14 | **Charter Slips** (Mutiny) | 11+ | saltire 160² | `destroy` the two Crane Halls on the slips | Citadel, Elite, Audit: 1 Dockbarge (60 % hull), Breakers, Jackrigs; the roster allows one Dockbarge | *Patience*, the Detachment, a Compact host | Capital against capital |
| 15a | **The Last Draw** (Crown; Charter road; op `hold`) | 11+ | crown 128² (fallback wardstone) | `survive` 14:00, `guard` the Governor | **Two enemy seats on team 1**: broods (Thornkin) and First Facet (Lumen), each sized by its own systems next to the Crown, plus the Draw | Charter Guard ally (Forge, Normal, 1 Dockbarge), *Patience* | The finale (leftover tags admitted) |
| 15b | **Storm the Crown** (Crown; Mutiny) | 12+ | crown 128² | `destroy` the Governor (the Board's lock) | Citadel, Apex, Fortress: Dockbarges (1, +1 if Charter Slips is not yours), +1 Breaker per lit Board relay, Jackrigs, Fitters; the roster allows one Dockbarge | Up to 2 ally seats: the Detachment, Burl's brood, Orune's host, or (no Compact) the militia (5.5) | The finale (leftover tags admitted) |
| — | **Defences** | 4+ | The system's map | `wipe` + `guard` (your Command Yard, `{seat: 0, hub}`) | The landing camps (5.10) | The Garrison base, *Patience* if committed | Brambles (Thornkin, hunger 2) |

### 7.3 Notes per battle

- **The Proving.**
  - A small brood comes up through the Landing's vent during the Board's welcome. Brask watches from the gallery: "The
    Board likes to see what it is paying for." Varga: "Live fire. Their audience, our rifles."
  - It uses the tutorial framework, parameterised for Chapter 2 (`createTutorial(STEPS, text)`, 11.2), with scripted
    steps: select a Fitter, press Q or tap Brace, aim it at the Walkers as the Spitters open up.
  - It needs ADV M4's touch cast state.
  - Spitters do not blast, so Brace halves nothing they do: the cast is a drill for the gallery, and the text says so
    ("Spit is not a blast"; C3 review). A real blast here would be a second new thing (Brambles) in battle 0.
  - In the last step ("Finish it"), a squad of fewer than three units that can fight gets Varga's one word to train
    Riflemen at the Barracks first, and the panel says why while it stays thin (C8 review; a say only, so a resumed
    battle replays the same). The ore loan below 100 ore stays as it was.
  - It teaches casters only; base RTS skills come from the Kettle Yard drill (3.1).
  - Skipping it grants the Fitters anyway.
- **Cullet Pit.**
  - The brood is gathered around a dead relay pylon, drinking from its cable. Destroying the nest at the pylon wins; the
    rest of the brood scatters.
  - The debrief plays `drinking2` and gives the amber seam's core.
- **Plumb Station.**
  - This is Chapter 1's Wren Hold pattern: a deadline, an ally on start 1, and a bonus objective.
  - The Ledger choice follows in the debrief.
- **The Beacon.**
  - Strand: "You took your time. So did we."
  - A loss is retried on a later turn.
  - If it is lost twice, the epilogue says "never found".
- **Gall Barrow.** The first relay opened. Your Breakers are the lesson; the broods field no Deep units here. The
  debrief plays `logs`, then the light-or-dark card with the Draw chip (6.4). `logs_signed` follows in the next
  debrief.
- **Chalk Sound.** If Orune has not spoken yet, it speaks here.
- **Fathom Weir.** The first 144² map. If *Patience* is committed here for the first time, her arrival and Broadside
  tutorial run, and the burrs wait for a later battle (6.3).
- **The Hungry Walk.**
  - The only battle against the Board before the Hearing. It costs favour −1.
  - It is optional, but it is the cheapest route to Burl's trust.
  - The player defends the purged brood; the player never leads a purge.
- **Amberdeep and Oldlight.** Neither speaker dies. Each loses a guardian, which keeps the Compacts' story consistent.
- **The Last Draw.**
  - Brask is on the channel, and every lit relay pulses.
  - The `survive` goal fixes the length at 14:00, so tuning time is predictable.
  - Support is your relays next to the Crown, each of which also removes one enemy seat's feeders.
- **Storm the Crown.** Burl and Orune share a channel for the first time, if both Compacts were signed. When the
  Governor falls, Varga: "Lock's off. The valve's ours. Now what?" The decision follows.

### 7.4 Battles per road (balanced play)

| Road | Battles | Battles in total | Turns |
|---|---|---|---|
| Charter road | 0, 1, 2, 3, 5, 6 or 4, 7, 8, 10, 12 or 13, a defence, 15a | 11-13 | 11-14 |
| Mutiny / Breaking | 0, 1, 2, 3, 5, 7, 9, 11, 14, 15b | 10-13 | 12-15 |
| The Measure | Compacts remove 12 and 13 | 9-11 | 12-15 |

---

## 8. Difficulty and tuning

### 8.1 Levels

Chapter 1's three levels (CAM 4.18) apply, with three C7 changes measured with `campaignsim2` (8.4): Standard has its
own row (cut 30 instead of 20, the computer's period 40 and production 55 %, first attack no sooner than 5:00), Easy
cuts 40 (was 25, below Standard's; C7 review fixes), and on Hard the Elite and Apex Commands play the Hard computer
(`hardFrom: 2`). Chapter 2 adds:

| | Easy | Standard | Hard |
|---|---|---|---|
| The Draw in battle | Ore only | Ore + half the units | Everything |
| Enemy Deep units | Pre-placed only, half of each entry (Classic AI); scripted casts and unfolds (E8) | Pre-placed; AI roster per 6.3, `tier` at most 2 before Act II, 3 after; `casts` 1 (an Easy computer's casters scripted) | As in section 7; `tier` 3 from Act II; one pinnacle allowed at capitals |
| Enemy pinnacles | 60 % hp; no automatic Shed Thorns | Full | Full |
| *Patience*'s repair | Full each turn | +25 % a turn | +25 % a turn |
| Losing *Patience* | No favour cost | Favour −1 (before a Mutiny) | Favour −1 (before a Mutiny) |
| `survive` timer | −25 % | As written | As written |
| Medal | No Gold | Gold possible | Gold and a Hard mark |

### 8.2 Targets

Targets are wins of 6 for the better stand-in profile, at the expected support.

| Battle | Easy | Standard | Hard (recorded) |
|---|---|---|---|
| The Proving | 6 | 6 | ≥ 5 |
| Cullet Pit, Quillfen, Hushwater, The Beacon | ≥ 5 | ≥ 4.5 (teaching) | ≥ 3 |
| Plumb Station relief | ≥ 5 | ≥ 3.5 | ≥ 2.5 |
| Gall Barrow, Chalk Sound (support 1 / 2) | ≥ 5 | 2.5-4 / ≥ 4 | ≥ 1.5 / ≥ 3 |
| Fathom Weir, Mirror Flats, Brine Ladder, Hungry Walk | ≥ 4.5 | ≥ 3 | ≥ 2 |
| Shardmere, Amberdeep, Oldlight, Charter Slips | ≥ 4.5 | 2.5-4.5 (support 2, with *Patience*) | 1.5-3 |
| Finale by doors (1 / 2 / 3) | ≥ 3.5 / ≥ 5 / ≥ 5.4 (9 of 10; was 6, C7 review fixes) | 1-2 / 2-4.5 / ≥ 4 | ≤ 1 / 1-3 / 2-4 |
| Defences (S = 1 / 2 / 3, Garrison 1) | ≥ 5 | ≥ 4 / ≥ 3 / ≥ 2 | ≥ 3 / ≥ 2 / ≥ 1 |
| No orders given (`odds --passive`, C7 review fixes) | no finale won | nothing won | nothing won |
| Whole campaign (`policy`) | 6 of 6 for every policy | 6 of 6 for every policy | Charter, Measure and Breaking finish (measured: 10-11 turns; C8, 12.3 #42) |

**Measured promises to verify** (the Chapter 2 version of CAM 9.3):
- Each relay you hold next to the Crown moves the finale by about one band.
- *Patience* at 75 % or more moves a battle by about one band.
- A careful player reaches trust 2 with both voices by turn 10. Target: about one player in four on Standard reaches The
  Measure, **from every canon start** (`campaign2-reach`).
- The Breaking is reached about as often on each road by its own policy. The lever was the Charter road's proof gate:
  since C8 it is proof 4 on Easy and 3 on Standard and Hard (`RULES.breaking.charter`, `breakingNeed`; 12.3 #39), so
  `charter_breaking` reaches the Breaking on every level, played and forced.
- No first Workshop choice is made by more than half of the `policy` runs (note 31), counted from the first turn on
  which the Workshop shows two or more items (C8, 12.3 #40): on turn 2 it shows Jackrigs alone, by the teaching order
  (6.4), so a turn-2 purchase is teaching, not a choice. `policy` prints both the first purchase and the first choice;
  the policies buy through a Helps-reading buyer (the item whose Helps line moves their next target most).
- **Hard's campaign length** was planned at 13-22 turns; it measures 10-11 (charter 11, measure 10, breaking 11), and
  that is accepted (C8, 12.3 #42). Act III and the finale open at the end of turn 8 (#36 (b)), and a player who meets
  an ending's gate takes the finale; a longer Hard campaign would need a later Act III, which moves the teaching
  order's turns on every level for no gain in play.
- **Easy forgives** (C8, 12.3 #43): two Easy battles a commander who gives no orders can win (the Hungry Walk, where
  your squad and Burl's brood beat the purge, and Brine Ladder with the Detachment joining) are accepted; the
  `--passive` gate still holds every finale and every Standard and Hard battle.

### 8.3 Tuning plan

1. **`scripts/campaignsim2.mjs`**, a separate script.
   - It imports `runBattle`, `bandOf` and `kitHash` from `campaignsim.mjs` and the Chapter 2 modules (`ch2/map`,
     `rules`, `setup`), with its own `fixtureState`, `ROWS`, `TARGETS`, `LEVEL_ROWS`, `POLICIES` and cache file. A
     `--chapter` flag was rejected: `campaignsim.mjs` imports Chapter 1 statically.
   - It reads the `patience` tag's hp back so `policy` runs carry her hull.
   - Chapter 1's `campaignsim.mjs` is untouched.
2. **Stand-in.** A Normal Forge AI with the battle's roster grants, `casts: 1`, and *Patience* pre-placed where the
   row commits her.
   - Profiles: default, patient, and a new **siege** profile that holds its first attack until 2 Breakers exist (for
     Fortress rows). This needs a stand-in-only tune key (E10).
   - The Easy AI cannot be a stand-in, because it is Classic only.
3. **Refit `strength()`** on about 30 rows. Start values:
   - casters and siege units at cost × 1.0;
   - pinnacles: 700 for a Dockbarge, 600 for a Rootmaw, 750 for a Gloriole, all × hull;
   - 150 per pre-researched key;
   - **roster terms** `STRENGTH.roster[item]` and `STRENGTH.res`, fitted from rows with and without each grant (so the
     Workshop's Helps line can move, 5.3).

   Then `--emit` overrides into `ch2/overrides.js`. Goal: threat marks within one band in at least 95 % of measured
   battles (the ADV 9.2 gate).
4. **Two levers per row:** the bank and the count of pre-placed units. Command, doctrine and fort are fixed in
   `ch2/map.js`. This keeps the number of passes small.
5. **About 100-120 rows:**
   - every fightable system at its reachable supports and at Draw 0 / 2 / 4;
   - the Workshop roster states that the policies actually reach;
   - legacy banks (Chime Deep taken, the Well's hunger);
   - *Patience* on and off;
   - the Detachment joining or not;
   - both finales at 1 / 2 / 3 doors, with the two-seat Last Draw;
   - defences.

   That makes 6 seeds per row, and 10 seeds for rows with pinnacles.
6. **Policies:**
   - `charter`: light everything, swear;
   - `measure`: dark everything, both Compacts;
   - `breaking`: Mutiny, darks every relay;
   - `charter_breaking`: light some, dark enough for proof 4, swear, break;
   - `conqueror`: Mutiny, takes everything;
   - `rush`: the Crown as soon as possible;
   - `drifter`: no plan (lets favour fall to 0, signs nothing), to check that the Plead and militia rules keep the
     finale fair.

   Each runs from every canon start. The policies also record cores earned (target: 8-10 on the Measure road, 12-14
   on the Charter road), first Workshop purchases, and the length of each campaign.
7. **Time** (re-measured by the engineering review). Classic runs at about 0.33 s of wall time per game-minute
   (Deepbriar on a 128² map, 11:09 in 4.36 s); Deep Tier adds up to 15 %; 144-160² maps with 3-4 seats cost more;
   losses run to 35 game-minutes. Working figure: about 8-10 s per game, about 3 s of wall time per game at
   `--jobs 3`.
   - Per full pass: `odds` on Hard about 1,800 games (1.5 h); edge reruns (0.5 h); `--levels` Standard and Easy about
     1,900 games (2 h); policies × 3 levels (1.5 h); the strength refit (0.5 h). **About 5-6 h per pass.**
   - Expect 3 full passes plus targeted lever searches: **15-25 h of host time, about 4-6 calendar days**.
   - The project rule stays: `--jobs 3` at most. Chapter 2 tuning never runs alongside Deep Tier's own gates, and the
     production server shares the host.
8. **Coupling with Deep Tier.** Any Deep Tier balance or AI change after release invalidates the campaignsim2 cache.
   - **Freeze Deep Tier numbers before C7.**
   - Add a **12-row Chapter 2 smoke subset** (about 1 h) to Deep Tier's change checklist. **Built in C7's completeness
     pass:** `campaignsim2 smoke` (`SMOKE2`, 12 rows of `LEVEL_DOC2`, about 250 games, 15-20 minutes at `--jobs 2`,
     played without the cache; exits 1 when a band moved), listed in `ADVANCED.md` 11.2 and `TEST_PLAN.md`.
9. **Where results go:** this document's 8.4, `test/campaign2-setup.test.js` (`RECORDED`, the P0 cards on
   Standard) and `campaignsim2.mjs` `LEVEL_DOC2` (checked by `campaign2-setup`); every pass in `BALANCE.md` 25.

### 8.4 Recorded results (C7, 2026-12-26; review fixes; C8)

Five passes in C7 and four in its review fixes (`BALANCE.md` 25 and 26; the CAM 9.3 rule applies: change these
numbers only with a `campaignsim2` run and record it here, in `BALANCE.md` and in the tests). The levers (`ch2/map.js`):
Standard's own difficulty row (cut 30, the computer's period 40 and production 55 %, first attack no sooner than 5:00),
Easy's cut 40, Hard's Elite seats on the Hard computer (`DIFFICULTY.hard.hardFrom: 2`), the allies' computers
(`ALLIES[k].tune`: they support, they do not carry), and `TUNE2` per battle and level: `bank`, `cut`/`towerCut`,
`first` (per power at The Last Draw), `ai` (computer tune keys), `units` (Storm's Sink garrison), `ally` (the battle's
allies' computer), `escort` (the Hungry Walk's squad at the brood, `BATTLES.walk.escort` by default) and `s` (an entry
per door you hold, or per strike strength `S1`-`S3` in a defence, laid over the row). The card's terms were refitted
(`campaignsim2 fit`; `STRENGTH`, `THREAT`, with the enemy roster's research at 50 a key, shown as its own Why? row)
and 14 battles carry measured overrides (`ch2/overrides.js`: a delta on the formula, keyed without the card's
toggles, so flipping *Patience* or a Reserve moves the verdict only by the formula's own term). Chalk Sound at one relay
on Standard instead moves every kit's formula by its tune row's `marks` (−2, C8 review), since its lever (`ai.prodUp`)
is one the strength formula cannot see and an override on one kit made a stronger kit read harder.

- **Marks within one band of the stand-in: 138 of 138 rows (100 %; 135 at C7, `chalk1_w` added in the C8 review);
  the same band 110 (80 %); the finales' rows in the same band 24 of 24.** The card reads easier than the stand-in
  found on 8 rows (`chalk1_w` on Standard among them), harder on 20.
- **8.2's targets:** Easy 33 of 33 target rows (with Easy's own rows: Mirror Flats and the late battles without
  *Patience*), Standard 25 of 28 (24 at C7; C8 moved Chalk Sound at one relay onto its target with the computer's
  production share, 12.3 #44), Hard 28 of 28 (the misses and why in `BALANCE.md` 26 and 27).
- **Finales** (one / two / three doors): The Last Draw Easy 5.4 / 5.4 / 5.4, Standard 1.8 / 4.2 / 6.0, Hard 0.0 / 3.0 /
  3.6; Storm the Crown Easy 6.0 / 6.0 / 6.0, Standard 1.8 / 3.0 / 6.0, Hard 0.0 / 1.8 / 3.6. Each door helps.
- **A commander who gives no orders** wins no finale on any level and nothing on Standard or Hard; on Easy the Hungry
  Walk (your squad and the brood beat the purge) and Brine Ladder with the Detachment.
- Every policy finishes on every level, played and forced.

Best of the stand-in's profiles in wins of 6 (`d` default, `p` patient, `s` siege), the card's marks (`o` an override),
`(!)` outside 8.2's target, and the passive commander's wins of 3 on each level:

| Row | Group | Easy (casual) | Standard (casual) | Hard (full) | Passive wins (E / S / H) |
|---|---|---|---|---|---|
| proving | proving | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| cullet | teach | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| quill | teach | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| beacon | teach | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| plumb | plumb | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| hush | teach | 6.0 d, m1 | 4.0 d, m2 (!) | 4.0 p, m2 | 0 / 0 / 0 |
| gall | relay1 | 5.0 d, m1 | 5.0 d, m1 (!) | 6.0 p, m1 | 0 / 0 / 0 |
| chalk | relay2 | 6.0 d, m1 | 4.0 d, m2 | 5.0 d, m2 | 0 / 0 / 0 |
| fathom | line | 6.0 s, m2 | 4.0 s, m2 | 4.0 p, m3 | 0 / 0 / 0 |
| mirror | line | 6.0 p, m2 | 3.0 d, m2 | 2.4 p, m2 | 0 / 0 / 0 |
| walk | line | 6.0 d, m1 | 6.0 d, m1 | 3.0 d, m1 | 3 / 0 / 0 |
| shardmere | late (Easy) | 5.0 d, m1 | 0.0 d, m3 | 0.0 d, m4 | 0 / 0 / 0 |
| ladder | line | 6.0 d, m1 | 4.2 d, m2 | 5.4 d, m2 | 0 / 0 / 0 |
| amberdeep | late (Easy) | 6.0 d, m1 | 0.0 d, m4o | 0.6 d, m3o | 0 / 0 / 0 |
| firstlight | late (Easy) | 5.4 d, m2 | 0.0 d, m3o | 3.0 s, m2 | 0 / 0 / 0 |
| charter | late (Easy) | 5.4 d, m2 | 3.0 s, m2 | 1.8 p, m2 | 0 / 0 / 0 |
| defend | def2 | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| hold | fin2 | 5.4 d, m1 | 4.2 d, m2 | 3.0 p, m2 | 0 / 0 / 0 |
| storm | fin3 | 6.0 d, m1o | 6.0 s, m1o | 3.6 s, m2o | 0 / 0 / 0 |
| quill_b | - | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| plumb1 | plumb | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| gall_l | - | 6.0 d, m1 | 6.0 d, m1 | 6.0 p, m1 | 0 / 0 / 0 |
| gall2 | relay2 | 6.0 d, m1 | 5.0 d, m1 | 5.0 p, m1 | 0 / 0 / 0 |
| chalk1 | relay1 | 6.0 d, m1 | 3.0 d, m2 (C8: `ai.prodUp` 31 and the row's `marks` −2; was 0.0, m4) | 2.0 p, m4 | 0 / 0 / 0 |
| chalk1_w | - | 6.0 d, m1 | 4.0 d, m1 (C8 review: Weapons II, Armor I) | 4.0 d, m2 | 0 / 0 / 0 |
| chalk_chime | - | 6.0 d, m1 | 1.0 d, m2 | 5.0 d, m2 | 0 / 0 / 0 |
| fathom_p | - | 6.0 s, m2 | 6.0 s, m2 | 5.4 s, m2 | 0 / 0 / 0 |
| mirror_np | line (Easy) | 5.0 d, m2 | 1.0 d, m3 | 1.0 p, m3 | 0 / 0 / 0 |
| mirror_d2 | - | 5.4 p, m2 | 4.8 d, m2 | 3.0 p, m2 | 0 / 0 / 0 |
| ladder_j | - | 6.0 d, m1 | 4.0 d, m2 | 4.0 d, m2 | 3 / 0 / 0 |
| shardmere_p | late | 6.0 p, m1 | 3.6 p, m2 | 3.0 p, m2 | 0 / 0 / 0 |
| amberdeep_p | late | 6.0 p, m1 | 2.4 d, m4o (!) | 1.8 d, m3o | 0 / 0 / 0 |
| amberdeep_d3 | - | 5.4 s, m1 | 3.6 d, m2 | 3.6 s, m2 | 0 / 0 / 0 |
| firstlight_p | late | 4.8 p, m1 | 3.0 s, m3o | 1.8 s, m2 | 0 / 0 / 0 |
| charter_p | late | 6.0 d, m1 | 3.6 s, m2 | 3.0 s, m2 | 0 / 0 / 0 |
| charter_j | - | 6.0 p, m1 | 4.2 s, m2 | 6.0 d, m2 | 0 / 0 / 0 |
| defend1 | def1 | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| defend3 | def3 | 6.0 d, m1 | 5.0 d, m2 | 4.0 d, m2 | 0 / 0 / 0 |
| defend_l | - | 6.0 d, m1 | 5.0 d, m1 | 6.0 d, m1 | 0 / 0 / 0 |
| defend_b | - | 6.0 d, m1 | 4.0 d, m2 | 6.0 d, m2 | 0 / 0 / 0 |
| hold1 | fin1 | 5.4 d, m1o | 1.8 d, m3o | 0.0 d, m4o | 0 / 0 / 0 |
| hold3 | fin3 | 5.4 d, m1 | 6.0 d, m1o | 3.6 d, m2 | 0 / 0 / 0 |
| storm1 | fin1 | 6.0 d, m1o | 1.8 s, m3 | 0.0 d, m4 | 0 / 0 / 0 |
| storm2 | fin2 | 6.0 d, m1o | 3.0 s, m2 | 1.8 s, m3 | 0 / 0 / 0 |
| storm_c | - | 6.0 d, m1 | 6.0 d, m1o | 6.0 p, m1o | 0 / 0 / 0 |
| storm_j | - | 6.0 d, m1o | 5.4 p, m1o | 5.4 s, m1o | 0 / 0 / 0 |

---

## 9. Medals, endings and the Chapter 3 hook

### 9.1 Medals and commendations

- **Medals:**
  - **Gold:** 13 turns or fewer, no defeat, no relief, never on Easy.
  - **Silver:** 16 turns or fewer, at most 2 defeats.
  - **Bronze:** otherwise.
  - **Hard mark:** every battle on Hard.
- **The Long Haul ribbon:** both chapters finished, with a *recorded* Chapter 1 legacy. It shows both medals side by
  side, with a Saga Hard mark if both chapters were played all on Hard.
- **Commendations** are stored in the profile, shown on the end card, and have no effect on play:

  | Commendation | How |
  |---|---|
  | She Still Whistles | *Patience* was never destroyed |
  | Lights Out | All five relays dark at the end |
  | Three Voices | The Measure |
  | Strand Came Home | The Beacon won |
  | The Ledger Kept | The Ledger kept, and Plumb Station never fell |
  | Not One Step Back | No system lost to a strike |


### 9.2 Epilogue panels

At most **four panels** after the decision, then one hook card (9.3): about six screens in all, close to Chapter 1's
four or five. Each panel is at most 40 words and has a defined line for every flag value.
1. **The ending** (2.5). After a Compact, The Deep Well uses its broken-word variant: Burl's "you said share.", Orune's
   dark frame, and "The Compacts were broken at the Crown."
2. **Strand and *Patience*,** one sentence each, chosen by flag:
   - Strand: home with the Wren militia; or fallen in the finale, "He went down with his rifles, facing the right
     way."; or never found.
   - *Patience*: never lost, Varga, "She still whistles when the pumps run hot."; or lost in the finale, Penn, "We
     found her bell. Varga kept it."; or lost earlier and back from dock, "She limps. She flies."
3. **Mott and Hale,** one sentence each, chosen by flag:
   - The Ledger kept: "Mott's Ledger went to every school in the Reach." Handed over: "The Board filed the Ledger. Mott
     filed a complaint. Both are still waiting." Lost: "Nobody has the Ledger. Mott still recites it."
   - Hale, by his legacy track and whether he testified.
4. **The Chapter 1 echo.** Old Marrow's one line, set by both endings. For example, Watch then Measure: "the seed is
   grown. the seed says we."

### 9.3 The Chapter 3 hook

**One mystery: the people who stamped Survey Zero.** Mott's Ledger (5.12) shows that the survey behind the Deepbriar
order carries a stamp no office owns. Each ending glimpses the same thing from a different side, on one hook card that
joins the ending's line with Varga's shared line:

| Ending | The ending's line | Shared line (every ending) |
|---|---|---|
| The Deep Well | Burl: "the floor breaks. something under it. someone put it there. it wears the old mark." | Varga: "Mott's first survey has a stamp on it. Survey Zero. Not the Board's. Not anyone's we know." |
| The Breaking | Mott: "Five mouths collapsed. My mast still hears one. Far out. It calls in Survey Zero's sign." | (same) |
| The Measure | Penn: "There's a fourth voice in the song, Commander. It's singing the call sign on Mott's stamp." | (same) |

- Chapter 3 ("Survey Zero", a teaser only) would start from `profile.legacy.c2`, written in the same way as
  `legacy.c1`.

---

## 10. UI

### 10.1 The star map on desktop

- **Layout:** the wheel is drawn in a square on the left two thirds. The target card is a side sheet on the right, as
  in Chapter 1.
- **Header**, at most five chips: **Turn · Favour · Cores · Reserves · Draw**. The Draw chip appears with the first
  light-or-dark card (6.4). After the Hearing the Favour chip becomes a road badge (Charter or Mutiny). Proof is not a
  chip: it has no meaning on its own, so it lives on the Endings sheet.
- **The Endings sheet** opens from the Crown's glow (and from the Draw chip). One row per ending, with ticks for each
  gate and the numbers behind them:
  - "The Breaking: proof 2 of 3 (4 if you swear)."
  - "The Measure: Root Compact ✓, Facet Compact (trust 1 of 2), Draw 3 or less ✓, Storm the Crown."
  - The projection: "At this pace the Draw reaches 3 on turn 11 and 4 on turn 15. Level 4 closes The Measure."
  - The Deep Well: "Always open."
- **Voices row** under the header: three small portraits (Brask, Burl, Orune).
  - Each has a stance ring: gold, amber or teal, and red when hostile.
  - Burl and Orune show trust pips once they have spoken.
  - Tapping one opens that voice's sheet: stance, trust, open request, and what a Compact would cost. From the Act II
    card, Brask's sheet carries the Hearing preview (5.5).
- **Map layers:**
  - the Sounding Line ring with lit and dark lamps (R1-R5 badges);
  - the Crown's glow;
  - root lanes, shown only when usable;
  - the *Patience* and Detachment tokens;
  - request pins;
  - the Recon eye badge.
- **Enemy-phase animation** as in Chapter 1, plus a relay lamp flickering when the Draw gains a level.

### 10.2 The star map on a phone

- **Portrait:**
  - The wheel fits a 360 px wide screen: the inner ring at a radius of about 95 px, the outer ring at about 150 px.
  - Every system is a tap target of at least 44 px.
  - Labels use the short forms (4.3); outer-ring labels sit inside the ring, so none clips at 360 px. Full names
    appear on tap and on the card.
  - The header chips wrap to one line of icons with numbers. The Draw chip is the Crown's glow itself, with a number.
- **Bottom sheets**, each showing at most 6 rows before it scrolls:
  - **Target card:** Chapter 1's card plus at most four new rows, in this order:
    1. the *Patience* toggle with hull and risk;
    2. the Detachment's Join;
    3. research lines ("+ Breakers (researched)");
    4. the "Fields:" chips, or "Not flown".
  - **Orders sheet** (free actions): Workshop, Recon, Detachment, Refit, post a Reserve, sign a Compact. Each row has a
    one-line effect.
  - **Workshop sheet** (10.4).
  - **Endings sheet** (10.1).
- **Landscape:** the map scales to the height, and the card stays a side sheet.
- **Guard:** `starmap2.test.js` checks the Chapter 2 layout, label bounds and tap-target sizes at 360, 412 and 768 px
  widths (the Chapter 1 test has no tap-target check; this one adds it).

### 10.3 Briefing and debrief

- **The briefing** follows Chapter 1's format (2-3 lines, at most 50 words, plus one situational line), and adds:
  - a **goal line** ("Destroy the pylon nests", "Hold the Governor for 14:00");
  - a **"New:"** line, naming the one thing the throttle admits;
  - one tip preview for that new thing;
  - the "Fields:" chips, **only if the card did not already show them** (no flight this turn).
- **The debrief** carries the light-or-dark card, the Ledger card, the refit choice for *Patience*, and the hull
  result ("*Patience* came home at 50 %").
- **The Hearing** is a full-screen card with three buttons (Swear, Plead, Refuse). The reason a button is disabled is
  written under it ("You signed the Root Compact."), and each enabled button says what it costs later ("The Breaking
  will need proof 4.").

### 10.4 The research (Workshop) screen

- **A bottom sheet on phones, a modal on desktop.**
- **Top line:** "Cores 4 · one purchase this turn".
- **One card per visible item**, two lines:
  - name and cost;
  - **Helps** (the next battles whose verdict improves, with the band change).
  - A tap opens **Gives** and **Teaches** (one line each).
- **Bought items** collapse to a single "Done" row (Field Fitters starts there). Locked items show what they need
  ("Needs: Crane Hall, Act III").
- **Confirming** shows the effect once more: "Arrives next battle with 2 Jackrigs pre-placed."

---

## 11. Engineering plan

### 11.1 Shape

**Export, don't extract; fork, don't adapt.** The first version planned a shared `core.js` and a chapter adapter
inside `starmap.js`. The engineering review showed that most of those helpers are Chapter 1-specific (`suppliedIn`
hard-codes the powers and the Pact, `supportOf` names Pale Ford, `yourMods` names Chapter 1 systems, `threat` reads
Chapter 1's overrides, `reduce` clamps `up` to 2), and that `starmap.js` (1,578 lines, 42 rules calls, 15 Chapter 1
ids) cannot be guarded in CI without a DOM. So:
- **Chapter 1 gets additive exports only.** `setup.js` already exports `battleSeed`, `strength`, `threat`,
  `suppliedIn`, `clock`, `num` and `round50`. It adds exports of `reduce` (with a max-level parameter whose default is
  today's 2), `unitEntries`, `seatKit`, `cardSide`, `supplyRule` and `fillText`. No Chapter 1 function changes.
- **Everything map-bound is forked** into `src/campaign/ch2/`: map, rules, setup, legacy, story, tips, overrides.
- **The client forks too:** `starmap2.js` (the wheel) reuses the already exported pure helpers (`fitView`,
  `strikeLabelAt`, `modParts`, `verdictHTML`, `cardLinesHTML`, `whyHTML`) and leaves `StarMap` untouched;
  `campaign2-flow.js` forks `afterBattle` and `storyCtx`.
- **Shared shells are parameterised** where they must be: the store, the tutorial, and the per-chapter speakers, banks
  and tips that `play.js`, `tips.js`, `comms.js` and `portraits.js` read.
- **A golden test comes first** (C0) and proves Chapter 1 unchanged.

### 11.2 Files

| Area | File | New or changed | Size |
|---|---|---|---|
| Chapter 1 setup | `src/campaign/setup.js` | **Additive exports** (11.1). No behaviour change | XS |
| Chapter 1 controller | `src/client/campaign.js` | **One addition**: write `profile.legacy.c1` at the Throat decision (around line 503); before `store.reset()` on a finished save (line 104); and once on load from any `phase: 'done'` save | S |
| Store | `src/campaign/store.js` | **Parameterised**: `createStore(io, chapter)`, with `chapter = { keys, migrate, newCampaign }`. Chapter 1's default is byte-identical. `reset()` touches only its own chapter's keys. The profile stays shared and gains `legacy.c1`, `legacy.c2`, `lastChapter` | S |
| Chapter 2 data | `ch2/map.js` | **New**: 16 systems, short labels, lanes, root lanes, start tables, `KIT`, forts and doctrines (5.11), relay effects, set pieces, the Workshop table, requests | M |
| Chapter 2 rules | `ch2/rules.js` | **New**: the turn machine, supply with stances, the Draw, relays, cores and the Workshop, trust and Compacts, the Hearing (with Plead), *Patience*, Recon, the Detachment, requests, three kinds of strike, endings and their gates (for the Endings sheet), epilogue, medal | L |
| Chapter 2 setup | `ch2/setup.js` | **New**: `buildBattle`: roster grants (yours and the enemy's), research keys, pre-placed pairs and loans, *Patience*, goals, tags and seat-hub refs, `at` placements, scripted casts, two enemy seats, ally seats, the throttle, "Fields" chips. Imports Chapter 1's exported helpers | L |
| Legacy | `ch2/legacy.js` | **New**: `legacyOf(c1state)`, `CANON[ending]`, `consequenceLine(legacy)`, `startState(legacy, seed, level)` | S |
| Text | `ch2/story.js`, `ch2/tips.js`, `ch2/overrides.js` | **New**: all text and scripts with legacy variants, Chapter 2's `SPEAKERS` and `BANKS`; ADV 9.3's tips plus Chapter 2's map tips | L |
| Tutorial | `src/campaign/tutorial.js`, `tutorial-ui.js` | **Changed**: `createTutorial(STEPS, text)`; Kettle Yard passes today's table (`HOME`, `NEST`, `WIN_STEP` move into it). The Proving adds a cast step that needs ADV M4's touch cast state | M |
| Battle shell | `play.js`, `tips.js`, `comms.js`, `portraits.js` | **Changed**: take `SPEAKERS`, `BANKS` and `TIPS` from the active chapter; four new portraits | S-M |
| Title and select | `main.js`, `campaign.js` | **Changed**: chapter select, the drill prompt, Continue picks the chapter played last and its battle key | S |
| Chapter 2 client | `starmap2.js`, `campaign2-flow.js`, `campaign2.js` | **New**: the wheel, chips, the Voices row, Orders, Workshop and Endings sheets, the Hearing card, recap and canon picker, reading *Patience*'s hp back | L |
| Engine (sim) | `game.js`, `ai.js` and related | **Changed, inert when absent** (11.3) | M |
| Maps and art | `maps.js`, terrain art | `crown` (128², 4 starts), the Governor's art | M |
| Tooling | `scripts/campaignsim2.mjs` | **New**: rows, policies, the siege profile, the Deep stand-in, *Patience*'s hull | M |
| Docs | `docs/ADVANCED.md`, `docs/CAMPAIGN2.md` | ADV 9.2, 11.3 M8 and decision 11 rewritten for this plan (C0); CAMPAIGN2 written at C8 | S |

### 11.3 Engine additions (the re-scoped M8)

The Classic and Chapter 1 hashes stay identical. Every addition is inert when absent. Hooks that a Deep Tier milestone
already touches are folded into it, so its gates cover them and there are fewer lockstep bumps.

| Id | What | Folded into |
|---|---|---|
| **E1** | Per-seat roster grants (`scenario.seats[i].roster`), for every seat (yours, enemy and ally). They reject Deep Tier types in a Classic game | ADV M3 (ADV 3.12 already plans per-seat unlocks) |
| **E2** | The kit's `up` opened to level III, plus a `res` list of research keys, for Deep Tier seats only. The Classic clamp stays 0-2 (`game.js:122-123`) | ADV M3 |
| **E3** | **Kit options.** A unit entry's third element becomes `string \| { hold, hp, energy, tag, at }`; a pre-build takes `{ tag, at }`. `reduce` keys entries on their serialised options and never merges tagged entries; `unitEntries` never splits them; hp stays an integer percentage. The result payload carries `tagged` hp, the goal state, and the event tags that mark `seen` (6.3) | Energy part in ADV M4; the rest in C1 |
| **E4** | Two enemy seats in a campaign battle, on one team. The sim already supports N players; the work is on the setup and card side | C1 |
| **E5** | `scenario.goal` (`wipe`, `destroy`, `survive`, plus `guard`), seat-hub references `{ seat, hub: true }`, and `game.over`/`winner` set by the goal. The `x_governor` type (`faction: 'forge'`, kit-only, `data.test` exception, card, picking, minimap, never salvaged). The new op `hold` lives in `ch2/setup.js` | C1 |
| **E6** | A per-seat flag that turns off automatic abilities (Easy pinnacles) | ADV M7 |
| **E7** | Explicit placement: `at: [tx, ty]` on kit units and pre-builds (today `applyKit` spawns units in a block 7 tiles in front of the hub) | C1 |
| **E8** | Scripted system commands for seat −1, at set ticks: `{ t: 'cast', tag, ab }` (target: the nearest enemy unit in range, ties by id) and `{ t: 'mode', tag, mode }`. Used for Easy casts and the Heliostat unfold | C1 |
| **E9** | The AI respects seat rosters through ADV 7.1's `trainBlock`/`hasTech`. ADV's `pinnacle` knob is dropped in favour of the roster | ADV M7 if possible, else C1 |
| **E10** | A stand-in-only tune key for the siege profile ("hold the first attack until N Breakers exist") | C1, with E9 |

- **Lockstep:** E8-E10 change `src/sim/` (`ai.js`, `game.js`), so the sim version changes (`build.mjs` `LOCKSTEP_FILES`).
  Ship them in one bump, with ADV M7's if the timing allows.
- **Re-scoping M8:** ADV 9.2 plans Deep Tier inside Chapter 1, with a `CAMPAIGN_VERSION` 3 migration, and says
  Weapons/Armor III stay skirmish-only. This plan makes **M8 = the remaining hooks plus Chapter 2**:
  - Chapter 1 never sets `setup.tech` and gets no migration.
  - The Workshop sells level III (ADV 9.2 is rewritten to say so).
  - ADV 9.2's unlock order (Fitter, then Jackrig, then Crane Hall and Breaker, then the Dockbarge) survives as the
    Workshop's pacing.
  - ADV 9.2, 11.3 M8 and decision 11 are rewritten in the same change as C0.
- **How battles get Deep Tier:** `ch2/setup.js` sets `setup.tech = 'deep'` (ADV 3.12) on every battle; per-seat
  `roster`, `res` and `up` 0-3 go in `scenario.seats[i]`; enemy ceilings go in `aiTune` (`tier`, `casts`) and the fine
  limits in the roster. Tests check both ways that Chapter 1 never sets `tech`.

### 11.4 Save format and migration

```
rift.campaign2.v1 = { v: 1, chapter: 2, seed, level, phase, turn,
  legacy: { ending, stance, chime, relay, wren, favour, reserves, tech, medal, level, seed, source },
  sys: { <16 ids>: { owner, F, cmd, doc, gar, relay?: 'lit' | 'dark', litOnce? } },
  draw: { level, pips }, cores, proof, workshop: { done: [ids], boughtTurn },
  favour, reserves, board: 'board' | 'charter' | 'mutiny',
  voices: { burl: { spoke, trust, compact, hostUsed }, orune: { spoke, trust, compact, hostUsed, hostile } },
  patience: { have, hull, dock, battles, flown, refits: [] },
  detachment: { have, at, rest }, recon: { sys, until, grounded },
  requests: [{ id, until }], pending: { strikes, skipNext }, battle,
  flags: { act, ledger, hearing, ending, beacon, testimony, plumb, files, ... },
  record: { battles, defeats, streak, reliefs, restarts, lowest, finalTurn, patienceLost },
  seen: { beats, tags }, report, ctl }
```
- **Size:** about 3 KB.
- **`migrate()`** for Chapter 2 starts at v1 and requires the 16 Chapter 2 ids. Anything else loads as null.
- **Coexistence:** Chapter 1's key, format and `migrate()` are untouched, so both chapters can be in progress at once.
  Resetting one chapter never touches the other's keys.
- **Battle snapshots** follow the existing rule: after a new build is deployed, the battle restarts from its briefing,
  with *Patience* at her stored pre-battle hull.
- **The profile** gains `legacy.c1`, later `legacy.c2`, and `lastChapter`. `loadProfile` already keeps unknown fields
  (`store.js:121`).

### 11.5 Tests

| Test | What it checks |
|---|---|
| `campaign1-golden.test.js` (**written first**) | Chapter 1's five policies × 2 seeds, driven by **forced battle results** (as `campaign-flow.test.js:125` does) against **committed fixture JSON**: identical setups, cards, events and saves, plus the pure starmap helpers (`header`, `mapIntel`, `laneStyles`, `displayState`). No campaignsim battles (far too slow for CI) |
| `campaign2-legacy` | All ~30 Chapter 1 end states plus the three canon starts give a valid start with no undefined fields, and the first report renders. Every knob in 2.2 has an effect. Invalid combinations are rejected. Legacy pips never exceed +4. Each start has a consequence line. The backfill writes once |
| `campaign2-reach` | With forced wins, from every canon start and every Draw-relevant legacy, the `measure`, `breaking`, `charter_breaking` and `charter` policies reach the endings their rules allow. Any legacy meant to lock an ending is listed in the test with its reason (none today) |
| `campaign2-rules` | Supply with every stance; the Draw's net pips and levels; light, dark and the claw-back; relay effects; cores; one Workshop purchase per turn; trust only after the voice has spoken; the Compact gates; the Hearing's three buttons; the militia ally; *Patience*'s bands, Withdraw and dock; Recon, flak and jamming; Detachment outcomes; request deadlines (and `survey` only with a lit relay); one strike per turn; endings and their gates; medals |
| `campaign2-flow` | The whole campaign to each ending through pure helpers with forced results, like `campaign-flow.test.js` |
| `campaign2-setup` | Every fightable system × support × Draw × legacy builds a kit with `scenarioSkipped == 0`. `setup.tech === 'deep'` on every Chapter 2 battle and never on Chapter 1. Roster grants match the Workshop, and enemy rosters match the throttle. Goals, tags, seat-hub refs and `at` tiles are valid. The recorded campaignsim2 numbers |
| `campaign2-battles` (smoke) | `createGame` on every Chapter 2 battle; step about 1,200 ticks with Easy, Normal and Hard enemy seats, catching AI exceptions (an exception in `aiThink` freezes clients, ADV 7.1); goal state is integer-only (the determinism walker) |
| `campaign2-teaching` | One new strategic idea per turn and one new battle thing per battle (6.4) on every policy route; latest turns met; no finale with more than one unseen tag; every tag's tip exists |
| `campaign2-story` | Length limits; every speaker exists; every beat, briefing and debrief has text for every legacy value it reads; Burl says "i" until `three` and "we" only in the Measure lines; Burl never says "the old one"; Orune is never "she"; every speaker pair that can share a channel differs by at least 0.09 in OKLab |
| `tutorial-proving` (C3) | `createTutorial` with no table, `{ restore }`, `KETTLE` and `(STEPS, TEXT)` all run Kettle Yard; the Proving's table has text for every step; a bot plays the Proving in order with the mouse and with the touch two-step cast (place, confirm), the scripted wave goes out once, the run is deterministic; failsafes |
| `campaign2-store` | Both chapters in progress at once; resetting one keeps the other; Continue picks the right chapter and battle key; the legacy backfill happens once; unknown profile fields kept |
| `resume` | A Chapter 2 battle with a goal, tags and *Patience* resumes to the same hash and the same tagged hp |
| Simulation | `goal.test.js` (each goal kind, seat-hub refs, `game.over`/`winner`, integer-only, order independence, the determinism walker); `applyKit` roster, clamp, `{ hp, energy, tag, at }` and no merging of tagged entries; scripted `cast` and `mode`; the Governor accepted only from a kit; **AI roster respect** (a seat never trains outside its roster in a 20-minute game); **Easy pre-placed casters apply their statuses**; Classic hashes unchanged |
| `starmap2` | The Chapter 2 layout, label bounds and tap targets at phone widths |
| e2e (not in CI) | Phone 360 px: chapter select → picker → Workshop → *Patience* toggle → the Proving cast; a Chapter 2 battle "save and exit" then resume; the Hearing with a disabled-reason line; `npm run shots` before and after for the Chapter 1 star map, to guard shared code |

### 11.6 Milestones

Effort is relative to Chapter 1's campaign build, counted as 1.0 (about 10 days in git history). Sizes are the
engineering review's.

| Step | Content | Size | Can start |
|---|---|---|---|
| **C0** | The legacy write and backfill in Chapter 1; the additive exports; the store parameter; the golden test (forced results, fixtures); the ADV doc rewrite (9.2, 11.3 M8, decision 11) | S (0.05) | **Now**, before ADV M7. It changes no Chapter 1 behaviour |
| **C1** | Engine: the parts of E1-E10 not folded into ADV M3, M4 and M7; `x_governor` data; sim goals; the lockstep bump | M (0.25) | After ADV M7 |
| **C2** | `ch2/map`, `rules`, `legacy` (these need only type ids, so they **start alongside ADV M4-M7**), then `ch2/setup` with the P0 systems and their tests; the campaign playable headless in campaignsim2 | L (0.4) | `map`/`rules`/`legacy` now-ish; `setup` after C1 |
| **C3** | `ch2/story` with legacy variants, tips, director triggers; per-chapter speakers, banks and tips in the battle shell; `createTutorial(STEPS, text)` and the Proving script | M-L+ (0.2-0.25) | Alongside C2; the Proving's cast step after ADV M4 |
| **Gate** | **Vertical slice after Act I** (the Proving through Gall Barrow): a phone review and a mini-tune before Act III content is built | — | After C2-C4 cover Act I |
| **C4** | Client: chapter select, the drill prompt, two-chapter Continue, recap, picker, `starmap2`, chips, the Voices row, Orders, Workshop and Endings sheets, the Hearing card, `campaign2-flow` (**done 2026-12-26**, behind the release switch) | L (0.35) | After C2's rules |
| **C5** | The `crown` map (passing `maps.test`), start tables for the 8-player maps, the Governor's art, four portraits; `npm run shots` scenes (**done 2026-12-26**) | M (0.1-0.15) | Any time after C1 |
| **C6** | P1: the Detachment and requests (rules, setup, UI), after a phone review of C4 (**done 2026-12-26**) | S-M (0.05-0.1) | After C4 |
| **C7** | campaignsim2, the strength refit (with roster terms), 3 tuning passes. Deep Tier numbers frozen first. **Built 2026-12-26** (4 passes and a completeness pass, 8.4) | M (0.15 engineering + 15-25 h of host time) | After C2, C5 and C6 |
| **C8** | Phone e2e, polish, docs (`docs/CAMPAIGN2.md`, the README section, the `CLAUDE.md` lines), the release | S (0.05-0.1) | Last; **built and released 2026-12-26** |
| **Total** | | **About 1.6-1.9× Chapter 1** | |

Ship it as one release after C7 passes. Until then, the chapter card can say "Coming soon".

**Progress.**

- **C0 done (2026-12-25).** `test/campaign1-golden.test.js` came first: the five campaignsim policies x seeds 1-2,
  each on a fixed level, with forced battle results (seed 2 loses every third battle), compared step by step against
  `test/fixtures/campaign1-golden.json` (setups, cards, events, saves, reports, the starmap's pure views, briefings,
  debriefs, decisions and epilogues; 10 runs, 9 finished). Additive exports in `setup.js` (`reduce(mods, seat, maxUp
  = 2)`, `unitEntries`, `seatKit`, `cardSide`, `supplyRule`, `fillText`), with E3's merging rule (entries merge per
  type and options; a tagged entry never merges and is never split). `createStore(io, chapter)`: Chapter 1's default
  writes the same text; each chapter has its own campaign and battle keys and `reset()` drops only those. The
  profile gains `legacy.c1`, `legacy.c2` and `lastChapter`, each validated and present only once written (a profile
  from before loads exactly as it did). `rules.legacyOf` makes the record of 2.2 (ending, stance, Chime Deep, relay
  `shut`/`restored`/`never`, Wren, favour, reserves, captured tech, medal, level, seed, `source: 'played'`);
  `recordLegacy` writes it at the decision, before a finished save is reset, and once when a finished save loads
  (only when it differs, so the backfill is free). ADV 9.2, 11.3 M8 and decision 11 are rewritten.
- **C1 done (2026-12-25).** The audit found none of E1, E2, E3 (beyond the sim's energy field), E6 or E9 built in ADV
  M3, M4 or M7, so C1 built all of E1-E10 (E4 needed nothing in the sim: two enemy seats on one team already play;
  `goal.test.js` covers them). Decisions taken while building, within 11.3:
  - **Roster (E1):** a list of the seat's Deep Tier unit types, structures and research ids (Weapons and Armor III
    included); Classic types are never limited, no roster means everything. `rosterBlock` is read by `trainBlock`,
    the build command, `researchBlock`, the card (the slot stays, locked with "Not available in this battle"), the
    computer (training, its tier-3 structure, its pinnacle producer, research) and the Full governor's tier-3 build.
    Every roster entry in a Classic game is skipped and counted.
  - **E2:** `up` 0-3 in Deep Tier (Classic 0-2); `res` takes Deep Tier research other than Weapons and Armor.
  - **E3/E7:** unit entry `[type, n, 'hold' | { hold, hp, energy, tag, at }]`, pre entry `['type', { tag, at }]`; a
    tag is `[a-z][a-z0-9_]*`, at most 24 characters; malformed options skip the entry. `taggedHp`, `goalState` and
    `eventTags` (the enemy tags of 6.3 from a tick's events) are the result payload's parts: `resultOf` adds
    `tagged` and `goal` whenever the game has tags or a goal (never in Chapter 1, whose payload keeps exactly its five
    fields) and `seen` from the set the battle shell gathers with `eventTags`; gathering that set over a battle and
    keeping it across a resume is battle-shell work for C4 (completeness pass). `taggedHp` counts a dead entity at
    the full health and shields it had at the start (`game.tagMax`), also after the step swept it away (review fix),
    and counts shields, while a kit's `hp` option sets health only. A tagged unit entry (never split) above 32 is clamped
    and the rest counted in `scenarioSkipped`; `energy` is checked against the seat's maximum after the kit's research (a Cantor
    with Deep Chorus may start at 200). `seatKit`, `cardSide` and `supplyRule` take a trailing `maxUp = 2` for
    Chapter 2's level III. A guard loss reports `won: false` with neither `eliminated` nor `withdrawn`: Chapter 2's
    result rules read `goal.done`.
  - **A unit the script names belongs to the script:** the computer neither counts nor orders a unit whose tag a
    scenario command names (`game.held`, built once from `scenario.cmds`). Without this rule Easy's pre-placed casters
    walked off to the rally point (the support code moves casters) and their scripted casts never came. Every other
    tagged unit is an ordinary unit to the computer, so the campaignsim2 stand-in takes *Patience* (tagged `patience`
    so her hull can be read back) out with its attacks (review fix; the first rule left every tagged unit parked). No
    unit carries a tag outside a Chapter 2 battle. A held pinnacle still counts toward its limit in the computer's
    scan (as in `trainBlock`), so a seat holding a held Mawkeeper never queues a Rootmaw the sim would refuse.
  - **E5:** `scenario.goal = { k, sec?, seat?, targets?, guards? }`; the goal check runs after the victory check's
    eliminations, guard first; a goal win needs a living player on the goal's side; the `over` event carries `goal`.
    A malformed goal is skipped and the battle plays `wipe`. The Sink Governor: Forge, 4×4, 4000 hp, armour 3, cost
    0, tags `objective`, `kitOnly` (no builds list, refused by the build command, `salvageBlock` and the card's
    Salvage plan; left out of the about page's reference and the gallery's structure rows); an original procedural
    model (valve drum, clamps, wheel, relay mast with a violet beacon) and a breathing core with a blinking beacon,
    gallery scenes `governor`, `governor-far`, `governor-near` (C5 may still revise it). Its `objective` tag gives it
    the capital repair rule (5 hp/s per Engineer, at most two at once), so an Engineer cannot undo a siege (review
    fix: the first build healed 200 hp a tick). A structure tagged `guard` or `target` is never salvaged (sim and
    Salvage button). A target on the goal side's own entity, a guard on an enemy's, and a seat-hub reference to the
    wrong side are skipped and counted (the reference tags nothing). The minimap marks the goal by shape, in white on
    a dark rim (no team colour is white): a ring with four crosshair ticks for a target, a diamond for a guard; a
    structure shows seen or not, a target unit only while the side sees it. The HUD goal line and bar stay C4.
  - **E6:** `noAutoCast` turns off the seat's automatic powers (Shed Thorns' trigger); auras and heals stay on.
  - **E8:** `scenario.cmds = [[tick, cmd, every?]]` (`every` at least 20 ticks); the sim applies them itself after
    the computer players, so they never travel in the log and a resumed battle replays them. A cast goes to the
    nearest enemy unit within the spell's range that the spell affects (ties by id; ground only for Broadside and
    Shed Thorns; undetected units lying low are passed over), in front of the caster's orders; a form switch
    likewise. Only enemy-facing abilities may be scripted (not Brace, Weld or the form switch as a cast). They are
    also accepted as seat −1 commands, which no client can send. A cast fires only on its ticks and only if it can
    then (energy, cooldown, an enemy in range), so 6.5's "again each time its energy is full" is written as a short
    `every` (20-40 ticks): a cast that cannot be paid is simply not made.
  - **E10:** AI tune key `siegeWait` (0-8, 0 on every level): the first attack waits until that many siege units
    stand, at most until 15:00.
  - Gates (`TEST_PLAN.md` "Chapter 2 C0+C1", `BALANCE.md` 20): Classic `aimatch --hash`, the 26 Chapter 1 battles,
    `campaignsim odds` and the 288 computer-only Deep Tier games byte-identical to `11521ca`; raid and Full labs line
    for line as before. One lockstep bump (sim version `48095a3b7b35` → `fc5aa060c055` after the completeness pass and the review fixes;
    every gate re-run on that final code). No player-facing change: no
    "Coming soon" card yet (the chapter select is C4).
  - **Review fixes (2026-12-25).** The engine and gameplay reviews' must-fix and should-fix findings, each reproduced
    first and each with a test: the Governor repairs like a capital; guard and target structures cannot be salvaged;
    `taggedHp` keeps a swept dead entity in the total; a scripted cast at an enemy exactly at range² + 1 no longer
    throws (which dropped every later caster of that command); wrong-side targets, guards and seat-hub references are
    counted; the setup helpers pass `maxUp`; the computer leaves only script-named tags alone (so *Patience* fights in
    `campaignsim2`); the minimap marks the goal by shape in white, and a target unit only while seen. Also from the
    notes: scripts take only enemy-facing abilities and aim at units the ability affects, a tagged entry above 32 and
    `energy` against the researched maximum are checked. Left for C2/C4 (`BACKLOG.md`): the Governor's role line, the
    roster-lock glyph, `eventTags` by vision, Autonomy and tagged units, `noAutoCast` only on Easy seats.
- **C2 done (2026-12-25).** The pure campaign modules of 11.2 in **`src/campaign/ch2/`**: `map.js` (the 16 systems
  of 4.3 with short labels, lanes, root lanes, start tables, `KIT`, forts and doctrines of 5.11, relay effects,
  sites, set pieces, the Workshop table, allies, strike camps, the throttle tables, strength and threat constants),
  `rules.js` (the turn machine with every P0 and P1 rule of 5: supply with stances and corridors, the Draw, light,
  dark and the claw-back, cores and the Workshop, trust and the Compacts, the Hearing with Plead, *Patience*, Recon,
  the Detachment, requests, three kinds of strike, endings and their gates, the Endings sheet, epilogue flags, medal,
  commendations, `legacyOf2`), `legacy.js` (`legacyOf`, `CANON`, `consequenceLine`, `startState`), `setup.js`
  (`buildBattle`), `store.js` (the `CHAPTER2` chapter for `createStore`: keys `rift.campaign2.v1` and
  `rift.campaign2.battle.v1`, `migrate2`, `recordLegacy2`), `story.js` (**placeholder** text keyed for every id the
  rules emit, the four new speakers with the colours of 2.3, Hale's post by legacy; C3 writes the real text) and an
  empty `overrides.js`. `buildBattle` is the single source of every Chapter 2 battle's numbers, as in Chapter 1: one
  modifier list gives the card and the setup. It imports Chapter 1's helpers (`reduce`, `seatKit`, `battleSeed`,
  `clock`, `round50`) and changes none of them; its own supply rule counts `['type', { tag }]` pre entries (Chapter
  1's `supplyRule` reads `TYPES[p]` and would throw on one). `setup.tech === 'deep'` on every Chapter 2 battle; no
  Chapter 1 file changed. **`scripts/campaignsim2.mjs`** plays the P0 battle table (`battles`) and whole campaigns
  (`policy`, `--forced` for forced wins) with the stand-in of 8.3 (Normal Forge, the battle's roster, `casts: 1`;
  profiles default, patient and siege) and reads *Patience*'s hull, the goal and the enemy mechanics met back into the
  same payload `resultOf` builds. Chapter 2 is still invisible to players (no client code imports `ch2/`; since C3 the
  battle shell and the `#debug` hook do, see the C3 review notes in this section).
  Decisions taken while building:
  - **Base Autonomy is off in every Chapter 2 battle** (`scenario.noGov: true`, as Chapter 1). `auto.js` and
    `gov.js` may adopt and move units of your seat, and a tagged unit (*Patience*, a loan, a guard) must stay where
    the battle put it; no Chapter 2 rule needs a governor (the BACKLOG question from C0+C1).
  - **The `crown` map is a stand-in until C5:** Four Winds (4 starts, 128²), as the C2 brief asks; 7.2 names Wardstone
    Ring as the fallback, and `START_TABLE[8]` already handles an 8-start map. Shardmere also plays on Four Winds.
  - **Seats:** 0 you; 1 the enemy (and 2 the second enemy of The Last Draw); then up to two allies on the free starts
    of `START_TABLE` (a 4-start map has room for one ally beside two enemy seats). Two-start maps take no ally, so a
    Compact host and the Detachment join only on maps of 4 or more starts (5.8's rule, applied to hosts too).
  - **The throttle (6.3)** admits one unseen tag in 6.3's order: the battle's set piece, *Patience*'s first flight,
    your new unit (Workshop pair or loan), an unseen `destroy` or `survive` goal, the enemy's pre-placed mechanics in
    the order of 6.2, then what its roster could field (never on Easy). A goal is structural (it cannot become a
    stand-in), so an unseen goal kind that is not admitted still plays and is marked seen when fought (completeness
    pass: the first build put goals before the set piece, which swapped a set-piece target such as the Mawkeeper for
    a stand-in on an unusual route).
    **`guard` never takes the slot:** in 7.2 it always rides with another lesson (the Beacon teaches Deploy, the Walk
    enemy shells, a defence Brambles); it is marked seen when fought. An unseen enemy unit that is not admitted becomes
    Classic stand-ins of about the same cost (its `at`, `hp` and non-script tag kept); an own pair or loan not admitted
    is left out; the enemy roster lists only seen or admitted mechanics (and the pinnacle only where the battle names
    it). The finales admit everything. *Patience*'s first flight is refused (`firstFlight`) into an unseen set piece
    or goal kind.
  - **What a battle teaches** is marked from the result: its goal kinds and your placed new things when the battle
    was fought or won, the enemy's from `result.seen` (`eventTags`, real events only). A skipped Proving still marks
    `casters` seen (a player who skips it knows casters; otherwise the throttle would hold back the first pair).
  - **The Hearing** comes due when Act III starts (two Line systems held, or the end of turn 11): in the debrief after
    the battle that started it, or in the next report. No operation and no enemy phase run until it is answered.
  - **Act changes:** Act II at the first Line system held or the end of turn 6; Act III as above. The Board's dispatch
    runs at each.
  - **Corridors and reach:** supply passes through a power's systems under its Compact and the Board's on the Charter
    road (5.1), and those systems also give reach ("their systems block nothing"), so the Charter road reaches Fathom
    Weir through Brine Ladder. They add +1 support, never a forward base.
  - **Strikes:** at most one strike is announced a turn, by priority the Board's barrage, the broods, the Lattice; a
    displaced power waits a turn (`pending.waiting`).
  - **The Detachment** stands at the system you gained last (a simplification of 5.8's token); Take needs a
    Favourable band and Raid an Even band, both from `buildBattle` with the militia kit in your seat (`op.detach`).
    Join needs the target to be its system or next to it (`joinBlocked` 'far'); a raid is spent by the next battle
    there (at Begin; a restart rebuilds it).
  - **The magazine refit** gives +200 flux, not energy: the Dockbarge has no energy (Broadside is cooldown-only).
  - **Text:** card lines, status lines, beats, requests, the consequence line and briefings are ids with arguments;
    `ch2/story.js` holds a `[C3]` placeholder for each, and `campaign2-flow` fails on an id without one.
  - **First numbers** (campaignsim2, `BALANCE.md` 21; full tuning is C7): the P0 table on Standard, 2 seeds a row,
    the default profile; and the seven policies of 8.3 from every canon start with forced wins (each reaches its ending
    from every one of the 57 Chapter 1 end states and the canon starts, on every level: `campaign2-reach`) and with
    played battles (every policy reaches its ending). **Known for C7:** the campaign plays far shorter than 7.2's
    timeline: `rush` won Storm the Crown on turn 4 of a played Standard campaign, and the policies lose almost no
    battle; on the P0 table 41 of 57 marks are within one band of the stand-in (the strength refit of 8.3).
  - Gates (`TEST_PLAN.md` "Chapter 2 C2"): no file under `src/sim` or Chapter 1's campaign changed, so the sim
    version is unchanged; Classic `aimatch --hash`, the 26 Chapter 1 battles, `campaignsim odds` and the Deep Tier
    computer-only games byte-identical to `3b1fb2d`; the Chapter 1 golden test unchanged.
- **C2 completeness pass (2026-12-25).** Checked item by item against sections 2-9 and 11; fixed or finished:
  - **Easy plays Classic on every enemy seat** (6.5, 8.1): an Elite or Apex seat that Easy's Command shift makes a
    Normal computer trained seen Deep units at tier 3 and cast its pinnacles' powers. Every Easy enemy seat now has
    `aiTune` `tier: 1`, `casts: 0` and `noAutoCast`; its Deep threats are the pre-placed units and the scripts.
  - **Storm the Crown** gets its +1 Breaker per lit relay the Board still holds (7.2 row 15b); the Board's firebase
    camp no longer fields its Fitters and Jackrig twice.
  - **Rules:** Penn's listening beat (5.4; report beat `listening`, after `ilun_truth`: trust +1 with both voices,
    once, when both have spoken and stand at 1 or more); `logs_signed` in the debrief after `logs` (it waited for a
    second relay); act cards reached at the end of a turn play in the next report (`report.acts`; they were never
    shown); `column` no longer repeats after The Beacon's `strand_found`; Workshop items stay hidden until their
    prerequisite item is bought (5.3); a newcomer's extra sentence (3.3: `report.teach`, a chosen history only);
    `hearingView` (5.5's preview and Hearing card in numbers); Patience's "If she falls" card line (5.6); the militia
    says whose it is (`militiaOf`: Mott, Hale or Varga, 5.5); the epilogue's "lost in the finale" and Strand's
    "fallen in the finale" (the Detachment's finale units carry the tag `strand`); `record.earned` (8.3).
  - **Text ids** (`ch2/story.js` placeholders): `listening`, `TEACH2`, `REASONS2` (every disabled-button reason the
    rules return), `MILITIA2`, `EPILOGUE2`, `HOOK2`, `COMMENDATIONS2`, `patienceFalls`.
  - **campaignsim2:** the first Workshop purchase is the item (it was the turn), cores earned and the unseen tags at
    each finale are reported, and forced wins mark the admitted enemy mechanic as met (forced results carry no events).
    The P0 rows `proving` (now turn 0: casters) and `fathom` (burrs not yet seen: 7.2's New is Burrs) were fixed.
  - **Open for the lead** (12.3): the finale opens at Act III, which `rush` reaches by turn 3, and the Charter road
    reaches The Last Draw with 4-6 unseen tags (forced wins), where 6.3's teaching test allows one.
- **C2 review fixes (2026-12-25).** The engine and gameplay reviews' findings, each reproduced first and each with a
  test (`TEST_PLAN.md` "Chapter 2 C2"; numbers in `BALANCE.md` 21):
  - **A retaken system fights as its new owner's camp.** `BATTLES[X]` names its first owner's types, so a system a
    strike gave to another power (a Board-held Gall Barrow, a Lattice-held Plumb Station) fielded entries the sim
    skipped, and a `destroy` card played as a wipe. `battleOf(state, X, kind)` returns a system's own battle only while
    4.3's owner holds it (Plumb Station's only for its relief), else a plain camp; the kit, goal, set piece and loan
    all read it.
  - **A caster scripts whenever its seat cannot cast** (6.5): an Easy computer (Plumb Station's besiegers, a Scattered
    camp, a relief camp) never casts, and only Easy scripted, so Plumb Station never taught Rotted on Standard or
    Hard. Scripts start at tick 20 and try every 20 ticks. A script-held caster never walks, so in a defence it waits
    on your side of the map: 24 tiles from your start in a strike (past your towers' reach), 42 in The Last Draw (past
    the Governor, or it shoots the Governor from the first tick).
  - **Easy halves each placed Deep entry** (8.1; rounded up, targets and pinnacles whole).
  - **Enemy rosters carry research** (6.3): the faction's Deep Tier keys that improve only what the seat may field,
    within the act's tier, none on Easy (a roster replaced everything, research too).
  - **Placements:** Strand's Habitat 18 tiles from your start towards the centre with his Riflemen at its walls and
    the Skitters 5 tiles beyond (it was a depot inside your base); the Governor 26 tiles forward of your base in The
    Last Draw and 20 in front of the Guard's fortress in Storm the Crown (they stood in a corner and on the map edge),
    each first in its seat's kit so towers are placed around it (`structTile` finds bare ground; C5 moves them to the
    Sink).
  - **Seats:** names from `ch2/story.js` `SEATS2` (enemy by power, allies by kind, the militia by whose it is; the
    sim prints them) and colours by side: you blue, the broods red, the First Facet pink, the Charter Guard gold as
    enemy and as ally, other allies green then cyan. Card lines name tags and allies (`TAG_NAMES`, `allyName`).
  - **Act III waits for the end of turn 8** (12.3 #36 (b)): two Line systems once turn 8 has ended, or the end of turn
    11. The Last Draw needs Act III; no operation is offered while the Hearing is due. **12.3 #37 (a)**: the finale's
    own goal is not a leftover (`campaignsim2` reports `leftover`), and the policies fight while they wait for Act
    III. **12.3 #38**: 4.4's sentence fixed.
  - **Smaller:** one Fields chip per type; the Storm card offers the Detachment (`full` when both Compacts fight);
    the finale debrief beat `crown_hold` after The Last Draw; the Bells tip; `mapIntel` measures with card numbers only
    (`verdictOf`); `campaignsim2 --jobs` at most 2; `atTile`'s floats documented (outside the sim, integer result).
  - **Still open** (`BACKLOG.md`): the rest of #37 (charter 3 leftovers, drifter 4, rush 2); Easy's late rows; the
    played `measure` run ends in the Well after a lost Walk; Easy's Last Draw never meets its held casters; the C4 star
    map must compute `mapIntel` and `workshopRows` once per state change.

- **C3 done (2026-12-26).** Chapter 2's words and its battle shell, still invisible to players (C4 adds the chapter
  select). Files and rules:
  - **Text** (`src/campaign/ch2/story.js`, the only home of Chapter 2's player text): every `[C3]` placeholder is
    real text: the opening and act cards, the recap for a player without Chapter 1 (three panels, `RECAP_C1`), the
    canon picker (`CANON_TEXT`, `PICKER2`), the five-line recap of a recorded Chapter 1 (`recapLines`), the
    consequence lines, every report and debrief beat with its legacy variants, card and status lines, requests,
    newcomer sentences, disabled-button reasons, the Workshop's item lines, the Hearing, the decision, the three
    endings, the epilogue panels (with Old Marrow's echo for each pair of endings), the Chapter 3 hook,
    commendations, an authored briefing and debrief for every battle (a defence by its enemy faction), the line banks
    (`BANKS2`), a standard script, a radio line for each enemy mechanic, each battle's own script (`scriptFor2`) and
    the Proving's tutorial text. Hale's title follows Chapter 1's ending (`speakersFor`). A line that depends on the
    history is a variant entry `{ by, <value>: lines, extra }` read through `linesOf(entry, ctxOf2(state))`;
    `DOMAINS` lists the values each key can take, and `campaign2-story` checks that every variant has them all.
  - **Tips** (`src/campaign/ch2/tips.js`): ADVANCED 9.3's eight plus one per battle tag of 6.3 (`TIPS2`, touch words
    where they differ), on Chapter 1's tip engine (`createTips` now takes a table, an order and a `due` function;
    Chapter 1 passes none and behaves as before) with Chapter 1's general tips kept. `deepContext` reads your Deep
    units, enemy shell markers, the goal tags and the mechanics met.
  - **Director** (`src/campaign/director.js`): the kinds `met` (an enemy mechanic first met, from `eventTags`),
    `goalLeft`, `goalTime`, `tagHp` and `tagLost` (Patience), read from the sim's state, so a resumed battle sees the
    same. The director tracks the mechanics met in a Deep Tier battle and exposes them (`met`) to the tips. Chapter 1's
    scripts use none of these kinds.
  - **Battle shell** (`src/campaign/shell.js`): the active chapter's speakers, line banks and tip engine.
    `play.js`, `comms.js`, `portraits.js` and the campaign's tip setup read it; Chapter 1's shell is the default, and
    a battle whose `scenario.client.chapter` is 2 gets Chapter 2's. Four new procedural portraits (Brask's high collar
    and keystone with a gold rim and a set dark figure, Mott's spectacles and plumb bob, Burl's small tendrils and
    seed, Orune's crown of shards and facets), cached like the others.
  - **Tutorial** (`src/campaign/tutorial.js`, `src/client/tutorial-ui.js`): `createTutorial(table, { restore })`
    and `createTutorial(STEPS, TEXT)`; Kettle Yard's table (`KETTLE`: steps, text, home, nest, win and debrief steps,
    debrief, failsafes, touch micro-actions, no-nudge steps) is the default, so `createTutorial()` and
    `createTutorial({ restore })` run exactly as before. The Proving (`src/campaign/ch2/proving.js`, 7 steps on the
    `buildBattle(state, { op: 'proving' })` battle): select a Fitter, arm Brace (Q, or the card's Brace on touch),
    aim it at the Walkers as a scripted wave of four Spitters comes (on touch the two-step cast of ADVANCED 8.3:
    place the ring, tap inside it), watch the weld, finish the brood; failsafes for energy, lost Fitters and a broken
    army. The panel moves off the cast mode bar (the table's `avoid`). Until C4 launches it, `#debug`'s
    `window.__rift.proving(canon)` plays it in the real client with its briefing and `scriptFor2` radio.
  - **Teaching order** (6.4, `ch2/rules.js` `reportFor`): one new strategic idea per turn, enforced. The ideas
    (`IDEAS`) are the wheel, Workshop, requests, the Draw, the voices, the Detachment's orders, *Patience*, Recon,
    Compacts and the Hearing; each is marked `idea_<id>` when its beat or card plays, and the report returns the ideas
    it introduced. Event ideas (the first Compact offer, the Act III card, *Patience*'s beat, the Draw) take their
    turn when they happen; a fixed idea that meets one waits for the next free report. A voice's first request comes
    with that voice's card (as Mott's call does), so it is one idea. Quiet requests and the Detachment's orders wait
    for a report with no other idea (the orders never later than turn 10: `RULES.ideaBy`). Strikes are taught by the
    `ring` beat; a newcomer's extra sentences (3.3) are reminders of Chapter 1's ideas, not new ones.
  - **12.3 #37 (b) built**: the Charter road meets its threats before the finale: Shardmere's battle places two
    Carillons beside its Heliostats (Bells, `map.js` `BATTLES.shardmere`), and a hungry Thornkin strike camp
    fields Sowers from Draw 1 (Brambles in Thornkin defences: `STRIKE_CAMP.thorn.hunger1` one Sower,
    `hunger2` two Grafters and a Sower, the same cost as before). The policies' `more` lists (systems they take
    while they wait for Act III, now also on the way to a finale) add Fathom Weir and Mirror Flats for `charter`,
    Shardmere for `charter_breaking`, and the Line's other relays for `rush` and `drifter`; a policy signs a Compact
    only after taking its route's open systems of that power, and the Detachment never takes a route system. Teaching numbers (`campaignsim2 policy
    all --forced --seeds 1,2,3`, every canon; the finale's own goal not counted): **no route reaches a finale with
    more than one leftover tag** on any level. Standard: conqueror 0 (9 of 9), charter 0 (3) or 1 (6: Brambles),
    charter_breaking 0 (6) or 1 (3: Bells), drifter 0 (3) or 1 (6: Brambles), breaking 1 (Shells), measure 1
    (*Patience*), rush 1 (Shells); Easy and Hard close to it (Easy: breaking 0 in 9 of 9; Hard: charter_breaking 1 in 6 of 9, drifter 1 in 9 of 9;
    `BALANCE.md` 22; with `--forced` the three seeds repeat each canon start's run, so "6 of 9" is two of the three
    canon starts). Before C3: charter 3, drifter 4,
    rush 2, measure 1-2. The P0 card of `shardmere` is now them 4575 (was 4025) and `defend` shows New Brambles
    (`campaign2-setup`, `BALANCE.md` 22).
  - **Tests** (11.5): `campaign2-story`, `campaign2-teaching`, `tutorial-proving` (createTutorial with both tables,
    the Proving played by a bot with the mouse and with the touch cast), and new `director` cases; two e2e steps play
    the Proving's first four steps in headless Chrome by keyboard and mouse and by touch on a phone (through the
    debug hook); the existing tutorial tests and e2e steps pass unchanged.
  - **Gates** (`TEST_PLAN.md` "Chapter 2 C3"): no file under `src/sim` changed (sim version `fc5aa060c055` as at
    `a7a9347`); Classic `aimatch --hash`, the 26 Chapter 1 battles, `campaignsim odds` and the computer-only Deep
    Tier games byte-identical to `a7a9347`; the Chapter 1 golden test unchanged; `npm test` all pass; the e2e
    tutorial, campaign and cast steps pass (mouse and touch).
  - **Completeness pass (2026-12-26):** the debrief's cards and result lines got their words too (`ch2/story.js`):
    the light-or-dark card per relay (`RELAY2`, `relayCard2`: 5.2's gains, costs and each relay's own line, trust
    lines only once that voice has spoken), the Ledger card with the Survey Office order and the Survey Zero stamp
    (`LEDGER2`, 5.12), the two Compact offers (`COMPACT2`, 5.4), Patience's refit (`REFIT2`), Penn's Recon lines
    (`reconLine2`, with 2.6's jamming line), the Workshop and header words (`WORKSHOP_UI2`, `HEADER2`), the Voices row
    sheets (`VOICES2`), the Endings sheet's rows and projection (`endingsLines2`, 10.1) and a result line for every
    rules event (`resultLine2`; `campaign2-story` fails on an event kind without one). A voice whose first beat is
    displaced by another beat now shows in that report (`report.also`) instead of speaking unseen; `buildBattle`
    writes `client.ending`, so the battle shell gives Hale his title by legacy; the director saves its `met` set
    with the battle (only when not empty); Kettle Yard's failsafes read their table's words.
  - **Review fixes (2026-12-26, after the engine and gameplay reviews of `deb4f7d`):**
    - The Proving: Spitters do not blast, so the Aim step now says the cast is a drill ("Spit is not a blast") and the
      Brace step names what Brace halves (shells, pods, brambles); a test fails if the drill's enemies cannot blast
      and the text claims otherwise. The wave is four Spitters (was three), and the Welding step waits for a weld (a
      Walker's health going up) or 8 s once the wave is beaten (it used to end before any weld). Brask speaks from
      the gallery as the drill starts (the table's `opening`; step 0's `say` was never played). A saved Proving keeps
      its table id (`save().table`, Kettle Yard's save shape unchanged); a save never restores into another table, and
      `main.js` saves and ends only Kettle Yard through the tutorial paths (the Proving has no save until C4).
      `tutorial-ui.js` reads hold-to-box and the touch ✓ steps from the table (`holdBoxFrom`, `placeSteps`).
    - Text: briefings name a set piece only when its enemy seat really fields it (`cardCtx` `has_<tag>` from the
      card's `why` rows; Fathom Weir, Mirror Flats, Hushwater, Shardmere, Brine Ladder and the defences), with
      `if` conditions that may join keys with `&`. Seared and drain lines speak to a Forge commander (the tone goes
      through armour and stops *Patience*'s mending; kite the Rootmaw). No compass directions in radio lines. The
      `goalLeft n: 0` lines (spoken as the battle ended) moved into the debriefs. Burl's Walk line names the Walk's
      ally seat (`brood`), and *Patience*'s "below half" line waits for half the hull she started with. The tips name
      their subject (Jackrig, *Patience*, Gloriole); turn numbers come from the rules (`reasonLine2`); Mott's thirty-one
      years, "Swear to the Charter" and one Proving debrief everywhere. Brask's keystone glyph is an arch with its
      keystone, Burl's seed a sprouting seed.
    - `met` and the marker tip count only what the commander could see (`director.js` `perceived`, `deepContext`'s
      vision); the battle shell goes back to Chapter 1's when a battle ends.
    - **The client bundle carries Chapter 2's modules** (the battle shell's `ch2/story.js` and `ch2/tips.js`, and the
      `#debug` hook's `ch2/setup.js`, `legacy.js`, `proving.js`): +91 KB minified, +32 KB gzip. Accepted: C4 needs
      every one of them in the bundle to show the chapter select, and the text is public already (the GPL source
      tarball and the repository). Lazy-loading Chapter 2 is a BACKLOG item.
    - Checked after the fixes: `npm test` 1,094 of 1,094, the full e2e (78 steps), `tools/check.sh` green; Easy vs
      Hard, Classic Hard, the 26 Chapter 1 battles and `campaignsim odds` byte-identical to `a7a9347` (no file under
      `src/sim` changed); the teaching numbers unchanged (`TEST_PLAN.md` "Chapter 2 C3", review fixes).
  - **Left for C4** (`BACKLOG.md`): Chapter 2's screens (recap, picker, Hearing card, Workshop and Endings sheets,
    the debrief's cards) show this text; launching a Chapter 2 battle must add the briefing from `briefingFor2`,
    `scriptFor2`'s entries and a TutorialUI with `table: PROVING` (as the debug hook does), the Proving's own save and
    end path (its save already names its table), and pass `seen: ui.story.met` to `resultOf`.
- **C4 done (2026-12-26).** Chapter 2's client, behind the release switch (the lead's decision: Chapter 2 ships whole
  after C7). Built:
  - **Release switch:** `src/client/release.js` `CHAPTER2_OPEN = false`. Until it is true the Campaign screen's
    Chapter 2 card says "Coming soon" (a tap explains it; nothing loads) and Continue never picks Chapter 2.
    `#debug&ch2` in the URL, or `window.__rift.chapter2()` under `#debug`, opens it on that page.
  - **Lazy chunk** (the lead's decision): esbuild `splitting`; `main.js` imports `campaign2.js` with `import()` on
    the first tap of the Chapter 2 card (or a Continue that picks it). The chunk holds `campaign2.js`,
    `campaign2-flow.js`, `starmap2.js`, `campaign2-css.js` and all of `src/campaign/ch2/` except `strings.js` (the
    chapter card's and the Chapter 2 menu's load words, plain strings, so the main bundle carries no Chapter 2 story).
    `src/campaign/shell.js` no longer imports `ch2/`; `ch2/shell.js` registers Chapter 2's battle shell when the
    chunk loads, and `shellOf({ chapter: 2 })` throws before. Sizes (minified, gzip): `app.js` 44.5 KB plus the
    shared chunk 282.7 KB = 327 KB for a Chapter 1 or skirmish player (one bundle of 356 KB at `67dec15`), and
    the Chapter 2 chunk 79.9 KB on demand. Chunk names carry their content hash (`public/chunks/`, git-ignored,
    emptied by each build); the GPL tarball already ships all of `src`. A page left open across a deploy that then
    opens Chapter 2 asks for a chunk the new release no longer has: the card says it could not be loaded, and a
    reload fixes it.
  - **Chapter select** (3.1): two cards on the Campaign screen. Chapter 1's card is the menu under it, so Chapter 1
    takes no extra tap and its buttons, saves and e2e steps are unchanged; Chapter 2's card shows its progress from
    the raw save (`store.js` `peekCampaign`, no chunk needed) or "Finish Chapter 1 to carry your choices".
    **Continue** (`continueChapter`) picks `profile.lastChapter` when it has a save and is open, else the other
    chapter, with that chapter's battle key; the home button's line follows it.
  - **Chapter 2 menu:** Continue, Begin (or Start again), Difficulty between battles, Reset Chapter 2 (Chapter 1 is
    never touched), and the drill prompt ("New to Rift? Play the Kettle Yard drill first", while
    `profile.tutorialDone` is false; the drill is Chapter 1's tutorial and ends at home).
  - **Recap and picker** (3.1, 3.2): with a Chapter 1 record, its five lines, its consequence line, "Continue the
    story" (seed `chapterSeed(c1.seed)`) and "Start from a different history"; without, the three recap panels and
    the canon picker (each history with its line and consequence line, The Watch "Suggested"), and "Choose every
    detail" (each knob a row; a value that would make an impossible history is greyed, struck through, with its
    reason under the row). Then the difficulty, preselected from the history.
  - **The wheel** (`starmap2.js`, 10.1, 10.2): `wheelLayout` places the 16 systems from their map coordinates in a
    square, short labels whenever the wheel is under 560 px (phones, the iPad's portrait column, a phone on its
    side), each label below, above or beside its disc (outer-ring labels toward the Crown on a phone) inside the
    canvas and clear of every disc and label. Layers: region tints and the ghosted Cinder Reach (cached backdrop),
    lanes (yours bright), root lanes only after the Root Compact, the Sounding Line ring with lit, dark and untaken
    lamps and R1-R5 badges, the Crown's glow (a ring per Draw level), strike arrows with "S2", threat marks,
    *Patience* (amber in dock) and the Detachment, request pins and the Recon eye; a 30 fps frame blits backdrop and
    layer and draws only the selection pulse, the lamp flicker after a Draw level and the enemy-phase highlight
    (6.4 ms a frame, layer 1.3 ms, `npm run shots starmap2`). Header chips Turn · Favour (road badge after the
    Hearing) · Cores · Reserves · Draw, icons with numbers on a phone (one row at 360 px; the Draw chip opens the
    Endings, so the header's Endings button goes once it shows). The Voices row: Brask, Burl, Orune with their
    stance ring and trust pips once spoken; a tap opens the voice's sheet (stance, trust, request, what a Compact
    costs or why it cannot be signed, Brask's Hearing preview from Act II with the three buttons and their lines).
    Sheets: the target card (10.2's four rows in order; a blocked toggle says why), a system card (owner, intel,
    lamp, site, Fly Recon or why not, Post a Reserve, Dark a lit relay, Fortify), Orders (every free action with a
    one-line effect and its choices, a blocked row says why, requests with their voice and deadline), the Workshop
    (10.4: top line, one card per item with Helps, a tap opens Gives and Teaches and Buy, the confirm repeats the
    effect, bought items fold into Done, six rows before it scrolls), Endings (a row per ending and the projection),
    Stand by. Mouse, keyboard (arrows step to the neighbour in that direction, Enter briefs, Esc closes) and touch;
    a phone on its side stacks the chips, Voices and footer in a left column so the wheel has the full height.
  - **Cards and flow** (`campaign2.js`, `campaign2-flow.js`): the opening card, the Proving (`runTable` with the
    PROVING table, its own save in `rift.campaign2.battle.v1` with `kind: 'proving'`, resumed on Continue, never
    over Kettle Yard's; its end runs `finishProving` and shows the Proving's beat), the report's act cards and the
    Compact offers once per turn (`ctl.acts`), the choices before the map or the enemy phase in the debrief's order
    (light or dark with gains and costs, the Ledger, the refit, the Hearing), the briefing with the kicker, goal,
    New line with its tip, and Fields only when not flown; the battle (objective line = the goal; the launch beat on
    the radio; Chapter 2's tips; `resultOf(..., { seen: ui.story.met })`, so *Patience*'s tagged hp and the mechanics
    met reach the rules), Withdraw and Save and exit through the pause menu (`main.js` asks the controller in
    charge), the debrief with Chapter 2's speakers and its act-card pages, the decision with each closed ending's
    need, the epilogue panels, the record and medal, and the Chapter 3 hook. Hale shows his full title on every
    Chapter 2 screen (`screenSpeakers2`; `lineHTML`, `renderBriefing` and `renderDebrief` take a speakers table).
  - **In battle:** the HUD goal line and bar under the objective ("Targets left: 1 of 2", "Hold for 9:40", the
    guard), flashed into a phone's lane when a target or guard falls; the info card of a goal entity says "Protect
    this" (review fix; was "Your guard") or "Target" (theirs or ours); a roster-locked slot shows the lock and names the unit ("Jackrig: not
    available in this battle"); target units on the minimap at their last-seen position, dimmed (only positions the
    side saw, never tracked through the fog).
  - **Backlog items:** the star map's views (`mapIntel`, `legalOps`, `workshopRows`, the cards) are made once per
    state object (`createViews2`; tested with counting functions), never per frame, hover or sheet; the met-tracker
    counts only events in vision (C3).
  - **Vertical slice gate** (Act I by touch at 360 x 740 in headless Chrome, the review run of `TEST_PLAN.md`
    "Chapter 2 C4"; battles started and looked at, their results forced, since a full RTS battle cannot be driven by
    a script; battle difficulty is campaignsim2's): new campaign (recap, The Watch, Standard), the Proving, then
    Plumb Station (turn 1, relief), Cullet Pit (turn 2) and Gall Barrow (turn 3), Act II on turn 4. Findings as a
    first-time player:
    - *Clarity.* The wheel reads at 360 px: owners by colour, the line by its lamps and numbers, marks under the
      battles. The light-or-dark card states gains and costs in two colours and highlights neither. The Proving's
      panel and the briefing's New line plus tip explain each new thing once. **Must-fix, fixed:** (1) a relief card
      showed the raw id "siege" in its sub line (now "Siege camp"); (2) the battle's objective repeated the whole
      briefing list (goal, New line, tip, Fields), too long for a phone's lane (now the goal alone; the tips teach the
      rest); (3) Orders on the report did not let the map brief a battle until the map was reopened (the map now
      redraws in phase `orders`); (4) the Workshop sheet's rows overlapped when a Helps line wrapped; (5) the header
      wrapped to two rows at 360 px (pips hidden on phones, one row of icons); (6) labels could run under the docked
      card on a phone on its side.
    - *Pacing.* Act I is the Proving and three battles in three turns, each with one new thing (Brace, Rotsap,
      Destroy the targets, Breakers), but the strategic layer stacks up after the first battle: the Ledger choice,
      Strand's Detachment, then after Gall Barrow the Act II card, the first light-or-dark card and *Patience* on
      turn 4. **Should-fix (C7's tuning, not changed here):** spread the Ledger later or the Detachment's
      introduction, so turns 1-4 each bring one idea a player must act on.
    - *Difficulty.* All three Act I cards read Favourable on Standard with the Watch start (Gall Barrow 1500 vs 1450
      cut off); campaignsim2's Act I rows win as recorded in `BALANCE.md` 21-22. Nothing reads as a wall; the first
      Hard or Desperate card a player sees is in Act II. No change.
  - Checked: `npm test` (`TEST_PLAN.md` "Chapter 2 C4"), the e2e steps of 11.5 through the debug switch plus the
    existing campaign, tutorial and Proving steps, `tools/check.sh`; no file under `src/sim` or
    `src/client/session.js` changed (sim version `fc5aa060c055`), so Classic, the 26 Chapter 1 battles and
    `campaignsim odds` are byte-identical to `67dec15`; the Chapter 1 golden test unchanged; `npm run shots starmap`
    13.0 ms a frame and chart layer 1.7 ms against 12.6 and 1.7 at `67dec15` (runs there ranged 9.1-15.2: noise).
  - **Left** (`BACKLOG.md`): the Detachment's token and requests stay as C2 built them (C6 is their UI pass); the
    overview rows on a wide screen have no site icon yet (C5's art); the enemy phase has no burst effects per step
    (Chapter 1's `drawEffects`), only the highlight ring.
  - **Completeness pass (2026-12-26):**
    - *Fixed:* a strike's "S2" label was placed with the canvas width as its box width, so it landed far from its
      arrow (on a phone on its side, over the Landing's label); relay lamps could sit under a label (labels now
      avoid the lamps, `lampBox`); *Patience* and the Detachment were drawn over the Landing's label (`tokenBox`
      puts each beside its disc where no label, disc or lamp is); the map hint and the enemy-phase caption said
      "Tap" to mouse players too.
    - *Built:* the enemy phase replays on the wheel step by step, as Chapter 1's (`displayState2`): each step shows
      the map before it, then its change (a fallen system turns from yours to theirs, a held one loses its Garrison,
      the Crown's glow gains its ring), and next turn's announced strike stays hidden until the phase has played.
    - *Guarded:* `test/client-split.test.js` walks `main.js`'s static imports and fails on any Chapter 2 module but
      `ch2/strings.js`, and asserts the release switch closed; `starmap2` +2 (lamps, tokens and the S label at every
      size; the replay); three e2e steps: the wheel by keyboard and mouse on a desktop (click, arrows, Enter briefs,
      Esc, the Endings from the Draw chip, Stand by and the replayed enemy phase, a click skips it), the wheel and its
      sheets by touch at 844 x 390, 1180 x 820, 820 x 1180 and 360 x 740 (systems 44 px apart, labels inside, every
      control 44 px tall, inside the screen, none overlapping), and the Proving's Save and exit then Continue
      (its own key, `kind: 'proving'`, Kettle Yard's key untouched, resumed paused).
    - *Gates run* (the C4 build had argued them by construction): on an export of `67dec15` and on the final tree,
      compared with `cmp`: Classic `aimatch --hash` Normal 161 lines and Hard 161 (six 2-player maps x seeds 1-4),
      Easy vs Hard 106, the 26 Chapter 1 battles (`camp.mjs`), `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2`:
      **all identical**; sim version `fc5aa060c055`. `npm run shots starmap starmap2`: 10.6 and 2.8 ms a frame
      (chart layers 1.2 and 0.6 ms), within the noise of the runs above.
  - **Review fixes (2026-12-26; engine review 3 should-fix, play review 2 must-fix and 10 should-fix):**
    - *The enemy phase says what each strike did* (must-fix): a beaten strike read "A strike from Chalk Sound hits
      Plumb Station" after the player won its defence. One caption per outcome now (`MAP_UI2.strikeSteps`: beaten,
      held with the Garrison left, fallen, lost in battle, called off), and the skipped announcement says "No strike
      next turn".
    - *Goal marks on the battlefield* (must-fix): the tips and radio say "marked", but only the ~100 px minimap
      showed it. `render.js` `drawGoalMarks` draws the minimap's shapes (a ring with ticks for a target, a diamond
      for a guard) as a cached badge (`goalart.js`) above each goal entity, over the fog and above its health bar;
      a structure also where it is not seen (it never moves, and the briefing names it), a target unit only while
      seen (the minimap keeps its last-seen spot).
    - *The Proving's drill restart after leaving* (engine): `TutorialUI` keeps its 2.6 s restart timer and
      `destroy()` clears it; `runProving` ignores an end from a Proving that is no longer the one running; `quitGame`
      drops the stale save handle. Kettle Yard had the same race.
    - *An unreadable Chapter 2 save took Continue over for good* (engine): Continue that picks Chapter 2 and finds
      its own load rejecting the save sets `lastChapter` back to 1 and resumes Chapter 1 with a toast (or opens the
      Chapter 2 menu when there is no Chapter 1 campaign); `Campaign2.open()` does the same with no usable save.
    - *Research locked by the roster* now shows the lock glyph and names the research ("Long Barrels: not available
      in this battle"), as the build and train slots do (engine).
    - *Strike arrows under labels:* labels are placed per strike shown (`wheelLayout`'s `strikes`; the shaft and
      the S box are obstacles, with four corner spots after the sides); the starmap2 test checks every possible
      strike at every size (5 of 50 at the 322 px card-docked wheel cannot clear First Light's corner; 0 elsewhere).
    - *Patience and the Detachment named:* each token gets a name tag where there is room ("Patience · 75 %",
      "Strand"; "75 %" on a small wheel), a tap on a token opens its system's card, and the card lists them
      ("Patience is moored here: hull 75 %", in dock with turns left, "Strand's Detachment is here" or resting).
    - *The Detachment waits for its introduction:* its token and Join toggle show only once its report beat played
      (`column`, `strand_found`, or from turn 7). Display only: the rules, setups and campaignsim2 are unchanged.
    - *Words:* The Well with a restored relay gives one capped line ("starts 4 pips up, the most a history can
      give"); pips, proof and The Beacon explained on the picker; the Endings row reads "not sworn to the Board ✓;
      then win Storm the Crown"; the projection lists with commas; the info card says "Protect this: if it falls,
      the battle is lost." (never "guard", the Patrol order's word); the HUD names a single guard ("Keep your Command
      Yard standing"); the defence briefing's goal states the win ("Destroy every enemy structure, and keep your
      Command Yard standing."); the Coming soon toast "Chapter 2 is still being made. It will arrive complete in a
      later update."; "Their field units: unknown (fly Recon to see them)."; Easy's help line in plain words.
    - *Phone screens:* a header chip's note opens over the map where it wraps, starting with the chip's name
      ("FAVOUR 2"), a tap or 6 s closes it; on a phone held upright the wheel slides up above the bottom sheet so the
      selected system stays in view (`sheetShift`, back down when it closes); the picker's Suggested badge has a
      solid light background; the chapter cards are compact on a short screen (max-height 500 px).
    - *Notes taken:* a generation counter keeps one star-map animation loop; `build.mjs` adds a `modulepreload`
      link for the shared chunk to `index.html` (one round trip less on a phone's first visit); the load-failed toast
      says to reload the page. Left as notes (`BACKLOG.md`): the enemy-phase replay of a clamped held strike and of
      supply cuts is approximate (display only); "buy it in the Workshop" on a roster lock; "Favourable · You 1200 ·
      Them 2300" without a Why list; the Workshop's Helps line rarely tells items apart; empty bands on wide screens.
    - Checked: `npm test` 1121 of 1121; the full e2e and `tools/check.sh` (numbers in `ADVANCED.md`'s progress);
      no file under `src/sim`, `src/client/session.js`, `src/campaign/rules.js` or `map.js` changed, and Easy vs Hard
      `aimatch --hash` (106 lines), the 26 Chapter 1 battles and `campaignsim odds` are byte-identical to `67dec15`;
      `npm run shots starmap starmap2` 13.8 and 6.7 ms a frame under today's load (the engine reviewer measured 13.4
      and 5.6 at `765ede0` on the same machine).

- **C5 done (2026-12-26).** The finale's map and the battle maps' starts:
  - **`crown`, The Blind Crown** (`src/sim/maps.js`, theme `crown`): 128x128, four corner starts, mirrored and
    rotated (`sym: 4`) so every start is the same; the Sink's plaza in the middle (radius 18.5, the 4x4 Governor at the
    centre) inside a ring of black rock with one gate on each axis, between each pair of neighbouring starts; a basalt
    spire on each main's diagonal, two edge bases per main, small lava pools. It passes every `maps.test` fairness and
    reachability check plus its own shape test. **Campaign-only** (decided here, as 4.3 names it only for the Crown):
    `campaign: true` keeps it out of `MAP_IDS` and `MAP_INFO`, so no menu lists it and `rooms.js` refuses it;
    `CAMPAIGN_MAP_IDS` and `mapInfo(id)` serve the campaign. The sim version changed (`9e4bee86aeb5`); every recorded
    Classic, Chapter 1 and computer-only Deep Tier hash is unchanged (`BALANCE.md` 24).
  - **Art:** basalt ground with gold-rimmed ledges and violet flux seams (`terrain.js`, materials cached per theme
    name), a slow heat shimmer on its lava (`terrain-anim.js`); the Governor reviewed against it: it gained violet
    sight-glasses at its trunk ends so it reads on the dark plaza. `npm run shots` scenes `crown`, `crown-far`,
    `crown-live` and `governor@crown` (0.6-1.2 ms a frame). The four portraits already existed from C3.
  - **Battles:** `STANDIN_MAPS` is gone; both finales fight on `crown` (Shardmere keeps Four Winds, so no map is used
    twice). Both Governors stand on the Sink (`sinkStruct`), as the C2 note asked. The Last Draw's script-held casters
    wait 17 tiles from the Sink on their own seat's side (met on every level now) and its enemy seats' first attack
    waits for 9:00 (on `crown` they reached the Sink 2:40 sooner and won every Standard game). In Storm the Crown the
    Guard's towers ring the Sink and its gates (`sinkRing`) and its standing units hold there (`sinkGarrison`, tag
    `sink`); placement only, every card number unchanged. Storm is now won on every level by the stand-in: a C7 row
    (`BACKLOG.md`).
  - **Start tables** for the 8-start maps (`MAP_STARTS`, `startTable`): you at 0, the enemy opposite, the second
    enemy beside it, the first ally your pair or the start nearest you by ground (floes, wardstone).
  - **Site icons** in the wide-screen operations list (C4 BACKLOG): one small cached drawing per site (`SITE_ICON2`,
    `portraits.js` `SITE_DRAWINGS`).
- **C6 done (2026-12-26).** Strand's Detachment and the requests, per 5.8 and 5.9:
  - **Rules** (`rules.js`): the token stands at `detachment.at` (Quillfen from the Beacon's win); one order a turn:
    from its arrival *March* to a supplied system of yours within 2 lanes through your supply (`detachReach`) or
    *Rest* there or where it stands (no Join this turn; a rest next to Brine Ladder answers Hale's quiet word); from
    turn 7 *Take* or *Raid* a weak enemy system in reach (as before; a Take moves it in, then it rests). A won battle it joined moves it there; in the enemy phase a token on a lost or cut-off system falls back
    to your nearest held system (`detachFallBack`, the `detachBack` step). Held strikes carry the garrison before the
    hit (`before`) so the replay is exact.
  - **UI** (`campaign2-flow.js`, `starmap2.js`): the Orders sheet's Detachment row says where it stands and whether it
    rests; opened, its orders are grouped Take, Raid, March, Rest, each with its printed result (lanes, the battles
    it could join from there, the band of a Take or Raid). A system's card offers the same orders. Requests are cards
    (who asks, what, until when, reward, penalty) with Go to, on the report and in Orders. The target card has a Why?
    list (your kit by modifier, each ally under it, every enemy seat beside it). Mouse, keyboard and touch; at 360 px
    every control is 44 px and inside the screen (`TOUCH.md`).
  - **C4 notes:** fixed the enemy-phase replay of held strikes and cuts, "(buy it in the Workshop)" on a roster lock,
    the Why list and the Helps line (largest change first, two battles at most). Left in `BACKLOG.md` with reasons:
    empty bands on wide screens (a layout pass for C8) and 5 of 50 strike crossings at the 322 px docked wheel.
  - **Checked** (`BALANCE.md` 24, `TEST_PLAN.md`): `npm test` 1,138 of 1,138; the full e2e 90 of 90 (two new C6 steps:
    touch at 360 x 740 and mouse at 1400 x 850); `tools/check.sh` green; `campaignsim2` scenarioSkipped 0 and every
    policy finishes, played and forced. Review: `crown` looked at in the gallery at normal and far zoom (plaza, ring,
    gates and starts read at both), the Detachment flow played by touch at 360 px through the e2e step's screenshots.
    Not done: per-step burst effects in the enemy phase (the highlight ring only; `BACKLOG.md`).
  - **Completeness pass (2026-12-26):** checked item by item against this section, 5.8, 5.9 and the C5/C6 brief.
    *Fixed:* 5.8's "Hard or Desperate targets are disabled, with the reason shown" (they were hidden; now a disabled
    Raid button with "Hard: too strong for it (Take needs Favourable, Raid Even).", on the Orders sheet and the
    system's card); the Detachment row says when Take and Raid open ("on turn 7", or "next turn" while the teaching
    order holds them, `flags.detachWait`; the view computed it but nothing showed it); a won **defence** the
    Detachment joined now leaves it there like any won battle it joined (5.8); the Join toggle's "far" reason says
    what to do ("march the Detachment next to it first"). *Tests:* `campaign2-flow` +1 (every policy x canon: the
    token always stands at a system you hold in supply, rests at most a turn, moves on most routes, at most two
    requests open), `campaign2-rules` (the defence join), `starmap2` +1 (disabled targets, the "open" line); the 360 px
    e2e step checks every disabled order carries its reason. `campaignsim2 policy` played and forced re-run: identical
    to `BALANCE.md` 24. `npm test` 1,140 of 1,140, the full e2e 90 of 90, `tools/check.sh` green; every recorded
    Classic, Chapter 1, `campaignsim odds` and computer-only Deep Tier hash re-run on the final tree: identical to
    `391c14c` (`TEST_PLAN.md`).
  - **Review fixes (2026-12-26),** after an engine and a play review:
    - *Rules:* the Detachment cannot Take or Raid a system an open request asks you to fight for (`REQUEST_FIGHT`:
      a Take of Spindlewood during the Hungry Walk cost Burl's trust twice and left the request pointing at nothing);
      Take and Raid reach only systems next to its system or to a system it can march to (a Take moved it 4 lanes in
      one order, a March 2); Join needs a free allied start (`joinBlocked` 'full' for every battle, not only Storm:
      The Last Draw offered a Join that never fought), so `legalOps`, the card toggle and the march's "can join" agree.
      The Take/Raid rest is unchanged (no Join that turn nor the next); its text now says so.
    - *UI and text:* a Take prints its trust cost; a request's system is a disabled Take saying who asked; Rest lists
      "Rest here" plus the quiet word's rest only (13-15 buttons at 360 px before); "Take and Raid open soon." while the
      teaching order waits; the Hard/Desperate reason in plain words; group headings name the band; the Why? totals
      round to 50 like the verdict; cards say "1 tower." and "Strike camp".
    - *Finales:* both start with the Sink's walled plaza explored (`client.reveal`, display only; the Governor sees 8
      tiles, so ring, gates and pools were never shown to the player). Shots: `crown-live` plays a 14:00 hold (it ended
      at 0:01), new `crown-fog` and `crown-fog-far` from your seat. The Governor's sight-glasses are larger.
    - *Tooling:* `aimatch --map crown --tech deep` no longer crashes in its tier-3 table; `rooms.test` sends `crown`
      to create, map change and restore.
    - *Left* (`BACKLOG.md`): the finales' tuning (Storm too easy, The Last Draw's 9:00 first attack on every level,
      Easy's short pressure) for C7; the pools' violet read as Lumen glass (art, C8); the Storm garrison's do-nothing
      hold command (harmless by construction); a card with a host and Join both on still launches when the host took
      the last start; How to play for C8.
    - *Checked:* `npm test` 1,143 of 1,143; e2e the full run 90 of 90 steps passed (12 min; the 88 older steps unchanged); `tools/check.sh` green (rift 1,143; the other suites 34, 34, 176 and 3); `campaignsim2 battles` identical,
      every policy finishes played and forced (`BALANCE.md` 24); every recorded hash identical to `391c14c`.
- **C7 built (2026-12-26): the tuning** (`BALANCE.md` 25, recorded in 8.4). Deep Tier numbers stayed frozen; no file
  under `src/sim/` or `session.js` changed (sim version `9e4bee86aeb5`), so every Classic hash, the 26 Chapter 1
  battles and `campaignsim odds` are as at `b241b49`.
  - *Tools* (`scripts/campaignsim2.mjs`): `odds` (the 19 P0 rows plus 26 variants, each level with its stand-in:
    `STAND_OF`, casual on Easy and Standard, full on Hard; 6 seeds, 10 with a pinnacle; default, patient and siege
    profiles), a game cache keyed by the kit hash (`--cache`), `--emit` (override entries), `--doc` (`LEVEL_DOC2`),
    `tune` (bisection on one `TUNE2` lever: bank, first, first2, cut, `ai.<key>`), `fit` (the strength refit with
    roster terms and the enemy's research, coordinate descent over `FIT_TERMS`).
  - *Numbers* (`ch2/map.js`): Standard's own difficulty row and Hard's `hardFrom: 2` (Elite and Apex seats play the
    Hard computer; Hard had fielded the Normal computer everywhere but Amberdeep and the Crown); `TUNE2` per battle
    and level (bank, cut, first, the Last Draw's per-power first attacks and mining cap, Storm's Sink garrison);
    `STRENGTH` and `THREAT` refitted (`enemyRes` 50); five measured overrides (`ch2/overrides.js`). The Last Draw's
    first attacks are per level now (Easy 7:00 / 9:00, Standard 6:00 / 10:00, Hard 3:00 / 7:00, brood / Facet);
    Storm the Crown is no longer won on every level: a larger garrison held at the Sink (`TUNE2.storm.units`, on the
    card) answers the first push, without sim code.
  - *Results:* marks within one band 133 of 135 (99 %; formula 128, 95 %); 8.2's targets Easy 27 of 28, Standard 19
    of 28, Hard 21 of 28; the casual stand-in wins both Easy finales 10 of 10; every policy finishes played and
    forced on every level.
  - *Act I pacing* (vertical-slice should-fix): Strand's column report from turn 5 and never in place of a voice's
    first words; the Detachment exists for the player only from that report (`detachKnown`, turn 7 at the latest), so
    turns 1-7 bring one idea each (2.6, 6.4; `campaign2-teaching` 7 of 7).
  - *Host and Join:* a called host that takes the last allied start clears Join (`settleToggles`, used by the card
    and the policies) and `checkOp` refuses the pair (5.8).
  - *Left* (`BACKLOG.md`): the Hungry Walk's stand-in cannot defend an ally's hub (its rows stay on the formula);
    Chalk Sound at support 1 and Gall Barrow at support 1 do not move with bank or cut on Standard; The Last Draw is
    a cliff (all games won or all lost) on every level; the doors barely move Storm (its garrison decides it); the
    first Workshop purchase is still Jackrigs in 6 of 7 policies.
  - **Completeness pass (2026-12-26):** checked item by item against the C7 brief, 8.1-8.4, 6.4 and the C7 items of
    `BACKLOG.md`. *Verified:* the recorded table is today's (the cache serves all 135 rows with no new game and
    reproduces `LEVEL_DOC2`), and a fresh replay of 12 rows without the cache gives the same numbers to the decimal;
    every recorded hash re-run against an export of `b241b49` (Classic Normal 161 lines, Hard 161, Easy vs Hard 106,
    8-seat 4, the 26 Chapter 1 battles, `campaignsim odds` 8, Deep Tier Normal 161 and Hard 161): all byte-identical.
    *Added:* 8.3 item 8's smoke subset (`campaignsim2 smoke`, `SMOKE2`; in `ADVANCED.md` 11.2's gate list and
    `TEST_PLAN.md`), with a test. *Tuned* (`BALANCE.md` 25 pass 5, 330 games): First Light on Easy `cut` 60 (with
    *Patience* 2.4 to 4.8), Charter Slips on Standard bank 30 (2.4 to 3.6), Mirror Flats on Hard bank 50 (1.8 to 2.4):
    Easy 28 of 28, Standard 20 of 28, Hard 22 of 28, marks 133 of 135. *Tried and dropped:* a per-door garrison at
    Storm (held units take the Guard's supply, so a door short made Storm easier), lower banks for Hushwater and
    Amberdeep on Standard (no easier, or a jump past the ceiling), and the Hungry Walk with fewer Breakers and
    script-given stand-in orders (still lost: the computer calls its army home). *Left, with reasons* (`BACKLOG.md`):
    the Hungry Walk's stand-in, The Last Draw's cliff, Storm's doors, Chalk Sound and Gall Barrow at support 1 on
    Standard, and the first Workshop purchase (on turn 2 Jackrigs is the only item the Workshop shows, by 6.4's teaching
    order, so every policy that buys on turn 2 buys it: 8.2's "none above half" cannot hold while the teaching order
    stands; measure it from the first turn with a choice, or accept it).
  - **Review fixes (2026-12-26;** `BALANCE.md` 26, 8.4 re-recorded**).** Two reviews (engine, play). *Fixed:* The Last
    Draw's computers on Easy and Hard stalled their opening (`maxWorkers` 8; every enemy seat now at 10 or more,
    tested, and `tune` searches it from 10); a commander who gives no orders won both finales on Easy and several
    battles on Standard (allies now support, they do not carry: `ALLIES[k].tune`, `TUNE2[key][level].ally`; the new
    `odds --passive` gate, asserted per row); measured overrides flipped when *Patience* or a Reserve was toggled (now a
    delta on a key without the card's toggles, so the wheel and the card agree, tested); the Hungry Walk's "Even" was
    unproven (a squad of yours now starts at the brood, on the card and in the briefing: Standard 6.0 of 6, Hard 3.0);
    both finales now move by door on Standard and Hard (`TUNE2[key][level].s`: The Last Draw's first attacks, Storm's
    Guard bank); the first attack is an always line on survive, guard, defence and walk cards; defences never weaker
    on a higher level (one cut, tested); Easy's cut 40 with Easy's own target rows (Mirror Flats and the late battles
    without *Patience*); a fought Easy battle marks its admitted enemy mechanic as seen, so played Easy routes reach a
    finale with at most one unseen threat (was three); the odds cache checks the sim and stand-in version;
    `LEVEL_DOC2` pins each row's kit hash and passive wins; `TUNE2`'s shape is tested; `policy --doc` no longer
    crashes; the enemy roster's research has its own Why? row; the card header names every enemy seat; the phone
    header's road chip no longer repeats; the goal line keeps the guard's name after it falls; Mirror Flats' briefing
    no longer counts Carillons; the host toggle warns when it takes the last allied start. *Results:* marks within one
    band 135 of 135, the same band 108 (80 %), finales 24 of 24 in the same band; 8.2's targets Easy 33 of 33, Standard
    24 of 28, Hard 28 of 28; every policy finishes played and forced on every level. *Left* (`BACKLOG.md`): Standard's
    four misses (no bank or cut moves them), charter_breaking ends at the Well on Standard and Hard (proof 4's gate),
    two Easy battles a passive commander can win (the Hungry Walk, Brine Ladder with the Detachment), Easy's Last Draw
    9 of 10 (8.2 now says so).
- **C8 built (2026-12-26): polish, docs and the release.** Chapter 2 is open to every player: `release.js`
  `CHAPTER2_OPEN` is true and the Chapter 2 card on the Campaign screen opens it (no "Coming soon"; the chunk still
  loads only when the card is pressed, `client-split.test.js` asserts both). No file under `src/sim/` or `session.js`
  and nothing in `data.js` changed (sim version `9e4bee86aeb5`); every Classic hash, the 26 Chapter 1 battles,
  `campaignsim odds` and the Chapter 1 golden test are byte-identical to `5d7cb09`. The lead's twelve decisions:
  - *Workshop promise* (12.3 #40): measured from the first turn with two or more items shown; the policies buy with a
    Helps-reading buyer; 23 / 22 / 9 / 9 of 63 forced runs (armor, weapons, crane, none); tested in `campaign2-flow`.
  - *The Charter road's Breaking* (12.3 #39): proof 4 on Easy, 3 on Standard and Hard (`RULES.breaking.charter`,
    `breakingNeed`, read by the Hearing card, the Endings sheet and `endings()`); `charter_breaking` reaches the
    Breaking played on every level (Easy 15, Standard 17, Hard 15 turns) and forced (9 of 9 on each). `campaign2-reach`
    and `campaign2-teaching` needed no change and stay green.
  - *Hard's length* (12.3 #42) and *Easy's passive wins* (#43): accepted; 8.2 rewritten.
  - *Standard's misses* (12.3 #44, `BALANCE.md` 27): Chalk Sound at one relay moved to 3.0 of 6 with the computer's
    production share (`TUNE2.chalk.standard.s[1].ai.prodUp` 31, marks by an override); Gall Barrow at one relay,
    Hushwater and Amberdeep with *Patience* stay recorded. Standard 25 of 28.
  - *Patience* (12.3 #41): her card states the measured loss chance ("risk medium, lost 6 in 10"; `PATIENCE_LOSS`,
    `campaignsim2 patience`); the level follows the number.
  - *Art* (12.3 #45): `crown`'s four plaza pools are green flux (the `crown` theme in `terrain.js`, client only), the
    Governor's sight-glasses match; each enemy-phase step draws a small burst on the wheel (`drawBurst`: a streak from
    the striking system, then a ring in the step's colour; plain strokes, no gradients or filters). `npm run shots`:
    crown 0.56 to 0.62 ms a frame, crown-far 1.21 to 1.09, governor@crown 0.63 to 0.58.
  - *Layout* (12.3 #45): the desktop side sheet grows with the screen (`clamp(360px, 25vw, 520px)`: 480 px at 1920);
    an upright tablet (`sm-tall`) puts the sheet under a full-width wheel (40 % of the height; on the iPad 1024x1366 the
    wheel went from 664 to 1024 px wide), lists flow in columns and a target card in two (`c2wide`); the choice cards
    (light or dark, the Hearing, the Compacts) set their choices side by side from 1000 x 560 px. Phones and the laptop
    keep their layout. Screenshots before and after at 1920x1080, 1366x768, 1024x1366, 1366x1024, 390x844 and 844x390.
  - *How to play*: a "Chapter 2: The Deep Draw" section and Chapter 2's levels in "Campaign difficulty".
  - *Docs*: `CAMPAIGN2.md` (new: for players, code, saves and the switch, tuning, gates), the README's Chapter 2
    section, `CLAUDE.md`, `DESIGN.md` 5.1a, `TEST_PLAN.md`, `BACKLOG.md` ("Chapter 2 after C8"), `BALANCE.md` 27,
    `ADVANCED.md` 11.
  - *e2e* (`scripts/e2e.mjs`): the chapter select step now checks the open card with no debug switch and the lazy
    load; four new touch steps play Chapter 2 from the home screen card at 390x844, 844x390 and 1024x1366 (a fresh
    start with the recap and the picker) and 1366x1024 (a Chapter 1 record: the one-page recap and Continue the
    story): the Proving skipped, the wheel, a card, a battle played a few seconds, Withdraw back to the wheel, and
    Continue after a reload on the same turn.
  - *Completeness pass* (checked item by item against the twelve decisions): *fixed* the Chapter 2 menu drew an
    empty box for every profile that had finished Kettle Yard (the drill row's `display: flex` beat its `hidden`
    attribute; the e2e release steps now fail on any hidden element of that menu that takes room); How to play and
    `CAMPAIGN2.md` no longer say every per-battle adjustment has a Why? row (the bank and towers do, the first attack is
    on the card, an `ai` lever such as Chalk Sound's is only in the marks). *Added* a `campaign2-reach` test:
    `charter_breaking` reaches the Breaking on every level and canon while losing every second battle, and the gate's
    numbers are pinned. *Re-run on the final tree:* every recorded hash byte-identical to `5d7cb09` (Classic Normal
    161, Hard 161, Easy vs Hard 106, 8-seat 4, the 26 Chapter 1 battles, `campaignsim odds` 8, Deep Tier Normal 161
    and Hard 161); `policy all --forced` 63 of 63 on each level (first choice armor 23, weapons 22, crane 9, none 9);
    `policy all` played on Standard and Hard exactly as recorded above.
- **C8 review fixes (2026-12-26).** The engine and play reviews found no must-fix; every should-fix is built:
  - *The Breaking's gate* read the current level, and the level could still be changed after the finale, so an Easy
    player with proof 3 could switch to Standard and break the Sink. `breakingNeed` now reads the lowest level fought
    or set (`lowerLevel(record.lowest, level)`, as `medal()`), the `level` action is refused once the ending is due (the
    Chapter 2 menu hides its level row then), and Easy's help says it asks proof 4 on the Charter road (`campaign2-rules`).
  - *Chalk Sound's marks* came from an override on one exact kit, so Weapons I or Armor I made its card read Hard and no
    policy run ever met the override. The correction moved onto the tune row (`TUNE2.chalk.standard.s[1].marks` −2,
    `setup.js threat`: `card.tune` shifts the formula for every kit, clamped 1-4; never sent to the sim); a policy kit
    (Weapons II, Armor I: new row `chalk1_w`) measures 4.0 of 6 against marks 1, within one band. `campaign2-setup` now
    fails when one more Weapons or Armor level raises a card's marks, outside the 16 known C7 finale overrides.
  - *The enemy phase*: a lost battle, a purge and a power turning hostile burst red, a held or taken system green; your
    own news ("No room for another Reserve.") is captioned "Meanwhile", not "The enemy moves".
  - *Words*: the Workshop's confirm line says the unit is buildable from the next battle and its pair arrives in the
    first battle with nothing else new (it promised "next battle"); *Patience*'s line says "shot down", and a battle
    without its own measured row (rows under 40 games a level now read the pool) says "of her battles on Standard";
    before turn 8 a card says "Recon opens on turn 8"; the Campaign screen's New campaign reads "New Chapter 1
    campaign" while Chapter 2 is open, and the Chapter 2 card "Play now, or finish Chapter 1 first to carry your
    choices."; the Endings sheet names Burl's and Orune's Compacts; the Cores chip opens the Workshop from turn 2.
  - *How to play*: the campaign words both chapters use (support, Reserves, Garrison, strikes), Recon (reach, flak,
    jamming, the Fields line), Fortify, darking a lit relay, the throttle and stand-ins, and the Charter road's gate.
  - *e2e*: each touch release run also saves a battle, reloads and resumes it paused from Continue.
  - Re-run: `policy all --forced` on every level and `policy all` played on every level are identical to the C8 run
    (Chalk Sound's card never decided a policy's route); the 26 Chapter 1 battles, `campaignsim odds` and every
    `aimatch --hash` set byte-identical to `5d7cb09`; sim version `9e4bee86aeb5`.

---

## 12. Risks and decisions

### 12.1 Risks

1. **Rules weight on phones.**
   - Mitigation: one new idea per turn and one new thing per battle, five chips at most, one Orders sheet, two-line
     Workshop cards, short labels, and the card's caps from Chapter 1.
   - The P1 systems ship only if the phone review passes. The vertical-slice gate after Act I checks this early.
2. **Battle length and performance.**
   - Big maps start only at Fathom Weir.
   - `destroy` and `survive` goals cap the length.
   - Check with `npm run shots` and `scripts/stress.mjs` on sluice, folds, floes, meres, saltire and crown, using Deep
     Tier units.
3. **The stand-in plays Deep Tier poorly.** It casts with `casts: 1` and Broadsides badly, so the targets assume a weak
   user. Real players may find the middle battles easier. Chapter 1 accepted the same.
4. **Two enemy seats** in The Last Draw: new for the card, the threat formula and tuning. Fallback: one merged Thornkin
   seat with a pre-placed Lattice shard escort.
5. **The Forge mirror reads badly** (the Charter Guard). Mitigation: the gold seat colour and trim, and a test that the
   Guard and the player never share a palette slot. Penn: "Gold trim is theirs." The first battle is no longer a mirror
   (the Proving is against a brood).
6. **Legacy combinatorics.** Each rule reads one knob, legacy pips are capped, and the legacy, reach and story tests
   enumerate every value.
7. **Chapter 1 regression.** Now small: Chapter 1 gets additive exports, a store parameter with a byte-identical
   default, a tutorial parameter, and the legacy write. The golden test comes first.
8. **Tuning time and coupling.** 15-25 h on the shared 4-core host, never alongside Deep Tier's gates, `--jobs 3` at
   most. A Deep Tier balance change after release invalidates the cache: freeze Deep Tier numbers before C7 and keep
   the 12-row smoke subset in Deep Tier's checklist.
9. **The AI rarely reaches tier 3.** Every threat the teaching depends on is pre-placed (and scripted on Easy), and the
   AI's own builds are a bonus.
10. **Effort.** 1.6-1.9× Chapter 1, not 1.2×. The vertical slice is the point to cut P1 or Act III scope if needed.
11. **Familiar campaign shapes.** A mutiny at a hearing, a three-peoples finale and a purge are common tropes. The
    framing stays this game's own (a negotiated quota, the player defends the purged, Brask is never fought, no last
    stand at a sacred site), and the name review (13) runs before text is final.

### 12.2 Decisions, with recommendations

The lead takes the recommended option in every row. Rows 1-15 were in the first version; rows 16-35 are new or were
open questions.

| # | Decision | Options | Recommended |
|---|---|---|---|
| 1 | Re-scope ADV M8 | (a) Deep Tier inside Chapter 1; (b) M8 = Chapter 2 | **(b).** Chapter 1 never gets Deep Tier |
| 2 | Is Chapter 2 open without Chapter 1? | Locked / open | **Open**, with the recap, the canon picker (The Watch suggested) and the drill prompt |
| 3 | The goal extension (E5) | None / five kinds / three | **`destroy`, `survive` and the `guard` loss rule** |
| 4 | Can the Board turn hostile before the Hearing? | Yes / no | **No.** Only the Hungry Walk fights the Guard earlier, as a special battle |
| 5 | Build the new `crown` map? | Build / use wardstone | **Build it** (the signature scene). Use wardstone until it exists |
| 6 | Is Brask fought in person? | Yes / no | **No.** She is the argument, not a boss |
| 7 | Can Hale be redeemed? | Always / Watch only / never | **Only in the Watch legacy** |
| 8 | Does the Mutiny remove Reserves already held? | Yes / no | **No.** They stay, but no more come |
| 9 | Ship the Detachment and requests in the first release? | Yes / later | **Yes, if the phone review passes (C6)**; otherwise the next release |
| 10 | The Detachment: deterministic or a seeded roll? | | **Deterministic, printed in advance** |
| 11 | Is a Lattice assault permanent war? | Yes / no | **No.** Hostile, but a Compact stays possible |
| 12 | Typed Reserves and Undertow surges | Now / P2 | **Defer (P2)** |
| 13 | A Deep Tier drill outside the campaign | Now / later | **Later.** The Proving covers casters |
| 14 | Chapter 2 text in Chinese | | **Out of scope**, as for Chapter 1 |
| 15 | Holding casters back from the AI | ADV `tier` only / per-seat rosters | **Per-seat rosters (E9)**, with `tier` as a ceiling; ADV's `pinnacle` knob dropped |
| 16 | What is the Sink Governor? | (a) the valve; (b) the Board's lock on the valve; (c) a guarded structure you seize | **(b).** Storm the Crown destroys it and every ending stays possible (2.5) |
| 17 | The Proving's opponent | Charter Guard training company / drones in grey livery / a Thornkin brood at the vent | **A Thornkin brood**, with Brask watching. No mirror match first, no shooting at the Board's own soldiers |
| 18 | The Draw formula | v1 (1 + lit) / net (1 + lit − own dark) / pull stops at 3 dark | **Net pips, floor 0 per turn, legacy pips capped at +4** (5.2) |
| 19 | The Breaking on the Charter road | Proof 3 / proof 4 / proof 5 / an epilogue cost | **Proof 4**, shown on the Hearing card, plus **proof +1 from the Board's files at Charter Slips** on the Mutiny road |
| 20 | Light, then dark | v1 (favour −1) / core over time / claw-back | **Claw-back** (cores −1, or favour −1 more at 0), plus **one unique effect per relay**, lit and dark |
| 21 | A drifting player at the Hearing | Forced lone Mutiny / Plead / a militia | **Both**: Plead at favour 0 (proof −2), and a militia ally for any Mutiny without a Compact |
| 22 | Trust before a voice is introduced | Moves / exempt outer broods / frozen | **Frozen until the voice speaks** (one rule, no exceptions list) |
| 23 | Throttle scope | Enemy mechanics only / one new thing, yours or theirs | **One new thing per battle**, `seen` marked from events, finales exempt with a test |
| 24 | Easy and pre-placed casters | Unmarked / a Classic-AI tune key / scripted casts | **Scripted casts and modes (E8)**: the Easy AI stays Classic |
| 25 | Losing *Patience* before a Mutiny (was open question 3) | Favour −1 always / never / not on Easy | **Favour −1 on Standard and Hard; none on Easy** |
| 26 | The "best" ending (was open question 1) | The Measure / The Breaking | **The Measure**: the hardest, and the only one that answers Brask. The Breaking is honest but costly; no ending is labelled "good" |
| 27 | The Hungry Walk (was open question 2) | Optional / mandatory | **Optional**; Burl's request offers it on every run where Burl speaks and Spindlewood is still brood-held |
| 28 | Code shape | `core.js` + StarMap adapter / export and fork | **Export, don't extract; fork `starmap2`, `campaign2-flow`, `campaignsim2`** |
| 29 | Epilogue length | 6 panels + 2 hook screens / 4 panels + 1 hook card | **4 panels + 1 hook card** |
| 30 | The Chapter 3 hook | Four mysteries / one | **One: Survey Zero**, glimpsed differently per ending |
| 31 | New speaker colours | v1 golds / ivory, copper, amber-green | **Brask ivory `#f1ead6` (gold rim), Mott copper `#c08a6a`, Burl amber-green `#a4c84a`**, with an OKLab ≥ 0.09 test |
| 32 | *Patience*'s first flight | Fixed at Fathom Weir / wherever she is first committed | **Wherever she is first committed**; disabled for a first flight into an unseen set-piece target |
| 33 | Renames | Keep v1 names / rename collisions | **Rename** (1.3). Keep "the Deep Draw" and "Commissioner" unless the name review finds a direct collision |
| 34 | A vertical-slice gate | None / after Act I | **After Act I**, with a phone review and a mini-tune |
| 35 | Deep Tier numbers during C7 | Free / frozen | **Frozen before C7**, with the 12-row smoke subset in Deep Tier's checklist |

### 12.3 Open after C2 (for the lead), and the C8 decisions

The headless campaign (C2, `BALANCE.md` 21) found these. The C2 review fixes (11.6) built the recommended option of
#36 and #38 and option (a) of #37; the lead decided the rest of #37 as option (b), built in C3 (11.6).

| # | Question | Options | Recommended |
|---|---|---|---|
| 36 | **When may a finale be fought?** Act III starts at two Line relays held, and the Hearing and the finale come with it. `cullet`, `gall`, `chalk` reaches that by turn 3: `rush` won Storm the Crown on turn 4 of a played Standard campaign; `drifter` held The Last Draw on turn 5. 7.2 plans finales for turn 11 or later | (a) numbers only, in C7 (finale strength, the act's AI tier); (b) Act III needs two Line relays **and** the end of turn 8 (the Hearing waits); (c) the finale needs a third relay or Charter Slips | **(b)**, then tune with C7. It keeps 2.4's "acts follow how far you are" for Acts I-II, keeps every road, and gives the teaching order (6.4) its turns. (a) alone cannot stop a turn-4 finale that the stand-in already wins. **Built in the C2 review fixes** (`RULES.act3From` 8; The Last Draw also needs Act III): no finale before turn 9 |
| 37 | **Teaching at the finales.** 6.3's teaching test fails a route that reaches a finale with more than one unseen tag. With forced wins the Charter road reaches The Last Draw with 4-6 unseen (`survive` plus Bells, Brambles, Burrs, sometimes Seared); the Mutiny roads with 1-3 | (a) count `survive` as the finale's own and allow one more; (b) move enemy threats onto the Charter road's battles (Brambles in Thornkin defences, Bells at Shardmere); (c) both | **(c)** after #36: a later finale already leaves fewer leftovers. **(a) built in the C2 review fixes** (`campaignsim2` reports `leftover` without the finale's own goal; policies fight while they wait for Act III). Leftovers then (forced wins): conqueror 0, breaking 1, charter_breaking 1, measure 1-2, rush 2, charter 3, drifter 4. **(b) decided by the lead and built in C3**: Bells at Shardmere, Brambles in hungry Thornkin strike camps, and the Charter policies fight the Line's other relays while they wait. Leftovers now (forced wins, every canon, seeds 1-3, every level): at most 1 on every route (`campaign2-teaching`) |
| 38 | **4.4's cut point "Holding Gall Barrow cuts Cullet Pit off from the Rootlands"** does not hold on 4.3's lanes: Cullet Pit links Quillfen, which links Spindlewood and Amberdeep | (a) fix the sentence (only Quillfen and Gall Barrow together cut Cullet Pit off); (b) drop the Quillfen-Spindlewood lane | **(a)**, a text fix. **Done** (4.4) |
| 39 | **The Breaking on the Charter road** (C7 play review): `charter_breaking` ended at the Well on Standard and Hard, proof 4 not met in time | (a) proof 3 on every level; (b) a per-level gate; (c) more proof sources on the Charter road | **Decided by the lead in C8: the smallest change**, a per-level gate: `RULES.breaking.charter` 4 on Easy, 3 on Standard and Hard (`breakingNeed`; the Hearing card, the Endings sheet and `endings()` read it). `charter_breaking` now reaches the Breaking on every level, played and forced (`BALANCE.md` 27); `campaign2-reach` and `campaign2-teaching` unchanged and green. C8 review: the gate reads the lowest level fought (`record.lowest`, as `medal()`), and the level is fixed once the ending is due, so switching from Easy after the finale never opens the Breaking; Easy's help says so |
| 40 | **The Workshop promise** (8.2 "none above half"): on turn 2 the Workshop shows Jackrigs alone (6.4), so every policy that buys on turn 2 buys it | (a) measure from the first turn with two or more items shown; (b) drop the promise | **(a), decided in C8.** `campaignsim2` records `firstChoice`; the policies buy with a Helps-reading buyer (`pickBuy`). Forced, every level and canon, seeds 1-3: armor 23, weapons 22, crane 9, none 9 of 63 (met); tested in `campaign2-flow` |
| 41 | ***Patience*'s risk line** said Low, Medium or High from the enemy's anti-air count, which did not predict her losses | (a) retune the hull bands; (b) state the measured loss chance | **(b), decided in C8**: the card says "shot down in about n of 10 battles like this" from `PATIENCE_LOSS` (`campaignsim2 patience`), and the level follows that number; C8 review: rows under 40 games a level read the pool, and the card then says "of her battles on Standard" |
| 42 | **Hard's campaign length**: 10-11 turns, not 8.2's 13-22 | (a) a later Act III; (b) accept | **(b), accepted in C8**; 8.2 now states the measured length and why |
| 43 | **Easy battles a passive commander wins** (the Hungry Walk; Brine Ladder with the Detachment) | (a) a smaller Easy squad; (b) accept | **(b), accepted in C8**: Easy forgives; the finales and every Standard and Hard battle stay passive-proof |
| 44 | **Standard's four target misses** (Hushwater, Gall Barrow and Chalk Sound at one relay, Amberdeep with *Patience*) | (a) one targeted look at their kits (Chalk Sound's Heliostat, Gall Barrow's Breakers), at most about an hour of host time; (b) leave them recorded | **(a), done in C8** (`BALANCE.md` 27): the Heliostat and Gall Barrow's towers and bank do not move them; the computer's production share does for Chalk Sound at one relay (`TUNE2.chalk.standard.s[1].ai.prodUp` 31: 0.0 to 3.0 of 6, on target; its card's marks by the tune row's `marks` −2 for every kit since the C8 review, since the formula cannot see an `ai` key; a policy kit, Weapons II and Armor I, measures 4.0 of 6 and reads Favourable). Hushwater, Gall Barrow at one relay and Amberdeep with *Patience* stay recorded |
| 45 | **Polish** (C8): the `crown` pools read as Lumen glass; the enemy phase had no burst per step; the sheets left empty bands on wide screens | (a) art and layout only, no sim or rules change | **(a), built in C8**: the pools are green flux (client theme only; sim version unchanged); each enemy-phase step draws a small burst (plain strokes, no gradients); the side sheet grows with a desktop screen and an upright tablet puts it under a full-width wheel (11.6) |

---

## 13. Originality statement

- **The story is original** and continues Chapter 1's own fiction:
  - Wellspring, Relay Six, the Throat, flux, the Lattice as cooled flux;
  - Old Marrow and his amber, the Board's review;
  - the thirty-year-old drill at Deepbriar.

  It borrows no commercial game's characters, factions, places or plot beats. Familiar tropes (a hearing that ends in
  mutiny, a three-peoples finale, a purge) are framed in this game's own terms (12.1, risk 11).
- **New names** are plain English words and compounds chosen for this game:
  - **Places:** the Deep Draw, the Blind Crown, the Sounding Line, the Sink, the Undertow, Deepbriar Landing, Cullet
    Pit, Plumb Station, Quillfen, Hushwater, Gall Barrow, Chalk Sound, Brine Ladder, Fathom Weir, Mirror Flats,
    Spindlewood, Shardmere, Amberdeep, Oldlight, Charter Slips.
  - **Groups and things:** the Charter Guard, the Rootlands, the Glasswaste, the Gilt Marches, Deep cores, the
    Workshop, the Ledger, the Sink Governor, the Mawkeeper, Survey Zero.
  - **The ship:** *Patience*.
  - **People:** Commissioner Ottilie Brask, Surveyor Ansel Mott, Burl, Eldest Orune of the First Facet.
  - **Rules:** the Root Compact, the Facet Compact, the Hearing, Plead.
  - **Endings:** The Deep Well, The Breaking, The Measure.
- **Names changed** from the proposals and from v1: see the table in 1.3.
- **Before story text is final,** run a name review like the one in ADV decision 8. Check every proper name above
  against major RTS and strategy rosters, and rename any collision. Put these through it first: "the Deep Draw",
  "Commissioner", "Oldlight", "Survey Zero", "the Gilt Marches". Internal ids may stay unchanged, as `t_ravager` did
  for the Thrasher.
- **The mechanics** are this game's own systems, extended:
  - the Draw (the Bloom's shape), Compacts (the Pact's shape), *Patience* (a kit unit with hull);
  - the Workshop (roster grants), Recon (`mapIntel`), the Detachment (the threat formula).

  They do not copy any commercial game's campaign mechanics.

---

## Appendix A. Review log (revision 2)

Two reviews of v1: **S** = story and player experience (5 must-fix, 14 should-fix, 7 notes), **E** = engineering
and tuning (16 findings). "Fixed" means the change is in the section named; "Partly" and "Rejected" have reasons
below the table.

| Id | Finding (short) | Status | Where |
|---|---|---|---|
| S1 | Storm the Crown destroys the Governor that two endings need | Fixed (the Governor is the Board's lock) | 2.5, 7.2, 12.2 #16 |
| S2 | "The old one" collides with Chapter 1 | Fixed (Burl says "the singer"; song lines by legacy; story test) | 2.2, 2.3, 2.6, 11.5 |
| S3 | *Patience*'s first battle contradicts itself | Fixed (first flight wherever she is first committed) | 5.6, 6.4, 7.2, 7.3 |
| S4 | The Well canon start closes The Measure silently | Fixed (pip cap +4, net Draw, consequence lines, `campaign2-reach`) | 2.2, 3.2, 5.2, 11.5 |
| S5 | Trust penalised before trust is taught; Hushwater unwarned | Fixed (trust frozen until the voice speaks; first-hostility card line) | 5.4 |
| S6 | Charter road dominates The Breaking | Fixed (proof 4 on the Charter road; Mutiny files +1) | 2.5, 5.12, 10.3 |
| S7 | Light-or-dark is one choice repeated; light-then-dark exploit | Fixed (claw-back; a unique effect per relay) | 5.2, 5.4 |
| S8 | The Hearing forces a lone Mutiny on a drifting player | Fixed (Plead; militia ally; Hearing preview) | 5.5, 10.1 |
| S9 | Ending gates invisible | Fixed (Endings sheet with projection; Proof chip dropped) | 10.1 |
| S10 | Teaching order breaks one-idea-per-turn | Fixed (new table, displacement rule, latest turns) | 6.4, 5.9, 5.10 |
| S11 | The throttle counts only enemy mechanics | Fixed (one new thing, yours or theirs; burrs to Fathom, brambles to defences; first `destroy` at Cullet Pit) | 6.3, 7.2 |
| S12 | The Proving is a mirror match against Board troops | Fixed (a brood at the vent) | 7.2, 7.3 |
| S13 | No base RTS teaching for newcomers | Fixed (drill prompt on the chapter card) | 3.1 |
| S14 | Too many "Reach" names | Fixed (Spindlewood, the Gilt Marches) | 1.3, 4.3 |
| S15 | "Sallow Pit" too close to Tallow Drift | Fixed (Cullet Pit) | 1.3 |
| S16 | Four speakers in the same yellow band | Fixed (new colours, OKLab test) | 2.3, 11.5 |
| S17 | Brask's sincerity against the secret test pulls | Fixed (`logs_signed` ownership beat) | 2.1, 2.6 |
| S18 | Loose thread 9 claimed but deferred | Fixed (the Ledger names the Survey Office; the stamp is a separate hook) | 2.1, 5.12 |
| S19 | Four Chapter 3 mysteries | Fixed (one: Survey Zero) | 9.3 |
| S20 | The Closing legacy against "six mouths"; Ilun's motive | Fixed (`six_mouths`; Ilun asked anyway) | 2.1, 2.6 |
| S21 | The Deep Well after Compacts needs betrayal variants | Fixed | 2.5, 9.2 |
| S22 | `survey` punishes a player with no lit relay | Fixed (opens only with a lit relay) | 5.9 |
| S23 | Continuity nits (a year and a half, "back in the Reach", Wren militia, the besieged line, Hale's title, Orune's pronoun) | Fixed, all six | 2.2, 2.3, 2.6, 11.5 |
| S24 | Too much text at the end | Fixed (4 panels + 1 hook card) | 9.2, 9.3 |
| S25 | Phone sheets dense | Fixed (two-line Workshop cards, Fields once, short labels, R1-R5, Reserves chip) | 4.3, 10.1-10.4 |
| S26 | Familiar RTS campaign shapes | Noted; mitigations kept and stated | 2.5, 7.3, 12.1 #11, 13 |
| S27 | Names for the review | Partly (renamed Yard, -fen, First Light; kept Deep Draw and Commissioner pending review) | 1.3, 13 |
| S28 | Root Compact card line redundant | Fixed ("Any Compact means Mutiny") | 5.4 |
| S29 | Why the Board shoots at its own scout | Fixed (it jams; Penn's line) | 5.7 |
| S30 | Ilun's War-legacy mediation redundant | Fixed (+1 extra on the first dark) | 2.2, 5.4 |
| S31 | Loans make Field Crews the obvious buy | Noted; measured in policy runs | 5.3, 8.2 |
| S32 | *Patience* penalty on Easy | Fixed (waived on Easy) | 5.6, 8.1 |
| E1 | The Draw clock closes The Measure for some starts | Fixed (net pips, cap, pace recomputed, reach test) | 5.2, 11.5 |
| E2 | Tagged objectives need hubs | Fixed (seat-hub references) | 7.1, 11.3 E5 |
| E3 | Kit options collide with `hold` | Fixed (`string \| {hold, hp, energy, tag, at}`; no merging) | 11.3 E3 |
| E4 | Set pieces without engine hooks | Fixed (E7 placement, E8 scripted cast and mode) | 7.2, 11.3 |
| E5 | Easy marks mechanics the enemy never shows | Fixed (`seen` from events; scripted Easy casts) | 6.3, 6.5 |
| E6 | `tier` cannot cap what the AI builds | Fixed (per-seat enemy rosters, E9; `pinnacle` knob dropped) | 6.3, 11.3 |
| E7 | `keep` already taken | Fixed (`guard`) | 7.1 |
| E8 | Helps verdict cannot move for a roster grant | Fixed (roster and research strength terms; wider override key) | 5.3, 8.3 |
| E9 | `core.js` extraction risks Chapter 1 | Fixed (export, don't extract) | 11.1, 11.2 |
| E10 | StarMap adapter cannot be guarded in CI | Fixed (`starmap2.js`, `campaign2-flow.js`) | 11.1, 11.2 |
| E11 | File plan misses singletons | Fixed (play, tips, tutorial, main, comms, portraits; C3 re-sized) | 11.2, 11.6 |
| E12 | `store.js` must be parameterised | Fixed (`createStore(io, chapter)`; newcomer detection via the profile; the known gap stated) | 3.2, 3.3, 11.2 |
| E13 | Engine scope beyond E1-E6 | Fixed (E7-E10, lockstep bump, `x_governor` details, sim-set `game.over`, op `hold`, folding into M3/M4/M7) | 7.1, 11.3 |
| E14 | Tuning time about 3× too low | Fixed (15-25 h, 100-120 rows, campaignsim2, freeze, smoke subset) | 1.1, 8.3, 11.6 |
| E15 | ADV doc conflicts with the plan | Fixed (rewrite ADV 9.2, 11.3 M8, decision 11 in C0) | 11.3, 11.6 |
| E16 | Smaller points (map reuse claim, *Patience* on Withdraw and defence, Detachment not simulated, 'besieged' Wren, label clipping) | Fixed, all five | 4.3, 5.6, 5.8, 2.2, 10.2 |

**Rejected options and partial fixes, with reasons:**
- **S1, "make the Governor's guard the target".** Rejected: your units auto-target the Governor, so "do not destroy it"
  would need an untargetable structure or a new rule. Calling the Governor the Board's lock costs one sentence and
  keeps every ending.
- **S5, "exempt the starving outer broods".** Rejected in favour of one rule: trust is frozen until the voice speaks.
  An exemption list would need its own explanation on the card.
- **S6, "proof 5" and "the Guard turns on you" epilogue.** Rejected: proof 5 needs every source and makes a Charter
  Breaking near impossible; an epilogue cost adds end text that S24 asked to cut. Proof 4 plus the Mutiny's +1 is
  shown on the Hearing card.
- **S7, "light gives its core over time".** Rejected: a per-turn trickle is another counter on a phone. The claw-back
  closes the exploit with one line.
- **S8, "Plead by relighting a relay".** Rejected: a dark relay is welded shut and cannot be relit. Plead costs proof
  instead.
- **S12, practice drones in grey livery.** Rejected: still a mirror match as the first battle. The brood at the vent
  fixes both problems.
- **S13, running Classic steps 1-8 inside the Proving.** Rejected: it doubles the Proving for every returning player.
  The drill prompt reaches the same newcomers.
- **S16, Brask in oxblood.** Rejected: too close to Strand's `#c0583a` in a small frame. Ivory with a gold rim keeps
  the Board's gold as an accent.
- **S27, renaming "the Deep Draw" and "Commissioner" now.** Deferred to the name review: the first is the chapter
  title and an ordinary phrase; the critic rated the second acceptable.
- **E1, "the Sink's own pull stops once 3 relays are dark".** Rejected in favour of −1 per dark relay: each relay then
  shows its own effect on the card, and the pace moves smoothly.
- **E4, "kit `mode: 'deployed'` with a timer".** Rejected in favour of one scripted system-command hook (E8) that
  serves both casts and modes.
- **E5, "an Easy tune `casts: 1` limited to pre-placed casters".** Rejected: it changes the Classic Easy AI (ADV
  decision 12). Scripted casts keep the Easy AI Classic.
- **E13, "fold E9 into ADV M7".** Accepted only "if possible": ADV M7's scope is not this plan's to set, so E9 falls
  back to C1.

**Items intentionally unchanged:** the relay six-of-six reveal, Mott's "write 'rock'", Hale's three tracks, Burl's "i"
to "we" arc, Brask's question, the Board falling "in a review", the Landing ghosting the Cinder Reach, deterministic
Detachment results printed on the button, and the Helps verdict (both reviews asked to keep them).
