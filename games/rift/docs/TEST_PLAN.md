# Rift Command: test plan

The tests trace back to `REQUIREMENTS.md` (§5 Acceptance). All suites except the browser smoke test run in
`npm test` (`node --test 'test/**/*.test.js'`), and therefore in CI and on every deploy through `tools/check.sh`.
None of them need a network or a browser.

| Suite | File | What it proves | Requirements |
|---|---|---|---|
| Data | `test/data.test.js` | every reference (`req`, `trains`, `builds`, faction slots) exists; every unit is reachable through the tech tree from the starting base; numbers are positive integers; each faction has the full G1 roster | G1, G5 |
| Maps | `test/maps.test.js` | exact rotational symmetry of terrain and resources; all starts mutually reachable by ground; every base has room for its hub and is reachable; resources don't overlap | G11 |
| Pathfinding | `test/path.test.js` | flow-field distances on hand-made grids, no corner cutting, cache invalidation when the grid changes, steering | N2 |
| Economy | `test/economy.test.js` | gather/deliver cycles, income per worker in range, extractors (one worker inside at a time), node depletion and re-targeting, return order, rally to resources | G3 |
| Construction | `test/build.test.js` | all three construction styles, cost paid at placement, placement rules (vents, hub spacing), tech checks, 75 % cancel refund, supply cap and the 200 limit | G2, G4, G5 |
| Combat | `test/combat.test.js` | damage formula (armor, armored bonus, upgrades, minimum 1), shields absorb first and recharge, regeneration, splash for 50 % on enemies only, air/ground rules, target priority, towers, hold position, attack-move, research effects | G6, G7, G8 |
| Commands | `test/commands.test.js` | foreign ownership ignored; garbage input never throws or changes state; train validation; system AI takeover; surrender; victory and teams | N5, G8, G9, P3, P6 |
| Determinism | `test/determinism.test.js` | identical hashes from identical inputs (including AI games); every number in the state is an integer after a long game | N1 |
| AI | `test/ai.test.js` | each faction's Normal AI beats an idle opponent; AI-vs-AI games end; Hard beats Easy in most seeds; 4-player free-for-all runs clean | P4 |
| Rooms | `test/rooms.test.js` | lobby, seats, validation, start and seat mapping, turn relay with the seat stamped by the server (no spoofing), rate limits, rejoin with history, AI takeover after leave or a 120 s drop, spectators, desync detection, chat, cleanup | P2, P3, P5, P6, P9, N3, N4, N5, N7 |
| Server | `test/server.test.js` | `server.js` on a random port: `/healthz`, `/status`, static files, path traversal refused, a real two-client WebSocket game start and command relay | N4, N6 |
| Browser smoke | `scripts/e2e.mjs` (`npm run e2e`) | in headless Chrome: home page, skirmish starts and simulates, canvas renders, command card, keyboard build menu, placing a structure with real mouse events, right-click orders, the pause menu, surrender and the result screen, an online room with a computer seat running in lockstep, the About reference, no console errors | U1–U3, U6, U7, P1, P2 |

## Balance procedure

`node scripts/aimatch.mjs` runs AI-vs-AI matchups headless. Normal vs Normal is played over all 9 faction pairings and
several seeds. Each faction should win roughly 30–70 % against each other faction, and the length of each game is
checked. After changing numbers in `data.js`, rerun it and `npm test` (`test/ai.test.js` has the fixed balance
assertions).

## Manual checklist (before a release with UI changes)

1. Skirmish on each map against 1–3 computer players. Check the camera (edges, arrows, minimap, wheel zoom), box and
   double-click selection, control groups, the build menu, placement ghost colours, rally points, and research.
2. Online: two browsers (or a normal and a private window). Create, join by link, change faction and colour, add a
   computer seat, start. Orders show up on both screens. Reload one tab mid-game: it catches up and keeps its seat.
   Close it for good: after 2 minutes a computer takes over.
3. Touch (a tablet or Chrome device mode): pan, pinch, tap orders, the box-select toggle.
4. The About page lists all units and structures.
