# Rift Command: test plan

The tests trace back to `REQUIREMENTS.md` (§5 Acceptance). All suites except the browser smoke test run in
`npm test` (`node --test 'test/**/*.test.js'`), and therefore in CI and on every deploy through `tools/check.sh`.
None of them need a network or a browser.

| Suite | File | What it proves | Requirements |
|---|---|---|---|
| Data | `test/data.test.js` | every reference (`req`, `trains`, `builds`, faction slots) exists; every unit is reachable through the tech tree from the starting base; numbers are positive integers; each faction has the full G1 roster; the Deep Tier shapes (bonus keys, weapon and unit fields with their Classic defaults, forms and modes, the research table: its structure per faction, requirements, levels without gaps, Classic research exactly w1, w2, a1, a2; every research effect passes `effectProblems`, which refuses unknown types, other factions' types, paths outside `EFFECT_PATHS`, missing fields and non-integers); no structure has a minimum range | G1, G5 |
| Deep Tier foundations | `test/deep-foundations.test.js` | `setup.tech` (only `'deep'` counts; a Deep Tier game without Deep Tier content plays tick for tick like Classic, the setting is hashed); `e.T` is the type until research changes it, never enumerable; research with an effect changes only its seat's types (old and new units, combat range), `refreshTypes` rebuilds the same; `canResearch` at the named structure, faction, Deep Tier, tier 3, `@key` requirements, a refused command costs nothing; light and structure bonus damage; minimum range for attack, attack-move, idle and hold (never fires inside it, steps away for 1 s then drops the target, hold never moves, an immobile unit drops it at once, the timer hashed only while it runs, a step-away cut short by a new order or a dead target leaves no timer behind and a stale one starts anew); a shield-delay effect reaches the faction's units, not its structures; scenario kits follow the tech rule; `trainBlock` (Deep Tier only, the limit with alive and queued units, 1 with 5+ players, the system spawn); `castBlock` reasons (inherited names refused); the AI `tier` key (clamped), Deep Tier units trained only in a Deep Tier game, within the tier, never by Easy, research only at its structure and within its tier (`upgradeTier`; a closed Deep Tier key is passed over, not saved for); `aimatch --hash` output format and repeatability; `aimatch` refuses a mistyped `--set` key, a non-integer value and an unknown `--tech`; `stress.mjs` phases and counters, and `--no-prof` | G13, N1, P4 |
| Deep Tier M3 (tier 3 and research) | `test/data.test.js`, `test/deep-foundations.test.js`, `test/card-slots.test.js`, `test/determinism.test.js`, `scripts/e2e.mjs` | the three tier-3 structures (names, `deep: 3`, nothing trained, no `producer` tag, last in the worker's build list, reachable) and every research reachable through the tech tree, with distinct hotkeys per structure; each M3 research changes exactly what its card says, for its own seat (Resonant Shields: Lumen units, not structures); `researchBlock` is the card's reason ("Requires Crane Hall", "Deep Tier only"); W/A III hidden in Classic; the computer builds its tier-3 structure and researches W/A III in long Deep Tier games (Normal and Hard), never in Classic or on Easy, and tier-3 research only after its structure; Hard takes its faction research in the order of its army mix (Hawks: Afterburners first; Riflemen: Long Barrels), Normal keeps its list; no research changes damage, cooldown, a structure or crosses the melee line (the 3.1 follow-ups' guard); the build pages (Classic one page; Deep Tier: Advanced on slot 6 with V, the second page with the air and tier-3 structures, Back one page at a time, every Classic slot kept, at most 9 buttons per page in every faction and setting); a Deep Tier game with every M3 research and the tier-3 structures is deterministic and integer and hashes the research; e2e: the Tech control with heading, description and "Easy plays Classic", the pause menu line, the Advanced page by mouse and keyboard and on phone landscape and portrait (44 px), the locked Weapons III and the research icons, research by touch (a hold shows the effect or the lock's reason, a tap researches, 44 px), the Crane Hall placed with ✓ by touch, the result screen's tech line, the Deep Tier tag in the public games list, the How to play research tables; M3 review: saving for Deep Tier research never holds back flux the computer lacks (Riflemen keep training while Weapons III waits for flux, two free Armories save for one item), a lost tier-3 structure is rebuilt, Normal starts its tier-3 structure at 10:00 or later on Kettle Yard and Tallow Drift while Hard may start before, tier-3 research already running finishes when the structure is lost but a new one cannot start, deployed forms carry unique fixed `formCode`s (a type's place in TYPES never reaches a hash) | G13, G14 |
| Deep Tier M4 (casters and abilities) | `test/abilities.test.js`, `test/resume.test.js`, `test/rooms.test.js`, `test/determinism.test.js`, `test/combat.test.js`, `test/card-slots.test.js`, `test/gestures.test.js`, `test/input-mode.test.js`, `test/palette.test.js`, `test/deep-foundations.test.js` | energy (start, gain on `(tick + id) % 25`, only casters; Deep Chorus raises the cap and the start, existing casters keep theirs); `castBlock` reasons (a cooldown's "Ready in" too) and inherited names refused; smart cast (nearest eligible caster, ties to the lowest id, a pending cast is passed over, so two presses pick two casters); the `cast` command refuses other seats, unknown and automatic abilities, Classic games and bad points; the cast order (walk into range, wind up standing still, re-check, pay, event inside the step; Shift queues it; a new order during the wind-up cancels it unpaid); Brace, Rotsap, Shatter Tone, Weld, Refrain and Sapflow with their `data.js` numbers (`BALANCE.md` 14); the computer casts only at what its own units see (Normal and Hard); statuses never add up (strongest wins); the hash covers energy, ready ticks, wind-ups and statuses and a Classic game never sets them; casters on patrol step toward a wounded friend and never cast aimed spells, on guard heal their ward first and never chase; the blast definition (splash and 2+ tiles of reach: Grenadier and Strider, not the Thrasher's cleave); spell buttons in slot 5 (key Q, Deep Tier only, workers win in a mixed selection, the reason and the countdown on the face); `castTapStep` (place, cast, move the ring; a 22 px finger minimum on the ring); the cast hint per input; status colours apart from player colours and accents; `stress.mjs --casters`; a scripted three-faction Deep Tier fight that casts every ability (Brace, Rotsap, Shatter Tone, Weld, Refrain, Sapflow) replays identically and keeps integer state (`ADVANCED.md` 10.2); since the M4 review: Hard's tactics leave a caster's cast alone and never give it focus fire, the computer never casts one spell twice on one area, a structure site sees 4 tiles for its casts, a wind-up no order of its own started is dropped, the range is re-checked at release, the card's Rotted armour, a Deep Tier game with casts rebuilt from its log (`resume.test.js`) and `cast` relayed by `RoomHub` (`rooms.test.js`) | G13, G15, N1, P4 |
| Deep Tier M5 (utility units) | `test/utility.test.js`, `test/determinism.test.js`, `test/resume.test.js`, `test/rooms.test.js`, `test/ai-micro.test.js`, `test/card-slots.test.js`, `test/combat.test.js`, `test/data.test.js`, `test/unit-art.test.js`, `test/palette.test.js` | deploy and pack keep supply, health and shields, swap `e.t` (hashed through `formCode`) and `e.T`, take the switch time (Quick Anchors: 0.75 s); a deployed form never moves, chases or leashes, is not pushed, fires only within its reach, an attack in reach fires from where it stands, and any other order gets a pack in front of it with the rest of the queue kept (pack-first); Hold freezes the form against the automatic switch; the Jackrig anchors by itself against flyers (not with ground units within 5 tiles) and packs when ground units come; Burrs slow 30 % for 2 s (Clinging Burrs: 50 % against flyers), strongest wins, never stacked; the Ring strikes every enemy ground unit within 3 tiles, full within 1.5 and half beyond, workers half, flyers never; on patrol a Jackrig stops and anchors when flyers come, stays while one was near in the last 3 s, then packs and resumes the leg, and a deployed form given a patrol packs first; the card's slot 4 (Anchor or Pack, key D) and the research slots; a scripted three-faction fight with every utility rule replays identically and keeps integer state; a game with switches rebuilds from its log; the `cast` form switch relayed by `RoomHub`; Hard's tactics leave a deployed or switching unit alone and `utility()` anchors and packs 3 s after the flyers left; a Rifleman kites a Carillon and a Hard Carillon takes the melee targets it can catch; a deployed form is not pushed while it fires from an attack order or stays anchored on patrol; a queued switch goes in front of Hold (and is refused behind Patrol or Guard); a pack-first is not restarted by orders re-issued every 10 ticks; a guard given to an anchored unit packs it first; an attack on a flyer out of the anchored reach walks into reach and anchors (and gives up a flyer that flies off); a flyer out of reach neither anchors a Jackrig nor keeps it planted against ground units, on patrol too; a patrol resumes without skipping its point; `utility()` never anchors a unit walking a move or healing; the Ring halves on Braced units and hits a structure target in full; the Ring's colour clears the player colours, accents and statuses | G13, G15, G16, N1, P4 |
| Automation A1 (Patrol and Guard) | `test/patrol.test.js`, `test/patrol-view.test.js`, `test/card-slots.test.js`, `test/determinism.test.js`, `test/resume.test.js`, `test/rooms.test.js`, `scripts/e2e.mjs` | `AUTOMATION.md` 2 and 8.5: a new route from the group's centre snapped to walkable tile centres, bad input refused; `add` up to 8 points (copy-on-write when shared, the first point always a new route); Queue rules (after finite orders, replacing a trailing endless order); 3-point loop, 2-point back-and-forth, a queued move after the leg; a group of 10 laps keeps one leg index and stays together; the point budget to the exact refusal text and freed points; Guard validation and `noAuto` (the tutorial); forged `auto`/`until`/`gov`/`source` fields ignored; leash labs with one and two raiders baiting in turn (never more than `sight + 2` from the leave point), give-up after 2 s and the 3 s lockout, returning units take only targets in range; a guard answers an attacker of its ward and holds its post, follows a unit ward and stands when it dies; Engineer repair (90 %, under fire skipped on patrol but repaired on guard, the cap, the ore floor silent and raised by walking builds); Thornkin and Lumen workers never fight and wait while the group fights; an unreachable point is skipped and shown, while a leg round a wall (walking away from the point first) is walked, not skipped; a game that never patrols hashes as before, replays are deterministic and integer; the status lines and glyphs (walking, fighting, returning, waiting, skipped, repairing, repair paused, guarding, cannot repair allies), Stop patrol on the hold card, the mode bar text, the Patrol-mode point rule (`patrolPoint`: only the first point without Queue guards a friendly, later points are ground, a ninth is refused), routes drawn for own and allied units only, no `setLineDash`; Patrol in slot 8 (P) on every unit card of every faction in both settings, 9 buttons on the Forge worker card, hidden under `noAuto`; rooms relay `patrol` and `guard` with the sender's seat; e2e: P and a click, Shift-clicks for a 4-point route and the release of Shift, the route cursor, a click on the hub guards it and the guarding Engineer repairs the damaged hub, Esc and a right click (no order sent), the status lines, Alt shows every route and tether (none without it), F2 leaves patrolling units out with its count; by touch on a phone and an iPad: the 44 px button, the mode bar, one tap, Queue for numbered points, ✕ (phone) or Queue off (iPad) ends the route, Rings shows every route with nothing selected, a tap on the hub guards it ("Guard Command Yard"), the hold card's status line and Stop patrol (44 px) | U1, U2, G1 |
| Automation A3 (Base Autonomy Defend) | `test/defend.test.js`, `test/automation.test.js`, `test/govview.test.js`, `test/card-slots.test.js`, `test/determinism.test.js`, `test/resume.test.js`, `scripts/raidlab.mjs`, `scripts/e2e.mjs` | `AUTOMATION.md` 5.2-5.7, 7.1, 8.5: per faction on three maps, one producer, one tower before any attack (two at once for a Skitter garrison), a 12-supply garrison on guard trained at that producer, everything inside the base area, never a main building or research, no `err`, the base Engineer (Forge); the raid lab (every faction pairing on Ember Basin, Ashen Crossing and Heather Folds holds a 10-supply raid, the garrison never beyond the area plus 12 tiles); no map-hack (an unseen air group changes no status line, mix, threat or tower spot; seen, it alerts); the seen memory's `vision.js` rules (a site sees 4 tiles, allied sight, structures remembered until seen gone); raising and lowering (the activation line, the garrison handed back idle, producer and tower untagged, no flux at Upkeep, the seen memory dropped), the 3-base limit and its card reason, Add funds with flux; hub loss with a garrison; your queue at the base producer first; the hook exception path (switched off once, or thrown under `rethrow`); ore and flux ledger invariants over 24 random scripts; caretaker pause and release; Defend on and off before a think hashes as never set; every new status text exactly; determinism and replay with a Defend base; A3 review: no room for a tower (the garrison still fills, `nospott`, 100 ore kept), seen air a Skitter garrison cannot hit draws no sortie, Defend off and on again adopts the producer, towers and idle units (nothing built twice, every faction), flux funds clamped to the flux cap (mined out, full), each limit counts its target level, Limited relays Defend and refuses Full (`rooms.test.js`); the raid lab counts a base held only with half its workers and hub health; e2e Defend by mouse, by touch (phone, iPad; the activation line's cost fits the phone strip) and the lobby Limited setting | U1, G1 |
| Maps | `test/maps.test.js` | exact symmetry (every turn, and the mirrors on 8-player maps) of terrain, resources, bases and starts; fewer players than starts spread out evenly (2, 3, 4 seats on 8-player maps); all starts mutually reachable by ground; every base has room for its hub and is reachable; resources don't overlap; every map (the seven campaign maps too) names a known theme; the design rule of each newer 8-player map, from ground paths between hub squares (Basalt Floes: no private natural, every expansion equally near two starts; Heather Folds: team-mates close and everyone else far, a natural each and a shared forward base per pair; Wardstone Ring: walled valleys, neighbours far by ground, eight basin bases) | G11, CA14 |
| Pathfinding | `test/path.test.js` | flow-field distances on hand-made grids, no corner cutting, cache invalidation when the grid changes, steering; lazy fields read the same values as complete ones, also across grid changes; maps over 128×128 get the bigger cache, the 40-tick grace and the smaller build budget | N2 |
| Workers through own structures | `test/worker-pass.test.js` | seat views: own structures walkable for that seat only, resources and terrain block everyone, the owner's view never invalidates on its own construction, unfinished fields keep their grid; an Engineer walled in by its own ring walks out and builds outside while a Rifleman and another seat's worker stay in; a worker stops and stays inside its own structure, an enemy one never enters; melee attackers never stall on a worker inside its structure (they bite it from the wall or hit the structure; an attack order on it turns on the structure; ranged units still shoot it); own workers step out of a new structure's footprint; separation never pushes a non-worker into a structure; views change no result (determinism) | N2 |
| Economy | `test/economy.test.js` | gather/deliver cycles, income per worker in range, extractors (one worker inside at a time), node depletion and re-targeting, return order, rally to resources | G3 |
| Salvage | `test/salvage.test.js`, `test/card-slots.test.js`, `test/wallin.test.js`, `test/rooms.test.js` | 5 s countdown, 50 % refund (floor), free start hub and kit structures refund nothing, stop by re-issue, nothing when destroyed mid-way, never the last structure, Thornkin Grub back, queue and research refunded in full, integers and hashes; the card's plan text and locks; the wall-in and walled-in floods (and their cost on 160×160); rooms relay the command | G4 |
| Rift Pulse | `test/pulse.test.js`, `test/commands.test.js`, `test/rooms.test.js` | 5000 ore taken exactly once (also with two presses in one turn), not enough ore / unfinished hub / non-hub / enemy hub / salvaging hub / active window / cooldown refused with nothing spent, `pulseUntil`/`pulseReady` values, the reveal ends after exactly 10 s, the `pulse` event once on the cast's tick, `noPulse` (the tutorial carries it), `pulseDots` gives enemy positions only (sites too, never allies or neutral, numbers only) to the caster and allies, the same fight with and without a pulse (no vision or targeting change), identical hashes and integer state, the hub card button (slot 12, P, two presses, locked with the reason, absent with `noPulse`); rooms relay the command | G12, N1 |
| Construction | `test/build.test.js` | all three construction styles, cost paid at placement, placement rules (vents, hub spacing), tech checks, 75 % cancel refund, supply cap and the 200 limit | G2, G4, G5 |
| Combat | `test/combat.test.js` | damage formula (armor, armored bonus, upgrades, minimum 1), shields absorb first and recharge, regeneration, splash for 50 % on enemies only, air/ground rules, target priority, towers, hold position, attack-move, research effects | G6, G7, G8 |
| Commands | `test/commands.test.js` | foreign ownership ignored; garbage input never throws or changes state; train validation; system AI takeover, and its release by `{t:'human'}` (system seat only, `aiRelease`, the seat can be covered again); a `NetSession` hands both events to the HUD although `step()` clears `game.events`; surrender; victory and teams | N5, G8, G9, P3, P6 |
| Determinism | `test/determinism.test.js` | identical hashes from identical inputs (including AI games, a Deep Tier AI game, a Deep Tier fight casting every ability, and a seat covered by a computer then released); every number in the state is an integer after a long game, and in a Deep Tier game also every effective type (`e.T`, `game.eff`, which the walk cannot see otherwise) | N1 |
| AI | `test/ai.test.js` | each faction's Normal AI beats an idle opponent; AI-vs-AI games end; Hard beats Easy in most seeds; 4-player free-for-all runs clean; 8 computers mine, build and train on every 8-player map | P4 |
| AI tactics | `test/ai-micro.test.js` | Hard's unit tactics on small setups: focus fire with just enough damage on a dying enemy (the rest take the next target), a damaged unit that heals walks out and comes back healed (Lumen as soon as its shields are full; a Forge machine walks to a nearby base and is repaired by an engineer, and far from a base stays), one that cannot heal or would be run down stays, kiting a melee chaser while reloading, stepping away from neighbours when a splash weapon aims at it; melee target choice (Deep Tier M2: a weaker enemy it can catch a few tiles away, not an equally fast ranged one it does not touch, not one behind a wall, a tower or a worker only when touched, a touching enemy over a slightly weaker one two tiles away, a walker leaves the kill to a shooter in range, and none of it for the campaign's Apex, `fxHard: false`); Hard Thornkin's doctrine (a melee unit ahead of its army falls back before a melee line, not before a ranged target or a worker, and Lumen's does not; a hurt Spitter under ranged fire steps out of reach while reloading, not when healthy or about to fire, and not a Lumen unit; no Skitters trained); Easy and Normal replay recorded hashes (unchanged); Hard replays recorded hashes (four games: two Classic of 8 minutes, a Classic and a Deep Tier Thornkin-Lumen game of 12 minutes that pacing changes); the Chapter 1 finale (Deepbriar, Apex) replays the hashes of the code before M2; Hard against Hard is deterministic with integer memory, and units pulled out of a real fight come back with at least twice their health | P4 |
| Rooms | `test/rooms.test.js` | lobby, seats (8-seat rooms with 8 colours and teams, computers numbered by seat, the people limit on a shrinking map), validation, start and seat mapping, turn relay with the seat stamped by the server (no spoofing), client commands in `SYSTEM_CMDS` dropped (also `human`), rate limits, rejoin with history within 60 s with "lost connection" / "is back" notes, a computer covering a seat after 60 s and the owner token reclaiming it (also after the identity was deleted, from a new page; released once with `{t:'human'}`), leave is permanent, one player's `over` cannot end a game while a seat waits for its owner (the owner reports too, a report from before the drop counts, the claim ends with the room), the people limit (map players + 1, a covered seat counts, players who left a finished room do not), the list with running public games, watcher chat isolation, the host's public toggle, spectators, desync detection, chat, cleanup. Restarts (`RoomStore` in a temp dir): a restart restores the same turn, history, setup, seats and the commands queued at shutdown, the restart note, the room listed again, paused until every player is back (no turn, no computer), then the first live turn follows the history, twice over; the 60 s grace then a computer covering the absent seat (claimable, also across a second restart); another simulation version refused for the seat, for watching and for a lobby (a new identity, the seat untouched) while the same version resumes; 0600 files in a 0700 dir, lobbies and finished games leave no files, an expired restored game removes them; a torn last line ignored and cut off, a bad line or a gap ending the log there; pruning of files older than 24 h, orphan logs, temp files and broken or unknown headers; a hub without a store writes nothing and stops on shutdown. The tech setting: Classic by default, host and lobby only, `bad-tech`, listed, a Classic start setup without a `tech` key and a Deep Tier one with it; restored after a restart, and a header whose `tech` is unknown or disagrees with its setup is dropped | P2, P3, P5, P6, P9, P10, N3, N4, N5, N7, N8 |
| Server | `test/server.test.js` | `server.js` on a random port: `/healthz`, `/status`, static files, path traversal refused, a real two-client WebSocket game start and command relay; a running public game listed to watch, a watcher joining, a closed socket reconnecting to its seat with its token (the watcher gets the `drop` note) and its command relayed; with `RIFT_DATA`: SIGTERM exits cleanly after the restart note (close code 1012, the token never logged, 0600/0700 files), a new process restores the game, the token gets its seat and the history up to the last turn sent, the clock resumes at that turn, orders work, another `sim` is refused | N4, N6, N8 |
| Scenario | `test/scenario.test.js` | a setup without a scenario hashes as before and an empty one changes nothing; each seat-kit field (`start`, `ore`, `flux`, `workers`, `gather`, `up`, `pre`, `units`); start fallback for every seat; unknown ids ignored; pre-built structures raise no `built` event; same hash twice and integer-only state; `spawn` and `grant` only from seat −1; `aiTune` whitelist and effect | CA13, N1 |
| Resume | `test/resume.test.js` | a game rebuilt from `{ setup, log }` (with system commands) reaches the same hash at the same tick; another build id or a hash mismatch reports a restart | CA12 |
| Campaign rules | `test/campaign-rules.test.js` | supply and every cut case; strikes (targets, outcomes, skip after a defence won); the enemy phase order and determinism; a legal operation always exists; Anchor never struck; the Bloom, Wren Hold's deadline, the Gathering; the three Accord stances, corridor and offer; Board favour and dispatches; relief and fought defeats; scripted policies finish in the turn counts of 4.2 | CA3, CA6–CA9, CA18 |
| Teaching order | `test/campaign-teaching.test.js` | the balanced route turn by turn: every report has at most one beat and two status lines, and names no rule or header element before its turn | CA10 |
| Battle builder | `test/campaign-setup.test.js` | 14 systems and 22 lanes; starting strengths of 3.3; the Brink example of 5.7; every card number equals the setup; every system (in supply, cut off, support 1–3, Bloom 0–3) and every defence (Garrison 0–3) builds a game with nothing skipped, room in supply and the same hash twice; timings from the merged `aiTune`; the measured rows of section 6 and their marks within one band; the five overrides apply only to their battles | CA4, CA5, CA16, CA19, CA21 |
| Campaign flow | `test/campaign-flow.test.js` | the controller's pure parts: tutorial into turn 1, briefing and launch, won, lost and withdrawn battles, resume matching, and two whole campaigns to the epilogue with every screen's text checked | CA9, CA10, CA12 |
| Story | `test/campaign-story.test.js` | every script entry names a known speaker, trigger kind and type; radio lines at most 110 characters, briefings at most 50 words; every system has a briefing and both debriefs; every beat has text | CA10, CA17 |
| Director | `test/director.test.js` | each trigger kind fires once on a hand-made game; story lines never dropped; event queue limits and gaps; a negative battle seed picks a valid bank variant; the comms setting; snapshot and restore | CA11 |
| Tutorial | `test/tutorial.test.js` | deterministic setup; a bot completes every step in order and wins within 15 game minutes; the failsafes of 7.5; an early win jumps to the debrief; save and restore of the step | CA2 |
| Chapter 2 text, teaching, Proving (C3) | `test/campaign2-story.test.js`, `test/campaign2-teaching.test.js`, `test/tutorial-proving.test.js`, `test/director.test.js` | `CHAPTER2.md` 11.5: Chapter 2's length limits, speakers, legacy variants, Burl's and Orune's rules and OKLab distances; one strategic idea per turn and one new thing per battle on every policy route, latest turns, at most one leftover at a finale, every tag's tip; `createTutorial` with Kettle Yard's and the Proving's tables, the Proving played by mouse and by the touch two-step cast; the director's `met`, `goalLeft`, `goalTime`, `tagHp` and `tagLost` | CA10 |
| Tips, store, star map, radio | `test/campaign-tips.test.js`, `test/campaign-store.test.js`, `test/starmap.test.js`, `test/comms.test.js` | tips once per profile and one at a time; save round trip for all three keys, bad data never throws; star-map view fitting, lanes, keyboard navigation, the advisor line, the enemy phase played backwards, strike label placement; the touch story card dismisses | CA11, CA12, CA15 |
| Difficulty levels | `test/difficulty.test.js` | the computer player's `period`, `prodUp` and `workUp` (defaults play the same game and draw nothing from its random stream; decisions only every `period` ticks; idle production and workers; integer memory, same hash twice); `autoWorkers` (trained up to the count, 3 supply left free, a hub being dismantled passed over, the first Easy battle has supply free at 3:00, mining, rally on the ground ignored, clamped); Hard has no difficulty row; Easy and Standard rows on the card equal the setup (strength, Command step, tuning, cut, towers, the Gathering cap, your extra kit, ¾ speed); overrides only on Hard; every measured row builds on every level with nothing skipped. Level save migration in `campaign-store.test.js`, the medal rules in `campaign-rules.test.js` | CA4, CA16 |
| campaignsim helpers | `test/campaignsim.test.js` | band arithmetic, every measured row builds, targets name real rows, policy first moves, Pact signing (no battle is simulated) | CA16 |
| Range rings | `test/ranges.test.js` | the ring radius is the weapon range plus own radius (a tower: half its width) and matches the sim's reach for units (`gap`) and towers (`towerFire`); melee gets none; the union outline (`unionArcs`: inside circles vanish, wrap through angle 0, random unions); `drawRings` paths and dash reset; the sight ring is the edge of the vision circle (a site sees 4 tiles); only the three towers are armed structures; the ring settings (defaults, bad stored data, round trip, what All / Selection / Off and Sight draw); `knownTowers` (own and allied always, enemy only seen now or remembered where last seen, never an unseen one; a spectator knows all); `towerReaching` equals the sim's `towerFire` rule for every footprint size on a 31×31 grid | U1, U3 |
| Browser smoke | `scripts/e2e.mjs` (`npm run e2e`) | in headless Chrome: home page, skirmish starts and simulates, an 8-player skirmish at phone width (8 rows, teams 1–8, colours, 7 computers), canvas renders, command card, keyboard build menu, placing a structure with real mouse events, right-click orders, the pause menu, surrender and the result screen, an online room with a computer seat running in lockstep, the online connection dropping (the claim token stored, the banner, the game waiting for the server, "You are back in control.", a hold order applied after the reconnect), a new page (a new document via about:blank) with only the claim token taking the seat back, Leave while the connection is down clearing the claim and not coming back after the reconnect, the running game listed with Watch and the watcher count, a watcher reconnecting to the same game, the server restarting like a deploy (its own server on the same port with a temp `RIFT_DATA`: the "Server restarting" banner, the reconnect into the same seat of the same game, the game running on with the unit from before, a move order, a reload catching up into the seat), the About reference, no console errors, the tech setting (shown to everyone as "Deep Tier (preview)" with its heading, description and "Easy plays Classic"; a Deep Tier skirmish, its pause-menu line, and a lobby switched to Deep Tier by the host start Deep Tier games), the Deep Tier build pages and research card (mouse and keyboard; phone landscape and portrait by touch), the About page's research tables. Salvage by keyboard and mouse (X X, Stop, the armed state not carried to another selection) and by two taps on the card and the hold card, Rift Pulse (P P on the hub: locked without the ore, 5000 ore spent, the reveal message, dots counted on the minimap and on the unseen enemy base, a second cast refused), the wall-in ghost refused once then built, the walled-in tip. Range rings: a selected squad (one outline, and its sight ring), a worker (sight only), an enemy, a tower ghost; hovering an enemy tower and one remembered in the fog, Alt held and released (and no rings left after it), the rail's Rings toggle, the info card's ring, placing a supply structure inside a known enemy tower's reach (its ring and an orange ghost) and outside (not orange), the menu's Range rings Off and Sight rings Off (nothing drawn, stored in `rift.rings.v1`) and Selection. Campaign: a new campaign on Easy (the level, Why? rows, ¾ speed, automatic workers, the menu row locked in battle), the tutorial's first steps, save and resume at the same step, the panel never covering a highlight at phone size; a new campaign to the star map, a battle won through debrief and enemy phase, Save and exit then Continue, Withdraw, a run to the decision and epilogue, briefing and debrief at phone size | U1–U3, U6, U7, P1, P2, G4, G12, CA1, CA2, CA12, CA15, CA19a |

## Balance procedure

`node scripts/aimatch.mjs` runs AI-vs-AI matchups headless. Faction balance is played with
`--all normal --mixed --maps two --seeds 1-24 --jobs 2` (the six non-mirror matchups on every 2-player map, a table
per map and pairing with both seat orders); the target is 35–65 % per pairing and map, and `docs/BALANCE.md` holds
the reference tables and the reason for every number changed. After changing numbers in `data.js`, rerun it, record
the result there, and run `npm test` (`test/ai.test.js` has the fixed balance assertions). Difficulty levels are compared with `--all hard --vs normal` (every pairing in both seat orders, a
summary per pairing and per faction) and `--jobs 2` to play games on worker threads.

**8-player maps.** `node scripts/aimatch.mjs --map saltire --seeds 1-3 --max 25` fills every seat with a Normal
computer (factions cycle) and prints, per game, the winner, the length and the simulation cost in ms per tick
(average, worst game minute, worst tick). Every game should end with a winner, no faction should win them all, and on
an idle machine the worst minute should stay near 4 ms per tick (the browser also renders; 20 ticks per second).
Reference, 2026-12-15, 3 seeds per map on a busy 4-core host: every game ended in 13 to 19 minutes; worst minute
3.0 to 4.1 ms of CPU per tick, 7 to 12 ms of wall time while other jobs shared the CPU. Use `--teams 0,0,1,1,2,2,3,3`
for four teams of two.
Reference for the three newer maps, 2026-12-22, two games at a time on the shared host, 30-minute cap: 8 Normal and 8
Hard computers in a free-for-all, seeds 1-3 each, on Basalt Floes, Heather Folds and Wardstone Ring, beside Cinder
Saltire and The Sluiceworks played the same way; on Heather Folds also 2v2v2v2 and 4v4 (seeds 1-2, both levels), and 4
more on Basalt Floes after its outcrops were added. These rotated factions with the seat (faction number seat + seed,
modulo 3), so neither seat nor faction results can be read from them. All 42 games ended with a winner, in 10:09 to
20:45 (newer maps 10:09 to 17:55, the shortest the team games on Heather Folds); Normal seats took their second base
at 7:00 to 7:45 in most games, Hard ones mostly at 9:30 to 10:30 (7:30 to 9:50 on Heather Folds), and only 2 to 5 of 8
Hard seats before the first knockouts, as on the older maps. Average 0.6 to 1.1 ms per tick and worst minute 1.0 to
2.5 ms on the newer maps against 0.7 to 0.9 and 1.5 to 1.9 on the older two; units without progress on a move for 30 s
(mostly fighting on an attack-move) 0 to 12 per game, as on the older maps (0 to 10). Heather Folds' naturals then
moved one tile, from (10, 22) to (10, 23), and the games below use the final maps. Then, with every seat on one
faction (`--p forge:normal,...` × 8, each faction in turn): 18 Normal free-for-alls (seeds 1-2 per map and faction)
all ended, in 12:28 to 26:16, with winners spread over the seats (5, 0, 3, 3, 1, 2, 2, 2 for seats 0-7); in 6 Normal
2v2v2v2 games on Heather Folds (seeds 3-4) seats 2+3 won 3, 6+7 won 2, 4+5 won 1 and 0+1 none, a possible seat effect
of the AI or the engine recorded in `BACKLOG.md`. Average 0.55 to 0.96 ms per tick, worst minute up to 2.2 ms.

**Campaign balance.** `node scripts/campaignsim.mjs` (not in CI; at most `--jobs 3` on the shared host) plays
campaign battles with a stand-in in the commander's seat, with two profiles (default and patient; the better one
counts). After changing any number in `src/campaign/map.js` or a kit rule in `setup.js`:

1. `campaignsim odds --seeds 8 --cache <file>` and compare with `CAMPAIGN.md` 9.3: it prints each row's band
   beside its marks and lists the rows outside the targets of 9.2. Rerun the rows a decision hangs on with
   `--seeds 16` (the cache plays only the new games).
2. `campaignsim policy all --seeds 6`: the north, Pact and war policies must still finish, by different final doors.
3. Update the section 6 tables and 9.3 in `CAMPAIGN.md`, the expected values in `test/campaign-setup.test.js`, and
   `overrides.js` if a battle's formula is two bands from its measured band (`odds --emit`).

## Deep Tier gates (`ADVANCED.md` 10.3, 11.2, 11.3)

**Classic must not change.** Every Deep Tier milestone keeps Classic byte-identical: the recorded hashes in
`scenario.test.js` and `ai-micro.test.js`, and `aimatch --hash` (one line per game: hash, winner, ticks; sorted, no
timings) compared with `cmp` before and after on the six 2-player maps:

```
node scripts/aimatch.mjs --hash --jobs 2 --all normal --mixed --maps two --seeds 1-4    # 144 games
node scripts/aimatch.mjs --hash --jobs 2 --all hard --mixed --maps two --seeds 1-4      # 144 games
node scripts/aimatch.mjs --hash --jobs 2 --all easy --vs hard --maps duel,crossing --seeds 1-2   # 72 games
node scripts/aimatch.mjs --hash --jobs 2 --map saltire --p forge:hard,thorn:hard,lumen:hard,forge:hard,thorn:hard,lumen:hard,forge:normal,thorn:easy --seeds 1-2
```

**Chapter 2** (since C7, `CHAPTER2.md` 8.3 item 8): after any Deep Tier balance or computer change, `nice node
scripts/campaignsim2.mjs smoke --jobs 2` (12 rows, about 250 games, played without a cache) must print every row in its
recorded band (`LEVEL_DOC2`; unchanged code reproduces it exactly); it exits 1 when a band moved.

**Performance** is compared in interleaved runs (old, new, old, new...) in CPU time, from a copy of the old tree
(`git archive`): `scripts/stress.mjs --src <old>/src` against the new `src` (the forced clash: 8 armies of about 100
units on Cinder Saltire, 40 warm-up ticks, 200 measured, median of 3 runs), and 8 Hard computers on Cinder Saltire for
the first 10 game minutes (seeds 1-6). `stress.mjs` prints the share of each phase of `step()` and per-tick counters
(shots, deaths, target searches, steering calls through `game.prof`; statuses, delayed hits and zones join them when
those systems exist). For a speed gate against code older than the phase hook, run the new code with `--no-prof` too,
or the hook's own cost (about 5 %) counts against the new code.

**M0 + M1 results (2026-12-22),** the code before (commit `5413383`) against the Deep Tier foundations:

- Recorded hashes in `scenario.test.js` and `ai-micro.test.js` unchanged.
- `aimatch --hash`, the four commands above (362 games): byte-identical output from the old code and from the new
  code twice (`cmp`).
- Stress clash, Classic roster (728 units placed, 575 after the warm-up, 225 at the end, 3,519 shots, 350 deaths):
  median CPU per tick 1.91 ms old, 1.93 ms new (**+1.1 %**; 4 interleaved pairs on a quiet host); an earlier 6 pairs
  while a balance run shared the host: 3.39 and 3.35 ms (-1.2 %). The worst single tick swings by 30 % from run to
  run and is not a gate. Phases (new code): separation 55 %, units 39 %, AI 3 %, regeneration 2 %, structures 1 %,
  the rest 1 %.
- 8 Hard computers, Cinder Saltire, first 10 game minutes, seeds 1-4: 1.018 ms per tick old, 1.019 ms new (**+0.1
  %**), worst minute 1.98 and 1.99 ms; the same final hashes. With a balance run sharing the host (seeds 1-6): 1.485
  and 1.443 ms (-2.8 %).
- `npm run shots` (units, buildings, battle, teams, teams-far, game8; 2 interleaved runs each, ms per frame, old →
  new): 1.54 → 1.30, 0.90 → 0.77, 4.40 → 4.36, 4.03 → 4.09, 16.47 → 17.16, 6.21 → 6.13; all inside the run-to-run
  spread (teams-far moves 15.5 to 17.8 between runs of the same code).
- Classic balance baseline for the later gates: `BALANCE.md` 8.
- Completeness pass (the AI's research tier, `game.prof` counters, the info card signature): the four `--hash`
  commands again byte-identical with the old code's output (362 games); stress clash, 8 interleaved pairs, min of 3
  runs each: 1.69 ms old, 1.62 ms new (the new code is not slower; the host was shared). `npm run e2e`: the touch
  step "a location alert ... is tappable" failed now and then on the old code too (it tapped the alert before the
  lane, arbitrated at the HUD rate, showed it); it now waits for the alert to be visible.
- After the review fixes (minimum-range timer, effect checks, kits, shield delay): the four `--hash` commands again
  byte-identical with the old code's output (362 games). Speed, 4 interleaved pairs, both sides without the phase
  hook (`stress.mjs --no-prof`; load average about 3): stress clash 1.98 ms old, 1.84 ms new; 8 Hard computers 1.010
  and 1.008 ms per tick with the same hashes. Not slower.

**M2 results (2026-12-22),** Hard's close-range tactics (`BALANCE.md` 9 has the tables). M2 changes Hard on purpose,
so the Hard `--hash` line above changes and Hard hashes were recorded in `ai-micro.test.js` (a new test: two
Classic games of 8 minutes, and a Classic and a Deep Tier Thornkin-Lumen game of 12 minutes that pacing changes;
none was recorded before); everything else must not move. Figures for the final code (after the completeness pass
and the review fixes):

- Normal vs Normal (`--hash --all normal --mixed --maps two --seeds 1-4`, 144 games) and Easy vs Normal (`--hash
  --all easy --vs normal --seeds 1-4`, Ember Basin, 72 games): byte-identical to the code before (`cmp`). In the
  completeness pass also `--hash --all normal --tech deep --maps duel,crossing --seeds 1-2` (36) and an 8-player
  Normal and Easy game on Cinder Saltire (`--map saltire --p ...`, seeds 1-2). The recorded Easy and Normal hashes
  in `ai-micro.test.js` and the scenario hashes unchanged.
- Hard vs Hard, `--all hard --mixed --maps two --seeds 1-24` (864 games): Forge-Thornkin 52 %, Forge-Lumen 66 %,
  Thornkin-Lumen 51 % (94, 62 and 16 % before); 3 of 18 cells outside 30-70 % (12 before). Gate: Thornkin pairings
  within 30-70 % on totals, met.
- Hard vs Normal, `--all hard --vs normal --maps two --seeds 1-8` (864 games): Hard 91 % (90 %); Forge 267-19 (2)
  and Lumen 264-23 (1), as before; Thornkin 258-30 (248-38 (2)). Hard Thornkin over seeds 1-24 (`--all hard --first
  thorn --vs normal`): 90 % (87 %). Gate "unchanged or better" for every Hard faction: met.
- Easy vs Hard, `--all easy --vs hard --maps two --seeds 1-4` (432 games): 1-427 (4), as before.
- Campaign: the Apex commander plays Hard exactly as before M2 (`fxHard: false`). 14 Deepbriar battles (seven rows,
  two seeds, 12 minutes) hash identically to the code before M2, and `ai-micro.test.js` replays the two-door
  finale's hashes recorded with that code, so `CAMPAIGN.md` 9.3 and the `campaignsim` rows stand.
- 8 Hard computers on Cinder Saltire, 15 minutes, seeds 1-2, run alternately with the code before M2: 0.61/0.55 and
  0.60/0.54 ms per tick against 0.68/0.52 and 0.69/0.52. Not slower.
- `npm run e2e`, all 44 steps: passed (the only player-visible change is a paragraph in about.html). The step
  "campaign: win through to the decision" sometimes times out waiting for the Rootfall battle, on the code before
  the review fixes too (BACKLOG). No art changed, so no `npm run shots` comparison.

**M3 results (2026-12-22),** tier 3 and research (`BALANCE.md` 10 has the balance tables), the code before (commit
`1e4d360`) against the final M3 code:

- Recorded hashes: every Classic one in `scenario.test.js` and `ai-micro.test.js` unchanged. Deep Tier hashes
  recorded on purpose: the 12-minute Hard Thornkin-Lumen Deep Tier game re-recorded (its first five checkpoints, before
  any M3 research, are M2's), and a new 16-minute Normal Thornkin-Forge Deep Tier game in which both sides build their
  tier-3 structure and research Weapons III.
- `aimatch --hash`, the four commands above (362 games): byte-identical with the old code's output (`cmp`), also on
  an intermediate M3 build.
- Chapter 1: 26 campaign battles (`buildBattle` for every non-Union system at Standard and Hard, a Normal stand-in in
  the commander's seat, 12 minutes, hashes every 2 minutes) print the same text from the old and the new code.
- Stress clash, Classic roster, 4 interleaved pairs, median of 3 runs each: 2.03, 2.12, 2.16, 2.02 ms CPU per tick
  old; 2.04, 1.91, 1.98, 1.94 ms new. Not slower.
- 8 Hard computers on Cinder Saltire, the first 10 game minutes, Classic: 0.68 / 0.69 ms per tick (seed 1, old /
  new) and 0.68 / 0.68 (seed 2); worst minute 1.40 / 1.42 and 1.40 / 1.35. A 15-minute Deep Tier game of the same
  eight: 0.62 ms per tick, worst minute 1.41.
- `npm run shots`, 2 interleaved runs (ms per frame, old → new): units 0.85, 0.87 → 0.86, 0.90; buildings 0.53, 0.49
  → 0.52, 0.52; teams 2.79, 2.80 → 2.94, 2.62. The new `deep` scene (the three tier-3 structures, finished, under
  construction and burning, beside their lab and tower): 0.99 and 1.07. The `buildings`, `units` and `teams` shots
  differ from the old ones only by live animation (glows, idling units); `deep-far` checks the new structures at the
  farthest zoom.
- Balance gates, first version (`BALANCE.md` 10; replaced by the completeness pass below, where all pass): Normal vs Normal totals pass, the per-cell rules do not (7 cells outside 35-65 %,
  5 cells more than 10 points further from 50 %; within the noise of a 48-game cell); Hard vs Hard, Hard vs Normal,
  Easy, timeouts, game length and tier-3 adoption (Normal 97 %, Hard 59 % W/A III in games over 14 minutes) pass.
- `npm run e2e` steps run: the tech setting (heading, description, Easy note, pause menu, lobby), the Deep Tier build
  page and research card (mouse and keyboard), the Deep Tier build pages on phones (touch, landscape and portrait),
  the About page and no console errors; then the whole suite: every step passed except "campaign: win through to
  the decision", which timed out waiting for the Rootfall battle on the code before M3 too (`BACKLOG.md`).

**M3 completeness pass (2026-12-23),** the code before M3 (`1e4d360`) against the final code (`BALANCE.md` 10.1 has
the balance tables):

- `aimatch --hash`, the four commands above (362 games): byte-identical with the old code's output (`cmp`).
- Recorded Classic hashes unchanged; the Normal Deep Tier game in `ai-micro.test.js` re-recorded (Normal's tier-3
  timing, the Crane Hall at 200/200); the Hard Deep Tier game unchanged.
- Chapter 1: the 26 campaign battles print the same text as before M3; `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2`
  prints the same rows from both trees.
- 8 Hard computers on Cinder Saltire, Classic, first 10 minutes, 3 interleaved pairs per seed: old 0.68, 0.68, 0.68 /
  new 0.73, 0.68, 0.70 ms per tick (seed 1) and old 0.69, 0.68, 0.68 / new 0.70, 0.72, 0.69 (seed 2); medians 0.68 →
  0.70 (+3 %, within ± 5 %), worst minute 1.36-1.42 both.
- Deep Tier against Classic, the same 8 Hard computers, 15 minutes, seeds 1-2, interleaved twice: average 0.62 ms per
  tick Classic, 0.64 Deep Tier (+3 %, gate + 15 %); worst minute 1.40 and 1.43 (+2 %, gate + 20 %). Tier 3 on this
  160x160 map at 15:00: 4 of 8 Hard seats, W/A III 2 of 8.
- `npm test` 630 of 630; the whole `npm run e2e`: all 46 steps passed (the campaign step that timed out in the first M3 run passed this time); `tools/check.sh` green.
- No art changed in this pass, so no new `npm run shots` comparison.

**M3 review fixes (2026-12-23),** the code before M3 (`1e4d360`) against the fixed code (`BALANCE.md` 10.2 has the
balance tables):

- `aimatch --hash`, the four commands above (362 games): byte-identical with the old code's output (`cmp`). Recorded
  Classic hashes unchanged; the Normal Deep Tier game in `ai-micro.test.js` re-recorded (saving for Deep Tier
  research no longer stops the army), the Hard Deep Tier game unchanged.
- Chapter 1: the 26 campaign battles print the same text as before M3.
- New tests (`deep-foundations.test.js`): Riflemen keep training while Weapons III waits for flux (it failed on the
  code before the fix: 0 Riflemen), two free Armories save for one item, a lost Crane Hall is rebuilt within 30 s,
  Normal's tier-3 site at 10:00 or later on Kettle Yard and Tallow Drift (it fails with `t3Hubs: 0`) and Hard's before,
  tier-3 research running when the structure dies finishes and the next cannot start; `data.test.js`: deployed forms
  have unique fixed `formCode`s.
- 8 Hard computers on Cinder Saltire, 15 minutes, seeds 1-2, run alternately twice: old Classic 0.61, 0.63, 0.61,
  0.64 ms per tick; new Classic 0.60, 0.64, 0.61, 0.65 (+0.4 %, within ± 5 %); new Deep Tier 0.62, 0.65, 0.62, 0.65
  (+2 % over Classic, gate + 15 %); worst minute 1.36-1.48 in all three.
- `npm run shots deep deep-far deep-near@0 deep-near@1 deep-near@2 buildings` after the Taproot's new roots (ms per
  frame, the M3 review's run of the code before → after): deep 1.38 → 1.16, deep-far 1.56 → 1.48, deep-near 0.99,
  0.83, 0.70 → 0.81, 0.82, 0.69, buildings 0.68 → 0.67. The Taproot now reads as a stump with tapering roots at near,
  normal and far zoom; nothing else changed.
- Headless Chrome (a scratch script): on a phone the locked Wing Membranes shows its lock top-right and its research
  badge bottom-left; "Weapons I complete" after a research; a selected enemy Rifleman's card gains "Improved by Long
  Barrels" when its owner's research finishes; a desktop tooltip over slot 3 changes from "Research Afterburners"
  to "Attack" when a Rifleman is selected under the still mouse; no console errors.
- `npm test` 635 of 635; the whole `npm run e2e`: all 46 steps passed; `tools/check.sh` green (chess 34, horde 34,
  jcode 176, rift 635, stun 3).

**A1 results (2026-12-23),** Patrol and Guard (`AUTOMATION.md` 2, 6, 8; `BALANCE.md` 11), the code before A1 (commit
`8ead823`) against the A1 code:

- `aimatch --hash` byte-identical with the old code's output (`cmp`), recorded before any A1 change: the four
  commands above plus `--tech deep --all normal` and `--tech deep --all hard --mixed --maps two --seeds 1-4` (650
  games: Normal 144, Hard 144, Deep Tier Normal 144, Deep Tier Hard 144, Easy vs Hard 72, 8 players 2). Recorded
  hashes in `scenario.test.js`, `ai-micro.test.js` and `difficulty.test.js` unchanged.
- Chapter 1: the 26 campaign battles (12 minutes, hashes every 2 minutes) print the same text from both trees. The
  tutorial sets `scenario.noAuto` (Patrol hidden, the commands refused); its hashes do not move, since an unused flag
  is not hashed.
- Path stats gate (`stress.mjs --patrol` / `--paths`, Cinder Saltire, every seat at its 10-point budget, 600
  ticks): 96 fields built, 0 starved with patrols; 100 built, 1 starved on the same attack-moves (2 on plain moves).
  Met.
- Speed. Stress clash (no patrols), 4 interleaved pairs, median of 3 runs each: old 1.96, 2.08, 2.15, 2.32 ms CPU per
  tick, new 2.02, 2.07, 2.02, 2.25 (mean -1.4 %). 8 Hard computers, Cinder Saltire, the first 10 minutes, seeds 1-2,
  2 interleaved pairs: old 0.69, 0.69, 0.73, 0.70 ms per tick, new 0.69, 0.68, 0.71, 0.71 (-0.7 %); worst minute
  1.38-1.75 old, 1.40-1.49 new. Patrol load (the clash plus 160 patrolling units on 40 routes, 600 ticks), 4
  interleaved pairs against the same units on attack-moves: 2.35, 2.36, 2.66, 2.16 ms attack-move, 2.32, 2.30, 2.42,
  2.39 patrol (median +0.2 %, mean -1.1 %; within ± 5 %). Against plain moves (no fighting at all) the patrol run
  costs about 5 % more, the price of looking for targets.
- `npm run shots`, 2 interleaved runs (ms per frame, old → new): units 0.90, 0.89 → 0.89, 0.88; battle 2.86, 2.96
  → 2.88, 2.81; teams 3.01, 2.72 → 3.09, 2.81. The new `patrol` and `patrol-far` scenes (three factions' routes, two
  guard tethers, an Engineer round; selected, live): 1.09 and 1.47 ms. Routes stay readable at the farthest zoom
  (the player colour lifted toward white, a dark under-stroke).
- `npm test` 661 of 661. `npm run e2e` (`ONLY=atrol`): the keyboard-and-mouse step and the phone and iPad touch
  steps pass; then the whole suite: all 49 steps passed (the 46 of M3 and the 3 new ones), no console errors.
  `tools/check.sh` green (chess 34, horde 34, jcode 176, rift 661, stun 3).
- Completeness pass (2026-12-23): the stuck rule skipped a reachable point when the leg led round a wall (the unit
  walks away from the point first, so the straight distance grows for more than 6 s); a tile walked now counts as
  progress too (new test). Touch: Queue off ends a route being tapped; the Rings button lights up while it shows the
  routes, also with tower rings off in the menu. The Patrol-mode point rule moved to `picking.js` (`patrolPoint`,
  Node-tested). Gates re-run on the final code: `aimatch --hash` (the same 650 games) and the 26 Chapter 1 battles
  byte-identical with the pre-A1 output; path stats 96 built, 0 starved (attack-moves 100 / 1, moves 100 / 2); patrol
  load against the code before the fix, 4 interleaved pairs, median of 3: 1.298, 1.355, 1.224, 1.294 → 1.280, 1.309,
  1.361, 1.229 ms CPU per tick (+0.1 % mean). `npm test` 663 of 663, `npm run e2e` all 49 steps, `tools/check.sh`
  green (chess 34, horde 34, jcode 176, rift 663, stun 3).

**A1 review fixes (2026-12-23),** after the engine and gameplay reviews of A1 (findings and what was done with each:
`AUTOMATION.md` 9, row A1):

- New tests (`patrol.test.js`, `patrol-view.test.js`): mixed-speed groups (Hawk and 3 Riflemen, 2 Skitters and
  2 Spitters, 2 Riflemen and 2 Walkers) on a 13-tile 2-point route: 10 laps each, every member within 3 tiles of each
  point when the leg moves on (before the fix the groups split over both ends and the leg flipped every few ticks); a
  busy or walled-in member holds the group at most a short wait; a refused first point followed by `add` changes no
  route; Queue does not count the replaced patrol against the budget; a computer takeover sends patrolling and
  guarding workers back to work; a Hawk patrols and guards; guards answer a Walker shelling a unit ward from 7 tiles;
  guards behind a moving ward build at most 4 flow fields round a wall (7 before); an Engineer hit on patrol drops
  its repair; a lost target is cleared; `drawRoutes` draws only what is on screen (5 map-wide routes: 26,800 path
  operations per frame before, 741 with a view over one leg, 0 inside the loop). `npm test` 673 of 673.
- `aimatch --hash` (the same 650 games) and the 26 Chapter 1 battles byte-identical with the pre-A1 output; after the
  last guard change re-run for Normal (144), Deep Tier Hard (144) and Chapter 1: identical.
- Speed (Cinder Saltire, 8 seats, 600 ticks, CPU ms per tick, `--no-prof`, interleaved): patrol load before the fixes
  2.342, 2.387, 2.133 → after 2.335, 2.263, 2.261 (-1.8 %); fields 96 built / 0 starved → 97 / 0 (attack-moves 100 /
  1). Clash without patrols 2.032, 2.058, 2.076 → 2.072, 2.071, 2.100 (+1.3 %, noise). New guard and Engineer load
  (`stress.mjs --guard`): before the fixes 357 fields built, after 170 (the same units on moves and attack-moves,
  `--escort`: 135); CPU before/after in 6 alternating pairs 2.353-2.495 against 2.342-2.443 plus one 2.913 outlier
  (median +1.3 %); against `--escort` 4 pairs 2.324-2.335 against 2.351-2.470 (+4.6 %); starved 1 against 0.
  The guard's wider search while its ward is under fire first looks within its post (a first try at sight + 2 tiles
  cost 4-5 %).
- `npm run e2e`: all 50 steps (a phone held upright joined the patrol steps; the mouse step also checks the drawn
  panel glyphs and that the Patrol line goes when a guard click ends the mode). `tools/check.sh` green (chess 34,
  horde 34, jcode 176, rift 673, stun 3).

**A2 results (2026-12-23),** Base Autonomy level Upkeep and the two Automation settings (`AUTOMATION.md` 3.1, 5,
8.5; `BALANCE.md` 12), the code before A2 (commit `5f99648`) against the A2 code:

- `aimatch --hash` byte-identical with the old code's output (`cmp`), recorded before any A2 change: Normal and Hard
  `--mixed --maps two --seeds 1-4`, the same with `--tech deep`, Easy vs Hard, 8 players (650 games). Recorded hashes
  in `scenario.test.js`, `ai-micro.test.js` and `difficulty.test.js` unchanged. Computer players never use Autonomy
  (`automation.test.js`).
- Chapter 1: the 26 campaign battles (12 minutes, hashes every 2 minutes) print the same text from both trees; their
  setups now carry `scenario.noGov` (not hashed). `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` prints the same table
  in both trees (2-0 / 2-0, 2-0 / 2-0, 1-1 / 1-1; marks 3 of 3), only the elapsed time differs.
- Worker gates (`automation.test.js`, a second main building at the nearest expansion, Upkeep on): first time at 20
  workers from two Add funds taps (200 ore, no workers there), gate 6:00, and from 6 adopted workers (no funds), gate
  4:30. Ember Basin, Ashen Crossing and Heather Folds give the same times (training-bound): Forge 247 s / 174 s,
  Thornkin 213-214 s / 149-150 s, Lumen 244 s / 173-174 s. Every run holds its target (22 of 22 at 7:00), builds one
  extractor per free vent in sight, each only once 6 ore workers per extractor mine there, places supply structures
  only with at most 10 free supply, posts one activation line, no `err` and no governor error. Thornkin replace the
  Grub a Sap Well takes. Ledger invariants checked every 20 ticks in these runs and after every command and tick in
  200 seeded random scripts (switch on and off, funds, Take, spending by hand, trains, moves, builds, hub kills):
  every earmark between 0 and its cap, the clamped funds never above the bank, spent never above credited.
- Also tested: box selection gathering at the base keeps the tags and trains nothing extra; overlapping bases on
  Heather Folds each own only their resources (nearest main building); adoption only at switch-on; Take spare
  workers (only above 2 per node elsewhere, refused with nothing spare); hub destroyed during a Forge build (the build
  dropped, workers sent home, one message) and during a Thornkin morph (the Sap Well finishes as yours); salvage,
  Off and On again; Defend and Full refused; the lobby setting (Off, Basic) and the 6-base limit; `noAuto` and `noGov`;
  caretaker take-over and release keep every tag; Easy automatic workers skip a governed hub; the supply reserve; the
  exception path with `rethrow` on and off; a walking build of yours always placed while a base spends; Back to work
  (Forge, Lumen) and Idle Engineers repair, on and off; a pref set and cleared hashes as never set. `commands.test.js`
  (validation, clamps, idempotence, forged `gov`/`auto` fields ignored), `determinism.test.js` and `resume.test.js`
  (every new command in the script and the log), `card-slots.test.js` (slot 11, sub-card of 6 buttons, unique keys,
  hidden under `noAuto`/`noGov`, locked with the lobby setting Off), `rooms.test.js` (the `autonomy` lobby message, the
  default Basic with two humans and Full alone, the relay rule), `govview.test.js` (every status text, the top-bar
  tag, messages, the 20 s throttle, base names, the settings).
- Speed (interleaved, CPU time). Stress clash, 4 pairs, median of 3: old 2.021, 2.016, 2.056, 2.031 ms per tick, new
  1.959, 2.076, 2.054, 2.069 (+0.4 %). 8 Hard computers on Cinder Saltire, the first 10 minutes, seeds 1-2, 2 pairs:
  old 0.71, 0.71, 0.71, 0.69, new 0.70, 0.68, 0.74, 0.72 (+0.7 %); worst minute 1.40-1.47 old, 1.38-1.44 new. Within
  ± 5 %. Upkeep load: Cinder Saltire, 8 seats without computers, each with its main base and a second main building
  on Upkeep (16 governors), 12 minutes: every seat holds 44 workers (22 + 22), 664 entities, 0.53-0.55 ms per tick,
  of which the governors and the ledger clamp take **0.024 ms** (4.4 % of that tick, +2.3 % against the 8.4
  reference of 8 Normal computers, 1.055 ms), worst tick 2.6-3.1 ms.
- `npm run shots`, interleaved (ms per frame, old → new): units 0.85-0.97 → 0.87-0.96 (equal), battle 2.76-2.81 →
  2.76-2.79 (equal), teams mean 2.84 → 2.92 over 7 pairs (+2.8 %, noise ± 5 %), base 0.44-0.47 → 0.44-0.45. The
  Autonomy marks draw in their own pass that runs only while some seat has a governed base (inside the bar loop they
  cost about 6 % in the teams scene). New `autonomy` and `autonomy-far` scenes (three factions' badges in green, amber
  and red, the base-area ring, cog pips): 0.59 and 1.08 ms; the badges and minimap pips read at the farthest zoom.
- `npm run e2e` (`ONLY=utonomy`): the keyboard-and-mouse step (U, U, G, T, a click on Off, Esc, the pause-menu
  setting) and the touch steps on a phone (landscape and upright) and an iPad (the card button, Upkeep, Add funds,
  Take, Back, the hold card's Autonomy, Off; every button 44 px). The phone landscape step found the governed hub's
  hold card taller than the screen (its Autonomy button below the bottom edge): on short screens the card now drops
  the description for the Autonomy lines, and the step checks the button is on screen. Then the whole suite: all 54
  steps passed (the 50 of A1 and the 4 new ones), no console errors.
- `npm test` 713 of 713. `tools/check.sh` green (chess 34, horde 34, jcode 176, rift 713, stun 3).

**A2 review fixes (2026-12-23),** after the engine and play reviews of `b8db951..5805a0b`. Each finding was reproduced
first (scripts in the review notes), then fixed:

- Workers moved between two bases above their targets forever (two per second; 360 base changes in 3 minutes):
  depletion now sends a worker only to a base below its target by activity (`baseNeed`, the same count with or
  without Autonomy), else it stays; a lost base's workers still go to the nearest base, preferring one with room.
  Test: two governed bases with 30 workers each, 0 base changes in 3 minutes; a base with room takes the spares, never
  above two per node.
- A base's resource list was not recomputed when another main building died, and sites counted: `kill()` refreshes
  every governed base's list for any main building, and only finished ones (or the governed hub itself) count. Test:
  an enemy site takes no nodes; finished, it takes some; killed, all 8 come back at once.
- Back to work missed the helpers of a shared site: the early exit for a finished site runs it too. Test: two
  Engineers on one Habitat both go back to mining.
- Take spare workers to a hub without Autonomy left the old tag on the moved workers: they are untagged. The sim also
  refuses Take under the setting Off (the `rooms.js` rule). Test.
- A full base held 300 ore out of the top bar for the rest of the game: while it has nothing to buy (workers full,
  supply full) its cap is 100 ore, or what its builds on the way need, and the rest goes to your free money at its
  next think; 0 once mined out (`capOf`, `AUTOMATION.md` 5.3). Test: a full base holds at most 100 and pays for a lost
  worker's replacement from it. Upkeep on the main base from 0:00 against a Normal computer: 22 workers at 205 s
  (Forge), 182 s (Thornkin), 199 s (Lumen), the same in Deep Tier, at most 100 ore held while full, no `err`.
- Smaller: a base Engineer's automatic repair puts your pending builds and lower-id bases first (`spendable`); a main
  building you set to Upkeep as a site completes with the normal line and sound (test); the Brood Nest's Grub is
  budgeted in the supply cost and the activation preview; both settings rest while a caretaker or computer covers the
  seat (test).
- Client: the selection panel of a governed hub keeps its queue in view (two-row Autonomy block with counts beside
  the meter, your rally on the Now row, Armor beside the bars, no description); the e2e mouse step queues 5 Engineers
  and sets a rally and checks every line ends inside the panel at 1400x850 and 1280x720, the iPad step in the compact
  layout. The base's "under attack" line is the attack alert (off screen: sound, Alert jump, the shared 9 s throttle).
  The lobby has an "Autonomy" heading and sentence, with "Limited (later update)" and "Full (later update)". Texts:
  "To your bank" (was "Sent home"), "Training Grub · 7 supply still free", no "Workers 0/0" before the first think,
  "Autonomy: Upkeep (1 of 2)" with several main buildings selected; `govview.test.js` now asserts every status text
  exactly (Grub, Hive Heart). Take spare workers shows two workers in hard hats. BALANCE and a test comment said
  "Drone" for the Grub.
- Gates re-run on the fixed code: `aimatch --hash` (the same 650 games: Normal and Hard, Classic and Deep, six
  2-player maps x 4 seeds, Easy vs Hard, 8 players) and the 26 Chapter 1 battles byte-identical with the files
  recorded before A2; the worker gates in `automation.test.js` unchanged (every faction, three maps). Speed,
  interleaved: stress clash medians old (before A2) 2.119, 2.152, 2.074 ms per tick, new 2.020, 2.291, 2.077 (equal
  within noise); 16 Upkeep bases on Cinder Saltire 0.563, 0.559 ms per tick before the fixes, 0.548, 0.555 after.
  `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` prints the same table (2-0, 2-0, 1-1; marks 3 of 3). `npm test` 722
  of 722; `npm run e2e` all 54 steps (the mouse and iPad Autonomy steps now include the card-fit check);
  `tools/check.sh` green (chess 34, horde 34, jcode 176, rift 722, stun 3).
- Left open (`BACKLOG.md`): try/catch around the governor hooks outside `think()`, flux in the ledger invariant (A3),
  rejoin time, the minimap pip shape.
- Completeness pass (same day, client, server and tests only: no file under `src/sim/` changed, so every hash above
  stands): the salvage confirmation of a governed hub says "Autonomy switches off first" (`card-slots.test.js`); the
  room list shows what a joiner gets (Basic for a lobby without the host's choice) and tags Off, Limited and Full
  (`rooms.test.js`); the Back to work tip counts idle builders, not buildings. New `automation.test.js` cases: a
  Thornkin cancel of a base's Sap Well refunds the bank and returns the Grub untagged, never into the base funds; the
  repair floors with base funds (your Engineers never repair with the ore the bases hold; a base's Engineer pays from
  its funds and stops silently when they run short). The random-script invariant test now really queues your trains
  (at the main base and the governed one; it sent a malformed `train` before). `npm test` 715 of 715.

**A3 results (2026-12-23),** Base Autonomy level Defend (`AUTOMATION.md` 5.2-5.7, 7.1, 7.3, 8.5; `BALANCE.md` 13), the
code before A3 (commit `bb3d7bc`) against the A3 code:

- **Seams commit first** (`e1824e0`, `ai.js` only): `aimatch --hash` byte-identical with the files recorded from
  `bb3d7bc` before any change (`cmp`): Normal and Hard `--mixed --maps two --seeds 1-4`, the same with `--tech deep`,
  Easy vs Hard on Ember Basin and Ashen Crossing, 8 players on Cinder Saltire (650 games); `scenario.test.js`,
  `ai-micro.test.js`, `difficulty.test.js` unchanged.
- **The finished A3 code:** the same 650 games byte-identical again (an export of commit `c86595e`); the 26 Chapter 1 battles (12
  minutes, hashes every 2 minutes) print the same text; `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` prints the same
  table in both trees (2-0, 2-0, 1-1; marks 3 of 3). A game with no Autonomy never creates Defend state; Defend on and
  off before a think hashes as never set (`defend.test.js`).
- **Raid lab** (`scripts/raidlab.mjs`, `defend.test.js` seed 1 for every pairing on three maps): a second main
  building at the nearest expansion with 6 adopted workers and two Add funds taps at 0:20; at 8:00-8:45 a 10-supply
  raid in the Normal computer's mix attack-moves onto it from beyond the area, from the raider's side turned by up to
  30 degrees by seed. Held = the hub stands and no raider is within the area plus 6 tiles 150 s later. 24 seeds:
  645 of 648 held (99.5 %): Ember Basin 216 of 216, Ashen Crossing 214 of 216, Heather Folds 215 of 216; the weakest pairing is Thornkin against a Thornkin raid on Ashen Crossing, 22 of 24 (92 %); the other losses: Lumen against Lumen on Heather Folds 23 of 24. Every run had its full 12-supply garrison and one tower at the raid, no `err`, no governor error;
  Deep Tier, 4 seeds: 107 of 108. The gate of 8.5 is 70 % per pairing. The garrison never went beyond the area plus 12
  tiles (checked every second in the test).
- **Seen filter:** an enemy air group parked at its own start (never seen) leaves every status line, the threat flag,
  the garrison counts, the unit mix and the tower spot identical, tick for tick over 6 minutes, to a game without it;
  parked inside the base area it is a threat and alerts once. The seen memory follows `vision.js` (a site sees 4
  tiles, allied sight counts, a structure destroyed out of sight is remembered until its spot is seen).
- **Timelines** (the lab's setup without the raid, seed 1): producer done at 141-172 s, first garrison unit at
  154-191 s, first tower at 171-199 s, 22 workers at 211-236 s, garrison full at 275-279 s (Thornkin, Lumen) and
  396-401 s (Forge, 12 Riflemen), then at most 100 ore held; the same on all three maps, no `err`.
- **Ledgers:** ore and flux invariants (earmarks within 0 and the cap, their sum within the bank, spent within
  credited for both) after every command and tick in 24 random Defend scripts (levels 0-2, funds, spending by hand,
  your trains at the base producer, cancels, taking garrison units, hub kills), and in the A2 scripts.
- **Performance** (CPU time, interleaved). Classic without Autonomy: stress clash medians old 1.979, 2.007, 1.993 ms
  per tick, new 2.086, 2.019, 2.072 (+3.3 %, inside the noise seen in A2's runs, 2.02-2.29); 8 Hard computers on
  Cinder Saltire, first 10 minutes, seeds 1-2: old 0.69, 0.69, new 0.69, 0.69. Within ± 5 %. **Defend load:** Cinder
  Saltire, 8 seats without computers, each with its main base and a second main building on Defend (16 governors),
  12 minutes: every seat holds 44-46 workers and both garrisons (894 entities), 0.97-1.00 ms per tick, of which the
  governors, the seen memory and the ledger clamp take **0.071-0.073 ms** (6.8 % of the 8.4 reference of 8 Normal
  computers, 1.055 ms; with it, 1.13 ms against the 1.30 ms gate). A first version refreshed the whole-map seen memory
  every 20 ticks and cost 0.108 ms (a third of it the refresh); threats are now checked locally at each think. The
  same seats on Upkeep: 0.031-0.033 ms (0.027 before A3). No `err`, no governor error.
- **Rejoin (8.4):** a rejoin replays every tick from the start, so its cost is the game's CPU time. Over a 30-minute
  game with the Defend load (1.11 ms per tick, 0.061 ms of it the governors) the governors take 5.5 % of the replay,
  so it is 5.8 % longer than the same game without their cost (gate 25 %); the reference game of 8 Normal computers on Cinder Saltire replays at 0.98 ms per tick (it ended
  at 17:33 with one player left).
- Also tested (`defend.test.js`, `automation.test.js`, `govview.test.js`, `card-slots.test.js`): every faction on
  three maps builds one producer and one tower before any attack, a 12-supply garrison on guard trained at that
  producer, all inside the base area, never a main building or research, no `err`, one guard Engineer (Forge); the
  3-base limit and its card reason; Basic refuses Defend, Limited and Full allow it, Full itself is still refused;
  raising and lowering (the activation line with the producer, tower and garrison; the garrison handed back idle, the
  producer and tower untagged, no flux at Upkeep, the seen memory dropped; Off untags everything); hub loss with a
  garrison (one message, all yours); your queue at the base producer first, a cancel of the governor's item; the hook
  exception path (switched off once with one message, or thrown under `rethrow`); caretaker pause and release (the
  garrison back on guard); every new status text exactly for the three factions ("Defending: 4 enemy units seen in the
  base area", "Training Rifleman for the garrison", "Building a Barracks", "Building an Obelisk", "No room for a
  Sanctum in the base area", "Waiting: flux for the garrison", "Workers and garrison full · ..."); the sub-card's
  Defend live with its tooltip and "+100 ore / +50 flux"; determinism and replay with a Defend base (`determinism`,
  `resume`).
- `npm run shots autonomy autonomy-far`: the Lumen base now shows Defend (two red pips) with its garrison on guard:
  0.67 and 1.23 ms per frame (A2: 0.59 and 1.08 with three fewer units); the badges read at the farthest zoom.
- `npm run e2e`: `ONLY=utonomy`: the keyboard-and-mouse step (now also a click on Defend, its panel lines "Autonomy: Defend ●●○" and "Garrison n/12 supply", Add funds with flux, U lowers it), the touch steps on a phone (landscape and upright) and an iPad (a tap on Defend, 44 px, it glows, a tap on Upkeep lowers it), and the new lobby step (the options read Off, Basic, Limited, Full (later update); the host sets Limited; the room list tags "Autonomy: Limited"; in the started online game D sets Defend through the server): all 6 passed.
- `npm test` 739 of 739. `tools/check.sh` green (chess 34, horde 34, jcode 176, rift 739, stun 3).

**A3 completeness pass (2026-12-23),** the A3 commits checked item by item against `AUTOMATION.md` 5.2-5.7, 7.1,
7.3, 8.4, 8.5 and 9; fixes and the gates re-run on the final code:

- **Fixed:** Off (and salvage) on a Defend base left the garrison on guard, where the Army key skips it, and the guard
  Engineer kept guarding instead of mining. Now the garrison is handed back idle with one line ("East base, Autonomy
  off: 8 units are yours"), and the Engineer goes back to ore (after a hub loss: to another base's ore). The new path
  showed that `runGovernors` switched an erring governor off without a guard: an error that also broke the release
  threw out of `step()`. Both catches now use `failGov`, whose fallback also clears the base's tags and takes the hub
  off the list only once (`govN` was decremented twice). Add funds was disabled when only flux was free, although the
  sim moves the flux. The Off tooltip says what a Defend base hands back. ADVANCED 11.3 said "27 pairings" (9).
- **Fixed (found by the full e2e run, not A3's own):** a campaign battle could end as a defeat the moment it started.
  A battle view left within 1.8 s of its end (Withdraw, then Save and exit) still fired its end timer, which reported
  that old game to the next battle (`play.js` timers now check the view is still running; `campaign.js` ignores a
  callback from another battle). The e2e step "win through to the decision" failed 4 of 4 runs on the A3 code and 4
  of 7 on the code before A3 (the campaign seed is random); after the fix 3 of 3 and the whole suite pass.
- **Tests:** `defend.test.js` adds Off on a Defend base (idle garrison, one message, the Engineer mines, Upkeep's Off
  silent, Add funds with free flux only) and the Engineer after a hub loss; the exception test covers the guarded
  switch-off.
- **Hashes:** `aimatch --hash` on the final working tree, the 650 games, byte-identical (`cmp`) to the files recorded
  from `bb3d7bc`; the 26 Chapter 1 battles print the same text; `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` the same
  table (2-0, 2-0, 1-1; marks 3 of 3).
- **Raid lab, 24 seeds, final code:** Classic 645 of 648 (Thornkin against Thornkin on Ashen Crossing 22 of 24, Lumen
  against Lumen on Heather Folds 23 of 24, everything else 24 of 24), no `err`, no governor error. **Deep Tier, 24
  seeds: 645 of 648**, the same outcome run for run (nothing Deep Tier adds is in play at minute 8 without research).
- **Performance** (CPU time, this pass): the 8.4 reference measured today, 8 Normal computers on Cinder Saltire,
  minutes 1-12: 1.11 and 1.15 ms per tick, worst ticks 7.0 and 13.8 ms. The Defend load (8 seats x 2 Defend bases,
  894 entities): 0.97-0.99 ms per tick in all, the governors **0.071 ms** (6.4 % of today's reference, 6.7 % of the
  documented 1.055 ms; mean gate 1.30 ms met). Peak: the Defend load's worst tick is 6.1-6.8 ms, below the reference
  run's own peak; the governors' own worst tick is 2.3-4.3 ms (above 1 ms in 11-16 of 13,200 ticks, 99.9th percentile
  0.9-1.4 ms), so the strict additive bound (reference peak + the governors' worst tick within +25 %) is not met;
  recorded in `BACKLOG.md`. Classic without Autonomy, stress clash medians: old 2.111, 2.005, 2.006 ms, new 2.065,
  1.979, 1.973 (-1.6 %, within +-5 %). Rejoin as in "A3 results" (the Defend code paths a replay runs are unchanged).
- `npm run e2e`, the whole suite (55 steps): all passed. `npm test` 740 of 740. `tools/check.sh` green (chess 34,
  horde 34, jcode 176, rift 740, stun 3).

**A3 review fixes (2026-12-23),** after an engine review and a play review of A3 (each finding reproduced first with
the reviewers' scripts; the code before the fixes is `40edf66`):

- **Raid lab count:** a run is held only if, 150 s after the raid, no raider is within the area plus 6 tiles, the hub
  has at least half its health and at least half of the base's workers at the raid are alive (killed workers counted
  by id; a Grub that became a structure is not a loss). `raidlab.mjs` prints per pairing the runs held, the mean
  workers lost and the mean garrison left (`--fac`, `--foe` pick pairings). On the old code Thornkin against Thornkin
  "held" 23 of 24 runs while 8 of them lost 8-22 of 22 workers; by the new count 46 of 72 over the three maps (64 %,
  below the 70 % gate).
- **Retuned with it** (`BALANCE.md` 13): the garrison sorties beyond the area only while its units' power is at least
  twice the seen threat's (`GOV.sortieAt` 20; before, the first raiders in sight drew it out and it met the rest
  piecemeal), and falls back to the hub while its power with its towers' is below 1.2 times the threat's (`holdAt`;
  the code had always compared this way, the docs said "the threat above 1.2 times the garrison's", now reworded); a
  producer that can train only close-combat units (a Spawning Den without a Mutation Pool: Skitters) gets both towers
  at once. Thornkin against Thornkin: 70 of 72. **Raid lab, 24 seeds: 625 of 648 held (96.5 %)** in Classic and in
  Deep Tier, run for run; per pairing at least 19 of 24 (Thornkin against Lumen on Ember Basin, 79 %); 0.8 workers
  lost per run; no `err`, no governor error. 11 of the 23 misses kept hub and workers with one raider left just
  outside the area. Tracked: a raid at 5:00 (`--at 300`, seeds 1-4) 93 of 108 (Forge against Thornkin 4 of 12, the
  slow Rifleman garrison; How to play and the tooltip now say Defend needs a few minutes); a 20-supply raid at 8:00
  (`--sup 20`) 0 of 108 held (106 of 108 before): Defend is not a free army.
- **Fixed (engine review):** (1) with no room for a tower the garrison stopped at 6 of 12 and the card said "full"
  while the base held 600 ore: a failed tower placement (not saving for it) now lets the garrison go on to 12, the
  card says "Garrison full · no room for a Gun Turret in the base area" (`nospott`) and the 100-ore cap applies; (2)
  seen enemy air a garrison could not hit drew a sortie, and Skitters stood under a Hawk outside the area for good,
  re-ordered every think: a threat counts for sorties only if a garrison unit or finished tower can hit it, only units
  that can hit it go, and an idle unit within 2 tiles of the point is not ordered again (its power still counts for
  the fall-back); (3) Defend, Upkeep (or Off), Defend built a second producer and tower each time: switching on at
  Defend or raising to it adopts your own untagged producer (one) and towers (two) in the base area and your idle
  armed units there up to 12 supply, as workers are adopted (also a Barracks you built there yourself), and the
  activation line counts them; (4) flux funds were never clamped to the flux cap (a mined-out base kept 300): both
  funds are clamped after each think; (5) the limits mixed Upkeep and Defend counts: each now counts only the target
  level (a 7th hub can go straight to Defend beside 6 on Upkeep; lowering a Defend base needs a free Upkeep place);
  (7) a unit the base queued before a caretaker took over got a guard order: under a caretaker it comes out free.
- **Fixed (play review):** (2) a complete Defend base held 300 flux for good: while it has nothing to buy its flux cap
  is the flux of one replacement for the dearest unit of its garrison (0 for Riflemen or Skitters), and the line says
  "keeps 100 ore and 25 flux for replacements" when that is not 0; (5) Defend's activation line was cut off on a
  phone before its cost: it now reads "West base, Defend (about 2,150 ore): 17 Engineers, 2 Flux Pumps, a Barracks, a
  Gun Turret, a 12-supply garrison, maybe 3 Habitats; adopted 4 workers" (the e2e phone steps check that the cost
  fits the strip); (7, 10, 11) texts: the tooltip, How to play, README and ADVANCED 11.3 say the garrison "stays near
  its base" (not "never leaves the base area") and the second tower comes "once enemies have come into the base area";
  the lobby reads "Limited: also Defend (a producer, towers and a small garrison that stays at home)"; (13) `npm run
  e2e` awaits the server's exit before deleting its data folder (and retries), so it no longer ends with ENOTEMPTY.
- **Performance gate made repeatable** (play review 8): `scripts/govload.mjs` runs the 8.4 load (Cinder Saltire, 8
  human-style seats, main base and expansion on Upkeep or Defend, optional 16-unit raids on every expansion) and reads
  the governors' own time through a new phase-hook mark `'gov'` in `step()` (inside `if (game.govN)`, so a game
  without Autonomy calls nothing new). A complete Defend base now returns before building the computer's context
  (the same answer, checked: the raid lab prints the same lines), -11 %. Measured (CPU time, nothing else running):
  16 Defend governors 0.070 and 0.071 ms per tick (before this pass 0.080), worst governor tick 2.1-2.9 ms, 11-13 of
  13,200 ticks over 1 ms; whole tick 0.95-0.96 ms (900 entities); under the raids 0.064 ms, worst 5.7 ms; 16 Upkeep
  governors 0.035 ms; the 8.4 reference of 8 Normal computers on Cinder Saltire today 1.08 ms per tick, so with the
  governors 1.15 ms against the 1.30 ms gate (6.5 % of the reference). The ± 5 % rule of `ADVANCED.md` 10.3 is the
  Classic game before and after: stress clash medians old 1.942 and 1.836 ms, new 1.846 and 1.804 (within it). Rejoin
  (8.4): a 30-minute Defend load game takes 1.093 ms per tick, 0.061 of it the governors, so its replay is 5.9 % longer
  than without them (gate 25 %). The peak note stays in `BACKLOG.md`.
- **Hashes and campaign:** `aimatch --hash`, the 650 games (Normal and Hard `--mixed --maps two --seeds 1-4`, Classic
  and Deep Tier, Easy vs Hard on two maps, 8 players on Cinder Saltire), byte-identical (`cmp`) to the files recorded
  from `bb3d7bc`; the 26 Chapter 1 battles print the same text; `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` the same
  table (only the elapsed time differs).
- **Tests added** (`defend.test.js`): no room for a tower; seen air a Skitter garrison cannot hit (no sortie, on guard
  in the area); Defend off and on again for every faction (producer, towers and idle units adopted, nothing built
  twice, no second garrison); flux funds of a mined-out base; the limits by target level; the faction test expects two
  Thorn Spines for a Skitter garrison and a complete base's flux cap; the ledger check compares with the cap of the
  moment (`capOf`, `capFOf`). `rooms.test.js`: Limited relays Defend and refuses Full.
- Not changed: play note 9 (raiders camping the producer) and the Forge early-raid weakness are in `BACKLOG.md`; the
  CLAUDE.md Rift section (AUTOMATION 9 asks for `gov.js` there) waits for the user. Engine notes 6 (one walk per tick for
  every due seat, staggered seen refreshes) are in `BACKLOG.md` as the next levers.
- `npm run e2e`, the whole suite (55 steps): all passed, and the run ends without ENOTEMPTY or a leftover data folder.
  `npm test` 745 of 745. `tools/check.sh` green (chess 34, horde 34, jcode 176, rift 745, stun 3).

**M4 results (2026-12-23),** casters and abilities (`ADVANCED.md` 3.4-3.6, 4.1-4.3, 7.1, 8; `BALANCE.md` 14), the
code before M4 (`7e56cd0`) against the final code:

- **Classic identical:** the four `aimatch --hash` commands above (362 games, Normal and Hard `--mixed --maps two
  --seeds 1-4`, Easy vs Hard on two maps, 8 players on Cinder Saltire) print byte-identical files (`cmp`) from the
  old and the final code; the 26 Chapter 1 battles (every system, standard and hard, 12 minutes of hashes) the same
  text; `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` the same table (only the elapsed time differs). Recorded
  hashes in `scenario.test.js` and the Classic cases of `ai-micro.test.js` unchanged. Re-recorded on purpose (Deep
  Tier content): the Hard and the Normal Deep Tier games in `ai-micro.test.js` (each keeps its checkpoints from
  before the first caster); the Hard game of the tier-3 test in `deep-foundations.test.js` is seed 12 (seed 5 now ends
  before 14 minutes).
- **Balance gates** (`BALANCE.md` 14): Normal vs Normal met (54, 49, 46 %; 3 cells over the per-cell limit at 48
  games, all within it over seeds 1-48); Hard vs Hard totals inside 30-70 % (42, 68, 40 %), **6 of 18 cells outside
  (gate 5, one over; `BACKLOG.md`)**; Hard vs Normal 388-41 (3), 90 % (Forge 94, Thornkin 89, Lumen 88 %; Classic
  93, 87, 92); Easy vs Normal 2-210 (4), Easy vs Hard 0-212 (4) (seeds 1-2; unchanged: Easy plays Classic, and a Hard
  or Normal opponent wins every decided game). Casters trained in 89 % of Normal seat-games reaching 10 minutes (Hard
  50 %, a caster in every game); Hard's aimed casts 78 % of affordable; Normal casts each spell in every game where
  it has a target and its caster lives 2 minutes.
- **Information limits:** Normal and Hard cast only at points and units their own units or structures see (the fog
  formula, `seenBySeat`). New test in `abilities.test.js`: a Cantor at full energy with two Thornkin units inside its
  sight and three a tile beyond it; Normal does not cast (it would with the three counted), and both levels cast once
  a Warden sees the three. With `seenBySeat` forced to true the test fails. The client's aim rings mark only units you
  see.
- **Autonomy with the new units:** `defend.test.js`, `automation.test.js` and `patrol.test.js` pass on the final code;
  a Defend garrison never trains a caster (no caster weight for a governed base). Raid lab
  (`raidlab.mjs --maps duel,crossing,folds --seeds 1-24`): 625 of 648 held in Classic and in Deep Tier, line for line
  the A3 review's result (weakest pairing Thornkin against a Lumen raid on Ember Basin 19 of 24, gate 70 %).
- **Performance** (CPU time, interleaved, nothing else of ours running). Classic before and after: stress clash
  (`--no-prof`, 6 pairs) medians 1.845 ms old, 1.867 ms new (+1.2 %); 8 Hard computers on Cinder Saltire, first 10
  minutes, seeds 1-2, two pairs: 0.633 and 0.638 ms per tick (+0.8 %), worst minute 1.28 and 1.26 ms; same hashes.
  Deep Tier against Classic, the same 8 Hard computers: 0.688 against 0.635 ms (**+8 %**, gate 15 %), worst minute
  1.34 against 1.29 ms (+4 %, gate 20 %). **Forced clash, Deep Tier roster against Classic: 2.53 against 1.83 ms per
  tick (+38 %, gate 15 %; not met).** `stress.mjs --roster deep` cycles every trainable type, so one army unit in five
  is a caster (about 20 per seat, against at most 2 in play); casters hit softly, so the clash stays crowded longer
  (617 and 260 units at the start and end of the window against 575 and 225) and separation, which grows with the
  crowd, takes the rest (its share 54 %, units 40 %, as in Classic). Per unit alive the tick costs 0.577 against
  0.458 µs × 100 (+26 %); automatic abilities and auras are 5 % of it (measured by switching them off).
  **Caster stress** (`--roster deep --casters 12`: the Classic army types plus 12 casters per seat at full energy,
  every seat casting its aimed spell every 20 ticks): 2.63-2.74 ms per tick, 194 units under a status and 0.3 casts
  per tick, no error. Recorded in `BACKLOG.md` for M7 (a stress roster weighted like the computer's mix).
- **`npm run shots`** (2 interleaved runs, ms per frame, old → new): units 0.87 → 1.00 (the scene now holds the three
  casters), buildings 0.53 → 0.51, battle 2.65 → 2.49, teams 2.83 → 3.03, teams-far 10.82 → 10.86, game8 2.91 → 2.97
  (gate + 10 % for teams, teams-far, game8: met). New scenes: casters 0.75, casters-far 1.30 ms.
- **Tests:** `npm test` 772 of 772 pass; `tools/check.sh` passes (chess 34, horde 34, jcode 176, rift 772, stun 3). New: `abilities.test.js` (21 tests, the information limit among them), the blast test in
  `combat.test.js`, the spell slot test in `card-slots.test.js`, `castTapStep` in `gestures.test.js`, the cast hint
  in `input-mode.test.js`, status colours in `palette.test.js`, `stress.mjs --casters` in `deep-foundations.test.js`.
- **e2e:** the full `npm run e2e` (59 steps) passed, including the new steps "cast by keyboard and mouse" and "touch:
  cast on a phone" (landscape and portrait) and "on an iPad" (`ONLY=cast` passes on the final build too).

**M4 completeness pass (2026-12-23)**, the M4 commit (`aaa0eb5`) checked item by item against `ADVANCED.md` and
`AUTOMATION.md` 9 row M4 (`ADVANCED.md` 11.3 lists what changed):

- **Classic identical, final code:** the 362 `aimatch --hash` games (the four commands above), the 26 Chapter 1
  battles and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` print the same text as the pre-M4 tree (`7e56cd0`;
  `cmp`, odds apart from the elapsed time). Normal Deep Tier games are byte-identical to `aaa0eb5`
  (`--hash --all normal --mixed --maps duel,kettle --seeds 1-2 --tech deep`): only Hard's focus fire changed.
- **Hard vs Hard, Deep Tier** (864 games): 5 of 18 cells outside 30-70 % (gate 5, met; M4 6), totals 43, 67, 41 %;
  Hard's aimed casts 63 % of affordable (gate 60 %). **Hard vs Normal** (432): 390-41 (1), Forge 94, Thornkin 88,
  Lumen 89 %. Tables in `BALANCE.md` 14.1. Recorded hashes re-recorded on purpose: the Deep Tier game in
  `ai-micro.test.js` (Lumen wins at 9:04) and the Hard seed of the tier-3 test in `deep-foundations.test.js` (2).
- **Performance** (CPU time, interleaved). Classic before and after: stress clash medians 1.82/2.08/1.97 ms old
  against 1.92/1.85/1.94 ms new (within noise); 8 Hard computers on Cinder Saltire, first 10 minutes, seeds 1-2:
  0.68/0.59 and 0.69/0.62 old, 0.70/0.61 and 0.69/0.62 ms new. Deep Tier against Classic, the same 8 Hard computers,
  3 pairs: 0.73/0.63, 0.72/0.64, 0.74/0.66 against 0.70/0.62, 0.70/0.65, 0.71/0.62 (**+3 %**), worst minute
  1.47/1.20 against 1.43/1.18 (+2 %). **Forced clash, Deep Tier roster against Classic** (`--runs 5`, 3 pairs):
  2.19/2.10/2.07 against 1.88/1.76/1.79 ms (**+15 to +20 %, gate 15 %: at or just over it**; M4 2.54-2.80, +38 %).
  The cause of most of M4's figure was V8: the casters' `u()` literals had a key order no Classic unit has, so
  `TYPES` had 7 hidden classes instead of 4 and the type reads in `separate()` and `acquire()` went megamorphic; with
  the Classic order (now a `data.test.js` test) the same three casters per seat cost what three Classic units do.
  What is left is the crowd: the stress roster makes one unit in five a cheap, healing caster, and the window holds
  617 → 260 units against 575 → 225 (per unit alive about +8 %). `BACKLOG.md`. **Caster stress**
  (`--roster deep --casters 12`): 2.56-3.02 ms per tick, 194 units under a status, no error.
- **`npm run shots`** (ms per frame, pre-M4 → final, 2 interleaved runs): teams 2.65/2.90 → 2.85/2.78, teams-far
  10.70/10.93 → 10.92/10.98 (both within + 10 %). game8 2.51/2.40 → 3.25/3.49 (M4 itself 3.17-3.26): the scene
  spawns two of every unit type, so the new roster brings 16 more units into the crowd; with the casters left out it
  is 2.50-2.55 (as before), and with a Classic unit in each caster's place 3.37-3.73, so a caster costs the renderer
  no more than any other unit. The casters scene now also holds Rotted and Mending units and a Rotted structure:
  1.15 ms (casters-far 1.76).
- **Raid lab, Deep Tier** (`raidlab.mjs --maps duel,crossing,folds --seeds 1-24 --tech deep`): 625 of 648 held, the
  same text as at `aaa0eb5` (governors never run Hard's tactics).
- **Tests:** `npm test` 775 of 775 (new: the every-ability determinism fight, the queued cast behind an endless
  order, `castBlock`'s "Ready in" and "Cannot cast that", the Deep Tier key-order test); `tools/check.sh` passes.
- **e2e:** the full `npm run e2e` (59 steps) passes; the mouse cast step now also queues a cast with Shift (the
  mode stays armed) and waits for the spell button to say "Needs 75 energy".

**M4 review (2026-12-24)**, the review fixes (`ADVANCED.md` 11.3, `BALANCE.md` 14.2) against the pre-M4 tree
(**`c20f784`**: `deep-tier` was based on it; `7e56cd0` on `main` differs only in CLAUDE.md and is now merged in, so
the earlier sections' "`7e56cd0`" is the same simulation):

- **Classic identical, review code:** the 362 `aimatch --hash` games (the four commands above), the 26 Chapter 1
  battles and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` print the same text as the pre-M4 tree (`cmp`; odds
  apart from the elapsed time). Recorded hashes in `scenario.test.js` and the Classic cases of `ai-micro.test.js`
  unchanged. Re-recorded on purpose: the Deep Tier Hard game in `ai-micro.test.js` (Lumen wins at 9:03, its first
  three checkpoints unchanged); the Hard game of the tier-3 test in `deep-foundations.test.js` is seed 5 again (M3's
  seed; it reaches W/A III before 16 minutes with the fixes). The Normal Deep Tier game in `ai-micro.test.js` is
  unchanged.
- **Balance** (`BALANCE.md` 14.2): Normal vs Normal 864 games, every cell as in M4 (met); Hard vs Normal 432 games,
  90 % (Forge 94, Thornkin 88, Lumen 89 %; met); Hard vs Hard 864 games, totals 40, 65, 34 %, **6 of 18 cells outside
  30-70 % (gate 5: not met, open for the user)**; Hard's aimed casts 63 % of affordable (met); casters trained in 89 %
  of Normal and 50 % of Hard seat-games reaching 10 minutes (met; Hard trains one only where its spell has a target).
- **Raid lab** (`raidlab.mjs --maps duel,crossing,folds --seeds 1-24`, Classic and `--tech deep`): 625 of 648 held in
  both, the same text as before the review.
- **Performance** (CPU time, interleaved, 4 rounds of `stress.mjs --no-prof --runs 3`, host otherwise quiet).
  Classic before and after: 1.864/1.870/2.229/1.871 ms old, 1.896/1.832/1.854/1.880 ms new (medians 1.871 and
  1.867: within noise). Forced clash against the new Classic roster: `--roster deep` (every trainable type, one army
  unit in five a caster) 2.201/2.321/2.256/2.280 ms (**+18 to +24 %**, gate 15 %: not met, as in M4); the weighted
  run `--roster deep --casters 2` (the Classic army plus the computer's at most 2 casters per seat, full energy, a
  cast per seat every 20 ticks, 61 units under a status per tick) 2.230/2.177/2.083/2.130 ms (**+12 to +19 %, median
  +15 %: at the gate**); per unit alive in the window the weighted run costs about 11 % more (599 → 232 units against
  575 → 225). Caster stress (`--roster deep --casters 12`, 400 ticks): 2.85 ms per tick, 110 units under a status, no
  error. 8 Hard computers on Cinder Saltire, first 10 minutes, seeds 1-2, two rounds: Classic old 0.70/0.59 and
  0.70/0.60, new 0.69/0.60 and 0.70/0.62 ms per tick (within noise); Deep Tier 0.74/0.68 and 0.78/0.68 ms (**+10 %**
  on average, gate 15 %), worst minute 1.59/1.22 and 1.66/1.34 against 1.45/1.16 and 1.41/1.18 ms (**+12 %**, gate
  20 %).
- **`npm run shots`** (ms per frame, pre-M4 build → review build, 2 interleaved runs): teams 2.84/2.90 → 2.66/2.76,
  teams-far 10.71/11.44 → 11.01/11.18 (both within + 10 %); game8 2.46/2.55 → 3.39/3.34 (+33 %: the scene spawns two
  of every unit type, so 16 more units); the new `game8-classic` (the same scene with the Classic roster, the old
  unit count) 2.51/2.48 (within noise of the old game8), so the renderer itself did not get slower. casters 0.80/0.84
  and casters-far 1.35/1.30 ms (1.15 and 1.76 before the review: Mending marks are gone). The Fitter's new boom reads
  at 34 and 14 px per tile (`casters`, `casters-far`).
- **Browser checks** (headless Chrome, 1400x850, 1280x720, 1024x640): a caster's description is one line with an
  ellipsis and nothing is cut; a Rotted Thrasher reads "Armor 0 (2, Rotted)" and a Rotted Gun Turret "Armor 0 (1,
  Rotted)"; Mending is not listed; no console errors.
- **Tests:** `npm test` 783 of 783 (new: tactics leave a cast alone, claimed areas for Normal and Hard, the 4-tile
  site sight, the stale wind-up, the range re-check, "Already casting" and "Too many orders", the card's Rotted
  armour and no Mending line, a Deep Tier resume with casts in its log, `cast` relayed by `RoomHub`, the ready-tick
  tag guard); `tools/check.sh` passes (chess 34, horde 34, jcode 176, rift 783, stun 3).
- **e2e:** the full `npm run e2e` (59 steps) passes; the touch cast steps (phone landscape, portrait, iPad) now also
  check that a minimap tap only places the ring and the tap inside it casts.

**M5 results (2026-12-24),** utility units (`ADVANCED.md` 3.10, 4.1-4.3, 4.4, 7.1; `AUTOMATION.md` 9 row M5;
`BALANCE.md` 15), the pre-M5 tree **`5a52fc3`** (an export) against the final code:

- **Classic identical:** the four `aimatch --hash` commands above (362 games) print byte-identical files (`cmp`:
  Normal 144, Hard 144, Easy vs Hard 72, 8 players 2), recorded before any M5 change and run again on the final code;
  the 26 Chapter 1 battles print the same text and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` the same table (2-0,
  2-0, 1-1; marks 3 of 3), only the elapsed time differs. Recorded hashes in `scenario.test.js` and every Classic case
  of `ai-micro.test.js` unchanged. A Deep Tier Hard vs Hard sample (`--hash --tech deep --all hard --mixed --maps two
  --seeds 1-4`, 144 games) is byte-identical to the pre-M5 tree too: Hard trains no utility unit in those games.
  Re-recorded on purpose: the Normal Deep Tier game in `ai-micro.test.js` (its first five checkpoints, to 10:00, are
  M4's; Forge trains a Jackrig against the Wasps at 11:55). The Hard Deep Tier game is unchanged.
- **Balance gates** (`BALANCE.md` 15): Normal vs Normal 54, 49, 49 % (met; 3 cells outside 35-65 %, baseline 3);
  **Glass Verge Thornkin-Lumen 36 % over seeds 1-48, 13 points further from 50 % than Classic (gate 10): not met by
  3 points** (42 % without the Carillon; one per 15 brings it back but trains none); Hard vs Hard every cell as in the
  M4 review (40, 65, 34 %; 6 of 18 outside, the open M4 item; the named small-map item measured and left for M6);
  Hard vs Normal 94, 88, 89 % (met); Easy vs Normal 2-210 (4), Easy vs Hard 1-212 (3) (met). **Carillon adoption:**
  trained in 62 % of Normal Lumen games against Thornkin reaching 10 minutes (gate 40 %), 1 % of the army value from
  6:00 (gate 25 %), never against Forge.
- **Autonomy with the new units:** raid lab (`raidlab.mjs --maps duel,crossing,folds --seeds 1-24`) 625 of 648 held
  in Classic and in Deep Tier, line for line the M4 result; `defend.test.js`, `govview.test.js`, `automation.test.js`
  and `patrol.test.js` pass; a governed base never trains a utility unit (no utility weight with `lv.layers`).
- **Performance** (CPU time, interleaved, `stress.mjs --no-prof --runs 3`, three rounds on a quiet host, load
  average about 2; a first set on a host busy with other work, load 4-6, spread too far to read and is not used).
  Classic before and after: medians 1.927/1.906/1.951 ms old, 1.928/2.026/1.890 ms new (within noise). Forced clash,
  Deep Tier rosters, against the new Classic's 1.922/1.872/1.902 ms in the same rounds: the M4 weighted roster
  (`--roster deep --casters 2`) 2.162/2.204/2.288 ms (+12 to +20 %), **the M5 weighted roster (`--casters 2
  --utility 3`: 3 utility units per seat, a third of the Jackrigs anchored) 2.362/2.248/2.347 ms (+18 to +25 %,
  median +23 %; gate 15 %: not met)**, by minimum +4 to +10 %; the utility units add 2-9 % to M4's weighted run.
  Every trainable type in turn (`--roster deep`, information) 2.487/2.576/2.824 ms (+29 to +49 %: one army unit in
  four is now a Deep Tier unit). The sim's per-tick counters of the M5 weighted run are 7 % above the M4 one
  (acquire 23.9 against 22.3, steering 54.9 against 51.4; units 595 → 251 against 599 → 232; phase shares within 4
  points: separation 53-55 %, units 38-40 %), and the type objects keep the Classic hidden classes (7 maps for the
  unit types, 1 for the weapons, `%HaveSameMap`): the cost is more units alive and more work, as in M4. Open with
  the clash gate's method for M7 (`BACKLOG.md`). 8 Hard computers on Cinder Saltire, first 10 minutes, seeds 1-2,
  two rounds (wall ms per tick, the busier host): Classic old 1.11/0.85 and 1.06/1.02, new 1.04/0.84 and 1.09/0.92
  (within noise); Deep Tier 1.20/0.98 and 1.18/0.96 against the pre-M5 Deep Tier's 1.15/0.98 and 1.10/1.05 (the
  same), **+11 %** over the new Classic (gate 15 %), worst minute +14 % (gate 20 %).
- **`npm run shots`** (ms per frame, pre-M5 build → M5 build, interleaved, the same busy host): teams 3.69, 3.56,
  3.71, 4.26 → 4.50, 5.02, 4.12, 3.89; teams-far 16.85, 13.00, 16.09, 16.16 → 12.93, 17.23, 16.42, 17.21;
  game8-classic (the Classic comparison) 4.27, 4.25, 5.15, 4.08 → 3.88, 4.14, 4.39, 5.04 (the same within the
  noise: the Classic frame draws nothing new); game8 5.91, 4.11 → 7.22, 6.73 (two more unit types per faction in the
  scene, 16 more units). New scenes: utility 0.75-0.96, utility-far 1.46-1.58, utility-live 1.03-1.50 ms. The three
  utility units and both Jackrig forms read at 34 and 14 px per tile (`utility`, `utility-far`): the anchored
  Jackrig's four legs and raised drum against the long tracked cab, the Burrback's round burr-studded body, the
  Carillon's three bells; the Ring's gold circle and the tumbling burrs show in `utility-live`.
- **Tests:** `npm test` 801 of 801. New: `utility.test.js` (13 tests: deploy and pack, the hash, cancelling,
  pack first with the queue kept and an attack on a ground unit packing first, no push, no chase, no leash, the
  automatic switching and Hold, Quick Anchors, Deep Tier only, Burrs and Clinging Burrs, the Ring's falloff, patrol
  with deployed forms, card slot 4), the M5 determinism fight (`determinism.test.js`), a game with form switches
  rebuilt from its log (`resume.test.js`), the switch relayed by `RoomHub` (`rooms.test.js`), two `ai-micro.test.js`
  cases (Hard's tactics leave an anchored or switching Jackrig alone, `utility()` anchors and packs 3 s after the
  flyers left; a Rifleman kites a Carillon), the Quick Anchors and Clinging Burrs research slots, the anchored
  Jackrig in the blast list (it splashes but is anti-air only). `tools/check.sh` passes (chess 34, horde 34, jcode 176, rift 801, stun 3).
- **e2e:** the full `npm run e2e` (63 steps) passes on the final build; the first full run on a busy host timed out
  waiting for the home page in three touch steps and once for "anchored again" (the step now waits for the button to
  read Anchor before pressing D; `ONLY=deploy` passed three times in a row). The new steps: "deploy by keyboard and mouse" (slot 4 reads Anchor with D, hovering it shows the
  anchored reach, D anchors both Jackrigs, the trait line, the button turns to Pack, Shift+D queues a pack behind a
  move, a right-click move on an anchored unit packs it first) and "touch: deploy" on a phone (landscape and
  portrait) and an iPad (the 44 px Anchor button, one tap anchors, the button turns to Pack, one tap packs).

**M5 completeness pass (2026-12-24),** the M5 commit **`a371d8d`** and the pre-M5 tree **`5a52fc3`** (exports) against
the final code (`ADVANCED.md` 11.3, `BALANCE.md` 15.1):

- **Fixed and tested:** a deployed form was pushable while it fired from an attack order or stood anchored on patrol
  (`utility.test.js` "not pushed while it fires ...", which fails on `a371d8d`); Shift+D behind Hold never ran (now
  in front of an endless order; `utility.test.js` "a queued switch ..."); a held D switched again on every key repeat
  (e2e: D held with 6 auto-repeats sends one switch and keeps the peek; the step fails on `a371d8d`, 7 switches); the
  Ring's colour now passes `palette.test.js` (new test). The Forge utility unit is renamed Jackrig (it was the
  Outrigger in the M5 results above; `ADVANCED.md` 13).
- **Added:** `ai-micro.test.js` "a Hard Carillon (close) uses the melee rule"; e2e "touch: deploy" holds the Anchor
  button first (the tooltip and the anchored reach show, nothing is switched) on the phone (both ways) and the iPad.
- **Classic identical:** the four `aimatch --hash` commands (362 games) print byte-identical files to `5a52fc3`; the 26
  Chapter 1 battles the same text; `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` the same table (only the elapsed
  time differs). **Deep Tier:** `--hash --tech deep --all normal|hard --mixed --maps two --seeds 1-4` (288 games)
  byte-identical to `a371d8d` (the Hard file also to the pre-M5 tree), so the M5 balance gates stand as measured.
  Normal Lumen mirror, six maps, seeds 1-8 (48 games): the Carillon trained in every game reaching 10 minutes, 5-8 %
  of Lumen's army value (gate at most 25 % in any pairing).
- **Performance** (CPU time, interleaved, `stress.mjs --no-prof --runs 5`, four rounds, a quieter host): Classic old
  1.852/1.819/1.883/1.890 ms, new 1.793/1.858/1.775/1.770 ms (within noise). Forced clash against the new Classic in
  the same rounds: M4 weighted roster 2.134/2.093/1.994/2.080 ms (+12 to +19 %), **M5 weighted roster
  2.243/2.023/2.113/2.067 ms (+9 to +25 %, median about +18 %; gate 15 %: not met)**, within noise of M4's. The first
  of the five runs of the M5 weighted roster is always the slowest by far (4.0-4.6 ms against 1.9-2.4 ms for the
  others; 2.1-2.8 ms for the other rosters): V8 recompiles `separate()`, `mobility()` and `nudge()` more often while
  anchored units first appear in the crowd (`--trace-opt`: 45 compilations against 34). It costs once per process,
  not per game minute; the gate stays open with the clash method for M7 (`BACKLOG.md`).
- **Tests:** `npm test` 805 of 805; `tools/check.sh` passes (chess 34, horde 34, jcode 176, rift 805, stun 3); e2e `ONLY=deploy` (the four deploy steps) passes.

**M5 review (2026-12-24),** `b07ad50` (an export) and the pre-M5 tree `5a52fc3` against the final code (`BALANCE.md`
15.2, `ADVANCED.md` 11.3):

- **Fixed, each with a test that fails on `b07ad50`** (`utility.test.js` unless named): a pack-first restarted by
  orders re-issued within 1 s (a Defend garrison, Hard's rally: the anchored Jackrig never moved); a Jackrig that
  anchored on patrol skipped its point when it walked on (the 6 s stuck rule ran while it stood anchored); an attack
  on a flyer out of the anchored reach packed, dropped the order and anchored again (now: walk into reach, anchor,
  fire; also from a right click with a mobile Jackrig; e2e); the 12-tile air test let a flyer out of reach park a
  Jackrig (now 10 tiles, ground units close win over a flyer out of reach; it also no longer reacts to flyers the
  mobile form cannot see); Shift+D behind Patrol or Guard was undone at once (now refused with the reason);
  `utility()` anchored units the army sent walking (`ai-micro.test.js`). Also: "(air)" on the card only for the
  patrol's own anchoring; the Anchor tooltip and touch hold card say what anchoring does (e2e checks "only flyers");
  the Ring tests check Braced targets and a structure target, and the tautology `events.length >= 0` is gone.
- **Art:** the anchored Jackrig draws its legs and hull at the facing it anchored at and turns only the drum (two
  cached layers, `art.js` `blitLook`); the Burrback is a brown seed husk with a team saddle band; the Carillon's bells
  are bigger with dark mouths. No gradient, filter or shadowBlur; two blits per anchored Jackrig.
- **Classic identical:** the four `aimatch --hash` commands (362 games) `cmp`-identical to `5a52fc3`; the 26 Chapter
  1 battles and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` the same (elapsed time only). **Deep Tier:** the Hard
  hash sample (144 games) identical to `b07ad50`; Normal 12 of 144 changed (Forge games with a Jackrig). Re-recorded
  on purpose: the Normal Deep Tier game in `ai-micro.test.js` (its first six checkpoints, to 12:00, unchanged).
- **Gates:** `BALANCE.md` 15.2 (Normal 54 / 47 / 49 %, Hard vs Hard as in 15, Hard vs Normal 90 %, Easy as before,
  Carillon 62 % and 1 %, raid lab 625 of 648 line for line).
- **Performance** (CPU time, interleaved, `stress.mjs --no-prof --runs 3`, three rounds, load about 1.5): Classic old
  2.025/1.923/1.910 ms, new 1.983/1.900/1.905 ms (within noise). M5 weighted roster (`--roster deep --casters 2
  --utility 3`): `b07ad50` 2.325/2.327/2.255 ms, final 2.206/2.287/2.334 ms (the same; +11 to +23 % over the new
  Classic, gate 15 %, open with M7 as before); every type in turn 2.805/2.420/2.435 ms (+22 to +41 %, information).
  The first of the three weighted runs is still the slow one (3.9-4.4 ms).
- **`npm run shots`** (ms per frame, `b07ad50` → final, two interleaved rounds): teams 3.50, 3.58 → 3.20, 3.07;
  teams-far 12.00, 12.00 → 12.48, 11.93; game8 4.48, 4.26 → 4.01, 4.22; **game8-classic 2.87, 2.55 → 2.79, 2.71**
  (the Classic comparison: the same); utility 0.86, 0.65 → 0.61, 0.70; utility-far 1.26, 1.19 → 1.19, 1.16;
  utility-live 0.85, 0.89 → 0.85, 0.83.
- **Tests:** `npm test` 812 of 812 (new: six `utility.test.js` tests and one `ai-micro.test.js` case, the patrol and
  Ring tests extended); `tools/check.sh` passes (chess 34, horde 34, jcode 176, rift 812, stun 3); the full
  `npm run e2e` (63 steps) passes, with the deploy step's right click on a flyer out of reach and the touch hold's
  "only flyers" check.

**A4 results (2026-12-24),** Base Autonomy level Full and the Surplus switch (`AUTOMATION.md` 5.2-5.7, 7.1-7.3, 8.5,
row A4 of 9; `BALANCE.md` 16), the pre-A4 tree `3a8cfee` (an export) against the A4 code:

- **Classic identical:** `aimatch --hash` recorded on `3a8cfee` before any change and `cmp`-identical on the final
  code: Normal and Hard `--all L --mixed --maps two --seeds 1-4`, Easy vs Hard on Ember Basin and Ashen Crossing,
  8 players on Cinder Saltire. **Deep Tier samples:** the same Normal and Hard commands with `--tech deep`, identical
  too (no AI game uses Full). 650 games in all. The 26 Chapter 1 battles (12 minutes, hashes every 2 minutes) print
  the same text; `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` the same table (2-0, 2-0, 1-1; marks 3 of 3; only the
  elapsed time differs). A game that never turns Full on keeps every hash: the Surplus state is hashed with `mixIf`
  only when set, Keep (0) hashes as never set, and Full on and off before a think hashes as never set
  (`full.test.js`).
- **New tests** (`test/full.test.js`, 19): for each faction in Classic and in Deep Tier a Full main base fills its
  40-supply army by 12:00 with 1-3 producers, its lab, at most 2 towers and Weapons, and never a main building, a
  tier-3 structure, a duplicate tech structure or an `err`; a Full expansion researches at your Armory at the main
  base (never a second) and the research button names the base; Keep, Reinforce (the surplus reaches your rally and
  is yours, the garrison stays, replacements come), `mainRally`; Attack waves (none without a seen enemy main
  building, then only surplus units at 16 supply for the seen base, no Jackrig, the garrison home) and the end of a
  wave; Surplus refused below the Full setting and on bases not on Full, target-state presses, the hash rule; Full to
  Defend and Off (one basic producer, 2 towers, a 12-supply garrison, no lab tagged); ledger invariants with Full and
  Surplus over 12 seeded random scripts after every tick; your walking build with a Full base spending beside it;
  unused means identical; the texts (activation line, counts, statuses, end-screen line); a governed base's Jackrig
  is never put on guard and anchors against a flyer. Also: `card-slots.test.js` (the sub-card's 8 buttons and keys,
  Full's two presses, the Surplus cycle and its icons, Full locked under Limited, the research button text),
  `automation.test.js` (each lobby setting with Full and Surplus), `rooms.test.js` (Limited refuses Full and
  `surplus`, Full relays both), `determinism.test.js` (seat 1 on Full with Attack waves and Reinforce in the scripted
  games, integer state), `resume.test.js` (Full and Surplus in the log).
- **Strength gates** (`scripts/fulllab.mjs`, `BALANCE.md` 16): cap 36 of 36 by 12:00 (Classic and Deep Tier; gate 80
  %); fair 99 % and 99 % (gate 70-100 %; per faction 97-101 %); abuse: a seat with only 3 Full bases on Attack waves
  never won against Hard or Normal (36 games each; also with the expansions given free and the enemy base seen from
  3:00, Classic and Deep Tier); never a main building, duplicate tech structure, tier-3 structure or capital in the 360
  Full games of the final runs (gate: none in 48), no `err`, no governor error.
- **Raid lab** (Defend, final code): 625 of 648 in Classic and in Deep Tier over 24 seeds, identical line for line
  to the A3 review table.
- **Performance** (`scripts/govload.mjs`, Cinder Saltire, 8 seats x 2 hubs, minutes 1-12, CPU time; load 1.5-3):
  no Autonomy 0.19 ms per tick (344 entities); 16 Defend governors 0.081-0.088 ms (`3a8cfee` 0.075-0.076 in the same
  interleaved rounds: +7 %, the seat-wide structure count of the shared pass); **16 Full governors 0.126 ms** (Keep),
  0.151 ms with Attack waves, 0.126 ms with 16-unit raids at minute 7, 0.125 ms with the main bases on Upkeep and the
  expansions on Full; governors' worst tick 3.0-5.2 ms, 18-54 of 13,200 ticks over 1 ms. With the 8.4 reference of 8
  Normal computers (1.055 ms) that is 1.18-1.21 ms against the 1.30 ms gate (the A3 reading). The whole tick of the
  Full load is 1.66 ms (1.87 with waves): it holds 1,235 entities, sixteen 40-supply armies on one map, which cost
  what any army of that size costs. A complete Full base returns before building the computer's context when nothing
  changed since its last think (`fs`, as Defend's early return; the cap and fair labs print the same results with and without it).
- **`npm run shots`** (ms per frame, `3a8cfee` → final; host load 1.5-3, the 13 default scenes): units 1.80 → 1.58,
  1.63; battle 5.50 → 4.36, 5.37; teams 4.31 → 5.54, 4.85; teams-far 18.89 → 21.89; the rest within 0.4 ms either way.
  A4 draws no new world art (only the cached card icons: Full's gold pennant, the three Surplus states).
- **e2e:** `ONLY='autonomy|full'` (the mouse Autonomy step with the 8-button sub-card, the new "full by keyboard and
  mouse" step: F once arms and sends nothing, F F sets Full, the lines, E and a click cycle Surplus, the end screen's
  Autonomy line) and `ONLY='lobby setting|touch: Autonomy'` (the phone both ways and the iPad: Full by two taps,
  Surplus by a tap, both 44 px; the lobby's Full without "(later update)", Full locked under Limited, a Full room
  relays F F and E through the server) pass.
- **Tests:** `npm test` 832 of 832; `tools/check.sh` passes (chess 34, horde 34, jcode 176, rift 832, stun 3).

**A4 completeness pass (2026-12-24),** the A4 code checked item by item against `AUTOMATION.md` 5-8 and the A4 row:

- **Fixed:** Off on a Full base stopped a wave under way where it stood (lowering the level kept its orders): units
  away from home now keep their orders and the units at home are handed to you idle; research a Full base started at
  your lab no longer names the base after Off or a hub loss (`lab.res.gov` cleared); two Full texts still said
  "garrison" ("Waiting: flux for the army", "Army full · no room for a Gun Turret in the base area").
- **New tests** (`full.test.js`, 24 now): the 8.5 no-map-hack case for Full in Deep Tier (an unseen enemy air group
  changes neither the army mix, so no Jackrig, nor wave readiness, the threat flag, the structures and tower spots,
  nor any status line); hub lost with a wave under way and research running (one message, no tag left, the wave goes
  on, the research is yours); Off with a wave under way; caretaker take-over and release on Full (pauses, tags kept,
  no wave, goes on); a governor exception inside a Full think (one message and the governor off; with `rethrow` the
  test fails).
- **Performance gates not measured in A4** (`scripts/govload.mjs` gained `--patrol`, every seat's whole patrol point
  budget on two looping routes of 6 own units, `--still` for the same units without routes, and `--ai normal`, the 8.4
  reference in the same session). The host ran at load 6-9 from other work, so only ratios within one session count
  (the reference measured 1.45-1.69 ms per tick against the documented 1.055). Two interleaved rounds: the governors
  of 8 seats with Upkeep on the main base and Full on the expansion (and the patrol budget) take 0.15-0.23 ms, about
  12 % of the session's reference (the A4 quiet reading 0.125 ms, 11.8 %); the patrol routes cost 0.03-0.08 ms over
  the same units standing (about 4 %; the 48 units themselves another 0.05-0.10 ms). So the 8.4 load is about +16 %
  over the reference (gate +23 %, 1.30 ms: about 1.22 ms against the documented 1.055), +21 % even counting the
  patrolling units as extra. **Rejoin:** a 30-minute game of that load (`--level mixed --patrol --minutes 30`):
  the governors take 8.0 % of the replay (0.214 of 2.689 ms per tick), so a rejoin is 8.6 % longer than without them
  (gate 25 %). **Peak:** the loads' worst ticks (52-98 ms wall on this host) stay below the reference run's own peak
  in the same session (46-108 ms); the strict additive reading stays unmet, as for Defend (`BACKLOG.md`).
- **Whole `npm run e2e`** (64 steps, not only the Autonomy ones): all passed on the final code.
- **Re-run on the final code:** `aimatch --hash` (the same 650 games) `cmp`-identical to `3a8cfee`; the 26 Chapter 1
  battles and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` identical. The changes touch only Off and hub loss of a
  governed base, so the Full labs and the raid lab are unchanged by construction. `npm test` 837 of 837;
  `tools/check.sh` passes (chess 34, horde 34, jcode 176, rift 837, stun 3).

**A4 review fixes (2026-12-24),** the engine and gameplay reviews of A4 (each finding reproduced with the reviewers'
scripts first):

- **Fixed (engine):** a mined-out Full base returned before its army code, so a wave under way never ended and its
  survivors stood idle and tagged at the enemy base (the garrison, Reinforce and the army count stopped too; the
  Defend garrison had the same gap before A4): the army code now runs first; Reinforce gave the base's Jackrigs away
  (now never sent; the garrison controller keeps them); `b.gov.sp` shared the hash tag `0x60b000` with the seat's
  settings (Surplus 1 / settings 0 hashed as Surplus 0 / settings 1): the Surplus, the wave's size and `wc` now each
  have their own tag; lowering Full to Defend left `lab.res.gov` (the research button still named the base) and
  dropped Full's queued item at the producer Defend keeps (the unit came out idle and untagged after base funds paid
  for it): cleared, and the item becomes Defend's `pq`; the "Training X" status named the last id in `pqs`, not the
  unit just queued; a wave whose target cannot be reached re-issued its attack forever (now home after 90 s without
  getting 2 tiles closer, unless within 12 tiles); the Surplus command's wave end now runs under `safe()`.
- **Fixed (gameplay):** the hold card ran off a phone held sideways (a Lumen base on Full: the Autonomy button at
  390-434 px in a 390 px viewport): its height is capped to the clear map rect, the body scrolls and the buttons stay;
  under repeated raids a Full base never built its tech producer (a third Barracks took the last place, so no Foundry
  and no Jackrig): the last place is the tech producer's while the seat has none and the mix wants its units, and the
  tech producer needs the mix to want one of its units; Lumen trained no Cantor under raids (root cause: `casterUse`
  read only the enemy units in sight, which between raids were none, while the mix read the 2-minute memory; a
  governed base now passes that memory as `S.foeMem`); the Carillon's work (`S.foeSwarm`) was never set in a
  governed base's context (now from the seen light melee units); the Surplus button marks the state in force (a small
  green ▣, ➜ or ⚔); leaving Full takes two presses while the base has an army; texts: "no enemy base seen yet, scout
  one to start", a Thornkin activation line names both Thorn Spines, research a base finished reads "East base:
  Weapons II complete" without the build sound, the end screen reads "Commander · Autonomy: ...", "Needs workers or
  funds" no longer shows beside just-adopted (idle) workers.
- **Not changed, with reasons:** Thornkin's Grafter and Burrback never beat Spitters for the Spawning Den under
  Normal's greedy rule within 40 supply (root-caused, `BACKLOG.md`; changing the rule would change the computer and its
  hashes); the 8.4 peak gate's reading is the user's (`AUTOMATION.md` 8.4); the fair gate's per-faction and 24-seed
  readings are written in `AUTOMATION.md` 8.5. The Surplus outline the review saw was the mouse hover; the new corner
  mark answers it.
- **New tests:** `full.test.js` (now 33): determinism and resume with Full at work (16 Deep Tier minutes on Ashen
  Crossing against a Normal computer: at least one wave, one Reinforce send, one research item and two producers,
  then the resumed game matches at the snapshot and 90 s later; the integer walk); a mined-out base ending its wave;
  the 90 s stall; Reinforce keeping a Jackrig; the hash tags; Full to Defend with research and a queued unit; Forge
  under Wasp raids gets its Foundry and Jackrigs, Lumen under Skitter raids its Cantors; the texts. `card-slots`: the
  Surplus mark and the two-press leave. e2e: "full by keyboard and mouse" checks that one U press with an army does
  not leave Full; the touch runs check the Surplus mark; a new step holds a Lumen base on Full on a phone held
  sideways and checks the hold card's Autonomy button is on screen.
- **Gates on the final code:** `aimatch --hash` (normal, hard, normal-deep, hard-deep, easy, eight; the 650 games)
  `cmp`-identical to `3a8cfee`; the 26 Chapter 1 battles and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2`
  identical; raid lab 625 of 648 in Classic and Deep Tier, line for line; `fulllab` cap 36/36 both techs, fair 99 %
  both, abuse never won (Hard and Normal, both techs), `--scouted --given` never won in Classic and 35 of 36 against
  Hard in Deep Tier (gate 80 %; `BALANCE.md` 16.1); never 0 violations in 360 Full games.
- **Performance** (`govload.mjs`, two interleaved rounds, host load 4.5-5; reference `--ai normal` 1.44-1.61 ms per
  tick against the documented 1.055): Upkeep plus Full per seat with the patrol budget, governors 0.154-0.159 ms (about
  10 % of the session's reference); 16 Full governors 0.171-0.174 ms (11 %), 0.184-0.197 with Attack waves, 0.172-0.184
  raided; 16 Defend governors raided 0.098-0.109 ms. Scaled to the documented reference that is about 1.17 ms for 16
  Full governors (gate 1.30 ms), in line with A4's 0.126 ms on a quiet host. Peak: see `AUTOMATION.md` 8.4 (decision
  for the user).
- **Tests and e2e:** `npm test` 846 of 846; `tools/check.sh` passes (chess 34, horde 34, jcode 176, rift 846, stun 3).
  The whole `npm run e2e` (65 steps with the new one): 64 passed; "touch: the tutorial played by touch at 844x390"
  timed out once at step 15 (a tap on an Engineer while the host ran at load 5) and passed 3 of 3 times run alone
  (`ONLY='tutorial played by touch'`); it touches no Autonomy code.

**M6 results (2026-12-24),** siege (`ADVANCED.md` 3.3, 3.6, 3.7, 3.9, 3.10, 4.1-4.3, 7.1, 7.2, 8.4; `AUTOMATION.md`
2.2 and 9 row M6; `BALANCE.md` 17), the pre-M6 tree **`4eb98d4`** (an export) against the final code:

- **Classic identical:** the four `aimatch --hash` commands above (362 games) print byte-identical files (`cmp`:
  Normal 144, Hard 144, Easy vs Hard 72, 8 players 2), recorded before any M6 change and run again on the final code;
  the 26 Chapter 1 battles print the same text and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` the same table.
  Recorded hashes in `scenario.test.js` and every Classic case of `ai-micro.test.js` unchanged. Re-recorded on purpose
  (`BALANCE.md` 17): the Normal Deep Tier game (its first four checkpoints, to 8:00, are M5's) and the Hard Deep Tier
  Thornkin-Lumen game (its first three, to 6:00).
- **New tests:** `siege.test.js` (19): the roster and research slots; a delayed hit lands at its tick with damage
  worked out at landing (full within 0.4 tile, half to the edge, workers half, credit to a dead shooter's owner); Fast
  Fuses; Shaken stops repair for 5 s; Engineer guard skips a Shaken ward; brambles tick, slow, Shake structures and
  last 9 s with Deep Roots; **zone order-independence** (the same zones planted in the opposite order give the same
  state and hash); the 12-zone cap (oldest goes) and pathing through brambles; hashing only while hits or zones
  exist; **minimum range for every order kind** (attack, attack-move, hold, patrol, guard, smart and the deployed
  form: no shot is ever fired with an edge gap below the minimum); a deployed Heliostat drops an attack inside its
  dead zone; Unfold and Swift Unfolding; **siege on patrol never chases** and **the Heliostat patrols folded**; **Hard's
  dodge** (nothing before 12 ticks, at most half the units under a marker, nearest the edge first, each marker once)
  and its brambles rule (it ignores its own team's markers and steps out of enemy brambles it stands in); the vision
  limit holds by construction (only units under a marker move, and `dodge` still asks `seenBySeat` of the marker's
  point, so a marker in fog is never read); the tower line (3 Breakers against 4
  turrets and 2 Engineers, inside 30 s, no damage taken); the Heliostat's card. `determinism.test.js`: a siege fight
  (shells, pods, brambles, Shaken, the unfolded beam) replays identically with integer state; `resume.test.js`: a save
  with a pod in flight and a bramble growing rebuilds to the same hash and the same `hits` and `zones`;
  `full.test.js`: a Thornkin base raided by Hawks trains a Burrback, and a Full base builds its tier-3 structure after
  10:00 and trains a Breaker when its army has room (never a Heliostat; nothing in Classic); card slots, the blast
  list, palette (brambles and Shaken). **`npm test` 870 of 870; `tools/check.sh` passes** (chess 34, horde 34, jcode
  176, rift 870, stun 3).
- **e2e** (`ONLY='^siege by|touch: siege' npm run e2e`, 5 steps, all pass): mouse and keyboard (slot 4 Unfold with
  D, hovering shows the unfolded reach, D unfolds both Heliostats, the button reads Fold, a right-click move folds
  them first, an enemy shell marker is drawn) and touch on a phone in both orientations and an iPad (the 44 px
  button, a hold explains and shows the reach without switching, one tap unfolds, one tap folds).
- **Labs** (`scripts/siegelab.mjs`, seeds 1-12): **open ground** (4 siege units, the Heliostats unfolded, against an
  equal-value army of each faction's line units, Hard tactics on both sides): the siege side won 0 of 108 runs (gate:
  no siege unit beats an equal-value mobile army). **Tower line** (3 siege units of each faction against 4 towers of
  each faction 3 tiles apart, 2 workers repairing): the line fell in 108 of 108 runs, 22.6-29.3 s (Breakers 23.3-27.4,
  Sowers 22.6-28.6, Heliostats 23.3-29.3), and no siege unit took a hit (all from outside the towers' reach).
  **Dodge rate** (3 Breakers shelling 8 held units for 12 s, Hard's dodge passes on and off): with dodging 10 % of the
  Riflemen, 7 % of the Spitters and 37 % of the Lancers under a marker were out of it when it landed, and the damage
  taken halved (2,400 against 4,800, 4,080 against 8,160, 4,956 against 7,284); with Fast Fuses (0.75 s) none
  (designed: 7.2).
- **Balance gates** (`BALANCE.md` 17): Normal vs Normal 57, 49, 50 % (met; Glass Verge Thornkin-Lumen 42 % over 96
  games, met); Hard vs Hard 44, 65, 44 %, 3 of 18 cells outside 30-70 % (met) after `siegeLate` and the 3 s cast
  spacing (Hard's cast-share gate 45 %, it casts 47 %); Tallow Drift Thornkin-Lumen 25 % the one named cell left;
  Hard vs Normal 94, 88, 88 % (met); Easy vs Normal 2-210 (4) and Easy vs Hard 1-212 (3), as in M5 (met); timeouts 1
  and 1 (M5 9 and 5); games over 14 minutes shorter (Normal 16:04 against 16:47, Hard 16:09 against 16:22); tier-3
  adoption W/A III 88 % and 59 % (gate 50 %).
- **Autonomy:** raid lab (`raidlab.mjs --maps duel,crossing,folds --seeds 1-24`) 625 of 648 in Deep Tier and in
  Classic, as before. Full labs (`fulllab.mjs`, 36 runs each): cap 36 of 36 in Deep Tier and Classic; fair 96 % in
  Deep Tier (95, 97, 96 % per faction) and 99 % in Classic (gate 70-100 %); abuse (3 Full bases on Attack waves,
  scouted, Deep Tier) never won against Hard or Normal (36 of 36 each; gates 80 and 60 %); never a main building,
  duplicate tech structure, second tier-3 structure or capital, no `err`, no governor error.
- **Performance** (CPU time, interleaved, `stress.mjs --no-prof --runs 3`, three rounds, host load 2.6-3.5 with other
  work; the first run of each set is about 1.6 times the others, V8 warming up, so the median is read). Forced
  clash, Classic old against new (the same games): medians 3.281/3.374, 3.184/3.290, 3.337/2.111 ms (noise). **The
  M6 weighted roster** (`--roster deep --casters 2 --utility 3 --siege 3`: 3 siege units per seat behind the army,
  the Heliostats unfolded; 3.3 shells in flight and 10.7 zones alive per tick) 3.907/3.855/3.725 ms, **+12 to +19 %
  over Classic** in the same rounds, against the M5 weighted roster's 3.925/3.692/3.069 (+14 to +18 %): siege adds
  0-5 %, inside the noise; the clash gate stays information until M7 (`BACKLOG.md`). **8 Hard computers** on Cinder
  Saltire, first 10 minutes, seeds 1-2, two rounds (wall ms per tick, average): Deep Tier 1.21/1.01 and 0.99/0.97
  (mean 1.05) against Classic 1.11/0.74, 1.07/1.05, 1.15/0.91 and 0.99/0.94 (new and old, the same games; mean 1.00):
  **+5 %** (gate 15 %); the pre-M6 Deep Tier 1.12/1.10 and 1.12/1.08 in the same rounds (M6 not slower). Worst
  minute: Deep Tier 1.45-2.29 ms against Classic 1.34-2.40 (gate +20 %). **Met.**
- **`npm run shots`** (ms per frame, the pre-M6 build and the M6 build interleaved, a host at load 3-4):
  `game8-classic` 5.28, 5.54, 5.90, 5.72, 6.05 old against 5.66, 5.89, 5.64, 5.68, 5.34 new (means 5.70 and 5.64:
  the same); `units` 1.81/1.78 against 1.98/1.67, `utility` 0.90/0.88 against 0.89/1.10 (noise). `battle` and `far`
  spawn every unit type, so they now include the siege units with their shells and brambles: 4.13/4.40 → 8.84/6.69
  and 1.56/1.68 → 1.93/2.42. The new scenes: `siege` 0.91/0.74, `siege-far` 1.66/1.45, `siege-live` 1.41/1.05;
  sprite caches 7-15 MB. Markers and brambles read at far zoom (gallery `siege-far`).

**M6 completeness pass (2026-12-24)** (`ADVANCED.md` 11.3 progress, `BALANCE.md` 17.1), the same pre-M6 tree
`4eb98d4` against the final code:

- **Classic identical:** the four `aimatch --hash` commands (362 games), the 26 Chapter 1 battles and `campaignsim
  odds '^6\.(3a|4a|5a)$' --seeds 2` print byte-identical files (`cmp`) on the final code. Every Classic recording in
  `ai-micro.test.js` and `scenario.test.js` unchanged; the Hard Deep Tier Thornkin-Lumen recording re-recorded (the
  first three checkpoints, to 6:00, are M4's; Thornkin now wins at 10:05).
- **New tests** (`siege.test.js`, 19 → 23): Hard's Breaker steps out of a turret's reach + 1 tile while it reloads,
  stays at 9.6 tiles, and fires before it steps; Hard Thornkin spreads within an enemy Cantor's reach and not
  without one; a Seared Spitter does not walk out to regenerate (an unseared one does); Hard unfolds a Heliostat at a
  structure its seat sees, not at one only the unfolded reach would cover (the same case unfolded before the fix).
- **Gates re-run:** Hard vs Hard 864 games (3 of 18 cells outside 30-70 %, the five named small-map cells inside,
  timeouts 1, games over 14 minutes 95 at 16:12, W/A III 57 %, Hard's aimed casts 53 %); Hard vs Normal 432 games
  (94, 88, 88 %); Normal vs Normal 864 games (57, 49, 50 %, the cells of 17 with one Ashen Crossing Forge-Lumen game now a timeout; 856 of 864 games identical; timeouts 2, over 14 minutes 94 at
  16:05, W/A III 88 %); Easy vs Normal 2-210 (4), Easy vs Hard 1-212 (3), as in 17.
- **Labs:** `siegelab.mjs open` 0 of 108 siege wins; `line` 108 of 108 lines fell (Breakers 23.3-27.4 s, Sowers
  22.6-28.6, Heliostats 20.7-23.7, from 23.3-29.3: Normal's unfold rule now waits for a tower its seat sees), no siege unit
  hurt; `dodge` 10 / 7 / 37 % of the units under a 1.25 s marker out (damage 2,400 / 4,080 / 4,956 against 4,800 /
  8,160 / 7,284), 0 % against Fast Fuses. Raid lab (Deep Tier) 625 of 648. Full abuse (Deep Tier, scouted) never won,
  36 of 36 against Hard and against Normal. Full cap and fair use no computer tactics and Normal at tier 2 (neither
  rule reaches them), so they stand as in "M6 results".
- **Performance:** 8 Hard computers on Cinder Saltire (10 minutes, seeds 1-2, two rounds, wall ms per tick): Deep
  Tier 1.30, 0.91, 1.04, 0.89 (mean 1.04) against Classic 1.41, 1.41, 1.54, 0.78 (1.29) and the pre-M6 Deep Tier
  1.01, 1.14, 1.02, 0.93 (1.03): within the gates (host load 4 with other work). `npm run shots` (old and new trees
  interleaved, two rounds): `teams` 6.37/6.37 → 5.26/4.66, `game8` 6.52/5.22 → 6.48/6.22 (+8 %), `battle` 6.43/5.67 →
  5.95/6.70 (+5 %): within +10 %; `teams-far` timed out waiting for its terrain in both trees at that load (a tool
  limit, not a regression). (The `battle` 4.13/4.40 → 8.84/6.69 of "M6 results" was host noise.)

**M6 review fixes (2026-12-25)** (`ADVANCED.md` 11.3 progress, `BALANCE.md` 17.2), the pre-M6 tree `4eb98d4` for
Classic and the M6 completeness code `fcccc2a` for the rest:

- **Classic identical:** the four `aimatch --hash` commands (362 games), the 26 Chapter 1 battles and `campaignsim
  odds '^6\.(3a|4a|5a)$' --seeds 2` print byte-identical files (`cmp`) to `4eb98d4` on the final code. The Normal
  Deep Tier recording in `ai-micro.test.js` re-recorded for the wider hit and zone hash only (with the old hash formula
  all eight checkpoints match the M6 recording; the last one has a pod and a bramble patch alive).
- **New tests** (`siege.test.js` 23 → 30, `full.test.js` +1, `data.test.js` +3 cases): a folded Heliostat idle within
  sight of a turret stays and never fires at it, and a right click on the turret is taken as an attack; an attack
  order on a turret from 12.6 tiles walks it no closer than 9 tiles, unfolds it and breaks the turret unhurt, and
  from 1.6 tiles it steps out of the 4-tile dead zone first; an unfolded Heliostat ordered onto a Habitat or a Walker
  out of reach folds, walks back into reach, unfolds and fires, never within 9 tiles; a Breaker idle or on Hold with
  an enemy inside its dead zone fires at another enemy in reach (engine review gap a); Hard leaves a unit walking out
  to heal and one on a move alone under a marker, the others still step out (fails on the old code); dodging while
  retreating ends with the walk to the rally point, and a lone unit under a marker stays (the half cap's floor;
  gaps c and the vision note); rule 4b ignores a turret under construction (gap b); a Defend or Full base adopts no
  Heliostat, folded or unfolded, and leaves an unfolded one unfolded with no order (fails on the old code);
  `effectProblems` refuses research that changes a delayed-hit weapon's damage or bonus and accepts Fast Fuses'
  flight time. The first three Heliostat cases fail on the old code.
- **e2e:** the siege steps also right-click (mouse) and tap (phone landscape and portrait, iPad) an enemy Gun Turret
  8 tiles beyond the folded Heliostats: an attack order on it, both unfold in reach, the beam hits it.
- **Gates re-run:** Hard vs Hard 864 games (44, 65, 52 %; 3 of 18 cells outside 30-70 %; timeouts 1; games over 14
  minutes 95 at 16:10; W/A III 56 %; casts 53 %); Hard vs Normal 432 games (94, 88, 88 %); Normal vs Normal 864 games
  (57, 49, 50 %, every cell as in 17.1 but one timeout now a win; timeouts 1; over 14 minutes 93 at 16:05; W/A III
  88 %); Easy vs Normal 2-210 (4), Easy vs Hard 1-212 (3).
- **Labs:** `siegelab.mjs open` 0 of 108 siege wins; `line` 108 of 108; the new `line --orders` (plain attack orders
  on the nearest tower, the player's case) 108 of 108, no siege unit hurt; `dodge` 10 / 7 / 37 %, 0 % against Fast
  Fuses; raid lab 625 of 648 in Deep Tier and in Classic; Full (Deep Tier) cap 36/36, fair 96 %, abuse never won (36
  of 36 against Hard and against Normal), never a main building, duplicate tech structure, second tier-3 structure or
  capital.
- **Tier-3 adoption on 128x128 maps** (`--map winds` and `--map throat`, 4 players, `--seeds 1-4 --tech deep`, Hard
  and Normal; the 2-player gate runs cover only 64x64 and 96x96): Normal tier 3 in 20 of 32 seat-games over 12
  minutes (63 %, gate 30 %), W/A III 16 (50 %); Hard tier 3 in 12 of 24 (50 %), W/A III 2 of 24 (free-for-all: seats
  fall early).
- **Performance:** 8 Hard computers on Cinder Saltire (10 minutes, seeds 1-2, wall ms per tick, the final code and
  `fcccc2a` interleaved): two rounds at host load 5 (Deep Tier 1.64-1.75 against Classic 1.32-1.56; `fcccc2a` Deep
  Tier 0.79-1.67, too noisy to read) and three on a quiet host (load 1.3-1.5): Deep Tier 0.74, 0.64, 0.75, 0.65, 0.75,
  0.64 (mean 0.70) against Classic 0.64 (+9 %, gate 15 %), `fcccc2a` 0.70 against 0.66; worst minute 1.39 against
  Classic's 1.26 (mean; `fcccc2a` 1.40 and 1.34). `npm run shots` (`fcccc2a` and the final build interleaved, two
  rounds): `siege` 0.59/0.59 → 0.67/0.57, `siege-far` 1.00/1.23 → 1.05/1.00, `battle` 4.25/4.12 → 4.06/4.02, `game8`
  4.39/3.82 → 4.39/3.83, `game8-classic` 2.75/2.94 → 2.59/2.60 ms per frame: within noise.

**M7 results (2026-12-25),** pinnacles (`ADVANCED.md` 3.11, 4.1-4.3, 7.1, 7.2, 8.1, 11.3 row M7; `AUTOMATION.md` 9
row M7; `BALANCE.md` 18), the pre-M7 tree **`4068f7b`** (an export) against the final code:

- **Classic identical:** the four `aimatch --hash` commands (362 games: Normal 144, Hard 144, Easy vs Hard 72, 8
  players 2), the 26 Chapter 1 battles and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` print byte-identical files
  (`cmp`), recorded before any M7 change and run again on the final code. Recorded hashes in `scenario.test.js` and
  every Classic case of `ai-micro.test.js` unchanged. Re-recorded on purpose (`BALANCE.md` 18): the Normal Deep Tier
  game (its first six checkpoints, to 12:00, are M6's; Forge trains a Dockbarge at 15:46).
- **New tests:** `capitals.test.js` (19): the roster (limit 2, tier 3, producers, slot 6); **the limit counted at
  command time** (a third train order in the same turn is refused, queued units count, 1 with 5 or more players);
  **Broadside** (2 s flight, its marker as a delayed hit, 40 to units, 20 to workers, 100 to structures, a unit that
  walks out takes nothing, the 45 s cooldown; Brace halves it as blast); **Hard dodges a Broadside marker** (of the
  units that stepped out, at least 2 of 3 escape); **Field Dock** (Forge machines within 3 tiles heal 3 per second,
  not Riflemen, not another pinnacle); **Drain** (30 % of health damage, none from shields, **none while Seared**,
  capped at full); **Shed Thorns** by hand and by its trigger (3 enemies do not trigger it, 4 do), damage and Slow;
  **Covering Light only when settled** (not while moving, not on patrol, a guarding Gloriole settles when its ward
  stops), 35 % taken from its shields; **cover hand-over at 0 shields** (the lower-id Gloriole keeps a unit until its
  shields run out, then the other takes it); **Flare** (damage, the light bonus, workers half, Seared 5 s); **the
  capital repair cap** (two Engineers repair, a third waits; `auto.js` sends no third); **air radius 1.0 and
  separation** (two Dockbarges ordered onto one point end apart); the new state hashed only when set, a Classic game
  never has it; the computer's Broadside only at what it sees (none into fog), its Shed Thorns and Flare thresholds
  and the pinnacle weight's timing and supply rule. **`deep-roster.test.js`** (the M7 `ai.test` gate, 12 fixed Hard
  vs Hard games): each faction's Hard trains its pinnacle, siege unit and caster (where its aimed spell has a target),
  a utility unit where it has work, casts its aimed spell, uses its pinnacle power and unfolds its Heliostats.
  `card-slots.test.js`: the pinnacle powers in slot 6 (key E; self powers send at once). `data.test.js`,
  `siege.test.js`, `full.test.js` follow the Crane Hall's train list. **`npm test` 903 of 903; `tools/check.sh`
  passes.**
- **e2e** (`ONLY=pinnacle npm run e2e`, 4 new steps, all pass): mouse and keyboard (slot 6 Broadside with E on a
  Dockbarge, the aim ring with its caster and the units it covers, a click fires, the shells fly and the marker is
  drawn, the button shows "Ready in"; the Gloriole's card reads "Covering Light: on" once settled, E sends Flare at
  once without a mode) and touch on a phone in both orientations and an iPad (the 44 px button, the first tap places
  the ring and sends nothing, a tap inside fires at the ring; one tap on Flare sends it). The cast, deploy and siege
  steps and "tech setting" (then "Deep Tier"; "Deep Tier (preview)" again since the completeness pass) pass; the full `npm run e2e` passes on the final build (73 steps; its
  first run caught How to play's unit reference failing on the pinnacle powers, which have no energy and no form
  switch: `about.js` now prints their key and cooldown).
- **Labs:** `rootlab.mjs` (new; seeds 1-12): a lone Rootmaw loses to Walkers 0-12 and beats Lancers 12-0 in every
  kit setting, with 6 Spitters it loses to both 0-12 in every setting (Drain and Shed Thorns decide no fight;
  `BALANCE.md` 18). `siegelab.mjs helio` (new): Heliostat unfoldings inside a seen tower's reach 18 of 300 on
  `4068f7b`, 0 of 300 on the final code. `siegelab.mjs line` 108 of 108, no siege unit hurt. Raid lab 625 of 648 in
  Deep Tier and in Classic. Full labs: cap 36/36 (Deep Tier and Classic), fair 96 % (Deep Tier) and 99 % (Classic),
  abuse never won (36/36 against Hard and against Normal), never a capital.
- **Balance gates** (`BALANCE.md` 18): Normal vs Normal 56, 49, 51 % (2 cells outside 35-65 %; Ashen Crossing
  Forge-Thornkin and Thornkin-Lumen met at 96 games, 7 and 6 further than Classic); Hard vs Hard 43, 64, 53 %, 2 of
  18 cells outside 30-70 %; Hard vs Normal 94, 88, 88 %; Easy vs Normal 2-211 (3), Easy vs Hard 0-214 (2); timeouts
  1 and 2; pinnacles 1-2 % of army value at game end (gate 40 %); one side alone trained a pinnacle: Normal 72 %,
  Hard 69 % (gate 75 %); siege use met for every faction (Normal and Hard); tier-3 adoption W/A III 85 % and 63 %.
- **Performance.** The clash gate's method is now the weighted roster (`BACKLOG.md`): `stress.mjs --no-prof --runs
  3 --roster deep --casters 2 --utility 3 --siege 3 --pinn 2` (8 players: 1 pinnacle per seat, its power every 3 s)
  against `--roster classic`, interleaved, three rounds, read on each round's median run; host load 4-5 with other
  work (CPU time). Classic 3.797, 3.684, 3.783 ms; **M7 weighted 4.339, 4.343, 4.102 (+14, +18, +8 %; median +14 %,
  gate 15 %). Met**, close to the line; the M6 weighted roster 4.447, 4.208, 4.485 in the same rounds (+17, +14,
  +19 %), so the pinnacles add nothing measurable. **8 Hard computers** on Cinder Saltire (10 minutes, seeds 1-2,
  two rounds, wall ms per tick, load 4-5): Deep Tier 1.31/1.05 and 1.24/1.05 (mean 1.16) against Classic 1.26/1.13
  and 1.00/0.94 (1.08): **+7 %** (gate 15 %); worst minute 1.58-2.98 against 1.98-2.64 (gate +20 %). **Met.**
  `npm run shots` (`4068f7b` and the final build interleaved, two rounds, load 4-5): `game8-classic` 6.82/5.71 →
  6.28/5.70, `units` 1.80/2.02 → 1.77/2.08 ms per frame (the same); `battle` 6.56/7.42 → 8.10/8.08 (it spawns every
  type, now with the three pinnacles); new scenes `pinnacles` 0.92, `pinnacles-far` 1.66, `pinnacles-live` 1.31;
  sprite caches 6.5-20 MB. The three pinnacles read at far zoom in their team colours (gallery `pinnacles-far`).

**M7 completeness pass (2026-12-25)** (`ADVANCED.md` 11.3 M7 progress, `BALANCE.md` 18.1), on the final code:

- **Classic identical** to `4068f7b` again after the last `ai.js` change: the 362 `aimatch --hash` games, the 26
  Chapter 1 battles and `campaignsim odds` print byte-identical files (`cmp`).
- **New tests:** `determinism.test.js` "a Deep Tier fight with the pinnacles" (Broadside lands, Field Dock mends, two
  Engineers repair the Dockbarge, the Rootmaw drains, Shed Thorns by command and Flare with Seared, Covering Light
  diverts hits; two runs hash the same, integer state); `resume.test.js` "a Broadside in flight, a settled Gloriole
  covering" (rebuilt from the log to the same hash, hits and settle record); `palette.test.js` "the Covering Light
  colour" (clear of the 8 player colours, the accents, the statuses, the Ring and the brambles). **`npm test`
  906 of 906; `tools/check.sh` passes; full `npm run e2e` 73 of 73 (the "tech setting" step expects "Deep Tier (preview)" again).**
- **Gates re-run** (the commands of "M7 results"): Normal seeds 1-24 56 / 49 / 51 % (2 cells outside 35-65 %), Hard
  42 / 64 / 53 % (2 of 18 outside 30-70 %), Hard vs Normal 94 / 88 / 88 % and Easy 2-211 (3) and 0-214 (2) (both
  identical), one side alone with a pinnacle won 74 % (Normal) and 72 % (Hard), pinnacles 1-3 % of army value; siege
  use met on seeds 1-24 for every faction and level, and on seeds 1-48 for all but Hard Thornkin (6 of 13). Hard vs
  Hard seeds 1-3 on the M7 commit reproduced the gate run's winners and times game for game (108 games). Full labs:
  cap 36/36, fair 96 %, abuse never won against Hard or Normal, never a capital (identical). The raid lab runs no
  computer seat's `think()` (a governed base against an idle raider), so it was not re-run.
- **Performance** (interleaved, `stress.mjs --no-prof --runs 3`, three rounds, median run; host load 0.7-1.0, nothing else running):
  Classic 1.885, 1.908, 1.854 ms per tick; **M7 weighted roster 2.849, 2.376, 2.432 (+51, +25, +31 %; gate 15 %): not
  met.** A second set of three rounds with the M6 roster beside it: Classic 1.970, 1.866, 1.951; M6 weighted 2.217,
  2.204, 2.180 (+13, +18, +12 %); M7 weighted 2.339, 2.364, 2.356 (+19, +27, +21 %). The 3-run reading is ruled by the
  slow early runs of a process (V8 warm-up, which takes longer with the Deep Tier code paths: sorted runs such as
  1.835, 2.849, 3.838 against Classic's 1.825, 1.885, 2.254). **Steady state** (`--runs 7`, median, three rounds):
  Classic 1.684, 1.688, 1.727; M6 weighted 1.981, 1.895, 1.990 (+18, +12, +15 %); **M7 weighted 1.959, 2.005, 1.958
  (+16, +19, +13 %; median +16 %)**. So the pinnacles add about 1 % over the M6 roster, and the Deep Tier clash sits
  at the gate's line or just over it; the first M7 reading (+14 %) was taken at load 4-5, which narrows the gap. The
  label stays "Deep Tier (preview)" until it is met (`BACKLOG.md`). A CPU profile of both rosters shows no single
  Deep Tier hot spot: `separate()` 1,394 against 1,294 ms of samples, the step loop 312 against 243, the rest spread
  over many small functions (more units alive in the crowd: tougher units die later). **8 Hard computers** (Cinder
  Saltire, 10 minutes, seeds 1-2, two rounds, wall ms per tick): Deep Tier 0.77/0.68 and 0.80/0.68 against Classic
  0.71/0.63 and 0.71/0.64: **+9 %** (gate 15 %); worst minute 1.27-1.59 against 1.17-1.48 (+8 %; gate 20 %). **Met.**

**M7 review fixes (2026-12-25)** (`ADVANCED.md` 11.3 M7 progress, `BALANCE.md` 18.2), on the final code. Every
finding was reproduced first (the reviewers' scripts, then new tests):

- **Classic identical** to `4068f7b` once more after the last sim change (`separate()` and `ai.js`): the 362
  `aimatch --hash` games, the 26 Chapter 1 battles and `campaignsim odds` print byte-identical files (`cmp`). The
  new `separate()` was also checked on Deep Tier and 8-player games against the old one (identical hashes) before it
  was kept.
- **New tests:** `capitals.test.js` (23): a self power counts its targets by edge gap ([2,1], [3,1], [6,1] and none
  out of reach); a wanted pinnacle at 194-198 of 200 supply no longer stops army training; the automatic Shed Thorns
  waits for the player's queued one (one cast, not the automatic one); `waypointOf` never draws a self power's
  queued cast. `card-slots.test.js`: Shed Thorns or Flare with no enemy in reach is refused on the client ("No
  enemy in reach", nothing sent, cooldown kept). `rooms.test.js`: self power casts (with and without `q`) are relayed
  by `RoomHub`. `resume.test.js`: a Shed Thorns sent through `LocalSession` is logged without a point and resumes to
  the same hash. `deep-roster.test.js` now takes its 12 games by a written rule (`scripts/rosterpick.mjs`).
  Re-recorded on purpose: the Normal Deep Tier game in `ai-micro.test.js` (its first six checkpoints are M7's).
  **`npm test` 912 of 912; `tools/check.sh` passes.**
- **e2e:** the pinnacle steps now also press E (mouse) or tap (touch) on a Gloriole with no enemy near (refused,
  nothing sent, cooldown kept), then flare with an enemy near, and use Shed Thorns on a Rootmaw (mouse, phone
  landscape and portrait, iPad; the 44 px check). The full `npm run e2e` passes, 73 of 73.
- **Balance gates** (`BALANCE.md` 18.2): Normal 56 / 49 / 52 % (1 cell outside 35-65 %; the Ashen Crossing cells
  met at 96 games, 5 and 6 further than Classic); Hard 42 / 64 / 53 %, 3 of 18 cells outside 30-70 % (gate 5);
  Hard vs Normal 94 / 88 / 87 %; Easy vs Normal 2-211 (3), Easy vs Hard 0-214 (2); one side alone with a pinnacle won
  74 % (Normal and Hard; seeds 1-48 72 % both); pinnacles 1-3 % of army value on average, 15-25 % over the seats
  with one alive at the end; Hard Flare 25 casts in 15 games (from 6 in 4); siege use over seeds 1-48 met for every
  row but Hard Thornkin (6 of 16). Labs: raid lab 625 of 648 (Deep Tier, line for line as before); Full labs cap 36/36, fair 96 %, abuse never
  won (36/36 against Hard and Normal), never a capital; `rootlab.mjs` redone at the whole counts around equal value
  (Walkers counter the Rootmaw; Lancers alone do not, in a mixed army they do).
- **Performance** (quiet host, load 1.5-2.5 from an emulator, `stress.mjs --no-prof`, one warm-up run left out,
  interleaved, three rounds, CPU ms per tick, median run):
  - The new `separate()` (the same pairs in the same order; it skips, from typed arrays, the units that cannot be in
    reach) against the old one (`a58b6d7`'s `src`, `--src`): Classic 1.713, 1.825, 1.862 → 1.250, 1.511, 1.284
    (-27, -17, -31 %); the M7 weighted roster 1.933, 2.080, 2.065 → 1.437, 1.661, 1.506 (-26, -20, -27 %).
    Separation is now 41 % of the step in the 600-tick clash (51 % before).
  - **The clash gate (relative to Classic) is still not met:** the gate's reading (200 ticks, 3 runs) +15, +10, +17 %
    (median +15 %, at the line); 5 runs +23, +21, +31 %; 600 ticks +17, +21, +28 %. The M6 roster over 600 ticks
    +14, +14, +17 % against the M7 roster's +18, +30, +22 % in the same rounds, so the pinnacles cost about 4-14
    points there (the M7 claim of "about 1 %" came from 200-tick windows; corrected in `BALANCE.md` and
    `BACKLOG.md`). `--pinn` now fires the powers (Broadside, Shed Thorns and Flare whenever ready with a target, in
    `pinnTick`): 5 in the warm-up ticks and 3 in 600 measured ticks per run, each once per cooldown.
  - **8 Hard computers** (Cinder Saltire, 10 minutes, seeds 1-2, two rounds, wall ms per tick): Deep Tier 0.75/0.65
    and 0.74/0.68 against Classic 0.70/0.59 and 0.67/0.58: **+11 %** (gate 15 %); worst minute 1.18-1.56 against
    1.02-1.35 (+16 %; gate 20 %). **Met.**
  - `npm run shots` (`a58b6d7` and the final build interleaved, two rounds, host shared with a gate run):
    `game8-classic` 5.49/3.63 → 3.88/4.14, `pinnacles` 0.94/0.88 → 0.89/0.97, `pinnacles-far` 1.60/1.80 →
    1.64/1.57, `pinnacles-live` 1.35/1.72 → 2.58/1.37 ms per frame (noise); the far-zoom Dockbarge and Gloriole now
    have a dark rim (once per cached look) and stand clear of the units below them.

**H1 results: Lie low and detection (2026-12-25)** (`AUTOMATION.md` 4.2-4.5 and its C1 row, `ADVANCED.md` 11.3
H1, `BALANCE.md` 19). Recorded before the first change on `3666fdd` and compared with `cmp` on the final code:

- **Classic identical:** the 362 `aimatch --hash` games (Normal and Hard, six maps, seeds 1-4; Easy vs Hard; the
  8-player game), the 26 Chapter 1 battles and `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` print byte-identical
  files. **Every computer-only Deep Tier hash identical too** (`--tech deep`, Normal and Hard, 288 games): nobody
  lies low unless a player presses Hold, so the computers, the auras and the scan change nothing there.
- **New tests:** `veil.test.js` (19): who can lie low and the three detector auras; detection reach per layer; hiding
  after 5 s and the sim refusing the target; never in Classic, for an ineligible unit, from a computer, a caretaker
  or a seat a computer covers; a Classic game with Hold orders hashes as if the rules did not exist; reveals (move,
  fire, Hold again keeps it); hit and splash reveal, splash hits a hidden unit; a cast queued in front of Hold;
  contact, main building, tower and caster aura per faction with the seen bits per seat shared by the team; a third
  team cannot target what another detected; **every targeting site** (tower current target and scan, acquire when
  idle, on attack-move, on Hold and on patrol, the attack command refused, smart made a move, an attack order dropped
  when the unit hides again); the computer's and the governors' scans (`scan`, `threats`, `enemiesAt`, the seen
  memory); the computer's think (unit tactics, worker defence, its threat point, `seenBySeat` for casts), the
  Engineer's threat check (`auto.js`) and the Rift Pulse; determinism with integer state and the hash covering the
  fields; a save with units lying low rebuilt from its log to the same hash and fields; Normal and Hard answering an
  ambush (memory, hunt, a Fitter, a tower at that base), Easy not, nothing written without one; a Defend base
  answering (second tower, a Fitter from base funds); the rally moving out of a remembered ambush and back; a
  `lielab.mjs` slice. `veilview.test.js` (4): card lines, detection lines, tip and tooltip texts, the tip flag, the
  reveal watch. `card-slots.test.js`: the caster cards carry a second trait (the detector). **`npm test` 935 of 935;
  `tools/check.sh` passes.**
- **e2e** (`ONLY='lie low'`): keyboard and mouse (H on two Riflemen: they lie low, the one-time tip and the flag,
  the card line, two shimmers drawn, a hidden enemy never picked, its card on hover and gone off it, a right click on
  it sends no order naming it); touch on a phone held sideways and an iPad (the Hold button 44 px, a tap sends Hold,
  the card line, a hold on a shimmer opens its card with the text, a tap on it with nothing selected opens it too and
  orders nothing). 3 of 3 pass, and 21 steps over the changed client code (skirmish, right clicks, range rings, the
  campaign steps, patrol, Rift Pulse, cast, deploy, siege, the touch rail and coach mark) pass on the final build.
- **Lie low lab** (`scripts/lielab.mjs`, `--maps duel,crossing --seeds 1-2`, every faction pairing, Easy and
  Normal, 72 games; `--control` the same pickets on a Hold that never hides): **72 of 72 pass**: the computer never
  loses (it won 67, the other 5 still stand at 20:00 against a passive seat, as in the control's 66 of 72), Easy
  never answers, Normal answers 33 of 36 ambushes (caster and tower) and the other 3 games ended first; the pickets
  cost the computer 1.8 units per game. Its first version (12 supply lying low 11 tiles from the main building at
  0:05) found the rally walking units one by one into the ambush (fixed: the rally moves inside the main building's
  detection, the army walks onto the spot) and the placement weakness in `BACKLOG.md`.
- **Labs:** raid lab 625 of 648 (Deep Tier) and Full cap 36/36, fair 96 %, abuse never won (Hard and Normal), never
  a capital: line for line as `3666fdd`.
- **Performance** (`stress.mjs`, CPU ms per tick, median of 3 runs after a warm-up, interleaved, host shared with a
  lab): the 8-player clash with 40 units per seat on Hold 1.154 against 1.058 for the same units on a Hold that never
  hides (`--lie-control`, +9 %); 90 per seat on Hold with a small clash 1.211 / 1.128 and 1.282 / 1.196 (+7 %, two
  rounds; 256 hidden and 381 tracked per tick). Gate 15 %: **met.** The first scan (one 10-tile neighbourhood per
  unit) cost +18 to +20 % there; it is now contact plus a per-tick detector list.
- **`npm run shots`** (`3666fdd` and the final build, host shared with a lab): every scene within noise (units 1.40 →
  1.52, battle 8.91 → 9.06, far 3.63 → 3.09, teams-far 13.49 → 13.93, casters 1.10 → 0.90, siege 0.68 → 0.62,
  pinnacles 0.74 → 0.71 ms per frame); the new `veil` 0.49, `veil-far` 3.49, `veil-live` 0.76 (a player's view:
  shimmers, dimmed units with the eye mark, the reveal ring; `shots.mjs` waits only for the explored terrain there).
- **Completeness pass (2026-12-25, after `50d3cc5`).** Three sites the first build missed: the Jackrig's
  `anchorThreats` (anchor and pack) and the Shed Thorns trigger (`autoSelf`) counted an undetected hidden enemy (the
  blast itself still hits it), and the effects drew a Weld or Refrain beam from or onto a hidden enemy (automatic
  heals do not reveal; `veilview.js veilEvents` now filters them in `play.js`). New tests: "a unit's own threat
  checks ..." (Engineer threatened, now proving both states; Jackrig; Rootmaw; it fails on `50d3cc5`), the Defend
  ambush test also run for a **Full** base, and `veilEvents` in `veilview.test.js`. **`npm test` 938 of 938.** The
  full **e2e** (76 steps, mouse, phone and iPad) passes on the final build (the first build ran 24 of them). Re-run
  on the final code: the 362 Classic `aimatch --hash` games, the 26 Chapter 1 battles, `campaignsim odds` and the 288
  computer-only Deep Tier games are byte-identical to `3666fdd`; `lielab.mjs` (72 games) prints the same lines;
  raid lab (Deep Tier) and the Full labs (cap, fair, abuse vs Hard and Normal, never) print the same lines as
  before. Stress and `npm run shots` were not re-run (two integer checks on scans that test `veil` first; no
  render change).

**H1 review fixes (2026-12-25)** (`ADVANCED.md` 11.3 H1, `AUTOMATION.md` C1 row deviation (10), `BALANCE.md` 19.1),
on the final code. Each finding was reproduced first (the reviewers' scripts, or a test that fails on `21eb228`).

- **Sim fixes:** a Heliostat ordered onto a unit that then lies low folded and unfolded forever (44 switches in 40 s):
  `formHits` and the deployed form's attack now check hiding, and the order ends. `smart` and `rally` treated your own
  and allied units lying low as hidden (seen bits exist only for enemy teams): the new `hiddenTo` checks enemies
  first; a `rally` naming a hidden enemy is taken as a spot, and new units walk to the spot when the enemy a rally
  followed has hidden since. A seat a computer covered and gave back: its units still on the player's Hold start
  lying low again (`veilRelease`). Moving out of hiding no longer sets `unveilUntil`, so an army that lay low and then
  attacks in the open is no ambush for Normal, Hard, Defend or Full. The ambush check is skipped while nothing was
  ever tracked (`veilEver`), and the per-tick detector list reads a per-type table (stress below).
- **Client fixes:** the one-time tip has no map point (a phone's one-lane strip sent it to the Alert dot and showed
  nothing, while the flag was saved) and is looked at twice a second from the frame loop (it waited for a frame with
  events); a right click or tap on a shimmer with units selected attack-moves them there (a plain move walked them
  into the ambush: 3 Riflemen died with 2 shots against 22 shots for an attack-move); the attack cursor over a
  shimmer; an enemy's info card closes when the enemy hides; the reveal ring also for a unit that came out by moving;
  one reveal phrase ("hidden until it moves, fires, casts or is hit") on the card, tip, Hold tooltip and How to play;
  the Hold tooltip names the selection's own types and the 4-tile reach rule; the shimmer text names Fitters,
  Grafters and Cantors; the Scent Fronds text drops "also while it lies low itself" (a Grafter never lies low).
- **New tests** (`veil.test.js` 25, `veilview.test.js` 5): an attack order whose target hides, for a Heliostat in
  both forms; smart and rally onto own and allied units lying low and a rally onto a hidden enemy, also through
  `rallyUnit`; a seat given back after a cover (and nothing in Classic); an army that lay low and attacks in the open
  sets no ambush memory (`veilEver` false before any Hold); the Hold tooltip per selection; the lab slice with a
  pushing army, hiding against control. The four sim cases fail on `21eb228`. **`npm test` 942 of 942.**
- **e2e:** the mouse step checks that a right click on a shimmer sends an attack-move (and the attack cursor); the
  phone and iPad steps check the one-time tip, a tap on a shimmer with units selected (an attack-move), and that an
  enemy's info card closes when it hides (the tip and card checks fail without their fixes).
- **Gates:** Classic `aimatch --hash` (Normal and Hard, six maps, seeds 1-4; Easy vs Hard; the 8-player game), the 26
  Chapter 1 battles, `campaignsim odds` and the 288 computer-only Deep Tier games are byte-identical to `3666fdd`.
  `lielab.mjs` now plays each game hiding and control from the same seed and fails a pairing when hiding loses a game
  the control did not; 72/72 for pickets only, `--push 270` and `--push 270 --army 70` (`BALANCE.md` 19.1), and
  `--bait` reported. Raid lab 625 of 648 and the Full labs (cap, fair, abuse vs Hard and Normal, never) line for
  line as before (only the elapsed seconds differ).
- **Performance:** `stress.mjs --roster deep --lie 40 --no-prof --runs 7 --ticks 600` against the same with
  `--lie-control`, 6 interleaved rounds on a quiet host (an emulator on about half a core): before the detector-table
  change +9.6 to +15.4 % (mean +11.5 %), after it +5.1, +7.0, +8.7, +8.0, +11.6, +8.0 % (mean +8 %; 0.919-1.002
  against 0.864-0.898 CPU ms per tick). Gate 15 %: **met.** `npm run shots` (`21eb228` and the final build, two
  interleaved runs, scenes units, battle, far, teams-far, casters, siege, pinnacles, veil, veil-far, veil-live): all
  within noise (veil 0.45/0.45 → 0.48/0.46, veil-live 0.63/0.78 → 0.70/0.78 ms per frame).

**Chapter 2 C0+C1 (2026-12-25)** (`CHAPTER2.md` 11.6, `ADVANCED.md` 11.3 M8, `BALANCE.md` 20), on the final code.

- **Golden test first:** `test/campaign1-golden.test.js` was written and committed before any C0 change, against a
  fixture recorded from `11521ca` (`test/fixtures/campaign1-golden.json`): the five campaignsim policies x seeds 1-2,
  each on a level picked from its index, forced results (seed 1 always wins; seed 2 loses every third battle, keeps
  the relief bonus every second), every step digested (sha-1 of the JSON) and compared in order: saves (the stored
  text), reports, header, map intel, lane styles, the starmap's display states, enemy steps, advisor lines, legal ops,
  cards, briefings, setups, built kits, launch/result/relay/free-op/decide/enemy events, debriefs, decisions,
  epilogues and medals. 10 runs, 9 finished (every ending reached: well 4, watch 3, closing 2), 2,665 steps; it stayed green through
  every C0 and C1 change. `GOLDEN_WRITE=1` rewrites the fixture, `GOLDEN_DUMP=<dir>` writes the full values.
- **New tests:** `goal.test.js` (11: no goal = nothing set and the same hash; wipe; destroy with a tagged structure
  and a seat-hub reference, won with enemy structures standing; survive at its exact tick with the HUD countdown;
  guard lost on your seat, on an ally seat, the enemy's 'guard' ignored, a goal for seat 1; two enemy seats on one
  team for wipe and destroy; malformed goals skipped; integer-only walk of the state, `goalState` and `taggedHp`,
  determinism and order independence of the references, the goal hashed; `taggedHp`; `eventTags` from real events
  only; a computer-only survive battle ends itself). `kit.test.js` (16: roster for training, building, research,
  Weapons III and the empty roster; bad roster entries and Classic; `up` III Deep only; `res` and the rebuilt types;
  unit options and the untouched Chapter 1 block; malformed options; pre-build options; the Governor accepted only
  from a kit (build, spawn and salvage refused); scripted Rotsap and Shatter Tone by an **Easy** computer seat's
  pre-placed casters apply Rotted and Seared; out of range, no energy, `every`, malformed script entries; the scripted
  Heliostat unfold and fold; `noAutoCast` against Shed Thorns; **the computer's roster respect over a 20-minute game**
  (Hard Forge and Normal Thornkin with rosters: no unit, queue item, research or tier-3 structure outside them,
  checked every 100 ticks); `siegeWait` delays the first attack; `reduce`/`unitEntries` merging and splitting;
  a battle with a goal, tags and a script resumes to the same hash and the same tagged hp). `campaign-store.test.js`
  +4 (Chapter 1's store text byte-identical by default, a second chapter's keys and reset, `legacyOf`, the three
  writes and the backfill once, profiles from before Chapter 2), `card-slots.test.js` +1 (roster-locked slots keep
  their place; the Governor has no buttons), `data.test.js` +1 (the kit-only exception). **`npm test` 976 of 976.**
- **e2e:** the campaign decision step now checks that the profile holds `legacy.c1` (ending, relay, `source`) and
  `lastChapter: 1`; the about page step checks that the Governor is not listed. Run on the final build (`ONLY=`):
  home page, skirmish, canvas, command card and build placement, salvage, the three campaign steps through the
  decision and epilogue, the Deep Tier build page and research by mouse and on a phone, the about page, no console
  errors: all passed.
- **Gates:** recorded before the first change on an export of `11521ca` and again on the C1 tree, compared with `cmp`:
  Classic `aimatch --hash` Normal 144 and Hard 144 games (six 2-player maps x seeds 1-4), Easy vs Hard 72, the
  8-player game 2: **identical**; the 26 Chapter 1 battles (`camp.mjs`, setup hashes and results): **identical**;
  `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2`: **identical**; computer-only Deep Tier Normal 144 and Hard 144:
  **identical** (no intended change: rosters, tags, goals and scripts are absent from every computer game). Full labs
  (cap 36/36, fair 96 %, abuse vs Hard 36/36 and vs Normal 36/36, never) and the raid labs (Deep Tier and Classic,
  625 of 648 held each) print the same lines on both trees (only the elapsed seconds differ). The sim version changes once
  (`48095a3b7b35` → `5a3a0ea06f5e`; `717918a10908` after the completeness pass below).
- **Art:** `npm run shots` scenes `governor`, `governor-far`, `governor-near` (new; 0.45-0.70, 1.09 and 0.62 ms per
  frame; readable at far zoom as a round drum with a ring), and `buildings` and `deep` on both trees, within noise
  (buildings 0.52/0.49 → 0.51/0.53, deep 0.97 → 0.94 ms per frame; the Governor stays out of the structure rows).

**Chapter 2 C0+C1 completeness pass (2026-12-25).** Two gaps closed: `resultOf` (`campaign-flow.js`) now carries a
Chapter 2 battle's `tagged` hp, `goal` state and `seen` enemy mechanics (only when the game has them; a Chapter 1
game's result keeps exactly its five fields), and the computer's scan counts a tagged pinnacle toward its limit (it
skipped tagged units entirely, so a seat holding a tagged Mawkeeper kept queuing a Rootmaw the sim refused).
`kit.test.js` +2 (18). The golden test also passes on an export of `11521ca` (the fixture is Chapter 1 as it was).
Every gate re-run on the final code (sim version `717918a10908`) and compared with `cmp` against the `11521ca`
recordings: Classic Normal 144, Hard 144, Easy vs Hard 72, 8-player 2, the 26 Chapter 1 battles, `campaignsim odds`,
computer-only Deep Tier Normal 144 and Hard 144: **identical**; Full labs and raid labs (Deep Tier and Classic):
the same lines (only elapsed seconds differ). A computer-vs-computer smoke with a Governor on each side and a
scripted Fitter (`destroy`, three level pairs) ends by the goal with no exception. **`npm test` 978 of 978**,
`tools/check.sh` green, e2e (`ONLY=` the campaign steps, the Deep Tier build pages, the about page, no console
errors): all passed.

**Chapter 2 C0+C1 review fixes (2026-12-25).** Each finding of the engine and gameplay reviews was reproduced first
with the reviewers' scripts, and each fix has a test that fails on the code before it. `goal.test.js` +1 (13): a
target or guard on the wrong side, and a wrong-side seat-hub reference, are skipped and counted and tag nothing;
`taggedHp` also after the step swept the dead (it read 100 % for a pair with one dead). `kit.test.js` +7 (25): the
Governor repairs like a capital (two of three Engineers, about 600 hp in 60 s; one Engineer healed it from 400 to 4000
in 17 ticks); guard and target structures, a guard hub included, are never salvaged (sim, the enemy's own target, and
no Salvage button); a scripted cast with an enemy at range squared + 1 no longer throws and drops the next caster;
scripts take only enemy-facing abilities and aim only at units the ability affects (no Shed Thorns for a Hawk); the
computer leaves only script-named tags alone, and the stand-in's `patience`-tagged Dockbarge moves exactly like an
untagged one and goes out with the first attack; `seatKit`, `cardSide` and `supplyRule` pass `maxUp`; a tagged entry
above 32 is counted, and `energy` is checked against the seat's researched maximum (Deep Chorus: 200). `data.test.js`
checks the kit-only Governor in the sanity loop too (only its cost may be 0). The minimap goal marks were checked by
screenshot (desktop and phone, gallery `governor`): a white crosshair ring for the target and a white diamond for the
guard, distinct from every team colour. Every gate re-run on the final code (sim version
`fc5aa060c055`) and compared with `cmp` against the `11521ca` recordings: Classic Normal 144, Hard 144, Easy vs Hard 72,
8-player 2, the 26 Chapter 1 battles, `campaignsim odds`, computer-only Deep Tier Normal 144 and Hard 144:
**identical**; Full labs (cap, fair, abuse against Hard and Normal, never) and raid labs (Deep Tier and Classic): the
same lines. **`npm test` 986 of 986**, the whole `npm run e2e` (76 steps, no console errors) and `tools/check.sh`
passed.

**Chapter 2 C2 (2026-12-25)** (`CHAPTER2.md` 11.6, `ADVANCED.md` 11 progress, `BALANCE.md` 21). New files only: no
file under `src/sim`, no Chapter 1 campaign module and no client module changed (`git diff --stat` empty for tracked
code apart from docs, `package.json`'s `campaignsim2` script and `CLAUDE.md`), so the sim version is unchanged.

- **New tests (11.5):** `campaign2-legacy` (5: all 57 valid Chapter 1 end states with every favour, plus the three
  canon starts, give a start with no undefined or non-integer field whose Proving builds and whose first report has
  text; invalid combinations rejected; every knob of 2.2 changes the start; legacy pips at most +4; a consequence line
  for each; a played record goes through Chapter 1's `legacyOf` and the backfill writes once), `campaign2-reach`
  (3: with forced wins the `measure`, `breaking`, `charter_breaking` and `charter` policies reach their endings from
  every canon start on every level and from every one of the 57 end states with every favour; `conqueror`, `rush`
  and `drifter` finish; no legacy is listed as locking an ending), `campaign2-rules` (14: supply with every stance
  and corridor, the root lanes and cut-offs; the Draw's pace, levels, shipments and projection; light, dark, the
  claw-back and the relay effects in the kit; the Workshop's one purchase a turn, costs, needs and the level III
  gate, grants in the kit; trust only after the voice has spoken; the Compact gates and prices; the Hearing's three
  buttons and the militia; *Patience*'s bands, dock, repair, Withdraw and first flight; Recon reach, flak and
  jamming; the Detachment's outcomes and rest; request deadlines, rewards and `survey` only with a lit relay; one
  strike a turn by priority; endings, medals, the record; relief; a restarted battle rebuilds exactly what launched),
  `campaign2-flow` (3: each ending through the pure helpers with forced results, every battle checked on the way
  (Deep Tier, `scenarioSkipped` 0, every card line and briefing has text); forced defeats; the pure views),
  `campaign2-setup` (6: every fightable system x support x Draw 0/2/4 x canon legacy x level, 1,000+ battles:
  `setup.tech === 'deep'`, `noGov`, distinct start slots, `scenarioSkipped` 0, your roster equals the Workshop's, no
  enemy roster mechanic outside seen + admitted, `noAutoCast` only on Easy seats, goals accepted with their targets
  and guards, tags valid, `at` tiles on the map, scripts naming kit tags, card strength = the kit's; the Workshop
  states; Chapter 1 battles never Deep Tier; the crown stand-in; the throttle's stand-ins; the recorded P0 cards),
  `campaign2-battles` (3: every P0 battle 1,200 ticks with Easy, Normal and Hard enemy seats, no exception, goal state,
  tagged hp and goal record integer-only), `campaign2-store` (3: both chapters at once, per-chapter battle keys,
  reset keeps the other chapter, Chapter 1 and 2 saves never cross, `migrate2`, `recordLegacy2` once, unknown profile
  fields and `lastChapter` kept).
  **`npm test` 1,023 of 1,023; `tools/check.sh` green.**
- **Gates:** recorded before the first change on an export of `3b1fb2d` and on the final C2 tree, compared with `cmp`:
  Classic `aimatch --hash` Normal 144 and Hard 144 (six 2-player maps x seeds 1-4), Easy vs Hard 72, the 8-player
  game; the 26 Chapter 1 battles (`camp.mjs`); `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2`; computer-only Deep
  Tier Normal 144 and Hard 144: **all identical**. `campaign1-golden.test.js` passes with its fixture untouched.
- **campaignsim2 first numbers** (`BALANCE.md` 21): the P0 table, 114 games on three levels, `scenarioSkipped` 0,
  marks within one band of the stand-in on 41 of 57 rows; every policy finishes with forced wins and with played
  battles.
- **e2e** (`ONLY='campaign|about|skirmish starts'`, no client change in C2): home page, skirmish, the six Chapter 1
  campaign steps through the decision and epilogue, phone briefing and debrief, the about page: all passed. No art
  changed, so no `npm run shots` comparison was needed.
- **Completeness pass (2026-12-25).** Fixes from the item-by-item check (`CHAPTER2.md` 11.6): Easy
  enemy seats Classic, Storm's Breakers, the firebase's doubled units, the listening beat, `logs_signed`, end-of-turn
  act cards, `column` after The Beacon, Workshop prerequisites, newcomer sentences, raids spent by the next battle,
  Join next to the Detachment, the throttle's order (set piece first), finale epilogue flags, the Hearing preview,
  Patience's "If she falls" line, militia source, campaignsim2's first purchase, cores earned and forced `seen`. New
  or extended tests: `campaign2-rules` +6 (19), `campaign2-flow` +1 (every turn of 7 policies x 3 canon starts: report
  beat, act cards, newcomer sentences, status and requests have text; views integer-only; epilogue, hook and
  commendation text), `campaign2-setup` (Easy enemy seats tier 1, casts 0, `noAutoCast`; re-recorded P0 cards),
  `campaign2-battles` +3 (the Lattice and Board camps, brambles, a host ally, Storm with both Compacts and with the
  militia and the Detachment, at Easy, Normal and Hard). All gates re-run on the final tree, identical to `3b1fb2d`.
- **Review fixes (2026-12-25).** Each finding reproduced first (the engine review's `retaken.test.mjs` failed on
  `c7cb000`). New tests: `campaign2-setup` +9 (15): every system a strike gave to another power, from each power and
  on each level, builds as that power's camp with `scenarioSkipped` 0 and the card's goal live in the game; a
  forced-loss fuzz (7 policies x 3 canon starts x 3 levels, every 2nd or 3rd battle lost, 1,000+ battles) with
  `scenarioSkipped` 0 and every card goal live; a caster whose seat cannot cast is scripted on every row and level
  (Plumb Station on Standard and Hard included); script-held casters in a defence wait on your side of the map;
  Easy halves placed Deep entries (targets and pinnacles whole); the Beacon's Habitat and both Governors stand off
  the base and the map edge, and build; seat names from `ch2/story.js` and colours by side (no enemy in an ally
  colour, the Charter Guard gold as enemy and ally, all distinct); one Fields chip per type and the Storm card's
  Detachment toggle (`full` when both Compacts fight); enemy rosters' research only for types they field, within the
  act's tier, none on Easy. `campaign2-rules` +4 (23): Act III not before the end of turn 8, at once after it, and at
  the end of turn 11 without relays; no operation while the Hearing is due, The Last Draw only in Act III; the finale
  beat by finale (`crown`, `crown_hold`); the map's strengths equal the cards'. `campaign2-battles`: each battle runs
  600 ticks past its last scripted command (Chalk Sound to 6,600). New **`campaign2-battles-full`** (10): one whole
  battle of each kind (the Proving, Cullet Pit, the Beacon, Plumb Station, Chalk Sound with its unfold, the Hungry
  Walk, Charter Slips, a defence, The Last Draw, Storm the Crown) to its end or 15 minutes, on Standard or Hard, no
  exception, integer-only goal state and tagged health (about 22 s, beside the other files).
  **Gates:** no file under `src/sim`, `src/client`, `src/server` or Chapter 1's campaign changed (sim version
  `fc5aa060c055`); Classic `aimatch --hash` (Easy vs Hard, 106 lines), the 26 Chapter 1 battles and `campaignsim odds`
  re-run and byte-identical to `3b1fb2d`; `campaign1-golden` passes. **`npm test` 1,055 of 1,055; `tools/check.sh`
  green; `npm run e2e` all 76 steps passed** (no client change). The Beacon, both Governors and the held casters were
  also looked at in the real client through `#debug` (desktop).

**Chapter 2 C3 (2026-12-26)** (`CHAPTER2.md` 11.6, `ADVANCED.md` 11 progress, `BALANCE.md` 22). No file under
`src/sim` or `src/client/session.js` changed (sim version `fc5aa060c055`, as at `a7a9347`). Client modules changed only
to read the active chapter (`play.js`, `comms.js`, `portraits.js`, the campaign's tip setup), to run any tutorial table
(`tutorial-ui.js`) and to add `portraitURL` to the `#debug` hook; Chapter 1 passes none of the new options.

- **New tests (11.5):** `campaign2-story` (13: the ten speakers with colour, glyph, silhouette, Hale's title by legacy;
  every speaker pair at least 0.09 apart in OKLab (the closest: Penn and Ilun 0.096); no `[C3]` left in any export;
  every variant entry has text for every value of its key; every report, debrief and event beat for every legacy
  value, at most four lines, radio lines at most 110 characters; Burl in lower case with full stops, "i", "we" only
  in the Measure's lines, never "the old one", "the singer"; Orune never "she"; every briefing one to three authored
  lines and at most 50 words with the longest situational line; both debriefs for every battle; banks, the standard
  script, mechanic lines and battle scripts name known speakers, kinds and banks; the consequence line and five-line
  recap for every one of the legacies; endings, the Hearing and every epilogue combination at most 40 words a panel;
  real cards on every policy route get a briefing with its New line and tip, a debrief and a script whose ally seats
  exist), `campaign2-teaching` (7: on every policy route x canon start, forced wins, Easy, Standard (2 seeds) and
  Hard: one strategic idea per report or debrief (event ideas excepted, a voice's request with its card), the latest
  turns of `RULES.ideaBy`, every non-finale battle's setup holding at most its one admitted new thing (your
  pre-placed Deep units, Patience, enemy pre-placed units and rosters, throttled goals), at most one leftover at a
  finale; the Charter roads on three seeds; every tag's tip, name and mechanic line; the Chapter 2 tip engine and
  Chapter 1's unchanged by default; `deepContext`), `tutorial-proving` (7: `createTutorial()`, `{ restore }`,
  `(KETTLE)` and `(STEPS, TEXT)` run Kettle Yard; the Proving's text; a bot plays the Proving on its `buildBattle`
  battle to the debrief in order with a Brace landing on its units, by mouse and by the touch two-step cast (place,
  then confirm), the wave sent once; deterministic; the touch micro-actions; skipping grants the casters tip; the lost
  Fitters failsafe), `director` +2 (the `met`, `goalLeft`, `goalTime`, `tagHp`, `tagLost` kinds; no goal, no line).
  Changed: `campaign2-setup` (the recorded `shardmere` and `defend` P0 cards; the held-caster check reads the
  defence at Draw 2, where hungry camps bring Grafters), `campaign2-rules` (the survey fixture marks the ideas already
  taught). The existing `tutorial`, `campaign1-golden`, `campaign-*` and `director` tests pass unchanged.
  **`npm test` 1,084 of 1,084; `tools/check.sh` green.**
- **Completeness pass:** `campaign2-story` +3 (the battle shell by chapter with Hale's title by `client.ending`; the
  light-or-dark card for every relay with trust lines only once a voice has spoken, the Ledger with the Survey Zero
  stamp, both Compact offers, the refit, Recon lines, a result line for every event kind `ch2/rules.js` emits and on
  three policy routes, the Endings sheet's rows at every turn; the Voices row sheets), `campaign2-rules` +1 (a
  displaced voice's beat comes back in `report.also`), `director` +1 (`met` carried across a resume; a Classic
  snapshot has no `met` field). **`npm test` 1,089 of 1,089.**
- **Gates:** recorded on an export of `a7a9347` before the first change and on the final C3 tree, compared with `cmp`:
  Classic `aimatch --hash` Normal 161 lines and Hard 161 (six 2-player maps x seeds 1-4), Easy vs Hard 106, the
  8-player game 4; the 26 Chapter 1 battles (`camp.mjs`); `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2`; the
  computer-only Deep Tier Normal 161 and Hard 161: **all identical**.
- **Teaching numbers** (`BALANCE.md` 22): no policy route on any level reaches a finale with more than one leftover tag
  (before: charter 3, drifter 4, rush 2).
- **e2e** (`ONLY='tutorial|campaign|cast|Proving'`): the three tutorial steps, the six Chapter 1 campaign steps, the
  cast steps by mouse and by touch on a phone (landscape and portrait) and an iPad, the six touch layout checks with
  the tutorial panel, and the tutorial played by touch at 844x390: **all passed**, unchanged. Two new steps play
  Chapter 2's Proving through `#debug`'s `window.__rift.proving()` (Chapter 2's shell; Continue, select a Fitter, Q or
  the card's Brace, the Spitter wave, a click or the two-tap cast on the Walkers braces them, the collapsed touch
  lines, Skip): both passed; the desktop panel moves off the cast mode bar.
- **Art:** `npm run shots` on the `a7a9347` export and on the final tree: the static scenes match (under 0.2 % of
  pixels differ by more than 24 levels; the live battle, far and fire scenes differ by their moment, as two runs of the
  same build do: 2 % for the battle), renderer times within noise (battle 7.10 / 7.50 ms, teams-far 12.41 / 12.79
  ms). The ten portraits at 96, 40 and 24 px looked at in headless Chrome (`window.__rift.portraitURL`): the four new
  ones read at 24 px (Brask's dark figure on a pale plate with a gold rim; Mott's spectacles; Burl's tendrils and
  eye-pit; Orune's crown), Chapter 1's six unchanged.
- **Review fixes (after the engine and gameplay reviews of `deb4f7d`):** each finding was reproduced first (the
  reviewers' probes in the scratchpad), then fixed with a test. `campaign2-story` +2 and extended (every `SCRIPTS2`
  entry naming an allied seat reaches a real card of its battle; a briefing never names a set piece the throttle
  swapped for a stand-in, on every policy route; *Patience*'s "below half" line waits for half of her starting hull,
  from 100, 75, 50 and 25 %, and stays silent in the director's first 10 s; disabled reasons and beats carry no
  turn numbers; the variant contexts include `has_<tag>` and the faction booleans), `tutorial-proving` +2 and
  extended (the Welding step sees a weld; every radio line of the Proving's table is said, Brask's opening
  included; the Brace text says "not a blast" while the drill's enemies cannot blast; a saved Proving restores as the
  Proving and never as Kettle Yard, Kettle Yard's save has no `table` field), `director` +1 (`met` only from what
  the commander could see: fog and an unseen unit lying low meet nothing, a hit landing in sight does; headless
  runs count every event), `campaign2-teaching` (`deepContext`'s marker needs vision). **`npm test` 1,094 of 1,094.**
  Gates on the final tree: no file under `src/sim` or `session.js` changed (sim version `fc5aa060c055`); Easy vs Hard 106 lines, the 26 Chapter 1 battles, `campaignsim odds` 8 lines and Classic Hard 161 lines `cmp`-identical to `a7a9347`; the teaching numbers are unchanged (no rule or setup file changed). e2e: the full `npm run e2e`, 78 steps, all passed (the Proving by mouse and by touch included); the Proving played by touch at 844x390 shows Brask's opening line and the new glyph. `tools/check.sh`: green.

**Chapter 2 C4 (2026-12-26)** (`CHAPTER2.md` 11.6, `ADVANCED.md` 11 progress, `BALANCE.md` 23). Client only: no file
under `src/sim` or `src/client/session.js` changed (sim version `fc5aa060c055`, as at `67dec15`), and neither did
`ch2/map.js`, `rules.js` or `setup.js`, so the recorded Classic hashes, the 26 Chapter 1 battles and `campaignsim odds`
stand. The Chapter 1 golden test (`campaign1-golden`) passes unchanged.

- **New tests (11.5):** `starmap2` (10: every system's 44 px disc and centres at least 44 px apart at seven sizes from
  322 x 374 to 1000 x 700; labels inside the canvas and clear of every disc and label, short names under 560 px;
  `hitTest` and arrow-key `stepToward`; `enemySteps2`'s captions for strikes, captures and Draw levels; the memoised
  views (`createViews2` calls `mapIntel`, `legalOps`, `workshopRows` once per state object, counted with stubs);
  chips and the Voices row by turn; the Workshop's rows, folds and blocked reasons; Orders' rows and blocked lines;
  the target card's four rows in 10.2's order and *Patience*'s blocked toggle with its reason; the system card,
  Endings rows, request pins and the Hearing's disabled-reason lines), `campaign2-flow` +3 (a whole campaign through
  the client flow: `afterBattle2` with `tagged.patience` 60 % reads back the 50 band, a battle's `seen` tag reaches
  `s.seen.tags`, the decision and epilogue views; `restart2` counted once and Hale's full title "Security Chief Hale
  Corvane" on the closing screens; the battle shell is registered only after `ch2/shell.js` loads),
  `campaign2-store` +2 (`continueChapter`: the last chapter played if it has a save and is open, else the other, with
  its battle key; `peekCampaign` and `touchChapter`). Changed: `card-slots` (a roster-locked slot carries `roster`
  and names the unit, "Breaker: not available in this battle"), `campaign2-story` (`CHAPTERS_UI` and `MENU2` read
  from `ch2/strings.js`). **`npm test` 1,109 of 1,109; `tools/check.sh` green.**
- **e2e** (`ONLY='tutorial|campaign|cast|Proving|Chapter 2|chapter select'`): the three tutorial steps, the six
  Chapter 1 campaign steps, the cast steps (mouse, phone landscape, portrait, iPad), the six touch layout checks, the
  tutorial by touch and the two C3 Proving steps: all passed, unchanged. Four new steps, all passed: the chapter
  select without the debug switch (Chapter 2 says Coming soon and loads nothing, Chapter 1's menu still one tap
  away); Chapter 2 by touch at 360 x 740 through `#debug&ch2` (chapter card, the three recap panels, the picker with
  The Watch Suggested, the difficulty, the Proving's two-tap Brace cast, the first report on the wheel, labels and
  44 px targets inside 360 px, then on turn 8 the Workshop sheet with a Buy confirm and *Patience*'s toggle with hull
  and risk); a Chapter 2 battle's Save and exit, Continue resumes it paused, a forced win shows the debrief and the
  next report; the Hearing with Swear and Plead greyed by "You hold a Compact" and Refuse stating its cost. The 360 px
  step clears the profile's Chapter 1 record first (a full run finishes Chapter 1 in an earlier step, which gives the
  one-page record recap instead of the picker).
- **Wheel layout in headless Chrome** (turn-8 fixture, `#debug&ch2`): 844 x 390 touch (side layout, card docked:
  minimum centre distance 53 px, no label out of bounds or under the card), 1180 x 820, 768 x 1024, 412 x 915 and
  360 x 740: none out of bounds, minimum 57-90 px.
- **Renderer** (`npm run shots <dir> starmap starmap2`): Chapter 1's star map 13.03 and 13.07 ms a frame, chart layer
  1.71 and 1.76 ms, against 12.60 ms and 1.73 ms on the `67dec15` export in the same session (earlier runs of that
  export: 15.21 and 9.08 ms: noise); its picture unchanged. Chapter 2's wheel 6.45 and 6.35 ms a frame, layer 1.29 and
  1.24 ms.
- **Bundle** (esbuild splitting, gzip): `app.js` 44.5 KB + shared chunk 282.7 KB for every player (356.4 KB in one
  file at `67dec15`), the Chapter 2 chunk 79.9 KB on demand; "Survey Zero" appears only in the Chapter 2 chunk.
- **Vertical slice** (`CHAPTER2.md` 11.6): Act I by touch at 360 x 740 (a scratch script that taps through the
  screens; battles started, looked at and their results forced through `#debug`), findings recorded there.
- **Completeness pass** (`CHAPTER2.md` 11.6): `starmap2` +2 (labels clear of the relay lamps, *Patience* and the
  Detachment beside their disc clear of every label, disc and lamp, a strike's S label beside its arrow, at all seven
  sizes; the enemy phase replayed step by step by `displayState2`), new `client-split` (2: the main bundle's static
  imports carry no Chapter 2 module but `ch2/strings.js`; the release switch ships closed). Three e2e steps: the wheel
  by keyboard and mouse at 1400 x 850 (a click opens a card, ArrowRight steps, Esc closes, Enter briefs, the Draw
  chip opens the Endings, Stand by replays the enemy phase over a changing map, a click skips it); by touch at
  844 x 390, 1180 x 820, 820 x 1180 and 360 x 740 the wheel, the target card, Orders, the Workshop and a Voice sheet
  (systems 44 px apart, labels inside, every control at least 44 px tall, inside the screen, none overlapping); the
  Proving's Save and exit then Continue (Chapter 2's key with `kind: 'proving'`, Kettle Yard's key untouched, resumed
  paused, its save cleared at its end). The gates the build argued by construction were run: Classic `aimatch --hash`
  Normal 161 and Hard 161, Easy vs Hard 106, the 26 Chapter 1 battles, `campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2`
  identical to the `67dec15` export (`cmp`). **`npm test` 1,113 of 1,113; the full e2e 85 of 85 steps passed;
  `tools/check.sh` green.**
- **Review fixes** (`CHAPTER2.md` 11.6): `starmap2` +7 (one caption per strike outcome and "next turn" on a skipped
  strike; no label on any possible strike's arrow or S box at the seven sizes, 5 of 50 allowed at the 322 px docked
  wheel; `segHitsBox`; the Detachment hidden until its beat and the Landing's card listing *Patience* and the
  Detachment; the wheel's slide above a phone's sheet for every system; token name tags inside and clear),
  `campaign2-story` +1 (the HUD names a single guard, "Protect this", the defence goal states the win, one pip line
  for the Well with a restored relay, the Endings tick and its commas), `campaign2-store` +1 (a Chapter 2 save the
  title screen's peek accepts but Chapter 2 rejects, and Continue back to Chapter 1 after `touchChapter(1)`),
  `card-slots` (research off the roster: the lock flag and its name). New e2e steps: the Proving's drill restart does
  not undo Save and exit (the engine reviewer's repro, 844 x 390 touch); an unreadable Chapter 2 save gives Continue
  back to Chapter 1 and keeps it there; the goal marks drawn over the gallery's `governor` scene
  (`renderer.goalStat`); in the 360 px step a header chip's note (wraps, names the chip, a tap closes it) and a tap on
  *Patience*'s token opening the Landing's card. Two existing steps now wait 350 ms after closing a sheet before
  tapping the footer (the sliding sheet covered it: the one timing failure seen while fixing). Gates rerun: Easy vs
  Hard `aimatch --hash` 106 lines, the 26 Chapter 1 battles and `campaignsim odds` identical to the `67dec15` export.
  **`npm test` 1,121 of 1,121; the full e2e 88 of 88 steps passed; `tools/check.sh` green (rift 1,121, the other suites all pass).**

**Chapter 2 C5 and C6 (2026-12-26)** (`CHAPTER2.md` 11.6, `ADVANCED.md` 11 progress, `BALANCE.md` 24). The campaign-only
`crown` map changed the sim version (`fc5aa060c055` to `9e4bee86aeb5`); every recorded hash is unchanged.

- **Gates** (`cmp` against an export of `391c14c` run the same session): Classic `aimatch --hash` Normal 161 lines,
  Hard 161, Easy vs Hard 106, the 8-seat Saltire game 4, the 26 Chapter 1 battles, `campaignsim odds
  '^6\.(3a|4a|5a)$' --seeds 2` 8 lines, and the computer-only Deep Tier games (`--tech deep`) Normal 161 and Hard 161:
  all byte-identical. `campaignsim2 battles` (3 levels x 2 seeds): scenarioSkipped 0, only the two finales changed
  against the export; `policy all` played and forced: every policy finishes (numbers in `BALANCE.md` 24).
- **New tests:** `maps` +2 (campaign-only maps are built and loadable but in no menu list or online room; `crown`'s
  shape: the Sink's plaza in a ring with four gates, a spire per main, two edge bases each, equal ground distances to
  the Sink; it also passes every per-map fairness and reachability check through `CAMPAIGN_MAP_IDS`),
  `campaign2-setup` +4 / -2 (no map used twice and the 8-start maps' start tables with their ground distances; the
  Governor on the Sink in both finales; Storm the Crown's tower ring and Sink garrison with an unchanged card; the
  held casters on the defenders' side and on the Sink's plaza; The Last Draw's 9:00 first attack; the Easy-halving
  test leaves the Sink garrison's tag out), `campaign2-rules` +1 (the Detachment marches two lanes through your
  supply, rests, holds what it takes, moves with a won battle it joined, falls back from a lost or cut system;
  `quiet_word` fulfilled by a rest next to the ladder), `starmap2` +6 (a site icon per site; the Orders sheet's
  Detachment rows grouped Take, Raid, March, Rest with printed results and the same orders on a system's card; request
  cards with ask, deadline, reward, penalty and Go to; the enemy phase replaying a fall-back, a clamped held strike
  (`before`) and the cut-off rings; the Why? list with ally columns and every modifier named; the Helps line largest
  first, two battles at most), `card-slots` (a roster lock with a Workshop item says "(buy it in the Workshop)").
  **`npm test` 1,138 of 1,138; `tools/check.sh` green (rift 1,138; the other suites 34, 34, 176 and 3, all pass).**
- **e2e:** the full run, 90 of 90 steps passed (12 min); the 88 existing steps unchanged. Two new steps through
  `#debug&ch2` and the `detach` fixture (`__rift.chapter2Fixture('detach')`): by touch at 360 x 740, the Orders
  sheet's Detachment row says where it stands, the request card shows its ask, deadline, reward and penalty, the
  orders are grouped with results printed and the march says how far, every control at least 44 px, inside the screen
  and clear of the others (`wheelTargets`), a tap marches it ("Ordered this turn", no second order offered), the
  request's Go to opens Brine Ladder's card, a tap on the token opens Gall Barrow's card, and Rest there answers Hale's
  quiet word; by mouse at 1400 x 850, a click marches it and a battle card's Why? list opens and closes. Screenshots reviewed (Orders and a card at 360 px, Why on the
  desktop).
- **Renderer** (`npm run shots <dir> terrain buildings governor crown crown-far crown-live governor@crown`): `crown`
  0.60 ms a frame, `crown-far` 1.21, `crown-live` 0.78, `governor@crown` 0.61; the existing terrain scene 0.35 against
  0.37 at `391c14c` (3 px differ: the material cache key); buildings 296 px differ, all on the Governor (its new
  sight-glasses). Crown at normal and far zoom reviewed: plaza, ring, gates and starts read at both.
- **Completeness pass (same day):** `campaign2-flow` +1 (on every policy x canon start, each turn: the Detachment
  stands at a system you hold in supply, rests at most one turn, has moved on at least five routes; at most two
  requests open), `campaign2-rules` (a won defence it joined leaves it there; not joined, it stays), `starmap2` +1
  (a Hard target listed once, disabled, with its reason, on the Orders sheet and the system card; the "Take and Raid
  open on turn 7" / "next turn" line). The 360 px Detachment e2e step also checks every disabled order carries a
  reason. **`npm test` 1,140 of 1,140; `tools/check.sh` green (rift 1,140; 34, 34, 176 and 3).** e2e: every Chapter 2
  step (16 with the home page and console check) passed after the changes, then the full run (numbers in
  `CHAPTER2.md` 11.6). Hashes re-run on the final tree against the `391c14c` export: Classic Normal 161, Hard 161,
  Easy vs Hard 106, 8-seat 4, the 26 Chapter 1 battles, `campaignsim odds` 8, Deep Tier Normal 161 and Hard 161,
  all byte-identical; sim version `9e4bee86aeb5`.
- **Review fixes (same day):** `campaign2-rules` +1 (Take and Raid only next to the token's system or a system it can
  march to; never on Spindlewood while the Hungry Walk is open, the Walk still offered), `campaign2-setup` +1 (on
  three played policy routes every Join the rules offer gets a Detachment seat and an unblocked card toggle; The Last
  Draw offers none: `can.join` false, the toggle 'full', the op with Join illegal), `starmap2` +1 (a Take's trust
  cost on its button, a request's system disabled under Take with who asked, a far target not listed, no "can join
  The Blind Crown" in The Last Draw's march notes, the Take turn's "No joining this turn"), `rooms` (create and map
  change with `crown` give `bad-map`; a stored header on `crown` is dropped at restore); the Detachment's Rest list
  and the Why? totals (rounded to 50) updated in `starmap2`. The 360 px Detachment e2e step adds the trust line and
  the `detach-walk` fixture (the disabled Spindlewood Take with its reason, 44 px targets); the fixture now has its
  orders taught, so the step sees Take and Raid (before, `flags.detachWait` hid them and the disabled-reason check
  ran on nothing). **`npm test` 1,143 of 1,143.** e2e: the full run 90 of 90 steps passed (12 min; the 88 older steps unchanged). `tools/check.sh`: green (rift 1,143; the other suites 34, 34, 176 and 3).
  Hashes re-run on the final tree against the `391c14c` export: Classic Normal 161, Hard 161, Easy vs Hard 106,
  8-seat 4, the 26 Chapter 1 battles, `campaignsim odds` 8, Deep Tier Normal 161 and Hard 161, all byte-identical.
  `aimatch --map crown --tech deep` (4 players, seeds 1-2) now finishes its tables (it crashed on `MAP_INFO[mp]`).
  Renderer (`npm run shots ... crown crown-far crown-live crown-fog crown-fog-far governor governor@crown`): crown
  0.47 ms a frame, crown-far 0.81, crown-live 0.74 (it now plays: the scene's goal is a 14:00 hold, it used to end at
  0:01), crown-fog 0.35, crown-fog-far 0.56 (your seat's fog with the finale's explored plaza), governor 0.47,
  governor@crown 0.46. Both finales started in the browser (desktop): the plaza, ring, gates and pools show from the
  first second at normal and far zoom; in Storm the Guard's tower ring and the Governor show as remembered structures.

**Chapter 2 C7 (2026-12-26)** (`CHAPTER2.md` 8.4 and 11.6, `ADVANCED.md` 11 progress, `BALANCE.md` 25): the tuning.
No file under `src/sim/` or `src/client/session.js` changed, so the sim version stays `9e4bee86aeb5` and every recorded
hash (Classic `aimatch --hash`, the 26 Chapter 1 battles, `campaignsim odds`) is as recorded at `b241b49`;
`campaign1-golden` passes against its unchanged fixture.

- **Balance runs** (`campaignsim2`, `nice`, `--jobs 2`; about 6,700 cached games over four passes): `odds` 135 rows
  (45 rows x 3 levels), marks within one band of the stand-in 133 of 135 (99 %; the formula alone 128, 95 %); 8.2's
  targets Easy 27 of 28, Standard 19 of 28, Hard 21 of 28; scenarioSkipped 0. `policy all` played on Easy, Standard and
  Hard (`--canon watch --seeds 1`) and `--forced` on each level (every canon start): every policy finishes.
- **New and changed tests:** `campaign2-setup` +3 (Hard's Elite and Apex seats play the Hard computer, Standard and Easy
  keep Chapter 1's levels; `TUNE2`'s bank, first, first per power, `ai` keys and `units` reach the kit and the card;
  `LEVEL_DOC2` covers every odds row and level, its marks are today's cards, at least 95 % within one band, Easy wins
  every finale, a third door helps on Hard), The Last Draw's first attacks per level and power, `RECORDED` (the P0
  cards after the refit), the Join check also walks the conqueror route; `campaign2-rules` +2 (Strand reports from turn
  5 and his token, Join and orders wait for that beat; a called host that takes the last allied start clears Join and
  `checkOp` refuses the pair), the displaced-voice test now uses the Draw's first lamp, the reach test accepts a band
  block; `starmap2` (the disabled Detachment target is Shardmere, Desperate, since the refit reads Hushwater Even).
  **`npm test` 1,148 of 1,148; `tools/check.sh` green (rift 1,148; the other suites 34, 34, 176 and 3).**
- **e2e** (`ONLY='Chapter 2|Strand|Proving|chapter select|Hearing'`): 15 of 15 steps passed (the home page and every
  Chapter 2 step, mouse, keyboard and touch), unchanged.
- **Completeness pass (same day):** hashes re-run against an export of `b241b49` (`cmp`): Classic `aimatch --hash`
  Normal 161 lines, Hard 161, Easy vs Hard 106, the 8-seat Saltire game 4, the 26 Chapter 1 battles, `campaignsim odds
  '^6\.(3a|4a|5a)$' --seeds 2` 8 lines, Deep Tier Normal 161 and Hard 161: all byte-identical; sim version
  `9e4bee86aeb5`. `campaignsim2 odds --cache` serves all 135 rows with no new game and reproduces `LEVEL_DOC2`; the new
  `campaignsim2 smoke` (12 rows, 254 games without the cache) reproduces them to the decimal. Pass 5 (`BALANCE.md` 25):
  three `TUNE2` levers; marks 133 of 135, Easy 28 of 28, Standard 20 of 28, Hard 22 of 28; `policy all` played on every
  level and forced from every canon start: every policy finishes. **New tests:** `campaign2-setup` +1 (the smoke subset
  is 12 measured rows of `LEVEL_DOC2`, none a sure win), Easy's 8.2 check tightened to every target row, `RECORDED`
  (Charter Slips' card on Standard). **`npm test` 1,149 of 1,149; `tools/check.sh` green (rift 1,149; the other suites
  34, 34, 176 and 3).** e2e (`ONLY='Chapter 2|Strand|Proving|chapter select|Hearing'`): 15 of 15 steps passed.
- **Review fixes (same day; `BALANCE.md` 26):** still no file under `src/sim/` or `session.js` changed (build: sim
  `9e4bee86aeb5`), so every recorded hash stands; `campaign1-golden` passes against its unchanged fixture.
  `campaignsim2 odds --passive --cache` over 135 rows (four passes and the lever searches, about 3,400 new games over the 2,406 kept from C7), `tune` searches per door and
  per strike strength, and a fresh `campaignsim2 smoke` (174 games, 535 s): 12 of 12 rows exactly as recorded. `policy
  all` played on Easy, Standard and Hard and `--forced` on each: every policy finishes; played Easy routes reach a
  finale with at most one unseen threat. **New tests** (`campaign2-setup` +7): every enemy seat's `maxWorkers` is at
  least 10; `TUNE2` has only known battles, levels, fields and computer keys; an enemy is never weaker on a higher level
  (Easy ≤ Standard ≤ Hard on every odds row); an override's key leaves the card's toggles out (flipping *Patience*, a
  Reserve or a host keeps an override); the Hungry Walk's squad stands by the brood, named by a script tag, and the
  card says when the purge comes (also The Last Draw's); a fought Easy battle marks its admitted enemy mechanic as seen;
  the enemy roster's research has its own Why? row. The `LEVEL_DOC2` test now asserts each row's kit hash and the
  passive gate, Easy's own target rows and that each door helps on Standard and Hard; `RECORDED` re-measured (the
  Hungry Walk, First Light, the defence and Storm cards). **`npm test` 1,156 of 1,156; `tools/check.sh` green (rift
  1,156; the other suites 34, 34, 176 and 3; a first run had 8 jcode runner tests time out while the host was loaded,
  `test/runner.test.js` alone passed 14 of 14 and the rerun of `tools/check.sh` was green).** Full `npm run e2e`: 90 of
  90 steps passed.

**Chapter 2 C8 (2026-12-26)** (`CHAPTER2.md` 11.6 and 12.3 #39-#45, `ADVANCED.md` 11 progress, `BALANCE.md` 27,
`CAMPAIGN2.md`): polish, docs and the release (`CHAPTER2_OPEN` true).
- **Gates, against an export of `5d7cb09`** (`aimatch --hash`: Classic Normal and Hard 4 seeds x every two-player
  pairing, Easy vs Hard, the 8-seat Saltire game, Deep Tier Normal and Hard; the 26 Chapter 1 battles; `campaignsim
  odds` 6.3a/6.4a/6.5a): **all byte-identical** (Classic Normal 161 lines, Hard 161, Easy vs Hard 106, 8-seat 4,
  the 26 Chapter 1 battles, `campaignsim odds` 8, Deep Tier Normal 161 and Hard 161). No file under `src/sim/` or `session.js` changed (build: sim `9e4bee86aeb5`);
  `campaign1-golden` passes against its unchanged fixture.
- **campaignsim2:** `policy all --forced` on Easy, Standard and Hard (3 canons x seeds 1-3): every policy finishes, 63
  of 63 on each level, `charter_breaking` the Breaking in 9 of 9; first Workshop choice armor 23, weapons 22, crane 9,
  none 9 (none above half). `policy all` played (`--canon watch --seeds 1`): every policy finishes on every level;
  `charter_breaking` the Breaking on Easy (15 turns), Standard (17) and Hard (15). `odds --cache` (135 rows): within one
  band 135 of 135, Easy 33 of 33, Standard 25 of 28, Hard 28 of 28; a fresh `smoke` (174 games, 537 s): 12 of 12 rows exactly as recorded.
- **New tests:** `campaign2-rules` (the Charter road's gate per level in `endings()` and the Hearing's view);
  `campaign2-flow` (no first Workshop choice above half of the policy runs, from the first turn with two or more items,
  every level; turn 2 shows Jackrigs alone); `campaign2-setup` (*Patience*'s risk is `PATIENCE_LOSS` for the battle and
  level, its level follows the number, the card's line states it); `starmap2` (each enemy-phase step carries its burst
  colour, a live strike its origin); `client-split` flipped (the switch is open; the debug switch still opens it).
- **`npm test` 1,159 of 1,159; `tools/check.sh` green** (rift 1,159; the other suites 34, 34, 176 and 3).
- **e2e:** the chapter select step checks the open card on a plain page load (no `#debug`) and that the chunk loads only
  when the card is pressed; four touch steps play Chapter 2 from the home screen card at 390x844, 844x390, 1024x1366
  (fresh start: recap, picker) and 1366x1024 (from a Chapter 1 record): the Proving skipped by touch, the wheel, a
  card (every control 44 px, inside the screen and clear of the others), a battle played a few seconds (a tap selects
  the main building), Withdraw back to the wheel, Continue after a reload on the same turn. Full `npm run e2e`: **94 of 94 steps passed**.
- **Completeness pass:** fixed the empty drill box on the Chapter 2 menu (`.c2drill[hidden]`; the release steps now
  fail on any hidden element of that menu that takes room); new `campaign2-reach` test (`charter_breaking` reaches the
  Breaking on every level and canon while losing every second battle; the gate's numbers pinned). Re-run on the final
  tree: every recorded hash byte-identical to `5d7cb09` (same counts as above); `policy all --forced` 63 of 63 on each
  level, played Standard and Hard as recorded; **`npm test` 1,160 of 1,160; `tools/check.sh` green** (34, 34, 176,
  1,160, 3); **full `npm run e2e` 94 of 94 steps passed**.
- **C8 review fixes:** new tests in `campaign2-rules` (the Charter road's gate reads the lowest level fought; the
  level is refused once the ending is due), `campaign2-setup` (no Weapons or Armor level raises a card's marks outside
  the 16 known C7 finale overrides; `TUNE2`'s `marks` field; *Patience*'s pooled line and the 40-game fold),
  `starmap2` (a result step's burst by outcome, a purge and a hostile power red, your own news captioned "Meanwhile";
  the Workshop's confirm line; "Recon opens on turn 8" on an early card); the touch release e2e runs also Save and
  exit, reload and resume the battle. Re-run on the final tree: every recorded hash byte-identical to `5d7cb09`
  (Classic Normal 161, Hard 161, Easy vs Hard 106, 8-seat 4, the 26 Chapter 1 battles, `campaignsim odds` 8, Deep Tier
  Normal 161 and Hard 161; sim `9e4bee86aeb5`); `policy all --forced` on every level and `policy all` played on every
  level identical to the C8 run; `odds '^chalk1(_w)?$'` as recorded in `LEVEL_DOC2`; **`npm test` 1,163 of 1,163;
  `tools/check.sh` green** (34, 34, 176, 1,163, 3); **full `npm run e2e` 94 of 94 steps passed**.

## Manual checklist (before a release with UI changes)

1. Skirmish on each map against 1–7 computer players (on an 8-player map at phone width too: 8 short rows, teams 1–8,
   the colour swatch cycles through free colours). Watch the frame rate on Cinder Saltire and Basalt Floes (160×160,
   the most lava) with 7 computers in the late game. Check the camera (edges, arrows, minimap, wheel zoom), box and
   double-click selection, control groups, the build menu, placement ghost colours, rally points, and research. Range
   rings: hover an enemy tower (also one remembered in the fog), hold Alt (no browser menu bar on Windows or Linux),
   place a Habitat next to a known enemy tower (orange), and the menu's Range rings and Sight rings settings (kept
   after a reload); on a tablet the Rings toggle and the info card's ring.
2. Online: two browsers (or a normal and a private window). Create, join by link, change faction and colour, add a
   computer seat, start. Orders show up on both screens. Reload one tab mid-game: it catches up and keeps its seat.
   Close it for good: after 2 minutes a computer takes over. With a local `RIFT_DATA=/tmp/rd node server.js`, stop
   the server with Ctrl-C mid-game and start it again: both pages show "Server restarting", reconnect, and the game
   goes on from the same moment once both are back.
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
