# Rift Command: "Deep Tier" (advanced units and the systems they need)

Status: **plan, revision 2; milestones M0, M1 and M2 built (2026-12-22: the foundations, nothing visible to players
yet, and Hard's close-range tactics; automation phase A0 recorded; progress in 11.3).** No Deep Tier unit, ability
or research is in the game yet. Every number is a starting point for `scripts/aimatch.mjs`, not a final value. Revision 2 applies two reviews (originality and player experience;
engineering feasibility). Appendix A lists every finding and what was done with it.

This is the plan for the next big upgrade: a third tech tier, more advanced units and the systems they need. The aim is
the depth of a modern competitive RTS. StarCraft II is the quality bar the request names. Rift Command is an original
game, so other games are used only as a reference for genre depth and design principles (section 13).

It combines three independent proposals, an engine audit and a genre study (scratch files, not in the repository). The
spine is the "counter web first" proposal. Ideas from the "faction identity first" and "lean and shippable first"
proposals are added where they were stronger. Section 1.3 lists the conflicts between them and how they were resolved.

Units used throughout: tiles, seconds and tiles per second, as `u()`, `b()` and `W()` in `src/sim/data.js` take them.
Costs are ore/flux. File references are to commit 244a002.

---

## 1. Summary

### 1.1 What changes for the player

- **A lobby and skirmish setting, "Tech: Classic / Deep Tier".** Classic is today's game, unchanged, and stays the
  default wherever the setting is absent (campaign, tutorial, stored games, tests).
- **The first five minutes do not change.** There are no new tier-1 units. Openings, rushes and the tutorial stay the
  same.
- **Mid game (from about 6 minutes):** each faction gets a **caster** with one automatic ability and one aimed spell,
  and a **utility unit** that fills a gap in its answers.
- **Late game (from about 9 minutes, usually on a second base):** each faction builds a **tier-3 structure**. It
  unlocks a **siege unit** that outranges every tower, a **pinnacle** (an 8-supply capital unit), **Weapons III and
  Armor III**, and research that changes how units behave.
- **12 new units** (4 per faction), 2 deployed forms, 3 new structures, 12 abilities and 12 research items, plus
  Weapons/Armor III for each faction.
- **Each faction's late game has its own shape:**
  - **Forge Union:** positional siege with repaired machines. Bracing armour against blasts, anchored flak, slow shells
    that wreck walls, and a flying repair dock.
  - **Thornkin:** attrition behind a grinding front. Rotting sap that softens plate and spoils repairs, hooked burrs
    that drag down anything fleeing, seed pods that grow into thorn brambles, and a root capital that drinks what it
    bites.
  - **Lumen Accord:** a few very strong pieces. Shield mending, a tone that stops regeneration, bells that shatter
    swarms, a mirror siege walker, and a floating crystal whose shields take the blows meant for its escort while it
    holds still.
- **Few new buttons.** Per faction there are at most three manual orders: one aimed spell (Q), one pinnacle power (E)
  and one deploy toggle (D). Everything else runs by itself, on its own cooldown, with no energy to manage.
- **Every dangerous area is shown on the ground before it hits,** and can be walked out of. There are no stuns or
  roots.
- **The campaign (Chapter 1) keeps its tuned numbers** and stays Classic. Deep Tier reaches the campaign in a new
  Chapter 2 on its own star map (`CHAPTER2.md`), which replaces milestone M8 (12.2).

### 1.2 Judge's scorecard (from revision 1)

Scores are 1-10. P1 = faction identity first, P2 = counter web first, P3 = lean and shippable first.

| Criterion | P1 identity | P2 counter web | P3 lean | Notes |
|---|---|---|---|---|
| Originality | 7 | 8 | 8 | P1's cloaked ambusher bush and burrow-free swarm still sit close to the swarm-faction template the research warns about. P2 and P3 keep their signatures in their own fiction (revision 2 still had to replace one P2 unit, see A.1) |
| Faction distinctness | **9** | 8 | 7 | P1 has the strongest late-game shapes. P3's Lumen and Forge kits are close in feel (both brace or ward) |
| Counter web and balance plausibility | 6 | **9** | 6 | P2 starts from the measured loop (BALANCE.md) and checks equal-cost ratios. P3's Gorger snowballs. P1 has no numbers behind its answers |
| Depth for experienced players | 8 | 8 | 6 | P1 and P2 both have aimed spells, siege order and capital wars. P3 is deliberately thin |
| New and touch players | 6 | 8 | **9** | P1 has an aimed line spell (needs a direction), a root and cloak. P3 is mostly automatic |
| Engine cost and risk | 4 | 6 | **8** | P1 needs zones, damage over time, forks, seeds, tufts and cloak. P3 uses five small systems |
| AI feasibility | 5 | 7 | **8** | Cloak and conditional bursts (P1) are hard for an in-sim AI. P3 arms every caster so the army scan takes it along |
| Campaign fit | 7 | 8 | 8 | P2 has the best story hooks. P3 found that a tier cap alone does not isolate the campaign |
| **Total (of 80)** | 52 | **62** | 60 | |

**Verdict.** P2 is the spine. Its units exist because a measured matchup lacks a readable answer. Its systems fit the
audit's architecture. From P3 it takes the engineering discipline: roster isolation, armed casters and the narrow
system set. From P1 it takes the Classic option, the Gloriole's damage-sharing mechanic, silhouette rules and the fixed
Q/E/D keys.

### 1.3 Conflicts and how they were resolved

| # | Question | P1 | P2 | P3 | Decision and reason |
|---|---|---|---|---|---|
| 1 | Forge pinnacle | Crucible (ground, slag pools) | flying repair dock | Anvil (ground, brace) | **Flying repair dock (the Dockbarge).** Air capitals cost almost nothing in pathing (audit 2.15), a radius of 1.0 tile is safe, and a dock that mends machines exaggerates Forge's "repairable" identity. It is trained at the tier-3 Crane Hall, not the Airstrip. A ground pinnacle is decision 3 (12.2) |
| 2 | Forge siege | Longbore (braced mode) | Breaker (no mode, minimum range) | Bore Rig (anchored mode) | **Breaker.** Forge's deploy unit is already the Jackrig. Two deploy units would spend Forge's whole button budget. A mortar with no mode also stays far from the "tank that sieges" template |
| 3 | Lumen capital aura | takes 40 % of escort damage | shields recharge with no delay | same as P1 | **Damage sharing (Covering Light), at 35 %, only while the Gloriole holds still.** A no-delay recharge would be the third shield-recharge effect. Sharing gives a clear counter: break the capital's shields first, or make it move |
| 4 | Persistent zones | three kinds | one kind (brambles), capped | none | **One kind (brambles)**, capped at 12 per player. The Sower's identity needs it |
| 5 | Cloak and detection | optional | out | out | **Out of this upgrade.** It is the system with the most surfaces, it is binary for new players and the AI, and it pulls the factions toward known templates. A rule sketch is kept (12.3). **Changed 2026-12-22 and built 2026-12-25 as milestone H1:** "Lie low" for every faction with per-faction detection (`AUTOMATION.md` 4; 11.3 H1) |
| 6 | Crowd control | 1.5 s root | slows only (25 %) | slow up to root | **Slows only**, no roots or stuns |
| 7 | Deploy command | separate `morph` | separate `morph` | through `cast` | **Through `cast`** (`ab: 'mode'`): one command and one validator for everything |
| 8 | Move order to a deployed unit | pack, then move | pack, then move | rejected | **Pack, then move,** keeping the rest of the queue. It avoids a dead button on touch |
| 9 | Weaponless casters and forms | unarmed, follow order | weak sidearm | weak sidearm | **Every unit and every form is armed** (a token weapon at least). The AI's army code reads `U.weapon` without a guard, and an AI crash inside `step()` freezes every client (A.2 #4) |
| 10 | Automatic heals and the aimed spell | share energy | share energy | reserve rule | **Automatic abilities run on their own cooldown and cost no energy.** Energy is only for the aimed spell, so healing is visible from the first second and casting never switches it off |
| 11 | Campaign isolation | `maxTier` | `roster: 'classic'` | `roster` list | **A top-level `setup.tech` that defaults to Classic.** No campaign change until M8 (now Chapter 2, `CHAPTER2.md`), which then grants units per seat through the seat kit |
| 12 | Pinnacle limits | AI-only caps | none | none | **At most 2 of each pinnacle per player** (`limit: 2`, alive plus queued), 1 in games with 5 or more players. Decision 4 |
| 13 | Pinnacle key | E | W | B | **E.** Q, E and D sit together. W already means Weapons on research cards |
| 14 | Research slots | trains 0-4, research from 5 | W/A 0-1, unit research 5-9 | 0..n | **A research structure lists its research in slots 0..n** (W and A first). No structure both trains and researches |
| 15 | Hard AI dodges marked ground | yes | yes | off | **Yes, with human-like limits:** 12-tick reaction, only damaging markers its own units can see, at most half of the units under a marker (7.2) |
| 16 | Thornkin armour answer | armour break on hit | Grafter's spell | spores | **The Grafter's Rotsap** (one aimed spell, no extra unit), which also halves repair and healing |
| 17 | Lumen anti-swarm | forking beams | bell pulse | none | **Carillon (bell pulse).** A pulse around itself is one hash query. Forks need new target chains |
| 18 | Thornkin pinnacle | seeds that burst | Rootmaw (drain) | grows with kills | **Rootmaw.** Growth snowballs and needs another type swap. Seeds need damage-over-time credit |
| 19 | Unit size | radius 1.2 | 1.0 | 1.0 | **1.0 tile at most for air, 0.75 for ground** (audit 2.15) |
| 20 | Detector units | yes | no | no | **No:** there is nothing to detect without cloak |

---

## 2. Goals, non-goals, design principles

### 2.1 Goals

1. **Depth through interactions, not through complicated units.** Each unit has one clear role. New units counter
   existing ones rather than being bigger versions of them. Statuses interact: Brace halves blasts, Rotted spoils
   repairs, Seared stops regeneration.
2. **Every threat has a readable answer in every faction,** in a different shape per faction (section 5.2): air,
   armour, swarms, tower lines, capitals and sustain.
3. **No turtles.** Each faction gets one siege unit that outranges every tower by 2 tiles or more, and repair cannot
   out-heal a shelling. Each siege unit has a visible weakness: a minimum range, slow shells you can see, or a deploy
   time.
4. **No deathballs.** Each faction gets one area tool with a visible wind-up that punishes clumping. Each can be
   dodged or answered by killing the caster.
5. **A distinct late-game shape per faction** (section 1.1).
6. **Keep the engine's guarantees:** integer lockstep, a no-op refactor proven by unchanged recorded hashes, and the
   performance gates of section 10.
7. **Every new order works on touch,** by the rules of `TOUCH.md`, including the 9-button limit.
8. **Classic stays playable and byte-identical.**

### 2.2 Non-goals for this upgrade

- **Systems left out:** cloak and detection, transports, summons and spawning structures, stuns and roots, mind control,
  heroes, items, veterancy, upkeep, global superweapons, two weapons per unit, ground units wider than 0.75 tiles,
  pathing-blocking zones, friendly fire, a third resource, a higher supply cap. The reasons are in 3.13.
- **No change to tier 1 or the opening.**
- **No base-stat change to existing units** in either setting. Existing units change only through research the player
  chooses in Deep Tier.
- **No renaming of existing units in this plan.** The collisions are decision 8 (12.2), with a recommendation.
- **No campaign content in M0-M7.** Chapter 2 (`CHAPTER2.md`, after M7) brings Deep Tier to the campaign; Chapter 1
  never changes.

### 2.3 Design principles (from the genre study)

- **One role per unit.** Test: if a new unit makes an old one unused, they overlap too much.
- **Every unit has a hard counter,** so no unit is safe to mass. A mixed army should beat a single-unit army.
- **Strengths up, weaknesses kept.** Every new unit has a blind spot: no anti-air, a dead zone, immobility, low
  damage or a fragile body.
- **Readability is a balance rule.** Roles show in the silhouette. Areas show before they hit. A big unit must not hide
  small ones under it.
- **Automate busywork.** Heals, shield mending, auras and anchoring run by themselves. Aimed spells are few and always
  one tap plus a confirm.
- **Fewer, stronger bodies at high tech.** An advanced unit replaces 3-6 basic units' worth of supply with one body.
  Separation is 30-36 % of the tick (audit 4.1), so this also keeps performance in budget.
- **Every rule is inert unless a new type uses it.** A Classic game hashes exactly as today.
- **Range never exceeds sight.** Every weapon has `range + radius <= sight`. The sim has no team vision, so a unit
  that out-ranged its own sight would fire into fog by itself.
- **The AI plays by human-like information.** It casts and dodges only at points its own units can see, with a
  reaction delay.

---

## 3. New systems

Costs use the audit's scale: S = days, M = about a week, L = several weeks.

### 3.1 Effective types (milestone M1)

- **Rule:** research can change a few fields of a type for one seat: weapon (range, `onHit`), speed, sight, armour,
  energy, mode time, shield delay. Each entity caches its effective type in `e.T`, a **non-enumerable** property
  (`Object.defineProperty`), so `hashGame`, the determinism walk and saved snapshots skip it. `e.T` is set at spawn,
  rebuilt for a seat when its research finishes, rebuilt on a mode switch, and rebuilt for every entity after a state
  is loaded. The per-seat tables behind it (`game.eff[seat][t]`) are derived state and never hashed.
- **Where it is read:** only the code that reads research-changeable fields switches from `TYPES[e.t]` to `e.T`
  (weapon, speed, sight, armour, regeneration). Radius, `air` and `kind` keep reading `TYPES`, so the inner loop of
  `separate()` (30-36 % of a tick) does not change. Client readers: `ranges.js ringTiles`, `vision.js:43` (sight),
  `hud.js` entity card, `ai.js` (`tactics()` reads range and speed through `e.T`, because `F` is built from `TYPES`
  at import).
- **Also in M1:** `speedOf(game, e)` (statuses and research), `armorOf(game, e)`, `rangeOf(e, w)`, and
  conditional-hash helpers.
- **Cost/risk:** M, low. Acceptance: recorded hashes unchanged.
- **Effects are checked as data:** `effectProblems(U)` (data.js) lists what is wrong with an upgrade's effect: types
  that do not exist or belong to another faction, paths outside `EFFECT_PATHS` (`weapon.*`, `energy.*`, `speed`,
  `sight`, `armor`, `regen`, `mode.time`) or not holding a number on the type, values that are not integers.
  `data.test` requires an empty list for every entry. `hp` is not changeable: units spawn with `TYPES[t].hp` while
  regeneration reads `e.T.hp`. A shield-delay effect changes the faction's units only, never its structures.
- **Follow-ups before research has effects (M3), found in the M1 review:**
  - AI: `F[id].dps` and `F[id].melee` (ai.js) are built from `TYPES` at import, so power estimates and the kiting
    class do not follow research. Read `e.T` in `pow()`, or keep per-seat overrides derived from `game.eff`.
  - Client: the Alt and threat tower rings (render.js) and `towerReaching` (ranges.js) use `ringTiles(o.t)`, the base
    range; selection, hover and cover rings already use `e.T`. Let `knownTowers` carry the live entity for visible
    towers.
  - `towerFire` has no minimum-range check; `data.test` forbids `min` on structures until it does.
  - *Checked in M3 (completeness pass):* none of the M3 research changes damage, cooldown or a structure, and none
    moves a weapon across the melee line (the Wasp goes from 3 to 4 tiles), so neither follow-up is needed yet.
    `data.test` ("no research changes what the AI power table and the tower rings read") fails the day one does;
    do the follow-ups then.

### 3.2 Generalised research and tier 3

- **Rule:** `UPGRADES` grows from four entries to a table with `at`, `faction`, `req` and `effect`. `pl.up` keeps `w`
  and `a` (now levels 0-3) and gains one level per research key, all present from game start in key order, read as
  `pl.up[key] || 0`. `hasTech` also accepts `'@key'` (research done). Each faction gets one tier-3 structure
  (`FACTIONS[f].t3`).
- **Data shape:**
  ```js
  w3: { name: 'Weapons III', key: 'w', level: 3, cost: { ore: 250, flux: 250 }, time: sec(100), hotkey: 'W', tier: 3 },
  f_barrels: { name: 'Long Barrels', faction: 'forge', at: 'f_armory', req: [], cost: { ore: 100, flux: 100 },
    time: sec(60), hotkey: 'B', effect: { types: ['f_rifle'], add: { 'weapon.range': tiles(0.5) } } },
  l_resonant: { ..., effect: { faction: 'lumen', shieldDelay: sec(5) } },
  ```
  `tier: 3` means "needs `FACTIONS[f].t3` finished" when the research starts, like every requirement: if the tier-3
  structure is lost, tier-3 research already running finishes, but no new tier-3 research can start until it is
  rebuilt (as built in M3, tested in `deep-foundations.test.js`). Effects are `{ types, add }`, `{ types, set }`,
  `{ faction, shieldDelay }`, `{ ability, set }` or `{ zone, set }`.
- **`canResearch`** checks the key's `at` (the structure type), `faction`, `req`, the previous level and the tech
  setting. The strings "Weapons"/"Armor" are no longer hard-coded.
- **Command:** `research` as today, with any key.
- **UI:** research structures list their research in slots 0..n in key order (W and A first, only the next level of
  each). `armorName` learns level III (Carapace III, Shell III).
- **Damage formula unchanged:** `dmg + bonus + w.up * level` and `armour + level`, so levels 1-2 hash as today.
- **Hash:** `hashGame` today mixes only `up.w * 4 + up.a`. Every other research key is folded in when non-zero.
- **Cost/risk:** M, low to medium (many small sites).

### 3.3 Weapon extensions

All are inert unless a weapon sets them. `W()` in `data.js` copies only known keys, so each new key is converted
there (`tiles()` for distances, `sec()` for times).

| Field | Rule | Used by |
|---|---|---|
| `bonus: { armored, light, structure }` | adds damage when the target has the tag, or (`structure`) is a building. The `armored` path stays byte-identical. `ai.js shotOn` (:1134) mirrors the new keys, or the AI's focus fire misjudges | Carillon, Breaker, Heliostat, Dockbarge, Gloriole |
| `min` (tiles) | the weapon cannot fire at a target whose edge gap is below `min` (see "minimum range" below) | Breaker 3, Sower 3, Heliostat 4 |
| `land` (seconds) | delayed point hit (3.7) | Breaker, Sower |
| `nova`, `novaFull` (tiles) | the shot hits every enemy ground unit whose edge is within `nova` of the shooter: full damage within `novaFull`, 50 % beyond | Carillon |
| `onHit: { status, pct, airPct?, dur }` | applies a status to each unit hit (`airPct` replaces `pct` against air units) | Burrback |
| `drain` (percent) | heals the shooter by `floor(hpDamage * drain / 100)`, never above max hp. Seared blocks it | Rootmaw |
| `zone` (zone id) | a delayed hit spawns this zone where it lands | Sower |
| `siege: true` | a structure hit by this weapon is Shaken for 5 s (no repair, 3.6) | Breaker, Sower, Heliostat |

- **Minimum range.** Today `engage` fires if `gap <= range` and otherwise chases, and `attackMove`, `idle` and `hold`
  keep a target until it leaves range or sight. A unit whose target walked inside `min` would keep it, never fire and
  never move. So an `inMin(e, t)` check goes into `acquire`, `engage`, `hold`, `idle`, `attackMove` and the `attack`
  order: inside `min` a mobile unit (Breaker, Sower) steps directly away from the target for up to 1 s and then
  re-acquires; a deployed unit drops the target and re-acquires. Combat tests cover each order kind.
- **Determinism:** nova targets are collected, then damaged in id order.
- **Cost/risk:** S each, low.

### 3.4 Energy

- **Rule:** units whose type has `energy` get `e.en`: +1 every `every` ticks on `(tick + id) % every === 0`, in the
  existing `regen()` pass. Energy pays only for aimed spells.
- **Data:** `energy: { max: 150, start: 75, every: sec(1.25) }` = 0.8 energy per second (48 per minute). A new caster
  can cast at once, and a full bar holds two casts. Sustained rate: one 75-energy cast per 94 s.
- **UI:** a thin pale-blue third bar in `drawBars`, own units only. The entity card shows "Energy 75/150".
- **Hash:** `en` for types that have energy.
- **Cost/risk:** part of 3.5. Under 1 % of a tick.

### 3.5 Abilities and the `cast` command

- **Data:** a new `ABILITIES` table in `data.js` (numbers). Effects are code in a new pure `src/sim/abilities.js`
  (covered by the lockstep version and the determinism walk).
  ```js
  export const ABILITIES = {
    brace: { name: 'Brace', kind: 'point', key: 'Q', slot: 5, range: tiles(6), radius: tiles(1.5), energy: 75,
      cast: sec(0.5), effect: { k: 'status', s: 'brace', dur: sec(10), who: 'ownGround' },
      ai: { when: 'allyUnderBlast', min: 4 } },
    weld:  { name: 'Weld', kind: 'auto', cd: sec(4), range: tiles(4),
      effect: { k: 'heal', hp: 15, tags: ['mech'], who: 'ownUnits' } },
    mode:  { name: 'Deploy', kind: 'self', key: 'D', slot: 4, effect: { k: 'mode' } },
    // ...
  };
  // on a unit type: abilities: ['brace', 'weld'], energy: {...}
  ```
  Kinds: `point` (aimed at the ground), `self` (instant), `auto` (the sim casts it on its cooldown), `aura` (passive,
  3.8). Ability ids are looked up with `Object.hasOwn(ABILITIES, c.ab)`, never `ABILITIES[c.ab]` alone
  (`ABILITIES['constructor']` is truthy).
- **Wire command:** `{ t: 'cast', ids, ab, x?, y?, q? }`. One command per press, whatever the selection size. It fits
  `rooms.js:906-913` as it is (name under 16 characters, not a system command, under 2,048 bytes, within 30 per
  second), so **this command** needs no server change. (The tech setting does, 3.12.)
  - `self`: every selected unit that has the ability and is ready casts it.
  - `point`: **smart cast.** Of the eligible units in `ids`, the sim picks the one nearest the point (ties: lowest id)
    and gives it the order. A unit that already holds a pending cast of the same ability (anywhere in its order queue)
    is not eligible, so two presses inside one turn pick two different casters.
- **Order:** `{ k: 'cast', ab, x, y }` in `updateUnit`. The caster walks into range (`moveTo` with `reach`), waits
  `cast` ticks (an until-tick field, a visible wind-up), re-checks, applies the effect, pays energy, sets its
  cooldown (an absolute ready tick), then takes its next order. `ORDER_CODE` gains `cast: 9`. Codes **10 and 11
  are reserved** for the automation orders `patrol` and `guard` (`AUTOMATION.md` 8.2, phase A1), so no Deep Tier order
  may take them.
- **Validation:** `castBlock(game, seat, e, ab, x, y)` returns `''` or a reason ("Needs 75 energy (42)", "Ready in
  12 s", "Out of range", "Research Swift Unfolding"). The sim, the card and the AI all use it, as `pulseBlock` is used
  today. It is exported through `makeApi`.
- **Automatic abilities:** each has its own cooldown (`cd`), no energy. When ready, the unit checks every 10 ticks
  (staggered by id) for a target. Target choice is a total order (lowest hp %, or largest missing shield share, then
  lowest id).
- **Events:** `cast`, `heal`, `mode` and `land` are pushed from inside `step`, never from `applyCommand` (the step
  clears events, game.js:987).
- **Hash:** ready ticks and wind-ups only when non-zero.
- **Cost/risk:** M for the system, then S per ability. Medium risk (card layout and AI).

### 3.6 Status effects

Fixed integer fields on every entity, default 0 in `baseEnt`, read lazily (`game.tick < e.slowUntil`). Nothing counts
down per tick. Stacking is **strongest wins** (higher value, then later end), never additive.

| Status | Fields | Effect in sim terms | Applied by | Shown as (cached overlay) |
|---|---|---|---|---|
| Slow | `slowUntil`, `slowPct` | `speedOf` × (100 − pct) / 100 | Burrs 30 % 2 s (air 50 % with Clinging Burrs), brambles 25 % while inside + 1 s, Shed Thorns 25 % 3 s | small chevrons under the unit |
| Braced | `braceUntil` | **blast damage** taken × 50 / 100; Slow 25 % | Brace 10 s | riveted grey plates |
| Rotted | `rotUntil` | armour −2 (units and structures, never below 0); repair, Weld, Mend and Field Dock received are halved | Rotsap 10 s | green drip |
| Seared | `searUntil` | no natural regeneration, Mend, Refrain or drain; shields do not recharge. Repair and Weld still work | Shatter Tone 10 s, Flare 5 s | white-gold cracks |
| Mend | `mendUntil`, `mendAmt` | +n hp per second in the `regen` pass | Sapflow 2, Field Dock 3 | none (a selected carrier shows its aura ring) |
| Covered | `coverUntil`, `coverBy` | 35 % of incoming damage goes to the covering Gloriole's shields (4.3) | Gloriole | a faint facet glint when damage is diverted |
| Shaken | `shakeUntil` (structures) | cannot be repaired | siege weapons, 5 s | small cracks on the footprint |

- **Blast damage** = damage from a splash weapon with range 2 tiles or more (to its main target and to splash
  victims), a nova, a delayed hit, a zone or an ability effect. Melee splash (the Thrasher's bite) is not blast. Brace
  therefore halves Strider and Grenadier hits, shells, brambles, Broadside, Shed Thorns and Flare, but not Skitter or
  Thrasher bites, Lancer beams or Spitter spit.
- **Workers and new area damage.** Units tagged `worker` take 50 % from delayed hits, zones, novas and ability
  effects, and light bonuses from those sources do not apply to workers. Classic splash weapons (Grenadier, Strider)
  are unchanged, so Classic stays identical. Reason: workers mine on their own and never dodge, and one Broadside or
  Flare over a mineral line must not end a casual player's economy.
- **Rotted repair:** repair on a Rotted target heals only on even ticks; Weld, Mend and Field Dock amounts are floored
  after halving.
- Effective armour = `T.armor + up.a + research − (rotted ? 2 : 0)`, never below 0.
- Hooks: `stepToward` and the arrival radius (slow), `applyDamage` (armour, blast, cover), `regen` (mend, sear),
  `repair` (rot, shaken), shield recharge (sear). `applyDamage` gains an `ignoreArmor` flag for brambles and Shatter
  Tone.
- **Hash:** each field only when non-zero.
- **Cost/risk:** M (hot paths, so zero cost when unused matters). Low risk.

### 3.7 Delayed hits

- **Rule:** `game.hits = [{ at, owner, type, upw, x, y, r, full, zone? }]`, processed at the start of the unit phase in
  insertion order. `type` is the firing unit's type (or the ability id) and `upw` the owner's weapon level at fire
  time. A point hit lands where it was aimed: units that moved away escape, structures cannot.
- **Damage is computed per victim when it lands** (`damageFor` depends on the victim's tags), from `type` and `upw`.
  Kill credit uses a stub `{ owner }`; `applyDamage` and `kill` read only `a.owner`, so a shooter that died before
  landing still gets credit.
- **Falloff:** full damage within `full` (0.4 tiles by default), 50 % out to `r` (today's splash rule). Spells set
  `full = r`. Enemies only.
- **Telegraph:** everyone who can see the point sees a ground marker for the whole flight. Shot events carry `land`
  so the client's flight matches the sim.
- **Used by:** Breaker (1.25 s; 0.75 s with Fast Fuses), Sower (1.0 s), Broadside (2 s). Spell wind-ups (Rotsap,
  Shatter Tone) use the cast wind-up of 3.5 instead.
- **Hash:** the list when non-empty.
- **Cost/risk:** S-M, low. Only three sources, so today's balance is untouched.

### 3.8 Auras

- **Rule:** every 10 ticks, staggered by id, a carrier applies a 12-tick status to the right units within its radius.
  Strongest wins, so two carriers do not stack. Order-independent. For Covered, the **lower carrier id wins
  outright** (so two staggered carriers never swap `coverBy`).
- **Used by:** Sapflow (Grafter), Field Dock (Dockbarge), Covering Light (Gloriole).
- **Cost/risk:** S after 3.6. One hash query per carrier every 10 ticks.

### 3.9 Ground zones

- **Rule:** `game.zones = [{ id, owner, kind, x, y, r, until, next }]` in creation order. Every `every` ticks a zone
  damages enemy ground units and structures inside (damage per entity, collected then applied in id order) and applies
  its status. Zones **never block pathing**.
- **Data:** `ZONES.bramble = { r: tiles(1.25), life: sec(6), every: 10, dmg: 5, sdmg: 10, armor: false, slow: 25 }`.
- **Cap:** 12 zones per player. A new zone over the cap ends that player's oldest zone.
- **Render:** a pre-rendered decal per kind and radius bucket, blitted with `globalAlpha` (grows over its first 0.5 s,
  withers at the end). Drawn only where visible, as entities are.
- **Hash:** count plus each zone's x, y and until, when non-empty.
- **Cost/risk:** M, low to medium.

### 3.10 Unit modes by type swap

- **Rule:** two `TYPES` entries linked by `mode: { to, time }`. During `time` the unit is "switching" (no move, no
  fire; `modeUntil`, `modeTo`). Then `e.t = to`, hp and shields kept (both forms have the same max values and supply,
  so `recount()` agrees), and `e.T` rebuilt. A switch the player ordered clears orders; a switch started by
  pack-first keeps the queued orders.
- **Deployed forms behave like `hold`:** mobility 0 in `separate()` (they push and are not pushed), acquire only
  within weapon range and outside `min`, never chase, never leash. Today an idle unit acquires within sight and
  chases, which at speed 0 would lock it onto an out-of-range target; that path is closed for `speed: 0` types.
- **Orders to a deployed unit:** `updateUnit` intercepts move, attack-move and an attack on a target out of range: it
  queues the pack in front and keeps the order behind it.
  *As built (M5 review):* that pack keeps going when a new order comes in while it runs (an order every second from a
  Defend garrison, the computer's rally or a player clicking again restarted it, so an anchored Jackrig never moved);
  Hold, Stop and a switch the player orders still end it. An attack on a target only the **deployed** form can hit
  (a flyer for a mobile Jackrig, or one that left the anchored reach) is taken too: the mobile form walks until the
  target is half a tile inside the deployed reach, switches in front of the attack and fires from there.
- **Automatic switching (Jackrig only):** checked every 10 ticks, staggered by id, only when the unit has no orders
  and no target, and never while on Hold (Hold freezes the current form). Rules in 4.1.
- **Data:** the deployed form has `speed: 0` and `trainable: false`. `data.test` allows speed 0 and "no producer"
  only for such forms.
- **Command:** `cast` with `ab: 'mode'` (3.5).
- **Hash:** `e.t` when `TYPES[e.t].trainable === false`.
- **Used by:** Jackrig (automatic), Heliostat (manual).
- **Cost/risk:** S-M, low.

### 3.11 Capital units

- **Air capitals** up to radius 1.0 tile (`data.test.js:86` relaxed from `< 256` to `<= 256`, air only). Air ignores
  pathing, and separation reaches ±1 cell (4 tiles), so this is safe (audit 2.15).
- **Ground units** stay at radius 0.75 tiles or less (the Rootmaw). Pathing tests unit centres only.
- **`limit: 2`** (1 in games with 5 or more players): alive plus queued, counted exactly at command time by scanning
  the seat's units and queues for limited types only (`recount` runs only every 20 ticks). Checked in `canTrain` and
  shown as a card reason ("Limit 2 Glorioles").
- **Repair cap.** Engineer repair heals `max(1, ceil(hp/time))` per tick, which is 20 hp/s per Engineer on any mech
  unit or structure with a long build time. Against a capital that would be far too strong. Units tagged `capital`
  are repaired at a fixed 5 hp/s per Engineer (1 hp every 4 ticks), by at most 2 Engineers at once (others wait).
  Classic has no capitals, so it is unchanged.
- **8 supply each,** which `canTrain` and the AI's supply margin already handle (audit 2.16).
- **Cost/risk:** S.

### 3.12 Tech setting (`setup.tech`)

- **Sim:** `createGame` sets `game.tech = setup.tech === 'deep' ? 'deep' : 'classic'`. `canTrain`, `build` and
  `canResearch` reject the new types and research keys unless `game.tech === 'deep'`. **Absent means Classic**, so the
  campaign, the tutorial, tests, `aimatch` and stored `RIFT_DATA` headers stay on today's game with no edits.
- **Server (it needs changes):** `rooms.js onStart` (:851) builds `room.setup` from `{ seed, map, players }` itself.
  Add a lobby message `tech` (host only, lobby only, like `case 'map'` at :479 and `onMap` at :806), `room.tech`, and
  include it in `broadcastRoom`, `roomInfo`, `onStart`'s setup and the stored header check (:237). Test in
  `rooms.test.js`. Document in `DESIGN.md` §3.
- **Client:** a Tech control on both the lobby and the skirmish screen (`main.js`). It is hidden until M3 ships the
  first Deep Tier content.
- **AI:** the AI works out its tier in `think()` from `game.tech` and its level (Easy is always Classic). A new
  integer tune key `tier` (1 = Classic roster, 2 = + tier-2.5 units, 3 = everything; default 3) caps it for the
  campaign. It goes in `AI_TUNE_KEYS` with a `TUNE_RANGE` of [1, 3] and a default in every level object (`newAi`
  accepts only integers whose level has a value of the same type). Takeover seats (`game.js:435`, no tune) simply get
  the default.
- **Campaign (Chapter 2, which replaces M8; `CHAPTER2.md` has the final design):** per-seat roster grants in the seat kit (`scenario.seats[i].roster`, read in `applyKit`), because
  the player and the enemy get different unlocks.
- **Cost/risk:** S-M.

### 3.13 Left out, and why

| System | Why not now | Cost avoided | Later? |
|---|---|---|---|
| Cloak and detection | Most surfaces of any mechanic (render, picking, minimap, card, AI detector logic, tips). Binary for new players and for Easy/Normal AI. Every client has the full state, so it only holds against an honest client. On Thornkin or Lumen it is the exact template the research flags | M-L | sketch in 12.3 |
| Transports | About 25 `inside` sites; a whole AI drop feature; load and unload are costly on touch | L | a recall beacon is the likelier alternative |
| Summons, spawners | Every body adds separation and steering cost (the main performance risk); also a swarm-faction template | S-M + performance | no |
| Stuns, roots | The most frustrating effects; slows give the same windows | — | no |
| Damage over time as a status | Kill-credit edge cases; zones cover the one need | part of M | no |
| Two weapons per unit | Combat-core refactor (31 sites). New units choose ground-only or both layers instead, which gives clear blind spots | M | if a later unit needs it |
| Ground units wider than 0.75 tiles | Needs a clearance grid in the pather | M-L | with a ground pinnacle (decision 3) |
| Pathing-blocking zones | Flow-field rebuilds, expensive on 160×160 maps | — | no |
| Heroes, items, veterancy, upkeep | Large systems and close to a well-known game's signature | L | no |
| Global superweapons | Scale badly with 8 players. The Rift Pulse stays the only global power | — | no |
| Friendly fire | Simpler for touch, the AI and readability | — | decision 9 |
| Automatic-cast toggles | Awkward on touch; automatic abilities cost nothing, so there is nothing to save | S | maybe |
| Team-vision targeting | The sim has no vision; range never exceeds sight instead (2.3) | M | no |

---

## 4. Factions

### 4.0 Shared conventions

- **Roles per faction:** tier 2.5 adds one caster and one utility unit. Tier 3 adds one siege unit and one pinnacle.
- **Casters:** energy `{ max: 150, start: 75, every: 1.25 }`. The aimed spell costs 75. The automatic ability has its
  own cooldown. Every caster has a weak weapon and the `support` flag.
- **Every unit and every form is armed.** The folded Heliostat carries a token weapon.
- **Tier-3 structures:** Taproot and Lens Garden research only. Forge's Crane Hall trains only the Dockbarge and
  researches nothing (Forge's tier-3 research sits at the Armory). Weapons/Armor III are researched at each faction's
  existing research structure and need the tier-3 structure.
- **New `u()` fields:** `energy`, `abilities`, `mode`, `trainable`, `limit`, `support`, `close` (a short-reach unit
  that Hard kites, 7.1). **New weapon fields:** see 3.3.
- **Sight rule:** `range + radius <= sight` for every weapon.
- **Producer hotkeys** stay unique per card and avoid P (Pulse, hubs only), X (Salvage) and Escape.
- **Build menu in Deep Tier:** the worker's build list would grow to 9 structures plus Back, over the 9-button limit
  (`TOUCH.md` 4.2, 5.4). In Deep Tier, slot 7 becomes **Advanced ▸** (key V), a second page holding the air producer
  and the tier-3 structure plus Back. Page one: hub, supply, extractor, first producer, research structure, second
  producer, tower, Advanced, Back (9). Classic keeps today's single page.
  *As built in M3:* Advanced takes the air producer's own slot (6, the card's seventh button) and the tower keeps its
  slot 7, so every structure on page one keeps its Classic slot and key (the M3 open point "Classic buttons never
  move"); the page order is otherwise as above.

---

### 4.1 Forge Union: "field engineering"

Late-game shape: **positional siege with repaired machines.** Forge stays the most legible faction because it is the
campaign faction: one automatic ability, one deploy unit that anchors itself when flyers come, and one aimed spell.

**Tech tree**
```
Command Yard
 ├─ Habitat
 ├─ Barracks ............ Rifleman, Grenadier*, Fitter (needs Armory)
 │   ├─ Armory .......... research: Weapons I-III, Armor I-III, Long Barrels, Afterburners, Quick Anchors, Fast Fuses
 │   ├─ Gun Turret
 │   └─ Foundry ......... Walker, Jackrig (needs Armory), Breaker (needs Crane Hall)
 │       ├─ Airstrip .... Hawk
 │       └─ CRANE HALL (needs Foundry + Armory) ... Dockbarge
 └─ Flux Pump                                   (* Grenadier needs the Armory, as today)
```

**New structure: Crane Hall.** A heavy fabrication hall where the Corps assembles its biggest machines: a long hall
with a travelling gantry crane on top and an open roof bay the Dockbarge lifts out of.
```js
f_crane: b({ name: 'Crane Hall', faction: 'forge', hp: 1000, size: [3, 3], cost: { ore: 200, flux: 200 }, time: 60,
  req: ['f_foundry', 'f_armory'], tags: ['armored', 'mech', 'producer'], trains: ['f_dock'], hotkey: 'K' }),
```

#### Fitter (support caster, tier 2.5): Barracks, needs the Armory
*A Corps fitter with a welding rig and a satchel of plate. Welds machines back together in the field, and can bolt a
squad into braced plate that turns aside blasts.*
```js
f_fitter: u({ name: 'Fitter', faction: 'forge', hp: 70, armor: 1, cost: { ore: 75, flux: 50 }, supply: 2, time: 26,
  speed: 2.8, radius: 0.35, sight: 9, tags: ['light', 'bio'], req: ['f_armory'], hotkey: 'F', support: true,
  energy: { max: 150, start: 75, every: 1.25 }, abilities: ['brace', 'weld'],
  weapon: { range: 4, dmg: 4, cd: 1.0, fx: 'rivet' } }),
```
- **Weld** (automatic, cooldown 4 s, no energy): restores 15 hp to the own **mech** unit (not structures) with the
  lowest hp % within 4 tiles (ties: lowest id). Sustained 3.75 hp/s, free, and it walks with the army. It does not
  touch infantry: Forge's infantry is protected by Brace instead of healed.
- **Brace** (Q, slot 5; point, range 6, radius 1.5, 75 energy, 0.5 s wind-up): own Forge ground units inside are
  Braced for 10 s: blast damage taken halved, 25 % slower.
  - A Strider hit on a Rifleman drops from 27 to 13, and its splash on the neighbours from 13 to 6. A Grenadier shell
    in the mirror drops from 14 to 7. Brambles, Shed Thorns, Broadside and Flare are halved too.
  - Skitter and Thrasher bites, Lancer beams and Spitter spit are not blasts, so Brace does almost nothing against
    Thornkin's main army. It is Forge's answer to Lumen splash and to tier-3 area damage, not a further edge in Forge's
    winning matchup.
  - Counterplay: Braced units are slow, so kite them or disengage; focus the Fitter before it casts.
- **Countered by:** focus fire (70 hp, walks with the army), Rotsap (halves Weld), single-target damage.
- **Reads as:** a stocky infantryman with a backpack crane arm and an orange weld spark at its tip. Far zoom: a
  Rifleman shape plus a hooked arm. Weld is a short cached orange beam.

#### Jackrig (anchored anti-air, tier 2.5): Foundry, needs the Armory
*A crane tractor that drops four outrigger legs and bolts itself down into a flak battery: the same rig the Corps uses
to lift pump heads.*
```js
f_outrig: u({ name: 'Jackrig', faction: 'forge', hp: 200, armor: 2, cost: { ore: 125, flux: 75 }, supply: 3, time: 30,
  speed: 2.6, radius: 0.55, sight: 10, tags: ['armored', 'mech'], req: ['f_armory'], hotkey: 'O',
  abilities: ['mode'], mode: { to: 'f_outrig_d', time: 2 }, autoMode: 'outrigger',
  weapon: { range: 5, dmg: 6, cd: 1.0 } }),                                    // mobile: cab gun, ground only
f_outrig_d: u({ name: 'Jackrig (anchored)', faction: 'forge', hp: 200, armor: 2, cost: { ore: 125, flux: 75 },
  supply: 3, speed: 0, radius: 0.55, sight: 12, tags: ['armored', 'mech'], trainable: false,
  abilities: ['mode'], mode: { to: 'f_outrig', time: 1 }, autoMode: 'outrigger',
  weapon: { range: 9, dmg: 12, cd: 1.0, ground: false, air: true, splash: 0.8, bonus: { armored: 6 }, fx: 'flak' } }),
```
- **Anchor / Pack** (D, slot 4): anchoring takes 2 s (0.75 s with Quick Anchors), packing 1 s. A move order packs it
  first.
- **Automatic switching** (only with no orders and no target, never on Hold):
  - anchors when an enemy air unit is within 10 tiles and no enemy ground unit is within 5 tiles;
  - packs when an enemy ground unit is within 5 tiles and no enemy air unit is within its reach (9 tiles).
  - So a parked group anchors when flyers come and packs to defend itself against ground units. Stop clears orders
    and lets the rules run again. Hold keeps whatever form it is in.
  - *As built (M5 review):* the plan said 12 tiles (the anchored sight) for both rules. A flyer between 9 and 12
    tiles then kept a Jackrig anchored without a shot, even with Skitters chewing on it, and a scout parked a
    patrolling one for good; and 12 tiles is past the mobile form's sight (10), so the switch gave away unseen
    flyers. The air test is now 10 tiles (the reach plus one, the mobile sight), and ground units close win over a
    flyer out of reach.
- **Numbers (anchored):** 17 dps against armoured air (Hawk, Glider, capitals), 12 against Wasps, 50 % splash to
  neighbours. It outranges every air unit (Hawk 5, Glider 6, Gloriole 7). Equal-cost ratios: Dockbarge 1.29,
  Gloriole 1.73 in its favour. A Dockbarge's Field Dock mends Jackrigs (they are mech), which is Forge's answer to
  the Gloriole.
- **Countered by:** any ground unit (anchored it cannot shoot ground; mobile it does 4 dps to a Walker), attacks during
  the anchoring, Sower brambles and Heliostats from beyond 9 tiles.
- **Reads as:** a long crane cab. Anchored, four legs splay and the flak drum points up. Both silhouettes survive far
  zoom.

#### Breaker (siege, tier 3): Foundry, needs the Crane Hall
*A slow mortar carriage that throws drill-charge shells: the Corps' own ore-breaking charges, pointed at walls.*
```js
f_breaker: u({ name: 'Breaker', faction: 'forge', hp: 220, armor: 1, cost: { ore: 200, flux: 150 }, supply: 4, time: 40,
  speed: 2.0, radius: 0.6, sight: 11, tags: ['armored', 'mech'], req: ['f_crane'], hotkey: 'B',
  weapon: { range: 10, min: 3, dmg: 30, cd: 4.0, splash: 1.0, land: 1.25, siege: true, bonus: { structure: 60 }, up: 3,
    fx: 'lob' } }),
```
- **No deploy.** Shells land 1.25 s after firing at the aimed point (full damage within 0.4 tiles, 50 % to 1.0 tile).
  Fast Fuses cuts the flight to 0.75 s.
- **Against structures:** reach 10.6 tiles (range + radius) against a Gun Turret's 8 (range 7 + half its width). 89
  per shell to a turret: one Breaker kills one in 4 shells (about 13 s), three in about 5 s. A shelled structure is
  Shaken (no repair for 5 s), and a Breaker fires every 4 s, so Engineers cannot out-repair a shelling.
- **Against units:** 7.5 dps if the target stands still, nothing if it keeps moving.
- **Sight 11** covers its whole reach, so it fires on what it sees by itself (2.3).
- **Countered by:** anything fast inside 3 tiles, air (no anti-air), moving out of the marker, Heliostats (11).
- **Reads as:** a squat four-wheeled mortar carriage with a fat vertical mortar tube and a shell rack (as built in M6:
  the planned two-legged plant read like the Walker at game zoom). Shells are visible `lob` arcs with a landing
  marker.

#### Dockbarge (pinnacle, air capital): Crane Hall
*A flying repair dock: a gantry barge on rotor pods that the Long Haul lowers over a battle line. Its cranes patch the
machines beneath it while its deck guns hammer the ground.*
```js
f_dock: u({ name: 'Dockbarge', faction: 'forge', hp: 1200, armor: 3, cost: { ore: 400, flux: 300 }, supply: 8, time: 75,
  speed: 2.2, radius: 1.0, air: true, sight: 11, tags: ['armored', 'mech', 'capital'], req: ['f_crane'], hotkey: 'D',
  limit: 2, abilities: ['broadside', 'dock'],
  weapon: { range: 6, dmg: 24, cd: 1.2, bonus: { armored: 8 }, up: 3, fx: 'cannon' } }),   // ground only
```
- **Weapon:** 20 dps, 26.7 against armoured; ground only.
- **Field Dock** (aura): own Forge mech units within 3 tiles (not capitals) get Mend 3. Engineers can repair the
  Dockbarge at the capital rate (5 hp/s each, at most 2: 3.11).
- **Broadside** (E, slot 6; point, range 9, cooldown 45 s): a 2 s marker of radius 2 tiles, then 40 damage to enemy
  ground units (armour applies; workers take half) and 100 to structures, full in the whole ring. It kills nothing
  healthy on its own: Riflemen are left at 10 hp, Skitters at 6. It softens a clump before the guns, and it breaks
  structures.
- **Countered by:** every faction's anti-air. Equal-cost ratios in the answerer's favour: Rifleman 2.35, Spitter 1.76,
  Lancer 1.66, anchored Jackrig 1.29. Hawks, Wasps and Gliders take no return fire. Glorioles beat it outright; Forge
  answers Glorioles with Jackrigs under the Field Dock.
- **Reads as:** the largest Forge silhouette: a rectangular barge with four rotor pods and a hanging crane gantry (its
  signature shape). Far zoom: a thick grey rectangle with four circles.

#### Changes to existing Forge units
No base stats change. Research adds Long Barrels (Rifleman range 5 → 5.5) and Afterburners (Hawk speed 3.6 → 4.5).
Train lists: Barracks + Fitter; Foundry + Jackrig, Breaker; Crane Hall: Dockbarge. The Engineer's build list gains
the Crane Hall (on the Advanced page, 4.0).

---

### 4.2 Thornkin: "growth and attrition"

Late-game shape: **mass and attrition behind a grinding front.** Thornkin get the fewest manual orders: one aimed
spell and one self-cast that also fires by itself. They gain a way through armour and repairs, a catcher for fleeing
units, and anti-tower. The new units come from the root, sap and seed side of the fiction (Old Marrow), away from the
burrowing insect-swarm template: no burrowing, no evolving units, no spawned minions, no ground carpet, no spine
throwers.

**Tech tree**
```
Hive Heart
 ├─ Brood Nest
 ├─ Spawning Den ........ Skitter, Spitter*, Grafter (needs Pool), Burrback (needs Pool)
 │   ├─ Mutation Pool ... research: Weapons I-III, Carapace I-III, Clinging Burrs, Wing Membranes
 │   ├─ Thorn Spine
 │   └─ Bone Pit ........ Thrasher, Sower (needs Taproot), Rootmaw (needs Taproot)
 │       ├─ Wasp Spire .. Wasp
 │       └─ TAPROOT (needs Bone Pit + Mutation Pool) ... research: Bark Hide, Deep Roots
 └─ Sap Well                                    (* Spitter needs the Pool, as today)
```

**New structure: Taproot.** A root mass grown down to deep flux: a knotted mound around an amber heart-bulb.
```js
t_taproot: b({ name: 'Taproot', faction: 'thorn', hp: 850, size: [3, 3], cost: { ore: 175, flux: 200 }, time: 55, regen: 3,
  req: ['t_pit', 't_pool'], tags: ['armored', 'bio'], research: true, hotkey: 'R' }),
```

#### Grafter (support caster, tier 2.5): Spawning Den, needs the Mutation Pool
*A slow gardener-beast that grafts living tissue. The swarm heals faster around it, and the rotting sap it sprays
softens plate and stone and spoils whatever the enemy tries to mend.*
```js
t_grafter: u({ name: 'Grafter', faction: 'thorn', hp: 90, armor: 0, regen: 2, cost: { ore: 75, flux: 75 }, supply: 2,
  time: 24, speed: 3.0, radius: 0.4, sight: 9, tags: ['light', 'bio'], req: ['t_pool'], hotkey: 'G', support: true,
  energy: { max: 150, start: 75, every: 1.25 }, abilities: ['rotsap', 'quicken'],
  weapon: { range: 3, dmg: 5, cd: 1.0, fx: 'spit' } }),
```
- **Sapflow** (aura): own Thornkin units within 3 tiles get Mend 2 (+2 hp/s on top of their own regeneration).
  Strongest wins, so Grafters do not stack. A Thrasher goes from 3 to 5 hp/s, a Spitter from 1 to 3.
- **Rotsap** (Q, slot 5; point, range 7, radius 1.75, 75 energy, 0.75 s wind-up shown as a sap spray): enemy units and
  structures inside are Rotted for 10 s: armour −2 (never below 0), and repair, Weld, Mend and Field Dock on them are
  halved.
  - Against a Walker (armour 2 → 0) a Skitter bites for 6 instead of 4 (+50 %), a Spitter hits for 12 instead of 10.
    A Gun Turret's armour goes from 1 to 0, and an Engineer repairing it heals half as fast.
  - Shields ignore armour, so it does little to Lumen: it is aimed at Forge, Thornkin's losing matchup, and it is
    Thornkin's anti-sustain.
  - Counterplay: spread during the wind-up; kill the Grafter.
- **Countered by:** Shatter Tone (Seared stops Sapflow's Mend), focus fire (90 hp), splash on the clump around it.
- **Reads as:** a hunched, broad-backed creature with drooping fronds and a sap sac. Far zoom: a wide low blob.

#### Burrback (catcher, tier 2.5): Spawning Den, needs the Mutation Pool
*A quick, bristling beast grown from a seed husk. It flings hooked burrs that stick to hide, plate and wing alike and
drag at whatever they catch, so the swarm can close in.*
```js
t_burr: u({ name: 'Burrback', faction: 'thorn', hp: 100, armor: 1, regen: 1, cost: { ore: 75, flux: 50 }, supply: 2,
  time: 22, speed: 3.8, radius: 0.42, sight: 9, tags: ['light', 'bio'], req: ['t_pool'], hotkey: 'B',
  weapon: { range: 4.5, dmg: 7, cd: 1.0, air: true, onHit: { status: 'slow', pct: 30, dur: 2 }, fx: 'burr' } }),
```
- **Burrs** (passive, shown in the entity card): every hit slows the target 30 % for 2 s (strongest wins, so more
  Burrbacks do not slow more; they keep it slowed). Clinging Burrs raises the slow against air units to 50 %.
- **Role:** low damage (7 dps, 5 against armour 2), high control. It is not a damage core: Thornkin's ranged damage
  stays with the Spitter. A slowed Lancer (3.0 → 2.1) can no longer kite Thrashers and Skitters; a slowed Walker
  (2.25 → 1.6) cannot back away from brambles; a slowed Hawk or Glider cannot escape Spitters.
- **Countered by:** splash and anti-light damage (Grenadier, Carillon, Flare), anything that outranges 4.5 (Lancer 7,
  Walker 6), because it has to come close to land burrs.
- **Reads as:** a low, round, fast beast covered in hooked seed burrs, with a thick tail it flicks to throw them (a
  burdock-head silhouette, no quills, no serpent body).

#### Sower (siege and area denial, tier 3): Bone Pit, needs the Taproot
*A hunched beast that flings swollen seed pods. Where a pod lands, thorn brambles burst up and grind whatever stays
inside, stone included.*
```js
t_sower: u({ name: 'Sower', faction: 'thorn', hp: 260, armor: 1, regen: 3, cost: { ore: 150, flux: 150 }, supply: 4,
  time: 36, speed: 2.6, radius: 0.6, sight: 10, tags: ['armored', 'bio'], req: ['t_taproot'], hotkey: 'S',
  weapon: { range: 9, min: 3, dmg: 15, cd: 5.0, land: 1.0, splash: 0.75, zone: 'bramble', siege: true, up: 2, fx: 'pod' } }),
```
- **How it fires:** a pod lands 1.0 s after firing (15 damage, splash 0.75). A **bramble** zone (3.9) then grows
  there: radius 1.25, 6 s, 5 damage every 0.5 s to enemy ground units and 10 to structures, ignoring armour; units
  inside are slowed; workers take half.
- **Numbers:** a unit that stays takes up to 60; one that walks out takes 15-25. A structure takes 120 plus the pod
  (about 27 dps per Sower), and is Shaken: one Sower kills a Gun Turret in about 11 s from 9 tiles (the turret reaches
  8).
- **Countered by:** stepping out, fast units inside 3 tiles, air, Breakers and Heliostats outranging it (10 and 11),
  Brace (halves brambles).
- **Reads as:** a heavy beast with a cratered back of seed sacs. Brambles are a rust-brown thorn decal at every zoom.

#### Rootmaw (pinnacle, ground capital): Bone Pit, needs the Taproot
*A walking knot of root and jaw, grown for years under a Hive Heart. Its tendrils drink the life out of whatever they
bite, and it sheds thorns when crowded.*
```js
t_rootmaw: u({ name: 'Rootmaw', faction: 'thorn', hp: 1100, armor: 3, regen: 6, cost: { ore: 350, flux: 250 }, supply: 8,
  time: 70, speed: 2.0, radius: 0.75, sight: 9, tags: ['armored', 'bio', 'capital'], req: ['t_taproot'], hotkey: 'M',
  limit: 2, close: true, abilities: ['shed'],
  weapon: { range: 2.5, dmg: 28, cd: 1.0, drain: 30, up: 3, fx: 'tendril' } }),   // ground only
```
- **Drain** (passive, shown in the entity card): heals 30 % of the hp damage it deals. Shield damage gives nothing, so
  Lumen feed it little. Against a Walker it deals 26/s and heals 7.8/s, plus 6/s regeneration: about 14 hp/s while
  fighting. Seared blocks both drain and regeneration.
- **Shed Thorns** (E, slot 6; self, cooldown 25 s, 0.3 s wind-up; also casts itself when 4 or more enemy ground units
  are within 2.5 tiles): 35 blast damage (armour applies) to enemy ground units within 2.5 tiles, and Slow 25 % for
  3 s.
- **Speed 2.0** is slower than every Forge and Lumen ground unit except the Breaker, so it reads as rooted, not
  charging, and ranged units can kite it.
- **Hand numbers (equal cost, standing fight, before Shed Thorns):**
  - 2.67 Walkers deal 62.9 dps; the Rootmaw nets −49 hp/s and dies in about 22 s, after killing about 2 Walkers.
    Walkers win, more clearly when they kite (range 6 against 2.5, speed 2.25 against 2.0).
  - 3.4 Lancers deal about 60 dps; it nets about −50 hp/s, dies in about 22 s and kills about 3.6 Lancers (an even
    trade). Kiting (3.0 against 2.0, range 7) or Shatter Tone (no sustain: dies in about 18 s, kills about 3) tips it
    to Lumen.
  - These replace the calculator ratios of revision 1 and are checked in an M7 lab with drain and Shed Thorns on.
  - **Measured (M7 review, `scripts/rootlab.mjs`, seeds 1-12, the layout varied by seed, each fight at the whole
    counts just under and just over equal value):** Walkers beat it at equal value (2 Rootmaws against 5 Walkers,
    94 % of their value, 3-9; against 6 Walkers 0-12; with 12 Spitters beside them against 10 or 11 Walkers 0-12).
    Lancers alone do **not**: 2 Rootmaws beat 6 Lancers (88 %) 12-0 and 7 Lancers (102 %) 7-3 (with the kit off
    4-8), because Hard's Lancers do not kite a melee unit that walks into them. In a mixed army Lancers win
    (2 Rootmaws and 12 Spitters against 13 Lancers 3-9, against 14 Lancers 1-11). Drain and Shed Thorns move a fight
    by about 3 wins in 12, never more.
- **Countered by:** Walkers (they kite it and win at equal value), Shatter Tone, every air unit; Lancers only inside
  a mixed army (alone, at equal value, they trade evenly with it at best).
- **Reads as:** a bulbous mass on six root-legs with a ring of tendrils at the front, amber-veined (the Old Marrow
  colour). The largest Thornkin silhouette.

#### Changes to existing Thornkin units
No base stats change. Research adds Wing Membranes (Wasp range 3 → 4) and Bark Hide (Thrasher armour 2 → 3, Sower
1 → 2). Train lists: Den + Grafter, Burrback; Bone Pit + Sower, Rootmaw. The Grub's build list gains the Taproot (on
the Advanced page).

---

### 4.3 Lumen Accord: "resonance and light"

Late-game shape: **few, very strong units that protect each other.** Shields are traded around: the Cantor mends them,
the Gloriole takes blows meant for others while it holds still. Lumen's weakness to regeneration and swarms gets two
targeted answers. The new units avoid the other games' crystal-faction signatures on purpose: no warp-in at power
fields, no blink, recall or teleport, no merging casters, no drone carrier, no cloak field, no barriers, no stasis.

**Tech tree**
```
Beacon
 ├─ Prism
 ├─ Sanctum ............. Warden, Lancer*, Cantor (needs Archive)
 │   ├─ Archive ......... research: Weapons I-III, Shell I-III, Resonant Shields, Deep Chorus
 │   │   ├─ Resonator ... Strider, Carillon, Heliostat (needs Lens Garden)
 │   │   │   └─ LENS GARDEN (needs Resonator) ... research: Swift Unfolding, Skysail Facets
 │   │   └─ Skyloom ..... Glider, Gloriole (needs Lens Garden)
 │   └─ Obelisk
 └─ Condenser                                   (* Lancer needs the Archive, as today)
```

**New structure: Lens Garden.** A crystal lens array that focuses deep flux into light: a ring of tall lenses grown
around a clear core.
```js
l_lens: b({ name: 'Lens Garden', faction: 'lumen', hp: 500, shields: 500, size: [3, 3], cost: { ore: 200, flux: 200 },
  time: 60, req: ['l_resonator'], tags: ['armored', 'energy'], research: true, hotkey: 'L' }),
```

#### Cantor (support caster, tier 2.5): Sanctum, needs the Archive
*A slender crystal singer. Its steady note re-tunes allied shields. One discordant tone cracks living things so that
their flesh cannot knit.*
```js
l_cantor: u({ name: 'Cantor', faction: 'lumen', hp: 60, shields: 90, armor: 0, cost: { ore: 75, flux: 100 }, supply: 2,
  time: 28, speed: 3.0, radius: 0.4, sight: 9, tags: ['light', 'energy'], req: ['l_archive'], hotkey: 'C', support: true,
  energy: { max: 150, start: 75, every: 1.25 }, abilities: ['shatter', 'refrain'],
  weapon: { range: 4, dmg: 6, cd: 1.2, fx: 'beam' } }),
```
- **Refrain** (automatic, cooldown 3 s, no energy): restores 15 shields to the own unit within 5 tiles (not itself)
  with the **largest missing share** of its shields (at least 15 missing; ties: lowest id). Sustained 5 shields/s.
  Choosing by share, not amount, keeps it from always feeding a Gloriole. It works during the 7 s shield delay and
  **does not reset `lastHit`**. Seared targets are skipped.
- **Shatter Tone** (Q, slot 5; point, range 7, radius 1.5, 75 energy, 1.0 s wind-up ring): 10 damage (armour ignored)
  to enemies inside, which are **Seared** for 10 s: no natural regeneration, Mend, drain or shield recharge. Repair and
  Weld are not affected.
  - 6 Thrashers and a Grafter lose about 30 hp/s of healing for 10 s; a Rootmaw loses about 14 hp/s.
  - It is aimed at Thornkin, Lumen's losing matchup. Against Forge it only removes Field Dock's Mend, so it does not
    widen Lumen's edge there.
- **Countered by:** focus fire (60 hp + 90 shields), stepping out of the ring, Burrbacks and Wasps chasing it.
- **Reads as:** a tall, thin crystal figure with a bell-shaped head. Far zoom: a thin bright spike.

#### Carillon (anti-swarm front line, tier 2.5): Resonator
*A walking cluster of crystal bells. Every few seconds it rings, and the light of the ring strikes everything near it.
Small creatures cannot stand the sound.*
```js
l_carillon: u({ name: 'Carillon', faction: 'lumen', hp: 200, shields: 150, armor: 1, cost: { ore: 175, flux: 100 }, supply: 3,
  time: 32, speed: 2.8, radius: 0.55, sight: 9, tags: ['armored', 'energy'], hotkey: 'C', close: true,
  weapon: { range: 2.5, nova: 3.0, novaFull: 1.5, dmg: 12, cd: 1.6, bonus: { light: 8 }, fx: 'chime' } }),   // ground only
```
- **Ring** (its weapon; explained in the entity card): fires when an enemy ground unit is within 2.5 tiles and hits
  every enemy ground unit within 3 tiles: full damage within 1.5 tiles, half beyond. 19 to each Skitter close in per
  ring (a pack around it dies in 3 rings, 4.8 s), 9 to those at the edge. Only 6.25 dps against a single Walker.
- **Niche by design:** it is a front-line answer to melee swarms (Skitters, and Wardens in numbers) and workers,
  not a general unit. *Measured in the M5 review* (equal-cost duels, three offsets each): 1 Carillon beats 7 Skitters
  with 115-120 hp left and 2 beat 14; 1 loses to 3 Wardens (which keep 147 hp) but 2 beat 5; 1 loses to a Thrasher
  (which keeps 263 of 320), so a Thrasher is no Carillon target. Its adoption is gated (M5): it must be trained in Lumen games against Thornkin and must not dominate
  any mirror.
- **Countered by:** ranged armour (Walkers and Lancers win cost for cost by a wide margin, about 4.8 and 3.1 from the
  revision 1 calculator, before the wider ring), kiting, siege.
- **Reads as:** a squat walker topped with three hanging crystal bells. A ring is a cached expanding pale-gold circle.

#### Heliostat (deployed siege, tier 3): Resonator, needs the Lens Garden
*A crystal walker that unfolds into a field of mirrors and focuses a beam on one point until the stone cracks.*
```js
l_helio: u({ name: 'Heliostat', faction: 'lumen', hp: 150, shields: 150, armor: 1, cost: { ore: 225, flux: 175 }, supply: 4,
  time: 40, speed: 2.4, radius: 0.6, sight: 10, tags: ['armored', 'energy'], req: ['l_lens'], hotkey: 'H',
  abilities: ['mode'], mode: { to: 'l_helio_d', time: 3 },
  weapon: { range: 3, dmg: 4, cd: 1.5, fx: 'beam' } }),                       // folded: a token glint
l_helio_d: u({ name: 'Heliostat (unfolded)', faction: 'lumen', hp: 150, shields: 150, armor: 1, cost: { ore: 225, flux: 175 },
  supply: 4, speed: 0, radius: 0.6, sight: 12, tags: ['armored', 'energy'], trainable: false,
  abilities: ['mode'], mode: { to: 'l_helio', time: 2 },
  weapon: { range: 11, min: 4, dmg: 24, cd: 3.0, siege: true, bonus: { structure: 66 }, up: 2, fx: 'beam' } }),
```
- **Unfold / Fold** (D, slot 4; manual): 3 s to unfold (1.5 s with Swift Unfolding), 2 s to fold. Folded, it carries
  only a token glint (2.7 dps), so the AI's army code always finds a weapon.
- **Numbers:** 30 dps against structures from 11 tiles (a Gun Turret in about 10 s plus the unfold). 8 dps against
  units. Its reach out-sieges the Breaker (10) and the Sower (9): siege wars have a clear order.
- **Countered by:** anything inside 4 tiles, air, attacks during the unfold, Broadside (it cannot dodge while
  unfolded).
- **Reads as:** folded, a tall narrow walker with closed petals; unfolded, a wide fan of mirror petals.

#### Gloriole (pinnacle, air capital): Skyloom, needs the Lens Garden
*A Lattice elder that rose off the ground: a slow, floating star of clear crystal. When it settles, the light it holds
covers everything below it, and it can flare bright enough to sear small creatures.*
```js
l_lode: u({ name: 'Gloriole', faction: 'lumen', hp: 500, shields: 750, armor: 2, cost: { ore: 400, flux: 350 }, supply: 8,
  time: 80, speed: 2.0, radius: 1.0, air: true, sight: 11, tags: ['armored', 'energy', 'capital'], req: ['l_lens'],
  hotkey: 'O', limit: 2, abilities: ['flare', 'cover'],
  weapon: { range: 7, dmg: 36, cd: 1.8, air: true, bonus: { armored: 14 }, up: 3, fx: 'beam' } }),
```
- **Weapon:** hits ground and air, 20 dps, 27.8 against armoured. It beats Hawks (equal-cost 0.54 for the Hawk),
  Gliders (0.70) and Wasps (0.82). Massed basic anti-air beats it: Rifleman 4.32, Spitter 2.69, Lancer 2.04,
  anchored Jackrig 1.73.
- **Covering Light** (aura, works only while **settled**: the Gloriole has not moved between two aura checks, about
  1 s): own Lumen units within 4 tiles (not capitals, not structures) are Covered. `cut = floor(dmg * 35 / 100)` of
  each hit on a Covered unit is taken from the covering Gloriole's shields instead (at most what it has), before the
  target's own shields and armour. Its `lastHit` is set, so it does not recharge while it covers. Its hp is never
  used.
  - **Which Gloriole covers:** the lowest-id settled Gloriole in range wins outright. When its shields reach 0 it stops
    covering, and the next lowest-id settled Gloriole in range that still has shields takes over at its next refresh
    (at most 10 ticks later). With none, cover ends when the 12-tick status runs out.
  - Field name: `coverBy`. (`shelterOf()` already means "a worker inside its structure", game.js:958.)
- **Flare** (E, slot 6; self, cooldown 40 s, 0.5 s glow): 30 damage (+30 against light units, but not workers;
  workers take half) to every enemy unit, ground and air, within 3 tiles; those hit are Seared for 5 s. Riflemen and
  Skitters die outright; Spitters survive.
- **Countered by:** massed cheap anti-air from outside 3 tiles; forcing it to move (cover stops); spreading damage into
  its escort to drain the shared pool; anchored Jackrigs. It is slow (2.0).
- **Reads as:** a large many-pointed crystal with a slowly turning inner core (a few cached frames, chosen by frame
  index). Settled, its points flare outward (a second cached pose), so players can see when cover is on. **Not a disc
  or saucer.** Far zoom: a bright star shape.

#### Changes to existing Lumen units
No base stats change. Research adds Resonant Shields (shield delay 7 s → 5 s for Lumen units) and Skysail Facets
(Glider speed 3.3 → 4.0). Train lists: Sanctum + Cantor; Resonator + Carillon, Heliostat; Skyloom + Gloriole. The
Mote's build list gains the Lens Garden (on the Advanced page).

### 4.4 Active orders per faction

| Faction | Manual (key) | Automatic or passive (entity card only, no button) |
|---|---|---|
| Forge | Brace (Q), Broadside (E), Anchor/Pack (D, also automatic) | Weld, Field Dock, Jackrig switching |
| Thornkin | Rotsap (Q), Shed Thorns (E, also automatic) | Sapflow, Burrs, Drain, brambles |
| Lumen | Shatter Tone (Q), Flare (E), Unfold/Fold (D) | Refrain, Ring, Covering Light |

Three or fewer per faction, within the genre study's limit of 4-6.

---

## 5. Counter web and match timeline

### 5.1 How each new unit is answered

Numbers in brackets are equal-cost square-law ratios from a scratch calculator (shots to kill with armour and shields,
no range, splash, abilities or regeneration). Above 1 means the answering unit wins cost for cost. Siege, casters,
abilities and the units changed in revision 2 rest on the rules and hand numbers above; all of them are checked in
the milestone labs.

| New unit | Forge answer | Thornkin answer | Lumen answer |
|---|---|---|---|
| **Fitter** (Forge caster) | mirror: Hawks snipe it; Breaker shells on the clump | Skitters run it down; Rotsap halves Weld; bites ignore Brace | Lancers snipe it from 7; Gliders pick it off; single-target beams ignore Brace |
| **Jackrig** (Forge flak) | Walkers, Breakers; keep air outside 9 tiles | Skitters and Thrashers (it cannot shoot ground anchored); brambles from 9 | Heliostat from 11; Wardens and Carillons walk in |
| **Breaker** (Forge siege) | Hawks dive it | Skitter packs inside 3 tiles; Wasps; keep moving | Heliostat outranges it (11 vs 10); Gliders; Wardens |
| **Dockbarge** (Forge capital) | Riflemen (2.35), Hawks, Jackrigs (1.29) | Spitters (1.76), Wasps (no return fire), Burrbacks keep it slowed | Lancers (1.66), Gliders, Gloriole |
| **Grafter** (Thornkin caster) | Grenadier splash; Riflemen focus it | mirror | Shatter Tone stops Sapflow; Lancer snipes from 7 |
| **Burrback** (Thornkin catcher) | Grenadiers; Walkers and Riflemen outrange it | mirror; Skitters | Carillon, Lancers (range 7), Flare |
| **Sower** (Thornkin siege) | Breakers outrange it; Hawks; Riflemen inside 3 tiles; Brace halves brambles | mirror | Heliostat; Gliders; Shatter Tone stops its regeneration |
| **Rootmaw** (Thornkin capital) | Walkers kite it (2.25 vs 2.0); Dockbarge overhead; Broadside | mirror | Shatter Tone; Gloriole overhead; Lancers inside a mixed army (alone they trade evenly at best, M7 lab) |
| **Cantor** (Lumen caster) | Hawks and Riflemen focus it; Broadside | Burrbacks, Wasps; Skitters run it down (4.1 vs 3.0) | mirror |
| **Carillon** (Lumen anti-swarm) | Walkers, Breakers, kiting Riflemen | Spitters and Burrbacks from range, brambles; never send Skitters in | mirror; Lancers |
| **Heliostat** (Lumen siege) | Hawks; Broadside on it unfolded; anything inside 4 tiles | Skitters inside 4 tiles; Wasps; catch it folded | mirror |
| **Gloriole** (Lumen capital) | massed Riflemen (4.32), anchored Jackrigs under the Field Dock (1.73); do not clump under it | massed Spitters (2.69); Burrbacks keep it slowed so it cannot escape; spread against Flare | Lancers (2.04) |

### 5.2 Gap matrix after the upgrade

| Need | Forge | Thornkin | Lumen |
|---|---|---|---|
| Anti-air | Rifleman, Hawk, Turret, **Jackrig** | Spitter, Wasp, Spine, **Burrback** (slows flyers) | Lancer, Glider, Obelisk, **Gloriole** |
| Anti-armour | Walker, **Dockbarge** | **Rotsap**, **brambles** (ignore armour), **Rootmaw** | Lancer, Glider, **Gloriole** |
| Anti-swarm | Grenadier, **Broadside** | Thrasher, **Shed Thorns**, brambles | Strider, **Carillon**, **Flare** |
| Anti-tower (outranges 7-8) | **Breaker** 10 | **Sower** 9 | **Heliostat** 11 |
| Sustain | Repair, **Weld**, **Field Dock** | Regeneration, **Sapflow**, **Drain** | Shields, **Refrain**, **Covering Light** |
| Anti-sustain | siege makes structures Shaken | **Rotsap** (halves repair and healing) | **Shatter Tone**, **Flare** (stop regeneration) |
| Anti-blast | **Brace** | spread | Covering Light, shields |
| Positional | **Jackrig**, Brace | brambles, Burrs | **Heliostat**, Covering Light |

Every faction answers every threat, each in its own shape: Forge answers air with a ground emplacement, Thornkin by
slowing flyers into its spitters, Lumen with a capital flyer.

### 5.3 How the loop is meant to move

Today's open-field results (BALANCE.md 4, Normal, all six 2-player maps): Forge beats Thornkin 58 %, Thornkin beats
Lumen 55 %, Forge against Lumen 48 %. Each faction's new tools aim at its losing matchup and are built so they help
little in its winning one. The loop should compress in the late game, never flip, and **no winning total may grow**
(11.2).

| Losing matchup | Cause today | New tool | Why it does not widen the winner's other matchup |
|---|---|---|---|
| Thornkin vs Forge | armour eats small hits; repair | Rotsap, brambles, Burrback | Rotsap's armour cut does little to shields, so it barely helps against Lumen |
| Lumen vs Thornkin | regeneration outlasts Lumen damage; swarms | Shatter Tone, Carillon, Flare | Seared no longer stops repair or Weld, so it barely touches Forge |
| Forge vs Lumen | Strider splash on clumped infantry | Brace, Breaker, Jackrig (vs Gliders) | Brace does not halve bites, so it barely helps against Thornkin |

Research was chosen the same way: Long Barrels is +0.5 range (not +1, which would have out-ranged Spitters by a full
tile), Bark Hide is armour (it matters against Forge's small hits much more than against Lumen's large ones).

### 5.4 Anti-turtle, anti-deathball, siege and capital wars

- **Turtles:** a 4-turret line (1,200 hp) falls from outside its reach to 3 Breakers in about 21 s, 3 Sowers in 15-20 s
  if the defender stays in, or 3 Heliostats in about 18 s after unfolding. Shelled structures are Shaken, so Engineers
  cannot out-repair a shelling (one Engineer heals a Gun Turret at 20 hp/s today; two would cancel three Breakers
  without that rule). The defender must come out, and siege dies to a sortie. Siege forces fights.
- **Deathballs:** Broadside, Rotsap and brambles, Shatter Tone and Flare all reward spreading. Hard's existing "spread
  against splash" rule extends to markers, within its human-like limits (7.2).
- **Siege order:** Heliostat 11 > Breaker 10 > Sower 9 > towers 7-8. Each siege unit dies to the fast units of the
  faction it outranges: Skitters reach Breakers, Wardens and Carillons reach Sowers, Hawks reach Heliostats.
- **Capital wars:** no capital beats every other. The Gloriole beats the Dockbarge (which cannot shoot air); Forge
  answers it with Jackrigs under the Field Dock. Broadside and Jackrigs hit the Rootmaw and the Gloriole. The
  Rootmaw touches neither flyer. Massed basic anti-air hard-counters both air capitals.

### 5.5 Match timeline (2-player, Normal AI or an average player)

| Time | Today | With Deep Tier |
|---|---|---|
| 0:00-5:00 | opening, tier 1, first producers | **unchanged** |
| 5:00-9:00 | tier 2 and air; first big attack about 9:00 | also one caster and one utility unit; the first attack still comes about 9:00, now with support |
| 9:00-13:00 | usually decided; stalemates at tower lines end in timeouts | tier-3 structure at about 9-11 min, usually after a second base; siege breaks tower lines; Weapons/Armor III start |
| 13:00+ | more of the same four units | pinnacles (70-80 s to build) anchor the army; tier-3 units are flux-heavy, so a third and fourth vent decide who can afford them, and expansions become raid targets |

**Economy note.** A base has 2 vents of 2,000 flux, at most about 2.5 flux/s each when saturated, so its flux runs
out around minute 14-16. The tier-3 flux bill (about 1,600 for research, 600-700 for two pinnacles, 150-175 per siege
unit, 200 for the structure) is more than one base has left after tier 2. **Tier 3 is a second-base investment by
design.** The adoption gates in 11.2 are measured per map size, and the AI's timing is tuned before any cost.

Expected effect: games decided by 12 minutes do not change; long games get shorter because siege ends turtles. AI
games are decided at 10-14 minutes today, so tier 3 will appear in a minority of Normal games. That is acceptable at
first and is measured.

---

## 6. Upgrades and research

Weapon `up` values for new units: 3 for Breaker, Dockbarge, Rootmaw, Gloriole; 2 for Sower, Heliostat; 1 (default)
for the rest.

| Faction | Key | Name | At | Requires | Cost | Time | Hotkey | Effect |
|---|---|---|---|---|---|---|---|---|
| all | w1 / a1 | Weapons I / Armor I (Carapace, Shell) | research structure | — | 100/100 | 60 s | W / A | as today |
| all | w2 / a2 | II | research structure | level I | 175/175 | 80 s | W / A | as today |
| all | **w3 / a3** | **III** | research structure | level II + tier-3 structure | 250/250 | 100 s | W / A | +`up` damage per weapon / +1 unit armour (total +3) |
| Forge | `f_barrels` | Long Barrels | Armory | — | 100/100 | 60 s | B | Rifleman range 5 → 5.5 |
| Forge | `f_burner` | Afterburners | Armory | Airstrip | 150/150 | 70 s | U | Hawk speed 3.6 → 4.5 |
| Forge | `f_anchor` | Quick Anchors | Armory | Foundry | 100/100 | 50 s | Q | Jackrig anchors in 0.75 s (2 s) |
| Forge | `f_fuses` | Fast Fuses | Armory | Crane Hall | 150/150 | 70 s | F | Breaker shells land in 0.75 s (1.25 s) |
| Thornkin | `t_cling` | Clinging Burrs | Mutation Pool | — | 100/100 | 60 s | C | Burrs slow air units 50 % (30 %) |
| Thornkin | `t_wings` | Wing Membranes | Mutation Pool | Wasp Spire | 100/100 | 60 s | M | Wasp range 3 → 4 |
| Thornkin | `t_bark` | Bark Hide | Taproot | — | 150/150 | 80 s | B | Thrasher armour 2 → 3, Sower 1 → 2 |
| Thornkin | `t_roots` | Deep Roots | Taproot | — | 150/150 | 70 s | D | bramble life 6 → 9 s |
| Lumen | `l_resonant` | Resonant Shields | Archive | — | 150/150 | 80 s | R | shield delay 7 → 5 s, Lumen units |
| Lumen | `l_chorus` | Deep Chorus | Archive | Sanctum | 100/100 | 60 s | C | Cantor energy max 150 → 200, start 75 → 100 |
| Lumen | `l_unfold` | Swift Unfolding | Lens Garden | — | 100/100 | 50 s | U | Heliostat unfolds in 1.5 s (3 s) |
| Lumen | `l_skysail` | Skysail Facets | Lens Garden | Skyloom | 150/150 | 70 s | K | Glider speed 3.3 → 4.0 |

- Late-game research sink per faction: about 1,600 ore and 1,600 flux, against 550 + 550 today.
- On the card, a research structure lists its items in slots 0..n (W and A first, then key order). Locked items show
  their reason. The Armory lists at most 6 items.
- Most research changes reach, speed, timing or control. Bark Hide is the one plain stat, chosen for the loop (5.3).
- In the campaign, the kit's upgrade field `up` (setup.js:159, game.js:121, `kitInt(…, 0, 2)`) stays at levels 1-2.
  Level III and unit research are skirmish-only in Chapter 1; Chapter 2 (`CHAPTER2.md`) decides their campaign use.

---

## 7. AI plan per difficulty

### 7.1 Shared foundations

- **Scan:** every new unit and form is armed, so `S.army` (ai.js:177) takes it as today. `tactics()`, `shotOn` and
  `curTarget` users also guard `U.weapon` (belt and braces: an exception inside `aiThink` is not caught and would
  freeze every client). An ai-micro case puts a Hard army with a folded Heliostat under fire.
- **Deployed forms** are marked in `F` (ai.js:98). The idle re-issue loops (`sendHome` at ai.js:920-928, the idle
  reinforcement loop in `attack()` at :1036-1044) skip deployed forms unless the army mode changes, so the AI does not
  pack and re-anchor a Jackrig every few seconds.
- **Support units** (`support: true`): in an army they get a plain `move` to the army centre snapped to the 4-tile
  grid (as the retreat code does, ai.js:1325), re-issued only when the snapped point changes, with a 3-tile leash
  instead of attack-move (attack-move would engage anything in sight and walk the caster to the front). There are
  about 8 call sites that issue army orders (`startAttack`, `setTarget`, `attack`, `defend`, `sendHome`, `holdHome`,
  tactics `back`, `plan`). This is an AI rule only; people's units obey their own orders.
- **Close-range units:** `F.melee = w.range <= TILE || T.close`. The Carillon and the Rootmaw carry `close: true`, so
  Hard kites them. Classic types have no `close` flag, so Classic is unchanged.
  Since M2 every Hard melee unit also uses the reachable-target rule (`DESIGN.md` 2.7 rule 1: it looks 3 tiles past
  its reach at enemies it can catch and walk straight to), so the Carillon and the Rootmaw do too, and the Rootmaw,
  as a Thornkin melee unit, keeps pace with the army against enemy melee units and workers under Hard Thornkin's
  doctrine (rule 7). The M5 and M7 ai-micro cases cover both.
- **Research-changed stats:** `tactics()` reads range and speed through `e.T`, not the import-time `F` table.
- **Automatic and passive abilities need no AI code:** Weld, Refrain, Sapflow, Field Dock, Covering Light, Burrs,
  Drain, Ring, Jackrig switching and Shed Thorns' self-cast run in the sim for everyone.
- **Building tier 3:** `structures()` (ai.js:491-574) gains a tech step that builds `FACTIONS[f].t3` when the tier
  conditions hold (7.2). Today it builds only the opening list, supply, extractors, towers, hubs and producers.
- **Training:** a cheap exported `trainBlock(game, seat, type)` (tech setting, `limit`) is used by `trainArmy`
  (:811-853) and `pickProducer` (:594). Without it, at the pinnacle limit the greedy pick keeps choosing the capital,
  the command fails, and the producer's other candidates starve.
- **Research:** `research()` (:775-789) tries `lv.res` keys only at the structure named by the key's `at`, reads
  `pl.up[key] || 0`, and uses `canResearch`.
- **Production** (`FX[f].mix`, reactive weights like today's `aa` and `arm`):
  - Jackrig, Burrback and Gloriole scale with enemy air value.
  - Carillon scales with enemy light melee supply.
  - Grafter scales with the enemy's armoured and repairable share.
  - Cantor scales with enemy regenerating value.
  - Siege scales up when the enemy has 2 or more towers, or after an attack failed at a base. (As built since the M7
    completeness pass: with 2 or more standing enemy towers seen, the first siege unit is trained ahead of the line
    units and the tier-3 structure no longer waits for the bank; `BALANCE.md` 18.1.)
  - Casters: about 1 per 8 army supply, at most 3.
  - Pinnacles: at most 1 per 40 army supply, within `limit` (as built in M7: 1 per 30, the pinnacle's own supply counted in, measured against the one-sided win gate; `BALANCE.md` 18).
  - Hard Thornkin replace `FX.thorn.mix` with `FX.thorn.hard.mix` (M2 doctrine, no Skitters), so every new Thornkin
    unit needs a weight in **both** tables (`fxHard: false`, the campaign's Apex, uses the first). A unit missing
    from the Hard table is never trained by Hard Thornkin; `ai.test` (each Hard faction trains every new unit, M7)
    catches it.
  - *As built in M4 (flagged by the M4 review):* casters are trained at one per 10 army supply, at most 2, scaled by
    `casterUse`; Hard reads it strictly and trains a caster only where its aimed spell has a target, so it never
    trains a Fitter against Thornkin, a Grafter against Lumen or a Cantor against Forge (50 % of Hard seat-games
    reaching 10 minutes have a caster, every game has one on some side). **M7's `ai.test` gate "each Hard faction
    trains every new unit at least once in 8 games" must therefore count a caster only in pairings where its spell has
    a target** (or M7 loosens the strict rule, re-measured). *M5 review:* the same holds for the utility units,
    which the computer trains only against what they answer (`ai.js` `UTIL`): Hard vs Hard fields a Jackrig in 1 of
    125 Forge games, a Burrback in 3 of 58 Thornkin games against Lumen and no Carillon (Hard Thornkin has no light
    melee unit), Normal 0-1 % of army value in every pairing. **M7's gate counts a utility unit only in pairings where
    it has work** (an enemy air force for the Jackrig and the Burrback, enemy Skitters or Wardens for the Carillon),
    and no level yet uses the Burrback against kiting ground armies (the Hard version was measured worse, `BALANCE.md`
    15; a Normal rule is a `BACKLOG.md` item for M6/M7). Normal's casts are not limited to the army's front unit
    (any caster casts at any seen cluster in its reach, at most one per 8 s for the seat), and Normal never researches
    Deep Chorus (its one faction item for Lumen stays Resonant Shields). Hard's casts run after the army orders
    (`casting()`), not inside `tactics()`.
- **New AI tune keys** (integers, clamped and whitelisted in `AI_TUNE_KEYS`, each with a default in every level):
  `tier` (1-3, 3.12), `casts` (0-2), `dodge` (0-1).
- **Determinism:** casters chosen in id order, candidate points scanned in the fixed order of the collected list, ties
  to the lowest id, only `ai.rng`.

### 7.2 Per level

| | Easy | Normal | Hard |
|---|---|---|---|
| Roster | **Classic** in every game (today's units, W/A I-II); plays and hashes exactly as now | tier-2.5 units from about 6:00; tier 3 after 2 bases, or from 10:00 with a bank of at least 300/250 (as built since the M3 completeness pass: neither before 10:00, `t3Hubs`) | tier-2.5 units in the mix from tier 2; tier 3 after 2 bases or about 9:00 when even or ahead; a pinnacle from about 11:00 |
| Aimed spells | none | `casts: 1`. Every 2 s, on the army's front unit only, cast at the biggest cluster if above a threshold: Rotsap and Shatter Tone at 4+ armed enemies in the radius; Brace at 4+ own units within reach of enemy blast weapons; Broadside at 5+ units or 2 structures; Flare at 300+ light value within 3 tiles. At most one cast per army every 8 s | `casts: 2`, in `tactics()` with the existing per-unit hash query. Picks the point covering the most `pow` (candidates are enemy positions in range). Brace where enemy blasts are aimed, Shatter Tone on the highest regeneration and drain value, Rotsap weighted to armour and repair. Never casts on a group already affected. Pinnacle powers (as built in M7, `DESIGN.md`): Broadside at the point worth most; Shed Thorns and Flare counted by edge gap as the sim hits; a ready Gloriole steps toward a seen clump just past Flare's reach (M7 review), and unit tactics never re-order a pinnacle that holds a cast |
| Information limits (Normal and Hard) | — | casts only at points within the sight of one of its own units | the same, and dodging below |
| Modes | Jackrig switching only (in the sim) | Heliostat unfolds when an enemy structure is within 11 tiles and the army attacks it; folds when none is | leapfrog: Heliostats unfold behind the line and fold when the front moves 6 tiles. Breakers hold 1 tile outside enemy reach and step back from units inside 3 tiles |
| Dodging | — | — | `dodge: 1`. Only damaging markers (delayed hits, brambles), never status spells (Rotsap, Shatter Tone). Only markers within the sight of one of its own units. A hit is acted on only once it has existed 12 ticks, on the next AI think (so 12-21 ticks of reaction). At most half of its units inside a marker step out (those nearest the edge, ties lowest id). A 1.25 s Breaker shell is dodgeable by some; a 0.75 s shell (Fast Fuses) is not. Focuses Seared and Rotted targets (`worth()` reads effective armour) |
| Research | w1, a1, w2, a2 | + w3, a3 and one faction research once tier 3 is up | + all faction research, in the order of its army mix (as built: `resMix`, the item improving the most army value first) |

### 7.3 Prerequisite: Hard Thornkin

Hard Thornkin lose almost every game against Hard Forge (47-0) and Hard Lumen (3-44) today. The cause is Hard's unit
tactics, not the unit numbers (BALANCE.md 5). The Hard balance gates cannot be read until melee target choice in
`tactics()` is fixed. That is **milestone M2**, an `ai.js` change with its own BALANCE.md record. It could also change
the campaign: the Apex commander at Deepbriar plays Hard (`campaign/map.js:202`), so M2 re-runs `campaignsim odds` and
`policy` for the Deepbriar rows (`--jobs 3` at most) and updates `CAMPAIGN.md` 9.3 and `test/campaign-setup.test.js`.
(As built, the Apex plays Hard exactly as before M2, `aiTune { fxHard: false }`, so Chapter 1 does not change.)

**Done (M2, 2026-12-22; `BALANCE.md` 9).** The cause was the other side's focus fire (it picked off Skitters on the
way in and Spitters behind the line) and units walking in one by one, more than melee target choice. Hard now gives
every melee unit the reachable-target rule, and Hard Thornkin a doctrine (`FX.thorn.hard`): no Skitters, Spitters
that step out of reach to regenerate, and melee units that wait for the army before they meet an enemy melee line
or mineral line. Hard vs Hard over seeds 1-24: Forge-Thornkin 94 → 52 %, Thornkin-Lumen 16 → 51 %, Forge-Lumen
62 → 66 %; 3 of 18 cells outside 30-70 % (12 before). Hard Thornkin against Normal 87 → 90 %. The Hard gates of 11.2
can be read from M3 on.

---

## 8. Controls and readability

### 8.1 Unit card layout (`card.js`)

| Slot | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| Key | M | S | H | A | **D** | **Q** | **E** |
| Button | Move | Stop | Hold | Attack | Deploy / Pack (Jackrig, Heliostat) | aimed spell (Brace, Rotsap, Shatter Tone) | pinnacle power (Broadside, Shed Thorns, Flare) |

- **Slot 8 (key P) is reserved for Patrol** on every unit card (`AUTOMATION.md` 6, built in phase A1; a first click
  on a friendly makes it Guard, so one button serves both). No Deep Tier ability may use slot 8 or key P on a unit
  card; slot 7 stays free. P is also Rift Pulse on the hub card and the Spitter on the Spawning Den card; a unit card
  never shows those, so the keys do not collide.
- **At most 7 buttons on any unit card, in slots 0-6 (Move, Stop, Hold, Attack plus D, Q, E), 8 with Patrol,**
  under the 9-button limit (`TOUCH.md` 4.2, 5.4). Passive and automatic abilities have **no button**: they are listed as trait lines in the entity card
  (`hud.js entityCardHTML`), with a tooltip on hover and the hold card on touch ("Weld: mends the most damaged Forge
  machine within 4 tiles every 4 s").
- **Keys and slots are fixed per ability,** so a mixed selection shows the union with no collisions. The command
  carries all ids; the sim filters casters.
- **Workers win:** if a selection contains any worker, the card shows today's worker layout (slots 5, 6, 7 and 10)
  and no ability slots.
- **Faces:** energy cost as a blue number where flux sits today; cooldown as a dark sweep with seconds left.
- **Disabled reasons** come from `castBlock`, the same text the sim gives.
- **Mode slot with a mixed selection:** "Deploy" if any selected unit can deploy, else "Pack".
- **Build menu:** the Advanced page of 4.0.
- The hud panel signature (`hud.js:461`, and the card signature at hud.js:1036) includes `e.t`, energy, ready ticks,
  statuses and all research levels, or the card and panel go stale.
- `test/card-slots.test.js` is extended to the Deep Tier roster: every faction, every new unit, mixed selections,
  workers mixed with casters, both build pages, the 9-slot cap.

### 8.2 Mouse and keyboard

- **Q or E (point):** arms `mode { k: 'cast', ab }`. The mode bar reads "Brace: click a point". The cursor carries the
  area ring (a cached ring sprite per radius bucket), and the chosen caster shows its casting range. Left click
  casts; **Escape or right click cancels** the cast mode (unlike attack mode, where a right click issues a smart
  order; a stray smart order is costlier than a lost aim). Out of range, the caster walks into range first, as attack
  does today.
- **E (self) and D:** act at once. Shift+D after a move queues the deploy at the destination.
- **Shift** queues a cast after current orders. A second press casts with the next ready caster.
- **Alt** (tower rings today) also shows the rings of deployed Jackrigs and Heliostats in sight.

### 8.3 Touch (`TOUCH.md` 3.3, 3.4, 4.3)

- **Aimed spell:** tap Q (the button). The mode bar shows the name and ✕. The **first tap** places the area ring, with
  highlights on the units it would affect. The **second tap inside the ring** casts; a tap outside moves the ring.
  ✕, Cancel on the rail or a two-finger tap cancels. A minimap tap places or moves the ring (and centres the view);
  the cast is still the tap inside the ring on the map (M4 review).
- This is a **new, always-on two-step state** in `play.js`. It cannot reuse `confirmGate` (play.js:1436-1445), which
  returns false unless the "Confirm orders" setting is on (off by default) and uses a 40 px radius. It gets its own
  tests in `gestures.test.js` and `input-mode.test.js`, and steps in `scripts/e2e.mjs` (which already drives touch for
  rings at :213-219).
- Casts cost energy, not resources, so they are not "costly buttons" under 3.4; the second tap is the guard.
- **Self-cast and deploy:** one tap. Holding D shows the deployed range rings as a ghost first.
- **Trait lines** in the entity card open the hold card (4.3).
- **No new gestures.** Nothing needs right click, hover or a held key. Automatic abilities are always on.

### 8.4 Readability

- **Range rings** (`ranges.js`): `ringTiles` reads the effective range through `e.T`. Weapons with `min` draw a dashed
  inner ring for the dead zone (from a cached ring sprite, not `setLineDash` every frame). A selected aura carrier
  shows its aura radius faintly.
- **Markers and zones** are drawn for everyone who can see the point (the fog rule):
  - **Shape carries the meaning, not hue** (colour-blind safe): incoming enemy fire is a **dashed** ring that fills in
    as it nears impact; own casts are a **solid** ring. Fill uses the caster's player colour at low alpha.
  - Effect colours are checked against `test/palette.test.js` so they stay clear of the 8 player colours and the
    faction accents: steel grey (Braced), sap green (Rotted), white-gold (Seared), rust brown (brambles), pale gold
    (Carillon ring), teal glint (Covered).
- **Worker alert:** the first time in a game an enemy marker or zone covers own workers, the alert line says "Your
  workers are under a marker" (once per 30 s, like `attacked`).
- **Energy** is a pale-blue third bar in `drawBars`, own units only.
- **Far zoom:** markers, brambles and siege rings stay drawn (they are dodge information). Status overlays are dropped
  at far zoom except Seared, which is drawn as a single bright dot.
- **Big units:** pinnacles stay within 2 tiles across. Air capitals cast a cached ground shadow, and are drawn at
  75 % alpha (one `globalAlpha` blit) whenever a ground unit is under their footprint, so a squad below stays
  readable, also with many capitals on 8-player maps.
- **Art rules:** cached sprites and blits only. No per-frame gradients, filters, `shadowBlur`, tinting or rotated
  full-screen blits. Overlays are at most one cached blit per affected unit. Markers are capped at 64 drawn.

---

## 9. Campaign integration and teaching

### 9.1 Stage 1: isolation (milestones M3-M7)

- The campaign never sets `setup.tech`, so every battle is Classic with no campaign edit. Computer seats in a Classic
  game never leave the Classic roster.
- Campaign hashes, `CAMPAIGN.md` 9.3 and 9.5 and the `campaignsim` rows stay valid. Each milestone re-runs
  `campaignsim.mjs odds` once (at most `--jobs 3`) to prove it: the same rows within noise. Shared code can still
  shift the Normal Forge stand-in, which that re-run catches. (M2 changes Hard on purpose, 7.3, but the Apex commander
  keeps the Hard of before M2, so Chapter 1 stays unchanged there too; checked by game hashes.)

### 9.2 Stage 2: the campaign pass (milestone M8 = the remaining hooks plus Chapter 2)

**Rewritten in Chapter 2's step C0 (2026-12-25; decisions of `CHAPTER2.md` 12.2).** Chapter 1 stays Classic and is
never changed. M8 is now **the remaining engine hooks plus Chapter 2**, a second campaign on its own star map
(`CHAPTER2.md`), built after M7:

- **Chapter 1 never sets `setup.tech`** and gets no save migration: `CAMPAIGN_VERSION` stays 2, its numbers, text and
  save format are unchanged, and `test/campaign1-golden.test.js` (five policies x two seeds with forced results
  against a committed fixture) proves it on every change. Chapter 1's only additions are additive exports in
  `setup.js`, a chapter parameter in `store.js` whose default is byte-identical, and the record it writes for
  Chapter 2 (`profile.legacy.c1`, `CHAPTER2.md` 2.2).
- **The engine hooks** (`CHAPTER2.md` 11.3, E1-E10, built in step C1; all inert when absent, so Classic and Chapter 1
  hash as before): per-seat roster grants (`scenario.seats[i].roster`), `up` to level III and a `res` list for Deep
  Tier seats, kit options (`{ hold, hp, energy, tag, at }`, tagged entries never merged), two enemy seats on one team,
  `scenario.goal` (`wipe`, `destroy`, `survive`, the `guard` loss rule, seat-hub references) with the kit-only Sink
  Governor (`x_governor`), a per-seat switch for automatic casts, explicit placement, scripted system casts and form
  switches, the computer respecting rosters, and the stand-in's siege tune key.
- **Every Chapter 2 battle sets `setup.tech = 'deep'`.** New tech enters through the Workshop (roster grants per
  seat, read by `buildBattle` in `src/campaign/ch2/setup.js`), so `buildBattle` stays the single source of a battle's
  numbers. Enemy rosters follow the throttle (one new thing per battle, `CHAPTER2.md` 6.3); the computer's `tier` key
  stays a ceiling, and the `pinnacle` knob of the original sketch is dropped in favour of the roster.
- **The Workshop sells level III** of Weapons and Armor (the original sketch kept it skirmish-only).
- **The unlock order of the original sketch survives as the Workshop's pacing:** Fitter, then Jackrig, then Crane
  Hall and Breaker, then the Dockbarge (*Patience*, `CHAPTER2.md` 5.6).
- Story text goes only in Chapter 2's story module; tips are those of 9.3 plus Chapter 2's map tips.
- **Measurement:** Chapter 2 is tuned with its own `scripts/campaignsim2.mjs` (`CHAPTER2.md` 8.3) after the Deep Tier
  numbers are frozen; Chapter 1's `campaignsim odds` must stay identical.

### 9.3 Tips (shown once per profile, touch variants per `TOUCH.md` 7.4)

1. First caster trained: "Fitters weld machines on their own. Q (or tap Brace): halve blast damage in an area."
2. First marker seen: "A dashed ring is incoming fire. Move out before it lands."
3. First Jackrig: "Anchors itself when flyers come. It cannot shoot ground while anchored."
4. First enemy brambles: "Thorn brambles grind whatever stays inside. Step out."
5. First Seared unit: "Seared: no regeneration or shield recharge for a few seconds."
6. First Rotted unit: "Rotted: weaker armour, and repairs work at half speed."
7. First Dockbarge: "Its cranes mend machines below it. It cannot shoot air: keep escorts."
8. First enemy Gloriole: "While it holds still, its shields guard its escort. Break the light or make it move."

Chapter 2 (`src/campaign/ch2/story.js` `TIPS2`, C3 review) words these for its Forge commander and names each tip's
subject, since a tip often shows with nothing selected: 3 "A Jackrig anchors itself...", 5 "Shatter Tone hits through
armour and sears: Patience cannot mend the seared. Spread out." (no Forge unit regenerates or has shields, and Seared
does not stop Weld), 7 "Patience's cranes mend machines below her...", 8 "A Gloriole holding still shields its
escort...", and the drain tip drops "Seared stops the drain" (only Orune's host can sear).

---

## 10. Online, determinism, performance

### 10.1 Online and compatibility

- Every milestone from M1 on changes `src/sim/**`, so the lockstep version changes by itself (`LOCKSTEP_FILES` in
  `build.mjs`). Running online games and stored `RIFT_DATA` games of the old version cannot resume across such a
  deploy. **Develop each milestone on a branch and ship it as one deploy.** M0 changes no sim file, so it ends no game.
- Protocol: one new client command, `cast`, relayed unchanged by `rooms.js`. It is not a `SYSTEM_CMDS` entry.
- **The tech setting needs server work** (3.12): a lobby message, room state, `roomInfo`, `onStart` and the stored
  header. `rooms.test.js` covers it. `DESIGN.md` §3 documents it.
- Trust model unchanged: every client holds the full state (as with fog today).

### 10.2 Determinism checklist (every new mechanic)

- [ ] integers only: energy, percentages as `× pct / 100` with `idiv`, `tiles()`/`sec()` constants, squared integer
      distances, no trig
- [ ] absolute until-ticks; no per-tick countdown loops in the hot path
- [ ] iteration in id order; anything gathered through `forNear` (cell order) is order-independent or sorted by id
- [ ] statuses strongest-wins; Covered by lowest carrier id; target choice by a total order
- [ ] hits and zones processed in insertion order; damage computed per victim at landing; credit by owner
- [ ] events pushed inside `step`, never from `applyCommand`
- [ ] new fields default to 0 in `baseEnt` and are hashed only when non-default; `e.t` hashed when
      `TYPES[e.t].trainable === false`; research keys other than w/a hashed when non-zero; `game.hits` and
      `game.zones` hashed when non-empty; `e.T` and `game.eff` never hashed (non-enumerable or derived)
- [ ] supply equal across modes, so `recount()` agrees
- [ ] `test/determinism.test.js` script casts every ability, deploys and packs, plants brambles and researches
      everything, in both runs (note: it finds the lab as the first `research` type, line 25; insert new research
      structures after the existing ones in `TYPES`)

### 10.3 Performance budget

Today (audit, Node 24 on the host): 8 Hard AIs on Cinder Saltire average 0.68 ms per tick (worst minute 1.67 ms). A
forced clash of 8 × 100 army units costs 4.78 ms per tick, already at the TEST_PLAN ceiling ("near 4 ms").
Separation is 30-36 % of the tick. TEST_PLAN reports the same 8-player runs between 0.55 and 1.1 ms on the shared
host, so absolute thresholds would be noise.

**Gates are relative, measured in interleaved runs (Classic, Deep, Classic, Deep…) on the same seeds, in CPU time:**

| Gate | Threshold |
|---|---|
| 8 Hard AIs, Cinder Saltire, average ms/tick | Deep ≤ Classic + 15 % |
| 8 Hard AIs, worst minute | Deep ≤ Classic + 20 % |
| Forced max-supply clash (`scripts/stress.mjs`, first 10 s), new roster vs Classic roster | ≤ + 15 % |
| Classic game, before vs after each milestone | within noise (± 5 %) |
| Extra hot-loop work per unit when the new systems are unused | ≤ 2 integer compares |
| Zones | ≤ 12 per player; one query per zone every 10 ticks |
| `npm run shots` renderer time (`teams`, `teams-far`, `game8` with the new roster) | within + 10 % |

`scripts/stress.mjs` also prints per-subsystem counters (separation, steering, acquire, statuses, hits, zones), so a
regression can be traced to one system.

Why it fits: a 200-supply army with 2 pinnacles, 4 siege units and 3 casters has about 80 bodies, against about 100
today; there are no summons; auras query every 10 ticks and automatic abilities every 10 ticks only when ready,
staggered by id. 17 new looks (12 units, 2 deployed forms, 3 structures), all procedural and cached; the two air
capitals cost about twice a Strider look each. Effects stay inside `MAX_FX` and `MAX_PARTS` and degrade through
`perfQ`.

---

## 11. Milestones

### 11.1 Every milestone ends with

- `tools/check.sh` green; `npm run e2e` and `npm run shots` compared before and after.
- Docs updated: README (unit list), how-to-play and about pages, `DESIGN.md` 2.2 (`cast`), 2.4 (data fields), 2.7
  (AI), §3 (tech setting), `REQUIREMENTS.md` (new G items), `BALANCE.md`, `TEST_PLAN.md` (gates), `TOUCH.md` 4.2
  (slots 4-6, the Advanced page), the CLAUDE.md Rift section (`abilities.js`, new state), `scripts/icons.mjs` icons
  for new units and abilities, gallery scenes for `__rift.gallery`.
- One deploy from a branch.

### 11.2 Standard balance gate (relative to the Classic baseline recorded in M0)

Today's Classic game already has cells outside the usual bands (BALANCE.md 4: Kettle Yard Forge vs Lumen 21 %, Tallow
Drift Forge vs Thornkin 71 %, Ember Basin 67 %; Hard Thornkin vs Normal 64 % on Ashen Crossing, BACKLOG). So gates
compare Deep Tier with that baseline, run with the same commands and seeds:

- **Normal vs Normal** (`--all normal --mixed --maps two --seeds 1-24`, 48 games per cell):
  - every pairing total within 40-60 %, or no further from 50 % than its baseline;
  - **no winning total grows by more than 2 points** (Forge vs Thornkin stays at or below about 58 %, Thornkin vs
    Lumen at or below about 55 %);
  - cells outside 35-65 %: at most the baseline count (3) plus 1;
  - no cell outside 25-75 % unless it was already outside in the baseline, and no cell more than 10 points further
    from 50 % than its baseline.
- **Hard vs Hard** (from M3, after M2; `--seeds 1-24`, 48 games per cell; at 24 games a cell's standard error is
  about 10 points, which is mostly noise): every pairing total within 30-70 % (BALANCE.md 1's Hard band); at most 5 of
  18 cells outside 30-70 %.
- **Hard vs Normal:** each faction's win rate no more than 5 points below its Classic baseline (both seat orders).
  Hard vs Easy ≥ 95 %.
- **Easy vs Normal and Easy vs Hard** unchanged within noise.
- Timeouts at 25 minutes ≤ 3 %; average game length 10-16 minutes on every map.
- **Tier-3 adoption** recorded per map size (64², 96², 128²+): the share of games where tier 3 is reached, for
  information from M3 and as a gate from M6 (at least 30 % of Normal games longer than 12 minutes).
- 8-player smoke test and the performance gates of 10.3.
- `campaignsim odds` unchanged within noise (Chapter 1 never changes).
- **Chapter 2's smoke subset** unchanged (since C7, `CHAPTER2.md` 8.3 item 8): `nice node scripts/campaignsim2.mjs smoke
  --jobs 2` (12 rows of `LEVEL_DOC2`, about 250 games, 15-20 minutes) prints each row beside its recorded result and
  exits 1 when a band moved. Any Deep Tier balance or computer change after C7 runs it; a moved row needs a Chapter 2
  tuning pass (`campaignsim2 odds`, a new cache file) before it ships.

Balance-run cost: a full Normal gate is about 1,700 games, plus about 1,700 for Hard. At `--jobs 2-3` on the shared
host that is several hours per run. Budget 2-4 runs per content milestone.

### 11.3 Milestones

| Milestone | Content | Sim changed? | Hashes | Tests added or changed | Gate |
|---|---|---|---|---|---|
| **M0. Baseline and tooling** (S, **first, small, low risk, ships on its own**) | `aimatch --hash` (prints `hashGame`, winner and tick count per game; today every game line includes wall-clock ms, so output can never be byte-identical); `aimatch --set` learns `ABILITIES.`, `UPGRADES.`, `ZONES.` prefixes (inert until they exist); `scripts/stress.mjs` checked in with per-subsystem counters; the Classic baseline of 11.2 and 10.3 recorded in `BALANCE.md` and `TEST_PLAN.md` | **no** (scripts and docs only, so the lockstep version does not change and no online game ends) | n/a | a smoke test for `--hash` output format | the baseline numbers exist and are reproducible: two `--hash` runs on 6 maps × 4 seeds print the same hashes |
| **M1. Refactors, no behaviour change** (M-L) | `e.T`/`game.eff`, `speedOf`, `armorOf`, `rangeOf`; generalised `bonus` (+ `shotOn` mirror); `weapon.min` with `inMin` checks (inert); conditional-hash helpers; generalised `UPGRADES` (w/a unchanged), `canResearch` with `at`/`faction`/`req`; `hasTech('@key')`; `castBlock` skeleton; `setup.tech` in sim, server (`tech` message, `roomInfo`, `onStart`, header) and client (control hidden); AI `tier` tune key and derived tier, `trainBlock`, research fixes, `U.weapon` guards, `close` flag (inert); research slots 0..n (client) | yes | **identical** (`scenario.test.js:37`, `ai-micro.test.js:182`) | `data.test` learns the new shapes (bonus keys, upgrade table); `rooms.test` for the tech message | recorded hashes equal; `aimatch --hash` equal on 6 maps × 4 seeds; Classic performance within ± 5 % |
| **M2. Hard close-range tactics** (S-M) | melee target choice in `tactics()` (BACKLOG) | yes | re-record Hard | `ai-micro` cases for melee | Hard vs Hard Thornkin pairings within 30-70 % on totals; Hard vs Normal unchanged or better; Deepbriar `campaignsim` rows re-run and recorded (7.3) |
| **M3. Tier 3 and research** (M) | Crane Hall (trains nothing yet), Taproot, Lens Garden; w3/a3; research for existing units (Long Barrels, Afterburners, Wing Membranes, Bark Hide, Resonant Shields, Skysail Facets); the Advanced build page; the Tech control shown as "Deep Tier (preview)" | yes | Classic identical; Deep recorded | data (reachability through research), card-slots (build pages), research tests, determinism script researches everything | standard gate in Deep; the AI researches w3/a3 in ≥ 50 % of games longer than 14 min |
| **M4. Casters and abilities** (M-L) | energy; statuses (Slow, Braced, Rotted, Seared, Mend); `cast` command and order; auras; automatic abilities on cooldown; Fitter, Grafter, Cantor; Deep Chorus; card slots 4-6 and trait lines; touch two-step cast state; Normal and Hard casting rules with information limits | yes | Classic identical; Deep re-recorded | new `abilities.test.js` (castBlock reasons, smart-cast choice by distance then id, no double pick within a turn, `Object.hasOwn`, energy, cooldowns, queueing, re-check at cast time, events inside the step); combat (status maths, blast definition, Rotted repair, Seared lets repair through); card-slots for mixed and worker selections; gestures and input-mode tests; e2e mouse and touch cast | standard gate; casters trained in ≥ 60 % of Deep games reaching 10 min; Hard's aimed casts ≥ 60 % (45 % since M6's 3 s cast spacing, `BALANCE.md` 17) of the casts its casters could afford (1 + floor(energy earned / 75) per caster, from `aimatch -v`); Normal casts each spell ≥ 1 per game where its caster lives 2 minutes |
| **M5. Utility units** (S-M) | type swap and deployed-form behaviour; Jackrig (automatic switching), Burrback (Burrs), Carillon (Ring); Quick Anchors, Clinging Burrs | yes | Classic identical; Deep re-recorded | deploy and pack (supply, hp, `e.t` hash, pack-first keeps the queue, no push, no chase, no leash, Hold freezes the form), on-hit slow, nova falloff; AI idle loops skip deployed forms; unit-art | standard gate; Carillon trained in ≥ 40 % of Lumen-vs-Thornkin games reaching 10 min and ≤ 25 % of Lumen army value in any pairing |
| **M6. Siege** (M) | delayed hits, zones, Shaken, worker half-damage; Breaker, Sower, Heliostat; Fast Fuses, Deep Roots, Swift Unfolding; Hard dodging | yes | Classic identical; Deep re-recorded | dodging delayed hits (reaction, half cap, vision), zone order-independence, minimum range for every order kind, a tower-line lab with Engineers repairing (3 siege units destroy a 4-turret line from outside its reach); an ai-micro lab measuring Hard's dodge rate | standard gate; timeouts below the baseline; games over 14 min shorter on average; no siege unit beats an equal-value mobile army in an open-ground lab; tier-3 adoption gate |
| **M7. Pinnacles** (M) | Dockbarge (Field Dock, Broadside) at the Crane Hall, Rootmaw (Drain, Shed Thorns), Gloriole (Covering Light, Flare); air radius 1.0; `limit`; capital repair cap | yes | Classic identical; Deep re-recorded | capitals (air radius, separation, limit counted at command time, repair cap, Drain blocked by Seared, cover only when settled, cover hand-over at 0 shields, Broadside marker and dodge); a Rootmaw lab against Walkers and Lancers with drain and Shed Thorns on; `ai.test`: each faction's Hard trains every new unit at least once in 8 games (an M4 caster only in pairings where its aimed spell has a target, 7.1) and uses each manual ability | standard gate; pinnacles ≤ 40 % of army value at game end on average; when only one side builds a pinnacle, that side wins ≤ 75 %; siege use (added by the M6 review, `BACKLOG.md`): in seat-games over 14 min in which the seat has seen 2 or more enemy towers, Normal and Hard train a siege unit in at least half, and it fires (shells or pods landed, or unfoldings) in at least half of those, every faction (`aimatch`'s siege table counts it); 8-player and stress gates. After M7 the lobby default may switch (decision 10) |
| **M8. The remaining hooks and Chapter 2** (about 1.6-1.9 times the Chapter 1 campaign build, `CHAPTER2.md` 11.6). Chapter 1 stays Classic and unchanged | C0: Chapter 1's legacy write, additive exports, the chapter store, the golden test; C1: engine hooks E1-E10 (11.3 of `CHAPTER2.md`; the sim version changes once); C2-C8: Chapter 2's map, rules, setup, story, client, `crown` map, tuning and docs | yes (C1) | Classic and Chapter 1 identical; Deep Tier computer-only hashes identical unless explained | `campaign1-golden`, `goal`, `kit`, store, then Chapter 2's own (`CHAPTER2.md` 11.5) | Classic `aimatch --hash` and the Chapter 1 battles identical; `campaignsim odds` identical; Chapter 2's targets (`CHAPTER2.md` 8.2) |
| later, optional | positional concealment, a recall beacon, a ground pinnacle with a clearance grid, a fifth unit per faction | | | | only after the user decides (section 12) |

**Progress.**

- **M0 done (2026-12-22).** `aimatch --hash`, `--set` with `ABILITIES.`/`UPGRADES.`/`ZONES.` (and `--tech`),
  `scripts/stress.mjs` with the share of each phase of `step()` and per-tick counters (shots, deaths, target searches,
  steering calls; counters for statuses, zones and hits come with those systems). The Classic baseline of 11.2 is in `BALANCE.md` 8 and the performance baseline of 10.3 in
  `TEST_PLAN.md` ("Deep Tier gates"). Reproducible: three `--hash` runs (362 games each) printed the same lines.
- **M1 done (2026-12-22).** Everything in its row, plus `trainBlock`, `upgradeTier` (the AI's tier of a research
  item) and Deep Tier types kept off the card in Classic. Requirement G13 (the tech setting) added.
  Gates: recorded hashes unchanged; `aimatch --hash` identical before and after (362 games: the six 2-player maps x 4
  seeds for Normal and Hard, Easy vs Hard, two 8-player games); Classic CPU per tick within noise (`TEST_PLAN.md`).
  The Tech control is hidden (`#debug&tech` shows it) until M3. The sim version changes, so the deploy ends running
  online games once (decision 13).
- **M0/M1 review (2026-12-22), fixed:** a minimum-range step-away cut short (new order, dead target) left its timer
  behind, so the next one was skipped; research effects are now checked (`effectProblems`, 3.1); a shield-delay
  effect no longer reaches structures; scenario kits follow the tech rule (Deep Tier types only in Deep Tier games, no
  mode-only forms); `aimatch` refuses mistyped `--set` keys, non-integer values and unknown `--tech`; `stress.mjs
  --no-prof` for speed comparisons against code without the phase hook; the Tech control's `#debug&tech` check runs
  when the page loads (going straight to Online showed no control); a Deep Tier AI game joins the determinism walk.
  Classic still hashes identically (re-run after the fixes).
- **M2 done (2026-12-22, `BALANCE.md` 9).** Melee target choice in `tactics()` for every Hard melee unit (it looks
  3 tiles past its reach, but only at enemies it can catch and walk straight to; towers and workers only when
  touched; a unit still walking does not claim the kill), plus a Thornkin Hard doctrine (`FX.thorn.hard`), because
  target choice alone moved nothing: the cause was the opponents' focus fire and units walking in one by one. The
  doctrine: no Skitters, a Spitter below 70 % steps away from a shooter while reloading, and a melee unit closing in
  on an enemy melee unit or worker waits for the army. Gates (the six 2-player maps, final code after the review
  fixes):
  - Hard vs Hard, seeds 1-24: Forge-Thornkin 94 → **52 %**, Thornkin-Lumen 16 → **51 %** (both within 30-70 %),
    Forge-Lumen 62 → 66 %; 3 of 18 cells outside 30-70 % (12 before; Forge-Lumen on Tallow Drift 85 %, outside
    before, and Forge-Thornkin on Pale Ford 29 % and Glass Verge 77 %).
  - Hard vs Normal, seeds 1-8: Forge 267-19 (2) and Lumen 264-23 (1), both exactly as before; Thornkin 248-38 (2)
    → 258-30. Hard Thornkin over seeds 1-24: 87 → 90 % (Normal Forge 226 → 250 wins of 288, Normal Thornkin 275 →
    280, Normal Lumen 251 → 244, within noise). Met: "unchanged or better" for every Hard faction. Hard vs Easy
    427-1 (4), unchanged.
  - Normal and Easy: `aimatch --hash` byte-identical (Normal vs Normal, 144 games; Easy vs Normal on Ember Basin,
    72; also a Deep Tier Normal run, 36, and an 8-player Normal and Easy game, 2), and their recorded hashes in
    `ai-micro.test.js` unchanged. Hard hashes recorded (`ai-micro.test.js`: two Classic games of 8 minutes and a
    Classic and a Deep Tier Thornkin-Lumen game of 12 minutes that pacing changes; none was recorded before).
  - Campaign: with the doctrine the Apex commander took the Hard finale to 5, 4, 1, 0 of 32 (ladder 27, 20, 14, 1),
    and the melee rule alone moved every Deepbriar row. So the Apex plays Hard exactly as before M2 (new `aiTune`
    key `fxHard: false`: no doctrine, no melee look). Chapter 1 is unchanged: 14 Deepbriar battles hash identically
    to the code before M2, and `ai-micro.test.js` replays the finale's recorded hashes. `CAMPAIGN.md`,
    `campaignsim.mjs` and `test/campaign-setup.test.js` keep their figures.
  - 8 Hard computers on Cinder Saltire, 15 minutes, seeds 1-2, alternating with the code before M2: 0.61/0.55 and
    0.60/0.54 ms per tick against 0.68/0.52 and 0.69/0.52. Not slower.
  - **Completeness pass (same day):** the first version paced against every target and left Hard Thornkin against
    Normal 2.5 points lower (Normal Forge 78 → 73 %); pacing only against melee targets fixed that with Hard vs Hard
    unchanged (`BALANCE.md` 9 has the variants). Also fixed: the cell count and the unit-card limit with Patrol
    (8.1).
  - **Review fixes (same day):** a walking melee unit no longer claims the kill; the melee look needs a straight
    walkable line; the Apex leaves out the melee look too (Chapter 1 unchanged, above); pacing before workers was
    measured (it wins about 6 points against Normal Lumen and 2 against Normal Forge) and kept, and the docs that
    said "melee units only" now say "melee units and workers"; new ai-micro cases for each rule (tower or worker
    only when touched, walk discount, wall, kill claim, pacing before a worker, Apex without the look).
  The sim version changes (`ai.js`), so the deploy ends running online games once (decision 13).
- **A0 done (2026-12-22, `AUTOMATION.md` 9, docs only).** `ORDER_CODE` 10 and 11 reserved for `patrol` and `guard`
  (3.5, and a comment beside `ORDER_CODE` in `game.js`), unit-card slot 8 (key P) reserved for Patrol (8.1), the
  detection design recorded in 12.3 (pointing at `AUTOMATION.md` 4), the planned rows in `TOUCH.md` 2.2, 3.3 and
  4.3, and the reserved commands (`cast`, `patrol`, `guard`, `auto`, `fund`, `pref`) in `DESIGN.md` 2.2.
- **M3 done (2026-12-22, `BALANCE.md` 10).** See the entry below.
- **M4 done (2026-12-23, `BALANCE.md` 14 and 14.1; reviewed 2026-12-24, 14.2).** See the entry below, its
  completeness pass and its review (one gate open for the user: Hard vs Hard 6 of 18 cells).
- **Open points for later milestones (from the review):**
  - ~~M3: the Tech choice needs a heading and a one-line description; "Easy plays Classic" beside Easy rows; a "Deep
    Tier" tag in the public games list; the setting shown in the pause menu and the result screen. Deep Tier types at
    the end of each list. Weapons III and Armor III hidden in Classic. `researchLock` takes its reason from
    `canResearch`. The changelog note.~~ All done in M3 (below).
  - M6: Bark Hide also gives the Sower +1 armour (add `t_sower` to its effect's `types`); Deep Roots, Swift Unfolding
    and Fast Fuses come with their units (M6), ~~Quick Anchors and Clinging Burrs with M5~~ (done in M5: `desc`,
    `RESEARCH_ICON`, Hard's `res` list once the unit is owned), Deep Chorus with M4; give each a `desc` line, a
    `RESEARCH_ICON` and a place in the AI's `res` lists.
  - ~~M5: a unit with speed 0 never finishes a move or attack-move order (`stepToward` steps by 0, which resets
    `stuck`); deployed forms must refuse or convert those orders.~~ Done in M5: `deployedOrder` puts a pack in front
    of every order a deployed form cannot carry out where it stands (tests in `utility.test.js`).
  - M7: `trainBlock` scans every entity per call, and the AI calls it for each limited or Deep Tier candidate (about
    30 times per think); count limited types once per think in `scan()`.
- **M3 (2026-12-22): tier 3 and research.** Built:
  - *Sim and data:* Crane Hall (`f_crane`, 200/200 as planned; trains nothing until M7, no `producer` tag),
    Taproot (`t_taproot`, researches Bark Hide), Lens Garden (`l_lens`, researches Skysail Facets), all `deep: 3`
    and appended to the end of each worker's build list; `w3`/`a3` (250/250, 100 s, tier 3); Long Barrels and
    Afterburners (Armory), Wing Membranes (Mutation Pool), Bark Hide (Taproot), Resonant Shields (Archive, Lumen units
    only) and Skysail Facets (Lens Garden), each with a `desc` line. `researchBlock(game, seat, up)` holds the rules
    past structure, money and queue; `canResearch` and the card's `researchLock` both read it.
  - *Client:* the Advanced build page (4.0; Advanced takes slot 6, the air producer's, so every Classic structure
    keeps its slot; key V; Back and Escape go back one page; touch: Clear on the rail reads Back); research buttons
    with the improved unit's icon and an upward badge, and their exact effect in the tooltip; W/A III hidden in
    Classic; the info card says which research improved a unit and shows a range of 5.5 tiles as such. The Tech
    control is shown to everyone as "Deep Tier (preview)" with a heading and a one-line description, "Easy plays
    Classic" beside Easy seats in a Deep Tier skirmish or lobby, a "Deep Tier" tag in the public games list, and the
    setting in the pause menu and on the result screen (not in campaign battles or the tutorial, which are always
    Classic). How to play: a Deep Tier (preview) section, a research table per faction and Deep Tier tags. Changelog
    (README): the server has accepted a Deep Tier room from any host since M1.
  - *Art:* three original procedural structures, cached like the others: the Crane Hall (a roofed shop, an open
    assembly bay and a tall yellow travelling gantry with a team trolley), the Taproot (thick bark roots arching out
    of a twisted crown into the ground, an amber heart-bulb in a hollow) and the Lens Garden (six tall glass lenses on
    pearl stems round a floating clear core, light threads into it). Gallery scenes `deep`, `deep-far` and
    `deep-near@<row>`; the `buildings` scene leaves Deep Tier structures out, so it stays comparable.
  - *AI (7.2):* Normal and Hard build the tier-3 structure (Normal from 10:00, with two main bases or a bank of
    300/250; Hard with two main bases, or from 9:00 with that bank or an even army), save for Deep Tier research like a structure, and research
    W/A III before their faction items; faction research waits for the tier-3 structure (`resT3`) on both levels, so
    the lab is free when W/A III opens. Easy and every Classic game are untouched.
  - *Gates (first version; the completeness pass below replaced the Normal numbers):* Classic `aimatch --hash`
    byte-identical (the four commands, 362 games) and the recorded Classic hashes unchanged; Chapter 1: 26 campaign battles (13 systems, Standard and Hard) hash identically to the code before.
    Normal vs Normal in Deep Tier: totals 54 / 47 / 55 % (baseline 58 / 48 / 55), timeouts 1.4 %, length 12:00, but
    7 cells outside 35-65 % and five cells more than 10 points further from 50 % (within a 48-game cell's noise;
    `BALANCE.md` 10). Hard vs Hard: totals 49 / 66 / 51 %, 3 of 18 cells outside 30-70 %. Hard vs Normal: 94 / 92 / 92
    % per Hard faction (Classic 93 / 90 / 92). Adoption in games over 14 minutes: Normal 99 % tier 3 and 97 % W/A III,
    Hard 96 % and 59 % (gate: 50 %). Deep hashes recorded (`ai-micro.test.js`: the Hard Thornkin-Lumen game
    re-recorded, a Normal Thornkin-Forge game of 16 minutes added). Speed: the stress clash and 8 Hard computers in
    Classic not slower (`TEST_PLAN.md`); `npm run shots` within the run-to-run spread.
  - *Deviations:* Advanced sits in slot 6 instead of 7 (4.0); Hard researches its faction items after its tier-3
    structure (7.2 gives no timing), because before that its labs were busy when W/A III opened and only 49 % of its
    games over 14 minutes reached W/A III; Normal's two-base rule waits for 10:00 (`t3Hubs`, completeness pass below).
  - *Completeness pass (2026-12-23, `BALANCE.md` 10.1).* The first version's Normal gate failed its per-cell rules,
    put down to noise; 96 games per cell (seeds 25-48 added for Classic and Deep Tier) showed the shifts were real
    (Tallow Drift Forge-Lumen 61 → 79 %, Ember Basin 43 → 29 %, all on 64x64 maps). Cause: Normal built its tier-3
    structure as soon as its second base stood (7:20-8:20 on the small maps, in games decided by 11:00). Fixed by
    timing, as 12.1 risk 3 says: Normal's tier 3 from 10:00 only (`t3Hubs`), and the Crane Hall back at the plan's
    200/200 (the first version's 250/250 tuning is gone). Also: Hard takes its faction research in the order of its
    army mix (`resMix`, 7.2, was a fixed list); a `data.test` guard for the 3.1 follow-ups; touch research, the result
    screen's tech line and the public list's tag in `e2e`; REQUIREMENTS G13 and G14.
    Final gates: Classic `aimatch --hash` byte-identical (the four commands, 362 games), recorded Classic hashes and
    Chapter 1 (26 campaign battles, a `campaignsim odds` sample) unchanged. Normal vs Normal in Deep Tier, seeds 1-48:
    totals 57 / 50 / 54 % (Classic 57 / 49 / 55), 2 cells outside 35-65 % (Classic 1, 2 allowed), none more than 10
    points further from 50 % (seeds 1-24 alone: 58 / 48 / 55 %, 2 cells outside, Classic 3). Hard vs Hard 51 / 66 / 51
    %, 3 of 18 cells outside 30-70 %. Hard vs Normal per Hard faction 93 / 89 / 92 % (Classic 93 / 90 / 92). Easy vs
    Hard 0-428 (4), Easy vs Normal 2-427 (3). W/A III in games over 14 minutes: Normal 83 %, Hard 58 % (gate 50 %).
    The Normal Deep Tier hash in `ai-micro.test.js` re-recorded.
  - *Review fixes (2026-12-23, `BALANCE.md` 10.2).* Engine review: saving for Deep Tier research reserved flux the
    computer did not have, which stopped all army production while flux was short (Deep Tier only); it now saves like
    a structure (ore only while the flux is there, never more flux than the bank, one item per think). New tests: the
    army keeps training while Weapons III waits for flux, a lost tier-3 structure is rebuilt, Normal's tier 3 not
    before 10:00 (Hard earlier), and tier-3 research already running finishes when the structure is lost (3.2 now
    says so). Deployed forms get a fixed `formCode` in their data, so a type's place in TYPES never reaches a hash
    (from M5 on); Hard works out its army-mix order only when a lab is free. Gameplay review: a research button's
    badge moved bottom-left (the lock of a locked button covered it), the alert names the research ("Weapons III
    complete"), How to play names the structures the tier-3 structure needs and says unit research is no bargain
    early, the lab descriptions name their Deep Tier research, a selected enemy's info card follows its research, a
    desktop tooltip follows the card when it changes under a still mouse, and the Taproot's roots taper and curl into
    the ground from a broad stump (they read as jointed legs). Early unit research was measured as a variant (the
    side that buys it at 5 minutes usually loses ground) and kept open as planned, with a BACKLOG re-check in M4-M5.
    Two names go to the decision 8 pass (13). Gates on the fixed code: Normal vs Normal 58 / 49 / 55 % (2 cells
    outside 35-65 %, none further than 10 points), Hard vs Hard 51 / 66 / 51 % (3 of 18 cells outside 30-70 %),
    Hard vs Normal 93 / 89 / 92 % per Hard faction (Classic 93 / 90 / 92); W/A III in games over 14 minutes: Normal 83 %, Hard 58 %. Classic `aimatch --hash` byte-identical
    and Chapter 1 unchanged.
  The sim version changes, so the deploy ends running online games once (decision 13).
- **Automation A1 (Patrol and Guard): done 2026-12-23** (`AUTOMATION.md` 2, 6, 9; `src/sim/auto.js`,
  `src/client/routes.js`). Patrol (key P, unit-card slot 8 as reserved in 8.1) and Guard (its first point on a
  friendly) for every faction in Classic and Deep Tier; `applyCommand(game, seat, cmd, source)`; order codes 10 and
  11; route records hashed only while they exist, so a game that never patrols hashes as before (650 `aimatch --hash`
  games and the 26 Chapter 1 battles byte-identical with the code before). Engineer repair on patrol and guard with
  the ore floor; Thornkin and Lumen workers only walk. Mouse (Shift-clicks, Esc, route and shield cursors), touch
  (armed mode, Queue for numbered points, Stop patrol on the hold card, 44 px), routes, tethers and Alt/Rings view,
  status lines, Army filter. Path stats gate met (0 starved), speed within ± 5 % (`TEST_PLAN.md` "A1 results").
  Computer players do not patrol. Left for later: the siege and caster patrol rules (M4, M6), A2's ledgers for the
  ore floor (`BACKLOG.md`). The sim version changes, so the deploy ends running online games once. A completeness
  pass fixed the stuck rule (a leg round a wall was skipped), Queue off ending a tapped route and the Rings button
  state; gates re-run on the final code (`TEST_PLAN.md` "A1 results"). The A1 review (engine and gameplay, same day)
  led to fixes: a patrolling group waits for its slowest member at each point (a mixed group split before), a refused
  first point no longer lets Shift points grow an older route, a computer taking over a seat ends its patrols and
  guards, guards behind a moving ward share its flow field (3x fewer fields), guards answer attackers of a unit ward
  from beyond 6 tiles, routes are drawn only where they are on screen, and patrol repairs end when the Engineer is
  hit; `stress.mjs --guard` joins the gates (`AUTOMATION.md` 9, `TEST_PLAN.md` "A1 review fixes").
- **Automation A2 (Base Autonomy, Upkeep, and the two settings): done 2026-12-23** (`AUTOMATION.md` 3.1, 5, 7, 9;
  `src/sim/gov.js`, `src/client/govview.js`, `govart.js`). Upkeep on any own main building (key U, hub-card slot 11
  and a sub-card; the hold card's Autonomy on touch) for every faction in Classic and Deep Tier: up to 22 workers,
  training when short, extractors once crewed, supply when short; base funds as earmarks inside the shared bank
  (only the base's deliveries and Add funds, cap 300, clamped at every read, your orders first); adoption, Take spare
  workers, "you always win" untagging (only your own commands), hub loss, salvage, Off; status lines, meters, badges,
  minimap pips, the top bar's "+N bases"; Army, Idle and box filters; the pause menu's Back to work and Idle Engineers
  repair (sent only when on). The lobby setting Off / Basic / Limited / Full (Basic by default with two humans) reaches
  the sim as `setup.auto`, and `rooms.js` relays `auto` and `fund` only as it allows. Chapter 1 battles set `noGov`,
  the tutorial's `noAuto` hides it all. Defend and Full show as "comes in a later update" (A3, A4). Gates: 650
  `aimatch --hash` games and the 26 Chapter 1 battles byte-identical with the code before, `campaignsim odds`
  unchanged, worker gates met on three maps for every faction (20 workers after 213-247 s from funds, 150-174 s
  adopted), ledger invariants over 200 random scripts, speed within ± 5 % and 0.024 ms per tick for 16 Upkeep bases
  on Cinder Saltire (`TEST_PLAN.md` "A2 results", `BALANCE.md` 12). A1's interim ore floor now reads the ledgers and
  `committed()` is cached per tick inside the sim. Computer players do not use Autonomy. The sim version changes, so
  the deploy ends running online games once. **Review fixes (2026-12-23):** two bases above their targets no longer
  trade workers forever (spare workers go only to a base below its target); a base's resources are recomputed when any
  main building finishes or dies (only finished ones count); Back to work covers every builder of a shared site; Take
  to a hub without Autonomy untags the workers; a full base keeps 100 ore and gives the rest back; a governed hub's
  card keeps its queue in view on desktop and tablet; the base's attack line sounds the alert; the lobby explains the
  setting; plus six smaller fixes (`AUTOMATION.md` 9 row A2, `TEST_PLAN.md` "A2 review fixes"). Hashes, campaign and
  worker gates re-run unchanged.
- **Automation A3 (Base Autonomy, Defend): done 2026-12-23** (`AUTOMATION.md` 5.2-5.7, 7.1, 7.3, 9; `src/sim/gov.js`,
  three seams in `src/sim/ai.js`, `scripts/raidlab.mjs`). Defend (key D, two pips) on up to 3 main buildings for every
  faction in Classic and Deep Tier: everything Upkeep does, plus one producer, one tower (a second once enemies have
  come into the base area) and a 12-supply garrison that guards the hub, sorties against seen enemies near the base,
  falls back to the hub against a stronger raid and stays near its base; a Forge base keeps one Engineer on guard. It reads only a seen
  memory with `vision.js`'s rules (no map-hack), pays from ore and flux funds (cap 600 / 300) and never builds a main
  building or researches. Lowering hands the garrison and structures back. The lobby's Limited allows it. The `ai.js`
  seams landed first as their own commit with the 650 `aimatch --hash` games identical; the finished code keeps them
  identical, and the Chapter 1 battles and `campaignsim odds` unchanged. Raid lab: 645 of 648 held over 9 faction pairings x 3 maps x 24 seeds (gate 70 % per pairing; the weakest, Thornkin against Thornkin on Ashen Crossing, 92 %). 16 Defend governors on
  Cinder Saltire cost 0.072 ms per tick (6.8 % of the 8.4 reference; gate +23 %), rejoin +5.8 %; Classic speed
  within ± 5 %. The A2 open points on hook guards and flux in the ledger invariant are closed (`TEST_PLAN.md` "A3
  results", `BALANCE.md` 13). The sim version changes, so the deploy ends running online games once. **Completeness
  pass (2026-12-23):** Off on a Defend base hands the garrison back idle and sends the guard Engineer back to mining;
  the switch-off after a governor error is guarded; Add funds works with free flux alone; a campaign battle no longer
  ends at once from a stale timer of the previous battle view (full e2e run); gates re-run on the final code (650
  hash games identical, Chapter 1 and `campaignsim odds` unchanged, raid lab 645 of 648 in Classic and in Deep Tier
  over 24 seeds; `TEST_PLAN.md` "A3 completeness pass"). **Review fixes (2026-12-23):** the raid lab now counts a base
  as held only with at least half its workers and hub health left (Thornkin against Thornkin had really held 64 %);
  retuned with it (the garrison fights at home unless its units are twice the seen threat; a Skitter garrison gets
  both Thorn Spines at once): 625 of 648 held in Classic and in Deep Tier over 24 seeds, the weakest pairing 79 %
  (gate 70 %). Switching Defend on adopts your producer, towers and idle units in the area (Off and on again built a
  second producer and tower); the garrison ignores enemies it cannot hit (Skitters stood under a Hawk for good); with
  no room for a tower the garrison still fills; flux funds follow the flux cap (a complete base keeps one replacement's
  flux, a mined-out one none); each Autonomy limit counts its own level; Defend's activation line fits a phone;
  `scripts/govload.mjs` measures the 8.4 load (16 Defend governors 0.071 ms per tick after an early return for a
  complete base). Hashes, Chapter 1 and `campaignsim odds` unchanged (`TEST_PLAN.md` "A3 review fixes").
- **M4 (2026-12-23): casters and abilities.** Built:
  - *Sim and data:* `ABILITIES` (Brace, Weld, Rotsap, Sapflow, Shatter Tone, Refrain) and `STATUSES` in
    `data.js`; the Fitter (Barracks, needs the Armory), Grafter (Spawning Den, needs the Mutation Pool) and Cantor
    (Sanctum, needs the Archive), all `deep: 2` and last in their producer's list; Deep Chorus (Archive, Cantor energy
    200, start 100). `abilities.js`: energy (start, gain on `(tick + id) % every`), the `cast` command (smart cast:
    the eligible caster nearest the point, ties to the lowest id, a pending cast passed over) and order (walk into
    range, wind-up `e.castAt`, re-check, pay, apply, `cast` event inside the step; order code 9), `castBlock` reasons,
    automatic abilities and auras every 10 ticks staggered by id (`heal` events), the statuses Slow, Braced, Rotted,
    Seared and Mending (strongest wins, never additive; Rotted halves repairs and Weld, Seared stops regeneration,
    Mend and shield recharge but not repair or Weld), the blast flag (splash with 2+ tiles of reach, and Shatter
    Tone). Every new field hashed with `mixIf` (tags 0x3110-0x311b), so Classic hashes as before. Automation
    (`AUTOMATION.md` 9, M4 row): a caster on patrol or guard steps toward a wounded friend in sight (6 tiles off its
    route at most) and heals its ward first; patrol never casts aimed spells. Detection auras stay with C1.
  - *Computer players:* Normal and Hard train their caster (one per 10 army supply, at most 2, scaled by
    `casterUse`); support moves keep casters behind the army; Normal casts at most once per 8 s at 4+ armed enemies
    (Brace: 4+ own units in blast reach), Hard every think at the best point by value, never on units already affected;
    both only at units and points their own units or structures see (the fog formula). Easy never trains one. The
    `casts` and `dodge` tune keys (dodge reserved for M6).
  - *Client:* spell buttons in slot 5 (key Q; Deep Tier only; workers win; energy cost in blue, cooldown sweep and
    seconds, the sim's reason when disabled); cast mode with an aim ring, the caster that would go and its range, and
    rings on the units the spell would touch (only what you see); mouse click, Shift keeps it armed, right click and
    Escape cancel; touch two-step (tap a point for the ring, tap inside to cast, outside to move it, ✕ cancels; a
    22 px finger minimum on the ring; `TOUCH.md` 3.3); trait lines, an energy line and a status line on the entity
    card; pale-blue energy bars for your casters. `src/client/casting.js` draws status marks (cached sprites: steel
    brackets, green drips, a cracked spark, chevrons, a plus; far zoom shows only Seared as a dot), wind-up rings and
    a selected Grafter's aura; `fx.js` the casts, heals and the casters' sidearms. Three original procedural models
    (a crane-armed Fitter with a welding torch, a broad-backed Grafter with fronds and a sap sac, a hovering bell-headed
    Cantor) and three ability icons; gallery scenes `casters` and `casters-far`. How to play: the casters, statuses,
    controls rows for casting and energy.
  - *Deviations, all measured (`BALANCE.md` 14):* Cantor 75/75 (plan 75/100), Brace radius 1 tile (1.5), Sapflow
    +1 health per second (+2); the computer trains one caster per 10 army supply, at most 2 (plan about one per 8, at
    most 3), scaled by the enemy mix through `casterUse`, strictly for Hard (a caster only for its aimed spell and
    only where that spell has a target) and coarsely for Normal (the strict rule upset Normal's Thornkin-Lumen
    balance). Slots 4 and 6 (Deploy, pinnacle powers) come with M5 and M7; `abilitySlots` already takes each
    ability's slot from its data.
  - *Gates:* Classic identical (the 362 `aimatch --hash` games, the 26 Chapter 1 battles, `campaignsim odds`);
    Normal vs Normal met (54, 49, 46 %; three cells over the per-cell limit at 48 games, all within it at 96);
    Hard vs Hard totals inside 30-70 % (42, 68, 40 %) but **6 of 18 cells outside** (gate 5; `BACKLOG.md`); Hard vs
    Normal 90 % (Forge 94, Thornkin 89, Lumen 88 %), Easy unchanged; casters trained in 89 % of Normal seat-games
    reaching 10 minutes (Hard 50 % of seat-games, every game); Hard's aimed casts 78 % of affordable; Normal casts
    every spell where it applies (Rotsap 569 of 576, Shatter Tone 287 of 287, Brace 285 of 285 against Lumen; no
    blast weapon to Brace against in Thornkin armies). Raid lab, performance and shots: `TEST_PLAN.md` "M4 results".
- **M4 completeness pass (2026-12-23, `BALANCE.md` 14.1, `TEST_PLAN.md` "M4 completeness pass").** Checked item by
  item against this plan and `AUTOMATION.md` 9 row M4. Added or fixed:
  - *Hard focuses casters:* Hard's focus fire values a support caster three times its damage and cost
    (`SUPPORT_WORTH` in `ai.js`), the counter 4.1-4.3 name ("focus the caster"). Hard vs Hard now has **5 of 18 cells
    outside 30-70 %** (gate 5, met at the limit; M4 6), totals 43, 67, 41 %; Hard's aimed casts 63 % of affordable
    (gate 60 %); Hard vs Normal 90 % (Forge 94, Thornkin 88, Lumen 89 %). Normal and Easy play exactly as in M4.
  - *Performance:* the casters' `u()` fields now follow their faction's key order, so `TYPES` keeps the Classic
    hidden classes (the forced clash went from +38 % to +15-20 %, `data.test.js` guards the order). The gate is still
    just over 15 % on the stress roster (one unit in five a caster); `BACKLOG.md`.
  - *A queued cast behind Hold, Patrol, Guard or Gather* (Shift) went behind an order that never ends and never ran;
    it now goes in front of it, so the caster casts and holds, patrols or guards again (`abilities.test.js`, e2e).
  - *Determinism:* a Deep Tier fight casting all six abilities replays identically with integer state
    (`determinism.test.js`). `castBlock`'s "Ready in N s" and "Cannot cast that" reasons are tested.
  - *Readability:* one status blit per unit (a cached composite when it has two or more statuses) and Rotted shown
    on structures (Rotsap takes structure armour too, 3.6); gallery `casters` shows both.
  - *Docs:* `REQUIREMENTS.md` G15, `DESIGN.md` (key order, Rotted's healing rule, the queued cast), How to play.
  - *Checked and left as designed:* Brace is never cast against Thornkin (no blast weapon); Hard dodges only damaging
    markers (none until M6); slots 4 and 6 with M5 and M7; detection auras with C1 (`AUTOMATION.md` 4); tips (9.3)
    with Chapter 2.
  - *Gates re-run on the final code:* Classic identical (362 `aimatch --hash` games, 26 Chapter 1 battles,
    `campaignsim odds`, `cmp` against the pre-M4 tree), `npm test` 775 of 775, `tools/check.sh`, e2e.
- **M4 review (2026-12-24, `BALANCE.md` 14.2, `TEST_PLAN.md` "M4 review").** Two reviews (engine; gameplay and
  docs). Fixed:
  - *Hard's unit tactics cancelled casts* (must-fix): the focus-fire pass gave casters attack orders, which dropped
    their cast (often mid-wind-up) and sent them to the front. Now a caster holding a cast is left alone, casters
    never get focus-fire orders, and the pass's step-aside and retreat moves reach them (a hurt Cantor or Grafter
    walks out to heal; it was marked as healing but stood still).
  - *Two casts on one area:* pending casts and the points chosen in the same think are claimed areas.
  - *A small fog cheat:* the computer's seen rule gave a structure under construction its full sight; `sightOf`
    (`data.js`) now serves `vision.js`, `gov.js` and `ai.js` alike (4 tiles while built).
  - *A stale wind-up* (not reachable yet): `castAt` left by an order list cleared elsewhere let the next cast skip
    its walk and wind-up; the order that starts a wind-up carries `w`, other wind-ups are dropped, and governors and
    `dropAuto` reset it. The range is re-checked when the wind-up ends (half a tile of slack; further out the caster
    walks back in and winds up again, unpaid). "Already casting" and "Too many orders" are reported.
  - *Readability:* Mending is no longer drawn or listed (3.6 says "shown as: none"; it was on every Thornkin near a
    Grafter as "Mending 1 s", even while Seared); the card shows a Rotted target's armour as "Armor 0 (2, Rotted)";
    the Barracks, Armory, Spawning Den, Mutation Pool, Sanctum and Archive texts name the casters and Deep Chorus; the
    Fitter carries a broad hazard-yellow crane boom (it read as a Rifleman); a caster card's description takes one
    line (ellipsis) so nothing is cut at 1024 px; How to play explains the aim ring's colours and drops the repeated
    "Deep Tier."; "25 %" no longer wraps; "armor" in the UI texts; Refrain's text; the Q tooltip no longer repeats
    the cost.
  - *Names:* the Grafter's aura **Quickening** (a Final Fantasy XII system name) is now **Sapflow** (id `quicken`
    kept). No other name collision found.
  - *Touch:* a minimap tap with a spell armed only places (or moves) the ring and centres the view; the cast stays
    the second tap, inside the ring on the map (8.3; e2e step).
  - *Tests:* tactics leave a cast alone, claimed areas, the 4-tile site sight, the stale wind-up, the range re-check,
    the two new messages, the card's Rotted armour and Mending left out, a Deep Tier game with casts rebuilt from its
    log (`resume.test.js`), a `data.test.js` guard for the ready-tick hash tags (at most 3 abilities per type). The
    tier-3 test is back on its M3 seed (5). `render.js` builds the frame's entity list once for statuses and bars.
  - *Branch:* `main` (the CLAUDE.md Defend notes, `7e56cd0`) merged into `deep-tier`; the pre-M4 tree for every
    comparison is `c20f784` (sim-identical to `7e56cd0`).
  - *Gates:* Classic identical (362 `aimatch --hash` games, 26 Chapter 1 battles, `campaignsim odds`, `cmp` against
    `c20f784`); Normal vs Normal unchanged (every cell as in 14); Hard vs Normal 90 % (94, 88, 89 %); Hard's aimed
    casts 63 %; **Hard vs Hard 6 of 18 cells outside 30-70 % (gate 5, one over)**: with its casts no longer cancelled
    Hard Lumen beats Hard Thornkin on the small maps (Tallow Drift 10 %); a Hard cast spacing brings those cells back
    but takes the cast share under its 60 % gate (`BALANCE.md` 14.2). **Open for the user's decision:** accept 6 of
    18 for M4 with the small-map Hard Thornkin cells as a named gate item of the M5/M6 retune (`BACKLOG.md`), or
    trade the cast-share gate for a spacing. Performance (`TEST_PLAN.md` "M4 review"): Classic within noise; 8 Hard
    computers +10 % (gate 15 %), worst minute +12 % (gate 20 %); the forced clash is still over its gate with the
    every-type roster (+18 to +24 %) and at it with the roster weighted like the computer's mix (`--casters 2`, median
    +15 %); `game8` shots +33 % from 16 more units, while the same scene with the Classic roster renders as fast as
    before (`game8-classic`, new). Both are open with the clash gate's method for M7 (`BACKLOG.md`).
- **M5 (2026-12-24): utility units.** Built:
  - *Sim and data:* the Jackrig (`f_outrig`, Foundry, needs the Armory) and its anchored form (`f_outrig_d`,
    `trainable: false`, `formCode` 1, speed 0), the Burrback (`t_burr`, Spawning Den, needs the Mutation Pool) and the
    Carillon (`l_carillon`, Resonator), all with the plan's numbers (4.1-4.3), `deep: 2` and last in their producer's
    list; Quick Anchors (`f_anchor`, Armory, needs the Foundry: `mode.time` 0.75 s) and Clinging Burrs (`t_cling`,
    Mutation Pool: `weapon.onHit.airPct` 50). `u()` gives every unit a `mode` key (null), so the type objects keep
    the Classic hidden classes. The form switch (3.10; `abilities.js`): the ability `mode` (kind `'self'`, slot 4,
    key D) and the order `{k: 'mode', dir}` (order code 12): `e.modeUntil` (hashed, tag 0x311c) for `time` ticks
    standing still, then `swapType` (`e.t`, hashed through `formCode`, and `e.T`), same health, shields and supply;
    `mode` events. A deployed form behaves like Hold (`game.js` `deployedOrder`: fires only in reach, never chases or
    leashes, pushes and is not pushed) and every order it cannot carry out where it stands gets a pack in front of
    it with the rest of the queue kept; `attack` and `smart` take a target only the mobile form can hit
    (`orderHits`). The Jackrig's automatic switching (`autoMode`, `anchorThreats`: armed enemy air within 12 tiles
    and no armed enemy ground unit within 5, or the other way round), only with no orders and no target. Burrs
    (`weapon.onHit`, `applySlow`: strongest wins) and the Ring (`weapon.nova`, `game.js` `ring`: id order, full within
    1.5 tiles, half beyond, blast, workers half without the light bonus). Passives `anchor`, `burrs`, `ring` (kind
    `'passive'`) are trait lines.
  - *Automation (`AUTOMATION.md` 9, M5 row):* pack first for patrol and guard; a mobile Jackrig on patrol anchors
    when flyers come (`patrolAnchor`), stays while one was near in the last 3 s (`anchoredPatrol`), then packs and
    resumes the leg; status lines "Patrolling · anchoring (air)", "Patrolling · anchored (air)" and "... · packing".
  - *Computer players (7.1):* `FX[f].util`, weight 30 while it has fewer than wanted (`utilWeight`, `UTIL`): the
    Jackrig one per 4 supply of enemy flyers (at most 4, 25 % of the army), the Burrback one per 3 (at most 6,
    30 %), the Carillon one per 10 supply of enemy light melee units (at most 4, 20 %); both forms count as one type
    (`MOBILE`); `utility()` anchors on the sim's own test and packs 3 s after the last flyer; the army's idle loops
    (sendHome, reinforcement, staging, defend's idle units, holdHome) pass deployed units over (`F.form`), Hard's
    tactics leave deployed and switching units alone; Hard researches Quick Anchors and Clinging Burrs once it owns
    the unit (`UNIT_RES`); never for a governed base. Easy never (it plays Classic).
  - *Client:* the Deploy slot (`card.js` `modeSlot`: "Anchor" or "Pack", D, Shift or Queue queues, the icon of the
    form it switches to with a turning-arrows badge), holding D or hovering or holding the button shows each selected
    mobile unit's anchored reach dashed (`play.js` `deployPeek`, `render.js`), Alt adds the rings of every anchored
    unit in sight, a switch draws a filling steel ring (`casting.js`) and "Anchoring: 1 s" on the cards (`hud.js`),
    unit descriptions and research texts, the How to play unit reference (anchored form "Needs: Jackrig,
    anchored") and a controls row. Art (`art-units.js`): a long tracked crane cab with folded legs and drum, the
    anchored rig on four splayed legs with a raised four-barrel flak drum, a round Burrback studded with seed burrs
    and a tail club, a three-legged Carillon with a pearl dome and three crystal bells; effects `flak`, `burr` (a
    cached tumbling seed), `chime` (cached gold rings out to the nova radius), the switch's dust. Gallery scenes
    `utility`, `utility-far`, `utility-live`.
  - *Tooling:* `aimatch` prints a utility table (trained in seat-games reaching 10 minutes, share of army value from
    6:00, the Jackrig's anchorings); `stress.mjs --utility N` (the weighted M5 run is `--casters 2 --utility 3`).
  - *Tests:* `utility.test.js` (13), the M5 determinism fight, a resume with switches, the switch relayed by
    `RoomHub`, two `ai-micro` cases, research slots, the blast list; e2e "deploy by keyboard and mouse" and "touch:
    deploy" on a phone (both orientations) and an iPad.
  - *Gates* (`BALANCE.md` 15, `TEST_PLAN.md` "M5 results"): Classic identical (362 `aimatch --hash` games, 26
    Chapter 1 battles, `campaignsim odds`, `cmp` against `5a52fc3`); Normal vs Normal 54, 49, 49 % (met), with **Glass
    Verge Thornkin-Lumen 13 points further from 50 % than Classic over 96 games (gate 10, not met by 3)**; the
    first version (the Carillon against every light ground unit) cost Normal Lumen 20 points and was changed to the
    plan's light-melee rule and one per 10; Hard vs Hard every cell as in the M4 review (6 of 18 outside, the open M4
    item; Hard trains no utility unit there); Hard vs Normal 90 % (94, 88, 89); Easy unchanged; **Carillon trained
    in 62 % of Normal Lumen games against Thornkin reaching 10 minutes, 1 % of the army value** (met); raid lab 625
    of 648 in both settings. **The named small-map Hard Thornkin item** (`BACKLOG.md`): Burrbacks against kiting
    armies and a 6 s Seared measured, neither helps (`BALANCE.md` 15); left for M6. Performance: 8 Hard computers
    +11 % (gate 15 %), worst minute +14 % (gate 20 %); **the forced clash with the M5 weighted roster +18 to +25 %
    (gate 15 %; M4's weighted roster +12 to +20 % in the same rounds)**, open with the clash gate for M7; Classic
    within noise. Shots: the Classic scenes within the noise of a busy host.
  - *Names (13):* checked from knowledge (the web search was unavailable); no collision found, no rename.
- **M5 completeness pass (2026-12-24, `BALANCE.md` 15.1, `TEST_PLAN.md` "M5 completeness pass").** Checked item by
  item against this section, 3.10, 4.1-4.3, 7.1, 8 and `AUTOMATION.md` 2.2 and 9. Fixed:
  - *Pushed while anchored:* `mobility()` read only the order, so an anchored Jackrig firing from an attack order, or
    standing anchored on patrol, was shoved aside by friends walking through it (3.10 "they push and are not
    pushed"). Test added.
  - *A held D switched again on every key repeat:* after the 2 s anchoring the button read Pack and the repeats packed
    the units (and flooded the command limit online). Key repeats of D are ignored while slot 4 is the switch (e2e).
  - *Shift+D behind Hold, Patrol or Guard never ran* (queued behind an order that never ends); it now goes in front
    of it, as a queued cast does (M4), so a Holding unit switches and holds again. Test added.
  - *The Ring's pale gold* was not checked by `palette.test.js` (8.4) and failed it (0.072 from the yellow player
    colour, 0.053 from Seared); it is now `#ffd296`, tested.
  - *Name:* "Outrigger" is a Battle for Wesnoth unit; the Forge utility unit is now the **Jackrig** (13; internal ids
    kept). The other M5 names were searched one by one: no collision.
  - *Added:* `REQUIREMENTS.md` G16; an `ai-micro` case for the Carillon under the Hard melee rule (7.1, "the M5 and
    M7 ai-micro cases cover both"); e2e: a touch hold on Anchor shows the anchored reach and switches nothing (8.3).
  - *Gates re-run:* Classic identical again (362 `aimatch --hash` games, 26 Chapter 1 battles, `campaignsim odds`,
    against `5a52fc3`); a Deep Tier hash sample (288 games, Normal and Hard) identical to `a371d8d`, so the M5 balance
    gates stand; Carillon in the Normal Lumen mirror 5-8 % of army value (gate 25 %). The named small-map Hard
    Thornkin item: the last two BACKLOG candidates measured (Cantor focus from range: worse; a 2 s Hard cast spacing:
    4 of 18 cells outside but casts 54 %, under the 60 % gate), **left for M6** with the M4 choice still open.
    Glass Verge Thornkin-Lumen (Normal) stays 3 points over its per-cell gate. Performance: see `TEST_PLAN.md`.
  - *Correction (M5 review):* Shift+D in front of Patrol or Guard ran but was undone at once (the patrol packed again
    with no flyer, the guard packed to follow); it is now refused with the reason, and goes in front of Hold only.
- **M5 review (2026-12-24, `BALANCE.md` 15.2, `TEST_PLAN.md` "M5 review").** An engine and a gameplay review; every
  must-fix and should-fix done:
  - *A pack-first was restarted by any new order within 1 s*, so an anchored Jackrig adopted by Defend (its garrison
    re-orders every 10-20 ticks), sent home by Hard or clicked again never packed. The pack put in front is marked and
    kept under new orders (3.10); Hold, Stop and a switch the player orders still end it.
  - *A Jackrig that anchored on patrol skipped its point* when it walked on (anchoring, 3 s and packing outlast the
    6 s stuck rule): standing anchored now refreshes the stuck timer (`AUTOMATION.md` 2.2).
  - *An attack on a flyer out of the anchored reach* packed, dropped the order (the cab gun cannot hit air) and
    anchored again on the spot; a right click on a flyer with a mobile Jackrig only walked to the click. Both now walk
    into reach and anchor there (3.10); a flyer that flies off ends the order after 3 s without getting closer.
  - *The 12-tile air test* (4.1) let a flyer out of the 9-tile reach keep a Jackrig planted without a shot (even with
    Skitters on it) and park a patrol for good, and reacted to flyers the mobile form cannot see. Now 10 tiles, and
    ground units close win over a flyer out of reach. (The gameplay review asked for the user's agreement; it is a
    rule fix within the plan's intent and is flagged in the hand-off.)
  - *The computer's `utility()`* anchored Jackrigs the army had just sent walking (a retreat, Hard's rally: a
    livelock) or out to heal; it leaves those alone now.
  - *Shift+D on Patrol or Guard* (above); "(air)" on the card only for the patrol's own anchoring; the Anchor tooltip
    and touch hold card say what anchoring does; "deployed" reads "anchored" in the ability text; the Carillon's
    counters corrected to Skitters (and Wardens in numbers) in 4.3 and the About page.
  - *Art:* the anchored Jackrig keeps its legs planted and turns only its drum (two cached layers); the review's notes
    on the Burrback (read as a ladybird: now a brown husk with a team saddle band and big pale burrs) and the Carillon
    (bigger bells with dark mouths) done too.
  - *Not changed:* AUTOMATION 2.2's "leaves the route: No" for the Jackrig meant the anchoring; the mobile form still
    fights ground units inside the leash (the table now says so). A full queue may hold one order over the cap while a
    pack-first or a patrol's anchoring runs (commented; nothing is dropped). Defend keeps an adopted Jackrig mobile on
    Guard (`BACKLOG.md`). Adoption by the computer is low by design: M7's gate counts utility units only where they
    have work (7.1).
  - *Gates:* Classic identical (362 games, 26 battles, odds); Deep Tier Normal 54 / 47 / 49 %, Hard vs Hard as in M5,
    Hard vs Normal 90 %, Easy as before, Carillon 62 % and 1 %, raid lab 625/648; Glass Verge Thornkin-Lumen, Hard vs
    Hard 6 of 18 and the forced clash (+11 to +23 %) stay open as before, the M4 cast-spacing choice still the user's.
- **Automation A4 (Base Autonomy, Full and the Surplus switch): done 2026-12-24** (`AUTOMATION.md` 5.2-5.7, 7.1-7.3,
  8.5, 9; `src/sim/gov.js`, the `gov3` preset in `src/sim/ai.js`, `scripts/fulllab.mjs`). Full (key F pressed twice,
  three pips) on up to 3 main buildings (with Defend) for every faction in Classic and Deep Tier: everything Defend
  does, plus up to 3 producers, the seat's lab and tech producer if it has none (counted across the seat, never a
  second), Weapons, Armor I-II and the research for its own unit types at any idle lab of yours, and a 40-supply army
  chosen against the enemies the team has seen (casters and utility units where they have work); never a main
  building, a tier-3 structure or a capital. The Surplus switch (key E): Keep, Reinforce (to your main rally, the units
  become yours), Attack waves (16 supply, only at seen enemy main buildings; the garrison stays home). End-screen line
  per player; the lobby's Full is live. Labs (36 runs per mode and tech): the 40-supply cap by 12:00 in 36 of 36
  (Classic and Deep Tier), 99 % of a capped one-base Normal's army value per ore spent (gate 70-100 %), and a seat
  with only 3 Full bases on Attack waves never beat Hard or Normal (gates 80 % and 60 %); never a main building,
  duplicate tech structure or capital; the Defend raid lab still 625 of 648 (Classic and Deep Tier). Classic and Deep Tier hashes, Chapter 1 and `campaignsim odds`
  unchanged; performance with 8 seats x 2 Full governors in `TEST_PLAN.md` "A4 results". Deviations: no Hard unit
  tactics or worker defence for Full (map-hack), supply up to 3 tiles beyond the area when the area is full, no tier-3
  research or structures until M6/M7 (`AUTOMATION.md` row A4). The sim version changes, so the deploy ends running
  online games once. **Completeness pass (same day):** Off keeps a wave's orders and frees the base's research, Full
  texts say "army", five more tests (no map-hack in Deep Tier, hub loss, Off and caretaker with a wave, an exception in
  a Full think), the 8.4 patrol-budget, rejoin and peak readings, and the whole e2e suite (`TEST_PLAN.md` "A4
  completeness pass"). **Review fixes (same day):** a mined-out Full base still ends its waves and runs its army; Reinforce keeps
  the base's Jackrigs; the Surplus, wave and wave cooldown hash under their own tags; Full to Defend frees the base's
  research and keeps its queued unit for the garrison; a stalled wave comes home after 90 s; under repeated raids the
  base still gets its tech producer (Forge's Jackrigs) and Lumen its Cantors (caster work from the 2-minute seen memory;
  the Carillon's work was never set); the hold card scrolls on short screens, the Surplus button marks the state in
  force, leaving Full takes two presses with an army; texts. A determinism and resume test with waves, Reinforce,
  research and three producers; hashes (650 games), Chapter 1, `campaignsim odds` and the raid lab identical, the Full
  labs as before (`TEST_PLAN.md` "A4 review fixes", `BALANCE.md` 16.1). Open for the user: the 8.4 peak reading.
- **M6 (2026-12-24): siege.** Built:
  - *Sim and data:* the Breaker (`f_breaker`, Foundry, needs the Crane Hall: drill shells 10-tile reach, 3-tile dead
    zone, 1.25 s flight, 1-tile blast, +60 against structures), the Sower (`t_sower`, Spawning Den, needs the Taproot:
    seed pods 9 tiles, dead zone 3, 1.0 s flight, each grows a bramble patch) and the Heliostat (`l_helio`, Resonator,
    needs the Lens Garden: folded a 3-tile glint; Unfold (3 s, never automatic; Fold 2 s) into `l_helio_d`, an
    11-tile mirror beam with a 4-tile dead zone, +66 against structures), with the plan's numbers (4.1-4.3), `deep: 3`
    and last in their producer's list; Fast Fuses (`f_fuses`, Armory: 0.75 s flight), Deep Roots (`t_roots`, Taproot:
    brambles last 9 s instead of 6) and Swift Unfolding (`l_unfold`, Lens Garden: 1.5 s). Delayed hits (3.7;
    `game.js` `lob`, `landHits`): `game.hits` records the point, landing tick and owner; damage is worked out per
    victim at landing (full within 0.4 tile, half beyond, ground only, id order), credited to the owner even if the
    shooter died. Ground zones (3.9; `plant`, `zoneStep`): `game.zones`, brambles 1.25-tile radius, 5 damage every
    10 ticks ignoring armour, 10 to structures, 25 % slow, at most 12 per player (the oldest goes), applied
    order-independently. The Shaken status (`e.shakeUntil`, 5 s, from any siege hit or bramble tick on a structure;
    no repair), workers take half damage from delayed hits and zones (no light bonus). Minimum range for every order
    kind (attack, attack-move, hold, patrol, guard and the deployed form): never a shot inside it. Hashing only while
    hits or zones exist (`mixIf` for `shakeUntil`), so Classic hashes exactly as before.
  - *Automation (`AUTOMATION.md` 9, M6 row):* siege on patrol and guard never chases (`auto.js` `SIEGE`,
    `siegeFight`); the Heliostat patrols folded; Engineer auto-repair skips Shaken wards; Full builds the seat's
    tier-3 structure, researches W/A III and trains Breakers and Sowers (never the Heliostat), and its first caster,
    utility or siege unit goes ahead of line units once its army has 20 supply (`fullFirst`; Thornkin's Grafter and
    Burrback, A4 review).
  - *Computer players (7.1, 7.2):* `FX[f].siege`, weight 30 while it has fewer than wanted (one, three once it has
    seen 2 enemy towers or an attack failed, at most 25 % of the army's supply); the Heliostat's forms
    (`helioMode`); units step back from an enemy inside their minimum range while reloading; Hard dodges (`dodge`:
    damaging markers its units see, 12-tick reaction on the think cadence, at most half, nearest the edge first) and
    researches the siege research once it owns the unit. Hard changes measured in this milestone (`BALANCE.md` 17):
    no siege before W/A III is under way (`siegeLate`) and one aimed cast per seat every 3 s (`castGap`).
  - *Client:* art for the Breaker (a squat four-wheeled mortar carriage), the Sower (a six-legged beast with a seed pod
    and a bone flail), the Heliostat folded (a closed bud of six pearl petals on four legs) and unfolded (the petals
    open into a ring of mirrors on planted legs); shells and pods that fly the exact
    flight time, landing bursts, the beam; markers for hits in flight (dashed rings for enemy fire, solid for yours,
    filling as they come; drawn over units and at far zoom; `src/client/siege.js`); cached bramble tangles with a
    dashed edge; Shaken cracks on structures; the dead-zone ring of a selected siege unit; "Your workers are under a
    marker" (every 30 s at most); the Unfold/Fold slot (D, mouse, keyboard and touch, the form's picture); sounds;
    How to play (unit reference, a Siege units paragraph, the Unfold/Fold row); gallery scenes `siege`, `siege-far`,
    `siege-live`.
  - *Tooling:* `aimatch` siege table; `stress.mjs --siege N` (the weighted M6 run is `--casters 2 --utility 3 --siege
    3`); `scripts/siegelab.mjs` (open ground, tower line, dodge rate).
  - *Tests:* `siege.test.js` (19: delayed hits, falloff and workers, credit, Fast Fuses, Shaken and repair, brambles
    and Deep Roots, order independence, the zone cap, hashing, minimum range for every order kind, the deployed
    drop, Unfold and Swift Unfolding, patrol rules for siege, Hard's dodge, dodging brambles, the tower line, the
    Heliostat's card), a siege determinism fight, a resume with shells in flight and brambles growing, two Full
    tests, card slots, palette; e2e "siege by keyboard and mouse" and "touch: siege" on a phone (both orientations)
    and an iPad.
  - *Gates* (`BALANCE.md` 17, `TEST_PLAN.md` "M6 results"): Classic identical to `4eb98d4` (362 `aimatch --hash`
    games, 26 Chapter 1 battles, `campaignsim odds`); Normal 57, 49, 50 % (met; 1 cell outside 35-65 %; Glass Verge
    Thornkin-Lumen, the open M5 item, met at 42 % over 96 games); Hard vs Hard 44, 65, 44 % with 3 of 18 cells
    outside 30-70 % (met; gate 5) after the two Hard changes; the named small-map Hard Thornkin item: 4 of its 5 cells
    back inside, **Tallow Drift Thornkin-Lumen still 25 %**; Hard's cast-share gate lowered to 45 % (the user's M4
    option; it casts 47 %); Hard vs Normal 94, 88, 88 % (met); Easy as in M5 (met); timeouts 1 and 1 (M5 9 and 5);
    games over 14 minutes 43 s (Normal) and 13 s (Hard) shorter; tier-3 adoption W/A III 88 % Normal and 59 % Hard
    (gate 50 %); no siege unit beats an equal-value mobile army in the open-ground lab (0 of 108 runs); the tower line
    falls to 3 siege units in every run (22.6-29.3 s) with no hit taken; Hard's dodge rate measured (10-37 % of the
    units under a 1.25 s marker, damage halved; 0 % against Fast Fuses, as designed); the raid lab and the Full labs
    pass. A Normal Burrback rule against kiting armies was measured and not adopted (Thornkin 12 and 22 %).
    Performance: 8 Hard computers +5 % over Classic (gate 15 %), worst minute within Classic's; the forced clash with
    the M6 weighted roster +12 to +19 % (M5's +14 to +18 % in the same rounds; information until M7). Shots: Classic
    scenes the same (`game8-classic` means 5.70 and 5.64 ms).
  - *Names (13):* one web search per new name; no collision, no rename.
- **M6 completeness pass (2026-12-24, `BALANCE.md` 17.1, `TEST_PLAN.md` "M6 completeness pass").** Checked item by
  item against the row above, 3.3-3.10, 4.1-4.3, 7.1-7.2 and 8.1-8.4. Found and fixed: Hard's siege units did not
  hold outside tower reach (7.2; now unit tactics rule 4b: a Breaker or Sower inside an enemy tower's reach + 1 tile
  steps out while it reloads); the computer's Heliostat counted enemies beyond what its seat saw when it chose to
  unfold (the unfolded reach goes past the folded sight; now only what its seat sees). **The named small-map item
  is met:** Hard Thornkin keeps its spacing near an enemy Cantor (`FX.thorn.hard.spreadCast`, never in answer to a
  cast) and a Seared regenerating unit no longer walks out to regenerate: Tallow Drift Thornkin-Lumen 25 → 44 %, all
  five named cells inside 30-70 %, 3 of 18 outside (Glass Verge Thornkin-Lumen 75 % the new one), Hard vs Normal 94,
  88, 88 %. Four new `siege.test.js` cases (19 → 23: the tower hold, the Heliostat's information limit, the Cantor spacing and the Seared rule), the Hard Deep Tier
  Thornkin-Lumen recording in `ai-micro.test.js` re-recorded (Thornkin wins at 10:05). Name check: StarCraft II's
  "Siege Breakers" mercenaries noted as a near miss (13). Classic identical to `4eb98d4` again.
- **M6 review fixes (2026-12-25, `BALANCE.md` 17.2, `TEST_PLAN.md` "M6 review fixes").** Two reviews (engine and
  gameplay). Fixed: **a folded Heliostat walked into tower reach and died** on the orders a player gives (its 3-tile
  glint could target structures, so an idle one chased a tower it saw and an attack walked it to 3 tiles): the glint
  never targets a structure now (weapon flag `nobld`), an attack order on a structure walks it to half a tile inside
  the beam's reach (out of the 4-tile dead zone first) and unfolds it there, and an unfolded one given an attack out
  of reach folds, walks back into reach and unfolds again (`formAttack` and the order mark `fa`; 3.10 as built); Hard's
  dodge no longer turns a unit walking out to heal, or on a move, back into the fight; Defend and Full no longer
  adopt (and fold) your Heliostat; brambles are drawn over structures (they hid under a tower's sprite); How to play's
  Full paragraph and the Full tooltip name the tier-3 structure and W/A III; the hash covers each hit's weapon level,
  radius and zone and each zone's owner; research changing a delayed-hit weapon's damage is refused by
  `effectProblems`; markers are drawn after health bars, bolder at far zoom and on touch; zones and markers are
  culled to the view and a growing bramble no longer builds a sprite per size; thinner Shaken cracks on big
  footprints; texts ("reaching 1.25 tiles from where the pod lands", workers take half "rounded down: 2 a bramble
  hit"). Tests and labs: 7 new `siege.test.js` cases, a `full.test.js` case and three `data.test.js` cases, e2e right click
  and tap on an enemy turret, `siegelab.mjs line --orders` (the player's case, 108 of 108, no siege unit hurt).
  Gates re-run on the final code: Classic identical to `4eb98d4`; Hard vs Hard 44 / 65 / 52 % (3 of 18 outside),
  Hard vs Normal 94 / 88 / 88 %, Normal 57 / 49 / 50 %, Easy as before, raid and Full labs pass. **Decided for M7**
  (M7's row): the computer's siege use gets a gate there (it trains a siege unit in 13-67 % of the seat-games reaching
  12 minutes, at 0-2 % of army value), and its Heliostat may still unfold inside a seen tower's reach (`BACKLOG.md`).
  Put to the user: the Normal gate's 48-game reading of Ashen Crossing Forge-Thornkin (a miss at 48 games, met at
  96; `BALANCE.md` 17.2). Tier-3 adoption on 128x128 maps (the review's coverage note; Four Winds and The Throat, 4
  players, seeds 1-4): Normal reaches tier 3 in 20 of 32 seat-games over 12 minutes (63 %, gate 30 %), Hard in 12 of
  24 (50 %). Performance: 8 Hard computers (quiet host, 3 rounds) Deep Tier 0.70 against Classic 0.64 ms per tick
  (+9 %, gate 15 %; `fcccc2a` 0.70 against 0.66); `npm run shots` within noise of `fcccc2a` (`game8-classic` 2.59 and
  2.60 against 2.75 and 2.94 ms per frame).
- **M7 done (2026-12-25, `BALANCE.md` 18, `TEST_PLAN.md` "M7 results").** The three pinnacles: the Dockbarge
  (`f_dock`, Crane Hall, now a `producer`; Field Dock, Broadside), the Rootmaw (`t_rootmaw`, Bone Pit; Drain, Shed
  Thorns) and the Gloriole (`l_lode`, Skyloom; Covering Light, Flare), with the numbers of 4.1-4.3 unchanged. Rules:
  `limit` 2 (1 with 5 or more players) counted alive plus queued when the command is applied; air radius 1.0 tile with
  the usual flyer separation (air pinnacles drawn at 75 % over units); the capital repair cap (two Engineers, +1 hp
  every 4 ticks each; auto-repair sends no third); Broadside a delayed hit with a marker Hard dodges; Drain blocked
  by Seared; Covering Light only while settled (half a tile, 1 s, never on patrol; a guarding Gloriole settles when
  its ward stops), 35 % of each hit taken from the coverer's shields, handed to the next Gloriole at 0 shields;
  self powers (Shed Thorns, Flare) as a `cast` with no point. Client: slot 6 powers (E; Broadside aimed like a spell,
  two taps on touch; Shed Thorns and Flare one press or tap, 44 px), the Covering Light line and ring, procedural
  cached art for the three (a rotor barge with a crane gantry, a six-legged bark beast with a ringed maw, an
  eight-pointed crystal star that opens when settled), their shells, booms, thorn burst, flare and cover beam;
  gallery `pinnacles`, `pinnacles-far`, `pinnacles-live`; How to play's unit reference and controls rows. AI: Normal
  and Hard train one pinnacle per 30 army supply (its own supply counted in) from 12:00 and 11:00, ahead of the rest
  of the mix, building the producer if needed, and use each power only at what the seat sees; Easy and every governed
  base never (`gov.js`: no training, no adoption). The M7 siege items: Hard trains siege units once it has seen 2
  towers, and a computer's Heliostat never unfolds inside a seen tower's reach (`siegelab.mjs helio`: 18 of 300
  unfoldings inside on `4068f7b`, 0 of 300 now). Gates on the final code: Classic identical to `4068f7b` (362 `--hash`
  games, 26 Chapter 1 battles, `campaignsim odds`); Normal 56 / 49 / 51 % (2 cells outside 35-65 %; Ashen Crossing
  Forge-Thornkin and Thornkin-Lumen met at 96 games); Hard 43 / 64 / 53 %, 2 of 18 cells outside 30-70 % (Tallow
  Drift Forge-Lumen 78 %, Glass Verge Thornkin-Lumen 75 %; no measured fix for them); Hard vs Normal 94 / 88 / 88 %;
  Easy as before; pinnacles 1-2 % of army value at game end (gate 40 %); one side alone trained a pinnacle: Normal
  72 %, Hard 69 % (gate 75 %; at one per 40 army supply Normal was 81 %, measured and changed); siege use met for
  every faction; `deep-roster.test.js` (each Hard faction trains every Deep Tier unit where it has work and uses each
  manual ability in 8 games); raid and Full labs pass; the clash gate with the weighted roster (now its method)
  +14 % (gate 15 %), 8 Hard computers +7 %; shots within noise. The Rootmaw lab (`rootlab.mjs`): Drain and Shed
  Thorns decide no fight; a lone Rootmaw loses to Walkers and beats 3 Lancers (4.2's hand numbers assumed kiting).
  The Tech control was renamed "Deep Tier"; the completeness pass below put "(preview)" back, because the clash
  performance gate is not met on a quiet host. Decision 10 evaluated (12.2): the default stays Classic.
- **M7 completeness pass (2026-12-25, `BALANCE.md` 18.1, `TEST_PLAN.md` "M7 completeness pass").** Checked item by
  item against the M7 row and the sections it relies on. Added: the determinism case for the pinnacles (Broadside,
  Field Dock, the capital repair cap, Drain, Shed Thorns, Covering Light, Flare and Seared replay identically with
  integer state, 10.2), a resume case (a Broadside in flight and a Covered unit rebuilt from the log), the Covering
  Light colour in `palette.test.js` (8.4; `casting.js` `COVER_COLOR`). The siege-use gate, read again on seeds 25-48,
  missed for Normal Lumen and Hard Thornkin; three Deep Tier-only computer rules fixed most of it (the first siege
  unit ahead once 2 towers are seen, the tier-3 structure without the bank rule then, and its own placement timer so
  a tower that finds no room no longer holds it back): met on seeds 1-24 for every row, over seeds 1-48 for every row
  but Hard Thornkin (6 of 13, each miss explained). Every other gate re-run on the final code: Classic identical to
  `4068f7b` again, Normal 56 / 49 / 51 %, Hard 42 / 64 / 53 % (2 of 18 cells outside), Hard vs Normal and Easy
  identical, one-sided pinnacle 74 % and 72 %, Full labs as before, 8 Hard computers +9 %. **The clash gate is
  not met on a quiet host** (steady state, 7 runs a set: +16 %; the gate's 3-run reading +21 %; gate 15 %), the same
  as the M6 roster in the same rounds (+15 %), so the label is "Deep Tier (preview)" again (it was renamed in M7). Not built, recorded in `BACKLOG.md`: 7.1's Gloriole scaling with enemy air (the pinnacle already goes
  first whenever wanted) and saving flux for the Gloriole (the least trained pinnacle); a Classic structure whose
  placement keeps failing still holds the others back (Classic must hash as before).
- **M7 review fixes (2026-12-25, `BALANCE.md` 18.2, `TEST_PLAN.md` "M7 review fixes").** Two reviews of `a58b6d7`.
  The Lumen pinnacle was renamed **Gloriole** (it was "Lodestar", a well-known PlanetSide vehicle; id `l_lode` kept;
  13). Computer: self powers count their targets by edge gap as the sim hits them; unit tactics no longer re-order a
  pinnacle that holds a cast (every Flare wind-up was dropped in a fight); a ready Hard Gloriole steps toward a seen
  clump just past Flare's reach (Hard Flare 6 casts in 4 games → 25 in 15, seeds 1-24); a pinnacle, first siege or
  first utility unit that does not fit in supply no longer stops army training; the first utility unit goes ahead of
  the line units once it has work (as the first siege unit); `pickProducer` never picks the Crane Hall. Sim: the
  automatic Shed Thorns waits for the player's queued one; `separate()` skips pairs that cannot touch (17-31 % off
  every clash, every hash identical). Client: a self power's queued cast draws no waypoint line to the map corner; a
  press or tap with no enemy in reach is refused ("No enemy in reach", the cooldown kept); the panel drops the
  description line when trait lines show (the Gloriole card no longer cuts its last line); "Pinnacle (1 at most)" in
  games of 5 or more players; the patrol card line, the Broadside ring ("radius 2 tiles, 4 across"; dashed marker
  for enemy fire, solid for your own) and the structure descriptions (Crane Hall, Bone Pit, Skyloom, Taproot, Lens
  Garden) corrected; a dark rim on the far-zoom air pinnacles; a longer Flare. Tests: four `capitals.test.js` cases,
  the client refusal, self casts through `RoomHub` and `LocalSession`, `deep-roster.test.js` games picked by a written
  rule (`scripts/rosterpick.mjs`), e2e Shed Thorns and refusal steps. Labs: `rootlab.mjs` now fights at the whole
  counts around equal value on varied layouts: Walkers counter the Rootmaw, Lancers only inside a mixed army (4.2
  corrected). Gates: Classic identical to `4068f7b`; Normal 56 / 49 / 52 % (1 cell outside 35-65 %), Hard 42 / 64 /
  53 % (3 of 18 outside 30-70 %), Hard vs Normal 94 / 88 / 87 %, Easy as before; one-sided pinnacle 74 % (Normal and
  Hard); pinnacles 15-25 % of army value over the seats with one alive at the end; siege use over seeds 1-48 met for
  every row but **Hard Thornkin (6 of 16): not met**, recorded in `BACKLOG.md`; 8 Hard computers +11 %. **The clash
  gate is still not met** (+15 % median by its reading, +21 to +31 % with 5 runs; gate 15 %), so the label stays
  "Deep Tier (preview)".
- **H1 done (2026-12-25, hiding and detection; `AUTOMATION.md` 4.2-4.5 and its C1 row, `BALANCE.md` 19,
  `TEST_PLAN.md` "H1 results").** Decision 5 changed (2026-12-22) and is now built: in Deep Tier games a player's
  ranged ground unit of 2 supply or less that is not a worker (Rifleman, Grenadier, Fitter, Spitter, Burrback, Lancer,
  Cantor) **lies low** after 5 s on Hold: hidden until it moves, fires, casts or is hit (splash still hits it; it hides
  again 5 s later). Detection is the same for every faction: contact 3 tiles, main buildings 8, towers 9, the
  support casters' detector auras 8 (**Survey Lamp**, **Scent Fronds**, **True Pitch**: passive abilities with a trait
  line). `src/sim/veil.js` holds the rules (state on units that can hide only, hashed only while set; the scan every 10
  ticks, staggered; `hiddenFrom` at every targeting site, the attack command refused and smart turned into a move).
  Computers never lie low; Normal and Hard (and bases on Defend or Full) answer an ambush with a support caster and a
  tower at the base nearest it, and the computer also moves its rally out of the ambush and walks its army onto the
  spot; Easy never answers. Client: `seenBy` everywhere (render, picking, hover, minimap, range rings, cast aims, the
  director), the faint shimmer with its text on hover and on a touch hold, the dashed reveal ring, own hidden units at
  half strength with an eye mark, card lines, the Hold tooltip and a one-time tip; mouse, keyboard and touch (Hold is
  the existing 44 px button). Gates: Classic identical to `3666fdd` (362 `aimatch --hash` games, 26 Chapter 1 battles,
  `campaignsim odds`); every computer-only Deep Tier hash identical too (Normal and Hard, six maps, seeds 1-4), so
  the 11.2 balance gate's numbers are M7's (`BALANCE.md` 18.2) and the detection auras change nothing in computer
  games; the Lie low lab (`scripts/lielab.mjs`, 72 games: a human-like seat lies low on the lane and at the
  expansion against Easy and Normal) passes 72 of 72 (the computer never loses; Easy never answers; Normal answers 33
  of 36 ambushes, the other 3 games ended first), with the computer winning 67 of 72 against 66 of 72 in the same
  runs without hiding; raid and Full labs as before; the stress clash with 40-90 units per seat on Hold +7 to +9 %
  CPU against the same units on a Hold that never hides (gate 15 %). A completeness pass the same day added the
  Jackrig's anchor check, the Shed Thorns trigger and the heal effects to the sites that respect hiding, a Full-base
  ambush test and the full e2e run (76 steps); every gate above re-run on the final code with the same results
  (`npm test` 938 of 938).
- **H1 review fixes (2026-12-25, `BALANCE.md` 19.1, `TEST_PLAN.md` "H1 review fixes").** Two reviews of `21eb228`.
  Sim: a Heliostat ordered onto a unit that then lies low no longer folds and unfolds forever (`formHits` and the
  deployed attack check hiding; the order ends); `smart` and `rally` filter only enemies lying low (`hiddenTo`: own and
  allied units lying low stay rally targets) and a rally never follows a hidden enemy; units still on the player's
  Hold lie low again after a computer that covered the seat lets go; moving out of hiding is no ambush for the
  computer (only firing, casting or a hit count); the ambush check is skipped in games where nothing was ever
  tracked; the per-tick detector list reads a per-type table. Client: the one-time tip shows on phones (it had a map
  point, which a phone's strip leaves to the Alert dot) and no longer waits for a frame with events; a right click or
  tap on a shimmer attack-moves (a move walked the units into the ambush); an enemy's info card closes when it hides;
  the reveal ring also after a move out; one reveal phrase, the Hold tooltip per selection, the shimmer text naming
  Fitters, Grafters and Cantors, the Scent Fronds text. The Lie low lab now plays each game hiding and control and
  can fail (`--push`, `--army`, `--bait`): 72/72 in each variant, hiding never decides a game. Gates: Classic and
  every computer-only Deep Tier hash identical to `3666fdd`, Chapter 1 and `campaignsim odds` identical, raid and Full
  labs as before, stress with units on Hold +8 % (gate 15 %), shots within noise, `npm test` 942 of 942.
- **M8 under way: Chapter 2 steps C0 and C1 done (2026-12-25; `CHAPTER2.md` 11.6 has the details).** C0: the
  Chapter 1 golden test (committed fixture), additive `setup.js` exports, `createStore(io, chapter)`, the profile's
  Chapter 1 record (`legacy.c1`, written at the decision, before a reset and as a backfill), and 9.2, the M8 row and
  decision 11 rewritten. C1: the engine hooks E1-E10 (`CHAPTER2.md` 11.3), none of which M3, M4 or M7 had built: per-seat
  rosters (player, card, computer, Full governor), `up` III and `res` for Deep Tier seats, kit options `{ hold, hp,
  energy, tag, at }` and pre-build `{ tag, at }`, battle goals and seat-hub references in **`src/sim/goal.js`**, the
  kit-only Sink Governor (`x_governor`, with art and a gallery scene), `noAutoCast`, scripted system casts and form
  switches, tagged units left to the battle by the computer, and the stand-in's `siegeWait` key. One lockstep bump.
  Gates: Classic (362 games), the 26 Chapter 1 battles, `campaignsim odds` and the 288 computer-only Deep Tier games
  byte-identical to `11521ca` (re-run on the final code in the completeness pass and again after the review fixes); raid
  and Full labs as before; `npm test` 986 of 986. Review fixes: the Governor repairs like a capital, goal structures
  are never salvaged, `taggedHp` after the dead are swept, the scripted-cast range edge, wrong-side goal references
  counted, `maxUp` through the setup helpers, only script-named tags left alone by the computer, minimap goal marks by
  shape (`CHAPTER2.md` 11.6).
- **Chapter 2 step C2 done (2026-12-25; `CHAPTER2.md` 11.6).** The headless campaign in `src/campaign/ch2/` (`map`,
  `rules`, `legacy`, `setup`, `store`, placeholder `story`, empty `overrides`) and `scripts/campaignsim2.mjs`:
  `buildBattle` makes every Chapter 2 battle Deep Tier (`setup.tech = 'deep'`, Base Autonomy off) with roster grants,
  research keys, pairs and loans, *Patience*, goals, tags, `at` placements, scripted casts, two enemy seats, allies
  and the one-new-thing throttle; the rules cover every P0 and P1 system of `CHAPTER2.md` 5. No file under `src/sim`
  or of Chapter 1 changed: Classic, the 26 Chapter 1 battles, `campaignsim odds` and the computer-only Deep Tier games
  are byte-identical to `3b1fb2d`. Chapter 2 is not yet visible to players (C4). The completeness pass made every
  Easy enemy seat Classic (`tier 1`, `casts 0`, `noAutoCast`, as decision 12 and `CHAPTER2.md` 6.5 say) and left
  three questions for the lead (`CHAPTER2.md` 12.3: when a finale may be fought, teaching at the finales, a cut-point
  sentence). The review fixes built the recommended answers to the first and third (Act III waits for the end of turn
  8) and part of the second, and fixed retaken systems, Plumb Station's Rotted on every level, Easy's placed units,
  enemy research in the rosters, the Beacon's and the Governors' placements, and seat names and colours; the gates
  stay byte-identical.
- **Chapter 2 step C3 done (2026-12-26; `CHAPTER2.md` 11.6).** Chapter 2's text (`src/campaign/ch2/story.js`:
  briefings, radio, beats with legacy variants, debriefs, reports, the Hearing, endings, epilogues, the recap and the
  canon picker), its tips (`ch2/tips.js`: 9.3's eight and one per battle tag), the director's `met`, `goalLeft`,
  `goalTime`, `tagHp` and `tagLost` triggers, the battle shell's per-chapter speakers, banks and tips
  (`src/campaign/shell.js`, four new portraits), `createTutorial(table)` with Kettle Yard's table unchanged and the
  Proving's table with its Brace cast step (mouse and the touch two-step cast of 8.3), one strategic idea per turn in
  the reports, and `CHAPTER2.md` 12.3 #37 (b) (no finale with more than one leftover tag). No file under `src/sim`
  changed; Classic, the 26 Chapter 1 battles, `campaignsim odds` and the computer-only Deep Tier games are
  byte-identical to `a7a9347`. Chapter 2 stays invisible to players until C4. After its two reviews (2026-12-26):
  the Proving says its Brace cast is a drill (Spitters do not blast) and waits for a weld, briefings name only the
  set pieces the enemy really fields, Seared and drain lines speak to a Forge commander, `met` and the marker tip
  count only what the commander can see, a saved Proving never resumes as Kettle Yard (`CHAPTER2.md` 11.6, "Review
  fixes").
- **Chapter 2 step C4 done (2026-12-26; `CHAPTER2.md` 11.6).** Chapter 2's client: the chapter select (Chapter 2
  "Coming soon" for players until the release switch `src/client/release.js` opens it after C7; `#debug&ch2` opens it
  for tests and reviewers), the drill prompt, two-chapter Continue, the recap and canon picker, the wheel
  (`starmap2.js`) with its chips, Voices row and sheets, the Hearing, the Proving's own save, the battle's goal line
  and bar, guard or target on the info card, roster locks naming the unit, last-seen goal units on the minimap, and
  Chapter 2 as a lazy esbuild chunk (80 KB gzip on demand; a Chapter 1 player's download fell from 356 to 327 KB).
  No file under `src/sim` or `src/client/session.js` changed (sim version `fc5aa060c055`): Classic, the 26 Chapter 1
  battles and `campaignsim odds` byte-identical to `67dec15`. The vertical-slice review of Act I by touch at 360 px
  fixed six must-fix points and left one pacing point for C7. **C4 review fixes (2026-12-26):** the enemy phase says
  what each strike did (a beaten strike read as a hit), goal targets and guards carry a mark on the battlefield, the
  Proving's drill restart no longer undoes Save and exit, an unreadable Chapter 2 save no longer holds Continue,
  roster-locked research shows the lock, labels clear strike arrows, *Patience* and the Detachment are named (the
  Detachment after its introduction), chip notes wrap over the map, the wheel slides above a phone's sheet, clearer
  words (`CHAPTER2.md` 11.6); `npm test` 1,121 of 1,121, the full e2e 88 of 88 steps passed, `tools/check.sh` green (rift 1,121, the other suites all pass).
- **Chapter 2 steps C5 and C6 done (2026-12-26; `CHAPTER2.md` 11.6).** C5: the campaign-only finale map `crown`
  *The Blind Crown* (128x128, four mirrored starts, the Sink's walled plaza with four gates; `campaign: true` keeps it
  out of every menu and online room, `mapInfo` serves the campaign; procedural basalt theme, `npm run shots crown
  crown-far crown-live governor@crown`), both Governors on the Sink, start tables for the 8-start maps, the Governor's
  art reviewed against `crown` (violet sight-glasses), site icons in the wide-screen operations list. C6: Strand's
  Detachment as a token you march, rest, use to take or raid, that moves with a battle it joined and falls back in
  the enemy phase; its orders on the Orders sheet and a system's card with printed results; request cards with terms
  and Go to; the target card's Why? list; three C4 notes fixed, two left in `BACKLOG.md` with reasons. Adding the map
  changed the sim version (`9e4bee86aeb5`); Classic Normal, Hard, Easy vs Hard and 8-seat `aimatch --hash`, the 26
  Chapter 1 battles, `campaignsim odds` and the computer-only Deep Tier hashes are byte-identical to `391c14c`.
  `campaignsim2`: scenarioSkipped 0, every policy finishes; The Last Draw's enemy first attack moved to 9:00 for the
  new map, Storm the Crown now too easy (a C7 row) (`BALANCE.md` 24). `npm test` 1,138 of 1,138, the full e2e 90 of
  90 steps passed, `tools/check.sh` green. Chapter 2 stays behind the release switch. Completeness pass: Hard or
  Desperate Detachment targets shown disabled with their reason, the "Take and Raid open" line, a joined defence moves
  the token; `npm test` 1,140 of 1,140, `tools/check.sh` green, hashes re-checked identical (`CHAPTER2.md` 11.6).
  Review fixes: Take and Raid stay within the token's reach and off a request's system, Join needs a free allied
  start (The Last Draw has none), a Take prints its trust cost, the finales start with the Sink's plaza explored,
  `aimatch` on `crown` fixed; `npm test` 1,143 of 1,143, e2e the full run 90 of 90 steps passed (12 min; the 88 older steps unchanged), `tools/check.sh` green (rift 1,143; the other suites 34, 34, 176 and 3), hashes identical.
- **Chapter 2 step C7 done (2026-12-26; `CHAPTER2.md` 8.4 and 11.6, `BALANCE.md` 25): the tuning.** Deep Tier
  numbers frozen (no `data.js` or `src/sim/` change; sim version `9e4bee86aeb5`, every recorded hash as at `b241b49`).
  `campaignsim2` gained `odds` (45 rows x 3 levels, each level's stand-in), a kit-keyed cache, `--emit`, `--doc`
  (`LEVEL_DOC2`), `tune` and `fit`; four passes moved only Chapter 2 data (`DIFFICULTY` Standard and `hardFrom`, `TUNE2`
  per battle and level, the refitted `STRENGTH`/`THREAT` with the enemy's research, five overrides). Marks within one
  band 133 of 135 (99 %); 8.2's targets Easy 28 of 28, Standard 20 of 28, Hard 22 of 28 (after the completeness pass);
  every policy finishes played and forced on every level. Act I pacing spread (Strand from turn 5), Join cleared when a
  host takes the last start. `npm test` 1,149 of 1,149, `tools/check.sh` green, e2e Chapter 2 steps 15 of 15.
  **C7 review fixes (2026-12-26; `BALANCE.md` 26):** The Last Draw's computers no longer stall (`maxWorkers` ≥ 10);
  allies support rather than carry, so no finale (and nothing on Standard or Hard) is won by a commander who gives no
  orders (`odds --passive`, a gate in the tests); overrides are deltas keyed without the card's toggles; the Hungry
  Walk gives you a squad at the brood; both finales move by door; the odds cache checks the sim and stand-in version and
  `LEVEL_DOC2` pins each kit. Marks within one band 135 of 135, the same band 108; 8.2's targets Easy 33 of 33,
  Standard 24 of 28, Hard 28 of 28. `npm test` 1,156 of 1,156. Chapter 2 stays behind the release switch (C8).
- **Chapter 2 step C8 done (2026-12-26; `CHAPTER2.md` 11.6 and 12.3 #39-#45, `BALANCE.md` 27, `CAMPAIGN2.md`):
  polish, docs and the release.** `CHAPTER2_OPEN` is true: the Chapter 2 card opens it for everyone, still as a lazy
  chunk. No `data.js`, `src/sim/` or `session.js` change (sim version `9e4bee86aeb5`); Classic and Deep Tier
  `aimatch --hash`, the 26 Chapter 1 battles, `campaignsim odds` and the golden test byte-identical to `5d7cb09`.
  The Charter road's Breaking needs proof 3 on Standard and Hard (4 on Easy), so `charter_breaking` reaches it on every
  level; the Workshop promise is measured from the first turn with a choice (met); *Patience*'s card states her
  measured loss chance; Chalk Sound at one relay on Standard is on target (the computer's production share, an
  override for its marks; Standard 25 of 28); Hard's 10-11 turns and Easy's two passive wins accepted. `crown`'s pools
  are green flux, the enemy phase draws a burst per step, the sheets use wide screens (desktop sheet up to 520 px, an
  upright tablet's sheet under a full-width wheel, choices side by side). How to play has a Chapter 2 section; the
  e2e plays Chapter 2 by touch from the home screen card on phones and iPads. After the completeness pass (an empty
  drill box on the Chapter 2 menu fixed, a `campaign2-reach` test added): `npm test` 1,160 of 1,160, `tools/check.sh`
  green, full e2e 94 of 94.
- **Chapter 2 C8 review fixes (2026-12-26; `CHAPTER2.md` 11.6, `BALANCE.md` 27, `BACKLOG.md`).** The Breaking's
  Charter-road gate reads the lowest level fought and the level is fixed once the ending is due (an Easy player could
  switch to Standard after the finale); Chalk Sound's marks correction is a tune-row `marks` for every kit (an override
  on one kit made upgrades read harder; a policy kit measured as row `chalk1_w`, and a test that an upgrade never raises
  the marks outside the C7 finale overrides); enemy-phase bursts by outcome and a "Meanwhile" caption for your own
  news; honest words on the Workshop pair, *Patience* ("shot down", the pool said as such, rows under 40 games folded),
  early Recon, the Campaign screen and the Chapter 2 card; the Cores chip opens the Workshop; How to play covers
  Recon, Fortify, darking, the throttle and the campaign words; the touch e2e resumes a saved battle after a reload.
  Policies (forced and played, every level) identical to C8; every recorded hash byte-identical to `5d7cb09`.
- **The Deep Tier plan is complete**, Chapter 2 of the campaign included (`docs/CHAPTER2.md`, which replaced M8;
  released in C8). Optional later work stays in the last row of the table and `BACKLOG.md`.

**Tooling added in M0-M7:** `aimatch --hash`; the `aimatch` caster, utility, siege, siege-use and pinnacle tables;
`stress.mjs --casters`, `--utility`, `--siege`, `--pinn` and `--warmup`; `siegelab.mjs` (open, line, helio, dodge); `rootlab.mjs`; `rosterpick.mjs`; `aimatch --set` for `ABILITIES.x.y=`, `UPGRADES.x.y=` and
`ZONES.x.y=`; `aimatch -v` prints casts per player, affordable casts per caster and units by type at minutes 8, 12
and 16; `scripts/stress.mjs`; `npm run shots` gallery scenes for the new units, markers, zones and statuses, and a
capital next to structures (scale check).

---

## 12. Risks and decisions

### 12.1 Risks

1. **Scope.** 12 units, 2 forms, 3 structures, 12 abilities and 12 research items is roughly the size of the campaign.
   Mitigation: each milestone ships alone and has its own gate; M0-M2 add no content, M3 adds no units.
2. **Balance churn.** A tool aimed at a losing matchup may also widen a winning one. Mitigation: each tool is built
   to help little in the winner's other matchup (5.3), and the gate forbids winning totals from growing.
3. **AI games may rarely reach tier 3** (Normal games end at 10-14 min, and tier 3 needs a second base). Mitigation:
   the adoption gate per map size; adjust the AI's tier timing before touching costs.
4. **Abilities favour skilled people.** Balance is measured with the AI. Hard approximates aimed casting and dodging
   with human-like limits, but play between people may differ. BALANCE.md already notes this for kiting.
5. **Hard Thornkin** could hide or distort every Hard gate until M2 landed. **Done (M2):** 48 % against Hard Forge
   and 51 % against Hard Lumen (`BALANCE.md` 9).
6. **Card readability on phones.** At most 7 buttons on a unit card and 9 on a build page; passives live in the entity
   card. Mitigation: e2e on phone layouts.
7. **Render cost** of new looks after each zoom step on the no-GPU host. Mitigation: the shots gate and idle-time
   warming.
8. **Names** may still collide with rosters the checks missed (decision 8 and section 13).
9. **Balance-run time:** several hours per full gate on the shared host, 2-4 runs per milestone.

### 12.2 Decisions needed before implementation starts

**Decisions taken (2026-12-22).** The user accepted the recommended option of every decision below. Two notes came
with it: Chapter 1 (today's campaign) stays Classic with its tuned numbers, and **milestone M8 (campaign pass) is
replaced by a new "Chapter 2" campaign** on a new star map that continues the story and uses Deep Tier, designed
separately in `docs/CHAPTER2.md` and built after M7. Easy always plays Classic, and Deep Tier is a lobby and skirmish
setting.

Each has a recommended option. M0 can start before any of them is answered; decisions 1-4 and 8 are needed before M3.

| # | Decision | Options | Recommended |
|---|---|---|---|
| 1 | **Scope and shape** | (a) the Deep Tier plan as written, behind a Classic / Deep Tier setting; (b) a smaller upgrade (tier 3 and research only); (c) replace Classic outright | **(a).** Classic stays available and byte-identical, which also protects the campaign and every recorded test |
| 2 | **Order of work** | (a) by system across all three factions (M3-M7 as planned); (b) Forge first (all four units), then the others | **(a).** Balance is measured by faction pairs, so a Forge-only Deep Tier cannot pass its gates. Forge still gets campaign priority in M8 (now Chapter 2, `CHAPTER2.md` 6) |
| 3 | **Forge pinnacle** | (a) the flying Dockbarge, trained at the Crane Hall; (b) a ground crane walker at radius 0.75 (cheap); (c) a bigger ground unit (needs a clearance grid in the pather, M-L) | **(a).** Cheapest in the engine, the clearest Forge identity, and a different shape from the Rootmaw (ground) and the Gloriole (air, Lumen) |
| 4 | **Pinnacle limit** | (a) 2 per type per player, 1 in games with 5+ players; (b) 2 everywhere; (c) 1 everywhere; (d) none | **(a).** It protects 8-player readability and performance without making each capital a single point of failure in 1v1 |
| 5 | **Cloak and detection** | (a) leave out; (b) add later as positional concealment (12.3) | **(a)** for this upgrade; revisit after M7. The approved automation design (`AUTOMATION.md` 4) keeps this and plans "Lie low" hiding with detection for every faction for after M7, in place of the single hider of 12.3. **Built (H1, 2026-12-25):** Lie low on Hold, contact / main building / tower / caster detection, the computer's answer to an ambush; the timed reveal stays design-only |
| 6 | **Transports** | (a) leave out; (b) a recall beacon later; (c) a real transport | **(a)**, with (b) as the likely later answer |
| 7 | **Weapons/Armor III** | (a) keep; (b) only behaviour research at tier 3 | **(a).** Players expect it; it is the cheapest late-game sink |
| 8 | **Renaming existing units with name collisions** | (a) rename the Ravager in M4 (when the Grafter's sap spell arrives) and review the rest separately; (b) rename all collisions (Ravager, Lancer, Obelisk, Warden, Wasp Spire, Spawning Den, Archive, Prism) in one release; (c) rename nothing | **Done (2026-12-22), before M0:** the Ravager (a StarCraft II swarm unit name on our swarm faction) is now the **Thrasher**. Its internal id `t_ravager` is unchanged, so saves and recorded numbers keep working. The other names are common words in other uses; review them in a separate pass |
| 9 | **Friendly fire** | (a) off everywhere; (b) on for Broadside | **(a).** Simpler for touch, the AI and readability |
| 10 | **Default lobby setting after M7** | (a) Deep Tier for new skirmish and online games, Classic one click away; (b) keep Classic as default | **(a)**, only if the M7 gates pass |
| 11 | **Campaign timing** | (a) skirmish and online first, campaign pass (M8) later; (b) hold everything for the campaign | **(a)**. Rewritten in Chapter 2's C0: M8 is the remaining engine hooks (E1-E10) plus Chapter 2 (`CHAPTER2.md`), after M7; Chapter 1 stays Classic, gets no migration, and keeps its tuned numbers (9.2) |
| 12 | **Easy AI** | (a) always Classic; (b) Easy builds casters too | **(a).** Easy is for learning the basics |
| 13 | **Online deploys** | (a) accept that each milestone deploy (M1-M7, then Chapter 2's) ends running online games once; (b) only ship at quiet hours | **(a)**, announced in the changelog; M0 ends none |
| 14 | **Hard AI fairness** | (a) dodge and cast only with human-like information and reaction (7.2); (b) Hard dodges everything it can | **(a).** Otherwise Breaker, Sower and Broadside almost never land against Hard |
| 15 | **Repair limits** | (a) capitals repaired at 5 hp/s per Engineer, at most 2; shelled structures Shaken for 5 s; (b) no special rule | **(a).** Without it Engineers cancel siege and capitals (3.11, 5.4) |

**Decision 10 evaluated again after the M7 review (2026-12-25; not switched).** Two gates do not pass on the final
code (`BALANCE.md` 18.2): the forced-clash performance gate (the gate's reading +15 % median, at the line, and +21
to +31 % with 5 runs or +17 to +28 % over 600 ticks; gate 15 %), even after `separate()` became 17-31 % faster for
both rule sets, and the siege-use gate for Hard Thornkin read over seeds 1-48 (6 of 16; every other row met).
Recommendation unchanged: **keep Classic as the default and the "(preview)" label until both are met, then switch as
its own small change** (the reasons below still hold). The first evaluation follows.

**Decision 10 evaluated after M7 (2026-12-25; not switched).** Every M7 gate but one passes on the final code
(`BALANCE.md` 18, 18.1): the forced-clash performance gate measures +16 % at steady state and +21 % by its 3-run
method on a quiet host (gate 15 %; the M6 roster +15 % in the same rounds, so the pinnacles add about 1 %; +14 % on the
loaded host of the first M7 reading). So the "(preview)" label stays and option (a) waits for that gate.
**Recommendation once it is met: switch, but as its own small change after the M7 deploy, not inside it**, together with the
backlog's lobby item (computer rows default to Normal when Deep Tier is chosen, since Easy plays Classic), and keep
Classic one click away. Reasons for: Deep Tier is now the whole planned game (every faction has its casters, utility,
siege and pinnacle units), its balance gates are as good as Classic's or better (Normal 2 cells outside 35-65 %
against Classic's 3; Hard 2 of 18 outside 30-70 % against Classic's 12), and the clash and 8-player performance gates
hold except the clash gate. Reasons to wait a little: the clash gate is at or just over its line (+14 to +21 %
depending on host load and method, gate 15 %) on a host with no GPU; Chapter 1 and the tutorial teach Classic, so a new player who goes from the campaign to a skirmish meets units
nobody has introduced (Chapter 2 introduces them); and switching the default changes what every returning player's
next game is, which is better announced on its own than mixed into a content deploy. The default was **not**
switched in M7; the user decides.

### 12.3 Sketch for later: positional concealment (if decision 5 says yes)

**Superseded by `AUTOMATION.md` 4** (approved 2026-12-22, decisions 15-17 there): "Lie low" hiding for existing
units plus a way of detecting for every faction, built together in automation phase C1 after M7, and only if
decision 5 here changes. The detection design, recorded here so the Deep Tier units keep room for it:

- **Who hides ("Lie low"):** any ranged ground unit (weapon range 4 tiles or more) of 2 supply or less that is not a
  worker, in Deep Tier games only, after 5 s on Hold without moving, firing, casting or being hit; any of those
  reveals it for 5 s. Splash still hits it. Never in Classic, the tutorial or Chapter 1; Easy never uses it, and
  Normal and Hard do not lie low in the first version.
- **Detection, the same four layers for every faction** (tile circles, the fog formula, no line of sight):
  contact (anything you own reveals hidden enemies within 3 tiles), main buildings (8 tiles), towers (9 tiles), and
  a passive aura on the support caster with no button (8 tiles: the Fitter's Survey Lamp, the Grafter's Scent
  Fronds, the Cantor's True Pitch; trait lines on the entity card, 8.1). So the M4 casters carry a reserved trait
  line, and their card gains no button for it.
- **Timed reveal** (Starshell, Pollen Burst, Clear Chord on the tower card, slot 0, key Q): designed, not built,
  unless a hider that stays hidden while firing is ever approved.
- **Sim:** `veil`, `stillSince`, `seen` (a bit per team), `unveilUntil` only on units that can hide, hashed only when
  set; targeting checks in `canHit`, `towerFire`, `acquire`, command validation and the AI scans; the client uses one
  `seenBy(e, team)` helper. AI: Normal and Hard answer an unseen attacker with a caster and a tower (`AUTOMATION.md`
  4.5).

The sketch below is the earlier single-unit idea, kept for reference.

- Put it on a **new Forge or neutral unit**, not on Thornkin or Lumen (the template risk).
- Hidden only while still and not firing; revealed for 6 s after moving, firing or taking damage.
- Every tower detects within its range; one on-demand reveal per faction (a cooldown on a structure).
- The sim decides targetability with a per-entity team bitmask; render, picking, minimap and card use one shared
  `seenBy()` helper. Enemies with vision see a faint shimmer.
- The AI builds and escorts detection when it meets hidden units, or concealment beats Easy and Normal outright.
- The campaign teaches it as a threat first.

---

## 13. Originality statement

Rift Command is an original game. Other RTS games were used only as a reference for genre depth and design
principles. Generic genre mechanics (energy, cooldowns, auras, deploy modes, artillery, slows, anti-heal, capitals,
research) are used only as mechanics. No unit uses a name, ability name, faction, story, art or recognisable
role-plus-signature combination from a commercial game. Every unit comes from this game's own fiction: the Forge are a
drill corps of welders, cranes, pump rigs and repair docks; the Thornkin are a living thorn, root and seed swarm that
drinks flux, answering to Old Marrow; the Lumen are crystal minds who work through resonance and focused light.

Self-check used for every unit: (1) describe it in one sentence; if a genre fan would say "that's the ___ from ___",
redesign; (2) it comes from its faction's fiction; (3) its silhouette differs from well-known units with the same role;
(4) its name is a common English word or a coined compound not tied to one game's unit.

**Name checks (revision 2).** Web searches on 2026-12-22 found no unit of these names in StarCraft I/II, Warcraft III,
Stormgate, Command & Conquer, Age of Empires, Supreme Commander, Beyond All Reason or Zero-K: Fitter, Outrigger (now Jackrig, M5 completeness pass),
Breaker, Dockbarge, Grafter, Burrback, Sower, Rootmaw, Cantor, Carillon, Heliostat, Gloriole, Crane Hall, Taproot,
Lens Garden. The searches were shallow (combined queries); a final check per name is part of M3-M7 (M3's review, below).
Names dropped in revision 2 because of real collisions: "Observatory" (a Brood War Protoss tech building), "Machine Works" (next to
Brood War's Machine Shop add-on, which unlocked siege at the Factory), "Ironclad" (a Halo Wars 2 unit that absorbs
damage for allies, and an Empire Earth III ship), "Gantry" (Supreme Commander 2's experimental factories, considered
as a replacement and rejected), "Quillhound" (not a name collision, but its kit was StarCraft's Hydralisk), "Corrosive
Bloom" (next to StarCraft II's Ravager and Corrosive Bile), "Shelter" (renamed Covering Light, also to avoid the
existing `shelterOf()`). Existing names that collide are decision 8; the search also found that Stormgate's Celestial
faction has a unit called Prism, the name of Lumen's supply structure.

**M3 review (2026-12-23).** The three structures and Long Barrels, Wing Membranes, Bark Hide, Resonant Shields and
Skysail Facets read as no commercial game's unit or ability renamed. Two names go to the separate naming pass of
decision 8: **Afterburners** (an industrial faction's air-unit speed research, like StarCraft II's "Ignite
Afterburners" for the Medivac; a common word, so it passes rule 4; "Thrust Vanes" would avoid the echo) and
**Carapace III** (Thornkin's armour research, Carapace I-II before M3; "Carapace 1-3" on a swarm faction matches
StarCraft's swarm armour research).

**M6 name check (2026-12-24).** One web search per new name, each against well-known RTS and strategy games:
**Breaker**, **Sower** and **Heliostat** (units), **Fast Fuses**, **Deep Roots** and **Swift Unfolding** (research),
**Drill Shells**, **Seed Pods** and **Mirror Beam** (trait lines), **Brambles** (the Sower's zone) and **Shaken** (the
status). No well-known game has a unit or ability of these names; the only hit for Heliostat is a small game-jam
title on itch.io (not a unit). Near misses checked and kept: Tempest Rising has "drill pods" (a different unit and
effect), Command & Conquer: Generals has a mirror-satellite Particle Cannon (a superweapon, not a unit's beam);
brambles and "shaken" are common words used by many games for unrelated things. No rename. *M6 completeness pass
(2026-12-24):* a second search found the **Siege Breakers**, a mercenary siege-tank squad in StarCraft II's Wings of
Liberty campaign (a tank variant that sieges into rapid cannon fire). A near miss, not a collision: a different name
(the plain word "Breaker" is common to many games) on a different unit (no tank, no siege mode, no direct fire; a
wheeled mortar with a dead zone whose shells land late). Kept, and listed for the separate naming pass of decision 8
with Afterburners and Carapace III.

| Unit | One sentence | Why it is not a copy |
|---|---|---|
| **Fitter** | An infantry welder that mends machines on its own and bolts an area of allies into braced plate that halves blasts, at a speed cost | It heals machines only, on a cooldown, not people from energy, so it is not a medic. Blast-halving plate at a speed cost, cast by a crane-armed welder, is not a known kit |
| **Jackrig** | A crane tractor that bolts its outrigger legs down into a ground-blind flak battery when flyers come | Not an air-to-ground transformer, not a walker that swaps anti-air ammo, not a siege tank: anchoring gives up all ground fire to gain anti-air. The crane rig is Forge's pump-lifting industry |
| **Breaker** | A slow wheeled mortar carriage whose drill-charge shells land after a visible flight; strong against structures, weak against moving units, with a dead zone and no deploy | Deliberately not a tracked tank that sieges into long-range splash against armies. Generic artillery on a squat four-wheeled carriage with a shell rack (M6 art), from Forge mining charges |
| **Dockbarge** | A flying repair-dock barge, built at a crane hall, that mends the machines below it, shoots ground only and calls one marked barrage | No teleport, no single big cannon shot, no launched or dropped units, not a zeppelin bomber, not built at the air producer. Its identity is the repair gantry, from the Long Haul fiction |
| **Grafter** | A gardener-beast whose aura speeds regeneration and whose rotting sap softens armour and spoils repairs in an area | No root net, mind control, burrowing, pull, blinding cloud, larva injection or ground carpet. Armour-and-repair rot plus a regeneration aura is not a known kit |
| **Burrback** | A quick burr-covered beast whose low-damage burrs stick and slow ground and air targets so the swarm can catch them | Not a spine-throwing serpent and not the swarm's ranged damage core (that stays the Spitter); no range upgrade, no burrow, no blink. Seed burrs come from the root-and-seed fiction |
| **Sower** | A siege beast that flings seed pods which grow into thorn brambles that ignore armour and grind structures | A lingering, growing zone from a siege unit's own attack, not a delayed single burst, a burrowed spine line, or spawned minions |
| **Rootmaw** | A slow root-knot capital with short draining tendrils and a crowd-triggered ring of thorns | Not a tusked melee cleaver and not a charger (it is slower than every enemy line unit); it spawns nothing and is ground-bound. Drain plus shed thorns in a root body tied to Old Marrow |
| **Cantor** | A crystal singer that re-tunes allied shields on its own and casts a tone that stops regeneration in an area | No damage storm, no draining enemy energy, no merging into a bigger being, no barriers or illusions. Its automatic shield top-up is a walking caster ability, not a structure; the bell-headed singer comes from the Accord's chime fiction |
| **Carillon** | A walking cluster of crystal bells that rings, striking every small enemy close to it | Not a merged energy being, not a tall walker with sweeping beams, not a flame unit. A self-centred ring from bells matches the Resonator and Chime Deep names |
| **Heliostat** | A crystal walker that unfolds into a mirror field and focuses a long single-target beam on structures | Single target, no splash, no chaining or splitting beams, no damage ramp, ground-bound and not a capital |
| **Gloriole** | A floating crystal star that, while it holds still, takes part of the damage dealt to its escort into its own shields, and flares to burn small enemies around it | No cloak field, no recall, no time stop, no launched fighters, no long-range siege. Cover works only while settled and comes from the Accord's "light that shelters" fiction. Its shape is a many-pointed star, not a disc |
| Crane Hall, Taproot, Lens Garden | Tier-3 structures | Plain words and compounds; no known building of these names in the reference games |

Ability names (Weld, Brace, Broadside, Field Dock, Sapflow, Rotsap, Burrs, Shed Thorns, Drain, Refrain, Shatter
Tone, Ring, Covering Light, Flare) are plain descriptive words. None of the ability names on the genre study's
do-not-copy list appears. The M4 review renamed the Grafter's aura from Quickening, the name of a well-known Final
Fantasy XII system, to Sapflow (internal id `quicken` unchanged); it found no other collision among the M4 names, and
Brace, the closest to a known damage-reduction area, works differently (a timed status that halves blast damage only
and slows).

**M5 review (2026-12-24).** The names built in M5 are Outrigger (now Jackrig, below), Burrback, Carillon (units), Anchor and Pack (the
switch's two verbs), Self-anchoring, Burrs and Ring (passives), Quick Anchors and Clinging Burrs (research). The
web search tool was unavailable for this pass (usage limit), so the check is from knowledge only and the per-name
search of revision 2 stands: none of them is a unit, ability or research name in the reference games above. The
nearest echoes are generic: deploy/undeploy modes and a slowing attack are genre mechanics (13, first paragraph), and
the Jackrig is deliberately the opposite of a siege mode (anchoring gives up all ground fire for anti-air only).
"Clinging Burrs" is a plain description, not a known upgrade name. No rename needed; a web check per name stays on
the list for the M7 review (`BACKLOG.md`).

**M7 name check (2026-12-25).** One web search per new name, against well-known RTS and strategy games:
**Dockbarge**, **Rootmaw** and **Gloriole** (units), **Broadside**, **Field Dock**, **Shed Thorns**, **Drain**,
**Covering Light** and **Flare** (abilities). No game has a unit called Dockbarge or Rootmaw (the nearest hits are
unrelated titles: Rootmare, Rootbound, DeadRoot); the Lumen pinnacle was then called "Lodestar", found only as the
title of a 2022 space adventure game and a common word, not a unit of any RTS (but see the M7 review below: the
check was too narrow). No game ability is called Field Dock, Shed Thorns or Covering Light. "Broadside" is a
plain naval word used widely (Bloons TD 6's "Full Broadside" tower upgrade, Warhammer 40,000's Broadside battlesuit,
board wargames' broadside ratings), never for an aimed area power with a visible marker on a flying repair barge;
Drain and Flare are plain words. The kits stay this game's own: a repair barge whose shells show a dodgeable marker,
a rooted beast whose healing stops when Seared, a star that shares its escort's damage only while it holds still
(13). No rename.

**M7 review (2026-12-25): one collision, renamed.** The gameplay review searched beyond RTS games, as the rule asks
(well-known games, not only strategy games): **"Lodestar" is a named vehicle of PlanetSide**, a huge box-shaped
transport aircraft that repairs and rearms the vehicles near it when it has landed. Following the M5 precedent
(Outrigger), the Lumen pinnacle is renamed **Gloriole** (a halo of light round a figure: its Covering Light), with
the internal id `l_lode` kept as `t_ravager` and `f_outrig` were. Searches for "Gloriole" as a unit, vehicle or
character in well-known games (strategy, shooters, RPGs) found none. The review also noted that PlanetSide's vehicle
is close to the **Dockbarge**'s idea (a big flying box that repairs machines). The Dockbarge stays: it repairs in
flight, never landed, and only Forge machines below it (an aura, not a station); it carries nothing; and its other
half is Broadside, an aimed area power with a marker units can walk out of, which that vehicle has no counterpart
for. The look (a rotor barge with a crane gantry and a gun deck) and the name are this game's own.

**M5 completeness pass (2026-12-24): one collision, renamed.** With the web search available again, one search per
name: **"Outrigger" is a unit of Battle for Wesnoth** (a naval raider of its mainline unit tree; a different role, but
the same unit name in a well-known game), so the Forge utility unit is renamed **Jackrig** (the screw jacks its legs
stand on, and a rig; no game, unit or product of that name found), internal ids `f_outrig` and `f_outrig_d` kept, as
the Thrasher kept `t_ravager`. The fiction keeps its "outrigger legs" (the crane term). Burrback, Carillon, Quick
Anchors and Clinging Burrs: no game, unit or upgrade of these names found. Anchor, Pack, Self-anchoring, Burrs and
Ring are plain words for what they do.

**M5 review (2026-12-24): rename confirmed.** The gameplay review searched again: units.wesnoth.org lists
"Outrigger" as a level 2 orcish naval unit of mainline Battle for Wesnoth, so the rename stands; "Jackrig" found no
game unit, and "Carillon" no strategy-game unit (only a browser toy and a board-game listing of that name, neither a
unit). The kits read as this game's own (an anchor mode that gives up all ground fire for anti-air only, an on-hit
slow where the strongest wins, a melee-triggered ring nova with a two-step falloff). The review's art changes (a
husk-bodied Burrback, bigger Carillon bells, a drum that turns on planted legs) keep the looks original. The plan was
accepted with the name "Outrigger"; the user is told of the Jackrig rename in the M5 hand-off.

---

## Appendix A. Review log (revision 2)

Outcomes: **done** (applied as suggested), **changed** (applied in another form, reason given), **rejected** (reason
given).

### A.1 Originality, player experience and balance review

| # | Finding | Outcome |
|---|---|---|
| 1 | Quillhound is the Hydralisk kit | **changed.** Replaced by the Burrback: low damage, short range (4.5), slow as its whole identity, no range research; the Spitter stays the ranged core. It still hits air (the critic's option b removed air), because slowing flyers into Spitters is its main job and with 7 dps it is not an anti-air core |
| 2 | "Corrosive Bloom" next to "Ravager" | **done.** Renamed Rotsap; the Ravager is now the Thrasher (decision 8, done before M0) |
| 3 | "Observatory", "Machine Works" | **done.** Lens Garden and Crane Hall |
| 4 | Two cards break the 9-slot rule | **done.** Passives moved to the entity card (unit cards at most 7); Advanced build page in Deep Tier; card-slots test extended |
| 5 | Engineer repair on the capital and tower lines | **done.** Capital repair cap (5 hp/s, at most 2 Engineers) and Shaken from siege weapons; turtle numbers re-stated with repair |
| 6 | Hard cast gate not achievable | **done.** Gate is a share of affordable casts |
| 7 | Rootmaw counters need kiting the speeds do not allow | **done.** Speed 2.0, drain 30 %, hp 1100; hand numbers re-done; M7 lab |
| 8 | Brace widens Forge > Thornkin | **done.** Brace halves blast damage instead of adding armour |
| 9 | Tools widen winning matchups | **done, one part changed.** Gate forbids winning totals growing; Long Barrels +0.5; Broadside 40 to units; Thick Sap replaced by Bark Hide; Seared no longer stops repair or Weld; Quillhound gone. Changed: the Dockbarge still cannot hit air (two weapons are out of scope, 3.13); Forge's answer to the Gloriole is Jackrigs under the Field Dock. Resonant Shields kept, left to the gate |
| 10 | Thornkin has no anti-sustain | **done.** Rotted halves repair, Weld, Mend and Field Dock |
| 11 | Air capitals and area powers wipe worker lines | **done.** Workers take half from new area sources, no light bonus on workers, worker alert |
| 12 | Hard dodging and casting superhuman | **done.** Vision limit, 12-tick reaction on the AI cadence, half cap, no status-spell dodging, casts only at seen points, dodge-rate lab |
| 13 | Fitter close to the Brood War Medic | **done.** Weld: mech only, on a cooldown |
| 14 | Reserve rule makes healing invisible | **done.** Reserve rule removed; automatic abilities use cooldowns, no energy |
| 15 | Ironclad fills the Battlecruiser slot; name used | **done.** Renamed Dockbarge (Gantry rejected: Supreme Commander 2); trained at the Crane Hall; the ground option stays decision 3 |
| 16 | Gloriole close to the Mothership; hand-over undefined | **done.** Cover only while settled; limit is a shared pinnacle rule; hand-over defined |
| 17 | Jackrig self-anchoring traps players | **done.** Anchors only with air near and no ground threat; packs against ground; Hold freezes the form |
| 18 | Carillon dead weight | **done.** Trigger 2.5, ring 3 with full damage within 1.5; niche accepted and its adoption gated |
| 19 | "Breaker needs a spotter" is wrong | **done.** Spotter fiction dropped; sight ≥ range rule; Spotter Optics replaced by Fast Fuses |
| 20 | Borderline roles (Rootmaw, Carillon, Refrain) | **done** as a note: signatures kept strong; Rootmaw slowed |
| 21 | Name searches shallow | **done.** Re-checked; one more collision found (Gantry); per-name check kept in M3-M7 |
| 22 | Doc inconsistencies | **done.** Broadside is one ring everywhere; Rootmaw fiction now "drinks the life" (hp only). The calculator file is scratch and not part of the plan; its Breaker bonus is superseded by 4.1 |
| 23 | Tier 3 needs a second base | **done.** Stated as design, Normal timing adjusted, adoption gate per map size |
| 24 | Readability with many capitals | **done.** 75 % alpha over ground units; 1 per type on 5+ player maps (decision 4) |
| 25 | Campaign Rootmaw against Easy players | **done.** Scaled by difficulty in 9.2 |
| 26 | Hash per-research levels | **done.** 3.2 and 10.2 |

### A.2 Engineering feasibility review

| # | Finding | Outcome |
|---|---|---|
| 1 | Tech setting needs server changes | **done.** 3.12, 10.1, `rooms.test`, both screens, DESIGN §3 |
| 2 | Classic must be the default when absent | **done.** `game.tech`; campaign untouched until M8 (now Chapter 2); per-seat grants for M8 |
| 3 | `tier: 'classic'` ignored; takeover gets no tune | **done.** Integer `tier` key with range and per-level default; tier derived in `think()` |
| 4 | Weaponless units crash the AI | **done.** Every form armed (token weapon) plus guards and an ai-micro case |
| 5 | Minimum-range units get stuck | **done.** `inMin` in every order kind, step-away for mobile units, tests |
| 6 | Deployed forms pushed, chase, leash | **done.** Hold-like behaviour; order interception; pack-first keeps the queue |
| 7 | Gate fails on today's Classic | **done.** Baseline in M0, relative gates, Hard band 30-70 % |
| 8 | Hard gate at 24 games is noise | **done.** 48 games per cell, 5 of 18 allowed outside |
| 9 | "Byte-identical aimatch" impossible | **done.** `aimatch --hash` in M0 |
| 10 | Hard fix changes the campaign | **done.** M2 measured the Deepbriar rows; the Apex commander plays Hard as before M2 (`fxHard: false`), so Chapter 1 is unchanged (hash test) |
| 11 | AI cannot build tier 3, respect limits, research new keys | **done.** Tech step, `trainBlock`, research fixes (7.1) |
| 12 | AI loops fight self-anchoring | **done.** Loops skip deployed forms; switching needs no orders and no target |
| 13 | Support routing churns flow fields | **done.** Snapped point, re-issue on change, plain move with leash |
| 14 | Melee flag; `F` precomputed | **done.** `close` flag (keeps Classic identical; a 3-tile threshold would have caught the Wasp); `tactics()` reads `e.T` |
| 15 | Smart cast picks the same caster twice | **done.** A pending cast of the same ability makes a unit ineligible; `Object.hasOwn` |
| 16 | Touch cannot reuse `confirmGate` | **done.** New always-on two-step state with tests; right click cancels a cast mode |
| 17 | Delayed hits cannot precompute damage | **done.** Per-victim damage at landing from `type` and `upw`; `ignoreArmor`; `shotOn` mirror |
| 18 | Hash rules miss state | **done.** 10.2 |
| 19 | Range above sight | **done.** Sight rule; Breaker 11, Sower 10; `vision.js` reads `e.T` |
| 20 | `typeFor` cost and placement | **done.** Non-enumerable `e.T`, only research-changeable fields, hud signatures |
| 21 | Performance gates tighter than noise | **done.** Relative, interleaved, CPU time, per-subsystem counters |
| 22 | `data.test` needs more | **done.** Producer exception for forms, radius, bonus keys, upgrade table; `W()` conversions; `sec()` for energy and mode times |
| 23 | Campaign save compatibility | **done.** Version 3 migration, integer tune knobs, `STRENGTH` values |
| 24 | Shelter tie-break; 40 vs 35 % | **done.** Lowest id wins outright; 35 % everywhere |
| 25 | Name clash with `shelterOf()` | **done.** Covering Light, `coverBy` |
| 26 | Dodge delay finer than the AI cadence | **done.** Defined on hit age at the next think |
| 27 | Machine Works has nothing to research in phase 1 | **changed.** The Crane Hall now trains the Dockbarge (M7) and researches nothing; in M3 it is only the gate for W/A III and the Breaker. Accepted as is |
| 28 | Smaller items (`up` not `tech`, exact limit count, docs list) | **done.** 6, 3.11, 11.1 |
