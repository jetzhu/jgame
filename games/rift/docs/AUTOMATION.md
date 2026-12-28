# Rift Command automation: patrol, guard, base Autonomy, detection

**Decisions taken (2026-12-22):** the user accepted every recommended option in 10.2, including: no capital units
for Full bases; Reinforce sends units to the main rally; the online lobby default against human opponents is "Basic";
hiding is added as "Lie low" (phase C1) after Deep Tier M7, together with the per-faction detection in section 4.
Build order as in section 9: A0 with M2, A1 (patrol, guard) and A2 (Upkeep, settings) with M3, A3 (Defend) after M3,
A4 (Full, Surplus) after M5, C1 after M7.

Status: design approved, revision 2 (after the engineering and player reviews; see Appendix A, "Review log").
**Built:** A0 (2026-12-22) and **A1, Patrol and Guard (2026-12-23, `src/sim/auto.js`, `src/client/routes.js`; section 9
lists what A1 left for later; the A1 review fixes of the same day are in 2.1, 2.3, 2.4, 2.6, 7.1 and 8.2)**, and **A2, Base Autonomy at level Upkeep and the two settings (2026-12-23, `src/sim/gov.js`,
`src/client/govview.js`, `govart.js`; deviations in the A2 row of section 9)**, and **A3, Base Autonomy at level Defend (2026-12-23, `src/sim/gov.js` with three seams in `src/sim/ai.js`, `scripts/raidlab.mjs`; deviations in the A3 row of section 9)**; the M5 additions (patrol with deployed forms, the Jackrig anchoring on patrol; 2026-12-24, row M5 of section 9); and **A4, Base Autonomy at level Full with the Surplus switch (2026-12-24, `src/sim/gov.js` with the `gov3` preset in `src/sim/ai.js`, `scripts/fulllab.mjs`; deviations in the A4 row of section 9)**; and **C1, Lie low and detection (2026-12-25, called H1 in the Deep Tier plan; `src/sim/veil.js`, `src/client/veilview.js`, `veilart.js`, `scripts/lielab.mjs`; deviations in the C1 row of section 9)**. Line numbers refer to `main` at 5413383 unless marked **[deep]**,
which means branch `deep-tier` at 2f51d00 (Deep Tier M0 and M1). Numbers are starting values for tests and `aimatch`,
not final balance.

Inputs: the code audit (`audit.md`), the genre research (`genre.md`), two competing drafts (`proposal-player.md`,
"player value first", and `proposal-system.md`, "system and fairness first"), `docs/ADVANCED.md` (decisions of
2026-12-22), `docs/TOUCH.md`, and two reviews (engineering; player, balance and fairness) with measurements in
`crit/` and `boot.py`.

---

## 1. Summary in plain words

### 1.1 What you get

1. **Patrol** (key P, on every unit card). Give a unit or group a looping route of 2 to 8 points.
   - Fighting units attack enemies they meet inside a fixed circle around the spot where they left the route, then
     go back to the route.
   - Forge Engineers repair damaged structures and machines near the route, then carry on. They skip targets that
     are under fire.
   - Other workers just walk the route (a cheap scout loop).
2. **Guard** (the same Patrol button, when the first point is a friendly unit or building). Stay with it and defend
   it. An Engineer guarding a Walker repairs it on the move; Engineers guarding a Command Yard all repair it.
3. **Two small optional settings** (pause menu, off by default): "Workers go back to mining after building" and "Idle
   Engineers repair nearby".
4. **Base Autonomy**, on any main building (Command Yard, Hive Heart, Beacon), for all three factions:
   - **Upkeep (level 1):** keeps the base's workers mining ore and flux, trains workers when short, builds an extractor
     on each free vent in the hub's sight once there are workers to crew it, and builds a supply structure only when
     your free supply cannot fit its next worker.
   - **Defend (level 2):** also builds a producer, up to 2 towers, and keeps a 12-supply garrison at home.
   - **Full (level 3):** everything a computer player does at one base (production, tech, research, local defence)
     except building another main building. It never trains capital units by default. What it does with units
     above its home garrison is one switch: **Keep** (default), **Reinforce** (send them to you) or **Attack waves**.
   - It spends only what its base collected, plus anything you choose to give it with **Add funds**, and it can never
     overspend. It also never spends money your own walking builders still need. Everything it does is shown on the
     hub card in one line ("Training Rifleman", "Waiting: funds 30/50 ore").
5. **A complete detection design for all three factions**, ready for the day hiding units are added. Hiding itself is
   not part of this work (section 4).

Everything runs inside the deterministic sim as ordinary commands, like the computer players and Easy's automatic
workers, so online games stay in sync and pay nothing extra on the network. When nobody uses it, Classic game hashes
are identical to today.

### 1.2 Your design and what we changed

| Your point | Result | What and why |
|---|---|---|
| Unit patrol along a preset path | **Kept** | A route of 2 to 8 points: 2 points go back and forth, 3 or more loop. Points go to the nearest walkable tile. A group shares one route and one leg counter and waits for its slowest member at each point, so it stays together lap after lap. |
| Attacking units attack enemies they find, otherwise follow the path | **Improved** | Added a **leash**: a unit only takes targets inside a circle of `sight + 2` tiles around the point where it left the route, keeps that point through a chain of fights, and must walk back to the route before taking a target outside it. Without it, one fast raider (or two taking turns) can drag a whole patrol into an ambush, the most common patrol complaint in other games. Siege units stop to fire but never chase. |
| Engineer on patrol finds damaged units and repairs them | **Kept, with guardrails** | Repair costs ore as a manual repair does. Automatic repair stops **silently** at an ore floor (no error sound), ignores anything above 90 % hp, skips targets that are under fire (Engineers have 45 hp), and caps how many Engineers go to one target. Added **Guard** so an Engineer can follow and repair one unit or hold a base; Guard lifts the caps, because it is an explicit order. |
| Same idea for other factions | **Improved** | Thornkin regenerate and Lumen shields recharge, so in Classic they have nothing to repair and we do not invent a Classic healer (it would break the counter web). From Deep Tier M4 every faction has a support caster (Fitter, Grafter, Cantor) whose heal fires on its own; on patrol or guard it also steps toward wounded friends. So "the support unit on patrol heals what it finds" holds for all three. |
| Detector units for cloaked advanced units | **Changed** | No Deep Tier unit hides (ADVANCED decision 5), so detectors would have nothing to detect today. We wrote the detection design now so that **every faction has the same layers to see hidden units** (contact, main building, towers, a mobile detector on its support caster) on the day hiding is added. We recommend hiding that breaks when the unit acts ("Lie low"), not a permanent cloak. |
| Remote base, level 1: keep worker count, mine ore and gas, train workers | **Kept, with fixes** | Target: 2 workers per ore node (16 on a standard base) plus 3 per running extractor = 22. Workers are counted by what they do (mining this base's ore), not by a tag, so a box-select never makes the base overtrain. **Fix 1:** a new base has no workers, so it collects nothing and could never train its first worker. **Add funds** (one tap), adopting the workers mining there when you switch on, and **Take spare workers** (moves your surplus workers from other bases) start it. **Fix 2:** a full base needs more supply than the hub gives, so level 1 builds a supply structure, but only when your seat has no free supply left for it. |
| Level 1: build gas extraction in sight of the centre | **Kept, made precise** | "In sight" is the hub's own 11-tile sight circle, computed in the sim with the same formula as the fog on screen. On all 16 maps that is exactly the base's 8 ore nodes and 2 vents. An extractor is built only once there are workers to crew it (6 ore workers per extractor first), so 75 ore (and, for Thornkin, a Grub) is never wasted on an empty pump. |
| Level 2: build structures and units to keep a defence force | **Kept, bounded** | A garrison of 12 supply, at most 1 producer and 2 towers, only units you have already unlocked, all inside the base area. It defends and comes home. It never researches. |
| Level 3: all a bot's capacity except another command center | **Kept, closer to your wording** | It runs the computer player's build, research and production logic at that base, with every unit and structure except main buildings and (by default) capital units, up to 40 army supply. It shares your tech buildings instead of building copies, and researches only Weapons, Armor and upgrades for units it trains. Attacking is opt-in (Surplus: Attack waves): waves use only units above the home garrison, so the base is never left empty. Full is offered only when the lobby allows it. |
| Use only the ore and gas it collected, never overspend | **Kept, made exact** | Each governed base holds an **earmark inside your one bank**: what was delivered at that hub, plus what you add. It spends at most the smaller of its earmark and the money not already needed by your own pending builds. Earmarks are re-checked against the bank at every read, so it **cannot** overspend. You can still spend all your money by hand; the base then waits and says so. While any base holds funds, the top bar shows your free money with a small "+230 bases" tag. |
| Available for all three races | **Kept** | Same rules for every faction. Faction differences are handled in the rules (a Forge Engineer stays to build; a Thornkin Grub becomes the Sap Well and is retrained; a Lumen Mote starts the warp-in and goes back to mining). |
| (not asked) | **Added** | Readability: a status line for every automatic state, route drawing, badges coloured by state on map and minimap, no error sounds from automation, throttled "complete" messages. Fairness: the governor sees only what your team can see (no map-hack), a lobby setting, limits on governed bases, and an end-of-game line showing who used automation. |

### 1.3 How this design was chosen

Two drafts were written from different angles and scored on the same criteria (1 to 5).

| Criterion | Player-value draft | System-and-fairness draft |
|---|---|---|
| Fits the request | 4 (keeps attack waves for level 3; but level 1 stalls on supply at 15 workers) | 4 (level 1 works; but level 3 never attacks, against "all a bot's capacity") |
| Deterministic, cheap, hash-safe | 4 | 5 (fewer mechanisms, give-up and lockout rules, fuzzed ledger invariants) |
| Readable, touch-friendly | 5 (activation preview, named bases, Fund in one tap, settings) | 4 |
| Fair online, no exploits | 4 | 5 (strength gate with an upper and a lower bound) |
| Originality | 5 (reveal on towers avoids the "scan from the main building" template) | 3 (reveal cast from the hub resembles it) |
| **Total** | **22** | **23** |

**This document uses the system-and-fairness draft as its base** (leash rules, flux cap, symmetric "Lie low", ledger
invariants, strength gate) and adds the best of the player-value draft: opt-in attack waves at level 3, the two
optional settings, one-tap funding, the activation preview, named bases and the top-bar tag. Revision 2 then applied
the two reviews (Appendix A).

---

## 2. Patrol

### 2.1 The route

- **Command** `{ t: 'patrol', ids, x, y, q }`. A route point goes to the nearest walkable tile (not just the tile
  under the click), so no leg aims into rock.
- **The first point of a Patrol always starts a new route.** It never extends an existing patrol, even when Queue
  (Shift on mouse, the sticky Queue toggle on touch) is on. The route runs from the group's centre to that point.
  - **Queue off:** the new route replaces the unit's orders.
  - **Queue on:** the new route is appended after the unit's finite queued orders (move, attack, build), so "move
    there, then patrol" works. If the queue ends with an order that never finishes (gather, hold, guard, an old
    patrol), the new route replaces that order instead of waiting behind it forever.
- **Following points** (Shift held, or touch Queue on while Patrol mode stays armed) are added to the route just
  started, at most **8 points**. They are always ground points, even on a friendly unit or building. "The route just
  started" is the seat's open route (`pl.open`), set by its last accepted first point; a refused first point (point
  budget, "Cannot patrol there", `noAuto`) leaves no route open, so the following points change no older route.
- **Shape:** 2 points go back and forth; 3 or more loop (A, B, C, A).
- **Group route.** All units named by one patrol command share one route record, `pl.routes[gid] = { pts, i }`, with
  one leg index for the group. **The group waits at each point:** a member that arrives at point `i` stands there
  ("waiting for group"), and the leg advances when every member walking the route has arrived. So a fast unit never
  turns back while the slow ones are still on their way, and a mixed group (a Hawk with Riflemen, Skitters with
  Spitters, Walkers with Riflemen) reaches both ends of every leg together. A member that cannot come does not hold
  the group for long: the leg also advances once the first arrival has waited 4 s while nobody else made progress
  toward the point for 2 s (the others fight, or are stuck), and at the latest 30 s after the first arrival. Members
  walking the route are those whose current order is this patrol (not one behind other orders or an automatic
  repair), recounted every 20 ticks; members that left to fight rejoin the current leg. (A1 review: the first build
  advanced the leg when *any* member arrived, so a mixed group split over both ends and its leg flipped every few
  ticks.) A later command that names only some members copies the route for them (copy on write), so it
  never changes units the command did not name. A route record is dropped when no unit uses it.
- **A queued non-patrol order behind a patrol** means "finish the current leg, then do this": the patrol ends at the
  next point and the queued order runs. This is the same on mouse and touch, so a touch player with Queue left on can
  always redirect a patrol.
- **Any order without Queue** (move, stop, hold, attack, attack-move, gather, build, repair, right-click) replaces the
  patrol, as it replaces any order today.
- **Stuck or unreachable point.** A leg ends only on real arrival (within 2 tiles of the point, or the group arrival
  radius). If a unit makes no progress for 6 s (neither half a tile closer to the point nor a tile walked, so a detour round a wall counts), the point is skipped and the card says "Patrol · point 3 unreachable,
  skipped". If the pathfinder has no field yet (budget used up this tick), the unit waits and retries; it never counts
  that as arrival. A patrol can never freeze and never skips points silently.

### 2.2 What a patroller does each tick

1. Walk the current leg toward point `i`.
2. Every 4 ticks (staggered by unit id, as attack-move), look for work (table below).
3. **The leave point** is set when the unit leaves the route for a job, and only then. A unit that finishes one job
   and takes the next one keeps its first leave point.
4. When the job ends, or the leash or give-up rule fires, walk the current leg again. It rejoins at the point it was
   heading for, whose flow field is already cached, so returning costs nothing.

**Leash rules for armed units**

| Rule | Value | Why |
|---|---|---|
| Leash circle | Only take targets inside `sight + 2` tiles of the leave point; drop a target that leaves that circle and is out of weapon range | Close to `idle()`'s anchor leash (`sight + 3`), which players already know. Because the circle is fixed, two kiters taking turns cannot walk the patrol away |
| Return | While walking back to the route, take only targets already in weapon range | A unit at the leash edge goes back before it takes anything new |
| Give up | Drop a target that stayed out of weapon range for 2 s while chased | "Can I catch it?" without comparing speeds |
| Lockout | Ignore that target for 3 s after dropping it | Stops a raider at the edge from being re-taken every 4 ticks |
| Hit by what it cannot reach | Card: "Patrol · under fire, cannot reach attacker" | A route through an enemy tower's range otherwise bleeds units every lap with no visible reason |

**Per role**

| Role | Work on patrol | Leaves the route? |
|---|---|---|
| Armed combat units, ranged or melee | The best target `acquire()` finds inside the leash circle (armed units first, the usual reach filters) | Yes, inside the leash |
| Air units | Same; they fly straight and use no flow field | Yes |
| Ground units that cannot hit air | Never take an air target (already true) | - |
| Grub, Mote, and Engineers with nothing to repair | Nothing; walk the route, never fight, keep walking if hit | No |
| Non-combat units in a mixed group (workers, casters) | While any armed groupmate within 8 tiles is fighting, wait instead of walking on alone into the next ambush | No |
| Forge Engineer | Repair (2.3) | Yes, at most 6 tiles from the route |
| Support casters (Fitter, Grafter, Cantor; Deep Tier M4) | Their automatic heal fires on its own; every 10 ticks, if a wounded friend is in sight but outside heal range, step toward it. They never chase enemies, and aimed spells are never cast for a human player | Yes, at most 6 tiles |
| Siege (Breaker, Sower, folded Heliostat; M6) | Targets within weapon range + 1 only; stop on the route to fire, walk on when nothing is in reach; drop targets inside minimum range | No |
| Jackrig (M5) | Its automatic anchoring keeps working: it stops and anchors where it stands when air comes (a flyer within 10 tiles), packs 3 s after the air is gone (at once when ground units come within 5 and no flyer is in its 9-tile reach), then resumes the leg toward the same point. Card: "Patrolling · anchored (air)". Shift+D behind a patrol is refused ("On patrol it anchors and packs by itself") | Never to anchor. Mobile, it fights ground units inside the leash like any armed unit (M5 review: "No" meant the anchoring) |
| Heliostat | Patrols folded and never unfolds on its own (deploying is the player's decision) | No |
| Capitals (M7) | As combat units. A patrolling Gloriole never gives Covering Light (it must be settled); the card says so. Guard is the better order for it | Yes |
| Deployed units | Pack first, then patrol (the existing "pack, then move" rule) | - |

### 2.3 Engineer repair (on Patrol, on Guard, and with the idle setting)

- **Search:** every 10 ticks (staggered by id), one `forNear` of 6 tiles. Candidates are what `canRepair` already
  accepts (own, finished structures and machines; Riflemen and other bio units cannot be repaired), below **90 %**
  hp. **[deep]** Skip Shaken structures, and capitals that already have 2 repairers.
- **Safety (Patrol and the idle setting only):** skip a target hit in the last 3 s, and a target with an armed enemy
  your team can see within 6 tiles. Repairing the Walker on the front line gets 45-hp Engineers killed.
- **Choice:** lowest hp % first, ties by lowest id (never by visiting order). On Patrol and the idle setting, skip a
  target already held by 2 automatic repairers (structures) or 1 (units).
- **Order:** a normal `repair` pushed in front of the patrol with `o.auto = 1`, only if the order queue has room. When
  it ends, the patrol resumes on the group's current leg.
- **Time-out (Patrol and the idle setting):** stop after 20 s on one target. A structure under steady fire is a trap,
  not a job. The repair also ends at once when the Engineer is hit, and (checked every 10 ticks) when an armed enemy
  the team can see comes within 6 tiles of the target; an Engineer hit in the last 3 s starts no automatic repair.
- **Guard is exempt** from the safety rule, the repairer cap and the time-out for its own ward. A player who tells
  6 Engineers to guard a burning Command Yard expects all 6 to repair it.
- **Ore floor, paid by you:** stop **silently** when the bank is below `max(100, committed)`, where `committed` is the
  cost of your own build orders that are given but not yet placed (5.3). No error event, no sound. Card: "Repair
  paused: ore below 100" or "Repair paused: saving 400 ore for your Command Yard". A manual repair still reports "Not
  enough ore" as today.
- **Ore floor, paid by a base:** a governed base's Engineer pays from base funds and stops silently when the funds
  would fall below the cost of the base's next planned item. Repair costs 2 ore/s per Engineer, which would otherwise
  starve the base.
- **Errors raised later stay silent.** The `repair()` error at game.js:1663 gets an `o.auto` branch: an automatic
  repair that runs out of money ends without `err`.
- **Allies:** `canRepair` accepts only own targets (game.js:771). An Engineer guarding an allied unit defends it but
  cannot repair it; the card says "Guarding (ally) · cannot repair allies". The tooltip for Patrol says "Engineers
  repair your machines and structures on the way".

### 2.4 Guard

- **Command** `{ t: 'guard', ids, target, q }`. The target must be an own or allied unit or structure, alive, and not
  the unit itself. On every input, Guard comes from the Patrol button when **the first point of a patrol given
  without Queue** lands on a friendly (2.1). The client then sends `guard` instead of `patrol`.
- **Unit ward:** follow within 3 tiles; re-path only when the ward has moved more than 3 tiles (cheap, like `chase`).
  A guard that is behind a moving ward heads where the ward is going (its move or attack-move point, or its patrol's
  current point): the ward's own flow field, already cached and shared by all its guards. (A1 review: a goal at the
  ward every 3 tiles built three times the fields of the same units on attack-moves.)
- **Structure ward:** hold a post with a radius equal to the structure's sight (hub: 11 tiles). Guarding a structure
  means defending the area around it.
- **Defend:** acquire within own sight, leashed to the ward (6 tiles for a unit ward, the post radius for a structure).
  While the ward was hit in the last 2 s, search for attackers **around the ward**, within the post or the guard's
  sight + 2 tiles, whichever is more (so a Walker or Lancer shelling a unit ward from 7 tiles is answered). This reads
  `ward.lastHit` and adds nothing to the damage path.
- **Support:** Engineers repair the ward first, then anything in the post (2.3 rules, Guard exemptions for the ward).
  Casters heal the ward first. A guarding Gloriole settles when its ward stops, so Covering Light works.
- **End:** when the ward dies, the guard stands idle where it is.
- Right-click on a friendly unit stays a move. Changing it would change every recorded game where a player did that.

### 2.5 Rally to patrol: deferred

Dropped from this work. P is Pulse on the hub card and Spitter on the Thornkin Spawning Den (data.js:90), so "select a
producer, P" cannot work on every faction, and the feature was low priority. Revisit with its own key and slot.

### 2.6 On screen

- **Route:** while a patroller is selected, its route is drawn dashed in the player colour, with small direction
  chevrons, a brighter current leg, and numbered points on touch. Dashed from plain path segments, never with
  `setLineDash` per frame, and only what lies on screen: each leg is clipped to the view (the dash pattern stays in
  place), a route wholly off screen costs nothing. (A1 review: the first build dashed every leg in full, 2.3 ms per
  frame for 5 map-wide routes in headless Chrome.) Only the owner and allies see it.
- **All routes at once:** while **Alt** is held, or the existing **Rings** toggle on the touch rail (TOUCH 713) is on,
  every own patrol route and guard tether is drawn, so forgotten patrols are easy to find.
- **Guard tether:** a faint line from a selected guard to its ward.
- **Unit card status line:** "Patrol · 4 points · walking", "· fighting Skitter", "· repairing Gun Turret",
  "· returning", "· waiting for group", "· under fire, cannot reach attacker", "· point 3 unreachable, skipped",
  "· repair paused: ore below 100"; "Guarding Walker · repairing".
- **Selection panel:** a small loop glyph on patrolling units, a shield glyph on guards.
- **Cursor:** on mouse, Patrol mode shows a route cursor over ground and a shield cursor over a friendly (first point
  only). The touch tap hint says "Patrol to here" or "Guard Walker".
- The panel, card and inspect signatures (hud.js:461, 1036, 822) include the order kind, leg index and state, or the
  lines go stale.

### 2.7 Cost and limits

- A patroller costs what an attack-moving unit costs: one `acquire` every 4 ticks plus steering.
- **Flow-field budget.** The pathfinder keeps 48 fields (160 on maps larger than 128 squared) and builds 4 to 10 per
  tick (path.js:30). Fields are already keyed by goal tile (game.js:1386-1387), so the real risk is the number of
  distinct route points. 8 seats with 6 patrols of 4 points would be 192 distinct goals, more than the cache, and
  fields would be evicted every lap.
  - **Per-player point budget:** each player may have at most `clamp(floor(cacheMax / (2 x seats)), 6, 16)` distinct
    patrol points in use (10 on an 8-player large map, 12 on a 2-player small map). A point on a tile already used by
    another of your routes is free. Over budget, the command is refused with "Too many patrol points (10/10): end a
    patrol first".
  - Legs under 10 tiles in a clear straight line use no field at all (`moveTo`, game.js:1385), so short base patrols
    are almost free.
  - Worker patrols use the seat-view field keys (`<seat>:`) and never share fields with army patrols; they count
    toward the same budget.
- **Gate:** `scripts/stress.mjs` with every seat at its point budget, reporting path `stats` (hit, build, starved).
  `--guard` against `--escort` adds the guard and Engineer load: groups where half the units guard the other half on
  a walk, and 4 workers per seat patrolling beside a damaged main base (A1 review).
  Starved builds must not rise by more than 10 % over the same run without patrols.

---

## 3. Other automation

### 3.1 Accepted

| Feature | What it does | Why | Cost |
|---|---|---|---|
| **Guard** | 2.4 | Escort and mobile repair without micro; the natural order for healers | Like `chase`, free when close |
| **Engineer repair on Patrol and Guard** | 2.3 | The user's example | One small scan per Engineer every 10 ticks |
| **Caster step-toward-wounded on Patrol and Guard** (M4) | 2.2 | Gives Thornkin and Lumen the "healer on patrol" | One scan per caster every 10 ticks |
| **Setting: Back to work** (off by default) | A worker with nothing queued, after finishing a build (Forge) or starting a warp-in (Lumen), returns to the node it mined before (`e.lastNode`, game.js:1537; if that is a vent, only when the extractor has room in its crew). Only when the site is within 12 tiles of an own drop-off, so an Engineer that built a forward turret does not walk across the map | Today an Engineer stands idle after every building: the most common idle-worker chore | One `autoGather` per finished build, no new field |
| **Setting: Idle Engineers repair nearby** (off by default, Forge only) | An Engineer with no orders repairs own structures and machines within 6 tiles, under the 2.3 rules | Base upkeep without clicks; fires only when the Engineer is idle, as in the genre | One small scan per idle Engineer every 10 ticks |

The two settings live in the pause menu under **Automation** (44 px rows on touch). Changing one sends
`{ t: 'pref', k, on }` with the target state, so it is lockstep-safe and each seat decides for itself. The client
sends the stored value once at game start only when it differs from the sim default (off), so games where nobody
uses them hash as today. Because off-by-default settings are easy to miss, the client shows a one-time tip the third
time one of your Engineers goes idle after a build: "Tip: Pause menu, Automation, Back to work". The defaults can be
revisited after playtests (decision 10.2 #9). Back to work applies to every Engineer that built the site, not only the
one that finished it (A2 review). While a caretaker or computer player covers the seat, both settings rest (they stay
set and work again once you are back), like the governors (5.4).

### 3.2 Rejected or deferred

| Feature | Decision | Reason |
|---|---|---|
| Separate Guard button (key F) | Rejected | It fits army cards but not the Forge worker card (it would be the 10th button). One rule on every card: "Patrol: first point on a friendly = guard". |
| Per-unit auto-repair toggle | Rejected | No free slot on the Forge worker card (9 of 9 with Patrol). Patrol, Guard and the setting cover it. |
| Autocast toggles on Deep Tier spells | Rejected | Automatic abilities are free, aimed spells are decisions, and a long press on touch already opens the tooltip (ADVANCED 3.13). |
| Rally to patrol | Deferred | Hotkey collision (2.5). |
| Repeat production at a structure | Deferred | The genre's best-known source of unlimited spending. A governed base is the budgeted form of it. Revisit as "repeat, paid from a base's funds" if players ask. |
| Retreat when hurt | Rejected | A unit leaving a fight by itself is the most confusing automation in the genre. Hard AI micro already does this for the computer. |
| Workers flee raids on their own | Rejected | Where to? It also fights the player's own reaction. The alert plus a quick select is clearer. |
| Auto-scout | Rejected | A two-point worker patrol already is a scout route. |
| Computer AI using Patrol, Guard or Autonomy | Later | Not needed (the computer already controls every base) and it would change AI hashes. A later candidate: Hard using patrol for scouting and detection. |

---

## 4. Concealment and detection

### 4.1 Recommendation

**Do not add hiding with this work. Keep ADVANCED decision 5 ("out of this upgrade, revisit after M7").** Reasons:

- Nothing hides in Classic and none of the Deep Tier units hides, so detectors would have nothing to do.
- Hiding touches about 25 places: every targeting check in game.js and ai.js, plus rendering, picking, the minimap,
  range rings, sounds and the campaign director (audit section 11).
- A permanent cloak makes games all-or-nothing ("no detector, game over"), which hurts new players and the Easy and
  Normal AI most.
- Every browser holds the full game state, so hiding only works against honest clients (true of fog today too).

To honour the request that **every faction has its way of detecting hidden units**, the detection design below is
complete now and is built in the same milestone as the first hiding rule, so no faction ever has a window without an
answer.

### 4.2 What hides: "Lie low" (built in C1, 2026-12-25)

- **Who:** any **ranged** ground unit (weapon range at least 4 tiles) of 2 supply or less that is not a worker, in
  Deep Tier games only. Melee units are left out because the contact reveal (3 tiles) is longer than their reach, so
  hiding would only make them look useful. Today that means Rifleman and Grenadier (Forge), Spitter (Thornkin) and
  Lancer (Lumen), plus any Deep Tier unit that fits. Air, siege, capitals and workers never lie low.
- **How:** a unit on **Hold** that has not moved, fired, cast or been hit for **5 s** becomes hidden. Any of those
  actions reveals it for 5 s. Hold is an existing button, so no card slot is used.
- **Splash damage still hits hidden units.**
- **Faction differences to measure:** Thornkin regeneration and Lumen shield recharge keep working while hidden, so
  Hold becomes a hidden resting spot for them. The ADVANCED 11.2 balance gate reports results per faction.
- **Never** in Classic, the tutorial or Chapter 1 battles; Easy never uses it.
- This differs from the ADVANCED 12.3 sketch (one new Forge or neutral unit). The symmetric rule is fairer: a single
  Forge hider would force the other two factions to buy detection Forge never needs (decision 10.2 #15).

### 4.3 Detection per faction

All distances are tile circles with the same formula as the on-screen fog (no line of sight).

| Layer | Forge Union | Thornkin | Lumen Accord | When available |
|---|---|---|---|---|
| **Contact** (every unit and structure) | Hidden enemies within **3 tiles** of anything you own are revealed | same | same | Minute 0 |
| **Main building** | **Command Yard** detects 8 tiles | **Hive Heart** detects 8 tiles | **Beacon** detects 8 tiles | Minute 0. 8 tiles covers the corner ore nodes (about 7.2 tiles from the centre), so a base is safe at home |
| **Tower** | **Gun Turret** detects 9 tiles | **Thorn Spine** detects 9 tiles | **Obelisk** detects 9 tiles | About minute 4 (towers need a producer) |
| **Mobile detector** (passive aura on the support caster, no button; a trait line on the card) | **Fitter: Survey Lamp**, 8 tiles. The floodlight the Corps uses in mine galleries | **Grafter: Scent Fronds**, 8 tiles. Its fronds taste the air for anything living or oiled | **Cantor: True Pitch**, 8 tiles. Anything holding still hums slightly off its note | Tier 2.5, the same tier at which hiding would matter |
| **Timed reveal** (reserve design, **not built** with Lie low) | **Starshell**: the turret lobs an illumination shell | **Pollen Burst**: the Spine flings a pollen cloud that clings to hidden bodies | **Clear Chord**: the Obelisk rings one pure note | Only if a hider that stays hidden while firing is ever approved. Then: tower card slot 0, key Q, 25 flux, range 14, radius 6, 8 s, cooldown 45 s per tower |

Why this set:

- **The same strength at every tier for every faction,** so detection is never a box one faction lacks.
- **No new units or buildings.** Towers are already built at threatened bases, and the casters already walk with the
  army. A caster on Patrol or Guard is a mobile detector with no extra code.
- **Weight matches the threat.** Under Lie low, firing reveals the unit, so a timed reveal would only matter against
  still scouts. Four passive layers are enough; the reveal stays on paper until a stronger hider exists.
- **If the reveal is ever built, it sits on the tower, not the main building.** "Call down a scan from the main
  building" is a named genre template to avoid (section 11). Towers train nothing, so their card has room.

### 4.4 How it works in a sim without fog

- **State, only on entities that can hide** (default 0, hashed only when set): `veil`, `stillSince`, `seen` (one bit
  per team, at most 8), `unveilUntil`.
- **Update** every 10 ticks, staggered by id, **only for eligible units on Hold**. One `forNear(9 tiles)` per such
  unit collects enemy units, structures and detector auras and fills `seen`. Cost grows with hiders, not with
  detectors.
- **Targeting:** a hidden entity is a target for team T only if bit T is set. Sites: `canHit`, `towerFire` (which uses
  `canHitW`), `acquire`, validation of `attack` and `smart` (a modified client can send any id), and the AI scans
  (`scan`, `tactics`, `workerDefense`, threat). Splash is unchanged.
- **Reveal on damage** is a lazy check against `lastHit`, so the damage path gets no new write.
- **Client:** one helper `seenBy(e, team)` used by render, picking, the minimap, range rings, sounds and the campaign
  director. A hidden enemy in a lit tile shows as a faint cached shimmer; tapping or hovering it says "Lying low.
  Towers, main buildings, Fitters, Grafters and Cantors reveal it". A right click or a tap on a shimmer with units
  selected attack-moves them to that point (the hidden unit's id is never sent), so they fire as soon as contact or the
  hidden units' shots reveal them. A newly revealed enemy gets a dashed ring for 2 s, also one that came out by moving.
  Detection reach is drawn, not only told: a faint dashed lilac ring (`ranges.js` `detectTiles`, `render.js`
  `rangeRings`) round your own selected towers, main buildings and casters, or all of them with Alt or the Rings
  toggle; the pause menu's Detection rings switch (Deep Tier games only) turns it off.
  Your own hidden units draw at 50 % alpha with a small mark, and the first time it happens a tip explains it ("Your
  Riflemen on Hold are lying low: hidden until they move, fire, cast or are hit"; on every layout, a phone's strip
  included). The same reveal phrase is on the card, the Hold tooltip (which names the selection's own types) and How
  to play.
- **A seat a computer covered** (a lost connection) stops lying low while covered; when the player is back, units still
  on their Hold alone start their 5 s again (the computer never gives Hold).

### 4.5 AI and new-player protection

- **Easy** never lies low; it relies on contact, hubs and towers.
- **Normal and Hard** do not lie low in the first version (keeps balance measurement clean). When one of their units
  is hit and no attacker is targetable within 10 tiles, they add a support caster to the next production and build a
  tower at that base. They never read other teams' `seen` bits. An attacker counts only while hidden from them or for
  5 s after it came out of hiding by firing, casting or being hit; an army that lay low and then moves out and attacks
  in the open is no ambush.
- **Autonomy Defend and Full** do the same at their base, paid from base funds.
- **Protection:** contact reveal, detecting main buildings, firing always reveals, absent from Classic, the tutorial
  and Chapter 1, and the tips above.

---

## 5. Base Autonomy

### 5.1 Where it runs

- On any own main building (Command Yard, Hive Heart, Beacon), including the main base. A level can be set on a hub
  that is still being built; it starts when the hub is finished. Remote bases are the main use; on the main base,
  Upkeep is simply "automatic workers" for players who want it.
- **Base area:** the hub's own sight circle (11 tiles), computed in the sim with the fog formula
  `dx^2 + dy^2 <= r^2 + r`. On all 16 maps every base has its 8 ore nodes and 2 vents inside it. Placement needs the
  whole footprint inside; a resource counts if its centre is inside. The formula lives in one lockstep module
  (`src/sim/auto.js`, listed in `LOCKSTEP_FILES`); `vision.js` imports it, so a visual tweak can never change the sim
  by accident.
- **Which resources belong to a base:** each ore node and vent in the area goes to the nearest own governed hub
  (lowest id on a tie). Nodes and vents nearer an enemy or allied hub are left out, and so are vents that already
  carry someone else's extractor. On Heather Folds, where bases are 18 tiles apart, 4 foreign resources fall inside an
  11-tile circle; this rule keeps them out. The list is computed when the level is set and cached on the hub
  (resources never move); dead resources are dropped when found. As built (A2): only finished main buildings (and the
  governed hub itself) count, so a fresh site never takes a base's nodes, and every governed base recomputes its list
  whenever a main building of any seat finishes or dies (A2 review: a base kept the nodes it lost to a neighbour that
  was later destroyed).
- **Limits:** Upkeep on at most **6 hubs** per player; Defend and Full on at most **3** (performance and fairness).
- **Bases are named** by compass direction from the map centre ("East base", "North-west base") in all messages.

### 5.2 Levels

| | **Upkeep (1)** | **Defend (2)** | **Full (3)** |
|---|---|---|---|
| Workers | Target `min(2 x ore nodes of the base, 16) + 3 x running extractors` = **22** on a standard base; recomputed each think, so it falls as nodes run dry. **Counted by activity:** every own worker gathering at this base's nodes and vents counts, tagged or not | same | same |
| Training workers | One at a time, only when the hub's queue is empty (your queue always goes first) | same | same |
| Extractors | On each free vent of the base, when funds allow **and** the base has at least 6 ore workers per extractor it would then have (1st at 6, 2nd at 12); then crewed with 3 | same | same |
| Supply | Builds a supply structure (Habitat, Brood Nest, Prism) only when your seat's free supply, minus the reserve (5.3), cannot fit the next item **and** your supply cap is below 200. Otherwise it uses your free supply and says "Using 7 of your free supply" | same, for workers and garrison | same |
| Structures | None other | + 1 producer (Barracks, Spawning Den, Sanctum) and up to 2 towers (Gun Turret, Thorn Spine, Obelisk: the first, then the second once enemies have come into the base area; as built, both at once while the producer can train only close-combat units), facing the nearest known enemy direction, never on ore lines or vent paths | + the computer AI's build list at one base, rebuilding its own losses, up to 3 producers. **Tech and lab structures are counted across your whole seat:** it never builds a second Armory or Foundry because the one you have is at another base. Never a main building |
| Army | None | Garrison up to **12 supply**, units you have already unlocked, mix chosen against enemies your team has **seen** | Home garrison 12 supply plus a surplus, up to **40 army supply** in total, every unit type except capitals (decision 10.2 #13) |
| Research | None | None | Weapons, Armor, and research for unit types this base trains, at any own idle lab, from base funds. Skipped while you research the same item; your research button then says "East base is researching Weapons I" |
| Garrison | - | Its own small controller (not `ai.js` `army()`): garrison units guard the hub (post radius 11), are re-ordered to guard when idle, defend threats inside the area plus 6 tiles, then return. As built (A3 review): it goes beyond the area only while its own power is at least twice the seen threat's, and only with units that can hit it; it stays near its base | Same controller for the home garrison, plus Hard-AI local fight tactics for its own units |
| Surplus (units above the garrison) | - | - | One switch: **Keep** (default; they join the garrison post), **Reinforce** (sent to your main rally), **Attack waves** (only when the lobby is set to Full: a wave launches when the surplus reaches 16 supply, aimed only at enemy main buildings your team has seen; the garrison stays home) |
| Engineers (Forge) | Mine | One base Engineer guards the hub and repairs (2.3, paid from base funds) | same |
| Under attack | Training pauses while armed enemies your team can see are in the area; workers keep mining; one alert | Garrison and towers defend | + the AI's worker defence (as built, A4: not used; the garrison, the army at home and the towers defend, see row A4 of section 9) |

Faction notes:

- **Forge:** the Engineer nearest the vent leaves mining, builds the Flux Pump (it stays to build), then returns to
  mining.
- **Thornkin:** the Grub becomes the Sap Well and is used up. The real cost is 50 ore + a Grub (50 ore); the governor
  budgets both and trains the replacement.
- **Lumen:** the Mote starts the Condenser warp-in and returns to mining at once (the cheapest case).

**Depletion:** when the target falls below the count, spare workers go to the nearest other own base with free node
slots; if none, they are handed back idle at the hub with "East base mined out: 6 workers free". Workers are never
salvaged. As built (A2): a base "with free node slots" is one whose workers by activity are below its target (the same
count for a base with or without Autonomy), so two bases above their targets never trade workers back and forth (A2
review); with no such base the spare workers keep mining where they are, and are handed back once the base is mined
out.

### 5.3 Budget rules ("base funds")

An **earmark inside your one bank**, not a second wallet. `pl.ore` and `pl.flux` stay the only money; cost checks,
the card and the computer AI are untouched.

| Rule | Detail |
|---|---|
| **Credit** | Ore and flux delivered at this hub are added to its funds as well as to the bank (`deliver()`, game.js:1599-1613, one integer add when the drop-off has a governor). That is "what the base collected". |
| **Registry** | `pl.govs` is a sorted list of the player's governed hub ids (hashed). Every ledger walk uses it, never a scan of `game.ents`. |
| **Clamp** | One function, `clampLedgers(pl)`, runs at **every read**: before Add funds, before a governor think, before a placement or repair debit, and for the HUD. It walks `pl.govs` in id order: `funds = min(funds, remaining bank)`, then `remaining -= funds`. If you spent below the earmarks, they shrink. So the sum of earmarks never exceeds the bank at any point where it is read. |
| **Your pending builds come first** | `committed` = the cost of your own build orders that are given but not yet placed (walked from your workers' order lists in the shared per-seat pass, 8.4). A base may spend only `min(funds, bank - committed - earmarks of lower-id hubs)`. This is a view, not a clamp: the base keeps its funds and waits. Card: "Waiting: your Command Yard order comes first". So a builder you sent across the map always finds the money there. |
| **Add funds** | One button moves +100 ore and +50 flux (flux only from Defend up, since the Upkeep flux cap is 0) of **free** money (bank minus all earmarks minus `committed`) into the base's funds. Each tap adds another step; clamped so free money never goes negative and funds never exceed the cap. With several hubs selected, it splits evenly, remainder to the lowest id. |
| **Debit: train, research** | Paid at command time. The governor reads the bank before and after its own command and debits the difference; a refused command costs 0. |
| **Debit: build** | Paid at placement (`build()`, game.js:1637). The build order carries the hub id (`o.gov`); at placement funds are clamped and checked again. Short funds, a dead hub, lost requirements or a blocked site: the order is **dropped silently** (the `o.gov` branch covers every placement error at game.js:1634-1636). A dead base's queued builds never spend your money. |
| **Debit: repair** | A base Engineer's repair is paid from base funds; it stops silently above the floor in 2.3. |
| **Caps and "sent home"** | Upkeep 300 ore / 0 flux; Defend 600 / 300; Full 1,000 / 600. Delivered income above the cap is simply your free money, counted on the card ("To your bank 1,240 ore"; the A2 review renamed "Sent home", which read as workers sent home). Upkeep spends no flux, so all its flux goes home. **A base with nothing to buy keeps less** (A2 review): while its workers are full (or supply is full) its cap is 100 ore, enough to replace a lost worker, and the rest goes to your free money at its next think; a mined-out base keeps nothing. So a full base never holds 300 ore of yours out of the top bar's number for the rest of the game; the card says "Workers full · keeps 100 ore for replacements, the rest is yours". At Defend (A3 review) "full" also needs the garrison and every tower it may build, and the flux cap then drops to the flux of one replacement for the dearest unit of its garrison (0 for an all-ore garrison such as Riflemen or Skitters): "Workers and garrison full · keeps 100 ore and 25 flux for replacements, the rest is yours". |
| **Refunds** | Cancelled sites and salvage refund the bank only, never an earmark (errs toward never overspending). A Thornkin cancel that returns the Grub returns it as an ordinary worker; if it mines at the base it counts again. |
| **Bootstrap** | **Adoption at switch-on:** your workers gathering at the base's nodes, or idle in the area at that moment, join the base ("Adopted 4 workers"). **Afterwards a worker joins only by working there:** when it starts gathering at this base's nodes, or when the base trained it. A worker that merely stands idle in the area never joins, so parked builders, a Grub waiting to morph or a Mote placed for a warp-in are left alone. **Take spare workers** (sub-card) moves your workers above saturation at other bases to this one, reusing the AI's rebalancing (ai.js:369). With no workers and no funds the card says "Needs workers or funds: send workers here, Take spare workers, or Add funds". |
| **Your money stays yours** | Everything in the bank can be spent by hand. The base then waits and says why ("Waiting: funds 30/50 ore, you spent the rest"). |
| **Top bar** | Only while some earmark is above 0 (so Classic and unused games look the same): the main number is your free money, with a small tag for the rest, e.g. "310 **+230 bases**". Tapping or hovering the tag lists the bases. Cost checks still use the whole bank, so you can still spend the tag by hand. |

**Supply reserve:** a base never takes the last `max(4, ceil(cap / 10))` free supply of the seat, so you can always
train. At 200 supply it trains nothing and says "Supply full (200)". When it waits for supply it says "Waiting for
supply".

### 5.4 Ownership: you always win

- **Tags.** Units the base trains or adopts carry `u.gov = hub id`; structures it places carry it too. A tag means
  only "the base may give this unit orders". Workers are counted by activity (5.2), not by tag.
- **Who untags.** `applyCommand` gets an explicit **source** argument. Only commands from your own input (the logged
  human path: `session.js` and the local game loop) can untag. Commands from the computer AI, a caretaker,
  `autoWorkers` and governors never untag, so a caretaker covering a disconnect does not strip your bases.
- **Tags are never read from a command.** The governor's wrapper sets `u.gov`, `o.gov` and `o.auto` **after**
  `applyCommand` returns, as `ai.js` `build()` already does with `w.orders[0]` (ai.js:664). A modified client cannot
  forge a governor build or a free automatic repair.
- **Which of your commands untag:** a command whose `ids` name a tagged unit (a `target` never counts), **except**
  a gather onto this base's own nodes or vents, which keeps or re-applies the tag. Only orders that take a unit
  elsewhere untag it. The base replaces a unit only if the count by activity falls below target.
- **Structures stay governed.** Your queue at a governed producer runs first and the governor never cancels it.
  Salvaging a governed producer untags it. Your own rally on a governed hub wins: the card says "Rally set by you: new
  workers go there first", and the governor stops managing the rally until Autonomy is set again.
- **Selection:**
  - **Army (F2)** skips governed units and every patrolling or guarding unit, and says so: "Army: 24 units (6 on
    patrol, 8 at bases not selected)". So one key press cannot strip a base or cancel your patrols.
  - **Idle (F1)** skips governed units.
  - **Box select** drops governed units when the box also holds ungoverned own units. A box with only governed units
    selects them (taking over a base army on purpose stays easy). Control groups keep what you put in them.
- **Pause:** while a caretaker or computer AI plays your seat, governors pause and keep their state.
- **Rally:** while Autonomy is on, the governor owns the hub's worker rally (pointed at an area ore node) unless you
  set it by hand. Turning Autonomy off leaves the rally where it is.

### 5.5 Hub loss, salvage, level changes

| Event | Result |
|---|---|
| Hub destroyed | A hook in `kill()` for a hub with `gov` runs in the same tick, before cleanup (game.js:1018-1023): it removes the hub from `pl.govs`, sends the base's workers to the nearest other base's ore, untags the army, drops queued `o.gov` builds and posts one message: "East base lost: 9 workers sent home, 7 units now yours". The earmark vanishes with it (the money was always in the bank). |
| Salvage started | Autonomy switches off first; the salvage confirmation says so. A completed salvage also goes through `kill()`. |
| Level lowered | Units and producers the new level does not use are untagged and handed to you idle: "East base lowered to Upkeep: 8 units are yours". Workers stay. Higher-level pending builds are dropped. |
| Level raised, or switched on at Defend | As built (A3 review): adoption at that moment, as for workers: your own producer (one) and towers (two) standing in the base area that belong to no base, and your idle armed units there up to the garrison's 12 supply, join the base. So Defend, Upkeep (or Off), Defend again takes back what it handed you instead of building a second producer and tower and training a second garrison, and a Barracks you built there yourself is used. The activation line counts them ("adopted 4 workers, 2 structures and 6 units"). |
| Off | Everything untagged; workers keep mining; funds released. As built (A3 completeness pass): a Defend base's garrison is handed to you idle with one line ("East base, Autonomy off: 8 units are yours"), as when the level is lowered, and its guard Engineer goes back to mining (after a hub loss it is sent to another base's ore). Salvage switches off the same way. As built (A4 completeness pass): a Full base's units away from home (a wave) keep their orders, as when the level is lowered, and research the base started at your lab goes on as yours (after a hub loss too). |
| Governor error | Each think is wrapped in try/catch; an exception turns that governor off with one message. The error is deterministic, so every client stops it on the same tick. Tests run with `game.rethrow = true`, so a bug fails the test instead of hiding. As built (A3): the hooks inside `step()` are wrapped the same way, and switching off after an error is itself guarded (`failGov`: if releasing the base fails too, the hub is just taken off the list and every tag of it cleared, one message). |

### 5.6 Controls

**Hub card:** slot 11, **Autonomy** (key U), with the current level as pips (●●○) and a colour for its state. It
opens a sub-card, as Build does:

| Slot | Button | Key | Notes |
|---|---|---|---|
| 0 | Off | O | |
| 1 | Upkeep | U | Disabled with a reason at 6 governed hubs |
| 2 | Defend | D | Disabled with a reason if 3 bases already use Defend or Full, or the lobby forbids it |
| 3 | Full | F | Only when the lobby allows it. Two presses on every input (like Salvage): "This base will build, research and fight with its own funds. Press again" |
| 5 | Add funds +100 ore / +50 flux | G | Disabled with the reason when there is no free money |
| 6 | Take spare workers | T | Disabled with "No spare workers at other bases" |
| 7 | Surplus: Keep / Reinforce / Attack waves | E | Full only; each press sets the next state (the face shows the state it will set). Attack waves only when the lobby is set to Full |
| 14 | Back | Esc | |

- 8 buttons at most, under the phone limit of 9. The active level glows.
- Commands carry the **target state** (`{ t: 'auto', ids, lv }`, `{ t: 'auto', ids, surplus }`), so two presses in
  one turn do not cancel out; a selection of several hubs sets them all.
- **Touch:** the same sub-card; the hold card of an own hub shows the status lines and an **Autonomy** button. No new
  gestures.

### 5.7 What you see, and alerts

**Hub card lines** (the sim writes a small status code; the client maps it to text):

```
Autonomy: Defend ●●○      [ore 230/600 | flux 40/300]   (two thin meters, a mark at the next item's cost)
Workers 19/22 · Garrison 8/12 supply · To your bank 1,240 ore
Now: training Rifleman
```

Every waiting state names its reason: "Waiting: funds 30/50 ore", "Waiting: your Command Yard order comes first",
"Waiting for supply", "Using 7 of your free supply", "No free vent in sight", "Vent waiting for crew (9/12 ore
workers)", "Paused: enemies at the base", "Paused: you are training here", "Paused: caretaker", "Base mined out",
"Supply full (200)", "Wave: gathering 10/16", "Waves: no enemy base seen yet". Status lines and counts use only what
your team has seen, so they never reveal hidden enemy numbers.

**Activation preview:** switching a level on posts once what it will do next, e.g. "Upkeep: adopted 4 workers; will
train 18 Engineers, build 2 Flux Pumps and maybe 1 Habitat (about 1,050 ore from base funds)". Defend's longer line
puts the cost first so a phone's two-line strip never cuts it off (A3 review): "West base, Defend (about 2,150 ore): 17
Engineers, 2 Flux Pumps, a Barracks, a Gun Turret, a 12-supply garrison, maybe 3 Habitats; adopted 4 workers".

**On the map and minimap:** a small cached badge with the level pips on governed hubs, coloured by state (working,
waiting, paused, under attack), and a ring in the same colour on the minimap (a ring with a dark centre, not a
filled dot, so a state colour is not read as a team colour), so a stalled base is visible without selecting it, on
phones too. A faint ring of the base area while the hub is selected (owner and allies only); a cog
pip beside the health bar of base units, with the tooltip "Belongs to the East base. Order it to take it over."

**Alerts never spam:**

- Governor commands never emit `err` events (no "Not enough ore" sounds), including errors raised later at placement
  or repair (5.3, 2.3).
- Governor `built`, `placed` and `trained` events are tagged. The client shows at most one "East base: Barracks
  complete" per base per 20 s, never moves the Alert jump for them (play.js:1833-1834), and plays no "complete"
  sound.
- Attacks on a governed base do alert (useful), at most once per base per 30 s. The base's line is the attack alert
  itself: off screen it plays the alert sound and moves the Alert jump, and it shares the 9 s throttle of "Your base
  is under attack", so turning Upkeep on never makes a raid quieter (A2 review).

---

## 6. Controls

### 6.1 Mouse and keyboard

| Action | Input |
|---|---|
| Patrol | Select units, **P** (or the Patrol button, unit card slot 8), click the ground or the minimap. The first click always starts a new route |
| Add patrol points | **Shift + click** while in Patrol mode (up to 8 points); releasing Shift ends route editing |
| Guard | **P**, then click an own or allied unit or structure as the first point, without Shift (the cursor shows a shield) |
| Leave Patrol mode | Right click or Esc |
| Stop a patrol | Any order without Shift (S, H, M, A, right-click). A Shift order runs after the current leg |
| Show all routes | Hold **Alt** |
| Autonomy | Select a hub, **U**, then O / U / D / F / G / T / E, Esc to go back |
| Settings | Pause menu, Automation |

Mode bar: "Patrol: click points (Shift adds more) · first click on a friendly guards it". A minimap click is always a
ground point.

### 6.2 Touch

| Action | Input |
|---|---|
| Patrol | Tap **Patrol**, then tap the map or minimap. The first tap always starts a new route. With Queue off, the mode disarms after that tap (TOUCH 3.3) |
| Add patrol points | With **Queue** on, the mode stays armed and every further tap adds a numbered point (always ground); Queue off, the cancel chip or a two-finger tap ends it |
| Guard | Tap **Patrol** with Queue off, then tap a friendly. The tap hint shows "Guard Walker" over a friendly and "Patrol to here" over ground |
| Stop a patrol | The hold card of a patrolling unit shows "Patrol: 4 points" and a **Stop patrol** button; any other order also replaces it, and with Queue on it runs after the current leg |
| Show all routes | The existing **Rings** toggle on the rail |
| Autonomy | Hub card **Autonomy**, or the hub's hold card **Autonomy** button; same sub-card. Full needs two taps |
| Read status | Hold a unit or hub: the hold card shows the same status lines as the card |
| Settings | Pause menu, Automation (44 px rows) |

No new gestures, no right click, no hover. `card-slots.test.js` checks that every card stays at 9 buttons or fewer.

---

## 7. AI and online

### 7.1 Governor and the computer AI

- A governor is **your own seat issuing ordinary commands** through `applyCommand` with `source = 'gov'` (5.4), as
  `autoWorkers` does today. Every command passes the same validation as yours (`canTrain`, `build()`'s placement
  check): no shortcuts, no free money.
- **Upkeep is a small standalone module** in `src/sim/auto.js`. It does not use `ai.js` at all, so it carries no risk
  to the recorded AI hashes and is cheap. Defend and Full also use it for their economy (so `ai.js` `workers()` and its
  40-tile fallback, ai.js:327-333, are never used by a governor).
- **Defend and Full** reuse `ai.js` through three seams, from phase A3 on:
  1. **`baseContext(game, seat, hub)`**: the hub alone, own structures of the base, the base's tagged army and its
     producers only (so `army()` re-rallies only this base's producers), the cached resource lists, and enemies from
     the seat's **seen memory** (below). Tech and lab counts come from the whole seat (`pl.have`), producer counts from
     the base.
  2. **Money and supply view:** `ctx.pl` with getters returning the spendable amount (5.3) and the supply allowance;
     everything else passes through.
  3. **Issue wrapper:** suppresses `err`, refuses forbidden types (main buildings, capitals, untagged units, salvage,
     Pulse), tags what it trains and places after `applyCommand` returns, and debits funds.
- New presets `gov2`, `gov3` with a `layers` flag (`def`, `full`, `waves`). Existing presets keep every layer, so **the
  computer AI's code paths and recorded hashes do not change**. Governor settings: `expandAt = -1`, `maxHubs = 1`,
  `rebuildHub = false`.
- **Surplus and waves:** the home garrison is held by the governor's own garrison controller. `army()`,
  `readyToAttack` and `sendHome` only ever see the surplus units. A wave has its own threshold (16 supply of surplus,
  ratio 0) instead of Normal's `need: 1300` and 1.3x ratio (ai.js:930-945), which a capped base could never reach.
- Each governor has its own RNG, seeded from the game seed and the hub id; it never touches the seat's AI RNG.
- `defend()` treats patrol and guard like attack-move when re-tasking units (only reached when such orders exist).
- **No map-hack.** The computer AI reads the whole state (ai.js:4). A governor reads only a **per-seat seen memory**,
  refreshed every 20 ticks in the shared per-seat pass: enemies inside the sight circle of any entity of your team,
  with `vision.js`'s exact rules (unfinished structures see only 4 tiles, vision.js:39-41; sight shared by the team;
  enemy structures remembered once seen, until seen destroyed). Every whole-map read in the reused code goes through
  it: `S.foePow` and `S.foeBld` in `readyToAttack` and `pickTarget`, the `mixWeights` enemy mix, the tower list and the
  `nearby(… 9 tiles)` reads in `tactics()`, and threat detection. Attack waves target only main buildings in that
  memory.
- The computer AI does not use Patrol, Guard or Autonomy in this work.
- **A computer taking over a seat** (a leaver, or a caretaker covering a lost connection) ends that seat's patrols,
  guards and their automatic repairs at once (`dropAuto`), since the computer re-tasks only idle units: its workers go
  back to work and its army units join the computer's army. A seat without such orders is untouched, so the AI hashes
  do not change. (A1 review: patrolling and guarding workers stayed on patrol for the rest of the game.)

### 7.2 Easy, campaign and tutorial

- **Easy automatic workers** (`autoWorkers`, game.js:1041-1057) get two rules: skip a hub with Autonomy on, and count
  only workers without a `gov` tag. With no tags in the game (Chapter 1, every recorded game) both rules are no-ops,
  so `campaignsim` numbers stay valid.
- **Tutorial:** scenario flag `noAuto` (like `noPulse`) hides Patrol, Guard and Autonomy, **and the sim refuses those
  commands**, so nothing completes the "train workers" and "build a pump" steps for the player.
- **Chapter 1:** Patrol and Guard on (player tools; `campaignsim` plays AI seats only). Autonomy off through `noGov`,
  because Chapter 1's economy is tuned without it.
- **Chapter 2** (Deep Tier campaign) may introduce Autonomy as story: the Long Haul assigns a yard foreman to an
  outpost. If it does, `campaignsim` must check the abuse case of 8.5 (several Full bases with waves) before
  Chapter 2's numbers are set.

### 7.3 Online

- **No server change for the commands.** `rooms.js:906-914` relays any non-system command name of 16 characters or
  fewer and up to 2,048 bytes: `patrol`, `guard`, `auto`, `fund`, `pref` all fit.
- **Lobby setting `setup.auto`** (host only, beside Tech), reusing the M1 `tech` path (`onStart`, `broadcastRoom`,
  `roomInfo`, the stored header check):
  - **Off:** no Autonomy (Patrol, Guard and the settings stay; they are ordinary unit orders).
  - **Basic:** + Upkeep.
  - **Limited:** + Defend.
  - **Full:** + Full and Attack waves.
  - Default **Full** when every opponent is a computer player, **Basic** when any opponent is human. Shown in the room
    list so nobody is surprised.
  - As built (A2): the lobby has its own "Autonomy" heading and one plain sentence; until A3 and A4 the options read
    "Limited (later update)" and "Full (later update)", which play like Basic. As built (A3): "Limited" allows Defend;
    "Full (later update)" plays like Limited until A4. The sim refuses `auto` (any level),
    `fund` and Take spare workers under Off exactly as `rooms.js` does.
- **Visibility:** the end-of-game summary shows, per player, "Autonomy: 2 bases, peak Full, 9 min" and the number of
  patrol and guard orders.
- **Lockstep version:** any change under `src/sim/**` changes the sim version, so each deploy with sim changes ends
  running online games once (ADVANCED decision 13). Ship automation phases inside Deep Tier milestone deploys.

---

## 8. Engineering

### 8.1 Commands

| Command | Fields | Validation |
|---|---|---|
| `patrol` | `ids, x, y, q, add` (`add: 1` for a following point of the route just started) | Own units; point clamped to the map and moved to the nearest walkable tile; at most 8 points; per-player point budget (2.7); refused under `noAuto` |
| `guard` | `ids, target, q` | Own units; target own or allied, alive, not itself; refused under `noAuto` |
| `auto` | `ids` (hubs), `lv` 0-3, or `surplus` 0-2, or `take: 1` (Take spare workers) | Own hubs (finished or under construction), not salvaging; lobby setting; 6-hub and 3-hub limits; `noAuto`/`noGov` |
| `fund` | `ids`, `ore`, `flux` | Own governed hubs; split evenly, remainder to the lowest id; clamped to free money and the cap; non-negative integers |
| `pref` | `k` (`work`, `repair`), `on` | Target state |

`gov`, `auto` and `source` are never read from a command object (5.4).

### 8.2 State

All integers or strings, default 0 or null, hashed with `mixIf` only when set.

| Item | Shape | Hash |
|---|---|---|
| Patrol order | `{ k: 'patrol', gid, s, ex, ey, ct, lt, lu, li, ar, bd, bt, bx, by, sk, su, rp }` (route points live in the route record; the fields are explained at the top of `auto.js`) | `ORDER_CODE.patrol = 10`, plus `gid` |
| Route record | `pl.routes[gid] = { pts: [[x, y]...<=8], i, n, ft, fx, fy, lg, na, fa, wt, live }` (`lg` leg serial, `na` arrivals on the leg, `fa` first arrival, `wt` last progress of a member still walking, `live` members walking it) | `gid, i` and point count when set |
| Open route | `pl.open`: the gid that `add` points go to (0 after a refused first point) | not hashed (it only decides what a later command does, the same on every machine) |
| Guard order | `{ k: 'guard', target, fx, fy, s }` | `ORDER_CODE.guard = 11`, plus `target` |
| Automatic repair | `repair` gains `auto, until` | `auto` when set |
| Build order | gains `gov` (hub id) | when set |
| Unit | `gov` (hub tag) | when set |
| Hub | `gov = { lv, ore, flux, surplus, sent, st, res, mem, rng, byYou }` (`res`: cached resource ids; `byYou`: rally set by hand) | `lv, ore, flux, rng` when set |
| Player | `govs` (sorted hub ids), `routes`, `prefs` (bit field), `seen` (seen memory), `patrolPts` (budget count) | `govs`, `prefs` when set |
| Game | `auto` ('off', 'basic', 'limited', 'full'), `noAuto`, `noGov`, `rethrow` (tests only) | setup, not hashed |
| Hiding (later) | `veil, stillSince, seen, unveilUntil` on eligible units | when set |

**[deep]** Deep Tier reserves `ORDER_CODE.cast = 9`, so patrol and guard take 10 and 11. Governor state needs no
serialisation: there is no snapshot in the sim, and a restored game replays the log.

### 8.3 Where the logic lives

- **New `src/sim/auto.js`** (pure: no DOM, clock or `Math.random`; part of the lockstep files): `patrolStep`,
  `guardStep`, `repairScan`, `supportScan`, `inSight` (one formula, imported by `vision.js`), ledger helpers
  (`credit`, `debit`, `clampLedgers`, `fund`, `committed`), the per-seat pass, the seen memory, the Upkeep module, the
  garrison controller, `runGovernors(game)`.
- **`game.js` gets only hooks:** two `case`s in `updateUnit` (built on the [deep] `attackMove`/`idle` bodies), the
  credit in `deliver`, the `o.auto` branch in `repair`, the `o.gov` branch at every placement error in `build`, the
  spawn tag, the hub hook in `kill()`, Back to work after `build`, the `source` argument of `applyCommand`, step phase
  1c, the five commands, hash fields.
- **`ai.js`:** the three seams and the `layers` flag (7.1). The seam refactor lands as its own commit, checked against
  identical AI hashes before any governor code.
- **Tick order:** phase 0 commands; 1 computer players; 1b `autoWorkers`; **1c governors**, only for seats with a due
  governor: one shared pass per seat that buckets that seat's units by `gov` and collects `committed`, then each due
  hub in `pl.govs` order. Upkeep thinks every 20 ticks; Defend and Full every 20 ticks, or every 10 while their base
  is threatened; offset `hub.id x 3`. The seen memory refreshes every 20 ticks per seat with a governor. Patrol, guard
  and repair run in `updateUnit`.
- **Client:** `card.js` (Patrol slot 8, Autonomy slot 11 and sub-card); `play.js` (Patrol armed mode in `commandAt`
  and the minimap, first-point guard rule, `MODE_HINT`, tap hints, cursors, hold-card buttons, throttled governor
  messages, Army, Idle and box-select filters, Alt route view); `render.js` (routes, tethers, badges, pips, all
  cached); `hud.js` (status lines, signatures, top-bar free-money tag, minimap pips); pause-menu settings and tip;
  end-screen line.

### 8.4 Cost per tick (8 players)

Measured on `main` (crit/think.mjs): Saltire, 8 Normal AIs, minute 8, 905 entities: **1.055 ms per tick**; one
`think()` costs **0.174 ms**.

| Piece | Cost |
|---|---|
| Patroller | Same as attack-move; the risk is flow-field churn, held by the point budget (2.7) |
| Guard | Free within 10 clear straight tiles; otherwise like `chase` |
| Engineer and caster scans | One small `forNear` every 10 ticks per patrolling, guarding or (with the setting) idle unit |
| Shared per-seat pass | One walk of the seat's units, only on ticks when one of its governors is due. `forNear` cannot replace it: `buildHash` skips resources (`owner < 0`, game.js:908) and units inside an extractor |
| Upkeep | Works from the bucket and the cached resource ids: far below one `think()` |
| Defend / Full | About one base-limited think every 20 ticks (10 while threatened). Worst case 24 governors x 0.174 ms / 20 = **0.21 ms per tick**, about +20 % over 8 Normal AIs, more only while bases are under attack |
| Seen memory | One pass per seat with a governor every 20 ticks |
| Unused | One falsy check per hook |

**Gates (absolute and relative):** on the Saltire reference with 8 Normal AIs plus every human-style seat at 2
governors (Upkeep and Full) and its full patrol point budget: mean tick **at most 1.30 ms** (+23 %), and no tick over
the run's existing peak by more than 25 %. **Rejoin:** replaying a 30-minute game with that load (session.js:125-133)
takes at most 25 % longer than without it. If a gate fails, the first lever is the Defend/Full interval, then the
3-hub limit.

**As built (A3 review):** `scripts/govload.mjs` runs the governor load (Cinder Saltire, 8 seats each with its main
base and an expansion on Upkeep or Defend, optionally raided) and reads the governors' own time through the phase hook
(`game.onPhase('gov')`). 16 Defend governors: 0.070-0.071 ms per tick (6.5 % of the reference measured the same day,
1.08 ms; so 1.15 ms against the 1.30 ms gate), 0.064 ms under raids; rejoin of a 30-minute game +5.9 %. A complete
base returns before building the computer's context. Rare governor ticks over 1 ms remain (`BACKLOG.md`).

**Peak gate, two readings (A4 review, decision for the user).** *Strict (additive):* the load's worst tick may not
exceed the reference run's peak by more than 25 % even when a governor spike lands on the reference's own worst tick,
i.e. reference peak + the governors' worst tick <= 1.25 x the reference peak. *Loose:* the load run's own worst tick
<= 1.25 x the reference run's worst tick in the same session. The strict reading is not met for Defend or Full (the
governors' worst tick, 7-19 ms wall on a busy host, is a large share of a 20-32 ms reference peak); the loose one was met
in the A4 completeness pass (worst ticks 52-98 ms against a reference peak of 46-108 ms) and in the review's session
(host load 4.5-5) only within noise (Full loads 17-41 ms against 20-32 ms; some runs over 1.25 x in wall time). The
worst governor tick in CPU time (`govload.mjs` `govCpuWorst`, added in the review) reads 8-14 ms, higher than wall time,
because `process.cpuUsage` counts the whole process (GC helper threads too), so it does not settle the question. The
means stand (governors about 11 % of the reference in the same session, gate +23 %). If the user wants the strict
reading, the levers in order: spread one seat's governors over different ticks (no two think on one tick; changes
Defend's timing, so the raid lab must be re-run), spread the seats' seen-memory refreshes, cap placement searches per
tick (`BACKLOG.md`).

### 8.5 Tests and gates

- **`commands.test.js`:** patrol and guard validation; first point always a new route; following points are ground
  points even on a friendly; cap 8; point budget; queued orders behind a patrol run after the current leg; a queued
  patrol replaces a trailing endless order; `auto`, `fund`, `pref` clamps and idempotence; `noAuto` refuses all
  three; `gov`/`auto` fields in a command are ignored.
- **`combat.test.js`:** kiting lab with one and with **two** raiders taking turns (the patrol never ends more than
  `sight + 2` from its leave point); give-up after 2 s; 3 s lockout; returning units take only targets in range; siege
  does not chase; guard answers an attacker of its ward; post radius; **group patrol over 10 laps** keeps one leg
  index; Engineers skip a target under fire on patrol but repair it on guard.
- **`economy.test.js`:** credit on delivery; debit on train, research, placement, repair; `clampLedgers` at every
  read; **invariants over 200 seeded random scripts, checked after every command and every tick:** every earmark
  >= 0, sum of earmarks <= bank at each read, lifetime spending <= credits + net funding; silent drop at placement
  when the hub is dead or requirements are lost; repair floor with no `err`; **a player's walking build always
  succeeds when the bank covered it at order time**, with a Full base spending beside it; Thornkin cancel returns the
  Grub, not money to the earmark.
- **New `automation.test.js`:** for each faction on 3 maps: from two Add funds taps (200 ore) and no workers, at least
  **20 workers by 6:00**; from 6 adopted workers and no funds, at least **20 workers by 4:30** (boot.py models
  200-225 s for this case and 270-310 s from funds alone); both extractors only once crewed; a supply structure only
  when free supply is short; Thornkin replace the Grub. Box-select plus gather at the base does not cause extra
  training. Overlapping bases on Heather Folds each own only their resources. Adoption never takes an idle worker
  after switch-on. Defend stays near its base and never researches; Full never builds a main building, a duplicate
  tech structure or a capital; waves only with Surplus set to waves, only surplus units, only to seen bases. Hub death
  during a Forge build and during a Thornkin morph. Salvage, level down, Off. **Caretaker take-over and release** keep
  every tag. No `err` from governors. Easy `autoWorkers` skips a governed hub. Supply reserve never taken. An unseen
  enemy air group changes neither the Full mix, nor attack readiness, nor the threat flag, nor the tower list, nor
  any status line. The governor exception path (with `rethrow` off: one message, governor off; with it on: the test
  fails).
- **`resume.test.js`:** rejoin and replay with every new command in the log.
- **`determinism.test.js`:** one script uses every new command in both runs; the integer walk covers the new state.
- **Recorded hashes unchanged:** `scenario.test.js:37`, `ai-micro.test.js:182`, `difficulty.test.js`,
  `aimatch --hash` on 6 maps x 4 seeds.
- **`card-slots.test.js`:** Patrol in slot 8 on every unit card for every faction; Forge worker card exactly 9;
  Autonomy sub-card at most 9; no hotkey collision on any card or sub-card.
- **gestures / input-mode tests:** Patrol armed mode with sticky Queue; guard by tap on the first point only.
  **`rooms.test.js`:** relay of the new commands; the `auto` lobby setting.
- **Strength gates (aimatch labs, 24 seeds):**
  - *Lower bound (useful):* a Defend base survives a 10-supply Normal raid at minute 8 in at least 70 % of seeds; a
    Full base with one base's income reaches its 40-supply cap by minute 12 in at least 80 % of seeds.
  - *Fair against a matched bot:* a Full base's army value at minute 12 is 70-100 % of a one-base Normal AI **capped at
    the same 40 supply** (compared on army value per ore spent, since the uncapped Normal army swings with its waves).
  - *Upper bound (no free player):* a seat that only takes 3 bases and turns on Full with Attack waves at each, doing
    nothing else, loses to Hard in at least 80 % of games on 6 maps, and to Normal in at least 60 %.
  - *As read in A4 (review, 2026-12-24):* the fair gate is checked on the total over the three factions (per faction
    97-101 %; a strict per-faction reading has Lumen in Deep Tier at 101 %, one point over), and each lab runs 36 games
    (the six two-player maps x three factions x seeds 1-2, so 12 per faction) where this list says "24 seeds". Both
    readings are written here so the user can pick the stricter ones (`BACKLOG.md`).
- **Performance:** the 8.4 gates, with path `stats` reported.
- **e2e (mouse and touch):** draw a 4-point patrol; an Engineer guards a Walker and repairs it; turn a base to Upkeep,
  add funds, read the status line; the two-press Full; the Autonomy sub-card on touch.

### 8.6 Hash safety ("unused means identical")

1. Every new field defaults to 0 or null and is hashed only when set (`u.gov` and `pl.govs` included, so a desync
   shows up early).
2. Every hook is a no-op on a falsy field (`d.gov`, `o.auto`, `o.gov`, `b.gov`, `pl.prefs`, `pl.govs`).
3. Existing AI presets run every layer; the computer AI never issues the new commands.
4. Settings are sent only when they differ from the sim default.
5. The `autoWorkers` changes are no-ops when no unit carries a tag.

---

## 9. Build plan within the Deep Tier milestones

Built on `deep-tier`, because M1 already rewrote `idle`, `attackMove`, `engage`, `hold` and `hashGame`, the
functions patrol and guard need. Every phase ends with `tools/check.sh` green, `npm run e2e` and `npm run shots`
compared before and after, and docs updated (README, how-to-play, TOUCH, DESIGN, the CLAUDE.md Rift section for
`auto.js`). Every phase that changes the sim ends running online games once, so phases ship inside Deep Tier
milestone deploys.

| Phase | Slot | Content | Size | Gate |
|---|---|---|---|---|
| **A0. Reserve** | now, with M2 | `docs/AUTOMATION.md` from this document; in ADVANCED.md reserve `ORDER_CODE` 10 and 11 and unit-card slot 8 (Patrol), and record the detection design in 12.3; TOUCH 2.2, 3.3, 4.3 rows; DESIGN 2.2 commands | S | review. **Done 2026-12-22** (ADVANCED.md 11.3) |
| **A1. Patrol and Guard** | ships in the M3 deploy | `source` argument of `applyCommand`; orders, group route records, leash circle, give-up, lockout, point budget; Engineer repair on patrol and guard; armed mode on mouse and touch; routes, tethers, Alt/Rings view, status lines; Army filter | L (about 400 sim, 450 client, 500 test lines) | recorded hashes unchanged; combat and command tests; path stats gate; e2e mouse and touch. **Done 2026-12-23** (ADVANCED.md 11.3, TEST_PLAN.md "A1 results"). Tests in `test/patrol.test.js` and `test/patrol-view.test.js` (not split over `commands`/`combat`); the siege no-chase rule waits for real siege units (M6, as that row says): no unit has a minimum range or the siege role yet. The ore floor counts the walking builds of the seat (`committed`), which A2's ledgers will replace. **Review fixes (2026-12-23):** a group waits for its slowest member at each point (2.1); a refused first point leaves no route open for Shift points, and Queue no longer counts the patrol it replaces against the budget (2.1, 2.7); a computer taking over a seat ends its patrols and guards (7.1); guards behind a moving ward use its flow field, and answer attackers of a unit ward from beyond 6 tiles (2.4); routes are drawn only on screen (2.6); an automatic patrol repair ends when the Engineer is hit or enemies come near (2.3); `stress.mjs --guard` (2.7); the Patrol tooltip names Forge Engineers; drawn panel glyphs; the Patrol line goes when the mode ends; the tap mark sits on the point's tile. Not changed: `rooms.js` keeps relaying the reserved `auto`, `fund`, `pref` (7.3, no server change; the sim ignores them until A2); the `committed()` cache and a dropped (rate-limited) first point are in `BACKLOG.md` |
| **A2. Upkeep and settings** | with M3 if ready, otherwise the next milestone deploy | standalone Upkeep in `auto.js`; `b.gov`, `pl.govs`, ledger and `clampLedgers`, `committed`, adoption and activity counting, resource ownership, supply rule, `inSight`, `kill()` hook; `auto`, `fund`, Take spare workers; sub-card, status lines, meters, badges and minimap pips, top-bar tag; Idle and box-select filters; `setup.auto` in server and client; `noAuto`/`noGov`; `autoWorkers` rules; `pref` and both settings | L-XL (about 450 sim, 60 server, 500 client, 600 test) | ledger invariants; worker gates (8.5) for every faction on 3 maps; no governor `err`; hashes unchanged; `campaignsim odds` unchanged; caretaker test. **Done 2026-12-23** (ADVANCED.md 11.3, TEST_PLAN.md "A2 results", BALANCE.md 12). Deviations: Upkeep lives in its own module **`src/sim/gov.js`** (not `auto.js`, which keeps Patrol and Guard; `auto.js` imports the ledgers from it), with `src/client/govview.js` (texts, Node-tested) and `govart.js` (cached badges); governor commands use source `'gov'`; Defend and Full show on the sub-card and are refused with "comes in a later update" (A3, A4); Chapter 1 battles set `scenario.noGov` in `buildBattle` (not hashed, so their hashes and `campaignsim` stand); a skirmish setup carries no `auto` (the sim's default is Full), an online one always does. The A1 interim ore floor now reads the ledgers (`max(100, committed) + earmarks`; a base's Engineer pays from its funds), and `committed()` is cached per seat and tick inside the sim (`committedNow`, dropped on every command and placement; the HUD calls the uncached `committed()`), which closes both A1 BACKLOG items. **Completeness pass (2026-12-23):** the salvage confirmation of a base on Autonomy says it switches off first (5.5); the room list tags a game whose setting is not the usual Basic ("No Autonomy", "Autonomy: Limited", "Autonomy: Full"; a lobby without the host's choice lists Basic, what a joiner gets, 7.3); the one-time Back to work tip counts a worker of yours standing idle beside a building it just finished or warped in (3.1). Depletion differs from 5.2 on purpose: with no other own base to send them to, workers above a falling target keep mining at the base (still earning) instead of standing idle; they are handed back, with "East base mined out", once the base has no ore and no running extractor (`BACKLOG.md`). **Review fixes (2026-12-23):** depletion sends a worker only to a base below its target (two full bases traded 2 workers a second forever); a base's resource list is recomputed when any main building finishes or dies, and only finished ones count; Back to work also covers the helpers of a shared site; Take spare workers to a hub without Autonomy untags the workers; a full base keeps 100 ore and gives the rest back (5.3); a base Engineer's repair puts your pending builds first; the sim refuses Take under the Off setting; a hub you set to Upkeep as a site completes with the normal line and sound; the Brood Nest's Grub is budgeted; the settings rest under a caretaker; the base's attack line is the attack alert; the panel keeps a governed hub's queue in view; the lobby explains the setting. See `TEST_PLAN.md` "A2 review fixes" |
| **A3. Defend** | after M3 (relies on generalised research and `hasTech`) | `ai.js` seams (own commit first, identical AI hashes), seen memory, garrison controller, `defend()` change, producer and tower caps, 3-hub limit | L | AI hashes unchanged; raid lab; seen-filter tests; performance gates with Defend. **Done 2026-12-23** (ADVANCED.md 11.3, TEST_PLAN.md "A3 results", BALANCE.md 13). The seams landed first as their own commit (`e1824e0`: `gov2` preset with `layers: 'def'`, `baseContext`, `moneyView`, `GOV_AI`, the ctx flags `paid`, `face`, `area`, and `defend()` treating patrol and guard like attack-move), with the 650 `aimatch --hash` games byte-identical. Defend lives in `src/sim/gov.js` beside Upkeep and uses `ai.js` only for its unit mix (`mixWeights` over the seen enemy mix), unit choice and building placement (`build` with an area filter and the facing); its own controller does the rest. As built: **order of spending** (one item per think, Upkeep's economy first until the base has 12 workers unless enemies are in its area): the producer (the faction's supply structure first if the seat has none, since the producer needs it), the garrison to 6 supply, the first tower, the garrison to 12, the second tower once enemies were seen in the area (`hit`); only the garrison while enemies are in the area; lost producers and towers are rebuilt. **Garrison** units are trained one at a time at the base's producer with its queue empty (your queue there goes first and its units are yours, `pq` tracks the governor's own item) and get a guard order on the hub (post = the hub's sight, 11 tiles); seen enemies within the area plus 6 tiles draw a sortie (attack-move to the nearest), a unit more than 10 tiles beyond the area walks home, and, found by the raid lab, **the garrison falls back to the hub** while its own power is below 1.2 times the seen threat's (towers count 250 each; the first version counted them only for a fight inside the area): before that rule Thornkin against a Thornkin raid on Heather Folds lost 4 of 6 runs by meeting the raid in the open piecemeal. A Forge base keeps one Engineer on guard at the hub (it repairs, 2.3). **Seen memory** (`players[s].seen`, not hashed, rebuilt by every client the same way): the whole-map part (the armed enemy types seen in the last 2 minutes for the mix, enemy structures until seen gone for the facing) is refreshed every 100 ticks per seat with a Defend base; threats near a base are checked at each think against the team's sight of that tick (`seenNow`, the spatial hash, `vision.js`'s rules), which is exact and cheaper than the planned 20-tick whole-map refresh (the measured cost of that refresh was a third of the governors' time). Towers and the producer face the nearest seen enemy structure (else unit, else the map centre, `ai.js` `front()`); both corners of every placement must be inside the base area. **Level changes:** raising Upkeep to Defend posts the activation line with what it adds (since the A3 review it also adopts your producer, towers and idle units in the area, 5.5); lowering drops the pending defence builds, hands the garrison to you idle, untags the producer and towers, returns the guard Engineer to work, gives back the flux and posts "East base lowered to Upkeep: 8 units are yours". The 3-base limit counts Defend and Full together. **Ledgers:** flux has its own `gotF`/`spentF` pair and invariant (the A2 open point). **Hook guards:** every governor hook that runs inside `step()` (credit, placement, spawn, repair payment, hub loss, list refresh, the end-of-step clamp, Back to work) is wrapped like `think()`: an exception switches that governor off with one message (A2 open point). The Defend icon adds a small shield to the cog. Computer players never use it; Easy plays Classic. Lobby: "Limited" allows Defend; "Full (later update)" plays like Limited. Not changed: the raid lab uses a scripted raid (the Normal computer's mix, attack-moving onto the hub from beyond the area at 8:00-8:45, its side turned by seed), not a Normal computer's own raid (`BACKLOG.md`). **Completeness pass (2026-12-23):** Off and salvage on a Defend base hand the garrison back idle with one line and send the guard Engineer back to mining (5.5); the switch-off after a governor error is itself guarded (`failGov` in both catches of `runGovernors`; its fallback clears the base's tags); Add funds works with free flux alone; a stale end timer of a campaign battle view no longer ends the next battle (found by the full e2e run); hashes, Chapter 1, `campaignsim odds` and the raid lab (Classic and Deep Tier, 24 seeds each, 645 of 648) re-run on the final code; the 8.4 peak measured (`TEST_PLAN.md` "A3 completeness pass", `BACKLOG.md`). **Review fixes (2026-12-23):** the raid lab counts a base as held only if at least half its workers and hub health are left (the old count hid bases whose workers were all killed: Thornkin against Thornkin really held 64 %); retuned with it, the garrison goes beyond the area only while its units are at least twice the seen threat (`sortieAt`), and a Skitter-only garrison gets both Thorn Spines at once (625 of 648 held, Classic and Deep Tier, run for run; the weakest pairing 79 %); switching Defend on (or raising to it) adopts your own producer, towers and idle units in the area, so Off and on again no longer builds a second producer and tower; threats count only what the garrison or a tower can hit (Skitters stood under a Hawk outside the area for good) and an idle unit at the point is not re-ordered; with no room for a tower the garrison still fills ("Garrison full · no room for a Gun Turret in the base area") and the 100-ore cap applies; a complete base keeps only the flux of one replacement unit, and flux funds are clamped to the flux cap after each think (a mined-out base kept 300); each limit counts only its target level; a unit trained under a caretaker is left free for it; Defend's activation line puts the cost first (it was cut off on phones); `scripts/govload.mjs` commits the 8.4 load measurement (the governors' time through the phase hook 'gov'), and a complete base returns before building the computer's context (-11 % governor time); texts: "stays near its base", "a second once enemies have come into the base area", the lobby's Limited line; `npm run e2e` waits for the server before deleting its data folder. See `TEST_PLAN.md` "A3 review fixes" |
| **M4. Casters** (Deep Tier) | - | **Added to M4:** caster step-toward-wounded on patrol and guard; patrol never casts aimed spells | - | M4 gates + a patrolling Fitter, Grafter and Cantor each heal a wounded unit in a lab. **Done 2026-12-23** (ADVANCED.md 11.3): on patrol and guard a support caster (`T.support`) scans every 10 ticks for a wounded friend its automatic heal can mend (Weld: a damaged own machine; Refrain: a unit missing shields; Sapflow: a hurt Thornkin unit) within 6 tiles of where it left the route (a guard: of its ward, the ward first) and walks to within its heal range, never chasing enemies; patrol and guard never cast aimed spells (no code issues `cast` for a human's units). `test/abilities.test.js`: a patrolling Fitter, Grafter and Cantor each heal a wounded unit, a guarding caster heals its ward and does not chase. The detection auras of 4.3 (Survey Lamp, Scent Fronds, True Pitch) stay with C1 |
| **M5. Utility** (Deep Tier) | - | **Added to M5:** pack-first for patrol; Jackrig anchoring on patrol; Heliostat stays folded. **Done (2026-12-24, [deep]):** a deployed form given a patrol or guard packs first and keeps the queue (`game.js` `deployedOrder`); a mobile Jackrig on patrol anchors on the sim's own test (`abilities.js` `patrolAnchor`, called from `auto.js` `patrolStep` ahead of the scan), the anchored one stays while a flyer was within 12 tiles in the last 3 s (`anchoredPatrol`, `o.aw`) and fires from there, then packs and resumes the leg; card line "Patrolling · anchored (air)" (and "Patrolling · anchoring (air)" during the switch, `routes.js`). The Heliostat row waits for M6 (no unit yet). **M5 review:** the air test is 10 tiles (the anchored reach plus one; 12 let a scout flyer out of reach park a patrol for good), and ground units within 5 with no flyer in reach pack it at once; standing anchored refreshes the stuck timer (`o.bt`), so the patrol no longer skipped its point ("point N unreachable, skipped") when it walked on; "(air)" only for the patrol's own anchoring (`air` on the switch); a pack-first under way is no longer restarted by repeated orders (a Defend garrison re-orders every 10-20 ticks); Shift+D behind a Patrol or Guard is refused with the reason, since both undid it at once | - | M5 gates + patrol tests for deployed forms: `utility.test.js` (pack-first patrol, anchoring on patrol and resuming the leg without a skip, the status lines, a pack for ground units close, guard and pack-first under repeated orders, Shift+D refused on patrol and guard), the M5 determinism fight (a Jackrig on patrol) |
| **A4. Full, Surplus switch** | after M5 (needs the roster up to tier 2.5; siege and tier 3 join as M6/M7 land) | full layer, seat-wide tech counting, limited research, up to 3 producers, 40-supply cap, Surplus (Keep, Reinforce, Attack waves), end-screen line | M-L, plus CPU-hours of `aimatch` | the three strength gates (8.5); never a main building, duplicate tech structure or capital in 48 games; performance gates with 8 x 2 governors. **Done 2026-12-24** (ADVANCED.md 11.3, TEST_PLAN.md "A4 results", BALANCE.md 16). Full lives in `src/sim/gov.js` beside Defend (`fullSpend`, `fullProducer`, `fullResearch`, `fullArmy`, the wave and Reinforce helpers, `mainRally`) and reuses `ai.js` through the A3 seams: a `gov3` preset (Normal's mix rules, `maxProd` 3, tier 2, `layers: 'full'`: producers, towers, labs and, where `gov.js`'s own spot search finds no room, supply structures; never a main building or a tier-3 structure), `baseContext`, `moneyView` and `GOV_AI` (now also `usable`). Casters and utility units: `mixWeights` gives them their Normal weight at layers `'full'` (Defend's `'def'` still none, so Defend and the raid lab are unchanged). **As built, order of spending** (one step per think, after the economy's first 12 workers, unless enemies are in the area): the first producer (supply first if the seat lacks it), the first tower at 6 army supply, the faction's lab if the seat has none, the tech producer (Foundry, Bone Pit, Resonator) if the seat has none and the base can pay it without saving (the computer's opening), the army at every idle producer of the base up to 40 supply (one item per producer, your queue first; `pqs` lists its own items), a further producer (up to 3) only while every producer is busy and it can be paid without saving (`fullProducer`: the producer whose units the mix wants most per producer it has; a tech producer only while the seat has none), the second tower once enemies came into the area, then research. **Seat-wide counting** (`seatPass`: `P.have` counts finished structures, sites and unplaced build orders of the seat by type; `techType`): the lab, the research structures and the non-basic producers (Armory, Foundry, Airstrip; Mutation Pool, Bone Pit, Spire; Archive, Resonator, Skyloom) are never built a second time; the basic producer counts per base. **Research** (`fullResearch`): Weapons and Armor I-II and the Deep Tier research whose effect types the base fields (or the whole faction), at any idle finished lab of the seat (`canResearch` in the kit), from base funds, never saving for it, one item at a time per base, once its army has 8 supply; `lab.res.gov` names the base for your research button ("East base is researching Weapons I"); level III needs the tier-3 structure, which A4 does not build. **Army and Surplus** (`fullArmy`): the first 12 supply at home (lowest ids) are the garrison (Defend's controller); the rest is the surplus. Keep holds it at the garrison's post; Reinforce hands units not fighting to you (at least 2 supply together, only while no enemy is in the area) and attack-moves them to your main rally (`mainRally`: the rally of your first producer not on Autonomy, else 9 tiles from your main base towards the map centre), and the base trains their replacements; Attack waves launches the surplus (no Jackrig) at 16 supply onto the nearest enemy main building in `pl.seen.bld` (never one nobody has seen: "Attack waves: no enemy base seen yet"), re-targets the next seen one when its target is seen destroyed, brings the wave home (guard on the hub) when none is left or below a third of the power it left with, then waits 30 s. The Surplus command (`{t:'auto', ids, surplus}`) carries the target state; it is refused below the lobby's Full and on bases not on Full; `sp` is hashed with `mixIf` (unused means identical). **Supply** for its army goes inside the area or, where the area is full, up to 3 tiles beyond it (`areaFilter(b, 3)`, deviation from "inside the area"); with no room at all the card says "No room for a Habitat in the base area" instead of "complete". Units sent by Reinforce are yours and use your supply. **Level changes:** Defend to Full adopts up to 3 producers and 40 supply of idle units in the area; Full to Defend keeps one basic producer, two towers and a 12-supply garrison at home and hands the rest to you (units away keep their orders), drops Full's pending builds and resets the Surplus; labs are never adopted or tagged (Full uses yours in place). **Hard's unit tactics and the computer's worker defence are not used** (deviation from 5.2 "Under attack"): both read the units around a unit directly, which would be a map-hack on a human seat; the garrison, the army at home and the towers defend. **Capital units** do not exist yet (M7); `gov3`'s tier 2 already keeps tier-3 units and structures out. **BACKLOG items:** a Jackrig of a Defend or Full base is never put on guard (the guard packed it); it stands at the hub and the sim's own automatic anchoring answers flyers (test in `full.test.js`); Full trains casters where they have work (a Defend garrison still none). **Client:** sub-card slot 3 Full (F, two presses on every input: "This base will build, research and fight with its own funds"), slot 7 Surplus (E; the face shows the state the press sets; locked until a base is on Full); the Full icon adds a gold pennant, the Surplus icons are a ring round a base, units walking to a flag and a red double chevron at a tower (cached like every action icon); the lines add "Army 18/40 supply · Surplus: Keep" and the statuses research, waves and Reinforce; the end screen lists "Autonomy: 2 bases, peak Full, 9 min · 4 patrol and 1 guard orders" per player (`players[s].stats.auto`, not hashed). Online: the lobby's Full is live; `rooms.js` refuses `surplus` below Full. **Labs** (`scripts/fulllab.mjs`, 6 two-player maps x 3 factions x 2 seeds per mode and tech): cap 36 of 36 by 12:00 in Classic and in Deep Tier (mean 8.1-9.0 min); fair 99 % in both (per faction 97-101 %; the one-base Normal capped at 40 supply by cancelling, research counted as army value); abuse (3 bases on Full with Attack waves, nothing else) never won against Hard or Normal in 36 games each, also with both expansions given free at 0:00 and the enemy base seen from 3:00 (42 and 44 waves launched; Deep Tier 37 and 35); never a main building, duplicate tech structure, tier-3 structure or capital in the 360 Full games of the final runs, no `err`, no governor error. The Defend raid lab still holds 625 of 648 (Classic and Deep Tier, line for line). Performance (`scripts/govload.mjs --level 3`, 16 Full governors on Cinder Saltire): the governors 0.126 ms per tick (0.151 with Attack waves), so the 8.4 reference plus the governors is 1.18-1.21 ms against the 1.30 ms gate; the whole tick of that game is 1.66 ms because it holds 1,235 entities (sixteen 40-supply armies), see `TEST_PLAN.md` "A4 results". **Completeness pass (2026-12-24):** Off on a Full base no longer stops a wave where it stands (units away keep their orders, as when the level is lowered; 5.5), research a Full base started at your lab is yours after Off or a hub loss, and two Full texts say "army"; new tests for the 8.5 items A4 had covered for Defend only (no map-hack with an unseen air group in Deep Tier, hub loss with a wave and research under way, caretaker, an exception inside a Full think); the 8.4 gates A4 had not measured: `govload.mjs --patrol` (the whole patrol point budget) and `--ai normal` (the reference in the same session): Upkeep plus Full per seat with the patrol budget about +16 % over the reference (gate +23 %), rejoin +8.6 % (gate 25 %), the worst tick below the reference run's own peak (strict additive reading unmet, as for Defend); the whole `npm run e2e` (64 steps) passes; hashes, Chapter 1 and `campaignsim odds` re-run on the final code (`TEST_PLAN.md` "A4 completeness pass"). **Review fixes (2026-12-24):** a mined-out base still runs its garrison, Surplus and waves (a wave under way never ended and its survivors stood idle, tagged, at the enemy base); Reinforce never sends a Jackrig (it gave the base's anti-air away), the garrison's controller keeps it; the Surplus, the wave's size and the wave cooldown are hashed each under its own tag (the Surplus shared a tag with the seat's settings); lowering Full to Defend frees research the base started and hands Full's item at the kept producer to the garrison (`pq`); a wave that comes no closer to its target in 90 s (and is not within 12 tiles of it) comes home; the Surplus command's wave end is guarded like every hook; under repeated raids the base still gets its tech producer (the last of the 3 producer places is the tech producer's while the seat has none and the mix wants its units: a third Barracks took it and no Jackrig was ever trained) and the tech producer needs the mix to want one of its units; a Full base reads caster work from the 2-minute seen memory (`S.foeMem`) and the Carillon's from the seen light melee units (`S.foeSwarm`: it was never set, so no Carillon was trained), both only through `baseContext`; the hold card never runs off a short screen (its body scrolls, the buttons stay); the Surplus button marks the state in force; leaving Full takes two presses while the base has an army; texts ("scout one to start", a Thornkin activation line with both Thorn Spines, research a base finished as "East base: Weapons II complete" without the sound, the end screen's "Commander · Autonomy: ...", the status names the unit just queued, no "Needs workers or funds" beside just-adopted workers). Not changed: Thornkin's Grafter and Burrback lose the Den's queue to Spitters under Normal's greedy rule (`BACKLOG.md`); the 8.4 peak reading is the user's (8.4). See `TEST_PLAN.md` "A4 review fixes" |
| **M6. Siege** (Deep Tier) | - | **Done (2026-12-24, [deep]):** siege units on patrol and guard never chase (`auto.js` `SIEGE`, `siegeFight`: a target only within weapon range + 1 tile, fired at only in range, dropped inside the minimum range, the route walked on when nothing is in reach); the Heliostat patrols and guards folded and never unfolds on its own (its form switch has no `auto`); Engineer auto-repair skips a Shaken ward or structure (`shaken`). Full builds the seat's tier-3 structure once (Deep Tier, after 10:00, with the lab and tech producer up, when its army is full or every producer busy; a base whose army is full saves for it; up to 3 tiles beyond a crowded area), researches Weapons and Armor III there, and trains Breakers and Sowers by Normal's siege rule (never the Heliostat: nothing on a governed base would unfold it); a Full base's first caster, utility or siege unit goes ahead of line units once its army has 20 supply (`ai.js` `fullFirst`: Thornkin's Grafter and Burrback lost every slot to Spitters, A4 review). Labs re-run: cap 36/36 (Classic and Deep Tier), fair 96 % Deep Tier and 99 % Classic, abuse and never in `TEST_PLAN.md` "M6 results". **M6 review:** Defend and Full no longer adopt your idle Heliostat (folded or unfolded): the garrison put it on guard, which folded an unfolded one and never unfolded it again; a unit whose form switch is manual stays yours (`gov.js` `adopt`, a `full.test.js` case). The folded Heliostat's glint no longer targets structures, so it never walks up to a tower on patrol, guard, idle or attack-move | - | met |
| **M7. Pinnacles** (Deep Tier) | - | **Added:** Gloriole cover rules on patrol and guard; capital repair cap with auto-repair. **Done (2026-12-25, [deep]):** a patrolling Gloriole never covers (`isSettled` is false while its first order is a patrol; the card reads "Covering Light: off while patrolling (Guard lets it cover)", reworded in the M7 review); on guard it settles whenever its ward stops (`capitals.test.js`); Engineers on patrol, guard or Upkeep repair a pinnacle at most two at once (`auto.js repairScan` skips a capital with two repairers, `game.js` lets two per tick work: `CAP_REPAIRERS`); a governed base (Upkeep, Defend, Full) never trains a pinnacle and never adopts yours (`gov.js`: the approved decision "Full bases never build capitals"), and a producer that trains only pinnacles (the Crane Hall) is not one of Full's 3 producers. Strength gates re-run: raid lab 625 of 648 (Deep Tier and Classic), Full labs (`TEST_PLAN.md` "M7 results") | S | their own gates; strength gates re-run |
| **C1. Hiding and detection** (H1 in `ADVANCED.md`) | after M7 (decision 5 changed: approved 2026-12-22) | Lie low on Hold for ranged units; `seen` masks; contact, main building, tower and caster detection; `seenBy` on the client; AI and governor reactions; tips. **Done (2026-12-25, [deep]):** `src/sim/veil.js` (rules, scan, `hiddenFrom`, `ambushAt`), checks in `game.js`, `ai.js`, `gov.js`, `auto.js`; client `veilview.js` (texts, reveal watch, tip flag `rift.veil.v1`) and `veilart.js` (shimmer, eye mark, dashed ring, cached), `render.js`, `play.js` (picking, hover and touch hold, director, selection prune, tip), `hud.js` (card lines, shimmer card on `#inspect`, minimap), `casting.js`, `card.js` (Hold tooltip); `scripts/lielab.mjs`, `stress.mjs --lie`; gallery `veil`, `veil-far`, `veil-live`. **Deviations:** (1) `seen` has one bit per seat, and a team's seats always share them (`teamBits`), so the 8-bit mask and "per team" behave the same; (2) the four fields are 0 on every entity (one object shape) and set only on units that can lie low; (3) "reveals it for 5 s" is built as "restarts its 5 s quiet time", and `unveilUntil` (5 s after it came out by firing, casting or being hit; moving out does not set it since the review fixes) serves the reveal ring and the computer; (4) moving ends Lie low until Hold is pressed again, a cast queued in front of Hold reveals the caster while it runs, automatic heals and auras do not reveal, a separation push is not a move; (5) the scan is a 3-tile neighbourhood for contact plus a per-tick list of the entities that see farther (towers, main buildings, casters), not one 9-tile `forNear` per unit (that cost 12 % of a crowded clash); (6) "no attacker targetable within 10 tiles" is read as an ambush, since firing always reveals: a unit or structure hit in the last 2 s with an enemy that can lie low within 10 tiles that is hidden from the seat or came out of hiding less than 5 s ago; the answer lasts 3 min and, beyond 4.5, moves the rally point inside the main building's detection when it lies within 10 tiles of the ambush, sends the army (8 supply or more) onto the spot while nothing else threatens, and builds the caster's lab when it is the one missing requirement (a Defend base adds the caster only once a lab stands; it builds no labs); (7) the Rift Pulse shows no dot for a hidden unit; (8) eligible by the 4.2 rule: Rifleman, Grenadier, Fitter (Forge), Spitter, Burrback (Thornkin), Lancer, Cantor (Lumen); never a Grafter (its weapon is short); (9) completeness pass (same day): the Jackrig's anchor and pack check, the Shed Thorns trigger and the Weld and Refrain effects respect hiding too (`veilEvents`); (10) review fixes (same day): an attack order whose target lies low ends for a unit with two forms too (a Heliostat no longer folds and unfolds forever: `formHits` and the deployed attack check hiding); `smart` and `rally` filter only enemies lying low (`hiddenTo`), so own and allied units lying low stay rally targets, and a rally never follows a hidden enemy; units still on the player's Hold start lying low again when a computer that covered the seat lets go; moving out of hiding no longer counts as an ambush for the computer; the ambush check is skipped in games where nothing ever lay low; a right click or tap on a shimmer attack-moves; the tip shows on phones; the touch info card of an enemy that hides closes; one reveal phrase everywhere. Names checked (Survey Lamp, Scent Fronds, True Pitch, Lie low): no well-known game uses them | XL | Classic identical; ADVANCED 11.2 balance gate in Deep, per faction; every audit-11 site covered by a test; Easy and Normal never lose to an ambush they could not see in a lab. **Met:** see `BALANCE.md` 19 and 19.1 and `TEST_PLAN.md` "H1 results" and "H1 review fixes" (the lab plays each game hiding and control, also with a pushing army, so it can fail) |

All together this is about two or three more Deep Tier milestones of work.

---

## 10. Risks and decisions

### 10.1 Risks

| Risk | Mitigation |
|---|---|
| Flow-field churn from many patrols | Per-player point budget from the cache size, nearest-walkable points, shared group routes, free short legs, path-stats gate |
| A starved field makes a patrol skip legs | Legs end only on real arrival; a starved field means wait, not arrive; skips are shown |
| Seam refactor changes AI behaviour | `layers` defaults to all; recorded hashes block merge; the refactor lands as its own commit; Upkeep never uses `ai.js` |
| Governor and player fight over units | `source` argument (only your input untags), gather-at-base keeps the tag, activity counting, Army/Idle/box filters, your queues and rallies go first |
| Caretaker or forged commands change tags | Tags set only by the wrapper after `applyCommand`; never read from a command |
| Silent stalls (the "sector sits on money" problem) | Every waiting state shown with its reason and number; activation preview; coloured badges on map and minimap |
| "Why can't my base spend? I have 600 ore" | The meter shows the spendable amount; the status line says "you spent the rest" or "your order comes first"; the top-bar tag shows what is set aside |
| Automation spends money the player meant for something else | `committed` comes first for bases and for automatic repair; caps; supply reserve; silent repair floor |
| Per-tick cost and rejoin time | Shared per-seat pass, cached resources, 20-tick thinks, 6/3 hub limits, absolute and rejoin gates |
| Map-hack on a human seat | Seen memory with `vision.js`'s exact rules for every whole-map read |
| Full too strong online, or too weak to matter | Three strength gates, lobby setting (default Basic against humans), 3-hub limit, waves opt-in, no capitals |
| An exception freezes every client | try/catch per governor think, deterministic shut-off, `rethrow` in tests, fuzz scripts |
| Card overflow on phones | Patrol and Guard share one button; Autonomy is a sub-card; 9-button test |
| Deep Tier interplay (Shaken, Rotted, capital repair cap, Jackrig, Gloriole) | Each listed in 2.2 and 2.3 with a test in the milestone that adds the mechanic |
| Each phase ends running online games once | Ship phases in Deep Tier milestone deploys |
| Hiding scope creep | Design only until decision 5 changes; own milestone and gates |

### 10.2 Decisions (recommended option first)

| # | Decision | Options | Recommended |
|---|---|---|---|
| 1 | Where to build | (a) on `deep-tier`, phases inside milestone deploys; (b) on `main` first | **(a):** M1 already rewrote the functions patrol needs |
| 2 | Patrol shape | (a) back and forth for 2 points, loop for 3+; (b) add a ping-pong option | **(a)** |
| 3 | Chase rule | (a) fixed leash circle `sight + 2` around the leave point, give up after 2 s, 3 s lockout; (b) plain attack-move | **(a)** |
| 4 | Queue orders behind a patrol | (a) run after the current leg (the patrol ends at the next point); (b) refuse | **(a):** works with touch's sticky Queue |
| 5 | Patrol and Guard buttons | (a) one Patrol button, first point on a friendly = guard; (b) two buttons | **(a):** fits the Forge worker card |
| 6 | Auto-repair scope | (a) Patrol, Guard, and an opt-in idle setting, floor `max(100, committed)`; (b) per-unit toggle | **(a):** no slot for (b) |
| 7 | Budget model | (a) earmark in the shared bank, clamped at every read, your pending builds first; (b) separate wallet the player cannot touch | **(a):** cannot overspend, no change to cost checks |
| 8 | Bootstrap | (a) Add funds + adoption at switch-on + Take spare workers; (b) automatic starting grant; (c) none (deadlocks) | **(a)** |
| 9 | Settings defaults | (a) off in the first release, with a tip; (b) on in the client | **(a)** |
| 10 | Level 1 supply | (a) build supply only when the seat's free supply is short; (b) only report "Needs supply" | **(a)** |
| 11 | Caps | (a) 300/0, 600/300, 1,000/600 with surplus sent home; (b) a base keeps everything | **(a):** money should not pile up unseen |
| 12 | Level 3 surplus | (a) one switch Keep / Reinforce / Attack waves, Keep by default, waves only with lobby Full, surplus units only, seen bases only; (b) never attack; (c) always, like a bot | **(a)** |
| 13 | Level 3 roster | (a) everything except main buildings and capitals, 40-supply cap; (b) also capitals; (c) up to tier 2.5 only | **(a):** close to "all a bot's capacity"; capitals (2 per player) stay your call |
| 14 | "In sight of the centre" | (a) the hub's 11-tile circle in the sim with the fog formula; (b) anything the player sees | **(a)** |
| 15 | Hiding model, if approved | (a) Lie low on Hold for ranged units, symmetric, Deep Tier only; (b) one new Forge unit (ADVANCED 12.3); (c) one hider per faction | **(a)**, built in C1 (2026-12-25) |
| 16 | Hiding now | (a) no; design detection now, build in C1 after M7 if approved; (b) build with automation | **(a)**: approved 2026-12-22, built in C1 (2026-12-25) |
| 17 | Timed reveal | (a) designed, not built until a hider that stays hidden while firing is approved; (b) build with C1 | **(a):** Lie low already breaks on firing (C1 built without it) |
| 18 | Autonomy on the main base | (a) allowed; (b) remote bases only | **(a):** Upkeep is the best "auto workers" for casual and touch players |
| 19 | Online availability | (a) lobby Off / Basic / Limited / Full, default Full vs computers and Basic vs humans, shown in the room list; (b) always Full | **(a)** |
| 20 | Names | (a) Upkeep / Defend / Full with pips, "Add funds" (not "Fund", too close to "Full"); (b) Level 1 / 2 / 3 | **(a)** |

Open questions for the user: should Reinforce go to the main rally (proposed) or a point you pick; should Full be
allowed capital units (decision 13 b); and do you want hiding at all (a yes or no now; the build would come after
M7)? **All three answered 2026-12-22** (the main rally; no capitals; hiding yes, built in C1 on 2026-12-25).

---

## 11. Originality

Rift Command is an original game. Patrol, guard, attack-move, rally points, saturation targets, idle-worker filters,
autocast-style passive heals, detection towers, timed reveals and concealment that breaks when a unit acts are generic
genre mechanics and are used only as mechanics.

Avoided on purpose:

- **Names:** no Observer, Overseer, Raven, Science Vessel, Oracle or Revelation, Scanner Sweep or ComSat, Missile
  Turret, Photon Cannon, Spore Crawler, Dark Templar, Banshee, Lurker, Shadowmeld, Stealth Tank, Dust of Appearance,
  Sentry Ward, Sensor Pod, Omni sensor, MULE, Chrono Boost, Quick Macro or stealth forest.
- **Signature kits:** no always-cloaked melee assassin of a psionic faction, no swarm overlord that morphs into a
  detector, no orbital scan called from the human faction's main building (the reserve reveal sits on towers, for all
  three factions), no stealth tank plus stealth generator, no burrowing swarm as the swarm's stealth. Hiding is one
  symmetric rule (Lie low on Hold) instead of faction-specific cloakers.
- **Systems:** no radar/optical/omni sensor triad, no copied reveal-distance tables, no terrain stealth zones, no copy
  of any game's macro panel layout.

Every new name comes from this game's fiction: the Forge are a drill corps (Survey Lamp, Starshell, the yard foreman),
the Thornkin a living thorn swarm (Scent Fronds, Pollen Burst), the Lumen crystal minds working through resonance and
light (True Pitch, Clear Chord). "Autonomy", "Upkeep", "Defend", "Full", "Add funds", "Take spare workers",
"Surplus", "Reinforce" and "Lie low" are plain English words, not borrowed feature names.

---

## Appendix A. Review log

Two reviews of revision 1: **E** = engineering (checked against `main` 5413383 and `deep-tier` 2f51d00, scripts in
`crit/`), **P** = player, balance and fairness (timing model `boot.py`). Each finding, what changed, and where.

### A.1 Engineering review

| # | Sev. | Finding | Outcome | Where |
|---|---|---|---|---|
| E1 | H | Untag-on-command cannot tell the player from the AI or caretaker; tags readable from forged commands | **Fixed:** `source` argument, only human input untags; tags set by the wrapper after `applyCommand`, never read from a command; "names a unit" = `ids` only | 5.4, 7.1, 8.1 |
| E2 | H | Per-tick cost underestimated; `forNear` cannot find resources or units inside extractors; +15 % gate impossible | **Fixed:** shared per-seat pass, cached resource ids, thinks every 20 ticks (10 when threatened), Upkeep cap 6 hubs, measured figures, absolute + rejoin gates | 5.1, 8.3, 8.4 |
| E3 | H | Three infeasible gates (Upkeep timing, strength vs uncapped Normal, waves dead at the cap) | **Fixed:** worker gates from 200 funds / 6 adopted workers; strength compared with a supply-capped Normal; waves use surplus only with their own threshold; Reinforce contradiction removed (Surplus switch) | 5.2, 7.1, 8.5 |
| E4 | M-H | Flow-field churn; stress setup overflows the cache; starved field skips legs silently | **Fixed:** per-player point budget from `cacheMax`, nearest walkable tile, starved field = wait, real-arrival rule, path stats in the gate; corrected the "snap to reuse fields" reason | 2.1, 2.7 |
| E5 | M | Earmark invariant breaks between clamps | **Fixed:** `clampLedgers` at every read over the hashed `pl.govs` registry | 5.3 |
| E6 | M-H | Hub loss has no trigger | **Fixed:** hook in `kill()` (also covers completed salvage) | 5.5 |
| E7 | M | Garrison on guard conflicts with `army()`/`sendHome` | **Fixed:** own garrison controller; `army()` sees only surplus units and the base's producers | 5.2, 7.1 |
| E8 | M | Seen-only filter incomplete; must copy `vision.js` rules | **Fixed:** per-seat seen memory every 20 ticks with vision.js rules; every whole-map read listed; status lines use it | 5.7, 7.1 |
| E9 | M | Full would build duplicate tech structures | **Fixed:** tech/lab counted seat-wide, producers per base, research at any idle lab, limited list | 5.2, 7.1 |
| E10 | M | Phase order: Upkeep reused ai.js before the seams existed | **Fixed:** Upkeep standalone in `auto.js`; seams from A3; governors never use `workers()` fallback | 7.1, 9 |
| E11 | M | Counting workers by tag over-saturates | **Fixed:** count by activity; tag only means "may command" | 5.2, 5.4 |
| E12 | M | Resource ownership overlaps (Heather Folds) | **Fixed:** nearest own governed hub, exclusions for enemy/allied hubs and occupied vents | 5.1 |
| E13 | M | Patrol: two kiters, group drift, shared `pts` mutation | **Fixed:** fixed leash circle, return-only-in-range, shared route record with one leg index, copy on write | 2.1, 2.2, 8.2 |
| E14 | M | Base repairs starve the base | **Fixed:** floor at the next planned item's cost | 2.3 |
| E15 | M | Later errors (placement, repair) not suppressed | **Fixed:** `o.gov` / `o.auto` branches at those sites | 2.3, 5.3 |
| E16 | L | Hash `u.gov`/`pl.govs`; Fund `id` vs `ids`; `noAuto` sim refusal; arm on unfinished hub; use `e.lastNode`; rethrow test mode; `inSight` as lockstep code | **All fixed** | 3.1, 5.1, 5.5, 8.1, 8.6 |
| - | - | Effort table; ship A1 inside the M3 deploy | **Adopted** | 9 |
| - | - | Test gaps (caretaker, resume, Heather Folds, seen filters, hub death mid-build/morph, Thornkin cancel, 10-lap group patrol, path stats, exception path, touch e2e) | **Added** | 8.5 |

### A.2 Player, balance and fairness review

| # | Sev. | Finding | Outcome | Where |
|---|---|---|---|---|
| P1 | H | A governor can make the player's walking build fail; repair too | **Fixed:** `committed` comes first; repair floor `max(100, committed)`; status line; economy test | 2.3, 5.3, 8.5 |
| P2 | H | Earmark and Fund invisible on phones; Release useless | **Fixed:** top-bar free money + "+N bases" tag only while earmarks exist; Release replaced by Take spare workers | 5.3, 5.6 |
| P3 | H | Double counting after takeover overtrains | **Fixed:** activity counting, gather-at-base keeps the tag, box-select filter | 5.2, 5.4 |
| P4 | H | Patrol near own buildings turns into Guard | **Fixed:** only the first point without Queue can be Guard; queued and minimap points are ground; cursor and tap hint | 2.1, 2.4, 6 |
| P5 | H | Sticky touch Queue traps patrols | **Fixed:** first point always a new route; queued orders run after the current leg; queued patrol replaces an endless order. Decision 4 changed | 2.1, 6.2, 10.2 |
| P6 | H | Army (F2) cancels every patrol | **Fixed:** Army skips patrolling and guarding units and says how many | 5.4 |
| P7 | M | Leash creep; unreachable attackers | **Fixed:** leave point kept through chained jobs; return before new targets; status line | 2.2 |
| P8 | M | Repair walks Engineers into fights; Guard caps; mixed groups; allies and bio | **Fixed:** safety rule on patrol/idle, Guard exempt, non-combat units wait for the group, ally and bio wording | 2.2, 2.3 |
| P9 | M | Upkeep gate impossible; slow new base | **Fixed:** gates rewritten; Take spare workers added | 5.3, 5.6, 8.5 |
| P10 | M | Housing rule wastes money | **Fixed:** supply only when seat free supply is short and cap < 200 | 5.2 |
| P11 | M | P collides with Spitter on the Spawning Den | **Fixed:** rally to patrol dropped from this work | 2.5 |
| P12 | M | Full: cap, gate and waves contradict; weaker than asked | **Fixed:** 40-supply cap, all units and structures except main buildings and capitals (lobby Full only), surplus-based waves, wave status lines, 3-base abuse gate vs Hard; Chapter 2 note | 5.2, 7.2, 8.5 |
| P13 | M | Full makes player-wide research choices | **Fixed:** Weapons, Armor and its own units' research only; your research button names the base | 5.2 |
| P14 | M | Continuous adoption takes parked workers | **Fixed:** after switch-on, join only by gathering there or being trained there | 5.3 |
| P15 | M | Limited may be too much vs humans | **Fixed:** four steps Off / Basic / Limited / Full, default Basic vs humans | 7.3 |
| P16 | M | Stalled base invisible until selected | **Fixed:** badge and minimap pip coloured by state | 5.7 |
| P17 | L | Back to work sends forward builders home; nobody finds the setting | **Fixed:** 12-tile drop-off rule; one-time tip | 3.1 |
| P18 | L | Lie low unequal across factions | **Fixed:** ranged units only; per-faction balance results; own-unit and shimmer tips | 4.2, 4.4 |
| P19 | L | Detection kit heavier than the threat; hub detection 7 misses corner nodes | **Fixed:** timed reveal kept as unbuilt reserve; main buildings detect 8 tiles | 4.3, 10.2 #17 |
| P20 | L | Easy `autoWorkers` sees governed workers | **Fixed:** counts only untagged workers (no-op without tags) | 7.2, 8.6 |
| P21 | L | Players forget patrols | **Fixed:** Alt / Rings shows all routes | 2.6, 6 |
| P22 | L | "Full" vs "Fund"; badge "U2" | **Fixed:** "Add funds"; level pips | 5.6, 10.2 #20 |
| P23 | L | Missing rules for governed producers and player-set rally | **Fixed:** producers stay governed, your queue first, salvage untags; your rally wins | 5.4 |

### A.3 Not adopted

- **E4 alternative, pinned route fields:** not chosen; the point budget is simpler and keeps `path.js` unchanged.
- **P12, capitals at level 3:** kept out by default (2 per player, a strategic choice); left as decision 13 (b) and an
  open question for the user.
- **E2, a fixed +15 % gate:** replaced by measured absolute gates (+23 % mean); a +15 % target would need Defend/Full
  thinks every 30 ticks, which reacts too slowly to raids.
