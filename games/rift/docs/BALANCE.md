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
