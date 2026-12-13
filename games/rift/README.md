# Rift Command

An original real-time strategy game for the browser, with no login: https://jgame.duckdns.org/rift_command/

Gather ore and flux, build supply, production and research structures, train an army and destroy every enemy
structure. There are three asymmetric factions. Forge Union is industrial and repairable, and its workers stay on
site to build. Thornkin is a regenerating swarm whose workers become the structures they build. Lumen Accord has
shielded crystal units, and its structures build themselves. Play single player against 1–3 computer players
(Easy, Normal, Hard), or online with 2–4 seats mixing friends and computer players in any team split.
All factions, units, art, maps and sounds are original.

Docs: [requirements](docs/REQUIREMENTS.md) · [design](docs/DESIGN.md) (architecture, lockstep networking, determinism,
AI, protocol) · [test plan](docs/TEST_PLAN.md).

## Layout

```
src/sim/       the deterministic simulation (pure, integer-only, runs in browser and Node)
  game.js      createGame / applyCommand / step / hashGame: rules, orders, combat, economy, construction
  data.js      factions, units, structures, upgrades (all balance numbers)
  maps.js      map generator (symmetric maps from small descriptions)
  path.js      flow-field pathfinding (Dial's bucket queue, LRU cache)
  ai.js        computer players (run inside the sim, so they are free in multiplayer)
  math.js      TILE/TPS, isqrt, seeded RNG, hashing
src/client/    browser UI: main.js (screens, lobby), play.js (input, camera, loop), render.js (frame layers),
               terrain*.js / art*.js / fx*.js (procedural art: ground, units+structures+icons, effects),
               hud.js (minimap, panel, command card), vision.js (fog), session.js (local + lockstep net), audio.js,
               gallery.js (debug art scenes)
src/server/    rooms.js: transport-agnostic lobby + turn clock + command relay (never simulates)
server.js      static files, /healthz, /status, WebSocket /ws
build.mjs      esbuild bundle -> public/app.js + about.js; cache-busting; GPL source tarball
scripts/       aimatch.mjs (AI balance matches), ascii.mjs (print maps), e2e.mjs (headless Chrome smoke test),
               shots.mjs (art gallery screenshots + renderer timing), cdp.mjs (shared Chrome helpers)
```

## Develop

```
npm install && npm run build && npm test
PORT=3203 node server.js        # http://127.0.0.1:3203/
node scripts/aimatch.mjs        # AI-vs-AI balance runs
npm run e2e                     # browser smoke test (needs Chrome; not part of CI)
```

`#debug` in the URL exposes `window.__rift` for automated browser tests.

## How online play works

Server-paced deterministic lockstep: every 100 ms the server closes a turn holding the commands received since the
last one, each stamped with the sender's seat. Every client applies the turn and runs 2 simulation ticks. The
simulation uses only integers and seeded randomness, so all clients stay identical. They report a state hash every
50 turns, and the server warns the room if the hashes differ. A rejoining client replays the turn history. Computer
players run inside the simulation, so a leaver's side is handed to a computer player by a system command in the
turn stream. Rooms live in memory: a deploy or restart ends online games in progress.

Deployment is automatic on push to `main` (see the repo root README). In production the server runs as the user unit
`rift-command.service` on `127.0.0.1:3103`, and Caddy maps `/rift_command/*` to it.
