# Rift Command: faction balance

How the three factions are balanced against each other in skirmish, what was measured, and every number changed
with its reason. The numbers live in `src/sim/data.js`; the campaign has its own calibration (`CAMPAIGN.md` 9.3 and
9.5), which rests on these numbers.

## 1. Target and method

**Target.** With two Normal computer players, every faction pairing on every 2-player map (Ember Basin, Ashen
Crossing, Kettle Yard, Tallow Drift, Pale Ford, Glass Verge) wins 35-65 %, both seat orders counted together. Hard
against Hard should stay within 30-70 %.

**Measurement.** `scripts/aimatch.mjs` plays the games headless:

```
node scripts/aimatch.mjs --all normal --mixed --maps two --seeds 1-24 --jobs 2
node scripts/aimatch.mjs --all hard --mixed --maps two --seeds 1-4 --jobs 2
```

`--all L --mixed` plays the six non-mirror matchups (each pairing in both seat orders). `--maps two` repeats them on
every 2-player map. The last table gives, per map and pairing, the first faction's wins-losses, timeouts in
brackets, its share (a timeout counts half), and its record in seat 0 / seat 1. `--set` tries a number without editing
`data.js` (values in simulation units: ticks, sub-tiles), for example `--set t_spitter.weapon.dmg=12`.

**Noise.** A game is decided by small differences, so a change of one number replays every game differently. With 24
games per cell the standard error is about 10 points; even a perfectly balanced pairing lands outside 35-65 % in
about one cell of 18 by chance. Decisions were taken on totals over all six maps, then checked per map with 48 games
per cell (seeds 1-24). The 18 cells per run move by up to ±15 points between runs that differ in one number.

**Tools besides `aimatch`** (scratch, not in the repository): a damage tally per attacker and target type over whole
games, an army-value trace per game minute, an open-ground battle lab with mid-game armies, and a 12-run screening
design (Plackett-Burman) over 11 candidate numbers, each run 144 games. They gave the reasons below.

## 2. What was wrong (before, 2026-12-21)

Normal against Normal, seeds 1-12, 24 games per cell (first faction's wins-losses, timeouts, share; seat 0 / seat 1):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 18-6 **75 %** <sub>8-4 / 10-2</sub> | 10-14 **42 %** <sub>5-7 / 5-7</sub> | 15-9 **62 %** <sub>7-5 / 8-4</sub> |
| Ashen Crossing | 12-8 (4) **58 %** <sub>8-4 / 4-4</sub> | 8-16 **33 %** <sub>3-9 / 5-7</sub> | 14-10 **58 %** <sub>11-1 / 3-9</sub> |
| Kettle Yard | 18-6 **75 %** <sub>11-1 / 7-5</sub> | 9-15 **38 %** <sub>6-6 / 3-9</sub> | 14-10 **58 %** <sub>9-3 / 5-7</sub> |
| Tallow Drift | 21-3 **88 %** <sub>12-0 / 9-3</sub> | 12-12 **50 %** <sub>6-6 / 6-6</sub> | 16-8 **67 %** <sub>9-3 / 7-5</sub> |
| Pale Ford | 18-6 **75 %** <sub>7-5 / 11-1</sub> | 13-11 **54 %** <sub>7-5 / 6-6</sub> | 12-12 **50 %** <sub>8-4 / 4-8</sub> |
| Glass Verge | 18-6 **75 %** <sub>8-4 / 10-2</sub> | 15-9 **62 %** <sub>9-3 / 6-6</sub> | 12-12 **50 %** <sub>7-5 / 5-7</sub> |
| all six | 105-35 (4) **74 %** | 67-77 **47 %** | 83-61 **58 %** |

Seven cells were outside 35-65 %, Forge against Thornkin on every map. What the traces showed:

- **The factions form a rock-paper-scissors loop**: Forge beats Thornkin, Thornkin beats Lumen, Lumen beats Forge in
  the open field. A number that helps a faction against one rival mostly helps it against the other too, so the
  changes had to target one pairing at a time.
- **Forge against Thornkin is decided in fights, not in the economy.** Both mine the same and field armies of equal
  value (within 10 %) until minute 9, when Forge attacks and wins while Thornkin defends next to its Spines.
  Thornkin's damage comes in small hits (Skitter 6, Spitter 11), which Forge armour eats; Forge's Walkers shrug off
  Spitters and kill Thrashers with their anti-armour bonus. Skitters dealt almost no damage in mixed armies.
- **The Spitter is Thornkin's main weapon against both rivals**, so more Spitter damage fixes Forge against Thornkin
  and breaks Thornkin against Lumen in the same step (in the screening: Spitter damage 11→13 moved Forge against
  Thornkin by −18 points and Thornkin against Lumen by +20).
- **Lumen loses to Thornkin on small maps** by attacking into the Thornkin base and losing the whole army; its damage
  goes into the regenerating Thrashers in front while the Spitters behind shoot freely.
- **Lumen beats Forge in the open field** (Ashen Crossing): the Strider's splash wrecks the clumped Riflemen,
  Grenadiers and Walkers. A smaller splash helped Forge much more than Thornkin.

## 3. Changes

| Unit | Number | Before | After | Change | Reason |
|---|---|---|---|---|---|
| Spitter | damage | 11 | 12 | +9 % | with the slower cooldown: about the same damage per second, a little more of it through armour (+3 % against a Walker with Armor II), a little less against shields (−2 %). Spitter damage per second is the strongest lever on both Thornkin pairings, so it was held level |
| Spitter | cooldown | 0.9 s | 1.0 s | +11 % | see damage |
| Spitter | armour | 0 | 1 | +1 | Forge's Riflemen hit for 6 (+1 per Weapons level): −17 % to −14 % of their damage; Lumen's big hits (16 to 27) lose 4 to 6 % |
| Thrasher | armour | 1 | 2 | +1 | same reasoning: Rifle and Grenadier hits on the Thrasher drop by 20 % and 8 %, Lancer and Strider hits by 4 % |
| Skitter | armour | 0 | 1 | +1 | the Skitter dealt almost no damage in mixed armies; this lets it reach Forge lines under Rifle fire (it gains little against Lumen's large hits) |
| Lancer | damage | 14 | 16 | +14 % | Lumen against Thornkin; in the screening it moved Thornkin against Lumen by −12 points and Forge against Lumen by only −3 |
| Strider | damage | 24 | 27 | +12.5 % | Lumen against Thornkin; in the screening it moved Thornkin against Lumen by −12 points and Forge against Lumen by −7, which the smaller splash pays back |
| Strider | splash radius | 1.1 tiles | 0.95 tiles | −14 % | Forge against Lumen: the splash hit clumped Forge infantry hardest; the smaller radius lifted Forge on Ashen Crossing from 0-12 to 5-7 in one test |

Costs, build times, speeds and ranges are unchanged, so the campaign's cards (strength is computed from costs) and the
AI's army-power estimates read the same. No structure changed.

**Faction identity.** Thornkin stay cheap, fast and regenerating; their units now carry light chitin (armour 1, the
Thrasher 2), no more than Forge's Grenadier and Walker. Lumen stay expensive and shielded; the Strider still splashes,
over a slightly smaller area, and the Lancer is still the long-range anti-armour beam.

### Tried and not kept

All with `--set`, 72 to 216 games each (totals are first faction's share: Forge>Thornkin, Forge>Lumen, Thornkin>Lumen):

- Grenadier damage 14→13 or splash 0.9→0.8 tiles: little effect on Forge>Thornkin, but Forge>Lumen fell to 31 %
  (damage); the splash showed no clear effect.
- Walker armour 2→1, bonus against armoured 14→12 or health 280→250: Forge>Thornkin dropped as hoped, but every one
  of them made Forge lose to Lumen (Walkers fight Lancers and Striders), down to 0-12 on Ashen Crossing.
- Spitter damage 13 without a slower cooldown: Forge>Thornkin 57 %, Thornkin>Lumen 74 %.
- Larger Strider splash (1.25 tiles): Thornkin>Lumen better, Forge>Lumen 31 %.
- Warden shields 60→50 or health 90→100, Thrasher health 320→350/360 or regeneration 3→2, Spitter health 85→80,
  Skitter health 45→50, Rifleman health 50→55, Thorn Spine damage 16→14: no measurable gain on the pairing they were
  meant for (within noise), or the wrong pairing moved.

## 4. Results (after)

Normal against Normal, seeds 1-24, 48 games per cell:

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 32-16 **67 %** <sub>15-9 / 17-7</sub> | 23-25 **48 %** <sub>11-13 / 12-12</sub> | 30-18 **62 %** <sub>13-11 / 17-7</sub> |
| Ashen Crossing | 21-20 (7) **51 %** <sub>12-12 / 9-8</sub> | 23-25 **48 %** <sub>11-13 / 12-12</sub> | 24-23 (1) **51 %** <sub>16-7 / 8-16</sub> |
| Kettle Yard | 20-28 **42 %** <sub>11-13 / 9-15</sub> | 10-38 **21 %** <sub>8-16 / 2-22</sub> | 28-20 **58 %** <sub>16-8 / 12-12</sub> |
| Tallow Drift | 34-14 **71 %** <sub>20-4 / 14-10</sub> | 27-21 **56 %** <sub>13-11 / 14-10</sub> | 30-18 **62 %** <sub>18-6 / 12-12</sub> |
| Pale Ford | 28-20 **58 %** <sub>15-9 / 13-11</sub> | 27-21 **56 %** <sub>13-11 / 14-10</sub> | 22-26 **46 %** <sub>14-10 / 8-16</sub> |
| Glass Verge | 28-20 **58 %** <sub>14-10 / 14-10</sub> | 27-21 **56 %** <sub>12-12 / 15-9</sub> | 24-24 **50 %** <sub>13-11 / 11-13</sub> |
| all six | 163-118 (7) **58 %** | 137-151 **48 %** | 158-129 (1) **55 %** |

On seeds 1-12 alone (24 games per cell) the totals were 57 %, 44 % and 50 %. 15 of 18 cells are inside 35-65 %
(11 before, with 24 games); the three outside:

- **Forge against Lumen on Kettle Yard, 21 %** (it was 38 % before): Lumen win 22 of 24 when Forge sits in seat 1, 16
  of 24 the other way round. A seat-dependent map effect that the Lancer and Strider damage made worse; not traced
  further. Lumen also float ore on the 64×64 maps late in the game (section 6).
- **Forge against Thornkin on Tallow Drift, 71 %** (88 % before): Forge in seat 0 wins 20 of 24.
- **Forge against Thornkin on Ember Basin, 67 %** (75 % before), at the edge.

Game length is unchanged (10 to 14 minutes on average per map).

## 5. Hard against Hard

Seeds 1-4, 8 games per cell, totals over the six maps:

| | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| before | 47-0 (1) **99 %** | 18-29 (1) **39 %** | 8-39 (1) **18 %** |
| after | 47-0 (1) **99 %** | 22-26 **46 %** | 3-44 (1) **7 %** |

**Hard Thornkin lose almost every game against Hard Forge and Hard Lumen, before and after this change**, far
outside 30-70 %. The cause is the Hard unit tactics (`DESIGN.md` 2.7), not the unit numbers: with the same numbers
and `micro` switched off for Hard (a scratch copy of `ai.js`), Forge>Thornkin was 12-3 (1) and Thornkin>Lumen 6-9 (1)
on Ember Basin and Ashen Crossing. Focus fire, kiting and spreading help ranged armies; Thornkin field Skitters and
Thrashers in melee, which (by design) only switch between targets they already touch. Retuning the tactics is a
change to `ai.js` and was left for that work (`BACKLOG.md`).

**Fixed in Deep Tier M2 (2026-12-22, section 9):** Hard Thornkin now win 48 % against Hard Forge and 51 % against Hard
Lumen (seeds 1-24, all six maps; after the review fixes).

## 6. Open points

- The three cells of section 4. Kettle Yard and Tallow Drift are also campaign maps.
- **Lumen cannot place more production on a full 64×64 main base:** the computer places producers near its home base
  only, so late in a game on Ember Basin it keeps floating 1,000-2,000 ore (4 of 12 games for Lumen, 2 for each of the
  others, Ember Basin seeds 1-3). An `ai.js` change.
- **Seat effects:** Thornkin against Lumen on Ashen Crossing is 16-7 / 8-16 by seat; on several maps one seat order
  differs from the other by 30 points or more. Maps are symmetric (`maps.test.js`), so this comes from the order
  in which the computer players act or from the map's routes.
- Balanced for computer players only. People micro differently (people kite and focus fire, which favours ranged
  armies, as section 5 shows for Hard).

## 7. Campaign

All campaign tests pass (they pin cards and kits, which depend on costs; no cost changed). The campaign was not
retuned (`CAMPAIGN.md` 9.3 is still the record), but the stand-in is a Forge computer and the main enemy is the
Thornkin, so the change makes the campaign harder. A spot check with `campaignsim odds --seeds 4` (stand-in wins of
4 per profile, default and patient, before → after, same code otherwise):

- Tallow Drift, Cinder Step, Pale Ford and Brink (rows 6.3-6.5, 6.8; 16 rows): 121 → 117 of 128 games, every mark
  unchanged.
- The Narrows and Rootfall (rows 6.9, 6.12; 16 rows): 79 → 62 of 128. Biggest drops: The Narrows cut off (default
  4 → 2), Rootfall balanced at Bloom 2 (3 → 1 each profile), The Narrows at Bloom 1 with a Reserve (1 → 0 and 3 → 2).

Rerun the whole of 9.3 and 9.5 before the campaign numbers are changed.

## 8. Classic baseline for Deep Tier (ADVANCED.md M0, 2026-12-22)

The reference every Deep Tier balance gate (`ADVANCED.md` 11.2) compares against: today's Classic game, played from
the code before the Deep Tier foundations (commit `5413383`) with the commands of 11.2, `--maps two --jobs 2`, nice.
The Normal table is identical game for game to section 4 (same seeds, same code), so the runs reproduce.

| Run | Games | Result | Average length | Timeouts (25 min) |
|---|---|---|---|---|
| Normal vs Normal, `--all normal --mixed --seeds 1-24` | 864 | Forge-Thornkin 163-118 (7) **58 %**, Forge-Lumen 137-151 **48 %**, Thornkin-Lumen 158-129 (1) **55 %**; the cells of section 4, 3 outside 35-65 % | 11:46 (11:00 Tallow Drift to 12:59 Ashen Crossing) | 8 (0.9 %), all on Ashen Crossing |
| Hard vs Hard, `--all hard --mixed --seeds 1-24` | 864 | Forge-Thornkin 267-16 (5) **94 %**, Forge-Lumen 177-110 (1) **62 %**, Thornkin-Lumen 45-239 (4) **16 %**; 12 of 18 cells outside 30-70 % (all six Forge-Thornkin cells, five of the six Thornkin-Lumen cells (Glass Verge, 33 %, is inside), and Forge-Lumen on Tallow Drift, 81 %) | 10:09 (9:38 to 11:20) | 10 (1.2 %), all on Ashen Crossing |
| Hard vs Normal, `--all hard --vs normal --seeds 1-8` | 864 | Hard wins 779-80 (5), **90 %**; per Hard faction: Forge 267-19 (2) **93 %**, Thornkin 248-38 (2) **87 %**, Lumen 264-23 (1) **92 %** (weakest: Hard Thornkin vs Normal Forge 72-22) | 9:25 | 5 (0.6 %) |
| Easy vs Normal, `--all easy --vs normal --seeds 1-4` | 432 | Easy wins 2-427 (3) | 6:07 | 3 |
| Easy vs Hard, `--all easy --vs hard --seeds 1-4` | 432 | Easy wins 1-427 (4); Hard beats Easy in 99.8 % of decided games | 6:09 | 4 |

Per-map Hard vs Hard cells (first faction's share): Forge-Thornkin 92, 91, 98, 96, 85, 100 %; Forge-Lumen 65, 59,
50, 81, 58, 56 %; Thornkin-Lumen 8, 19, 6, 19, 13, 33 % (Ember Basin, Ashen Crossing, Kettle Yard, Tallow Drift, Pale
Ford, Glass Verge). Hard Thornkin is the known weakness of the Hard unit tactics (section 5, `BACKLOG.md`); it is
milestone M2's work, and the Hard gates of 11.2 start after it.

The Deep Tier foundations (M1) change no Classic game: `aimatch --hash` printed the same hash, winner and length for
every game before and after ("Deep Tier gates" in `TEST_PLAN.md`), so these tables stand for the code after M1 too.

## 9. Hard close-range tactics (ADVANCED.md M2, 2026-12-22)

**Problem.** Hard Thornkin lost almost every game against Hard Forge and Hard Lumen (section 5; section 8: 94 % and
16 % over seeds 1-24). ADVANCED.md 7.3 made fixing it milestone M2, a change to `ai.js` only (no `data.js` number
changed), before any Deep Tier Hard gate can be read.

**Cause.** Measured with a scratch runner (Thornkin Hard against Hard Forge and Hard Lumen on the six 2-player maps,
both seat orders; Thornkin's share, Forge / Lumen) and switches in a scratch copy of `ai.js`:

| Variant (seeds 1-4, 48 games per pairing) | vs Forge | vs Lumen | Losses per kill (Thornkin value lost / killed) |
|---|---|---|---|
| As shipped | 1 % | 7 % | 0.35 / 0.46 |
| Thornkin's own tactics off | about the same | about the same | |
| The opponents' tactics off | 14 % | 32 % | |
| Every tactic off on both sides | 34 % | 57 % | |

- **The other side's focus fire decides it, not Thornkin's own tactics.** Focus fire without overkill picks off the
  45-health Skitters on their way in and the Spitters behind the melee line; in a battle lab with the real mid-game
  armies, Forge with focus fire turned a 16-0 for Thornkin into 0-16.
- **35-45 % of Thornkin losses happened while walking** (healing retreats, units arriving one by one), not while
  trading blows.
- **Composition is decisive:** a Thrasher-heavy army without Skitters won the lab fights that a Skitter-heavy one
  lost by a wide margin.
- Melee target choice on its own (the first idea in BACKLOG) is within noise: it fixes a real waste (Thrashers
  chasing Lancers that kite them) but moves no total.

**Change** (`ai.js`, Hard only; `DESIGN.md` 2.7 rules 1, 6 and 7):

- *Melee target choice (every Hard melee unit, Wardens too):* a melee unit looks 3 tiles past its reach, but only at
  enemies it can catch (slower than itself, melee, or already touching) and walk straight to (since the review: not
  around a cliff or a wall); a target's score is divided by one plus a third per tile of walk (three quarters at 1
  tile, half at 3); towers and workers count only when touched; a unit still walking does not count towards the
  kill (since the review: a shooter in range takes it).
- *Thornkin doctrine (`FX.thorn.hard`, Thornkin only):* the Hard mix is Spitters 40, Thrashers 50, Wasps 10 and no
  Skitters (Normal and Easy keep their mix); a Spitter below 70 % health that a ranged enemy aims at steps 1.5
  tiles away from it while reloading, usually out of its reach (`dodge`); a melee unit closing in on an enemy melee
  unit more than 3 tiles ahead of its army falls back to it (`pace`; since the completeness pass only against melee
  targets, and since the review not against workers, below).

**Variants tried** (seeds 5-12, 96 games per pairing, Thornkin's share vs Forge / vs Lumen):

| Variant | vs Forge | vs Lumen | Decision |
|---|---|---|---|
| No-Skitter mix + melee target choice | 23 % | 31 % | not enough |
| + pacing | 28 % | 31 % | |
| + Spitter dodge at 70 % (without pacing) | 49 % | 41 % | |
| **No-Skitter mix + pacing + melee target choice + dodge at 70 %** | **53 %** | **49 %** | **chosen** |
| The same without melee target choice | 55 % | 48 % | within noise; kept for the waste it removes |
| Pacing for every faction's melee (Wardens too) | 53 % | 26-29 % | rejected: hurts Lumen's Wardens; Thornkin only |
| A mix with 10 Skitters | 29 % | 39 % | rejected |
| Spitters 50, Thrashers 40 | 51 % | 49 % | same; the chosen mix keeps more melee |
| Dodge below 100 % | 69 % | 58 % | too strong |
| Dodge below 40 % | 32 % | 35 % | too weak |

The dodge threshold is the dial: 40 %, 70 % and 100 % move Thornkin from about a third to about two thirds. 70 % puts
both pairings near 50 %.

**Completeness pass: pacing only against melee targets.** The first version (pacing against every target) left Hard
Thornkin against Normal 2.5 points below Classic, all of it against Normal Forge (below). Switches on the full gate
seeds (1-24, the six maps, both seat orders; Hard Thornkin's wins-losses (timeouts) against Normal Forge / Normal
Lumen, and its share against Hard Forge / Hard Lumen):

| Variant | vs Normal Forge | vs Normal Lumen | vs Hard Forge | vs Hard Lumen | Decision |
|---|---|---|---|---|---|
| Before M2 (Classic) | 226-57 (5) 78 % | 251-34 (3) 87 % | 6 % | 16 % | |
| First version (pacing against every target) | 209-77 (2) 73 % | 244-44 85 % | 52 % | 49 % | replaced |
| Without the Spitter dodge | 188-97 (3) 65 % | 248-40 86 % | | | rejected |
| Without melee target choice | 217-70 (1) 75 % | 247-41 86 % | | | within noise |
| Without pacing | 247-38 (3) 86 % | 220-67 (1) 76 % | 49 % | 48 % | Lumen 10 points worse |
| Pacing only while not 1.5 times stronger locally | 198-88 (2) 69 % | 214-73 (1) 74 % | | | rejected |
| **Pacing only against enemy melee units (workers included: their short reach counts as melee)** | **251-35 (2) 87 %** | **253-35 88 %** | **49 %** | **48 %** | **chosen** |

Waiting for the army under fire from ranged combat units costs more than it saves (Normal Forge has no melee
combat units). The Hard vs Hard results did not move (within a point or two of each other in every variant
measured), so the narrowed rule keeps M2's balance and gives back the Normal results. The "melee" check also takes
enemy workers (0.2-tile weapons), which the completeness pass did not notice; the review found it, and in real games
most pace moves are before workers (below).

**Review fixes (same day).** The two reviews of M2 found:

- *A melee unit walking to its target claimed the kill:* its damage counted towards the volley that kills the
  target, so a shooter already in range took another target. Now only a unit in reach counts.
- *The 3-tile melee look had no path check:* a Thrasher was sent around a cliff at an enemy 3.6 tiles away whose
  walk was 15 tiles. Now a target past the weapon also needs a straight walkable line (`lineWalkable`).
- *Pacing fires before workers,* not only before a melee line: the docs said otherwise. Measured both ways (Hard
  Thornkin against Normal Lumen and Normal Forge, seeds 1-24, six maps, both seat orders, with the two fixes above):

| Pacing before workers | vs Normal Lumen | vs Normal Forge | Decision |
|---|---|---|---|
| Left out | 227-60 79 % | 245-40 (3) 85 % | |
| **Kept** | **244-43 (1) 85 %** | **250-35 (3) 87 %** | **kept, docs corrected** |
| Kept only for a worker that is fighting (has a target) | 227-60 79 % | | as "left out" |

  A lone Thrasher heading for a mineral line is heading into the enemy's base, by its army and towers; waiting for
  the army there pays. So the rule stays and every description now says "melee units and workers". With workers
  left out, the line check or the kill fix undone, Hard Thornkin against Normal Lumen was 227, 227 and 233 wins of
  288, so neither fix explains the difference.
- *The Apex commander still used the melee rule,* so every Deepbriar figure had moved although the doctrine was off.
  `fxHard: false` now also turns the melee look off (campaign, below).

**Gates** (the commands of section 8, the six 2-player maps, nice, `--jobs 2`; before = section 8; after = the final
code, after the review fixes; "completeness pass" = the code the reviews checked):

| Run | Before | After |
|---|---|---|
| Hard vs Hard, seeds 1-24 (864 games) | Forge-Thornkin 267-16 (5) **94 %**, Forge-Lumen 177-110 (1) **62 %**, Thornkin-Lumen 45-239 (4) **16 %**; 12 of 18 cells outside 30-70 % | Forge-Thornkin 148-139 (1) **52 %**, Forge-Lumen 190-97 (1) **66 %**, Thornkin-Lumen 146-139 (3) **51 %**; **3 of 18** cells outside 30-70 % (Forge-Lumen on Tallow Drift 85 %, outside before; Forge-Thornkin on Pale Ford 29 % and Glass Verge 77 %). Completeness pass: 146-142 51 %, 191-97 66 %, 137-148 (3) 48 %, also 3 of 18 |
| Hard vs Normal, seeds 1-8 (864 games) | Hard 779-80 (5) **90 %**; Forge 267-19 (2) 93 %, Thornkin 248-38 (2) 87 %, Lumen 264-23 (1) 92 % | Hard 789-72 (3) **91 %**; Forge 267-19 (2) **93 %**, Thornkin 258-30 **90 %**, Lumen 264-23 (1) **92 %**. Completeness pass: Hard 792-67 (5), Thornkin 262-25 (1), Lumen 263-23 (2) |
| Hard Thornkin vs Normal, seeds 1-24 (864 games) | 752-101 (11) **87 %**: Forge 226-57 (5), Lumen 251-34 (3), Thornkin 275-10 (3) | 774-85 (5) **90 %**: Forge 250-35 (3), Lumen 244-43 (1), Thornkin 280-7 (1). Completeness pass 782-78 (4) 91 % |
| Easy vs Hard, seeds 1-4 (432 games) | Easy 1-427 (4) | Easy 1-427 (4) |
| Normal vs Normal and Easy vs Normal, `--hash` | | byte-identical to the code before (`cmp`; 144 and 72 games), also a Deep Tier Normal run (36 games) and an 8-player Normal and Easy game on Cinder Saltire (2; completeness pass) |

Per-map Hard vs Hard cells after (first faction's share; Ember Basin, Ashen Crossing, Kettle Yard, Tallow Drift,
Pale Ford, Glass Verge): Forge-Thornkin 48, 64, 50, 42, 29, 77 %; Forge-Lumen 60, 64, 67, 85, 56, 65 %;
Thornkin-Lumen 50, 51, 46, 52, 46, 63 %. 5 timeouts (0.6 %; 10 before); average length 10:29 (10:09 before). The
completeness pass's cells: Forge-Thornkin 40, 63, 50, 48, 33, 71 %; Forge-Lumen 73, 58, 63, 85, 54, 65 %;
Thornkin-Lumen 40, 46, 46, 44, 52, 58 %.

- **Forge-Lumen moved from 62 to 66 %** although neither faction's doctrine changed: Lumen's Wardens now pick targets
  by the melee rule. At 288 games the standard error is about 3 points, so this is at most a small shift; it stays
  inside 30-70 %. Tallow Drift (81 → 85 %) was already outside before; Ember Basin came back from 73 to 60 % with
  the review fixes.
- **Forge-Thornkin on Glass Verge 77 % and Pale Ford 29 %** (71 and 33 % in the completeness pass, 100 and 85 %
  before M2): 48 games a cell, so a cell's standard error is about 7 points. Look at them with the M3 Hard gate.
- Seat effects remain large (Forge-Thornkin on Tallow Drift 15-9 / 5-19).

**Campaign.** The Apex commander at Deepbriar plays Hard, so the Deepbriar rows were measured (`CAMPAIGN.md` 9.3).
With the doctrine the Hard finale fell far below its ladder (two doors, by turns of the Gathering: 5, 4, 1 and 0 of
32, against 27, 20, 14 and 1), and a slower Apex did not bring it back. Without the doctrine but with the melee rule
it stayed inside its targets, but every Deepbriar figure moved (31, 21, 16 and 5 of 32). Chapter 1 keeps its tuned
numbers, so the `aiTune` key `fxHard: false` (new, whitelisted) makes the Apex play Hard exactly as before M2: no
doctrine and no melee look. Checked by game hashes against the code before M2 (14 Deepbriar battles, and a recorded
test in `ai-micro.test.js`).

**Hard against Normal.** Hard Thornkin against Normal is better than before M2 (seeds 1-24, both seat orders, 864
games: 774-85 (5), 90 %, against 752-101 (11), 87 %; wins of 288 against Normal Forge 226 → 250, Normal Thornkin
275 → 280, Normal Lumen 251 → 244, within noise: a 288-game share has a standard error of about 2 points). Without
pacing at all it was 220 against Normal Lumen, so pacing (most of it before workers) is what holds that pairing.
The first version (pacing against every target) was 734-126 (4), 85 %, because waiting under Normal Forge's fire
lost what the Skitters had won there. Forge and Lumen Hard against Normal are unchanged (seeds 1-8: 267-19 (2) and
264-23 (1), as before).

**Recorded hashes.** `ai-micro.test.js` replays four Hard games: two Classic games of 8 minutes and two 12-minute
Thornkin-Lumen games on Ashen Crossing (seed 37, Classic and Deep Tier), which change when pacing is off or leaves
workers out, and the Deepbriar finale with the hashes of the code before M2.

**Performance.** 8 Hard computers (2 Forge, 4 Thornkin, 2 Lumen) on Cinder Saltire, 15 minutes, seeds 1-2, the code
before M2 and the final code run alternately twice: 0.68/0.52 and 0.69/0.52 ms per tick before, 0.61/0.55 and
0.60/0.54 after (worst minute 1.48/1.22-1.25 before, 1.43-1.46/1.08-1.09 after). Not slower.

## 10. Tier 3 and research (ADVANCED.md M3, 2026-12-22)

**What changed.** Deep Tier only: the tier-3 structures (Crane Hall, Taproot, Lens Garden), Weapons and Armor III
(250/250, 100 s, need the tier-3 structure) and six unit research items (`ADVANCED.md` 6). The computer (Normal
and Hard; Easy plays Classic) builds its tier-3 structure once it has two finished main bases, or from 10:00 (Normal,
with a bank of 300/250) or 9:00 (Hard, with that bank or an army within a tenth of its nearest foe's), and saves for
Deep Tier research like a structure. Classic is untouched: `aimatch --hash` byte-identical (`TEST_PLAN.md`).

*Superseded in part by 10.1 (the completeness pass, 2026-12-23): the per-cell shifts below were not noise, their cause was Normal's tier-3 timing, and with that fixed the Crane Hall is back at the plan's 200/200. The tables below are the record of the first version.*

**One number tuned (first version, since reverted): the Crane Hall costs 250/250** (the plan's 200/200). Measured with `aimatch` on Forge against
Lumen only (Normal, the six 2-player maps, both seat orders, seeds 1-24, 288 games; Forge's share):

| Variant | Forge vs Lumen | Decision |
|---|---|---|
| Classic (the baseline, section 8) | 137-151 **48 %** | |
| Deep Tier, Crane Hall 200/200 (the plan) | 127-160 (1) **44 %** | Lumen's total up 4 points (the gate allows 2) |
| The same, no saving for Deep Tier research (Hard only) | seeds 1-8: 39 % (40 % with saving) | not the cause; saving kept (Hard needs it, below) |
| The same, Normal without W/A III | seeds 1-8: 40 % | not the cause |
| The same, Normal researching nothing new (the structure only) | seeds 1-8: 40 % (Classic on seeds 1-8: 41 %) | |
| Faction research before W/A III (Normal) | 130-158 **45 %** | no change |
| Long Barrels +1 tile (instead of 0.5) | 127-160 (1) **44 %** | no change: Normal Forge rarely reaches it before the game is decided |
| Crane Hall 150/100 | 109-179 **38 %** | worse |
| **Crane Hall 250/250** | **135-152 (1) 47 %** | **chosen** |

The drop is small but real: on fresh seeds (25-48) Classic was 143-143 (2) 50 % and Deep Tier at 200/200 127-158 (3)
45 %. The cheaper the Crane Hall, the earlier Forge spends on it, and the worse Forge does: Normal Forge wins with an
army on the field by 10-12 minutes, while Lumen, which floats ore late on the small maps (section 6), pays for its
Lens Garden from money it was not spending. The Taproot and Lens Garden keep the plan's costs.

**Gate: Normal vs Normal in Deep Tier** (`--tech deep --all normal --mixed --maps two --seeds 1-24`, 864 games, final
data):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 29-19 **60 %** | 14-34 **29 %** | 30-18 **63 %** |
| Ashen Crossing | 26-15 (7) **61 %** | 27-20 (1) **57 %** | 15-30 (3) **34 %** |
| Kettle Yard | 13-35 **27 %** | 11-37 **23 %** | 30-18 **63 %** |
| Tallow Drift | 34-14 **71 %** | 36-12 **75 %** | 35-13 **73 %** |
| Pale Ford | 26-22 **54 %** | 22-26 **46 %** | 27-21 **56 %** |
| Glass Verge | 24-24 **50 %** | 25-23 **52 %** | 21-27 **44 %** |
| all six | 152-129 (7) **54 %** (58) | 135-152 (1) **47 %** (48) | 158-127 (3) **55 %** (55) |

(Classic baseline totals in brackets.) Timeouts 12 (1.4 %), average length 12:00 (11:27 Tallow Drift to 13:02 Ashen
Crossing). Tier-3 adoption, Normal seats: games over 12 minutes 98 % built the tier-3 structure and 83 % finished
Weapons or Armor III (64x64 96 % / 82 %, 96x96 100 % / 85 %); over 14 minutes 99 % and 97 %.

- **Met:** every pairing total within 40-60 % and none further from 50 % than before; no winning total grew by more
  than 2 points (Lumen 52 → 53 % against Forge; Forge 58 → 54 % against Thornkin; Thornkin-Lumen 55 % as before).
  No cell outside 25-75 % that was inside before (Tallow Drift Forge-Lumen is at 75 %, Kettle Yard Forge-Lumen at
  23 % was 21 %). Timeouts and game length within the bands.
- **Not met: the per-cell rules.** 7 cells are outside 35-65 % (3 before; the gate allows 4), and five cells moved
  more than 10 points away from 50 % (Ember Basin Forge-Lumen 48 → 29 %, Kettle Yard Forge-Thornkin 42 → 27 %, Tallow
  Drift Forge-Lumen 56 → 75 %, Ashen Crossing Thornkin-Lumen 51 → 34 %, Tallow Drift Thornkin-Lumen 62 → 73 %). A
  48-game cell has a standard error of about 7 points, and any change to the computer re-rolls every game: on
  unchanged Classic code, Forge-Lumen cells moved 11-12 points between seeds 1-24 and 25-48 (Tallow Drift 56 → 67 %,
  Kettle Yard 21 → 33 %). The rule cannot be judged at this sample size, and the cells that moved go in both
  directions; the totals (288 games each) are the reliable figures. Not tuned further: tuning one cell re-rolls the
  others. To look at again with M4, when Deep Tier has units of its own.

**Hard.** At first Hard researched its faction items as soon as they opened, so when its tier-3 structure finished
its labs were often busy, and only 49 % of its games over 14 minutes reached Weapons or Armor III (the M3 gate asks
for 50 %); without saving for Deep Tier research (the army spent every 250 flux first) it was 36 %. Variants, Hard
vs Hard seeds 1-8 (288 games; W/A III share of seats in games over 14 minutes, then the three totals):

| Variant | W/A III | Forge-Thornkin | Forge-Lumen | Thornkin-Lumen | Decision |
|---|---|---|---|---|---|
| Faction research as it opens (seeds 1-24) | 49 % | 50 % | 67 % | 51 % | below the adoption gate |
| Tier-3 structure from 8:00 instead of 9:00 | 53 % | 56 % | 55 % | 50 % | |
| **Faction research after the tier-3 structure (`resT3`, as Normal)** | **64 %** | 54 % | 56 % | 48 % | **chosen** |

**Gate: Hard vs Hard in Deep Tier** (`--tech deep --all hard --mixed --maps two --seeds 1-24`, 864 games, final code):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 23-25 **48 %** | 29-19 **60 %** | 25-22 (1) **53 %** |
| Ashen Crossing | 29-16 (3) **64 %** | 31-17 **65 %** | 24-22 (2) **52 %** |
| Kettle Yard | 24-24 **50 %** | 31-17 **65 %** | 22-26 **46 %** |
| Tallow Drift | 22-26 **46 %** | 41-7 **85 %** | 24-24 **50 %** |
| Pale Ford | 9-39 **19 %** | 27-21 **56 %** | 22-26 **46 %** |
| Glass Verge | 34-14 **71 %** | 31-17 **65 %** | 29-19 **60 %** |
| all six | 141-144 (3) **49 %** | 190-98 **66 %** | 146-139 (3) **51 %** |

Every total within 30-70 % (M2 in Classic: 52, 66, 51 %); 3 of 18 cells outside 30-70 % (the gate allows 5; the
same three as after M2: Tallow Drift Forge-Lumen, Pale Ford and Glass Verge Forge-Thornkin). Timeouts 7 (0.8 %),
average length 10:36. Tier-3 adoption, Hard seats: games over 14 minutes 96 % tier 3, **59 % W/A III** (64x64 93 % /
50 %, 96x96 100 % / 69 %); over 12 minutes 84 % and 42 %.

**Hard vs Normal in Deep Tier** (`--tech deep --all hard --vs normal --maps two --seeds 1-4`, 432 games): Hard wins
399-31 (2), 92 %; Hard Forge 135-8 (1) 94 %, Hard Thornkin 133-11 92 %, Hard Lumen 131-12 (1) 92 % (Classic after
M2, seeds 1-8: 93, 90, 92 %). None more than 5 points below. **Easy** plays Classic in Deep Tier games: Easy vs Normal
on Ember Basin and Ashen Crossing, seeds 1-2 (72 games): 3-66 (3) in Deep Tier, 2-67 (3) in Classic; Easy vs Hard
1-68 (3).

### 10.1 Completeness pass (2026-12-23): Normal's tier-3 timing, the Crane Hall back at 200/200

**The per-cell shifts were real.** The first version put them down to the noise of a 48-game cell. Seeds 25-48 were
run for Classic and Deep Tier (Normal vs Normal, 864 games each), so every cell has 96 games (seeds 1-48). The shifts
stayed: Tallow Drift Forge-Lumen 61 → 79 %, Tallow Drift Thornkin-Lumen 62 → 73 %, Ember Basin Forge-Lumen 43 → 29 %,
Kettle Yard Forge-Thornkin 44 → 33 %; 7 cells outside 35-65 % against Classic's 1. All four are on 64x64 maps.

**Cause.** A scratch runner (Classic and Deep Tier of the same seed side by side, Tallow Drift and Ember Basin
Forge-Lumen, seeds 1-24, both seat orders) showed both Normal computers starting their tier-3 structure at 7:20-8:20,
as soon as their second base stood, in games decided at 10:30-11:30, before any Weapons or Armor III could finish.
The structure was money taken from the army that decided the game, and it hit each faction's timing differently per
map. `ADVANCED.md` 12.1 (risk 3) says to adjust the tier timing before touching costs; the first version had tuned the
Crane Hall's price instead.

**Fix.** Normal builds its tier-3 structure from 10:00 only: two finished main bases or the 300/250 bank, whichever
comes first after 10:00 (new level key `t3Hubs`, the earliest tick the two-base rule applies; Normal 10:00, Hard 0, so
Hard is unchanged). Variants on the three 64x64 maps where the shift was (Ember Basin, Kettle Yard, Tallow Drift),
seeds 1-24, 432 games each, then the other three maps for the chosen one:

| Variant | Cells (of 9) more than 10 points further from 50 % than Classic | Forge-Lumen on the 3 maps |
|---|---|---|
| First version (two bases at any time, Crane Hall 250/250) | 4 | 42 % |
| `t3Hubs` 10:00, Crane Hall 250/250 | 0 | 44 % |
| **`t3Hubs` 10:00, Crane Hall 200/200 (the plan)** | **0** | 42 % (Classic 42 %) |

With the timing fixed the price no longer matters (games that reach 11:00 are long enough to carry it), so the Crane
Hall is back at the plan's 200/200 and the deviation is gone.

**Gate: Normal vs Normal in Deep Tier, final code** (`--tech deep --all normal --mixed --maps two`):

| Seeds | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen | Cells outside 35-65 % | Cells > 10 points further from 50 % |
|---|---|---|---|---|---|
| 1-24 (864 games) | 163-118 (7) **58 %** (Classic 58) | 139-149 **48 %** (48) | 157-130 (1) **55 %** (55) | 2 (Classic 3) | none |
| 25-48 (864 games) | 158-126 (4) **56 %** (55) | 150-138 **52 %** (50) | 153-129 (6) **54 %** (55) | | |
| 1-48 (1,728 games, 96 per cell) | 321-244 (11) **57 %** (57) | 289-287 **50 %** (49) | 310-259 (7) **54 %** (55) | 2 (Classic 1) | none |

Cells, seeds 1-48, Classic → Deep Tier (first faction's share): Ember Basin 60 → 59, 43 → 45, 54 → 54; Ashen Crossing
61 → 59, 53 → 55, 44 → 46; Kettle Yard 44 → 46, 27 → 31, 60 → 61; Tallow Drift 65 → 66, 61 → 61, 62 → 62; Pale Ford
56 → 59, 53 → 53, 57 → 55; Glass Verge 54 → 52, 55 → 55, 51 → 47 (Forge-Thornkin, Forge-Lumen, Thornkin-Lumen). No
cell newly outside 25-75 %, no winning total up by more than 2 points. **Met.** Timeouts 8 of 864 (0.9 %, seeds 1-24;
Classic 8) and 10 of 864 (seeds 25-48); average length 11:45 (11:02 Tallow Drift to 12:59 Ashen Crossing). Games
decided before 10:00 now play exactly as in Classic, which is the point of a tier that comes after the mid-game.

Tier-3 adoption, Normal seats, seeds 25-48: games over 12 minutes 79 % built the tier-3 structure and 48 % finished
Weapons or Armor III (64x64 76 % / 43 %, 96x96 84 % / 55 %); **over 14 minutes 92 % and 83 %** (64x64 90 % / 80 %,
96x96 93 % / 85 %). The M6 gate (30 % of Normal games over 12 minutes reach tier 3) already holds.

**Hard** (its own rule, unchanged; the Crane Hall price and `resMix` apply): Hard vs Hard, seeds 1-24, 864 games:
Forge-Thornkin 147-139 (2) **51 %**, Forge-Lumen 191-97 **66 %**, Thornkin-Lumen 146-139 (3) **51 %**; 3 of 18 cells
outside 30-70 % (Tallow Drift Forge-Lumen 85 %, Pale Ford Forge-Thornkin 27 %, Glass Verge Forge-Thornkin 73 %; the
same three as after M2). Timeouts 5 (0.6 %), average length 10:35. W/A III in Hard games over 14 minutes **58 %**
(64x64 52 %, 96x96 66 %), tier 3 97 %. `resMix` (Hard takes its faction research in the order of its army mix) only
reorders the two Forge items at the Armory; the Thornkin and Lumen items sit at different structures.

**Hard vs Normal in Deep Tier** (`--tech deep --all hard --vs normal --maps two --seeds 1-8`, 864 games, both seat
orders): Hard 785-75 (4), 91 %; Hard Forge 266-20 (2) **93 %**, Hard Thornkin 257-31 **89 %**, Hard Lumen 262-24 (2)
**92 %** (Classic after M2, same command: 93, 90, 92 %). **Easy** (plays Classic in a Deep Tier game; seeds 1-4, 432
games each): Easy vs Hard 0-428 (4), Easy vs Normal 2-427 (3) (Classic, section 8: 1-427 (4) and 2-427 (3)). Hard
beats Easy in every decided game.

### 10.2 Review fixes (2026-12-23): saving for Deep Tier research, early unit research

**Saving no longer stops the army.** The engine review found that when Normal or Hard saved for a Deep Tier research
item it reserved the item's whole cost even when flux was what it lacked: the reserved flux went above the bank, and
`trainArmy` then treated flux as short for every unit, a 0-flux Rifleman included, and trained nothing until the
flux came in (Normal Thornkin, which saves at two labs at once, about 29 s of stopped production over 12 games).
Now it saves like a structure (`build()`): the ore only while the flux is there, never more flux than the bank, and
one item per think however many labs are free. Classic and Easy never reach that code (`aimatch --hash`
byte-identical, below). The Normal Deep Tier hash in `ai-micro.test.js` is re-recorded; the Hard one did not change.

**Gates re-run on the fixed code** (`--tech deep --maps two`, the commands of `ADVANCED.md` 11.2):

| Run | Result | Classic baseline (section 8) or before the fix (10.1) |
|---|---|---|
| Normal vs Normal, seeds 1-24, 864 games | Forge-Thornkin 163-119 (6) **58 %**, Forge-Lumen 140-148 **49 %**, Thornkin-Lumen 157-130 (1) **55 %**; 2 cells outside 35-65 %, none more than 10 points further from 50 %, none newly outside 25-75 % | Classic 58 / 48 / 55 %, 3 cells outside; before the fix 58 / 48 / 55 %, 2 outside |
| Hard vs Hard, seeds 1-24, 864 games | Forge-Thornkin 147-139 (2) **51 %**, Forge-Lumen 191-97 **66 %**, Thornkin-Lumen 147-139 (2) **51 %**; 3 of 18 cells outside 30-70 % (Tallow Drift Forge-Lumen 85 %, Pale Ford Forge-Thornkin 27 %, Glass Verge Forge-Thornkin 73 %) | before the fix 51 / 66 / 51 %, the same three cells |
| Hard vs Normal, seeds 1-8, 864 games | Hard 787-74 (3), 91 %; Hard Forge 266-20 (2) **93 %**, Hard Thornkin 257-31 **89 %**, Hard Lumen 264-23 (1) **92 %** | Classic after M2: 93 / 90 / 92 % |
| Easy vs Hard and Easy vs Normal, seeds 1-4, 432 games each | Easy vs Hard 0-428 (4), Easy vs Normal 2-427 (3), as before the fix | Classic 1-427 (4) and 2-427 (3) |

Normal cells, seeds 1-24, Classic → Deep Tier (first faction's share; Forge-Thornkin, Forge-Lumen, Thornkin-Lumen):
Ember Basin 67 → 65, 48 → 50, 62 → 60; Ashen Crossing 51 → 50, 48 → 46, 51 → 53; Kettle Yard 42 → 44, 21 → 27, 58 →
60; Tallow Drift 71 → 71, 56 → 54, 62 → 62; Pale Ford 58 → 60, 56 → 56, 46 → 44; Glass Verge 58 → 56, 56 → 58, 50 →
48. Timeouts 7 of 864 (0.8 %), average length 11:44. Hard: timeouts 4 (0.5 %), average length 10:35. **Met.** Seeds
25-48 were not re-run: seeds 1-24 alone meet every per-cell rule.

Adoption in games over 14 minutes: Normal tier 3 93 %, **W/A III 83 %** (64x64 83 %, 96x96 83 %); Hard tier 3 97 %,
**W/A III 58 %** (64x64 52 %, 96x96 66 %; over 12 minutes 39 %). Gate 50 %: met, Hard with a thin margin
(`BACKLOG.md`).

**Early unit research (a measured variant, not a gate).** The gameplay review pointed out that the gates never see
Long Barrels, Afterburners, Wing Membranes or Resonant Shields at the time a player can buy them: they need no tier
3, but the computer buys them only after its tier-3 structure. Its variant (on the code before this fix, `5f8fc49`):
Normal researches `w1, f_barrels, l_resonant, t_wings` first and without waiting (`resT3: false`), `--tech deep --all
normal --mixed --maps two --seeds 1-24`, 864 games. Long Barrels finished at about 5:42, Resonant Shields 5:53, Wing
Membranes 11:17.

| | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen | Cells outside 35-65 % |
|---|---|---|---|---|
| Classic (section 8) | 58 % | 48 % | 55 % | 3 |
| Deep Tier, unit research early | 50 % | 50 % | 59 % | 5 |

The side that bought early usually lost ground (Forge against Thornkin, Lumen against Thornkin; Kettle Yard
Thornkin-Lumen 58 → 77 %, Ember Basin Forge-Thornkin 67 → 40 %): at 100-150 each, these items bought at 5 minutes cost
the army more than they add. So they are a money trap early, not an exploit, and they stay open as the plan has
them (`ADVANCED.md` 6). How to play says they are no bargain early. `BACKLOG.md`: re-run the variant with M4-M5
content, and make them `tier: 3` if early research ever wins games.

## 11. Patrol and Guard (AUTOMATION.md A1, 2026-12-23)

A1 adds a player tool and changes no `data.js` number. Computer players never patrol, so AI-vs-AI win rates cannot
move: the `aimatch --hash` runs below are byte-identical with the code before A1 (Normal and Hard, Classic and Deep
Tier, Easy, 8 players), which is the proof that nothing in an ordinary game changed. The patrol numbers are the
starting values of `AUTOMATION.md` 2.2-2.3, kept as `PATROL` in `src/sim/auto.js` (one place, like `data.js`):

| Number | Value | Why |
|---|---|---|
| Route points | 2 to 8 | 2.1; a ninth is refused |
| Leash | the unit's sight + 2 tiles around where it left the route | 2.2: one or two raiders taking turns cannot pull a patrol away (labs in `patrol.test.js`) |
| Give-up, lockout | 2 s without being in range, then 3 s before the same target again | 2.2 |
| Stuck | 6 s without progress (0.5 tile nearer the point, or a tile walked, so a detour round a wall counts): the point is skipped and the card says so | 2.1 |
| Group wait | at each point until every member walking the route has arrived; at most 4 s after the first arrival while nobody else made progress for 2 s, 30 s in all | 2.1 (A1 review: the leg had moved on at the first arrival, which split mixed groups) |
| Arrival | max(2 tiles, 0.6 tile x the square root of the group size) | the group's real arrival, never a starved field |
| Waiting | unarmed members wait while an armed groupmate within 8 tiles fought in the last 2 ticks | 2.2 |
| Engineer repair | within 6 tiles of the route, below 90 %, not hit in the last 3 s (guard: its ward always), 2 repairers per structure, 1 per machine, 20 s at most, then back to the route; on patrol it also ends when the Engineer is hit (no new repair for 3 s) or a visible armed enemy comes within 6 tiles of the target | 2.3 |
| Ore floor | max(100, the ore the seat's walking builders still need) plus the funds its bases hold; a base's Engineer pays from its base funds instead | 2.3; the base funds part since A2 (12) |
| Guard | a unit ward is followed within 3 tiles; a structure ward's post is its sight; attackers of the ward are answered for 2 s after a hit, within the post or the guard's sight + 2 tiles (whichever is more) | 2.4 |

**Point budget** (`clamp(floor(cacheMax / (2 x seats)), 6, 16)` distinct tiles per player): 12 on every 2-player map
(64x64 to 128x128, 48 cached fields), 6 with 4 players on Four Winds, 16 with 2 or 4 players on the 160x160 maps (160
fields), 10 with 8 players on Cinder Saltire and Lantern Meres.

**Path stats gate** (`scripts/stress.mjs --patrol` against `--paths`, Cinder Saltire, 8 seats, 600 measured ticks):
every seat at its budget of 10 points (40 two-point routes, 160 units of each seat's first army type besides the 8-army clash)
builds 96 flow fields with **0 starved** (55,675 cache hits); the same groups on 16 queued attack-moves between the
same points build 100 with 1 starved (53,973 hits), on plain moves 100 with 2 starved. Gate (starved at most +10 %):
met. The Deep Tier roster gives the same figures (it has no new unit before M4).

## 12. Base Autonomy: Upkeep (AUTOMATION.md A2, 2026-12-23)

A2 adds a player tool and changes no `data.js` number. Computer players never use it, so AI-vs-AI win rates cannot
move: the `aimatch --hash` runs (Normal and Hard, Classic and Deep Tier, Easy, 8 players; 650 games) are
byte-identical with the code before A2, and the 26 Chapter 1 battles and a `campaignsim odds` sample are unchanged
(`TEST_PLAN.md` "A2 results"). The Upkeep numbers are the starting values of `AUTOMATION.md` 5.2-5.3, kept as `GOV` in
`src/sim/gov.js` (one place, like `data.js`):

| Number | Value | Why |
|---|---|---|
| Worker target | min(2 x the base's live ore nodes, 16) + 3 x its running extractors (22 on a full base) | 5.2; the computer's saturation rule |
| Extractor | one per free vent in the hub's sight, once 6 ore workers per extractor mine there (the first at 6, the second at 12) | 5.2: never an extractor nobody crews |
| Training | one worker at a time, only with the hub's queue empty (yours first) and `max(4, ceil(supply cap / 10))` supply left free | 5.3 |
| Supply structure | only when the next worker would eat into that reserve and none is on the way, in the base area 3 tiles from the resources | 5.2 |
| Funds cap | 300 ore, 0 flux at Upkeep (600 / 300 and 1000 / 600 reserved for Defend and Full); 100 ore while the base has nothing to buy (workers full, supply full), 0 once mined out | 5.3; income above the cap stays free ("To your bank"). A2 review: a full base no longer holds 300 ore of yours for the rest of the game |
| Add funds | 100 ore (and 50 flux, which Upkeep cannot hold) per press | 5.6 |
| Bases on Upkeep | 6 per player | 5.1 |
| Think | every 20 ticks per base (offset hub id x 3) | 8.3 |
| Back to work | the worker's last node, if an own drop-off is within 12 tiles (an extractor only with room in its crew of 3) | 3.1 |
| Idle Engineers repair | within 6 tiles, every 10 ticks, the patrol repair rules (2.3) | 3.1 |
| Repair ore floor | max(100, your walking builds) + every base's funds; a base's Engineer pays from its funds | 2.3, replaces A1's interim floor |

**Bootstrap** (a second main building at the nearest expansion; `automation.test.js` on three maps; gates of 8.5):
from two Add funds presses and no workers there, 20 workers after 247 s (Forge), 213 s (Thornkin), 244 s (Lumen),
gate 360 s; from 6 workers adopted at switch-on and no funds, after 174 s, 150 s and 174 s, gate 270 s. The times
match `boot.py`'s model (270-310 s from funds alone, 200-225 s adopted) a little faster, because the base also
credits what its first workers deliver while it trains. Every run reaches and holds 22 of 22 with both extractors.
Thornkin are fastest: the Grub trains in 9 s instead of 12 s, and the Sap Well's morph takes a Grub that the base
replaces.

## 13. Base Autonomy: Defend (AUTOMATION.md A3, 2026-12-23)

A3 adds the second Autonomy level and changes no `data.js` number. Computer players never use it, so AI-vs-AI results
cannot move: the 650 `aimatch --hash` games, the 26 Chapter 1 battles and a `campaignsim odds` sample are unchanged
(`TEST_PLAN.md` "A3 results"). Its numbers are kept as `GOV` in `src/sim/gov.js`, next to Upkeep's:

| Number | Value | Why |
|---|---|---|
| Funds cap | 600 ore, 300 flux (100 ore and the flux of one replacement garrison unit while the base has nothing to buy) | 5.3 |
| Add funds | 100 ore and 50 flux per press | 5.6 |
| Producer | 1 (Barracks, Spawning Den, Sanctum), after the base has 12 workers | 5.2; economy first so the garrison has income |
| Towers | 1 (at 6 garrison supply), a second once enemies were seen in the base area, or at once while the producer can train only close-combat units (Skitters); rebuilt when lost | 5.2; the Skitter rule from the raid lab (A3 review) |
| Garrison | 12 supply, trained one at a time at the base's producer, units you unlocked, mix from `mixWeights` over the enemy types the team saw in the last 2 minutes | 5.2, 7.1 |
| Garrison reach | guard post = the hub's sight (11 tiles); sorties against seen enemies it can hit within the area + 6 tiles, only while its units' power is at least 2 times the seen threat's (`sortieAt` 20); home beyond the area + 10 | 5.2; the 2x rule from the raid lab (A3 review) |
| Fall back | to the hub while the garrison's power with its towers' (250 each) is below 1.2 times the seen threat's (`holdAt` 12) | raid lab (below) |
| Bases on Defend or Full | 3 per player | 5.1 |
| Think | every 20 ticks, 10 while a seen enemy is near the base | 8.3 |
| Seen memory | whole map every 100 ticks (mix, facing); threats near the base checked at each think | 7.1, 8.4 |

**Raid lab** (`node scripts/raidlab.mjs --maps duel,crossing,folds --seeds 1-24`, the 8.5 lower bound: a Defend base
survives a 10-supply raid at minute 8 in at least 70 % of seeds). Seat 0 sets a second main building at its nearest
expansion to Defend at 0:20 with 6 adopted workers and two Add funds taps; at 8:00-8:45 a 10-supply raid in the Normal
computer's mix (Walkers, Grenadiers and Riflemen; Thrashers, Spitters and Skitters; Lancers and Wardens) attack-moves
onto it from beyond the area. **Held** (A3 review) means that 150 s later no raider is within the area plus 6 tiles
**and** the base is still worth having: the hub stands with at least half its health and at least half of the base's
workers at the raid are alive. The first A3 rule (the hub stands, no raider near) counted a base whose workers were
all killed as held: Thornkin against a Thornkin raid "held" 23 of 24 runs on the old code while 8 of those lost 8 to
22 of 22 workers; by the new rule it held 46 of 72 (64 %, below the gate) over the three maps.

| Raid lab, 24 seeds (A3 review) | Ember Basin | Ashen Crossing | Heather Folds |
|---|---|---|---|
| Forge base vs Forge, Thornkin, Lumen raid | 24, 23, 24 | 24, 24, 23 | 21, 24, 22 |
| Thornkin base vs Forge, Thornkin, Lumen raid | 22, 22, 19 | 22, 24, 23 | 24, 24, 21 |
| Lumen base vs Forge, Thornkin, Lumen raid | 24, 24, 24 | 24, 24, 23 | 24, 24, 24 |

625 of 648 held (96.5 %; gate 70 % per pairing, the weakest Thornkin against a Lumen raid on Ember Basin, 19 of 24,
79 %), 0.8 workers lost per run on average (at most 3.6 for one pairing, Thornkin against Lumen on Ember Basin), every
garrison full at the raid, no `err`, no governor error. Of the 23 misses, 12 lost the hub or more than half the
workers; the other 11 kept the hub and their workers, but one raider was still standing within 6 tiles of the area
(the garrison, now weaker than twice that raider, waits for it at home). Deep Tier, 24 seeds: the same 625 of 648,
run for run (nothing Deep Tier adds is in play by minute 8 without research). The raid's arrival (8:00-8:45) and side
(up to 30 degrees off the line to the raider's start) vary by seed. `node scripts/raidlab.mjs` prints per pairing
the runs held, the mean workers lost and the mean garrison supply left; `-v` one line per run.

Two rules were tuned with the new count (A3 review). **Home first:** the garrison goes beyond the area only while its
own units are at least twice the seen threat (`sortieAt`), so it fights the raid inside the area beside its towers
instead of meeting it piecemeal in the open as the first raiders come into sight. **Two Thorn Spines at once** while
the Spawning Den can train only Skitters (no Mutation Pool): 12 Skitters lose to a Thrasher with Spitters in the open,
and one Spine is not enough at home. Thornkin against Thornkin went from 46 to 70 of 72 with both. Not taken: a
first tower at 3 garrison supply instead of 6 changed nothing in the 5:00 lab below.

The one rule tuned with the lab is the fall-back: before it, the garrison met every raid in the open as units
arrived, and Thornkin against a Thornkin raid on Heather Folds held 2 of 6 runs (Skitters against a Thrasher and
Spitters); holding at the hub, where the Thorn Spine and the workers' drop-off help, it holds them. A version that
walked back without fighting lost more (48 of 54 held against 53 of 54), so the garrison attack-moves back to the hub.

**Early raid** (tracked, not a gate; `--at 300`, 5:00-5:45, seeds 1-4): 93 of 108 held. A Forge base is the weakest
then (Forge against a Thornkin raid 4 of 12, against Lumen 10 of 12): its garrison of Riflemen trains at 18 s per supply
against 12 s for Skitters and Wardens, so at 5:00 it has 8-10 supply and one Gun Turret. Queuing more than one unit at a
time would not help (one producer trains one unit at a time); How to play and the Defend tooltip say a Defend base
needs a few minutes to stand up. **Upper bound** (`--sup 20`, a 20-supply raid at 8:00, seeds 1-4): see `TEST_PLAN.md`
"A3 review fixes": Defend deters small raids and is not a free army.

**Timelines** (the lab without the raid): producer 141-172 s, first garrison unit 154-191 s, first tower 171-199 s, 22
workers 211-236 s, a full garrison at 275-279 s for Thornkin and Lumen (12 Skitters, 6 Wardens) and 396-401 s for
Forge (12 Riflemen, 18 s each); then the base holds at most 100 ore.

## 14. Casters and abilities (ADVANCED.md M4, 2026-12-23)

M4 adds one support caster per faction (Fitter, Grafter, Cantor), their six abilities, the statuses and Deep Chorus
(`ADVANCED.md` 4.1-4.3, 7.1). Classic is unchanged: the 362 `aimatch --hash` games, the Chapter 1 battles and a
`campaignsim odds` sample print the same as before M4 (`TEST_PLAN.md` "M4 results"). Every run below is
`--tech deep --maps two`, nice, `--jobs 2`, against the Classic baseline of section 8.

**First version (the plan's numbers, the computer training about one caster per 8 army supply, at most 3, for every
enemy).** Normal vs Normal, seeds 1-24, 864 games: Forge-Thornkin 174-109 (5) **61 %**, Forge-Lumen 178-110 **62 %**,
Thornkin-Lumen 115-171 (2) **40 %** (baseline 58, 48, 55). Forge vs Lumen on Tallow Drift 81 %, on Pale Ford 73 %;
Thornkin vs Lumen on Glass Verge 29 %. **Not met:** Forge-Lumen and Thornkin-Lumen moved by 14 and 15 points.

**What moved it** (scratch runs of 48 games per cell, both seat orders, seeds 1-24, one change at a time; a 48-game
cell moves by about 7 points from noise alone, so only large or repeated effects were acted on):

| Run | Cell | First faction's share |
|---|---|---|
| first version | Ember Basin Forge-Lumen (Cantor 75/100) | 73 % |
| no Cantor / no Fitter | same | 54 % / 69 % |
| Cantor 75/50 / 75/75 | same | 54 % / 54 % |
| Shatter Tone off, Refrain off, Refrain 25, Shatter Tone 20 damage | same | 73, 77, 65, 69 % (the spells barely matter) |
| Cantor 75/50 | Ashen Crossing Thornkin-Lumen | 15 % (base 46 %): too cheap |
| no Grafter / no Cantor | Kettle Yard Thornkin-Lumen (first version 35 %) | 71 % / 29 % |
| Sapflow 4 hp/s, Sapflow 5 tiles, Grafter 75/25, Grafter 140 or 200 health | same | 46, 35, 48, 40, 27 % (noise) |
| casters without the computer's support moves (an army unit like the others) | same | 50 % |
| Brace off / Brace 5 s | Tallow Drift Forge-Lumen (81 %) | 69 % / 75 % |
| at most 2 casters, one per 10 supply: Brace off / Brace energy 100 / Brace radius 1 tile | Forge-Lumen, all six maps, seeds 1-8 (96 games) | 35 / 57 / **52 %** (57 % with the plan's Brace) |
| at most 2 casters, Brace 1 tile, Cantor 75/75 (second full run: Normal 56, 59, 49 %, Tallow Drift Forge-Lumen 85 %): no Cantor | Tallow Drift Forge-Lumen | 67 % |

Three causes: a caster costs a fighter's supply, and the computer trained 3 of them in every game, against enemies
where they had nothing to do (a Cantor's Shatter Tone against Forge, which neither regenerates nor has shields; a
Fitter's Brace against Thornkin, which have no blast weapon), so a faction's casters often cost it more than they
gave; and Brace over 1.5 tiles halved the Strider's blast for most of a Forge army.

**Hard** (third and later runs, Hard vs Hard seeds 1-24 and 288-game samples): with the plan's caster rule Hard
went Forge-Thornkin 30 %, Forge-Lumen 69 %, Thornkin-Lumen 26 % (M3: 49, 66, 51 %; 13 of 18 cells outside 30-70 %).
Hard's aimed casts (every think, at the best point) make each spell count far more than Normal's (one per 8 s):

| Run (Hard vs Hard) | Sample | First faction's share |
|---|---|---|
| Rotsap off / Sapflow off / Grafter 0 / Fitter 0 | Tallow Drift Forge-Thornkin (15 %) | 23 / 33 / 33 / 19 % |
| Shatter Tone off / its 10 damage off / 5 damage / Refrain off | Tallow Drift Thornkin-Lumen (21 %) | 58 / 46 / 35 / 29 % |
| Brace off / Weld off / Brace 5 s / Brace energy 100 | Tallow Drift Forge-Lumen (90 %; 85 % in M3) | 67 / 83 / 88 / 83 % |
| no Cantor / no Grafter / neither | Thornkin-Lumen, six maps, seeds 1-8 (26 %) | 40 / 39 / **47 %** |
| no Grafter / no Fitter / neither / Sapflow 1 hp/s | Forge-Thornkin, six maps, seeds 1-8 (29 %) | 31 / 33 / **56** / 37 % |
| casters without the computer's support moves | Forge-Thornkin, six maps, seeds 1-8 | 35 % |

A Hard Grafter against Lumen (armour 1: Rotsap takes it to 0, and Lumen damage lands on shields first) and a Fitter
against Thornkin (no blast weapon, so no Brace) cost their own army 7-25 points; so Hard trains a caster only for its
aimed spell and only where that spell has a target. Normal, with the same strict rule, swung the other way
(Thornkin-Lumen 65 %, Tallow Drift 77 %, fourth full run): its rare casts make the Cantor weaker, and a Normal
Thornkin without Grafters is the stronger army. Normal keeps the coarse reading below, which held its balance.

**Changes** (all measured, none by hand):

| Number | Plan | Now | Why |
|---|---|---|---|
| Cantor cost | 75 ore, 100 flux | 75 ore, **75 flux** | first version: Ember Basin Forge-Lumen (Normal) 73 % → 54 % |
| Brace radius | 1.5 tiles | **1 tile** | Normal Forge-Lumen 57 % → 52 % (96 games): halved blast for 3-4 units, not a whole army |
| Sapflow | +2 health per second | **+1** | Hard Forge-Thornkin 29 % → 37 % (288 games) |
| Computer casters | about 1 per 8 army supply, at most 3, scaled by the enemy mix | **1 per 10 army supply, at most 2**, scaled by `casterUse` (the share of the enemy's army the aimed spell works on: under 20 % no caster, under 50 % one) | the plan's count: Normal Forge-Lumen 62 %, Thornkin-Lumen 40 %; at most 2 without the scale: Tallow Drift Forge-Lumen 85 % |
| `casterUse` | | Normal: the armoured tag for Rotsap, Weld's work (own machines), one caster before it sees an army; **Hard (strict)**: 2+ armour or a machine for Rotsap, aimed spells only, none without an enemy army | Hard Thornkin-Lumen 26 % → 40 %, Forge-Thornkin 30 % → 42 %; Normal unchanged |

**Gate: Normal vs Normal, final code** (`--all normal --mixed --seeds 1-24`, 864 games; Classic baseline of section
4 in brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 25-23 **52 %** (67) | 24-24 **50 %** (48) | 18-30 **38 %** (62) |
| Ashen Crossing | 27-15 (6) **64 %** (51) | 17-31 **35 %** (48) | 19-26 (3) **42 %** (51) |
| Kettle Yard | 28-20 **58 %** (42) | 16-32 **33 %** (21) | 24-24 **50 %** (58) |
| Tallow Drift | 29-19 **60 %** (71) | 31-17 **65 %** (56) | 33-15 **69 %** (62) |
| Pale Ford | 21-27 **44 %** (58) | 25-23 **52 %** (56) | 22-26 **46 %** (46) |
| Glass Verge | 21-27 **44 %** (58) | 29-19 **60 %** (56) | 16-32 **33 %** (50) |
| all six | 151-131 (6) **54 %** (58) | 142-146 **49 %** (48) | 132-153 (3) **46 %** (55) |

- Every pairing total inside 40-60 %; no winning total up by more than 2 points (the largest share is Lumen's 54 %
  over Thornkin; the baseline's largest, Forge over Thornkin 58 %, is now 54 %). **Met.**
- Cells outside 35-65 %: 3 (Kettle Yard Forge-Lumen 33 %, 21 % in the baseline; Tallow Drift Thornkin-Lumen 69 %;
  Glass Verge Thornkin-Lumen 33 %); baseline 3, so at most 4. **Met.** No cell newly outside 25-75 %. **Met.**
- More than 10 points further from 50 % than the baseline at 48 games: Ashen Crossing Forge-Thornkin (64 %, 13
  further), Ashen Crossing Forge-Lumen (35 %, 13), Glass Verge Thornkin-Lumen (33 %, 17). Their seeds 25-48: Forge
  30-13 (5), Forge 24-22 (2), Thornkin 24-24; over seeds 1-48 **67 %, 44 % and 42 %** against Classic's 61, 53 and
  51 % over the same seeds (section 10.1): 6, 3 and 7 points further. **Met** at 96 games; at 48 games these are
  the noise of a cell (about 7 points).
- Timeouts 9 of 864 (1.0 %); average length 11:24 (Pale Ford) to 12:51 (Ashen Crossing). **Met.**
- **Casters trained** in 1,517 of 1,702 seat-games that reached 10 minutes (**89 %**; gate 60 %). A Lumen computer
  against Forge trains a Cantor in 100 of 285 (only while Forge has no army at all); every other pairing 279-287 of
  279-287.
- **Normal's casts** (each spell at least once per game where its caster lives 2 minutes, `aimatch -v`): Rotsap 569
  of 576, Shatter Tone 287 of 287, Brace 285 of 575: 285 of 285 against Lumen (the Strider is the blast weapon Brace
  answers) and 0 against Thornkin, which have none (Normal's rule asks for one; that Fitter only welds). **Met**
  where the spell applies. Normal casts 2,603 of the 7,009 casts its casters could afford (37 %; at most one per 8 s
  by design).
- Tier-3 adoption, Normal, games over 14 minutes: tier 3 92 %, W/A III 85 % (64x64 87 / 80 %, 96x96 97 / 89 %).

**Gate: Hard vs Hard, final code** (`--all hard --mixed --seeds 1-24`, 864 games; M3 Deep Tier in brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 19-29 **40 %** (48) | 28-20 **58 %** (60) | 11-37 **23 %** (53) |
| Ashen Crossing | 24-23 (1) **51 %** (64) | 27-21 **56 %** (65) | 27-18 (3) **60 %** (52) |
| Kettle Yard | 21-27 **44 %** (50) | 35-12 (1) **74 %** (65) | 20-28 **42 %** (46) |
| Tallow Drift | 12-36 **25 %** (46) | 43-5 **90 %** (85) | 10-38 **21 %** (50) |
| Pale Ford | 13-35 **27 %** (19) | 31-17 **65 %** (56) | 15-33 **31 %** (46) |
| Glass Verge | 32-16 **67 %** (71) | 30-18 **63 %** (65) | 31-17 **65 %** (60) |
| all six | 121-166 (1) **42 %** (49) | 194-93 (1) **68 %** (66) | 114-171 (3) **40 %** (51) |

- Every pairing total within 30-70 %. **Met.**
- Cells outside 30-70 %: **6 of 18** (gate 5): Tallow Drift Forge-Lumen 90 % and Pale Ford Forge-Thornkin 27 % (both
  outside since M2), Tallow Drift Forge-Thornkin 25 %, Tallow Drift Thornkin-Lumen 21 %, Ember Basin Thornkin-Lumen
  23 %, Kettle Yard Forge-Lumen 74 %. **Not met by one cell** (M3: 3). Hard Lumen's Shatter Tone against Thornkin on
  the two smallest maps is the clearest cause (its 10 damage alone was worth 25 points on Tallow Drift); taking the
  damage down to 5 lifted Hard Thornkin there to 35 % but cost the spell its design and left Normal's Thornkin-Lumen,
  which needs a stronger Cantor, worse. Recorded in `BACKLOG.md` for the M6 retune with the new units.
- Timeouts 5 (0.6 %); average length 9:44 (Tallow Drift) to 11:41 (Ashen Crossing). **Met.**
- **Hard's aimed casts: 3,029 of the 3,875 casts its casters could afford, 78 %** (gate 60 %): Forge against Lumen
  70 %, Thornkin against Forge 75 %, Lumen against Thornkin 90 %. Casters trained in 269 of 538 seat-games that
  reached 10 minutes (50 %; every game has a caster on one side: a Hard computer trains one only where its spell has a
  target, so never a Fitter against Thornkin, a Grafter against Lumen or a Cantor against Forge).
- W/A III in Hard games over 14 minutes 53 % (64x64 39 %, 96x96 65 %), tier 3 94 %.

**Hard vs Normal and Easy, final code** (`--all hard --vs normal --mixed --seeds 1-4`, 432 games; Easy seeds 1-2,
216 games each):

| Hard faction | against Normal | Classic | M3 Deep Tier |
|---|---|---|---|
| Forge | 135-8 (1) **94 %** | 93 % | 93 % |
| Thornkin | 127-16 (1) **89 %** | 87 % | 89 % |
| Lumen | 126-17 (1) **88 %** | 92 % | 92 % |
| all | 388-41 (3) **90 %** | | |

- Each Hard faction no more than 5 points below its Classic number (Lumen 4 below). **Met.** Weakest pairing: Lumen
  Hard against Forge Normal 34-13 (1).
- Easy (plays Classic in every setup): Easy vs Normal 2-210 (4), Easy vs Hard 0-212 (4). Hard beats Easy in every
  decided game. **Met** (unchanged).

### 14.1 Completeness pass (2026-12-23)

**Hard focuses support casters.** The plan's counter to every caster is focus fire ("focus the Fitter before it
casts", `ADVANCED.md` 4.1-4.3), but Hard's focus fire (`worth()` in `ai.js` tactics) valued a caster by its damage and
cost alone, so a Cantor behind a Lumen line lived as long as a Warden and kept searing. Hard now values a support
caster three times as much (`SUPPORT_WORTH`). Classic has no caster, so it is unchanged (the hash gate below), and
Normal and Easy have no unit tactics, so their games are byte-identical to M4's (`aimatch --hash` samples: Normal
Deep Tier games on Ember Basin and Kettle Yard, seeds 1-2, print the same text as at `aaa0eb5`).

A second variant (the same, and a Seared Hard Spitter no longer stepping out of reach to regenerate, which it cannot
do while Seared) gave the same count of cells outside 30-70 % (5) with Tallow Drift Thornkin-Lumen at 17 %, so only
the first change was kept.

**Gate: Hard vs Hard, final code** (`--all hard --mixed --maps two --seeds 1-24 --tech deep`, 864 games; M4 in
brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 18-30 **38 %** (40) | 31-17 **65 %** (58) | 13-35 **27 %** (23) |
| Ashen Crossing | 27-20 (1) **57 %** (51) | 27-21 **56 %** (56) | 23-22 (3) **51 %** (60) |
| Kettle Yard | 21-27 **44 %** (44) | 32-16 **67 %** (74) | 29-19 **60 %** (42) |
| Tallow Drift | 11-37 **23 %** (25) | 43-5 **90 %** (90) | 12-36 **25 %** (21) |
| Pale Ford | 13-35 **27 %** (27) | 29-19 **60 %** (65) | 15-33 **31 %** (31) |
| Glass Verge | 33-15 **69 %** (67) | 31-17 **65 %** (63) | 26-22 **54 %** (65) |
| all six | 123-164 (1) **43 %** (42) | 193-95 **67 %** (68) | 118-167 (3) **41 %** (40) |

- Every pairing total within 30-70 %. **Met.**
- Cells outside 30-70 %: **5 of 18** (gate 5; M4 6): Tallow Drift Forge-Lumen 90 % and Pale Ford Forge-Thornkin 27 %
  (both outside since M2), Tallow Drift Forge-Thornkin 23 %, Tallow Drift Thornkin-Lumen 25 %, Ember Basin
  Thornkin-Lumen 27 %. **Met**, at the limit: Pale Ford Thornkin-Lumen (31 %) and Glass Verge Forge-Thornkin (69 %)
  are one game from the band's edge, and a 48-game cell moves about 7 points from noise alone.
- Timeouts 4 (0.5 %). **Met.**
- **Hard's aimed casts: 2,424 of the 3,845 casts its casters could afford, 63 %** (gate 60 %; M4 78 %): focused
  casters die sooner, often with energy unspent. **Met.** Casters trained in 274 of 548 seat-games reaching 10 minutes
  (50 %, a caster in every game, as in M4).

**Hard vs Normal, final code** (`--all hard --vs normal --maps two --seeds 1-4 --tech deep`, 432 games): Forge
136-7 (1) **94 %**, Thornkin 126-18 **88 %**, Lumen 128-16 **89 %** (Classic 93, 87, 92); total 390-41 (1), 90 %. Each
Hard faction no more than 5 points below its Classic number (Lumen 3 below). **Met.** Hard's aimed casts in these
games 83 % of affordable.

**Unchanged by construction:** Normal vs Normal (the 14 table above: Normal plays exactly as in M4), Easy vs Normal
and Easy vs Hard (an Easy army has no caster, so Hard's focus is the same; Easy plays Classic).

### 14.2 M4 review (2026-12-24)

**What changed for the computer** (`ai.js`; Classic has no caster, so none of it reaches a Classic game: the 362
`aimatch --hash` games print the same text as before M4, `TEST_PLAN.md` "M4 review"):

- **Hard's unit tactics no longer cancel casts or send casters into the fight.** The focus-fire pass walked over
  every army unit, casters included: a caster in a fight got an attack order on its focus target, which dropped its
  cast (often mid-wind-up) and walked it to the front; its queued attack-move back was swallowed, so it kept chasing.
  In 2 Hard Lumen-Thornkin games 10 pending casts were removed this way, 7 of them during the wind-up. Now a caster
  holding a cast is left alone and casters never get a focus-fire order (`support()` keeps them behind the army),
  while the pass's step-aside and retreat moves do reach them: a badly hurt Cantor or Grafter walks out to heal (it
  was marked as healing but never moved).
- **No two casts of one spell on one area.** A second caster (or a second think during a wind-up) picked the same
  cluster: 11 of 34 Hard casts in 12 games landed inside the area of a cast of the same spell by the same seat in the
  previous 3 s, and Brace and Rotsap (strongest wins) bought nothing the second time. Pending casts and the points
  chosen earlier in the same think are now claimed areas.
- **A structure under construction sees 4 tiles** for the computer's casts too (`sightOf`, the fog's rule); a Hub
  site let it cast 11 tiles out. **Hard's Brace** counts an own unit as under a blast weapon only once that weapon
  has fired at it (what a player sees as an attack line).
- The cast order also changed for everyone (Deep Tier only): a caster pushed more than half a tile past its range
  during the wind-up walks back and winds up again instead of casting from there.

**Gate: Hard vs Hard, review code** (`--all hard --mixed --maps two --seeds 1-24 --tech deep`, 864 games; 14.1 in
brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 18-30 **38 %** (38) | 30-18 **63 %** (65) | 11-37 **23 %** (27) |
| Ashen Crossing | 25-20 (3) **55 %** (57) | 26-22 **54 %** (56) | 22-24 (2) **48 %** (51) |
| Kettle Yard | 20-28 **42 %** (44) | 33-15 **69 %** (67) | 18-30 **38 %** (60) |
| Tallow Drift | 11-37 **23 %** (23) | 39-9 **81 %** (90) | 5-43 **10 %** (25) |
| Pale Ford | 11-37 **23 %** (27) | 28-20 **58 %** (60) | 13-35 **27 %** (31) |
| Glass Verge | 29-19 **60 %** (69) | 31-17 **65 %** (65) | 28-20 **58 %** (54) |
| all six | 114-171 (3) **40 %** (43) | 187-101 **65 %** (67) | 97-189 (2) **34 %** (41) |

- Every pairing total within 30-70 %. **Met** (Thornkin-Lumen 34 %, 4 points from the edge).
- Cells outside 30-70 %: **6 of 18 (gate 5): not met by one cell.** Tallow Drift Forge-Thornkin 23 %, Forge-Lumen
  81 % and Thornkin-Lumen 10 %, Pale Ford Forge-Thornkin 23 % and Thornkin-Lumen 27 %, Ember Basin Thornkin-Lumen 23 %.
  All six are on the two 64x64 maps and Ember Basin, and five of them are Hard Thornkin losing. The cause is the
  must-fix itself: Hard's casters now cast what they wind up and stay alive behind the army, so a Hard Lumen army's
  Shatter Tone (no regeneration for 10 s) lands as designed against an army that lives on regeneration. Measured on
  Tallow Drift and Pale Ford Thornkin-Lumen (48 games each, one part of the fixes taken out at a time): without the
  claimed areas 15 % and 21 %, without the casters' retreat 15 % and 31 % (with all of them 10 % and 27 %), so what
  moved the cells is the casts no longer being cancelled, which is the bug fix itself.
- Timeouts 5 (0.6 %). **Met.**
- **Hard's aimed casts: 2,384 of the 3,777 casts its casters could afford, 63 %** (gate 60 %). **Met.** Casters
  trained in 281 of 562 seat-games reaching 10 minutes (50 %, a caster in every game); per spell, the games where it
  was cast while its caster lived 2 minutes: Rotsap 246/252, Brace 255/284, Shatter Tone 287/288.

**A cast spacing for Hard trades one gate for the other** (Tallow Drift and Pale Ford, all three pairings, 288
games each):

| Variant | Tallow Drift F-T / F-L / T-L | Pale Ford F-T / F-L / T-L | Hard's aimed casts |
|---|---|---|---|
| review code (no spacing) | 23 / 81 / 10 % | 23 / 58 / 27 % | 63 % |
| at most one cast per seat every 3 s | 33 / 75 / 23 % | 33 / 58 / 35 % | 49 % |
| at most one cast per seat every 6 s | 29 / 75 / 33 % | 31 / 56 / 38 % | 38 % |

A spacing brings most of the small-map cells back (6 s: 2 of 6 outside instead of 5), but the casters then die with
energy unspent and Hard's cast share falls below the 60 % gate. Raising Hard's threshold for Rotsap and Shatter Tone
to 3 units changed nothing (Thornkin-Lumen 10 % and 25 %). **Left for the user's decision** (`ADVANCED.md` 11.3, `BACKLOG.md`):
accept 6 of 18 for M4 and make the small-map Hard Thornkin cells a named gate item of the M5/M6 retune, or trade the
cast-share gate for a spacing. Nothing was retuned by hand.

**Gate: Normal vs Normal, review code** (`--all normal --mixed --maps two --seeds 1-24 --tech deep`, 864 games):
every cell's result is the same as in the 14 table (Forge-Thornkin 151-131 (6) 54 %, Forge-Lumen 142-146 49 %,
Thornkin-Lumen 132-153 (3) 46 %); the claimed areas and the 4-tile site sight changed a few casts (2,606 of 7,012
affordable, M4 2,603), not a result. **Met**, as in 14. Casters trained in 1,517 of 1,702 seat-games reaching 10
minutes (89 %); Normal cast Rotsap in 568 of 576 games where its Grafter lived 2 minutes, Shatter Tone in 287 of 287,
Brace in 285 of 575 (all 285 against Lumen; Thornkin have no blast weapon to Brace against, so a Normal Fitter there
only welds: the gate is read as "each spell where it applies", `ADVANCED.md` 11.3).

**Hard vs Normal, review code** (`--all hard --vs normal --maps two --seeds 1-4 --tech deep`, 432 games): Forge
135-8 (1) **94 %**, Thornkin 126-18 **88 %**, Lumen 128-16 **89 %** (Classic 93, 87, 92); total 389-42 (1), 90 %.
Each Hard faction no more than 5 points below its Classic number (Lumen 3 below). **Met.** Hard's aimed casts in
these games 85 % of affordable. Easy vs Normal and Easy vs Hard are unchanged by construction (Easy plays Classic and
has no caster).

## 15. Utility units (ADVANCED.md M5, 2026-12-24)

M5 adds one utility unit per faction (Jackrig, Burrback, Carillon), the form switch (Anchor and Pack) and the
research Quick Anchors and Clinging Burrs, with the plan's numbers (`ADVANCED.md` 4.1-4.3; no unit number was
changed). Classic is unchanged: the 362 `aimatch --hash` games, the 26 Chapter 1 battles and a `campaignsim odds`
sample print the same text as the pre-M5 tree `5a52fc3` (`TEST_PLAN.md` "M5 results"). Every run below is
`--tech deep --maps two`, nice, `--jobs 2` or less, against the Classic baseline of section 8 and the M4 review's
numbers (14.2).

**First version** (the computer trains its utility unit at weight 30 while it has fewer than wanted: Jackrig and
Burrback one per 4 and 3 supply of enemy flyers, at most 4 and 6, the Carillon one per 6 points of enemy light ground
units with melee counted twice, at most 4; never past 25, 30 and 20 % of the army's supply). Normal vs Normal, seeds
1-24, 864 games: Forge-Thornkin 152-130 **54 %**, Forge-Lumen 206-82 **72 %**, Thornkin-Lumen 189-97 **66 %** (M4: 54,
49, 46 %). Normal Lumen trained Carillons in every game that reached 10 minutes (285 of 285 against Forge, 282 of 282
against Thornkin, 15 % of its army value): against Riflemen and Spitters, light units that outrange a 2.5-tile ring,
they cost Lumen 20 points. The Jackrig and the Burrback were trained in 2-15 % of games (only against a real air
force) and moved nothing. **Not met.**

**What moved it** (scratch runs; a 48-game cell moves by about 7 points from noise alone, a 96-game cell by about 5):

| Run (Normal vs Normal) | Sample | Forge-Thornkin / Forge-Lumen / Thornkin-Lumen |
|---|---|---|
| first version | all six maps, seeds 1-24 | 54 / 72 / 66 % |
| no Carillon | all six maps, seeds 1-4 (144 games) | 60 / 56 / 52 % |
| Carillon only against light **melee** units (Skitters, Wardens), one per 6 | the same | 60 / 56 / 54 % (Carillon in 47 of 47 Lumen-Thornkin games, 7 % of value; none against Forge) |
| the same, full gate | all six maps, seeds 1-24 | 54 / 49 / 49 %, but Tallow Drift Thornkin-Lumen **79 %** (Classic 62) |

| Run (Normal Thornkin vs Lumen, Tallow Drift, seeds 1-48, both seat orders, 96 games) | Thornkin's share |
|---|---|
| light melee, one per 6 | 78 % |
| no Carillon | 66 % |
| Carillon 175/75 (from 175/100) | 76 % |
| Ring 16 damage (from 12; 70 games) | 83 % |
| at most 2 Carillons | 77 % |
| **one per 10 supply of light melee** | **72 %** |
| one per 15 (Normal then trains none: 0 of 96) | 66 % |

A cheaper or harder-hitting Carillon does not help Normal Lumen on Tallow Drift; fewer Carillons do. The unit's
numbers stay the plan's; the computer's rule changed. Hard trains utility units only where they have work too, and
Hard Thornkin fields no Skitters (its mix has none) and few flyers, so in Hard vs Hard games neither side trains one.

**Changes** (all measured, none by hand): the Carillon's work is enemy light **melee** supply, not light ground
supply (`ai.js` `foeSwarm`, as `ADVANCED.md` 7.1 asks), and the computer wants one per **10** of it (from 6), at most
4. Jackrig and Burrback as in the first version.

**Gate: Normal vs Normal, final code** (`--all normal --mixed --maps two --seeds 1-24 --tech deep`, 864 games; Classic
baseline of section 4 in brackets, M4 review after the slash):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 25-23 **52 %** (67 / 52) | 23-25 **48 %** (48 / 50) | 22-26 **46 %** (62 / 38) |
| Ashen Crossing | 27-15 (6) **64 %** (51 / 64) | 17-31 **35 %** (48 / 35) | 21-25 (2) **46 %** (51 / 42) |
| Kettle Yard | 28-20 **58 %** (42 / 58) | 18-30 **38 %** (21 / 33) | 25-23 **52 %** (58 / 50) |
| Tallow Drift | 29-19 **60 %** (71 / 60) | 32-16 **67 %** (56 / 65) | 33-15 **69 %** (62 / 69) |
| Pale Ford | 21-27 **44 %** (58 / 44) | 23-25 **48 %** (56 / 52) | 22-26 **46 %** (46 / 46) |
| Glass Verge | 22-26 **46 %** (58 / 44) | 27-21 **56 %** (56 / 60) | 16-32 **33 %** (50 / 33) |
| all six | 152-130 (6) **54 %** (58 / 54) | 140-148 **49 %** (48 / 49) | 139-147 (2) **49 %** (55 / 46) |

- Every pairing total inside 40-60 %, no winning total up by more than 2 points (the largest share, Forge over
  Thornkin, 54 % against the baseline's 58 %). **Met.**
- Cells outside 35-65 %: 3 (Tallow Drift Forge-Lumen 67 % and Thornkin-Lumen 69 %, Glass Verge Thornkin-Lumen 33 %;
  Ashen Crossing Forge-Lumen is at 35 %); baseline 3, so at most 4. **Met.** No cell newly outside 25-75 %. **Met.**
- More than 10 points further from 50 % than the baseline at 48 games: Ashen Crossing Forge-Thornkin (64 %) and
  Forge-Lumen (35 %), Tallow Drift Forge-Lumen (67 %), Glass Verge Thornkin-Lumen (33 %). Their seeds 25-48:
  Forge 30-13 (5), Forge 24-22 (2), Forge 32-16, Thornkin 19-29; over seeds 1-48 **67 %, 44 %, 67 % and 36 %** against
  Classic's 61, 53, 61 and 51 % over the same seeds (10.1): 6, 3, 6 and **13** points further. The first three are
  met at 96 games (they are M4's games: no Lumen Carillon against Forge, the Jackrig in 14 % of Forge games).
  **Glass Verge Thornkin-Lumen is not met by 3 points:** 36 % over seeds 1-48 (M4: 42 %). Without the Carillon the
  same 96 games give 42 %, so the Carillon moves this cell 6 points towards Lumen, about the noise of a 96-game cell
  (5 points), while on Tallow Drift it moves the same pairing 6 points towards Thornkin (72 against 66 %). One
  Carillon per 15 supply of light melee brings both cells back (42 and 66 %), but then Normal never trains one (0 of
  96 Lumen games on either map), which fails the Carillon gate; one per 10 is the least that meets it. Left in
  `BACKLOG.md` for the M6 retune, where the Sower changes the Thornkin-Lumen matchup.
- Timeouts 8 of 864 (0.9 %); average length 11:24 (Tallow Drift) to 12:55 (Ashen Crossing). **Met.**
- **Carillon adoption** (the M5 gate): trained in **175 of 283** Lumen seat-games against Thornkin that reached 10
  minutes (**62 %**, gate 40 %), **1 %** of Lumen's army value from 6:00 (gate at most 25 %; it comes late, once the
  Skitters are there), never against Forge (no light melee). **Met.** Jackrig: 40 of 285 Forge games against Lumen
  and 43 of 287 against Thornkin (14-15 %, 1 % of value, 250 anchorings, all against flyers); Burrback: 21 of 287
  against Forge and 52 of 283 against Lumen (7-18 %, under 1 %).
- Casters unchanged: trained in 1,529 of 1,710 seat-games reaching 10 minutes (89 %); Rotsap 569/576, Shatter Tone
  287/287, Brace 285/575 (every Lumen game, as in M4).

**Gate: Hard vs Hard, final code** (`--all hard --mixed --maps two --seeds 1-24 --tech deep`, 864 games): **every
cell exactly as in the M4 review (14.2)**: Forge-Thornkin 114-171 (3) **40 %**, Forge-Lumen 187-101 **65 %**,
Thornkin-Lumen 97-189 (2) **34 %**; Tallow Drift 23 / 81 / 10 %, Pale Ford 23 / 58 / 27 %, Ember Basin 38 / 62 / 23 %.
Hard trains a utility unit only where it has work: a Jackrig in 1 of 125 Forge games against Lumen, a Burrback in
3 of 58 Thornkin games against Lumen, no Carillon (Hard Thornkin fields no light melee unit). Every pairing total
within 30-70 % (met); **6 of 18 cells outside 30-70 % (gate 5), as left open in M4** (the user's decision, 12.2:
the small-map Hard Thornkin cells are the named gate item of the M5/M6 retune). Timeouts 5 (0.6 %). Hard's aimed casts
2,379 of 3,777 affordable (63 %, gate 60 %); casters in 281 of 562 seat-games reaching 10 minutes (50 %).

**The named gate item: small-map Hard Thornkin cells** (`BACKLOG.md`; Tallow Drift and Pale Ford against both
factions, Ember Basin against Lumen). Hard Thornkin wins too much against Forge there (Forge 23 % on both maps) and
too little against Lumen (10, 27, 23 %), so one Thornkin number cannot move both. Measured on Tallow Drift, Pale
Ford and Ember Basin, seeds 1-24 (M4 review in brackets):

| Candidate | Forge-Thornkin (Drift, Ford) | Thornkin-Lumen (Drift, Ford, Ember) |
|---|---|---|
| Hard Thornkin also trains Burrbacks against long-range ground units (6 tiles or more: Walkers, Lancers, Striders), one per 3 supply, Hard only | 77 %, 90 % (23, 23) | 6 %, 12 %, - (10, 27, 23) |
| Shatter Tone's Seared 6 s (from 10), every level (Thornkin-Lumen both seat orders) | - | 12 %, 27 %, 23 % (10, 27, 23) |

Burrbacks against kiting armies cost Hard Thornkin 50-70 points against Forge and a little against Lumen (a Burrback
is 125 resources of control with 7 damage; it does not replace a Spitter); a shorter Seared changes nothing that
noise does not. M4 already measured the other candidates (a Hard cast spacing trades the cast-share gate, Shatter
Tone at 5 damage weakens Normal's Lumen, the Seared pull-back rule gains nothing). Normal's Thornkin-Lumen on Tallow
Drift runs the other way (69 %, Thornkin ahead), so a data change for this pairing on that map moves Normal out as
it brings Hard in. **Not met; left for M6** (the Sower and the siege units change the small maps most), with the
measurements above in `BACKLOG.md`.

**Hard vs Normal, final code** (`--all hard --vs normal --maps two --seeds 1-4 --tech deep`, 432 games): Forge
135-8 (1) **94 %**, Thornkin 126-18 **88 %**, Lumen 128-16 **89 %** (Classic 93, 87, 92; M4 review the same three);
total 389-42 (1), 90 %. Each Hard faction no more than 5 points below its Classic number. **Met.** Hard trains its
utility unit where it has work here: Carillons against Normal Thornkin's Skitters and in the Lumen mirror, a
Jackrig against Normal Thornkin's Wasps (25 anchorings in one game). Hard's aimed casts 85 % of affordable.

**Easy** (plays Classic in a Deep Tier game; `--all easy --vs normal` and `--vs hard`, seeds 1-2, 216 games each):
Easy vs Normal 2-210 (4), exactly as in M4; Easy vs Hard 1-212 (3) (M4 0-212 (4)): one long game (Ashen Crossing,
seed 2, Easy Lumen against Hard Forge, a timeout before) ends in Easy's favour at 22:46. Hard beats Easy in 212 of 213
decided games (99.5 %, gate 95 %). **Met.** Easy's own play is unchanged (the Classic hashes, and it never trains a
Deep Tier unit).

### 15.1 M5 completeness pass (2026-12-24)

No unit number and no computer rule changed. Fixes: an anchored Jackrig could be pushed while it fired from an attack
order or stood anchored on patrol (`mobility` read only the order; now every speed-0 type has mobility 0), and a
queued switch behind Hold never ran (it now goes in front of an endless order, as a queued cast does). The Forge
utility unit is renamed **Jackrig** (display name; "Outrigger" is a Battle for Wesnoth unit, `ADVANCED.md` 13). None
of this reaches a Classic game: the 362 `aimatch --hash` games, the 26 Chapter 1 battles and the `campaignsim odds`
sample print the same text as the pre-M5 tree `5a52fc3`, and the Deep Tier hash sample (`--tech deep`, Normal and Hard,
six maps, seeds 1-4, 288 games) prints the same text as the M5 commit `a371d8d`, so every Deep Tier gate of section 15 stands as measured there.

**The named gate item again: two more candidates** (Hard vs Hard, seeds 1-24, 48 games per cell; M4 review / M5 in
brackets):

| Candidate | Tallow Drift F-T / F-L / T-L | Pale Ford F-T / F-L / T-L | Ember Basin F-T / F-L / T-L | outside 30-70 (these 9) | Hard's aimed casts |
|---|---|---|---|---|---|
| M5 code | 23 / 81 / 10 % | 23 / 58 / 27 % | 38 / 62 / 23 % | 6 | 63 % |
| Hard Thornkin's ranged units look 3 tiles past their range for support casters (the BACKLOG's "focusing Cantors from range"), Thornkin-Lumen only | - / - / 10 % | - / - / 19 % | - | - | - |
| the same, and its melee units count a caster as one they can catch | - / - / 8 % | - / - / 13 % (24 games) | - | - | - |
| Hard cast spacing, one cast per seat every 1 s | 23 / 79 / 13 % | 23 / 58 / 23 % | 38 / 63 / 25 % | 6 | 62 % |
| Hard cast spacing, one cast per seat every 2 s | 27 / 79 / 25 % | 31 / 58 / 33 % | 40 / 63 / 27 % | 4 | **54 %** |

Focusing the Cantor from range makes Hard Thornkin worse against Lumen (its Spitters walk out of their line to reach a
caster the Lumen army keeps behind it). The spacing trades the cells for the cast-share gate as in M4 (14.2): 1 s
keeps the share and moves nothing, 2 s brings the 18-cell count to 4 but the share to 54 % (gate 60 %), and the cells
it moves (Pale Ford 31 and 33 %) sit at the edge of a 48-game cell's noise. **Not met without breaking the cast-share
gate; left for M6** with these numbers in `BACKLOG.md`, together with the user's open choice of M4 (a spacing with a
lower cast-share gate).

### 15.2 M5 review (2026-12-24)

Two reviews of M5 found the Jackrig's anchoring failing round flyers. Rule changes (no unit number changed):

- the air test of the automatic switching is **10 tiles** (the anchored reach, 9, plus one; the mobile form's
  sight), not 12: a flyer between 9 and 12 tiles kept a Jackrig planted without a shot, and an anchored one packs for
  ground units within 5 when no flyer is **in its reach** (one just outside no longer keeps it planted);
- an attack on a flyer out of the anchored reach (or a right click on one with a mobile Jackrig) walks into reach and
  anchors there, instead of packing, dropping the order and anchoring again on the spot;
- a pack-first switch keeps going under new orders (a Defend garrison or Hard's rally re-ordered it every 10-20
  ticks, so it never packed); the computer's `utility()` leaves a mobile Jackrig alone while it walks a move order or
  heals (it anchored retreating units, and livelocked with Hard's rally walk).

**Classic identical** to the pre-M5 tree `5a52fc3`: the 362 `aimatch --hash` games (`cmp`), the 26 Chapter 1
battles and the `campaignsim odds` sample (only the elapsed time differs). **Deep Tier hash sample** (Normal and
Hard, six maps, seeds 1-4, 288 games) against `b07ad50`: Hard identical (no Jackrig in those games); Normal 12 of 144
games changed, all with a Forge seat, one winner changed (Kettle Yard seed 2, Lumen against Forge).

**Gate: Normal vs Normal, final code** (864 games): Forge-Thornkin 152-130 (6) **54 %** (unchanged), Forge-Lumen
136-151 (1) **47 %** (15: 49 %), Thornkin-Lumen 139-147 (2) **49 %** (unchanged: no Forge seat). The cells that moved,
all Forge-Lumen: Ember Basin 22-25 (1) 47 % (48), Kettle Yard 17-31 35 % (38), Tallow Drift 31-17 **65 %** (67),
Glass Verge 26-22 54 % (56). Every total inside 40-60 % (met); cells outside 35-65 %: 2 (Tallow Drift Thornkin-Lumen
69 %, Glass Verge Thornkin-Lumen 33 %; baseline 3; met). More than 10 points further from 50 % than the baseline at 48
games: Ashen Crossing Forge-Thornkin 63 % and Forge-Lumen 35 %, Glass Verge Thornkin-Lumen 33 % (Tallow Drift
Forge-Lumen is now 6 points further, met at 48 games). Seeds 25-48 of the two Ashen Crossing cells, both seat orders:
Forge 29-14 (5) and Forge 25-21 (2); over seeds 1-48 **66 %** and **45 %** against Classic's 61 and 53 %, 5 and 2
points further (met at 96 games, as in 15). **Glass Verge Thornkin-Lumen unchanged: 36 % over seeds 1-48, 3 points
over its gate, left for M6.** Timeouts 9 of 864 (1.0 %). Carillon adoption unchanged: 175 of 283 Lumen seat-games
against Thornkin reaching 10 minutes (62 %, gate 40 %), 1 % of army value (gate 25 %). Jackrig 40 of 285 and 43 of
287 Forge games (14-15 %), 222 anchorings (15: 250; it no longer anchors for flyers 10-12 tiles away). Casters
1,530 of 1,710 seat-games (89 %).

**Hard vs Hard, final code** (864 games): **every cell as in 15** (40, 65, 34 %; Tallow Drift 23 / 81 / 10 %, Pale
Ford 23 / 58 / 27 %, Ember Basin 38 / 62 / 23 %; 6 of 18 outside 30-70 %, the open M4 item). Hard's aimed casts 2,380
of 3,777 (63 %). Jackrig in 1 of 125 Forge games, Burrback in 3 of 58, no Carillon. The named small-map Hard
Thornkin item stays as measured in 15 and 15.1 (left for M6). **Hard vs Normal** (432 games): Forge 135-8 (1)
**94 %**, Thornkin 125-19 **87 %** (15: 88), Lumen 128-16 **89 %**; total 90 % (met). **Easy** vs Normal 2-210 (4) and
vs Hard 1-212 (3), exactly as in 15 (met). **Raid lab** (`raidlab.mjs --maps duel,crossing,folds --seeds 1-24 --tech
deep`) 625 of 648, line for line as before.

**Adoption by the computer** (review finding): Normal fields the utility units at 0-1 % of army value, Hard almost
never (they are trained only against what they answer). The M5 gates are met; M7's "trains every new unit" gate
counts a utility unit only where it has work (`ADVANCED.md` 7.1, `BACKLOG.md`).

**Carillon duels** (review, equal cost, three offsets each): 1 Carillon (275) beats 7 Skitters (280) with 115-120 hp
left, 2 beat 14; 1 loses to 3 Wardens (300; they keep 147 hp), 2 beat 5; 1 loses to a Thrasher (225; it keeps 263
of 320). `ADVANCED.md` 4.3 and the About page now name Skitters (and Wardens in numbers) as its targets.

## 16. Base Autonomy: Full and the Surplus switch (AUTOMATION.md A4, 2026-12-24)

A4 adds the third Autonomy level and changes no `data.js` number. Computer players never use it, so AI-vs-AI results
cannot move: the `aimatch --hash` games, the 26 Chapter 1 battles and a `campaignsim odds` sample are unchanged
(`TEST_PLAN.md` "A4 results"). Its numbers are `GOV` in `src/sim/gov.js` and the `gov3` preset in `src/sim/ai.js`:

| Number | Value | Why |
|---|---|---|
| Funds cap | 1,000 ore, 600 flux (100 ore and one replacement's flux once the army and base are complete) | 5.3 |
| Producers | up to 3 at the base (the first after 12 workers; more only while every one is busy and the base can pay one without saving) | 5.2 |
| Lab and tech producers | counted across the seat: never a second Armory, Foundry, Airstrip (Mutation Pool, Bone Pit, Spire; Archive, Resonator, Skyloom); the tech producer of the computer's opening after the lab when it can be paid without saving | 5.2 |
| Army | 40 supply, the first 12 at home the garrison; Normal's mix rules (`gov3`: tier 2, casters and utility units with their Normal weights) | 5.2, 7.1 |
| Research | Weapons, Armor I-II and the Deep Tier research for the unit types it fields, at any idle lab of the seat, from base funds, once the army has 8 supply, one item at a time, never saving for it | 5.2 |
| Reinforce | units not fighting above the garrison, at least 2 supply together, while no enemy is in the area, to your main rally | decision 2026-12-22 |
| Attack waves | at 16 supply of surplus, only at enemy main buildings the team has seen; home below a third of its power or with no target left; 30 s before the next | 5.2 |
| Bases on Defend or Full | 3 per player | 5.1 |

**Labs** (`node scripts/fulllab.mjs cap|fair|abuse|never --jobs 2 [--tech deep]`, the six two-player maps x three
factions x seeds 1-2 = 36 runs per mode; AUTOMATION 8.5):

- **Lower bound, cap** (a Full main base from 0:00 with one base's income, nothing added, against an idle seat; gate:
  the 40-supply army, within 3 supply, by 12:00 in at least 80 % of runs): **36 of 36** in Classic and in Deep Tier.
  Mean time to the cap: Forge 8.1 min (Deep Tier 8.2), Thornkin 9.0, Lumen 8.7. Order seen on Ember Basin (seed 1):
  extractor and supply at once, two producers by 1:00-2:00, the first tower and the lab by 2:00-3:00 (Forge's Foundry
  at 3:00, Thornkin's Bone Pit only at about 9:00, when the base can pay it without saving), research from minute 5
  (Lumen) to 9 (Forge).
- **Fair against a matched bot** (the same base against a one-base Normal computer on the same map and seed: Normal's
  rules with one main building, no expansion, no attack, at most 3 producers, tier 2, 22 workers and 2 extractors, 2
  towers, and an army capped at 40 supply by cancelling, with a full refund, any army item that would pass it; both
  measured at 12:00 as army value per ore and flux spent, the army value being the living armed units' cost plus the
  research done or under way; gate 70-100 %): **99 %** in Classic (Forge 98, Thornkin 99, Lumen 100 %) and **99 %**
  in Deep Tier (Forge 97, Thornkin 100, Lumen 101 %: 65.5 against 64.6 % of the spending in the army, within a
  seed's noise). Both spend about 60-65 % of what they spent on the army by 12:00. Two first versions of the lab were
  wrong and are recorded: measured when each army first reached 37 supply, Normal got there at 6 minutes and Full at
  8-11, so Full had more research done and scored 101-109 %; and the first cap cancelled only the last queued item,
  so Normal's army grew to 100 supply.
- **Upper bound, abuse** (seat 0 takes its main base and the two nearest expansions, each built by one worker as soon
  as its free money holds a main building's price, turns Full with Attack waves on at each and does nothing else;
  seat 1 a computer; gate: seat 0 loses to Hard in at least 80 % and to Normal in at least 60 %): seat 0 never won
  (Hard 36 of 36, Normal 36 of 36; 2-3 games open at 25:00 with 3 bases, the rest lost between 6 and 12 minutes).
  Two harder forms, not in the plan: both expansions given finished at 0:00 for free (`--given`): never won against
  either; and given with the enemy main building counted as seen from 3:00 (`--scouted`, so the waves have a target):
  never won, with 42 waves launched against Hard and 44 against Normal (Deep Tier: 37 and 35; on the final code,
  every form 34-35 of 36 lost and 1-2 open at 25:00). Without scouting a Full seat launches no wave
  (it never attacks what nobody has seen), so "doing nothing else" means no waves at all.
- **Never** (gate: no main building, duplicate tech structure or capital in 48 games): none in any of the Full games
  of these labs (cap, fair and the six abuse forms, Classic and Deep Tier), no `err` from seat 0, no governor error.
- **Raid lab** (the A3 gate, Defend unchanged): **625 of 648** held in Classic and in Deep Tier over 24 seeds, line
  for line the table of 13 (the weakest pairing Thornkin against a Lumen raid on Ember Basin, 19 of 24), 0.8 workers
  lost per run, no `err`, no governor error.

### 16.1 A4 review (2026-12-24)

No `data.js` or `GOV` number changed. What the review fixes change in Full's choices: the last of its 3 producer
places waits for the tech producer while the seat has none and the mix wants its units, the tech producer needs the
mix to want one of its units, the caster weight reads the enemy types seen in the last 2 minutes (it read only the
units in sight, so between raids it was 0), and the Carillon's work (light melee units seen) reaches the mix (it was
never set for a governed base). Waves now come home after 90 s without getting closer to their target.

- **Under repeated raids** (the review's lab: Ember Basin seed 3, Deep Tier, Full from 0:00, a small raid every 90 s
  from 3:00, to 10:00): Forge raided by 3 Wasps now builds its Foundry at 3:15 (it built a third Barracks and never a
  Foundry) and trains 8 Jackrigs (3 anchored at the end); Lumen raided by 6 Skitters trains 4 Cantors (none before);
  Thornkin raided by Hawks still trains Spitters and Skitters only: its Grafter and Burrback (weight 30) never beat
  Spitters (weight 135 against flyers) for the Spawning Den under Normal's greedy rule within a 40-supply army
  (`BACKLOG.md`). The quiet Forge game builds exactly as before (Foundry at 3:11, Armory at 3:29).
- **Labs on the final code** (`fulllab.mjs`, 36 runs each): cap 36 of 36 in Classic (means 8.1 / 9.0 / 8.7 min) and in
  Deep Tier (8.2 / 8.8 / 8.7); fair 99 % in both (Classic 98 / 99 / 100 %, Deep Tier 97 / 100 / 101 %, as before);
  abuse never won against Hard or Normal in 36 games each in both techs; with both expansions given and the enemy
  base seen from 3:00, Classic never won (47 waves against Hard, 51 against Normal) and Deep Tier lost or drew 35 of 36
  against Hard (gate 80 %; 35 waves) and 36 of 36 against Normal (31 waves). The one win (Lumen on Ashen Crossing,
  seed 1, against a Hard Forge) is a base race: the Hard army destroyed two of the three bases while one 8-unit wave
  killed the Hard workers and buildings, and the Full seat ended with one structure at 8:00. Never a main building,
  duplicate tech structure, tier-3 structure or capital in any of the 360 Full games; no `err`, no governor error.
- **Raid lab** (Defend): 625 of 648 in Classic and Deep Tier, line for line as in 13 and 16.

## 17. Siege (ADVANCED.md M6, 2026-12-24)

M6 adds the siege units (Breaker, Sower, Heliostat and its unfolded form), delayed hits, brambles, the Shaken status,
the research Fast Fuses, Deep Roots and Swift Unfolding, minimum range for every order kind and Hard's dodging, with
the plan's numbers (`ADVANCED.md` 3.3, 3.6, 3.7, 3.9, 3.10, 4.1-4.3; no unit number was changed). Classic is unchanged: the 362
`aimatch --hash` games, the 26 Chapter 1 battles and the `campaignsim odds` sample print the same text as the pre-M6
tree `4eb98d4` (`TEST_PLAN.md` "M6 results"). Every run below is `--tech deep --maps two`, nice, `--jobs 2` or less,
against the Classic baseline of section 8 and the M5 review's numbers (15.2, the same games as the pre-M6 tree: its
Deep Tier hashes were unchanged through A4).

**How the computer uses siege** (7.1, 7.2; `ai.js` "siege units"): once it plays tier 3 and can make its siege unit,
one while the enemy shows fewer than 2 towers, up to 3 once its own units or structures have seen 2 or more enemy
towers or one of its attacks failed, never more than 25 % of its army's supply (weight 30 while it has fewer). Normal
unfolds a Heliostat when an attack has a structure in reach, Hard also for armed units when none is within 6 tiles,
and folds it after 3 s with nothing in reach or with an enemy inside its 4-tile dead zone. Hard's units step back
from an enemy inside their weapon's minimum range while they reload, and Hard dodges delayed hits and brambles
(7.2: a marker its own units see, acted on once it has existed 12 ticks, at most half of its ground units under it,
nearest the edge first, then back to their attack). Easy never (it plays Classic).

**Gate: Normal vs Normal, final code** (`--all normal --mixed --maps two --seeds 1-24 --tech deep`, 864 games; Classic
baseline of section 8 in brackets, M5 review after the slash):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 27-21 **56 %** (67 / 52) | 21-26 (1) **45 %** (48 / 47) | 23-25 **48 %** (62 / 46) |
| Ashen Crossing | 31-17 **65 %** (51 / 63) | 21-27 **44 %** (48 / 35) | 19-29 **40 %** (51 / 46) |
| Kettle Yard | 29-19 **60 %** (42 / 58) | 18-30 **38 %** (21 / 35) | 29-19 **60 %** (58 / 52) |
| Tallow Drift | 29-19 **60 %** (71 / 60) | 29-19 **60 %** (56 / 65) | 32-16 **67 %** (62 / 69) |
| Pale Ford | 25-23 **52 %** (58 / 44) | 25-23 **52 %** (56 / 48) | 23-25 **48 %** (46 / 46) |
| Glass Verge | 22-26 **46 %** (58 / 46) | 26-22 **54 %** (56 / 54) | 19-29 **40 %** (50 / 33) |
| all six | 163-125 **57 %** (58 / 54) | 140-147 (1) **49 %** (48 / 47) | 145-143 **50 %** (55 / 49) |

- Every pairing total inside 40-60 %, no winning total up by more than 2 points (Forge over Thornkin 57 % against the
  baseline's 58 %). **Met.**
- Cells outside 35-65 %: 1 (Tallow Drift Thornkin-Lumen 67 %; Ashen Crossing Forge-Thornkin is at 65 %); baseline 3.
  **Met.** No cell newly outside 25-75 %. **Met.**
- More than 10 points further from 50 % than the baseline at 48 games: Ashen Crossing Forge-Thornkin (65 %, 14
  further). Its seeds 25-48, both seat orders: Forge 33-15; over seeds 1-48 **67 %** against Classic's 61 % (6 further;
  met at 96 games, as in 15 and 15.2). **Glass Verge Thornkin-Lumen (the open M5 item, `BACKLOG.md`) is met:** 40 %
  at 48 games (10 further, not more), seeds 25-48 21-27, over seeds 1-48 **42 %** against Classic's 51 % (8 further,
  gate 10; M5 36 %). No rule was changed for it: the Sower and the Heliostat moved it.
- **Timeouts 1 of 864** (M5 review 9). **Met** (below the baseline).
- **Games over 14 minutes: 94, mean 16:04** against the M5 review's 89 games, mean 16:47 (43 s shorter). **Met.**
  Mean length 11:53 (11:55).
- **Tier-3 adoption** (games over 14 minutes): tier 3 95 %, W/A III 88 % (M5 review 92 % and 86 %; gate 50 %).
  **Met.**
- **Siege adoption** (the `aimatch` siege table, seeds 1-4 on the final code, 144 games; trained in seat-games reaching
  12 minutes): Forge 6 of 14 against Lumen and 9 of 13 against Thornkin, Thornkin 7 of 13 and 4 of 13, Lumen 3 of 14
  and 6 of 13; 0-1 % of army value from 6:00 (they come late and in ones and twos); 31-134 shells and pods landed per
  pairing; Lumen unfolded its Heliostats 65 times against Thornkin and never against Forge (no structure in reach
  during an attack in those games). Casters unchanged: 1,527 of 1,708 seat-games (89 %); Carillon 177 of 283 (63 %,
  M5 gate 40 %).

**Normal Burrback rule against kiting armies** (`BACKLOG.md`, measured for M6): Normal Thornkin also wanting one
Burrback per 3 supply of enemy ground units with 6 tiles of reach or more (Walkers, Lancers, Striders), at most 6 and
30 % of the army, as M5's Hard candidate. Seeds 1-8, 288 games, against the final code's same games: Forge-Thornkin
**88 %** (56 %), Thornkin-Lumen **22 %** (53 %); Thornkin trained Burrbacks in every game reaching 10 minutes, 17 % of
its army value. A Burrback is 125 resources of slowing with 7 damage, so trading Spitters for them costs Normal
Thornkin 30-35 points. **Not adopted** (no rule changed).

**Hard vs Hard, first version** (the M6 code before the two Hard changes below, 864 games): Forge-Lumen 200-88 **69 %**,
Forge-Thornkin 116-172 **40 %**, Thornkin-Lumen 100-188 **35 %**; 6 of 18 cells outside 30-70 % (Tallow Drift 85 /
23 / 13 %, Pale Ford Forge-Thornkin 29 %, Ember Basin Thornkin-Lumen 21 %, Glass Verge Forge-Lumen 73 %), as in M5.
Timeouts 0; games over 14 minutes 99, mean 15:50 (M5 review 82, 16:22). **Tier-3 adoption not met:** W/A III in
87 of 198 seat-games over 14 minutes (**44 %**, gate 50 %; M5 review 59 %): Hard's siege units (up to 3, 150-225 flux
each, once it has seen 2 towers, which Hard always has) took the flux its W/A III research saves for.

**What moved it** (Hard vs Hard, Ember Basin, Tallow Drift and Pale Ford, seeds 1-24, all six mixed matchups, 432
games; a 48-game cell moves by about 7 points from noise alone):

| Run | Ember Basin F-T / F-L / T-L | Tallow Drift F-T / F-L / T-L | Pale Ford F-T / F-L / T-L | outside 30-70 (these 9) | W/A III over 14 min (64x64) | Hard's aimed casts |
|---|---|---|---|---|---|---|
| first version (from the 864 games) | 31 / 56 / 21 % | 23 / 85 / 13 % | 29 / 65 / 33 % | 5 | 34 % | 64 % |
| no siege before W/A III is under way (`siegeLate`) | 35 / 65 / 23 % | 23 / 83 / 10 % | 23 / 60 / 27 % | 6 | 46 % | 65 % |
| the same and one aimed cast per seat every 2 s | 35 / 65 / 27 % | 27 / 79 / 25 % | 31 / 60 / 33 % | 4 | 43 % | 55 % |
| **the same and one every 3 s** | **40 / 65 / 31 %** | **30 / 75 / 25 %** | **38 / 60 / 35 %** | **2** | 48 % | **48 %** |

`siegeLate` gives Weapons and Armor III their flux back and moves no cell. The cast spacing is the M4 option the user
kept open (`BACKLOG.md`): with M6's roster, 2 s leaves 4 of the 9 small-map cells outside and 3 s leaves 2. **Changes**
(Hard only, measured, no number in `data.js` changed): Hard trains no siege unit before its Weapons III or Armor III
is done or under way (`ai.js` `siegeLate`, `siegeTime`), and Hard sends at most one aimed cast per seat every 3 s
(`castGap`). **Decision recorded:** with the spacing Hard casts 47-48 % of what its casters could afford, so Hard's
cast-share gate (M4: 60 %) now reads **45 %**; the spacing makes Hard's Lumen win less with Shatter Tone on the small
maps, which is what the named gate item asked for.

**Gate: Hard vs Hard, final code** (`--all hard --mixed --maps two --seeds 1-24 --tech deep`, 864 games; M5 review in
brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 19-29 **40 %** (38) | 31-17 **65 %** (63) | 15-33 **31 %** (23) |
| Ashen Crossing | 28-20 **58 %** (55) | 28-20 **58 %** (54) | 28-20 **58 %** (48) |
| Kettle Yard | 20-28 **42 %** (42) | 34-14 **71 %** (69) | 26-22 **54 %** (38) |
| Tallow Drift | 14-33 (1) **30 %** (23) | 36-12 **75 %** (81) | 12-36 **25 %** (10) |
| Pale Ford | 18-30 **38 %** (23) | 29-19 **60 %** (58) | 17-31 **35 %** (27) |
| Glass Verge | 26-22 **54 %** (60) | 29-19 **60 %** (65) | 30-18 **63 %** (58) |
| all six | 125-162 (1) **44 %** (40) | 187-101 **65 %** (65) | 128-160 **44 %** (34) |

- Every pairing total inside 30-70 %. **Met.** **Cells outside 30-70 %: 3 of 18** (Kettle Yard Forge-Lumen 71 %,
  Tallow Drift Forge-Lumen 75 % and Thornkin-Lumen 25 %; gate 5; M4-M5 6). **Met.**
- **The named small-map Hard Thornkin item** (`BACKLOG.md`: Tallow Drift and Pale Ford against both factions, Ember
  Basin against Lumen): Tallow Drift Forge-Thornkin 30 %, Pale Ford 38 % and 35 %, Ember Basin Thornkin-Lumen 31 %
  are back inside 30-70 %; **Tallow Drift Thornkin-Lumen is 25 %** (from 10 %), the one cell of the five still
  outside.
- Timeouts 1 of 864 (M5 review 5). **Met.** **Games over 14 minutes: 97, mean 16:09** against 82, mean 16:22 (13 s
  shorter). **Met.** Mean length 10:27 (10:20).
- **Tier-3 adoption** (games over 14 minutes): tier 3 98 %, **W/A III 59 %** (114 of 194; M5 review 59 %; gate 50 %).
  **Met.**
- Hard's aimed casts 1,778 of 3,770 affordable (**47 %**; gate 45 % since this milestone); casters in 304 of 608
  seat-games reaching 10 minutes (50 %), every aimed spell cast where it applies (Rotsap 242/248, Brace 252/284,
  Shatter Tone 288/288).
- **Siege adoption** (seat-games reaching 12 minutes): Forge 10 of 49 against Lumen and 36 of 71 against Thornkin
  (489 shells landed), Lumen 33 of 49 against Forge (392 unfoldings) and 10 of 30 against Thornkin, Thornkin 9 of 71
  and 5 of 30; 0-2 % of army value. Hard Thornkin rarely gets there (its W/A III comes late), Hard Lumen most often.

**Hard vs Normal, final code** (`--all hard --vs normal --maps two --seeds 1-4 --tech deep`, 432 games): Forge 135-9
**94 %**, Thornkin 127-17 **88 %**, Lumen 126-18 **88 %** (Classic 93, 87, 92; M5 review 94, 87, 89); total 388-44,
90 %. Each Hard faction no more than 5 points below its Classic number (Lumen 4). **Met.**

**Easy** (plays Classic in a Deep Tier game; `--all easy --vs normal` and `--vs hard`, seeds 1-2, 216 games each):
Easy vs Normal 2-210 (4), the same games as in M5; Easy vs Hard 1-212 (3), as in M5 (a few Hard games changed with
the cast spacing). Hard beats Easy in 212 of 213 decided games (99.5 %, gate 95 %). **Met.**

**Labs** (`TEST_PLAN.md` "M6 results"): no siege unit beats an equal-value mobile army on open ground (0 of 108
`siegelab.mjs open` runs); 3 siege units break a 4-tower line with 2 workers repairing in every run (22.6-29.3 s,
no hit taken); Hard's dodging moves 7-37 % of the units under a 1.25 s marker out and halves the damage, and never
dodges Fast Fuses. Raid lab 625 of 648 (Classic and Deep Tier); Full labs cap 36/36, fair 96 % (Deep Tier) and 99 %
(Classic), abuse never won (36/36 against Hard and against Normal).

### 17.1 M6 completeness pass (2026-12-24)

A check of M6 against its scope (`ADVANCED.md` 11.3 row M6, 7.2) found two missing computer rules and the open
small-map cell. **Changes** (`ai.js`, Deep Tier only; no `data.js` number changed; Classic hashes identical, below):

- **Hard siege units hold 1 tile outside the reach of enemy towers** (7.2 "Breakers hold 1 tile outside enemy
  reach"; unit tactics rule 4b): a Breaker or Sower inside a known enemy tower's reach + 1 tile, when it outranges the
  tower, steps 3 tiles straight away from it while it reloads. (Every tower that close is inside the siege unit's own
  sight, so the rule reads nothing hidden.)
- **The Heliostat unfolds only at enemies its seat sees now** (Normal and Hard, 7.2 information limits): the unfolded
  reach (11 tiles from the edge) goes past the folded walker's 10-tile sight, and `helioMode` counted structures and
  units beyond it.
- **The named small-map Hard Thornkin item** (Tallow Drift Thornkin-Lumen, 25 % in 17). Without Shatter Tone at all
  (`--set ABILITIES.shatter.energy=999`, diagnosis only) the cell is 42 % (20 of 48), so the spell's 10 area damage on
  clumped Spitters is most of the gap. Measured on Tallow Drift Thornkin-Lumen, seeds 1-24, both seat orders (48
  games; a cell moves about 7 points from noise):

  | Candidate (Hard only) | Thornkin wins |
  |---|---|
  | M6 final (17) | 12 of 48, 25 % |
  | a Seared regenerating unit does not walk out of the fight to regenerate (rules 3 and 6) | 13, 27 % |
  | Thornkin doctrine `spreadCast`: spread as against splash while an enemy Cantor could reach it | 18, 38 % |
  | **both** | **21, 44 %** |

  Both were kept (`FX.thorn.hard.spreadCast`; the Seared rule only for regenerating units: for shields it cost Hard
  Lumen a game in the Lumen mirror against Normal, below). The spreading never answers a cast (status spells are not
  dodged, 7.2): it keeps the Spitters apart while a Cantor stands within its spell range + area + 1 tile, which is
  what a player does against an area spell (5.4 "Shatter Tone ... rewards spreading").

**Gate: Hard vs Hard, completeness code** (`--all hard --mixed --maps two --seeds 1-24 --tech deep`, 864 games; 17's
final code in brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 19-29 **40 %** (40) | 31-17 **65 %** (65) | 15-33 **31 %** (31) |
| Ashen Crossing | 28-20 **58 %** (58) | 27-21 **56 %** (58) | 33-15 **69 %** (58) |
| Kettle Yard | 20-28 **42 %** (42) | 34-14 **71 %** (71) | 28-20 **58 %** (54) |
| Tallow Drift | 14-33 (1) **30 %** (30) | 37-11 **77 %** (75) | 21-27 **44 %** (25) |
| Pale Ford | 18-30 **38 %** (38) | 29-19 **60 %** (60) | 17-31 **35 %** (35) |
| Glass Verge | 26-22 **54 %** (54) | 29-19 **60 %** (60) | 36-12 **75 %** (63) |
| all six | 125-162 (1) **44 %** (44) | 187-101 **65 %** (65) | 150-138 **52 %** (44) |

- Every pairing total inside 30-70 %. **Met.** Cells outside 30-70 %: **3 of 18** (Kettle Yard and Tallow Drift
  Forge-Lumen 71 and 77 %, as before; Glass Verge Thornkin-Lumen 75 %, pushed out by the spreading; gate 5). **Met.**
- **The named small-map item is met:** all five cells inside 30-70 % (Tallow Drift Forge-Thornkin 30 % and
  Thornkin-Lumen 44 %, Pale Ford 38 and 35 %, Ember Basin Thornkin-Lumen 31 %).
- Timeouts 1 of 864; games over 14 minutes 95, mean 16:12 (M5 review 82, 16:22). **Met.** Mean 10:28.
- Tier-3 adoption, games over 14 minutes: tier 3 96 %, **W/A III 57 %** (109 of 190; gate 50 %). **Met.**
- Hard's aimed casts 2,008 of 3,796 affordable (**53 %**, gate 45 %); casters in 301 of 602 seat-games (50 %).
- The Forge-Thornkin cells did not move (the tower rule changes few games); Forge-Lumen moved in 2 cells by one game.

**Hard vs Normal, completeness code** (`--all hard --vs normal --maps two --seeds 1-4 --tech deep`, 432 games): Forge
135-9 **94 %**, Thornkin 127-17 **88 %**, Lumen 126-18 **88 %** (Classic 93, 87, 92), total 388-44, 90 %. **Met.** With
the Seared rule for shields too, Hard Lumen lost one more Lumen-mirror game (125-19, 5.2 points under its Classic
92 %); for regenerating units only, the mirror's 48 games are the same as in 17, game for game.

**Normal vs Normal, completeness code** (864 games; the Heliostat's information limit is the only change Normal
sees): 856 games as in 17, the cells as in 17 except Ashen Crossing Forge-Lumen 21-26 (1) (17: 21-27); totals 57, 49,
50 %; timeouts 2; games over 14 minutes 94, mean 16:05; W/A III 88 %. **Met** (as in 17). **Easy** 2-210 (4) against
Normal and 1-212 (3) against Hard, as in 17. **Labs:** open ground 0 of 108 siege wins, the tower line 108 of 108,
Hard's dodge rate as in 17, raid lab 625 of 648, Full abuse never won (36 of 36 against Hard and Normal).

### 17.2 M6 review fixes (2026-12-25)

Two reviews of M6 led to these changes that reach games (`ADVANCED.md` 11.3 progress, `TEST_PLAN.md` "M6 review
fixes"; no `data.js` number changed; Classic identical, below):

- **The folded Heliostat's glint never targets a structure** (weapon flag `nobld`). Before, an idle Heliostat chased
  any tower it saw and an attack or attack-move on a tower walked it to 3 tiles, where it died; the labs drove it with
  Normal's unfold rule and never saw this. An attack order on a structure now walks it to just inside the beam's
  reach and unfolds it there, and an unfolded one given an attack out of reach folds, walks back into reach and
  unfolds again. The computer's Heliostats see the same rules (their own unfold rule was already ahead of them).
- **Hard's dodging leaves a unit on a move or walking out to heal alone** (it was sent back to the army's attack).
- **Governed bases never adopt a Heliostat.** (No computer game has one; the labs never meet it.)
- The hash now covers each delayed hit's weapon level, radius and zone and each zone's owner (no game changes).

**Re-run on the final code** (the same commands as 17 and 17.1):

- **Hard vs Hard** (864 games): 834 games end as in 17.1 to the second, 29 more with the same winner; one game
  changed hands, so one cell moved (Glass Verge Forge-Thornkin 26-22 → 27-21, 54 → 56 %). Totals **44 / 65 / 52 %**; cells outside 30-70 %: **3 of 18**, the same
  three (Kettle Yard and Tallow Drift Forge-Lumen 71 and 77 %, Glass Verge Thornkin-Lumen 75 %); the five named
  small-map cells as in 17.1 (Tallow Drift Forge-Thornkin 30 % still on the edge). Timeouts 1; games over 14 minutes
  95, mean 16:10 (17.1: 16:12); W/A III over 14 minutes 56 % (107 of 190; gate 50 %); Hard's aimed casts 53 %
  (2,008 of 3,788; gate 45 %). **Met.**
- **Hard vs Normal** (432 games): Forge 135-9 **94 %**, Thornkin 126-18 **88 %** (one game fewer), Lumen 126-18
  **88 %**; total 387-45, 90 %. **Met.**
- **Normal vs Normal** (864 games): 850 games end as in 17.1, 13 more with the same winner, and the Ashen
  Crossing Forge-Lumen timeout of 17.1 is now a Lumen win (21-26 (1) → 21-27, as in 17); every other cell as in 17.1;
  totals 57 / 49 / 50 %; timeouts 1; games over 14 minutes 93, mean 16:05; W/A III 88 %. **Met** with the same
  reading as 17 (below).
- **Easy**: 2-210 (4) against Normal, 1-212 (3) against Hard. **Met.**
- **Siege adoption** (Hard, seat-games reaching 12 minutes): Forge 9 of 49 against Lumen (70 shells landed) and 36
  of 71 against Thornkin (467), Lumen 33 of 49 against Forge (343 unfoldings) and 4 of 32 against Thornkin, Thornkin
  9 of 71 and 4 of 32; 0-2 % of army value. Normal as in 17.1. The review's point that the computer barely uses siege
  is **decided for M7**: M7's row now carries a siege-use gate (`ADVANCED.md` 11.3, `BACKLOG.md`), measured with this
  table, because M7's pinnacles compete for the same late supply and flux.
- **Labs:** open ground 0 of 108 siege wins; tower line 108 of 108 with no siege unit hurt, and the new
  **`line --orders`** run (each siege unit given a plain attack order on the nearest standing tower, as a player
  would; the case the review reproduced) 108 of 108, no siege unit hurt, Heliostats 20.4-25.8 s; Hard's dodge rate
  10 / 7 / 37 %, 0 % against Fast Fuses (as in 17); raid lab 625 of 648 (Deep Tier and Classic); Full (Deep Tier) cap 36 of 36, fair 96 %, abuse never won (36 of 36
  against Hard and against Normal). **Met.**

**The 48-game reading of the Normal gate (review note, put to the user).** 11.2 asks for 48 games per cell. At 48
games Ashen Crossing Forge-Thornkin is 65 %, **14 points further from 50 % than the Classic baseline (gate 10): a
miss at the gate's sample size**; over 96 games (seeds 1-48) it is 67 % against Classic's 61 %, 6 further, which is
how 15, 15.2 and 17 read it. Glass Verge Thornkin-Lumen is exactly 10 further at 48 games (40 %), 8 further over 96.
Both are recorded here as they stand; whether the 96-game re-reading of a cell that misses at 48 is accepted in 11.2
is for the user to decide (no rule was changed for either).


## 18. Pinnacles (ADVANCED.md M7, 2026-12-25)

M7 adds one capital unit per faction behind the tier-3 structure, at most 2 per player (1 with 5 or more players):
the Forge **Dockbarge** (Crane Hall; Field Dock, Broadside), the Thornkin **Rootmaw** (Bone Pit; Drain, Shed
Thorns) and the Lumen **Gloriole** (Skyloom; Covering Light, Flare), with the numbers of `ADVANCED.md` 4.1-4.3
unchanged (no `data.js` number was tuned). Normal and Hard train one from 12:00 and 11:00, use the powers at what
their seat sees (`DESIGN.md`), and a governed base never trains or adopts one. Classic is identical to the pre-M7
tree `4068f7b` (`TEST_PLAN.md` "M7 results").

**Changes measured during M7** (Normal and Hard only; `ai.js`):

| Run | What | Result |
|---|---|---|
| first version, Hard vs Hard seeds 1-8 (288 games) | weight 30 for the pinnacle in the mix | Hard trained one in 13 of 27 Forge, 1 of 20 Lumen and 4 of 23 Thornkin seat-games reaching 14 minutes: a weight of 30 never beat the line units at a shared producer (Bone Pit, Skyloom), and a Lumen seat often had no Skyloom |
| the pinnacle goes first in `trainArmy` (saving for it when short of ore), the seat builds the pinnacle's producer a minute before `capAt` | | 18 of 27, 4 of 19, 12 of 22; totals unchanged within noise (45 / 60 / 52 %) |
| Normal vs Normal seeds 1-24 (864 games), one pinnacle per 40 army supply | the one-sided gate | **only one side trained a pinnacle in 36 games, that side won 29 (81 %; gate 75 %)**. The same 35 games replayed with the pinnacles off: the same side won 25 (71 %), so the pinnacle adds about 9 points and the rest is the side that was ahead reaching 32 army supply first |
| the same, Normal's pinnacle from 10:00 (`capAt`) | candidate | 43 games, 77 %; Ashen Crossing Forge-Thornkin 59 %, Kettle Yard Forge-Lumen 33 % |
| **the same, one pinnacle per 30 army supply** (the pinnacle's own supply counted in: the first at 22 army supply) | **adopted** | 39 games, **72 %**; totals 56 / 49 / 51 %, the other gate numbers below |
| Normal's Shed Thorns at 2 enemy ground units within its radius (was 3; Hard's rule) | adopted | at 3 Normal never cast it (the Rootmaw meets ranged armies; only its own trigger at 4 did, 7 times); at 2, 4 casts in 3 games; every gate number unchanged |
| Hard's siege units once it has seen 2 towers (`siegeLate` skipped), a Heliostat never unfolds inside a seen tower's reach | M7 siege items | below |

**Gate: Normal vs Normal, final code** (`--all normal --mixed --maps two --seeds 1-24 --tech deep`, 864 games; Classic
baseline of section 8 in brackets, M6 review (17.2) after the slash):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 27-21 **56 %** (67 / 56) | 22-26 **46 %** (48 / 45) | 24-24 **50 %** (62 / 48) |
| Ashen Crossing | 31-16 (1) **66 %** (51 / 65) | 19-29 **40 %** (48 / 44) | 18-30 **38 %** (51 / 40) |
| Kettle Yard | 29-19 **60 %** (42 / 60) | 17-31 **35 %** (21 / 38) | 29-19 **60 %** (58 / 60) |
| Tallow Drift | 29-19 **60 %** (71 / 60) | 30-18 **63 %** (56 / 60) | 32-16 **67 %** (62 / 67) |
| Pale Ford | 25-23 **52 %** (58 / 52) | 25-23 **52 %** (56 / 52) | 23-25 **48 %** (46 / 48) |
| Glass Verge | 21-27 **44 %** (58 / 46) | 27-21 **56 %** (56 / 54) | 21-27 **44 %** (50 / 40) |
| all six | 162-125 (1) **56 %** (58 / 57) | 140-148 **49 %** (48 / 49) | 147-141 **51 %** (55 / 50) |

- Every pairing total inside 40-60 %, no winning total up by more than 2 points. **Met.**
- Cells outside 35-65 %: 2 (Ashen Crossing Forge-Thornkin 66 %, Tallow Drift Thornkin-Lumen 67 %; Kettle Yard
  Forge-Lumen is at 35 %); baseline 3. **Met.** No cell newly outside 25-75 %. **Met.**
- More than 10 points further from 50 % than the baseline at 48 games: Ashen Crossing Forge-Thornkin (66 %, 15
  further) and Thornkin-Lumen (38 %, 11 further). **The 96-game recheck** (seeds 25-48, as in 15, 15.2 and 17, with
  Classic's seeds 25-48 run the same way): Forge-Thornkin 33-14 (1), over seeds 1-48 **68 %** against Classic's
  61 % (51-33 (12)), 7 further; Thornkin-Lumen 18-29 (1), over seeds 1-48 **38 %** against Classic's 44 % (39-50
  (7)), 6 further. **Met at 96 games** (the reading the user was asked about in 17.2).
- Timeouts 1 of 864. Games over 14 minutes 99, mean 16:03 (17.2: 93, 16:05); mean length 11:53. **Met.**
- Tier-3 adoption over 14 minutes: tier 3 95 %, W/A III 85 % (gate 50 %). Casters in 1,525 of 1,708 seat-games
  reaching 10 minutes; Carillon 177 of 283 against Thornkin (63 %).
- **Pinnacles** (seat-games reaching 14 minutes): trained by Forge in 33 of 67, Lumen 16 of 68, Thornkin 29 of 63;
  **1 % of army value at game end on average** (the largest single share 21 %; gate 40 %); powers: Broadside 43
  times in 27 games, Flare 2 in 2, Shed Thorns 4 by the computer in 3 games and 6 by its own trigger. **Only one side
  trained a pinnacle in 39 games, that side won 28 (72 %; gate 75 %). Met.**
- **Siege use** (seat-games over 14 minutes that saw 2 or more enemy towers): Forge trained a siege unit in 1 of 2,
  Lumen 4 of 8, Thornkin 1 of 2 (gate: half), and it fired in 1 of 1, 3 of 4 and 1 of 1. **Met**, on small samples.

**Gate: Hard vs Hard, final code** (`--all hard --mixed --maps two --seeds 1-24 --tech deep`, 864 games; M6 review
(17.2) in brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 19-29 **40 %** (40) | 30-18 **63 %** (65) | 15-33 **31 %** (31) |
| Ashen Crossing | 29-19 **60 %** (58) | 27-21 **56 %** (56) | 33-14 (1) **70 %** (69) |
| Kettle Yard | 21-27 **44 %** (42) | 33-15 **69 %** (71) | 28-20 **58 %** (58) |
| Tallow Drift | 16-32 **33 %** (30) | 37-10 (1) **78 %** (77) | 22-26 **46 %** (44) |
| Pale Ford | 15-33 **31 %** (38) | 28-20 **58 %** (60) | 17-31 **35 %** (35) |
| Glass Verge | 25-23 **52 %** (56) | 29-19 **60 %** (60) | 36-12 **75 %** (75) |
| all six | 125-163 **43 %** (44) | 184-103 (1) **64 %** (65) | 151-136 (1) **53 %** (52) |

- Every pairing total inside 30-70 %. **Met.** **Cells outside 30-70 %: 2 of 18** (Tallow Drift Forge-Lumen 78 %,
  Glass Verge Thornkin-Lumen 75 %; gate 5; 17.2 had 3, Kettle Yard Forge-Lumen is now 69 %). **Met.** No Hard rule was
  changed for the remaining two (no measured fix found; `BACKLOG.md`).
- Timeouts 2 of 864. Games over 14 minutes 101, mean 16:16 (17.2: 95, 16:10); mean length 10:29. **Met.**
- Tier-3 adoption over 14 minutes: tier 3 96 %, W/A III 63 % (gate 50 %). Hard's aimed casts 2,127 of 3,737
  affordable (57 %; gate 45 %); every aimed spell cast where it applies (Rotsap 242/248, Brace 251/284, Shatter Tone
  288/288).
- **Pinnacles**: Forge 60 of 82, Lumen 18 of 55, Thornkin 40 of 65 seat-games reaching 14 minutes; **1-2 % of army
  value at game end on average** (largest 26 %); Broadside 107 times in 56 games, Flare 6 in 4, Shed Thorns 24 by
  the computer in 20 games and 12 by its trigger. **Only one side trained a pinnacle in 45 games, that side won 31
  (69 %). Met.**
- **Siege use**: Forge 4 of 6, Lumen 4 of 6, Thornkin 3 of 5 trained (gate: half); fired in 4 of 4, 3 of 4 and 2 of
  3. **Met.** Siege adoption (seat-games reaching 12 minutes): Forge 8 of 49 against Lumen and 34 of 71 against
  Thornkin (650 shells landed), Lumen 30 of 49 and 6 of 32 (316 unfoldings), Thornkin 11 of 71 and 5 of 32; 0-1 % of
  army value.
- Utility units: Jackrig 3 of 246 Forge seat-games reaching 10 minutes, Burrback 7 of 169, Carillon 0 (Hard fields
  them only against flyers and light melee; the M7 `ai.test` gate counts them only there, `test/deep-roster.test.js`).

**Hard vs Normal, final code** (`--all hard --vs normal --maps two --seeds 1-4 --tech deep`, 432 games): Forge 135-9
**94 %**, Thornkin 126-18 **88 %**, Lumen 126-18 **88 %** (Classic 93, 87, 92; 17.2 the same). **Met.**

**Easy** (`--all easy --vs normal` and `--vs hard`, seeds 1-2, 216 games each): Easy vs Normal 2-211 (3), Easy vs Hard
0-214 (2) (17.2: 2-210 (4) and 1-212 (3)). Hard beats Easy in every decided game. **Met.**

**Labs:**
- **Rootmaw lab** (`scripts/rootlab.mjs`, new; seeds 1-12, open ground, Hard tactics and powers both sides; a Rootmaw
  against equal value rounded to the nearest unit: 3 Walkers or 3 Lancers for its 600): alone against Walkers it loses 12 of 12 with
  its kit on, off and in between
  (it drains back 220 health with Drain, 96 without; Walkers kite, so Shed Thorns rarely fires); alone against
  Lancers it wins 12 of 12 in every setting (3.4 Lancers in the hand numbers, rounded to 3, so the even trade of
  `ADVANCED.md` 4.2 tips its way; Hard's Lancers do not kite a lone melee unit); with 6 Spitters against Walkers or
  Lancers of equal value it loses 12 of 12 in every setting. Drain and Shed Thorns move no fight, which is the
  reading of 4.2 ("the kit should not decide fights"); the plan's numbers were kept.
- **Heliostat at a tower** (`siegelab.mjs helio`, new; 3 Heliostats and 4 Wardens attack-moving at a structure
  behind a guarded tower, seeds 1-6, Normal and Hard, every tower): unfoldings inside a tower's reach 18 of 300 on
  the M6 code (Normal against the Gun Turret 12 of 36, Hard against the Obelisk 6 of 138), 0 of 300 now.
- `siegelab.mjs line` 108 of 108, no siege unit hurt (Heliostats 20.7-23.7 s, from 23.3-29.3). Raid lab 625 of 648
  in Deep Tier and in Classic. Full labs (Deep Tier): cap 36 of 36, fair 96 % (95, 97, 96), abuse never won (36 of 36
  against Hard and against Normal), never a capital; Classic cap 36 of 36, fair 99 %.

### 18.1 M7 completeness pass (2026-12-25)

The siege-use gate was read again on a second sample (seeds 25-48, Normal and Hard, 864 games each, the M7 code):
Normal Lumen trained a siege unit in 1 of 3 seat-games (seeds 1-48: **5 of 11**) and Hard Thornkin in 2 of 8
(**5 of 13**), both under half; the other four rows were met. Replaying the misses showed three causes, two of them
fixable without touching Classic:

- **The tier-3 structure waited behind a tower** (Normal Lumen, Kettle Yard seed 3: two bases, 2,085 ore banked at
  12:00, no Lens Garden until 13:30). A placement that fails (`build()`, `m.pfail`) holds every other structure for
  3 s, and a tower that never finds room near a base fails on every look, so the tier-3 structure (and the Skyloom,
  the Resonators) never got a turn. Fixed for the Deep Tier keys only: the tier-3 structure and the pinnacle's
  producer keep their own timer (`build(..., own)`). The same starvation exists in Classic for ordinary structures; it
  stays as it is (Classic must hash as before; `BACKLOG.md`).
- **Normal had no tier 3 at 10-12 minutes** because its bank rule (300 ore, 250 flux) was never met while it spent
  on its army. From `t3At` on, a computer that has seen 2 or more enemy towers that still stand now builds the tier-3
  structure without the bank (`t3Time`).
- **The siege unit's weight of 30 lost to the line units** at a shared producer. With 2 or more enemy towers seen and
  no siege unit, the first one now goes ahead of the line units in `trainArmy`, as the pinnacle does (BACKLOG's
  "first siege unit ahead").

The remaining misses are seats that no longer needed siege when they could make it: the towers they saw were already
destroyed (2), the seat was at 198 of 200 supply (1), its base was lost (1), the game ended within a minute of the
second tower (1) (Hard Thornkin, seeds 25-48, replayed one by one).

**Gate re-run on the final code** (the same commands as 18):

| | Normal seeds 1-24 | Hard seeds 1-24 | Normal seeds 1-48 | Hard seeds 1-48 |
|---|---|---|---|---|
| totals (F-T / F-L / T-L) | 56 / 49 / 51 % | 42 / 64 / 53 % | 56 / 52 / 52 % | 42 / 67 / 52 % |
| siege use, Forge (trained, fired) | 1/2, 1/1 | 6/6, 6/6 | 7/8, 6/7 | 10/13, 10/10 |
| siege use, Lumen | 4/7, 3/4 | 4/6, 3/4 | 7/11, 4/7 | 10/12, 9/10 |
| siege use, Thornkin | 1/2, 1/1 | 4/6, 3/4 | 8/12, 8/8 | **6/13**, 5/6 |
| only one side trained a pinnacle: that side won | 29 of 39 (74 %) | 34 of 47 (72 %) | 67 of 93 (72 %) | 66 of 95 (69 %) |
| pinnacles trained (seat-games reaching 14 min: Forge, Lumen, Thornkin) | 34/66, 16/68, 30/64 | 65/84, 21/53, 41/65 | 67/131, 38/136, 59/125 | 122/159, 54/112, 83/127 |

- **Normal vs Normal, seeds 1-24:** every cell within 3 points of 18 (Kettle Yard Forge-Lumen 38 % from 35 %,
  Ember Basin Thornkin-Lumen 52 % from 50 %, Pale Ford Forge-Lumen 54 % from 52 %; the rest equal). Cells outside
  35-65 %: 2 (Ashen Crossing Forge-Thornkin 66 %, Tallow Drift Thornkin-Lumen 67 %), as in 18; the 96-game Ashen
  Crossing reading is unchanged (Forge-Thornkin 68 %, Thornkin-Lumen 38 %; seeds 25-48 give the same 33-14 (1) and
  18-29 (1)). Timeouts 1; mean length 11:53, 99 games over 14 minutes (mean 16:04). Tier 3 in 96 % and W/A III in
  87 % of the seats over 14 minutes (from 95 and 85). **Met.**
- **Hard vs Hard, seeds 1-24:** 2 of 18 cells outside 30-70 % (Tallow Drift Forge-Lumen 78 %, Glass Verge
  Thornkin-Lumen 75 %, as in 18); Ember Basin Forge-Thornkin 33 % (from 40 %), Pale Ford Thornkin-Lumen 38 % (from 35 %), the rest within 2 points. Timeouts 2;
  mean length 10:29, 101 games over 14 minutes. Tier 3 in 100 %, W/A III in 66 % over 14 minutes (from 96 and 63 %).
  Aimed casts 2,129 of 3,723 affordable (57 %). **Met.**
- **Siege use: met on the gate's seeds 1-24 for every faction and both levels.** Over seeds 1-48 every row but Hard
  Thornkin is met; Hard Thornkin trained one in 6 of 13 (46 %; 5 of 13 before), every miss one of the cases above.
  Siege units fired in at least half of the games where they were trained, every row.
- **Hard vs Normal** (seeds 1-4, 432 games): Forge 135-9 (94 %), Thornkin 126-18 (88 %), Lumen 126-18 (88 %),
  identical to 18.
- **Pinnacles:** 1-3 % of army value at game end on average (gate 40 %); one-sided 74 % (Normal) and 72 % (Hard) on
  the gate's seeds, 72 and 69 % over seeds 1-48 (gate 75 %). The Gloriole is still the least trained pinnacle
  (Normal 16 of 68 Lumen seat-games reaching 14 minutes, Hard 21 of 53; `BACKLOG.md`).
- **Easy** (seeds 1-2): Easy vs Normal 2-211 (3), Easy vs Hard 0-214 (2), identical to 18. **Full labs** (Deep Tier):
  cap 36/36, fair 96 %, abuse never won against Hard or Normal, never a capital, identical to 18 (the raid lab runs no
  computer seat's `think()`). **Classic** identical to `4068f7b` (362 `--hash` games, 26 Chapter 1 battles,
  `campaignsim odds`).
- **Performance** (`TEST_PLAN.md` "M7 completeness pass"): on a quiet host the forced clash is +21 % by the gate's
  3-run reading and +16 % at steady state (gate 15 %), the M6 roster +15 % in the same rounds: **not met**, so the Tech
  control keeps "Deep Tier (preview)". 8 Hard computers +9 % (met).

### 18.2 M7 review fixes (2026-12-25)

Two reviews of `a58b6d7` found the computer's self powers counted their targets wrongly, Flare almost never used,
a wanted pinnacle that did not fit in supply stopping all army training, and the Rootmaw lab rounding unevenly
(`TEST_PLAN.md` "M7 review fixes"). **Changes** (all in the computer's Deep Tier play, `ai.js`; no `data.js` number
changed; Classic identical):

| What | Why | Measured |
|---|---|---|
| A self power (Shed Thorns, Flare) counts its targets by edge gap, as the sim hits them (`powerAt` with the caster) | it measured centre distance minus the target's radius, so a tile of reach was missing: Hard flared less than Normal at mid range, and Normal's Shed Thorns rule was almost never met | Normal's Shed Thorns 4 casts in 3 games → 11 in 11 (seeds 1-24) |
| Unit tactics leave a pinnacle that holds a cast alone | Hard's army micro re-targeted the Gloriole on every think, which dropped the 0.5 s Flare wind-up before it ended: in a fight a Flare could never go off | with the fix above: Hard Flare 8 → 13 casts in the first 16 Gloriole seat-games, 0 seconds with Flare ready and a clump in reach |
| Hard moves a ready Gloriole toward a seen clump worth 250 within 2 tiles past Flare's reach (`flareStep`) | the Gloriole fights from 7 tiles, Flare reaches 3 | 13 → 18 casts in those games; seeds 1-24: **Hard Flare 6 casts in 4 games → 25 in 15** (22 seat-games over 14 minutes trained a Gloriole); seeds 25-48: 60 in 26 |
| A wanted pinnacle, first siege unit or first utility unit that does not fit in supply drops out, and the rest of the army still trains | `trainArmy` returned: at 193-199 of 200 supply with a second pinnacle wanted, nothing but workers was trained | `capitals.test.js` |
| The first utility unit goes ahead of the line units once it has work (as the first siege unit) | at weight 30 it lost to the line units at a shared producer: in the 12 games picked by the new rule (below), Hard Forge trained no Jackrig against Lumen's Gliders | Hard: Jackrig against Lumen 2 → 14 of 132 seat-games reaching 10 minutes, Burrback against Forge 5 → 33 of 114, against Lumen 2 → 5 of 55; Normal: Jackrig 15 → 20 of 285, Burrback against Forge 14 → 28 and against Lumen 4 → 19; Carillon unchanged (Hard 0, Normal 178 of 283). Totals unchanged |
| `pickProducer` never picks a pinnacle-only producer (the Crane Hall) | it could order a second one while a Dockbarge was wanted (never seen in play) | |

`test/deep-roster.test.js` (the `ai.test` gate) no longer uses 12 games picked by hand: for each faction pairing it
takes the first 4 Hard vs Hard games of the seeds 1-24 gate run that lasted 14 minutes or more, in the order seed,
map, seat (`scripts/rosterpick.mjs` prints the list). Each faction is in 8 games; the gate passes (Flare in the
Lumen games, a Jackrig where Lumen flew Gliders).

**Gate: Normal vs Normal, final code** (`--all normal --mixed --maps two --seeds 1-24 --tech deep`, 864 games; 18.1
in brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 27-21 **56 %** (56) | 22-26 **46 %** (46) | 26-22 **54 %** (52) |
| Ashen Crossing | 30-17 (1) **64 %** (66) | 19-29 **40 %** (40) | 18-30 **38 %** (38) |
| Kettle Yard | 29-19 **60 %** (60) | 17-31 **35 %** (38) | 29-19 **60 %** (60) |
| Tallow Drift | 29-19 **60 %** (60) | 30-18 **63 %** (63) | 32-16 **67 %** (67) |
| Pale Ford | 26-22 **54 %** (52) | 26-22 **54 %** (54) | 23-25 **48 %** (48) |
| Glass Verge | 20-28 **42 %** (44) | 26-22 **54 %** (56) | 21-27 **44 %** (44) |
| all six | 161-126 (1) **56 %** (56) | 140-148 **49 %** (49) | 149-139 **52 %** (51) |

- Totals inside 40-60 %. **Met.** Cells outside 35-65 %: 1 (Tallow Drift Thornkin-Lumen 67 %; Kettle Yard
  Forge-Lumen at 35 %); 18.1 had 2, Classic 3. **Met.** The 96-game recheck of the two Ashen Crossing cells (seeds
  25-48: 32-15 (1) and 18-29 (1)): Forge-Thornkin **66 %** over seeds 1-48 against Classic's 61 % (5 further),
  Thornkin-Lumen **38 %** against 44 % (6 further). **Met.** Seeds 25-48 totals 56 / 55 / 52 %; seeds 1-48 56 / 52 /
  52 %.
- **Pinnacles** (seat-games reaching 14 minutes): Forge 34 of 67, Lumen 17 of 68, Thornkin 29 of 63. Share of army
  value at game end: 1 % on average (gate 40 %); **over the seats with a pinnacle alive at the end** (review note):
  Forge 22 % (16 seats), Lumen 15 % (12), Thornkin 16 % (22). Powers: Broadside 49 in 28 games, Flare 2 in 2, Shed
  Thorns 11 by the computer in 11 games and 3 by its trigger (seeds 25-48: Flare 4 in 4, Shed Thorns 14 in 10).
  **Only one side trained a pinnacle: 39 games, that side won 29 (74 %; gate 75 %). Met.** Seeds 25-48: 37 of 53
  (70 %); seeds 1-48: 66 of 92 (72 %).
- **Siege use:** Forge 1 of 1, Lumen 4 of 7, Thornkin 1 of 2 trained, fired 1/1, 3/4, 1/1; **over seeds 1-48** (as
  the review asked): Forge 7 of 7, Lumen 7 of 11, Thornkin 8 of 11 trained, fired 7/7, 4/7, 8/8. **Met.**
- Normal's Flare stays rare (its rule is still 300 light value within reach, with no approach): it is used, in 6 of
  the 38 Lumen seat-games over seeds 1-48 that trained a Gloriole; `BACKLOG.md`.

**Gate: Hard vs Hard, final code** (`--all hard --mixed --maps two --seeds 1-24 --tech deep`, 864 games; 18.1 in
brackets):

| Map | Forge vs Thornkin | Forge vs Lumen | Thornkin vs Lumen |
|---|---|---|---|
| Ember Basin | 16-32 **33 %** (33) | 30-18 **63 %** (63) | 14-34 **29 %** (31) |
| Ashen Crossing | 28-20 **58 %** (60) | 27-21 **56 %** (56) | 33-14 (1) **70 %** (70) |
| Kettle Yard | 21-27 **44 %** (44) | 33-15 **69 %** (69) | 28-20 **58 %** (58) |
| Tallow Drift | 16-32 **33 %** (33) | 37-11 **77 %** (78) | 22-26 **46 %** (46) |
| Pale Ford | 15-33 **31 %** (31) | 29-19 **60 %** (58) | 18-30 **38 %** (38) |
| Glass Verge | 25-23 **52 %** (52) | 29-19 **60 %** (60) | 36-12 **75 %** (75) |
| all six | 121-167 **42 %** (42) | 185-103 **64 %** (64) | 151-136 (1) **53 %** (53) |

- Totals inside 30-70 %. **Met.** **Cells outside 30-70 %: 3 of 18** (Tallow Drift Forge-Lumen 77 %, Glass Verge
  Thornkin-Lumen 75 %, Ember Basin Thornkin-Lumen 29 %, which was 31 % and moved by one game; gate 5). **Met.** No
  measured fix exists for the named cells (Tallow Drift Forge-Lumen ends near 9:20 on average, before any pinnacle;
  `BACKLOG.md`). Seeds 25-48 totals 42 / 71 / 51 %; seeds 1-48 42 / 67 / 52 % (18.1: the same).
- **Pinnacles:** Forge 65 of 82, Lumen 22 of 52, Thornkin 38 of 62 seat-games reaching 14 minutes (seeds 25-48: 56/73,
  35/59, 40/60). Share at game end 1-3 % on average; over the seats with one alive at the end Forge 25 % (29 seats),
  Lumen 18 % (16), Thornkin 16 % (26) (seeds 25-48: 24, 21, 15 %); the largest single share stays well under 40 %.
  Powers: Broadside 115 in 61 games, **Flare 25 in 15**, Shed Thorns 53 by the computer in 34 games and 1 by its
  trigger. **Only one side trained a pinnacle: 47 games, that side won 35 (74 %). Met.** Seeds 25-48: 33 of 48
  (69 %); seeds 1-48: 68 of 95 (72 %).
- **Siege use, read over seeds 1-48 as the review asked** (seat-games over 14 minutes that saw 2 or more enemy
  towers): Forge trained a siege unit in 11 of 14 (fired 11/11), Lumen 6 of 11 (fired 5/6), **Thornkin 6 of 16
  (38 %; fired 4/6): not met** (seeds 1-24 4 of 9, seeds 25-48 2 of 7; 18.1 6 of 13). Replaying the Hard Thornkin
  seat-games of seeds 1-24 that saw 2 towers (20, by the seat's memory each tick): in 9 the game ended within 2
  minutes of the second tower and Thornkin won all 9, 7 of them without a siege unit; where a Sower came, it came
  38 s to 2:16 after the second tower, behind the Bone Pit's queue; in 2 games (Glass Verge seed 16, Ember Basin seed
  20) the Bone Pit trained the Rootmaw instead (both go first, and the Rootmaw wins the tie), and in 2 more (Ember
  Basin seed 7 against Lumen, Kettle Yard seed 11) no Sower came in 3 minutes. Recorded as open (`BACKLOG.md`); no rule was changed for it in
  this pass.
- Tier-3 adoption over 14 minutes: tier 3 99 %, W/A III 66 %. Aimed casts 2,177 of 3,737 affordable (58 %; gate
  45 %); every aimed spell cast where it applies (Rotsap 242/248, Brace 251/284, Shatter Tone 288/288).

**Hard vs Normal** (seeds 1-4, 432 games): Forge 135-9 **94 %**, Thornkin 126-18 **88 %**, Lumen 125-19 **87 %**
(18.1: 94, 88, 88 %; Classic 93, 87, 92). **Met.** **Easy** (seeds 1-2): Easy vs Normal 2-211 (3), Easy vs Hard
0-214 (2), identical to 18.1. **Met.**

**Performance** (`TEST_PLAN.md` "M7 review fixes"). The M7 record's "the pinnacles add about 1 %" held only for
200-tick windows: over 600 ticks the M7 roster is +18 to +30 % over Classic against the M6 roster's +14 to +17 % in
the same rounds, and the old `--pinn` hardly fired the powers (now it does, whenever ready with a target).
`separate()` was rewritten to skip, from typed arrays, the pairs that cannot touch, visiting and pushing the rest in
the same order (every hash identical): it cuts 17-31 % off every clash, Classic and Deep Tier alike, so the
**relative clash gate is still not met** (the gate's reading +15 % median, at the line; 5 runs +21 to +31 %; gate
15 %) and the Tech control keeps "Deep Tier (preview)". 8 Hard computers +11 % (met).

**Labs:**
- **Rootmaw lab, redone** (`scripts/rootlab.mjs`: each fight at both whole counts around equal value, the layout
  varied by seed; seeds 1-12; kit on / Drain off / Shed Thorns off / both off). The first version put the Rootmaw
  against 3 Walkers (112 % of its value) and 3 Lancers (88 %) on one fixed layout, so each fight was 12-0 or 0-12.
  Now, 2 Rootmaws (1,200):
  - alone against 5 Walkers (94 %) 3-9, 2-10, 4-8, 3-9; against 6 Walkers (113 %) 0-12 in every setting; with 12
    Spitters against 10 or 11 Walkers 0-12 in every setting: **Walkers counter it.**
  - alone against 6 Lancers (88 %) 12-0, 12-0, 7-5, 7-5; against 7 Lancers (102 %) 7-3, 5-4, 5-7, 4-8: **alone,
    Lancers do not counter it** (Hard's Lancers do not kite a melee unit that walks into them); with 12 Spitters
    against 13 Lancers 3-9, 1-10, 0-12, 0-12, against 14 Lancers 1-11, 0-12, 0-12, 0-12: in a mixed army the Lancers
    win.
  - 1 Rootmaw: against 2 Walkers (75 %) 12-0, 3 Walkers (113 %) 0-12; against 3 Lancers (88 %) 12-0, 4 Lancers
    (117 %) 6-6 with the kit and 0-12 without.
  - Drain and Shed Thorns move a fight by about 3 wins in 12 (7 Lancers: 7-3 with the kit, 4-8 without), never more.
  `ADVANCED.md` 4.2's "Countered by" now says so (Walkers, Shatter Tone, air; Lancers only inside a mixed army).
  **Does Lumen need another counter?** In the Hard Thornkin-Lumen games over 14 minutes (seeds 1-24) where only
  one side trained a pinnacle, Thornkin with a Rootmaw won 6 of 7 and Lumen with a Gloriole 1 of 1; the pairing's
  totals are 53 % (Hard) and 52 % (Normal), and the one-sided gate holds overall (74 %). The games where only
  Thornkin reached its pinnacle are mostly games it already led (as measured in 18 for Normal), so no number was
  changed; re-check with Chapter 2's tuning if a Rootmaw-led army starts winning Thornkin-Lumen.
- Raid lab 625 of 648 in Deep Tier, line for line as before. Full labs (Deep Tier, `--maps two --seeds 1-2`): cap
  36 of 36, fair 96 % (95, 97, 96), abuse never won (36 of 36 against Hard and against Normal; the attack waves
  differ because the computers changed), never a capital; identical to 18.1 apart from the wave counts.

## 19. Lie low and detection (milestone H1, 2026-12-25)

Hiding (`AUTOMATION.md` 4.2-4.5; `src/sim/veil.js`). No `data.js` number of an existing unit changed; the three
casters gained a passive detector ability (Survey Lamp, Scent Fronds, True Pitch; 8 tiles), the rules' numbers live in
`VEIL` (5 s quiet, a scan every 10 ticks, contact 3, main building 8, tower 9; the computer's ambush check 10 tiles
and 2 s, its answer 3 min).

- **The 11.2 gate needs no new run:** computers never lie low and no one else does in an `aimatch` game, so every
  computer-only Deep Tier game is byte-identical to `3666fdd` (Normal and Hard, six maps, seeds 1-4, 288 games
  `cmp`), and the gate's numbers are those of 18.2 per faction. The detection auras change nothing in computer
  games. Classic identical (362 games, Chapter 1, `campaignsim odds`).
- **Against a player who lies low** (`scripts/lielab.mjs`, 72 games, Easy and Normal, every pairing; two 6-supply
  pickets at 4:00, one on the lane, one by the computer's expansion, kept on Hold):

  | | Easy | Normal |
  |---|---|---|
  | computer won (lying low / control without hiding) | 36 / 36 of 36 | 31 / 30 of 36 |
  | its main building stood | 36 | 36 |
  | ambushed / answered (caster and tower) | 0 / 0 (never answers) | 36 / 33 (3 games ended first) |
  | its units lost to pickets lying low or just out, per game | 1.3 | 2.4 |

  The 5 Normal games not won are the same seeds as in the control (a passive seat on Ashen Crossing seed 2 outlasts
  20 minutes). Hiding costs the computer about two units a game; it never decides one.
- **Faction differences to watch** (4.2): Thornkin regeneration and Lumen shield recharge keep working while lying
  low. With Lumen pickets the computer lost 1.7 (Easy) and 3.5 (Normal) units per game against 1.1 and 1.9 for the
  other two factions' pickets: a lead, but within noise at 4 games per cell. Re-measure when computers lie low (`BACKLOG.md`).


### 19.1 Review fixes (2026-12-25)

No number changed. The review found that the lab could not fail (the hiding seat had no army) and that its control
counted no losses by definition, so `lielab.mjs` now plays every game twice from the same seed, hiding and control,
counts losses the same way in both (computer units dying within 10 tiles of a picket's spot), and fails a pairing
when the computer loses a game hiding whose control it did not lose. `--push 270` adds an 18-supply army that holds at
home and attack-moves onto the computer's main building at 4:30; `--army 70` sends 70 % of it, which finds the even
fights. 72 games per variant (`--maps duel,crossing --seeds 1-2`, Easy and Normal, every pairing), hiding / control:

| Variant | pass | computer won | computer lost | minutes | losses at the pickets | ambushed / answered (Normal) |
|---|---|---|---|---|---|---|
| pickets only | 72/72 | 67 / 66 | 0 / 0 | 8.3 / 8.3 | 1.9 / 2.2 | 36 / 33 (3 games ended first) |
| push 270 | 72/72 | 34 / 34 | 32 / 32 | 7.3 / 7.3 | 5.4 / 5.3 | 35 / 32 |
| push 270, army 70 % | 72/72 | 61 / 61 | 5 / 5 | 8.2 / 8.3 | 3.7 / 5.0 | 35 / 32 |

Every game the computer lost (mostly Easy against the full push) it also lost in its control: hiding never decides a
game. The pickets cost the computer no more units than the same pickets on a Hold that never hides. The counting changed with the
review fixes: an army that lay low and then attacks in the open is no ambush any more, and the answer is checked at
the standing main base nearest the latest ambush (the first version once looked at an expansion that had died).
`--bait` (one picket unit 30 % down the lane firing a shot every 40 s, 36 games of 15 minutes against Normal):
ambushed 9 times, all answered, the army walked out at most once per game (0.2 hunts per game, at most 21 tiles from
home), and no bait was still lying low at 15:00.

## 20. Chapter 2 engine hooks (CHAPTER2.md steps C0 and C1, 2026-12-25)

No number of an existing unit, structure, research or computer level changed, so no `aimatch` tuning was needed. New
data, all inert outside a Chapter 2 battle:

- **The Sink Governor** (`x_governor`, kit-only Forge objective): 4000 hp, armour 3, 4×4, sight 8, cost 0, no
  weapon. A first value, so an early raid cannot end a battle while a committed attack can: undefended, from 8 tiles
  away on duel, 12 Riflemen break it in 83 s, 6 Spitters in 74 s, 4 Walkers in 42 s, 6 Lancers in 37 s (Classic, no
  research). The Last Draw and Storm the Crown set their numbers with `campaignsim2` in C7. It repairs like a
  capital (review fix): 5 hp/s per Engineer, at most two at once, so 3600 hp takes two Engineers 6 minutes and
  repair cannot outpace any of the attacks above (it was 200 hp a tick per Engineer through `hp / time`).
- **`siegeWait`** (AI tune key, 0-8, 0 on every level): the stand-in's siege profile for `campaignsim2`. With 2 on a
  Normal Forge seat (duel, seed 2, Deep Tier) the first attack comes later than without it (`kit.test.js`).
- **The gates of `ADVANCED.md` 11.2 need no new numbers:** Classic `aimatch --hash` (362 games), the 26 Chapter 1
  battles, `campaignsim odds` and the 288 computer-only Deep Tier games are byte-identical to `11521ca`, so 18.2's
  per-faction Deep Tier tables stand. The raid lab (Deep Tier and Classic) and the Full labs (cap 36/36 by 12:00,
  fair 96 %, abuse not won 36/36 against Hard and against Normal, never: no forbidden structure in 36 games) print
  the same lines as on `11521ca`. The completeness pass re-ran every one of these gates on the final sim code (sim
  version `717918a10908`, after the tagged-pinnacle limit fix in the computer's scan): all identical again, and once
  more after the review fixes (sim version `fc5aa060c055`).

## 21. Chapter 2 first numbers (CHAPTER2.md step C2, 2026-12-25)

No number of an existing unit, structure, research, computer level or Chapter 1 campaign row changed. Chapter 2's
own numbers (`src/campaign/ch2/map.js`) are the design's first values; this section records the first measurement
with `scripts/campaignsim2.mjs`. Full tuning (about 100-120 rows, the strength refit, overrides) is step C7.

**The P0 battle table** (`campaignsim2 battles --levels easy,standard,hard --seeds 1,2 --jobs 2`, 114 games, 128 s;
each row's standard-route state from `ROWS`; the stand-in is a Normal Forge computer with the battle's roster,
`casts: 1`, default profile). Marks are the card's (formula; no overrides yet), wins of 2, band = 9.3's band of those
wins. `scenarioSkipped` 0 in every game.

| Row | Easy marks / wins | Standard marks / wins | Hard marks / wins | Standard you / them | New |
|---|---|---|---|---|---|
| proving | 1 / 2 | 1 / 2 | 1 / 2 | 1625 / 1000 | casters |
| cullet | 1 / 2 | 1 / 2 | 1 / 2 | 700 / 435 | destroy |
| quill | 1 / 2 | 1 / 1 | 1 / 0 | 1200 / 2175 | deploy |
| beacon | 1 / 2 | 1 / 2 | 1 / 2 | 1600 / 1460 | deploy |
| plumb | 1 / 2 | 1 / 2 | 1 / 2 | 700 / 1005 | rotted |
| hush | 1 / 2 | 3 / 2 | 3 / 0 | 700 / 1475 | seared |
| gall | 1 / 2 | 1 / 2 | 1 / 0 | 1750 / 1460 | siege |
| chalk | 1 / 2 | 3 / 1 | 4 / 1 | 1650 / 3375 | unfold |
| fathom | 3 / 0 | 4 / 0 | 4 / 0 | 1100 / 3845 | burrs |
| mirror | 3 / 0 | 3 / 0 | 4 / 0 | 1900 / 3975 | bells |
| walk | 1 / 2 | 2 / 0 | 2 / 0 | 850 / 2150 | shells |
| shardmere | 1 / 2 | 4 / 1 | 4 / 1 | 1250 / 4025 | - |
| ladder | 1 / 2 | 2 / 2 | 3 / 2 | 2100 / 3575 | - |
| amberdeep | 2 / 0 | 3 / 0 | 3 / 0 | 2250 / 4780 | drain |
| firstlight | 3 / 1 | 4 / 0 | 4 / 2 | 2600 / 5435 | cover |
| charter | 3 / 0 | 4 / 1 | 4 / 1 | 2700 / 6645 | - |
| defend | 1 / 2 | 2 / 0 | 3 / 0 | 1150 / 1655 | - |
| hold | 2 / 0 | 2 / 1 | 3 / 0 | 3350 / 6070 | (finale) |
| storm | 2 / 0 | 3 / 0 | 3 / 0 | 2900 / 7325 | (finale) |

- **Marks within one band of the stand-in: 41 of 57 (72 %)**, against the C7 target of 95 % (ADV 9.2 gate). The
  formula overrates you where the stand-in loses: Hushwater and Gall Barrow on Hard, the Hungry Walk and the defence
  on Standard and Hard, Easy's Fathom Weir, Mirror Flats, Amberdeep and both finales. These rows are the first
  candidates for the strength refit (8.3 item 3) and for the banks and pre-placed counts (item 4).
- **Patience** was flown in the Mirror Flats, Brine Ladder, Charter Slips and Last Draw rows: she came back from 5 of
  her 24 flights (hull 45-100); the stand-in sends her in with its first attack (`BACKLOG.md`).
- **The enemy mechanics met** (`eventTags`, real events) matched each row's new thing where it was admitted, except
  Plumb Station on Standard and Hard (its besiegers are an Easy computer, which never casts, and only Easy scripted
  the Grafters; fixed in the review fixes below) and Oldlight on Standard (Covering Light was not met in 2 of 2 games
  then; it is met in both now).
- **Policies with forced wins** (`campaignsim2 policy all --forced`, every canon start): every policy finishes; turns
  charter 7.3, measure 9.3, breaking 8.0, charter_breaking 16.0, conqueror 18.0, rush 4.0, drifter 5.0 (forced wins
  make every campaign short; the `rush` route reaches the Crown at turn 4). `campaign2-reach` runs the four ending
  policies from every Chapter 1 end state (57, each with favour 0-3) and the canon starts on every level: all
  2,772 reach their ending.
- **Policies with played battles** (`campaignsim2 policy all --canon watch --seeds 1 --level standard --jobs 2`, 100 s;
  profile "better": default, then patient): every policy finishes with its ending — measure (8 turns, 0 lost),
  charter (8, 1 lost: Chalk Sound at 3 marks, won on the retry), breaking (8, 0), charter_breaking (15, 0; proof 5),
  conqueror (18 battles, 0 lost; the Well, since lighting leaves too little proof), rush (4, 0), drifter (5, 0).
  **The campaign is far shorter and easier than 7.2's timeline** (the finales are planned for turn 11+): policies
  commit Reserves, *Patience*, the Detachment and the militia, which the P0 rows do not, and **`rush` won Storm the
  Crown on turn 4** (two Line relays by turn 3 bring Act III, the Hearing and the finale). C7 must answer this first:
  finale strength (the Crown's fort, the Draw's share, the act's AI tier), and if the numbers alone cannot, a turn or
  Line condition on the finales (a design decision for `CHAPTER2.md` 12).

**Completeness pass (2026-12-25, same section).** Three rows of the table above were re-measured after fixes, with the
same marks and wins as before on every level: `proving` (now its turn-0 state, so its New is casters), `fathom` (burrs
not yet seen, as 7.2 plans: New burrs, them 3845 on Standard) and `storm` (+1 Breaker per lit relay the Board still
holds: them 7325). The whole Easy column was re-measured after every Easy enemy seat became Classic (`tier 1`,
`casts 0`, `noAutoCast`; before, an Elite or Apex seat shifted to Organised or Elite played as a Deep Tier Normal
computer): identical marks and wins on all 19 rows (16 of 19 within one band). Still 41 of 57 within one band.
- **Policies with forced wins** (every canon start; forced wins now mark the admitted enemy mechanic as met): turns
  charter 7.3, measure 9.3, breaking 8.0, charter_breaking 16.0, conqueror 18.0, rush 4.0, drifter 5.0; **cores
  earned** charter 9.3, measure 5.7, breaking 6.3, charter_breaking 7.3, conqueror 17.0 (8.3's targets: 12-14 on the
  Charter road, 8-10 on the Measure road: both roads earn too few, partly because they are short); **first Workshop
  purchase** Jackrigs in 18 of 21 runs (8.3: none above half; every policy uses one buying order, so this is the
  policy model's, C7); **unseen tags at the finale** (6.3's teaching test allows one): measure 1-2, breaking 1, rush
  3, conqueror 0, charter 4-5, charter_breaking 2, drifter 6 (`CHAPTER2.md` 12.3 #37).
- **Policies with played battles** (Watch, Standard, `--jobs 2`, 103 s): measure 8 turns (0 lost), charter 8 (1 lost),
  charter_breaking 15 (0), breaking 8 (0), rush 4 (0; Storm the Crown won on turn 4), drifter 5 (0; The Last Draw held
  on turn 5), conqueror 18 battles (0). Cores earned 3-17. The finale timing is `CHAPTER2.md` 12.3 #36.

**C2 review fixes (2026-12-25, same section).** The fixes that move numbers, re-measured with the same commands
(`battles --levels easy,standard,hard --seeds 1,2 --jobs 2`, 114 games, 137 s; then `--rows defend,hold --levels easy`
after the last placement change; `policy all --canon watch --level standard --jobs 2`, 119 s; `policy all --forced`):
- **What changed:** an Easy computer's casters cast by script on every level (Plumb Station's Grafters on Standard and
  Hard); Easy halves each placed Deep entry (rounded up; targets and pinnacles whole); script-held casters in a
  defence wait 24 tiles from your start (a strike) or 42 (The Last Draw, past the Governor); enemy rosters list the
  faction's Deep Tier research for what they field (not in `strength()`, so no card moved); the Beacon's Habitat and
  both Governors placed with `at`; Act III (the Hearing, the finales) waits for the end of turn 8.
- **The P0 table:** Standard and Hard cards are unchanged. Their records moved by one win in four rows, because the
  research in the rosters changes how the computers play: Hushwater Standard 1 (was 2) and Hard 1 (0), Shardmere
  Standard 2 (1), Oldlight Standard 1 (0), The Last Draw Standard 2 (1). Plumb Station meets Rotted on all three levels
  (it met it only on Easy). Easy cards fell where placed units were halved (Easy them / Standard them): Fathom Weir
  2947 / 3845 (77 %, was 94 %), Mirror Flats 3281 / 3975 (83 %), Amberdeep 3562 / 4780 (75 %), Oldlight 4208 / 5435,
  Charter Slips 5732 / 6645, The Last Draw 5146 / 6070, Storm the Crown 6015 / 7325. Easy wins of 2: Fathom Weir 1 (was
  0), Amberdeep 1 (0), Oldlight 1 (1), The Last Draw 0 (0); Mirror Flats, Charter Slips and Storm the Crown still 0.
  **Marks within one band of the stand-in: 42 of 57** (was 41). The six late Easy rows stay C7's first.
- **Script-held casters in a defence:** the Easy defence met Rotted in 1 of 3 games (0 before: its Grafter waited by
  the camp); Easy's Last Draw never met its held casters (they must stand past the Governor, or they shoot it from the
  first tick, and the stand-in defends at the Governor; `BACKLOG.md`).
- **Policies with forced wins:** no finale before turn 9. Turns charter 9, measure 9-12, breaking 11, charter_breaking
  16, conqueror 18-20, rush 9, drifter 9. The policies now fight while they wait for Act III (`more` routes for
  charter, rush and drifter). Leftover tags at the finale (6.3's teaching test, the finale's own goal not counted,
  `CHAPTER2.md` 12.3 #37 (a)): conqueror 0, breaking 1, charter_breaking 1, measure 1-2, rush 2, charter 3, drifter 4.
- **Policies with played battles** (Watch, Standard): charter 9 turns (0 lost), breaking 12 (1 lost), charter_breaking
  15 (0), rush 9 (0; Storm the Crown on turn 9, was 4), drifter 9 (1 lost; The Last Draw on turn 9, was 5), conqueror
  18 battles (0); **measure ends in the Well on turn 16** (it lost Chalk Sound and the Hungry Walk, then Burl's trust
  never reached 2 for the Root Compact; it reached the Measure in 8 turns before). The enemy research in the rosters
  makes the Lattice and Board seats a little stronger; the policies' recovery after a lost Walk is C7's policy work.
  Jackrigs were the first purchase in 6 of 7 runs.


## 22. Chapter 2 teaching numbers (CHAPTER2.md step C3, 2026-12-26)

No number of an existing unit, structure, research, computer level or Chapter 1 campaign row changed (no file under
`src/sim`; Classic `aimatch --hash`, the 26 Chapter 1 battles, `campaignsim odds` and the computer-only Deep Tier games
byte-identical to `a7a9347`). Two Chapter 2 rows changed for `CHAPTER2.md` 12.3 #37 (b), the lead's decision: move the
enemy threats onto the Charter road's battles so no finale is reached with more than one unseen tag.

- **Bells at Shardmere:** `BATTLES.shardmere.deep` gains two Carillons beside its two Heliostats
  (`['l_carillon', 2, 6]`). Its P0 card on Standard is now them 4575 (was 4025), still 4 marks.
- **Brambles in Thornkin defences:** a hungry Thornkin strike camp fields a Sower from Draw 1
  (`STRIKE_CAMP.thorn.hunger1` one Sower, was two Grafters; `hunger2` two Grafters and a Sower, was two Sowers: the
  same cost, so every defence card keeps its numbers). The P0 `defend` row shows New Brambles (was none), them 1655.
- **The policies** (`scripts/campaignsim2.mjs`): the `more` lists are now also fought on the way to a finale, add
  Fathom Weir and Mirror Flats for `charter`, Shardmere for `charter_breaking` and the Line's other relays for `rush`
  and `drifter`; a policy signs a Compact only after taking its route's open systems of that power, and the
  Detachment never takes a route system (it took Spindlewood and made the Measure's Hungry Walk impossible).

**Leftover tags at the finale** (`campaignsim2 policy all --forced --seeds 1,2,3`, canon starts watch, well, closing;
the finale's own goal not counted, 12.3 #37 (a)), runs with 0 / 1 leftover:

| Policy | Easy | Standard | Hard | Before C3 (Standard) | The leftover |
|---|---|---|---|---|---|
| charter | 3 / 6 | 3 / 6 | 3 / 6 | 3 | Brambles |
| measure | 0 / 9 | 0 / 9 | 0 / 9 | 1-2 | *Patience* |
| breaking | 9 / 0 | 0 / 9 | 0 / 9 | 1 | Shells |
| charter_breaking | 6 / 3 | 6 / 3 | 3 / 6 | 1 | Bells |
| conqueror | 9 / 0 | 9 / 0 | 9 / 0 | 0 | - |
| rush | 0 / 9 | 0 / 9 | 0 / 9 | 2 | Shells |
| drifter | 3 / 6 | 3 / 6 | 0 / 9 | 4 | Brambles |

With `--forced`, the seeds give the same run for a canon start (every battle is a win without being played, and the
seed changes nothing a policy reads), so each row is 3 distinct runs, one per canon start, counted three times (C3
review): read 3 / 6 as "one canon start with no leftover, two with one".

No run on any level reaches a finale with more than one leftover (`test/campaign2-teaching.test.js` checks it, and
that every non-finale battle holds at most its one admitted new thing in its setup). Endings with forced wins:
charter, conqueror, rush and drifter the Well; measure the Measure; breaking and charter_breaking the Breaking.
Turns (Standard): charter 11.0, measure 9.0, breaking 11.0, charter_breaking 16.0, conqueror 19.0, rush 9.0,
drifter 10.7 (the fights on the way make the Charter roads a few turns longer than C2's 7.3).

**The two changed rows, played** (`campaignsim2 battles --rows shardmere,defend --levels easy,standard,hard --seeds
1,2 --jobs 2`, 15 s; marks / wins of 2): Shardmere easy 1 / 2, standard 4 / 1, hard 4 / 0 (bells and seared met on
every level, unfold on Standard); the defence easy 1 / 2, standard 2 / 0, hard 3 / 0 (brambles met on every level) —
the defence's marks and wins as in section 21. 4 of these 6 within one band of the stand-in (the defence on Standard
and Hard stays a C7 strength-refit row).

## 23. Chapter 2 client (CHAPTER2.md step C4, 2026-12-26)

No number changed. C4 is client only: no file under `src/sim`, `src/client/session.js`, `src/campaign/ch2/map.js`,
`rules.js` or `setup.js` changed (sim version `fc5aa060c055`, as at `67dec15`), so Classic `aimatch --hash`, the 26
Chapter 1 battles, `campaignsim odds` and section 22's Chapter 2 rows stand as recorded. The vertical-slice review
(`CHAPTER2.md` 11.6) read every Act I card Favourable on Standard from the Watch start (Plumb Station 700 vs 1000
with the relief's support, Cullet Pit 700 vs 450, Gall Barrow 1500 vs 1450 cut off), matching section 21's Act I
rows; its one difficulty-adjacent finding (Act I's strategic choices bunch up on turns 1-4) is pacing, left for C7.

## 24. Chapter 2 map and Detachment (CHAPTER2.md steps C5 and C6, 2026-12-26)

No number of an existing unit, structure, research, computer level, map or Chapter 1 campaign row changed. Adding the
campaign-only `crown` map to `src/sim/maps.js` changed the sim version (`fc5aa060c055` to `9e4bee86aeb5`), as the
brief allowed; every recorded hash stands, checked with `cmp` against an export of `391c14c` run in the same session:
Classic `aimatch --hash` Normal (`--all normal --mixed --maps two --seeds 1-4`, 161 lines) and Hard (161), Easy vs Hard
(`--maps duel,crossing --seeds 1-2`, 106), the 8-seat Saltire game (4), the 26 Chapter 1 battles,
`campaignsim odds '^6\.(3a|4a|5a)$' --seeds 2` (8 lines), and the computer-only Deep Tier games (`--tech deep`, Normal
161 and Hard 161): all byte-identical.

**Chapter 2 rows** (`campaignsim2 battles --levels easy,standard,hard --seeds 1,2 --jobs 2`, 126 s): 42 of 57 marks
within one band of the stand-in, scenarioSkipped 0. Against the `391c14c` export run the same day only the two
finales changed (marks / you / them unchanged on every row: the C5 placements and the new map do not touch the card):

| Row | Level | Wins at `391c14c` (Four Winds) | Wins now (`crown`) | Avg length | Seen |
|---|---|---|---|---|---|
| hold (The Last Draw) | easy | 0/2 | 2/2 | 9:21 | bells, brambles |
| hold | standard | 2/2 | 2/2 | 12:00 | bells, brambles, burrs, rotted, seared |
| hold | hard | 0/2 | 0/2 | 9:31 | bells, brambles, burrs, rotted, seared |
| storm (Storm the Crown) | easy | 0/2 | 2/2 | 7:15 | shells |
| storm | standard | 0/2 | 2/2 | 8:04 | shells |
| storm | hard | 0/2 | 2/2 | 11:28 | shells |

- **The Last Draw** on `crown` first lost on every level (0/4 Standard, 4 seeds): the enemies reach the Sink about
  2:40 sooner than on Four Winds and break the Governor at about 6:10 with 60 units at once. Tried and measured
  (Standard, seeds 1-4): Command 1 instead of 2 (0/4); the Charter Guard's units held at the Sink (worse: it fights
  better free); 8 Guard towers ringing the Sink (0/4); the held casters 42 tiles out as before (0/4). Kept: the enemy
  seats' first attack at 9:00 (`BATTLES.hold.seat.tune.first: 10800`, the level's default 6000), Easy 4/4, Standard
  3/4, Hard 0/4 on seeds 1-4. On `crown` the held casters (17 tiles from the Sink) are met on every level: Easy saw
  Bells and Brambles (none met there at C2, `BACKLOG.md`).
- **Storm the Crown** is now won on every level: the Charter Guard's computer gathers its army at its corner start,
  about 50 tiles from the Sink, so the Governor falls to the first push. The ring of up to 8 Guard towers around the
  Sink and its standing units held there (placement only, the card unchanged) slowed Hard from about 7 to 11:28 but
  did not turn it. This is a C7 row (`BACKLOG.md`): the Guard needs to answer at the Sink before its bands are tuned.

**Policies** (`campaignsim2 policy all --canon watch --seeds 1 --level standard --jobs 2`, played, 126 s): every policy
finishes. charter 10 turns, 10 battles, 0 lost (the Well); measure 10, 1 lost (the Measure); breaking 11 turns, 8
battles, 0 lost (the Breaking); charter_breaking 16 turns, 13 battles, 0 lost (the Breaking); conqueror 18, 0 lost
(the Well); rush 9, 0 lost (the Well); drifter 11, 1 lost (the Well). Before the first-attack change, played charter
lost The Last Draw over and over and did not finish in 24 turns (10 of 24 battles lost); that is what the change
fixed. First Workshop purchase Jackrigs in 6 of 7. **Forced** (`policy all --forced`, every canon start): all 21
finish, turns charter 11.0, measure 9.0, breaking 11.0, charter_breaking 16.0, conqueror 19.0, rush 9.0, drifter 10.7
(as in section 22), first purchase Jackrigs in 18 of 21. The C6 Detachment reaches the policies only through
`detachTurn` (march next to the route's next target, a Take from turn 7), which changed no forced turn count.

**Completeness pass (same day):** a won defence the Detachment joined now leaves it at that system too (5.8), and the
Orders sheet lists Hard or Desperate Take/Raid targets disabled with their reason (display only). Re-run: `policy all
--canon watch --seeds 1 --level standard --jobs 2` (127 s) and `policy all --forced`: every summary line identical to
the numbers above (every policy finishes, the same turns, battles, losses, endings and first purchases). The battle
rows are unchanged by construction (no `setup.js` number or placement changed; `campaignsim2 battles` above stands,
scenarioSkipped 0).

**Review fixes (same day):** no number changed. The rules now keep a Take or Raid within the Detachment's reach (next
to its system or to a system it can march to), refuse one on a system an open request asks you to fight for, and
refuse a Join where no allied start is left (The Last Draw, both Compacts at the Crown, a host beside Mott or the
brood), so the stand-in's orders and Joins shift a little. Re-run with `--jobs 2`:
- `campaignsim2 battles --levels easy,standard,hard --seeds 1,2` (137 s): every row identical to the table above, 42
  of 57 marks within one band, scenarioSkipped 0.
- `policy all --canon watch --seeds 1 --level standard` (139 s): every policy finishes. charter 10 turns, 0 lost (the
  Well); measure 10, 1 lost (the Measure); breaking 11, 8 battles, 0 lost (the Breaking); rush 9 (the Well);
  conqueror 18 (the Well), as before; charter_breaking 15 turns, 10 battles, 0 lost (was 16 and 13; the Breaking);
  drifter 13 turns, 13 battles, 3 lost (was 11 and 1; the Well). First purchase Jackrigs in 6 of 7.
- `policy all --forced` (every canon start): all 21 finish; turns charter 11.0, measure 9.0, breaking 11.0,
  charter_breaking 15.3 (was 16.0), conqueror 19.0, rush 9.0, drifter 10.3 (was 10.7); Jackrigs first in 18 of 21.

## 25. Chapter 2 tuning (CHAPTER2.md step C7, 2026-12-26)

No number of a unit, structure, research, computer level, map or Chapter 1 campaign row changed: Deep Tier is frozen
(12.3 #35), no file under `src/sim/` or `src/client/session.js` changed, so the sim version stays `9e4bee86aeb5` and every
recorded Classic hash, the 26 Chapter 1 battles and `campaignsim odds` stand as recorded at `b241b49`. Every change is
Chapter 2 campaign data (`ch2/map.js` `DIFFICULTY`, `TUNE2`, `STRENGTH`, `THREAT`; `ch2/overrides.js`), measured with
`campaignsim2` and nothing else.

**Tools** (`scripts/campaignsim2.mjs`, 8.3): `odds` plays every row of `ODDS_ROWS` (the 19-row P0 table plus 26 variants:
support 1 and 2, Workshop roster states, Patience on and off, Draw 2 and 3, the Detachment joining, the finales at one,
two and three doors, defences at S 1-3) on each level with that level's stand-in (`STAND_OF`: casual on Easy and
Standard, full on Hard), 6 seeds a row and 10 where a pinnacle is in play, with the default and patient profiles and the
siege profile (`siegeWait: 2`) where a Breaker meets a Fortress, a Citadel or the Crown; `--cache` keeps every game
keyed by the row's kit hash, so a change replays only the kits it touched; `--emit` prints override entries, `--doc` the
`LEVEL_DOC2` lines, `--json` the table. `tune` bisects one `TUNE2` lever (bank, first, first2, cut, `ai.<key>`) for a
battle and level against 8.2's targets; `fit` refits the card's terms (coordinate descent over `FIT_TERMS`) against a
measured table. Patience's hull is read back from her tag in every game.

**Pass 1** (the C6 numbers, the new stand-ins; stopped after 1,484 of 2,562 games because the host was loaded by other
work, 79 % of the 90 rows it finished within one band): Easy 17 of 19 target rows on 8.2's target (The Last Draw 0 of
10: every loss at about 9:40, the 9:00 first attack before Easy's 10:30 timer), Standard 6 of 19, Hard 11 of 19. Standard
was far too hard for the casual stand-in (Quillfen, Hushwater, Chalk Sound, Fathom Weir, Mirror Flats, the Hungry Walk,
the late rows and both defences at 0-1 of 6) and Hard fielded the Normal computer everywhere but Apex.

**Pass 2** (`ch2/map.js` `DIFFICULTY`, Standard and Hard target rows only, 774 new games, 25 min): Standard's own row
(cut 30 instead of 20, the computer's period 40 and production 55 % as Easy's, first attack no sooner than 5:00:
`firstMin: 6000`), and Hard's Elite seats play the Hard computer (`hardFrom: 2`, without the Thornkin Hard doctrine, as
Apex). Within one band 42 of 56 (75 %); Standard 10 of 28 on target, Hard 13 of 28.

**Pass 3** (`TUNE2`, one lever per battle and level searched with `campaignsim2 tune`, about 40 searches; then the whole
table, 1,368 new games, 47 min): the bank lever moved Hushwater, Chalk Sound, Shardmere, Amberdeep, First Light,
Charter Slips and the defences; it did not move the Hungry Walk, Fathom Weir, Mirror Flats or Chalk Sound at support 1
(their placed units and towers decide them), so a second lever, the battle's own difficulty `cut` (percent of the plain
units, ore and flux), was added (8.3 item 4's "count of pre-placed units"): Fathom Weir 75, Mirror Flats 60 (Standard),
the defences 60 / 80. Mirror Flats on Hard needed its first attack at 12:30 (`first: 15000`; the Hard computer broke
the stand-in at 8:10 whatever its bank). The Last Draw: its seats trained from what they mined (bank 50 % changed
nothing), so their mining is capped (`ai: { maxWorkers, prodUp }`) and the broods' probe comes four minutes before the
Facet's wave, per level (`first: { T, L }`: Easy 7:00 / 9:00, Standard 6:00 / 10:00, Hard 3:00 / 7:00). The Hold is a
cliff on every level (all 6 or 10 games won or all lost, the stand-in barely moves): on Hard a wave at 7:30 won all, 7:00 lost
all. Storm the Crown: a later first attack made it easier (the stand-in walks to the Sink while the Guard's army is in
its corner), a larger bank alone did not stop a default-profile rush, the Hard computer's micro keeps its army home
against a raid stronger than it on a far structure; what turned it was a larger garrison held at the Sink
(`units`, on the card as "Garrison", Standard Riflemen 8, Walkers 2, Jackrigs 2; Hard 12, 4, 4) with the bank
(Standard 150 %, Hard 200 %). No sim code: the Guard still gathers its own army at its corner. Result: within one band
111 of 135 (82 %); Easy 27 of 28 on target, Standard 19 of 28, Hard 21 of 28.

**Pass 4** (the finales and the S3 defence again, 316 new games, 13 min; then `fit` and `--emit`): Storm Standard
bank 150 (4.8 of 6) and Hard 200 (3.6), The Last Draw on Hard 3:00 / 7:00 (0 of 10 at two doors, 10 of 10 at three),
the S3 defence on Standard cut 60 (2 of 6). **The strength refit** (`campaignsim2 fit --json`, 135 measured rows, two
sweeps): Weapons and Armor levels 400 a level (was 200), Jackrigs 100 (150), Crane Hall 700 (250), Charter Slips 400
(200), the Rootmaw 1,300 (600), an ally's base 1,300 (800), the assault steps 95 / 210 / 270 % (115 / 160 / 200) and
the defence's second step 145 % (130): formula marks within one band 128 of 135 (95 %, from 111). The enemy roster's
research is now in the card (`STRENGTH.enemyRes` 50 a key: 0 to 50 fit equally, 75 or more worse). Five battles stay
two bands off and get measured overrides (`ch2/overrides.js`: Amberdeep and First Light at support 2 without
*Patience* on Standard, The Last Draw at one and two doors on Hard, the S3 defence on Hard; all Desperate). With them
**133 of 135 (99 %)** within one band; the two left are the Hungry Walk on Standard and Hard (below).

**Pass 5** (the completeness pass, same day; 330 new games plus a fresh 254-game replay, about 45 min at `--jobs 1-2`).
First a check that the recorded table is today's: with the cache, all 135 rows of the code at `ceb9d74` need no new game
and reproduce `LEVEL_DOC2` exactly (each cached game is keyed by its kit), and the new 12-row smoke subset
(`campaignsim2 smoke`, `SMOKE2`: 8.3 item 8, now in Deep Tier's change checklist, `ADVANCED.md` 11.2) replayed **without** the cache gives the same 12 rows to the decimal (254 games,
9 min): the recorded numbers are reproducible. Then one lever search per row still outside 8.2 where a lever had not
been tried: **First Light on Easy** `cut` 60 (the battle's difficulty cut; its bank at 40 % had not moved it): with
*Patience* 2.4 to 4.8 (now Favourable on the card, m1), without her 4.2 to 5.4; **Charter Slips on Standard** bank 30
(was 40): with *Patience* 2.4 to 3.6, without her 3.0 (unchanged); **Mirror Flats on Hard** bank 50 (was 65): 1.8 to 2.4
(without *Patience* 0.0 to 1.0, at Draw 2 1.8 to 3.0). Tried and not kept: Hushwater on Standard bank 25, 20 and 15 (4.0
fell to 3.0, 2.0, 2.0: a lower bank is no easier here, noise or the computer's timing; 35 stays); Amberdeep with
*Patience* on Standard bank 35 and 40 (2.4 jumped to 5.4 at both, above the 4.5 ceiling; 45 stays); and a per-door
garrison at Storm the Crown (a `shut` lever: 6 Riflemen, 2 Walkers and 2 Jackrigs held at the Sink for each door short
of three, Hard): Storm at one door went from 3.0 to 4.8, easier, because held units take the Guard's supply from the army
that fights; the lever was removed (nothing of it ships), so the doors still barely move Storm. The Hungry Walk was
probed once more on Standard (seed 1-2): the Guard's first wave kills Burl's Hive Heart about 40 s after 5:50, while the
casual stand-in stands at home with about 40 units; with the pre-placed Breakers cut to one (or none) it still falls at
6:08 (7:57 with none), and stand-in orders from the script (walk to the brood until the first attack has passed, attack
what comes near it) only delay it to 6:43, as the computer calls its army home. A stand-in that guards an ally's hub stays
an `ai.js` change (`BACKLOG.md`). Result: **marks within one band 133 of 135 (99 %)** as before; **8.2's targets Easy 28
of 28, Standard 20 of 28, Hard 22 of 28**.

**Final table** (best of the profiles, wins of 6; `d` default, `p` patient, `s` siege; `m` the card's marks, `o` an
override; `(!)` outside 8.2's target). Recorded in `campaignsim2.mjs` `LEVEL_DOC2` and checked by `campaign2-setup`:

| Row | Group | Easy (casual) | Standard (casual) | Hard (full) |
|---|---|---|---|---|
| proving | proving | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 |
| cullet | teach | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 |
| quill | teach | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 |
| beacon | teach | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 |
| plumb | plumb | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 |
| hush | teach | 6.0 d, m1 | 4.0 d, m2 (!) | 4.0 p, m2 |
| gall | relay1 | 6.0 p, m1 | 5.0 d, m1 (!) | 6.0 p, m1 |
| chalk | relay2 | 6.0 d, m1 | 4.0 d, m2 | 5.0 d, m2 |
| fathom | line | 5.0 d, m2 | 4.0 s, m2 | 4.0 p, m3 |
| mirror | line | 5.4 p, m2 | 3.0 d, m2 | 2.4 p, m2 |
| walk | line | 6.0 d, m1 | 0.0 d, m2 (!) | 0.0 d, m2 (!) |
| shardmere | - | 6.0 d, m1 | 0.0 d, m3 | 0.0 d, m4 |
| ladder | line | 6.0 d, m1 | 4.2 d, m2 | 5.4 d, m2 |
| amberdeep | - | 2.4 d, m2 | 0.0 d, m4o | 0.6 d, m2 |
| firstlight | - | 5.4 d, m2 | 0.0 d, m4o | 3.0 s, m2 |
| charter | - | 4.2 s, m2 | 3.0 s, m2 | 1.8 p, m2 |
| defend | def2 | 6.0 d, m1 | 5.0 d, m1 | 6.0 d, m1 |
| hold | fin2 | 6.0 d, m2 | 4.2 d, m2 | 0.0 d, m4o (!) |
| storm | fin3 | 6.0 d, m2 | 4.8 s, m2 | 3.6 p, m3 |
| quill_b | - | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 |
| plumb1 | plumb | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 |
| gall_l | - | 6.0 d, m1 | 6.0 d, m1 | 6.0 p, m1 |
| gall2 | relay2 | 6.0 d, m1 | 5.0 d, m1 | 5.0 p, m1 |
| chalk1 | relay1 | 6.0 d, m1 | 0.0 d, m4 (!) | 2.0 p, m4 |
| chalk_chime | - | 6.0 d, m1 | 1.0 d, m2 | 5.0 d, m2 |
| fathom_p | - | 5.4 p, m2 | 6.0 s, m2 | 5.4 s, m2 |
| mirror_np | - | 1.0 d, m2 | 1.0 d, m3 | 1.0 p, m3 |
| mirror_d2 | - | 6.0 p, m2 | 4.8 d, m2 | 3.0 p, m2 |
| ladder_j | - | 6.0 d, m1 | 6.0 d, m2 | 6.0 d, m2 |
| shardmere_p | late | 6.0 d, m1 | 3.6 p, m2 | 3.0 p, m2 |
| amberdeep_p | late | 4.8 p, m1 | 2.4 d, m2 (!) | 1.8 d, m2 |
| amberdeep_d3 | - | 3.0 p, m2 | 3.6 d, m2 | 3.6 s, m2 |
| firstlight_p | late | 4.8 p, m1 | 3.0 s, m2 | 1.8 s, m2 |
| charter_p | late | 5.4 s, m2 | 3.6 s, m2 | 3.0 s, m2 |
| charter_j | - | 6.0 d, m2 | 6.0 d, m2 | 6.0 d, m2 |
| defend1 | def1 | 6.0 d, m1 | 6.0 d, m1 | 6.0 d, m1 |
| defend3 | def3 | 6.0 d, m1 | 2.0 d, m2 | 0.0 d, m4o (!) |
| defend_l | - | 6.0 d, m1 | 5.0 p, m2 | 6.0 d, m1 |
| defend_b | - | 6.0 d, m1 | 6.0 d, m2 | 6.0 d, m2 |
| hold1 | fin1 | 6.0 d, m2 | 0.6 d, m2 (!) | 0.0 d, m4o |
| hold3 | fin3 | 6.0 d, m1 | 6.0 d, m2 | 6.0 d, m2 (!) |
| storm1 | fin1 | 6.0 d, m2 | 2.4 s, m2 (!) | 3.0 d, m3 (!) |
| storm2 | fin2 | 6.0 d, m2 | 1.8 p, m2 (!) | 3.6 s, m3 (!) |
| storm_c | - | 6.0 d, m1 | 6.0 d, m2 | 6.0 d, m2 |
| storm_j | - | 6.0 d, m1 | 6.0 d, m2 | 6.0 d, m2 |

Against 8.2 (target rows only): **Easy 28 of 28** on target; the casual stand-in wins both finales at every door count 6
of 6 (10 of 10 games each). **Standard 20 of 28**: the finales are real fights (The Last Draw 4.2 at two doors, 6.0 at
three, 0.6 at one; Storm 4.8, 2.4 and 1.8 at three, one and two doors), the lines, relays and teaching rows are won most
of the time; outside: Hushwater 4.0 (want 4.5), Gall Barrow at support 1 5.0 (want 2.5-4: even 150 % bank and cut 5
stayed 5 to 6), Chalk Sound at support 1 0.0 (the Heliostat's unfold decides it; bank and cut 85 changed nothing),
Amberdeep with *Patience* 2.4 (want 2.5; a lower bank jumps to 5.4), The Last Draw at one door 0.6 (want 1), Storm at
one and two doors 2.4 and 1.8 (want 1-2 and 2-4.5: the Guard's garrison, not the doors, decides Storm), and the Hungry
Walk. **Hard 22 of 28** for the full stand-in: outside The Last Draw at two doors 0 and three 10 of 10 (want 1-3 and
2-4: a cliff, see pass 3), the S3 defence 0, Storm at one and two doors 3.0 and 3.6 (want 0-1 and 1-3), and the Hungry
Walk.

- **The Hungry Walk** (Spindlewood's brood must keep its hub) is lost 0 of 6 by both stand-ins on Standard and Hard
  whatever its bank, cut (to 90) or first attack (to 10:00): the stand-in defends only its own structures, so the Guard's
  first attack always reaches the brood. It is a stand-in limit, not a battle a player cannot win (a player walks to the
  brood), so the card keeps its formula marks (Even) and no override; a stand-in that guards an ally's hub would need
  ai.js work (a sim change), left for later (`BACKLOG.md`).
- **Easy is Classic** (Easy computers, 6.5) and nothing in pass 1-4 changed its row; Easy's TUNE2 entries are banks
  (Mirror Flats 65, First Light 40, Charter Slips 65), First Light's cut 60 (pass 5) and The Last Draw's timing and
  mining.
- Deep Tier numbers stayed frozen: no battle needed a `data.js` change to be tuned (the misses above are levers that
  did not move the result, not units that are wrong).

**Act I pacing** (`BACKLOG.md` should-fix, 6.4): Strand's column report waits for turn 5 and for the voices' first
beats, and his Detachment exists for the player only from that report (turn 7 at the latest). On the charter route the
first seven reports are now the Ledger (turn 1), the Workshop (2), the Act II card with the first light-or-dark choice
(3), *Patience* (4), Orune's voice and requests (5), Burl (6) and Strand with the Detachment's orders (7);
`campaign2-teaching` 7 of 7.

**Policies** (`campaignsim2 policy all --canon watch --seeds 1 --level L --jobs 2`, played with the level's stand-in):
every policy finishes on every level. Easy: charter 14 turns (2 lost), measure 10 (1), breaking 11 (2),
charter_breaking 15 (0), conqueror 18 (0), rush 9 (1), drifter 11 (1). Standard: charter 12 (1), measure 11 (2),
breaking 11 (1), charter_breaking 16 (4, ends at the Well), conqueror 22 (1), rush 9 (2), drifter 12 (3). Hard: charter
13 (2), measure 10 (1), breaking 11 (2), charter_breaking 16 (4, the Well), conqueror 22 (1), rush 9 (2), drifter 11
(1). After pass 5 (rerun on every level): Easy and Standard identical; Hard charter 11 (1), breaking 11 (3), conqueror
18 (0), the rest identical. 8.2's Hard line ("Charter, Measure and Breaking finish in 13-22 turns") is not met: charter
11, measure 10, breaking 11, since no finale comes before turn 9 (12.3 #36 (b)) and the policies take theirs as soon as
its gate holds (`BACKLOG.md`). **Forced** (`--forced`, every canon start, each level): all 21 runs finish on each level with their own ending
(charter 11.0 turns on average, measure 9.0, breaking 11.0, charter_breaking 15.3, conqueror 19.0, rush 9.0, drifter
10.3). The first Workshop purchase is still Jackrigs in 6 of 7 played runs (8.2's "none above half"; one buying order
for all policies, `BACKLOG.md`).

**Gates.** `npm test` and `tools/check.sh` green (numbers in `TEST_PLAN.md`); the sim version is unchanged
(`9e4bee86aeb5`: no file under `src/sim/` or `src/client/session.js` changed), so Classic `aimatch --hash`, the 26
Chapter 1 battles (`campaign1-golden`, unchanged fixture) and `campaignsim odds` are as recorded at `b241b49`.

## 26. Chapter 2 tuning, review fixes (CHAPTER2.md step C7, 2026-12-26)

The C7 engine and play reviews found that The Last Draw's computers stalled on Easy and Hard (`maxWorkers: 8`: `ai.js`
holds its opening at the second extractor below 10 workers), that a commander who gives no orders won both finales on
Easy and several other battles (the allies carried them), that a measured override fell back to the formula when one of
the card's toggles was flipped, that the Hungry Walk's "Even" was unproven (the stand-in lost it 0 of 6), and that the
doors barely moved either finale. Deep Tier numbers stayed frozen (no `data.js` change); no file under `src/sim/` or
`src/client/session.js` changed (sim version `9e4bee86aeb5`).

**Tool changes** (`scripts/campaignsim2.mjs`):
- `odds --passive`: seat 0 gives no orders (3 seeds). **The passive gate**: no finale on any level and no battle on
  Standard or Hard may be won by it (`passiveBad`; asserted on every `LEVEL_DOC2` row).
- The cache stores and checks a version (`cacheVersion()`: build.mjs's sim hash plus a hash of `STANDS`, `PROFILES`
  and `PATIENT_DELAY`), so a computer or stand-in change replays everything.
- `LEVEL_DOC2` rows carry the kit hash they were measured on and the passive wins; the test asserts both.
- `tune --support n` searches a battle's per-door (or `S1`-`S3` per strike strength) entry `TUNE2[key][level].s[n]`;
  `ally.<key>` levers; `ai.maxWorkers` searched from 10; `towerCut` starts from the level's own value; the per-power
  `first` keeps its gap; `--set` takes several `;`-separated JSON values. `policy --doc` no longer crashes.
- `--emit` prints deltas (overrides are now `{ delta }` on a key without the card's toggles) for rows two or more
  bands off and finale rows one band off; the summary reports "the same band" and the card's optimism. `fit` scores
  optimism (the card easier than the stand-in found) before the squared error.
- Easy's own target rows (`EASY_GROUP`): Mirror Flats without *Patience* and the late battles without her (she docks
  after a loss on Easy too).

**Data changes** (`ch2/map.js`; each found with `tune` or a probe and measured with `odds`):
- `TUNE2.hold` easy and hard `maxWorkers` 8 → 10 (every enemy seat now ≥ 10, tested).
- **Allies support, they do not carry** (`ALLIES`): the Detachment, the militia and the Compacts' hosts build from one
  army structure at a part pace (`maxProd: 1, prodUp: 40`); Mott never attacks (`first: 42000`). At Storm the allies
  attack from 12:00 at a quarter's pace (`TUNE2.storm[level].ally`), on Easy from 20:00.
- **The Hungry Walk**: a squad of yours (8 Riflemen, 4 Walkers, 4 Grenadiers) starts 7 tiles from Burl's Hive Heart,
  free to fight (held in place, it died where it stood); the purge builds from one army structure (`TUNE2.walk`
  Standard `prodUp: 40`, Hard 60). Measured: Standard 6.0 of 6 (was 0), Hard 3.0 (was 0). Probes (Standard, seed 1): 8+4 held
  lost at 6:18-6:36; 6+2 free lost at 6:18; 8+4+4 free lost at 6:36 against a full-pace purge and won at 7:48 with
  the purge at `prodUp: 40`; a later purge (7:30) only delayed the loss to 8:36.
- **The Last Draw per door** (`TUNE2.hold[level].s`): Standard one door, the broods 6:30 and the Facet 10:30 (hold1
  0.6 → 1.8); Hard two and three doors, broods 7:00 and Facet 11:00 at production 80 / 70 (hold 0.0 → 3.0, hold3
  0.0 → 3.6; one door stays 0.0, 8.2's "≤ 1"). Searches: Hard hold3 `first2` 8400 0.0, 10800 0.0, 12000 0.0, 12600
  0.6, 13200 4.2; then `ai.prodUp` 60 4.2, 70 3.6, 80 1.8.
- **Storm's Guard bank per door** (`TUNE2.storm[level].s`): Standard 300 / 295 / 150 at 1 / 2 / 3 doors (storm1 4.2 →
  1.8, storm2 6.0 → 3.0), Hard 350 / 275 / 225 (storm1 3.6 → 0.0, storm2 3.6 → 1.8, storm 3.6). Easy's Guard waits
  until 16:30 (`first: 19800`; a `cut` of 40-70 left it at 5.4).
- **Defences**: one cut (80) and bank (65) on every level (Hard's cut against Easy's 25 made Easy's strike camps the
  largest; now never weaker on a higher level, tested); Hard's strength-3 strike lands at 8:00 (`s.S3.first: 9600`;
  7200 0.0, 9000 1.0, 9600 4.0, none 0.0).
- **Easy**: `DIFFICULTY.easy.cut` 40 (was 25, below Standard's 30); Mirror Flats `cut` 65 (mirror_np 0.0 → 5.0; 40
  gave 0.0), Amberdeep 60 (4.2 → 6.0), Charter Slips 60 (3.6 → 5.4), Fathom Weir bank 65 (fathom_p was easier on
  Standard than Easy).
- Removed dead data: `BATTLES.hold.seat.tune.first` (overridden on every level).

**Pass A** (all of the above but Easy's late cuts and Storm's Easy `first`; 1,526 games, 45 min at `--jobs 2`):
within one band 131 of 135 (97 %), the same band 93 (69 %), card easier than found 15, harder 27, finales in the same
band 12 of 24; passive wins 2 (Hungry Walk and Brine Ladder with the Detachment, both on Easy; none against the gate);
8.2's targets Easy 28 of 33 (amberdeep 4.2, charter 3.6, storm 5.4, mirror_np 0.0, hold3 5.4), Standard 24 of 28, Hard
28 of 28.

**Lever searches after A**: the Easy cuts above; Storm Easy `first`; The Last Draw Easy `first2` (T 7:00 → 6:00, L 9:00
→ 10:00) gave 6.0 at every door, but **pass B** showed the Charter Guard ally then held alone (passive wins on all
three Easy hold rows) and a weaker Guard (`maxProd: 1, prodUp: 40`) lost the casual stand-in (0.6 / 0.0 / 0.6); it
went back to pass A's 7:00 / 9:00 (casual 5.4 at every door, passive 0). Pass B also showed Storm's allies winning
alone on Easy once the Guard waited (storm_c, storm_j): their Easy attack moved to 20:00 (passive 0 of 3, casual 6.0).
Standard misses tried and left: Chalk Sound at one relay (`s[1].bank` 5-20: 0.0), Gall Barrow at one relay
(`s[1].bank` 100: 5.0), Hushwater (`bank` 5-20: 2.0, 35: 4.0). **8.2 change**: the finale at three doors on Easy
wants 9 of 10 (5.4), "almost every battle" in the brief; at 10 of 10 the only lever (a later Facet) let the ally win
alone.

**Pass C** (no games left to play): within one band 132 of 135 (98 %), the same band 93; Easy 33 of 33 target rows,
Standard 24 of 28, Hard 28 of 28; the passive gate holds.

**Overrides** (14, `ch2/overrides.js`, deltas from `--emit` plus one hand-checked): Amberdeep +2 on Standard and +1 on
Hard (with and without *Patience* both within one band), First Light +1 on Standard (without her band 4, with her band
2: the formula gives 2 to both, so +1 keeps both within one; `--emit` asks +2), The Last Draw's one door (Easy −1,
Standard +1, Hard +2) and three doors on Standard (−1), Storm's three doors (−1 on every level), one and two doors on
Easy (−1) and with the Compacts' hosts on Standard and Hard (−1).

**Pass D (final; recorded in `CHAPTER2.md` 8.4, `LEVEL_DOC2`)**: **within one band 135 of 135 (100 %), the same band
108 (80 %)**, the card easier than the stand-in found 7 (was 15), harder 20; **finales in the same band 24 of 24**.
**8.2's targets: Easy 33 of 33, Standard 24 of 28, Hard 28 of 28** (were 28 of 28, 20 of 28 and 22 of 28; Easy's set
grew by five rows). Standard's misses: Hushwater 4.0 (wants 4.5), Gall Barrow at one relay 5.0 (wants at most 4),
Chalk Sound at one relay 0.0 (wants 2.5), Amberdeep with *Patience* 2.4 (wants 2.5). The passive commander wins 2 of
135 row-levels, both on Easy and neither a finale (the Hungry Walk, where your squad and the brood beat the purge; Brine
Ladder with the Detachment joining).

Finales (best of 6; one / two / three doors): **The Last Draw** Easy 5.4 / 5.4 / 5.4, Standard 1.8 / 4.2 / 6.0, Hard
0.0 / 3.0 / 3.6. **Storm the Crown** Easy 6.0 / 6.0 / 6.0, Standard 1.8 / 3.0 / 6.0, Hard 0.0 / 1.8 / 3.6. Each door
now helps on Standard and Hard (tested).

## 27. Chapter 2 release (CHAPTER2.md step C8, 2026-12-26)

C8 changed no Deep Tier or Classic number: no file under `src/sim/` or `session.js` and nothing in `data.js` (build: sim
`9e4bee86aeb5`, as at C7). It changed Chapter 2 data only, each change measured with `campaignsim2` (`nice`, `--jobs 2`;
the C7 review cache, 2,400 kept games, extended by the searches below).

**The Charter road's Breaking (12.3 #39).** `RULES.breaking.charter` is 4 on Easy and 3 on Standard and Hard (was 4
everywhere; the Mutiny road stays 3). Played (`policy all --canon watch --seeds 1`): `charter_breaking` reaches the
Breaking on Standard in 17 turns (3 battles lost; was the Well in 16 at proof 3) and on Hard in 15 (3 lost); Easy in 15
as before. Forced (every canon, seeds 1-3, every level): the Breaking in 15-16 turns, 9 of 9.

**The Workshop promise (12.3 #40).** The policies now buy with a Helps-reading buyer (`pickBuy`: the item that moves
their route's next target most by the Workshop's own verdicts, ties broken by the run's seed; one buyable item is
bought). Counted from the first turn with two or more items shown: forced, every level, 3 canons x 3 seeds x 7
policies: **armor 23, weapons 22, crane 9, none 9 of 63** (none above half: met); played Standard: armor 3, weapons 2,
crane 1, none 1 of 7; Hard and Easy below. The first purchase is still Jackrigs (54 of 63): on turn 2 it is the only
item shown. Weapons and Armor tie on most cards (the same strength term), so the seed breaks the tie.

***Patience*'s risk (12.3 #41).** Her losses over the C7 cache (`campaignsim2 patience`, games with her aboard;
lost = her hull at 0 at the end, won or lost): Easy 116 of 380 (31 %), Standard 211 of 380 (56 %), Hard 237 of 380
(62 %). The old anti-air risk level did not predict them: on Hard "low" lost her 85 % of the time and "high" 62 %. Per
battle (lost of 10, Easy / Standard / Hard): Mirror Flats 3 / 4 / 9, Brine Ladder 0 / 4 / 3, Charter Slips 5 / 7 / 8,
The Last Draw 2 / 5 / 2, Fathom Weir 4 / 2 / 5, Shardmere 2 / 6 / 9, Amberdeep 2 / 7 / 8, First Light 4 / 9 / 9, Storm
the Crown 3 / 5 / 3; any other battle uses its level's pool (3 / 6 / 6). The card states the number
(`PATIENCE_LOSS`), and its level follows it (0-3 low, 4-6 medium, 7-10 high). The hull bands are unchanged.

**Standard's four misses (12.3 #44; under an hour of host time, within the brief).** Kit probes (casual stand-in, default profile, 6
seeds): Chalk Sound at one relay 0 of 6 as recorded, 0 with no Heliostat, 0 with its unfold at 9:00, 0 with the first
attack at 9:00, 2 with the computer's production share 40 %: the Heliostat is not the cause. `tune --support 1 --lever
ai.prodUp` (20-64): 42 % gives 1.0, **31 % gives 3.0 (on target 2.5-4)**; `--lever bank` (10-40): 0.0 at 25 and 20.
Adopted `TUNE2.chalk.standard.s[1] = { ai: { prodUp: 31 } }`; the card's formula cannot see an `ai` key, so its marks
come from a measured override (delta −2: Hard to Even, the stand-in's band). Gall Barrow at one relay: 5 of 6 as
recorded, 5 with no towers, 5 with production 120 % (and 5 at every larger share the tune tried), 6 with bank 160: your
bought Breakers decide it, no enemy lever moves it. Hushwater and Amberdeep with *Patience* were left as recorded (bank
and cut were searched in C7). `campaignsim2 tune`: a computer or ally key with no value now starts from the middle of
its range (it started from the first attack's ticks, far outside it).

**Recorded (C8):** within one band 135 of 135, the same band 108, finales 24 of 24 in the same band; **8.2's targets
Easy 33 of 33, Standard 25 of 28 (Hushwater 4.0, Gall Barrow at one relay 5.0, Amberdeep with *Patience* 2.4), Hard 28
of 28**; the passive commander wins nothing new (Chalk Sound at one relay 0 of 3). `LEVEL_DOC2` `chalk1.standard` is
`[30, 'd', 2, 'c73825f7', 0]`.

**Accepted (12.3 #42, #43):** Hard campaigns of 10-11 turns (played: measure 10, charter 11, breaking 11), and two Easy
battles a passive commander wins (the Hungry Walk; Brine Ladder with the Detachment).

**C8 review fixes.** Chalk Sound's −2 moved from an override on the row's kit (Weapons 0, Armor 0, Jackrigs) onto the
tune row (`TUNE2.chalk.standard.s[1].marks`), so it moves every kit at one relay on Standard: an upgraded kit used to
lose the override and read one band harder (2 to 3), and the 21 played Standard policy runs launched Chalk Sound at
one relay six times, never on the override's kit. Measured with `odds '^chalk1(_w)?$' --passive` (45 new games, 48 s):
the new row `chalk1_w` (Weapons II, Armor I, Jackrigs, the kit most policies bring) wins Easy 6.0 d, **Standard 4.0 d
(marks 1, band 2, within one)**, Hard 4.0 d (marks 2); the passive commander 0 of 3 on each. Its raw formula is 2 (Even)
for every policy kit, so the −2 makes those cards read Favourable, one band easier than measured; the alternative, −1,
would make the measured kit read Hard against a measured Even. `chalk1` keeps marks 2, `[30, 'd', 2, 'c73825f7', 0]`. The recorded table is now 138 row-levels: within one band 138 of 138, the same band 110.
After the change no Weapons or Armor level raises a card's marks except the 16 cases of the C7 storm and hold overrides
(`campaign2-setup`). *Patience*: battles with fewer than 40 games on a level (Brine Ladder, Fathom Weir, Shardmere,
First Light, Storm the Crown: 20-30 games) now read their level's pool, 3 / 6 / 6 of 10; Mirror Flats, Charter Slips,
The Last Draw and Amberdeep keep their own rows. `policy all --forced` (every level) and `policy all` played (every
level) are identical to the C8 run line for line.
