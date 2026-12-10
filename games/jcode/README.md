# jcode

Adaptive Python practice for kids (grades 5–8): https://jgame.duckdns.org/jcode/

Kids solve short Python challenges in the browser. Their mistakes are mapped to the skills behind them, each skill moves
through *Not started → Attempted → Familiar → Proficient → Mastered*, and the next challenge is picked to close the most
important gap at the right difficulty. Coaching gives hints rather than answers, and an optional AI tutor (Claude by
default, or any other cloud or local model) can help as well. English and 简体中文.

**Status: first content (milestone M2).** 67 challenges in 17 skills, in English and 简体中文:
- **Variables and types:** 12 skills, telling `5` from `"5"`.
- **Functions:** the first 5 skills: define and call, parameters, `return` vs `print`, the four function shapes, and
  the type of what comes back.

There are five kinds of challenge: predict the output, type detective, fix the bug, write a function and write a
program. Each gives step-by-step hints. When an answer is wrong, a rule-based coach names the likely misunderstanding.
A skill map shows a simple level per skill. Progress is kept in the browser until accounts arrive (M3).

## Layout

```
server.js              entry: node:http on 127.0.0.1:3102 (PORT), static public/, /healthz, /api/*
src/server/app.js      request handling + cross-origin isolation headers (COOP/COEP/CORP), cache rules
src/worker/harness.py  THE grader: run code, run tests (strict types), static AST checks. Runs in Pyodide only.
src/worker/core.js     Pyodide session + message protocol; used by the browser worker AND Node tests
src/worker/py-worker.js  browser module worker: loads self-hosted Pyodide, wires core.js
src/client/runner.js   page side: time limit (excludes typing time), Stop, input(), restart fallback
src/client/            Preact UI: main.jsx (routes), home.jsx (skill map), challenge.jsx, views.jsx (playground),
                       editor.jsx (CodeMirror 6), console.jsx, py.js, content.js, progress.js (local, until M3),
                       i18n.js + locales/{en,zh}.json
content/               curriculum.yaml (units, skills, prerequisites, Khan links), misconceptions.yaml (mistake tags
                       + coaching), challenges/<unit>/<id>.yaml. How to write them: content/AUTHORING.md
src/content/           load.js (YAML), validate.js (rules + compile without solutions), selftest.js (runs every
                       challenge through harness.py), answers.js (read-challenge grading), classify.js (mistake → tags)
build.mjs              esbuild → public/ (git-ignored): app.js, py-worker.js, content.json, vendor/pyodide-<ver>/, licenses
test/                  node --test: server, i18n, harness + runner + content + classifier (Pyodide in Node), progress
scripts/e2e.mjs        browser smoke test in headless Chrome (npm run e2e); not part of npm test
```

Planned: `src/engine/` (pure mastery model and recommender, shared by client and server), `src/server/ai/` (provider
adapters + guardrails).

## Development

```
npm install
npm run build              # bundles into public/
npm test                   # server, i18n, harness, runner, every challenge under Pyodide in Node (~30 s)
npm run content            # just the content check (add words to filter: npm run content -- u8-functions)
PORT=3202 node server.js   # http://127.0.0.1:3202/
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
- **Logins and data (from M3).** jcode is the one jgame app with accounts (families, parent login, child PIN). Learner
  data goes in a SQLite file outside the release tree (`~/srv/jcode-data`), and secrets go in `~/.config/jcode/env`
  (loaded by the unit if present). Neither is ever in this repo.
- **Content is checked by running it.** For every challenge, in both languages: the solution passes every test and the
  starter fails at least one. For read challenges, exactly one choice matches what Python really does. The right
  answer to a read challenge is never typed in: the browser runs the code and compares. Solutions never reach the
  browser (`content.json` is compiled without them). Hidden tests and choices can be seen in developer tools, which is
  fine for practice.
- **CI never needs an AI key.** AI tests use a mock provider.

## Milestones

M0 skeleton + deploy · M1 Pyodide runner (run/stop/timeout/input) · M2 content pipeline + self-test, first units
(types, functions), read challenges, hints, rule-based coaching · M3 accounts, attempts, mastery, recommender · M4 AI tutor · M5 placement, parent dashboard,
remaining MVP units.
