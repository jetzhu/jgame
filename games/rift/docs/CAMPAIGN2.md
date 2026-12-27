# Rift Command campaign, Chapter 2: "The Deep Draw"

The shipped Chapter 2 in one place: what a player gets, how it is built, and how to change or tune it. It was written
when Chapter 2 was released (milestone C8, 2026-12-26). `CHAPTER2.md` is the design and its history (every decision,
review and recorded result). Where this file and `CHAPTER2.md` disagree, the code and `CHAPTER2.md` 8.4 and 11.6 win;
fix this file. `CAMPAIGN.md` plays the same role for Chapter 1 and is its design as well.

Contents: 1 For players · 2 Shape of the code · 3 Saves and the release switch · 4 Changing it safely · 5 Tuning ·
6 Tests and gates · 7 Known limits

---

## 1. For players

- **What it is.** A second campaign on its own star map that continues Chapter 1's story eighteen months later and
  plays with Deep Tier technology. Chapter 1 stays Classic, with its own numbers, text and save.
- **Opening it.** Home screen, **Campaign**, then the **Chapter 2** card. The home screen's Campaign button and the
  Campaign screen's **Continue** resume whichever chapter was played last.
- **Starting.** With a finished Chapter 1 (`profile.legacy.c1`) a one-page recap shows how it ended and carries it
  over; *Start from a different history* opens the picker. Without one, three recap panels tell Chapter 1, then the
  picker offers three histories (The Watch is suggested); each prints its consequence. A profile that never finished
  Kettle Yard is offered the drill first. Every chapter opens with **the Proving**, a scripted battle that teaches the
  Fitter's Brace.
- **The wheel.** An outer ring of systems, five relays (the Sounding Line) and the Blind Crown in the middle. Each
  turn: pick a system with marks (its card shows odds, gains, risks and *Why?*), or Stand by; free actions live under
  **Orders** (Workshop, Recon, Strand's Detachment, *Patience*'s refit, Reserves, Compacts). The enemy phase replays
  its steps with captions.
- **Systems a player meets:** the Draw (the clock), light or dark for each relay, the Ledger, Deep cores and the
  Workshop, Recon, Strand's Detachment and requests, *Patience* (a Dockbarge that keeps her hull), Burl's and Orune's
  trust and Compacts, the Hearing in Act III (Swear, Plead, Refuse), and the finale on `crown` (The Last Draw on the
  Charter road, Storm the Crown in a Mutiny). Three endings: The Deep Well, The Breaking, The Measure.
- **Levels.** Easy, Standard, Hard (`CHAPTER2.md` 8.1): Easy cuts the enemy 40 %, keeps its computers Classic with
  scripted casts and repairs *Patience* fully; Standard has its own row (cut 30, the computer's period 40 and
  production 55 %, no first attack before 5:00); Hard draws everything and plays the Elite and Apex commands on the
  Hard computer. Per-battle levers (`TUNE2`) that change a kit (bank, towers, units) show as rows in *Why?* and a
  first attack on the card; an `ai.*` lever (Chalk Sound at one relay on Standard), a tune row's `marks` and a
  measured override have no row of their own, but the card's marks include them.
- **How to play** (`public/about.html`, "Chapter 2: The Deep Draw" and "Campaign difficulty") is the player's text;
  keep it in step with anything a player sees.

## 2. Shape of the code

Pure modules, no DOM, clock or `Math.random` (one seed drawn at creation), tested in Node:

| File | Role |
|---|---|
| `src/campaign/ch2/map.js` | Systems, lanes, the kit, the Workshop, `DIFFICULTY`, `TUNE2` (per battle and level, `s[support]` / `s.S<n>` rows) |
| `src/campaign/ch2/rules.js` | The turn: `applyFree`, `applyOp`, the enemy phase, the Draw, trust, the Hearing, endings (`breakingNeed`: proof 3 on the Mutiny road; on the Charter road 4 on Easy, 3 on Standard and Hard since C8, read at the lowest level fought), `reportFor` |
| `src/campaign/ch2/setup.js` | `buildBattle(state, op)`: the single source of every battle's numbers (one modifier list: card and setup); `riskOf` for *Patience* |
| `src/campaign/ch2/overrides.js` | Measured threat overrides (deltas keyed without the card's toggles) and `PATIENCE_LOSS` (her measured losses per battle and level) |
| `src/campaign/ch2/legacy.js` | Chapter 1's record read through independent knobs, the canon histories, `startState` |
| `src/campaign/ch2/store.js` | `rift.campaign2.v1`, `rift.campaign2.battle.v1`, the profile's `legacy` |
| `src/campaign/ch2/story.js` | Every word of Chapter 2 (ids in, text out); `strings.js` holds the chapter card's few words for the main bundle |
| `src/campaign/ch2/proving.js`, `tips.js`, `shell.js` | The Proving's tutorial table, the tips, the battle shell (speakers, banks) registered when the chunk loads |
| `src/client/campaign2.js` | The controller (menu, recap, picker, cards, battles, debriefs) |
| `src/client/campaign2-flow.js` | Pure views and flow (Node-tested) |
| `src/client/starmap2.js`, `campaign2-css.js` | The wheel (canvas) and its sheets; the enemy phase's bursts; the layout classes `sm-narrow`, `sm-side`, `sm-tall` |

The client part is a **lazy chunk** (esbuild `splitting`, one `import()` in `main.js`, files in `public/chunks/`).
Never import `ch2/` or those client files statically from the main bundle; `ch2/strings.js` is the one exception.
`test/client-split.test.js` walks the imports.

Battles reach the sim only as plain data in `setup.scenario` (`setup.tech = 'deep'`, `scenario.noGov`). Campaign data
is not in `LOCKSTEP_FILES`, so changing a Chapter 2 number never changes the sim version; changing anything under
`src/sim/` or `session.js` does, and must keep every recorded hash.

## 3. Saves and the release switch

- **Keys:** `rift.campaign2.v1` (about 3 KB; format in `CHAPTER2.md` 11.4) and `rift.campaign2.battle.v1` (a battle
  in progress). Chapter 1's keys are never touched; both chapters can be in progress at once, and resetting one keeps
  the other. The profile carries `legacy.c1`, `legacy.c2` and `lastChapter`.
- **Battles** resume paused from their snapshot; after a deploy that changes the sim version the battle restarts from
  its briefing (*Patience* at her stored hull).
- **Release switch:** `src/client/release.js` `CHAPTER2_OPEN` is **true** since C8: the Chapter 2 card opens for
  everyone. `#debug&ch2` still works (it was the way in before the release). Turning the switch off again shows the
  card as "Coming soon" and keeps the chunk unloaded; flip the assertion in `client-split.test.js` with it.
- **Debug hooks** (`#debug` only): `window.__rift.chapter2()`, `proving()`, `chapter2Fixture(turn)`;
  `window.__riftStarmap` (the wheel: `positions()`, `openSheet`, `cardOf`, ...); `window.__riftCampaign2`
  (`winBattle`, `loseBattle`, `hearingFixture`, `detachFixture`, `fixtureTurn`).

## 4. Changing it safely

- **Text:** only in `ch2/story.js`. `campaign2-story` checks lengths, speakers, legacy variants, Burl's "i" and
  Orune never "she"; `campaign2-flow` checks that every id the rules emit has text.
- **Rules:** `ch2/rules.js`. Run `campaign2-reach` (every road reachable from every canon start) and
  `campaign2-teaching` (one strategic idea per turn, one new thing per battle, at most one unseen tag at a finale).
- **Numbers:** only through `buildBattle` and the data in `ch2/map.js`, measured with `campaignsim2` (section 5).
  Never compute a card value outside `setup.js`.
- **Chapter 1:** untouched by anything here. `campaign1-golden.test.js` replays it against a committed fixture
  (`GOLDEN_WRITE=1` only for an intended change), and `campaignsim.mjs` is never changed for Chapter 2.
- **UI:** keep 44 px touch targets and the wheel's 44 px system spacing (`starmap2.test.js`, the e2e wheel steps);
  run `npm run e2e` (the Chapter 2 steps: `ONLY='Chapter 2'`) and compare screenshots before and after.

## 5. Tuning

`scripts/campaignsim2.mjs` (always `nice`, `--jobs 2` at most on the shared host):

| Command | Use |
|---|---|
| `odds [regexp] --levels L --cache f [--passive] [--emit] [--doc]` | The tuning table: every row's card against the level's stand-in (casual on Easy and Standard, full on Hard), 6 seeds (10 with a pinnacle). `--emit` prints override entries, `--doc` the `LEVEL_DOC2` lines (best of 6, profile, marks, kit hash, passive wins) |
| `tune --key K --level L --rows a,b --lever bank\|first\|first2\|cut\|towerCut\|ai.<key>\|ally.<key> [--support n] [--lo --hi --steps]` | Bisection on one `TUNE2` lever; `--support n` sets `s[n]` |
| `policy all [--forced] --canon watch,well,closing --seeds 1,2,3 --level L` | Whole campaigns; prints each run's ending, turns, the first Workshop purchase and the first Workshop choice (8.2: none above half of the runs) |
| `smoke` | The 12-row subset of `LEVEL_DOC2` replayed without the cache: run after any Deep Tier balance change |
| `patience --cache f` | *Patience*'s measured losses per battle and level from the cache; prints the `PATIENCE_LOSS` literal (a battle with fewer than 40 games on any level reads the pool, `PATIENCE_MIN`) |
| `fit --json odds.json [--levels L] [--sweeps 4]` | The strength refit (`STRENGTH`, `THREAT`) from an `odds --json` table |

The procedure: change one lever, `odds` the rows it touches, write the new `LEVEL_DOC2` line, and record the result in
`BALANCE.md` and `CHAPTER2.md` 8.4. When the card's formula cannot see the lever (an `ai.*` key), shift the formula
with the tune row's `marks` (every kit of that battle at that support), not with an override on one kit: an override
is keyed on the exact kit, so the next Weapons or Armor level loses it and the card reads harder (C8 review;
`campaign2-setup` fails on any upgrade that raises the marks outside the known C7 finale overrides). Measure a kit a
policy really brings as well as the row's (`chalk1_w`). Targets are in `CHAPTER2.md` 8.2. Recorded results:
`BALANCE.md` 25-27.

## 6. Tests and gates

- `npm test` runs every `campaign2-*` test, `starmap2`, `client-split`, `campaign1-golden` and the Chapter 2 battle
  smoke (`campaign2-battles`); the long `campaign2-battles-full` plays one full battle of each kind.
- Before a release or a balance change: `campaignsim2 smoke` (12 of 12 as recorded), `odds --cache` (the recorded
  table, marks within one band), `policy all` played on every level and `--forced` on every level and canon
  (every policy finishes). Classic gates (`ADVANCED.md` 11.2): `aimatch --hash`, the 26 Chapter 1 battles,
  `campaignsim odds` and the golden test byte-identical.
- `npm run e2e` drives Chapter 2 in headless Chrome: from the home screen card with no debug switch at phone portrait
  and landscape and on iPads (fresh start with the recap, a Chapter 1 record start, the wheel, a card, a battle,
  Save and exit with a reload resuming the battle, Withdraw, Continue after a reload), plus the Proving, the Workshop,
  *Patience*, the Hearing and the Detachment
  steps.

## 7. Known limits

Listed with reasons in `BACKLOG.md` ("Chapter 2 after C8"): Standard's three remaining target misses (Hushwater,
Gall Barrow at one relay, Amberdeep with *Patience*), The Last Draw's cliff, Storm's doors, two Easy battles a
passive commander can win (accepted: Easy forgives), Hard campaigns of 10-11 turns (accepted), the stand-in's use of
*Patience*, and a page left open across a deploy asking for a removed chunk (a reload fixes it).
