# Rift Command backlog

Known weaknesses to improve later. Newest first; move an item out when it is done.

## Deep Tier (`docs/ADVANCED.md`; M0-M3 done 2026-12-22, automation A0 recorded, A1-A3 and M4 done 2026-12-23, M5 and M6 done 2026-12-24, M7 and H1 done 2026-12-25)

The foundations are in (tooling, effective types, generalised research and bonus damage, minimum range, the tech
setting end to end); Classic plays and hashes exactly as before. M2 fixed Hard Thornkin (`BALANCE.md` 9), and A0
reserved the automation orders and card slot (`AUTOMATION.md` 9). M3 added tier 3 and research (Crane Hall, Taproot,
Lens Garden, Weapons and Armor III, six unit research items, the Advanced build page) and shows the Tech control to
everyone as "Deep Tier (preview)" (`BALANCE.md` 10). Automation A1 added Patrol and Guard (`AUTOMATION.md` 2, 6;
`src/sim/auto.js`), A2 Base Autonomy at level Upkeep and the two Automation settings (`AUTOMATION.md` 3.1, 5;
`src/sim/gov.js`), A3 Base Autonomy at level Defend (`AUTOMATION.md` 5.2, 7.1, 9). M4 added the casters and
abilities (Fitter, Grafter, Cantor; energy, statuses, the `cast` order, auras, Deep Chorus; `BALANCE.md` 14). M5
added the utility units (Jackrig with Anchor and Pack, Burrback, Carillon; Quick Anchors, Clinging Burrs; patrol
with deployed forms; `BALANCE.md` 15). A4 added Base Autonomy at level Full and the Surplus switch (`AUTOMATION.md`
5.2, 9; `BALANCE.md` 16). M6 added siege (Breaker, Sower, Heliostat with Unfold and Fold; delayed hits, brambles,
Shaken, worker half-damage; Fast Fuses, Deep Roots, Swift Unfolding; Hard's dodging; `BALANCE.md` 17). M7 added the
pinnacles (Dockbarge, Rootmaw, Gloriole; Broadside, Field Dock, Drain, Shed Thorns, Covering Light, Flare; the
per-player limit, the capital repair cap, slot 6 powers; `BALANCE.md` 18). The Tech control keeps "Deep Tier (preview)"
until the clash performance gate is met (M7 completeness pass, below).
H1 added hiding and detection (Lie low on Hold, contact, main building, tower and caster detection, the computer's
answer to an ambush; `src/sim/veil.js`, `AUTOMATION.md` 4 and the C1 row of 9, `BALANCE.md` 19).
The Deep Tier plan is complete, Chapter 2 of the campaign included (`docs/CHAPTER2.md`, replaces M8): its steps
C0-C8 are built, and C8 released it (the Chapter 2 card opens for everyone; `docs/CAMPAIGN2.md`).
Open points from M0-M7, H1 and A1-A4:

- **Chapter 2 after C8 (released 2026-12-26;** `CHAPTER2.md` 11.6, 12.3 #39-#45, `docs/CAMPAIGN2.md`**).** Left, each
  recorded with its reason below: Standard's three target misses (Hushwater 4.0, Gall Barrow at one relay 5.0,
  Amberdeep with *Patience* 2.4; no bank, cut, tower or production lever moves them), The Last Draw's cliff and
  Easy's 9 of 10, Storm's doors (its garrison decides it), two Easy battles a passive commander can win (accepted:
  Easy forgives), Hard campaigns of 10-11 turns (accepted), the stand-in's use of *Patience* (it flies her into the
  first attack; her card now states the measured loss chance), cores earned below 8.3's targets, the 322 px docked
  wheel's First Light label, and a page left open across a deploy asking for a removed chunk (a reload fixes it).
  ~~The Chapter 2 menu drew an empty box where the Kettle Yard drill row hides~~ (**fixed in the C8 completeness
  pass**: `.c2drill[hidden]`). On an upright iPad the wheel keeps a band under it (the wheel is square and the sheet takes a fixed 40 %, so the
  wheel does not jump as sheets open and close).
  - **The C8 reviews (fixed in the C8 review fixes):** ~~switching from Easy to Standard after the finale opened the
    Charter road's Breaking~~ (the gate reads the lowest level fought, and the level is fixed once the ending is due;
    Easy's help says it asks proof 4); ~~Chalk Sound's marks correction applied to one kit only, so Weapons or Armor
    made its card read harder~~ (the tune row's `marks` −2 for every kit, a policy kit measured, and a test that an
    upgrade never raises the marks outside the C7 finale overrides); ~~most enemy-phase bursts were grey~~ (a lost
    battle, a purge or a power turning hostile red; your own news captioned "Meanwhile", not "The enemy moves");
    ~~the Workshop promised its pair "next battle"~~ (it says the unit is buildable from the next battle and the pair
    arrives in the first battle with nothing else new); ~~*Patience*'s risk line read the pool as "battles like this"
    and said "lost"~~ ("shot down", pooled battles say "of her battles on Standard", rows under 40 games read the
    pool); ~~How to play missed Recon, Fortify, darking a lit relay and the campaign words~~ (added, with the throttle
    and stand-ins); ~~"fly Recon" from turn 1~~ (the card says when Recon opens); ~~"New campaign" under a Continue
    that resumed Chapter 2~~ ("New Chapter 1 campaign" while Chapter 2 is open); ~~the Chapter 2 card read like a
    lock~~ ("Play now, or finish Chapter 1 first"); ~~the Cores chip did not open the Workshop~~ (it does from turn 2);
    ~~the Endings sheet's "Root Compact / Facet Compact"~~ (names Burl and Orune). The touch e2e now saves a battle,
    reloads and resumes it.
  - **Left from the C8 reviews (notes, older than C8):** ~~after a lost Plumb relief Mott's next report still says "I
    can hold six turns" (the request intro has no post-defeat variant)~~ (**fixed 2026-12-28**: his line counts no
    turns, "We are holding. Not for long.", true after a lost relief; the request card shows the deadline); ~~the
    history picker names Hale, the Lattice, Orune and Strand before the player meets them~~ (**fixed 2026-12-28**:
    `CONSEQUENCE` glosses each name, Varga's, the Union Board's, the Landing's and the Measure's too, at its first
    mention, and the canon cards name the Union Board and the Lumen Accord in full; `campaign2-story` checks every
    history); the
    Proving's step 3 braces against spit that Brace does not stop, ~~and following step 5 with only the starting
    squad can lose it (no prompt to build)~~ (**fixed 2026-12-28**: under `READY` (10, measured with the test's bot:
    attacking with 4-8 lost the Command Yard, 9-14 won) units that can fight, step 5 opens with Varga's one word to
    train Riflemen, the panel says how many, touch says "Train Riflemen at the Barracks" and the Barracks is lit; a
    say only, and the ore loan keeps its own threshold of three; `tutorial-proving`); Easy asks more Charter-road
    proof than Standard (decision 2; said in Easy's help and How to play). From the review of these fixes: on desktop
    the step's orange control line ("Select your army, press A ...") still sits above the green "train first" line
    (Kettle Yard's step 16 does the same); a control line that follows the step's `now` key would read cleaner.
- **Chapter 2, left for later steps** (`CHAPTER2.md` 11.6). **Done in C4** (2026-12-26): `seen: ui.story.met` into
  `resultOf`, the HUD goal line and bar, the chapter select with its "Coming soon" card behind the release switch
  (`src/client/release.js`), the Governor's info card (guard or target), the roster lock glyph naming the unit, target
  units on the minimap at their last-seen position, the Proving's own save and end path, Hale's `full` title on every
  Chapter 2 screen, and **Chapter 2 as a lazy chunk** (esbuild `splitting`; a Chapter 1 player downloads 327 KB gzip
  instead of 356 KB, Chapter 2's chunk is 80 KB on demand). ~~the Governor's art review against the `crown` map~~
  (**done in C5**: the `crown` map's basalt and gold-rimmed ledges read under it; it gained violet sight-glasses at
  its trunk ends, `npm run shots governor@crown crown crown-far`). Still open: ~~the Foundry's description still promises Jackrigs and Breakers in a battle whose roster locks them~~ (**fixed 2026-12-28**: `hud.js` `descFor(game, t, seat)` drops the "(in Deep Tier also ...)" promise for a seat with a roster and says "In this battle also: ..." and "Not in this battle: ..." for the Deep Tier units and research a structure trains, unlocks or holds; Barracks, Armory and the tier-3 halls too; no roster, no change); the
  Proving's Brace cast is only a drill (Spitters do not blast; the C4 vertical-slice review found it clear, no change);
  ~~on a phone held upright Penn's step-3 warning in Kettle Yard hides behind the "turn your phone sideways" tip (older
  than C3)~~ (**checked 2026-12-28, does not reproduce**: headless Chrome at 390x844 and 360x740 through the Proving
  to step 3; the tip is a strip message at the bottom, Penn's line a radio card in the lane at the top, and any later
  strip message replaces the tip; while Brace is armed the mode bar holds Penn's line (the phone lane shows one item)
  and it plays after Brask's when the cast ends, as designed; no change). New from C4:
  - **a page left open across a deploy** asks for a Chapter 2 chunk the new release has removed (chunk names carry a
    content hash): the card says it could not be loaded and a reload fixes it. Keeping the previous release's chunks
    for a day would hide it (deploy work, not the game's);
  - ~~**Act I's strategic layer stacks up**~~ (**done in C7**, `CHAPTER2.md` 2.6, 6.4): Strand's `column` report
    waits for turn 5 and for the voices' first beats, and the Detachment (token, Join, Take and Raid) exists for the
    player only from that report (`detachKnown`, turn 7 at the latest), so turns 1-7 bring the Ledger, the Workshop,
    the Act II card with the first light-or-dark choice, *Patience*, Orune's voice, Burl, then Strand, one a turn
    (`campaign2-teaching` 7 of 7);
  - ~~the Detachment's token, its requests and moves keep C2's simplified rules and a plain Orders row~~ (**done in
    C6**: the token marches, rests, holds what it takes and falls back, `CHAPTER2.md` 5.8; request cards with terms
    and Go to; Strand's orders on the Orders sheet and on a system's card); ~~the wide-screen operations list has no
    site icons~~ (**done in C5**, `SITE_ICON2`). ~~The enemy phase still has no burst effects per step~~ (**done in C8**:
    each step draws a small burst, a streak from the striking system and a ring, plain strokes, `drawBurst`).
  - **left from the C4 reviews (notes), C6's pass:** ~~the enemy-phase replay of a clamped held strike and of supply
    cuts is approximate~~ (**fixed**: the strike event carries `before`, and `displayState2` returns the cut-off rings
    of its state); ~~"(buy it in the Workshop)" on a roster lock~~ (**fixed**: the battle's `opts.shop`); ~~no Why
    list on Chapter 2's card~~ (**fixed**: `whyView2`, ally columns); ~~the Helps line names the same battle for six
    items~~ (**fixed**: the largest change first with its size, two battles at most). ~~wide screens
    (the iPad's portrait column, desktop rows) leave empty bands~~ (**done in C8**: the desktop sheet grows with the
    screen, `clamp(360px, 25vw, 520px)`; an upright tablet, `sm-tall`, puts the sheet under a full-width wheel with
    lists in columns and the target card in two; the choice cards set their choices side by side on a wide screen;
    screenshots before and after at six sizes in `CHAPTER2.md` 11.6). **Still open:** at the 322 px wheel of a phone on its side with
    the card docked, 5 of 50 possible strikes still run under First Light's label: moving that label breaks its
    clearance from Mirror Flats' disc and the lamps at that size, and a strike from the far side of the wheel to First
    Light is rare (Lattice strikes come from its neighbours), so it stays a note.
- **Chapter 2 after C2** (`CHAPTER2.md` 11.6, `BALANCE.md` 21; first numbers only, tuning is C7). Settled by the C2
  review fixes: Act III waits for the end of turn 8 (12.3 #36 (b)), so no finale comes before turn 9; Plumb Station
  teaches Rotted on every level; retaken systems fight as their new owner's camp; seat names and colours; the Beacon's
  Habitat and both Governors placed with `at`; enemy rosters carry their research; the 4.4 cut-point text (#38).
  - ~~teaching at the finales~~ (12.3 #37): **settled in C3** with option (b) (Bells at Shardmere, Brambles in
    hungry Thornkin strike camps): at most one leftover tag at any finale on every policy route and level
    (`campaign2-teaching`). The played Shardmere and defence rows want a fresh look in C7 (`BALANCE.md` 22);
  - ~~**Easy is barely easier than Standard in the late rows**~~ (**C7**, `BALANCE.md` 25: Easy 27 of 28 target rows
    for the casual stand-in, both finales 10 of 10 at every door count; 28 of 28 since the completeness pass, which
    gave First Light on Easy a `cut` of 60: with *Patience* 2.4 to 4.8 of 6);
  - ~~**the finales on `crown` (C5, `BALANCE.md` 24), for C7**~~ (**C7**, `BALANCE.md` 25: Storm's Guard holds a
    larger garrison at the Sink, `TUNE2.storm.units`, and is won 6, 4.8 and 3.6 of 6 on Easy, Standard and Hard; The
    Last Draw's first attacks are per level and power, `TUNE2.hold`. **Review fixes** (`BALANCE.md` 26): both finales
    now move by door on Standard and Hard (The Last Draw's first attacks per door, Storm's Guard bank per door,
    `TUNE2[key][level].s`): The Last Draw 1.8 / 4.2 / 6.0 on Standard and 0.0 / 3.0 / 3.6 on Hard, Storm 1.8 / 3.0 /
    6.0 and 0.0 / 1.8 / 3.6; Easy 5.4 and 6.0 at every door; no finale is won by a commander who gives no orders (the
    allies support, they do not carry). Left: Easy's Last Draw is 9 of 10 at every door, not 10 of 10 (8.2 now asks
    9 of 10 at three doors): the only lever that gave 10 of 10 (a later Facet) let the Charter Guard ally hold alone;
    a Guard that gathers its own army at the Sink would still need a computer change). Was: Storm the Crown is now won on every level (2 of 2 on
    Easy, Standard and Hard; 0 wins on Four Winds at C2): the Charter Guard's computer gathers its army at its
    corner start, about 50 tiles from the Sink, and the Governor falls to the first push. The towers in a ring around
    the Sink and its standing units held there (`sinkRing`, `sinkGarrison`) only slowed Hard (11:28). The Last
    Draw's enemies reach the Sink about 2:40 sooner than on Four Winds; their first attack now waits for 9:00
    (`BATTLES.hold.seat.tune.first`), giving Easy 2 of 2, Standard 2 of 2, Hard 0 of 2. Holding the Guard's units
    or towers at the Sink made the defence worse (it fights better free), so neither ships. C7's refit should give
    Storm a Guard that answers at the Sink (a defend order for its computer, or its start nearer the middle) before
    the bands are tuned. From the C5+C6 reviews: `BATTLES.hold.seat.tune.first` (9:00) applies on every level, but
    Easy's hold is 10:30, so Easy has about 1:30 of enemy pressure (scale `first` with `goal.sec`, or set it only on
    Standard and Hard); on Standard an idle player's Governor is untouched until about 9:30, two thirds of the finale
    without contact (small early probes plus a main wave); Storm's card says Hard while the stand-in wins it 2 of 2
    on every level (the Guard's computer defending at the Sink);
  - **left from the C5+C6 reviews (notes):** ~~the four violet plaza pools on `crown` read as Lumen glass~~ (**done
    in C8**: the `crown` theme draws them green, as flux on every other map, and the Governor's sight-glasses match;
    client art only, the sim version is unchanged). The Storm garrison stays held by a do-nothing `pack`
    script command naming its tag (`sinkGarrison`): harmless by construction, since `game.js` always places kit units
    in their base form (no mode-only forms), so the pack never un-anchors anything; an explicit `scenario.held` would
    need a sim change. ~~A card with a called host and Join both on, where the host takes the last allied start, still
    launches~~ (**done in C7**: `settleToggles` clears Join when a host takes the last allied start, on the card and in
    the policies, and `checkOp` refuses the pair);
  - ~~**Hard uses mostly Normal computers**~~ (**C7**: `DIFFICULTY.hard.hardFrom: 2`, Elite and Apex seats play the
    Hard computer; Organised stays Normal, Scattered Easy);
  - **a script-held caster is often not met**: it never walks, so in a defence it waits on your side of the map (24
    tiles out in a strike), where a long-range unit (*Patience*'s cannon) or an army walking onto it can kill it
    before an enemy comes within 7 tiles (1 of 3 Easy defence games met Rotted). ~~In The Last Draw it must wait 42
    tiles out, where a defending player never meets it~~ (**changed in C5**: on `crown` the held casters wait 17
    tiles from the Sink on their own seat's side (`sinkTile`, `ENEMY.heldCasterAt.hold`), and every level of
    `campaignsim2` meets Bells and Brambles there). A "walk with the army, then cast" script order would need a sim
    change. Chapter 2's tips
    (C3) show a mechanic's tip only when it is met, so an unmet held caster shows none; its Fields chip is C4's;
  - ~~star-map views are not cheap~~ (**done in C4**: `createViews2` makes them once per state object; engine review): `mapIntel` builds a card per enemy system within two lanes (now
    card numbers only, `verdictOf`: about half the old cost, 4.9 to 2.5 ms on a turn-8 fixture here) and
    `workshopRows` two verdicts per item and battle (about 8 ms). The C4 star map must compute them once per state
    change (memoised on the state), never per frame or hover;
  - **cores earned** are below 8.3's targets on both roads, and every policy buys Jackrigs first (one buying order for
    all policies; still 6 of 7 after C7, `BALANCE.md` 25). Why it cannot pass as written: on turn 2 Jackrigs is the
    only item the Workshop shows (6.4's teaching order: Weapons from turn 3, the Crane Hall and Field Crews from the Act
    II card), so any player who buys on turn 2 buys Jackrigs. **Decided in C8** (`CHAPTER2.md` 12.3 #40): 8.2's "none
    above half" is measured from the first turn with two or more items shown, with a Helps-reading policy buyer
    (`pickBuy`): armor 23, weapons 22, crane 9, none 9 of 63 forced runs (met; tested in `campaign2-flow`). Cores
    earned stay below 8.3's targets;
  - ~~marks are more than one band off the stand-in on several rows~~ (**C7**: refit with roster terms and the enemy
    roster's research, `STRENGTH.enemyRes`; 133 of 135 rows within one band with five overrides, 128 by the formula).
    **Review fixes** (`BALANCE.md` 26): 135 of 135 within one band, 108 in the same band, every finale row in the same
    band; overrides are deltas keyed without the card's toggles, so *Patience* and a Reserve never flip a verdict by
    falling back to the formula. ~~**the Hungry Walk's stand-in** defends only its own structures, so it loses the
    brood 0 of 6~~ (**review fixes**: a squad of yours starts at the brood, `BATTLES.walk.escort`, and the purge builds
    at part pace: Standard 6.0, Hard 3.0). Was: Probed again in the completeness pass: the Guard's first wave kills the Hive Heart about 40 s after
    5:50 while the casual stand-in's 40 units stand at home; with one pre-placed Breaker or none it still falls (6:08,
    7:57), and orders given to the stand-in from the script (stand at the brood until the first attack has passed)
    only delay it to 6:43, as the computer calls its army home. Chalk Sound and Gall Barrow at support 1 on Standard do not move with bank or cut (0 and 5 of 6);
  - **Standard's target misses** (C7 review fixes, `BALANCE.md` 26): Hushwater 4.0 (wants 4.5), Gall Barrow at
    one relay 5.0 (wants at most 4), ~~Chalk Sound at one relay 0.0 (wants 2.5)~~, Amberdeep with *Patience* 2.4 (wants
    2.5). None moves with bank or cut (searched). **C8's look at their kits** (`BALANCE.md` 27, 12.3 #44): Chalk Sound
    at one relay is 3.0 with the computer's production share 31 % (`TUNE2.chalk.standard.s[1]`; the Heliostat was not
    the cause: without it, or with a later unfold, still 0 of 6; its card's marks by an override). Gall Barrow at one
    relay stays 5 of 6 with no towers, a larger bank or more production: your bought Breakers decide it. The three
    left stay recorded;
  - ~~**charter_breaking never reaches the Breaking on Standard and Hard**~~ (**decided in C8**, 12.3 #39: the
    Charter road's gate is proof 4 on Easy and 3 on Standard and Hard, `RULES.breaking.charter`; it now reaches the
    Breaking on every level, played and forced, `BALANCE.md` 27);
  - **Easy battles a commander who gives no orders can win** (C7 review fixes, `odds --passive`): the Hungry Walk
    (your squad and Burl's brood beat the purge) and Brine Ladder with the Detachment joining, 3 of 3 each. The gate
    allows it on Easy outside the finales. **Accepted in C8** (12.3 #43): Easy forgives;
  - **Campaign length on Hard** (8.2: Charter, Measure and Breaking finish in 13-22 turns): on Hard the played policies
    finish in 10-11 turns (charter 11, measure 10, breaking 11; `BALANCE.md` 25), because Act III and the
    finale open at the end of turn 8 (12.3 #36 (b)) and a policy takes its finale as soon as its ending's gate holds.
    **Accepted in C8** (12.3 #42): 8.2 now states the measured 10-11 turns and why;
  - *Patience* dies in most battles she flies on Standard (the stand-in sends her in with the first attack). **C8**
    (12.3 #41): her risk line now states the measured loss chance (`PATIENCE_LOSS`, "lost in about 6 of 10 battles like
    this"), and its level follows that number; the hull bands are unchanged. The stand-in's use of her is still the
    first attack's;
  - ~~the Detachment's position is simplified to the system you gained last~~ (**done in C6**: a token you march,
    5.8); the Take and Raid bands come from `buildBattle` with the militia kit;
  - ~~the magazine refit gives +200 flux (the Dockbarge has no energy to fill)~~ (**fixed 2026-12-28**: the refit card
    and `CHAPTER2.md` 5.6 now say so, "Her battles start with 200 extra flux.", not full energy);
  - ~~the `crown` map is Four Winds until C5~~ (**done in C5**: The Blind Crown, campaign-only; both Governors on
    the Sink; Shardmere keeps Four Winds alone);
  - ~~`campaignsim2` has no `odds`, cache, `--emit` or `LEVEL_DOC` yet~~ (**C7**: `odds`, `--cache`, `--emit`,
    `--doc`/`LEVEL_DOC2`, `tune`, `fit`; the 12-row `smoke` subset of 8.3 item 8 since the completeness pass); its stand-in does not use Recon; it
    marches the Detachment next to the route's next target (or the Crown) and takes a weak system from turn 7 (C6),
    but never raids or rests;
  - ~~**How to play** has nothing on the Detachment, requests or the `crown` finale yet~~ (**done in C8**: a
    "Chapter 2: The Deep Draw" section, and "Campaign difficulty" covers Chapter 2's levels);
  - ~~all Chapter 2 text is a `[C3]` placeholder~~: written in C3 (`ch2/story.js`, checked by `campaign2-story`);
  - ~~the Workshop sheet's six-row cap~~ (10.4): **done in C4** (done rows fold, the list scrolls past six).
- **Chapter 2 after C3** (`CHAPTER2.md` 11.6), for C4 (**all done in C4**: the launch merges the briefing, debrief and radio; the Proving runs its table; every sheet reads `ch2/story.js`):
  - `buildBattle` sets `scenario.client.chapter: 2` and `client.ending` (so `play.js` picks Chapter 2's shell:
    speakers with Hale's title by legacy, `BANKS2`, `createTips2`); the launch must add the briefing from
    `briefingFor2`, the debrief from `debriefFor2` and the radio from `scriptFor2` (`buildBattle` leaves
    `client.script` empty, as Chapter 1's flow merges its scripts);
  - the Proving must run with `new TutorialUI({ table: PROVING })`, as `#debug`'s `window.__rift.proving()` does
    (its e2e steps play steps 0-4 by mouse and by touch on a phone through that hook; the debrief and the iPad and
    portrait layouts were not looked at yet);
  - the recap, picker, Hearing card, Workshop and Endings sheets read their words from `ch2/story.js`
    (`RECAP_C1`, `recapLines`, `CANON_TEXT`, `PICKER2`, `HEARING`, `WORKSHOP_TEXT2`, `WORKSHOP_UI2`, `ENDINGS2`,
    `endingsLines2`, `DECISION2`, `epiloguePanels2`, `hookCard`, `HEADER2`, `VOICES2`), and so do the debrief's
    cards and lines: the light-or-dark card (`relayCard2`, trust lines only once a voice has spoken), the Ledger
    (`LEDGER2`, which shows the Survey Zero stamp), the Compact offers (`COMPACT2`), Patience's refit (`REFIT2`),
    Penn's Recon line (`reconLine2`) and every rules event's result line (`resultLine2`; `NO_RESULT2` names the
    kinds whose words live elsewhere);
  - a report may carry `also: ['burl' | 'orune']`: a voice whose first beat another beat displaced still speaks in that
    report (rare; no policy route meets it), so the report shows that beat's lines after its own beat;
  - the director's `met` set is saved in its snapshot (only when not empty, so Chapter 1's snapshots keep their
    shape) and restored with the battle; `resultOf`'s `seen` is C4's work above;
  - `TIPS2` is written for the commander's Forge side; Chapter 2 never seats you as another faction, so no
    per-faction variants exist.

- **H1: computers never lie low** (`AUTOMATION.md` 4.5, first version, to keep balance measurement clean). Normal
  and Hard lying low (an ambush picket on the lane before an attack, a Lumen Lancer line resting its shields) is the
  natural next step; it needs its own gate (every computer-only Deep Tier hash changes then). Re-check then that the
  Grafter (Thornkin's detector caster, reach 3) cannot lie low while the Fitter and Cantor can (H1 review note), and
  draw the detection ring below first.
- **H1: a Defend base adds its support caster only when the lab stands** (Armory, Mutation Pool, Archive): Defend
  never builds a lab, so a seat without one gets the tower at once and the caster later. The computer and a Full
  base build the lab (the computer when it is the one missing requirement, a Full base always).
- **H1: an ambush inside the base area at 0:05** (the first version of `lielab.mjs`: 12 supply lying low 11 tiles
  from the main building, beyond its 8-tile detection, before the computer has an army): the computer kept placing
  its producer and tower inside the pickets' reach (Lumen warp-ins died while warping) and trained units one by one
  into them. The rally now moves inside the main building's detection while an ambush is remembered and the army
  walks onto the spot once it has 8 supply, but structure placement still ignores ambush points. Not a gate (no
  player has 12 supply at 0:05); a candidate: keep new structures out of 9 tiles of a remembered ambush point. The
  review's push variant of the lab showed the same at an expansion: Normal Thornkin on Ashen Crossing seed 2 sent a
  worker to found its expansion under a hidden picket for 15 minutes (each one shot, the ambush renewed; its army
  hunted once and came back), while its main base had its tower and Grafters. Not a loss (the base stood); the same
  candidate fix covers it.
- **H1: the computer can be baited, a little** (`lielab.mjs --bait`, review note 8: one hidden Rifleman, Spitter or
  Lancer 30 % down the lane fires a shot every 40 s). Normal was ambushed 9 times in 36 games of 15 minutes and
  answered all 9; its army walked out at most once per game (at most 21 tiles from home), and no bait was still lying
  low at 15:00. No repeated pull was seen; re-measure when computers lie low (`BALANCE.md` 19.1).
- **H1, found by the lab (older than H1): "Not enough supply" errors from the computer** after an enemy destroys a
  supply structure and its used supply passes the new cap (the worker or unit training is tried every think). It is
  harmless (refused commands) and also possible in Classic, so it was left alone to keep every hash.
- ~~**H1: detection reach is told, not drawn.** The card lines say "Reveals units lying low within 9 tiles" (towers),
  8 (main buildings) and the casters' trait lines say 8, but no ring shows that reach (the range rings show weapon
  reach and sight). A faint detection ring on the Alt/Rings view for your towers, main buildings and casters would
  help a player place pickets and detectors; it needs a `ranges.js` layer and a menu entry.~~ (**fixed 2026-12-28**:
  `ranges.js` `detectTiles` and the `detect` layer; `render.js` draws a faint dashed lilac union round your own
  selected towers, main buildings and casters, all of them with Alt or Rings; pause menu "Detection rings", Deep Tier
  only; `DESIGN.md` Range rings, `AUTOMATION.md` 4.4)
- **Client-ui backlog fixes, from their review (2026-12-28).** Fixed: ~~`descFor` listed research the seat already
  has (a Workshop item, `res`, never in your roster) and units it fields on loan (Quillfen's Jackrigs) under "Not in
  this battle"~~ (research done counts as in the battle; a locked unit the seat fields is in neither list); ~~a tier-3
  hall kept its own list beside the split ("builds Dockbarges" and "Not in this battle: the Dockbarge")~~
  (`DESC_ROSTER`'s plain line, then "In this battle: ...", Weapons and Armor III included); ~~the detection layer's
  rules had no test and no selection cap~~ (`ranges.js` `detectRings`, Node-tested against `veil.js` `detectedBy`;
  none for a selection past `SIGHT_MAX`); ~~a ringless entity delayed the next tower's hover ring by 100 ms~~; ~~phone
  seat rows clipped a guest's computer levels, factions and the "(you)" / host star, and kept their option texts
  after a rotation~~ (`main.js` `aiSpan`, `factionSpan`, `youSpan`, a `matchMedia` redraw); ~~the pause menu pushed
  Save and exit off a landscape phone in a campaign battle, and overflowed 1366x768 by 1 px in Deep Tier~~
  (Detection rings under Sight rings, row 7); ~~How to play's blank line under a unit's name, three-line costs and
  touching Where / Needs cells at 390 px~~. Left (notes and design calls):
  - Alt shows only your own detection rings, though detection is shared by the team: a spot an ally's tower covers
    looks undetected. Allied rings (in the ally colour) in the Alt view would tell the truth; `detectRings` is the
    one place to change.
  - The layer is on by default in every Deep Tier game, Chapter 2 and games against computers included, where
    nothing ever lies low (computers never do). Limiting it to games with a human opponent, or off by default in
    Chapter 2, is a design call. On light sand the lilac dash has low contrast.
  - With Range rings Off the detection rings draw nothing while their switch still shows On (the switch's tooltip
    now says so).
  - An enemy structure's card follows its owner's roster, so in Chapter 2 it tells what the enemy may field (the
    briefing's Fields line already shows part of it). Units and research share one list, and "once an Armory
    stands" is dropped from it; at 1024 px the card's two-line clamp cuts a long Armory text (the tooltip keeps it).
    A loaned unit's type comes back under "Not in this battle" once the last one is lost.
  - `game.js` `researchBlock` checks the roster before "Already researched", so a Workshop research button says "Not
    available in this battle" for research the seat has (older; a sim change, left alone).
  - The ⚔ glyph on How to play reads as a thin X at 28 px.
- **H1: the Rift Pulse shows no dot for a unit lying low** (`pulseDots` asks `hiddenFrom`). If players expect the
  pulse to reveal everything, make it a timed detection instead (it would then be the "timed reveal" of 4.3, still
  design-only).

- **Siege use, M7 review: Hard Thornkin under half over seeds 1-48** (`BALANCE.md` 18.2; the review asked for the
  gate to be read over seeds 1-48): Hard Thornkin trained a Sower in 6 of 16 seat-games over 14 minutes that saw 2
  enemy towers (seeds 1-24 4 of 9, so the gate's own seeds miss too); Forge 11 of 14, Lumen 6 of 11, every Normal
  row met. Most misses are games Thornkin won within 2 minutes of seeing the second tower; the others are the Bone
  Pit's queue (the Sower waits behind Thrashers and Spitters) and the Rootmaw, which goes first at the same Bone Pit
  and wins the tie with the first Sower. Candidate, to be measured with the Hard gate runs: when both are wanted,
  the first Sower before the Rootmaw (it is cheaper and is what the towers call for), or a Sower jumping the Bone
  Pit's queue once 2 towers are seen.
- **Normal's Flare is rare** (`BALANCE.md` 18.2): 6 of the 38 Normal Lumen seat-games over 14 minutes (seeds 1-48)
  that trained a Gloriole flared. Normal's rule is 300 light value within reach with no approach; Hard's approach
  (`flareStep`) took Hard from 6 casts in 4 games to 25 in 15. Giving Normal a milder approach is a balance change
  to measure with the Normal gate runs (the one-sided pinnacle gate is at 74 %).

- **Siege use, M7 completeness pass** (`BALANCE.md` 18.1): a second sample (seeds 25-48) put Normal Lumen (5 of 11
  over seeds 1-48) and Hard Thornkin (5 of 13) under half. Fixed with three Deep Tier-only rules (the first siege
  unit ahead of the line units once 2 towers are seen; the tier-3 structure without the bank rule then; the tier-3
  structure and the pinnacle's producer on their own placement timer, see the Classic item below): met on seeds 1-24
  for every row, and over seeds 1-48 for every row but Hard Thornkin (6 of 13; each miss a seat whose towers were
  already gone, at full supply, without a base or in a game ending a minute later). A literal reading ("has ever
  seen", not "sees standing") would ask the computer for siege units with no tower left to break; not done.
- **Classic: a structure whose placement keeps failing holds back every other structure** (found in the M7
  completeness pass; `ai.js` `build()`, `m.pfail`). A tower with no room near a base fails on every look and sets the
  3 s hold each time, so the computer banks ore for minutes without building (Normal Lumen, Kettle Yard seed 3: 2,085
  ore at 12:00). Deep Tier's tier-3 structure and pinnacle producer have their own timer since then; ordinary
  structures keep the shared one, because changing it changes Classic games (their hashes are a gate). Fix with the
  next change that may re-record Classic: a per-type hold, or skip a tower whose placement failed for a minute.
- **The Gloriole is the least trained pinnacle** (`BALANCE.md` 18, 18.1: Normal 38 of 136 Lumen seat-games reaching 14
  minutes over seeds 1-48, Hard 54 of 112; Dockbarge 67/131 and 122/159). `trainArmy` drops a candidate whose flux is
  short and trains other units with it ("flux is the bottleneck"), so the 350-flux Gloriole waits behind Lumen's
  flux-hungry line; it is never saved for, as ore is. Also not built: `ADVANCED.md` 7.1's "Gloriole scales with enemy
  air value". The pinnacle already goes first whenever the per-supply rule wants one, so a weight scale would change
  nothing; an earlier Gloriole against flyers, or saving flux for it, is a balance change for a later pass (the
  one-sided pinnacle gate is at 72-74 %, gate 75 %).
- **`deep-roster.test.js` picks its 12 games by a fixed rule (M7 review; it was 12 games picked by hand):** for each
  faction pairing the first 4 Hard vs Hard games of the seeds 1-24 gate run lasting 14 minutes or more, in the order
  seed, map, seat; `node scripts/rosterpick.mjs <log>` regenerates the list after an intended change to Hard's play.
  It is still a recording (the gate's reading is "Hard can and does train and use every unit"); the adoption rates
  over the whole run are in `BALANCE.md` 18.2.
- **Siege use: the M7 gate is met** (`BALANCE.md` 18): in seat-games over 14 minutes that saw 2 or more enemy
  towers, Hard trained a siege unit in 4 of 6 (Forge), 4 of 6 (Lumen) and 3 of 5 (Thornkin) and fired it in 4 of 4,
  3 of 4 and 2 of 3; Normal in 1 of 2, 4 of 8 and 1 of 2, fired 1 of 1, 3 of 4 and 1 of 1. The samples are small
  (few computer games last 14 minutes with two towers seen); no weight was changed for it (Hard's `siegeLate` is
  skipped once it has seen 2 towers, M7). Siege stays at 0-1 % of army value. Earlier record:
- **Siege plays a small part in computer games (M6): decided for M7, with a gate (M6 review).** Normal and Hard
  train their siege unit in 13-67 % of the seat-games that reach 12 minutes (per pairing), at 0-2 % of army value
  from 6:00 (`BALANCE.md` 17, 17.2), and Hard Thornkin lands few pods. It needs tier 3, most games end before it
  matters, and the mix gives it weight 30 for one unit (three after seeing 2 towers or a failed attack). The M6
  review asked for a number that gates it; it goes into M7's row (`ADVANCED.md` 11.3), measured with `aimatch`'s
  siege table, because M7's pinnacles compete for the same late-game supply and flux: **in seat-games over 14
  minutes in which the seat has seen 2 or more enemy towers, a siege unit is trained in at least half (Normal and
  Hard, every faction), and it fires (shells or pods landed, or unfoldings) in at least half of those.** Tune the
  weight (or a "first siege unit ahead" rule like Full's `fullFirst`) with `aimatch`, never by hand. A Full base
  never trains the Heliostat (nothing on a governed base would unfold it).
- **The computer's Heliostat inside a seen tower's reach: done in M7.** `helioView` also returns a seen, finished
  enemy tower whose reach covers the walker, and `helioMode` walks it out of that reach (plus 1.5 tiles) before it
  unfolds. Measured with the new `siegelab.mjs helio` (3 Heliostats and 4 Wardens attack-moving at a structure behind
  a guarded tower, seeds 1-6, Normal and Hard): unfoldings inside a tower's reach 18 of 300 on the M6 code, 0 of 300
  now. Earlier record:
- **The computer's Heliostat unfolds at any seen structure in reach, even inside a tower's reach (M6 review).**
  `helioMode` counts only armed units as "too near"; a seen enemy tower whose reach covers the walker does not stop
  it unfolding there (`ADVANCED.md` 7.2 says "behind the line"). Since the M6 review the folded walker no longer
  walks up to towers by itself, so this happens only when the army's attack-move leads it into a tower's reach.
  Fix with the M7 siege work above (treat a covering seen tower like an enemy within `HELIO_SAFE`), measured.
- **Normal: the siege unit's weight counts for its producer before the unit can be made (M6).** Once tier 3 is
  open, the Breaker's weight 30 adds to the Foundry's in the producer choice, so a Forge Normal may build its
  Foundry where it built an Airstrip (the recorded Normal game in `ai-micro.test.js`, 8:11). Measured as part of the
  Normal gate (`BALANCE.md` 17), not changed.
- **Hard's dodge rate (M6, `scripts/siegelab.mjs dodge`).** Against three Breakers, Hard's dodging moves 10 % of the
  Riflemen, 7 % of the Spitters and 37 % of the Lancers under a marker out before it lands (the half cap and a
  12-21 tick reaction against a 1.25 s flight; slow units barely clear a 1.25-tile blast) and halves the damage taken
  in 12 s; Fast Fuses (0.75 s) is never dodged, as designed (7.2).

- **Normal: Glass Verge Thornkin-Lumen (M5): done in M6** without a rule change: 42 % over seeds 1-48 (gate met by
  2 points; the Sower and the Heliostat moved it, `BALANCE.md` 17). Earlier record: 3 points over the per-cell gate
  in M5. 36 % over seeds 1-48, 13 points
  further from 50 % than Classic's 51 % (gate 10; M4 42 %). Without the Carillon the same games give 42 %; on Tallow
  Drift the same pairing goes the other way with the Carillon (72 % against 66 % without). One Carillon per 15 supply
  of light melee brings both back but Normal then trains none, which fails the Carillon gate (`BALANCE.md` 15). Look
  at it with the M6 retune (the Sower and the Heliostat change Thornkin-Lumen), and at why a Normal Carillon helps on
  a 96x96 map and hurts on a 64x64 one (where Normal's army meets the Skitters, its walk speed 2.8).
- **Utility units and casters under "counts only where it has work": the M7 gate is met** (`test/deep-roster.test.js`):
  in 12 fixed Hard vs Hard games (each faction in 8) every faction's Hard trains its pinnacle, its siege unit and its
  caster where the aimed spell has a target, casts that spell, uses its pinnacle power and unfolds its Heliostats;
  a utility unit is required only where the opponent fielded what it answers (flyers for the Jackrig and the
  Burrback, light melee units for the Carillon).
  The adoption in the gate runs is still low, though the M7 review made the first utility unit go ahead of the line
  units once it has work (Hard: Jackrig against Lumen in 14 of 132 seat-games reaching 10 minutes, from 2; Burrback
  against Forge 33 of 114, from 5; `BALANCE.md` 18.2). Earlier record:
- **The computer barely fields the utility units (M5 review).** Normal: 0-1 % of army value in every pairing; Hard vs
  Hard: a Jackrig in 1 of 125 Forge games, a Burrback in 3 of 58, no Carillon. They are trained only against what
  they answer (`ai.js` `UTIL`), so M7's `ai.test` gate ("each Hard faction trains every new unit at least once in 8
  games") must count a utility unit only in pairings where it has work, as for casters (`ADVANCED.md` 7.1). No level
  uses the Burrback's ground role (slowing Lancers and Walkers so melee units catch them): the Hard version cost Hard
  Thornkin 50-70 points against Forge (`BALANCE.md` 15). M6 measured the same rule for Normal (one per 3 supply of
  enemy ground units with 6 tiles of reach): Forge-Thornkin 88 % and Thornkin-Lumen 22 % (from 56 and 53 %), so it
  was not adopted (`BALANCE.md` 17).
  Optionally measure leaving Wardens out of the Carillon's work (`foeSwarm`) for the Lumen mirror (1 Carillon loses
  to 3 Wardens at equal cost; 2 beat 5).
- **Defend and the Jackrig (M5 review): done in A4.** A Defend or Full base never puts a Jackrig on guard (its guard
  order is stopped); it stands at the hub, a strayed idle one walks back, and the sim's own automatic anchoring
  answers flyers (`full.test.js`). Not done: an anchored Jackrig stays anchored after the flyers leave (the sim's
  rule for an idle Jackrig), and a Jackrig never leaves on an Attack wave or with Reinforce (A4 review: Reinforce gave
  it away, so the base lost its anti-air).
- **Art (M5 review notes, done):** the anchored Jackrig keeps its planted legs and turns only the drum; the Burrback
  is a brown seed husk with a team saddle band and big pale burrs (it read as a ladybird); the Carillon's three bells
  are bigger with dark mouths, hung outside the dome. Re-check them at phone zoom with the M6 shots.
- **Hard and the Carillon.** Hard trains a Carillon only against light melee units (as Normal), and Hard Thornkin
  trains no Skitters, so Hard Lumen never fields one against Hard Thornkin; it does against Normal Thornkin and in the
  Lumen mirror. If Hard Thornkin's mix gains Skitters (M6 retune), re-check the Hard Thornkin-Lumen cells.
- **Performance: the clash gate is still not met after the M7 review** (`TEST_PLAN.md` "M7 review fixes",
  `BALANCE.md` 18.2). `separate()` now skips, from typed arrays, every pair that cannot touch (same pairs pushed in
  the same order; every hash identical) and the clash is 17-31 % faster in absolute terms, Classic and Deep Tier
  alike, so the relative gate barely moves: the gate's reading (200 ticks, 3 runs after one warm-up run) +15 %
  median, 5 runs +21 to +31 %, 600 ticks +17 to +28 % (gate 15 %). Over 600 ticks the pinnacles cost 4-14 points
  over the M6 roster (the capitals keep more units alive in the crowd). What is left: the units phase (steering,
  target searches) now takes about half the step and separation 41 %; a Deep Tier crowd has more units alive at
  the end. Next candidates: a cheaper `mobility()`/`nudge()` pair in `separate()`, target searches that reuse the
  last tick's target in a crowd, or a gate read on the 600-tick window with a fixed roster. Until it is met the Tech
  control keeps "Deep Tier (preview)" and decision 10 waits. Earlier record:
- **Performance: the clash gate is not met on a quiet host (M7 completeness pass, `TEST_PLAN.md`).** The weighted
  roster with the pinnacles is +21 % by the gate's 3-run reading (rounds +19, +27, +21 %; a first set +51, +25,
  +31 %) and +16 % at steady state (`--runs 7`: +16, +19, +13 %), gate 15 %; the M6 roster +15 % in the same rounds.
  The 3-run reading mostly measures V8 warm-up, which is longer for the Deep Tier code paths; the gate's method
  should move to the steady-state reading (`--runs 7`, median) or count only runs after the first two. Either way
  the clash needs a few per cent: `separate()` in the dense crowd (more units alive, since the tougher units die
  later) is the place to look. Until it is met the Tech control keeps "Deep Tier (preview)", and decision 10 waits.
- **Performance: the clash gate's method is adopted (M7).** The gate's runs are now `stress.mjs --no-prof --runs 3
  --roster deep --casters 2 --utility 3 --siege 3 --pinn 2` (the weighted roster: the Classic army plus the
  computer's Deep Tier units at their real counts, the pinnacles within the limit, 1 per seat on 8 players; since
  the M7 review each power fires whenever it is ready and has a target, in `pinnTick`: "every 3 s" was the check's
  period, and the old check hardly ever found a target) against `--roster classic`, interleaved, three rounds, read on the median run of each round
  (the first run of a set is a V8 warm-up and is about 1.5 times the others; it is not read), and `npm run shots
  game8-classic` for the renderer. M7: +8, +14 and +18 % (median +14 %, gate 15 %); the M6 weighted roster +11 to
  +19 % in the same rounds, so the pinnacles add nothing measurable (`TEST_PLAN.md` "M7 results"; corrected by
  the M7 review: true only for 200-tick windows, over 600 ticks they add 4-14 points). Since the M7 review
  `stress.mjs` leaves out one warm-up run (`--warmup`) and prints the runs in order. Close to the gate:
  separation (below) is still the place to look if a later roster misses it.
- **Performance, M6:** the forced clash with the M6 weighted roster (`stress.mjs --roster deep --casters 2 --utility
  3 --siege 3`) is +12 to +19 % over Classic, M5's weighted roster +14 to +18 % in the same rounds (siege adds 0-5 %,
  within noise); 8 Hard computers +5 % (`TEST_PLAN.md` "M6 results"). The items below stand for M7.
- **Performance: the forced clash with the M5 weighted roster** (`stress.mjs --roster deep --casters 2 --utility 3`)
  is +18 to +25 % over Classic (gate 15 %; M4's weighted roster +12 to +20 % in the same rounds, so the utility units
  add 2-9 %); the sim's per-tick counters rise 7 %, the type objects keep the Classic hidden classes, and Classic is
  unchanged (`TEST_PLAN.md` "M5 results"). Part of the item below: look at `separate()` in dense crowds (and around
  anchored units, mobility 0 in an attack-moving crowd) before M6 adds siege. Completeness pass (`TEST_PLAN.md`): with
  5 runs per round the M5 weighted roster is +9 to +25 % (median about +18 %), within noise of M4's weighted run, and
  its first run in a process is always about twice as slow as the rest (V8 recompiles `separate()`/`mobility()`
  while anchored units first appear); the gate's method should say whether that warm-up run counts.
- **Hard vs Hard: 3 of 18 cells outside 30-70 % after the M7 review** (`BALANCE.md` 18.2; gate 5): Tallow Drift
  Forge-Lumen 77 % (as in M4-M6; its games end near 9:20, before any pinnacle), Glass Verge Thornkin-Lumen 75 % (as
  since the M6 completeness pass) and Ember Basin Thornkin-Lumen 29 % (31 % before, one game); Kettle Yard Forge-Lumen
  69 % and Ashen Crossing Thornkin-Lumen 70 % sit on the edge; Tallow Drift Thornkin-Lumen 46 %. Earlier, after M7
  (`BALANCE.md` 18): 2 of 18. No measured fix was found for
  the two (M7 changed no Hard rule for them: the pinnacles come after most of these games are decided). Earlier record:
- **Hard vs Hard: the named small-map cells are back inside 30-70 % (M6 completeness pass, `BALANCE.md` 17.1).**
  Hard Thornkin now keeps its spacing near an enemy Cantor (the Thornkin doctrine's `spreadCast`: it spreads like
  against splash while a caster whose aimed spell hurts an area could reach it, never in answer to the cast itself)
  and does not walk out of a fight to regenerate while Seared. Tallow Drift Thornkin-Lumen 25 → 44 %; all five named
  cells inside (Tallow Drift Forge-Thornkin 30 %, Pale Ford 38 and 35 %, Ember Basin Thornkin-Lumen 31 %); 3 of 18
  cells outside (Kettle Yard 71 % and Tallow Drift 77 % Forge-Lumen, as before, and **Glass Verge Thornkin-Lumen
  75 %**, from 63 %: the one cell the rule pushed out; Thornkin-Lumen over all six maps 52 %). Look at Glass Verge
  with M7. Earlier record:
- **Hard vs Hard: one small-map cell left (M6).** M6 took the M4 option of a Hard cast spacing (one aimed cast per
  seat every 3 s; 2 s left 4 of the 9 small-map cells outside) and lowered Hard's cast-share gate to 45 % (it casts
  47 %): 3 of 18 cells outside 30-70 % (gate 5), and of the named small-map Hard Thornkin cells only **Tallow Drift
  Thornkin-Lumen is still outside (25 %, from 10 %)** (`BALANCE.md` 17). The other two cells outside are Forge-Lumen
  (Kettle Yard 71 %, Tallow Drift 75 %), as in M4-M5. Hard's Thornkin, Forge and Lumen beat each other in a circle on
  Tallow Drift, so one faction number moves two cells in opposite directions; a pairing rule (what Hard Thornkin
  trains against Lumen) is the next candidate. Earlier record:
- **Casters: Hard vs Hard is one cell over the gate (6 of 18 outside 30-70 %, gate 5); the small-map cells are the
  named gate item of the M5/M6 retune.** M5 left every Hard vs Hard cell as it was (Hard trains no utility unit in
  those games) and measured two more candidates on Tallow Drift, Pale Ford and Ember Basin (`BALANCE.md` 15): Hard
  Thornkin Burrbacks against kiting armies (Forge-Thornkin 77 and 90 %, from 23 and 23; Thornkin-Lumen 6 and 12 %,
  from 10 and 27) and a 6 s Seared (12, 27, 23 %: no change). Hard Thornkin is too strong against Forge and too weak
  against Lumen on the same maps, and Normal's Tallow Drift Thornkin-Lumen leans the other way (69 %), so one
  Thornkin or Shatter Tone number cannot fix it. The M5 completeness pass measured the last two candidates
  (`BALANCE.md` 15.1): Hard Thornkin focusing Cantors from range (Thornkin-Lumen 10 and 19 % on Tallow Drift and Pale
  Ford, worse) and a Hard cast spacing of 1 s (no cell moves, share 62 %) or 2 s (4 of the 9 small-map cells outside,
  so 4 of 18, but Hard's aimed casts 54 %, under the 60 % gate). **Left for M6**, still with the M4 choice open for the
  user: a 2 s spacing with the cast-share gate lowered to about 50 %. Earlier record:
  The M4 review fixed a bug that cancelled Hard's casts and sent its casters into the fight (`BALANCE.md` 14.2). With
  the casts landing, Hard Lumen's Shatter Tone beats Hard Thornkin on the small maps: Tallow Drift Thornkin-Lumen
  10 %, Pale Ford 27 %, Ember Basin 23 %, Kettle Yard 38 % (M3: 50, 46, 53, 46 %); Tallow Drift and Pale Ford
  Forge-Thornkin 23 % and Tallow Drift Forge-Lumen 81 % stay outside as before. A Hard cast spacing (one cast per
  seat every 3 or 6 s) brings most small-map cells back but drops Hard's cast share under its 60 % gate (49 and 38 %).
  **Named gate item for the M5/M6 retune:** the small-map Hard Thornkin cells (Tallow Drift and Pale Ford against
  both factions, Ember Basin against Lumen) back inside 30-70 %, measured with `aimatch --all hard --mixed --maps two
  --seeds 1-24 --tech deep`. Candidates: a Hard cast spacing with a lower cast-share gate, Shatter Tone's damage or
  duration (Normal's Thornkin-Lumen is 46 %, so it has a little room), Hard Thornkin focusing Cantors from range,
  Seared Spitters' pull-back rule (tried in the completeness pass: no gain).
- **Performance: the forced clash with the Deep Tier roster is over its gate (gate 15 %).** M4 review: +18 to +24 %
  with every type in turn, +12 to +19 % (median +15 %) with the roster weighted like the computer's mix
  (`--casters 2`), Classic within noise (`TEST_PLAN.md` "M4 review"). M4 measured +38 %; most
  of it was V8, not the game: the three casters' `u()` literals listed their fields in an order no Classic unit uses,
  which gave `TYPES` three more hidden classes and made the type reads in `separate()` and `acquire()` megamorphic.
  The completeness pass put them in their faction's order (now guarded by `data.test.js`; `DESIGN.md` 2.4), which
  brought the clash to 2.07-2.19 against 1.76-1.88 ms per tick (`TEST_PLAN.md` "M4 completeness pass"). What is
  left is the crowd: `stress.mjs --roster deep` cycles every trainable type, so one army unit in five is a caster
  (about 20 per seat; play has at most 2), casters are cheap in supply and heal, and the window holds 617 → 260 units
  against 575 → 225; per unit alive the tick costs about 8 % more. Real games are inside their gates (8 Hard
  computers +3 to +5 %, Classic before and after within noise). Before M7's full-roster gate, weight the stress
  roster like the computer's mix (casters, pinnacles and siege at their real counts) and look at separation's cost in
  dense crowds.
  The `game8` shots scene is +30 % for the same reason (it spawns two of every unit type, so 16 more units; with a
  Classic unit in each caster's place it costs the same). Since the M4 review the gallery has `game8-classic` (the
  same scene with the Classic roster) and `stress.mjs --roster deep --casters 2` is the weighted run (the Classic
  army plus the computer's at most 2 casters per seat, casting every 20 ticks); `TEST_PLAN.md` "M4 review" has both.
  Make those the gate's runs at M7, with the pinnacles and siege units at their real counts too.
- **Casters: the computer's caster count is coarse.** 7.1 asks for about one caster per 8 army supply, at most 3,
  scaled by the enemy's mix. M4 trains one per 10 army supply, at most 2, scaled by `casterUse` in `ai.js` (the share
  of the enemy's army the aimed spell works on; under 20 % none, under 50 % one). Hard reads it strictly (2+ armour
  or machines for Rotsap, aimed spells only, none before an enemy army), Normal coarsely (the armoured tag, Weld's
  work, one caster before it sees an army): the strict rule broke Normal's Thornkin-Lumen balance (65 %), the coarse
  one Hard's (26 %). A finer scale (by value, by what the army fights right now) can follow with the M6/M7 mixes.
- **Casters: Hard does not dodge status spells** (by design, `ADVANCED.md` 7.2). Since M6 it dodges delayed hits and
  brambles (the `dodge` tune key, Hard 1; `ai.js` `dodge`).
- **Casters: detection auras**: done in H1 (Survey Lamp, Scent Fronds, True Pitch; 8 tiles; `src/sim/veil.js`).
- **Casters: Defend never trains them.** A Defend garrison trains from the producer's army mix, which has no caster
  weight at layers `'def'`, so a garrison has no healer; a caster you leave there still runs its automatic abilities
  and aura. A4's Full trains casters (and utility units) with Normal's weights where they have work; Defend was left
  as it is so the raid lab and its numbers stand.
- **Casters: Deep Chorus is on Hard's research list only** (last, after Skysail Facets); Normal keeps one item per
  faction as in M3, so a Normal Lumen never researches it. Revisit when M6 adds the other unit research.
- **Casters: Normal trains weld-only Fitters against Thornkin.** Normal's coarse `casterUse` counts Weld's work, so
  against Thornkin (no blast weapon) its Fitter never casts Brace (285 of 575 games cast it, all against Lumen). The
  M4 gate is read as "each spell where it applies"; giving Normal the blast-weapon test for the Fitter needs a Normal
  balance run (the strict rule broke Normal's Thornkin-Lumen before).
- **Casters: Hard never meets a human with every caster** (the M7 gate counts a caster only where its spell has a
  target, as below). Hard trains a caster only where its spell has a target (no
  Cantor against Forge, Grafter against Lumen, Fitter against Thornkin); M7's "Hard trains every new unit" gate must
  allow for it (`ADVANCED.md` 7.1).

- **Full: no Hard unit tactics and no worker defence** (A4, deviation from `AUTOMATION.md` 5.2 "Under attack").
  Both read the units around a unit directly, which would be a map-hack on a human seat; a seen-filtered version
  could follow if Full bases lose fights they should win.
- **Full: waves need a scout.** Attack waves go only to enemy main buildings the team has seen, and a Full base never
  scouts, so a player who never looks at the enemy gets no waves (the card says "no enemy base seen yet"). By design
  (5.2); a governor scout could follow if players ask.
- **Full: supply for Reinforce.** Units sent to you take your supply; the base builds supply for its own army only,
  and a crowded base says "No room for a Habitat in the base area" (supply goes at most 3 tiles beyond the area).
- **Full: tier 3 since M6.** A Full base builds the seat's tier-3 structure (Deep Tier, after 10:00), researches
  Weapons and Armor III and trains Breakers and Sowers (never the Heliostat); capitals stay out until M7 decides
  (`AUTOMATION.md` 9 rows M6 and M7). The strength gates were re-run (`TEST_PLAN.md` "M6 results").
- **Full: the fair lab is a lab.** `scripts/fulllab.mjs fair` caps the one-base Normal by cancelling army items over
  40 supply and counts research as army value; Lumen in Deep Tier is at 101 % of Normal (gate 70-100 % overall, 99 %).
  Two readings of 8.5 (A4 review): the gate is read on the total over the three factions (per faction 97-101 %, so a
  strict per-faction reading has Lumen Deep Tier 1 point over), and the labs run 36 games per mode (6 maps x 3
  factions x 2 seeds, 12 per faction) where 8.5 says "24 seeds". Both written in `AUTOMATION.md` 8.5; the user may pick
  the stricter ones.
- **Full: Thornkin's Grafter and Burrback lose the Den to Spitters: fixed in M6.** A Full base's first caster,
  utility or siege unit its mix wants goes ahead of line units once its army has 20 supply (`ai.js` `fullFirst`); a
  Thornkin base raided by Hawks now trains a Burrback (`full.test.js`). Without the 20-supply floor the rule starved
  a raided base of Spitters (it lost its hub). Earlier record (A4 review, root-caused): Both train at the
  Spawning Den, and Normal's greedy mix rule (`ai.js` `trainArmy`: weight x (army + 10) - 100 x the unit's supply)
  never lets a weight-30 caster or utility unit beat Spitters whose weight the enemy's flyers raised to 135, at any
  army size up to the 40-supply cap. The Normal computer has the same rule but grows past 40 supply. Forge's Jackrig
  and Lumen's Cantor do appear under raids since the review (the Jackrig has its own producer, the Cantor's work is
  read from the 2-minute seen memory). A Full-only rule would be new AI; measure it with M6's roster if players ask.
- **Full: a Lumen base builds its Resonator in quiet games** although its Striders rarely get trained before the
  40-supply army is full; since the A4 review the tech producer needs the mix to want one of its units (Striders have
  weight 20 in every Lumen mix, so it still does).
- **Autonomy: the supply structure spot** is searched on a ring around the hub, away from the resources and 3 tiles
  from them; a cramped base (cliffs on three sides) can say "No room for a Habitat in the base area" while a human
  would squeeze one in. Measured fine on the 16 maps' expansions; revisit if players report it.
- **Autonomy: rally by hand.** Your rally on a governed hub wins until Autonomy is set again (5.4); the card says so,
  but there is no "give the rally back" button besides pressing Upkeep again.
- **Autonomy: depletion without another base.** 5.2 hands spare workers back idle when the target falls and no other base has room; A2 keeps them mining at the base (they still earn, and a main base adopted with more than 22 workers does not idle its extras) and hands them back only when the base is mined out. Revisit with A3 if players want the idle hand-back.
- **Autonomy: base names** come from the compass position of the building on the map ("West base", numbered when
  two share a direction). Players cannot rename a base.
- **Defend: the raid lab is scripted.** A 10-supply raid in the Normal computer's mix attack-moves onto the base
  from beyond its area (8:00-8:45, its side turned by seed); a Normal computer's own raid (with its retreat and
  focus rules) is not simulated. Since the A3 review a run counts as held only with half the base's workers and hub
  health left; the weakest pairing is Thornkin against a Lumen raid on Ember Basin (19 of 24; a Thornkin garrison
  is 12 Skitters with two Thorn Spines: a Defend base never builds tech, so it trains only what you unlocked). 11 of
  the 23 misses keep hub and workers but leave one raider standing just outside the area, which a garrison weaker
  than twice that raider does not chase. A4 re-ran it on the final code (unchanged, `TEST_PLAN.md` "A4 results"); the
  Full labs are separate (`scripts/fulllab.mjs`), so Defend was not retuned.
- **Defend: the garrison uses only unlocked units.** Without your own tech structures a Forge garrison is 12
  Riflemen and takes about 6:40 to fill from a fresh expansion (Thornkin and Lumen about 4:40); its mix only changes
  when you unlock more. A player who wants a stronger garrison builds the tech, or sets the base to Full (A4), which builds it. So a
  Forge Defend base is weak against an early raid (the tracked 5:00 lab, `BALANCE.md` 13: Forge against a Thornkin
  raid 4 of 12); How to play says Defend needs a few minutes to stand up.
- **Defend: raiders can camp the base producer** (A3 review note). When the garrison is beaten, surviving raiders
  next to the producer kill each new unit as it comes out while the base holds its funds. Ideas: while falling back
  with the producer under fire, hold up to 3 trained units in its queue and release them together, or rebuild a lost
  tower beside the hub first.
- **Defend: the seen memory's whole-map part** (the mix, structure facing) is refreshed every 5 s, so an enemy
  seen for less than that may not count towards the mix (it never adds what was not seen). Threats near a base are
  exact at every think.
- **Defend: governor cost and rare spikes.** `scripts/govload.mjs --level 2` (16 Defend bases on Cinder Saltire)
  measures the governors' own time through the phase hook: about 0.071 ms per tick after the A3 review's early return
  for a complete base (0.080 before), 6.4 % of the 8.4 reference of 8 Normal computers; the plan's gates (mean tick
  1.30 ms, +23 %) are met, and the ± 5 % rule of `ADVANCED.md` 10.3 is about a Classic game, which runs no governor
  code. 7-20 ticks in 13,200 take over 1 ms (at most 2-6 ms: a placement search, the seen-memory refresh and several
  thinks falling on one tick, or a GC pause). The run's own worst tick stays below the 8-computer reference's peak,
  but the strict additive reading of the 8.4 peak gate is not met. Further levers, if it shows in play: one walk of
  the units per tick for every due seat (the shared pass walks all entities once per due seat, about 30 % of the
  governors' time), spreading the seats' seen-memory refreshes over different ticks, caching the seen mix per
  refresh, and capping placement searches per tick. **Full (A4 completeness pass):** the same holds with 16 Full
  governors and every seat's whole patrol point budget (`govload.mjs --level mixed --patrol`): mean gate met (governors
  about 12 % and the patrol routes about 4 % of the reference measured in the same session), the load's worst tick
  below the reference run's own peak, the strict additive peak reading not met (`TEST_PLAN.md` "A4 completeness
  pass"). **Decision for the user (A4 review):** both readings are written in `AUTOMATION.md` 8.4 with the levers; in
  the review's session (host load 4.5-5) the loose reading held only within noise. `govload.mjs` now also prints the
  worst tick and the governors' worst tick in CPU time (process-wide, so GC threads count: 8-14 ms).
- **Autonomy: Upkeep's governor time** rose from 0.027 to 0.032 ms per tick for 16 bases (the per-base buckets for
  Defend in the shared pass and the hook guards); 0.5 % of the 8.4 reference.
- ~~**Autonomy: minimap pip colours** (A2 review note): the state colours (green, amber, red) can be read as team
  colours next to enemy blobs; the pip has a dark outline. A ring or diamond shape would separate state from owner.~~
  (**fixed 2026-12-28**: `hud.js` `drawMinimap` draws a state-coloured ring with a dark centre on a dark disc, not a
  filled dot; How to play and `AUTOMATION.md` 5.7 say "a ring on the minimap")
- **Autonomy: several main buildings selected** (A2 review note): the card button shows the highest level among them
  and how many are on Autonomy ("Autonomy: Upkeep (1 of 2)"); Take spare workers acts for the first one (its tooltip
  says so). A per-building choice would need a list on the sub-card.

- **Patrol: siege units and casters: done** (casters in M4, siege in M6: `auto.js` `supportStep` and `siegeFight`,
  `AUTOMATION.md` 9, the M4 and M6 rows).
- **Computer players never patrol or guard** (not needed by A1). A Hard base guard or a worker repair round could
  use it later; it would change Hard's hashes, so it needs its own gate.
- **Touch: a patrol route has no undo for one point.** A wrong tap with Queue on adds a point; the only fix is a new
  route (or Stop). A "remove last point" on the mode bar would help if players ask.
- **Patrol: a dropped first point** (the client's 30 commands per second limit) leaves the previous route open, so
  the next Shift points would extend that one if the same units still patrol it last. A refused point (budget,
  `noAuto`, no walkable tile) is handled (A1 review); a dropped one needs a point count in `add` (protocol change).
- ~~**Touch strip cross-fade:** after "Patrol to here" / "Guard …" the old tap hint stays faint under the message for
  the strip's fade (as for every strip message). Cosmetic.~~ (**fixed 2026-12-28**: `style.css` `#stripMsg` is opaque
  (`#1a2430`, was 97 %), so no strip line shows through any strip message; the 375x667 e2e step checks it)

- **The Advanced button sits in slot 6, not 7** (`ADVANCED.md` 4.0 put the tower on 6 and Advanced on 7). In slot 6,
  where the air structure was, every other Classic structure keeps its slot and key in Deep Tier, which 4.0's own
  rule ("Classic buttons never move") needs. Revisit if M5-M7 add structures to the first page.
- **The Crane Hall trains the Dockbarge since M7** and has the `producer` tag (a rally point works). The computer
  does not count a producer that trains only pinnacles towards its production structures or Full's 3 producers.
- **The computer saves for Deep Tier research** (W/A III and faction research reserve their cost, like a
  structure), and its faction research waits for its tier-3 structure (`resT3`, Normal and Hard). Without saving,
  Hard reached Weapons or Armor III in 36 % of games longer than 14 minutes; with saving but faction research as it
  opened, 49 %; now 58 % (gate 50 %). Hard on 64x64 maps is at 52 %: its games there are short. Classic research
  still only waits. Since the M3 review the saving holds back ore only while the flux is there, never more flux than
  the bank, and one item per think (it had stopped all army production while flux was short; `BALANCE.md` 10.2).
- **Normal's tier-3 structure waits for 10:00** (`t3Hubs`, `BALANCE.md` 10.1): building it with the second base
  (7:20-8:20 on 64x64 maps) moved four small-map cells by 11-19 points. Since then a Normal game decided before 10:00
  plays exactly as in Classic. Revisit with M4-M7, when tier 2.5 and tier 3 units give the structure a payoff before
  the game is decided; re-check the per-cell rules with 96 games per cell (seeds 1-48), since 48 cannot tell a real
  10-point shift from noise.
- **Normal Forge rarely researches Long Barrels** (it comes after W/A III, and most Normal games are decided by
  12-13 minutes), so a stronger Long Barrels changed nothing measurable. Fine for a preview; look at it with M4's
  Forge units.
- **Unit research bought early is measured only as a variant** (M3 review, `BALANCE.md` 10.2). Long Barrels,
  Afterburners, Wing Membranes and Resonant Shields need no tier 3, but the computer buys them only after its tier-3
  structure (10:00 or later for Normal), so the gates see them late. With Normal buying them first (Long Barrels done
  at about 5:42, Resonant Shields 5:53) the side that bought early usually lost ground (Forge-Thornkin 58 → 50 %,
  Thornkin-Lumen 55 → 59 %; five cells outside 35-65 %): a money trap at 5 minutes, not an exploit. How to play says
  so. Re-run the variant with M4-M5 content, and make the items `tier: 3` if early research ever wins games.
- **Hard's Weapons or Armor III adoption is thin** (the M3 gate asks 50 % of games over 14 minutes; Hard is at
  55-60 %, near 52 % on 64x64 maps, and about 40 % of games over 12 minutes). Check it again with M4, when casters
  compete for Hard's money.
- **Normal's tier-3 structure is paid for near the deciding fight on 64x64 maps** (engine review: sites at
  10:02-10:13, finished about 11:05, games decided 10:51-11:47), so it rarely pays off there yet. Revisit with the
  tier-3 units of M6-M7 (the `t3Hubs` entry above).
- **The default skirmish opponent is Easy, which plays Classic** even when Tech is Deep Tier ("Easy plays Classic"
  is shown beside it). Consider defaulting the computer rows to Normal when Deep Tier is chosen (a lobby default,
  with decision 10: `ADVANCED.md` 12.2 records the M7 evaluation; the default was not switched).
- **Names for the decision 8 pass:** Afterburners (echoes StarCraft II's "Ignite Afterburners"; "Thrust Vanes" would
  avoid it) and Carapace I-III (`ADVANCED.md` 13, M3 review).
- ~~**How to play on a 390 px phone** scrolls sideways: the older unit table is 589 px wide, and the research tables
  keep an empty icon column on the Weapons and Armor rows.~~ (**fixed 2026-12-28**: each reference table sits in an
  `overflow-x: auto` box, and under 600 px the tables use smaller type, a 28 px icon column and say a unit's Supply and
  Range under its name; Weapons and Armor rows show the card's ⚔ and ⛨; the page is 390 px wide at 390, checked by an
  e2e step)
- **The research text "Requires Weapons I"** (was "Requires Weapons 1") now uses the research names; no other card
  text changed.
- **`stress.mjs`' worst tick** is a single tick and swings by 30 % between runs on the shared host; compare its
  median CPU per tick, not the worst tick.
- **Hard Forge against Hard Lumen is 66 %** after M2 (62 % before; Lumen's Wardens now use the melee target rule),
  85 % on Tallow Drift (outside 30-70 % before too). Inside 30-70 % on totals; look at it with the M3 Hard gate.
  With Forge-Thornkin on Glass Verge (77 %) and Pale Ford (29 %), 3 of 18 Hard cells are outside 30-70 %.
- **Hard Thornkin against Normal Lumen is 244-43 (1)** after M2 (251-34 (3) before; seeds 1-24), within noise
  while Hard Thornkin against Normal as a whole went 87 → 90 %. Pacing holds it (220 without, 227 without pacing
  before workers; `BALANCE.md` 9).
- **`npm run e2e` "campaign: win through to the decision" times out now and then** waiting for the Rootfall battle
  to start (10 s), on the code before the M2 review fixes too (1 of 3 runs of the campaign steps); with a 60 s
  wait the battle started in 73 ms, so the start itself is not slow. Not yet understood. During M3 it failed in 3
  runs out of 3 on a loaded host, on the code before M3 as well (`ONLY=campaign`), so it is not an M3 regression.
- **The Hard Thornkin doctrine's dial** is the Spitter dodge threshold (70 %): 40 % and 100 % move Hard Thornkin
  against Hard from about a third to about two thirds (`BALANCE.md` 9). Pacing applies only against enemy melee
  units and workers; against every target it cost 13 points against Normal Forge, without workers about 6 against
  Normal Lumen. Deep Tier Thornkin units need weights in
  `FX.thorn.hard.mix` as well as `FX.thorn.mix` (`ADVANCED.md` 7.1).
- **Separation is half of a big clash's tick** (stress: about 54 % separation, 39 % units) and is the first place to
  look if the M5-M7 rosters miss the performance gate (10.3).

## Faction balance (2026-12-21, `docs/BALANCE.md`)

Spitter, Thrasher and Skitter got armour (Spitter also 12 damage every 1.0 s instead of 11 every 0.9 s), the Lancer
16 damage (14) and the Strider 27 damage (24) with a 0.95-tile splash (1.1). Normal against Normal over the six
2-player maps (48 games per pairing and map): Forge against Thornkin 74 → 58 %, Forge against Lumen 47 → 48 %,
Thornkin against Lumen 58 → 55 %; 15 of 18 map cells inside 35-65 % (11 before). Still open:

- ~~Hard Thornkin lose nearly everything against Hard Forge and Hard Lumen.~~ **Done in Deep Tier M2 (2026-12-22,
  `BALANCE.md` 9):** the cause was the other side's focus fire and units walking in one by one; Hard Thornkin now
  train no Skitters, step hurt Spitters out of reach, and their melee waits for the army before it meets a melee
  line. Seeds 1-24 on the six maps: Forge-Thornkin 94 → 52 %, Thornkin-Lumen 16 → 51 %; Hard Thornkin against
  Normal 87 → 90 %.
- **Three cells outside 35-65 %:** Forge against Lumen on Kettle Yard 21 % (38 % before; Lumen win 22 of 24 with
  Forge in seat 1), Forge against Thornkin on Tallow Drift 71 % (88 % before) and on Ember Basin 67 % (75 %).
- **The campaign got harder** (Forge stand-in against Thornkin) and was measured and retuned on 2026-12-22
  (`CAMPAIGN.md` 9.3, 9.5; "Campaign" below).
- **Lumen float ore on a full 64×64 main base:** the computer places producers near its home base only; when that is
  full it keeps trying (4 of 12 Lumen games on Ember Basin, 2 for the others). An `ai.js` change.
- **Large seat effects** on some maps (Thornkin against Lumen on Ashen Crossing 16-7 in one seat order, 8-16 in the
  other) although the maps are symmetric.

## Hard computer player: unit tactics (2026-12-21)

Hard now controls its units in a fight (focus fire without overkill, healing retreats, kiting, spreading against
splash, no chasing into towers; `docs/DESIGN.md` 2.7), pulls an attack back as soon as it is clearly outnumbered,
holds at the rally point against a raid stronger than its army, and expands only while its army is 1.4 times the
strongest foe's. Easy and Normal are unchanged (recorded hashes in `test/ai-micro.test.js`).
Measured with `aimatch --all hard --vs normal` (both seat orders; Hard's wins-losses, timeouts in brackets):

| | Ember Basin, seeds 1-2, before | Ember Basin, seeds 1-4, after | Ashen Crossing, seeds 1-2, before | after |
|---|---|---|---|---|
| total | 20-16 (56 %) | 66-6 (92 %) | 17-17, 2 (47 %) | 27-7, 2 (75 %) |
| Forge Hard (all) | 9-3 | 23-1 | 6-5, 1 | 9-2, 1 |
| Thornkin Hard (all) | 4-8 | 21-3 | 4-7, 1 | 7-4, 1 |
| Lumen Hard (all) | 7-5 | 22-2 | 7-5 | 11-1 |

Hard against Easy: 18-0 before, 36-0 after (Ember Basin). Of the gain, the expansion rule alone gave 79 % on Ember
Basin (seeds 1-4, tactics off); the tactics bring it to 92 %.

- **Weakest pairing: Thornkin Hard against Forge Normal**, 6-2 on Ember Basin and 7-3 with 2 timeouts on Ashen
  Crossing (seeds 1-6). In battle experiments focus fire made Thornkin slightly worse against Forge; it was kept
  (melee units no longer chase), since it helps every other pairing. Since Deep Tier M2: 250-35 (3), 87 % (seeds
  1-24, six maps; 78 % before).
- **The campaign's Apex commander plays Hard** (only Deepbriar on Hard). Together with the balance pass it made the
  two-door finale 10, 2, 1 and 2 of 16 by turns of the Gathering; retuned on 2026-12-22 (`CAMPAIGN.md` 9.3). Deep
  Tier M2's Hard took the finale to 5, 4, 1 and 0 of 32 (its melee rule alone also moved every Deepbriar row), so
  the Apex plays Hard exactly as before M2 (`fxHard: false`) and Chapter 1 keeps 27, 20, 14 and 1.
- **Hard against Hard stays on one base longer:** the expansion rule needs a 1.4 times stronger army than the
  nearest foes', which equal opponents never have; 8 Hard computers on the 8-player maps take their second base at
  about 10 minutes (8 before) and mostly through a won fight or a mined-out main.
- **Free-for-all barely moved:** 1 Hard against 3 Normals on Four Winds (3 seat and faction mixes, seeds 1-2) won
  3 of 6 (2 of 6 before); a small sample.
- **Healing retreats rarely save a unit.** In traced Hard games most units pulled out below 20 % died within 1-2 s
  (they were already caught); Thornkin regenerate 1-3 health per second, so they come back after the 45 s limit
  at well under 80 %. Lumen units now return when their shields are full (about 22-27 s, was always 45 s) and
  Forge machines leave only towards a base within 20 tiles where an engineer repairs them (before, they stood
  idle 12 tiles from an attack for 45 s). A higher threshold might save more units; untested.
- The tactics read the whole state like the rest of the AI (no fog), react every 0.5 s, and were tuned against
  Normal and in scripted battles, not against people.

## Online games across restarts (2026-12-21)

- **A reload after an update that changed `src/sim/` cannot resume an older game.** The server never simulates, so
  only pages that kept the old code can replay the game; a reloaded page is refused (`version`), and its seat is
  covered by a computer after the 60 s grace. Possible later: keep the previous builds' `app.js` and serve a
  game's own build to a reloading player, or a server-side snapshot of the state in a version-free format.
- **Lobbies are not kept.** A restart frees every lobby seat; the client tries to join its lobby again and lands on
  the online screen when it is gone. Players re-create the room (the code changes).
- **Watchers are not kept.** They reconnect and join again like after any drop; a watcher whose page was reloaded
  after a sim change is refused.
- **The restart window counts.** The 2-hour game limit runs on wall time, including the time the server was down
  (the 120 s empty-room countdown starts again at the restore). A deploy that takes longer than 60 s hands absent
  seats to a computer (claimable).
- **Some games are not kept.** A game whose write fails (disk full) or whose turn log passes 6 MB goes on in memory
  only and ends with the next restart; on start at most 8 MB of logs are read back (smallest first), to stay inside
  the unit's memory limits. Very long, order-heavy 8-player games may hit the cap. Possible later: write a run of empty turns as one
  line (they are most of a quiet game's log).
- **No fsync.** Turns and headers go to the page cache: a process crash loses nothing that was sent, a power cut or
  kernel crash may lose the last seconds, and then pages that kept running are ahead of the restored log (they
  desync).
- **Desync hashes are not kept** (the last 64 turns' reports start empty after a restart).

## 8-player maps (Lantern Meres, The Sluiceworks, Cinder Saltire, Basalt Floes, Heather Folds, Wardstone Ring)

- **Untested on people and on phones.** The maps were checked with the map tests, AI-vs-AI games and screenshots in
  headless Chrome. Still open: a real 8-seat online game (the lockstep runs at the pace of the slowest browser, and a
  late joiner fast-forwards the whole history: a 15-minute 8-player game is about 18,000 ticks), the frame rate
  of a 160×160 map with 7 computers on a phone, and memory on iPad Safari (terrain chunks at 160×160 are 25 canvases
  of 768×768 px, about 59 MB, and the lava heat-pulse frames of Cinder Saltire another 19 MB once every lava cell has
  been seen; nothing is evicted. Halving `MR` or `NF` in `terrain-anim.js` would cut the lava part, at some cost
  in looks). Basalt Floes has the most lava: its seams touch 140 of the 8×8 animation cells (Cinder Saltire 92, each
  cell 80×80 px × 8 frames, about 0.2 MB), so its heat-pulse frames need about 29 MB. The seams already line up with
  the cell grid, so a layout change would not save much. The first far-zoom pass over the Floes centre builds many
  cells at once (two per frame), with single frames up to 18 ms against 11-12 ms on the other 160×160 maps.
- **Keep 8-player maps at 160×160 or smaller.** Terrain chunks are 32 tiles and every chunk canvas is full size
  (`newChunkCanvas`: `CHUNK * TS`), so any size up to 160 needs 25 chunk canvases (about 59 MB) but 168 needs 36
  (about 85 MB, 44 % more). Wardstone Ring was drawn at 168 and shrunk to 160 for this.
- **Seat effects in AI games, not yet explained:** the maps are exactly symmetric (`test/maps.test.js`), so a seat
  that wins more often points at the engine or the AI (seat order, think order, ties), never at a map. The first
  validation games rotated factions with the seat (`FACTION_IDS[(seat + seed) % 3]`), so seat i and seat i + 4 never
  shared a faction and seat and faction effects could not be told apart; those runs showed seats 4-7 winning the
  2v2v2v2 games on Heather Folds and seats 1 and 2 winning 20 of 37 free-for-alls. A rerun with every seat on one
  faction (`aimatch --p forge:normal,...` × 8, 2026-12-22): the free-for-alls spread out (18 games on the three newer
  maps: seats 0-7 won 5, 0, 3, 3, 1, 2, 2, 2), but in 2v2v2v2 on Heather Folds the pair in seats 2+3 won 6 of 10 and
  seats 0+1 none (6 games here, seeds 3-4 with each faction: 0, 3, 1, 2 for pairs 0+1 to 6+7; 4 in the review: 2+3 won
  3, 4+5 one). Too few games to be sure; play more seeds, and look in `ai.js` or `game.js` (target choice and
  tie-breaks by seat) before reading seat results of team games as balance.
- **Computer players and many foes:** the expansion check compares the computer's army with the strongest of all its
  foes, so on an 8-player map a far-away rival holds an expansion back as much as a neighbour does. AIs still take
  their second base by minute 6 to 7 (`aimatch`, the first three maps, free-for-all and 2v2v2v2; 7:00 to 7:45 on the
  three newer maps in most games), and a Normal AI takes a third only after 11 minutes on any map. Targets are picked
  by straight-line distance, which can send an army the long way round the lakes of Lantern Meres. Changing either
  touches `ai.js`, which the campaign also uses.
- **Map risks named by the design review:** Lantern Meres is mostly water, so air units and drops may be strong;
  The Sluiceworks' pocket natural behind the ramp invites turtling; on Cinder Saltire a free-for-all of 5 or more puts
  rivals on the same plateau (27 path tiles, open ground; the map is described as a pairs map rather than given a rock
  spine), and one ford per front can stall a game.
- **Basalt Floes (free-for-all):** no natural is private, so every expansion is a fight with a neighbour from the
  start, which may punish a slow opening hard. Air units and drops ignore the seams. Normal computers rarely go for
  the inner axis plates by the centre (one hub there, at minute 11, in two games checked); they take the edge, inner
  diagonal and corner plates first.
- **Heather Folds (pairs):** in a free-for-all team-mate seats are 31 path tiles apart, and AI free-for-alls
  knocked a seat out as early as 6:30 to 7:45; it is described as a pairs map (the blurb says so), best with 4 or
  fewer players in a free-for-all. A free-for-all of 5 to 7 (`ORDER8`, as on Cinder Saltire) or a 3v3 puts rivals
  in one fold, and a 4-seat game puts one player in each fold, so team-mates of a 2v2 start in neighbouring folds;
  making `startOrder` team-aware would fix both maps. Team games are short (Hard 2v2v2v2 and 4v4 ended at 10 to
  11:30), as the map is the smallest. Every route between two pairs is 3-4 tiles wide (no 5×5 block passes), as
  tight as Lantern Meres: if fronts should be wider, shrink the tarn (`c: [68, 68, 9]` to radius 7.5-8) or move
  the `s: [52, 62, 56, 57, 1.8]` rock away from it, then rerun the map tests and the AI games.
- **Wardstone Ring:** one gate of about 5 tiles and one pass of about 8 tiles per valley invite turtling; a winning
  army in the open basin can reach every gate; air units and drops ignore the walls. Lumen won 4 of its first 6 AI
  free-for-alls, but factions there rotated with the seat (see the seat effects above), so that says nothing about
  faction balance yet. Computers rank expansions by straight-line distance (`wantHub` in `ai.js`): with empty
  starts, the main of an empty neighbouring valley (38 tiles away in a straight line, 75 by ground through two gates)
  ranks ahead of the corner pocket (48 straight, about 39 by ground), which sends an AI's fourth base the long way.
- ~~**Skirmish rows on phones** wrap to two lines (about 110 px each) when a seat is filled; with 8 filled seats the
  list scrolls under the sticky Start button.~~ (**fixed 2026-12-28**: under 600 px each seat is one line of 56 px
  (`style.css`: the selects share the row, a name gets an ellipsis, only "Easy plays Classic" takes a line), with
  short option texts there ("Normal AI", "Lumen"; `main.js`); skirmish and lobby, checked at 375x667 with 8 seats; the
  sticky Start stays as intended)

## Campaign (after the 2026-12-14 calibration, `CAMPAIGN.md` 9.3 and 9.4)

Balance and design risks still open after tuning:

- **Retune of 2026-12-22** (after the Hard unit tactics and the faction balance pass; `CAMPAIGN.md` 9.3, 9.5): the
  Citadel has no standing Thrashers, Rootfall's bank is 550 (650), Chime Deep's 550 (700), Easy's enemies attack no
  earlier than 7:00 (6:00) and build at most two army structures, and two overrides were added (the retake with
  Tallow Drift held; Rootfall at Bloom 3 from two sides). Hard meets the finale ladder (27, 20, 14, 1 of 32) and
  Pale Ford on turn 1 (18 of 32) again; Standard and Easy meet every target of 9.2. Still short on Hard: Pale
  Ford's second side (29 of 32 against 18: 2.1 of 6 apart, not 3), a Reserve after two turns of the Gathering (14
  of 32 → 14 of 16, 2.6 better, not 3; a heavier Gathering met it but dropped two turns below 1 of 6), retaking
  Cinder Step with Tallow Drift held (1 of 32, not 1 or 2 of 6), a Reserve at Marrow Gate from The Narrows (1 → 4
  of 16; bank 700/800 and bigger Reserves did not help: the 8:00 sortie decides it), and the war policy finished 2
  of 3 campaigns in 30 turns (3 seeds). Standard's Rootfall from one side (4 of 32) sits on the edge of the Hard
  band. Whole campaigns on Standard and Easy were not played again. Any change to the simulation or `ai.js` moves
  these battles.
- **Untested on people:** the stand-in is a Normal computer player, and its two profiles disagree widely at
  fortresses (Marrow Gate from Rootfall with a Reserve: 1 and 14 of 16). Playtests decide whether the first three
  battles need to be gentler, and whether a first-time player reads the target card in about five seconds.
  Since the difficulty levels (`CAMPAIGN.md` 4.18, 9.5) a *casual* stand-in (the same player deciding every 1.5 s,
  building two thirds of the time, no retreat) stands in for a slow player: on Hard it wins almost nothing after
  the first battles, so Standard and Easy were measured with it. It is still a model, not a person: it never
  scouts and never learns, and it does not feel Easy's ¾ speed. Whether Easy and Standard sit where 9.5 says is
  for playtests too.
- **Difficulty levels, open after 9.5:** on Standard, Rootfall from one side (4 of 32) and Chime Deep (7 of 32)
  are below "most battles" for the casual stand-in and the card shows them one band kind (Even); the threat
  formula is not refitted per level. The full stand-in was not run on Standard or Easy.
- **A Reserve or relief cancels the Gathering:** the two-door finale at the cap is 12 of 16 with a Reserve and 12 of
  16 with relief, against a target of about 3 of 6 (1 of 32 without either).
- **The finale is a knife edge:** it is decided in the first clash at 5:00 to 6:00; before the 2026-12-22 retune
  40 more enemy ore took Standard's finale from 7 to 1 of 16.
- **The Pact was the easy road:** 8 turns, no defeat and Gold in 5 of 6 policy campaigns (2026-12-16); after the
  balance pass 14 turns and 4 defeats at Rootfall in each of 3. Knobs: the host's kit, the turn the Pact can be
  signed.
- **Marrow Gate's second road is one battle's rule** (`KIT.column`, `CAMPAIGN.md` 4.4 and exception 1 of 9.3): a
  column of 4 Riflemen and 2 Grenadiers in place of the forward base's Gun Turret. With it two sides win 14 of 16
  where one side wins 6 (44 and 23 of 52); before it they won 5 and the card marked them Even. Still open:
  - On 52 seeds the gap is 2.4 of 6, a little under the 3 that 9.2 asks for (3.0 on the 16 documented seeds).
  - The Narrows, the other Fortress, keeps the ordinary forward base. From Pale Ford it reads one band kind (Even
    on the card, 3 and 4 of 16). The same column there gave 12 and 6 of 16, which makes the centre road's first
    fortress easy: a design decision, not a number.
  - The Pact road to Marrow Gate without the host reads one band kind (Even, 3 of 16, 18 of 52): without the flux
    fields the stand-in is one Armor level behind at 8:00, and strength does not count that.
  - Half of the old gap was a habit of the computer player, not of a person (next item), so for a person the
    column may be worth more than the card says. Playtests decide whether two sides at the Gate are too generous.
- **The computer player's tower rule (`src/sim/ai.js`, "a tower per base")** tries the main base first and stops
  there. In a corner pocket of Crater Rim the placement mostly fails (no tower at 8:00 in 9 games of 12). When a
  pre-built Gun Turret already covers the main base, its one tower goes to the second base, a Fortress sortie
  goes for it (34 games of 34), and the stand-in wins about half as often. This is why a forward base's turret
  made two sides worse than one at Marrow Gate. Not changed: `ai.js` is also the skirmish and online computer
  player, and its balance is checked with `aimatch`. A forward base also adds nothing to the stand-in's army by
  8:00 (the ore becomes Engineers), so at any Fortress only standing soldiers count.
- **Retaking is a knife edge:** Cinder Step from Anchor is 6 of 8 at Bloom 0 and 0 of 8 at Bloom 1 (an override marks
  it Desperate). Any battle on the 400-ore kit is a cliff. A gentler slope needs the lost camp to scale with what you
  bring (`rules.js`).
- **Command is a weak lever:** Tallow Drift as an Organised Camp is 7 of 8 (the first measurement said 1 of 6), so
  the formula's Command weights may be harsh.
- **Rootfall is on every winning road;** if that proves too narrow, let the Gate brood go when both other doors are
  held. **Defences are decided early** (a build-order test; the camp's `first` time is the knob). **The ore world**
  is the strongest western site for the stand-in. **The war road** takes 17 to 25 turns against 13 on paper.
- **Eight seeds are noisy:** rows a target hangs on were run with 16 or 32 seeds on 2026-12-22.

Not built from the Should list: animated portraits for Old Marrow and Ilun. Measured overrides are half done:
`campaignsim odds --emit` prints entries, but `overrides.js` holds only five hand-entered rows.

Later list (`CAMPAIGN.md` 1.5; corrected rules in its appendix A.3): an enemy that digs in between turns, lasting
damage from a failed assault, difficulty levels above the standard one, par times, a hold-the-line objective for
defences, scheduled waves, breaking a Pact, campaigns for the other two factions, translated text.

Known gaps:

- **Star map:** ~~a strike arrow's label can overlap system names, strength lines or another strike's label where
  systems are close~~ (**fixed 2026-12-28**: `starmap.js` `spreadTags` slides each label along its lane's normal
  until it clears the systems' disc and label boxes, which `drawSystem` now returns, and the labels before it;
  `starmap.test.js`; Deepbriar's gather pill is one of the boxes too). The door and broken-chain badges are plain
  drawings. Left (2026-12-28 review): a label may slide up to 48 px off its own arrow, so with two close strikes the
  label-to-arrow link reads weaker; the arrows themselves (not their labels) still cross system names, marks and
  strength lines where lanes pass close (Sunder Rock to Rootfall over Sunder Rock's marks), and at 390 px a label can
  touch the edge of another strike's arrow.
- **Text outside `story.js`:** the card's pros, cons and Why? labels (`setup.js`, template strings with numbers).
  Move them before any translation. ~~The first-attack warning (`setup.js` `FIRST_LINE`), the briefing kicker
  (`campaign-flow.js` `LABELS`) and the tutorial's fallback step text (`tutorial.js`)~~ (**fixed 2026-12-28**:
  `firstWarning` copies `story.js` `FIRST_LINES`, the kicker is `UI.kicker`, and `tutorial.js` `TEXT` is
  `story.js` `TUTORIAL` alone, which gained step 12's `wait`; the strings are unchanged).
- The campaign e2e steps and the tutorial by touch run only in `npm run e2e`, outside CI.

## Graphics (after the 2026-12-21 backlog pass)

The 2026-12-13 list is done: stepped concrete row joints, a caged-heart Hive Heart unlike the beetle-backed
Spawning Den, streaky flame cores and smooth light smoke, a quick first pass for the first view's terrain, deck
seams on big Lumen decks, tapered hub fins, crisp lumpy stains and craters, stains and craters on the minimap, and
smoke from damaged structures just off screen. What is left:

- **The first view is soft for a moment:** at game start the visible terrain is a 6 px-per-tile pass scaled up; the
  full chunks are built off screen in 2-tile pieces (idle time, plus about 3 ms per frame on average for what the
  player can see) and swapped in. On the slow test machine, at a skirmish start (you and 7 hard computers): first
  frame 0.95-1.15 s after the start against 1.35-1.9 s without the quick pass, the explored view sharp 3.2-4.3 s
  after the start, in-frame pieces 0.6-0.9 ms (median), slowest frame 8-10 ms. A far jump at zoom 14 still has
  one hitch (about 0.5 s on Cinder Saltire) while the quick passes of every chunk on screen are made at once;
  drafts under the shroud then cost the frames nothing. `setGame` (distance fields, the 24 px material bake, the
  minimap) runs before the first frame.
- **Terrain chunks cost a little more to build:** stains are now drawn per pixel, so tiles with a stain leave the
  fast path (about +5-15 % per chunk in `shadeRegion`, noisy). Frames are unaffected (chunks are cached).
- ~~**Concrete slivers:** where a section's bottom edge sits a little higher than its last slab row, a thin strip of
  slab remains along the joint~~ (**fixed 2026-12-28**: `terrain-materials.js` `slabParams` lets the slab above run on
  over a strip under 0.5 tiles, decided per slab from the block's list of lower-row tops, and slivers at a row's ends
  join their neighbour; `terrain-slabs.test.js`, which checks every slab, also those cut off at a run-on slab from the
  row above, and `shadeRegion` time unchanged).
- **Flame licks:** the rising licks are slim teardrops now; at full zoom they still read as separate drops.
- **Light smoke is uniform:** the wisp trail has no billows; a little shape (two or three lumps riding up it) would
  help.

## Player colours on units and structures (2026-12-21)

- ~~**Weaker team colour on a few Thornkin structures:** the Bone Pit, Wasp Spire, Brood Nest and Sap Well show the
  team colour on 13-16 % of the sprite (`window.__riftArt.coverage()`), the rest 20-50 %. Bone and flesh are their
  identity; more chitin plates would close the gap~~ (**fixed 2026-12-28**: pointed team-chitin scales (`scales()` in
  `art-buildings.js`) on the Brood Nest's mound, the Sap Well's flanks, the Wasp Spire's foot and the Bone Pit's rim
  and rib roots: 21, 21, 20 and 22 %; cached sprites, frame time unchanged).
- **Lava hides yellow and orange:** on the lava of Cinder Saltire and Basalt Floes (the most lava; every bridge there
  runs between two seams) a yellow or orange unit loses contrast. Units rarely stand on lava, but flyers cross it. The
  Lumen Glider used to read as plain white there (team colour only in thin trims); it now has team-coloured wing
  panels (31 % → 63 % team colour, the Lancer 35 % → 53 % with flank plates), so an orange Glider reads as orange,
  though orange on orange stays low-contrast. A dark rim under air units over lava would be the next step.
- **The far-zoom look is all one colour:** under 20 px per tile a unit is washed in its team colour, so units of one
  player differ only by shape; watch whether players miss the faction materials (pearl, bone, steel) at that zoom.
- **Old saved battles keep their colours:** a resumed campaign battle or tutorial stored before the new palette keeps
  the old hex values (any colour draws fine; the minimap and HUD follow).

## Range rings: hover, Alt, placement, sight, settings (2026-12-21)

- **Many rings cost raster time:** with 200 towers added to `game8`, holding Alt (about 100 rings in view) costs
  0.15-0.35 ms of JavaScript but roughly a quarter of the frames (the strokes), and more at the farthest zoom (170
  rings). Real games have far fewer towers. If it shows up, pre-render the Alt outlines (towers do not move) into a
  world-space cache per zoom step, or cap them to the nearest few dozen.
- ~~**Hover flicker in a crowd:** moving the mouse across a packed army switches the hover ring from unit to unit
  every frame. A short delay (100 ms on the same entity) would calm it.~~ (**fixed 2026-12-28**: `ranges.js`
  `settleHover`: with a ring showing, another entity takes it only after 100 ms under the cursor; `play.js` keeps
  `hover` itself immediate)
- **The orange "Inside enemy tower range" ghost only knows towers:** armed units standing guard are not counted
  (they move); a static defence of Spitters next to a spot is not flagged.
- **A destroyed tower's ring can linger:** a remembered enemy tower keeps its ring (hover, Alt, placement) until its
  spot is seen again, even if it was destroyed out of sight; the same rule as its fog ghost.

## Salvage and wall-in (2026-12-15)

- **Computer players never salvage**, also when one has walled itself in (the AI places with a padded
  `findPlacement`, which so far has not been seen to seal a base).
- **The wall-in warning guards the main base only:** the flood starts at the hub nearest the start. A structure that
  seals a natural expansion, or cuts one start off from another while leaving yours open, gives no warning. It
  speaks for the army: air units are not considered, and workers walk through their own structures anyway.
- **The walled-in tip is a HUD message**, also in the campaign (not a radio tip of `tips.js`), once per battle; it
  checks only orders with a target point, at most every 400 ms.
- Not tried on people: whether two presses for every salvage (mouse included) annoy more than they protect.

## Spitter size (2026-12-15)

The Spitter's body radius went from 0.35 to 0.40 tiles and its model scale from 1.12 to 1.18 (icon 1.2 to 1.44), so
it is drawn about 20 % larger: clearly bigger than the Skitter, the size of a Grenadier or Warden
(`test/unit-art.test.js` keeps every model's scale within 1 to 1.25 of its body).

- **Skirmish balance hardly moved** (`aimatch --all normal`, Thornkin pairings, both seat orders; Thornkin wins
  before → after): duel, seeds 1-24: against Forge 10 → 9 of 48, against Lumen 34 → 33 of 48; crossing, seeds 1-12:
  against Forge 6 → 8 of 24 (4 timeouts each), against Lumen 15 → 14 of 24; mirrors unchanged.
- (The Thornkin pairings that were already outside the band were retuned on 2026-12-21: "Faction balance" above and
  `docs/BALANCE.md`.)
- **Campaign spot check** (`campaignsim odds`, the 16 rows of 6.9 and 6.12, 8 seeds, better profile): 83 → 78 wins
  of 128, every mark still within one band. Most of it is one noisy row, The Narrows at Bloom 1 (patient 6-2 →
  2-6; on 24 seeds 15-9 → 11-13, Even both times). The whole of 9.3 was measured again on 2026-12-16 with
  the new radius in place (see the next section).

## Workers walk through their own structures (2026-12-15)

- **Hiding in a structure:** a worker deeper inside its own structure than a melee unit's reach is safe from melee
  (ground attackers skip it and hit the structure or other targets instead; edge tiles are within a bite). Ranged
  units and splash reach it normally. So a parked worker survives a melee raid as long as its structure stands; watch
  whether that matters in real play.
- **Campaign numbers after the rule:** `CAMPAIGN.md` 9.3 was measured again on 2026-12-16 with this rule and
  salvage in place (93 rows, 8 seeds, 20 rows with 16). Every mark is still within one band, but Hard (the first
  release's kits, unchanged) now misses four 9.2 targets: Pale Ford on turn 1 is easier (12 of 16), so its second
  side shows little, the two-door finale is 11 of 16 where the target is 5 of 6, and the Gathering's cap is no
  harder than one turn. A Reserve no longer turns Marrow Gate from The Narrows, and one of six Pact policy
  campaigns stuck at the finale. Not retuned (CAMPAIGN.md 9.4 risk 16).
- The AI does not plan around the rule (it still pads its placements so lanes stay open for everyone).

## Online: reclaiming a seat and watching games (2026-12-16)

- **Watchers can coach a player.** A watcher sees the whole map (the spectator view) and could tell a player, by
  another channel, what the fog hides. In-game chat already keeps watchers' words among watchers, but nothing stops a
  phone call. Possible later mitigation: a watch delay (watchers run the turns a minute or two behind), or watchers
  limited to the vision of one team.
- **A covered seat is played by Normal only,** whatever the room's other computers are, and the computer gets a
  half-built plan from the player (and gives one back on release: units keep the orders it gave).
- **A lone human's room still closes 120 s after they drop** (`TIMES.empty`): against computers only, the seat can be
  reclaimed within those two minutes, then the game is gone.
- **One claim per browser:** `rift.claim.<ROOM>` keeps only the newest running game; two games in two tabs of one
  browser cannot both be reclaimed from a new tab (each tab's `sessionStorage` token still works).
- **A finished game can look running for a while.** The server cannot check `over`, so a room with a seat waiting
  for its owner keeps running (and listed) after the game ended, until the owner is back and reports or the room
  empties (a player on the result screen keeps it alive, up to the 2-hour limit). Watchers who join then just see
  the result.
- **The people limit also blocks an open lobby seat** when watchers fill the room (map players + 1); the host can
  only wait for a watcher to leave.

## Control-group chips for all ten keys (2026-12-29)

- **Desk 1080-1139 px could keep one row.** Ten 44 px chips fit beside the rail from about 1060 px without side
  insets (iPad 10.2" landscape is 1080x810), but the breakpoint stays at 1140 px so a notched tablet's insets fit;
  below it the comms stack and the chat move up one row instead.
- **Phone landscape inline order.** The filled groups among 5-0 fill the row beside ⋯ first and the row above it
  next (`flex-wrap: wrap-reverse`), so with 5, 7 and 9 filled the column reads "7 9 / ⋯ 5 / 1 2 / 3 4" top down.
  Each chip shows its number; filling the upper row first would read in keyboard order.
- **The "⋯ 5–0" label** can read like a score, and the open strip has no close mark beyond ⋯ turning accent
  coloured. "5–9 0" does not fit the 52 px chip at 14 px.
- **The open strip and online chat on phone landscape:** chat lines (bottom 110 px, from x 120) grow up into the
  strip's band (120-172 px). Chat is online only and ignores touches; not moved.
- **The rail's ⋯ popover at 667x320** runs off the top of the screen ("Idle" cut off). Probably older than the ten
  chips; not checked against an older build.
- **Cmd+digit on a Mac:** the docs say "Cmd on a Mac" for saving a group, but macOS browsers use Cmd+1-9 for tabs and
  Cmd+0 for page zoom. Shift+digit always works and is what the tutorial teaches; check by hand on a real Mac.
- **e2e "0 twice centres"** compares the camera within 0.05 tiles about 400 ms after the first press; it would flake
  if the starting workers ever moved at game start.
- **Desktop windows under about 600 px wide:** the two rows of 40 px chips reach under the card below about 555 px
  (four chips already did below about 510 px).

## Game

- **Real devices:** played on an Android phone and an iPad (2026-12-15); map drag works on both since the iPad fix
  in d345005 (the old palm check dropped normal iPad fingers). Still open: the rest of the `TOUCH.md` 8.4 checklist
  (hold timings in real hands, iOS sound and page zoom, the map area on a small portrait phone), and online play
  between two people on separate machines.
