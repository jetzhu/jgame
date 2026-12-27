# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Monorepo for the small no-login browser games at https://jgame.duckdns.org (plus jcode, the one app that has
logins: see `games/jcode/README.md`). Plain Node (ESM, Node 24 in CI), no
framework, no linter. Each `games/<name>/` and `services/<name>/` folder is self-contained (own `package.json`,
`node_modules`, build and tests). The root `README.md` and `games/chess/README.md` describe features and operations in
detail (each game also has its own README). Read them before changing deploy or online-play behavior.

## Commands

```
tools/check.sh                       # from repo root: npm ci + build + test for every game/service (exactly what CI and deploy run)

cd games/chess
npm install && npm run build         # esbuild bundle -> public/app.js, plus vendor assets, openings.json, source tarball
npm test                             # node --test 'test/**/*.test.js'
node --test test/room-core.test.js   # a single test file
node --test --test-name-pattern='resign' test/server.test.js   # a single test by name
PORT=3200 node server.js             # local run at http://127.0.0.1:3200/

cd games/horde                       # same scripts; npm run build && PORT=3201 node server.js
cd services/stun && npm test
```

Server tests (`test/helpers.js`) spawn `server.js` on port 0 and drive it over HTTP and WebSocket. `SERVER_HOSTING=on|off`
forces server-hosted availability, bypassing the machine-load check.

## Deployment

There is no manual deploy step. A push to `main` is live within about a minute: `jgame-deploy.timer` on the host runs
`deploy/deploy.sh`, which exports the commit to `~/srv/jgame/releases/<sha>`, runs `tools/check.sh`, swaps the `current`
symlink, installs systemd units, the Caddy route and the landing page, then health-checks every entry in
`deploy/services.txt`. It rolls back on failure and records the bad sha in `~/srv/jgame/failed`, so that commit is not
retried (`FORCE=1` retries it). Because of this:

- A red `tools/check.sh` blocks the deploy. Run it before pushing.
- Change `deploy/caddy/jgame.caddy`, `deploy/systemd/*` and `site/` in the repo, never their installed copies.
- Deploy log: `journalctl --user -u jgame-deploy`. Live commit: `readlink ~/srv/jgame/current`.

To add a game, follow "Adding a game" in the root README: pick a port (chess 3100, horde 3101, jcode 3102, rift 3103, STUN health 3479), add a
systemd unit, a `services.txt` line with a health URL, a Caddy `handle_path` route, and a card in `site/index.html`.

## Chess architecture (`games/chess/`)

- **`src/room-core.js` (`GameRoom`) is the authoritative game logic for online play, and it runs in two places.** In
  server-hosted games, `server.js` runs one per room. In player-hosted games (the default), the creator's *browser* runs
  it. It is transport-agnostic: connections are opaque keys and output goes through `io.send(conn, msg)`. A rules or
  protocol change here affects both modes. Both `room-core.test.js` and `p2p.test.js` (Node acting as a browser host
  over the relay) exercise it.
- **`server.js`** serves `public/`, `/status` and `/healthz`, and handles WebSocket `/ws`. For player-hosted rooms it
  only introduces peers (WebRTC signaling) and relays traffic when a direct link fails. It also handles host takeover
  epochs: if the host vanishes, the seated guest re-hosts under a higher epoch, and a returning old host is demoted to a
  regular player. It advertises STUN servers. Ours (`services/stun`, UDP 3478) is preferred, and the public fallback is
  listed only while ours does not answer.
- **`src/main.js`** is the whole client UI: one large file split into `// ----` sections. Online state lives in
  `S.online.kind`, which is `'server'`, `'host'` or `'guest'`. `p2p.js` handles the WebRTC data channel. `net.js` is a
  reconnecting WebSocket. `engine.js` wraps Stockfish WASM, which runs in the browser and never on the server.
- **Learning tools:** `analysis.js` holds the pure scoring math (win %, accuracy, move classes). `analysis-view.js`
  holds the analysis UI and live engine lines. `explain.js` writes plain-language move reasons. `library.js` stores game
  history and spaced-repetition puzzles behind an injected `{get,set}` store, so tests can run it without
  `localStorage`. `puzzle-view.js` is the puzzle UI. Engine help is never offered during a live game.
- **Build output is git-ignored** (`public/app.js`, `public/vendor/`, the license copies and the source tarball).
  `build.mjs` also rewrites the `?v=<hash>` cache-busters inside the tracked `public/index.html` and
  `public/about.html`.
- **GPL compliance:** `build.mjs` builds `chess-playground-source.tar.gz` from an explicit file list (`src`, `test`,
  `data`, and named `public/` files). When you add a top-level source file or a hand-written `public/` file, add it to
  that list. When you add a bundled dependency, update `THIRD-PARTY-LICENSES.txt` generation and `about.html`.
- **Server-hosted rooms are in memory only.** A deploy or restart ends them. Player-hosted games survive restarts.

## Horde Gate architecture (`games/horde/`)

- **`src/sim.js` is the entire game**: pure and deterministic (seeded RNG, fixed `DT` = 1/60 s, `step(game, {tx})`), no
  DOM. `render.js` (three.js) only mirrors sim state each frame and turns `game.events` into effects; `main.js` owns
  screens, input, HUD and the localStorage save. Keep rules out of the renderer so tests and the bot see them.
- **Difficulty is tuned with the bot, not by hand.** Campaign levels (`levels.js`) are sized for `expectedStats(level)` in
  `progress.js` (about one upgrade per level), never the player's own stats; otherwise upgrades cancel out.
  `test/levels.test.js` simulates a whole career (play, earn, upgrade, retry) with `bot.js` and fails if a level becomes
  a wall. After changing speeds, horde sizes, rewards or costs, run `npm test` and expect to retune `soak()`/`early()`.
- The slab set piece reuses vault mechanics: its standing pillar is a vault with `pillar: true, slab: id`, and the gates
  on the slab are `lockedBy` that pillar. While a slab is up, `step()` holds the squad `HOLD` units in front of it; when
  the pillar breaks, `collapse()` crushes enemies under it. Its garage horde is flagged `garage` and wakes all at once.
- The tide (`SEGMENTS.tide`, opener of every 3rd non-boss level) is a dense block of `pack` enemies that wake together,
  creep at a speed sized from the squad's firepower, and only peel off right in front of the squad. `holdTides()` stops
  the squad short of the tide's front *in its own line of fire* (outside the walled gold lane), so it advances only by
  shooting. Sacks (`vault.sack`) are a plug: the squad stops behind them instead of being pushed aside.
- The gatehouse (`SEGMENTS.gatehouse`, opener of every 4th level that isn't a boss or tide level) keeps its queue as real
  enemies flagged `held`; `runGatehouses()` releases them through the door at `gh.rate` and opens the wall once the
  queue and its brute are gone. Bullets stop at the wall except at the door and the strongbox slot. Brutes
  (`kind: 'brute'`) don't die on contact: they smash `power` soldiers and get knocked back.
- Bullets are aggregated: at most ~30 visible bullets per second carry the whole squad's damage, and a bullet keeps its
  leftover damage after a kill, so total DPS = soldiers × rate × damage regardless of how many bullets are drawn.
- `#debug` in the page URL exposes `window.__hg` (`startRun`, `ff(secs)` bot fast-forward, `S.autoplay`); `#debug&level=N`
  starts at level N. Use it with headless Chrome (playwright) to screenshot late-game content.

## jcode (`games/jcode/`)

- Adaptive Python practice for kids. Python runs **only in the browser** (Pyodide in a Web Worker); the server never
  executes learner code. `src/server/app.js` sets COOP/COEP/CORP on every response (cross-origin isolation for Pyodide),
  so every asset must be self-hosted and every client URL relative (served under `/jcode/`).
- Unlike the games, it holds accounts and learner data: SQLite (`node:sqlite`) in `~/srv/jcode-data` (the unit's only
  writable path; `deploy.sh` creates it), secrets in `~/.config/jcode/env` (optional `EnvironmentFile`). Never commit
  either, and never put a real child's details in this public repo (code, tests, docs or commit messages). Accounts are
  invite-only: `scripts/admin.mjs` prints one-time links. Tests and CI must pass without an AI key (mock provider).
- `src/engine/` (mastery + recommender) is pure JS used by both the browser (guests) and the server. Attempts are the
  source of truth; bump `ENGINE_VERSION` when the model changes and the server replays every learner's history.
  Seeds (the parent's Khan unit, the warm-up result) are the only other input: `replay()` merges them into the attempt
  stream by time, and they only set starting estimates (a seed never lowers a skill that has real practice).
  Spaced reviews are part of the same replay (`review_due` in each KP state; `reviewsDue()` lists what is due), so
  changing `PARAMS.reviewIntervals` needs an `ENGINE_VERSION` bump like any other model change.
- The AI tutor (`src/server/ai/`) never shows a reply that fails `guard.js` (solution leak, code length, language,
  length): it retries once, then serves an authored hint. Never send a child's name or other personal data to a
  provider. API keys come from `$JCODE_DATA/secrets.json` (pasted on the admin page) or env vars named in the settings,
  and never reach the browser; the mock provider exists only with `JCODE_AI_MOCK=1`.
  The parent's weekly AI note (`tutor.summarize`) uses the same providers and monthly budget, gets counts and skill
  titles only, and its cost is stored in the `summaries` table (`store.aiCost` adds both).
- Weekly summary email (`src/server/mail.js`, `weekly-mail.js`): SMTP via nodemailer; the password is a secret (id
  `m_…` in the same secrets file as AI keys: `Secrets.keepOnly` is per scope, and server.js makes one `Secrets` for
  both). Mail goes only to confirmed addresses (`email_verified`), once per parent and week (`mail_log`), never for a
  week that ended before `weekly_since`. Tests and e2e use `JCODE_MAIL_MOCK=1` (no sending; `$JCODE_DATA/outbox/*.json`).
- UI text lives in `src/client/locales/{en,zh}.json` (English + Simplified Chinese). `test/i18n.test.js` fails if the two
  drift apart, so add every new string to both.
- `src/worker/harness.py` is the only grader (run, tests, AST checks); `src/worker/core.js` is shared by the browser
  worker and the Node tests (`test/runner.test.js` drives real Stop/timeout/input over a worker thread). Change grading
  there, never in JS. After UI changes, `npm run e2e` checks the real thing in headless Chrome (not part of CI).
- Challenges are YAML in `games/jcode/content/` (format and style: `content/AUTHORING.md`). `npm run content` validates
  them and runs each one through harness.py (solution passes, starter fails, exactly one right choice). The build fails
  on validation errors. Quote YAML text that contains a comma: `{ en: Hello, name!, zh: ... }` silently splits.
  Self-test has no time limit, so a starter must never loop forever.

## Rift Command (`games/rift/`)

- Original RTS (three factions, two resources, supply). **`src/sim/` is a deterministic lockstep simulation**: integers
  only (`TILE = 256` sub-units per tile, `isqrt`, `idiv`), seeded `mulberry32` RNG, entities iterated in id order, no
  `Math.random`/clock/trig. Every browser runs it; a float or order dependence desyncs online games.
  `test/determinism.test.js` walks the whole state and fails on any non-integer number.
- Online play is server-paced lockstep: `src/server/rooms.js` (`RoomHub`, transport-agnostic) closes a turn every
  100 ms with the commands received, stamped with the sender's sim seat; clients run 2 ticks per turn. The server
  never simulates. Protocol: `docs/DESIGN.md` §3 (keep it in sync with `rooms.js` and `src/client/session.js`).
  Running games survive restarts via `RIFT_DATA` (`src/server/store.js`: header + per-turn log, restored paused);
  a room only takes pages with its sim version (hash of `src/sim/**` + `session.js`, `LOCKSTEP_FILES` in `build.mjs`).
- Deep Tier (plan and milestones: `docs/ADVANCED.md`) is behind `setup.tech === 'deep'`; Classic must hash exactly as
  before (recorded hashes, `aimatch --hash`). Read numbers through the entity's effective type `e.T` (non-enumerable,
  rebuilt from research by `refreshTypes`), not `TYPES[e.t]`; mix new hashed state in with `mixIf` (only when
  non-zero). Abilities live in `src/sim/abilities.js` (since M4: the `cast` command and order, statuses, energy,
  automatic abilities and auras; `ABILITIES`/`STATUSES` in `data.js`); the client's **`src/client/casting.js`** draws
  statuses, wind-up rings and the aim (cached sprites), `card.js` `abilitySlots` the spell buttons. Siege (M6): delayed hits (`game.hits`) and zones (`game.zones`) live in
  `game.js`, hashed only while not empty; **`src/client/siege.js`** draws their markers. Deep Tier types and research carry `deep` and go at the end of
  every `builds`/`trains`/`UPGRADES` list, so Classic card slots and keys never move.
- Computer players (`src/sim/ai.js`) run inside the sim and issue ordinary commands, so they cost nothing online and
  can take over a leaver's seat via the system command `[-1, {t:'ai', seat, level}]`. Balance is checked with
  AI-vs-AI games (`scripts/aimatch.mjs`, `test/ai.test.js`); retune `data.js` numbers with them, not by hand.
- Automation (`docs/AUTOMATION.md`) lives in **`src/sim/auto.js`** (Patrol and Guard since A1: route records in
  `players[s].routes`, leash, point budget, Engineer auto-repair; `src/client/routes.js` draws routes and status
  lines). Its state is hashed only while it exists ("unused means identical"): a game that never patrols must keep
  every recorded and `aimatch --hash` hash. `applyCommand`'s `source` ('you' | 'ai' | 'auto' | 'gov') is never read
  from a command; only 'you' untags a base's units.
- Base Autonomy (A2 Upkeep, A3 Defend, A4 Full) lives in **`src/sim/gov.js`**: per-hub `b.gov`, `players[s].govs`, earmark ledgers inside
  the shared bank (`clampLedgers` at every read; the HUD uses the pure `ledgerView` and uncached `committed()`, never a
  sim write, or online games desync), the governors in step phase 1c. `src/client/govview.js` (texts, Node-tested)
  and `govart.js` (cached badges) show it. The lobby's Autonomy setting reaches the sim as `setup.auto`; Chapter 1
  battles set `scenario.noGov`. Defend (A3) reuses `ai.js` through its seams (`gov2` preset, `baseContext`,
  `moneyView`); it reacts only to what the seat's team has seen (`pl.seen`, rebuilt identically on every client, not
  hashed), and every governor hook in `step()` is guarded so a failure switches that one governor off. Full (A4) uses
  the `gov3` preset (layers `'full'`): `fullSpend`, `fullResearch`, `fullArmy` and the Surplus switch (`b.gov.sp`,
  hashed only when set) in `gov.js`; the lab and tech producers count across the seat (`techType`, `P.have`), never a
  main building, tier-3 structure or capital. Governor-only inputs reach `ai.js` through `baseContext` (`S.foeMem`,
  `S.foeSwarm`), so the computer's own paths and hashes never see them; every hashed governor field gets its own
  `mixIf` tag. Check it with `scripts/raidlab.mjs` (in `npm test`),
  `scripts/fulllab.mjs` (cap, fair, abuse, never) and `scripts/govload.mjs`, never by changing AI hashes.
- Hiding (Lie low, milestone H1, `docs/AUTOMATION.md` 4) lives in **`src/sim/veil.js`**: Deep Tier only, started
  only by a player's own Hold (source 'you', no computer on the seat), so computer-only and Classic games never write
  its fields (`veil`, `stillSince`, `seen`, `unveilUntil`, hashed only while set). Every targeting site asks
  `hiddenFrom(t, seat)` (a command whose target may be own or allied asks `hiddenTo`, which checks enemies first:
  seen bits exist only for enemy teams), every client site `seenBy(game, e, seat)` (`src/client/veilview.js` texts, `veilart.js`
  cached sprites); the computer reads only its own seat's bit. Check it with `scripts/lielab.mjs` (a slice is in
  `npm test`) and `stress.mjs --lie N` against `--lie-control`.
- Rendering: `render.js` orders the frame layers. Art is procedural and original, in `terrain*.js`, `art*.js` (units,
  structures, icons) and `fx*.js`. The host has no GPU (software raster), so expensive drawing is pre-rendered into
  caches and blitted. Avoid per-frame gradients, filters, shadowBlur and rotated full-screen blits.
- The campaign (design: `docs/CAMPAIGN.md`) lives in **`src/campaign/`**: pure modules (no DOM, clock or
  `Math.random`; one seed drawn at creation) tested in Node like the sim. A battle reaches the sim only as plain
  data in `setup.scenario`, applied once in `createGame`; online setups never carry one, and `rooms.js` rejects the
  system commands (`SYSTEM_CMDS`).
- `buildBattle(state, op)` in `setup.js` is the single source of a battle's numbers: one modifier list yields both
  the target card and the setup. Never compute a card value elsewhere. Campaign numbers live in `map.js`; change
  them only with `scripts/campaignsim.mjs` (`odds`, `policy`; `--jobs 3` at most) and record the results in
  `CAMPAIGN.md` 9.3 and `test/campaign-setup.test.js`.
- Campaign text (briefings, radio scripts, beats, debriefs, reports, endings) lives only in `src/campaign/story.js`.
- Chapter 2 (`docs/CHAPTER2.md`, built in steps C0-C8, released in C8) leaves Chapter 1 untouched:
  `test/campaign1-golden.test.js` replays Chapter 1 against a committed fixture (`GOLDEN_WRITE=1` only for an
  intended change). Its battle hooks live in **`src/sim/goal.js`** (goals, tags, scripted casts and form switches)
  and the seat kit (`roster`, `res`, `up` III, `noAutoCast`, unit options `{ hold, hp, energy, tag, at }`): all
  inert and unhashed when absent. A unit whose tag the script names belongs to the script (the computer never orders
  it; other tagged units are ordinary); the Sink Governor `x_governor` is kit-only (`kitOnly`: never built, salvaged
  or listed with a faction's tech) and repairs like a capital (`objective` tag); goal structures are never salvaged.
- Chapter 2's campaign lives in **`src/campaign/ch2/`** (`map`, `rules`,
  `legacy`, `setup`, `store`, `story`, `overrides`), pure like Chapter 1's, which it imports and never changes.
  `ch2/setup.js` `buildBattle` is the single source of every Chapter 2 battle's numbers (one modifier list, card and
  setup; `setup.tech = 'deep'` and `scenario.noGov` on every one). Rules and setup emit ids only; every id (beats,
  card and status lines, reasons, epilogue flags) needs its entry in `ch2/story.js` (`campaign2-flow` checks).
  A system's own battle (`map.js` `BATTLES[X]`) applies only while its first owner holds it (`setup.js` `battleOf`);
  seat names come from `ch2/story.js` `SEATS2`. Headless play and tuning: `scripts/campaignsim2.mjs` (`battles`,
  `policy`, `--forced`, `odds`, `tune`, `fit`; `--jobs 2` at most, with `nice`); never touch `campaignsim.mjs`, whose
  Chapter 1 numbers stay as recorded. Chapter 2's numbers (`ch2/map.js` `BATTLES`, `TUNE2`, `DIFFICULTY`, `STRENGTH`,
  `THREAT`, `ALLIES`; `ch2/overrides.js`) change only with `campaignsim2` (`odds --cache` replays only the kits a
  change touched, and ignores games of another sim version or stand-in; `tune` searches one `TUNE2` lever, `--support`
  its per-door entry; `fit` refits the card's terms; `odds --emit` prints overrides, each a delta on a key without the
  card's toggles; a lever the formula cannot see, such as `ai.prodUp`, shifts every kit with the row's `marks`, never
  an override on one kit), each level measured with its stand-in (`STAND_OF`: casual on Easy and Standard, full on Hard) and
  with `--passive` (a commander who gives no orders never wins a finale, nor any Standard or Hard battle: allies
  support, they do not carry), and the results recorded in `BALANCE.md`, `CHAPTER2.md` 8.4 and
  `test/campaign2-setup.test.js` (`RECORDED`, `LEVEL_DOC2`, which pins each row's kit hash). A computer's
  `maxWorkers` stays at 10 or more (below it `ai.js` stalls its opening). Any Deep Tier
  balance or computer change runs `campaignsim2 smoke` (12 rows replayed without the cache; exits 1 when a band moved).
  A battle's map is `SYSTEMS[X].map`; a map made only for the campaign (`campaign: true` in `src/sim/maps.js`, like
  the finale's `crown`) stays out of `MAP_IDS`/`MAP_INFO` (menus, `rooms.js`): read any map's info with `mapInfo(id)`.
  Adding a map changes the sim version but must leave every existing map's hashes as recorded. Strand's Detachment is
  a token (`detachment.at`, `detachReach`, `detachFallBack` in `ch2/rules.js`); its views (`detachView2`,
  `requestsView2`) are memoised per state in `createViews2`, never built per frame. Every "can it" answer comes from
  the rules (`detachOutcome`, `joinBlocked`, the latter including a free allied start; `detachKnown` for whether the
  player has met the Detachment; `settleToggles` for a card's toggles), never recomputed in a view.
- Chapter 2's text (briefings, radio, beats with legacy variants, debriefs, reports, the Hearing, endings, tips'
  words) lives only in **`src/campaign/ch2/story.js`**; `campaign2-story` checks lengths, speakers, every legacy
  variant (`DOMAINS`), Burl's "i" (and "we" only in the Measure's lines) and Orune never "she". A briefing names an
  enemy set piece only under its `has_<tag>` condition (the throttle may swap it for a stand-in), and a line never
  hard-codes a turn the rules own or a compass direction. One strategic idea per
  turn (`ch2/rules.js` `reportFor`, `report.ideas`) and one new thing per battle are checked on every policy route by
  `campaign2-teaching`. The battle shell reads speakers, banks and tips from the active chapter
  (`src/campaign/shell.js`; Chapter 1's by default, Chapter 2's when `scenario.client.chapter` is 2), and
  `tutorial.js` `createTutorial(table)` runs Kettle Yard's table (`KETTLE`, the default) or the Proving's
  (`ch2/proving.js`); keep Chapter 1's behaviour byte-identical through both.
- Chapter 2's client (C4: `src/client/campaign2.js` controller, `campaign2-flow.js` pure views and flow, Node-tested,
  `starmap2.js` the wheel, `campaign2-css.js`) is a **lazy chunk**: esbuild `splitting` (`public/chunks/`, git-ignored)
  and one `import()` in `main.js`. Never import `ch2/` or those files statically from the main bundle (the one
  exception is `ch2/strings.js`, the chapter card's plain words; `test/client-split.test.js` walks the imports);
  `ch2/shell.js` registers Chapter 2's battle shell when the chunk loads. **Release switch:** `src/client/release.js` `CHAPTER2_OPEN` is true since C8 (released):
  the Chapter 2 card opens it for everyone; turning it off brings back "Coming soon" (then only `#debug&ch2` or
  `window.__rift.chapter2()` opens it), and `client-split.test.js` asserts its value (flip both together).
  Operations, saves and tuning: `docs/CAMPAIGN2.md`; How to play (`public/about.html`) has a Chapter 2 section. `build.mjs` writes a `modulepreload` link for
  the shared chunk into the tracked `index.html` (rewritten each build, like the `?v=` hashes).
- `#debug` in the URL exposes `window.__rift` (`gallery(scene)` shows fixed art scenes; `proving()` plays Chapter 2's
  Proving, `chapter2()` opens Chapter 2, `chapter2Fixture(turn)` a fixed turn's wheel). `npm run e2e` is a headless-Chrome smoke test, not run in CI.
  `npm run shots <dir>` screenshots the gallery and prints renderer time. Compare before and after any art change.
