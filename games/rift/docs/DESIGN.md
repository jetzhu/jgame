# Rift Command: design

See `REQUIREMENTS.md` for what this design must achieve.

## 1. Architecture overview

```
 browser                                                   server.js (Node, port 3103)
 ┌───────────────────────────────────────────────┐         ┌──────────────────────────────┐
 │ client/main.js  screens: menu, lobby, game    │         │ static files, /healthz,      │
 │ client/input.js mouse/keys/touch -> commands  │         │ /status, WebSocket /ws       │
 │ client/hud.js   minimap, panel, command card  │  JSON   │ server/rooms.js (RoomHub):   │
 │ client/render.js canvas 2D view of the sim    │◄──WS──►│  lobby, seats, turn clock,   │
 │ client/session.js Local | Net session         │         │  command relay, history,     │
 │        │ applies turns                        │         │  rejoin, AI takeover, hashes │
 │        ▼                                      │         └──────────────────────────────┘
 │ sim/  (pure, deterministic, also runs in Node)│
 │  game.js  createGame / applyCommand / step    │
 │  ai.js    computer players (inside the sim)   │
 │  path.js  flow fields  maps.js  data.js       │
 │  math.js  rng, isqrt                          │
 └───────────────────────────────────────────────┘
```

### Why server-paced deterministic lockstep

The options for an RTS were (a) a server-authoritative simulation sending state snapshots, (b) peer lockstep, or (c)
lockstep paced by a relay server. RTS games have hundreds of units, so snapshots cost bandwidth and the server has
to run every game. The host machine runs other work and the jgame services always yield CPU (`Nice=10`,
`CPUWeight=20`). Classic RTS games use lockstep: every client runs the same simulation and only the commands travel
(see Gaffer On Games, "Deterministic Lockstep", and the "1500 archers on a 28.8" Age of Empires write-up).

Plain lockstep stalls everyone until every peer's input for a turn arrives. We use the server as the clock instead:

* Every `TURN_MS = 100` ms the server closes a turn `n`. A turn holds every command received since the last one,
  each stamped with the sender's seat: `{t:'turn', n, c:[[seat, cmd], ...]}`. One turn is `TICKS_PER_TURN = 2`
  simulation ticks (the simulation runs at 20 ticks per second, `DT` = 50 ms).
* Clients apply turn `n`'s commands and then run its 2 ticks. A client never runs past the last turn it has
  received. A client that falls behind catches up by running several turns per frame. The server never waits for
  anyone, so a slow client only delays itself (N3).
* Input latency is about RTT/2 plus up to 100 ms of turn batching plus 50 ms of tick granularity.
* Computer players run **inside** the simulation with their own seeded random numbers. Every client computes the
  same AI decisions, so mixing humans and computer players costs nothing on the network, and an AI can take over a
  side mid-game with a `{t:'ai'}` system command in the turn stream (P6).
* Rejoin and late load: the server keeps the whole turn history. A rejoining client gets `{setup, turns}` and runs
  the history headless before it shows the game (about 1 s per 10 minutes of game).

### Determinism rules (N1)

JavaScript numbers are doubles. `+ - *` on integers below 2^53 are exact in every engine. Trigonometry, `exp` and
`pow` are not guaranteed to match across engines, so the simulation:

* stores positions in sub-tile units (`TILE = 256` per tile) and uses only integers. Division is always
  `Math.floor` or `Math.trunc` (`idiv`). Square roots use `isqrt`, an integer square root corrected to be exact.
* uses `mulberry32` (`Math.imul`) seeded random numbers, one stream for the game and one per AI player.
* iterates entities in id order (one array, appended in creation order, compacted at the end of each tick).
* never reads the clock, `Math.random`, or object key order that depends on insertion of non-integer keys.

`test/determinism.test.js` checks the same hash from two runs and that every numeric field in the state stays an
integer after a long AI game.

## 2. Simulation (`src/sim/`)

### 2.1 Public API (`game.js`)

```js
createGame(setup) -> game
  setup = { seed, map: mapId, players: [{ name, faction, team, color, ai: null|'easy'|'normal'|'hard' }] }
  // seat i == players[i] == owner id i. Neutral (resources) has owner -1.
applyCommand(game, seat, cmd)   // validates; silently ignores invalid input (never throws)
step(game)                      // advances one tick; game.events holds this tick's events
hashGame(game) -> uint32        // positions, hp, resources, orders, tick
// queries used by AI, HUD and renderer:
entity(game, id), canPlace(game, seat, type, tx, ty), canTrain(game, seat, buildingId, type) -> {ok, why}
```

`game` fields: `tick`, `map` (the generated map, see 2.3), `players[]` (`ore, flux, supply, supplyCap, upgrades {w,a},
alive, ai, stats`), `ents[]`, `nextId`, `events[]`, `over`, `winner` (team id or -1 for a draw), and an internal
grid and caches.

### 2.2 Commands

Every command is a small JSON object. `ids` lists entity ids, and the simulation drops any that the seat does not own.

| `t` | fields | meaning |
|---|---|---|
| `move` | `ids, x, y, q` | move to point (sub-tile units); `q` appends to the queue |
| `attack` | `ids, target` or `ids, x, y`, `q` | attack a unit, or attack-move |
| `stop` / `hold` | `ids` | clear orders / hold position (fire without moving) |
| `smart` | `ids, x, y, target?, q` | right click: the simulation chooses gather, return, attack, repair, resume build, or move |
| `gather` | `ids, target` | ore node or own finished extractor |
| `return` | `ids` | bring cargo to the nearest drop-off |
| `build` | `ids, type, tx, ty, q` | build a structure (top-left tile); the cost is paid when construction starts |
| `repair` | `ids, target` | Forge workers only; costs a little ore per HP |
| `train` | `ids, type` | queue a unit in the least busy of the given structures (max 5 per structure) |
| `research` | `id, up` | `up` is one of `w1 w2 a1 a2` |
| `cancel` | `id` | cancel the last queue item (full refund) or a structure under construction (75 % refund) |
| `rally` | `ids, x, y, target?` | rally point for production structures |
| `surrender` | | the seat loses and its structures are destroyed |
| `ai` | `seat, level` | system only (seat -1): a computer player takes over that seat |

### 2.3 Maps (`maps.js`)

Maps are generated in code from a small description: size, symmetry (2-fold or 4-fold rotation), start points, and
rock and water blobs drawn in one quadrant or half, then mirrored. The result is `{ id, name, w, h, tiles:
Uint8Array (0 = ground, 1 = rock, 2 = water/void: blocks ground units but not air), starts: [{x, y}], bases: [{x, y,
ore: [...], vents: [...]}] }`. Every base gets 8 ore nodes (1×1 tile, 1500 ore, the 2 nearest "rich" ones hold 900)
in an arc and 2 flux vents (2×2 tiles, 2000 flux). Maps:

* `duel` *Ember Basin*, 64×64, 2 players, a quick game with one expansion each.
* `crossing` *Ashen Crossing*, 96×96, 2 players, mains, naturals and a contested middle.
* `winds` *Four Winds*, 128×128, 4 players in the corners, with naturals and a centre plateau ringed by rocks.

### 2.4 Entities and data (`data.js`)

All game content is data: `FACTIONS` and `TYPES[typeId]`. One entity type record covers units, structures and
resources:

```js
{ id, name, faction, kind: 'unit'|'building'|'resource',
  hp, shields?, armor, sight (tiles), size [w,h] (buildings, tiles), radius (units, sub-tiles), speed (sub-tiles/tick),
  air?, cost {ore, flux}, supply, provides (supply), time (ticks), req: [typeIds], hotkey,
  weapon?: { range (sub-tiles, edge to edge), dmg, cd (ticks), air, ground, bonus: {armored: n}, splash (sub-tiles), up (dmg per weapons level) },
  tags: ['light'|'armored', 'bio'|'mech'|'energy', 'worker', 'drop' (drop-off), 'extractor', 'producer'],
  trains: [typeIds], builds: [typeIds] (workers), research: true }
```

Factions:

| | Forge Union | Thornkin | Lumen Accord |
|---|---|---|---|
| identity | industrial, armoured, repairable | organic, cheap, fast, regenerating | radiant, expensive, shielded |
| construction | worker stays until done | worker becomes the structure | worker starts it, then it builds itself |
| worker | Engineer | Grub | Mote |
| tier 1 | Rifleman (ranged, ground+air) | Skitter (fast melee) | Warden (sturdy short-range) |
| tier 1.5 | Grenadier (splash, needs Armory) | Spitter (ranged, ground+air) | Lancer (long range, anti-armour) |
| tier 2 | Walker (heavy, anti-armour) | Ravager (tanky melee, cleave) | Strider (splash walker) |
| air | Hawk gunship | Wasp | Glider |
| tower | Gun Turret | Thorn Spine | Obelisk |

### 2.5 Tick order (`step`)

1. Apply AI decisions for seats with `ai` (each AI thinks every 10 ticks, staggered by seat; Easy every 30 ticks).
2. Production queues and research advance; finished units appear next to the structure and follow the rally point.
3. Construction advances (style per faction). Structures and units regenerate. Shields recharge 7 s after the last hit.
4. Units: target acquisition (every 4 ticks, staggered by id, using a spatial hash), order logic (state machine per
   order: move, attack, attack-move, hold, gather, return, build, repair), weapons fire when off cooldown and in
   range (instant hit; splash hits every enemy in the radius for 50 %).
5. Movement: flow-field steering, then pairwise separation between ground units (spatial hash). Moving units push
   idle ones; gathering workers pass through each other. Nobody ends in a blocked tile.
6. Deaths: removal, refunds of unfinished work, events, stats. The victory check runs every 20 ticks.

### 2.6 Pathfinding (`path.js`)

Units follow **flow fields**: a Dijkstra integration field from the goal over the 8-connected tile grid with integer
costs 10 and 14 (no corner cutting), computed with a bucket queue (Dial's algorithm), so it is linear in the map
size. One field serves every unit with the same goal (a group move, every worker going to the same drop-off). Fields
are cached by goal key (LRU of 48) and invalidated when the grid version changes (a structure placed or destroyed, a
node used up). Steering looks ahead along the field up to 4 tiles and aims at the farthest tile it can reach in a
straight walkable line, so paths are smooth rather than 45° zig-zags. A unit is at its goal when it is within a radius
that grows with the group size, or when it touches a group member that has already arrived. Air units fly straight.

### 2.7 Computer players (`ai.js`)

`think(game, seat, ai, api)` runs every N ticks and issues ordinary commands through `api.issue`, so it can't break
rules a human must follow. It is a layered, script-plus-rules AI (standard for RTS skirmish AIs):

* **Economy:** keep training workers to about 16 on ore plus 3 per extractor for each base, saturate, take the second
  extractor at the right time, add supply when `supplyCap - supply` is below a margin that grows with production,
  and expand when the main mines out or (Hard) at a set army size.
* **Build order:** a per-faction opening list (supply, production, extractor, tech, ...), then a rules loop that keeps
  production busy, adds production structures as income allows, researches upgrades, and builds a tower near each base.
* **Army:** a per-faction target mix (for example Forge: riflemen, grenadiers, walkers, hawks) adjusted against the
  enemy's air and armour share. The army gathers at a rally point in front of the base and attacks the nearest
  enemy base once its strength passes a threshold. That threshold grows with difficulty for Easy (attacks late and
  small), and Hard attacks earlier and keeps reinforcing. It retreats when it loses badly, and pulls defenders back
  when its own structures are attacked.
* **Difficulty:** Easy thinks every 1.5 s, caps workers lower, has a slower build order and never expands. Normal
  thinks every 0.5 s. Hard thinks every 0.5 s, focuses fire, expands, and gets no resource bonus (it plays better,
  not by cheating).

## 3. Networking (`src/server/rooms.js`, `server.js`, `client/session.js`)

`rooms.js` holds a transport-agnostic `RoomHub` (connections are opaque keys, output goes through
`send(conn, msg)`), the same pattern as chess `room-core.js`. That makes it testable without sockets. `server.js`
binds it to `ws`.

Client to server (anything malformed gets an `error` reply or is ignored; nothing but `hello`, `list` and `ping`
works before `hello`):

| message | effect |
|---|---|
| `{t:'hello', name, token?}` | reply `{t:'welcome', token, room}`. `name` is trimmed to 24 characters. A token the server knows rebinds that player (`room` is then its room id, else `null`): in a running game the seat comes back, followed by `room` and `history`. An unknown token gets a fresh one. If the token is live on another connection, that one gets `error` `replaced` and loses it |
| `{t:'list'}` | `{t:'rooms', rooms:[{id, name, map, seats, humans, open, state}]}`: public rooms still in the lobby (`seats` = seat count, `humans` = human seats, `open` = open seats) |
| `{t:'create', map, public, name?}` | creates a room (leaving any current one); the creator is its host in seat 0. `public` must be `true` to be listed. `name` (at most 32 characters) defaults to "Alice's game" for a player named Alice |
| `{t:'join', room}` | room id, case-insensitive. Lobby: takes the first open seat, or watches if none is free. Running or finished game: watches, and gets `history`. Joining the room you are in resends `room` (and `history`) |
| `{t:'seat', seat, kind?, ai?, faction?, team?, color?}` | lobby only, `seat` = lobby seat index. Host: any seat; `kind` is `open`, `closed` or `ai` (a human moved out keeps watching; not the host's own seat); `ai` is `easy`, `normal` (default) or `hard`, for a computer seat. Everyone: `faction`, `team` and `color` of their own seat (the host also of every seat). `faction` in `FACTION_IDS`, `team` an integer 0..7, `color` from `COLORS` and not used by another filled seat. Any invalid field rejects the whole message |
| `{t:'map', map}` | host, lobby: changes the map and resizes the seats to its player count (new seats are open; humans in removed seats move to an open seat that remains, or watch) |
| `{t:'start'}` | host, lobby; needs at least 2 filled seats (human or AI) and at least 2 distinct teams |
| `{t:'cmd', c}` | seated players of a running game: queued for the next turn as `[simSeat, c]`. `c` is an object with a string `t` (not `ai`), at most 2 KB as JSON; at most 30 per second per connection (token bucket) |
| `{t:'hash', n, h}` | desync check: `n` = a turn already closed, `h` = number or string. Only seated players are compared |
| `{t:'chat', text}` | relayed to the room, trimmed to 200 characters; about 1 per second (burst of 5) |
| `{t:'over'}` | a seated player's client saw the game end. Once every connected seated human has sent it, the clock stops and the room is `finished` |
| `{t:'leave'}` | leaves the room; in a running game a computer player takes the seat at once |
| `{t:'ping'}` | `{t:'pong'}` |

Server to client:

| message | when |
|---|---|
| `{t:'welcome', token, room}` | reply to `hello`; keep `token` (e.g. in `sessionStorage`) to rejoin |
| `{t:'rooms', rooms}` | reply to `list` |
| `{t:'room', room:{id, name, host, map, public, state, seats, spectators}}` | on every change of the room, to every member. `host` = lobby seat index of the host, `state` = `lobby`, `running` or `finished`, `seats` = `[{kind:'open'\|'closed'\|'human'\|'ai', name, faction, team, color, ai: null\|level, connected? (humans), you? (your seat)}]`, `spectators` = names |
| `{t:'start', setup, seat, turnMs:100, ticksPerTurn:2}` | to every member when the host starts. `setup = {seed, map, players:[{name, faction, team, color, ai}]}` lists the filled seats in lobby order (open and closed seats are dropped), so `seat` is the index in `setup.players` (the sim seat), `-1` for spectators |
| `{t:'turn', n, c:[[seat, cmd], ...]}` | every 100 ms while running, also when empty. Turns are numbered from 0. `seat` is the sim seat stamped by the server, `-1` for system commands such as `{t:'ai', seat, level:'normal'}` |
| `{t:'history', setup, seat, turns:[[n, c], ...], n, turnMs, ticksPerTurn}` | on rejoin and to late spectators: only the non-empty turns, and `n` = the number of turns closed so far, so the next live `turn` is `n` |
| `{t:'chat', name, seat, text}` | `seat` = sim seat in a game, lobby seat in the lobby, `-1` for a spectator |
| `{t:'desync', n}` | the seated players reported different hashes for turn `n` (sent once per game) |
| `{t:'closed', room, reason}` | the room was removed (`expired` or `empty`) |
| `{t:'error', code, msg, of?}` | `of` = the message type it answers. Codes: `no-hello`, `bad-msg`, `bad-json`, `unknown`, `no-room`, `full`, `too-many-rooms`, `bad-map`, `not-lobby`, `not-allowed`, `bad-seat`, `bad-kind`, `bad-ai`, `bad-faction`, `bad-team`, `bad-color`, `color-taken`, `host-seat`, `too-few`, `one-team`, `not-running`, `not-player`, `bad-cmd`, `rate`, `replaced` |

Lifetimes: a lobby disconnect frees the seat at once (the host passes to another seated human, else a spectator
takes the seat, else the room is deleted). A disconnect in a running game keeps the seat for 120 s (a `hello` with
the same token rebinds it and receives `history`); after that, or at once on `leave`, the server queues
`[-1, {t:'ai', seat, level:'normal'}]` and the seat becomes a computer player for good (the old token then no
longer rejoins). A room is removed when no human has been connected for 120 s, 5 minutes after it finished, or
2 hours after it started. Limits: 30 rooms, 4 seats and 8 spectators per room, 8 KB per WebSocket message, 60
messages per second per connection; the server pings every 30 s and drops dead sockets.

## 4. Client

* **Renderer** (`render.js` orchestrates the frame; art lives in three modules). Canvas 2D, top-down, light from
  the top-left. All art is procedural and original (no image assets). The machine it was tuned on has no GPU, so
  everything costly is pre-rendered and blitted:
  * `terrain.js` (+ `terrain-*.js`): per-theme baked ground materials blended by height, distance fields that give
    rock its rounded outline, raised plateaus with lit tops and shaded south and east walls, water and lava with
    depth and shorelines. Built per 32-tile chunk, cached; chunks not yet seen are built in idle time, nearest the
    camera first. To hide tiling, the ground is cut into warped 10-tile cells that each read the baked textures at
    their own hashed offset (half of them mirrored on the diagonal, which keeps the light direction), and stains,
    craters, tracks and stones are placed by world-position hash. Concrete pads (industrial map) are laid out in
    world space: poured sections with their own orientation, slab size, age and tone; slabs crack, stain, break or
    go missing by hash. `drawTerrainAnim` adds cheap water glints and lava loops.
  * `art.js` (+ `art-*.js`): units, structures, resources and HUD icons. Lit models are pre-rendered into an LRU
    sprite cache (key: type, colour, one of 32 facings, animation frame, zoom step), capped at 80 MB, with a 3 ms
    per-frame drawing budget and idle-time fill (the renderer starts each frame's budget with `newFrame()`). A look
    missing on a busy frame falls back to a cached nearby facing, then to the same look at another zoom step, and
    only then to a plain disc; each player's units are pre-warmed in idle time whenever the zoom step changes.
    Structures fill their footprint exactly and have construction styles per faction (scaffold, cocoon, warp-in),
    damage looks and live parts. At far zoom (under 26 px per tile) units are drawn up to 1.35x larger
    (`unitBoost`, also used for picking), sit on team-coloured discs, and health bars slim down.
  * `fx.js` (+ `fx-sprites.js`): effects from `game.events` (tracers, shells, acid, beams, arcs, shield ripples,
    faction-specific deaths, rings, click markers), decals, and damage looks that grow as hp falls (smoke under
    60%, fire under 35%: layered flame sprites under wind-blown smoke for Forge, wounds, ichor drips and vapour for
    Thornkin, failing shield arcs and sparks for Lumen; crippled vehicles smoke too).
    Sprites are cached per colour, and particles move as a function of age. Particle counts are capped and scale
    down with load, zoom and the measured frame time (`perfQ`, set by `play.js`).
  Everything animates on `play.js`'s animation clock (`view.now`), which stands still while the game is paused, so
  a pause freezes the whole picture. Positions are interpolated between ticks. Fog is a one-pixel-per-tile canvas with a small blur on its alpha, scaled
  up with smoothing and recomputed about 5 times per second from allied units' sight.
  `#debug` + `window.__rift.gallery(scene)` shows fixed art scenes (units, buildings, battle, base, terrain, far,
  ash, damaged). `npm run shots` screenshots them and prints renderer time.
* **Input** (`input.js`): camera (edge scroll, arrows, middle drag, minimap), box selection, smart right click,
  hotkeys and control groups, structure placement ghost (green or red per tile), and touch gestures.
* **HUD** (`hud.js`): DOM overlay with resources, minimap canvas, selection panel and command card. The command card
  comes from the data (`trains`, `builds`, `research`) with requirement tooltips.
* **Session** (`session.js`): `LocalSession` (single player: speed, pause, one tick per turn) and `NetSession`
  (WebSocket, turn buffer, catch-up, rejoin, hash reports) share one interface: `send(cmd)`, `update(dtMs)` returns
  the interpolation alpha, `game`, `seat`.

## 5. Testing strategy

* Unit tests of the pure simulation (`node --test`), one file per area: data, maps, path, economy, build, combat,
  commands, determinism, ai.
* The AI doubles as the balance harness, as in Horde Gate: headless AI-vs-AI games per faction pair and difficulty,
  with bounds on game length and on who wins.
* Server tests drive `RoomHub` directly plus one spawn of `server.js` over HTTP and WebSocket.
* `scripts/e2e.mjs` drives headless Chrome over the DevTools protocol (same approach as jcode, no extra dependency)
  for a smoke test and screenshots. It is not part of CI.

## 6. Deployment

`games/rift` is a jgame package: port 3103, `deploy/systemd/rift-command.service`, a `deploy/services.txt` line with
`/healthz`, a Caddy `handle_path /rift_command/*`, and a card in `site/index.html`. A push to `main` deploys it
through the existing pipeline (check, swap, health check, rollback).
