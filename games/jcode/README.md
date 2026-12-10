# jcode

Adaptive Python practice for kids (grades 5–8): https://jgame.duckdns.org/jcode/

Kids solve short Python challenges in the browser. Their mistakes are mapped to the skills behind them, each skill moves
through *Not started → Attempted → Familiar → Proficient → Mastered*, and the next challenge is picked to close the most
important gap at the right difficulty. Coaching gives hints rather than answers, and an optional AI tutor (Claude by
default, or any other cloud or local model) can help as well. English and 简体中文.

**Status: in-browser Python runner (milestone M1).** A playground and two demo challenges: Run, Stop, a 5-second time
limit, `input()` answered inline, a "show types" switch, the error line highlighted, and challenge tests (visible and
hidden). There are no accounts, progress tracking or real content yet.

## Layout

```
server.js              entry: node:http on 127.0.0.1:3102 (PORT), static public/, /healthz, /api/*
src/server/app.js      request handling + cross-origin isolation headers (COOP/COEP/CORP), cache rules
src/worker/harness.py  THE grader: run code, run tests (strict types), static AST checks. Runs in Pyodide only.
src/worker/core.js     Pyodide session + message protocol; used by the browser worker AND Node tests
src/worker/py-worker.js  browser module worker: loads self-hosted Pyodide, wires core.js
src/client/runner.js   page side: time limit (excludes typing time), Stop, input(), restart fallback
src/client/            Preact UI: main.jsx (routes), views.jsx, editor.jsx (CodeMirror 6), console.jsx, py.js,
                       i18n.js + locales/{en,zh}.json, demo-challenges.js (until the M2 content pipeline)
build.mjs              esbuild → public/ (git-ignored): app.js, py-worker.js, vendor/pyodide-<ver>/, licenses
test/                  node --test: server, i18n, harness (Pyodide in Node), runner (real worker thread)
scripts/e2e.mjs        browser smoke test in headless Chrome (npm run e2e); not part of npm test
```

Planned: `src/engine/` (pure mastery model, mistake classifier and recommender, shared by client and server),
`src/server/ai/` (provider adapters + guardrails), `content/` (curriculum, challenges, lessons as YAML in both languages).

## Development

```
npm install
npm run build              # bundles into public/
npm test                   # server, i18n, harness + runner under Pyodide in Node (~25 s)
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
- **CI never needs an AI key.** AI tests use a mock provider.

## Milestones

M0 skeleton + deploy · M1 Pyodide runner (run/stop/timeout/input) + content self-test · M2 content pipeline + first
units (types, functions) · M3 accounts, attempts, mastery, recommender · M4 AI tutor · M5 placement, parent dashboard,
remaining MVP units.
