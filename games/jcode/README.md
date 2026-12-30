# jcode

Adaptive Python practice for kids (grades 5–8): https://jgame.duckdns.org/jcode/

Kids solve short Python challenges in the browser. Their mistakes are mapped to the skills behind them, each skill moves
through *Not started → Attempted → Familiar → Proficient → Mastered*, and the next challenge is picked to close the most
important gap at the right difficulty. Coaching gives hints rather than answers, and an optional AI tutor (Claude by
default, or any other cloud or local model) can help as well. English and 简体中文.

**Status: Khan units 1–7, reviews, weekly summaries and a Problems section.** 278 challenges in 70 skills, in English
and 简体中文, in course order: first programs, variables and types (telling `5` from `"5"`), operators and f-strings,
decisions, loops and random numbers, functions, strings in depth, lists, dictionaries, and classes and objects. That
covers every practice unit of Khan's course (its unit 8 is teacher resources). Tuples and sets are on the map as
"coming later". Plus 44 LeetCode-style problems in 11 problem-solving topics.

The site has four sections, as tabs under the header (`src/client/nav.jsx`; a new section is one entry there plus a
route): **Home** (what to do today: the warm-up, *up next*, reviews due, a tile per section), **Learn** (the skill map,
one unit at a time, with the units listed down the side), **Problems** and **Playground**.

- **Problems.** Bigger tasks that mix the skills a kid has, each practicing a way of solving problems (number puzzles,
  counting, patterns, simulations, word puzzles, two pointers, searching, finding the best, edge cases, tallying with
  a dictionary, recursion), Easy / Medium / Hard. The list has search, filters (difficulty, topic, status, "only ones
  I'm ready for": the skills it uses are Familiar or better) and *pick one for me* (the recommender, on its own track).
  A problem shows the statement and examples on the left (with tabs for hints, the Coach and, once solved, *how to
  think about it*) and the code on the right. *Run examples* tries the visible tests and coaches without counting as
  an attempt; *Submit* runs the hidden tests too. Solving one counts for its topic and for the skills it uses.

There are seven kinds of challenge: predict the output, type detective, fix the bug, write a function, write a
program, **put the lines in order** (Parsons: click or drag code blocks, then indent them; some include a wrong extra
line) and **fill in the blanks**. Each gives step-by-step hints. When an answer is wrong, a rule-based coach names the
likely misunderstanding (112 mistake tags).

- **Warm-up quests (placement).** About 10 minutes of short questions, mostly read-only, that walk the course in order
  and binary-search each unit, so a kid who already knows the basics starts at the right place. "Not learned yet" is a
  fine answer. The result seeds the skill estimates; real practice always overrides it.
- **Khan Academy unit.** A parent can say which Khan unit the child is on; earlier units start as *Familiar* (a guess
  that the first real attempt corrects).
- **Spaced reviews.** A *Proficient* skill gets a mastery check 3 days later; passing it makes the skill *Mastered*.
  A Mastered skill then comes back for review after 7, 21, 60 and 120 days. Passing (at most one wrong try) moves to
  the next gap; missing it (two wrong tries, or showing the answer) drops the skill to Proficient for a new check.
  Due reviews show on the kid's home page and the skill map, and the recommender mixes them in when the kid switches
  topic.

- **Accounts (invite only).** A parent signs in with a username and password and adds children. A child signs in by
  picking a picture and typing a PIN, only on a computer a parent has trusted. Accounts are created from one-time links
  (from `scripts/admin.mjs` or the admin's Family page); nobody else ever sees a password. A parent who forgets their
  password can have a one-use link emailed to their confirmed address (*Forgot your password?*), or get one from the
  admin.
- **Mastery.** Each attempt (and the mistake tags behind a wrong one) updates a per-skill knowledge estimate; levels
  follow Khan Academy's (*Familiar → Proficient → Mastered*, with a review a few days later), and every level change is
  stored with its reason.
- **What's next.** A recommender picks the next challenge: a repeated mix-up first, an easier step after two misses, a
  change of topic after three, otherwise the next skill whose prerequisites are in place, at about 78% expected success.
- **Weekly summary** (top of the parent's page): days practiced, about how many minutes, challenges solved and right
  first time, each compared with the week before; skills that moved up or slipped, the week's mix-ups, reviews and
  Coach questions, and what's due next. Earlier weeks are one click back. A parent can ask the AI for a short note
  written from those numbers only (never the child's name); it uses the same AI budget as Coach and is kept per week
  and language (at most 6 a week).
- **Weekly email.** A parent can get that summary by email every Monday morning: one email with a section per child,
  in English or 简体中文, with the AI note if they want it. The address must be confirmed first (a link in a first
  email), every email has a "stop these emails" link, and a failed send is retried a few times. The site sends from a
  mail account the admin sets up (SMTP; the password stays on the server). See RUNBOOK.md, "Email".
- **Parents** see each child's dashboard: where they started (Khan unit, warm-up), progress per unit, skills to work on
  (with Khan links), repeated mistakes with an example of the code, questions per day for two weeks (with a table
  view), the skill map, level changes with reasons, and recent code.
- **Guests** can practice without an account; their progress stays in the browser and can be added to an account later.
- **Khan Academy links.** Each skill links to the matching page of Khan's *Intro to Computer Science - Python*.
- **Coach (AI tutor).** Signed-in kids can ask for help on any challenge. Coach asks a question or gives one next
  step and never the answer. It runs on Claude by default, or on any OpenAI-compatible server (a local model on the
  network, or another cloud). Every reply is checked before it is shown: if it contains a solution line, too much
  code, or the wrong language, Coach retries once, then shows the next written hint. Budgets: a monthly $ cap (local
  models are free) and questions per child per day (40 cloud, 4,000 local); a parent can lower it or switch Coach off,
  and reads every conversation.

## Layout

```
server.js              entry: node:http on 127.0.0.1:3102 (PORT), static public/, /healthz, /api/*
src/server/app.js      request handling + cross-origin isolation headers (COOP/COEP/CORP), cache rules
src/worker/harness.py  THE grader: run code, run tests (strict types), static AST checks. Runs in Pyodide only.
src/worker/core.js     Pyodide session + message protocol; used by the browser worker AND Node tests
src/worker/py-worker.js  browser module worker: loads self-hosted Pyodide, wires core.js
src/client/runner.js   page side: time limit (excludes typing time), Stop, input(), restart fallback
src/client/            Preact UI: main.jsx (routes), nav.jsx (section tabs), home.jsx (home, skill map pieces),
                       learn.jsx (Learn), problems.jsx (problem list and page), challenge.jsx, views.jsx (playground),
                       account.jsx (sign-in, invites, family, parent view), session.js (API + who is signed in),
                       editor.jsx (CodeMirror 6), console.jsx, py.js, content.js, progress.js (server for a signed-in
                       child, browser for guests), i18n.js + locales/{en,zh}.json
src/engine/            mastery.js (knowledge estimate, levels with reasons, replay with seeds), recommend.js and
                       placement.js (warm-up planner): pure JS, the same code in the browser and on the server
src/server/            app.js (static + headers), api.js (routes, auth checks, limits), auth.js (scrypt, tokens,
                       cookies, lockouts), store.js (SQLite: accounts, attempts, derived skill states, tutor log, backups)
src/server/ai/         tutor.js (settings, budgets, provider chain, fallback to hints), providers.js (Claude via the
                       official SDK, OpenAI-compatible, mock), prompt.js (system prompt + context), guard.js (reply check)
src/client/coach.jsx   the Coach chat; ai-admin.jsx the AI settings page
src/client/puzzles.jsx Parsons board and fill-in template; placement.jsx the warm-up; dashboard.jsx the parent view
                       (including the weekly summary)
src/server/weekly.js   the weekly summary's numbers (weeks are Monday–Sunday, server local time)
src/server/mail.js     outgoing email (nodemailer over SMTP): settings, password from the secrets file, test mode
src/server/weekly-mail.js  the weekly email (text + HTML, both languages) and the Monday sender (server.js runs it
                       every 10 minutes); src/client/email.jsx: the parent's email card, confirm/stop pages, settings
scripts/admin.mjs      setup / invite / reset <username> / list, run on the server
content/               curriculum.yaml (units, skills, prerequisites, Khan links), misconceptions.yaml (mistake tags
                       + coaching), challenges/<unit>/<id>.yaml. How to write them: content/AUTHORING.md
src/content/           load.js (YAML), validate.js (rules + compile without solutions), selftest.js (runs every
                       challenge through harness.py), answers.js (read-challenge grading), classify.js (mistake → tags)
build.mjs              esbuild → public/ (git-ignored): app.js, py-worker.js, content.json, vendor/pyodide-<ver>/, licenses
test/                  node --test: server, i18n, harness + runner + content + classifier (Pyodide in Node), progress
scripts/e2e.mjs        browser smoke test in headless Chrome (npm run e2e); not part of npm test
```

`build/solutions.json` (git-ignored) holds the reference solutions for the tutor's prompt and leak check; it is built
next to `public/` and never served.

## Development

```
npm install
npm run build              # bundles into public/
npm test                   # server, i18n, harness, runner, every challenge under Pyodide in Node (~30 s)
npm run content            # just the content check (add words to filter: npm run content -- u8-functions)
PORT=3202 node server.js   # http://127.0.0.1:3202/  (data in ./data unless JCODE_DATA is set)
node scripts/admin.mjs setup   # one-time link to create the first (admin) parent account
npm run e2e                # real browser check (needs Chrome; SHOTS=dir saves screenshots;
                           #   JCODE_URL=https://jgame.duckdns.org/jcode/ npm run e2e checks the live site)
```

## Notes

- **Cross-origin isolation.** Pyodide needs `SharedArrayBuffer` for the Stop button, time limits and `input()`, which
  requires `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. `src/server/app.js`
  sets them on every response, so the Caddy route stays a plain `reverse_proxy`. Every asset must be same-origin
  (self-hosted, no CDNs).
- **All URLs in the client are relative**, because the app lives under `/jcode/` in production and at `/` locally.
- **Python never runs on the server.** `harness.py` is the single grader: the browser and the Node tests load the same
  file into Pyodide, so grading cannot drift. Test values are compared strictly by type (`"5"` is not `5`, `2.0` is not
  `2`); stdout tests ignore trailing spaces and blank lines, and `input()` prompts are not part of graded output.
- **Stop, the time limit and `input()`** use two `SharedArrayBuffer`s: Pyodide's interrupt buffer, and a small input
  mailbox the worker sleeps on (`Atomics.wait`). Time spent waiting for the learner to type does not count. Without
  cross-origin isolation the runner still works, but Stop restarts the worker and `input()` is unavailable.
- **Pyodide** is copied from `node_modules/pyodide` to `public/vendor/pyodide-<version>/` and cached as immutable.
  Upgrading the npm package changes the path, which busts caches.
- **Logins and data.** jcode is the one jgame app with accounts. Learner data is a SQLite file (`node:sqlite`) outside
  the release tree: `JCODE_DATA`, `~/srv/jcode-data` in production, with a daily snapshot kept 14 days. Secrets go in
  `~/.config/jcode/env` (loaded by the unit if present). Neither is ever in this repo. Passwords and PINs are scrypt
  hashes; session, device and invite tokens are stored only as SHA-256 hashes. Cookies are `HttpOnly`,
  `SameSite=Strict`, scoped to `/jcode/`; requests that change anything must come from the same origin.
- **Running it in production** (invites, password resets, logs, backups and restore, AI keys): see `RUNBOOK.md`.
- **Attempts are the record; everything else is derived.** Skill states and level events are recomputed from the
  attempts when the engine (`ENGINE_VERSION`) or the content changes, so tuning the model never loses history.
- **Content is checked by running it.** For every challenge, in both languages: the solution passes every test and the
  starter fails at least one. For read challenges, exactly one choice matches what Python really does. The right
  answer to a read challenge is never typed in: the browser runs the code and compares. Solutions never reach the
  browser (`content.json` is compiled without them). Hidden tests and choices can be seen in developer tools, which is
  fine for practice.
- **CI never needs an AI key.** AI tests use scripted providers, a faked network for the Claude and OpenAI adapters,
  and a mock provider that exists only when `JCODE_AI_MOCK=1` (the tests and `npm run e2e` set it).
- **API keys** are pasted on the admin page and saved in `$JCODE_DATA/secrets.json` (mode 600, not in the database or
  its backups), or read from an environment variable named in the settings (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or
  `JCODE_*`, from `~/.config/jcode/env`). The browser only ever sees whether a key is set and its last 4 characters.

## Milestones

M0 skeleton + deploy · M1 Pyodide runner (run/stop/timeout/input) · M2 content pipeline + self-test, first units
(types, functions), read challenges, hints, rule-based coaching · M3 accounts, attempts, mastery, recommender, parent
view, Khan links · M4 AI tutor (Coach), AI settings and budgets · M5 warm-up placement, Khan-unit seeding, parent
dashboard, Parsons and fill-in challenges, units 1–4 of the Khan course · M6 Khan units 5–7 (strings, lists,
dictionaries, classes), spaced reviews, weekly parent summary with an optional AI note · weekly summary by email.
