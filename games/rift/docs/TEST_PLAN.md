# Rift Command: test plan

The tests trace back to `REQUIREMENTS.md` (§5 Acceptance). All suites except the browser smoke test run in
`npm test` (`node --test 'test/**/*.test.js'`), and therefore in CI and on every deploy through `tools/check.sh`.
None of them need a network or a browser.

| Suite | File | What it proves | Requirements |
|---|---|---|---|
| Data | `test/data.test.js` | every reference (`req`, `trains`, `builds`, faction slots) exists; every unit is reachable through the tech tree from the starting base; numbers are positive integers; each faction has the full G1 roster | G1, G5 |
| Maps | `test/maps.test.js` | exact symmetry (every turn, and the mirrors on 8-player maps) of terrain, resources, bases and starts; fewer players than starts spread out evenly (2, 3, 4 seats on 8-player maps); all starts mutually reachable by ground; every base has room for its hub and is reachable; resources don't overlap; every map (the seven campaign maps too) names a known theme | G11, CA14 |
| Pathfinding | `test/path.test.js` | flow-field distances on hand-made grids, no corner cutting, cache invalidation when the grid changes, steering; lazy fields read the same values as complete ones, also across grid changes; maps over 128×128 get the bigger cache, the 40-tick grace and the smaller build budget | N2 |
| Workers through own structures | `test/worker-pass.test.js` | seat views: own structures walkable for that seat only, resources and terrain block everyone, the owner's view never invalidates on its own construction, unfinished fields keep their grid; an Engineer walled in by its own ring walks out and builds outside while a Rifleman and another seat's worker stay in; a worker stops and stays inside its own structure, an enemy one never enters; melee attackers never stall on a worker inside its structure (they bite it from the wall or hit the structure; an attack order on it turns on the structure; ranged units still shoot it); own workers step out of a new structure's footprint; separation never pushes a non-worker into a structure; views change no result (determinism) | N2 |
| Economy | `test/economy.test.js` | gather/deliver cycles, income per worker in range, extractors (one worker inside at a time), node depletion and re-targeting, return order, rally to resources | G3 |
| Salvage | `test/salvage.test.js`, `test/card-slots.test.js`, `test/wallin.test.js`, `test/rooms.test.js` | 5 s countdown, 50 % refund (floor), free start hub and kit structures refund nothing, stop by re-issue, nothing when destroyed mid-way, never the last structure, Thornkin Grub back, queue and research refunded in full, integers and hashes; the card's plan text and locks; the wall-in and walled-in floods (and their cost on 160×160); rooms relay the command | G4 |
| Rift Pulse | `test/pulse.test.js`, `test/commands.test.js`, `test/rooms.test.js` | 5000 ore taken exactly once (also with two presses in one turn), not enough ore / unfinished hub / non-hub / enemy hub / salvaging hub / active window / cooldown refused with nothing spent, `pulseUntil`/`pulseReady` values, the reveal ends after exactly 10 s, the `pulse` event once on the cast's tick, `noPulse` (the tutorial carries it), `pulseDots` gives enemy positions only (sites too, never allies or neutral, numbers only) to the caster and allies, the same fight with and without a pulse (no vision or targeting change), identical hashes and integer state, the hub card button (slot 12, P, two presses, locked with the reason, absent with `noPulse`); rooms relay the command | G12, N1 |
| Construction | `test/build.test.js` | all three construction styles, cost paid at placement, placement rules (vents, hub spacing), tech checks, 75 % cancel refund, supply cap and the 200 limit | G2, G4, G5 |
| Combat | `test/combat.test.js` | damage formula (armor, armored bonus, upgrades, minimum 1), shields absorb first and recharge, regeneration, splash for 50 % on enemies only, air/ground rules, target priority, towers, hold position, attack-move, research effects | G6, G7, G8 |
| Commands | `test/commands.test.js` | foreign ownership ignored; garbage input never throws or changes state; train validation; system AI takeover, and its release by `{t:'human'}` (system seat only, `aiRelease`, the seat can be covered again); a `NetSession` hands both events to the HUD although `step()` clears `game.events`; surrender; victory and teams | N5, G8, G9, P3, P6 |
| Determinism | `test/determinism.test.js` | identical hashes from identical inputs (including AI games, and a seat covered by a computer then released); every number in the state is an integer after a long game | N1 |
| AI | `test/ai.test.js` | each faction's Normal AI beats an idle opponent; AI-vs-AI games end; Hard beats Easy in most seeds; 4-player free-for-all runs clean; 8 computers mine, build and train on every 8-player map | P4 |
| Rooms | `test/rooms.test.js` | lobby, seats (8-seat rooms with 8 colours and teams, computers numbered by seat, the people limit on a shrinking map), validation, start and seat mapping, turn relay with the seat stamped by the server (no spoofing), client commands in `SYSTEM_CMDS` dropped (also `human`), rate limits, rejoin with history within 60 s with "lost connection" / "is back" notes, a computer covering a seat after 60 s and the owner token reclaiming it (also after the identity was deleted, from a new page; released once with `{t:'human'}`), leave is permanent, one player's `over` cannot end a game while a seat waits for its owner (the owner reports too, a report from before the drop counts, the claim ends with the room), the people limit (map players + 1, a covered seat counts, players who left a finished room do not), the list with running public games, watcher chat isolation, the host's public toggle, spectators, desync detection, chat, cleanup | P2, P3, P5, P6, P9, P10, N3, N4, N5, N7 |
| Server | `test/server.test.js` | `server.js` on a random port: `/healthz`, `/status`, static files, path traversal refused, a real two-client WebSocket game start and command relay; a running public game listed to watch, a watcher joining, a closed socket reconnecting to its seat with its token (the watcher gets the `drop` note) and its command relayed | N4, N6 |
| Scenario | `test/scenario.test.js` | a setup without a scenario hashes as before and an empty one changes nothing; each seat-kit field (`start`, `ore`, `flux`, `workers`, `gather`, `up`, `pre`, `units`); start fallback for every seat; unknown ids ignored; pre-built structures raise no `built` event; same hash twice and integer-only state; `spawn` and `grant` only from seat −1; `aiTune` whitelist and effect | CA13, N1 |
| Resume | `test/resume.test.js` | a game rebuilt from `{ setup, log }` (with system commands) reaches the same hash at the same tick; another build id or a hash mismatch reports a restart | CA12 |
| Campaign rules | `test/campaign-rules.test.js` | supply and every cut case; strikes (targets, outcomes, skip after a defence won); the enemy phase order and determinism; a legal operation always exists; Anchor never struck; the Bloom, Wren Hold's deadline, the Gathering; the three Accord stances, corridor and offer; Board favour and dispatches; relief and fought defeats; scripted policies finish in the turn counts of 4.2 | CA3, CA6–CA9, CA18 |
| Teaching order | `test/campaign-teaching.test.js` | the balanced route turn by turn: every report has at most one beat and two status lines, and names no rule or header element before its turn | CA10 |
| Battle builder | `test/campaign-setup.test.js` | 14 systems and 22 lanes; starting strengths of 3.3; the Brink example of 5.7; every card number equals the setup; every system (in supply, cut off, support 1–3, Bloom 0–3) and every defence (Garrison 0–3) builds a game with nothing skipped, room in supply and the same hash twice; timings from the merged `aiTune`; the measured rows of section 6 and their marks within one band; the three overrides apply only to their battles | CA4, CA5, CA16, CA19, CA21 |
| Campaign flow | `test/campaign-flow.test.js` | the controller's pure parts: tutorial into turn 1, briefing and launch, won, lost and withdrawn battles, resume matching, and two whole campaigns to the epilogue with every screen's text checked | CA9, CA10, CA12 |
| Story | `test/campaign-story.test.js` | every script entry names a known speaker, trigger kind and type; radio lines at most 110 characters, briefings at most 50 words; every system has a briefing and both debriefs; every beat has text | CA10, CA17 |
| Director | `test/director.test.js` | each trigger kind fires once on a hand-made game; story lines never dropped; event queue limits and gaps; a negative battle seed picks a valid bank variant; the comms setting; snapshot and restore | CA11 |
| Tutorial | `test/tutorial.test.js` | deterministic setup; a bot completes every step in order and wins within 15 game minutes; the failsafes of 7.5; an early win jumps to the debrief; save and restore of the step | CA2 |
| Tips, store, star map, radio | `test/campaign-tips.test.js`, `test/campaign-store.test.js`, `test/starmap.test.js`, `test/comms.test.js` | tips once per profile and one at a time; save round trip for all three keys, bad data never throws; star-map view fitting, lanes, keyboard navigation, the advisor line, the enemy phase played backwards, strike label placement; the touch story card dismisses | CA11, CA12, CA15 |
| Difficulty levels | `test/difficulty.test.js` | the computer player's `period`, `prodUp` and `workUp` (defaults play the same game and draw nothing from its random stream; decisions only every `period` ticks; idle production and workers; integer memory, same hash twice); `autoWorkers` (trained up to the count, 3 supply left free, a hub being dismantled passed over, the first Easy battle has supply free at 3:00, mining, rally on the ground ignored, clamped); Hard has no difficulty row; Easy and Standard rows on the card equal the setup (strength, Command step, tuning, cut, towers, the Gathering cap, your extra kit, ¾ speed); overrides only on Hard; every measured row builds on every level with nothing skipped. Level save migration in `campaign-store.test.js`, the medal rules in `campaign-rules.test.js` | CA4, CA16 |
| campaignsim helpers | `test/campaignsim.test.js` | band arithmetic, every measured row builds, targets name real rows, policy first moves, Pact signing (no battle is simulated) | CA16 |
| Range rings | `test/ranges.test.js` | the ring radius is the weapon range plus own radius (a tower: half its width) and matches the sim's reach for units (`gap`) and towers (`towerFire`); melee gets none; the union outline (`unionArcs`: inside circles vanish, wrap through angle 0, random unions); `drawRings` paths and dash reset; the sight ring is the edge of the vision circle (a site sees 4 tiles); only the three towers are armed structures; the ring settings (defaults, bad stored data, round trip, what All / Selection / Off and Sight draw); `knownTowers` (own and allied always, enemy only seen now or remembered where last seen, never an unseen one; a spectator knows all); `towerReaching` equals the sim's `towerFire` rule for every footprint size on a 31×31 grid | U1, U3 |
| Browser smoke | `scripts/e2e.mjs` (`npm run e2e`) | in headless Chrome: home page, skirmish starts and simulates, an 8-player skirmish at phone width (8 rows, teams 1–8, colours, 7 computers), canvas renders, command card, keyboard build menu, placing a structure with real mouse events, right-click orders, the pause menu, surrender and the result screen, an online room with a computer seat running in lockstep, the online connection dropping (the claim token stored, the banner, the game waiting for the server, "You are back in control.", a hold order applied after the reconnect), a new page (a new document via about:blank) with only the claim token taking the seat back, Leave while the connection is down clearing the claim and not coming back after the reconnect, the running game listed with Watch and the watcher count, a watcher reconnecting to the same game, the About reference, no console errors. Salvage by keyboard and mouse (X X, Stop, the armed state not carried to another selection) and by two taps on the card and the hold card, Rift Pulse (P P on the hub: locked without the ore, 5000 ore spent, the reveal message, dots counted on the minimap and on the unseen enemy base, a second cast refused), the wall-in ghost refused once then built, the walled-in tip. Range rings: a selected squad (one outline, and its sight ring), a worker (sight only), an enemy, a tower ghost; hovering an enemy tower and one remembered in the fog, Alt held and released (and no rings left after it), the rail's Rings toggle, the info card's ring, placing a supply structure inside a known enemy tower's reach (its ring and an orange ghost) and outside (not orange), the menu's Range rings Off and Sight rings Off (nothing drawn, stored in `rift.rings.v1`) and Selection. Campaign: a new campaign on Easy (the level, Why? rows, ¾ speed, automatic workers, the menu row locked in battle), the tutorial's first steps, save and resume at the same step, the panel never covering a highlight at phone size; a new campaign to the star map, a battle won through debrief and enemy phase, Save and exit then Continue, Withdraw, a run to the decision and epilogue, briefing and debrief at phone size | U1–U3, U6, U7, P1, P2, G4, G12, CA1, CA2, CA12, CA15, CA19a |

## Balance procedure

`node scripts/aimatch.mjs` runs AI-vs-AI matchups headless. Normal vs Normal is played over all 9 faction pairings and
several seeds. Each faction should win roughly 30–70 % against each other faction, and the length of each game is
checked. After changing numbers in `data.js`, rerun it and `npm test` (`test/ai.test.js` has the fixed balance
assertions).

**8-player maps.** `node scripts/aimatch.mjs --map saltire --seeds 1-3 --max 25` fills every seat with a Normal
computer (factions cycle) and prints, per game, the winner, the length and the simulation cost in ms per tick
(average, worst game minute, worst tick). Every game should end with a winner, no faction should win them all, and on
an idle machine the worst minute should stay near 4 ms per tick (the browser also renders; 20 ticks per second).
Reference, 2026-12-15, 3 seeds per map on a busy 4-core host: every game ended in 13 to 19 minutes; worst minute
3.0 to 4.1 ms of CPU per tick, 7 to 12 ms of wall time while other jobs shared the CPU. Use `--teams 0,0,1,1,2,2,3,3`
for four teams of two.

**Campaign balance.** `node scripts/campaignsim.mjs` (not in CI; at most `--jobs 3` on the shared host) plays
campaign battles with a stand-in in the commander's seat, with two profiles (default and patient; the better one
counts). After changing any number in `src/campaign/map.js` or a kit rule in `setup.js`:

1. `campaignsim odds --seeds 8 --cache <file>` and compare with `CAMPAIGN.md` 9.3: it prints each row's band
   beside its marks and lists the rows outside the targets of 9.2. Rerun the rows a decision hangs on with
   `--seeds 16` (the cache plays only the new games).
2. `campaignsim policy all --seeds 6`: the north, Pact and war policies must still finish, by different final doors.
3. Update the section 6 tables and 9.3 in `CAMPAIGN.md`, the expected values in `test/campaign-setup.test.js`, and
   `overrides.js` if a battle's formula is two bands from its measured band (`odds --emit`).

## Manual checklist (before a release with UI changes)

1. Skirmish on each map against 1–7 computer players (on an 8-player map at phone width too: 8 short rows, teams
   1–8, the colour swatch cycles through free colours). Watch the frame rate on Cinder Saltire (160×160) with 7
   computers in the late game. Check the camera (edges, arrows, minimap, wheel zoom), box and
   double-click selection, control groups, the build menu, placement ghost colours, rally points, and research.
   Range rings: hover an enemy tower (also one remembered in the fog), hold Alt (no browser menu bar on Windows or
   Linux), place a Habitat next to a known enemy tower (orange), and the menu's Range rings and Sight rings settings
   (kept after a reload); on a tablet the Rings toggle and the info card's ring.
2. Online: two browsers (or a normal and a private window). Create, join by link, change faction and colour, add a
   computer seat, start. Orders show up on both screens. Reload one tab mid-game: it catches up and keeps its seat.
   Close it for good: after 2 minutes a computer takes over.
3. Touch (a tablet or Chrome device mode): pan, pinch, tap orders, the box-select toggle.
4. The About page lists all units and structures.
5. Rift Pulse, in a 2v2 skirmish (you and a computer ally against two computers), with a mouse and on a tablet:
   select your main base, the Rift Pulse button (slot 12, P) is locked below 5000 ore and says why; with the ore,
   one press (or tap) only asks to confirm, the second spends 5000 ore, rings leave the hub, and the message says
   enemy positions show for 10 s. Every enemy unit and structure shows as the same light dot on the minimap (on
   every map theme, also on Cinder Saltire with 7 computers, without a frame-rate drop) and as a small marker on
   unexplored or fogged ground, never on ground you see; the dots follow moving units, carry no colour, size or
   health bar, cannot be selected or hovered, and vanish after 10 s. Your units do not start shooting at anything
   they could not see before. A second cast is locked with the seconds left for 30 s. Online, the other team reads
   "An enemy Rift Pulse revealed your positions" and the caster's ally sees the same dots. The tutorial hub has no
   button.
6. Campaign, with a mouse and on a phone: a new campaign plays the tutorial to the end (and Skip tutorial works);
   the first star-map report, target cards (legal and not legal), Why?, Commit Reserve, the briefing and Begin.
   In battle: radio lines and tips do not cover the command card or minimap, the comms log opens, Save and exit
   then Continue resumes paused, Withdraw gives a defeat debrief. Close the tab mid-battle and Continue. Check
   that strike labels, badges and names on the star map stay readable, and that the enemy phase animates and can
   be skipped.
7. Whether a first-time player reads the target card in about five seconds, and whether the first three battles
   feel fair, needs a person (`CAMPAIGN.md` 9.4).
