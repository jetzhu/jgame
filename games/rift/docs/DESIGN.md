# Rift Command: design

See `REQUIREMENTS.md` for what this design must achieve. The single-player campaign is designed in `CAMPAIGN.md`;
section 5 here summarises how it is built.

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
  setup = { seed, map: mapId, players: [{ name, faction, team, color, ai: null|'easy'|'normal'|'hard' }],
            scenario?,    // campaign battles only (section 5.3); skirmish and online setups never have one
            tech? }       // 'deep': Deep Tier (ADVANCED.md 3.12); absent (anything else): Classic -> game.tech
  // seat i == players[i] == owner id i. Neutral (resources) has owner -1.
applyCommand(game, seat, cmd)   // validates; silently ignores invalid input (never throws)
step(game)                      // advances one tick; game.events holds this tick's events
hashGame(game) -> uint32        // positions, hp, resources, orders, tick
// queries used by AI, HUD and renderer:
entity(game, id), canPlace(game, seat, type, tx, ty), canTrain(game, seat, buildingId, type) -> {ok, why}
```

`game` fields: `tick`, `tech` (`'classic'` or `'deep'`), `map` (the generated map, see 2.3), `players[]` (`ore, flux,
supply, supplyCap, up` (research levels: one key per `UP_KEYS`, `w` and `a` first), `alive, ai, stats, pulseUntil,
pulseReady, pulseHub`), `noPulse` (2.2.2), `ents[]`, `nextId`, `events[]`, `over`, `winner` (team id or -1 for a draw),
and an internal grid and caches.

**Effective types (Deep Tier foundations, ADVANCED.md 3.1).** Every entity carries `e.T`, the type record the sim
reads for its numbers (speed, sight, armour, weapon, shield delay). It is `TYPES[e.t]` until a research item with an
`effect` changes that type for its owner: `refreshTypes(game, seat)` then builds one clone per changed type into
`game.eff[seat]` and points the seat's entities at it. `e.T` and `game.eff` are not enumerable: they are derived from
`e.t` and `players[].up`, so hashes, snapshots and the determinism walk never see them. Helpers: `typeFor(game, seat,
t)`, `speedOf(game, e)`, `armorOf(game, e)` (type armour plus the Armor level for units), `rangeOf(e)`. Classic has no
research with an effect, so every `e.T` is the shared record. New hashed state is mixed in only when it is non-zero
(`mixIf`), and a Deep Tier game mixes one tag, so a Classic game hashes exactly as before.

Other queries for Deep Tier: `trainBlock(game, seat, type)` (Deep Tier types only when `game.tech === 'deep'`; the
per-player `limit` of a type, 1 in games with 5+ players, counting alive units, their other form and queued ones;
`''` when allowed), `canResearch(game, seat, building, up)` (the research structure, faction, Deep Tier, tier-3 and
`req` checks; the rules past the structure, money and queue are `researchBlock(game, seat, up)`, which the card's
locked research reads, so the reason shown is the sim's own), and `castBlock(game, seat, e, ability, x, y)` in `abilities.js` (why a cast is refused; a skeleton
until abilities exist in M4). All of them are on `game.api` too.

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
| `salvage` | `id, on?` | `on: true` starts, `on: false` stops salvaging one of your finished structures; without `on` it toggles (2.2.1) |
| `pulse` | `id` | Rift Pulse from your finished main base `id`: 5000 ore, shows every enemy position to your team as a plain dot for 10 s, 30 s cooldown (2.2.2) |
| `rally` | `ids, x, y, target?` | rally point for production structures |
| `cast` | `ids, ab, x, y, q?` (the form switch: `ids, ab: 'mode', dir?, q?`, M5; a self power, Shed Thorns or Flare: `ids, ab, q?`, M7: every named unit that has it and passes `castBlock` gets the order `{k:'cast', ab}` and casts where it stands) | Deep Tier M4 (`ADVANCED.md` 3.4-3.6; `src/sim/abilities.js`): an aimed spell (`ABILITIES[ab].kind === 'point'`; an unknown id or one that is not an own key, `Object.hasOwn`, is ignored). A smart cast: of the named own units that have the ability, hold no pending cast of it and pass `castBlock` (Deep Tier, energy, cooldown, a point), the one nearest the point (ties: lowest id) gets the order `{k:'cast', ab, x, y}` (order code 9); none: the first refusal as an `err` ("Already casting" when every caster already holds that cast; "Too many orders" for a full queue). One command per press, so two presses in one turn pick two casters. The order walks into range (as attack does; "Out of range" if the path gives up), re-checks `castBlock` every tick, winds up `A.cast` ticks (`e.castAt`; the order that started it carries `w`, and a wind-up no order of its own started, left by an order list cleared elsewhere, is dropped), checks the range again (with `CAST_SLACK`, half a tile, for a push; further out it walks back in and winds up again, unpaid), then pays the energy, sets the cooldown, applies the effect to every unit in the area (edge distance, id order) and posts `{k:'cast', ab, id, owner, x, y, tx, ty, r}`. `q` queues it (in front of a trailing endless order, Hold, Patrol, Guard or Gather, which would never let it run: the caster casts and then goes on with it); stop, hold and a new order cancel the wind-up. Automatic abilities (Weld, Refrain) and auras (Sapflow) run inside `updateUnit` every 10 ticks (staggered by id) and post `{k:'heal', ab, id, tid, owner, x, y, tx, ty, n}` |
| `patrol` | `ids, x, y, q?, add?` | automation phase A1 (`AUTOMATION.md` 2, 8.1; `src/sim/auto.js`): a new route from the group's centre (snapped to the nearest walkable tile centre) to the point; `add: 1` appends the point to the seat's open route (the one its last accepted new route made; none after a refused one) for the named units patrolling it last (up to 8 points, copy-on-write when the route is shared); the group waits at each point for every member walking the route (at most 4 s for one that makes no progress, 30 s in all); `q` places it after the finite queued orders (it replaces a trailing endless order). Refused with an `err` over the seat's point budget (`clamp(floor(cacheMax / (2 x seats)), 6, 16)` distinct tiles), over 8 points and in a battle with `scenario.noAuto` (the tutorial). Order code 10; the route records are `players[s].routes[gid] = {pts, i, n, ft, fx, fy, lg, na, fa, wt, live}` (and `players[s].open`), hashed only while they exist. A computer taking over the seat (`ai`) ends its patrols and guards |
| `guard` | `ids, target, q?` | A1: follow an own or allied unit (within 3 tiles) or stand around a structure (its sight), fight what comes within the leash and answer attackers of the ward (within the post or the guard's sight + 2 tiles while the ward was hit in the last 2 s); a guard behind a moving ward heads for the ward's own goal; Forge Engineers repair it. Refused under `noAuto`. Order code 11 |
| `auto` | `ids, lv`, `ids, take: 1` or `ids, surplus` | automation phase A2 (`AUTOMATION.md` 5, 8.1; `src/sim/gov.js`): Base Autonomy on your main buildings (finished or being built), `lv` the target level (0 Off, 1 Upkeep, 2 Defend from phase A3, 3 Full from phase A4); `surplus` (A4) the Surplus state of the named bases on Full (0 Keep, 1 Reinforce, 2 Attack waves; an integer, the target state; refused with an `err` below the Full setting or when none of them is on Full). Refused with an `err` under `scenario.noAuto` or `noGov`, above the game's `setup.auto` setting, while salvaging, beyond 6 bases on Upkeep and beyond 3 on Defend or Full (each limit counts only the target level: a 7th hub may go straight to Defend beside 6 on Upkeep, and lowering a Defend base needs a free Upkeep place). Upkeep keeps up to 22 workers at the base (2 per ore node, at most 16, plus 3 per crewed extractor), trains them when short (one at a time, only with the building's queue empty and a supply reserve of `max(4, ceil(cap / 10))` kept free), builds an extractor on each free vent in the hub's sight once 6 ore workers per extractor mine there, and a supply structure in the base area when free supply is short. Switching on adopts the workers working the base's resources (or idle in its area); `take: 1` moves the spare workers of other bases (above 2 per node) to it (refused under the setting Off, like `rooms.js`; the moved workers belong to the target only if it is governed). A base's resources are the ore nodes and vents in its sight nearer it than any other finished main building, recomputed whenever one finishes or dies; workers above its target go only to another base below its target. **Defend** (A3) adds, paid from the base funds (ore and flux): one producer (Barracks, Spawning Den, Sanctum), one tower and a second once enemies were seen in the base area (at once while the producer can train only close-combat units, i.e. Thornkin Skitters), all inside the base area (both corners in the hub's sight), facing the nearest enemy structure (else unit) the team has seen, or the map centre, and a garrison of up to 12 supply trained at that producer, one at a time with its queue empty (your queue there goes first and its units are yours); with no room for a tower the garrison still grows to 12 (status `nospott`). Switching on at Defend (or raising to it) adopts your own untagged producer (one) and towers (two) standing in the base area and your idle armed units there up to 12 supply (`on` carries `ab`, `au`). The garrison guards the hub (the guard order); its units able to hit a seen enemy within the area plus 6 tiles sortie against it only while the garrison's power is at least twice the seen threat's (otherwise they fight at home); it falls back to the hub while its power with its towers' (250 each) is below 1.2 times the seen threat's, ignores seen enemies none of its units or towers can hit, and walks home beyond the area plus 10; a Forge base keeps one Engineer on guard (repairs). Its unit mix comes from `ai.js` `mixWeights` over the enemies the seat's team has seen (`players[s].seen = {at, units, mem, bld}`, its whole-map part refreshed every 100 ticks with `vision.js`'s rules; not hashed, rebuilt the same way on every client; threats near the base are checked at each think against the team's sight of that tick), so it never reacts to anything hidden in the fog. Lowering to Upkeep drops its defence builds and hands the garrison (idle), producer and towers to you (event `m:'lower'`). Governor commands use source `'gov'`, never untag and never post `err`. State: `b.gov = {lv, ore, flux, sent, sentF, got, gotF, spent, spentF, res, vents, byYou, tq, adopt, wk, wt, nx, st, sa, sb, sx, gs, gt, thr, hit, pq, rng, mem, at, mt, kp, kpF, ab, au}` (`rng` and `mem` only at Defend; `rng.s` is hashed), `players[s].govs` (sorted hub ids), `u.gov` (the hub id) on what the base trained, adopted or placed, `o.gov` on its build orders; hashed only while set. Events `{k:'gov', m:'on'\|'lower'\|'lost'\|'mined'\|'attack'\|'error'\|'take'\|'wave'\|'reinf', ...}` (`on` at Defend also carries `lv, tp, tt, tg, ab, au`, at Full also `tl`; `wave` carries `n, tt`, `reinf` `n`); `built`, `placed`, `trained` of the base carry `gov`. **Full** (A4, preset `gov3`, layers `'full'` in `ai.js`): everything Defend does, and, one step per think after the economy's first 12 workers: the first producer, the first tower at 6 supply, the faction's lab if the seat has none (any of yours anywhere counts: never a second), the tech producer (Foundry, Bone Pit, Resonator) if the seat has none, the base can pay it without saving and the mix wants one of its units, the army up to 40 supply at every idle producer of the base (Normal's mix rules over the seen enemy mix; casters and utility units where they have work, as Normal trains them), more producers up to 3 while all are busy (the one whose units the mix wants most per producer; a tech producer only while the seat has none; the last of the 3 places is the tech producer's while the seat has none and the mix wants its units, A4 review), the second tower once enemies came into the area, and research (Weapons, Armor I-II and the Deep Tier research for the unit types it fields) at any idle lab of the seat from base funds once its army has 8 supply, one item at a time (`lab.res.gov` names the base for the research button). A supply structure goes inside the area, or up to 3 tiles beyond it when the area is full (`ai.js` placement). Never a main building, a tier-3 structure or a capital. Its first 12 supply at home (lowest ids) are the garrison (Defend's controller; a Jackrig is never sent on guard, it anchors on its own); the rest is the surplus: **Keep** holds it at home, **Reinforce** hands units not fighting (never a Jackrig) to you (at least 2 supply together, while the base is not attacked) and attack-moves them to your main rally (`mainRally`: the rally of your first producer not on Autonomy, else 9 tiles from your main base towards the map centre), **Attack waves** sends the surplus (no Jackrig) at 16 supply to the nearest enemy main building in `pl.seen.bld`, re-targets the next seen one when it is seen destroyed, brings the wave home (guard on the hub) when none is left, below a third of its power, or when it came no closer to its target in 90 s (and is not within 12 tiles of it), then waits 30 s. A mined-out base still runs its garrison, its Surplus and its waves (it spends nothing more). Funds up to 1,000 ore and 600 flux (100 ore and one replacement's flux once complete). Full state adds `sp` (Surplus), `pqs` (its producers with an item of its own), `as` (army supply), `ss` (surplus supply), `wv` ({ids, t, tt, x, y, p0, bd, bt}), `wc` (the next wave's earliest tick), `rs`, `rn`, `rt`; `sp`, the wave's size and `wc` are hashed with `mixIf`, each with its own tag (only when set). The `research` event of an item a Full base started carries `gov`. Lowering Full to Defend keeps one basic producer, two towers and a 12-supply garrison in the area, hands you the rest (units away keep their orders), frees research it started at your labs, gives Full's queued item at the kept producer to the garrison (`pq`) and resets the Surplus; `players[s].stats.auto = {hubs, peak, ticks, patrol, guard}` (the end screen's line, not hashed) |
| `fund` | `ids, ore, flux` | A2: moves free money (the bank less every base's funds and the seat's walking builds) into the funds of the named governed hubs, split evenly (remainder to the lowest id), each up to its cap (Upkeep 300 ore, 0 flux; Defend 600 ore, 300 flux; 100 ore, and at Defend the flux of one replacement for its dearest garrison unit, while the base has nothing to buy; 0 once mined out). Funds are earmarks inside the shared bank: only resources delivered at that base and `fund` fill them, income above the cap stays free ("To your bank"), every read clamps them to the bank in `govs` order (`clampLedgers`), and the base spends only `min(funds, bank - your walking builds - lower-id funds)`, so your own orders come first. `err` when nothing could move |
| `pref` | `k, on` | A2: an automation setting of the seat as its target state, `k` = `'work'` (Back to work: a worker returns to its last node after finishing a build, Forge, or starting a warp-in, Lumen, if a drop-off is within 12 tiles) or `'repair'` (Idle Engineers repair: an idle Forge Engineer repairs within 6 tiles). `players[s].prefs` bit field, hashed only when not 0. Refused under `noAuto`. Both settings rest while a computer plays the seat (`pl.ai`). The client sends it only when the stored setting differs from the seat's state |
| `surrender` | | the seat loses and its structures are destroyed |
| `ai` | `seat, level, hold?` | system only (seat -1): a computer player takes over that seat (ignored if one already plays it); event `aiTakeover` with `hold: true` when the server only covers the seat for a dropped player (section 3) |
| `human` | `seat` | system only: the computer player of that seat lets go (`ai = null`; units keep their orders), event `aiRelease`. Sent by the server when the owner of a covered seat is back |
| `spawn` | `seat, type, n, tx, ty, amove?` | system only: `n` (1 to 24) units of the seat's faction appear near the tile, optionally with an attack-move to `amove: [tx, ty]` |
| `grant` | `seat, ore?, flux?` | system only: adds resources (0 to 5000 each) |

#### 2.2.1 Salvage

`salvage` is an ordinary player command (not a system command), so it works online like any other. The faction
names it: Forge Union **Dismantle**, Thornkin **Reabsorb**, Lumen Accord **Recall** (`FACTIONS[f].salvage`).

- Only a finished structure of your own. `salvageBlock(game, seat, b)` gives the reason it cannot start: unfinished
  ("Finish or cancel the construction first"), or no other structure of yours (finished or not) that is not itself
  being salvaged ("Cannot salvage your last structure"). Defeat comes with no structures, so salvage never ends a
  player: when a countdown ends and the structure is the seat's last one, it stops instead (an `err` event).
- Starting it first refunds everything queued and the research in progress in full (as `cancel` would, item by
  item), then sets `e.salv = SALVAGE_TIME` (`sec(5)`). The countdown runs in `updateBuilding`; while it runs the
  structure keeps blocking ground, can be attacked, keeps providing supply and drop-off, towers keep firing, and it
  cannot train or research (`canTrain`/`canResearch` say "Dismantle in progress"). `on: false` stops it (`salv = 0`);
  a command that asks for the state the structure is already in does nothing. Without `on` the command toggles, but
  the client always sends `on`: online two presses of Stop can land in one turn, and two toggles would stop and then
  restart the countdown.
- At 0 the structure is removed (`cancelled`, so no `death` event and no loss in the stats) and refunds
  `SALVAGE_PCT` (50) % of its ore and flux cost, rounded down (`salvageRefund(b)`); a Thornkin structure also gives its
  Grub back, spawned as `cancel` does. The owner's supply cap is recomputed on that tick (not at the next
  20-tick recount), so a stale cap never lets the player queue over the real one. Destroyed during the countdown:
  no refund.
- Structures the player did not pay for refund nothing (no ore, flux or Grub): the start hub and every structure of a
  campaign kit's `pre` list carry `free: true` from `createGame`, so salvage is no way to farm a battle's free base.
- Units already built stay when a supply structure or hub goes, even over the new cap.
- Events: `salvage {id, t, owner, x, y, on}` when it starts or stops, `salvaged {id, t, owner, x, y, ore, flux}` at
  the end. `hashGame` mixes `salv` in only while it is non-zero, so every recorded hash of a game without salvage is
  unchanged. Computer players never salvage.
- The client (`card.js` `salvagePlan`) turns a selection into one command per structure: every selected finished
  structure that may go, keeping one of yours (main bases are kept first), or Stop when all of them are already
  being salvaged. The button (slot 13, key **X**) takes two presses on every input, and the first says what you get
  and lose ("Dismantle Habitat in 5 s: +50 ore. Supply cap 35 -> 25", "You lose your last main base ..."). The
  armed state belongs to the structures it was armed for: selecting others disarms it, so a single press never
  salvages a structure whose cost was not shown. The confirming press replaces the "press again" message with
  "Dismantling Habitat: 5 s".

**Client-only wall checks** (`src/client/wallin.js`, never in the simulation). Both are 4-neighbour floods over the
simulation's walkable grid (units move between 8 neighbours without cutting corners, which connects the same tiles).
They use the pather's grid, where every structure blocks, so they speak for the army: workers walk through their own
structures (2.6) and always get out, so neither check counts them.
- *Wall-in warning while placing:* a structure would cut the main base off when the flood from the walkable tiles
  around the seat's main hub (its hub nearest its start) reaches at least one of the other start locations or the map
  centre (each taken as its nearest walkable tile) without the structure, and none of them with its footprint
  blocked. Closing one of several ways out, or a base that is already closed, gives no warning. The flood without
  the ghost is cached per grid version (`P.ver`) and the ghost's flood runs only when its tile changes (about 1.3 ms
  per check on the 160×160 Cinder Saltire, measured in Node). The ghost turns orange with "This blocks your base
  exit", the first click or ✓ there is refused with that message, and a second one on the same spot builds anyway.
- *Walled-in tip:* when the player orders own non-worker ground units (`move`, `attack`, `smart` with a point) and
  some of them cannot reach the target on the grid as it is but could with the player's own structures removed, the
  HUD says once per game "Your base is walled in. Select a structure and use Salvage." (two floods from the target,
  at most every 400 ms).

`data.js` exports `SYSTEM_CMDS = ['ai', 'human', 'spawn', 'grant']`. `applyCommand` accepts them only from seat −1, and
`rooms.js` rejects any client command whose `t` is in that list. Only the tutorial sends `spawn` and `grant`; only the
server sends `ai` and `human`.

#### 2.2.2 Rift Pulse

A main-base ability to finish a base-vs-base game when an opponent has lost its main structures and hides scattered
units and structures. `pulse` is an ordinary player command (not a system command), so it works online unchanged.

- `data.js` `PULSE = { ore: 5000, flux: 0, duration: sec(10), cooldown: sec(30) }`. Any player's finished main base
  (`FACTIONS[f].hub`: Command Yard, Hive Heart, Beacon) may cast it, in skirmish, online and campaign battles. A
  scenario with `noPulse: true` turns it off (`game.noPulse`); the tutorial sets it, other campaign battles do not,
  and online setups never carry a scenario.
- `pulseBlock(game, seat, b)` gives the reason it cannot be cast, in this order, or `''`: "Rift Pulse is not available
  in this battle", "Only your main base can pulse" (not an own hub), "Finish the main base first", the salvage verb
  "... in progress" (a hub being salvaged), "Rift Pulse active: N s left", "Rift Pulse ready in N s", "Not enough ore
  (5000)". A refused command is an `err` event to its seat and spends nothing. The card button shows the same reason
  while locked; a cast refused by the simulation (a second P P online before the first turn lands, or ore spent in
  the same tick) reaches the player through that `err` (the sessions keep the events of the commands they apply,
  which `step()` would otherwise clear, and the HUD shows an `err` to its own seat).
- A cast takes the cost once and sets two integers on the player: `pulseUntil = tick + duration` and
  `pulseReady = tick + cooldown` (`pulseHub` records the hub). Both start at 0; `hashGame` mixes them in only once
  `pulseReady` is set, so every recorded hash of a game without a pulse is unchanged.
- Event `pulse {owner, x, y}` (the hub's position) on the cast. `step()` clears `game.events` before it runs, so
  the event is pushed by the step of the cast's tick (a player whose `pulseReady - cooldown` is the current tick),
  which is the event list clients collect.
- **Display only.** The pulse gives no vision: sight, fog, targeting and auto-acquire are untouched (a test plays the
  same fight with and without a pulse and compares every unit). `pulseActiveFor(game, seat)` gives the ticks left of
  the longest pulse of the seat's team (0: none). `pulseDots(game, seat, out)` writes the positions of every living
  entity of a player on another team (units and structures, sites too, not resources, not units inside an extractor)
  as a flat `[x0, y0, x1, y1, ...]` into a reused array while one is active, and nothing else: no type, size, owner
  or kind leaves it. Allies of the caster see the same dots.
- Client: the hub card shows **Rift Pulse** in slot 12 (key **P**, free on every hub card and globally; an original
  procedural icon, `art.js` `actionIconURL('pulse')`), with its cost. It takes two presses on every input like
  Salvage ("Press P again to pulse for 5000 ore"; armed for that hub, so selecting another hub asks again), and is locked with the `pulseBlock` reason when the ore is short
  or the pulse is active or cooling down. No button where `noPulse` is set. While a pulse of the local team is active,
  the minimap draws every position as the same near-white dot with a dark rim over the units and the fog, and the
  map draws the same small pulsing marker only where the team cannot see (where it sees, the real thing is drawn);
  both in two canvas paths per frame (`renderer.pulseStat = {mini, map}` counts them for the browser test). The
  cast shows three pale rings racing out of the hub where it is in sight, the caster's team hears a sonar sweep; the
  caster reads "Rift Pulse: enemy positions revealed for 10 s" and its allies "<caster>'s Rift Pulse: enemy positions
  revealed for 10 s"; every enemy of the caster reads "An enemy Rift Pulse
  revealed your positions" (no place given); spectators see everything already and get a neutral line.
- Computer players never cast it: they do not use fog of war, so a pulse would tell them nothing.

### 2.3 Maps (`maps.js`)

Maps are generated in code from a small description: size, symmetry, start points, and rock and water blobs drawn
for the first player's region, then copied once per symmetry element. `sym 2` is the half turn (2 players), `sym 4`
the four 90-degree turns (4 players), and `sym 8` the whole symmetry group of the square (8 players): the four turns,
each with and without a mirror across the diagonal x = y. A base's back direction turns with it (+2 per 90 degrees;
the mirror maps d to 14 − d) and a mirrored base gets the mirror image of its resource layout, so every start is an
exact image of every other. In a sym 8 map a base on a mirror line is placed once per spot (4 copies) and must face
along the line; the main may not sit on one. The 8 starts are listed clockwise, start i + 4 opposite start i, and
the descriptions put team-mates in starts 2i and 2i + 1. The result is `{ id, name, w, h, tiles:
Uint8Array (0 = ground, 1 = rock, 2 = water/void: blocks ground units but not air), starts: [{x, y}], bases: [{x, y,
ore: [...], vents: [...]}] }`. Every base gets 8 ore nodes (1×1 tile, 1500 ore, the 2 nearest "rich" ones hold 900)
in an arc and 2 flux vents (2×2 tiles, 2000 flux). Maps:

* `duel` *Ember Basin*, 64×64, 2 players, a quick game with one expansion each.
* `crossing` *Ashen Crossing*, 96×96, 2 players, mains, naturals and a contested middle.
* `winds` *Four Winds*, 128×128, 4 players in the corners, with naturals and a centre plateau ringed by rocks.
* `meres` *Lantern Meres*, 144×144, 8 players on home islands in a lake country; each main has a neck to its
  natural, valley partners share an island base and a corner isle, and every causeway meets on a central plaza.
* `sluice` *The Sluiceworks*, 144×144, 8 players on raised yards around a moated island; a ramp guards each main and
  its pocket natural, canals cut the map into four corners with one bridge each, and four bridges lead to the
  island bases.
* `saltire` *Cinder Saltire*, 160×160, 8 players in four pairs, each pair sharing a plateau on one edge; a cross of
  lava runs from the corners to a molten lake, and each front has one wide ford with a base in it. It is a pairs map
  (2v2v2v2 or 4v4, or a free-for-all of up to 4, one per plateau): plateau-mates start 27 path tiles apart with open
  ground between them, so a free-for-all of 5 or more puts rivals side by side; the blurb and README say so.
* `floes` *Basalt Floes*, 160×160, 8 players, made for free-for-all: molten seams (lava, 4 tiles wide) on the lines
  34, 66, 94 and 126 cut the field into a 5×5 grid of plates joined by bridges. No natural is private: each main
  plate bridges to a corner plate and an edge plate (each shared with one neighbour, 39 and 29 path tiles away) and
  to an inner diagonal plate (36); the inner axis plates lead to the open centre around a lava pool. Every
  expansion sits on a mirror line. Basalt spires stand where plates meet, and small outcrops on the seam banks
  break up the straight edges.
* `folds` *Heather Folds*, 136×136 (the smallest 8-player map), 8 players in four pairs, each at the mouth of a
  corner fold with a natural each behind them (26 path tiles) and a shared forward base on the diagonal in front
  (30). Rock ridges from the edge midlines part the folds, with a 4-tile path along each edge; the fronts meet at
  the ridge ends (a border base each, shared with the next pair) and around the central tarn. Every route between
  two pairs is 3-4 tiles wide at its narrowest, as tight as the causeways of Lantern Meres: past each border base
  the lanes run between the ridge end and the base's ore line, between its vent and a rock, and between that rock
  and the tarn, and no 5×5 block gets from one pair's fold to the next or to the centre. A pairs map: team-mates
  start 31 path tiles apart, so a free-for-all suits 4 or fewer, and in a 4-seat game (`startOrder` [0, 2, 4, 6])
  every fold holds one player, so a 2v2 there puts team-mates in neighbouring folds (78 path tiles apart).
* `wardstone` *Wardstone Ring*, 160×160, 8 players in walled valleys around a ring of standing stone (radius 44.5
  to 49.5). Each valley holds a main and its natural (23 path tiles) and opens on the basin through one gate (about
  5 tiles) and on a corner pocket, shared with one neighbour, through a pass of about 8 tiles; neighbours are 79
  path tiles apart although the nearer one is 38 tiles away in a straight line. The basin holds eight bases (43 to
  44 path tiles from the nearest mains) around a small tarn; pairs 2i, 2i + 1 share a closed zone (two valleys and
  their pocket). Theme `crossing` (grey stone on ash).

The 8-player maps stay at 160×160 or smaller: terrain chunks are 32 tiles and every chunk canvas is full size, so
any size up to 160 needs 25 chunk canvases (about 59 MB) while 168 would need 36 (about 85 MB).

When a game has fewer seats than the map has starts, `startOrder` in `game.js` picks the starts: on 4-start maps
2 seats take opposite corners and 3 seats take three corners; on 8-start maps 2 seats are opposite ([0, 4]), 3 take
[0, 2, 4], 4 take one start per quarter ([0, 2, 4, 6]), 5 take [0, 2, 4, 5, 6], 6 take three whole pairs and 7 all
but one start. Seat i gets the i-th start of the list.

Seven more maps were made as campaign battlefields and are offered in skirmish and online play too: `kettle`
*Kettle Yard* (the tutorial), `drift` *Tallow Drift*, `ford` *Pale Ford* (64×64, 2 players), `rim` *Crater Rim*,
`yard` *Muster Yard* (96×96, 4 players), `verge` *Glass Verge* (96×96, 2 players) and `throat` *The Throat*
(128×128, 4 players). Every description names a `theme` (`duel` volcanic, `crossing` industrial, `winds`
savanna, `crown` basalt with gold-rimmed ledges and violet flux), copied to `map.theme` and `MAP_INFO[id].theme`; the
renderer and the map thumbnails pick their look by theme, not by map id (the baked materials are cached per theme
name).

**Campaign-only maps** (`campaign: true` in the description) are built, loaded and hashed like every map but left out
of `MAP_IDS` and `MAP_INFO`, so the menus never list them and `rooms.js` (which accepts only `MAP_INFO` ids) rejects
them; `CAMPAIGN_MAP_IDS` lists them and `mapInfo(id)` describes any map. The one so far is `crown` *The Blind Crown*
(Chapter 2's finale, C5), 128×128, 4 players in the corners: the Sink's plaza in the middle (ground, radius 18.5,
room for the 4×4 Governor at the centre) inside a ring of black rock (radius 23) with one gate on each axis, between
each pair of neighbouring starts; a basalt spire on each main's diagonal toward the plaza, two edge bases per main
(about 300 path sub-tiles away), small lava pools and outcrops. `maps.test.js` checks it like every map plus its own
shape (four gates, the plaza, the spires, equal distances to the Sink). Adding it changed the sim version (the
lockstep hash covers `maps.js`) but no existing map, Classic or Deep Tier hash.

### 2.4 Entities and data (`data.js`)

All game content is data: `FACTIONS` and `TYPES[typeId]`. One entity type record covers units, structures and
resources:

```js
{ id, name, faction, kind: 'unit'|'building'|'resource',
  hp, shields?, armor, sight (tiles), size [w,h] (buildings, tiles), radius (units, sub-tiles), speed (sub-tiles/tick),
  air?, cost {ore, flux}, supply, provides (supply), time (ticks), req: [typeIds], hotkey,
  weapon?: { range (sub-tiles, edge to edge), dmg, cd (ticks), air, ground, bonus: {armored?, light?, structure?: n},
              splash (sub-tiles), up (dmg per weapons level),
              // Deep Tier fields, all 0 / null / false in Classic (ADVANCED.md 3.3):
              min (minimum range, sub-tiles), land (ticks before a delayed hit), nova, novaFull (falloff radii),
              onHit {status, pct, airPct, dur} | null, drain, zone (ZONES id) | null, siege },
  tags: ['light'|'armored', 'bio'|'mech'|'energy', 'worker', 'drop' (drop-off), 'extractor', 'producer'],
  trains: [typeIds], builds: [typeIds] (workers), research: true,
  deep: 0|2|3 (Deep Tier only: tier 2.5 or 3), trainable (false: a deployed form), formCode (a deployed form's fixed
  hash tag, unique among forms, 0 for every other unit), limit (per player, 0 = none),
  support, close (melee-like for the AI), abilities: [ABILITIES ids], energy? {max, start, every (ticks per point)},
  mode {to: typeId, time (ticks), auto (switches by itself), verb (the card's name)} | null (a default key of `u()`,
  so its place in the key order is the same for every unit, M5),
  auto (derived: the ids of its automatic and aura abilities, or null) }
```

A `u()` literal's own keys keep the order they are written in, and that order is the type object's hidden class.
The hot loops (`separate()`, `acquire()`) read `TYPES[e.t]` for every pair of units and stay fast only while they
see at most 4 shapes, which is what the Classic armies have; three casters written in another order made a forced
clash 20-35 % slower. So a new unit lists its fields in the order of its faction's Classic units (hp, shields, cost,
supply, time, speed, radius, regen, sight, tags, req, hotkey, ..., weapon, then the Deep Tier fields), and
`data.test.js` fails when a Deep Tier unit's key order matches no Classic unit of its faction.

**Casters and statuses (Deep Tier M4, `ADVANCED.md` 3.4-3.6, 4.1-4.3).** `ABILITIES[id] = { id, name, kind:
'point'|'auto'|'aura', key, slot, range, radius?, energy?, cast? (wind-up ticks), cd (ticks), effect: {k: 'status'
(s, dur) | 'heal' (hp, tags) | 'mend' (amt) | 'sear' (dmg, dur) | 'shield' (sh, min)}, who, desc }` and `STATUSES`
(Slowed, Braced, Rotted, Seared, Mending: name and entity field). Entity fields, all 0 / null outside Deep Tier:
`en` (energy, +1 every `energy.every` ticks up to `max`), `ready` ({ab: tick} cooldowns), `castAt` (wind-up end),
`slowUntil`/`slowPct`, `braceUntil`, `rotUntil`, `searUntil`, `mendUntil`/`mendAmt`; hashed only while set, so a
Classic game hashes as before. The rules: Braced halves blast damage (a weapon with splash and at least 2 tiles of
range, and Shatter Tone) and slows by 25 % (the strongest slow wins, never stacked); Rotted takes 2 armour (not below
0) and halves healing received (Weld, Mend and Engineer repair, which then works only on even ticks; natural
regeneration is not touched); Seared blocks regeneration, Mend and shield recharge but lets Weld and repair through;
Mend (Sapflow) heals its amount per second while the aura renews it (every 10 ticks, for 12), the strongest wins.
Workers take half from ability damage.
The three support units (`support: true`, `deep: 2`) are the Fitter (Barracks, Armory; Brace and Weld), the Grafter
(Spawning Den, Mutation Pool; Rotsap and Sapflow) and the Cantor (Sanctum, Archive; Shatter Tone and Refrain);
Deep Chorus (Archive, after the Sanctum) raises the Cantor's energy to 200 and its start to 100.

**Siege (Deep Tier M6, `ADVANCED.md` 3.3, 3.6, 3.7, 3.9, 4.1-4.3).** Weapon fields `min` (dead zone, every order
kind: `acquire`, `engage` steps away for 1 s then ends the order, `holdFire`/`outRange`, the patrol and guard scans,
and a deployed form drops an attack inside it), `land` (a delayed hit), `zone` (the zone it plants), `siege` (its
hit Shakes a structure) and `bonus.structure`. A delayed hit (`game.js` `lob`) is pushed to `game.hits` as
`{id, t0, at, owner, type, upw, x, y, r, full, zone, sx, sy}` (`hitN` numbers them) and a `shot` event with `land`
(ticks) and `hid`; at the start of the unit phase (`landHits`, insertion order) each due hit damages the enemy ground
units and structures within `r` of its point (`groundVictims`: edge distance, id order) with the firing type's damage
and bonus plus `up * upw` (worked out per victim then, so a dead shooter still deals it; credit by an `{owner}`
stub), half beyond `full` (0.4 tiles), workers half and without the light bonus, blast damage; siege hits on
structures set `shakeUntil = tick + SHAKE_TIME` (5 s, tag 0x311d; while Shaken `repair()` waits unpaid and the
automatic repair scans skip it); then posts `{k:'land', owner, x, y, r, fx, hid}` and plants its zone. Zones
(`game.zones`, `{id, owner, kind, x, y, r, t0, until, next}`, `ZONES` in `data.js`; at most `ZONE_CAP` 12 per player,
the 13th ends that player's oldest; never block pathing): every `every` ticks (`zoneStep`, creation order) each
collects its victims first, then damages them in id order (no armour for brambles, workers half, structures `sdmg` and
Shaken), slowing units with `applySlow` (strongest wins), so neither the spatial hash nor zone order changes the
result; a zone's life comes from `ZONES` and the owner's research (`zoneLife`, the `{zone, set}` effect of Deep
Roots). `game.hits` and `game.zones` are hashed only while not empty (each hit's point, landing tick, owner, weapon
level, radius and zone flag; each zone's point, end, next tick and owner). A delayed hit is damaged from
`TYPES[type].weapon` when it lands, so `effectProblems` refuses research that changes the damage, bonus or `up` of a
weapon with `land` (the flight time is read when it fires). The Heliostat (`l_helio` / `l_helio_d`, form
code 2, verb Unfold/Fold, never automatic) uses the M5 form switch. Its folded glint has the weapon flag `nobld`
(`canHit`, `formHits`, `ai.js canHitT`, `gov.js hitsT` and the client's `play.js canHit` all read it): it never
targets a structure, so an idle or attack-moving Heliostat never walks up to a tower. An attack order on a
structure is taken through `orderHits` (the unfolded beam can hit it) and runs `formAttack`: walk until the target is
half a tile inside the beam's reach (stepping out of the 4-tile dead zone first, for up to 3 s), then unfold in front
of the attack. An unfolded one given an attack out of its reach packs first and marks the order `fa`, so the folded
walker runs the same `formAttack` instead of closing to the glint's reach (M6 review). A governed base never adopts a
unit whose form switch is manual (`gov.js adopt`). Siege units (`auto.js` `SIEGE`) on patrol and
guard never chase (`siegeFight`): targets within range + 1 tile, fire only in range, walk on otherwise, drop one
inside `min` or beyond range + 1. The computer (`ai.js`): `siegeWeight` (one siege unit once tier 3, up to 3 after
seeing 2 enemy towers or a failed attack, at most 25 % of army supply; Full bases never the Heliostat), `helioMode`
(Normal unfolds when attacking and an enemy structure is in reach, Hard also against units with none within 6 tiles;
only at enemies its seat sees now, since the unfolded reach goes past the folded walker's sight; folds after 3 s with
nothing in reach or at once inside the minimum range), Hard's step back from enemies inside the minimum range and
its siege units' hold 1 tile outside the reach of the enemy towers they outrange (tactics, rule 4b), and Hard's `dodge` (`lv.dodge`: enemy hits and brambles inside its own units' sight, answered
once from age 12 ticks on the next think, half of the units under it (floor), nearest the edge first; never a unit
holding a cast or switching forms, on a move or walking out to heal). Client: `siege.js` (markers dashed for enemy
fire and solid for own, filling as they near impact, drawn after the health bars, with a wider stroke (`markSprite`
bold) at far zoom, below 30 css px per tile and with the touch UI; cached bramble tangles, drawn after the structures
and before the units, the growth drawn from the full-size sprite; both culled to the view; the worker alert),
`fx.js` (`lob`, `pod`, `glint`, `helio`, the `land` burst), `casting.js` (Shaken cracks on structures: a dark split
with a tan rim, thin at any footprint), `render.js` (the dead-zone ring of a selected siege unit). Since M7 a Heliostat
inside a seen, finished enemy tower's reach never unfolds: `helioView` also returns that tower and `helioMode` walks
the walker out of its reach (plus 1.5 tiles) first, to unfold from outside (`siegelab.mjs helio`). Since the M7
completeness pass, a computer that has seen 2 or more standing enemy towers trains its first siege unit ahead of the
line units and builds its tier-3 structure without waiting for the bank, and `build()` takes an `own` key (the tier-3
structure, the pinnacle's producer) that keeps a separate placement-failure timer from the shared `m.pfail`.

**Pinnacles (Deep Tier M7, `ADVANCED.md` 3.11, 4.1-4.3).** One capital unit per faction, tag `capital`, `deep: 3`,
`limit: 2` (1 with 5 or more players, `limitOf`): the Dockbarge `f_dock` (Crane Hall, now a `producer`; air, radius
1.0 tile), the Rootmaw `t_rootmaw` (Bone Pit) and the Gloriole `l_lode` (Skyloom; air). `trainBlock` counts the
seat's alive and queued units of the type when the command is applied, so a third is refused in the same turn.
Abilities (`data.js` `ABILITIES`, `abilities.js`): **Broadside** (point, slot 6, E; range 9, radius 2, 45 s) pushes one
delayed hit with `ab: 'broadside'` (hashed by a flag) and a `shot` event with `land` (2 s), so the marker and Hard's
dodge work as for siege; it lands through `landPower` (`who: 'enemyGroundAll'`: units 40, workers 20, structures 100,
all blast, no Shaken). **Field Dock** (aura, 3 tiles, 3 hp/s to own Forge units tagged `mech`, never a capital).
**Drain** (passive; the weapon field `drain: 30`): `drainHit` heals 30 % of the health damage dealt, none to shields,
none while Seared (`searUntil`), capped at full health. **Shed Thorns** (self, slot 6, E; 2.5 tiles, 0.3 s wind-up,
25 s; also `trigger: 4`: `autoStep` casts it when 4 or more enemy ground units are within its radius, event `auto: 1`,
and never while the player's own Shed Thorns waits in the queue, `pendingCast`):
35 blast damage and Slow 25 % for 3 s. **Covering Light** (aura, 4 tiles, 35 %): only while the Gloriole is settled
(`settle`/`isSettled`: within half a tile of `e.cov = {x, y, at}` for 1 s, and not patrolling; guard settles whenever
the ward stops) and has shields, it stamps `coverUntil`/`coverBy` on own Lumen units in range (not capitals); a
lower-id settled coverer with shields keeps a unit, so cover hands over when one runs out. `applyDamage` takes
`floor(dmg × 35 / 100)` (at most its shields) from the coverer's shields first, after the flags and before the
target's own shields (event `cover`, throttled). **Flare** (self, slot 6, E; 3 tiles, 0.5 s wind-up, 40 s): 30 blast
damage, +30 against light units, workers half, Seared 5 s. Self powers use `castCmd`'s `selfCast` (an order
`{k: 'cast', ab}` with no point; Shift queues it). Capital repair cap (`CAP_REPAIRERS` 2, `CAP_REPAIR_EVERY` 4):
`repair()` lets at most two Engineers (lowest ids first, `game.capRep`) work on a capital per tick, at +1 hp every 4
ticks each (every 8 while Rotted); `auto.js repairScan` skips a capital that already has two. New hashed state:
`coverUntil` (0x311e), `coverBy` (0x311f), `cov` (0x3120), all only when set. Air capitals separate from each other
like other flyers with their radius of 1 tile. The computer (`ai.js`, "pinnacles"): `capWeight` (weight 30 from
`lv.capAt`, Normal 12:00, Hard 11:00, Easy and governors never; one per 30 army supply counting the pinnacle's own
supply, within the limit; the pinnacle goes first in `trainArmy` and the seat builds the pinnacle's producer a
minute ahead if it has none) and `powers` (Broadside at the seen point worth most, Shed Thorns and Flare at seen
enemies within their radius; Normal every 2 s with higher thresholds; never two Broadsides on one spot). A
governed base never trains or adopts a pinnacle (`gov.js`). Client: `art-units.js` models `f_dock`, `t_rootmaw`,
`l_lode` (a settled pose `#s`), `fx.js` (`broadside` shells and booms, `tendril`, the Shed Thorns and Flare bursts,
the `cover` beam), `casting.js` (self-cast wind-up at the caster; the Covering Light ring, faint while not settled),
`render.js` (air pinnacles at 75 % alpha over units), `hud.js` (`coverLine`), `card.js` (slot 6 powers; a self power
sends `{t: 'cast', ab, ids}` at once).

**Lie low and detection (H1, `AUTOMATION.md` 4.2-4.5; `src/sim/veil.js`).** Deep Tier only. `LIE` (from `lieType`):
ground units with a weapon of at least 4 tiles reach, at most 2 supply, no worker, capital, form switch or landing
weapon: Rifleman, Grenadier, Fitter, Spitter, Burrback, Lancer, Cantor. A `hold` command from a player (source
`'you'`, `veilHold`) on such a unit of a seat with no computer starts tracking it (`stillSince`); Hold pressed again
keeps its state. Entity fields (0 on every entity, set only on tracked units, hashed only while `stillSince` or
`unveilUntil` is set: 0x3121-0x3124): `stillSince` (the tick its 5 s quiet started), `veil` (the tick it hid, 0 while
not hidden), `seen` (a bit per seat; a team's seats share each bit, `teamBits`), `unveilUntil` (5 s after it came out
of hiding by firing, casting or a hit, never by moving: the computer's ambush check and the reveal ring).
`veilRelease` (the `human` system command) restarts tracking for units still on the player's Hold alone. `veilStep` (in `updateUnit`, only for tracked units)
drops tracking when the unit has no Hold left, its seat gets a computer, or a non-Hold order comes in front (except a
cast queued in front of Hold, which reveals it while it runs); every 10 ticks, staggered by id, a hit since
`stillSince` restarts the quiet (lazily, from `lastHit`), and after `VEIL.still` (5 s) the unit hides and its `seen`
is rebuilt (`detectedBy`): each enemy entity (not inside) within its detection reach (`detectReach`: the caster's
detector aura 8, a finished tower 9, a finished main building 8, anything else 3; the fog's tile circle) sets its
team's bits. The scan is one 4-tile `forNear` for contact plus a list of the entities that detect farther (finished
towers and main buildings, the casters), made once per tick in id order (`detectors`, not hashed). Firing (`fire`, `veilAct`) reveals at once; moving drops tracking (a separation push is not a
move). `hiddenFrom(t, seat)` = `t.veil && !(t.seen & 1 << seat) && t.lastHit < t.veil` (a hit reveals at once without
a write in the damage path). `hiddenTo(game, t, seat)` adds "t is an enemy of seat" for the commands whose target may
be own or allied (`smart`, `rally`, and `rallyUnit` when a rally followed an enemy that hid since). Targeting checks: `canHit` (so `acquire`, attack orders, patrol and guard), `towerFire`
(current target and scan), the `attack` command (refused) and `smart` (a move instead), `formHits` and the deployed
form's attack (`deployedOrder`: the order ends; no fold-unfold cycle), `pulseDots`, `auto.js
threatened`, the Jackrig's `anchorThreats` (anchor and pack), the Shed Thorns trigger (`autoSelf`), the computer's
`scan` (so `workerDefense` and its threat point), `tactics` (nearby), `seenBySeat` (casts, powers, Heliostat view), and
the governors' `enemiesAt`, `seenRefresh` and `threats`. Splash and area spells are unchanged (they hit hidden units).
Detector auras are passive abilities (`lamp`, `fronds`, `pitch`; effect `detect`, range 8) on the three casters.
**The answer to an ambush** (Normal and Hard; Defend and Full bases, `gov.js`): `ambushAt` finds a unit or structure
of the seat hit within 2 s with an enemy `LIE` unit within 10 tiles that is hidden from the seat or out of hiding for
less than 5 s; `ai.js ambush` / `ambushMark` set `m.amb` (until, `VEIL.react` 3 min), `m.ax`, `m.ay`. While set,
`trainArmy` takes the faction's support caster first (`dtU`, also for a Defend base, which trains no casters
otherwise), `structures` builds a tower at the main base nearest the ambush (and the caster's lab if it is the one
missing requirement), and a governor sets `g.hit` (Defend's second tower). It never reads another team's `seen`
bits; Easy never answers. A game where nothing was ever tracked skips the check (`veilEver`: a derived, unhashed
flag set by the first tracking, rebuilt identically by a replay). A game where nobody lies low writes none of this, so every Classic and every computer-only
Deep Tier hash is unchanged. Client (`src/client/veilview.js` texts and the reveal watch, `veilart.js` cached
sprites): one `seenBy(game, e, seat)` (render, `isVisibleEnt` for picking, hover and range rings, the minimap, the
selection prune, `castAim`, the campaign director's sightings, `veilEvents`: no Weld or Refrain effect from or onto
a hidden enemy, since automatic heals do not reveal); the shimmer (a hidden enemy in a lit tile, its card
on hover or a touch hold, `pickShimmer`), the dashed ring for 2 s (`revealed`), own hidden units at 50 % alpha with
the eye mark, the card lines (`veilLine`, `detectLine`), the Hold tooltip line (`holdTip`, the selection's own
types) and the one-time tip (`rift.veil.v1`, no map point, looked at twice a second from the frame loop). The reveal
watch keeps an id that was hidden last frame even when it moved out (moving sets no field). A right click or tap on a
shimmer sends an attack-move to that point (`commandAt(..., shim)`); one reveal phrase (`REVEAL`) on every text.

**Utility units and form switches (Deep Tier M5, `ADVANCED.md` 3.10, 4.1-4.3).** A unit with two forms is two `TYPES`
entries linked by `mode: { to, time, auto, verb }` (the deployed one has `speed: 0`, `trainable: false`, a
`formCode`, and the same health, shields, cost and supply). The switch is the order `{k: 'mode', dir, w}` (order code
12; `abilities.js` `modeStep`): it starts `e.modeUntil` (hashed, tag 0x311c), stands `time` ticks without moving or
firing, then swaps `e.t` (hashed through `formCode`) and `e.T` (`swapType`) and posts `{k: 'mode', id, t, to | from,
done?}`. `dir` 1 deploys, -1 packs, 0 toggles; an order whose direction is already the unit's form ends at once. A
queued switch (Shift+D, Queue) goes behind the current orders, but in front of an endless one (Hold, Patrol, Guard),
as a queued cast does, so a Holding unit switches and holds again in its new form. A
new order, Stop or Hold ends a switch where it stands. A deployed form behaves like Hold (`game.js`
`deployedOrder`): an idle one fires only within weapon range and never chases or leashes, it pushes and is not
pushed whatever it is doing (`mobility` 0), an attack on a target it can hit in reach fires from where it stands, and every order it cannot carry
out there (move, attack-move, an attack out of reach or on a target only the other form can hit, patrol, guard) gets
a pack in front of it with the rest of the queue kept ("pack first"); `attack` and `smart` take a target the mobile
form can hit (`orderHits`), so a right click on a ground unit packs an anchored Jackrig and sends it in, and one on a
flyer sends a mobile Jackrig until the flyer is half a tile inside the anchored reach, where it anchors in front of the
attack (`formAttack`). The pack put in front by "pack first" is marked `pf`: a new order given while it runs keeps it
(`giveOrder`), so orders re-issued every few ticks cannot restart it; Hold, Stop and a switch the player orders end
it. The Jackrig (`f_outrig` / `f_outrig_d`, Foundry, Armory) switches by itself when it has
no orders and no target (`autoMode`, every 10 ticks staggered by id; Hold is an order, so it freezes the form):
anchors when an armed enemy flyer is within 10 tiles (the mobile sight) and no armed enemy ground unit (not a worker)
within 5, packs when such a ground unit is within 5 and no flyer within the anchored reach (`anchorThreats`, which
returns `[air, ground, reach]`). On patrol a mobile Jackrig anchors on the same test, the patrol behind the
switch (marked `air` for the card line), and the anchored one stays while a flyer was near in the last 3 s (`o.aw`,
`PACK_AFTER`; ground close and no flyer in reach end it at once), refreshing the patrol's stuck timer, then packs and
resumes the leg (`AUTOMATION.md` 2.2). The computer's `utility()` uses the same test and leaves alone a mobile
Jackrig that walks a move order or was pulled out to heal. Weapons: `onHit: { status: 'slow', pct, airPct, dur }` (the Burrback's Burrs:
the strongest slow wins) and `nova`/`novaFull` (the Carillon's Ring, `game.js` `ring`: every enemy ground unit within
`nova` of the shooter's edge, collected and damaged in id order, full within `novaFull`, half beyond, blast damage;
workers half and no light bonus; an aimed structure takes the shot too). Quick Anchors (`f_anchor`, Armory, needs
the Foundry) sets the Jackrig's `mode.time` to 0.75 s; Clinging Burrs (`t_cling`, Mutation Pool) sets the
Burrback's `weapon.onHit.airPct` to 50. The `mode` ability is kind `'self'` (slot 4, key D); `anchor`, `burrs` and
`ring` are kind `'passive'` (trait lines only). The `cast` command with `ab: 'mode'` (`ids`, `dir?`, `q?`) switches
every named own unit that has it (`selfCmd`); without `q` it replaces the orders (a switch the player ordered clears
them), and a second press on a unit already switching the other way stops it.

`setup.tech` and the `deep` marker keep Classic apart: a Deep Tier type is refused by `build`, `train` and the
system `spawn` in a Classic game, and the client never shows it there. `FACTIONS[f]` also names the faction's
research structure (`lab`) and its tier-3 structure (`t3`: since M3 the Crane Hall `f_crane`, the Taproot
`t_taproot` and the Lens Garden `l_lens`, all `deep: 3`; since M7 the Crane Hall trains the Dockbarge and has the
`producer` tag). Deep Tier types go at the end of every `builds` and `trains` list, so a Classic list keeps
its order and its card slots.

Research is data too: `UPGRADES[id] = { id, key, level, name, cost, time, hotkey, at? (structure type; default the
faction's lab), faction? (only that faction), req? ([typeIds or '@key'], '@w' = Weapons I or better), tier? (3: needs
the faction's t3), deep? (Deep Tier only), desc? (the card's line for a unit research), effect? ({types, add|set: {'dotted.path': n}} or {faction, shieldDelay}, units only) }`; `effectProblems(U)` lists what is wrong with an effect (paths only from `EFFECT_PATHS`, integers only; data.test requires none).
`players[].up[key]` holds the level reached; `UP_KEYS` lists the keys (w and a first). `hasTech(game, seat, req)`
accepts `'@key'` entries. The card shows a structure's research in slots 0..n, one per key it offers (Weapons on 0,
Armor on 1, in Classic exactly as before). Since M3: `w3`/`a3` (Weapons and Armor III, `tier: 3`, Deep Tier) and six
unit research items (Long Barrels and Afterburners at the Armory, Wing Membranes at the Mutation Pool, Bark Hide at
the Taproot, Resonant Shields at the Archive, Skysail Facets at the Lens Garden; `ADVANCED.md` 6). In Classic a
finished Armor II leaves its slot empty: III is never shown locked. `ABILITIES` has the six caster abilities since
M4 (above), the siege and pinnacle powers since M6 and M7; `ZONES` holds the brambles since M6.

Factions:

| | Forge Union | Thornkin | Lumen Accord |
|---|---|---|---|
| identity | industrial, armoured, repairable | organic, cheap, fast, regenerating | radiant, expensive, shielded |
| construction | worker stays until done | worker becomes the structure | worker starts it, then it builds itself |
| worker | Engineer | Grub | Mote |
| tier 1 | Rifleman (ranged, ground+air) | Skitter (fast melee) | Warden (sturdy short-range) |
| tier 1.5 | Grenadier (splash, needs Armory) | Spitter (ranged, ground+air) | Lancer (long range, anti-armour) |
| tier 2 | Walker (heavy, anti-armour) | Thrasher (tanky melee, cleave) | Strider (splash walker) |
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
   idle ones; gathering workers pass through each other. Nobody ends in a blocked tile (for a worker: blocked for
   its seat, 2.6).
6. Deaths: removal, refunds of unfinished work, events, stats. The victory check runs every 20 ticks, followed by a
   Chapter 2 battle's goal check (`goal.js`). A Chapter 2 battle's scripted system commands run right after the
   computer players (step 1a).

### 2.6 Pathfinding (`path.js`)

Units follow **flow fields**: a Dijkstra integration field from the goal over the 8-connected tile grid with integer
costs 10 and 14 (no corner cutting), computed with a bucket queue (Dial's algorithm), so it is linear in the map
size. One field serves every unit with the same goal (a group move, every worker going to the same drop-off). Fields
are cached by goal key (LRU of 48) and invalidated when a tile becomes blocked (a structure placed; tiles that only
open keep the field valid). At most 10 fields are built per tick; a unit without a field waits a tick. A field is
computed lazily: Dijkstra runs only until the tile the asking unit stands on is final and resumes when a unit farther
away asks (at the start of bucket `cur`, every tile with a tentative distance up to cur + 9 is final, and so is every
tile closer to the goal, which is all that steering reads). A field that is still unfinished when the grid changes
keeps a copy of the grid it started on. So every value read equals the complete field's, and the lazy work changes no
game result; it only skips the far side of the map for short chases.

Maps larger than 128×128 (the 8-player maps) cost more per field and hold up to 8 armies, so the pather scales
there, and only there (smaller maps keep their exact behaviour, which the replays, the scenario hashes and the
campaign numbers rely on): the cache holds 160 fields, a field stays in use for up to 40 ticks after a newly blocked
tile made it stale (units slide along the new structure meanwhile), and the build budget is
`max(4, floor(10 × 128² / (w × h)))` fields per tick, so a tick's worst case costs about the same as on a 128×128
map. All three settings depend only on the map size, so they are deterministic. Steering looks ahead along the field up to 4 tiles and aims at the farthest tile it can reach in a
straight walkable line, so paths are smooth rather than 45° zig-zags. A unit is at its goal when it is within a radius
that grows with the group size, or when it touches a group member that has already arrived. Air units fly straight.

**Workers walk through their own player's structures.** Units tagged `worker` (Engineer, Grub, Mote) treat the
structures of their own seat as open ground; every other unit, and the workers of every other seat (allies too),
are blocked by every structure. Extractors are no exception to the rule but stand on vents, which block everyone (as
ore nodes do). The pather keeps, next to its grid (`block`, every structure stamped in), an owner grid (`own`: the
seat of the structure on each tile, −1 elsewhere) and one **seat view** per seat that has needed one (`seatView(P,
seat)`, made lazily on a worker's first move): a grid of the same shape with that seat's own structures cleared.
`setRect(P, ..., on, owner)` updates the grid, the owner grid and every view; the owner's view does not change at all
when its own structure is placed or removed, so a player's construction never invalidates its workers' fields (other
seats' views bump their versions as the pather does). A view has the same fields as the pather (`w, h, block, ver,
bver, open`), so every path function takes either; its fields go into the pather's cache under the key prefix
`<seat>:` and share its per-tick build budget, LRU size and grace, so CPU and memory stay bounded as before (a view
costs w × h bytes: 25 KB per seat on 160×160). The simulation picks the grid per unit (`nav(game, e)`: the seat view
for workers, the pather for the rest) for field steering, straight-line shortcuts, stepping, separation pushes and
the pop-out from a blocked tile, so separation never pushes a non-worker into any structure and a worker only into
its own. Views are pure caches of the grid (making one changes no result), so the rule is deterministic.
A worker may stop and stand inside its own structure (the renderer draws it over the structure, see-through, with its
selection ring on top). When a structure is placed, the owner's workers standing on its footprint step out to the
nearest tile open to everyone (as every other unit does), and may walk back in afterwards. Enemy units never enter
(`canPlace` already refuses a footprint with another seat's unit on it).
A worker inside its own structure is still a target, but only for attackers that can get their weapon onto it: a
ground attacker skips a target standing on a tile it cannot walk when the target is deeper than its range reaches
from the nearest tile it can stand on (`outOfReach` in `game.js`; acquisition, attack-move and idle drop such a
target, and an explicit attack order on it turns on the structure it stands in). A chase whose goal tile cannot be
walked presses on straight at the target up to the wall, so melee units bite a worker on a structure's edge tile.
Without this, one parked worker made a structure immune to melee armies: they locked onto it and stood at the wall.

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
  thinks every 0.5 s. Hard thinks every 0.5 s, saturates more bases, controls its units in a fight (unit tactics,
  below), and gets no resource bonus (it plays better, not by cheating). Hard takes a new base (other than to replace
  a mined-out one) only while its army is at least 1.4 times the strongest army among its nearest foes (`expandPow`
  14, `neighbourPow()`: foes whose start is at most 1.5 times as far as the nearest foe's; Easy and Normal compare
  0.8 times with the strongest of all foes): Normal attacks as soon as it is 1.3 times stronger than its target, so
  Hard's earlier expansion invited exactly that attack. Two Hard players of equal strength therefore stay on one
  base until a fight or a mined-out base decides it (8 Hard computers on the 8-player maps expand at about 10
  minutes instead of 8).
* **Unit tactics (Hard, `lv.micro`; `tactics()` in `ai.js`).** After the army orders of every think (0.5 s), each
  unit in a fight (it has a target, or was hit in the last 2 s) is looked at with one spatial-hash query (the hash
  `step` built at the start of the tick, read through `CELL`), and orders go out only where they change something,
  grouped by target; a unit sent aside gets its attack-move back as a queued order. Units not in a fight cost
  nothing.
  1. *Focus fire.* A unit takes the enemy in its reach worth the most per hit: (damage per second x 6 + cost) over
     effective health (health + shields), times its own per-shot damage after armour, shields, bonuses and upgrades
     (so a Lancer prefers armour, Weapons upgrades count). A target stops taking shooters once the next volley
     assigned to it already kills it (health + 1/8), so the rest of the army takes the next target instead of
     overkilling. The current target gets a quarter more score (no flip-flopping). Ranged units look one tile past
     their range. Melee units (since Deep Tier M2, with `fxHard`) look three tiles past their reach, but only at
     enemies they can catch (slower than themselves, melee as well, or already touching: a Thrasher no longer runs
     after a Lancer that kites it) and can walk to in a straight line (`lineWalkable`: not around a cliff or a
     wall). A target's score is divided by one plus a third per tile of walk (three quarters at 1 tile, half at
     3), a unit still walking to its target does not count towards the volley that kills it (a shooter in range
     takes it instead of waiting), and towers and workers count only when touched. Enemy workers count only when
     no armed enemy is in reach, so raiding units kill workers before structures.
  2. *No chasing into towers.* A target under an enemy tower that the unit is not already under is skipped unless
     its side of the local fight (armed units within 8 tiles; a tower counts 250) is at least 1.5 times the other.
  3. *Healing.* A unit that heals (Thornkin regenerate, Lumen shields recharge 7 s after the last hit, a Forge
     machine is repaired by an engineer that Hard sends from a base) walks out of the fight below 20 % of its health
     and shields, if it is under fire, the friends around it are worth three times as much, and no faster melee unit
     is on it (it would be run down). It walks towards the rally point (or the main base when defending), at most 12
     tiles, to a point snapped to a 4-tile grid so retreats share one flow field, and comes back with an
     attack-move at 80 % or after 45 s. A Lumen unit comes back as soon as its shields are full (its health does not
     grow back, so 80 % may never come). A Forge machine leaves only when one of its bases is within 20 tiles (and
     there is ore for the repair): it walks to that base, an engineer repairs it, and it comes back fully repaired
     (the engineer is stopped if the 45 s run out, so it does not follow the machine into the fight); far from a
     base it would only stand idle, so it stays. `ai.mem.rt` holds id -> tick for these units; the other army
     orders (also the walk home when a defence ends) leave them alone.
  4. *Kiting.* A ranged unit that a melee unit no faster than itself is attacking steps 1.5 tiles straight back while
     its weapon reloads (more than 4 ticks to go), then resumes its attack-move.
  4b. *Siege outside tower reach* (Deep Tier M6). A siege unit (Breaker, Sower) inside a known enemy tower's reach
     + 1 tile, when it outranges that tower, steps 3 tiles straight away from it while it reloads.
  5. *Spreading against splash.* A ranged unit that a splash weapon (Grenadier, Strider, Thrasher) is aiming at
     steps 1.5 tiles away from its close neighbours (within 1.5 tiles) while reloading. Hard Thornkin
     (`FX.thorn.hard.spreadCast`, Deep Tier M6) also spreads so while an enemy caster whose aimed spell hurts an area
     (Shatter Tone) could reach it (spell range + area + 1 tile): it never reacts to the cast itself (status spells are
     not dodged, `ADVANCED.md` 7.2), it keeps its spacing near the caster.
  6. *Thornkin: stepping out to regenerate* (`FX.thorn.hard.dodge`, Deep Tier M2). A Spitter below 70 % of its
     health that a ranged enemy is aiming at steps 1.5 tiles straight away from that enemy while it reloads (more
     than 6 ticks to go), and regenerates; the shooter must walk after it or pick another target. Neither this rule
     nor the healing retreat (3) applies to a Seared unit (Deep Tier M6): it would not regenerate or recharge.
  7. *Thornkin: keeping pace* (`FX.thorn.hard.pace`). A melee unit closing in on an enemy **melee** unit (a front
     line of Wardens, Thrashers or Skitters) or an enemy **worker** (its short reach makes it melee too; a mineral
     line lies inside the enemy's base, by its army and towers) that it does not touch yet falls back 2 tiles towards
     its friends when it is more than 3 tiles closer to the target than they are (their centre within 12 tiles,
     weighted by power), so it arrives with them instead of alone. In real games most pace moves are before
     workers; leaving workers out cost Hard Thornkin about 6 points against Normal Lumen and 2 against Normal Forge
     (`BALANCE.md` 9). Against a ranged combat unit it does not wait: under fire that costs more than arriving early
     (pacing against every target cost Hard Thornkin 13 points against Normal Forge).
  *Thornkin composition on Hard* (`FX.thorn.hard.mix`): Spitters 40, Thrashers 50, Wasps 10 and no Skitters
  (Normal and Easy keep Skitters 30, Spitters 35, Thrashers 25, Wasps 10). Against focus fire without overkill,
  Skitters (45 health) die before they reach anything. Rules 6 and 7 and this mix are the Thornkin Hard
  doctrine (`FX.thorn.hard`). The `aiTune` key `fxHard: false` makes Hard play exactly as before M2: no doctrine and
  no melee look past the weapon (the campaign's Apex commander, so Chapter 1 keeps its tuned numbers; `CAMPAIGN.md`
  9.3).
  Army-level rules of Hard: in an attack it pulls the wave back as soon as it is clearly outnumbered (wave power
  under 70 % of the enemy units and towers within 11 tiles; Normal also waits until half the wave is lost), and
  against a raid away from the main base (more than 12 tiles) that is stronger than its whole army, it walks
  (does not fight) back to the rally point in front of the main base and its tower, and waits there until the raid
  is below 80 % of its army or reaches the main base (`m.th`, `holdHome()`).
  Why the Thornkin rules (2026-12-22, `BALANCE.md` 9): before them Hard Thornkin lost 94 % of games against Hard
  Forge and 84 % against Hard Lumen. The cause was the other side's focus fire, which picked off Skitters on the
  way in and Spitters behind the melee line; Thornkin's own tactics changed almost nothing. Composition and stepping
  out brought both pairings near 50 %; keeping pace (against melee units and workers only) also keeps Hard
  Thornkin's results against Normal at least as good as before (87 → 90 %).
  Measured, 2026-12-21: battle experiments (equal-cost armies of the three factions meeting on open ground, 72
  battles, one side with tactics) left the side with tactics 19 % of its army against 4 % (none: 10 % against 9 %).
  In whole games (`aimatch --all hard --vs normal`) see the table in `docs/BACKLOG.md` "Hard computer player".
  Easy and Normal play exactly as before (`test/ai-micro.test.js` replays recorded hashes).
* **Deep Tier (ADVANCED.md 7.1).** The computer's tier is `lv.tier` (tune key `tier`, 1-3, default 3) in a Deep Tier
  game and 1 otherwise; Easy is always tier 1 (it plays Classic). A type with `deep` above the tier is never trained,
  and every train choice also asks `trainBlock` (Deep Tier, limits). Research goes only to the structure that offers
  it (`upgradeAt`), never above the computer's tier (`upgradeTier`: 3 for `tier: 3` items, 2 for other Deep Tier
  items, 1 for Weapons and Armor I-II), and an item with a faction, requirements, tier or Deep Tier marker is checked
  with `canResearch`: a closed one is passed over, one that only lacks money waits (a Deep Tier one also reserves
  its cost like a structure, so the army spends around it: its ore only while the flux is there, never more flux
  than the bank, and one item per think however many labs are free). If the tier-3 structure is lost it is built
  again. Tier 3 (M3, 7.2): the faction's `t3` structure is
  built once, when the computer has two finished main bases (from `lv.t3Hubs` on: Normal 10:00, Hard at once), or from `lv.t3At` on (Normal 10:00 with a bank of
  300 ore and 250 flux; Hard 9:00 with that bank or an army within a tenth of its nearest foe's). `lv.res` lists W/A
  III and the faction research after W/A I-II: Normal researches W/A III and one faction item, Hard W/A III and
  every faction item, in the order of its army mix (`resMix`: the item improving the most army value first); on both, research other than W/A waits for the tier-3 structure (`resT3`, at tier 3 only), so
  a lab is free when W/A III opens. Unit tactics read
  effective types (`e.T`) and skip units without a weapon; `close: true` makes a short-range unit count as melee.
* **Casters (Deep Tier M4, ADVANCED.md 7.1-7.2).** Normal and Hard train their faction's support caster at tier 2
  (weight 30 while the army has fewer than one per 10 supply, at most 2, and only while the caster has work against
  the enemy, `casterUse`: the share of the enemy army that regenerates or has shields for Shatter Tone, that is
  armoured for Rotsap, twice its blast share for Brace; under 20 % no caster, under 50 % one. Hard reads armoured as 2
  or more armour or a machine, counts aimed spells only and trains none before an enemy army exists; Normal reads the
  armoured tag, counts Weld's work (its own machine share) and trains one before it sees an army (`BALANCE.md` 14);
  set after the floating-flux bonus, so it never overshoots; never on Easy or for a governed base). In an army a
  caster gets a plain move to the army's centre snapped to a 4-tile grid (re-issued when the point changes, or when it idles more than 3 tiles away), never
  attack-move: army orders pass casters over (`supportIssue`). Aimed casts (`lv.casts`): Normal (1) checks every
  2 s and casts at most once per 8 s, at 4 or more armed enemies in the area (Rotsap, Shatter Tone) or 4 own units
  within reach of enemy blast weapons (Brace); Hard (2) checks every think (since M6 at most one cast per seat every 3 s,
`lv.castGap`, `BALANCE.md` 17) and casts at the point covering the most
  value (Shatter Tone weighted to regeneration and shields, Rotsap to armour and machines, Brace where enemy blast
  weapons aim at its units), at 2 or more enemies worth 250 or 3 own units. Both see only what the fog shows them
  (every unit counted is inside the sight of one of their own units, the same formula as the client's fog, with
  `sightOf` from `data.js`: a structure under construction sees 4 tiles, as `vision.js` and the governors' seen rule
  count it), never cast on units already affected for more than 2 s more, and never inside an area another cast of the
  same spell by the seat already takes (its casters' pending casts and the points chosen earlier in the same think).
  Hard's Brace counts an own unit as under a blast weapon only once that weapon has fired at it (reloading), what a
  player sees as an attack line. Hard's unit tactics leave a caster that holds a cast alone and never give a caster a
  focus-fire order (`support()` owns it), but their step-aside and retreat moves reach casters (sent past
  `supportIssue`), so a hurt Cantor or Grafter walks out to heal like any other unit; `support()` and `casting()`
  skip a caster while it heals. `lv.dodge` (Hard 1) is read from M6, when markers exist.
  Pinnacle powers (M7, `powers()`, run while the seat has a pinnacle and `lv.casts`) use the same seen rule: Normal
  every 2 s (Broadside at 5 or more seen enemy units or 2 structures in the ring, Shed Thorns at 2 enemy ground units
  within its radius, Flare at 300 light value), Hard every think (Broadside at the point worth most, at least 300;
  Shed Thorns also at 1 below half health; Flare at 250 with light units counted twice; short of that, Hard moves a
  ready Gloriole toward a seen clump worth 250 within 2 tiles past the Flare's reach, `flareStep`). A self power
  counts its targets by edge gap as the sim hits them (`powerAt` with the caster; the M7 review found the centre
  distance missed a tile of reach), and unit tactics leave a pinnacle that holds a cast alone (a re-target every
  think had dropped every 0.5 s Flare wind-up in a fight). In `trainArmy`, a wanted pinnacle or first siege unit
  that does not fit in supply drops out and the rest of the army still trains; `pickProducer` never picks a
  pinnacle-only producer (`capProd`, the Crane Hall). Hard's `dodge` answers a
  Broadside marker like a siege shell. `lv.capAt` (Normal 12:00, Hard 11:00, others -1) starts the pinnacle weight.
  Hard focus fire counts a Rotted target's lower armour (`shotOn`) and values a support caster three times as much as
  its damage and cost say (`SUPPORT_WORTH`; the M4 completeness pass, `BALANCE.md` 14.1), so it picks casters off.
* **Utility units (Deep Tier M5, ADVANCED.md 7.1).** One per faction (`FX[f].util`), weight 30 while the army has
  fewer than wanted (`utilWeight`, `UTIL`): the Jackrig one per 4 supply of enemy flyers (at most 4), the Burrback
  one per 3 (at most 6), the Carillon one per 10 supply of enemy light melee units (Skitters, Wardens; `foeSwarm`,
  at most 4), and never past 25, 30 or 20 % of the army's supply; never for a governed base. Both forms count as one
  type in the mix (`MOBILE`). `utility()` anchors a mobile Jackrig on the sim's own test (`anchorThreats`) and packs
  an anchored one 3 s after the last flyer left (or at once when ground units come and no flyer is near); the
  army's idle orders (sendHome, the reinforcement and staging loops, defend's idle units, holdHome) pass anchored
  units over (`F.form`), and Hard's unit tactics leave a deployed or switching unit alone. A change of mode (an
  attack, a retreat, sendHome after a defence) still orders them, and the pack goes first. Hard researches Quick
  Anchors and Clinging Burrs (`res`) only once its army holds the unit they improve (`UNIT_RES`). The Fitter's Brace
  counts the Carillon's Ring as blast and an air-only flak drum not (`casterUse`, `castPoint`).
* **Not used:** computer players never salvage and never cast a Rift Pulse (2.2.2). The AI reads the whole state and
  does not use fog of war, so a pulse would give it nothing.

## 3. Networking (`src/server/rooms.js`, `server.js`, `client/session.js`)

`rooms.js` holds a transport-agnostic `RoomHub` (connections are opaque keys, output goes through
`send(conn, msg)`), the same pattern as chess `room-core.js`. That makes it testable without sockets. `server.js`
binds it to `ws`.

Client to server (anything malformed gets an `error` reply or is ignored; nothing but `hello`, `list` and `ping`
works before `hello`):

| message | effect |
|---|---|
| `{t:'hello', name, token?, sim?}` | reply `{t:'welcome', token, room}`. `name` is trimmed to 24 characters. `sim` is the simulation version of the page (see Versions); a token whose game runs another version gets `error` `version` (with `room`) before the `welcome`, and goes on as a new player with a fresh token. A token the server knows rebinds that player (`room` is then its room id, else `null`): in a running game the seat comes back, followed by `room` and `history`. The token of a seat a computer covers (see Lifetimes) also works after the server forgot the identity: it is recreated with that token and the seat is reclaimed. Any other unknown token gets a fresh one. If the token is live on another connection, that one gets `error` `replaced` and loses it (the newer page wins) |
| `{t:'list'}` | `{t:'rooms', rooms:[{id, name, map, tech, auto, state, seats, humans, open, watchers, people, limit, minutes}]}`: public rooms in the lobby (to join) and running (to watch). `seats` = seat count, `humans` = human seats (a covered seat counts), `open` = open seats (0 when running), `watchers` = spectators, `people` = humans + watchers, `limit` = the people limit, `minutes` = minutes since the start (0 in the lobby). `auto` = the Autonomy setting a player who joins gets (a lobby without the host's choice lists `basic`; the client tags Off, Limited and Full). Finished rooms are not listed |
| `{t:'create', map, public, name?}` | creates a room (leaving any current one); the creator is its host in seat 0. `public` must be `true` to be listed. `name` (at most 32 characters) defaults to "Alice's game" for a player named Alice |
| `{t:'join', room}` | room id, case-insensitive. Refused with `version` when the room was created on another simulation version, and with `full` when the room already holds its people limit (players + watchers = the map's player count + 1), even if a seat is open. Lobby: takes the first open seat, or watches if none is free. Running or finished game: watches, and gets `history`. Joining the room you are in resends `room` (and `history`) |
| `{t:'seat', seat, kind?, ai?, faction?, team?, color?}` | lobby only, `seat` = lobby seat index. Host: any seat; `kind` is `open`, `closed` or `ai` (a human moved out keeps watching; the head count does not change, so `too-many-watchers` only refuses a room already over its people limit; not the host's own seat); `ai` is `easy`, `normal` (default) or `hard`, for a computer seat, named `Computer <seat + 1> (<Level>)`. Everyone: `faction`, `team` and `color` of their own seat (the host also of every seat). `faction` in `FACTION_IDS`, `team` an integer 0..7, `color` from `COLORS` and not used by another filled seat. Any invalid field rejects the whole message |
| `{t:'autonomy', auto}` | host, lobby: the Base Autonomy setting (`AUTOMATION.md` 7.3), `'off'`, `'basic'` (Upkeep), `'limited'` (+ Defend) or `'full'` (+ Full and the Surplus switch, A4). Refused with `bad-auto` for any other value. Until the host picks one, a room with more than one human is Basic and one alone with computers is Full (`autoOf`). It goes into the setup as `setup.auto`; while the game runs, `cmd` drops `auto` commands above the setting (and Take spare workers and every `fund` under Off, and `surplus` below Full) with `error` `not-allowed`; switching a base off is always allowed, and the sim checks the same rule |
| `{t:'tech', tech}` | host, lobby: the tech setting, `'classic'` (the default) or `'deep'` (Deep Tier, ADVANCED.md 3.12). Refused with `bad-tech` for any other value. The page shows the control only once Deep Tier has content (M3) |
| `{t:'map', map}` | host, lobby: changes the map and resizes the seats to its player count (new seats are open; humans in removed seats move to an open seat that remains, or watch; refused with `too-many-watchers` if the room has more people than the new map's player count + 1) |
| `{t:'public', public}` | host, lobby: `true` lists the room in `list`, `false` hides it (`bad-msg` unless a boolean) |
| `{t:'start'}` | host, lobby; needs at least 2 filled seats (human or AI) and at least 2 distinct teams |
| `{t:'cmd', c}` | seated players of a running game: queued for the next turn as `[simSeat, c]`. `c` is an object with a string `t` (not one of `SYSTEM_CMDS`), at most 2 KB as JSON (so `patrol` and `guard` from A1 pass like any order; their fields are checked by the simulation only; `auto` and `fund` only as the room's Autonomy setting allows, see `autonomy`); at most 30 per second per connection (token bucket) |
| `{t:'hash', n, h}` | desync check: `n` = a turn already closed, `h` = number or string. Only seated players are compared |
| `{t:'chat', text}` | relayed to the room, trimmed to 200 characters; about 1 per second (burst of 5). In a running game a watcher's chat goes to the other watchers only (players never see it); a player's chat reaches everyone |
| `{t:'over'}` | a seated player's client saw the game end. Once every connected seated human has sent it, the clock stops and the room is `finished`. The server cannot check the report, so while a seat waits for its owner (dropped, or covered by a computer) the game keeps running: the owner comes back and reports too, or the room expires once nobody is connected. A report made before a drop still counts when that player is back |
| `{t:'leave'}` | leaves the room; in a running game a computer player takes the seat at once and for good (no claim) |
| `{t:'ping'}` | `{t:'pong'}` |

Server to client:

| message | when |
|---|---|
| `{t:'welcome', token, room}` | reply to `hello`; keep `token` (e.g. in `sessionStorage`) to rejoin |
| `{t:'rooms', rooms}` | reply to `list` |
| `{t:'room', room:{id, name, host, map, tech, auto, public, state, limit, paused?, seats, spectators}}` | on every change of the room, to every member. `host` = lobby seat index of the host, `state` = `lobby`, `running` or `finished`, `limit` = the people limit (map players + 1), `paused: true` while a game restored after a restart waits for its players (see Restarts), `seats` = `[{kind:'open'\|'closed'\|'human'\|'ai', name, faction, team, color, ai: null\|level, connected? (humans, and covered seats: `false`), claimed? (`true`: a computer covers the seat until its owner is back), you? (your seat)}]`, `spectators` = names |
| `{t:'start', setup, seat, turnMs:100, ticksPerTurn:2}` | to every member when the host starts. `setup = {seed, map, players:[{name, faction, team, color, ai}], tech?, auto}` (`tech: 'deep'` only in a Deep Tier room: a Classic setup has no `tech` key, exactly as before; `auto` the Autonomy setting, which the sim does not hash: a skirmish setup has none and allows everything) lists the filled seats in lobby order (open and closed seats are dropped), so `seat` is the index in `setup.players` (the sim seat), `-1` for spectators |
| `{t:'turn', n, c:[[seat, cmd], ...]}` | every 100 ms while running, also when empty. Turns are numbered from 0. `seat` is the sim seat stamped by the server, `-1` for system commands: `{t:'ai', seat, level:'normal'}` (leave), `{t:'ai', seat, level:'normal', hold:true}` (covering a dropped seat), `{t:'human', seat}` (its owner is back) |
| `{t:'history', setup, seat, turns:[[n, c], ...], n, turnMs, ticksPerTurn}` | on rejoin and to late spectators: only the non-empty turns, and `n` = the number of turns closed so far, so the next live `turn` is `n` |
| `{t:'chat', name, seat, text}` | `seat` = sim seat in a game, lobby seat in the lobby, `-1` for a spectator |
| `{t:'note', k, name, seat}` | running game, to the room: `k` = `drop` (the player in sim seat `seat` lost the connection) or `back` (they are back, before or after a computer covered the seat). Clients show "<name> lost connection" / "<name> is back"; "<name>'s seat is covered by a computer player until they return" comes from the simulation's `aiTakeover` event with `hold` |
| `{t:'note', k:'restart'}` | when the server stops (SIGTERM: a deploy or restart) with `RIFT_DATA` set, to every connection except the members of a running game the store dropped (see Restarts), just before the socket closes with code 1012. Clients show "Server restarting for an update. Reconnecting…" instead of the lost-connection banner |
| `{t:'desync', n}` | the seated players reported different hashes for turn `n` (sent once per game) |
| `{t:'closed', room, reason}` | the room was removed (`expired` or `empty`) |
| `{t:'error', code, msg, of?}` | `of` = the message type it answers. Codes: `no-hello`, `bad-msg`, `bad-json`, `unknown`, `no-room`, `full`, `too-many-rooms`, `bad-map`, `bad-tech`, `bad-auto`, `not-lobby`, `not-allowed`, `bad-seat`, `bad-kind`, `bad-ai`, `bad-faction`, `bad-team`, `bad-color`, `color-taken`, `host-seat`, `too-many-watchers` (people limit), `too-few`, `one-team`, `not-running`, `not-player`, `bad-cmd`, `rate`, `replaced`, `version` (the page runs another simulation version than the game; `room` = its id; the text says why) |

Lifetimes: a lobby disconnect frees the seat at once (the host passes to another seated human, else a spectator
takes the seat, else the room is deleted). A disconnect in a running game holds the seat for the rest of the game:

- The room gets `note` `drop`. For `TIMES.caretaker` (60 s) nothing else changes; a `hello` with the same token
  rebinds the seat (`note` `back`, then `room` and `history`).
- After 60 s the server queues `[-1, {t:'ai', seat, level:'normal', hold:true}]`: the seat is `kind:'ai'` with
  `claim` = the owner's token (`claimed: true` in `room`) and the identity is forgotten.
- A later `hello` with that token (any page) recreates the identity in the room, makes the seat human again and
  queues `[-1, {t:'human', seat}]`, then `note` `back`, `room` and `history`; the release is in the first live turn
  after the history, so the client catches up and then has control. It can drop and be covered again.
- `leave` (also Leave game / Surrender then Leave in the client) queues `{t:'ai', seat, level:'normal'}` without
  `hold`: a computer player for good, no claim. Claims end with the room (a room with a claimable seat does not
  finish on `over` alone, see `over` above).
- A watcher's place is not held: a watcher that reconnects gets a new identity (`welcome` with `room: null`), and the
  client sends `join` for the same room again (refused with `no-room` or `full` if the game is gone or full).
- A covered seat counts as a player for the people limit, so its owner can always come back.

The client keeps the token in `sessionStorage` (`rift.token`) and, while it plays a running online game, also in
`localStorage` as `rift.claim.<ROOM>` (one game at a time; removed when the game finishes, on Leave, or when the room
closes). A page opened with `#room=<ROOM>` and no `sessionStorage` token sends that claim token in `hello`. While the
socket is down in an online game the HUD shows a banner ("Connection lost. Reconnecting… Your seat is held; after
60 s a computer player covers it until you are back."), and after the reconnect (or a reload, new tab or restarted
browser that gets its seat of a running game back) "You are back in control.". A Leave while the socket is down waits
in the queue behind the reconnect `hello`; the client ignores the `room` and `history` the server answers that hello
with, since the `leave` right after it removes the player. The sim's `aiTakeover` / `aiRelease` events come from
system commands applied before `step()`, which clears `game.events`: both sessions keep the events of every command
they apply (system and player: `aiTakeover`, a refusal's `err`, `salvage`) for the HUD, which filters by owner.

Restarts: with `RIFT_DATA` set (production: `~/srv/rift-data`, see section 7) running games survive a restart or
deploy. `src/server/store.js` keeps two files per running room, both mode 0600 in a 0700 directory, because the
header holds the seat tokens (they are never logged):

- `<ID>.json`, the header: `{v:1, id, name, host, map, tech, auto, public, sim, createdAt, startedAt, setup, simSeatOf, seats:
  [{kind, token, name, faction, team, color, ai, claim}], overs, desynced, pending, pendingN}`. It is written at the
  start and in the `tick()` after any change of the room, before that tick closes a turn (so a system command in
  the log always has its seat change in the header), as a temp file + rename (a crash leaves the old or the new
  one). `pending` holds the commands queued for turn `pendingN`; they are restored only if the log ends right before
  that turn.
  `tech` is the room's tech setting; a header from before it existed has none (Classic). A header whose `tech` is
  unknown, or disagrees with `setup.tech` (`'deep'` in both or in neither), is not restored. `auto` is the host's
  Autonomy choice (or null); an unknown `auto` or `setup.auto` drops the header too.
- `<ID>.log`, append-only, one line per closed turn, written before the turn is sent: `[n]` or `[n, [[seat, cmd],
  ...]]`, numbered from 0 without gaps. On start a torn last line, or anything after the first bad line or gap, is
  ignored and cut off. Writes go to the page cache without fsync: a crash of the process loses no turn a client
  has run; a power cut may.

If a write for a room fails (disk full, a short write) or its log would pass 6 MB (`MAX_LOG`; a 2-hour 8-player
game writes about 5 MB), the store drops that room for good: its files are deleted and nothing more is written, so
the game goes on in memory only and ends with the next restart, instead of coming back behind the turns its players
already ran. On start, a game past the 2-hour limit is dropped before its log is read, and at most 8 MB of logs
(`MAX_RESTORE`, smallest first) are read back: restoring holds the turns in memory like the running server did (up
to 8 MB of RSS per MB of log while reading), and the unit has `MemoryHigh=120M`, `MemoryMax=180M`.

Lobbies are not kept (their seats are freed on disconnect anyway; the client joins its lobby again after a
reconnect, and gets `no-room` if it is gone), nor finished games, watchers or connection state. A room's files go
when it finishes or is removed. On start, files untouched for 24 h, logs without a header, temp files and headers
that do not parse are deleted.

On SIGTERM the server writes every running room, sends `{t:'note', k:'restart'}` to every connection whose game
comes back (none without a store; not the members of a game the store dropped: they see the plain lost connection,
then "the game ended"), closes the sockets (1012) and exits. The next start restores each game paused (`paused: true` in `room`): no turn closes, so
every client waits at the last turn. Every human seat is shown as dropped and its identity is back, so the usual
`hello` with the token rebinds it (`note` `back`, `room`, `history`). The clock starts again from the same turn
once every human seat is connected, or after `TIMES.restartGrace` (60 s); then a computer covers each seat still
empty at once (`{t:'ai', hold:true}`, claimable as usual). Seats a computer covered before the restart stay
claimable. Nobody is handed to a computer for being away during the restart itself. Watchers reconnect and `join`
again. The 2-hour limit counts the time the server was down; the 120 s empty countdown starts again at the restore
(also for a game that was already empty before the restart).

Versions: the server never simulates, so a page that stays open through a deploy keeps its loaded simulation and
stays in sync. A page loaded after a deploy may run a newer simulation, and replaying an older game with it would
desync. `build.mjs` hashes every file under `src/sim/` and `src/client/session.js` (NetSession's turn loop: how a
turn's commands are applied and the sim stepped) into the bundle (`SIM_VERSION` in `session.js`, `dev` unbundled), the client sends it in `hello`, and a room keeps the version of the page that created it (`sim` in the
header). A page with another version cannot join a lobby (`version`: "This game was created on another version of
Rift Command. Reload the page (the host too) to play together."), take its seat in a running game ("This game
started on an older version of Rift Command and can't be resumed after reloading. Players who kept the page open
can continue.") or watch one ("... can't be watched from this page."). The client shows the text, forgets the claim
token of that room and stays on the online screen. When a deploy leaves `src/sim/` unchanged, a reload resumes as
before (lockstep code that moves elsewhere must join the hash: `LOCKSTEP_FILES` in `build.mjs`).

A room is removed when no human has been connected for 120 s, 5 minutes after it finished, or 2 hours after it
started. Limits: 30 rooms, 8 seats per room, at most the map's player count + 1 people per room (players, covered
seats and watchers; in a finished room a player who left no longer counts), 8 KB per WebSocket message, 60 messages per second per connection; the server pings every 30 s
and drops dead sockets. Watchers see the whole map (the spectator view); see `BACKLOG.md` for the risk that brings.

## 4. Client

* **Renderer** (`render.js` orchestrates the frame; art lives in three modules). Canvas 2D, top-down, light from
  the top-left. All art is procedural and original (no image assets). The machine it was tuned on has no GPU, so
  everything costly is pre-rendered and blitted:
  * `terrain.js` (+ `terrain-*.js`): per-theme baked ground materials blended by height, distance fields that give
    rock its rounded outline, raised plateaus with lit tops and shaded south and east walls, water and lava with
    depth and shorelines. Built per 32-tile chunk, cached; chunks not yet seen are built in idle time in 8-tile
    pieces, nearest the camera first. A chunk needed on screen before that (the first view of a game, a far jump) is
    drawn at once from a quick pass at 6 px per tile (about a sixteenth of the work, scaled up as it is drawn), and
    its full version is built off screen in 2-tile pieces and swapped in when complete (writing into the canvas on
    screen made Chrome's software canvas copy its whole backing store, about 2-3 ms a frame). The pieces run in idle
    time and, for the drafts the player can see (on screen and explored), inside frames from a budget of 3 ms a
    frame on average: a piece runs only when the saved-up budget covers its estimated cost (`render.js`
    `refineInFrame`). Drafts under the black shroud wait for idle time or for being explored.
    To hide tiling, the ground is cut into warped 10-tile cells that each read the baked textures at
    their own hashed offset (half of them mirrored on the diagonal, which keeps the light direction), and stains,
    craters, tracks and stones are placed by world-position hash and drawn per pixel (stains with a crisp, lumpy
    edge; craters stretched and lumpy). Concrete pads (industrial map) are laid out in world space: poured sections
    in rows, each with its own top edge, so the joints between rows step at every section; each section has its own
    orientation, slab size, age and tone; slabs crack, stain, break or go missing by hash. The minimap base adds
    stains and craters as simple shapes. `drawTerrainAnim` adds cheap water glints and lava loops.
  * `art.js` (+ `art-*.js`): units, structures, resources and HUD icons. Lit models are pre-rendered into an LRU
    sprite cache (key: type, colour, one of 32 facings, animation frame, zoom step), capped at 80 MB, with a 3 ms
    per-frame drawing budget and idle-time fill (the renderer starts each frame's budget with `newFrame()`). A look
    missing on a busy frame falls back to a cached nearby facing, then to the same look at another zoom step, and
    only then to a plain disc; each player's units are pre-warmed in idle time whenever the zoom step changes.
    Structures fill their footprint exactly and have construction styles per faction (scaffold, cocoon, warp-in),
    damage looks and live parts. At far zoom (under 26 px per tile) units are drawn up to 1.35x larger
    (`unitBoost`, also used for picking), sit on team-coloured discs, and health bars slim down.
    **Player colours** (`COLORS` in `data.js`: blue, red, green, yellow, violet, orange, pink, sky) are chosen for
    eight players: far apart in OKLab, still apart with deuteranopia and protanopia (by lightness where the hue goes),
    all of them saturated and mid to light so they read on volcanic rock and savanna sand alike (`palette.js`,
    `test/palette.test.js`). Every unit and structure wears its owner's colour over about a quarter to a third of the
    model: armour plates and pauldrons, carapace and sacs, crystals; Forge roofs and domes, Thornkin chitin, sacs and
    spawning pools, Lumen decks and inlays lit through in the team colour; construction looks too (`#debug`:
    `window.__riftArt.coverage(zb)` measures it per type). Below 20 CSS px per tile (`FAR_ZOOM`) a unit's sprite is
    washed in the team colour (its own light and shade kept), so the colour is the dominant fill; that look is cached
    apart (key colour + `~`). Faction accents that a team colour could be mistaken for (Thornkin amber eyes and glands,
    Lumen teal crystal light and violet halos, Forge hazard yellow) step aside to a stand-in when the team colour is
    close (`factionAccents`). Projectiles and effects keep the faction colours.
  * `fx.js` (+ `fx-sprites.js`): effects from `game.events` (tracers, shells, acid, beams, arcs, shield ripples,
    faction-specific deaths, rings, click markers), decals, and damage looks that grow as hp falls (smoke under
    60%, fire under 35%: layered flame sprites under wind-blown smoke for Forge, wounds, ichor drips and vapour for
    Thornkin, failing shield arcs and sparks for Lumen; crippled vehicles smoke too). Flame cores are thin streaks
    and slim licks (a round hot core read as a bright blob up close); a thin, slow smoke column (light damage, steam)
    is drawn as many soft wisps so it reads as one trail. Damaged structures and vehicles up to a few tiles off
    screen to the left or below still get their smoke, which rises and drifts into view.
    Sprites are cached per colour, and particles move as a function of age. Particle counts are capped and scale
    down with load, zoom and the measured frame time (`perfQ`, set by `play.js`).
  Everything animates on `play.js`'s animation clock (`view.now`), which stands still while the game is paused, so
  a pause freezes the whole picture. Positions are interpolated between ticks. Fog is a one-pixel-per-tile canvas with a small blur on its alpha, scaled
  up with smoothing and recomputed about 5 times per second from allied units' sight.
  `#debug` + `window.__rift.gallery(scene)` shows fixed art scenes: units, buildings, battle, base, terrain, far,
  fire (damage effects at the nearest zoom), ash, damaged, salvage, through, teams and teams-far (all eight player
  colours with every faction's units and structures; `teams@saltire` on another map), and game8 and game8-far (eight
  hard computers four minutes in, then an army per player sent to the middle; not in the default `shots` list, as
  they are slow to set up). `npm run shots [dir] [scene ...]` screenshots them on a fresh page each, once the terrain
  is sharp, and prints renderer time and the sprite cache size.
* **Range rings** (`ranges.js`, drawn by `render.js` `rangeRings`). A selected unit or structure with a ranged weapon
  (reach of at least one tile, so not workers, Skitters or Thrashers) shows where it can hit: own green, allied blue,
  enemy red (for a spectator, each player's colour), dashed while a structure is still being built. The ring is exact
  to the sim's rule (`game.js` `gap` and `towerFire`: edge to edge), so its radius is the weapon range plus the unit's
  own radius (a tower: half its width), and a target is in reach once any part of it is inside. A selected group is drawn as one outline per distinct reach, the
  union of those rings (`unionArcs`, at most 160 rings per outline), so riflemen inside a ring of grenadiers keep
  their own; past four reaches per side they merge into one outline (structures being built keep their own), with a light tint under the entities and the outline over the
  fog. Further rings, each from the same union and arc cache (arcs recomputed when an outline's members change, else
  at most every 120 ms):
  - **Hover:** the armed entity under the mouse (own, allied or enemy, unit or structure) shows its ring, a little
    lighter than a selected one; it settles (`settleHover`): with a ring showing, another entity takes it over only
    after 100 ms under the cursor, so a sweep across a packed army does not flicker. An enemy structure remembered in the fog (the last-seen ghost, `vision.memory`) shows
    its ring where it was last seen. Touch has no hover: the info or hold card held open on an entity shows its ring
    (only visible entities open a card, so a remembered tower's ring is seen on touch through the Rings toggle).
  - **All towers:** holding **Alt** (the key's default is prevented, so a lone Alt does not move the focus to the
    browser's menu bar; Alt+Tab still works, and as before the arrows, digits, Space, Backspace and Escape act with Alt
    held too, so Alt+Left/Right pan the camera and never reach the browser as back/forward; the letter hotkeys ignore
    Alt)
    or the touch rail's **Rings** toggle shows the rings of every known tower: own, allied, and enemy towers that are
    visible or remembered (`knownTowers`, never one the side has not seen). Outlines only, no tint, and only rings
    that reach into the view.
  - **Placement:** while any structure is placed, known enemy towers show their rings faintly, and the ghost turns
    orange (tiles, outline, "Inside enemy tower range") where any part of its footprint is in one's reach
    (`towerReaching`, the `towerFire` rule; a hint only, it can still be built). It shares the orange of the wall-in
    warning, which wins the label. While a tower is placed, its ring follows the ghost (green, orange, red like the
    ghost) and the player's other towers show their coverage faintly.
  - **Sight:** the selection's sight, one faint thin white outline (the union, like the weapon rings) drawn under
    them, at the edge of the vision circle (`vision.js` reveals tiles with dx² + dy² ≤ r² + r; a structure being
    built sees 4 tiles). None for a selection of more than 64 (`SIGHT_MAX`). Solid rather than dotted: round-capped
    dots took several times the raster time on the software host.
  - **Detection** (Deep Tier only, `detectTiles`): how far the player's own selected finished towers (9 tiles), main
    buildings (8) and support casters (their aura, 8) reveal enemies lying low (`veil.js` `detectedBy`); with Alt or
    the Rings toggle, every one of them. One faint dashed lilac outline (the union) under the weapon rings, centred
    like the sight ring (the detector's tile centre, radius √(r² + r), the same circle as `detectedBy`). Not for a
    spectator, not with Range rings Off.
  - **Settings** (pause menu, `rift.rings.v1`, `loadRingPrefs` / `ringLayers`): Range rings **All** (selection,
    hover, Alt, placement; the default), **Selection** (the selection and the placed tower with its own towers'
    coverage), **Off** (only a placed tower's own ring); Sight rings **On** (default) / **Off**, independent of the
    first; Detection rings **On** (default) / **Off**, shown in Deep Tier games only.
  Cost, measured on `game8` with 200 towers added round the middle (software raster, a loaded machine): building
  the ring groups takes 0.15-0.35 ms a frame with Alt held (about 100 rings, 150 arcs in view) and about 0.15 ms for
  a 60-unit selection's sight ring. Stroking that many long outlines costs raster time on top (roughly a quarter
  fewer frames in that stress test, more at the farthest zoom with 170 rings), which is why the Alt and placement
  rings carry no tint and only rings reaching into the view are drawn. Real games show far fewer: in plain `game8`
  the eight hard computers have built no tower four minutes in.
* **Input** (`input.js`): camera (edge scroll, arrows, middle drag, minimap), box selection, smart right click,
  hotkeys and control groups, structure placement ghost (green or red per tile), and touch gestures.
* **HUD** (`hud.js`): DOM overlay with resources, minimap canvas, selection panel and command card. The command card
  comes from the data (`trains`, `builds`, `research`) with requirement tooltips. In a Deep Tier game the build menu
  has two pages (`card.js` `buildPages`): the first is the Classic page with **Advanced** (key V) in the air
  structure's slot, the second (`ui.sub === 'adv'`) holds the air structure and the tier-3 structure. Back and
  Escape go back one page. Every Classic structure keeps its slot and key; a Classic game has one page as before.
  A unit research shows the unit it improves with an upward badge, bottom-left so a lock never covers it
  (`actionIconURL('up:<type>')`), the Advanced button
  its tier-3 structure with a chevron (`'adv:<type>'`); the info card names the research that improved a unit.
* **Casting (Deep Tier M4, `ADVANCED.md` 8):** `card.js` `abilitySlots` puts each aimed spell of the selection in its
  fixed slot (Q, slot 5; never 8 or P), enabled while one caster passes `castBlock`, else the sim's reason with the
  seconds to wait (a dark sweep); a selection with any worker shows no ability slot; automatic abilities are trait
  lines on the info card (with energy for own units and the statuses on anything seen). The button arms `mode {k:
  'cast', ab}`: with a mouse the mode bar reads "Brace: click a point", the cursor carries the aim (`casting.js`
  `castAim`/`drawAim`: the area ring, the caster `castCmd` would pick with its casting range, a ring on each unit the
  spell would affect, enemies only where the seat sees), a left click (or a minimap click) sends one `cast` with every
  selected caster, Shift or Queue keeps the mode armed, and Escape or a right click cancels. On touch
  (`play.js` `castTap`, `gestures.js` `castTapStep`): the first tap places the ring, a tap inside it (at least 22 px
  around the centre at any zoom) casts at its centre, a tap outside moves it; ✕, Clear or a two-finger tap cancel;
  always on, independent of Confirm orders; a minimap tap only places or moves the ring and centres the view. The
  entity card shows a Rotted target's armour as the sim's `armorOf` gives it (`hud.js` `armorHTML`: "Armor 0 (2,
  Rotted)"). `casting.js` also draws the status overlays (cached sprites per status
  and size: steel brackets, sap drips, a cracked spark, chevrons; Mending is never drawn or listed, 3.6; at far zoom
  only Seared, as a dot), the
  wind-up ring of every visible cast in the caster's colour, a selected Grafter's aura radius, and `render.js` adds a
  pale-blue energy bar for own casters. `fx.js` draws the casts (`cast` and `heal` events) and the casters' sidearms
  (`rivet`, `sap`, `tone`). Gallery scenes `casters` and `casters-far`.
* **Deploy and pack (Deep Tier M5, `ADVANCED.md` 4.4, 8.1):** `card.js` `modeSlot` puts the form switch in slot 4
  (key D, `MODE_SLOT`): "Anchor" (the mobile type's `mode.verb`) while any selected unit is mobile, else "Pack"; one
  press or tap sends `{t: 'cast', ab: 'mode', ids, dir}`, Shift or Queue adds `q`. The icon is the form it switches to
  with a turning-arrows badge (`art.js` `mode:<type>`). `play.js` `deployPeek` (D held, the button hovered, or held on
  touch) makes `render.js` draw each selected mobile unit's deployed reach dashed; Alt (or Rings) adds the rings of
  every anchored unit drawn. A switch in progress draws a steel ring filling round the unit (`casting.js`
  `drawCasts`) and "Anchoring: 1 s" on the cards (`hud.js` `switchLine`); the patrol status line reads "Patrolling ·
  anchored (air)" or "Patrol · 2 points · packing" (`routes.js` `autoStatus`, whose `autoOrder` sees a patrol behind
  a switch). Art: `art-units.js` `f_outrig` (long crane cab, folded legs and drum), `f_outrig_d` (four splayed legs
  and a raised flak drum), `t_burr`, `l_carillon`; effects `flak`, `burr` (a tumbling seed sprite, `fx-sprites.js`
  `burr`), `chime` (the Ring: cached ring sprites sweeping out to the nova radius) and the switch's dust (`modeFx`).
  Gallery scenes `utility`, `utility-far` and `utility-live`.
* **Pinnacle powers (Deep Tier M7, `ADVANCED.md` 8.1):** `abilitySlots` also puts a pinnacle's power in slot 6 (key
  E): Broadside is aimed and arms the cast mode like a spell (the aim ring, the dashed marker after the shot); Shed
  Thorns and Flare (`kind: 'self'`) send `{t: 'cast', ab, ids}` at once (Shift or Queue adds `q`), with the cooldown
  sweep while they wait; a press now with no enemy in any ready caster's reach (`aroundVictims`) is refused on the
  client ("No enemy in reach", `ui.refuse`), so the sim and its hashes never see it. Their queued cast order keeps
  x/y 0 in the sim and is never drawn as a waypoint (`casting.js` `waypointOf`). In the selection panel a unit with
  trait lines shows no description line (it stays the name's tooltip and the info card's text), so the panel never
  cuts a line. The Gloriole's card has the Covering Light line (`hud.js` `coverLine`: on, off while moving,
  off with no shields, off while patrolling); `casting.js` draws its 4-tile ring in facet blue, faint while not settled, and
  the wind-up ring of a self power at the caster. Gallery scenes `pinnacles`, `pinnacles-far` and `pinnacles-live`.
* **Rift Pulse dots** (2.2.2): `hud.js` `drawPulseDots` on the minimap and `render.js` `drawPulse` over the fog, both
  from `pulseDots`, one identical dot per position, no per-frame gradients or filters.
* **Session** (`session.js`): `LocalSession` (single player: speed, pause, one tick per turn) and `NetSession`
  (WebSocket, turn buffer, catch-up, rejoin, hash reports) share one interface: `send(cmd)`, `update(dtMs)` returns
  the interpolation alpha, `game`, `seat`. `LocalSession` also has `system(cmd)` (a queue of its own, accepted while
  paused, applied with seat −1 and logged), `snapshot()` and `LocalSession.resume()` for campaign battles
  (section 5.6).

## 5. Campaign (`src/campaign/`, campaign client modules)

The single-player campaign "The Cinder Reach" is specified in `CAMPAIGN.md` (story, star map, rules, battles,
tutorial, interface, balance). This section is the map of the code.

### 5.1 Modules

```
 src/campaign/ (pure: no DOM, no clock, no Math.random; tested in Node)      src/client/
 ┌──────────────────────────────────────────────────────────────┐           ┌──────────────────────────────────┐
 │ map.js       systems, lanes, sites, kits, tables (numbers)   │           │ campaign.js  controller: screens,│
 │ setup.js     buildBattle(state, op) -> { setup, card }       │◄──────────│   save, battles, results         │
 │ overrides.js measured threat marks keyed by exact battle     │           │ campaign-flow.js its pure parts  │
 │ rules.js     newCampaign .. legalOps .. launch .. applyResult│           │ starmap.js   chart, card, report │
 │              .. enemyPhase .. reportFor .. endings / medal   │           │ comms.js     radio, briefing,    │
 │ story.js     all text: speakers, briefings, scripts, banks,  │           │              debrief             │
 │              beats, debriefs, reports, endings, UI words     │           │ tutorial-ui.js  panel, highlights│
 │ director.js  radio triggers and queue (in battle)            │           │ portraits.js speakers, icons     │
 │ tips.js      tips of the first battles                       │           │ play.js      runs the director,  │
 │ tutorial.js  Kettle Yard setup, step tables, failsafes       │           │   applies reveal, ends the battle│
 │ store.js     load/save/migrate through injected storage      │           └──────────────────────────────────┘
 └──────────────────────────────────────────────────────────────┘
```

- **One source of numbers.** `buildBattle` builds one list of modifiers (base kit, support, sites, Reserve,
  relief, the difficulty level, enemy bank, fort, feeding, Bloom, Gathering, ally) and reduces it twice: into
  `setup.scenario.seats` and into the target card (both strengths, the Why? rows, pros and cons, the first-attack
  time). The card cannot show a number the battle does not use. `threat(card)` turns the two strengths and the
  enemy's Command into one to four marks, unless `overrides.js` has a measured entry for that exact battle.
- **Rules are transitions.** Every function in `rules.js` takes the campaign state (plain JSON, the save of
  `CAMPAIGN.md` 4.16) and returns `{ state, events }` without mutating its input. Events, beats and status lines
  are ids with data; `story.js` and the UI turn them into words.
- The campaign seed is drawn once with `Math.random()` when a campaign is created. Everything after that,
  including each battle's seed (a hash of campaign seed, turn and system), is a pure function of the state and
  the battle results, so `scripts/campaignsim.mjs` can play whole campaigns headless.

### 5.1a Chapter 2 (`src/campaign/ch2/`)

Chapter 2, "The Deep Draw" (`CHAPTER2.md`, operations in `CAMPAIGN2.md`; built headless since step C2, its client since C4, released in C8), is a second campaign
on its own 16-system star map, forked from Chapter 1's module shape (`CHAPTER2.md` 11.1: export, don't extract):

```
 src/campaign/ch2/  map.js       16 systems, lanes, root lanes, start tables, KIT, forts, doctrines, relay effects,
                                 set pieces, the Workshop, allies, strike camps, throttle tables (numbers)
                    setup.js     buildBattle(state, op) -> { setup, card }: Deep Tier, rosters, tags, goals, scripts,
                                 two enemy seats, allies, the throttle, Fields chips; imports Chapter 1's helpers
                    rules.js     newCampaign2 .. legalOps .. launch .. applyResult .. enemyPhase .. reportFor ..
                                 endings / medal / legacyOf2 (supply with corridors, the Draw, Workshop, Compacts,
                                 the Hearing, Patience, Recon, the Detachment, requests, strikes)
                    legacy.js    Chapter 1's record -> knobs -> startState; canon histories; consequence line
                    store.js     CHAPTER2 for createStore (own keys), migrate2, recordLegacy2
                    story.js     all Chapter 2 text (C3): speakers, variants by legacy (DOMAINS, ctxOf2,
                                 linesOf), beats, briefings, debriefs, banks, scripts (scriptFor2), tips, the
                                 Hearing, endings, epilogues, recap and picker, the Proving's text
                    tips.js      Chapter 2's tip table, order and conditions on the shared tip engine; deepContext
                    proving.js   the Proving's step table for tutorial.js createTutorial(PROVING)
                    overrides.js measured threat marks (empty until C7)
 src/campaign/shell.js           the active chapter's speakers, line banks and tip engine for the battle shell
```

- The same two rules hold: `buildBattle` is the single source of a battle's numbers (one modifier list, card and
  setup), and rules are transitions returning `{ state, events }` with ids for `ch2/story.js`.
- Every Chapter 2 battle sets `setup.tech = 'deep'` and `scenario.noGov` (Base Autonomy off: a governor could move a
  tagged unit); goals, tags, `at` placements and scripted casts reach the sim only through the E1-E10 scenario hooks
  (`goal.js`, `applyKit`), and the result payload's `tagged`, `goal` and `seen` come back from them (`resultOf`).
- A system's own battle (`map.js` `BATTLES[X]`: targets, set piece, loan, scripts) applies only while 4.3's owner
  holds it (`battleOf`); a system a strike gave to another power fights as that power's plain camp. Seat names come
  from `ch2/story.js` `SEATS2`, seat colours by side (`SEAT_COLOR`); a structure placed with `at` is found by
  `structTile` (bare ground, clear of ore, vents and base sites) and put first in its seat's kit.
- **The battle shell is per chapter** (C3): `play.js` sets the shell from `scenario.client.chapter` (Chapter 1's by
  default), and `comms.js`, `portraits.js` and the campaign's tips read speakers, banks and the tip engine through
  it, so Chapter 1's battles, skirmishes and the tutorial draw exactly as before. The director's Chapter 2 trigger
  kinds (`met`, `goalLeft`, `goalTime`, `tagHp`, `tagLost`) read the sim's goal and tag state; `met` counts only events
  the commander could see (`perceived`: the source in vision and not lying low, or where it lands). The shell goes
  back to Chapter 1's when the battle's `GameUI` is destroyed. `tutorial.js` runs any step table
  (`createTutorial(table)`; `KETTLE` by default, the Proving's in `ch2/proving.js`): the table carries its words,
  failsafes, an optional `opening` radio line, and for `tutorial-ui.js` the step hold-to-box starts at
  (`holdBoxFrom`) and its build steps (`placeSteps`). A save of a table other than Kettle Yard's names it
  (`save().table`) and never restores into another table.
- **One strategic idea per turn** (`CHAPTER2.md` 6.4): `reportFor` marks each idea it introduces (`idea_<id>` in
  `seen.beats`) and returns them as `report.ideas`; `test/campaign2-teaching.test.js` checks every policy route.
- `scripts/campaignsim2.mjs` plays Chapter 2 headless: `battles` (the P0 table) and `policy` (whole campaigns from the
  canon starts; `--forced` decides every battle as a win). It never imports `campaignsim.mjs` in a worker (that
  script registers its own worker listener).
- **The client (C4) is a lazy chunk.** `build.mjs` bundles `src/client/main.js` with esbuild `splitting` (ESM,
  `public/chunks/[name]-[hash].js`, emptied by each build, git-ignored); `main.js` reaches Chapter 2 only through
  `import('./campaign2.js')`, so `campaign2.js` (controller: menus, recap, picker, the Proving, battles, cards),
  `campaign2-flow.js` (pure: views, `afterBattle2`, `storyCtx2`, memoised `createViews2`), `starmap2.js` (the wheel,
  `wheelLayout`, sheets), `campaign2-css.js` and `src/campaign/ch2/` (but `strings.js`) load on the first Chapter 2
  tap. `ch2/shell.js` registers Chapter 2's battle shell with `src/campaign/shell.js` when the chunk loads
  (`shellOf({ chapter: 2 })` throws before). The main bundle reads a Chapter 2 save only raw (`store.js`
  `peekCampaign`), for the chapter card and Continue (`continueChapter`: the last chapter played if it has a save
  and is open, else the other, with that chapter's battle key). Saves: `rift.campaign2.v1` and
  `rift.campaign2.battle.v1` (a battle `kind: 'campaign2'`, or the Proving `kind: 'proving'` with its table), the
  profile shared.
- **Release switch:** `src/client/release.js` `CHAPTER2_OPEN`, **true since C8**: the Chapter 2 card opens it for
  everyone. Closed (false, as until C8), the card says "Coming soon" and Continue never picks Chapter 2; `#debug&ch2`
  or `window.__rift.chapter2()` opens it for that page.
- **Layout classes (C8):** `starmap2.js` `layout()` sets `sm-narrow` (phones: the sheet slides up from the bottom),
  `sm-side` (a touch phone on its side: the sheet docks beside the wheel) and `sm-tall` (a tablet held upright, not
  narrow and taller than 1.1 times its width: the sheet is a panel under a full-width wheel, 40 % of the height, lists
  in columns, a target card in two columns, `c2wide`); otherwise the side sheet is `clamp(360px, 25vw, 520px)` wide.
  The choice cards (`#c2card`) set their choices side by side from 1000 x 560 px.
- `peekCampaign` only looks at a save's outline, so Continue can pick a Chapter 2 save that Chapter 2's own `load()`
  then rejects: `main.js` `continueChapter2` and `Campaign2.open()` set `lastChapter` back to 1 (and resume Chapter
  1 when there is one), so a broken entry never holds Continue. `build.mjs` adds a `<link rel="modulepreload">` for
  each chunk `app.js` imports statically (the shared chunk) to `index.html`; Chapter 2's chunk is not preloaded.
- **Battle maps and starts (C5):** each system's battle map is `SYSTEMS[id].map` (`mapOf`); both finales fight on
  `crown`, with the Governor on the Sink (`setup.js` `sinkStruct`: the bare 4×4 nearest the map's centre) and The Last
  Draw's script-held casters 17 tiles from the Sink toward each enemy's own start (`sinkTile`); The Last Draw's
  enemy seats make their first attack at 9:00 (`BATTLES.hold.seat.tune.first`: on `crown` they reach the Sink sooner). In Storm the Crown
  the Guard's fortress stands around the machine (2.5): up to 8 of its towers ring the Sink and its gates
  (`sinkRing`) and its standing units hold at the Sink (`sinkGarrison`, tag `sink`, named by a harmless script
  command so its computer leaves them there); placement only, the card is unchanged. The 8-start maps use
  `MAP_STARTS` (`startTable`): you at start 0, the enemy opposite, a second enemy beside it, the first ally your pair
  or nearest start (`campaign2-setup` pins it).
- **Strand's Detachment (C6, `CHAPTER2.md` 5.8):** a token at `detachment.at`. `rules.js` `detachReach` (your
  supplied systems within `RULES.detachMove` lanes through your supply) feeds the `move` and `rest` orders; `take`
  moves it into the system taken; a won battle it joined leaves it there (`detachMove` event); `detachFallBack` in
  the enemy phase moves it off a lost or cut system (`detachBack` event, replayed by `displayState2`). The client's
  `detachView2` (memoised in `createViews2`) groups the orders with their printed results (a Hard or Desperate
  target listed disabled with its reason; `early` says when Take and Raid open) for the Orders sheet and
  `detachActs2` for a system's card; `requestsView2` gives each open request its terms (`REQUEST_TERMS`) and Go to
  target; `whyView2` is the target card's Why? list (Chapter 1's pattern, ally columns from `card.allies`, totals
  rounded to 50 like the verdict). Review fixes: a Take or Raid target must lie next to the token's system or next to
  a system it can march to (`detachOutcome` 'far') and must not be a system an open request asks you to fight for
  ('request', `REQUEST_FIGHT`: the Hungry Walk's Spindlewood, Plumb Station); `setup.js` `joinBlocked` also returns
  'full' when no allied start is left for it once the battle's own allies stand (The Last Draw always; both
  Compacts at the Crown; a called host beside Mott or the brood), so `legalOps`, the card toggle and the march's
  "can join" agree. The finales' `client.reveal` explores the Sink's walled plaza at the start (display only).
- **Goal marks in battle:** `render.js` `drawGoalMarks` draws a cached badge (`goalart.js`: a ring with ticks for a
  target, a diamond for a guard, the minimap's shapes) above each goal entity over the fog, only while `game.goal` is
  set (Chapter 1 and skirmishes do no work).

### 5.2 State flow

```
newCampaign ─ tutorial ─ finishTutorial ─► report ─► orders ─► briefing ─► battle ─► debrief ─► enemy ─► report ...
                                           (reportFor) (applyFree, (brief /    (launch) (applyResult)  (enemyPhase,
                                                       legalOps)   cancelBrief)                         turn + 1)
Fortify / Stand by: orders ─► launch ─► enemy.   Deepbriar taken: applyResult ─► decision ─► applyFree decide ─► done
```

- **One operation per turn** is one check: `state.battle` holds the turn's operation, battle or not, and
  `battle.started` is set at launch, after which the operation, a committed Reserve, the host and relief are spent
  whatever happens.
- **Enemy phase** in the fixed order of `CAMPAIGN.md` 4.11: result and supply, strikes land, clocks (the Bloom,
  Wren Hold's deadline, the Gathering), then announcements (a Thornkin strike on even turns, an Accord strike
  every third turn of a war).
- **Reports** carry at most one story beat and two status lines, and nothing is named before the turn that
  teaches it (`TEACH`, enforced by `test/campaign-teaching.test.js`).
- The controller keeps its own fields under `state.ctl` (systems lost, the debrief as shown, debrief page,
  restart flag), which `rules.js` copies through untouched.
- **Saving:** `store.js` writes `rift.campaign.v1` after every transition, and the battle result in `onEnd`
  before the debrief is drawn. `rift.profile.v1` holds what belongs to the player (seen tips, tutorial done,
  comms setting). A missing, corrupt or unknown-version entry loads as a new campaign; nothing throws.
  `createStore(io, chapter)` keeps each chapter's campaign and battle under its own keys (Chapter 1's default is
  byte-identical; `reset()` drops only its own keys). The profile also holds `legacy.c1` (Chapter 1's record for
  Chapter 2, `rules.legacyOf`, written by `recordLegacy` at the decision, before a finished save is reset and once
  when a finished save loads), `legacy.c2` and `lastChapter`, each only once set (`docs/CHAPTER2.md` 11.2, 11.4).
  `test/campaign1-golden.test.js` replays Chapter 1 (five policies x two seeds, forced results) against a committed
  fixture, so no Chapter 2 work can change it.

### 5.3 Scenario contract (summary of `CAMPAIGN.md` section 5)

A campaign battle is an ordinary setup plus `setup.scenario = { seats: [SeatKit | null], client: {...} }`.

- **`seats`** is read once by `createGame`: `start` (map start slot; all seats or none), `ore`, `flux`, `workers`,
  `gather`, `up` (researched levels), `pre` (finished structures, placed by fixed rules, tech requirements
  ignored, no `built` event), `units` (placed in rows in front of the hub, optionally on hold), `aiTune`
  (whitelisted `AI_TUNE_KEYS` merged once over the level's tuning in `newAi`; `period`, `prodUp` and `workUp` slow a
  computer player down for the campaign's difficulty levels and change nothing at their defaults; `fxHard: false`
  leaves out Hard's faction doctrine, for the campaign's Apex commander) and `autoWorkers`
  (the seat's main base trains workers on its own up to that count, always leaving 3 supply free, and new workers
  mine: campaign Easy). Numbers are
  clamped, unknown ids
  and fields ignored, nothing throws; entries that cannot be placed are counted in `game.scenarioSkipped`
  (tests require 0 for every campaign kit). No random numbers are drawn, and an empty scenario hashes like none.
- **`client`** is never read by `src/sim`: `kind` (`tutorial`, `assault`, `relieve`, `defend`), `sys`, `turn`,
  the commander's `seat`, an optional `keep` seat (bonus objective), `reveal` discs, the radio `script`, `tips`, the
  campaign `level` and the `speed` the battle starts at (Easy: 0.75).
- **Victory stays the simulation's one rule** (a team with no structures is out). The client adds, from read-only
  state: a loss when the commander's own seat is eliminated while an ally fights on, Withdraw (the `surrender`
  command), and the keep bonus. The controller reports `{ won, ticks, eliminated, withdrawn, keep }`; a defeat is
  fought at 6:00 or by elimination.
- **Online play never sees a scenario:** `rooms.js` builds setups from seat fields only and rejects system
  commands.
- **Chapter 2 hooks (`docs/CHAPTER2.md` 11.3 E1-E10, built in step C1; inert when absent):** a Deep Tier seat kit may
  also carry `roster` (the Deep Tier unit types, structures and research the seat may use; `rosterBlock`, read by
  `trainBlock`, the build command, `researchBlock`, the card and the computer; Classic types are never limited; null
  = all), `res` (Deep Tier research done at the start, not Weapons or Armor), `up` up to III (Classic keeps 0-2),
  `noAutoCast` (the seat's automatic powers, Shed Thorns, stay off; auras and heals do not) and unit or pre-build
  options: a unit entry is `[type, n, 'hold' | { hold, hp, energy, tag, at }]` (hp an integer percentage, `at` the
  tile its block stands round), a pre entry also `['type', { tag, at }]`. The scenario may add `goal` (`wipe`,
  `destroy`, `survive`, the `guard` loss rule, seat-hub references `{ seat, hub: true }`) and `cmds` (scripted
  system casts and form switches by tag at set ticks). They live in **`src/sim/goal.js`**: `game.tags`, `game.goal`
  and `game.script`, null in every other game and hashed only when set. A met goal sets `game.over` and `winner`
  itself (the `over` event carries `goal`); `goalState`, `taggedHp` and `eventTags` are read-only views for the HUD
  and the result payload. A unit whose tag a scripted command names belongs to the script (`game.held`): the
  computer neither counts nor orders it (a held pinnacle still fills its limit); every other tagged unit is an
  ordinary unit to it. A scripted cast takes only enemy-facing abilities and aims at the nearest enemy unit the
  ability affects. A target on the goal side's own entity, a guard on an enemy's and a wrong-side seat-hub reference
  are skipped and counted; a structure tagged `guard` or `target` is never salvaged. The campaign's `resultOf` adds
  `tagged` (per tag `{ n, alive, pct }`, the dead counted at their full health at the start, `game.tagMax`), `goal`
  and `seen` (the enemy mechanics met) to the result only when the game has them. The Sink Governor (`x_governor`) is
  a kit-only Forge structure: no worker builds it, nothing salvages it, and its `objective` tag gives it the capital
  repair rule (5 hp/s per Engineer, at most two).

### 5.4 Director, tutorial and tips

- `createDirector({ script, seat, seed, banks, comms })` evaluates the script about four times a second and on
  every batch of events (`update(game, events, visible, nowMs)`), and returns lines to show, system commands to
  send and a log. Trigger kinds: `start`, `time`, `sighted`, `baseHit`, `built`, `trained`, `hubDown`,
  `structuresLeft`, `hubHp`, `defeat`. It only reads state, so it cannot affect determinism.
- Queue: one radio line at a time; `story` lines are never dropped; at most 3 `event` lines wait (20 s life, 25 s
  between two of one kind); a line lasts 4 s plus 45 ms per character on the animation clock, so pause freezes it.
  Tips have their own slot. Comms *Story only* hides `event` and `tip` lines, *Off* hides all (they still reach the
  comms log and the debrief recap).
- `buildBattle` generates the `first` warning line at the enemy's merged `first` minus 60 s, so the warning and
  the card agree with the computer player's real timing. A battle's own line replaces the standard line of the
  same id.
- The tutorial's step tests are pure functions of a context (selection, camera, groups, input flags), so a bot
  drives it in `test/tutorial.test.js`. Everything it does to the game goes out as `spawn` and `grant` system
  commands through `session.system()`.
- `tips.js` picks at most one tip at a time in the first battles, once per profile.

### 5.5 System commands

`spawn` and `grant` (section 2.2) exist for the tutorial only. They travel in the command stream as seat −1, so the
command log and a resumed battle replay them exactly. A Chapter 2 battle's scripted `cast` and `mode`
(`{ t, tag, ab | mode }`, `goal.js`) are system commands too, but the sim applies them itself from `scenario.cmds`
at their ticks, so they never travel in the log (a resumed battle replays them from the setup); they are also
accepted as seat −1 commands, which no client can send. `LocalSession.system()` has its own queue because `send()`
drops commands while paused and the tutorial sends from paused steps.

### 5.6 Resume

- `LocalSession.snapshot()` stores `{ setup, seat, log, ticks, sysq, hash, build }` (plus the tutorial step or the
  director's fired lines) under `rift.campaign.battle.v1`: every 30 s of play, on pause, when the tab hides and on
  `pagehide`. A refused write removes the entry.
- **Continue** calls `LocalSession.resume()`: it rebuilds the game from `setup`, applies the log at its ticks in
  slices of about 30 ms behind a progress bar, checks the hash and returns a paused session. Queued system
  commands (`sysq`) are applied before the next tick.
- The build id is the `?v=` hash of `app.js` (`'dev'` in Node). Another build id or a hash mismatch restarts the
  battle from its briefing with the same seed; this is recorded and is not a defeat.
- "Save and exit" and a closed tab both resume; the only ways out of a battle are to win, lose or Withdraw.

### 5.7 Balance

Faction balance in skirmish (unit numbers in `data.js`) is measured with `scripts/aimatch.mjs` and recorded in
`docs/BALANCE.md`: the target (35-65 % for every pairing on every 2-player map, Normal against Normal), the tables
before and after, and every changed number with its reason.

`scripts/campaignsim.mjs` (not in CI) plays campaign battles headless with a stand-in (a Normal Forge computer
player in the commander's seat, default and patient profiles): `case` for one battle, `policy` for whole
campaigns through `rules.js`, `odds` for every measured row of `CAMPAIGN.md` sections 6 and 9.3 against the
targets of 9.2 (`--emit` prints `overrides.js` entries). Campaign numbers live in `map.js`; change them only with
measurements, and record the results in `CAMPAIGN.md` 9.3.

## 6. Testing strategy

* Unit tests of the pure simulation (`node --test`), one file per area: data, maps, path, economy, build, combat,
  commands, determinism, ai.
* The AI doubles as the balance harness, as in Horde Gate: headless AI-vs-AI games per faction pair and difficulty,
  with bounds on game length and on who wins.
* Server tests drive `RoomHub` directly plus one spawn of `server.js` over HTTP and WebSocket.
* The campaign modules are pure and tested like the simulation (rules, battle builder, store, story, director,
  tutorial, tips, teaching order, the controller's flow). Campaign balance is measured with `campaignsim` (5.7).
* `scripts/e2e.mjs` drives headless Chrome over the DevTools protocol (same approach as jcode, no extra dependency)
  for a smoke test and screenshots. It is not part of CI.

## 7. Deployment

`games/rift` is a jgame package: port 3103, `deploy/systemd/rift-command.service`, a `deploy/services.txt` line with
`/healthz`, a Caddy `handle_path /rift_command/*`, and a card in `site/index.html`. Running online games are kept in
`~/srv/rift-data` (`RIFT_DATA`, the unit's only writable path; `deploy/deploy.sh` creates it with mode 700), so a
deploy pauses them instead of ending them (section 3, Restarts). A push to `main` deploys it
through the existing pipeline (check, swap, health check, rollback).
