# Rift Command: requirements

Rift Command is an original real-time strategy game for the browser, served at
`https://jgame.duckdns.org/rift_command/` with no login. It belongs to the classic sci-fi base-building RTS genre:
gather two resources, manage supply, build a base and an army, scout through fog of war, and destroy every enemy
structure. All factions, units, names, art, maps and sounds are original. Nothing is copied from any commercial game.

Priorities: **M** = must have for the first release, **S** = should have, **C** = could have (later).

## 1. Players and modes

| ID | Requirement | Pri |
|---|---|---|
| P1 | Single player skirmish: the player against 1 to 3 computer opponents on any map, with no network needed. | M |
| P2 | Online multiplayer: 2 to 4 seats per game. Each seat is a human, a computer player at a chosen difficulty, open, or closed. | M |
| P3 | Teams: free-for-all, or any team split the map allows (1v1, 2v2, 1v2, 1v1v1, 3v1 and so on). Allies share vision. | M |
| P4 | Three computer difficulties: Easy, Normal and Hard. Hard should beat Easy reliably, and Easy should lose to a new player who builds an army. | M |
| P5 | No accounts. A game is joined through a share link (`#room=XXXX`) or a public lobby list. | M |
| P6 | A dropped player can rejoin the same seat within 2 minutes. If they don't, or if they leave, a computer player takes over their side. | M |
| P7 | Pause and game speed (0.5× to 2×) in single player. | S |
| P8 | Replay of the last finished game, from the local command log. | C |
| P9 | In-game chat between the humans in a room. | S |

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
| G11 | Maps: at least three original maps (a 2-player duel, a 2-player map with expansions, and a 4-player map). Each is symmetric, every start can reach every other by ground, and each start has a main base and a nearby expansion. | M |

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
| N4 | Server: in-memory rooms, close to zero CPU (it relays commands and never simulates), at most 30 rooms and 4 seats per room, message size and rate limits, and no learner or personal data. | M |
| N5 | Security: the server stamps each command with the sender's seat, so nobody can command another player's units. The simulation checks every command (ownership, cost, tech, placement) and ignores invalid ones. | M |
| N6 | Fits the jgame monorepo: self-contained `games/rift/`, `npm run build` and `npm test` pass inside `tools/check.sh` with no network or browser, a systemd unit on port 3103, a Caddy route, a landing page card, and GPL-3.0-or-later with a source tarball. | M |
| N7 | Desync detection: clients report a state hash every 50 turns, and the server tells the room if they disagree. | S |
| N8 | Known limit: a deploy or restart ends the online games running at that moment (rooms live in memory, as in chess server-hosted rooms). Single player is unaffected. | (accepted) |

## 5. Acceptance (automated, see `test/`)

1. Data: every requirement, train list and build list refers to types that exist, and each faction can reach all of its units.
2. Maps: each map is valid and symmetric, all starts are connected by ground, and each base has its resources.
3. Rules: gathering, building in all three styles, training with supply and cost checks, tech checks, combat math (armor, bonus, splash, shields, regeneration), research, victory.
4. Commands: commands from the wrong owner and malformed commands are ignored and never throw.
5. Determinism: the same setup and commands give the same hash, and every numeric state value stays an integer.
6. AI: each faction's Normal AI beats an idle opponent, AI-vs-AI games end, and Hard beats Easy in most seeds.
7. Server: create, join, configure seats, start, turn relay with the server-stamped seat, rejoin with history, AI takeover on leave, limits, `/healthz`.
8. Browser smoke (`npm run e2e`, outside CI): the page loads, a skirmish starts, the canvas renders, and no console errors.
