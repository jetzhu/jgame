# Rift Command: requirements

Rift Command is an original real-time strategy game for the browser, served at
`https://jgame.duckdns.org/rift_command/` with no login. It belongs to the classic sci-fi base-building RTS genre:
gather two resources, manage supply, build a base and an army, scout through fog of war, and destroy every enemy
structure. All factions, units, names, art, maps and sounds are original. Nothing is copied from any commercial game.

Priorities: **M** = must have for the first release, **S** = should have, **C** = could have (later).

## 1. Players and modes

| ID | Requirement | Pri |
|---|---|---|
| P1 | Single player skirmish: the player against 1 to 7 computer opponents on any map, with no network needed. | M |
| P2 | Online multiplayer: 2 to 8 seats per game. Each seat is a human, a computer player at a chosen difficulty, open, or closed. | M |
| P3 | Teams: free-for-all, or any team split the map allows (1v1, 2v2, 1v2, 1v1v1, 3v1, 4v4, 2v2v2v2 and so on). Allies share vision. | M |
| P4 | Three computer difficulties: Easy, Normal and Hard. Hard should beat Easy reliably, and Easy should lose to a new player who builds an army. | M |
| P5 | No accounts. A game is joined through a share link (`#room=XXXX`) or a public lobby list. | M |
| P6 | A dropped player keeps their seat for the rest of the running game. After 60 s without them a computer player covers it, and when they reconnect (the same tab, a new tab or a restarted browser) the seat is theirs again. Leaving on purpose hands the side to a computer player for good. | M |
| P7 | Pause and game speed (0.5× to 2×) in single player. | S |
| P8 | Replay of the last finished game, from the local command log. | C |
| P9 | In-game chat between the humans in a room. Watchers of a running game chat among themselves only. | S |
| P10 | Watching: the public list shows running public games as well as lobbies, and anyone can watch one (whole map). A room holds at most its map's player count + 1 people, players and watchers together. Players see how many people are watching. | S |

## 2. Game rules

| ID | Requirement | Pri |
|---|---|---|
| G1 | Three asymmetric factions, each with a worker, at least 4 combat units (including at least one air unit), a main base, a supply structure, a resource extractor, 3 production structures, a research structure and a defensive tower. | M |
| G2 | Faction mechanics differ. Forge Union: workers stay to build, and repair structures and machines. Thornkin: the worker becomes the structure, and all units and structures regenerate. Lumen Accord: a worker only starts the structure, which then builds itself, and everything has regenerating energy shields. | M |
| G3 | Two resources. Ore comes from ore nodes that workers mine directly. Flux comes from vents that need an extractor. Both are carried back to a drop-off structure. Resource nodes run out. | M |
| G4 | Supply: units cost supply, supply structures and the main base add capacity, with a hard cap of 200. A unit can't be queued without enough supply and resources. | M |
| G5 | Tech tree: structures and units require other structures. The UI shows what is missing. | M |
| G6 | Combat: range, attack cooldown, damage, armor, bonus damage against armored targets, splash damage, ground and air targeting, line-of-sight ranges, target priority (armed units before workers and structures). | M |
| G7 | Research: two levels each of weapons and armor per faction. | M |
| G8 | Orders: move, attack (unit or attack-move), stop, hold position, gather, return cargo, build, repair (Forge), rally points, shift-queued orders, and a smart right-click. | M |
| G9 | Victory: a team loses when its players have no structures left (or all of them surrendered). The game ends when one team is left. | M |
| G10 | Fog of war: unexplored areas are black, explored but unseen areas are dimmed and show the last known structures, and enemy units show only inside allied vision. | M |
| G11 | Maps: at least three original maps (a 2-player duel, a 2-player map with expansions, and a 4-player map), plus 8-player maps. Each is symmetric (turns, and for 8 players also mirrors, so every start is an exact image of every other), every start can reach every other by ground, and each start has a main base and a nearby expansion. | M |
| G12 | Rift Pulse: any player's finished main base can spend 5000 ore to show, for 10 s, every enemy unit and structure to that player's team as an identical dot on the minimap and a marker on ground the team cannot see. It reveals where, not what (no type, size, owner or health), gives no vision or targeting, has a 30 s cooldown per player, and asks for two presses. Available in skirmish, online and campaign battles, not in the tutorial. It helps finish a game against a player who lost their base and hides what is left. | S |
| G13 | Tech setting: Classic (today's game) or Deep Tier (a third tech tier, casters, utility, siege and pinnacle units, abilities and more research; `docs/ADVANCED.md`). Absent means Classic, which plays and hashes exactly as before Deep Tier existed; the campaign's Chapter 1, the tutorial and Easy computer players are always Classic. The host chooses it in the lobby, the player on the skirmish screen; since M3 the control is shown to everyone, as "Deep Tier (preview)" (until every M7 gate is met; the clash performance gate is not yet), with a one-line description, Easy seats say "Easy plays Classic", the public games list tags Deep Tier rooms, and the pause menu and result screen name the setting. | C |
| G14 | Deep Tier tier 3 and research (milestone M3, `docs/ADVANCED.md` 3.2, 4, 6): one tier-3 structure per faction (Crane Hall, Taproot, Lens Garden), Weapons and Armor III that need it, and research that improves existing units (Long Barrels, Afterburners, Wing Membranes, Bark Hide, Resonant Shields for Lumen units only, Skysail Facets), on a second build page (Advanced, key V) so no card page holds more than 9 buttons and every Classic button keeps its slot; mouse, keyboard and touch. Normal and Hard computers build the tier-3 structure and research Weapons or Armor III in at least half of their Deep Tier games longer than 14 minutes; Easy never does. | C |
| G15 | Deep Tier support casters and abilities (milestone M4, `docs/ADVANCED.md` 3.4-3.8, 4.1-4.3, 8): one support caster per faction (Fitter, Grafter, Cantor) with energy, one aimed spell each (Brace, Rotsap, Shatter Tone: key Q in card slot 5, energy cost and cooldown on the button, the reason when it cannot be cast) and one automatic or passive ability each (Weld, Sapflow, Refrain: a trait line on the info card, no button); the statuses Slowed, Braced, Rotted, Seared and Mending (all but Mending, an aura's healing, shown on the units and the info card; a Rotted target's card shows the armour a hit meets); Deep Chorus research. An aimed spell takes one click with a mouse (Shift keeps it armed; right click or Esc cancels) and two taps on touch (the first places the ring, a tap inside casts, ✕ cancels), whatever the Confirm orders setting. Normal and Hard computers train and cast casters and aim only at what their own units and structures see; Easy never does. On patrol or guard a caster steps toward wounded friends; no automation casts an aimed spell. Classic plays and hashes as before. | C |
| G16 | Deep Tier utility units (milestone M5, `docs/ADVANCED.md` 3.10, 4.1-4.3): one utility unit per faction: the Jackrig, which switches between a mobile form (a light gun against ground units) and an anchored flak battery that hits only flyers (Anchor and Pack, key D in card slot 4, Shift or Queue queues it; it also anchors by itself against flyers when it has no orders, and Hold keeps its form), the Burrback, whose hits slow ground and air units, and the Carillon, whose ring strikes every enemy ground unit around it with less damage at the edge; the research Quick Anchors and Clinging Burrs. An anchored unit never moves, chases or is pushed; any order it cannot carry out where it stands packs it first and keeps the rest of the queue, and an attack on a flyer out of its reach walks it into reach and anchors it there. One click or one tap, 44 px on touch; holding D, pointing at the button or holding it on touch shows the anchored reach. On patrol a Jackrig anchors when flyers come and walks on 3 s after they leave. Normal and Hard computers train utility units only against what they answer; Easy never does. Classic plays and hashes as before. | C |
| G17 | Deep Tier siege units (milestone M6, `docs/ADVANCED.md` 3.3, 3.6, 3.7, 3.9, 4.1-4.3): one per faction, behind the tier-3 structure, none hitting air, each with a minimum range it never fires inside under any order: the Breaker, whose shells land where the target stood after 1.25 s (0.75 s with Fast Fuses) so a unit can walk out; the Sower, whose pods grow brambles for 6 s (9 s with Deep Roots) that hit ground units through armour, slow them and grind structures; the Heliostat, which unfolds (key D or the Unfold button, one click or tap, 44 px; never by itself, never on patrol) into a long single-target beam that breaks structures; folded, it never shoots at structures, and an attack order on one walks it to the beam's reach and unfolds it there, never into the structure's own reach. Siege fire Shakes structures (no repair for 5 s), workers take half damage (rounded down) from shells, pods, brambles and rings. Every shell and pod in flight shows a marker to whoever sees its point (dashed for enemy fire, filling as it nears impact), brambles are drawn as a rust tangle, both also at far zoom; an alert says when one covers your workers. On patrol and guard siege units stop to fire and never chase. Normal and Hard train siege after their tier-3 structure (more after seeing two towers or a failed attack), Hard steps some units out of the markers it sees (12-tick reaction, at most half), Full bases build the tier-3 structure and train Breakers and Sowers. Classic plays and hashes as before. | C |
| G18 | Deep Tier pinnacles (milestone M7, `docs/ADVANCED.md` 3.11, 4.1-4.3): one capital unit per faction behind the tier-3 structure, at most 2 per player (1 with 5 or more players), counted alive and in production when the order is given: the Dockbarge (Forge, from the Crane Hall; a slow flyer whose Field Dock mends Forge machines within 3 tiles and whose Broadside shells a ring of radius 2 tiles (4 across) up to 9 tiles away after a 2 s flight with a marker every player who sees the point sees, dashed for enemy fire and solid for one's own, so units can walk out), the Rootmaw (Thornkin; its bite heals it by 30 % of the health damage dealt, not while Seared; Shed Thorns hurts and slows ground units around it, also by itself when 4 or more are close) and the Gloriole (Lumen; a slow flyer whose Covering Light, only while it holds still and has shields, takes 35 % of every hit on Lumen units within 4 tiles on its own shields, handed to another Gloriole when its shields run out; Flare burns light units around it). The powers are in card slot 6 (key E): Broadside is aimed like a spell (one click; two taps on touch), Shed Thorns and Flare are one click or tap, refused on the client with no enemy in reach; 44 px on touch; the cooldown is on the button and the Gloriole's card says whether Covering Light is on. Engineers repair a pinnacle at most two at once. Air pinnacles keep apart and are drawn see-through over units. Normal and Hard computers train and use each pinnacle and power, only at what their own units see; Easy and bases on Autonomy never train one, and Autonomy never adopts one. Classic plays and hashes as before. | C |
| G19 | Lie low and detection (milestone H1, `docs/AUTOMATION.md` 4.2-4.5): in Deep Tier games, a player's ranged ground unit of 2 supply or less that is not a worker (Rifleman, Grenadier, Fitter, Spitter, Burrback, Lancer, Cantor) hides after 5 s on Hold without moving, firing, casting or being hit; any of those (splash too) reveals it at once, and it hides again 5 s later on Hold. Splash still hits it. A hidden unit is no target for a team that does not detect it: every sim targeting site, the attack command (refused) and smart (a move) check it. Detection is the same for every faction: contact 3 tiles, main buildings 8, towers 9, the support casters' detector auras 8 (Survey Lamp, Scent Fronds, True Pitch; a trait line); a team shares what it detects. Your own hidden units are drawn at half strength with a mark and a card line, with a one-time tip; an enemy one shows only as a faint shimmer in a tile you see, whose text ("Lying low. Towers, main buildings, Fitters, Grafters and Cantors reveal it.") shows on hover and on a touch hold, and a right click or tap on it with units selected attack-moves them there; a revealed unit gets a dashed ring for 2 s; the minimap, picking, range rings, cast aims, sounds and the campaign director ignore what you do not detect. Computer players never lie low; Normal and Hard (and bases on Defend or Full) answer an ambush (an attacker hidden from them, or out of hiding by firing, casting or a hit for under 5 s) with a support caster and a tower at the base nearest it; Easy never does. Units still on the player's Hold lie low again after a computer that covered the seat lets go. Never in Classic, the tutorial or Chapter 1; Classic and computer-only Deep Tier games hash as before. | C |

## 3. Interface

| ID | Requirement | Pri |
|---|---|---|
| U1 | Mouse: left click or drag to select, shift to add, double click or ctrl+click to select all units of that type on screen, right click for the smart order. | M |
| U2 | Keyboard: a hotkey for every command card button, A to attack-move, S to stop, H to hold, control groups (ctrl+1–9 to set, 1–9 to recall, double tap to center), F1 for the idle worker, Space to jump to the last alert, arrow keys and edge scrolling to move the camera. | M |
| U3 | HUD: resources and supply, a minimap (click to move the camera, right-click to order), a selection panel (portraits, health, production queue and progress), a command card, and alerts (under attack, not enough resources, supply blocked). | M |
| U4 | Touch: drag to pan, tap to select, tap with a selection to issue the smart order, a box-select toggle, and command card buttons. Playable on a tablet. | S |
| U5 | Sound: synthesized effects for weapons, deaths, completion and alerts, with a mute toggle that is remembered. | S |
| U6 | Results screen: winner, and per player units built, units lost, structures built and resources gathered. | M |
| U7 | How-to-play page with the faction and unit reference. | M |

## 4. Non-functional

| ID | Requirement | Pri |
|---|---|---|
| N1 | Determinism: the simulation must give bit-identical results in every browser and in Node from the same seed and command stream. It uses only integers, seeded random numbers and fixed iteration order. | M |
| N2 | Performance: 60 fps rendering with 400 units on a mid-range laptop. A 4-player game with computer players simulates at 20× real time or faster headless (needed by the tests). | M |
| N3 | Network: input latency of about 150 ms or less on a normal connection. Bandwidth per client stays under 5 KB/s outside bursts. A slow or lagging client never stalls the others. | M |
| N4 | Server: rooms in memory (running games also on disk, N8), close to zero CPU (it relays commands and never simulates), at most 30 rooms and 8 seats per room, message size and rate limits, and no learner or personal data. | M |
| N5 | Security: the server stamps each command with the sender's seat, so nobody can command another player's units. The simulation checks every command (ownership, cost, tech, placement) and ignores invalid ones. | M |
| N6 | Fits the jgame monorepo: self-contained `games/rift/`, `npm run build` and `npm test` pass inside `tools/check.sh` with no network or browser, a systemd unit on port 3103, a Caddy route, a landing page card, and GPL-3.0-or-later with a source tarball. | M |
| N7 | Desync detection: clients report a state hash every 50 turns, and the server tells the room if they disagree. | S |
| N8 | Online games survive a deploy or restart: running games are kept on disk and resume from the same turn once their players reconnect (60 s grace). A page reloaded after an update that changed the simulation cannot resume or watch an older game; pages kept open continue. Lobbies are not kept. Single player is unaffected. | S |

## 5. Campaign

The single-player campaign "The Cinder Reach". `CAMPAIGN.md` is its full design; the section numbers in brackets
point there.

| ID | Requirement | Pri |
|---|---|---|
| CA1 | A single-player story campaign: the player commands Forge Union against the Thornkin, with the Lumen Accord as a third power. It starts from a Campaign button on the home screen. Skirmish and online play are unchanged. | M |
| CA2 | A tutorial battle comes first (Kettle Yard, 7). It teaches the camera, minimap, selection, gathering, training, supply, building, flux, control groups, moving, repair and attack-move one step at a time, with failsafes so it cannot be lost. It can be skipped, and replayed without touching the campaign save. | M |
| CA3 | A turn-based star map of 14 systems and 22 lanes (3). Each turn the player picks exactly one operation: assault or relieve a system next to one of theirs in supply, defend against an announced strike, fortify, or stand by (4.2). | M |
| CA4 | A target card before every choice (4.14): both sides' strength in ore, one to four threat marks, the enemy's fort level, towers and first-attack time, pros and cons, what a defeat costs, and an itemised Why?. Every number on the card is a number in that battle's setup. | M |
| CA5 | The choice sets up the battle: support (starting ore and a forward base per neighbour held), sites, the enemy's bank, pre-built base (fort level), feeding from its neighbours, and how its commander plays (Command and doctrine) (4.4 to 4.7). | M |
| CA6 | Strikes are announced one turn ahead with their outcome. Garrison, Fortify, Defend in person and posted Reserves answer them. Anchor is never struck (4.9). | M |
| CA7 | Visible clocks only: the Bloom strengthens every Thornkin system until Rootfall is taken, Wren Hold falls after turn 6, and the Gathering grows the finale for up to three turns after Rootfall (4.10). | M |
| CA8 | Board favour and Reserves (4.12), Wren Hold and its militia, and the Accord: Neutral, the Pact (the host, the corridor) or War (4.13). | M |
| CA9 | The campaign cannot be lost. A defeat costs the turn and nothing else; relief is offered after two fought defeats in a row; a Withdraw before 6:00 does not count towards relief (4.15). | M |
| CA10 | The story is told in an opening card, situation reports (at most one beat and two status lines, nothing named before the turn that teaches it), briefings, radio lines in battle, debriefs, three act cards, the relay choice, three endings and an epilogue with the record and a medal. All text is data in `story.js` (2, 6, 8). | M |
| CA11 | Radio lines in battle never block input; story lines are never dropped; a comms log, a Comms setting (All, Story only, Off), and tips in the first battles (5.5, 7.6, 8.5). | M |
| CA12 | Save and continue in `localStorage`, including a battle in progress, resumed from its command log. The result is saved before the debrief is drawn. A battle that cannot be resumed (a new build, a hash mismatch) restarts from its briefing and is not a defeat (4.16, 5.6). | M |
| CA13 | A campaign battle is plain data in the game setup (`setup.scenario`), applied once in `createGame`. No new victory rule and no timers in the simulation. A setup without a scenario plays and hashes exactly as before. The `spawn` and `grant` system commands are accepted only from seat −1 and rejected by the server (5). | M |
| CA14 | Seven new maps for the campaign's battlefields, each with a terrain theme, also offered in skirmish and online play (3.5). | M |
| CA15 | Every campaign screen works with a mouse and with touch, nothing depends on hover, tap targets are at least 44 px, and the briefing and debrief fit a phone with their buttons reachable (8). | M |
| CA16 | Balance is measured, not guessed: a headless stand-in plays every battle row of section 6 and whole campaigns (`scripts/campaignsim.mjs`). The threat marks match the stand-in's band or the next one in at least 95 % of measured battles (9). | M |
| CA17 | Authored radio lines for every battle beyond the standard script. | S |
| CA18 | An Accord strike every third turn of a war with the Accord (4.13). | S |
| CA19 | An Assist setting between battles: more ore, a Gun Turret, no enemy attack before 6:00; it rules out the Gold medal (4.15). Replaced by CA19a. | S |
| CA19a | Three difficulty levels (Easy, Standard, Hard) picked at a new campaign and changeable between battles; Easy includes the old Assist, automatic workers and ¾ start speed and rules out Gold; Hard is the first release's campaign; Standard and Easy measured with a casual stand-in (4.18, 9.5). | S |
| CA20 | A comms recap of the battle's story lines in the debrief (8.6). | S |
| CA21 | Measured threat overrides generated by `campaignsim odds` (4.8). | S |
| CA22 | Animated portraits for Old Marrow and Ilun (8.7). | S |
| CA23 | Later, not in the first release: an enemy that digs in between turns, lasting damage from a failed assault, difficulty levels, par times, hold-the-line defences, scheduled waves, breaking a Pact, campaigns for the other factions, translated text (1.5, A.3). | C |

## 6. Acceptance (automated, see `test/`)

1. Data: every requirement, train list and build list refers to types that exist, and each faction can reach all of its units.
2. Maps: each map is valid and symmetric, all starts are connected by ground, and each base has its resources.
3. Rules: gathering, building in all three styles, training with supply and cost checks, tech checks, combat math (armor, bonus, splash, shields, regeneration), research, victory.
4. Commands: commands from the wrong owner and malformed commands are ignored and never throw.
5. Determinism: the same setup and commands give the same hash, and every numeric state value stays an integer.
6. AI: each faction's Normal AI beats an idle opponent, AI-vs-AI games end, and Hard beats Easy in most seeds.
7. Server: create, join, configure seats, start, turn relay with the server-stamped seat, rejoin with history, a seat held and covered by a computer until its owner reclaims it, AI takeover on leave, watching running public games, limits, `/healthz`.
8. Browser smoke (`npm run e2e`, outside CI): the page loads, a skirmish starts, the canvas renders, and no console errors.
9. Scenario: a setup without a scenario hashes as before; each seat-kit field works; every campaign kit places with
   nothing skipped; system commands work only from seat −1; a battle rebuilt from its log reaches the same hash.
10. Campaign rules: supply and cut-off, strikes, the clocks, the Board, the Accord and relief follow `CAMPAIGN.md`
    section 4; the enemy phase is deterministic; a legal operation always exists; scripted policies finish in the
    expected turn counts; reports respect the teaching order.
11. Battle builder: every card number equals the setup's number; every reachable battle builds a clean,
    deterministic game; threat marks stay within one band of the measured results.
12. Story, director, tutorial and save: text limits and references are valid; each trigger fires; story lines are
    never dropped; a bot completes the tutorial in order and wins within 15 game minutes; saves round-trip and bad
    data never throws.
